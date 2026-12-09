#include "pickle/game/tour.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "pickle/game/modes_flow.h"
#include "pickle/game/settings.h"
#include "pickle/game/setup.h"

namespace pickle {

const std::vector<std::string> TOUR_CPU = {"Blaze", "Nova", "Rocco", "Juno", "Kai", "Mira", "Tess", "Ozzy", "Lena", "Vik", "Pia", "Ace", "Remy", "Zane", "Ivy", "Dash"};

uint32_t tourHash(const std::string& s) {
  uint32_t h = 2166136261u;
  for (char16_t c : toUtf16(s)) { h ^= uint32_t(c); h *= 16777619u; }
  return h;
}
std::string tourMatchCode(const std::string& code, int r, int m, const Json& started) {
  double h = tourHash(code + ":" + std::to_string(r) + ":" + std::to_string(m) + ":" + started.toString());
  std::string c; const double n = double(CODE_ABC.size());
  for (int i = 0; i < 5; i++) {
    const double k = std::fmod(h, n);   // (JS %: the sign of h; a negative h gives a negative index: "undefined")
    c += k < 0 ? std::string("undefined") : std::string(1, CODE_ABC[size_t(k)]);
    const int32_t a = int32_t(int64_t(std::floor(h / n))), b = int32_t(tourHash(c + std::to_string(i)));
    h = double(a ^ b);
  }
  return c;
}
Json tourMyInfo(const TourMe& me) { return Json::obj({{"uid", me.uid}, {"name", me.name}, {"look", me.look}, {"elo", me.elo}, {"v", me.version}}); }
Json tourEntrant(const Json& T, const Json& id) {
  const Json& E = id.isNum() && id.d() >= 0 && id.d() == std::floor(id.d()) ? T["entrants"][size_t(id.d())] : Json();
  return E.truthy() ? E : Json::obj({{"name", "?"}, {"members", Json::array()}});
}
static std::vector<Json> membersOf(const Json& E) { return E["members"].isArr() ? E["members"].elems() : std::vector<Json>{}; }
static bool hasMember(const Json& E, const std::string& u) { for (auto& x : membersOf(E)) if (x.isStr() && x.s() == u) return true; return false; }
std::vector<std::string> tourHumans(const Json& T, const Json& M) {
  std::vector<std::string> h;
  for (const Json* E : {&M["a"], &M["b"]}) for (auto& u : membersOf(tourEntrant(T, *E))) if (u.truthy() && T["people"][u.toString()].truthy()) h.push_back(u.toString());
  return h;
}
static std::string num(double v) { return Json(v).toString(); }
static bool arrayIndex(const Json& v, size_t& i) {   // a JS array index: an integer >= 0, or its canonical string ("3", not "03")
  if (v.isNum()) { if (v.d() < 0 || v.d() != std::floor(v.d()) || v.d() > 4e9) return false; i = size_t(v.d()); return true; }
  if (!v.isStr() || v.s().empty() || v.s().size() > 9 || (v.s().size() > 1 && v.s()[0] == '0')) return false;
  for (char c : v.s()) if (c < '0' || c > '9') return false;
  i = size_t(std::stoul(v.s())); return true;
}
static void shuffle(std::vector<Json>& v, const std::function<double()>& random) {   // (see the header)
  for (size_t i = v.size(); i-- > 1;) std::swap(v[i], v[size_t(std::floor(random() * double(i + 1)))]);
}

// ---------------- the channel
void Tournament::leave(bool quiet) { T = Json(); isHost = false; playing = Json(); if (!quiet) msg.clear(); code.reset(); }
void Tournament::create(const std::string& c, const TourMe& me, const Json& S) {
  leave(true);
  code = c; isHost = true; this->me = me.uid;
  T = Json::obj({{"code", c}, {"v", me.version}, {"host", me.uid}, {"format", opt.format}, {"size", Json(opt.size).toNumber()}, {"diff", opt.diff}, {"target", Json(opt.len).toNumber()},
    {"map", S["venue"].truthy() ? S["venue"] : Json("random")}, {"weather", true}, {"people", Json::object()}, {"order", Json::array({me.uid})}, {"status", "lobby"},
    {"rounds", Json::array()}, {"round", 0}, {"entrants", Json::array()}, {"started", 0}});
  T["people"].set(me.uid, tourMyInfo(me));
}
void Tournament::join(const std::string& c) { leave(true); code = c; isHost = false; msg.clear(); }
void Tournament::joinTimeout() {
  if (T.isObj() || !code) return;
  msg = "No tournament with code " + *code + " (check it, or ask your friend to create a new one)"; leave(true);
}
void Tournament::subscribed(const TourMe& me) {
  this->me = me.uid;
  out.push_back({"track", tourMyInfo(me)});
  if (isHost) broadcast(); else out.push_back({"hello", Json::obj({{"uid", me.uid}})});
}
// a bracket from the channel: only the creator's game sends it, same host as before, sane sizes, plain-number scores
static bool tourStateOk(Json& T, const std::string& code, bool isHost, const Json& cur) {
  const Json& t = T;
  if (isHost || !T.isObj() || !(t["code"].isStr() && t["code"].s() == code)) return false;
  if (cur.isObj() && cur["host"] != t["host"]) return false;
  const Json &sz = t["size"], &tg = t["target"];
  if (!(sz.isNum() && (sz.d() == 4 || sz.d() == 8)) || !(tg.isNum() && (tg.d() == 7 || tg.d() == 11)) || !t["rounds"].isArr() || !t["entrants"].isArr()) return false;
  for (auto& rd : T["rounds"].elems()) if (rd.isArr()) for (auto& M : rd.elems()) if (M.isObj() && std::as_const(M)["score"].truthy()) {
    const Json sc = std::as_const(M)["score"];
    if (sc.isArr()) { Json a = Json::array(); for (auto& x : sc.elems()) a.push(x.toInt32()); M.set("score", a); } else M.set("score", Json::null());
  }
  T.set("round", std::as_const(T)["round"].toInt32());
  return true;
}
void Tournament::onState(Json t, const std::string& version) {
  if (!code || !tourStateOk(t, *code, isHost, T)) return;
  const Json& ct = t;
  if (!(ct["v"].isStr() && ct["v"].s() == version)) { msg = "That tournament is on a different game version (" + ct["v"].toString() + "): reload the page"; leave(true); return; }
  T = t; msg.clear();
  autoNext();
}
void Tournament::presence(const Json& state, const std::string& version) {
  if (!code) return;
  Json seen = Json::object();
  for (auto& k : state.keys()) for (auto& p : state[k].elems()) if (p.isObj() && p["uid"].truthy())
    seen.set(p["uid"].toString(), Json::obj({{"uid", p["uid"]}, {"name", jsSlice(p["name"].truthy() ? p["name"].toString() : "Player", 20)}, {"look", p["look"]}, {"elo", p["elo"]}, {"v", p["v"]}}));
  people = seen;
  if (!isHost || !T.isObj()) return;
  const Json& t = T; const Json& sn = seen;
  if (t["status"].toString() == "lobby") {   // the room: everyone here, in the order they arrived
    Json order = t["order"];
    for (auto& uid : sn.keys()) if (!order.includes(Json(uid)) && sn[uid]["v"].isStr() && sn[uid]["v"].s() == version) order.push(uid);
    Json kept = Json::array(); for (auto& u : order.elems()) if (sn[u.toString()].truthy()) kept.push(u);
    T.set("order", kept);
    Json ppl = Json::object(); for (auto& u : kept.elems()) ppl.set(u.toString(), sn[u.toString()]);
    T.set("people", ppl);
  }
  broadcast();
}

// ---------------- the bracket
void Tournament::start(const Rand& random, double nowMs) {
  const Json& t = T;
  if (!T.isObj() || t["status"].toString() != "lobby") return;
  const int per = t["format"].toString() == "2v2" ? 2 : 1, size = t["size"].toInt32();
  std::vector<Json> humans; for (auto& u : t["order"].elems()) if (int(humans.size()) < size * per) humans.push_back(u);
  std::vector<Json> cpus(TOUR_CPU.begin(), TOUR_CPU.end()); shuffle(cpus, random);
  Json entrants = Json::array();
  for (int i = 0; i < size; i++) {
    Json members = Json::array(), names = Json::array(); std::string name;
    for (int k = 0; k < per; k++) { const size_t j = size_t(i * per + k); members.push(j < humans.size() ? humans[j] : Json::null()); }
    for (auto& u : members.elems()) {
      std::string n;
      if (u.truthy()) n = t["people"][u.toString()]["name"].toString(); else { n = "CPU " + cpus.back().toString(); cpus.pop_back(); }
      names.push(n); name += (name.empty() && names.size() == 1 ? "" : " + ") + n;
    }
    entrants.push(Json::obj({{"id", i}, {"members", members}, {"names", names}, {"name", name}}));
  }
  // seed: humans spread out (so friends don't all meet in round 1), the rest random
  const Json& ce = entrants;
  auto humansIn = [&](int id) { int n = 0; for (auto& u : ce[id]["members"].elems()) if (u.truthy()) n++; return n; };
  std::vector<Json> order; for (int i = 0; i < size; i++) order.push_back(i);
  shuffle(order, random);
  std::stable_sort(order.begin(), order.end(), [&](const Json& a, const Json& b) { return humansIn(b.toInt32()) - humansIn(a.toInt32()) < 0; });
  std::vector<int> slots(size_t(size), 0); const int step = size / 2;
  for (int k = 0; k < size; k++) slots[size_t(k < step ? k * 2 : (k - step) * 2 + 1)] = order[size_t(k)].toInt32();
  T.set("entrants", entrants); T.set("rounds", Json::array({Json::array()})); T.set("round", 0); T.set("status", "running"); T.set("started", nowMs);
  for (int m = 0; m < size / 2; m++) T["rounds"][0].push(Json::obj({{"a", slots[size_t(2 * m)]}, {"b", slots[size_t(2 * m + 1)]}, {"w", Json::null()}, {"score", Json::null()}}));
  resolveCpu(random); broadcast(); autoNext();
}
void Tournament::resolveCpu(const Rand& random) {   // computer-only matches are decided at once
  const Json& t = T; const int round = t["round"].toInt32(); const int target = t["target"].toInt32();
  if (t["rounds"][size_t(round)].isArr())
    for (auto& M : T["rounds"][size_t(round)].elems()) if (!std::as_const(M)["w"].truthy() && tourHumans(T, M).empty()) {
      const std::string w = random() < 0.5 ? "a" : "b"; const double lo = std::floor(random() * (target - 1));
      M.set("w", w); M.set("score", w == "a" ? Json::array({target, lo}) : Json::array({lo, target}));
    }
  advance(random);
}
void Tournament::decide(const Json& r, const Json& m, const Json& w, const Json& score, const Rand& random) {
  const Json& t = T;
  if (!T.isObj() || t["status"].toString() != "running") return;
  size_t ri, mi; if (!arrayIndex(r, ri) || !arrayIndex(m, mi)) return;   // (T.rounds[r][m]: a number or a numeric string)
  if (!t["rounds"][ri][mi].isObj()) return;
  Json& M = T["rounds"][ri][mi];
  if (std::as_const(M)["w"].truthy()) return;
  const std::string W = w.isStr() && w.s() == "b" ? "b" : "a"; M.set("w", W);
  const int target = t["target"].toInt32();
  if (score.isArr() && score.size() == 2) M.set("score", Json::array({score[0].toInt32(), score[1].toInt32()}));
  else { const double x = std::floor(random() * target); M.set("score", W == "a" ? Json::array({target, x}) : Json::array({x, target})); }
  advance(random); broadcast(); autoNext();
}
void Tournament::advance(const Rand& random) {
  const Json& t = T; const int round = t["round"].toInt32(); const Json rd = t["rounds"][size_t(round)];
  for (auto& M : rd.elems()) if (!M["w"].truthy()) return;
  std::vector<Json> winners; for (auto& M : rd.elems()) winners.push_back(M["w"].toString() == "a" ? M["a"] : M["b"]);
  if (winners.size() == 1) { T.set("status", "done"); T.set("champion", winners[0]); return; }
  T.set("round", round + 1); Json next = Json::array();
  for (size_t i = 0; i < winners.size(); i += 2) next.push(Json::obj({{"a", winners[i]}, {"b", i + 1 < winners.size() ? winners[i + 1] : Json()}, {"w", Json::null()}, {"score", Json::null()}}));
  Json& rounds = T["rounds"]; while (int(rounds.size()) <= round + 1) rounds.push(Json()); rounds[size_t(round + 1)] = next;
  resolveCpu(random);
}
// a match of mine is ready: say so
void Tournament::autoNext() {
  const Json& t = T;
  if (!T.isObj() || t["status"].toString() != "running" || playing.truthy() || inGame) return;
  for (auto& M : t["rounds"][size_t(t["round"].toInt32())].elems())
    if (!M["w"].truthy() && (hasMember(tourEntrant(T, M["a"]), me) || hasMember(tourEntrant(T, M["b"]), me))) {
      msg = "Your match is ready: " + tourEntrant(T, M["a"])["name"].toString() + " vs " + tourEntrant(T, M["b"])["name"].toString();
      return;
    }
}

// ---------------- playing a bracket match
std::optional<TourPlay> Tournament::play(int r, int m, double nowMs) {
  const Json& T = this->T;   // (reads only)
  if (r < 0 || m < 0) return std::nullopt;
  const Json& M = T["rounds"][size_t(r)][size_t(m)];
  if (r < 0 || m < 0 || !T.isObj() || !M.isObj() || M["w"].truthy() || playing.truthy()) return std::nullopt;
  const Json A = tourEntrant(T, M["a"]), B = tourEntrant(T, M["b"]); const std::vector<std::string> humans = tourHumans(T, M);
  const int mySide = hasMember(A, me) ? 0 : 1; const bool doubles = T["format"].toString() == "2v2";
  Json info = Json::obj({{"r", r}, {"m", m}, {"code", T["code"]}, {"a", M["a"]}, {"b", M["b"]}});
  TourPlay p;
  if (humans.size() <= 1) {   // just me: offline against the computer team (I'm always seat 0 here, so flip a / b if needed)
    const Json &mine = mySide == 0 ? A : B, &opp = mySide == 0 ? B : A;
    info.set("flip", mySide == 1);
    Json partner = Json::null();
    if (doubles) { int at = -1; const auto mm = membersOf(mine); for (size_t i = 0; i < mm.size(); i++) if (mm[i].isStr() && mm[i].s() == me) { at = int(i); break; } partner = mine["names"][at == 0 ? 1 : 0]; }
    playing = info; p.offline = true;
    p.startOpts = Json::obj({{"format", doubles ? "doubles" : "singles"}, {"diff", T["diff"]}, {"map", T["map"]}, {"weather", T["weather"]}, {"bestOf", 1},
      {"oppNames", doubles ? opp["names"] : Json::array({opp["names"][0], opp["names"][0]})}, {"partnerName", partner}, {"teamName", opp["name"]}, {"modeId", "tour"},
      {"modeCfg", Json::obj({{"target", T["target"]}})}, {"tour", info}});
    return p;
  }
  // a lobby on the match server; the first human of the match (bracket order) hosts it
  std::vector<std::string> order;
  for (const Json* E : {&A, &B}) for (auto& u : membersOf(*E)) if (u.truthy() && T["people"][u.toString()].truthy()) order.push_back(u.toString());
  const auto am = membersOf(A), bm = membersOf(B);
  auto mem = [](const std::vector<Json>& v, size_t i) { return i < v.size() ? v[i] : Json(); };
  const Json seats = doubles ? Json::array({mem(am, 0), mem(bm, 0), mem(am, 1), mem(bm, 1)}) : Json::array({mem(am, 0), mem(bm, 0), Json::null(), Json::null()});
  info.set("seatsUid", seats); info.set("expect", double(order.size())); info.set("t0", nowMs);
  playing = info;
  p.lobbyCode = tourMatchCode(T["code"].toString(), r, m, T["started"]); p.lobbyHost = !order.empty() && order[0] == me;
  return p;
}
void Tournament::openLobby(Lobby& L, const TourPlay& p, Json& S, const Rand& random) const {
  L.open(p.lobbyCode, p.lobbyHost, S);
  L.tour = playing;
  if (p.lobbyHost) {
    L.format = T["format"].toString() == "2v2" ? "doubles" : "singles"; L.diff = T["diff"].toString(); L.map = T["map"].toString(); L.bestOf = "1"; L.ranked = false;
    L.target = T["target"].toInt32(); L.weatherPick = T["weather"].truthy() ? weatherPick(T["map"].toString(), random) : Json::null();
  }
}
// lobby host: everyone of the match is in -> seat them as the bracket says and start
LobbyOut tourLobbyCheck(const Tournament& tour, Lobby& L, Json& S, const std::function<double()>& random) {
  if (!L.tour.truthy() || !L.host || L.inMatch) return {};
  if (double(L.people.size()) >= std::as_const(L.tour)["expect"].toNumber()) return tourLobbyStart(tour, L, S, random);
  return {};
}
LobbyOut tourLobbyStart(const Tournament& tour, Lobby& L, Json& S, const std::function<double()>& random) {
  const Json info = L.tour;
  if (!info.truthy() || !L.host || L.inMatch || !L.myId) return {};
  Json byUid = Json::object();
  for (auto& id : L.people.keys()) { const Json& p = std::as_const(L.people)[id]; if (p["uid"].truthy()) byUid.set(p["uid"].toString(), Json(id).toNumber()); }
  byUid.set(tour.me, 0);
  const Json& bu = byUid;
  Json cpuNames = Json::array();
  for (int s = 0; s < 4; s++) {
    const Json& u = info["seatsUid"][s];
    L.seats[s] = u.truthy() && !bu[u.toString()].isNullish() ? bu[u.toString()].toInt32() : -1;
    const Json E = tourEntrant(tour.T, s % 2 == 0 ? info["a"] : info["b"]);
    cpuNames.push(u.truthy() ? Json::null() : E["names"][s < 2 ? 0 : 1]);
  }
  L.cpuNames = cpuNames;
  LobbyOut o; o.send.push_back(L.broadcastMsg());
  LobbyOut st = L.start(S, random); for (auto& x : st.send) o.send.push_back(x); o.start = st.start;
  return o;
}
// results card: report, then "Back to tournament"
Tournament::Over Tournament::gameOver(const Json& info, int w, bool won, int s0, int s1, bool inLobby, bool lobbyHost, const Rand& random) {
  Over r;
  if (!info.truthy() || !T.isObj()) return r;
  const bool flip = info["flip"].truthy(); const int side = flip ? 1 - w : w;
  const Json sc = flip ? Json::array({s1, s0}) : Json::array({s0, s1});
  if (!inLobby || lobbyHost) {
    const Json p = Json::obj({{"r", info["r"]}, {"m", info["m"]}, {"w", side == 0 ? "a" : "b"}, {"score", sc}});
    if (isHost) decide(p["r"], p["m"], p["w"], p["score"], random); else if (code) out.push_back({"result", p});
  }
  r.shown = true; r.resSub = "Tournament " + std::as_const(T)["code"].toString() + " · " + (won ? "you go through!" : "knocked out"); r.rematch = "Back to tournament";
  return r;
}
bool Tournament::rematch(Json& tourInfo, Lobby* L) {
  if (!tourInfo.truthy() || !T.isObj()) return false;
  tourInfo = Json(); playing = Json();
  if (L) { L->tour = Json(); L->leave(); }
  inGame = false; autoNext();   // (after quitToMenu: not in a match any more)
  return true;
}

// ---------------- the screen
std::string Tournament::bracketHtml() const {
  auto roundName = [](int r, int n) { return n - r == 1 ? "Final" : n - r == 2 ? "Semi-finals" : "Quarter-finals"; };
  const int size = T["size"].toInt32(), nRounds = int(std::log2(size)); const std::string status = T["status"].toString();
  std::string h;
  if (status == "done") {
    const Json C = tourEntrant(T, T["champion"]);
    h = "<div class=\"card trChamp\">🏆 <b>" + esc0(C["name"].toString()) + "</b> win" + (T["format"].toString() == "2v2" ? "" : "s") + " the tournament!" + (hasMember(C, me) ? " That's you!" : "") + "</div>";
  }
  h += "<div class=\"trBracket\">";
  for (int r = 0; r < nRounds; r++) {
    const Json& rd = T["rounds"][size_t(r)];
    h += "<div class=\"trRound\"><div class=\"trRoundName\">" + std::string(roundName(r, nRounds)) + "</div>";
    const int count = size / (1 << (r + 1));
    for (int m = 0; m < count; m++) {
      const Json& M = rd[size_t(m)];
      if (!M.truthy()) { h += "<div class=\"trMatch tbd\"><div class=\"trE\">—</div><div class=\"trE\">—</div></div>"; continue; }
      const Json A = tourEntrant(T, M["a"]), B = tourEntrant(T, M["b"]); const bool mine = hasMember(A, me) || hasMember(B, me);
      const std::string w = M["w"].isStr() ? M["w"].s() : ""; const bool decided = M["w"].truthy();
      auto row = [&](const Json& E, const char* k) {
        std::string s = "<div class=\"trE" + std::string(w == k ? " win" : decided ? " lose" : "") + (hasMember(E, me) ? " me" : "") + "\"><span>" + esc0(E["name"].toString()) + "</span><b>";
        if (M["score"].truthy()) s += M["score"][std::string(k) == "a" ? 0 : 1].toString();
        return s + "</b></div>";
      };
      h += "<div class=\"trMatch" + std::string(mine && !decided ? " mine" : "") + "\">" + row(A, "a") + row(B, "b");
      if (!decided && r == T["round"].toInt32() && status == "running") {
        const auto humans = tourHumans(T, M); const std::string rm = "data-r=\"" + std::to_string(r) + "\" data-m=\"" + std::to_string(m) + "\"";
        if (mine) h += "<button class=\"btn small primary\" data-play " + rm + ">" + (playing.truthy() ? "In progress…" : "Play your match →") + "</button>";
        else h += "<div class=\"trSt\">" + std::string(humans.size() ? "Being played…" : "Computer match") + "</div>";
        if (isHost && humans.size() && !mine) h += "<button class=\"btn small ghost\" data-skip " + rm + ">Decide by computer</button>";
      }
      h += "</div>";
    }
    h += "</div>";
  }
  return h + "</div>";
}
std::string Tournament::bodyHtml(const Json& S) const {
  auto label = [](const Json& list, const Json& id, const char* def) { for (auto& o : list.elems()) if (o[0] == id) return o[1].toString(); return std::string(def); };
  if (!code) {   // create / join
    return "<div class=\"trHome\"><div class=\"card\"><h3>Create a tournament</h3>"
      "<div class=\"field\"><label>Format</label><div class=\"seg\" id=\"trFmt\"></div></div><div class=\"field\"><label>Size</label><div class=\"seg\" id=\"trSize\"></div></div>"
      "<div class=\"field\"><label>Computer players</label><div class=\"seg\" id=\"trDiff\"></div></div><div class=\"field\"><label>Length</label><div class=\"seg\" id=\"trLen\"></div></div>"
      "<p class=\"note\">Venue: your Quick match choice (" + esc0(label(OPTS()["venue"], S["venue"], "Random")) + "). The weather is random for every match.</p>"
      "<button class=\"btn primary big\" id=\"trCreate\">Create tournament</button></div>"
      "<div class=\"card\"><h3>Join a tournament</h3><p class=\"note\">Ask your friend for the 5-character code.</p><div class=\"row\"><input class=\"codein small\" id=\"trCode\" maxlength=\"6\" placeholder=\"CODE\" autocomplete=\"off\" spellcheck=\"false\"><button class=\"btn\" id=\"trJoin\">Join</button></div>"
      "<p class=\"note" + std::string(msg.empty() ? " hidden" : "") + "\" id=\"trMsg\">" + esc0(msg) + "</p></div></div>";
  }
  if (!T.isObj()) return "<div class=\"card\"><h3>Joining " + esc0(*code) + "…</h3><p class=\"note\">" + esc0(msg.empty() ? "Looking for the tournament" : msg) + "</p></div>";
  const bool d2 = T["format"].toString() == "2v2";
  std::string html = "<div class=\"lbHead\"><div><div class=\"kicker\">Tournament code</div><div class=\"bigcode\">" + esc0(T["code"].toString()) + "</div></div>"
    "<div class=\"trInfo\">" + std::string(d2 ? "2v2 doubles" : "1v1 singles") + " · " + T["size"].toString() + " entries · computer: " + esc0(label(OPTS()["diff"], T["diff"], "")) + " · games to " + T["target"].toString() + "</div></div>";
  if (!msg.empty()) html += "<p class=\"note\">" + esc0(msg) + "</p>";
  if (T["status"].toString() == "lobby") {
    const Json& ppl = T["people"]; const double cap = T["size"].toNumber() * (d2 ? 2 : 1);
    html += "<div class=\"card\"><h3>Players (" + std::to_string(ppl.size()) + " / " + num(cap) + ")</h3><div class=\"trPeople\">";
    for (auto& k : ppl.keys()) {
      const Json& p = ppl[k];
      html += "<span class=\"chip" + std::string(p["uid"].isStr() && p["uid"].s() == me ? " on" : "") + "\">" + esc0(p["name"].toString()) + (p["uid"] == T["host"] ? " ★" : "") + "</span>";
    }
    html += "</div><p class=\"note\">" + std::string(d2 ? "Teams are made in the order players joined (1st + 2nd, 3rd + 4th…). " : "") + "Empty spots are computer players.</p>" +
      (isHost ? "<button class=\"btn primary big\" id=\"trStart\"" + std::string(double(ppl.size()) > cap ? " disabled" : "") + ">Start tournament →</button>" : std::string("<p class=\"note\">Waiting for the host to start…</p>")) + "</div>";
  } else html += bracketHtml();
  return html;
}

}  // namespace pickle
