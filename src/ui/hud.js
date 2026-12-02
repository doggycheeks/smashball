// ======================= HUD: scoreboard, callouts, charge bars =======================
// v2.3: no timing meter and no timing grades: players time the release by sight. HUD.meter[k] only keeps the
// contact-time prediction for local slot k (game time, Sim.t), which drives the focus / kitchen-battle slow motion.
const HUD = {coT:0, hintT:0, chg:[{resT:0, res:null}, {resT:0, res:null}], meter:[{pred:null, predSim:0, disp:null, res:null, resT:0}, {pred:null, predSim:0, disp:null, res:null, resT:0}], frame:0};
function meterTime(m) { return m.pred == null ? null : m.pred - (Sim.t - m.predSim); }

function hudShow(on) {
  $('hud').classList.toggle('hidden', !on);
  if (on) {
    const sides = localSides();
    for (const i of [0, 1]) HUD.meter[i].use = sides[i] != null;   // slot i = local player slot i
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

// After a local player's hit: a short pop-up over the charge bar (what kind of shot, how hard). v2.3: no timing grade.
function hudHitResult(idx, info) {
  const k = localSides().indexOf(idx);
  if (!info || k < 0) return;
  let txt = '', col = '#ffffff';
  if (info.edge) { txt = 'FRAME HIT'; col = 'var(--bad)'; }
  else {
    const tags = [];
    if (info.dive) tags.push('DIVE');
    if (info.drive) tags.push('DRIVE');
    if (info.curve) tags.push(info.curve < 0 ? '↶ CURVE' : 'CURVE ↷');
    if (info.sweet >= 0.85 && info.qT >= 0.9) { tags.push('SWEET SPOT'); col = 'var(--good)'; }
    txt = tags.join(' · ');
  }
  if (info.serveZone) { txt = info.serveZone === 'perfect' ? 'PERFECT SERVE' : info.serveZone === 'weak' ? 'SOFT SERVE' : 'FULL POWER'; col = info.serveZone === 'perfect' ? 'var(--good)' : info.serveZone === 'weak' ? '#cfe8ff' : '#ffc857'; }
  const c = HUD.chg[k]; c.res = {txt:(txt ? txt + ' · ' : '') + Math.round((info.power || 0) * 100) + '%', col}; c.resT = 1.4;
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
      sb.classList.toggle('green', lv >= SERVE_ZONE[0] && lv <= SERVE_ZONE[1]); sb.classList.toggle('full', lv > SERVE_ZONE[1]);   // (v2.8.3 a full bar is full power, no longer "overcharged")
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
    const key = Game.mode === 'local' && k ? "'" : 'F';
    $('sigKey' + k).textContent = a.sigArmed ? 'ARMED · next hit' : full ? (sigOf(a) === 'freeze' ? 'Press ' + key + ' to freeze the ball' : 'Press ' + key) : '';
    el.style.left = Game.mode === 'local' && k === 1 ? 'auto' : '18px'; el.style.right = Game.mode === 'local' && k === 1 ? '18px' : 'auto';
  }
  // ---- contact-time prediction per local slot (no meter on screen since v2.3: it drives the slow motion)
  for (const i of [0, 1]) {
    const m = HUD.meter[i], a = Sim.players[localSides()[i]];
    if (!m.use || !a) { m.pred = null; continue; }
    // (doubles: only for the balls that are yours to take)
    const incoming = Match.state === 'rally' && Match.lastHitter === 1 - a.side && (!isDoubles() || teamTaker(a.side) === a.idx);
    if (incoming && (HUD.frame % 4 === 0 || m.pred == null)) { m.pred = predictContactTime(a, m.pred == null ? null : m.contactAbs); m.predSim = Sim.t; m.contactAbs = HUD.lastContactAbs; m.reach = HUD.lastReach; }
    if (!incoming) { m.pred = null; m.contactAbs = null; }
  }
}
