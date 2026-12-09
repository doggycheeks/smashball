// The game's sound logic (src/audio.js): which sound each game event plays, how loud, at what pitch, where, on which
// bus; footsteps and sneaker squeaks from the players' motion; the music / ambience choice and the bus volumes.
// Playing them (decoding, 3D panning round the camera, looping) is the engine's job: functions here return cues.
#pragma once
#include <functional>
#include <string>
#include <vector>
#include "pickle/sim.h"
#include "pickle/game/json.h"

namespace pickle {

// One sound to play. name = the exact file in assets/audio (a variant already picked). spatial: placed at pos in
// the world (never in local split screen, like sndPlay). bus 'sfx' | 'amb' | 'music'.
struct SoundCue { std::string name; double gain = 1, rate = 1; bool spatial = false; V3 pos{}; std::string bus = "sfx"; };

// sndPlay's pick: an exact sound name stays, a family name ('hit_med', 'step') gets one of its numbered variants
// (one random number). rnd = Math.random.
std::string soundVariant(const std::string& name, const std::function<double()>& rnd);

struct AudioCtx { std::string map = "stadium";   // MapFX.id || 'stadium'
                  std::string mode = "single";   // Game.mode
                  int localSide = 0; };          // Game.localSide
// audioOnEvent: e = a game event as the browser sees it (eventJson). Uses Sim.ball (a hit without a contact point)
// and Match.shots (how long the rally was).
std::vector<SoundCue> audioOnEvent(const Json& e, const AudioCtx& c, const std::function<double()>& rnd);

// audioFrame's footsteps: a footfall every ~0.8 m at a jog, a squeak on a hard stop (not on the beach).
// rigVisible[i] = player i's model is drawn. dt = the frame's real time.
struct Footsteps {
  struct Foot { double acc = 0, cd = 0; bool hasV = false; double vx = 0, vz = 0; } feet[4];
  std::vector<SoundCue> step(double dt, const std::vector<bool>& rigVisible, const AudioCtx& c, const std::function<double()>& rnd);
};

// musicWanted: S.musicTrack 'auto' | '1' | '2' -> music_main (menus) / music_drive (matches)
std::string musicWanted(const std::string& track, bool inGame);
// the per-map ambience loop (Wimbledon shares the stadium's)
std::string ambienceName(const std::string& mapId);
// audioVolumes: the bus gains from Settings (S.volMaster / volSfx / volAmb / volMusic)
struct BusGains { double master, sfx, amb, music; };
BusGains busGains(const Json& S, bool inGame);

}  // namespace pickle
