"""Render a contact sheet of the animation clips (checking tool, not part of the export).
Run:  Blender --background blender/athlete.blend --python blender/preview_anims.py
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector
import pb_anims
from pb_lib import PREVIEWS

rig = bpy.data.objects['Armature']
show = {'Body', 'Shirt_tee', 'Shorts', 'Shoes', 'Hair_short'}
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.hide_render = o.name not in show
        for k in (o.data.shape_keys.key_blocks[1:] if o.data.shape_keys else []):
            k.value = 0
if not bpy.data.actions.get('forehand'):
    pb_anims.build_all(rig)
import json
_seq = json.loads(os.environ.get('PB_SEQ', '[]'))
SAMPLES = [tuple(x[:2]) for x in _seq]
VIEWS = [math.radians(x[2]) for x in _seq]
_unused = [('idle', 0), ('ready', 0), ('run', 0.08), ('run', 0.25), ('backpedal', 0.1), ('shuffle', 0.12),
           ('forehand', 0.14), ('forehand', 0.27), ('forehand', 0.46), ('backhand', 0.14), ('backhand', 0.27), ('backhand', 0.46),
           ('overhead', 0.16), ('overhead', 0.3), ('volley', 0.16), ('dink', 0.25), ('serve', 0.16), ('serve', 0.32),
           ('lunge', 0.3), ('lunge_l', 0.3), ('celebrate', 0.5), ('disappoint', 0.7)]
sc = bpy.context.scene
try: sc.render.engine = 'BLENDER_EEVEE'
except TypeError: pass
W, H = 240, 330
sc.render.resolution_x, sc.render.resolution_y = W, H
world = bpy.data.worlds.new('w'); sc.world = world
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.4, 0.46, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 40
yaw = math.radians(35)
cam.location = (math.sin(yaw) * 3.4, math.cos(yaw) * 3.4, 1.25)
cam.rotation_euler = (Vector((0, 0, 0.85)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
for i, rot in enumerate([(50, 0, 40), (60, 0, -140)]):
    l = bpy.data.objects.new('l%d' % i, bpy.data.lights.new('l%d' % i, 'SUN')); l.data.energy = 3 - i * 1.5
    l.rotation_euler = [math.radians(a) for a in rot]; sc.collection.objects.link(l)
cols = int(os.environ.get('PB_COLS', '8')); rows = math.ceil(len(SAMPLES) / cols)
sheet = np.zeros((rows * H, cols * W, 4), np.float32)
tmp = os.path.join(PREVIEWS, '_tmp.png')
for n, (clip, t) in enumerate(SAMPLES):
    yaw = VIEWS[n] if 'VIEWS' in globals() else yaw
    cam.location = (math.sin(yaw) * 3.0, math.cos(yaw) * 3.0, 1.1)
    cam.rotation_euler = (Vector((0, 0, 0.85)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    rig.animation_data.action = bpy.data.actions[clip]
    sc.frame_set(1 + round(t * 30))
    sc.render.filepath = tmp; bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp); px = np.array(img.pixels[:], np.float32).reshape(H, W, 4); bpy.data.images.remove(img)
    r, c = n // cols, n % cols
    sheet[(rows - 1 - r) * H:(rows - r) * H, c * W:(c + 1) * W] = px
out = bpy.data.images.new('sheet', cols * W, rows * H, alpha=True)
out.pixels.foreach_set(sheet.ravel()); out.filepath_raw = os.path.join(PREVIEWS, os.environ.get('PB_OUT', 'anims.png')); out.file_format = 'PNG'; out.save()
print('sheet saved', [f'{c}@{t}' for c, t in SAMPLES])
