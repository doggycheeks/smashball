// PickleCore: port of src/core/swing.js - athletes, paddles, swings. The paddle face is the hitbox; each swing is an
// analytic path (position + face orientation as a function of time), so the paddle pose is exact at any instant.
#pragma once
#include <array>
#include <functional>
#include <optional>
#include <string>
#include "pickle/physics.h"

namespace pickle {

struct PaddleShape { double w, h, handle, n; };
PaddleShape paddleShapeById(const std::string& id);   // round (default) / elongated / wide
struct PaddleDims { double a, b, handle, n, ht; };
PaddleDims paddleDims(const std::string& shape, double k);
double superR(double x, double y, double a, double b, double n);
constexpr double SWEET_Y = 0.12;

enum class Stroke { Ground, Volley, Dink, Overhead, Serve };
const char* strokeName(Stroke s);
struct StrokeDef { double wind, tc, end, V, W, lift, k; std::array<double, 2> T, spin; double margin; };
const StrokeDef& strokeDef(Stroke s);
struct PowerDef { std::array<double, 2> T, spin; double margin; };
const PowerDef& powerDef(Stroke s);
double speedCap(bool power, Stroke s);
constexpr double SERVE_ZONE[2] = {0.55, 0.7};
constexpr double HUMAN_FREE = 0.1, AIM_MARGIN = 0, CURVE_SPIN = 165, CURVE_KICK = 34, RECOVER = 0.2;
constexpr double AI_FREE = 0.02, AI_TIME_YAW = 0.08;

struct XZ { double x = 0, z = 0; };
struct Mods { bool power = false; double curve = 0; std::optional<double> charge; };   // charge: a player's hold (0..1)
inline const Mods NO_MODS{};

// Shared clock so poses can be evaluated at any time inside the current tick (span 0 = one sim tick).
struct ClockState { double tickStart = 0, span = 0; };
inline ClockState Clock;

struct Look { std::string paddleShape = "round"; double height = 1; std::string sig = "super"; };

struct Dive { double ts, tB, tl, tu, tDone, x0, z0, x1, z1, x2, z2, ux, uz; int side; };
struct Frame { V3 P, n, tip, xa, vel; };

struct Swing {
  Stroke type = Stroke::Ground; int side = 1; V3 C, body0, aimH, right; bool volley = false;
  double t0 = 0, liftK = 1, pressErr = 0; Mods mods;
  double tw = 0, tc = 0, tEnd = 0; bool hitDone = false;
  std::optional<Dive> dive;
  std::optional<XZ> aimTarget, aiTarget;   // a serve's aim / the AI's chosen target (sim.js applyHit)
  std::string battleGrade;                 // '' | perfect | good | bad (kitchen battles, off since v2.4.1)
  struct Contact { double t; V3 p; double lx, ly; };
  std::optional<Contact> contact;
};

struct Athlete {
  int side = 0, idx = 0; double facing = -1;
  V3 pos, prev, vel;   // y of pos / vel unused; prev.y = the flying height (v2.17 hack)
  std::optional<Swing> swing;
  double swingCd = 0, volleyT = 0; bool frozen = false;
  Look look; PaddleDims dims{};
  double sig = 0; bool sigArmed = false; double alt = 0;
  std::optional<Dive> dive;   // the body is following a dive (sim.js diveStep)
};
Athlete makeAthlete(int side, const Look& look, int idx = -1);
void setAthleteLook(Athlete& a, const Look& look);
inline V3 fwdOf(const Athlete& a) { return {0, 0, a.facing}; }
inline V3 rightOf(const Athlete& a) { return {-a.facing, 0, 0}; }
V3 bodyAt(const Athlete& a, double t);
V3 shoulderOf(const Athlete& a, const V3& body);
V3 handHoldPos(const Athlete& a, const V3& body);

XZ clampAim(const Athlete& a, std::optional<XZ> aim, bool serving, double serverX);   // serverX = Match.serverX

Frame makeFrame(const V3& P, V3 n, const V3& tipWish);
Frame readyPose(const Athlete& a, double t);
Frame pathPose(const Athlete& a, const Swing& sw, double t);
using Quat = std::array<double, 4>;   // x, y, z, w
Quat frameQuat(const Frame& F);
V3 qRot(const Quat& q, const V3& v);
Quat qSlerp(const Quat& a, Quat b, double k);
Frame blendPose(const Frame& A, const Frame& B, double k, const V3* body, const V3& f, const V3& r);
Frame paddlePose(const Athlete& a, double t);
inline bool swingActive(const std::optional<Swing>& sw, double t) { return sw && !sw->hitDone && t >= sw->tw && t <= sw->tEnd + HIT_GRACE; }
inline bool swingOver(const std::optional<Swing>& sw, double t) { return !sw || t > sw->tEnd + HIT_GRACE + RECOVER; }

double diveReach();
bool canDiveTo(const Athlete& a, const V3& body, const PathPt& pt, double hd, bool volley);
bool diveClear(const Athlete& a, const V3& body, const PathPt& pt, bool volley, const Path& pred);
struct ContactRules { bool mustBounce = false; };
struct ContactOpts { bool dive = false; std::function<V3(double)> proj; std::optional<ContactRules> rules; };
struct ContactChoice { V3 C; int nb = 0; int side = 1; V3 body; std::optional<double> tHit; bool dive = false; };
ContactChoice chooseContact(const Athlete& a, double t0, const Ball& ball, int bouncesSoFar, const ContactOpts* opts);
Dive makeDive(const Athlete& a, double ts, const V3& body, const V3& C, double tc, bool volley);
XZ diveAt(const Dive& dv, double t);

Swing planSwing(const Athlete& a, double t0, const Ball& ball, XZ aim, int bouncesSoFar, const Mods* mods, const ContactOpts* opts);
Swing planServe(const Athlete& a, double t0, XZ aim, const Mods* mods);
Swing makeSwing(const Athlete& a, double t0, Stroke type, int side, const V3& C, const V3& body0, XZ aim, bool volley,
                std::optional<double> tcRel = std::nullopt, double pressErr = 0);

struct PaddleHit { double t, f, lx, ly; int faceSide; double rim; bool edge; };
std::optional<PaddleHit> sweepPaddle(const Athlete& a, const Swing& sw, double ta, double tb, const V3& b0, const V3& b1);

struct Skill { double scatter = 1, power = 1; bool human = false; };
struct ShotResult {
  Stroke type; double dtc, qT, sweet; bool edge; double lx, ly; bool drive; double curve;
  std::string serveZone; std::optional<double> charge; bool dive = false; std::optional<V3> curveDir;
  V3 v, w; double power; std::optional<XZ> target;
  std::optional<Laser> laser; std::string sig;   // a signature move's shot (sim.js sigShot)
};
ShotResult contactShot(const Athlete& a, const Swing& sw, const PaddleHit& hit, const V3& from, XZ target, const Skill& skill);

}  // namespace pickle
