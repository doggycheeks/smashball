// PickleGame: port of src/core/dynres.js - automatic render resolution, one frame at a time. In Unreal the scale goes to
// r.ScreenPercentage (or Unreal's own dynamic resolution can replace it; this keeps the browser game's behaviour).
#pragma once
#include <optional>

namespace pickle {

struct DynresCfg { double min = 0.7, max = 1, step = 0.1, overHold = 0.5, underHold = 3, holdMax = 24, miss = 1.5, headroom = 0.6,
  gpuOver = 0.9, hitch = 0.09, refreshMin = 1.0 / 240, refreshMax = 1.0 / 50; };
inline const DynresCfg DYNRES{};
struct DynresState { double scale = 1, refresh = 1.0 / 60, overT = 0, underT = 0, hold = DYNRES.underHold, lastUp = -1, t = 0; };
inline DynresState dynresNew() { return DynresState{}; }
struct DynresFrame { double dt = 0, workMs = 0; std::optional<double> gpuMs; };
bool dynresUpdate(DynresState& st, const DynresFrame& f);   // true when st.scale changed

}  // namespace pickle
