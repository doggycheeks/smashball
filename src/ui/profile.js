// ======================= PROFILE: level, rating, the top-right player card =======================
// v2.0. Every finished match gives XP (levels). The rating (2.00 - 8.00, pickleball style, starts at 2.50) moves
// only in competitive matches - Ranked (online) and Career - by an Elo-style update weighted by the opponent's
// strength. Everything lives in S.prof (saved locally, and synced with the account like the other settings;
// a sign-in keeps whichever record is further along, see cloud.js).
const AVATARS = ['🥒', '🏓', '🔥', '⚡', '🐸', '🦊', '🐼', '🦖', '🌵', '🍉', '🍋', '🥑', '👑', '🎯', '🚀', '🦈'];
const AVATAR_BG = ['#5ec4ad', '#f4c542', '#e76f51', '#7c3aed', '#2563eb', '#ec4899', '#22c55e', '#334155'];

// (v2.5: the ranks and ELO are in src/core/ranking.js)
// v2.2 titles: earned from what you've done (S.prof counters), chosen in Customize -> Personality
const TITLES = [
  ['rookie', 'Rookie', () => true, 'Everyone starts here'],
  ['rallyrat', 'Rally Rat', P => levelOf(P.xp).level >= 3, 'Reach level 3'],
  ['regular', 'Kitchen Regular', P => P.won >= 5, 'Win 5 matches'],
  ['sweet', 'Sweet Spot', P => (P.perf || 0) >= 50, 'Hit 50 sweet-spot shots'],
  ['floor', 'Floor Burner', P => (P.dives || 0) >= 15, 'Make 15 diving hits'],
  ['sigstar', 'Signature Star', P => (P.sigs || 0) >= 15, 'Use 15 signature moves'],
  ['duo', 'Doubles Duo', P => (P.dblWins || 0) >= 5, 'Win 5 doubles matches'],
  ['slayer', 'Legend Slayer', P => (P.legendWins || 0) >= 1, 'Beat a Legend'],
  ['local', 'Local Legend', () => S.career.trophies.includes('park'), 'Win the Sunnyside Open'],
  ['gold', 'Gold Standard', P => (P.bestElo || 0) >= RANKS[2].min, 'Reach Gold in ranked'],
  ['tour', 'Tour Champion', () => S.career.trophies.length >= 5, 'Win every career tour'],
  ['champ', 'Champion', P => (P.bestElo || 0) >= RANKS[6].min, 'Reach Champion in ranked'],
  ['dev', 'DEV', () => isDev(), 'Game developers only']];
// v2.13.1 DEV title: only the game's developer accounts. The list holds one-way hashes of their account ids (the repo
// is public: no ids or names in it); devHash(id) of a new developer's account id goes in DEV_HASH.
const DEV_HASH = ['14x6kjq4khc', '2zeturnoeg'];
function devHash(str, seed = 0x5eed) {   // cyrb53
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
function isDev() { return typeof Cloud !== 'undefined' && !!Cloud.user && DEV_HASH.includes(devHash(String(Cloud.user.id))); }
const titleName = id => (TITLES.find(t => t[0] === id) || TITLES[0])[1];
const titleOpen = id => { const t = TITLES.find(x => x[0] === id); return !!t && t[2](S.prof); };
// v2.2 unlockable colour packs (shirt / shorts / paddle), by level
const COLOR_PACKS = [
  {name:'Neon', need:'Level 3', level:3, cols:['#39ff14', '#ff2bd6', '#00f0ff', '#fff01f']},
  {name:'Pastel', need:'Level 6', level:6, cols:['#ffc8dd', '#bde0fe', '#caffbf', '#ffd6a5']},
  {name:'Metallic', need:'Level 10', level:10, cols:['#d4af37', '#c9ccd1', '#b87333', '#e5e4e2']}];
function packColors(open) { const L = levelOf(S.prof.xp).level; return COLOR_PACKS.filter(p => (L >= p.level) === open).flatMap(p => p.cols.map(c => ({c, need:p.name + ' pack: ' + p.need}))); }
// XP needed to go from level L to L + 1 (300, 400, 500 ...): level 10 takes ~6.3k XP in all
const xpStep = L => 300 + 100 * (L - 1);
function levelOf(xp) {
  let L = 1, need = xpStep(1);
  while (xp >= need) { xp -= need; L++; need = xpStep(L); }
  return {level:L, into:xp, need};
}
function profName() { return (typeof cloudName === 'function' && cloudName()) || S.guestName || 'PLAYER'; }

// The match is over: XP for everyone, rating for ranked / career. Returns lines for the results card.
// won: this machine's player won · kind: casual|ranked|career. (v2.5: ranked ELO is applied in src/ui/ranked.js;
// the old 2.00-8.00 rating no longer changes.)
function profileMatchEnd(won, myPts, kind) {
  const P = S.prof, before = levelOf(P.xp);
  const dBonus = {easy:0, medium:20, hard:40, legend:60}[Sim.cfg.diff] || 0;
  const xp = 60 + 5 * Math.min(30, myPts | 0) + (won ? 80 : 0) + (kind === 'casual' ? dBonus * 0.5 : dBonus) + (kind === 'ranked' ? 40 : kind === 'career' ? 30 : 0);
  P.xp += Math.round(xp); P.played++; if (won) P.won++;
  const out = {xp:Math.round(xp), levelUp:0};
  if (kind === 'ranked') P.ranked++;
  const after = levelOf(P.xp); out.levelUp = after.level - before.level; out.level = after.level;
  save(); renderProfileCard();
  return out;
}

// v2.23.5 lifetime Career stats (top bar -> Career stats): added once per finished match, from the same block as
// profileMatchEnd (not local two-player, not the tutorial, not spectating). `my` = Game.my (your own hits, rallies).
function profileStatsAdd(won, my, winners, errors, secs) {
  const P = S.prof, m = my || {}, n = v => (+v || 0);
  P.hits = n(P.hits) + n(m.hits); P.perfectHits = n(P.perfectHits) + n(m.perfect);
  P.ralliesWon = n(P.ralliesWon) + n(m.won); P.ralliesLost = n(P.ralliesLost) + n(m.lost);
  P.winners = n(P.winners) + n(winners); P.errors = n(P.errors) + n(errors);
  P.longestRally = Math.max(n(P.longestRally), n(m.longest)); P.bestPower = Math.max(n(P.bestPower), n(m.best));
  P.streak = won ? n(P.streak) + 1 : 0; P.bestStreak = Math.max(n(P.bestStreak), P.streak);
  P.timePlayed = n(P.timePlayed) + Math.max(0, Math.min(3600, n(secs)));
  save();
}

function renderProfileCard() {
  const el = $('profCard'); if (!el) return;
  if (isDev() && !S.devTitleV2131) { S.devTitleV2131 = true; if (!S.title || S.title === 'rookie') S.title = 'dev'; save(); }   // a developer's first sign-in: wear DEV once (they can change it)
  const L = levelOf(S.prof.xp);
  $('profAv').textContent = S.avatar || '🥒'; $('profAv').style.background = S.avatarBg || '#5ec4ad';
  $('profName').innerHTML = esc0(profName().toUpperCase()) + (isDev() && S.title === 'dev' ? ' <span class="devTag">DEV</span>' : '');
  const rec = rankedRecord(S.prof), king = typeof isMeKingFor === 'function' && isMeKingFor(rec), rk = RANKS[rec.rank];
  $('profInfo').innerHTML = 'Level ' + L.level + ' · <b style="color:' + (king ? PICKLE_KING.col : rk.col) + '">' + (king ? '👑 Pickle King' : rk.name) + '</b> · ' + rec.elo + ' ELO';
  const pk = typeof packsTotal === 'function' ? packsTotal() : 0;   // v2.9 unopened ranked packs
  if (pk) $('profInfo').innerHTML += '<span class="profPacks" title="Unopened ranked packs (Play → Ranked)">🎁 ' + pk + '</span>';
  $('profBar').style.width = Math.round(L.into / L.need * 100) + '%';
  el.title = L.into + ' / ' + L.need + ' XP to level ' + (L.level + 1);
  coinPillUpdate();
}
// ---- v2.25 coins (rules in src/core/shop.js) ----
function coinPillUpdate() {
  const el = document.getElementById('coinPill'); if (!el) return;
  el.innerHTML = '<i class="coinIco"></i><b>' + Math.floor(+S.prof.coins || 0).toLocaleString('en-US') + '</b>';
  el.title = 'Coins: win matches and claim your daily coins, spend them in the Shop';
}
// a short message bottom right for a few seconds (v2.25)
function toast(msg, ms) {
  document.querySelectorAll('.toastMsg').forEach(o => o.remove());   // (one at a time: two would sit on top of each other)
  const t = document.createElement('div'); t.className = 'toastMsg'; t.textContent = msg; document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('on'));
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 400); }, ms || 4200);
}
// the starter gift, once per progress record (at boot, and when the account sync brings in a record from before v2.25)
function coinsBoot() {
  if (!coinStarter(S.prof)) return;
  save(); coinPillUpdate();
  toast(STARTER_COINS + ' coins to start your collection. Open the Shop!');
}
// A finished match: the coins for a win (src/core/shop.js decides), added to the save; returns the results-card line.
// Who is human: a lobby's seats (Game.humans, sent by the host), else the match's controls (an online 1v1 opponent is 'remote').
function gameOverCoins(won) {
  const me = Sim.players[localSides()[0]] || Sim.players[0];
  const humans = Array.isArray(Game.humans) ? Game.humans : Sim.players.map(p => (Sim.ctrl[p.idx] || 'ai') !== 'ai');
  const m = coinsMatchInput(Game.mode, Game.kind, !!Sim.cfg.practice, !!Game.hacked, Sim.cfg.diff, humans, Sim.players.map(p => p.side), me.side);
  m.won = !!won;
  const c = coinsForMatch(m);
  if (!c) return won || Game.mode === 'watch' ? '' : '<div class="dim">Win to earn coins</div>';
  addCoins(S.prof, c); save(); coinPillUpdate();
  const lvl = (OPTS.diff.find(d => d[0] === Sim.cfg.diff) || [0, 'Legend+'])[1];
  return `<div><b>+${c} coins</b> · ${m.humanOpp ? 'online win' : 'win vs ' + lvl + ' CPU'}</div>`;
}
// avatar picker (click the card)
function openProfile() {
  const box = $('avPick'); box.innerHTML = '';
  const g = document.createElement('div'); g.className = 'avGrid';
  for (const a of AVATARS) {
    const b = document.createElement('button'); b.className = 'avTile' + (a === S.avatar ? ' on' : ''); b.textContent = a; b.style.background = S.avatarBg;
    b.onclick = () => { S.avatar = a; save(); renderProfileCard(); openProfile(); }; g.appendChild(b);
  }
  box.appendChild(g);
  const c = document.createElement('div'); c.className = 'swatches'; c.style.marginTop = '12px';
  for (const col of AVATAR_BG) {
    const s = document.createElement('div'); s.className = 'sw' + (col === S.avatarBg ? ' on' : ''); s.style.background = col;
    s.onclick = () => { S.avatarBg = col; save(); renderProfileCard(); openProfile(); }; c.appendChild(s);
  }
  box.appendChild(c);
  const L = levelOf(S.prof.xp), P = S.prof;
  $('avStats').innerHTML = `<b>${esc0(profName())}</b> · Level ${L.level} (${L.into} / ${L.need} XP) · ${RANKS[rankedRecord(P).rank].name} ${rankedRecord(P).elo} ELO` +
    `<br><span class="dim">${P.played} matches · ${P.won} wins · best ELO ${P.bestElo || rankedRecord(P).elo} · ${S.career.trophies.length} trophies</span>` +
    (typeof cloudName === 'function' && cloudName() ? '' : '<br><span class="dim">Sign in (Career stats → Account) to keep your name, level and rating on every computer.</span>');
  $('profile').classList.add('on');
}
const esc0 = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
$('profCard').addEventListener('click', openProfile);
$('profClose').addEventListener('click', () => $('profile').classList.remove('on'));
renderProfileCard();
