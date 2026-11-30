"""Regulation court surface, net (real cord mesh), tape, centre strap and posts.

Run:  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/build_court.py
Writes assets/models/court.glb, blender/court.blend

Dimensions match src/core/constants.js (lines are inside the 20x44 ft boundary, the
non-volley line belongs to the kitchen, net top sags 36 in -> 34 in).
The surface texture 'court_mask' is NOT a colour map: R = surface detail/scuffs,
G = painted lines (with wear), B = kitchen zone. The game tints it with the chosen theme.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from pb_lib import *

HW, HL, KITCHEN, LW = 3.048, 6.706, 2.134, 0.0508
POST_X, NH_C, NH_P = 3.353, 0.864, 0.914
net_top = lambda x: NH_C + (NH_P - NH_C) * min(1, abs(x) / POST_X) ** 2
reset()
rng = np.random.default_rng(42)

# ------------------------------------------------------------------ court mask texture
TW, TH = 2048, 4096                                    # u across (x), v along the length (z)
u = (np.arange(TW) + 0.5) / TW * 2 * HW - HW
v = (np.arange(TH) + 0.5) / TH * 2 * HL - HL
X, Z = np.meshgrid(u, v)                               # (TH, TW), metres
AX, AZ = np.abs(X), np.abs(Z)
lines = ((AZ >= HL - LW) | (AX >= HW - LW) | ((AZ <= KITCHEN) & (AZ >= KITCHEN - LW)) |
         ((AX <= LW / 2) & (AZ >= KITCHEN))).astype(np.float32)
# anti-alias line edges a little
lines = (lines + np.roll(lines, 1, 0) + np.roll(lines, -1, 0) + np.roll(lines, 1, 1) + np.roll(lines, -1, 1)) / 5
grain = fbm(TH, TW, 6, 6, seed=1)
blotch = fbm(TH, TW, 4, 3, seed=2)
wear = np.clip((fbm(TH, TW, 5, 10, seed=3) - 0.35) * 2.2, 0, 1)
lines_worn = lines * (1 - 0.35 * wear) * (0.92 + 0.08 * grain)
detail = 0.9 + (grain - 0.5) * 0.08 + (blotch - 0.5) * 0.08
# scuffs: shoe streaks concentrated near the baselines and kitchen lines
for _ in range(900):
    zc = rng.choice([HL - 0.6, KITCHEN + 0.4, HL - 1.6]) * rng.choice([-1, 1]) + rng.normal(0, 0.6)
    xc = rng.uniform(-HW, HW); ln = rng.uniform(0.05, 0.35); ang = rng.uniform(0, math.pi); w = rng.uniform(0.006, 0.02)
    i0 = int((zc + HL) / (2 * HL) * TH); j0 = int((xc + HW) / (2 * HW) * TW)
    r = int(ln / (2 * HL) * TH) + 4
    ia, ib, ja, jb = max(0, i0 - r), min(TH, i0 + r), max(0, j0 - r), min(TW, j0 + r)
    if ia >= ib or ja >= jb:
        continue
    dx = X[ia:ib, ja:jb] - xc; dz = Z[ia:ib, ja:jb] - zc
    along = dx * math.cos(ang) + dz * math.sin(ang); across = -dx * math.sin(ang) + dz * math.cos(ang)
    m = np.exp(-(across / w) ** 2) * np.clip(1 - np.abs(along) / ln, 0, 1)
    detail[ia:ib, ja:jb] -= m * rng.uniform(0.04, 0.12)
# ball marks
for _ in range(400):
    xc, zc = rng.uniform(-HW, HW), rng.uniform(-HL, HL)
    i0 = int((zc + HL) / (2 * HL) * TH); j0 = int((xc + HW) / (2 * HW) * TW)
    ia, ib, ja, jb = max(0, i0 - 8), min(TH, i0 + 8), max(0, j0 - 8), min(TW, j0 + 8)
    dd = np.hypot(X[ia:ib, ja:jb] - xc, Z[ia:ib, ja:jb] - zc)
    detail[ia:ib, ja:jb] -= np.exp(-(dd / 0.02) ** 2) * 0.05
kitchen = (AZ <= KITCHEN).astype(np.float32)
mask = np.stack([np.clip(detail, 0, 1), np.clip(lines_worn, 0, 1), kitchen], -1)
court_mask = make_image('court_mask', mask, non_color=True)

G = 1024
grit_h = fbm(G, G, 6, 48, seed=8) * 0.7 + fbm(G, G, 3, 8, seed=9) * 0.3
court_n = make_image('court_n', height_to_normal(grit_h, 2.5), non_color=True)
apron_c = make_image('apron_c', np.stack([0.9 + (fbm(G, G, 5, 6, seed=12) - 0.5) * 0.12] * 3, -1))

# v1.1 satin acrylic: smoother where it's clean, rougher in worn/scuffed areas, painted lines a touch glossier
court_r = rough_image('court_r', np.clip(0.5 + (0.92 - np.clip(detail, 0, 1)) * 1.6 - lines_worn * 0.08, 0.38, 0.9).astype(np.float32))
M_COURT = material('CourtSurface', base_tex=court_mask, normal_tex=court_n, rough_tex=court_r, normal_strength=0.6)
M_APRON = material('Apron', base_tex=apron_c, normal_tex=court_n, rough=0.78, normal_strength=0.6)
M_TAPE = material('NetTape', color=(0.95, 0.95, 0.95), rough=0.6, normal_tex=court_n, normal_strength=0.2)
M_POST = material('NetPost', color=(0.06, 0.07, 0.08), rough=0.35, metal=0.6)
M_CAP = material('PostCap', color=(0.75, 0.76, 0.78), rough=0.3, metal=0.9)


def tile_normal(mat, sx, sy):
    """Scale the normal-map lookup (exported as KHR_texture_transform)."""
    nt = mat.node_tree
    for n in nt.nodes:
        if n.type == 'TEX_IMAGE' and n.image and n.image.name in ('court_n',):
            tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (sx, sy, 1)
            nt.links.new(tc.outputs['UV'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], n.inputs['Vector'])


tile_normal(M_COURT, 4, 9)
tile_normal(M_APRON, 8, 14)

# ------------------------------------------------------------------ surface + apron
# Blender Y is the court length (three z = -blender y); the layout is symmetric anyway.
court = mesh_object('CourtSurface', [(-HW, -HL, 0), (HW, -HL, 0), (HW, HL, 0), (-HW, HL, 0)], [(0, 1, 2, 3)],
                    uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], mat=M_COURT, smooth=False)
AW, AL = HW + 3.0, HL + 4.0
apron = mesh_object('Apron', [(-AW, -AL, -0.004), (AW, -AL, -0.004), (AW, AL, -0.004), (-AW, AL, -0.004)], [(0, 1, 2, 3)],
                    uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], mat=M_APRON, smooth=False)

# ------------------------------------------------------------------ net cords (real mesh)
CELL, BOT = 0.045, 0.06
# v1.1 the net is ONE surface with a woven-mesh texture (alpha): it stays clean and fades to a fine haze at a
# distance (mipmaps), instead of ~10k triangles of cord strips that aliased into a black scribble
NT = 256; TILE = 4                                      # 4 x 4 cells per texture tile
ty, tx = np.mgrid[0:NT, 0:NT].astype(np.float32) / NT * TILE
dx = np.abs((tx % 1.0) - 0.5); dy = np.abs((ty % 1.0) - 0.5)
cord = np.clip(1 - (0.5 - np.maximum(dx, dy) - 0.5 + 0.045) / 0.03, 0, 1)          # cords on the cell borders
cord = np.maximum(np.clip((dx - 0.455) / 0.02, 0, 1), np.clip((dy - 0.455) / 0.02, 0, 1))
knot = np.clip(1 - np.hypot(0.5 - dx, 0.5 - dy) / 0.09, 0, 1)                     # knots at the crossings
alpha = np.clip(cord + knot, 0, 1)
shade = 0.06 + 0.06 * knot
net_img = np.stack([shade, shade, shade * 1.05, alpha], -1).astype(np.float32)
net_tex = make_image('net_c', net_img)
M_CORD = material('NetCord', base_tex=net_tex, rough=0.8, alpha_tex=True, double_sided=True)
try: M_CORD.surface_render_method = 'BLENDED'
except Exception: pass
cols_ = 64
xs = np.linspace(-POST_X, POST_X, cols_ + 1)
verts, faces, uvs = [], [], []
for x in xs:
    for zz in (BOT, net_top(x) - 0.03):
        verts.append((x, 0, zz)); uvs.append(((x + POST_X) / (CELL * TILE), zz / (CELL * TILE)))
for i in range(cols_):
    a0 = 2 * i; faces.append((a0, a0 + 2, a0 + 3, a0 + 1))
net = mesh_object('NetCords', verts, faces, uvs=uvs, mat=M_CORD, smooth=False)

# tape along the top (2 in, folded over the headline cable), bottom band, side bands, centre strap
def strip(name, pts_top, h, thick, mat, segs=None):
    vv, ff = [], []
    for (x, zt) in pts_top:
        for (yy, zz) in ((-thick, zt), (thick, zt), (thick, zt - h), (-thick, zt - h)):
            vv.append((x, yy, zz))
    for i in range(len(pts_top) - 1):
        a = i * 4; b = a + 4
        for k in range(4):
            k2 = (k + 1) % 4
            ff.append((a + k, b + k, b + k2, a + k2))
    ff.append((0, 1, 2, 3)[::-1]); n = len(pts_top) * 4 - 4; ff.append((n, n + 1, n + 2, n + 3))
    return mesh_object(name, vv, ff, mat=mat, smooth=False)


top_pts = [(x, net_top(x) + 0.006) for x in np.linspace(-POST_X, POST_X, 96)]
tape = strip('NetTape', top_pts, 0.055, 0.007, M_TAPE)
bottom = strip('NetBottom', [(x, BOT + 0.02) for x in np.linspace(-POST_X, POST_X, 8)], 0.025, 0.004, M_TAPE)
side_bands = [strip('NetSide%d' % i, [(sx * (POST_X - 0.025), net_top(sx * POST_X) + 0.006), (sx * (POST_X - 0.001), net_top(sx * POST_X) + 0.006)],
                    net_top(sx * POST_X) - BOT + 0.01, 0.005, M_TAPE) for i, sx in enumerate((1, -1))]
for sb in side_bands[1:]:
    bpy.ops.object.select_all(action='DESELECT'); sb.select_set(True); side_bands[0].select_set(True)
    bpy.context.view_layer.objects.active = side_bands[0]; bpy.ops.object.join()
side_bands[0].name = 'NetSides'
strap = mesh_object('CenterStrap', [(-LW / 2, -0.004, 0.0), (LW / 2, -0.004, 0.0), (LW / 2, -0.004, net_top(0)), (-LW / 2, -0.004, net_top(0)),
                                     (-LW / 2, 0.004, 0.0), (LW / 2, 0.004, 0.0), (LW / 2, 0.004, net_top(0)), (-LW / 2, 0.004, net_top(0))],
                    [(0, 1, 2, 3), (5, 4, 7, 6)], mat=M_TAPE, smooth=False)
# ------------------------------------------------------------------ posts
parts = []
for s in (1, -1):
    x = s * POST_X
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.04, depth=NH_P + 0.07, location=(x, 0, (NH_P + 0.07) / 2))
    p = bpy.context.object; p.data.materials.append(M_POST); parts.append(p)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.046, depth=0.02, location=(x, 0, NH_P + 0.08))
    c = bpy.context.object; c.data.materials.append(M_CAP); parts.append(c)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.075, depth=0.012, location=(x, 0, 0.006))
    b = bpy.context.object; b.data.materials.append(M_CAP); parts.append(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x + s * 0.05, 0, 0.55))   # tension ratchet
    r = bpy.context.object; r.scale = (0.05, 0.035, 0.07); r.data.materials.append(M_POST); parts.append(r)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.008, depth=0.09, location=(x + s * 0.1, 0, 0.55), rotation=(0, math.pi / 2, 0))
    h = bpy.context.object; h.data.materials.append(M_CAP); parts.append(h)
for p in parts:
    bpy.ops.object.select_all(action='DESELECT'); p.select_set(True); bpy.context.view_layer.objects.active = p
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    md = p.modifiers.new('bev', 'BEVEL'); md.width = 0.004; md.segments = 2; md.limit_method = 'ANGLE'
    apply_modifiers(p); p.data.shade_smooth()
bpy.ops.object.select_all(action='DESELECT')
for p in parts:
    p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); posts = parts[0]; posts.name = 'NetPosts'

OUT = [court, apron, net, tape, bottom, side_bands[0], strap, posts]
for o in OUT:
    print('%-14s %6d tris' % (o.name, sum(len(p.vertices) - 2 for p in o.data.polygons)))
export_glb('court.glb', OUT, quality=88)
save_blend('court.blend')
if '--no-preview' not in sys.argv:
    preview('court.png', target=(0, 0, 0.5), dist=4.5, yaw=25, pitch=18, lens=35, res=(1200, 800))
