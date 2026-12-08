#include "pickle/game/dynres.h"

#include <algorithm>
#include <cmath>

namespace pickle {

bool dynresUpdate(DynresState& st, const DynresFrame& f) {
  const DynresCfg& D = DYNRES; const double dt = f.dt;
  if (!(dt > 0) || dt >= D.hitch) return false;
  st.t += dt;
  st.refresh += (dt - st.refresh) * (dt < st.refresh ? 0.2 : 0.005);
  st.refresh = std::min(D.refreshMax, std::max(D.refreshMin, st.refresh));
  const double budget = st.refresh * 1000;
  const bool over = dt > st.refresh * D.miss || (f.gpuMs && *f.gpuMs > budget * D.gpuOver);
  const double gpu = f.gpuMs ? *f.gpuMs : 0, work = f.workMs;
  const bool under = !over && dt <= st.refresh * 1.2 && std::max(work, gpu) < budget * D.headroom;
  auto set = [&](double s) {
    double v = std::round(std::min(D.max, std::max(D.min, s)) * 100) / 100;   // (Math.round: halves never occur here)
    bool ch = v != st.scale; st.scale = v; return ch;
  };
  if (over) {
    st.underT = 0; st.overT += dt;
    if (st.overT >= D.overHold) {
      st.overT = 0;
      if (st.lastUp >= 0 && st.t - st.lastUp < 2 * st.hold) { st.hold = std::min(D.holdMax, st.hold * 2); st.lastUp = -1; }
      return set(st.scale - D.step);
    }
  } else if (under) {
    st.overT = 0; st.underT += dt;
    if (st.underT >= st.hold) {
      st.underT = 0;
      if (st.scale < D.max) { st.lastUp = st.t; return set(st.scale + D.step); }
    }
  }
  return false;
}

}  // namespace pickle
