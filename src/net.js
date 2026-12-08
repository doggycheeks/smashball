// ======================= ONLINE MULTIPLAYER (WebRTC) =======================
// v1.5.8: the host gets a 6-character code; the friend types it and that's it. The free public PeerJS
// broker (0.peerjs.com, spoken to directly over a WebSocket - no library) only relays the two connection
// descriptions; the game itself then runs peer-to-peer and the broker connection is closed. Fallback: the
// original serverless way, swapping two text codes (host code -> guest, reply code -> host) through any
// chat app. A public STUN server is used to find each other's addresses. Some strict networks (school/office
// Wi-Fi, some mobile carriers) block direct connections; then it won't connect.
//
// Model: the HOST runs the authoritative simulation (physics, rules, both paddles' hit tests).
// The GUEST sends its inputs + its own position (so its movement has zero lag) and swing presses,
// stamped with the host time it was looking at; the host back-dates the swing to that moment, so
// timing feels the same as offline. The host streams snapshots at 60 Hz (unreliable channel) and
// game events on a reliable channel; the guest renders ~70 ms behind, interpolating snapshots.
//
// v1.8.7: when the direct link can't be made within NET_P2P_WAIT (strict home routers, phone hotspots, carrier
// NAT: the players saw "found <name>", a few seconds of "connecting", then nothing), both players move to a
// private Supabase Realtime channel and the match is carried through Supabase's servers instead (netRelayStart).
// That route sends ~15 updates a second each way (the free plan allows 100 Realtime messages a second for the
// whole project) and the guest renders a little further behind to smooth it.
//
// v2.1: the Render match server (server/relay.py) comes first. Both players of a pairing (or a friend code) connect to
// a room on it; when both are in, it carries the match (Net.via 'server', ~30 updates a second, no message quota).
// If it doesn't open within NET_SERVER_WAIT (a free Render instance asleep, the server down, a network that blocks
// it), the old routes run exactly as before: the direct link, then the Supabase route. Opening the Play /
// Multiplayer screens pings the server so a sleeping free instance is awake by the time you search.
const GAME_SERVER = (() => {   // localStorage pb3dServer overrides it (testing: ws://127.0.0.1:8787)
  try { const o = localStorage.getItem('pb3dServer'); if (o) return o.replace(/\/$/, ''); } catch (e) {}
  return window.PB_GAME_SERVER || 'wss://pickleball-3d-server.onrender.com';
})();
const NET_SERVER_WAIT = 2.5;      // s for both players to meet on the match server before falling back
const NET_STUN = [{urls:'stun:stun.l.google.com:19302'}, {urls:'stun:stun1.l.google.com:19302'}];
const NET_INTERP = 0.07;          // s the guest renders behind the host: direct link
const NET_P2P_WAIT = 7;           // s to wait for the direct link before switching to Supabase
const Net = {
  role:null, pc:null, ch:{}, open:false, rtt:0.1, peerLook:null, handlers:{},
  hostT:0, hostRecv:0, snaps:[], pingTimer:null, gen:0, via:null, link:null, lastMsg:0,
  // testing: localStorage pb3dForceRelay = '1' skips the direct link (two tabs on one computer always connect directly)
  forceRelay:(() => { try { return localStorage.getItem('pb3dForceRelay') === '1'; } catch (e) { return false; } })()
};
// render delay: direct link fixed; Supabase route = one update gap + room for how unevenly updates arrive (0.15-0.35 s)
function netInterp() {
  if (Net.via === 'relay') return Math.min(0.35, Math.max(0.15, 0.1 + 3 * (Net.jit || 0.03)));
  if (Net.via === 'server') return Math.min(0.25, Math.max(0.09, 0.06 + 3 * (Net.jit || 0.01)));   // (v2.1)
  return NET_INTERP;
}
function netEvery() { return Net.via === 'relay' ? 8 : Net.via === 'server' ? 4 : 2; }   // 120 Hz ticks between state messages: 15 / 30 / 60 Hz

// ---------------- v2.1: the Render match server ----------------
function netServerWake() {   // a free Render instance sleeps after 15 idle minutes: knock early so it's up when needed
  try { fetch(GAME_SERVER.replace(/^ws/, 'http') + '/health', {mode:'no-cors', cache:'no-store'}).catch(() => {}); } catch (e) {}
}
// Join room `key` on the match server. Resolves true once the other player is there too and the link is open
// (Net.via = 'server'), false if that doesn't happen within ms (0 = no limit) or the server can't be reached.
function netServerTry(key, ms) {
  return new Promise(res => {
    if (Net.open) return res(false);
    netServerStop();
    let done = false, ws = null, t = null;
    const finish = ok => {
      if (done) return; done = true; clearTimeout(t);
      if (!ok) { if (Net.srv === ws) Net.srv = null; try { ws && ws.close(); } catch (e) {} }
      res(ok);
    };
    if (ms) t = setTimeout(() => finish(false), ms);
    try { ws = new WebSocket(GAME_SERVER + '/room?k=' + encodeURIComponent(key) + '&v=' + encodeURIComponent(GAME_VERSION)); }
    catch (e) { return finish(false); }
    Net.srv = ws;
    const fake = label => ({label, get readyState() { return ws.readyState === 1 ? 'open' : 'closed'; }, send:s => ws.send(s), close() {}});
    ws.onmessage = e => {
      if (Net.srv !== ws) return;
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || typeof m !== 'object') return;
      if (m._srv) {
        if (m._srv === 'open' && !Net.open && !done) {
          finish(true);
          // the match link: drop a direct attempt / Supabase route still being set up (forget their channels first)
          const pc = Net.pc; Net.ch = {}; Net.pc = null; if (pc) { try { pc.close(); } catch (err) {} }
          netRelayStop();
          Net.via = 'server'; Net.ch = {ctrl:fake('ctrl'), state:fake('state')}; Net.lastMsg = performance.now();
          netOpened();
        } else if (m._srv === 'left' && Net.open && Net.via === 'server') netClose('Your opponent disconnected');
        return;
      }
      Net.lastMsg = performance.now();
      netOnMsg(m);
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (Net.srv !== ws) return;
      Net.srv = null;
      if (!done) finish(false);
      else if (Net.open && Net.via === 'server') netClose('Lost the connection to the game server');
    };
  });
}
function netServerStop() { const ws = Net.srv; Net.srv = null; if (ws) { try { ws.close(); } catch (e) {} } }
// friend code host: wait in the code's room for as long as the code is up (re-joins if the server drops the wait)
function netServerHost(key, code) {
  const again = () => {
    if (Net.role !== 'host' || Net.open || Net.hostCode !== code) return;
    netServerTry(key, 0).then(ok => { if (!ok) setTimeout(again, 3000); });
  };
  again();
}

function b64enc(buf) { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
function b64dec(str) { const s = atob(str); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
async function packCode(obj) {
  const json = JSON.stringify(obj);
  if (window.CompressionStream) {
    const st = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return 'PB1:' + b64enc(await new Response(st).arrayBuffer());
  }
  return 'PB0:' + btoa(unescape(encodeURIComponent(json)));
}
async function unpackCode(code) {
  code = code.trim().replace(/\s+/g, '');
  if (code.startsWith('PB1:')) {
    const st = new Blob([b64dec(code.slice(4))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return JSON.parse(await new Response(st).text());
  }
  if (code.startsWith('PB0:')) return JSON.parse(decodeURIComponent(escape(atob(code.slice(4)))));
  throw new Error('That doesn\'t look like a DINK! Pickleball code');
}
function waitIce(pc) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, 4000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

// ---------------- short codes (Supabase Realtime, or the public PeerJS broker as a fallback) ----------------
const NET_RELAY = 'wss://0.peerjs.com:443/peerjs?key=peerjs&version=1.5.4';
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no O/0 or I/1 mix-ups
function netNewCode() { let c = ''; for (let i = 0; i < 6; i++) c += CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]; return c; }
function netCleanCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function netRelay(id, onMsg) {   // -> Promise(ws) once the broker says OPEN
  return new Promise((res, rej) => {
    const ws = new WebSocket(NET_RELAY + '&id=' + encodeURIComponent(id) + '&token=' + Math.random().toString(36).slice(2));
    let opened = false;
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'OPEN') { opened = true; ws.hb = setInterval(() => { try { ws.send('{"type":"HEARTBEAT"}'); } catch (err) {} }, 5000); res(ws); }
      else if (m.type === 'ID-TAKEN') rej(new Error('ID-TAKEN'));
      else if (m.type === 'ERROR') rej(new Error((m.payload && m.payload.msg) || 'matchmaking error'));
      else onMsg(m);
    };
    ws.onerror = () => { if (!opened) rej(new Error('Can\'t reach the matchmaking server (are you online?)')); };
    ws.onclose = () => clearInterval(ws.hb);
  });
}
// Net.relay is whichever matchmaking link is open: {close()} (a Supabase channel or a PeerJS socket)
function netRelayClose() { const r = Net.relay; Net.relay = null; if (r) { try { r.close(); } catch (e) {} } }
function netPeerJsLink(ws) { return {ws, close() { clearInterval(ws.hb); try { ws.close(); } catch (e) {} }}; }
// host side: a guest's offer arrived (through whichever broker) -> answer it
async function netAnswerOffer(p, reply) {
  if (!p || !p.sdp || Net.pc) return;   // one guest per code
  if (p.name) Net.peerName = p.name;
  if (p.v && p.v !== GAME_VERSION && Net.handlers.status) Net.handlers.status('Note: your friend has version ' + p.v + ' (you have ' + GAME_VERSION + ')');
  const pc = Net.pc = new RTCPeerConnection({iceServers:NET_STUN});
  pc.ondatachannel = e => netWire(e.channel);
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') netClose('Connection failed'); };
  await pc.setRemoteDescription(p.sdp);
  await pc.setLocalDescription(await pc.createAnswer());
  await waitIce(pc);
  reply({sdp:pc.localDescription, to:p.from, v:GAME_VERSION, name:(typeof cloudName === 'function' && cloudName()) || null});
  Net.handlers.status && Net.handlers.status('Your friend is connecting…');
}
async function netHostShort() {   // -> the 6-character code to show
  netClose(); Net.role = 'host';
  // v1.6: your own Supabase project's Realtime first; the public PeerJS broker if Supabase can't be reached
  if (typeof Cloud !== 'undefined' && Cloud.sb) {
    try {
      const hostId = 'h' + Math.random().toString(36).slice(2);
      const h = await cloudHostCode((p, reply) => {
        netAnswerOffer(p, reply).catch(e => { if (!Net.link) console.warn('answer', e.message); });
        // v1.8.7: no direct link in time -> the Supabase route (the guest will be there too)
        setTimeout(() => { if (Net.role === 'host' && !Net.open && Net.pc && Net.hostCode === h.code) netRelayStart('c' + h.code, hostId); }, (NET_P2P_WAIT + 2) * 1000);
      }, () => { if (Net.role === 'host' && !Net.open && Net.hostCode === h.code) netRelayStart('c' + h.code, hostId); });
      Net.relay = h; Net.hostCode = h.code; netServerHost('c' + h.code, h.code); return h.code;
    }
    catch (err) { console.warn('Supabase matchmaking unavailable, using PeerJS:', err.message); }
  }
  for (let tries = 0; tries < 4; tries++) {
    const code = netNewCode();
    try {
      const ws = await netRelay('pb3d-' + code, m => {
        if (m.type === 'OFFER' && m.payload) netAnswerOffer(m.payload, a => ws.send(JSON.stringify({type:'ANSWER', dst:m.src, payload:Object.assign({type:'data', connectionId:m.payload.connectionId}, a)})));
      });
      Net.relay = netPeerJsLink(ws); Net.hostCode = code; netServerHost('c' + code, code);
      return code;
    } catch (err) { if (err.message !== 'ID-TAKEN') throw err; }
  }
  throw new Error('Could not get a free code, try again');
}
async function netJoinShort(code) {
  code = netCleanCode(code);
  if (code.length !== 6) throw new Error('Codes are 6 letters / numbers');
  netClose(); Net.role = 'guest';
  // v2.1: the match server first (the host waits in the code's room); then the direct link / Supabase, as before
  Net.handlers.status && Net.handlers.status('Connecting…');
  if (await netServerTry('c' + code, NET_SERVER_WAIT * 1000)) return;
  if (Net.open || Net.role !== 'guest') return;
  const pc = Net.pc = new RTCPeerConnection({iceServers:NET_STUN});
  netWire(pc.createDataChannel('ctrl', {ordered:true}));
  netWire(pc.createDataChannel('state', {ordered:false, maxRetransmits:0}));
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') netClose('Connection failed'); };
  const me = crypto.randomUUID ? crypto.randomUUID() : 'g' + Math.random().toString(36).slice(2);
  let answered = false;
  const onAnswer = async a => {
    if (!a || !a.sdp || answered || (a.to && a.to !== me)) return;
    answered = true; if (a.name) Net.peerName = a.name;
    await pc.setRemoteDescription(a.sdp);
  };
  await pc.setLocalDescription(await pc.createOffer());   // ICE gathering runs while we look for the host
  const offer = () => ({from:me, sdp:pc.localDescription, v:GAME_VERSION, name:(typeof cloudName === 'function' && cloudName()) || null});
  let link = null;
  if (typeof Cloud !== 'undefined' && Cloud.sb) {
    try { link = await cloudJoinCode(code, onAnswer); } catch (err) { console.warn('Supabase matchmaking unavailable:', err.message); }
  }
  if (link) {
    Net.relay = link; await waitIce(pc); if (Net.pc === pc) link.send(offer());
    // v1.8.7: no direct link in time -> ask the host to move to the Supabase route, and go there
    setTimeout(() => {
      if (Net.role !== 'guest' || Net.open || Net.pc !== pc || !answered) return;
      link.relay({from:me}); netRelayStart('c' + code, me);
      setTimeout(() => { if (Net.role === 'guest' && !Net.open) { netClose(); Net.handlers.status && Net.handlers.status('Could not connect to your friend (try again)'); } }, 12000);
    }, (Net.forceRelay ? 0.3 : NET_P2P_WAIT) * 1000);
  }
  else {   // not on Supabase (or it's unreachable): try the PeerJS broker (older builds / fallback hosts)
    const ws = await netRelay(me, m => {
      if (m.type === 'ANSWER') onAnswer(m.payload);
      else if (m.type === 'EXPIRE') { netClose(); Net.handlers.status && Net.handlers.status('No game found with code ' + code); }
    });
    Net.relay = netPeerJsLink(ws);
    await waitIce(pc);
    ws.send(JSON.stringify({type:'OFFER', dst:'pb3d-' + code, payload:Object.assign({type:'data', connectionId:'dc_pb3d', label:'dc_pb3d', reliable:true, serialization:'json', browser:'chrome'}, offer())}));
  }
  setTimeout(() => { if (!answered && Net.role === 'guest' && !Net.open && !Net.link) { netClose(); Net.handlers.status && Net.handlers.status('No game found with code ' + code + ' (check it, or ask your friend to host again)'); } }, 15000);
}

function netClose(reason) {
  netRelayClose();
  netRelayStop();
  netServerStop();
  clearInterval(Net.pingTimer);
  try { for (const c of Object.values(Net.ch)) c.close(); } catch (e) {}
  try { Net.pc && Net.pc.close(); } catch (e) {}
  const wasOpen = Net.open;
  Object.assign(Net, {role:null, pc:null, ch:{}, open:false, snaps:[], via:null, clock:null, jit:0, hostRecv:0, hostCode:null, peerName:Net.open ? Net.peerName : null});
  if (wasOpen && Net.handlers.close) Net.handlers.close(reason || 'Connection closed');
}

function netWire(ch) {
  Net.ch[ch.label] = ch;
  ch.onopen = () => {
    if (Net.ch.ctrl && Net.ch.state && Net.ch.ctrl.readyState === 'open' && Net.ch.state.readyState === 'open' && !Net.open && !Net.forceRelay) {
      Net.via = 'p2p'; netOpened();
    }
  };
  // (only the link in use, and only once the match link is up: while connecting, the other player abandoning the
  // direct attempt for the Supabase route closes these channels too - that isn't a disconnect)
  ch.onclose = () => { if (Net.ch[ch.label] === ch && Net.open) netClose('Your friend disconnected'); };
  ch.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } netOnMsg(m); };
}
function netOpened() {   // the match link is up (match server, direct or through Supabase)
  Net.open = true; netRelayClose();   // the matchmaking link isn't needed any more
  if (Net.via !== 'server') netServerStop();   // (another route won: leave the server room)
  clearInterval(Net.pingTimer);
  Net.pingTimer = setInterval(() => {
    netSend('ctrl', {k:'ping', c:performance.now()});
    // v2.1 server route: pings come back every second, so long silence means the link is dead
    if (Net.open && Net.via === 'server' && performance.now() - Net.lastMsg > 10000) netClose('Lost the connection to the game server');
  }, Net.via === 'relay' ? 2000 : 1000);
  Net.handlers.open && Net.handlers.open();
}
function netOnMsg(m) {
  if (!m || typeof m !== 'object') return;   // (a 'null' / non-object message from a peer)
  // (v2.2 lobbies: the host's reply reaches every guest, so it says whose ping it answers)
  if (m.k === 'ping') return netSend('ctrl', {k:'pong', c:m.c, t:Sim.t, to:m._from});
  if (m.k === 'pong') { if (m.to != null && Net.myConn != null && m.to !== Net.myConn) return; Net.rtt = Net.rtt * 0.7 + (performance.now() - m.c) / 1000 * 0.3; return; }
  if ((m.k === 'mvpv' || m.k === 'mvp') && typeof mvpNet === 'function') return mvpNet(m);   // (v2.18 the MVP vote)
  if ((m.k === 'specs' || m.k === 'speclook') && typeof specNet === 'function') return specNet(m);   // (v2.18.1 spectators' bodies)   // (v2.18 the MVP vote)
  Net.handlers.msg && Net.handlers.msg(m);
}

// ---------------- v1.8.7: the match through Supabase Realtime ----------------
// Both players join 'pb3d-m-<key>' (key: the pair / the friend code) and track their presence; when both are there
// the link is open. Messages are broadcasts; a player leaving the channel (or 10 s of silence) ends the match.
function netRelayStart(key, myId) {
  if (Net.open || Net.link || typeof Cloud === 'undefined' || !Cloud.sb) return false;
  // drop the failed direct attempt (forget its channels first, so their late close events are ignored)
  const pc = Net.pc; Net.ch = {}; Net.pc = null; if (pc) { try { pc.close(); } catch (e) {} }
  Net.partnerGone = false;
  const ch = Net.link = Cloud.sb.channel('pb3d-m-' + key, {config:{broadcast:{self:false, ack:false}, presence:{key:myId}}});
  const fake = label => ({label, readyState:'open', send:s => ch.send({type:'broadcast', event:'m', payload:{s}})});
  let seenPartner = false;
  ch.on('broadcast', {event:'m'}, e => {
    if (Net.link !== ch) return;
    Net.lastMsg = performance.now();
    let m; try { m = JSON.parse(e.payload.s); } catch (err) { return; }
    netOnMsg(m);
  });
  ch.on('presence', {event:'sync'}, () => {
    if (Net.link !== ch) return;
    const n = Object.keys(ch.presenceState()).length;
    if (n >= 2 && !Net.open) {
      seenPartner = true; Net.via = 'relay'; Net.ch = {ctrl:fake('ctrl'), state:fake('state')}; Net.lastMsg = performance.now();
      clearInterval(Net.relayDog);
      // silence watchdog. Time this page itself was frozen (loading the match blocks it for seconds) doesn't count:
      // the messages that arrived meanwhile are still queued behind this timer
      let dogT = performance.now();
      Net.relayDog = setInterval(() => {
        const now = performance.now();
        if (now - dogT > 2500) Net.lastMsg = Math.max(Net.lastMsg, now);
        dogT = now;
        const quiet = now - Net.lastMsg;
        // (Supabase's presence list can drop a player who is still connected - it did after ~30 s in tests - so
        //  'left the channel' only counts together with silence; messages normally arrive ~12x a second)
        if (Net.open && Net.via === 'relay' && (quiet > 8000 || (Net.partnerGone && quiet > 3000))) netClose('Your friend disconnected');
      }, 500);
      netOpened();
    } else if (n < 2 && seenPartner) Net.partnerGone = true;
    else if (n >= 2) Net.partnerGone = false;
  });
  ch.subscribe(st => {
    if (Net.link !== ch) return;
    // (a brief CHANNEL_ERROR / TIMED_OUT is retried by the library; real silence is caught by the watchdog)
    if (st === 'SUBSCRIBED') ch.track({id:myId, v:GAME_VERSION}).catch(() => {});
  });
  Net.handlers.status && Net.handlers.status('Connecting through the game server…');
  return true;
}
function netRelayStop() {
  clearInterval(Net.relayDog);
  const ch = Net.link; Net.link = null;
  if (ch) { try { ch.untrack(); } catch (e) {} try { Cloud.sb.removeChannel(ch); } catch (e) {} }
}
function netSend(label, obj) { const c = Net.ch[label]; if (c && c.readyState === 'open') c.send(JSON.stringify(obj)); }

async function netHost() {
  netClose();
  Net.role = 'host';
  const pc = Net.pc = new RTCPeerConnection({iceServers:NET_STUN});
  netWire(pc.createDataChannel('ctrl', {ordered:true}));
  netWire(pc.createDataChannel('state', {ordered:false, maxRetransmits:0}));
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') netClose('Connection failed'); };
  await pc.setLocalDescription(await pc.createOffer());
  await waitIce(pc);
  return packCode({v:GAME_VERSION, sdp:pc.localDescription.sdp});
}
async function netHostAccept(code) {
  const o = await unpackCode(code);
  await Net.pc.setRemoteDescription({type:'answer', sdp:o.sdp});
}
async function netJoin(code) {
  netClose();
  const o = await unpackCode(code);
  Net.role = 'guest';
  const pc = Net.pc = new RTCPeerConnection({iceServers:NET_STUN});
  pc.ondatachannel = e => netWire(e.channel);
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') netClose('Connection failed'); };
  await pc.setRemoteDescription({type:'offer', sdp:o.sdp});
  await pc.setLocalDescription(await pc.createAnswer());
  await waitIce(pc);
  return packCode({v:GAME_VERSION, sdp:pc.localDescription.sdp});
}

// ---------------- host side ----------------
const r3 = v => Math.round(v * 1000) / 1000;
function swingToNet(sw) {
  if (!sw) return null;
  return {ty:sw.type, sd:sw.side, C:[r3(sw.C.x), r3(sw.C.y), r3(sw.C.z)], A:[r3(sw.aimH.x), r3(sw.aimH.z)], R:[sw.right.x, sw.right.z],
    B:[r3(sw.body0.x), r3(sw.body0.z)], t:[r3(sw.t0), r3(sw.tw), r3(sw.tc), r3(sw.tEnd)], h:sw.hitDone ? 1 : 0};
}
function swingFromNet(o) {
  if (!o) return null;
  return {type:o.ty, side:o.sd, C:V3(o.C[0], o.C[1], o.C[2]), aimH:V3(o.A[0], 0, o.A[1]), right:V3(o.R[0], 0, o.R[1]),
    body0:V3(o.B[0], 0, o.B[1]), t0:o.t[0], tw:o.t[1], tc:o.t[2], tEnd:o.t[3], hitDone:!!o.h, volley:false, contact:null};
}
// v1.8.9 dives travel with the snapshot (the guest plays the same dive: its own, or the host's)
const DIVE_KEYS = ['ts', 'tB', 'tl', 'tu', 'tDone', 'x0', 'z0', 'x1', 'z1', 'x2', 'z2', 'ux', 'uz', 'side'];
function diveToNet(dv) { return dv ? DIVE_KEYS.map(k => r3(dv[k])) : null; }
function diveFromNet(o) { if (!o) return null; const dv = {}; DIVE_KEYS.forEach((k, i) => { dv[k] = o[i]; }); return dv; }
function netHostSnapshot() { netSend('state', netSnapshotObj()); }
// v2.8: the snapshot itself (also streamed to spectators by src/spectate.js, from any mode)
function netSnapshotObj() {
  const b = Sim.ball;
  return {k:'st', t:r3(Sim.t), g:Sim.gen, ts:FX.slowmo, lz:b.laser ? [b.laser.s, r3(b.laser.g1), r3(b.laser.g2)] : 0,   // (v2.8 Super Strike laser: the guest's landing marker)
    b:(b.freeze && Sim.t >= b.freeze.at && Sim.t < b.freeze.until ? [b.p.x, b.p.y, b.p.z, 0, 0, 0, b.w.x, b.w.y, b.w.z] : [b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z]).map(r3),
    P:Sim.players.map(a => ({x:r3(a.pos.x), z:r3(a.pos.z), vx:r3(a.vel.x), vz:r3(a.vel.z), f:a.frozen ? 1 : 0, s:swingToNet(a.swing), d:diveToNet(a.dive), g:r3(a.sig), a:a.sigArmed ? 1 : 0, h:a.alt > 0.005 ? r3(a.alt) : undefined})),   // (h: v2.17 flying)
    m:[Match.state, Match.score[0], Match.score[1], Match.server, Match.serverX, Match.shots, Match.bounces, Match.target, Match.lastHitter,
      Match.serverIdx, Match.serverNum, Match.courtR[0], Match.courtR[1], Match.games[0], Match.games[1], Match.bestOf],   // (v2.2: doubles / best of 3)
    // v1.5.1: kitchen battle state, so the guest gets the quick-time ring and the grade pop-ups too
    bt:[Battle.active ? 1 : 0, Battle.level, Battle.by, Battle.last ? Battle.last.side : -1, Battle.last ? Battle.last.grade : '', Battle.last ? r3(Battle.last.t) : -1]};
}
function netHostEvents(events) {
  const out = netEvFilter(events);
  if (out.length) netSend('ctrl', {k:'ev', ev:out});
}
function netEvFilter(events) {   // the events other machines need (v2.8: shared with the spectator stream)
  return events.filter(e => e.type === 'serveSetup' || e.type === 'rallyEnd' || e.type === 'gameOver' || e.type === 'netcord' || e.type === 'battle' || e.type === 'hit' || (e.type === 'ball' && (e.e.type === 'bounce' || e.e.type === 'net' || e.e.type === 'tape' || e.e.type === 'wall')))
    .concat(events.filter(e => e.type === 'sig' || e.type === 'emote'))
    .map(e => e.type === 'hit' ? {type:'hit', side:e.side, idx:e.idx, info:{power:e.info.power, type:e.info.type, dtc:e.info.dtc, edge:e.info.edge, sweet:e.info.sweet, drive:e.info.drive, curve:e.info.curve, p:e.info.p, battle:e.info.battle, level:e.info.level, dive:e.info.dive, sig:e.info.sig, serveZone:e.info.serveZone, charge:e.info.charge}} : e);
}
function netHostInput(m, idx) {   // guest -> host (v2.2: idx = that guest's player; a 1v1 guest is player 1)
  const inp = Sim.inputs[idx == null ? 1 : idx];
  if (!inp || Sim.ctrl[idx == null ? 1 : idx] !== 'remote') return;
  if (m.k === 'in') {
    inp.mx = m.mx; inp.mz = m.mz; inp.aim = m.aim;
    if (m.lag != null) {   // v1.8.9: how late the guest sees the game (v2.2: per player; rally ends wait for the slowest)
      Sim.lagOf[idx == null ? 1 : idx] = clamp(+m.lag || 0, 0, REWIND_MAX - 0.05);
      Sim.remoteLag = Math.max(0, ...Sim.lagOf.filter(x => x != null));
    }
    if (m.g === Sim.gen) { inp.pos = {x:m.x, z:m.z}; inp.vel = {x:m.vx, z:m.vz}; inp.posT = Sim.t; }
    // v2.17 DEV hacks: the guest's flags + its flying height (the host ignores them in ranked: Sim.hackOK)
    inp.alt = +m.h || 0;
    Sim.hack[idx == null ? 1 : idx] = m.hk ? {reach:!!m.hk.r, auto:!!m.hk.a, sig:!!m.hk.s, fly:!!m.hk.f} : null;
  } else if (m.k === 'arm') inp.arm = true;   // v2.2 the guest arms its signature move
  else if (m.k === 'emote') inp.emote = clamp(m.n | 0, 0, 3);
  else if (m.k === 'sw' && !(Game.wait && Game.wait.size)) {   // (v2.4.1: no swings / serves while a player is still loading)
    inp.aim = m.aim || inp.aim; inp.swing = true; inp.swingT = m.t; inp.swingMods = m.mods ? {power:!!m.mods.power, curve:clamp(m.mods.curve | 0, -1, 1), charge:m.mods.charge == null ? null : clamp(+m.mods.charge || 0, 0, 1)} : NO_MODS; }
}

// ---------------- guest side ----------------
function netGuestSnapshot(m) {
  const now = performance.now();
  // v1.8.8: how unevenly snapshots arrive (arrival gap vs the host-time gap): sizes the relay's render delay
  if (Net.hostRecv && m.t > Net.hostT) {
    const d = Math.abs((now - Net.hostRecv) / 1000 - (m.t - Net.hostT) / (m.ts || 1));
    Net.jit = (Net.jit || 0) * 0.92 + Math.min(d, 0.5) * 0.08;
  }
  Net.hostT = m.t; Net.hostRecv = now; Net.ts = m.ts || 1;
  Net.snaps.push(m);
  if (Net.snaps.length > 60) Net.snaps.shift();
}
// v1.8.8: a steady clock. The raw estimate (last snapshot's time + time since it arrived + half the ping) jumps back
// and forth with every unevenly timed arrival, which made the other player speed up and slow down in little jerks;
// this one runs at the real rate and is only gently pulled toward the estimate (snapped if it's far off).
function netHostNow() {   // never run more than 0.25 s ahead of the last snapshot (host hiccup / tab in background)
  const now = performance.now(), ts = Net.ts || 1;
  const raw = Net.hostT + Math.min(0.25, ((now - Net.hostRecv) / 1000 + Net.rtt / 2) * ts);
  if (Net.clock == null || Math.abs(raw - Net.clock) > 0.4) { Net.clock = raw; Net.clockAt = now; return raw; }
  Net.clock += Math.min(0.1, (now - Net.clockAt) / 1000) * ts; Net.clockAt = now;
  Net.clock += (raw - Net.clock) * 0.05;
  return Math.min(Net.clock, Net.hostT + 0.25 * ts);
}
