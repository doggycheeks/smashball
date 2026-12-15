# Imports the game's glTF exports (unreal/assets/ue/, written by unreal/tools/export_assets.py) into the Unreal
# project: one level per map (the court + the map's scene, placed as in the browser game), plus the shared models.
# Run headless (no editor window), from unreal/DinkUE:
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_assets.py" -unattended -nosplash -nullrhi -nosound
# DINK_ONLY=park,gym imports only those maps. The imported Content/Dink/ is generated: not committed.
import os
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
UE = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue'))
MAPS = ['park', 'beach', 'rooftop', 'gym', 'stadium', 'wimbledon']
ONLY = [m for m in os.environ.get('DINK_ONLY', '').split(',') if m]


LOGF = os.environ.get('DINK_LOG')


def log(msg):
    unreal.log_warning('DINKIMPORT ' + msg)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(msg + '\n')


def wait():
    unreal.InterchangeManager.get_interchange_manager_scripted().wait_until_all_tasks_done(False)   # (the argument is "cancel")


def import_scene(glb, content_path):
    mgr = unreal.InterchangeManager.get_interchange_manager_scripted()
    src = unreal.InterchangeManager.create_source_data(glb)
    p = unreal.ImportAssetParameters()
    p.is_automated = True
    p.replace_existing = True
    mgr.import_scene(content_path, src, p)
    wait()


def import_map(mid):
    les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    level = '/Game/Dink/Levels/L_' + mid
    if unreal.EditorAssetLibrary.does_asset_exist(level):
        unreal.EditorAssetLibrary.delete_asset(level)
    if not les.new_level(level):
        log('could not create ' + level)
        return
    log('level ' + level)
    import_scene(os.path.join(UE, 'models', 'court.glb'), '/Game/Dink/Court')
    log('court imported')
    import_scene(os.path.join(UE, 'models', 'map_' + mid + '.glb'), '/Game/Dink/Maps/' + mid)
    les.save_current_level()
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
    log('%s: %d actors' % (mid, len(actors)))


import traceback
for m in MAPS:
    if not ONLY or m in ONLY:
        try:
            import_map(m)
        except Exception:
            log(traceback.format_exc())
unreal.EditorAssetLibrary.save_directory('/Game/Dink')
import sys
sys.path.insert(0, HERE)
import export_rig, export_crowd, import_athlete, import_audio_fx, import_ui, import_lightmaps, import_paddle_ball, import_designs   # athlete / paddles / ball, rig + crowd seat text, sounds + fx materials, lobby fonts + backdrop, the maps' baked AO, paddle / ball designs, clothing designs (M_Garment + garment_y.txt)
log('rig: ' + export_rig.run())
log('crowd: ' + export_crowd.run())
if not ONLY:
    import_athlete.run()
    import_audio_fx.run()
import_ui.run()
import_lightmaps.run()
import_paddle_ball.run()
import_designs.run()
import make_materials   # the game's own materials (court shader, sky dome, tint)
make_materials.run()
log('done')
