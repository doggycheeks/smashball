// PickleGame: port of src/core/ranking.js - ranked ELO, the ranks, shields, placement, seasons, rank rewards.
// Records are Json objects exactly like the browser game's S.prof / S.prof.r2 (so saves and account data carry over);
// every function takes and returns the same shapes as its JavaScript twin. Checked against the JS by test/run.sh.
#pragma once
#include <string>
#include "pickle/game/json.h"

namespace pickle {

struct RankDef { const char* id; const char* name; int min; const char* col; };
constexpr int RANK_COUNT = 7;
constexpr RankDef RANKS[RANK_COUNT] = {
  {"bronze", "Bronze", 0, "#cd8a4b"},     {"silver", "Silver", 600, "#c4ccd8"}, {"gold", "Gold", 800, "#f4c542"},
  {"platinum", "Platinum", 1000, "#5ee0d0"}, {"diamond", "Diamond", 1200, "#7cc4ff"}, {"ruby", "Ruby", 1400, "#ff3d6e"},
  {"champion", "Champion", 1600, "#b77bff"}};
constexpr RankDef PICKLE_KING{"king", "Pickle King", 1000, "#9be15d"};   // the single top player, Platinum or above
constexpr int ELO_START = 500, DEMOTE_BUFFER = 25, PROMO_SHIELD = 3, PLACEMENT_GAMES = 10;
constexpr int PLACE_PRIOR_W = 2, PLACE_MAX = 1399, PLACE_TEST = 300;
constexpr int LOSS_STREAK_AT = 3, FIRST_WIN_ELO = 20, FIRST_WIN_XP = 100;
constexpr double WIN_MULT = 2, WIN_MIN = 15, LOSS_SHARE = 0.5;
constexpr double SEASON_SQUEEZE = 0.5; constexpr int SEASON_PLACEMENT = 5, SEASON_PIVOT = 600;
struct RankPaddle { const char* id; const char* name; int rank; };
constexpr RankPaddle RANK_PADDLES[5] = {{"gold", "Gold", 2}, {"platinum", "Platinum", 3}, {"diamond", "Diamond", 4},
                                        {"ruby", "Ruby", 5}, {"champion", "Champion", 6}};

int cpuElo(const std::string& diff);           // CPU_ELO[diff] (easy 300, medium 500, hard 850, legend 1250)
Json rankJson(int i);                          // RANKS[i] as an object {id, name, min, col}
int rankIndexOf(double elo);
Json getRank(double elo);
double calcExpected(double myElo, double oppElo);
int kFactor(const Json& p);
int clampRank(const Json& r);
Json rankedRecord(const Json& p);              // fills in a missing / old record
Json placementEstimate(const Json& pl);        // a number, or null without a placement log
bool inPlacement(const Json& p);
double rankedStrength(const Json& p);
double winValue(double K, double expected);
// o: {won, oppElo, teamElo?, lossStreak?, firstWinToday?} -> {player, before, after, delta, expected, K, promoted, ...}
Json applyMatchResult(const Json& p, const Json& o);
Json getPickleKing(const Json& players);       // [{name, elo}] -> the king or null
// seasons: one calendar month (UTC). Times are milliseconds since 1970 (JavaScript Date values).
std::string seasonId(double msUtc);
std::string seasonName(const std::string& id);
double seasonEnds(double msUtc);
Json seasonReset(const Json& p);
bool rankPaddleOpen(const std::string& id, const Json& peakRank);
std::string rankedCpuDiff(double elo);

}  // namespace pickle
