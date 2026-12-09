// PickleGame: the match flow from src/main.js - what the game does with the simulation's events (callouts on the
// screen, the match stats, the lifetime counters, celebrations, emote bubbles, the finale), the results card at the
// end of a match (with XP, ranked and career), and the walkout intro cards.
//
// Engine-free: the Unreal side calls handle() after every simTick with PickleCore's events and shows what comes
// back (UMG callouts, animation montages, effects). Everything the browser game decides is decided here.
#pragma once
#include <optional>
#include <string>
#include <vector>

#include "pickle/game/json.h"
#include "pickle/game/ranked_flow.h"
#include "pickle/sim.h"

namespace pickle {

// PickleCore event -> the browser game's event object ({type, side, idx, info:{...the contact}, winner, games, ...})
Json eventJson(const Event& e);

struct FlowGame {   // Game.* (and a few settings) for this match
  std::string mode = "single";           // single | local | host | guest | watch | tutorial
  std::string kind = "casual";           // casual | ranked | career | local | ...
  std::vector<std::string> names = {"You", "CPU"};   // per side (Game.names)
  std::vector<std::string> pnames;       // per player ('' = use the side's name)
  std::vector<int> local = {0};          // localSides(): this machine's players
  int localSide = 0;
  std::vector<Json> looks;               // per player (celebration, emotes, nick, title, phrase, winFx)
  std::vector<std::string> ctrl;         // per player: human | ai | remote
  bool lobby = false, lobbyAuto = false, lobbyHost = false;
  Json lobbyElos;                        // ranked lobby: ELO per player index (array) or undefined
  std::vector<std::optional<double>> peopleElo;   // lobby: each player's ELO for the intro card (by index)
  std::optional<double> peerElo;         // online 1v1: the opponent's ELO from their hello
  Json career;                           // Game.lastOpts.career ({t, i}) or undefined
  bool recorded = false, hacked = false; std::string modeId;
  Json humans;                           // Game.humans (v2.25): a lobby's seats that are people (array) or undefined
  bool shake = true;                     // S.shake != 'off'
  std::string today; double nowMs = 0;   // the local date key (first win of the day) + the time (seasons)
  bool meKing = false;                   // the ranked board says this player is the Pickle King (intro label)
  bool isDev = false; std::string accountName;   // DEV title allowed; the signed-in name (profName)
};
struct MatchStats { int rallies = 0, longest = 0; int hits[2] = {0, 0}, perfect[2] = {0, 0}; double best[2] = {0, 0}; int faults[2] = {0, 0}, winners[2] = {0, 0}; };
struct MyStats { int hits = 0, perfect = 0; double best = 0; int won = 0, lost = 0, longest = 0; };   // Game.my
struct Callout { std::string text, sub, kind; };   // kind: info | good | bad | serve
struct FlowFx { double shake = 0, slowmo = 1; bool matchPoint = false; bool finale = false; int finaleWinner = 0; };
struct Results {
  bool won = false, watching = false;
  std::string title, score, sub;
  std::vector<std::vector<std::string>> rows;   // [label, side 0, side 1]; the last row is rallies / longest
  std::vector<std::string> prog;                // XP / level, the ranked lines, the career line
  std::optional<RankedEnd> ranked;
  Json careerNext;                              // [t, i] or null
  std::string rematch; bool rematchDisabled = false, rematchHidden = false;
  bool lost = false;                            // the loss banner colours
  bool recordMatch = false;                     // send it to the leaderboard / stats (cloudRecordMatch)
};
struct FlowOut {   // what one batch of events asks the presentation to do, in order
  std::vector<Callout> callouts;
  std::vector<std::pair<int, std::string>> reacts;    // player, animation clip (celebration / 'disappoint')
  std::vector<std::pair<int, std::string>> emotes;    // player, bubble text
  std::vector<std::pair<int, std::string>> winFx;     // player, point-win effect style
  std::vector<int> splitSteps, trailFrom, hitPopups;  // players
  std::optional<Results> results;                     // the match ended (gameOver)
};
struct IntroCard { int idx; std::string kick, name, title, meta, phrase, clip; bool dev = false; };

class MatchFlow {
 public:
  FlowGame g; MatchStats stats; MyStats my; FlowFx fx;
  explicit MatchFlow(FlowGame game = {}) : g(std::move(game)) {}
  FlowOut handle(const std::vector<Json>& events, Json& S);   // S = the save (S.prof counters, XP, ranked, career)
  FlowOut handle(const std::vector<Event>& events, Json& S);
  Results gameOver(int winner, Json& S);
  // walkout intros: each player in turn for 1.9 s (doubles 0, 2, 1, 3); none in the tutorial / practice / spectating
  struct Intro { std::vector<int> list; size_t i = 0; double t = 0, per = 1.9; };
  std::optional<Intro> intro;
  std::optional<IntroCard> introStart(Json& S);              // the first card, or nothing
  std::optional<IntroCard> introUpdate(double dt, Json& S, bool* ended = nullptr);   // a new card when it turns over
  IntroCard introCard(int idx, Json& S);
 private:
  std::string N(int side) const { return side >= 0 && side < int(g.names.size()) ? g.names[side] : ""; }
  std::string pname(int idx) const { return idx >= 0 && idx < int(g.pnames.size()) ? g.pnames[idx] : ""; }
  bool isLocal(int idx) const;
  const Json& look(int idx) const;
};

}  // namespace pickle
