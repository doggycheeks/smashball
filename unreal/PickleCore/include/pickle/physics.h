// PickleCore: port of src/core/physics.js. Semi-implicit Euler at SUB_DT (480 Hz); gravity, quadratic drag,
// Magnus lift; swept (continuous) collisions against the net, the court and the arena boxes.
#pragma once
#include <functional>
#include <optional>
#include <vector>
#include "pickle/constants.h"
#include "pickle/vec.h"

namespace pickle {

// v2.8 Super Strike: flies straight (gravity g1) until it crosses the net (z sign = s), then g2 drops it on its target.
struct Laser { double s = 1, g1 = 0, g2 = 0; };
struct Freeze { double at = 0, until = 0; };

struct Ball {
  V3 p{0, 1, 0}, v, w;
  bool rolling = false;
  double netCd = 0, hitCd = 0;
  bool active = true;
  std::optional<Laser> laser;
  std::optional<Freeze> freeze;   // set by the sim (Freeze signature); the physics skips a frozen ball
};
inline Ball makeBall() { return Ball{}; }

enum class EvType { Bounce, Net, Tape, Wall };
struct BallEvent { EvType type; double f = 0, x = 0, y = 0, z = 0, impact = 0; };

struct Weather { double wx = 0, wz = 0, wet = 0; };
inline Weather WEATHER;
constexpr double WEATHER_READ = 0.5;
inline void setWeather(double wx, double wz, double wet) { WEATHER = {wx, wz, wet}; }

void integrateFlight(Ball& b, double h);
void integrateRolling(Ball& b, double h);
void bounceResponse(Ball& b, double impact);
void netSweep(Ball& b, const V3& p0, std::vector<BallEvent>& ev);

// Arena colliders (stands, walls, fences around the court), axis-aligned boxes from the map.
struct Box { V3 min, max; };
void setArenaColliders(const std::vector<Box>& boxes);
void arenaSweep(Ball& b, const V3& p0, double h, std::vector<BallEvent>& ev);

void ballSubstep(Ball& b, double h, std::vector<BallEvent>& ev);

struct PathPt { double t, x, y, z, vy = 0; int nb = 0; bool frozen = false; };
struct BouncePt { double t, x, z; };
struct NetHit { double t, x, y; };
struct Path { std::vector<PathPt> pts; std::vector<BouncePt> bounces; std::optional<NetHit> net; };
// How long a ball still hangs frozen from now (the sim sets this; 0 = never frozen).
inline std::function<double(const Ball&)> freezeHoldFor;
Path predictPath(const Ball& b0, double maxT, double h = 1.0 / 240, int maxBounces = 2);

struct Shot { V3 v, w; double tLand = 0, netClear = 0, err = 0; };
Shot solveShot(const V3& from, double tgtX, double tgtZ, double T, const V3& spin, double margin);

}  // namespace pickle
