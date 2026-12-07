"""Smooth the athlete's clothes, hair and headwear in Blender (v2.14).

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/smooth_models.py -- \
      assets/models/athlete.glb [assets/models/bottoms.glb ...]

The garments were cut from a coarse reference body (a T-shirt had ~1.5k triangles), so their outlines showed small
polygon corners ("jags") on sleeves, hems, hoods and hair, and where a garment crossed the skin the line was a ragged
zig-zag. For each mesh listed in SMOOTH (every mesh for bottoms.glb) this script:
  1. welds the glTF vertices by position (the glTF split them at UV seams) and joins triangle pairs back into quads,
  2. marks the edges where the original normals were split as creased + sharp (hat brims keep their edge),
  3. applies one level of Catmull-Clark (Blender's Subdivision Surface, limit surface, UVs smoothed but kept at seams),
  4. pushes the cage out by a smoothed field so the smooth surface keeps the original volume (plain subdivision shrank
     coarse tubes by up to ~2 cm = body poke-through),
  5. keeps it GAP off the body's skin (BodyMx 'Skin', per body shape): clothes everywhere, hair / hats at their openings;
     tops' cuffs / hems may lift further (OPEN_LIFT), and round necklines are widened over the neck (neck_expand),
  6. carries over skin weights (vertex groups, top 4 kept), the `_CLOTH` attribute, UVs and every morph target (each
     shape is subdivided on the same topology, so the deltas line up), and writes the result back into the .glb,
  7. (athlete.glb) recomputes the body's `_HIDE_TOP` mask (blender/top_hide.py) for the smoothed tops.
Each file records 'smooth_v214' in asset.extras.patched, so it is never applied twice. tools/patch_athlete_glb.py runs
this for athlete.glb after its own steps; run it by hand on bottoms.glb after a PB_EXTRA_BOTTOMS export (give
athlete.glb too, for the body: it is skipped if already done).
"""
import bpy, bmesh, heapq, json, math, struct, sys
from mathutils.bvhtree import BVHTree
import numpy as np

TAG = 'smooth_v214'
SMOOTH = {   # athlete.glb meshes (glTF mesh names); the body (31k tris) and the hidden chain are left as they are
    'Shirt_tee', 'Shirt_tee.001', 'Shirt_tank', 'Shirt_tank.001', 'Shirt_long', 'Hoodie', 'Sweater', 'Jersey',
    'Shorts', 'Shorts_bball', 'Skort', 'Joggers', 'Sweatpants', 'Socks', 'Sleeve', 'KneeSleeves', 'Torus',
    'Hair_short', 'Hair_long', 'Hair_bun', 'Hair_ponytail', 'Hair_buzz',
    'Beanie', 'Bucket', 'hat_crown', 'Headband', 'Visor', 'SkiMask', 'Shoes_p', 'Shoes_runner_p'}
GAP = {'hair': 0.0015, 'head': 0.002, 'cloth': 0.003}   # clearance kept over the body's skin (bind pose)
MAX_LIFT = 0.008   # m
OPEN_LIFT = 0.03   # m, at a garment's openings (collars, cuffs, hems)
NO_GAP = {'Shoes_p', 'Shoes_runner_p'}
OPEN_GAP = 0.004    # m, extra at the openings of tops (posed, the neck skin still crept over the collar)
ANKLE_GAP = 0.005   # m, extra at the ankle hems of long bottoms (over the socks)
UNDER = {'Socks', 'Sleeve', 'KneeSleeves'}   # worn under other clothes: half the gap, so they stay beneath them
DEEP = {'Shirt_tee', 'Shirt_tee.001', 'Shirt_tank', 'Shirt_tank.001', 'Shirt_long', 'Hoodie', 'Sweater', 'Jersey'}   # tops: the
# deep lift at openings (OPEN_LIFT); socks / bottoms / sleeves sit under other clothes, lifting their openings pushed them through
NECK = {'Shirt_tee', 'Shirt_tee.001', 'Shirt_long', 'Hoodie', 'Sweater'}   # collars round the neck: widened by neck_expand
# (the tank / jersey / dress scoop necklines lie on the chest: the deep lift is enough there)                  # the feet are inside the shoes on purpose
SHARP_DEG = 30.0     # split normals further apart than this = a hard edge in the original
FIT_ITERS = 6
SMOOTH_PASSES = 3
COMP = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5125: np.uint32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
CTYPE = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint8): 5121, np.dtype(np.uint32): 5125}
TYPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4'}


# ---------------- minimal .glb reader / writer (Blender's Python has numpy but not pygltflib) ----------------
class Glb:
    def __init__(self, path):
        b = open(path, 'rb').read()
        n = struct.unpack('<I', b[12:16])[0]
        self.g = json.loads(b[20:20 + n])
        o = 20 + n; bn = struct.unpack('<I', b[o:o + 4])[0]
        self.blob = bytearray(b[o + 8:o + 8 + bn])

    def read(self, i):
        a = self.g['accessors'][i]; dt = np.dtype(COMP[a['componentType']]); n = NC[a['type']]
        if 'bufferView' not in a: out = np.zeros((a['count'], n), dt)   # glTF: no buffer = all zeros (+ sparse values)
        else: out = self._dense(a, dt, n)
        sp = a.get('sparse')
        if sp:
            ix = self._raw(sp['indices'], np.dtype(COMP[sp['indices']['componentType']]), 1, sp['count']).ravel()
            out[ix] = self._raw(sp['values'], dt, n, sp['count'])
        return out

    def _raw(self, ref, dt, n, count):
        bv = self.g['bufferViews'][ref['bufferView']]; off = bv.get('byteOffset', 0) + ref.get('byteOffset', 0)
        return np.frombuffer(bytes(self.blob[off:off + count * n * dt.itemsize]), dtype=dt).reshape(count, n).copy()

    def _dense(self, a, dt, n):
        bv = self.g['bufferViews'][a['bufferView']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride') or dt.itemsize * n
        if stride == dt.itemsize * n:
            return np.frombuffer(bytes(self.blob[off:off + a['count'] * stride]), dtype=dt).reshape(a['count'], n).copy()
        return np.array([np.frombuffer(self.blob, dtype=dt, count=n, offset=off + k * stride) for k in range(a['count'])])

    def add(self, arr, target=None, minmax=False):
        arr = np.ascontiguousarray(arr)
        if arr.ndim == 1: arr = arr[:, None]
        while len(self.blob) % 4: self.blob.append(0)
        off = len(self.blob); data = arr.tobytes(); self.blob += data
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: bv['target'] = target
        self.g['bufferViews'].append(bv)
        acc = {'bufferView': len(self.g['bufferViews']) - 1, 'componentType': CTYPE[arr.dtype], 'count': int(arr.shape[0]),
               'type': 'SCALAR' if target == 34963 else TYPE[arr.shape[1]]}
        if minmax: acc['min'] = arr.min(0).astype(float).tolist(); acc['max'] = arr.max(0).astype(float).tolist()
        self.g['accessors'].append(acc)
        return len(self.g['accessors']) - 1

    def view(self, arr):
        """Append raw data as a bufferView (no accessor) -> its index."""
        while len(self.blob) % 4: self.blob.append(0)
        data = np.ascontiguousarray(arr).tobytes(); off = len(self.blob); self.blob += data
        self.g['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data)})
        return len(self.g['bufferViews']) - 1

    def add_sparse(self, arr, minmax=False, eps=1e-6):
        """Morph deltas: an accessor with no data when all zero, sparse when few rows move (as the original file had)."""
        arr = np.ascontiguousarray(arr); n, k = arr.shape
        moved = np.flatnonzero(np.abs(arr).max(1) > eps)
        if len(moved) > 0.4 * n: return self.add(arr, 34962, minmax)
        arr = np.where((np.abs(arr).max(1) > eps)[:, None], arr, 0).astype(arr.dtype)
        acc = {'componentType': CTYPE[arr.dtype], 'count': int(n), 'type': TYPE[k]}
        if minmax: acc['min'] = arr.min(0).astype(float).tolist(); acc['max'] = arr.max(0).astype(float).tolist()
        if len(moved):
            it = np.uint32 if n > 65535 else np.uint16
            acc['sparse'] = {'count': int(len(moved)), 'indices': {'bufferView': self.view(moved.astype(it)), 'componentType': CTYPE[np.dtype(it)]},
                             'values': {'bufferView': self.view(arr[moved])}}
        self.g['accessors'].append(acc)
        return len(self.g['accessors']) - 1

    def compact(self):
        """Drop the accessors / bufferViews nothing uses any more (the replaced primitives' data) and repack the blob."""
        g = self.g; used = set()
        for m in g.get('meshes', []):
            for p in m['primitives']:
                used.update(p['attributes'].values())
                if 'indices' in p: used.add(p['indices'])
                for t in p.get('targets', []): used.update(t.values())
        for sk in g.get('skins', []):
            if 'inverseBindMatrices' in sk: used.add(sk['inverseBindMatrices'])
        for an in g.get('animations', []):
            for sm in an['samplers']: used.update((sm['input'], sm['output']))
        amap = {o: n for n, o in enumerate(sorted(used))}
        accs = [g['accessors'][o] for o in sorted(used)]
        bvs = set(a['bufferView'] for a in accs if 'bufferView' in a)
        for a in accs:
            sp = a.get('sparse')
            if sp: bvs.update((sp['indices']['bufferView'], sp['values']['bufferView']))
        for im in g.get('images', []):
            if 'bufferView' in im: bvs.add(im['bufferView'])
        bmap = {}; blob = bytearray(); views = []
        for o in sorted(bvs):
            bv = dict(g['bufferViews'][o]); off = bv.get('byteOffset', 0)
            while len(blob) % 4: blob.append(0)
            bmap[o] = len(views); bv['byteOffset'] = len(blob); blob += self.blob[off:off + bv['byteLength']]; views.append(bv)
        for a in accs:
            if 'bufferView' in a: a['bufferView'] = bmap[a['bufferView']]
            sp = a.get('sparse')
            if sp: sp['indices']['bufferView'] = bmap[sp['indices']['bufferView']]; sp['values']['bufferView'] = bmap[sp['values']['bufferView']]
        for im in g.get('images', []):
            if 'bufferView' in im: im['bufferView'] = bmap[im['bufferView']]
        for m in g.get('meshes', []):
            for p in m['primitives']:
                p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
                if 'indices' in p: p['indices'] = amap[p['indices']]
                if 'targets' in p: p['targets'] = [{k: amap[v] for k, v in t.items()} for t in p['targets']]
        for sk in g.get('skins', []):
            if 'inverseBindMatrices' in sk: sk['inverseBindMatrices'] = amap[sk['inverseBindMatrices']]
        for an in g.get('animations', []):
            for sm in an['samplers']: sm['input'] = amap[sm['input']]; sm['output'] = amap[sm['output']]
        g['accessors'] = accs; g['bufferViews'] = views; self.blob = blob

    def save(self, path):
        self.compact()
        while len(self.blob) % 4: self.blob.append(0)
        self.g['buffers'][0]['byteLength'] = len(self.blob)
        js = json.dumps(self.g, separators=(',', ':')).encode()
        while len(js) % 4: js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.blob)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, total))
            f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
            f.write(struct.pack('<I4s', len(self.blob), b'BIN\x00')); f.write(self.blob)


# ---------------- one mesh ----------------
def gather(G, mesh):
    """All primitives of a glTF mesh as one welded triangle mesh with per-corner data."""
    P, N, UV, J, W, CL, T, MAT, TG, TN = [], [], [], [], [], [], [], [], [], []
    ntg = len(mesh['primitives'][0].get('targets', []))
    base = 0
    for k, pr in enumerate(mesh['primitives']):
        at = pr['attributes']
        p = G.read(at['POSITION']).astype(np.float64); P.append(p)
        N.append(G.read(at['NORMAL']).astype(np.float64))
        UV.append(G.read(at['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in at else np.zeros((len(p), 2)))
        J.append(G.read(at['JOINTS_0']).astype(np.int64)); W.append(G.read(at['WEIGHTS_0']).astype(np.float64))
        CL.append(G.read(at['_CLOTH']).astype(np.float64)[:, 0] if '_CLOTH' in at else np.zeros(len(p)))
        T.append(G.read(pr['indices']).astype(np.int64).reshape(-1, 3) + base)
        MAT.append(np.full(len(T[-1]), k))
        TG.append([G.read(t['POSITION']).astype(np.float64) for t in pr.get('targets', [])])
        TN.append([G.read(t['NORMAL']).astype(np.float64) if 'NORMAL' in t else np.zeros((len(p), 3)) for t in pr.get('targets', [])])
        base += len(p)
    P = np.concatenate(P); N = np.concatenate(N); UV = np.concatenate(UV); J = np.concatenate(J); W = np.concatenate(W)
    CL = np.concatenate(CL); T = np.concatenate(T); MAT = np.concatenate(MAT)
    TP = [np.concatenate([TG[k][t] for k in range(len(TG))]) for t in range(ntg)]
    # weld by position
    key = np.round(P / 1e-6).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
    return dict(P=P, N=N, UV=UV, T=T, MAT=MAT, inv=inv, first=first, J=J[first], W=W[first], CL=CL[first],
                VP=P[first], TP=[d[first] for d in TP], ntg=ntg, joint_type=None)


def sharp_edges(d):
    """Welded edges where the original normals were split (a hard edge) -> set of (a, b)."""
    T, inv, N = d['T'], d['inv'], d['N']
    cos = math.cos(math.radians(SHARP_DEG))
    seen = {}
    sharp = set()
    for f, tri in enumerate(T):
        for k in range(3):
            a, b = tri[k], tri[(k + 1) % 3]
            wa, wb = inv[a], inv[b]
            e = (min(wa, wb), max(wa, wb))
            na = N[a] if wa < wb else N[b]; nb = N[b] if wa < wb else N[a]
            if e in seen:
                pa, pb = seen[e]
                if np.dot(pa, na) < cos or np.dot(pb, nb) < cos: sharp.add(e)
            else:
                seen[e] = (na, nb)
    return sharp


def build_object(d, sharp):
    nv = len(d['VP'])
    faces = d['inv'][d['T']]
    keep = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    me = bpy.data.meshes.new('sm'); ob = bpy.data.objects.new('sm', me); bpy.context.scene.collection.objects.link(ob)
    me.from_pydata(d['VP'].tolist(), [], faces[keep].tolist())
    uvl = me.uv_layers.new(name='UV')
    tri_uv = d['UV'][d['T'][keep]].reshape(-1, 2)
    # from_pydata keeps face / loop order for triangles: loop i = corner i
    uvl.data.foreach_set('uv', tri_uv.astype(np.float32).ravel())
    nmat = int(d['MAT'].max()) + 1
    for k in range(nmat): me.materials.append(bpy.data.materials.new('m%d' % k))
    me.polygons.foreach_set('material_index', d['MAT'][keep].astype(np.int32))
    # back to quads (the garments were modelled in quads): Catmull-Clark on triangles leaves bumps
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.join_triangles(bm, faces=bm.faces[:], cmp_seam=False, cmp_sharp=False, cmp_uvs=True, cmp_vcols=False,
                             cmp_materials=True, angle_face_threshold=math.radians(40), angle_shape_threshold=math.radians(40))
    bm.to_mesh(me); bm.free()
    assert len(me.vertices) == nv, 'vertex count changed'
    # hard edges: creased (the shape keeps its edge) and sharp (the shading keeps it)
    ekeys = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ekeys); ekeys = ekeys.reshape(-1, 2)
    flag = np.array([(min(a, b), max(a, b)) in sharp for a, b in ekeys], bool)
    if flag.any():
        cr = me.attributes.get('crease_edge') or me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
        cr.data.foreach_set('value', flag.astype(np.float32))
        sh = me.attributes.get('sharp_edge') or me.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE')
        sh.data.foreach_set('value', flag)
    me.shade_smooth()
    # skin weights + cloth attribute
    groups = {}
    for i in range(nv):
        for j, w in zip(d['J'][i], d['W'][i]):
            if w <= 0: continue
            g = groups.get(int(j))
            if g is None: g = groups[int(j)] = ob.vertex_groups.new(name='j%d' % int(j))
            g.add([i], float(w), 'ADD')
    cl = me.attributes.new('cloth', 'FLOAT', 'POINT'); cl.data.foreach_set('value', d['CL'].astype(np.float32))
    md = ob.modifiers.new('S', 'SUBSURF'); md.levels = 1; md.render_levels = 1; md.quality = 3
    md.uv_smooth = 'PRESERVE_BOUNDARIES'; md.boundary_smooth = 'ALL'; md.use_creases = True; md.use_limit_surface = True
    return ob, int(flag.sum())


def evaluate(ob, cage):
    me = ob.data
    me.vertices.foreach_set('co', cage.astype(np.float32).ravel()); me.update()
    dg = bpy.context.evaluated_depsgraph_get(); oe = ob.evaluated_get(dg); m2 = oe.to_mesh()
    co = np.zeros(len(m2.vertices) * 3, np.float32); m2.vertices.foreach_get('co', co)
    return oe, m2, co.reshape(-1, 3).astype(np.float64)


class Body:
    """The athlete's skin (BodyMx, 'Skin' primitive) at the bind pose, one BVH per body shape (basis + slim / strong /
    curvy), to keep garments a few mm outside it: where a garment ran through the skin at a shallow angle, the line
    where they cross (necklines, hems, hat bands) was drawn as a ragged zig-zag."""
    def __init__(self, G):
        m = next(x for x in G.g['meshes'] if x['name'] == 'BodyMx')
        mats = G.g['materials']
        pr = next(p for p in m['primitives'] if mats[p.get('material', 0)]['name'] == 'Skin')
        self.P = G.read(pr['attributes']['POSITION']).astype(np.float64)
        self.T = G.read(pr['indices']).astype(np.int64).reshape(-1, 3)
        names = (m.get('extras') or {}).get('targetNames', [])
        self.D = {nm: G.read(t['POSITION']).astype(np.float64) for nm, t in zip(names, pr.get('targets', []))}
        self.cache = {}

    def bvh(self, name):
        if name not in self.cache:
            P = self.P + self.D[name] if name in self.D else self.P
            self.cache[name] = BVHTree.FromPolygons(P.tolist(), self.T.tolist())
        return self.cache[name]


def boundary_edges(ob):
    me = ob.data
    ev = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ev); ev = ev.reshape(-1, 2)
    use = np.zeros(len(me.edges), np.int32)
    ek = {(min(a, b), max(a, b)): i for i, (a, b) in enumerate(ev)}
    for poly in me.polygons:
        vs = list(poly.vertices)
        for k in range(len(vs)):
            a, b = vs[k], vs[(k + 1) % len(vs)]; use[ek[(min(a, b), max(a, b))]] += 1
    return ev, ev[use == 1]


def boundary_loops(ob):
    """The mesh's openings: lists of vertex ids, one per connected ring of open edges."""
    _, be = boundary_edges(ob)
    par = {}
    def find(a):
        while par.setdefault(a, a) != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b in be: par[find(int(a))] = find(int(b))
    loops = {}
    for v in list(par): loops.setdefault(find(v), []).append(v)
    return list(loops.values())


def neck_loop(ob, cage):
    """The neck opening of a top: the highest ring of open edges near the middle (sleeves / hems are lower or wider)."""
    best = None
    for L in boundary_loops(ob):
        c = cage[L]
        if abs(c[:, 0].mean()) < 0.06 and np.abs(c[:, 0]).max() < 0.16 and (best is None or c[:, 1].mean() > cage[best][:, 1].mean()): best = L
    return best


def edge_falloff(ob, cage, near=0.02, far=0.04, skip=None):
    """1 within `near` (m, along the surface) of the mesh's open edges, fading to 0 at `far`: the skin / garment junction
    is only seen at openings (necklines, hems, sleeve ends, hat bands); further in, the garment covers the skin.
    skip: vertex ids of openings to leave out."""
    me = ob.data; n = len(cage)
    ev, be = boundary_edges(ob)
    skip = set(skip or ())
    dist = np.full(n, np.inf); hp = []
    for a, b in be:
        for v in (a, b):
            if v in skip: continue
            if dist[v] > 0: dist[v] = 0; heapq.heappush(hp, (0.0, int(v)))
    nb = [[] for _ in range(n)]
    for a, b in ev:
        L = float(np.linalg.norm(cage[a] - cage[b])); nb[a].append((b, L)); nb[b].append((a, L))
    while hp:
        dv, v = heapq.heappop(hp)
        if dv > dist[v] or dv > far: continue
        for u, L in nb[v]:
            if dv + L < dist[u]: dist[u] = dv + L; heapq.heappush(hp, (dist[u], u))
    return np.clip((far - dist) / (far - near), 0, 1)


def clear_body(ob, cage, bvh, gap, wedge, edge):
    """Push the cage out until the subdivided surface's vertex points are >= gap outside the skin (where wedge > 0).
    Near the openings (edge = 1) it also lifts cloth that sank deep into the body - up to OPEN_LIFT: the hoodie / tee /
    sweater collar fronts ran ~2 cm inside the neck, so the neck skin hung over them in ragged teeth."""
    if bvh is None or not np.any(gap) or not wedge.any(): return cage, 0, 0.0
    gap = np.broadcast_to(np.asarray(gap, np.float64), (len(cage),))
    depth = 0.012 + (OPEN_LIFT - 0.012) * edge; cap = MAX_LIFT + (OPEN_LIFT - MAX_LIFT) * edge
    me = ob.data; n = len(cage)
    ev = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ev); ev = ev.reshape(-1, 2)
    total = np.zeros(n)
    for _ in range(4):
        oe, m2, co = evaluate(ob, cage); oe.to_mesh_clear()
        need = np.zeros(n); dirs = np.zeros((n, 3))
        for i in range(n):
            loc, nor, _, dist = bvh.find_nearest(co[i].tolist(), 0.05)
            if loc is None: continue
            sd = float(np.dot(co[i] - np.array(loc), np.array(nor)))
            if wedge[i] > 0 and -depth[i] < sd < gap[i]: need[i] = (gap[i] - sd) * wedge[i]; dirs[i] = nor
        if need.max() < 1e-5: break
        for _ in range(2):   # spread a little to the neighbours (no dents), never lowering a vertex's own need
            acc = np.zeros(n); cnt = np.zeros(n)
            np.add.at(acc, ev[:, 0], need[ev[:, 1]]); np.add.at(acc, ev[:, 1], need[ev[:, 0]])
            np.add.at(cnt, ev[:, 0], 1); np.add.at(cnt, ev[:, 1], 1)
            need = np.maximum(need, 0.5 * acc / np.maximum(cnt, 1))
        nr = np.zeros(n * 3, np.float32); me.vertices.foreach_set('co', cage.astype(np.float32).ravel()); me.update()
        me.vertex_normals.foreach_get('vector', nr); nr = nr.reshape(-1, 3)
        d = np.where(np.linalg.norm(dirs, axis=1, keepdims=True) > 0, dirs, nr)
        step = np.minimum(need, cap - total); total += step
        cage = cage + step[:, None] * d
    return cage, int((total > 1e-4).sum()), float(total.max())


def neck_expand(ob, cage, bvh, neck, gap):
    """Tops: the neckline ring was smaller than the neck (the tee / sweater / hoodie collar fronts ran up to ~2.5 cm inside
    it), so the neck skin hung over the collar in ragged teeth. Widen the neckline radially from the neck's axis until it
    clears the skin by `gap`. The push is one smooth field over (angle round the neck, height), so a folded rib collar's
    inner and outer layers move together (pushing each vertex along the skin normal crumpled them through each other)."""
    if bvh is None or neck is None: return cage, 0.0
    n = len(cage); NA, H0, H1, DY = 64, -0.12, 0.04, 0.01
    ring = cage[neck]; cx, cz = ring[:, 0].mean(), ring[:, 2].mean(); ya = ring[:, 1].min()
    ny = int(round((H1 - H0) / DY)) + 1
    total = np.zeros(n)
    for _ in range(4):
        oe, m2, co = evaluate(ob, cage); oe.to_mesh_clear(); co = co[:n]
        rx, rz = co[:, 0] - cx, co[:, 2] - cz; r = np.hypot(rx, rz)
        h = co[:, 1] - ya
        sel = np.flatnonzero((h > H0) & (h < H1) & (r < 0.17) & (r > 1e-4))
        ang = np.arctan2(rz, rx); ai = np.round((ang + np.pi) / (2 * np.pi) * NA).astype(int) % NA
        hi = np.clip(np.round((h - H0) / DY).astype(int), 0, ny - 1)
        F = np.zeros((NA, ny))
        for i in sel:
            loc, nor, _, R = bvh.ray_cast((cx, co[i, 1], cz), (rx[i] / r[i], 0.0, rz[i] / r[i]), 0.3)
            if loc is None: continue
            need = R + gap - r[i]
            if need > 0: F[ai[i], hi[i]] = max(F[ai[i], hi[i]], need)
        if F.max() < 2e-4: break
        for _ in range(2):   # spread (never lower), then blur: angle is circular, height is not
            F = np.maximum.reduce([F, np.roll(F, 1, 0), np.roll(F, -1, 0), np.pad(F, ((0, 0), (1, 0)))[:, :-1], np.pad(F, ((0, 0), (0, 1)))[:, 1:]])
        for _ in range(3):
            F = 0.25 * np.roll(F, 1, 0) + 0.5 * F + 0.25 * np.roll(F, -1, 0)
            F = 0.25 * np.pad(F, ((0, 0), (1, 0)), mode='edge')[:, :-1] + 0.5 * F + 0.25 * np.pad(F, ((0, 0), (0, 1)), mode='edge')[:, 1:]
        w = np.clip((0.17 - r) / 0.05, 0, 1) * (h > H0) * (h < H1)
        d = F[ai, hi] * w
        d = np.minimum(d, OPEN_LIFT - total); total += d
        dirn = np.stack([rx / np.maximum(r, 1e-6), np.zeros(n), rz / np.maximum(r, 1e-6)], 1)
        cage = cage + d[:, None] * dirn
    return cage, float(total.max())


def fitted_cage(ob, target):
    """Move the cage OUT along its normals until the subdivided surface keeps the original volume. The push is a
    smoothed scalar field (neighbour averaging), so it restores the size without copying every little bump of the coarse
    mesh (fitting the exact old vertices left ripples at hems and ridges on tank tops)."""
    me = ob.data; n = len(target); cage = target.copy()
    ev = np.zeros(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ev); ev = ev.reshape(-1, 2)
    deg = np.bincount(ev.ravel(), minlength=n).astype(np.float64)
    me.vertices.foreach_set('co', target.astype(np.float32).ravel()); me.update()
    nr = np.zeros(n * 3, np.float32); me.vertex_normals.foreach_get('vector', nr); nr = nr.reshape(-1, 3).astype(np.float64)
    push = np.zeros(n)
    for _ in range(FIT_ITERS):
        oe, m2, co = evaluate(ob, cage); oe.to_mesh_clear()
        r = np.einsum('ij,ij->i', target - co[:n], nr)
        for _ in range(SMOOTH_PASSES):   # neighbour average (keeps it low-frequency)
            acc = np.zeros(n); np.add.at(acc, ev[:, 0], r[ev[:, 1]]); np.add.at(acc, ev[:, 1], r[ev[:, 0]])
            r = 0.5 * r + 0.5 * acc / np.maximum(deg, 1)
        push += r; cage = target + push[:, None] * nr
    oe, m2, co = evaluate(ob, cage); oe.to_mesh_clear()
    err = np.abs(np.einsum('ij,ij->i', target - co[:n], nr))
    return cage, float(np.percentile(err, 95))


def smooth_mesh(G, mi, body=None):
    mesh = G.g['meshes'][mi]
    d = gather(G, mesh)
    f = np.sort(d['inv'][d['T']], axis=1)
    if len(np.unique(f, axis=0)) < len(f):   # two layers on the same vertices (welding made them one): leave it alone
        print('  %-16s skipped: coincident faces after welding' % mesh['name']); return
    sharp = sharp_edges(d)
    ob, nsharp = build_object(d, sharp)
    n = len(d['VP'])
    shapes = [d['VP']] + [d['VP'] + t for t in d['TP']]
    tnames = ['basis'] + list((mesh.get('extras') or {}).get('targetNames', []))[:d['ntg']]
    nm = mesh['name']; kind = 'hair' if nm.startswith('Hair') else 'head' if nm in ('Beanie', 'Bucket', 'hat_crown', 'Headband', 'Visor', 'SkiMask', 'Torus') else 'cloth'
    gap = 0 if (body is None or nm in NO_GAP) else GAP[kind]
    if nm in UNDER: gap *= 0.5
    # plain subdivision shrink, for the log
    oe, m2, co = evaluate(ob, d['VP']); shrink = np.linalg.norm(co[:n] - d['VP'], axis=1).max(); oe.to_mesh_clear()
    res = []; errs = []; pushed = (0, 0.0)
    for si, S in enumerate(shapes):
        cage, err = fitted_cage(ob, S); errs.append(err)
        if gap:
            bvh = body.bvh(tnames[si] if si < len(tnames) else 'basis')
            if si == 0:
                neck = neck_loop(ob, S) if nm in NECK else None
                edge = edge_falloff(ob, S)
                wedge = edge if kind != 'cloth' else np.ones(len(S))   # clothes: everywhere (cloth lying ON the skin flickers between hidden / shown skin = teeth)
                g = gap + ANKLE_GAP * edge * (S[:, 1] < 0.5) * (kind == 'cloth' and nm not in UNDER)   # bottoms' ankle hems sit over the socks
                # only tops get the deep lift, at their cuffs / hems (the neckline is widened by neck_expand instead)
                edge = edge_falloff(ob, S, skip=neck) if nm in DEEP else np.zeros(len(S))
                g = g + OPEN_GAP * edge                                # ... and a little more room there
            if neck is not None:
                cage, nl = neck_expand(ob, cage, bvh, neck, gap + OPEN_GAP)
                if si == 0: print('  %-15s neckline widened by up to %.1f mm' % (nm, nl * 1000))
            cage, npush, mpush = clear_body(ob, cage, bvh, g, wedge, edge)
            if si == 0: pushed = (npush, mpush)
        oe, m2, co = evaluate(ob, cage)
        m2.calc_loop_triangles()
        cn = np.zeros(len(m2.loops) * 3, np.float32); m2.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
        if si == 0:
            lv = np.zeros(len(m2.loops), np.int32); m2.loops.foreach_get('vertex_index', lv)
            uv = np.zeros(len(m2.loops) * 2, np.float32); m2.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
            lt = np.zeros(len(m2.loop_triangles) * 3, np.int32); m2.loop_triangles.foreach_get('loops', lt); lt = lt.reshape(-1, 3)
            tm = np.zeros(len(m2.loop_triangles), np.int32); m2.loop_triangles.foreach_get('material_index', tm)
            cl = np.zeros(len(m2.vertices), np.float32); m2.attributes['cloth'].data.foreach_get('value', cl)
            gname = {g.index: int(g.name[1:]) for g in ob.vertex_groups}
            JW = []
            for v in m2.vertices:
                gw = sorted(((g.weight, gname[g.group]) for g in v.groups if g.weight > 0), reverse=True)[:4]
                JW.append(gw)
            base = dict(lv=lv, uv=uv, lt=lt, tm=tm, cl=cl, JW=JW)
        res.append((co, cn))
        oe.to_mesh_clear()
    bpy.data.objects.remove(ob);
    # glTF vertices: one per (vertex, uv, normal) corner combination, per material
    lv, uv, lt, tm, cl, JW = base['lv'], base['uv'], base['lt'], base['tm'], base['cl'], base['JW']
    co0, cn0 = res[0]
    jtype = np.uint8 if max((j for gw in JW for _, j in gw), default=0) < 256 else np.uint16
    old = mesh['primitives']
    prims = []
    ntri = 0
    for k, pr in enumerate(old):
        tris = lt[tm == k]
        if not len(tris): continue
        corners = tris.ravel()
        key = np.concatenate([lv[corners][:, None].astype(np.float64), np.round(uv[corners], 5), np.round(cn0[corners], 4)], axis=1)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
        rep = corners[first]; vi = lv[rep]
        J = np.zeros((len(rep), 4), jtype); W = np.zeros((len(rep), 4), np.float32)
        for r, v in enumerate(vi):
            gw = JW[v]; s = sum(w for w, _ in gw) or 1.0
            for c, (w, j) in enumerate(gw): J[r, c] = j; W[r, c] = w / s
        at = dict(pr['attributes'])
        at['POSITION'] = G.add(co0[vi].astype(np.float32), 34962, minmax=True)
        at['NORMAL'] = G.add(cn0[rep].astype(np.float32), 34962)
        if 'TEXCOORD_0' in at: at['TEXCOORD_0'] = G.add(uv[rep].astype(np.float32), 34962)
        W8 = np.round(W * 255).astype(np.int64); W8[np.arange(len(W8)), W8.argmax(1)] += 255 - W8.sum(1)   # normalized bytes, sum 255
        at['JOINTS_0'] = G.add(J, 34962); at['WEIGHTS_0'] = G.add(W8.astype(np.uint8), 34962); G.g['accessors'][at['WEIGHTS_0']]['normalized'] = True
        if '_CLOTH' in at: at['_CLOTH'] = G.add_sparse(cl[vi].astype(np.float32)[:, None])
        np_ = dict(pr); np_['attributes'] = at
        idx = inv.reshape(-1, 3)
        np_['indices'] = G.add(idx.astype(np.uint32 if len(rep) > 65535 else np.uint16).ravel(), 34963)
        if d['ntg']:
            tg = []
            for t in range(d['ntg']):
                cok, cnk = res[t + 1]
                tt = {'POSITION': G.add_sparse((cok[vi] - co0[vi]).astype(np.float32), minmax=True, eps=2e-4)}   # (rows moving < 0.2 mm / turning < ~2 deg are left out)
                if 'NORMAL' in pr['targets'][t]: tt['NORMAL'] = G.add_sparse((cnk[rep] - cn0[rep]).astype(np.float32), eps=0.03)
                tg.append(tt)
            np_['targets'] = tg
        prims.append(np_); ntri += len(idx)
    old_tris = sum(G.g['accessors'][p['indices']]['count'] // 3 for p in old)
    mesh['primitives'] = prims
    print('  %-15s %5d -> %6d tris, %2d hard edges, shrink %4.1f mm -> %.2f mm, %4d verts lifted off the skin (max %.1f mm)'
          % (mesh['name'], old_tris, ntri, nsharp, shrink * 1000, max(errs) * 1000, pushed[0], pushed[1] * 1000))


TOP_NODES = {'tee': 'Shirt_tee', 'polo': 'Polo', 'tank': 'Shirt_tank', 'dress': 'Dress', 'long': 'Shirt_long',
             'hoodie': 'Hoodie', 'sweater': 'Sweater', 'jersey': 'Jersey'}   # node names (models.js OUTFIT_MESHES.top)


def _kd_nearest(Q, P):
    """top_hide._nearest with Blender's KD tree (no scipy in Blender's Python)."""
    from mathutils.kdtree import KDTree
    kd = KDTree(len(Q))
    for k, q in enumerate(Q): kd.insert(q.tolist(), k)
    kd.balance()
    i = np.empty(len(P), np.int64); d = np.empty(len(P))
    for k, p in enumerate(P): _, i[k], d[k] = kd.find(p.tolist())
    return d, i


def rehide_tops(G):
    """Recompute the body's _HIDE_TOP mask (blender/top_hide.py) from the smoothed tops: the old mask was made for the
    coarse tops, so skin the new surface no longer covers the same way showed as specks / teeth at necklines."""
    import os
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'blender'))
    import top_hide
    top_hide._nearest = _kd_nearest
    m = next(x for x in G.g['meshes'] if x['name'] == 'BodyMx'); p0 = m['primitives'][0]
    P = G.read(p0['attributes']['POSITION']).astype(np.float64); NB = G.read(p0['attributes']['NORMAL']).astype(np.float64)
    tops = {}
    for name, node in TOP_NODES.items():
        nd = next((n for n in G.g['nodes'] if n.get('name') == node and 'mesh' in n), None)
        if nd is None: print('  (no node', node, ')'); continue
        Q, NQ, T = [], [], []
        for p in G.g['meshes'][nd['mesh']]['primitives']:
            q = G.read(p['attributes']['POSITION']).astype(np.float64)
            T.append(G.read(p['indices']).reshape(-1, 3).astype(np.int64) + sum(len(x) for x in Q))
            Q.append(q); NQ.append(G.read(p['attributes']['NORMAL']).astype(np.float64))
        tops[name] = (np.concatenate(Q), np.concatenate(NQ), np.concatenate(T))
    bits = top_hide.hide_top_bits(P, NB, tops)
    old = G.read(p0['attributes']['_HIDE_TOP'])[:, 0].astype(np.int64) if '_HIDE_TOP' in p0['attributes'] else np.zeros(len(P), np.int64)
    p0['attributes']['_HIDE_TOP'] = G.add(bits.astype(np.float32), 34962)
    for k, name in enumerate(top_hide.TOP_ORDER):
        print('  %-8s hides %5d skin vertices (was %5d)' % (name, int(((bits.astype(np.int64) >> k) & 1).sum()), int(((old >> k) & 1).sum())))


def run(path, body):
    G = Glb(path)
    ex = G.g['asset'].setdefault('extras', {})
    done = set(ex.get('patched', []))
    if TAG in done: print(path, ': already smoothed'); return
    every = 'athlete.glb' not in path
    print(path)
    for mi, m in enumerate(G.g['meshes']):
        if every or m['name'] in SMOOTH: smooth_mesh(G, mi, body)
    if not every: rehide_tops(G); done.add('hidetop_v214')
    done.add(TAG); ex['patched'] = sorted(done)
    G.save(path); print('  wrote', path)


if __name__ == '__main__':   # (tools/bake_ao.py imports the Glb reader / writer from here)
  bpy.ops.wm.read_factory_settings(use_empty=True)
  args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
  ath = next((p for p in args if p.endswith('athlete.glb')), None)
  BODY = Body(Glb(ath)) if ath else None   # (bottoms.glb has no body: give athlete.glb too, it is skipped if already done)
  for p in args: run(p, BODY)
