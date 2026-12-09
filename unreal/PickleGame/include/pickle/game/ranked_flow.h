// PickleGame: src/ui/ranked.js (the logic, not the screen) - the 1v1 / 2v2 records, the monthly season check, what a
// ranked match does to the record (ELO, placement, shields, first win of the day, tilt guard, rank paddles, packs) and
// the results card's lines, and which CPU a ranked game vs the computer plays.
#pragma once
#include <string>
#include <vector>

#include "pickle/game/json.h"

namespace pickle {

const Json& r2Defaults();                                   // R2_DEF: a fresh 2v2 record
Json& rkObj(Json& S, const std::string& mode);              // S.prof (1v1) or S.prof.r2 (2v2, created on first use)
Json myRanked(Json& S, const std::string& mode);            // rankedRecord(rkObj(mode))
inline std::string rkModeName(const std::string& m) { return m == "2v2" ? "Ranked 2v2" : "Ranked 1v1"; }
std::string shieldText(Json& S, const Json& rec, const std::string& mode);
// rankLabel: the rank's name, or Pickle King when this player is the current king (meKing, from the ranked board)
std::string rankLabel(const Json& rec, const std::string& mode, bool meKing);
// a new calendar month = a new season: archives the old one and squeezes the ELO. note = the message to show (or '').
bool rankedSeasonCheck(Json& S, double nowMs, std::string* note = nullptr);

// After a ranked match. mode '1v1' | '2v2' (the match's format); teamElo = your team's average (2v2, else NaN);
// today = the local date key 'Y-M-D' (todayKey); nowMs = the time (for the season check).
struct RankedEnd {
  Json res;                          // applyMatchResult's result
  bool firstWinToday = false;
  std::string newPaddle;             // rank paddle unlocked now ('' = none)
  std::vector<std::string> lines;    // the results card's text, in order
};
RankedEnd rankedMatchEnd(Json& S, const std::string& mode, bool won, double oppElo, double teamElo, const std::string& today, double nowMs);
// ranked vs CPU: the AI level to play (a CPU a little above you while you're in placement)
std::string rankedCpuStart(Json& S, const std::string& mode);

}  // namespace pickle
