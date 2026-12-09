// src/ui/hud.js. See hud.h.
#include "pickle/game/hud.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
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

void Hud::hitResult(int idx, const Json& info, const std::vector<int>& local) {
  auto it = std::find(local.begin(), local.end(), idx);
  if (info.isNullish() || it == local.end()) return;
  size_t k = size_t(it - local.begin());
  if (k > 1) return;
  chg[k].res = hitPopup(info); chg[k].resT = 1.4;
}

Hud::Tick Hud::update(double dt) {
  Tick out; frame++;
  if (coT > 0 && (coT -= dt) <= 0) out.calloutOff = true;
  if (hintT > 0 && (hintT -= dt) <= 0) out.hintOff = true;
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

}  // namespace pickle
