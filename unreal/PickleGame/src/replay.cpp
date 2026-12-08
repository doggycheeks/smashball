#include "pickle/game/replay.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/game/netproto.h"

namespace pickle {

void Replays::reset() { cur.clear(); last.reset(); on.reset(); tailUntil = -1; lastRec = -1; }

void Replays::record(const Json& snap, const std::vector<std::string>& names) {
  if (!snap.truthy()) return;
  const double t = snap["t"].toNumber();
  if (t - lastRec < 1 / REPLAY_HZ - 1e-4 && t >= lastRec) return;
  lastRec = t;
  const Json& m = snap["m"];
  if (m.truthy() && m[0].toString() == "serve" && !(tailUntil > 0)) return;
  cur.push_back(snap);
  const size_t cap = size_t(REPLAY_HZ * REPLAY_MAX_S);
  if (cur.size() > cap) cur.erase(cur.begin(), cur.begin() + long(cur.size() - cap));
  if (tailUntil > 0 && t >= tailUntil) {   // the rally plus a moment after it: keep it
    last = ReplayClip{cur, names, endInfo};
    cur.clear(); tailUntil = 0;
  }
}

void Replays::tick(const std::string& mode, const Json* newest, double slowmo, const std::vector<std::string>& names) {
  if (on) return;
  if (mode == "guest" || mode == "watch") { if (newest) record(*newest, names); }
  else if (!Sim.players.empty() && Sim.t - lastRec >= 1 / REPLAY_HZ - 1e-4 &&
           (Match.state == MState::Serving || Match.state == MState::Rally || Match.state == MState::Point || Match.state == MState::Over))
    record(snapshotObj(slowmo), names);
}

void Replays::onEvent(const Json& e, const std::vector<std::string>& names) {
  const std::string t = e["type"].toString();
  if (t == "serveSetup") { if (tailUntil > 0) commit(names); cur.clear(); tailUntil = 0; }
  else if (t == "rallyEnd" && !e["tutorial"].truthy()) {
    tailUntil = Sim.t + REPLAY_TAIL;
    endInfo = Json::obj({{"reason", e["reason"]}, {"sub", e["sub"]}, {"winner", e["winner"]}});
  }
}
void Replays::commit(const std::vector<std::string>& names) {
  if (cur.size() > 10) last = ReplayClip{cur, names, endInfo};
  cur.clear(); tailUntil = 0;
}
bool Replays::canNow(const std::string& mode, bool inGame) const {
  return inGame && !on && (mode == "single" || mode == "local") && (Match.state == MState::Point || Match.state == MState::Serve) && last.has_value();
}

bool Replays::start(bool fromResults, const std::vector<std::string>& names) {
  if (tailUntil > 0) commit(names);
  if (!last || last->snaps.size() < 10 || on) return false;
  ReplaySave s{Sim.t, Clock.tickStart, Clock.span, Sim.ball, Sim.players, Match.state, fromResults};
  on = ReplayPlay{last->snaps, last->snaps[0]["t"].toNumber(), 0.4, 0, std::move(s), last->end};
  return true;
}
std::optional<ReplaySave> Replays::stop() {
  if (!on) return std::nullopt;
  ReplaySave s = std::move(on->save);
  Sim.t = s.t; Clock.tickStart = s.tickStart; Clock.span = s.span;
  Sim.ball = s.ball; Sim.players = s.players;
  on.reset();
  return s;
}

double Replays::frame(double dt) {
  ReplayPlay& O = *on; const auto& sn = O.snaps; const double t1 = sn.back()["t"].toNumber();
  O.t += dt * O.speed;
  if (O.t >= t1) { O.hold += dt; O.t = t1; if (O.hold > 1.2) { O.t = sn[0]["t"].toNumber(); O.hold = 0; } }   // loops
  size_t i = 0; while (i + 2 < sn.size() && sn[i + 1]["t"].toNumber() <= O.t) i++;
  const Json &s0 = sn[i], &s1 = sn[std::min(i + 1, sn.size() - 1)];
  const double ta = s0["t"].toNumber(), tb = s1["t"].toNumber(), k = clamp((O.t - ta) / std::max(1e-3, tb - ta), 0, 1);
  const Json &b0 = s0["b"], &b1 = s1["b"];
  auto b = [&](int j) { return lerp(b0[j].d(), b1[j].d(), k); };
  Sim.ball.p = V3(b(0), std::max(BALL_R, b(1)), b(2)); Sim.ball.v = V3(b(3), b(4), b(5)); Sim.ball.w = V3(b1[6].d(), b1[7].d(), b1[8].d()); Sim.ball.active = true;
  const Json& lz = s1["lz"];
  if (lz.truthy()) Sim.ball.laser = Laser{lz[0].toNumber(), lz[1].toNumber(), lz[2].toNumber()}; else Sim.ball.laser.reset();
  for (size_t j = 0; j < Sim.players.size(); j++) {
    const Json &p0 = s0["P"][j], &p1 = s1["P"][j]; if (!p0.truthy() || !p1.truthy()) continue;
    Athlete& o = Sim.players[j];
    o.prev = V3(p0["x"].d(), p0["h"].truthy() ? p0["h"].d() : 0, p0["z"].d()); o.pos = V3(p1["x"].d(), 0, p1["z"].d());
    o.vel = V3(p1["vx"].d(), 0, p1["vz"].d()); o.alt = p1["h"].truthy() ? p1["h"].d() : 0;
    o.swing = swingFromNet(p1["s"]); o.dive = diveFromNet(p1["d"]); o.sig = p1["g"].truthy() ? p1["g"].d() : 0;
  }
  Sim.t = O.t; Clock.tickStart = ta; Clock.span = std::max(1e-3, tb - ta);
  return O.t;
}

bool Replays::key(const std::string& code) {
  if (!on) return false;
  ReplayPlay& O = *on;
  if (code == "Space" || code == "Enter") O.speed = O.speed < 1 ? 1 : (O.speed == 1 ? 0.2 : 0.4);
  else if (code == "ArrowLeft") O.t = std::max(O.snaps[0]["t"].toNumber(), O.t - 1.5);
  else if (code == "ArrowRight") O.t = std::min(O.snaps.back()["t"].toNumber(), O.t + 1.5);
  else if (code == "KeyT" || code == "Escape" || code == "KeyP") { stop(); return true; }
  return false;
}

ReplayBar Replays::bar() const {
  ReplayBar r{"", "", 0}; if (!on) return r;
  const ReplayPlay& O = *on; const double a = O.snaps[0]["t"].toNumber(), z = O.snaps.back()["t"].toNumber();
  r.progress = std::max(0.0, std::min(1.0, (O.t - a) / std::max(0.01, z - a)));
  r.speed = O.speed < 1 ? "Slow motion " + Json(O.speed).toString() + "x" : "Normal speed";
  const Json& e = O.end;
  if (e["reason"].truthy()) r.why = e["reason"].toString() + (e["sub"].truthy() ? " · " + e["sub"].toString() : "");
  return r;
}

}  // namespace pickle
