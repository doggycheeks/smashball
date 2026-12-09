// PickleGame: port of src/core/aura.js (v2.25).
#include "pickle/game/aura.h"
#include <algorithm>
#include <cmath>

namespace pickle {

bool auraLowState(const std::string& state) { return state == "rally" || state == "serving"; }

double auraStep(std::optional<double> H, const std::string& state, double dt) {
  const double goal = auraLowState(state) ? AURA_LOW : AURA_HIGH;
  const double k = (AURA_HIGH - AURA_LOW) / AURA_EASE * std::max(0.0, std::isnan(dt) ? 0.0 : dt);
  const double h = H && std::isfinite(*H) ? *H : AURA_HIGH;
  return h < goal ? std::min(goal, h + k) : std::max(goal, h - k);
}

}  // namespace pickle
