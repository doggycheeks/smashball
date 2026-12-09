// PickleGame: the game modes' flow (src/ui/modes.js): King of the Court's rotating challengers, Survival's rounds,
// Mini Pickleball, per-player match stats, the MVP vote after doubles matches and Target Practice. The scoring rules
// are in PickleCore (modes.js) and survival.h. Texts keep the browser's light markup (<b>, <br>, <kbd>).
#pragma once
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <vector>

#include "pickle/game/json.h"
#include "pickle/game/matchflow.h"

namespace pickle {

std::string esc0(const std::string& s);   // HTML-escape (& < > " ')
std::string survivalLabel(int round);     // the opponent's level name (Rookie .. Legend, then Legend+N)

inline const std::vector<std::string> KOC_NAMES = {"Blaze", "Dash", "Nova", "Rocco", "Juno", "Kai", "Mira", "Tess", "Ozzy", "Lena", "Vik", "Pia", "Ace", "Remy", "Zane", "Ivy"};
struct KocRun { int n = 1, beaten = 0; std::vector<std::string> pool; bool swap = false; };

struct Hint { std::string html; double secs; };
struct LaterCallout { double delay; std::string text, sub, kind; int kocN; };   // shown after `delay` s if koc->n is still kocN ('' = nothing)
struct ModesOut { std::vector<Hint> hints; std::vector<LaterCallout> later; bool replayHint = false; bool swapped = false; };
struct ModeResults { std::optional<std::string> title, sub, rematch; bool showReplay = false; };
struct PStat { int hits = 0, winners = 0, errors = 0, sweet = 0; };

struct Mvp {
  std::map<int, int> votes;            // voter -> player
  std::optional<int> mine; bool done = false, online = false; double end = 0;   // end: ms
  int win = 0; std::vector<int> tally;
};

struct Modes {
  std::optional<KocRun> koc; std::optional<int> survRound;
  std::vector<PStat> pstats; int lastHit[2] = {-1, -1}; bool replayHintShown = false;
  std::optional<Mvp> mvp;

  // the startMatch options for each mode (S: the save, for diff / venue / format)
  Json kocStart(const Json& S, const std::function<double()>& random);   // a new run (a shuffled challenger pool)
  Json survStart(int round);
  static Json miniOpts(const Json& S);

  void kocNames(FlowGame& g) const;
  // the next challenger walks on (after the computer player lost a rally): its look (the Unreal side swaps the rig;
  // the sim athlete's paddle / signature follow the look here) + the hint
  std::optional<Hint> kocNextChallenger(FlowGame& g);

  std::vector<Hint> onStart(FlowGame& g);                 // per-player stats, mode names, the mode's hint
  ModesOut onEvent(const Json& e, FlowGame& g);            // each browser-shaped event (hit / serveSetup / rallyEnd)
  void quit();
  ModeResults gameOver(const FlowGame& g, bool won, Json& S, bool hasReplay);   // best scores + the results card's texts
  // the next start for a mode (Survival's next round, KOC again); nothing = not a mode match
  std::optional<Json> rematch(const FlowGame& g, const Json& S, const std::function<double()>& random);

  // ---- the MVP vote (doubles). nowMs: the clock; local: localSides(). Returns messages to send ('mvpv' / 'mvp').
  double mvpScore(int i) const;
  void mvpStart(const FlowGame& g, double nowMs, const std::function<double()>& random);
  int mvpPick(int voter, const std::function<double()>& random) const;
  bool mvpAllIn() const;
  std::vector<Json> mvpVote(int i, const FlowGame& g, Json& S);
  std::vector<Json> mvpFinish(const FlowGame& g, Json& S);
  std::vector<Json> mvpTick(const FlowGame& g, double nowMs, Json& S);   // the 0.5 s timer: the host / offline closes the vote
  std::vector<Json> mvpNet(const Json& m, const FlowGame& g, Json& S);   // 'mvpv' (to the host, m._idx = the voter) / 'mvp'
};

// ---- Target Practice (free practice kind 'target'): 3 targets on the far half, 60 s
struct TargetT { double time = 60; double sizes[3][2] = {{0.38, 5}, {0.55, 3}, {0.8, 2}}; int count = 3; };
inline const TargetT TARGET{};
struct Target { double r, pts, x = 0, z = 0, pop = 0; };
struct TargetGame {
  bool on = false, over = false; std::vector<Target> list; double score = 0, left = 0; int combo = 0, hits = 0, shots = 0;
  std::string feedback;   // the practice panel's feedback line (HTML)
  void start(const std::function<double()>& random);
  void stop();
  void place(size_t i, const std::function<double()>& random);
  bool update(double dt, Json& S);                          // true when time just ran out
  void onIn(const Call& call, bool hasCall, const std::function<double()>& random);   // the player's ball landed in
  void onMiss();
  double streak() const;                                    // the current streak multiplier
};

}  // namespace pickle
