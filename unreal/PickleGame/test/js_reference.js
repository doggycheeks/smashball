// Writes reference cases from the browser game's own JavaScript for PickleGame (the C++ port) to replay.
// Run from the repo root:  jsc unreal/PickleGame/test/js_reference.js > <out file>     (test/run.sh does this)
// One JSON object per line: {k: case kind, in: inputs, out: what the JavaScript returned}. The C++ test runs the same
// inputs through PickleGame and compares the results value by value (same keys in the same order, numbers to ~1e-9).
function mulberry32(a) {   // same generator as PickleCore's include/pickle/random.h
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
Math.random = mulberry32(12345);
for (const f of ['constants', 'vec', 'physics', 'swing', 'rules', 'modes', 'ai', 'sim', 'ranking', 'packs', 'dynres']) load('src/core/' + f + '.js');

const RI = mulberry32(99);                     // the inputs' own generator
const R = (a, b) => a + RI() * (b - a), RInt = (a, b) => Math.floor(R(a, b + 1)), pick = arr => arr[Math.floor(RI() * arr.length)];
const chance = p => RI() < p;
const lines = [];
const emitCase = (k, inp, res) => lines.push(JSON.stringify({k, in:inp, out:res === undefined ? '__undefined__' : res}));
const wire = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));   // what survives a save file

// ---------------------------------------------------------------- JSON text + number formatting + JS coercions
const NUMS = [0, -0, 1, -1, 0.1, 0.2, 0.30000000000000004, 1 / 3, 2 / 3, 100, 1e21, 1e20, 123456789012345680000, 1.5e-7, 1e-6, 0.000001234,
  5e-324, 1.7976931348623157e308, 2 ** 53, 2 ** 53 + 2, -123.456, 4.35, 0.5, 1e300, 9.95, 299792458, 6.02214076e23];
for (let i = 0; i < 300; i++) {
  const e = RInt(-12, 25), m = R(-1, 1);
  NUMS.push(chance(0.3) ? Math.round(m * 10 ** Math.min(e, 15)) : m * 10 ** e);
}
emitCase('NUM', NUMS, NUMS.map(String));
const STRS = ['', 'a', 'Pickle King', 'tour:3', 'design:dots', '🥒 ROOKIE123', 'quote " back \\ slash', 'tab\tnew\nline', '\u0001\u001f', 'é ü ñ', '日本', '🚀'];
function rndVal(depth) {
  const r = RI();
  if (depth > 3 || r < 0.35) {
    const q = RI();
    return q < 0.1 ? null : q < 0.2 ? chance(0.5) : q < 0.6 ? pick(NUMS) : pick(STRS);
  }
  if (r < 0.65) { const a = []; for (let i = RInt(0, 4); i > 0; i--) a.push(rndVal(depth + 1)); return a; }
  const o = {}; for (let i = RInt(0, 5); i > 0; i--) o[pick(['elo', 'xp', 'name', 'items', 'b', 'packs', 'z', 'a1', 'tour:2'])] = rndVal(depth + 1); return o;
}
for (let i = 0; i < 150; i++) {
  const v = rndVal(0), text = JSON.stringify(v, null, chance(0.3) ? 2 : undefined);
  emitCase('JSON', text, JSON.stringify(JSON.parse(text)));
}
emitCase('JSONBAD', ['{', '[1,]', '{"a" 1}', 'tru', '01', '1.', '"\u0001"', '', ' ', '{"a":1}x', '"\\x"', '[1 2]', '-', '1e'], null);
const COERCE = [null, true, false, 0, 1, -2.7, 3.9, 4294967297, -4294967297, 2147483648, 1e21, '', ' 12 ', '0x1f', '1e3', '12px', 'abc', '-0',
  ' \n', 'Infinity', '.5', '5.', '+7', [], [5], [1, 2], {}, {a:1}, [null], ['7']];
emitCase('COERCE', COERCE, COERCE.map(v => [Number(v), v | 0, !!v, String(v)]));
emitCase('ASSIGN', [{a:1, b:{c:2}, d:'x'}, {b:3, e:[1], a:null}], Object.assign({a:1, b:{c:2}, d:'x'}, {b:3, e:[1], a:null}));

// ---------------------------------------------------------------- ranking.js
function messyNum(a, b) {
  const r = RI();
  return r < 0.1 ? undefined : r < 0.15 ? null : r < 0.2 ? String(Math.round(R(a, b))) : r < 0.23 ? 'abc' : r < 0.6 ? Math.round(R(a, b)) : R(a, b);
}
function messyRec() {
  if (chance(0.04)) return null;
  const p = {elo:messyNum(-50, 2100), rankedGames:messyNum(0, 30), rank:messyNum(-1, 8), shieldGames:messyNum(0, 4)};
  if (chance(0.5)) p.place = chance(0.15) ? null : {prior:messyNum(0, 1600), w:messyNum(0, 6), n:messyNum(0, 9), won:messyNum(0, 9), opp:messyNum(0, 9000)};
  if (chance(0.3)) p.xp = RInt(0, 9000);
  return wire(p);
}
function cleanRec() {   // a record as the game keeps it
  return wire(rankedRecord({elo:RInt(0, 1900), rankedGames:RInt(0, 40), rank:RInt(0, 6), shieldGames:RInt(0, 3)}));
}
function matchIn() {
  const o = {won:chance(0.5), oppElo:Math.round(R(100, 1900))};
  if (chance(0.3)) o.teamElo = Math.round(R(100, 1900));
  if (chance(0.5)) o.lossStreak = RInt(0, 6);
  if (chance(0.3)) o.firstWinToday = chance(0.5);
  return o;
}
for (let i = 0; i < 200; i++) { const p = messyRec(); emitCase('RANKREC', p, rankedRecord(p)); }
for (let i = 0; i < 300; i++) { const p = chance(0.5) ? messyRec() : cleanRec(), o = matchIn(); emitCase('APPLY', [p, o], applyMatchResult(p, o)); }
for (let c = 0; c < 12; c++) {   // careers: one player through many ranked games (the record saved between games)
  let p = chance(0.5) ? null : cleanRec(); const skill = R(300, 1800);
  for (let g = 0; g < 40; g++) {
    const opp = Math.round(R(skill - 300, skill + 300)), o = {won:RI() < calcExpected(skill, opp), oppElo:opp, lossStreak:RInt(0, 4), firstWinToday:chance(0.2)};
    const res = applyMatchResult(p, o); emitCase('APPLY', [p, o], res); p = wire(res.player);
  }
}
for (let i = 0; i < 150; i++) {
  const p = chance(0.5) ? messyRec() : cleanRec(), r = rankedRecord(p);
  emitCase('STRENGTH', p, [rankedStrength(p), inPlacement(p), placementEstimate(r.place), kFactor(r), getRank(r.elo), rankIndexOf(r.elo), clampRank(p && p.rank)]);
}
for (let i = 0; i < 60; i++) {
  const players = []; for (let n = RInt(0, 7); n > 0; n--) players.push(chance(0.1) ? null : {name:pick(['Ann', 'bob', 'Zed', 'Ann', '🥒', 'Émile', '']), elo:chance(0.2) ? RInt(900, 1100) : RInt(0, 2200)});
  emitCase('KING', players, getPickleKing(players));
}
for (let i = 0; i < 120; i++) {
  const ms = Math.floor(R(Date.UTC(1971, 0, 1), Date.UTC(2099, 11, 31))) + (chance(0.2) ? 0 : 0), d = new Date(ms), id = seasonId(d);
  emitCase('SEASON', ms, [id, seasonName(id), seasonEnds(d).getTime()]);
}
for (const id of ['2026-12', '2027-01', '1999-7', 'x-3', '2026-13', '2026', '2026-12-05', '-4']) emitCase('SEASONNAME', id, seasonName(id));
for (let i = 0; i < 100; i++) { const p = chance(0.5) ? messyRec() : cleanRec(); emitCase('SEASONRESET', p, seasonReset(p)); }
for (let i = 0; i < 80; i++) {
  const id = pick(['gold', 'platinum', 'diamond', 'ruby', 'champion', 'nope']), pk = messyNum(-1, 8), elo = R(-100, 2000), k = pick([16, 24, 40]), e = RI();
  emitCase('MISC', [id, pk === undefined ? null : pk, elo, k, e], [rankPaddleOpen(id, pk === undefined ? null : pk), rankedCpuDiff(elo), calcExpected(elo, 900), winValue(k, e)]);
}

// ---------------------------------------------------------------- packs.js
for (let c = 0; c < 20; c++) {
  const prof = wire(chance(0.3) ? {} : {packWins:messyNum(0, 9), packs:chance(0.3) ? undefined : {gold:RInt(0, 2)}, xp:RInt(0, 5000)}) || {};
  const steps = [];
  for (let g = 0; g < 30; g++) {
    const won = chance(0.6), rankIdx = RInt(0, 6), placement = chance(0.1), before = wire(prof);
    const t = packOnRankedResult(prof, won, rankIdx, placement);
    steps.push([before, won, rankIdx, placement, t, wire(prof)]);
  }
  emitCase('PACKRES', steps.map(s => s.slice(0, 4)), steps.map(s => [s[4], s[5]]));
}
const ALL_IDS = PACK_ITEMS.map(x => x[0]);
function ownedSet() { const o = {}; const n = pick([0, 0, 5, 20, 40, ALL_IDS.length]); for (let i = 0; i < n; i++) o[pick(ALL_IDS)] = chance(0.95) ? true : pick([false, 1, 0, 'yes']); return o; }
for (let i = 0; i < 200; i++) {
  const tier = pick(PACK_TIERS.concat(['nope'])), owned = ownedSet(), seed = RInt(1, 1e9);
  emitCase('ROLL', [tier, owned, seed], rollPack(tier, owned, mulberry32(seed)));
}
for (let c = 0; c < 30; c++) {
  const prof = wire({xp:chance(0.2) ? undefined : RInt(0, 9000), packs:{gold:RInt(0, 3), champion:RInt(0, 2), ruby:'2'}, items:chance(0.3) ? undefined : ownedSet(), packsOpened:messyNum(0, 9)});
  const seed = RInt(1, 1e9), rng = mulberry32(seed), opened = [];
  const tiers = []; for (let k = 0; k < 6; k++) tiers.push(pick(['gold', 'champion', 'ruby', 'diamond']));
  const p0 = wire(prof);
  for (const t of tiers) opened.push(openPack(prof, t, rng));
  emitCase('OPEN', [p0, tiers, seed], [opened, prof]);
}
emitCase('PACKTIER', [-1, 0, 1, 2, 3, 4, 5, 6, 7], [-1, 0, 1, 2, 3, 4, 5, 6, 7].map(packTierOf));

// ---------------------------------------------------------------- dynres.js
for (let c = 0; c < 40; c++) {
  const st = dynresNew(), frames = [], res = [];
  const base = pick([1 / 60, 1 / 120, 1 / 144, 1 / 30, 1 / 75]), load = R(0.2, 1.8), gpuOn = chance(0.6);
  for (let i = 0; i < 1500; i++) {
    const slow = Math.sin(i / 200) > 0.3 ? load : 0.5;
    const dt = chance(0.004) ? R(0.09, 0.4) : chance(0.002) ? 0 : base * (chance(slow > 1 ? 0.5 : 0.05) ? 2 : 1) * R(0.97, 1.03);
    const f = {dt, workMs:base * 1000 * slow * R(0.6, 1.1), gpuMs:gpuOn ? base * 1000 * slow * R(0.5, 1.2) : null};
    frames.push([f.dt, f.workMs, f.gpuMs]);
    const ch = dynresUpdate(st, f); res.push([ch, st.scale, st.refresh, st.hold, st.lastUp, st.overT, st.underT]);
  }
  emitCase('DYNRES', frames, res);
}

// ---------------------------------------------------------------- modes.js: Survival's ladder
const surv = [];
for (let r = -1; r <= 26; r++) { const id = survivalDiff(r), d = DIFF[id]; surv.push([id, d.speed, d.react, d.mistime, d.mishit, d.miss, d.iq, d.dive, d.lunge, d.sigGain]); }
emitCase('SURV', [], surv);

print(lines.join('\n'));
