#!/usr/bin/env python3
# Writes the athlete's skeleton + animation clips as plain text for the C++ athlete rig (Source/DinkUE/Private/Rig):
# the same numbers three.js reads from athlete.glb in the browser game (node rest TRS, every clip's translation /
# rotation keys as float32, LINEAR or STEP), so the rig blends exactly like THREE.AnimationMixer.
#   python3 Tools/export_rig.py [athlete.glb] [out.txt]
# Default: ../assets/ue/models/athlete.glb -> Content/DinkRaw/athlete_rig.txt (generated, not committed).
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'models', 'athlete.glb'))
OUT = os.path.normpath(os.path.join(HERE, '..', 'Content', 'DinkRaw', 'athlete_rig.txt'))
COMP = {5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


def f(x):   # a float32 value written so the double read back is the same number three.js uses
    return repr(struct.unpack('<f', struct.pack('<f', x))[0])


def run(src=SRC, out=OUT):
    d = open(src, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20 + jl])
    bo = 20 + jl + 8
    binc = d[bo:]

    def acc(i):
        a = g['accessors'][i]
        bv = g['bufferViews'][a['bufferView']]
        fmt, sz = COMP[a['componentType']]
        n = NCOMP[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', sz * n)
        vals = []
        for k in range(a['count']):
            vals.extend(struct.unpack_from('<' + fmt * n, binc, off + k * stride))
        return vals, n

    N = g['nodes']
    par = {}
    for i, n in enumerate(N):
        for c in n.get('children', []):
            par[c] = i
    # the joints' tree: every non-mesh node (Armature + the 24 joints), parents before children
    keep = [i for i, n in enumerate(N) if 'mesh' not in n]
    order = []

    def visit(i):
        if i in order:
            return
        if i in par and par[i] in keep:
            visit(par[i])
        order.append(i)
    for i in keep:
        visit(i)
    idx = {o: k for k, o in enumerate(order)}
    lines = ['nodes %d' % len(order)]
    for o in order:
        n = N[o]
        t = n.get('translation', [0, 0, 0])
        r = n.get('rotation', [0, 0, 0, 1])
        s = n.get('scale', [1, 1, 1])
        p = idx[par[o]] if o in par and par[o] in idx else -1
        lines.append(' '.join([n['name'], str(p)] + [f(x) for x in t + r + s]))
    anims = g.get('animations', [])
    lines.append('clips %d' % len(anims))
    for a in anims:
        tracks = []
        dur = 0.0
        for ch in a['channels']:
            smp = a['samplers'][ch['sampler']]
            times, _ = acc(smp['input'])
            dur = max(dur, max(struct.unpack('<f', struct.pack('<f', x))[0] for x in times))
            path = ch['target']['path']
            node = ch['target']['node']
            if path == 'scale' or node not in idx:   # (the game drops scale tracks: they are constant 1)
                continue
            vals, n = acc(smp['output'])
            tracks.append((idx[node], 'T' if path == 'translation' else 'R', 'S' if smp.get('interpolation') == 'STEP' else 'L', times, vals))
        lines.append('clip %s %s %d' % (a['name'], f(dur), len(tracks)))
        for node, p, ip, times, vals in tracks:
            lines.append('track %d %s %s %d' % (node, p, ip, len(times)))
            lines.append(' '.join(f(x) for x in times))
            lines.append(' '.join(f(x) for x in vals))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as fo:
        fo.write('\n'.join(lines) + '\n')
    return out


if __name__ == '__main__':
    print(run(*sys.argv[1:3]))
