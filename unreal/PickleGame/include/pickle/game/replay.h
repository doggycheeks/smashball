// PickleGame: replays (src/render/replay.js). Every match records the rally in progress as snapshots (netproto's
// snapshotObj, the same data spectators get) at 60 Hz; when a rally ends it (plus 1.3 s) is kept as the last replay.
// Playback puts those snapshots into Sim instead of the live match (which is saved first and put back afterwards),
// in slow motion by default; the camera director's replay mode (camera.h, CamInput.replay) films it.
#pragma once
#include <optional>
#include <string>
#include <vector>

#include "pickle/game/json.h"
#include "pickle/sim.h"

namespace pickle {

constexpr double REPLAY_HZ = 60, REPLAY_MAX_S = 25, REPLAY_TAIL = 1.3;

struct ReplayClip { std::vector<Json> snaps; std::vector<std::string> names; Json end; };   // end: {reason, sub, winner}
struct ReplaySave {   // the live match, put back when the replay closes
  double t, tickStart, span; Ball ball; std::vector<Athlete> players; MState state; bool fromResults;
};
struct ReplayPlay { std::vector<Json> snaps; double t, speed = 0.4, hold = 0; ReplaySave save; Json end; };
struct ReplayBar { std::string speed, why; double progress; };   // the bar under the replay (speed, how the point ended)

struct Replays {
  std::vector<Json> cur;                // the rally being recorded
  std::optional<ReplayClip> last;       // the last finished rally
  std::optional<ReplayPlay> on;         // playing now
  double tailUntil = -1, lastRec = -1;
  Json endInfo;

  void reset();
  // record a snapshot (offline / host: snapshotObj() of the live match; guest / spectator: the newest snapshot)
  void record(const Json& snap, const std::vector<std::string>& names);
  // once per drawn frame: offline / host record the live match; guest / watch record what arrives (newest = null: none)
  void tick(const std::string& mode, const Json* newest, double slowmo, const std::vector<std::string>& names);
  void onEvent(const Json& e, const std::vector<std::string>& names);   // serveSetup / rallyEnd (browser-shaped events)
  void commit(const std::vector<std::string>& names);
  // T between points: offline matches only (single / local), in a match, not already playing
  bool canNow(const std::string& mode, bool inGame) const;
  bool start(bool fromResults, const std::vector<std::string>& names);   // false: nothing to show
  // put the live match back. Returns the save (the caller restores its own UI: pause menu, results card, finale)
  std::optional<ReplaySave> stop();
  // one drawn frame of playback: Sim shows the replay at on->t. Returns the time to draw at (for the camera / Clock)
  double frame(double dt);
  // keys while it plays: Space / Enter speed, ArrowLeft / ArrowRight skip 1.5 s, KeyT / Escape / KeyP close.
  // Returns true if it closed.
  bool key(const std::string& code);
  ReplayBar bar() const;
};

}  // namespace pickle
