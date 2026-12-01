// ======================= RANKED: ELO, ranks, shields (v2.5) =======================
// Pure logic (no THREE / DOM) so tools/sim-test.js can test it. The UI lives in src/ui/ranked.js.
// Everyone starts at 500 ELO (floor 0). A player record is {elo, rankedGames, rank, shieldGames} (rank = index into
// RANKS). Rank isn't simply getRank(elo): the demotion buffer and the shields keep a player in a rank for a while.
const ELO_START = 500;
const RANKS = [   // [id, name, lower bound, colour]
  {id:'bronze',   name:'Bronze',   min:0,    col:'#cd8a4b'},
  {id:'silver',   name:'Silver',   min:1000, col:'#c4ccd8'},
  {id:'gold',     name:'Gold',     min:1200, col:'#f4c542'},
  {id:'platinum', name:'Platinum', min:1400, col:'#5ee0d0'},
  {id:'diamond',  name:'Diamond',  min:1600, col:'#7cc4ff'},
  {id:'ruby',     name:'Ruby',     min:1800, col:'#ff3d6e'},
  {id:'champion', name:'Champion', min:2000, col:'#b77bff'}];
// Pickle King is not an ELO band: a title for the single highest player, who must also be 2000+ (see getPickleKing)
const PICKLE_KING = {id:'king', name:'Pickle King', min:2000, col:'#9be15d'};
const DEMOTE_BUFFER = 25, PROMO_SHIELD = 3, PLACEMENT_GAMES = 10;
// CPU opponents in ranked: an ELO per difficulty (the CPU is picked to suit your ELO, see rankedCpuDiff)
const CPU_ELO = {easy:450, medium:850, hard:1250, legend:1650};

function rankIndexOf(elo) { let i = 0; while (i + 1 < RANKS.length && elo >= RANKS[i + 1].min) i++; return i; }
function getRank(elo) { return RANKS[rankIndexOf(elo)]; }
// chance of winning, 0..1 (400 points apart = 10:1)
function calcExpected(myElo, oppElo) { return 1 / (1 + Math.pow(10, (oppElo - myElo) / 400)); }
function kFactor(p) { return (p.rankedGames || 0) < PLACEMENT_GAMES ? 40 : p.elo >= 2000 ? 16 : 24; }
function rankedRecord(p) {   // fills in a missing / old record
  const elo = Math.max(0, Math.round(p && p.elo != null ? +p.elo : ELO_START));
  return {elo, rankedGames:(p && p.rankedGames) | 0, rank:p && p.rank != null ? clampRank(p.rank) : rankIndexOf(elo), shieldGames:(p && p.shieldGames) | 0};
}
function clampRank(r) { return Math.max(0, Math.min(RANKS.length - 1, r | 0)); }

// v2.6 extras: after LOSS_STREAK_AT losses in a row a loss only costs half ("tilt guard", until you win again); the
// first ranked win of the day adds FIRST_WIN_ELO.
const LOSS_STREAK_AT = 3, FIRST_WIN_ELO = 5, FIRST_WIN_XP = 100;

// One ranked result. p: the player's record; o: {won, oppElo, teamElo?, lossStreak?, firstWinToday?} - in doubles
// teamElo / oppElo are the two teams' average ELO and both teammates get the same change. lossStreak = ranked losses
// in a row before this game. Returns {player:newRecord, ...what happened}.
function applyMatchResult(p, o) {
  p = rankedRecord(p);
  const mine = o.teamElo != null ? o.teamElo : p.elo;
  const expected = calcExpected(mine, o.oppElo), K = kFactor(p);
  let raw = Math.round(K * ((o.won ? 1 : 0) - expected));
  const streakGuard = !o.won && (o.lossStreak || 0) >= LOSS_STREAK_AT && raw < 0;
  if (streakGuard) raw = Math.round(raw / 2);
  const bonus = o.won && o.firstWinToday ? FIRST_WIN_ELO : 0;
  raw += bonus;
  let elo = Math.max(0, p.elo + raw), rank = p.rank, shield = p.shieldGames;
  let promoted = false, demoted = false, shielded = false;
  const top = rankIndexOf(elo);
  if (top > rank) {                                   // promotion (can skip a rank on a big win)
    rank = top; shield = PROMO_SHIELD; promoted = true;
  } else if (elo < RANKS[rank].min) {
    if (shield > 0) { elo = RANKS[rank].min; shielded = true; }                // shield: no drop below the rank
    else if (rank > 0 && elo <= RANKS[rank].min - DEMOTE_BUFFER) {             // demotion (Bronze never demotes)
      elo = RANKS[rank].min - DEMOTE_BUFFER;                                    // soft landing (Gold -> Silver: 1175)
      rank -= 1; shield = 1; demoted = true;
    }
  }
  if (!promoted && !demoted && p.shieldGames > 0) shield = p.shieldGames - 1;  // a shield counts down each ranked game
  const player = {elo, rankedGames:p.rankedGames + 1, rank, shieldGames:shield};
  return {player, before:p.elo, after:elo, delta:elo - p.elo, expected, K, promoted, demoted, shielded, streakGuard, bonus,
    rankBefore:RANKS[p.rank], rankAfter:RANKS[rank], placement:player.rankedGames <= PLACEMENT_GAMES};
}
// players: [{name, elo}] -> the single highest player if they're 2000+, else null (ties: the first name alphabetically)
function getPickleKing(players) {
  let best = null;
  for (const q of players || []) {
    if (!q || !(q.elo >= PICKLE_KING.min)) continue;
    if (!best || q.elo > best.elo || (q.elo === best.elo && String(q.name) < String(best.name))) best = q;
  }
  return best;
}
// ---- v2.6 seasons: one calendar month (UTC). A new season squeezes the ELO above 1000 halfway down (2100 -> 1550,
// 1400 -> 1200; under 1000 nothing changes), gives SEASON_PLACEMENT placement games (K 40) and clears the shields.
const SEASON_SQUEEZE = 0.5, SEASON_PLACEMENT = 5;
function seasonId(d) { d = d || new Date(); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); }
function seasonName(id) { const [y, m] = String(id).split('-').map(Number); return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1] + ' ' + y; }
function seasonEnds(d) { d = d || new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
function seasonReset(p) {
  p = rankedRecord(p);
  const elo = p.elo > 1000 ? Math.round(1000 + (p.elo - 1000) * SEASON_SQUEEZE) : p.elo;
  return {elo, rankedGames:p.rankedGames > 0 ? Math.min(p.rankedGames, PLACEMENT_GAMES - SEASON_PLACEMENT) : 0, rank:rankIndexOf(elo), shieldGames:0};
}
// ---- v2.6 rank rewards: paddle finishes unlocked for good by reaching a rank (in any season); the crown by being king
const RANK_PADDLES = [['gold', 'Gold', 2], ['platinum', 'Platinum', 3], ['diamond', 'Diamond', 4], ['ruby', 'Ruby', 5], ['champion', 'Champion', 6]];
function rankPaddleOpen(id, peakRank) { const r = RANK_PADDLES.find(x => x[0] === id); return !!r && (peakRank | 0) >= r[2]; }

// the CPU difficulty that suits a player's ELO in ranked vs CPU
function rankedCpuDiff(elo) { return elo < 800 ? 'easy' : elo < 1200 ? 'medium' : elo < 1600 ? 'hard' : 'legend'; }
