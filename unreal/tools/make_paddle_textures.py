# The paddle face textures of the browser game for Unreal (export_assets.py runs it; it writes unreal/assets/ue/paddle/):
#   pat_<id>_f.png / pat_<id>_w.png - every PADDLE_PATTERNS pattern (src/render/models.js paintPaddlePattern + the carbon
#       twill of paddlePatternTex). A pattern is painted in the paddle's colour (base) and the pattern colour (acc), and
#       everything the canvas does with them is a straight blend, so each pixel = F + Wb x base + Wa x acc (sRGB values).
#       It is painted three times (both black, base white, acc white) to get F (the _f image, RGB) and the weights
#       Wb / Wa (the _w image's red / green). M_PaddleFace puts any two colours back in. ('topo' blends the LINEAR acc
#       values in as if they were sRGB - THREE.Color's .r - so the game passes it the linear numbers; 'circuit' draws
#       #3dffa8 when acc = base, which the game passes as acc in that case; 'camo' paints a third colour made from both,
#       c2 = sRGB(0.7 x (lin(base) + lin(acc)) / 2): its weight is the _w image's blue, the game works c2 out the same way.)
#   fin_<id>.png - every PADDLE_FINISH rank finish (paintPaddleFinish: fixed colours).
# The functions are copied out of the game's source as they are and run in headless Chrome (muted, no window) with the
# game's own three.js, so a change to them carries over on the next export. Canvas row 0 = UV v 0, as in the game.
import base64
import json
import os
import re
import subprocess
import sys
import tempfile

from make_fx_textures import CHROME, ROOT, js_function

OUT = os.path.join(ROOT, 'unreal', 'assets', 'ue', 'paddle')


def js_const(path, name):
    """The source of `const <name> = ...;` up to the statement's end (brackets matched)."""
    src = open(os.path.join(ROOT, path), encoding='utf-8').read()
    i = src.index('const ' + name + ' =')
    depth, k = 0, i
    while True:
        c = src[k]
        if c in '[{(':
            depth += 1
        elif c in ']})':
            depth -= 1
        elif c == ';' and depth == 0:
            return src[i:k + 1]
        k += 1


PAGE = r'''
const W = 256, H = 512;
function twill(x) {   // paddlePatternTex's carbon twill, as it is there
  x.globalAlpha = 0.13; x.fillStyle = '#000';
  for (let y = 0; y < H; y += 4) for (let xx = ((y / 4) % 4) * 2; xx < W; xx += 8) x.fillRect(xx, y, 4, 2);
  x.globalAlpha = 0.07; x.fillStyle = '#fff';
  for (let y = 2; y < H; y += 4) for (let xx = ((y / 4 | 0) % 4) * 2 + 4; xx < W; xx += 8) x.fillRect(xx, y, 4, 2);
  x.globalAlpha = 1;
}
function paint(pat, base, acc, c2) {
  window.C2 = c2 || '#000000';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  paintPaddlePattern(x, W, H, pat, base, acc); twill(x);
  return x.getImageData(0, 0, W, H).data;
}
const out = {pat:{}, fin:{}};
for (const [id] of PADDLE_PATTERNS) {
  const F = paint(id, '#000000', '#000001'), B = paint(id, '#ffffff', '#000000'), A = paint(id, '#000000', '#ffffff');
  const C = paint(id, '#000000', '#000001', '#ffffff');
  const cf = document.createElement('canvas'), cw = document.createElement('canvas'); cf.width = cw.width = W; cf.height = cw.height = H;
  const xf = cf.getContext('2d'), xw = cw.getContext('2d'), df = xf.createImageData(W, H), dw = xw.createImageData(W, H);
  for (let i = 0; i < W * H * 4; i += 4) {
    let wb = 0, wa = 0, wc = 0;
    for (let c = 0; c < 3; c++) { df.data[i + c] = F[i + c]; wb += B[i + c] - F[i + c]; wa += A[i + c] - F[i + c]; wc += C[i + c] - F[i + c]; }
    dw.data[i] = Math.max(0, Math.min(255, Math.round(wb / 3))); dw.data[i + 1] = Math.max(0, Math.min(255, Math.round(wa / 3)));
    dw.data[i + 2] = Math.max(0, Math.min(255, Math.round(wc / 3))); df.data[i + 3] = dw.data[i + 3] = 255;
  }
  xf.putImageData(df, 0, 0); xw.putImageData(dw, 0, 0);
  out.pat[id] = [cf.toDataURL(), cw.toDataURL()];
}
for (const id of Object.keys(PADDLE_FINISH)) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  paintPaddleFinish(cv.getContext('2d'), W, H, id); out.fin[id] = cv.toDataURL();
}
document.body.textContent = '@@' + JSON.stringify(out) + '@@';
'''


def painter_source():
    m = 'src/render/models.js'
    pat = js_function(m, 'paintPaddlePattern')
    old = "cols = [acc, '#' + c2.getHexString(), '#1c1f17']"
    if old not in pat:
        sys.exit('make_paddle_textures: the camo colours changed in models.js - update the c2 layer here and in DinkAthlete.cpp')
    pat = pat.replace(old, "cols = [acc, window.C2, '#1c1f17']")   # c2 painted as its own layer
    return '\n'.join([js_const(m, 'PADDLE_PATTERNS'), js_const(m, 'PADDLE_FINISH'), js_function(m, 'paintPaddleFinish'), pat])


def main():
    if not os.path.exists(CHROME):
        sys.exit('make_paddle_textures: Google Chrome not found (set PB_CHROME)')
    os.makedirs(OUT, exist_ok=True)
    code = painter_source()
    three = os.path.join(ROOT, 'src', 'vendor', 'three.bundle.js')
    html = ('<!doctype html><html><body><script src="file://' + three + '"></script><script>\n' + code + PAGE +
            '</script></body></html>')
    with tempfile.TemporaryDirectory(prefix='pb-padtex-') as tmp:
        page = os.path.join(tmp, 'pad.html')
        open(page, 'w', encoding='utf-8').write(html)
        dom = subprocess.run([CHROME, '--headless=new', '--mute-audio', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files',
                              '--user-data-dir=' + tmp + '/prof', '--virtual-time-budget=20000', '--dump-dom', 'file://' + page],
                             capture_output=True, text=True, timeout=300).stdout
    hit = re.search(r'@@(.*?)@@', dom, re.S)
    if not hit:
        sys.exit('make_paddle_textures: Chrome returned no textures')
    data = json.loads(hit.group(1).replace('&quot;', '"'))
    n = 0
    for pid, (f, w) in data['pat'].items():
        for suf, url in (('f', f), ('w', w)):
            open(os.path.join(OUT, 'pat_%s_%s.png' % (pid, suf)), 'wb').write(base64.b64decode(url.split(',', 1)[1])); n += 1
    for fid, url in data['fin'].items():
        open(os.path.join(OUT, 'fin_%s.png' % fid), 'wb').write(base64.b64decode(url.split(',', 1)[1])); n += 1
    print('paddle %d patterns, %d finishes (%d PNGs) -> %s' % (len(data['pat']), len(data['fin']), n, os.path.relpath(OUT, ROOT)))


if __name__ == '__main__':
    main()
