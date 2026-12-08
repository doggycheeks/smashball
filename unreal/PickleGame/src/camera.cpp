#include "pickle/game/camera.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"

namespace pickle {

namespace {
const double PI = 3.141592653589793;
double clampd(double v, double a, double b) { return std::max(a, std::min(b, v)); }
double smooth(double t) { t = clampd(t, 0, 1); return t * t * (3 - 2 * t); }
constexpr int RALLY_FROM = 6, RALLY_FULL = 12;

// replay.js rallyCamera: from shot 6, eased in by shot 12: lower, closer, a slow sideways sway. Returns the fov change.
double rallyCamera(CamState& st, const CamInput& in, V3& pos, V3& look, double s, double dt, double ax) {
  double want = in.rallyCam && in.rally && !in.intro && !in.finale
    ? clampd(double(in.shots - RALLY_FROM + 1) / (RALLY_FULL - RALLY_FROM), 0, 1) : 0;
  st.rallyK += (want - st.rallyK) * std::min(1.0, dt * (want > st.rallyK ? 0.9 : 2.2));
  double k = smooth(st.rallyK); if (k < 0.002) return 0;
  st.rallyT += dt;
  double sway = std::sin(st.rallyT * 0.32);
  pos.x += (sway * 2.6 + ax * 0.15) * k;
  pos.y -= 0.75 * k;
  pos.z -= s * 1.1 * k;
  look.x += sway * 0.6 * k; look.y -= 0.1 * k;
  return -5 * k;
}
}  // namespace

CamShot directCamera(CamState& st, const CamInput& in, double dt, const std::function<double()>& random) {
  const int side = in.side; const double s = side == 0 ? 1 : -1;
  std::vector<const CamPlayer*> ps, team;
  if (in.idxs.empty()) { if (side < int(in.players.size())) ps.push_back(&in.players[side]); }
  else for (int i : in.idxs) if (i >= 0 && i < int(in.players.size())) ps.push_back(&in.players[i]);
  for (auto& p : in.players) if (p.side == side) team.push_back(&p);
  // follow point: the view's players sideways (a doubles team: 60%), the deepest teammate's depth
  double sx = 0; for (auto* p : ps) sx += p->x;
  double ax = sx / (ps.empty() ? 1 : double(ps.size())) * (team.size() > 1 ? 0.6 : 1);
  double deep = HL * (team.size() > 1 ? 1 : 0);
  for (auto* p : team.empty() ? ps : team) deep = std::max(deep, p->z * s);
  double az = deep * s;
  double cd = clampd(in.camDist ? in.camDist : 1, 0.75, 1.5);
  double back = 5.4 * cd, high = 3.3 * std::pow(cd, 0.8), fly = 0;
  for (auto* p : ps) fly = std::max(fly, p->alt);
  double tx = ax * 0.5, tz = s * (HL + back) + (az - s * HL) * 0.3, ty = high + std::max(0.0, s * az - HL) * 0.15 + fly;
  if (!st.hasBase) { st.base = V3(tx, ty, tz); st.hasBase = true; }
  V3& b = st.base;
  b.x += (tx - b.x) * std::min(1.0, dt * 3); b.y += (ty - b.y) * std::min(1.0, dt * 3); b.z += (tz - b.z) * std::min(1.0, dt * 2);
  V3 pos = b, look(ax * 0.25, 0.3 + fly * 0.8, -s * 2);
  double fov = 50;
  // walkout intro: in front of the featured player, a slow swing around them
  if (in.intro && !in.splitScreen && in.introIdx >= 0 && in.introIdx < int(in.players.size())) {
    const CamPlayer& p = in.players[in.introIdx];
    double ang = 0.45 - in.introT * 0.22, d = 2.5 * BODY_S / 0.92;
    pos = V3(p.x + std::sin(ang) * d, 1.3 * BODY_S + 0.15, p.z + p.facing * std::cos(ang) * d);
    look = V3(p.x, 1.05 * BODY_S, p.z); fov = 40;
  }
  // finale: a slow orbit round the match winner (one of this machine's players if they won)
  if (in.finale && !st.finaleOn) { st.finaleOn = true; st.finaleT = 0; st.finaleA0 = in.finaleWinner == 1 ? PI * 0.8 : -PI * 0.2; }
  if (!in.finale) st.finaleOn = false;
  if (in.finale && !in.splitScreen && in.cine) {
    const CamPlayer* w = nullptr;
    for (size_t i = 0; i < in.players.size() && !w; i++)
      if (in.players[i].side == in.finaleWinner && std::find(in.localIdxs.begin(), in.localIdxs.end(), int(i)) != in.localIdxs.end()) w = &in.players[i];
    for (size_t i = 0; i < in.players.size() && !w; i++) if (in.players[i].side == in.finaleWinner) w = &in.players[i];
    if (w) {
      st.finaleT += dt;
      double ang = st.finaleA0 + st.finaleT * 0.55, r = 3.2;
      pos = V3(w->x + std::sin(ang) * r, 1.55, w->z + std::cos(ang) * r);
      look = V3(w->x, 1.15, w->z); fov = 38;
    }
  }
  // replays: a broadcast camera high on the side, on the ball; long rallies: a livelier angle
  if (in.replay && !in.splitScreen) {
    double drift = std::sin(in.replayT * 0.18);
    pos = V3(HW + 7.5, 5.4 + in.ball.y * 0.25, in.ball.z * 0.5 + drift * 2.2);
    look = V3(in.ball.x * 0.5, std::max(0.5, in.ball.y * 0.55), in.ball.z * 0.85);
    fov = 46;
  } else if (!in.splitScreen) fov += rallyCamera(st, in, pos, look, s, dt, ax);
  if (in.shake > 0) {
    double x = random() - 0.5, y = random() - 0.5, z = random() - 0.5;
    pos.x += x * (in.shake * 2); pos.y += y * (in.shake * 2); pos.z += z * (in.shake * 2);
  }
  if (std::abs(st.fov - fov) > 0.01) st.fov += (fov - st.fov) * std::min(1.0, dt * 6);
  return {pos, look, st.fov};
}

double shakeOnHit(double shake, double power, bool overhead) {
  if (power > 0.6 || overhead) return std::max(shake, 0.035 * power + (overhead ? 0.03 : 0));
  return shake;
}

}  // namespace pickle
