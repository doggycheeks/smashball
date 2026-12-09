// PickleCore: port of src/core/rules.js (singles + doubles, side-out scoring, USA Pickleball rulebook serving) and the
// scoring half of src/core/modes.js. See sim.h.
#include <algorithm>
#include <cmath>
#include "pickle/sim.h"

namespace pickle {

const char* stateName(MState s) {
  static const char* n[] = {"menu", "serve", "serving", "rally", "point", "over", "drill"};
  return n[int(s)];
}

Athlete* partnerOf(const Athlete& a) {
  for (auto& p : Sim.players) if (p.side == a.side && &p != &a) return &p;
  return nullptr;
}
int partnerIdx(int i) {
  if (i < 0 || i >= (int)Sim.players.size()) return i;
  Athlete* p = partnerOf(Sim.players[i]);
  return p ? p->idx : i;
}

void matchReset(int target, int bestOf) {
  Match.score[0] = Match.score[1] = 0; Match.server = 0; Match.serverIdx = 0; Match.serverNum = isDoubles() ? 2 : 1;
  Match.courtR[0] = 0; Match.courtR[1] = 1; Match.target = target; Match.pendingWinner = -1; Match.lastCall.reset();
  Match.pend.reset(); Match.games[0] = Match.games[1] = 0; Match.bestOf = bestOf ? bestOf : 1; Match.firstServer = 0;
  Match.nextGame = false; Match.king = 1;
}

// A ball touching any part of a line is IN, except the non-volley line on a serve.
Call courtCall(double x, double z, int side) {
  bool onSide = side == 0 ? z > 0 : z < 0;
  double mx = HW - (std::abs(x) - CONTACT_R), mz = HL - (std::abs(z) - CONTACT_R);
  double margin = std::min(mx, mz);
  return {onSide && margin >= 0, margin, x, z, ""};
}
Call serveCall(double x, double z, int recv) {
  Call base = courtCall(x, z, recv);
  double sgn = -jsSign(Match.serverX), az = std::abs(z);
  double kitchenMargin = (az - CONTACT_R) - KITCHEN;
  double centreMargin = x * sgn + LINE_W / 2 + CONTACT_R;
  std::string reason;
  if (!base.in) reason = "SERVE OUT";
  else if (kitchenMargin <= 0) reason = "SERVE IN THE KITCHEN";
  else if (centreMargin < 0) reason = "WRONG SERVICE COURT";
  return {reason.empty(), std::min({base.margin, kitchenMargin, centreMargin}), x, z, reason};
}

void emit(Event e) { Sim.events.push_back(std::move(e)); }
static Event ev(const char* type) { Event e; e.type = type; return e; }

bool serverInRight() { return isDoubles() ? Match.courtR[Match.server] == Match.serverIdx : Match.score[Match.server] % 2 == 0; }
std::vector<XZ> servePositions() {
  int sv = Match.server, rv = 1 - sv; bool inR = serverInRight();
  auto sg = [](int s) { return s == 0 ? 1.0 : -1.0; };
  std::vector<XZ> out(std::max<size_t>(2, Sim.players.size()));
  if (!isDoubles()) {
    out[sv] = {courtX(sv, inR), sg(sv) * (HL + 0.5)}; out[rv] = {courtX(rv, inR), sg(rv) * (HL + 0.4)};
    return out;
  }
  for (const auto& a : Sim.players) {
    bool right = Match.courtR[a.side] == a.idx; double x = courtX(a.side, right);
    if (a.side == sv) out[a.idx] = {x, sg(sv) * (a.idx == Match.serverIdx ? HL + 0.5 : HL + 0.25)};
    else out[a.idx] = {x, sg(rv) * (right == inR ? HL + 0.4 : KITCHEN + 0.45)};
  }
  return out;
}
void setupServe() {
  battleReset();
  Match.state = MState::Serve; Match.timer = 1.1;
  Match.serverX = courtX(Match.server, serverInRight());
  auto sp = servePositions();
  for (auto& p : Sim.players) { p.pos = V3(sp[p.idx].x, 0, sp[p.idx].z); }
  for (auto& p : Sim.players) { p.prev = V3(p.pos.x, p.alt, p.pos.z); p.vel = V3(); p.swing.reset(); p.dive.reset(); p.volleyT = 0; p.frozen = false; }
  Match.lastHitter = -1; Match.shots = 0; Match.bounces = 0; Match.sinceHit = 0; Match.pend.reset();
  Ball& b = Sim.ball;
  b.v = V3(); b.w = V3(); b.rolling = false; b.active = true; b.hitCd = 0; b.netCd = 0;
  const Athlete& sp0 = Sim.players[Match.serverIdx];
  b.p = handHoldPos(sp0, V3(sp0.pos.x, 0, sp0.pos.z));
  Sim.gen++;
  Event e = ev("serveSetup"); e.n["server"] = Match.server; e.n["serverIdx"] = Match.serverIdx; emit(e);
}

void startServe(Athlete& a, XZ aim, const Mods* mods) {
  if (Match.state != MState::Serve || a.idx != Match.serverIdx) return;
  Match.state = MState::Serving;
  a.frozen = true;
  a.swing = planServe(a, Sim.t, aim, mods);
  a.swing->aimTarget = aim;
  a.swingCd = 0.5;
  Sim.ball.v = V3(); Sim.ball.active = true;
  Event e = ev("swing"); e.n["side"] = a.side; e.s["stroke"] = "serve"; emit(e);
}

bool rulesOnHit(Athlete& a, const ShotResult&) {
  int side = a.side;
  if (Match.state == MState::Serving) {
    Match.state = MState::Rally; Match.lastHitter = side; Match.shots = 1; Match.bounces = 0; Match.sinceHit = 0;
    a.frozen = false;
    return true;
  }
  if (Match.state != MState::Rally) return true;
  if (Match.lastHitter == side) { fault(side, "DOUBLE HIT"); return false; }
  bool volley = Match.bounces == 0, hack = a.alt > 0.05;
  if (volley && Match.shots <= 2 && !hack) { fault(side, "TWO-BOUNCE RULE", "The serve and the return must bounce"); return false; }
  if (volley && !hack && feetInKitchen(a)) { fault(side, "KITCHEN VIOLATION", "No volleys inside the non-volley zone"); return false; }
  if (volley && !hack) a.volleyT = 0.7;
  Match.lastHitter = side; Match.bounces = 0; Match.sinceHit = 0;
  Match.shots++;
  return true;
}

void rulesOnBall(const BallEvent& e) {
  if (e.type == EvType::Bounce || e.type == EvType::Net || e.type == EvType::Wall) battleReset();
  if (Match.pend) return;
  if (e.type == EvType::Tape) { if (Match.state == MState::Rally || Match.state == MState::Serving) emit(ev("netcord")); return; }
  if (Match.state == MState::Serving) {
    if (e.type == EvType::Bounce) fault(Match.server, "MISSED SERVE");
    return;
  }
  if (Match.state != MState::Rally) return;
  if (e.type == EvType::Net) return fault(Match.lastHitter, "NET", "The ball didn't clear the net");
  if (e.type == EvType::Wall) {
    if (Match.bounces == 0) return fault(Match.lastHitter, "OUT", "Hit the wall on the fly");
    return endRally(Match.lastHitter, "POINT", "Not returned");
  }
  if (e.type != EvType::Bounce) return;
  Match.bounces++;
  int side = e.z > 0 ? 0 : 1, lh = Match.lastHitter;
  if (Match.bounces == 1) {
    if (side == lh) return fault(lh, "NET", "The ball didn't clear the net");
    const bool serve = Match.shots == 1;
    Call c = serve ? serveCall(e.x, e.z, 1 - lh) : courtCall(e.x, e.z, 1 - lh); Match.lastCall = c;
    if (!c.in) return serve ? fault(lh, "FAULT", c.reason) : fault(lh, "OUT", std::to_string((long)std::round(-c.margin * 100)) + " cm out");
    // {call: Match.lastCall}: a serve call carries reason ('' when in), a court call doesn't
    Event in = ev("in"); in.n["x"] = e.x; in.n["z"] = e.z; in.n["margin"] = c.margin; if (serve) in.s["reason"] = ""; emit(in);
  } else if (Match.bounces == 2) {
    endRally(lh, "POINT", "Double bounce");
  }
}

void rulesTick(double dt) {
  if (Match.pend && Sim.t >= Match.pend->at) { Pend p = *Match.pend; Match.pend.reset(); endRallyNow(p.winner, p.reason, p.sub); return; }
  if (Match.state == MState::Rally && !Match.pend) {
    Match.sinceHit += dt;
    for (auto& a : Sim.players) {
      if (a.volleyT > 0) {
        a.volleyT -= dt;
        if (feetInKitchen(a)) { a.volleyT = 0; return fault(a.side, "KITCHEN VIOLATION", "Momentum carried you into the kitchen"); }
      }
    }
    const Ball& b = Sim.ball;
    if (std::abs(b.p.x) > 30 || std::abs(b.p.z) > 35 || Match.sinceHit > 10) {
      if (Match.bounces >= 1) endRally(Match.lastHitter, "POINT", "Not returned");
      else fault(Match.lastHitter, "OUT");
    }
  } else if (Match.state == MState::Point) {
    if ((Match.timer -= dt) <= 0) {
      if (Sim.cfg.tutorial) { Match.state = MState::Drill; emit(ev("drillReady")); return; }
      if (Match.pendingWinner >= 0) { Match.state = MState::Over; Event e = ev("gameOver"); e.n["winner"] = Match.pendingWinner; emit(e); }
      else if (Match.nextGame) {
        Match.nextGame = false; Match.score[0] = Match.score[1] = 0; Match.firstServer = 1 - Match.firstServer;
        Match.server = Match.firstServer; Match.courtR[0] = 0; Match.courtR[1] = 1;
        Match.serverIdx = isDoubles() ? Match.courtR[Match.server] : Match.server; Match.serverNum = isDoubles() ? 2 : 1;
        Event e = ev("gameStart"); e.n["game"] = Match.games[0] + Match.games[1] + 1; emit(e);
        setupServe();
      } else setupServe();
    }
  }
}

void fault(int side, const std::string& reason, const std::string& sub) {
  if ((Match.state == MState::Rally || Match.state == MState::Serving) && !Match.pend) endRally(1 - side, reason, sub);
}
// v1.8.9 online host: while the ball is on its way to a guest, a rally end is held back for as long as the guest lags
// behind, because its swing - pressed in time on ITS screen - may still arrive and be replayed (sim.cpp remoteSwing).
// If it arrives, the rewind clears this; if not, the point is called a moment later. (Any online player on the side
// the ball is going to; it waits for the slowest of them.)
void endRally(int winner, const std::string& reason, const std::string& sub) {
  if (Match.pend) return;
  double lag = 0;
  for (auto& p : Sim.players) if (Sim.ctrl[p.idx] == "remote" && p.side != Match.lastHitter) {
    const auto& l = size_t(p.idx) < Sim.lagOf.size() ? Sim.lagOf[p.idx] : std::nullopt;
    lag = std::max(lag, l ? *l : Sim.remoteLag);
  }
  if (lag > 0 && Match.state == MState::Rally && !Sim.cfg.tutorial) { Match.pend = Pend{winner, reason, sub, Sim.t + lag}; return; }
  endRallyNow(winner, reason, sub);
}
void endRallyNow(int winner, const std::string& reason, const std::string& sub) {
  if (Sim.cfg.practice) {
    for (auto& a : Sim.players) a.frozen = false;
    Match.server = 1 - Match.server; Match.serverIdx = Match.server;
    Event e = ev("rallyEnd"); e.n["winner"] = winner; e.s["reason"] = reason; e.s["sub"] = sub; e.n["practice"] = 1; emit(e);
    Match.state = MState::Point; Match.timer = 1.8;
    return;
  }
  if (Sim.cfg.tutorial) {
    for (auto& a : Sim.players) a.frozen = false;
    Event e = ev("rallyEnd"); e.n["winner"] = winner; e.s["reason"] = reason; e.s["sub"] = sub; e.n["tutorial"] = 1; emit(e);
    Match.state = MState::Point; Match.timer = 1.1;
    return;
  }
  bool sideOut = winner != Match.server, secondServer = false; std::optional<ModeEnd> mode;
  if (Sim.cfg.rally || Sim.cfg.koc) { mode = modeRallyEnd(winner); sideOut = mode->sideOut; }
  else if (!sideOut) {
    Match.score[winner]++;
    if (isDoubles()) Match.courtR[winner] = partnerIdx(Match.courtR[winner]);
  } else if (isDoubles() && Match.serverNum == 1) {
    sideOut = false; secondServer = true; Match.serverNum = 2; Match.serverIdx = partnerIdx(Match.serverIdx);
  } else {
    Match.server = winner;
    if (isDoubles()) { Match.serverNum = 1; Match.serverIdx = Match.courtR[winner]; } else Match.serverIdx = winner;
  }
  Match.pendingWinner = -1;
  int gameWon = -1;
  if (mode || Sim.cfg.winBy) gameWon = modeGameWon();
  else for (int s : {0, 1}) if (Match.score[s] >= Match.target && Match.score[s] - Match.score[1 - s] >= 2) gameWon = s;
  if (gameWon >= 0) {
    Match.games[gameWon]++;
    if (Match.games[gameWon] >= (int)std::ceil((Match.bestOf ? Match.bestOf : 1) / 2.0)) Match.pendingWinner = gameWon; else Match.nextGame = true;
  }
  Match.lastReason = reason;
  for (auto& a : Sim.players) a.frozen = false;
  for (auto& a : Sim.players) if (a.side == winner && Sim.ctrl[a.idx] == "ai" && random01() < 0.22) {   // CPUs emote now and then
    Event e = ev("emote"); e.n["idx"] = a.idx; e.n["side"] = a.side; e.n["n"] = std::floor(random01() * 4); emit(e);
  }
  for (auto& a : Sim.players) if (a.side == winner) a.sig = std::min(1.0, a.sig + SIG_GAIN.point * (Sim.ctrl[a.idx] == "ai" ? diffById(Sim.cfg.diff).sigGain : 1));
  Sim.ball.freeze.reset();
  Event e = ev("rallyEnd"); e.n["winner"] = winner; e.s["reason"] = reason; e.s["sub"] = sub; e.n["sideOut"] = sideOut;
  e.n["secondServer"] = secondServer; e.n["final"] = Match.pendingWinner >= 0; e.n["gameWon"] = gameWon;
  e.n["crown"] = mode && mode->crown; e.n["dethroned"] = mode && mode->dethroned; e.n["king"] = Match.king;
  emit(e);
  Match.state = MState::Point; Match.timer = 2.7;
}

ModeEnd modeRallyEnd(int winner) {
  ModeEnd out;
  if (Sim.cfg.koc) {
    if (winner == Match.king) { Match.score[winner]++; out.crown = true; }
    else { Match.king = winner; out.dethroned = true; }
    Match.server = 1 - Match.king; Match.serverIdx = Match.server; Match.serverNum = 1;
    return out;
  }
  Match.score[winner]++;
  if (winner != Match.server) {
    out.sideOut = true; Match.server = winner; Match.serverNum = 1;
    Match.serverIdx = isDoubles() ? Match.courtR[winner] : winner;
  } else if (isDoubles()) Match.courtR[winner] = partnerIdx(Match.courtR[winner]);
  return out;
}
int modeGameWon() {
  int by = Sim.cfg.koc ? 1 : (Sim.cfg.winBy ? Sim.cfg.winBy : 2);
  for (int s : {0, 1}) if (Match.score[s] >= Match.target && Match.score[s] - Match.score[1 - s] >= by) return s;
  return -1;
}

}  // namespace pickle
