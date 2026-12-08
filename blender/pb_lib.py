"""Shared helpers for the Pickleball 3D Blender build scripts (Blender 5.2, background mode).

Coordinate convention: build in Blender Z-up. The glTF exporter converts to Y-up:
three(x, y, z) = blender(x, z, -y). So "forward" for a character (three -Z) is Blender +Y,
and a paddle's face normal (three +Z) is Blender -Y.
"""
import bpy, bmesh, os, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MODELS = os.path.join(ROOT, 'assets', 'models')
PREVIEWS = os.path.join(HERE, 'previews')
os.makedirs(MODELS, exist_ok=True)
os.makedirs(PREVIEWS, exist_ok=True)
RNG = np.random.default_rng(7)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------- textures (numpy)
def fbm(h, w, octaves=5, base=4, seed=0, tile=True):
    """Tileable fractal value noise in [0,1], shape (h, w)."""
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        gy, gx = base * 2 ** o, base * 2 ** o * max(1, w // h)
        g = rng.random((gy, gx)).astype(np.float32)
        ys = np.linspace(0, gy, h, endpoint=False); xs = np.linspace(0, gx, w, endpoint=False)
        y0 = np.floor(ys).astype(int); x0 = np.floor(xs).astype(int)
        fy = ys - y0; fx = xs - x0
        fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
        y1 = (y0 + 1) % gy; x1 = (x0 + 1) % gx
        a = g[y0][:, x0]; b = g[y0][:, x1]; c = g[y1][:, x0]; d = g[y1][:, x1]
        top = a + (b - a) * fx[None, :]; bot = c + (d - c) * fx[None, :]
        out += amp * (top + (bot - top) * fy[:, None]); tot += amp; amp *= 0.5
    return out / tot


def height_to_normal(hgt, strength=2.0):
    """Tangent-space normal map (RGB in [0,1]) from a height field (wraps)."""
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * strength
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(hgt)], -1)  # +y up in image space (numpy row 0 = bottom in Blender)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def make_image(name, arr, non_color=False):
    """arr: (h, w, 3|4) float in [0,1], row 0 = bottom of the image (Blender convention)."""
    h, w = arr.shape[:2]
    if arr.ndim == 2:
        arr = np.repeat(arr[:, :, None], 3, 2)
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    img.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    img.file_format = 'PNG'
    img.pack()
    return img


# ---------------------------------------------------------------- materials
def material(name, color=(1, 1, 1), rough=0.6, metal=0.0, base_tex=None, normal_tex=None,
             rough_tex=None, normal_strength=1.0, alpha_tex=False, double_sided=False, emissive=None):
    m = bpy.data.materials.new(name)
    m.use_backface_culling = not double_sided
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emissive:
        bsdf.inputs['Emission Color'].default_value = (*emissive[0], 1)
        bsdf.inputs['Emission Strength'].default_value = emissive[1]
    if base_tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = base_tex
        if color != (1, 1, 1):  # tint: glTF exports baseColorFactor * texture
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(t.outputs['Color'], mix.inputs[6]); mix.inputs[7].default_value = (*color, 1)
            nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        else:
            nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha_tex:
            nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
            m.surface_render_method = 'DITHERED'
    if rough_tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = rough_tex
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])  # glTF: roughness in G
    if normal_tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = normal_tex
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(t.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def rough_image(name, arr2d):
    """Pack a roughness field into the G channel (glTF metallicRoughness layout)."""
    h, w = arr2d.shape
    rgb = np.stack([np.zeros_like(arr2d), arr2d, np.zeros_like(arr2d)], -1)
    return make_image(name, rgb, non_color=True)


# ---------------------------------------------------------------- mesh helpers
def mesh_object(name, verts, faces, uvs=None, mat=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    fix_normals(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        loop_uv = np.array([uvs[me.loops[i].vertex_index] for i in range(len(me.loops))], np.float32)
        uvl.data.foreach_set('uv', loop_uv.ravel())
    if mat:
        me.materials.append(mat)
    if smooth:
        me.shade_smooth()
    return ob


def fix_normals(me):
    """Make face winding consistent and outward (closed or open shells)."""
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); me.update()


def apply_modifiers(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for md in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
    ob.select_set(False)


def link(ob):
    if ob.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(ob)


# ---------------------------------------------------------------- export / preview
def export_glb(name, objects=None, animations=False, quality=82, **kw):
    """kw: extra / overriding glTF exporter options (e.g. export_extras=True, export_morph_normal=False)."""
    path = os.path.join(MODELS, name)
    bpy.ops.object.select_all(action='DESELECT')
    if objects:
        for o in objects:
            o.select_set(True)
    opts = dict(
        filepath=path, export_format='GLB', use_selection=bool(objects),
        export_image_format='WEBP', export_image_quality=quality,
        export_yup=True, export_apply=False, export_normals=True, export_tangents=False,
        export_materials='EXPORT', export_skins=True, export_morph=True, export_morph_normal=True,
        export_animations=animations, export_animation_mode='ACTIONS', export_draco_mesh_compression_enable=False,
        export_attributes=True)
    opts.update(kw)
    bpy.ops.export_scene.gltf(**opts)
    print('exported', path, os.path.getsize(path) // 1024, 'KB')
    return path


def save_blend(name):
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, name), compress=True)


def preview(name, target=(0, 0, 1), dist=3.0, yaw=30, pitch=10, lens=50, res=(900, 1100), hdr_strength=1.0):
    """Quick EEVEE render for checking the model (not exported)."""
    sc = bpy.context.scene
    try:
        sc.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        pass
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    world = bpy.data.worlds.new('PreviewWorld'); sc.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (0.32, 0.36, 0.42, 1); bg.inputs['Strength'].default_value = 0.9 * hdr_strength
    cam = bpy.data.cameras.new('cam'); cam.lens = lens
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
    y, p = math.radians(yaw), math.radians(pitch)
    tx, ty, tz = target
    co.location = (tx + dist * math.sin(y) * math.cos(p), ty + dist * math.cos(y) * math.cos(p), tz + dist * math.sin(p))
    d = (tx - co.location[0], ty - co.location[1], tz - co.location[2])
    import mathutils
    co.rotation_euler = mathutils.Vector(d).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = co
    for i, (rot, e) in enumerate([((50, 0, 40), 3.0), ((60, 0, -140), 1.5)]):
        ld = bpy.data.lights.new('key%d' % i, 'SUN'); ld.energy = e
        lo = bpy.data.objects.new('key%d' % i, ld); lo.rotation_euler = [math.radians(a) for a in rot]
        sc.collection.objects.link(lo)
    sc.render.filepath = os.path.join(PREVIEWS, name)
    bpy.ops.render.render(write_still=True)
    for o in [co] + [o for o in sc.collection.objects if o.name.startswith('key')]:
        bpy.data.objects.remove(o)
