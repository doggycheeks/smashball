"""Rigged athlete: body (4 body types as shape keys), head with face, clothing, shoes,
hair styles and headwear, all skinned to one armature.

Run:  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/build_character.py
Writes assets/models/athlete.glb, blender/athlete.blend, blender/previews/athlete*.png

Material names are the customization slots used at runtime:
  Skin, Socks, EyeWhite, EyeIris, Hair (also brows), Shirt, Shorts, Shoes, ShoeSole, Headwear
Shape keys (glTF morph targets): slim, strong, curvy  (all 0 = athletic)
Bone 'grip.R' marks the centre of the right fist (+Y along the paddle handle toward the tip).
Character faces Blender +Y (three.js -Z); right hand is +X.
"""
import sys, os, math, time; _T0 = time.time()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from mathutils import Vector
from pb_lib import *

reset()
V = lambda *a: np.array(a, np.float64)

# ======================================================================= skeleton
A = math.radians(40)                         # A-pose: arms 40 deg below horizontal
SH = V(0.185, 0.0, 1.455)                    # right shoulder joint
ARM_D = V(math.cos(A), 0, -math.sin(A))
ELB = SH + ARM_D * 0.285 + V(0, -0.025, 0)   # slight bend gives the IK a pole
WRI = ELB + ARM_D * 0.255 + V(0, 0.035, 0)
FIST = WRI + ARM_D * 0.075 + V(-0.012, 0.0, 0)
HIP = V(0.095, 0.0, 0.935)
KNEE = V(0.10, 0.018, 0.515)
ANK = V(0.10, -0.012, 0.092)
BALLF = V(0.105, 0.105, 0.03)
TOE = V(0.105, 0.17, 0.025)
HC = V(0, 0.012, 1.668)                      # head centre (the heads below are built around it)
GRIP_DIR = V(0, math.cos(math.radians(40)), 0) + ARM_D * math.sin(math.radians(40)); GRIP_DIR /= np.linalg.norm(GRIP_DIR)

# v1.8: the visible body is the Mixamo mannequin (blender/mixamo/Ch36_nonPBR.fbx) fitted onto this skeleton
# (blender/mixamo_body.py), with its own head + a sculpted face and stronger muscle definition. The clothes are still
# cut from the clean skin-modifier body below (the reference body), and the mannequin is kept inside them.
# PB_BODY=skin builds the old body only.
MIXAMO_FBX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mixamo', 'Ch36_nonPBR.fbx')
MIX = os.environ.get('PB_BODY', 'mixamo') == 'mixamo' and os.path.exists(MIXAMO_FBX)
if MIX:
    import mixamo_body as MB
    _J = dict(hips=V(0, 0, 0.98), spine=V(0, 0, 1.08), chest=V(0, 0, 1.22), neck=V(0, 0.005, 1.48), SH=SH, ELB=ELB,
              WRI=WRI, HIP=HIP, KNEE=KNEE, ANK=ANK, BALLF=BALLF, TOE=TOE)
    FIT = MB.fit(MB.load_fbx(MIXAMO_FBX), _J, HC=HC, grip_dir=GRIP_DIR, cut=False, muscle=1.0)
    FIST = FIT['fist']                       # the grip bone sits on the handle axis inside the fitted fist
    print('  mixamo fist', np.round(FIST, 3), FIT['info'].get('wrist_dev'))


def mirror(p):
    return p * V(-1, 1, 1)


BONES = [  # name, head, tail, parent
    ('root', V(0, 0, 0), V(0, 0.15, 0), None),
    ('hips', V(0, 0, 0.98), V(0, 0, 1.08), 'root'),
    ('spine', V(0, 0, 1.08), V(0, 0, 1.22), 'hips'),
    ('chest', V(0, 0, 1.22), V(0, 0, 1.42), 'spine'),
    ('neck', V(0, 0.005, 1.48), V(0, 0.01, 1.585), 'chest'),
    ('head', V(0, 0.01, 1.585), V(0, 0.01, 1.80), 'neck'),
]
for side, f in (('R', lambda p: p), ('L', mirror)):
    BONES += [
        ('clavicle.' + side, f(V(0.025, 0.01, 1.44)), f(SH), 'chest'),
        ('upperarm.' + side, f(SH), f(ELB), 'clavicle.' + side),
        ('forearm.' + side, f(ELB), f(WRI), 'upperarm.' + side),
        ('hand.' + side, f(WRI), f(FIST + ARM_D * 0.03), 'forearm.' + side),
        ('thigh.' + side, f(HIP), f(KNEE), 'hips'),
        ('shin.' + side, f(KNEE), f(ANK), 'thigh.' + side),
        ('foot.' + side, f(ANK), f(BALLF), 'shin.' + side),
        ('toe.' + side, f(BALLF), f(TOE), 'foot.' + side),
    ]
# v1.1 shake-hands grip: the handle runs diagonally across the palm, 40 deg from straight-forward toward the
# forearm, so the paddle continues roughly in line with the arm (a natural cocked wrist) instead of a hammer grip
BONES.append(('grip.R', FIST, FIST + GRIP_DIR * 0.06, 'hand.R'))   # handle axis through the fist
BONES.append(('grip.L', mirror(FIST), mirror(FIST + GRIP_DIR * 0.06), 'hand.L'))
SEG = {b[0]: (b[1], b[2]) for b in BONES if not b[0].startswith(('root', 'grip'))}
SIDE_OF = lambda n: 1 if n.endswith('.R') else -1 if n.endswith('.L') else 0

# ======================================================================= body via skin modifier
nodes, radii, edges = [], [], []


def node(p, r, parent=None):
    nodes.append(tuple(p)); radii.append(r if isinstance(r, tuple) else (r, r))
    i = len(nodes) - 1
    if parent is not None:
        edges.append((parent, i))
    return i


# torso (z, half-width, half-depth)
# v1.0 stylized-sporty proportions: broader chest and shoulders tapering to a trim waist (V-taper)
# (the top two rows stay close to the original widths: wider ones made the Skin modifier drop the shoulder
#  junction, leaving the arms - and every sleeve cut from them - as separate pieces)
torso = [(0.915, 0.127, 0.1), (0.99, 0.137, 0.102), (1.07, 0.121, 0.09), (1.15, 0.121, 0.089),
         (1.24, 0.142, 0.099), (1.32, 0.16, 0.107), (1.40, 0.158, 0.1), (1.465, 0.13, 0.085)]
prev = None; T = {}
for z, rx, ry in torso:
    prev = node((0, 0.0 if z > 1.2 else -0.005, z), (rx, ry), prev); T[z] = prev
neck0 = node((0, 0.006, 1.53), 0.056, prev)
neck1 = node((0, 0.01, 1.615), 0.05, neck0)
for side in (1, -1):
    f = (lambda p: p) if side > 0 else mirror
    s0 = node(f(V(0.10, 0.0, 1.455)), 0.07, T[1.465])
    sh = node(f(SH + V(0.01, 0, 0.004)), 0.06, s0)                              # deltoid
    a1 = node(f(SH + ARM_D * 0.1 + V(0, -0.008, 0)), 0.051, sh)
    bi = node(f(SH + ARM_D * 0.17 + V(0, 0.006, 0)), 0.051, a1)                # biceps
    el = node(f(ELB), 0.038, bi)
    f1 = node(f(ELB + (WRI - ELB) * 0.3), 0.045, el)                           # forearm
    f2 = node(f(ELB + (WRI - ELB) * 0.7), 0.035, f1)
    wr = node(f(WRI), (0.029, 0.023), f2)
    palm = node(f(WRI + ARM_D * 0.045 + V(-0.004, 0.004, 0)), (0.037, 0.019), wr)
    # fingers: four separate fingers. Right hand wraps the paddle handle (axis +Y through FIST);
    # the left hand is relaxed and slightly curled.
    # knuckle bar split in two (index+middle / ring+pinky): no skin node gets more than 3 branches, so the
    # Skin modifier keeps hand, fingers and arm one connected surface
    kA = node(f(WRI + ARM_D * 0.07 + V(-0.004, 0.012, 0.003)), (0.022, 0.014), palm)
    kB = node(f(WRI + ARM_D * 0.07 + V(-0.004, -0.012, 0.003)), (0.021, 0.014), palm)
    for yo, ln in ((0.019, 1.0), (0.0065, 1.06), (-0.0065, 1.0), (-0.018, 0.86)):
        kn_ = kA if yo > 0 else kB
        if side > 0:   # around the handle: knuckle -> over the top -> back toward the palm side
            m0 = node(f(WRI + ARM_D * 0.082 + V(-0.006, yo, 0.004)), 0.0115, kn_)
            m1 = node(f(WRI + ARM_D * (0.082 + 0.024 * ln) + V(-0.022, yo, -0.004)), 0.0102, m0)
            m2 = node(f(WRI + ARM_D * (0.07 + 0.012 * ln) + V(-0.04, yo, -0.006)), 0.0094, m1)
            node(f(WRI + ARM_D * 0.05 + V(-0.044, yo * 0.95, -0.004)), 0.0086, m2)
        else:
            m0 = node(f(WRI + ARM_D * 0.082 + V(-0.004, yo * 1.05, 0.002)), 0.0112, kn_)
            m1 = node(f(WRI + ARM_D * (0.082 + 0.03 * ln) + V(-0.01, yo * 1.1, -0.002)), 0.0099, m0)
            m2 = node(f(WRI + ARM_D * (0.082 + 0.052 * ln) + V(-0.022, yo * 1.12, -0.004)), 0.009, m1)
            node(f(WRI + ARM_D * (0.082 + 0.066 * ln) + V(-0.034, yo * 1.12, -0.004)), 0.0082, m2)
    th0 = node(f(WRI + ARM_D * 0.022 + V(-0.012, 0.026, 0.008)), 0.0145, wr)    # thumb
    th1 = node(f(WRI + ARM_D * 0.045 + V(-0.026, 0.038, 0.002)), 0.0118, th0)
    node(f(WRI + ARM_D * 0.062 + V(-0.036, 0.04 if side > 0 else 0.036, -0.002)), 0.0102, th1)
    h0 = node(f(HIP + V(0, -0.005, 0)), 0.09, T[0.915])
    t1 = node(f(HIP + (KNEE - HIP) * 0.3 + V(0, 0.006, 0)), 0.084, h0)          # quads
    t2 = node(f(HIP + (KNEE - HIP) * 0.68 + V(0, 0.004, 0)), 0.065, t1)
    kn = node(f(KNEE), 0.05, t2)
    c1 = node(f(KNEE + (ANK - KNEE) * 0.26 + V(0, -0.014, 0)), 0.058, kn)      # calf
    c2 = node(f(KNEE + (ANK - KNEE) * 0.62), 0.04, c1)
    an = node(f(ANK), 0.032, c2)
    hl = node(f(ANK + V(0, -0.035, -0.045)), 0.034, an)
    mf = node(f(V(0.103, 0.06, 0.038)), (0.042, 0.03), an)
    tf = node(f(TOE + V(0, -0.015, 0.008)), (0.036, 0.02), mf)

me = bpy.data.meshes.new('skin'); me.from_pydata(nodes, edges, []); me.update()
body = bpy.data.objects.new('Body', me); link(body)
sk = body.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
for i, r in enumerate(radii):
    me.skin_vertices[0].data[i].radius = r
me.skin_vertices[0].data[0].use_root = True
ss = body.modifiers.new('sub', 'SUBSURF'); ss.levels = 2; ss.render_levels = 2
apply_modifiers(body)
me = body.data
if os.environ.get('PB_SKIN_DEBUG'):
    _bm = bmesh.new(); _bm.from_mesh(me); _bm.verts.ensure_lookup_table(); _seen, _isl = set(), []
    for _v in _bm.verts:
        if _v.index in _seen: continue
        _st = [_v]; _seen.add(_v.index); _xs = []
        while _st:
            _w = _st.pop(); _xs.append(_w.co.x)
            for _e in _w.link_edges:
                _o = _e.other_vert(_w)
                if _o.index not in _seen: _seen.add(_o.index); _st.append(_o)
        _isl.append('%d[%.2f..%.2f]' % (len(_xs), min(_xs), max(_xs)))
    print('SKIN PIECES', len(_isl), ' '.join(_isl)); _bm.free()
    if os.environ.get('PB_SKIN_DEBUG') == 'stop': sys.exit(0)

print('TIME %.1fs before: ================= head' % (time.time() - _T0))
# ======================================================================= head (sculpted ellipsoid)


def head_point(x, y, z):
    """unit-sphere direction -> head surface (local, metres)."""
    sx, sy, sz = 0.085, 0.099, 0.12          # v1.0: a touch wider and fuller (stylized sporty)
    g = lambda dx, dz, w: math.exp(-(dx * dx + dz * dz) / w)
    if z < 0:
        x *= 1 - 0.22 * (-z) ** 1.6          # fuller jaw / cheeks
        if y < 0: y *= 1 - 0.25 * (-z)
    if y < 0 and z > -0.3: y *= 1.06
    px, py, pz = x * sx, y * sy, z * sz
    fy = max(0.0, y)
    py += 0.021 * g(x * 1.1, z + 0.1, 0.016) * fy ** 4                  # nose (stylized: soft, rounded)
    py += 0.005 * g(x * 1.3, z + 0.19, 0.007) * fy ** 4                  # rounded nose tip
    py += 0.010 * g(0, z - 0.27, 0.01) * fy ** 3 * (1 - abs(x))          # brow ridge
    py -= 0.007 * (g(x - 0.36, z - 0.11, 0.012) + g(x + 0.36, z - 0.11, 0.012)) * fy  # eye sockets
    px += 0.006 * (g(x - 0.62, z + 0.12, 0.04) - g(x + 0.62, z + 0.12, 0.04))        # cheekbones
    py += 0.012 * g(x, z + 0.75, 0.035) * fy ** 2                        # chin
    py += 0.004 * g(x, z + 0.42, 0.006) * fy ** 6                        # lips
    if z < -0.8: px *= 0.8; py *= 0.8                                    # into the neck
    return V(px, py, pz) + HC


def sph(u, v):  # u: azimuth (0 = front +Y), v: polar (0 = top)
    return math.sin(v) * math.sin(u), math.sin(v) * math.cos(u), math.cos(v)


NU, NV = 40, 28
hv, hf = [], []
for j in range(NV + 1):
    for i in range(NU):
        hv.append(head_point(*sph(i / NU * 2 * math.pi, j / NV * math.pi)))
for j in range(NV):
    for i in range(NU):
        a = j * NU + i; b = j * NU + (i + 1) % NU
        hf.append((a, b, b + NU, a + NU))
head = mesh_object('Head', hv, hf)
bm = bmesh.new(); bm.from_mesh(head.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(head.data); bm.free()
fix_normals(head.data)

FDZ = 0.2 if MIX else 0.0   # v1.8: the mannequin's face sits lower on its head (feature directions from HC)


def face_features(x, y, z):
    """v1.8: the face sculpt (nose, brow, eye sockets, cheekbones, lips) as an offset for a unit direction from HC,
    added onto the mannequin's own head."""
    g = lambda dx, dz, w: math.exp(-(dx * dx + dz * dz) / w)
    fy = max(0.0, y); ox = oy = 0.0; z = z + FDZ
    oy += 0.019 * g(x * 1.15, z + 0.1, 0.014) * fy ** 4                  # nose
    oy += 0.004 * g(x * 1.3, z + 0.19, 0.006) * fy ** 4                  # nose tip
    oy += 0.006 * g(0, z - 0.27, 0.01) * fy ** 3 * (1 - abs(x))          # brow ridge
    oy -= 0.006 * (g(x - 0.36, z - 0.11, 0.012) + g(x + 0.36, z - 0.11, 0.012)) * fy  # eye sockets
    ox += 0.004 * (g(x - 0.62, z + 0.12, 0.04) - g(x + 0.62, z + 0.12, 0.04))        # cheekbones
    oy += 0.004 * g(x, z + 0.42, 0.006) * fy ** 6                        # lips
    return V(ox, oy, 0.0)


if MIX:
    mx = mesh_object('BodyMx', [tuple(map(float, q)) for q in FIT['V']], [[int(i) for i in f] for f in FIT['F']])
    mx.data.materials.clear()
    bm = bmesh.new(); bm.from_mesh(mx.data); bm.verts.ensure_lookup_table()
    # its jaw is long (mouth ~9 cm above the chin): lift the lower face a little (by the head bone's weight)
    _hc = FIT['WN'].index('head')
    for v in bm.verts[:len(FIT['V'])]:
        if v.co.z < 1.61:
            v.co.z += (1.61 - v.co.z) * 0.25 * FIT['W'][v.index, _hc]
    # densify the face (the mannequin's mesh is too coarse for a nose / lips), then sculpt the face on
    for _ in range(2):
        # (the front of the face only - subdividing the underside of the jaw left it wrinkled)
        fs = [f for f in bm.faces if f.calc_center_median().z > 1.565 and abs(f.calc_center_median().x) < 0.08
              and f.calc_center_median().y > 0.03 and f.normal.y > 0.35]
        bmesh.ops.subdivide_edges(bm, edges=list({e for f in fs for e in f.edges}), cuts=1, use_grid_fill=True, smooth=0.5)
    for v in bm.verts:
        d = np.array(v.co) - HC; r = np.linalg.norm(d)
        if r < 0.16 and v.co.z > 1.5 and v.co.y > -0.03:
            off = face_features(*(d / r)) * float(np.clip((v.co.z - 1.52) / 0.03, 0, 1))
            v.co.x += off[0]; v.co.y += off[1]
    bm.to_mesh(mx.data); bm.free(); mx.data.update()
    # soften the fold between the mouth and the chin (soft-weighted, so it leaves no edge of its own)
    _co = verts_np(mx.data) if 'verts_np' in globals() else np.array([tuple(v_.co) for v_ in mx.data.vertices])
    _ed = np.zeros(len(mx.data.edges) * 2, np.int32); mx.data.edges.foreach_get('vertices', _ed); _ed = _ed.reshape(-1, 2)
    _w = np.exp(-((_co[:, 2] - 1.575) / 0.022) ** 2) * np.clip((_co[:, 1] - 0.03) / 0.03, 0, 1) * (np.abs(_co[:, 0]) < 0.08)
    _co = MB.laplace(_co, _ed, _w * 0.8, 6)
    mx.data.vertices.foreach_set('co', _co.ravel()); mx.data.update()
    _nm0 = len(FIT['V']); _new = np.array([tuple(v_.co) for v_ in mx.data.vertices])[:_nm0]   # keep the fit in step
    FIT['Vm'] = FIT['Vm'] + (_new - FIT['V']); FIT['V'] = _new
    from mathutils.bvhtree import BVHTree
    _HBVH = BVHTree.FromPolygons([tuple(v.co) for v in mx.data.vertices], [tuple(p.vertices) for p in mx.data.polygons])


def head_point(x, y, z, _hp_old=head_point):
    """v1.8: on the mannequin's head (a ray from HC); the old sculpted ellipsoid otherwise."""
    if not MIX:
        return _hp_old(x, y, z)
    d = Vector((x, y, z)).normalized()
    loc = _HBVH.ray_cast(Vector(tuple(HC)), d, 0.3)[0]
    return np.array(tuple(loc)) if loc is not None else _hp_old(x, y, z)


def ellipsoid(name, c, r, seg=16, rings=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=1, location=(0, 0, 0))
    o = bpy.context.object; o.name = name; o.scale = tuple(r); o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.location = tuple(c); bpy.ops.object.transform_apply(location=True); o.data.shade_smooth()
    return o


eyes, irises, ears, brows, pupils, shines, lids, lips = [], [], [], [], [], [], [], []
for s in (1, -1):
    # v1.0 stylized eyes: bigger, with a coloured iris, black pupil, a catch-light and an upper lid
    ed = V(0.38 * s, 0.92, 0.1 - FDZ); ed /= np.linalg.norm(ed)
    ER = 0.0142 if MIX else 0.0168          # v1.8: a little smaller on the more realistic mannequin head
    ep = head_point(*ed) - ed * (0.0062 if MIX else 0.0052)
    yaw = -math.atan2(ed[0], ed[1])
    eyes.append(ellipsoid('eye', ep, (ER, ER * 0.9, ER * 1.08), 20, 12))
    _k = ER / 0.0168
    irises.append(ellipsoid('iris', ep + ed * (ER * 0.86), (0.0098 * _k, 0.003, 0.0106 * _k), 16, 8, rot=(0, 0, yaw)))
    pupils.append(ellipsoid('pupil', ep + ed * (ER * 0.97), (0.0048 * _k, 0.0017, 0.0054 * _k), 12, 6, rot=(0, 0, yaw)))
    shines.append(ellipsoid('shine', ep + ed * (ER * 1.01) + V(0.003 * s, 0, 0.0042), (0.0019, 0.0009, 0.0019), 8, 4, rot=(0, 0, yaw)))
    # upper eyelid: a skin shell over the top of the eye (gives a calm, focused look)
    lid = ellipsoid('lid', ep + V(0, 0.0006, 0.0034), (ER * 1.12, ER * 1.02, ER * 0.78), 20, 10)
    bm = bmesh.new(); bm.from_mesh(lid.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < ep[2] + 0.001], context='FACES')
    bm.to_mesh(lid.data); bm.free(); lids.append(lid)
    if MIX:   # on the side of the mannequin's head
        _ed = V(s, -0.12, -0.06); _ed /= np.linalg.norm(_ed)
        ears.append(ellipsoid('ear', head_point(*_ed) + V(-0.002 * s, 0, 0), (0.011, 0.019, 0.027), 18, 12, rot=(math.radians(-8), 0, math.radians(12 * s))))
    else:
        ears.append(ellipsoid('ear', HC + V(0.085 * s, -0.012, -0.01), (0.012, 0.025, 0.033), 12, 8))
    bp = head_point(*(V(0.38 * s, 0.88, 0.32 - FDZ) / np.linalg.norm(V(0.38, 0.88, 0.32 - FDZ)))) + V(0, 0.003, 0.004)
    brows.append(ellipsoid('brow', bp, (0.021, 0.004, 0.0038) if MIX else (0.022, 0.0055, 0.0055), 12, 6, rot=(0, math.radians(-10 * s), -0.32 * s)))
# mouth: upper + lower lip (own material, tinted from the skin tone at runtime)
md = V(0, 0.97, -0.42 - FDZ); md /= np.linalg.norm(md); mp = head_point(*md)
lips.append(ellipsoid('lip_u', mp + V(0, -0.0015, 0.0042), (0.017, 0.0045, 0.0036), 16, 8))
lips.append(ellipsoid('lip_l', mp + V(0, -0.002, -0.0036), (0.0145, 0.005, 0.0042), 16, 8))

print('TIME %.1fs before: ============ materials' % (time.time() - _T0))
# ======================================================================= materials + textures
TS = 512
weave_y, weave_x = np.mgrid[0:TS, 0:TS].astype(np.float32) / TS
weave = (np.sin(weave_x * TS * math.pi / 4) * np.sin(weave_y * TS * math.pi / 4)) * 0.5 + 0.5
fab_noise = fbm(TS, TS, 5, 8, seed=21)
fabric_n = make_image('fabric_n', height_to_normal(weave * 0.6 + fab_noise * 0.4, 1.5), non_color=True)
fabric_c = make_image('fabric_c', np.stack([0.94 + (fab_noise - 0.5) * 0.1] * 3, -1))
knit = (np.sin(weave_x * TS * math.pi / 6) ** 2 + (np.sin(weave_y * TS * math.pi / 3) > 0.6) * 0.5)
shoe_n = make_image('shoe_n', height_to_normal(knit, 2.0), non_color=True)
strand = fbm(TS, TS, 4, 4, seed=5)
_x = np.linspace(0, 1, TS, endpoint=False); _rng = np.random.default_rng(9)
_lines = sum(np.sin(2 * math.pi * (k * _x + _rng.random())) / (1 + k / 40) for k in _rng.integers(20, 160, 24))
_lines = (_lines - _lines.min()) / (np.ptp(_lines) + 1e-6)
strand = np.repeat(_lines[None, :], TS, 0) * 0.7 + strand * 0.3   # hair strands run along V
hair_n = make_image('hair_n', height_to_normal(strand, 3.0), non_color=True)
hair_c = make_image('hair_c', np.stack([0.75 + strand * 0.25] * 3, -1))
skin_noise = fbm(TS, TS, 6, 16, seed=33)
skin_n = make_image('skin_n', height_to_normal(skin_noise, 0.6), non_color=True)

M = {
    'Skin': material('Skin', color=(0.78, 0.53, 0.36), rough=0.55, normal_tex=skin_n, normal_strength=0.3),
    'Socks': material('Socks', color=(0.95, 0.95, 0.95), rough=0.9, normal_tex=fabric_n),
    'EyeWhite': material('EyeWhite', color=(0.92, 0.92, 0.9), rough=0.15),
    'EyeIris': material('EyeIris', color=(0.2, 0.12, 0.06), rough=0.1),
    'EyePupil': material('EyePupil', color=(0.01, 0.01, 0.01), rough=0.05),
    'Lips': material('Lips', color=(0.62, 0.34, 0.3), rough=0.4),
    'Hair': material('Hair', color=(0.16, 0.1, 0.06), base_tex=hair_c, normal_tex=hair_n, rough=0.55, double_sided=True),
    'Shirt': material('Shirt', color=(0.16, 0.62, 0.56), base_tex=fabric_c, normal_tex=fabric_n, rough=0.82, double_sided=True),
    'Shorts': material('Shorts', color=(0.15, 0.27, 0.33), base_tex=fabric_c, normal_tex=fabric_n, rough=0.8, double_sided=True),
    'Shoes': material('Shoes', color=(0.9, 0.9, 0.92), normal_tex=shoe_n, rough=0.6),
    'ShoeSole': material('ShoeSole', color=(0.95, 0.95, 0.95), rough=0.7),
    'Headwear': material('Headwear', color=(1, 1, 1), base_tex=fabric_c, normal_tex=fabric_n, rough=0.75, double_sided=True),
    'Strings': material('Strings', color=(0.95, 0.95, 0.95), rough=0.8),
    'Frame': material('Frame', color=(0.02, 0.02, 0.02), rough=0.25),
    'Lens': material('Lens', color=(0.02, 0.03, 0.05), rough=0.05, metal=0.7),
    'Chain': material('Chain', color=(0.95, 0.75, 0.3), rough=0.22, metal=1.0),
    'Wristband': material('Wristband', color=(1, 1, 1), base_tex=fabric_c, normal_tex=fabric_n, rough=0.85),
    # v1.0: trims are tinted at runtime to contrast with the garment colour (TrimTop <- shirt, TrimBottom <- shorts)
    'TrimTop': material('TrimTop', color=(1, 1, 1), base_tex=fabric_c, normal_tex=fabric_n, rough=0.7, double_sided=True),
    'TrimBottom': material('TrimBottom', color=(1, 1, 1), base_tex=fabric_c, normal_tex=fabric_n, rough=0.7, double_sided=True),
    'ShoeTread': material('ShoeTread', color=(0.13, 0.13, 0.14), rough=0.9),
    'Shirt_stripe': material('Shirt_stripe', color=(1, 1, 1), base_tex=fabric_c, normal_tex=fabric_n, rough=0.85),
}

# Join head parts into the body mesh (one draw call), with their own material slots
for o, mname in [(head, 'Skin')] + [(e, 'Skin') for e in ears + lids] + [(e, 'EyeWhite') for e in eyes + shines] + \
                [(e, 'EyeIris') for e in irises] + [(e, 'EyePupil') for e in pupils] + [(e, 'Lips') for e in lips] + [(b, 'Hair') for b in brows]:
    o.data.materials.clear(); o.data.materials.append(M[mname])
body.data.materials.append(M['Skin'])
_FACE = ears + eyes + irises + brows + pupils + shines + lids + lips
bpy.ops.object.select_all(action='DESELECT')
for o in [head] + ([] if MIX else _FACE):
    o.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
me = body.data
if MIX:
    mx.data.materials.append(M['Skin'])
    bpy.ops.object.select_all(action='DESELECT')
    for o in _FACE: o.select_set(True)
    mx.select_set(True); bpy.context.view_layer.objects.active = mx
    bpy.ops.object.join(); mx.data.materials.append(M['Socks'])
body.data.materials.append(M['Socks'])
SLOT = {m.name: i for i, m in enumerate(me.materials)}

# ======================================================================= per-vertex bone info
def seg_closest(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return a + np.outer(t, ab) if p.ndim == 2 else a + t * ab, t


def bone_info(P):
    """For each point: dict bone -> (dist, t). Points are (n,3)."""
    out = {}
    for name, (a, b) in SEG.items():
        ab = b - a; t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
        c = a + t[:, None] * ab
        out[name] = (np.linalg.norm(P - c, axis=1), t, c)
    return out


def weights_for(P, head_only=None):
    info = bone_info(P)
    names = list(SEG.keys())
    D = np.stack([info[n][0] for n in names], 1)
    side = np.sign(P[:, 0]) * (np.abs(P[:, 0]) > 0.03)
    for j, n in enumerate(names):  # never take weights from the opposite limb
        s = SIDE_OF(n)
        if s:
            D[side == -s, j] = 1e3
        if n.startswith(('thigh', 'shin', 'foot', 'toe')):
            D[P[:, 2] > 1.0, j] = 1e3
        if n.startswith(('upperarm', 'forearm', 'hand')):
            D[P[:, 2] < 0.85, j] = 1e3
        if n in ('head', 'neck'):
            D[P[:, 2] < 1.38, j] = 1e3
    if head_only:
        W = np.zeros_like(D); W[:, names.index(head_only)] = 1
        return names, W
    W = 1.0 / np.maximum(D, 0.004) ** 5
    idx = np.argsort(-W, 1)[:, 4:]
    np.put_along_axis(W, idx, 0, 1)
    W /= W.sum(1, keepdims=True)
    return names, W


def verts_np(m):
    a = np.zeros(len(m.vertices) * 3); m.vertices.foreach_get('co', a); return a.reshape(-1, 3)


def normals_np(m):
    a = np.zeros(len(m.vertices) * 3); m.vertices.foreach_get('normal', a); return a.reshape(-1, 3)


P = verts_np(me); N = normals_np(me)
ME0 = me.copy()   # untouched body topology: garments are cut from this (the body later loses hidden faces)
INFO = bone_info(P)
names = list(SEG.keys())
Dmat = np.stack([INFO[n][0] for n in names], 1)
nearest = np.array(names)[np.argmin(Dmat, 1)]
tpar = np.array([INFO[n][1][i] for i, n in enumerate(nearest)])
z = P[:, 2]
is_head = np.zeros(len(P), bool)
# mark head/eyes/brows/ears verts (they were joined last; identify by position above the neck)
is_head[(z > 1.565) & (np.abs(P[:, 0]) < 0.1)] = True


def region(kind):
    b = nearest
    torso = (np.isin(b, ['spine', 'chest']) | np.char.startswith(b, 'clavicle') |
             ((np.isin(b, ['hips']) | np.char.startswith(b, 'thigh')) & (z > 0.87)) | ((b == 'neck') & (z < 1.54)))
    ax = np.abs(P[:, 0])
    if kind == 'tee':
        return (torso | (np.char.startswith(b, 'upperarm') & (tpar < 0.42))) & ~is_head
    if kind == 'tank':
        return (torso & ~is_head & ~((ax > 0.165) & (z > 1.27)) &   # v1.3: wider straps (they were 1 face wide and vanished)
               
                ~((ax < 0.078) & (z > 1.445) & (P[:, 1] > 0)) & ~((ax < 0.07) & (z > 1.47) & (P[:, 1] < 0)))
    if kind == 'shorts':   # v1.3: longer (hem at 52% of the thigh, was 42%)
        return (((b == 'hips') & (z < 1.0)) | (np.char.startswith(b, 'thigh') & (tpar < 0.52))) & ~is_head
    if kind == 'feet':
        return (np.char.startswith(b, 'foot') | np.char.startswith(b, 'toe') | (np.char.startswith(b, 'shin') & (z < 0.115)))
    if kind == 'socks':
        return np.char.startswith(b, 'shin') & (z >= 0.09) & (z < 0.19)


R = {k: region(k) for k in ('tee', 'tank', 'shorts', 'feet', 'socks')}

# ======================================================================= body types (shape keys)
def body_type(Pin, kind, Pref=None):
    """Analytic deformation of points (n,3). Radial scaling around the nearest bone axis."""
    Pr = Pin if Pref is None else Pref
    info = bone_info(Pr)
    Dm = np.stack([info[n][0] for n in names], 1)
    k = np.argmin(Dm, 1)
    out = Pin.copy()
    for j, n in enumerate(names):
        sel = k == j
        if not sel.any():
            continue
        c = info[n][2][sel]; t = info[n][1][sel]
        r = Pin[sel] - c
        s = 1.0
        if kind == 'slim':
            s = {'head': 1, 'neck': 0.92}.get(n, 0.86 if n.startswith(('upperarm', 'forearm', 'thigh', 'shin')) else 0.88)
        elif kind == 'strong':
            s = 1.0
            if n.startswith('upperarm'): s = 1.26
            elif n.startswith('forearm'): s = 1.12
            elif n in ('chest',): s = 1.16
            elif n.startswith('clavicle'): s = 1.15
            elif n.startswith('thigh'): s = 1.1
            elif n.startswith('shin'): s = 1.08
            elif n == 'neck': s = 1.15
            elif n in ('spine', 'hips'): s = 1.04
        elif kind == 'curvy':
            s = 1.0
            if n == 'chest': s = 0.95
            elif n == 'spine': s = 0.88
            elif n == 'hips': s = 1.1
            elif n.startswith('thigh'): s = 1.05 + 0.06 * (1 - t)
            elif n.startswith(('upperarm', 'forearm')): s = 0.88
            elif n.startswith('clavicle'): s = 0.9
            elif n == 'neck': s = 0.9
        if n == 'head' or (n == 'neck' and kind != 'strong'):
            s = 1.0 if n == 'head' else s
        if isinstance(s, np.ndarray):
            out[sel] = c + r * s[:, None]
        else:
            out[sel] = c + r * s
    if kind == 'curvy':  # chest, narrower shoulders, wider hips
        for sx in (0.072, -0.072):
            g = np.exp(-(((Pr[:, 0] - sx) / 0.055) ** 2 + ((Pr[:, 2] - 1.32) / 0.05) ** 2)) * (Pr[:, 1] > 0)
            out[:, 1] += g * 0.032; out[:, 2] -= g * 0.006
        shoulder = np.clip((Pr[:, 2] - 1.25) / 0.2, 0, 1) * (np.abs(Pr[:, 0]) > 0.1)
        out[:, 0] -= np.sign(Pr[:, 0]) * shoulder * 0.018
        hipw = np.exp(-((Pr[:, 2] - 0.92) / 0.09) ** 2) * (np.abs(Pr[:, 0]) > 0.04)
        out[:, 0] += np.sign(Pr[:, 0]) * hipw * 0.016
    if kind == 'strong':
        sh = np.clip((Pr[:, 2] - 1.25) / 0.2, 0, 1) * (np.abs(Pr[:, 0]) > 0.08)
        out[:, 0] += np.sign(Pr[:, 0]) * sh * 0.02
        belly = np.exp(-((Pr[:, 2] - 1.08) / 0.09) ** 2) * np.clip(Pr[:, 1] / 0.08, 0, 1)
        out[:, 1] += belly * 0.012
    return out


print('TIME %.1fs before: ============= clothing' % (time.time() - _T0))
# ======================================================================= clothing from body faces
def faces_in(mask):
    return [p for p in ME0.polygons if all(mask[v] for v in p.vertices)]


def shell(name, mask, off_fn, mat_name, extra_slots=()):
    polys = faces_in(mask)
    used = sorted({v for p in polys for v in p.vertices})
    remap = {v: i for i, v in enumerate(used)}
    src = P[used]; nrm = N[used]
    off = off_fn(src)
    verts = src + nrm * off[:, None]
    faces = [[remap[v] for v in p.vertices] for p in polys]
    ob = mesh_object(name, verts, faces, mat=M[mat_name])
    ob['src'] = used
    return ob, np.array(used), off


def loose(base, waist=0.0):
    return lambda s: base + waist * np.clip((1.08 - s[:, 2]) / 0.15, 0, 1)


def tube_hem(ob, hem_z, cut=0.985, rows=6, flare=1.024, off=None):
    """Tops: below the hips a shirt is a tube around both legs, not two leg sleeves. Cut the shell just
    above the crotch, then loft a clean ring from the body's own cross-section at that height down to
    the hem (overlapping the shirt above by 2 cm so there is no seam)."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    low = [f for f in bm.faces if any(v.co.z < cut for v in f.verts) and abs(f.calc_center_median().x) < 0.26
           and all(v.co.z < 1.1 for v in f.verts)]
    bmesh.ops.delete(bm, geom=low, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # garment's own radius at the cut (so the ring matches this garment's looseness)
    gv = np.array([tuple(v.co) for v in bm.verts if abs(v.co.z - (cut + 0.02)) < 0.03 and abs(v.co.x) < 0.26])
    bm.to_mesh(ob.data); bm.free()
    cx, cy = 0.0, -0.005
    NA = 56
    ang = np.linspace(0, 2 * np.pi, NA, endpoint=False)
    rad = np.zeros(NA); rtop = np.zeros(NA)
    if len(gv):
        th = np.arctan2(gv[:, 0] - cx, gv[:, 1] - cy); rr = np.hypot(gv[:, 0] - cx, gv[:, 1] - cy)
        for i, a in enumerate(ang):
            d = np.abs((th - a + np.pi) % (2 * np.pi) - np.pi)
            sel = d < 0.25
            rad[i] = rr[sel].max() if sel.any() else 0
    rtop = rad.copy()
    # body cross-section at the widest point below (hips/glutes) so the tube clears them
    bv = P[(np.abs(P[:, 2] - (cut - 0.06)) < 0.04) & (np.abs(P[:, 0]) < 0.24) & ~is_head]
    if len(bv):
        th = np.arctan2(bv[:, 0] - cx, bv[:, 1] - cy); rr = np.hypot(bv[:, 0] - cx, bv[:, 1] - cy)
        for i, a in enumerate(ang):
            d = np.abs((th - a + np.pi) % (2 * np.pi) - np.pi); sel = d < 0.3
            if sel.any(): rad[i] = max(rad[i], rr[sel].max() + (off or 0.025))
    for _ in range(3):   # smooth around the ring
        rad = (np.roll(rad, 1) + rad * 2 + np.roll(rad, -1)) / 4
        rtop = (np.roll(rtop, 1) + rtop * 2 + np.roll(rtop, -1)) / 4
    rtop = np.where(rtop > 0.05, rtop, rad)
    # v1.1: the hem tube starts EXACTLY on the shirt's own bottom edge and is welded to it, so the garment is one
    # continuous piece (it used to overlap the shirt as a separate ring, which showed as a seam / two pieces).
    edge = sorted([tuple(v) for v in verts_np(ob.data)[_bottom_edge(ob, cut)]], key=lambda p: math.atan2(p[0] - cx, p[1] - cy))
    edge = np.array(edge); EA = np.arctan2(edge[:, 0] - cx, edge[:, 1] - cy); NE = len(edge)
    ring_r = lambda arr, a: np.interp(a, np.r_[ang - 2 * np.pi, ang, ang + 2 * np.pi], np.r_[arr, arr, arr])
    top = float(edge[:, 2].mean())
    verts, faces = [], []
    for r in range(rows + 1):
        k = r / rows; g = 1 + (flare - 1) * k
        bl = min(1.0, k * 2.5); bl = bl * bl * (3 - 2 * bl)          # ease out from the shirt's own width
        for i in range(NE):
            if r == 0:
                verts.append(tuple(edge[i])); continue
            e0 = np.hypot(edge[i, 0] - cx, edge[i, 1] - cy)
            rr_ = (e0 + (ring_r(rad, EA[i]) - e0) * bl) * g
            z = edge[i, 2] + (hem_z - edge[i, 2]) * k
            verts.append((cx + np.sin(EA[i]) * rr_, cy + np.cos(EA[i]) * rr_, z))
    for r in range(rows):
        for i in range(NE):
            a0 = r * NE + i; a1 = r * NE + (i + 1) % NE
            faces.append((a0, a1, a1 + NE, a0 + NE))
    ring = mesh_object(ob.name + '_hem', verts, faces, mat=ob.data.materials[0] if ob.data.materials else None)
    bpy.ops.object.select_all(action='DESELECT'); ring.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.join()
    weld(ob)
    TUBE_TOPS.add(ob.name); TUBE_TOP_CUT[ob.name] = top + 0.002


TUBE_TOP_CUT = {}
TUBE_TOPS = set()


def _bottom_edge(ob, cut):
    """Indices of the boundary vertices of the waist loop left by the tube_hem cut."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    idx = [v.index for v in bm.verts if v.is_boundary and v.co.z < cut + 0.05 and abs(v.co.x) < 0.27]
    bm.free(); return np.array(idx)


def weld(ob, dist=1e-4):
    """Merge coincident vertices so parts that share an edge become one connected mesh."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()


def smooth01_np(x):
    x = min(1.0, max(0.0, x)); return x * x * (3 - 2 * x)


def collar_from_neck(ob, profile, scale_fn, cy=-0.004, mat=None):
    """Rows of a collar grown from the garment's neckline boundary; profile = [(outward, up), ...] (first is (0,0)),
    scale_fn(angle) shrinks it (0 = no collar there, e.g. the polo's front opening). Welded to the garment."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    ring = [tuple(v.co) for v in bm.verts if v.is_boundary and v.co.z > 1.38 and abs(v.co.x) < 0.13]
    bm.free()
    ring = sorted(ring, key=lambda p: math.atan2(p[0], p[1] - cy)); NR_ = len(ring)
    verts, faces = [], []
    for k, (dr, dz) in enumerate(profile):
        for p_ in ring:
            a = math.atan2(p_[0], p_[1] - cy); w = scale_fn(a)
            ox, oy = math.sin(a), math.cos(a)
            verts.append((p_[0] + ox * dr * w, p_[1] + oy * dr * w, p_[2] + dz * w))
    for k in range(len(profile) - 1):
        for i in range(NR_):
            a0 = k * NR_ + i; a1 = k * NR_ + (i + 1) % NR_
            faces.append((a0, a1, a1 + NR_, a0 + NR_))
    c = mesh_object(ob.name + '_collar', verts, faces, mat=mat or (ob.data.materials[0] if ob.data.materials else None))
    bpy.ops.object.select_all(action='DESELECT'); c.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.join(); weld(ob)


def islands(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    seen, n = set(), 0
    for v in bm.verts:
        if v.index in seen: continue
        n += 1; stack = [v]; seen.add(v.index)
        while stack:
            w = stack.pop()
            for e in w.link_edges:
                o = e.other_vert(w)
                if o.index not in seen: seen.add(o.index); stack.append(o)
    bm.free(); return n


def clean_hems(ob, rules):
    """Snap boundary vertices so hems are straight: rules = [(bone_prefix, mode, value)].
    mode 'z': set z; mode 't': slide along the bone so its parameter equals value."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    bnd = [v for v in bm.verts if v.is_boundary]
    pts = np.array([tuple(v.co) for v in bnd])
    if not len(pts):
        bm.free(); return
    info = bone_info(pts); Dm = np.stack([info[n][0] for n in names], 1); k = np.argmin(Dm, 1)
    for i, v in enumerate(bnd):
        n = names[k[i]]
        for pref, mode, val in rules:
            if not n.startswith(pref):
                continue
            if mode == 'z' and v.co.z < min(1.2, val + 0.06):   # only snap vertices already near the hem
                v.co.z = val
            elif mode == 'collar' and v.co.z > 1.38 and abs(v.co.x) < 0.11:
                # smooth neckline: higher at the back, scooped at the front
                v.co.z = val + (0.01 if v.co.y < 0 else -0.014 * min(1, v.co.y / 0.06)) - 0.014 * (abs(v.co.x) / 0.11) ** 2
            elif mode == 't':
                a, b2 = SEG[n]; ab = b2 - a; t = info[n][1][i]
                if abs(t - val) > 0.16:   # v1.3: only the hem itself (the shorts' waistband at the hips was dragged down)
                    break
                d = (val - t) * ab
                v.co.x += d[0]; v.co.y += d[1]; v.co.z += d[2]
            break
    bm.to_mesh(ob.data); bm.free()


def smooth_neckline(ob, iters=8, zmin=1.38):
    """v1.3: relax the neckline loop (boundary above zmin) so it is one smooth curve: the collar snap only
    straightens the middle, which left little stair-steps where the neck meets the shoulders (the trim showed them)."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    nb = {}
    for e in bm.edges:
        if e.is_boundary and all(v.co.z > zmin and abs(v.co.x) < 0.22 for v in e.verts):
            a, b = e.verts; nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    for _ in range(iters):
        new = {v: (v.co * 0.5 + (l[0].co + l[1].co) * 0.25) for v, l in nb.items() if len(l) == 2}
        for v, c in new.items(): v.co = c
    bm.to_mesh(ob.data); bm.free(); ob.data.update()


tee, tee_src, tee_off = shell('Shirt_tee', R['tee'], loose(0.009, 0.022), 'Shirt')
tank, tank_src, tank_off = shell('Shirt_tank', R['tank'], loose(0.008, 0.02), 'Shirt')
sho, sho_src, sho_off = shell('Shorts', R['shorts'],
                              lambda s: 0.011 + 0.012 * np.clip((0.86 - s[:, 2]) / 0.2, 0, 1), 'Shorts')
tube_hem(tee, 0.875, off=0.022); tube_hem(tank, 0.875, off=0.022)
clean_hems(tee, [('hips', 'z', 0.875), ('spine', 'z', 0.875), ('thigh', 'z', 0.875), ('upperarm', 't', 0.42),
                 ('neck', 'collar', 1.528), ('chest', 'collar', 1.528), ('clavicle', 'collar', 1.528)])
smooth_neckline(tee)
clean_hems(tank, [('hips', 'z', 0.875), ('spine', 'z', 0.875), ('thigh', 'z', 0.875)])
clean_hems(sho, [('thigh', 't', 0.52)])


def sneaker(name, style):
    """v1.0 sneakers, lofted along each foot: upper with an ankle opening, a white midsole, a dark rubber tread,
    a toe cap and laces. style 'court' = classic low court shoe; 'runner' = sleeker, thicker heel, side stripe."""
    run = style == 'runner'
    NS, NA = 22, 20
    y0, y1 = -0.082, 0.198
    parts = []
    for side in (1, -1):
        cx0 = 0.103 * side
        verts, faces = [], []
        for i in range(NS + 1):
            t = i / NS; y = y0 + (y1 - y0) * t
            # half width: heel cup -> ball of the foot -> rounded toe
            w = 0.040 + 0.012 * math.sin(math.pi * min(1, t / 0.75)) - 0.016 * max(0, (t - 0.8) / 0.2) ** 2 * 2.2
            w = max(w, 0.012) * (0.96 if run else 1.0)
            # top of the shoe: collar at the heel, instep, toe box
            top = (0.108 if not run else 0.098) - 0.05 * min(1, max(0, (t - 0.3) / 0.45)) - 0.018 * max(0, (t - 0.78) / 0.22)
            top -= 0.03 * max(0, (t - 0.93) / 0.07) ** 2
            bot = 0.0 + (0.004 if t < 0.06 or t > 0.94 else 0.0)
            cx = cx0 + 0.006 * side * math.sin(math.pi * t)          # slight inward curve at the arch
            for j in range(NA):
                a = j / NA * 2 * math.pi
                ca, sa = math.cos(a), math.sin(a)
                ex = 0.55 if sa > 0 else 0.4                          # flatter sole, rounder top
                x = cx + w * math.copysign(abs(ca) ** ex, ca)
                zz = bot + (top - bot) * (0.5 + 0.5 * math.copysign(abs(sa) ** ex, sa))
                if sa < 0: zz = bot + (top - bot) * 0.5 * (1 - abs(sa) ** 0.25)   # flat-bottomed sole
                verts.append((x, y, zz))
        for i in range(NS):
            for j in range(NA):
                a0 = i * NA + j; a1 = i * NA + (j + 1) % NA
                faces.append((a0, a1, a1 + NA, a0 + NA))
        cap0 = [j for j in range(NA)]; cap1 = [NS * NA + j for j in range(NA)]
        faces.append(tuple(reversed(cap0))); faces.append(tuple(cap1))
        ob = mesh_object(name + '_p', verts, faces, mat=M['Shoes'])
        ob.data.materials.append(M['ShoeSole']); ob.data.materials.append(M['ShoeTread'])
        ob.data.materials.append(M['Strings']); ob.data.materials.append(M['Shirt_stripe'])
        bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
        kill = []
        mid_h = 0.03 if not run else 0.036
        for f in bm.faces:
            c = f.calc_center_median(); tt = (c.y - y0) / (y1 - y0)
            # ankle opening: top faces over the heel/ankle
            if f.normal.z > 0.45 and c.y < 0.035 and abs(c.x - cx0) < 0.032:
                kill.append(f); continue
            hr = (mid_h + (0.012 if run and tt < 0.4 else 0) * (1 - tt / 0.4 if tt < 0.4 else 0))
            if c.z < 0.007: f.material_index = 2                                   # rubber tread
            elif c.z < hr: f.material_index = 1                                    # midsole
            elif tt > 0.86 and c.z < 0.05: f.material_index = 1                    # toe cap
            elif run and tt < 0.24:
                f.material_index = 4                                               # heel panel (shirt colour)
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(ob.data); bm.free()
        parts.append(ob)
        # laces: short bars across the instep
        lv, lf = [], []
        for k in range(5):
            yy = 0.035 + k * 0.022; tt = (yy - y0) / (y1 - y0)
            topz = (0.108 if not run else 0.098) - 0.05 * min(1, max(0, (tt - 0.3) / 0.45)) + 0.003
            b = len(lv)
            for dx, dz in ((-0.018, 0), (0.018, 0), (0.018, 0.004), (-0.018, 0.004)):
                lv.append((cx0 + dx, yy, topz + dz)); 
            for dx, dz in ((-0.018, 0), (0.018, 0), (0.018, 0.004), (-0.018, 0.004)):
                lv.append((cx0 + dx, yy + 0.006, topz + dz))
            lf += [(b, b + 1, b + 2, b + 3), (b + 4, b + 7, b + 6, b + 5), (b, b + 4, b + 5, b + 1), (b + 2, b + 6, b + 7, b + 3),
                   (b + 1, b + 5, b + 6, b + 2), (b, b + 3, b + 7, b + 4)]
        lace = mesh_object(name + '_laces', lv, lf, mat=M['Strings']); parts.append(lace)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join()
    ob = parts[0]; ob.name = name
    sub = ob.modifiers.new('s', 'SUBSURF'); sub.levels = 1; apply_modifiers(ob)
    return ob


shoe = sneaker('Shoes', 'court')
shoe_run = sneaker('Shoes_runner', 'runner')

# Skort (alternative to shorts): flared loft from the waist
sk_v, sk_f, ring = [], [], 36
ring = 48
SKR = [(1.0, 0.165, 0.13), (0.9, 0.176, 0.138), (0.8, 0.198, 0.152), (0.70, 0.218, 0.167)]   # tops tuck inside
SKR = [(zz, rx * 1.1 + 0.006, ry * 1.1 + 0.006) if zz < 0.99 else (zz, rx + 0.004, ry + 0.004) for zz, rx, ry in SKR]   # v1.8: room for the sweater / hoodie hems
NR = 10
for j in range(NR + 1):
    f_ = j / NR * 3; k_ = min(2, int(f_)); w_ = f_ - k_
    zz, rx, ry = [SKR[k_][c] + (SKR[k_ + 1][c] - SKR[k_][c]) * w_ for c in range(3)]
    for i in range(ring):
        a = i / ring * 2 * math.pi; sk_v.append((math.sin(a) * rx, math.cos(a) * ry - 0.008, zz))
for j in range(NR):
    for i in range(ring):
        a = j * ring + i; b = j * ring + (i + 1) % ring; sk_f.append((a, b, b + ring, a + ring))
skort = mesh_object('Skort', sk_v, sk_f, mat=M['Shorts'])


# Delete body faces always covered by clothing (tank area, shorts, feet) to stop poke-through
cover = (R['tank'] & (z > 0.96) & (z < 1.42)) | (R['shorts'] & (tpar < 0.42) & (z < 0.97) & (z > 0.62)) | \
        (R['feet'] & (z < 0.07))
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
kill = [f for f in bm.faces if all(cover[v.index] for v in f.verts)]
bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
for f in bm.faces:  # socks material on the lower shin
    pass   # socks are now their own garment layer (see 'Socks')
bm.to_mesh(me); bm.free()
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose()
bpy.ops.object.mode_set(mode='OBJECT')
P_body = verts_np(me)

print('TIME %.1fs before: ================= hair' % (time.time() - _T0))
# ======================================================================= hair + headwear (head shells)
def hairline(u):
    """polar angle (0 top .. pi bottom) of the hairline at azimuth u (0 = front)."""
    c = math.cos(u)
    front, side, back = 1.05, 1.62, 1.95
    if c > 0:
        return side + (front - side) * c ** 1.5
    return side + (back - side) * (-c) ** 1.2


def head_shell(name, top_off, edge_off, vmax_fn, mat_name, nu=40, nv=14, vmin_fn=None, extra=None):
    verts, faces, uvs = [], [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            u = i / nu * 2 * math.pi
            vm = vmax_fn(u); v0 = vmin_fn(u) if vmin_fn else 0.0; v = v0 + (vm - v0) * (j / nv)
            d = np.array(sph(u, v)); p = head_point(*d)
            nrm = (p - HC); nrm /= np.linalg.norm(nrm)
            off = top_off + (edge_off - top_off) * (j / nv) ** 2
            if extra: off += extra(u, v, j / nv)
            verts.append(p + nrm * off); uvs.append((i / nu, 1 - j / nv))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    ob = mesh_object(name, verts, faces, uvs=uvs, mat=M[mat_name])
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(ob.data); bm.free()
    fix_normals(ob.data)
    return ob


# v1.0 stylized hair: volume on top, a swept-up fringe, tighter sides, chunky clumps (k: 0 crown .. 1 hairline)
def hair_style(vol, fringe, clump, side=0.006, freq=(7, 11, 5, 7)):
    def f(u, v, k):
        front = max(0.0, math.cos(u))
        o = vol * (1 - k) ** 1.5
        o += fringe * front ** 3 * max(0.0, 1 - abs(k - 0.72) / 0.28)
        o -= side * math.sin(u) ** 2 * k * (1 - front)
        o += clump * min(1.0, k / 0.25) * (1 - k) ** 0.7 * (0.5 + 0.5 * math.sin(u * freq[0] + v * freq[1])) * (0.5 + 0.5 * math.cos(u * freq[2] - v * freq[3]))
        o -= vol * 0.35 * max(0.0, 1 - k / 0.12)                     # no peak at the crown
        return o
    return f


hair_short = head_shell('Hair_short', 0.017, 0.003, hairline, 'Hair', extra=hair_style(0.014, 0.014, 0.008))
hair_buzz = head_shell('Hair_buzz', 0.005, 0.0015, hairline, 'Hair', extra=hair_style(0.002, 0.002, 0.0015, 0.001))
# ponytail: short hair + tapered tube from the crown down the back
pt_v, pt_f, n = [], [], 12
path = [HC + V(0, -0.085, 0.05), HC + V(0, -0.12, 0.0), HC + V(0, -0.13, -0.08), HC + V(0, -0.115, -0.17), HC + V(0, -0.095, -0.24)]
rads = [0.03, 0.034, 0.03, 0.022, 0.008]
for k, (c, r) in enumerate(zip(path, rads)):
    for i in range(n):
        a = i / n * 2 * math.pi; pt_v.append(c + V(math.cos(a) * r, math.sin(a) * r * 0.8, 0))
for k in range(len(path) - 1):
    for i in range(n):
        a = k * n + i; b = k * n + (i + 1) % n; pt_f.append((a, b, b + n, a + n))
pony = mesh_object('ponytail_part', pt_v, pt_f, mat=M['Hair'])
hair_pony = head_shell('Hair_ponytail', 0.015, 0.003, hairline, 'Hair', extra=hair_style(0.006, 0.004, 0.003, 0.002, (9, 4, 3, 5)))
bpy.ops.object.select_all(action='DESELECT'); pony.select_set(True); hair_pony.select_set(True)
bpy.context.view_layer.objects.active = hair_pony; bpy.ops.object.join()
bun = ellipsoid('bun_part', HC + V(0, -0.075, 0.085), (0.042, 0.038, 0.036), 16, 10)
bun.data.materials.clear(); bun.data.materials.append(M['Hair'])
hair_bun = head_shell('Hair_bun', 0.015, 0.003, hairline, 'Hair', extra=hair_style(0.005, 0.004, 0.003, 0.002, (9, 4, 3, 5)))
bpy.ops.object.select_all(action='DESELECT'); bun.select_set(True); hair_bun.select_set(True)
bpy.context.view_layer.objects.active = hair_bun; bpy.ops.object.join()
# long: shell that continues down past the nape to the shoulders at the back
hair_long = head_shell('Hair_long', 0.02, 0.012, lambda u: hairline(u) + (0.75 if math.cos(u) < 0.2 else 0.0) * min(1, (0.2 - math.cos(u)) / 0.5), 'Hair',
                       extra=hair_style(0.01, 0.008, 0.005, 0.0, (10, 3, 4, 2)))

# Headwear
# v2.2.1: the cap comes from blender/bucket_hat.py (baseball_cap): its brim starts ON the crown's edge (the old brim
# started ~1 cm inside it, a dark slot between brim and crown) and curves down at the sides. The brim ring below is
# still built: the visor reuses it.
import bucket_hat as _BH
br_v, br_f = [], []
for k, rr in enumerate((0.0, 1.0)):
    for i in range(17):
        a = -1.25 + i / 16 * 2.5
        base_p = head_point(*sph(a, 1.12)) + V(0, 0, 0.0)
        out = V(math.sin(a), math.cos(a), 0)
        br_v.append(base_p + out * (0.012 + rr * 0.068 * math.cos(a * 0.9)) + V(0, 0, -rr * 0.018))
for i in range(16):
    br_f.append((i, i + 1, 17 + i + 1, 17 + i))
_cv, _ct, _cuv, _cn = _BH.baseball_cap()
hat = mesh_object('hat_crown', _BH.to_blender(_cv), _ct.tolist(), uvs=_cuv, mat=M['Headwear'])
_bm = bmesh.new(); _bm.from_mesh(hat.data); bmesh.ops.remove_doubles(_bm, verts=_bm.verts, dist=1e-5); _bm.to_mesh(hat.data); _bm.free()
hat_crown = hat; hat.name = 'Hat'


def band(name, v0, v1, off):
    return head_shell(name, off, off, lambda u: v0 + (v1 - v0) * (0.5 - 0.5 * math.cos(u)), 'Headwear')


hb_top = 0.98
headband_obj = head_shell('Headband', 0.011, 0.011, lambda u: 1.30 + 0.12 * (0.5 - 0.5 * math.cos(u)), 'Headwear',
                          nv=3, vmin_fn=lambda u: 1.02 + 0.12 * (0.5 - 0.5 * math.cos(u)))
visor_band = head_shell('Visor', 0.011, 0.011, lambda u: 1.15 + 0.12 * (0.5 - 0.5 * math.cos(u)), 'Headwear',
                        nv=3, vmin_fn=lambda u: 0.98 + 0.12 * (0.5 - 0.5 * math.cos(u)))
v_brim = mesh_object('visor_brim', [p + V(0, 0, 0.004) for p in br_v], br_f, mat=M['Headwear'])
sol = v_brim.modifiers.new('t', 'SOLIDIFY'); sol.thickness = 0.005; apply_modifiers(v_brim)
bpy.ops.object.select_all(action='DESELECT'); v_brim.select_set(True); visor_band.select_set(True)
bpy.context.view_layer.objects.active = visor_band; bpy.ops.object.join()


# ======================================================================= more garments
def shell2(name, mask, off_fn, mat_name):
    """Like shell(), but off_fn gets body vertex indices (so it can use bone/t info)."""
    polys = faces_in(mask)
    used = np.array(sorted({v for p in polys for v in p.vertices}))
    remap = {v: i for i, v in enumerate(used)}
    off = off_fn(used)
    verts = P[used] + N[used] * off[:, None]
    faces = [[remap[v] for v in p.vertices] for p in polys]
    return mesh_object(name, verts, faces, mat=M[mat_name]), used


def smooth_shell(ob, iters, lam=0.5, inflate=0.0):
    """Laplacian smoothing (removes body detail from baggy garments); boundaries only slide along themselves."""
    m = ob.data; co = verts_np(m); n0 = normals_np(m)
    ed = np.zeros(len(m.edges) * 2, np.int32); m.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
    bm = bmesh.new(); bm.from_mesh(m); bm.verts.ensure_lookup_table()
    bnd = np.array([v.is_boundary for v in bm.verts]); bm.free()
    nb = [[] for _ in range(len(co))]
    for a, b in ed:
        if bnd[a] == bnd[b] or not bnd[a]:
            nb[a].append(b)
        if bnd[a] == bnd[b] or not bnd[b]:
            nb[b].append(a)
    for _ in range(iters):
        avg = np.array([co[l].mean(0) if l else co[i] for i, l in enumerate(nb)])
        co = co + (avg - co) * lam
    co = co + n0 * inflate
    m.vertices.foreach_set('co', co.ravel()); m.update()


def dbg(ob, tag):
    m = ob.data; co = verts_np(m); ed = np.zeros(len(m.edges) * 2, np.int32); m.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
    L = np.linalg.norm(co[ed[:, 0]] - co[ed[:, 1]], axis=1)
    print('DBG %-12s %-8s verts %5d  edge max %.3f  p99 %.3f' % (ob.name, tag, len(co), L.max(), np.percentile(L, 99)))


# ======================================================================= clean edges: smooth every open boundary loop


def drop_islands(ob, keep_ratio=0.08):
    """Delete small disconnected scraps (e.g. a few faces left on a shoulder when a garment is cut from the body)."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    seen, islands = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        stack, isl = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop(); isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        islands.append(isl)
    biggest = max(len(i) for i in islands)
    kill = [f for isl in islands if len(isl) < biggest * keep_ratio for f in isl]
    if kill:
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        print('  %s: removed %d stray faces' % (ob.name, len(kill)))
    bm.to_mesh(ob.data); bm.free(); ob.data.update()


def smooth_boundary(ob, iters=14, lam=0.5):
    drop_islands(ob)
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    bv = [v for v in bm.verts if v.is_boundary]
    nb = {v.index: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in bv}
    for _ in range(iters):
        new = {}
        for v in bv:
            ns = nb[v.index]
            if len(ns) == 2:
                avg = (ns[0].co + ns[1].co) * 0.5
                new[v.index] = v.co.lerp(avg, lam)
        for i, co in new.items():
            bm.verts[i].co = co
    bm.to_mesh(ob.data); bm.free(); ob.data.update()



bones_of = lambda idx: nearest[idx]
tp_of = lambda idx: tpar[idx]
startsw = lambda idx, pre: np.char.startswith(nearest[idx], pre)
ramp = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1)
torso_long = ((np.isin(nearest, ['spine', 'chest']) | np.char.startswith(nearest, 'clavicle') |
               ((np.isin(nearest, ['hips']) | np.char.startswith(nearest, 'thigh')) & (z > 0.80)) |
               ((nearest == 'neck') & (z < 1.54))) & ~is_head)
arms_full = (np.char.startswith(nearest, 'upperarm') | (np.char.startswith(nearest, 'forearm') & (tpar < 0.93))) & ~is_head
legs_full = (((nearest == 'hips') & (z < 1.0)) | np.char.startswith(nearest, 'thigh') |
             (np.char.startswith(nearest, 'shin') & (tpar < 0.95))) & ~is_head
AXS = np.abs(P[:, 0])


def top_off(base, arm, cuff, band):
    def f(idx):
        o = np.full(len(idx), base)
        o[startsw(idx, 'upperarm') | startsw(idx, 'forearm')] = arm
        fa = startsw(idx, 'forearm'); o[fa] = arm + (cuff - arm) * ramp(tp_of(idx)[fa], 0.75, 0.93)
        zz = P[idx, 2]; o = np.where((zz < 0.86) & ~fa, np.minimum(o, band), o)
        o = np.where(zz > 1.47, np.minimum(o, 0.012), o)
        return o
    return f


long_sl, long_src = shell2('Shirt_long', torso | arms_full if False else (region('tee') | arms_full), top_off(0.009, 0.009, 0.006, 0.02), 'Shirt')
tube_hem(long_sl, 0.875, off=0.022)
clean_hems(long_sl, [('hips', 'z', 0.875), ('spine', 'z', 0.875), ('thigh', 'z', 0.875), ('forearm', 't', 0.93),
                     ('neck', 'collar', 1.528), ('chest', 'collar', 1.528), ('clavicle', 'collar', 1.528)])
smooth_neckline(long_sl)
hoodie, hoodie_src = shell2('Hoodie', torso_long | arms_full, top_off(0.032, 0.025, 0.011, 0.027), 'Shirt')
smooth_shell(hoodie, 8, 0.5, 0.004)
tube_hem(hoodie, 0.80, flare=1.05, off=0.036)
clean_hems(hoodie, [('hips', 'z', 0.80), ('spine', 'z', 0.80), ('thigh', 'z', 0.80), ('forearm', 't', 0.93),
                    ('neck', 'collar', 1.52), ('chest', 'collar', 1.52), ('clavicle', 'collar', 1.52)])
smooth_neckline(hoodie)
sweater, sweater_src = shell2('Sweater', torso_long | arms_full, top_off(0.024, 0.018, 0.01, 0.022), 'Shirt')
smooth_shell(sweater, 6, 0.5, 0.003)
tube_hem(sweater, 0.82, flare=1.045, off=0.03)
clean_hems(sweater, [('hips', 'z', 0.82), ('spine', 'z', 0.82), ('thigh', 'z', 0.82), ('forearm', 't', 0.93),
                     ('neck', 'collar', 1.53), ('chest', 'collar', 1.53), ('clavicle', 'collar', 1.53)])
smooth_neckline(sweater)
jersey_mask = torso_long & (z > 0.78) & ~((AXS > 0.168) & (z > 1.24)) & ~((AXS < 0.085) & (z > 1.43) & (P[:, 1] > 0)) & \
    ~((AXS < 0.07) & (z > 1.465) & (P[:, 1] < 0))
jersey, jersey_src = shell2('Jersey', jersey_mask, lambda idx: 0.028 + 0.02 * ramp(-P[idx, 2], -1.1, -0.8), 'Shirt')
smooth_shell(jersey, 8, 0.5, 0.004)
tube_hem(jersey, 0.79, flare=1.05, off=0.034)
clean_hems(jersey, [('hips', 'z', 0.79), ('spine', 'z', 0.79), ('thigh', 'z', 0.79)])

bb_mask = (((nearest == 'hips') & (z < 1.0)) | (np.char.startswith(nearest, 'thigh') & (tpar < 0.88))) & ~is_head
bball, bball_src = shell2('Shorts_bball', bb_mask, lambda idx: 0.012 + 0.04 * ramp(tp_of(idx), 0.0, 0.88) * startsw(idx, 'thigh'), 'Shorts')
smooth_shell(bball, 8, 0.5, 0.003)
clean_hems(bball, [('thigh', 't', 0.88)])


def pant_off(leg, hip, cuff):
    def f(idx):
        o = np.full(len(idx), hip)
        th = startsw(idx, 'thigh'); sh = startsw(idx, 'shin')
        o[th] = hip + (leg - hip) * ramp(tp_of(idx)[th], 0.3, 0.55)   # flare starts below where tops end
        o[sh] = leg + (cuff - leg) * ramp(tp_of(idx)[sh], 0.72, 0.95)
        return o
    return f


sweats, sweats_src = shell2('Sweatpants', legs_full, pant_off(0.04, 0.011, 0.012), 'Shorts')
smooth_shell(sweats, 10, 0.5, 0.004)
clean_hems(sweats, [('shin', 't', 0.95)])
joggers, joggers_src = shell2('Joggers', legs_full, pant_off(0.016, 0.01, 0.008), 'Shorts')
smooth_shell(joggers, 4, 0.5, 0.001)
clean_hems(joggers, [('shin', 't', 0.95)])

# v2.11 extra bottoms. They ship in their own file (assets/models/bottoms.glb): run with PB_EXTRA_BOTTOMS=1 and the build
# stops after skinning and exports only these (athlete.glb / athlete.blend are left alone). The game binds them to each
# athlete's skeleton at runtime (AthleteRig.attachExtra).
_hipz = ((nearest == 'hips') & (z < 1.0))
bike, _ = shell2('Shorts_bike', (_hipz | (np.char.startswith(nearest, 'thigh') & (tpar < 0.6))) & ~is_head, lambda idx: np.full(len(idx), 0.0095), 'Shorts')
smooth_shell(bike, 3, 0.5, 0.0005); clean_hems(bike, [('thigh', 't', 0.6)])
leggings, _ = shell2('Leggings', legs_full, pant_off(0.0085, 0.009, 0.0075), 'Shorts')
smooth_shell(leggings, 3, 0.5, 0.0005); clean_hems(leggings, [('shin', 't', 0.95)])
capris, _ = shell2('Capris', (_hipz | np.char.startswith(nearest, 'thigh') | (np.char.startswith(nearest, 'shin') & (tpar < 0.55))) & ~is_head,
                   pant_off(0.016, 0.01, 0.016), 'Shorts')
smooth_shell(capris, 4, 0.5, 0.001); clean_hems(capris, [('shin', 't', 0.55)])
board, _ = shell2('Shorts_board', (_hipz | np.char.startswith(nearest, 'thigh') | (np.char.startswith(nearest, 'shin') & (tpar < 0.1))) & ~is_head,
                  lambda idx: 0.013 + 0.034 * ramp(tp_of(idx), 0.0, 0.9) * startsw(idx, 'thigh') + 0.047 * startsw(idx, 'shin'), 'Shorts')
smooth_shell(board, 8, 0.5, 0.003); clean_hems(board, [('shin', 't', 0.1)])
track, _ = shell2('Trackpants', legs_full, pant_off(0.026, 0.011, 0.014), 'Shorts')
smooth_shell(track, 8, 0.5, 0.003); clean_hems(track, [('shin', 't', 0.95)])
EXTRA_BOTTOMS = [bike, leggings, capris, board, track]

# hood (down, resting around the back of the neck) + drawstrings
hv, hf, HN, HS = [], [], 28, 12
for i in range(HN + 1):
    a = math.radians(-105 + 210 * i / HN)
    c = (math.sin(a) * 0.118, -math.cos(a) * 0.105 + 0.012, 1.475 + 0.035 * math.cos(a))
    outw = np.array([math.sin(a), -math.cos(a), 0.0]); bulk = 1 + 0.7 * max(0, math.cos(a))
    for k in range(HS):
        b = k / HS * 2 * math.pi
        hv.append(np.array(c) + outw * (0.03 + math.cos(b) * 0.032 * bulk) + np.array([0, 0, math.sin(b) * 0.05 * bulk]))
for i in range(HN):
    for k in range(HS):
        a0 = i * HS + k; a1 = i * HS + (k + 1) % HS
        hf.append((a0, a1, a1 + HS, a0 + HS))
# (v1.1: the hood is grown from the hoodie's neckline below, so the hoodie stays one piece)
str_v, str_f = [], []
for sx in (1, -1):
    base = len(str_v)
    for j in range(9):
        t = j / 8; c = np.array([sx * (0.042 + 0.006 * t), 0.112 + 0.012 * t, 1.465 - 0.19 * t])
        for k in range(6):
            b = k / 6 * 2 * math.pi; str_v.append(c + np.array([math.cos(b) * 0.0045, math.sin(b) * 0.0045, 0]))
    for j in range(8):
        for k in range(6):
            a0 = base + j * 6 + k; a1 = base + j * 6 + (k + 1) % 6; str_f.append((a0, a1, a1 + 6, a0 + 6))
strings = mesh_object('Hoodie_strings', str_v, str_f, mat=M['Strings'])

# beanie (slouchy) with folded cuff, bucket hat, ski mask
beanie = head_shell('Beanie', 0.016, 0.012, lambda u: 1.42 - 0.08 * max(0, math.cos(u)), 'Headwear', nu=40, nv=16)
bv = verts_np(beanie.data); d = bv - HC; dn = d / np.linalg.norm(d, axis=1, keepdims=True)
slouch = np.clip(-dn[:, 1], 0, 1) * np.clip(dn[:, 2] + 0.2, 0, 1)
bv = bv + dn * (slouch ** 1.5 * 0.03)[:, None]; beanie.data.vertices.foreach_set('co', bv.ravel())
cuff = head_shell('beanie_cuff', 0.022, 0.022, lambda u: 1.42 - 0.08 * max(0, math.cos(u)), 'Headwear', nv=3,
                  vmin_fn=lambda u: 1.2 - 0.08 * max(0, math.cos(u)))
bpy.ops.object.select_all(action='DESELECT'); cuff.select_set(True); beanie.select_set(True)
bpy.context.view_layer.objects.active = beanie; bpy.ops.object.join()

# v2.2.1: a real bucket hat (blender/bucket_hat.py): one watertight piece (the old crown shell + separate brim ring
# left a ~3 cm hole between them), soft domed top, tapered sides, short brim sloping down all round
import bucket_hat as _BH
_bv, _bt, _buv, _bn, _bcl = _BH.bucket_hat()
bucket = mesh_object('Bucket', _BH.to_blender(_bv), _bt.tolist(), uvs=_buv, mat=M['Headwear'])
_bm = bmesh.new(); _bm.from_mesh(bucket.data); bmesh.ops.remove_doubles(_bm, verts=_bm.verts, dist=1e-5); _bm.to_mesh(bucket.data); _bm.free()

mask_ob = head_shell('SkiMask', 0.007, 0.007, lambda u: 2.55, 'Headwear', nu=48, nv=28)
mv = verts_np(mask_ob.data); d = mv - HC; dn = d / np.linalg.norm(d, axis=1, keepdims=True)
ear = np.exp(-((np.abs(dn[:, 0]) - 0.98) / 0.12) ** 2 - ((dn[:, 2] + 0.08) / 0.3) ** 2)
mv = mv + dn * (ear * 0.012)[:, None]; mask_ob.data.vertices.foreach_set('co', mv.ravel())
bm = bmesh.new(); bm.from_mesh(mask_ob.data); bm.faces.ensure_lookup_table()
kill = []
for f in bm.faces:
    c = np.array(tuple(f.calc_center_median())) - HC; c /= np.linalg.norm(c)
    u = math.atan2(c[0], c[1]); v = math.acos(max(-1, min(1, c[2])))
    if abs(u) < 0.62 and 1.27 < v < 1.62:
        kill.append(f)
bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(mask_ob.data); bm.free()

# sunglasses, wristbands, chain
parts = []
for s_ in (1, -1):
    ed_ = V(0.38 * s_, 0.92, 0.1 - FDZ); ed_ /= np.linalg.norm(ed_)
    lp = head_point(*ed_) + ed_ * 0.016
    lens = ellipsoid('lens', lp, (0.027, 0.005, 0.02), 16, 8, rot=(0, 0, -math.atan2(ed_[0], ed_[1]) * 0.8))
    lens.data.materials.clear(); lens.data.materials.append(M['Lens']); parts.append(lens)
    armp = ellipsoid('arm', HC + V(0.088 * s_, -0.005, 0.02), (0.004, 0.06, 0.004), 8, 6)
    armp.data.materials.clear(); armp.data.materials.append(M['Frame']); parts.append(armp)
    hinge = ellipsoid('hinge', HC + V(0.082 * s_, 0.076, 0.018), (0.006, 0.014, 0.006), 8, 6)
    hinge.data.materials.clear(); hinge.data.materials.append(M['Frame']); parts.append(hinge)
bridge = ellipsoid('bridge', head_point(*V(0, 1, 0.1 - FDZ) / np.linalg.norm(V(0, 1, 0.1 - FDZ))) + V(0, 0.016, 0.004), (0.014, 0.004, 0.004), 8, 6)
bridge.data.materials.clear(); bridge.data.materials.append(M['Frame']); parts.append(bridge)
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); glasses = parts[0]; glasses.name = 'Sunglasses'

wb = []
for s_, f_ in ((1, lambda p: p), (-1, mirror)):
    c = f_(ELB + (WRI - ELB) * 0.88); ax = f_(WRI) - f_(ELB); ax /= np.linalg.norm(ax)
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=8, major_radius=0.033, minor_radius=0.011, location=(0, 0, 0))
    t_ = bpy.context.object; t_.scale = (1, 0.9, 1.6)
    t_.rotation_mode = 'QUATERNION'; t_.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector(tuple(ax)))
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    t_.location = tuple(c); bpy.ops.object.transform_apply(location=True)
    t_.data.materials.append(M['Wristband']); t_.data.shade_smooth(); wb.append(t_)
bpy.ops.object.select_all(action='DESELECT'); wb[0].select_set(True); wb[1].select_set(True)
bpy.context.view_layer.objects.active = wb[0]; bpy.ops.object.join(); wristbands = wb[0]; wristbands.name = 'Wristbands'

ch_v, ch_f, CN, CS = [], [], 72, 8
path = []
for i in range(CN):
    a = i / CN * 2 * math.pi; fr = max(0.0, math.cos(a))
    path.append(np.array([math.sin(a) * 0.088, math.cos(a) * 0.072 + 0.018 + 0.03 * fr ** 2, 1.49 - 0.13 * fr ** 2.2]))
for i in range(CN):
    c = path[i]; tng = path[(i + 1) % CN] - path[i - 1]; tng /= np.linalg.norm(tng)
    nrm_ = np.cross(tng, [0, 0, 1]); nrm_ /= (np.linalg.norm(nrm_) + 1e-9); bin_ = np.cross(tng, nrm_)
    for k in range(CS):
        b = k / CS * 2 * math.pi; ch_v.append(c + (nrm_ * math.cos(b) + bin_ * math.sin(b)) * 0.0048)
for i in range(CN):
    for k in range(CS):
        a0 = i * CS + k; a1 = i * CS + (k + 1) % CS; b0 = ((i + 1) % CN) * CS + k; b1 = ((i + 1) % CN) * CS + (k + 1) % CS
        ch_f.append((a0, a1, b1, b0))
chain = mesh_object('Chain', ch_v, ch_f, mat=M['Chain'])

smooth_boundary(hoodie)
# hood (down): a thick rolled cowl grown from the neckline, fullest at the back, slim at the front
collar_from_neck(hoodie, [(0, 0), (0.004, 0.03), (0.03, 0.058), (0.064, 0.05), (0.08, 0.016), (0.07, -0.02), (0.05, -0.034)],
                 lambda a: 0.3 + 0.7 * max(0.0, -math.cos(a)) ** 0.8)
bpy.data.objects.remove(strings)   # v1.1: no loose drawstring pieces - the hoodie is a single surface
hoodie_src = hoodie_src  # shell vertices come first in the joined mesh


# ---- v1.0 new items -------------------------------------------------------------------------
# Polo: the tee + a fold-down collar and a two-button placket
polo = tee.copy(); polo.data = tee.data.copy(); polo.name = 'Polo'; bpy.context.scene.collection.objects.link(polo)
TUBE_TOPS.add('Polo'); TUBE_TOP_CUT['Polo'] = TUBE_TOP_CUT.get('Shirt_tee', 0.995)
# collar grown from the neckline (stand, fold, flap spreading at the front) - welded, so the polo is one piece
_front = lambda a: max(0.0, math.cos(a)) ** 2
collar_from_neck(polo, [(0, 0), (-0.004, 0.018), (0.004, 0.024), (0.024, 0.004), (0.03, -0.008)],
                 lambda a: smooth01_np(abs(a) / 0.35) * (1 + 0.3 * _front(a)))
# placket: a trim-coloured band down the shirt's own front (no separate strip / buttons)
polo.data.materials.append(M['TrimTop']); _pmi = len(polo.data.materials) - 1
for _p in polo.data.polygons:
    _c = _p.center
    if abs(_c.x) < 0.016 and _c.y > 0.05 and 1.35 < _c.z < 1.48:
        _p.material_index = _pmi

# Athletic dress: the tank's bodice + a flared skirt from the waist
dress = tank.copy(); dress.data = tank.data.copy(); dress.name = 'Dress'; bpy.context.scene.collection.objects.link(dress)
bm = bmesh.new(); bm.from_mesh(dress.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < 1.03], context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(dress.data); bm.free()
DRS = [(0.98, 0.168, 0.132), (0.86, 0.205, 0.162), (0.74, 0.232, 0.185), (0.64, 0.248, 0.198)]
_de = verts_np(dress.data)[_bottom_edge(dress, 1.03)]
_de = _de[np.argsort(np.arctan2(_de[:, 0], _de[:, 1] + 0.006))]; _da = np.arctan2(_de[:, 0], _de[:, 1] + 0.006); DN = len(_de)
dv, df_, DR = [tuple(p) for p in _de], [], 12
for j in range(1, DR + 1):
    f_ = j / DR * (len(DRS) - 1); k_ = min(len(DRS) - 2, int(f_)); w_ = f_ - k_
    zz, rx, ry = [DRS[k_][c] + (DRS[k_ + 1][c] - DRS[k_][c]) * w_ for c in range(3)]
    bl = min(1.0, j / 3)                                                   # ease out of the bodice's own shape
    for i in range(DN):
        a = _da[i]; e = _de[i]
        tx, ty = math.sin(a) * rx, math.cos(a) * ry - 0.006
        dv.append((e[0] + (tx - e[0]) * bl, e[1] + (ty - e[1]) * bl, e[2] + (zz - e[2]) * min(1.0, j / DR * 1.0 + (0.0 if j > 1 else 0))))
for j in range(DR):
    for i in range(DN):
        a = j * DN + i; b = j * DN + (i + 1) % DN; df_.append((a, b, b + DN, a + DN))
skirt = mesh_object('dress_skirt', dv, df_, mat=M['Shirt'])
bpy.ops.object.select_all(action='DESELECT'); skirt.select_set(True); dress.select_set(True)
bpy.context.view_layer.objects.active = dress; bpy.ops.object.join(); weld(dress); drop_islands(dress, 0.2)

# Compression sleeve (right arm) and knee sleeves: tight accessory layers in the accessory colour
_sl_mask = ((np.char.startswith(nearest, 'upperarm.R') & (tpar > 0.3)) | (np.char.startswith(nearest, 'forearm.R') & (tpar < 0.9))) & ~is_head & (P[:, 0] > 0)
sleeve_ob, _ = shell2('Sleeve', _sl_mask, lambda idx: np.full(len(idx), 0.0028), 'Wristband')
_kn_mask = ((np.char.startswith(nearest, 'thigh') & (tpar > 0.8)) | (np.char.startswith(nearest, 'shin') & (tpar < 0.2))) & ~is_head
knees_ob, _ = shell2('KneeSleeves', _kn_mask, lambda idx: np.full(len(idx), 0.0045), 'Wristband')


def densify(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    bm.to_mesh(ob.data); bm.free(); ob.data.update(); ob.data.shade_smooth()


for ob_ in (tank, jersey, sho, bball):
    densify(ob_)

# ======================================================================= cloth freedom (max distance, metres)
def cloth_attr(ob, fn):
    q = verts_np(ob.data)
    val = np.clip(fn(q), 0, 0.3).astype(np.float32)
    if ob.name in TUBE_TOP_CUT:   # the hem ring hangs from a pinned top row
        topz = TUBE_TOP_CUT[ob.name]
        val *= np.clip((topz - q[:, 2]) / 0.06, 0, 1) * (q[:, 2] < topz + 0.001) + (q[:, 2] >= topz + 0.001)
    at = ob.data.attributes.new('_CLOTH', 'FLOAT', 'POINT'); at.data.foreach_set('value', val)
    print('  cloth %-14s max %.3f m, %d/%d free verts' % (ob.name, val.max(), int((val > 0.004).sum()), len(val)))


def qinfo(q):
    inf = bone_info(q); Dm = np.stack([inf[n][0] for n in names], 1); k = np.argmin(Dm, 1)
    nb_ = np.array(names)[k]; t_ = np.array([inf[n][1][i] for i, n in enumerate(nb_)])
    return nb_, t_


def top_free(hem_z, hem_max, sleeve=None, forearm=None, extra=None):
    def f(q):
        nb_, t_ = qinfo(q); zz = q[:, 2]
        v = ramp(-zz, -(hem_z + 0.27), -hem_z) * hem_max
        ua = np.char.startswith(nb_, 'upperarm'); fa = np.char.startswith(nb_, 'forearm')
        if sleeve:
            v[ua] = np.maximum(v[ua], ramp(t_[ua], sleeve[0], sleeve[1]) * sleeve[2])
        if forearm:
            v[fa] = forearm * np.sin(np.pi * ramp(t_[fa], -0.1, 0.93)) * (1 - ramp(t_[fa], 0.78, 0.93))
        v[zz > 1.42] = 0
        if extra:
            v = extra(q, v)
        return v
    return f


def hoodie_extra(q, v):
    hood_m = (q[:, 2] > 1.40) & (np.hypot(q[:, 0], q[:, 1] - 0.0) > 0.1) & (q[:, 1] < 0.08)
    v[hood_m] = 0.03 * np.clip(-q[hood_m, 1] / 0.12, 0.2, 1)
    str_m = (np.abs(q[:, 0]) < 0.06) & (q[:, 1] > 0.1) & (q[:, 2] < 1.47)
    v[str_m] = ramp(-q[str_m, 2], -1.46, -1.28) * 0.16
    return v


cloth_attr(tee, top_free(0.875, 0.04, (0.12, 0.42, 0.03)))
cloth_attr(tank, top_free(0.875, 0.03))
cloth_attr(long_sl, top_free(0.875, 0.03, (0.2, 1.0, 0.012), 0.014))
cloth_attr(hoodie, top_free(0.80, 0.06, (0.1, 0.7, 0.04), 0.045, hoodie_extra))
cloth_attr(sweater, top_free(0.82, 0.05, (0.1, 0.7, 0.032), 0.036))
cloth_attr(polo, top_free(0.875, 0.035, (0.12, 0.42, 0.025)))
cloth_attr(dress, lambda q: ramp(-q[:, 2], -1.0, -0.66) * 0.1)
cloth_attr(jersey, top_free(0.79, 0.09, None, None,
                            lambda q, v: np.maximum(v, (np.abs(q[:, 0]) > 0.1) * (q[:, 2] > 1.15) * (q[:, 2] < 1.40) * 0.02)))


def leg_free(thigh_max, thigh_end, shin_max=0.0, cuff_t=0.95):
    def f(q):
        nb_, t_ = qinfo(q); v = np.zeros(len(q))
        th = np.char.startswith(nb_, 'thigh'); sh = np.char.startswith(nb_, 'shin')
        v[th] = ramp(t_[th], 0.05 if thigh_end < 0.6 and shin_max == 0 else 0.3, thigh_end) * thigh_max
        v[sh] = shin_max * (1 - ramp(t_[sh], 0.7, cuff_t)) * (0.6 + 0.4 * ramp(t_[sh], 0, 0.3))
        return v
    return f


cloth_attr(sho, leg_free(0.03, 0.42))
cloth_attr(bball, leg_free(0.08, 0.88))
cloth_attr(sweats, leg_free(0.05, 0.5, 0.07))
cloth_attr(joggers, leg_free(0.018, 0.5, 0.022))
cloth_attr(skort, lambda q: ramp(-q[:, 2], -0.97, -0.70) * 0.11)
cloth_attr(hair_pony, lambda q: ((q[:, 1] < HC[1] - 0.075) & (q[:, 2] < HC[2] + 0.07)) * ramp(-q[:, 2], -(HC[2] + 0.04), -(HC[2] - 0.24)) * 0.26)
cloth_attr(hair_long, lambda q: (q[:, 1] < HC[1] + 0.02) * ramp(-q[:, 2], -(HC[2] - 0.04), -(HC[2] - 0.2)) * 0.07)
cloth_attr(beanie, lambda q: np.clip(-(q[:, 1] - HC[1]) / 0.1, 0, 1) * ramp(q[:, 2], HC[2] + 0.06, HC[2] + 0.13) * 0.018)
cloth_attr(bucket, lambda q: _BH.brim_leash(np.stack([q[:, 0], q[:, 2], -q[:, 1]], axis=-1)))   # v2.2.1: the brim, not the crown
cloth_attr(mask_ob, lambda q: ramp(-q[:, 2], -(HC[2] - 0.1), -(HC[2] - 0.2)) * 0.012)
cloth_attr(chain, lambda q: ramp(q[:, 1], 0.04, 0.12) * 0.035)


# ======================================================================= fabric types (one texture set per fabric)
def fabric_set(kind, S=512):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    n1 = fbm(S, S, 5, 16, seed=hash(kind) % 1000)
    rng_ = np.random.default_rng(abs(hash(kind)) % 1000)
    if kind == 'poly':      # smooth interlock knit, slight sheen
        h = 0.5 + 0.25 * np.sin(2 * np.pi * x * 96) * np.sin(2 * np.pi * y * 128) + 0.1 * n1
        lum = 0.95 + (n1 - 0.5) * 0.05; rough = 0.52; st = 0.8
    elif kind == 'mesh':    # athletic mesh: hex grid of small holes
        gx = (x * 40) % 1.0; gy = ((y * 46) + 0.5 * (np.floor(x * 40) % 2)) % 1.0
        hole = np.hypot(gx - 0.5, gy - 0.5) < 0.22
        h = 1.0 - hole * 0.9 + 0.05 * n1; lum = 0.95 - hole * 0.28; rough = 0.6; st = 2.2
    elif kind == 'fleece':  # cotton fleece: heathered, fuzzy
        speck = rng_.random((S, S)).astype(np.float32)
        speck = (speck + np.roll(speck, 1, 0) + np.roll(speck, 1, 1) + np.roll(speck, -1, 1)) / 4
        h = speck * 0.6 + n1 * 0.4; lum = 0.84 + 0.14 * speck + (n1 - 0.5) * 0.06; rough = 0.97; st = 1.1
    elif kind == 'knit':    # V-stitch knit (sweater, beanie, mask, socks)
        cx = (x * 48) % 1.0; ry = (y * 64 + np.abs(cx - 0.5) * 0.9) % 1.0
        h = (1 - np.abs(cx - 0.5) * 2) * 0.6 + (np.sin(2 * np.pi * ry) * 0.5 + 0.5) * 0.4
        lum = 0.86 + 0.14 * h; rough = 0.93; st = 2.6
    elif kind == 'nylon':   # ripstop nylon
        grid = ((x * 24) % 1.0 < 0.06) | ((y * 24) % 1.0 < 0.06)
        h = grid * 0.8 + n1 * 0.1; lum = 0.97 - grid * 0.04; rough = 0.42; st = 1.0
    elif kind == 'pleat':   # pleated skort fabric
        ph = (x * 10) % 1.0
        h = np.where(ph < 0.85, ph / 0.85, (1 - ph) / 0.15) + 0.05 * n1; lum = 0.92 + 0.08 * h; rough = 0.5; st = 3.0
    elif kind == 'twill':   # cap / hat cotton twill
        h = ((x + y) * 90) % 1.0; h = np.abs(h - 0.5) * 2 * 0.8 + n1 * 0.2; lum = 0.92 + 0.08 * h; rough = 0.82; st = 1.4
    elif kind == 'terry':   # sweat bands: looped terry cloth
        t = fbm(S, S, 3, 96, seed=77); h = t ** 2 * 1.4; lum = 0.88 + 0.12 * t; rough = 1.0; st = 2.4
    c = make_image('fab_%s_c' % kind, np.stack([np.clip(lum, 0, 1)] * 3, -1))
    nm = make_image('fab_%s_n' % kind, height_to_normal(h.astype(np.float32), st), non_color=True)
    return c, nm, rough


FABRIC_OF = {'Shirt_tee': ('Shirt', 'poly'), 'Shirt_tank': ('Shirt', 'poly'), 'Shirt_long': ('Shirt', 'poly'),
             'Jersey': ('Shirt', 'mesh'), 'Hoodie': ('Shirt', 'fleece'), 'Sweater': ('Shirt', 'knit'),
             'Shorts': ('Shorts', 'nylon'), 'Skort': ('Shorts', 'pleat'), 'Shorts_bball': ('Shorts', 'mesh'),
             'Sweatpants': ('Shorts', 'fleece'), 'Joggers': ('Shorts', 'fleece'),
             'Shorts_bike': ('Shorts', 'nylon'), 'Leggings': ('Shorts', 'nylon'), 'Capris': ('Shorts', 'nylon'),
             'Shorts_board': ('Shorts', 'nylon'), 'Trackpants': ('Shorts', 'nylon'),
             'Hat': ('Headwear', 'twill'), 'Visor': ('Headwear', 'twill'), 'Bucket': ('Headwear', 'twill'),
             'Beanie': ('Headwear', 'knit'), 'SkiMask': ('Headwear', 'knit'), 'Headband': ('Headwear', 'terry'),
             'Wristbands': ('Wristband', 'terry'), 'Socks': ('Socks', 'knit'),
             'Polo': ('Shirt', 'poly'), 'Dress': ('Shirt', 'poly'), 'Sleeve': ('Wristband', 'nylon'), 'KneeSleeves': ('Wristband', 'knit')}
_FAB_CACHE, _MAT_CACHE = {}, {}


def fabric_material(slot, kind):
    key = slot + '_' + kind
    if key not in _MAT_CACHE:
        if kind not in _FAB_CACHE:
            _FAB_CACHE[kind] = fabric_set(kind)
        c, nm, rough = _FAB_CACHE[kind]
        _MAT_CACHE[key] = material(key, base_tex=c, normal_tex=nm, rough=rough, normal_strength=0.9,
                                   double_sided=slot in ('Shirt', 'Shorts', 'Headwear'))
    return _MAT_CACHE[key]


def apply_fabrics(objs):
    for ob in objs:
        if ob.name not in FABRIC_OF:
            continue
        slot, kind = FABRIC_OF[ob.name]
        for i, m in enumerate(ob.data.materials):
            if m and m.name.split('.')[0] in (slot, 'Shirt', 'Shorts', 'Headwear', 'Socks', 'Wristband'):
                ob.data.materials[i] = fabric_material(slot, kind)


# socks: their own thin knit layer (clean top edge instead of a jagged material border on the skin)
_sock_mask = ((np.char.startswith(nearest, 'shin') & (z < 0.19)) | np.char.startswith(nearest, 'foot') |
              np.char.startswith(nearest, 'toe')) & ~is_head
socks_ob, socks_src = shell2('Socks', _sock_mask, lambda idx: np.full(len(idx), 0.0035), 'Socks')
smooth_boundary(socks_ob, 20)
for ob_ in (tee, long_sl, sweater, sho, bball, sweats, joggers, sleeve_ob, knees_ob) + tuple(EXTRA_BOTTOMS):
    smooth_boundary(ob_)
for ob_ in (tank, jersey):   # sleeveless: gentler, so the shoulder straps keep their width
    smooth_boundary(ob_, 5)


def add_trim(ob, mat, width, pick):
    """v1.0: a band of faces along the boundary loops chosen by pick(boundary_point) gets the trim material:
    every face touching such a boundary, then more rings of faces until the band is about `width` wide."""
    if mat.name not in [m.name for m in ob.data.materials if m]:
        ob.data.materials.append(mat)
    mi = [m.name if m else '' for m in ob.data.materials].index(mat.name)
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    seed = {v for v in bm.verts if v.is_boundary and pick(np.array(tuple(v.co)))}
    if not seed:
        bm.free(); return
    band, front, dist = set(), set(seed), 0.0
    while front and dist < width:
        ring = {f for v in front for f in v.link_faces} - band
        if not ring: break
        band |= ring
        el = [e.calc_length() for f in ring for e in f.edges]; dist += sum(el) / len(el)
        front = {v for f in ring for v in f.verts} - seed; seed |= front
    for f in band: f.material_index = mi
    n = len(band)
    bm.to_mesh(ob.data); bm.free()
    print('  trim %-12s %d faces' % (ob.name, n))


def side_stripe(ob, mat, half=0.011, zmax=1.2):
    """Faces on the outer side of each leg (a racing stripe)."""
    if mat.name not in [m.name for m in ob.data.materials if m]:
        ob.data.materials.append(mat)
    mi = [m.name if m else '' for m in ob.data.materials].index(mat.name)
    for p in ob.data.polygons:
        c = p.center
        if c.z < zmax and abs(c.x) > 0.06 and abs(c.y - 0.0) < half and p.normal.x * math.copysign(1, c.x) > 0.6:
            p.material_index = mi


upperish = lambda q: q[2] > 1.38                     # collar / neckline
not_hem = lambda q: q[2] > 1.08                      # every opening except the bottom hem (and the tube-hem seam at ~1.0)
# v1.3: crew collars - a slim rib grown up from the (higher, smoothed) neckline instead of a trim ring of the
# body's own big faces, which looked blocky at the sides of the neck
RIB = [(0, 0), (0.0, 0.009), (-0.003, 0.017)]
collar_from_neck(tee, RIB, lambda a: 1.0, mat=M['TrimTop'])
collar_from_neck(long_sl, RIB, lambda a: 1.0, mat=M['TrimTop'])
collar_from_neck(sweater, [(0, 0), (0.002, 0.01), (-0.002, 0.02)], lambda a: 1.0)
add_trim(tee, M['TrimTop'], 0.014, lambda q: abs(q[0]) > 0.2 and q[2] > 1.1)
add_trim(polo, M['TrimTop'], 0.012, lambda q: abs(q[0]) > 0.2 and q[2] > 1.1)
add_trim(tank, M['TrimTop'], 0.011, not_hem)
add_trim(jersey, M['TrimTop'], 0.018, not_hem)
add_trim(dress, M['TrimTop'], 0.011, lambda q: q[2] > 1.1)
add_trim(long_sl, M['TrimTop'], 0.016, lambda q: abs(q[0]) > 0.3 and q[2] < 1.25)
add_trim(sweater, M['TrimTop'], 0.02, lambda q: q[2] < 1.38)
add_trim(sho, M['TrimBottom'], 0.024, lambda q: q[2] > 0.95)
add_trim(bball, M['TrimBottom'], 0.02, lambda q: True)
add_trim(joggers, M['TrimBottom'], 0.03, lambda q: q[2] < 0.3)
add_trim(skort, M['TrimBottom'], 0.02, lambda q: q[2] > 0.95)
side_stripe(sho, M['TrimBottom']); side_stripe(bball, M['TrimBottom'], 0.014); side_stripe(sweats, M['TrimBottom'], 0.009)
side_stripe(joggers, M['TrimBottom'], 0.008)
add_trim(bike, M['TrimBottom'], 0.016, lambda q: q[2] > 0.95); add_trim(leggings, M['TrimBottom'], 0.02, lambda q: q[2] > 0.95)
add_trim(capris, M['TrimBottom'], 0.018, lambda q: True); add_trim(board, M['TrimBottom'], 0.03, lambda q: q[2] > 0.95)
add_trim(track, M['TrimBottom'], 0.026, lambda q: True); side_stripe(track, M['TrimBottom'], 0.012)
add_trim(socks_ob, M['Shirt_stripe'], 0.012, lambda q: q[2] > 0.15)

if MIX:
    # v1.8: the mannequin becomes the visible body. The clothes were cut from the reference body (P), so keep the
    # mannequin inside them: wherever it sticks out of the reference surface by more than the thinnest garment layer
    # worn there allows, pull it in (smoothly). Then its stronger muscle definition, then the covered faces go.
    from mathutils.bvhtree import BVHTree as _BVH
    from mathutils import kdtree as _kdt
    _ref = _BVH.FromPolygons([tuple(q) for q in P], [tuple(p_.vertices) for p_ in ME0.polygons])
    _kdP = _kdt.KDTree(len(P))
    for _i, _q in enumerate(P): _kdP.insert(tuple(_q), _i)
    _kdP.balance()
    Q = verts_np(mx.data); nQ = len(FIT['V'])
    near = np.array([_kdP.find(tuple(q))[1] for q in Q])
    nb, tq = nearest[near], tpar[near]
    tol = np.full(len(Q), 0.005)                                   # torso / upper arms under a tee: 9 mm shirt
    tol[np.char.startswith(nb, 'thigh') & (tq < 0.6)] = 0.002     # shorts 11 mm, the skort sits closer
    tol[np.char.startswith(nb, 'thigh') & (tq >= 0.6)] = 0.002    # knee sleeves 4.5 mm
    tol[np.char.startswith(nb, 'shin')] = 0.003
    tol[np.char.startswith(nb, 'shin') & (Q[:, 2] < 0.2)] = 0.0015  # socks 3.5 mm
    tol[np.char.startswith(nb, 'foot') | np.char.startswith(nb, 'toe')] = 0.0015
    tol[np.char.startswith(nb, 'forearm.R') | (np.char.startswith(nb, 'upperarm.R') & (tq > 0.3))] = 0.0012   # compression sleeve 2.8 mm
    tol[np.char.startswith(nb, 'forearm.L')] = 0.003               # wristband
    tol[nb == 'neck'] = 0.003
    # the armpit crease: the mannequin's skin web sits where a sleeve's shell bridges the crease - tuck it well in
    _pit = ((np.char.startswith(nb, 'clavicle') | (np.char.startswith(nb, 'upperarm') & (tq < 0.3)) | (nb == 'chest'))
            & (np.abs(Q[:, 0]) > 0.11) & (Q[:, 2] > 1.18) & (Q[:, 2] < 1.42))
    tol[_pit] = -0.01
    free = np.char.startswith(nb, 'hand') | (np.arange(len(Q)) >= nQ) | (Q[:, 2] > 1.5)   # hands, head, face parts
    Qm = Q.copy(); Qm[:nQ] += (FIT['Vm'] - FIT['V'])               # with the muscle definition
    disp = np.zeros_like(Q)
    # pull straight toward the nearest bone (a radial shrink keeps the shape smooth; pulling along the reference
    # surface's normal dragged the armpit skin sideways into a flap)
    _inf = bone_info(Qm); _D = np.stack([_inf[n][0] for n in names], 1); _k = np.argmin(_D, 1)
    _C = np.stack([_inf[names[j]][2][i] for i, j in enumerate(_k)])
    for i in np.nonzero(~free)[0]:
        dv = Qm[i] - _C[i]; r = np.linalg.norm(dv)
        if r < 1e-4: continue
        hit = _ref.ray_cast(Vector(tuple(_C[i])), Vector(tuple(dv / r)), 0.4)
        if hit[0] is None: continue
        rr = hit[3]
        if r > rr + tol[i]:
            disp[i] = -dv / r * (r - rr - tol[i])
    ed_ = np.zeros(len(mx.data.edges) * 2, np.int32); mx.data.edges.foreach_get('vertices', ed_); ed_ = ed_.reshape(-1, 2)
    for _ in range(4):   # spread the push a little so it leaves no crease (never less than needed)
        S_ = np.zeros_like(disp); np.add.at(S_, ed_[:, 0], disp[ed_[:, 1]]); np.add.at(S_, ed_[:, 1], disp[ed_[:, 0]])
        dg = np.bincount(ed_.ravel(), minlength=len(Q))[:, None]
        avg = S_ / np.maximum(dg, 1)
        disp = np.where((np.linalg.norm(avg, axis=1) > np.linalg.norm(disp, axis=1))[:, None] & ~free[:, None], avg * 0.9, disp)
    Qm = Qm + disp
    _dl = np.linalg.norm(disp, axis=1)
    print('  mannequin kept inside the clothes: %d vertices pulled in (max %.1f mm at %s, %s; p99 %.1f mm)' % ((_dl > 1e-4).sum(), _dl.max() * 1000, np.round(Q[_dl.argmax()], 3), nb[_dl.argmax()], np.percentile(_dl[_dl > 1e-4], 99) * 1000))
    mx.data.vertices.foreach_set('co', Qm.ravel()); mx.data.update()
    cover_mx = cover[near]
    bpy.data.objects.remove(body); body = mx; body.name = 'Body'; me = body.data
    # v2.2.1: shorter chin (blender/chin_fix.py): the jaw hung low and jutted forward
    import chin_fix as _CF
    _Qc = verts_np(me); _Qc = _Qc + _CF.chin_offset_blender(_Qc); me.vertices.foreach_set('co', _Qc.ravel()); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(cover_mx[v.index] for v in f.verts)], context='FACES_ONLY')
    bm.to_mesh(me); bm.free()
    bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode='OBJECT')

# ======================================================================= UVs for cloth/body
def smart_uv(ob, scale=1.0):
    """Box (cube) projection: each face uses the axis its normal faces most (no UI context needed)."""
    m = ob.data
    uvl = (m.uv_layers.get('UVMap') or m.uv_layers.new(name='UVMap')).data
    co = verts_np(m)
    for poly in m.polygons:
        n = poly.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        for li in poly.loop_indices:
            p = co[m.loops[li].vertex_index]
            uvl[li].uv = (p[a] * scale, p[b] * scale)


for ob, sc in [(body, 6.0), (tee, 8.0), (tank, 8.0), (sho, 8.0), (skort, 8.0), (shoe, 6.0), (hat, 6.0), (headband_obj, 6.0), (visor_band, 6.0),
               (long_sl, 8.0), (hoodie, 7.0), (sweater, 7.0), (jersey, 8.0), (bball, 8.0), (sweats, 7.0), (joggers, 8.0),
               (beanie, 7.0), (bucket, 7.0), (mask_ob, 8.0), (wristbands, 8.0), (socks_ob, 8.0),
               (polo, 8.0), (dress, 8.0), (sleeve_ob, 8.0), (knees_ob, 8.0), (shoe_run, 6.0)]:
    smart_uv(ob, sc)

print('TIME %.1fs before: ============= armature' % (time.time() - _T0))
# ======================================================================= armature + skinning
arm = bpy.data.armatures.new('Armature'); rig = bpy.data.objects.new('Armature', arm); link(rig)
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for nm, h, t, par in BONES:
    eb = arm.edit_bones.new(nm); eb.head = tuple(h); eb.tail = tuple(t)
    if par: eb.parent = arm.edit_bones[par]
    eb.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

HEAD_ONLY = {'Hair_short', 'Hair_buzz', 'Hair_ponytail', 'Hair_bun', 'Hair_long', 'Hat', 'Headband', 'Visor',
             'Beanie', 'Bucket', 'SkiMask', 'Sunglasses'}



def _key(ob, name, co):
    k = ob.shape_key_add(name=name, from_mix=False); k.data.foreach_set('co', np.asarray(co).ravel())


def _shell_offsets(builder):
    """Build a temporary shell with scaled offsets and return its vertex positions."""
    tmp = builder(); co = verts_np(tmp.data); bpy.data.objects.remove(tmp); return co


def EXTRA_KEYS():
    # hair flattens under caps / hats / bands (no hair poking through headwear)
    flat = {'Hair_short': lambda: head_shell('tmp', 0.006, 0.001, hairline, 'Hair'),
            'Hair_ponytail': lambda: head_shell('tmp', 0.005, 0.001, hairline, 'Hair'),
            'Hair_bun': lambda: head_shell('tmp', 0.005, 0.001, hairline, 'Hair'),
            'Hair_long': lambda: head_shell('tmp', 0.007, 0.004, lambda u: hairline(u) + (0.75 if math.cos(u) < 0.2 else 0.0) * min(1, (0.2 - math.cos(u)) / 0.5), 'Hair')}
    for ob in (hair_short, hair_pony, hair_bun, hair_long):
        base = verts_np(ob.data); f = _shell_offsets(flat[ob.name]); co = base.copy(); co[:len(f)] = f
        if ob.name == 'Hair_bun':
            co[len(f):] += np.array([0, -0.025, -0.07])   # the bun drops below the cap's back edge
        if not ob.data.shape_keys:
            ob.shape_key_add(name='Basis', from_mix=False)
        _key(ob, 'flat', co)
        if ob.name == 'Hair_ponytail':
            # backwards cap: the tail comes out under the brim instead of through it
            lowc = co.copy(); tail = np.arange(len(f), len(base))
            drop = np.clip((lowc[tail, 2] - (HC[2] - 0.25)) / 0.3, 0, 1)
            lowc[tail, 2] -= 0.065 * drop; lowc[tail, 1] -= 0.012 * drop
            _key(ob, 'low', lowc)
    # chain sits on top of thick tops
    base = verts_np(chain.data); co = base.copy(); fr = np.clip((base[:, 1] + 0.02) / 0.1, 0, 1)
    rad = np.c_[base[:, 0], base[:, 1] - 0.0, np.zeros(len(base))]; rad /= (np.linalg.norm(rad, axis=1, keepdims=True) + 1e-6)
    co += rad * (0.012 + 0.024 * fr)[:, None]; co[:, 2] += 0.01 * fr
    _key(chain, 'over', co)
    # wristbands slide over long sleeves
    base = verts_np(wristbands.data); co = base.copy()
    for sgn in (1, -1):
        a = ELB * V(sgn, 1, 1); b = WRI * V(sgn, 1, 1); sel = np.sign(base[:, 0]) == sgn
        ab = b - a; t = np.clip(((base[sel] - a) @ ab) / (ab @ ab), 0, 1); c = a + t[:, None] * ab
        co[sel] = c + (base[sel] - c) * 1.32
    _key(wristbands, 'over', co)


_WN, _WB = weights_for(P)   # full-body weights (before hidden faces were removed)


def body_weights(Pv):
    """v1.8 mannequin skin weights: its own (Mixamo) weights, by nearest mannequin vertex (the densified face and
    the face parts take the nearest one's), distance-based weights for anything else."""
    nm, W = weights_for(Pv)
    from mathutils import kdtree as _kdt2
    FV = FIT['Vm']; kd = _kdt2.KDTree(len(FV))
    for i, q in enumerate(FV): kd.insert(tuple(q), i)
    kd.balance()
    col = [nm.index(n) for n in FIT['WN']]; hits = 0
    for i, q in enumerate(Pv):
        _, j, d = kd.find(tuple(q))
        if d < 0.02:
            W[i] = 0; W[i, col] = FIT['W'][j]; hits += 1
    # v1.8.1 (1) below the neck the skin bends with the SAME weights as the clothes (each garment vertex copies its
    # nearest reference-body vertex's weights): different weights made the skin push through shirts when posed
    near_ref = np.array([_KD.find(tuple(q))[1] for q in Pv])
    below = np.clip((1.5 - Pv[:, 2]) / 0.04, 0, 1)[:, None]
    W = W * (1 - below) + _WB[near_ref] * below
    # (2) everything past the wrist moves rigidly with the hand: the fist (and the cupped left hand) kept part of its
    # weight on the forearm, so turning the wrist onto the paddle opened the fist around the handle
    for sd, sg in (('R', 1), ('L', -1)):
        el, wr = ELB * V(sg, 1, 1), WRI * V(sg, 1, 1); ax = (wr - el) / np.linalg.norm(wr - el)
        sl = (Pv - wr) @ ax; rad = np.linalg.norm((Pv - wr) - np.outer(sl, ax), axis=1)
        w_h = np.clip((sl + 0.012) / 0.03, 0, 1) * (rad < 0.13) * (np.sign(Pv[:, 0]) == sg)
        hi_ = nm.index('hand.' + sd)
        W = W * (1 - w_h)[:, None]; W[:, hi_] += w_h
    # the jaw goes with the head as one piece: in Arcade style the head bone is scaled 1.6x and the neck 0.7x, so a
    # half-head-weighted jaw folded up under the chin
    hi = nm.index('head'); hw = W[:, hi]
    firm = np.clip((hw - 0.3) / 0.25, 0, 1)
    W = W * (1 - firm)[:, None]; W[:, hi] += firm
    W /= W.sum(1, keepdims=True)
    print('  body weights: %d / %d vertices use the mannequin weights' % (hits, len(Pv)))
    return nm, W


def skin_to_rig(ob):
    Pv = verts_np(ob.data)
    nm, W = body_weights(Pv) if (MIX and ob.name == 'Body') else weights_for(Pv, head_only='head' if ob.name in HEAD_ONLY else None)
    if ob.name != 'Body' and ob.name not in HEAD_ONLY:
        # garments copy the weights of the nearest body vertex, so fabric and skin bend identically
        near = np.array([_KD.find(tuple(q))[1] for q in Pv])
        nm, W = _WN, _WB[near].copy()
        if ob.name in TUBE_TOPS:
            k = np.clip((0.99 - Pv[:, 2]) / 0.05, 0, 1)[:, None] * (np.abs(Pv[:, 0]) < 0.26)[:, None]
            hips = np.zeros(len(nm)); hips[nm.index('hips')] = 1
            W = W * (1 - k) + hips[None, :] * k
    if ob.name == 'Body':  # head, eyes, brows, ears: rigid to the head bone, blend through the neck
        hz = np.clip((Pv[:, 2] - 1.56) / 0.03, 0, 1) * (np.abs(Pv[:, 0]) < 0.1)
        hi = nm.index('head'); W *= (1 - hz)[:, None]; W[:, hi] += hz
    for j, n in enumerate(nm):
        col = W[:, j]
        idx = np.nonzero(col > 1e-4)[0]
        if len(idx) == 0:
            continue
        vg = ob.vertex_groups.new(name=n)
        for i in idx:
            vg.add([int(i)], float(col[i]), 'REPLACE')
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = rig
    ob.parent = rig


from mathutils import kdtree
_KD = kdtree.KDTree(len(P))
for _i, _p in enumerate(P):
    _KD.insert(tuple(_p), _i)
_KD.balance()
DELTA = {k: body_type(P, k) - P for k in ('slim', 'strong', 'curvy')}


def add_shape_keys(ob, src_idx=None, offs=None):
    """Body: analytic body types. Garments: each vertex follows its nearest body vertex."""
    base = verts_np(ob.data)
    ob.shape_key_add(name='Basis', from_mix=False)
    near = None if ob.name == 'Body' else np.array([_KD.find(tuple(q))[1] for q in base])
    for kind in ('slim', 'strong', 'curvy'):
        newp = body_type(base, kind) if near is None else base + DELTA[kind][near]
        key = ob.shape_key_add(name=kind, from_mix=False)
        key.data.foreach_set('co', newp.ravel())


# Skin regions that a long garment fully covers: the game stops drawing them (no poke-through on bends)
_bq = verts_np(body.data); _bn, _bt = qinfo(_bq)
_legs = ((np.char.startswith(_bn, 'thigh') | np.char.startswith(_bn, 'shin')) & (_bq[:, 2] > 0.16) & (_bq[:, 2] < 0.86)).astype(np.float32)
_arms = ((np.char.startswith(_bn, 'upperarm') & (_bt > 0.25)) | (np.char.startswith(_bn, 'forearm') & (_bt < 0.82))).astype(np.float32)
for _nm, _val in (('_HIDE_LEGS', _legs), ('_HIDE_ARMS', _arms)):
    _at = body.data.attributes.new(_nm, 'FLOAT', 'POINT'); _at.data.foreach_set('value', _val)
add_shape_keys(body)
for ob_ in (tee, tank, sho, skort, long_sl, hoodie, sweater, jersey, bball, sweats, joggers, shoe, chain, wristbands, socks_ob,
            polo, dress, sleeve_ob, knees_ob, shoe_run) + tuple(EXTRA_BOTTOMS):
    add_shape_keys(ob_)
EXTRA_KEYS()
GARMENTS = [tee, tank, long_sl, hoodie, sweater, jersey, sho, skort, bball, sweats, joggers, shoe,
            hair_short, hair_buzz, hair_pony, hair_bun, hair_long, hat, headband_obj, visor_band, beanie, bucket, mask_ob,
            glasses, wristbands, chain, socks_ob, polo, dress, sleeve_ob, knees_ob, shoe_run]
apply_fabrics(GARMENTS)
for ob in [body] + GARMENTS:
    skin_to_rig(ob)
if os.environ.get('PB_EXTRA_BOTTOMS'):   # v2.11: only the extra bottoms -> bottoms.glb (nothing else is written)
    apply_fabrics(EXTRA_BOTTOMS)
    for ob in EXTRA_BOTTOMS: skin_to_rig(ob)
    for o in EXTRA_BOTTOMS:
        o.data.shade_smooth() if hasattr(o.data, 'shade_smooth') else None
        print('%-14s %6d tris  %d piece(s)' % (o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), islands(o)))
    export_glb('bottoms.glb', [rig] + EXTRA_BOTTOMS, quality=82, animations=False)
    sys.exit(0)

OUT = [rig, body] + GARMENTS
for o in list(bpy.context.scene.objects):
    if o not in OUT:
        bpy.data.objects.remove(o)
for o in OUT[1:]:
    o.data.shade_smooth() if hasattr(o.data, 'shade_smooth') else None
    print('%-14s %6d tris  %d piece(s)' % (o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), islands(o)))

print('TIME %.1fs before: port_glb(athlete.glb' % (time.time() - _T0))
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fix_top_weights.py')).read())   # tops don't follow the thighs
import pb_anims
CONTACT = pb_anims.build_all(rig)
print('clips:', sorted(a.name for a in bpy.data.actions), 'contact:', CONTACT)
export_glb('athlete.glb', OUT, quality=82, animations=True)
# v2.2: this build already contains the v2.2.1 bucket hat, cap and chin (bucket_hat.py / chin_fix.py): record that the
# way tools/patch_athlete_glb.py does, so running the patch tool on a fresh build can't apply them a second time
def _mark_patched(path, marks=('bucket_v221', 'cap_v221', 'chin_v221')):
    import json, struct
    b = bytearray(open(path, 'rb').read()); n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(bytes(b[20:20 + n])); ex = j['asset'].setdefault('extras', {})
    ex['patched'] = sorted(set(ex.get('patched', [])) | set(marks))
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
    out = b[:12] + struct.pack('<I', len(js)) + b'JSON' + js + b[20 + n:]
    out[8:12] = struct.pack('<I', len(out)); open(path, 'wb').write(out)
_mark_patched(os.path.join(MODELS, 'athlete.glb'))
save_blend('athlete.blend')

# ======================================================================= previews
if '--no-preview' not in sys.argv:
    looks = [('athletic', {'Hair_short', 'Hoodie', 'Sweatpants', 'Beanie', 'Chain'}),
             ('slim', {'Hair_buzz', 'Jersey', 'Shorts_bball', 'Bucket', 'Sunglasses'}),
             ('strong', {'Sweater', 'Joggers', 'SkiMask', 'Wristbands'}),
             ('curvy', {'Hair_ponytail', 'Shirt_long', 'Skort', 'Visor'})]
    for o in OUT[1:]:
        o.hide_render = True
    copies = []
    for k, (kind, show) in enumerate(looks):
        r2 = rig.copy(); link(r2); r2.location = ((k - 1.5) * 0.75, 0, 0)
        for o in OUT[1:]:
            if o.name in show or o.name in ('Body', 'Shoes'):
                c = o.copy(); c.data = o.data; link(c); c.hide_render = False; c.parent = r2
                c.modifiers['Armature'].object = r2
                if c.data.shape_keys:
                    c.active_shape_key_index = 0
                    c.show_only_shape_key = False
                    for kb in c.data.shape_keys.key_blocks[1:]:
                        kb.value = 0
                    if kind != 'athletic' and c.data.shape_keys.key_blocks.get(kind):
                        c.data.shape_keys.key_blocks[kind].value = 1
                copies.append(c)
        # shape keys are per-mesh data: render each look separately instead
    rig.hide_render = True
    for k, (kind, show) in enumerate(looks):
        for c in copies:
            c.hide_render = True
        for c in copies:
            if c.parent.location.x == (k - 1.5) * 0.75:
                c.hide_render = False
                if c.data.shape_keys:
                    for kb in c.data.shape_keys.key_blocks[1:]:
                        kb.value = 1.0 if kb.name == kind else 0.0
        preview('athlete_%s.png' % kind, target=((k - 1.5) * 0.75, 0, 0.95), dist=3.0, yaw=20, pitch=6, lens=50, res=(600, 900))
    for c in copies:
        if c.name.startswith('Visor'): c.hide_render = True
    preview('athlete_face.png', target=(1.125, 0.05, 1.64), dist=0.55, yaw=25, pitch=2, lens=60, res=(600, 600))
