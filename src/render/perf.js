// ======================= FRAME TIMING + FPS READOUT + AUTOMATIC RESOLUTION (v2.20, graphics update 1) =======================
// main.js's loop calls perfBegin / perfEnd around every frame. CPU ms = the JS time of the frame; GPU ms = a WebGL timer
// query (EXT_disjoint_timer_query_webgl2) read back a few frames later, where the browser offers one (not in headless
// Chrome / Safari: the readout then says "CPU only"). "could run" = 1000 / the larger of the two: how fast the game would
// go on a faster screen (the owner's screen is 60 Hz; the target is 120 FPS on High = ~8.3 ms a frame).
// Settings -> Show FPS (S.showFps, kept on this computer). On High / Medium / Low the controller in src/core/dynres.js
// lowers the render resolution (renderer pixel ratio x Perf.scale) when frames run late; Ultra always stays at 1.
const Perf = {scale:1, basePr:1, dyn:dynresNew(), stats:{fps:60, cpuMs:0, gpuMs:null, could:0, scale:1}, gpu:false,
  t0:0, last:0, ext:null, gl:null, queries:[], open:null, el:null, shown:0};
(function perfInit() {
  try { Perf.gl = renderer.getContext(); Perf.ext = Perf.gl.getExtension('EXT_disjoint_timer_query_webgl2'); Perf.gpu = !!Perf.ext; } catch (e) { Perf.ext = null; }
  const el = Perf.el = document.createElement('div'); el.id = 'fpsMeter'; document.body.appendChild(el);
})();
const perfDynOn = () => app === 'game' && S.quality !== 'ultra';
// the render scale on top of the quality level's pixel ratio (applyGraphics sets Perf.basePr); Ultra is never scaled
function perfSetScale(s) {
  if (S.quality === 'ultra') s = 1;
  Perf.scale = s; Perf.dyn.scale = s; Perf.stats.scale = s;
  renderer.setPixelRatio(Perf.basePr * s); renderer.setSize(innerWidth, innerHeight);
  if (typeof Post !== 'undefined') Post.apply();
}
function perfReset() { Perf.dyn = dynresNew(); Perf.scale = 1; Perf.stats.scale = 1; }
function perfBegin(now) {
  Perf.t0 = performance.now();
  // the frame's draw calls / triangles: three.js resets its counters on every render call (each post pass is one), so
  // count the whole frame instead (perfDebugLine, the baseline numbers)
  const info = renderer.info; info.autoReset = false; info.reset();
  Perf.dt = Perf.last ? (now - Perf.last) / 1000 : 0; Perf.last = now;
  const gl = Perf.gl, ext = Perf.ext;
  if (ext && app === 'game' && !Perf.open && Perf.queries.length < 4) {
    const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); Perf.open = q;
  }
}
function perfEnd() {
  const s = Perf.stats, gl = Perf.gl, ext = Perf.ext, cpu = performance.now() - Perf.t0, ri = renderer.info.render;
  Perf.frameInfo = {calls:ri.calls, triangles:ri.triangles};
  if (Perf.open) { gl.endQuery(ext.TIME_ELAPSED_EXT); Perf.queries.push(Perf.open); Perf.open = null; }
  // finished GPU queries (oldest first); a disjoint event (GPU reset, power state change) spoils them: drop
  while (Perf.queries.length && gl.getQueryParameter(Perf.queries[0], gl.QUERY_RESULT_AVAILABLE)) {
    const q = Perf.queries.shift();
    if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; s.gpuMs = s.gpuMs == null ? ms : s.gpuMs + (ms - s.gpuMs) * 0.1; }
    gl.deleteQuery(q);
  }
  s.cpuMs += (cpu - s.cpuMs) * 0.1;
  if (Perf.dt > 0 && Perf.dt < 0.5) s.fps += (1 / Perf.dt - s.fps) * 0.1;
  s.could = 1000 / Math.max(0.5, s.cpuMs, s.gpuMs || 0);
  if (perfDynOn() && dynresUpdate(Perf.dyn, {dt:Perf.dt, workMs:cpu, gpuMs:Perf.ext ? s.gpuMs : null})) perfSetScale(Perf.dyn.scale);
  perfShow();
}
function perfShow() {
  const on = S.showFps === 'on', el = Perf.el; el.classList.toggle('on', on);
  if (!on || Perf.t0 - Perf.shown < 250) return;
  Perf.shown = Perf.t0;
  const s = Perf.stats, ms = Math.max(s.cpuMs, s.gpuMs || 0);
  // (the menus' 3D preview runs on its own renderer, which isn't timed: there the timing would be meaningless)
  if (app !== 'game') { el.textContent = Math.round(s.fps) + ' FPS · timing shows in a match'; return; }
  el.textContent = Math.round(s.fps) + ' FPS · ' + ms.toFixed(1) + ' ms · could run ~' + Math.min(999, Math.round(s.could)) +
    (Perf.scale < 1 ? ' · ' + Math.round(Perf.scale * 100) + '% res' : '') + (Perf.gpu ? '' : ' · CPU only');
}
// one line for the H debug panel
function perfDebugLine() {
  const s = Perf.stats, r = Perf.frameInfo || renderer.info.render;
  return `gpu ${s.gpuMs == null ? '-' : s.gpuMs.toFixed(2)} ms · cpu ${s.cpuMs.toFixed(2)} ms · res ${Math.round(Perf.scale * 100)}% · calls ${r.calls} · tris ${r.triangles}`;
}
