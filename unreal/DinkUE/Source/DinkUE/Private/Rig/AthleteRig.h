// Port of the browser game's AthleteRig (src/render/models.js): clip blending like THREE.AnimationMixer (locomotion,
// swings time-locked to the paddle's contact, dives, turn-and-run, reactions), then the procedural layer (lean,
// crouch with planted feet, the paddle hand on the hitbox paddle with lunges toward it, the support hand on the
// paddle, the head following the ball). Pure C++17 on PickleCore, in the browser's coordinates (metres, y up, you at
// +z); Unreal only reads the bones' world matrices. Checked against the JavaScript by Tools/rigtest (run.sh).
#pragma once
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>
#include "pickle/swing.h"
#include "RigMath.h"

namespace rig {

struct Track { int node; bool rot, step; std::vector<double> times, vals; };
struct Clip { std::string name; double dur; std::vector<Track> tracks; };
struct NodeRest { std::string name; int parent; V p; Q q; V s; };
struct RigData {
  std::vector<NodeRest> nodes;   // the glb's skeleton (Armature + 24 joints), parents first
  std::vector<Clip> clips;
  static std::shared_ptr<RigData> parse(const std::string& text);   // Tools/export_rig.py's format
};

struct Ctx { std::string state = "rally"; bool live = false; int server = -1; };   // state: Match.state or 'menu'
struct Pose3 { pickle::Frame F; double t = 0; };

class AthleteRig {
 public:
  explicit AthleteRig(std::shared_ptr<const RigData> data);
  double height = 1;   // look.height
  // returns the paddle pose to DRAW (the hand's grip of the paddle)
  pickle::Frame update(const pickle::Athlete& a, pickle::Frame pose, double t, const V& ballPos, double dt, bool backhand, const Ctx& ctx);
  void react(const std::string& kind) { st.react = kind; st.reactT = 0; }
  void splitStep() { if (st.speed < 2.5) st.split = 0.34; }
  int nodeCount() const { return (int)nd.size(); }
  const std::string& nodeName(int i) const { return nd[i].name; }
  int find(const std::string& name) const;
  M4 world(int i);   // the node's world matrix (game space)
  const M4& restWorld(int i) const { return restW[i]; }   // the same at the bind pose (root at the origin, scale 1)

 private:
  struct Node { std::string name; int parent; V p; Q q; V s; };
  std::shared_ptr<const RigData> D;
  std::vector<Node> nd;           // [0] = the root group (position / yaw / scale), then the glb nodes
  std::vector<M4> wm, restW; std::vector<char> wok;
  std::map<std::string, int> b;   // BONE_NAMES -> node index
  // mixer
  struct Action { int clip; std::vector<int> tracks; double w = 0, time = 0; bool enabled = false; };
  std::vector<Action> acts; std::map<std::string, int> act;
  struct Binding { int node; bool rot; V origP; Q origQ; double cw = 0; V accP[2]; Q accQ[2]; };
  int accu = 0;   // three's mixer alternates two accumulation buffers
  std::vector<Binding> binds; std::vector<std::vector<int>> trackBind;   // per clip, per track -> binding
  // rest measurements
  struct RestB { Q q; V p, wp; };
  std::map<std::string, RestB> rest; std::map<std::string, double> L;
  Q lhRestQ, gripCorr, gripLocalQ; V lhPalmRest, lhFingerRest, gripLocalP;
  double styleScale = 0.92;
  struct Arm { Q qLU, qLF, handQ; std::optional<V> perp, d; double tw = 0; };
  Arm arm[2];   // 0 = R, 1 = L
  struct LocoT { double idle = 0, ready = 0, run = 0, backpedal = 0, shuffle = 0, walk = 0, crossover = 0, crossover_l = 0, serve_wait = 0, side_run = 0, side_run_l = 0; } locoT;
  struct State {
    double speed = 0, fwd = 0, lat = 0, headYaw = 0, headPitch = 0, ik = 1, leftIK = 0, reactT = 0, wReact = 0, crouch = 0, gripRot = 0, split = 0, clrL = 0;
    std::string react, reactName, swRun;
    std::optional<pickle::Dive> dv;
    double srT = 0; int srDir = 0; bool srOn = false; int srSide = 0; double wSR = 0;
    std::optional<double> turnT, plantT, swT0, pvx, pvz, leftSide, leftPalmSgn; int plantSide = 0;
    bool leanInit = false; double leanF = 0, leanL = 0, ballHand = 0, reachLow = 0, diveLift = 0, reachLean = 0;
    std::optional<Q> leftQ, leftOut, visQ; std::optional<V> leftRel, leftTgt;
    V lunge, lungeV, leanVec;
  } st;

  void dirty() { std::fill(wok.begin(), wok.end(), 0); }
  V wpos(int i) { return mpos(world(i)); }
  Q wquat(int i) { Q q; decompose(world(i), nullptr, &q, nullptr); return q; }
  double wscale(int i) { V s; decompose(world(i), nullptr, nullptr, &s); return s.x; }
  int B(const std::string& n) const { return b.at(n); }
  void setWorldQuat(int bone, const Q& qw);
  void aim(int bone, int child, const V& target);
  V twoBone(int b1, int b2, int b3, double l1, double l2, const V& target, const V& pole);
  void rotWorld(int bone, const V& axis, double ang);
  struct Torso { V sp, up, lat, dep; double A, Bb, L, ws; double inside(const V& p) const; };
  Torso torsoFrame();
  static double twistAbout(const Q& qT, const Q& qNat, const V& axis);
  V armIK(int s, const V& Wt, const V& pole, double dt, const Q* qHand, const Torso* T);
  void clearArm(int s, const V& pole, double dt, const Torso& T);
  template <class F> void blendIK(int s, double w, F solve);
  void setW(const std::string& name, double w);
  double dur(const std::string& n) const;
  void runMixer();
  pickle::Frame handPaddlePose(const pickle::PaddleDims& d, double rot);
  V solveGrip(const pickle::Frame& vis, const pickle::PaddleDims& d, double dt, const V& fwd, const V& right, const V& up, bool lean);
};

double monoCubic(const std::vector<double>& xs, const std::vector<double>& ys, double x);

}  // namespace rig
