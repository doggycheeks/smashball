// PickleCore: port of src/core/rules.js, sim.js, ai.js and the scoring half of modes.js - the match itself.
// simInit sets up a match; simTick advances exactly TICK (1/120 s). The Unreal side fills Sim.inputs for local
// players every tick, reads Sim.events after it, and draws players / ball from Sim (interpolating prev -> pos).
// Online (v1.8.9 lag compensation): a 'remote' player (an online guest on the host) owns its position (Input pos /
// vel / posT), and its swings are replayed from the moment it pressed (remoteSwing over the last 0.5 s of history);
// a rally end the guest could still prevent waits its lag (Match.pend). Not ported yet (see ROADMAP.md): kitchen battle
// shots (off in the browser game since v2.4.1), DEV hacks, the tutorial / ball machine, Survival's generated levels.
#pragma once
#include <climits>
#include <map>
#include <string>
#include <vector>
#include "pickle/swing.h"

namespace pickle {

enum class MState { Menu, Serve, Serving, Rally, Point, Over, Drill };
const char* stateName(MState s);

struct Call { bool in = false; double margin = 0, x = 0, z = 0; std::string reason; };
struct Pend { int winner; std::string reason, sub; double at; };
struct MatchState {
  MState state = MState::Menu; int score[2] = {0, 0}; int server = 0, serverIdx = 0, serverNum = 1; int courtR[2] = {0, 1};
  double serverX = 1.5; int target = 11; int lastHitter = -1, shots = 0, bounces = 0; double timer = 0; int pendingWinner = -1;
  double sinceHit = 0; std::optional<Call> lastCall; std::string lastReason; int games[2] = {0, 0}; int bestOf = 1;
  int firstServer = 0; bool nextGame = false; std::optional<Pend> pend; int king = 1;
};
inline MatchState Match;

// Events for the presentation layer (sounds, effects, HUD). type + a few named fields.
struct Event {
  std::string type;
  std::map<std::string, double> n;        // numbers: side, idx, winner, ...
  std::map<std::string, std::string> s;   // text: reason, sub, stroke, id, ...
  int num(const char* k, int def = -1) const { auto it = n.find(k); return it == n.end() ? def : int(it->second); }
};

struct Cfg {
  std::string diff = "medium"; int target = 11, bestOf = 1;
  bool practice = false, tutorial = false, rally = false, koc = false, mini = false; int winBy = 0;
  Weather weather{};
};
struct Input {
  double mx = 0, mz = 0; XZ aim; bool swing = false; std::optional<double> swingT; std::optional<Mods> swingMods;
  bool assist = false; double boost = 1; bool arm = false; std::optional<int> emote;
  // a remote player's own report (the host's copy of the guest's 'in' message): where it is, its speed, when (Sim.t)
  std::optional<XZ> pos; XZ vel; std::optional<double> posT; double alt = 0;
};
Input newInput(int side);

struct LastContact { int side; V3 p; double t; int faceSide; ShotResult shot; };
struct SimState {
  double t = 0; Ball ball; Ball prevBall; std::vector<Athlete> players; std::vector<Event> events; Cfg cfg;
  std::vector<std::string> ctrl;   // per player: 'human' (this machine), 'ai'
  std::vector<Input> inputs;
  std::optional<LastContact> lastContact; struct { int hits = 0, tunnelChecks = 0; } stats; int gen = 0;
  double remoteLag = 0;                         // online host: how far behind a guest sees the game (s)
  std::vector<std::optional<double>> lagOf;     // per remote player (lobbies)
};
inline SimState Sim;

// rules.js
inline bool isDoubles() { return Sim.players.size() > 2; }
Athlete* partnerOf(const Athlete& a);
int partnerIdx(int i);
void matchReset(int target, int bestOf);
Call courtCall(double x, double z, int side);
Call serveCall(double x, double z, int recv);
inline bool feetInKitchen(const Athlete& a) { return std::abs(a.pos.z) - FOOT_R <= KITCHEN; }
void emit(Event e);
inline double courtX(int side, bool right) { return (side == 0 ? 1 : -1) * (right ? 1 : -1) * 1.5; }
bool serverInRight();
std::vector<XZ> servePositions();
void setupServe();
void startServe(Athlete& a, XZ aim, const Mods* mods);
bool rulesOnHit(Athlete& a, const ShotResult& info);
void rulesOnBall(const BallEvent& e);
void rulesTick(double dt);
void fault(int side, const std::string& reason, const std::string& sub = "");
void endRally(int winner, const std::string& reason, const std::string& sub = "");
void endRallyNow(int winner, const std::string& reason, const std::string& sub = "");

// modes.js (scoring only)
struct ModeEnd { bool sideOut = false, crown = false, dethroned = false; };
ModeEnd modeRallyEnd(int winner);
int modeGameWon();
struct MiniT { double scale, target, speed; };
constexpr MiniT MINI{0.72, 7, 1.15};

// sim.js
void simInit(const Cfg& cfg, const std::vector<Look>& looks, const std::vector<std::string>& ctrl = {});
void simTick();
void swingRequest(Athlete& a, std::optional<double> t0);
constexpr double REWIND_MAX = 0.5;   // a guest swing is replayed from at most this far back
bool remoteSwing(Athlete& a, double t0, XZ aim, const Mods* mods);
void histClear();
void startSwing(Athlete& a, XZ aim, const Mods* mods, std::optional<double> tBody = std::nullopt);
void driveHuman(Athlete& a, Input& inp, double dt);   // a human player: keys + auto-move (also the online guest predicting itself)
void moveAthlete(Athlete& a, double desX, double desZ, double dt, double accelK = 1);
void clampAthlete(Athlete& a);
bool ballComing(int side);
int teamTaker(int side);
Athlete* oppOf(const Athlete& a);
void applyHit(Athlete& a, const PaddleHit& hit, bool block = false);
std::string sigOf(const Athlete& a);
bool sigFreeze(Athlete& a);
constexpr double MAGNET_R = 1.9, MAGNET_KEYS = 0.25;
struct BattleT { bool on; double zone, arrive0, decay, arriveMin; int maxLevel; double perfect, good; };
constexpr BattleT BATTLE{false, 2.134 + 1.5, 0.55, 0.925, 0.38, 6, 0.13, 0.28};   // zone: fixed when the JS loads (regulation kitchen)
struct BattleState { bool active = false; int level = 0, by = -1, aiReturns = 0, aiLimit = 0; };
inline BattleState Battle;
inline void battleReset() { Battle.active = false; Battle.level = 0; Battle.by = -1; Battle.aiReturns = 0; }

// ai.js
struct AIPlan { bool leave = false; PathPt pt{}; XZ stand; double tHit = 0, swingAt = 0; bool late = false; };
struct AIState {
  std::optional<AIPlan> plan; double replanAt = 0, serveAt = 0, noise = 0; int shotId = -1; std::optional<XZ> lastGoal;
  double reactAt = -1e300; bool whiff = false; double mistime = 0, offHit = 0, offAng = 0; bool rush = false;
  int ocShot = INT_MIN; std::optional<double> ocX; int frzShot = INT_MIN;
};
AIState& aiS(const Athlete& a);
void aiReset();
XZ aiUpdate(Athlete& a, Athlete& opp, double dt);

}  // namespace pickle
