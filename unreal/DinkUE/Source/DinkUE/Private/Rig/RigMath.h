// The small part of three.js the athlete rig needs (Vector3 / Quaternion / Matrix4 / slerpFlat), written to give the
// SAME numbers as three.js r18x: same formulas, same order of operations. Plain C++17 (no Unreal), y up, metres.
#pragma once
#include <algorithm>
#include <cmath>

namespace rig {

struct V {
  double x = 0, y = 0, z = 0;
  V() = default;
  V(double a, double b, double c) : x(a), y(b), z(c) {}
};
inline V operator+(const V& a, const V& b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline V operator-(const V& a, const V& b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline V operator-(const V& a) { return {-a.x, -a.y, -a.z}; }
inline V operator*(const V& a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline double dot(const V& a, const V& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V cross(const V& a, const V& b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double lenSq(const V& a) { return a.x * a.x + a.y * a.y + a.z * a.z; }
inline double len(const V& a) { return std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }
inline V divs(const V& a, double s) { return a * (1 / s); }                       // three divideScalar
inline V norm(const V& a) { double l = len(a); return divs(a, l != 0 ? l : 1); }   // three normalize
inline V mad(const V& a, const V& b, double s) { return {a.x + b.x * s, a.y + b.y * s, a.z + b.z * s}; }   // addScaledVector
inline V lerpV(const V& a, const V& b, double t) { return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t}; }
inline double dist(const V& a, const V& b) { double dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return std::sqrt(dx * dx + dy * dy + dz * dz); }
inline V setLen(const V& a, double l) { return norm(a) * l; }
inline double clampd(double v, double a, double b) { return std::max(a, std::min(b, v)); }
inline double angleV(const V& a, const V& b) {   // three Vector3.angleTo
  double d = std::sqrt(lenSq(a) * lenSq(b));
  if (d == 0) return 1.5707963267948966;
  return std::acos(clampd(dot(a, b) / d, -1, 1));
}

struct Q {
  double x = 0, y = 0, z = 0, w = 1;
  Q() = default;
  Q(double a, double b, double c, double d) : x(a), y(b), z(c), w(d) {}
};
inline Q mul(const Q& a, const Q& b) {   // three multiplyQuaternions(a, b)
  return {a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y, a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z,
          a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z};
}
inline Q conj(const Q& q) { return {-q.x, -q.y, -q.z, q.w}; }   // three invert()
inline double qdot(const Q& a, const Q& b) { return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w; }
inline Q qnorm(const Q& q) {
  double l = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (l == 0) return {0, 0, 0, 1};
  l = 1 / l; return {q.x * l, q.y * l, q.z * l, q.w * l};
}
inline Q axisAngle(const V& a, double ang) { double h = ang / 2, s = std::sin(h); return {a.x * s, a.y * s, a.z * s, std::cos(h)}; }
inline Q fromUnit(const V& e, const V& t) {   // three setFromUnitVectors
  double n = dot(e, t) + 1; Q q;
  if (n < 1e-8) { n = 0; if (std::abs(e.x) > std::abs(e.z)) q = {-e.y, e.x, 0, n}; else q = {0, -e.z, e.y, n}; }
  else q = {e.y * t.z - e.z * t.y, e.z * t.x - e.x * t.z, e.x * t.y - e.y * t.x, n};
  return qnorm(q);
}
// three setFromRotationMatrix on a rotation matrix given by rows (m11 m12 m13 / m21 ... / m31 ...)
inline Q fromRows(double n, double i, double s, double a, double o, double l, double c, double h, double u) {
  double d = n + o + u; Q q;
  if (d > 0) { double f = .5 / std::sqrt(d + 1); q.w = .25 / f; q.x = (h - l) * f; q.y = (s - c) * f; q.z = (a - i) * f; }
  else if (n > o && n > u) { double f = 2 * std::sqrt(1 + n - o - u); q.w = (h - l) / f; q.x = .25 * f; q.y = (i + a) / f; q.z = (s + c) / f; }
  else if (o > u) { double f = 2 * std::sqrt(1 + o - n - u); q.w = (s - c) / f; q.x = (i + a) / f; q.y = .25 * f; q.z = (l + h) / f; }
  else { double f = 2 * std::sqrt(1 + u - n - o); q.w = (a - i) / f; q.x = (s + c) / f; q.y = (l + h) / f; q.z = .25 * f; }
  return q;
}
// setFromRotationMatrix(makeBasis(x, y, z)): the columns are the frame's axes
inline Q fromBasis(const V& x, const V& y, const V& z) { return fromRows(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z); }
inline Q basisQ(const V& x, const V& y) { return fromBasis(x, y, cross(x, y)); }
inline Q slerp(const Q& a, const Q& bq, double t) {   // three a.slerp(b, t)
  double n = bq.x, i = bq.y, s = bq.z, w = bq.w, o = qdot(a, bq);
  if (o < 0) { n = -n; i = -i; s = -s; w = -w; o = -o; }
  double l = 1 - t;
  if (o < .9995) {
    double c = std::acos(o), h = std::sin(c);
    l = std::sin(l * c) / h; t = std::sin(t * c) / h;
    return {a.x * l + n * t, a.y * l + i * t, a.z * l + s * t, a.w * l + w * t};
  }
  return qnorm(Q{a.x * l + n * t, a.y * l + i * t, a.z * l + s * t, a.w * l + w * t});
}
inline Q slerpFlat(const Q& a, const Q& b, double t) {   // Quaternion.slerpFlat (AnimationMixer / interpolants)
  if (a.w != b.w || a.x != b.x || a.y != b.y || a.z != b.z) return slerp(a, b, t);
  return a;
}
inline double angleQ(const Q& a, const Q& b) { return 2 * std::acos(std::abs(clampd(qdot(a, b), -1, 1))); }
inline Q rotateTowards(const Q& a, const Q& b, double step) {
  double n = angleQ(a, b); if (n == 0) return a;
  return slerp(a, b, std::min(1.0, step / n));
}
inline V applyQ(const V& v, const Q& q) {   // three applyQuaternion
  double t = v.x, n = v.y, i = v.z, s = q.x, a = q.y, o = q.z, l = q.w;
  double c = 2 * (a * i - o * n), h = 2 * (o * t - s * i), u = 2 * (s * n - a * t);
  return {t + l * c + a * u - o * h, n + l * h + o * c - s * u, i + l * u + s * h - a * c};
}
inline V applyAxisAngle(const V& v, const V& axis, double ang) { return applyQ(v, axisAngle(axis, ang)); }

struct M4 {
  double e[16] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};   // column-major like three
};
inline M4 compose(const V& p, const Q& q, const V& sc) {
  M4 m; double* te = m.e;
  double x = q.x, y = q.y, z = q.z, w = q.w, x2 = x + x, y2 = y + y, z2 = z + z;
  double xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  te[0] = (1 - (yy + zz)) * sc.x; te[1] = (xy + wz) * sc.x; te[2] = (xz - wy) * sc.x; te[3] = 0;
  te[4] = (xy - wz) * sc.y; te[5] = (1 - (xx + zz)) * sc.y; te[6] = (yz + wx) * sc.y; te[7] = 0;
  te[8] = (xz + wy) * sc.z; te[9] = (yz - wx) * sc.z; te[10] = (1 - (xx + yy)) * sc.z; te[11] = 0;
  te[12] = p.x; te[13] = p.y; te[14] = p.z; te[15] = 1;
  return m;
}
inline M4 mulM(const M4& A, const M4& B) {   // three multiplyMatrices(A, B)
  M4 r; const double* a = A.e; const double* b = B.e; double* t = r.e;
  double a11 = a[0], a12 = a[4], a13 = a[8], a14 = a[12], a21 = a[1], a22 = a[5], a23 = a[9], a24 = a[13];
  double a31 = a[2], a32 = a[6], a33 = a[10], a34 = a[14], a41 = a[3], a42 = a[7], a43 = a[11], a44 = a[15];
  double b11 = b[0], b12 = b[4], b13 = b[8], b14 = b[12], b21 = b[1], b22 = b[5], b23 = b[9], b24 = b[13];
  double b31 = b[2], b32 = b[6], b33 = b[10], b34 = b[14], b41 = b[3], b42 = b[7], b43 = b[11], b44 = b[15];
  t[0] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41; t[4] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
  t[8] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43; t[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;
  t[1] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41; t[5] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
  t[9] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43; t[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;
  t[2] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41; t[6] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
  t[10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43; t[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;
  t[3] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41; t[7] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
  t[11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43; t[15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
  return r;
}
inline V mpos(const M4& m) { return {m.e[12], m.e[13], m.e[14]}; }
inline double det3(const M4& m) {
  const double* e = m.e;
  return e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2]);
}
inline void decompose(const M4& m, V* p, Q* q, V* s) {   // three Matrix4.decompose
  const double* te = m.e;
  double sx = len(V(te[0], te[1], te[2])), sy = len(V(te[4], te[5], te[6])), sz = len(V(te[8], te[9], te[10]));
  if (det3(m) < 0) sx = -sx;
  if (p) *p = mpos(m);
  if (q) {
    double ix = 1 / sx, iy = 1 / sy, iz = 1 / sz;
    *q = fromRows(te[0] * ix, te[4] * iy, te[8] * iz, te[1] * ix, te[5] * iy, te[9] * iz, te[2] * ix, te[6] * iy, te[10] * iz);
  }
  if (s) *s = {sx, sy, sz};
}
inline V applyM(const M4& m, const V& v) {   // affine
  const double* e = m.e;
  return {e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12], e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13], e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14]};
}
inline V worldToLocal(const M4& m, const V& v) {   // apply the inverse of an affine matrix
  const double* e = m.e; V d = v - mpos(m);
  double a = e[0], b = e[4], c = e[8], dd = e[1], ee = e[5], f = e[9], g = e[2], h = e[6], i = e[10];
  double A = ee * i - f * h, B = -(dd * i - f * g), C = dd * h - ee * g, D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
  double G = b * f - c * ee, H = -(a * f - c * dd), I = a * ee - b * dd, det = a * A + b * B + c * C;
  double k = 1 / det;
  return {(A * d.x + D * d.y + G * d.z) * k, (B * d.x + E * d.y + H * d.z) * k, (C * d.x + F * d.y + I * d.z) * k};
}

}  // namespace rig
