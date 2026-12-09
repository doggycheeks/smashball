// ======================= CLOUD (Supabase): accounts, saved profile, stats, leaderboard, matchmaking =======================
// Everything here is optional: if the library or the project can't be reached, offline play is unaffected and online
// matchmaking falls back to the public PeerJS broker. The database side is supabase/schema.sql (see supabase/README.md).
// The publishable key is meant to be public; row-level security in the schema decides what each player may read/write.
const CLOUD_URL = 'https://bzpugqbtftdnrxbgesjk.supabase.co';
const CLOUD_KEY = 'sb_publishable_MMw24RXd49hNcGnxROXF6Q_Pz53m0Ks';
const Cloud = {sb:null, user:null, profile:null, applying:false, saveT:null, tab:'account', signup:false, msg:'', busy:false,
  statsCache:null, boardCache:null};
// settings that follow you between computers (graphics quality stays per computer)
const CLOUD_LOCAL_ONLY = new Set(['quality', 'showFps', 'p2', 'mapRandomV155', 'map', 'customModel', 'customYaw', 'customSize', 'seenVersion']);   // the .glb itself stays in this browser

function cloudInit() {
  if (!window.supabase || !supabase.createClient) { console.warn('cloud: supabase library missing'); return; }
  try {
    // (v2.1: on the website a password-reset link lands back here with its sign-in in the URL: read it)
    Cloud.sb = supabase.createClient(CLOUD_URL, CLOUD_KEY, {auth:{persistSession:true, autoRefreshToken:true,
      detectSessionInUrl:/^https?:$/.test(location.protocol), storageKey:'pb3d-auth'}});
  } catch (e) { console.warn('cloud: disabled', e); Cloud.sb = null; return; }
  // (no awaiting inside this callback: supabase-js can deadlock if the handler awaits another auth call)
  Cloud.sb.auth.onAuthStateChange((ev, session) => setTimeout(() => {
    if (ev === 'PASSWORD_RECOVERY') {   // opened from the reset email's link: ask for the new password
      Cloud.reset = {step:'new'}; Cloud.tab = 'account'; Cloud.tabSet = true; Cloud.msg = 'Choose your new password.';
      if (typeof showScreen === 'function' && app !== 'game') showScreen('sAccount');
    }
    cloudOnUser(session ? session.user : null);
  }, 0));
}

// ---------------- auth ----------------
// v1.8.6: the password rules set in Supabase (Authentication -> Sign In / Providers -> Email). Supabase enforces them
// itself; this copy only lets the form say them up front and explain a rejected password in plain words.
// Keep it in step with the dashboard if those settings change.
const PASS_RULE = {min:10, lower:true, upper:true, digit:true, symbol:true};
const PASS_SYMBOLS = /[!@#$%^&*()_+\-=\[\]{};':"|<>?,.\/`~]/;
const PASS_HINT = PASS_RULE.min + '+ characters: a-z, A-Z, 0-9 and a symbol';
function passProblems(pw) {
  const need = [];
  if (pw.length < PASS_RULE.min) need.push('at least ' + PASS_RULE.min + ' characters');
  if (PASS_RULE.lower && !/[a-z]/.test(pw)) need.push('a lowercase letter');
  if (PASS_RULE.upper && !/[A-Z]/.test(pw)) need.push('an uppercase letter');
  if (PASS_RULE.digit && !/[0-9]/.test(pw)) need.push('a number');
  if (PASS_RULE.symbol && !PASS_SYMBOLS.test(pw)) need.push('a symbol like ! @ # $');
  if (!need.length) return '';
  return 'Password needs ' + (need.length === 1 ? need[0] : need.slice(0, -1).join(', ') + ' and ' + need[need.length - 1]);
}
async function cloudSignUp(username, email, password) {
  username = String(username || '').trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) throw new Error('Username: 3-20 letters, numbers or _');
  const weak = passProblems(String(password || ''));
  if (weak) throw new Error(weak);
  const {data:free, error:e1} = await Cloud.sb.rpc('username_available', {name:username});
  if (e1) throw new Error(cloudErr(e1));
  if (!free) throw new Error('That username is taken');
  const {data, error} = await Cloud.sb.auth.signUp({email:email.trim(), password, options:{data:{username}}});
  if (error) throw new Error(cloudErr(error));
  if (!data.session) return 'Account created. Check your email to confirm it, then sign in. (Tip: turn off "Confirm email" in Supabase so sign-up is instant: see supabase/README.md.)';
  return 'Welcome, ' + username + '!';
}
async function cloudSignIn(email, password) {
  const {error} = await Cloud.sb.auth.signInWithPassword({email:email.trim(), password});
  if (error) throw new Error(cloudErr(error));
}
async function cloudSignOut() { await Cloud.sb.auth.signOut(); }
// v2.1 forgot password. Supabase emails a reset message: its 6-digit code works anywhere (also the downloaded file),
// its link works on the website (it opens the game signed in, and the game asks for the new password). The code
// needs {{ .Token }} in the "Reset password" email template (Supabase dashboard -> Authentication -> Emails).
// v2.15.1: from the downloaded file the link used to go to Supabase's Site URL (it was still the default
// http://localhost:3000, which doesn't open): it now always goes to the website. Supabase only follows a redirect that is
// in Authentication -> URL Configuration -> Redirect URLs (else it uses the Site URL): keep the website there.
const SITE_URL = 'https://dink-pickelball.onrender.com/';
async function cloudResetSend(email) {
  email = String(email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter the email you signed up with');
  const opts = {redirectTo:/^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname : SITE_URL};
  const {error} = await Cloud.sb.auth.resetPasswordForEmail(email, opts);
  if (error) throw new Error(cloudErr(error));
}
async function cloudResetCode(email, code, password) {
  const weak = passProblems(String(password || ''));
  if (weak) throw new Error(weak);
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6,10}$/.test(code)) throw new Error('The code is the 6-digit number in the email');
  const {error} = await Cloud.sb.auth.verifyOtp({email:email.trim(), token:code, type:'recovery'});
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? 'That code is wrong or has expired: send a new email' : cloudErr(error));
  await cloudSetPassword(password);
}
async function cloudSetPassword(password) {
  const weak = passProblems(String(password || ''));
  if (weak) throw new Error(weak);
  const {error} = await Cloud.sb.auth.updateUser({password});
  if (error) throw new Error(cloudErr(error));
}
function cloudErr(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Wrong email or password';
  if (/Email not confirmed/i.test(m)) return 'Confirm your email first (or turn off "Confirm email" in Supabase)';
  // a password Supabase rejected (its own wording lists the whole alphabet)
  const len = m.match(/at least (\d+) characters/i);
  if (len) return 'Password needs at least ' + len[1] + ' characters';
  if (/should contain at least one character of each/i.test(m)) return 'Password needs a lowercase letter, an uppercase letter, a number and a symbol';
  if (/known to be weak|pwned|leaked|compromised/i.test(m)) return 'That password has shown up in a data leak somewhere: please pick a different one';
  if (/relation .* does not exist|function .* does not exist|Could not find the (table|function)/i.test(m)) return 'The database isn\'t set up yet: paste supabase/schema.sql into the Supabase SQL editor';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Can\'t reach the server (are you online?)';
  return m;
}

// ---------------- profile: look + settings follow you ----------------
async function cloudOnUser(user) {
  const was = Cloud.user && Cloud.user.id;
  Cloud.user = user; Cloud.statsCache = null; Cloud.boardCache = null;
  if (!user) { Cloud.profile = null; if (typeof friendsPresenceStart === 'function') friendsPresenceStart(); cloudRefreshUI(); return; }
  if (was === user.id && Cloud.profile) { cloudRefreshUI(); return; }   // token refresh etc.
  const {data, error} = await Cloud.sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) { Cloud.msg = cloudErr(error); cloudRefreshUI(); return; }
  Cloud.profile = data;
  if (typeof friendsPresenceStart === 'function') friendsPresenceStart();   // v2.8 friends: who's online (switches from the guest key)
  if (data && data.look && Object.keys(data.look).length) cloudApplyProfile(data);   // the cloud copy wins on sign-in
  else if (data) cloudSaveNow();                                                       // first sign-in: upload this computer's look
  cloudRefreshUI();
}
function cloudApplyProfile(p) {
  Cloud.applying = true;
  try {
    for (const k of Object.keys(LOOK_DEF)) if (p.look[k] !== undefined) S[k] = p.look[k];
    if (p.look.p2) S.p2 = Object.assign({}, P2_DEF, p.look.p2);
    for (const [k, v] of Object.entries(p.settings || {})) {
      if (!(k in DEF) || CLOUD_LOCAL_ONLY.has(k) || (k === 'style' && !(p.settings || {}).styleV18)) continue;   // (a style saved before v1.8 doesn't undo the new default)
      // v2.0 progress: keep whichever record is further along (playing signed out, then signing in, loses nothing)
      if (k === 'prof') { if (v && profAhead(v, S.prof)) S.prof = Object.assign({}, DEF.prof, v); continue; }   // (v2.25 equal XP: more coins ever received wins)
      if (k === 'career') { if (v && (v.done || []).length > S.career.done.length) S.career = Object.assign({}, DEF.career, v); continue; }
      if (k === 'guestName') continue;
      S[k] = v;
    }
    save();
    if (typeof coinsBoot === 'function') coinsBoot();   // (v2.25 a record from before the shop gets its starter coins)
    if (typeof renderProfileCard === 'function') renderProfileCard();
    if (typeof refreshPreview === 'function') refreshPreview();
    if (typeof audioVolumes === 'function') audioVolumes();
  } finally { Cloud.applying = false; }
}
function cloudPayload() {
  const look = {}; for (const k of Object.keys(LOOK_DEF)) look[k] = S[k];
  look.p2 = S.p2;
  const settings = {}; for (const k of Object.keys(DEF)) if (!(k in LOOK_DEF) && !CLOUD_LOCAL_ONLY.has(k)) settings[k] = S[k];
  return {look, settings};
}
function cloudQueueSave() {   // called by save(): uploads a moment after you stop changing things
  if (!Cloud.sb || !Cloud.user || Cloud.applying) return;
  clearTimeout(Cloud.saveT); Cloud.saveT = setTimeout(cloudSaveNow, 1500);
}
async function cloudSaveNow() {
  if (!Cloud.sb || !Cloud.user) return;
  const {error} = await Cloud.sb.from('profiles').update(cloudPayload()).eq('id', Cloud.user.id);
  if (error) console.warn('cloud: save failed', cloudErr(error));
}
async function cloudRename(name) {
  name = String(name || '').trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw new Error('Username: 3-20 letters, numbers or _');
  const {error} = await Cloud.sb.from('profiles').update({username:name}).eq('id', Cloud.user.id);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? 'That username is taken' : cloudErr(error));
  Cloud.profile.username = name;
}
function cloudName() { return Cloud.profile ? Cloud.profile.username : null; }
const cloudMapName = id => ((OPTS.map.find(o => o[0] === id) || [id, id])[1] || '');

// ---------------- matches ----------------
// Called once when a match ends (not the tutorial). Local 2-player matches are saved from Player 1's side.
async function cloudRecordMatch(winner) {
  if (!Cloud.sb || !Cloud.user || Game.mode === 'tutorial') return;
  const me = Game.mode === 'local' ? 0 : Game.localSide;   // (a side: doubles records your team's result)
  const mode = Game.mode === 'single' ? 'ai' : Game.mode === 'local' ? (Sim.ctrl.includes('ai') ? 'ai' : 'local') : 'online';
  const st = Game.stats || {};
  const row = {
    mode, won:winner === me, my_score:Match.score[me] | 0, opp_score:Match.score[1 - me] | 0,
    opponent:String(mode === 'ai' ? (Game.names[1 - me] || 'AI') + ' (' + ((OPTS.diff.find(d => d[0] === Sim.cfg.diff) || [0, 'Amateur'])[1]) + ')' : Game.names[1 - me] || '').slice(0, 40),
    difficulty:mode === 'ai' ? Sim.cfg.diff || null : null, map:(Sim.cfg.map || MapFX.id || '').slice(0, 20) || null,
    style:'realistic', rallies:Math.min(999, st.rallies | 0), longest_rally:Math.min(999, st.longest | 0),
    duration_s:Math.max(0, Math.min(86400, Math.round((performance.now() - (Game.startedAt || performance.now())) / 1000)))
  };
  row.format = isDoubles() ? 'doubles' : 'singles';
  let {error} = await Cloud.sb.from('matches').insert(row);
  // (a database that hasn't had the v2.0 schema yet: no 'format' column / no 'legend' level - save it the old way)
  if (error && /format|difficulty|check|column/i.test(error.message || '')) {
    delete row.format; if (row.difficulty === 'legend') row.difficulty = 'hard';
    ({error} = await Cloud.sb.from('matches').insert(row));
  }
  if (error) console.warn('cloud: match not saved', cloudErr(error)); else { Cloud.statsCache = null; Cloud.boardCache = null; }
}
async function cloudStats() {
  if (Cloud.statsCache) return Cloud.statsCache;
  const {data, error} = await Cloud.sb.from('matches').select('*').order('played_at', {ascending:false}).limit(500);
  if (error) throw new Error(cloudErr(error));
  return (Cloud.statsCache = data);
}
async function cloudLeaderboard() {
  if (Cloud.boardCache) return Cloud.boardCache;
  const {data, error} = await Cloud.sb.rpc('get_leaderboard', {max_rows:25});
  if (error) throw new Error(cloudErr(error));
  return (Cloud.boardCache = data);
}

// ---------------- online matchmaking over Supabase Realtime ----------------
// The code is the channel name. The host tracks presence on it; the guest checks a host is there, sends a WebRTC
// offer by broadcast, and the host answers. Then the game runs peer-to-peer and the channel is left.
function cloudChannel(code) { return Cloud.sb.channel('pb3d-' + code, {config:{broadcast:{self:false, ack:false}, presence:{key:Math.random().toString(36).slice(2)}}}); }
function cloudSubscribe(ch, ms) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Matchmaking timed out')), ms || 8000);
    ch.subscribe(s => { if (s === 'SUBSCRIBED') { clearTimeout(t); res(); } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(t); rej(new Error('Can\'t reach matchmaking')); } });
  });
}
function cloudHostsOn(ch) { return Object.values(ch.presenceState()).flat().filter(p => p.role === 'host').length; }
function cloudWaitPresence(ch, ms) {   // resolves after the first presence sync (or ms)
  return new Promise(res => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; ch.on('presence', {event:'sync'}, fin); setTimeout(fin, ms); });
}
async function cloudHostCode(onOffer, onRelay) {
  for (let tries = 0; tries < 4; tries++) {
    const code = netNewCode(), ch = cloudChannel(code);
    const synced = cloudWaitPresence(ch, 1200);
    ch.on('broadcast', {event:'offer'}, m => onOffer(m.payload, payload => ch.send({type:'broadcast', event:'answer', payload})));
    ch.on('broadcast', {event:'relay'}, m => onRelay && onRelay(m.payload));   // v1.8.7: the guest moved to the Supabase route
    await cloudSubscribe(ch);
    await synced;
    if (cloudHostsOn(ch)) { Cloud.sb.removeChannel(ch); continue; }   // someone is already hosting this code
    await ch.track({role:'host', v:GAME_VERSION});
    return {code, close:() => Cloud.sb.removeChannel(ch)};
  }
  throw new Error('Could not get a free code, try again');
}
async function cloudJoinCode(code, onAnswer) {   // -> {send(payload), close()} or null when nobody hosts that code
  const ch = cloudChannel(code);
  const synced = cloudWaitPresence(ch, 3500);
  ch.on('broadcast', {event:'answer'}, m => onAnswer(m.payload));
  await cloudSubscribe(ch);
  await synced;
  if (!cloudHostsOn(ch)) { await new Promise(r => setTimeout(r, 1200)); }   // presence can arrive a beat late
  if (!cloudHostsOn(ch)) { Cloud.sb.removeChannel(ch); return null; }
  return {send:payload => ch.send({type:'broadcast', event:'offer', payload}), relay:payload => ch.send({type:'broadcast', event:'relay', payload}),
    close:() => Cloud.sb.removeChannel(ch)};
}

// ---------------- quick match: random 1v1 matchmaking lobby (v1.7) ----------------
// Everyone searching joins the Realtime channel 'pb3d-lobby' and tracks {id, t (search start), v (game version)}.
// Every client sorts the free searchers the same way (by t, then id) and pairs them 1-2, 3-4, ...; in each pair
// the earlier searcher hosts and the later one sends the WebRTC offer. Both mark themselves busy while they connect;
// an attempt that hasn't connected within MM_ATTEMPT goes back to searching (and skips that partner for a while).
const MM_WAIT = 30, MM_ATTEMPT = 18;   // (v1.8.7: 7 s direct + the Supabase route)
const MM = {ch:null, me:null, t0:0, state:'idle', partner:null, skip:new Map(), attemptT:null, cb:null, count:0, addIce:null, earlyIce:[]};
function mmList() {
  if (!MM.ch) return [];
  const now = Date.now();
  return Object.values(MM.ch.presenceState()).flat()
    .filter(p => p.v === GAME_VERSION && (p.m || 'casual') === MM.mode && !p.busy && !(MM.skip.get(p.id) > now))   // v2.0: ranked pairs with ranked only
    // (v2.2 ranked: sorted by rating, so the pairs 1-2, 3-4 ... are the closest ratings)
    .sort((a, b) => (MM.mode === 'ranked' ? (a.r || 500) - (b.r || 500) : 0) || a.t - b.t || (a.id < b.id ? -1 : 1));   // (v2.5: ranked pairs players of similar ELO)
}
async function mmTrack(busy) { if (MM.ch) try { await MM.ch.track({id:MM.me, t:MM.t0, v:GAME_VERSION, m:MM.mode, r:rankedStrength(MM.mode === 'ranked2' ? rkObj('2v2') : S.prof), busy:!!busy, name:cloudName()}); } catch (e) {} }
async function mmStart(cb, mode) {   // cb: {status(text, searchers), found()} · mode: 'casual' | 'ranked' | 'ranked2' (v2.8)
  mmStop();
  MM.mode = mode === 'ranked' || mode === 'ranked2' ? mode : 'casual';
  if (!Cloud.sb) throw new Error('offline');
  MM.me = crypto.randomUUID ? crypto.randomUUID() : 'p' + Math.random().toString(36).slice(2);
  MM.t0 = Date.now(); MM.state = 'searching'; MM.cb = cb; MM.skip.clear();
  const ch = MM.ch = Cloud.sb.channel('pb3d-lobby', {config:{broadcast:{self:false}, presence:{key:MM.me}}});
  ch.on('presence', {event:'sync'}, mmPair);
  ch.on('broadcast', {event:'offer'}, m => { const p = m.payload || {}; if (p.to === MM.me) mmOnOffer(p); });
  ch.on('broadcast', {event:'answer'}, m => { const p = m.payload || {}; if (p.to === MM.me && MM.onAnswer) MM.onAnswer(p); });
  ch.on('broadcast', {event:'busy'}, m => { const p = m.payload || {}; if (p.to === MM.me && MM.state === 'offering') mmRetry(p.from); });
  ch.on('broadcast', {event:'relay'}, m => { const p = m.payload || {}; if (p.to === MM.me && p.from === MM.partner) mmRelay(); });
  // v2.1: the offerer asks us onto the match server. The lobby can tell the two players about their pairing seconds
  // apart, so this message (not our own view of the lobby) is what makes both arrive in the room together.
  ch.on('broadcast', {event:'srv'}, m => {
    const p = m.payload || {}; if (p.to !== MM.me || p.v !== GAME_VERSION || (p.m || 'casual') !== MM.mode) return;
    if (MM.state === 'searching' && !Net.pc) { MM.partner = p.from; mmHost({id:p.from, name:p.name}); }
    else if (MM.state === 'hosting' && MM.partner === p.from && !Net.open && !Net.srv) netServerTry(mmKey(p.from), (NET_SERVER_WAIT + 1) * 1000);
  });
  ch.on('broadcast', {event:'r2go'}, m => {   // v2.8 ranked 2v2: the queue's captain put us in a group
    const p = m.payload || {}; if (MM.mode !== 'ranked2' || MM.state !== 'searching' || p.v !== GAME_VERSION || !(p.ids || []).includes(MM.me)) return;
    r2Go(p.code, false, p.ids.length);
  });
  ch.on('broadcast', {event:'ice'}, m => {   // trickled network candidates from the partner
    const p = m.payload || {}; if (p.to !== MM.me || !p.c) return;
    if (MM.addIce && p.from === MM.partner) MM.addIce(p.c); else MM.earlyIce.push(p);
  });
  await cloudSubscribe(ch);
  if (MM.ch !== ch) return;   // cancelled meanwhile
  await mmTrack(false);
  if (MM.mode === 'ranked2') { clearInterval(MM.r2T); MM.r2T = setInterval(r2Pair, 1000); }   // (waiting time matters, not only presence changes)
}
// ---- v2.8 ranked 2v2 queue. Searchers in mode 'ranked2' are sorted by (t, id); only the first (the captain) decides:
// 4 searchers -> a full match; after R2_FILL s, 2 or 3 -> a match with computer players in the empty seats. The
// captain broadcasts 'r2go' {ids, code}; everyone in it leaves the queue and meets in a match-server lobby (code)
// that the captain hosts, seats by ELO and starts (src/lobby.js lobbyAuto*). Nobody else after MM_WAIT: 2v2 vs CPU.
const R2_FILL = 15;
function r2Pair() {
  if (!MM.ch || MM.mode !== 'ranked2' || MM.state !== 'searching') return;
  const list = mmList();
  if (!list.length || list[0].id !== MM.me) return;
  const waited = (Date.now() - MM.t0) / 1000;
  const grp = list.length >= 4 ? list.slice(0, 4) : list.length >= 2 && waited >= R2_FILL ? list.slice() : null;
  if (!grp) return;
  const code = 'Q' + Math.random().toString(36).slice(2, 10).toUpperCase();
  MM.ch.send({type:'broadcast', event:'r2go', payload:{ids:grp.map(p => p.id), code, from:MM.me, v:GAME_VERSION}});
  r2Go(code, true, grp.length);
}
function r2Go(code, host, n) {
  MM.state = 'grouping'; mmTrack(true);
  MM.cb && MM.cb.found && MM.cb.found();
  setTimeout(() => { mmStop(); lobbyAutoOpen(code, host, n); }, host ? 300 : 1200);   // (the captain's lobby must exist before the others knock)
}
function mmStop() {
  clearTimeout(MM.attemptT); clearTimeout(MM.p2pT); clearInterval(MM.r2T);
  const ch = MM.ch; MM.ch = null; MM.state = 'idle'; MM.onAnswer = null; MM.addIce = null; MM.earlyIce = [];
  if (ch) { try { ch.untrack(); } catch (e) {} Cloud.sb.removeChannel(ch); }
}
function mmPair() {
  if (!MM.ch) return;
  const list = mmList(), i = list.findIndex(p => p.id === MM.me);
  MM.count = list.length;
  MM.cb && MM.cb.status && MM.cb.status(null, Math.max(1, list.length));
  if (MM.mode === 'ranked2') return r2Pair();
  if (MM.state !== 'searching' || i < 0) return;
  const partner = list[i % 2 === 0 ? i + 1 : i - 1];
  if (!partner) return;
  MM.partner = partner.id;
  if (i % 2 === 0) mmHost(partner); else mmOffer(partner);
}
function mmAttemptTimer() {
  clearTimeout(MM.attemptT);
  MM.attemptT = setTimeout(() => { if (!Net.open && (MM.state === 'hosting' || MM.state === 'offering')) mmRetry(MM.partner); }, MM_ATTEMPT * 1000);
}
function mmRetry(partnerId) {   // this pairing didn't work out: back to the lobby
  if (partnerId) MM.skip.set(partnerId, Date.now() + 20000);
  clearTimeout(MM.p2pT);
  if (!Net.open) { netRelayStop(); netServerStop(); }
  if (Net.pc && !Net.open) { const pc = Net.pc; Net.pc = null; Net.ch = {}; try { pc.close(); } catch (e) {} }
  Net.relay = null; Net.role = null; MM.onAnswer = null; MM.addIce = null; MM.earlyIce = []; MM.state = 'searching';
  mmTrack(false).then(mmPair);
}
// v1.8.7: the direct link didn't come up in time (or failed): both move to a private Supabase channel for this pair
function mmRelay() {
  clearTimeout(MM.p2pT);
  if (Net.open || Net.link || !(MM.state === 'hosting' || MM.state === 'offering') || !MM.partner) return;
  if (MM.ch) MM.ch.send({type:'broadcast', event:'relay', payload:{to:MM.partner, from:MM.me}});
  const key = [MM.me, MM.partner].sort().join('_');
  if (netRelayStart(key, MM.me)) { mmAttemptTimer(); MM.cb && MM.cb.status && MM.cb.status('Connecting through the game server…'); }
}
function mmP2PTimer() { clearTimeout(MM.p2pT); MM.p2pT = setTimeout(mmRelay, (Net.forceRelay ? 0.3 : NET_P2P_WAIT) * 1000); }
function mmConnected() {   // the peer link is open: leave the lobby (netWire calls netRelayClose -> this)
  if (!Net.open) {   // (netClose after a failed attempt also lands here: that's a retry, not a match)
    if (MM.state === 'hosting' || MM.state === 'offering') setTimeout(() => mmRetry(MM.partner), 0);
    return;
  }
  clearTimeout(MM.attemptT); clearTimeout(MM.p2pT); MM.state = 'connected';
  MM.cb && MM.cb.found && MM.cb.found();
  const ch = MM.ch; MM.ch = null; if (ch) { try { ch.untrack(); } catch (e) {} Cloud.sb.removeChannel(ch); }
}
const mmKey = partnerId => 's' + [MM.me, partnerId].sort().join('_');   // v2.1: the pair's room on the match server
function mmHost(partner) {   // wait for the partner's offer
  MM.state = 'hosting'; Net.role = 'host'; Net.relay = {close:mmConnected};
  mmTrack(true); mmAttemptTimer();
  MM.cb && MM.cb.status && MM.cb.status('Found ' + (partner.name || 'a player') + ' · connecting…');
  netServerTry(mmKey(partner.id), NET_SERVER_WAIT * 1000);   // v2.1: the match server first (offers are still answered)
}
// v1.7.3: trickle ICE. The offer / answer go out at once and each network candidate follows over the lobby as
// it's found. (Waiting for ICE gathering to finish took up to ~4 s per side on real networks, so the 8 s attempt timer
// gave up just before the link would have opened: "found <name>", then back to searching.)
function mmPeer(remoteId) {
  const pc = Net.pc = new RTCPeerConnection({iceServers:NET_STUN}), pending = [];
  pc.onicecandidate = e => { if (e.candidate && MM.ch) MM.ch.send({type:'broadcast', event:'ice', payload:{to:remoteId, from:MM.me, c:e.candidate.toJSON()}}); };
  pc.onconnectionstatechange = () => {
    if (Net.pc !== pc) return;
    if (pc.connectionState === 'connecting') mmAttemptTimer();   // progress: a full window to finish
    if (pc.connectionState === 'failed' && (MM.state === 'hosting' || MM.state === 'offering')) mmRelay();   // v1.8.7: was a retry
  };
  const add = c => pc.addIceCandidate(c).catch(e => console.warn('ice', e.message));
  MM.addIce = c => { if (Net.pc !== pc) return; if (pc.remoteDescription) add(c); else pending.push(c); };
  MM.flushIce = () => { for (const c of pending.splice(0)) add(c); };
  for (const p of MM.earlyIce.splice(0)) if (p.from === remoteId) MM.addIce(p.c);   // candidates that beat the offer here
  return pc;
}
function mmOnOffer(p) {
  // the offerer's view of the lobby can be a beat ahead of ours: if we're still searching, its offer is our pairing
  if (MM.state === 'searching' && !Net.pc && p.v === GAME_VERSION && (p.m || 'casual') === MM.mode) { MM.partner = p.from; mmHost({id:p.from, name:p.name}); }
  if (MM.state !== 'hosting' || p.from !== MM.partner || Net.pc) {   // not expecting this one: tell them to look again
    if (MM.ch) MM.ch.send({type:'broadcast', event:'busy', payload:{to:p.from, from:MM.me}});
    return;
  }
  // (an answer cut short because the pair already moved to the Supabase route is not a failure)
  mmAnswer(p).catch(e => { if (Net.link || Net.open) return; console.warn('quick match answer', e); mmRetry(p.from); });
}
async function mmAnswer(p) {   // host: answer straight away, candidates trickle
  if (p.name) Net.peerName = p.name;
  mmAttemptTimer(); mmP2PTimer();
  const pc = mmPeer(p.from);
  pc.ondatachannel = e => netWire(e.channel);
  await pc.setRemoteDescription(p.sdp); MM.flushIce();
  await pc.setLocalDescription(await pc.createAnswer());
  if (MM.ch && Net.pc === pc) MM.ch.send({type:'broadcast', event:'answer', payload:{to:p.from, from:MM.me, sdp:pc.localDescription, v:GAME_VERSION, name:cloudName()}});
}
async function mmOffer(partner) {   // later searcher: create the connection + offer
  MM.state = 'offering'; Net.role = 'guest'; Net.relay = {close:mmConnected};
  mmTrack(true); mmAttemptTimer();
  MM.cb && MM.cb.status && MM.cb.status('Found ' + (partner.name || 'a player') + ' · connecting…');
  // v2.1: meet on the match server first (and tell the partner to come there now); only if that doesn't open does the
  // direct link (then Supabase) start
  if (MM.ch) MM.ch.send({type:'broadcast', event:'srv', payload:{to:partner.id, from:MM.me, v:GAME_VERSION, m:MM.mode, name:cloudName()}});
  if (await netServerTry(mmKey(partner.id), (NET_SERVER_WAIT + 1.5) * 1000)) return;
  if (MM.state !== 'offering' || Net.open || MM.partner !== partner.id) return;
  mmP2PTimer();
  const pc = mmPeer(partner.id);
  netWire(pc.createDataChannel('ctrl', {ordered:true}));
  netWire(pc.createDataChannel('state', {ordered:false, maxRetransmits:0}));
  let answered = false;
  MM.onAnswer = async a => {
    if (answered || !a.sdp || Net.pc !== pc) return; answered = true; if (a.name) Net.peerName = a.name;
    await pc.setRemoteDescription(a.sdp); MM.flushIce();
  };
  await pc.setLocalDescription(await pc.createOffer());
  if (MM.state === 'offering' && Net.pc === pc && MM.ch)
    MM.ch.send({type:'broadcast', event:'offer', payload:{to:partner.id, from:MM.me, sdp:pc.localDescription, v:GAME_VERSION, m:MM.mode, name:cloudName()}});
}

// ---------------- account screen ----------------
function cloudRefreshUI() {
  const sub = $('accSub');
  if (sub) sub.textContent = !Cloud.sb ? 'Offline' : Cloud.user ? 'Signed in as ' + (cloudName() || '…') : 'Sign in to save stats + your look';
  if (UI.screen === 'sAccount') renderAccount();
  if (UI.screen === 'sMulti') renderMultiBoard();
  if (typeof renderProfileCard === 'function') renderProfileCard();
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
function renderAccount() {
  const tabs = $('accTabs'), panel = $('accPanel');
  tabs.innerHTML = ''; const d = document.createElement('div'); d.className = 'chips'; tabs.appendChild(d);
  if (!Cloud.tab || Cloud.tab === 'account' && !Cloud.tabSet) Cloud.tab = 'profile';
  if (Cloud.tab === 'board') Cloud.tab = 'profile';   // (v2.1: the leaderboard lives on the Multiplayer screen)
  chips(d, [['profile', 'Career stats'], ['stats', 'Match history'], ['account', 'Account']], () => Cloud.tab, v => { Cloud.tab = v; Cloud.tabSet = true; Cloud.msg = ''; renderAccount(); });
  if (Cloud.tab === 'profile') return renderProfileTab(panel);   // v2.0: level, rating, record, trophies (no account needed)
  if (!Cloud.sb) { panel.innerHTML = '<p>Cloud features are unavailable (the Supabase library could not start). Offline play works as usual.</p>'; return; }
  if (Cloud.tab === 'account') return renderAccountTab(panel);
  if (!Cloud.user) { panel.innerHTML = '<p class="dim">Sign in on the Account tab to see your match history.</p>'; return; }
  panel.innerHTML = '<p class="dim">Loading…</p>';
  cloudStats().then(renderStats)
    .catch(e => { panel.innerHTML = '<p class="bad">' + esc(e.message) + '</p>'; });
}
// v2.23.5 Career stats (owner: one top-bar tab with games played / won / lost, perfect hits...; it replaced the Ranked +
// Stats tabs). Every number is local (S.prof, synced with the account like the rest of prof). The shot / rally numbers
// count from v2.23.5 on (profileStatsAdd); played / won and the other counters are older.
function renderProfileTab(panel) {
  const P = S.prof, L = levelOf(P.xp), n = v => (+v || 0), fmt = v => n(v).toLocaleString('en-US');
  const lost = Math.max(0, n(P.played) - n(P.won)), pct = P.played ? Math.round(P.won / P.played * 100) : 0;
  const pctOf = (a, b) => b ? ' <small>' + Math.round(a / b * 100) + '%</small>' : '';
  const hrs = n(P.timePlayed) / 3600, time = hrs >= 1 ? hrs.toFixed(1) + ' h' : Math.round(n(P.timePlayed) / 60) + ' min';
  const tile = (label, val, hi) => `<div class="csTile${hi ? ' hi' : ''}"><b>${val}</b><span>${label}</span></div>`;
  const rk = mode => { try {
    const rec = myRanked(mode), r = RANKS[rec.rank], king = typeof isMeKingFor === 'function' && isMeKingFor(rec, mode);
    const sub = rec.place ? 'Placement · ' + (PLACEMENT_GAMES - rec.rankedGames) + ' games left' : 'Best ' + (rec.bestElo || rec.elo) + ' ELO · ' + n(rec.rankedGames) + ' games';
    return `<div class="csRank">${rankIcon(king ? 'king' : r.id, 54)}<div><small>${mode === '2v2' ? 'Ranked 2v2' : 'Ranked 1v1'}</small>
      <b style="color:${king ? PICKLE_KING.col : r.col}">${king ? 'Pickle King' : r.name}</b><span>${rec.elo} ELO · ${sub}</span></div></div>`;
  } catch (e) { return ''; } };
  const tro = TOURS.map(T => `<div class="trophy${S.career.trophies.includes(T.id) ? ' on' : ''}"><span>${S.career.trophies.includes(T.id) ? '🏆' : '🔒'}</span><b>${esc(T.name)}</b><small>${esc(T.reward.label)}</small></div>`).join('');
  panel.innerHTML = `<div class="profHead"><div class="profAv" style="background:${esc(S.avatarBg)}">${esc(S.avatar)}</div><div style="flex:1;min-width:0"><div class="big">${esc(profName().toUpperCase())}</div>
      <div class="dim">Level ${L.level} · ${L.into} / ${L.need} XP to level ${L.level + 1}</div><div class="csXp"><i style="width:${Math.round(L.into / L.need * 100)}%"></i></div></div></div>
    <h3>Record</h3><div class="csGrid big">${tile('Matches played', fmt(P.played))}${tile('Won', fmt(P.won), 1)}${tile('Lost', fmt(lost))}${tile('Win rate', pct + '%')}
      ${tile('Win streak', fmt(P.streak))}${tile('Best streak', fmt(P.bestStreak))}</div>
    <h3>On court</h3><div class="csGrid">${tile('Hits', fmt(P.hits))}${tile('Perfect timing', fmt(P.perfectHits) + pctOf(n(P.perfectHits), n(P.hits)), 1)}
      ${tile('Sweet-spot hits', fmt(P.perf))}${tile('Winners', fmt(P.winners))}${tile('Errors', fmt(P.errors))}
      ${tile('Rallies won', fmt(P.ralliesWon) + pctOf(n(P.ralliesWon), n(P.ralliesWon) + n(P.ralliesLost)))}${tile('Rallies lost', fmt(P.ralliesLost))}
      ${tile('Longest rally', fmt(P.longestRally) + ' <small>shots</small>')}${tile('Best shot power', Math.round(n(P.bestPower) * 100) + '%')}
      ${tile('Dives', fmt(P.dives))}${tile('Signature moves', fmt(P.sigs))}${tile('Time played', time)}</div>
    <h3>Ranked</h3><div class="csRanks">${rk('1v1')}${rk('2v2')}<div class="csRankBtn">${tile('Ranked matches', fmt(P.ranked))}<button class="btn small" id="csRanked">Ranked ladder</button></div></div>
    <h3>Modes</h3><div class="csGrid">${tile('Doubles wins', fmt(P.dblWins))}${tile('Legend wins', fmt(P.legendWins))}${tile('MVP awards', fmt(P.mvps))}
      ${tile('King of the Court best', fmt(P.kocBest))}${tile('Survival best round', fmt(P.survBest))}${tile('Target practice best', fmt(P.targetBest))}</div>
    <h3>Career · ${S.career.done.length} matches won · ${S.career.trophies.length} / ${TOURS.length} tours</h3><div class="trophies">${tro}</div>
    <p class="dim">Hits, rallies and streaks count from v2.23.5 on. Local two-player matches and the tutorial don't count. ${Cloud.user ? 'Saved to your account.' : 'Sign in on the Account tab to keep your stats on every computer.'}</p>`;
  const b = $('csRanked'); if (b) b.onclick = () => showScreen('sRanked');
}
function renderAccountTab(panel) {
  const msg = Cloud.msg ? '<p class="accmsg">' + esc(Cloud.msg) + '</p>' : '';
  if (Cloud.reset) return renderResetForm(panel, msg);   // v2.1 forgot password
  if (Cloud.user) {
    panel.innerHTML = `<p>Signed in as <b>${esc(cloudName() || '…')}</b> <span class="dim">(${esc(Cloud.user.email || '')})</span></p>
      <p class="dim">Your character, paddle and settings are saved to your account and load on any computer you sign in on.
      Finished matches go to your Match history and the Leaderboard.</p>
      <div class="accform"><label>Change username<input id="accName" maxlength="20" value="${esc(cloudName() || '')}" autocomplete="off"></label>
      <div class="row"><button class="btn small" id="accRename">Save name</button><button class="btn small ghost" id="accOut">Sign out</button></div></div>${msg}`;
    $('accRename').onclick = () => { const n = $('accName').value; cloudAct(() => cloudRename(n).then(() => 'Username saved')); };
    $('accOut').onclick = () => cloudAct(() => cloudSignOut().then(() => 'Signed out'));
    return;
  }
  const up = Cloud.signup;
  panel.innerHTML = `<p class="dim">An account (free) is needed for online play. It also saves your look, settings, level and match
      history to every computer you sign in on, and puts you on the leaderboard. Everything offline works without one.</p>
    <div class="accform">
      ${up ? '<label>Username<input id="accUser" maxlength="20" autocomplete="off" placeholder="3-20 letters, numbers or _"></label>' : ''}
      <label>Email<input id="accEmail" type="email" autocomplete="email"></label>
      <label>Password<input id="accPass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" placeholder="${up ? PASS_HINT : ''}"></label>
      <div class="row"><button class="btn primary small" id="accGo">${up ? 'Create account' : 'Sign in'}</button>
      <button class="btn small ghost" id="accSwap">${up ? 'I have an account' : 'Create an account'}</button>
      ${up ? '' : '<button class="btn small ghost" id="accForgot">Forgot password?</button>'}</div></div>${msg}`;
  if (Cloud.draft) { if (up && Cloud.draft.u) $('accUser').value = Cloud.draft.u; if (Cloud.draft.em) $('accEmail').value = Cloud.draft.em; }
  $('accSwap').onclick = () => { Cloud.signup = !up; Cloud.msg = ''; renderAccount(); };
  if ($('accForgot')) $('accForgot').onclick = () => { Cloud.reset = {step:'email', email:$('accEmail').value.trim()}; Cloud.msg = ''; renderAccount(); };
  const go = () => {   // read the fields BEFORE cloudAct re-renders the form (that cleared them)
    const u = up ? $('accUser').value : '', em = $('accEmail').value, pw = $('accPass').value;
    Cloud.draft = {u, em};
    cloudAct(() => up ? cloudSignUp(u, em, pw) : cloudSignIn(em, pw).then(() => ''));
  };
  $('accGo').onclick = go;
  for (const el of panel.querySelectorAll('input')) el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go(); });
}
function renderResetForm(panel, msg) {
  const R = Cloud.reset, keys = () => { for (const el of panel.querySelectorAll('input')) el.addEventListener('keydown', e => e.stopPropagation()); };
  if (R.step === 'new') {   // signed in from the email's link
    panel.innerHTML = `<h3 style="margin-top:0">Set a new password</h3><div class="accform">
      <label>New password<input id="rsPass" type="password" autocomplete="new-password" placeholder="${PASS_HINT}"></label>
      <div class="row"><button class="btn primary small" id="rsGo">Save password</button><button class="btn small ghost" id="rsBack">Cancel</button></div></div>${msg}`;
    $('rsGo').onclick = () => { const pw = $('rsPass').value; cloudAct(() => cloudSetPassword(pw).then(() => { Cloud.reset = null; return 'Password changed. You are signed in.'; })); };
  } else if (R.step === 'code') {
    panel.innerHTML = `<h3 style="margin-top:0">Reset your password</h3>
      <p class="dim">We sent an email to <b>${esc(R.email)}</b>. Type the code from it here with your new password (on the game website you can also just click the link in it). No email after a minute? Check spam, or send it again.</p>
      <div class="accform"><label>Code from the email<input id="rsCode" inputmode="numeric" maxlength="10" autocomplete="one-time-code"></label>
      <label>New password<input id="rsPass" type="password" autocomplete="new-password" placeholder="${PASS_HINT}"></label>
      <div class="row"><button class="btn primary small" id="rsGo">Set new password</button><button class="btn small" id="rsAgain">Send again</button>
      <button class="btn small ghost" id="rsBack">Back to sign in</button></div></div>${msg}`;
    $('rsGo').onclick = () => { const c = $('rsCode').value, pw = $('rsPass').value; cloudAct(() => cloudResetCode(R.email, c, pw).then(() => { Cloud.reset = null; return 'Password changed. You are signed in.'; })); };
    $('rsAgain').onclick = () => cloudAct(() => cloudResetSend(R.email).then(() => 'Sent again.'));
  } else {
    panel.innerHTML = `<h3 style="margin-top:0">Forgot your password?</h3><p class="dim">Enter your account's email and we'll send you a code to set a new one.</p>
      <div class="accform"><label>Email<input id="rsEmail" type="email" autocomplete="email" value="${esc(R.email || '')}"></label>
      <div class="row"><button class="btn primary small" id="rsGo">Send reset email</button><button class="btn small ghost" id="rsBack">Back to sign in</button></div></div>${msg}`;
    $('rsGo').onclick = () => { const em = $('rsEmail').value.trim(); cloudAct(() => cloudResetSend(em).then(() => { Cloud.reset = {step:'code', email:em}; return ''; })); };
  }
  $('rsBack').onclick = () => { Cloud.reset = null; Cloud.msg = ''; renderAccount(); };
  keys();
}
async function cloudAct(fn) {
  if (Cloud.busy) return; Cloud.busy = true; Cloud.msg = 'Working…'; renderAccount();
  try { Cloud.msg = (await fn()) || ''; } catch (e) { Cloud.msg = e.message; }
  Cloud.busy = false; renderAccount();
}
function renderStats(rows) {
  const panel = $('accPanel');
  if (!rows.length) { panel.innerHTML = '<p class="dim">No matches yet. Finish a match while signed in and it shows up here.</p>'; return; }
  const won = r => r.won, pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
  const by = f => { const o = {}; for (const r of rows) { const k = f(r); if (!k) continue; (o[k] = o[k] || {p:0, w:0}).p++; if (r.won) o[k].w++; } return o; };
  const total = rows.length, wins = rows.filter(won).length, longest = Math.max(0, ...rows.map(r => r.longest_rally || 0));
  const ai = by(r => r.mode === 'ai' ? 'vs AI ' + r.difficulty : r.mode === 'online' ? 'Online' : 'Local 2 players');
  const maps = by(r => r.map), fav = Object.entries(maps).sort((a, b) => b[1].p - a[1].p)[0];
  let streak = 0; for (const r of rows) { if (r.won) streak++; else break; }
  const line = (k, v) => `<span>${esc(k)}</span><b>${v}</b>`;
  panel.innerHTML = `<div class="stats accstats">${line('Matches', total)}${line('Wins · losses', wins + ' · ' + (total - wins))}${line('Win rate', pct(wins, total))}
      ${line('Current win streak', streak)}${line('Longest rally', longest + ' shots')}${fav ? line('Favourite map', esc(cloudMapName(fav[0]))) : ''}
      ${Object.entries(ai).map(([k, v]) => line(k, v.w + ' – ' + (v.p - v.w) + ' (' + pct(v.w, v.p) + ')')).join('')}</div>
    <h3 style="margin:16px 0 6px">Recent matches</h3>
    <table class="acctable"><tr><th></th><th>Score</th><th>Opponent</th><th>Map</th><th>Longest rally</th><th>When</th></tr>
    ${rows.slice(0, 12).map(r => `<tr><td class="${r.won ? 'good' : 'bad'}">${r.won ? 'W' : 'L'}</td><td>${r.my_score}–${r.opp_score}</td><td>${esc(r.opponent)}</td>
      <td>${esc(cloudMapName(r.map))}</td><td>${r.longest_rally || 0}</td><td>${new Date(r.played_at).toLocaleDateString()}</td></tr>`).join('')}</table>`;
}
// v2.1: the leaderboard is shown on the Multiplayer screen
// v2.5 ranked board: everyone's synced ELO (profiles.settings.prof), highest first. Signed-in players may read
// profiles (RLS policy "Signed-in players can see usernames"), so no extra table or function is needed.
async function cloudRankedBoard(n, mode) {   // v2.8 mode '2v2' reads the separate 2v2 record (settings.prof.r2)
  if (!Cloud.sb || !Cloud.user) return [];
  let rows = null;
  const P = mode === '2v2' ? 'settings->prof->r2->' : 'settings->prof->';
  const q = await Cloud.sb.from('profiles').select('username, elo:' + P + 'elo, games:' + P + 'rankedGames, season:' + P + 'season')
    .gt(P + 'rankedGames', 0).order(P + 'elo', {ascending:false, nullsFirst:false}).limit(n || 50);
  if (!q.error) rows = q.data.map(r => ({name:r.username, elo:Math.round(+r.elo || 0), games:+r.games || 0, season:r.season || ''}));
  else {   // (fallback: read the profiles and sort here)
    const f = await Cloud.sb.from('profiles').select('username, settings').limit(1000);
    if (f.error) throw f.error;
    rows = f.data.map(r => { const p0 = (r.settings || {}).prof || {}, p = mode === '2v2' ? p0.r2 || {} : p0; return {name:r.username, elo:Math.round(+p.elo || 0), games:+p.rankedGames || 0, season:p.season || ''}; })
      .filter(r => r.games > 0).sort((a, b) => b.elo - a.elo).slice(0, n || 50);
  }
  return rows;
}
function renderMultiBoard() {
  const panel = $('mBoard'); if (!panel) return;
  if (!Cloud.sb) { panel.innerHTML = '<h2>Leaderboard</h2><p class="dim">Online features are unavailable right now.</p>'; return; }
  if (!Cloud.user) {
    panel.innerHTML = '<h2>Leaderboard</h2><p class="dim">Online play and the leaderboard need an account (free).</p><button class="btn primary small" id="mbSign">Sign in / create account</button>';
    $('mbSign').onclick = () => goSignIn(); return;
  }
  panel.innerHTML = '<h2>Leaderboard</h2><p class="dim">Loading…</p>';
  cloudLeaderboard().then(rows => renderBoard(rows, panel)).catch(e => { panel.innerHTML = '<h2>Leaderboard</h2><p class="bad">' + esc(e.message) + '</p>'; });
}
function goSignIn() { Cloud.tab = 'account'; Cloud.tabSet = true; Cloud.signup = false; Cloud.msg = ''; showScreen('sAccount'); }
function renderBoard(rows, panel) {
  const me = cloudName();
  if (!rows.length) { panel.innerHTML = '<h2>Leaderboard</h2><p class="dim">Nobody on the board yet: win a match vs the AI or online!</p>'; return; }
  panel.innerHTML = `<h2>Leaderboard</h2><p class="dim">Score: online win 3 · Legend win 2.5 · Pro 2 · Amateur 1 · Rookie ½ (local matches don't count).</p>
    <table class="acctable"><tr><th>#</th><th>Player</th><th>Score</th><th>W – L</th><th>Win %</th><th>Online wins</th><th>Longest rally</th></tr>
    ${rows.map((r, i) => `<tr class="${r.username === me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.username)}</td><td><b>${+r.score}</b></td><td>${r.wins} – ${r.losses}</td>
      <td>${r.win_rate}%</td><td>${r.online_wins}</td><td>${r.longest_rally}</td></tr>`).join('')}</table>`;
}

cloudInit();
