// ======================= GAME MODES: menus + flow (v2.18) =======================
// Rules are in src/core/modes.js. Here: the Game modes screen, King of the Court's rotating challengers, Survival's
// rounds, Mini Pickleball, Target Practice (a timed ball-machine game built on free practice, src/ui/tutorial.js),
// per-player match stats and the MVP vote after doubles matches (offline: the computer players vote too; online
// lobbies: every player votes, the host counts and announces).
const MODES = {koc:null, surv:null};
const modeName = id => ({koc:'King of the Court', survival:'Survival', mini:'Mini Pickleball', tour:'Tournament'})[id] || '';

// ---------------- the screen
function renderModes() {
  const P = S.prof;
  $('mdKocBest').textContent = P.kocBest ? '👑 Best: ' + P.kocBest + ' challengers beaten' : '';
  $('mdSurvBest').textContent = P.survBest ? '🔥 Best: round ' + P.survBest : '';
  $('mdTargetBest').textContent = P.targetBest ? '🎯 Best: ' + P.targetBest + ' points' : '';
}
$('mdKoc').addEventListener('click', () => kocStart());
$('mdSurv').addEventListener('click', () => survStart(1));
$('mdTarget').addEventListener('click', () => practiceFree('target'));
$('mdMini').addEventListener('click', () => startMatch('single', {modeId:'mini', format:S.format, diff:S.diff, map:S.venue, weather:S.weather,
  modeCfg:{mini:true, rally:true, target:MINI.target, speed:MINI.speed}}));
for (const id of ['mdTour', 'mTour']) $(id).addEventListener('click', () => { if (needAccount()) tourOpenScreen(); });
{ const old = typeof showScreen === 'function' ? showScreen : null; if (old) { window.showScreen = showScreen = function (id) { const r = old.apply(this, arguments); if (id === 'sModes') renderModes(); return r; }; } }

// ---------------- King of the Court
const KOC_NAMES = ['Blaze', 'Dash', 'Nova', 'Rocco', 'Juno', 'Kai', 'Mira', 'Tess', 'Ozzy', 'Lena', 'Vik', 'Pia', 'Ace', 'Remy', 'Zane', 'Ivy'];
function kocStart() {
  MODES.koc = {n:1, beaten:0, pool:KOC_NAMES.slice().sort(() => Math.random() - 0.5)};
  const nm = MODES.koc.pool[0];
  startMatch('single', {modeId:'koc', diff:S.diff, map:S.venue, weather:S.weather, oppNames:[nm, nm], modeCfg:{koc:true, target:KOC.target}});
}
function kocNames() {
  const K = MODES.koc; if (!K || !Sim.cfg.koc) return;
  const opp = K.pool[(K.n - 1) % K.pool.length];
  Game.names = [(Match.king === 0 ? '👑 ' : '') + 'You', (Match.king === 1 ? '👑 ' : '') + opp];
  Game.pnames = Game.names.slice();
}
function kocNextChallenger() {
  const K = MODES.koc; if (!K) return;
  K.n++; K.beaten++;
  const nm = K.pool[(K.n - 1) % K.pool.length], a = Sim.players[1];
  const look = aiLookFor(nm + K.n, ['#e63946', '#2a9d8f', '#f4a261', '#7c3aed', '#1d4ed8', '#22c55e'][K.n % 6], AI_LOOK.shorts);
  look.height = a.look.height;   // same size: the sim's reach stays the same
  replacePlayerLook(1, look);
  kocNames();
  hudHint('<b>Next challenger: ' + esc0(nm) + '</b><br>Challenger ' + K.n + ' · ' + (Match.king === 0 ? 'you hold the court' : esc0(Game.names[1].replace('👑 ', '')) + ' holds the court'), 4);
}
// swap a player's look mid-match (between rallies): a fresh rig + paddle, same sim athlete
function replacePlayerLook(i, look) {
  const a = Sim.players[i]; if (!a) return;
  setAthleteLook(a, look);
  if (Visual.rigs[i]) scene.remove(Visual.rigs[i].root);
  if (Visual.paddles[i]) scene.remove(Visual.paddles[i]);
  if (Visual.fx[i]) Visual.fx[i].dispose();
  Visual.rigs[i] = new AthleteRig(look); scene.add(Visual.rigs[i].root);
  Visual.paddles[i] = makePaddleModel(look); scene.add(Visual.paddles[i]);
  Visual.fx[i] = rankFxFor(look, scene);
}

// ---------------- Survival
function survStart(round) {
  MODES.surv = {round};
  const nm = AI_NAMES[(round * 5) % AI_NAMES.length];
  startMatch('single', {modeId:'survival', diff:survivalDiff(round), map:'random', weather:S.weather, oppNames:[nm, nm],
    modeCfg:{rally:true, winBy:1, target:SURV.target}, survival:{round}});
}

// ---------------- per-player stats (MVP) + mode events
function modesOnStart() {
  Game.pstats = Sim.players.map(() => ({hits:0, winners:0, errors:0, sweet:0}));
  Game.lastHit = [-1, -1]; Game.mvp = null; Game.replayHint = false;
  if (Game.modeId === 'koc') kocNames();
  if (Game.modeId === 'survival' && MODES.surv) { Game.names[1] = 'Round ' + MODES.surv.round + ' · ' + Game.names[1]; Game.pnames = Game.names.slice(); }
  if (Game.modeId === 'mini') hudHint('<b>Mini Pickleball</b><br>Smaller court, faster game · rally scoring: every rally is a point · first to ' + MINI.target, 6);
  if (Game.modeId === 'koc') hudHint('<b>King of the Court</b><br>' + Game.names[1].replace('👑 ', '') + ' holds the court. Win a rally to take it, then win rallies as king for crowns.<br>The challenger serves · first to ' + KOC.target + ' crowns', 8);
  if (Game.modeId === 'survival') hudHint('<b>Survival · round ' + MODES.surv.round + '</b><br>' + survivalLabel(MODES.surv.round) + ' opponent · rally scoring to ' + SURV.target + ' · lose once and it\'s over', 6);
}
function modesOnEvent(e) {
  const P = Game.pstats; if (!P) return;
  if (e.type === 'hit' && e.idx != null && P[e.idx]) {
    P[e.idx].hits++; Game.lastHit[e.side] = e.idx;
    if (e.info && !e.info.edge && e.info.sweet >= 0.85) P[e.idx].sweet++;
  } else if (e.type === 'serveSetup') { Game.lastHit = [-1, -1]; if (MODES.koc && MODES.koc.swap && Sim.cfg.koc) { MODES.koc.swap = false; kocNextChallenger(); } }
  else if (e.type === 'rallyEnd' && !e.tutorial && !e.practice) {
    if (!Game.replayHint && (Game.mode === 'single' || Game.mode === 'local') && !e.final) { Game.replayHint = true; setTimeout(() => { if (app === 'game' && Match.state !== 'rally') hudHint('Press <kbd>T</kbd> between points for an instant replay', 3); }, 400); }
    const w = e.winner, lw = Game.lastHit[w], ll = Game.lastHit[1 - w];
    if (e.reason === 'POINT') { if (lw >= 0 && P[lw]) P[lw].winners++; }
    else if (ll >= 0 && P[ll]) P[ll].errors++;
    else { const srv = Match.serverIdx; if (P[srv] && Sim.players[srv].side !== w) P[srv].errors++; }
    if (Sim.cfg.koc) {
      // (after the rally's own call, which the main event handler shows first)
      const opp = Game.names[1].replace('👑 ', ''), n = MODES.koc && MODES.koc.n, still = () => Game.modeId === 'koc' && app === 'game' && MODES.koc && MODES.koc.n === n;
      kocNames();
      if (!e.final) setTimeout(() => {
        if (!still()) return;
        if (e.crown) showMsg('CROWN!', (e.king === 0 ? 'You hold' : opp + ' holds') + ' the court · ' + Match.score[e.king] + ' / ' + Match.target, e.king === 0 ? 'good' : 'bad');
        else if (e.dethroned) showMsg(e.king === 0 ? 'YOU TAKE THE COURT!' : 'DETHRONED', e.king === 0 ? 'Now win rallies as king for crowns' : opp + ' is the new king', e.king === 0 ? 'good' : 'bad');
      }, 900);
      if (w === 0 && !e.final && MODES.koc) MODES.koc.swap = true;   // the beaten computer player leaves; the next one walks on for the serve
    }
  }
}
function modesQuit() { MODES.koc = null; MODES.surv = null; Game.modeId = null; clearInterval(Game.mvpT); Game.mvp = null; if (typeof Tour !== 'undefined') Tour.playing = null; }

// ---------------- results: modes + the MVP vote
function modesGameOver(w, won) {
  $('resReplay').style.display = Replay.last || Replay.cur.length > 10 ? '' : 'none';
  if (Game.modeId === 'koc' && MODES.koc) {
    const K = MODES.koc, beaten = K.beaten + (won ? 1 : 0);
    if (beaten > (S.prof.kocBest || 0)) { S.prof.kocBest = beaten; save(); }
    $('resSub').textContent = 'King of the Court · ' + beaten + ' challenger' + (beaten === 1 ? '' : 's') + ' beaten · best ' + (S.prof.kocBest || 0);
    $('rematchBtn').textContent = 'Play again';
  } else if (Game.modeId === 'survival' && MODES.surv) {
    const r = MODES.surv.round;
    if (won) {
      if (r > (S.prof.survBest || 0)) { S.prof.survBest = r; save(); }
      $('resTitle').textContent = 'Round ' + r + ' cleared!';
      $('resSub').textContent = 'Survival · next: round ' + (r + 1) + ' (' + survivalLabel(r + 1) + ')';
      $('rematchBtn').textContent = 'Next round →';
    } else {
      $('resTitle').textContent = 'Knocked out in round ' + r;
      $('resSub').textContent = 'Survival · you cleared ' + (r - 1) + ' round' + (r === 2 ? '' : 's') + ' · best ' + (S.prof.survBest || 0);
      $('rematchBtn').textContent = 'Start again';
    }
  } else if (Game.modeId === 'mini') $('resSub').textContent = 'Mini Pickleball' + (won ? ' · great game!' : '');
  if (typeof tourGameOver === 'function') tourGameOver(w, won);
  mvpStart();
}
function modesRematch() {
  if (Game.modeId === 'koc') { kocStart(); return true; }
  if (Game.modeId === 'survival' && MODES.surv) { const won = Sim.players[localSides()[0]] && Match.pendingWinner === Sim.players[localSides()[0]].side; survStart(won ? MODES.surv.round + 1 : 1); return true; }
  if (typeof tourRematch === 'function' && tourRematch()) return true;
  return false;
}

// MVP: after a doubles match. Everyone votes for someone other than themselves; the computer players vote by the
// stats (hits + 3 x winners - 2 x errors, a little randomness). Online (a lobby) the host collects the votes for ~15 s.
const MVP_WAIT = 15;
const mvpScore = i => { const p = (Game.pstats || [])[i] || {}; return (p.hits || 0) + 3 * (p.winners || 0) - 2 * (p.errors || 0) + (p.sweet || 0) * 0.5; };
function mvpStart() {
  const box = $('mvpBox');
  if (!isDoubles() || Game.mode === 'watch' || Game.mode === 'tutorial' || !Game.pstats) { box.classList.add('hidden'); return; }
  const online = Game.mode === 'host' || Game.mode === 'guest';
  Game.mvp = {votes:{}, mine:null, done:false, end:performance.now() + MVP_WAIT * 1000, online};
  const me = localSides();
  // computer players (and, offline, the second local player) vote now
  Sim.players.forEach((a, i) => {
    const cpu = Sim.ctrl[i] === 'ai', local2 = Game.mode === 'local' && i !== me[0];
    if ((cpu && (!online || Game.mode === 'host')) || local2) Game.mvp.votes[i] = mvpPick(i);
  });
  mvpRender();
  clearInterval(Game.mvpT);
  Game.mvpT = setInterval(() => {
    if (!Game.mvp || Game.mvp.done) return clearInterval(Game.mvpT);
    if (!online || Game.mode === 'host') { if (performance.now() >= Game.mvp.end || mvpAllIn()) mvpFinish(); }
    mvpRender();
  }, 500);
}
function mvpPick(voter) {
  let best = -1, bs = -1e9;
  Sim.players.forEach((a, i) => { if (i === voter) return; const sc = mvpScore(i) + Math.random() * 3; if (sc > bs) { bs = sc; best = i; } });
  return best;
}
function mvpAllIn() { return Sim.players.every((a, i) => Game.mvp.votes[i] != null); }
function mvpVote(i) {
  const M = Game.mvp; if (!M || M.done || M.mine != null) return;
  const me = localSides()[0]; if (i === me) return;
  M.mine = i; M.votes[me] = i;
  if (Game.mode === 'guest') netSend('ctrl', {k:'mvpv', v:i});
  if (!M.online && Object.keys(M.votes).length >= Sim.players.length) mvpFinish();
  mvpRender();
}
function mvpFinish() {
  const M = Game.mvp; if (!M || M.done) return;
  const tally = Sim.players.map(() => 0); for (const v of Object.values(M.votes)) if (tally[v] != null) tally[v]++;
  let win = 0; tally.forEach((n, i) => { if (n > tally[win] || (n === tally[win] && mvpScore(i) > mvpScore(win))) win = i; });
  M.done = true; M.win = win; M.tally = tally;
  if (Game.mode === 'host') netSend('ctrl', {k:'mvp', win, tally});
  mvpAward(); mvpRender();
}
function mvpAward() { const M = Game.mvp; if (M && localSides().includes(M.win) && Game.mode !== 'local') { S.prof.mvps = (S.prof.mvps || 0) + 1; save(); } }
function mvpNet(m) {   // online: guest -> host votes, host -> everyone the result
  const M = Game.mvp;
  if (m.k === 'mvpv' && Game.mode === 'host' && M && !M.done && m._idx != null && m.v !== m._idx) { M.votes[m._idx] = m.v | 0; mvpRender(); if (mvpAllIn()) mvpFinish(); }
  else if (m.k === 'mvp' && Game.mode === 'guest' && M && !M.done) { M.done = true; M.win = m.win; M.tally = m.tally; mvpAward(); mvpRender(); }
}
function mvpRender() {
  const M = Game.mvp, box = $('mvpBox'); if (!M) return;
  box.classList.remove('hidden');
  const nm = i => esc0((Game.pnames && Game.pnames[i]) || ('Player ' + (i + 1))), st = i => { const p = Game.pstats[i] || {}; return p.hits + ' hits · ' + p.winners + (p.winners === 1 ? ' winner · ' : ' winners · ') + p.errors + (p.errors === 1 ? ' error' : ' errors'); };
  if (M.done) {
    box.innerHTML = '<div class="mvpHead">🏅 MVP</div><div class="mvpWin">' + nm(M.win) + (localSides().includes(M.win) ? ' (you!)' : '') + '</div><div class="sub">' +
      M.tally[M.win] + ' of ' + M.tally.reduce((a, b) => a + b, 0) + ' votes · ' + st(M.win) + '</div>';
    return;
  }
  const me = localSides()[0], left = Math.max(0, Math.ceil((M.end - performance.now()) / 1000));
  box.innerHTML = '<div class="mvpHead">🏅 Vote for the MVP <small>' + (M.mine != null ? 'vote sent · waiting for the others' : 'who played best? (not yourself)') + (M.online ? ' · ' + left + ' s' : '') + '</small></div>' +
    '<div class="mvpOpts">' + Sim.players.map((a, i) => '<button class="btn small' + (M.mine === i ? ' primary' : '') + '"' + (i === me || M.mine != null ? ' disabled' : '') + ' data-mvp="' + i + '"><b>' + nm(i) + '</b><small>' + st(i) + '</small></button>').join('') + '</div>';
  for (const b of box.querySelectorAll('[data-mvp]')) b.onclick = () => mvpVote(+b.dataset.mvp);
}

// ---------------- replay buttons
$('resReplay').addEventListener('click', () => replayStart(true));
$('pauseReplay').addEventListener('click', () => { if (Replay.last || Replay.cur.length > 10) { if (Replay.tailUntil > 0 || !Replay.last) replayCommit(); replayStart(false); } });

// ---------------- Target Practice (free practice kind 'target')
const TARGET = {time:60, sizes:[[0.38, 5], [0.55, 3], [0.8, 2]], count:3};
const TGT = {on:false, list:[], score:0, combo:0, left:0, over:false, hits:0, shots:0};
function targetStart() {
  targetStop();
  Object.assign(TGT, {on:true, score:0, combo:0, left:TARGET.time, over:false, hits:0, shots:0, list:[]});
  for (let i = 0; i < TARGET.count; i++) TGT.list.push(targetMake(i));
}
function targetStop() { for (const t of TGT.list) scene.remove(t.mesh); TGT.list = []; TGT.on = false; }
function targetMake(i) {
  const [r, pts] = TARGET.sizes[i % TARGET.sizes.length];
  const g = new THREE.Group(), col = [0xff4d6d, 0xffb020, 0x25e0a6][i % 3];
  const m = c => new THREE.MeshBasicMaterial({color:c, transparent:true, opacity:0.85, depthWrite:false, side:THREE.DoubleSide});
  const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 48), m(col)); ring.rotation.x = -Math.PI / 2;
  const mid = new THREE.Mesh(new THREE.RingGeometry(r * 0.38, r * 0.5, 40), m(0xffffff)); mid.rotation.x = -Math.PI / 2;
  const eye = new THREE.Mesh(new THREE.CircleGeometry(r * 0.2, 32), m(col)); eye.rotation.x = -Math.PI / 2;
  g.add(ring, mid, eye); g.renderOrder = 3; scene.add(g);
  const t = {r, pts, mesh:g, pop:0};
  targetPlace(t); return t;
}
function targetPlace(t) {   // somewhere on the far half, not on top of another target
  for (let k = 0; k < 30; k++) {
    const x = (Math.random() * 2 - 1) * (HW - t.r - 0.1), z = -(0.6 + t.r + Math.random() * (HL - 1.2 - 2 * t.r));
    if (TGT.list.every(o => o === t || Math.hypot(o.x - x, o.z - z) > o.r + t.r + 0.3)) { t.x = x; t.z = z; break; }
  }
  t.mesh.position.set(t.x, 0.025, t.z); t.mesh.scale.setScalar(0.01); t.pop = 0;
}
function targetUpdate(dt) {
  if (!TGT.on) return;
  for (const t of TGT.list) { t.pop = Math.min(1, t.pop + dt * 4); const k = t.pop; t.mesh.scale.setScalar(k < 1 ? 1 + 0.25 * Math.sin(k * Math.PI) : 1); t.mesh.children[2].material.opacity = 0.65 + 0.3 * Math.sin(performance.now() / 200); }
  if (TGT.over) return;
  TGT.left -= dt;
  if (TGT.left <= 0) {
    TGT.left = 0; TGT.over = true;
    const best = S.prof.targetBest || 0; if (TGT.score > best) { S.prof.targetBest = TGT.score; save(); }
    sndPlay('point_win', {gain:0.35});
    $('tutFb').innerHTML = '<span class="good">Time! ' + TGT.score + ' points' + (TGT.score > best ? ' · new best!' : ' · best ' + best) + '</span>';
  }
  if ((HUD.frame % 15) === 0) freeRender();
}
function targetOnIn(call) {   // the player's ball landed in the court
  if (!TGT.on || TGT.over || !call) return;
  TGT.shots++;
  let hit = null;
  for (const t of TGT.list) { const d = Math.hypot(call.x - t.x, call.z - t.z); if (d <= t.r + CONTACT_R) { hit = {t, eye:d <= t.r * 0.25}; break; } }
  if (!hit) { TGT.combo = 0; $('tutFb').innerHTML = '<span class="bad">In, but no target · streak reset</span>'; freeRender(); return; }
  TGT.combo++; TGT.hits++;
  const mult = Math.min(3, 1 + Math.floor((TGT.combo - 1) / 2) * 0.5), pts = Math.round(hit.t.pts * (hit.eye ? 2 : 1) * mult);
  TGT.score += pts;
  sndPlay('point_win', {gain:0.25});
  if (typeof vfxBurst === 'function') try { vfxBurst(new THREE.Vector3(hit.t.x, 0.15, hit.t.z), new THREE.Color(hit.eye ? 0xffffff : 0xffd23f), hit.eye ? 40 : 24, 3, 2); } catch (e) {}
  $('tutFb').innerHTML = '<span class="good">' + (hit.eye ? 'BULLSEYE! ' : 'Target! ') + '+' + pts + (mult > 1 ? ' (streak x' + mult + ')' : '') + '</span>';
  targetPlace(hit.t); freeRender();
}
function targetOnMiss() { if (TGT.on && !TGT.over) { TGT.combo = 0; } }
function targetPanel() {
  const best = S.prof.targetBest || 0;
  return '<div class="tgtPanel"><div><b>' + TGT.score + '</b><small>points</small></div><div><b>' + Math.ceil(TGT.left) + '</b><small>seconds</small></div><div><b>x' + Math.min(3, 1 + Math.floor(Math.max(0, TGT.combo - 1) / 2) * 0.5) + '</b><small>streak</small></div><div><b>' + best + '</b><small>best</small></div></div>' +
    '<div class="sub">Land your shots in the targets: small ones score more, the centre doubles it, two in a row starts a streak.</div>' + (TGT.over ? '<button class="btn small primary" id="tgtAgain">Play again</button>' : '');
}
