// Replays the cases written by test/js_reference.js through PickleCore and compares every number.
// Build + run:  unreal/PickleCore/test/run.sh
#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>
#include "pickle/physics.h"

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
    } else if (kind == "NETTOP") {
      got = {netTopAt(I[0])};
    } else continue;
    cmp(kind, lineNo, got, want);
  }
  std::printf("%d cases, %d failed (largest relative difference %.2g)\n", checks, fails, worst);
  return fails ? 1 : 0;
}
