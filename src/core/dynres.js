// ======================= AUTOMATIC RESOLUTION (v2.20, graphics update 1) =======================
// Owner: smooth frames first (aiming for 120 FPS on fast screens), so on High and below the render resolution drops a
// step when frames run late and comes back when there is headroom (every quality level; src/render/perf.js decides).
// Pure (no THREE / DOM): fed one frame at a time, tested in tools/sim-test.js.
// - refresh: the screen's frame interval, learnt from the shortest typical gaps between frames (fast toward shorter,
//   very slow toward longer) and kept within 240 .. 50 Hz, so a game stuck at 30 FPS keeps counting as slow.
// - a frame is OVER when it came late (dt > refresh x miss) or the GPU used nearly the whole frame (gpuOver); UNDER
//   (headroom) when it came on time and the work took < headroom of the frame. Long hitches (loading, a hidden tab,
//   main.js's 0.1 s clamp) are ignored.
// - overHold s of OVER frames -> one step down; hold s of UNDER frames -> one step up. A drop right after a raise means
//   the raise was too early: hold doubles (up to holdMax), so it can't flicker between two sizes.
const DYNRES = {min:0.7, max:1, step:0.1, overHold:0.5, underHold:3, holdMax:24, miss:1.5, headroom:0.6, gpuOver:0.9, hitch:0.09,
  refreshMin:1 / 240, refreshMax:1 / 50};
function dynresNew() { return {scale:1, refresh:1 / 60, overT:0, underT:0, hold:DYNRES.underHold, lastUp:-1, t:0}; }
// f = {dt (s since the last frame), workMs (CPU ms for the frame), gpuMs (GPU ms or null)} -> true when st.scale changed
function dynresUpdate(st, f) {
  const D = DYNRES, dt = f.dt;
  if (!(dt > 0) || dt >= D.hitch) return false;
  st.t += dt;
  st.refresh += (dt - st.refresh) * (dt < st.refresh ? 0.2 : 0.005);
  st.refresh = Math.min(D.refreshMax, Math.max(D.refreshMin, st.refresh));
  const gpu = f.gpuMs != null ? f.gpuMs : null, budget = st.refresh * 1000;
  const over = dt > st.refresh * D.miss || (gpu != null && gpu > budget * D.gpuOver);
  const under = !over && dt <= st.refresh * 1.2 && Math.max(f.workMs || 0, gpu || 0) < budget * D.headroom;
  const set = s => { const v = Math.round(Math.min(D.max, Math.max(D.min, s)) * 100) / 100; const ch = v !== st.scale; st.scale = v; return ch; };
  if (over) {
    st.underT = 0; st.overT += dt;
    if (st.overT >= D.overHold) {
      st.overT = 0;
      if (st.lastUp >= 0 && st.t - st.lastUp < 2 * st.hold) { st.hold = Math.min(D.holdMax, st.hold * 2); st.lastUp = -1; }
      return set(st.scale - D.step);
    }
  } else if (under) {
    st.overT = 0; st.underT += dt;
    if (st.underT >= st.hold) {
      st.underT = 0;
      if (st.scale < D.max) { st.lastUp = st.t; return set(st.scale + D.step); }
    }
  }
  return false;
}
