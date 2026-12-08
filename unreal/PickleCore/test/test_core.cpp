// Replays the cases written by test/js_reference.js through PickleCore and compares every number.
// Build + run:  unreal/PickleCore/test/run.sh
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>
#include "pickle/sim.h"

using namespace pickle;

static int fails = 0, checks = 0;
static double worst = 0;
static bool near(double a, double b) {   // the two sides may differ in the last bits (std::hypot vs Math.hypot)
  if (a == b) return true;
  double d = std::abs(a - b), m = std::max({1.0, std::abs(a), std::abs(b)});
  worst = std::max(worst, d / m);
  return d <= 1e-7 * m;
}
static void cmp(const std::string& name, int lineNo, const std::vector<double>& got, const std::vector<double>& want) {
  checks++;
  if (got.size() != want.size()) {
    if (fails++ < 10) std::printf("FAIL line %d %s: %zu numbers, expected %zu\n", lineNo, name.c_str(), got.size(), want.size());
    return;
  }
  for (size_t i = 0; i < got.size(); i++) if (!near(got[i], want[i])) {
    if (fails++ < 10) std::printf("FAIL line %d %s: #%zu = %.17g, expected %.17g\n", lineNo, name.c_str(), i, got[i], want[i]);
    return;
  }
}

// REMOTE: the scripted online guest (same as js_reference.js remoteBot)
struct RBot { int j; double lag; long tick = 0; double serveAt = -1; int shot = -1; std::optional<XZ> p; XZ v{0, 0}; struct Plan { double t, x, z; }; std::optional<Plan> plan; bool pressed = false; };
static void remoteBot(RBot& B) {
  int j = B.j; Athlete& a = Sim.players[j]; Input& inp = Sim.inputs[j]; double sgn = a.side == 0 ? 1 : -1; MState st = Match.state;
  if (st == MState::Serve || st == MState::Point || st == MState::Over) {
    inp.pos.reset(); B.p.reset(); B.shot = -1;
    if (st == MState::Serve && Match.serverIdx == j) {
      if (B.serveAt < 0) B.serveAt = Sim.t + 0.8;
      if (Sim.t >= B.serveAt) { inp.aim = {-jsSign(a.pos.x != 0 ? a.pos.x : 1) * 1.6, -sgn * 4.8}; inp.swing = true; inp.swingT.reset(); B.serveAt = -1; }
    } else B.serveAt = -1;
    return;
  }
  if (!B.p) B.p = XZ{a.pos.x, a.pos.z};
  double gx = B.p->x, gz = B.p->z;
  if (Match.lastHitter != a.side && Match.lastHitter >= 0 && Sim.ball.active) {
    if (B.shot != Match.shots) {
      B.shot = Match.shots; B.plan.reset(); B.pressed = false;
      Path path = predictPath(Sim.ball, 3); int need = st == MState::Serving || Match.shots <= 1 ? 1 : 0;
      for (auto& q : path.pts) if (q.z * sgn > 0.3 && q.nb >= need && q.y > 0.4 && q.y < 1.4) { B.plan = RBot::Plan{Sim.t + q.t, q.x, q.z}; break; }
    }
    if (B.plan) {
      gx = B.plan->x - sgn * 0.45; gz = B.plan->z + sgn * 0.35;
      if (!B.pressed && Sim.t >= B.plan->t - 0.3 + B.lag) {
        B.pressed = true; inp.swing = true; inp.swingT = B.plan->t - 0.3;
        int m3 = B.shot % 3; inp.aim = {(m3 - 1) * 1.8, -sgn * 5};
      }
    }
  }
  double dx = gx - B.p->x, dz = gz - B.p->z, dl = std::hypot(dx, dz), sp = std::min(4.2, dl / TICK);
  B.v = dl > 1e-9 ? XZ{dx / dl * sp, dz / dl * sp} : XZ{0, 0};
  B.p = XZ{B.p->x + B.v.x * TICK, B.p->z + B.v.z * TICK};
  if (B.tick % 4 == 0) { inp.pos = *B.p; inp.vel = B.v; inp.posT = Sim.t; }
  B.tick++;
}

int main(int argc, char** argv) {
  if (argc < 2) { std::printf("usage: test_core <reference file>\n"); return 2; }
  std::ifstream in(argv[1]); std::string ln; int lineNo = 0;
  std::vector<Box> boxes;
  while (std::getline(in, ln)) {
    lineNo++;
    auto bar = ln.find('|'); if (bar == std::string::npos) continue;
    std::istringstream a(ln.substr(0, bar)), r(ln.substr(bar + 1));
    std::string kind; a >> kind;
    std::vector<double> I, want; double v;
    while (a >> v) I.push_back(v);
    while (r >> v) want.push_back(v);
    std::vector<double> got;
    if (kind == "RNG") {
      Rng q; q.seed((uint32_t)I[0]); for (int i = 0; i < 5; i++) got.push_back(q.next());
    } else if (kind == "ARENA") {
      boxes.clear();
      for (int i = 0; i < (int)I[0]; i++) { const double* p = &I[1 + i * 6]; boxes.push_back({V3(p[0], p[1], p[2]), V3(p[3], p[4], p[5])}); }
      continue;
    } else if (kind == "FLIGHT" || kind == "LASER") {
      setArenaColliders(I[0] ? boxes : std::vector<Box>{});
      setWeather(I[1], I[2], I[3]);
      Ball b = makeBall();
      if (I[4]) b.laser = Laser{I[5], I[6], I[7]};
      b.p = V3(I[8], I[9], I[10]); b.v = V3(I[11], I[12], I[13]); b.w = V3(I[14], I[15], I[16]);
      int steps = (int)I[17]; std::vector<BallEvent> ev; std::vector<double> all;
      for (int i = 0; i < steps; i++) {
        ev.clear(); ballSubstep(b, SUB_DT, ev);
        for (const auto& e : ev) all.insert(all.end(), {double(i), double(int(e.type)), e.f, e.x, e.y, e.z, e.impact});
      }
      got = {b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, double(b.rolling), b.laser ? 1.0 : 0.0, double(all.size() / 7)};
      got.insert(got.end(), all.begin(), all.end());
    } else if (kind == "PATH") {
      setArenaColliders({}); setWeather(0, 0, 0);
      Ball b = makeBall(); b.p = V3(I[0], I[1], I[2]); b.v = V3(I[3], I[4], I[5]); b.w = V3(I[6], I[7], I[8]);
      Path P = predictPath(b, I[9]);
      const PathPt& last = P.pts.back();
      got = {double(P.pts.size()), last.t, last.x, last.y, last.z, double(P.bounces.size())};
      for (auto& q : P.bounces) got.insert(got.end(), {q.t, q.x, q.z});
      if (P.net) got.insert(got.end(), {1, P.net->t, P.net->x, P.net->y}); else got.push_back(0);
    } else if (kind == "SOLVE") {
      setWeather(I[0], I[1], 0);
      Shot s = solveShot(V3(I[2], I[3], I[4]), I[5], I[6], I[7], V3(I[8], I[9], I[10]), I[11]);
      got = {s.v.x, s.v.y, s.v.z, s.tLand, std::isinf(s.netClear) ? 1e300 : s.netClear, s.err};
    } else if (kind == "SWING") {
      setWeather(0, 0, 0); setArenaColliders({});
      static const char* SH[3] = {"round", "elongated", "wide"};
      Look look; look.paddleShape = SH[(int)I[0]]; look.height = I[1];
      Athlete a = makeAthlete(0, look, 0);
      a.pos = V3(I[2], 0, I[3]); a.prev = a.pos;
      Ball b = makeBall(); b.p = V3(I[4], I[5], I[6]); b.v = V3(I[7], I[8], I[9]); b.w = V3(I[10], I[11], I[12]);
      b.rolling = I[25] != 0; b.netCd = I[26];
      int bounces = (int)I[13]; XZ aim{I[14], I[15]};
      ContactOpts opts; opts.dive = I[16] != 0; opts.rules = ContactRules{I[17] != 0};
      Mods mods; mods.power = I[18] != 0; mods.curve = I[19]; if (I[20] >= 0) mods.charge = I[20];
      Skill skill{I[22], I[23], I[21] != 0};
      rng().seed((uint32_t)I[24]);
      Clock.tickStart = 0; Clock.span = 0;
      Swing sw = planSwing(a, 0, b, aim, bounces, &mods, &opts);
      a.swing = sw;
      got = {double(int(sw.type)), double(sw.side), sw.C.x, sw.C.y, sw.C.z, sw.tw, sw.tc, sw.tEnd, sw.pressErr, sw.liftK, double(sw.mods.power), sw.dive ? 1.0 : 0.0};
      if (sw.dive) { const Dive& d = *sw.dive; got.insert(got.end(), {d.ts, d.tB, d.tl, d.tu, d.tDone, d.x1, d.z1, d.x2, d.z2, double(d.side)}); }
      for (double t : {sw.t0 + 0.01, sw.tw, (sw.tw + sw.tc) / 2, sw.tc, sw.tEnd, sw.tEnd + 0.15, sw.tEnd + 0.4}) {
        Frame P = paddlePose(a, t); got.insert(got.end(), {P.P.x, P.P.y, P.P.z, P.n.x, P.n.y, P.n.z, P.tip.x, P.tip.y, P.tip.z});
      }
      std::optional<PaddleHit> hit; double t = 0; std::vector<BallEvent> ev;
      for (int k = 0; k < 600 && !hit; k++) {
        V3 p0 = b.p; ev.clear(); ballSubstep(b, SUB_DT, ev);
        hit = sweepPaddle(a, sw, t, t + SUB_DT, p0, b.p); t += SUB_DT;
        if (hit) {
          V3 from = vlerp(p0, b.p, hit->f);
          got.insert(got.end(), {1, double(k), hit->t, hit->f, hit->lx, hit->ly, double(hit->faceSide), hit->rim, double(hit->edge)});
          ShotResult s = contactShot(a, sw, *hit, from, aim, skill);
          got.insert(got.end(), {s.dtc, s.qT, s.sweet, s.power, s.v.x, s.v.y, s.v.z, s.w.x, s.w.y, s.w.z, s.target ? 1.0 : 0.0});
          if (s.target) got.insert(got.end(), {s.target->x, s.target->z});
          double zone = s.serveZone == "weak" ? 1 : s.serveZone == "perfect" ? 2 : s.serveZone == "full" ? 3 : 0;
          got.insert(got.end(), {zone, s.dive ? 1.0 : 0.0});
        }
      }
      if (!hit) got.push_back(0);
      got.push_back(random01());
    } else if (kind == "MATCH") {
      static const char* DF[4] = {"easy", "medium", "hard", "legend"};
      static const char* SH[3] = {"round", "elongated", "wide"};
      static const char* SG[6] = {"super", "freeze", "feather", "thunder", "moon", "banana"};
      static const char* ET[12] = {"hit", "swing", "ball", "rallyEnd", "serveSetup", "in", "netcord", "bodyhit", "emote", "sig", "gameStart", "gameOver"};
      int n = (int)I[4];
      Cfg cfg; cfg.diff = DF[(int)I[1]]; cfg.target = (int)I[2]; cfg.bestOf = (int)I[3];
      cfg.weather = {I[5], I[6], I[7]}; cfg.mini = I[8] != 0; cfg.rally = I[9] != 0;
      std::vector<Look> looks;
      for (int k = 0; k < n; k++) { Look L; L.paddleShape = SH[(int)I[10 + k * 3]]; L.height = I[11 + k * 3]; L.sig = SG[(int)I[12 + k * 3]]; looks.push_back(L); }
      rng().seed((uint32_t)I[0]);
      setArenaColliders({});
      simInit(cfg, looks, std::vector<std::string>(n, "ai"));
      for (auto& a : Sim.players) a.sig = 0.98;
      std::vector<double> counts(12, 0); long ticks = 0, rallies = 0; double rallyT = 0, winHash = 0;
      while (Match.state != MState::Over && ticks < 120 * 900) {
        simTick(); ticks++;
        for (const auto& e : Sim.events) {
          for (int k = 0; k < 12; k++) if (e.type == ET[k]) counts[k]++;
          if (e.type == "rallyEnd") { rallies++; rallyT += Sim.t; winHash = std::fmod(winHash * 3 + e.num("winner") + 1, 1000000007.0); }
        }
        Sim.events.clear();
      }
      got = {double(ticks), Sim.t, double(Match.score[0]), double(Match.score[1]), double(Match.games[0]), double(Match.games[1]),
             double(Sim.stats.hits), double(rallies), rallyT, winHash};
      got.insert(got.end(), counts.begin(), counts.end());
      got.insert(got.end(), {Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z});
      for (auto& a : Sim.players) got.insert(got.end(), {a.pos.x, a.pos.z, a.sig});
    } else if (kind == "REMOTE") {
      static const char* DF[4] = {"easy", "medium", "hard", "legend"};
      static const char* SH[3] = {"round", "elongated", "wide"};
      static const char* SG[6] = {"super", "freeze", "feather", "thunder", "moon", "banana"};
      static const char* ET[12] = {"hit", "swing", "ball", "rallyEnd", "serveSetup", "in", "netcord", "bodyhit", "emote", "sig", "gameStart", "gameOver"};
      int n = (int)I[3], nr = (int)I[4];
      std::vector<int> remote; for (int r = 0; r < nr; r++) remote.push_back((int)I[5 + r]);
      std::vector<double> lags(I.begin() + 5 + nr, I.begin() + 5 + 2 * nr);
      const double* L0 = &I[5 + 2 * nr];
      Cfg cfg; cfg.diff = DF[(int)I[1]]; cfg.target = (int)I[2]; cfg.bestOf = 1;
      std::vector<Look> looks; std::vector<std::string> ctrl;
      for (int k = 0; k < n; k++) {
        Look L; L.paddleShape = SH[(int)L0[k * 3]]; L.height = L0[k * 3 + 1]; L.sig = SG[(int)L0[k * 3 + 2]]; looks.push_back(L);
        ctrl.push_back(std::find(remote.begin(), remote.end(), k) != remote.end() ? "remote" : "ai");
      }
      rng().seed((uint32_t)I[0]);
      setArenaColliders({});
      simInit(cfg, looks, ctrl);
      std::vector<RBot> bots; for (int r = 0; r < nr; r++) { RBot B; B.j = remote[r]; B.lag = lags[r]; bots.push_back(B); }
      Sim.lagOf.assign(n, std::nullopt); Sim.remoteLag = 0;
      for (auto& B : bots) { Sim.lagOf[B.j] = B.lag; Sim.remoteLag = std::max(Sim.remoteLag, B.lag); }
      std::vector<double> counts(12, 0); long ticks = 0, rallies = 0, pends = 0, rhits = 0; double winHash = 0; bool hadPend = false;
      while (Match.state != MState::Over && ticks < 120 * 600) {
        for (auto& B : bots) remoteBot(B);
        simTick(); ticks++;
        if (Match.pend && !hadPend) pends++;
        hadPend = Match.pend.has_value();
        for (const auto& e : Sim.events) {
          for (int k = 0; k < 12; k++) if (e.type == ET[k]) counts[k]++;
          if (e.type == "hit" && std::find(remote.begin(), remote.end(), e.num("idx")) != remote.end()) rhits++;
          if (e.type == "rallyEnd") { rallies++; winHash = std::fmod(winHash * 3 + e.num("winner") + 1, 1000000007.0); }
        }
        Sim.events.clear();
      }
      got = {double(ticks), Sim.t, double(Match.score[0]), double(Match.score[1]), double(Sim.stats.hits), double(rallies), winHash, double(pends), double(rhits)};
      got.insert(got.end(), counts.begin(), counts.end());
      got.insert(got.end(), {Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z});
      for (auto& a : Sim.players) got.insert(got.end(), {a.pos.x, a.pos.z, a.sig});
    } else if (kind == "NETTOP") {
      got = {netTopAt(I[0])};
    } else continue;
    cmp(kind, lineNo, got, want);
  }
  std::printf("%d cases, %d failed (largest relative difference %.2g)\n", checks, fails, worst);
  return fails ? 1 : 0;
}
