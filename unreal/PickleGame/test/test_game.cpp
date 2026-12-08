// Replays the cases written by test/js_reference.js through PickleGame and compares every value.
// Build + run:  unreal/PickleGame/test/run.sh
#include <cmath>
#include <cstdio>
#include <fstream>
#include <map>
#include <string>
#include "pickle/constants.h"
#include "pickle/game/camera.h"
#include "pickle/game/career.h"
#include "pickle/game/dynres.h"
#include "pickle/game/json.h"
#include "pickle/game/packs.h"
#include "pickle/game/profile.h"
#include "pickle/game/ranking.h"
#include "pickle/game/settings.h"
#include "pickle/game/survival.h"

using namespace pickle;

static int fails = 0, checks = 0;
static double worst = 0;
static std::map<std::string, int> perKind;

static bool near(double a, double b) {
  if (a == b) return true;
  double d = std::abs(a - b), m = std::max({1.0, std::abs(a), std::abs(b)});
  worst = std::max(worst, d / m);
  return d <= 1e-9 * m;
}
// deep compare: same types, same keys in the same order, numbers within 1e-9 (relative)
static bool same(const Json& a, const Json& b, std::string& where, const std::string& path = "") {
  if (a.type() != b.type()) { where = path + ": type " + a.dump() + " vs " + b.dump(); return false; }
  switch (a.type()) {
    case Json::T::Num: if (!near(a.d(), b.d())) { char buf[96]; std::snprintf(buf, sizeof buf, ": %.17g vs %.17g", a.d(), b.d()); where = path + buf; return false; } return true;
    case Json::T::Arr:
      if (a.size() != b.size()) { where = path + ": length " + std::to_string(a.size()) + " vs " + std::to_string(b.size()); return false; }
      for (size_t i = 0; i < a.size(); i++) if (!same(a[i], b[i], where, path + "[" + std::to_string(i) + "]")) return false;
      return true;
    case Json::T::Obj:
      if (a.keys() != b.keys()) { where = path + ": keys " + Json(a).dump().substr(0, 160) + " vs " + Json(b).dump().substr(0, 160); return false; }
      for (auto& k : a.keys()) if (!same(a[k], b[k], where, path + "." + k)) return false;
      return true;
    default: if (a != b) { where = path + ": " + a.dump() + " vs " + b.dump(); return false; } return true;
  }
}
static Json wire(const Json& v) { return v.isUndef() ? Json("__undefined__") : Json::parse(v.dump()); }   // what JSON.stringify keeps
static std::function<double()> mulberry(double seed) { auto r = std::make_shared<Rng>(); r->seed(uint32_t(seed)); return [r] { return r->next(); }; }

static Json run(const std::string& k, const Json& in) {
  if (k == "NUM") { Json o = Json::array(); for (auto& v : in.elems()) o.push(jsNumberToString(v.d())); return o; }
  if (k == "JSON") { bool ok; Json v = Json::parse(in.s(), &ok); return ok ? Json(v.dump()) : Json("PARSE FAILED"); }
  if (k == "JSONBAD") { for (auto& t : in.elems()) { bool ok; Json::parse(t.s(), &ok); if (ok) return Json("accepted " + t.s()); } return Json::null(); }
  if (k == "COERCE") {
    Json o = Json::array();
    for (auto& v : in.elems()) o.push(Json::array({v.toNumber(), v.toInt32(), v.truthy(), v.toString()}));
    return o;
  }
  if (k == "ASSIGN") { Json t = in[0]; assign(t, in[1]); return t; }
  // ranking.js
  if (k == "RANKREC") return rankedRecord(in);
  if (k == "APPLY") return applyMatchResult(in[0], in[1]);
  if (k == "STRENGTH") {
    Json r = rankedRecord(in);
    return Json::array({rankedStrength(in), inPlacement(in), placementEstimate(r["place"]), kFactor(r), getRank(r["elo"].toNumber()),
                        rankIndexOf(r["elo"].toNumber()), clampRank(in.truthy() ? in["rank"] : in)});
  }
  if (k == "KING") return getPickleKing(in);
  if (k == "SEASON") { std::string id = seasonId(in.d()); return Json::array({id, seasonName(id), seasonEnds(in.d())}); }
  if (k == "SEASONNAME") return seasonName(in.s());
  if (k == "SEASONRESET") return seasonReset(in);
  if (k == "MISC") return Json::array({rankPaddleOpen(in[0].s(), in[1]), rankedCpuDiff(in[2].d()), calcExpected(in[2].d(), 900), winValue(in[3].d(), in[4].d())});
  // packs.js
  if (k == "PACKRES") {
    Json o = Json::array();
    for (auto& s : in.elems()) { Json prof = s[0]; Json t = packOnRankedResult(prof, s[1].b(), s[2].toInt32(), s[3].b()); o.push(Json::array({t, prof})); }
    return o;
  }
  if (k == "ROLL") return rollPack(in[0].s(), in[1], mulberry(in[2].d()));
  if (k == "OPEN") {
    Json prof = in[0], opened = Json::array(); auto rng = mulberry(in[2].d());
    for (auto& t : in[1].elems()) opened.push(openPack(prof, t.s(), rng));
    return Json::array({opened, prof});
  }
  if (k == "PACKTIER") { Json o = Json::array(); for (auto& v : in.elems()) o.push(packTierOf(v.toInt32())); return o; }
  // dynres.js
  if (k == "DYNRES") {
    DynresState st = dynresNew(); Json o = Json::array();
    for (auto& f : in.elems()) {
      DynresFrame fr; fr.dt = f[0].d(); fr.workMs = f[1].d(); if (f[2].isNum()) fr.gpuMs = f[2].d();
      bool ch = dynresUpdate(st, fr);
      o.push(Json::array({ch, st.scale, st.refresh, st.hold, st.lastUp, st.overT, st.underT}));
    }
    return o;
  }
  // modes.js: Survival
  if (k == "SURV") {
    Json o = Json::array();
    for (int r = -1; r <= 26; r++) {
      std::string id = survivalDiff(r); const DiffLevel& d = diffById(id);
      o.push(Json::array({id, d.speed, d.react, d.mistime, d.mishit, d.miss, d.iq, d.dive, d.lunge, d.sigGain}));
    }
    return o;
  }
  // settings.js
  if (k == "SKIN") { Json o = Json::array(); for (auto& t : in.elems()) o.push(skinFromT(t.d())); return o; }
  if (k == "AILOOK") return aiLookFor(in[0].s(), in[1].s(), in[2].s());
  if (k == "LOAD") {
    std::string st = in[0].isStr() ? in[0].s() : "", pt = in[1].isStr() ? in[1].s() : "";
    Json S = loadSave(in[0].isStr() ? &st : nullptr, in[1].isStr() ? &pt : nullptr, mulberry(in[2].d()));
    return Json::array({S, saveTexts(S, "9.9.9").second});
  }
  // profile.js
  if (k == "LEVEL") { Json o = Json::array(); for (auto& v : in.elems()) o.push(levelJson(levelOf(v.d()))); return o; }
  if (k == "DEVHASH") { Json o = Json::array(); for (auto& v : in.elems()) o.push(devHash(v.s())); return o; }
  if (k == "TITLES") {
    Json opens = Json::array(), names = Json::array();
    std::vector<std::string> ids; for (auto& t : TITLES) ids.push_back(t.id); ids.push_back("nope"); ids.push_back("");
    for (auto& id : ids) { opens.push(titleOpen(id, in[0], in[1], false)); names.push(titleName(id)); }
    return Json::array({opens, names, packColors(in[0], true), packColors(in[0], false)});
  }
  if (k == "MATCHEND") {
    Json prof = in[0], o = Json::array();
    for (auto& st : in[1].elems()) { Json r = profileMatchEnd(prof, st[0].b(), st[1], st[2].s(), st[3].s()); o.push(Json::array({r, prof})); }
    return o;
  }
  if (k == "STATSADD") { Json prof = in[0]; const Json& a = in[1]; profileStatsAdd(prof, a[0].b(), a[1], a[2], a[3], a[4]); return prof; }
  // career.js
  if (k == "CAREERQ") {
    Json q = Json::array();
    for (int t = 0; t < int(TOURS.size()); t++) {
      Json won = Json::array(); for (int i = 0; i < int(TOURS[t].matches.size()); i++) won.push(careerWon(in, t, i));
      q.push(Json::array({tourDone(in, t), tourOpen(in, t), tourNext(in, t), won}));
    }
    auto cols = [&](const char* key) { Json a = Json::array(); for (auto& c : careerColors(in, key)) a.push(c); return a; };
    return Json::array({q, cols("paddle"), cols("cloth")});
  }
  if (k == "CAREEROPTS") return careerOpts(in[0].toInt32(), in[1].toInt32(), in[2].s(), in[3].s());
  if (k == "CAREEREND") {
    Json career = in[0], o = Json::array();
    for (auto& st : in[1].elems()) { Json r = careerMatchEnd(career, st[0], st[1].b()); o.push(Json::array({r, career})); }
    return o;
  }
  // fx.js / replay.js: the camera director
  if (k == "CAMERA") {
    auto rnd = mulberry(in[0].d()); const Json& cfg = in[1]; CamState st; Json o = Json::array();
    for (auto& f : in[2].elems()) {
      CamInput ci; ci.side = cfg["side"].toInt32(); ci.camDist = cfg["camDist"].d(); ci.splitScreen = cfg["split"].b();
      for (auto& i : cfg["idxs"].elems()) ci.idxs.push_back(i.toInt32());
      for (auto& i : cfg["local"].elems()) ci.localIdxs.push_back(i.toInt32());
      for (auto& p : f["pl"].elems()) ci.players.push_back({p[0].d(), p[1].d(), p[2].d(), p[3].toInt32(), p[4].d()});
      if (f["intro"].isArr()) { ci.intro = true; ci.introIdx = f["intro"][0].toInt32(); ci.introT = f["intro"][1].d(); }
      if (f["finale"].isNum()) { ci.finale = true; ci.finaleWinner = f["finale"].toInt32(); }
      ci.cine = f["cine"].s() != "off"; ci.rallyCam = f["rallyCam"].s() != "off";
      ci.rally = f["state"].s() == "rally"; ci.shots = f["shots"].toInt32(); ci.shake = f["shake"].d();
      if (f["replay"].isArr()) { ci.replay = true; ci.replayT = f["replay"][0].d(); ci.ball = V3(f["replay"][1].d(), f["replay"][2].d(), f["replay"][3].d()); }
      CamShot c = directCamera(st, ci, f["dt"].d(), rnd);
      o.push(Json::array({c.pos.x, c.pos.y, c.pos.z, c.look.x, c.look.y, c.look.z, c.fov}));
    }
    return o;
  }
  return Json("unknown case kind " + k);
}

int main(int argc, char** argv) {
  if (argc < 2) { std::printf("usage: test_game <reference file>\n"); return 2; }
  std::ifstream in(argv[1]); std::string ln; int lineNo = 0;
  while (std::getline(in, ln)) {
    lineNo++;
    bool ok; Json c = Json::parse(ln, &ok);
    if (!ok) { std::printf("FAIL line %d: unreadable reference line\n", lineNo); fails++; continue; }
    const std::string k = c["k"].s();
    Json got = wire(run(k, c["in"])); std::string where;
    checks++; perKind[k]++;
    if (!same(got, c["out"], where)) { if (fails++ < 12) std::printf("FAIL line %d %s%s\n", lineNo, k.c_str(), where.c_str()); }
  }
  std::printf("cases:"); for (auto& [k, n] : perKind) std::printf(" %s %d", k.c_str(), n); std::printf("\n");
  std::printf("%d / %d cases match (largest relative difference %.2g)\n", checks - fails, checks, worst);
  return fails ? 1 : 0;
}
