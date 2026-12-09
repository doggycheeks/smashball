// PickleGame: port of src/lobby.js - private online lobbies for up to 4 (v2.2) and the ranked 2v2 queue's lobby
// (v2.8). Seats 0 and 2 = team A (near), 1 and 3 = team B; empty seats are CPUs. The transport is the match server's
// /lobby star (server/relay.py): the host's messages reach every guest, a guest's reach the host as "<id>|<json>".
// The Unreal side owns the socket: it feeds every received text to recv() and sends out.send; the messages are the
// browser game's, so browser and Unreal players can share a lobby. Engine-free C++17.
//
// Not here (the caller's job): the socket itself (retries while a free server wakes up, code clash 4005 -> a new
// lobbyCode(), 4006 / 4002 messages: see lobbyOpen in lobby.js), the 1 s ping, the match (out.start -> startMatch with
// those looks / names / controllers; out.net -> the online protocol, netproto.h), timers (autoOpen: autoStart(true)
// after LOBBY_AUTO_WAIT s).
#pragma once
#include <functional>
#include <optional>
#include <string>
#include <vector>
#include "pickle/game/json.h"

namespace pickle {

extern const std::string CODE_ABC;   // net.js: no O/0 or I/1 mix-ups
std::string lobbyCode(const std::function<double()>& random);   // 5 characters
std::string lobbyCpuName(int seat);
Json lookOf(const Json& src);        // the LOOK_DEF fields of src (what travels in a lobby)
constexpr double LOBBY_AUTO_WAIT = 15;

// This player as the lobby sees them: profName(), rankedStrength(S.prof), rankedStrength(rkObj('2v2')), lookOf(S),
// tourUid() (or null), GAME_VERSION.
struct LobbyMe { std::string name; double elo = 500, elo2 = 500; Json look; Json uid; std::string version; };
LobbyMe lobbyMe(Json& S, const std::string& name, const Json& uid, const std::string& version);

// startMatch(mode, {cfg, kind, ballColor, lobby:{looks, pnames, ctrl, myIdx, elos}})
struct LobbyStart { std::string mode; Json cfg, looks, pnames, ctrl; Json myIdx; Json elos; bool ranked = false; Json ballColor; Json hum; };
struct LobbyOut {
  std::vector<Json> send;                 // messages for the socket (JSON text = send[i].dump())
  std::optional<std::string> fail;        // lobbyFail(msg): the lobby closed (failWasMatch: quit the match too; failWasTour: back to the tournament)
  bool failWasMatch = false, failWasTour = false;
  std::optional<LobbyStart> start;
  std::vector<Json> net;                  // match traffic for the online protocol (netOnMsg), host: with _from / _idx
  bool backToRoom = false, tourCheck = false;
  int leftSeat = -1; std::string leftName;   // in a match: that seat's player left -> Sim.ctrl[seat] = 'ai' + "<name> LEFT"
};

struct LobbyView {   // renderLobby: the lobby screen
  std::string code, status, rankedNote, teamA, teamB, guestInfo;   // (teamA / teamB / rankedNote: the browser's HTML)
  bool hostControls = false, guestInfoShown = false, copyShown = false, startDisabled = false;
};

struct Lobby {
  bool on = false, host = false; std::string code; std::optional<int> myId;
  int seats[4] = {-1, -1, -1, -1};
  Json people = Json::object();           // id -> {uid, name, elo, elo2, look[, host]} (integer keys ascending, like a JS object)
  std::string format = "doubles", diff = "medium", map = "random", bestOf = "1";
  bool inMatch = false, ranked = false; std::string status;
  std::optional<int> autoN;               // the ranked 2v2 queue's lobby ({n}: players expected)
  Json tour;                              // a tournament match: {r, m, code, a, b, seatsUid, expect} (tour.js sets these four)
  Json cpuNames, weatherPick; std::optional<int> target;
  bool multi = false; Json idxOfId = Json::object(), ratings;   // Net.multi (set while the match runs)

  void open(const std::string& code, bool host, const Json& S);   // lobbyOpen's state (the caller opens the socket)
  void leave();                                                    // lobbyLeave (the caller closes the socket)
  LobbyOut recv(std::string data, const LobbyMe& me, Json& S, const std::function<double()>& random);   // lobbyRecv
  LobbyOut seat(int id, const Json& seat, Json& S, const std::function<double()>& random);           // lobbySeat (the host's own click: id 0)
  LobbyOut set(const std::string& what, const std::string& v, Json& S);   // the host's pickers: format / diff / map / bestOf / ranked ('on' | 'off')
  LobbyOut start(Json& S, const std::function<double()>& random);         // lobbyStart (host)
  LobbyOut backToRoom();                                          // lobbyBackToRoom
  LobbyOut autoOpen(const std::string& code, bool host, int n, const Json& S);
  LobbyOut autoStart(bool timeout, Json& S, const std::function<double()>& random);
  Json broadcastMsg();                    // lobbyBroadcast (host; also moves singles players out of seats 2 / 3)
  std::vector<int> seatsUsed() const;
  bool allPlayers() const;
  LobbyView view(const Json& S) const;

 private:
  Json& person(int id);
  const Json& personC(int id) const;
  void setPerson(int id, Json p);
  void fail(LobbyOut& o, const std::string& msg);
  void server(const Json& m, const LobbyMe& me, Json& S, const std::function<double()>& random, LobbyOut& o);
  void hello(int id, const Json& m, const LobbyMe& me, Json& S, const std::function<double()>& random, LobbyOut& o);
  void autoCheck(Json& S, const std::function<double()>& random, LobbyOut& o);
  void startTo(Json& S, const std::function<double()>& random, LobbyOut& o);
  void startGuest(const Json& m, LobbyOut& o);
  void broadcast(LobbyOut& o) { if (host) o.send.push_back(broadcastMsg()); }
};

}  // namespace pickle
