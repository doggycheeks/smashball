#include "pickle/game/survival.h"

#include <algorithm>
#include "pickle/constants.h"

namespace pickle {

std::string survivalDiff(int round) {
  const int r = std::max(1, round);
  if (r <= 8) return SURV.ladder[r - 1];
  std::string id = "surv" + std::to_string(r);
  for (const auto& d : extraDiffIds()) if (d == id) return id;
  const DiffLevel& L = diffById("legend");
  const double k = std::min(r - 8, 10);
  DiffLevel d = L;
  extraDiffIds().push_back(id); d.id = extraDiffIds().back().c_str();
  d.speed = L.speed * (1 + 0.025 * k); d.react = std::max(0.08, L.react - 0.005 * k); d.mistime = std::max(0.07, L.mistime - 0.006 * k);
  d.mishit = std::max(0.06, L.mishit - 0.008 * k); d.miss = std::max(0.0005, L.miss * (1 - 0.08 * k)); d.iq = std::min(0.99, L.iq + 0.006 * k);
  extraDiffs().push_back(d);
  return id;
}

}  // namespace pickle
