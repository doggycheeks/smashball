// PickleGame: setting a match up (src/main.js startMatch's decisions, src/render/weather.js weatherPick): who plays
// (names, looks, who controls whom), the cfg PickleCore's simInit gets, the venue and the weather roll.
// Loading the court, building the players and the intro are the Unreal side's job; it calls this first.
#pragma once
#include <functional>
#include <string>
#include <vector>

#include "pickle/game/json.h"
#include "pickle/game/matchflow.h"

namespace pickle {

inline const std::vector<std::string> MAP_IDS = {"stadium", "rooftop", "park", "beach", "gym", "wimbledon"};   // MAPS, in order
inline const std::vector<std::string> AI_NAMES = {"Alex", "Sam", "Jordan", "Riley", "Casey", "Morgan", "Taylor", "Jamie", "Quinn", "Avery", "Rowan", "Skyler"};
// the computer names in a random order (the browser sorts with a random comparator, whose result depends on the
// browser; this is a proper shuffle)
std::vector<std::string> shuffledAiNames(const std::function<double()>& random);

// weather: id clear | dusk | night | fog | rain | wind, wind (m/s) wx / wz, wet 0 / 1. Indoors (gym) is always clear.
struct WeatherKind { const char* id; const char* name; const char* icon; double wind0, wind1; int wet; };
extern const std::vector<WeatherKind> WEATHERS;
Json weatherPick(const std::string& mapId, const std::function<double()>& random);

struct MatchSetup {
  FlowGame game;                    // mode, kind, names, pnames, local, localSide, looks, ctrl, lobby, career (for MatchFlow)
  Json cfg;                         // simInit's cfg (diff, target, bestOf, format, practice, court, map, tutorial, + mode cfg, weather)
  std::string mapId;                // the venue (also Game.lastMap: a random venue never repeats the last one)
  Json lastOpts;                    // the options (Rematch replays them)
};
// mode: single | local | host | guest | tutorial | watch. opts: the browser game's startMatch options (format, diff,
// map, bestOf, kind, career, oppNames / oppLooks / partnerName / partnerLook / teamName, practice, weather, modeCfg,
// modeId, cfg (an online guest gets the host's), lobby {looks, pnames, myIdx, ctrl, elos}, watch {...}, hostLook).
// pool: shuffledAiNames(); peerName / peerLook / netRanked: an online opponent's name / look, a ranked online match.
MatchSetup matchSetup(std::string mode, const Json& opts, const Json& S, const std::string& lastMap, const std::vector<std::string>& pool,
                      const std::function<double()>& random, const std::string& peerName = "", const Json& peerLook = Json(), bool netRanked = false);

}  // namespace pickle
