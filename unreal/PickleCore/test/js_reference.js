// Writes reference cases from the browser game's own core (src/core/*.js) for the C++ port to replay.
// Run from the repo root:  jsc unreal/PickleCore/test/js_reference.js > <out file>
// (jsc = /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc on a Mac)
// Each line: a case's inputs, '|', the JavaScript results. The C++ test reads the inputs, runs PickleCore, compares.
function mulberry32(a) {   // same generator as include/pickle/random.h
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const MAIN_RNG = mulberry32(12345); Math.random = MAIN_RNG;
for (const f of ['constants', 'vec', 'physics', 'swing', 'rules', 'modes', 'ai', 'sim']) load('src/core/' + f + '.js');

const R = (a, b) => a + Math.random() * (b - a);
const out = [];
const num = v => (typeof v === 'boolean' ? (v ? 1 : 0) : v);
const line = (ins, res) => out.push(ins.map(num).join(' ') + ' | ' + res.map(num).join(' '));
const EVT = {bounce:0, net:1, tape:2, wall:3};

// RNG: the first numbers of the shared generator (the C++ side checks its own match)
const rq = mulberry32(777); line(['RNG', 777], [rq(), rq(), rq(), rq(), rq()]);

// Arena boxes used by the WALL cases: back walls, a side board, a low bench
const BOXES = [
  {min:V3(-12, 0, 10.5), max:V3(12, 3, 11)}, {min:V3(-12, 0, -11), max:V3(12, 3, -10.5)},
  {min:V3(6.2, 0, -10), max:V3(6.5, 1.1, 10)}, {min:V3(-7, 0, 2), max:V3(-5.5, 0.45, 3.2)}
];
line(['ARENA', BOXES.length].concat(...BOXES.map(b => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z])), []);

function flightCase(kind, arena) {
  setArenaColliders(arena ? BOXES : []);
  const wx = Math.random() < 0.3 ? R(-4, 4) : 0, wz = Math.random() < 0.3 ? R(-4, 4) : 0, wet = Math.random() < 0.2 ? R(0, 1) : 0;
  setWeather({wx, wz, wet});
  const b = makeBall();
  b.p = V3(R(-3, 3), R(0.3, 2.2), R(-7, 7));
  const side = b.p.z > 0 ? -1 : 1;
  b.v = V3(R(-4, 4), R(-3, 7), side * R(4, kind === 'LASER' ? 30 : 22));
  b.w = V3(R(-150, 150), R(-80, 80), R(-150, 150));
  if (kind === 'LASER') { b.laser = {s:side, g1:Math.random() < 0.5 ? 0 : R(0, 3), g2:R(5, 20)}; b.w = V3(); }
  const L = b.laser || {s:0, g1:0, g2:0}, steps = 960;
  const ins = [kind, arena ? 1 : 0, wx, wz, wet, b.laser ? 1 : 0, L.s, L.g1, L.g2, b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, steps];
  const ev = [], all = [];
  for (let i = 0; i < steps; i++) {
    ev.length = 0; ballSubstep(b, SUB_DT, ev);
    for (const e of ev) all.push(i, EVT[e.type], e.f, e.x || 0, e.y || 0, e.z || 0, e.impact || 0);
  }
  line(ins, [b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, b.rolling, b.laser ? 1 : 0, all.length / 7].concat(all));
}
for (let i = 0; i < 150; i++) flightCase('FLIGHT', false);
for (let i = 0; i < 80; i++) flightCase('FLIGHT', true);
for (let i = 0; i < 40; i++) flightCase('LASER', false);
setArenaColliders([]);

for (let i = 0; i < 60; i++) {   // predictPath
  setWeather({wx:0, wz:0, wet:0});
  const b = makeBall();
  b.p = V3(R(-3, 3), R(0.4, 1.6), R(1, 7)); b.v = V3(R(-3, 3), R(-1, 6), -R(6, 20)); b.w = V3(R(-120, 120), R(-60, 60), R(-60, 60));
  const P = predictPath(b, 3);
  const last = P.pts[P.pts.length - 1];
  line(['PATH', b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, 3],
       [P.pts.length, last.t, last.x, last.y, last.z, P.bounces.length].concat(...P.bounces.map(q => [q.t, q.x, q.z]), P.net ? [1, P.net.t, P.net.x, P.net.y] : [0]));
}

for (let i = 0; i < 120; i++) {   // solveShot
  const wx = Math.random() < 0.3 ? R(-4, 4) : 0, wz = Math.random() < 0.3 ? R(-4, 4) : 0;
  setWeather({wx, wz, wet:0});
  const from = V3(R(-3, 3), R(0.3, 1.8), R(0.5, 7.5)), tgt = {x:R(-2.9, 2.9), z:-R(0.5, 6.6)};
  const T = R(0.5, 1.6), spin = V3(R(-150, 150), R(-80, 80), R(-60, 60)), margin = R(0.05, 0.5);
  const s = solveShot(from, tgt, T, spin, margin);
  line(['SOLVE', wx, wz, from.x, from.y, from.z, tgt.x, tgt.z, T, spin.x, spin.y, spin.z, margin],
       [s.v.x, s.v.y, s.v.z, s.tLand, s.netClear === Infinity ? 1e300 : s.netClear, s.err]);
}

// SWING: an athlete on the +z half plans a swing at an incoming ball, the paddle is swept every substep until it meets
// the ball (or the swing ends), and the contact becomes a shot (seeded random scatter)
const SHAPES = ['round', 'elongated', 'wide'], STK = {ground:0, volley:1, dink:2, overhead:3, serve:4};
for (let i = 0; i < 160; i++) {
  Math.random = MAIN_RNG;
  setWeather({wx:0, wz:0, wet:0}); setArenaColliders([]);
  const shape = Math.floor(Math.random() * 3), height = R(0.9, 1.1);
  const a = makeAthlete(0, {paddleShape:SHAPES[shape], height}, 0);
  a.pos = {x:R(-2.5, 2.5), z:R(1.5, 7)}; a.prev = {x:a.pos.x, z:a.pos.z};
  const b = makeBall();
  b.p = V3(R(-2.5, 2.5), R(0.5, 1.5), -R(3, 6.5));
  const land = {x:a.pos.x + R(-1.4, 1.4), z:a.pos.z - R(0.3, 3)}, spin0 = V3(R(-60, 60), R(-30, 30), R(-30, 30));
  const sol = solveShot(b.p, {x:clamp(land.x, -3, 3), z:clamp(land.z, 0.3, 6.6)}, R(0.7, 1.3), spin0, 0.1);
  b.v = sol.v; b.w = sol.w;
  if (Math.random() < 0.3) b.v = vscale(b.v, R(0.8, 1.15));   // some balls a little long / short (volleys, overheads)
  for (let k = 0, n = Math.floor(R(150, 420)); k < n; k++) ballSubstep(b, SUB_DT, []);   // the press comes at a random moment
  const bounces = b.p.z > 0 && b.v.y > 0 && b.p.y < 1.2 ? 1 : 0;
  const aim = {x:R(-2.8, 2.8), z:-R(1, 6.5)}, dive = Math.random() < 0.5, mustBounce = Math.random() < 0.3;
  const power = Math.random() < 0.3, curve = Math.random() < 0.25 ? (Math.random() < 0.5 ? -1 : 1) : 0;
  const human = Math.random() < 0.6, charge = human && Math.random() < 0.7 ? R(0, 1) : -1;
  const mods = {power, curve}; if (charge >= 0) mods.charge = charge;
  const scatter = R(0.4, 1.3), spow = R(0.7, 1);
  Clock.tickStart = 0; Clock.span = 0;
  const ins = ['SWING', shape, height, a.pos.x, a.pos.z, b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, bounces,
               aim.x, aim.z, dive, mustBounce, power, curve, charge, human, scatter, spow, 1000 + i, b.rolling, b.netCd];
  Math.random = mulberry32(1000 + i);   // the code under test draws from its own seeded generator from here on
  const sw = planSwing(a, 0, b, aim, bounces, mods, {dive, rules:{mustBounce}});
  a.swing = sw;
  const res = [STK[sw.type], sw.side, sw.C.x, sw.C.y, sw.C.z, sw.tw, sw.tc, sw.tEnd, sw.pressErr, sw.liftK, sw.mods.power, sw.dive ? 1 : 0];
  if (sw.dive) { const d = sw.dive; res.push(d.ts, d.tB, d.tl, d.tu, d.tDone, d.x1, d.z1, d.x2, d.z2, d.side); }
  for (const t of [sw.t0 + 0.01, sw.tw, (sw.tw + sw.tc) / 2, sw.tc, sw.tEnd, sw.tEnd + 0.15, sw.tEnd + 0.4]) {
    const P = paddlePose(a, t); res.push(P.P.x, P.P.y, P.P.z, P.n.x, P.n.y, P.n.z, P.tip.x, P.tip.y, P.tip.z);
  }
  let hit = null, t = 0;
  for (let k = 0; k < 600 && !hit; k++) {
    const p0 = vcopy(b.p); ballSubstep(b, SUB_DT, []);
    hit = sweepPaddle(a, sw, t, t + SUB_DT, p0, b.p); t += SUB_DT;
    if (hit) {
      const from = vlerp(p0, b.p, hit.f);
      res.push(1, k, hit.t, hit.f, hit.lx, hit.ly, hit.faceSide, hit.rim, hit.edge);
      const s = contactShot(a, sw, hit, from, aim, {human, scatter, power:spow});
      res.push(s.dtc, s.qT, s.sweet, s.power, s.v.x, s.v.y, s.v.z, s.w.x, s.w.y, s.w.z, s.target ? 1 : 0);
      if (s.target) res.push(s.target.x, s.target.z);
      res.push(['', 'weak', 'perfect', 'full'].indexOf(s.serveZone || ''), s.dive ? 1 : 0);
    }
  }
  if (!hit) res.push(0);
  res.push(Math.random());   // the generators must still agree after the shot's random draws
  line(ins, res);
}
Math.random = MAIN_RNG;

// MATCH: whole computer-vs-computer matches (each with its own seed); the C++ port must play the very same match
const DIFFS = ['easy', 'medium', 'hard', 'legend'], SIGIDS = ['super', 'freeze', 'feather', 'thunder', 'moon', 'banana'];
const EVTYPES = ['hit', 'swing', 'ball', 'rallyEnd', 'serveSetup', 'in', 'netcord', 'bodyhit', 'emote', 'sig', 'gameStart', 'gameOver'];
for (let i = 0; i < 24; i++) {
  Math.random = MAIN_RNG;
  const n = i % 4 === 3 ? 4 : 2, diff = i % 4, target = 3 + (i % 3), bestOf = i % 5 === 4 ? 3 : 1;
  const weather = i % 3 === 2 ? {wx:R(-3, 3), wz:R(-3, 3), wet:Math.random() < 0.5 ? 1 : 0} : {wx:0, wz:0, wet:0};
  const mini = i % 7 === 5 ? 1 : 0, rally = i % 6 === 1 ? 1 : 0;
  const looks = [], li = [];
  for (let k = 0; k < n; k++) {
    const shape = Math.floor(Math.random() * 3), height = R(0.9, 1.1), sig = Math.floor(Math.random() * 6);
    looks.push({paddleShape:SHAPES[shape], height, sig:SIGIDS[sig]}); li.push(shape, height, sig);
  }
  const seed = 5000 + i;
  Math.random = mulberry32(seed);
  const cfg = {diff:DIFFS[diff], target, bestOf, weather}; if (mini) cfg.mini = true; if (rally) cfg.rally = true;
  setArenaColliders([]);
  simInit(cfg, looks, looks.map(() => 'ai'));
  for (const a of Sim.players) a.sig = 0.98;   // signature moves come up early in the match
  const counts = EVTYPES.map(() => 0); let ticks = 0, rallies = 0, rallyT = 0, winHash = 0;
  while (Match.state !== 'over' && ticks < 120 * 900) {
    simTick(); ticks++;
    for (const e of Sim.events) {
      const k = EVTYPES.indexOf(e.type); if (k >= 0) counts[k]++;
      if (e.type === 'rallyEnd') { rallies++; rallyT += Sim.t; winHash = (winHash * 3 + e.winner + 1) % 1000000007; }
    }
    Sim.events.length = 0;
  }
  const res = [ticks, Sim.t, Match.score[0], Match.score[1], Match.games[0], Match.games[1], Sim.stats.hits, rallies, rallyT, winHash].concat(counts,
    [Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z], ...Sim.players.map(a => [a.pos.x, a.pos.z, a.sig]));
  line(['MATCH', seed, diff, target, bestOf, n, weather.wx, weather.wz, weather.wet, mini, rally].concat(li), res);
}
setCourtScale(1); setWeather({});
Math.random = MAIN_RNG;

// REMOTE: matches with online guests on this host (v1.8.9 lag compensation). A scripted guest moves itself (reports its
// position every 4 ticks), serves, and presses for the ball `lag` seconds late, stamped with the time it pressed: the
// host replays the swing from then (remoteSwing) and holds rally ends for the lag (Match.pend). No random draws.
function remoteBot(B, j) {
  const a = Sim.players[j], inp = Sim.inputs[j], sgn = a.side === 0 ? 1 : -1, st = Match.state;
  if (st === 'serve' || st === 'point' || st === 'over') {
    inp.pos = null; B.p = null; B.shot = -1;
    if (st === 'serve' && Match.serverIdx === j) {
      if (B.serveAt < 0) B.serveAt = Sim.t + 0.8;
      if (Sim.t >= B.serveAt) { inp.aim = {x:-Math.sign(a.pos.x || 1) * 1.6, z:-sgn * 4.8}; inp.swing = true; inp.swingT = null; B.serveAt = -1; }
    } else B.serveAt = -1;
    return;
  }
  if (!B.p) B.p = {x:a.pos.x, z:a.pos.z};
  let gx = B.p.x, gz = B.p.z;
  if (Match.lastHitter !== a.side && Match.lastHitter >= 0 && Sim.ball.active) {
    if (B.shot !== Match.shots) {   // a new ball coming: where to meet it
      B.shot = Match.shots; B.plan = null; B.pressed = false;
      const path = predictPath(Sim.ball, 3), need = st === 'serving' || Match.shots <= 1 ? 1 : 0;
      for (const q of path.pts) if (q.z * sgn > 0.3 && q.nb >= need && q.y > 0.4 && q.y < 1.4) { B.plan = {t:Sim.t + q.t, x:q.x, z:q.z}; break; }
    }
    if (B.plan) {
      gx = B.plan.x - sgn * 0.45; gz = B.plan.z + sgn * 0.35;
      if (!B.pressed && Sim.t >= B.plan.t - 0.3 + B.lag) { B.pressed = true; inp.swing = true; inp.swingT = B.plan.t - 0.3; inp.aim = {x:(B.shot % 3 - 1) * 1.8, z:-sgn * 5}; }
    }
  }
  const dx = gx - B.p.x, dz = gz - B.p.z, dl = Math.hypot(dx, dz), sp = Math.min(4.2, dl / TICK);
  B.v = dl > 1e-9 ? {x:dx / dl * sp, z:dz / dl * sp} : {x:0, z:0};
  B.p = {x:B.p.x + B.v.x * TICK, z:B.p.z + B.v.z * TICK};
  if (B.tick % 4 === 0) { inp.pos = {x:B.p.x, z:B.p.z}; inp.vel = {x:B.v.x, z:B.v.z}; inp.posT = Sim.t; }
  B.tick++;
}
for (let i = 0; i < 16; i++) {
  Math.random = MAIN_RNG;
  const n = i % 3 === 2 ? 4 : 2, diff = i % 4, target = 3 + (i % 3);
  const remote = n === 2 ? [1] : [[1, 3], [2], [1]][i % 3 === 2 ? (i >> 2) % 3 : 0];
  const lags = [R(0.05, 0.45), R(0.05, 0.45)];
  const looks = [], li = [];
  for (let k = 0; k < n; k++) {
    const shape = Math.floor(Math.random() * 3), height = R(0.9, 1.1), sig = Math.floor(Math.random() * 6);
    looks.push({paddleShape:SHAPES[shape], height, sig:SIGIDS[sig]}); li.push(shape, height, sig);
  }
  const seed = 7000 + i;
  Math.random = mulberry32(seed);
  setArenaColliders([]);
  const ctrl = looks.map((l, k) => remote.includes(k) ? 'remote' : 'ai');
  simInit({diff:DIFFS[diff], target, bestOf:1, weather:{wx:0, wz:0, wet:0}}, looks, ctrl);
  const bots = remote.map((j, r) => ({j, lag:lags[r], tick:0, serveAt:-1, shot:-1, p:null}));
  bots.forEach(B => { Sim.lagOf[B.j] = B.lag; }); Sim.remoteLag = Math.max(...bots.map(B => B.lag));
  const counts = EVTYPES.map(() => 0); let ticks = 0, rallies = 0, winHash = 0, pends = 0, hadPend = false, rhits = 0;
  while (Match.state !== 'over' && ticks < 120 * 600) {
    for (const B of bots) remoteBot(B, B.j);
    simTick(); ticks++;
    if (Match.pend && !hadPend) pends++; hadPend = !!Match.pend;
    for (const e of Sim.events) {
      const k = EVTYPES.indexOf(e.type); if (k >= 0) counts[k]++;
      if (e.type === 'hit' && remote.includes(e.idx)) rhits++;
      if (e.type === 'rallyEnd') { rallies++; winHash = (winHash * 3 + e.winner + 1) % 1000000007; }
    }
    Sim.events.length = 0;
  }
  const res = [ticks, Sim.t, Match.score[0], Match.score[1], Sim.stats.hits, rallies, winHash, pends, rhits].concat(counts,
    [Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z], ...Sim.players.map(a => [a.pos.x, a.pos.z, a.sig]));
  line(['REMOTE', seed, diff, target, n, remote.length].concat(remote, lags.slice(0, remote.length), li), res);
}
setCourtScale(1); setWeather({});
Math.random = MAIN_RNG;

for (let i = 0; i < 40; i++) {   // helpers: netTopAt, gauss / rand sequence via the shared generator
  const x = R(-4, 4); line(['NETTOP', x], [netTopAt(x)]);
}
print(out.join('\n'));
