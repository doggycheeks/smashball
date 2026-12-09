// PickleGame: port of src/spectate.js + src/specwalk.js (see spectate.h).
#include "pickle/game/spectate.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <utility>
#include "pickle/constants.h"
#include "pickle/game/lobby.h"
#include "pickle/game/modes_flow.h"
#include "pickle/game/netproto.h"
#include "pickle/game/profile.h"
#include "pickle/game/ranking.h"
#include "pickle/game/settings.h"

namespace pickle {

namespace {
const char* QUEUE_KEYS[3][2] = {{"casual", "Casual 1v1"}, {"ranked", "Ranked 1v1"}, {"ranked2", "Ranked 2v2"}};
const char* queueName(const std::string& k) { for (auto& q : QUEUE_KEYS) if (k == q[0]) return q[1]; return nullptr; }
std::string str(const Json& v) { return v.toString(); }
std::string orStr(const Json& v, const std::string& dflt) { return v.truthy() ? v.toString() : dflt; }
// a viewer id as an object key (Watch.names / Watch.sids are keyed by the numeric 'from')
bool idxKey(const Json& v, long long& k) {
  const std::string s = v.toString();
  if (s.empty() || s.size() > 15 || (s.size() > 1 && s[0] == '0')) return false;
  for (char c : s) if (c < '0' || c > '9') return false;
  k = std::atoll(s.c_str()); return true;
}
bool validRank(const Json& r) {   // RANKS[r] exists (r: a number or a string naming an index)
  if (r.isNum()) { const double d = r.d(); return d >= 0 && d < RANK_COUNT && d == std::floor(d); }
  long long k; return r.isStr() && idxKey(r, k) && k < RANK_COUNT;
}
Json rankOr(const Json& r, const Json& elo) { return validRank(r) ? rankJson(int(r.toNumber())) : getRank(elo.toNumber()); }
Json jsAdd(const Json& a, const Json& b) { return a.isStr() || b.isStr() ? Json(a.toString() + b.toString()) : Json(a.toNumber() + b.toNumber()); }   // a + b
const char* const COLLATE = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ";
// U+00C0..U+017F: the base letter ('?' = not a letter) - accented Latin letters sort with their base letter
const char* const LATIN_BASE = "aaaaaaaceeeeiiiidnooooo?ouuuuytsaaaaaaaceeeeiiiidnooooo?ouuuuytyaaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiiijjkkkllllllllllnnnnnnnnnoooooooorrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzzs";
long latinLower(long cp) {   // toLowerCase for U+00C0..U+017F (the accent is compared on lowercased text)
  if (cp >= 0xC0 && cp <= 0xDE && cp != 0xD7) return cp + 0x20;
  if (cp == 0x178) return 0xFF;
  const bool even = cp % 2 == 0;
  if ((cp >= 0x100 && cp <= 0x137 && even) || (cp >= 0x14A && cp <= 0x177 && even) || (cp >= 0x139 && cp <= 0x148 && !even) || (cp >= 0x179 && cp <= 0x17E && !even)) return cp + 1;
  return cp;
}
long asciiWeight(char c) { if (c >= 'A' && c <= 'Z') c = char(c + 32); return long(std::string(COLLATE).find(c)) * 1000000; }   // (room between characters for the emoji)
// s's collation elements, {primary, secondary}; control characters are ignored. ASCII: ICU's root order; emoji: among
// the symbols (after '~', before '$'); accented Latin letters: their base letter + the accent (lowercased) as a tie
// break; ß / æ / œ / ĳ / ŀ expand like ICU's (ss, ae, oe, ij, l·), ĸ sorts after q, þ after z; anything else after
// the letters by code point.
std::vector<std::pair<long, long>> collation(const std::string& s) {
  std::vector<std::pair<long, long>> out;
  for (size_t i = 0; i < s.size();) {
    const unsigned char c = s[i];
    if (c < 0x80) { i++; if (c >= 32 && c != 127) out.push_back({asciiWeight(char(c)), 0}); continue; }
    const int n = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1;
    long cp = n == 1 ? c : n == 2 ? c & 0x1F : n == 3 ? c & 0x0F : c & 0x07;
    for (int k = 1; k < n && i + size_t(k) < s.size(); k++) cp = (cp << 6) | (s[i + size_t(k)] & 0x3F);
    i += size_t(n);
    const long lc = latinLower(cp), acc = 1 + lc;
    const auto two = [&](char x, long w2) { out.push_back({asciiWeight(x), acc}); out.push_back({w2, 0}); };
    if (lc == 0xDF) two('s', asciiWeight('s'));
    else if (lc == 0xE6) two('a', asciiWeight('e'));
    else if (lc == 0x153) two('o', asciiWeight('e'));
    else if (lc == 0x133) two('i', asciiWeight('j'));
    else if (lc == 0x140) two('l', asciiWeight('.') + 1);   // (l + a middle dot: between '.' and the apostrophe)
    else if (lc == 0x138) out.push_back({asciiWeight('q') + 1, 0});
    else if (lc == 0xFE) out.push_back({asciiWeight('z') + 2, 0});
    else if (cp >= 0xC0 && cp <= 0x17F && LATIN_BASE[cp - 0xC0] != '?') out.push_back({asciiWeight(LATIN_BASE[cp - 0xC0]), acc});
    else if ((cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2600 && cp <= 0x27BF)) out.push_back({asciiWeight('~') + 1 + cp - 0x2600, 0});
    else out.push_back({1000000000000L + cp, 0});
  }
  return out;
}
}  // namespace

std::string specRandId(int n, const std::function<double()>& random) {
  static const char* A = "0123456789abcdefghijklmnopqrstuvwxyz";
  std::string s; for (int i = 0; i < n; i++) s += A[int(std::floor(random() * 36))]; return s;
}
std::string friendsAnonId(const std::function<double()>& random) { return "anon-" + specRandId(10, random); }

int localeCompareLower(const std::string& a, const std::string& b) {
  const auto A = collation(a), B = collation(b);
  for (size_t i = 0; i < A.size() && i < B.size(); i++) if (A[i].first != B[i].first) return A[i].first < B[i].first ? -1 : 1;
  if (A.size() != B.size()) return A.size() < B.size() ? -1 : 1;
  for (size_t i = 0; i < A.size(); i++) if (A[i].second != B[i].second) return A[i].second < B[i].second ? -1 : 1;   // (accents only break ties)
  return 0;
}

double jsFixed2(double x) {
  if (std::isnan(x)) return NAN;
  if (std::fabs(x) >= 1e21) return x;
  const double a = std::fabs(x), y8 = a * 8;
  double r;
  if (a < 1e13 && y8 == std::floor(y8) && std::fmod(y8, 2) == 1) r = (std::floor(a * 100) + 1) / 100;   // an exact tie: toFixed takes the larger
  else { char buf[64]; std::snprintf(buf, sizeof buf, "%.2f", a); r = std::strtod(buf, nullptr); }
  return x < 0 ? -r : r;
}

std::string encodeURIComponent(const std::string& s) {
  static const char* H = "0123456789ABCDEF";
  std::string o;
  for (unsigned char c : s) {
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || std::string("-_.!~*'()").find(char(c)) != std::string::npos) o += char(c);
    else { o += '%'; o += H[c >> 4]; o += H[c & 15]; }
  }
  return o;
}

// ---------------------------------------------------------------- presence
Presence myPresence(const PresenceCtx& c) {
  if (c.inMatch && c.mode == "watch") return {"watch", "Watching " + (c.specWho.empty() ? std::string("a match") : c.specWho), Json(), Json::null()};
  if (c.inMatch) return {"match", c.matchDesc, Json(), c.watchKey};
  if (!c.queue.empty()) { const char* q = queueName(c.queue); return {"queue", "In queue · " + std::string(q ? q : "Quick match"), Json(c.queue), Json::null()}; }
  if (c.lobbyOn) return {"queue", c.lobbyAuto ? "In queue · Ranked 2v2" : "In a lobby", Json(c.lobbyAuto ? "ranked2" : "lobby"), Json::null()};
  return {"menu", "In the menus", Json(), Json::null()};
}

std::string matchDesc(const MatchDescCtx& c) {
  const bool dbl = c.players > 2;
  std::string diff;
  if (c.cfg.truthy()) for (const Json& d : OPTS()["diff"].elems()) if (d[0] == c.cfg["diff"]) { diff = d[1].toString(); break; }
  if (c.mode == "tutorial") return "Tutorial";
  if (c.cfg.truthy() && c.cfg["practice"].truthy()) return "Practice";
  if (c.mode == "local") return "Local 2 players";
  if (c.kind == "career") return "Career";
  if (c.kind == "ranked") return c.mode == "single" ? "Ranked vs CPU" : dbl ? "Ranked 2v2" : "Ranked match";
  if (c.lobby) return std::string("Online lobby") + (dbl ? " · 2v2" : "");
  if (c.mode == "host" || c.mode == "guest") return "Online vs " + (c.peerName.empty() ? std::string("a friend") : c.peerName);
  return "vs CPU" + (diff.empty() ? std::string() : " · " + diff) + (dbl ? " · 2v2" : "");
}

Json presencePayload(bool anon, const std::string& id, const std::string& cloudName, const Json& S, const std::string& version, const Presence& p, double nowMs) {
  return Json::obj({{"id", id}, {"anon", anon}, {"n", anon ? orStr(S["guestName"], "Guest") : cloudName.empty() ? std::string("Player") : cloudName},
    {"v", version}, {"st", p.st}, {"q", p.q.truthy() ? p.q : Json::null()}, {"d", p.d}, {"wk", anon ? Json::null() : p.wk.truthy() ? p.wk : Json::null()},
    {"av", S["avatar"].truthy() ? S["avatar"] : Json("🥒")}, {"ab", S["avatarBg"].truthy() ? S["avatarBg"] : Json("#5ec4ad")}, {"t", nowMs}});
}

FriendStatus friendStatus(const Json& f) {
  const Json& on = f["on"];
  if (!on.truthy()) return {"off", "Offline"};
  const std::string st = on["st"].isStr() ? on["st"].s() : "";
  if (st == "match") return {"play", "Playing · " + orStr(on["d"], "a match")};
  if (st == "queue") return {"queue", orStr(on["d"], "In queue")};
  if (st == "watch") return {"on", orStr(on["d"], "Spectating")};
  return {"on", "Online"};
}
CanWatch canWatch(const Json& f, const std::string& version) {
  const Json& on = f["on"];
  if (!on.truthy() || on["st"] != Json("match")) return {false, ""};
  if (on["v"] != Json(version)) return {false, "They're on v" + str(on["v"]) + " and you're on v" + version + ": you both need the same version to spectate."};
  if (!on["wk"].truthy()) return {false, "Their match can't be watched right now (connecting to the game server…)."};
  return {true, ""};
}
std::string friendRank(const Json& f, bool two) {
  const Json& g = f[two ? "games2" : "games"]; const Json& e = f[two ? "elo2" : "elo"]; const Json& r = f[two ? "rank2" : "rank"];
  if (!g.truthy()) return "Unranked";
  const Json rk = rankOr(r, e);
  return g.toNumber() < PLACEMENT_GAMES ? "In placement" : rk["name"].toString() + " · " + str(e) + " ELO";
}

void Friends::sync(const Json& state) {
  Json on = Json::object();
  for (const std::string& k : state.keys()) {
    const Json& metas = state[k];
    const Json* m = nullptr;
    for (const Json& x : metas.elems()) if (x["wk"].truthy()) { m = &x; break; }
    if (!m) for (const Json& x : metas.elems()) if (x["st"] == Json("match")) { m = &x; break; }
    if (!m && metas.size()) m = &metas.elems().back();
    if (m && m->truthy() && (*m)["id"].truthy()) on.set((*m)["id"].toString(), *m);
  }
  online = on;
}
Json Friends::allOnline() const {
  Json out = Json::array();
  for (const std::string& k : online.keys()) if (online[k]["id"] != Json(key)) out.push(online[k]);
  return out;
}
Json Friends::onlineList() const {
  Json out = Json::array();
  const Json everyone = allOnline();
  for (const Json& m : everyone.elems()) if (!m["anon"].truthy()) out.push(m);
  return out;
}
OnlineSummary Friends::summary(const Presence& mine) const {
  std::vector<Json> all;
  if (chOn) for (const std::string& k : online.keys()) all.push_back(online[k]);
  if (chOn && std::none_of(all.begin(), all.end(), [&](const Json& m) { return m["id"] == Json(key); }))
    all.push_back(Json::obj({{"id", key}, {"st", mine.st}, {"q", mine.q}}));
  OnlineSummary o; o.n = int(all.size());
  for (const Json& m : all) {
    if (m["st"] == Json("queue") && m["q"].truthy()) {
      const std::string q = m["q"].toString(); bool found = false;
      for (auto& p : o.q) if (p.first == q) { p.second++; found = true; }
      if (!found) o.q.push_back({q, 1});
    }
    if (m["st"] == Json("match")) o.playing++;
    if (m["st"] == Json("watch")) o.watching++;
  }
  return o;
}
std::string Friends::onlineText(bool longText, const Presence& mine) const {
  const OnlineSummary o = summary(mine);
  if (!o.n) return "";
  std::string qs;
  for (size_t i = 0; i < o.q.size(); i++) {
    const char* nm = queueName(o.q[i].first);
    qs += (i ? " · " : "") + std::to_string(o.q[i].second) + " " + (nm ? std::string(nm) : o.q[i].first == "lobby" ? std::string("in lobbies") : o.q[i].first);
  }
  return std::to_string(o.n) + " player" + (o.n == 1 ? "" : "s") + " online" + (o.playing ? " · " + std::to_string(o.playing) + " in a match" : "") +
    (longText && !qs.empty() ? " · queuing: " + qs : "");
}
void Friends::loaded(const Json& rows, const std::string& myId) {
  err = ""; Json out = Json::array();
  for (const Json& r : rows.elems()) {
    if (r["id"] == Json(myId)) continue;
    const auto n0 = [&](const char* k) { const double v = r[k].toNumber(); return std::isnan(v) || v == 0 ? 0.0 : v; };
    out.push(Json::obj({{"id", r["id"]}, {"name", r["username"]}, {"xp", n0("xp")}, {"elo", r["elo"].isNullish() ? Json(ELO_START) : Json(jsRound(r["elo"].toNumber()))},
      {"rank", r["rank"].isNullish() ? Json::null() : Json(r["rank"].toNumber())}, {"games", n0("games")}, {"king", r["king"].truthy()},
      {"elo2", r["elo2"].isNullish() ? Json(ELO_START) : Json(jsRound(r["elo2"].toNumber()))}, {"rank2", r["rank2"].isNullish() ? Json::null() : Json(r["rank2"].toNumber())},
      {"games2", n0("games2")}, {"av", r["av"].truthy() ? r["av"] : Json("🥒")}, {"ab", r["ab"].truthy() ? r["ab"] : Json("#5ec4ad")}}));
  }
  list = out; loading = false;
}
Json Friends::all() const {
  std::vector<Json> out;
  for (const Json& f : list.elems()) {
    Json x = f; const Json& on = online[f["id"].toString()];
    x.set("on", on.truthy() ? on : Json::null()); out.push_back(x);
  }
  const Json listed = onlineList();
  for (const Json& m : listed.elems())
    if (std::none_of(out.begin(), out.end(), [&](const Json& f) { return f["id"] == m["id"]; }))
      out.push_back(Json::obj({{"id", m["id"]}, {"name", m["n"]}, {"xp", 0}, {"elo", ELO_START}, {"rank", Json::null()}, {"games", 0},
        {"av", m["av"].truthy() ? m["av"] : Json("🥒")}, {"ab", m["ab"].truthy() ? m["ab"] : Json("#5ec4ad")}, {"on", m}}));
  const auto w = [](const Json& f) { return !f["on"].truthy() ? 2 : f["on"]["st"] == Json("match") ? 0 : 1; };
  std::stable_sort(out.begin(), out.end(), [&](const Json& a, const Json& b) {
    const int d = w(a) - w(b); if (d) return d < 0;
    return localeCompareLower(a["name"].toString(), b["name"].toString()) < 0;
  });
  Json r = Json::array(); for (auto& f : out) r.push(f); return r;
}
FriendsView Friends::view(bool onlineOk, bool signedIn, const std::string& version, const Presence& mine) const {
  FriendsView v; v.refreshShown = onlineOk && signedIn;
  if (!onlineOk) { v.note = "Friends need an internet connection."; return v; }
  if (!signedIn) {
    v.note = "Sign in to see your friends: everybody with an account is on your list, and you can watch anyone who's playing.";
    v.list = "<button class=\"btn primary\" id=\"frSign\">Sign in / create account</button>"; return v;
  }
  const Json everyone = all(); int on = 0; for (const Json& f : everyone.elems()) if (f["on"].truthy()) on++;
  const std::string ot = onlineText(true, mine);
  v.note = (!msg.empty() ? "<span class=\"bad\">" + esc0(msg) + "</span><br>" : "") +
    (!err.empty() ? "<span class=\"bad\">" + esc0(err) + "</span>" : !list.truthy() && loading ? std::string("Loading…") :
      "<b>" + esc0(ot.empty() ? "Nobody else online" : ot) + "</b><br>Everybody with an account is your friend. <b>" + std::to_string(on) +
      "</b> online now. Click a friend to see their profile; if they're in a match you can spectate it.");
  for (size_t i = 0; i < everyone.size(); i++) {
    const Json& f = everyone[i]; const FriendStatus s = friendStatus(f); const CanWatch w = canWatch(f, version); const int L = levelOf(f["xp"].toNumber()).level;
    v.list += "<button class=\"frRow " + s.cls + "\" data-i=\"" + std::to_string(i) + "\"><span class=\"frAv\" style=\"background:" + esc0(str(f["ab"])) + "\">" + esc0(str(f["av"])) +
      "</span>\n      <span class=\"frMain\"><b>" + esc0(str(f["name"])) + "</b><small>Level " + std::to_string(L) + " · 1v1: " + esc0(friendRank(f)) + " · 2v2: " +
      esc0(friendRank(f, true)) + "</small></span>\n      <span class=\"frSt\"><i></i>" + esc0(s.text) + "</span>" +
      (w.ok ? "<span class=\"btn small primary frWatch\" data-w=\"" + std::to_string(i) + "\">👁 Spectate</span>" : "") + "</button>";
  }
  if (v.list.empty()) v.list = "<p class=\"dim\">Nobody else has an account yet.</p>";
  return v;
}
std::string Friends::cardHtml(const Json& f, const std::string& version, const std::function<std::string(const std::string&, int)>& rankIcon) const {
  Json fresh0 = f;
  const Json everyone = all();
  for (const Json& x : everyone.elems()) if (x["id"] == f["id"]) { fresh0 = x; break; }
  const Json& fresh = fresh0;   // (read through a const alias: a missing key must not be created)
  const FriendStatus s = friendStatus(fresh); const CanWatch w = canWatch(fresh, version); const int L = levelOf(fresh["xp"].toNumber()).level;
  const auto placed = [](const Json& g) { return g.toNumber() >= PLACEMENT_GAMES; };
  const Json rk = fresh["games"].truthy() && placed(fresh["games"]) ? rankOr(fresh["rank"], fresh["elo"]) : Json::null();
  const Json rk2 = placed(fresh["games2"]) ? rankOr(fresh["rank2"], fresh["elo2"]) : Json::null();
  const Json& on = fresh["on"];
  const Json games = jsAdd(fresh["games"].truthy() ? fresh["games"] : Json(0), fresh["games2"].truthy() ? fresh["games2"] : Json(0));
  return "<div class=\"topbar\"><h2 style=\"margin:0\">Profile</h2><button class=\"btn small ghost\" id=\"frClose\">Close</button></div>\n"
    "    <div class=\"frHead\"><span class=\"frAv big\" style=\"background:" + esc0(str(fresh["ab"])) + "\">" + esc0(str(fresh["av"])) + "</span>\n"
    "      <div><div class=\"frName\">" + esc0(str(fresh["name"])) + "</div><div class=\"frSt " + s.cls + "\"><i></i>" + esc0(s.text) + "</div></div>\n"
    "      " + (rk.truthy() ? "<div class=\"frBadge\">" + rankIcon(fresh["king"].truthy() && fresh["elo"].toNumber() >= PICKLE_KING.min ? std::string("king") : rk["id"].toString(), 64) + "</div>" : std::string()) +
    "</div>\n    <div class=\"frStats\"><div><b>" + std::to_string(L) + "</b><small>Level</small></div><div><b>" +
    (rk.truthy() ? rk["name"].toString() : fresh["games"].truthy() ? std::string("Placing") : std::string("-")) + "</b><small>1v1 rank" + (rk.truthy() ? " · " + str(fresh["elo"]) : std::string()) +
    "</small></div>\n      <div><b>" + (rk2.truthy() ? rk2["name"].toString() : fresh["games2"].truthy() ? std::string("Placing") : std::string("-")) + "</b><small>2v2 rank" +
    (placed(fresh["games2"]) ? " · " + str(fresh["elo2"]) : std::string()) + "</small></div><div><b>" + games.toString() + "</b><small>Ranked games</small></div></div>\n"
    "    " + (fresh["king"].truthy() ? std::string("<p class=\"good\">👑 Has been the Pickle King</p>") : std::string()) + "\n"
    "    <button class=\"btn primary big\" id=\"frSpec\" " + (w.ok ? "" : "disabled") + ">👁 Spectate" +
    (on.truthy() && on["st"] == Json("match") ? " · " + esc0(orStr(on["d"], "")) : std::string()) + "</button>\n"
    "    <p class=\"dim\" id=\"frWhy\">" + (w.ok ? std::string("Watch their match live. Esc opens the menu to stop watching.") : !w.why.empty() ? w.why :
      on.truthy() ? std::string("They're not in a match right now.") : std::string("They're offline.")) + "</p>";
}

// ---------------------------------------------------------------- the watched player
void Spectating::watchHostStart(const SpecCtx& c, const WatchMatch& m, const Rand& random, SpecOut& o) {
  if (!c.signedIn || c.mode == "watch") return;
  matchId++;
  if (watchOn) { if (!viewers.empty()) watchSendStart(c, m, o); o.track++; return; }
  watchOpenRoom(c, random, o);
}
void Spectating::watchOpenRoom(const SpecCtx&, const Rand& random, SpecOut& o) {
  retryArmed = false;
  pendingKey = "w" + specRandId(10, random) + specRandId(4, random);
  watchGen++; watchOn = true; watchOpen = false;
  o.openWatch = "/lobby?k=" + pendingKey + "&host=1";
  key = Json::null(); viewers.clear(); names.clear();
}
void Spectating::watchRecv(int gen, const std::string& raw, const SpecCtx& c, const WatchMatch& wm, SpecOut& o) {
  if (!watchOn || gen != watchGen) return;
  std::string d = raw; bool hasFrom = false; long long from = 0;
  const size_t bar = d.find('|');
  if (bar != std::string::npos && bar > 0 && bar < 6 && std::all_of(d.begin(), d.begin() + long(bar), [](char ch) { return ch >= '0' && ch <= '9'; })) {
    hasFrom = true; from = std::atoll(d.substr(0, bar).c_str()); d = d.substr(bar + 1);
  }
  bool ok = false; const Json mm = Json::parse(d, &ok);
  if (!ok || !mm.truthy() || !(mm.isObj() || mm.isArr())) return;
  const Json& m = mm;
  if (m["_srv"] == Json("hello")) { key = pendingKey; o.track++; }
  else if (m["_srv"] == Json("join")) { if (std::find(viewers.begin(), viewers.end(), m["id"]) == viewers.end()) viewers.push_back(m["id"]); watchSendStart(c, wm, o); }
  else if (m["_srv"] == Json("leave")) {
    viewers.erase(std::remove(viewers.begin(), viewers.end(), m["id"]), viewers.end());
    long long k; if (idxKey(m["id"], k)) names.erase(k);
    viewerLeft(m["id"]);
  }
  else if (m["k"] == Json("wpos") && hasFrom) fromViewer(from, m, c, o);
  else if (m["k"] == Json("whi") && hasFrom) {
    const std::string nm = jsSlice(m["n"].truthy() ? m["n"].toString() : std::string("Someone"), 20);
    names[from] = nm;
    fromViewer(from, m, c, o);
    if (c.app == "game") {
      std::string up = nm; for (char& ch : up) if (ch >= 'a' && ch <= 'z') ch = char(ch - 32);
      o.toasts.push_back({"👁 " + up, "is watching your match"});
    }
  }
}
void Spectating::watchClosed(int gen, const SpecCtx& c, SpecOut& o) {
  if (!watchOn || gen != watchGen) return;
  watchOn = false; watchOpen = false; key = Json::null(); viewers.clear(); o.track++;
  if (c.app == "game" && c.mode != "watch") { retryArmed = true; o.watchRetry = true; }
}
void Spectating::watchRetry(const SpecCtx& c, const Rand& random, SpecOut& o) {
  if (!retryArmed) return;
  retryArmed = false;
  if (c.app == "game" && !watchOn && c.mode != "watch") watchOpenRoom(c, random, o);
}
void Spectating::watchHostStop(SpecOut& o) {
  retryArmed = false;
  const bool was = watchOn; watchOn = false; watchOpen = false; key = Json::null(); viewers.clear();
  if (was) o.closeWatch = watchGen;
  o.track++;
}
void Spectating::watchSend(const Json& msg, SpecOut& o) const { if (watchOn && watchOpen && !viewers.empty()) o.watchSend.push_back(msg.dump()); }
std::pair<bool, std::string> Spectating::watchBadge(const SpecCtx& c) const {
  const size_t n = viewers.size();
  std::vector<std::string> nm; for (auto& p : names) nm.push_back(p.second);
  std::string t = "👁 ";
  if (!nm.empty()) { for (size_t i = 0; i < nm.size() && i < 3; i++) t += (i ? ", " : "") + nm[i]; if (n > 3) t += " +" + std::to_string(n - 3); }
  else t += std::to_string(n);
  t += n == 1 && nm.empty() ? " watching" : !nm.empty() ? "" : " watching";
  return {n > 0 && c.app == "game", t};
}
void Spectating::watchSendStart(const SpecCtx& c, const WatchMatch& m, SpecOut& o) {
  const std::string me = c.cloudName.empty() ? "Player" : c.cloudName;
  const auto fix = [&](const Json& n) -> Json {
    if (n == Json("You")) return me;
    std::string s = n.truthy() ? n.toString() : "";
    if (s.compare(0, 6, "You + ") == 0) s = me + " + " + s.substr(6);
    if (s.size() >= 6 && s.compare(s.size() - 6, 6, " + You") == 0) s = s.substr(0, s.size() - 6) + " + " + me;
    return s;
  };
  const auto fixAll = [&](const Json& a) { Json r = Json::array(); for (const Json& n : a.elems()) r.push(fix(n)); return r; };
  const Json names0 = m.names.truthy() ? m.names : Json::array();
  watchSend(Json::obj({{"k", "wstart"}, {"id", matchId}, {"cfg", m.cfg}, {"looks", m.looks}, {"names", fixAll(names0)},
    {"pnames", fixAll(m.pnames.truthy() ? m.pnames : names0)}, {"idx", m.idx}, {"who", me}}), o);
  lastSnap = 0;
}
void Spectating::watchTick(const SpecCtx& c, const std::function<Json()>& snapshot, double ts, SpecOut& o) {
  if (viewers.empty() || !watchOn || !watchOpen || c.mode == "watch") return;
  if (c.now - lastSnap < 1000 / WATCH_HZ) return;
  lastSnap = c.now;
  Json s = snapshot(); s.set("ts", ts);
  watchSend(s, o);
}
void Spectating::watchEvents(const std::vector<Json>& events, SpecOut& o) const {
  if (viewers.empty()) return;
  const Json ev = evFilter(events);
  if (ev.size()) watchSend(Json::obj({{"k", "ev"}, {"ev", ev}}), o);
}
double Spectating::watchSnapTs(const std::string& mode, double netTs, bool paused, double slowmo, double focus) {
  if (mode == "guest") return netTs ? netTs : 1;
  if (paused) return 0.001;
  return jsMax(0.001, (slowmo ? slowmo : 1) * (focus ? focus : 1));
}

// ---------------------------------------------------------------- the spectator
void Spectating::spectate(const Json& f, const std::string& version, SpecCtx& c, SpecOut& o) {
  if (!canWatch(f, version).ok) return;
  o.closeCard = true;
  spectateStop(c, o);
  if (!c.netRole.empty()) { o.netClose = true; c.netRole = ""; }
  o.friendsMsgClear = true;
  specKey = f["on"]["wk"]; who = f["name"]; specMatchId = Json::null(); pending = Json::null();
  o.netWatch = true; c.netRole = "watch";
  o.loading.push_back(Json::array({"show", "Joining " + str(f["name"]) + "'s match…"})); o.loading.push_back(Json::array({0.05, "Connecting"}));
  specGen++; specOn = true; specOpen = false;
  o.openSpec = "/lobby?k=" + encodeURIComponent(str(specKey));
  o.giveUp = true; giveUpLive = true;
}
void Spectating::specRecv(int gen, const std::string& text, SpecCtx& c, const Rand& random, SpecOut& o) {
  if (!specOn || gen != specGen) return;
  bool ok = false; const Json m = Json::parse(text, &ok);
  if (!ok || !m.truthy() || !(m.isObj() || m.isArr())) return;
  if (m["_srv"] == Json("hello")) {
    o.specSend.push_back(Json::obj({{"k", "whi"}, {"n", c.cloudName.empty() ? std::string("Someone") : c.cloudName}, {"sid", specSid(random)}, {"look", lookOf(c.S)}}).dump());
    o.loading.push_back(Json::array({0.15, "Waiting for the match"}));
  }
  else if (m["_srv"] == Json("left")) spectateEnded(str(who) + " left the match.", c, o);
  else if (m["k"] == Json("wstart")) {
    giveUpLive = false;
    if (m["id"] != specMatchId) {
      specMatchId = m["id"];
      pending = m;
      if (!loadingMatch) { const Json w = pending; pending = Json::null(); loadingMatch = true; o.start.push_back(w); }
    }
  }
  else if (m["k"] == Json("st")) { if (c.mode == "watch" && c.app == "game") o.snaps.push_back(m); }
  else if (m["k"] == Json("ev")) { if (c.mode == "watch" && c.app == "game" && m["ev"].isArr()) for (const Json& x : m["ev"].elems()) o.events.push_back(x); }
  else if (m["k"] == Json("wspec") || m["k"] == Json("wlook")) fromHost(m, c.now);
}
void Spectating::specLoaded(SpecOut& o) {
  loadingMatch = false;
  if (pending.truthy()) { const Json w = pending; pending = Json::null(); loadingMatch = true; o.start.push_back(w); }
}
void Spectating::specClosed(int gen, int code, SpecCtx& c, SpecOut& o) {
  if (!specOn || gen != specGen) return;
  specOn = false; specOpen = false; giveUpLive = false;
  spectateEnded(code == 4006 ? str(who) + "'s match has already finished." : code == 4002 ? std::string("That match already has the most spectators it can take.") :
    str(who) + " left the match.", c, o);
}
void Spectating::specGiveUp(int gen, SpecCtx& c, SpecOut& o) {
  if (gen != specGen || !giveUpLive) return;
  giveUpLive = false;
  if (specOn && specMatchId.isNullish()) spectateEnded("Could not join " + str(who) + "'s match (try again in a moment).", c, o);
}
void Spectating::spectateStop(SpecCtx& c, SpecOut& o) {
  const bool was = specOn; specOn = false; specOpen = false; pending = Json::null();
  if (was) o.closeSpec = specGen;
  if (c.netRole == "watch") { o.netClear = true; c.netRole = ""; }
}
void Spectating::spectateEnded(const std::string& msg, SpecCtx& c, SpecOut& o) {
  const bool was = specOn || c.mode == "watch" || specKey.truthy();
  spectateStop(c, o); specKey = Json::null();
  if (!was) return;
  o.loading.push_back(Json::array({"hide"}));
  if (c.app == "game" && c.mode == "watch") { o.quit = true; c.app = "menu"; }
  o.ended = msg;
}

// ---------------------------------------------------------------- on foot
SpecBorder specBorderDims() { return {HW + 2.1, HL + 4.6}; }
std::vector<std::pair<double, double>> specBorderPosts() {
  const SpecBorder B = specBorderDims();
  std::vector<std::pair<double, double>> pts;
  const auto side = [&](double ax, double az, double bx, double bz) {
    const int n = int(jsMax(1, jsRound(std::hypot(bx - ax, bz - az) / 2.4)));
    for (int i = 0; i < n; i++) pts.push_back({ax + (bx - ax) * i / n, az + (bz - az) * i / n});
  };
  side(-B.x, -B.z, B.x, -B.z); side(B.x, -B.z, B.x, B.z); side(B.x, B.z, -B.x, B.z); side(-B.x, B.z, -B.x, -B.z);
  return pts;
}
const std::string& Spectating::specSid(const Rand& random) { if (sid.empty()) sid = "s" + specRandId(8, random); return sid; }
void Spectating::walkStart(const std::vector<Box>& boxes, const Rand& random) {
  const SpecBorder B = specBorderDims();
  on = true; fp = true; specSid(random);
  x = B.x + 0.9; z = HL * 0.45; yaw = 3.141592653589793 / 2 + 0.25; pitch = -0.14;
  collide(boxes);
  border = true; lastSend = 0;
}
void Spectating::walkStop() { on = false; }
void Spectating::collide(const std::vector<Box>& boxes) {
  const SpecBorder B = specBorderDims(); const double r = SPEC_PAD;
  const auto sgn = [](double v) { if (v == 0 || std::isnan(v)) v = 1; return v > 0 ? 1.0 : -1.0; };
  for (int it = 0; it < 3; it++) {
    const double ix = B.x + r - std::fabs(x), iz = B.z + r - std::fabs(z);
    if (ix > 0 && iz > 0) { if (ix < iz) x = sgn(x) * (B.x + r); else z = sgn(z) * (B.z + r); }
    for (const Box& bx : boxes) {
      if (bx.max.y < 0.25 || bx.min.y > 1.7) continue;
      const double cx = clamp(x, bx.min.x, bx.max.x), cz = clamp(z, bx.min.z, bx.max.z), dx = x - cx, dz = z - cz, d = std::hypot(dx, dz);
      if (d >= r) continue;
      if (d > 1e-6) { x = cx + dx / d * r; z = cz + dz / d * r; }
      else {
        const double opts[4][2] = {{bx.min.x - r - x, 0}, {bx.max.x + r - x, 0}, {0, bx.min.z - r - z}, {0, bx.max.z + r - z}};
        int best = 0; for (int i = 1; i < 4; i++) if (std::hypot(opts[i][0], opts[i][1]) < std::hypot(opts[best][0], opts[best][1])) best = i;
        x += opts[best][0]; z += opts[best][1];
      }
    }
    x = clamp(x, -18, 18); z = clamp(z, -22, 22);
  }
}
void Spectating::walkStep(double dt, const std::set<std::string>& keys, const SpecCtx& c, const std::vector<Box>& boxes) {
  if (c.paused) return;
  const auto k = [&](const char* code) { return keys.count(code) > 0; };
  const int turn = (k("KeyQ") ? 1 : 0) - (k("KeyE") ? 1 : 0);
  yaw += turn * dt * 2.2;
  const int f = (k("KeyW") || k("ArrowUp") ? 1 : 0) - (k("KeyS") || k("ArrowDown") ? 1 : 0), s = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0);
  const double sp = k("ShiftLeft") || k("ShiftRight") ? SPEC_RUN : SPEC_WALK; double n = std::hypot(f, s); if (!n) n = 1;
  const double fx = -std::sin(yaw), fz = -std::cos(yaw), rx = std::cos(yaw), rz = -std::sin(yaw);
  const double ox = x, oz = z;
  x += (fx * f + rx * s) / n * sp * dt; z += (fz * f + rz * s) / n * sp * dt;
  collide(boxes);
  vx = (x - ox) / jsMax(dt, 1e-3); vz = (z - oz) / jsMax(dt, 1e-3);
}
std::optional<FpCam> Spectating::walkCamera(double dt, const std::set<std::string>& keys, const SpecCtx& c, const std::vector<Box>& boxes) {
  if (c.mode != "watch" || !on || !fp || c.replay) return std::nullopt;
  walkStep(dt, keys, c, boxes);
  const double bob = std::hypot(vx, vz) > 0.3 ? std::sin(c.now / 160) * 0.025 : 0;
  return FpCam{x, SPEC_EYE + bob, z, pitch, yaw, 72};
}
void Spectating::mouseDown(const SpecCtx& c, bool locked, SpecOut& o) {
  if (c.app != "game" || c.mode != "watch" || !on || !fp) return;
  dragging = true;
  if (!locked) o.pointerLock = true;
}
void Spectating::mouseMove(double dx, double dy, bool locked, const SpecCtx& c) {
  if (c.app != "game" || c.mode != "watch" || !on || !fp) return;
  if (!locked && !dragging) return;
  yaw -= dx * 0.0024; pitch = clamp(pitch - dy * 0.0022, -1.25, 1.1);
}
void Spectating::keyV(bool repeat, bool locked, const SpecCtx& c, SpecOut& o) {
  if (c.app != "game" || c.mode != "watch" || !on || repeat || c.replay) return;
  fp = !fp;
  if (!fp && locked) o.pointerUnlock = true;
  o.hint = fp ? "<b>On foot</b><br>WASD walk · Shift hurry · click to look round · V: broadcast camera" : "<b>Broadcast camera</b><br>V: back on foot";
}

// ---------------------------------------------------------------- the registry of spectator bodies
SpecPerson* Spectating::person(const Json& id, const Json& o, const std::string& src, double now) {
  if (!id.truthy() || (!sid.empty() && id == Json(sid))) return nullptr;
  auto it = std::find_if(people.begin(), people.end(), [&](const SpecPerson& p) { return p.sid == id; });
  if (it == people.end()) {
    SpecPerson p; p.sid = id; p.src = src;
    if (o["x"].isNullish()) { p.x = 0; p.z = o["z"].truthy() ? o["z"].toNumber() : 0; p.yaw = o["yaw"].truthy() ? o["yaw"].toNumber() : 0; }
    people.push_back(p); it = people.end() - 1;
  }
  SpecPerson& p = *it;
  if (!o["x"].isNullish()) { p.x = o["x"].toNumber(); p.z = o["z"].toNumber(); const double y = o["yaw"].toNumber(); p.yaw = std::isnan(y) ? 0 : y; }
  if (o["n"].truthy()) p.n = jsSlice(o["n"].toString(), 20);
  const std::string k = id.toString();
  if (o["look"].truthy()) { p.look = o["look"]; looks[k] = {p.n, o["look"]}; }
  else if (!p.look.truthy() && looks.count(k)) { p.look = looks[k].second; if (!looks[k].first.empty()) p.n = looks[k].first; }
  p.t = now; if (!src.empty()) p.src = src;
  return &p;
}
Json Spectating::list(const std::string& only) const {
  Json out = Json::array();
  for (const SpecPerson& p : people) if (only.empty() || p.src == only) out.push(Json::array({p.sid, jsFixed2(p.x), jsFixed2(p.z), jsFixed2(p.yaw)}));
  return out;
}
void Spectating::applyList(const Json& l, const std::string& src, double now) {
  if (!l.isArr()) return;
  const Json mine = sid.empty() ? Json::null() : Json(sid);
  for (const Json& r : l.elems()) if (r.isArr() && r[0] != mine) person(Json(r[0].toString()), Json::obj({{"x", r[1]}, {"z", r[2]}, {"yaw", r[3]}}), src, now);
}
void Spectating::fromViewer(long long from, const Json& m, const SpecCtx& c, SpecOut& o) {
  if (m["k"] == Json("whi")) { sids[from] = m["sid"]; if (m["sid"].truthy()) person(m["sid"], Json::obj({{"n", m["n"]}, {"look", m["look"]}}), "local", c.now); sendLooks(c, o); }
  else if (m["k"] == Json("wpos") && m["sid"].truthy()) person(m["sid"], m, "local", c.now);
}
void Spectating::viewerLeft(const Json& from) {
  long long k; if (!idxKey(from, k)) return;
  auto it = sids.find(k); if (it == sids.end() || !it->second.truthy()) return;
  const Json s = it->second;
  people.erase(std::remove_if(people.begin(), people.end(), [&](const SpecPerson& p) { return p.sid == s; }), people.end());
  bodies.erase(std::remove_if(bodies.begin(), bodies.end(), [&](const SpecBody& b) { return b.sid == s; }), bodies.end());
  sids.erase(it);
}
void Spectating::sendLooks(const SpecCtx& c, SpecOut& o) const {
  for (const SpecPerson& p : people) if (p.look.truthy()) {
    watchSend(Json::obj({{"k", "wlook"}, {"sid", p.sid}, {"n", p.n}, {"look", p.look}}), o);
    if (p.src == "local" && (c.mode == "host" || c.mode == "guest")) o.net.push_back(Json::obj({{"k", "speclook"}, {"sid", p.sid}, {"n", p.n}, {"look", p.look}}));
  }
}
void Spectating::net(const Json& m, const SpecCtx& c, SpecOut& o) {
  if (m["k"] == Json("specs")) {
    applyList(m["l"], "peer", c.now);
    if (c.mode == "host" && c.netMulti) o.net.push_back(Json::obj({{"k", "specs"}, {"l", m["l"]}}));
  } else if (m["k"] == Json("speclook") && m["sid"].truthy()) {
    person(m["sid"], Json::obj({{"n", m["n"]}, {"look", m["look"]}}), "peer", c.now);
    if (c.mode == "host" && c.netMulti) o.net.push_back(m);
    watchSend(Json::obj({{"k", "wlook"}, {"sid", m["sid"]}, {"n", m["n"]}, {"look", m["look"]}}), o);
  }
}
void Spectating::fromHost(const Json& m, double now) {
  if (m["k"] == Json("wspec")) applyList(m["l"], "host", now);
  else if (m["k"] == Json("wlook")) person(m["sid"], Json::obj({{"n", m["n"]}, {"look", m["look"]}}), "host", now);
}
void Spectating::tick(double dt, const SpecCtx& c, SpecOut& o) {
  if (c.app != "game") return;
  const double now = c.now;
  if (c.mode == "watch" && on && specOn && specOpen && now - lastSend > SPEC_SEND * 1000) {
    lastSend = now;
    o.specSend.push_back(Json::obj({{"k", "wpos"}, {"sid", sid.empty() ? Json::null() : Json(sid)}, {"x", jsFixed2(x)}, {"z", jsFixed2(z)}, {"yaw", jsFixed2(yaw)}}).dump());
  }
  for (size_t i = 0; i < people.size();) {
    if (now - people[i].t > SPEC_STALE * 1000) {
      const Json s = people[i].sid; people.erase(people.begin() + long(i));
      bodies.erase(std::remove_if(bodies.begin(), bodies.end(), [&](const SpecBody& b) { return b.sid == s; }), bodies.end());
    } else i++;
  }
  if (c.mode != "watch" && !people.empty() && now - lastPub > SPEC_SEND * 1000) {
    lastPub = now;
    watchSend(Json::obj({{"k", "wspec"}, {"l", list()}}), o);
    const Json mine = list("local");
    if (mine.size() && (c.mode == "host" || c.mode == "guest")) o.net.push_back(Json::obj({{"k", "specs"}, {"l", mine}}));
  }
  if (c.mode != "watch" && now - lastLooks > 5000 && !people.empty()) { lastLooks = now; sendLooks(c, o); }
  if (c.mode != "watch") border = !people.empty();
  bodiesStep(dt);
}
void Spectating::bodiesStep(double dt) {
  for (const SpecPerson& p : people) {
    if (!p.look.truthy()) continue;
    auto it = std::find_if(bodies.begin(), bodies.end(), [&](const SpecBody& b) { return b.sid == p.sid; });
    if (it == bodies.end()) { SpecBody b; b.sid = p.sid; b.x = p.x; b.z = p.z; b.yaw = p.yaw; b.name = p.n; b.look = p.look; bodies.push_back(b); it = bodies.end() - 1; }
    SpecBody& b = *it;
    const double k = jsMin(1, dt * 8), ox = b.x, oz = b.z;
    b.x += (p.x - b.x) * k; b.z += (p.z - b.z) * k;
    const double dy = std::atan2(std::sin(p.yaw - b.yaw), std::cos(p.yaw - b.yaw)); b.yaw += dy * jsMin(1, dt * 6);
    const double wx = (b.x - ox) / jsMax(dt, 1e-3), wz = (b.z - oz) / jsMax(dt, 1e-3), y = b.yaw;
    b.vx = wx * std::cos(y) - wz * std::sin(y); b.vz = wx * std::sin(y) + wz * std::cos(y);
  }
  bodies.erase(std::remove_if(bodies.begin(), bodies.end(), [&](const SpecBody& b) {
    return std::none_of(people.begin(), people.end(), [&](const SpecPerson& p) { return p.sid == b.sid; }); }), bodies.end());
}
void Spectating::reset(bool all) {
  bodies.clear(); people.clear(); border = false; walkStop();
  if (all) { looks.clear(); sids.clear(); }
}

}  // namespace pickle
