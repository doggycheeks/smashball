#include "pickle/game/ranked_flow.h"

#include <algorithm>
#include <cmath>

#include "pickle/game/packs.h"
#include "pickle/game/ranking.h"

namespace pickle {

static const Json& cS(const Json& j) { return j; }   // a const view, for reads

const Json& r2Defaults() {
  static const Json d = Json::obj({{"elo", ELO_START}, {"rankedGames", 0}, {"rank", 0}, {"shieldGames", 0}, {"shieldKind", ""}, {"bestElo", ELO_START},
    {"place", Json::null()}, {"season", ""}, {"seasons", Json::object()}, {"seasonPeak", 0}, {"seasonKing", false}, {"lossStreak", 0}, {"lastWinDay", ""}});
  return d;
}
Json& rkObj(Json& S, const std::string& mode) {
  if (mode != "2v2") return S["prof"];
  Json& prof = S["prof"];
  if (!prof["r2"].truthy() || !prof["r2"].isObj()) prof.set("r2", r2Defaults());
  return S["prof"]["r2"];
}
Json myRanked(Json& S, const std::string& mode) { return rankedRecord(rkObj(S, mode.empty() ? "1v1" : mode)); }

std::string shieldText(Json& S, const Json& rec, const std::string& mode) {
  if (!rec["shieldGames"].truthy()) return "";
  bool landing = cS(rkObj(S, mode))["shieldKind"] == Json("landing");
  double n = rec["shieldGames"].toNumber();
  return std::string(landing ? "\U0001F6E1 Demotion protection: " : "\U0001F6E1 Promotion shield: ") + jsNumberToString(n) + (n == 1 ? " game left" : " games left");
}
std::string rankLabel(const Json& rec, const std::string& mode, bool meKing) {
  int r = rec["rank"].toInt32();
  if (meKing && rec["elo"].toNumber() >= PICKLE_KING.min) return std::string(PICKLE_KING.name) + (mode == "2v2" ? " (2v2)" : "");
  return RANKS[r].name;
}

bool rankedSeasonCheck(Json& S, double nowMs, std::string* note) {
  bool changed = false;
  for (const char* mode : {"1v1", "2v2"}) {
    rkObj(S, mode);   // (creates the 2v2 record)
    const std::string now = seasonId(nowMs);
    {
      const Json& P = rkObj(S, mode);
      double peak = std::max({double(cS(S)["prof"]["peakRank"].toInt32()), double(rankIndexOf(jsOr(P["bestElo"], 0).toNumber())), rankedRecord(P)["rank"].toNumber()});
      S["prof"].set("peakRank", peak);
    }
    Json P = rkObj(S, mode); const Json& Pc = P;   // (reads through Pc: P[...] on a non-const Json adds the key)
    if (Pc["season"].isStr() && Pc["season"].s() == now) continue;
    if (Pc["season"].truthy() && jsGreater(Pc["rankedGames"], 0)) {
      Json before = rankedRecord(P);
      Json entry = Json::obj({{"elo", before["elo"]}, {"rank", before["rank"]},
        {"peak", !Pc["seasonPeak"].isNullish() ? Pc["seasonPeak"] : before["rank"]}, {"games", before["rankedGames"]}, {"king", Pc["seasonKing"].truthy()}});
      Json seasons = Json::object(); assign(seasons, Pc["seasons"]); seasons.set(Pc["season"].toString(), entry);
      P.set("seasons", seasons);
      assign(P, seasonReset(before));
      if (note) *note = "A new season has started: " + seasonName(now) + "! Your ranked ELO was squeezed toward " + std::to_string(SEASON_PIVOT) +
                        " - " + std::to_string(SEASON_PLACEMENT) + " placement games to climb back.";
    }
    P.set("season", now); P.set("seasonPeak", rankedRecord(P)["rank"]); P.set("seasonKing", false); P.set("lossStreak", 0);
    rkObj(S, mode) = P;
    changed = true;
  }
  return changed;
}

RankedEnd rankedMatchEnd(Json& S, const std::string& mode, bool won, double oppElo, double teamElo, const std::string& today, double nowMs) {
  rankedSeasonCheck(S, nowMs);
  RankedEnd out;
  auto P = [&]() -> Json& { return rkObj(S, mode); };   // (fresh each time: in 1v1 the record IS S.prof)
  auto R = [&]() -> const Json& { return rkObj(S, mode); };   // reads (P()[k] would add a missing key)
  out.firstWinToday = won && !(R()["lastWinDay"].isStr() && R()["lastWinDay"].s() == today);
  Json o = Json::obj({{"won", won}, {"oppElo", oppElo}});
  o.set("teamElo", std::isnan(teamElo) ? Json() : Json(teamElo));
  o.set("lossStreak", R()["lossStreak"].toInt32()); o.set("firstWinToday", out.firstWinToday);
  Json res = applyMatchResult(R(), o); out.res = res;
  assign(P(), res["player"]);
  P().set("lossStreak", won ? 0 : R()["lossStreak"].toInt32() + 1);
  if (out.firstWinToday) { P().set("lastWinDay", today); S["prof"].set("xp", cS(S)["prof"]["xp"].toNumber() + FIRST_WIN_XP); }
  P().set("seasonPeak", jsMax(R()["seasonPeak"].toInt32(), res["player"]["rank"].toNumber()));
  int peakBefore = cS(S)["prof"]["peakRank"].toInt32();
  double peak = jsMax(peakBefore, res["player"]["rank"].toNumber());
  S["prof"].set("peakRank", peak);
  for (auto& rp : RANK_PADDLES) if (rp.rank <= peak && rp.rank > peakBefore) { out.newPaddle = rp.name; break; }
  if (res["promoted"].truthy()) P().set("shieldKind", "promo"); else if (res["demoted"].truthy()) P().set("shieldKind", "landing");
  P().set("bestElo", jsMax(jsOr(R()["bestElo"], 0).toNumber(), res["after"].toNumber()));

  Json rec = myRanked(S, mode); const RankDef& rk = RANKS[rec["rank"].toInt32()];
  double d = res["delta"].toNumber();
  auto num = [](const Json& v) { return v.toString(); };
  auto& L = out.lines;
  L.push_back(rkModeName(mode));
  if (res["placement"].truthy() && !res["placed"].truthy()) {
    L.push_back("Placement game " + num(rec["rankedGames"]) + " of " + std::to_string(PLACEMENT_GAMES) + " · " + (won ? "won" : "lost"));
    L.push_back(num(res["placeLeft"]) + " to go - your ELO and rank are set after the last one.");
  } else if (res["placed"].truthy()) {
    L.push_back(std::string("Placement done: ") + rk.name + " · " + num(res["after"]) + " ELO");
    L.push_back("You start climbing from here!");
  } else {
    L.push_back(std::string(rk.name) + " · ELO " + num(res["before"]) + " → " + num(res["after"]) + " (" + (d >= 0 ? "+" : "") + jsNumberToString(d) + ")");
  }
  if (res["promoted"].truthy()) L.push_back(std::string("Promoted to ") + rk.name + "!");
  if (res["demoted"].truthy()) L.push_back(std::string("Demoted to ") + rk.name);
  if (res["shielded"].truthy()) L.push_back(std::string("Your shield stopped you dropping out of ") + rk.name + ".");
  if (rec["shieldGames"].truthy()) L.push_back(shieldText(S, rec, mode));
  if (res["bonus"].truthy()) L.push_back("⭐ First win of the day: +" + num(res["bonus"]) + " ELO, +" + std::to_string(FIRST_WIN_XP) + " XP");
  else if (out.firstWinToday) L.push_back("⭐ First win of the day: +" + std::to_string(FIRST_WIN_XP) + " XP");
  if (res["streakGuard"].truthy()) L.push_back("\U0001F9D8 Tilt guard: that loss only cost half");
  else if (!won && R()["lossStreak"].toNumber() >= LOSS_STREAK_AT) L.push_back("\U0001F9D8 Tilt guard is on: your next losses cost half until you win");
  if (!out.newPaddle.empty()) L.push_back("New reward: " + out.newPaddle + " paddle! (Ranked → Rank rewards)");
  // packsAfterRanked (v2.9): a pack every 8 ranked wins at Gold+
  bool placement = res["placement"].truthy();
  Json tier = packOnRankedResult(S["prof"], won, rec["rank"].toInt32(), placement);
  if (tier.truthy()) {
    std::string tn = tier.toString(); for (auto& r : RANKS) if (tn == r.id) { tn = r.name; break; }
    L.push_back("\U0001F381 " + tn + " Pack earned! Open it in Ranked → Packs");
  } else if (won && !placement && packTierOf(rec["rank"].toInt32()).truthy()) {
    L.push_back("\U0001F381 Pack progress: " + num(cS(S)["prof"]["packWins"]) + " / " + std::to_string(PACK_WINS) + " wins");
  }
  return out;
}

std::string rankedCpuStart(Json& S, const std::string& mode) {
  Json rec = myRanked(S, mode);
  return rankedCpuDiff(rec["place"].truthy() ? rankedStrength(rkObj(S, mode)) + PLACE_TEST : rec["elo"].toNumber());
}

}  // namespace pickle
