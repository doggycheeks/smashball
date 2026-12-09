#include "pickle/game/input.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/sim.h"

namespace pickle {

namespace { double clampd(double v, double a, double b) { return std::max(a, std::min(b, v)); } }

bool servingSlot(int idx) { return (Match.state == MState::Serve || Match.state == MState::Serving) && Match.serverIdx == idx; }

double chargeLevel(const ChargeSlots& c, int k, double simT) {
  const auto& s = c.slot[k]; if (!s) return 0;
  return std::max(0.0, simT - s->t0) / (s->serve ? SERVE_FILL : CHARGE_T);
}
bool chargeStart(ChargeSlots& c, int k, int idx, bool forcePower, const ChargeGate& g, double simT) {
  if (c.slot[k] || !g.inGame || g.paused || g.intro || g.waiting || g.watching) return false;
  Charge ch; ch.t0 = simT; ch.power = forcePower; ch.serve = servingSlot(idx) && Match.state == MState::Serve;
  c.slot[k] = ch; return true;
}
std::optional<Release> chargeRelease(ChargeSlots& c, int k, double simT) {
  if (!c.slot[k]) return std::nullopt;
  double lv = std::min(1.0, chargeLevel(c, k, simT)); bool power = c.slot[k]->power;
  c.slot[k].reset();
  return Release{power, lv};
}
Held heldMods(const Json& S, bool localMode, int k, bool forcePower, const std::function<bool(const std::string&)>& isDown,
              bool mouseRight, bool padPower, double padCurve) {
  const Json b = binds(S, localMode ? k : 0);
  bool power = forcePower || isDown(b["power"].s()) || (!localMode && (isDown("ShiftRight") || mouseRight)) || padPower;
  double curve = (isDown(b["curveR"].s()) ? 1 : 0) - (isDown(b["curveL"].s()) ? 1 : 0);
  if (curve == 0) curve = padCurve;
  return {power, curve};
}
Mods swingMods(bool forcePower, bool heldPower, double curve, std::optional<double> charge, bool hackPower) {
  Mods m; m.power = forcePower || heldPower; m.curve = curve;
  m.charge = clampd(charge ? *charge : 0.75, 0, 1);
  if (hackPower) m.charge = 1;
  return m;
}

Move toWorld(int side, double r, double f) { return side == 0 ? Move{r, -f} : Move{-r, f}; }
XZ keyAim(int side, double r, double f) {
  double s = side == 0 ? -1 : 1, depth = 4.6 + 1.4 * f;
  double x = (side == 0 ? 1 : -1) * 2.1 * r;
  if (Match.state == MState::Serve || Match.state == MState::Serving) {   // into the diagonal service court
    double h = Match.serverX > 0 ? -1 : Match.serverX < 0 ? 1 : 0;   // -Math.sign(serverX)
    x = h * clampd(x * h > 0 ? std::abs(x) : 1.5, 0.6, HW - 0.5);
    return {x, s * clampd(depth, KITCHEN + 0.9, HL - 0.6)};
  }
  return {x, s * depth};
}
XZ mouseAim(int side, const std::optional<XZ>& hit) {
  double s = side == 0 ? -1 : 1;
  if (!hit) return {0, s * HL / 2};
  return {clampd(hit->x, -HW - 1, HW + 1), s * clampd(hit->z * s, 0.3, HL + 1)};
}
XZ aimFor(int idx, XZ aim) {
  if (idx < 0 || idx >= int(Sim.players.size())) return aim;
  return clampAim(Sim.players[idx], aim, servingSlot(idx), Match.serverX);
}

Json keyDefaults() {
  static const Json d = Json::obj({
    {"p1", Json::obj({{"up", "KeyW"}, {"down", "KeyS"}, {"left", "KeyA"}, {"right", "KeyD"}, {"swing", "Space"}, {"power", "ShiftLeft"}, {"curveL", "KeyQ"}, {"curveR", "KeyE"}, {"sig", "KeyF"}})},
    {"p2", Json::obj({{"up", "ArrowUp"}, {"down", "ArrowDown"}, {"left", "ArrowLeft"}, {"right", "ArrowRight"}, {"swing", "Enter"}, {"power", "ShiftRight"}, {"curveL", "Comma"}, {"curveR", "Period"}, {"sig", "Quote"}})}});
  return d;
}
Json binds(const Json& S, int k) {
  const char* w = k ? "p2" : "p1";
  Json o = Json::object(); assign(o, keyDefaults()[w]);
  const Json& kb = jsOr(S["keybinds"], Json::object());
  assign(o, jsOr(kb[w], Json::object()));
  return o;
}

}  // namespace pickle
