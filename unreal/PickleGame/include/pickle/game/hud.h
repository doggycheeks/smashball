// The match HUD's logic (src/ui/hud.js + the focus slow motion in main.js loopFrame): what the scoreboard, callouts,
// shot pop-ups, held-modifier tag, signature meters, charge / serve bars and emote bubbles SAY and WHEN, and the
// contact-time prediction that drives the focus / kitchen-battle slow motion. Drawing them (UMG widgets, projecting a
// player's feet to the screen) is the engine's job: every function here returns plain values for it.
#pragma once
#include <optional>
#include <string>
#include <vector>
#include "pickle/sim.h"
#include "pickle/game/json.h"
#include "pickle/game/input.h"

namespace pickle {

// Colours as the browser writes them (CSS): the theme tokens stay names, the widget maps them.
struct Popup { std::string txt, col; };
// hudHitResult: the pop-up over the charge bar after a local player's hit. info = the hit event's info (edge, dive,
// drive, curve, sweet, qT, serveZone, power).
Popup hitPopup(const Json& info);
// callout(big, small, kind): the banner's colour for a kind ('good' / 'bad' / 'serve' / anything else).
std::string calloutColor(const std::string& kind);
// the shot-modifier tag while holding power / curve ('' = hidden)
std::string modsText(const Held& m);
// the ping line on online matches (Net.rtt in seconds, Net.via 'p2p' | 'relay' | 'server')
std::string pingText(double rtt, const std::string& via);
// Signature move names (SIGS[*].name); an unknown id is Super Strike, like the HUD.
std::string sigName(const std::string& id);

struct Scoreboard {
  std::string call, sinfo;               // "4 – 2 – 1" and "Kai serving · right · to 11"
  int server = 0;                        // the side whose serve dot is on
  std::vector<bool> pips[2];             // games won (best of 3 / 5), empty for a single game
};
// names = Game.names (per side), pnames = Game.pnames (per player; may be empty)
Scoreboard scoreboard(const std::vector<std::string>& names, const std::vector<std::string>& pnames);

struct SigMeter { bool show = false; std::string name, key; double fill = 0 /* percent, rounded */; bool full = false, armed = false, right = false; };
// a local slot's signature meter (k = slot, localMode = Game.mode 'local': P2's key is ' and its meter sits right)
SigMeter sigMeter(const Athlete* a, int k, bool localMode);

// The charge bar under a local player and the serve bar beside their view (hudCharge). viewX / viewW = the view's
// left edge and width as fractions of the screen (split screen), W = screen width in px.
struct ChargeView {
  bool show = false, full = false, charging = false; double level = 0; std::string resTxt, resCol;
  bool serveOn = false, serveGreen = false, serveFull = false; double serveLevel = 0, serveLeft = 0;
};

struct HudMeter { bool use = false; std::optional<double> pred; double predSim = 0; std::optional<double> contactAbs; std::string reach; };
struct HudChg { double resT = 0; std::optional<Popup> res; };
struct HudEmote { std::string txt; double t = 0; };

struct Hud {
  double coT = 0, hintT = 0; HudChg chg[2]; HudMeter meter[2]; long frame = 0;
  std::optional<double> lastContactAbs; std::string lastReach;   // HUD.lastContactAbs / lastReach ('', 'dive', 'far')
  HudEmote emote[4];

  // hudShow(true): which slots have a local player (local = localSides())
  void show(const std::vector<int>& local);
  // callout(...) shows the banner for 2 s; hudHint(...) the hint for secs (default 9)
  void callout() { coT = 2.0; }
  void hint(double secs = 0) { hintT = secs ? secs : 9; }
  void hitResult(int idx, const Json& info, const std::vector<int>& local);
  void emoteShow(int idx, const std::string& txt) { emote[idx] = {txt, 2.2}; }
  // seconds until the ideal moment to press swing for the incoming ball (null: none reachable). prevAbs = the last
  // predicted contact (sim time): the pick sticks to it.
  std::optional<double> predictContactTime(const Athlete& a, std::optional<double> prevAbs);
  // meterTime(m): the prediction aged to now
  std::optional<double> meterTime(int k) const;

  // hudUpdate's timers and per-slot predictions (dt = the frame's game dt). Returns which banner / hint timed out.
  struct Tick { bool calloutOff = false, hintOff = false; };
  Tick update(double dt, const std::vector<int>& local);
  // hudCharge for slot k (realDt = the real frame time, used for the pop-up timer). chargeLevel from input.h.
  ChargeView charge(int k, double realDt, const std::vector<int>& local, const ChargeSlots& ch, bool hasView, double viewX, double viewW, double W);
  // hudEmotes' timer for player i: the bubble's text while it shows, else nullopt (hidden)
  std::optional<std::string> emoteStep(int i, double realDt, bool hasView);
};

// main.js loopFrame's focus slow motion: time eases down while a local player's ball is arriving (offline modes
// only), a kitchen-battle ball coming at you runs at BATTLE_SLOW. Returns the boost for local players' inputs.
// battleLastT = Battle.last.t (sim time of the last battle shot), when there is one.
constexpr double BATTLE_SLOW = 0.5;
struct Focus {
  double focus = 1;
  double step(double dt, const std::string& mode, const std::vector<int>& local, const Hud& hud, bool focusOn, std::optional<double> battleLastT = std::nullopt);
};

}  // namespace pickle
