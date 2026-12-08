"""Map environments: Tournament Stadium, City Rooftop, Park, Beach, Indoor Gym.

Built in the user's open Blender (in a separate scene 'PB_Build') through the MCP connection, or
headlessly:  Blender --background --python blender/build_maps.py
Each map exports assets/models/map_<id>.glb (surroundings; the court itself is court.glb) and
assets/hdri/sky_<id>.hdr (an equirect sky rendered with Blender's physical sky, plus clouds/stars).
Things the game animates or draws live are marked with names / extras:
  Jumbotron* (live score), AdBoard* / Banner* (LED ads), Ocean (water shader), extras 'crowd'
  (seat positions), 'bulbs' (string-light positions), 'birds' (flight area), 'flags'.
"""
import sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from mathutils import Vector
from pb_lib import *

HW, HL = 3.048, 6.706
AW, AL = HW + 3.0, HL + 4.0          # apron half sizes (court.glb)
HDRI = os.path.join(ROOT, 'assets', 'hdri'); os.makedirs(HDRI, exist_ok=True)
R = np.random.default_rng(11)
LIVE = 'PB_LIVE' in globals() or bpy.context.window_manager.windows[:] and not bpy.app.background


def alive(lst):
    out = []
    for o in lst:
        try:
            o.name; out.append(o)
        except ReferenceError:
            pass
    return out


def pick(lst, mat):
    return [o for o in alive(lst) if o.type == 'MESH' and o.data.materials and o.data.materials[0] == mat]


def coll(name):
    c = bpy.data.collections.get(name)
    if c:   # rebuilding: start clean
        for o in list(c.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    c = c or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(c)
    c.hide_viewport = False; c.hide_render = False; c.hide_select = False
    lc = bpy.context.view_layer.layer_collection.children.get(c.name)
    if lc: lc.exclude = False; lc.hide_viewport = False
    return c


def put(ob, c):
    for u in list(ob.users_collection):
        u.objects.unlink(ob)
    c.objects.link(ob)
    return ob


def box(name, size, loc, mat, c, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        md = o.modifiers.new('b', 'BEVEL'); md.width = bevel; md.segments = 2; apply_modifiers(o)
    o.data.materials.append(mat); return put(o, c)


def cyl(name, r, h, loc, mat, c, verts=16, rot=(0, 0, 0), r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.data.materials.append(mat); o.data.shade_smooth(); return put(o, c)


def plane_uv(name, w, d, loc, mat, c, uv_scale=1.0, z=0.0):
    hw, hd = w / 2, d / 2
    o = mesh_object(name, [(-hw, -hd, z), (hw, -hd, z), (hw, hd, z), (-hw, hd, z)], [(0, 1, 2, 3)],
                    uvs=[(0, 0), (w * uv_scale, 0), (w * uv_scale, d * uv_scale), (0, d * uv_scale)], mat=mat, smooth=False)
    o.location = loc; return put(o, c)


def box_uv(o, scale=1.0):
    """World-space box projection UVs (textures stay the same size on every object)."""
    m = o.data; uvl = (m.uv_layers.get('UVMap') or m.uv_layers.new(name='UVMap')).data
    mw = o.matrix_world
    for poly in m.polygons:
        n = poly.normal; ax = max(range(3), key=lambda i: abs(n[i])); a, b = [(1, 2), (0, 2), (0, 1)][ax]
        for li in poly.loop_indices:
            p = mw @ m.vertices[m.loops[li].vertex_index].co
            uvl[li].uv = (p[a] * scale, p[b] * scale)


def join(objs, name):
    objs = alive(objs)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); objs[0].name = name; return objs[0]


# ======================================================================= textures (numpy, 512-1024)
def tex_concrete(name, tint=0.62, S=512):
    n = fbm(S, S, 6, 8, seed=hash(name) % 997); g = fbm(S, S, 3, 2, seed=3)
    c = make_image(name + '_c', np.stack([tint + (n - 0.5) * 0.12 + (g - 0.5) * 0.08] * 3, -1))
    nm = make_image(name + '_n', height_to_normal(n, 1.2), non_color=True)
    return c, nm


# ---- photoreal Poly Haven assets (CC0, polyhaven.com), prepared by blender/import_trees.py + import_skies.py
PH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'polyhaven')


def ph_image(name, non_color=False):
    im = bpy.data.images.load(os.path.join(PH, name), check_existing=True)
    if non_color: im.colorspace_settings.name = 'Non-Color'
    return im


def ph_trees():
    """Append the cut-down Poly Haven trees -> {1: [trunk, leaves], 2: [...]} (not linked to any scene)."""
    with bpy.data.libraries.load(os.path.join(PH, 'trees.blend'), link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n.startswith('PHTree')]
    out = {}
    for o in dst.objects: out.setdefault(int(o.name[6]), []).append(o)
    return out


def ph_props(fname='props.blend'):
    """Append the cut-down Poly Haven props (blender/import_props.py; 'park_props.blend' = the v2.23.7 park set)
    -> {name: object} (not linked)."""
    with bpy.data.libraries.load(os.path.join(PH, fname), link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n.startswith('PHProp_')]
    return {o.name: o for o in dst.objects}


def place_props(c, protos, spots):
    """spots: [(prototype name, (x, y, z), facing (dx, dy) or angle in degrees)]. Copies share the mesh
    (the game instances them). Props face -Y as modelled; a facing vector turns that side toward it."""
    for i, (nm, (x, y, z), face) in enumerate(spots):
        o = protos[nm].copy(); o.name = '%s.%02d' % (nm, i); c.objects.link(o)
        o.location = (x, y, z)
        o.rotation_euler = (0, 0, math.atan2(face[0], -face[1]) if isinstance(face, tuple) else math.radians(face))


def stadium_props(c):
    """v1.4: photoreal courtside dressing - player benches with ball crates and water jugs either side of the
    referee chair, line-judge chairs in the corners, potted plants and bins along the walkway behind the boards."""
    P = ph_props()
    S = []
    bx = AW - 0.45                                       # inside the ad boards, clear of the players' run-off
    for sy in (1, -1):
        S += [('PHProp_Bench', (bx, sy * 2.3, 0), (1, 0)),          # this model's seat side is +Y: -Y (its back) away from the court
              ('PHProp_Crate', (bx + 0.05, sy * 3.25, 0), -90 + sy * 8),
              ('PHProp_Jug', (bx + 0.05, sy * 3.25, 0.26), 20 * sy),
              ('PHProp_Jug', (bx + 0.1, sy * 1.45, 0), -30 * sy)]
    for sx in (1, -1):                                   # line judges at the corners
        for sy in (1, -1):
            S.append(('PHProp_Chair', (sx * (AW - 0.5), sy * (HL + 2.7), 0), (-sx, 0)))
    wx, wy = AW + 1.95, AL + 1.9                         # walkway between the ad boards and the stands
    for k, y in enumerate((-6.0, 0.0, 6.0)):
        for sx in (1, -1):
            S.append(('PHProp_Plant%d' % (1 + (k + (sx > 0)) % 2), (sx * wx, y, 0), (k * 47 + sx * 30) % 360))
    for k, x in enumerate((-3.0, 3.0)):
        for sy in (1, -1):
            S.append(('PHProp_Plant%d' % (1 + (k + (sy > 0)) % 2), (x, sy * wy, 0), (k * 61 + sy * 20) % 360))
    for sx in (1, -1):
        for sy in (1, -1):
            S.append(('PHProp_TrashCan', (sx * wx, sy * (wy - 0.2), 0), (sx * 25 + sy * 70) % 360))
    place_props(c, P, S)
    for o in P.values(): bpy.data.objects.remove(o)       # the unlinked prototypes
    print('stadium props', len(S))


def tex_grass(S=1024):
    n = fbm(S, S, 6, 32, seed=21); m = fbm(S, S, 4, 4, seed=22)
    g = np.stack([0.15 + 0.09 * n + 0.05 * m, 0.34 + 0.15 * n + 0.08 * m, 0.1 + 0.05 * n], -1)
    return make_image('grass_c', g), make_image('grass_n', height_to_normal(n, 2.5), non_color=True)


def tex_sand(S=1024):
    n = fbm(S, S, 6, 48, seed=31); y = np.mgrid[0:S, 0:S][0] / S
    rip = np.sin((y * 40 + fbm(S, S, 3, 3, seed=32) * 6) * np.pi) * 0.5 + 0.5
    h = n * 0.5 + rip * 0.5
    c = np.stack([0.86 + 0.08 * n, 0.76 + 0.08 * n, 0.58 + 0.06 * n], -1)
    return make_image('sand_c', c), make_image('sand_n', height_to_normal(h, 1.5), non_color=True)


def tex_planks(name, base=(0.62, 0.42, 0.24), S=1024, rows=8, varnish=True):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    row = np.floor(y * rows); off = (row * 0.37) % 1.0
    seam_y = (np.abs((y * rows) % 1.0 - 0.0) < 0.02) | (np.abs((y * rows) % 1.0 - 1.0) < 0.02)
    seam_x = np.abs(((x + off) * 2.0) % 1.0) < 0.006
    grain = fbm(S, S, 5, 6, seed=hash(name) % 997)
    streak = np.sin((y * rows * 18 + grain * 8) * np.pi) * 0.5 + 0.5
    var = (np.sin(row * 12.9898) * 43758.5453) % 1.0
    lum = 0.85 + 0.15 * streak * 0.6 + (var - 0.5) * 0.18 - (seam_x | seam_y) * 0.4
    c = np.stack([base[0] * lum, base[1] * lum, base[2] * lum], -1)
    h = streak * 0.3 - (seam_x | seam_y) * 1.0
    return make_image(name + '_c', np.clip(c, 0, 1)), make_image(name + '_n', height_to_normal(h, 1.4), non_color=True)


def tex_windows(name, S=512, lit=0.35, warm=True):
    """Building facade: window grid, random lit windows (emissive)."""
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    cx, cy = (x * 16) % 1.0, (y * 24) % 1.0
    win = (cx > 0.18) & (cx < 0.82) & (cy > 0.22) & (cy < 0.8)
    cell = (np.floor(x * 16) * 31 + np.floor(y * 24) * 17)
    rnd = (np.sin(cell * 12.9898) * 43758.5453) % 1.0
    on = win & (rnd < lit)
    wall = 0.16 + 0.05 * fbm(S, S, 4, 8, seed=hash(name) % 97)
    col = np.stack([wall, wall, wall * 1.08], -1)
    glass = np.stack([0.08, 0.1, 0.13], -1) * np.ones_like(col)
    lightc = np.array([1.0, 0.78, 0.45] if warm else [0.75, 0.85, 1.0])
    out = np.where(win[..., None], glass, col)
    out = np.where(on[..., None], lightc * (0.75 + 0.25 * rnd[..., None]), out)
    emis = np.where(on[..., None], lightc * (0.75 + 0.25 * rnd[..., None]), 0.0)
    return make_image(name + '_c', out), make_image(name + '_e', emis)


def tex_stripes(name, cols, n=8, S=256, vertical=True):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    k = np.floor((x if vertical else y) * n).astype(int) % len(cols)
    c = np.array(cols)[k]
    return make_image(name, c)


def tex_chainlink(S=256):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    a = np.abs(((x + y) * 8) % 1.0 - 0.5) < 0.06
    b = np.abs(((x - y) * 8) % 1.0 - 0.5) < 0.06
    wire = (a | b).astype(np.float32)
    rgba = np.stack([0.55 * wire + 0.0, 0.58 * wire, 0.6 * wire, wire], -1)
    return make_image('chainlink_c', rgba)


def emissive_mat(name, color, strength):
    return material(name, color=color, rough=0.4, emissive=(color, strength))


# ======================================================================= sky: physical sky render -> .hdr
def bake_sky(map_id, sun_elev_deg, sun_rot_deg, strength=1.0, clouds=0.0, stars=0.0, night=False, tint=(1, 1, 1)):
    sc = bpy.context.scene
    old_engine, old_cam, old_world = sc.render.engine, sc.camera, sc.world
    w = bpy.data.worlds.new('sky_' + map_id); sc.world = w
    nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    if night:
        tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(tc.outputs['Generated'], sep.inputs[0])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = (0.035, 0.05, 0.11, 1); ramp.color_ramp.elements[1].color = (0.004, 0.006, 0.02, 1)
        ramp.color_ramp.elements[0].position = 0.5; ramp.color_ramp.elements[1].position = 0.75
        nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs['Color'])
        bg.inputs['Strength'].default_value = 1.0
    else:
        sky = nt.nodes.new('ShaderNodeTexSky')
        try: sky.sky_type = 'NISHITA'
        except Exception: pass
        for attr, val in (('sun_elevation', math.radians(sun_elev_deg)), ('sun_rotation', math.radians(sun_rot_deg)),
                          ('altitude', 200.0), ('air_density', 1.2), ('dust_density', 1.6 if sun_elev_deg < 10 else 0.8)):
            try: setattr(sky, attr, val)
            except Exception: pass
        nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
        bg.inputs['Strength'].default_value = strength
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    cam = bpy.data.cameras.new('skycam'); cam.type = 'PANO'
    try: cam.panorama_type = 'EQUIRECTANGULAR'
    except Exception: cam.cycles.panorama_type = 'EQUIRECTANGULAR'
    co = bpy.data.objects.new('skycam', cam); sc.collection.objects.link(co)
    co.rotation_euler = (math.radians(90), 0, 0); co.location = (0, 0, 2)
    hidden = [o for o in sc.objects if o.type in ('MESH', 'CURVE', 'FONT', 'EMPTY') and not o.hide_render]
    for o in hidden: o.hide_render = True
    sc.camera = co
    try: sc.render.engine = 'CYCLES'
    except TypeError: pass
    sc.cycles.samples = 8; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1024, 512, 100
    sc.render.image_settings.file_format = 'HDR'
    path = os.path.join(HDRI, 'sky_%s.hdr' % map_id)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    # clouds / stars painted on top (equirect, upper hemisphere)
    img = bpy.data.images.load(path); W, H = img.size
    px = np.array(img.pixels[:], np.float32).reshape(H, W, 4)
    v = (np.arange(H) + 0.5) / H                       # 0 bottom .. 1 top
    elev = (v - 0.5) * np.pi
    if clouds > 0:
        cl = fbm(H, W, 6, 4, seed=hash(map_id) % 997)
        cl = np.clip((cl - (0.62 - clouds * 0.25)) * 3.0, 0, 1) * np.clip(np.sin(elev) * 4, 0, 1)[:, None]
        sunlit = np.array([1.0, 0.9, 0.78]) if sun_elev_deg < 12 else np.array([1.0, 1.0, 1.0])
        cc = sunlit * (0.6 + 0.6 * strength) * (1.2 if sun_elev_deg < 12 else 1.0)
        px[..., :3] = px[..., :3] * (1 - cl[..., None] * 0.85) + cc * cl[..., None] * 0.85 * (0.7 + 0.3 * fbm(H, W, 3, 8, seed=5)[..., None])
    if stars > 0:
        st = (R.random((H, W)) > 1 - stars * 0.002).astype(np.float32) * R.random((H, W)) * 3.0
        st *= (elev > 0.05)[:, None]
        px[..., :3] += st[..., None]
    px[..., :3] *= np.array(tint)
    img.pixels.foreach_set(px.ravel()); img.filepath_raw = path; img.file_format = 'HDR'; img.save()
    bpy.data.images.remove(img)
    for o in hidden: o.hide_render = False
    bpy.data.objects.remove(co); sc.camera = old_cam
    try: sc.render.engine = old_engine
    except TypeError: pass
    sc.world = old_world or w
    print('sky', map_id, os.path.getsize(path) // 1024, 'KB')
    return path


def ad_board(name, w, h, loc, rot, mat, c, depth=0.12):
    b = box(name, (w, depth, h), loc, mat, c, rot=(0, 0, rot))
    uv = b.data.uv_layers.new(name='UVMap').data
    for poly in b.data.polygons:
        for li in poly.loop_indices:
            co = b.data.vertices[b.data.loops[li].vertex_index].co
            uv[li].uv = ((co.x / w) + 0.5, (co.z / h) + 0.5)
    return b


def extras_empty(name, data, c):
    e = bpy.data.objects.new(name, None); c.objects.link(e)
    for k, v in data.items():
        e[k] = json.dumps(v) if not isinstance(v, (int, float, str)) else v
    return e


def export_map(map_id, c):
    # v2.22: bake the ambient-occlusion lightmap first (adds the 2nd UV the game reads; PB_LIGHTMAP=0 skips it)
    if os.environ.get('PB_LIGHTMAP', '1') != '0':
        import bake_lightmap
        bake_lightmap.bake(c, map_id, os.path.join(ROOT, 'assets', 'lightmaps'), int(os.environ.get('PB_LIGHTMAP_RES', '4096')))
    objs = list(c.all_objects)
    path = os.path.join(MODELS, 'map_%s.glb' % map_id)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='WEBP',
                              export_image_quality=80, export_yup=True, export_apply=True, export_extras=True,
                              export_materials='EXPORT', export_animations=False, export_draco_mesh_compression_enable=False)
    tris = sum(len(p.vertices) - 2 for o in objs if o.type == 'MESH' for p in o.data.polygons)
    print('map', map_id, os.path.getsize(path) // 1024, 'KB', tris, 'tris')


# ======================================================================= the maps
def surround_fence(c, mat_post, mat_link, h=3.0, inset=0.3):
    """Chain-link fence around the apron."""
    parts = []
    X, Z = AW - inset, AL - inset
    for (x0, y0, x1, y1) in ((-X, -Z, X, -Z), (X, -Z, X, Z), (X, Z, -X, Z), (-X, Z, -X, -Z)):
        L = math.hypot(x1 - x0, y1 - y0); n = max(1, int(L / 3))
        for i in range(n + 1):
            t = i / n; parts.append(cyl('post', 0.04, h, (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, h / 2), mat_post, c, 8))
        ang = math.atan2(y1 - y0, x1 - x0)
        p = plane_uv('fence', L, h, ((x0 + x1) / 2, (y0 + y1) / 2, h / 2), mat_link, c, uv_scale=0.5)
        p.rotation_euler = (math.radians(90), 0, ang)
    rails = [cyl('rail', 0.03, 2 * X, (0, s * Z, h), mat_post, c, 8, rot=(0, math.radians(90), 0)) for s in (1, -1)]
    rails += [cyl('rail', 0.03, 2 * Z, (s * X, 0, h), mat_post, c, 8, rot=(math.radians(90), 0, 0)) for s in (1, -1)]
    posts = join([p for p in c.objects if p.name.startswith('post')] + rails, 'FencePosts')
    return posts


def build_stadium():
    c = coll('map_stadium')
    cc, cn = tex_concrete('stad_concrete', 0.5)
    M_conc = material('StadConcrete', base_tex=cc, normal_tex=cn, rough=0.85)
    seat = tex_stripes('seat_c', [(0.08, 0.32, 0.62), (0.07, 0.29, 0.58)], n=16)
    M_seat = material('Seats', base_tex=seat, rough=0.45)
    M_steel = material('Steel', color=(0.35, 0.37, 0.4), rough=0.35, metal=0.9)
    M_dark = material('DarkPanel', color=(0.03, 0.035, 0.04), rough=0.5)
    M_light = emissive_mat('FloodLight', (1.0, 0.96, 0.88), 12.0)
    M_screen = emissive_mat('Jumbotron', (0.2, 0.25, 0.3), 1.5)
    M_board = emissive_mat('AdBoard', (0.9, 0.9, 0.9), 2.0)
    M_chair = material('RefChair', color=(0.85, 0.85, 0.86), rough=0.5)
    floor = plane_uv('StadiumFloor', 90, 90, (0, 0, -0.03), M_conc, c, uv_scale=0.25)
    # ad boards around the apron (LED ads drawn live by the game)
    for i, (x, y, w, rot) in enumerate([(0, AL + 0.6, 2 * AW, 0), (0, -AL - 0.6, 2 * AW, math.pi), (AW + 0.6, 0, 2 * AL, -math.pi / 2), (-AW - 0.6, 0, 2 * AL, math.pi / 2)]):
        b = box('AdBoard_%d' % i, (w, 0.12, 0.9), (x, y, 0.45), M_board, c, rot=(0, 0, rot))
        b.data.materials.clear(); b.data.materials.append(M_board)
        uv = b.data.uv_layers.new(name='UVMap').data
        for poly in b.data.polygons:
            for li in poly.loop_indices:
                co = b.data.vertices[b.data.loops[li].vertex_index].co
                uv[li].uv = ((co.x / w) + 0.5, (co.z / 0.9) + 0.5)
    # tiered stands on all four sides, seat positions for the animated crowd
    seats = []
    rows, rise, depth = 14, 0.42, 0.85
    stands = []
    for side in range(4):
        long_side = side in (0, 1)
        dist = (AW + 3.5) if long_side else (AL + 3.5)
        # long stands run the full length (covering the corners); end stands fill the gap between them
        span = 2 * (AL + 3.5 + rows * depth) if long_side else 2 * (AW + 3.5)
        sgn = 1 if side in (0, 2) else -1
        for r in range(rows):
            d = dist + r * depth; z = 0.5 + r * rise
            if long_side:
                stands.append(box('step', (depth, span, rise), (sgn * (d + depth / 2), 0, z - rise / 2), M_conc, c))
                stands.append(box('seatrow', (0.35, span, 0.12), (sgn * (d + 0.32), 0, z + 0.06), M_seat, c))
                for k in range(int(span / 0.55)):
                    seats.append((round(sgn * (d + 0.3), 3), round(-span / 2 + 0.3 + k * 0.55, 3), round(z + 0.1, 3), side))
            else:
                stands.append(box('step', (span, depth, rise), (0, sgn * (d + depth / 2), z - rise / 2), M_conc, c))
                stands.append(box('seatrow', (span, 0.35, 0.12), (0, sgn * (d + 0.32), z + 0.06), M_seat, c))
                for k in range(int(span / 0.55)):
                    seats.append((round(-span / 2 + 0.3 + k * 0.55, 3), round(sgn * (d + 0.3), 3), round(z + 0.1, 3), side))
    st_c = join([o for o in alive(stands) if o.name.startswith('step')], 'Stands'); box_uv(st_c, 0.25)
    join([o for o in c.objects if o.name.startswith('seatrow')], 'SeatRows')
    # back walls + roof canopy ring
    top = 0.5 + rows * rise
    for side in range(4):
        long_side = side in (0, 1); sgn = 1 if side in (0, 2) else -1
        d = (AW if long_side else AL) + 3.5 + rows * depth + 0.3
        if long_side: box('backwall', (0.4, 2 * (AL + 3.5 + rows * depth) + 1, 3), (sgn * d, 0, top + 1.0), M_conc, c)
        else: box('backwall', (2 * (AW + 3.5) + 1, 0.4, 3), (0, sgn * d, top + 1.0), M_conc, c)
        # roof canopy over the upper tiers
        if long_side:
            box('canopy', (8.0, 2 * (AL + 3.5 + rows * depth) + 2, 0.35), (sgn * (d - 3.6), 0, top + 6.5), M_dark, c)
            for k in range(-4, 5): box('canopybeam', (0.3, 0.3, 6.5), (sgn * d, k * 4.2, top + 3.2), M_steel, c)
        else:
            box('canopy', (2 * (AW + 3.5) + 2, 8.0, 0.35), (0, sgn * (d - 3.6), top + 6.5), M_dark, c)
        # LED ribbon boards along the front of the middle tier
        rz = 0.5 + 7 * rise + 0.25
        if long_side: ad_board('AdBoard_rib%d' % side, 2 * (AL + 3.5 + rows * depth) - 2, 0.42, (sgn * ((AW + 3.5) + 7 * depth - 0.05), 0, rz), math.pi / 2 * sgn, M_board, c, 0.08)
        else: ad_board('AdBoard_rib%d' % side, 2 * (AW + 3.5) - 1, 0.42, (0, sgn * ((AL + 3.5) + 7 * depth - 0.05), rz), 0 if sgn > 0 else math.pi, M_board, c, 0.08)
    join([o for o in c.objects if o.name.startswith('backwall')], 'BackWalls')
    join([o for o in c.objects if o.name.startswith('canopy')], 'Canopy')
    # floodlight towers at the corners
    for sx in (1, -1):
        for sy in (1, -1):
            x, y = sx * (AW + 3.5 + rows * depth + 1.5), sy * (AL + 3.5 + rows * depth + 1.5)
            cyl('tower', 0.35, 22, (x, y, 11), M_steel, c, 12, r2=0.22)
            box('bank', (3.2, 0.5, 2.2), (x * 0.985, y * 0.985, 22.5), M_dark, c, rot=(math.radians(-35 * sy), 0, math.radians(0)))
            for i in range(3):
                for j in range(2):
                    box('lamp', (0.85, 0.12, 0.85), (x * 0.985 + (i - 1) * 1.0, y * 0.985 - sy * 0.3, 22.0 + j * 1.0), M_light, c)
    join([o for o in c.objects if o.name.startswith(('tower', 'bank'))], 'Towers')
    join([o for o in c.objects if o.name.startswith('lamp')], 'FloodLamps')
    # big screens at both ends (the game draws the live score on them)
    for sy in (1, -1):
        y = sy * (AL + 3.5 + rows * depth + 0.8)
        sz = top + 10.0   # sits up on the canopy roof so the canopy never hides it
        box('screenframe', (10.4, 0.5, 5.8), (0, y, sz), M_dark, c)
        scr = plane_uv('Jumbotron_%d' % (0 if sy > 0 else 1), 9.6, 5.0, (0, y - sy * 0.27, sz), M_screen, c)
        scr.rotation_euler = (math.radians(90), 0, 0 if sy > 0 else math.pi)   # face the court
        cyl('screenleg', 0.25, sz - 2, (-4, y + sy * 0.3, (sz - 2) / 2), M_steel, c, 10)
        cyl('screenleg', 0.25, sz - 2, (4, y + sy * 0.3, (sz - 2) / 2), M_steel, c, 10)
    join([o for o in c.objects if o.name.startswith(('screenframe', 'screenleg'))], 'ScreenFrames')
    # referee chair beside the net
    x = AW - 1.0
    parts = [box('ch', (0.06, 0.06, 1.9), (x + dx, dy, 0.95), M_chair, c) for dx in (-0.25, 0.25) for dy in (-0.25, 0.25)]
    parts += [box('ch', (0.62, 0.62, 0.06), (x, 0, 1.9), M_chair, c), box('ch', (0.62, 0.06, 0.6), (x + 0.0, 0.3, 2.2), M_chair, c),
              box('ch', (0.06, 0.62, 0.3), (x - 0.3, 0, 2.05), M_chair, c), box('ch', (0.06, 0.62, 0.3), (x + 0.3, 0, 2.05), M_chair, c)]
    for k in range(5): parts.append(box('ch', (0.5, 0.04, 0.04), (x, -0.27, 0.3 + k * 0.35), M_chair, c))
    join(parts, 'RefereeChair')
    stadium_props(c)
    extras_empty('StadiumData', {'crowd': seats, 'kind': 'stadium'}, c)
    print('stadium seats', len(seats))
    return c


def build_rooftop():
    c = coll('map_rooftop')
    cc, cn = tex_concrete('roof_concrete', 0.45)
    M_roof = material('RoofDeck', base_tex=cc, normal_tex=cn, rough=0.9)
    M_wall = material('Parapet', base_tex=cc, normal_tex=cn, color=(0.85, 0.8, 0.75), rough=0.9)
    M_metal = material('RoofMetal', color=(0.55, 0.57, 0.6), rough=0.4, metal=0.8)
    M_dark = material('RoofDark', color=(0.08, 0.08, 0.09), rough=0.6)
    M_plant = material('Shrub', color=(0.12, 0.3, 0.12), rough=0.85)
    M_pot = material('Planter', color=(0.25, 0.2, 0.17), rough=0.7)
    M_bulb = emissive_mat('Bulb', (1.0, 0.82, 0.5), 18.0)
    M_wire = material('Wire', color=(0.02, 0.02, 0.02), rough=0.6)
    plane_uv('RoofDeck', 28, 40, (0, 0, -0.03), M_roof, c, uv_scale=0.3)
    for s in (1, -1):
        box('par', (0.35, 40, 1.1), (s * 14, 0, 0.55), M_wall, c); box('par', (28, 0.35, 1.1), (0, s * 20, 0.55), M_wall, c)
    join([o for o in c.objects if o.name.startswith('par')], 'Parapet')
    # AC units, vents, water tank, planters
    props = []
    for (x, y) in ((-11, 14), (-11, 10), (11, -15), (-11, -12)):
        props.append(box('ac', (1.6, 1.2, 1.1), (x, y, 0.55), M_metal, c, bevel=0.03))
        props.append(cyl('fan', 0.45, 0.06, (x, y, 1.12), M_dark, c, 20))
    props.append(cyl('tank', 1.6, 2.8, (10.5, 14, 3.4), M_dark, c, 24))
    props.append(cyl('tankroof', 1.7, 0.6, (10.5, 14, 5.1), M_dark, c, 24, r2=0.2))
    for dx in (-1, 1):
        for dy in (-1, 1):
            props.append(box('leg', (0.12, 0.12, 2.0), (10.5 + dx * 1.1, 14 + dy * 1.1, 1.0), M_metal, c))
    for i in range(6):
        y = -16 + i * 6.4
        for s in (1, -1):
            props.append(box('pot', (1.0, 1.0, 0.6), (s * 12.6, y, 0.3), M_pot, c))
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.55, location=(s * 12.6, y, 0.95))
            sh = bpy.context.object; sh.scale = (1, 1, 0.8); sh.data.materials.append(M_plant); put(sh, c); props.append(sh)
    join(pick(props, M_metal), 'RoofProps')
    join(pick(props, M_dark), 'RoofTank')
    join(pick(props, M_pot), 'Planters')
    join(pick(props, M_plant), 'Shrubs')
    # string lights: catenaries between poles along both long sides (bulb positions for the game too)
    # v2.8.1: hung high (PH 5.6 m; they sagged to 2.6 m, into the view) and no strands across the two ends (those ran
    # right past the match cameras behind the baselines and glowed in front of the far player)
    PH = 5.6
    bulbs, wires = [], []
    poles = []
    for s in (1, -1):
        for i in range(5):
            y = -12 + i * 6
            poles.append(cyl('pole', 0.05, PH, (s * 9.5, y, PH / 2), M_metal, c, 8))
    for s in (1, -1):
        for i in range(4):
            y0, y1 = -12 + i * 6, -12 + (i + 1) * 6
            for k in range(13):
                t = k / 12; y = y0 + (y1 - y0) * t; zc = PH - 0.55 * math.sin(math.pi * t)
                bulbs.append((s * 9.5, y, zc - 0.08))
            pts = [(s * 9.5, y0 + (y1 - y0) * k / 12, PH - 0.55 * math.sin(math.pi * k / 12)) for k in range(13)]
            cd = bpy.data.curves.new('w', 'CURVE'); cd.dimensions = '3D'; sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1)
            for j, p in enumerate(pts): sp.points[j].co = (*p, 1)
            cd.bevel_depth = 0.008; w = bpy.data.objects.new('wire', cd); c.objects.link(w); w.data.materials.append(M_wire); wires.append(w)
    # cross strands over the court
    for i in range(1, 4):
        y = -12 + i * 6
        for k in range(17):
            t = k / 16; x = -9.5 + 19 * t; zc = PH - 0.6 * math.sin(math.pi * t)
            bulbs.append((x, y, zc - 0.08))
        pts = [(-9.5 + 19 * k / 16, y, PH - 0.6 * math.sin(math.pi * k / 16)) for k in range(17)]
        cd = bpy.data.curves.new('w', 'CURVE'); cd.dimensions = '3D'; sp = cd.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for j, p in enumerate(pts): sp.points[j].co = (*p, 1)
        cd.bevel_depth = 0.008; w = bpy.data.objects.new('wire', cd); c.objects.link(w); w.data.materials.append(M_wire); wires.append(w)
    for w in wires:
        bpy.ops.object.select_all(action='DESELECT'); w.select_set(True); bpy.context.view_layer.objects.active = w; bpy.ops.object.convert(target='MESH')
    join([o for o in c.objects if o.name.startswith('wire')], 'Wires')
    join(poles, 'LightPoles')
    bulb_objs = []
    for p in bulbs:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.05, location=p)
        b = bpy.context.object; b.data.materials.append(M_bulb); put(b, c); bulb_objs.append(b)
    join(bulb_objs, 'Bulbs')
    # skyline: towers all around, lit windows
    facades = [tex_windows('facade%d' % i, lit=0.25 + 0.1 * i, warm=i % 2 == 0) for i in range(3)]
    M_fac = [material('Facade%d' % i, base_tex=f[0], rough=0.6, emissive=((1, 1, 1), 0.0)) for i, f in enumerate(facades)]
    for i, m in enumerate(M_fac):   # emission from the lit-window map
        nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = facades[i][1]
        nt.links.new(t.outputs['Color'], bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 4.0
    blds = []
    for i in range(150):
        ang = R.uniform(0, 2 * math.pi); dist = R.uniform(85, 330)
        w, d = R.uniform(14, 34), R.uniform(14, 34); h = R.uniform(30, 150) * (1.5 if dist > 180 else 1) * (2.0 if R.random() < 0.08 else 1)
        b = box('bld', (w, d, h), (math.cos(ang) * dist, math.sin(ang) * dist, h / 2 - 60), M_fac[i % 3], c, rot=(0, 0, R.uniform(0, 1.5)))
        box_uv(b, 1 / 48.0); blds.append(b)
    for k in range(3):
        join(pick(blds, M_fac[k]), 'Skyline%d' % k)
    # neighbouring rooftops just below ours (we are high up)
    nb = []
    M_nroof = material('NeighbourRoof', color=(0.32, 0.31, 0.3), rough=0.9)
    for i in range(14):
        ang = i / 14 * 2 * math.pi + R.uniform(-0.15, 0.15); dist = R.uniform(30, 60)
        w, d = R.uniform(14, 24), R.uniform(14, 24); topz = R.uniform(-14, -3)
        nb.append(box('nbld', (w, d, 60), (math.cos(ang) * dist, math.sin(ang) * dist, topz - 30), M_fac[i % 3], c, rot=(0, 0, ang)))
        box_uv(nb[-1], 1 / 48.0)
        nb.append(box('nroof', (w - 0.6, d - 0.6, 0.3), (math.cos(ang) * dist, math.sin(ang) * dist, topz + 0.1), M_nroof, c, rot=(0, 0, ang)))
        nb.append(box('nac', (2, 1.5, 1.2), (math.cos(ang) * dist + 3, math.sin(ang) * dist, topz + 0.8), M_metal, c, rot=(0, 0, ang)))
    for k in range(3): join(pick(nb, M_fac[k]), 'NeighbourTowers%d' % k)
    join(pick(nb, M_nroof), 'NeighbourRoofs'); join(pick(nb, M_metal), 'NeighbourAC')
    # glass railing on the parapet + steel top rail
    M_glass = material('RailGlass', color=(0.6, 0.75, 0.8), rough=0.05, metal=0.1)
    rail = []
    for sgn in (1, -1):
        rail.append(box('glass', (0.03, 40, 1.0), (sgn * 14, 0, 1.6), M_glass, c)); rail.append(box('glass', (28, 0.03, 1.0), (0, sgn * 20, 1.6), M_glass, c))
        rail.append(box('trail', (0.08, 40, 0.06), (sgn * 14, 0, 2.12), M_metal, c)); rail.append(box('trail', (28, 0.08, 0.06), (0, sgn * 20, 2.12), M_metal, c))
    join(pick(rail, M_glass), 'GlassRailing'); join(pick(rail, M_metal), 'TopRail')
    # lounge corner: deck, loungers, umbrella
    wc_, wn_ = tex_planks('lounge_deck', (0.5, 0.36, 0.24), S=256, rows=6)
    M_deck = material('LoungeDeck', base_tex=wc_, normal_tex=wn_, rough=0.7)
    M_cush = material('Cushion', color=(0.92, 0.9, 0.84), rough=0.9)
    lg = [plane_uv('LoungeDeck', 6, 8, (10.5, -14.5, 0.02), M_deck, c, uv_scale=0.6)]
    for k in range(3):
        lg.append(box('lounger', (0.7, 1.9, 0.28), (8.8 + k * 1.3, -15.5, 0.2), M_cush, c))
        lg.append(box('loungerback', (0.7, 0.6, 0.08), (8.8 + k * 1.3, -14.4, 0.5), M_cush, c, rot=(math.radians(55), 0, 0)))
    lg.append(cyl('lumb', 1.6, 0.4, (10.5, -12.5, 2.4), M_cush, c, 16, r2=0.05)); lg.append(cyl('lumbpole', 0.04, 2.4, (10.5, -12.5, 1.2), M_metal, c, 8))
    join(pick(lg, M_cush), 'Lounge')
    rooftop_fill(c, M_deck, M_metal, M_dark, M_pot, M_plant, M_cush)
    extras_empty('RooftopData', {'bulbs': [list(map(lambda v: round(v, 3), p)) for p in bulbs], 'kind': 'rooftop'}, c)
    return c


def rooftop_fill(c, M_deck, M_metal, M_dark, M_pot, M_plant, M_cush):
    """v2.22 (graphics update 3): the rooftop's deck was a big empty concrete slab. Wooden walkways along both long sides,
    a pergola bar with stools at the far end, a stair-access hut, solar panels, benches facing the court and potted
    trees. Own RNG (the skyline after it keeps its places); everything stays outside the run-off (|x| > 6.8 or
    |y| > 12.2, Blender coordinates) so players and the ball's play area are untouched."""
    rng = np.random.default_rng(31)
    M_wood = material('RoofWood', color=(0.36, 0.24, 0.15), rough=0.75)
    M_solar = material('SolarPanel', color=(0.05, 0.09, 0.2), rough=0.22, metal=0.35)
    M_hut = material('RoofHut', color=(0.62, 0.6, 0.56), rough=0.85)
    M_door = material('RoofDoor', color=(0.2, 0.32, 0.42), rough=0.5)
    M_bark = material('RoofBark', color=(0.25, 0.17, 0.1), rough=0.9)
    parts = []
    # wooden walkways along the long sides (over the concrete, between the light poles and the planters)
    for s_ in (1, -1):
        parts.append(plane_uv('RoofWalk', 3.2, 26, (s_ * 10.9, 0, 0.012), M_deck, c, uv_scale=0.6))
    # benches facing the court, two per side
    for s_ in (1, -1):
        for y in (-5.0, 5.0):
            x = s_ * 7.6
            parts.append(box('bseat', (0.45, 1.8, 0.06), (x, y, 0.45), M_wood, c))
            parts.append(box('bback', (0.06, 1.8, 0.4), (x + s_ * 0.24, y, 0.72), M_wood, c))
            for dy in (-0.75, 0.75):
                parts.append(box('bleg', (0.42, 0.06, 0.45), (x + s_ * 0.02, y + dy, 0.22), M_metal, c))
    # pergola bar at the far end: posts, roof slats, counter, stools, a fridge
    bx, by = -3.0, 17.4
    for dx in (-3.2, 3.2):
        for dy in (-1.4, 1.4):
            parts.append(box('pgpost', (0.14, 0.14, 2.7), (bx + dx, by + dy, 1.35), M_wood, c))
    for dy in (-1.4, 1.4):
        parts.append(box('pgbeam', (6.8, 0.16, 0.18), (bx, by + dy, 2.75), M_wood, c))
    for k in range(13):
        parts.append(box('pgslat', (0.08, 3.3, 0.1), (bx - 3.1 + k * 0.52, by, 2.9), M_wood, c))
    parts.append(box('bar', (4.6, 0.6, 1.05), (bx, by + 0.5, 0.525), M_wood, c))
    parts.append(box('bartop', (4.8, 0.75, 0.06), (bx, by + 0.45, 1.08), M_dark, c))
    parts.append(box('fridge', (0.7, 0.65, 1.6), (bx + 2.7, by + 1.0, 0.8), M_metal, c, bevel=0.02))
    for k in range(5):
        x = bx - 1.8 + k * 0.9
        parts.append(cyl('stool', 0.03, 0.72, (x, by - 0.25, 0.36), M_metal, c, 8))
        parts.append(cyl('stoolseat', 0.19, 0.06, (x, by - 0.25, 0.75), M_cush, c, 14))
    # stair-access hut in the near corner
    parts.append(box('hut', (3.0, 2.6, 2.7), (-11.6, -17.2, 1.35), M_hut, c, bevel=0.02))
    parts.append(box('hutroof', (3.3, 2.9, 0.15), (-11.6, -17.2, 2.78), M_dark, c))
    parts.append(box('hutdoor', (0.9, 0.05, 2.0), (-11.0, -15.88, 1.0), M_door, c))
    # solar panels on low frames by the far corner
    for k in range(3):
        y = 13.6 + k * 1.9
        p = box('solar', (3.2, 1.5, 0.05), (-10.4, y, 0.75), M_solar, c, rot=(math.radians(-25), 0, 0)); parts.append(p)
        for dx in (-1.4, 1.4):
            parts.append(box('sleg', (0.06, 0.06, 0.7), (-10.4 + dx, y + 0.45, 0.35), M_metal, c))
            parts.append(box('sleg', (0.06, 0.06, 0.4), (-10.4 + dx, y - 0.45, 0.2), M_metal, c))
    # potted trees at the four corners of the run-off
    for (x, y) in ((7.4, 13.5), (-7.4, 13.5), (7.4, -13.5), (-7.4, -13.5)):
        parts.append(cyl('tpot', 0.5, 0.75, (x, y, 0.375), M_pot, c, 16, r2=0.42))
        parts.append(cyl('ttrunk', 0.07, 1.6, (x, y, 1.5), M_bark, c, 8))
        for k in range(4):
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.55 * rng.uniform(0.85, 1.15),
                                                  location=(x + rng.uniform(-0.35, 0.35), y + rng.uniform(-0.35, 0.35), 2.35 + rng.uniform(0, 0.5)))
            f = bpy.context.object; f.data.materials.append(M_plant); put(f, c); parts.append(f)
    for m, nm in ((M_wood, 'RoofWoodwork'), (M_metal, 'RoofFittings'), (M_dark, 'RoofBarTop'), (M_cush, 'RoofStools'),
                  (M_hut, 'RoofHut'), (M_door, 'RoofDoor'), (M_solar, 'RoofSolar'), (M_pot, 'RoofTreePots'),
                  (M_bark, 'RoofTrunks'), (M_plant, 'RoofTreeTops'), (M_deck, 'RoofWalk')):
        ps = pick(parts, m)
        if ps: join(ps, nm)


def make_conifer(c, M_bark, M_leaf, x, y, s=1.0):
    parts = [cyl('ctrunk', 0.2 * s, 2.0 * s, (x, y, 1.0 * s), M_bark, c, 8, r2=0.12 * s)]
    for k in range(4):
        r = (2.0 - k * 0.42) * s; h = 2.2 * s; z = (1.6 + k * 1.35) * s + h / 2
        parts.append(cyl('ccone', r, h, (x, y, z), M_leaf, c, 12, r2=0.05))
    return parts


def make_tree(c, M_bark, M_leaf, x, y, s=1.0, name='tree'):
    parts = [cyl(name + 'trunk', 0.22 * s, 3.2 * s, (x, y, 1.6 * s), M_bark, c, 10, r2=0.14 * s)]
    for a, el in ((0.6, 0.5), (2.6, 0.4), (4.4, 0.55)):   # main branches
        b = cyl(name + 'branch', 0.08 * s, 1.6 * s, (x + math.cos(a) * 0.45 * s, y + math.sin(a) * 0.45 * s, 3.3 * s), M_bark, c, 6, r2=0.04 * s)
        b.rotation_euler = (math.cos(a) * el, -math.sin(a) * el, 0); parts.append(b)
    for k in range(10):
        a = k / 10 * 2 * math.pi + R.uniform(-0.2, 0.2)
        r = 1.25 * s; px, py, pz = x + math.cos(a) * r * R.uniform(0.4, 0.9), y + math.sin(a) * r * R.uniform(0.4, 0.9), (3.3 + (k % 4) * 0.55) * s
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.25 * s * R.uniform(0.8, 1.15), location=(px, py, pz))
        f = bpy.context.object; f.data.materials.append(M_leaf)
        dm = f.modifiers.new('d', 'DISPLACE'); tx = bpy.data.textures.new('n', 'CLOUDS'); tx.noise_scale = 0.6; dm.texture = tx; dm.strength = 0.5 * s
        apply_modifiers(f); f.data.shade_smooth(); put(f, c); parts.append(f)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.5 * s, location=(x, y, 4.6 * s))
    f = bpy.context.object; f.data.materials.append(M_leaf); put(f, c); parts.append(f)
    return parts


def build_park():
    c = coll('map_park')
    # v0.8: photoreal lawn (Poly Haven 'leafy_grass'), nudged greener so it reads as a park lawn
    M_grass = material('Grass', base_tex=ph_image('leafy_grass_diff_1k.jpg'), normal_tex=ph_image('leafy_grass_nor_gl_1k.jpg', True),
                       color=(0.56, 0.92, 0.38), rough=0.95, normal_strength=0.8)
    pc, pn = tex_concrete('path', 0.68)
    M_path = material('Path', base_tex=pc, normal_tex=pn, color=(0.95, 0.9, 0.82), rough=0.9)
    M_bark = material('Bark', color=(0.28, 0.2, 0.14), rough=0.9)
    M_leaf = material('Leaves', color=(0.035, 0.12, 0.03), rough=0.9)
    M_leaf2 = material('Leaves2', color=(0.07, 0.17, 0.035), rough=0.9)
    M_post = material('FencePost', color=(0.2, 0.22, 0.2), rough=0.5, metal=0.7)
    M_link = material('ChainLink', base_tex=tex_chainlink(), rough=0.5, metal=0.6, alpha_tex=True, double_sided=True)
    M_hill = material('Hills', color=(0.12, 0.22, 0.1), rough=1.0)
    plane_uv('ParkGround', 220, 220, (0, 0, -0.03), M_grass, c, uv_scale=0.3)
    surround_fence(c, M_post, M_link, inset=-3.6)   # big enough that the broadcast camera is inside it
    plane_uv('PathA', 3, 60, (AW + 4.5, 0, -0.02), M_path, c, uv_scale=0.25)
    plane_uv('PathB', 40, 3, (0, AL + 6, -0.02), M_path, c, uv_scale=0.25)
    # v2.23.7: photoreal Poly Haven props instead of box benches / sphere hedges / cylinder lamps / plank tables.
    # Copies share one mesh per prop, so the game draws each kind as one instanced mesh.
    P = ph_props(); P.update(ph_props('park_props.blend')); S = []
    for (x, y) in ((AW + 2.6, -4), (AW + 2.6, 4), (-AW - 2.6, 0), (-4, AL + 4.5), (4, AL + 4.5)):   # benches face the court
        S.append(('PHProp_Bench', (x, y, 0), (1 if x > AW else -1 if x < -AW else 0, 1 if y > AL else 0)))
    # v0.8: photoreal trees (Poly Haven island_tree_01/02, cut down to ~20-30 k tris). Linked duplicates share one
    # mesh, so the game draws each species as a single instanced mesh.
    spots = [(R.uniform(-70, 70), R.uniform(-70, 70)) for _ in range(220)]
    spots = [(x, y) for x, y in spots if abs(x) > AW + 9 or abs(y) > AL + 10][:44]
    PHT = ph_trees()
    for i, (x, y) in enumerate(spots):
        kind = 2 if i % 3 == 2 else 1
        sc = R.uniform(1.45, 2.1) if kind == 1 else R.uniform(1.9, 2.6)
        rz = R.uniform(0, 2 * math.pi)
        for src in PHT[kind]:
            o = src.copy(); o.location = (x, y, -0.03); o.rotation_euler = (0, 0, rz); o.scale = (sc, sc, sc); put(o, c)
    # shrubs in wood-chip mulch beds beside the paths (v2.23.7: they used to stand in a row on the concrete path), flower
    # beds, lamp posts, picnic tables. The 26 x 2 R calls stay so the flower beds below keep their places.
    rads = []
    for k in range(26):
        rads.append(R.uniform(0.45, 0.75)); R.uniform(-0.2, 0.2)
    M_mulch = material('Mulch', base_tex=ph_image('wood_chips_diff_1k.jpg'), normal_tex=ph_image('wood_chips_nor_gl_1k.jpg', True),
                       color=(0.85, 0.8, 0.75), rough=0.95, normal_strength=0.8)

    def mulch_bed(i, x, y, rx, ry):   # an oval bed, a hair above the lawn, world-space UVs (0.5 m per tile)
        n = 28; v = [(math.cos(2 * math.pi * k / n) * rx, math.sin(2 * math.pi * k / n) * ry, 0) for k in range(n)]
        o = mesh_object('MulchGround%d' % i, v, [tuple(range(n))], uvs=[((x + a) * 0.5, (y + b) * 0.5) for a, b, _ in v], mat=M_mulch, smooth=False)
        o.location = (x, y, -0.012); put(o, c)

    shrubs, beds = [], ((-AW - 4.6, -5), (-AW - 4.6, 5), (AW + 7.8, -7), (AW + 7.8, 7))
    for i, (bx, by) in enumerate(beds):
        mulch_bed(i, bx, by, 1.35, 3.3)
        for q, dy in enumerate((-2.0, 0.0, 2.0)):   # three clumps of 3 shrubs per bed
            k = i * 3 + q
            for j, (dx, ddy, ds) in enumerate(((0, 0, 1.0), (0.3, 0.42, 0.85), (-0.28, -0.4, 0.92))):
                shrubs.append(('PHProp_PlantShrub%d' % (1 + (k + j) % 2), (bx + dx, by + dy + ddy, 0), (k * 137 + j * 113) % 360, (0.95 + (rads[k] - 0.45) * 0.8) * ds))
    for i, bx in enumerate((-14, 14)):   # mulch under the flower beds
        mulch_bed(4 + i, bx, AL + 8, 2.1, 1.25)
    flowers = {name: material('Flower' + name, color=col, rough=0.6) for name, col in (('Red', (0.85, 0.12, 0.15)), ('Yellow', (0.95, 0.8, 0.15)), ('Purple', (0.55, 0.25, 0.8)), ('White', (0.95, 0.95, 0.95)))}
    fl = []
    for bed_x in (-14, 14):
        for k in range(60):
            m = list(flowers.values())[k % 4]
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.09, location=(bed_x + R.uniform(-1.6, 1.6), AL + 8 + R.uniform(-0.9, 0.9), 0.18))
            o = bpy.context.object; o.data.materials.append(m); put(o, c); fl.append(o)
    for n, m in flowers.items(): join(pick(fl, m), 'Flowers' + n)
    for (x, y) in ((AW + 4.5, -14), (AW + 4.5, 0), (AW + 4.5, 14), (-AW - 4.5, -10), (-AW - 4.5, 10)):
        S.append(('PHProp_Lamp', (x, y, 0), (1 if x > 0 else -1, 0)))
    for (x, y), a in (((-16, -18), 8), ((-19, -12), -14)):
        S.append(('PHProp_Picnic', (x, y, 0), a))
    place_props(c, P, S)
    for i, (nm, loc, a, sc) in enumerate(shrubs):   # hedge shrubs, each a little bigger or smaller
        o = P[nm].copy(); o.name = '%s.s%02d' % (nm, i); c.objects.link(o)
        o.location = loc; o.rotation_euler = (0, 0, math.radians(a)); o.scale = (sc, sc, sc)
    for o in P.values(): bpy.data.objects.remove(o)   # the unlinked prototypes
    print('park props', len(S) + len(shrubs))
    # distant hills ring
    hv, hf, N = [], [], 64
    for i in range(N):
        a = i / N * 2 * math.pi; h = 14 + 12 * math.sin(a * 3 + 1) + 8 * math.sin(a * 7)
        hv += [(math.cos(a) * 120, math.sin(a) * 120, -1), (math.cos(a) * 170, math.sin(a) * 170, h), (math.cos(a) * 230, math.sin(a) * 230, -2)]
    for i in range(N):
        a0, a1 = i * 3, ((i + 1) % N) * 3
        hf += [(a0, a1, a1 + 1, a0 + 1), (a0 + 1, a1 + 1, a1 + 2, a0 + 2)]
    hills = mesh_object('Hills', hv, hf, mat=M_hill); put(hills, c)
    extras_empty('ParkData', {'birds': [0, 0, 18, 45], 'kind': 'park'}, c)
    return c


def tex_hotel(name, wall, S=512, glass=(0.32, 0.5, 0.6)):
    """v2.19 beach hotel facade (daytime): pastel render, 6 x 6 bays of 3 m (one tile = 18 m), tinted glass with
    a frame, a light floor band, some curtains drawn. Row 0 = the bottom (the ground floor starts at z 0)."""
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    cx, cy = (x * 6) % 1.0, (y * 6) % 1.0
    win = (cx > 0.16) & (cx < 0.84) & (cy > 0.2) & (cy < 0.86)
    frame = (cx > 0.13) & (cx < 0.87) & (cy > 0.17) & (cy < 0.89) & ~win
    band = cy < 0.07
    cell = np.floor(x * 6) * 31 + np.floor(y * 6) * 17
    rnd = (np.sin(cell * 12.9898 + len(name)) * 43758.5453) % 1.0
    n = fbm(S, S, 4, 8, seed=len(name) * 7)
    col = np.stack([wall[0] * (0.93 + 0.1 * n), wall[1] * (0.93 + 0.1 * n), wall[2] * (0.93 + 0.1 * n)], -1)
    g = np.array(glass)[None, None, :] * (0.75 + 0.5 * cy[..., None])       # sky reflected toward the top of each pane
    curtain = np.array([0.92, 0.88, 0.8])[None, None, :] * np.ones_like(col)
    out = np.where(win[..., None], np.where((rnd < 0.28)[..., None] & (cx > 0.5)[..., None], curtain, g), col)
    out = np.where(frame[..., None], 0.95, out)
    out = np.where(band[..., None], np.minimum(1.0, col * 1.12 + 0.06), out)
    return make_image(name, np.clip(out, 0, 1))


def beach_resort(c, make_palm, M_umb, M_pole, M_board):
    """v2.19 (owner: fill the blank sand with decorations and buildings like beachside hotels). A strip of hotels behind
    each end of the court, towers behind the dunes, a pier at each end, a tiki bar, beach huts, loungers under umbrellas,
    a volleyball net and sailboats. Everything stays well away from where players / spectators can go (|y| < 26)."""
    Q = np.random.default_rng(219)   # (its own random stream: the older beach props keep their places)
    PASTEL = [(0.97, 0.78, 0.68), (0.72, 0.9, 0.86), (0.98, 0.93, 0.78), (0.96, 0.96, 0.94), (0.74, 0.86, 0.97), (0.98, 0.8, 0.84)]
    M_walls = [material('HotelWall%d' % i, base_tex=tex_hotel('hotel%d' % i, w), rough=0.75) for i, w in enumerate(PASTEL)]
    M_trim = material('HotelTrim', color=(0.97, 0.97, 0.95), rough=0.5)
    M_rail = material('HotelRail', color=(0.55, 0.75, 0.82), rough=0.15, metal=0.3)
    M_roof = material('HotelRoof', color=(0.62, 0.6, 0.58), rough=0.8)
    M_signs = [material('HotelSign%d' % i, color=col, rough=0.4, emissive=(col, 0.6)) for i, col in
               enumerate([(0.1, 0.55, 0.85), (0.95, 0.4, 0.3), (0.2, 0.7, 0.55), (0.95, 0.7, 0.15)])]
    M_awn = material('Awning', base_tex=tex_stripes('awn_c', [(0.1, 0.5, 0.75), (0.97, 0.96, 0.92)], n=10), rough=0.7, double_sided=True)
    M_pool = material('PoolWater', color=(0.1, 0.62, 0.78), rough=0.05)
    parts = []

    def hotel(x, y, w, d, floors, face, setback=False):
        """w along x, d along y; face = (fx, fy) unit direction toward the court (balconies on that side)."""
        H = floors * 3.0; mw = M_walls[int(Q.integers(len(M_walls)))]
        b = box('HotelBody', (w, d, H), (x, y, H / 2), mw, c); box_uv(b, 1 / 18); parts.append(b)
        parts.append(box('HotelCap', (w + 0.4, d + 0.4, 0.5), (x, y, H + 0.25), M_trim, c))
        parts.append(box('HotelRoofTop', (w - 0.6, d - 0.6, 0.1), (x, y, H + 0.52), M_roof, c))
        top = H + 0.5
        if setback:   # a narrower upper block (a stepped silhouette)
            f2 = int(Q.integers(3, 6)); H2 = f2 * 3.0
            b2 = box('HotelBody', (w * 0.6, d * 0.6, H2), (x, y, H + H2 / 2), mw, c); box_uv(b2, 1 / 18); parts.append(b2)
            parts.append(box('HotelCap', (w * 0.6 + 0.4, d * 0.6 + 0.4, 0.5), (x, y, H + H2 + 0.25), M_trim, c))
            top = H + H2 + 0.5
        fx, fy = face; L = (w if fx == 0 else d) - 1.2; D = 1.3
        cx, cy = (x + fx * (w / 2 + D / 2), y) if fx else (x, y + fy * (d / 2 + D / 2))
        for k in range(1, floors):   # balconies: a slab + a glass rail on every floor facing the beach
            z = k * 3.0
            sz = (D, L, 0.18) if fx else (L, D, 0.18); parts.append(box('HotelBalc', sz, (cx, cy, z), M_trim, c))
            rx, ry = (cx + fx * D / 2, cy) if fx else (cx, cy + fy * D / 2)
            rz = (0.06, L, 0.9) if fx else (L, 0.06, 0.9); parts.append(box('HotelRailing', rz, (rx, ry, z + 0.55), M_rail, c))
        # a coloured sign panel on the roof edge facing the court (no text: no real names)
        ww, dd = (w * 0.6, d * 0.6) if setback else (w, d)   # (on the top block's edge)
        sw = min(ww if fx == 0 else dd, 10) * 0.6
        sx, sy = (x + fx * (ww / 2 - 0.3), y) if fx else (x, y + fy * (dd / 2 - 0.3))
        sz = (0.25, sw, 2.2) if fx else (sw, 0.25, 2.2)
        parts.append(box('HotelSign', sz, (sx, sy, top + 1.3), M_signs[int(Q.integers(len(M_signs)))], c))
        # ground-floor awning
        az = (1.8, L, 0.08) if fx else (L, 1.8, 0.08)
        ax, ay = (x + fx * (w / 2 + 0.9), y) if fx else (x, y + fy * (d / 2 + 0.9))
        parts.append(box('HotelAwning', az, (ax, ay, 2.7), M_awn, c, rot=((0, math.radians(-12 * fx), 0) if fx else (math.radians(12 * fy), 0, 0))))

    for sgn in (1, -1):   # the strip behind each end, facing the court
        xs = [-62, -44, -26, -8, 10]
        for i, x0 in enumerate(xs):
            w = float(Q.uniform(13, 17)); d = float(Q.uniform(12, 16)); fl = int(Q.integers(5, 11))
            y0 = sgn * float(78 + Q.uniform(-4, 6) + (6 if i % 2 else 0))
            hotel(x0 + float(Q.uniform(-1.5, 1.5)), y0, w, d, fl, (0, -sgn), setback=(i == 2))
            # a pool + loungers in front of every other hotel, palms either side
            if i % 2 == 0:
                py = y0 - sgn * (d / 2 + 9)
                parts.append(box('PoolEdge', (10, 6, 0.3), (x0, py, 0.12), M_trim, c))
                pw = box('PoolWater', (8.8, 4.8, 0.06), (x0, py, 0.25), M_pool, c); parts.append(pw)
            for dx in (-w / 2 - 2.5, w / 2 + 2.5):
                make_palm(x0 + dx, y0 - sgn * (d / 2 + 4), float(Q.uniform(7, 11)), float(Q.uniform(-0.3, 0.3)))
    for y0 in (-38, 2, 42):   # towers behind the dunes (peek over them on the inland side)
        hotel(-80, y0 + float(Q.uniform(-4, 4)), 14, 22, int(Q.integers(10, 15)), (1, 0), setback=True)

    # pier into the sea at each end
    M_pier = M_board
    for py, L in ((60, 70), (-66, 55)):
        parts.append(box('PierDeck', (L, 4.0, 0.3), (32 + L / 2, py, 1.6), M_pier, c))
        for k in range(0, int(L) + 1, 5):
            for s in (-1, 1):
                parts.append(cyl('PierPost', 0.16, 4.2, (32 + k, py + s * 1.8, 0.2), M_pier, c, 8))
                parts.append(box('PierRail', (0.1, 0.1, 1.0), (32 + k, py + s * 1.9, 2.25), M_pier, c))
        for s in (-1, 1):
            parts.append(box('PierRail', (L, 0.1, 0.1), (32 + L / 2, py + s * 1.9, 2.75), M_pier, c))
        parts.append(box('PierHut', (5, 6, 3), (32 + L - 2, py, 3.25), M_walls[0], c))
        parts.append(box('PierHutRoof', (6, 7, 0.3), (32 + L - 2, py, 4.9), M_trim, c))

    # tiki bar on the dry sand at each end
    M_straw = material('Thatch', color=(0.72, 0.58, 0.32), rough=0.95)
    M_wood = material('TikiWood', color=(0.45, 0.3, 0.18), rough=0.85)
    for (bx, by) in ((-14, 40), (12, -44)):
        for dx in (-2.2, 2.2):
            for dy in (-1.6, 1.6):
                parts.append(cyl('TikiPost', 0.12, 3.0, (bx + dx, by + dy, 1.5), M_wood, c, 8))
        roof = cyl('TikiRoof', 3.9, 1.6, (bx, by, 3.7), M_straw, c, 4, r2=0.05); roof.rotation_euler = (0, 0, math.pi / 4); parts.append(roof)
        parts.append(box('TikiBar', (4.2, 0.6, 1.1), (bx, by - 1.2 * (1 if by > 0 else -1), 0.55), M_wood, c))
        for k in range(4):
            parts.append(cyl('TikiStool', 0.22, 0.75, (bx - 1.5 + k, by - 2.1 * (1 if by > 0 else -1), 0.38), M_wood, c, 10))

    # beach huts (changing cabins), a row at each end
    HUT = [(0.95, 0.35, 0.35), (0.25, 0.6, 0.9), (0.98, 0.85, 0.3), (0.35, 0.78, 0.55), (0.95, 0.55, 0.75), (0.98, 0.98, 0.96)]
    M_huts = [material('BeachHut%d' % i, color=col, rough=0.7) for i, col in enumerate(HUT)]
    for sgn in (1, -1):
        for k in range(7):
            hx, hy = -34 + k * 3.2, sgn * 54
            parts.append(box('BeachHutBody', (2.6, 2.4, 2.4), (hx, hy, 1.2), M_huts[k % len(M_huts)], c))
            r = cyl('BeachHutRoof', 2.1, 1.0, (hx, hy, 2.9), M_trim, c, 4, r2=0.02); r.rotation_euler = (0, 0, math.pi / 4); parts.append(r)

    # loungers under umbrellas, rows at each end on the sea side
    M_lng = material('Lounger', color=(0.97, 0.97, 0.95), rough=0.6)
    M_umb2 = material('Umbrella2', base_tex=tex_stripes('umb2_c', [(0.98, 0.78, 0.2), (0.97, 0.95, 0.9)], n=8), rough=0.6, double_sided=True)
    for sgn in (1, -1):
        for i in range(4):
            for j in range(3):
                ux, uy = 8 + i * 5.5 + float(Q.uniform(-0.6, 0.6)), sgn * (32 + j * 6 + float(Q.uniform(-0.6, 0.6)))
                parts.append(cyl('UmbPole2', 0.03, 2.3, (ux, uy, 1.15), M_pole, c, 8))
                parts.append(cyl('UmbCanopy2', 1.3, 0.5, (ux, uy, 2.35), M_umb2 if (i + j) % 2 else M_umb, c, 16, r2=0.02))
                for dx in (-0.8, 0.8):
                    parts.append(box('LoungerSeat', (0.6, 1.3, 0.08), (ux + dx, uy - 0.4, 0.3), M_lng, c))
                    parts.append(box('LoungerBack', (0.6, 0.7, 0.08), (ux + dx, uy + 0.55, 0.52), M_lng, c, rot=(math.radians(40), 0, 0)))

    # beach volleyball net
    for (vx, vy) in ((-2, 46),):
        for dx in (-4.6, 4.6):
            parts.append(cyl('VbPole', 0.06, 2.6, (vx + dx, vy, 1.3), M_pole, c, 8))
        parts.append(box('VbNet', (9.2, 0.03, 0.9), (vx, vy, 2.0), material('VbNet', color=(0.15, 0.15, 0.18), rough=0.8), c))
        parts.append(box('VbBand', (9.2, 0.05, 0.08), (vx, vy, 2.48), M_trim, c))

    # sailboats out at sea
    M_hull = material('BoatHull', color=(0.95, 0.95, 0.96), rough=0.4)
    M_sail = material('BoatSail', color=(0.98, 0.97, 0.93), rough=0.7, double_sided=True)
    for (sx, sy, sc) in ((110, 30, 1.0), (150, -60, 1.4), (95, -18, 0.8), (190, 85, 1.8)):
        parts.append(box('BoatHull', (2.0 * sc, 7.0 * sc, 0.9 * sc), (sx, sy, 0.2), M_hull, c, bevel=0.3 * sc))
        parts.append(cyl('BoatMast', 0.06 * sc, 9 * sc, (sx, sy, 4.9 * sc), M_pole, c, 6))
        sv = [(sx, sy - 0.2 * sc, 1.0 * sc), (sx, sy - 0.2 * sc, 9.0 * sc), (sx, sy - 3.2 * sc, 1.2 * sc)]
        parts.append(put(mesh_object('BoatSail', sv, [(0, 1, 2)], mat=M_sail, smooth=False), c))

    # join by material (few draw calls)
    groups = {}
    for o in alive(parts):
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for mn, objs in groups.items():
        join(objs, 'Resort_' + mn)


def build_beach():
    c = coll('map_beach')
    sc_, sn = tex_sand()
    # v0.8: photoreal sand (Poly Haven 'aerial_sand': trampled beach sand with footprints)
    M_sand = material('Sand', base_tex=ph_image('aerial_sand_diff_1k.jpg'), normal_tex=ph_image('aerial_sand_nor_gl_1k.jpg', True),
                      color=(1.0, 0.93, 0.8), rough=0.95)
    M_ocean = material('Ocean', color=(0.05, 0.25, 0.32), rough=0.08)
    wc, wn = tex_planks('boardwalk', (0.58, 0.45, 0.32), S=512, rows=6)
    M_board = material('Boardwalk', base_tex=wc, normal_tex=wn, rough=0.8)
    M_palm = material('PalmTrunk', color=(0.42, 0.32, 0.22), rough=0.9)
    M_frond = material('PalmFrond', color=(0.2, 0.45, 0.16), rough=0.7, double_sided=True)
    M_umb = material('Umbrella', base_tex=tex_stripes('umb_c', [(0.95, 0.3, 0.25), (0.97, 0.95, 0.9), (0.15, 0.55, 0.85), (0.97, 0.95, 0.9)], n=8), rough=0.6, double_sided=True)
    M_pole = material('UmbPole', color=(0.9, 0.9, 0.88), rough=0.4)
    M_post = material('BeachPost', color=(0.75, 0.72, 0.68), rough=0.6)
    M_net = material('Rope', color=(0.9, 0.88, 0.8), rough=0.8)
    plane_uv('BeachSand', 110, 400, (-25, 0, -0.03), M_sand, c, uv_scale=0.2)   # dry sand stops at the wet sand / water line
    # the ocean plane (animated by the game) off one long side
    oc = plane_uv('Ocean', 600, 400, (0, 0, 0), M_ocean, c, uv_scale=0.05); oc.location = (338, 0, -0.12)
    M_wet = material('WetSand', base_tex=sc_, normal_tex=sn, color=(0.62, 0.52, 0.4), rough=0.25)
    plane_uv('WetSand', 12, 400, (32, 0, -0.025), M_wet, c, uv_scale=0.2)
    fv, ff = [], []
    for k in range(121):   # wavy foam line along the shore
        yy = -200 + k * (400 / 120); xx = 38.2 + 0.8 * math.sin(k * 0.7) + 0.4 * math.sin(k * 1.9)
        fv += [(xx - 0.7, yy, -0.06), (xx + 0.9, yy, -0.06)]
    for k in range(120): ff.append((k * 2, k * 2 + 1, k * 2 + 3, k * 2 + 2))
    put(mesh_object('Foam', fv, ff, mat=material('Foam', color=(0.95, 0.97, 0.98), rough=0.6), smooth=False), c)
    # dunes inland
    dv, df, NX, NY = [], [], 24, 40
    for i in range(NX + 1):
        for j in range(NY + 1):
            x = -90 + i * (60 / NX); y = -110 + j * (220 / NY)
            h = max(0, math.sin(i * 0.55) * math.cos(j * 0.31) * 2.2 + math.sin(j * 0.17 + i * 0.3) * 1.4) * min(1, (-x - 32) / 12)
            dv.append((x, y, h - 0.05))
    for i in range(NX):
        for j in range(NY):
            a = i * (NY + 1) + j; df.append((a, a + NY + 1, a + NY + 2, a + 1))
    du = mesh_object('Dunes', dv, df, mat=M_sand); put(du, c); box_uv(du, 0.2)
    # lifeguard tower
    M_red = material('LifeguardRed', color=(0.85, 0.12, 0.12), rough=0.6); M_white = material('LifeguardWhite', color=(0.95, 0.95, 0.93), rough=0.6)
    lgd = [box('lgleg', (0.14, 0.14, 2.6), (24 + dx, 18 + dy, 1.3), M_white, c) for dx in (-0.9, 0.9) for dy in (-0.9, 0.9)]
    lgd += [box('lgdeck', (2.4, 2.4, 0.12), (24, 18, 2.6), M_white, c), box('lghut', (1.9, 1.9, 1.5), (24, 18, 3.4), M_red, c),
            box('lgroof', (2.4, 2.4, 0.12), (24, 18, 4.25), M_white, c), box('lgramp', (0.9, 3.4, 0.08), (24, 15.4, 1.3), M_white, c, rot=(math.radians(-40), 0, 0))]
    join(pick(lgd, M_white), 'LifeguardFrame'); join(pick(lgd, M_red), 'LifeguardHut')
    sb = []
    for k, col in enumerate([(0.95, 0.55, 0.15), (0.15, 0.6, 0.85), (0.95, 0.9, 0.3), (0.9, 0.3, 0.5)]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=1, location=(20 + k * 0.7, -12, 1.0))
        o = bpy.context.object; o.scale = (0.28, 0.05, 1.05); o.rotation_euler = (0, math.radians(-8 + k * 5), 0)
        o.data.materials.append(material('Surf%d' % k, color=col, rough=0.3)); o.data.shade_smooth(); put(o, c); sb.append(o)
    join(sb, 'Surfboards')
    tw = []
    for k, col in enumerate([(0.9, 0.2, 0.3), (0.2, 0.5, 0.9), (0.95, 0.8, 0.2), (0.3, 0.75, 0.5), (0.95, 0.95, 0.95)]):
        tw.append(box('towel', (0.9, 1.8, 0.01), (R.uniform(AW + 8, 22), R.uniform(-28, 28), 0.0), material('Towel%d' % k, color=col, rough=0.95), c, rot=(0, 0, R.uniform(0, 3))))
    join(tw, 'Towels')
    # boardwalk along the other side
    plane_uv('BoardwalkDeck', 6, 80, (-AW - 9, 0, 0.35), M_board, c, uv_scale=0.5)
    posts = [box('bwpost', (0.2, 0.2, 0.8), (-AW - 9 + s * 3, y, 0.0), M_board, c) for s in (-1, 1) for y in range(-38, 40, 4)]
    join(posts, 'BoardwalkPosts')
    # rope boundary posts around the apron
    rp = [cyl('rpost', 0.06, 1.0, (x, y, 0.5), M_post, c, 8) for x in (-AW - 1.5, AW + 1.5) for y in np.linspace(-AL - 2, AL + 2, 6)]
    join(rp, 'RopePosts')
    # palms
    palm = []
    def make_palm(x, y, h, lean):
        segs = 8; pts = [(x + lean * (k / segs) ** 2 * h * 0.3, y, k / segs * h) for k in range(segs + 1)]
        for k in range(segs):
            p0, p1 = Vector(pts[k]), Vector(pts[k + 1]); mid = (p0 + p1) / 2; d = p1 - p0
            sgm = cyl('ptrunk', 0.22 - 0.012 * k, d.length * 1.05, mid, M_palm, c, 10)
            sgm.rotation_mode = 'QUATERNION'; sgm.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
            palm.append(sgm)
        top = Vector(pts[-1])
        for f in range(9):
            a = f / 9 * 2 * math.pi; fv, ff = [], []
            for j in range(7):
                t = j / 6; r = 0.2 + t * 3.0; z = top.z + 0.4 * math.sin(t * math.pi) - t * t * 1.6; w = 0.45 * math.sin(math.pi * min(1, t * 1.2))
                cx, cy = top.x + math.cos(a) * r, top.y + math.sin(a) * r
                px, py = -math.sin(a) * w, math.cos(a) * w
                fv += [(cx + px, cy + py, z), (cx - px, cy - py, z)]
            for j in range(6):
                ff.append((j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2))
            fr = mesh_object('frond', fv, ff, mat=M_frond); put(fr, c); palm.append(fr)
    for i in range(16):
        x = R.choice([R.uniform(-40, -AW - 13), R.uniform(AW + 7, 30)]); y = R.uniform(-45, 45)
        h = R.uniform(6, 9); lean = R.uniform(-0.4, 0.4)
        make_palm(x, y, h, lean)
    beach_resort(c, make_palm, M_umb, M_pole, M_board)   # v2.19
    join(pick(palm, M_palm), 'PalmTrunks'); join(pick(palm, M_frond), 'PalmFronds')
    # umbrellas + towels
    um = []
    for i in range(10):
        x = R.uniform(AW + 6, 22); y = R.uniform(-30, 30)
        um.append(cyl('upole', 0.03, 2.3, (x, y, 1.15), M_pole, c, 8))
        um.append(cyl('ucanopy', 1.25, 0.5, (x, y, 2.35), M_umb, c, 16, r2=0.02))
    join(pick(um, M_pole), 'UmbrellaPoles'); join(pick(um, M_umb), 'Umbrellas')
    extras_empty('BeachData', {'birds': [60, 0, 14, 60], 'kind': 'beach'}, c)
    return c


def build_gym():
    c = coll('map_gym')
    fc, fn = tex_planks('gym_floor', (0.78, 0.55, 0.32), S=1024, rows=10)
    M_floor = material('GymFloor', base_tex=fc, normal_tex=fn, rough=0.28)
    wc, wn = tex_concrete('gym_wall', 0.78)
    M_wall = material('GymWall', base_tex=wc, normal_tex=wn, color=(0.92, 0.9, 0.86), rough=0.85)
    M_trim = material('GymTrim', color=(0.12, 0.25, 0.55), rough=0.5)
    bc, bn = tex_planks('bleacher', (0.7, 0.52, 0.32), S=256, rows=2)
    M_bleach = material('Bleachers', base_tex=bc, normal_tex=bn, rough=0.5)
    M_steel = material('GymSteel', color=(0.4, 0.42, 0.45), rough=0.4, metal=0.85)
    M_light = emissive_mat('GymLight', (1.0, 0.97, 0.92), 14.0)
    M_ceiling = material('Ceiling', color=(0.25, 0.26, 0.28), rough=0.8)
    M_banner = emissive_mat('Banner', (0.9, 0.9, 0.9), 0.6)
    M_glass = material('Backboard', color=(0.9, 0.95, 1.0), rough=0.05)
    M_rim = material('Rim', color=(0.95, 0.35, 0.1), rough=0.4, metal=0.6)
    W, L, H = 24.0, 36.0, 10.0
    plane_uv('GymFloor', W, L, (0, 0, -0.02), M_floor, c, uv_scale=0.18)
    for s in (1, -1):
        box('wall', (0.3, L, H), (s * W / 2, 0, H / 2), M_wall, c); box('wall', (W, 0.3, H), (0, s * L / 2, H / 2), M_wall, c)
        box('trim', (0.32, L, 1.2), (s * W / 2, 0, 0.6), M_trim, c); box('trim', (W, 0.32, 1.2), (0, s * L / 2, 0.6), M_trim, c)
    walls = join([o for o in c.objects if o.name.startswith('wall')], 'GymWalls'); box_uv(walls, 0.3)
    join([o for o in c.objects if o.name.startswith('trim')], 'GymTrim')
    ceil = plane_uv('Ceiling', W, L, (0, 0, H), M_ceiling, c); ceil.rotation_euler = (math.pi, 0, 0)
    # roof trusses + hanging lights
    tr, li = [], []
    for y in np.linspace(-L / 2 + 3, L / 2 - 3, 7):
        tr.append(box('truss', (W, 0.25, 0.6), (0, y, H - 0.6), M_steel, c))
        for x in (-7, 0, 7):
            tr.append(cyl('cable', 0.01, 2.2, (x, y, H - 1.9), M_steel, c, 6))
            li.append(cyl('lampshade', 0.6, 0.35, (x, y, H - 3.1), M_steel, c, 20, r2=0.2))
            li.append(cyl('lamp', 0.5, 0.04, (x, y, H - 3.29), M_light, c, 20))
    join(tr + [l for l in alive(li) if l.name.startswith('lampshade')], 'Trusses'); join([l for l in alive(li) if l.name.startswith('lamp') and not l.name.startswith('lampshade')], 'GymLamps')
    # bleachers on both long sides
    bl = []
    for s in (1, -1):
        for r in range(7):
            xr = s * (W / 2 - 0.9 - (6 - r) * 0.78)
            bl.append(box('bench', (0.62, 26, 0.1), (xr, 0, 0.42 + r * 0.42), M_bleach, c))
            bl.append(box('riser', (0.78, 26, 0.42), (xr + s * 0.08, 0, 0.21 + r * 0.42 - 0.21 * 0), M_steel, c))
    join([b for b in alive(bl) if b.name.startswith('bench')], 'Bleachers'); join([b for b in alive(bl) if b.name.startswith('riser')], 'BleacherFrames')
    # hanging banners (the game prints team / sponsor names on them)
    for i, x in enumerate((-8, -2.7, 2.7, 8)):
        b = plane_uv('Banner_%d' % i, 3.2, 4.5, (x, L / 2 - 0.3, H - 3.4), M_banner, c)
        b.rotation_euler = (math.radians(90), 0, 0)   # face into the gym (-Y)
        uv = b.data.uv_layers[0].data
        for poly in b.data.polygons:
            for k, li_ in enumerate(poly.loop_indices):
                uv[li_].uv = [(0, 0), (1, 0), (1, 1), (0, 1)][k]
    # basketball hoops at both ends (it's a multi-sport gym)
    for s in (1, -1):
        box('bb', (1.8, 0.05, 1.05), (0, s * (L / 2 - 1.6), 3.4), M_glass, c)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.23, minor_radius=0.012, location=(0, s * (L / 2 - 1.9), 3.05))
        rim = bpy.context.object; rim.data.materials.append(M_rim); put(rim, c)
        box('bbarm', (0.12, 1.4, 0.12), (0, s * (L / 2 - 0.9), 3.6), M_steel, c)
    M_win = emissive_mat('GymWindow', (0.75, 0.85, 1.0), 2.2)
    M_pad = material('WallPad', color=(0.1, 0.22, 0.55), rough=0.85)
    M_exit = emissive_mat('ExitSign', (0.1, 0.9, 0.3), 3.0)
    M_door = material('Door', color=(0.22, 0.24, 0.27), rough=0.5, metal=0.4)
    dec = []
    for s in (1, -1):
        for k in range(6):
            dec.append(box('win', (0.05, 3.2, 1.6), (s * (W / 2 - 0.16), -12.5 + k * 5, H - 2.6), M_win, c))
        dec.append(box('pad', (W - 1, 0.1, 2.0), (0, s * (L / 2 - 0.2), 1.0), M_pad, c))
        dec.append(box('door', (1.8, 0.06, 2.2), (s * 8, s * (L / 2 - 0.18), 1.1), M_door, c))
        dec.append(box('exit', (0.6, 0.06, 0.22), (s * 8, s * (L / 2 - 0.2), 2.5), M_exit, c))
    join(pick(dec, M_win), 'GymWindows'); join(pick(dec, M_pad), 'WallPads'); join(pick(dec, M_door), 'Doors'); join(pick(dec, M_exit), 'ExitSigns')
    # scoreboard on the end wall (the game shows the live score on it)
    box('sbframe', (5.4, 0.3, 2.6), (0, -(L / 2 - 0.25), H - 3.2), material('SBFrame', color=(0.04, 0.04, 0.05), rough=0.5), c)
    scr = plane_uv('Jumbotron_g', 5.0, 2.3, (0, -(L / 2 - 0.42), H - 3.2), emissive_mat('Jumbotron', (0.2, 0.25, 0.3), 1.5), c)
    scr.rotation_euler = (math.radians(90), 0, math.pi)   # face into the gym (+Y)
    extras_empty('GymData', {'kind': 'gym'}, c)
    return c


BUILDERS = {'stadium': build_stadium, 'rooftop': build_rooftop, 'park': build_park, 'beach': build_beach, 'gym': build_gym}
SKIES = {'stadium': dict(sun_elev_deg=-8, sun_rot_deg=0, night=True, stars=1.0),
         'rooftop': dict(sun_elev_deg=2.5, sun_rot_deg=200, strength=0.6, clouds=0.35, tint=(1.0, 0.92, 0.85)),
         'park': dict(sun_elev_deg=38, sun_rot_deg=130, strength=0.35, clouds=0.55),
         'beach': dict(sun_elev_deg=6, sun_rot_deg=95, strength=0.5, clouds=0.45, tint=(1.05, 0.95, 0.88))}


def build(map_ids):
    for mid in map_ids:
        c = BUILDERS[mid]()
        # v0.8: maps with a photoreal sky (blender/import_skies.py wrote sky_<id>_bg.webp) keep it
        if mid in SKIES and not os.path.exists(os.path.join(HDRI, 'sky_%s_bg.webp' % mid)):
            bake_sky(mid, **SKIES[mid])
        export_map(mid, c)


if __name__ == '__main__' and bpy.app.background:
    build(list(BUILDERS))
