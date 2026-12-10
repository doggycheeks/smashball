# Builds the game's own materials (run after import_assets.py; it calls this at the end):
#  - M_CourtSurface: the browser game's court shader (makeCourtModel in src/render/models.js). The court mask texture
#    holds r = grain, g = line paint, b = kitchen; colours come from the parameters Main / Kitchen / Line, set per
#    court theme at run time (ADinkMatch::StyleMap).
#  - M_SkyDome: an unlit, two-sided sky sphere showing a map's photo sky (the .hdr as a cubemap, looked up along the
#    view direction), Intensity scales it.
#  - the sky .hdr files as cubemaps (/Game/Dink/Sky/sky_<id>), also used by the sky light.
import os
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
UE = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue'))
AT = unreal.AssetToolsHelpers.get_asset_tools()
MEL = unreal.MaterialEditingLibrary
EAL = unreal.EditorAssetLibrary


def log(msg):
    unreal.log_warning('DINKMAT ' + msg)


def fresh(name, path, cls, factory):
    full = path + '/' + name
    if EAL.does_asset_exist(full):
        EAL.delete_asset(full)
    return AT.create_asset(name, path, cls, factory)


def node(m, cls, x, y, **props):
    e = MEL.create_material_expression(m, cls, x, y)
    for k, v in props.items():
        e.set_editor_property(k, v)
    return e


def court_material():
    mask = unreal.load_asset('/Game/Dink/Court/court/Textures/court_mask')
    normal = unreal.load_asset('/Game/Dink/Court/court/Textures/court_n')
    if not mask:
        log('court_mask missing: run import_assets.py first')
        return
    mask.set_editor_property('srgb', False)
    mask.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_VECTOR_DISPLACEMENTMAP)
    EAL.save_loaded_asset(mask)
    m = fresh('M_CourtSurface', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    t = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -900, 0, parameter_name='Mask', texture=mask,
             sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    main = node(m, unreal.MaterialExpressionVectorParameter, -900, -300, parameter_name='Main', default_value=unreal.LinearColor(0.024, 0.153, 0.43, 1))
    kit = node(m, unreal.MaterialExpressionVectorParameter, -900, -150, parameter_name='Kitchen', default_value=unreal.LinearColor(0.05, 0.25, 0.6, 1))
    line = node(m, unreal.MaterialExpressionVectorParameter, -900, 300, parameter_name='Line', default_value=unreal.LinearColor(0.69, 0.69, 0.65, 1))
    zone = node(m, unreal.MaterialExpressionLinearInterpolate, -600, -200)
    MEL.connect_material_expressions(main, '', zone, 'A')
    MEL.connect_material_expressions(kit, '', zone, 'B')
    MEL.connect_material_expressions(t, 'B', zone, 'Alpha')
    k1 = node(m, unreal.MaterialExpressionMultiply, -600, 0, const_b=0.55)          # 0.5 + 0.55 r
    MEL.connect_material_expressions(t, 'R', k1, 'A')
    k1a = node(m, unreal.MaterialExpressionAdd, -480, 0, const_b=0.5)
    MEL.connect_material_expressions(k1, '', k1a, 'A')
    zs = node(m, unreal.MaterialExpressionMultiply, -350, -150)
    MEL.connect_material_expressions(zone, '', zs, 'A')
    MEL.connect_material_expressions(k1a, '', zs, 'B')
    k2 = node(m, unreal.MaterialExpressionMultiply, -600, 150, const_b=0.1)           # 0.86 + 0.1 r
    MEL.connect_material_expressions(t, 'R', k2, 'A')
    k2a = node(m, unreal.MaterialExpressionAdd, -480, 150, const_b=0.86)
    MEL.connect_material_expressions(k2, '', k2a, 'A')
    ls = node(m, unreal.MaterialExpressionMultiply, -350, 200)
    MEL.connect_material_expressions(line, '', ls, 'A')
    MEL.connect_material_expressions(k2a, '', ls, 'B')
    paint = node(m, unreal.MaterialExpressionLinearInterpolate, -150, 0)
    MEL.connect_material_expressions(zs, '', paint, 'A')
    MEL.connect_material_expressions(ls, '', paint, 'B')
    MEL.connect_material_expressions(t, 'G', paint, 'Alpha')
    MEL.connect_material_property(paint, '', unreal.MaterialProperty.MP_BASE_COLOR)
    rough = node(m, unreal.MaterialExpressionLinearInterpolate, -150, 250, const_a=0.72, const_b=0.95)   # lines matte (v1.5.8)
    MEL.connect_material_expressions(t, 'G', rough, 'Alpha')
    MEL.connect_material_property(rough, '', unreal.MaterialProperty.MP_ROUGHNESS)
    if normal:
        n = node(m, unreal.MaterialExpressionTextureSample, -400, 450, texture=normal, sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
        MEL.connect_material_property(n, '', unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_CourtSurface')


def tinted_material():
    # texture x Tint (the court's run-off: makeCourtModel sets the Apron material's colour over its texture)
    m = fresh('M_Tinted', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    t = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -600, 0, parameter_name='Tex')
    tex = unreal.load_asset('/Game/Dink/Court/court/Textures/apron_c')
    if tex:
        t.set_editor_property('texture', tex)
    c = node(m, unreal.MaterialExpressionVectorParameter, -600, 250, parameter_name='Tint', default_value=unreal.LinearColor(1, 1, 1, 1))
    mul = node(m, unreal.MaterialExpressionMultiply, -300, 0)
    MEL.connect_material_expressions(t, '', mul, 'A')
    MEL.connect_material_expressions(c, '', mul, 'B')
    MEL.connect_material_property(mul, '', unreal.MaterialProperty.MP_BASE_COLOR)
    r = node(m, unreal.MaterialExpressionScalarParameter, -300, 250, parameter_name='Roughness', default_value=0.85)
    MEL.connect_material_property(r, '', unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Tinted')


def sky_textures():
    out = {}
    for f in sorted(os.listdir(os.path.join(UE, 'sky'))):
        if not f.endswith('.hdr'):
            continue
        task = unreal.AssetImportTask()
        task.filename = os.path.join(UE, 'sky', f)
        task.destination_path = '/Game/Dink/Sky'
        task.automated = True
        task.replace_existing = True
        task.save = True
        AT.import_asset_tasks([task])
        out[f[:-4]] = list(task.imported_object_paths)
    unreal.InterchangeManager.get_interchange_manager_scripted().wait_until_all_tasks_done(False)
    log('skies ' + str(out))


def sky_material():
    cube = unreal.load_asset('/Game/Dink/Sky/sky_park')
    m = fresh('M_SkyDome', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property('two_sided', True)
    m.set_editor_property('is_sky', True)
    cv = node(m, unreal.MaterialExpressionCameraVectorWS, -800, 0)           # surface -> camera; the sky is the other way
    neg = node(m, unreal.MaterialExpressionMultiply, -600, 0, const_b=-1.0)
    MEL.connect_material_expressions(cv, '', neg, 'A')
    t = node(m, unreal.MaterialExpressionTextureSampleParameterCube, -400, 0, parameter_name='Sky')
    if cube:
        t.set_editor_property('texture', cube)
    MEL.connect_material_expressions(neg, '', t, 'UVs')
    k = node(m, unreal.MaterialExpressionScalarParameter, -400, 250, parameter_name='Intensity', default_value=1.0)
    mul = node(m, unreal.MaterialExpressionMultiply, -150, 0)
    MEL.connect_material_expressions(t, '', mul, 'A')
    MEL.connect_material_expressions(k, '', mul, 'B')
    MEL.connect_material_property(mul, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_SkyDome')


def run():
    court_material()
    tinted_material()
    sky_textures()
    sky_material()
    EAL.save_directory('/Game/Dink')
    log('done')


if __name__ == '__main__':
    run()
