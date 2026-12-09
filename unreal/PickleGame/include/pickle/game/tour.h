// PickleGame: port of src/tour.js - custom tournaments (v2.18): 1v1 or 2v2, 4 or 8 entries, a 5-character code.
// The creator's game owns the bracket and re-broadcasts it after every change on the Supabase Realtime channel
// 'pb3d-tour-<CODE>' (presence = who is in). Each bracket match: nobody human -> decided at once; one human -> an
// offline match; two or more -> a match-server lobby (lobby.h) whose code comes from the tournament code + match.
// The Unreal side owns the channel: it passes presence syncs / broadcasts in and sends `out` (event + payload, the
// browser's own), so Unreal and browser players can share a tournament. Engine-free C++17.
//
// Deviations (the browser's results depend on its JS engine's sort): the computer names and the seeding's ties are
// shuffled with a Fisher-Yates shuffle (the browser sorts with a random comparator). Kept on purpose: the browser's
// tournament match codes (tourMatchCode) often spell "undefined" (a negative index into CODE_ABC); every player
// computes the same code and the match server accepts it, so it is kept for cross-play.
#pragma once
#include <functional>
#include <optional>
#include <string>
#include <vector>
#include "pickle/game/json.h"
#include "pickle/game/lobby.h"

namespace pickle {

extern const std::vector<std::string> TOUR_CPU;
uint32_t tourHash(const std::string& s);
std::string tourMatchCode(const std::string& code, int r, int m, const Json& started);
struct TourMe { std::string uid, name, version; Json look; double elo = 500; };   // tourUid(), profName(), lookOf(S), rankedStrength(S.prof), GAME_VERSION
Json tourMyInfo(const TourMe& me);
Json tourEntrant(const Json& T, const Json& id);                  // T.entrants[id] or {name:'?', members:[]}
std::vector<std::string> tourHumans(const Json& T, const Json& M);

struct TourSend { std::string event; Json payload; };   // 'track' (presence), 'state', 'hello', 'result'
struct TourOpt { std::string format = "1v1", size = "4", diff = "medium", len = "11"; };
struct TourPlay {                    // tourPlay: how this bracket match is played
  bool offline = false; Json startOpts;                     // offline: startMatch('single', startOpts)
  std::string lobbyCode; bool lobbyHost = false;            // else: a lobby (openLobby)
};

struct Tournament {
  using Rand = std::function<double()>;
  std::optional<std::string> code; Json T; bool isHost = false; Json people = Json::object(); std::string msg; Json playing; TourOpt opt;
  std::string me; bool inGame = false;   // tourUid(); app === 'game' (the caller keeps it current)
  std::vector<TourSend> out;         // to send on the channel (drain)

  void create(const std::string& code, const TourMe& me, const Json& S);   // tourCreate (code = lobbyCode(random))
  void join(const std::string& code);                                       // tourJoin (+ the 9 s timeout: joinTimeout)
  void joinTimeout();
  void subscribed(const TourMe& me);   // the channel is up: track presence; the creator broadcasts, a joiner says hello
  void leave(bool quiet);
  void onState(Json T, const std::string& version);           // a 'state' broadcast
  void onHello() { if (isHost) broadcast(); }
  void onResult(const Json& payload, const Rand& random) { if (isHost) decide(payload["r"], payload["m"], payload["w"], payload["score"], random); }
  void presence(const Json& state, const std::string& version);   // presenceState(): key -> [meta, ...]
  void start(const Rand& random, double nowMs);              // tourStart (the creator)
  void decide(const Json& r, const Json& m, const Json& w, const Json& score, const Rand& random);
  void autoNext();
  std::optional<TourPlay> play(int r, int m, double nowMs);
  void openLobby(Lobby& L, const TourPlay& p, Json& S, const Rand& random) const;   // lobbyOpen + the tournament's settings
  // the results card (tourGameOver): reports the result (the creator decides at once, else a 'result' broadcast)
  struct Over { bool shown = false; std::string resSub, rematch; };
  Over gameOver(const Json& info, int w, bool won, int score0, int score1, bool inLobby, bool lobbyHost, const Rand& random);
  bool rematch(Json& tourInfo, Lobby* L);   // "Back to tournament" (L: the match was a lobby)
  std::string bodyHtml(const Json& S) const;            // tourRender: #trBody
  std::string bracketHtml() const;

 private:
  void broadcast() { if (code && isHost && T.isObj()) out.push_back({"state", T}); }
  void resolveCpu(const Rand& random);
  void advance(const Rand& random);
};

LobbyOut tourLobbyCheck(const Tournament& tour, Lobby& L, Json& S, const std::function<double()>& random);   // after a lobby hello (out.tourCheck)
LobbyOut tourLobbyStart(const Tournament& tour, Lobby& L, Json& S, const std::function<double()>& random);   // also 30 s after openLobby (host)

}  // namespace pickle
