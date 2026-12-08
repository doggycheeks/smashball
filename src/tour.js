// ======================= CUSTOM TOURNAMENTS (v2.18) =======================
// A friend makes a tournament (1v1 or 2v2, 4 or 8 entries) and shares its 5-character code; friends join with it.
// Coordination runs on a Supabase Realtime channel 'pb3d-tour-<CODE>' (presence = who is in, broadcasts = the
// bracket): the creator's game owns the bracket and re-broadcasts it after every change. Empty entries / partners are
// computer players. Each bracket match is played the existing ways:
//   - nobody human in it: decided at once (computer vs computer)
//   - one human: an offline match on that player's computer (vs the computer team)
//   - two or more humans: a match-server lobby (src/lobby.js) with a code made from the tournament code + match id;
//     the first human of the match hosts it and seats everyone as the bracket says
// The match's host (or the lone player) reports the winner; the bracket moves on when a round is complete.
const TOUR_SIZES = [['4', '4 entries'], ['8', '8 entries']], TOUR_FORMATS = [['1v1', '1v1 singles'], ['2v2', '2v2 doubles']], TOUR_LEN = [['7', 'Games to 7'], ['11', 'Games to 11']];
const TOUR_CPU = ['Blaze', 'Nova', 'Rocco', 'Juno', 'Kai', 'Mira', 'Tess', 'Ozzy', 'Lena', 'Vik', 'Pia', 'Ace', 'Remy', 'Zane', 'Ivy', 'Dash'];
const Tour = {ch:null, code:null, T:null, me:null, isHost:false, people:{}, view:'home', msg:'', joinT:null, opt:{format:'1v1', size:'4', diff:'medium', len:'11'}, playing:null};

const tourUid = () => (Cloud.user && Cloud.user.id) || Tour.anon || (Tour.anon = 'anon-' + Math.random().toString(36).slice(2, 10));
const tourMyInfo = () => ({uid:tourUid(), name:profName(), look:lookOf(S), elo:rankedStrength(S.prof), v:GAME_VERSION});
function tourHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function tourMatchCode(code, r, m) { let h = tourHash(code + ':' + r + ':' + m + ':' + (Tour.T ? Tour.T.started : 0)), c = ''; for (let i = 0; i < 5; i++) { c += CODE_ABC[h % CODE_ABC.length]; h = Math.floor(h / CODE_ABC.length) ^ tourHash(c + i); } return c; }

// ---------------- screen
function tourOpenScreen() { showScreen('sTour'); tourRender(); }
$('trBack').addEventListener('click', () => { if (Tour.code && !confirm('Leave the tournament?')) return; tourLeave(); showScreen('sModes'); });
function tourRender() {
  if (UI.screen !== 'sTour') return;
  const el = $('trBody'), T = Tour.T;
  if (!Tour.code) {   // create / join
    el.innerHTML = '<div class="trHome"><div class="card"><h3>Create a tournament</h3>' +
      '<div class="field"><label>Format</label><div class="seg" id="trFmt"></div></div><div class="field"><label>Size</label><div class="seg" id="trSize"></div></div>' +
      '<div class="field"><label>Computer players</label><div class="seg" id="trDiff"></div></div><div class="field"><label>Length</label><div class="seg" id="trLen"></div></div>' +
      '<p class="note">Venue: your Quick match choice (' + esc0((OPTS.venue.find(v => v[0] === S.venue) || [0, 'Random'])[1]) + '). The weather is random for every match.</p>' +
      '<button class="btn primary big" id="trCreate">Create tournament</button></div>' +
      '<div class="card"><h3>Join a tournament</h3><p class="note">Ask your friend for the 5-character code.</p><div class="row"><input class="codein small" id="trCode" maxlength="6" placeholder="CODE" autocomplete="off" spellcheck="false"><button class="btn" id="trJoin">Join</button></div>' +
      '<p class="note' + (Tour.msg ? '' : ' hidden') + '" id="trMsg">' + esc0(Tour.msg) + '</p></div></div>';
    seg($('trFmt'), TOUR_FORMATS, () => Tour.opt.format, v => { Tour.opt.format = v; });
    seg($('trSize'), TOUR_SIZES, () => Tour.opt.size, v => { Tour.opt.size = v; });
    seg($('trDiff'), OPTS.diff, () => Tour.opt.diff, v => { Tour.opt.diff = v; });
    seg($('trLen'), TOUR_LEN, () => Tour.opt.len, v => { Tour.opt.len = v; });
    $('trCreate').onclick = () => tourCreate();
    const go = () => { const c = netCleanCode($('trCode').value); if (c.length !== 5) { Tour.msg = 'Tournament codes are 5 letters / numbers'; return tourRender(); } tourJoin(c); };
    $('trJoin').onclick = go; $('trCode').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    return;
  }
  if (!T) { el.innerHTML = '<div class="card"><h3>Joining ' + esc0(Tour.code) + '…</h3><p class="note">' + esc0(Tour.msg || 'Looking for the tournament') + '</p></div>'; return; }
  const ppl = Object.values(T.people || {}), lvl = (OPTS.diff.find(d => d[0] === T.diff) || [0, ''])[1];
  let html = '<div class="lbHead"><div><div class="kicker">Tournament code</div><div class="bigcode">' + esc0(T.code) + '</div></div>' +
    '<div class="trInfo">' + (T.format === '2v2' ? '2v2 doubles' : '1v1 singles') + ' · ' + T.size + ' entries · computer: ' + esc0(lvl) + ' · games to ' + T.target + '</div></div>';
  if (Tour.msg) html += '<p class="note">' + esc0(Tour.msg) + '</p>';
  if (T.status === 'lobby') {
    const cap = T.size * (T.format === '2v2' ? 2 : 1);
    html += '<div class="card"><h3>Players (' + ppl.length + ' / ' + cap + ')</h3><div class="trPeople">' + ppl.map(p => '<span class="chip' + (p.uid === tourUid() ? ' on' : '') + '">' + esc0(p.name) + (p.uid === T.host ? ' ★' : '') + '</span>').join('') + '</div>' +
      '<p class="note">' + (T.format === '2v2' ? 'Teams are made in the order players joined (1st + 2nd, 3rd + 4th…). ' : '') + 'Empty spots are computer players.</p>' +
      (Tour.isHost ? '<button class="btn primary big" id="trStart"' + (ppl.length > cap ? ' disabled' : '') + '>Start tournament →</button>' : '<p class="note">Waiting for the host to start…</p>') + '</div>';
  } else html += tourBracketHtml(T);
  el.innerHTML = html;
  if ($('trStart')) $('trStart').onclick = () => tourStart();
  for (const b of el.querySelectorAll('[data-play]')) b.onclick = () => tourPlay(+b.dataset.r, +b.dataset.m);
  for (const b of el.querySelectorAll('[data-skip]')) b.onclick = () => { if (confirm('Let the computer decide this match?')) tourDecide(+b.dataset.r, +b.dataset.m, Math.random() < 0.5 ? 'a' : 'b', null, true); };
}
function tourBracketHtml(T) {
  const me = tourUid(), roundName = (r, n) => n - r === 1 ? 'Final' : n - r === 2 ? 'Semi-finals' : 'Quarter-finals';
  const nRounds = Math.log2(T.size);
  let h = T.status === 'done' ? '<div class="card trChamp">🏆 <b>' + esc0(tourEntrant(T, T.champion).name) + '</b> win' + (T.format === '2v2' ? '' : 's') + ' the tournament!' + (tourEntrant(T, T.champion).members.includes(me) ? ' That\'s you!' : '') + '</div>' : '';
  h += '<div class="trBracket">';
  for (let r = 0; r < nRounds; r++) {
    const rd = T.rounds[r] || [];
    h += '<div class="trRound"><div class="trRoundName">' + roundName(r, nRounds) + '</div>';
    const count = T.size / Math.pow(2, r + 1);
    for (let m = 0; m < count; m++) {
      const M = rd[m];
      if (!M) { h += '<div class="trMatch tbd"><div class="trE">—</div><div class="trE">—</div></div>'; continue; }
      const A = tourEntrant(T, M.a), B = tourEntrant(T, M.b), mine = A.members.includes(me) || B.members.includes(me);
      const row = (E, k) => '<div class="trE' + (M.w === k ? ' win' : M.w ? ' lose' : '') + (E.members.includes(me) ? ' me' : '') + '"><span>' + esc0(E.name) + '</span><b>' + (M.score ? M.score[k === 'a' ? 0 : 1] : '') + '</b></div>';
      h += '<div class="trMatch' + (mine && !M.w ? ' mine' : '') + '">' + row(A, 'a') + row(B, 'b');
      if (!M.w && r === T.round && T.status === 'running') {
        const humans = tourHumans(T, M);
        if (mine) h += '<button class="btn small primary" data-play data-r="' + r + '" data-m="' + m + '">' + (Tour.playing ? 'In progress…' : 'Play your match →') + '</button>';
        else h += '<div class="trSt">' + (humans.length ? 'Being played…' : 'Computer match') + '</div>';
        if (Tour.isHost && humans.length && !mine) h += '<button class="btn small ghost" data-skip data-r="' + r + '" data-m="' + m + '">Decide by computer</button>';
      }
      h += '</div>';
    }
    h += '</div>';
  }
  return h + '</div>';
}

// ---------------- channel
function tourChannel(code, onReady) {
  if (!Cloud.sb) { Tour.msg = 'Online features are not available right now'; tourRender(); return null; }
  const ch = Cloud.sb.channel('pb3d-tour-' + code, {config:{broadcast:{self:false}, presence:{key:tourUid()}}});
  ch.on('presence', {event:'sync'}, () => tourPresence());
  ch.on('broadcast', {event:'state'}, m => { const T = m.payload; if (!tourStateOk(T, code)) return; if (T.v !== GAME_VERSION) { Tour.msg = 'That tournament is on a different game version (' + T.v + '): reload the page'; tourLeave(true); return tourRender(); } Tour.T = T; Tour.msg = ''; clearTimeout(Tour.joinT); tourRender(); tourAutoNext(); });
  ch.on('broadcast', {event:'hello'}, () => { if (Tour.isHost) tourBroadcast(); });
  ch.on('broadcast', {event:'result'}, m => { const p = m.payload || {}; if (Tour.isHost) tourDecide(p.r, p.m, p.w, p.score); });
  ch.subscribe(st => { if (st === 'SUBSCRIBED') { ch.track(tourMyInfo()); onReady && onReady(); } });
  return ch;
}
// a bracket from the channel: only the creator's game sends it (the creator ignores others'), same host as before, sane
// sizes (a huge size froze the bracket loop) and plain-number scores / lengths (they go into innerHTML)
function tourStateOk(T, code) {
  if (Tour.isHost || !T || typeof T !== 'object' || T.code !== code) return false;
  if (Tour.T && Tour.T.host !== T.host) return false;
  if ((T.size !== 4 && T.size !== 8) || (T.target !== 7 && T.target !== 11) || !Array.isArray(T.rounds) || !Array.isArray(T.entrants)) return false;
  for (const rd of T.rounds) if (Array.isArray(rd)) for (const M of rd) if (M && M.score) M.score = Array.isArray(M.score) ? M.score.map(x => x | 0) : null;
  T.round = T.round | 0;
  return true;
}
function tourCreate() {
  tourLeave(true);
  const code = lobbyCode(); Tour.code = code; Tour.isHost = true;
  Tour.T = {code, v:GAME_VERSION, host:tourUid(), format:Tour.opt.format, size:+Tour.opt.size, diff:Tour.opt.diff, target:+Tour.opt.len, map:S.venue || 'random', weather:true,
    people:{[tourUid()]:tourMyInfo()}, order:[tourUid()], status:'lobby', rounds:[], round:0, entrants:[], started:0};
  Tour.ch = tourChannel(code, () => tourBroadcast());
  tourRender();
}
function tourJoin(code) {
  tourLeave(true);
  Tour.code = code; Tour.isHost = false; Tour.msg = '';
  Tour.ch = tourChannel(code, () => { Tour.ch.send({type:'broadcast', event:'hello', payload:{uid:tourUid()}}); });
  Tour.joinT = setTimeout(() => { if (!Tour.T) { Tour.msg = 'No tournament with code ' + code + ' (check it, or ask your friend to create a new one)'; tourLeave(true); tourRender(); } }, 9000);
  tourRender();
}
function tourLeave(quiet) {
  clearTimeout(Tour.joinT);
  if (Tour.ch) { try { Cloud.sb.removeChannel(Tour.ch); } catch (e) {} }
  Tour.ch = null; Tour.T = null; Tour.isHost = false; Tour.playing = null; if (!quiet) Tour.msg = '';
  Tour.code = null;
}
function tourBroadcast() { if (Tour.ch && Tour.isHost && Tour.T) Tour.ch.send({type:'broadcast', event:'state', payload:Tour.T}); tourRender(); }
function tourPresence() {
  if (!Tour.ch) return;
  const st = Tour.ch.presenceState(), seen = {};
  for (const k of Object.keys(st)) for (const p of st[k]) if (p && p.uid) seen[p.uid] = {uid:p.uid, name:String(p.name || 'Player').slice(0, 20), look:p.look, elo:p.elo, v:p.v};
  Tour.people = seen;
  if (!Tour.isHost || !Tour.T) return;
  const T = Tour.T;
  if (T.status === 'lobby') {   // the room: everyone here, in the order they arrived
    for (const uid of Object.keys(seen)) if (!T.order.includes(uid) && seen[uid].v === GAME_VERSION) T.order.push(uid);
    T.order = T.order.filter(u => seen[u]);
    T.people = {}; for (const u of T.order) T.people[u] = seen[u];
  }
  tourBroadcast();
}

// ---------------- bracket
const tourEntrant = (T, id) => T.entrants[id] || {name:'?', members:[]};
const tourHumans = (T, M) => [...tourEntrant(T, M.a).members, ...tourEntrant(T, M.b).members].filter(u => u && T.people[u]);
function tourStart() {
  const T = Tour.T; if (!T || T.status !== 'lobby') return;
  const per = T.format === '2v2' ? 2 : 1, humans = T.order.slice(0, T.size * per), cpus = TOUR_CPU.slice().sort(() => Math.random() - 0.5);
  const entrants = [];
  for (let i = 0; i < T.size; i++) {
    const members = humans.slice(i * per, i * per + per); while (members.length < per) members.push(null);
    const names = members.map(u => u ? T.people[u].name : 'CPU ' + cpus.pop());
    entrants.push({id:i, members, names, name:names.join(' + ')});
  }
  // seed: humans spread out (so friends don't all meet in round 1), the rest random
  const order = entrants.map(e => e.id).sort((a, b) => (entrants[b].members.filter(Boolean).length - entrants[a].members.filter(Boolean).length) || Math.random() - 0.5);
  const slots = new Array(T.size), step = T.size / 2;
  order.forEach((id, k) => { const pos = k < step ? k * 2 : (k - step) * 2 + 1; slots[pos] = id; });
  T.entrants = entrants; T.rounds = [[]]; T.round = 0; T.status = 'running'; T.started = Date.now();
  for (let m = 0; m < T.size / 2; m++) T.rounds[0].push({a:slots[2 * m], b:slots[2 * m + 1], w:null, score:null});
  tourResolveCpu(); tourBroadcast(); tourAutoNext();
}
function tourResolveCpu() {   // computer-only matches are decided at once
  const T = Tour.T, rd = T.rounds[T.round] || [];
  rd.forEach((M, m) => { if (!M.w && !tourHumans(T, M).length) { const w = Math.random() < 0.5 ? 'a' : 'b', lo = Math.floor(Math.random() * (T.target - 1)); M.w = w; M.score = w === 'a' ? [T.target, lo] : [lo, T.target]; } });
  tourAdvance();
}
function tourDecide(r, m, w, score, byHost) {
  const T = Tour.T; if (!T || T.status !== 'running') return;
  const M = (T.rounds[r] || [])[m]; if (!M || M.w) return;
  M.w = w === 'b' ? 'b' : 'a';
  M.score = score && score.length === 2 ? score.map(x => x | 0) : (M.w === 'a' ? [T.target, Math.floor(Math.random() * T.target)] : [Math.floor(Math.random() * T.target), T.target]);
  tourAdvance(); tourBroadcast(); tourAutoNext();
}
function tourAdvance() {
  const T = Tour.T, rd = T.rounds[T.round];
  if (!rd.every(M => M.w)) return;
  const winners = rd.map(M => M.w === 'a' ? M.a : M.b);
  if (winners.length === 1) { T.status = 'done'; T.champion = winners[0]; return; }
  T.round++; T.rounds[T.round] = [];
  for (let i = 0; i < winners.length; i += 2) T.rounds[T.round].push({a:winners[i], b:winners[i + 1], w:null, score:null});
  tourResolveCpu();
}
// a match of mine is ready: say so (and open it when it can start)
function tourAutoNext() {
  const T = Tour.T; if (!T || T.status !== 'running' || Tour.playing || app === 'game') return;
  const me = tourUid(), rd = T.rounds[T.round] || [];
  const m = rd.findIndex(M => !M.w && [...tourEntrant(T, M.a).members, ...tourEntrant(T, M.b).members].includes(me));
  if (m >= 0) { Tour.msg = 'Your match is ready: ' + tourEntrant(T, rd[m].a).name + ' vs ' + tourEntrant(T, rd[m].b).name; if (UI.screen === 'sTour') tourRender(); }
}

// ---------------- playing a bracket match
function tourPlay(r, m) {
  const T = Tour.T, M = T && T.rounds[r] && T.rounds[r][m]; if (!M || M.w || Tour.playing) return;
  const me = tourUid(), A = tourEntrant(T, M.a), B = tourEntrant(T, M.b), humans = tourHumans(T, M);
  const mySide = A.members.includes(me) ? 0 : 1, doubles = T.format === '2v2';
  const info = {r, m, code:T.code, a:M.a, b:M.b};
  Tour.playing = info;
  if (humans.length <= 1) {   // just me: offline against the computer team (I'm always seat 0 here, so flip a / b if needed)
    const mine = mySide === 0 ? A : B, opp = mySide === 0 ? B : A;
    info.flip = mySide === 1;
    const partner = doubles ? mine.names[mine.members.indexOf(me) === 0 ? 1 : 0] : null;
    startMatch('single', {format:doubles ? 'doubles' : 'singles', diff:T.diff, map:T.map, weather:T.weather, bestOf:1, oppNames:doubles ? opp.names : [opp.names[0], opp.names[0]],
      partnerName:partner, teamName:opp.name, modeId:'tour', modeCfg:{target:T.target}, tour:info});
    return;
  }
  // a lobby on the match server; the first human of the match (bracket order) hosts it
  const order = [...A.members, ...B.members].filter(u => u && T.people[u]), host = order[0] === me;
  const seats = doubles ? [A.members[0], B.members[0], A.members[1], B.members[1]] : [A.members[0], B.members[0], null, null];
  Lobby.tour = Object.assign(info, {seatsUid:seats, expect:order.length, t0:performance.now()});
  lobbyOpen(tourMatchCode(T.code, r, m), host);
  Lobby.tour = info;
  if (host) Object.assign(Lobby, {format:doubles ? 'doubles' : 'singles', diff:T.diff, map:T.map, bestOf:'1', ranked:false, target:T.target, weatherPick:T.weather ? weatherPick(T.map) : null});
  clearTimeout(Tour.startT);
  if (host) Tour.startT = setTimeout(() => tourLobbyStart(true), 30000);   // whoever made it in 30 s (the rest: computer)
}
// lobby host: everyone of the match is in -> seat them as the bracket says and start
function tourLobbyCheck() {
  const L = Lobby.tour; if (!L || !Lobby.host || Lobby.inMatch) return;
  if (Object.keys(Lobby.people).length >= L.expect) tourLobbyStart(false);
}
function tourLobbyStart(timeout) {
  const L = Lobby.tour; if (!L || !Lobby.host || Lobby.inMatch || Lobby.myId == null) return;
  clearTimeout(Tour.startT);
  const byUid = {}; for (const id of Object.keys(Lobby.people)) { const p = Lobby.people[id]; if (p.uid) byUid[p.uid] = +id; }
  byUid[tourUid()] = 0;
  Lobby.seats = L.seatsUid.map(u => u && byUid[u] != null ? byUid[u] : -1);
  // computer names from the bracket
  Lobby.cpuNames = L.seatsUid.map((u, s) => { const E = tourEntrant(Tour.T, s % 2 === 0 ? L.a : L.b); return u ? null : E.names[s < 2 ? 0 : 1]; });
  lobbyBroadcast(); lobbyStart();
}
// results card: report, then "Back to tournament"
function tourGameOver(w, won) {
  const info = (Game.lastOpts && Game.lastOpts.tour) || (Game.lobby && Lobby.tour);
  if (!info || !Tour.T) return;
  Game.tourInfo = info;
  const side = info.flip ? 1 - w : w, sc = info.flip ? [Match.score[1], Match.score[0]] : Match.score.slice();
  const reporter = !Game.lobby || Lobby.host;
  if (reporter) {
    const p = {r:info.r, m:info.m, w:side === 0 ? 'a' : 'b', score:sc};
    if (Tour.isHost) tourDecide(p.r, p.m, p.w, p.score); else if (Tour.ch) Tour.ch.send({type:'broadcast', event:'result', payload:p});
  }
  $('resSub').textContent = 'Tournament ' + Tour.T.code + ' · ' + (won ? 'you go through!' : 'knocked out');
  $('rematchBtn').textContent = 'Back to tournament'; $('rematchBtn').disabled = false;
}
function tourRematch() {
  if (!Game.tourInfo || !Tour.T) return false;
  Game.tourInfo = null; Tour.playing = null;
  if (Game.lobby) { Lobby.tour = null; lobbyLeave(true); }
  quitToMenu(); tourOpenScreen(); tourAutoNext();
  return true;
}
