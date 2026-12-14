# Imports the athlete and the shared models (unreal/assets/ue/models, written by unreal/tools/export_assets.py) as
# Unreal assets under /Game/Dink/Chars and /Game/Dink/Props: every garment / hair / shoe of athlete.glb is its own
# skeletal mesh (the game shows one of each slot per look), with the body-type morphs and the 36 clips.
# Run headless from unreal/DinkUE (import_assets.py runs it too):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_athlete.py" -unattended -nosplash -nullrhi -nosound
import os
import traceback
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
UE = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'models'))
LOGF = os.environ.get('DINK_LOG')
EAL = unreal.EditorAssetLibrary

# skinned files (each garment its own skeletal mesh) and static ones
SKINNED = [('athlete', '/Game/Dink/Chars/Athlete', True), ('bottoms', '/Game/Dink/Chars/Bottoms', False),
           ('shoes', '/Game/Dink/Chars/Shoes', False), ('cosmetics', '/Game/Dink/Chars/Cosmetics', False),
           ('cosmetics_fit', '/Game/Dink/Chars/CosmeticsFit', False)]   # (export_assets.py make_cos_fit: shape keys baked)
STATIC = [('paddles', '/Game/Dink/Props/Paddles'), ('ball', '/Game/Dink/Props/Ball'),
          ('ballmachine', '/Game/Dink/Props/BallMachine'), ('crowd', '/Game/Dink/Props/Crowd')]


def log(msg):
    unreal.log_warning('DINKIMPORT ' + msg)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(msg + '\n')


def pipeline(name, skinned, anims):
    """A copy of the glTF assets pipeline with our settings (saved so the import can name it)."""
    path = '/Game/Dink/Pipelines/' + name
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    src = unreal.load_asset('/Interchange/Pipelines/DefaultGLTFAssetsPipeline.DefaultGLTFAssetsPipeline')
    p = unreal.AssetToolsHelpers.get_asset_tools().duplicate_asset(name, '/Game/Dink/Pipelines', src)
    mp = p.get_editor_property('mesh_pipeline')
    try:
        mp.set_editor_property('combine_skeletal_meshes_behavior', unreal.InterchangeCombineSkeletalMeshesBehavior.DO_NOT_COMBINE)
    except Exception:
        log('combine enum: ' + traceback.format_exc())
    mp.set_editor_property('import_morph_targets', True)
    mp.set_editor_property('build_nanite', False)
    mp.set_editor_property('create_physics_asset', False)
    mp.set_editor_property('import_static_meshes', True)
    mp.set_editor_property('import_skeletal_meshes', True)
    ap = p.get_editor_property('animation_pipeline')
    ap.set_editor_property('import_animations', anims)
    cm = p.get_editor_property('common_meshes_properties')
    cm.set_editor_property('recompute_normals', False)
    cm.set_editor_property('recompute_tangents', True)
    if not skinned:
        cm.set_editor_property('force_all_mesh_as_type', unreal.InterchangeForceMeshType.IFMT_STATIC_MESH)
    EAL.save_asset(path)
    return path


def import_file(glb, dest, pipe):
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(glb)
    prm = unreal.ImportAssetParameters()
    prm.is_automated = True
    prm.replace_existing = True
    ops = prm.get_editor_property('override_pipelines')
    ops.append(unreal.SoftObjectPath(pipe + '.' + pipe.split('/')[-1]))
    ops.append(unreal.SoftObjectPath('/Interchange/Pipelines/DefaultGLTFPipeline.DefaultGLTFPipeline'))
    prm.set_editor_property('override_pipelines', ops)
    mgr.import_asset(dest, src, prm)
    mgr.wait_until_all_tasks_done(False)   # (the argument is "cancel")


def run(only=None):
    skel_a = pipeline('P_SkelAnims', True, True)
    skel = pipeline('P_Skel', True, False)
    stat = pipeline('P_Static', False, False)
    for name, dest, anims in SKINNED:
        if only and name not in only: continue
        if EAL.does_directory_exist(dest):
            EAL.delete_directory(dest)
        import_file(os.path.join(UE, name + '.glb'), dest, skel_a if anims else skel)
        log('%s: %d assets' % (name, len(EAL.list_assets(dest, recursive=True))))
    for name, dest in STATIC:
        if only and name not in only: continue
        if EAL.does_directory_exist(dest):
            EAL.delete_directory(dest)
        import_file(os.path.join(UE, name + '.glb'), dest, stat)
        log('%s: %d assets' % (name, len(EAL.list_assets(dest, recursive=True))))
    EAL.save_directory('/Game/Dink')


if __name__ == '__main__':
    try:
        run([x for x in os.environ.get('DINK_ONLY', '').split(',') if x])   # DINK_ONLY=cosmetics_fit: just those files
    except Exception:
        log(traceback.format_exc())
    log('athlete done')
