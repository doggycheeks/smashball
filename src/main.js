// ======================= GAME LOOP, MODES, INPUT, CAMERAS, HUD =======================
// Modes: single (you vs AI) | local (2 players, one keyboard, split screen) |
//        host / guest (online, see src/net.js)
let app = 'boot';            // boot | menu | loading | game
let acc = 0, msgTimer = 0, fpsAvg = 60, tickCount = 0, guestAcc = 0;
const Game = {mode:'single', localSide:0, names:['You', 'AI']};
const P2_LOOK = Object.assign({}, AI_LOOK, {shirt:'#e11d48', shorts:'#1f2937', paddleColor:'#f59e0b', hair:'ponytail', body:'athletic', skin:'#e0ac69', headwear:'visor', top:'tank', bottom:'skort'});

// ---------- input ----------
const keys = {};
const mouse = new THREE.Vector2(0, 0.3);
// v2.2 key bindings are settings (Settings -> Controls; S.keybinds.p1 / p2 override these defaults). P1's are also the
// solo / online keys (the arrow keys always move too there).
const KEY_DEF = {
  p1:{up:'KeyW', down:'KeyS', left:'KeyA', right:'KeyD', swing:'Space', power:'ShiftLeft', curveL:'KeyQ', curveR:'KeyE', sig:'KeyF'},
  p2:{up:'ArrowUp', down:'ArrowDown', left:'ArrowLeft', right:'ArrowRight', swing:'Enter', power:'ShiftRight', curveL:'Comma', curveR:'Period', sig:'Quote'}
};
const KEY_ACTIONS = [['up', 'Move forward'], ['down', 'Move back'], ['left', 'Move left'], ['right', 'Move right'], ['swing', 'Swing / serve (hold, let go)'],
  ['power', 'Power drive (hold)'], ['curveL', 'Curve left (hold)'], ['curveR', 'Curve right (hold)'], ['sig', 'Signature move']];
function binds(k) { const w = k ? 'p2' : 'p1'; return Object.assign({}, KEY_DEF[w], (S.keybinds || {})[w] || {}); }
function keymapOf(k) {
  const b = binds(k);
  return {up:b.up, down:b.down, left:b.left, right:b.right, swing:k ? [b.swing, 'NumpadEnter'] : [b.swing], power:[b.power], curveL:b.curveL, curveR:b.curveR, sig:b.sig};
}
const KEYMAP = {get 0() { return keymapOf(0); }, get 1() { return keymapOf(1); }};   // local 2-player
const SOLO_KEYS = {get power() { return [binds(0).power, 'ShiftRight']; }, get curveL() { return binds(0).curveL; }, get curveR() { return binds(0).curveR; }};
// v2.2 gamepads (pad k plays local slot k): left stick / d-pad move (and aim while you hit), A = hold to charge, X or RT =
// power, LB / RB = curve, Y = signature move, Start = pause
const Pad = [{}, {}];
function pollPads() {
  const out = [];
  let ps = []; try { ps = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []; } catch (e) {}
  for (let k = 0; k < 2; k++) {
    const p = ps[k], st = Pad[k]; if (!p) { st.connected = false; continue; }
    st.connected = true;
    const b = i => !!(p.buttons[i] && p.buttons[i].pressed), lx = p.axes[0] || 0, ly = p.axes[1] || 0, live = Math.hypot(lx, ly) > 0.22;
    let r = live ? lx : 0, f = live ? -ly : 0;
    if (b(12)) f = 1; if (b(13)) f = -1; if (b(14)) r = -1; if (b(15)) r = 1;
    const A = b(0), Y = b(3), St = b(9);
    st.power = b(2) || b(7); st.curve = (b(5) ? 1 : 0) - (b(4) ? 1 : 0);
    if (app === 'game') {
      if (A && !st.a) { chargeStart(k, st.power); if (Charge[k]) Charge[k].pad = true; }
      if (!A && st.a && Charge[k] && Charge[k].pad) chargeRelease(k);
      if (Y && !st.y) armSig(k);
      if (St && !st.start) togglePause();
    }
    st.a = A; st.y = Y; st.start = St;
    if (live || A || r || f) st.usedAt = performance.now();
    out[k] = {r, f, active:performance.now() - (st.usedAt || -1e9) < 4000};
  }
  return out;
}
let mouseRight = false;
// Shot modifiers held right now: {power, curve:-1 left / 0 / +1 right}
function heldMods(side, forcePower) {
  const km = Game.mode === 'local' ? KEYMAP[side] : SOLO_KEYS, pd = Pad[side] || {};
  return {power:!!forcePower || km.power.some(k => keys[k]) || (Game.mode !== 'local' && mouseRight) || !!pd.power,
    curve:((keys[km.curveR] ? 1 : 0) - (keys[km.curveL] ? 1 : 0)) || pd.curve || 0};
}
// v2.2 hold to charge, release to hit. While the swing button is held, Charge[k] fills (game time, so slow motion
// slows it too); letting go swings with that charge: a tap is a soft touch, a full charge hits hard. On your serve
// the side bar fills instead (SERVE_FILL to the top; the green zone SERVE_ZONE is the perfect serve).
const CHARGE_T = 0.7, SERVE_FILL = 1.2;
const Charge = [null, null];
const servingSlot = k => (Match.state === 'serve' || Match.state === 'serving') && Match.serverIdx === localSides()[k];
function chargeLevel(k) { const c = Charge[k]; if (!c) return 0; return Math.max(0, Sim.t - c.t0) / (c.serve ? SERVE_FILL : CHARGE_T); }
function chargeStart(k, forcePower) {
  if (Charge[k] || app !== 'game' || Game.paused || Game.intro || (Game.wait && Game.wait.size) || Game.mode === 'watch') return;   // (v2.8 spectators don't play)   // (v2.4.1: not while a player is still loading)
  Charge[k] = {t0:Sim.t, power:!!forcePower, serve:servingSlot(k) && Match.state === 'serve'};
}
function chargeRelease(k) {
  const c = Charge[k]; if (!c) return;
  const lv = Math.min(c.serve ? 1 : 1, chargeLevel(k)); Charge[k] = null;
  swingPressed(k, c.power, lv);
}
// v2.2 emotes (keys 1-4, P2: 7-0) between points
function emote(k, n) {
  const idx = localSides()[k]; if (idx == null || Game.intro || Game.mode === 'watch') return;
  if (Game.mode === 'guest') return netSend('ctrl', {k:'emote', n});
  if (Sim.inputs[idx]) Sim.inputs[idx].emote = n;
}
// v2.2 arm / disarm the signature move (when its meter is full); the next hit uses it
function armSig(k) {
  const idx = localSides()[k], a = Sim.players[idx]; if (!a || a.sig < 1 || Game.mode === 'watch') return;
  if (Game.mode === 'guest') return netSend('ctrl', {k:'arm'});
  if (Sim.inputs[idx]) Sim.inputs[idx].arm = true;
}
// k: the local player slot (0 = you / P1, 1 = P2 in a local match); v2.0: mapped to a Sim.players index
function swingPressed(k, forcePower, charge) {
  if (Game.mode === 'watch') return;
  const mods = heldMods(k, forcePower), idx = localSides()[k];
  mods.charge = clamp(charge == null ? 0.75 : charge, 0, 1);
  const hk = Sim.hack[idx]; if (hk && hk.power && Sim.hackOK) mods.charge = 1;   // (v2.17 DEV hack: full-power hits)
  if (typeof tutorialOnSwing === 'function') tutorialOnSwing(k, mods);
  if (Game.mode === 'guest') return guestSwing(mods);
  if (idx == null || !Sim.inputs[idx]) return;
  Sim.inputs[idx].swing = true; Sim.inputs[idx].swingMods = mods;
}
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (app !== 'game') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Slash', 'Comma', 'Period'].includes(e.code)) e.preventDefault();
  if (!e.repeat) {
    if (Game.mode === 'local') { for (const s of [0, 1]) { if (KEYMAP[s].swing.includes(e.code)) chargeStart(s); if (KEYMAP[s].sig === e.code) armSig(s); } }
    else { const b = binds(0); if (e.code === b.swing) chargeStart(0); if (e.code === b.sig) armSig(0); }
    if (e.code === 'KeyH') toggleDebug();
    const dn = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code), dn2 = ['Digit7', 'Digit8', 'Digit9', 'Digit0'].indexOf(e.code);
    if (dn >= 0) emote(0, dn); else if (dn2 >= 0 && Game.mode === 'local') emote(1, dn2);
    if (Game.intro && ['Space', 'Enter', 'Escape', 'NumpadEnter'].includes(e.code)) introEnd();
  }
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) togglePause();
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (app !== 'game') return;
  if (Game.mode === 'local') { for (const s of [0, 1]) if (KEYMAP[s].swing.includes(e.code)) chargeRelease(s); }
  else if (e.code === binds(0).swing && Charge[0] && !Charge[0].mouse && !Charge[0].pad) chargeRelease(0);
});
addEventListener('blur', () => { Charge[0] = Charge[1] = null; });   // (a key let go while the window was in the background)
addEventListener('mousemove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; });
renderer.domElement.addEventListener('mousedown', e => {
  if (Game.intro) { introEnd(); return; }
  if (e.button === 2) mouseRight = true;
  if ((e.button === 0 || e.button === 2) && app === 'game' && Game.mode !== 'local') { chargeStart(0, e.button === 2); if (Charge[0]) Charge[0].mouse = e.button + 1; }   // right-click = power swing
});
addEventListener('mouseup', e => {
  if (e.button === 2) mouseRight = false;
  if (Charge[0] && Charge[0].mouse === e.button + 1) chargeRelease(0);
});
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

const cams = [camera, new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300)];
const raycaster = new THREE.Raycaster(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPt = new THREE.Vector3();
// v2.4.1: the aim (and the aim ring) can't leave the court; while you're serving it stays in the diagonal service box
function aimFor(idx, aim) {
  const a = Sim.players[idx]; if (!a) return aim;
  const serving = (Match.state === 'serve' || Match.state === 'serving') && Match.serverIdx === idx;
  return clampAim(a, aim, serving);
}
function mouseAim(side) {
  raycaster.setFromCamera(mouse, cams[side]);
  const s = side === 0 ? -1 : 1;
  if (!raycaster.ray.intersectPlane(groundPlane, hitPt)) return {x:0, z:s * HL / 2};
  return {x:clamp(hitPt.x, -HW - 1, HW + 1), z:s * clamp(hitPt.z * s, 0.3, HL + 1)};
}
// Screen-relative directions -> world. Side 0 looks toward -z (right = +x), side 1 looks toward +z (right = -x).
function dirKeys(km) {
  const r = (keys[km.right] ? 1 : 0) - (keys[km.left] ? 1 : 0), f = (keys[km.up] ? 1 : 0) - (keys[km.down] ? 1 : 0);
  return {r, f};
}
function toWorld(side, r, f) { return side === 0 ? {mx:r, mz:-f} : {mx:-r, mz:f}; }
// Keyboard aiming (local 2P): left/right steer the shot, up = deep, down = short.
function keyAim(side, r, f) {
  const s = side === 0 ? -1 : 1, depth = 4.6 + 1.4 * f;
  let x = (side === 0 ? 1 : -1) * 2.1 * r;
  if (Match.state === 'serve' || Match.state === 'serving') {   // into the diagonal service court
    const h = -Math.sign(Match.serverX);
    x = h * clamp(x * h > 0 ? Math.abs(x) : 1.5, 0.6, HW - 0.5);
    return {x, z:s * clamp(depth, KITCHEN + 0.9, HL - 0.6)};
  }
  return {x, z:s * depth};
}
function readInputs() {
  if (Game.mode === 'watch') return;   // (v2.8 spectating)
  hackSync();   // (v2.17 DEV hacks, src/ui/devhacks.js)
  const pads = pollPads();
  if (Game.mode === 'local') {
    localSides().forEach((idx, k) => {
      let {r, f} = dirKeys(KEYMAP[k]); const pd = pads[k];
      if (pd && (pd.r || pd.f)) { r = pd.r; f = pd.f; }
      const side = Sim.players[idx].side, w = toWorld(side, r, f), inp = Sim.inputs[idx];
      inp.mx = w.mx; inp.mz = w.mz; inp.aim = aimFor(idx, keyAim(side, r, f)); inp.assist = S.autoMove !== 'off';
    });
    return;
  }
  const idx = localSides()[0], side = Sim.players[idx] ? Sim.players[idx].side : Game.localSide, b = binds(0), pd = pads[0];
  let r = (keys[b.right] || keys.ArrowRight ? 1 : 0) - (keys[b.left] || keys.ArrowLeft ? 1 : 0);
  let f = (keys[b.up] || keys.ArrowUp ? 1 : 0) - (keys[b.down] || keys.ArrowDown ? 1 : 0);
  if (pd && (pd.r || pd.f)) { r = pd.r; f = pd.f; }
  const w = toWorld(side, r, f), inp = Sim.inputs[idx];
  // (a gamepad can't point: while it's in use you aim by holding a direction, like the keyboard aim mode)
  inp.mx = w.mx; inp.mz = w.mz; inp.aim = aimFor(idx, S.aimMode === 'keys' || (pd && pd.active) ? keyAim(side, r, f) : mouseAim(side));
  inp.assist = S.autoMove !== 'off';
}

// ---------- sim events -> UI (worded for whoever is watching) ----------
function showMsg(text, sub, kind) { callout(text, sub, kind); }
const N = i => Game.names[i];
const verb = (i, a, b) => (Game.names[i] === 'You' ? a : b);
function handleEvents() {
  if (Game.mode === 'host') netHostEvents(Sim.events);
  if (typeof watchEvents === 'function' && Watch.viewers.size) watchEvents(Sim.events);   // (v2.8 to spectators)
  for (const e of Sim.events) {
    audioOnEvent(e); replayOnEvent(e); if (typeof modesOnEvent === 'function') modesOnEvent(e);   // (v2.18 replays, game modes, MVP stats)
    if (e.type === 'hit') { cosTrailFrom(e.idx ?? e.side); }   // (v2.10 the hitter's trail cosmetic)
    else if (e.type === 'rallyEnd' && !e.tutorial && Sim.players[e.winner]) {
      Sim.players.forEach((p, i) => { const fx = p.side === e.winner && Visual.rigs[i] && Visual.rigs[i].look.winFx; if (fx) cosWinFx(i, fx); });   // v2.10 point-win effects
    }
    if (Game.mode === 'tutorial') {   // practice: effects + the tutorial's own feedback, no match messages
      if (e.type === 'hit') { if (S.shake !== 'off') fxHit(e.info); hudHitResult(e.idx ?? e.side, e.info); }
      else if (e.type === 'ball' && e.e.type === 'bounce') fxBounce(e.e.x, e.e.z, e.e.impact);
      tutorialEvent(e);
      continue;
    }
    if (e.type === 'hit') {
      debugOnHit(e.side); if (S.shake !== 'off') fxHit(e.info); hudHitResult(e.idx ?? e.side, e.info);
      if (localSides().includes(e.idx) && Game.mode !== 'local' && Game.mode !== 'watch' && e.info) {   // (v2.2 counters behind the titles)
        if (!e.info.edge && e.info.sweet >= 0.85 && e.info.qT >= 0.9) S.prof.perf = (S.prof.perf || 0) + 1;   // v2.3: sweet-spot hits (no timing grades)
        if (e.info.dive) S.prof.dives = (S.prof.dives || 0) + 1;
        const my = Game.my; if (my) { my.hits++; if (!e.info.edge && Math.abs(e.info.dtc ?? 1) <= 0.05) my.perfect++; my.best = Math.max(my.best, e.info.power || 0); }
      }
      Sim.players.forEach((p, i) => { if (p.side !== e.side && Visual.rigs[i]) Visual.rigs[i].splitStep(); });
      const st = Game.stats, i = e.side, inf = e.info || {};
      st.hits[i]++; if (!inf.edge && Math.abs(inf.dtc || 1) <= 0.05) st.perfect[i]++; st.best[i] = Math.max(st.best[i], inf.power || 0);
    }
    else if (e.type === 'ball') { if (e.e.type === 'bounce') fxBounce(e.e.x, e.e.z, e.e.impact); }
    else if (e.type === 'netcord') showMsg('NET CORD', 'still in play', 'info');
    else if (e.type === 'battle') showMsg('KITCHEN BATTLE!', 'swing when the ring closes on the ball', 'info');
    else if (e.type === 'emote') {   // v2.2 a bubble over the player's head
      const p = Sim.players[e.idx], em = p && p.look && Array.isArray(p.look.emotes) ? p.look.emotes[e.n] : null;
      hudEmote(e.idx, EMOTES[em] || EMOTES[['clap', 'fire', 'oops', 'gg'][e.n]] || '👍');
    }
    else if (e.type === 'sig') {   // v2.2 a signature move
      const sg = SIGS[e.id] || SIGS.super, who = (Game.pnames && Game.pnames[e.idx]) || N(e.side);
      showMsg(sg.name.toUpperCase() + '!', who, 'serve'); FX.shake = Math.max(FX.shake || 0, 0.02);
      if (localSides().includes(e.idx) && Game.mode !== 'local' && Game.mode !== 'watch') S.prof.sigs = (S.prof.sigs || 0) + 1;
      if (typeof vfxSig === 'function') vfxSig(e.id);
    }
    else if (e.type === 'gameOver') { FX.slowmo = 1; gameOver(e.winner); }
    else if (e.type === 'serveSetup') {
      const sv = e.server, svi = e.serverIdx ?? sv, mine = Game.mode !== 'local' && Game.mode !== 'watch' && localSides().includes(svi);
      const partner = !mine && Game.mode !== 'local' && Game.mode !== 'watch' && Sim.players[localSides()[0]] && Sim.players[localSides()[0]].side === sv;
      const hint = Game.mode === 'local' ? (sv === 0 ? 'P1: aim with W A S D · Space to serve' : 'P2: aim with the arrows · Enter to serve')
        : mine ? 'Aim at the highlighted box · click to serve' : '';
      const t = Match.target, mp = Match.score[sv] >= t - 1 && Match.score[sv] - Match.score[1 - sv] >= 1;
      // v2.8: no serve close-up at all (owner: zooming in on the server got in the way of aiming the serve)
      FX.matchPoint = mp; FX.finale = null; FX.slowmo = 1;
      const who = (Game.pnames && Game.pnames[svi]) || N(sv);
      showMsg(mp ? (Match.games[sv] === Math.ceil((Match.bestOf || 1) / 2) - 1 ? 'MATCH POINT' : 'GAME POINT') : mine ? 'YOUR SERVE' : partner ? 'PARTNER SERVES' : who.toUpperCase() + ' TO SERVE',
        mp ? (mine ? 'Your serve' : who + ' serving') : (isDoubles() ? (Match.serverNum === 1 ? 'First server' : 'Second server') + (hint ? ' · ' + hint : '') : hint), 'serve');
    } else if (e.type === 'rallyEnd') {
      const w = e.winner;
      Game.stats.rallies++; Game.stats.longest = Math.max(Game.stats.longest, Match.shots);
      if (e.reason !== 'POINT') Game.stats.faults[1 - w]++; else Game.stats.winners[w]++;
      if (Game.my && Game.mode !== 'local' && Game.mode !== 'watch') { const me = Sim.players[localSides()[0]]; if (me) { if (w === me.side) Game.my.won++; else Game.my.lost++; Game.my.longest = Math.max(Game.my.longest, Match.shots); } }
      const res = e.secondServer ? 'Second server' : e.sideOut ? 'Side out · ' + N(w) + ' ' + verb(w, 'serve', 'serves') : 'Point to ' + N(w);
      const kind = Game.mode === 'local' ? 'info' : (w === Game.localSide ? 'good' : 'bad');
      showMsg(e.reason, (e.sub ? e.sub + ' · ' : '') + res, kind);
      // (v2.2 each winner's own celebration, from Customize -> Personality)
      Sim.players.forEach((p, i) => { if (Visual.rigs[i]) Visual.rigs[i].react(p.side === w ? ((CELEBS.find(c => c[0] === (p.look && p.look.celeb)) || CELEBS[0])[2]) : 'disappoint'); });
      if (e.gameWon >= 0 && !e.final) showMsg('GAME ' + (e.games[0] + e.games[1]) + ' · ' + N(e.gameWon).toUpperCase(), 'Games ' + e.games[0] + '–' + e.games[1] + ' · best of ' + Match.bestOf, kind);
      mapOnPoint(e.final);
      if (e.final) { FX.finale = {winner:w, t:0, a0:w === 1 ? Math.PI * 0.8 : -Math.PI * 0.2}; FX.slowmo = 0.45; showMsg('GAME!', N(w) + ' ' + verb(w, 'win', 'wins') + ' the match', kind); }
    }
  }
  Sim.events.length = 0;
}

const BATTLE_SLOW = 0.5;   // time scale while a kitchen-battle ball is coming at a local player
// ---------- cameras + drawing ----------
const _bp = new THREE.Vector3(), _spinAxis = new THREE.Vector3();

// v2.0: each view lists the local player slots (ks) / player indices (idxs) it shows; local doubles teammates share one
function views() {
  const L = localSides(), sideOf = i => Sim.players[i] ? Sim.players[i].side : Game.localSide;
  if (Game.mode === 'local' && L.length > 1 && sideOf(L[0]) !== sideOf(L[1]))
    return [{cam:cams[0], side:sideOf(L[0]), x:0, w:0.5, ks:[0], idxs:[L[0]]}, {cam:cams[1], side:sideOf(L[1]), x:0.5, w:0.5, ks:[1], idxs:[L[1]]}];
  const side = sideOf(L[0]);
  return [{cam:cams[side], side, x:0, w:1, ks:L.map((_, k) => k), idxs:L}];
}
// tr: render time (sim clock), ballPos: interpolated ball
function drawFrame(tr, ballPos, dt) {
  ballRoot.position.copy(ballPos);
  const w = Sim.ball.w, wl = vlen(w);
  if (wl > 0.01) { _spinAxis.set(w.x / wl, w.y / wl, w.z / wl); ballMesh.rotateOnWorldAxis(_spinAxis, wl * dt); }
  shadow.position.set(ballPos.x, 0.012, ballPos.z); shadow.scale.setScalar(1 + ballPos.y * 0.3);
  for (let i = 0; i < Sim.players.length; i++) poseAthlete(i, Sim.players[i], tr, ballPos, dt);
  fxUpdate(dt, ballPos, vlen(Sim.ball.v));
  mapUpdate(dt); weatherUpdate(dt);
  audioFrame(dt);

  for (let k = 0; k < 2; k++) {   // aim rings for players controlled on this machine
    const idx = localSides()[k];
    const show = idx != null && Game.mode !== 'watch' && !!Sim.inputs[idx] && (Match.state === 'rally' || (Match.state === 'serve' && Match.serverIdx === idx));
    markers[k].visible = show;
    if (show) { const aim = Sim.inputs[idx].aim; markers[k].position.set(aim.x, 0.02, aim.z); }
  }
  // v2.2 landing marker: the first bounce of the ball in flight (re-predicted every few frames; gone once it bounced)
  const B = Sim.ball, flying = S.landMark !== 'off' && (Match.state === 'rally' || Match.state === 'serving') && B.active && !B.rolling &&
    Match.bounces === 0 && Match.lastHitter >= 0 && vlen(B.v) > 1.5 && !(B.freeze && Sim.t < B.freeze.until && Sim.t >= B.freeze.at);
  if (flying && (HUD.frame % 3 === 0 || !landMark.visible)) {
    const pr = predictPath(B, 3, 1 / 120, 1), bc = pr.bounces[0];
    if (bc && !pr.net) { landMark.position.set(bc.x, 0.018, bc.z); landMark.userData.t = Sim.t + bc.t; landMark.visible = true; }
    else landMark.visible = false;
  } else if (!flying) landMark.visible = false;
  if (landMark.visible) {   // shrinks toward the moment it lands, with a gentle pulse
    const left = Math.max(0, landMark.userData.t - Sim.t), sc = 0.7 + Math.min(1, left / 1.2) * 0.9;
    landMark.scale.setScalar(sc * (1 + 0.06 * Math.sin(performance.now() / 90)));
    landMark.userData.ring.material.opacity = 0.55 + 0.4 * (1 - Math.min(1, left / 1.2));
  }
  serveBox.visible = Match.state === 'serve';
  if (serveBox.visible) serveBox.scale.set(COURT_S, 1, COURT_S);
  if (serveBox.visible) serveBox.position.set(-Math.sign(Match.serverX) * HW / 2, 0.015, (Match.server === 0 ? -1 : 1) * (HL + KITCHEN) / 2);

  const sv = Match.server, call = Match.score[sv] + '-' + Match.score[1 - sv];
  const courtSide = Match.score[sv] % 2 === 0 ? 'right' : 'left';
  const net = Game.mode === 'host' || Game.mode === 'guest' ? ` &nbsp;|&nbsp; ping ${Math.round(Net.rtt * 1000)} ms${Net.via === 'relay' ? ' (server)' : ''}` : '';
  if (0) $('hud').innerHTML = `<b>${N(0)} ${Match.score[0]}</b> &nbsp;–&nbsp; <b>${Match.score[1]} ${N(1)}</b> &nbsp;|&nbsp; Serving: ${N(sv)} (${courtSide}) &nbsp;|&nbsp; Call: ${call} &nbsp;|&nbsp; To ${Match.target}, win by 2${net}`;
  hudUpdate(dt);

  updateDebug(tr, dt, ballPos, fpsAvg);
  const W = innerWidth, H = innerHeight, vs = views();
  renderer.setScissorTest(vs.length > 1);
  for (const v of vs) {
    v.cam.aspect = (W * v.w) / H; v.cam.updateProjectionMatrix();
    directCamera(v.cam, v, dt, vs.length > 1);
    renderer.setViewport(W * v.x, 0, W * v.w, H); renderer.setScissor(W * v.x, 0, W * v.w, H);
    if (vs.length > 1) renderer.render(scene, v.cam); else Post.draw(v.cam);
  }
  renderer.setScissorTest(false);
}
// Offline + host: interpolate between the last two fixed ticks.
function render(alpha, dt) {
  const tr = Sim.t - TICK + alpha * TICK;
  const b0 = Sim.prevBall || Sim.ball, b1 = Sim.ball;
  _bp.set(lerp(b0.p.x, b1.p.x, alpha), lerp(b0.p.y, b1.p.y, alpha), lerp(b0.p.z, b1.p.z, alpha));
  Clock.tickStart = Sim.t - TICK; Clock.span = 0;
  drawFrame(tr, _bp, dt);
  Clock.tickStart = Sim.t;
}

// ---------- online guest: render host snapshots, predict own movement ----------
function guestSwing(mods) {
  // stamp the press with the host time the guest was looking at (the host back-dates the swing to it)
  netSend('ctrl', {k:'sw', t:netHostNow() - netInterp(), aim:Sim.inputs[Net.myIdx ?? 1].aim, mods:mods || NO_MODS});
}
function guestFrame(dt) {
  const snaps = Net.snaps; if (snaps.length < 2) { if (Game.mode === 'watch') { _bp.set(Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z); drawFrame(Sim.t, _bp, dt); } return; }   // (v2.18.1 a spectator can walk about while the first snapshots arrive)
  const rt = netHostNow() - netInterp();
  let i = snaps.length - 2; while (i > 0 && snaps[i].t > rt) i--;
  const s0 = snaps[i], s1 = snaps[i + 1], latest = snaps[snaps.length - 1];
  const k = clamp((rt - s0.t) / Math.max(1e-3, s1.t - s0.t), 0, 1.5);
  // match state + swings from the newest snapshot
  const m = latest.m;
  Object.assign(Match, {state:m[0], server:m[3], serverIdx:m[9] ?? m[3], serverNum:m[10] ?? 1, serverX:m[4], shots:m[5], bounces:m[6], target:m[7]}); Match.score = [m[1], m[2]];
  if (m[11] != null) { Match.courtR = [m[11], m[12]]; Match.games = [m[13], m[14]]; Match.bestOf = m[15]; }
  if (m[8] != null) Match.lastHitter = m[8];
  if (latest.bt) {   // kitchen battle (ring + grade pop-ups on the guest's screen)
    const q = latest.bt; Object.assign(Battle, {active:!!q[0], level:q[1], by:q[2]});
    Battle.last = q[3] >= 0 ? {side:q[3], grade:q[4], level:q[1], t:q[5]} : null;
  }
  const b = (j) => lerp(s0.b[j], s1.b[j], k);
  // v1.8.7: the ball follows its curve between snapshots (cubic Hermite with the snapshot velocities): at 12 Hz on the
  // Supabase route straight lines between them cut the corners of its arc
  const sd = Math.max(1e-3, s1.t - s0.t), kk = Math.min(k, 1), k2 = kk * kk, k3 = k2 * kk;
  const hp = (j) => k > 1 ? b(j) : (2 * k3 - 3 * k2 + 1) * s0.b[j] + (k3 - 2 * k2 + kk) * sd * s0.b[j + 3] + (-2 * k3 + 3 * k2) * s1.b[j] + (k3 - k2) * sd * s1.b[j + 3];
  Sim.ball.p = V3(hp(0), Math.max(BALL_R, hp(1)), hp(2)); Sim.ball.v = V3(b(3), b(4), b(5)); Sim.ball.w = V3(s1.b[6], s1.b[7], s1.b[8]);
  Sim.ball.laser = s1.lz ? {s:s1.lz[0], g1:s1.lz[1], g2:s1.lz[2]} : null;
  // everybody else (the host and, in a lobby, the other players and CPUs): interpolated
  const watching = Game.mode === 'watch', mi = watching ? -1 : Net.myIdx ?? 1;   // (v2.8 a spectator: everybody interpolated)
  for (let j = 0; j < Sim.players.length; j++) {
    if (j === mi || !s1.P[j] || !s0.P[j]) continue;
    const o = Sim.players[j];
    o.prev = {x:s0.P[j].x, z:s0.P[j].z, y:s0.P[j].h || 0}; o.pos = {x:s1.P[j].x, z:s1.P[j].z}; o.vel = {x:s1.P[j].vx, z:s1.P[j].vz}; o.alt = s1.P[j].h || 0;
    o.swing = swingFromNet(latest.P[j].s);
    o.dive = diveFromNet(latest.P[j].d) || (o.dive && rt < o.dive.tDone ? o.dive : null);
  }
  for (let j = 0; j < Sim.players.length; j++) if (latest.P[j]) { Sim.players[j].sig = latest.P[j].g || 0; Sim.players[j].sigArmed = !!latest.P[j].a; }
  if (watching) {
    Sim.t = rt; Clock.tickStart = s0.t; Clock.span = Math.max(1e-3, s1.t - s0.t);
    _bp.set(Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z); drawFrame(rt, _bp, dt); return;
  }
  // own athlete: local prediction at 120 Hz, adopt host position when it repositions us for a serve
  const me = Sim.players[mi], myIn = Sim.inputs[mi];
  me.swing = swingFromNet(latest.P[mi].s); me.frozen = !!latest.P[mi].f;
  if (latest.g !== Net.gen) { Net.gen = latest.g; me.pos = {x:latest.P[mi].x, z:latest.P[mi].z}; me.vel = {x:0, z:0}; me.dive = null; }
  // v1.8.9: the host decided this player dives: play the same dive (on the host's clock, like the swing), easing out
  // the small gap between where we stood here and where the host had us
  const dv = diveFromNet(latest.P[mi].d);
  if (dv && (!me.dive || me.dive.ts !== dv.ts)) { const p0 = diveAt(dv, rt); me.dive = dv; me.diveOff = {x:me.pos.x - p0.x, z:me.pos.z - p0.z, t:rt}; }
  Sim.t = rt; guestAcc += dt;
  while (guestAcc >= TICK) {
    guestAcc -= TICK; tickCount++;
    if (me.dive) {
      const p = diveAt(me.dive, rt), off = me.diveOff, k = 1 - smooth01((rt - off.t) / 0.25);
      me.vel = {x:(p.x + off.x * k - me.pos.x) / TICK, z:(p.z + off.z * k - me.pos.z) / TICK};
      me.pos = {x:p.x + off.x * k, z:p.z + off.z * k};
      if (rt >= me.dive.tDone) { me.dive = null; me.vel = {x:0, z:0}; }
    } else driveHuman(me, myIn, TICK);
    if (tickCount % netEvery() === 0) netSend('state', {k:'in', mx:myIn.mx, mz:myIn.mz, aim:myIn.aim,
      x:me.pos.x, z:me.pos.z, vx:me.vel.x, vz:me.vel.z, g:Net.gen, lag:Math.round((netInterp() + Net.rtt / 2 + 0.04) * 1000) / 1000,
      h:me.alt > 0.005 ? r3(me.alt) : 0, hk:hackNet(Sim.hack[mi])});   // (v2.17 DEV hacks)
  }
  me.prev = {x:me.pos.x, z:me.pos.z, y:me.alt};
  Clock.tickStart = s0.t; Clock.span = Math.max(1e-3, s1.t - s0.t);
  _bp.set(Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z);
  drawFrame(rt, _bp, dt);
}

// ---------- flow ----------
const CONTROLS = {
  single:'Move: WASD / Arrow keys (get close and you\'re pulled onto the ball)<br>Aim: mouse (ring on the court)<br>Swing: hold Click or Space to charge, let go as the ball arrives<br>Serve: hold, let go in the green<br>Power drive: Right-click, or hold Shift<br>Curve: hold Q (left) or E (right) as you swing',
  local:'<b>P1 (left)</b>: W A S D move · Space swing · L-Shift power · Q / E curve<br><b>P2 (right)</b>: Arrows move · Enter swing · R-Shift power · , / . curve<br>Hold a direction when you hit to aim:<br>left/right = angle · up = deep · down = short',
  host:'Move: WASD / Arrow keys<br>Aim: mouse · Swing: hold Click / Space, let go as the ball arrives<br>Serve: hold, let go in the green<br>Power: Right-click / Shift · Curve: Q / E',
  guest:'Move: WASD / Arrow keys<br>Aim: mouse · Swing: hold Click / Space, let go as the ball arrives<br>Serve: hold, let go in the green<br>Power: Right-click / Shift · Curve: Q / E'
};
// opts (v2.0): format 'singles' | 'doubles', diff, map (venue id or 'random'), bestOf 1 | 3, kind 'casual' | 'ranked' |
// 'career', career {t, i}, oppNames / oppLooks / partnerName / partnerLook / teamName (career). Online guests get cfg.
const AI_NAMES = ['Alex', 'Sam', 'Jordan', 'Riley', 'Casey', 'Morgan', 'Taylor', 'Jamie', 'Quinn', 'Avery', 'Rowan', 'Skyler'];
async function startMatch(mode, opts) {
  mode = mode || 'single'; opts = opts || {};
  if ($('searching').classList.contains('on')) qmClose();   // a quick match found its opponent (or fell back to the AI)
  save();
  Game.mode = mode; Game.lastOpts = opts;
  Game.localSide = mode === 'guest' ? 1 : 0;
  tutorialStop();
  const format = opts.cfg ? (opts.cfg.format || 'singles') : (opts.format || 'singles');
  const LB = opts.lobby || null;   // v2.2: a lobby match (up to 4 players, seats = player indices)
  const W = mode === 'watch' ? opts.watch : null;   // v2.8 spectating: {cfg, looks, names, pnames, idx, who} from the watched player
  const doubles = format === 'doubles' && (mode === 'single' || mode === 'local' || mode === 'watch' || !!LB);
  Game.kind = W ? 'watch' : opts.kind || (LB ? 'casual' : mode === 'host' || mode === 'guest' ? (Net.ranked ? 'ranked' : 'casual') : mode === 'single' ? 'casual' : mode);
  Game.lobby = !!LB; Game.lobbyElos = LB && LB.elos ? LB.elos : null;
  Game.local = W ? [W.idx | 0] : LB ? [LB.myIdx] : mode === 'guest' ? [1] : mode === 'local' ? (doubles ? [0, 2] : [0, 1]) : [0];
  Game.localSide = W ? (W.idx | 0) % 2 : LB ? LB.myIdx % 2 : Game.localSide;
  const peer = Net.peerName || 'Friend';   // v1.6: online opponents show their account name
  const pool = AI_NAMES.slice().sort(() => Math.random() - 0.5), on = opts.oppNames || [pool[0], pool[1]];
  const partner = opts.partnerName || pool[2];
  if (W) { Game.names = W.names.slice(); Game.pnames = (W.pnames || W.names).slice(); }
  else if (LB) {
    Game.pnames = LB.pnames.map((n, i) => i === LB.myIdx ? 'You' : n);
    Game.names = doubles ? [Game.pnames[0] + ' + ' + Game.pnames[2], Game.pnames[1] + ' + ' + Game.pnames[3]] : [Game.pnames[0], Game.pnames[1]];
  } else if (doubles) {
    Game.pnames = mode === 'local' ? ['P1', on[0], 'P2', on[1]] : ['You', on[0], partner, on[1]];
    Game.names = mode === 'local' ? ['P1 + P2', opts.teamName || on[0] + ' + ' + on[1]] : ['You + ' + partner, opts.teamName || on[0] + ' + ' + on[1]];
  } else {
    Game.names = {single:['You', on[0] && opts.oppNames ? on[0] : 'AI'], local:['P1', 'P2'], host:['You', peer], guest:[peer, 'You'], tutorial:['You', 'Machine']}[mode];
    Game.pnames = Game.names.slice();
  }
  app = 'loading'; showLoading(true, 'Loading court…');
  try { renderer.clear(); } catch (e) {}   // v2.4.1: never leave the last match's final frame on the canvas
  // v1.7.1: a random map is never the same one twice in a row (the online guest gets the host's pick in cfg);
  // v2.0: the quick match / career can pick the venue
  let mapId = (opts.cfg && opts.cfg.map) || opts.map || 'random';
  if (!(mapId in MAPS)) { const ids = Object.keys(MAPS).filter(id => id !== Game.lastMap); mapId = ids[Math.floor(Math.random() * ids.length)] || 'stadium'; }
  Game.lastMap = mapId;
  try { await AssetLib.loadMap(mapId in MAPS ? mapId : 'stadium', setLoading); await loadCourtModel(); await loadMapAssets(mapId); }
  catch (err) { setLoading(1, 'Asset error: ' + err.message); console.error(err); return; }
  const cfg = opts.cfg || Object.assign({diff:[opts.diff, S.diff, 'medium'].find(d => d in DIFF), target:11,   // v1.7.2: games to 11
    bestOf:mode === 'single' || mode === 'local' ? +(opts.bestOf || 1) : 1, format:doubles ? 'doubles' : 'singles', practice:!!opts.practice,
    court:S.court, map:mapId, tutorial:mode === 'tutorial'}, opts.modeCfg || {});   // (v2.18 game modes: modes.js)
  // v2.18 weather (never in ranked, the tutorial or practice): rolled once here (opts.weather = this match has weather;
  // v2.23.2: always random, no player choice), travels to online guests in cfg
  if (!opts.cfg) cfg.weather = Game.kind === 'ranked' || mode === 'tutorial' || opts.practice || !opts.weather ? null : weatherPick(mapId);
  Game.modeId = opts.modeId || null; replayReset();
  setBodyStyle();   // before the athletes are built: body proportions, reach and paddle size
  buildWorld(cfg.court, cfg.map);
  if (cfg.mini) { const ct = world.getObjectByName('CourtModel'); if (ct) ct.scale.set(MINI.scale, 1, MINI.scale); }   // v2.18 Mini Pickleball
  audioAmbience(cfg.map);
  weatherApply(cfg.weather);
  // players: 0 = you (P1), 1 = opponent; doubles adds 2 = your partner (P2 locally), 3 = the second opponent
  const oppLooks = opts.oppLooks || (doubles ? on.map(n => aiLookFor(n, AI_LOOK.shirt, AI_LOOK.shorts)) : [AI_LOOK]);
  const looks = W ? W.looks.map(l => Object.assign({}, LOOK_DEF, l)) : LB ? LB.looks.map((l, i) => i === LB.myIdx ? S : l) : doubles ? [S, oppLooks[0], mode === 'local' ? S.p2 : (opts.partnerLook || aiLookFor(partner, S.shirt, S.shorts)), oppLooks[1] || oppLooks[0]]
    : mode === 'single' || mode === 'tutorial' ? [S, oppLooks[0]] : mode === 'local' ? [S, S.p2] : mode === 'host' ? [S, Net.peerLook || P2_LOOK] : [opts.hostLook || P2_LOOK, S];
  rebuildPlayers(looks);
  if (cmActive()) looks.forEach((l, i) => { if (l === S) cmApply(Visual.rigs[i], true); });   // v2.2 imported model: only you, only here
  setBallColor(S.ballColor);   // v2.2.1: cosmetic, so everyone sees their OWN ball colour (the guest used to get the host's)
  const ctrl = W ? looks.map(() => 'remote') : LB ? LB.ctrl : doubles ? (mode === 'local' ? ['human', 'ai', 'human', 'ai'] : ['human', 'ai', 'ai', 'ai'])
    : {single:['human', 'ai'], local:['human', 'human'], host:['human', 'remote'], guest:['remote', 'human'], tutorial:['human', 'machine']}[mode];
  simInit(cfg, looks, ctrl);
  specReset(); if (mode === 'watch') specWalkStart();   // (v2.18.1 spectators on foot)
  if (typeof modesOnStart === 'function') modesOnStart();   // (v2.18 King of the Court names, per-player stats for the MVP vote)
  if (mode === 'guest' || mode === 'watch') { Net.gen = Sim.gen; Net.snaps = []; }
  acc = 0; guestAcc = 0; tickCount = 0; Debug.trail.length = 0;
  Game.startedAt = performance.now(); Game.recorded = mode === 'watch'; Game.hacked = false;   // (spectating records nothing)
  Game.stats = {rallies:0, longest:0, hits:[0, 0], perfect:[0, 0], best:[0, 0], faults:[0, 0], winners:[0, 0]};
  Game.my = {hits:0, perfect:0, best:0, won:0, lost:0, longest:0};   // v2.23.5 your own numbers for the lifetime Career stats
  Object.assign(FX, {finale:null, slowmo:1, shake:0, trail:[]}); for (const c of cams) c.userData.base = null;
  // v2.4.1: draw the new court once BEHIND the loading screen before showing it. The first frame of a new map compiles
  // its shaders (a second or more on a slow machine) and the canvas kept showing the last match's frozen final frame
  // while that happened - the "scene from the last game" before the new one.
  setLoading(1, 'Getting the court ready');
  try { if (renderer.compileAsync) await renderer.compileAsync(scene, cams[0]); } catch (e) {}
  try { render(0, 0); } catch (e) { console.warn(e); }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  showLoading(false);
  hideScreens(); ['results', 'online', 'pause', 'callout'].forEach(id => $(id).classList.remove('on')); HUD.coT = 0;
  Game.paused = false; applyGraphics(); hudShow(true);
  if (mode === 'tutorial') { Sim.events.length = 0; tutorialStart(); }
  else if (W) hudHint('<b>Spectating ' + esc0(W.who || 'a friend') + '</b><br>' + esc0(Game.names[0]) + ' vs ' + esc0(Game.names[1]) + '<br>You\'re courtside: WASD walk · Shift hurry · click to look round · V: broadcast camera<br>Esc: menu (Quit stops watching)', 10);
  else hudHint('<b>Controls</b><br>' + (doubles && mode === 'local' ? CONTROLS.local.replace(' (left)', '').replace(' (right)', '') : CONTROLS[mode]) +
    (doubles ? '<br>Doubles: each of you takes the balls on your half · ' + (mode === 'local' ? 'you two vs the computer team' : 'your partner takes theirs') : '') + '<br>Esc / P: pause · H: debug view', 10);
  app = 'game';
  // v2.4.1 online: the match doesn't run (no serve, no free point) until every remote player has loaded AND finished
  // (or skipped) their walkout intro - they send 'ready'. A safety timeout starts it anyway.
  Game.wait = mode === 'host' ? new Set(ctrl.map((c, i) => c === 'remote' ? i : -1).filter(i => i >= 0)) : null;
  Game.waitUntil = performance.now() + PEER_WAIT_MS; Game.waitMsgT = 0; Game.readySent = false;
  if (mode === 'host' && !LB) netSend('ctrl', {k:'start', cfg, look:S, ball:S.ballColor});
  handleEvents();
  introStart();
  if (!Game.intro) guestReady();
  if (typeof watchHostStart === 'function') { watchHostStart(); friendsTrack(); }   // v2.8: friends can watch, presence says we're playing
}
const PEER_WAIT_MS = 45000;
function guestReady() {   // this machine is in the match (loaded + intro done): tell the host
  if (Game.mode !== 'guest' || Game.readySent || app !== 'game') return;
  Game.readySent = true; netSend('ctrl', {k:'ready', g:Sim.gen});
}
function peersWaiting() {   // host: true while a remote player is still loading (and the timeout hasn't run out)
  const W = Game.wait;
  if (!W || !W.size) return false;
  if (performance.now() > Game.waitUntil) { W.clear(); return false; }
  if (!Game.intro && (Game.waitMsgT -= 1) <= 0) {
    Game.waitMsgT = 90;
    const who = [...W].map(i => (Game.pnames && Game.pnames[i]) || 'your opponent').join(' and ');
    showMsg('WAITING', 'for ' + who + ' to load…', 'info');
  }
  return true;
}
// ---------- v2.2 walkout intros: each player in turn, close up, doing their celebration, with their card
function introStart() {
  Game.intro = null;
  if (Game.mode === 'tutorial' || Game.mode === 'watch' || Sim.cfg.practice) return;
  Game.intro = {list:Sim.players.length > 2 ? [0, 2, 1, 3] : [0, 1], i:0, t:0, per:1.9};
  introShow();
}
function introShow() {
  const I = Game.intro, idx = I.list[I.i], a = Sim.players[idx], look = a.look || {}, mine = localSides().includes(idx);
  const ai = Sim.ctrl[idx] === 'ai', lvl = (OPTS.diff.find(d => d[0] === Sim.cfg.diff) || [0, ''])[1];
  const name = (look.nick || '').trim() || (mine ? profName() : (Game.pnames && Game.pnames[idx]) || 'Player');
  const myTeam = Sim.players[localSides()[0]] && Sim.players[localSides()[0]].side === a.side;
  $('introKick').textContent = mine ? 'You' : ai ? 'CPU · ' + lvl : myTeam ? 'Your partner' : 'Opponent';
  $('introName').textContent = name;
  const tid = mine && !titleOpen(look.title) ? 'rookie' : look.title || 'rookie';
  $('introTitle').textContent = titleName(tid); $('introTitle').classList.toggle('dev', tid === 'dev');
  let meta = '';
  if (mine) { const L = levelOf(S.prof.xp), md = matchRankMode(), rec = myRanked(md); meta = 'Level ' + L.level + ' · ' + rankLabel(rec, md) + ' · ' + rec.elo + ' ELO' + (md === '2v2' ? ' (2v2)' : ''); }
  else if (!ai && Game.mode !== 'local') {
    const pp = Game.lobby && Lobby.people ? Object.values(Lobby.people).find(p => p.name === (Game.pnames || [])[idx]) || {} : null, e = pp ? (isDoubles() && pp.elo2 != null ? pp.elo2 : pp.elo) : Net.peerElo;
    if (e != null) meta = getRank(e).name + ' · ' + e + ' ELO';
  }
  $('introMeta').textContent = meta;
  $('introPhrase').textContent = look.phrase ? '"' + look.phrase + '"' : '';
  FX.intro = {idx, t0:performance.now()};
  const c = CELEBS.find(x => x[0] === look.celeb) || CELEBS[0];
  if (Visual.rigs[idx]) Visual.rigs[idx].react(c[2]);
  const el = $('intro'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  $('hint').style.visibility = 'hidden';   // the controls box sits where the intro card is
}
function introUpdate(dt) {
  const I = Game.intro; if (!I) return;
  I.t += dt;
  if (I.t >= I.per) { I.i++; I.t = 0; if (I.i >= I.list.length) return introEnd(); introShow(); }
}
function introEnd() { Game.intro = null; FX.intro = null; $('intro').classList.remove('on'); $('hint').style.visibility = ''; if (HUD.hintT < 6) HUD.hintT = 6; guestReady(); }
function quitToMenu() {
  const watching = Game.mode === 'watch';
  if (typeof watchHostStop === 'function') { watchHostStop(); spectateStop(); }   // (v2.8)
  if (typeof Lobby !== 'undefined' && Lobby.on) { lobbyLeave(true); }
  if (Net.role) netClose();
  tutorialStop(); audioAmbience(null); if (Game.intro) introEnd();
  if (Replay.on) replayStop(); specReset(true); weatherClear(); setCourtScale(1); if (typeof targetStop === 'function') targetStop(); if (typeof modesQuit === 'function') modesQuit();   // (v2.18)
  setBodyStyle();
  app = 'menu'; Match.state = 'menu'; Game.paused = false;
  ['results', 'online', 'pause'].forEach(id => $(id).classList.remove('on'));
  hudShow(false);
  if (Debug.on) toggleDebug();
  showScreen(watching ? 'sFriends' : 'sHome');
  if (typeof friendsTrack === 'function') friendsTrack();
}
function gameOver(w) {
  const who = Game.names[w], mySide = Sim.players[localSides()[0]] ? Sim.players[localSides()[0]].side : 0, won = w === mySide;
  const watching = Game.mode === 'watch';   // (v2.8 a spectator: just the result)
  $('rematchBtn').style.display = watching ? 'none' : '';
  $('resTitle').textContent = Game.mode === 'local' || watching ? who + ' win' + (isDoubles() ? '!' : 's!') : won ? 'You win!' : who + (isDoubles() ? ' win' : ' wins');
  $('resScore').textContent = Game.names[0] + ' ' + Match.score[0] + ' – ' + Match.score[1] + ' ' + Game.names[1] + (Match.bestOf > 1 ? '  (games ' + Match.games[0] + '–' + Match.games[1] + ')' : '');
  const st = Game.stats, N0 = esc0(Game.names[0]), N1 = esc0(Game.names[1]);   // (remote names: escaped, they go into innerHTML)
  const rows = [['Hits', st.hits[0], st.hits[1]], ['Perfect timing', st.perfect[0], st.perfect[1]],
    ['Best shot power', Math.round(st.best[0] * 100) + '%', Math.round(st.best[1] * 100) + '%'],
    ['Rallies won by forcing an error', st.winners[0], st.winners[1]], ['Faults / errors', st.faults[0], st.faults[1]]];
  $('resStats').innerHTML = `<span class="h"></span><span class="h">${N0}</span><span class="h">${N1}</span>` +
    rows.map(r => `<span>${r[0]}</span><b>${r[1]}</b><b>${r[2]}</b>`).join('') +
    `<span>Rallies · longest</span><b>${st.rallies}</b><b>${st.longest} shots</b>`;
  $('resSub').textContent = watching ? 'Spectating · stay here to watch their next match' : (Game.kind === 'career' ? 'Career · ' + (TOURS[Game.lastOpts.career.t] || {}).name + ' · ' + ((TOURS[Game.lastOpts.career.t] || {matches:[]}).matches[Game.lastOpts.career.i] || {}).round
    : Game.kind === 'ranked' ? (Game.mode === 'single' ? 'Ranked vs CPU' : isDoubles() ? 'Ranked 2v2' : 'Ranked match') : 'Match over') + (won || Game.mode === 'local' ? ' · great game!' : '');
  // v2.0: XP / level / rating, and the career bracket
  let prog = '', next = null;
  if (!Game.recorded && Game.mode !== 'local' && Game.mode !== 'tutorial') {
    if (won && isDoubles()) S.prof.dblWins = (S.prof.dblWins || 0) + 1;
    if (won && Game.mode === 'single' && Sim.cfg.diff === 'legend') S.prof.legendWins = (S.prof.legendWins || 0) + 1;
    const r = profileMatchEnd(won, Match.score[mySide], Game.kind);
    profileStatsAdd(won, Game.my, Game.stats.winners[mySide], Game.stats.faults[mySide], Sim.t);   // v2.23.5 lifetime Career stats
    prog += `<div><b>+${r.xp} XP</b>${r.levelUp ? ` · <span class="good">Level up! Level ${r.level}</span>` : ''}</div>`;
    if (Game.kind === 'ranked') {   // v2.5 ELO: the CPU's ELO for its level, an online opponent's from their hello
      let oppElo = Game.mode === 'single' ? CPU_ELO[Sim.cfg.diff] || 850 : (Net.peerElo != null ? Net.peerElo : ELO_START), teamElo;
      const E = Game.lobbyElos;
      if (Game.lobby && E) {   // v2.6 ranked lobby: the two teams' average ELO (1v1: just the two players)
        const me = Sim.players[localSides()[0]], avg = side => { const v = Sim.players.filter(p => p.side === side).map(p => E[p.idx] != null ? E[p.idx] : ELO_START); return v.reduce((a, b) => a + b, 0) / v.length; };
        oppElo = avg(1 - me.side); if (isDoubles()) teamElo = avg(me.side);
      }
      prog += rankedMatchEnd(won, oppElo, teamElo);
    }
    if (Game.kind === 'career') { const c = careerMatchEnd(won); if (c) { prog += `<div>${c.msg}</div>`; next = c.next; } }
  }
  if (prog) $('resProg').innerHTML = prog;
  $('resProg').classList.toggle('hidden', !prog);
  Game.careerNext = next;
  $('rematchBtn').textContent = Game.kind === 'career' ? (won && next ? 'Next match →' : won ? 'Play again' : 'Try again') : Game.lobby ? (Lobby.auto ? 'Queue again' : Lobby.host ? 'Back to lobby' : 'Waiting for the host…') : 'Rematch';
  $('rematchBtn').disabled = Game.lobby && !Lobby.host && !Lobby.auto;
  $('results').classList.toggle('lost', !(won || Game.mode === 'local' || watching));   // v2.13 (win / loss banner colours)
  $('results').classList.add('on');
  if (typeof modesGameOver === 'function') modesGameOver(w, won);   // (v2.18 modes: next round / best scores; the MVP vote after doubles)
  if (!Game.recorded && !Game.hacked && !Game.modeId && typeof cloudRecordMatch === 'function') { Game.recorded = true; cloudRecordMatch(w); }   // (v2.18 not the extra modes)   // v1.6: stats + leaderboard (once per match; v2.17: not a hacked one)
  Game.recorded = true;
  Match.state = 'over';
}
function togglePause() {
  if (app !== 'game') return;
  const on = !$('pause').classList.contains('on');
  $('pause').classList.toggle('on', on);
  $('pauseReplay').style.display = on && (Game.mode === 'single' || Game.mode === 'local') && (Replay.last || Replay.cur.length > 10) ? '' : 'none';   // (v2.18 offline only: a replay pauses the match)
  Game.paused = on && (Game.mode === 'single' || Game.mode === 'local' || Game.mode === 'tutorial');
  $('pauseSub').textContent = Game.paused ? '' : 'Online matches keep running while this menu is open.';
}
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => { $('pause').classList.remove('on'); if (Game.mode !== 'guest' && Game.mode !== 'watch') startMatch(Game.mode, Game.lastOpts); });
$('pauseSettings').addEventListener('click', () => { $('pause').classList.remove('on'); UI.fromPause = true; showScreen('sSettings'); });
$('quitBtn').addEventListener('click', quitToMenu);
$('rematchBtn').addEventListener('click', () => {
  if (typeof modesRematch === 'function' && modesRematch()) return;   // (v2.18 Survival's next round, tournaments)
  if (Game.lobby && Lobby.auto) { quitToMenu(); quickMatch('ranked2'); }   // (v2.8 the 2v2 queue: queue again)
  else if (Game.lobby) { if (Lobby.host) lobbyBackToRoom(); }
  else if (Game.mode === 'guest') netSend('ctrl', {k:'rematch'});
  else if (Game.kind === 'career' && Game.careerNext) careerPlay(...Game.careerNext);
  else if (Game.kind === 'ranked' && Game.mode === 'single') startRankedCpu(matchRankMode());
  else startMatch(Game.mode, Game.lastOpts);
});
$('resMenuBtn').addEventListener('click', quitToMenu);
{
}
// v1.7 quick match: search the online lobby for MM_WAIT seconds, then fall back to the AI
const QM = {timer:null, end:0, done:false};
function qmClose() { clearInterval(QM.timer); QM.timer = null; $('searching').classList.remove('on'); if (typeof Friends !== 'undefined' && Friends.queue) { Friends.queue = null; friendsTrack(); } }
function qmToAI(why) {
  if (QM.done) return; QM.done = true;
  mmStop(); netClose(); Net.ranked = false; $('srchTitle').textContent = QM.ranked === 'ranked2' ? 'Ranked 2v2 vs CPU' : QM.ranked ? 'Ranked vs CPU' : 'Playing the AI'; $('srchStatus').textContent = (why || '') + (QM.ranked ? ' · still ranked, against a CPU at your level' : '');
  setTimeout(() => { qmClose(); if (QM.ranked) startRankedCpu(QM.ranked === 'ranked2' ? '2v2' : '1v1'); else startMatch('single', {diff:S.diff}); }, why ? 900 : 0);
}
// v2.1: online play needs an account (local and vs-AI play don't)
function needAccount() {
  if (typeof Cloud !== 'undefined' && Cloud.user) return true;
  $('needAccMsg').textContent = typeof Cloud === 'undefined' || !Cloud.sb ? 'Online play needs an internet connection (Supabase could not be reached).'
    : 'Online matches need a free account, so other players see who you are and your results count.';
  $('needAccGo').classList.toggle('hidden', !(typeof Cloud !== 'undefined' && Cloud.sb));
  $('needAcc').classList.add('on');
  return false;
}
$('needAccGo').addEventListener('click', () => { $('needAcc').classList.remove('on'); goSignIn(); });
$('needAccNo').addEventListener('click', () => $('needAcc').classList.remove('on'));
// v2.0: ranked = the online quick match that moves your rating (ranked searchers only meet ranked searchers)
function quickMatch(ranked) { if (needAccount()) return quickMatchGo(ranked); }
async function quickMatchGo(ranked) {
  netServerWake();
  QM.ranked = ranked === 'ranked2' ? 'ranked2' : !!ranked; Net.ranked = !!ranked;
  if (typeof Friends !== 'undefined') { Friends.queue = ranked === 'ranked2' ? 'ranked2' : ranked ? 'ranked' : 'casual'; friendsTrack(true); }   // (v2.8 presence: queuing for what)
  if (typeof mmStart !== 'function' || !Cloud.sb) return startMatch('single', {diff:S.diff});
  QM.done = false; QM.end = performance.now() + MM_WAIT * 1000;
  $('srchTitle').textContent = ranked === 'ranked2' ? 'Ranked 2v2 queue…' : ranked ? 'Finding a ranked opponent…' : 'Finding an opponent…'; $('srchStatus').textContent = ranked === 'ranked2' ? 'Looking for up to 3 more players' : 'Looking for another player online';
  $('searching').classList.add('on');
  const tick = () => {
    const left = Math.max(0, Math.ceil((QM.end - performance.now()) / 1000));
    $('srchTime').textContent = '0:' + String(left).padStart(2, '0');
    if (left <= 0 && !QM.done) {   // out of time: unless a connection is already being made, play the AI
      if (MM.state === 'hosting' || MM.state === 'offering' || MM.state === 'grouping') { QM.end = performance.now() + 4000; return; }
      qmToAI('Nobody else is searching right now');
    }
  };
  clearInterval(QM.timer); QM.timer = setInterval(tick, 250); tick();
  try {
    await mmStart({
      status:(text, n) => {
        if (QM.done) return;
        if (text) $('srchStatus').textContent = text;
        else if (MM.state === 'searching') $('srchStatus').textContent = QM.ranked === 'ranked2' ? (n > 1 ? n + ' players in the 2v2 queue · ' + (n >= 4 ? 'starting…' : 'computer players fill empty seats soon') : 'Looking for up to 3 more players')
          : n > 1 ? n + ' players searching · pairing…' : 'Looking for another player online';
      },
      found:() => { if (QM.done) return; QM.done = true; $('srchTitle').textContent = 'Opponent found!'; $('srchStatus').textContent = 'Starting the match…'; clearInterval(QM.timer); }
    }, ranked === 'ranked2' ? 'ranked2' : ranked ? 'ranked' : 'casual');
  } catch (err) { qmToAI('Online matchmaking is unavailable'); }
}
$('mFind').addEventListener('click', () => quickMatch(false));
$('qStart').addEventListener('click', () => startMatch('single', {format:S.format, diff:S.diff, map:S.venue, bestOf:+S.bestOf, weather:true}));
$('srchAI').addEventListener('click', () => qmToAI());
$('srchCancel').addEventListener('click', () => { QM.done = true; mmStop(); if (!Net.open) netClose(); qmClose(); });
for (const id of ['tutBtn', 'howTutBtn']) if ($(id)) $(id).addEventListener('click', () => { TUT.free = null; startMatch('tutorial'); });
$('prFree').addEventListener('click', () => practiceFree('mixed'));
$('prRally').addEventListener('click', () => startMatch('single', {practice:true, kind:'practice', diff:S.diff, map:S.venue}));
$('localBtn').addEventListener('click', () => startMatch('local', {format:S.localFormat, diff:S.diff}));


// ---------- online lobby ----------
function onlineStatus(t) { $('onStatus').textContent = t; }
function showOnline(which) {
  $('online').classList.add('on'); $('onHost').style.display = which === 'host' ? 'block' : 'none'; $('onJoin').style.display = which === 'join' ? 'block' : 'none';
  $('hostCode').value = ''; $('hostReply').value = ''; $('joinCode').value = ''; $('joinReply').value = ''; onlineStatus('');
  $('shortCode').textContent = '······'; $('shortIn').value = ''; $('hostManual').open = false; $('joinManual').open = false;
}
Net.handlers.status = t => onlineStatus(t);
Net.handlers.open = () => { onlineStatus('Connected!'); netSend('ctrl', {k:'hello', look:S, v:GAME_VERSION, name:(typeof cloudName === 'function' && cloudName()) || S.guestName || null, elo:rankedStrength(S.prof)}); };
Net.handlers.close = reason => {
  if (typeof Lobby !== 'undefined' && (Lobby.on || Lobby.leaving)) return;   // (lobbies report their own way out)
  if (app === 'game') { quitToMenu(); } showOnline('none'); onlineStatus(reason);
};
Net.handlers.msg = m => {
  if (m.k === 'hello') {
    Net.peerLook = m.look; if (m.name) Net.peerName = String(m.name).slice(0, 20);
    Net.peerElo = m.elo != null ? Math.max(0, Math.round(+m.elo) || 0) : ELO_START;   // v2.5 ranked ELO
    if (Net.role === 'host') { onlineStatus('Connected · starting match'); startMatch('host'); }
    else onlineStatus('Connected · waiting for the host to start');
  } else if (m.k === 'start' && Net.role === 'guest') startMatch('guest', {cfg:m.cfg, hostLook:m.look, ballColor:m.ball});
  else if (m.k === 'st' && Net.role === 'guest') netGuestSnapshot(m);
  else if (m.k === 'ev' && Net.role === 'guest' && Array.isArray(m.ev)) { for (const e of m.ev) Sim.events.push(e); }
  else if ((m.k === 'in' || m.k === 'sw' || m.k === 'arm' || m.k === 'emote') && Net.role === 'host') netHostInput(m, m._idx != null ? m._idx : 1);
  else if (m.k === 'rematch' && Net.role === 'host') startMatch('host');
  else if (m.k === 'ready' && Net.role === 'host' && Game.wait && (m.g == null || m.g === Sim.gen)) {   // v2.4.1 that player is in
    Game.wait.delete(m._idx != null ? m._idx : 1);
    if (!Game.wait.size) $('callout').classList.remove('on');
  }
};
// v1.5.8: short code first; the manual two-code way is behind "Can't connect?"
$('hostBtn').addEventListener('click', async () => {
  if (!needAccount()) return;
  Net.ranked = false; showOnline('host'); onlineStatus('Getting a code…');
  try { $('shortCode').textContent = await netHostShort(); onlineStatus('Send your friend this code. The match starts when they join.'); }
  catch (err) { onlineStatus(err.message + ' · you can still use the manual codes below'); $('hostManual').open = true; }
});
$('hostManual').addEventListener('toggle', async () => {
  if (!$('hostManual').open || $('hostCode').value) return;
  $('shortCode').textContent = '······'; onlineStatus('Creating your code…');
  try { $('hostCode').value = await netHost(); onlineStatus('Send this code to your friend, then paste their reply below.'); }
  catch (err) { onlineStatus('Could not start: ' + err.message); }
});
$('shortCopy').addEventListener('click', () => {
  const c = $('shortCode').textContent; if (!/^[A-Z0-9]{6}$/.test(c)) return;
  (navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(() => onlineStatus('Copied!')).catch(() => onlineStatus('Code: ' + c));
});
async function joinShort() {
  try { onlineStatus('Connecting…'); await netJoinShort($('shortIn').value); onlineStatus('Looking for the game…'); }
  catch (err) { onlineStatus(err.message); }
}
$('shortJoin').addEventListener('click', joinShort);
$('shortIn').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') joinShort(); });
$('hostConnect').addEventListener('click', async () => {
  try { onlineStatus('Connecting…'); await netHostAccept($('hostReply').value); } catch (err) { onlineStatus('Bad reply code: ' + err.message); }
});
$('joinBtn').addEventListener('click', () => { if (!needAccount()) return; Net.ranked = false; showOnline('join'); });
$('joinGo').addEventListener('click', async () => {
  try { onlineStatus('Creating your reply…'); $('joinReply').value = await netJoin($('joinCode').value); onlineStatus('Send this reply code back to the host. The game starts when they paste it.'); }
  catch (err) { onlineStatus('Bad host code: ' + err.message); }
});
for (const id of ['hostCopy', 'joinCopy']) $(id).addEventListener('click', () => {
  const ta = $(id === 'hostCopy' ? 'hostCode' : 'joinReply'); ta.select();
  (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).catch(() => document.execCommand('copy'));
  onlineStatus('Copied!');
});
$('onlineClose').addEventListener('click', () => { netClose(); $('online').classList.remove('on'); });

addEventListener('resize', () => renderer.setSize(innerWidth, innerHeight));

// Fixed-timestep loop: physics always advances in 1/120 s ticks, independent of frame rate.
let last = performance.now();
// v2.20: perfBegin / perfEnd time every frame (src/render/perf.js: FPS readout + automatic resolution)
function loop(now) {
  requestAnimationFrame(loop);
  perfBegin(now);
  try { loopFrame(now); } finally { perfEnd(); }
}
function loopFrame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (dt > 0) fpsAvg += (1 / dt - fpsAvg) * 0.05;
  if (app !== 'game') { renderPreview(dt, now); audioFrame(0); return; }
  readInputs();
  if (Game.intro) introUpdate(dt);
  if (Replay.on) { replayFrame(dt); if (Game.mode === 'guest' || Game.mode === 'watch') handleEvents(); return; }   // v2.18 replay (the match waits)
  if (Game.mode === 'guest' || Game.mode === 'watch') { handleEvents(); guestFrame(dt); replayTick(); watchTick(); specTick(dt); return; }
  if (Game.intro || peersWaiting()) { handleEvents(); render(acc / TICK, dt); watchTick(); return; }   // (the walkout intro / v2.4.1 a player still loading: the match waits)
  // focus slow-mo: time eases down while a local player's ball is arriving (offline modes only)
  // v1.5.3: a kitchen-battle ball coming at you runs at half speed for its whole flight (the quick-time windows stay
  // the same in game time, so they are twice as long in real time); eased in/out so nothing jumps
  let want = 1, rate = 8;
  if ((Game.mode === 'single' || Game.mode === 'local' || Game.mode === 'tutorial') && Match.state === 'rally') {
    localSides().forEach((idx, k) => {
      const m = HUD.meter[k], tp = m.pred != null ? meterTime(m) : null, i = Sim.players[idx].side;
      if (Battle.active && Battle.by === 1 - i) {   // until just after your swing moment (or the first instant before a prediction exists)
        if (tp != null ? tp > -0.15 : (Battle.last && Sim.t - Battle.last.t < 0.12)) { want = Math.min(want, BATTLE_SLOW); rate = 10; }
      }
      else if (S.focus !== 'off' && Match.lastHitter === 1 - i && tp != null && tp < 0.45 && tp > -0.2) want = Math.min(want, 0.55);
    });
  }
  FX.focus = (FX.focus || 1) + (want - (FX.focus || 1)) * Math.min(1, dt * rate);
  // v1.5.1: move faster in game time while time is slowed (0.55x slow-mo -> your player runs at ~0.8x real speed)
  const boost = Math.pow(FX.focus, -0.6);
  for (const i of localSides()) if (Sim.inputs[i]) Sim.inputs[i].boost = boost;   // (player indices)
  const sdt = Game.paused ? 0 : dt * FX.slowmo * FX.focus * (Sim.cfg.speed || 1);   // (v2.18 Mini Pickleball runs faster)
  if (Match.state !== 'over') {
    acc += sdt;
    let n = 0;
    while (acc >= TICK && n < 15) {
      simTick(); acc -= TICK; n++; tickCount++;
      if (Game.mode === 'host' && tickCount % netEvery() === 0) netHostSnapshot();
    }
    if (n === 15) acc = 0; // way behind (tab was hidden): drop time rather than spiral
  }
  handleEvents();
  if (Game.mode === 'tutorial') tutorialUpdate(sdt);
  render(Match.state === 'over' ? 1 : acc / TICK, sdt);
  replayTick();   // (v2.18 the rally in progress, for replays)
  specTick(dt);   // (v2.18.1 spectators walking round the court)
  watchTick();   // (v2.8 snapshots for spectators)
}
requestAnimationFrame(loop);

// Boot: decode the shared models (athlete, paddles, ball) behind the loading screen.
(async function boot() {
  showLoading(true, 'Loading players…');
  // single-file build: the inline asset blocks come after the scripts, wait until they are parsed
  if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r));
  try {
    await AssetLib.loadList(AssetLib.manifest.core || [], setLoading);
    await loadCoreModels();
    setLoading(1, 'Sound'); await audioLoad();
  } catch (err) { setLoading(1, 'Asset error: ' + err.message); console.error(err); return; }
  setBodyStyle(); applyGraphics(); initPreview();
  showLoading(false);
  app = 'menu'; showScreen('sHome');
  if (typeof rankedSeasonCheck === 'function' && rankedSeasonCheck()) renderProfileCard();   // v2.6 a new ranked season
  setTimeout(whatsNewMaybe, 600);   // v2.4.1 the update log, once per new version
})();

// Test hooks (used by automated checks; harmless otherwise)
window.PB = {Sim, Match, Game, Net, startMatch, toggleDebug, simTick, render, get app() { return app; }};
