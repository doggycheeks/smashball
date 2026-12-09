// src/audio.js's game logic. See audio.h.
#include "pickle/game/audio.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "pickle/constants.h"

namespace pickle {

namespace {
double clampd(double v, double a, double b) { return std::max(a, std::min(b, v)); }
// the sound families with numbered variants (SND_CORE in audio.js)
const std::pair<const char*, int> VARIANTS[] = {{"hit_soft", 2}, {"hit_med", 2}, {"hit_hard", 2}, {"bounce_court", 2}, {"bounce_wood", 2},
                                                {"bounce_soft", 2}, {"step", 3}, {"squeak", 3}};
V3 v3of(const Json& p) { return {p["x"].toNumber(), p["y"].toNumber(), p["z"].toNumber()}; }
}  // namespace

std::string soundVariant(const std::string& name, const std::function<double()>& rnd) {
  for (auto& [fam, n] : VARIANTS) if (name == fam) return name + "_" + std::to_string(int(rnd() * n));
  return name;
}

std::vector<SoundCue> audioOnEvent(const Json& e, const AudioCtx& c, const std::function<double()>& rnd) {
  std::vector<SoundCue> out;
  const bool spatialOk = c.mode != "local";
  auto play = [&](const std::string& name, double gain, double rate, const V3* pos, const char* bus = "sfx") {
    SoundCue s; s.name = soundVariant(name, rnd); s.gain = gain; s.rate = rate; s.bus = bus;
    if (pos && spatialOk) { s.spatial = true; s.pos = *pos; }
    out.push_back(s);
  };
  const std::string& map = c.map;
  const std::string type = e["type"].toString();
  if (type == "hit") {
    const Json& inf = e["info"];
    V3 p = inf["p"].truthy() ? v3of(inf["p"]) : Sim.ball.p;
    double pw = jsOr(inf["power"], Json(0.5)).toNumber(), sweet = inf["sweet"].isNullish() ? 0.7 : inf["sweet"].toNumber();
    if (inf["edge"].truthy()) { double r = 0.96 + rnd() * 0.08; play("hit_edge", 0.9, r, &p); return out; }
    const std::string st = inf["type"].toString();
    const char* kind = inf["drive"].truthy() || st == "overhead" || pw > 0.86 ? "hit_hard" : st == "dink" || pw < 0.5 ? "hit_soft" : "hit_med";
    double r = (0.95 + 0.1 * sweet) * (0.98 + rnd() * 0.04);
    play(kind, 0.55 + 0.45 * pw, r, &p);
    if (sweet < 0.35) play("hit_edge", 0.25 * (1 - sweet), 1.05, &p);
  } else if (type == "ball" && e["e"].truthy()) {
    const Json& b = e["e"]; const std::string bt = b["type"].toString();
    double x = b["x"].toNumber(), z = b["z"].toNumber();
    if (bt == "bounce") {
      bool inCourt = std::abs(x) <= HW + 0.6 && std::abs(z) <= HL + 0.6;
      static const std::pair<const char*, const char*> SURF_OUT[] = {{"park", "bounce_soft"}, {"beach", "bounce_soft"}, {"gym", "bounce_wood"},
                                                                     {"stadium", "bounce_court"}, {"rooftop", "bounce_court"}, {"wimbledon", "bounce_soft"}};
      std::string outName = "bounce_court"; for (auto& [m, n] : SURF_OUT) if (map == m) outName = n;
      std::string name = map == "gym" ? "bounce_wood" : map == "wimbledon" ? "bounce_soft" : inCourt ? "bounce_court" : outName;
      double imp = clampd(jsOr(b["impact"], Json(4.0)).toNumber() / 8, 0.12, 1);
      V3 p{x, 0.05, z}; play(name, imp, 0.92 + imp * 0.12, &p);
    } else if (bt == "wall") {
      double impact = b["impact"].toNumber();
      if (impact > 0.8) { V3 p{x, b["y"].toNumber(), z}; play(map == "beach" || map == "park" ? "bounce_soft" : "bounce_wood", clampd(impact / 10, 0.1, 0.8), 0.8, &p); }
    } else if (bt == "net") { V3 p{x, jsOr(b["y"], Json(0.5)).toNumber(), 0}; play("net", 0.9, 1, &p); }
    else if (bt == "tape") { V3 p{x, jsOr(b["y"], Json(0.9)).toNumber(), 0}; play("net_tape", 0.9, 1, &p); }
  } else if (type == "rallyEnd" && !e["tutorial"].truthy()) {
    static const std::pair<const char*, double> CROWD[] = {{"stadium", 1}, {"wimbledon", 0.9}, {"gym", 0.4}, {"park", 0.3}, {"beach", 0.3}, {"rooftop", 0.35}};
    double crowdG = 0.3; for (auto& [m, g] : CROWD) if (map == m) crowdG = g;
    double lng = std::min(1.0, Match.shots / 10.0);
    if (e["final"].truthy()) play("crowd_cheer", crowdG * 1.1, 1, nullptr, "amb");
    else if (e["reason"] == Json("POINT") || lng > 0.5) play(map == "stadium" ? "crowd_cheer" : "crowd_clap", crowdG * (0.55 + 0.45 * lng), 1, nullptr, "amb");
    else if (map == "stadium" && rnd() < 0.6) play("crowd_aww", crowdG * 0.6, 1, nullptr, "amb");
    else play("crowd_clap", crowdG * 0.35, 1, nullptr, "amb");
    bool mine = c.mode != "local" && (c.mode == "host" || c.mode == "guest" || c.mode == "single");
    if (mine) play(e["winner"] == Json(double(c.localSide)) ? "point_win" : "point_lose", 0.35, 1, nullptr);
  }
  return out;
}

std::vector<SoundCue> Footsteps::step(double dt, const std::vector<bool>& rigVisible, const AudioCtx& c, const std::function<double()>& rnd) {
  std::vector<SoundCue> out;
  if (!dt) return out;
  auto play = [&](const char* name, double gain, double rate, const V3& p) {
    SoundCue s; s.name = soundVariant(name, rnd); s.gain = gain; s.rate = rate;
    if (c.mode != "local") { s.spatial = true; s.pos = p; }
    out.push_back(s);
  };
  for (size_t i = 0; i < Sim.players.size() && i < 4; i++) {
    const Athlete& a = Sim.players[i]; Foot& st = feet[i];
    if (i >= rigVisible.size() || !rigVisible[i]) continue;
    double sp = std::hypot(a.vel.x, a.vel.z);
    st.cd -= dt;
    st.acc += sp * dt;
    double stride = sp > 3.5 ? 1.25 : 0.75;
    if (sp > 0.6 && st.acc >= stride) {
      st.acc = 0;
      double r = 0.9 + rnd() * 0.2;
      play("step", clampd(0.25 + sp * 0.12, 0.2, 0.85), r, {a.pos.x, 0.05, a.pos.z});
    }
    if (st.hasV) {
      double dv = std::hypot(a.vel.x - st.vx, a.vel.z - st.vz) / dt, before = std::hypot(st.vx, st.vz);
      if (dv > 28 && before > 3.0 && st.cd <= 0 && c.map != "beach") {
        st.cd = 0.9; double r = 0.92 + rnd() * 0.16;
        play("squeak", clampd(dv / 45, 0.25, 0.75), r, {a.pos.x, 0.05, a.pos.z});
      }
    }
    st.hasV = true; st.vx = a.vel.x; st.vz = a.vel.z;
  }
  return out;
}

std::string musicWanted(const std::string& track, bool inGame) {
  const std::string tr = track.empty() ? "auto" : track;
  return tr == "2" ? "music_drive" : tr == "1" ? "music_main" : (inGame ? "music_drive" : "music_main");
}

std::string ambienceName(const std::string& mapId) { return "amb_" + (mapId == "wimbledon" ? std::string("stadium") : mapId); }

BusGains busGains(const Json& S, bool inGame) {
  auto v = [&](const char* k, double def) { const Json& x = S[k]; return x.isNullish() ? def : x.toNumber(); };
  double sfx = v("volSfx", 0.9);
  return {v("volMaster", 0.8), sfx, sfx * v("volAmb", 0.7), v("volMusic", 0.5) * (inGame ? 0.7 : 1) * 0.9};
}

}  // namespace pickle
