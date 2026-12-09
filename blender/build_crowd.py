"""Stadium crowd fans + the tutorial ball machine (they used to be built in code: capsules / boxes).

Run:  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python blender/build_crowd.py [-- --preview]
Writes assets/models/crowd.glb and assets/models/ballmachine.glb (--preview: renders to blender/previews/).

crowd.glb - `CrowdFan_<short|long|cap|bun>`: one low-poly seated fan per hair style (~600 triangles), and
  `CrowdFan_<style>Lo` (~220 triangles) for the far rows / Low quality. Stadium ~3600 fans, Wimbledon ~6200, drawn as
  one InstancedMesh per style and detail level. Origin = the seat point the maps store (`userData.crowd`), the fan
  faces Blender -Y (three +Z, the instance is turned toward the court). No textures: the vertex colour's R channel is
  the PART (R = (part + 0.5) / 8), the game colours each part per fan:
    0 shirt   1 skin   2 hair   3 trousers   4 shoes   5 cap (accent)   6 shins (trousers or bare legs)
  Shape key `cheer` = standing up in front of the seat, arms up in a V (the game drives it on the GPU per fan when the
  crowd gets excited; it bounces between ~0.8 and 1). Feet rest on the step below (seated) / on the fan's own step
  (standing): the map stands are rows 0.85 deep x 0.42 high (build_maps.py / build_wimbledon.py).
ballmachine.glb - `BallMachine`: case on two wheels, wire hopper full of balls, launcher head + chute, control panel,
  handle. Origin on the ground, launch toward Blender -Y (three +Z); the game's feed starts 0.25 m in front at 0.95 m
  height, inside the chute (src/ui/tutorial.js). Material `MachineBall` is recoloured to the player's ball colour.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from pb_lib import reset, material, export_glb, MODELS, PREVIEWS

PREVIEW = '--preview' in sys.argv


# ================================================================ crowd fan
class Fan:
    """Vertices for two poses (seated, cheer) with one topology, + a part id per vertex."""
    def __init__(self):
        self.v0, self.v1, self.part, self.faces = [], [], [], []

    def add(self, p0, p1, faces, part):
        base = len(self.v0)
        self.v0 += [tuple(map(float, p)) for p in p0]; self.v1 += [tuple(map(float, p)) for p in p1]
        self.part += [part] * len(p0)
        self.faces += [tuple(base + i for i in f) for f in faces]


def frame(origin, yaw=0.0, pitch=0.0):
    """Rigid frame: rotation about X (pitch, + leans back) then Z, then translation."""
    return Matrix.Translation(Vector(origin)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(pitch, 4, 'X')


def xf(m, pts):
    return [tuple(m @ Vector(p)) for p in pts]


def sphere(nu, nv, c, r, cut=None):
    """UV ellipsoid (poles on Z) at local centre c, radii r. cut(phi) -> max polar angle (open shell for hair)."""
    pts, faces = [], []
    if cut is None:
        pts.append((c[0], c[1], c[2] + r[2]))
        for i in range(1, nv):
            th = math.pi * i / nv
            for j in range(nu):
                ph = 2 * math.pi * j / nu
                pts.append((c[0] + r[0] * math.sin(th) * math.cos(ph), c[1] + r[1] * math.sin(th) * math.sin(ph), c[2] + r[2] * math.cos(th)))
        pts.append((c[0], c[1], c[2] - r[2]))
        last = len(pts) - 1
        for j in range(nu):
            faces.append((0, 1 + j, 1 + (j + 1) % nu))
            faces.append((last, 1 + (nv - 2) * nu + (j + 1) % nu, 1 + (nv - 2) * nu + j))
        for i in range(nv - 2):
            for j in range(nu):
                a, b = 1 + i * nu + j, 1 + i * nu + (j + 1) % nu
                faces.append((a, a + nu, b + nu, b))
        return pts, faces
    pts.append((c[0], c[1], c[2] + r[2]))
    for i in range(1, nv + 1):
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            th = cut(ph) * i / nv
            pts.append((c[0] + r[0] * math.sin(th) * math.cos(ph), c[1] + r[1] * math.sin(th) * math.sin(ph), c[2] + r[2] * math.cos(th)))
    for j in range(nu):
        faces.append((0, 1 + j, 1 + (j + 1) % nu))
    for i in range(nv - 1):
        for j in range(nu):
            a, b = 1 + i * nu + j, 1 + i * nu + (j + 1) % nu
            faces.append((a, a + nu, b + nu, b))
    return pts, faces


def limb(a, b, ra, rb, n=6):
    """Tube a -> b with a pointed cap at each end (same topology whatever the joints)."""
    a, b = Vector(a), Vector(b)
    ax = (b - a).normalized()
    ref = Vector((1, 0, 0)) if abs(ax.x) < 0.8 else Vector((0, 0, 1))
    u = (ref - ax * ref.dot(ax)).normalized(); w = ax.cross(u)
    pts = [tuple(a - ax * ra * 0.7)]
    for c, r in ((a, ra), (b, rb)):
        for j in range(n):
            t = 2 * math.pi * j / n
            pts.append(tuple(c + (u * math.cos(t) + w * math.sin(t)) * r))
    pts.append(tuple(b + ax * rb * 0.7))
    faces = []
    for j in range(n):
        k = (j + 1) % n
        faces.append((0, 1 + k, 1 + j))
        faces.append((1 + j, 1 + k, 1 + n + k, 1 + n + j))
        faces.append((1 + 2 * n, 1 + n + j, 1 + n + k))
    return pts, faces


def loft(sections, n=8, cap_bottom=None, cap_top=None):
    """Elliptical sections [(z, rx, ry, y_off)] stacked along local Z."""
    pts, faces = [], []
    if cap_bottom is not None: pts.append(cap_bottom)
    s0 = len(pts)
    for z, rx, ry, yo in sections:
        for j in range(n):
            t = 2 * math.pi * j / n
            pts.append((rx * math.cos(t), yo + ry * math.sin(t), z))
    for i in range(len(sections) - 1):
        for j in range(n):
            a, b = s0 + i * n + j, s0 + i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    if cap_bottom is not None:
        for j in range(n): faces.append((0, s0 + (j + 1) % n, s0 + j))
    if cap_top is not None:
        top = len(pts); pts.append(cap_top); l = s0 + (len(sections) - 1) * n
        for j in range(n): faces.append((top, l + j, l + (j + 1) % n))
    return pts, faces


SHIRT, SKIN, HAIR, PANTS, SHOES, CAP, SHIN = range(7)

# joints per pose: seated on the seat point / standing in front of it, arms up in a V
POSE = [
    dict(torso=frame((0, 0.02, 0), pitch=math.radians(6)), head=frame((0, 0.05, 0.62), pitch=math.radians(2)),
         hip=(0.09, -0.02, 0.07), knee=(0.10, -0.42, 0.10), ankle=(0.10, -0.45, -0.38), foot=(0.10, -0.50, -0.425),
         sho=(0.195, 0.06, 0.54), elb=(0.23, 0.0, 0.30), wri=(0.17, -0.28, 0.20), hand=(0.155, -0.335, 0.19)),
    dict(torso=frame((0, -0.20, 0.70), pitch=math.radians(-3)), head=frame((0, -0.23, 1.32), pitch=math.radians(10)),
         hip=(0.09, -0.21, 0.77), knee=(0.10, -0.24, 0.38), ankle=(0.10, -0.25, -0.01), foot=(0.10, -0.29, -0.035),
         sho=(0.195, -0.22, 1.24), elb=(0.32, -0.27, 1.47), wri=(0.40, -0.30, 1.71), hand=(0.42, -0.31, 1.77)),
]


def mirror(p, s):
    return (p[0] * s, p[1], p[2])


LOD = dict(full=dict(n=8, head=(8, 6), nose=True, hair=(8, 4), limb=6, foot=(6, 3), hand=(5, 3), bun=(7, 4), brim=(8, 3)),
           lo=dict(n=6, head=(6, 4), nose=False, hair=(6, 3), limb=4, foot=(4, 2), hand=(4, 2), bun=(5, 3), brim=(6, 2)))


def build_fan(style, lod='full'):
    L = LOD[lod]
    F = Fan()
    P0, P1 = POSE

    def rigid(name, pts, faces, part):
        F.add(xf(P0[name], pts), xf(P1[name], pts), faces, part)

    # torso: trousers (hips) then shirt, a duplicated ring at the belt so each part keeps its own colour
    rigid('torso', *loft([(-0.03, 0.13, 0.10, 0), (0.04, 0.17, 0.13, 0), (0.14, 0.165, 0.12, 0)], n=L['n'], cap_bottom=(0, 0, -0.06)), PANTS)
    rigid('torso', *loft([(0.14, 0.165, 0.12, 0), (0.25, 0.15, 0.105, 0), (0.38, 0.17, 0.11, -0.005), (0.50, 0.19, 0.11, 0),
                          (0.58, 0.18, 0.10, 0.01), (0.635, 0.10, 0.07, 0.01)], n=L['n'], cap_top=(0, 0.01, 0.65)), SHIRT)
    # head group (frame at the neck base)
    rigid('head', *limb((0, 0, -0.04), (0, 0, 0.12), 0.05, 0.047, L['limb']), SKIN)
    rigid('head', *sphere(*L['head'], (0, -0.01, 0.18), (0.092, 0.104, 0.118)), SKIN)
    if L['nose']: rigid('head', *sphere(5, 3, (0, -0.112, 0.165), (0.016, 0.022, 0.024)), SKIN)

    def hair(front, side, back, grow=1.0, flare=0.0):
        def cut(ph):   # ph: 0 = +X, -pi/2 = front (-Y)
            fy = -math.sin(ph)          # 1 at the front, -1 at the back
            return (front if fy > 0 else back) * abs(fy) + side * (1 - abs(fy))
        pts, faces = sphere(*L['hair'], (0, 0.0, 0.19), (0.1 * grow, 0.112 * grow, 0.126 * grow), cut)
        if flare:   # long hair: the lower rows hang out over the neck / shoulders
            pts = [(x * (1 + flare * max(0, 0.16 - z) * 6), y + flare * max(0, 0.16 - z) * 0.4, z) for x, y, z in pts]
        return pts, faces

    if style == 'short':
        rigid('head', *hair(0.40 * math.pi, 0.52 * math.pi, 0.66 * math.pi), HAIR)
    elif style == 'long':
        rigid('head', *hair(0.38 * math.pi, 0.80 * math.pi, 0.92 * math.pi, 1.03, 0.9), HAIR)
    elif style == 'bun':
        rigid('head', *hair(0.36 * math.pi, 0.55 * math.pi, 0.70 * math.pi), HAIR)
        rigid('head', *sphere(*L['bun'], (0, 0.10, 0.27), (0.048, 0.045, 0.045)), HAIR)
    elif style == 'cap':
        rigid('head', *hair(0.30 * math.pi, 0.55 * math.pi, 0.62 * math.pi), HAIR)
        rigid('head', *hair(0.30 * math.pi, 0.33 * math.pi, 0.36 * math.pi, 1.06), CAP)
        rigid('head', *sphere(*L['brim'], (0, -0.125, 0.215), (0.085, 0.085, 0.01)), CAP)              # brim
    # limbs (both sides)
    for s in (1, -1):
        m = lambda P, k: mirror(P[k], s)
        F.add(*[limb(m(P, 'hip'), m(P, 'knee'), 0.078, 0.058, L['limb'])[0] for P in POSE], limb(m(P0, 'hip'), m(P0, 'knee'), 0.078, 0.058, L['limb'])[1], PANTS)
        F.add(*[limb(m(P, 'knee'), m(P, 'ankle'), 0.056, 0.042, L['limb'])[0] for P in POSE], limb(m(P0, 'knee'), m(P0, 'ankle'), 0.056, 0.042, L['limb'])[1], SHIN)
        F.add(*[limb(m(P, 'sho'), m(P, 'elb'), 0.058, 0.047, L['limb'])[0] for P in POSE], limb(m(P0, 'sho'), m(P0, 'elb'), 0.058, 0.047, L['limb'])[1], SHIRT)
        F.add(*[limb(m(P, 'elb'), m(P, 'wri'), 0.042, 0.033, L['limb'])[0] for P in POSE], limb(m(P0, 'elb'), m(P0, 'wri'), 0.042, 0.033, L['limb'])[1], SKIN)
        # feet: an ellipsoid along the foot; hands: along the forearm
        fp, ff = sphere(*L['foot'], (0, 0, 0), (0.046, 0.088, 0.034))
        F.add(xf(Matrix.Translation(m(P0, 'foot')), fp), xf(Matrix.Translation(m(P1, 'foot')), fp), ff, SHOES)
        hp, hf = sphere(*L['hand'], (0, 0, 0), (0.024, 0.036, 0.052))
        hand = []
        for P in POSE:
            d = (Vector(m(P, 'hand')) - Vector(m(P, 'wri'))).normalized()
            rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
            hand.append(xf(Matrix.Translation(m(P, 'hand')) @ rot, hp))
        F.add(hand[0], hand[1], hf, SKIN)
    return F


def fan_object(style, mat, lod='full'):
    F = build_fan(style, lod)
    name = 'CrowdFan_' + style + ('' if lod == 'full' else 'Lo')
    me = bpy.data.meshes.new(name)
    me.from_pydata(F.v0, [], F.faces); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat); me.shade_smooth()
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', np.array([((p + 0.5) / 8, 0, 0, 1) for p in F.part], np.float32).ravel())
    me.color_attributes.active_color = col
    ob.shape_key_add(name='Basis')
    k = ob.shape_key_add(name='cheer')
    k.data.foreach_set('co', np.array(F.v1, np.float32).ravel())
    k.value = 0.0        # seated by default (a new key came out at 1.0)
    return ob, len(me.polygons), sum(len(p.vertices) - 2 for p in me.polygons)


# ================================================================ ball machine
class Builder:
    def __init__(self, name):
        self.bm = bmesh.new(); self.name = name; self.mats = []

    def mi(self, mat):
        if mat not in self.mats: self.mats.append(mat)
        return self.mats.index(mat)

    def take(self, verts, mat, smooth):
        faces = {f for v in verts for f in v.link_faces}
        for f in faces: f.material_index = self.mi(mat); f.smooth = smooth

    def box(self, c, size, mat, bevel=0.0, smooth=False, seg=3):
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*size, 1)))
        vs = r['verts']
        if bevel:
            edges = list({e for v in vs for e in v.link_edges})
            out = bmesh.ops.bevel(self.bm, geom=vs + edges, offset=bevel, segments=seg, affect='EDGES', profile=0.5)
            vs = list({v for f in out['faces'] for v in f.verts} | set(v for v in vs if v.is_valid))
        self.take([v for v in vs if v.is_valid], mat, smooth)

    def cyl(self, a, b, r1, r2, mat, seg=16, caps=True, smooth=True):
        a, b = Vector(a), Vector(b); d = b - a
        rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        r = bmesh.ops.create_cone(self.bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=d.length,
                                  matrix=Matrix.Translation((a + b) / 2) @ rot)
        self.take(r['verts'], mat, smooth)

    def ball(self, c, r, mat, u=12, v=8):
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=v, radius=r, matrix=Matrix.Translation(c))
        self.take(res['verts'], mat, True)

    def torus(self, c, R, r, mat, axis='Z', n=40, m=6):
        rot = {'Z': Matrix(), 'X': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'Y': Matrix.Rotation(math.pi / 2, 4, 'X')}[axis]
        M = Matrix.Translation(c) @ rot
        vs = []
        for i in range(n):
            a = 2 * math.pi * i / n
            for j in range(m):
                b = 2 * math.pi * j / m
                p = Vector(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
                vs.append(self.bm.verts.new(M @ p))
        for i in range(n):
            for j in range(m):
                q = [vs[i * m + j], vs[((i + 1) % n) * m + j], vs[((i + 1) % n) * m + (j + 1) % m], vs[i * m + (j + 1) % m]]
                self.bm.faces.new(q)
        self.take(vs, mat, True)

    def finish(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        try: me.set_sharp_from_angle(angle=math.radians(40))
        except AttributeError: pass
        return ob


def build_machine():
    M = dict(body=material('MachineBody', (0.024, 0.032, 0.05), rough=0.5, metal=0.1),
             accent=material('MachineAccent', (0.9, 0.55, 0.05), rough=0.4),
             rubber=material('MachineRubber', (0.012, 0.012, 0.012), rough=0.9),
             metal=material('MachineMetal', (0.55, 0.57, 0.6), rough=0.3, metal=0.9),
             panel=material('MachinePanel', (0.01, 0.012, 0.018), rough=0.6),
             inner=material('MachineInner', (0.002, 0.002, 0.002), rough=1.0),
             red=material('MachineRed', (0.6, 0.03, 0.02), rough=0.4),
             ball=material('MachineBall', (0.9, 0.67, 0.1), rough=0.6))
    led = material('MachineLED', (0.1, 1.0, 0.2), rough=0.3)
    b = next(n for n in led.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Emission Color'].default_value = (0.1, 1.0, 0.2, 1); b.inputs['Emission Strength'].default_value = 3.0
    M['led'] = led
    B = Builder('BallMachine')
    # case on rubber feet (front) and wheels (back)
    B.box((0, -0.01, 0.42), (0.48, 0.44, 0.60), M['body'], bevel=0.045, smooth=True)
    B.box((0, -0.01, 0.665), (0.49, 0.45, 0.05), M['accent'], bevel=0.02, smooth=True)            # accent band
    for s in (1, -1):
        B.box((0.17 * s, -0.16, 0.07), (0.07, 0.07, 0.12), M['rubber'], bevel=0.015)
        for k in range(5):                                                                         # side vents
            B.box((0.242 * s, -0.01, 0.26 + k * 0.045), (0.01, 0.26, 0.018), M['panel'], bevel=0.004)
        B.cyl((0.245 * s, 0.13, 0.085), (0.295 * s, 0.13, 0.085), 0.085, 0.085, M['rubber'], seg=24)  # wheel
        B.cyl((0.296 * s, 0.13, 0.085), (0.302 * s, 0.13, 0.085), 0.045, 0.04, M['metal'], seg=16)    # hub
        # handle: tubes up the back, leaning back
        B.cyl((0.205 * s, 0.205, 0.55), (0.205 * s, 0.30, 1.10), 0.012, 0.012, M['metal'], seg=10)
    B.cyl((-0.25, 0.30, 1.10), (0.25, 0.30, 1.10), 0.02, 0.02, M['rubber'], seg=12)                  # grip
    B.cyl((-0.25, 0.13, 0.085), (0.25, 0.13, 0.085), 0.012, 0.012, M['metal'], seg=8)                # axle
    # control panel on the back
    B.box((0, 0.213, 0.53), (0.30, 0.012, 0.15), M['panel'], bevel=0.008)
    for k in range(3):
        B.cyl((-0.09 + k * 0.07, 0.218, 0.55), (-0.09 + k * 0.07, 0.235, 0.55), 0.018, 0.016, M['metal'], seg=12)
    B.box((0.1, 0.222, 0.55), (0.03, 0.012, 0.045), M['red'], bevel=0.004)
    B.ball((0.1, 0.22, 0.49), 0.008, M['led'], u=8, v=6)
    # launcher head in front of the hopper, chute pointing -Y at the feed height (0.95 m)
    B.box((0, -0.22, 0.88), (0.24, 0.18, 0.32), M['accent'], bevel=0.035, smooth=True)
    for s in (1, -1):
        B.cyl((0.065 * s, -0.22, 1.04), (0.065 * s, -0.22, 1.07), 0.055, 0.05, M['body'], seg=20)       # wheel motors
    B.cyl((0, -0.29, 0.95), (0, -0.37, 0.955), 0.062, 0.062, M['body'], seg=20, caps=False)
    B.torus((0, -0.37, 0.955), 0.062, 0.008, M['metal'], axis='Y', n=24, m=6)
    B.cyl((0, -0.312, 0.95), (0, -0.316, 0.95), 0.058, 0.058, M['inner'], seg=20)                       # dark inside the chute
    # wire hopper on top: bottom plate, ribs, rings
    hz0, hz1, hr0, hr1, hy = 0.73, 1.04, 0.14, 0.21, 0.07
    B.cyl((0, hy, 0.715), (0, hy, 0.735), hr0 + 0.01, hr0 + 0.01, M['body'], seg=24)
    n = 16
    for i in range(n):
        a = 2 * math.pi * i / n
        B.cyl((hr0 * math.cos(a), hy + hr0 * math.sin(a), hz0), (hr1 * math.cos(a), hy + hr1 * math.sin(a), hz1), 0.005, 0.005, M['metal'], seg=5, caps=False)
    for t, rr in ((0.0, 0.006), (0.5, 0.005), (1.0, 0.009)):
        B.torus((0, hy, hz0 + (hz1 - hz0) * t), hr0 + (hr1 - hr0) * t, rr, M['metal'], n=40, m=5)
    # balls piled in the hopper (rings per layer, seeded jitter)
    R = 0.048 * 0.93
    rng = np.random.default_rng(11)
    layer, z = 0, hz0 + R + 0.012
    while z < hz1 + 0.01 and layer < 5:
        rad = hr0 + (hr1 - hr0) * (z - hz0) / (hz1 - hz0) - R - 0.012
        rings = [0.0] + [r for r in np.arange(2 * R * 0.95, rad + 1e-6, 2 * R * 0.95)][::-1] if rad > R else [0.0]
        for rr in sorted(set(rings)):
            k = max(1, int(2 * math.pi * rr / (2 * R * 1.02))) if rr > 0 else 1
            off = rng.uniform(0, 2 * math.pi)
            for i in range(k):
                if layer == 4 and rng.uniform() < 0.45: continue     # the top layer is only partly full
                a = off + 2 * math.pi * i / k
                B.ball((rr * math.cos(a) + rng.normal(0, 0.004), hy + rr * math.sin(a) + rng.normal(0, 0.004), z + rng.normal(0, 0.004)), R, M['ball'])
        layer += 1; z += R * 1.62
    return B.finish()


# ================================================================ main
def main():
    reset()
    fan_mat = material('CrowdFan', (0.8, 0.8, 0.8), rough=0.9)
    fans = []
    for lod in ('full', 'lo'):
        for style in ('short', 'long', 'cap', 'bun'):
            ob, nf, nt = fan_object(style, fan_mat, lod)
            fans.append(ob); print('crowd fan %-4s %-6s %d faces, %d triangles' % (lod, style, nf, nt))
    export_glb('crowd.glb', fans, export_vertex_color='ACTIVE', export_attributes=False, export_morph_normal=True)
    mach = build_machine()
    print('ball machine', len(mach.data.polygons), 'faces')
    export_glb('ballmachine.glb', [mach], export_attributes=False)
    if PREVIEW: previews(fans[:4], mach, fans[4:])


def previews(fans, mach, lo=()):
    import pb_lib
    sc = bpy.context.scene
    # a little stand: 3 rows, every style seated / cheering
    step = bpy.data.materials.new('PrevStep'); step.diffuse_color = (0.4, 0.4, 0.42, 1)
    for r in range(3):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(1.0, 0.85 * r + 0.425, 0.5 + 0.42 * r - 0.21 - 0.42 * 0.0))
        o = bpy.context.object; o.scale = (6, 0.85, 0.42 + 0.0); o.location.z = (0.5 + r * 0.42) / 2; o.scale.z = 0.5 + r * 0.42
    cols = [(0.8, 0.1, 0.1), (0.1, 0.3, 0.8), (0.95, 0.75, 0.1), (0.1, 0.6, 0.3)]
    for r in range(3):
        for k, f in enumerate(fans):
            for c in range(2):
                o = f.copy(); o.data = f.data.copy(); sc.collection.objects.link(o)
                o.location = (-1.2 + k * 1.1 + c * 0.55, 0.85 * r + 0.3, 0.5 + 0.42 * r + 0.07)
                o.data.shape_keys.key_blocks['cheer'].value = 1.0 if (r == 1 and c == 1) else 0.0
                m = bpy.data.materials.new('pv%d%d%d' % (r, k, c))
                cv = m.node_tree.nodes.new('ShaderNodeVertexColor'); cv.layer_name = 'Color'
                ramp = m.node_tree.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.interpolation = 'CONSTANT'
                el = ramp.color_ramp.elements
                pal = [cols[(k + c + r) % 4], (0.62, 0.42, 0.3), (0.08, 0.05, 0.03), (0.08, 0.1, 0.18), (0.9, 0.9, 0.9), (0.9, 0.9, 0.9), (0.08, 0.1, 0.18)]
                el[0].position = 0.0; el[0].color = (*pal[0], 1); el[1].position = 1 / 8; el[1].color = (*pal[1], 1)
                for p in range(2, 7):
                    e = el.new(p / 8); e.color = (*pal[p], 1)
                bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
                sep = m.node_tree.nodes.new('ShaderNodeSeparateColor')
                m.node_tree.links.new(cv.outputs['Color'], sep.inputs['Color'])
                m.node_tree.links.new(sep.outputs['Red'], ramp.inputs['Fac'])
                m.node_tree.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
                o.data.materials.clear(); o.data.materials.append(m)
    for f in list(fans) + list(lo): f.hide_render = True
    mach.location = (6, -1, 0)
    pb_lib.preview('crowd_stand.png', target=(0.4, 0.8, 1.0), dist=6.5, yaw=200, pitch=18, lens=40, res=(1400, 900))
    mach.location = (0, 0, 0)
    for o in list(sc.collection.objects):
        if o is not mach and o.type == 'MESH': o.hide_render = True
    pb_lib.preview('ballmachine_front.png', target=(0, 0, 0.6), dist=2.4, yaw=200, pitch=15, lens=50, res=(900, 900))
    pb_lib.preview('ballmachine_back.png', target=(0, 0, 0.6), dist=2.4, yaw=35, pitch=20, lens=50, res=(900, 900))


main()
