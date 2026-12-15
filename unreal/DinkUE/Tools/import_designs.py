# The clothing designs (Customize -> Outfit: top / bottom / socks design):
#   - M_Garment: the glTF garment material (base colour texture x BaseColorFactor, normal map x NormalScale, metallic /
#     roughness factors, two-sided) plus models.js TOP_DESIGN_GLSL / TOP_DESIGN_MAIN in HLSL. Design = the shader's uDesign
#     (TOP_DESIGNS index, or 100 + BOTTOM_DESIGNS index on bottoms / socks), D2 = the design colour (linear), YR = uYR
#     (x unused, y / z = the garment's lowest / highest bind-pose height). The pattern is worked out from the bind-pose
#     position (PreSkinnedPosition through a vertex interpolator, turned back into the glTF metres / Y-up frame) like the browser's aRest.
#   - M_Skin: the body's skin (the glTF material's base colour texture x factor, normal map x NormalScale, metallic /
#     roughness), masked: models.js setLook's skin hiding. The 2nd UV's u = legs + 2 arms + 4 top bits per vertex
#     (unreal/tools/export_assets.py add_hide_uv); HideLegs / HideArms (0 / 1) and HideTop (the chosen top's bit, -1 = none)
#     work out per vertex whether it's covered (vHide), interpolated like the browser's varying, cut at 0.5.
#   - Content/DinkRaw/garment_y.txt: "<mesh> <ymin> <ymax>" for every bottom / socks mesh, the bounds of its Shorts* /
#     Socks_knit part (cosmetics.js applyGarmentDesign: the geometry's bounding box), from athlete.glb + bottoms.glb.
#   - Content/DinkRaw/crown.txt: the Pickle King crown's centre, radius and point tips per hair style (the CosCrown node's
#     extras 'pb' in cosmetics.glb, which cosmetics.js cosApply reads for the rank smoke / sparkles: rankfx.js), one line
#     "<hair> cx cy cz r x y z x y z ..." in glTF metres (Y up) at the bind pose.
# Run headless from unreal/DinkUE (import_assets.py runs it too):
#   "/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
#     -run=pythonscript -script="$PWD/Tools/import_designs.py" -unattended -nosplash -nullrhi -nosound
import json
import os
import struct
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'models'))
RAW = os.path.normpath(os.path.join(HERE, '..', 'Content', 'DinkRaw', 'garment_y.txt'))
CROWN = os.path.normpath(os.path.join(HERE, '..', 'Content', 'DinkRaw', 'crown.txt'))
LOGF = os.environ.get('DINK_LOG')


def log(s):
    try:
        import unreal
        unreal.log('DINK ' + s)
    except ImportError:
        print(s)
    if LOGF:
        with open(LOGF, 'a') as f:
            f.write(s + '\n')


def garment_ranges():
    rows = []
    for name in ('athlete.glb', 'bottoms.glb'):
        path = os.path.join(MODELS, name)
        if not os.path.exists(path):
            log('designs: no ' + path)
            continue
        d = open(path, 'rb').read()
        jl = struct.unpack('<I', d[12:16])[0]
        g = json.loads(d[20:20 + jl])
        mats = [m.get('name', '') for m in g.get('materials', [])]
        for n in g['nodes']:
            if 'mesh' not in n:
                continue
            for p in g['meshes'][n['mesh']]['primitives']:
                mn = mats[p['material']] if 'material' in p else ''
                if mn.startswith('Shorts') or mn == 'Socks_knit':
                    a = g['accessors'][p['attributes']['POSITION']]
                    rows.append('%s %.6f %.6f' % (n['name'], a['min'][1], a['max'][1]))
    os.makedirs(os.path.dirname(RAW), exist_ok=True)
    with open(RAW, 'w') as f:
        f.write('\n'.join(rows) + '\n')
    log('designs: %d garment ranges -> Content/DinkRaw/garment_y.txt' % len(rows))


def crown_tips():
    path = os.path.join(MODELS, 'cosmetics.glb')
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20 + jl])
    meta = None
    for n in g['nodes']:
        if n.get('name') == 'CosCrown' and 'pb' in (n.get('extras') or {}):
            meta = json.loads(n['extras']['pb'])
    if not meta:
        log('designs: no CosCrown extras in ' + path)
        return
    rows = []
    for hair, h in meta['hair'].items():
        vals = list(h['c']) + [h['r']] + [x for t in h['tips'] for x in t]
        rows.append(hair + ' ' + ' '.join('%.5f' % v for v in vals))
    with open(CROWN, 'w') as f:
        f.write('\n'.join(rows) + '\n')
    log('designs: %d crown fits -> Content/DinkRaw/crown.txt' % len(rows))


# models.js TOP_DESIGN_GLSL (helpers: HLSL can't declare functions in a Custom node, so they live in a struct) and
# TOP_DESIGN_MAIN. GLSL -> HLSL: mix -> lerp, fract -> frac, mod -> x - y floor(x / y), atan(y, x) -> atan2(y, x).
DESIGN = r'''
struct DG {
float dH(float3 p) { p = frac(p * 0.3183099 + 0.1); p *= 17.0; return frac(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dN(float3 x) { float3 i = floor(x), f = frac(x); f = f * f * (3.0 - 2.0 * f);
  return lerp(lerp(lerp(dH(i), dH(i + float3(1, 0, 0)), f.x), lerp(dH(i + float3(0, 1, 0)), dH(i + float3(1, 1, 0)), f.x), f.y),
              lerp(lerp(dH(i + float3(0, 0, 1)), dH(i + float3(1, 0, 1)), f.x), lerp(dH(i + float3(0, 1, 1)), dH(i + float3(1, 1, 1)), f.x), f.y), f.z); }
float dF(float3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * dN(p); p = p * 2.03 + 3.1; a *= 0.5; } return s; }
float dBand(float d, float w) { float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, d); }
float md(float x, float y) { return x - y * floor(x / y); }
float3 dHsv(float h, float s, float v) { float3 x = h * 6.0 + float3(0.0, 4.0, 2.0); x = x - 6.0 * floor(x / 6.0);
  float3 k = saturate(abs(x - 3.0) - 1.0); return v * lerp(float3(1, 1, 1), k, s); }
};
DG g;
float3 p = float3(P.x, P.z, P.y) * 0.01;   // (Unreal imports glTF (x, y, z) metres as (x, z, y) cm)
float3 c1 = C1, c2 = D2, col = c2;
float m = 0.0, gl = 0.0, met = -1.0, rgh = -1.0, star = 0.0;
int des = (int)(Design + 0.5);
if (des > 100) {   // bottoms / socks: round each leg (0 = front, +pi/2 = the outer side), t = 0 hem .. 1 top
  float sx = p.x < 0.0 ? -1.0 : 1.0, la = atan2((p.x - sx * 0.1) * sx, -(p.z + 0.01)), ul = la * 0.065;
  float t = saturate((p.y - YR.y) / max(YR.z - YR.y, 0.001));
  float dOut = abs(la - 1.5708), dIn = abs(la + 1.5708);
  int d = des - 100;
  if (d == 1) m = g.dBand(dOut, 0.24);
  else if (d == 2) m = g.dBand(dOut, 0.06) + g.dBand(abs(la - 1.5708 - 0.3), 0.06) + g.dBand(abs(la - 1.5708 + 0.3), 0.06);
  else if (d == 3) m = g.dBand(dOut, 0.07) + g.dBand(dIn, 0.07);
  else if (d == 4) m = 1.0 - smoothstep(0.43, 0.45, t);
  else if (d == 5) m = smoothstep(-0.003, 0.003, p.x);
  else if (d == 6) m = smoothstep(0.88, 0.9, t) + 1.0 - smoothstep(0.07, 0.09, t);
  else if (d == 7) { c1 = lerp(c1, c1 * 0.55, smoothstep(0.56, 0.59, g.dF(p * 10.0 + 17.0))); m = smoothstep(0.5, 0.53, g.dF(p * 10.0)); }
  else if (d == 8) { float2 q = floor(float2(ul, p.y) / 0.045); m = g.md(q.x + q.y, 2.0); }
  else if (d == 9) { float3 q = p * 14.0; float a1 = smoothstep(0.56, 0.58, g.dF(q)), a2 = smoothstep(0.58, 0.6, g.dF(q * 1.4 + 9.0)), a3 = smoothstep(0.6, 0.62, g.dF(q * 2.1 + 23.0));
    col = lerp(lerp(c2, float3(1.0, 0.24, 0.55), a2), float3(0.2, 0.85, 1.0), a3); m = max(a1, max(a2, a3)); }
  else if (d == 10) { float n = g.dF(p * 6.0); m = smoothstep(0.55, 0.7, sin(p.y * 58.0 + sin(ul * 40.0) * 1.4 + n * 6.0)) * smoothstep(0.3, 0.45, g.dN(float3(ul * 40.0, p.y * 9.0, 2.0))); }
  else if (d == 11) { float n = g.dF(float3(ul * 20.0, p.y * 4.0, sx)), h = 0.08 + 0.42 * pow(0.5 + 0.5 * sin(ul * 95.0 + n * 6.0), 1.2) * (0.55 + 0.6 * n);
    m = 1.0 - smoothstep(h - 0.015, h + 0.015, t); col = lerp(c2, lerp(c2, float3(1.0, 0.92, 0.45), 0.8), 1.0 - smoothstep(h - 0.14, h - 0.04, t)); gl = 0.25 * m; }
  else if (d == 12) { float tri = abs(frac(p.y / 0.12) - 0.5) * 4.0 - 1.0, dd = abs((la - 1.5708) * 0.065 - 0.018 * tri); m = g.dBand(dd, 0.008); c1 = lerp(c1, c2, g.dBand(dd, 0.025) * 0.22); gl = 0.9 * m; }
  else if (d == 13) { float3 sp = lerp(float3(0.015, 0.02, 0.06), c1 * 0.25, 0.25); sp += c2 * smoothstep(0.42, 0.82, g.dF(p * 3.5)) * 0.95 + float3(0.85, 0.25, 0.7) * smoothstep(0.52, 0.9, g.dF(p * 5.0 + 9.0)) * 0.55;
    float3 sc = p * 70.0; star = step(0.965, g.dH(floor(sc))) * (1.0 - smoothstep(0.08, 0.32, length(frac(sc) - 0.5))); c1 = sp + star; }
  else if (d == 14) { m = saturate(g.dBand(dOut, 0.06) + smoothstep(0.9, 0.92, t) + 1.0 - smoothstep(0.06, 0.08, t)); col = float3(0.95, 0.6, 0.12); met = 1.0; rgh = 0.3; gl = 0.06; }
} else if (des > 0) {
  float ang = atan2(p.x, -(p.z - 0.005)), u = ang * 0.13;          // round the body (0 = the front), as an arc length
  float arm = smoothstep(0.165, 0.19, abs(p.x)) * step(1.0, p.y);  // the sleeves (the rest pose holds the arms out)
  float ua = arm > 0.5 ? p.x : u;
  if (des == 1) m = g.dBand(abs(frac(p.y / 0.1) - 0.5), 0.25);
  else if (des == 2) m = g.dBand(abs(frac(u / 0.032) - 0.5), 0.1) * (1.0 - arm);
  else if (des == 3) m = g.dBand(abs((p.y - 1.2) - p.x * 0.95), 0.045) * (1.0 - arm);
  else if (des == 4) m = smoothstep(-0.003, 0.003, p.x);
  else if (des == 5) m = max(arm, smoothstep(1.43, 1.45, p.y));
  else if (des == 6) m = smoothstep(0.86, 0.9, abs(sin(ang))) * (1.0 - arm);
  else if (des == 7) m = g.dBand(abs(frac((p.y + abs(p.x) * 0.8) / 0.11) - 0.5), 0.17) * step(1.08, p.y) * (1.0 - step(1.45, p.y)) * (1.0 - arm);
  else if (des == 8) m = smoothstep(0.95, 1.5, p.y);
  else if (des == 9) { float2 q = float2(ua, p.y) / 0.045; q.x += 0.5 * g.md(floor(q.y), 2.0); m = g.dBand(length(frac(q) - 0.5), 0.24); }
  else if (des == 10) { float2 q = float2(ua, p.y) / float2(0.09, 0.13); m = g.dBand(abs(frac(q.x) - 0.5) + abs(frac(q.y) - 0.5), 0.26);
    float2 r = (float2(ua, p.y) + float2(0.045, 0.065)) / float2(0.09, 0.13); c1 = lerp(c1, c1 * 0.72, g.dBand(abs(frac(r.x) - 0.5) + abs(frac(r.y) - 0.5), 0.26)); }
  else if (des == 11) m = g.dBand(abs(frac((p.y + 0.018 * sin(ua * 45.0)) / 0.07) - 0.5), 0.18);
  else if (des == 12) { float2 q = floor(float2(ua, p.y) / 0.05); m = g.md(q.x + q.y, 2.0); }
  else if (des == 13) { float3 cl = floor(float3(ua, p.y, arm) / 0.032); m = step(0.6, g.dH(cl + 5.0)); col = lerp(c2, lerp(c1, c2, 0.5), step(0.82, g.dH(cl + 9.0))); }
  else if (des == 14) { float n = g.dF(p * 6.0); float sr = sin(p.y * 58.0 + sin(ua * 14.0) * 1.6 + n * 6.0); m = smoothstep(0.55, 0.7, sr) * smoothstep(0.3, 0.45, g.dN(float3(ua * 22.0, p.y * 9.0, 2.0))); }
  else if (des == 15) { c1 = lerp(c1, c1 * 0.55, smoothstep(0.56, 0.59, g.dF(p * 10.0 + 17.0))); m = smoothstep(0.5, 0.53, g.dF(p * 10.0)); }
  else if (des == 16) { float2 q = float2(u, p.y - 1.2); col = g.dHsv(frac(length(q) * 7.0 + atan2(q.y, q.x) / 6.2832 * 2.0 + g.dF(p * 4.0) * 0.5), 0.62, 1.0); m = 0.85; }
  else if (des == 17) { float n = g.dF(float3(ua * 12.0, p.y * 4.0, 1.0)), h = 1.0 + 0.3 * pow(0.5 + 0.5 * sin(ua * 55.0 + n * 6.0), 1.2) * (0.55 + 0.6 * n);
    m = 1.0 - smoothstep(h - 0.01, h + 0.01, p.y); col = lerp(c2, lerp(c2, float3(1.0, 0.92, 0.45), 0.8), 1.0 - smoothstep(h - 0.12, h - 0.03, p.y)); gl = 0.25 * m; }
  else if (des == 18) { float w = cos(ang) > 0.0 ? ang : (ang > 0.0 ? ang - 3.14159 : ang + 3.14159);
    float tri = abs(frac(p.y / 0.11) - 0.5) * 4.0 - 1.0, dd = abs(w * 0.13 - 0.03 * tri), zone = step(0.9, p.y) * (1.0 - step(1.47, p.y)) * (1.0 - arm);
    m = g.dBand(dd, 0.011) * zone; c1 = lerp(c1, c2, g.dBand(dd, 0.035) * zone * 0.22); gl = 0.9 * m; }
  else if (des == 19) { float3 sp = lerp(float3(0.015, 0.02, 0.06), c1 * 0.25, 0.25);
    sp += c2 * smoothstep(0.42, 0.82, g.dF(p * 3.5)) * 0.95 + float3(0.85, 0.25, 0.7) * smoothstep(0.52, 0.9, g.dF(p * 5.0 + 9.0)) * 0.55;
    float3 sc = p * 70.0; star = step(0.965, g.dH(floor(sc))) * (1.0 - smoothstep(0.08, 0.32, length(frac(sc) - 0.5))); c1 = sp + star; }
  else if (des == 20) { float ndv = dot(normalize(N), normalize(V));
    col = g.dHsv(frac(ndv * 1.4 + g.dF(p * 3.0) * 0.6 + p.y * 0.8), 0.5, 1.0); m = 0.9; met = 0.55; rgh = 0.28; }
  else if (des == 21) { m = saturate(g.dBand(abs(frac(u / 0.07) - 0.5), 0.05) * (1.0 - arm) + (1.0 - smoothstep(0.93, 0.935, p.y)) * (1.0 - step(p.y, 0.86))
      + smoothstep(1.455, 1.46, p.y) * (1.0 - smoothstep(1.485, 1.49, p.y)) * (1.0 - arm) + arm * g.dBand(abs(frac(p.x / 0.12) - 0.5), 0.05)); col = float3(0.95, 0.6, 0.12); met = 1.0; rgh = 0.3; gl = 0.06; }
}
m = saturate(m);
Em = col * gl + star * 1.2;
Mt = met >= 0.0 ? lerp(Met, met, m) : Met;
Rg = rgh >= 0.0 ? lerp(Rgh, rgh, m) : Rgh;
return lerp(c1, col, m);
'''


def material():
    import unreal
    EAL = unreal.EditorAssetLibrary
    MEL = unreal.MaterialEditingLibrary
    path = '/Game/Dink/Materials/M_Garment'
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    m = unreal.AssetToolsHelpers.get_asset_tools().create_asset('M_Garment', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('two_sided', True)
    m.set_editor_property('used_with_skeletal_mesh', True)   # (a cooked game has no shaders for a usage not flagged here)
    m.set_editor_property('used_with_morph_targets', True)

    def node(cls, x, y, **props):
        n = MEL.create_material_expression(m, cls, x, y)
        for k, v in props.items():
            n.set_editor_property(k, v)
        return n

    white = unreal.load_asset('/Engine/EngineResources/WhiteSquareTexture')
    flat = unreal.load_asset('/Engine/EngineMaterials/FlatNormal')
    tex = node(unreal.MaterialExpressionTextureSampleParameter2D, -1400, -300, parameter_name='BaseColorTexture')
    if white:
        tex.set_editor_property('texture', white)
    fac = node(unreal.MaterialExpressionVectorParameter, -1400, -40, parameter_name='BaseColorFactor', default_value=unreal.LinearColor(1, 1, 1, 1))
    c1 = node(unreal.MaterialExpressionMultiply, -1100, -200)
    MEL.connect_material_expressions(tex, 'RGB', c1, 'A')
    MEL.connect_material_expressions(fac, '', c1, 'B')
    d2 = node(unreal.MaterialExpressionVectorParameter, -1400, 120, parameter_name='D2', default_value=unreal.LinearColor(1, 1, 1, 1))
    yr = node(unreal.MaterialExpressionVectorParameter, -1400, 280, parameter_name='YR', default_value=unreal.LinearColor(0, 0, 1, 1))
    des = node(unreal.MaterialExpressionScalarParameter, -1400, 440, parameter_name='Design', default_value=0.0)
    met = node(unreal.MaterialExpressionScalarParameter, -1400, 540, parameter_name='MetallicFactor', default_value=0.0)
    rgh = node(unreal.MaterialExpressionScalarParameter, -1400, 640, parameter_name='RoughnessFactor', default_value=0.9)
    pos0 = node(unreal.MaterialExpressionPreSkinnedPosition, -1700, 740)   # (vertex shader only: carried over in an interpolator)
    pos = node(unreal.MaterialExpressionVertexInterpolator, -1400, 740)
    MEL.connect_material_expressions(pos0, '', pos, '')
    nrm = node(unreal.MaterialExpressionVertexNormalWS, -1400, 840)
    cam = node(unreal.MaterialExpressionCameraVectorWS, -1400, 940)

    c = node(unreal.MaterialExpressionCustom, -700, 0)
    c.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    c.set_editor_property('code', DESIGN)
    ins = []
    for n in ('P', 'C1', 'D2', 'YR', 'Design', 'Met', 'Rgh', 'N', 'V'):
        ci = unreal.CustomInput()
        ci.set_editor_property('input_name', n)
        ins.append(ci)
    c.set_editor_property('inputs', ins)
    outs = []
    for n, t in (('Em', unreal.CustomMaterialOutputType.CMOT_FLOAT3), ('Mt', unreal.CustomMaterialOutputType.CMOT_FLOAT1),
                 ('Rg', unreal.CustomMaterialOutputType.CMOT_FLOAT1)):
        co = unreal.CustomOutput()
        co.set_editor_property('output_name', n)
        co.set_editor_property('output_type', t)
        outs.append(co)
    c.set_editor_property('additional_outputs', outs)
    for src, n in ((pos, 'P'), (c1, 'C1'), (d2, 'D2'), (yr, 'YR'), (des, 'Design'), (met, 'Met'), (rgh, 'Rgh'), (nrm, 'N'), (cam, 'V')):
        MEL.connect_material_expressions(src, '', c, n)
    MEL.connect_material_property(c, '', unreal.MaterialProperty.MP_BASE_COLOR)
    MEL.connect_material_property(c, 'Em', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    MEL.connect_material_property(c, 'Mt', unreal.MaterialProperty.MP_METALLIC)
    MEL.connect_material_property(c, 'Rg', unreal.MaterialProperty.MP_ROUGHNESS)

    # the glTF normal map: xy x NormalScale
    nt = node(unreal.MaterialExpressionTextureSampleParameter2D, -1100, 500, parameter_name='NormalTexture')
    if flat:
        nt.set_editor_property('texture', flat)
    nt.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    ns = node(unreal.MaterialExpressionScalarParameter, -1100, 760, parameter_name='NormalScale', default_value=1.0)
    nc = node(unreal.MaterialExpressionCustom, -700, 500)
    nc.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    nc.set_editor_property('code', 'return normalize(float3(T.xy * S, T.z));')
    ins = []
    for n in ('T', 'S'):
        ci = unreal.CustomInput()
        ci.set_editor_property('input_name', n)
        ins.append(ci)
    nc.set_editor_property('inputs', ins)
    MEL.connect_material_expressions(nt, 'RGB', nc, 'T')
    MEL.connect_material_expressions(ns, '', nc, 'S')
    MEL.connect_material_property(nc, '', unreal.MaterialProperty.MP_NORMAL)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Garment (white %s, flat normal %s)' % ('ok' if white else 'MISSING', 'ok' if flat else 'MISSING'))


HIDE = '''float u = floor(UV.x + 0.5), b = floor(u / 4.0);
float h = fmod(u, 2.0) * L + fmod(floor(u / 2.0), 2.0) * A;
if (T >= 0.0 && fmod(floor(b / exp2(T)), 2.0) > 0.5) h = 1.0;
return h;'''


def skin_material():
    import unreal
    EAL = unreal.EditorAssetLibrary
    MEL = unreal.MaterialEditingLibrary
    path = '/Game/Dink/Materials/M_Skin'
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    m = unreal.AssetToolsHelpers.get_asset_tools().create_asset('M_Skin', '/Game/Dink/Materials', unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    m.set_editor_property('opacity_mask_clip_value', 0.5)
    m.set_editor_property('used_with_skeletal_mesh', True)
    m.set_editor_property('used_with_morph_targets', True)

    def node(cls, x, y, **props):
        n = MEL.create_material_expression(m, cls, x, y)
        for k, v in props.items():
            n.set_editor_property(k, v)
        return n

    def custom(x, y, code, names):
        c = node(unreal.MaterialExpressionCustom, x, y)
        c.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT1)
        c.set_editor_property('code', code)
        ins = []
        for n in names:
            ci = unreal.CustomInput()
            ci.set_editor_property('input_name', n)
            ins.append(ci)
        c.set_editor_property('inputs', ins)
        return c

    white = unreal.load_asset('/Engine/EngineResources/WhiteSquareTexture')
    flat = unreal.load_asset('/Engine/EngineMaterials/FlatNormal')
    tex = node(unreal.MaterialExpressionTextureSampleParameter2D, -1100, -300, parameter_name='BaseColorTexture')
    if white:
        tex.set_editor_property('texture', white)
    fac = node(unreal.MaterialExpressionVectorParameter, -1100, -40, parameter_name='BaseColorFactor', default_value=unreal.LinearColor(1, 1, 1, 1))
    c1 = node(unreal.MaterialExpressionMultiply, -700, -200)
    MEL.connect_material_expressions(tex, 'RGB', c1, 'A')
    MEL.connect_material_expressions(fac, '', c1, 'B')
    MEL.connect_material_property(c1, '', unreal.MaterialProperty.MP_BASE_COLOR)
    met = node(unreal.MaterialExpressionScalarParameter, -700, 0, parameter_name='MetallicFactor', default_value=0.0)
    rgh = node(unreal.MaterialExpressionScalarParameter, -700, 100, parameter_name='RoughnessFactor', default_value=0.55)
    MEL.connect_material_property(met, '', unreal.MaterialProperty.MP_METALLIC)
    MEL.connect_material_property(rgh, '', unreal.MaterialProperty.MP_ROUGHNESS)
    nt = node(unreal.MaterialExpressionTextureSampleParameter2D, -1100, 250, parameter_name='NormalTexture')
    if flat:
        nt.set_editor_property('texture', flat)
    nt.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    ns = node(unreal.MaterialExpressionScalarParameter, -1100, 500, parameter_name='NormalScale', default_value=1.0)
    nc = node(unreal.MaterialExpressionCustom, -700, 250)
    nc.set_editor_property('output_type', unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    nc.set_editor_property('code', 'return normalize(float3(T.xy * S, T.z));')
    ins = []
    for n in ('T', 'S'):
        ci = unreal.CustomInput()
        ci.set_editor_property('input_name', n)
        ins.append(ci)
    nc.set_editor_property('inputs', ins)
    MEL.connect_material_expressions(nt, 'RGB', nc, 'T')
    MEL.connect_material_expressions(ns, '', nc, 'S')
    MEL.connect_material_property(nc, '', unreal.MaterialProperty.MP_NORMAL)
    # the mask: worked out per vertex (vertex shader), interpolated, 1 - vHide into the opacity mask
    uv = node(unreal.MaterialExpressionTextureCoordinate, -1400, 650, coordinate_index=1)
    hl = node(unreal.MaterialExpressionScalarParameter, -1400, 750, parameter_name='HideLegs', default_value=0.0)
    ha = node(unreal.MaterialExpressionScalarParameter, -1400, 850, parameter_name='HideArms', default_value=0.0)
    ht = node(unreal.MaterialExpressionScalarParameter, -1400, 950, parameter_name='HideTop', default_value=-1.0)
    hc = custom(-1100, 750, HIDE, ('UV', 'L', 'A', 'T'))
    for src, n in ((uv, 'UV'), (hl, 'L'), (ha, 'A'), (ht, 'T')):
        MEL.connect_material_expressions(src, '', hc, n)
    vi = node(unreal.MaterialExpressionVertexInterpolator, -800, 750)
    MEL.connect_material_expressions(hc, '', vi, '')
    om = node(unreal.MaterialExpressionOneMinus, -500, 750)
    MEL.connect_material_expressions(vi, '', om, '')
    MEL.connect_material_property(om, '', unreal.MaterialProperty.MP_OPACITY_MASK)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    log('M_Skin (white %s, flat normal %s)' % ('ok' if white else 'MISSING', 'ok' if flat else 'MISSING'))


def run():
    for f in (garment_ranges, crown_tips, material, skin_material):
        try:
            f()
        except Exception:
            log(traceback.format_exc())


if __name__ == '__main__':
    run()
    log('designs done')
