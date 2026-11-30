"""Paddles (3 shapes) and the perforated ball.

Run:  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/build_equipment.py
Writes assets/models/paddles.glb, assets/models/ball.glb, blender/equipment.blend

Paddle dimensions MUST match PADDLE_SHAPES in src/core/swing.js (x PADDLE_SCALE 1.25):
the paddle face is the hitbox. Each paddle's origin is the face centre; three.js local
frame: +X across the face, +Y toward the tip, +Z the face normal (Blender: X, Z, -Y).
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from pb_lib import *

SCALE = 1.25
SHAPES = {  # name: (width, height, handle, superellipse n)  -- regulation-ish, before SCALE
    'round': (0.190, 0.272, 0.135, 3.0),
    'elongated': (0.172, 0.318, 0.140, 4.5),
    'wide': (0.208, 0.256, 0.125, 3.6),
}
HT = 0.008 * SCALE          # face half thickness
GUARD = 0.009               # edge guard width (inside the outline)
BALL_R = 0.048

reset()


def outline(a, b, n, seg=96):
    pts = []
    for i in range(seg):
        th = i / seg * 2 * math.pi
        c, s = math.cos(th), math.sin(th)
        pts.append((a * math.copysign(abs(c) ** (2 / n), c), b * math.copysign(abs(s) ** (2 / n), s)))
    return pts


# ------------------------------------------------------------ textures
def hex_height(size, cells):
    """Honeycomb height field: 1 on cell walls, 0 in cells."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size * cells
    x2 = x / math.sqrt(3)
    # axial hex distance via cube coordinates
    q = x2 * 2 / 3 * math.sqrt(3) / math.sqrt(3)
    q = (math.sqrt(3) / 3 * x - y / 3)
    r = 2 / 3 * y
    xs, zs = q, r; ys = -xs - zs
    rx, ry, rz = np.round(xs), np.round(ys), np.round(zs)
    dx, dy, dz = np.abs(rx - xs), np.abs(ry - ys), np.abs(rz - zs)
    fx = np.where((dx > dy) & (dx > dz), -ry - rz, rx)
    fz = np.where(~((dx > dy) & (dx > dz)) & ~(dy > dz), -rx - ry, rz)
    fy = -fx - fz
    d = np.maximum(np.maximum(np.abs(xs - fx), np.abs(ys - fy)), np.abs(zs - fz))
    return np.clip((d - 0.38) / 0.12, 0, 1)


S = 1024
grit = fbm(S, S, 6, 32, seed=3)
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
# v1.1 raw carbon twill weave (2/2 twill: diagonal steps of fibre bundles, each bundle a soft ridge)
NW = 96
ix, iy = np.floor(xx * NW).astype(int), np.floor(yy * NW).astype(int)
fx, fy = (xx * NW) % 1.0, (yy * NW) % 1.0
warp = ((ix + iy) % 4) < 2
twill = np.where(warp, np.sin(np.pi * fy), np.sin(np.pi * fx)) ** 0.7
face_h = twill * 0.75 + grit * 0.25
face_nrm = make_image('paddle_face_n', height_to_normal(face_h, 2.2), non_color=True)
# graphic: a broad diagonal sweep in a deeper shade + a darker throat zone, fine weave shimmer
sweep_c = (xx - 0.5) * 0.8 + (yy - 0.42)
sweep = np.clip(1 - np.abs(sweep_c - 0.08) / 0.16, 0, 1) ** 0.6
throat = np.clip((0.16 - yy) / 0.12, 0, 1)
lum = 1.0 - sweep * 0.3 - throat * 0.25 + (twill - 0.5) * 0.05 + (grit - 0.5) * 0.03
face_base = make_image('paddle_face_c', np.stack([np.clip(lum, 0, 1)] * 3, -1))
face_rough = rough_image('paddle_face_r', 0.38 + twill * 0.12 + sweep * 0.08)

G = 512
gy, gx = np.mgrid[0:G, 0:G].astype(np.float32) / G
wrap = ((gx * 6 + gy * 6) % 1.0)                       # diagonal overlapping tape bands
grip_h = np.minimum(wrap * 1.3, 1.0) + (np.hypot(((gx * 40) % 1) - 0.5, ((gy * 40) % 1) - 0.5) < 0.18) * -0.4
grip_nrm = make_image('grip_n', height_to_normal(grip_h, 4.0), non_color=True)
grip_base = make_image('grip_c', np.stack([0.92 - (wrap > 0.92) * 0.25] * 3, -1))

M_FACE = material('PaddleFace', base_tex=face_base, normal_tex=face_nrm, rough_tex=face_rough, normal_strength=0.8)
M_GUARD = material('PaddleGuard', color=(0.03, 0.03, 0.035), rough=0.35)
M_GRIP = material('PaddleGrip', base_tex=grip_base, normal_tex=grip_nrm, rough=0.85)
M_CAP = material('PaddleCap', color=(0.06, 0.06, 0.07), rough=0.3, metal=0.2)
M_ACC = material('PaddleAccent', color=(1, 1, 1), rough=0.35)   # decals: tinted at runtime to contrast with the face


# ------------------------------------------------------------ paddle geometry
def build_paddle(name, w, h, handle, n):
    a, b, hl = w / 2 * SCALE, h / 2 * SCALE, handle * SCALE
    parts = []
    # Face core (inside the guard): front at -Y (three +Z), back at +Y
    pts = outline(a - GUARD, b - GUARD, n)
    bm = bmesh.new(); uv = []
    front = [bm.verts.new((x, -HT, z)) for x, z in pts]
    back = [bm.verts.new((x, HT, z)) for x, z in pts]
    ff = bm.faces.new(front[::-1]); bf = bm.faces.new(back)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new([front[i], front[j], back[j], back[i]])
    bmesh.ops.triangulate(bm, faces=[ff, bf])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + '_face'); bm.to_mesh(me); bm.free()
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = ((v.x / (2 * a)) + 0.5, (v.z / (2 * b)) + 0.5)
    me.materials.append(M_FACE)
    face = bpy.data.objects.new(name + '_face', me); link(face); parts.append(face)

    # Edge guard: rounded tube swept along the outline
    po = outline(a - GUARD / 2, b - GUARD / 2, n, 128)
    prof = [(math.cos(t) * GUARD / 2, math.sin(t) * (HT + 0.0015)) for t in np.linspace(0, 2 * math.pi, 10, endpoint=False)]
    verts, faces = [], []
    for i, (x, z) in enumerate(po):
        x2, z2 = po[(i + 1) % len(po)]; x0, z0 = po[i - 1]
        tx, tz = x2 - x0, z2 - z0; l = math.hypot(tx, tz); nx, nz = tz / l, -tx / l  # outward normal
        for (pr, py) in prof:
            verts.append((x + nx * pr, py, z + nz * pr))
    P = len(prof)
    for i in range(len(po)):
        for k in range(P):
            i2, k2 = (i + 1) % len(po), (k + 1) % P
            faces.append((i * P + k, i2 * P + k, i2 * P + k2, i * P + k2))
    guard = mesh_object(name + '_guard', verts, faces, mat=M_GUARD); parts.append(guard)

    # Throat: a smooth V-shaped loft from the bottom of the face into the handle
    tv, tf, TS_, TR = [], [], 20, 7
    R = 0.0185
    for k in range(TR + 1):
        f = k / TR; zz = -b + 0.022 - f * 0.05
        hw = 0.034 * (1 - f) ** 1.4 + R * 1.02 * (1 - (1 - f) ** 1.4)       # wide at the face, handle-round at the end
        hd = HT * 1.1 * (1 - f) + R * 0.84 * f
        for i in range(TS_):
            t = i / TS_ * 2 * math.pi
            tv.append((math.cos(t) * hw, math.sin(t) * hd, zz))
    for k in range(TR):
        for i in range(TS_):
            a0 = k * TS_ + i; a1 = k * TS_ + (i + 1) % TS_
            tf.append((a0, a1, a1 + TS_, a0 + TS_))
    th = mesh_object(name + '_throat', tv, tf, mat=M_GUARD); th.data.shade_smooth(); parts.append(th)

    # Decals on both faces (accent colour): an inner pinstripe following the outline + a sweeping stripe
    dv, df = [], []
    def band_poly(pts, w, side):
        y = side * (HT + 0.0005)
        b0 = len(dv)
        for i, (x, z) in enumerate(pts):
            x2, z2 = pts[min(i + 1, len(pts) - 1)]; x0, z0 = pts[max(i - 1, 0)]
            tx, tz = x2 - x0, z2 - z0; l = math.hypot(tx, tz) or 1; nx, nz = -tz / l * w / 2, tx / l * w / 2
            dv.append((x - nx, y, z - nz)); dv.append((x + nx, y, z + nz))
        for i in range(len(pts) - 1):
            q = (b0 + 2 * i, b0 + 2 * i + 1, b0 + 2 * i + 3, b0 + 2 * i + 2)
            df.append(q if side < 0 else q[::-1])
    ring = outline(a - GUARD - 0.011, b - GUARD - 0.011, n, 128); ring = ring + [ring[0]]
    sw = []
    for i in range(41):   # sweep: lower-left -> upper-right, kept inside the face
        t = i / 40; x = (-0.62 + 1.24 * t) * (a - GUARD - 0.02); z = (-0.55 + 1.1 * t ** 1.3 - 0.18 * math.sin(math.pi * t)) * (b - GUARD - 0.03)
        sw.append((x, z))
    for side in (-1, 1):
        band_poly(ring, 0.0032, side); band_poly(sw, 0.009, side)
    decal = mesh_object(name + '_decal', dv, df, mat=M_ACC); parts.append(decal)

    # Handle with grip tape (UV wraps around so the tape texture spirals)
    seg, rings, R = 24, 44, 0.0185
    verts, faces, uvs = [], [], []
    for r in range(rings + 1):
        z = -b - 0.02 - r / rings * (hl - 0.02)
        flare = 1.0 + 0.14 * max(0, (r / rings - 0.84) / 0.16) ** 1.5
        for s in range(seg + 1):
            t = s / seg * 2 * math.pi
            # v1.1 overgrip: the tape spirals up the handle and each wrap overlaps the last (raised ridge)
            hel = (t / (2 * math.pi) + (z - (-b)) / -0.024) % 1.0
            ridge = 0.045 * min(1.0, hel / 0.12) * (1 - hel) ** 0.5
            rr = R * flare * (1 + 0.06 * math.cos(4 * t)) * (1 + ridge)  # slightly octagonal like real handles
            verts.append((math.cos(t) * rr, math.sin(t) * rr * 0.82, z)); uvs.append((s / seg, r / rings * 2.5))
    for r in range(rings):
        for s in range(seg):
            i0 = r * (seg + 1) + s
            faces.append((i0, i0 + 1, i0 + seg + 2, i0 + seg + 1))
    grip = mesh_object(name + '_grip', verts, faces, uvs=uvs, mat=M_GRIP); grip.data.shade_smooth(); parts.append(grip)
    # finishing collar where the overgrip ends (accent colour)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=R * 1.1, depth=0.008)
    col = bpy.context.object; col.name = name + '_collar'; col.location = (0, 0, -b - 0.021)
    col.scale = (1, 0.84, 1); col.data.materials.append(M_ACC); apply_transform(col); parts.append(col); bevel_smooth(col)
    # flared butt cap
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=R * 1.32, radius2=R * 1.12, depth=0.014)
    cap = bpy.context.object; cap.name = name + '_cap'; cap.location = (0, 0, -b - hl - 0.005)
    cap.scale = (1, 0.85, 1); cap.data.materials.append(M_CAP); apply_transform(cap); parts.append(cap)
    bevel_smooth(cap)

    root = bpy.data.objects.new('paddle_' + name, None); link(root)
    for p in parts:
        p.parent = root
    return root


def apply_transform(ob):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ob.data.shade_smooth()


def bevel_smooth(ob):
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = 0.002; md.segments = 2
    apply_modifiers(ob); ob.data.shade_smooth()


paddles = []
for i, (nm, (w, h, hdl, n)) in enumerate(SHAPES.items()):
    r = build_paddle(nm, w, h, hdl, n); paddles.append(r)

# ------------------------------------------------------------ ball (40 real holes, hollow shell)
bpy.ops.mesh.primitive_uv_sphere_add(segments=72, ring_count=36, radius=BALL_R)
ball = bpy.context.object; ball.name = 'ball'
cut_v, cut_f = [], []
NH, HR = 40, 0.0058
golden = math.pi * (3 - math.sqrt(5))
for i in range(NH):
    y = 1 - (i + 0.5) / NH * 2; rr = math.sqrt(1 - y * y); t = golden * i
    d = np.array([math.cos(t) * rr, y, math.sin(t) * rr])
    u = np.cross(d, [0, 0, 1] if abs(d[2]) < 0.9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
    base = len(cut_v)
    for k in range(16):
        ang = k / 16 * 2 * math.pi; off = (u * math.cos(ang) + v * math.sin(ang)) * HR
        cut_v.append(tuple(d * BALL_R * 0.6 + off)); cut_v.append(tuple(d * BALL_R * 1.4 + off))
    for k in range(16):
        k2 = (k + 1) % 16
        cut_f.append((base + 2 * k, base + 2 * k2, base + 2 * k2 + 1, base + 2 * k + 1))
    cut_f.append(tuple(base + 2 * k for k in range(16))[::-1]); cut_f.append(tuple(base + 2 * k + 1 for k in range(16)))
cutter = mesh_object('cutter', cut_v, cut_f, smooth=False)
sol = ball.modifiers.new('shell', 'SOLIDIFY'); sol.thickness = 0.0032; sol.offset = -1
bo = ball.modifiers.new('holes', 'BOOLEAN'); bo.object = cutter; bo.operation = 'DIFFERENCE'; bo.solver = 'EXACT'
apply_modifiers(ball); bpy.data.objects.remove(cutter)
ball.data.shade_smooth()
# UV (spherical) for the ball texture
me = ball.data; uvl = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
for poly in me.polygons:
    for li in poly.loop_indices:
        co = me.vertices[me.loops[li].vertex_index].co.normalized()
        uvl.data[li].uv = (0.5 + math.atan2(co.y, co.x) / (2 * math.pi), 0.5 + math.asin(max(-1, min(1, co.z))) / math.pi)
B = 512
bn = fbm(B // 2, B, 5, 8, seed=11)
seam = (np.abs(np.linspace(-1, 1, B // 2)[:, None] + 0 * bn) < 0.012) * 1.0
ball_c = make_image('ball_c', np.stack([0.97 - seam * 0.25 + (bn - 0.5) * 0.05] * 3, -1))
ball_n = make_image('ball_n', height_to_normal(bn * 0.6 + seam * -0.6, 2.0), non_color=True)
M_BALL = material('Ball', base_tex=ball_c, normal_tex=ball_n, rough=0.38, normal_strength=0.5)
ball.data.materials.clear(); ball.data.materials.append(M_BALL)
ball.location = (0, 0, 0)

# ------------------------------------------------------------ export + previews
export_glb('paddles.glb', [o for p in paddles for o in [p] + list(p.children)], quality=85)
export_glb('ball.glb', [ball], quality=85)
save_blend('equipment.blend')

if '--no-preview' not in sys.argv:
    for i, p in enumerate(paddles):
        p.location = (i * 0.32 - 0.32, 0, 0.0)
        p.rotation_euler = (0, 0, math.radians(-25))
    ball.location = (0.55, -0.1, -0.12); ball.scale = (2, 2, 2)
    preview('equipment.png', target=(0.08, 0, -0.08), dist=1.35, yaw=165, pitch=8, res=(1200, 900))
