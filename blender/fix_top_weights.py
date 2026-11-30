"""v0.8.2: tops must not follow the thighs. Their hem vertices carried ~40-50 % thigh weight, so bending the legs
into the ready crouch pushed the back of a sweater / hoodie / jersey out like a skirt. Thigh weight -> hips.
Run on the saved rig:  Blender --background blender/athlete.blend --python blender/fix_top_weights.py
(then re-export athlete.glb; build_character.py applies the same rule when it rebuilds from scratch)."""
import bpy
TOPS = ('Shirt_tee', 'Shirt_tank', 'Shirt_long', 'Hoodie', 'Sweater', 'Jersey', 'Polo')


def fix(o):
    hips = o.vertex_groups.get('hips') or o.vertex_groups.new(name='hips')
    thighs = [g for g in o.vertex_groups if g.name.startswith('thigh')]
    moved = 0
    for v in o.data.vertices:
        w = 0.0
        for g in v.groups:
            if o.vertex_groups[g.group].name.startswith('thigh'): w += g.weight
        if w <= 0: continue
        hips.add([v.index], w, 'ADD')
        for tg in thighs: tg.remove([v.index])
        moved += 1
    print('  %-11s %d vertices moved from thighs to hips' % (o.name, moved))


for n in TOPS:
    o = bpy.data.objects.get(n)
    if o: fix(o)
