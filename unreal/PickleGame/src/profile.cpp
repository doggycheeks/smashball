#include "pickle/game/profile.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "pickle/game/ranking.h"

namespace pickle {

Level levelOf(double xp) {
  int L = 1; double need = xpStep(1);
  while (xp >= need) { xp -= need; L++; need = xpStep(L); }
  return {L, xp, need};
}
Json levelJson(const Level& l) { return Json::obj({{"level", l.level}, {"into", l.into}, {"need", l.need}}); }

const std::vector<Title> TITLES = {
  {"rookie", "Rookie", "Everyone starts here"},
  {"rallyrat", "Rally Rat", "Reach level 3"},
  {"regular", "Kitchen Regular", "Win 5 matches"},
  {"sweet", "Sweet Spot", "Hit 50 sweet-spot shots"},
  {"floor", "Floor Burner", "Make 15 diving hits"},
  {"sigstar", "Signature Star", "Use 15 signature moves"},
  {"duo", "Doubles Duo", "Win 5 doubles matches"},
  {"slayer", "Legend Slayer", "Beat a Legend"},
  {"local", "Local Legend", "Win the Sunnyside Open"},
  {"gold", "Gold Standard", "Reach Gold in ranked"},
  {"tour", "Tour Champion", "Win every career tour"},
  {"champ", "Champion", "Reach Champion in ranked"},
  {"dev", "DEV", "Game developers only"}};

std::string titleName(const std::string& id) {
  for (auto& t : TITLES) if (id == t.id) return t.name;
  return TITLES[0].name;
}

bool titleOpen(const std::string& id, const Json& P, const Json& career, bool isDev) {
  auto atLeast = [](const Json& v, double n) { return jsOr(v, 0).toNumber() >= n; };   // (P.x || 0) >= n
  const Json& trophies = career["trophies"];
  if (id == "rookie") return true;
  if (id == "rallyrat") return levelOf(P["xp"].toNumber()).level >= 3;
  if (id == "regular") return P["won"].toNumber() >= 5;
  if (id == "sweet") return atLeast(P["perf"], 50);
  if (id == "floor") return atLeast(P["dives"], 15);
  if (id == "sigstar") return atLeast(P["sigs"], 15);
  if (id == "duo") return atLeast(P["dblWins"], 5);
  if (id == "slayer") return atLeast(P["legendWins"], 1);
  if (id == "local") return trophies.includes(Json("park"));
  if (id == "gold") return atLeast(P["bestElo"], RANKS[2].min);
  if (id == "tour") { double n; return jsLength(trophies, n) && n >= 5; }
  if (id == "champ") return atLeast(P["bestElo"], RANKS[6].min);
  if (id == "dev") return isDev;
  return false;
}

const std::vector<std::string> DEV_HASH = {"14x6kjq4khc", "2zeturnoeg"};

std::string devHash(const std::string& str, uint32_t seed) {   // cyrb53
  uint32_t h1 = 0xdeadbeefu ^ seed, h2 = 0x41c6ce57u ^ seed;
  for (char16_t c : toUtf16(str)) { h1 = (h1 ^ c) * 2654435761u; h2 = (h2 ^ c) * 1597334677u; }
  h1 = ((h1 ^ (h1 >> 16)) * 2246822507u) ^ ((h2 ^ (h2 >> 13)) * 3266489909u);
  h2 = ((h2 ^ (h2 >> 16)) * 2246822507u) ^ ((h1 ^ (h1 >> 13)) * 3266489909u);
  uint64_t v = (uint64_t(2097151u & h2) << 32) + h1;
  if (!v) return "0";
  std::string out; const char* dig = "0123456789abcdefghijklmnopqrstuvwxyz";
  while (v) { out.push_back(dig[v % 36]); v /= 36; }
  std::reverse(out.begin(), out.end());
  return out;
}
bool devHashOk(const std::string& accountId) {
  std::string h = devHash(accountId);
  return std::find(DEV_HASH.begin(), DEV_HASH.end(), h) != DEV_HASH.end();
}

const std::vector<ColorPack> COLOR_PACKS = {
  {"Neon", "Level 3", 3, {"#39ff14", "#ff2bd6", "#00f0ff", "#fff01f"}},
  {"Pastel", "Level 6", 6, {"#ffc8dd", "#bde0fe", "#caffbf", "#ffd6a5"}},
  {"Metallic", "Level 10", 10, {"#d4af37", "#c9ccd1", "#b87333", "#e5e4e2"}}};

Json packColors(const Json& prof, bool open) {
  int L = levelOf(prof["xp"].toNumber()).level;
  Json out = Json::array();
  for (auto& p : COLOR_PACKS) {
    if ((L >= p.level) != open) continue;
    for (auto& c : p.cols) out.push(Json::obj({{"c", c}, {"need", std::string(p.name) + " pack: " + p.need}}));
  }
  return out;
}

Json profileMatchEnd(Json& P, bool won, const Json& myPts, const std::string& kind, const std::string& diff) {
  Level before = levelOf(P["xp"].toNumber());
  double dBonus = diff == "medium" ? 20 : diff == "hard" ? 40 : diff == "legend" ? 60 : 0;
  double xp = 60 + 5 * std::min(30, int(myPts.toInt32())) + (won ? 80 : 0) + (kind == "casual" ? dBonus * 0.5 : dBonus) +
              (kind == "ranked" ? 40 : kind == "career" ? 30 : 0);
  P.set("xp", P["xp"].toNumber() + jsRound(xp));
  P.set("played", P["played"].toNumber() + 1);
  if (won) P.set("won", P["won"].toNumber() + 1);
  Json out = Json::obj({{"xp", jsRound(xp)}, {"levelUp", 0}});
  if (kind == "ranked") P.set("ranked", P["ranked"].toNumber() + 1);
  Level after = levelOf(P["xp"].toNumber());
  out.set("levelUp", after.level - before.level); out.set("level", after.level);
  return out;
}

void profileStatsAdd(Json& P, bool won, const Json& my, const Json& winners, const Json& errors, const Json& secs) {
  auto n = [](const Json& v) { double x = v.toNumber(); return std::isnan(x) || x == 0 ? 0.0 : x; };   // +v || 0
  Json m = my.truthy() ? my : Json::object();
  P.set("hits", n(P["hits"]) + n(m["hits"])); P.set("perfectHits", n(P["perfectHits"]) + n(m["perfect"]));
  P.set("ralliesWon", n(P["ralliesWon"]) + n(m["won"])); P.set("ralliesLost", n(P["ralliesLost"]) + n(m["lost"]));
  P.set("winners", n(P["winners"]) + n(winners)); P.set("errors", n(P["errors"]) + n(errors));
  P.set("longestRally", jsMax(n(P["longestRally"]), n(m["longest"]))); P.set("bestPower", jsMax(n(P["bestPower"]), n(m["best"])));
  P.set("streak", won ? n(P["streak"]) + 1 : 0.0); P.set("bestStreak", jsMax(n(P["bestStreak"]), P["streak"].d()));
  P.set("timePlayed", n(P["timePlayed"]) + jsMax(0, jsMin(3600, n(secs))));
}

}  // namespace pickle
