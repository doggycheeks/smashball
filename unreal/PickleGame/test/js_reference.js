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
// three.js (THREE.Color for skin tones) runs in jsc with a few browser names stubbed
var window = globalThis, self = globalThis, navigator = {userAgent:''};
var URL = function (u) { this.href = String(u); };
load('src/vendor/three.bundle.js');
for (const f of ['constants', 'vec', 'physics', 'swing', 'rules', 'modes', 'ai', 'sim', 'ranking', 'packs', 'shop', 'dynres', 'aura']) load('src/core/' + f + '.js');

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

// ---------------------------------------------------------------- shop.js (v2.25 coins + item shop)
const SHOP_DAYS = ['2026-12-9', '2026-12-10', '2026-12-31', '2027-1-1', '2027-2-28', '2030-6-15', '', 'x'];
const DIFFS = ['easy', 'medium', 'hard', 'legend', 'surv3', 'surv20', 'nope', 'constructor', '', 'toString'];
for (let i = 0; i < 300; i++) {
  const m = {};
  for (const [k, vals] of [['won', [true, false, 1, 0, 'yes', null]], ['mode', ['single', 'host', 'guest', 'local', 'tutorial', 'watch', 'x']],
    ['kind', ['casual', 'ranked', 'career', 'local', '']], ['practice', [false, true, 0, 1, null]], ['hacked', [false, true, 0, 1]],
    ['humanOpp', [false, true, 0, 1]], ['diff', DIFFS.concat([null, 5])]]) if (chance(0.9)) m[k] = pick(vals);
  emitCase('COINS', m, coinsForMatch(m));
}
emitCase('COINS0', null, [coinsForMatch(null), coinsForMatch(undefined), coinsForMatch({})]);
for (let i = 0; i < 200; i++) { const day = chance(0.7) ? '2027-' + RInt(1, 12) + '-' + RInt(1, 28) : pick(SHOP_DAYS), owned = ownedSet(); emitCase('DEALS', [day, owned], dailyDeals(day, owned)); }
{ const all = {}; for (const x of PACK_ITEMS) all[x[0]] = true; emitCase('DEALS', ['2026-12-9', all], dailyDeals('2026-12-9', all)); }
const ALL_SHOP = PACK_ITEMS.map(x => x[0]).concat(['design:hoops', 'head:crown', 'nope', '', 'paddleFinish:gold']);
emitCase('PRICE', ALL_SHOP, ALL_SHOP.map(id => [shopPrice(id, []), shopPrice(id, [id]), shopPrice(id, 'notArray'), shopPrice(id, null)]));
for (let c = 0; c < 40; c++) {
  const prof = wire(chance(0.2) ? {} : {coins:messyNum(0, 3000), coinsTotal:messyNum(0, 3000), dailyDay:chance(0.3) ? pick(SHOP_DAYS) : undefined,
    coinGift:chance(0.3) ? pick([true, false, 1]) : undefined, bought:messyNum(0, 9), items:chance(0.2) ? undefined : ownedSet(),
    dealsDay:chance(0.3) ? pick(SHOP_DAYS) : undefined, dealIds:chance(0.3) ? pick([[], 'x', ['design:dots'], null]) : undefined}) || {};
  const p0 = wire(prof), steps = [];
  for (let g = 0; g < 20; g++) {
    const op = pick(['daily', 'starter', 'deals', 'buy', 'buy', 'buy', 'add']), day = pick(SHOP_DAYS.slice(0, 4));
    let arg = null, res;
    if (op === 'daily') res = claimDaily(prof, day);
    else if (op === 'starter') res = coinStarter(prof);
    else if (op === 'deals') res = shopDeals(prof, day).slice();
    else if (op === 'add') { arg = pick([0, -5, 12.7, '30', 'abc', 100]); addCoins(prof, arg); res = null; }
    else { arg = chance(0.5) && Array.isArray(prof.dealIds) && prof.dealIds.length ? pick(prof.dealIds) : pick(ALL_SHOP); res = buyItem(prof, arg, day); }
    steps.push([op, day, arg, res, wire(prof)]);
  }
  emitCase('SHOPFLOW', [p0, steps.map(s => [s[0], s[1], s[2]])], steps.map(s => [s[3], s[4]]));
}
for (let i = 0; i < 100; i++) {
  const mk = () => chance(0.1) ? (chance(0.5) ? null : undefined) : {xp:messyNum(0, 50), coinsTotal:messyNum(0, 50), items:chance(0.3) ? undefined : ownedSet()};
  const a = wire(mk()), b = chance(0.2) ? wire(a) : wire(mk());
  emitCase('AHEAD', [a === undefined ? null : a, b === undefined ? null : b], profAhead(a === undefined ? null : a, b === undefined ? null : b));
}
for (let i = 0; i < 100; i++) {
  const n = pick([2, 4]), humans = [], sides = [];
  for (let k = 0; k < n; k++) { humans.push(pick([true, false, 1, 0, null])); sides.push(n === 2 ? k : k % 2); }
  const mode = pick(['single', 'host', 'guest', 'local']), kind = pick(['casual', 'ranked', 'career']), diff = pick(DIFFS.slice(0, 7));
  const prac = pick([false, true, 0, 1]), hack = pick([false, true, 0]), mySide = pick([0, 1]);
  emitCase('COININPUT', [mode, kind, prac, hack, diff, humans, sides, mySide], coinsMatchInput(mode, kind, prac, hack, diff, humans, sides, mySide));
}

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

// ---------------------------------------------------------------- aura.js (v2.25): the height limit's easing
{ const STATES = ['serve', 'serving', 'rally', 'point', 'over', 'drill', 'menu', '', null];
  for (let c = 0; c < 30; c++) {
    const H0 = c % 5 === 0 ? null : R(0.5, 2.5), steps = [], res = []; let H = H0;
    for (let i = 0; i < 120; i++) { const st = pick(STATES), dt = chance(0.05) ? R(-0.1, 0.6) : R(0, 0.05); steps.push([st, dt]); H = auraStep(H, st, dt); res.push(H); }
    emitCase('AURA', [H0, steps], [AURA_LOW, AURA_HIGH, AURA_EASE, AURA_R, AURA_IDS, STATES.map(auraLowState), res]);
  }
}

// ---------------------------------------------------------------- modes.js: Survival's ladder
const surv = [];
for (let r = -1; r <= 26; r++) { const id = survivalDiff(r), d = DIFF[id]; surv.push([id, d.speed, d.react, d.mistime, d.mishit, d.miss, d.iq, d.dive, d.lunge, d.sigGain]); }
emitCase('SURV', [], surv);

// ---------------------------------------------------------------- settings.js, profile.js, career.js
// They run in their own scope with a fake localStorage (each LOAD case = a fresh start of the game).
const UI_SRC = ['src/settings.js', 'src/ui/profile.js', 'src/ui/career.js'].map(f => readFile(f)).join('\n');
function boot(settingsText, progText, seed) {
  const store = {};
  if (settingsText !== null) store['pb3d-settings'] = settingsText;
  if (progText !== null) store['pb3d-progress'] = progText;
  const ls = {getItem:k => (k in store ? store[k] : null), setItem:(k, v) => { store[k] = String(v); }};
  const M = Object.create(Math); M.random = mulberry32(seed);
  const sim = {cfg:{diff:'medium'}}, game = {lastOpts:null};
  const anyEl = new Proxy(function () {}, {get:(t, k) => k === Symbol.toPrimitive ? () => '' : anyEl, set:() => true, apply:() => anyEl});
  const doc = {getElementById:() => anyEl};   // profile.js draws its card / wires a button at load: any element, any property
  const f = new Function('document', 'localStorage', 'Math', 'Sim', 'Game', 'Cloud', 'renderProfileCard', 'GAME_VERSION', 'cloudName', UI_SRC +
    '\nreturn {S:() => S, setS:fn => fn(S), progMerge, save, skinFromT, aiLookFor, levelOf, xpStep, devHash, titleOpen, titleName, TITLES,' +
    ' packColors, profileMatchEnd, profileStatsAdd, TOURS, careerWon, tourDone, tourOpen, tourNext, careerColors, careerOpts, careerMatchEnd};');
  const api = f(doc, ls, M, sim, game, {user:null}, () => {}, '9.9.9', () => 'PLAYER');   // (the profile card is drawn into the stub; its name is the account's)
  api.store = store; api.sim = sim; api.game = game;
  return api;
}
const A = boot(null, null, 1);

const ts = []; for (let i = 0; i <= 100; i++) ts.push(i / 100); for (let i = 0; i < 60; i++) ts.push(R(-0.3, 1.3));
emitCase('SKIN', ts, ts.map(A.skinFromT));

const NAMES = ['Dink Dawson', 'Sandy Shores', 'Coral', 'The Pickle King', 'Kitchen Kev', '', 'a', 'Ana Ñ', '🥒 Pickle', '日本の選手', 'ROOKIE123', 'x'.repeat(40)];
for (let i = 0; i < 120; i++) {
  let n = ''; for (let k = RInt(1, 14); k > 0; k--) n += chance(0.08) ? pick(['🚀', 'é', '日', ' ', '·']) : String.fromCharCode(RInt(32, 126));
  NAMES.push(n);
}
for (const n of NAMES) {
  const shirt = pick(['', '', '#123456', '#ff7a3d', '#ABCDEF']), shorts = pick(['', '#111827', '#00ff00']);
  emitCase('AILOOK', [n, shirt, shorts], A.aiLookFor(n, shirt, shorts));
}

// a save file as old / new / damaged versions of the game might have left it
const LOOKKEYS = Object.keys(A.S()).filter(k => !['prof', 'career', 'p2'].includes(k));
function rndProf() {
  const p = {};
  for (const k of ['xp', 'played', 'won', 'elo', 'rankedGames', 'hits', 'streak', 'bestElo', 'perf', 'dives', 'sigs', 'dblWins', 'legendWins', 'packs', 'seasons', 'newField'])
    if (chance(0.45)) p[k] = k === 'packs' || k === 'seasons' ? {gold:RInt(0, 3)} : chance(0.85) ? RInt(0, 3000) : pick([null, 'abc', '75', true, -0]);
  return p;
}
const CKEYS = []; for (const T of A.TOURS) T.matches.forEach((m, i) => CKEYS.push(T.id + ':' + i));
function rndCareer() {
  const c = {};
  if (chance(0.8)) c.done = CKEYS.filter(() => chance(0.4)).concat(chance(0.1) ? ['old:9'] : []);
  else if (chance(0.5)) c.done = pick([null, 5, 'abc']);
  if (chance(0.8)) c.trophies = A.TOURS.map(T => T.id).filter(() => chance(0.4));
  if (chance(0.3)) c.cur = pick([null, [1, 2], 'x']);
  return c;
}
function rndSave() {
  const o = {};
  for (const k of LOOKKEYS) if (chance(0.25)) o[k] = chance(0.6) ? A.S()[k] : rndVal(2);
  for (const k of ['meter', 'meterV22', 'weather', 'mapRandomV155', 'extraKey']) if (chance(0.3)) o[k] = pick([0, 1, 'on', null, true]);
  if (chance(0.4)) o.quality = pick(['ultra', 'high', 'low', 5]);
  if (chance(0.5)) o.guestName = pick(['', 'ROOKIE555', null, 'Ann', 0]);
  if (chance(0.7)) o.prof = chance(0.9) ? rndProf() : pick([null, 0, true]);
  if (chance(0.6)) o.career = chance(0.9) ? rndCareer() : pick([null, 0]);
  if (chance(0.5)) o.p2 = chance(0.8) ? {shirt:'#010203', hair:pick(['bun', 'long']), extra:1} : pick([null, 7, false]);
  return o;
}
function rndProg() {
  const r = RI();
  if (r < 0.1) return null;
  if (r < 0.18) return pick(['', 'not json', 'null', '5', 'true', '{}']);
  const o = {};
  if (chance(0.8)) o.prof = chance(0.9) ? Object.assign(rndProf(), {xp:RInt(0, 3000)}) : pick([0, null, 5]);
  if (chance(0.8)) o.career = chance(0.9) ? rndCareer() : pick([0, null]);
  o.v = '2.20.0';
  return JSON.stringify(o);
}
for (let i = 0; i < 400; i++) {
  const r = RI();
  const st = r < 0.08 ? null : r < 0.16 ? pick(['', '{broken', 'null', '5', 'true', '{}']) : JSON.stringify(rndSave());
  const pt = rndProg(), seed = RInt(1, 1e9);
  const B = boot(st, pt, seed); B.save();
  emitCase('LOAD', [st, pt, seed], [B.S(), B.store['pb3d-progress']]);
}

const XPS = [0, 1, 299, 300, 699, 700, 1199, 1200, 6300, 1e5, -5, 0.5, 2999.99];
for (let i = 0; i < 60; i++) XPS.push(R(0, 30000));
emitCase('LEVEL', XPS, XPS.map(A.levelOf));
const HS = ['', 'a', 'abc', '00000000-0000-0000-0000-000000000000', '🥒', 'é', '日本'];
for (let i = 0; i < 80; i++) { let s = ''; for (let k = RInt(0, 40); k > 0; k--) s += chance(0.05) ? '🚀' : '0123456789abcdef-'[RInt(0, 16)]; HS.push(s); }
emitCase('DEVHASH', HS, HS.map(s => A.devHash(s)));

const TIDS = A.TITLES.map(t => t[0]).concat(['nope', '']);
for (let i = 0; i < 120; i++) {
  const p = rndProf(), c = rndCareer();
  if (!Array.isArray(c.trophies)) c.trophies = [];
  A.setS(S => { S.prof = p; S.career = c; });
  emitCase('TITLES', [p, c], [TIDS.map(A.titleOpen), TIDS.map(A.titleName), A.packColors(true), A.packColors(false)]);
}

for (let n = 0; n < 40; n++) {
  const p = Object.assign(JSON.parse(JSON.stringify(A.S().prof)), rndProf()), steps = [], outs = [];
  p.xp = RInt(0, 9000); const p0 = wire(p);   // (a text xp would be joined onto as text in the browser game: '75' + 85 = '7585')
  A.setS(S => { S.prof = p; });
  for (let k = 0; k < 8; k++) {
    const st = [chance(0.5), pick([0, 5, 11, 13, 40, -3, 7.8, null]), pick(['casual', 'ranked', 'career', 'local', 'mode']), pick(['easy', 'medium', 'hard', 'legend', 'surv12'])];
    A.sim.cfg.diff = st[3]; steps.push(st);
    outs.push([A.profileMatchEnd(st[0], st[1], st[2]), wire(A.S().prof)]);
  }
  emitCase('MATCHEND', [p0, steps], outs);
}

for (let n = 0; n < 150; n++) {
  const p = chance(0.7) ? Object.assign(JSON.parse(JSON.stringify(A.S().prof)), rndProf()) : rndProf();
  const v = () => pick([0, 1, 7, 25, 3.5, -2, null, '4', 'x', 5000]);
  const my = chance(0.85) ? {hits:v(), perfect:v(), won:v(), lost:v(), longest:v(), best:v()} : null;
  const args = [chance(0.5), my, v(), v(), v()];
  const before = wire(p);
  A.setS(S => { S.prof = p; }); A.profileStatsAdd(...args);
  emitCase('STATSADD', [before, args], wire(A.S().prof));
}

for (let n = 0; n < 80; n++) {
  const c = rndCareer(); if (!Array.isArray(c.done)) c.done = []; if (!Array.isArray(c.trophies)) c.trophies = [];
  A.setS(S => { S.career = c; });
  const q = A.TOURS.map((T, t) => [A.tourDone(t), A.tourOpen(t), A.tourNext(t), T.matches.map((m, i) => A.careerWon(t, i))]);
  emitCase('CAREERQ', c, [q, A.careerColors('paddle'), A.careerColors('cloth')]);
}
A.TOURS.forEach((T, t) => T.matches.forEach((m, i) => {
  const shirt = pick(['', '#2a9d8f', '#ff0000']), shorts = pick(['', '#264653']);
  A.setS(S => { S.shirt = shirt; S.shorts = shorts; });
  emitCase('CAREEROPTS', [t, i, shirt, shorts], A.careerOpts(t, i));
}));
for (let n = 0; n < 60; n++) {
  const c = rndCareer(); if (!Array.isArray(c.done)) c.done = []; if (!Array.isArray(c.trophies)) c.trophies = [];
  const before = wire(c), steps = [], outs = [];
  A.setS(S => { S.career = c; });
  for (let k = 0; k < 12; k++) {
    const t = RInt(0, 4), i = RInt(0, 2), won = chance(0.7), none = chance(0.08);
    steps.push([none ? null : {t, i}, won]);
    A.game.lastOpts = none ? {} : {career:{t, i}};
    outs.push([A.careerMatchEnd(won), wire(A.S().career)]);
  }
  emitCase('CAREEREND', [before, steps], outs);
}

// ---------------------------------------------------------------- the camera director (fx.js / replay.js)
// The three camera functions are lifted out of their files (the rest of those files builds the scene).
function slice(file, from, to) { const t = readFile(file), a = t.indexOf(from), b = to ? t.indexOf(to, a) : t.length; if (a < 0 || b < 0) throw new Error('slice ' + file); return t.slice(a, b); }
const CAM_SRC = slice('src/render/fx.js', '// ---- camera director', '// ======================= VFX') +
  slice('src/render/replay.js', '// broadcast replay camera', null);
function camRig(seed) {
  const env = {Sim:{players:[], ball:{p:{x:0, y:0, z:0}}}, Match:{state:'serve', shots:0}, FX:{shake:0, finale:null, intro:null, replay:null},
    S:{camDist:1, cine:'on', rallyCam:'on'}, local:[0], now:0};
  const M = Object.create(Math); M.random = mulberry32(seed);
  const f = new Function('Sim', 'Match', 'FX', 'S', 'localSides', 'performance', 'Math', CAM_SRC + '\nreturn directCamera;');
  env.direct = f(env.Sim, env.Match, env.FX, env.S, () => env.local, {now:() => env.now}, M);
  return env;
}
for (let n = 0; n < 40; n++) {
  const seed = RInt(1, 1e9), E = camRig(seed), dbl = chance(0.4), np = dbl ? 4 : 2;
  const cam = new THREE.PerspectiveCamera(50, 1.6, 0.1, 300);
  let look = null; const lookAt = cam.lookAt.bind(cam); cam.lookAt = v => { look = v.clone(); lookAt(v); };
  const side = RInt(0, 1), idxs = dbl && chance(0.5) ? [side, side + 2] : chance(0.8) ? [side] : undefined;
  const pl = []; for (let i = 0; i < np; i++) { const sd = i % 2, sg = sd === 0 ? 1 : -1; pl.push({x:R(-3, 3), z:sg * R(1, 8), alt:0, side:sd, facing:-sg}); }
  E.local = idxs || [side];
  const cfg = {camDist:pick([1, 0.6, 1.3, 2, 0]), split:chance(0.15), side, idxs, local:E.local}, frames = [], outs = [];
  let intro = chance(0.3) ? 0 : -1, finale = null, replay = null, shots = 0, shake = 0, state = 'serve', rallyCam = chance(0.85) ? 'on' : 'off', cine = chance(0.85) ? 'on' : 'off';
  for (let k = 0; k < 260; k++) {
    const dt = pick([1 / 60, 1 / 60, 1 / 30, 1 / 144, 0.05]);
    for (const p of pl) { p.x += R(-0.08, 0.08); p.z += R(-0.08, 0.08); if (chance(0.01)) p.alt = chance(0.5) ? R(0, 2) : 0; }
    if (intro >= 0) { intro += dt; if (intro > 3 || chance(0.005)) intro = -1; }
    if (k === 60 && chance(0.6)) state = 'rally';
    if (state === 'rally' && chance(0.08)) shots++;
    if (chance(0.01)) { state = 'serve'; shots = 0; }
    if (!finale && k > 150 && chance(0.02)) finale = {winner:RInt(0, 1)};
    if (!replay && chance(0.004)) replay = {t:0}; if (replay) { replay.t += dt; if (replay.t > 3) replay = null; }
    if (chance(0.03)) shake = R(0, 0.08); shake = Math.max(0, shake - dt * 0.15);
    const ball = {x:R(-3, 3), y:R(0, 3), z:R(-7, 7)};
    // the frame as the C++ test gets it
    const fr = {dt, pl:pl.map(p => [p.x, p.z, p.alt, p.side, p.facing]), intro:intro >= 0 ? [RInt(0, np - 1), intro] : null,
      finale:finale ? finale.winner : null, replay:replay ? [replay.t, ball.x, ball.y, ball.z] : null, rallyCam, cine, state, shots, shake};
    if (fr.intro) fr.intro[0] = 0;
    frames.push(fr);
    // ... and the same frame set up for the browser code
    E.Sim.players = pl.map((p, i) => ({idx:i, side:p.side, pos:{x:p.x, z:p.z}, alt:p.alt, facing:p.facing}));
    E.Sim.ball.p = ball; E.Match.state = state; E.Match.shots = shots; E.FX.shake = shake;
    E.S.camDist = cfg.camDist; E.S.cine = cine; E.S.rallyCam = rallyCam;
    E.FX.intro = fr.intro ? {idx:fr.intro[0], t0:0} : null; E.now = fr.intro ? intro * 1000 : 0;
    if (finale && !E.FX.finale) E.FX.finale = {winner:finale.winner, t:0, a0:finale.winner === 1 ? Math.PI * 0.8 : -Math.PI * 0.2};
    E.FX.replay = replay ? {t:replay.t} : null;
    look = null;
    E.direct(cam, {side, idxs}, dt, cfg.split);
    outs.push([cam.position.x, cam.position.y, cam.position.z, look.x, look.y, look.z, cam.fov]);
  }
  emitCase('CAMERA', [seed, cfg, frames], outs);
}

// ---------------------------------------------------------------- the match flow (main.js: events, results card, intros)
// handleEvents / gameOver / the intros are lifted out of main.js and run with settings / profile / career / ranked in one
// scope. Everything they call that draws or plays sound is a stub that records what it was asked to show.
const FLOW_SRC = readFile('src/settings.js') + '\n' + readFile('src/ui/ranked.js') + '\n' + readFile('src/ui/profile.js') + '\n' + readFile('src/ui/career.js') + '\n' +   // (ranked.js first: profile.js draws its card at load)
  slice('src/ui/packs.js', 'const tierName', '\nconst ') + '\n' +
  slice('src/ui/packs.js', 'function packsAfterRanked', 'function packsTotal') + slice('src/render/fx.js', 'function fxHit(info)', 'function fxUpdate') +
  slice('src/main.js', '// ---------- sim events -> UI', '// ---------- cameras + drawing') + slice('src/main.js', 'function introStart()', 'function quitToMenu()') +
  slice('src/main.js', 'function gameOver(w)', 'function togglePause()');
const FIXED_NOW = Date.UTC(2026, 11, 8, 15, 0, 0);
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(FIXED_NOW); } static now() { return FIXED_NOW; } }
const TODAY = (d => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate())(new FakeDate());
const strip = h => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
function flowRig(save, game, looks) {
  const rec = {callouts:[], reacts:[], emotes:[], winFx:[], split:[], trail:[], pops:[], record:0};
  const els = {};
  const el = id => els[id] || (els[id] = {id, style:{}, textContent:'', innerHTML:'', disabled:false, addEventListener() {}, offsetWidth:0,
    classList:{_:{}, add(c) { this._[c] = true; }, remove(c) { delete this._[c]; }, contains(c) { return !!this._[c]; },
      toggle(c, on) { if (on === undefined) on = !this._[c]; if (on) this._[c] = true; else delete this._[c]; return on; }}});
  const store = {'pb3d-settings':JSON.stringify(save)};
  const ls = {getItem:k => (k in store ? store[k] : null), setItem:(k, v) => { store[k] = String(v); }};
  const FX = {trail:[], shake:0, squash:0, slowmo:1, finale:null, matchPoint:false};
  const Visual = {rigs:looks.map((l, i) => ({look:l, react(c) { rec.reacts.push([i, c]); }, splitStep() { rec.split.push(i); }}))};
  const env = {document:{getElementById:el}, localStorage:ls, Game:game, FX, Visual, Net:{peerElo:game.peerElo}, Lobby:{people:game.people, auto:game.lobbyAuto, host:game.lobbyHost},
    callout:(t, sb, k) => rec.callouts.push([t, sb, k]), hudEmote:(i, t) => rec.emotes.push([i, t]), cosWinFx:(i, st) => rec.winFx.push([i, st]),
    cosTrailFrom:i => rec.trail.push(i), hudHitResult:i => rec.pops.push(i), netHostEvents() {}, audioOnEvent() {}, replayOnEvent() {},
    modesOnEvent:undefined, watchEvents:undefined, Watch:{viewers:{size:0}}, tutorialEvent() {}, fxBounce() {}, debugOnHit() {}, mapOnPoint() {},
    modesGameOver:undefined, cloudRecordMatch:() => { rec.record++; }, localSides:() => game.local, setTimeout() {}, rankIcon:() => '',
    performance:{now:() => 0}, cloudName:() => game.accountName || '', cloudQueueSave:undefined, GAME_VERSION:'9.9.9', Cloud:{user:null},
    guestReady() {}, HUD:{hintT:0}, Date:FakeDate, Math:Object.assign(Object.create(Math), {random:mulberry32(7)})};
  const scope = new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k]});
  const f = new Function('scope', 'with (scope) {\n' + FLOW_SRC + '\nreturn {handleEvents, gameOver, introStart, introUpdate, S:() => S};\n}');
  const api = f(scope); api.rec = rec; api.els = els; api.FX = FX;
  return api;
}
const NAMESETS = [['You', 'CPU'], ['You', 'Dink Dawson'], ['Your team', 'The Tide Twins'], ['P1', 'P2'], ['Ann', 'Bo']];
for (let n = 0; n < 36; n++) {
  const np = chance(0.35) ? 4 : 2, diff = pick(['easy', 'medium', 'hard', 'legend']), target = RInt(3, 5), bestOf = chance(0.2) ? 3 : 1;
  const mode = pick(['single', 'single', 'single', 'local', 'host', 'watch']);
  const kind = mode === 'local' ? 'local' : mode === 'watch' ? 'casual' : pick(['casual', 'ranked', 'ranked', 'career']);
  const names = pick(NAMESETS), looks = [];
  for (let i = 0; i < np; i++) {
    const l = A.aiLookFor(pick(['Kai', 'Nalu', 'Coral', 'Reef', 'Iron Ivy', 'Zed']) + i, '', '');
    if (chance(0.4)) l.celeb = pick(['jump', 'flex', 'point', 'nope']);
    if (chance(0.3)) l.winFx = pick(['confetti', 'fireworks']);
    if (chance(0.3)) l.emotes = pick([['cool', 'wow', 'skull', 'rocket'], ['x'], 'bad']);
    if (chance(0.3)) l.nick = pick(['', '  Ace  ', 'Zap']);
    if (chance(0.3)) l.title = pick(['gold', 'dev', 'rookie', 'champ', '']);
    if (chance(0.3)) l.phrase = pick(['', 'Bring it.']);
    looks.push(l);
  }
  const local = mode === 'local' ? (np === 4 ? [0, 2] : [0, 1]) : mode === 'watch' ? [RInt(0, np - 1)] : [0];
  const ctrl = looks.map((l, i) => mode === 'local' ? (i % 2 === 0 || np === 2 ? 'human' : 'ai') : i === 0 ? (mode === 'watch' ? 'remote' : 'human') : mode === 'host' && i === 1 ? 'remote' : 'ai');
  const lobby = mode === 'host' && chance(0.5);
  const tI = RInt(0, 4), career = kind === 'career' ? {t:tI, i:RInt(0, 2)} : undefined;
  const game = {mode, kind, names, pnames:chance(0.5) ? looks.map((l, i) => pick(['', 'Pat', 'Lee'])) : undefined, local, localSide:0,
    lobby, lobbyAuto:lobby && chance(0.5), lobbyHost:lobby && chance(0.5), lobbyElos:lobby && kind === 'ranked' ? looks.map(() => chance(0.8) ? RInt(300, 1700) : null) : undefined,
    peerElo:mode === 'host' && chance(0.7) ? RInt(300, 1700) : null, people:{}, lastOpts:career ? {career} : {}, recorded:false, hacked:chance(0.1),
    modeId:chance(0.1) ? 'koc' : null, looksN:looks, accountName:chance(0.5) ? 'Riley' : '', stats:null, my:null,
    humans:lobby && chance(0.6) ? looks.map(() => chance(0.5)) : null};   // (v2.25 a lobby's seats that are people)
  game.stats = {rallies:0, longest:0, hits:[0, 0], perfect:[0, 0], best:[0, 0], faults:[0, 0], winners:[0, 0]};
  game.my = {hits:0, perfect:0, best:0, won:0, lost:0, longest:0};
  if (lobby) for (let i = 0; i < np; i++) { const nm = (game.pnames || [])[i]; if (nm) game.people['p' + i] = {name:nm, elo:RInt(300, 1700), elo2:chance(0.5) ? RInt(300, 1700) : null}; }
  // the save: a played-in profile, sometimes deep into ranked / the career, sometimes an old season
  const save = JSON.parse(JSON.stringify(A.S()));
  save.guestName = 'ROOKIE321'; save.shake = chance(0.85) ? 'on' : 'off';
  Object.assign(save.prof, {xp:RInt(0, 8000), elo:RInt(0, 1800), rankedGames:RInt(0, 40), rank:RInt(0, 6), bestElo:RInt(0, 1900), peakRank:RInt(0, 6),
    lossStreak:RInt(0, 4), lastWinDay:pick(['', TODAY, '2026-12-7']), season:pick(['', '2026-12', '2026-11']), packWins:RInt(0, 7), won:RInt(0, 30)});
  if (chance(0.3)) save.prof.place = {prior:500, w:2, n:RInt(0, 5), won:RInt(0, 3), opp:RInt(0, 3000)};
  if (chance(0.5)) save.prof.r2 = {elo:RInt(0, 1800), rankedGames:RInt(0, 30), season:pick(['2026-12', '2026-10'])};
  if (kind === 'career') { save.career.done = CKEYS.filter(() => chance(0.5)); save.career.trophies = A.TOURS.map(T => T.id).filter(() => chance(0.3)); }
  const S0 = JSON.parse(JSON.stringify(save));
  globalThis.Date = FakeDate;
  const F = flowRig(save, game, looks);
  // the match: seeded like PickleCore's own test, so the C++ plays the very same points
  const seed = RInt(1, 1e9);
  Math.random = mulberry32(seed);
  setArenaColliders([]);
  const cfg = {diff, target, bestOf, weather:{wx:0, wz:0, wet:0}};
  simInit(cfg, looks, looks.map(() => 'ai'));
  for (const a of Sim.players) a.sig = 0.98;
  Sim.ctrl = ctrl;   // (as the match is set up for the cards; the computer plays every player)
  const intros = [], card = () => [F.els.introKick && F.els.introKick.textContent, F.els.introName.textContent, F.els.introTitle.textContent,
    F.els.introTitle.classList.contains('dev'), F.els.introMeta.textContent, F.els.introPhrase.textContent, F.rec.reacts.length ? F.rec.reacts[F.rec.reacts.length - 1][1] : ''];
  F.introStart(); if (game.intro) intros.push(card());
  for (let k = 0; k < 12 && game.intro; k++) { const was = game.intro.i; F.introUpdate(0.7); if (game.intro && game.intro.i !== was) intros.push(card()); }
  F.rec.reacts.length = 0;
  Sim.ctrl = looks.map(() => 'ai');
  let ticks = 0;
  const aiCtrl = Sim.ctrl;   // (the match's own controls while its events are handled: gameOver's coins read who is human)
  while (Match.state !== 'over' && ticks < 120 * 900) { simTick(); ticks++; if (Sim.events.length) { Sim.ctrl = ctrl; F.handleEvents(); Sim.ctrl = aiCtrl; } }
  globalThis.Date = RealDate;
  const E = F.els, R = F.rec;
  const res = E.resTitle ? [E.resTitle.textContent, E.resScore.textContent, strip(E.resStats.innerHTML), E.resSub.textContent,
    E.resProg && !E.resProg.classList.contains('hidden') ? strip(E.resProg.innerHTML) : '', E.rematchBtn.textContent, !!E.rematchBtn.disabled,
    E.rematchBtn.style.display === 'none', E.results.classList.contains('lost')] : null;
  emitCase('FLOW', [seed, cfg, looks.map(l => [l.paddleShape, l.height, l.sig]), looks, ctrl, game0(game, S0), S0, TODAY, FIXED_NOW],
    [ticks, intros, R.callouts, R.reacts, R.emotes, R.winFx, R.split.length, R.trail, R.pops.length, game.stats, game.my,
     [F.FX.shake, F.FX.slowmo, F.FX.matchPoint, F.FX.finale ? F.FX.finale.winner : null], res, R.record, F.S().prof, F.S().career]);
}
function game0(g, S0) {   // what the C++ test needs of Game
  return {mode:g.mode, kind:g.kind, names:g.names, pnames:g.pnames || [], local:g.local, localSide:g.localSide, lobby:g.lobby, lobbyAuto:g.lobbyAuto,
    lobbyHost:g.lobbyHost, lobbyElos:g.lobbyElos, peerElo:g.peerElo, career:g.lastOpts.career, hacked:g.hacked, modeId:g.modeId || '',
    accountName:g.accountName, shake:S0.shake !== 'off', humans:g.humans,
    peopleElo:g.looksN.map((_, i) => { const nm = (g.pnames || [])[i], p = Object.values(g.people).find(q => q.name === nm); return p ? (g.looksN.length > 2 && p.elo2 != null ? p.elo2 : p.elo) : null; })};
}

// ---------------------------------------------------------------- match setup (startMatch's decisions) + weatherPick
const SETUP_SRC = readFile('src/settings.js') + '\n' + slice('src/main.js', 'const P2_LOOK', '\n') + '\n' + slice('src/render/weather.js', 'const WEATHERS', 'const WX') +
  'function setupMatch(mode, opts) {\n' + slice('src/main.js', "  mode = mode || 'single'; opts = opts || {};", "  app = 'loading'; showLoading") +
  slice('src/main.js', '  let mapId = ', '  try { await AssetLib') + slice('src/main.js', '  const cfg = opts.cfg ||', '  setBodyStyle();') +
  slice('src/main.js', '  const oppLooks =', '  rebuildPlayers(looks);') + slice('src/main.js', '  const ctrl = W ?', '  simInit(cfg, looks, ctrl);') +
  '  return {cfg, mapId, looks, ctrl};\n}\n';
class NoSort extends Array { sort() { return this; } }   // (the name pool's shuffle is the browser's sort: the C++ gets the pool)
const anyEl2 = new Proxy(function () {}, {get:(t, k) => k === Symbol.toPrimitive ? () => "" : anyEl2, set:() => true, apply:() => anyEl2});
const MAPIDS = ['stadium', 'rooftop', 'park', 'beach', 'gym', 'wimbledon'];
for (let n = 0; n < 160; n++) {
  const seed = RInt(1, 1e9), save = JSON.parse(JSON.stringify(A.S()));
  save.diff = pick(['easy', 'medium', 'hard', 'legend', 'bogus']); save.court = pick(['bluegreen', 'redgray']); save.shirt = pick(['#123456', '']);
  if (chance(0.2)) save.p2 = {shirt:'#0f0f0f'};
  const mode = pick(['single', 'single', 'local', 'host', 'guest', 'tutorial', 'watch']), opts = {};
  const maybe = (k, vals, p) => { if (chance(p || 0.4)) opts[k] = pick(vals); };
  maybe('format', ['singles', 'doubles', 'doubles']); maybe('diff', ['easy', 'hard', 'legend', 'bogus']); maybe('map', MAPIDS.concat(['random', 'bogus']));
  maybe('bestOf', [1, 3, '3']); maybe('kind', ['ranked', 'career', 'casual']); maybe('oppNames', [['Kai', 'Nalu'], ['Solo']], 0.3);
  maybe('partnerName', ['Sandy'], 0.2); maybe('teamName', ['The Wave Riders'], 0.2); maybe('partnerLook', [{shirt:'#abcdef', hair:'bun'}], 0.15);
  maybe('oppLooks', [[{shirt:'#111111'}, {shirt:'#222222'}], [{shirt:'#333333'}]], 0.2); maybe('practice', [true, false], 0.2); maybe('weather', [true, true, false], 0.6);
  maybe('modeCfg', [{rally:true}, {koc:true, target:7}, {mini:true}], 0.2); maybe('modeId', ['koc', 'surv'], 0.15);
  maybe('career', [{t:2, i:1}], 0.15); maybe('hostLook', [{shirt:'#999999'}], 0.2);
  if (chance(0.12)) opts.cfg = pick([{format:'doubles', map:'beach', diff:'hard', target:7}, {diff:'easy', map:'nowhere'}]);
  if (mode !== 'watch' && chance(0.15)) opts.lobby = {looks:[{shirt:'#a1a1a1'}, {shirt:'#b2b2b2'}, {shirt:'#c3c3c3'}, {shirt:'#d4d4d4'}],
    pnames:['Ana', 'Bo', 'Cy', 'Di'], myIdx:RInt(0, 3), ctrl:['remote', 'remote', 'ai', 'human'], elos:chance(0.5) ? [500, 600, 700, 800] : undefined};
  if (mode === 'watch') opts.watch = {looks:[{shirt:'#010101'}, {shirt:'#020202'}], names:['Xi', 'Yo'], pnames:chance(0.5) ? ['Xi', 'Yo'] : undefined, idx:RInt(0, 1)};
  const net = {peerName:pick(['', 'Pat']), peerLook:chance(0.5) ? {shirt:'#777777'} : null, ranked:chance(0.3)};
  const lastMap = pick(MAPIDS.concat(['']));
  const store = {'pb3d-settings':JSON.stringify(save)};
  const game = {lastMap};
  const env = {document:{getElementById:() => anyEl2}, localStorage:{getItem:k => (k in store ? store[k] : null), setItem() {}}, Game:game, Net:net,
    MAPS:Object.fromEntries(MAPIDS.map(k => [k, {}])), AI_NAMES:NoSort.from(['Alex', 'Sam', 'Jordan', 'Riley', 'Casey', 'Morgan', 'Taylor', 'Jamie', 'Quinn', 'Avery', 'Rowan', 'Skyler']),
    qmClose() {}, tutorialStop() {}, replayReset() {}, cloudQueueSave:undefined, GAME_VERSION:'9.9.9', Math:Object.assign(Object.create(Math), {random:mulberry32(seed)})};
  const f = new Function('scope', 'with (scope) {\n' + SETUP_SRC + '\nreturn {setupMatch, S:() => S};\n}');
  const api = f(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k]}));
  const S1 = wire(api.S());
  const r = api.setupMatch(mode, opts);
  emitCase('SETUP', [mode, opts, S1, lastMap, net, seed], [r.cfg, r.mapId, wire(r.looks), r.ctrl,
    [game.kind, game.lobby, game.lobbyElos, game.local, game.localSide, game.names, game.pnames, game.modeId, game.lastMap]]);
}

// ---------------------------------------------------------------- controls: charge, swing mods, movement, aim
const INPUT_SRC = 'let mouseRight = false;\n' + slice('src/main.js', 'const KEY_DEF = {', '// v2.2 gamepads') + slice('src/main.js', 'function heldMods', '// v2.2 hold to charge') +
  slice('src/main.js', 'const CHARGE_T = 0.7', '// v2.2 emotes') + slice('src/main.js', 'function swingPressed(k', "addEventListener('keydown'") +
  slice('src/main.js', 'function aimFor(idx, aim)', 'function mouseAim') + slice('src/main.js', 'function toWorld(side', 'function readInputs()') +
  '\nreturn {Charge, chargeLevel, chargeStart, chargeRelease, swingPressed, aimFor, toWorld, keyAim, binds};';
for (let n = 0; n < 60; n++) {
  const np = chance(0.3) ? 4 : 2, seed = RInt(1, 1e9);
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff:'medium', target:11, bestOf:1}, Array.from({length:np}, () => ({paddleShape:'round', height:1, sig:'super'})), Array.from({length:np}, () => 'ai'));
  const keys = {}, game = {mode:pick(['single', 'local', 'host']), paused:false, intro:null, wait:null};
  const S2 = {keybinds:chance(0.5) ? {p1:{swing:'KeyJ', power:'KeyK'}, p2:{}} : undefined};
  const env = {S:S2, keys, Game:game, Pad:[{}, {}], app:'game', localSides:() => game.mode === 'local' ? (np === 4 ? [0, 2] : [0, 1]) : [0],
    tutorialOnSwing:undefined, guestSwing() {}};
  const I = new Function('scope', 'with (scope) {\n' + INPUT_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  const steps = [], outs = [];
  for (let k = 0; k < 40; k++) {
    // the match moment
    Match.state = pick(['serve', 'serving', 'rally', 'point']); Match.serverIdx = RInt(0, np - 1); Match.serverX = pick([1.5, -1.5]);
    for (const a of Sim.players) { a.pos.x = R(-4, 4); a.pos.z = (a.side === 0 ? 1 : -1) * R(0.5, 9); }
    Sim.t = R(0, 100); game.paused = chance(0.05); game.intro = chance(0.05) ? {} : null;
    for (const c of ['ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE', 'KeyK', 'Comma', 'Period']) keys[c] = chance(0.2);
    const slot = game.mode === 'local' ? RInt(0, 1) : 0, idx = env.localSides()[slot], op = pick(['start', 'start', 'release', 'release', 'aim', 'move']);
    const st = {state:Match.state, serverIdx:Match.serverIdx, serverX:Match.serverX, pl:Sim.players.map(a => [a.pos.x, a.pos.z]), t:Sim.t, paused:game.paused, intro:!!game.intro, mode:game.mode, slot, idx, op, keys:Object.assign({}, keys)};
    let out;
    if (op === 'start') { st.power = chance(0.3); I.chargeStart(slot, st.power); const c = I.Charge[slot]; out = c ? [c.t0, c.power, c.serve] : null; }
    else if (op === 'release') {
      Sim.t += R(0, 1.5); st.t2 = Sim.t; Sim.inputs[idx].swing = false; Sim.inputs[idx].swingMods = null;
      // what's held: power / curve keys, as heldMods reads them (local: that player's keys, else the solo keys)
      const km = game.mode === 'local' ? [I.binds(slot)] : null;
      I.chargeRelease(slot);
      st.held = [!!Sim.inputs[idx].swingMods && Sim.inputs[idx].swingMods.power, Sim.inputs[idx].swingMods ? Sim.inputs[idx].swingMods.curve : 0];
      out = [Sim.inputs[idx].swing, Sim.inputs[idx].swingMods];
    } else if (op === 'aim') { st.r = RInt(-1, 1); st.f = RInt(-1, 1); st.aimIn = {x:R(-6, 6), z:R(-10, 10)};
      out = [I.keyAim(Sim.players[idx].side, st.r, st.f), I.aimFor(idx, st.aimIn), I.aimFor(idx, I.keyAim(Sim.players[idx].side, st.r, st.f))]; }
    else { st.r = R(-1, 1); st.f = R(-1, 1); out = [I.toWorld(0, st.r, st.f), I.toWorld(1, st.r, st.f)]; }
    steps.push(st); outs.push(out);
  }
  emitCase('INPUT', [np, seed, S2, steps], [outs, I.binds(0), I.binds(1)]);
}

// ---------------------------------------------------------------- the online protocol (net.js + main.js guestFrame)
const NET_SRC = slice('src/net.js', 'const NET_INTERP', 'const NET_P2P_WAIT') + slice('src/net.js', 'const Net = {', '// render delay') + slice('src/net.js', 'function netInterp()', 'function netServerWake') +
  slice('src/net.js', 'function netSend(label', 'async function netHost()') + slice('src/net.js', 'const r3 = v =>', null) +
  'let guestAcc = 0, tickCount = 0;\nconst hackNet = f => 0;\n' + slice('src/main.js', 'function guestSwing(mods)', '// ---------- flow ----------') +
  '\nreturn {Net, netSnapshotObj, netEvFilter, netHostInput, netGuestSnapshot, netHostNow, netInterp, netEvery, guestFrame, guestSwing,' +
  ' acc:() => [guestAcc, tickCount]};';
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, sortKeys(v[k])])) : v;
function netRig(env) {
  const scope = Object.assign({localStorage:{getItem:() => null}, Game:{mode:'guest', wait:null}, FX:{slowmo:1}, drawFrame() {}, _bp:{set() {}}}, env);
  return new Function('scope', 'with (scope) {\n' + NET_SRC + '\n}')(new Proxy(scope, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
}
const STREAMS = [];
for (let n = 0; n < 6; n++) {   // host: snapshots + the events sent, every 4 ticks of a seeded AI match
  const np = n % 3 === 2 ? 4 : 2, seed = 9100 + n, slowmo = pick([1, 1, 0.55]);
  const looks = Array.from({length:np}, (l, k) => ({paddleShape:pick(['round', 'wide']), height:R(0.9, 1.1), sig:pick(['super', 'freeze', 'banana'])}));
  const diff = pick(['easy', 'hard']);
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff, target:5, bestOf:1}, looks, looks.map(() => 'ai'));
  for (const a of Sim.players) a.sig = 0.98;
  const N = netRig({FX:{slowmo}});
  const out = [], snaps = []; let evs = [];
  for (let t = 0; t < 120 * 25 && Match.state !== 'over'; t++) {
    simTick(); evs.push(...Sim.events); Sim.events.length = 0;
    if (t % 4 === 3) { const s = N.netSnapshotObj(); snaps.push(JSON.parse(JSON.stringify(s))); out.push([s, sortKeys(N.netEvFilter(evs))]); evs = []; }
  }
  STREAMS.push({np, snaps});
  emitCase('HOSTNET', [seed, np, slowmo, diff, looks.map(l => [l.paddleShape, l.height, l.sig]), looks.map(() => 'ai')], out);
}
for (let n = 0; n < 40; n++) {   // host: a guest's messages
  const np = chance(0.3) ? 4 : 2; simInit({diff:'medium', target:11, bestOf:1}, Array.from({length:np}, () => ({})), Array.from({length:np}, (x, k) => k % 2 ? 'remote' : 'ai'));
  Sim.gen = RInt(0, 3); const game = {mode:'host', wait:chance(0.2) ? new Set([1]) : null};
  const N = netRig({Game:game}); const res = [], msgs = [];
  for (let k = 0; k < 8; k++) {
    const idx = RInt(0, np - 1), kind = pick(['in', 'in', 'sw', 'sw', 'arm', 'emote', 'bogus']);
    const m = {k:kind};
    if (kind === 'in') Object.assign(m, {mx:R(-1, 1), mz:R(-1, 1), aim:{x:R(-3, 3), z:R(-6, 6)}, x:R(-3, 3), z:R(-7, 7), vx:R(-4, 4), vz:R(-4, 4), g:RInt(0, 3), lag:pick([R(0, 0.6), undefined, 'x']), h:pick([0, 0.3, undefined])});
    if (kind === 'sw') Object.assign(m, {t:R(0, 5), aim:chance(0.8) ? {x:R(-3, 3), z:R(-6, 6)} : undefined, mods:chance(0.8) ? {power:chance(0.5), curve:pick([-1, 0, 1, 2.7]), charge:pick([undefined, null, R(-0.5, 1.5)])} : undefined});
    if (kind === 'emote') m.n = pick([0, 2, 7, -3]);
    Sim.t = R(0, 5); N.netHostInput(m, idx); msgs.push([m, idx, Sim.t]);
    res.push(Sim.inputs.map(i => [i.mx, i.mz, i.aim, i.pos || null, i.vel || null, i.posT ?? null, i.swing, i.swingT ?? null, i.swingMods || null, !!i.arm, i.emote ?? null]),
      [Sim.remoteLag, Sim.lagOf.map(v => v ?? null)]);
  }
  emitCase('HOSTIN', [np, Sim.gen, !!game.wait, msgs], wire(res));
}
for (let n = 0; n < 8; n++) {   // guest: draw a recorded stream that arrives unevenly, predicting its own player
  const S0 = STREAMS[n % STREAMS.length], np = S0.np, via = pick(['p2p', 'relay', 'server']), watching = n % 4 === 3;
  const myIdx = watching ? null : pick(np === 4 ? [1, 2, 3] : [1]);
  simInit({diff:'medium', target:5, bestOf:1}, Array.from({length:np}, () => ({paddleShape:'round', height:1, sig:'super'})), Array.from({length:np}, () => 'remote'));
  let now = 5000; const sent = [], game = {mode:watching ? 'watch' : 'guest'};
  const N = netRig({Game:game, performance:{now:() => now}});
  Object.assign(N.Net, {via, rtt:R(0.03, 0.3), myIdx, ch:{state:{readyState:'open', send:x => sent.push(JSON.parse(x))}, ctrl:{readyState:'open', send:x => sent.push(JSON.parse(x))}}});
  const arrivals = S0.snaps.slice(0, 360).map((s, i) => [5000 + s.t * 1000 + 60 + R(0, via === 'relay' ? 140 : 40), s, i]).sort((a, b) => a[0] - b[0]);
  let ai = 0; const frames = [], inputs = [];
  for (let f = 0; f < 700; f++) {
    const dt = R(0.012, 0.022); now += dt * 1000;
    const arrived = [];
    while (ai < arrivals.length && arrivals[ai][0] <= now) { N.netGuestSnapshot(arrivals[ai][1]); arrived.push(ai); ai++; }
    const mi = myIdx ?? 1, inp = Sim.inputs[mi];
    if (!watching) { inp.mx = Math.round(Math.sin(f * 0.05) * 100) / 100; inp.mz = Math.round(Math.cos(f * 0.031) * 100) / 100; inp.aim = {x:R(-2, 2), z:R(-6, -2)}; }
    const press = !watching && f % 97 === 50;
    inputs.push([dt, now, arrived, watching ? null : [inp.mx, inp.mz, inp.aim], press]);
    sent.length = 0;
    N.guestFrame(dt);
    if (press) N.guestSwing({power:true, curve:1, charge:0.6});
    if (f % 3 === 0 || sent.length) frames.push([f, Sim.t, [Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z, Sim.ball.v.x, Sim.ball.w.y], Match.state, Match.score.slice(), Match.serverIdx,
      Sim.players.map(a => [a.pos.x, a.pos.z, a.prev.x, a.prev.z, a.prev.y || 0, a.vel.x, a.sig, a.swing ? a.swing.tc : null, a.dive ? a.dive.ts : null, a.frozen]),
      Clock.tickStart, Clock.span, N.acc(), JSON.parse(JSON.stringify(sent))]);
  }
  emitCase('GUESTNET', [n % STREAMS.length, np, via, N.Net.rtt, myIdx, watching, arrivals.map(a => [a[0], a[2]]), inputs], [frames, N.Net.jit]);
}

// ---------------------------------------------------------------- replays (src/render/replay.js)
const REPLAY_SRC = slice('src/net.js', 'const r3 = v =>', 'function netHostEvents') + slice('src/render/replay.js', 'const REPLAY_HZ', '// broadcast replay camera') +
  '\nreturn {Replay, replayReset, replayTick, replayOnEvent, replayStart, replayStop, replayFrame, replayCanNow, keys:() => KEYS};';
for (let n = 0; n < 10; n++) {
  const np = n % 3 === 2 ? 4 : 2, seed = 9300 + n, diff = pick(['easy', 'medium', 'hard']);
  const looks = Array.from({length:np}, () => ({paddleShape:pick(['round', 'wide']), height:R(0.9, 1.1), sig:pick(['super', 'freeze', 'banana'])}));
  const plan = Array.from({length:3}, () => ({frames:RInt(60, 260), dts:Array.from({length:260}, () => R(0.01, 0.03)),
    keys:Array.from({length:260}, () => chance(0.04) ? pick(['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'KeyX']) : '')}));
  const names = np === 4 ? ['You + Sam', 'Kai + Nalu'] : ['You', 'AI'];
  const KEYS = []; const el = {classList:{contains:() => false, add() {}, remove() {}, toggle() {}}, appendChild() {}};
  const game = {mode:'single', names, paused:false};
  const env = {app:'game', Game:game, Net:{snaps:[]}, FX:{slowmo:1, finale:null, replay:null}, HUD:{frame:0}, $:() => null, document:{createElement:() => el, body:el},
    drawFrame() {}, _bp:{set() {}}, esc0:x => x, addEventListener:(t, f) => KEYS.push(f), KEYS};
  const Rp = new Function('scope', 'with (scope) {\n' + REPLAY_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  env.$ = id => id === 'pause' || id === 'results' ? el : null;
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff, target:4, bestOf:1}, looks, looks.map(() => 'ai'));
  for (const a of Sim.players) a.sig = 0.98;
  Rp.replayReset();
  const out = []; let shown = 0, ticks = 0;
  while (Match.state !== 'over' && ticks < 120 * 300) {
    simTick(); ticks++;
    for (const e of Sim.events) Rp.replayOnEvent(e);
    Sim.events.length = 0;
    Rp.replayTick();
    if (shown < 3 && Match.state === 'serve' && Rp.replayCanNow() && Rp.Replay.last.snaps.length > 30) {
      const P = plan[shown++], rec = [ticks, Rp.Replay.last.snaps.length, Rp.Replay.last.end, Rp.replayStart(false)];
      for (let f = 0; f < P.frames; f++) {
        if (P.keys[f]) KEYS[0]({code:P.keys[f], repeat:false, preventDefault() {}, stopImmediatePropagation() {}});
        Rp.replayFrame(P.dts[f]);
        if (f % 7 === 0) rec.push([Rp.Replay.on.t, Rp.Replay.on.speed, Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z, Sim.ball.v.z,
          Sim.players.map(a => [a.pos.x, a.pos.z, a.prev.x, a.prev.y || 0, a.sig, a.swing ? a.swing.tc : null, a.dive ? a.dive.ts : null]), Clock.tickStart, Clock.span]);
      }
      KEYS[0]({code:'KeyT', repeat:false, preventDefault() {}, stopImmediatePropagation() {}});
      rec.push([!!Rp.Replay.on, Sim.t, Sim.ball.p.x, Sim.ball.v.y, Sim.players.map(a => [a.pos.x, a.vel.z])]);
      out.push(rec);
    }
  }
  emitCase('REPLAY', [seed, np, diff, looks.map(l => [l.paddleShape, l.height, l.sig]), plan, names],
    [out, ticks, Match.score.slice(), Rp.Replay.cur.length, Rp.Replay.last ? Rp.Replay.last.snaps.length : -1, Rp.Replay.tailUntil, Rp.Replay.lastRec]);
}

// ---------------------------------------------------------------- game modes' flow (src/ui/modes.js)
const MODES_SRC = readFile('src/settings.js') + '\nconst AI_NAMES = ' + slice('src/main.js', "const AI_NAMES = ", '\n').slice(17) + '\n' +
  slice('src/ui/profile.js', 'const esc0 =', '\n') + '\n' + slice('src/ui/modes.js', 'const MODES = {', '\n') + '\n' +
  slice('src/ui/modes.js', '// ---------------- King of the Court', '// ---------------- replay buttons') + slice('src/ui/modes.js', '// ---------------- Target Practice', null) +
  '\nreturn {MODES, kocStart, survStart, modesOnStart, modesOnEvent, modesGameOver, modesRematch, mvpStart, mvpVote, mvpFinish, mvpNet, mvpScore, mvpAllIn,' +
  ' targetStart, targetUpdate, targetOnIn, targetOnMiss, TGT, S:() => S, OPTS};';
function modesRig(env0) {
  const els = {}, el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', style:{}, classList:{add() {}, remove() {}, contains:() => false, toggle() {}}, querySelectorAll:() => [], children:[], addEventListener() {}, appendChild() {}});
  const grp = () => { const g = {position:{set(x, y, z) { g.x = x; g.z = z; }}, scale:{setScalar() {}}, children:[{}, {}, {material:{}}], add() {}}; return g; };
  const THREE = Object.assign(Object.create(globalThis.THREE), {Group:function () { return grp(); }, Mesh:function () { return {rotation:{}}; }, MeshBasicMaterial:function () { return {}; }, RingGeometry:function () {}, CircleGeometry:function () {}});
  const log = [], timers = [], sends = [];
  const env = Object.assign({document:{getElementById:el, createElement:() => el('_new'), querySelectorAll:() => [], body:el('_body')}, localStorage:{getItem:() => null, setItem() {}}, $:el, els, THREE, scene:{add() {}, remove() {}},
    Visual:{rigs:[], paddles:[], fx:[]}, AthleteRig:function () { this.root = {}; }, makePaddleModel:() => ({}), rankFxFor:() => null, save() {},
    hudHint:(h, s) => log.push(['hint', h, s]), showMsg:(a, b, c) => log.push(['msg', a, b, c]), setTimeout:(f, d) => timers.push([f, d]), setInterval:() => 1, clearInterval() {},
    startMatch:(m, o) => log.push(['start', m, JSON.parse(JSON.stringify(o))]), netSend:(c, m) => sends.push(m), Replay:{last:null, cur:[]}, app:'game',
    sndPlay() {}, vfxBurst() {}, freeRender() {}, HUD:{frame:0}, performance:{now:() => 0}, log, timers, sends}, env0);
  const api = new Function('scope', 'with (scope) {\n' + MODES_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  globalThis.OPTS = api.OPTS;   // (the core's survivalLabel reads the page's OPTS)
  return {api, env};
}
for (let n = 0; n < 16; n++) {   // whole seeded matches in a mode (King of the Court swaps challengers: that changes the sim)
  const modeId = ['koc', 'survival', 'mini', 'koc', 'survival', null][n % 6], np = modeId === 'koc' ? 2 : n % 4 === 3 ? 4 : 2, seed = 9500 + n;
  const looks = Array.from({length:np}, () => ({paddleShape:pick(['round', 'wide']), height:R(0.9, 1.1), sig:pick(['super', 'banana', 'moon'])}));
  const round = RInt(1, 11), mode = pick(['single', 'single', 'local']);
  const names = np === 4 ? ['You + Sam', 'Kai + Nalu'] : ['You', 'Blaze'], save = {diff:'hard', venue:'park', format:'singles', prof:{kocBest:RInt(0, 3), survBest:RInt(0, 4)}};
  const game = {mode, names:names.slice(), pnames:names.slice(), modeId, local:mode === 'local' ? (np === 4 ? [0, 2] : [0, 1]) : [0]};
  const {api, env} = modesRig({Game:game, localSides:() => game.local});
  Object.assign(api.S(), save);
  const cfg = {diff:pick(['easy', 'hard']), target:4, bestOf:1};
  if (modeId === 'koc') { api.kocStart(); api.MODES.koc.pool = KOC_NAMES_JS(); Object.assign(cfg, {koc:true, target:7}); }
  if (modeId === 'survival') { api.survStart(round); Object.assign(cfg, {rally:true, winBy:1, target:5}); }
  if (modeId === 'mini') Object.assign(cfg, {mini:true, rally:true, target:7});
  env.log.length = 0;
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit(cfg, looks, looks.map(() => 'ai'));
  for (const a of Sim.players) a.sig = 0.98;
  api.modesOnStart();
  const out = [[game.names.slice(), game.pnames.slice(), env.log.splice(0)]];
  let ticks = 0;
  while (Match.state !== 'over' && ticks < 120 * 240) {
    simTick(); ticks++;
    for (const e of Sim.events) {
      api.modesOnEvent(e);
      if (env.log.length || env.timers.length) {
        const fired = env.timers.splice(0).map(([f, d]) => { const k = env.log.length; f(); return [d, env.log.splice(k)]; });
        out.push([ticks, e.type, env.log.splice(0), fired, game.names.slice(), Sim.players[1].dims.a]);
      }
    }
    Sim.events.length = 0;
  }
  const w = Match.pendingWinner, won = w === 0;
  api.modesGameOver(w, won);
  out.push(['over', ticks, Match.score.slice(), [env.els.resTitle && env.els.resTitle.textContent, env.els.resSub && env.els.resSub.textContent, env.els.rematchBtn && env.els.rematchBtn.textContent, env.els.resReplay.style.display],
    api.S().prof.kocBest, api.S().prof.survBest, api.MODES.koc ? [api.MODES.koc.n, api.MODES.koc.beaten] : null, api.mvpScore(0), wire(Game_pstats(game))]);
  env.log.length = 0; api.MODES.koc && (api.MODES.koc.pool = KOC_NAMES_JS());
  const rnd0 = Math.random; Math.random = () => 0.5; const again = api.modesRematch(); Math.random = rnd0;   // (a stable "shuffle": the C++ gets the pool as is)
  out.push([again, env.log.splice(0)]);
  emitCase('MODEFLOW', [seed, modeId, np, round, mode, cfg, looks.map(l => [l.paddleShape, l.height, l.sig]), names, save], out);
}
function KOC_NAMES_JS() { return ['Blaze', 'Dash', 'Nova', 'Rocco', 'Juno', 'Kai', 'Mira', 'Tess', 'Ozzy', 'Lena', 'Vik', 'Pia', 'Ace', 'Remy', 'Zane', 'Ivy']; }
function Game_pstats(g) { return g.pstats; }
for (let n = 0; n < 50; n++) {   // the MVP vote: random stats, modes, controllers, votes and network messages
  const mode = pick(['single', 'local', 'host', 'guest', 'watch']), np = chance(0.85) ? 4 : 2;
  const ctrl = Array.from({length:np}, (x, i) => i === 0 ? 'human' : pick(['ai', 'ai', 'remote', 'human']));
  const local = mode === 'local' ? [0, 2] : mode === 'guest' ? [pick([1, 2, 3].filter(i => i < np))] : [0];
  const pstats = Array.from({length:np}, () => ({hits:RInt(0, 30), winners:RInt(0, 6), errors:RInt(0, 6), sweet:RInt(0, 8)}));
  const seed = RInt(1, 1e9), game = {mode, pstats, pnames:['A', 'B', 'C', 'D'].slice(0, np)};
  let now = 1000;
  const {api, env} = modesRig({Game:game, localSides:() => local, performance:{now:() => now}});
  Math.random = mulberry32(seed);
  simInit({diff:'medium', target:11, bestOf:1}, Array.from({length:np}, () => ({})), ctrl);
  const mvps0 = RInt(0, 2); api.S().prof = {mvps:mvps0};
  const ops = Array.from({length:6}, () => pick(['vote', 'vote', 'mvpv', 'mvp', 'tick', 'late']).concat ? null : null).map(() => {
    const k = pick(['vote', 'vote', 'mvpv', 'mvp', 'tick', 'late']);
    return k === 'vote' ? [k, RInt(0, np - 1)] : k === 'mvpv' ? [k, {k:'mvpv', v:pick([RInt(0, np - 1), '1']), _idx:pick([RInt(0, np - 1), undefined])}]
      : k === 'mvp' ? [k, {k:'mvp', win:RInt(0, np - 1), tally:chance(0.8) ? Array.from({length:np}, () => RInt(0, 2)) : 'x'}] : [k, R(0, 9000)];
  });
  Math.random = mulberry32(seed);
  api.mvpStart();
  const res = [Game_mvp(game)];
  for (const [k, v] of ops) {
    env.sends.length = 0;
    if (k === 'vote') api.mvpVote(v);
    else if (k === 'mvpv' || k === 'mvp') api.mvpNet(v);
    else { now += k === 'late' ? 16000 : v; if (game.mvp && !game.mvp.done && (!game.mvp.online || mode === 'host') && (now >= game.mvp.end || api.mvpAllIn())) api.mvpFinish(); }
    res.push([Game_mvp(game), env.sends.slice()]);
  }
  emitCase('MVP', [mode, np, ctrl, local, pstats, seed, ops, mvps0], [wire(res), api.S().prof.mvps]);
}
function Game_mvp(g) { const M = g.mvp; return M ? {votes:Object.keys(M.votes).map(k => [+k, M.votes[k]]), mine:M.mine, done:M.done, online:M.online, end:M.end, win:M.win ?? null, tally:M.tally || null} : null; }
for (let n = 0; n < 40; n++) {   // Target Practice (the targets draw from their own generator; the test's choices from another)
  const seed = RInt(1, 1e9), best = RInt(0, 40);
  const {api, env} = modesRig({Game:{mode:'tutorial'}});
  api.S().prof = {targetBest:best};
  const tr = mulberry32(seed), gen = Math.random, call = f => { Math.random = tr; f(); Math.random = gen; };
  call(() => api.targetStart());
  const T = api.TGT, ops = [], res = [];
  const snap = () => [T.on, T.over, T.score, T.combo, T.left, T.hits, T.shots, T.list.map(t => [t.r, t.pts, t.x, t.z, t.pop]), env.els.tutFb ? env.els.tutFb.innerHTML : ''];
  res.push(snap());
  for (let k = 0; k < 40; k++) {
    const op = pick(['in', 'in', 'in', 'aim', 'miss', 'tick', 'tick']);
    let arg = null;
    if (op === 'tick') { arg = R(0.5, 9); call(() => api.targetUpdate(arg)); }
    else if (op === 'miss') call(() => api.targetOnMiss());
    else {
      const t = T.list[RInt(0, T.list.length - 1)];
      arg = op === 'aim' && t ? {x:t.x + R(-0.1, 0.1), z:t.z + R(-0.1, 0.1)} : chance(0.1) ? null : {x:R(-3, 3), z:R(-6.7, 0)};
      call(() => api.targetOnIn(arg));
    }
    ops.push([op, arg]); res.push(snap());
  }
  emitCase('TARGET', [seed, best, ops], [res, api.S().prof.targetBest]);
}

// ---------------------------------------------------------------- the tutorial + free practice (src/ui/tutorial.js)
// A scripted player (its own generator) walks to the rings, swings at the machine's balls with random timing, aims and
// mods, serves, answers the quiz, and skips a lesson after 30 s. The quiz's answer shuffle is the C++'s Fisher-Yates.
const TUT_SRC = slice('src/ui/tutorial.js', 'const TUT = {', "$('tutSkip').addEventListener").replace('opts.sort(() => Math.random() - 0.5);',
    'for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = opts[i]; opts[i] = opts[j]; opts[j] = x; }') +
  slice('src/ui/modes.js', '// ---------------- Target Practice', 'function targetPanel') + '\nconst targetPanel = () => "";\n' +
  'return {TUT, TUT_STEPS, tutorialStart, tutorialStop, tutEnterStep, tutorialUpdate, tutorialOnSwing, tutorialEvent, practiceFree, freeEnter, TGT};';
function tutRig(save) {
  const els = {}, el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', style:{}, classList:{add() {}, remove() {}, contains:() => false, toggle() {}}, children:[], addEventListener() {}, appendChild() {},
    querySelectorAll() { if (id !== 'tutFb') return []; quiz.n++; quiz.btns = [...this.innerHTML.matchAll(/data-a="([^"]*)"/g)].map(m => ({dataset:{a:m[1]}, onclick:null})); return quiz.btns; }});
  const quiz = {n:0, btns:[]};
  const obj = () => { const o = {position:{set(x, y, z) { o.position.x = x; o.position.y = y; o.position.z = z; }}, rotation:{}, scale:{set() {}, setScalar() {}}, material:{}, children:[{}, {}, {material:{}}],
    add() {}, traverse() {}, rotateX() { return o; }, visible:true}; return o; };
  const THREE = new Proxy({DoubleSide:2}, {get:(t, k) => k in t ? t[k] : function () { return obj(); }});
  const sounds = [], timers = [], log = [];
  const env = {document:{getElementById:el}, $:el, els, THREE, scene:{add() {}, remove() {}}, S:save, save() {}, HUD:{frame:0, hintT:0}, Game:{paused:false, mode:'tutorial'},
    Visual:{rigs:[], paddles:[]}, Models:{core:null}, sndPlay:k => sounds.push(k), vfxBurst() {}, setTimeout:(f, d) => timers.push([f, d]), performance:{now:() => 0},
    startMatch:m => log.push(m), quitToMenu() {}, quiz, sounds, timers};
  const api = new Function('scope', 'with (scope) {\n' + TUT_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  return {api, env};
}
// the scripted player: one press per machine ball / serve (decided when the ball comes), the rings, the quiz
function tutBot(B, rb, st, zone, freeKind) {
  const a = Sim.players[0], inp = Sim.inputs[0], R1 = (x, y) => x + rb() * (y - x), ch = p => rb() < p;
  inp.mx = inp.mz = 0; inp.assist = true;
  if (st === 'move' && B.ring) { const dx = B.ring.x - a.pos.x, dz = B.ring.z - a.pos.z, l = Math.hypot(dx, dz); if (l > 0.05) { inp.mx = dx / l; inp.mz = dz / l; } return null; }
  if (Match.state === 'drill' || Match.state === 'point') { B.armed = true; B.plan = null; return null; }
  const serving = Match.state === 'serve' && Match.serverIdx === 0;
  if (!B.armed || !(serving || (Match.state === 'rally' && Match.lastHitter === 1))) return null;
  if (!B.plan) {
    const inBox = zone && ch(0.6);
    B.plan = {lead:R1(0.02, 0.6), skip:!serving && ch(0.07), wait:Math.floor(R1(10, 90)),
      aim:serving ? (ch(0.75) ? {x:R1(-2.8, -0.2), z:R1(-6.4, -2.6)} : {x:R1(-3, 3), z:R1(-6.6, -0.3)})
        : inBox ? {x:R1(zone.x0, zone.x1), z:R1(zone.z0, zone.z1)} : {x:R1(-2.9, 2.9), z:R1(-6.5, -0.3)},
      mods:{power:st === 'power' || freeKind === 'high' ? ch(0.7) : ch(0.08), curve:st === 'curve' ? [-1, 1, 0][Math.floor(rb() * 3)] : ch(0.08) ? 1 : 0, charge:R1(0.2, 1)}};
  }
  const P = B.plan;
  let go = false;
  if (serving) go = --P.wait <= 0;
  else {
    const pred = predictPath(Sim.ball, 2.5, 1 / 120, 2);
    for (const q of pred.pts) if (q.z >= a.pos.z - 0.25) { go = q.t <= P.lead; break; }
  }
  if (!go) return null;
  B.armed = false;
  if (P.skip) return null;
  inp.aim = P.aim; inp.swing = true; inp.swingT = null; inp.swingMods = P.mods;
  return P;
}
for (let n = 0; n < 24; n++) {
  const seed = 9700 + n, freeKind = n < 10 ? null : ['target', 'mixed', 'ground', 'dink', 'volley', 'high', 'serve'][n % ['target', 'mixed', 'ground', 'dink', 'volley', 'high', 'serve'].length], best = RInt(0, 30), secs = freeKind ? RInt(20, 75) : 150;
  const save = {tutDone:false, prof:{targetBest:best}, ballColor:'#f4d35e'};
  const {api, env} = tutRig(save), T = api.TUT, rb = mulberry32(seed + 1);
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff:'medium', target:11, bestOf:1, tutorial:true}, [{paddleShape:'round', height:1, sig:'super'}, {}], ['human', 'machine']);
  Sim.events.length = 0;
  if (freeKind) T.free = {kind:freeKind, hits:0, ins:0, perfect:0};
  api.tutorialStart();
  const B = {armed:true, plan:null, ring:null}, out = [], timers = [];
  let lastFb = null, lastStep = -1, stepT = 0, answered = 0, answerAt = -1, presses = 0;
  const fbNow = () => env.els.tutFb ? env.els.tutFb.innerHTML : '';
  for (let tick = 0; tick < 120 * secs; tick++) {
    for (let i = timers.length - 1; i >= 0; i--) if (tick >= timers[i][0]) { const f = timers[i][1]; timers.splice(i, 1); f(); }
    const st = T.free ? null : api.TUT_STEPS[T.step];
    if (!T.free && T.step !== lastStep) { lastStep = T.step; stepT = 0; }
    if (!T.free && ++stepT > 120 * 30 && st.id !== 'done') { api.tutEnterStep(T.step + 1); stepT = 0; out.push(['skip', tick]); }
    if (st && st.quiz && env.quiz.n > answered) {
      if (answerAt < 0) answerAt = tick + Math.floor(rb() * 100) + 20;
      if (tick >= answerAt) { answered = env.quiz.n; answerAt = -1; const b = env.quiz.btns[Math.floor(rb() * env.quiz.btns.length)];
        env.timers.length = 0; b.onclick(); for (const [f, d] of env.timers.splice(0)) timers.push([tick + Math.ceil(d / 1000 * 120), f]); out.push(['quiz', tick, b.dataset.a]); }
    }
    B.ring = T.ring && T.ring.visible ? {x:T.ring.position.x, z:T.ring.position.z} : null;
    const P = tutBot(B, rb, st ? st.id : null, T.zoneRect, T.free ? T.free.kind : null);
    if (P) { presses++; api.tutorialOnSwing(0); }
    simTick();
    for (const e of Sim.events) api.tutorialEvent(e);
    Sim.events.length = 0;
    api.tutorialUpdate(TICK);
    if (Sim.ball.active && Match.state === 'rally' && Match.lastHitter === 1 && Match.bounces === 0 && Match.sinceHit === 0)
      out.push(['feed', tick, [Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z], [Sim.ball.v.x, Sim.ball.v.y, Sim.ball.v.z], [Sim.ball.w.x, Sim.ball.w.y, Sim.ball.w.z],
        [T.machine.position.x, T.machine.position.z, T.machine.rotation.y || 0], Match.shots]);
    if (fbNow() !== lastFb) { lastFb = fbNow(); out.push(['fb', tick, T.step, T.count, lastFb]); }
  }
  const G = api.TGT, e = env.els;
  out.push(['end', T.step, T.count, T.ringI, T.zoneSide, T.zoneRect || null, T.wait, T.advance || 0, T.free ? [T.free.kind, T.free.hits, T.free.ins, T.free.perfect] : null,
    T.free && T.free.kind === 'target' ? [G.on, G.over, G.score, G.combo, G.left, G.hits, G.shots] : null, save.tutDone, save.prof.targetBest,
    [e.tutStep.textContent, e.tutTitle.textContent, e.tutText.innerHTML, e.tutDots.innerHTML, e.tutExit.textContent, e.tutSkip.style.display !== 'none', e.tutPlay.style.display !== 'none'],
    env.sounds.length, presses, Match.state]);
  emitCase('TUTORIAL', [seed, freeKind, best, secs], wire(out));
}

// ---------------------------------------------------------------- lobbies (src/lobby.js): seats, hello / seat / leave, starts
const LOBBY_SRC = readFile('src/settings.js') + '\n' + slice('src/main.js', 'const P2_LOOK =', '\n') + '\n' + slice('src/ui/profile.js', 'const esc0 =', '\n') + '\n' +
  slice('src/ui/ranked.js', 'const R2_DEF =', 'const rkModeName') + '\n' + readFile('src/lobby.js') +
  '\nreturn {Lobby, lobbyOpen, lobbyRecv, lobbySeat, lobbyStart, lobbyBackToRoom, lobbyAutoOpen, lobbyAutoStart, lobbyBroadcast, renderLobby, lobbyCode, S:() => S};';
function lobbyRig() {
  const els = {}, cls = () => { const c = new Set(); return {add:x => c.add(x), remove:x => c.delete(x), contains:x => c.has(x), toggle:(x, f) => (f ? c.add(x) : c.delete(x))}; };
  const el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', value:'', style:{}, classList:cls(), children:[], addEventListener() {}, appendChild() {}, querySelectorAll:() => []});
  const hostOnly = el('_hostOnly'), log = {starts:[], net:[], left:[], tour:0, quit:0}, sent = [];
  const ws = {readyState:1, send:x => sent.push(JSON.parse(x))};
  const env = {document:{getElementById:el, querySelectorAll:q => q.includes('hostOnly') ? [hostOnly] : []}, $:el, els, localStorage:{getItem:() => null, setItem() {}}, save() {},
    showScreen() {}, netClose() { env.Net.srv = null; }, netServerWake() {}, performance:{now:() => 1000}, WebSocket:function () { return ws; }, GAME_SERVER:'wss://x',
    Net:{}, setTimeout:() => 1, clearTimeout() {}, setInterval:() => 1, clearInterval() {}, app:'menu', quitToMenu() { log.quit++; }, profName:() => 'Host Pat', tourUid:() => 'uid-me',
    GAME_VERSION:'2.24.0', netSend() {}, MAPS:Object.fromEntries(['stadium', 'rooftop', 'park', 'beach', 'gym', 'wimbledon'].map(k => [k, {}])), UI:{screen:'sLobby'}, seg() {},
    hudShow() {}, audioAmbience() {}, AIS:{}, Game:{paused:false}, showMsg:(a) => log.left.push(a), netOnMsg:m => log.net.push(JSON.parse(JSON.stringify(m))),
    startMatch:(m, o) => { log.starts.push([m, JSON.parse(JSON.stringify(o))]); env.app = 'game'; }, tourLobbyCheck() { log.tour++; }, qmClose() {}, needAccount:() => true,
    netCleanCode:c => c, navigator:{}, CODE_ABC:'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', THREE:globalThis.THREE, hostOnly, log, sent, ws};
  const api = new Function('scope', 'with (scope) {\n' + LOBBY_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  return {api, env};
}
for (let n = 0; n < 60; n++) {
  const host = n % 3 !== 2, auto = host && n % 5 === 4 ? RInt(2, 4) : 0, seed = 9900 + n;
  const {api, env} = lobbyRig(), S = api.S(), L = api.Lobby;
  const save = {diff:pick(['easy', 'medium', 'hard']), venue:pick(['random', 'park', 'gym', undefined]), bestOf:pick(['1', '3', undefined]), lobbyFormat:pick(['singles', 'doubles', undefined]),
    court:pick(['bluegreen', undefined]), shirt:pick(['#112233', '#abcdef']), shorts:'#222222', ballColor:'#f4d35e', prof:{elo:RInt(300, 1500), rankedGames:RInt(0, 30)}};
  for (const k of Object.keys(save)) if (save[k] === undefined) delete save[k];
  Object.assign(S, save);
  Math.random = mulberry32(seed);
  const code = api.lobbyCode();
  if (auto) api.lobbyAutoOpen(code, true, auto); else api.lobbyOpen(code, host);
  const me = host ? 0 : RInt(1, 5), ops = [['srv', {_srv:'hello', id:me}]], view = () => {
    api.renderLobby(); const e = env.els;
    return [e.lbCode.textContent, e.lbStatus.textContent, e.lbRankedNote.innerHTML, e.lbTeamA.innerHTML, e.lbTeamB.innerHTML, e.lbGuestInfo.textContent,
      !env.hostOnly.classList.contains('hidden'), !e.lbGuestInfo.classList.contains('hidden'), !e.lbCopy.classList.contains('hidden'), L.host ? !!e.lbStart.disabled : false];
  };
  const name = () => pick(['Sam', 'A very long player name over twenty', '🥒 Pickle Fan', 7, '', null, '<b>x</b>', '1234567890123456789🥒z']);
  const eloV = () => pick([undefined, 640, '812.6', -5, 'abc', null, 1333]);
  for (let k = 0; k < 16; k++) {
    const id = RInt(1, 6), r = RI();
    if (host) {
      if (r < 0.3) ops.push(['raw', id + '|' + JSON.stringify({k:'lhello', uid:pick([null, 'u' + id, '']), name:name(), elo:eloV(), elo2:eloV(), look:pick([undefined, {shirt:'#123456', hair:'bun'}, null]), v:chance(0.9) ? '2.24.0' : '2.0.0'})]);
      else if (r < 0.42) ops.push(['raw', id + '|' + JSON.stringify({k:'lseat', seat:pick([0, 1, 2, 3, 3, 7, -1, '2', 'x'])})]);
      else if (r < 0.5) ops.push(['srv', {_srv:'leave', id}]);
      else if (r < 0.54) ops.push(['raw', id + '|' + JSON.stringify({_srv:'leave', id:0})]);
      else if (r < 0.62) ops.push(['raw', id + '|' + JSON.stringify(pick([{k:'in', mx:0.5}, {k:'sw', t:1}, {k:'ping', c:3}, {k:'ready'}]))]);
      else if (r < 0.66) ops.push(['raw', pick(['garbage', '1234567|{"k":"in"}', 'x|{}', '[1,2]', '{"k":"pong","c":1}', '7|null', '12|"str"'])]);
      else if (r < 0.72) ops.push(['myseat', RInt(0, 3)]);
      else if (r < 0.82) ops.push(['set', pick([['format', pick(['singles', 'doubles'])], ['diff', pick(['easy', 'hard', 'legend'])], ['map', pick(['random', 'beach'])], ['bestOf', pick(['1', '3'])], ['ranked', pick(['on', 'off'])]])]);
      else if (r < 0.9) ops.push(['start']);
      else if (r < 0.95) ops.push(['back']);
      else ops.push(['autostart']);
    } else {
      const seats = Array.from({length:4}, () => pick([-1, -1, 0, me, RInt(1, 6)]));
      const people = {}; for (const s of seats) if (s >= 0) people[s] = {name:name(), elo:RInt(0, 1700), elo2:pick([undefined, RInt(0, 1700)]), look:{shirt:'#00ff00'}, host:s === 0 || undefined};
      if (r < 0.3) ops.push(['raw', JSON.stringify({k:'lobby', seats, people, format:pick(['singles', 'doubles']), diff:pick(['easy', 'medium', 'legend']), map:pick(['random', 'gym', 'nowhere']), bestOf:pick(['1', '3']), ranked:chance(0.3)})]);
      else if (r < 0.38) ops.push(['raw', JSON.stringify({k:'lerr', to:pick([me, me + 1]), msg:'Your game is a different version'})]);
      else if (r < 0.55) { const np = pick([2, 4]), assign = {}; for (let i = 1; i < np; i++) if (chance(0.6)) assign[pick([me, RInt(1, 6)])] = i;
        ops.push(['raw', JSON.stringify({k:'lstart', cfg:{diff:'hard', target:11, bestOf:1, format:np === 4 ? 'doubles' : 'singles', map:'park', weather:null}, looks:Array.from({length:np}, () => ({shirt:'#fff'})),
          pnames:['A', 'B', 'C', 'D'].slice(0, np), assign, ball:'#ffee00', elos:pick([null, [500, 600, 700, 800].slice(0, np)]), ranked:chance(0.3), auto:chance(0.2)})]); }
      else if (r < 0.65) ops.push(['raw', JSON.stringify({k:'tolobby'})]);
      else if (r < 0.7) ops.push(['srv', {_srv:'left'}]);
      else if (r < 0.92) ops.push(['raw', JSON.stringify(pick([{k:'state', t:1}, {k:'ev', e:[]}, {k:'ping', c:2}, {k:'mvp', win:1}]))]);
      else ops.push(['raw', pick(['garbage', '[1]', 'null', '3|{"k":"in"}'])]);
    }
  }
  const res = [];
  for (const op of ops) {
    env.sent.length = 0; Object.assign(env.log, {starts:[], net:[], left:[], tour:0, quit:0}); env.els.lobbyMsg = null;
    const [kind, a] = op;
    if (kind === 'srv') { if (env.Net.srv === env.ws) api.lobbyRecv(env.ws, JSON.stringify(a)); }
    else if (kind === 'raw') { if (env.Net.srv === env.ws) api.lobbyRecv(env.ws, a); }
    else if (!L.on) {}
    else if (kind === 'myseat') { if (L.host) api.lobbySeat(0, a); }
    else if (kind === 'set') { L[a[0]] = a[0] === 'ranked' ? a[1] === 'on' : a[1]; if (a[0] === 'format') S.lobbyFormat = a[1]; api.lobbyBroadcast(); }
    else if (kind === 'start') api.lobbyStart();
    else if (kind === 'back') api.lobbyBackToRoom();
    else if (kind === 'autostart') api.lobbyAutoStart(true);
    const msgEl = env.els.lobbyMsg;
    res.push([env.sent.slice(), [L.on, L.host, L.code, L.myId, L.seats.slice(), wire(L.people), L.format, L.diff, L.map, L.bestOf, L.inMatch, L.status, L.ranked, L.auto ? L.auto.n : null,
      env.Net.multi ? wire([env.Net.multi.idxOfId, env.Net.multi.ratings]) : null], env.log.starts, env.log.net, env.log.left, env.log.tour, msgEl ? msgEl.textContent : null, env.log.quit, view(), env.app]);
  }
  emitCase('LOBBY', [seed, host, auto, me, save, code, ops], wire(res));
}

// ---------------------------------------------------------------- tournaments (src/tour.js) with their lobbies (src/lobby.js)
// The channel is a stub: the test delivers presence syncs and broadcasts itself. The two random-comparator sorts are
// swapped for the C++'s Fisher-Yates (see tour.h).
const TOUR_SRC = readFile('src/settings.js') + '\n' + slice('src/main.js', 'const P2_LOOK =', '\n') + '\n' + slice('src/ui/profile.js', 'const esc0 =', '\n') + '\n' +
  slice('src/ui/ranked.js', 'const R2_DEF =', 'const rkModeName') + '\n' + slice('src/render/weather.js', 'const WEATHERS', 'const WX') + '\n' + readFile('src/lobby.js') + '\n' +
  'function fyShuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }\n' +
  readFile('src/tour.js').replace('cpus = TOUR_CPU.slice().sort(() => Math.random() - 0.5)', 'cpus = fyShuffle(TOUR_CPU.slice())')
    .replace('const order = entrants.map(e => e.id).sort((a, b) => (entrants[b].members.filter(Boolean).length - entrants[a].members.filter(Boolean).length) || Math.random() - 0.5);',
      'const order = fyShuffle(entrants.map(e => e.id)).sort((a, b) => entrants[b].members.filter(Boolean).length - entrants[a].members.filter(Boolean).length);') +
  '\nreturn {Tour, Lobby, tourCreate, tourJoin, tourLeave, tourStart, tourDecide, tourPlay, tourLobbyStart, tourGameOver, tourRematch, tourRender, tourMatchCode, lobbyRecv, S:() => S};';
if (!TOUR_SRC.includes('fyShuffle(TOUR_CPU') || !TOUR_SRC.includes('fyShuffle(entrants')) throw new Error('tour.js patch');
function tourRig(uid, now) {
  const els = {}, cls = () => { const c = new Set(); return {add:x => c.add(x), remove:x => c.delete(x), contains:x => c.has(x), toggle:(x, f) => (f ? c.add(x) : c.delete(x))}; };
  const el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', value:'', style:{}, classList:cls(), children:[], addEventListener() {}, appendChild() {}, querySelectorAll:() => []});
  const sends = [], lsent = [], subs = [], handlers = {}, starts = [];
  const ws = {readyState:1, send:x => lsent.push(JSON.parse(x))};
  const ch = {on(type, f, cb) { handlers[type + ':' + f.event] = cb; return ch; }, subscribe(cb) { subs.push(cb); return ch; }, track(p) { sends.push({event:'track', payload:JSON.parse(JSON.stringify(p))}); },
    send(m) { sends.push({event:m.event, payload:JSON.parse(JSON.stringify(m.payload))}); }, presenceState:() => env.presence};
  const env = {document:{getElementById:el, querySelectorAll:() => []}, $:el, els, localStorage:{getItem:() => null, setItem() {}}, save() {}, showScreen() {}, netClose() { env.Net.srv = null; }, netServerWake() {},
    performance:{now:() => now}, Date:{now:() => now}, WebSocket:function () { return ws; }, GAME_SERVER:'wss://x', Net:{}, setTimeout:() => 1, clearTimeout() {}, setInterval:() => 1, clearInterval() {},
    app:'menu', quitToMenu() { env.app = 'menu'; }, profName:() => 'Me ' + uid, GAME_VERSION:'2.24.0', netSend() {}, MAPS:Object.fromEntries(['stadium', 'rooftop', 'park', 'beach', 'gym', 'wimbledon'].map(k => [k, {}])),
    UI:{screen:'sTour'}, seg() {}, hudShow() {}, audioAmbience() {}, AIS:{}, Game:{paused:false}, showMsg() {}, netOnMsg() {}, confirm:() => true,
    startMatch:(m, o) => { starts.push([m, JSON.parse(JSON.stringify(o))]); env.app = 'game'; env.Game.lastOpts = o; env.Game.lobby = !!o.lobby; }, qmClose() {}, needAccount:() => true,
    netCleanCode:c => c, navigator:{}, CODE_ABC:'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', THREE:globalThis.THREE, Cloud:{user:{id:uid}, sb:{channel:() => ch, removeChannel() {}}}, presence:{},
    sends, lsent, subs, handlers, starts, ws};
  const api = new Function('scope', 'with (scope) {\n' + TOUR_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  return {api, env};
}
const TOUR_POOL = [];
const tourUids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'];
const tourPresence = (meUid, k) => {
  const st = {[meUid]:[{uid:meUid, name:'Me ' + meUid, look:{shirt:'#123456'}, elo:777, v:'2.24.0'}]};
  for (const u of tourUids.slice().sort(() => 0).slice(0, k)) if (u !== meUid && chance(0.85)) st[u] = [{uid:u, name:pick(['Sam', 'A rather long name for a player', '🥒 Pickle', null, 5]), look:{shirt:'#00ff00'}, elo:RInt(300, 1500), v:chance(0.9) ? '2.24.0' : '2.0.0'}];
  if (chance(0.1)) st.x = [{name:'no uid'}];
  return st;
};
for (let n = 0; n < 40; n++) {
  const host = n % 4 !== 3, me = host ? 'u-me' : pick(tourUids), seed = 10100 + n, now = 1765000000000 + n * 86400000;
  const {api, env} = tourRig(me, now), S = api.S(), T0 = api.Tour, L = api.Lobby;
  Object.assign(S, {venue:pick(['random', 'park', 'gym']), shirt:'#ff0000', shorts:'#111111', ballColor:'#ffee00', prof:{elo:RInt(300, 1500), rankedGames:RInt(0, 30)}});
  const opt = {format:pick(['1v1', '2v2']), size:pick(['4', '8']), diff:pick(['easy', 'medium', 'hard']), len:pick(['7', '11'])};
  Object.assign(T0.opt, opt);
  Math.random = mulberry32(seed);
  const ops = [], res = [];
  const flush = () => { const s = env.subs.splice(0); for (const f of s) f('SUBSCRIBED'); };
  const run = op => {
    env.sends.length = 0; env.lsent.length = 0; env.starts.length = 0; env.els.resSub = null;
    const [k, a] = op;
    if (k === 'create') { api.tourCreate(); flush(); }
    else if (k === 'join') { api.tourJoin(a); flush(); }
    else if (k === 'presence') { env.presence = a; if (env.handlers['presence:sync']) env.handlers['presence:sync'](); }
    else if (k === 'start') api.tourStart();
    else if (k === 'result') env.handlers['broadcast:result'] && env.handlers['broadcast:result']({payload:a});
    else if (k === 'hello') env.handlers['broadcast:hello'] && env.handlers['broadcast:hello']({});
    else if (k === 'state') env.handlers['broadcast:state'] && env.handlers['broadcast:state']({payload:JSON.parse(JSON.stringify(a))});
    else if (k === 'skip') api.tourDecide(a[0], a[1], Math.random() < 0.5 ? 'a' : 'b', null, true);
    else if (k === 'play') api.tourPlay(a[0], a[1]);
    else if (k === 'lrecv') { if (env.Net.srv === env.ws) api.lobbyRecv(env.ws, a); }
    else if (k === 'ltimeout') api.tourLobbyStart(true);
    else if (k === 'over') { Match.score = a[2]; api.tourGameOver(a[0], a[1]); }
    else if (k === 'rematch') api.tourRematch();
    else if (k === 'timeout') { if (!T0.T) { T0.msg = 'No tournament with code ' + T0.code + ' (check it, or ask your friend to create a new one)'; api.tourLeave(true); } }
    env.UI.screen = 'sTour'; api.tourRender();
    res.push([wire(env.sends), [T0.code, T0.isHost, wire(T0.T), wire(T0.people), T0.msg, wire(T0.playing)], wire(env.starts), wire(env.lsent),
      [L.on, L.host, L.code, L.seats.slice(), wire(L.cpuNames), L.target ?? null, wire(L.weatherPick) ?? null, wire(L.tour) ?? null], env.els.trBody.innerHTML,
      env.els.resSub ? [env.els.resSub.textContent, env.els.rematchBtn.textContent] : null, wire(env.Game.tourInfo) ?? null, env.app]);
    if (T0.T && T0.isHost && T0.T.status !== 'lobby') TOUR_POOL.push(JSON.parse(JSON.stringify(T0.T)));
  };
  const myMatch = () => { const T = T0.T; if (!T || T.status !== 'running') return null; const rd = T.rounds[T.round] || []; const m = rd.findIndex(M => !M.w && [...(T.entrants[M.a] || {members:[]}).members, ...(T.entrants[M.b] || {members:[]}).members].includes(me)); return m >= 0 ? [T.round, m] : null; };
  const go = op => { ops.push(op); run(op); };
  if (host) go(['create']); else go(['join', TOUR_POOL.length ? pick(TOUR_POOL).code : 'ABCDE']);
  for (let k = 0; k < 22; k++) {
    const r = RI(), T = T0.T;
    if (!host && k === 0 && TOUR_POOL.length) {   // a creator's bracket (sometimes spoiled)
      const t = JSON.parse(JSON.stringify(pick(TOUR_POOL))); t.code = T0.code;
      const spoil = RInt(0, 9);
      if (spoil === 0) t.size = 16; else if (spoil === 1) t.target = 9; else if (spoil === 2) t.code = 'ZZZZZ'; else if (spoil === 3) t.v = '2.0.0'; else if (spoil === 4) t.rounds = 'x';
      else if (spoil === 5 && t.rounds[0] && t.rounds[0][0]) t.rounds[0][0].score = ['7', 2.6];
      if (chance(0.7)) { const E = t.entrants.find(e => e.members.some(Boolean)); if (E) E.members[E.members.findIndex(Boolean)] = me; t.people[me] = {uid:me, name:'Me ' + me}; }
      go(['state', t]); continue;
    }
    if (!host && !T && T0.code && chance(0.3)) { go(['timeout']); continue; }
    const mm = myMatch();
    if (mm && !T0.playing && chance(0.5)) { go(['play', mm]);
      if (L.on && L.host) { go(['lrecv', '{"_srv":"hello","id":0}']);
        const tr = L.tour; let id = 1; for (const u of tr.seatsUid) if (u && u !== me && chance(0.8)) go(['lrecv', (id++) + '|' + JSON.stringify({k:'lhello', uid:u, name:'G' + u, elo:600, v:'2.24.0'})]);
        if (!L.inMatch && chance(0.7)) go(['ltimeout']); }
      if (env.app === 'game' && chance(0.85)) { go(['over', [RInt(0, 1), chance(0.5), [RInt(0, 11), RInt(0, 11)]]]); if (chance(0.8)) go(['rematch']); }
      continue;
    }
    if (host && T && T.status === 'lobby' && r < 0.35) go(['presence', tourPresence(me, RInt(0, 9))]);
    else if (host && T && T.status === 'lobby' && r < 0.55) go(['start']);
    else if (r < 0.7 && T && T.status === 'running') { const rd = T.rounds[T.round]; const m = RInt(0, rd.length - 1);
      go(['result', pick([{r:T.round, m, w:pick(['a', 'b', 'x']), score:pick([[11, RInt(0, 9)], null, [1, 2, 3]])}, {r:T.round + 1, m:0, w:'a'}, {}, {r:'0', m:0}])]); }
    else if (r < 0.78 && host && T && T.status === 'running') { const rd = T.rounds[T.round]; go(['skip', [T.round, RInt(0, rd.length - 1)]]); }
    else if (r < 0.85) go(['hello']);
    else if (r < 0.95 && T) go(['presence', tourPresence(me, RInt(0, 9))]);
    else go(['start']);
  }
  emitCase('TOUR', [seed, host, me, now, opt, wire({venue:S.venue, prof:S.prof}), wire(ops)], res);
}


// ---------------------------------------------------------------- friends, presence, spectating (src/spectate.js + src/specwalk.js)
// The random ids (Math.random().toString(36)) are swapped for the C++'s specRandId (see spectate.h); friendsTrack counts its calls.
const SPEC_SRC = readFile('src/settings.js') + '\n' + slice('src/lobby.js', 'const lookOf =', '\n') + '\n' + slice('src/ui/profile.js', 'const xpStep', 'function profName') + '\n' +
  slice('src/ui/profile.js', 'const esc0 =', '\n') + '\n' + slice('src/net.js', 'function netEvFilter', 'function netHostInput') + '\n' +
  'function specRid(n) { let s = ""; for (let i = 0; i < n; i++) s += "0123456789abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 36)]; return s; }\n' +
  (readFile('src/spectate.js') + '\n' + readFile('src/specwalk.js')).replace(/Math\.random\(\)\.toString\(36\)\.slice\(2, (\d+)\)/g, (_, e) => 'specRid(' + (e - 2) + ')')
    .replace('function friendsTrack(now) {', 'function friendsTrack(now) { trackCalls.n++;') +
  '\nreturn {Friends, Watch, Spec, SPW, friendsPresenceStart, myPresence, matchDesc, friendsTrack, onlineSummary, onlineText, friendsLoad, friendsAll, friendStatus, canWatch, friendRank,' +
  ' renderFriends, friendCard, watchHostStart, watchHostStop, watchBadge, watchTick, watchEvents, spectate, spectateStop, specWalkStart, specWalkCamera, specTick, specNet, specReset, specBorderShow, S:() => S};';
if ((SPEC_SRC.match(/specRid\(/g) || []).length !== 5 || !SPEC_SRC.includes('trackCalls.n++')) throw new Error('spectate.js patch');
function specRig(seed) {
  const els = {}, cls = () => { const c = new Set(); return {add:x => c.add(x), remove:x => c.delete(x), contains:x => c.has(x), toggle:(x, f) => (f ? c.add(x) : c.delete(x))}; };
  const el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', value:'', style:{}, classList:cls(), children:[], addEventListener() {}, appendChild() {}, querySelectorAll:() => []});
  const log = {}, timers = [], sockets = [], handlers = {}, chans = [];
  const clearLog = () => Object.assign(log, {net:[], toasts:[], starts:[], snaps:[], loading:[], screens:[], quit:0, netClose:0, hint:null, lock:0, unlock:0});
  clearLog();
  const ctx2d = {font:'', fillStyle:'', textAlign:'', textBaseline:'', measureText:t => ({width:t.length * 20}), beginPath() {}, roundRect() {}, rect() {}, fill() {}, fillText() {}};
  const env = {document:{getElementById:el, querySelectorAll:() => [], createElement:() => ({width:0, height:0, getContext:() => ctx2d}), pointerLockElement:null, exitPointerLock() { log.unlock++; }},
    $:el, els, localStorage:{getItem:() => null, setItem() {}}, save() {}, performance:{now:() => env.now}, Date:{now:() => 1765200000000}, now:1000,
    setTimeout:(f, ms) => { timers.push({f, ms, done:false}); return timers.length; }, clearTimeout:id => { if (id && timers[id - 1]) timers[id - 1].done = true; },
    setInterval:() => 1, clearInterval() {}, WebSocket:function (url) { const s = {url, readyState:0, sent:[], closed:false, send(x) { this.sent.push(x); }, close() { this.closed = true; this.readyState = 3; }}; sockets.push(s); return s; },
    GAME_SERVER:'', GAME_VERSION:'2.24.0', app:'menu', UI:{screen:'x'}, Game:{mode:'single', paused:false, kind:'casual', lobby:null, names:['You', 'CPU'], pnames:null}, Replay:{on:false},
    FX:{replay:false, slowmo:1}, Net:{role:null, multi:null, ts:1, peerName:''}, Sim:{cfg:null, players:[], events:[]}, Lobby:{on:false, auto:null}, isDoubles() {},
    Cloud:{sb:null, user:null, profile:null}, cloudName:() => env.Cloud.profile ? env.Cloud.profile.username : null, goSignIn() {}, rankIcon:(id, size) => '<RI ' + id + ' ' + size + '>',
    localSides:() => [env.idx], idx:0, snapN:0, netSnapshotObj:() => ({k:'st', n:++env.snapN}), netGuestSnapshot:m => log.snaps.push(wire(m)), netSend:(ch, m) => log.net.push(wire(m)),
    netClose() { log.netClose++; env.Net.role = null; }, showLoading:(on, t) => log.loading.push(on ? ['show', t] : ['hide']), setLoading:(p, t) => log.loading.push([p, t]),
    showScreen:id => log.screens.push(id), showMsg:(a, b) => log.toasts.push([a, b]), quitToMenu() { log.quit++; env.app = 'menu'; env.api.specReset(true); },
    startMatch:(m, o) => { log.starts.push([m, wire(o)]); return new Promise(res => env.pendingStarts.push(res)); }, pendingStarts:[], hudHint:h => { log.hint = h; },
    keys:{}, renderer:{domElement:{addEventListener:(t, f) => { handlers['canvas:' + t] = f; }, requestPointerLock() { log.lock++; }}}, addEventListener:(t, f) => { handlers[t] = f; },
    scene:{add() {}, remove() {}}, Clock:{tickStart:0, span:0}, readyPose:() => ({}), makeAthlete:() => ({}),
    AthleteRig:function () { this.root = new THREE.Group(); this.update = () => {}; }, THREE:globalThis.THREE, trackCalls:{n:0}, log, clearLog, timers, sockets, handlers, chans};
  env.Math = Object.create(Math); env.Math.random = mulberry32(seed);   // (its own generator: three.js draws Math.random for every object's uuid)
  env.api = new Function('scope', 'with (scope) {\n' + SPEC_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  return {api:env.api, env};
}
const fireTimers = (env, ms) => { for (const t of env.timers) if (!t.done && t.ms === ms) { t.done = true; t.f(); } };
const SPEC_IDS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'u11', 'u12'];
const SPEC_NAMES = ['Sam', 'sam', 'Zed', 'ann', 'Ann B', 'ann_b', 'ann-b', 'x.y', 'Bob1', 'bob', null, 'Dink Dawson', 'A<b>', 'A very long name for a friend here', '🥒 Pickle',
  'Élodie', 'elodie', 'émile', 'Ñora', 'nora', 'Łukasz', '🎾 Ace'];
const specMeta = (id, anon) => ({id, anon, n:pick(SPEC_NAMES), v:chance(0.85) ? '2.24.0' : '2.0.0', st:pick(['menu', 'match', 'match', 'queue', 'watch']), q:pick([null, 'casual', 'ranked', 'ranked2', 'lobby']),
  d:pick(['vs CPU · Pro', '', 'In queue · Ranked 1v1', undefined, 'Watching x', 'Online lobby']), wk:pick([null, 'wabc123', '', 'wq<>&']), av:pick([undefined, '🎾', '']), ab:pick([undefined, '#123456'])});
for (let n = 0; n < 50; n++) {
  const seed = 11000 + n, online = n % 9 !== 8, signedIn = n % 7 !== 6, myId = 'u' + RInt(1, 12);
  const {api, env} = specRig(seed), F = api.Friends;
  const cname = pick(['Pat', null, 'Ana Banana']);
  env.Cloud = {sb:online ? {channel:(name, o) => { const ch = {name, key:o.config.presence.key, h:{}, on(t, f, cb) { ch.h[f.event] = cb; return ch; }, subscribe(cb) { cb('SUBSCRIBED'); return ch; },
    track:p => { env.log.track = wire(p); return Promise.resolve(); }, presenceState:() => env.presence}; env.chans.push(ch); return ch; }, removeChannel() {},
    from:() => ({select:() => ({limit:() => env.dbErr ? Promise.resolve({error:{message:env.dbErr}}) : Promise.resolve({data:env.rows, error:null})})})} : null,
    user:signedIn ? {id:myId} : null, profile:signedIn && cname ? {username:cname} : null};
  const S = api.S(); const sv = {guestName:pick([undefined, 'Guesty', '']), avatar:pick([undefined, '🎾']), avatarBg:pick([undefined, '#ff00ff'])};
  for (const k of Object.keys(sv)) if (sv[k] !== undefined) S[k] = sv[k];
  const presence = {};
  for (let i = RInt(0, 9); i > 0; i--) { const id = chance(0.15) ? 'anon-' + RInt(100, 999) : pick(SPEC_IDS.concat([myId])); const metas = []; for (let j = RInt(1, 2); j > 0; j--) metas.push(specMeta(chance(0.9) ? id : pick([undefined, 'u99']), id.startsWith('anon'))); presence[id] = metas; }
  env.presence = presence;
  const rows = [];
  for (let i = RInt(0, 8); i > 0; i--) rows.push({id:chance(0.1) ? myId : pick(SPEC_IDS), username:pick(SPEC_NAMES), xp:pick([undefined, null, 0, 350, '1200', 'abc', 9000]), elo:pick([null, undefined, 640, '812.6', 'abc', 1450.4]),
    rank:pick([null, 0, 3, 6, 7, -1, 2.5, '4']), games:pick([0, 3, 10, 25, null, '12']), king:pick([true, false, null, 1]), elo2:pick([null, 900, 1700]), rank2:pick([null, 1, 5]), games2:pick([0, 4, 15, undefined]),
    av:pick([null, '🎾', '']), ab:pick([null, '#123456'])});
  env.rows = wire(rows); env.dbErr = chance(0.12) ? pick(['permission denied', 'timeout']) : null;
  api.friendsPresenceStart(); fireTimers(env, 0);
  const track0 = env.log.track || null; env.log.track = null;
  if (online) { const ch = env.chans[env.chans.length - 1]; ch.h.sync(); }
  const loadOn = chance(0.85); if (loadOn) { api.friendsLoad(true); drainMicrotasks(); }
  F.queue = pick([null, null, 'casual', 'ranked2', 'weird']); env.Lobby = {on:chance(0.2), auto:chance(0.5) ? {n:2} : null};
  F.msg = pick(['', '', 'x left the match.', '<b>bye</b>']);
  const ctxs = [], pres = [];
  for (let i = 0; i < 4; i++) {
    const c = {app:pick(['menu', 'game', 'loading']), mode:pick(['single', 'watch', 'host', 'guest', 'local', 'tutorial']), kind:pick(['casual', 'career', 'ranked']), lobby:chance(0.2),
      cfg:pick([null, {diff:pick(['easy', 'legend', 'nope'])}, {diff:'hard', practice:true}]), players:pick([2, 4]), peer:pick(['', 'Rival']), who:pick([null, 'Sam']), wkey:pick([null, 'wkey1'])};
    Object.assign(env, {app:c.app}); Object.assign(env.Game, {mode:c.mode, kind:c.kind, lobby:c.lobby}); env.Sim.cfg = c.cfg; env.Sim.players = new Array(c.players).fill({}); env.Net.peerName = c.peer;
    api.Spec.who = c.who; api.Watch.key = c.wkey;
    ctxs.push(c); pres.push([wire(api.myPresence()), api.matchDesc()]);
  }
  env.app = 'menu'; env.Game.mode = 'single';
  api.friendsTrack(true); fireTimers(env, 0); const track = env.log.track || null;
  const all = api.friendsAll();
  const per = all.map(f => [api.friendStatus(f), api.canWatch(f), api.friendRank(f), api.friendRank(f, true)]);
  env.els.frNote = null; env.els.frList = null; api.renderFriends();
  const view = [!env.els.frRefresh.classList.contains('hidden'), env.els.frNote.textContent + env.els.frNote.innerHTML, env.els.frList.innerHTML];
  const cards = []; for (const f of all.slice(0, 3)) { api.friendCard(f); cards.push(env.els.frCardBody.innerHTML); }
  if (rows.length) { api.friendCard(wire(Object.assign({}, rows[0], {on:null}))); cards.push(env.els.frCardBody.innerHTML); }
  emitCase('FRIENDS', [seed, online, signedIn, myId, cname, sv, presence, env.rows, env.dbErr, loadOn, F.queue, env.Lobby, F.msg, ctxs, wire(S)],
    [F.anonId, F.key, track0, wire(F.online), wire(F.list ?? null), F.err, wire(api.onlineSummary()), api.onlineText(true), api.onlineText(false), pres, track, wire(all), wire(per), view, cards]);
}
const specPeople = SPW => [...SPW.people.values()].map(p => [p.sid, p.x, p.z, p.yaw, p.n, wire(p.look), p.src, p.t]);
const specBodiesOut = SPW => [...SPW.bodies.entries()].map(([sid, b]) => [sid, b.x, b.z, b.yaw, b.ath.vel.x, b.ath.vel.z]);
const specLook = () => pick([undefined, {shirt:'#ff0000', hair:'bun'}, {shirt:'#00ff00'}, null]);
const specEvents = () => { const ev = []; for (let i = RInt(0, 4); i > 0; i--) ev.push(pick([{type:'hit', side:1, idx:0, info:{power:0.7, type:'drive', dtc:0.01, edge:false, sweet:0.9, extra:1}}, {type:'ball', e:{type:'bounce', x:1}},
  {type:'ball', e:{type:'roll'}}, {type:'sound', n:1}, {type:'rallyEnd', w:0}, {type:'sig', idx:1}, {type:'emote', e:2}])); return ev; };
// the watched player: its watch room + the spectators' bodies it collects
for (let n = 0; n < 40; n++) {
  const seed = 12000 + n, {api, env} = specRig(seed), W = api.Watch, SPW = api.SPW;
  const cname = pick(['Pat', null]), signedIn = n % 10 !== 9;
  env.Cloud = {sb:null, user:signedIn ? {id:'me'} : null, profile:cname ? {username:cname} : null};
  env.app = 'game'; env.Game.mode = pick(['single', 'host', 'guest', 'single']); env.Net.multi = chance(0.3) ? {} : null; env.Net.ts = pick([1, 0.5, 0]);
  env.Game.names = pick([['You', 'CPU'], ['You + Ana', 'Bo + Cy'], ['Ana + You', 'CPU'], null]); env.Game.pnames = pick([null, ['You', 'CPU', 'P3', null]]);
  env.Sim.cfg = {diff:'hard', target:11}; env.Sim.players = [{look:{shirt:'#123456', hair:'bun'}}, {look:null}]; env.idx = pick([0, 1]);
  const init = [env.Game.mode, !!env.Net.multi, env.Net.ts];
  const ops = [], res = [];
  const go = op => {
    ops.push(op);
    RUN_W(op);
  };
  const RUN_W = op => {
    env.clearLog(); env.trackCalls.n = 0; const sent0 = env.sockets.map(s => s.sent.length), n0 = env.sockets.length, t0 = env.timers.length;
    const [kk, a, b] = op;
    if (kk === 'start') api.watchHostStart();
    else if (kk === 'open') env.sockets[a].readyState = 1;
    else if (kk === 'recv') env.sockets[a].onmessage({data:b});
    else if (kk === 'close') env.sockets[a].onclose({code:1000});
    else if (kk === 'retry') fireTimers(env, 15000);
    else if (kk === 'stop') api.watchHostStop();
    else if (kk === 'tick') { env.now += a; env.Game.paused = !!b; env.FX.slowmo = b ? 0.5 : 1; api.specTick(a / 1000); api.watchTick(); }
    else if (kk === 'events') api.watchEvents(a);
    else if (kk === 'net') api.specNet(a);
    else if (kk === 'mode') { env.Game.mode = a; env.app = b; }
    else if (kk === 'reset') api.specReset(a);
    const sent = env.sockets.map((s, i) => s.sent.slice(sent0[i] || 0));
    api.watchBadge();
    res.push([sent, env.sockets.slice(n0).map(s => s.url), env.sockets.map(s => s.closed), env.timers.slice(t0).map(t => t.ms), env.trackCalls.n, env.log.net, env.log.toasts,
      [W.key, [...W.viewers], wire(W.names), W.matchId, wire(W.sids || {})], [env.els.watchers.classList.contains('on'), env.els.watchers.textContent],
      specPeople(SPW), specBodiesOut(SPW), !!SPW.border]);
  };
  go(['start']);
  for (let k = 0; k < 30; k++) {
    const r = RI(), cur = env.sockets.length;
    if (r < 0.05) go(['start']);
    else if (r < 0.12 && cur) go(['open', cur - 1]);
    else if (r < 0.5 && cur) {
      const from = RInt(1, 6), sock = chance(0.9) ? cur - 1 : RInt(0, cur - 1);
      const msg = pick([{_srv:'hello'}, {_srv:'join', id:from}, {_srv:'join', id:from}, {_srv:'leave', id:pick([from, RInt(1, 6), '3'])},
        {k:'whi', n:pick(['Viewer', null, 'A very long viewer name indeed', 'ann']), sid:pick(['s' + from, undefined, 's1']), look:specLook()}, {k:'wpos', sid:'s' + from, x:R(-9, 9), z:R(-12, 12), yaw:R(-3, 3)},
        {k:'wpos', sid:'s' + from, x:'2.5', z:'1', yaw:'x'}]);
      const raw = msg._srv ? JSON.stringify(msg) : pick([from + '|', from + '|', 'x|', '123456|']) + JSON.stringify(msg);
      go(['recv', sock, chance(0.04) ? pick(['garbage', 'null', '"s"', '3|[1]']) : raw]);
    }
    else if (r < 0.56 && cur) go(['close', chance(0.8) ? cur - 1 : RInt(0, cur - 1)]);
    else if (r < 0.6) go(['retry']);
    else if (r < 0.63) go(['stop']);
    else if (r < 0.8) go(['tick', pick([16, 40, 60, 200, 1500, 4000]), pick([0, 0, 0, 1])]);
    else if (r < 0.86) go(['events', specEvents()]);
    else if (r < 0.94) go(['net', pick([{k:'specs', l:[['p1', 1.234, 5.678, 0.5], ['p2', null, 2, 1], 'bad', [SPW.sid, 0, 0, 0]]}, {k:'specs', l:'x'}, {k:'speclook', sid:'p1', n:'Peer one', look:{shirt:'#abcdef'}}, {k:'speclook', n:'nosid'}])]);
    else if (r < 0.97) go(['mode', pick(['single', 'host', 'guest', 'watch']), pick(['game', 'game', 'menu'])]);
    else go(['reset', chance(0.5)]);
  }
  emitCase('WATCH', [seed, signedIn, cname, env.Game.names, env.Game.pnames, env.idx, init, wire(ops)], res);
}
// the spectator: joining, the match feed, walking round the court, the other spectators' bodies
for (let n = 0; n < 40; n++) {
  const seed = 13000 + n, {api, env} = specRig(seed), SP = api.Spec, SPW = api.SPW;
  const cname = pick(['Pat', null]);
  env.Cloud = {sb:null, user:{id:'me'}, profile:cname ? {username:cname} : null};
  env.Net.role = pick([null, null, 'host']); env.Game.mode = 'single'; const role0 = env.Net.role;
  const S = api.S(); S.shirt = pick(['#112233', '#ffffff']);
  const boxes = []; for (let i = RInt(0, 5); i > 0; i--) { const x = R(2, 9), z = R(-12, 12), w = R(0.2, 3), d = R(0.2, 3), y = pick([-0.5, 0, 0.3, 1.9]); boxes.push({min:{x, y, z}, max:{x:x + w, y:y + R(0.1, 2.5), z:z + d}}); }
  Arena.boxes = boxes;
  const friend = () => ({id:'u2', name:pick(['Ann', 'Bo Bo', null]), on:chance(0.9) ? {st:'match', v:chance(0.92) ? '2.24.0' : '2.0.0', wk:pick(['wroom1', 'wroom1', 'wroom2', 'w a/b', '']), d:'vs CPU'} : null});
  const ops = [], res = [];
  const go = op => { ops.push(op); RUN_S(op); };
  const cam = {position:{set(x, y, z) { cam.p = [x, y, z]; }}, rotation:{set(a, b, c, o) { cam.r = [a, b, c, o]; }}, fov:60, updateProjectionMatrix() {}, userData:{}};
  const RUN_S = op => {
    env.clearLog(); const sent0 = env.sockets.map(s => s.sent.length), n0 = env.sockets.length, t0 = env.timers.length, ev0 = env.Sim.events.length; let camOut = null;
    const [kk, a, b, c] = op;
    if (kk === 'spectate') api.spectate(a);
    else if (kk === 'open') env.sockets[a].readyState = 1;
    else if (kk === 'recv') env.sockets[a].onmessage({data:b});
    else if (kk === 'close') env.sockets[a].onclose({code:b});
    else if (kk === 'giveup') fireTimers(env, 20000);
    else if (kk === 'loaded') { const res0 = env.pendingStarts.shift(); if (res0) { env.app = 'game'; env.Game.mode = 'watch'; api.specReset(); api.specWalkStart(); res0(); drainMicrotasks(); } }
    else if (kk === 'walk') {
      env.now += a; env.keys = a ? b : {}; env.Game.paused = !!c; cam.p = null; cam.r = null; cam.fov = 60;
      const drew = api.specWalkCamera(cam, a / 1000); camOut = drew ? [cam.p, cam.r.slice(0, 3), cam.fov] : false; api.specTick(a / 1000);
    }
    else if (kk === 'mouse') {
      env.document.pointerLockElement = op[4] ? env.renderer.domElement : null;
      if (a === 'down') env.handlers['canvas:mousedown'](); else if (a === 'up') env.handlers.mouseup(); else env.handlers.mousemove({movementX:b, movementY:c});
    }
    else if (kk === 'keyV') { env.document.pointerLockElement = b ? env.renderer.domElement : null; env.handlers.keydown({code:'KeyV', repeat:a}); }
    else if (kk === 'replay') { env.Replay.on = a; env.FX.replay = a; }
    else if (kk === 'tick') { env.now += a; api.specTick(a / 1000); }
    else if (kk === 'quit') { env.app = 'menu'; api.spectateStop(); api.specReset(true); }
    const sent = env.sockets.map((s, i) => s.sent.slice(sent0[i] || 0));
    res.push([sent, env.sockets.slice(n0).map(s => s.url), env.sockets.map(s => s.closed), env.timers.slice(t0).map(t => t.ms), env.log.starts, env.log.snaps, env.Sim.events.slice(ev0),
      env.log.loading, env.log.screens, env.log.quit, env.log.netClose, env.Net.role, env.api.Friends.msg, [env.els.frCard.classList.contains('on')], env.log.hint, [env.log.lock, env.log.unlock],
      [SP.key, SP.who, SP.matchId ?? '__undefined__', !!SP.pending, SP.loading], [SPW.on, SPW.fp, SPW.sid, SPW.x, SPW.z, SPW.yaw, SPW.pitch, SPW.vx ?? 0, SPW.vz ?? 0, SPW.dragging],
      camOut, specPeople(SPW), specBodiesOut(SPW), !!SPW.border, env.app]);
  };
  go(['spectate', friend()]);
  const keySets = [{}, {KeyW:true}, {KeyW:true, ShiftLeft:true}, {KeyS:true, KeyA:true}, {KeyD:true, KeyQ:true}, {ArrowLeft:true, ArrowUp:true}, {KeyE:true}];
  for (let k = 0; k < 44; k++) {
    const r = RI(), cur = env.sockets.length;
    if (r < 0.03) go(['spectate', friend()]);
    else if (r < 0.1 && cur) go(['open', cur - 1]);
    else if (r < 0.42 && cur) {
      const msg = chance(0.04) ? {_srv:'left'} : pick([{_srv:'hello'}, {_srv:'hello'}, {k:'wstart', id:pick([1, 1, 2, 3, undefined]), cfg:{diff:'hard'}, looks:[{}], names:['Pat', 'CPU'], idx:0, who:'Pat'},
        {k:'st', t:1}, {k:'ev', ev:[{type:'hit'}, {type:'sound'}]}, {k:'ev', ev:'x'}, {k:'wspec', l:[['q1', R(-9, 9), R(-12, 12), R(-3, 3)], ['q2', 1, 2, 3], [SPW.sid || 'sZ', 0, 0, 0]]},
        {k:'wlook', sid:pick(['q1', 'q2', 'q3']), n:pick(['Q', null]), look:specLook()}]);
      go(['recv', chance(0.9) ? cur - 1 : RInt(0, cur - 1), chance(0.04) ? pick(['bad', 'null', '[]']) : JSON.stringify(msg)]);
    }
    else if (r < 0.435 && cur) go(['close', chance(0.85) ? cur - 1 : RInt(0, cur - 1), pick([1000, 4006, 4002])]);
    else if (r < 0.45) go(['giveup']);
    else if (r < 0.56) go(['loaded']);
    else if (r < 0.82) go(['walk', pick([16, 16, 33, 100, 500]), pick(keySets), chance(0.1)]);
    else if (r < 0.88) go(['mouse', pick(['down', 'up', 'move', 'move']), R(-200, 200), R(-150, 150), chance(0.4)]);
    else if (r < 0.92) go(['keyV', chance(0.15), chance(0.5)]);
    else if (r < 0.95) go(['replay', chance(0.3)]);
    else if (r < 0.97) go(['tick', 4000]);
    else go(['quit']);
  }
  Arena.boxes = [];
  emitCase('SPEC', [seed, cname, role0, wire(S), boxes, wire(ops)], res);
}
{ // the friends list's name order (localeCompare on lowercased names)
  const pool = SPEC_NAMES.filter(x => x != null).concat(['élodie', 'ELODIE', 'Émile', 'emile', 'Zoë', 'zoe', 'Ångström', 'angstrom', 'ß', 'ss', '🥒', '🎾', '👁 Watch', 'a b', 'ab', 'a-b', 'a_b', 'A1', 'a2', '', 'x~', 'x$', 'x0']);
  const pairs = [['Élodie', 'élodie'], ['ÉMILE', 'émile'], ['Zoë', 'ZOË'], ['Ångström', 'ångström'], ['ÆON', 'æon'], ['Łukasz', 'łukasz']];
  for (let i = 0; i < 400; i++) pairs.push([pick(pool), pick(pool)]);
  emitCase('LOCALECMP', pairs, pairs.map(([x, y]) => Math.sign(String(x).toLowerCase().localeCompare(String(y).toLowerCase()))));
}
{ // the rope's posts (regulation court)
  const {api} = specRig(1); api.specBorderShow(true);
  const im = api.SPW.border.children[0], a = im.instanceMatrix.array, out = [];
  for (let i = 0; i < im.count; i++) out.push([a[i * 16 + 12], a[i * 16 + 14]]);
  emitCase('SPECPOSTS', null, out);
}

// ---------------------------------------------------------------- HUD (src/ui/hud.js)
const HUD_SRC = slice('src/ui/hud.js', 'const HUD = {', null) + slice('src/main.js', 'function chargeLevel(k)', 'function chargeStart') +
  '\nreturn {HUD, hudShow, hudHitResult, hudUpdate, hudEmote, callout, hudHint};';
for (let n = 0; n < 14; n++) {
  const seed = 9500 + n, np = n % 3 === 1 ? 4 : 2, mode = pick(['single', 'single', 'local', 'host', 'guest']), diff = pick(['easy', 'medium', 'hard']);
  const local = mode === 'local' ? (np === 4 ? [0, 2] : [0, 1]) : mode === 'guest' ? [1] : [0];
  const bestOf = chance(0.4) ? 3 : 1, practice = chance(0.15), via = pick(['p2p', 'relay', 'server']);
  const looks = Array.from({length:np}, () => ({paddleShape:pick(['round', 'wide']), height:R(0.9, 1.1), sig:pick(['super', 'freeze', 'feather', 'thunder', 'moon', 'banana', 'bogus'])}));
  const names = np === 4 ? ['You + Sam', 'Kai + Nalu'] : ['You', 'Kai'], pnames = chance(0.5) ? (np === 4 ? ['You', 'Kai', '', 'Nalu'] : ['', 'Kai']) : null;
  const els = {}, el = id => els[id] || (els[id] = {id, textContent:'', innerHTML:'', style:{}, offsetWidth:0,
    classList:{s:new Set(), toggle(c, on) { if (on === undefined) on = !this.s.has(c); on ? this.s.add(c) : this.s.delete(c); }, add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); }}});
  const on = id => el(id).classList.s.has('on');
  let clock = 1000, held = [{power:false, curve:0}, {power:false, curve:0}];
  const W = 1280, vs = mode === 'local' ? (np === 4 ? [{x:0, w:1, ks:[0, 1]}] : [{x:0, w:0.5, ks:[0]}, {x:0.5, w:0.5, ks:[1]}]) : [{x:0, w:1, ks:[0]}];   // (local doubles: one shared camera)
  class V3c { set() { return this; } project() { this.x = 0; this.y = 0; this.z = 0; return this; } }
  const env = {$:el, Game:{mode, names, pnames, local}, Net:{rtt:0, via}, Visual:{rigs:[]}, S:{}, Charge:[null, null],
    heldMods:i => held[i], views:() => vs, innerWidth:W, innerHeight:720, THREE:{Vector3:V3c}, performance:{now:() => clock},
    BATTLE_SLOW:0.5, CHARGE_T:0.7, SERVE_FILL:1.2};
  const H = new Function('scope', 'with (scope) {\n' + HUD_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff, target:5, bestOf, practice}, looks, looks.map(() => 'ai'));
  H.hudShow(true);
  const ops = [], out = []; let ticks = 0;
  while (Match.state !== 'over' && ticks < 120 * 70) {
    simTick(); ticks++;
    const evs = [];
    for (const e of Sim.events) if (e.type === 'hit') { H.hudHitResult(e.idx ?? e.side, e.info); evs.push([e.idx ?? e.side, e.info ? JSON.parse(JSON.stringify(e.info)) : null]); }
    Sim.events.length = 0;
    const op = {}; if (evs.length) op.hits = evs;
    if (chance(0.01)) { op.callout = 1; H.callout('POINT', '', 'good'); }
    if (chance(0.005)) { op.hint = chance(0.5) ? R(1, 4) : 0; H.hudHint('x', op.hint); }
    if (chance(0.008)) { op.emote = [RInt(0, np - 1), pick(['GG!', 'Nice shot!', 'x'])]; H.hudEmote(op.emote[0], op.emote[1]); }
    if (chance(0.02)) { op.held = [RInt(0, 1), chance(0.5), RInt(-1, 1)]; held[op.held[0]] = {power:op.held[1], curve:op.held[2]}; }
    if (chance(0.02)) { const k = RInt(0, 1); op.charge = chance(0.3) ? [k] : [k, Sim.t - R(0, 1.6), chance(0.4)]; env.Charge[k] = op.charge.length > 1 ? {t0:op.charge[1], serve:op.charge[2], power:false} : null; }
    if (chance(0.03)) { op.rtt = R(0.01, 0.4); env.Net.rtt = op.rtt; }
    if (chance(0.006)) { op.pop = [RInt(0, np - 1), chance(0.1) ? null : {edge:chance(0.2), dive:chance(0.3), drive:chance(0.3), curve:pick([0, -1, 1, 0.5]), sweet:R(0.7, 1), qT:R(0.8, 1),
      serveZone:pick([undefined, '', 'perfect', 'weak', 'full']), power:chance(0.1) ? undefined : R(0, 1)}]; H.hudHitResult(op.pop[0], op.pop[1]); }
    if (chance(0.004)) { op.sig = [RInt(0, np - 1), pick([0.4, 0.99, 1, 1.2]), chance(0.4)]; Sim.players[op.sig[0]].sig = op.sig[1]; Sim.players[op.sig[0]].sigArmed = op.sig[2]; }
    op.rd = R(8, 40); clock += op.rd; op.dt = R(0.005, 0.05);
    H.hudUpdate(op.dt);
    ops.push(op);
    if (ticks % 3 === 0) {
      const t = id => el(id).textContent;
      const rec = [ticks, t('call'), t('sinfo'), on('sd0'), on('sd1'), el('g0').innerHTML, el('g1').innerHTML, t('ping'), on('callout'), el('hint').style.opacity];
      for (const i of [0, 1]) rec.push([t('mode' + i), on('mode' + i)]);
      for (const k of [0, 1]) {
        rec.push(on('chg' + k) ? [el('chgFill' + k).style.width, el('chg' + k).classList.s.has('full'), el('chg' + k).classList.s.has('charging'), t('chgRes' + k), el('chgRes' + k).style.color] : 0);
        rec.push(on('sbar' + k) ? [el('sbFill' + k).style.height, el('sbar' + k).classList.s.has('green'), el('sbar' + k).classList.s.has('full'), el('sbar' + k).style.left] : 0);
        rec.push(on('sig' + k) ? [t('sigName' + k), el('sigFill' + k).style.width, el('sig' + k).classList.s.has('full'), el('sig' + k).classList.s.has('armed'), t('sigKey' + k), el('sig' + k).style.left, el('sig' + k).style.right] : 0);
      }
      for (let i = 0; i < 4; i++) rec.push(on('emo' + i) ? t('emo' + i) : 0);
      out.push(rec);
    }
  }
  emitCase('HUD', [seed, np, mode, local, diff, bestOf, practice, via, looks.map(l => [l.paddleShape, l.height, l.sig]), names, pnames, ops],
    [out, ticks, Match.score.slice()]);
}

// ---------------------------------------------------------------- audio (src/audio.js: game events -> sounds, footsteps, music, volumes)
const AUDIO_SRC = slice('src/audio.js', 'function audioVolumes()', '// Looping buffer') + slice('src/audio.js', 'function musicWanted()', 'function audioMusic(on)') +
  slice('src/audio.js', 'const SURF_OUT', null) + '\nreturn {audioVolumes, sndPlay, musicWanted, audioOnEvent, audioFrame};';
const SND_NAMES = ['hit_soft_0', 'hit_soft_1', 'hit_med_0', 'hit_med_1', 'hit_hard_0', 'hit_hard_1', 'hit_edge', 'bounce_court_0', 'bounce_court_1', 'bounce_wood_0',
  'bounce_wood_1', 'bounce_soft_0', 'bounce_soft_1', 'net', 'net_tape', 'step_0', 'step_1', 'step_2', 'squeak_0', 'squeak_1', 'squeak_2', 'point_win', 'point_lose',
  'ui_click', 'crowd_cheer', 'crowd_aww', 'crowd_clap', 'music_main', 'music_drive'];
for (let n = 0; n < 16; n++) {
  const seed = 9700 + n, np = n % 4 === 3 ? 4 : 2, diff = pick(['easy', 'medium', 'hard']);
  const map = pick([null, 'stadium', 'gym', 'park', 'beach', 'rooftop', 'wimbledon']), mode = pick(['single', 'single', 'local', 'host', 'guest', 'watch']), localSide = RInt(0, 1);
  const S = {}; for (const k of ['volMaster', 'volSfx', 'volAmb', 'volMusic']) if (chance(0.7)) S[k] = chance(0.1) ? null : R(0, 1);
  const played = [], node = () => ({connect(x) { this.to = x; }});
  const ctx = {state:'running', currentTime:0, listener:{},
    createBufferSource:() => Object.assign(node(), {playbackRate:{value:1}, start() { const g = this.to, pn = g.to && g.to.isPanner ? g.to : null;
      played.push([this.buffer, this.playbackRate.value, g.gain.value, pn ? [pn.positionX.value, pn.positionY.value, pn.positionZ.value] : null, (pn || g).to.bus]); }}),
    createGain:() => Object.assign(node(), {gain:{value:1}}),
    createPanner:() => Object.assign(node(), {isPanner:true, positionX:{value:0}, positionY:{value:0}, positionZ:{value:0}})};
  const gainNode = bus => ({bus, gain:{value:-1, setTargetAtTime(v) { this.value = v; }}});
  const SND = {ctx, ready:true, buf:{}, master:gainNode('master'), bus:{sfx:gainNode('sfx'), amb:gainNode('amb'), music:gainNode('music')},
    feet:[0, 1, 2, 3].map(() => ({acc:0, v:null, cd:0}))};
  for (const nm of SND_NAMES) SND.buf[nm] = nm;
  const vis = Array.from({length:np}, () => true);
  const env = {SND, S, app:'game', Game:{mode, localSide}, MapFX:{id:map}, FX:{cam:null}, camera:null, Visual:{rigs:vis.map(() => ({root:{visible:true}}))},
    audioMusicTrack() {}, Math:Object.create(Math)};
  env.Math.random = mulberry32(seed + 1);
  const A = new Function('scope', 'with (scope) {\n' + AUDIO_SRC + '\n}')(new Proxy(env, {has:(t, k) => k in t, get:(t, k) => t[k], set:(t, k, v) => { t[k] = v; return true; }}));
  const fixed = [];
  for (const g of [false, true]) { env.app = g ? 'game' : 'menu'; A.audioVolumes(); fixed.push([SND.master.gain.value, SND.bus.sfx.gain.value, SND.bus.amb.gain.value, SND.bus.music.gain.value]);
    for (const tr of [undefined, '', 'auto', '1', '2']) { S.musicTrack = tr; fixed.push(A.musicWanted()); } }
  delete S.musicTrack; env.app = 'game';
  Math.random = mulberry32(seed); setArenaColliders([]);
  simInit({diff, target:4, bestOf:1}, Array.from({length:np}, () => ({paddleShape:'round', height:1, sig:'super'})), Array.from({length:np}, () => 'ai'));
  const ops = [], out = []; let ticks = 0;
  while (Match.state !== 'over' && ticks < 120 * 60) {
    simTick(); ticks++;
    for (const e of Sim.events) A.audioOnEvent(e);
    Sim.events.length = 0;
    const op = {};
    if (chance(0.006)) { const t = pick(['wall', 'bounce', 'net', 'tape', 'rallyEnd', 'hit']);
      op.ev = t === 'rallyEnd' ? {type:t, final:chance(0.2), reason:pick(['POINT', 'OUT', 'FAULT']), winner:RInt(0, 1), tutorial:chance(0.1) || undefined}
        : t === 'hit' ? {type:t, side:0, info:chance(0.2) ? undefined : {p:{x:R(-3, 3), y:R(0.2, 2), z:R(-7, 7)}, power:chance(0.2) ? 0 : R(0, 1), sweet:chance(0.3) ? null : R(0, 1), type:pick(['dink', 'ground', 'overhead']), drive:chance(0.2), edge:chance(0.1)}}
        : {type:'ball', e:{type:t, x:R(-6, 6), z:R(-10, 10), y:chance(0.3) ? undefined : R(0, 3), impact:chance(0.2) ? undefined : R(0, 12)}};
      op.ev = JSON.parse(JSON.stringify(op.ev)); A.audioOnEvent(op.ev); }
    ops.push(op);
    if (played.length) { out.push([ticks, played.slice()]); played.length = 0; }
  }
  // footsteps + squeaks on scripted motion (the two sims' positions differ by ~1e-15, enough to move a footfall by a tick)
  const vel = Sim.players.map(() => ({x:0, z:0})), feetOps = [];
  for (let f = 0; f < 900; f++) {
    const op = {dt:chance(0.03) ? 0 : R(0.004, 0.04), p:[]};
    if (chance(0.01)) { op.vis = [RInt(0, np - 1), chance(0.6)]; env.Visual.rigs[op.vis[0]].root.visible = op.vis[1]; }
    Sim.players.forEach((a, i) => {
      const v = vel[i];
      if (chance(0.02)) { v.x = -v.x * R(0, 1); v.z = -v.z * R(0, 1); } else if (chance(0.05)) { v.x = R(-6, 6); v.z = R(-4, 4); } else { v.x += R(-0.3, 0.3); v.z += R(-0.3, 0.3); }
      a.vel.x = v.x; a.vel.z = v.z; a.pos.x += v.x * op.dt; a.pos.z += v.z * op.dt;
      op.p.push([a.vel.x, a.vel.z, a.pos.x, a.pos.z]);
    });
    A.audioFrame(op.dt); feetOps.push(op);
    if (played.length) { out.push([-f, played.slice()]); played.length = 0; }
  }
  ops.push(feetOps);
  emitCase('AUDIO', [seed, np, diff, map, mode, localSide, S, ops], [fixed, out, ticks]);
}

print(lines.join('\n'));
