"""Photoreal park trees (v0.8): Poly Haven 'island_tree_01' + 'island_tree_02' (CC0, polyhaven.com), cut down
from ~1.1-1.6 M triangles to ~20 k each so dozens can stand around the park at 60 FPS.

  trunk   -> decimated (collapse) to ~4 k tris
  leaves  -> 44 k modelled leaves (24 tris each, no alpha): keep 1 in KEEP_LEAF, each rebuilt as a 4-triangle
             hexagon along the leaf's own principal axes (least-squares UV -> 3D affine fit of the original
             leaf), enlarged so the canopy stays full
  twigs   -> dropped (the main branches are part of the trunk mesh and the canopy hides the rest)
Textures are resized to 512 px; leaves are double sided.
Result: blender/polyhaven/trees.blend with objects PHTree<n>_Trunk / _Leaves (origin at the base).

Run:  PB_TREE_SRC=/path/with/island_tree_01/model.gltf Blender --background --factory-startup --python blender/import_trees.py
"""
import bpy, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'polyhaven')
SRC = os.environ.get('PB_TREE_SRC', '')
KEEP_LEAF, TRUNK_RATIO, TEX = 7, 0.12, 512
rng = np.random.default_rng(7)


def components(nv, edges):
    """Connected components of a vertex graph (label propagation, vectorised)."""
    lab = np.arange(nv)
    a, b = edges[:, 0], edges[:, 1]
    while True:
        m = np.minimum(lab[a], lab[b])
        new = lab.copy(); np.minimum.at(new, a, m); np.minimum.at(new, b, m)
        new = new[new]                                    # pointer jumping
        if np.array_equal(new, lab): return lab
        lab = new


def cards_to_quads(obj, mat_index, keep, grow, name):
    """Every connected card using material `mat_index` -> one UV-fitted quad (1 in `keep` survive)."""
    me = obj.data
    nv, nl, npoly = len(me.vertices), len(me.loops), len(me.polygons)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ed = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
    lv = np.empty(nl, np.int64); me.loops.foreach_get('vertex_index', lv)
    uv = np.empty(nl * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    pm = np.empty(npoly, np.int64); me.polygons.foreach_get('material_index', pm)
    ls = np.empty(npoly, np.int64); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(npoly, np.int64); me.polygons.foreach_get('loop_total', lt)
    sel = np.repeat(pm == mat_index, lt)                  # loops of this material
    vuv = np.zeros((nv, 2), np.float32); vuv[lv[sel]] = uv[sel]
    used = np.zeros(nv, bool); used[lv[sel]] = True
    lab = components(nv, ed)
    ids = np.unique(lab[used]); ids = ids[rng.random(len(ids)) < 1.0 / keep]
    remap = -np.ones(nv, np.int64); remap[ids] = np.arange(len(ids))
    vk = np.where(used & (remap[lab] >= 0))[0]; g = remap[lab[vk]]; K = len(ids)
    P, U = co[vk].astype(np.float64), vuv[vk].astype(np.float64)
    cnt = np.bincount(g, minlength=K)[:, None]
    Pm = np.zeros((K, 3)); np.add.at(Pm, g, P); Pm /= cnt
    Um = np.zeros((K, 2)); np.add.at(Um, g, U); Um /= cnt
    dP, dU = P - Pm[g], U - Um[g]
    Suu = np.zeros((K, 2, 2)); np.add.at(Suu, g, dU[:, :, None] * dU[:, None, :])
    Spu = np.zeros((K, 3, 2)); np.add.at(Spu, g, dP[:, :, None] * dU[:, None, :])
    A = Spu @ np.linalg.pinv(Suu + np.eye(2) * 1e-9)       # 3 x 2: UV -> position
    # the leaf's principal axes in UV space -> a hexagon that follows its silhouette (tip, shoulders, base)
    w, V = np.linalg.eigh(Suu / cnt[:, :, None])            # ascending eigenvalues
    e1, e2 = V[:, :, 1], V[:, :, 0]
    p1 = np.abs(np.einsum('nj,nj->n', dU, e1[g])); p2 = np.abs(np.einsum('nj,nj->n', dU, e2[g]))
    a = np.zeros(K); np.maximum.at(a, g, p1); b = np.zeros(K); np.maximum.at(b, g, p2)
    HEX = ((1, 0), (0.45, 1), (-0.45, 1), (-1, 0), (-0.45, -1), (0.45, -1))
    off = np.stack([e1 * (a * s1)[:, None] + e2 * (b * s2)[:, None] for s1, s2 in HEX], 1)   # K x 6 x 2 (UV offsets)
    uvc = Um[:, None, :] + off                                # texture: the leaf itself
    pos = Pm[:, None, :] + np.einsum('kij,kcj->kci', A, off * grow)   # geometry: enlarged leaf
    verts = pos.reshape(-1, 3); faces = np.arange(K * 6).reshape(K, 6)
    m2 = bpy.data.meshes.new(name); m2.from_pydata(verts.tolist(), [], faces.tolist())
    uvl = m2.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', uvc.reshape(-1).astype(np.float32))
    o2 = bpy.data.objects.new(name, m2); bpy.context.scene.collection.objects.link(o2)
    print('  %s: %d leaves -> %d hexagons' % (name, len(np.unique(lab[used])), K))
    return o2


def resized(img, size):
    im = img.copy(); im.scale(min(size, im.size[0]), min(size, im.size[1])); im.pack(); return im


def leaf_material(name, diff):
    m = bpy.data.materials.new(name); m.use_backface_culling = False
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = resized(diff, TEX)
    nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.75
    return m


def bark_material(name, diff, nor):
    m = bpy.data.materials.new(name); nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = resized(diff, TEX); nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    if nor:
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = resized(nor, TEX); n.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = 0.9
    return m


def first_image(mat, kind):
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and kind in n.image.name: return n.image
    return None


bpy.ops.wm.read_factory_settings(use_empty=True)
made = []
for k, pid in enumerate(('island_tree_01', 'island_tree_02'), 1):
    path = os.path.join(SRC, pid, 'model.gltf')
    bpy.ops.import_scene.gltf(filepath=path)
    src = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith(pid)][0]
    bpy.context.view_layer.update()
    mats = [m.name for m in src.data.materials]
    mi = {('leaves' if m.endswith('_leaves') else 'twigs' if m.endswith('_branches') else 'trunk'): i for i, m in enumerate(mats)}
    print(pid, mats)
    M = {key: src.data.materials[i] for key, i in mi.items()}
    leaves = cards_to_quads(src, mi['leaves'], KEEP_LEAF, KEEP_LEAF ** 0.5 * 0.82, 'PHTree%d_Leaves' % k)
    leaves.data.materials.append(leaf_material('PHLeaves%d' % k, first_image(M['leaves'], 'diff')))
    # trunk: copy, drop the other materials' faces, decimate
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); bpy.context.view_layer.objects.active = src
    bpy.ops.object.duplicate(); trunk = bpy.context.object; trunk.name = 'PHTree%d_Trunk' % k
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    for p in trunk.data.polygons: p.select = p.material_index != mi['trunk']
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='FACE'); bpy.ops.object.mode_set(mode='OBJECT')
    d = trunk.modifiers.new('dec', 'DECIMATE'); d.ratio = TRUNK_RATIO; bpy.ops.object.modifier_apply(modifier='dec')
    bark = bark_material('PHBark%d' % k, first_image(M['trunk'], 'diff'), first_image(M['trunk'], 'nor'))
    trunk.data.materials.clear(); trunk.data.materials.append(bark)
    # same transform as the source, origin at the base of the trunk
    leaves.matrix_world = src.matrix_world.copy()
    zmin = min((trunk.matrix_world @ v.co).z for v in trunk.data.vertices)
    for o in (trunk, leaves):
        bpy.context.view_layer.update(); o.data.transform(o.matrix_world); o.matrix_world.identity()
        o.data.transform(__import__('mathutils').Matrix.Translation((0, 0, -zmin)))
        o.location = (k * 8, 0, 0)
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print('   %-18s %6d tris' % (o.name, tris))
    bpy.data.objects.remove(src)
    made += [trunk, leaves]
for o in list(bpy.context.scene.objects):
    if o not in made: bpy.data.objects.remove(o)
bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
os.makedirs(OUT, exist_ok=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'trees.blend'), compress=True)
print('saved', os.path.join(OUT, 'trees.blend'), os.path.getsize(os.path.join(OUT, 'trees.blend')) // 1024, 'KB')
