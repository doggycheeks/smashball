// (Unreal's legacy PI macro, from the shared precompiled header, would rewrite PickleCore's own PI constant)
#undef PI
// Port of src/render/models.js AthleteRig (constructor, initArmIK, update, armIK, clearArm, blendIK, solveGrip,
// handPaddlePose) and THREE.AnimationMixer's blending. Comments on WHY things are done live in the JavaScript.
#include "AthleteRig.h"
#include <cstdio>
#include <cstring>
#include <sstream>
#include "pickle/constants.h"

namespace rig {

using pickle::clamp;
using pickle::smooth01;
static const double PI_ = 3.141592653589793;
static const double SR_AFTER = 0.4, GRIP_AT = 0.52;
static const char* BONE_NAMES[] = {"root", "hips", "spine", "chest", "neck", "head",
  "clavicle.R", "upperarm.R", "forearm.R", "hand.R", "grip.R", "thigh.R", "shin.R", "foot.R", "toe.R",
  "clavicle.L", "upperarm.L", "forearm.L", "hand.L", "grip.L", "thigh.L", "shin.L", "foot.L", "toe.L"};
static const std::map<std::string, double> CLIP_CONTACT = {{"forehand", 0.27}, {"backhand", 0.27}, {"overhead", 0.3},
  {"volley", 0.16}, {"dink", 0.25}, {"serve", 0.32}, {"lunge", 0.3}, {"lunge_l", 0.3}, {"run_fh", 0.27}, {"run_bh", 0.27},
  {"forehand_low", 0.27}, {"forehand_high", 0.27}, {"backhand_low", 0.27}, {"backhand_high", 0.27}, {"volley_bh", 0.16}};
static const std::pair<const char*, double> DIVE_FLESH[] = {{"head", 0.1}, {"chest", 0.11}, {"spine", 0.11}, {"hips", 0.1},
  {"upperarm.R", 0.05}, {"upperarm.L", 0.05}, {"forearm.R", 0.04}, {"forearm.L", 0.04}, {"hand.R", 0.03}, {"hand.L", 0.03},
  {"thigh.R", 0.07}, {"thigh.L", 0.07}, {"shin.R", 0.05}, {"shin.L", 0.05}, {"foot.R", 0.04}, {"foot.L", 0.04}, {"toe.R", 0.02}, {"toe.L", 0.02}};
static const char* SIDE[2] = {"R", "L"};

static bool isUpper(const std::string& n) {
  for (const char* p : {"spine", "chest", "neck", "head", "clavicle", "upperarm", "forearm", "hand", "grip"})
    if (n.compare(0, std::strlen(p), p) == 0) return true;
  return false;
}
static V toV(const pickle::V3& v) { return {v.x, v.y, v.z}; }
static pickle::V3 toP(const V& v) { return {v.x, v.y, v.z}; }
static pickle::Frame flipAboutTip(pickle::Frame p) { p.n = {-p.n.x, -p.n.y, -p.n.z}; p.xa = {-p.xa.x, -p.xa.y, -p.xa.z}; return p; }

static std::string swingClipName(const pickle::Swing& sw) {
  using pickle::Stroke;
  if (sw.type == Stroke::Serve) return "serve";
  if (sw.type == Stroke::Overhead) return "overhead";
  if (sw.type == Stroke::Dink) return "dink";
  if (sw.type == Stroke::Volley) return "volley";
  double lat = (sw.C.x - sw.body0.x) * sw.right.x + (sw.C.z - sw.body0.z) * sw.right.z;
  if (std::abs(lat) > 0.98 * pickle::BODY_W) return lat > 0 ? "lunge" : "lunge_l";
  return sw.side > 0 ? "forehand" : "backhand";
}
static std::vector<std::pair<std::string, double>> swingClipMix(const pickle::Swing& sw) {
  std::string base = swingClipName(sw);
  if (base == "volley" && sw.side < 0) return {{"volley_bh", 1}};
  if (base != "forehand" && base != "backhand") return {{base, 1}};
  double y = sw.C.y / pickle::BODY_S, lo = clamp((0.85 - y) / 0.4, 0, 1), hi = clamp((y - 0.95) / 0.45, 0, 1);
  std::vector<std::pair<std::string, double>> out;
  for (auto& x : std::vector<std::pair<std::string, double>>{{base + "_low", lo}, {base, 1 - lo - hi}, {base + "_high", hi}})
    if (x.second > 0.001) out.push_back(x);
  return out;
}

double monoCubic(const std::vector<double>& xs, const std::vector<double>& ys, double x) {
  size_t n = xs.size(); if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  std::vector<double> d, m;
  for (size_t i = 0; i + 1 < n; i++) d.push_back((ys[i + 1] - ys[i]) / std::max(1e-6, xs[i + 1] - xs[i]));
  m.push_back(d[0]); for (size_t i = 1; i + 1 < n; i++) m.push_back(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2); m.push_back(d[n - 2]);
  for (size_t i = 0; i + 1 < n; i++) {
    if (d[i] == 0) { m[i] = m[i + 1] = 0; continue; }
    double a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { double k = 3 / std::sqrt(h); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  size_t i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
  double h = xs[i + 1] - xs[i], u = (x - xs[i]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h * m[i + 1];
}

std::shared_ptr<RigData> RigData::parse(const std::string& text) {
  auto D = std::make_shared<RigData>();
  std::istringstream in(text); std::string tag; int n = 0;
  in >> tag >> n;
  for (int i = 0; i < n; i++) {
    NodeRest r; in >> r.name >> r.parent >> r.p.x >> r.p.y >> r.p.z >> r.q.x >> r.q.y >> r.q.z >> r.q.w >> r.s.x >> r.s.y >> r.s.z;
    D->nodes.push_back(r);
  }
  int nc = 0; in >> tag >> nc;
  for (int c = 0; c < nc; c++) {
    Clip cl; int nt = 0; in >> tag >> cl.name >> cl.dur >> nt;
    for (int k = 0; k < nt; k++) {
      Track t; std::string p, ip; int nk = 0; in >> tag >> t.node >> p >> ip >> nk;
      t.rot = p == "R"; t.step = ip == "S";
      t.times.resize(nk); for (auto& x : t.times) in >> x;
      t.vals.resize(nk * (t.rot ? 4 : 3)); for (auto& x : t.vals) in >> x;
      cl.tracks.push_back(std::move(t));
    }
    D->clips.push_back(std::move(cl));
  }
  if (!in) return nullptr;
  return D;
}

int AthleteRig::find(const std::string& name) const { for (size_t i = 0; i < nd.size(); i++) if (nd[i].name == name) return (int)i; return -1; }

M4 AthleteRig::world(int i) {
  if (wok[i]) return wm[i];
  M4 l = compose(nd[i].p, nd[i].q, nd[i].s);
  wm[i] = nd[i].parent < 0 ? l : mulM(world(nd[i].parent), l);
  wok[i] = 1;
  return wm[i];
}

AthleteRig::AthleteRig(std::shared_ptr<const RigData> data) : D(std::move(data)) {
  nd.push_back({"(root)", -1, V(), Q(), V(1, 1, 1)});
  for (const auto& r : D->nodes) nd.push_back({r.name, r.parent + 1, r.p, r.q, r.s});
  wm.resize(nd.size()); wok.assign(nd.size(), 0);
  for (const char* n : BONE_NAMES) b[n] = find(n);
  // the mixer: every clip, then the layered '#up' (upper body) / '#legs' variants, in the JavaScript's order
  std::map<std::pair<int, bool>, int> bi;
  trackBind.resize(D->clips.size());
  for (size_t c = 0; c < D->clips.size(); c++)
    for (const auto& t : D->clips[c].tracks) {
      auto key = std::make_pair(t.node + 1, t.rot);
      if (!bi.count(key)) {
        bi[key] = (int)binds.size();
        Binding B; B.node = t.node + 1; B.rot = t.rot; B.origP = nd[B.node].p; B.origQ = nd[B.node].q;
        B.accQ[0] = B.accQ[1] = Q(0, 0, 0, 0);
        binds.push_back(B);
      }
      trackBind[c].push_back(bi[key]);
    }
  auto addAct = [&](const std::string& name, int c, int filter) {   // filter: 0 all, 1 upper only, 2 not upper
    Action A; A.clip = c;
    const auto& tr = D->clips[c].tracks;
    for (size_t k = 0; k < tr.size(); k++) {
      bool up = isUpper(nd[tr[k].node + 1].name);
      if (filter == 0 || (filter == 1 && up) || (filter == 2 && !up)) A.tracks.push_back((int)k);
    }
    act[name] = (int)acts.size(); acts.push_back(A);
  };
  for (size_t c = 0; c < D->clips.size(); c++) addAct(D->clips[c].name, (int)c, 0);
  for (size_t c = 0; c < D->clips.size(); c++) {
    const std::string& n = D->clips[c].name;
    if (CLIP_CONTACT.count(n)) addAct(n + "#up", (int)c, 1);
    if (n == "ready" || n == "run" || n == "backpedal" || n == "shuffle") addAct(n + "#legs", (int)c, 2);
  }
  // rest pose (root at the origin, unrotated, scale 1)
  for (const char* n : BONE_NAMES) { int i = B(n); rest[n] = {nd[i].q, nd[i].p, wpos(i)}; }
  restW.resize(nd.size()); for (size_t i = 0; i < nd.size(); i++) restW[i] = world((int)i);
  lhRestQ = wquat(B("hand.L"));
  V fR = norm(V(-0.474, -0.846, -0.246)), pR(0.729, -0.533, 0.43);
  pR = norm(mad(pR, fR, -dot(pR, fR)));
  lhPalmRest = pR; lhFingerRest = fR;
  auto ln = [&](const char* a, const char* c) { return dist(rest[a].wp, rest[c].wp); };
  for (int s = 0; s < 2; s++) {
    std::string S = SIDE[s];
    L["arm1" + S] = ln(("upperarm." + S).c_str(), ("forearm." + S).c_str()); L["arm2" + S] = ln(("forearm." + S).c_str(), ("hand." + S).c_str());
    L["leg1" + S] = ln(("thigh." + S).c_str(), ("shin." + S).c_str()); L["leg2" + S] = ln(("shin." + S).c_str(), ("foot." + S).c_str());
  }
  int g = B("grip.R");
  V tipRest = norm(applyQ(V(0, 1, 0), wquat(g)));
  V nRest(-1, 0, 0); nRest = norm(mad(nRest, tipRest, -dot(nRest, tipRest)));
  V xaRest = cross(tipRest, nRest);
  Q qp = fromBasis(xaRest, tipRest, nRest), qg = wquat(g);
  gripCorr = mul(conj(qp), qg);
  gripLocalQ = nd[g].q; gripLocalP = nd[g].p;
  // initArmIK
  for (int s = 0; s < 2; s++) {
    std::string S = SIDE[s];
    int u = B("upperarm." + S), f = B("forearm." + S), h = B("hand." + S);
    V X(1, 0, 0), yU = norm(nd[f].p), yF = norm(nd[h].p);
    V hU = applyQ(X, conj(wquat(u))); hU = norm(mad(hU, yU, -dot(hU, yU)));
    V hF = applyQ(X, conj(wquat(f))); hF = norm(mad(hF, yF, -dot(hF, yF)));
    arm[s].qLU = conj(basisQ(hU, yU)); arm[s].qLF = conj(basisQ(hF, yF)); arm[s].handQ = nd[h].q;
  }
  st.clrL = 0;
}

void AthleteRig::setW(const std::string& name, double w) {
  auto it = act.find(name); if (it == act.end()) return;
  Action& a = acts[it->second]; a.enabled = w > 1e-3; a.w = w;
}
double AthleteRig::dur(const std::string& n) const { auto it = act.find(n); return it == act.end() ? 1 : D->clips[acts[it->second].clip].dur; }

static void evalTrack(const Track& t, double time, V* p, Q* q) {
  size_t n = t.times.size(), i0, i1; double h = 0;
  if (n == 1 || time < t.times[0]) { i0 = i1 = 0; }
  else if (time >= t.times[n - 1]) { i0 = i1 = n - 1; }
  else {
    size_t lo = 1, hi = n - 1;   // first index with times[i] > time
    while (lo < hi) { size_t mid = (lo + hi) / 2; if (t.times[mid] > time) hi = mid; else lo = mid + 1; }
    i1 = lo; i0 = i1 - 1;
    if (t.step) i1 = i0; else h = (time - t.times[i0]) / (t.times[i1] - t.times[i0]);
  }
  if (t.rot) {
    const double* a = &t.vals[i0 * 4]; const double* c = &t.vals[i1 * 4];
    Q A(a[0], a[1], a[2], a[3]);
    *q = i0 == i1 ? A : slerpFlat(A, Q(c[0], c[1], c[2], c[3]), h);
  } else {
    const double* a = &t.vals[i0 * 3]; const double* c = &t.vals[i1 * 3];
    if (i0 == i1) *p = V(a[0], a[1], a[2]);
    else { double u = 1 - h; *p = V(a[0] * u + c[0] * h, a[1] * u + c[1] * h, a[2] * u + c[2] * h); }
  }
}

void AthleteRig::runMixer() {
  accu ^= 1;
  for (auto& bd : binds) bd.cw = 0;
  for (const Action& A : acts) {
    if (!A.enabled || !(A.w > 0)) continue;
    const Clip& cl = D->clips[A.clip];
    for (int k : A.tracks) {
      Binding& bd = binds[trackBind[A.clip][k]];
      V p; Q q; evalTrack(cl.tracks[k], A.time, &p, &q);
      if (bd.cw == 0) { if (bd.rot) bd.accQ[accu] = q; else bd.accP[accu] = p; bd.cw = A.w; }
      else {
        bd.cw += A.w; double mix = A.w / bd.cw;
        if (bd.rot) bd.accQ[accu] = slerpFlat(bd.accQ[accu], q, mix);
        else { double a = 1 - mix; V& r = bd.accP[accu]; r = V(r.x * a + p.x * mix, r.y * a + p.y * mix, r.z * a + p.z * mix); }
      }
    }
  }
  for (auto& bd : binds) {
    if (bd.cw < 1) {
      double t = 1 - bd.cw;
      if (bd.rot) bd.accQ[accu] = slerpFlat(bd.accQ[accu], bd.origQ, t);
      else { double a = 1 - t; V& r = bd.accP[accu]; r = V(r.x * a + bd.origP.x * t, r.y * a + bd.origP.y * t, r.z * a + bd.origP.z * t); }
    }
    if (bd.rot) nd[bd.node].q = bd.accQ[accu]; else nd[bd.node].p = bd.accP[accu];
  }
  dirty();
}

void AthleteRig::setWorldQuat(int bone, const Q& qw) { nd[bone].q = mul(conj(wquat(nd[bone].parent)), qw); dirty(); }
void AthleteRig::aim(int bone, int child, const V& target) {
  V bp = wpos(bone), cp = wpos(child);
  V from = norm(cp - bp), to = norm(target - bp);
  if (lenSq(from) < 1e-8 || lenSq(to) < 1e-8) return;
  setWorldQuat(bone, mul(fromUnit(from, to), wquat(bone)));
}
V AthleteRig::twoBone(int b1, int b2, int b3, double l1, double l2, const V& target, const V& pole) {
  double ks = nd[0].s.x; l1 *= ks; l2 *= ks;
  V S = wpos(b1), d = target - S; double ds = len(d);
  ds = clamp(ds, std::abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4); d = norm(d);
  double a = (l1 * l1 - l2 * l2 + ds * ds) / (2 * ds), h = std::sqrt(std::max(0.0, l1 * l1 - a * a));
  V perp = pole - d * dot(pole, d);
  if (lenSq(perp) < 1e-6) perp = V(0, -1, 0); perp = norm(perp);
  V E = mad(mad(S, d, a), perp, h), W = mad(S, d, ds);
  aim(b1, b2, E); aim(b2, b3, W);
  return W;
}
void AthleteRig::rotWorld(int bone, const V& axis, double ang) { setWorldQuat(bone, mul(axisAngle(axis, ang), wquat(bone))); }

double AthleteRig::Torso::inside(const V& p) const {
  V d = p - sp; double y = dot(d, up);
  if (y < -0.08 * ws || y > L + 0.03 * ws) return 9;
  return std::hypot(dot(d, lat) / A, dot(d, dep) / Bb);
}
AthleteRig::Torso AthleteRig::torsoFrame() {
  Torso T; T.sp = wpos(B("spine")); V up = wpos(B("neck")) - T.sp;
  T.L = len(up); T.up = norm(up);
  V lat = wpos(B("upperarm.R")) - wpos(B("upperarm.L"));
  lat = mad(lat, T.up, -dot(lat, T.up)); T.lat = norm(lat);
  T.dep = cross(T.lat, T.up); T.ws = wscale(B("chest"));
  T.A = 0.17 * T.ws; T.Bb = 0.13 * T.ws;
  return T;
}
double AthleteRig::twistAbout(const Q& qT, const Q& qNat, const V& axis) {
  Q dq = mul(qT, conj(qNat));
  if (dq.w < 0) dq = Q(-dq.x, -dq.y, -dq.z, -dq.w);
  return 2 * std::atan2(dq.x * axis.x + dq.y * axis.y + dq.z * axis.z, dq.w);
}

V AthleteRig::armIK(int s, const V& Wt, const V& pole, double dt, const Q* qHand, const Torso* T) {
  Arm& A = arm[s]; double ks = nd[0].s.x; std::string S_ = SIDE[s];
  int u = B("upperarm." + S_), f = B("forearm." + S_), h = B("hand." + S_);
  double l1 = L["arm1" + S_] * ks, l2 = L["arm2" + S_] * ks;
  V S = wpos(u), d = Wt - S;
  double ds = clamp(len(d), std::max(std::abs(l1 - l2) + 1e-3, 0.5 * (l1 + l2)), l1 + l2 - 1e-4); d = norm(d);
  if (A.d) {
    double ang = angleV(*A.d, d), mx = dt > 0 ? dt * 20 : 0.15;
    if (ang > mx) {
      V ax = cross(*A.d, d); if (lenSq(ax) < 1e-10) ax = V(0, 1, 0);
      d = applyAxisAngle(*A.d, norm(ax), mx);
    }
  }
  double a = (l1 * l1 - l2 * l2 + ds * ds) / (2 * ds), hh = std::sqrt(std::max(0.0, l1 * l1 - a * a));
  V W = mad(S, d, ds);
  V e0 = mad(pole, d, -dot(pole, d));
  if (lenSq(e0) < 1e-6) e0 = mad(V(0, -1, 0), d, d.y);
  e0 = norm(e0);
  std::optional<V> prev;
  if (A.perp && A.d) { V pv = applyQ(*A.perp, fromUnit(*A.d, d)); pv = mad(pv, d, -dot(pv, d)); prev = norm(pv); }
  A.d = d;
  V p;
  if (dt > 0 || !prev) {
    V e1 = cross(d, e0), best = e0; double bc = 1e9;
    for (int i = 0; i < 24; i++) {
      double ph = i * PI_ / 12, c = std::cos(ph);
      V cand = mad(e0 * c, e1, std::sin(ph));
      V E = mad(mad(S, d, a), cand, hh), M = lerpV(E, W, 0.5);
      double cost = 1 - c;
      if (T) cost += 8 * (std::max(0.0, 1 - T->inside(E)) + std::max(0.0, 1 - T->inside(M)));
      if (prev && lenSq(*prev) > 0.5) cost += 1.2 * (1 - dot(cand, *prev));
      if (qHand) {
        V n = norm(cross(cand, d)), d2 = norm(W - E);
        Q qN = mul(mul(basisQ(n, d2), A.qLF), A.handQ);
        cost += 1.5 * std::abs(twistAbout(*qHand, qN, d2)) / PI_;
      }
      if (cost < bc) { bc = cost; best = cand; }
    }
    p = best;
    if (prev && lenSq(*prev) > 0.5 && dt > 0) {
      double ang = std::acos(clamp(dot(*prev, best), -1, 1)); V ax = cross(*prev, best);
      if (lenSq(ax) < 1e-8) ax = d; ax = norm(ax);
      p = applyAxisAngle(*prev, ax, std::min(ang * std::min(1.0, dt * 14), dt * 10));
    }
  } else p = *prev;
  p = mad(p, d, -dot(p, d));
  if (lenSq(p) < 1e-8) p = e0;
  p = norm(p); A.perp = p;
  V E = mad(mad(S, d, a), p, hh);
  V n = norm(cross(p, d));
  setWorldQuat(u, mul(basisQ(n, d), A.qLU));
  V d2 = norm(W - E); Q qF = mul(basisQ(n, d2), A.qLF);
  if (qHand) {
    double tw = twistAbout(*qHand, mul(qF, A.handQ), d2), goal = clamp(tw * 0.5, -1.5, 1.5);
    if (dt > 0) A.tw += clamp(goal - A.tw, -dt * 7, dt * 7);
    qF = mul(axisAngle(d2, A.tw), qF);
    setWorldQuat(f, qF);
    setWorldQuat(h, *qHand);
  } else setWorldQuat(f, qF);
  return W;
}

template <class F> void AthleteRig::blendIK(int s, double w, F solve) {
  std::string S = SIDE[s];
  int bs[3] = {B("upperarm." + S), B("forearm." + S), B("hand." + S)};
  Q q0[3] = {nd[bs[0]].q, nd[bs[1]].q, nd[bs[2]].q};
  solve();
  if (w < 0.999) { for (int i = 0; i < 3; i++) nd[bs[i]].q = slerp(q0[i], nd[bs[i]].q, w); dirty(); }
}

void AthleteRig::clearArm(int s, const V& pole, double dt, const Torso& T) {
  std::string S = SIDE[s];
  V E = wpos(B("forearm." + S)), Wr = wpos(B("hand." + S));
  double v = std::min({T.inside(E), T.inside(lerpV(E, Wr, 0.5)), T.inside(Wr)});
  double& key = st.clrL;   // (only the left arm is cleared)
  key += ((v < 1.05 ? 1 : 0) - key) * std::min(1.0, dt * 16);
  if (key < 0.01) { arm[s].perp.reset(); arm[s].d.reset(); return; }
  double vw = T.inside(Wr);
  if (vw < 1.1) {
    V dd = Wr - T.sp; double y = dot(dd, T.up), x = dot(dd, T.lat), z = dot(dd, T.dep), k = 1.1 / std::max(0.2, vw);
    Wr = mad(mad(mad(T.sp, T.up, y), T.lat, x * k), T.dep, z * k);
  }
  blendIK(s, key, [&] { armIK(s, Wr, pole, dt, nullptr, &T); });
}

pickle::Frame AthleteRig::handPaddlePose(const pickle::PaddleDims& d, double rot) {
  int g = B("grip.R");
  Q qp = mul(wquat(g), conj(gripCorr));
  if (rot != 0) qp = mul(qp, axisAngle(V(0, 1, 0), -rot));
  V xa = applyQ(V(1, 0, 0), qp), tip = applyQ(V(0, 1, 0), qp), n = applyQ(V(0, 0, 1), qp);
  V P = mad(wpos(g), tip, d.b + d.handle * GRIP_AT);
  pickle::Frame F; F.P = toP(P); F.xa = toP(xa); F.tip = toP(tip); F.n = toP(n);
  return F;
}

V AthleteRig::solveGrip(const pickle::Frame& vis, const pickle::PaddleDims& d, double dt, const V& fwd, const V& right, const V& up, bool lean) {
  V xa = toV(vis.xa), tip = toV(vis.tip), n = toV(vis.n);
  st.gripRot = 0;
  Q qp = mul(fromBasis(xa, tip, n), axisAngle(V(0, 1, 0), st.gripRot * st.ik));
  Q qGrip = mul(qp, gripCorr), qHand = mul(qGrip, conj(gripLocalQ));
  V G = mad(toV(vis.P), tip, -(d.b + d.handle * GRIP_AT));
  V W = G - applyQ(gripLocalP * wscale(B("hand.R")), qHand);
  V sh = wpos(B("upperarm.R"));
  double deficit = dist(W, sh) - (L["arm1R"] + L["arm2R"]) * nd[0].s.x;
  if (lean) {
    V axis = -norm(cross(W - sh, up));
    V tgt = lenSq(axis) > 0 ? axis * (deficit > 0 ? std::min(0.9, deficit / 0.5) : 0) : axis;
    st.leanVec = lerpV(st.leanVec, tgt, std::min(1.0, dt * 12));
    st.reachLean = len(st.leanVec);
    if (st.reachLean > 0.003) rotWorld(B("spine"), divs(st.leanVec, st.reachLean), st.reachLean);
  }
  double ks = nd[0].s.x; V chestP = wpos(B("chest"));
  double bh = smooth01((0.05 - dot(W - chestP, right) / ks) / 0.25), hi = smooth01((W.y - sh.y) / ks / 0.25);
  V poleR = lerpV(lerpV(mad(mad(right * 0.6, up, -1), fwd, -0.4), mad(mad(right * 0.35, up, -0.5), fwd, 0.6), bh),
                  mad(mad(right, up, -0.15), fwd, 0.15), hi);
  Torso T = torsoFrame();
  return armIK(0, W, poleR, dt, &qHand, &T);
}

pickle::Frame AthleteRig::update(const pickle::Athlete& a, pickle::Frame pose, double t, const V& ballPos, double dt, bool backhand, const Ctx& ctx) {
  const std::string& state = ctx.state;
  pickle::V3 body = pickle::bodyAt(a, t);
  V fwd(0, 0, a.facing), right(-a.facing, 0, 0), up(0, 1, 0);
  V rootPos(body.x, body.y, body.z);
  double rootYaw = a.facing > 0 ? PI_ : 0;
  auto k = [&](double x) { return std::min(1.0, dt * x); };
  auto setRoot = [&] {
    double sc = height * styleScale;
    nd[0].p = rootPos; nd[0].q = Q(0, std::sin(rootYaw / 2), 0, std::cos(rootYaw / 2)); nd[0].s = V(sc, sc, sc); dirty();
  };
  // ---------- dive
  if (a.dive) st.dv = a.dive;
  if (st.dv && !(t < st.dv->tDone + 0.25)) st.dv.reset();
  const pickle::Dive* dv = st.dv ? &*st.dv : nullptr;
  double wDive = dv ? smooth01((t - dv->ts) / 0.1) * (1 - smooth01((t - dv->tDone) / 0.3)) : 0;
  double diveT = 0;
  if (dv) {
    double tl = std::min(std::max(dv->tl, dv->tB + 0.24), dv->tu - 0.08);
    diveT = std::min(1.5, monoCubic({dv->ts, dv->tB, tl, dv->tu, dv->tDone}, {0, 0.3, 0.55, 1.0, 1.5}, t));
    double sx = -a.facing * dv->side;
    double yaw = std::atan2(-dv->uz, dv->ux) - std::atan2(0.0, sx);
    yaw = std::atan2(std::sin(yaw), std::cos(yaw));
    double wy = smooth01((t - dv->ts) / 0.12) * (1 - smooth01((t - dv->tu) / std::max(0.05, dv->tDone - dv->tu)));
    rootYaw += clamp(yaw, -1.1, 1.1) * wy * wDive;
  }
  // ---------- locomotion blend
  double vx = a.vel.x, vz = a.vel.z, sp = std::hypot(vx, vz);
  st.speed += (sp - st.speed) * k(10);
  st.fwd += ((vx * fwd.x + vz * fwd.z) - st.fwd) * k(10); st.lat += ((vx * right.x + vz * right.z) - st.lat) * k(10);
  double moving = smooth01(st.speed / 1.6), dl = std::hypot(st.fwd, st.lat); if (dl == 0) dl = 1;
  double df = st.fwd / dl, dlat = st.lat / dl;
  double wFwd = moving * std::pow(std::max(0.0, df), 2), wBack = moving * std::pow(std::max(0.0, -df), 2), wSide = moving * dlat * dlat;
  double gaitK = smooth01((st.speed - 1.5) / 1.3), crossK = smooth01((st.speed - 2.6) / 0.9);
  double wRun = wFwd * gaitK, wWalk = wFwd * (1 - gaitK), wShuf = wSide * (1 - crossK), wCross = wSide * crossK;
  std::string crossName = st.lat >= 0 ? "crossover" : "crossover_l";
  bool play = state == "rally" || state == "serving" || state == "serve";
  double wBase = 1 - (wFwd + wBack + wSide);
  const pickle::Swing* sw = a.swing && !pickle::swingOver(a.swing, t) ? &*a.swing : nullptr;
  // ---------- turn and run
  bool live = ctx.live;
  bool sideways = std::abs(st.lat) > (st.srOn ? 1.3 : 1.7) && std::abs(st.lat) > 1.2 * std::abs(st.fwd);
  bool wantSR = !sw && !dv && play && live && sideways; int dirS = st.lat >= 0 ? 1 : -1;
  if (wantSR && dirS == st.srDir) st.srT = st.srT + dt; else { st.srT = wantSR ? dt : 0; st.srDir = wantSR ? dirS : 0; }
  bool srOn = (st.srOn && wantSR && dirS == st.srSide) || st.srT > SR_AFTER;
  if (srOn && !st.srOn) { st.srSide = st.srDir; st.turnT = 0.0; st.plantT.reset(); }
  if (!srOn && st.srOn) { st.turnT.reset(); if (sw || dv) st.plantT.reset(); else st.plantT = 0.0; st.plantSide = st.srSide; }
  st.srOn = srOn;
  st.wSR = st.wSR + ((srOn ? 1 : 0) - st.wSR) * k(srOn ? 7 : 9);
  double wTurn = 0, wPlant = 0;
  if (st.turnT) { *st.turnT += dt; double u = *st.turnT / 0.32; if (u < 1) wTurn = 0.85 * std::sin(PI_ * u); }
  if (st.plantT) { *st.plantT += dt; double u = *st.plantT / 0.42; if (u < 1) wPlant = 0.85 * std::sin(PI_ * u); else st.plantT.reset(); }
  if (sw || dv) { wTurn = 0; wPlant = 0; st.plantT.reset(); }
  int srSide1 = st.srSide ? st.srSide : 1;
  double wSR = st.wSR * (sw || dv ? 0 : 1); bool srR = srSide1 > 0;
  if (wSR > 0.01 && st.speed > 1) {
    double hc = srSide1 * 82 * PI_ / 180, hx = fwd.x * std::cos(hc) + right.x * std::sin(hc), hz = fwd.z * std::cos(hc) + right.z * std::sin(hc);
    double ux = fwd.x * st.fwd + right.x * st.lat, uz = fwd.z * st.fwd + right.z * st.lat;
    double dy = std::atan2(-uz, ux) - std::atan2(-hz, hx); dy = std::atan2(std::sin(dy), std::cos(dy));
    rootYaw += clamp(dy, -0.6, 0.6) * wSR;
  }
  setRoot();
  // ---------- swing clip
  if (sw && (!st.swT0 || *st.swT0 != sw->t0)) {
    st.swT0 = sw->t0;
    std::string base = swingClipName(*sw); double lat = st.lat;
    bool fh = base.rfind("forehand", 0) == 0 || base.rfind("backhand", 0) == 0 || base.rfind("lunge", 0) == 0;
    st.swRun = fh && (st.wSR > 0.5 || (std::abs(lat) > 2.0 && std::abs(lat) > std::abs(st.fwd))) && (sw->side > 0 ? lat > 0 : lat < 0)
      ? (sw->side > 0 ? "run_fh" : "run_bh") : "";
  }
  std::string runSw = sw && !st.swRun.empty() && act.count(st.swRun) ? st.swRun : "";
  std::vector<std::pair<std::string, double>> swMix; double wSw = 0;
  if (sw) {
    if (!runSw.empty()) swMix = {{runSw, 1}};
    else for (auto& x : swingClipMix(*sw)) if (act.count(x.first)) swMix.push_back(x);
    if (swMix.empty()) swMix = {{swingClipName(*sw), 1}};
    wSw = smooth01((t - sw->t0) / 0.1) * (1 - smooth01((t - (sw->tEnd + pickle::HIT_GRACE)) / pickle::RECOVER));
  }
  // ---------- reaction
  if (!st.react.empty()) { st.reactT += dt; if (st.reactT > 2.1 || (play && state != "serve") || (st.reactT > 0.5 && st.speed > 0.7)) st.react.clear(); }
  st.wReact += ((st.react.empty() ? 0 : 1) - st.wReact) * k(8);
  double loco0 = (1 - wSw) * (1 - st.wReact) * (1 - wDive), loco = loco0 * (1 - wTurn - wPlant);
  for (auto& A : acts) { A.enabled = false; A.w = 0; }
  bool serving = state == "serve" && ctx.server == a.idx;
  std::string baseName = serving && act.count("serve_wait") ? "serve_wait" : play ? "ready" : "idle";
  double srW = wSR * (wSide + wRun + wWalk), keep = 1 - wSR;
  setW(baseName, wBase * loco); setW("run", wRun * keep * loco); setW("backpedal", wBack * loco); setW("shuffle", wShuf * keep * loco);
  setW("walk", wWalk * keep * loco); setW(crossName, wCross * keep * loco);
  setW(srR ? "side_run" : "side_run_l", srW * loco);
  if (wTurn > 0) setW(srR ? "turn_r" : "turn_l", wTurn * loco0);
  if (wPlant > 0) setW((st.plantSide ? st.plantSide : 1) > 0 ? "plant_r" : "plant_l", wPlant * loco0);
  double mv = sw && runSw.empty() ? smooth01((st.speed - 0.6) / 1.8) : 0;
  for (auto& x : swMix) { setW(x.first, wSw * x.second * (1 - mv) * (1 - wDive)); setW(x.first + "#up", wSw * x.second * mv * (1 - wDive)); }
  if (dv) { std::string dn = dv->side > 0 ? "dive" : "dive_l"; if (act.count(dn)) { setW(dn, wDive); acts[act[dn]].time = std::min(diveT, dur(dn) - 1e-3); } }
  if (mv > 0) {
    double wl = wSw * mv * (1 - st.wReact) * (1 - wDive);
    setW("ready#legs", wl * wBase); setW("run#legs", wl * (wRun + wWalk)); setW("backpedal#legs", wl * wBack); setW("shuffle#legs", wl * wSide);
  }
  if (!st.reactName.empty() && st.reactName != st.react) setW(st.reactName, 0);
  if (!st.react.empty()) st.reactName = st.react;
  if (!st.reactName.empty()) setW(st.reactName, st.wReact * (1 - wDive));
  // times
  locoT.idle += dt; locoT.ready += dt;
  locoT.run += dt * st.speed / 2.6 * dur("run");
  locoT.backpedal += dt * st.speed / 1.5 * dur("backpedal");
  locoT.shuffle += dt * st.speed / 1.3 * dur("shuffle");
  locoT.walk += dt * st.speed / 1.45 * dur("walk");
  locoT.crossover += dt * st.speed / 2.2 * dur("crossover");
  locoT.crossover_l = locoT.crossover; locoT.serve_wait = locoT.idle;
  locoT.side_run += dt * st.speed / 2.6 * dur("side_run"); locoT.side_run_l = locoT.side_run;
  if (st.turnT && *st.turnT < dt * 1.5) {
    double Dd = dur("side_run"), ph = (0.32 - *st.turnT) * st.speed / 2.6 * Dd;
    locoT.side_run = locoT.side_run_l = std::fmod(std::fmod(Dd - ph, Dd) + Dd, Dd);
  }
  for (const char* n : {"turn_r", "turn_l"}) if (act.count(n) && st.turnT) acts[act[n]].time = std::min(*st.turnT, dur(n) - 1e-3);
  for (const char* n : {"plant_r", "plant_l"}) if (act.count(n) && st.plantT) acts[act[n]].time = std::min(*st.plantT, dur(n) - 1e-3);
  const std::pair<const char*, double*> LT[] = {{"idle", &locoT.idle}, {"ready", &locoT.ready}, {"run", &locoT.run}, {"backpedal", &locoT.backpedal},
    {"shuffle", &locoT.shuffle}, {"walk", &locoT.walk}, {"crossover", &locoT.crossover}, {"crossover_l", &locoT.crossover_l},
    {"serve_wait", &locoT.serve_wait}, {"side_run", &locoT.side_run}, {"side_run_l", &locoT.side_run_l}};
  for (auto& x : LT) if (act.count(x.first)) {
    double tm = std::fmod(*x.second, dur(x.first));
    acts[act[x.first]].time = tm;
    auto lg = act.find(std::string(x.first) + "#legs"); if (lg != act.end()) acts[lg->second].time = tm;
  }
  for (auto& x : swMix) {
    if (!act.count(x.first)) continue;
    auto ci = CLIP_CONTACT.find(x.first); double ct = ci != CLIP_CONTACT.end() && ci->second ? ci->second : 0.27, pre = std::max(0.05, sw->tc - sw->t0);
    double ctT = t < sw->tc ? ct * clamp((t - sw->t0) / pre, 0, 1) : ct + (t - sw->tc);
    acts[act[x.first]].time = clamp(ctT, 0, dur(x.first) - 1e-3);
    auto upi = act.find(x.first + "#up"); if (upi != act.end()) acts[upi->second].time = acts[act[x.first]].time;
  }
  if (!st.reactName.empty() && act.count(st.reactName)) acts[act[st.reactName]].time = std::min(st.reactT, dur(st.reactName) - 1e-3);
  for (size_t i = 1; i < nd.size(); i++) { nd[i].p = D->nodes[i - 1].p; nd[i].q = D->nodes[i - 1].q; }
  runMixer();
  // ---------- a diving body never sinks into the court
  if (wDive > 0.01) {
    double ks = nd[0].s.x, lo = 9;
    for (auto& fl : DIVE_FLESH) lo = std::min(lo, wpos(B(fl.first)).y - fl.second * ks);
    double need = std::max(0.0, -lo) * wDive;
    st.diveLift = need > st.diveLift ? need : st.diveLift + (need - st.diveLift) * std::min(1.0, dt * 8);
    if (st.diveLift > 1e-4) { rootPos.y += st.diveLift; setRoot(); }
  } else st.diveLift = 0;
  // ---------- weight: lean into acceleration
  if (dt > 0) {
    double ax = (vx - (st.pvx ? *st.pvx : vx)) / dt, az = (vz - (st.pvz ? *st.pvz : vz)) / dt;
    st.pvx = vx; st.pvz = vz;
    double aF = ax * fwd.x + az * fwd.z, aL = ax * right.x + az * right.z;
    if (!st.leanInit) { st.leanF = 0; st.leanL = 0; }   // (the JavaScript's very first step is NaN -> 0)
    else { st.leanF += (clamp(aF * 0.011, -0.2, 0.22) - st.leanF) * k(7); st.leanL += (clamp(aL * 0.009, -0.16, 0.16) - st.leanL) * k(7); }
  }
  st.leanInit = true;
  if (std::abs(st.leanF) + std::abs(st.leanL) > 0.004 && wSw < 0.9 && wDive < 0.02) {
    double kk = 1 - wSw;
    rotWorld(B("spine"), right, -st.leanF * kk); rotWorld(B("spine"), fwd, st.leanL * kk);
  }
  // ---------- feet
  V feet[2];
  for (int s = 0; s < 2; s++) { V f = wpos(B(std::string("foot.") + SIDE[s])); f.y = std::max(f.y, 0.085 * nd[0].s.x); feet[s] = f; }
  // ---------- the paddle to draw
  double runK = sw ? 0 : smooth01((st.speed - 1.8) / 1.6);
  bool diving = dv && wDive > 0.02 && !(sw && t <= sw->tEnd + pickle::HIT_GRACE);
  st.ik += ((diving ? 0 : sw ? 1 : play ? 1 - 0.85 * runK : 0) - st.ik) * k(diving ? 8 : sw ? 22 : 6);
  if (sw && !diving) st.ik = std::max(st.ik, smooth01((t - sw->t0) / std::max(0.04, (sw->tc - sw->t0) * 0.6)));
  if (backhand) pose = flipAboutTip(pose);
  st.gripRot = 0;
  pickle::Frame handPose = handPaddlePose(a.dims, st.gripRot * st.ik);
  pickle::Frame vis;
  if (st.ik > 0.999) vis = pose;
  else if (st.ik < 0.001) vis = handPose;
  else { pickle::V3 bp(body.x, 0, body.z); vis = pickle::blendPose(handPose, pose, st.ik, &bp, pickle::fwdOf(a), pickle::rightOf(a)); }
  Q qv = fromBasis(toV(vis.xa), toV(vis.tip), toV(vis.n));
  const double visRate = 24;
  if (st.visQ && dt > 0 && angleQ(*st.visQ, qv) > dt * visRate) {
    st.visQ = rotateTowards(*st.visQ, qv, dt * visRate);
    pickle::Frame v2; v2.P = vis.P;
    v2.xa = toP(applyQ(V(1, 0, 0), *st.visQ)); v2.tip = toP(applyQ(V(0, 1, 0), *st.visQ)); v2.n = toP(applyQ(V(0, 0, 1), *st.visQ));
    vis = v2;
  } else st.visQ = qv;
  // ---------- crouch for low balls (feet stay planted)
  double lowBall = sw ? clamp((0.8 * pickle::BODY_S - sw->C.y) / 0.5, 0, 1) * wSw : 0;
  double hop = 0, land = 0;
  if (st.split > 0) {
    st.split -= dt; double u = 1 - st.split / 0.34;
    if (sw || !play || dv) st.split = 0;
    else if (u < 0.45) hop = 0.04 * std::sin(PI_ * u / 0.45) * nd[0].s.x;
    else land = 0.05 * std::sin(PI_ * (u - 0.45) / 0.55);
  }
  st.crouch += (std::max({lowBall * 0.12, clamp((0.6 - vis.P.y) / 0.4, 0, 1) * 0.1 * st.ik, st.reachLow}) * (1 - wDive) - st.crouch) * k(10);
  int hips = B("hips");
  if (hop > 0) { V hw = wpos(hips); hw.y += hop; nd[hips].p = worldToLocal(world(nd[hips].parent), hw); dirty(); }
  else if (st.crouch + land > 0.004) {
    V hw = wpos(hips); hw.y -= st.crouch + land;
    nd[hips].p = worldToLocal(world(nd[hips].parent), hw); dirty();
    for (int s = 0; s < 2; s++) {
      double sg = s == 0 ? 1 : -1; std::string S = SIDE[s];
      V poleK = mad(mad(fwd, right, sg * 0.15), up, 0.2);
      Q fq = wquat(B("foot." + S));
      twoBone(B("thigh." + S), B("shin." + S), B("foot." + S), L["leg1" + S], L["leg2" + S], feet[s], poleK);
      setWorldQuat(B("foot." + S), fq);
    }
  }
  // ---------- right arm onto the paddle; lunge / hop toward a paddle out of reach
  V W = solveGrip(vis, a.dims, dt, fwd, right, up, true);
  V gap = W - wpos(B("hand.R"));
  double lowNeed = 0; V need;
  if (lenSq(gap) > 0.012 * 0.012 && st.ik > 0.05) {
    V h(gap.x, 0, gap.z); double hl = len(h), maxH = 0.6 * styleScale / 0.92;
    if (hl > maxH) h = h * (maxH / hl);
    need = h;
    if (gap.y > 0) need.y = std::min(gap.y, 0.3); else lowNeed = std::min(-gap.y, 0.3);
  }
  Torso T0 = torsoFrame(); V Eb = wpos(B("forearm.R"));
  double vin = std::min({T0.inside(W), T0.inside(Eb) + 0.15, T0.inside(lerpV(Eb, W, 0.5)) + 0.1});
  if (vin < 1 && st.ik > 0.05) {
    V away = T0.sp - W; away.y = 0;
    if (lenSq(away) > 1e-6) need = mad(need, norm(away), (1 - vin) * T0.A);
  }
  if (dt > 0) {
    double h = std::min(dt, 0.1), w0 = 28, ex = std::exp(-w0 * h);
    V e = st.lunge - need, j = mad(st.lungeV, e, w0) * h;
    st.lunge = need + (e + j) * ex;
    st.lungeV = mad(st.lungeV, j, -w0) * ex;
    if (len(st.lungeV) > 5) st.lungeV = setLen(st.lungeV, 5);
  }
  if (lenSq(st.lunge) > 1e-8) {
    rootPos = rootPos + st.lunge; setRoot();
    W = solveGrip(vis, a.dims, 0, fwd, right, up, false);
  }
  st.reachLow += (lowNeed - st.reachLow) * k(12);
  pickle::Frame drawn = handPaddlePose(a.dims, 0);
  // ---------- left arm: the ball in the serve, the support hand on the paddle in the ready stance
  st.ballHand = st.ballHand + ((serving && !sw ? 1 : 0) - st.ballHand) * k(10);
  double wL = play && !sw && !serving ? wBase * (1 - st.wReact) * (1 - wDive) : 0;
  st.leftIK += (wL - st.leftIK) * k(8);
  if (st.ballHand > 0.02) {
    V tgt(ballPos.x, ballPos.y - 0.055 * nd[0].s.x, ballPos.z);
    V poleB = mad(mad(right * -0.7, up, -1), fwd, -0.2);
    blendIK(1, st.ballHand, [&] { Torso T = torsoFrame(); armIK(1, tgt, poleB, dt, nullptr, &T); });
  }
  if (st.leftIK > 0.02) {
    V tip = toV(drawn.tip), n = toV(drawn.n);
    double hs_ = wscale(B("hand.L"));
    double nf = dot(n, fwd);
    if (!st.leftSide || std::abs(nf) > 0.35) st.leftSide = nf >= 0 ? 1.0 : -1.0;
    V nb = n * *st.leftSide;
    Q qClip = wquat(B("hand.L"));
    V pN = applyQ(lhPalmRest, mul(qClip, conj(lhRestQ)));
    double dp = dot(pN, nb);
    if (!st.leftPalmSgn || std::abs(dp) > 0.35) st.leftPalmSgn = dp >= 0 ? 1.0 : -1.0;
    V pT = nb * *st.leftPalmSgn;
    Q qT = mul(fromUnit(norm(pN), pT), qClip);
    st.leftQ = st.leftQ ? slerp(*st.leftQ, qT, k(12)) : qT;
    Q qL = *st.leftQ;
    Q rel_ = mul(qL, conj(lhRestQ));
    V fN = norm(applyQ(lhFingerRest, rel_));
    V Cc = mad(toV(drawn.P), tip, -(a.dims.b * 0.3));
    V tgt = mad(mad(Cc, fN, -0.083 * hs_), nb, -0.038 * hs_);
    if (sw) { if (!st.leftRel) st.leftRel = tgt - rootPos; tgt = *st.leftRel + rootPos; }
    else st.leftRel.reset();
    V relT = tgt - rootPos;
    st.leftTgt = st.leftTgt ? lerpV(*st.leftTgt, relT, k(10)) : relT;
    tgt = *st.leftTgt + rootPos;
    V poleL = mad(mad(right * -0.6, up, -1), fwd, -0.4);
    blendIK(1, st.leftIK, [&] { Torso T = torsoFrame(); armIK(1, tgt, poleL, dt, &qL, &T); });
    Q qOut = slerp(qClip, qL, st.leftIK);
    st.leftOut = st.leftOut ? slerp(*st.leftOut, qOut, k(22)) : qOut;
    setWorldQuat(B("hand.L"), *st.leftOut);
  }
  if (st.leftIK <= 0.02) { st.leftOut.reset(); st.leftTgt.reset(); }
  if (st.ballHand <= 0.02 && st.leftIK <= 0.02) {
    V poleC = mad(mad(right * -1, up, -0.6), fwd, -0.2);
    Torso T = torsoFrame();
    clearArm(1, poleC, dt, T);
  } else st.clrL = 0;
  // ---------- the head follows the ball
  int head = B("head");
  V hp = wpos(head), tb = ballPos - hp;
  double yawT = clamp(std::atan2(dot(tb, right), std::max(0.1, dot(tb, fwd))), -1.0, 1.0) * (1 - st.wReact) * (play ? 1 : 0.3) * (1 - wDive) * (1 - 0.6 * wSR);
  double pitchT = clamp(std::atan2(tb.y, std::hypot(tb.x, tb.z)), -0.45, 0.4) * (1 - st.wReact) * (play ? 1 : 0.3) * (1 - wDive);
  st.headYaw += (yawT - st.headYaw) * k(10); st.headPitch += (pitchT - st.headPitch) * k(10);
  rotWorld(head, up, -st.headYaw * 0.6);
  rotWorld(head, right, st.headPitch * 0.45);
  return drawn;
}

}  // namespace rig
