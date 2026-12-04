// ======================= GAME MODES (v2.18) =======================
// Pure rules / numbers for the extra modes (no THREE, no DOM; tested by tools/sim-test.js). The flow between matches
// (menus, next round, swapping challengers) lives in src/ui/modes.js.
//   cfg.rally    rally scoring: every rally scores, the rally's winner serves next (Mini, Survival, King of the Court)
//   cfg.winBy    1 or 2 (default 2)
//   cfg.mini     Mini Pickleball: court scaled by MINI.scale (setCourtScale in simInit), games to MINI.target,
//                the match clock runs MINI.speed x faster (cfg.speed, applied in main.js)
//   cfg.koc      King of the Court: Match.king = the side holding the court. Win a rally as king = a crown (a point);
//                win as the challenger = you take the court (no point). The challenger serves. First to cfg.target
//                crowns wins. The losing computer player is replaced by the next challenger (event 'kocNext').
const MINI = {scale:0.72, target:7, speed:1.15};
const KOC = {target:7};
// Survival: games to SURV.target (win by 1); each round is harder. Rounds past Legend get a growing boost.
const SURV = {target:5, ladder:['easy', 'easy', 'medium', 'medium', 'hard', 'hard', 'legend', 'legend']};
function survivalDiff(round) {   // round 1, 2, ... -> a DIFF id (creates 'surv<N>' entries past the ladder)
  const r = Math.max(1, round | 0);
  if (r <= SURV.ladder.length) return SURV.ladder[r - 1];
  const id = 'surv' + r;
  if (!DIFF[id]) {
    const L = DIFF.legend, k = Math.min(r - SURV.ladder.length, 10);
    DIFF[id] = Object.assign({}, L, {speed:L.speed * (1 + 0.025 * k), react:Math.max(0.08, L.react - 0.005 * k), mistime:Math.max(0.07, L.mistime - 0.006 * k),
      mishit:Math.max(0.06, L.mishit - 0.008 * k), miss:Math.max(0.0005, L.miss * (1 - 0.08 * k)), iq:Math.min(0.99, L.iq + 0.006 * k), survival:r});
  }
  return id;
}
const survivalLabel = round => { const id = survivalDiff(round), d = (typeof OPTS !== 'undefined' ? OPTS.diff : []).find(x => x[0] === id); return d ? d[1] : 'Legend+' + (round - SURV.ladder.length); };

// Rally end for the rally-scoring modes. Returns {sideOut, crown, dethroned} for the rallyEnd event; scores / serve
// / Match.king are updated here (rules.js endRallyNow calls it instead of the side-out scoring).
function modeRallyEnd(winner) {
  const cfg = Sim.cfg, out = {sideOut:false, crown:false, dethroned:false};
  if (cfg.koc) {
    if (winner === Match.king) { Match.score[winner]++; out.crown = true; }
    else { Match.king = winner; out.dethroned = true; }
    Match.server = 1 - Match.king; Match.serverIdx = Match.server; Match.serverNum = 1;   // the challenger serves
    return out;
  }
  // rally scoring
  Match.score[winner]++;
  if (winner !== Match.server) {
    out.sideOut = true; Match.server = winner; Match.serverNum = 1;
    Match.serverIdx = isDoubles() ? Match.courtR[winner] : winner;
  } else if (isDoubles()) Match.courtR[winner] = partnerIdx(Match.courtR[winner]);
  return out;
}
// Who has won the game (or -1): KoC = first to the target, otherwise target with a cfg.winBy (default 2) lead.
function modeGameWon() {
  const cfg = Sim.cfg, by = cfg.koc ? 1 : (cfg.winBy || 2);
  for (const s of [0, 1]) if (Match.score[s] >= Match.target && Match.score[s] - Match.score[1 - s] >= by) return s;
  return -1;
}
