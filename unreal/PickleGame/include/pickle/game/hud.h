// The match HUD's logic (src/ui/hud.js): what the scoreboard, callouts, shot pop-ups, held-modifier tag, signature
// meters, charge / serve bars and emote bubbles SAY and WHEN. Drawing them (UMG widgets, projecting a player's feet to
// the screen) is the engine's job: every function here returns plain values for it. (v2.24.1: there is no slow motion
// before a shot any more, so the contact-time prediction that drove it is gone too.)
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

struct HudChg { double resT = 0; std::optional<Popup> res; };
struct HudEmote { std::string txt; double t = 0; };

struct Hud {
  double coT = 0, hintT = 0; HudChg chg[2]; long frame = 0;
  HudEmote emote[4];

  // callout(...) shows the banner for 2 s; hudHint(...) the hint for secs (default 9)
  void callout() { coT = 2.0; }
  void hint(double secs = 0) { hintT = secs ? secs : 9; }
  void hitResult(int idx, const Json& info, const std::vector<int>& local);
  void emoteShow(int idx, const std::string& txt) { emote[idx] = {txt, 2.2}; }
  // hudUpdate's timers (dt = the frame's game dt). Returns which banner / hint timed out.
  struct Tick { bool calloutOff = false, hintOff = false; };
  Tick update(double dt);
  // hudCharge for slot k (realDt = the real frame time, used for the pop-up timer). chargeLevel from input.h.
  ChargeView charge(int k, double realDt, const std::vector<int>& local, const ChargeSlots& ch, bool hasView, double viewX, double viewW, double W);
  // hudEmotes' timer for player i: the bubble's text while it shows, else nullopt (hidden)
  std::optional<std::string> emoteStep(int i, double realDt, bool hasView);
};

}  // namespace pickle
