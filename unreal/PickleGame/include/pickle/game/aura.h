// PickleGame: port of src/core/aura.js (v2.25) - the aura's height rule. In a rally / while the serve is in the air the
// aura stays under AURA_LOW (feet to hips); otherwise it may rise to AURA_HIGH; the limit eases between them over
// AURA_EASE s. The drawing (ground ring + particles, Low quality = ring only) is in unreal/ROADMAP.md "Later -> Effects".
#pragma once
#include <optional>
#include <string>
#include <vector>

namespace pickle {

inline constexpr double AURA_LOW = 1.0, AURA_HIGH = 1.9, AURA_EASE = 0.4, AURA_R = 0.6;
inline const std::vector<std::string> AURA_IDS = {"golddust", "frost", "shadow", "electric", "rainbow", "ember"};
bool auraLowState(const std::string& state);                                  // ball in play: kept low
double auraStep(std::optional<double> H, const std::string& state, double dt);   // H after dt (no H = AURA_HIGH)

}  // namespace pickle
