// ======================= HUD: scoreboard, callouts, timing / power meter =======================
// The timing meter runs on GAME time (Sim.t), not wall-clock time: in slow motion the marker slows down with the
// ball instead of racing ahead and snapping back at every re-prediction. The drawn marker is also smoothed.
const HUD = {coT:0, hintT:0, chg:[{resT:0, res:null}, {resT:0, res:null}], meter:[{pred:null, predSim:0, disp:null, res:null, resT:0}, {pred:null, predSim:0, disp:null, res:null, resT:0}], frame:0};
function meterTime(m) { return m.pred == null ? null : m.pred - (Sim.t - m.predSim); }

function hudShow(on) {
  $('hud').classList.toggle('hidden', !on);
  if (on) {
    const sides = localSides();
    for (const i of [0, 1]) {   // meter i = local player slot i
      $('meter' + i).style.left = Game.mode === 'local' ? (i === 0 ? '25%' : '75%') : '50%';
      $('meter' + i).dataset.use = sides[i] != null ? '1' : '0';
      $('mLbl' + i).textContent = Game.mode === 'local' ? (i === 0 ? 'P1 timing' : 'P2 timing') : 'Timing';
    }
    $('ping').classList.toggle('hidden', !(Game.mode === 'host' || Game.mode === 'guest'));
  }
}
// v2.0: the Sim.players indices played on this machine, in slot order (slot = meter / key map / aim ring):
// singles vs AI [0], local [0, 1], local doubles [0, 2], online guest [1]
function localSides() { return Game.local || (Game.mode === 'local' ? [0, 1] : [Game.localSide]); }

// Big centre banner (FAULT, OUT, KITCHEN VIOLATION, POINT, MATCH POINT...)
function callout(big, small, kind) {
  const col = kind === 'good' ? 'var(--good)' : kind === 'bad' ? 'var(--bad)' : kind === 'serve' ? 'var(--accent)' : '#fff';
  $('coBig').textContent = big; $('coBig').style.color = col; $('coSmall').textContent = small || '';
  const el = $('callout'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  HUD.coT = 2.0;
}
function hudHint(html, secs) { $('hint').innerHTML = html; $('hint').style.opacity = 1; HUD.hintT = secs || 9; }

// After a local player's hit: grade the timing and show the power.
function hudHitResult(idx, info) {
  const k = localSides().indexOf(idx);
  if (!info || k < 0) return;
  const m = HUD.meter[k], ms = Math.round((info.dtc || 0) * 1000);
  let txt, col;
  if (info.edge) { txt = 'FRAME HIT'; col = 'var(--bad)'; }
  else if (Math.abs(ms) <= 50) { txt = 'PERFECT'; col = 'var(--good)'; }   // (v2.2: forgiving - you time it yourself)
  else if (Math.abs(ms) <= 110) { txt = 'GOOD · ' + Math.abs(ms) + ' ms ' + (ms < 0 ? 'early' : 'late'); col = '#cfe8ff'; }
  else { txt = (ms < 0 ? 'EARLY · ' : 'LATE · ') + Math.abs(ms) + ' ms'; col = 'var(--accent)'; }
  if (info.battle) { txt = info.battle === 'perfect' ? 'PERFECT · SPEED UP' : info.battle === 'good' ? 'GOOD · BLOCKED' : 'POPPED UP'; col = info.battle === 'perfect' ? 'var(--good)' : info.battle === 'good' ? '#cfe8ff' : 'var(--bad)'; }
  else if (!info.edge && (info.drive || info.curve)) txt = (info.drive ? 'DRIVE · ' : '') + (info.curve ? (info.curve < 0 ? '↶ CURVE · ' : 'CURVE ↷ · ') : '') + txt;
  if (info.dive) txt = 'DIVE · ' + txt;
  if (info.serveZone) { txt = info.serveZone === 'perfect' ? 'PERFECT SERVE' : info.serveZone === 'weak' ? 'SOFT SERVE' : 'OVERCHARGED'; col = info.serveZone === 'perfect' ? 'var(--good)' : info.serveZone === 'weak' ? '#cfe8ff' : 'var(--bad)'; }
  m.res = {txt, col, power:info.power || 0, sweet:info.sweet}; m.resT = 1.6;
  // v2.2: the result also pops up over the charge bar under the player
  const c = HUD.chg[k]; c.res = {txt:txt.replace(/ · \d+ ms (early|late)/, '') + ' · ' + Math.round((info.power || 0) * 100) + '%', col}; c.resT = 1.4;
}

// v1.5 kitchen battle ring. Uses the same prediction as the timing meter (seconds to the ideal press): the outer
// ring shrinks onto the target ring exactly then. PERFECT speeds the next ball up, GOOD holds it, a miss pops up.
const _qv = new THREE.Vector3(), _qv2 = new THREE.Vector3();
function hudBattle(dt) {
  const vs = typeof views === 'function' ? views() : [];
  for (const i of [0, 1]) {
    const pi = localSides()[i], pa = Sim.players[pi], el = $('qte' + i), m = HUD.meter[i], v = vs.find(x => (x.ks || []).includes(i));
    if (!v || !pa) { el.classList.remove('on'); continue; }   // not a player on this screen
    const ps = pa.side;
    m.qGradeT = Math.max(0, (m.qGradeT || 0) - (HUD.realDt || dt));
    const L = Battle.last;
    if (L && L.side === ps && L.t !== m.qSeen) {   // this side just hit a battle ball: show its grade
      m.qSeen = L.t; m.qGradeT = 0.9;
      $('qGr' + i).textContent = L.grade === 'perfect' ? 'PERFECT! SPEED UP' : L.grade === 'good' ? 'GOOD' : 'POPPED UP';
      $('qGr' + i).style.color = L.grade === 'perfect' ? 'var(--good)' : L.grade === 'good' ? '#cfe8ff' : 'var(--bad)';
    }
    const incoming = Battle.active && Battle.by === 1 - ps && Match.state === 'rally' && v && m.pred != null;
    let tp = incoming ? meterTime(m) : null;
    // follow game time exactly and blend re-prediction corrections in (raw re-predictions every few frames made the
    // ring twitch); only a new ball snaps
    if (tp != null) {
      const adv = m.qLast != null ? Sim.t - m.qLast : 0; m.qLast = Sim.t;
      if (m.qDisp == null || Math.abs(tp - m.qDisp) > 0.3) m.qDisp = tp;
      else { m.qDisp -= adv; m.qDisp += (tp - m.qDisp) * Math.min(1, (HUD.realDt || 0.016) * 7); }
      tp = m.qDisp;
    } else { m.qLast = null; m.qDisp = null; }
    const ring = tp != null && tp < 0.9 && tp > -0.12 && !(pa.swing && !pa.swing.hitDone && pa.swing.t0 > (Battle.last ? Battle.last.t : 0));
    const show = ring || m.qGradeT > 0;
    el.classList.toggle('on', !!show);
    if (!show || !v) continue;
    const W = innerWidth, H = innerHeight;
    // the ball's own size on screen: the target ring hugs the ball, and the closing ring lands ON the ball outline
    // exactly at the moment to swing (it used to stop at a fixed 64 px ring, well outside a small, distant ball)
    _qv2.setFromMatrixColumn(v.cam.matrixWorld, 0).multiplyScalar(BALL_R).add(ballRoot.position).project(v.cam);
    _qv.copy(ballRoot.position).project(v.cam);
    const px = (_qv.x + 1) / 2 * W * v.w, py = (1 - _qv.y) / 2 * H;
    const rb = Math.hypot(((_qv2.x + 1) / 2 * W * v.w) - px, ((1 - _qv2.y) / 2 * H) - py);
    const d0 = Math.max(16, 2 * rb + 10);                       // target ring: just around the ball
    el.style.left = (W * v.x + px) + 'px'; el.style.top = py + 'px';
    const r = ring ? d0 + Math.max(0, tp) * 420 : d0;
    $('qTgt' + i).style.width = $('qTgt' + i).style.height = d0 + 'px';
    $('qMov' + i).style.width = $('qMov' + i).style.height = r + 'px';
    $('qMov' + i).style.opacity = ring ? 1 : 0;
    el.classList.toggle('now', ring && Math.abs(tp) <= BATTLE.perfect);
    $('qLvl' + i).textContent = Battle.active ? 'KITCHEN BATTLE' + (Battle.level ? '  ·  SPEED ' + (Battle.level + 1) : '') : '';
    if (ring) $('qGr' + i).textContent = m.qGradeT > 0 ? $('qGr' + i).textContent : '';
  }
}

// Predict when the incoming ball reaches this athlete's best contact point.
function predictContactTime(a, prevAbs) {   // prevAbs: last predicted contact (sim time): stick with it (no flip-flopping)
  const pred = predictPath(Sim.ball, 2.2, 1 / 120, 3);
  const f = fwdOf(a), r = rightOf(a);
  let best = null, bc = 1e9;
  for (const pt of pred.pts) {
    if (pt.t < 0.04) continue;
    const dx = pt.x - a.pos.x, dz = pt.z - a.pos.z, lat = dx * r.x + dz * r.z, fw = dx * f.x + dz * f.z, hd = Math.hypot(lat, fw);
    let c = Math.abs(hd - 0.72 * BODY_W) + Math.max(0, 0.05 - fw) * 2.5;
    if (pt.y < 0.22) c += 3; if (pt.y > MAX_Y) c += 3;
    if (Match.bounces + pt.nb >= 2) c += 6;
    if (prevAbs != null) c += Math.abs(Sim.t + pt.t - prevAbs) * 2.5;
    if (c < bc) { bc = c; best = pt; }
  }
  if (!best || bc > 1.6) { HUD.lastReach = null; return null; }
  const type = best.y > OVERHEAD_Y ? 'overhead' : (Match.bounces + best.nb === 0 ? 'volley' : 'ground');
  HUD.lastContactAbs = Sim.t + best.t;
  // v1.8.9: how far the ball passes: in reach, a dive (pressed a little earlier: DIVE.tc), or out of range. The meter
  // used to show the timing for every ball, so a "perfect" press at a ball nobody could reach was a whiff.
  const hd = Math.hypot(best.x - a.pos.x, best.z - a.pos.z);
  const dive = hd > REACH + DIVE.minGain;
  HUD.lastReach = hd > diveReach() ? 'far' : dive ? 'dive' : null;
  return best.t - (dive ? DIVE.tc : STROKES[type].tc);   // seconds until the ideal moment to press swing
}

// ---- v2.2 emote bubbles over players' heads
HUD.emote = [];
function hudEmote(idx, txt) { HUD.emote[idx] = {txt, t:2.2}; }
function hudEmotes() {
  const vs = typeof views === 'function' ? views() : [], v = vs[0], W = innerWidth, H = innerHeight, rd = HUD.realDt || 0.016;
  for (let i = 0; i < 4; i++) {
    const el = $('emo' + i), e = HUD.emote[i], a = Sim.players[i];
    if (!e || !a || !v || (e.t -= rd) <= 0) { el.classList.remove('on'); continue; }
    _cv.set(a.pos.x, 1.95 * BODY_S, a.pos.z).project(v.cam);
    if (_cv.z > 1) { el.classList.remove('on'); continue; }
    el.textContent = e.txt; el.classList.add('on');
    el.style.left = (W * v.x + (_cv.x + 1) / 2 * W * v.w) + 'px'; el.style.top = ((1 - _cv.y) / 2 * H) + 'px';
  }
}
// ---- v2.2 charge bar under each local player + the serve power bar at the side of their view
const _cv = new THREE.Vector3();
function hudCharge() {
  const vs = typeof views === 'function' ? views() : [], W = innerWidth, H = innerHeight, rd = HUD.realDt || 0.016;
  for (const k of [0, 1]) {
    const el = $('chg' + k), idx = localSides()[k], a = Sim.players[idx], v = vs.find(x => (x.ks || []).includes(k)), c = HUD.chg[k];
    if (c.resT > 0) c.resT -= rd;
    const ch = typeof Charge !== 'undefined' ? Charge[k] : null;
    const show = a && v && Match.state !== 'over' && ((ch && !ch.serve) || c.resT > 0);
    el.classList.toggle('on', !!show);
    if (show) {
      _cv.set(a.pos.x, 0, a.pos.z).project(v.cam);
      el.style.left = (W * v.x + (_cv.x + 1) / 2 * W * v.w) + 'px'; el.style.top = ((1 - _cv.y) / 2 * H + 12) + 'px';
      const lv = ch && !ch.serve ? Math.min(1, chargeLevel(k)) : 0;
      $('chgFill' + k).style.width = Math.round(lv * 100) + '%'; el.classList.toggle('full', lv >= 1);
      el.classList.toggle('charging', !!(ch && !ch.serve));
      $('chgRes' + k).textContent = c.resT > 0 && c.res ? c.res.txt : ''; $('chgRes' + k).style.color = c.res ? c.res.col : '';
    }
    const sb = $('sbar' + k), sv = a && v && Match.state === 'serve' && Match.serverIdx === idx;
    sb.classList.toggle('on', !!sv);
    if (sv) {
      const lv = ch && ch.serve ? Math.min(1, chargeLevel(k)) : 0;
      $('sbFill' + k).style.height = (lv * 100) + '%';
      sb.classList.toggle('green', lv >= SERVE_ZONE[0] && lv <= SERVE_ZONE[1]); sb.classList.toggle('red', lv > SERVE_ZONE[1]);
      sb.style.left = (v.w < 1 || k === 0 ? W * (v.x + v.w) - 64 : 34) + 'px';
    }
  }
}
function hudUpdate(dt) {
  const now = performance.now(); HUD.realDt = HUD.lastNow ? Math.min(0.1, (now - HUD.lastNow) / 1000) : 0.016; HUD.lastNow = now;
  if ($('hud').classList.contains('hidden')) return;
  HUD.frame++;
  // ---- scoreboard
  const sv = Match.server, dbl = isDoubles();
  for (const i of [0, 1]) {
    $('n' + i).textContent = Game.names[i]; $('p' + i).textContent = Match.score[i];
    $('sd' + i).classList.toggle('on', sv === i);
    const r = Visual.rigs[i]; if (r) $('c' + i).style.background = r.look.shirt;
    const g = $('g' + i); if (g) g.innerHTML = Match.bestOf > 1 ? Array.from({length:Math.ceil(Match.bestOf / 2)}, (_, j) => '<i class="' + (j < Match.games[i] ? 'on' : '') + '"></i>').join('') : '';
  }
  // the score call: server's score first (doubles adds the server number: "4-2-1")
  $('call').textContent = Match.score[sv] + ' – ' + Match.score[1 - sv] + (dbl ? ' – ' + Match.serverNum : '');
  const who = (Game.pnames && Game.pnames[Match.serverIdx]) || Game.names[sv];
  $('sinfo').textContent = Sim.cfg.practice ? 'Rally practice · no score' : who + ' serving · ' + (serverInRight() ? 'right' : 'left') + (Match.bestOf > 1 ? ' · game ' + (Match.games[0] + Match.games[1] + 1) : ' · to ' + Match.target);
  if (Game.mode === 'host' || Game.mode === 'guest') $('ping').textContent = 'ping ' + Math.round(Net.rtt * 1000) + ' ms' + (Net.via === 'server' ? ' · server' : Net.via === 'relay' ? ' · backup route' : '');
  // ---- callout + hint timers
  if (HUD.coT > 0 && (HUD.coT -= dt) <= 0) $('callout').classList.remove('on');
  if (HUD.hintT > 0 && (HUD.hintT -= dt) <= 0) $('hint').style.opacity = 0;
  // ---- shot modifiers held (power / curve)
  for (const i of [0, 1]) {
    const el = $('mode' + i); if (!el) continue;
    const use = localSides()[i] != null && (Match.state === 'rally' || Match.state === 'serve');
    const m = use ? heldMods(i) : NO_MODS;
    const txt = (m.power ? 'POWER' : '') + (m.power && m.curve ? ' + ' : '') + (m.curve < 0 ? '↶ CURVE LEFT' : m.curve > 0 ? 'CURVE RIGHT ↷' : '');
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('on', !!txt);
    el.style.left = Game.mode === 'local' ? (i === 0 ? '25%' : '75%') : '50%';
  }
  hudBattle(dt);
  hudCharge();
  hudEmotes();
  // v2.2 signature meters (local players)
  for (const k of [0, 1]) {
    const el = $('sig' + k), a = Sim.players[localSides()[k]];
    const show = !!a && Match.state !== 'menu' && !Sim.cfg.tutorial;
    el.classList.toggle('on', show); if (!show) continue;
    const sg = SIGS[(a.look && a.look.sig) in SIGS ? a.look.sig : 'super'], full = a.sig >= 1;
    $('sigName' + k).textContent = sg.name;
    $('sigFill' + k).style.width = Math.round(Math.min(1, a.sig) * 100) + '%';
    el.classList.toggle('full', full); el.classList.toggle('armed', !!a.sigArmed);
    $('sigKey' + k).textContent = a.sigArmed ? 'ARMED · next hit' : full ? 'Press ' + (Game.mode === 'local' ? (k ? "'" : 'F') : 'F') : '';
    el.style.left = Game.mode === 'local' && k === 1 ? 'auto' : '18px'; el.style.right = Game.mode === 'local' && k === 1 ? '18px' : 'auto';
  }
  // ---- timing meters
  for (const i of [0, 1]) {
    const el = $('meter' + i), m = HUD.meter[i], a = Sim.players[localSides()[i]];
    if (el.dataset.use !== '1' || !a) { el.classList.remove('on'); m.pred = null; continue; }
    // (doubles: only for the balls that are yours to take)
    const incoming = Match.state === 'rally' && Match.lastHitter === 1 - a.side && (!isDoubles() || teamTaker(a.side) === a.idx);
    if (incoming && (HUD.frame % 4 === 0 || m.pred == null)) { m.pred = predictContactTime(a, m.pred == null ? null : m.contactAbs); m.predSim = Sim.t; m.contactAbs = HUD.lastContactAbs; m.reach = HUD.lastReach; }
    if (!incoming) { m.pred = null; m.disp = null; m.contactAbs = null; }
    if (S.meter === 'off') { el.classList.remove('on'); continue; }   // prediction still drives the slow motion
    let tp = null;
    if (incoming && m.pred != null) tp = meterTime(m);
    if (a.swing && !a.swing.hitDone && incoming) tp = null;   // already swinging: freeze until the result
    if (tp != null) {   // ease re-predictions in instead of jumping (a big change, e.g. a new ball, snaps)
      // follow game time exactly, and blend a re-prediction's correction in over ~0.15 s (only a new ball snaps)
      const adv = m.lastSim != null ? Sim.t - m.lastSim : 0; m.lastSim = Sim.t;
      if (m.disp == null || Math.abs(tp - m.disp) > 0.6) m.disp = tp;
      else { m.disp -= adv; m.disp += (tp - m.disp) * Math.min(1, (HUD.realDt || 0.016) * 7); }
      tp = m.disp;
    } else { m.lastSim = null; m.disp = null; }
    if (m.resT > 0) m.resT -= dt;
    if (tp != null && tp < 1.2) m.resT = 0;   // the next ball is coming: the last shot's result gives way to the timing marker
    const showRes = m.resT > 0 && m.res;
    const show = showRes || (tp != null && tp < 1.2 && tp > -0.25);
    el.classList.toggle('on', show);
    $('mMark' + i).style.left = tp != null ? clamp(50 + tp * 83, 0, 100) + '%' : '50%';
    $('mMark' + i).style.opacity = tp != null ? (m.reach === 'far' ? 0.35 : 1) : 0;
    $('mHint' + i).textContent = tp != null ? (m.reach === 'far' ? 'too far' : Math.abs(tp) < 0.07 ? (m.reach === 'dive' ? 'DIVE!' : 'SWING!') : tp > 0 ? 'wait…' : 'late') : '';
    $('mPow' + i).style.width = showRes ? Math.round(m.res.power * 100) + '%' : '0%';
    $('mRes' + i).textContent = showRes ? m.res.txt + (m.res.edge ? '' : '  ·  power ' + Math.round(m.res.power * 100) + '%') : '';
    $('mRes' + i).style.color = showRes ? m.res.col : '';
  }
}
