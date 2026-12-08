// PickleGame: the match camera director (src/render/fx.js directCamera + src/render/replay.js rallyCamera /
// replayCamera): the follow camera behind your side, the walkout intro swing, the match winner's slow orbit,
// the broadcast replay camera, the livelier angle in long rallies, and the screen shake.
//
// Engine-free: each frame it returns where the camera is, the point it looks at and its field of view (degrees,
// vertical, like three.js). In Unreal: set the camera actor's location (game x, y, z -> UE units / axes, see the
// ROADMAP) and look-at rotation from these, and convert the vertical fov to UE's horizontal one.
#pragma once
#include <functional>
#include <vector>

#include "pickle/vec.h"

namespace pickle {

struct CamPlayer { double x = 0, z = 0, alt = 0; int side = 0; double facing = 1; };   // a.pos.x / z, a.alt (DEV fly), a.side, a.facing
struct CamInput {
  std::vector<CamPlayer> players;   // every player, by index (Sim.players)
  int side = 0;                     // the view's side
  std::vector<int> idxs;            // the view's players (empty = [side])
  std::vector<int> localIdxs;       // localSides(): this machine's players (the finale orbits one of them if it won)
  double camDist = 1;               // S.camDist (Settings -> Camera distance; 0 / missing = 1)
  bool splitScreen = false;
  bool intro = false; int introIdx = 0; double introT = 0;    // walkout intro: who, seconds since it started
  bool finale = false; int finaleWinner = 0; bool cine = true; // match won: the winning side; S.cine != 'off'
  bool replay = false; double replayT = 0; V3 ball;             // replay running: its time, the ball
  bool rallyCam = true; bool rally = false; int shots = 0;      // S.rallyCam != 'off', Match.state === 'rally', Match.shots
  double shake = 0;                                             // FX.shake
};
struct CamState {
  bool hasBase = false; V3 base;    // the smoothed follow position (cam.userData.base; reset = a cut)
  double fov = 50;
  double rallyK = 0, rallyT = 0;    // long-rally camera blend + its sway clock (FX.rallyK / rallyT)
  bool finaleOn = false; double finaleT = 0, finaleA0 = 0;   // the orbit's clock / start angle (FX.finale)
};
struct CamShot { V3 pos, look; double fov; };

CamShot directCamera(CamState& st, const CamInput& in, double dt, const std::function<double()>& random);

// Screen shake: a strong hit (power > 0.6) or an overhead kicks it (fxHit), it fades 0.15 per second (fxUpdate).
double shakeOnHit(double shake, double power, bool overhead);
inline double shakeDecay(double shake, double dt) { return shake - dt * 0.15 > 0 ? shake - dt * 0.15 : 0; }

}  // namespace pickle
