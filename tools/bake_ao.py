"""Bake ambient occlusion into the athlete models' vertices (v2.21, graphics update 2).

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/bake_ao.py -- \
      assets/models/athlete.glb assets/models/bottoms.glb assets/models/shoes.glb

The players looked plasticky partly because nothing darkened where surfaces close in on each other: under the chin,
round the ears / eyes / nostrils, between the fingers, inside collars and cuffs, under hair, inside the shoes. For every
vertex of every mesh this casts AO_RAYS rays over the hemisphere round its normal (cosine-weighted) at the bind pose and
stores how much of it is closed in within AO_DIST as the attribute `_AO` (three.js: `_ao`, 0 = open, 1 = fully closed).
Occluders: the mesh itself + the athlete's body (BodyMx). A surface hit from behind is not a wall (feet poke through the
shoes at the bind pose; shoes / garments have inner layers). The body only counts itself (what it wears changes).
Runtime: src/render/charmat.js darkens the indirect light (and a little of the direct light) by it.
Stored as occlusion rather than brightness so a mesh without the attribute (an older file) reads 0 = no darkening.
Each file records 'ao_v221' in asset.extras.patched, so it is never applied twice (tools/patch_athlete_glb.py runs it
on athlete.glb after the smoothing; run it by hand on bottoms.glb / shoes.glb after re-exporting them, giving
athlete.glb too for the body).
"""
import math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smooth_models import Glb   # (the minimal .glb reader / writer)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TAG = 'ao_v221'
AO_RAYS = 48
AO_DIST = {'BodyMx': 0.09}   # m; everything else AO_DIST_DEF
AO_DIST_DEF = 0.07
LIFT = 0.0012   # m: ray start off the surface (no self hits)
SKIP = {'Chain', 'Sphere.017'}   # hidden chain, sunglasses (thin, see-through)


def hemisphere(n):
    """n cosine-weighted directions round +Z (Fibonacci spiral: even, no clumps)."""
    k = np.arange(n) + 0.5
    r = np.sqrt(k / n); a = k * math.pi * (3 - math.sqrt(5))
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)


def mesh_tris(G, m):
    P, T, base = [], [], 0
    for p in m['primitives']:
        q = G.read(p['attributes']['POSITION']).astype(np.float64)
        T.append(G.read(p['indices']).astype(np.int64).reshape(-1, 3) + base); P.append(q); base += len(q)
    return np.concatenate(P), np.concatenate(T)


def bake_prim(G, pr, trees, dist, H, rng):
    P = G.read(pr['attributes']['POSITION']).astype(np.float64)
    N = G.read(pr['attributes']['NORMAL']).astype(np.float64)
    N /= np.maximum(1e-9, np.linalg.norm(N, axis=1))[:, None]
    occ = np.zeros(len(P))
    cache = {}
    for i in range(len(P)):
        key = (tuple(np.round(P[i] / 1e-5).astype(int)), tuple(np.round(N[i] * 50).astype(int)))
        if key in cache: occ[i] = cache[key]; continue
        n = N[i]
        t = np.cross(n, [0.0, 1.0, 0.0] if abs(n[1]) < 0.9 else [1.0, 0.0, 0.0]); t /= np.linalg.norm(t); b = np.cross(n, t)
        a = rng.uniform(0, 2 * math.pi); ca, sa = math.cos(a), math.sin(a)
        t, b = t * ca + b * sa, b * ca - t * sa   # a random turn per vertex: no banding between neighbours
        D = H[:, :1] * t + H[:, 1:2] * b + H[:, 2:3] * n
        o = Vector((P[i] + n * LIFT).tolist()); s = 0.0
        for d in D:
            dv = Vector(d.tolist()); best = None
            for tr in trees:
                hit = tr.ray_cast(o, dv, dist)
                if hit[0] is None or (best is not None and hit[3] >= best): continue
                if hit[1].dot(dv) > 0: continue   # a surface seen from inside (a foot poking through a shoe, inner layers): not a wall
                best = hit[3]
            if best is not None: s += 1.0 - best / dist   # near walls close in more than far ones
        occ[i] = cache[key] = s / len(D)
    # one smoothing pass over the triangle neighbours (ray noise)
    T = G.read(pr['indices']).astype(np.int64).reshape(-1, 3)
    acc = occ.copy(); cnt = np.ones(len(P))
    for a_, b_ in ((0, 1), (1, 2), (2, 0)):
        np.add.at(acc, T[:, a_], occ[T[:, b_]]); np.add.at(cnt, T[:, a_], 1)
        np.add.at(acc, T[:, b_], occ[T[:, a_]]); np.add.at(cnt, T[:, b_], 1)
    occ = acc / cnt
    # a little contrast: open surfaces stay fully open, deep creases go deeper
    occ = np.clip((occ - 0.04) * 1.6, 0, 1)
    return occ


def run(path, body):
    G = Glb(path)
    ex = G.g['asset'].setdefault('extras', {})
    done = set(ex.get('patched', []))
    if TAG in done: print(path, ': AO already baked'); return
    print(path)
    H = hemisphere(AO_RAYS); rng = np.random.default_rng(7)
    for m in G.g['meshes']:
        if m['name'] in SKIP: continue
        P, T = mesh_tris(G, m)
        trees = [BVHTree.FromPolygons(P.tolist(), T.tolist())]
        if m['name'] != 'BodyMx' and body is not None: trees.append(body)
        dist = AO_DIST.get(m['name'], AO_DIST_DEF)
        for pr in m['primitives']:
            occ = bake_prim(G, pr, trees, dist, H, rng)
            pr['attributes']['_AO'] = G.add(occ.astype(np.float32), 34962)   # (float: glTF wants vertex data 4-byte aligned)
            print('  %-16s %6d verts  mean %.3f  >0.3: %4.1f%%' % (m['name'], len(occ), occ.mean(), 100 * (occ > 0.3).mean()))
    done.add(TAG); ex['patched'] = sorted(done)
    G.save(path); print('  wrote', path)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ath = next((p for p in args if p.endswith('athlete.glb')), None)
    BODY = None
    if ath:
        A = Glb(ath); bm = next(x for x in A.g['meshes'] if x['name'] == 'BodyMx')
        bp, bt = mesh_tris(A, bm); BODY = BVHTree.FromPolygons(bp.tolist(), bt.tolist())
    for p in args: run(p, BODY)
