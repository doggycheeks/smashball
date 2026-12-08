// PickleCore: port of src/core/swing.js (see the header). Random numbers are drawn in the same order as the
// JavaScript (C++ doesn't fix the order of function arguments, so every draw is its own statement).
#include "pickle/swing.h"
#include <algorithm>
#include <cmath>

namespace pickle {

PaddleShape paddleShapeById(const std::string& id) {
  if (id == "elongated") return {0.172, 0.318, 0.140, 4.5};
  if (id == "wide") return {0.208, 0.256, 0.125, 3.6};
  return {0.190, 0.272, 0.135, 3.0};
}
PaddleDims paddleDims(const std::string& shape, double k) {
  PaddleShape s = paddleShapeById(shape); double m = PADDLE_SCALE * (k ? k : 1);
  return {s.w / 2 * m, s.h / 2 * m, s.handle * m, s.n, 0.008 * m};
}
double superR(double x, double y, double a, double b, double n) {
  return std::pow(std::pow(std::abs(x / a), n) + std::pow(std::abs(y / b), n), 1 / n);
}

namespace {
const StrokeDef STROKES[5] = {
  {0.08, 0.20, 0.40, 7.5, 2.2, 1.1, 2.6, {1.12, 0.80}, {45, 70}, 0.12},    // ground
  {0.05, 0.13, 0.28, 4.2, 0.8, 0.25, 3.4, {0.95, 0.66}, {-15, 0}, 0.09},   // volley
  {0.06, 0.18, 0.36, 2.8, 0.5, 0.9, 2.5, {0.98, 0.84}, {-25, 0}, 0.06},    // dink
  {0.09, 0.21, 0.40, 5.0, 0.6, -4.0, 2.6, {0.70, 0.42}, {30, 20}, 0.04},   // overhead
  {0.05, 0.24, 0.44, 4.5, 0.7, 2.3, 2.0, {1.30, 0.98}, {25, 15}, 0.25},    // serve
};
const PowerDef POWER_SHOTS[5] = {
  {{0.74, 0.46}, {60, 90}, 0.05}, {{0.64, 0.42}, {20, 40}, 0.04}, {{0.74, 0.50}, {40, 50}, 0.05},
  {{0.50, 0.32}, {40, 30}, 0.02}, {{0.98, 0.74}, {40, 30}, 0.12},
};
const double SPEED_CAP[2][5] = {{16.5, 13, 7.5, 20, 15.5}, {22, 16, 13, 23, 18}};
struct ReadyT { double fwd, side, turnIn, down, out, ahead; };
constexpr ReadyT READY{0.34, 0.40, 0.15, 0.85, 0.45, 0.6};
}  // namespace

const char* strokeName(Stroke s) {
  static const char* n[5] = {"ground", "volley", "dink", "overhead", "serve"};
  return n[int(s)];
}
const StrokeDef& strokeDef(Stroke s) { return STROKES[int(s)]; }
const PowerDef& powerDef(Stroke s) { return POWER_SHOTS[int(s)]; }
double speedCap(bool power, Stroke s) { return SPEED_CAP[power ? 1 : 0][int(s)]; }

XZ clampAim(const Athlete& a, std::optional<XZ> aim, bool serving, double serverX) {
  double s = a.side == 0 ? -1 : 1;
  XZ A = aim ? *aim : XZ{0, s * HL / 2};
  if (serving) {
    double h = -jsSign(serverX ? serverX : 1);
    return {h * clamp(A.x * h, 0, HW - AIM_MARGIN), s * clamp(A.z * s, KITCHEN + 0.03, HL - AIM_MARGIN)};
  }
  return {clamp(A.x, -HW + AIM_MARGIN, HW - AIM_MARGIN), s * clamp(A.z * s, 0.3, HL - AIM_MARGIN)};
}

Athlete makeAthlete(int side, const Look& look, int idx) {
  Athlete a; a.side = side; a.idx = idx < 0 ? side : idx; a.facing = side == 0 ? -1 : 1;
  setAthleteLook(a, look);
  return a;
}
void setAthleteLook(Athlete& a, const Look& look) { a.look = look; a.dims = paddleDims(look.paddleShape, look.height); }

V3 bodyAt(const Athlete& a, double t) {
  double k = clamp((t - Clock.tickStart) / (Clock.span ? Clock.span : TICK), 0, 1);
  return {lerp(a.prev.x, a.pos.x, k), lerp(a.prev.y, a.alt, k), lerp(a.prev.z, a.pos.z, k)};
}
V3 shoulderOf(const Athlete& a, const V3& body) { return vadd(body, vadd(vscale(rightOf(a), 0.22 * BODY_W), V3(0, 1.42 * BODY_S, 0))); }
V3 handHoldPos(const Athlete& a, const V3& body) {
  return vadd(body, vadd(vadd(vscale(fwdOf(a), 0.34 * BODY_W), vscale(rightOf(a), 0.08 * BODY_W)), V3(0, std::max(0.95 * BODY_S, 0.72), 0)));
}

Frame makeFrame(const V3& P, V3 n, const V3& tipWish) {
  n = vnorm(n);
  V3 tip = vsub(tipWish, vscale(n, vdot(tipWish, n)));
  if (vlen(tip) < 1e-4) tip = vsub(UP, vscale(n, vdot(UP, n)));
  tip = vnorm(tip);
  return {P, n, tip, vcross(tip, n), V3()};
}
Frame readyPose(const Athlete& a, double t) {
  V3 body = bodyAt(a, t), f = fwdOf(a), r = rightOf(a);
  V3 P = vadd(body, vadd(vadd(vscale(f, READY.fwd * BODY_W), vscale(r, READY.side * BODY_W)), V3(0, READY_Y * BODY_S, 0)));
  return makeFrame(P, vadd(f, vscale(r, -READY.turnIn)), vadd(vadd(V3(0, -READY.down, 0), vscale(r, READY.out)), vscale(f, READY.ahead)));
}
Frame pathPose(const Athlete& a, const Swing& sw, double t) {
  const StrokeDef& st = STROKES[int(sw.type)];
  double tau = t - sw.tc; V3 body = bodyAt(a, t);
  double kv = st.k * st.V;
  double fd = tau < 0 ? st.V * tau + kv * tau * tau : st.V * tau - kv * tau * tau;
  double fv = st.V - 2 * kv * std::abs(tau);
  double lat = -sw.side * st.W * tau;
  V3 P = sw.C;
  double liftK = sw.liftK ? sw.liftK : 1;
  double rise = st.lift * liftK * tau;
  if (tau < 0 && rise < 0) { double m = std::max(0.03, sw.C.y - 0.24); rise = -m * std::tanh(-rise / m); }
  P = vmad(P, sw.aimH, fd); P = vmad(P, sw.right, lat); P.y += rise;
  P.y = std::max(P.y, 0.06);
  V3 vel = vadd(vadd(vscale(sw.aimH, std::max(fv, 0.6)), vscale(sw.right, -sw.side * st.W)), V3(0, st.lift * liftK, 0));
  V3 tipWish = vsub(P, shoulderOf(a, body));
  V3 nFace = vel;
  if (tau < 0) {
    V3 v0 = vadd(vadd(vscale(sw.aimH, st.V), vscale(sw.right, -sw.side * st.W)), V3(0, st.lift * liftK, 0));
    nFace = vlerp(vnorm(vel), vnorm(v0), 0.65 * smooth01(-tau / 0.1));
  }
  Frame fr = makeFrame(P, nFace, tipWish);
  fr.vel = vel;
  return fr;
}

Quat frameQuat(const Frame& F) {
  double m00 = F.xa.x, m01 = F.tip.x, m02 = F.n.x, m10 = F.xa.y, m11 = F.tip.y, m12 = F.n.y, m20 = F.xa.z, m21 = F.tip.z, m22 = F.n.z;
  double tr = m00 + m11 + m22;
  if (tr > 0) { double s = 0.5 / std::sqrt(tr + 1); return {(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s}; }
  if (m00 > m11 && m00 > m22) { double s = 2 * std::sqrt(1 + m00 - m11 - m22); return {0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s}; }
  if (m11 > m22) { double s = 2 * std::sqrt(1 + m11 - m00 - m22); return {(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s}; }
  double s = 2 * std::sqrt(1 + m22 - m00 - m11); return {(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s};
}
V3 qRot(const Quat& q, const V3& v) {
  double x = q[0], y = q[1], z = q[2], w = q[3];
  double ix = w * v.x + y * v.z - z * v.y, iy = w * v.y + z * v.x - x * v.z, iz = w * v.z + x * v.y - y * v.x, iw = -x * v.x - y * v.y - z * v.z;
  return {ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x};
}
Quat qSlerp(const Quat& a, Quat b, double k) {
  double d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { for (auto& v : b) v = -v; d = -d; }
  double ka = 1 - k, kb = k;
  if (d < 0.9995) { double th = std::acos(d), s = std::sin(th); ka = std::sin((1 - k) * th) / s; kb = std::sin(k * th) / s; }
  Quat q; double l2 = 0;
  for (int i = 0; i < 4; i++) { q[i] = a[i] * ka + b[i] * kb; l2 += q[i] * q[i]; }
  double l = std::sqrt(l2);
  for (auto& v : q) v /= l;
  return q;
}
Frame blendPose(const Frame& A, const Frame& B, double k, const V3* body, const V3& f, const V3& r) {
  V3 P = vlerp(A.P, B.P, k);
  if (body) {
    V3 pa = vsub(A.P, *body), pb = vsub(B.P, *body);
    double ra = std::hypot(vdot(pa, f), vdot(pa, r)), rb = std::hypot(vdot(pb, f), vdot(pb, r));
    if (ra > 0.05 && rb > 0.05) {
      double aa = std::atan2(vdot(pa, r), vdot(pa, f)), ab = std::atan2(vdot(pb, r), vdot(pb, f));
      double ang = aa + (ab - aa) * k, rad = ra + (rb - ra) * k;
      P = vadd(*body, vadd(vadd(vscale(f, std::cos(ang) * rad), vscale(r, std::sin(ang) * rad)), V3(0, pa.y + (pb.y - pa.y) * k, 0)));
    }
  }
  Quat q = qSlerp(frameQuat(A), frameQuat(B), k);
  return makeFrame(P, qRot(q, V3(0, 0, 1)), qRot(q, V3(0, 1, 0)));
}
Frame paddlePose(const Athlete& a, double t) {
  if (!a.swing) return readyPose(a, t);
  const Swing& sw = *a.swing;
  V3 body = bodyAt(a, t), f = fwdOf(a), r = rightOf(a);
  if (t < sw.tw) return blendPose(readyPose(a, t), pathPose(a, sw, sw.tw), smooth01((t - sw.t0) / (sw.tw - sw.t0)), &body, f, r);
  double tOut = sw.tEnd + HIT_GRACE;
  if (t <= tOut) return pathPose(a, sw, t);
  return blendPose(pathPose(a, sw, tOut), readyPose(a, t), smooth01((t - tOut) / RECOVER), &body, f, r);
}

double diveReach() { return REACH + DIVE.reach * BODY_W; }
bool canDiveTo(const Athlete&, const V3& body, const PathPt& pt, double hd, bool volley) {
  double D = hd - REACH;
  if (hd > diveReach() || pt.y < 0.12 || pt.y > DIVE.maxY * BODY_S) return false;
  if (D > DIVE.speed * std::max(0.0, pt.t - 0.03 - DIVE.ramp / 2)) return false;
  if (volley) {
    double ez = body.z + (pt.z - body.z) / hd * D;
    if (std::abs(ez) - FOOT_R <= KITCHEN + 0.05) return false;
  }
  return true;
}
bool diveClear(const Athlete& a, const V3& body, const PathPt& pt, bool volley, const Path& pred) {
  Dive dv = makeDive(a, 0, body, V3(pt.x, pt.y, pt.z), pt.t, volley); double R = 0.17 + BALL_R + 0.06;
  for (const auto& q : pred.pts) {
    if (q.t >= pt.t - 0.04) break;
    if (q.t < 0.03 || q.y > 1.1) continue;
    XZ p = diveAt(dv, q.t);
    if (std::hypot(q.x - p.x, q.z - p.z) < R) return false;
  }
  return true;
}

ContactChoice chooseContact(const Athlete& a, double t0, const Ball& ball, int bouncesSoFar, const ContactOpts* opts) {
  V3 body = bodyAt(a, t0);
  V3 f = fwdOf(a), r = rightOf(a); bool canDive = opts && opts->dive; double STR = REACH + DIVE.minGain;
  Path pred = predictPath(ball, 0.8, 1.0 / 240, 3);
  const ContactRules* rules = opts && opts->rules ? &*opts->rules : nullptr;
  const PathPt* best = nullptr; double bc = 1e9; bool bestDive = false; V3 bestBody = body;
  for (size_t i = 0; i < pred.pts.size(); i += 2) {
    const PathPt& pt = pred.pts[i];
    if (pt.t < 0.05) continue;
    V3 bp = opts && opts->proj ? opts->proj(pt.t) : body;
    double dx = pt.x - bp.x, dz = pt.z - bp.z;
    double lat = dx * r.x + dz * r.z, fw = dx * f.x + dz * f.z, hd = std::hypot(lat, fw);
    double c = std::abs(hd - 0.72 * BODY_W) + std::max(0.0, 0.05 - fw) * 2.5 + std::abs(pt.t - 0.2) * 0.12; bool dive = false;
    bool vol = bouncesSoFar + pt.nb == 0;
    if (hd > STR && canDive && bouncesSoFar + pt.nb < 2 && !(vol && rules && rules->mustBounce) && canDiveTo(a, body, pt, hd, vol) && diveClear(a, body, pt, vol, pred)) {
      dive = true; c = 1.0 + (hd - REACH) * 0.6 + std::abs(pt.t - 0.25) * 0.12;
    }
    if (rules && vol && !ball.rolling && (rules->mustBounce || (!dive && std::abs(bp.z) - FOOT_R <= KITCHEN))) c += 5;
    if (pt.y < 0.12) c += 4; else if (pt.y < 0.3) c += (0.3 - pt.y) * 2;
    if (pt.y > MAX_Y) c += 4; else if (pt.y > COMFY_Y) c += (pt.y - COMFY_Y) * 0.5;
    if (!dive && hd > STR) c += 3 + (hd - REACH) * 2;
    else if (!dive && hd > REACH) c += (hd - REACH) * 2;
    if (bouncesSoFar + pt.nb >= 2) c += 6;
    if (pt.frozen) c -= 0.25;
    if (c < bc) { bc = c; best = &pt; bestDive = dive; bestBody = dive ? body : bp; }
  }
  ContactChoice out;
  if (best) { out.C = V3(best->x, best->y, best->z); out.nb = best->nb; if (bc < 2.5) out.tHit = best->t; }
  else out.C = vadd(body, vadd(vadd(vscale(f, 0.5 * BODY_W), vscale(r, 0.6 * BODY_W)), V3(0, 0.9 * BODY_S, 0)));
  out.dive = bestDive && out.tHit.has_value();
  if (!out.dive) body = bestBody;
  V3& C = out.C;
  double dx = C.x - body.x, dz = C.z - body.z, hd = std::hypot(dx, dz);
  if (!out.dive && hd > STR) { C.x = body.x + dx / hd * STR; C.z = body.z + dz / hd * STR; }
  C.y = clamp(C.y, out.dive ? 0.15 : 0.22, MAX_Y);
  double lat = (C.x - body.x) * r.x + (C.z - body.z) * r.z;
  out.side = lat >= -0.08 ? 1 : -1; out.body = body;
  return out;
}

Dive makeDive(const Athlete& a, double ts, const V3& body, const V3& C, double tc, bool volley) {
  double dx = C.x - body.x, dz = C.z - body.z, hd = std::hypot(dx, dz); if (hd == 0) hd = 1;
  double ux = dx / hd, uz = dz / hd;
  double D = std::max(0.0, hd - REACH * 0.97), tB = std::max(tc, ts + 0.12);
  ts = std::max(ts, tB - std::max(0.25, D / DIVE.speed + DIVE.ramp / 2));
  double T1 = tB - ts, rp = std::min(DIVE.ramp, T1 * 0.5), vC = std::max(1.0, D / (T1 - rp / 2));
  double Ts = clamp(2 * clamp(0.1 + 0.035 * vC, 0.15, 0.35) / vC, 0.12, 0.4), slide = vC * Ts / 2;
  double zMin = volley ? KITCHEN + FOOT_R + 0.04 : 0.35;
  auto cl = [&](double x, double z) { double s = a.side == 0 ? 1 : -1; return XZ{clamp(x, -HW - 1.5, HW + 1.5), s * clamp(z * s, zMin, HL + 4)}; };
  XZ P1 = cl(body.x + ux * D, body.z + uz * D), P2 = cl(P1.x + ux * slide, P1.z + uz * slide); V3 r = rightOf(a);
  double tl = tB + Ts, tu = tl + DIVE.down;
  return {ts, tB, tl, tu, tu + DIVE.up, body.x, body.z, P1.x, P1.z, P2.x, P2.z, ux, uz, ux * r.x + uz * r.z >= 0 ? 1 : -1};
}
XZ diveAt(const Dive& dv, double t) {
  if (t <= dv.ts) return {dv.x0, dv.z0};
  if (t < dv.tB) {
    double T = dv.tB - dv.ts, r = std::min(DIVE.ramp, T * 0.5), e = t - dv.ts, s = e < r ? 0.5 * e * e / r : e - r / 2, k = s / (T - r / 2);
    return {lerp(dv.x0, dv.x1, k), lerp(dv.z0, dv.z1, k)};
  }
  if (t < dv.tl) { double u = (t - dv.tB) / (dv.tl - dv.tB), k = 2 * u - u * u; return {lerp(dv.x1, dv.x2, k), lerp(dv.z1, dv.z2, k)}; }
  return {dv.x2, dv.z2};
}

Swing planSwing(const Athlete& a, double t0, const Ball& ball, XZ aim, int bouncesSoFar, const Mods* mods, const ContactOpts* opts) {
  ContactChoice ch = chooseContact(a, t0, ball, bouncesSoFar, opts);
  Mods m = mods ? *mods : NO_MODS;
  if (ch.dive) m.power = false;
  Stroke type = Stroke::Ground;
  bool volley = bouncesSoFar + ch.nb == 0 && !ball.rolling;
  if (ch.C.y > OVERHEAD_Y) type = Stroke::Overhead;
  else if (volley) type = Stroke::Volley;
  else if (!ch.dive && !m.power && std::abs(ch.body.z) < KITCHEN + 1.0 && std::abs(aim.z) < KITCHEN + 0.5 && ch.C.y < 1.1 * BODY_S) type = Stroke::Dink;
  const StrokeDef& st = STROKES[int(type)];
  double tcRel = ch.tHit ? clamp(*ch.tHit, 0.05, 0.6) : st.tc;
  double pressErr = ch.tHit ? *ch.tHit - (ch.dive ? DIVE.tc : st.tc) : 0;
  Swing sw = makeSwing(a, t0, type, ch.side, ch.C, ch.body, aim, volley, tcRel, pressErr);
  sw.mods = m;
  if (ch.dive) sw.dive = makeDive(a, t0, ch.body, ch.C, sw.tc, volley);
  return sw;
}
Swing planServe(const Athlete& a, double t0, XZ aim, const Mods* mods) {
  V3 body = bodyAt(a, t0), H = handHoldPos(a, body); double tc = STROKES[int(Stroke::Serve)].tc;
  V3 C(H.x, H.y - 0.5 * GRAV * tc * tc, H.z);
  Swing sw = makeSwing(a, t0, Stroke::Serve, 1, C, body, aim, false);
  sw.mods = mods ? *mods : NO_MODS;
  return sw;
}
Swing makeSwing(const Athlete& a, double t0, Stroke type, int side, const V3& C, const V3& body0, XZ aim, bool volley,
                std::optional<double> tcRel, double pressErr) {
  const StrokeDef& st = STROKES[int(type)];
  V3 aimH(aim.x - C.x, 0, aim.z - C.z);
  aimH = vlen(aimH) > 0.1 ? vnorm(aimH) : fwdOf(a);
  double tc = t0 + (tcRel ? *tcRel : st.tc);
  double liftK = type == Stroke::Ground || type == Stroke::Volley ? (C.y < 0.6 * BODY_S ? 1.5 : C.y > 1.25 * BODY_S ? 0.35 : 1.0) : 1;
  Swing sw;
  sw.type = type; sw.side = side; sw.C = C; sw.body0 = body0; sw.aimH = aimH; sw.right = rightOf(a); sw.volley = volley;
  sw.t0 = t0; sw.liftK = liftK; sw.pressErr = pressErr; sw.mods = NO_MODS;
  sw.tw = std::max(t0 + 0.02, tc - (st.tc - st.wind)); sw.tc = tc; sw.tEnd = tc + (st.end - st.tc); sw.hitDone = false;
  return sw;
}

namespace {
struct Local { double x, y, z; };
Local toLocal(const Frame& fr, const V3& p) { V3 q = vsub(p, fr.P); return {vdot(q, fr.xa), vdot(q, fr.tip), vdot(q, fr.n)}; }
}  // namespace

std::optional<PaddleHit> sweepPaddle(const Athlete& a, const Swing& sw, double ta, double tb, const V3& b0, const V3& b1) {
  double t0 = std::max(ta, sw.tw), t1 = std::min(tb, sw.tEnd + HIT_GRACE);
  if (sw.hitDone || t1 <= t0) return std::nullopt;
  double fa = (t0 - ta) / (tb - ta), fb = (t1 - ta) / (tb - ta);
  V3 pa = vlerp(b0, b1, fa), pb = vlerp(b0, b1, fb);
  Frame A = pathPose(a, sw, t0), B = pathPose(a, sw, t1);
  Local la = toLocal(A, pa), lb = toLocal(B, pb);
  const PaddleDims& d = a.dims; double slab = BALL_R + d.ht, ea = d.a + BALL_R * 0.75, eb = d.b + BALL_R * 0.75;
  double f = -1; int faceSide = 1; bool rimEntry = false;
  if (la.z >= slab && lb.z < slab) { f = (la.z - slab) / (la.z - lb.z); faceSide = 1; }
  else if (la.z <= -slab && lb.z > -slab) { f = (-slab - la.z) / (lb.z - la.z); faceSide = -1; }
  else if (std::abs(la.z) < slab && std::abs(lb.z) < slab && superR(la.x, la.y, ea, eb, d.n) > 1 && superR(lb.x, lb.y, ea, eb, d.n) <= 1) {
    f = 1; rimEntry = true; faceSide = la.z >= 0 ? 1 : -1;
  }
  if (f < 0) return std::nullopt;
  double lx = la.x + (lb.x - la.x) * f, ly = la.y + (lb.y - la.y) * f;
  if (superR(lx, ly, ea, eb, d.n) > 1) return std::nullopt;
  double rim = superR(lx, ly, d.a, d.b, d.n);
  return PaddleHit{t0 + (t1 - t0) * f, fa + (fb - fa) * f, lx, ly, faceSide, rim, rimEntry || rim > 0.97};
}

ShotResult contactShot(const Athlete& a, const Swing& sw, const PaddleHit& hit, const V3& from, XZ target, const Skill& skill) {
  const StrokeDef& st = STROKES[int(sw.type)]; const PaddleDims& d = a.dims; V3 r = rightOf(a);
  const Mods& mods = sw.mods; bool pw = mods.power; double cv = mods.curve;
  double dtc = clamp(-sw.pressErr, -0.35, 0.35) * 0.6 + (hit.t - sw.tc);
  bool human = skill.human; std::optional<double> ch = human ? mods.charge : std::nullopt;
  double qT = human ? clamp(1 - std::max(0.0, std::abs(dtc) - HUMAN_FREE * (pw ? 0.7 : 1)) / (pw ? 0.2 : 0.26), 0.35, 1)
                    : clamp(1 - std::max(0.0, std::abs(dtc) - AI_FREE) / (pw ? 0.11 : 0.15), 0, 1);
  double sweet = clamp(1 - std::hypot(hit.lx / d.a, (hit.ly - SWEET_Y * d.b) / d.b), 0, 1);
  Frame pose = pathPose(a, sw, hit.t);
  ShotResult info{};
  info.type = sw.type; info.dtc = dtc; info.qT = qT; info.sweet = sweet; info.edge = hit.edge; info.lx = hit.lx; info.ly = hit.ly;
  info.drive = pw; info.curve = cv;
  if (hit.edge && !human) {   // edge guard / frame: weak, unpredictable pop-up
    double rx = rand(-0.4, 0.4), ry = rand(0.6, 1.2), rz = rand(-0.3, 0.3);
    V3 out = vnorm(vadd(vscale(pose.n, hit.faceSide), V3(rx, ry, rz)));
    double sp = rand(3, 6);
    double wx = rand(-40, 40), wy = rand(-40, 40), wz = rand(-40, 40);
    info.v = vscale(out, sp); info.w = V3(wx, wy, wz); info.power = 0.1; info.target.reset();
    return info;
  }
  double power = clamp((0.42 + 0.58 * qT * (0.6 + 0.4 * sweet)) * skill.power, 0.15, 1);
  if (sw.type == Stroke::Serve) power = clamp(0.55 + 0.45 * qT * sweet, 0.3, 1) * skill.power;
  if (ch && sw.type != Stroke::Serve) power = clamp((0.28 + 0.72 * *ch) * (0.78 + 0.22 * qT) * (0.88 + 0.12 * sweet), 0.15, 1);
  if (ch && sw.type == Stroke::Serve) {
    if (*ch < SERVE_ZONE[0]) { power = clamp(0.35 + 0.5 * *ch / SERVE_ZONE[0], 0.3, 0.85); info.serveZone = "weak"; }
    else if (*ch <= SERVE_ZONE[1]) { power = 0.9 + 0.1 * sweet; info.serveZone = "perfect"; }
    else { power = 1; info.serveZone = "full"; }
  }
  if (ch) info.charge = ch;
  if (sw.dive) { power = clamp(power * DIVE.power, 0.15, DIVE.power); info.dive = true; }
  double yaw = clamp(sw.side * dtc * 2.6, -AI_TIME_YAW, AI_TIME_YAW) + 0.3 * (hit.lx / d.a) * vdot(pose.xa, r);
  if (human) {
    double fr = HUMAN_FREE * (pw ? 0.7 : 1), ex = jsSign(dtc) * std::max(0.0, std::abs(dtc) - fr);
    yaw = clamp(sw.side * ex * 2.6 * 0.6 + 0.3 * (hit.lx / d.a) * vdot(pose.xa, r) * 0.35, -0.07, 0.07);
  }
  V3 dir(target.x - from.x, 0, target.z - from.z);
  double dist = vlen(dir); dir = dist > 0.05 ? vscale(dir, 1 / dist) : fwdOf(a);
  dir = vnorm(vadd(vscale(dir, std::cos(yaw)), vscale(r, std::sin(yaw))));
  if (sw.type == Stroke::Ground || sw.type == Stroke::Volley) dist *= lerp(0.85, 1.0, power);
  else if (sw.type == Stroke::Dink && !pw) dist *= lerp(0.85, 1.05, sweet);
  else if (sw.type == Stroke::Serve) dist *= lerp(0.9, 1.0, power);
  if (pw) dist *= 1 + (1 - qT) * 0.08;
  double sig = human ? (0.1 + (1 - qT) * 0.3 + (1 - sweet) * 0.15 + (hit.edge ? 0.35 : 0)) * (pw ? 1.25 : 1) * (sw.dive ? DIVE.scatter : 1)
                         * (info.serveZone == "perfect" ? 0.55 : 1)
                     : skill.scatter * (0.2 + (1 - qT) * 0.9 + (1 - sweet) * 0.5) * (pw ? 1.45 : 1) * (cv ? 1.15 : 1);
  if (human && hit.edge) { power *= 0.6; dist *= 0.85; }
  double gx = gauss(); double tx = from.x + dir.x * dist + gx * sig * 0.6;
  double gz = gauss(); double tz = from.z + dir.z * dist + gz * sig;
  XZ tgt{tx, tz};
  const PowerDef* ps = pw ? &POWER_SHOTS[int(sw.type)] : nullptr;
  const std::array<double, 2>& TT = ps ? ps->T : st.T;
  double T = lerp(TT[0], TT[1], sw.type == Stroke::Dink && !pw ? sweet : power);
  double spinMag = ps ? ps->spin[0] + ps->spin[1] * power : st.spin[0] + st.spin[1] * power;
  V3 fdir = vnorm(V3(tgt.x - from.x, 0, tgt.z - from.z));
  V3 tr(-fdir.z, 0, fdir.x);
  V3 spin = vscale(V3(fdir.z, 0, -fdir.x), spinMag);
  if (cv) {
    spin = vadd(spin, V3(0, -cv * CURVE_SPIN * (1 + 0.9 * power) * (pw ? 1.25 : 1), 0));
    spin = vadd(spin, vscale(fdir, cv * CURVE_KICK * (1 + 1.3 * power) * (pw ? 1.35 : 1)));
    info.curveDir = tr;
  }
  double margin = ps ? ps->margin : st.margin;
  Shot sol = solveShot(from, tgt.x, tgt.z, T, spin, margin);
  double cap = speedCap(pw, sw.type), Tc = T;
  for (int i = 0; i < 4 && cap && vlen(sol.v) > cap; i++) { Tc *= vlen(sol.v) / cap; sol = solveShot(from, tgt.x, tgt.z, Tc, spin, margin); }
  if (cap && vlen(sol.v) > cap) sol.v = vscale(sol.v, cap / vlen(sol.v));
  info.v = sol.v; info.w = sol.w; info.power = power; info.target = tgt;
  return info;
}

}  // namespace pickle
