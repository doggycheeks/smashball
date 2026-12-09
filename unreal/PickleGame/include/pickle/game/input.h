// PickleGame: the controls' logic from src/main.js - hold-to-charge swings (the release is the swing), the serve bar,
// swing modifiers (power / curve), screen-relative movement, keyboard / mouse aim and the aim clamp. Engine-free:
// Unreal's Enhanced Input reports presses / releases / axes, these functions turn them into Sim.inputs.
#pragma once
#include <functional>
#include <optional>
#include <string>

#include "pickle/game/json.h"
#include "pickle/swing.h"

namespace pickle {

constexpr double CHARGE_T = 0.7;      // a full rally charge (game time: slow motion slows it too)
constexpr double SERVE_FILL = 1.2;    // the serve bar to the top (its green zone is SERVE_ZONE in PickleCore)

struct Charge { double t0 = 0; bool power = false, serve = false; int mouse = 0; bool pad = false; };
struct ChargeSlots { std::optional<Charge> slot[2]; };
// may a charge start now? (in a match, not paused, no intro, nobody still loading, not spectating)
struct ChargeGate { bool inGame = true, paused = false, intro = false, waiting = false, watching = false; };
bool servingSlot(int idx);                                   // this player is serving (Match.state serve / serving)
double chargeLevel(const ChargeSlots& c, int k, double simT); // 0.. (1 = full; the serve bar can't pass 1 when released)
bool chargeStart(ChargeSlots& c, int k, int idx, bool forcePower, const ChargeGate& gate, double simT);
// let go: the swing's charge (0..1) and whether the press was a power press; nothing if no charge was held
struct Release { bool power; double charge; };
std::optional<Release> chargeRelease(ChargeSlots& c, int k, double simT);
// swingPressed: the modifiers for a swing. heldPower / curve: what's held right now (-1 left, 0, +1 right).
// charge: the release's charge (nothing = a plain press, 0.75). hackPower: the DEV full-power hack.
// what's held for slot k (heldMods): power = its power key(s) (solo: also ShiftRight, the right mouse button, a pad's
// power) and curve = curveR - curveL. isDown(code) says whether a key (browser code) is down.
struct Held { bool power; double curve; };
Held heldMods(const Json& S, bool localMode, int k, bool forcePower, const std::function<bool(const std::string&)>& isDown,
              bool mouseRight = false, bool padPower = false, double padCurve = 0);
Mods swingMods(bool forcePower, bool heldPower, double curve, std::optional<double> charge, bool hackPower = false);

struct Move { double mx, mz; };
Move toWorld(int side, double r, double f);                  // screen right / forward -> world (side 1 looks the other way)
XZ keyAim(int side, double r, double f);                     // keyboard aim: left/right steer, up = deep, down = short
XZ mouseAim(int side, const std::optional<XZ>& groundHit);   // the mouse ray's point on the court (nothing = it missed)
XZ aimFor(int idx, XZ aim);                                  // clamped into the court / the service box

// key bindings (Settings -> Controls): KEY_DEF merged with S.keybinds (browser key codes, e.g. 'KeyW', 'Space')
Json keyDefaults();
Json binds(const Json& S, int k);

}  // namespace pickle
