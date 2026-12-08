// PickleCore: port of src/core/physics.js (see the header). Line-for-line with the JavaScript where possible.
#include "pickle/physics.h"
#include <algorithm>
#include <cmath>
#include <limits>
#include <unordered_map>

namespace pickle {

void integrateFlight(Ball& b, double h) {
  if (b.laser) {
    const Laser& L = *b.laser;
    double g = jsSign(b.p.z) == L.s ? L.g2 : L.g1;
    b.v.y -= g * h; b.p.x += b.v.x * h; b.p.y += b.v.y * h; b.p.z += b.v.z * h;
    return;
  }
  V3& v = b.v; V3& w = b.w;
  double rx = v.x - WEATHER.wx, rz = v.z - WEATHER.wz, sp = std::hypot(rx, v.y, rz);
  double ax = -AIR_K * sp * rx + MAGNUS_K * (w.y * v.z - w.z * v.y);
  double ay = -GRAV - AIR_K * sp * v.y + MAGNUS_K * (w.z * v.x - w.x * v.z);
  double az = -AIR_K * sp * rz + MAGNUS_K * (w.x * v.y - w.y * v.x);
  v.x += ax * h; v.y += ay * h; v.z += az * h;
  b.p.x += v.x * h; b.p.y += v.y * h; b.p.z += v.z * h;
  double sd = 1 - SPIN_DECAY * h; w.x *= sd; w.y *= sd; w.z *= sd;
}

void integrateRolling(Ball& b, double h) {
  V3& v = b.v; double sp = std::hypot(v.x, v.z);
  double dec = (ROLL_DECEL + AIR_K * sp * sp) * h;
  double k = sp > dec ? (sp - dec) / sp : 0;
  v.x *= k; v.z *= k; v.y = 0;
  b.p.x += v.x * h; b.p.z += v.z * h; b.p.y = BALL_R;
  b.w.x = v.z / BALL_R; b.w.z = -v.x / BALL_R; b.w.y *= 0.9;
}

// Restitution on the normal, Coulomb friction at the contact point (hollow sphere): topspin kicks, backspin checks.
void bounceResponse(Ball& b, double impact) {
  V3& v = b.v; V3& w = b.w; const double R = BALL_R;
  double cx = v.x + R * w.z, cz = v.z - R * w.x, cs = std::hypot(cx, cz);
  if (cs > 1e-6) {
    double j = std::min(BOUNCE_MU * (1 - 0.3 * WEATHER.wet) * (1 + BOUNCE_E) * impact, 0.4 * cs);
    double jx = -j * cx / cs, jz = -j * cz / cs;
    v.x += jx; v.z += jz;
    w.x += -1.5 * jz / R; w.z += 1.5 * jx / R;
  }
  if (impact > 0.45) v.y = impact * BOUNCE_E * (1 - 0.1 * WEATHER.wet);
  else { v.y = 0; b.rolling = true; }
}

void netSweep(Ball& b, const V3& p0, std::vector<BallEvent>& ev) {
  double z0 = p0.z, z1 = b.p.z;
  double s = z0 > 0 ? 1 : z0 < 0 ? -1 : (b.v.z > 0 ? -1 : 1);
  if (!(s * z1 < BALL_R)) return;
  if (s * z0 < BALL_R - 1e-9 && s * (z1 - z0) >= 0) return;   // touching the net but moving away
  double f = s * z0 >= BALL_R ? (s * z0 - BALL_R) / (s * z0 - s * z1) : 0;
  double x = p0.x + (b.p.x - p0.x) * f, y = p0.y + (b.p.y - p0.y) * f;
  if (std::abs(x) > NET_POST_X + POST_R + BALL_R) return;   // around the post: legal
  double top = netTopAt(x);
  if (y >= top + BALL_R) return;                             // clean over the tape
  b.netCd = 0.06;
  if (y > top) {                                             // clipped the tape (net cord)
    b.v.z *= 0.7; b.v.x *= 0.85; b.v.y = std::abs(b.v.y) * 0.3 + 0.7;
    b.w = vscale(b.w, 0.3);
    ev.push_back({EvType::Tape, f, x, y});
    return;
  }
  b.p.x = x; b.p.y = std::max(y, BALL_R); b.p.z = s * BALL_R;   // into the net: drops on the hitter's side
  b.v.z = -b.v.z * 0.12; b.v.x *= 0.3; b.v.y *= 0.3;
  b.w = vscale(b.w, 0.2);
  ev.push_back({EvType::Net, f, x, y});
}

// ---------- arena colliders ----------
namespace {
constexpr double WALL_E = 0.42, WALL_FRICTION = 0.75, ARENA_CELL = 2;
struct ArenaState {
  std::vector<Box> boxes;
  std::unordered_map<long long, std::vector<int>> grid;
  int stamp = 0;
  std::vector<int> seen;
} Arena;
inline long long cellKey(long long gx, long long gz) { return gx * 4096 + gz; }

struct BoxHit { double f; int axis; double sign; };
std::optional<BoxHit> boxSweep(const Box& bx, const V3& p0, const V3& d) {
  double tIn = -std::numeric_limits<double>::infinity(), tOut = std::numeric_limits<double>::infinity();
  int axis = -1; double sign = 0;
  for (int a = 0; a < 3; a++) {
    double lo = bx.min[a] - BALL_R, hi = bx.max[a] + BALL_R;
    if (std::abs(d[a]) < 1e-12) { if (p0[a] < lo || p0[a] > hi) return std::nullopt; continue; }
    double t1 = (lo - p0[a]) / d[a], t2 = (hi - p0[a]) / d[a];
    if (t1 > t2) std::swap(t1, t2);
    if (t1 > tIn) { tIn = t1; axis = a; sign = d[a] > 0 ? -1 : 1; }
    if (t2 < tOut) tOut = t2;
    if (tIn > tOut || tOut < 0 || tIn > 1) return std::nullopt;
  }
  if (axis < 0) return std::nullopt;
  return BoxHit{tIn, axis, sign};
}
}  // namespace

void setArenaColliders(const std::vector<Box>& boxes) {
  Arena.boxes = boxes; Arena.grid.clear(); Arena.seen.assign(boxes.size(), 0);
  for (int i = 0; i < (int)boxes.size(); i++) {
    const Box& bx = boxes[i];
    for (long long gx = (long long)std::floor((bx.min.x - BALL_R) / ARENA_CELL); gx <= (long long)std::floor((bx.max.x + BALL_R) / ARENA_CELL); gx++)
      for (long long gz = (long long)std::floor((bx.min.z - BALL_R) / ARENA_CELL); gz <= (long long)std::floor((bx.max.z + BALL_R) / ARENA_CELL); gz++)
        Arena.grid[cellKey(gx, gz)].push_back(i);
  }
}

void arenaSweep(Ball& b, const V3& p0, double h, std::vector<BallEvent>& ev) {
  if (Arena.boxes.empty()) return;
  V3 d = vsub(b.p, p0);
  long long x0 = (long long)std::floor(std::min(p0.x, b.p.x) / ARENA_CELL), x1 = (long long)std::floor(std::max(p0.x, b.p.x) / ARENA_CELL);
  long long z0 = (long long)std::floor(std::min(p0.z, b.p.z) / ARENA_CELL), z1 = (long long)std::floor(std::max(p0.z, b.p.z) / ARENA_CELL);
  int st = ++Arena.stamp; std::optional<BoxHit> best;
  for (long long gx = x0; gx <= x1; gx++) for (long long gz = z0; gz <= z1; gz++) {
    auto it = Arena.grid.find(cellKey(gx, gz)); if (it == Arena.grid.end()) continue;
    for (int i : it->second) {
      if (Arena.seen[i] == st) continue; Arena.seen[i] = st;
      auto hit = boxSweep(Arena.boxes[i], p0, d);
      if (hit && (!best || hit->f < best->f)) best = hit;
    }
  }
  if (!best) return;
  int k = best->axis; double f = std::max(0.0, best->f);
  V3 c = vadd(p0, vscale(d, f)); double vn = b.v[k] * -best->sign;   // speed into the surface (>0)
  if (vn <= 0) return;
  b.v[k] = best->sign * vn * WALL_E;
  for (int o = 0; o < 3; o++) if (o != k) b.v[o] *= WALL_FRICTION;
  b.w = vscale(b.w, 0.5);
  if (b.rolling) b.v.y = 0;
  double rest = (1 - f) * h;
  b.p = vadd(c, vscale(b.v, rest));
  if (b.rolling) b.p.y = BALL_R;
  ev.push_back({EvType::Wall, f, c.x, c.y, c.z, vn});
}

void ballSubstep(Ball& b, double h, std::vector<BallEvent>& ev) {
  if (!b.active) return;
  if (b.netCd > 0) b.netCd -= h;
  if (b.hitCd > 0) b.hitCd -= h;
  V3 p0 = b.p; size_t n0 = ev.size();
  if (b.laser && b.rolling) b.laser.reset();
  if (b.rolling) { integrateRolling(b, h); if (b.netCd <= 0) netSweep(b, p0, ev); arenaSweep(b, p0, h, ev); return; }
  integrateFlight(b, h);
  if (b.netCd <= 0) netSweep(b, p0, ev);
  arenaSweep(b, p0, h, ev);
  if (b.p.y < BALL_R && b.v.y < 0) {
    double f = p0.y > b.p.y ? clamp((p0.y - BALL_R) / (p0.y - b.p.y), 0, 1) : 1;
    double cx = p0.x + (b.p.x - p0.x) * f, cz = p0.z + (b.p.z - p0.z) * f;
    double impact = -b.v.y;
    bounceResponse(b, impact);
    double rest = (1 - f) * h;
    b.p.x = cx + b.v.x * rest; b.p.z = cz + b.v.z * rest; b.p.y = BALL_R + b.v.y * rest;
    ev.push_back({EvType::Bounce, f, cx, 0, cz, impact});
  }
  if (b.laser && ev.size() > n0) b.laser.reset();   // a laser ends at its first bounce / net / wall
}

Path predictPath(const Ball& b0, double maxT, double h, int maxBounces) {
  Ball b = b0; Path out; std::vector<BallEvent> ev;
  out.pts.push_back({0, b.p.x, b.p.y, b.p.z, 0, 0});
  double t = 0; int nb = 0;
  while (t < maxT) {
    ev.clear();
    ballSubstep(b, h, ev);
    t += h;
    for (const auto& e : ev) {
      if (e.type == EvType::Bounce) { nb++; out.bounces.push_back({t - h + e.f * h, e.x, e.z}); }
      else if (e.type == EvType::Net && !out.net) out.net = NetHit{t, e.x, e.y};
    }
    out.pts.push_back({t, b.p.x, b.p.y, b.p.z, b.v.y, nb});
    if (nb >= maxBounces || b.rolling) break;
  }
  // Freeze: the live ball hangs where it is for the rest of the freeze, so everything after now happens later
  double hold = freezeHoldFor ? freezeHoldFor(b0) : 0;
  if (hold > 0) {
    for (size_t i = 1; i < out.pts.size(); i++) out.pts[i].t += hold;
    std::vector<PathPt> still;
    const PathPt p = out.pts[0];
    for (double ts = 1.0 / 60; ts < hold; ts += 1.0 / 60) still.push_back({ts, p.x, p.y, p.z, 0, 0, true});
    still.push_back({hold, p.x, p.y, p.z, 0, 0, true});
    out.pts.insert(out.pts.begin() + 1, still.begin(), still.end());
    for (auto& q : out.bounces) q.t += hold;
    if (out.net) out.net->t += hold;
  }
  return out;
}

// Launch velocity that lands the ball at (tgtX, tgtZ), iterated against the real integrator, clearing the net by margin.
Shot solveShot(const V3& from, double tgtX, double tgtZ, double T, const V3& spin, double margin) {
  const double h = SUB_DT; Ball b = makeBall();
  double wx0 = WEATHER.wx, wz0 = WEATHER.wz; WEATHER.wx *= WEATHER_READ; WEATHER.wz *= WEATHER_READ;   // hitters half-read the wind
  double vx = (tgtX - from.x) / T, vz = (tgtZ - from.z) / T;
  double vy = (BALL_R - from.y + 0.5 * GRAV * T * T) / T;
  bool crosses = jsSign(tgtZ) != jsSign(from.z);
  std::optional<Shot> res;
  for (int it = 0; it < 30; it++) {
    b.p = from; b.v = V3(vx, vy, vz); b.w = spin;
    double t = 0, netClear = std::numeric_limits<double>::infinity(), tNet = 0;
    bool landed = false; double lx = 0, lz = 0, lt = 0;
    while (t < 5) {
      double pz = b.p.z, py = b.p.y, px = b.p.x;
      integrateFlight(b, h); t += h;
      if (crosses && tNet == 0 && jsSign(b.p.z) != jsSign(pz) && pz != 0) {
        double f = pz / (pz - b.p.z), yn = py + (b.p.y - py) * f, xn = px + (b.p.x - px) * f;
        netClear = yn - BALL_R - netTopAt(xn); tNet = t;
      }
      if (b.p.y <= BALL_R && b.v.y < 0) {
        double f = (py - BALL_R) / (py - b.p.y);
        lx = px + (b.p.x - px) * f; lz = pz + (b.p.z - pz) * f; lt = t; landed = true;
        break;
      }
    }
    if (!landed) break;
    double ex = tgtX - lx, ez = tgtZ - lz;
    res = Shot{V3(vx, vy, vz), spin, lt, netClear, std::hypot(ex, ez)};
    bool netOk = !crosses || netClear >= margin - 0.01;
    if (std::abs(ex) < 0.02 && std::abs(ez) < 0.02 && netOk) break;
    if (!netOk) vy += (margin - netClear) / std::max(0.12, tNet) + 0.01;
    vx += ex / lt * 1.05; vz += ez / lt * 1.05;
  }
  WEATHER.wx = wx0; WEATHER.wz = wz0;
  if (!res) res = Shot{V3(vx, vy, vz), spin, T, 0, 99};
  double sp = vlen(res->v);
  if (sp > 34) res->v = vscale(res->v, 34 / sp);
  return *res;
}

}  // namespace pickle
