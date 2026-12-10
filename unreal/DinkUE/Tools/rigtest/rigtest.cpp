// Replays record_js.py's reference (the browser game's AthleteRig calls) through the C++ rig and compares the bones'
// world positions / axes and the drawn paddle. Build + run: Tools/rigtest/run.sh
#include <cstdio>
#include <fstream>
#include <iostream>
#include <map>
#include <sstream>
#include "../../Source/DinkUE/Private/Rig/AthleteRig.h"
using namespace pickle;
static const char* BN[] = {"root", "hips", "spine", "chest", "neck", "head", "clavicle.R", "upperarm.R", "forearm.R", "hand.R", "grip.R",
  "thigh.R", "shin.R", "foot.R", "toe.R", "clavicle.L", "upperarm.L", "forearm.L", "hand.L", "grip.L", "thigh.L", "shin.L", "foot.L", "toe.L"};
static const char* ST[] = {"menu", "serve", "serving", "rally", "point", "over", "drill"};
int main(int argc, char** argv) {
  std::ifstream rf(argv[1]); std::stringstream ss; ss << rf.rdbuf();
  auto D = rig::RigData::parse(ss.str());
  if (!D) { printf("bad rig data\n"); return 2; }
  std::ifstream in(argv[2]); std::string line;
  std::map<int, std::unique_ptr<rig::AthleteRig>> rigs;
  double worstP = 0, worstA = 0, worstPad = 0; int n = 0, firstBad = -1; std::string worstBone;
  while (std::getline(in, line)) {
    std::istringstream l(line); std::string k; int id; l >> k >> id;
    auto& R = rigs[id]; if (!R) R = std::make_unique<rig::AthleteRig>(D);
    if (k == "R") { std::string kind; l >> kind; R->react(kind); continue; }
    if (k == "S") { R->splitStep(); continue; }
    Athlete a; double h, stI, live, bh, swf, dvf;
    l >> h >> a.facing >> a.idx >> a.side >> a.vel.x >> a.vel.z >> a.pos.x >> a.pos.z >> a.prev.x >> a.prev.y >> a.prev.z >> a.alt >> a.dims.b >> a.dims.handle;
    l >> Clock.tickStart >> Clock.span;
    Frame pose; double t; rig::V ball; double dt; int srv;
    l >> pose.P.x >> pose.P.y >> pose.P.z >> pose.n.x >> pose.n.y >> pose.n.z >> pose.tip.x >> pose.tip.y >> pose.tip.z >> pose.xa.x >> pose.xa.y >> pose.xa.z >> t;
    l >> ball.x >> ball.y >> ball.z >> dt >> bh >> stI >> srv >> live >> swf;
    if (swf) {
      Swing s; int ty; l >> ty >> s.side >> s.C.x >> s.C.y >> s.C.z >> s.body0.x >> s.body0.y >> s.body0.z >> s.right.x >> s.right.y >> s.right.z >> s.t0 >> s.tc >> s.tEnd >> s.tw;
      s.type = Stroke(ty); a.swing = s;
    }
    l >> dvf;
    if (dvf) { Dive d{}; l >> d.ts >> d.tB >> d.tl >> d.tu >> d.tDone >> d.ux >> d.uz >> d.side; a.dive = d; }
    rig::Ctx ctx; ctx.state = stI >= 0 ? ST[int(stI)] : "?"; ctx.server = srv; ctx.live = live != 0;
    R->height = h;
    Frame o = R->update(a, pose, t, ball, dt, bh != 0, ctx);
    double ref[12]; for (double& x : ref) l >> x;
    double got[12] = {o.P.x, o.P.y, o.P.z, o.n.x, o.n.y, o.n.z, o.tip.x, o.tip.y, o.tip.z, o.xa.x, o.xa.y, o.xa.z};
    double pe = 0; for (int i = 0; i < 12; i++) pe = std::max(pe, std::abs(ref[i] - got[i]));
    worstPad = std::max(worstPad, pe);
    for (const char* bn : BN) {
      double m[16]; for (double& x : m) l >> x;
      rig::M4 w = R->world(R->find(bn));
      double ep = std::max({std::abs(m[12] - w.e[12]), std::abs(m[13] - w.e[13]), std::abs(m[14] - w.e[14])}), ea = 0;
      for (int i : {0, 1, 2, 4, 5, 6, 8, 9, 10}) ea = std::max(ea, std::abs(m[i] - w.e[i]));
      if (ep > worstP) { worstP = ep; worstBone = bn; }
      worstA = std::max(worstA, ea);
      if ((ep > 1e-4 || ea > 1e-3) && firstBad < 0) { firstBad = n; printf("first mismatch: update %d bone %s pos err %.3g axis err %.3g (state %s, swing %d, dive %d)\n", n, bn, ep, ea, ctx.state.c_str(), (int)swf, (int)dvf); }
    }
    n++;
  }
  printf("%d updates, worst bone pos err %.3g m (%s), worst axis err %.3g, worst paddle err %.3g\n", n, worstP, worstBone.c_str(), worstA, worstPad);
  bool ok = worstP < 1e-4 && worstA < 1e-3 && worstPad < 1e-3;
  printf(ok ? "PASS\n" : "FAIL\n");
  return ok ? 0 : 1;
}
