#!/usr/bin/env python3
# Records the browser game's athlete rigs during a real computer-vs-computer match (headless Chrome, muted) as a
# reference for rigtest.cpp: every AthleteRig.update call's inputs, the paddle pose it returned and the 24 bones'
# world matrices, plus react() / splitStep() calls. Needs websocket-client (pip install websocket-client).
#   python3 record_js.py <dist/pickleball.html> <out.txt> [seconds] [map]
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
import websocket

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
html, out = os.path.abspath(sys.argv[1]), sys.argv[2]
secs = float(sys.argv[3]) if len(sys.argv) > 3 else 25
mp = sys.argv[4] if len(sys.argv) > 4 else 'gym'
PORT = int(os.environ.get('PORT', 9351))
REC = r"""(() => {
const v3 = v => [v.x, v.y, v.z], ST = {ground:0, volley:1, dink:2, overhead:3, serve:4};
const STATES = ['menu', 'serve', 'serving', 'rally', 'point', 'over', 'drill'];
window.__rec = []; window.__on = false; let nid = 0;
const R = AthleteRig.prototype, ou = R.update, orc = R.react, osp = R.splitStep;
const id = r => r.__id || (r.__id = ++nid), mine = r => window.__on && Visual.rigs.includes(r);
R.react = function (k) { if (mine(this)) __rec.push('R ' + id(this) + ' ' + k); return orc.call(this, k); };
R.splitStep = function () { if (mine(this)) __rec.push('S ' + id(this)); return osp.call(this); };
R.update = function (a, pose, ball, dt, bh, ctx) {
  if (!mine(this)) return ou.call(this, a, pose, ball, dt, bh, ctx);
  const sw = a.swing, dv = a.dive, c = ctx || {};
  const f = [id(this), this.look.height || 1, a.facing, a.idx, a.side, a.vel.x, a.vel.z, a.pos.x, a.pos.z, a.prev.x, a.prev.y || 0, a.prev.z,
    a.alt || 0, a.dims.b, a.dims.handle, Clock.tickStart, Clock.span, ...v3(pose.P), ...v3(pose.n), ...v3(pose.tip), ...v3(pose.xa), pose.t,
    ball.x, ball.y, ball.z, dt, bh ? 1 : 0, STATES.indexOf(c.state), c.server ?? -1, Match.state === 'rally' ? 1 : 0];
  if (sw) f.push(1, ST[sw.type], sw.side, ...v3(sw.C), ...v3(sw.body0), ...v3(sw.right), sw.t0, sw.tc, sw.tEnd, sw.tw); else f.push(0);
  if (dv) f.push(1, dv.ts, dv.tB, dv.tl, dv.tu, dv.tDone, dv.ux, dv.uz, dv.side); else f.push(0);
  const o = ou.call(this, a, pose, ball, dt, bh, ctx);
  f.push(...v3(o.P), ...v3(o.n), ...v3(o.tip), ...v3(o.xa));
  for (const n of BONE_NAMES) { const b = this.b[n]; b.updateWorldMatrix(true, false); f.push(...b.matrixWorld.elements); }
  __rec.push('U ' + f.join(' '));
  return o;
};
return 'ok';
})()"""
prof = tempfile.mkdtemp(prefix='rigrec')
p = subprocess.Popen([CHROME, '--headless=new', '--mute-audio', '--remote-debugging-port=%d' % PORT, '--user-data-dir=' + prof,
                      '--window-size=640,360', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files', 'about:blank'],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(100):
        try:
            tabs = json.load(urllib.request.urlopen('http://127.0.0.1:%d/json' % PORT)); break
        except Exception:
            time.sleep(0.2)
    ws = websocket.create_connection(next(t for t in tabs if t['type'] == 'page')['webSocketDebuggerUrl'], timeout=600)
    n = [0]

    def call(m, **pr):
        n[0] += 1; i = n[0]; ws.send(json.dumps({'id': i, 'method': m, 'params': pr}))
        while True:
            r = json.loads(ws.recv())
            if r.get('id') == i:
                return r.get('result', r.get('error'))

    def ev(js):
        r = call('Runtime.evaluate', expression=js, returnByValue=True, awaitPromise=True)
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', str(r['exceptionDetails']))[:500])
        return r.get('result', {}).get('value')

    def until(js, timeout):
        t0 = time.time()
        while not ev(js):
            if time.time() - t0 > timeout:
                raise RuntimeError('timeout: ' + js)
            time.sleep(0.25)
    call('Page.enable')
    call('Page.navigate', url='file://' + html)
    until("typeof app !== 'undefined' && app === 'menu'", 180)
    print(ev(REC))
    ev("window.__on = true, startMatch('single', {diff:'hard', map:'%s', bestOf:1}).then(() => 1)" % mp)   # (from the rigs' creation)
    until("app === 'game' && Visual.rigs.length === 2 && !!Visual.rigs[0]", 120)
    ev("Game.intro && introEnd(), Sim.ctrl[0] = 'ai', 1")
    time.sleep(secs)
    ev("window.__on = false, 1")
    rec = ev("__rec.join('\\n')")
    open(out, 'w').write(rec + '\n')
    print('records', rec.count('\n') + 1, 'updates', rec.count('U '), 'reacts', rec.count('\nR '), 'splits', rec.count('\nS '))
finally:
    p.terminate(); time.sleep(0.5); shutil.rmtree(prof, ignore_errors=True)
