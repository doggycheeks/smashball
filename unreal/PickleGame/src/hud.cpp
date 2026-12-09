// src/ui/hud.js + main.js loopFrame's focus slow motion. See hud.h.
#include "pickle/game/hud.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/physics.h"
#include "pickle/swing.h"

namespace pickle {

namespace {
const Athlete* playerAt(const std::vector<int>& local, size_t k) {
  if (k >= local.size()) return nullptr;
  int idx = local[k];
  return idx >= 0 && size_t(idx) < Sim.players.size() ? &Sim.players[idx] : nullptr;
}
std::string pct(double v) { return jsNumberToString(jsRound(v * 100)); }
}  // namespace

Popup hitPopup(const Json& info) {
  std::string txt, col = "#ffffff";
  if (info["edge"].truthy()) { txt = "FRAME HIT"; col = "var(--bad)"; }
  else {
    std::vector<std::string> tags;
    if (info["dive"].truthy()) tags.push_back("DIVE");
    if (info["drive"].truthy()) tags.push_back("DRIVE");
    if (info["curve"].truthy()) tags.push_back(info["curve"].toNumber() < 0 ? "↶ CURVE" : "CURVE ↷");
    if (info["sweet"].toNumber() >= 0.85 && info["qT"].toNumber() >= 0.9) { tags.push_back("SWEET SPOT"); col = "var(--good)"; }
    for (size_t i = 0; i < tags.size(); i++) txt += (i ? " · " : "") + tags[i];
  }
  const Json& sz = info["serveZone"];
  if (sz.truthy()) {
    bool perfect = sz.isStr() && sz.s() == "perfect", weak = sz.isStr() && sz.s() == "weak";
    txt = perfect ? "PERFECT SERVE" : weak ? "SOFT SERVE" : "FULL POWER";
    col = perfect ? "var(--good)" : weak ? "#cfe8ff" : "#ffc857";
  }
  return {(txt.empty() ? "" : txt + " · ") + pct(jsOr(info["power"], Json(0.0)).toNumber()) + "%", col};
}

std::string calloutColor(const std::string& kind) {
  return kind == "good" ? "var(--good)" : kind == "bad" ? "var(--bad)" : kind == "serve" ? "var(--accent)" : "#fff";
}

std::string modsText(const Held& m) {
  return std::string(m.power ? "POWER" : "") + (m.power && m.curve ? " + " : "") + (m.curve < 0 ? "↶ CURVE LEFT" : m.curve > 0 ? "CURVE RIGHT ↷" : "");
}

std::string pingText(double rtt, const std::string& via) {
  return "ping " + jsNumberToString(jsRound(rtt * 1000)) + " ms" + (via == "server" ? " · server" : via == "relay" ? " · backup route" : "");
}

std::string sigName(const std::string& id) {
  if (id == "freeze") return "Freeze";
  if (id == "feather") return "Feather Drop";
  if (id == "thunder") return "Thunder Smash";
  if (id == "moon") return "Moonball";
  if (id == "banana") return "Banana Drive";
  return "Super Strike";
}

Scoreboard scoreboard(const std::vector<std::string>& names, const std::vector<std::string>& pnames) {
  Scoreboard b; int sv = Match.server; b.server = sv;
  for (int i : {0, 1}) if (Match.bestOf > 1) for (int j = 0; j < (Match.bestOf + 1) / 2; j++) b.pips[i].push_back(j < Match.games[i]);
  b.call = std::to_string(Match.score[sv]) + " – " + std::to_string(Match.score[1 - sv]) + (isDoubles() ? " – " + std::to_string(Match.serverNum) : "");
  std::string who = size_t(Match.serverIdx) < pnames.size() && !pnames[Match.serverIdx].empty() ? pnames[Match.serverIdx]
                    : size_t(sv) < names.size() ? names[sv] : "undefined";
  b.sinfo = Sim.cfg.practice ? "Rally practice · no score"
          : who + " serving · " + (serverInRight() ? "right" : "left") +
            (Match.bestOf > 1 ? " · game " + std::to_string(Match.games[0] + Match.games[1] + 1) : " · to " + std::to_string(Match.target));
  return b;
}

SigMeter sigMeter(const Athlete* a, int k, bool localMode) {
  SigMeter m;
  m.show = a && Match.state != MState::Menu && !Sim.cfg.tutorial;
  if (!m.show) return m;
  m.name = sigName(a->look.sig);
  m.fill = jsRound(std::min(1.0, a->sig) * 100);
  m.full = a->sig >= 1; m.armed = a->sigArmed;
  std::string key = localMode && k ? "'" : "F";
  m.key = a->sigArmed ? "ARMED · next hit" : m.full ? (sigOf(*a) == "freeze" ? "Press " + key + " to freeze the ball" : "Press " + key) : "";
  m.right = localMode && k == 1;
  return m;
}

void Hud::show(const std::vector<int>& local) { for (int i : {0, 1}) meter[i].use = size_t(i) < local.size(); }

void Hud::hitResult(int idx, const Json& info, const std::vector<int>& local) {
  auto it = std::find(local.begin(), local.end(), idx);
  if (info.isNullish() || it == local.end()) return;
  size_t k = size_t(it - local.begin());
  if (k > 1) return;
  chg[k].res = hitPopup(info); chg[k].resT = 1.4;
}

std::optional<double> Hud::predictContactTime(const Athlete& a, std::optional<double> prevAbs) {
  Path pred = predictPath(Sim.ball, 2.2, 1.0 / 120, 3);
  V3 f = fwdOf(a), r = rightOf(a);
  const PathPt* best = nullptr; double bc = 1e9;
  for (const auto& pt : pred.pts) {
    if (pt.t < 0.04) continue;
    double dx = pt.x - a.pos.x, dz = pt.z - a.pos.z, lat = dx * r.x + dz * r.z, fw = dx * f.x + dz * f.z, hd = std::hypot(lat, fw);
    double c = std::abs(hd - 0.72 * BODY_W) + std::max(0.0, 0.05 - fw) * 2.5;
    if (pt.y < 0.22) c += 3;
    if (pt.y > MAX_Y) c += 3;
    if (Match.bounces + pt.nb >= 2) c += 6;
    if (prevAbs) c += std::abs(Sim.t + pt.t - *prevAbs) * 2.5;
    if (c < bc) { bc = c; best = &pt; }
  }
  if (!best || bc > 1.6) { lastReach.clear(); return std::nullopt; }
  Stroke type = best->y > OVERHEAD_Y ? Stroke::Overhead : (Match.bounces + best->nb == 0 ? Stroke::Volley : Stroke::Ground);
  lastContactAbs = Sim.t + best->t;
  double hd = std::hypot(best->x - a.pos.x, best->z - a.pos.z);
  bool dive = hd > REACH + DIVE.minGain;
  lastReach = hd > diveReach() ? "far" : dive ? "dive" : "";
  return best->t - (dive ? DIVE.tc : strokeDef(type).tc);
}

std::optional<double> Hud::meterTime(int k) const {
  const HudMeter& m = meter[k];
  if (!m.pred) return std::nullopt;
  return *m.pred - (Sim.t - m.predSim);
}

Hud::Tick Hud::update(double dt, const std::vector<int>& local) {
  Tick out; frame++;
  if (coT > 0 && (coT -= dt) <= 0) out.calloutOff = true;
  if (hintT > 0 && (hintT -= dt) <= 0) out.hintOff = true;
  for (int i : {0, 1}) {
    HudMeter& m = meter[i]; const Athlete* a = playerAt(local, i);
    if (!m.use || !a) { m.pred.reset(); continue; }
    bool incoming = Match.state == MState::Rally && Match.lastHitter == 1 - a->side && (!isDoubles() || teamTaker(a->side) == a->idx);
    if (incoming && (frame % 4 == 0 || !m.pred)) {
      m.pred = predictContactTime(*a, m.pred ? m.contactAbs : std::nullopt);
      m.predSim = Sim.t; m.contactAbs = lastContactAbs; m.reach = lastReach;
    }
    if (!incoming) { m.pred.reset(); m.contactAbs.reset(); }
  }
  return out;
}

ChargeView Hud::charge(int k, double realDt, const std::vector<int>& local, const ChargeSlots& ch, bool hasView, double viewX, double viewW, double W) {
  ChargeView o; HudChg& c = chg[k]; const Athlete* a = playerAt(local, k);
  if (c.resT > 0) c.resT -= realDt;
  const auto& cs = ch.slot[k];
  o.show = a && hasView && Match.state != MState::Over && ((cs && !cs->serve) || c.resT > 0);
  if (o.show) {
    o.level = cs && !cs->serve ? std::min(1.0, chargeLevel(ch, k, Sim.t)) : 0;
    o.full = o.level >= 1; o.charging = cs && !cs->serve;
    o.resTxt = c.resT > 0 && c.res ? c.res->txt : ""; o.resCol = c.res ? c.res->col : "";
  }
  o.serveOn = a && hasView && Match.state == MState::Serve && Match.serverIdx == local[k];
  if (o.serveOn) {
    o.serveLevel = cs && cs->serve ? std::min(1.0, chargeLevel(ch, k, Sim.t)) : 0;
    o.serveGreen = o.serveLevel >= SERVE_ZONE[0] && o.serveLevel <= SERVE_ZONE[1]; o.serveFull = o.serveLevel > SERVE_ZONE[1];
    o.serveLeft = viewW < 1 || k == 0 ? W * (viewX + viewW) - 64 : 34;
  }
  return o;
}

std::optional<std::string> Hud::emoteStep(int i, double realDt, bool hasView) {
  HudEmote& e = emote[i];
  if (e.txt.empty() || size_t(i) >= Sim.players.size() || !hasView || (e.t -= realDt) <= 0) return std::nullopt;
  return e.txt;
}

double Focus::step(double dt, const std::string& mode, const std::vector<int>& local, const Hud& hud, bool focusOn, std::optional<double> battleLastT) {
  double want = 1, rate = 8;
  if ((mode == "single" || mode == "local" || mode == "tutorial") && Match.state == MState::Rally) {
    for (size_t k = 0; k < local.size() && k < 2; k++) {
      std::optional<double> tp = hud.meterTime(int(k)); int i = Sim.players[local[k]].side;
      if (Battle.active && Battle.by == 1 - i) {
        if (tp ? *tp > -0.15 : (battleLastT && Sim.t - *battleLastT < 0.12)) { want = std::min(want, BATTLE_SLOW); rate = 10; }
      }
      else if (focusOn && Match.lastHitter == 1 - i && tp && *tp < 0.45 && *tp > -0.2) want = std::min(want, 0.55);
    }
  }
  focus = focus + (want - focus) * std::min(1.0, dt * rate);
  return std::pow(focus, -0.6);
}

}  // namespace pickle
