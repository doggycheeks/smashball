# The lobby UI's assets: the browser game's fonts (Fonts/*.ttf copied to Content/DinkRaw/Fonts, staged as plain files
# and loaded at run time by DinkUI.cpp - Unreal's font importer opens a dialog, which crashes a headless run) and M_Stage (the lobby athlete capture with its alpha flipped; painted by
# DinkLobby.cpp at run time like index.html's .backdrop).
# Run headless from unreal/DinkUE (import_assets.py runs it too):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_ui.py" -unattended -nosplash -nullrhi -nosound
import os
import traceback
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.normpath(os.path.join(HERE, '..', 'Fonts'))
LOGF = os.environ.get('DINK_LOG')
EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary


def log(s):
    unreal.log('DINK ' + s)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(s + '\n')


def fonts():
    import shutil
    dst = os.path.normpath(os.path.join(HERE, '..', 'Content', 'DinkRaw', 'Fonts'))
    os.makedirs(dst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(FONTS)):
        if f.endswith('.ttf'):
            shutil.copyfile(os.path.join(FONTS, f), os.path.join(dst, f))
            n += 1
    log('fonts: %d copied to Content/DinkRaw/Fonts' % n)


def stage():
    """M_Stage: draws the lobby's athlete capture on the HUD. The scene capture's alpha is 1 - coverage, so
    the material flips it (opacity = 1 - A). Premultiplied (alpha composite: colour + backdrop x (1 - opacity)): the
    capture's colour is already over black, and glowing effects (additive, they leave the alpha alone) still show."""
    path = '/Game/Dink/Materials/M_Stage'
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    m = unreal.AssetToolsHelpers.get_asset_tools().create_asset('M_Stage', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('material_domain', unreal.MaterialDomain.MD_UI)
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_ALPHA_COMPOSITE)
    t = MEL.create_material_expression(m, unreal.MaterialExpressionTextureSampleParameter2D, -500, 0)
    t.set_editor_property('parameter_name', 'Tex')
    t.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    t.set_editor_property('texture', unreal.load_asset('/Engine/EngineResources/WhiteSquareTexture'))
    inv = MEL.create_material_expression(m, unreal.MaterialExpressionOneMinus, -200, 150)
    MEL.connect_material_expressions(t, 'A', inv, '')
    MEL.connect_material_property(t, 'RGB', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(inv, '', unreal.MaterialProperty.MP_OPACITY)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Stage')


def run():
    for f in (fonts, stage):
        try:
            f()
        except Exception:
            log(traceback.format_exc())


if __name__ == '__main__':
    run()
    log('ui done')
