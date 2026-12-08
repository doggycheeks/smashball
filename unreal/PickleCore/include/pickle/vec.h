// PickleCore: port of src/core/vec.js. Plain C++17, no Unreal dependency.
// Units and axes match the browser game: metres, y up, net plane at z = 0.
#pragma once
#include <cmath>

namespace pickle {

struct V3 {
  double x = 0, y = 0, z = 0;
  V3() = default;
  V3(double x_, double y_, double z_) : x(x_), y(y_), z(z_) {}
  double& operator[](int a) { return a == 0 ? x : a == 1 ? y : z; }
  double operator[](int a) const { return a == 0 ? x : a == 1 ? y : z; }
};

inline V3 vadd(const V3& a, const V3& b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline V3 vsub(const V3& a, const V3& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline V3 vscale(const V3& a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline V3 vmad(const V3& a, const V3& b, double s) { return {a.x + b.x * s, a.y + b.y * s, a.z + b.z * s}; }  // a + b*s
inline double vdot(const V3& a, const V3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V3 vcross(const V3& a, const V3& b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double vlen(const V3& a) { return std::hypot(a.x, a.y, a.z); }
inline V3 vnorm(const V3& a) { double l = vlen(a); if (l == 0) l = 1; return {a.x / l, a.y / l, a.z / l}; }
inline V3 vlerp(const V3& a, const V3& b, double t) { return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t}; }
inline const V3 UP{0, 1, 0};
// Rotate a horizontal vector around +y by ang (radians, counter-clockwise seen from above).
inline V3 vrotY(const V3& a, double ang) { double c = std::cos(ang), s = std::sin(ang); return {a.x * c + a.z * s, a.y, -a.x * s + a.z * c}; }

// JavaScript's Math.sign for finite numbers (0 stays 0).
inline double jsSign(double v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

}  // namespace pickle
