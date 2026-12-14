# The effect textures of the browser game, painted by the browser game's own canvas code and saved as PNGs for Unreal
# (export_assets.py runs it; it writes unreal/assets/ue/fx/):
#   pfx_atlas.png - src/render/particles.js pfxAtlas(): the particle sprite sheet, 4 x 3 cells of 128 px (glow, spark,
#                   star, confetti, smoke, flame, ring, ember, heart, coin, bubble, petal), row 0 at the top
#   fx_ring.png   - src/render/fx.js ringTexture(): the soft glowing band of the effect rings (vfxRing)
#   aura_ring.png - src/render/aura.js auraRingTex(): an aura's ground ring
# The functions are copied out of the game's source as they are and run in headless Chrome (muted, no window), so a
# change to them in the game carries over on the next export.
import base64
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'unreal', 'assets', 'ue', 'fx')
CHROME = os.environ.get('PB_CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')


def js_function(path, name):
    """The source of `function <name>(...) {...}` in a file (braces matched, strings / comments skipped)."""
    src = open(os.path.join(ROOT, path), encoding='utf-8').read()
    i = src.index('function ' + name + '(')
    j = src.index('{', i)
    depth, k, n = 0, j, len(src)
    while k < n:
        c = src[k]
        if c in '\'"`':
            q = c; k += 1
            while src[k] != q:
                k += 2 if src[k] == '\\' else 1
        elif src.startswith('//', k):
            k = src.index('\n', k)
        elif c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return src[i:k + 1]
        k += 1
    raise ValueError('unbalanced ' + name)


def main():
    if not os.path.exists(CHROME):
        sys.exit('make_fx_textures: Google Chrome not found (set PB_CHROME)')
    os.makedirs(OUT, exist_ok=True)
    fns = [js_function('src/render/particles.js', 'pfxAtlas'), js_function('src/render/fx.js', 'ringTexture'),
           js_function('src/render/aura.js', 'auraRingTex')]
    html = ('<!doctype html><html><body><script>\n'
            "const THREE = {SRGBColorSpace:'srgb', CanvasTexture:function (c) { return c; }};\nlet AURA_TEX = null;\n"
            + '\n'.join(fns) +
            '\ndocument.body.textContent = "@@" + JSON.stringify({atlas: pfxAtlas().toDataURL(), ring: ringTexture().toDataURL(),'
            ' aura: auraRingTex().toDataURL()}) + "@@";\n</script></body></html>')
    with tempfile.TemporaryDirectory(prefix='pb-fxtex-') as tmp:
        page = os.path.join(tmp, 'fx.html')
        open(page, 'w', encoding='utf-8').write(html)
        dom = subprocess.run([CHROME, '--headless=new', '--mute-audio', '--disable-gpu', '--no-first-run', '--user-data-dir=' + tmp + '/prof',
                              '--dump-dom', 'file://' + page], capture_output=True, text=True, timeout=120).stdout
    m = re.search(r'@@(.*?)@@', dom, re.S)
    if not m:
        sys.exit('make_fx_textures: Chrome returned no textures')
    data = json.loads(m.group(1).replace('&quot;', '"'))
    for key, name in (('atlas', 'pfx_atlas.png'), ('ring', 'fx_ring.png'), ('aura', 'aura_ring.png')):
        png = base64.b64decode(data[key].split(',', 1)[1])
        open(os.path.join(OUT, name), 'wb').write(png)
        print('fx     %-20s %6d bytes' % (name, len(png)))


if __name__ == '__main__':
    main()
