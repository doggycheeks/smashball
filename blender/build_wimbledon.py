"""Wimbledon (grass championship court) rebuilt in Blender, for the Unreal port.

The browser game builds this map in code (src/render/map_wimbledon.js, the teammate's map) and keeps doing so. This
script is a line-for-line port of that file: same sizes, same mesh / material / group names, same crowd seats and
scoreboards, same lawn stripes and worn patches (the canvas textures are redrawn with numpy, using the same random
number generator, so the worn patches land in the same places). It exports a glTF that Unreal can import:

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python blender/build_wimbledon.py
      [-- --save]          also writes blender/wimbledon.blend (not committed)

Output: unreal/assets/map_wimbledon.glb (PNG textures: Unreal's glTF importer doesn't read WebP). Not used by the
browser game and not packed into pickleball.html. If map_wimbledon.js changes, carry the change over here.

Coordinates: the JS is three.js (y up, court along z, near player at +z); a three point (x, y, z) is Blender
(x, -z, y). Things the game reads: Jumbotron_0 / _1 (live score), WimCrowdData extras 'crowd' (seat positions, already
in Blender axes) + 'crowdPalette', *Ceiling* objects (no shadow: light comes through the canopy).
"""
import sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from pb_lib import ROOT, make_image, material, mesh_object

HW, HL = 3.048, 6.706                                     # constants.js (regulation court)
WIM = dict(wallX=6.75, wallZ=11.45, standX=8.6, standZ=13.3, rows=14, rise=0.42, depth=0.85, rows2=8, period=2.6,
           green='#173a2a', grass1='#5f9e48', grass2='#4f8c3b')
OUT = os.path.join(ROOT, 'unreal', 'assets', 'map_wimbledon.glb')


# ------------------------------------------------------------------ colours, the JS random generator, canvas drawing
def srgb(h):
    h = int(h.lstrip('#'), 16) if isinstance(h, str) else h
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float64) / 255


def lin(h):   # three.js colours are sRGB; Blender's Base Color is linear
    c = srgb(h)
    return tuple(float(x) for x in np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4))


def lcg(seed):   # the JS: s = (s * 16807) % 2147483647; r = s / 2147483647 (exact in doubles, so identical)
    s = [seed]
    def r():
        s[0] = (s[0] * 16807) % 2147483647
        return s[0] / 2147483647
    return r


def fill_rect(img, x, y, w, h, col, a):
    """Canvas fillRect with antialiased edges (pixel coverage), source-over. img: (H, W, 3), row 0 = top."""
    H, W = img.shape[:2]
    x0, x1, y0, y1 = max(x, 0), min(x + w, W), max(y, 0), min(y + h, H)
    if x1 <= x0 or y1 <= y0: return
    for j in range(int(y0), int(math.ceil(y1))):
        cy = min(y1, j + 1) - max(y0, j)
        for i in range(int(x0), int(math.ceil(x1))):
            k = a * cy * (min(x1, i + 1) - max(x0, i))
            img[j, i] = img[j, i] * (1 - k) + col * k


def to_blender(img):   # canvas row 0 = top (three flips it to v = 1); Blender images start at the bottom row
    return np.ascontiguousarray(np.flipud(img)).astype(np.float32)


def stripe_tex():   # wimStripeTex(false): one light + one dark mowing band, with grass speckle
    img = np.zeros((256, 256, 3)); img[:128] = srgb(WIM['grass1']); img[128:] = srgb(WIM['grass2'])
    r = lcg(7)
    dark, light = np.array([20, 50, 10]) / 255, np.array([200, 230, 150]) / 255
    for _ in range(2600):
        col, a = (dark, 0.10) if r() < 0.5 else (light, 0.08)
        x, y = r() * 256, r() * 256; w, h = 1 + r() * 2, 2 + r() * 4
        fill_rect(img, x, y, w, h, col, a)
    return make_image('WimGrass', to_blender(img))


def stripe_overlay_tex(opacity=0.55):   # wimStripeTex(true): the dark band darkens (alphaMap = green channel)
    a = np.zeros((256, 16)); a[128:] = 0x8a / 255
    rgba = np.zeros((256, 16, 4)); rgba[..., :3] = srgb(0x0c1a08); rgba[..., 3] = a * opacity
    return make_image('WimGrassStripes', to_blender(rgba))


def wear_tex(opacity=0.38):   # wimWearTex(): worn, sandy patches behind the baselines and at the net
    v = np.zeros((1024, 512))
    r = lcg(11)
    yy, xx = np.mgrid[0:1024, 0:512] + 0.5
    def blob(cx, cy, rx, ry, a, n):
        for _ in range(n):
            x = cx + (r() - 0.5) * rx * 2; y = cy + (r() - 0.5) * ry * 2; rr = 10 + r() * 34
            ys, xs = slice(max(int(y - rr), 0), min(int(y + rr) + 1, 1024)), slice(max(int(x - rr), 0), min(int(x + rr) + 1, 512))
            d = np.hypot(xx[ys, xs] - x, yy[ys, xs] - y)
            al = a * np.clip(1 - d / rr, 0, 1)
            v[ys, xs] = v[ys, xs] * (1 - al) + al
    by = HL / (2 * (HL + 4.0)) * 1024
    blob(256, 512 - by - 40, 150, 70, 0.55, 90); blob(256, 512 + by + 40, 150, 70, 0.55, 90)
    blob(256, 512 - by + 30, 60, 40, 0.3, 25); blob(256, 512 + by - 30, 60, 40, 0.3, 25)
    blob(256, 512, 40, 120, 0.18, 30)
    rgba = np.zeros((1024, 512, 4)); rgba[..., :3] = srgb(0xa39a62); rgba[..., 3] = v * opacity
    return make_image('WimGrassWear', to_blender(rgba))


# ------------------------------------------------------------------ scene helpers (three.js coordinates in, Blender out)
def T(x, y, z):
    return (x, -z, y)


class Parts:
    """The JS `parts` map: boxes collect per material, `flush` merges them into one named mesh."""
    def __init__(self, col):
        self.col, self.parts = col, {}

    def box(self, m, w, h, d, x, y, z):
        v = [T(x + sx * w / 2, y + sy * h / 2, z + sz * d / 2) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        self.parts.setdefault(m, []).append(v)

    def flush(self, name, m, parent=None):
        boxes = self.parts.get(m) or []
        if not boxes: return None
        verts, faces = [], []
        quads = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for b in boxes:
            o = len(verts); verts += b; faces += [tuple(o + i for i in q) for q in quads]
        ob = mesh_object(name, verts, faces, mat=m, smooth=False)
        link(ob, self.col, parent); self.parts[m] = []
        return ob


def link(ob, col, parent=None):
    for u in list(ob.users_collection): u.objects.unlink(ob)
    col.objects.link(ob)
    if parent: ob.parent = parent
    return ob


def group(name, col, parent=None):
    e = bpy.data.objects.new(name, None); return link(e, col, parent)


def face_toward(ob, d):
    """Flat pieces: mesh_object's normal fix guesses on an open surface (it turned the clock face to the wall), so
    every face is set to look along d, the way the three.js plane faces."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.normal_update()
    bad = [f for f in bm.faces if f.normal.dot(d) < 0]
    if bad: bmesh.ops.reverse_faces(bm, faces=bad)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return ob


def quad(name, col, corners, uvs, m, parent=None, facing=(0, 0, 1)):
    ob = mesh_object(name, corners, [(0, 1, 2, 3)], uvs=uvs, mat=m, smooth=False)
    return link(face_toward(ob, facing), col, parent)


def blended(m):
    m.surface_render_method = 'BLENDED'; m.use_backface_culling = True
    return m


# ------------------------------------------------------------------ the map (wimbledonScene)
def build_wimbledon():
    col = bpy.data.collections.get('map_wimbledon')
    if col:
        for o in list(col.objects): bpy.data.objects.remove(o, do_unlink=True)
    else:
        col = bpy.data.collections.new('map_wimbledon'); bpy.context.scene.collection.children.link(col)
    root = group('WimbledonMap', col)
    P = Parts(col)
    M = lambda name, color, rough=0.85, metal=0.0: material(name, color=lin(color), rough=rough, metal=metal)
    mat = dict(
        wall=M('WimWall', WIM['green'], 0.7), panel=M('WimPanel', '#1f4a35', 0.6), step=M('WimStep', '#38423d'),
        seat=M('WimSeat', '#1d5a3a', 0.6), fascia=M('WimFascia', '#101814', 0.5), steel=M('WimCeilingSteel', '#dfe3e6', 0.35, 0.6),
        wood=M('WimWood', '#5a3a22', 0.55), chair=M('WimChair', '#1c4630', 0.5), white=M('WimWhite', '#f2f2ee', 0.6),
        frame=M('WimFrame', '#0e1411', 0.4),
        lamp=material('WimLamp', color=(1, 1, 1), rough=1.0, emissive=(lin(0xfff4dc), 2.2)))
    box = P.box

    # ---- the lawn: striped, a whole field round the court
    L = 35 * WIM['period']; h = L / 2; ru, rv = L / 6, L / WIM['period']
    quad('WimGrass', col, [(-h, -h, -0.02), (h, -h, -0.02), (h, h, -0.02), (-h, h, -0.02)],
         [(0, 0), (ru, 0), (ru, rv), (0, rv)], material('WimGrass', base_tex=stripe_tex(), rough=0.95), root)
    # stripes + wear over the court and its apron
    AWc, ALc = HW + 3.0, HL + 4.0; OL = 2 * ALc
    rep = OL / WIM['period']; off = 0.5 - ((0.5 * rep) % 1)   # same band phase as the lawn
    M_str = blended(material('WimGrassStripes', base_tex=stripe_overlay_tex(), rough=1.0, alpha_tex=True))
    quad('WimGrassStripes', col, [(-AWc, -ALc, 0.003), (AWc, -ALc, 0.003), (AWc, ALc, 0.003), (-AWc, ALc, 0.003)],
         [(0, off), (1, off), (1, rep + off), (0, rep + off)], M_str, root)
    M_wear = blended(material('WimGrassWear', base_tex=wear_tex(), rough=1.0, alpha_tex=True))
    quad('WimGrassWear', col, [(-AWc, -ALc, 0.004), (AWc, -ALc, 0.004), (AWc, ALc, 0.004), (-AWc, ALc, 0.004)],
         [(0, 0), (1, 0), (1, 1), (0, 1)], M_wear, root)

    # ---- dark green surround walls round the run-back (with lighter panels)
    wx, wz, wh = WIM['wallX'], WIM['wallZ'], 1.05
    box(mat['wall'], 0.25, wh, 2 * wz + 0.25, wx, wh / 2, 0); box(mat['wall'], 0.25, wh, 2 * wz + 0.25, -wx, wh / 2, 0)
    box(mat['wall'], 2 * wx, wh, 0.25, 0, wh / 2, wz); box(mat['wall'], 2 * wx, wh, 0.25, 0, wh / 2, -wz)
    for sz in (1, -1):
        for px in (-3.2, 3.2): box(mat['panel'], 2.4, 0.55, 0.04, px, 0.6, sz * (wz - 0.14))
    walls = group('WimWalls', col, root)
    P.flush('WimSurroundWall', mat['wall'], walls); P.flush('WimSurroundPanel', mat['panel'], walls)

    # ---- the bowl: lower tier (14 rows) from a green parapet, a dark fascia, an upper tier (8 rows) set back
    seats = []
    def tier(rows, d0, y0, rise, depth, spacing, skip=None):
        for side in range(4):
            long_side, sgn = side < 2, (1 if side % 2 == 0 else -1)
            dist = WIM['standX'] + d0 if long_side else WIM['standZ'] + d0
            span = 2 * (WIM['standZ'] + d0 + rows * depth) if long_side else 2 * (WIM['standX'] + d0)
            for r in range(rows):
                d, y = dist + r * depth, y0 + r * rise
                if long_side:
                    box(mat['step'], depth, y, span, sgn * (d + depth / 2), y / 2, 0)
                    box(mat['seat'], 0.34, 0.12, span, sgn * (d + 0.32), y + 0.06, 0)
                    for k in range(math.floor(span / spacing)):
                        sz = -span / 2 + 0.3 + k * spacing
                        if skip and skip(sgn * (d + 0.3), sz, r): continue
                        seats.append([round(sgn * (d + 0.3), 3), round(-sz, 3), round(y + 0.1, 3)])
                else:
                    box(mat['step'], span, y, depth, 0, y / 2, sgn * (d + depth / 2))
                    box(mat['seat'], span, 0.12, 0.34, 0, y + 0.06, sgn * (d + 0.32))
                    for k in range(math.floor(span / spacing)):
                        sx = -span / 2 + 0.3 + k * spacing
                        if skip and skip(sx, sgn * (d + 0.3), r): continue
                        seats.append([round(sx, 3), round(-(sgn * (d + 0.3)), 3), round(y + 0.1, 3)])
    royal = lambda x, z, r: z < 0 and abs(x) < 4.2 and 3 <= r <= 8   # the royal box (far end) has its own seats
    y1, rows, rise, depth = 1.35, WIM['rows'], WIM['rise'], WIM['depth']
    tier(rows, 0, y1, rise, depth, 0.56, royal)
    for sgn in (1, -1):   # parapet in front of the lower tier
        box(mat['wall'], 0.3, y1, 2 * (WIM['standZ'] + rows * depth), sgn * (WIM['standX'] - 0.15), y1 / 2, 0)
        box(mat['wall'], 2 * WIM['standX'], y1, 0.3, 0, y1 / 2, sgn * (WIM['standZ'] - 0.15))
    yTop, dTop, fasH = y1 + rows * rise, rows * depth, 2.4
    for sgn in (1, -1):   # dark fascia (the face of the upper level)
        box(mat['fascia'], 0.4, yTop + fasH, 2 * (WIM['standZ'] + dTop + 1.2), sgn * (WIM['standX'] + dTop + 0.2), (yTop + fasH) / 2, 0)
        box(mat['fascia'], 2 * (WIM['standX'] + dTop + 0.4), yTop + fasH, 0.4, 0, (yTop + fasH) / 2, sgn * (WIM['standZ'] + dTop + 0.2))
    tier(WIM['rows2'], dTop + 1.2, yTop + fasH, 0.5, 0.9, 0.62)
    yUp, dUp = yTop + fasH + WIM['rows2'] * 0.5, dTop + 1.2 + WIM['rows2'] * 0.9
    for sgn in (1, -1):   # back walls at the top
        box(mat['fascia'], 0.5, 4, 2 * (WIM['standZ'] + dUp + 1), sgn * (WIM['standX'] + dUp + 0.3), yUp + 2, 0)
        box(mat['fascia'], 2 * (WIM['standX'] + dUp + 1), 4, 0.5, 0, yUp + 2, sgn * (WIM['standZ'] + dUp + 0.3))
    # royal box: wooden frame + green cushioned seats, far end centre
    rz0, rz1 = -(WIM['standZ'] + 3 * depth), -(WIM['standZ'] + 9 * depth)
    box(mat['wood'], 8.6, 0.25, 0.2, 0, y1 + 3 * rise + 0.5, rz0 + 0.1)
    for x in (-4.3, 4.3): box(mat['wood'], 0.2, 6 * rise + 1.2, 6 * depth, x, y1 + 5.5 * rise, (rz0 + rz1) / 2)
    box(mat['wood'], 8.8, 0.3, 6 * depth, 0, y1 + 9 * rise + 1.0, (rz0 + rz1) / 2)   # canopy over it
    for r in range(3, 9):
        for k in range(13):
            x, z, y = -3.6 + k * 0.6, -(WIM['standZ'] + r * depth + 0.3), y1 + r * rise
            box(mat['chair'], 0.46, 0.14, 0.42, x, y + 0.2, z)
            seats.append([round(x, 3), round(-z, 3), round(y + 0.12, 3)])
    stands = group('WimStands', col, root)
    for nm, k in (('WimStandSteps', 'step'), ('WimSeats', 'seat'), ('WimParapet', 'wall'), ('WimFascia', 'fascia'),
                  ('WimRoyalWood', 'wood'), ('WimRoyalSeats', 'chair')):
        P.flush(nm, mat[k], stands)
    data = group('WimCrowdData', col, root)
    data['crowd'] = json.dumps(seats, separators=(',', ':'))
    data['crowdPalette'] = json.dumps([0xffffff, 0xf6f1e7, 0xe9e3d3, 0xa9c2e2, 0x1e3a5f, 0xdcb7b7, 0xc6d9be, 0x2b2b2b,
                                       0xf1d9a6, 0x6f93bc, 0xffffff, 0xf3e9da], separators=(',', ':'))

    # ---- scoreboards (live score) in dark green frames at both ends; a clock on the far parapet
    M_scr = material('Jumbotron', color=(0.2, 0.25, 0.3), rough=0.4, emissive=((0.2, 0.25, 0.3), 1.5))
    for sgn in (-1, 1):
        z, y = sgn * (WIM['standZ'] + dTop - 0.05), yTop + fasH / 2 + 0.1
        x = -9 if sgn < 0 else 9
        box(mat['frame'], 5.4, 2.3, 0.15, x, y, z)
        zs = z - sgn * 0.09
        # The JS plane faces +z and the game's faceCourt() turns the far one round. Here both are built facing the court
        # (Blender (0, sgn, 0) = three -sgn z): faceCourt reverses a turned plane's index list in place, and the glTF
        # exporter shares one index list between all the 4-corner planes, so flipping one turned the lawn and its
        # overlays upside down too. Facing the court is also what Unreal needs.
        q = [T(x - 2.5, y - 1, zs), T(x + 2.5, y - 1, zs), T(x + 2.5, y + 1, zs), T(x - 2.5, y + 1, zs)]
        uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
        if sgn > 0: q, uv = [q[1], q[0], q[3], q[2]], [(0, 0), (1, 0), (1, 1), (0, 1)]   # seen from the court, left -> right
        quad('Jumbotron_%d' % (0 if sgn < 0 else 1), col, q, uv, M_scr, root, facing=(0, sgn, 0))
    cz, cy, n = -(WIM['standZ'] - 0.37), 0.8, 40   # CircleGeometry(0.42, 40), facing +z (three)
    ring = [T(0.42 * math.cos(2 * math.pi * i / n), cy + 0.42 * math.sin(2 * math.pi * i / n), cz) for i in range(n)]
    clock = mesh_object('WimClock', [T(0, cy, cz)] + ring, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)],
                        uvs=[(0.5, 0.5)] + [(0.5 + 0.5 * math.cos(2 * math.pi * i / n), 0.5 + 0.5 * math.sin(2 * math.pi * i / n)) for i in range(n)],
                        mat=M('WimClockFace', '#f4f1e8', 0.4), smooth=False)
    link(face_toward(clock, (0, -1, 0)), col, root)   # toward the court (three +z)
    box(mat['frame'], 0.035, 0.32, 0.015, 0, cy + 0.12, cz + 0.012); box(mat['frame'], 0.24, 0.035, 0.015, 0.1, cy, cz + 0.012)   # hands
    box(mat['wood'], 1.0, 1.0, 0.06, 0, cy, -(WIM['standZ'] - 0.33))

    # ---- umpire's chair (by the net) and the players' chairs with towels across the court
    ux = HW + 2.0
    for dx in (-0.32, 0.32):
        for dz in (-0.32, 0.32): box(mat['chair'], 0.08, 2.0, 0.08, ux + dx, 1.0, dz)
    box(mat['chair'], 0.8, 0.08, 0.8, ux, 2.0, 0); box(mat['chair'], 0.7, 0.1, 0.6, ux, 2.25, 0)
    box(mat['chair'], 0.1, 0.75, 0.6, ux + 0.33, 2.6, 0); box(mat['chair'], 0.6, 0.35, 0.08, ux, 2.42, -0.3); box(mat['chair'], 0.6, 0.35, 0.08, ux, 2.42, 0.3)
    for k in range(6): box(mat['chair'], 0.06, 0.05, 0.55, ux - 0.42, 0.25 + k * 0.32, 0)
    box(mat['chair'], 0.06, 2.0, 0.06, ux - 0.42, 1.0, -0.27); box(mat['chair'], 0.06, 2.0, 0.06, ux - 0.42, 1.0, 0.27)
    for z in (-1.4, 1.4):
        cx = -(HW + 2.15)
        box(mat['chair'], 0.55, 0.08, 0.55, cx, 0.48, z); box(mat['chair'], 0.08, 0.6, 0.55, cx - 0.26, 0.78, z)
        for dx in (-0.22, 0.22):
            for dz in (-0.22, 0.22): box(mat['chair'], 0.05, 0.48, 0.05, cx + dx, 0.24, z + dz)
        box(mat['white'], 0.5, 0.05, 0.4, cx + 0.02, 0.55, z)   # towel
    box(mat['chair'], 0.55, 0.55, 0.9, -(HW + 2.15), 0.28, 0)   # drinks cooler
    furn = group('WimFurniture', col, root)
    P.flush('UmpireChair', mat['chair'], furn); P.flush('WimTowels', mat['white'], furn)
    P.flush('WimFrames', mat['frame'], furn); P.flush('WimClockWood', mat['wood'], furn)

    # ---- roof: white steel trusses across the bowl and a translucent canopy (no shadow: light comes through it)
    RX, RZ = WIM['standX'] + dUp + 1.5, WIM['standZ'] + dUp + 1.5; yR = yUp + 7.5
    z = -RZ
    while z <= RZ + 0.01:
        box(mat['steel'], 2 * RX, 0.32, 0.32, 0, yR, z); box(mat['steel'], 2 * RX, 0.22, 0.22, 0, yR - 1.4, z)
        x = -RX + 1
        while x < RX:
            box(mat['steel'], 0.12, 1.65, 0.12, x, yR - 0.7, z); x += 2.2
        z += 4.4
    for sx in (-1, 1): box(mat['steel'], 0.5, 0.5, 2 * RZ, sx * RX, yR, 0)
    for sz in (-1, 1): box(mat['steel'], 2 * RX, 0.5, 0.5, 0, yR, sz * RZ)
    z = -RZ + 2.2
    while z < RZ:
        x = -RX + 3
        while x < RX:
            box(mat['lamp'], 0.5, 0.12, 0.5, x, yR - 1.55, z); x += 6
        z += 4.4
    for sx in (-1, 1):   # vertical posts from the upper back walls to the roof ring
        z = -RZ
        while z <= RZ + 0.01:
            box(mat['steel'], 0.4, yR - yUp, 0.4, sx * RX, (yR + yUp) / 2, z); z += 8.8
    roof = group('WimCeiling', col, root)
    P.flush('WimCeilingTruss', mat['steel'], roof); P.flush('WimCeilingLamps', mat['lamp'], roof)
    gc = lin(0xe9eff3)   # MeshBasicMaterial (unlit) in the game: emission of its own colour keeps it that bright
    M_glass = material('WimCeilingGlass', color=gc, rough=0.9, emissive=(gc, 1.0), double_sided=True)
    yc = yR + 0.3
    quad('WimCeilingGlass', col, [(-RX, -RZ, yc), (-RX, RZ, yc), (RX, RZ, yc), (RX, -RZ, yc)],   # facing down, like the JS
         [(0, 0), (0, 1), (1, 1), (1, 0)], M_glass, roof, facing=(0, 0, -1))
    return col, seats


def export(col):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    objs = list(col.all_objects)
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='AUTO',
                              export_yup=True, export_apply=True, export_extras=True, export_materials='EXPORT',
                              export_animations=False, export_draco_mesh_compression_enable=False)
    tris = sum(len(p.vertices) - 2 for o in objs if o.type == 'MESH' for p in o.data.polygons)
    print('map wimbledon', os.path.getsize(OUT) // 1024, 'KB', tris, 'tris', len([o for o in objs if o.type == 'MESH']), 'meshes')


if __name__ == '__main__':
    col, seats = build_wimbledon()
    print('seats', len(seats))
    export(col)
    if '--save' in sys.argv:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'wimbledon.blend'))
