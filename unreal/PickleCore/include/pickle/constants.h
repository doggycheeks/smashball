// PickleCore: port of src/core/constants.js (court, ball, timing, athletes, dives, signatures, AI levels).
// Keep the numbers in step with the JavaScript file: the browser game is the reference.
#pragma once
#include <algorithm>
#include <array>
#include <deque>
#include <string>
#include "pickle/random.h"

namespace pickle {

// Regulation court: 20 ft x 44 ft to the OUTSIDE edges of the lines. Mutable: Mini Pickleball scales the court.
inline double HW = 3.048, HL = 6.706, KITCHEN = 2.134, NET_POST_X = 3.353;
constexpr double LINE_W = 0.0508;
struct CourtReg { double HW, HL, KITCHEN, NET_POST_X; };
constexpr CourtReg COURT_REG{3.048, 6.706, 2.134, 3.353};
inline double COURT_S = 1;
inline void setCourtScale(double s) {
  COURT_S = s ? s : 1; HW = COURT_REG.HW * COURT_S; HL = COURT_REG.HL * COURT_S;
  KITCHEN = COURT_REG.KITCHEN * COURT_S; NET_POST_X = COURT_REG.NET_POST_X * COURT_S;
}
constexpr double POST_R = 0.04, NET_H_CENTER = 0.864, NET_H_POST = 0.914, FOOT_R = 0.12;

// Ball (drawn and simulated ~30% larger than regulation so it reads on screen)
constexpr double BALL_R = 0.048, GRAV = 9.81, AIR_K = 0.026, MAGNUS_K = 0.0012, SPIN_DECAY = 0.35;
constexpr double BOUNCE_E = 0.64, BOUNCE_MU = 0.45, ROLL_DECEL = 0.9, CONTACT_R = 0.012;

// Fixed timestep: 120 Hz ticks, 4 ball substeps each (480 Hz collision checks)
constexpr int TICK_HZ = 120, SUBSTEPS = 4;
constexpr double TICK = 1.0 / TICK_HZ, SUB_DT = TICK / SUBSTEPS;

// Athletes (one body style since v2.15: 'realistic')
inline double BODY_S = 0.92, BODY_W = 0.92;
inline double OVERHEAD_Y = 1.7 * 0.92, MAX_Y = 2.4 * 0.92, COMFY_Y = 1.5 * 0.92;
inline double PADDLE_SCALE = 1.25;
constexpr double P_SPEED = 4.0, P_ACCEL = 20;
inline double REACH = 1.1 * 0.92;
inline void setBodyStyle() {
  BODY_S = 0.92; BODY_W = 0.92; REACH = 1.1 * BODY_W; OVERHEAD_Y = 1.7 * 0.92; MAX_Y = 2.4 * 0.92; COMFY_Y = 1.5 * 0.92;
  PADDLE_SCALE = 1.25;
}
constexpr double READY_Y = 0.64;

struct DiveTuning { double tc, reach, speed, ramp, minGain, maxY, power, scatter, down, up; };
constexpr DiveTuning DIVE{0.3, 1.3, 5, 0.1, 0.15, 1.25, 0.6, 1.35, 0.3, 0.65};

enum class Sig { None, Super, Freeze, Feather, Thunder, Moon, Banana };
constexpr double SIG_FREEZE_T = 1.0;
struct SigGain { double perfect, good, hit, point; };
constexpr SigGain SIG_GAIN{0.06, 0.03, 0.05, 0.10};
constexpr double HIT_GRACE = 0.05, BALL_HIT_CD = 0.15;

// AI levels: Rookie / Amateur / Pro / Legend = easy / medium / hard / legend (see constants.js for each field's meaning)
struct DiffLevel {
  const char* id;
  double iq, spread, speed, react, timing, miss, scatter, power, judge, dink, netRush, attack, curve, lunge;
  std::array<int, 2> battle;
  double battlePerfect, battleWide, dive, sigGain, sigUse, mishit, mistime, superMiss;
};
constexpr std::array<DiffLevel, 4> DIFFS{{
  {"easy",   0.15, 1.3,  2.75, 0.32, 0.050, 0.06,  1.25, 0.70, 0.9,  0.25, 0.35, 0.15, 0.04, 1.12, {2, 3},  0.3,  0.1,  0.35, 0.4,  0.25, 0.45, 0.28, 0.65},
  {"medium", 0.45, 1.85, 4.0,  0.23, 0.026, 0.012, 0.85, 0.85, 0.35, 0.45, 0.75, 0.45, 0.10, 1.3,  {4, 5},  0.45, 0.25, 0.65, 0.6,  0.45, 0.32, 0.2,  0.7},
  {"hard",   0.75, 2.35, 4.6,  0.17, 0.013, 0.004, 0.55, 1.0,  0.08, 0.6,  1.0,  0.75, 0.16, 1.4,  {6, 8},  0.6,  0.3,  0.9,  0.7,  0.65, 0.22, 0.16, 0.66},
  {"legend", 0.92, 2.55, 4.9,  0.13, 0.008, 0.002, 0.42, 1.0,  0.05, 0.65, 1.0,  0.85, 0.2,  1.45, {8, 10}, 0.7,  0.35, 0.95, 0.75, 0.85, 0.15, 0.13, 0.56},
}};
// AI levels made at run time (PickleGame: Survival's rounds past Legend, 'surv<N>', like modes.js adding DIFF entries).
// Empty unless something registers one, so the four levels above behave exactly as before.
inline std::deque<DiffLevel>& extraDiffs() { static std::deque<DiffLevel> d; return d; }
inline std::deque<std::string>& extraDiffIds() { static std::deque<std::string> d; return d; }   // (stable storage for the ids)
inline const DiffLevel& diffById(const std::string& id) {
  for (const auto& d : DIFFS) if (id == d.id) return d;
  for (const auto& d : extraDiffs()) if (id == d.id) return d;
  return DIFFS[1];
}

inline double clamp(double v, double a, double b) { return std::max(a, std::min(b, v)); }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline double smooth01(double t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
inline double rand(double a, double b) { return a + random01() * (b - a); }
inline double gauss() { double a = random01(), b = random01(), c = random01(); return (a + b + c - 1.5) * 1.4142; }  // ~N(0,1), bounded

// Net top sags from 36 in at the posts to 34 in at the centre (parabola).
inline double netTopAt(double x) {
  double u = std::min(1.0, std::abs(x) / NET_POST_X);
  return NET_H_CENTER + (NET_H_POST - NET_H_CENTER) * u * u;
}

}  // namespace pickle
