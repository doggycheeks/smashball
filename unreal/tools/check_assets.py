#!/usr/bin/env python3
"""Checks unreal/assets/ue/ (written by export_assets.py) against the browser game's assets.

  python3 unreal/tools/check_assets.py
      every model: no webp left, every image a PNG of the same size as its webp, every other bufferView byte for byte
      the same, accessors in bounds, same counts of meshes / nodes / skins / animations / materials / textures;
      every texture source valid; audio: lengths (loops exactly AUDIO_LOOPS), rate / channels; skies + lightmaps sizes.
  Blender --background --factory-startup --python unreal/tools/check_assets.py -- --blender
      imports each source glb and its export in Blender (an independent glTF reader) and compares what came in:
      objects, vertices, polygons, materials, images (+ sizes), actions, armatures, shape keys.
"""
import json, os, re, struct, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export_assets as E

ROOT, SRC, OUT = E.ROOT, E.SRC, E.OUT
fails = []


def ok(cond, msg):
    if not cond: fails.append(msg)
    return cond


def png_size(b):
    return struct.unpack('>II', b[16:24]) if b[:8] == b'\x89PNG\r\n\x1a\n' else None


def webp_size(path_or_bytes):
    p = path_or_bytes
    if isinstance(p, bytes):
        p = os.path.join(E.TMP, 'chk.webp'); open(p, 'wb').write(path_or_bytes)
    o = subprocess.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', p], capture_output=True, text=True).stdout
    return int(re.search(r'pixelWidth: (\d+)', o).group(1)), int(re.search(r'pixelHeight: (\d+)', o).group(1))


def view_bytes(j, binc, i):
    v = j['bufferViews'][i]
    return binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]


def check_hide_uv(j, binc):
    """athlete.glb's BodyMx: every primitive with hide masks has TEXCOORD_1.u = legs + 2 arms + 4 top, read back."""
    seen = 0
    for m in j['meshes']:
        if m.get('name') != E.HIDE_MESH: continue
        for p in m['primitives']:
            at = p['attributes']
            if '_HIDE_LEGS' not in at: continue
            if 'TEXCOORD_1' not in at: return False
            a = j['accessors'][at['TEXCOORD_1']]; v = j['bufferViews'][a['bufferView']]
            uv = struct.unpack_from('<%df' % (a['count'] * 2), binc, v.get('byteOffset', 0) + a.get('byteOffset', 0))
            legs = E.accessor_scalars(j, binc, at['_HIDE_LEGS'])
            arms = E.accessor_scalars(j, binc, at['_HIDE_ARMS']) if '_HIDE_ARMS' in at else [0.0] * len(legs)
            top = E.accessor_scalars(j, binc, at['_HIDE_TOP']) if '_HIDE_TOP' in at else [0.0] * len(legs)
            for k in range(len(legs)):
                u = int(uv[2 * k])
                if (u & 1, (u >> 1) & 1, u >> 2) != (round(legs[k]), round(arms[k]), round(top[k])) or uv[2 * k + 1] != 0: return False
            seen += 1
    return seen > 0


def check_model(src, dst):
    name = os.path.basename(dst)
    a, ab = E.read_glb(src)
    b, bb = E.read_glb(dst)
    if name == 'athlete.glb':   # (the export adds the skin-hiding masks as TEXCOORD_1: compare with them added to the source)
        a, ab, _ = E.add_hide_uv(a, ab)
        ok(check_hide_uv(b, bb), name + ': TEXCOORD_1 does not match _HIDE_LEGS / _HIDE_ARMS / _HIDE_TOP')
    for k in ('meshes', 'nodes', 'skins', 'animations', 'materials', 'textures', 'images', 'accessors', 'bufferViews', 'samplers', 'scenes'):
        ok(len(a.get(k, [])) == len(b.get(k, [])), '%s: %s count %d -> %d' % (name, k, len(a.get(k, [])), len(b.get(k, []))))
    ok('EXT_texture_webp' not in json.dumps(b), name + ': EXT_texture_webp left')
    ok(len(bb) >= b['buffers'][0]['byteLength'] if b.get('buffers') else True, name + ': buffer shorter than declared')
    img_views = {im['bufferView']: n for n, im in enumerate(a.get('images', []))}
    for i, v in enumerate(b.get('bufferViews', [])):
        ok(v.get('byteOffset', 0) + v['byteLength'] <= len(bb), '%s: view %d out of bounds' % (name, i))
        if i not in img_views:
            ok(view_bytes(a, ab, i) == view_bytes(b, bb, i), '%s: view %d changed' % (name, i))
    for i, acc in enumerate(b.get('accessors', [])):
        if 'bufferView' in acc:
            v = b['bufferViews'][acc['bufferView']]
            ok(acc.get('byteOffset', 0) <= v['byteLength'], '%s: accessor %d offset past its view' % (name, i))
    for n, (ia, ib) in enumerate(zip(a.get('images', []), b.get('images', []))):
        ok(ib.get('mimeType') == 'image/png', '%s: image %d is %s' % (name, n, ib.get('mimeType')))
        data = view_bytes(b, bb, ib['bufferView'])
        sz = png_size(data)
        if ok(sz is not None, '%s: image %d not a PNG' % (name, n)):
            want = webp_size(view_bytes(a, ab, ia['bufferView'])) if ia.get('mimeType') == 'image/webp' else png_size(view_bytes(a, ab, ia['bufferView']))
            ok(tuple(sz) == tuple(want), '%s: image %d size %s, source %s' % (name, n, sz, want))
    for n, t in enumerate(b.get('textures', [])):
        ok(0 <= t.get('source', -1) < len(b.get('images', [])), '%s: texture %d has no source' % (name, n))
    # what the textures point at is the same picture as before (webp extension source -> plain source)
    for n, (ta, tb) in enumerate(zip(a.get('textures', []), b.get('textures', []))):
        want = ta.get('extensions', {}).get('EXT_texture_webp', {}).get('source', ta.get('source'))
        ok(tb.get('source') == want, '%s: texture %d source %s, want %s' % (name, n, tb.get('source'), want))
    ok(a.get('extensions') == b.get('extensions') and a.get('extras') == b.get('extras') and a.get('asset') == b.get('asset'), name + ': top-level extensions / extras / asset changed')
    for k in ('meshes', 'nodes', 'skins', 'animations', 'materials', 'accessors', 'samplers', 'scenes'):
        ok(a.get(k) == b.get(k), '%s: %s JSON changed' % (name, k))
    return len(b.get('images', []))


def check_cos_fit():
    """cosmetics_fit.glb: one baked mesh per fitting shape key, positions = the source's base + that key's delta."""
    a, ab = E.read_glb(os.path.join(SRC, 'models', 'cosmetics.glb'))
    p = os.path.join(OUT, 'models', 'cosmetics_fit.glb')
    if not ok(os.path.exists(p), 'missing cosmetics_fit.glb'): return 0
    b, bb = E.read_glb(p)
    want = {}
    for n in a['nodes']:
        if 'mesh' in n:
            for ti, tn in enumerate((a['meshes'][n['mesh']].get('extras') or {}).get('targetNames', [])):
                if E.FIT_RE.match(tn): want['%s__%s' % (n['name'], tn)] = (n, ti)
    arm = next(n for n in b['nodes'] if n.get('name') == 'Armature')
    got = {b['nodes'][c]['name']: b['nodes'][c] for c in arm['children'] if 'mesh' in b['nodes'][c]}
    ok(sorted(got) == sorted(want), 'cosmetics_fit: meshes %s, want %s' % (sorted(set(got) ^ set(want)), len(want)))
    for name, nb in got.items():
        if name not in want: continue
        na, ti = want[name]
        ok(nb.get('skin') == na.get('skin'), name + ': skin changed')
        pa, pb = a['meshes'][na['mesh']]['primitives'], b['meshes'][nb['mesh']]['primitives']
        ok(len(pa) == len(pb), name + ': primitive count')
        for qa, qb in zip(pa, pb):
            base = E.accessor_floats(a, ab, qa['attributes']['POSITION'])
            d = E.accessor_floats(a, ab, qa['targets'][ti]['POSITION'])
            pos = E.accessor_floats(b, bb, qb['attributes']['POSITION'])
            ok(len(pos) == len(base) and max(abs(x + y - z) for x, y, z in zip(base, d, pos)) < 1e-6, name + ': positions are not base + key')
            ok('targets' not in qb and qb.get('material') == qa.get('material'), name + ': targets left / material changed')
            for k in ('NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'):
                if k in qa['attributes']: ok(qb['attributes'].get(k) == qa['attributes'][k], name + ': ' + k + ' changed')
    return len(got)


def wav_frames(path):
    b = open(path, 'rb').read()
    p, align = 12, None
    while p + 8 <= len(b):
        cid, n = b[p:p + 4], struct.unpack('<I', b[p + 4:p + 8])[0]
        if cid == b'fmt ': align = struct.unpack('<H', b[p + 20:p + 22])[0]
        if cid == b'data': return n // align
        p += 8 + n + (n & 1)


def afinfo(path):
    o = subprocess.run(['afinfo', path], capture_output=True, text=True).stdout
    frames = int(re.search(r'audio (\d+) valid frames', o).group(1)) if 'valid frames' in o else None
    dur = float(re.search(r'estimated duration: ([\d.]+)', o).group(1))
    return frames, dur, o


def main():
    man = json.load(open(os.path.join(OUT, 'manifest.json')))
    n_img = 0
    for f in sorted(os.listdir(os.path.join(SRC, 'models'))):
        if f.endswith('.glb'): n_img += check_model(os.path.join(SRC, 'models', f), os.path.join(OUT, 'models', f))
    n_fit = check_cos_fit()

    loops = E.audio_loops()
    n_aud = 0
    for f in sorted(os.listdir(os.path.join(SRC, 'audio'))):
        base, ext = os.path.splitext(f)
        if ext not in ('.wav', '.m4a'): continue
        dst = os.path.join(OUT, 'audio', base + '.wav')
        if not ok(os.path.exists(dst), 'missing audio ' + dst): continue
        n_aud += 1
        if ext == '.wav':
            ok(open(dst, 'rb').read() == open(os.path.join(SRC, 'audio', f), 'rb').read(), f + ' changed')
            continue
        _, sdur, so = afinfo(os.path.join(SRC, 'audio', f))
        _, dur, o = afinfo(dst)
        frames = wav_frames(dst)
        rate = int(float(re.search(r'([\d.]+) Hz', o).group(1)))
        ok(rate == int(float(re.search(r'([\d.]+) Hz', so).group(1))), f + ': sample rate changed')
        ok(re.search(r'(\d) ch', o).group(1) == re.search(r'(\d) ch', so).group(1), f + ': channels changed')
        ok('16-bit' in o or "'lpcm' (0x0000000C) 16" in o or 'Int16' in o, f + ': not 16-bit PCM')
        if base in loops:
            ok(frames == int(round(loops[base] * rate)), '%s: %s frames, loop wants %d' % (f, frames, round(loops[base] * rate)))
        else:
            ok(abs(dur - sdur) < 0.05, '%s: %.3f s, source %.3f s' % (f, dur, sdur))

    n_tex = 0
    for d, sub in (('hdri', 'sky'), ('lightmaps', 'lightmaps')):
        for f in sorted(os.listdir(os.path.join(SRC, d))):
            s = os.path.join(SRC, d, f)
            if f.endswith('.hdr'):
                ok(open(os.path.join(OUT, sub, f), 'rb').read() == open(s, 'rb').read(), f + ' changed'); n_tex += 1
            elif f.endswith('.webp'):
                p = os.path.join(OUT, sub, f[:-5] + '.png')
                if ok(os.path.exists(p), 'missing ' + p):
                    ok(tuple(png_size(open(p, 'rb').read()) or ()) == webp_size(s), f + ': size changed'); n_tex += 1
    for f in man['core'] + [x for m in man['maps'].values() for x in m['files']]:
        ok(os.path.exists(os.path.join(OUT, f)), 'manifest names a missing file ' + f)
    ok(sorted(man['maps']) == sorted(json.load(open(os.path.join(SRC, 'maps.json')))['maps']), 'manifest maps differ from maps.json')
    for f, size in (('fx/pfx_atlas.png', (512, 384)), ('fx/fx_ring.png', (256, 256)), ('fx/aura_ring.png', (128, 128))):   # make_fx_textures.py
        p = os.path.join(OUT, f)
        if ok(f in man.get('fx', []) and os.path.exists(p), 'missing ' + f):
            ok(tuple(png_size(open(p, 'rb').read()) or ()) == size, f + ': not ' + str(size)); n_tex += 1
    print('checked %d models (%d images, %d fitted cosmetics), %d sounds, %d sky / lightmap files' % (len(man['models']), n_img, n_fit, n_aud, n_tex))
    for m in fails: print('FAIL', m)
    print('ALL OK' if not fails else '%d FAILED' % len(fails))
    return 1 if fails else 0


# ---------------------------------------------------------------- Blender half
def blender_check():
    import bpy

    def load(path):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
        obs = bpy.data.objects
        return {
            'objects': len(obs),
            'meshes': sorted((o.name, len(o.data.vertices), len(o.data.polygons)) for o in obs if o.type == 'MESH'),
            'armatures': sorted((o.name, len(o.data.bones)) for o in obs if o.type == 'ARMATURE'),
            'shapekeys': sorted((k.user.name, len(k.key_blocks)) for k in bpy.data.shape_keys),
            'materials': sorted(m.name for m in bpy.data.materials),
            'images': sorted((i.name.rsplit('.', 1)[0], tuple(i.size)) for i in bpy.data.images if i.type == 'IMAGE'),
            'actions': sorted((a.name, round(a.frame_range[1] - a.frame_range[0], 3)) for a in bpy.data.actions),
        }

    pairs = [(os.path.join(SRC, 'models', f), os.path.join(OUT, 'models', f)) for f in sorted(os.listdir(os.path.join(SRC, 'models'))) if f.endswith('.glb')]
    bad = 0
    for s, d in pairs:
        A, B = load(s), load(d)
        diff = [k for k in A if A[k] != B[k]]
        nimg = len(B['images'])
        print('blender %-20s objects %4d, meshes %3d, images %2d, actions %2d: %s' % (os.path.basename(d), B['objects'], len(B['meshes']), nimg, len(B['actions']),
              'same' if not diff else 'DIFFERENT ' + ', '.join(diff)))
        bad += bool(diff)
    print('BLENDER ALL OK' if not bad else 'BLENDER %d DIFFERENT' % bad)


if __name__ == '__main__':
    if '--blender' in sys.argv: blender_check()
    else:
        import shutil, tempfile; E.TMP = tempfile.mkdtemp(prefix='pb-ue-check-')
        r = main(); shutil.rmtree(E.TMP, ignore_errors=True); sys.exit(r)
