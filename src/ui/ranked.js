// ======================= RANKED SCREEN + results (v2.5) =======================
// The ELO maths is in src/core/ranking.js. Your record lives in S.prof (elo, rankedGames, rank, shieldGames,
// shieldKind, bestElo): saved on this computer and synced with your account like the rest of your progress.
// The ranked board and the Pickle King are read from everyone's synced profile (profiles.settings.prof).
const Ranked = {board:null, king:null, loading:false, err:'', seasonNote:''};

// ---- v2.6 seasons: a new calendar month = a new season (src/core/ranking.js seasonReset). The old season's result
// is kept in S.prof.seasons; peakRank (best rank ever, any season) unlocks the rank paddles for good.
function rankedSeasonCheck() {
  const P = S.prof, now = seasonId();
  P.peakRank = Math.max(P.peakRank | 0, rankIndexOf(P.bestElo || 0), rankedRecord(P).rank);
  if (P.season === now) return false;
  if (P.season && P.rankedGames > 0) {
    const before = rankedRecord(P);
    P.seasons = Object.assign({}, P.seasons, {[P.season]:{elo:before.elo, rank:before.rank, peak:P.seasonPeak != null ? P.seasonPeak : before.rank, games:before.rankedGames, king:!!P.seasonKing}});
    Object.assign(P, seasonReset(before));
    Ranked.seasonNote = `A new season has started: ${seasonName(now)}! Your ELO went from ${before.elo} to ${P.elo} - ${SEASON_PLACEMENT} placement games to climb back.`;
  }
  P.season = now; P.seasonPeak = rankedRecord(P).rank; P.seasonKing = false; P.lossStreak = 0;
  save();
  return true;
}
function daysLeftInSeason() { return Math.max(1, Math.ceil((seasonEnds() - Date.now()) / 86400000)); }
function todayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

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
  rankedSeasonCheck();
  const rec = myRanked(), rk = RANKS[rec.rank], next = RANKS[rec.rank + 1], king = isMeKingFor(rec);
  const lo = rk.min, hi = next ? next.min : null;
  const pct = hi ? clamp((rec.elo - lo) / (hi - lo), 0, 1) : 1;
  const placement = rec.rankedGames < PLACEMENT_GAMES;
  $('rkHero').innerHTML = `
    <div class="rkBadge">${rankBall(rk, 112, king)}</div>
    <div class="rkInfo">
      <div class="rkKick">${esc0(profName())} · <span class="rkSeason">Season ${seasonName(seasonId())} · ${daysLeftInSeason()} day${daysLeftInSeason() === 1 ? '' : 's'} left</span></div>
      <div class="rkName" style="color:${king ? PICKLE_KING.col : rk.col}">${king ? 'Pickle King' : rk.name}</div>
      <div class="rkElo"><b>${rec.elo}</b> ELO${king ? ' · ' + rk.name : ''}</div>
      <div class="rkBar"><i style="width:${Math.round(pct * 100)}%;background:${next ? next.col : PICKLE_KING.col}"></i></div>
      <div class="rkNext">${next ? `${hi - rec.elo} to <b style="color:${next.col}">${next.name}</b>` : king ? 'You hold the crown: stay on top!' : 'Be the single highest player to become <b style="color:' + PICKLE_KING.col + '">Pickle King</b>'}</div>
      <div class="rkTags">
        ${placement ? `<span class="rkTag">Placement ${rec.rankedGames}/${PLACEMENT_GAMES} · big swings</span>` : `<span class="rkTag">${rec.rankedGames} ranked games</span>`}
        ${rec.shieldGames ? `<span class="rkTag shield">${shieldText(rec)}</span>` : ''}
        ${(S.prof.lossStreak | 0) >= LOSS_STREAK_AT ? `<span class="rkTag guard">🧘 Tilt guard: losses cost half</span>` : ''}
        ${S.prof.lastWinDay !== todayKey() ? `<span class="rkTag bonus">⭐ First win today: +${FIRST_WIN_ELO} ELO, +${FIRST_WIN_XP} XP</span>` : ''}
      </div>
    </div>`;
  const last = Object.entries(S.prof.seasons || {}).sort((a, b) => a[0] < b[0] ? 1 : -1)[0];
  $('rkNote').innerHTML = (Ranked.seasonNote ? `<div class="rkSeasonNote">${esc0(Ranked.seasonNote)}</div>` : '') +
    (last ? `<div>Last season (${seasonName(last[0])}): <b style="color:${last[1].king ? PICKLE_KING.col : RANKS[last[1].peak].col}">${last[1].king ? 'Pickle King' : 'peak ' + RANKS[last[1].peak].name}</b>, finished at ${last[1].elo} ELO.</div>` : '') +
    `Win to gain ELO, lose to drop it - beating a higher-rated opponent is worth more. You're only demoted once you're <b>${DEMOTE_BUFFER}</b> below your rank, and a promotion gives you a <b>${PROMO_SHIELD}-game shield</b>.`;
  // the ladder, top to bottom
  const rows = [{r:PICKLE_KING, range:'#1 player, 2000+', king:true}].concat(RANKS.slice().reverse().map((r, j) => {
    const i = RANKS.length - 1 - j, up = RANKS[i + 1];
    return {r, i, range:up ? r.min + '–' + (up.min - 1) : r.min + '+'};
  }));
  $('rkLadder').innerHTML = '<h3>Ranks</h3>' + rows.map(x => {
    const on = x.king ? king : !king && x.i === rec.rank;
    return `<div class="rkRow${on ? ' on' : ''}${x.king ? ' kingRow' : ''}">${rankBall(x.r, 26, x.king)}<b style="color:${x.r.col}">${x.r.name}</b><span class="rng">${x.range}</span>${on ? '<em>YOU</em>' : ''}</div>`;
  }).join('');
  renderRankedKing(); renderRankedBoard(); renderRankedRewards();
}
// v2.6 rank rewards: paddle finishes by peak rank (for good), the crown for having been the Pickle King
function renderRankedRewards() {
  const peak = S.prof.peakRank | 0;
  $('rkRewards').innerHTML = '<h3>Rank rewards</h3><div class="rkRewards">' + RANK_PADDLES.map(([id, name, need]) => {
    const open = rankPaddleOpen(id, peak), on = S.paddleFinish === id;
    return `<button class="rkReward${open ? '' : ' locked'}${on ? ' on' : ''}" data-fin="${id}" title="${open ? 'Click to use it' : 'Reach ' + RANKS[need].name + ' to unlock'}">
      <canvas width="44" height="66" data-thumb="${id}"></canvas><b>${name} paddle</b><small>${open ? (on ? 'Equipped' : 'Click to equip') : '🔒 Reach ' + RANKS[need].name}</small></button>`;
  }).join('') + `<button class="rkReward crown${S.prof.wasKing ? '' : ' locked'}${S.headwear === 'crown' ? ' on' : ''}" data-crown="1"><span class="crownIcon">👑</span><b>Pickle King crown</b><small>${S.prof.wasKing ? (S.headwear === 'crown' ? 'Equipped' : 'Click to wear') : '🔒 Become the Pickle King'}</small></button></div>`;
  for (const c of $('rkRewards').querySelectorAll('canvas[data-thumb]')) { const x = c.getContext('2d'); x.scale(44 / 256, 66 / 512); paintPaddleFinish(x, 256, 512, c.dataset.thumb); }
  for (const b of $('rkRewards').querySelectorAll('[data-fin]')) b.onclick = () => {
    if (!rankPaddleOpen(b.dataset.fin, S.prof.peakRank | 0)) return;
    S.paddleFinish = S.paddleFinish === b.dataset.fin ? '' : b.dataset.fin; save(); renderRankedRewards();
  };
  const cb = $('rkRewards').querySelector('[data-crown]');
  cb.onclick = () => { if (!S.prof.wasKing) return; S.headwear = S.headwear === 'crown' ? 'hat' : 'crown'; save(); renderRankedRewards(); };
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
    const season = seasonId(), me = cloudName(), rec = myRanked();
    const rows = (await cloudRankedBoard(200)).filter(r => r.season === season);   // (v2.6: this season only)
    // your own row: this computer may be a moment ahead of the cloud copy
    const mine = rows.find(r => r.name === me);
    if (mine) Object.assign(mine, {elo:Math.max(mine.elo, rec.elo), me:true});
    else if (rec.rankedGames > 0 && S.prof.season === season) rows.push({name:me, elo:rec.elo, games:rec.rankedGames, me:true});
    rows.sort((a, b) => b.elo - a.elo || (a.name < b.name ? -1 : 1));
    Ranked.board = rows;
    const k = getPickleKing(rows); Ranked.king = k ? {name:k.name, elo:k.elo, me:!!k.me} : null;
    if (k && k.me && (!S.prof.wasKing || !S.prof.seasonKing)) { S.prof.wasKing = true; S.prof.seasonKing = true; save(); }   // (unlocks the crown for good)
  } catch (e) { Ranked.err = 'Could not load the ranked board: ' + (e.message || e); }
  Ranked.loading = false;
  if (UI.screen === 'sRanked') { renderRanked(); }
  renderProfileCard();
}
// ranked vs CPU: a CPU that suits your ELO (its ELO is CPU_ELO[difficulty])
function startRankedCpu() { startMatch('single', {diff:rankedCpuDiff(myRanked().elo), kind:'ranked', venue:S.venue, map:S.venue}); }

// After a ranked match: update the record, return the lines for the results card.
function rankedMatchEnd(won, oppElo, teamElo) {
  rankedSeasonCheck();
  const firstWinToday = won && S.prof.lastWinDay !== todayKey();
  const res = applyMatchResult(S.prof, {won, oppElo, teamElo, lossStreak:S.prof.lossStreak | 0, firstWinToday});
  Object.assign(S.prof, res.player);
  S.prof.lossStreak = won ? 0 : (S.prof.lossStreak | 0) + 1;
  if (firstWinToday) { S.prof.lastWinDay = todayKey(); S.prof.xp += FIRST_WIN_XP; }
  S.prof.seasonPeak = Math.max(S.prof.seasonPeak | 0, res.player.rank);
  const peakBefore = S.prof.peakRank | 0; S.prof.peakRank = Math.max(peakBefore, res.player.rank);
  const newPaddle = RANK_PADDLES.find(([id, , need]) => need <= S.prof.peakRank && need > peakBefore);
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
  if (res.bonus) h += `<div class="good">⭐ First win of the day: +${res.bonus} ELO, +${FIRST_WIN_XP} XP</div>`;
  if (res.streakGuard) h += `<div class="dim">🧘 Tilt guard: that loss only cost half</div>`;
  else if (!won && S.prof.lossStreak >= LOSS_STREAK_AT) h += `<div class="dim">🧘 Tilt guard is on: your next losses cost half until you win</div>`;
  if (newPaddle) h += `<div class="rkPromo" style="font-size:16px">New reward: ${newPaddle[1]} paddle! (Ranked → Rank rewards)</div>`;
  h += '</div></div>';
  setTimeout(refreshRankedBoard, 2500);   // (after the cloud has the new ELO)
  return h;
}

$('rkOnline').addEventListener('click', () => quickMatch(true));
$('rkCpu').addEventListener('click', startRankedCpu);
