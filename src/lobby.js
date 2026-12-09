// ======================= LOBBIES: private online matches for up to 4 (v2.2) =======================
// A host creates a lobby and gets a 5-character code; up to 3 friends join with it. Four seats: team A (near) = seats
// 0 and 2, team B (far) = seats 1 and 3 (= Sim.players indices). Everyone picks a seat; empty seats are played by the
// computer at the level the host picks. So: you + CPU vs a friend + CPU, two friends vs two CPUs, three players + a
// CPU, or four players. Singles uses seats 0 and 1.
// Transport: the match server's /lobby (server/relay.py): a star where the host's messages reach every guest and a
// guest's reach the host as "<id>|<json>". The host's game runs the match exactly like a 1v1 host (snapshots to
// everyone, inputs from each guest to its own player, lag compensation per player). Lobbies need the match server
// (there is no direct-link fallback for 4 players): while a free instance wakes up the game retries for ~75 s.
const LOBBY_SEATS = 4;
const Lobby = {on:false, host:false, code:null, myId:null, seats:[-1, -1, -1, -1], people:{}, format:'doubles', diff:'medium', map:'random',
  bestOf:'1', inMatch:false, retryT:null, status:'', ranked:false};   // (v2.6 ranked: every seat a player, ELO counts)
const lobbyAllPlayers = () => seatsUsed().every(s => Lobby.seats[s] >= 0);
const lobbyCode = () => { let c = ''; for (let i = 0; i < 5; i++) c += CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]; return c; };
const seatsUsed = () => Lobby.format === 'singles' ? [0, 1] : [0, 1, 2, 3];

// ---------------- connecting ----------------
function lobbyOpen(code, host) {
  netClose(); netServerWake();
  Object.assign(Lobby, {on:true, host, code, myId:null, seats:[-1, -1, -1, -1], people:{}, inMatch:false, status:'Connecting to the game server…'});
  if (host) Object.assign(Lobby, {format:S.lobbyFormat || 'doubles', diff:S.diff, map:S.venue || 'random', bestOf:S.bestOf || '1'});
  showScreen('sLobby'); renderLobby();
  const t0 = performance.now();
  const attempt = () => {
    if (!Lobby.on || Lobby.code !== code) return;
    let ws, opened = false;
    try { ws = new WebSocket(GAME_SERVER + '/lobby?k=' + encodeURIComponent(code) + (host ? '&host=1' : '')); } catch (e) { return lobbyFail('Could not reach the game server'); }
    Net.srv = ws; Net.role = host ? 'host' : 'guest'; Net.via = 'server';
    ws.onmessage = e => lobbyRecv(ws, e.data);
    ws.onopen = () => { opened = true; };
    ws.onclose = ev => {
      if (Net.srv !== ws) return;
      Net.srv = null;
      if (ev.code === 4005 && host) { Lobby.code = lobbyCode(); return lobbyOpen(Lobby.code, true); }   // code clash: a new one
      if (ev.code === 4006 && (Lobby.auto || Lobby.tour) && performance.now() - t0 < (Lobby.tour ? 40000 : 15000)) { Lobby.retryT = setTimeout(attempt, 1000); return; }   // (v2.8 queue: the captain's lobby is a moment away)
      if (ev.code === 4006) return lobbyFail(Lobby.auto ? 'The match could not be set up - try the queue again' : 'No lobby with code ' + code + ' (check it, or ask your friend to create a new one)');
      if (ev.code === 4002) return lobbyFail('That lobby is full');
      if (Lobby.inMatch || (opened && Lobby.myId != null)) return lobbyFail(host ? 'Lost the connection to the game server' : 'The host closed the lobby');
      // never got in: a free server may still be waking up - keep trying for a while
      if (performance.now() - t0 < 75000) {
        Lobby.status = 'Waking up the game server… (this can take up to a minute)'; renderLobby();
        Lobby.retryT = setTimeout(attempt, 3000);
      } else lobbyFail('The game server is not responding right now. Try again in a minute.');
    };
  };
  attempt();
}
function lobbyFail(msg) {
  const wasMatch = Lobby.inMatch;
  const wasTour = !!Lobby.tour;
  const tourDone = wasTour && wasMatch && app === 'game' && Match.state === 'over';   // (v2.18 the tournament match is over: stay on its results)
  lobbyLeave(true);
  if (tourDone) return;
  if (wasMatch && app === 'game') quitToMenu();
  if (wasTour && typeof tourOpenScreen === 'function') { Tour.playing = null; Tour.msg = msg; tourOpenScreen(); return; }   // (v2.18 a tournament match)
  showScreen('sMulti');
  Lobby.status = msg; $('lobbyMsg').textContent = msg; $('lobbyMsg').classList.remove('hidden');
}
function lobbyLeave(quiet) {
  clearTimeout(Lobby.retryT); clearInterval(Lobby.pingT); if (Lobby.auto) clearTimeout(Lobby.auto.timer); Lobby.auto = null;
  Lobby.on = false; Lobby.inMatch = false; Net.multi = null; Lobby.tour = null; Lobby.cpuNames = null; Lobby.target = null; Lobby.weatherPick = null; Net.myIdx = null; Net.myConn = null;
  Lobby.leaving = true; netClose(); Lobby.leaving = false;
  if (!quiet) showScreen('sMulti');
}
// everything sent goes through the one socket (host: to every guest; guest: to the host)
function lobbySend(obj) { const ws = Net.srv; if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function lobbyRecv(ws, data) {
  if (Net.srv !== ws) return;
  let from = null;
  if (Lobby.host) { const bar = data.indexOf('|'); if (bar > 0 && bar < 6 && /^\d+$/.test(data.slice(0, bar))) { from = +data.slice(0, bar); data = data.slice(bar + 1); } }
  let m; try { m = JSON.parse(data); } catch (e) { return; }
  if (!m || typeof m !== 'object') return;
  Net.lastMsg = performance.now();
  if (m._srv) return from == null ? lobbyServer(m) : undefined;   // (only the server's own notes: a guest could forge 'leave' / 'hello')
  if (from != null) { m._from = from; m._idx = Net.multi ? Net.multi.idxOfId[from] : undefined; if (Net.multi && m._idx == null && /^(in|sw|arm|emote|ready|mvpv)$/.test(m.k)) return; }   // (an unseated guest can't drive player 1)
  // lobby messages
  if (m.k === 'lhello' && Lobby.host) return lobbyHello(from, m);
  if (m.k === 'lseat' && Lobby.host) return lobbySeat(from, m.seat);
  if (m.k === 'lobby' && !Lobby.host) { Object.assign(Lobby, {seats:m.seats, people:m.people, format:m.format, diff:m.diff, map:m.map, bestOf:m.bestOf, ranked:!!m.ranked}); if (!Lobby.inMatch) renderLobby(); return; }
  if (m.k === 'lerr' && !Lobby.host && m.to === Lobby.myId) return lobbyFail(m.msg);
  if (m.k === 'lstart' && !Lobby.host) return lobbyStartGuest(m);
  if (m.k === 'tolobby' && !Lobby.host) { lobbyBackToRoom(); return; }
  netOnMsg(m);   // match traffic (snapshots, events, inputs, pings)
}
function lobbyServer(m) {
  if (m._srv === 'hello') {
    Lobby.myId = m.id; Net.myConn = m.id; Net.open = true; Net.via = 'server'; Lobby.status = '';
    // the match socket doubles as both channels
    const ws = Net.srv, fake = label => ({label, get readyState() { return ws && ws.readyState === 1 ? 'open' : 'closed'; }, send:s => ws.send(s), close() {}});
    Net.ch = {ctrl:fake('ctrl'), state:fake('state')};
    clearInterval(Lobby.pingT);
    Lobby.pingT = setInterval(() => {
      if (!Lobby.on) return;
      netSend('ctrl', {k:'ping', c:performance.now()});
      if (!Lobby.host && performance.now() - Net.lastMsg > 12000) lobbyFail('Lost the connection to the host');
    }, 1000);
    if (Lobby.host) { Lobby.people[0] = {name:profName(), elo:rankedStrength(S.prof), elo2:rankedStrength(rkObj('2v2')), look:lookOf(S), host:true}; Lobby.seats = [0, -1, -1, -1]; lobbyBroadcast(); lobbyAutoCheck(); }
    else lobbySend({k:'lhello', uid:typeof tourUid === 'function' ? tourUid() : null, name:profName(), elo:rankedStrength(S.prof), elo2:rankedStrength(rkObj('2v2')), look:lookOf(S), v:GAME_VERSION});   // (v2.8 elo2 = the 2v2 rank)
    renderLobby();
  } else if (m._srv === 'join') { /* waits for its lhello */ }
  else if (m._srv === 'leave' && Lobby.host) {
    const p = Lobby.people[m.id]; delete Lobby.people[m.id];
    const seat = Lobby.seats.indexOf(m.id); if (seat >= 0) Lobby.seats[seat] = -1;
    if (Lobby.inMatch && Net.multi && seat >= 0) {   // a CPU takes over their player
      Sim.ctrl[seat] = 'ai'; if (typeof AIS !== 'undefined') AIS[seat] = null;
      if (typeof showMsg === 'function') showMsg((p ? p.name : 'A player') + ' LEFT', 'The computer takes over their player', 'info');
    }
    lobbyBroadcast(); renderLobby();
  } else if (m._srv === 'left' && !Lobby.host) lobbyFail('The host closed the lobby');
}
const lookOf = src => { const o = {}; for (const k of Object.keys(LOOK_DEF)) o[k] = src[k]; return o; };

// ---------------- host: seats ----------------
function lobbyHello(id, m) {
  if (m.v !== GAME_VERSION) { lobbySend({k:'lerr', to:id, msg:'Your game is a different version (' + m.v + ' vs ' + GAME_VERSION + '): reload the page'}); return; }
  const num = v => v != null ? Math.max(0, Math.round(+v) || 0) : ELO_START;
  Lobby.people[id] = {uid:m.uid || null, name:String(m.name || 'Player').slice(0, 20), elo:num(m.elo), elo2:num(m.elo2 != null ? m.elo2 : m.elo), look:m.look || P2_LOOK};
  // first free seat, other team first (the usual "you + CPU vs your friend + CPU")
  const order = [1, 2, 3, 0].filter(s => seatsUsed().includes(s));
  const free = order.find(s => Lobby.seats[s] === -1);
  if (free != null) Lobby.seats[free] = id;
  lobbyBroadcast(); renderLobby(); lobbyAutoCheck(); if (typeof tourLobbyCheck === 'function') tourLobbyCheck();
}
function lobbySeat(id, seat) {
  seat = seat | 0;
  if (!seatsUsed().includes(seat) || Lobby.seats[seat] !== -1 || Lobby.inMatch) return;
  const cur = Lobby.seats.indexOf(id); if (cur >= 0) Lobby.seats[cur] = -1;
  Lobby.seats[seat] = id; lobbyBroadcast(); renderLobby();
}
function lobbyBroadcast() {
  if (!Lobby.host) return;
  // (singles: anyone sitting in seat 2 / 3 moves to a free singles seat or watches)
  if (Lobby.format === 'singles') for (const s of [2, 3]) if (Lobby.seats[s] !== -1) { const id = Lobby.seats[s]; Lobby.seats[s] = -1; const f = [0, 1].find(x => Lobby.seats[x] === -1); if (f != null) Lobby.seats[f] = id; }
  lobbySend({k:'lobby', seats:Lobby.seats, people:Lobby.people, format:Lobby.format, diff:Lobby.diff, map:Lobby.map, bestOf:Lobby.bestOf, ranked:Lobby.ranked});
}
function lobbyCpuName(seat) { return ['', 'CPU Max', 'CPU Riley', 'CPU Zoe'][seat] || 'CPU'; }

// ---------------- starting the match ----------------
function lobbyStart() {
  if (!Lobby.host) return;
  const used = seatsUsed(), doubles = Lobby.format === 'doubles';
  let map = Lobby.map; if (!(map in MAPS)) { const ids = Object.keys(MAPS); map = ids[Math.floor(Math.random() * ids.length)]; }
  const cfg = {diff:Lobby.diff, target:Lobby.target || 11, bestOf:+Lobby.bestOf || 1, format:doubles ? 'doubles' : 'singles', court:S.court, map, weather:Lobby.weatherPick || null};   // (v2.18 tournaments: length + weather)
  const looks = [], pnames = [], ctrl = [], assign = {}, ratings = [];
  for (const s of used) {
    const id = Lobby.seats[s], p = id >= 0 ? Lobby.people[id] : null;
    const teamShirt = s % 2 === 0 ? (Lobby.people[Lobby.seats[0]] || {look:S}).look.shirt : AI_LOOK.shirt;
    looks[s] = p ? p.look : aiLookFor(lobbyCpuName(s) + s, teamShirt, s % 2 === 0 ? S.shorts : AI_LOOK.shorts);
    pnames[s] = p ? p.name : (Lobby.cpuNames && Lobby.cpuNames[s]) || lobbyCpuName(s);
    ctrl[s] = !p ? 'ai' : id === 0 ? 'human' : 'remote';
    if (p && id !== 0) assign[id] = s;
    ratings[s] = p ? (doubles ? (p.elo2 != null ? p.elo2 : p.elo) : p.elo) : CPU_ELO[cfg.diff];   // (v2.8 2v2 has its own rank)
  }
  const myIdx = Lobby.seats.indexOf(0);
  // v2.6 ranked lobby (1v1 or 2v2): only when every seat is a real player; each player's game applies its own ELO
  // change from the two teams' average ELO (ratings = everyone's ELO at the start)
  const ranked = Lobby.ranked && (lobbyAllPlayers() || !!Lobby.auto);   // (v2.8 the 2v2 queue fills empty seats with CPUs)
  Net.multi = {idxOfId:assign, ratings}; Lobby.inMatch = true;
  if (Lobby.auto) clearTimeout(Lobby.auto.timer);
  const hum = ctrl.map(c => c !== 'ai');   // (v2.25 which seats are people: coins pay the online rate only against a human)
  lobbySend({k:'lstart', cfg, looks, pnames, assign, ball:S.ballColor, elos:ratings, ranked, auto:!!Lobby.auto, hum});
  startMatch('host', {cfg, kind:ranked ? 'ranked' : undefined, lobby:{looks, pnames, ctrl, myIdx:myIdx >= 0 ? myIdx : 0, elos:ratings, hum}});
}
function lobbyStartGuest(m) {
  const myIdx = m.assign[Lobby.myId];
  if (myIdx == null) { Lobby.status = 'The match started without you (pick a seat for the next one)'; renderLobby(); return; }
  Net.myIdx = myIdx; Lobby.inMatch = true; Net.snaps = [];
  const ctrl = m.looks.map((l, i) => i === myIdx ? 'human' : 'remote');
  if (m.auto && !Lobby.auto) Lobby.auto = {n:0};
  startMatch('guest', {cfg:m.cfg, ballColor:m.ball, kind:m.ranked ? 'ranked' : undefined, lobby:{looks:m.looks, pnames:m.pnames, ctrl, myIdx, elos:m.elos || null, hum:Array.isArray(m.hum) ? m.hum : null}});
}
// after a match: everyone back in the lobby (the host decides)
function lobbyBackToRoom() {
  Lobby.inMatch = false; Net.multi = null;
  if (Lobby.host) lobbySend({k:'tolobby'});
  if (app === 'game') {
    app = 'menu'; Match.state = 'menu'; Game.paused = false;
    ['results', 'pause'].forEach(id => $(id).classList.remove('on')); hudShow(false); audioAmbience(null);
  }
  showScreen('sLobby'); renderLobby();
}

// ---------------- the lobby screen ----------------
function renderLobby() {
  if (UI.screen !== 'sLobby') return;
  $('lbCode').textContent = Lobby.code || '·····';
  $('lbStatus').textContent = Lobby.status || (Lobby.tour ? '🏆 Tournament match · waiting for everyone in this match to connect (' + Object.keys(Lobby.people).length + '/' + Lobby.tour.expect + ')… it starts by itself' : Lobby.auto ? '🏆 Ranked 2v2 · match found! Waiting for everyone to connect (' + Object.keys(Lobby.people).length + '/' + (Lobby.auto.n || 4) + ')…' : Lobby.host ? 'Send your friends the code. Click a seat to move; empty seats are the computer.' : 'Click an open seat to take it. The host starts the match.');
  $('lbRankedNote').innerHTML = Lobby.auto ? '🏆 <b>Ranked 2v2</b>: your 2v2 ELO counts (each team\'s average; computer players count at their level).' : Lobby.ranked ? (lobbyAllPlayers() ? '🏆 <b>Ranked</b>: ELO counts for everyone (doubles: each team\'s average ELO).' : '🏆 <b>Ranked</b> needs a player in every seat (no computer players).') : '';
  const used = seatsUsed(), lvl = (OPTS.diff.find(d => d[0] === Lobby.diff) || [0, 'Amateur'])[1];
  const seatHtml = s => {
    if (!used.includes(s)) return '';
    const id = Lobby.seats[s], p = id >= 0 ? Lobby.people[id] : null, me = id === Lobby.myId && id != null;
    return `<button class="seat${p ? ' taken' : ''}${me ? ' me' : ''}" data-seat="${s}"><span class="sn">${p ? esc0(p.name) + (me ? ' (you)' : '') + (p.host ? ' ★' : '') : 'CPU · ' + lvl}</span>
      <small>${p ? (e => getRank(e).name + ' · ' + e + ' ELO' + (Lobby.format === 'doubles' ? ' (2v2)' : ''))(Math.round(+(Lobby.format === 'doubles' && p.elo2 != null ? p.elo2 : p.elo != null ? p.elo : ELO_START)) || 0) : Lobby.auto ? 'computer player' : 'open seat · click to take it'}</small></button>`;
  };
  $('lbTeamA').innerHTML = '<div class="teamHead">Team A</div>' + seatHtml(0) + seatHtml(2);
  $('lbTeamB').innerHTML = '<div class="teamHead">Team B</div>' + seatHtml(1) + seatHtml(3);
  for (const b of document.querySelectorAll('#sLobby .seat')) b.onclick = () => {
    const s = +b.dataset.seat; if (Lobby.seats[s] !== -1 || Lobby.auto) return;
    if (Lobby.host) lobbySeat(0, s); else lobbySend({k:'lseat', seat:s});
  };
  const h = Lobby.host;
  for (const el of document.querySelectorAll('#sLobby .hostOnly')) el.classList.toggle('hidden', !h || !!Lobby.auto || !!Lobby.tour);   // (v2.18 a tournament match seats itself)
  $('lbGuestInfo').classList.toggle('hidden', h || !!Lobby.auto);
  $('lbCopy').classList.toggle('hidden', !!Lobby.auto);
  $('lbGuestInfo').textContent = h ? '' : (Lobby.format === 'doubles' ? 'Doubles' : 'Singles') + ' · computer: ' + lvl + ' · ' + ((OPTS.venue.find(v => v[0] === Lobby.map) || [0, 'Random'])[1]) + ' · ' + (Lobby.bestOf === '3' ? 'best of 3' : 'to 11');
  if (h) {
    seg($('lbFormat'), OPTS.format, () => Lobby.format, v => { Lobby.format = v; S.lobbyFormat = v; save(); lobbyBroadcast(); renderLobby(); });
    seg($('lbDiff'), OPTS.diff, () => Lobby.diff, v => { Lobby.diff = v; lobbyBroadcast(); renderLobby(); });
    seg($('lbVenue'), OPTS.venue, () => Lobby.map, v => { Lobby.map = v; lobbyBroadcast(); });
    seg($('lbLen'), OPTS.bestOf, () => Lobby.bestOf, v => { Lobby.bestOf = v; lobbyBroadcast(); });
    seg($('lbRanked'), [['off', 'Casual'], ['on', 'Ranked']], () => Lobby.ranked ? 'on' : 'off', v => { Lobby.ranked = v === 'on'; lobbyBroadcast(); renderLobby(); });
    $('lbStart').disabled = Lobby.myId == null || (Lobby.ranked && !lobbyAllPlayers());
  }
}
$('lbStart').addEventListener('click', lobbyStart);

// ---------------- v2.8 the ranked 2v2 queue's lobby (src/cloud.js r2Pair) ----------------
// n players were grouped by the queue's captain, who hosts this lobby. Once all of them are in (or after
// LOBBY_AUTO_WAIT s: whoever made it) the captain seats them by 2v2 ELO - the strongest with the weakest - fills empty
// seats with CPUs at the humans' level and starts. Ranked: ELO from the team averages (CPUs count at CPU_ELO).
const LOBBY_AUTO_WAIT = 15;
function lobbyAutoOpen(code, host, n) {
  if (typeof qmClose === 'function') qmClose();
  Lobby.auto = {n, timer:null};
  lobbyOpen(code, host);
  Lobby.auto = Lobby.auto || {n};
  if (host) {
    Object.assign(Lobby, {format:'doubles', ranked:true, map:'random', bestOf:'1'});
    Lobby.auto.timer = setTimeout(() => lobbyAutoStart(true), LOBBY_AUTO_WAIT * 1000);
  }
  renderLobby();
}
function lobbyAutoCheck() { if (Lobby.auto && Lobby.host && !Lobby.inMatch && Object.keys(Lobby.people).length >= Lobby.auto.n) lobbyAutoStart(false); }
function lobbyAutoStart(timeout) {
  if (!Lobby.auto || !Lobby.host || Lobby.inMatch || Lobby.myId == null) return;
  clearTimeout(Lobby.auto.timer);
  const ids = Object.keys(Lobby.people).map(Number).sort((a, b) => (Lobby.people[b].elo2 || 0) - (Lobby.people[a].elo2 || 0));
  // 4: best + worst vs the middle two · 3: the best (with a CPU) vs the other two · 2: opponents, each with a CPU
  const seats = [-1, -1, -1, -1];
  if (ids.length >= 4) { seats[0] = ids[0]; seats[2] = ids[3]; seats[1] = ids[1]; seats[3] = ids[2]; }
  else if (ids.length === 3) { seats[0] = ids[0]; seats[1] = ids[1]; seats[3] = ids[2]; }
  else { seats[0] = ids[0]; if (ids.length > 1) seats[1] = ids[1]; }
  Lobby.seats = seats;
  const avg = ids.reduce((a, id) => a + (Lobby.people[id].elo2 || ELO_START), 0) / Math.max(1, ids.length);
  Lobby.diff = rankedCpuDiff(avg);
  lobbyBroadcast(); lobbyStart();
}
$('lbLeave').addEventListener('click', () => lobbyLeave());
$('lbCopy').addEventListener('click', () => { if (Lobby.code && navigator.clipboard) navigator.clipboard.writeText(Lobby.code).catch(() => {}); $('lbCopy').textContent = 'Copied!'; setTimeout(() => { $('lbCopy').textContent = 'Copy code'; }, 1200); });
$('lobbyCreate').addEventListener('click', () => { if (needAccount()) lobbyOpen(lobbyCode(), true); });
const lobbyJoinGo = () => { const c = netCleanCode($('lobbyIn').value); if (c.length !== 5) { $('lobbyMsg').textContent = 'Lobby codes are 5 letters / numbers'; $('lobbyMsg').classList.remove('hidden'); return; } if (needAccount()) lobbyOpen(c, false); };
$('lobbyJoin').addEventListener('click', lobbyJoinGo);
$('lobbyIn').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') lobbyJoinGo(); });
$('mLobby').addEventListener('click', () => { $('lobbyRow').classList.toggle('hidden'); $('lobbyMsg').classList.add('hidden'); });
