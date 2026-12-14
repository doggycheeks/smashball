# The maps' baked ambient occlusion (maps.js mapSurfaceMat, blender/bake_lightmap.py): imports the lightmaps
# (unreal/assets/ue/lightmaps/lm_<map>.png, written by unreal/tools/export_assets.py from the browser game's
# assets/lightmaps/*.webp) as /Game/Dink/Lightmaps/lm_<map> (linear, like three's NoColorSpace; clamped) and makes each
# map material whose meshes all have the second UV set ('LM') use it as its glTF occlusion texture on UV 1. Material
# AO darkens the sky / ambient light where surfaces meet (bleacher steps, stands on the ground, props, corners). Not on
# the stadium's ad boards (a 2nd UV of their own), nor on materials shared with meshes without the 2nd UV (the Poly
# Haven props: they would sample the atlas at their first UV). The glTF import leaves 'bHasOcclusionTexture' off (a
# static switch: it can't be turned on at runtime), so this runs after the maps are imported.
# Run headless from unreal/DinkUE (import_assets.py runs it too, after the maps):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_lightmaps.py" -unattended -nosplash -nullrhi -nosound
import os
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
UE = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue'))
LM = os.path.join(UE, 'lightmaps')
LOGF = os.environ.get('DINK_LOG')


def log(s):
    unreal.log('DINK ' + s)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(s + '\n')


def glb_uv_materials(path):
    import json, struct
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack_from('<I', data, 12)[0]
    g = json.loads(data[20:20 + n])
    names = [m.get('name', '') for m in g.get('materials', [])]
    yes, no = set(), set()
    for mesh in g.get('meshes', []):
        for p in mesh.get('primitives', []):
            if 'material' not in p:
                continue
            (yes if 'TEXCOORD_1' in p.get('attributes', {}) else no).add(names[p['material']])
    return yes, no


def run():
    if not os.path.isdir(LM):
        log('lightmaps: no ' + LM + ' (run unreal/tools/export_assets.py)')
        return
    names = sorted(f for f in os.listdir(LM) if f.startswith('lm_') and f.endswith('.png'))
    tasks = []
    for f in names:
        t = unreal.AssetImportTask()
        t.set_editor_property('filename', os.path.join(LM, f))
        t.set_editor_property('destination_path', '/Game/Dink/Lightmaps')
        t.set_editor_property('replace_existing', True)
        t.set_editor_property('automated', True)
        t.set_editor_property('save', True)
        tasks.append(t)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    n = 0
    for f in names:
        tex = unreal.load_asset('/Game/Dink/Lightmaps/' + f[:-4])
        if not tex:
            log('lightmaps: missing ' + f)
            continue
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('address_x', unreal.TextureAddress.TA_CLAMP)
        tex.set_editor_property('address_y', unreal.TextureAddress.TA_CLAMP)
        tex.set_editor_property('never_stream', True)   # (one atlas per map, always on screen)
        unreal.EditorAssetLibrary.save_loaded_asset(tex)
        n += 1
    log('lightmaps: %d imported' % n)
    for f in names:
        apply(f[3:-4])


def apply(mid):
    EAL = unreal.EditorAssetLibrary
    MEL = unreal.MaterialEditingLibrary
    tex = unreal.load_asset('/Game/Dink/Lightmaps/lm_' + mid)
    if not tex or not EAL.does_directory_exist('/Game/Dink/Maps/%s/map_%s/Materials' % (mid, mid)):
        log('lightmaps: %s not imported yet' % mid)
        return
    # which materials sit on primitives with / without the 2nd UV set: read from the map's .glb (the editor's mesh
    # API doesn't report UV sets in a headless run)
    with_lm, without = glb_uv_materials(os.path.join(UE, 'models', 'map_%s.glb' % mid))
    mats = {}
    for path in EAL.list_assets('/Game/Dink/Maps/%s/map_%s/Materials' % (mid, mid), recursive=True, include_folder=False):
        mi = unreal.load_asset(path)
        if isinstance(mi, unreal.MaterialInstanceConstant):
            mats[mi.get_name()] = mi
    done, mixed = 0, []
    for key in sorted(with_lm):
        mi = mats.get(key)
        if not mi:
            continue
        if key in without:
            mixed.append(key)
            continue
        if mi.get_name().startswith('AdBoard') or 'OcclusionTexture' not in [str(x) for x in MEL.get_texture_parameter_names(mi)]:
            continue
        MEL.set_material_instance_static_switch_parameter_value(mi, 'bHasOcclusionTexture', True)
        MEL.set_material_instance_texture_parameter_value(mi, 'OcclusionTexture', tex)
        MEL.set_material_instance_scalar_parameter_value(mi, 'OcclusionTexture_TexCoord', 1.0)
        MEL.set_material_instance_scalar_parameter_value(mi, 'OcclusionStrength', 1.0)
        MEL.update_material_instance(mi)
        EAL.save_loaded_asset(mi)
        done += 1
    log('lightmaps: %s - baked AO on %d materials (%d shared with meshes without the 2nd UV, left out: %s)' % (mid, done, len(mixed), ', '.join(mixed)))


if __name__ == '__main__':
    run()
