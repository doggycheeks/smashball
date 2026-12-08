// PickleCore: port of src/core/sim.js (fixed-timestep match loop). See sim.h for what is not ported yet.
#include <algorithm>
#include <cmath>
#include <limits>
#include "pickle/sim.h"

namespace pickle {

namespace {
struct WalkbackT { double t = 0; };
struct AssistPlanT { double x, z, tHit; Stroke type; };
struct AssistT { std::optional<AssistPlanT> plan; double at = -1; std::optional<XZ> disp; };
std::vector<WalkbackT> Walkback;
std::vector<AssistT> Assist;
struct { std::string key; int idx = -1; } Taker;
Event ev(const char* type) { Event e; e.type = type; return e; }
const DiffLevel& D() { return diffById(Sim.cfg.diff); }
}  // namespace

Input newInput(int side) { Input i; i.aim = {0, (side == 0 ? -1 : 1) * HL / 2}; return i; }

void simInit(const Cfg& cfg, const std::vector<Look>& looks, const std::vector<std::string>& ctrl) {
  setCourtScale(cfg.mini ? MINI.scale : 1); setWeather(cfg.weather.wx, cfg.weather.wz, cfg.weather.wet);
  Sim.cfg = cfg; Sim.t = 0; Clock.tickStart = 0; Sim.events.clear(); Sim.lastContact.reset(); Sim.remoteLag = 0; Sim.lagOf.clear(); histClear();
  Sim.ctrl.clear(); Sim.inputs.clear(); Sim.players.clear();
  for (size_t i = 0; i < looks.size(); i++) {
    Sim.ctrl.push_back(i < ctrl.size() && !ctrl[i].empty() ? ctrl[i] : (i % 2 ? "ai" : "human"));
    Sim.inputs.push_back(newInput(int(i % 2)));
    Sim.players.push_back(makeAthlete(int(i % 2), looks[i], int(i)));
  }
  Taker.key.clear(); Walkback.assign(looks.size(), {}); Assist.assign(looks.size(), {});
  Sim.ball = makeBall();
  freezeHoldFor = [](const Ball& b) {   // predictPath: the LIVE ball hangs for the rest of its freeze
    if (&b != &Sim.ball || !b.freeze) return 0.0;
    return std::max(0.0, b.freeze->until - std::max(Sim.t, b.freeze->at));
  };
  aiReset(); matchReset(cfg.target, cfg.bestOf); setupServe();
  Sim.prevBall = Sim.ball; Sim.prevBall.freeze.reset();
}

// ---------- v1.8.9 online lag compensation (host)
// The guest sees the ball `lag` seconds late, so its well-timed press reaches the host after the ball went past it.
// The host keeps 0.6 s of ball / rules history: a guest swing is planned at the moment the guest pressed (the ball as
// they saw it), and the ball is re-simulated from there to now with that swing in play.
namespace {
struct HistEntry { double t; Ball ball; MatchState match; BattleState battle; std::vector<std::pair<double, bool>> pl; };
std::vector<HistEntry> Hist;
Ball cloneBall(const Ball& b) { Ball c = b; c.freeze.reset(); return c; }   // (physics.js cloneBall: no freeze)
void copyBallInto(Ball& dst, const Ball& src) { std::optional<Freeze> f = dst.freeze; dst = src; dst.freeze = f; }
}
void histClear() { Hist.clear(); }
static void histPush() {
  if (std::find(Sim.ctrl.begin(), Sim.ctrl.end(), "remote") == Sim.ctrl.end()) return;
  HistEntry H{Sim.t, cloneBall(Sim.ball), Match, Battle, {}};
  for (auto& a : Sim.players) H.pl.push_back({a.volleyT, a.frozen});
  Hist.push_back(std::move(H));
  if (Hist.size() > 72) Hist.erase(Hist.begin());
}
void simBall();
bool remoteSwing(Athlete& a, double t0, XZ aim, const Mods* mods) {
  int i = int(Hist.size()) - 1;
  while (i >= 0 && Hist[i].t > t0 + 1e-6) i--;
  if (i < 0 || Sim.t - Hist[i].t > REWIND_MAX) return false;
  const HistEntry H = Hist[i];
  if (H.match.state != MState::Rally || Match.state != MState::Rally) return false;   // never re-open a called point
  if (Sim.lastContact && Sim.lastContact->t >= H.t) return false;                     // somebody hit it since then
  const double tNow = Sim.t; std::vector<Event> events = std::move(Sim.events); const long n = std::lround((tNow - H.t) / TICK);
  copyBallInto(Sim.ball, H.ball);
  Match = H.match; Battle = H.battle;
  for (size_t k = 0; k < Sim.players.size(); k++) { Sim.players[k].volleyT = H.pl[k].first; Sim.players[k].frozen = H.pl[k].second; }
  Hist.resize(size_t(i)); Sim.t = H.t; Sim.events.clear();
  Clock.tickStart = Sim.t;
  startSwing(a, aim, mods, tNow);
  std::vector<Event> sw0 = std::move(Sim.events); Sim.events.clear();
  for (long k = 0; k < n; k++) {
    histPush(); Clock.tickStart = Sim.t; Sim.prevBall = cloneBall(Sim.ball);
    simBall(); Sim.t += TICK; rulesTick(TICK);
  }
  Sim.t = tNow; Clock.tickStart = Sim.t;
  // events before the guest's hit already happened once (sounds, bounces): only what follows the hit is new
  std::vector<Event> rep = std::move(Sim.events);
  Sim.events = std::move(events); Sim.events.insert(Sim.events.end(), sw0.begin(), sw0.end());
  auto h = std::find_if(rep.begin(), rep.end(), [](const Event& e) { return e.type == "hit"; });
  Sim.events.insert(Sim.events.end(), h, rep.end());
  return true;
}

static std::function<V3(double)> projBody(const Athlete& a) {
  const AssistT& A = Assist[a.idx]; const Input& inp = Sim.inputs[a.idx];
  double x0 = a.pos.x, z0 = a.pos.z, vx = a.vel.x, vz = a.vel.z;
  std::optional<AssistPlanT> dest = inp.assist && A.plan && ballComing(a.side) ? A.plan : std::nullopt;
  return [=](double dt) {
    double lead = clamp(dt - 0.08, 0, 0.5);
    if (dest) {
      double dx = dest->x - x0, dz = dest->z - z0, dl = std::hypot(dx, dz), k = dl > 1e-6 ? std::min(1.0, P_SPEED * lead / dl) : 0;
      return V3(x0 + dx * k, 0, z0 + dz * k);
    }
    return V3(x0 + vx * lead, 0, z0 + vz * lead);
  };
}

void swingRequest(Athlete& a, std::optional<double> t0) {
  Input& inp = Sim.inputs[a.idx]; Mods mods = inp.swingMods ? *inp.swingMods : NO_MODS;
  inp.swingMods.reset();
  if (Match.state == MState::Serve) { if (Match.serverIdx == a.idx) startServe(a, inp.aim, &mods); return; }
  if (a.frozen || a.dive) return;
  if (a.alt > 0.05) return;
  const auto& sw = a.swing;
  if (sw && !sw->hitDone && Sim.t >= sw->tw && Sim.t <= sw->tEnd + HIT_GRACE) return;
  if (sw && sw->hitDone && a.swingCd > 0) return;
  // online guest: its press was made looking at the game `lag` seconds ago - replay from there (lag compensation)
  if (Sim.ctrl[a.idx] == "remote" && t0 && *t0 < Sim.t - 1e-6 && remoteSwing(a, *t0, inp.aim, &mods)) return;
  startSwing(a, inp.aim, &mods);
}
void startSwing(Athlete& a, XZ aim, const Mods* mods, std::optional<double> tBody) {
  ContactOpts o; o.dive = true; o.proj = projBody(a); o.rules = ContactRules{Match.state == MState::Rally && Match.shots <= 2};
  a.swing = planSwing(a, Sim.t, Sim.ball, aim, Match.bounces, mods, &o);
  a.swingCd = 0.42;
  if (a.swing->dive) {
    if (tBody && *tBody > a.swing->dive->ts) a.swing->dive = makeDive(a, *tBody, V3(a.pos.x, 0, a.pos.z), a.swing->C, a.swing->tc, a.swing->volley);
    a.dive = a.swing->dive;
  }
  Event e = ev("swing"); e.n["side"] = a.side; e.n["idx"] = a.idx; e.s["stroke"] = strokeName(a.swing->type); e.n["dive"] = a.dive.has_value(); emit(e);
}

void moveAthlete(Athlete& a, double desX, double desZ, double dt, double accelK) {
  if (a.frozen) { a.vel.x = a.vel.z = 0; return; }
  double ax = desX - a.vel.x, az = desZ - a.vel.z, al = std::hypot(ax, az), maxDv = P_ACCEL * (accelK ? accelK : 1) * dt;
  if (al > maxDv) { a.vel.x += ax / al * maxDv; a.vel.z += az / al * maxDv; } else { a.vel.x = desX; a.vel.z = desZ; }
  a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
}
void clampAthlete(Athlete& a) {
  double s = a.side == 0 ? 1 : -1;
  a.pos.x = clamp(a.pos.x, -HW - 1.5, HW + 1.5);
  a.pos.z = s * clamp(a.pos.z * s, 0.35, HL + 4);
  if (Match.state == MState::Serve && Match.serverIdx == a.idx) {
    a.pos.z = s * std::max(a.pos.z * s, HL + 0.15);
    double h = jsSign(Match.serverX);
    a.pos.x = h * clamp(a.pos.x * h, 0.1, HW - 0.1);
  }
}
static std::optional<XZ> walkbackVel(Athlete& a, double dt) {
  WalkbackT& W = Walkback[a.idx];
  if (Match.state != MState::Point) { W.t = 0; return std::nullopt; }
  W.t += dt;
  if (W.t < 0.85) return XZ{0, 0};
  XZ g = servePositions()[a.idx]; double dx = g.x - a.pos.x, dz = g.z - a.pos.z, dl = std::hypot(dx, dz);
  double sp = std::min(dl > 3 ? 3.0 : 1.7, dl * 2.2);
  return dl > 0.03 ? XZ{dx / dl * sp, dz / dl * sp} : XZ{0, 0};
}

bool ballComing(int side) {
  const Ball& b = Sim.ball; double s = side == 0 ? 1 : -1;
  if (Match.state != MState::Rally || !b.active || b.rolling) return false;
  return b.v.z * s > 0.3 || (b.p.z * s > 0 && Match.bounces < 2 && Match.lastHitter != side);
}
int teamTaker(int side) {
  std::vector<Athlete*> team; for (auto& p : Sim.players) if (p.side == side) team.push_back(&p);
  if (team.size() < 2) return team.empty() ? -1 : team[0]->idx;
  std::string key = std::to_string(side) + ":" + std::to_string(Match.shots) + ":" + std::to_string(Sim.gen) + ":" + stateName(Match.state);
  if (Taker.key == key) return Taker.idx;
  double s = side == 0 ? 1 : -1, front = std::numeric_limits<double>::infinity();
  for (auto* p : team) front = std::min(front, p->pos.z * s);
  Path pred = predictPath(Sim.ball, 2.6, 1.0 / 120, 2);
  PathPt pt = pred.pts.back();
  for (const auto& q : pred.pts) if (q.z * s >= front - 0.2 || (q.nb > 0 && q.z * s > 0)) { pt = q; break; }
  double leftX = std::numeric_limits<double>::infinity();
  for (auto* p : team) leftX = std::min(leftX, p->pos.x * -s);
  Athlete* best = team[0]; double bd = 1e9;
  for (auto* p : team) { double d = std::abs(pt.x - p->pos.x) - (p->pos.x * -s == leftX ? 0.25 : 0); if (d < bd) { bd = d; best = p; } }
  Taker.key = key; Taker.idx = best->idx;
  return best->idx;
}
Athlete* oppOf(const Athlete& a) {
  Athlete* o = nullptr;
  for (auto& p : Sim.players) if (p.side != a.side && (!o || std::abs(p.pos.z) > std::abs(o->pos.z))) o = &p;
  return o;
}

static std::optional<AssistPlanT> assistPlan(const Athlete& a) {
  const Ball& ball = Sim.ball; double s = a.side == 0 ? 1 : -1; V3 f = fwdOf(a), r = rightOf(a);
  Path pred = predictPath(ball, 2.6, 1.0 / 240, 3);
  if (pred.net) { bool any = false; for (auto& p : pred.pts) if (p.z * s > 0.3) { any = true; break; } if (!any) return std::nullopt; }
  bool mustBounce = Match.shots <= 2;
  std::optional<AssistPlanT> best; double bc = 1e9;
  for (size_t i = 0; i < pred.pts.size(); i += 3) {
    const PathPt& pt = pred.pts[i];
    if (pt.z * s < 0.3 || pt.t < 0.06) continue;
    int nb = Match.bounces + pt.nb;
    if (nb >= 2) break;
    if (mustBounce && nb == 0) continue;
    if (pt.y < 0.22 || pt.y > MAX_Y * 0.95) continue;
    for (int side : {1, -1}) {
      double sx = pt.x - r.x * side * 0.72 * BODY_W - f.x * 0.25, sz = pt.z - r.z * side * 0.72 * BODY_W - f.z * 0.25;
      sx = clamp(sx, -HW - 1.5, HW + 1.5); sz = s * clamp(sz * s, 0.35, HL + 4);
      if (nb == 0 && std::abs(sz) - FOOT_R <= KITCHEN + 0.12) continue;
      double need = std::hypot(sx - a.pos.x, sz - a.pos.z) / P_SPEED + 0.12, late = std::max(0.0, need - pt.t);
      double move = std::hypot(sx - a.pos.x, sz - a.pos.z);
      double cost = move * 0.9 + pt.t * 0.15 + std::abs(pt.y - 0.85 * BODY_S) * 0.9 + (side < 0 ? 0.05 : 0) + late * 6 + (late > 0 ? 2 : 0);
      if (cost < bc) { bc = cost; best = AssistPlanT{sx, sz, Sim.t + pt.t, pt.y > OVERHEAD_Y ? Stroke::Overhead : nb == 0 ? Stroke::Volley : Stroke::Ground}; }
    }
  }
  return best;
}
struct Goal { double x, z, urgency; };
static std::optional<Goal> assistGoal(const Athlete& a) {
  AssistT& A = Assist[a.idx];
  if (!ballComing(a.side) || (isDoubles() && teamTaker(a.side) != a.idx)) { A.plan.reset(); return std::nullopt; }
  if (a.swing && !swingOver(a.swing, Sim.t)) return A.plan ? std::optional<Goal>(Goal{A.plan->x, A.plan->z, 1}) : std::nullopt;
  if (Sim.t - A.at > 0.08 || !A.plan) { A.plan = assistPlan(a); A.at = Sim.t; }
  if (!A.plan) return std::nullopt;
  return Goal{A.plan->x, A.plan->z, clamp((1.5 - (A.plan->tHit - Sim.t)) / 0.6, 0, 1)};
}
void driveHuman(Athlete& a, Input& inp, double dt) {
  if (a.alt > 0) a.alt = std::max(0.0, a.alt - 4 * dt);
  auto wb = walkbackVel(a, dt); AssistT& A = Assist[a.idx];
  if (wb) { A.disp.reset(); moveAthlete(a, wb->x, wb->z, dt); return; }
  double boost = inp.boost ? inp.boost : 1, slow = (a.swing && swingActive(a.swing, Sim.t) ? 0.25 : 1) * boost;
  double l = std::hypot(inp.mx, inp.mz); if (l == 0) l = 1;
  double vx = inp.mx / l * P_SPEED * slow, vz = inp.mz / l * P_SPEED * slow;
  double vxIn = vx, vzIn = vz; bool keys = std::hypot(inp.mx, inp.mz) > 0.1;
  if (inp.assist) {
    auto g = assistGoal(a);
    if (g) {
      double dx = g->x - a.pos.x, dz = g->z - a.pos.z, dl = std::hypot(dx, dz);
      double w = smooth01((MAGNET_R - dl) / (MAGNET_R - 0.45)) * g->urgency * (keys ? MAGNET_KEYS : 1);
      if (w > 0 && dl > 0.02) {
        double sp = std::min(P_SPEED * slow, dl * 7);
        vx = lerp(vx, dx / dl * sp, w); vz = lerp(vz, dz / dl * sp, w);
      }
    }
    if (keys) A.disp.reset();
    else if (vx != vxIn || vz != vzIn) {
      if (!A.disp) A.disp = XZ{0, 0};
      XZ& d = *A.disp;
      d.x += (vx - vxIn) * dt; d.z += (vz - vzIn) * dt;
      double dl = std::hypot(d.x, d.z); if (dl > 3) { d.x *= 3 / dl; d.z *= 3 / dl; }
    } else if (A.disp && !ballComing(a.side) && !(a.swing && Sim.t < a.swing->tEnd) && Match.state == MState::Rally) {
      XZ& d = *A.disp; double dl = std::hypot(d.x, d.z);
      if (dl < 0.03) A.disp.reset();
      else {
        double sp = std::min(P_SPEED * 0.8 * boost, dl * 7);
        vx = -d.x / dl * sp; vz = -d.z / dl * sp;
        d.x += vx * dt; d.z += vz * dt;
      }
    }
  }
  moveAthlete(a, vx, vz, dt, boost);
  clampAthlete(a);
}

static void diveStep(Athlete& a) {
  XZ p = diveAt(*a.dive, Sim.t + TICK);
  a.vel.x = (p.x - a.pos.x) / TICK; a.vel.z = (p.z - a.pos.z) / TICK; a.pos.x = p.x; a.pos.z = p.z;
  if (Sim.t + TICK >= a.dive->tDone) { a.dive.reset(); a.vel.x = a.vel.z = 0; }
}
std::string sigOf(const Athlete& a) {
  static const char* ids[] = {"super", "freeze", "feather", "thunder", "moon", "banana"};
  for (auto* id : ids) if (a.look.sig == id) return id;
  return "super";
}
bool sigFreeze(Athlete& a) {
  Ball& b = Sim.ball;
  if (a.sig < 1 || Match.state != MState::Rally || Match.pend || b.rolling || (b.freeze && Sim.t < b.freeze->until)) return false;
  b.freeze = Freeze{Sim.t, Sim.t + SIG_FREEZE_T}; a.sig = 0; a.sigArmed = false;
  Event e = ev("sig"); e.n["side"] = a.side; e.n["idx"] = a.idx; e.s["id"] = "freeze"; emit(e);
  return true;
}
static void sigUse(Athlete& a) {
  if (a.sig < 1) return;
  if (sigOf(a) == "freeze") { sigFreeze(a); return; }
  a.sigArmed = !a.sigArmed;
}

void simTick() {
  histPush();
  Clock.tickStart = Sim.t;
  Sim.prevBall = Sim.ball; Sim.prevBall.freeze.reset();
  for (auto& a : Sim.players) { a.prev = V3(a.pos.x, a.alt, a.pos.z); a.swingCd -= TICK; }
  for (auto& a : Sim.players) {
    const std::string& c = Sim.ctrl[a.idx]; Input& inp = Sim.inputs[a.idx];
    if (c == "machine") { a.vel.x = a.vel.z = 0; continue; }
    if (c == "ai" && a.dive) { diveStep(a); continue; }
    if (c == "ai" && Match.state == MState::Point) { auto wb = walkbackVel(a, TICK); moveAthlete(a, wb->x, wb->z, TICK); continue; }
    if (c == "ai") {
      XZ goal = aiUpdate(a, *oppOf(a), TICK); const DiffLevel& d = D();
      double dx = goal.x - a.pos.x, dz = goal.z - a.pos.z, dl = std::hypot(dx, dz);
      double sp = std::min(d.speed * (a.swing && swingActive(a.swing, Sim.t) ? 0.25 : 1), dl * 6);
      moveAthlete(a, dl > 1e-3 ? dx / dl * sp : 0, dl > 1e-3 ? dz / dl * sp : 0, TICK);
      clampAthlete(a);
      if (a.volleyT > 0) { double s = a.side == 0 ? 1 : -1; a.pos.z = s * std::max(a.pos.z * s, KITCHEN + FOOT_R + 0.03); }
      continue;
    }
    if (inp.arm) { inp.arm = false; sigUse(a); }
    if (inp.emote) {
      if (Match.state != MState::Rally && Match.state != MState::Serving) { Event e = ev("emote"); e.n["idx"] = a.idx; e.n["side"] = a.side; e.n["n"] = *inp.emote; emit(e); }
      inp.emote.reset();
    }
    if (inp.swing) { inp.swing = false; swingRequest(a, inp.swingT); inp.swingT.reset(); }
    if (a.dive) { diveStep(a); continue; }
    if (c == "remote" && inp.pos && !a.frozen) {   // the guest owns its own position (no input lag for them)
      // its reports come 15-60 times a second: carry it on at its reported speed between reports (up to 0.25 s) and
      // glide onto the reported spot, instead of jumping there in steps
      double ago = std::min(0.25, std::max(0.0, Sim.t - (inp.posT ? *inp.posT : Sim.t)));
      double tx = inp.pos->x + inp.vel.x * ago, tz = inp.pos->z + inp.vel.z * ago, ex = tx - a.pos.x, ez = tz - a.pos.z;
      if (std::hypot(ex, ez) > 1.5) { a.pos.x = tx; a.pos.z = tz; }
      else { double kk = std::min(1.0, TICK * 18); a.pos.x += ex * kk; a.pos.z += ez * kk; }
      a.vel.x = inp.vel.x; a.vel.z = inp.vel.z; clampAthlete(a);
      a.alt = 0;   // (the DEV fly hack isn't ported)
    } else driveHuman(a, inp, TICK);
  }
  for (auto& a : Sim.players) if (a.swing && swingOver(a.swing, Sim.t)) a.swing.reset();
  simBall();
  Sim.t += TICK;
  rulesTick(TICK);
}

// ---------- the ball can't pass through a player (capsule per athlete)
static void bodyCollide(Ball& b) {
  if (!b.active || b.rolling) return;
  bool live = Match.state == MState::Rally, dead = Match.state == MState::Point || Match.state == MState::Over;
  if (!live && !dead) return;
  const double capR = 0.17, capTop = 1.72;
  for (auto& a : Sim.players) {
    if (Sim.ctrl[a.idx] == "machine" || a.alt > 0.05) continue;
    if (live && a.side == Match.lastHitter && Match.sinceHit < 0.35) continue;
    bool down = a.dive && Sim.t > a.dive->tB - 0.05;
    double top = down ? 0.5 : capTop * BODY_S * (a.look.height ? a.look.height : 1), cy = clamp(b.p.y, 0.12, top - capR);
    double dx = b.p.x - a.pos.x, dy = b.p.y - cy, dz = b.p.z - a.pos.z, d = std::hypot(dx, dy, dz), R = capR + BALL_R;
    if (d >= R || d < 1e-6) continue;
    const auto& sw = a.swing;
    if (live && sw && !sw->hitDone && Match.lastHitter != a.side && std::abs(sw->tc - Sim.t) < 0.1 && !(Sim.ctrl[a.idx] == "ai" && aiS(a).whiff)) {
      applyHit(a, PaddleHit{Sim.t, 1, 0, SWEET_Y * a.dims.b, 1, 0, false}, true);
      return;
    }
    V3 n(dx / d, dy / d, dz / d); double vn = vdot(b.v, n);
    b.p = vadd(V3(a.pos.x, cy, a.pos.z), vscale(n, R + 1e-4));
    if (vn < 0) { b.v = vscale(vsub(b.v, vscale(n, vn * 1.3)), 0.55); b.w = vscale(b.w, 0.2); b.laser.reset(); }
    b.hitCd = std::max(b.hitCd, 0.1);
    Event e = ev("bodyhit"); e.n["side"] = a.side; e.n["live"] = live; emit(e);
    if (live) fault(a.side, "BODY HIT", std::string("The ball hit ") + (Sim.ctrl[a.idx] == "ai" ? "the AI" : "the player"));
    return;
  }
}

void simBall() {
  Ball& b = Sim.ball;
  if (b.freeze && Sim.t >= b.freeze->at) {   // Freeze: the ball hangs; paddles are swept against it standing still
    if (Sim.t < b.freeze->until) {
      b.hitCd = std::max(0.0, b.hitCd - TICK);
      if (Match.state != MState::Rally || Match.pend || b.hitCd > 0) return;
      for (int i = 0; i < SUBSTEPS; i++) {
        double ta = Sim.t + i * SUB_DT, tb = ta + SUB_DT;
        std::optional<PaddleHit> hit; Athlete* who = nullptr;
        for (auto& a : Sim.players) {
          if (!a.swing || Match.lastHitter == a.side) continue;
          auto h = sweepPaddle(a, *a.swing, ta, tb, b.p, b.p);
          if (h && (!hit || h->t < hit->t)) { hit = h; who = &a; }
        }
        if (hit) { b.freeze.reset(); applyHit(*who, *hit); return; }
      }
      return;
    }
    b.freeze.reset();
  }
  if (Match.state == MState::Serve) {
    const Athlete& s = Sim.players[Match.serverIdx];
    b.p = handHoldPos(s, V3(s.pos.x, s.alt, s.pos.z));
    return;
  }
  std::vector<BallEvent> evs;
  for (int i = 0; i < SUBSTEPS; i++) {
    double ta = Sim.t + i * SUB_DT, tb = ta + SUB_DT;
    Ball before = b; before.freeze.reset(); evs.clear();
    ballSubstep(b, SUB_DT, evs);
    std::optional<PaddleHit> hit; Athlete* who = nullptr;
    bool live = (Match.state == MState::Rally || Match.state == MState::Serving) && !Match.pend;
    if (live && before.hitCd <= 0) {
      for (auto& a : Sim.players) {
        if (!a.swing || Match.lastHitter == a.side) continue;
        if (Match.state == MState::Serving && a.idx != Match.serverIdx) continue;
        Sim.stats.tunnelChecks++;
        auto h = sweepPaddle(a, *a.swing, ta, tb, before.p, b.p);
        if (h && (!hit || h->t < hit->t)) { hit = h; who = &a; }
      }
    }
    if (hit && (evs.empty() || hit->f <= evs[0].f + 1e-9)) {
      V3 pAfter = b.p; auto fz = b.freeze;
      b = before; b.freeze = fz;
      b.p = vlerp(before.p, pAfter, hit->f);
      applyHit(*who, *hit);
      continue;
    }
    for (const auto& e : evs) {
      Event be = ev("ball"); be.n["kind"] = int(e.type); be.n["f"] = e.f; be.n["x"] = e.x; be.n["y"] = e.y; be.n["z"] = e.z; be.n["impact"] = e.impact; emit(be);
      rulesOnBall(e);
    }
    bodyCollide(b);
  }
}

// ---------- signature moves
constexpr double SUPER_SPEED = 30, SUPER_NET_GAP = 0.1;
struct LaserShot { V3 v; Laser laser; };
static LaserShot sigLaser(const V3& from, XZ t, double s) {
  V3 tgt(t.x, BALL_R, t.z); double D = std::hypot(tgt.x - from.x, tgt.z - from.z), T = std::max(0.12, D / SUPER_SPEED);
  double fN = std::abs(from.z) / std::max(1e-3, std::abs(from.z) + std::abs(tgt.z)), xN = from.x + (tgt.x - from.x) * fN;
  double need = netTopAt(xN) + BALL_R + SUPER_NET_GAP, yLine = from.y + (tgt.y - from.y) * fN;
  double vx = (tgt.x - from.x) / T, vz = (tgt.z - from.z) / T;
  if (jsSign(from.z) == s || yLine >= need) return {V3(vx, (tgt.y - from.y) / T, vz), Laser{s, 0, 0}};
  double tN = std::max(0.006, fN * T), t2 = std::max(0.05, T - tN), vy = (need - from.y) / tN;
  return {V3(vx, vy, vz), Laser{s, 0, std::max(0.0, 2 * (need - BALL_R + vy * t2) / (t2 * (t2 + SUB_DT)))}};
}
static void sigShot(Athlete& a, ShotResult& shot, const V3& from, XZ target, const std::string& id) {
  double s = a.side == 0 ? -1 : 1; XZ tg = shot.target ? *shot.target : target;
  auto spinV = [&](XZ t, double mag) { V3 f = vnorm(V3(t.x - from.x, 0, t.z - from.z)); return vscale(V3(f.z, 0, -f.x), mag); };
  auto dist = [&](XZ t) { return std::hypot(t.x - from.x, t.z - from.z); };
  XZ t = tg; std::optional<Shot> sol;
  auto deep = [&]() { return XZ{clamp(tg.x, -HW + 0.45, HW - 0.45), s * clamp(std::abs(tg.z) + 1.5, KITCHEN + 2.4, HL - 0.6)}; };
  if (id == "super") {
    t = {clamp(tg.x, -HW + 0.45, HW - 0.45), s * clamp(std::abs(tg.z), KITCHEN + 0.8, HL - 0.45)};
    LaserShot L = sigLaser(from, t, s);
    shot.v = L.v; shot.w = V3(); shot.target = t; shot.laser = L.laser;
  } else if (id == "thunder") {
    if (from.y > 1.25 * BODY_S) { t = {clamp(tg.x, -HW + 0.4, HW - 0.4), s * clamp(std::abs(tg.z), KITCHEN + 0.9, HL - 1.2)}; sol = solveShot(from, t.x, t.z, clamp(dist(t) / 27, 0.25, 0.55), spinV(t, 90), 0.03); }
    else { t = deep(); sol = solveShot(from, t.x, t.z, clamp(dist(t) / 21, 0.34, 0.7), spinV(t, 140), 0.05); }
  } else if (id == "feather") { t = {clamp(tg.x, -HW + 0.5, HW - 0.5), s * 0.75}; sol = solveShot(from, t.x, t.z, 1.3, spinV(t, -45), 0.22); }
  else if (id == "moon") { t = {clamp(tg.x, -HW + 0.5, HW - 0.5), s * (HL - 0.45)}; sol = solveShot(from, t.x, t.z, 2.3, spinV(t, 25), 1.6); }
  else if (id == "banana") {
    double side = jsSign(tg.x ? tg.x : 1); V3 w = vadd(shot.w, V3(0, -side * 432, 0));
    sol = solveShot(from, t.x, t.z, 0.95, w, 0.1); shot.curveDir = V3(side, 0, 0); shot.curve = side;
  }
  if (sol) { shot.v = sol->v; shot.w = sol->w; shot.target = t; }
  shot.sig = id; shot.power = 1;
}

void applyHit(Athlete& a, const PaddleHit& hit, bool) {
  Swing& sw = *a.swing; Ball& b = Sim.ball;
  sw.hitDone = true;
  V3 from = b.p;
  bool isAI = Sim.ctrl[a.idx] == "ai";
  XZ target = !isAI ? clampAim(a, Sim.inputs[a.idx].aim, sw.type == Stroke::Serve, Match.serverX)
                    : sw.aimTarget ? *sw.aimTarget : sw.aiTarget ? *sw.aiTarget : XZ{0, HL / 2};
  Skill skill = !isAI ? Skill{1, 1, true} : Skill{D().scatter, D().power, false};
  ShotResult shot = contactShot(a, sw, hit, from, target, skill);
  bool kitchenVolley = false;   // BATTLE.on is false (owner, v2.4.1): no battle shots
  if (!kitchenVolley && Battle.active) battleReset();
  std::string sigId = a.sigArmed && a.sig >= 1 && !kitchenVolley && sw.type != Stroke::Serve && !hit.edge && sigOf(a) != "freeze" ? sigOf(a) : "";
  if (!sigId.empty()) { sigShot(a, shot, from, target, sigId); a.sig = 0; a.sigArmed = false; }
  else if (Match.state == MState::Rally || Match.state == MState::Serving) {
    double g = isAI ? D().sigGain : 1;
    if (!isAI) { if (!hit.edge && shot.qT >= 0.6) a.sig = std::min(1.0, a.sig + SIG_GAIN.hit); }
    else if (!hit.edge && shot.qT >= 0.75 && shot.sweet >= 0.7) a.sig = std::min(1.0, a.sig + SIG_GAIN.perfect * g);
    else if (!hit.edge && shot.qT >= 0.45) a.sig = std::min(1.0, a.sig + SIG_GAIN.good * g);
  }
  b.v = shot.v; b.w = shot.w; b.rolling = false; b.hitCd = BALL_HIT_CD; b.netCd = 0; b.laser = shot.laser;
  sw.contact = Swing::Contact{hit.t, from, hit.lx, hit.ly};
  Sim.lastContact = LastContact{a.side, from, hit.t, hit.faceSide, shot};
  Sim.stats.hits++;
  bool legal = rulesOnHit(a, shot);
  Event e = ev("hit"); e.n["side"] = a.side; e.n["idx"] = a.idx; e.n["legal"] = legal; e.n["power"] = shot.power; e.n["qT"] = shot.qT;
  e.s["stroke"] = strokeName(shot.type); emit(e);
  if (!shot.sig.empty()) { Event s2 = ev("sig"); s2.n["side"] = a.side; s2.n["idx"] = a.idx; s2.s["id"] = shot.sig; emit(s2); }
}

}  // namespace pickle
