// ======================= REPLAYS + DYNAMIC RALLY CAMERA (v2.18) =======================
// Replays: every match records the rally in progress as snapshots (net.js netSnapshotObj, the same data spectators
// get) at 60 Hz. When a rally ends it is kept as Replay.last. Playback draws those snapshots instead of the live sim
// (the match is paused meanwhile and everything is put back afterwards), in slow motion by default, with a broadcast
// side camera that follows the ball. Open it with T between points (offline matches), from the pause menu, or from
// the results card ("Watch replay"; any match, online too, because the match is over by then).
// Rally camera: in a long rally the match camera slowly swings to a lower, closer, drifting angle (Settings).
const REPLAY_HZ = 60, REPLAY_MAX_S = 25, REPLAY_TAIL = 1.3;
const Replay = {cur:[], last:null, on:null, lastT:-1, tailUntil:-1, lastRec:-1};
function replayReset() { Replay.cur = []; Replay.last = null; Replay.on = null; Replay.tailUntil = -1; Replay.lastRec = -1; }
// record (offline / host: from the live sim; guest / spectator: the snapshots that arrive)
function replayRecord(snap) {
  if (!snap) return;
  if (snap.t - Replay.lastRec < 1 / REPLAY_HZ - 1e-4 && snap.t >= Replay.lastRec) return;
  Replay.lastRec = snap.t;   // (Sim.t on this machine for offline / host; host time for a guest)
  const st = snap.m && snap.m[0];
  if (st === 'serve' && !(Replay.tailUntil > 0)) return;
  Replay.cur.push(snap);
  if (Replay.cur.length > REPLAY_HZ * REPLAY_MAX_S) Replay.cur.splice(0, Replay.cur.length - REPLAY_HZ * REPLAY_MAX_S);
  if (Replay.tailUntil > 0 && snap.t >= Replay.tailUntil) {   // the rally plus a moment after it: keep it
    Replay.last = {snaps:Replay.cur.slice(), names:(Game.names || []).slice(), end:Replay.endInfo};
    Replay.cur = []; Replay.tailUntil = 0;
  }
}
function replayTick() {   // called once per frame from the loop
  if (Replay.on) return;
  if (Game.mode === 'guest' || Game.mode === 'watch') { const s = Net.snaps[Net.snaps.length - 1]; if (s) replayRecord(s); }
  else if (Sim.players.length && Sim.t - Replay.lastRec >= 1 / REPLAY_HZ - 1e-4 && (Match.state === 'serving' || Match.state === 'rally' || Match.state === 'point' || Match.state === 'over')) replayRecord(netSnapshotObj());
}
function replayOnEvent(e) {
  if (e.type === 'serveSetup') { if (Replay.tailUntil > 0) replayCommit(); Replay.cur = []; Replay.tailUntil = 0; }
  else if (e.type === 'rallyEnd' && !e.tutorial) { Replay.tailUntil = (Sim.t || 0) + REPLAY_TAIL; Replay.endInfo = {reason:e.reason, sub:e.sub, winner:e.winner}; }
}
function replayCommit() { if (Replay.cur.length > 10) Replay.last = {snaps:Replay.cur.slice(), names:(Game.names || []).slice(), end:Replay.endInfo}; Replay.cur = []; Replay.tailUntil = 0; }
const replayCanNow = () => app === 'game' && !Replay.on && (Game.mode === 'single' || Game.mode === 'local') && (Match.state === 'point' || Match.state === 'serve') && !!Replay.last;

// ---------- playback
function replayStart(fromResults) {
  if (Replay.tailUntil > 0) replayCommit();
  const R = Replay.last; if (!R || R.snaps.length < 10 || Replay.on) return false;
  // what the live match needs back afterwards
  const save = {t:Sim.t, ts:Clock.tickStart, span:Clock.span, ball:{p:vcopy(Sim.ball.p), v:vcopy(Sim.ball.v), w:vcopy(Sim.ball.w), laser:Sim.ball.laser, active:Sim.ball.active},
    P:Sim.players.map(a => ({pos:{...a.pos}, prev:{...a.prev}, vel:{...a.vel}, swing:a.swing, dive:a.dive, alt:a.alt, sig:a.sig, sigArmed:a.sigArmed, frozen:a.frozen})),
    state:Match.state, paused:Game.paused, pauseOn:$('pause').classList.contains('on'), fromResults, slowmo:FX.slowmo, finale:FX.finale};
  Replay.on = {snaps:R.snaps, t:R.snaps[0].t, speed:0.4, save, end:R.end};
  Game.paused = true; FX.finale = null;
  if (fromResults) $('results').classList.remove('on');
  $('pause').classList.remove('on');
  replayBar(true);
  return true;
}
function replayStop() {
  const O = Replay.on; if (!O) return;
  const s = O.save;
  Sim.t = s.t; Clock.tickStart = s.ts; Clock.span = s.span;
  Object.assign(Sim.ball, {p:s.ball.p, v:s.ball.v, w:s.ball.w, laser:s.ball.laser, active:s.ball.active});
  Sim.players.forEach((a, i) => Object.assign(a, s.P[i]));
  Game.paused = s.paused; FX.finale = s.finale; FX.replay = null;
  Replay.on = null; replayBar(false);
  if (s.fromResults) $('results').classList.add('on');
  if (s.pauseOn) $('pause').classList.add('on');
}
function replayBar(on) {
  let el = $('replayBar');
  if (!el) { el = document.createElement('div'); el.id = 'replayBar'; el.className = 'replayBar'; ($('hud') || document.body).appendChild(el); }
  el.classList.toggle('on', !!on);
  if (on) replayBarText();
}
function replayBarText() {
  const O = Replay.on, el = $('replayBar'); if (!O || !el) return;
  const e = O.end || {}, n = O.snaps, prog = Math.max(0, Math.min(1, (O.t - n[0].t) / Math.max(0.01, n[n.length - 1].t - n[0].t)));
  el.innerHTML = '<b>REPLAY</b><span class="rpSpeed">' + (O.speed < 1 ? 'Slow motion ' + O.speed + 'x' : 'Normal speed') + '</span>' +
    (e.reason ? '<span class="rpWhy">' + esc0(e.reason) + (e.sub ? ' · ' + esc0(e.sub) : '') + '</span>' : '') +
    '<i class="rpProg"><i style="width:' + (prog * 100).toFixed(1) + '%"></i></i><small>Space: speed · ← →: skip · T / Esc: close</small>';
}
function replayFrame(dt) {
  const O = Replay.on, sn = O.snaps, t1 = sn[sn.length - 1].t;
  O.t += dt * O.speed;
  if (O.t >= t1) { O.hold = (O.hold || 0) + dt; O.t = t1; if (O.hold > 1.2) { O.t = sn[0].t; O.hold = 0; } }   // loops
  let i = 0; while (i < sn.length - 2 && sn[i + 1].t <= O.t) i++;
  const s0 = sn[i], s1 = sn[Math.min(i + 1, sn.length - 1)], k = clamp((O.t - s0.t) / Math.max(1e-3, s1.t - s0.t), 0, 1);
  const b = j => lerp(s0.b[j], s1.b[j], k);
  Sim.ball.p = V3(b(0), Math.max(BALL_R, b(1)), b(2)); Sim.ball.v = V3(b(3), b(4), b(5)); Sim.ball.w = V3(s1.b[6], s1.b[7], s1.b[8]); Sim.ball.active = true;
  Sim.ball.laser = s1.lz ? {s:s1.lz[0], g1:s1.lz[1], g2:s1.lz[2]} : null;
  for (let j = 0; j < Sim.players.length; j++) {
    const o = Sim.players[j], p0 = s0.P[j], p1 = s1.P[j]; if (!p0 || !p1) continue;
    o.prev = {x:p0.x, z:p0.z, y:p0.h || 0}; o.pos = {x:p1.x, z:p1.z}; o.vel = {x:p1.vx, z:p1.vz}; o.alt = p1.h || 0;
    o.swing = swingFromNet(p1.s); o.dive = diveFromNet(p1.d); o.sig = p1.g || 0;
  }
  Sim.t = O.t; Clock.tickStart = s0.t; Clock.span = Math.max(1e-3, s1.t - s0.t);
  FX.replay = {t:O.t};
  _bp.set(Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z);
  drawFrame(O.t, _bp, dt * O.speed);
  if ((HUD.frame % 6) === 0) replayBarText();
}
addEventListener('keydown', e => {
  if (app !== 'game') return;
  if (Replay.on) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter') { Replay.on.speed = Replay.on.speed < 1 ? 1 : (Replay.on.speed === 1 ? 0.2 : 0.4); replayBarText(); }
    else if (e.code === 'ArrowLeft') Replay.on.t = Math.max(Replay.on.snaps[0].t, Replay.on.t - 1.5);
    else if (e.code === 'ArrowRight') Replay.on.t = Math.min(Replay.on.snaps[Replay.on.snaps.length - 1].t, Replay.on.t + 1.5);
    else if (e.code === 'KeyT' || e.code === 'Escape' || e.code === 'KeyP') replayStop();
    return;
  }
  if (e.code === 'KeyT' && !e.repeat && replayCanNow()) { e.preventDefault(); replayStart(false); }
}, true);

// broadcast replay camera: from the side of the court, following the ball, slowly orbiting
function replayCamera(cam, look) {
  const b = Sim.ball.p, t = FX.replay.t;
  // high on the side (above the umpire's chair and courtside furniture), drifting a little along the court
  const drift = Math.sin(t * 0.18);
  cam.position.set(HW + 7.5, 5.4 + b.y * 0.25, b.z * 0.5 + drift * 2.2);
  look.set(b.x * 0.5, Math.max(0.5, b.y * 0.55), b.z * 0.85);
  return 46;
}

// ---------- dynamic rally camera (called from directCamera, single view only)
const RALLY_CAM = {from:6, full:12};
function rallyCamera(cam, look, s, dt, ax) {
  const want = S.rallyCam !== 'off' && Match.state === 'rally' && !FX.intro && !FX.finale ? clamp((Match.shots - RALLY_CAM.from + 1) / (RALLY_CAM.full - RALLY_CAM.from), 0, 1) : 0;
  FX.rallyK = (FX.rallyK || 0) + (want - (FX.rallyK || 0)) * Math.min(1, dt * (want > (FX.rallyK || 0) ? 0.9 : 2.2));
  const k = smooth01(FX.rallyK); if (k < 0.002) return 0;
  FX.rallyT = (FX.rallyT || 0) + dt;
  const sway = Math.sin(FX.rallyT * 0.32);
  cam.position.x += (sway * 2.6 + ax * 0.15) * k;
  cam.position.y -= 0.75 * k;
  cam.position.z -= s * 1.1 * k;
  look.x += sway * 0.6 * k; look.y -= 0.1 * k;
  return -5 * k;   // fov change
}
