#!/usr/bin/env python3
"""Patch assets/models/athlete.glb without Blender (v2.2.1).

  python3 tools/patch_athlete_glb.py            (needs: pip install pygltflib numpy)

1. Bucket hat: replaces the 'Bucket' mesh with blender/bucket_hat.py (one watertight piece, no hole between crown and
   brim, real bucket-hat shape). build_character.py builds the same hat, so a full Blender rebuild keeps it.
2. Baseball cap: replaces 'hat_crown' (node 'Hat') with baseball_cap() from the same file: the brim now starts on
   the crown's edge (there was a dark slot between them) and curves down at the sides.
3. Chin: the mannequin's jaw hung low and jutted forward (a long "extruded" chin, worst in side view). The lower face
   is pulled up and back a little, fading out at the mouth and above the neck (blender/chin_fix.py; build_character.py
   applies the same offset, so a Blender rebuild keeps it).

4. Skin under tops (v2.5.1): a `_HIDE_TOP` bit mask on the body (blender/top_hide.py): for each top, the skin it
   fully covers, which the game stops drawing (the chest poked through tight tops as skin-coloured specks).
   build_character.py doesn't make this one: run this tool after every Blender export of athlete.glb.

5. Smooth clothes / hair / hats (v2.14): runs tools/smooth_models.py in headless Blender ($PB_BLENDER, default the
   macOS app): one level of subdivision, fitted to the old volume, kept a few mm off the skin, necklines widened over the
   neck, and step 4's mask recomputed for the smoothed tops. (Run it by hand on bottoms.glb after a PB_EXTRA_BOTTOMS
   export.)
6. Bake ambient occlusion (v2.21): tools/bake_ao.py in headless Blender stores how closed-in each vertex is (`_AO`).
   (Run it by hand on bottoms.glb / shoes.glb after re-exporting them, with athlete.glb for the body.)

Each step runs once: the glb records what was applied in asset.extras.patched.
"""
import os, subprocess, sys
import numpy as np
from pygltflib import GLTF2, Accessor, BufferView

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'blender'))
from bucket_hat import bucket_hat, baseball_cap  # noqa: E402
from chin_fix import chin_offset  # noqa: E402
from top_hide import hide_top_bits, TOP_ORDER  # noqa: E402

PATH = os.path.join(ROOT, 'assets', 'models', 'athlete.glb')
COMP = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5125: np.uint32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
CTYPE = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint8): 5121, np.dtype(np.uint32): 5125}
TYPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}


class Glb:
    def __init__(self, path):
        self.g = GLTF2().load(path); self.blob = bytearray(self.g.binary_blob())

    def read(self, i):
        a = self.g.accessors[i]; bv = self.g.bufferViews[a.bufferView]; dt = np.dtype(COMP[a.componentType]); n = NC[a.type]
        off = (bv.byteOffset or 0) + (a.byteOffset or 0); stride = bv.byteStride or dt.itemsize * n
        rows = [np.frombuffer(self.blob, dtype=dt, count=n, offset=off + k * stride) for k in range(a.count)]
        return np.array(rows).reshape(a.count, n)

    def add(self, arr, target, minmax=False):
        arr = np.ascontiguousarray(arr)
        if arr.ndim == 1: arr = arr[:, None]
        while len(self.blob) % 4: self.blob.append(0)
        off = len(self.blob); data = arr.tobytes(); self.blob += data
        self.g.bufferViews.append(BufferView(buffer=0, byteOffset=off, byteLength=len(data), target=target))
        acc = Accessor(bufferView=len(self.g.bufferViews) - 1, byteOffset=0, componentType=CTYPE[arr.dtype],
                       count=arr.shape[0], type=TYPE[arr.shape[1]] if target != 34963 else 'SCALAR')
        if minmax: acc.min = arr.min(0).astype(float).tolist(); acc.max = arr.max(0).astype(float).tolist()
        self.g.accessors.append(acc)
        return len(self.g.accessors) - 1

    def mesh(self, name): return next(m for m in self.g.meshes if m.name == name)

    def save(self, path):
        while len(self.blob) % 4: self.blob.append(0)
        self.g.buffers[0].byteLength = len(self.blob)
        self.g.set_binary_blob(bytes(self.blob)); self.g.save_binary(path)


def patch_bucket(G):
    head = [G.g.nodes[j].name for j in G.g.skins[0].joints].index('head')
    v, t, uv, n, cloth = bucket_hat()
    p = G.mesh('Bucket').primitives[0]
    p.attributes.POSITION = G.add(v.astype(np.float32), 34962, minmax=True)
    p.attributes.NORMAL = G.add(n.astype(np.float32), 34962)
    p.attributes.TEXCOORD_0 = G.add(uv.astype(np.float32), 34962)
    J = np.zeros((len(v), 4), np.uint8); J[:, 0] = head
    Wt = np.zeros((len(v), 4), np.float32); Wt[:, 0] = 1
    p.attributes.JOINTS_0 = G.add(J, 34962); p.attributes.WEIGHTS_0 = G.add(Wt, 34962)
    p.attributes._CLOTH = G.add(cloth.astype(np.float32), 34962)
    p.indices = G.add(t.astype(np.uint16).ravel(), 34963)
    print('bucket hat: %d verts, %d tris' % (len(v), len(t)))


def patch_cap(G):
    head = [G.g.nodes[j].name for j in G.g.skins[0].joints].index('head')
    v, t, uv, n = baseball_cap()
    p = G.mesh('hat_crown').primitives[0]
    p.attributes.POSITION = G.add(v.astype(np.float32), 34962, minmax=True)
    p.attributes.NORMAL = G.add(n.astype(np.float32), 34962)
    p.attributes.TEXCOORD_0 = G.add(uv.astype(np.float32), 34962)
    J = np.zeros((len(v), 4), np.uint8); J[:, 0] = head
    Wt = np.zeros((len(v), 4), np.float32); Wt[:, 0] = 1
    p.attributes.JOINTS_0 = G.add(J, 34962); p.attributes.WEIGHTS_0 = G.add(Wt, 34962)
    p.indices = G.add(t.astype(np.uint16).ravel(), 34963)
    print('cap: %d verts, %d tris' % (len(v), len(t)))


TOP_NODES = {'tee': 'Shirt_tee', 'polo': 'Polo', 'tank': 'Shirt_tank', 'dress': 'Dress', 'long': 'Shirt_long',
             'hoodie': 'Hoodie', 'sweater': 'Sweater', 'jersey': 'Jersey'}   # node names (models.js OUTFIT_MESHES.top)


def patch_hide_top(G):
    p0 = G.mesh('BodyMx').primitives[0]
    P = G.read(p0.attributes.POSITION).astype(np.float64); NB = G.read(p0.attributes.NORMAL).astype(np.float64)
    tops = {}
    for name, node in TOP_NODES.items():
        nd = next((n for n in G.g.nodes if n.name == node and n.mesh is not None), None)
        if nd is None: print('  (no node', node, ')'); continue
        Q, NQ, T = [], [], []
        for p in G.g.meshes[nd.mesh].primitives:
            q = G.read(p.attributes.POSITION).astype(np.float64)
            T.append(G.read(p.indices).reshape(-1, 3).astype(np.int64) + sum(len(x) for x in Q))
            Q.append(q); NQ.append(G.read(p.attributes.NORMAL).astype(np.float64))
        tops[name] = (np.concatenate(Q), np.concatenate(NQ), np.concatenate(T))
    bits = hide_top_bits(P, NB, tops)
    setattr(p0.attributes, '_HIDE_TOP', G.add(bits.astype(np.float32), 34962))
    for k, name in enumerate(TOP_ORDER):
        print('  %-8s hides %5d skin vertices' % (name, int(((bits.astype(np.int64) >> k) & 1).sum())))


def smooth_normals(P, tris, N0, mask):
    key = np.round(P / 1e-5).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    acc = np.zeros((inv.max() + 1, 3))
    for k in range(3): np.add.at(acc, inv[tris[:, k]], fn)
    N = acc[inv]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    out = N0.copy(); out[mask] = N[mask]
    return out


def patch_chin(G):
    m = G.mesh('BodyMx')
    p0 = m.primitives[0]
    P = G.read(p0.attributes.POSITION).astype(np.float64); N0 = G.read(p0.attributes.NORMAL).astype(np.float64)
    tris = G.read(p0.indices).reshape(-1, 3).astype(np.int64)
    d = chin_offset(P); moved = np.linalg.norm(d, axis=1) > 1e-6
    P2 = P + d
    # recompute normals around the moved area (one ring wider so the shading blends)
    ring = moved.copy()
    for _ in range(2):
        hit = np.zeros(len(P), bool); hit[tris[np.any(ring[tris], axis=1)].ravel()] = True; ring = hit
    N2 = smooth_normals(P2, tris, N0, ring)
    p0.attributes.POSITION = G.add(P2.astype(np.float32), 34962, minmax=True)
    p0.attributes.NORMAL = G.add(N2.astype(np.float32), 34962)
    print('chin: moved %d vertices (max %.1f mm)' % (moved.sum(), np.linalg.norm(d, axis=1).max() * 1000))


def main():
    G = Glb(PATH)
    extras = G.g.asset.extras if isinstance(G.g.asset.extras, dict) else {}
    done = set(extras.get('patched', []))
    for name, fn in (('bucket_v221', patch_bucket), ('cap_v221', patch_cap), ('chin_v221', patch_chin), ('hidetop_v251', patch_hide_top)):
        if name in done: print(name, 'already applied'); continue
        fn(G); done.add(name)
    extras['patched'] = sorted(done); G.g.asset.extras = extras
    G.save(PATH); print('wrote', PATH, os.path.getsize(PATH), 'bytes')
    if 'smooth_v214' not in done:   # 5. (Blender: subdivision surfaces)
        blender = os.environ.get('PB_BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
        subprocess.run([blender, '--background', '--factory-startup', '--python', os.path.join(ROOT, 'tools', 'smooth_models.py'),
                        '--', PATH], check=True)
    if 'ao_v221' not in done:   # 6. (Blender: baked ambient occlusion, v2.21; skipped by the tool itself if already there)
        blender = os.environ.get('PB_BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
        subprocess.run([blender, '--background', '--factory-startup', '--python', os.path.join(ROOT, 'tools', 'bake_ao.py'),
                        '--', PATH], check=True)


if __name__ == '__main__':
    main()
