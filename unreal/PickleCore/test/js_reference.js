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
Math.random = mulberry32(12345);
for (const f of ['vec', 'constants', 'physics']) load('src/core/' + f + '.js');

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

for (let i = 0; i < 40; i++) {   // helpers: netTopAt, gauss / rand sequence via the shared generator
  const x = R(-4, 4); line(['NETTOP', x], [netTopAt(x)]);
}
print(out.join('\n'));
