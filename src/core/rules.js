// ======================= RULES (singles, side-out scoring) =======================
// States: menu | serve (server holding the ball) | serving (ball dropped, serve swing in
// progress) | rally | point (rally over, short pause) | over
const NAME = ['You', 'AI'];
const Match = {
  state:'menu', score:[0, 0], server:0, serverX:1.5, target:11,
  lastHitter:-1, shots:0, bounces:0, timer:0, pendingWinner:-1, sinceHit:0,
  lastCall:null, lastReason:'',
  pend:null   // v1.8.9 online: a rally end waiting for the guest's (lagging) swing: {winner, reason, sub, at}
};

function matchReset(target) {
  Object.assign(Match, {score:[0, 0], server:0, target, pendingWinner:-1, lastCall:null, pend:null});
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

// Where both athletes stand for the next serve (from the current server + score).
function servePositions() {
  const even = Match.score[Match.server] % 2 === 0; // right court when the server's score is even
  const sx = (Match.server === 0 ? 1 : -1) * (even ? 1 : -1) * 1.5;
  return Match.server === 0 ? [{x:sx, z:HL + 0.5}, {x:-sx, z:-(HL + 0.4)}] : [{x:-sx, z:HL + 0.4}, {x:sx, z:-(HL + 0.5)}];
}
function setupServe() {
  battleReset();
  Match.state = 'serve'; Match.timer = 1.1;
  const even = Match.score[Match.server] % 2 === 0; // right court when the server's score is even
  Match.serverX = (Match.server === 0 ? 1 : -1) * (even ? 1 : -1) * 1.5;
  const sp = servePositions();
  Sim.players[0].pos = {...sp[0]}; Sim.players[1].pos = {...sp[1]};   // (they've usually walked there already)
  for (const p of Sim.players) { p.prev = {x:p.pos.x, z:p.pos.z}; p.vel = {x:0, z:0}; p.swing = null; p.dive = null; p.volleyT = 0; p.frozen = false; }
  Object.assign(Match, {lastHitter:-1, shots:0, bounces:0, sinceHit:0, pend:null});
  const b = Sim.ball;
  b.v = V3(); b.w = V3(); b.rolling = false; b.active = true; b.hitCd = 0; b.netCd = 0;
  b.p = handHoldPos(Sim.players[Match.server], V3(Sim.players[Match.server].pos.x, 0, Sim.players[Match.server].pos.z));
  Sim.gen++;
  emit('serveSetup', {server:Match.server});   // the UI words it for whoever is watching
}

// The server starts the serve: drop the ball and swing.
function startServe(a, aim, mods) {
  if (Match.state !== 'serve' || a.side !== Match.server) return;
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
  const volley = Match.bounces === 0;
  if (volley && Match.shots <= 2) { fault(side, 'TWO-BOUNCE RULE', 'The serve and the return must bounce'); return false; }
  if (volley && feetInKitchen(a)) { fault(side, 'KITCHEN VIOLATION', 'No volleys inside the non-volley zone'); return false; }
  if (volley) a.volleyT = 0.7; // momentum watch: stepping into the kitchen right after a volley is a fault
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
      else setupServe();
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
  const rs = Sim.ctrl.indexOf('remote');
  if (rs >= 0 && Match.state === 'rally' && Match.lastHitter !== rs && Sim.remoteLag > 0 && !Sim.cfg.tutorial) {
    Match.pend = {winner, reason, sub, at:Sim.t + Sim.remoteLag};
    return;
  }
  endRallyNow(winner, reason, sub);
}
// Side-out scoring: only the server scores; if the receiver wins, the serve changes hands.
function endRallyNow(winner, reason, sub) {
  if (Sim.cfg.tutorial) {   // practice: no score, no serve rotation; the tutorial reads the result
    for (const a of Sim.players) a.frozen = false;
    emit('rallyEnd', {winner, reason, sub:sub || '', sideOut:false, final:false, tutorial:true});
    Match.state = 'point'; Match.timer = 1.1;
    return;
  }
  const sideOut = winner !== Match.server;
  if (!sideOut) Match.score[winner]++;
  else Match.server = winner;
  Match.pendingWinner = -1;
  for (const s of [0, 1]) if (Match.score[s] >= Match.target && Match.score[s] - Match.score[1 - s] >= 2) Match.pendingWinner = s;
  Match.lastReason = reason;
  for (const a of Sim.players) a.frozen = false;
  emit('rallyEnd', {winner, reason, sub:sub || '', sideOut, final:Match.pendingWinner >= 0});
  Match.state = 'point'; Match.timer = 2.7;   // ~0.9 s to react, then both walk back to their serve spots
}
