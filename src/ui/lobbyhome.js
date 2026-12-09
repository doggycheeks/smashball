// ======================= HOME LOBBY (v2.13) =======================
// The home screen is a game lobby: featured cards on the left (ranked, career, what's new), the player on a lit stage,
// and a big PLAY button bottom right: the ONE way into a match (v2.23.3, owner) - it opens the Play screen (sPlay), where
// you pick the game mode (Quick match / Ranked / Career / Game modes). The top bar has no Play tab.
function renderHome() {
  const box = $('homeCards'); if (!box) return;
  let html = '';
  // v2.25 daily coins: claim once a day (local midnight), then a countdown
  { const ready = S.prof.dailyDay !== todayKey();
    html += `<button class="hCard daily${ready ? ' ready' : ''}" data-h="daily"><span class="hCoin"><i class="coinIco"></i></span><span class="hTxt"><span class="hKick">Daily coins</span>
      <span class="hBig">${ready ? 'Claim ' + DAILY_COINS : 'Claimed'}</span><span class="hSmall" id="hDailyT">${ready ? 'Free coins every day: spend them in the Shop' : 'Next in ' + untilMidnight()}</span></span></button>`; }
  // ranked: your 1v1 rank, ELO and the way to the next rank
  try {
    const rec = myRanked('1v1'), rk = RANKS[rec.rank], next = RANKS[rec.rank + 1], king = isMeKingFor(rec, '1v1');
    const pct = next ? clamp((rec.elo - rk.min) / (next.min - rk.min), 0, 1) : 1, pk = typeof packsTotal === 'function' ? packsTotal() : 0;
    const line = rec.place ? 'Placement: ' + (PLACEMENT_GAMES - rec.rankedGames) + ' games left' : next ? (next.min - rec.elo) + ' ELO to ' + next.name : 'Top rank';
    html += `<button class="hCard rank" data-h="sRanked">${rankIcon(king ? 'king' : rk.id, 62)}<span class="hTxt"><span class="hKick">Ranked · ${rec.elo} ELO</span>
      <span class="hBig">${king ? 'Pickle King' : rk.name}</span><span class="hSmall">${line}</span><span class="hBar"><i style="width:${Math.round(pct * 100)}%"></i></span></span>${pk ? `<span class="hTag">🎁 ${pk}</span>` : ''}</button>`;
  } catch (e) {}
  // career: the current tour and the next match
  try {
    let t = TOURS.findIndex((T, i) => tourOpen(i) && !tourDone(i)); const all = t < 0; if (all) t = TOURS.length - 1;
    const T = TOURS[t], n = tourNext(t), m = T.matches[n >= 0 ? n : T.matches.length - 1];
    const dots = TOURS.map((x, i) => `<i class="${tourDone(i) ? 'on' : i === t ? 'cur' : ''}"></i>`).join('');
    html += `<button class="hCard career" data-h="sCareer"><span class="hTxt"><span class="hKick">Career · Tour ${t + 1} of ${TOURS.length}</span>
      <span class="hBig">${T.name}</span><span class="hSmall">${all ? 'Every tour won: replay any final' : 'Next: ' + m.round.toLowerCase() + ' vs ' + m.opp}</span><span class="hDots">${dots}</span></span></button>`;
  } catch (e) {}
  // what's new: the latest update
  if (typeof WHATS_NEW !== 'undefined' && WHATS_NEW[0]) {
    const W = WHATS_NEW[0];
    html += `<button class="hCard news" data-h="news"><span class="hTxt"><span class="hKick">What's new · v${W[0]}</span><span class="hBig">${W[1]}</span>
      <span class="hSmall">${esc0(W[2][0].slice(0, 96))}${W[2][0].length > 96 ? '…' : ''}</span></span></button>`;
  }
  // friends (v2.23.4, owner: moved here from the Multiplayer screen): who's online, opens the Friends screen
  html += `<button class="hCard friends" data-h="sFriends"><span class="hTxt"><span class="hKick" id="hfKick"></span><span class="hBig">Friends</span>
    <span class="hSmall" id="hfSmall"></span></span></button>`;
  box.innerHTML = html;
  homeFriendsText();
  for (const b of box.querySelectorAll('[data-h]')) b.onclick = () => b.dataset.h === 'news' ? whatsNewOpen() : b.dataset.h === 'daily' ? dailyClaim(b) : showScreen(b.dataset.h);
}
// v2.25 time left until local midnight ('7h 42m')
function untilMidnight() {
  const n = new Date(), m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1), s = Math.max(0, Math.floor((m - n) / 1000));
  return Math.floor(s / 3600) + 'h ' + Math.floor(s / 60) % 60 + 'm';
}
function dailyClaim(card) {
  const got = claimDaily(S.prof, todayKey());
  if (!got) return;
  save(); coinPillUpdate();
  if (card) { const r = card.getBoundingClientRect(); coinBurst(r.left + 40, r.top + r.height / 2); }
  renderHome();
}
// a little burst of coins flying up from a point on the screen (DOM, no WebGL)
function coinBurst(x, y) {
  for (let i = 0; i < 14; i++) {
    const c = document.createElement('i'); c.className = 'coinIco coinFly';
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, d = 60 + Math.random() * 90;
    c.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;animation-delay:${i * 18}ms`;
    document.body.appendChild(c); setTimeout(() => c.remove(), 1100);
  }
}
// keep the daily card's countdown fresh (and flip it back to Claim at midnight) while the home screen is open
setInterval(() => {
  if (typeof UI === 'undefined' || UI.screen !== 'sHome') return;
  const t = document.getElementById('hDailyT'), card = document.querySelector('#homeCards .hCard.daily');
  if (!card) return;
  if (S.prof.dailyDay !== todayKey() && !card.classList.contains('ready')) renderHome();
  else if (t && !card.classList.contains('ready')) t.textContent = 'Next in ' + untilMidnight();
}, 30000);
// the Friends card's online line (spectate.js friendsCounts calls this on every presence change)
function homeFriendsText() {
  const k = $('hfKick'), sm = $('hfSmall'); if (!k || !sm) return;
  const o = typeof onlineSummary === 'function' ? onlineSummary() : {n:0, playing:0};
  k.innerHTML = o.n ? '<i class="hOn"></i>' + o.n + ' player' + (o.n === 1 ? '' : 's') + ' online' : 'Friends';
  sm.textContent = o.playing ? o.playing + ' in a match right now · watch them play' : 'See who\'s playing and watch their matches';
}
