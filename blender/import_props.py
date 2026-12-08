"""Photoreal stadium props (v1.4): Poly Haven models (CC0, polyhaven.com), cut down for 60 FPS.

  painted_wooden_bench       -> PHProp_Bench      (player benches)
  plastic_monobloc_chair_01  -> PHProp_Chair      (line-judge chairs)
  metal_trash_can            -> PHProp_TrashCan   (the clean can only, no lid; the file also holds a rusty one)
  plastic_crate_01           -> PHProp_Crate      (ball / equipment crates)
  plastic_bottle_gallon      -> PHProp_Jug        (water jugs)
  potted_plant_01 / _02      -> PHProp_Plant1 / PHProp_Plant2 (courtside greenery; hidden pebbles / dirt cut hard)
Each asset is joined into one object, decimated to a triangle budget, textures resized to 512 px, origin at the
centre of its base. Result: blender/polyhaven/props.blend (appended by build_maps.build_stadium()).

Run:  [PB_PROP_SET=park] PB_PROP_SRC=/folder/with/<asset_id>/<asset_id>_1k.gltf Blender --background --factory-startup --python blender/import_props.py
"""
import bpy, os, sys
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SET = os.environ.get('PB_PROP_SET', 'stadium')   # v2.23.7: 'park' builds the park set into park_props.blend
OUT = os.path.join(HERE, 'polyhaven', 'park_props.blend' if SET == 'park' else 'props.blend')
SRC = os.environ.get('PB_PROP_SRC', '')
TEX = 512
# asset id -> (object name, keep(mesh name) -> decimate ratio or None to drop, triangle budget for the whole prop)
PROPS = {
    'painted_wooden_bench': ('PHProp_Bench', lambda n: 1.0, 1200),
    'plastic_monobloc_chair_01': ('PHProp_Chair', lambda n: 1.0, 2400),
    'metal_trash_can': ('PHProp_TrashCan', lambda n: None if 'rust' in n or 'lid' in n else 1.0, 2400),
    'plastic_crate_01': ('PHProp_Crate', lambda n: 1.0, 2200),
    'plastic_bottle_gallon': ('PHProp_Jug', lambda n: 1.0, 900),
    'potted_plant_01': ('PHProp_Plant1', lambda n: 0.05 if 'pebbles' in n else 1.0, 5000),
    'potted_plant_02': ('PHProp_Plant2', lambda n: 0.04 if 'dirt' in n else 1.0, 3500),
}
# v2.23.7 park set (PB_PROP_SET=park): Poly Haven shrub_02 (variants b + d, ~5k tris each, alpha-card leaves: not
# decimated), wooden_picnic_table, street_lamp_01. 'Plant' in the shrub names = the game thins them on Low.
def _only(prefix): return lambda n: 1.0 if n.startswith(prefix) else None
PARK_PROPS = {
    'shrub_02#b': ('PHProp_PlantShrub1', _only('shrub_02_b'), 6000),
    'shrub_02#d': ('PHProp_PlantShrub2', _only('shrub_02_d'), 6000),
    'wooden_picnic_table': ('PHProp_Picnic', lambda n: 1.0, 2500),
    'street_lamp_01': ('PHProp_Lamp', lambda n: 1.0, 4000),
}
if SET == 'park': PROPS = PARK_PROPS


def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)


def decimate(o, ratio):
    if ratio >= 0.999: return
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = max(0.005, ratio); m.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=m.name)


def build(aid, name, keep, budget):
    aid = aid.split('#')[0]   # 'shrub_02#b': one variant of a multi-mesh asset
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, aid, aid + '_1k.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    meshes, others = [], [o for o in new if o.type != 'MESH']
    for o in [o for o in new if o.type == 'MESH']:
        k = keep(o.name)
        if k is None: bpy.data.objects.remove(o); continue
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)   # (glTF Y-up was converted on import)
        decimate(o, k); meshes.append(o)
    for o in others: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    t0 = tris(ob)
    if t0 > budget: decimate(ob, budget / t0)
    # origin at the centre of the base
    co = [v.co for v in ob.data.vertices]
    base = Vector(((min(c.x for c in co) + max(c.x for c in co)) / 2, (min(c.y for c in co) + max(c.y for c in co)) / 2, min(c.z for c in co)))
    for v in ob.data.vertices: v.co -= base
    ob.location = (0, 0, 0)
    for p in ob.data.polygons: p.use_smooth = True
    print('  %-16s %6d -> %5d tris, %.2f x %.2f x %.2f m' % (name, t0, tris(ob), *ob.dimensions))
    return ob


def main():
    if not SRC: sys.exit('set PB_PROP_SRC')
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    obs = [build(aid, *spec) for aid, spec in PROPS.items()]
    for im in list(bpy.data.images):   # 1k -> 512 px
        if im.source != 'FILE': continue
        if im.size[0] > TEX: im.scale(TEX, max(1, int(im.size[1] * TEX / im.size[0])))
        if im.depth <= 16:   # single-channel maps (plant roughness): the glTF exporter can't re-save those -> plain RGB
            w, h = im.size; new = bpy.data.images.new(im.name + '_rgb', w, h, alpha=False)
            new.pixels.foreach_set(np.array(im.pixels[:], np.float32)); new.colorspace_settings.name = im.colorspace_settings.name
            new.file_format = 'PNG'; im.user_remap(new); bpy.data.images.remove(im); new.name = new.name[:-4]; new.pack()
        else:
            im.pack()
    for o in list(bpy.data.objects):
        if o not in obs: bpy.data.objects.remove(o)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
    print('saved', OUT, os.path.getsize(OUT) // 1024, 'KB')


main()
