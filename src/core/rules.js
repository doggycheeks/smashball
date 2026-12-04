// ======================= RULES (singles + doubles, side-out scoring) =======================
// States: menu | serve (server holding the ball) | serving (ball dropped, serve swing in
// progress) | rally | point (rally over, short pause) | over
// Sides (teams) are 0 (+z half) and 1 (-z half). Match.server is the serving SIDE, Match.serverIdx the serving
// player (Sim.players index; singles: the same number).
// v2.0 doubles: Match.serverNum is 1 or 2 (the score call "4-2-1"); Match.courtR[side] is the player standing in
// that team's right-hand service court. The game starts on server 2 (one server only in the first turn); the
// server's team swaps courts each time it wins a point; losing a rally passes the serve to the partner (server 2)
// and then over to the other team (side out), whose right-court player serves first.
// Length: Match.bestOf 1 or 3 games (Match.games = games won).
const NAME = ['You', 'AI'];
const Match = {
  state:'menu', score:[0, 0], server:0, serverIdx:0, serverNum:1, courtR:[0, 1], serverX:1.5, target:11,
  lastHitter:-1, shots:0, bounces:0, timer:0, pendingWinner:-1, sinceHit:0,
  lastCall:null, lastReason:'', games:[0, 0], bestOf:1, firstServer:0, nextGame:false,
  pend:null   // v1.8.9 online: a rally end waiting for the guest's (lagging) swing: {winner, reason, sub, at}
};
const isDoubles = () => Sim.players.length > 2;
const partnerOf = a => Sim.players.find(p => p.side === a.side && p !== a) || null;
const partnerIdx = i => { const a = Sim.players[i], p = a && partnerOf(a); return p ? p.idx : i; };

function matchReset(target, bestOf) {
  Object.assign(Match, {score:[0, 0], server:0, serverIdx:0, serverNum:isDoubles() ? 2 : 1, courtR:[0, 1], target, pendingWinner:-1,
    lastCall:null, pend:null, games:[0, 0], bestOf:bestOf || 1, firstServer:0, nextGame:false, king:1});   // (v2.18 King of the Court: the computer holds the court first)
}

// Line calls. A ball touching any part of a line is IN, except the non-volley line on a
// serve. CONTACT_R is the radius of the ball's footprint on the court.
function courtCall(x, z, side) {
  const onSide = side === 0 ? z > 0 : z < 0;
  const mx = HW - (Math.abs(x) - CONTACT_R), mz = HL - (Math.abs(z) - CONTACT_R);
  const margin = Math.min(mx, mz);           // >= 0: in (meters inside the outer line edge)
  return {in:onSide && margin >= 0, margin, x, z};
}
function serveCall(x, z, recv) {
  const base = courtCall(x, z, recv);
  const sgn = -Math.sign(Match.serverX);     // receiver's diagonal service court
  const az = Math.abs(z);
  const kitchenMargin = (az - CONTACT_R) - KITCHEN;              // must be > 0 (NVZ line is a fault)
  const centreMargin = x * sgn + LINE_W / 2 + CONTACT_R;         // centre line counts as in
  let reason = '';
  if (!base.in) reason = 'SERVE OUT';
  else if (kitchenMargin <= 0) reason = 'SERVE IN THE KITCHEN';
  else if (centreMargin < 0) reason = 'WRONG SERVICE COURT';
  return {in:!reason, reason, margin:Math.min(base.margin, kitchenMargin, centreMargin), x, z};
}
const feetInKitchen = a => Math.abs(a.pos.z) - FOOT_R <= KITCHEN;

function emit(type, data) { Sim.events.push(Object.assign({type}, data || {})); }
function msg(text, sub, kind) { emit('msg', {text, sub:sub || '', kind:kind || 'info'}); }

// x of a team's right / left service court (a side-0 player faces -z, so its right is +x)
const courtX = (side, right) => (side === 0 ? 1 : -1) * (right ? 1 : -1) * 1.5;
// v2.4.1: back to the USA Pickleball rulebook (owner's call, rulebook 5.A / 5.B; v2.4.0 had an always-right house rule).
// Singles: the server serves from the right on an even (or zero) score, from the left on an odd score (5.A.1).
// Doubles: positions follow the team's score - each team's starting server is on the right when the team's score is
// even (5.B.3), i.e. the serving team swaps courts after each point it wins; after a side out the player then on the
// right is the first server (5.B.2); every game starts "0-0-2" (6.B.2). The receiver is the player diagonally opposite.
function serverInRight() { return isDoubles() ? Match.courtR[Match.server] === Match.serverIdx : Match.score[Match.server] % 2 === 0; }
// Where every athlete stands for the next serve (from the current server + score), indexed like Sim.players.
// Singles: right court when the server's score is even. Doubles: everybody in their own court; the server and the
// receiver (diagonally across) behind their baselines, the server's partner on the baseline, the receiver's
// partner up at the kitchen line.
function servePositions() {
  const sv = Match.server, rv = 1 - sv, sg = s => s === 0 ? 1 : -1, inR = serverInRight();
  if (!isDoubles()) {
    const out = [];
    out[sv] = {x:courtX(sv, inR), z:sg(sv) * (HL + 0.5)}; out[rv] = {x:courtX(rv, inR), z:sg(rv) * (HL + 0.4)};
    return out;
  }
  const out = [];
  for (const a of Sim.players) {
    const right = Match.courtR[a.side] === a.idx, x = courtX(a.side, right);
    if (a.side === sv) out[a.idx] = {x, z:sg(sv) * (a.idx === Match.serverIdx ? HL + 0.5 : HL + 0.25)};
    else out[a.idx] = {x, z:sg(rv) * (right === inR ? HL + 0.4 : KITCHEN + 0.45)};   // the diagonal player receives
  }
  return out;
}
function setupServe() {
  battleReset();
  Match.state = 'serve'; Match.timer = 1.1;
  Match.serverX = courtX(Match.server, serverInRight());
  const sp = servePositions();
  for (const p of Sim.players) p.pos = {...sp[p.idx]};   // (they've usually walked there already)
  for (const p of Sim.players) { p.prev = {x:p.pos.x, z:p.pos.z, y:p.alt}; p.vel = {x:0, z:0}; p.swing = null; p.dive = null; p.volleyT = 0; p.frozen = false; }
  Object.assign(Match, {lastHitter:-1, shots:0, bounces:0, sinceHit:0, pend:null});
  const b = Sim.ball;
  b.v = V3(); b.w = V3(); b.rolling = false; b.active = true; b.hitCd = 0; b.netCd = 0;
  const sp0 = Sim.players[Match.serverIdx];
  b.p = handHoldPos(sp0, V3(sp0.pos.x, 0, sp0.pos.z));
  Sim.gen++;
  emit('serveSetup', {server:Match.server, serverIdx:Match.serverIdx});   // the UI words it for whoever is watching
}

// The server starts the serve: drop the ball and swing.
function startServe(a, aim, mods) {
  if (Match.state !== 'serve' || a.idx !== Match.serverIdx) return;
  Match.state = 'serving';
  a.frozen = true;
  a.swing = planServe(a, Sim.t, aim, mods);
  a.swing.aimTarget = aim;
  a.swingCd = 0.5;
  Sim.ball.v = V3(); Sim.ball.active = true;
  emit('swing', {side:a.side, stroke:'serve', mods:mods || NO_MODS});
}

// Called at paddle contact. Returns false if the contact itself is a fault.
function rulesOnHit(a, info) {
  const side = a.side;
  if (Match.state === 'serving') {
    Object.assign(Match, {state:'rally', lastHitter:side, shots:1, bounces:0, sinceHit:0});
    a.frozen = false;
    return true;
  }
  if (Match.state !== 'rally') return true;
  if (Match.lastHitter === side) { fault(side, 'DOUBLE HIT'); return false; }
  const volley = Match.bounces === 0, hack = info.hack || a.alt > 0.05;   // (v2.17 DEV hack hits / flyers: no volley faults)
  if (volley && Match.shots <= 2 && !hack) { fault(side, 'TWO-BOUNCE RULE', 'The serve and the return must bounce'); return false; }
  if (volley && !hack && feetInKitchen(a)) { fault(side, 'KITCHEN VIOLATION', 'No volleys inside the non-volley zone'); return false; }
  if (volley && !hack) a.volleyT = 0.7; // momentum watch: stepping into the kitchen right after a volley is a fault
  Object.assign(Match, {lastHitter:side, bounces:0, sinceHit:0});
  Match.shots++;
  return true;
}

function rulesOnBall(e) {
  if (e.type === 'bounce' || e.type === 'net' || e.type === 'wall') battleReset();
  if (Match.pend) return;   // the rally's result is already decided (waiting for the online guest)
  if (e.type === 'tape') { if (Match.state === 'rally' || Match.state === 'serving') emit('netcord', {}); return; }
  if (Match.state === 'serving') { // dropped ball touched the court before the paddle
    if (e.type === 'bounce') fault(Match.server, 'MISSED SERVE');
    return;
  }
  if (Match.state !== 'rally') return;
  if (e.type === 'net') return fault(Match.lastHitter, 'NET', 'The ball didn\'t clear the net');
  // v1.3: the ball hit a wall / stand / board (a permanent fixture): out on the fly, or a point if it had
  // already bounced in (it can rebound onto the court, but the call was made where it hit)
  if (e.type === 'wall') {
    if (Match.bounces === 0) return fault(Match.lastHitter, 'OUT', 'Hit the wall on the fly');
    return endRally(Match.lastHitter, 'POINT', 'Not returned');
  }
  if (e.type !== 'bounce') return;
  Match.bounces++;
  const side = e.z > 0 ? 0 : 1, lh = Match.lastHitter;
  if (Match.bounces === 1) {
    if (side === lh) return fault(lh, 'NET', 'The ball didn\'t clear the net');
    if (Match.shots === 1) {
      const c = serveCall(e.x, e.z, 1 - lh); Match.lastCall = c;
      if (!c.in) return fault(lh, 'FAULT', c.reason);
    } else {
      const c = courtCall(e.x, e.z, 1 - lh); Match.lastCall = c;
      if (!c.in) return fault(lh, 'OUT', Math.round(-c.margin * 100) + ' cm out');
    }
    emit('in', {call:Match.lastCall});
  } else if (Match.bounces === 2) {
    endRally(lh, 'POINT', 'Double bounce');
  }
}

function rulesTick(dt) {
  if (Match.pend && Sim.t >= Match.pend.at) { const p = Match.pend; Match.pend = null; endRallyNow(p.winner, p.reason, p.sub); return; }
  if (Match.state === 'rally' && !Match.pend) {
    Match.sinceHit += dt;
    for (const a of Sim.players) {
      if (a.volleyT > 0) {
        a.volleyT -= dt;
        if (feetInKitchen(a)) { a.volleyT = 0; return fault(a.side, 'KITCHEN VIOLATION', 'Momentum carried you into the kitchen'); }
      }
    }
    const b = Sim.ball;
    // Safety nets: ball left the venue or the rally stalled.
    if (Math.abs(b.p.x) > 30 || Math.abs(b.p.z) > 35 || Match.sinceHit > 10) {
      if (Match.bounces >= 1) endRally(Match.lastHitter, 'POINT', 'Not returned');
      else fault(Match.lastHitter, 'OUT');
    }
  } else if (Match.state === 'point') {
    if ((Match.timer -= dt) <= 0) {
      if (Sim.cfg.tutorial) { Match.state = 'drill'; emit('drillReady'); return; }   // the tutorial decides what's next
      if (Match.pendingWinner >= 0) { Match.state = 'over'; emit('gameOver', {winner:Match.pendingWinner}); }
      else if (Match.nextGame) {   // v2.0 best of 3: the next game, the other team serves first
        Match.nextGame = false; Match.score = [0, 0]; Match.firstServer = 1 - Match.firstServer;
        Match.server = Match.firstServer; Match.courtR = [0, 1];
        Match.serverIdx = isDoubles() ? Match.courtR[Match.server] : Match.server; Match.serverNum = isDoubles() ? 2 : 1;
        emit('gameStart', {game:Match.games[0] + Match.games[1] + 1, games:Match.games.slice()});
        setupServe();
      } else setupServe();
    }
  }
}

// `side` committed a fault -> the other side wins the rally.
function fault(side, reason, sub) { if ((Match.state === 'rally' || Match.state === 'serving') && !Match.pend) endRally(1 - side, reason, sub); }

// v1.8.9 online host: while the ball is on its way to the guest, a rally end is held back for as long as the guest
// lags behind (Sim.remoteLag), because its swing - pressed in time on ITS screen - may still arrive and be replayed
// (sim.js remoteSwing). If it arrives, the rewind clears this; if not, the point is called a moment later.
function endRally(winner, reason, sub) {
  if (Match.pend) return;
  // (v2.2: any online player on the side the ball is going to; it waits for the slowest of them)
  const lag = Math.max(0, ...Sim.players.filter(p => Sim.ctrl[p.idx] === 'remote' && p.side !== Match.lastHitter).map(p => Sim.lagOf[p.idx] ?? Sim.remoteLag));
  if (lag > 0 && Match.state === 'rally' && !Sim.cfg.tutorial) {
    Match.pend = {winner, reason, sub, at:Sim.t + lag};
    return;
  }
  endRallyNow(winner, reason, sub);
}
// Side-out scoring: only the server scores; if the receiver wins, the serve changes hands.
function endRallyNow(winner, reason, sub) {
  if (Sim.cfg.practice) {   // v2.2 rally practice vs the computer: no score; the serve alternates every rally
    for (const a of Sim.players) a.frozen = false;
    Match.server = 1 - Match.server; Match.serverIdx = Match.server;
    emit('rallyEnd', {winner, reason, sub:sub || '', sideOut:false, final:false, practice:true, gameWon:-1, games:Match.games.slice()});
    Match.state = 'point'; Match.timer = 1.8;
    return;
  }
  if (Sim.cfg.tutorial) {   // practice: no score, no serve rotation; the tutorial reads the result
    for (const a of Sim.players) a.frozen = false;
    emit('rallyEnd', {winner, reason, sub:sub || '', sideOut:false, final:false, tutorial:true});
    Match.state = 'point'; Match.timer = 1.1;
    return;
  }
  let sideOut = winner !== Match.server, secondServer = false, mode = null;
  if (Sim.cfg.rally || Sim.cfg.koc) { mode = modeRallyEnd(winner); sideOut = mode.sideOut; }   // v2.18 rally scoring / King of the Court (modes.js)
  else if (!sideOut) {
    Match.score[winner]++;
    if (isDoubles()) Match.courtR[winner] = partnerIdx(Match.courtR[winner]);   // the server's team swaps courts
  } else if (isDoubles() && Match.serverNum === 1) {   // the partner serves next (no side out yet)
    sideOut = false; secondServer = true; Match.serverNum = 2; Match.serverIdx = partnerIdx(Match.serverIdx);
  } else {
    Match.server = winner;
    if (isDoubles()) { Match.serverNum = 1; Match.serverIdx = Match.courtR[winner]; } else Match.serverIdx = winner;
  }
  Match.pendingWinner = -1;
  let gameWon = -1;
  if (mode || Sim.cfg.winBy) gameWon = modeGameWon();
  else for (const s of [0, 1]) if (Match.score[s] >= Match.target && Match.score[s] - Match.score[1 - s] >= 2) gameWon = s;
  if (gameWon >= 0) {
    Match.games[gameWon]++;
    if (Match.games[gameWon] >= Math.ceil((Match.bestOf || 1) / 2)) Match.pendingWinner = gameWon; else Match.nextGame = true;
  }
  Match.lastReason = reason;
  for (const a of Sim.players) a.frozen = false;
  for (const a of Sim.players) if (a.side === winner && Sim.ctrl[a.idx] === 'ai' && Math.random() < 0.22) emit('emote', {idx:a.idx, side:a.side, n:Math.floor(Math.random() * 4)});   // (v2.2 CPUs emote now and then)
  for (const a of Sim.players) if (a.side === winner) a.sig = Math.min(1, a.sig + SIG_GAIN.point * (Sim.ctrl[a.idx] === 'ai' ? (DIFF[Sim.cfg.diff].sigGain || 1) : 1));
  if (Sim.ball) Sim.ball.freeze = null;
  emit('rallyEnd', {winner, reason, sub:sub || '', sideOut, secondServer, final:Match.pendingWinner >= 0, gameWon, games:Match.games.slice(),
    crown:!!(mode && mode.crown), dethroned:!!(mode && mode.dethroned), king:Match.king});
  Match.state = 'point'; Match.timer = 2.7;   // ~0.9 s to react, then both walk back to their serve spots
}
