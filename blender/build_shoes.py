"""v2.9 extra shoe models -> assets/models/shoes.glb (skinned to the athlete's skeleton).

Run headless on the saved rig (no character rebuild):
  /Applications/Blender.app/Contents/MacOS/Blender --background blender/athlete.blend --python blender/build_shoes.py
  (add `-- --preview` to also render each model to blender/previews/shoes_<id>.png)

Each model is built per foot over the same footprint as the original court shoe (heel y -0.082 .. toe y 0.198,
feet at x +-0.103) so the body's (deleted) feet are always covered:
  - a parametric last (the upper): super-ellipse cross-sections along the foot, plan-rounded heel and toe
  - the foot opening cut with a smooth boolean (so the collar dips at the ankles like a real shoe) + a padded collar
    tube swept along the cut, a lining inside
  - a separate sole unit (midsole + rubber tread band), toe spring
  - accent overlays: the upper grown 2 mm, minus the opening, intersected with side-profile prisms (exact curved edges)
  - tongue, laces (arched bars + a bow) or elastic gores, heel pull tab
Materials (the game colours them per look): Shoes = upper, ShoeAccent = overlays, ShoeSole, ShoeTread, Strings =
laces, ShoeLining. Weights are copied from the original court shoe (data transfer), with the shin taking over up a
high-top's collar. No body-type shape keys (they barely move the original shoes and tripled the file).
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, kdtree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pb_lib

PREVIEW = '--preview' in sys.argv
ONLY = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--only=')), None)

Y0, LEN = -0.086, 0.288   # heel .. toe (a touch longer than the original 0.28: it must cover the original's volume)


def smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- the models
# T: the last's top line (z) over t (0 heel .. 1 toe) before the opening is cut; sole: heights; open: the opening
# ellipse (plan, in t / width units) + floor; laces: (t0, t1, n) or None; panels: overlay cutter profiles in the
# side view (y, z) polygons, extruded across x (both sides).
def top_low(t, collar=0.104, instep=0.074, box=0.058):
    return (collar - (collar - instep) * smooth(0.28, 0.62, t)) - (instep - box) * smooth(0.62, 0.86, t)


MODELS = {
    'hightop': dict(name='Hi-Top', W=1.04, top=lambda t: top_low(t, 0.178, 0.082, 0.06) + 0.04 * (1 - smooth(0.0, 0.42, t)) * 0,
                    sole=dict(h=0.026, heel=0.004, flare=0.0045, round=0.6, spring=0.008, foxing=None),
                    open=dict(t0=0.035, t1=0.40, w=0.86, floor=0.045, pad=0.0075),
                    laces=(0.36, 0.70, 7), tongue=dict(t0=0.38, t1=0.27, rise=0.016, w=0.044),
                    strap=False, pull=True,
                    panels=[('toecap', 'accent'), ('heelwrap', 'accent'), ('ankle', 'accent')]),
    'skate': dict(name='Skate', W=1.08, top=lambda t: top_low(t, 0.098, 0.076, 0.058),
                  sole=dict(h=0.03, heel=0.0, flare=0.004, round=0.85, spring=0.004, foxing=(0.009, 0.019)),
                  open=dict(t0=0.04, t1=0.40, w=0.86, floor=0.04, pad=0.0105),
                  laces=(0.42, 0.72, 6), tongue=dict(t0=0.43, t1=0.3, rise=0.016, w=0.046),
                  strap=False, pull=False,
                  panels=[('wave', 'accent'), ('heelcap', 'accent')]),
    'procourt': dict(name='Pro Court', W=1.0, top=lambda t: top_low(t, 0.1, 0.07, 0.054),
                     sole=dict(h=0.028, heel=0.008, flare=0.005, round=0.5, spring=0.01, foxing=None),
                     open=dict(t0=0.04, t1=0.40, w=0.84, floor=0.042, pad=0.0065),
                     laces=(0.42, 0.74, 6), tongue=dict(t0=0.43, t1=0.3, rise=0.014, w=0.042),
                     strap=False, pull=True,
                     panels=[('toeguard', 'accent'), ('wing', 'accent'), ('counter', 'accent')]),
    'chunky': dict(name='Chunky Trainer', W=1.07, top=lambda t: top_low(t, 0.108, 0.078, 0.06),
                   sole=dict(h=0.042, heel=0.012, flare=0.008, round=0.45, spring=0.012, foxing=(0.016, 0.03)),
                   open=dict(t0=0.04, t1=0.40, w=0.85, floor=0.05, pad=0.009),
                   laces=(0.42, 0.72, 6), tongue=dict(t0=0.43, t1=0.3, rise=0.018, w=0.046),
                   strap=False, pull=True,
                   panels=[('toecap', 'accent'), ('zig', 'accent'), ('heelwrap', 'accent')]),
    'slipon': dict(name='Slip-On', W=1.03, top=lambda t: top_low(t, 0.094, 0.07, 0.054),
                   sole=dict(h=0.024, heel=0.0, flare=0.0035, round=0.85, spring=0.004, foxing=(0.008, 0.016)),
                   open=dict(t0=0.04, t1=0.46, w=0.82, floor=0.04, pad=0.0075),
                   laces=None, tongue=None, strap=False, pull=False, gores=True,
                   panels=[('apron', 'accent'), ('heelcap', 'accent')]),
    # v2.25 shop shoes. upmat / accmat: the upper's / overlays' material (suede and knit are matte fabrics in the game)
    'retro': dict(name='Retro Runner', W=0.98, top=lambda t: top_low(t, 0.098, 0.068, 0.05),
                  sole=dict(h=0.022, heel=0.006, flare=0.003, round=0.7, spring=0.01, foxing=None),
                  open=dict(t0=0.04, t1=0.40, w=0.84, floor=0.04, pad=0.0075),
                  laces=(0.42, 0.74, 6), tongue=dict(t0=0.43, t1=0.3, rise=0.016, w=0.042),
                  strap=False, pull=False, upmat='ShoesSuede', accmat='AccentSuede',
                  panels=[('retroband', 'accent'), ('retroline', 'accent'), ('heelcap', 'accent')]),
    'knit': dict(name='Knit', W=1.0, top=lambda t: top_low(t, 0.13, 0.074, 0.055),
                 sole=dict(h=0.03, heel=0.008, flare=0.004, round=0.55, spring=0.012, foxing=None),
                 open=dict(t0=0.05, t1=0.36, w=0.84, floor=0.045, pad=0.0045),
                 laces=None, tongue=None, strap=False, pull=True, upmat='ShoesKnit', high=True,
                 panels=[('counter', 'accent')]),
    'strap': dict(name='Strap Court', W=1.02, top=lambda t: top_low(t, 0.104, 0.074, 0.056),
                  sole=dict(h=0.027, heel=0.006, flare=0.005, round=0.55, spring=0.008, foxing=(0.009, 0.018)),
                  open=dict(t0=0.04, t1=0.55, w=0.8, floor=0.042, pad=0.0075),
                  laces=None, tongue=dict(t0=0.56, t1=0.4, rise=0.004, w=0.048),
                  strap=False, pull=True, straps=[(0.51, 0.0095), (0.43, 0.0095)],
                  panels=[('toecap', 'accent'), ('heelcap', 'accent')]),
}


def tmap(u, th=0.12, tt=0.22, uh=0.2, ut=0.26):
    """Loft stations: evenly spaced by ANGLE round the plan-rounded heel (first 12% of the length) and toe (last 22%),
    so the ends close as smooth round caps (even spacing jumped from a point to 40% width and left a crease)."""
    if u < uh: return th * (1 - math.cos(math.pi / 2 * u / uh))
    if u > 1 - ut: return 1 - tt * (1 - math.cos(math.pi / 2 * (1 - u) / ut))
    return th + (1 - tt - th) * (u - uh) / (1 - uh - ut)


def end_round(t):   # plan-view rounding of the heel (first 12%) and toe (last 22%): a quarter circle each
    f = 1.0
    if t < 0.12: f *= math.sqrt(max(0.0, 1 - (1 - t / 0.12) ** 2))
    if t > 0.78: f *= math.sqrt(max(0.0, 1 - ((t - 0.78) / 0.22) ** 2))
    return f


def base_w(t, W): return (0.036 + 0.0135 * math.sin(math.pi * min(1.0, t / 0.74))) * W


def plan_w(t, W):   # half width of the footprint (exactly 0 at the very heel and toe: the seams weld shut)
    return base_w(t, W) * end_round(t)


def center_x(t, side):
    return side * (0.103 + 0.004 * math.sin(math.pi * t) - 0.007 * smooth(0.55, 1.0, t))


def spring_z(t, sole):   # toe spring + a rounded heel strike
    return sole['spring'] * smooth(0.8, 1.0, t) ** 1.5 + 0.004 * (1 - smooth(0.0, 0.07, t))


def loft(name, sections, mat=None):
    """sections: list of rings (each a list of (x, y, z)), all the same length. Closed both ends (fan caps)."""
    bm = bmesh.new(); rings = []
    for ring in sections: rings.append([bm.verts.new(p) for p in ring])
    n = len(rings[0])
    for a, b in zip(rings[:-1], rings[1:]):
        for j in range(n): bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / n)
        for j in range(n):
            q = (ring[j], ring[(j + 1) % n], c)
            bm.faces.new(tuple(reversed(q)) if rev else q)
    # rings that shrink to a line (the heel / toe ends) leave coincident vertices: weld them, drop the zero-area faces
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-7, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if mat: me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    return ob


def upper_last(spec, side, NT=50, NA=40, grow=0.0):
    """The upper. grow > 0 builds the same shape that much bigger all round (the accent overlays are cut from it)."""
    sole = spec['sole']; secs = []
    for i in range(NT + 1):
        t = tmap(i / NT)
        y = Y0 - grow + (LEN + 2 * grow) * t; w = (base_w(t, spec['W']) + grow) * end_round(t); cx = center_x(t, side)
        top = spec['top'](t) + grow; base = sole['h'] * 0.55
        if t > 0.8: top = base + (top - base) * math.sqrt(max(0.0, 1 - ((t - 0.8) / 0.2) ** 2)) ** 0.6   # toe rounds down in the side view
        top = max(top, base + 0.004)
        zc, H = (top + base) / 2, (top - base) / 2
        ring = []
        for j in range(NA):
            a = j / NA * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
            x = cx + w * math.copysign(abs(ca) ** 0.7, ca)
            z = zc + H * (math.copysign(abs(sa) ** 0.78, sa) if sa >= 0 else -abs(sa) ** 0.22)
            ring.append((x, y, z + spring_z(t, sole)))
        secs.append(ring)
    return loft('upper', secs)


def sole_h(s, t):   # heel drop + the sidewall wrapping up a little at the heel and the toe
    return s['h'] + s['heel'] * (1 - smooth(0.25, 0.65, t)) + 0.005 * (1 - smooth(0.0, 0.16, t)) + 0.004 * smooth(0.84, 1.0, t)


SOLE_NT = 50


def sole_levels(s, h):
    """Heights (fractions of h) of the sole wall's vertex rows: the tread band and the foxing stripe edges are rows,
    so the colour bands have straight, clean edges."""
    lv = [0.0, min(0.0045 / h, 0.3)]
    if s['foxing']: lv += [min(s['foxing'][0] / h, 0.85), min(s['foxing'][1] / h, 0.9)]
    lv += [0.55, 0.8, 1.0]
    return sorted(set(round(x, 4) for x in lv))


def sole_ring(cx, w, h, z0, s, nb=3, nc=5):
    """One cross-section, a rounded rectangle: bottom (flat) -> bottom corner -> wall rows -> top corner -> top."""
    rb = min(0.0035, w * 0.4); rt = min(h * 0.35 * s['round'] + 0.002, w * 0.5)
    lv = sole_levels(s, h)
    right = []
    for k in range(nb): right.append((w * 0.7 * k / nb, 0.0))
    for k in range(nc + 1):
        a = -math.pi / 2 + math.pi / 2 * k / nc; right.append((w - rb + rb * math.cos(a), rb + rb * math.sin(a)))
    for f in lv[1:-1]:   # (a fixed number of rows: every ring of the loft has the same vertex count)
        right.append((w, min(max(f * h, rb + 2e-4), h - rt - 2e-4)))
    for k in range(nc + 1):
        a = math.pi / 2 * k / nc; right.append((w - rt + rt * math.cos(a), h - rt + rt * math.sin(a)))
    for k in range(1, nb): right.append((w * 0.7 * (1 - k / nb), h))
    right.append((0.0, h))
    ring = right + [(-x, z) for x, z in reversed(right[1:-1])]
    return [(cx + x, z + z0) for x, z in ring]


def sole_unit(spec, side, NT=SOLE_NT):
    s = spec['sole']; secs = []
    for i in range(NT + 1):
        t = tmap(i / NT); y = Y0 - 0.0045 + (LEN + 0.009) * t
        w = (base_w(t, spec['W']) + s['flare']) * end_round(t)   # (the sole is the upper's outline plus the flare, rounded the same)
        cx = center_x(t, side); h = sole_h(s, t)
        secs.append([(x, y, z) for x, z in sole_ring(cx, w, h, spring_z(t, s), s)])
    n = len(secs[0])
    assert all(len(r) == n for r in secs), 'sole rings differ in length'
    ob = loft('sole', secs)
    me = ob.data   # band per face from its centre's height above the sole's base (the wall rows sit on the band edges)
    for p in me.polygons:
        c = p.center; t = min(max((c.y - Y0) / LEN, 0.0), 1.0); zc = c.z - spring_z(t, s)
        if zc < 0.0044: p.material_index = 1
        elif s['foxing'] and s['foxing'][0] - 2e-4 < zc < s['foxing'][1] + 2e-4: p.material_index = 2
    return ob


def boolean(ob, cutter, op, solver='EXACT'):
    md = ob.modifiers.new('b', 'BOOLEAN'); md.operation = op; md.object = cutter; md.solver = solver
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=md.name)


def prism(name, outline, z0, z1):
    """Vertical prism over a closed plan outline [(x, y)]."""
    bm = bmesh.new(); lo = [bm.verts.new((x, y, z0)) for x, y in outline]; hi = [bm.verts.new((x, y, z1)) for x, y in outline]
    n = len(outline)
    for j in range(n): bm.faces.new((lo[j], lo[(j + 1) % n], hi[(j + 1) % n], hi[j]))
    bm.faces.new(list(reversed(lo))); bm.faces.new(hi)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


def side_prism(name, profile, x0, x1):
    """Prism over a side-view outline [(y, z)], extruded across x from x0 to x1."""
    bm = bmesh.new(); a = [bm.verts.new((x0, y, z)) for y, z in profile]; b = [bm.verts.new((x1, y, z)) for y, z in profile]
    n = len(profile)
    for j in range(n): bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


def opening_outline(spec, side, n=72):
    o = spec['open']; ta, tb = o['t0'], o['t1']; pts = []
    for k in range(n):
        a = k / n * 2 * math.pi
        t = (ta + tb) / 2 + (tb - ta) / 2 * math.cos(a)
        # an egg: narrower at the throat
        wk = plan_w(min(max(t, 0.0), 1.0), spec['W']) * o['w'] * (1 - 0.25 * smooth(0.5, 1.0, (t - ta) / (tb - ta)))
        pts.append((center_x(t, side) + wk * math.sin(a) * 1.0, Y0 + LEN * t))
    return pts


def ty(t): return Y0 + LEN * t


def surf_point(ob, y, x, zfrom=0.4):
    """Highest point of `ob` straight below (x, y, zfrom) (ray cast), or None."""
    ok, loc, nrm, idx = ob.ray_cast(Vector((x, y, zfrom)), Vector((0, 0, -1)))
    return (loc, nrm) if ok else (None, None)


def side_hit(ob, y, z, side_sign, cx):
    """Point on the shoe's side at (y, z), cast inward from outside on side `side_sign` (+1 lateral +x)."""
    ok, loc, nrm, idx = ob.ray_cast(Vector((cx + side_sign * 0.2, y, z)), Vector((-side_sign, 0, 0)))
    return (loc, nrm) if ok else (None, None)


def tube_along(name, pts, radius, mat, closed=False, res=6):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = radius; cu.bevel_resolution = 1
    cu.use_fill_caps = True; sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts): sp.points[i].co = (p[0], p[1], p[2], 1)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob)
    o2 = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o2)
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    return o2


def chaikin(pts, it=3, closed=True):
    P = [Vector(p) for p in pts]
    for _ in range(it):
        Q = []; n = len(P)
        for i in range(n if closed else n - 1):
            a, b = P[i], P[(i + 1) % n]; Q += [a.lerp(b, 0.25), a.lerp(b, 0.75)]
        if not closed: Q = [P[0]] + Q + [P[-1]]
        P = Q
    return P


def panel_profiles(kind, spec):
    """Side-view (y, z) outlines for the accent overlays."""
    s = spec['sole']; h = s['h']
    def ellipse(cy, cz, ry, rz, n=40, a0=0, a1=2 * math.pi):
        return [(cy + ry * math.cos(a0 + (a1 - a0) * k / n), cz + rz * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
    if kind == 'toecap':   # the front of the toe box
        y0 = ty(0.80); return [(y0, -0.05)] + [(y0 + 0.012 * math.sin(math.pi * k / 20), h * 0.5 + 0.06 * k / 20) for k in range(21)] + [(ty(1.1), 0.12), (ty(1.1), -0.05)]
    if kind == 'toeguard':   # a drag guard wrapping the toe, low
        return [(ty(0.74), -0.05), (ty(0.74), h + 0.006), (ty(0.86), h + 0.016), (ty(0.95), h + 0.026), (ty(1.1), h + 0.03), (ty(1.1), -0.05)]
    if kind == 'heelwrap':
        return [(ty(-0.1), -0.05), (ty(-0.1), 0.3), (ty(0.08), 0.3), (ty(0.14), h + 0.03), (ty(0.22), h + 0.012), (ty(0.26), -0.05)]
    if kind == 'heelcap':
        return [(ty(-0.1), -0.05), (ty(-0.1), 0.3), (ty(0.05), 0.3), (ty(0.11), h + 0.022), (ty(0.15), -0.05)]
    if kind == 'counter':    # a moulded heel counter, swept up at the back
        return [(ty(-0.1), -0.05), (ty(-0.1), 0.3), (ty(0.06), 0.3), (ty(0.12), h + 0.03), (ty(0.2), h + 0.008), (ty(0.2), -0.05)]
    if kind == 'ankle':      # a padded panel round the ankle of a high-top
        return [(ty(-0.1), 0.115), (ty(0.5), 0.115), (ty(0.5), 0.3), (ty(-0.1), 0.3)]
    if kind == 'wing':       # a support strap from the midfoot sweeping back and up
        P = []
        for k in range(25):
            u = k / 24; P.append((ty(0.66 - 0.36 * u), h + 0.004 + 0.06 * u ** 1.3))
        for k in range(25):
            u = 1 - k / 24; P.append((ty(0.62 - 0.36 * u) - 0.004, h + 0.004 + 0.044 * u ** 1.5))
        return P
    if kind == 'wave':       # a curvy side stripe (skate)
        P = []
        for k in range(41):
            u = k / 40; P.append((ty(0.2 + 0.55 * u), h + 0.022 + 0.012 * math.sin(math.pi * 2 * u) + 0.008 * (1 - u)))
        for k in range(41):
            u = 1 - k / 40; P.append((ty(0.2 + 0.55 * u) + 0.006, h + 0.013 + 0.012 * math.sin(math.pi * 2 * u + 0.4) + 0.006 * (1 - u)))
        return P
    if kind == 'zig':        # bold zig-zag overlay (chunky)
        P = [(ty(0.24), h + 0.002)]
        for k, (u, z) in enumerate([(0.32, 0.05), (0.40, 0.018), (0.50, 0.055), (0.58, 0.02), (0.66, 0.045), (0.74, 0.004)]):
            P.append((ty(u), h + z))
        P += [(ty(0.74), h - 0.004), (ty(0.24), h - 0.004)]
        Q = chaikin([(0, y, z) for y, z in P], 2)
        return [(q.y, q.z) for q in Q]
    if kind in ('retroband', 'retroline'):   # (retro) a bold band from the forefoot sweeping back and up, a thin line under it
        lo, hi = ((0.014, 0.034), (0.056, 0.078)) if kind == 'retroband' else ((0.006, 0.0105), (0.047, 0.0515))
        U = [k / 24 for k in range(25)]
        top = [(ty(0.72 - 0.5 * u) - (0.006 if kind == 'retroband' else 0.0), h + lo[1] + (hi[1] - lo[1]) * u ** 1.15) for u in U]
        bot = [(ty(0.70 - 0.5 * u), h + lo[0] + (hi[0] - lo[0]) * u ** 1.15) for u in reversed(U)]
        return top + bot
    if kind == 'apron':      # a moc-toe apron line on the slip-on
        return ellipse(ty(0.84), h + 0.035, 0.07, 0.03)
    return []


def push_out(me, upper, push):
    """Move every vertex out along the UPPER's surface normal at its nearest point (the overlay's own normals are
    wild along the cut edges and made them lumpy). Lining faces (the inside of the opening) are dropped first, and the
    piece is welded so it can't split open along the heel seam."""
    bm = bmesh.new(); bm.from_mesh(me)
    li = next((i for i, m in enumerate(me.materials) if m and m.name.startswith('ShoeLining')), -1)
    if li >= 0: bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == li], context='FACES')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bm.to_mesh(me); bm.free()
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get(); tree = BVHTree.FromObject(upper, dg)
    for v in me.vertices:
        loc, n, i, d = tree.find_nearest(v.co)
        if n is not None: v.co = v.co + n * push


def make_overlay(spec, side, opening, profile, mat, grow=0.0021, x_range=None):
    """An accent overlay: the upper grown by `grow`, minus the foot opening, intersected with a side-view prism. It is
    its own clean surface 2 mm outside the upper (no vertex pushing), so its edges are exact curves."""
    cx = center_x(0.5, side)
    x0, x1 = x_range or (cx - 0.2, cx + 0.2)
    ov = upper_last(spec, side, NT=40, NA=32, grow=grow)
    inner = upper_last(spec, side, NT=40, NA=32, grow=0.0002)   # hollow it into a thin shell (a solid piece showed its cut faces in the opening)
    boolean(ov, inner, 'DIFFERENCE'); bpy.data.objects.remove(inner)
    boolean(ov, opening, 'DIFFERENCE')
    cut = side_prism('cut', profile, x0, x1)
    boolean(ov, cut, 'INTERSECT'); bpy.data.objects.remove(cut)
    me = ov.data
    bm = bmesh.new(); bm.from_mesh(me)   # drop the opening's walls (the lining is the upper's)
    li = next((i for i, m in enumerate(me.materials) if m and m.name.startswith('ShoeLining')), -1)
    if li >= 0: bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == li], context='FACES')
    bm.to_mesh(me); bm.free()
    if len(me.vertices) == 0: bpy.data.objects.remove(ov); return None
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons: p.use_smooth = True
    return ov


def arch_over(objs, cx, y, zs, n=41, off=0.0035):
    """(v2.25 straps) a path over the foot at y: rays cast in toward (cx, y, zs) from every direction over the top; the
    outermost hit on any of objs (the upper, the tongue) + off, radii smoothed, gaps filled from their neighbours."""
    C = Vector((cx, y, zs)); R = []
    for k in range(n):
        a = -math.pi / 2 + math.pi * k / (n - 1); d = Vector((math.sin(a), 0, math.cos(a))); best = None
        for ob in objs:
            ok, loc, nrm, idx = ob.ray_cast(C + d * 0.25, -d)
            if ok:
                r = (loc - C).length
                if best is None or r > best: best = r
        R.append(best)
    known = [i for i, r in enumerate(R) if r is not None]
    for i in range(n):
        if R[i] is None:
            lo = max((j for j in known if j < i), default=None); hi = min((j for j in known if j > i), default=None)
            R[i] = R[lo] if hi is None else R[hi] if lo is None else R[lo] + (R[hi] - R[lo]) * (i - lo) / (hi - lo)
    for _ in range(3): R = [R[0]] + [max(R[i], (R[i - 1] + 2 * R[i] + R[i + 1]) / 4) for i in range(1, n - 1)] + [R[-1]]
    return [C + Vector((math.sin(-math.pi / 2 + math.pi * k / (n - 1)), 0, math.cos(-math.pi / 2 + math.pi * k / (n - 1)))) * (R[k] + off) for k in range(n)]


def build_foot(key, spec, side, M):
    parts = []
    UP, ACC = M[spec.get('upmat', 'Shoes')], M[spec.get('accmat', 'ShoeAccent')]
    up = upper_last(spec, side); up.data.materials.append(UP)
    sole = sole_unit(spec, side); sole.data.materials.append(M['ShoeSole']); sole.data.materials.append(M['ShoeTread']); sole.data.materials.append(M['ShoeAccent'])
    # opening: a prism over the egg-shaped outline, down to the inner floor; its walls / floor become the lining
    o = spec['open']; outline = opening_outline(spec, side)
    cutter = prism('open', outline, o['floor'], 0.5); cutter.data.materials.append(M['ShoeLining'])
    up.data.materials.append(M['ShoeLining'])
    boolean(up, cutter, 'DIFFERENCE')
    # the collar edge: ray-cast the outline's rim down onto the upper, smooth, sweep a padded tube along it
    rim = []
    for x, y in outline:
        t = (y - Y0) / LEN
        if t > o['t1'] - (o['t1'] - o['t0']) * 0.16: rim.append(None); continue   # (the throat: the tongue is there)
        loc, n = surf_point(up, y, x, 0.5)
        rim.append((x, y, loc.z) if loc is not None else None)
    k0 = next(i for i in range(len(rim)) if rim[i] is None and rim[(i + 1) % len(rim)] is not None)
    rim = [rim[(k0 + 1 + i) % len(rim)] for i in range(len(rim))]
    rim = rim[:next((i for i, p in enumerate(rim) if p is None), len(rim))]
    zs = [p[2] for p in rim]
    for _ in range(4): zs = [zs[0]] + [(zs[i - 1] + 2 * zs[i] + zs[i + 1]) / 4 for i in range(1, len(zs) - 1)] + [zs[-1]]
    rim = chaikin([(p[0], p[1], z) for p, z in zip(rim, zs)], 3, closed=False)
    secs = []
    for i, p in enumerate(rim):
        u = i / (len(rim) - 1); r = o['pad'] * (0.35 + 0.65 * math.sin(math.pi * u) ** 0.35)
        q = rim[min(i + 1, len(rim) - 1)] - rim[max(i - 1, 0)]; q.z = 0; q.normalize()
        outv = Vector((q.y, -q.x, 0))
        secs.append([(p + outv * (r * math.cos(a)) + Vector((0, 0, r * 0.85 * math.sin(a))))[:] for a in np.linspace(0, 2 * math.pi, 10, endpoint=False)])
    pad = loft('collar', secs, UP)
    parts += [up, sole, pad]
    # accent overlays
    for kind, which in spec['panels']:
        prof = panel_profiles(kind, spec)
        if prof:
            ov = make_overlay(spec, side, cutter, prof, ACC)
            if ov: parts.append(ov)
    # tongue: follows the throat's top line, then rises out of the opening with a rounded tip
    if spec.get('tongue'):
        tg = spec['tongue']; path = []
        z0 = spec['top'](tg['t0']) + spring_z(tg['t0'], spec['sole']) - 0.004
        z1 = spec['top'](max(tg['t1'] - 0.12, 0)) + tg['rise']
        for k in range(13):
            u = k / 12; t = tg['t0'] + (tg['t1'] - tg['t0']) * u
            path.append((center_x(t, side), ty(t), z0 + (z1 - z0) * smooth(0.0, 1.0, u) ** 1.2))
        secs = []
        for i, p in enumerate(path):
            u = i / (len(path) - 1); w = tg['w'] / 2 * (1 - 0.1 * u) * (math.sqrt(max(0.0, 1 - ((u - 0.86) / 0.14) ** 2)) if u > 0.86 else 1)
            w = max(w, 0.002); th = 0.003 + 0.0025 * math.sin(math.pi * min(u, 0.9))
            ring = []
            for j in range(20):
                a = j / 20 * 2 * math.pi; ca = math.cos(a)
                ring.append((p[0] + w * math.copysign(abs(ca) ** 0.35, ca), p[1], p[2] + th * math.sin(a) - 0.0006 * abs(ca) * 4))
            secs.append(ring)
        tongue = loft('tongue', secs, UP); parts.append(tongue)
    # laces: arched bars across the eyestay + a bow at the top
    if spec.get('laces'):
        t0, t1, n = spec['laces']; bars = []
        for k in range(n):
            t = t1 - (t1 - t0) * k / (n - 1); y = ty(t); cx = center_x(t, side); w = plan_w(t, spec['W']) * 0.42
            pL, _ = surf_point(up, y, cx - w); pR, _ = surf_point(up, y, cx + w); pC, _ = surf_point(up, y, cx)
            if pL is None or pR is None or pC is None: continue
            zc = max(pC.z, pL.z, pR.z) + 0.0035
            pts = [(cx - w, y, pL.z + 0.001), (cx - w * 0.5, y + 0.002, zc), (cx + w * 0.5, y - 0.002, zc), (cx + w, y, pR.z + 0.001)]
            bars.append(tube_along('lace', [(p.x, p.y, p.z) for p in chaikin(pts, 2, closed=False)], 0.0021, M['Strings']))
            for px, pz in ((cx - w, pL.z), (cx + w, pR.z)):   # eyelets
                ring = [(px + 0.0032 * math.cos(a), y + 0.0032 * math.sin(a), pz + 0.0006) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]
                bars.append(tube_along('eyelet', ring, 0.0009, M['ShoeAccent'], closed=True))
        # bow at the last (top) bar: two flat loops and two ends lying forward over the laces
        t = t0; y = ty(t); cx = center_x(t, side); pC, _ = surf_point(up, y, cx)
        if pC is not None:
            z = pC.z + 0.0055
            for sgn in (-1, 1):
                loop = [(cx + sgn * 0.0085 * (1 - math.cos(f)), y + 0.0048 * math.sin(f) * sgn, z + 0.0012 * (1 - math.cos(f))) for f in np.linspace(0, 2 * math.pi, 24)]
                bars.append(tube_along('bow', loop, 0.0019, M['Strings']))
                end = [(cx, y, z - 0.0005), (cx + sgn * 0.004, y + 0.008, z - 0.0015), (cx + sgn * 0.007, y + 0.018, z - 0.003)]
                bars.append(tube_along('lace_end', [(p.x, p.y, p.z) for p in chaikin(end, 2, closed=False)], 0.0018, M['Strings']))
            knot = [(cx + 0.0025 * math.cos(a), y + 0.0025 * math.sin(a), z) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]
            bars.append(tube_along('knot', knot, 0.0022, M['Strings'], closed=True))
        parts += bars
    # elastic gores (slip-on): V-shaped panels at the throat sides
    if spec.get('gores'):
        for sgn in (-1, 1):
            t = 0.42; y = ty(t); cx = center_x(t, side); w = plan_w(t, spec['W'])
            prof = [(ty(0.36), spec['top'](0.36) + 0.02), (ty(0.48), spec['top'](0.48) + 0.02), (ty(0.42), spec['sole']['h'] + 0.03)]
            ov = make_overlay(spec, side, cutter, prof, M['ShoeAccent'], grow=0.0013, x_range=(cx, cx + 0.2) if sgn > 0 else (cx - 0.2, cx))
            if ov: parts.append(ov)
    # ankle strap (high-top): a band across the front of the ankle, over the tongue, with a rivet at each end
    if spec.get('strap'):
        ta, tb, zz = 0.2, 0.37, 0.132; cy = ty(ta); ry = ty(tb) - ty(ta); cxa = center_x(ta, side); wa = plan_w(ta, spec['W']) * 1.06
        path = []
        for k in range(33):
            ang = (-1 + 2 * k / 32) * math.pi / 2
            path.append(Vector((cxa + math.sin(ang) * wa, cy + math.cos(ang) * ry, zz + 0.006 * math.cos(ang))))
        secs = []
        for i, p in enumerate(path):
            ang = (-1 + 2 * i / 32) * math.pi / 2; r = Vector((math.sin(ang), math.cos(ang), 0))
            ring = []
            for j in range(12):
                a = j / 12 * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
                q = p + r * (0.0018 * math.copysign(abs(ca) ** 0.5, ca)) + Vector((0, 0, 0.0085 * math.copysign(abs(sa) ** 0.5, sa)))
                ring.append(q[:])
            secs.append(ring)
        parts.append(loft('strap', secs, M['ShoeAccent']))
        for p in (path[0], path[-1]):
            ring = [(p.x + 0.0035 * math.cos(a) * 0, p.y + 0.0035 * math.cos(a), p.z + 0.0035 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]
            rv = Vector((1 if p.x > cxa else -1, 0, 0)) * 0.002
            parts.append(loft('rivet', [[(q[0] + rv.x * k, q[1], q[2]) for q in ring] for k in (0.0, 1.2)], M['Strings']))
    # v2.25 instep straps (strap court): flat bands over the tongue from sole to sole, a pull tab on the outer end
    for t, hw in spec.get('straps') or []:
        y = ty(t); cx = center_x(t, side); zs = spec['sole']['h'] + 0.012
        objs = [up] + [o for o in parts if o.name.startswith('tongue')]
        path = arch_over(objs, cx, y, zs, off=0.0032)
        secs = []
        for i, p in enumerate(path):
            nrm = (p - Vector((cx, y, zs))).normalized(); Y = Vector((0, 1, 0)); ring = []
            for j in range(14):
                a = j / 14 * 2 * math.pi; ca, sa = math.cos(a), math.sin(a)
                ring.append((p + nrm * (0.0017 * math.copysign(abs(ca) ** 0.5, ca)) + Y * (hw * math.copysign(abs(sa) ** 0.4, sa)))[:])
            secs.append(ring)
        parts.append(loft('strap', secs, ACC))
        e = path[-1] if side > 0 else path[0]   # (the outer side's end: a little rounded pull tab sticking out)
        o = Vector((side, 0, 0)) * 0.006
        tab = [[(q[0] + o.x * k, q[1], q[2] - 0.004 * k) for q in [(e.x + 0.0016 * math.cos(a), e.y + hw * 0.8 * math.sin(a) * (1 - 0.3 * k), e.z) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]] for k in (0.0, 0.6, 1.0)]
        parts.append(loft('strap_tab', tab, ACC))
    # heel pull tab
    if spec.get('pull'):
        t = 0.0; y = Y0 - 0.002; cx = center_x(0.02, side)
        loc, n = surf_point(up, Y0 + 0.004, cx, 0.5)
        ztop = (loc.z if loc is not None else spec['top'](0)) + 0.002
        loop = [(cx, y + 0.004, ztop - 0.016), (cx, y - 0.004, ztop - 0.012), (cx, y - 0.006, ztop + 0.004), (cx, y - 0.002, ztop + 0.012), (cx, y + 0.006, ztop + 0.008)]
        secs = []
        for p in chaikin(loop, 2, closed=False):
            secs.append([(p.x + 0.007 * math.copysign(abs(math.cos(a)) ** 0.3, math.cos(a)), p.y + 0.0012 * math.sin(a), p.z) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)])
        parts.append(loft('pull', secs, M['ShoeAccent']))
    bpy.data.objects.remove(cutter)
    return parts


def materials():
    """Plain PBR materials (the game sets the colours per look). No normal maps: the original shoe's map is laid out for
    its own UVs and showed as a quilt here."""
    def mat(name, col, rough):
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = col + (1,); b.inputs['Roughness'].default_value = rough
        for n in list(m.node_tree.nodes):
            if n.type in ('TEX_IMAGE', 'NORMAL_MAP'): m.node_tree.nodes.remove(n)
        return m
    if not bpy.data.materials.get('Shoes'): raise SystemExit('open blender/athlete.blend first')
    return {'Shoes': mat('Shoes_up', (0.92, 0.92, 0.93), 0.7), 'ShoeAccent': mat('ShoeAccent', (0.1, 0.3, 0.9), 0.6),
            'ShoeSole': mat('ShoeSole_x', (0.97, 0.97, 0.96), 0.8), 'ShoeTread': mat('ShoeTread_x', (0.12, 0.12, 0.12), 0.9),
            'Strings': mat('Strings_x', (0.95, 0.95, 0.95), 0.8), 'ShoeLining': mat('ShoeLining', (0.1, 0.1, 0.11), 0.9),
            # v2.25: fabric uppers (the game makes them fully matte with a soft sheen)
            'ShoesSuede': mat('Shoes_suede', (0.92, 0.92, 0.93), 0.95), 'AccentSuede': mat('ShoeAccent_suede', (0.1, 0.3, 0.9), 0.95),
            'ShoesKnit': mat('Shoes_knit', (0.92, 0.92, 0.93), 0.95)}


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    ob = objs[0]; ob.name = name; ob.data.name = name
    # merge duplicate material slots by name
    return ob


def skin_like(ob, src, rig, high=False):
    """Copy the original shoe's vertex weights (nearest face) and its body-type shape keys (nearest vertex)."""
    for n in [g.name for g in src.vertex_groups]: ob.vertex_groups.new(name=n)
    md = ob.modifiers.new('dt', 'DATA_TRANSFER'); md.object = src; md.use_vert_data = True
    md.data_types_verts = {'VGROUP_WEIGHTS'}; md.vert_mapping = 'POLYINTERP_NEAREST'
    md.layers_vgroup_select_src = 'ALL'; md.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier=md.name)
    if high:   # up a high-top's collar the shin takes over (the ankle bends inside it)
        for v in ob.data.vertices:
            k = smooth(0.1, 0.17, v.co.z) * 0.85
            if k <= 0: continue
            sideR = v.co.x > 0
            groups = {ob.vertex_groups[g.group].name: g for g in v.groups}
            tot = 0
            for nm, g in groups.items(): g.weight *= (1 - k); tot += g.weight
            ob.vertex_groups['shin.' + ('R' if sideR else 'L')].add([v.index], k, 'ADD')
    # (no body-type shape keys: on the original shoes they only shrink a slim body's shoe ~4 mm and do nothing for the
    # others; a shoe 4 mm roomier can't clip, and the keys tripled the file)
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = rig
    ob.parent = rig


def uv_project(ob):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def main():
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    src = bpy.data.objects['Shoes']
    M = materials()
    out = []
    for key, spec in MODELS.items():
        if ONLY and key != ONLY: continue
        parts = []
        for side in (1, -1): parts += build_foot(key, spec, side, M)
        ob = join(parts, 'Shoes_' + key)
        # weld coincident verts of each piece, normals out
        bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-7, edges=bm.edges); bm.to_mesh(ob.data); bm.free()
        while ob.data.uv_layers: ob.data.uv_layers.remove(ob.data.uv_layers[0])   # (no textures: UV seams only split vertices)
        skin_like(ob, src, rig, high=key == 'hightop' or spec.get('high', False))
        out.append(ob)
        print('SHOE', key, len(ob.data.vertices), 'verts', [m.name for m in ob.data.materials])
    if PREVIEW:
        hide = [o for o in bpy.data.objects if o.type == 'MESH' and o not in out]
        for o in hide: o.hide_render = True
        for ob in out:
            for o in out: o.hide_render = o is not ob
            ob.location.x = 0
            pb_lib.preview('shoes_' + ob.name[6:] + '_side.png', target=(0.103, 0.06, 0.08), dist=0.62, yaw=95, pitch=8, lens=50, res=(900, 600))
            pb_lib.preview('shoes_' + ob.name[6:] + '_34.png', target=(0.06, 0.06, 0.08), dist=0.72, yaw=40, pitch=24, lens=50, res=(900, 600))
            pb_lib.preview('shoes_' + ob.name[6:] + '_back.png', target=(0.06, 0.0, 0.07), dist=0.6, yaw=200, pitch=30, lens=50, res=(900, 600))
    if not ONLY:
        pb_lib.export_glb('shoes.glb', [rig] + out)


main()
