// PickleGame: the rest of src/core/modes.js - Survival's ladder (PickleCore has the rally / King of the Court scoring).
#pragma once
#include <string>

namespace pickle {

struct SurvCfg { int target = 5; const char* ladder[8] = {"easy", "easy", "medium", "medium", "hard", "hard", "legend", "legend"}; };
inline const SurvCfg SURV{};
constexpr int KOC_TARGET = 7;
// round 1, 2, ... -> an AI level id; past the ladder it registers 'surv<N>' (Legend, a little faster / sharper per round)
std::string survivalDiff(int round);

}  // namespace pickle
