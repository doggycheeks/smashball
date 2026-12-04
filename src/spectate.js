// ======================= FRIENDS + SPECTATING (v2.8) =======================
// Friends: everybody with an account is everybody's friend (the owner: "we all know each other"). The list is every
// profile (signed-in players may read profiles) plus who is on right now: every signed-in game joins the Supabase
// Realtime presence channel 'pb3d-online' and says what it's doing ({id, n, v, st:'menu'|'match'|'watch', d, wk}).
//
// Spectating: a signed-in player in a match opens a "watch room" on the match server (server/relay.py /lobby with a
// 'w...' code; the player is the lobby host, spectators are its guests) and puts its code in presence (wk). Nothing
// is sent until somebody watches. Then the player's game streams what it shows: a 'wstart' (match setup, looks,
// names; sent again to every new viewer and for every new match, so spectators follow a rematch), snapshots in the
// online-guest format ('st', WATCH_HZ a second) and the match events ('ev'). It works the same whether that player
// is offline vs the CPU, the online host, an online guest (it forwards what it sees) or in a lobby. The spectator
// runs startMatch('watch') and draws the snapshots exactly like an online guest that controls nobody (guestFrame).
// Spectators send nothing but a hello with their name. Same game version only (the message formats change).
const WATCH_HZ = 20;
const Friends = {ch:null, key:null, online:{}, list:null, loading:false, err:'', msg:'', sel:null, trackT:null, loadedAt:0, queue:null,
  anonId:'anon-' + Math.random().toString(36).slice(2, 12)};
const QUEUE_NAMES = {casual:'Casual 1v1', ranked:'Ranked 1v1', ranked2:'Ranked 2v2'};
const Watch = {ws:null, key:null, viewers:new Set(), names:{}, matchId:0, lastSnap:0, retryT:null};
const Spec = {ws:null, key:null, who:null, matchId:null, pending:null, loading:false, ended:''};

// ---------------- presence: who's online and what they're doing ----------------
// (v2.8 everybody joins, signed in or not, so the "players online" count is everyone; only accounts are friends)
function friendsPresenceStart() {
  if (typeof Cloud === 'undefined' || !Cloud.sb) return;
  const key = Cloud.user ? Cloud.user.id : Friends.anonId;
  if (Friends.ch && Friends.key === key) return;
  if (Friends.ch) friendsPresenceStop();
  Friends.key = key;
  const ch = Friends.ch = Cloud.sb.channel('pb3d-online', {config:{presence:{key}}});
  ch.on('presence', {event:'sync'}, friendsSync);
  ch.subscribe(st => { if (st === 'SUBSCRIBED') friendsTrack(true); });
}
function friendsPresenceStop() {
  const ch = Friends.ch; Friends.ch = null; Friends.key = null; Friends.online = {}; Friends.list = null;
  if (ch) { try { Cloud.sb.removeChannel(ch); } catch (e) {} }
  friendsCounts();
}
function friendsSync() {
  if (!Friends.ch) return;
  const on = {};
  for (const metas of Object.values(Friends.ch.presenceState())) {
    // (one account in two tabs: the one in a match wins)
    const m = metas.find(x => x.wk) || metas.find(x => x.st === 'match') || metas[metas.length - 1];
    if (m && m.id) on[m.id] = m;
  }
  Friends.online = on;
  friendsCounts();
  if (UI.screen === 'sFriends') renderFriends();
  if (Friends.sel && $('frCard').classList.contains('on')) friendCard(Friends.sel);
}
function myPresence() {
  if ((app === 'game' || app === 'loading') && Game.mode === 'watch') return {st:'watch', d:'Watching ' + (Spec.who || 'a match'), wk:null};
  if (app === 'game' || app === 'loading') return {st:'match', d:matchDesc(), wk:Watch.key};
  if (Friends.queue) return {st:'queue', q:Friends.queue, d:'In queue · ' + (QUEUE_NAMES[Friends.queue] || 'Quick match'), wk:null};
  if (typeof Lobby !== 'undefined' && Lobby.on) return {st:'queue', q:Lobby.auto ? 'ranked2' : 'lobby', d:Lobby.auto ? 'In queue · Ranked 2v2' : 'In a lobby', wk:null};
  return {st:'menu', d:'In the menus', wk:null};
}
function matchDesc() {
  const dbl = typeof isDoubles === 'function' && Sim.players && Sim.players.length > 2, diff = Sim.cfg && (OPTS.diff.find(d => d[0] === Sim.cfg.diff) || [0, ''])[1];
  if (Game.mode === 'tutorial') return 'Tutorial';
  if (Sim.cfg && Sim.cfg.practice) return 'Practice';
  if (Game.mode === 'local') return 'Local 2 players';
  if (Game.kind === 'career') return 'Career';
  if (Game.kind === 'ranked') return Game.mode === 'single' ? 'Ranked vs CPU' : dbl ? 'Ranked 2v2' : 'Ranked match';
  if (Game.lobby) return 'Online lobby' + (dbl ? ' · 2v2' : '');
  if (Game.mode === 'host' || Game.mode === 'guest') return 'Online vs ' + (Net.peerName || 'a friend');
  return 'vs CPU' + (diff ? ' · ' + diff : '') + (dbl ? ' · 2v2' : '');
}
// say what we're doing now (debounced: a burst of changes = one presence update)
function friendsTrack(now) {
  if (!Friends.ch) return;
  clearTimeout(Friends.trackT);
  Friends.trackT = setTimeout(() => {
    if (!Friends.ch) return;
    const p = myPresence(), anon = !Cloud.user;
    Friends.ch.track({id:anon ? Friends.anonId : Cloud.user.id, anon, n:anon ? (S.guestName || 'Guest') : cloudName() || 'Player', v:GAME_VERSION, st:p.st, q:p.q || null, d:p.d,
      wk:anon ? null : p.wk || null, av:S.avatar || '🥒', ab:S.avatarBg || '#5ec4ad', t:Date.now()}).catch(() => {});
  }, now ? 0 : 400);
}
function friendsAllOnline() { return Object.values(Friends.online).filter(m => m.id !== Friends.key); }   // everyone else online (guests too)
function friendsOnlineList() { return friendsAllOnline().filter(m => !m.anon); }                          // ...with an account (= friends)
// v2.8 the online count: everyone with the game open (you included), how many are queuing for what, how many play
function onlineSummary() {
  const all = Friends.ch ? Object.values(Friends.online) : [];
  if (Friends.ch && !all.some(m => m.id === Friends.key)) all.push({id:Friends.key, st:myPresence().st, q:myPresence().q});
  const q = {}; for (const m of all) if (m.st === 'queue' && m.q) q[m.q] = (q[m.q] || 0) + 1;
  return {n:all.length, playing:all.filter(m => m.st === 'match').length, watching:all.filter(m => m.st === 'watch').length, q};
}
function onlineText(long) {
  const o = onlineSummary(); if (!o.n) return '';
  const qs = Object.entries(o.q).map(([k, v]) => v + ' ' + (QUEUE_NAMES[k] || (k === 'lobby' ? 'in lobbies' : k))).join(' · ');
  return o.n + ' player' + (o.n === 1 ? '' : 's') + ' online' + (o.playing ? ' · ' + o.playing + ' in a match' : '') + (long && qs ? ' · queuing: ' + qs : '');
}
function friendsCounts() {   // the online count on the home menu, the Multiplayer screen, Friends and Ranked
  const on = friendsOnlineList(), n = on.length, txt = onlineText(false);
  const sub = $('mFriendsSub'); if (sub) sub.textContent = n ? 'Everyone in the game · ' + n + ' online · spectate their matches' : 'Everyone in the game · see who\'s playing and spectate';
  let pill = $('onlinePill');
  if (!pill) { const host = document.querySelector('#sHome .left'); if (host) { pill = document.createElement('button'); pill.id = 'onlinePill'; pill.onclick = () => showScreen('sFriends'); host.appendChild(pill); } }
  if (pill) { pill.innerHTML = '<i></i>' + esc0(onlineText(true) || ''); pill.classList.toggle('on', !!txt); }
  const mc = $('mOnline'); if (mc) mc.textContent = onlineText(true);
  if (UI.screen === 'sRanked' && typeof renderRanked === 'function' && !friendsCounts.busy) { friendsCounts.busy = true; try { renderRanked(); } finally { friendsCounts.busy = false; } }
}

// ---------------- the friends list (every account) ----------------
async function friendsLoad(force) {
  if (!Cloud.sb || !Cloud.user || Friends.loading) return;
  if (!force && Friends.list && performance.now() - Friends.loadedAt < 60000) return;
  Friends.loading = true; Friends.err = '';
  try {
    const q = await Cloud.sb.from('profiles').select('id, username, xp:settings->prof->xp, elo:settings->prof->elo, rank:settings->prof->rank, games:settings->prof->rankedGames, king:settings->prof->wasKing, elo2:settings->prof->r2->elo, rank2:settings->prof->r2->rank, games2:settings->prof->r2->rankedGames, av:settings->avatar, ab:settings->avatarBg').limit(1000);
    if (q.error) throw q.error;
    Friends.list = q.data.filter(r => r.id !== Cloud.user.id).map(r => ({id:r.id, name:r.username, xp:+r.xp || 0, elo:r.elo != null ? Math.round(+r.elo) : ELO_START,
      rank:r.rank != null ? +r.rank : null, games:+r.games || 0, king:!!r.king, elo2:r.elo2 != null ? Math.round(+r.elo2) : ELO_START, rank2:r.rank2 != null ? +r.rank2 : null, games2:+r.games2 || 0, av:r.av || '🥒', ab:r.ab || '#5ec4ad'}));
    Friends.loadedAt = performance.now();
  } catch (e) { Friends.err = 'Could not load your friends: ' + (e.message || e); }
  Friends.loading = false;
  if (UI.screen === 'sFriends') renderFriends();
}
// everyone: the accounts, plus anyone online who isn't in the list yet (signed up a moment ago)
function friendsAll() {
  const out = (Friends.list || []).map(f => Object.assign({}, f, {on:Friends.online[f.id] || null}));
  for (const m of friendsOnlineList()) if (!out.some(f => f.id === m.id)) out.push({id:m.id, name:m.n, xp:0, elo:ELO_START, rank:null, games:0, av:m.av || '🥒', ab:m.ab || '#5ec4ad', on:m});
  const w = f => !f.on ? 2 : f.on.st === 'match' ? 0 : 1;
  return out.sort((a, b) => w(a) - w(b) || String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase()));
}
function friendStatus(f) {
  if (!f.on) return {cls:'off', text:'Offline'};
  if (f.on.st === 'match') return {cls:'play', text:'Playing · ' + (f.on.d || 'a match')};
  if (f.on.st === 'queue') return {cls:'queue', text:f.on.d || 'In queue'};
  if (f.on.st === 'watch') return {cls:'on', text:f.on.d || 'Spectating'};
  return {cls:'on', text:'Online'};
}
function canWatch(f) {
  if (!f.on || f.on.st !== 'match') return {ok:false, why:''};
  if (f.on.v !== GAME_VERSION) return {ok:false, why:'They\'re on v' + f.on.v + ' and you\'re on v' + GAME_VERSION + ': you both need the same version to spectate.'};
  if (!f.on.wk) return {ok:false, why:'Their match can\'t be watched right now (connecting to the game server…).'};
  return {ok:true, why:''};
}
function friendRank(f, two) {   // (v2.8 two = the 2v2 rank)
  const g = two ? f.games2 : f.games, e = two ? f.elo2 : f.elo, r = two ? f.rank2 : f.rank;
  if (!g) return 'Unranked';
  const rk = r != null && RANKS[r] ? RANKS[r] : getRank(e);
  return g < PLACEMENT_GAMES ? 'In placement' : rk.name + ' · ' + e + ' ELO';
}
function renderFriends() {
  const list = $('frList'), note = $('frNote');
  if (!Cloud.sb) { note.textContent = 'Friends need an internet connection.'; list.innerHTML = ''; return; }
  if (!Cloud.user) {
    note.innerHTML = 'Sign in to see your friends: everybody with an account is on your list, and you can watch anyone who\'s playing.';
    list.innerHTML = '<button class="btn primary" id="frSign">Sign in / create account</button>'; $('frSign').onclick = () => goSignIn(); return;
  }
  const all = friendsAll(), on = all.filter(f => f.on).length;
  note.innerHTML = (Friends.msg ? '<span class="bad">' + esc0(Friends.msg) + '</span><br>' : '') +
    (Friends.err ? '<span class="bad">' + esc0(Friends.err) + '</span>' : !Friends.list && Friends.loading ? 'Loading…' :
      `<b>${esc0(onlineText(true) || 'Nobody else online')}</b><br>Everybody with an account is your friend. <b>${on}</b> online now. Click a friend to see their profile; if they're in a match you can spectate it.`);
  list.innerHTML = all.map((f, i) => {
    const s = friendStatus(f), w = canWatch(f), L = levelOf(f.xp).level;
    return `<button class="frRow ${s.cls}" data-i="${i}"><span class="frAv" style="background:${esc0(f.ab)}">${esc0(f.av)}</span>
      <span class="frMain"><b>${esc0(f.name)}</b><small>Level ${L} · 1v1: ${esc0(friendRank(f))} · 2v2: ${esc0(friendRank(f, true))}</small></span>
      <span class="frSt"><i></i>${esc0(s.text)}</span>${w.ok ? '<span class="btn small primary frWatch" data-w="' + i + '">👁 Spectate</span>' : ''}</button>`;
  }).join('') || '<p class="dim">Nobody else has an account yet.</p>';
  for (const b of list.querySelectorAll('.frRow')) b.onclick = e => {
    const f = all[+b.dataset.i];
    if (e.target.closest('[data-w]')) return spectate(f);
    friendCard(f);
  };
}
function friendCard(f) {
  Friends.sel = f;
  const fresh = friendsAll().find(x => x.id === f.id) || f, s = friendStatus(fresh), w = canWatch(fresh), L = levelOf(fresh.xp).level;
  const rk = fresh.games && fresh.games >= PLACEMENT_GAMES ? (fresh.rank != null && RANKS[fresh.rank] ? RANKS[fresh.rank] : getRank(fresh.elo)) : null;
  $('frCardBody').innerHTML = `<div class="topbar"><h2 style="margin:0">Profile</h2><button class="btn small ghost" id="frClose">Close</button></div>
    <div class="frHead"><span class="frAv big" style="background:${esc0(fresh.ab)}">${esc0(fresh.av)}</span>
      <div><div class="frName">${esc0(fresh.name)}</div><div class="frSt ${s.cls}"><i></i>${esc0(s.text)}</div></div>
      ${rk ? '<div class="frBadge">' + rankIcon(fresh.king && fresh.elo >= PICKLE_KING.min ? 'king' : rk.id, 64) + '</div>' : ''}</div>
    <div class="frStats"><div><b>${L}</b><small>Level</small></div><div><b>${rk ? rk.name : fresh.games ? 'Placing' : '-'}</b><small>1v1 rank${rk ? ' · ' + fresh.elo : ''}</small></div>
      <div><b>${(x => x ? x.name : fresh.games2 ? 'Placing' : '-')(fresh.games2 >= PLACEMENT_GAMES ? (fresh.rank2 != null && RANKS[fresh.rank2] ? RANKS[fresh.rank2] : getRank(fresh.elo2)) : null)}</b><small>2v2 rank${fresh.games2 >= PLACEMENT_GAMES ? ' · ' + fresh.elo2 : ''}</small></div><div><b>${(fresh.games || 0) + (fresh.games2 || 0)}</b><small>Ranked games</small></div></div>
    ${fresh.king ? '<p class="good">👑 Has been the Pickle King</p>' : ''}
    <button class="btn primary big" id="frSpec" ${w.ok ? '' : 'disabled'}>👁 Spectate${fresh.on && fresh.on.st === 'match' ? ' · ' + esc0(fresh.on.d || '') : ''}</button>
    <p class="dim" id="frWhy">${w.ok ? 'Watch their match live. Esc opens the menu to stop watching.' : w.why || (fresh.on ? 'They\'re not in a match right now.' : 'They\'re offline.')}</p>`;
  $('frCard').classList.add('on');
  $('frClose').onclick = () => { $('frCard').classList.remove('on'); Friends.sel = null; };
  $('frSpec').onclick = () => spectate(fresh);
}

// ---------------- the player being watched: stream to spectators ----------------
function watchHostStart() {   // startMatch: a new match (spectators already watching follow into it)
  if (typeof Cloud === 'undefined' || !Cloud.user || Game.mode === 'watch') return;
  Watch.matchId++;
  if (Watch.ws && Watch.ws.readyState <= 1) { if (Watch.viewers.size) watchSendStart(); friendsTrack(); return; }
  watchOpen();
}
function watchOpen() {
  clearTimeout(Watch.retryT);
  const key = 'w' + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 6);
  let ws; try { ws = new WebSocket(GAME_SERVER + '/lobby?k=' + key + '&host=1'); } catch (e) { return; }
  Watch.ws = ws; Watch.key = null; Watch.viewers = new Set(); Watch.names = {};
  ws.onmessage = e => {
    if (Watch.ws !== ws) return;
    let d = String(e.data), from = null; const bar = d.indexOf('|');
    if (bar > 0 && bar < 6 && /^\d+$/.test(d.slice(0, bar))) { from = +d.slice(0, bar); d = d.slice(bar + 1); }
    let m; try { m = JSON.parse(d); } catch (err) { return; }
    if (m._srv === 'hello') { Watch.key = key; friendsTrack(); }
    else if (m._srv === 'join') { Watch.viewers.add(m.id); watchSendStart(); watchBadge(); }
    else if (m._srv === 'leave') { Watch.viewers.delete(m.id); delete Watch.names[m.id]; watchBadge(); specViewerLeft(m.id); }
    else if (m.k === 'wpos' && from != null) specFromViewer(from, m);   // (v2.18.1 where they walk)
    else if (m.k === 'whi' && from != null) { Watch.names[from] = String(m.n || 'Someone').slice(0, 20); watchBadge(); specFromViewer(from, m); if (app === 'game') showMsg('👁 ' + Watch.names[from].toUpperCase(), 'is watching your match', 'info'); }
  };
  ws.onclose = () => {
    if (Watch.ws !== ws) return;
    Watch.ws = null; Watch.key = null; Watch.viewers = new Set(); watchBadge(); friendsTrack();
    // (the free server may be asleep or restarting: try again while the match goes on)
    if (app === 'game' && Game.mode !== 'watch') Watch.retryT = setTimeout(() => { if (app === 'game' && !Watch.ws && Game.mode !== 'watch') watchOpen(); }, 15000);
  };
}
function watchHostStop() {
  clearTimeout(Watch.retryT);
  const ws = Watch.ws; Watch.ws = null; Watch.key = null; Watch.viewers = new Set(); watchBadge();
  if (ws) { try { ws.close(); } catch (e) {} }
  friendsTrack();
}
function watchSend(o) { const ws = Watch.ws; if (ws && ws.readyState === 1 && Watch.viewers.size) ws.send(JSON.stringify(o)); }
function watchBadge() {
  const el = $('watchers'); if (!el) return;
  const n = Watch.viewers.size, names = Object.values(Watch.names);
  el.classList.toggle('on', n > 0 && app === 'game');
  el.textContent = '👁 ' + (names.length ? names.slice(0, 3).join(', ') + (n > 3 ? ' +' + (n - 3) : '') : n) + (n === 1 && !names.length ? ' watching' : names.length ? '' : ' watching');
}
function watchSendStart() {
  const me = (typeof cloudName === 'function' && cloudName()) || 'Player';
  const fix = n => n === 'You' ? me : String(n || '').replace(/^You \+ /, me + ' + ').replace(/ \+ You$/, ' + ' + me);
  watchSend({k:'wstart', id:Watch.matchId, cfg:Sim.cfg, looks:Sim.players.map(p => lookOf(p.look || {})), names:(Game.names || []).map(fix),
    pnames:(Game.pnames || Game.names || []).map(fix), idx:localSides()[0] || 0, who:me});
  Watch.lastSnap = 0;
}
function watchTick() {   // every frame in a match: a snapshot every 1 / WATCH_HZ s while somebody watches
  if (!Watch.viewers.size || !Watch.ws || Watch.ws.readyState !== 1 || Game.mode === 'watch') return;
  const now = performance.now(); if (now - Watch.lastSnap < 1000 / WATCH_HZ) return;
  Watch.lastSnap = now;
  const o = netSnapshotObj();
  o.ts = Game.mode === 'guest' ? (Net.ts || 1) : Game.paused ? 0.001 : Math.max(0.001, (FX.slowmo || 1) * (FX.focus || 1));
  watchSend(o);
}
function watchEvents(events) { if (!Watch.viewers.size) return; const ev = netEvFilter(events); if (ev.length) watchSend({k:'ev', ev}); }

// ---------------- the spectator ----------------
function spectate(f) {
  const w = canWatch(f); if (!w.ok) return;
  $('frCard').classList.remove('on');
  spectateStop(); if (Net.role) netClose();
  Friends.msg = '';
  const key = f.on.wk;
  Object.assign(Spec, {key, who:f.name, matchId:null, pending:null, ended:''});
  Object.assign(Net, {role:'watch', via:'server', snaps:[], hostT:0, hostRecv:0, clock:null, jit:0, rtt:0.12, ts:1});
  showLoading(true, 'Joining ' + f.name + '\'s match…'); setLoading(0.05, 'Connecting');
  let ws; try { ws = new WebSocket(GAME_SERVER + '/lobby?k=' + encodeURIComponent(key)); } catch (e) { return spectateEnded('Could not reach the game server'); }
  Spec.ws = ws;
  const giveUp = setTimeout(() => { if (Spec.ws === ws && Spec.matchId == null) spectateEnded('Could not join ' + f.name + '\'s match (try again in a moment).'); }, 20000);
  ws.onmessage = e => {
    if (Spec.ws !== ws) return;
    let m; try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m._srv === 'hello') { ws.send(JSON.stringify({k:'whi', n:(typeof cloudName === 'function' && cloudName()) || 'Someone', sid:specSid(), look:lookOf(S)})); setLoading(0.15, 'Waiting for the match'); }
    else if (m._srv === 'left') spectateEnded(Spec.who + ' left the match.');
    else if (m.k === 'wstart') { clearTimeout(giveUp); if (m.id !== Spec.matchId) { Spec.matchId = m.id; specStart(m); } }
    else if (m.k === 'st') { if (Game.mode === 'watch' && app === 'game') netGuestSnapshot(m); }
    else if (m.k === 'ev') { if (Game.mode === 'watch' && app === 'game') for (const x of m.ev) Sim.events.push(x); }
    else if (m.k === 'wspec' || m.k === 'wlook') specFromHost(m);   // (v2.18.1 the other spectators)
  };
  ws.onclose = ev => {
    if (Spec.ws !== ws) return;
    clearTimeout(giveUp); Spec.ws = null;
    spectateEnded(ev.code === 4006 ? f.name + '\'s match has already finished.' : ev.code === 4002 ? 'That match already has the most spectators it can take.' : Spec.who + ' left the match.');
  };
}
async function specStart(m) {   // (a rematch can arrive while the last match is still loading: run them in turn)
  Spec.pending = m; if (Spec.loading) return;
  while (Spec.pending) {
    const w = Spec.pending; Spec.pending = null; Spec.loading = true;
    try { await startMatch('watch', {cfg:w.cfg, watch:w}); } catch (e) { console.warn('spectate', e); }
    Spec.loading = false;
  }
}
function spectateStop() {
  const ws = Spec.ws; Spec.ws = null; Spec.pending = null;
  if (ws) { try { ws.close(); } catch (e) {} }
  if (Net.role === 'watch') Object.assign(Net, {role:null, snaps:[], via:null});
}
function spectateEnded(msg) {
  const was = Spec.ws || Game.mode === 'watch' || Spec.key;
  spectateStop(); Spec.key = null;
  if (!was) return;
  showLoading(false);
  if (app === 'game' && Game.mode === 'watch') quitToMenu(true);
  Friends.msg = msg || ''; showScreen('sFriends');
}

// ---------------- wiring ----------------
$('mFriends').addEventListener('click', () => showScreen('sFriends'));
$('frRefresh').addEventListener('click', () => friendsLoad(true));
$('frCard').addEventListener('click', e => { if (e.target === $('frCard')) { $('frCard').classList.remove('on'); Friends.sel = null; } });
setInterval(() => { if (UI.screen === 'sFriends') renderFriends(); }, 15000);
setTimeout(friendsPresenceStart, 1200);   // (signed out: as a guest; cloudOnUser switches to the account once signed in)
