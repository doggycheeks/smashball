# Imports the game's sounds (unreal/assets/ue/audio/*.wav -> /Game/Dink/Audio; music_* / amb_* loop) and makes the
# two effect materials the match draws with: M_Glow (unlit, additive: Color x Glow - the ball trail, hit sparks,
# confetti, the rain streaks - also usable on instanced meshes), M_Ring (unlit, translucent: the landing marker's ring + dot on the 1 m basic plane, Color / Opacity) and
# M_Crowd (the crowd fans: vertex colour R = the body part, coloured per instance from its custom data, like maps.js)
# and M_Net (the net cords as a cut-out, like the browser's NetCord: alphaTest 0.35, two-sided; the glTF import's
# translucent material drew the net as a solid dark panel).
# Run headless from unreal/DinkUE (import_assets.py runs it too):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_audio_fx.py" -unattended -nosplash -nullrhi -nosound
import os
import traceback
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'audio'))
LOGF = os.environ.get('DINK_LOG')
EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary


def log(s):
    unreal.log('DINK ' + s)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(s + '\n')


def audio():
    tasks = []
    for f in sorted(os.listdir(AUDIO)):
        if not f.endswith('.wav'):
            continue
        t = unreal.AssetImportTask()
        t.filename = os.path.join(AUDIO, f)
        t.destination_path = '/Game/Dink/Audio'
        t.automated = True
        t.replace_existing = True
        t.save = True
        tasks.append(t)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    n = 0
    for f in sorted(os.listdir(AUDIO)):
        name = f[:-4]
        sw = unreal.load_asset('/Game/Dink/Audio/' + name)
        if not sw:
            log('audio: missing ' + name)
            continue
        n += 1
        if name.startswith('music_') or name.startswith('amb_'):
            sw.set_editor_property('looping', True)
            EAL.save_loaded_asset(sw)
    log('audio: %d sounds' % n)


def fresh(name):
    path = '/Game/Dink/Materials/' + name
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())


def node(m, cls, x, y, **props):
    n = MEL.create_material_expression(m, cls, x, y)
    for k, v in props.items():
        n.set_editor_property(k, v)
    return n


def glow():
    m = fresh('M_Glow')
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_ADDITIVE)
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property('used_with_instanced_static_meshes', True)   # the rain streaks (one instanced mesh)
    c = node(m, unreal.MaterialExpressionVectorParameter, -500, 0, parameter_name='Color', default_value=unreal.LinearColor(1, 1, 1, 1))
    g = node(m, unreal.MaterialExpressionScalarParameter, -500, 200, parameter_name='Glow', default_value=1.0)
    mul = node(m, unreal.MaterialExpressionMultiply, -250, 0)
    MEL.connect_material_expressions(c, '', mul, 'A')
    MEL.connect_material_expressions(g, '', mul, 'B')
    MEL.connect_material_property(mul, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Glow')


def ring():
    # d = distance from the plane's centre (0 at the middle, 1 at the edge); ring for d in [0.72, 1], a dot for d < 0.2
    m = fresh('M_Ring')
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_TRANSLUCENT)
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    uv = node(m, unreal.MaterialExpressionTextureCoordinate, -1200, 0)
    mid = node(m, unreal.MaterialExpressionConstant2Vector, -1200, 150, r=0.5, g=0.5)
    dist = node(m, unreal.MaterialExpressionDistance, -1000, 0)
    MEL.connect_material_expressions(uv, '', dist, 'A')
    MEL.connect_material_expressions(mid, '', dist, 'B')
    d = node(m, unreal.MaterialExpressionMultiply, -850, 0, const_b=2.0)
    MEL.connect_material_expressions(dist, '', d, 'A')

    def band(lo_edge, hi_edge, y):   # saturate((d - lo) * 20) * saturate((hi - d) * 20)
        a = node(m, unreal.MaterialExpressionSubtract, -700, y, const_b=lo_edge)
        MEL.connect_material_expressions(d, '', a, 'A')
        a2 = node(m, unreal.MaterialExpressionMultiply, -560, y, const_b=20.0)
        MEL.connect_material_expressions(a, '', a2, 'A')
        sa = node(m, unreal.MaterialExpressionSaturate, -420, y)
        MEL.connect_material_expressions(a2, '', sa, '')
        b = node(m, unreal.MaterialExpressionSubtract, -700, y + 90, const_a=hi_edge)
        MEL.connect_material_expressions(d, '', b, 'B')
        b2 = node(m, unreal.MaterialExpressionMultiply, -560, y + 90, const_b=20.0)
        MEL.connect_material_expressions(b, '', b2, 'A')
        sb = node(m, unreal.MaterialExpressionSaturate, -420, y + 90)
        MEL.connect_material_expressions(b2, '', sb, '')
        p = node(m, unreal.MaterialExpressionMultiply, -300, y)
        MEL.connect_material_expressions(sa, '', p, 'A')
        MEL.connect_material_expressions(sb, '', p, 'B')
        return p

    r = band(0.72, 0.98, 0)
    dot = band(-1.0, 0.2, 250)
    mx = node(m, unreal.MaterialExpressionMax, -150, 100)
    MEL.connect_material_expressions(r, '', mx, 'A')
    MEL.connect_material_expressions(dot, '', mx, 'B')
    op = node(m, unreal.MaterialExpressionScalarParameter, -150, 300, parameter_name='Opacity', default_value=0.9)
    om = node(m, unreal.MaterialExpressionMultiply, 0, 100)
    MEL.connect_material_expressions(mx, '', om, 'A')
    MEL.connect_material_expressions(op, '', om, 'B')
    MEL.connect_material_property(om, '', unreal.MaterialProperty.MP_OPACITY)
    c = node(m, unreal.MaterialExpressionVectorParameter, 0, -150, parameter_name='Color', default_value=unreal.LinearColor(1, 0.6, 0.24, 1))
    MEL.connect_material_property(c, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Ring')


def crowd():
    # per-instance custom data (DinkCrowd.cpp): 0-2 shirt, 3-5 skin, 6-8 hair, 9-11 trousers, 12 bare legs, 13-15 cap,
    # 16 shoe grey - all linear colours
    m = fresh('M_Crowd')
    m.set_editor_property('used_with_instanced_static_meshes', True)
    vc = node(m, unreal.MaterialExpressionVertexColor, -900, -200)
    names = [('Shirt', 0), ('Skin', 3), ('Hair', 6), ('Pants', 9), ('Acc', 13)]
    ins = {}
    for i, (nm, idx) in enumerate(names):
        ins[nm] = node(m, unreal.MaterialExpressionPerInstanceCustomData3Vector, -900, i * 110, data_index=idx)
    ins['Bare'] = node(m, unreal.MaterialExpressionPerInstanceCustomData, -900, 600, data_index=12)
    ins['Shoe'] = node(m, unreal.MaterialExpressionPerInstanceCustomData, -900, 700, data_index=16)
    c = node(m, unreal.MaterialExpressionCustom, -400, 0)
    c.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    c.set_editor_property('code', 'float p = floor(Part * 8.0); float3 c = Shirt;\n'
                                  'if (p > 0.5) c = Skin; if (p > 1.5) c = Hair; if (p > 2.5) c = Pants;\n'
                                  'if (p > 3.5) c = float3(Shoe, Shoe, Shoe); if (p > 4.5) c = Acc; if (p > 5.5) c = lerp(Pants, Skin, Bare);\n'
                                  'return c;')
    order = ['Part', 'Shirt', 'Skin', 'Hair', 'Pants', 'Acc', 'Bare', 'Shoe']
    cins = []
    for n in order:
        ci = unreal.CustomInput()
        ci.set_editor_property('input_name', n)
        cins.append(ci)
    c.set_editor_property('inputs', cins)
    MEL.connect_material_expressions(vc, 'R', c, 'Part')
    for n in order[1:]:
        MEL.connect_material_expressions(ins[n], '', c, n)
    MEL.connect_material_property(c, '', unreal.MaterialProperty.MP_BASE_COLOR)
    r = node(m, unreal.MaterialExpressionConstant, -400, 300, r=0.85)
    MEL.connect_material_property(r, '', unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Crowd')


def net():
    m = fresh('M_Net')
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property('two_sided', True)
    m.set_editor_property('opacity_mask_clip_value', 0.35)
    tex = unreal.load_asset('/Game/Dink/Court/court/Textures/net_c')
    t = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -500, 0, parameter_name='Tex')
    if tex:
        # no mip maps: the thin cords averaged below the cut-off in the smaller mips and the net vanished far away
        tex.set_editor_property('mip_gen_settings', unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
        EAL.save_loaded_asset(tex)
        t.set_editor_property('texture', tex)
    MEL.connect_material_property(t, 'RGB', unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(t, 'A', unreal.MaterialProperty.MP_OPACITY_MASK)
    r = node(m, unreal.MaterialExpressionConstant, -300, 250, r=0.8)
    MEL.connect_material_property(r, '', unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Net (net_c %s)' % ('found' if tex else 'MISSING'))


def run():
    only = [x for x in os.environ.get('DINK_FX_ONLY', '').split(',') if x]
    for f in (audio, glow, ring, crowd, net):
        if only and f.__name__ not in only:
            continue
        try:
            f()
        except Exception:
            log(traceback.format_exc())


if __name__ == '__main__':
    run()
    log('audio / fx done')
