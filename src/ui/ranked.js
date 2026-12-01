// ======================= RANKED SCREEN + results (v2.5) =======================
// The ELO maths is in src/core/ranking.js. Your record lives in S.prof (elo, rankedGames, rank, shieldGames,
// shieldKind, bestElo): saved on this computer and synced with your account like the rest of your progress.
// The ranked board and the Pickle King are read from everyone's synced profile (profiles.settings.prof).
const Ranked = {board:null, king:null, loading:false, err:''};

function myRanked() { return rankedRecord(S.prof); }
function rankBall(rk, size, king) {   // a pickleball in the rank's colour (holes and all); the king gets a crown
  const r = king ? PICKLE_KING : rk;
  return `<span class="rkBall${king ? ' king' : ''}${r.id === 'champion' ? ' champ' : ''}" style="--c:${r.col};--s:${size}px">${king ? '<i class="rkCrown">👑</i>' : ''}</span>`;
}
function isMeKing() { return !!(Ranked.king && Ranked.king.me); }
function rankLabel(rec) { const rk = RANKS[rec.rank]; return isMeKingFor(rec) ? PICKLE_KING.name : rk.name; }
function isMeKingFor(rec) { return isMeKing() && rec.elo >= PICKLE_KING.min; }
function shieldText(rec) {
  if (!rec.shieldGames) return '';
  return (S.prof.shieldKind === 'landing' ? '🛡 Demotion protection: ' : '🛡 Promotion shield: ') + rec.shieldGames + (rec.shieldGames === 1 ? ' game left' : ' games left');
}

function renderRanked() {
  const rec = myRanked(), rk = RANKS[rec.rank], next = RANKS[rec.rank + 1], king = isMeKingFor(rec);
  const lo = rk.min, hi = next ? next.min : null;
  const pct = hi ? clamp((rec.elo - lo) / (hi - lo), 0, 1) : 1;
  const placement = rec.rankedGames < PLACEMENT_GAMES;
  $('rkHero').innerHTML = `
    <div class="rkBadge">${rankBall(rk, 112, king)}</div>
    <div class="rkInfo">
      <div class="rkKick">${esc0(profName())}</div>
      <div class="rkName" style="color:${king ? PICKLE_KING.col : rk.col}">${king ? 'Pickle King' : rk.name}</div>
      <div class="rkElo"><b>${rec.elo}</b> ELO${king ? ' · ' + rk.name : ''}</div>
      <div class="rkBar"><i style="width:${Math.round(pct * 100)}%;background:${next ? next.col : PICKLE_KING.col}"></i></div>
      <div class="rkNext">${next ? `${hi - rec.elo} to <b style="color:${next.col}">${next.name}</b>` : king ? 'You hold the crown: stay on top!' : 'Be the single highest player to become <b style="color:' + PICKLE_KING.col + '">Pickle King</b>'}</div>
      <div class="rkTags">
        ${placement ? `<span class="rkTag">Placement ${rec.rankedGames}/${PLACEMENT_GAMES} · big swings</span>` : `<span class="rkTag">${rec.rankedGames} ranked games</span>`}
        ${rec.shieldGames ? `<span class="rkTag shield">${shieldText(rec)}</span>` : ''}
      </div>
    </div>`;
  $('rkNote').innerHTML = `Win to gain ELO, lose to drop it - beating a higher-rated opponent is worth more. You're only demoted once you're <b>${DEMOTE_BUFFER}</b> below your rank, and a promotion gives you a <b>${PROMO_SHIELD}-game shield</b>.`;
  // the ladder, top to bottom
  const rows = [{r:PICKLE_KING, range:'#1 player, 2000+', king:true}].concat(RANKS.slice().reverse().map((r, j) => {
    const i = RANKS.length - 1 - j, up = RANKS[i + 1];
    return {r, i, range:up ? r.min + '–' + (up.min - 1) : r.min + '+'};
  }));
  $('rkLadder').innerHTML = '<h3>Ranks</h3>' + rows.map(x => {
    const on = x.king ? king : !king && x.i === rec.rank;
    return `<div class="rkRow${on ? ' on' : ''}${x.king ? ' kingRow' : ''}">${rankBall(x.r, 26, x.king)}<b style="color:${x.r.col}">${x.r.name}</b><span class="rng">${x.range}</span>${on ? '<em>YOU</em>' : ''}</div>`;
  }).join('');
  renderRankedKing(); renderRankedBoard();
}
function renderRankedKing() {
  const K = Ranked.king;
  $('rkKing').innerHTML = `<div class="kingHead">${rankBall(PICKLE_KING, 44, true)}<div><div class="rkKick">The Pickle King</div>` +
    (K ? `<div class="kingName">${esc0(K.name)}${K.me ? ' <span class="good">(you!)</span>' : ''}</div><div class="dim">${K.elo} ELO</div>`
       : `<div class="kingName dim">Unclaimed</div><div class="dim">${Ranked.loading ? 'Checking the ladder…' : 'The top player at 2000+ takes the crown.'}</div>`) + '</div></div>';
}
function renderRankedBoard() {
  const el = $('rkBoard');
  if (typeof Cloud === 'undefined' || !Cloud.sb) { el.innerHTML = '<h3>Top players</h3><p class="dim">The ranked board needs an internet connection.</p>'; return; }
  if (!Cloud.user) { el.innerHTML = '<h3>Top players</h3><p class="dim">Sign in to see the ranked board and the Pickle King (ranked vs CPU works without an account).</p>'; return; }
  if (Ranked.err) { el.innerHTML = '<h3>Top players</h3><p class="bad">' + esc0(Ranked.err) + '</p>'; return; }
  if (!Ranked.board) { el.innerHTML = '<h3>Top players</h3><p class="dim">Loading…</p>'; return; }
  if (!Ranked.board.length) { el.innerHTML = '<h3>Top players</h3><p class="dim">Nobody has played ranked yet - be the first!</p>'; return; }
  el.innerHTML = '<h3>Top players</h3><table class="rkTable">' + Ranked.board.slice(0, 10).map((p, i) => {
    const king = Ranked.king && Ranked.king.name === p.name, rk = getRank(p.elo);
    return `<tr class="${p.me ? 'me' : ''}"><td>${i + 1}</td><td>${rankBall(rk, 18, king)}</td><td>${esc0(p.name)}</td><td style="color:${king ? PICKLE_KING.col : rk.col}">${king ? 'Pickle King' : rk.name}</td><td><b>${p.elo}</b></td></tr>`;
  }).join('') + '</table>';
}
async function refreshRankedBoard() {
  if (typeof Cloud === 'undefined' || !Cloud.sb || !Cloud.user || typeof cloudRankedBoard !== 'function') { Ranked.king = null; return; }
  Ranked.loading = true; Ranked.err = '';
  try {
    const rows = await cloudRankedBoard(50), me = cloudName(), rec = myRanked();
    // your own row: this computer may be a moment ahead of the cloud copy
    const mine = rows.find(r => r.name === me);
    if (mine) Object.assign(mine, {elo:Math.max(mine.elo, rec.elo), me:true});
    else if (rec.rankedGames > 0) rows.push({name:me, elo:rec.elo, games:rec.rankedGames, me:true});
    rows.sort((a, b) => b.elo - a.elo || (a.name < b.name ? -1 : 1));
    Ranked.board = rows;
    const k = getPickleKing(rows); Ranked.king = k ? {name:k.name, elo:k.elo, me:!!k.me} : null;
  } catch (e) { Ranked.err = 'Could not load the ranked board: ' + (e.message || e); }
  Ranked.loading = false;
  if (UI.screen === 'sRanked') { renderRanked(); }
  renderProfileCard();
}
// ranked vs CPU: a CPU that suits your ELO (its ELO is CPU_ELO[difficulty])
function startRankedCpu() { startMatch('single', {diff:rankedCpuDiff(myRanked().elo), kind:'ranked', venue:S.venue, map:S.venue}); }

// After a ranked match: update the record, return the lines for the results card.
function rankedMatchEnd(won, oppElo, teamElo) {
  const res = applyMatchResult(S.prof, {won, oppElo, teamElo});
  Object.assign(S.prof, res.player);
  if (res.promoted) S.prof.shieldKind = 'promo'; else if (res.demoted) S.prof.shieldKind = 'landing';
  S.prof.bestElo = Math.max(S.prof.bestElo || 0, res.after);
  save(); renderProfileCard();
  const rec = myRanked(), rk = RANKS[rec.rank], d = res.delta;
  let h = `<div class="rkRes">${rankBall(rk, 46, isMeKingFor(rec))}<div>
    <div class="rkResTop"><b style="color:${rk.col}">${rk.name}</b> · ELO ${res.before} → <b>${res.after}</b> <span class="${d >= 0 ? 'good' : 'bad'}">(${d >= 0 ? '+' : ''}${d})</span></div>`;
  if (res.promoted) h += `<div class="rkPromo">Promoted to ${rk.name}!</div>`;
  if (res.demoted) h += `<div class="rkDemo">Demoted to ${rk.name}</div>`;
  if (res.shielded) h += `<div class="dim">Your shield stopped you dropping out of ${rk.name}.</div>`;
  if (rec.shieldGames) h += `<div class="dim">${shieldText(rec)}</div>`;
  if (res.placement) h += `<div class="dim">Placement ${rec.rankedGames}/${PLACEMENT_GAMES}</div>`;
  h += '</div></div>';
  setTimeout(refreshRankedBoard, 2500);   // (after the cloud has the new ELO)
  return h;
}

$('rkOnline').addEventListener('click', () => quickMatch(true));
$('rkCpu').addEventListener('click', startRankedCpu);
