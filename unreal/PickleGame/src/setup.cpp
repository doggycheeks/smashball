#include "pickle/game/setup.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/game/settings.h"

namespace pickle {

std::vector<std::string> shuffledAiNames(const std::function<double()>& random) {
  std::vector<std::string> v = AI_NAMES;
  for (size_t i = v.size(); i > 1; i--) std::swap(v[i - 1], v[size_t(std::floor(random() * double(i)))]);
  return v;
}

const std::vector<WeatherKind> WEATHERS = {
  {"clear", "Clear", "☀️", 0, 0, 0}, {"dusk", "Sunset", "\U0001F307", 0, 0, 0}, {"night", "Night", "\U0001F319", 0, 0, 0},
  {"fog", "Fog", "\U0001F32B️", 0, 0, 0}, {"rain", "Rain", "\U0001F327️", 0.8, 1.8, 1}, {"wind", "Windy", "\U0001F4A8", 2.6, 4.2, 0}};

Json weatherPick(const std::string& mapId, const std::function<double()>& random) {
  static const char* RANDOM[8] = {"clear", "clear", "clear", "dusk", "night", "fog", "rain", "wind"};
  std::string id = RANDOM[size_t(std::floor(random() * 8))];
  if (mapId == "gym") id = "clear";   // INDOOR_MAPS
  const WeatherKind* W = &WEATHERS[0]; for (auto& w : WEATHERS) if (id == w.id) W = &w;
  Json out = Json::obj({{"id", id}, {"wx", 0}, {"wz", 0}, {"wet", W->wet}});
  if (W->wind1 > 0) {   // mostly across the court (it bends shots sideways), sometimes along it
    const double PI = 3.141592653589793;
    double sp = W->wind0 + random() * (W->wind1 - W->wind0);
    double a1 = random() < 0.65 ? 0 : PI / 2; double a2 = (random() - 0.5) * 0.9; double a3 = random() < 0.5 ? PI : 0;
    double ang = a1 + a2 + a3;
    out.set("wx", jsRound(std::cos(ang) * sp * 100) / 100); out.set("wz", jsRound(std::sin(ang) * sp * 100) / 100);
  }
  return out;
}

static bool diffKnown(const Json& d) {
  if (!d.isStr()) return false;
  for (auto& x : DIFFS) if (d.s() == x.id) return true;
  for (auto& x : extraDiffIds()) if (d.s() == x) return true;
  return false;
}
static std::vector<std::string> strList(const Json& a) { std::vector<std::string> v; for (auto& x : a.elems()) v.push_back(x.toString()); return v; }

MatchSetup matchSetup(std::string mode, const Json& opts0, const Json& S, const std::string& lastMap, const std::vector<std::string>& pool,
                      const std::function<double()>& random, const std::string& peerName, const Json& peerLook, bool netRanked) {
  if (mode.empty()) mode = "single";
  const Json opts = opts0.truthy() ? opts0 : Json::object();
  MatchSetup m; FlowGame& G = m.game; m.lastOpts = opts;
  G.mode = mode; G.localSide = mode == "guest" ? 1 : 0;
  const Json& oc = opts["cfg"];
  std::string format = oc.truthy() ? jsOr(oc["format"], "singles").toString() : jsOr(opts["format"], "singles").toString();
  const Json& LB = opts["lobby"]; const bool lb = LB.truthy();
  const Json W = mode == "watch" ? opts["watch"] : Json(); const bool w = W.truthy();
  const bool single = mode == "single", local = mode == "local";
  const bool doubles = format == "doubles" && (single || local || mode == "watch" || lb);
  G.kind = w ? "watch" : opts["kind"].truthy() ? opts["kind"].toString()
         : lb ? "casual" : mode == "host" || mode == "guest" ? (netRanked ? "ranked" : "casual") : single ? "casual" : mode;
  G.lobby = lb; G.lobbyElos = lb && LB["elos"].truthy() ? LB["elos"] : Json::null();
  if (w) G.local = {W["idx"].toInt32()};
  else if (lb) G.local = {LB["myIdx"].toInt32()};
  else if (mode == "guest") G.local = {1};
  else if (local) G.local = doubles ? std::vector<int>{0, 2} : std::vector<int>{0, 1};
  else G.local = {0};
  if (w) G.localSide = W["idx"].toInt32() % 2; else if (lb) G.localSide = LB["myIdx"].toInt32() % 2;
  const std::string peer = peerName.empty() ? "Friend" : peerName;
  auto poolAt = [&](size_t i) { return i < pool.size() ? Json(pool[i]) : Json(); };
  const Json on = opts["oppNames"].truthy() ? opts["oppNames"] : Json::array({poolAt(0), poolAt(1)});
  const Json partner = opts["partnerName"].truthy() ? opts["partnerName"] : poolAt(2);
  if (w) { G.names = strList(W["names"]); G.pnames = strList(jsOr(W["pnames"], W["names"])); }
  else if (lb) {
    G.pnames.clear(); int my = LB["myIdx"].toInt32(), i = 0;
    for (auto& n : LB["pnames"].elems()) G.pnames.push_back(i++ == my ? "You" : n.toString());
    auto P = [&](size_t k) { return k < G.pnames.size() ? G.pnames[k] : std::string("undefined"); };
    G.names = doubles ? std::vector<std::string>{P(0) + " + " + P(2), P(1) + " + " + P(3)} : std::vector<std::string>{P(0), P(1)};
  } else if (doubles) {
    std::string team = opts["teamName"].truthy() ? opts["teamName"].toString() : on[0].toString() + " + " + on[1].toString();
    auto nm = [](const Json& v) { return v.isUndef() || v.isNull() ? std::string() : v.toString(); };   // (a missing name: '' = the side's name)
    if (local) { G.pnames = {"P1", nm(on[0]), "P2", nm(on[1])}; G.names = {"P1 + P2", team}; }
    else { G.pnames = {"You", nm(on[0]), nm(partner), nm(on[1])}; G.names = {"You + " + partner.toString(), team}; }
  } else {
    if (single) G.names = {"You", on[0].truthy() && opts["oppNames"].truthy() ? on[0].toString() : "AI"};
    else if (local) G.names = {"P1", "P2"};
    else if (mode == "host") G.names = {"You", peer};
    else if (mode == "guest") G.names = {peer, "You"};
    else if (mode == "tutorial") G.names = {"You", "Machine"};
    G.pnames = G.names;
  }
  // the venue: a random one is never the last match's
  std::string mapId = oc.truthy() && oc["map"].truthy() ? oc["map"].toString() : opts["map"].truthy() ? opts["map"].toString() : "random";
  if (std::find(MAP_IDS.begin(), MAP_IDS.end(), mapId) == MAP_IDS.end()) {
    std::vector<std::string> ids; for (auto& id : MAP_IDS) if (id != lastMap) ids.push_back(id);
    size_t k = size_t(std::floor(random() * double(ids.size())));
    mapId = k < ids.size() ? ids[k] : "stadium";
  }
  m.mapId = mapId;
  if (oc.truthy()) m.cfg = oc;
  else {
    Json diff = diffKnown(opts["diff"]) ? opts["diff"] : diffKnown(S["diff"]) ? S["diff"] : Json("medium");
    m.cfg = Json::obj({{"diff", diff}, {"target", 11}, {"bestOf", single || local ? jsOr(opts["bestOf"], 1).toNumber() : 1.0},
      {"format", doubles ? "doubles" : "singles"}, {"practice", opts["practice"].truthy()}, {"court", S["court"]}, {"map", mapId}, {"tutorial", mode == "tutorial"}});
    assign(m.cfg, jsOr(opts["modeCfg"], Json::object()));
    bool none = G.kind == "ranked" || mode == "tutorial" || opts["practice"].truthy() || !opts["weather"].truthy();
    m.cfg.set("weather", none ? Json::null() : weatherPick(mapId, random));
  }
  G.modeId = opts["modeId"].truthy() ? opts["modeId"].toString() : "";
  // looks: players 0 = you (P1), 1 = opponent; doubles 2 = your partner (P2 locally), 3 = the second opponent
  const Json& AI = aiLookDefaults(); const Json P2L = p2LookDefaults();
  Json oppLooks = opts["oppLooks"];
  if (!oppLooks.truthy()) {
    oppLooks = Json::array();
    if (doubles) for (auto& n : on.elems()) oppLooks.push(aiLookFor(n.toString(), AI["shirt"].s(), AI["shorts"].s()));
    else oppLooks.push(AI);
  }
  std::vector<Json> looks;
  if (w) for (auto& l : W["looks"].elems()) { Json o = Json::object(); assign(o, lookDefaults()); assign(o, l); looks.push_back(o); }
  else if (lb) { int my = LB["myIdx"].toInt32(), i = 0; for (auto& l : LB["looks"].elems()) looks.push_back(i++ == my ? S : l); }
  else if (doubles) {
    auto str = [&](const char* k) { return S[k].isStr() ? S[k].s() : std::string(); };
    looks = {S, oppLooks[0], local ? S["p2"] : opts["partnerLook"].truthy() ? opts["partnerLook"] : aiLookFor(partner.toString(), str("shirt"), str("shorts")),
             oppLooks[1].truthy() ? oppLooks[1] : oppLooks[0]};
  } else if (single || mode == "tutorial") looks = {S, oppLooks[0]};
  else if (local) looks = {S, S["p2"]};
  else if (mode == "host") looks = {S, peerLook.truthy() ? peerLook : P2L};
  else looks = {opts["hostLook"].truthy() ? opts["hostLook"] : P2L, S};
  G.looks = looks;
  if (w) G.ctrl.assign(looks.size(), "remote");
  else if (lb) G.ctrl = strList(LB["ctrl"]);
  else if (doubles) G.ctrl = local ? std::vector<std::string>{"human", "ai", "human", "ai"} : std::vector<std::string>{"human", "ai", "ai", "ai"};
  else if (single) G.ctrl = {"human", "ai"};
  else if (local) G.ctrl = {"human", "human"};
  else if (mode == "host") G.ctrl = {"human", "remote"};
  else if (mode == "guest") G.ctrl = {"remote", "human"};
  else if (mode == "tutorial") G.ctrl = {"human", "machine"};
  G.career = opts["career"];
  return m;
}

}  // namespace pickle
