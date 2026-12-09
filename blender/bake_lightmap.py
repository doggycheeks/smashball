"""Baked ambient occlusion lightmaps for the Blender-built maps (v2.22, graphics update 3).

Called by build_maps.export_map() before the glTF export (PB_LIGHTMAP=0 skips it, PB_LIGHTMAP_RES sets the size). The maps looked flat: nothing went
darker where surfaces meet (stands on the ground, steps of the bleachers, props on the deck, corners of walls). For every
static mesh near the court this adds a second UV map 'LM' (Blender's Lightmap Pack: every face its own island, all
objects in one atlas), bakes Cycles ambient occlusion (distance AO_DIST) into one grey image and saves it as
assets/lightmaps/lm_<map>.webp. The glTF export carries 'LM' as TEXCOORD_1; the game (maps.js) uses the image as the
aoMap of those meshes on channel 1. Objects without a UV map get a plain one first, so 'LM' is always the second.
Lightmaps are the standard way engines (Unreal too) store baked light: the same image and UV set carry over.
"""
import bpy, math, os, time
import numpy as np
from mathutils import Vector

AO_DIST = 2.5          # m: how far away a surface still shades
SAMPLES = 128
REACH = 70.0           # m from the court centre: farther objects (skyline, hills, far buildings) are left out
SKIP = ('Jumbotron', 'AdBoard', 'Banner', 'Ocean', 'Foam', 'Sky', 'Bulb', 'Leaves', 'Frond', 'frond', 'ChainLink', 'fence',
        'Skyline', 'Hills', 'Flag', 'Cloud', 'Glass', 'Window', 'Lens', 'WimClock')   # (a triangle-fan disc: each wedge its own island showed seams)
SKIP_MAT = ('ChainLink', 'Bulb', 'Glass', 'Water', 'Ocean', 'Leaves', 'Frond', 'PalmFrond', 'Neon', 'FloodLight', 'GymLight',
            'Umbrella', 'Sky', 'Cloud')


def eligible(o):
    if o.type != 'MESH' or not o.data.polygons: return False
    if any(s in o.name for s in SKIP) or o.name.startswith('PH'): return False   # (Poly Haven props / trees: instanced in the game)
    if any(m and any(s in m.name for s in SKIP_MAT) for m in o.data.materials): return False
    if any(getattr(m, 'surface_render_method', '') == 'BLENDED' for m in o.data.materials if m): return False   # see-through
    pts = np.array([o.matrix_world @ Vector(c) for c in o.bound_box])
    near = np.hypot(np.clip(0, pts[:, 0].min(), pts[:, 0].max()), np.clip(0, pts[:, 1].min(), pts[:, 1].max()))
    return near < REACH


def bake(c, map_id, out_dir, res=4096):
    t0 = time.time()
    objs = [o for o in c.all_objects if eligible(o)]
    if not objs: return None
    vl = bpy.context.view_layer
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    # modifiers applied and data made single-user (shared meshes would share the atlas islands)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target='MESH')
    for o in objs:
        me = o.data
        if not me.uv_layers: me.uv_layers.new(name='UVMap')
        lm = me.uv_layers.get('LM') or me.uv_layers.new(name='LM')
        me.uv_layers.active = lm
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.lightmap_pack(PREF_CONTEXT='ALL_FACES', PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False,
                             PREF_BOX_DIV=48, PREF_MARGIN_DIV=0.3)
    bpy.ops.object.mode_set(mode='OBJECT')
    img = bpy.data.images.new('LM_' + map_id, res, res, alpha=False, float_buffer=False)
    img.generated_color = (1, 1, 1, 1)
    # every material of these objects gets an active image node -> the bake target (removed again afterwards)
    added = []
    for o in objs:
        for m in o.data.materials:
            if not m or not m.use_nodes or any(n is m for n, _ in added): continue
            n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; m.node_tree.nodes.active = n; added.append((m, n))
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
    if sc.world is None: sc.world = bpy.data.worlds.new('W')
    sc.world.light_settings.distance = AO_DIST
    sc.render.bake.margin = 6; sc.render.bake.use_clear = False; sc.render.bake.target = 'IMAGE_TEXTURES'
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]
    bpy.ops.object.bake(type='AO', margin=6, use_clear=False)
    for m, n in added: m.node_tree.nodes.remove(n)
    for o in objs:   # the original UVs stay first (TEXCOORD_0), 'LM' second
        uv = o.data.uv_layers; uv.active = uv[0]; uv[0].active_render = True
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'lm_%s.webp' % map_id)
    img.filepath_raw = path; img.file_format = 'WEBP'
    sc.render.image_settings.quality = 85
    img.save()
    print('lightmap', map_id, len(objs), 'objects', res, 'px', os.path.getsize(path) // 1024, 'KB', '%.0f s' % (time.time() - t0))
    return path
