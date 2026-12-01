// ======================= PROFILE: level, rating, the top-right player card =======================
// v2.0. Every finished match gives XP (levels). The rating (2.00 - 8.00, pickleball style, starts at 2.50) moves
// only in competitive matches - Ranked (online) and Career - by an Elo-style update weighted by the opponent's
// strength. Everything lives in S.prof (saved locally, and synced with the account like the other settings;
// a sign-in keeps whichever record is further along, see cloud.js).
const AI_RATING = {easy:2.5, medium:3.25, hard:4.0, legend:4.75};
const AVATARS = ['🥒', '🏓', '🔥', '⚡', '🐸', '🦊', '🐼', '🦖', '🌵', '🍉', '🍋', '🥑', '👑', '🎯', '🚀', '🦈'];
const AVATAR_BG = ['#5ec4ad', '#f4c542', '#e76f51', '#7c3aed', '#2563eb', '#ec4899', '#22c55e', '#334155'];

// v2.2 ranked tiers by rating
const TIERS = [[2.75, 'Bronze', '#d08a4f'], [3.25, 'Silver', '#c9d2de'], [3.75, 'Gold', '#f4c542'], [4.25, 'Platinum', '#5ee0d0'],
  [4.75, 'Diamond', '#7cc4ff'], [99, 'Champion', '#ff6bd6']];
function tierOf(r) { const t = TIERS.find(x => r < x[0]); return {name:t[1], col:t[2]}; }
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
  ['gold', 'Gold Standard', P => (P.best || P.rating) >= 3.25, 'Reach Gold'],
  ['tour', 'Tour Champion', () => S.career.trophies.length >= 5, 'Win every career tour'],
  ['champ', 'Champion', P => (P.best || P.rating) >= 4.75, 'Reach the Champion tier']];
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
// won: this machine's player won · opp: {rating} (online: the other player's, AI: its level's) · kind: casual|ranked|career
function profileMatchEnd(won, myPts, kind, oppRating) {
  const P = S.prof, before = levelOf(P.xp), r0 = P.rating;
  const dBonus = {easy:0, medium:20, hard:40, legend:60}[Sim.cfg.diff] || 0;
  const xp = 60 + 5 * Math.min(30, myPts | 0) + (won ? 80 : 0) + (kind === 'casual' ? dBonus * 0.5 : dBonus) + (kind === 'ranked' ? 40 : kind === 'career' ? 30 : 0);
  P.xp += Math.round(xp); P.played++; if (won) P.won++;
  const out = {xp:Math.round(xp), levelUp:0, rating:null};
  if (kind === 'ranked' || kind === 'career') {
    const E = 1 / (1 + Math.pow(10, ((oppRating || 3) - P.rating) / 1.0)), K = kind === 'ranked' ? 0.12 : 0.08;
    P.rating = clamp(P.rating + K * ((won ? 1 : 0) - E), 2.0, 8.0);
    if (kind === 'ranked') P.ranked++;
    out.rating = {from:r0, to:P.rating};
  }
  P.best = Math.max(P.best || 0, P.rating);
  const after = levelOf(P.xp); out.levelUp = after.level - before.level; out.level = after.level;
  save(); renderProfileCard();
  return out;
}

function renderProfileCard() {
  const el = $('profCard'); if (!el) return;
  const L = levelOf(S.prof.xp);
  $('profAv').textContent = S.avatar || '🥒'; $('profAv').style.background = S.avatarBg || '#5ec4ad';
  $('profName').textContent = profName().toUpperCase();
  const T = tierOf(S.prof.rating);
  $('profInfo').innerHTML = 'Level ' + L.level + ' · <b style="color:' + T.col + '">' + T.name + '</b> · ' + S.prof.rating.toFixed(2);
  $('profBar').style.width = Math.round(L.into / L.need * 100) + '%';
  el.title = L.into + ' / ' + L.need + ' XP to level ' + (L.level + 1);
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
  $('avStats').innerHTML = `<b>${esc0(profName())}</b> · Level ${L.level} (${L.into} / ${L.need} XP) · Rating ${P.rating.toFixed(2)}` +
    `<br><span class="dim">${P.played} matches · ${P.won} wins · best rating ${(P.best || P.rating).toFixed(2)} · ${S.career.trophies.length} trophies</span>` +
    (typeof cloudName === 'function' && cloudName() ? '' : '<br><span class="dim">Sign in (Statistics → Account) to keep your name, level and rating on every computer.</span>');
  $('profile').classList.add('on');
}
const esc0 = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
$('profCard').addEventListener('click', openProfile);
$('profClose').addEventListener('click', () => $('profile').classList.remove('on'));
renderProfileCard();
