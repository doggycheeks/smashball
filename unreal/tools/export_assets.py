#!/usr/bin/env python3
"""Unreal-ready copies of the browser game's assets.

Unreal 5.8's glTF importer can't read webp textures (EXT_texture_webp, which 11 of the 12 models REQUIRE), and it
doesn't import m4a audio. This writes copies Unreal can import into unreal/assets/ue/ (not committed: re-run it after
any asset change; it only reads assets/ and unreal/assets/):

  models/*.glb     every model with its webp textures decoded to PNG. Everything else in the file (meshes, skins,
                   morph targets, animations, custom attributes, extras) is copied byte for byte; athlete.glb's body
                   also gets its skin-hiding masks as a 2nd UV set (add_hide_uv: Unreal doesn't import custom attributes).
  audio/*.wav      the effects as they are; the m4a files decoded to 16-bit WAV. Looping files (music, ambience) are
                   cut to their exact loop (AUDIO_LOOPS in src/audio_manifest.js, after the decoder's leading
                   silence, like the browser's sndLoop), so Unreal can loop the whole file seamlessly.
  sky/*.hdr, *.png the HDR skies + their webp backgrounds as PNG
  lightmaps/*.png  the baked AO lightmaps (they use each map model's 2nd UV set, 'LM')
  manifest.json    what each map uses, the core files, loop lengths, what was converted

Run (macOS, uses sips + afconvert):  python3 unreal/tools/export_assets.py
Check:                               python3 unreal/tools/check_assets.py   (and its Blender half, see there)
"""
import array, json, os, re, shutil, struct, subprocess, sys, tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'assets')
OUT = os.path.join(ROOT, 'unreal', 'assets', 'ue')
TMP = None   # temp folder (made by main / the check)


# ---------------------------------------------------------------- glb
def read_glb(path):
    b = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<4sII', b[:12])
    assert magic == b'glTF' and ver == 2, path
    j, binc, p = None, b'', 12
    while p < length:
        n, kind = struct.unpack('<I4s', b[p:p + 8])
        data = b[p + 8:p + 8 + n]
        if kind == b'JSON': j = json.loads(data)
        elif kind == b'BIN\x00': binc = data
        p += 8 + n
    return j, binc


def write_glb(path, j, binc):
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    binc = bytes(binc) + b'\x00' * (-len(binc) % 4)
    chunks = struct.pack('<I4s', len(js), b'JSON') + js
    if binc: chunks += struct.pack('<I4s', len(binc), b'BIN\x00') + binc
    with open(path, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 12 + len(chunks)) + chunks)


def webp_to_png(data, name):
    src, dst = os.path.join(TMP, name + '.webp'), os.path.join(TMP, name + '.png')
    open(src, 'wb').write(data)
    subprocess.run(['sips', '-s', 'format', 'png', src, '--out', dst], check=True, capture_output=True)
    return open(dst, 'rb').read()


def convert_glb(src, dst):
    """Decode the webp images to PNG, drop EXT_texture_webp, re-pack the binary chunk (other data unchanged)."""
    j, binc = read_glb(src)
    assert len(j.get('buffers', [])) <= 1 and not any('uri' in b for b in j.get('buffers', [])), src
    views = j.get('bufferViews', [])
    repl, conv = {}, 0
    for i, img in enumerate(j.get('images', [])):
        if img.get('mimeType') == 'image/webp':
            v = views[img['bufferView']]
            data = binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
            repl[img['bufferView']] = webp_to_png(data, '%s_%d' % (os.path.basename(src)[:-4], i))
            img['mimeType'] = 'image/png'; conv += 1
    for t in j.get('textures', []):
        ext = t.get('extensions', {}).pop('EXT_texture_webp', None)
        if ext is not None: t['source'] = ext['source']
        if 'extensions' in t and not t['extensions']: del t['extensions']
    for key in ('extensionsUsed', 'extensionsRequired'):
        if key in j:
            j[key] = [e for e in j[key] if e != 'EXT_texture_webp']
            if not j[key]: del j[key]
    out = bytearray()
    for i, v in enumerate(views):
        data = repl.get(i)
        if data is None: data = binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        out += b'\x00' * (-len(out) % 4)
        v['byteOffset'] = len(out); v['byteLength'] = len(data)
        out += data
    if j.get('buffers'): j['buffers'][0]['byteLength'] = len(out)
    write_glb(dst, j, out)
    return conv


# ---------------------------------------------------------------- skin-hiding masks
HIDE_MESH = 'BodyMx'


def accessor_scalars(j, binc, i):
    a = j['accessors'][i]
    assert a['componentType'] == 5126 and a['type'] == 'SCALAR' and 'sparse' not in a, a
    v = j['bufferViews'][a['bufferView']]
    off, stride = v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride', 4)
    return [struct.unpack_from('<f', binc, off + k * stride)[0] for k in range(a['count'])]


def add_hide_uv(j, binc):
    """models.js setLook hides the skin under long sleeves / long bottoms / the chosen top from three vertex attributes
    on BodyMx (_HIDE_LEGS, _HIDE_ARMS: 0 / 1; _HIDE_TOP: a bit per top in OUTFIT_MESHES.top order). Unreal's glTF import
    drops custom attributes, so each BodyMx primitive gets TEXCOORD_1 = (legs + 2 arms + 4 top, 0): whole numbers up to
    1023, exact in a half-float UV. (A vertex colour could be sRGB-converted on import.) New bufferViews / accessors go
    at the end; nothing else changes. Returns how many primitives got one."""
    binc = bytearray(binc); n = 0
    for m in j['meshes']:
        if m.get('name') != HIDE_MESH: continue
        for p in m['primitives']:
            at = p['attributes']
            if '_HIDE_LEGS' not in at or 'TEXCOORD_1' in at: continue
            legs = accessor_scalars(j, binc, at['_HIDE_LEGS'])
            arms = accessor_scalars(j, binc, at['_HIDE_ARMS']) if '_HIDE_ARMS' in at else [0.0] * len(legs)
            top = accessor_scalars(j, binc, at['_HIDE_TOP']) if '_HIDE_TOP' in at else [0.0] * len(legs)
            uv = []
            for a, b, c in zip(legs, arms, top): uv += [float(round(a) + 2 * round(b) + 4 * round(c)), 0.0]
            binc += b'\x00' * (-len(binc) % 4)
            j['bufferViews'].append({'buffer': 0, 'byteOffset': len(binc), 'byteLength': len(uv) * 4, 'target': 34962})
            binc += struct.pack('<%df' % len(uv), *uv)
            us = uv[0::2]
            j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(us), 'type': 'VEC2',
                                   'min': [min(us), 0.0], 'max': [max(us), 0.0]})
            at['TEXCOORD_1'] = len(j['accessors']) - 1; n += 1
    j['buffers'][0]['byteLength'] = len(binc)
    return j, bytes(binc), n


# ---------------------------------------------------------------- fitted cosmetics
FIT_RE = re.compile(r'^(hair_\w+|over)$')


def accessor_floats(j, binc, i):
    """An accessor's VEC3 float32 values as a flat list (dense or sparse)."""
    a = j['accessors'][i]
    assert a['componentType'] == 5126 and a['type'] == 'VEC3', a
    n = a['count'] * 3
    if 'bufferView' in a:
        v = j['bufferViews'][a['bufferView']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', 12)
        out = []
        for k in range(a['count']): out += struct.unpack_from('<3f', binc, off + k * stride)
    else:
        out = [0.0] * n
    sp = a.get('sparse')
    if sp:
        iv, vv = sp['indices'], sp['values']
        fmt = {5121: 'B', 5123: 'H', 5125: 'I'}[iv['componentType']]
        ib = j['bufferViews'][iv['bufferView']]; vb = j['bufferViews'][vv['bufferView']]
        idx = struct.unpack_from('<%d%s' % (sp['count'], fmt), binc, ib.get('byteOffset', 0) + iv.get('byteOffset', 0))
        vals = struct.unpack_from('<%df' % (sp['count'] * 3), binc, vb.get('byteOffset', 0) + vv.get('byteOffset', 0))
        for k, x in enumerate(idx): out[x * 3:x * 3 + 3] = vals[k * 3:k * 3 + 3]
    return out


def make_cos_fit(src, dst):
    """cosmetics_fit.glb: every cosmetic whose shape keys fit it over a hair style / a long sleeve (build_cosmetics.py:
    hair_<style> on fun headwear and the crown, 'over' on watches) baked into its own mesh '<name>__<key>' at weight 1,
    with no morph targets. The browser sets those weights at runtime; Unreal can't on our leader-pose parts (a follower
    takes its morphs from the leader, and position-only glTF morphs import without usable normals)."""
    j, binc = read_glb(src)
    binc = bytearray(binc)
    arm = next(n for n in j['nodes'] if n.get('name') == 'Armature')
    keep, made = [], 0
    for c in arm['children']:
        node = j['nodes'][c]
        if 'mesh' not in node: keep.append(c); continue
        mesh = j['meshes'][node['mesh']]
        names = (mesh.get('extras') or {}).get('targetNames', [])
        for ti, tn in enumerate(names):
            if not FIT_RE.match(tn): continue
            prims = []
            for p in mesh['primitives']:
                base = accessor_floats(j, binc, p['attributes']['POSITION'])
                d = accessor_floats(j, binc, p['targets'][ti]['POSITION'])
                pos = [x + y for x, y in zip(base, d)]
                binc += b'\x00' * (-len(binc) % 4)
                j['bufferViews'].append({'buffer': 0, 'byteOffset': len(binc), 'byteLength': len(pos) * 4, 'target': 34962})
                binc += struct.pack('<%df' % len(pos), *pos)
                xs, ys, zs = pos[0::3], pos[1::3], pos[2::3]
                j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(pos) // 3, 'type': 'VEC3',
                                       'min': [min(xs), min(ys), min(zs)], 'max': [max(xs), max(ys), max(zs)]})
                q = {k: v for k, v in p.items() if k != 'targets'}
                q['attributes'] = dict(p['attributes'], POSITION=len(j['accessors']) - 1)
                prims.append(q)
            j['meshes'].append({'name': '%s__%s' % (mesh.get('name', node['name']), tn), 'primitives': prims})
            nn = {k: v for k, v in node.items() if k != 'weights'}
            nn['name'] = '%s__%s' % (node['name'], tn); nn['mesh'] = len(j['meshes']) - 1
            j['nodes'].append(nn); keep.append(len(j['nodes']) - 1); made += 1
    arm['children'] = keep
    j['buffers'][0]['byteLength'] = len(binc)
    write_glb(dst, j, binc)
    return made


# ---------------------------------------------------------------- audio
def read_wav_f32(path):
    """(channels, rate, interleaved float32 samples) of a little-endian float32 WAV (afconvert -d LEF32)."""
    b = open(path, 'rb').read()
    assert b[:4] == b'RIFF' and b[8:12] == b'WAVE', path
    p, fmt, data = 12, None, None
    while p + 8 <= len(b):
        cid, n = b[p:p + 4], struct.unpack('<I', b[p + 4:p + 8])[0]
        if cid == b'fmt ': fmt = struct.unpack('<HHIIHH', b[p + 8:p + 24])
        elif cid == b'data': data = b[p + 8:p + 8 + n]
        p += 8 + n + (n & 1)
    tag, ch, rate, _, _, bits = fmt
    assert bits == 32 and tag in (3, 0xFFFE), (path, fmt)
    a = array.array('f'); a.frombytes(data)
    return ch, rate, a


def write_wav_i16(path, ch, rate, samples):
    a = array.array('h', (max(-32768, min(32767, int(round(x * 32767)))) for x in samples))
    if sys.byteorder != 'little': a.byteswap()
    data = a.tobytes()
    hdr = struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', 36 + len(data), b'WAVE', b'fmt ', 16, 1, ch, rate, rate * ch * 2, ch * 2, 16, b'data', len(data))
    open(path, 'wb').write(hdr + data)


def audio_loops():
    t = open(os.path.join(ROOT, 'src', 'audio_manifest.js')).read()
    return json.loads(re.search(r'const AUDIO_LOOPS = (\{.*?\});', t).group(1))


def convert_m4a(src, dst, loop):
    tmp = os.path.join(TMP, os.path.basename(src) + '.wav')
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEF32', src, tmp], check=True, capture_output=True)
    ch, rate, a = read_wav_f32(tmp)
    frames = len(a) // ch
    info = {'rate': rate, 'channels': ch}
    if loop:
        # like sndLoop: skip the decoder's leading silence (channel 0 under 1e-4, at most 0.3 s), then one exact loop
        s0, lim = 0, min(frames, int(rate * 0.3))
        while s0 < lim and abs(a[s0 * ch]) < 1e-4: s0 += 1
        n = int(round(loop * rate))
        n = min(n, frames - s0)
        a = a[s0 * ch:(s0 + n) * ch]
        info.update(loopSeconds=loop, skippedFrames=s0, frames=n)
    else:
        info['frames'] = frames
    write_wav_i16(dst, ch, rate, a)
    return info


# ---------------------------------------------------------------- main
def main():
    global TMP
    TMP = tempfile.mkdtemp(prefix='pb-ue-assets-')
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    for d in ('models', 'audio', 'sky', 'lightmaps'): os.makedirs(os.path.join(OUT, d))
    maps = json.load(open(os.path.join(SRC, 'maps.json')))
    man = {'source': 'assets/ (browser game) -> unreal/assets/ue/ by unreal/tools/export_assets.py', 'models': {}, 'audio': {}, 'sky': [], 'lightmaps': [],
           'core': [], 'maps': {}}

    def out_name(rel):   # assets/<rel> -> its exported path (relative to OUT)
        d, f = rel.split('/')
        base, ext = os.path.splitext(f)
        if d == 'models': return 'models/' + f
        if d == 'audio': return 'audio/' + base + '.wav'
        if d == 'hdri': return 'sky/' + (f if ext == '.hdr' else base + '.png')
        if d == 'lightmaps': return 'lightmaps/' + base + '.png'
        raise ValueError(rel)

    for f in sorted(os.listdir(os.path.join(SRC, 'models'))):
        if f.endswith('.glb'):
            n = convert_glb(os.path.join(SRC, 'models', f), os.path.join(OUT, 'models', f))
            man['models'][f] = {'webpToPng': n}
            print('model  %-20s %2d textures -> PNG' % (f, n))
    j, binc = read_glb(os.path.join(OUT, 'models', 'athlete.glb'))
    j, binc, n = add_hide_uv(j, binc)
    write_glb(os.path.join(OUT, 'models', 'athlete.glb'), j, binc)
    man['models']['athlete.glb']['hideUV'] = n
    print('model  athlete.glb          skin-hiding masks on %d primitives (TEXCOORD_1)' % n)
    n = make_cos_fit(os.path.join(OUT, 'models', 'cosmetics.glb'), os.path.join(OUT, 'models', 'cosmetics_fit.glb'))
    man['models']['cosmetics_fit.glb'] = {'from': 'cosmetics.glb', 'fitted': n}
    print('model  cosmetics_fit.glb    %d fitted cosmetics' % n)

    loops = audio_loops()
    for f in sorted(os.listdir(os.path.join(SRC, 'audio'))):
        base, ext = os.path.splitext(f)
        if ext == '.wav':
            shutil.copyfile(os.path.join(SRC, 'audio', f), os.path.join(OUT, 'audio', f))
            man['audio'][base + '.wav'] = {'from': f}
        elif ext == '.m4a':
            info = convert_m4a(os.path.join(SRC, 'audio', f), os.path.join(OUT, 'audio', base + '.wav'), loops.get(base))
            info['from'] = f; info['loop'] = base in loops
            man['audio'][base + '.wav'] = info
            print('audio  %-20s -> WAV%s' % (f, ' (loop %.3f s)' % loops[base] if base in loops else ''))

    for f in sorted(os.listdir(os.path.join(SRC, 'hdri'))):
        if f.endswith('.hdr'): shutil.copyfile(os.path.join(SRC, 'hdri', f), os.path.join(OUT, 'sky', f))
        elif f.endswith('.webp'): open(os.path.join(OUT, 'sky', f[:-5] + '.png'), 'wb').write(webp_to_png(open(os.path.join(SRC, 'hdri', f), 'rb').read(), f[:-5]))
        man['sky'].append(out_name('hdri/' + f))
    for f in sorted(os.listdir(os.path.join(SRC, 'lightmaps'))):
        if f.endswith('.webp'):
            open(os.path.join(OUT, 'lightmaps', f[:-5] + '.png'), 'wb').write(webp_to_png(open(os.path.join(SRC, 'lightmaps', f), 'rb').read(), f[:-5]))
            man['lightmaps'].append(out_name('lightmaps/' + f))

    # sounds made only for the port (make_ue_audio.py: the voice-free stadium crowd bed)
    import make_ue_audio
    make_ue_audio.main()
    man['audio']['amb_crowd.wav'] = {'from': 'make_ue_audio.py', 'loop': True}
    # the effect textures (make_fx_textures.py: the browser game's canvas painters run in headless Chrome)
    import make_fx_textures
    make_fx_textures.main()
    # the paddle face patterns / rank finishes (make_paddle_textures.py: models.js's painters, same way)
    import make_paddle_textures
    make_paddle_textures.main()
    man['fx'] = ['fx/pfx_atlas.png', 'fx/fx_ring.png', 'fx/aura_ring.png']

    man['core'] = [out_name(r) for r in maps['core']]
    for mid, m in maps['maps'].items():
        man['maps'][mid] = {'name': m['name'], 'files': [out_name(r) for r in m['assets']]}
    for f in man['core'] + [x for m in man['maps'].values() for x in m['files']]:
        assert os.path.exists(os.path.join(OUT, f)), 'missing ' + f
    json.dump(man, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    total = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)
    print('wrote %s (%.1f MB)' % (os.path.relpath(OUT, ROOT), total / 1048576))
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
