#include "pickle/game/ranking.h"

#include <cmath>
#include <cstdio>
#include <vector>

namespace pickle {

int cpuElo(const std::string& d) { return d == "easy" ? 300 : d == "medium" ? 500 : d == "hard" ? 850 : d == "legend" ? 1250 : 0; }
Json rankJson(int i) {
  const RankDef& r = RANKS[i < 0 ? 0 : i >= RANK_COUNT ? RANK_COUNT - 1 : i];
  return Json::obj({{"id", r.id}, {"name", r.name}, {"min", r.min}, {"col", r.col}});
}
int rankIndexOf(double elo) { int i = 0; while (i + 1 < RANK_COUNT && elo >= RANKS[i + 1].min) i++; return i; }
Json getRank(double elo) { return rankJson(rankIndexOf(elo)); }
double calcExpected(double myElo, double oppElo) { return 1 / (1 + std::pow(10, (oppElo - myElo) / 400)); }
int kFactor(const Json& p) {
  double games = p["rankedGames"].truthy() ? p["rankedGames"].toNumber() : 0;
  return games < PLACEMENT_GAMES ? 40 : p["elo"].toNumber() >= RANKS[6].min ? 16 : 24;
}
int clampRank(const Json& r) { int v = r.toInt32(); return v < 0 ? 0 : v > RANK_COUNT - 1 ? RANK_COUNT - 1 : v; }

Json rankedRecord(const Json& p) {
  bool obj = p.truthy();
  double elo = jsMax(0, jsRound(obj && !p["elo"].isNullish() ? p["elo"].toNumber() : ELO_START));
  int games = obj ? p["rankedGames"].toInt32() : 0;
  int rank = obj && !p["rank"].isNullish() ? std::max(clampRank(p["rank"]), rankIndexOf(elo)) : rankIndexOf(elo);
  Json r = Json::obj({{"elo", elo}, {"rankedGames", games}, {"rank", rank}, {"shieldGames", obj ? p["shieldGames"].toInt32() : 0}});
  if (games < PLACEMENT_GAMES) {
    const Json& pl = obj ? p["place"] : Json::null();
    if (pl.truthy() && !pl["prior"].isNullish()) {
      double w = pl["w"].toNumber(), opp = pl["opp"].toNumber();
      r.set("place", Json::obj({{"prior", pl["prior"].toNumber()}, {"w", (w != 0 && !std::isnan(w)) ? w : PLACE_PRIOR_W},
                                {"n", pl["n"].toInt32()}, {"won", pl["won"].toInt32()}, {"opp", (opp != 0 && !std::isnan(opp)) ? opp : 0}}));
    } else {
      r.set("place", Json::obj({{"prior", elo}, {"w", PLACE_PRIOR_W + games}, {"n", 0}, {"won", 0}, {"opp", 0}}));
    }
  }
  return r;
}

Json placementEstimate(const Json& pl) {
  if (!pl.truthy()) return Json::null();
  double n = pl["n"].toNumber(), prior = pl["prior"].toNumber(), w = pl["w"].toNumber();
  if (!pl["n"].truthy()) return Json(jsRound(prior));
  double perf = pl["opp"].toNumber() / n + 400 * (2 * pl["won"].toNumber() - n) / n;
  return Json(jsRound((prior * w + perf * n) / (w + n)));
}
bool inPlacement(const Json& p) { return rankedRecord(p)["rankedGames"].toNumber() < PLACEMENT_GAMES; }
double rankedStrength(const Json& p) {
  Json r = rankedRecord(p);
  return r["place"].truthy() ? jsMax(0, jsMin(PLACE_MAX, placementEstimate(r["place"]).toNumber())) : r["elo"].toNumber();
}
double winValue(double K, double expected) { return jsMax(WIN_MIN, jsRound(WIN_MULT * K * (1 - expected))); }

Json applyMatchResult(const Json& p0, const Json& o) {
  Json p = rankedRecord(p0);
  const bool won = o["won"].truthy();
  const double pElo = p["elo"].toNumber(); const int pRank = p["rank"].toInt32();
  if (p["place"].truthy()) {   // a placement game: logged, the ELO doesn't move until the last one
    Json pl = p["place"];
    pl.set("n", pl["n"].toNumber() + 1); pl.set("won", pl["won"].toNumber() + (won ? 1 : 0)); pl.set("opp", pl["opp"].toNumber() + o["oppElo"].toNumber());
    int games = p["rankedGames"].toInt32() + 1; bool done = games >= PLACEMENT_GAMES;
    double elo = done ? jsMax(0, jsMin(PLACE_MAX, placementEstimate(pl).toNumber())) : pElo;
    int rank = done ? rankIndexOf(elo) : pRank;
    Json player = Json::obj({{"elo", elo}, {"rankedGames", games}, {"rank", rank}, {"shieldGames", 0}, {"place", done ? Json::null() : pl}});
    return Json::obj({{"player", player}, {"before", pElo}, {"after", elo}, {"delta", elo - pElo},
      {"expected", calcExpected(rankedStrength(p), o["oppElo"].toNumber())}, {"K", 0}, {"promoted", false}, {"demoted", false},
      {"shielded", false}, {"streakGuard", false}, {"bonus", 0}, {"rankBefore", rankJson(pRank)}, {"rankAfter", rankJson(rank)},
      {"placement", true}, {"placed", done}, {"placeLeft", PLACEMENT_GAMES - games}, {"estimate", placementEstimate(pl)}});
  }
  double mine = !o["teamElo"].isNullish() ? o["teamElo"].toNumber() : pElo;
  double expected = calcExpected(mine, o["oppElo"].toNumber()); int K = kFactor(p);
  double win = winValue(K, expected);
  double raw = won ? win : -jsRound(win * LOSS_SHARE);
  double streak = o["lossStreak"].truthy() ? o["lossStreak"].toNumber() : 0;
  bool streakGuard = !won && streak >= LOSS_STREAK_AT && raw < 0;
  if (streakGuard) raw = jsRound(raw / 2);
  double bonus = won && o["firstWinToday"].truthy() ? FIRST_WIN_ELO : 0;
  raw += bonus;
  double elo = jsMax(0, pElo + raw); int rank = pRank; int pShield = p["shieldGames"].toInt32(), shield = pShield;
  bool promoted = false, demoted = false, shielded = false;
  int top = rankIndexOf(elo);
  if (top > rank) { rank = top; shield = PROMO_SHIELD; promoted = true; }
  else if (elo < RANKS[rank].min) {
    if (shield > 0) { elo = RANKS[rank].min; shielded = true; }
    else if (rank > 0 && elo <= RANKS[rank].min - DEMOTE_BUFFER) { elo = RANKS[rank].min - DEMOTE_BUFFER; rank -= 1; shield = 1; demoted = true; }
  }
  if (!promoted && !demoted && pShield > 0) shield = pShield - 1;
  Json player = Json::obj({{"elo", elo}, {"rankedGames", p["rankedGames"].toInt32() + 1}, {"rank", rank}, {"shieldGames", shield}, {"place", Json::null()}});
  return Json::obj({{"player", player}, {"before", pElo}, {"after", elo}, {"delta", elo - pElo}, {"expected", expected}, {"K", K},
    {"promoted", promoted}, {"demoted", demoted}, {"shielded", shielded}, {"streakGuard", streakGuard}, {"bonus", bonus},
    {"rankBefore", rankJson(pRank)}, {"rankAfter", rankJson(rank)}, {"placement", false}});
}

Json getPickleKing(const Json& players) {
  const Json* best = nullptr;
  if (players.isArr()) for (const Json& q : players.elems()) {
    if (!q.truthy() || !(q["elo"].toNumber() >= PICKLE_KING.min)) continue;
    double qe = q["elo"].toNumber();
    if (!best || qe > (*best)["elo"].toNumber() || (qe == (*best)["elo"].toNumber() && q["name"].toString() < (*best)["name"].toString())) best = &q;
  }
  return best ? *best : Json::null();
}

// ---- seasons (UTC calendar months)
static void civilFromDays(long long z, int& y, int& m, int& d) {   // days since 1970-01-01 -> y / m (1..12) / d
  z += 719468; long long era = (z >= 0 ? z : z - 146096) / 146097; unsigned doe = unsigned(z - era * 146097);
  unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; long long yy = (long long)yoe + era * 400;
  unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100); unsigned mp = (5 * doy + 2) / 153;
  d = int(doy - (153 * mp + 2) / 5 + 1); m = int(mp < 10 ? mp + 3 : mp - 9); y = int(yy + (m <= 2));
}
static long long daysFromCivil(long long y, int m, int d) {
  y -= m <= 2; long long era = (y >= 0 ? y : y - 399) / 400; unsigned yoe = unsigned(y - era * 400);
  unsigned doy = unsigned((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1); unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (long long)doe - 719468;
}
static void utcYM(double ms, int& y, int& m) { int d; civilFromDays((long long)std::floor(ms / 86400000.0), y, m, d); }
std::string seasonId(double ms) { int y, m; utcYM(ms, y, m); char b[16]; std::snprintf(b, sizeof b, "%d-%02d", y, m); return b; }
std::string seasonName(const std::string& id) {
  static const char* M[] = {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"};
  auto dash = id.find('-');
  double y = Json(id.substr(0, dash)).toNumber(), m = dash == std::string::npos ? NAN : Json(id.substr(dash + 1, id.find('-', dash + 1) - dash - 1)).toNumber();
  std::string name = (m >= 1 && m <= 12 && m == std::floor(m)) ? M[int(m) - 1] : "undefined";
  return name + " " + jsNumberToString(y);
}
double seasonEnds(double ms) {
  int y, m; utcYM(ms, y, m);   // first day of the next month, 00:00 UTC
  int ny = m == 12 ? y + 1 : y, nm = m == 12 ? 1 : m + 1;
  return double(daysFromCivil(ny, nm, 1)) * 86400000.0;
}
Json seasonReset(const Json& p0) {
  Json p = rankedRecord(p0);
  double e0 = p["elo"].toNumber(), g0 = p["rankedGames"].toNumber();
  double elo = e0 > SEASON_PIVOT ? jsRound(SEASON_PIVOT + (e0 - SEASON_PIVOT) * SEASON_SQUEEZE) : e0;
  double games = g0 > 0 ? jsMin(g0, PLACEMENT_GAMES - SEASON_PLACEMENT) : 0;
  return Json::obj({{"elo", elo}, {"rankedGames", games}, {"rank", rankIndexOf(elo)}, {"shieldGames", 0},
    {"place", Json::obj({{"prior", elo}, {"w", games > 0 ? SEASON_PLACEMENT : PLACE_PRIOR_W}, {"n", 0}, {"won", 0}, {"opp", 0}})}});
}
bool rankPaddleOpen(const std::string& id, const Json& peakRank) {
  for (auto& r : RANK_PADDLES) if (id == r.id) return peakRank.toInt32() >= r.rank;
  return false;
}
std::string rankedCpuDiff(double elo) { return elo < 500 ? "easy" : elo < 800 ? "medium" : elo < 1200 ? "hard" : "legend"; }

}  // namespace pickle
