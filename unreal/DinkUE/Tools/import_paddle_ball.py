# The paddle face designs and the ball designs (Customize -> Paddle / Ball):
#   - imports unreal/assets/ue/paddle/*.png (unreal/tools/make_paddle_textures.py) -> /Game/Dink/Paddle
#     pat_<id>_f / pat_<id>_w per PADDLE_PATTERNS pattern, fin_<id> per rank finish (all linear data: M_PaddleFace does
#     the sRGB maths itself)
#   - M_PaddleFace: models.js paddlePatternTex: sRGB = F + W.r x Base + W.g x Acc + W.b x C2, then to linear; Metallic /
#     Roughness (a finish = its own picture in TexF, TexW black, the finish's metal / gloss)
#   - M_BallSkin: models.js applyBallSkin's shader (a pattern from the object-space direction), Skin 1..8, Color / C2 linear,
#     the ball's own texture multiplied in like the glTF material
# Run headless from unreal/DinkUE (import_assets.py runs it too):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_paddle_ball.py" -unattended -nosplash -nullrhi -nosound
import os
import traceback
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'paddle'))
DEST = '/Game/Dink/Paddle'
LOGF = os.environ.get('DINK_LOG')
EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary


def log(s):
    unreal.log('DINK ' + s)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(s + '\n')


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


def custom(m, x, y, code, names, out=unreal.CustomMaterialOutputType.CMOT_FLOAT3):
    c = node(m, unreal.MaterialExpressionCustom, x, y)
    c.set_editor_property('output_type', out)
    c.set_editor_property('code', code)
    ins = []
    for n in names:
        ci = unreal.CustomInput()
        ci.set_editor_property('input_name', n)
        ins.append(ci)
    c.set_editor_property('inputs', ins)
    return c


def textures():
    files = sorted(f for f in os.listdir(SRC) if f.endswith('.png')) if os.path.isdir(SRC) else []
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        t.set_editor_property('filename', os.path.join(SRC, f))
        t.set_editor_property('destination_path', DEST)
        t.set_editor_property('replace_existing', True)
        t.set_editor_property('automated', True)
        t.set_editor_property('save', True)
        tasks.append(t)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    n = 0
    for f in files:
        tex = unreal.load_asset(DEST + '/' + f[:-4])
        if not tex:
            log('paddle: missing texture ' + f)
            continue
        tex.set_editor_property('srgb', False)
        tex.set_editor_property('never_stream', True)
        if f.endswith('_w.png'):   # three weights: keep them exact-ish (BC7 rather than DXT1's 5-6-5)
            tex.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_BC7)
        EAL.save_loaded_asset(tex)
        n += 1
    log('paddle textures: %d' % n)


def paddle_face():
    m = fresh('M_PaddleFace')
    tf = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -900, -200, parameter_name='TexF')
    f0 = unreal.load_asset(DEST + '/pat_carbon_f')
    if f0:
        tf.set_editor_property('texture', f0)
    tf.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    tw = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -900, 100, parameter_name='TexW')
    w0 = unreal.load_asset(DEST + '/pat_carbon_w')
    if w0:
        tw.set_editor_property('texture', w0)
    tw.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    base = node(m, unreal.MaterialExpressionVectorParameter, -900, 400, parameter_name='Base', default_value=unreal.LinearColor(0.9, 0.22, 0.27, 1))
    acc = node(m, unreal.MaterialExpressionVectorParameter, -900, 560, parameter_name='Acc', default_value=unreal.LinearColor(1, 1, 1, 1))
    c2 = node(m, unreal.MaterialExpressionVectorParameter, -900, 720, parameter_name='C2', default_value=unreal.LinearColor(0, 0, 0, 1))
    # (HLSL helpers can't be declared inside a Custom node's body: the sRGB -> linear step is written out inline)
    c = custom(m, -450, 0, 'float3 s = saturate(F.rgb + W.r * Base.rgb + W.g * Acc.rgb + W.b * C2.rgb);\n'
                           'return s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4);', ['F', 'W', 'Base', 'Acc', 'C2'])
    for src, n in ((tf, 'F'), (tw, 'W'), (base, 'Base'), (acc, 'Acc'), (c2, 'C2')):
        MEL.connect_material_expressions(src, '', c, n)
    MEL.connect_material_property(c, '', unreal.MaterialProperty.MP_BASE_COLOR)
    me = node(m, unreal.MaterialExpressionScalarParameter, -450, 250, parameter_name='Metallic', default_value=0.0)
    ro = node(m, unreal.MaterialExpressionScalarParameter, -450, 350, parameter_name='Roughness', default_value=0.5)
    MEL.connect_material_property(me, '', unreal.MaterialProperty.MP_METALLIC)
    MEL.connect_material_property(ro, '', unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_PaddleFace (carbon %s)' % ('found' if f0 and w0 else 'MISSING'))


# applyBallSkin's GLSL in HLSL (mod -> fmod written for positive / negative like GLSL's x - y floor(x / y); atan(x, z)
# -> atan2(x, z)). D = the direction in the ball's own glTF frame (x, y up, z): Unreal imports glTF (x, y, z) as
# (x, z, y) here, so y is the up axis again.
BALL = '''float3 d = normalize(float3(P.x, P.z, P.y)); float a = atan2(d.x, d.z); float3 c = Col; float3 em = 0; float star = 0;
int s = (int)(Skin + 0.5);
if (s == 1) c = lerp(c, B2, smoothstep(-0.02, 0.02, d.y));
else if (s == 2) c = lerp(c, B2, 1.0 - smoothstep(0.17, 0.2, abs(d.y)));
else if (s == 3) c = lerp(c, B2, smoothstep(0.45, 0.55, 0.5 + 0.5 * sin(a * 3.0 + d.y * 6.0)));
else if (s == 4) { float3 h = frac(a / 6.2832 + d.y * 0.3) * 6.0 + float3(0.0, 4.0, 2.0); h = h - 6.0 * floor(h / 6.0);
  float3 k = saturate(abs(h - 3.0) - 1.0); c = lerp(float3(1, 1, 1), k, 0.75); }
else if (s == 5) em = c * 0.9;
else if (s == 6) { c = lerp(float3(0.02, 0.02, 0.08), float3(0.45, 0.2, 0.8), 0.5 + 0.5 * sin(a * 2.0 + d.y * 5.0)) * 0.7;
  float3 q = floor(d * 22.0); star = step(0.93, frac(sin(dot(q, float3(12.9898, 78.233, 37.719))) * 43758.5453)); c += star; em = star * 1.5; }
else if (s == 7) { float u = floor((a / 6.2832 + 0.5) * 8.0), v = floor(acos(clamp(d.y, -1.0, 1.0)) / 3.1416 * 6.0);
  c = (u + v) - 2.0 * floor((u + v) / 2.0) < 0.5 ? c : B2; }
else if (s == 8) { float f = abs(sin(d.x * 9.0 + sin(d.y * 7.0) * 1.5) * sin(d.y * 8.0 + sin(d.z * 9.0) * 1.5) * sin(d.z * 7.0 + sin(d.x * 8.0) * 1.5));
  float cr = 1.0 - smoothstep(0.0, 0.1, f); float3 hot = float3(1.0, 0.38, 0.05); c = lerp(float3(0.09, 0.05, 0.04), hot, cr); em = hot * cr * 1.8; }
'''


def ball_skin():
    m = fresh('M_BallSkin')
    tex = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -1100, -250, parameter_name='BaseColorTexture')
    t0 = unreal.load_asset('/Game/Dink/Props/Ball/ball/Textures/ball_c') or None
    if t0:
        tex.set_editor_property('texture', t0)
    col = node(m, unreal.MaterialExpressionVectorParameter, -1100, 50, parameter_name='Color', default_value=unreal.LinearColor(0.9, 0.65, 0.1, 1))
    b2 = node(m, unreal.MaterialExpressionVectorParameter, -1100, 200, parameter_name='C2', default_value=unreal.LinearColor(1, 1, 1, 1))
    sk = node(m, unreal.MaterialExpressionScalarParameter, -1100, 350, parameter_name='Skin', default_value=1.0)
    pos = node(m, unreal.MaterialExpressionLocalPosition, -1100, 450)
    mul = node(m, unreal.MaterialExpressionMultiply, -800, -150)
    MEL.connect_material_expressions(tex, 'RGB', mul, 'A')
    MEL.connect_material_expressions(col, '', mul, 'B')
    names = ['P', 'Col', 'B2', 'Skin']
    cb = custom(m, -450, -100, BALL + 'return c;', names)
    ce = custom(m, -450, 150, BALL + 'return em;', names)
    for c in (cb, ce):
        MEL.connect_material_expressions(pos, '', c, 'P')
        MEL.connect_material_expressions(mul, '', c, 'Col')
        MEL.connect_material_expressions(b2, '', c, 'B2')
        MEL.connect_material_expressions(sk, '', c, 'Skin')
    MEL.connect_material_property(cb, '', unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(ce, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    nt = unreal.load_asset('/Game/Dink/Props/Ball/ball/Textures/ball_n')
    if nt:   # the ball's normal map (its seams / holes), as the glTF material has it
        nm = node(m, unreal.MaterialExpressionTextureSampleParameter2D, -800, 550, parameter_name='NormalTexture', texture=nt)
        nm.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
        MEL.connect_material_property(nm, 'RGB', unreal.MaterialProperty.MP_NORMAL)
    ro = node(m, unreal.MaterialExpressionConstant, -450, 400, r=0.38)
    MEL.connect_material_property(ro, '', unreal.MaterialProperty.MP_ROUGHNESS)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_BallSkin (ball texture %s)' % ('found' if t0 else 'not found: set at runtime'))


def run():
    for f in (textures, paddle_face, ball_skin):
        try:
            f()
        except Exception:
            log(traceback.format_exc())


if __name__ == '__main__':
    run()
    log('paddle / ball done')
