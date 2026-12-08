// PickleCore: port of src/core/ai.js. The AI plays by the same physics as a player: it predicts the ball, runs to a
// spot where the ball passes at a comfortable height and swings so its paddle meets it (same swept hit test).
// Random draws happen in exactly the JavaScript's order (short-circuit conditions included).
#include <algorithm>
#include <cmath>
#include <limits>
#include "pickle/sim.h"

namespace pickle {

namespace {
std::vector<AIState> AIS;
double ownSign(const Athlete& a) { return a.side == 0 ? 1 : -1; }
const DiffLevel& D() { return diffById(Sim.cfg.diff); }
Event ev(const char* type) { Event e; e.type = type; return e; }
constexpr double PI = 3.14159265358979323846;
}  // namespace

AIState& aiS(const Athlete& a) {
  if ((int)AIS.size() <= a.idx) AIS.resize(a.idx + 1);
  return AIS[a.idx];
}
void aiReset() { AIS.clear(); }

static XZ aiServeTarget(const Athlete& a) {
  double sgn = -jsSign(Match.serverX); const DiffLevel& d = D();
  double x = sgn * rand(0.5, HW - 0.5);
  double z = -ownSign(a) * rand(KITCHEN + 1.2, HL - 0.6 - (1 - d.power) * 0.8);
  return {x, z};
}
static Mods aiShotMods(const Athlete& a, const DiffLevel& d) {
  const AIState& AI = aiS(a); const auto& p = AI.plan; double h = p ? p->pt.y : 0.8;
  double high = clamp((h - 0.95 * BODY_S) / 0.5, 0, 1);
  bool nearNet = p ? std::abs(p->pt.z) < KITCHEN + 2 : false, low = h < 0.55 * BODY_S;
  double want = d.attack * (0.15 + 0.85 * high) * (1 + d.iq * (nearNet && high > 0.3 ? 1.2 : 0)) * (low && d.iq > 0.5 ? 0.4 : 1);
  Mods m; m.power = random01() < want;
  m.curve = random01() < d.curve ? (random01() < 0.5 ? -1 : 1) : 0;
  return m;
}
static XZ aiRallyTarget(const Athlete& a, const Athlete& opp, const Mods& mods) {
  const DiffLevel& d = D(); double tz = -ownSign(a), oz = std::abs(opp.pos.z);
  bool oppAtNet = oz < KITCHEN + 1.3, aiAtNet = std::abs(a.pos.z) < KITCHEN + 1.1;
  double iq = d.iq; bool smart = random01() < iq;
  double ox = opp.pos.x; if (ox == 0) ox = random01() < 0.5 ? 1 : -1;
  double open = -jsSign(ox);
  double moving = std::abs(opp.vel.x) > 1.2 ? jsSign(opp.vel.x) : 0;
  if (smart && !isDoubles()) {
    if (mods.power) {
      if (oppAtNet) { double x = clamp(opp.pos.x + rand(-0.25, 0.25), -HW + 0.45, HW - 0.45); double z = tz * clamp(oz + rand(0.2, 0.9), 1.2, HL - 0.6); return {x, z}; }
      double sx = moving && random01() < 0.5 ? -moving : open; double x = sx * rand(1.6, std::min(HW - 0.45, d.spread + 0.2));
      double z = tz * rand(HL - 2.2, HL - 0.6); return {x, z};
    }
    if (!aiAtNet && oppAtNet && random01() < 0.55) { double x = clamp(opp.pos.x * 0.3 + rand(-0.8, 0.8), -HW + 0.6, HW - 0.6); double z = tz * rand(1.0, KITCHEN - 0.3); return {x, z}; }
    if (aiAtNet && oppAtNet && random01() < d.dink) { double x = open * rand(0.9, HW - 0.55); double z = tz * rand(0.9, KITCHEN - 0.25); return {x, z}; }
    bool wide = std::abs(opp.pos.x) > 1.2;
    if ((aiAtNet || wide) && random01() < (wide ? 0.6 : 0.45)) { double x = open * rand(1.7, HW - 0.4); double z = tz * rand(KITCHEN + 0.3, KITCHEN + 1.6); return {x, z}; }
    double sx = moving && random01() < 0.45 ? -moving : open;
    double x = sx * rand(std::min(1.3, d.spread * 0.7), std::min(HW - 0.45, d.spread + 0.2)); double z = tz * rand(HL - 2.0, HL - 0.7);
    return {x, z};
  }
  if (mods.power) {
    if (random01() < 0.5) { double x = clamp(opp.pos.x + rand(-0.4, 0.4), -HW + 0.4, HW - 0.4); double z = tz * clamp(oz + rand(-1.2, -0.2), 1.0, HL - 0.5); return {x, z}; }
    double x = -jsSign(opp.pos.x ? opp.pos.x : 1) * rand(std::min(1.4, d.spread * 0.75), std::max(d.spread, 1.6)); double z = tz * rand(KITCHEN + 1.0, HL - 0.8);
    return {x, z};
  }
  if (aiAtNet && random01() < d.dink * (oppAtNet ? 1 : 0.4)) { double x = rand(-HW + 0.6, HW - 0.6); double z = tz * rand(0.6, KITCHEN - 0.3); return {x, z}; }
  double x = rand(-d.spread, d.spread);
  if (isDoubles()) { double r0 = rand(-0.6, 0.6); x = r0 * (random01() < 0.5 ? 1 : d.spread); }
  else if (random01() < d.netRush) x = -jsSign(opp.pos.x ? opp.pos.x : 1) * rand(std::min(1.0, d.spread * 0.6), d.spread);
  return {x, tz * rand(KITCHEN + 1.3, HL - 0.7)};
}

static double aiOppContactX(const Athlete& a) {
  AIState& AI = aiS(a);
  if (AI.ocShot == Match.shots && AI.ocX) return *AI.ocX;
  const Athlete& opp = *oppOf(a); Path pred = predictPath(Sim.ball, 2.4, 1.0 / 120, 2);
  double x = Sim.ball.p.x, best = 1e9;
  for (const auto& p : pred.pts) {
    if (jsSign(p.z) != jsSign(opp.pos.z ? opp.pos.z : -ownSign(a)) || p.y < 0.2 || p.y > 1.5) continue;
    double c = std::abs(std::abs(p.z) - std::abs(opp.pos.z)) + (p.nb >= 2 ? 9 : 0);
    if (c < best) { best = c; x = p.x; }
  }
  AI.ocShot = Match.shots; AI.ocX = clamp(x, -HW - 0.5, HW + 0.5);
  return *AI.ocX;
}
static XZ aiBase(const Athlete& a) {
  const DiffLevel& d = D(); const AIState& AI = aiS(a); double own = ownSign(a);
  if (Match.state != MState::Rally) return {a.pos.x, a.pos.z};
  double z = own * (HL - 0.4);
  const Athlete& opp = *oppOf(a); bool oppUp = std::abs(opp.pos.z) < KITCHEN + 1.5;
  if (Match.state == MState::Rally && Match.shots >= 2) z = own * (AI.rush || oppUp ? KITCHEN + 0.35 : HL - 0.9);
  const Athlete* pa = isDoubles() ? partnerOf(a) : nullptr;
  if (pa) { double hx = a.pos.x >= pa->pos.x ? 1 : -1; return {clamp(hx * 1.35 + Sim.ball.p.x * 0.25, -HW + 0.4, HW - 0.4), z}; }
  bool out = Match.lastHitter == a.side; double bx = out ? lerp(Sim.ball.p.x, aiOppContactX(a), d.iq) : Sim.ball.p.x;
  return {clamp(bx * (std::abs(z) < KITCHEN + 1 ? 0.36 : 0.46), -HW + 0.5, HW - 0.5), z};
}

static std::optional<Swing> aiSwing(const Athlete& a, double t, const AIPlan& plan, XZ aim, const Mods& mods) {
  double tRel = plan.tHit - t;
  if (!(tRel > 0.05 && tRel < 0.7)) return std::nullopt;
  Path pred = predictPath(Sim.ball, tRel + 0.05, 1.0 / 480, 3);
  const PathPt* pt = nullptr; for (const auto& q : pred.pts) { pt = &q; if (q.t >= tRel) break; }
  if (!pt || Match.bounces + pt->nb >= 2) return std::nullopt;
  V3 body = bodyAt(a, t), r = rightOf(a); double dx = pt->x - body.x, dz = pt->z - body.z, hd = std::hypot(dx, dz);
  bool volley = Match.bounces + pt->nb == 0 && !Sim.ball.rolling;
  const DiffLevel& d = D();
  if (hd > REACH * d.lunge && canDiveTo(a, body, *pt, hd, volley) && diveClear(a, body, *pt, volley, pred) && random01() < d.dive) {
    V3 C(pt->x, std::max(pt->y, 0.15), pt->z);
    Swing sw = makeSwing(a, t, volley ? Stroke::Volley : Stroke::Ground, dx * r.x + dz * r.z >= -0.08 ? 1 : -1, C, body, aim, volley, tRel, tRel - DIVE.tc);
    sw.mods = mods; sw.mods.power = false;
    sw.dive = makeDive(a, t, body, C, sw.tc, volley);
    return sw;
  }
  if (hd > REACH * d.lunge || pt->y < 0.18 || pt->y > MAX_Y) return std::nullopt;
  V3 C(pt->x, std::max(pt->y, 0.22), pt->z);
  int side = dx * r.x + dz * r.z >= -0.08 ? 1 : -1;
  Stroke type = C.y > OVERHEAD_Y ? Stroke::Overhead : volley ? Stroke::Volley : Stroke::Ground;
  if (type == Stroke::Ground && !mods.power && std::abs(body.z) < KITCHEN + 1.0 && std::abs(aim.z) < KITCHEN + 0.5 && C.y < 1.1 * BODY_S) type = Stroke::Dink;
  Swing sw = makeSwing(a, t, type, side, C, body, aim, volley, tRel, tRel - strokeDef(type).tc);
  sw.mods = mods;
  return sw;
}

static void aiPlan(Athlete& a, const DiffLevel& d) {
  const Ball& ball = Sim.ball; double t = Sim.t; AIState& AI = aiS(a); double own = ownSign(a);
  Path pred = predictPath(ball, 2.6, 1.0 / 240, 3);
  bool mustBounce = Match.shots <= 2;
  if (pred.net) { AI.plan = AIPlan{}; AI.plan->leave = true; return; }
  if (Match.bounces == 0 && !pred.bounces.empty() && pred.bounces[0].z * own > 0) {
    const BouncePt& fb = pred.bounces[0]; Call c = courtCall(fb.x, fb.z, a.side);
    if (!c.in && -c.margin > d.judge * rand(0.5, 1.5)) { AI.plan = AIPlan{}; AI.plan->leave = true; return; }
  }
  V3 f = fwdOf(a), r = rightOf(a);
  struct Ch { PathPt pt; XZ stand; int side; };
  std::optional<Ch> best, fallback; double bc = 1e9, fb2 = 1e9;
  for (size_t i = 0; i < pred.pts.size(); i += 3) {
    const PathPt& pt = pred.pts[i];
    if (pt.z * own < 0.3 || pt.t < 0.12) continue;
    int nb = Match.bounces + pt.nb;
    if (nb >= 2) break;
    if (mustBounce && nb == 0) continue;
    if (pt.y < 0.22 || pt.y > (d.netRush > 0.5 ? MAX_Y * 0.96 : std::max(OVERHEAD_Y, COMFY_Y))) continue;
    for (int side : {1, -1}) {
      XZ stand{pt.x - r.x * side * 0.72 * BODY_W - f.x * 0.3, pt.z - r.z * side * 0.72 * BODY_W - f.z * 0.3};
      if (nb == 0 && std::abs(stand.z) - FOOT_R <= KITCHEN + 0.15) continue;
      double dist = std::hypot(stand.x - a.pos.x, stand.z - a.pos.z);
      double need = dist > 0.05 ? dist / d.speed + d.speed / (2 * P_ACCEL) + 0.06 : 0;
      double avail = pt.t - 0.05;
      double cost = pt.t * 0.35 + std::abs(pt.y - 0.85 * BODY_S) * 0.8 + (side < 0 ? 0.12 : 0) + (nb == 0 ? 0.25 - d.netRush * 0.3 : 0);
      double slack = (d.lunge - 0.98) * REACH / d.speed;
      if (need <= avail + slack) { if (cost < bc) { bc = cost; best = Ch{pt, stand, side}; } }
      else if (need - avail < fb2) { fb2 = need - avail; fallback = Ch{pt, stand, side}; }
    }
  }
  std::optional<Ch> ch = best ? best : fallback;
  if (!ch) { AI.plan.reset(); return; }
  Stroke type = ch->pt.y > OVERHEAD_Y ? Stroke::Overhead : (Match.bounces + ch->pt.nb == 0 ? Stroke::Volley : Stroke::Ground);
  double lead = !best && type != Stroke::Overhead && d.dive ? DIVE.tc : strokeDef(type).tc;
  AIPlan P; P.leave = false; P.pt = ch->pt; P.stand = ch->stand; P.tHit = t + ch->pt.t;
  P.swingAt = std::min(t + ch->pt.t - lead + AI.noise, t + ch->pt.t - 0.07); P.late = !best;
  AI.plan = P;
  if (!best && a.sig >= 1 && sigOf(a) == "freeze" && AI.frzShot != Match.shots) {
    AI.frzShot = Match.shots;
    if (random01() < std::min(1.0, d.sigUse * 1.6) && sigFreeze(a)) { AI.plan.reset(); AI.replanAt = t; return; }
  }
  if (AI.plan->swingAt < t) AI.plan->swingAt = t;
}

XZ aiUpdate(Athlete& a, Athlete& opp, double dt) {
  double t = Sim.t; const DiffLevel& d = D(); AIState& AI = aiS(a);
  std::optional<XZ> goal;
  if (Match.state == MState::Serve) {
    AI.shotId = -1; AI.plan.reset();
    AI.lastGoal = XZ{a.pos.x, a.pos.z};
    AI.rush = random01() < (d.netRush >= 1 ? 1 : d.netRush);
    if (Match.serverIdx == a.idx && (Match.timer -= dt) <= 0) {
      XZ tgt = aiServeTarget(a); Mods m; m.power = random01() < d.attack * 0.3; m.curve = 0;
      startServe(a, tgt, &m);
    }
    return {a.pos.x, a.pos.z};
  }
  bool incoming = Match.state == MState::Rally && Match.lastHitter == 1 - a.side && (!isDoubles() || teamTaker(a.side) == a.idx);
  if (incoming) {
    if (AI.shotId != Match.shots) {   // a new incoming shot: this shot's reaction delay and execution noise
      AI.shotId = Match.shots; AI.plan.reset();
      AI.reactAt = t + std::max(0.15, d.react + gauss() * 0.03); AI.replanAt = AI.reactAt;
      AI.whiff = random01() < d.miss;
      AI.noise = gauss() * d.timing * 2.5;
      AI.mistime = gauss() * d.mistime;
      AI.offHit = random01() < d.mishit ? rand(0.35, 0.65) : 0; AI.offAng = rand(0, PI * 2);
      if (Sim.ball.laser && random01() < d.superMiss) AI.whiff = true;
    }
    if (t < AI.reactAt) return AI.lastGoal ? *AI.lastGoal : XZ{a.pos.x, a.pos.z};
    bool committed = AI.plan && !AI.plan->leave && AI.plan->swingAt - t < 0.15;
    if (t >= AI.replanAt && !committed && !(a.swing && !swingOver(a.swing, t))) { aiPlan(a, d); AI.replanAt = t + 0.08; }
    if (AI.plan && !AI.plan->leave) {
      goal = AI.plan->stand;
      if (t >= AI.plan->swingAt && (!a.swing || swingOver(a.swing, t) || a.swing->hitDone) && a.swingCd <= 0) {
        Mods mods = aiShotMods(a, d);
        XZ tg = aiRallyTarget(a, opp, mods);
        if (a.sig >= 1 && !a.sigArmed && sigOf(a) != "freeze" && random01() < d.sigUse) a.sigArmed = true;
        auto s = aiSwing(a, t, *AI.plan, tg, mods);
        a.swing = s ? *s : planSwing(a, t, Sim.ball, tg, Match.bounces, &mods, nullptr);
        a.swing->aiTarget = tg;
        if (a.swing->dive) a.dive = a.swing->dive;
        if (a.swing->type != Stroke::Overhead && std::abs(a.pos.z) <= BATTLE.zone && std::abs(opp.pos.z) <= BATTLE.zone) {
          bool inBattle = Battle.active && Battle.by == 1 - a.side;
          if (inBattle && Battle.aiReturns >= Battle.aiLimit) { if (random01() < 0.5) AI.whiff = true; else a.swing->battleGrade = "bad"; }
          else a.swing->battleGrade = random01() < (d.battlePerfect ? d.battlePerfect : 0.4) ? "perfect" : "good";
        }
        if (AI.whiff) { double sgn = random01() < 0.5 ? -1 : 1; a.swing->C.x += sgn * 0.5; a.swing->C.y += 0.25; a.swing->pressErr = 0.3; }
        else {
          a.swing->pressErr = a.swing->pressErr + AI.mistime;
          if (AI.offHit) { V3 rr = rightOf(a); double m = AI.offHit * a.dims.a; a.swing->C.x += rr.x * m * std::cos(AI.offAng); a.swing->C.z += rr.z * m * std::cos(AI.offAng); a.swing->C.y += m * std::sin(AI.offAng); }
        }
        a.swingCd = 0.4;
        Event e = ev("swing"); e.n["side"] = a.side; e.n["idx"] = a.idx; e.s["stroke"] = strokeName(a.swing->type); e.n["dive"] = a.dive.has_value(); emit(e);
        AI.plan->swingAt = std::numeric_limits<double>::infinity();
      }
    } else if (AI.plan && AI.plan->leave) goal = XZ{a.pos.x, a.pos.z};
  } else AI.plan.reset();
  AI.lastGoal = goal ? *goal : aiBase(a);
  return *AI.lastGoal;
}

}  // namespace pickle
