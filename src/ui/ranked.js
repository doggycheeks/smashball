// ======================= RANKED SCREEN + results (v2.5) =======================
// The ELO maths is in src/core/ranking.js. Your record lives in S.prof (elo, rankedGames, rank, shieldGames,
// shieldKind, bestElo): saved on this computer and synced with your account like the rest of your progress.
// The ranked board and the Pickle King are read from everyone's synced profile (profiles.settings.prof).
// v2.8: two separate ranks, 1v1 (S.prof itself, as before) and 2v2 (S.prof.r2, same fields), each with its own
// placement, seasons, board and Pickle King. The ranked tab shows one queue for each (RK.mode). Rewards (paddles by
// peak rank, the crown) unlock from either.
const Ranked = {board:{}, king:{}, loading:false, err:'', seasonNote:''};
const RK = {mode:'1v1'};
const R2_DEF = {elo:ELO_START, rankedGames:0, rank:0, shieldGames:0, shieldKind:'', bestElo:ELO_START, place:null, season:'', seasons:{}, seasonPeak:0, seasonKing:false, lossStreak:0, lastWinDay:''};
function rkObj(mode) {   // the object holding that mode's record (2v2 is created on first use: old saves don't have it)
  if (mode !== '2v2') return S.prof;
  if (!S.prof.r2 || typeof S.prof.r2 !== 'object') S.prof.r2 = JSON.parse(JSON.stringify(R2_DEF));
  return S.prof.r2;
}
const rkModeName = m => m === '2v2' ? 'Ranked 2v2' : 'Ranked 1v1';
const matchRankMode = () => (typeof isDoubles === 'function' && isDoubles()) ? '2v2' : '1v1';

// ---- v2.6 seasons: a new calendar month = a new season (src/core/ranking.js seasonReset). The old season's result
// is kept in <record>.seasons; peakRank (best rank ever, any season, either mode) unlocks the rank paddles for good.
function rankedSeasonCheck() {
  let changed = false;
  for (const mode of ['1v1', '2v2']) {
    const P = rkObj(mode), now = seasonId();
    S.prof.peakRank = Math.max(S.prof.peakRank | 0, rankIndexOf(P.bestElo || 0), rankedRecord(P).rank);
    if (P.season === now) continue;
    if (P.season && P.rankedGames > 0) {
      const before = rankedRecord(P);
      P.seasons = Object.assign({}, P.seasons, {[P.season]:{elo:before.elo, rank:before.rank, peak:P.seasonPeak != null ? P.seasonPeak : before.rank, games:before.rankedGames, king:!!P.seasonKing}});
      Object.assign(P, seasonReset(before));
      Ranked.seasonNote = `A new season has started: ${seasonName(now)}! Your ranked ELO was squeezed toward ${SEASON_PIVOT} - ${SEASON_PLACEMENT} placement games to climb back.`;
    }
    P.season = now; P.seasonPeak = rankedRecord(P).rank; P.seasonKing = false; P.lossStreak = 0;
    changed = true;
  }
  if (changed) save();
  return changed;
}
function daysLeftInSeason() { return Math.max(1, Math.ceil((seasonEnds() - Date.now()) / 86400000)); }
function todayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

function myRanked(mode) { return rankedRecord(rkObj(mode || '1v1')); }
function rankBall(rk, size, king) { return rankIcon(king ? 'king' : rk.id, size); }   // v2.6.1 SVG badges (src/ui/rankicons.js)
function isMeKing(mode) { const k = Ranked.king[mode || '1v1']; return !!(k && k.me); }
function rankLabel(rec, mode) { const rk = RANKS[rec.rank]; return isMeKingFor(rec, mode) ? PICKLE_KING.name + (mode === '2v2' ? ' (2v2)' : '') : rk.name; }
function isMeKingFor(rec, mode) { return isMeKing(mode) && rec.elo >= PICKLE_KING.min; }
function shieldText(rec, mode) {
  if (!rec.shieldGames) return '';
  return (rkObj(mode).shieldKind === 'landing' ? '🛡 Demotion protection: ' : '🛡 Promotion shield: ') + rec.shieldGames + (rec.shieldGames === 1 ? ' game left' : ' games left');
}

function renderRanked() {
  rankedSeasonCheck();
  const mode = RK.mode, P = rkObj(mode);
  // the two queues
  const qn = m => typeof Friends !== 'undefined' ? friendsAllOnline().filter(x => x.st === 'queue' && x.q === (m === '2v2' ? 'ranked2' : 'ranked')).length : 0;
  $('rkTabs').innerHTML = ['1v1', '2v2'].map(m => { const r = myRanked(m), k = isMeKingFor(r, m), n = qn(m);
    return `<button class="rkTab${m === mode ? ' on' : ''}" data-m="${m}">${rankBall(RANKS[r.rank], 34, k)}<span><b>${rkModeName(m)}</b><small>${r.place ? 'In placement' : (k ? 'Pickle King' : RANKS[r.rank].name) + ' · ' + r.elo + ' ELO'}${n ? ' · ' + n + ' in queue' : ''}</small></span></button>`; }).join('');
  for (const b of $('rkTabs').querySelectorAll('[data-m]')) b.onclick = () => { RK.mode = b.dataset.m; renderRanked(); };
  $('rkOnline').textContent = mode === '2v2' ? 'Find a 2v2 match' : 'Find online opponent';
  $('rkCpu').textContent = mode === '2v2' ? 'Ranked 2v2 vs CPU' : 'Ranked vs CPU';
  const rec = myRanked(mode), rk = RANKS[rec.rank], next = RANKS[rec.rank + 1], king = isMeKingFor(rec, mode);
  const lo = rk.min, hi = next ? next.min : null;
  const pct = hi ? clamp((rec.elo - lo) / (hi - lo), 0, 1) : 1;
  const placement = !!rec.place, left = PLACEMENT_GAMES - rec.rankedGames;
  $('rkHero').innerHTML = `
    <div class="rkBadge">${rankBall(rk, 132, king)}</div>
    <div class="rkInfo">
      <div class="rkKick">${esc0(profName())} · ${rkModeName(mode)} · <span class="rkSeason">Season ${seasonName(seasonId())} · ${daysLeftInSeason()} day${daysLeftInSeason() === 1 ? '' : 's'} left</span></div>
      <div class="rkName" style="color:${king ? PICKLE_KING.col : rk.col}">${king ? 'Pickle King' : rk.name}</div>
      <div class="rkElo"><b>${rec.elo}</b> ELO${king ? ' · ' + rk.name : ''}</div>
      <div class="rkBar"><i style="width:${Math.round(pct * 100)}%;background:${next ? next.col : PICKLE_KING.col}"></i></div>
      <div class="rkNext">${next ? `${hi - rec.elo} to <b style="color:${next.col}">${next.name}</b>` : king ? 'You hold the crown: stay on top!' : 'Be the single highest player to become <b style="color:' + PICKLE_KING.col + '">Pickle King</b>'}</div>
      <div class="rkTags">
        ${placement ? `<span class="rkTag">Placement: ${left} game${left === 1 ? '' : 's'} left · your ELO is set when they're done</span>` : `<span class="rkTag">${rec.rankedGames} ranked games</span>`}
        ${rec.shieldGames ? `<span class="rkTag shield">${shieldText(rec, mode)}</span>` : ''}
        ${(P.lossStreak | 0) >= LOSS_STREAK_AT ? `<span class="rkTag guard">🧘 Tilt guard: losses cost half</span>` : ''}
        ${P.lastWinDay !== todayKey() ? `<span class="rkTag bonus">⭐ First win today: ${placement ? '' : '+' + FIRST_WIN_ELO + ' ELO, '}+${FIRST_WIN_XP} XP</span>` : ''}
      </div>
    </div>`;
  const last = Object.entries(P.seasons || {}).sort((a, b) => a[0] < b[0] ? 1 : -1)[0];
  $('rkNote').innerHTML = (placement ? `<div class="rkSeasonNote">Placement games don't move your ELO. After the last one your ELO and rank are set from how you did against who you played (${rec.place.n ? 'so far: ' + rec.place.won + ' win' + (rec.place.won === 1 ? '' : 's') + ' from ' + rec.place.n : 'beat strong opponents to place high'}).</div>` : '') + (Ranked.seasonNote ? `<div class="rkSeasonNote">${esc0(Ranked.seasonNote)}</div>` : '') +
    (last ? `<div>Last season (${seasonName(last[0])}): <b style="color:${last[1].king ? PICKLE_KING.col : RANKS[last[1].peak].col}">${last[1].king ? 'Pickle King' : 'peak ' + RANKS[last[1].peak].name}</b>, finished at ${last[1].elo} ELO.</div>` : '') +
    (mode === '2v2' ? 'Your 2v2 rank is separate from 1v1. In 2v2 each team\'s average ELO counts and both teammates move the same. The 2v2 queue finds up to 3 other players; if fewer are around, computer players fill the empty seats. ' : '') +
    `Every win is worth at least <b>+${WIN_MIN}</b> ELO, and beating a higher-rated opponent is worth more. A loss only costs half of what that win would have paid. You're only demoted once you're <b>${DEMOTE_BUFFER}</b> below your rank, and a promotion gives you a <b>${PROMO_SHIELD}-game shield</b>.`;
  // the ladder, top to bottom
  const rows = [{r:PICKLE_KING, range:'#1 ' + mode + ' player, Platinum+', king:true}].concat(RANKS.slice().reverse().map((r, j) => {
    const i = RANKS.length - 1 - j, up = RANKS[i + 1];
    return {r, i, range:up ? r.min + '–' + (up.min - 1) : r.min + '+'};
  }));
  $('rkLadder').innerHTML = '<h3>Ranks</h3>' + rows.map(x => {
    const on = x.king ? king : !king && x.i === rec.rank;
    return `<div class="rkRow${on ? ' on' : ''}${x.king ? ' kingRow' : ''}">${rankBall(x.r, 34, x.king)}<b style="color:${x.r.col}">${x.r.name}</b><span class="rng">${x.range}</span>${on ? '<em>YOU</em>' : ''}</div>`;
  }).join('');
  renderRankedKing(); renderRankedBoard(); renderRankedRewards(); renderRankedPacks();
}
// v2.6 rank rewards: paddle finishes by peak rank (for good), the crown for having been the Pickle King
function renderRankedRewards() {
  const peak = S.prof.peakRank | 0;
  $('rkRewards').innerHTML = '<h3>Rank rewards</h3><div class="rkRewards">' + RANK_PADDLES.map(([id, name, need]) => {
    const open = rankPaddleOpen(id, peak), on = S.paddleFinish === id;
    return `<button class="rkReward${open ? '' : ' locked'}${on ? ' on' : ''}" data-fin="${id}" title="${open ? 'Click to use it' : 'Reach ' + RANKS[need].name + ' to unlock'}">
      <canvas width="44" height="66" data-thumb="${id}"></canvas><b>${name} paddle</b><small>${open ? (on ? 'Equipped' : 'Click to equip') : LOCK_SVG + 'Reach ' + RANKS[need].name + ' · click to preview'}</small></button>`;
  }).join('') + `<button class="rkReward crown${S.prof.wasKing ? '' : ' locked'}${S.headwear === 'crown' ? ' on' : ''}" data-crown="1"><span class="crownIcon"></span><b>Pickle King crown</b><small>${S.prof.wasKing ? (S.headwear === 'crown' ? 'Equipped' : 'Click to wear') : LOCK_SVG + 'Become the Pickle King · click to preview'}</small></button></div>`;
  for (const c of $('rkRewards').querySelectorAll('canvas[data-thumb]')) { const x = c.getContext('2d'); x.scale(44 / 256, 66 / 512); paintPaddleFinish(x, 256, 512, c.dataset.thumb); }
  for (const b of $('rkRewards').querySelectorAll('[data-fin]')) b.onclick = () => {
    if (!rankPaddleOpen(b.dataset.fin, S.prof.peakRank | 0)) { const r = RANK_PADDLES.find(x => x[0] === b.dataset.fin); return rankedTryOn('Paddle', 'paddleFinish', r[0], 'Reach ' + RANKS[r[2]].name, r[1] + ' paddle'); }
    S.paddleFinish = S.paddleFinish === b.dataset.fin ? '' : b.dataset.fin; save(); renderRankedRewards();
  };
  const cb = $('rkRewards').querySelector('[data-crown]');
  cb.querySelector('.crownIcon').appendChild(itemPic('head:crown', S, 33));   // (v2.25 the crown on your character)
  cb.onclick = () => { if (!S.prof.wasKing) return rankedTryOn('Headwear', 'headwear', 'crown', 'Become the Pickle King', 'Pickle King crown'); S.headwear = S.headwear === 'crown' ? 'hat' : 'crown'; save(); renderRankedRewards(); };
}
// v2.8: a locked reward opens Customize with it tried on (menu.js tryOn)
function rankedTryOn(cat, k, v, need, label) {
  UI.cat = cat; UI.editP2 = false; showScreen('sCustom'); preview.view = CAT_VIEW[cat]; tryOn(k, v, need, label);
}
function renderRankedKing() {
  const mode = RK.mode, K = Ranked.king[mode];
  $('rkKing').innerHTML = `<div class="kingHead">${rankBall(PICKLE_KING, 58, true)}<div><div class="rkKick">The Pickle King · ${mode}</div>` +
    (K ? `<div class="kingName">${esc0(K.name)}${K.me ? ' <span class="good">(you!)</span>' : ''}</div><div class="dim">${K.elo} ELO</div>`
       : `<div class="kingName dim">Unclaimed</div><div class="dim">${Ranked.loading ? 'Checking the ladder…' : 'The top ' + mode + ' player at Platinum or above takes the crown.'}</div>`) + '</div></div>';
}
function renderRankedBoard() {
  const el = $('rkBoard'), mode = RK.mode, B = Ranked.board[mode], h3 = '<h3>Top players · ' + rkModeName(mode) + '</h3>';
  if (typeof Cloud === 'undefined' || !Cloud.sb) { el.innerHTML = h3 + '<p class="dim">The ranked board needs an internet connection.</p>'; return; }
  if (!Cloud.user) { el.innerHTML = h3 + '<p class="dim">Sign in to see the ranked board and the Pickle King (ranked vs CPU works without an account).</p>'; return; }
  if (Ranked.err) { el.innerHTML = h3 + '<p class="bad">' + esc0(Ranked.err) + '</p>'; return; }
  if (!B) { el.innerHTML = h3 + '<p class="dim">Loading…</p>'; return; }
  if (!B.length) { el.innerHTML = h3 + '<p class="dim">Nobody has played ' + rkModeName(mode) + ' yet - be the first!</p>'; return; }
  const K = Ranked.king[mode];
  el.innerHTML = h3 + '<table class="rkTable">' + B.slice(0, 10).map((p, i) => {
    const king = K && K.name === p.name, rk = getRank(p.elo);
    return `<tr class="${p.me ? 'me' : ''}"><td>${i + 1}</td><td>${rankBall(rk, 28, king)}</td><td>${esc0(p.name)}</td><td style="color:${king ? PICKLE_KING.col : rk.col}">${king ? 'Pickle King' : rk.name}</td><td><b>${p.elo}</b></td></tr>`;
  }).join('') + '</table>';
}
async function refreshRankedBoard() {
  if (typeof Cloud === 'undefined' || !Cloud.sb || !Cloud.user || typeof cloudRankedBoard !== 'function') { Ranked.king = {}; return; }
  Ranked.loading = true; Ranked.err = '';
  try {
    const season = seasonId(), me = cloudName();
    for (const mode of ['1v1', '2v2']) {
      const rec = myRanked(mode), P = rkObj(mode);
      // (placement players aren't on the board yet: their ELO hasn't been set)
      const rows = (await cloudRankedBoard(200, mode)).filter(r => r.season === season && r.games >= PLACEMENT_GAMES);   // (v2.6: this season only)
      const mine = rows.find(r => r.name === me);   // your own row: this computer may be a moment ahead of the cloud copy
      if (mine) Object.assign(mine, {elo:rec.place ? mine.elo : Math.max(mine.elo, rec.elo), me:true});
      else if (!rec.place && rec.rankedGames > 0 && P.season === season) rows.push({name:me, elo:rec.elo, games:rec.rankedGames, me:true});
      rows.sort((a, b) => b.elo - a.elo || (a.name < b.name ? -1 : 1));
      Ranked.board[mode] = rows;
      const k = getPickleKing(rows); Ranked.king[mode] = k ? {name:k.name, elo:k.elo, me:!!k.me} : null;
      if (k && k.me && (!S.prof.wasKing || !P.seasonKing)) { S.prof.wasKing = true; P.seasonKing = true; save(); }   // (unlocks the crown for good)
    }
  } catch (e) { Ranked.err = 'Could not load the ranked board: ' + (e.message || e); }
  Ranked.loading = false;
  if (UI.screen === 'sRanked') { renderRanked(); }
  renderProfileCard();
}
// ranked vs CPU: a CPU that suits your ELO (its ELO is CPU_ELO[difficulty]); v2.8 2v2: you + a CPU partner vs two CPUs
function startRankedCpu(mode) {
  mode = mode || RK.mode;
  const rec = myRanked(mode), diff = rankedCpuDiff(rec.place ? rankedStrength(rkObj(mode)) + PLACE_TEST : rec.elo);
  startMatch('single', {diff, kind:'ranked', format:mode === '2v2' ? 'doubles' : 'singles', venue:S.venue, map:S.venue});
}

// After a ranked match: update the record (1v1 or 2v2 by the match's format), return the lines for the results card.
function rankedMatchEnd(won, oppElo, teamElo) {
  rankedSeasonCheck();
  const mode = matchRankMode(), P = rkObj(mode);
  const firstWinToday = won && P.lastWinDay !== todayKey();
  const res = applyMatchResult(P, {won, oppElo, teamElo, lossStreak:P.lossStreak | 0, firstWinToday});
  Object.assign(P, res.player);
  P.lossStreak = won ? 0 : (P.lossStreak | 0) + 1;
  if (firstWinToday) { P.lastWinDay = todayKey(); S.prof.xp += FIRST_WIN_XP; }
  P.seasonPeak = Math.max(P.seasonPeak | 0, res.player.rank);
  const peakBefore = S.prof.peakRank | 0; S.prof.peakRank = Math.max(peakBefore, res.player.rank);
  const newPaddle = RANK_PADDLES.find(([id, , need]) => need <= S.prof.peakRank && need > peakBefore);
  if (res.promoted) P.shieldKind = 'promo'; else if (res.demoted) P.shieldKind = 'landing';
  P.bestElo = Math.max(P.bestElo || 0, res.after);
  save(); renderProfileCard();
  const rec = myRanked(mode), rk = RANKS[rec.rank], d = res.delta;
  let h = `<div class="rkRes">${rankBall(rk, 64, isMeKingFor(rec, mode))}<div><div class="dim">${rkModeName(mode)}</div>`;
  if (res.placement && !res.placed)   // v2.8: placement games don't move the ELO
    h += `<div class="rkResTop">Placement game ${rec.rankedGames} of ${PLACEMENT_GAMES} · <b>${won ? 'won' : 'lost'}</b></div><div class="dim">${res.placeLeft} to go - your ELO and rank are set after the last one.</div>`;
  else if (res.placed)
    h += `<div class="rkResTop">Placement done: <b style="color:${rk.col}">${rk.name}</b> · <b>${res.after}</b> ELO</div><div class="good">You start climbing from here!</div>`;
  else h += `<div class="rkResTop"><b style="color:${rk.col}">${rk.name}</b> · ELO ${res.before} → <b>${res.after}</b> <span class="${d >= 0 ? 'good' : 'bad'}">(${d >= 0 ? '+' : ''}${d})</span></div>`;
  if (res.promoted) h += `<div class="rkPromo">Promoted to ${rk.name}!</div>`;
  if (res.demoted) h += `<div class="rkDemo">Demoted to ${rk.name}</div>`;
  if (res.shielded) h += `<div class="dim">Your shield stopped you dropping out of ${rk.name}.</div>`;
  if (rec.shieldGames) h += `<div class="dim">${shieldText(rec, mode)}</div>`;
  if (res.bonus) h += `<div class="good">⭐ First win of the day: +${res.bonus} ELO, +${FIRST_WIN_XP} XP</div>`;
  else if (firstWinToday) h += `<div class="good">⭐ First win of the day: +${FIRST_WIN_XP} XP</div>`;
  if (res.streakGuard) h += `<div class="dim">🧘 Tilt guard: that loss only cost half</div>`;
  else if (!won && P.lossStreak >= LOSS_STREAK_AT) h += `<div class="dim">🧘 Tilt guard is on: your next losses cost half until you win</div>`;
  if (newPaddle) h += `<div class="rkPromo" style="font-size:16px">New reward: ${newPaddle[1]} paddle! (Ranked → Rank rewards)</div>`;
  h += packsAfterRanked(won, rec, !!res.placement);   // v2.9 ranked packs: every 8 wins at Gold+
  h += '</div></div>';
  setTimeout(refreshRankedBoard, 2500);   // (after the cloud has the new ELO)
  return h;
}

$('rkOnline').addEventListener('click', () => quickMatch(RK.mode === '2v2' ? 'ranked2' : true));
$('rkCpu').addEventListener('click', () => startRankedCpu(RK.mode));
