"""v2.24 cosmetics -> assets/models/cosmetics.glb, skinned to the athlete's skeleton (owner: build them in Blender,
rigged, not in code).

Run headless on the saved rig (no character rebuild), after any change to athlete.glb:
  /Applications/Blender.app/Contents/MacOS/Blender --background blender/athlete.blend --python blender/build_cosmetics.py
  (add `-- --save` to also write blender/cosmetics.blend to open and edit by hand)

What it builds (one object each; the game binds them to every athlete's bones by name, like the extra shoes):
  CosHair_<afro|curls|mohawk|spiky>            hair styles (over the Hair_buzz / Hair_short base)
  CosHead_<halo|catears|horns|partyhat|viking|headphones>
  CosCrown                                      the Pickle King's crown
  CosGlasses_<round|aviator|star|heart|shield>, CosEars_<studs|hoops|diamonds>, CosWatch_<sport|gold|smart>
  CosNeck_<gold|cuban|pearls|medallion>_<top>   a necklace per top it lies on (tee, polo, tank, ...); silver = gold's mesh

They are FITTED to the athlete as the game draws it: the bind-pose positions of the final meshes in
assets/models/athlete.glb (after tools/patch_athlete_glb.py / smooth_models.py), measured the same way the game's old
code did (cosmetics.js, v2.10-v2.23): the skull (body vertices >= 60% on the head bone) as an ellipsoid, the eyes (the
Sunglasses mesh), the ear lobes, the left wrist (the Wristbands mesh) and, per top, the surface round the neck (rays
cast from the neck axis against the top + skin). Every piece is fitted again for each body shape -> shape keys slim /
strong / curvy (the old code measured a body with all three shapes on at once). Pieces that depend on the hair get a
key per hair style (hair_<id>): the fun headwear (hair_afro / curls / mohawk / spiky) and the crown (every style).
The watch gets 'over' (over a long sleeve's wristband). Weights: head pieces are rigid on the head bone; necklaces and
watches copy the weights of the nearest top / skin / wristband point (they bend with the fabric under them).

Materials are named Cos_* with plain PBR values; the game swaps in its own (tinted per look: hair colour, headwear
colour, the party hat's stripes). The crown's centre, point tips and radius per hair style travel as node extras
(object property 'pb', JSON) for the rank smoke / sparkles.
Coordinates: everything is computed in glTF / three.js space (Y up, the athlete faces -Z) and turned into Blender's
(x, -z, y) at the end.
"""
import bpy, bmesh, math, os, sys, json
import numpy as np
from mathutils import Vector, Matrix, kdtree
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(ROOT, 'tools'))
import pb_lib
from smooth_models import Glb

SAVE = '--save' in sys.argv
PI = math.pi
SHAPES = [None, 'slim', 'strong', 'curvy']   # None = the basis ('athletic')
TOPS = {'tee': 'Shirt_tee', 'polo': 'Polo', 'tank': 'Shirt_tank', 'dress': 'Dress', 'long': 'Shirt_long', 'hoodie': 'Hoodie',
        'sweater': 'Sweater', 'jersey': 'Jersey'}
HAIRS = ['short', 'buzz', 'ponytail', 'bun', 'long', 'none', 'afro', 'curls', 'mohawk', 'spiky']
HAIR_MESH = {'short': 'Hair_short', 'buzz': 'Hair_buzz', 'ponytail': 'Hair_ponytail', 'bun': 'Hair_bun', 'long': 'Hair_long',
             'none': None, 'afro': 'Hair_buzz', 'curls': 'Hair_buzz', 'mohawk': 'Hair_buzz', 'spiky': 'Hair_short'}
PROC_HAIR = {'afro': dict(k=1.5, up=0.075), 'curls': dict(k=1.13, up=0.02), 'mohawk': dict(k=1.0, up=0.06), 'spiky': dict(k=1.08, up=0.045)}
BASE_HAIR = 'short'   # (the default look's hair: the crown's basis)


# ---------------------------------------------------------------- small maths (glTF space)
def V(x, y, z): return np.array([x, y, z], float)
def nrm(v): n = np.linalg.norm(v); return v / n if n > 1e-12 else v
def T(x, y, z): m = np.eye(4); m[:3, 3] = (x, y, z); return m
def S(x, y, z): return np.diag([x, y, z, 1.0])
def Rx(a): c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1.0]])
def Ry(a): c, s = math.cos(a), math.sin(a); return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1.0]])
def Rz(a): c, s = math.cos(a), math.sin(a); return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1.0]])
def euler(x, y, z): return Rx(x) @ Ry(y) @ Rz(z)   # three.js Euler 'XYZ'
def m3(R): m = np.eye(4); m[:3, :3] = R; return m
def from_unit(a, b):   # three.js Quaternion.setFromUnitVectors
    q = Vector(nrm(a)).rotation_difference(Vector(nrm(b))); return m3(np.array(q.to_matrix()))
def look_at(pos, target, up=(0, 1, 0)):   # rotation of a (non-camera) Object3D.lookAt: +Z toward the target
    z = nrm(np.asarray(target, float) - pos)
    x = np.cross(up, z)
    if np.linalg.norm(x) < 1e-9: x = np.cross((0, 0, 1) if abs(z[1]) > 0.99 else (0, 1, 0), z)
    x = nrm(x); y = np.cross(z, x); return m3(np.stack([x, y, z], 1))
def obj(pos=(0, 0, 0), rot=None, scale=(1, 1, 1)):   # an Object3D's matrix (position, rotation matrix, scale)
    return T(*pos) @ (rot if rot is not None else np.eye(4)) @ S(*scale)


class Piece:
    """A mesh piece: V (n x 3, glTF space), F (faces), mat name, uv (per vertex, three.js convention), angle (sharp edges
    above this many degrees; None = all smooth), weld (merge coincident vertices)."""
    def __init__(self, V, F, mat, uv=None, angle=None, weld=True):
        self.V = np.asarray(V, float); self.F = [tuple(f) for f in F]; self.mat = mat; self.uv = uv; self.angle = angle; self.weld = weld

    def xf(self, M):
        P = np.c_[self.V, np.ones(len(self.V))] @ M.T; self.V = P[:, :3]; return self


# ---------------------------------------------------------------- three.js primitives (same vertex order / winding)
def cylinder(rt, rb, h, radial, hseg=1, open_ended=False):
    V_, F, UV, grid = [], [], [], []
    hh = h / 2
    for y in range(hseg + 1):
        v = y / hseg; r = v * (rb - rt) + rt; row = []
        for x in range(radial + 1):
            u = x / radial; th = u * 2 * PI
            row.append(len(V_)); V_.append((r * math.sin(th), -v * h + hh, r * math.cos(th))); UV.append((u, 1 - v))
        grid.append(row)
    for x in range(radial):
        for y in range(hseg):
            a, b, c, d = grid[y][x], grid[y + 1][x], grid[y + 1][x + 1], grid[y][x + 1]
            if rt > 0 or y != 0: F.append((a, b, d))
            if rb > 0 or y != hseg - 1: F.append((b, c, d))
    if not open_ended:
        for top in (True, False):
            r = rt if top else rb
            if r <= 0: continue
            sg = 1 if top else -1; c0 = len(V_)
            for x in range(radial): V_.append((0, hh * sg, 0)); UV.append((0.5, 0.5))
            e0 = len(V_)
            for x in range(radial + 1):
                th = x / radial * 2 * PI; V_.append((r * math.sin(th), hh * sg, r * math.cos(th))); UV.append((0.5, 0.5))
            for x in range(radial):
                c, i = c0 + x, e0 + x
                F.append((i, i + 1, c) if top else (i + 1, i, c))
    return np.array(V_, float), F, UV


def cone(r, h, radial, hseg=1, open_ended=False): return cylinder(0, r, h, radial, hseg, open_ended)


def torus(R, tube, radial, tubular):
    V_, F = [], []
    for j in range(radial + 1):
        for i in range(tubular + 1):
            u = i / tubular * 2 * PI; v = j / radial * 2 * PI
            V_.append(((R + tube * math.cos(v)) * math.cos(u), (R + tube * math.cos(v)) * math.sin(u), tube * math.sin(v)))
    for j in range(1, radial + 1):
        for i in range(1, tubular + 1):
            a = (tubular + 1) * j + i - 1; b = (tubular + 1) * (j - 1) + i - 1; c = (tubular + 1) * (j - 1) + i; d = (tubular + 1) * j + i
            F += [(a, b, d), (b, c, d)]
    return np.array(V_, float), F


def sphere(r, ws, hs):
    V_, F, grid = [], [], []
    for iy in range(hs + 1):
        v = iy / hs; row = []
        for ix in range(ws + 1):
            u = ix / ws; row.append(len(V_))
            V_.append((-r * math.cos(u * 2 * PI) * math.sin(v * PI), r * math.cos(v * PI), r * math.sin(u * 2 * PI) * math.sin(v * PI)))
        grid.append(row)
    for iy in range(hs):
        for ix in range(ws):
            a, b, c, d = grid[iy][ix + 1], grid[iy][ix], grid[iy + 1][ix], grid[iy + 1][ix + 1]
            if iy != 0: F.append((a, b, d))
            if iy != hs - 1: F.append((b, c, d))
    return np.array(V_, float), F


def octahedron(r):
    V_ = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float) * r
    I = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2]
    return V_, [tuple(I[k:k + 3]) for k in range(0, 24, 3)]


def box(w, h, d):
    x, y, z = w / 2, h / 2, d / 2
    V_ = np.array([[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], float)
    F = [(4, 5, 6, 7), (1, 0, 3, 2), (5, 1, 2, 6), (0, 4, 7, 3), (7, 6, 2, 3), (0, 1, 5, 4)]
    return V_, F


def shape_fill(O):   # three.js ShapeGeometry of an outline (x, y) in the z = 0 plane, facing +z
    area = sum(O[i][0] * O[(i + 1) % len(O)][1] - O[(i + 1) % len(O)][0] * O[i][1] for i in range(len(O)))
    pts = list(O) if area > 0 else list(reversed(O))
    tris = tessellate_polygon([[Vector((x, y, 0)) for x, y in pts]])
    F = []
    for t in tris:   # (keep counter-clockwise seen from +z)
        a, b, c = [pts[i] for i in t]
        F.append(tuple(t) if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 else (t[0], t[2], t[1]))
    return np.array([(x, y, 0) for x, y in pts], float), F


def tube(pts, rad, seg=10, closed=False):   # cosmetics.js cosTube: a tube along points, radius per point
    n = len(pts); R = seg; P, F = [], []
    prevN = None
    for i in range(n):
        a = pts[(i - 1) % n] if closed else pts[max(0, i - 1)]
        b = pts[(i + 1) % n] if closed else pts[min(n - 1, i + 1)]
        t = nrm(np.asarray(b) - a)
        nn = prevN - t * prevN.dot(t) if prevN is not None else V(0, 1, 0) - t * t[1]
        if nn.dot(nn) < 1e-6: nn = V(1, 0, 0) - t * t[0]
        nn = nrm(nn); prevN = nn; bb = np.cross(t, nn)
        r = rad(i / (n - 1), i) if callable(rad) else rad
        for k in range(R):
            a2 = k / R * 2 * PI; P.append(np.asarray(pts[i]) + nn * math.cos(a2) * r + bb * math.sin(a2) * r)
    segs = n if closed else n - 1
    for i in range(segs):
        for k in range(R):
            a = i * R + k; b = i * R + (k + 1) % R; c = ((i + 1) % n) * R + (k + 1) % R; d = ((i + 1) % n) * R + k
            F += [(a, d, b), (b, d, c)]
    return np.array(P, float), F


def smooth_pts(pts, it, closed):   # cosSmooth
    P = [np.asarray(p, float) for p in pts]
    for _ in range(it):
        n = len(P)
        P = [P[(i - 1) % n if closed else max(0, i - 1)] * 0.25 + P[i] * 0.5 + P[(i + 1) % n if closed else min(n - 1, i + 1)] * 0.25 for i in range(n)]
    return P


def vnoise_hash(x, y, z):
    s = math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - math.floor(s)


def vnoise(x, y, z):
    X, Y, Z = math.floor(x), math.floor(y), math.floor(z); fx, fy, fz = x - X, y - Y, z - Z
    s = lambda t: t * t * (3 - 2 * t); u, v, w = s(fx), s(fy), s(fz)
    h = lambda a, b, c: vnoise_hash(X + a, Y + b, Z + c); l = lambda a, b, t: a + (b - a) * t
    return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w)


def cap(E, theta_max, infl, NA=64, NT=22):   # cosCap: a cap over an ellipsoid down to a polar limit per azimuth
    P, F = [], []
    for j in range(NT + 1):
        for i in range(NA):
            az = i / NA * 2 * PI; th = theta_max(az) * j / NT
            d = (math.sin(th) * math.sin(az), math.cos(th), -math.sin(th) * math.cos(az)); k = infl(d, th, az)
            P.append((E['cx'] + d[0] * E['rx'] * k, E['cy'] + d[1] * E['ry'] * k, E['cz'] + d[2] * E['rz'] * k))
    for j in range(NT):
        for i in range(NA):
            a = j * NA + i; b = j * NA + (i + 1) % NA; c = (j + 1) * NA + (i + 1) % NA; d = (j + 1) * NA + i
            F += [(a, b, d), (b, c, d)]
    return np.array(P, float), F


def hair_y(E, az, lo=0.3): return E['cy'] + E['ry'] * (0.42 - (0.42 + lo) * ((1 - math.cos(az)) / 2) ** 0.8)
def theta_at(Ep, y): return math.acos(max(-0.99, min(0.99, (y - Ep['cy']) / Ep['ry'])))


# ---------------------------------------------------------------- the athlete as the game draws it (athlete.glb)
class Athlete:
    def __init__(self, path, rig):
        self.G = G = Glb(path); g = G.g
        self.joints = [g['nodes'][j]['name'] for j in g['skins'][0]['joints']]
        self.nodes = {n['name']: n for n in g['nodes'] if 'name' in n and 'mesh' in n}
        self.rig = rig

    def mesh(self, node, shape=None, morph=None, mats=None):
        """Bind-pose positions (glTF space) of a node's primitives with one body shape and other morphs {name: weight}."""
        g = self.G.g; m = g['meshes'][self.nodes[node]['mesh']]; names = (m.get('extras') or {}).get('targetNames', [])
        Ps, Ts, Js, Ws, off = [], [], [], [], 0
        for pr in m['primitives']:
            if mats and g['materials'][pr.get('material', 0)]['name'] not in mats: continue
            P = self.G.read(pr['attributes']['POSITION']).astype(float)
            for nm, t in zip(names, pr.get('targets', [])):
                w = 1.0 if nm == shape else (morph or {}).get(nm, 0.0)
                if w and 'POSITION' in t: P = P + w * self.G.read(t['POSITION'])
            Ts.append(self.G.read(pr['indices']).astype(int).reshape(-1, 3) + off)
            at = pr['attributes']
            J = self.G.read(at['JOINTS_0']).astype(int) if 'JOINTS_0' in at else np.zeros((len(P), 4), int)
            W = self.G.read(at['WEIGHTS_0']).astype(float) if 'WEIGHTS_0' in at else np.zeros((len(P), 4))
            if W.max() > 1.5: W /= 255.0 if W.max() <= 255 else 65535.0
            Ps.append(P); Js.append(J); Ws.append(W); off += len(P)
        return dict(P=np.concatenate(Ps), T=np.concatenate(Ts), J=np.concatenate(Js), W=np.concatenate(Ws))

    def bone(self, name):   # bone head at rest, glTF space
        h = self.rig.matrix_world @ self.rig.data.bones[name].head_local; return V(h.x, h.z, -h.y)


def fit(A, shape):
    """cosFit, for one body shape."""
    F = {'shape': shape}
    body = A.mesh('Body', shape, mats={'Skin'}); F['body'] = body
    hi = A.joints.index('head'); hw = ((body['J'] == hi) * body['W']).sum(1)
    skull = body['P'][hw >= 0.6]; F['skull'] = skull
    top, bot = skull[:, 1].max(), skull[:, 1].min(); H = top - bot
    F['top'], F['bot'], F['H'] = top, bot, H
    best, y = None, top - 0.55 * H
    while y < top - 0.08 * H:
        row = skull[np.abs(skull[:, 1] - y) < 0.006]
        if len(row) >= 6:
            x0, x1, z0, z1 = row[:, 0].min(), row[:, 0].max(), row[:, 2].min(), row[:, 2].max()
            if best is None or x1 - x0 > best['w']: best = dict(w=x1 - x0, y=y, cx=(x0 + x1) / 2, cz=(z0 + z1) / 2, rx=(x1 - x0) / 2, rz=(z1 - z0) / 2)
        y += 0.005 * H / 0.2
    F['E'] = dict(cx=best['cx'], cy=best['y'], cz=best['cz'], rx=best['rx'], ry=top - best['y'], rz=best['rz'])
    # eyes: the original sunglasses (no body shapes of their own) moved with the face under them
    sg = A.mesh('Sunglasses')['P']; lo, hi_ = sg.min(0), sg.max(0)
    eye = dict(cx=(lo[0] + hi_[0]) / 2, cy=(lo[1] + hi_[1]) / 2, z=lo[2], w=hi_[0] - lo[0])
    if shape:
        base = A.mesh('Body', None, mats={'Skin'})['P']; c = V(eye['cx'], eye['cy'], eye['z'])
        near = np.linalg.norm(base - c, axis=1) < 0.05; d = (body['P'] - base)[near].mean(0)
        eye['cx'] += d[0]; eye['cy'] += d[1]; eye['z'] += d[2]
    F['eye'] = eye
    F['ears'] = []
    for s in (-1, 1):
        band = skull[(skull[:, 0] * s > 0) & (skull[:, 1] > eye['cy'] - 0.075 * H / 0.24) & (skull[:, 1] < eye['cy'] + 0.01)]
        mx = (band[:, 0] * s).max() if len(band) else 0
        ear = band[band[:, 0] * s > mx - 0.012 * H / 0.24]
        F['ears'].append(ear[ear[:, 1].argmin()].copy() if len(ear) else V(s * F['E']['rx'], eye['cy'] - 0.04, F['E']['cz']))
    # left wrist (the wristbands, x < 0), plain and over a long sleeve
    for key, over in (('wrist', 0.0), ('wristOver', 1.0)):
        wb = A.mesh('Wristbands', shape, {'over': over}); P = wb['P'][wb['P'][:, 0] < 0]
        c = P.mean(0); F[key] = dict(c=c, r=np.linalg.norm(P - c, axis=1).mean())
        src = []
        for m in (body, wb):
            k = np.linalg.norm(m['P'] - c, axis=1) < 0.09
            src += [(m['P'][i], m['J'][i], m['W'][i]) for i in np.nonzero(k)[0]]
        F[key]['src'] = src
    N = A.bone('neck'); F['N'] = N
    near = lambda P: (P[:, 1] > N[1] - 0.3) & (P[:, 1] < N[1] + 0.05) & (np.abs(P[:, 0]) < 0.2)
    k = near(body['P']); F['skinNeck'] = [(body['P'][i], body['J'][i], body['W'][i]) for i in np.nonzero(k)[0]]
    F['tops'] = {}
    for tid, node in TOPS.items():
        m = A.mesh(node, shape); k = near(m['P'])
        F['tops'][tid] = dict(mesh=m, src=[(m['P'][i], m['J'][i], m['W'][i]) for i in np.nonzero(k)[0]], bvh=None)
    return F


def neck_ray(F, top):
    """cosNeckRay: rays against the top + skin. f(a, y): out from the neck axis, the first layer's outer side (hits within
    4.2 cm of the first); down(a, rr): straight down onto the shoulders at radius rr from the neck axis."""
    T_ = F['tops'][top]
    if T_['bvh'] is None:
        b, m = F['body'], T_['mesh']
        P = np.concatenate([b['P'], m['P']]); Tr = np.concatenate([b['T'], m['T'] + len(b['P'])])
        T_['bvh'] = BVHTree.FromPolygons(P.tolist(), Tr.tolist())
    bvh, N = T_['bvh'], F['N']

    def hits(o, d, far):
        out, t0 = [], 0.0
        while len(out) < 60:
            loc, _, _, dist = bvh.ray_cast(Vector(o + d * t0), Vector(d), far - t0)
            if loc is None: break
            out.append(t0 + dist); t0 = t0 + dist + 1e-4
        return out

    def f(a, y):
        h = hits(V(N[0], y, N[2]), V(math.sin(a), 0, -math.cos(a)), 0.3)
        if not h: return 0.08
        return max(x for x in h if x < h[0] + 0.042)

    def down(a, rr):
        o = V(N[0] + math.sin(a) * rr, N[1] + 0.045, N[2] - math.cos(a) * rr); h = hits(o, V(0, -1, 0), 0.25)
        return o[1] - h[0] if h else N[1] - 0.03
    return f, down


# ---------------------------------------------------------------- builders (lists of Pieces, glTF space)
def head_outer(F, hair):   # cosHeadOuter: the head + hair envelope accessories sit on
    ph = PROC_HAIR.get(hair); E = F['E']; k = ph['k'] if ph else 1.08
    return dict(cx=E['cx'], cy=E['cy'], cz=E['cz'], rx=E['rx'] * k, ry=E['ry'] * k + (ph['up'] * 0.5 if ph else 0.012), rz=E['rz'] * k,
                top=F['top'] + (ph['up'] if ph else 0.012))


def build_hair(F, style, **_):
    E = F['E']
    if style == 'afro':
        A = dict(cx=E['cx'], cy=E['cy'] + E['ry'] * 0.35, cz=E['cz'] + E['rz'] * 0.06, rx=E['rx'] * 1.42, ry=E['ry'] * 1.3, rz=E['rz'] * 1.38)
        v, f = cap(A, lambda az: theta_at(A, hair_y(E, az, 0.45)),
                   lambda d, th, az: 1 + 0.06 * vnoise(d[0] * 9, d[1] * 9, d[2] * 9) + 0.035 * vnoise(d[0] * 24, d[1] * 24, d[2] * 24), 80, 30)
        return [Piece(v, f, 'Cos_Hair')]
    if style == 'curls':
        A = dict(cx=E['cx'], cy=E['cy'] + E['ry'] * 0.05, cz=E['cz'], rx=E['rx'] * 1.08, ry=E['ry'] * 1.08, rz=E['rz'] * 1.08)
        v, f = cap(A, lambda az: theta_at(A, hair_y(E, az, 0.35)),
                   lambda d, th, az: 1 + 0.07 * abs(math.sin(d[0] * 30) * math.sin(d[1] * 30 + 1) * math.sin(d[2] * 30 + 2)) ** 0.5
                   + 0.03 * vnoise(d[0] * 14, d[1] * 14, d[2] * 14), 96, 34)
        return [Piece(v, f, 'Cos_Hair')]
    spikes = []
    if style == 'mohawk':
        for k in range(12):
            th = -1.05 + k / 11 * 2.9; spikes.append(dict(th=abs(th), az=0 if th < 0 else PI, h=0.05 + 0.025 * math.sin(k / 11 * PI), r=0.017))
    else:
        s = [5]
        def rnd(): s[0] = (s[0] * 16807) % 2147483647; return s[0] / 2147483647
        for k in range(46):
            th = math.acos(1 - rnd() * 0.75); az = rnd() * PI * 2; h = 0.03 + rnd() * 0.025; r = 0.012 + rnd() * 0.006
            spikes.append(dict(th=th, az=az, h=h, r=r))
    out = []
    for Sp in spikes:
        d = V(math.sin(Sp['th']) * math.sin(Sp['az']), math.cos(Sp['th']), -math.sin(Sp['th']) * math.cos(Sp['az']))
        base = V(E['cx'] + d[0] * E['rx'], E['cy'] + d[1] * E['ry'], E['cz'] + d[2] * E['rz'])
        n_ = nrm(V(d[0] / E['rx'], d[1] / E['ry'], d[2] / E['rz']))
        n_ = nrm(n_ + (V(0, 1, 0.25) - n_) * (0.3 if style == 'spiky' else 0.15))
        v, f, _ = cone(Sp['r'], Sp['h'], 7, 1)
        out.append(Piece(v, f, 'Cos_Hair', angle=75).xf(T(*base) @ from_unit(V(0, 1, 0), n_) @ T(0, Sp['h'] / 2 - 0.004, 0)))
    return out


def build_headwear(F, id_, hair=BASE_HAIR, **_):
    O = head_outer(F, hair); R = max(O['rx'], O['rz']); out = []
    if id_ == 'halo':
        v, f = torus(R * 0.78, 0.0065, 10, 48)
        out.append(Piece(v, f, 'Cos_Halo').xf(obj((O['cx'], O['top'] + 0.075, O['cz'] + 0.01), euler(PI / 2 - 0.12, 0, 0))))
    elif id_ in ('catears', 'horns'):
        for s in (-1, 1):
            az, th = s * 0.62, 0.62; d = V(math.sin(th) * math.sin(az), math.cos(th), -math.sin(th) * math.cos(az))
            base = V(O['cx'] + d[0] * O['rx'] * 0.97, O['cy'] + d[1] * O['ry'] * 0.97, O['cz'] + d[2] * O['rz'] * 0.97)
            if id_ == 'catears':
                q = euler(-0.15, 0, -s * 0.3)
                v, f, _ = cone(0.036, 0.066, 4, 1); out.append(Piece(v, f, 'Cos_HeadColor', angle=60).xf(T(*base) @ q @ T(0, 0.024, 0) @ S(1, 1, 0.42)))
                v, f, _ = cone(0.023, 0.043, 4, 1); out.append(Piece(v, f, 'Cos_CatInner', angle=60).xf(T(*base) @ q @ T(0, 0.02, -0.005) @ S(1, 1, 0.3)))
            else:
                pts = [V(base[0] + s * 0.022 * t + s * 0.01 * t * t, base[1] + 0.06 * math.sin(t * 1.3), base[2] - 0.012 * t + 0.03 * t * t) for t in (k / 12 for k in range(13))]
                v, f = tube(pts, lambda t, i: 0.014 * (1 - t) + 0.0012, 10); out.append(Piece(v, f, 'Cos_Horn'))
    elif id_ == 'partyhat':
        hat = obj((O['cx'] + 0.018, O['top'] - 0.015, O['cz']), euler(0, 0, -0.22))
        v, f, uv = cone(0.048, 0.135, 28, 1, True); out.append(Piece(v, f, 'Cos_Party', uv=uv).xf(hat @ T(0, 0.0675, 0)))
        v, f = sphere(0.016, 12, 8); out.append(Piece(v, f, 'Cos_Pom').xf(hat @ T(0, 0.137, 0)))
    elif id_ == 'viking':
        D = dict(cx=O['cx'], cy=O['cy'], cz=O['cz'], rx=O['rx'] * 1.04, ry=O['ry'] * 1.04 + 0.006, rz=O['rz'] * 1.04)
        rimY = F['E']['cy'] + F['E']['ry'] * 0.36; rimTh = theta_at(D, rimY)
        v, f = cap(D, lambda az: rimTh, lambda d, th, az: 1, 48, 16); out.append(Piece(v, f, 'Cos_Steel'))
        band = [V(D['cx'] + math.sin(a) * math.sin(rimTh) * D['rx'] * 1.02, D['cy'] + math.cos(rimTh) * D['ry'], D['cz'] - math.cos(a) * math.sin(rimTh) * D['rz'] * 1.02)
                for a in (k / 48 * PI * 2 for k in range(48))]
        v, f = tube(band, 0.009, 8, True); out.append(Piece(v, f, 'Cos_Brass'))
        ridge = [V(O['cx'], O['cy'] + math.cos(th) * O['ry'] * 1.06 + 0.006, O['cz'] - math.sin(th) * O['rz'] * 1.06) for th in (-1.5 + 3 * k / 20 for k in range(21))]
        v, f = tube(ridge, 0.006, 8); out.append(Piece(v, f, 'Cos_Brass'))
        for s in (-1, 1):
            hy = rimY + 0.03
            pts = [V(O['cx'] + s * (O['rx'] * 0.92 + 0.065 * t), hy + 0.1 * t * t - 0.01 * t, O['cz'] - 0.02 * t) for t in (k / 14 for k in range(15))]
            v, f = tube(pts, lambda t, i: 0.017 * (1 - t) + 0.0015, 10); out.append(Piece(v, f, 'Cos_VikingHorn'))
    elif id_ == 'headphones':
        Rx_ = O['rx'] * 1.06
        arc = [V(O['cx'] + math.sin(a) * Rx_, O['cy'] + math.cos(a) * O['ry'] * 1.06 + 0.004, O['cz'] + 0.008) for a in (-PI / 2 + PI * k / 24 for k in range(25))]
        v, f = tube(arc, 0.008, 10); out.append(Piece(v, f, 'Cos_Shell'))
        for s, ear in zip((-1, 1), F['ears']):
            # (v2.24: the cups hang at the band's ends - on a big hair style the band stood off the cups at the ears)
            x = max(ear[0] * s + 0.02, Rx_ + O['cx'] * s) * s
            v, f, _ = cylinder(0.036, 0.036, 0.022, 28); out.append(Piece(v, f, 'Cos_Shell', angle=60).xf(obj((x + s * 0.008, ear[1] + 0.02, ear[2]), euler(0, 0, PI / 2))))
            v, f = torus(0.03, 0.008, 8, 28); out.append(Piece(v, f, 'Cos_Pad').xf(obj((x - s * 0.004, ear[1] + 0.02, ear[2]), euler(0, PI / 2, 0))))
    return out


def hair_points(A, F, hair):
    """The hair as drawn for a style (its mesh in athlete.glb, plus the built style over it)."""
    pts = []
    if HAIR_MESH[hair]: pts.append(A.mesh(HAIR_MESH[hair])['P'])
    if hair in PROC_HAIR: pts += [p.V for p in build_hair(F, hair)]
    return np.concatenate(pts) if pts else np.zeros((0, 3))


def crown_fit(A, F, hair):
    skull, top, bot = F['skull'], F['top'], F['bot']
    up = PROC_HAIR[hair]['up'] * 0.55 if hair in PROC_HAIR else 0.0
    seat = top - 0.3 * (top - bot) + up; slab = (seat - 0.004, seat + 0.03)
    P = np.concatenate([skull, hair_points(A, F, hair)])
    P = P[(P[:, 1] >= slab[0]) & (P[:, 1] <= slab[1])]
    x0, x1, z0, z1 = P[:, 0].min(), P[:, 0].max(), P[:, 2].min(), P[:, 2].max()
    return dict(cx=(x0 + x1) / 2, cz=(z0 + z1) / 2, rx=(x1 - x0) / 2 + 0.005, rz=(z1 - z0) / 2 + 0.005, y=seat)


def build_crown(F, hair=BASE_HAIR, A=None, meta=None, **_):
    """AthleteRig.buildCrown (v2.6 / v2.9): measured from the skull + the hair (v2.24: the hair style's real mesh, not the
    skull scaled up - an afro's crown sat far out from the hair)."""
    c = crown_fit(A, F, hair); r = c['rx']; h = r * 0.62; ez = c['rz'] / c['rx']
    G_ = T(c['cx'], c['y'], c['cz']); ring = G_ @ S(1, 1, ez); out = []
    v, f, _ = cylinder(r * 1.03, r, h * 0.45, 48, 1, True); out.append(Piece(v, f, 'Cos_Crown', angle=60).xf(ring @ T(0, h * 0.22, 0)))
    v, f = torus(r * 1.0, r * 0.06, 8, 48); out.append(Piece(v, f, 'Cos_Crown').xf(ring @ euler(PI / 2, 0, 0)))
    v, f = torus(r * 1.03, r * 0.045, 8, 48); out.append(Piece(v, f, 'Cos_Crown').xf(ring @ T(0, h * 0.45, 0) @ euler(PI / 2, 0, 0)))
    on_ring = lambda a, k, y: V(math.cos(a) * r * k, y, math.sin(a) * r * k * ez)
    tips = []
    for i in range(8):
        a = i / 8 * PI * 2 + PI / 2
        v, f, _ = cone(r * 0.17, h * 0.75, 12); out.append(Piece(v, f, 'Cos_Crown', angle=70).xf(G_ @ T(*on_ring(a, 1.01, h * 0.45 + h * 0.36))))
        p = on_ring(a, 1.01, h * 0.45 + h * 0.75); tips.append(p)
        v, f = sphere(r * 0.075, 12, 8); out.append(Piece(v, f, 'Cos_Crown').xf(G_ @ T(*p)))
        jp = on_ring(a + PI / 8, 1.045, h * 0.22)
        v, f = sphere(r * 0.09, 14, 10); out.append(Piece(v, f, 'Cos_Jewel%d' % (i % 3)).xf(G_ @ obj(jp, look_at(jp, V(0, h * 0.22, 0)), (1, 1.2, 0.6))))
    if meta is not None:
        cen = V(c['cx'], c['y'], c['cz'])
        meta.update(c=[round(x, 5) for x in cen], r=round(r, 5), tips=[[round(x, 5) for x in (cen + t)] for t in tips])
    return out


def necklace_path(F, style, top):
    """cosNecklace (v2.11.2): rests on the base of the neck - round the back and sides on the shoulders just outside the
    neck (rays down onto the top / skin), only the front drops onto the chest (rays out from the neck axis)."""
    N = F['N']; f, down = neck_ray(F, top)
    sk = [p for p, _, _ in F['skinNeck'] if N[1] < p[1] < N[1] + 0.05]
    rn = np.mean([math.hypot(p[0] - N[0], p[2] - N[2]) for p in sk]) if sk else 0.055
    drop = {'pearls': 0.085, 'medallion': 0.14, 'cuban': 0.1}.get(style, 0.12); A0 = 0.95
    lift = {'cuban': 0.006, 'pearls': 0.0055}.get(style, 0.0035)
    ringR = lambda a: rn + 0.012 + 0.006 * max(0, math.cos(a))
    yOn = lambda a: min(N[1] + 0.03, max(N[1] - 0.05, down(a, ringR(a)))) + lift
    B0 = 1.9; yB = (yOn(B0) + yOn(-B0)) / 2; ySide = (yOn(A0) + yOn(-A0)) / 2; path = []
    for k in range(96):
        a = -PI + k / 96 * PI * 2
        if abs(a) >= B0:
            y = yB; r = max(ringR(a), min(f(a, y) + lift, rn + 0.035))
        elif abs(a) >= A0:
            r = ringR(a) + lift * 0.5; y = yOn(a)
        else:
            u = 1 - abs(a) / A0; y = ySide - drop * math.sin(u * PI / 2) ** 1.3; r = max(f(a, y) + lift, ringR(a))
        path.append(V(N[0] + math.sin(a) * r, y, N[2] - math.cos(a) * r))
    return smooth_pts(path, 6, True)


def build_necklace(F, style, top='tee', pearl_idx=None, **_):
    P = necklace_path(F, style, top); N = F['N']; out = []
    mat = {'silver': 'Cos_Silver', 'pearls': 'Cos_Pearl'}.get(style, 'Cos_Gold')
    if style == 'pearls':
        for i in pearl_idx:
            v, f = sphere(0.0042, 8, 6); out.append(Piece(v, f, mat).xf(T(*P[i])))   # (4 mm pearls: 8 x 6 is plenty, and they were half the file)
        return out
    r0 = 0.0042 if style == 'cuban' else 0.0022
    v, f = tube(P, lambda t, i: r0 * (1 + 0.28 * abs(math.sin(i * 2.3))), 8, True); out.append(Piece(v, f, mat))
    if style == 'medallion':
        front = min(P, key=lambda p: p[1]); o = nrm(V(front[0] - N[0], 0, front[2] - N[2]))
        pos = front + o * 0.006; pos[1] -= 0.024; md = obj(pos, look_at(pos, pos - o))
        v, f, _ = cylinder(0.022, 0.022, 0.004, 32); out.append(Piece(v, f, 'Cos_Gold', angle=60).xf(md @ euler(PI / 2, 0, 0)))
        v, f = torus(0.019, 0.0022, 8, 32); out.append(Piece(v, f, 'Cos_Gold').xf(md))
        v, f = octahedron(0.008); out.append(Piece(v, f, 'Cos_Gem', angle=30).xf(md @ T(0, 0, -0.003)))
    return out


def pearl_indices(P):   # (basis path) a pearl every 8.5 mm; the shapes reuse the same points so the topology matches
    idx, acc = [], 0.0
    for i in range(len(P)):
        acc += np.linalg.norm(P[i] - P[(i + 1) % len(P)])
        if acc >= 0.0085: acc = 0.0; idx.append(i)
    return idx


def build_glasses(F, style, **_):
    e = F['eye']; out = []; z = e['z'] - 0.004; dx = e['w'] * 0.25; cy = e['cy']
    fm, lm = 'Cos_Frame_' + style, 'Cos_Lens_' + style

    def outline(s):
        O = []
        for k in range(40):
            a = k / 40 * PI * 2
            if style == 'round': O.append((math.cos(a) * 0.02, math.sin(a) * 0.02))
            elif style == 'aviator':
                r = 0.021 + 0.004 * math.sin(a) * -1; O.append((math.cos(a) * 0.022, math.sin(a) * r * (1.15 if math.sin(a) < 0 else 0.8) - 0.002))
            elif style == 'star':
                rr = 0.026 if k % 4 < 2 else 0.012; b = k / 40 * PI * 2 + PI / 2; O.append((math.cos(b) * rr, math.sin(b) * rr))
            elif style == 'heart':
                t = a; O.append((0.0013 * 16 * math.sin(t) ** 3, 0.0013 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))))
        return [p for i, p in enumerate(O) if i % 2 == 0] if style == 'star' else O
    if style == 'shield':
        P, I, NX = [], [], 24
        for i in range(NX + 1):
            u = -1 + 2 * i / NX; x = e['cx'] + u * e['w'] * 0.62
            for yy in (-0.016, 0.018): P.append((x, cy + yy - 0.004 * u * u, z + 0.03 * u * u))
        for i in range(NX):
            a = i * 2; I += [(a, a + 2, a + 1), (a + 1, a + 2, a + 3)]
        out.append(Piece(P, I, lm))
        top_ = [V(e['cx'] + u * e['w'] * 0.62, cy + 0.019 - 0.004 * u * u, z + 0.03 * u * u) for u in (-1 + 2 * i / NX for i in range(NX + 1))]
        v, f = tube(top_, 0.0028, 8); out.append(Piece(v, f, fm))
    else:
        for s in (-1, 1):
            cx = e['cx'] + s * dx; O = [(x * (s if style == 'aviator' else 1), y) for x, y in outline(s)]
            ring = [V(cx + x, cy + y, z) for x, y in O]
            v, f = tube(ring, 0.0024, 7, True); out.append(Piece(v, f, fm))
            v, f = shape_fill(O); out.append(Piece(v, f, lm, angle=0, weld=False).xf(T(cx, cy, z + 0.0008)))
        br = [V(e['cx'] - dx + 0.02 + t * (2 * dx - 0.04), cy + 0.006 + 0.004 * math.sin(t * PI), z) for t in (k / 8 for k in range(9))]
        v, f = tube(br, 0.0018, 6); out.append(Piece(v, f, fm))
    for s, ear in zip((-1, 1), F['ears']):   # temples back to the ears
        x0 = e['cx'] + s * e['w'] * (0.62 if style == 'shield' else 0.5)
        Tp = [V(x0, cy + 0.004, z + 0.006), V(ear[0] + s * 0.004, cy + 0.006, (z + ear[2]) / 2), V(ear[0] + s * 0.002, ear[1] + 0.03, ear[2] + 0.01)]
        v, f = tube(Tp, 0.0019, 6); out.append(Piece(v, f, fm))
    return out


def build_earrings(F, style, **_):
    out = []
    for lobe in F['ears']:
        s = 1 if lobe[0] >= 0 else -1; p = lobe.copy(); p[0] += s * 0.002; p[1] -= 0.003
        if style == 'studs': v, f = sphere(0.0035, 12, 8); out.append(Piece(v, f, 'Cos_Gold').xf(T(*p)))
        elif style == 'diamonds': v, f = octahedron(0.0048); out.append(Piece(v, f, 'Cos_Diamond', angle=30).xf(obj(p, euler(0, 0.6, 0))))
        else: v, f = torus(0.0095, 0.0013, 8, 28); out.append(Piece(v, f, 'Cos_Gold').xf(obj((p[0], p[1] - 0.0095, p[2]), euler(0, PI / 2, 0))))
    return out


def build_watch(F, style, A=None, over=False, **_):
    W_ = F['wristOver' if over else 'wrist']; c, r = W_['c'], W_['r']
    ax = nrm(A.bone('hand.L') - A.bone('forearm.L')); outv = nrm(V(-1, 0, 0) + ax * ax[0])
    out = []
    v, f, _ = cylinder(r + 0.004, r + 0.004, 0.016, 28, 1, True); out.append(Piece(v, f, 'Cos_Band_' + style).xf(T(*c) @ from_unit(V(0, 1, 0), ax)))
    face = T(*(c + outv * (r + 0.006))) @ from_unit(V(0, 1, 0), outv)
    if style == 'smart':
        v, f = box(0.026, 0.007, 0.03); out.append(Piece(v, f, 'Cos_Case_smart', angle=30).xf(face))
        v, f = box(0.022, 0.001, 0.026); out.append(Piece(v, f, 'Cos_Screen_smart', angle=30).xf(face @ T(0, 0.0038, 0)))
    else:
        v, f, _ = cylinder(0.0145, 0.0145, 0.007, 28); out.append(Piece(v, f, 'Cos_Case_' + style, angle=60).xf(face))
        v, f, _ = cylinder(0.012, 0.012, 0.001, 28); out.append(Piece(v, f, 'Cos_Screen_' + style, angle=60).xf(face @ T(0, 0.0038, 0)))
    return out


# ---------------------------------------------------------------- Blender objects
def materials():
    def mat(name, col, rough=0.4, metal=0.0, alpha=1.0, emit=None):
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        h = col.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]   # (sRGB -> linear)
        b.inputs['Base Color'].default_value = c + [1]; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
        if alpha < 1:
            b.inputs['Alpha'].default_value = alpha
            try: m.surface_render_method = 'BLENDED'
            except Exception: pass
        if emit:
            e = emit.lstrip('#'); b.inputs['Emission Color'].default_value = [int(e[i:i + 2], 16) / 255 for i in (0, 2, 4)] + [1]
            b.inputs['Emission Strength'].default_value = 1.6
        return m
    M = {}
    for a in [('Cos_Hair', '#2b1d14', 0.92), ('Cos_HeadColor', '#ffffff', 0.7), ('Cos_Shell', '#ffffff', 0.35, 0.2), ('Cos_CatInner', '#ff9cc2', 0.7),
              ('Cos_Horn', '#c8102e', 0.28, 0.15), ('Cos_Party', '#ffffff', 0.6), ('Cos_Pom', '#ffffff', 1.0), ('Cos_Steel', '#9aa3ad', 0.32, 0.9),
              ('Cos_Brass', '#c9a227', 0.3, 1.0), ('Cos_VikingHorn', '#f3ead2', 0.5), ('Cos_Pad', '#1b1d22', 0.6), ('Cos_Gold', '#f2c24b', 0.25, 1.0),
              ('Cos_Silver', '#dfe3e8', 0.22, 1.0), ('Cos_Pearl', '#f7f1e8', 0.22, 0.08), ('Cos_Gem', '#2ec27e', 0.08, 0.2), ('Cos_Diamond', '#e9f6ff', 0.02, 0.3),
              ('Cos_Crown', '#f4c542', 0.24, 1.0), ('Cos_Jewel0', '#e0115f', 0.08, 0.2), ('Cos_Jewel1', '#2ec27e', 0.08, 0.2), ('Cos_Jewel2', '#3b82f6', 0.08, 0.2),
              ('Cos_Band_sport', '#16181d', 0.7), ('Cos_Band_gold', '#d4af37', 0.3, 1.0), ('Cos_Band_smart', '#202329', 0.7),
              ('Cos_Case_sport', '#16181d', 0.28, 0.3), ('Cos_Case_gold', '#e5c04f', 0.28, 1.0), ('Cos_Case_smart', '#2b2e35', 0.3, 0.5),
              ('Cos_Screen_sport', '#c6ff4a', 0.4), ('Cos_Screen_gold', '#fbf6e9', 0.4)]:
        M[a[0]] = mat(*a)
    M['Cos_Halo'] = mat('Cos_Halo', '#ffe27a', 0.3, 0.6, emit='#ffd23f')
    M['Cos_Screen_smart'] = mat('Cos_Screen_smart', '#0a0f1a', 0.4, emit='#3fd0ff')
    for s, fc, lc in [('round', '#c9a227', '#2a2f3a'), ('aviator', '#d4af37', '#3b5d3a'), ('star', '#ff4fa3', '#ff9ad5'), ('heart', '#e11d48', '#ff5c8a'), ('shield', '#15171c', '#7b5cff')]:
        M['Cos_Frame_' + s] = mat('Cos_Frame_' + s, fc, 0.3, 1.0 if s in ('round', 'aviator') else 0.1)
        M['Cos_Lens_' + s] = mat('Cos_Lens_' + s, lc, 0.08, 0.4, alpha=0.82)
    return M


def weld_map(pieces):
    """Per piece: old vertex -> welded vertex (from the basis' coincident positions), so every variant welds the same way."""
    maps = []
    for p in pieces:
        if not p.weld: maps.append(np.arange(len(p.V))); continue
        key = {}; m = np.zeros(len(p.V), int); uniq = []
        for i, v in enumerate(np.round(p.V, 7)):
            k = tuple(v)
            if p.uv is not None: k = k + tuple(np.round(p.uv[i], 5))   # (keep UV seams)
            if k not in key: key[k] = len(uniq); uniq.append(i)
            m[i] = key[k]
        maps.append((m, uniq))
    return maps


def assemble(pieces, maps):
    Vs, Fs, mats, uvs, angles, off = [], [], [], [], [], 0
    for p, mp in zip(pieces, maps):
        if isinstance(mp, tuple):
            m, uniq = mp; Vp = p.V[uniq]; uvp = [p.uv[i] for i in uniq] if p.uv is not None else None
        else:
            m = mp; Vp = p.V; uvp = p.uv
        for f in p.F:
            g = [int(m[i]) + off for i in f]
            if len(set(g)) < len(g): continue   # (collapsed by the weld: a pole / apex)
            Fs.append(g); mats.append(p.mat); angles.append(p.angle)
        Vs.append(Vp); uvs += uvp if uvp is not None else [None] * len(Vp); off += len(Vp)
    return np.concatenate(Vs), Fs, mats, uvs, angles


def to_blender(P): return np.c_[P[:, 0], -P[:, 2], P[:, 1]]


def make_object(name, variants, M, rig, weights=None, props=None):
    """variants: {key: [Piece]} with key None = the basis; every variant has the same pieces / vertex counts.
    weights: None (rigid on the head) or (bone, src points) -> nearest point's weights."""
    base = variants[None]; maps = weld_map(base)
    P0, Fs, mats, uvs, angles = assemble(base, maps)
    me = bpy.data.meshes.new(name); me.from_pydata(to_blender(P0).tolist(), [], Fs)
    slots = sorted(set(mats)); [me.materials.append(M[s]) for s in slots]
    for poly, mn in zip(me.polygons, mats): poly.material_index = slots.index(mn)
    if any(u is not None for u in uvs):
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                u = uvs[me.loops[li].vertex_index]
                uvl.data[li].uv = (u[0], 1 - u[1]) if u is not None else (0, 0)   # (three.js uv -> Blender: the exporter flips v back)
    me.shade_smooth()
    # sharp edges where a piece asks for them (boxes, gems, cylinder rims)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    fang = [angles[i] for i in range(len(bm.faces))]
    for e in bm.edges:
        if len(e.link_faces) != 2: continue
        a = fang[e.link_faces[0].index]
        if a is None: continue
        if e.calc_face_angle(0) > math.radians(a): e.smooth = False
    bm.to_mesh(me); bm.free(); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    # shape keys
    keys = [k for k in variants if k is not None]
    if keys:
        ob.shape_key_add(name='Basis', from_mix=False)
        for k in keys:
            Pk, *_ = assemble(variants[k], maps)
            assert len(Pk) == len(P0), (name, k, len(Pk), len(P0))
            sk = ob.shape_key_add(name=k, from_mix=False); sk.data.foreach_set('co', to_blender(Pk).astype(np.float32).ravel()); sk.value = 0.0
    # weights
    if weights is None:
        ob.vertex_groups.new(name='head').add(list(range(len(P0))), 1.0, 'REPLACE')
    else:
        src, joints = weights
        kd = kdtree.KDTree(len(src))
        for i, (p, _, _) in enumerate(src): kd.insert(Vector(p), i)
        kd.balance()
        groups = {}
        for vi, p in enumerate(P0):
            _, i, _ = kd.find(Vector(p)); _, J, W = src[i]; tot = sum(W)
            for j, w in zip(J, W):
                if w <= 1e-4: continue
                nm = joints[int(j)]; g = groups.get(nm) or ob.vertex_groups.new(name=nm); groups[nm] = g
                g.add([vi], float(w / tot), 'ADD')
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = rig; ob.parent = rig
    if props: ob['pb'] = json.dumps(props, separators=(',', ':'))
    print('COS', name, len(P0), 'verts', len(Fs), 'faces', 'keys', keys)
    return ob


def neck_src(F, top, joints):   # (the necklace's weights: the top + skin round the neck, not arm / hand / clavicle points)
    src = F['tops'][top]['src'] + F['skinNeck']
    return [q for q in src if not any(x in joints[int(q[1][int(np.argmax(q[2]))])].lower() for x in ('arm', 'hand', 'clavicle'))]


def main():
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    A = Athlete(os.path.join(ROOT, 'assets', 'models', 'athlete.glb'), rig)
    FS = {s: fit(A, s) for s in SHAPES}; F0 = FS[None]
    print('FIT E', {k: round(v, 4) for k, v in F0['E'].items()}, 'eye', {k: round(float(v), 4) for k, v in F0['eye'].items()}, 'wrist r', round(F0['wrist']['r'], 4))
    M = materials(); out = []
    body_keys = lambda fn, **kw: {s: fn(FS[s], **kw) for s in SHAPES}
    for st in ['afro', 'curls', 'mohawk', 'spiky']:
        out.append(make_object('CosHair_' + st, body_keys(build_hair, style=st), M, rig))
    for hw in ['halo', 'catears', 'horns', 'partyhat', 'viking', 'headphones']:
        v = body_keys(build_headwear, id_=hw)
        for h in PROC_HAIR: v['hair_' + h] = build_headwear(F0, hw, hair=h)
        out.append(make_object('CosHead_' + hw, v, M, rig))
    meta = {'hair': {}, 'body': {}}
    v = {}
    for s in SHAPES:
        mm = {}; v[s] = build_crown(FS[s], BASE_HAIR, A=A, meta=mm)
        if s: meta['body'][s] = [round(a - b, 5) for a, b in zip(mm['c'], meta['hair'][BASE_HAIR]['c'])]
        else: meta['hair'][BASE_HAIR] = mm
    for h in HAIRS:
        if h == BASE_HAIR: continue
        mm = {}; v['hair_' + h] = build_crown(F0, h, A=A, meta=mm); meta['hair'][h] = mm
    out.append(make_object('CosCrown', v, M, rig, props=meta))
    for st in ['round', 'aviator', 'star', 'heart', 'shield']:
        out.append(make_object('CosGlasses_' + st, body_keys(build_glasses, style=st), M, rig))
    for st in ['studs', 'hoops', 'diamonds']:
        out.append(make_object('CosEars_' + st, body_keys(build_earrings, style=st), M, rig))
    for st in ['sport', 'gold', 'smart']:
        v = body_keys(build_watch, style=st, A=A); v['over'] = build_watch(F0, st, A=A, over=True)
        out.append(make_object('CosWatch_' + st, v, M, rig, weights=(F0['wrist']['src'] + F0['wristOver']['src'], A.joints)))
    for st in ['gold', 'cuban', 'pearls', 'medallion']:   # (silver = the gold chain with Cos_Silver: the game swaps the material)
        for top in TOPS:
            idx = pearl_indices(necklace_path(F0, st, top)) if st == 'pearls' else None
            v = body_keys(build_necklace, style=st, top=top, pearl_idx=idx)
            out.append(make_object('CosNeck_%s_%s' % (st, top), v, M, rig, weights=(neck_src(F0, top, A.joints), A.joints)))
    if SAVE:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'cosmetics.blend'), compress=True)
    pb_lib.export_glb('cosmetics.glb', [rig] + out, export_extras=True, export_morph_normal=False)


main()
