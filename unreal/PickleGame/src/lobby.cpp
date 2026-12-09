#include "pickle/game/lobby.h"

#include <algorithm>
#include <cmath>
#include <regex>

#include "pickle/game/modes_flow.h"
#include "pickle/game/ranked_flow.h"
#include "pickle/game/ranking.h"
#include "pickle/game/settings.h"
#include "pickle/game/setup.h"

namespace pickle {

const std::string CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
std::string lobbyCode(const std::function<double()>& random) {
  std::string c; for (int i = 0; i < 5; i++) c += CODE_ABC[size_t(std::floor(random() * double(CODE_ABC.size())))];
  return c;
}
std::string lobbyCpuName(int seat) { static const char* n[] = {"", "CPU Max", "CPU Riley", "CPU Zoe"}; return seat >= 1 && seat <= 3 ? n[seat] : "CPU"; }
Json lookOf(const Json& src) { Json o = Json::object(); for (auto& k : lookDefaults().keys()) o.set(k, src[k]); return o; }

LobbyMe lobbyMe(Json& S, const std::string& name, const Json& uid, const std::string& version) {
  LobbyMe m; m.name = name; m.elo = rankedStrength(S["prof"]); m.elo2 = rankedStrength(rkObj(S, "2v2")); m.look = lookOf(S); m.uid = uid; m.version = version;
  return m;
}

namespace {
std::string num(double v) { return Json(v).toString(); }
// String(v).slice(0, n): the first n UTF-16 units (a pair cut in half keeps its high half, like JS)
std::string slice16(const std::string& s, size_t n) {
  const std::u16string u = toUtf16(s);
  if (u.size() <= n) return s;
  std::string o;
  for (size_t i = 0; i < n; i++) {
    uint32_t c = u[i];
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < n && u[i + 1] >= 0xDC00 && u[i + 1] < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (u[i + 1] - 0xDC00); i++; }
    if (c < 0x80) o += char(c);
    else if (c < 0x800) { o += char(0xC0 | (c >> 6)); o += char(0x80 | (c & 63)); }
    else if (c < 0x10000) { o += char(0xE0 | (c >> 12)); o += char(0x80 | ((c >> 6) & 63)); o += char(0x80 | (c & 63)); }
    else { o += char(0xF0 | (c >> 18)); o += char(0x80 | ((c >> 12) & 63)); o += char(0x80 | ((c >> 6) & 63)); o += char(0x80 | (c & 63)); }
  }
  return o;
}
bool intKey(const std::string& k, long long& v) {   // a canonical array index ("0", "17"; not "01" or "-1")
  if (k.empty() || k.size() > 10 || (k.size() > 1 && k[0] == '0')) return false;
  for (char c : k) if (c < '0' || c > '9') return false;
  v = std::stoll(k); return v < 4294967295LL;
}
Json sortedKeys(const Json& o) {   // a JS object's key order: integer keys ascending, then the rest as inserted
  std::vector<std::pair<long long, std::string>> ints; std::vector<std::string> rest;
  for (auto& k : o.keys()) { long long v; if (intKey(k, v)) ints.push_back({v, k}); else rest.push_back(k); }
  std::sort(ints.begin(), ints.end());
  Json r = Json::object();
  for (auto& [v, k] : ints) r.set(k, o[k]);
  for (auto& k : rest) r.set(k, o[k]);
  return r;
}
int indexOf(const int* seats, int id) { for (int i = 0; i < 4; i++) if (seats[i] == id) return i; return -1; }
Json seatsJson(const int* s) { return Json::array({s[0], s[1], s[2], s[3]}); }
}  // namespace

std::vector<int> Lobby::seatsUsed() const { return format == "singles" ? std::vector<int>{0, 1} : std::vector<int>{0, 1, 2, 3}; }
bool Lobby::allPlayers() const { for (int s : seatsUsed()) if (seats[s] < 0) return false; return true; }
Json& Lobby::person(int id) { return people[std::to_string(id)]; }
const Json& Lobby::personC(int id) const { static const Json none; return id >= 0 ? people[std::to_string(id)] : none; }
void Lobby::setPerson(int id, Json p) { people.set(std::to_string(id), std::move(p)); people = sortedKeys(people); }

// ---------------- connecting
void Lobby::open(const std::string& c, bool h, const Json& S) {
  on = true; host = h; code = c; myId.reset(); for (int& s : seats) s = -1; people = Json::object(); inMatch = false;
  status = "Connecting to the game server…";
  if (h) {
    format = S["lobbyFormat"].truthy() ? S["lobbyFormat"].toString() : "doubles"; diff = S["diff"].toString();
    map = S["venue"].truthy() ? S["venue"].toString() : "random"; bestOf = S["bestOf"].truthy() ? S["bestOf"].toString() : "1";
  }
}
void Lobby::leave() {
  autoN.reset(); on = false; inMatch = false; multi = false; idxOfId = Json::object(); ratings = Json();
  tourExpect.reset(); cpuNames = Json(); target.reset(); weatherPick = Json();
}
void Lobby::fail(LobbyOut& o, const std::string& msg) {
  o.fail = msg; o.failWasMatch = inMatch; o.failWasTour = tourExpect.has_value();
  const bool wasTour = tourExpect.has_value();
  leave();
  if (!wasTour) status = msg;
}

// everything arrives through the one socket (host: "<id>|<json>" from a guest, bare JSON from the server)
LobbyOut Lobby::recv(std::string data, const LobbyMe& me, Json& S, const std::function<double()>& random) {
  LobbyOut o;
  if (!on) return o;   // (the browser drops a closed lobby's socket)
  std::optional<int> from;
  if (host) {
    const size_t bar = data.find('|');
    if (bar != std::string::npos && bar > 0 && bar < 6 && std::all_of(data.begin(), data.begin() + long(bar), [](char c) { return c >= '0' && c <= '9'; })) {
      from = std::stoi(data.substr(0, bar)); data = data.substr(bar + 1);
    }
  }
  bool ok; Json m = Json::parse(data, &ok);
  if (!ok || !(m.isObj() || m.isArr())) return o;
  const Json& cm = m;   // (reads: a non-const [] would add the key)
  if (cm["_srv"].truthy()) { if (!from) server(m, me, S, random, o); return o; }   // (only the server's own notes: a guest could forge 'leave' / 'hello')
  if (from && m.isObj()) {
    m.set("_from", *from);
    if (multi) {
      const Json& ix = idxOfId[std::to_string(*from)];
      m.set("_idx", ix);
      static const std::regex DRIVES("^(in|sw|arm|emote|ready|mvpv)$");
      if (ix.isNullish() && std::regex_search(cm["k"].toString(), DRIVES)) return o;   // (an unseated guest can't drive player 1)
    } else m.set("_idx", Json());
  }
  const Json& k = cm["k"]; const std::string ks = k.isStr() ? k.s() : std::string("\x01");
  if ((ks == "lhello" || ks == "lseat") && host && !from) return o;   // (a guest's message always comes as "<id>|...")
  if (ks == "lhello" && host) { hello(*from, m, me, S, random, o); return o; }
  if (ks == "lseat" && host) return seat(*from, cm["seat"], S, random);
  if (ks == "lobby" && !host) {
    const Json& s = cm["seats"]; for (int i = 0; i < 4; i++) seats[i] = s.isArr() && i < int(s.size()) ? s[i].toInt32() : -1;
    people = cm["people"].isObj() ? cm["people"] : Json::object();
    format = cm["format"].toString(); diff = cm["diff"].toString(); map = cm["map"].toString(); bestOf = cm["bestOf"].toString(); ranked = cm["ranked"].truthy();
    return o;
  }
  if (ks == "lerr" && !host && myId && cm["to"].isNum() && cm["to"].d() == *myId) { fail(o, cm["msg"].toString()); return o; }
  if (ks == "lstart" && !host) { startGuest(m, o); return o; }
  if (ks == "tolobby" && !host) return backToRoom();
  o.net.push_back(m);   // match traffic (snapshots, events, inputs, pings)
  return o;
}

void Lobby::server(const Json& m, const LobbyMe& me, Json& S, const std::function<double()>& random, LobbyOut& o) {
  const std::string srv = m["_srv"].toString();
  if (srv == "hello") {
    if (m["id"].isNum()) myId = int(m["id"].d()); else myId.reset();
    status.clear();
    if (host) {
      setPerson(0, Json::obj({{"name", me.name}, {"elo", me.elo}, {"elo2", me.elo2}, {"look", me.look}, {"host", true}}));
      seats[0] = 0; seats[1] = seats[2] = seats[3] = -1;
      broadcast(o); autoCheck(S, random, o);
    } else o.send.push_back(Json::obj({{"k", "lhello"}, {"uid", me.uid}, {"name", me.name}, {"elo", me.elo}, {"elo2", me.elo2}, {"look", me.look}, {"v", me.version}}));
  } else if (srv == "leave" && host) {
    const int id = m["id"].isNum() ? int(m["id"].d()) : -1000;
    const Json p = id != -1000 ? personC(id) : Json(); if (id != -1000) people.erase(std::to_string(id));
    const int st = indexOf(seats, id); if (st >= 0) seats[st] = -1;
    if (inMatch && multi && st >= 0) { o.leftSeat = st; o.leftName = p.isObj() ? p["name"].toString() : "A player"; }   // a CPU takes over their player
    broadcast(o);
  } else if (srv == "left" && !host) fail(o, "The host closed the lobby");
}

// ---------------- host: seats
void Lobby::hello(int id, const Json& m, const LobbyMe& me, Json& S, const std::function<double()>& random, LobbyOut& o) {
  if (!(m["v"].isStr() && m["v"].s() == me.version)) {
    o.send.push_back(Json::obj({{"k", "lerr"}, {"to", id}, {"msg", "Your game is a different version (" + m["v"].toString() + " vs " + me.version + "): reload the page"}}));
    return;
  }
  auto num = [](const Json& v) -> double { if (v.isNullish()) return ELO_START; const double r = jsRound(v.toNumber()); return std::max(0.0, std::isnan(r) || r == 0 ? 0.0 : r); };
  setPerson(id, Json::obj({{"uid", m["uid"].truthy() ? m["uid"] : Json::null()}, {"name", slice16(m["name"].truthy() ? m["name"].toString() : "Player", 20)},
    {"elo", num(m["elo"])}, {"elo2", num(!m["elo2"].isNullish() ? m["elo2"] : m["elo"])}, {"look", m["look"].truthy() ? m["look"] : p2LookDefaults()}}));
  // first free seat, other team first (the usual "you + CPU vs your friend + CPU")
  const std::vector<int> used = seatsUsed();
  for (int s : {1, 2, 3, 0}) if (std::find(used.begin(), used.end(), s) != used.end() && seats[s] == -1) { seats[s] = id; break; }
  broadcast(o); autoCheck(S, random, o); o.tourCheck = true;
}
LobbyOut Lobby::seat(int id, const Json& seatJ, Json&, const std::function<double()>&) {
  LobbyOut o;
  const int s = seatJ.toInt32(); const std::vector<int> used = seatsUsed();
  if (std::find(used.begin(), used.end(), s) == used.end() || seats[s] != -1 || inMatch) return o;
  const int cur = indexOf(seats, id); if (cur >= 0) seats[cur] = -1;
  seats[s] = id; broadcast(o);
  return o;
}
Json Lobby::broadcastMsg() {
  // (singles: anyone sitting in seat 2 / 3 moves to a free singles seat or watches)
  if (format == "singles") for (int s : {2, 3}) if (seats[s] != -1) {
    const int id = seats[s]; seats[s] = -1;
    for (int f : {0, 1}) if (seats[f] == -1) { seats[f] = id; break; }
  }
  return Json::obj({{"k", "lobby"}, {"seats", seatsJson(seats)}, {"people", people}, {"format", format}, {"diff", diff}, {"map", map}, {"bestOf", bestOf}, {"ranked", ranked}});
}
LobbyOut Lobby::set(const std::string& what, const std::string& v, Json& S) {
  LobbyOut o;
  if (what == "format") { format = v; S.set("lobbyFormat", v); }
  else if (what == "diff") diff = v;
  else if (what == "map") map = v;
  else if (what == "bestOf") bestOf = v;
  else if (what == "ranked") ranked = v == "on";
  broadcast(o);
  return o;
}

// ---------------- starting the match
LobbyOut Lobby::start(Json& S, const std::function<double()>& random) { LobbyOut o; startTo(S, random, o); return o; }
void Lobby::startTo(Json& S, const std::function<double()>& random, LobbyOut& o) {
  if (!host) return;
  const std::vector<int> used = seatsUsed(); const bool doubles = format == "doubles";
  std::string mp = map;
  if (std::find(MAP_IDS.begin(), MAP_IDS.end(), mp) == MAP_IDS.end()) mp = MAP_IDS[size_t(std::floor(random() * double(MAP_IDS.size())))];
  const double bo0 = Json(bestOf).toNumber(), bo = std::isnan(bo0) || bo0 == 0 ? 1 : bo0;
  Json cfg = Json::obj({{"diff", diff}, {"target", target ? *target : 11}, {"bestOf", bo}, {"format", doubles ? "doubles" : "singles"},
    {"court", S["court"]}, {"map", mp}, {"weather", weatherPick.truthy() ? weatherPick : Json::null()}});
  Json looks = Json::array(), pnames = Json::array(), ctrl = Json::array(), assign = Json::object(), rat = Json::array();
  const Json& AI = aiLookDefaults();
  for (int s : used) {
    const int id = seats[s]; const Json& p = personC(id); const bool has = p.truthy();
    std::string teamShirt;
    if (s % 2 == 0) { const Json& p0 = personC(seats[0]); const Json& sh = p0.truthy() ? p0["look"]["shirt"] : S["shirt"]; teamShirt = sh.isStr() ? sh.s() : ""; }
    else teamShirt = AI["shirt"].s();
    const Json& shorts = s % 2 == 0 ? S["shorts"] : AI["shorts"];
    looks.push(has ? p["look"] : aiLookFor(lobbyCpuName(s) + std::to_string(s), teamShirt, shorts.isStr() ? shorts.s() : ""));
    const Json cn = cpuNames.isArr() ? cpuNames[s] : cpuNames.isObj() ? cpuNames[std::to_string(s)] : Json();
    pnames.push(has ? p["name"] : cn.truthy() ? cn : Json(lobbyCpuName(s)));
    ctrl.push(!has ? "ai" : id == 0 ? "human" : "remote");
    if (has && id != 0) assign.set(std::to_string(id), s);
    rat.push(has ? (doubles ? (!p["elo2"].isNullish() ? p["elo2"] : p["elo"]) : p["elo"]) : Json(cpuElo(diff)));
  }
  assign = sortedKeys(assign);
  const int myIdx = indexOf(seats, 0);
  const bool rk = ranked && (allPlayers() || autoN.has_value());   // (v2.8 the 2v2 queue fills empty seats with CPUs)
  multi = true; idxOfId = assign; ratings = rat; inMatch = true;
  o.send.push_back(Json::obj({{"k", "lstart"}, {"cfg", cfg}, {"looks", looks}, {"pnames", pnames}, {"assign", assign}, {"ball", S["ballColor"]}, {"elos", rat}, {"ranked", rk}, {"auto", autoN.has_value()}}));
  LobbyStart st; st.mode = "host"; st.cfg = cfg; st.looks = looks; st.pnames = pnames; st.ctrl = ctrl; st.myIdx = myIdx >= 0 ? myIdx : 0; st.elos = rat; st.ranked = rk;
  o.start = st;
}
void Lobby::startGuest(const Json& m, LobbyOut& o) {
  const Json myIdx = myId ? m["assign"][std::to_string(*myId)] : Json();
  if (myIdx.isNullish()) { status = "The match started without you (pick a seat for the next one)"; return; }
  inMatch = true;
  Json ctrl = Json::array();
  for (size_t i = 0; i < m["looks"].size(); i++) ctrl.push(Json(double(i)) == myIdx ? "human" : "remote");
  if (m["auto"].truthy() && !autoN) autoN = 0;
  LobbyStart st; st.mode = "guest"; st.cfg = m["cfg"]; st.ballColor = m["ball"]; st.ranked = m["ranked"].truthy(); st.looks = m["looks"]; st.pnames = m["pnames"];
  st.ctrl = ctrl; st.myIdx = myIdx; st.elos = m["elos"].truthy() ? m["elos"] : Json::null();
  o.start = st;
}
// after a match: everyone back in the lobby (the host decides)
LobbyOut Lobby::backToRoom() {
  LobbyOut o; inMatch = false; multi = false; idxOfId = Json::object(); ratings = Json();
  if (host) o.send.push_back(Json::obj({{"k", "tolobby"}}));
  o.backToRoom = true;
  return o;
}

// ---------------- v2.8 the ranked 2v2 queue's lobby
LobbyOut Lobby::autoOpen(const std::string& c, bool h, int n, const Json& S) {
  autoN = n; open(c, h, S);
  if (h) { format = "doubles"; ranked = true; map = "random"; bestOf = "1"; }
  return {};
}
void Lobby::autoCheck(Json& S, const std::function<double()>& random, LobbyOut& o) {
  if (autoN && host && !inMatch && int(people.size()) >= *autoN) { LobbyOut a = autoStart(false, S, random); for (auto& x : a.send) o.send.push_back(x); if (a.start) o.start = a.start; }
}
LobbyOut Lobby::autoStart(bool, Json& S, const std::function<double()>& random) {
  LobbyOut o;
  if (!autoN || !host || inMatch || !myId) return o;
  std::vector<int> ids; for (auto& k : people.keys()) ids.push_back(int(Json(k).toNumber()));
  auto e2 = [&](int id) { const Json& v = personC(id)["elo2"]; return v.truthy() ? v.toNumber() : 0.0; };
  std::stable_sort(ids.begin(), ids.end(), [&](int a, int b) { return e2(b) - e2(a) < 0; });
  // 4: best + worst vs the middle two · 3: the best (with a CPU) vs the other two · 2: opponents, each with a CPU
  int st[4] = {-1, -1, -1, -1};
  if (ids.size() >= 4) { st[0] = ids[0]; st[2] = ids[3]; st[1] = ids[1]; st[3] = ids[2]; }
  else if (ids.size() == 3) { st[0] = ids[0]; st[1] = ids[1]; st[3] = ids[2]; }
  else { st[0] = ids.empty() ? -1 : ids[0]; if (ids.size() > 1) st[1] = ids[1]; }
  for (int i = 0; i < 4; i++) seats[i] = st[i];
  double sum = 0; for (int id : ids) { const Json& v = personC(id)["elo2"]; sum += v.truthy() ? v.toNumber() : ELO_START; }
  diff = rankedCpuDiff(sum / std::max<double>(1, double(ids.size())));
  broadcast(o); startTo(S, random, o);
  return o;
}

// ---------------- the lobby screen
LobbyView Lobby::view(const Json&) const {
  LobbyView v;
  const std::string n = std::to_string(people.size());
  v.code = code.empty() ? "·····" : code;
  v.status = !status.empty() ? status
    : tourExpect ? "🏆 Tournament match · waiting for everyone in this match to connect (" + n + "/" + std::to_string(*tourExpect) + ")… it starts by itself"
    : autoN ? "🏆 Ranked 2v2 · match found! Waiting for everyone to connect (" + n + "/" + std::to_string(*autoN ? *autoN : 4) + ")…"
    : host ? "Send your friends the code. Click a seat to move; empty seats are the computer." : "Click an open seat to take it. The host starts the match.";
  v.rankedNote = autoN ? "🏆 <b>Ranked 2v2</b>: your 2v2 ELO counts (each team's average; computer players count at their level)."
    : ranked ? (allPlayers() ? "🏆 <b>Ranked</b>: ELO counts for everyone (doubles: each team's average ELO)." : "🏆 <b>Ranked</b> needs a player in every seat (no computer players).") : "";
  auto label = [](const Json& list, const std::string& id, const char* def) { for (auto& o : list.elems()) if (o[0].isStr() && o[0].s() == id) return o[1].toString(); return std::string(def); };
  const std::string lvl = label(OPTS()["diff"], diff, "Amateur");
  const std::vector<int> used = seatsUsed();
  auto seatHtml = [&](int s) -> std::string {
    if (std::find(used.begin(), used.end(), s) == used.end()) return "";
    const int id = seats[s]; const Json& p = personC(id); const bool has = p.truthy(), me = myId && id == *myId;
    std::string h = "<button class=\"seat" + std::string(has ? " taken" : "") + (me ? " me" : "") + "\" data-seat=\"" + std::to_string(s) + "\"><span class=\"sn\">";
    h += has ? esc0(p["name"].toString()) + (me ? " (you)" : "") + (p["host"].truthy() ? " ★" : "") : "CPU · " + lvl;
    h += "</span>\n      <small>";
    if (has) {
      const Json& ev = format == "doubles" && !p["elo2"].isNullish() ? p["elo2"] : !p["elo"].isNullish() ? p["elo"] : Json(ELO_START);
      double e = jsRound(ev.toNumber()); if (std::isnan(e) || e == 0) e = 0;
      h += getRank(e)["name"].toString() + " · " + num(e) + " ELO" + (format == "doubles" ? " (2v2)" : "");
    } else h += autoN ? "computer player" : "open seat · click to take it";
    return h + "</small></button>";
  };
  v.teamA = "<div class=\"teamHead\">Team A</div>" + seatHtml(0) + seatHtml(2);
  v.teamB = "<div class=\"teamHead\">Team B</div>" + seatHtml(1) + seatHtml(3);
  v.hostControls = host && !autoN && !tourExpect;
  v.guestInfoShown = !(host || autoN); v.copyShown = !autoN;
  v.guestInfo = host ? "" : std::string(format == "doubles" ? "Doubles" : "Singles") + " · computer: " + lvl + " · " + label(OPTS()["venue"], map, "Random") + " · " + (bestOf == "3" ? "best of 3" : "to 11");
  v.startDisabled = host && (!myId || (ranked && !allPlayers()));
  return v;
}

}  // namespace pickle
