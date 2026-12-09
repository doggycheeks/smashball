// Replays the cases written by test/js_reference.js through PickleGame and compares every value.
// Build + run:  unreal/PickleGame/test/run.sh
#include <cmath>
#include <cstdlib>
#include <cstdio>
#include <fstream>
#include <map>
#include <set>
#include <string>
#include "pickle/constants.h"
#include "pickle/game/camera.h"
#include "pickle/game/career.h"
#include "pickle/game/audio.h"
#include "pickle/game/dynres.h"
#include "pickle/game/aura.h"
#include "pickle/game/hud.h"
#include "pickle/game/json.h"
#include "pickle/game/lobby.h"
#include "pickle/game/matchflow.h"
#include "pickle/game/modes_flow.h"
#include "pickle/game/netproto.h"
#include "pickle/game/packs.h"
#include "pickle/game/shop.h"
#include "pickle/game/profile.h"
#include "pickle/game/ranking.h"
#include "pickle/game/replay.h"
#include "pickle/game/input.h"
#include "pickle/game/settings.h"
#include "pickle/game/setup.h"
#include "pickle/game/spectate.h"
#include "pickle/game/survival.h"
#include "pickle/game/tour.h"
#include "pickle/game/tutorial.h"
#include "pickle/physics.h"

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

static std::vector<std::vector<Json>>& netStreams() { static std::vector<std::vector<Json>> v; return v; }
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
  // shop.js (v2.25)
  if (k == "COINS") return coinsForMatch(in);
  if (k == "COINS0") return Json::array({coinsForMatch(Json::null()), coinsForMatch(Json()), coinsForMatch(Json::object())});
  if (k == "DEALS") return dailyDeals(in[0].s(), in[1]);
  if (k == "PRICE") {
    Json o = Json::array();
    for (auto& id : in.elems()) o.push(Json::array({shopPrice(id.s(), Json::array()), shopPrice(id.s(), Json::array({id})), shopPrice(id.s(), Json("notArray")), shopPrice(id.s(), Json::null())}));
    return o;
  }
  if (k == "SHOPFLOW") {
    Json prof = in[0], o = Json::array();
    for (auto& st : in[1].elems()) {
      const std::string op = st[0].s(), day = st[1].s(); Json res = Json::null();
      if (op == "daily") res = claimDaily(prof, day);
      else if (op == "starter") res = coinStarter(prof);
      else if (op == "deals") res = shopDeals(prof, day);
      else if (op == "add") addCoins(prof, st[2]);
      else res = buyItem(prof, st[2].s(), day);
      o.push(Json::array({res, prof}));
    }
    return o;
  }
  if (k == "AHEAD") return profAhead(in[0], in[1]);
  if (k == "COININPUT") return coinsMatchInput(in[0], in[1], in[2], in[3], in[4], in[5], in[6], in[7]);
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
  // aura.js (v2.25)
  if (k == "AURA") {
    static const char* ST[] = {"serve", "serving", "rally", "point", "over", "drill", "menu", ""};
    Json lows = Json::array(); for (auto* x : ST) lows.push(auraLowState(x)); lows.push(auraLowState(""));   // (null = no state)
    Json ids = Json::array(); for (auto& id : AURA_IDS) ids.push(id);
    std::optional<double> H; if (in[0].isNum()) H = in[0].d();
    Json res = Json::array();
    for (auto& s : in[1].elems()) { double h = auraStep(H, s[0].isStr() ? s[0].s() : std::string(), s[1].d()); H = h; res.push(h); }
    return Json::array({AURA_LOW, AURA_HIGH, AURA_EASE, AURA_R, ids, lows, res});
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
  // main.js: the match flow over a whole seeded match
  if (k == "FLOW") {
    static const std::map<std::string, std::string> none;
    Cfg cfg; cfg.diff = in[1]["diff"].s(); cfg.target = in[1]["target"].toInt32(); cfg.bestOf = in[1]["bestOf"].toInt32();
    std::vector<Look> looks;
    for (auto& l : in[2].elems()) { Look L; L.paddleShape = l[0].s(); L.height = l[1].d(); L.sig = l[2].s(); looks.push_back(L); }
    const Json& G = in[5];
    FlowGame g; g.mode = G["mode"].s(); g.kind = G["kind"].s(); g.names.clear();
    for (auto& v : G["names"].elems()) g.names.push_back(v.s());
    for (auto& v : G["pnames"].elems()) g.pnames.push_back(v.s());
    g.local.clear(); for (auto& v : G["local"].elems()) g.local.push_back(v.toInt32());
    g.localSide = G["localSide"].toInt32(); g.looks = in[3].elems();
    for (auto& v : in[4].elems()) g.ctrl.push_back(v.s());
    g.lobby = G["lobby"].b(); g.lobbyAuto = G["lobbyAuto"].b(); g.lobbyHost = G["lobbyHost"].b(); g.lobbyElos = G["lobbyElos"];
    if (G["peerElo"].isNum()) g.peerElo = G["peerElo"].d();
    for (auto& v : G["peopleElo"].elems()) g.peopleElo.push_back(v.isNum() ? std::optional<double>(v.d()) : std::nullopt);
    g.humans = G["humans"];
    g.career = G["career"]; g.hacked = G["hacked"].b(); g.modeId = G["modeId"].s(); g.accountName = G["accountName"].s(); g.shake = G["shake"].b();
    g.today = in[7].s(); g.nowMs = in[8].d();
    std::string saveText = in[6].dump();
    Json S = loadSave(&saveText, nullptr, [] { return 0.5; });
    rng().seed(uint32_t(in[0].d()));
    setArenaColliders({});
    simInit(cfg, looks, std::vector<std::string>(looks.size(), "ai"));
    for (auto& a : Sim.players) a.sig = 0.98;
    MatchFlow F(g);
    Json intros = Json::array(); std::string lastClip;
    auto card = [&](const IntroCard& c) { intros.push(Json::array({c.kick, c.name, c.title, c.dev, c.meta, c.phrase, c.clip})); };
    if (auto c = F.introStart(S)) card(*c);
    for (int i = 0; i < 12 && F.intro; i++) if (auto c = F.introUpdate(0.7, S)) card(*c);
    Json callouts = Json::array(), reacts = Json::array(), emotes = Json::array(), winFx = Json::array(), trail = Json::array(), res = Json::null();
    int splits = 0, pops = 0, record = 0; long ticks = 0;
    while (Match.state != MState::Over && ticks < 120 * 900) {
      simTick(); ticks++;
      if (Sim.events.empty()) continue;
      FlowOut o = F.handle(Sim.events, S); Sim.events.clear();
      for (auto& c : o.callouts) callouts.push(Json::array({c.text, c.sub, c.kind}));
      for (auto& r : o.reacts) reacts.push(Json::array({r.first, r.second}));
      for (auto& r : o.emotes) emotes.push(Json::array({r.first, r.second}));
      for (auto& r : o.winFx) winFx.push(Json::array({r.first, r.second}));
      for (int i : o.trailFrom) trail.push(i);
      splits += int(o.splitSteps.size()); pops += int(o.hitPopups.size());
      if (o.results) {
        const Results& r = *o.results; std::string stats = F.g.names[0] + F.g.names[1], prog;
        for (auto& row : r.rows) for (auto& c : row) stats += c;
        for (auto& p : r.prog) prog += p;
        res = Json::array({r.title, r.score, stats, r.sub, prog, r.rematch, r.rematchDisabled, r.rematchHidden, r.lost});
        record += r.recordMatch;
      }
    }
    const MatchStats& st = F.stats; const MyStats& my = F.my;
    Json stJ = Json::obj({{"rallies", st.rallies}, {"longest", st.longest}, {"hits", Json::array({st.hits[0], st.hits[1]})},
      {"perfect", Json::array({st.perfect[0], st.perfect[1]})}, {"best", Json::array({st.best[0], st.best[1]})},
      {"faults", Json::array({st.faults[0], st.faults[1]})}, {"winners", Json::array({st.winners[0], st.winners[1]})}});
    Json myJ = Json::obj({{"hits", my.hits}, {"perfect", my.perfect}, {"best", my.best}, {"won", my.won}, {"lost", my.lost}, {"longest", my.longest}});
    Json fxJ = Json::array({F.fx.shake, F.fx.slowmo, F.fx.matchPoint, F.fx.finale ? Json(F.fx.finaleWinner) : Json::null()});
    return Json::array({double(ticks), intros, callouts, reacts, emotes, winFx, splits, trail, pops, stJ, myJ, fxJ, res, record, S["prof"], S["career"]});
  }
  // main.js startMatch's decisions (+ weather.js weatherPick)
  if (k == "SETUP") {
    auto rnd = mulberry(uint32_t(in[5].d()));
    const Json& net = in[4];
    MatchSetup m = matchSetup(in[0].s(), in[1], in[2], in[3].s(), AI_NAMES, rnd, net["peerName"].s(), net["peerLook"], net["ranked"].b());
    const FlowGame& g = m.game;
    auto strs = [](const std::vector<std::string>& v) { Json a = Json::array(); for (auto& x : v) a.push(x.empty() ? Json::null() : Json(x)); return a; };
    Json looks = Json::array(); for (auto& l : g.looks) looks.push(l);
    Json local = Json::array(); for (int i : g.local) local.push(i);
    return Json::array({m.cfg, m.mapId, looks, strs(g.ctrl), Json::array({g.kind, g.lobby, g.lobbyElos, local, g.localSide, strs(g.names),
      g.pnames.empty() ? Json::null() : strs(g.pnames), g.modeId.empty() ? Json::null() : Json(g.modeId), m.mapId})});
  }
  // main.js controls: charge, swing modifiers, movement, aim
  if (k == "INPUT") {
    int np = in[0].toInt32(); const Json& S2 = in[2];
    rng().seed(uint32_t(in[1].d())); setArenaColliders({});
    Cfg cfg; cfg.diff = "medium"; cfg.target = 11; cfg.bestOf = 1;
    std::vector<Look> looks(np); for (auto& L : looks) { L.paddleShape = "round"; L.height = 1; L.sig = "super"; }
    simInit(cfg, looks, std::vector<std::string>(np, "ai"));
    ChargeSlots C; Json outs = Json::array();
    auto xz = [](XZ a) { return Json::obj({{"x", a.x}, {"z", a.z}}); };
    for (auto& st : in[3].elems()) {
      const std::string sn = st["state"].s();
      Match.state = sn == "serve" ? MState::Serve : sn == "serving" ? MState::Serving : sn == "rally" ? MState::Rally : MState::Point;
      Match.serverIdx = st["serverIdx"].toInt32(); Match.serverX = st["serverX"].d();
      for (int i = 0; i < np; i++) { Sim.players[i].pos.x = st["pl"][i][0].d(); Sim.players[i].pos.z = st["pl"][i][1].d(); }
      double t = st["t"].d(); const std::string op = st["op"].s(), mode = st["mode"].s();
      int slot = st["slot"].toInt32(), idx = st["idx"].toInt32();
      const Json& keys = st["keys"];
      auto down = [&](const std::string& c) { return keys[c].b(); };
      Json out;
      if (op == "start") {
        ChargeGate gate; gate.paused = st["paused"].b(); gate.intro = st["intro"].b();
        chargeStart(C, slot, idx, st["power"].b(), gate, t);
        const auto& c = C.slot[slot]; out = c ? Json::array({c->t0, c->power, c->serve}) : Json::null();
      } else if (op == "release") {
        out = Json::array({false, Json::null()});
        if (auto r = chargeRelease(C, slot, st["t2"].d())) {
          Held h = heldMods(S2, mode == "local", slot, r->power, down);
          Mods m = swingMods(r->power, h.power, h.curve, r->charge);
          out = Json::array({true, Json::obj({{"power", m.power}, {"curve", m.curve}, {"charge", *m.charge}})});
        }
      } else if (op == "aim") {
        int side = Sim.players[idx].side; double r = st["r"].d(), f = st["f"].d();
        XZ a{st["aimIn"]["x"].d(), st["aimIn"]["z"].d()};
        out = Json::array({xz(keyAim(side, r, f)), xz(aimFor(idx, a)), xz(aimFor(idx, keyAim(side, r, f)))});
      } else {
        double r = st["r"].d(), f = st["f"].d(); Move a = toWorld(0, r, f), b = toWorld(1, r, f);
        out = Json::array({Json::obj({{"mx", a.mx}, {"mz", a.mz}}), Json::obj({{"mx", b.mx}, {"mz", b.mz}})});
      }
      outs.push(out);
    }
    return Json::array({outs, binds(S2, 0), binds(S2, 1)});
  }
  // net.js: the host's snapshots + the events it sends, every 4 ticks of a seeded AI match
  if (k == "HOSTNET") {
    static const auto sortKeys = [](const Json& v, const auto& self) -> Json {
      if (v.isArr()) { Json a = Json::array(); for (auto& x : v.elems()) a.push(self(x, self)); return a; }
      if (!v.isObj()) return v;
      std::vector<std::string> ks = v.keys(); std::sort(ks.begin(), ks.end());
      Json o = Json::object(); for (auto& kk : ks) if (!v[kk].isUndef()) o.set(kk, self(v[kk], self)); return o;
    };
    int np = in[1].toInt32(); double slowmo = in[2].d();
    Cfg cfg; cfg.diff = in[3].s(); cfg.target = 5; cfg.bestOf = 1;
    std::vector<Look> looks; for (auto& l : in[4].elems()) { Look L; L.paddleShape = l[0].s(); L.height = l[1].d(); L.sig = l[2].s(); looks.push_back(L); }
    rng().seed(uint32_t(in[0].d())); setArenaColliders({});
    simInit(cfg, looks, std::vector<std::string>(np, "ai"));
    for (auto& a : Sim.players) a.sig = 0.98;
    Json out = Json::array(); std::vector<Json> evs, snaps;
    for (int t = 0; t < 120 * 25 && Match.state != MState::Over; t++) {
      simTick(); for (auto& e : Sim.events) evs.push_back(eventJson(e)); Sim.events.clear();
      if (t % 4 == 3) { Json sn = snapshotObj(slowmo); snaps.push_back(sn); out.push(Json::array({sn, sortKeys(evFilter(evs), sortKeys)})); evs.clear(); }
    }
    netStreams().push_back(snaps);
    return out;
  }
  // net.js: a guest's messages arriving at the host
  if (k == "HOSTIN") {
    int np = in[0].toInt32(); std::vector<Look> looks(np); std::vector<std::string> ctrl;
    for (int i = 0; i < np; i++) ctrl.push_back(i % 2 ? "remote" : "ai");
    Cfg cfg; simInit(cfg, looks, ctrl); Sim.gen = in[1].toInt32(); bool waiting = in[2].b();
    auto xz = [](XZ a) { return Json::obj({{"x", a.x}, {"z", a.z}}); };
    Json res = Json::array();
    std::vector<bool> fromMsg(np, false);   // (a swing message's mods carry charge: null; NO_MODS has none)
    for (auto& mm : in[3].elems()) {
      const Json& m = mm[0]; int ix = mm[1].toInt32(); Sim.t = mm[2].d(); hostInput(m, ix, waiting);
      if (m["k"].toString() == "sw" && !waiting && ctrl[ix] == "remote") fromMsg[ix] = m["mods"].truthy();
      Json ins = Json::array();
      for (auto& i : Sim.inputs) {
        Json mods = Json::null();
        if (i.swingMods) {
          mods = Json::obj({{"power", i.swingMods->power}, {"curve", i.swingMods->curve}});
          if (i.swingMods->charge) mods.set("charge", *i.swingMods->charge); else if (fromMsg[size_t(&i - &Sim.inputs[0])]) mods.set("charge", Json::null());
        }
        ins.push(Json::array({i.mx, i.mz, xz(i.aim), i.pos ? xz(*i.pos) : Json::null(), i.pos ? xz(i.vel) : Json::null(), i.posT ? Json(*i.posT) : Json::null(),
          i.swing, i.swingT ? Json(*i.swingT) : Json::null(), mods, i.arm, i.emote ? Json(*i.emote) : Json::null()}));
      }
      Json lags = Json::array(); for (auto& v : Sim.lagOf) lags.push(v ? Json(*v) : Json::null());
      res.push(ins); res.push(Json::array({Sim.remoteLag, lags}));
    }
    return res;
  }
  // main.js guestFrame: a guest / spectator drawing a recorded stream that arrives unevenly
  if (k == "GUESTNET") {
    const std::vector<Json>& stream = netStreams().at(size_t(in[0].toInt32()));
    int np = in[1].toInt32(); bool watching = in[5].b();
    std::vector<Look> looks(np); simInit(Cfg{}, looks, std::vector<std::string>(np, "remote"));
    NetLink N; N.via = in[2].s(); N.rtt = in[3].d(); if (!in[4].isNullish()) N.myIdx = in[4].toInt32();
    const Json& arr = in[6]; double acc = 0; long tickCount = 0; Json frames = Json::array();
    int f = 0;
    for (auto& fr : in[7].elems()) {
      double dt = fr[0].d(), now = fr[1].d();
      for (auto& ai : fr[2].elems()) guestSnapshot(N, stream.at(size_t(arr[ai.toInt32()][1].toInt32())), now);
      const int mi = N.myIdx ? *N.myIdx : 1; Input& inp = Sim.inputs[mi];
      if (!watching) { inp.mx = fr[3][0].d(); inp.mz = fr[3][1].d(); inp.aim = {fr[3][2]["x"].d(), fr[3][2]["z"].d()}; }
      GuestFrame G = guestFrame(N, now, dt, watching, acc, tickCount);
      std::vector<Json> sent = G.send;
      if (fr[4].b()) { Mods md; md.power = true; md.curve = 1; md.charge = 0.6; sent.push_back(guestSwingMsg(N, now, md)); }
      if (f % 3 == 0 || !sent.empty()) {
        Json pl = Json::array();
        for (auto& a : Sim.players) pl.push(Json::array({a.pos.x, a.pos.z, a.prev.x, a.prev.z, a.prev.y, a.vel.x, a.sig,
          a.swing ? Json(a.swing->tc) : Json::null(), a.dive ? Json(a.dive->ts) : Json::null(), a.frozen}));
        Json sj = Json::array(); for (auto& m : sent) sj.push(m);
        frames.push(Json::array({f, Sim.t, Json::array({Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z, Sim.ball.v.x, Sim.ball.w.y}), stateName(Match.state),
          Json::array({Match.score[0], Match.score[1]}), Match.serverIdx, pl, Clock.tickStart, Clock.span, Json::array({acc, double(tickCount)}), sj}));
      }
      f++;
    }
    return Json::array({frames, N.jit});
  }
  // replay.js: record a seeded match, open replays between points (keys, speeds), close them, play on
  if (k == "REPLAY") {
    int np = in[1].toInt32(); Cfg cfg; cfg.diff = in[2].s(); cfg.target = 4; cfg.bestOf = 1;
    std::vector<Look> looks; for (auto& l : in[3].elems()) { Look L; L.paddleShape = l[0].s(); L.height = l[1].d(); L.sig = l[2].s(); looks.push_back(L); }
    std::vector<std::string> names; for (auto& v : in[5].elems()) names.push_back(v.s());
    rng().seed(uint32_t(in[0].d())); setArenaColliders({});
    simInit(cfg, looks, std::vector<std::string>(np, "ai"));
    for (auto& a : Sim.players) a.sig = 0.98;
    Replays Rp; Rp.reset();
    Json out = Json::array(); int shown = 0; long ticks = 0;
    while (Match.state != MState::Over && ticks < 120 * 300) {
      simTick(); ticks++;
      for (auto& e : Sim.events) Rp.onEvent(eventJson(e), names);
      Sim.events.clear();
      Rp.tick("single", nullptr, 1, names);
      if (shown < 3 && Match.state == MState::Serve && Rp.canNow("single", true) && Rp.last->snaps.size() > 30) {
        const Json& P = in[4][shown++];
        Json rec = Json::array({double(ticks), double(Rp.last->snaps.size()), Rp.last->end});
        rec.push(Rp.start(false, names));
        int frames = P["frames"].toInt32();
        for (int f = 0; f < frames; f++) {
          std::string key = P["keys"][f].s();
          if (!key.empty()) Rp.key(key);
          Rp.frame(P["dts"][f].d());
          if (f % 7 == 0) {
            Json pl = Json::array();
            for (auto& a : Sim.players) pl.push(Json::array({a.pos.x, a.pos.z, a.prev.x, a.prev.y, a.sig, a.swing ? Json(a.swing->tc) : Json::null(), a.dive ? Json(a.dive->ts) : Json::null()}));
            rec.push(Json::array({Rp.on->t, Rp.on->speed, Sim.ball.p.x, Sim.ball.p.y, Sim.ball.p.z, Sim.ball.v.z, pl, Clock.tickStart, Clock.span}));
          }
        }
        Rp.key("KeyT");
        Json pl = Json::array(); for (auto& a : Sim.players) pl.push(Json::array({a.pos.x, a.vel.z}));
        rec.push(Json::array({Rp.on.has_value(), Sim.t, Sim.ball.p.x, Sim.ball.v.y, pl}));
        out.push(rec);
      }
    }
    return Json::array({out, double(ticks), Json::array({Match.score[0], Match.score[1]}), double(Rp.cur.size()), Rp.last ? double(Rp.last->snaps.size()) : -1.0, Rp.tailUntil, Rp.lastRec});
  }
  // src/ui/modes.js: whole seeded matches in a mode
  if (k == "MODEFLOW") {
    const std::string modeId = in[1].isStr() ? in[1].s() : ""; int np = in[2].toInt32(), round = in[3].toInt32();
    FlowGame g; g.mode = in[4].s(); g.modeId = modeId; g.names.clear();
    for (auto& v : in[7].elems()) g.names.push_back(v.s());
    g.pnames = g.names; g.local = g.mode == "local" ? (np == 4 ? std::vector<int>{0, 2} : std::vector<int>{0, 1}) : std::vector<int>{0};
    Json S = in[8];
    Modes M;
    const Json& c = in[5]; Cfg cfg; cfg.diff = c["diff"].s(); cfg.target = c["target"].toInt32(); cfg.bestOf = 1;
    cfg.koc = c["koc"].truthy(); cfg.rally = c["rally"].truthy(); cfg.mini = c["mini"].truthy(); cfg.winBy = c["winBy"].toInt32();
    if (modeId == "koc") M.kocStart(S, {});
    if (modeId == "survival") M.survStart(round);
    std::vector<Look> looks; for (auto& l : in[6].elems()) { Look L; L.paddleShape = l[0].s(); L.height = l[1].d(); L.sig = l[2].s(); looks.push_back(L); }
    rng().seed(uint32_t(in[0].d())); setArenaColliders({});
    simInit(cfg, looks, std::vector<std::string>(np, "ai"));
    for (auto& a : Sim.players) a.sig = 0.98;
    auto strs = [](const std::vector<std::string>& v) { Json a = Json::array(); for (auto& x : v) a.push(x); return a; };
    auto hintJ = [](const Hint& h) { return Json::array({"hint", h.html, h.secs}); };
    Json log0 = Json::array(); for (auto& h : M.onStart(g)) log0.push(hintJ(h));
    Json out = Json::array({Json::array({strs(g.names), strs(g.pnames), log0})});
    long ticks = 0;
    while (Match.state != MState::Over && ticks < 120 * 240) {
      simTick(); ticks++;
      for (auto& e : Sim.events) {
        ModesOut o = M.onEvent(eventJson(e), g);
        Json now = Json::array(), fired = Json::array();
        for (auto& h : o.hints) now.push(hintJ(h));
        if (o.replayHint) { Json l = Json::array(); if (Match.state != MState::Rally) l.push(Json::array({"hint", "Press <kbd>T</kbd> between points for an instant replay", 3})); fired.push(Json::array({400, l})); }
        for (auto& lc : o.later) {
          Json l = Json::array();
          if (!lc.text.empty() && M.koc && M.koc->n == lc.kocN) l.push(Json::array({"msg", lc.text, lc.sub, lc.kind}));
          fired.push(Json::array({lc.delay * 1000, l}));
        }
        if (now.size() || fired.size()) out.push(Json::array({double(ticks), e.type, now, fired, strs(g.names), Sim.players[1].dims.a}));
      }
      Sim.events.clear();
    }
    const bool won = Match.pendingWinner == 0;
    ModeResults r = M.gameOver(g, won, S, false);
    M.mvpStart(g, 0, random01);
    auto opt = [](const std::optional<std::string>& v) { return v ? Json(*v) : Json::null(); };
    Json ps = Json::array(); for (auto& p : M.pstats) ps.push(Json::obj({{"hits", p.hits}, {"winners", p.winners}, {"errors", p.errors}, {"sweet", p.sweet}}));
    out.push(Json::array({"over", double(ticks), Json::array({Match.score[0], Match.score[1]}), Json::array({opt(r.title), opt(r.sub), opt(r.rematch), r.showReplay ? "" : "none"}),
      S["prof"]["kocBest"], S["prof"]["survBest"], M.koc ? Json::array({M.koc->n, M.koc->beaten}) : Json::null(), M.mvpScore(0), ps}));
    auto again = M.rematch(g, S, {});
    out.push(Json::array({again.has_value(), again ? Json::array({Json::array({"start", "single", *again})}) : Json::array()}));
    return out;
  }
  // the MVP vote
  if (k == "MVP") {
    FlowGame g; g.mode = in[0].s(); int np = in[1].toInt32();
    std::vector<std::string> ctrl; for (auto& v : in[2].elems()) ctrl.push_back(v.s());
    g.local.clear(); for (auto& v : in[3].elems()) g.local.push_back(v.toInt32());
    simInit(Cfg{}, std::vector<Look>(np), ctrl);
    Modes M; for (auto& p : in[4].elems()) M.pstats.push_back(PStat{p["hits"].toInt32(), p["winners"].toInt32(), p["errors"].toInt32(), p["sweet"].toInt32()});
    Json S = Json::obj({{"prof", Json::obj({{"mvps", in[7]}})}});
    auto rnd = mulberry(uint32_t(in[5].d())); double now = 1000;
    auto mvpJ = [&]() -> Json {
      if (!M.mvp) return Json::null();
      const Mvp& V = *M.mvp; Json votes = Json::array(); for (auto& [a, b] : V.votes) votes.push(Json::array({a, b}));
      Json tally = Json::null(); if (V.done) { tally = Json::array(); for (int x : V.tally) tally.push(x); }
      return Json::obj({{"votes", votes}, {"mine", V.mine ? Json(*V.mine) : Json::null()}, {"done", V.done}, {"online", V.online}, {"end", V.end},
        {"win", V.done ? Json(V.win) : Json::null()}, {"tally", tally}});
    };
    M.mvpStart(g, now, rnd);
    Json res = Json::array({mvpJ()});
    for (auto& op : in[6].elems()) {
      const std::string kk = op[0].s(); std::vector<Json> sends;
      if (kk == "vote") sends = M.mvpVote(op[1].toInt32(), g, S);
      else if (kk == "mvpv" || kk == "mvp") sends = M.mvpNet(op[1], g, S);
      else { now += kk == "late" ? 16000 : op[1].d(); sends = M.mvpTick(g, now, S); }
      Json sj = Json::array(); for (auto& m : sends) sj.push(m);
      res.push(Json::array({mvpJ(), sj}));
    }
    return Json::array({res, S["prof"]["mvps"]});
  }
  // Target Practice
  if (k == "TARGET") {
    Json S = Json::obj({{"prof", Json::obj({{"targetBest", in[1]}})}});
    auto rnd = mulberry(uint32_t(in[0].d()));
    TargetGame T; T.start(rnd);
    auto snap = [&]() {
      Json l = Json::array(); for (auto& t : T.list) l.push(Json::array({t.r, t.pts, t.x, t.z, t.pop}));
      return Json::array({T.on, T.over, T.score, T.combo, T.left, T.hits, T.shots, l, T.feedback});
    };
    Json res = Json::array({snap()});
    for (auto& op : in[2].elems()) {
      const std::string kk = op[0].s();
      if (kk == "tick") T.update(op[1].d(), S);
      else if (kk == "miss") T.onMiss();
      else { Call c; bool has = op[1].truthy(); if (has) { c.x = op[1]["x"].d(); c.z = op[1]["z"].d(); } T.onIn(c, has, rnd); }
      res.push(snap());
    }
    return Json::array({res, S["prof"]["targetBest"]});
  }
  // the tutorial + free practice, played by a scripted player (js_reference.js tutBot)
  if (k == "TUTORIAL") {
    const double seed = in[0].d(); const bool isFree = in[1].isStr(); const std::string freeKind = isFree ? in[1].s() : ""; const int secs = in[3].toInt32();
    Json S = Json::obj({{"tutDone", false}, {"prof", Json::obj({{"targetBest", in[2]}})}, {"ballColor", "#f4d35e"}});
    auto rb = mulberry(seed + 1);
    auto R1 = [&](double x, double y) { return x + rb() * (y - x); }; auto ch = [&](double p) { return rb() < p; };
    rng().seed(uint32_t(seed)); setArenaColliders({});
    Cfg cfg; cfg.diff = "medium"; cfg.target = 11; cfg.bestOf = 1; cfg.tutorial = true;
    Look L0; L0.paddleShape = "round"; L0.height = 1; L0.sig = "super";
    simInit(cfg, {L0, Look{}}, {"human", "machine"});
    Sim.events.clear();
    Tutorial T;
    if (isFree) T.startFree(freeKind, S, random01); else T.start(S, random01);
    struct Plan { double lead; bool skip; int wait; XZ aim; Mods mods; };
    bool armed = true; std::optional<Plan> plan;
    Json out = Json::array(); std::vector<long> timers;
    std::optional<std::string> lastFb; int lastStep = -1, answered = 0; long stepT = 0, answerAt = -1; int presses = 0;
    for (long tick = 0; tick < 120L * secs; tick++) {
      for (int i = int(timers.size()) - 1; i >= 0; i--) if (tick >= timers[size_t(i)]) { timers.erase(timers.begin() + i); T.quizNext(random01); }
      const TutStep* st = T.free ? nullptr : &tutSteps()[size_t(T.step)];
      if (!T.free && T.step != lastStep) { lastStep = T.step; stepT = 0; }
      if (!T.free && ++stepT > 120 * 30 && st->id != "done") { T.enterStep(T.step + 1, S, random01); stepT = 0; out.push(Json::array({"skip", double(tick)})); }
      if (st && st->quiz && T.quizN > answered) {
        if (answerAt < 0) answerAt = tick + long(std::floor(rb() * 100)) + 20;
        if (tick >= answerAt) {
          answered = T.quizN; answerAt = -1; const std::string a = T.quiz.opts[size_t(std::floor(rb() * double(T.quiz.opts.size())))];
          const int ms = T.quizAnswer(a); if (ms > 0) timers.push_back(tick + long(std::ceil(ms / 1000.0 * 120)));
          out.push(Json::array({"quiz", double(tick), a}));
        }
      }
      // the bot (tutBot)
      {
        const std::string sid = st ? st->id : ""; const std::string fk = T.free ? T.free->kind : "";
        Athlete& a = Sim.players[0]; Input& inp = Sim.inputs[0];
        inp.mx = inp.mz = 0; inp.assist = true;
        bool pressed = false;
        if (sid == "move" && T.ringVisible) { const double dx = T.ringPos.x - a.pos.x, dz = T.ringPos.z - a.pos.z, l = std::hypot(dx, dz); if (l > 0.05) { inp.mx = dx / l; inp.mz = dz / l; } }
        else if (Match.state == MState::Drill || Match.state == MState::Point) { armed = true; plan.reset(); }
        else {
          const bool serving = Match.state == MState::Serve && Match.serverIdx == 0;
          if (armed && (serving || (Match.state == MState::Rally && Match.lastHitter == 1))) {
            if (!plan) {
              const bool inBox = T.zoneRect && ch(0.6);
              Plan P; P.lead = R1(0.02, 0.6); P.skip = !serving && ch(0.07); P.wait = int(std::floor(R1(10, 90)));
              if (serving) { if (ch(0.75)) { P.aim.x = R1(-2.8, -0.2); P.aim.z = R1(-6.4, -2.6); } else { P.aim.x = R1(-3, 3); P.aim.z = R1(-6.6, -0.3); } }
              else if (inBox) { P.aim.x = R1(T.zoneRect->x0, T.zoneRect->x1); P.aim.z = R1(T.zoneRect->z0, T.zoneRect->z1); }
              else { P.aim.x = R1(-2.9, 2.9); P.aim.z = R1(-6.5, -0.3); }
              P.mods.power = sid == "power" || fk == "high" ? ch(0.7) : ch(0.08);
              if (sid == "curve") { const double c3[3] = {-1, 1, 0}; P.mods.curve = c3[int(std::floor(rb() * 3))]; } else P.mods.curve = ch(0.08) ? 1 : 0;
              P.mods.charge = R1(0.2, 1);
              plan = P;
            }
            bool go = false;
            if (serving) go = --plan->wait <= 0;
            else { const Path pred = predictPath(Sim.ball, 2.5, 1.0 / 120, 2); for (auto& q : pred.pts) if (q.z >= a.pos.z - 0.25) { go = q.t <= plan->lead; break; } }
            if (go) {
              armed = false;
              if (!plan->skip) { inp.aim = plan->aim; inp.swing = true; inp.swingT.reset(); inp.swingMods = plan->mods; pressed = true; }
            }
          }
        }
        if (pressed) { presses++; T.onSwing(0); }
      }
      simTick();
      for (auto& e : Sim.events) T.onEvent(eventJson(e), random01);
      Sim.events.clear();
      T.update(TICK, S, random01);
      const Ball& b = Sim.ball;
      if (b.active && Match.state == MState::Rally && Match.lastHitter == 1 && Match.bounces == 0 && Match.sinceHit == 0)
        out.push(Json::array({"feed", double(tick), Json::array({b.p.x, b.p.y, b.p.z}), Json::array({b.v.x, b.v.y, b.v.z}), Json::array({b.w.x, b.w.y, b.w.z}),
          Json::array({T.machinePos.x, T.machinePos.z, T.machineYaw}), Match.shots}));
      if (!lastFb || T.fb != *lastFb) { lastFb = T.fb; out.push(Json::array({"fb", double(tick), T.step, T.count, T.fb})); }
    }
    const TargetGame& G = T.target;
    Json zr = T.zoneRect ? Json::obj({{"x0", T.zoneRect->x0}, {"x1", T.zoneRect->x1}, {"z0", T.zoneRect->z0}, {"z1", T.zoneRect->z1}}) : Json::null();
    out.push(Json::array({"end", T.step, T.count, T.ringI, T.zoneSide, zr, T.wait, T.advance,
      T.free ? Json::array({T.free->kind, T.free->hits, T.free->ins, T.free->perfect}) : Json::null(),
      T.free && T.free->kind == "target" ? Json::array({G.on, G.over, G.score, G.combo, G.left, G.hits, G.shots}) : Json::null(), S["tutDone"], S["prof"]["targetBest"],
      Json::array({T.stepLabel, T.title, T.text, T.dots, T.exitLabel, T.showSkip, T.showPlay}), double(T.sounds.size()), presses, stateName(Match.state)}));
    return out;
  }
  // lobbies: random message sequences on a host's or a guest's lobby
  if (k == "LOBBY") {
    const bool host = in[1].truthy(); const int autoN = in[2].toInt32();
    auto r0 = mulberry(1);
    Json S = loadSave(nullptr, nullptr, r0); assign(S, in[4]);
    auto rnd = mulberry(uint32_t(in[0].d()));
    Lobby L; const std::string code = lobbyCode(rnd);
    if (code != in[5].s()) return Json("lobbyCode differs: " + code);
    if (autoN) L.autoOpen(code, true, autoN, S); else L.open(code, host, S);
    const LobbyMe me = lobbyMe(S, "Host Pat", Json("uid-me"), "2.24.0");
    std::string app = "menu";
    Json res = Json::array();
    for (auto& op : in[6].elems()) {
      const std::string kind = op[0].s(); LobbyOut o;
      if (kind == "srv") o = L.recv(op[1].dump(), me, S, rnd);
      else if (kind == "raw") o = L.recv(op[1].s(), me, S, rnd);
      else if (!L.on) {}
      else if (kind == "myseat") { if (L.host) o = L.seat(0, op[1], S, rnd); }
      else if (kind == "set") o = L.set(op[1][0].s(), op[1][1].s(), S);
      else if (kind == "start") o = L.start(S, rnd);
      else if (kind == "back") o = L.backToRoom();
      else if (kind == "autostart") o = L.autoStart(true, S, rnd);
      Json sent = Json::array(); for (auto& m : o.send) sent.push(m);
      Json starts = Json::array();
      if (o.start) {
        const LobbyStart& st = *o.start;
        Json opts = Json::obj({{"cfg", st.cfg}});
        if (st.mode == "guest") opts.set("ballColor", st.ballColor);
        opts.set("kind", st.ranked ? Json("ranked") : Json());
        opts.set("lobby", Json::obj({{"looks", st.looks}, {"pnames", st.pnames}, {"ctrl", st.ctrl}, {"myIdx", st.myIdx}, {"elos", st.elos}, {"hum", st.hum}}));
        starts.push(Json::array({st.mode, opts})); app = "game";
      }
      Json net = Json::array(); for (auto& m : o.net) net.push(m);
      Json left = Json::array(); if (o.leftSeat >= 0) left.push(o.leftName + " LEFT");
      int quit = 0;
      if (o.fail && o.failWasMatch && app == "game") quit = 1;   // (the harness's quitToMenu only counts)
      if (o.backToRoom && app == "game") app = "menu";
      Json seats = Json::array({L.seats[0], L.seats[1], L.seats[2], L.seats[3]});
      const LobbyView v = L.view(S);
      res.push(Json::array({sent, Json::array({L.on, L.host, L.code, L.myId ? Json(*L.myId) : Json::null(), seats, L.people, L.format, L.diff, L.map, L.bestOf, L.inMatch, L.status, L.ranked,
          L.autoN ? Json(*L.autoN) : Json::null(), L.multi ? Json::array({L.idxOfId, L.ratings}) : Json::null()}),
        starts, net, left, o.tourCheck ? 1 : 0, o.fail && !o.failWasTour ? Json(*o.fail) : Json::null(), quit,
        Json::array({v.code, v.status, v.rankedNote, v.teamA, v.teamB, v.guestInfo, v.hostControls, v.guestInfoShown, v.copyShown, v.startDisabled}), app}));
    }
    return res;
  }
  // tournaments, with their lobbies (a stub channel: presence and broadcasts come from the case)
  if (k == "TOUR") {
    const bool host = in[1].truthy(); const std::string uid = in[2].s(); const double now = in[3].d(); const Json& op0 = in[4];
    auto r0 = mulberry(1);
    Json S = loadSave(nullptr, nullptr, r0);
    assign(S, Json::obj({{"venue", in[5]["venue"]}, {"shirt", "#ff0000"}, {"shorts", "#111111"}, {"ballColor", "#ffee00"}, {"prof", in[5]["prof"]}}));
    auto rnd = mulberry(uint32_t(in[0].d()));
    TourMe me; me.uid = uid; me.name = "Me " + uid; me.version = "2.24.0"; me.look = lookOf(S); me.elo = rankedStrength(std::as_const(S)["prof"]);
    const LobbyMe lme = lobbyMe(S, me.name, Json(uid), "2.24.0");
    Tournament Tn; Tn.opt = TourOpt{op0["format"].s(), op0["size"].s(), op0["diff"].s(), op0["len"].s()}; (void)host;
    Lobby L; std::string app = "menu"; Json lastOpts, tourInfo; bool gameLobby = false;
    Json res = Json::array();
    auto lobbyStartJ = [&](const LobbyStart& st) {
      Json opts = Json::obj({{"cfg", st.cfg}, {"kind", st.ranked ? Json("ranked") : Json()},
        {"lobby", Json::obj({{"looks", st.looks}, {"pnames", st.pnames}, {"ctrl", st.ctrl}, {"myIdx", st.myIdx}, {"elos", st.elos}, {"hum", st.hum}})}});
      app = "game"; lastOpts = opts; gameLobby = true;
      return Json::array({st.mode, opts});
    };
    for (auto& op : in[6].elems()) {
      const std::string kk = op[0].s(); const Json& a = op[1];
      Tn.out.clear(); Tn.inGame = app == "game";
      Json starts = Json::array(), lsent = Json::array(), over = Json::null();
      auto lobbyOut = [&](const LobbyOut& o) { for (auto& m : o.send) lsent.push(m); if (o.start) starts.push(lobbyStartJ(*o.start)); };
      if (kk == "create") { Tn.create(lobbyCode(rnd), me, S); Tn.subscribed(me); }
      else if (kk == "join") { Tn.join(a.s()); Tn.subscribed(me); }
      else if (kk == "presence") Tn.presence(a, "2.24.0");
      else if (kk == "start") Tn.start(rnd, now);
      else if (kk == "result") Tn.onResult(a, rnd);
      else if (kk == "hello") Tn.onHello();
      else if (kk == "state") Tn.onState(a, "2.24.0");
      else if (kk == "skip") { const std::string w = rnd() < 0.5 ? "a" : "b"; Tn.decide(a[0], a[1], Json(w), Json::null(), rnd); }
      else if (kk == "play") {
        auto p = Tn.play(a[0].toInt32(), a[1].toInt32(), now);
        if (p && p->offline) { starts.push(Json::array({"single", p->startOpts})); app = "game"; lastOpts = p->startOpts; gameLobby = false; }
        else if (p) Tn.openLobby(L, *p, S, rnd);
      }
      else if (kk == "lrecv") { LobbyOut o = L.recv(a.s(), lme, S, rnd); lobbyOut(o); if (o.tourCheck) lobbyOut(tourLobbyCheck(Tn, L, S, rnd)); }
      else if (kk == "ltimeout") lobbyOut(tourLobbyStart(Tn, L, S, rnd));
      else if (kk == "over") {
        const Json info = std::as_const(lastOpts)["tour"].truthy() ? std::as_const(lastOpts)["tour"] : gameLobby ? L.tour : Json();
        auto r = Tn.gameOver(info, a[0].toInt32(), a[1].truthy(), a[2][0].toInt32(), a[2][1].toInt32(), gameLobby, L.host, rnd);
        if (r.shown) { tourInfo = info; over = Json::array({r.resSub, r.rematch}); }
      }
      else if (kk == "rematch") { if (Tn.rematch(tourInfo, gameLobby ? &L : nullptr)) app = "menu"; }
      else if (kk == "timeout") Tn.joinTimeout();
      Json sends = Json::array(); for (auto& m : Tn.out) sends.push(Json::obj({{"event", m.event}, {"payload", m.payload}}));
      res.push(Json::array({sends, Json::array({Tn.code ? Json(*Tn.code) : Json::null(), Tn.isHost, Tn.T, Tn.people, Tn.msg, Tn.playing}), starts, lsent,
        Json::array({L.on, L.host, L.code.empty() ? Json::null() : Json(L.code), Json::array({L.seats[0], L.seats[1], L.seats[2], L.seats[3]}), L.cpuNames,
          L.target ? Json(*L.target) : Json::null(), L.weatherPick, L.tour}), Tn.bodyHtml(S), over, tourInfo, app}));
    }
    return res;
  }
  if (k == "FRIENDS") {
    const bool online = in[1].truthy(), signedIn = in[2].truthy(); const std::string myId = in[3].s(); const Json& cname = in[4];
    const Json& presence = in[6]; const Json& rows = in[7]; const Json& dbErr = in[8]; const bool loadOn = in[9].truthy(); const Json& queue = in[10]; const Json& lob = in[11];
    const Json& ctxs = in[13]; const Json& S = in[14];
    auto rnd = mulberry(in[0].d());
    rnd();   // (settings.js draws the guest name as it loads)
    Friends F; F.anonId = friendsAnonId(rnd);
    const std::string cn = signedIn && cname.truthy() ? cname.s() : "", id = signedIn ? myId : F.anonId;
    const auto presJ = [](const Presence& p) {
      return p.q.isUndef() ? Json::obj({{"st", p.st}, {"d", p.d}, {"wk", p.wk}}) : Json::obj({{"st", p.st}, {"q", p.q}, {"d", p.d}, {"wk", p.wk}});
    };
    PresenceCtx pc0; pc0.watchKey = Json::null();
    Json track0 = Json::null();
    if (online) { F.chOn = true; F.key = id; track0 = presencePayload(!signedIn, id, cn, S, "2.24.0", myPresence(pc0), 1765200000000.0); F.sync(presence); }
    if (loadOn && online && signedIn) { if (dbErr.truthy()) F.loadFailed(dbErr.s()); else F.loaded(rows, myId); }
    F.queue = queue.truthy() ? queue.toString() : ""; F.msg = in[12].s();
    Json pres = Json::array(); Json who, wkey;
    for (const Json& c : ctxs.elems()) {
      MatchDescCtx md; md.mode = c["mode"].s(); md.kind = c["kind"].s(); md.cfg = c["cfg"]; md.players = int(c["players"].d()); md.lobby = c["lobby"].truthy(); md.peerName = c["peer"].s();
      PresenceCtx pc; pc.inMatch = c["app"] == Json("game") || c["app"] == Json("loading"); pc.mode = md.mode; pc.specWho = c["who"].truthy() ? c["who"].s() : "";
      pc.matchDesc = matchDesc(md); pc.watchKey = c["wkey"]; pc.queue = F.queue; pc.lobbyOn = lob["on"].truthy(); pc.lobbyAuto = lob["auto"].truthy();
      pres.push(Json::array({presJ(myPresence(pc)), pc.matchDesc}));
    }
    PresenceCtx pm; pm.watchKey = Json::null(); pm.queue = F.queue; pm.lobbyOn = lob["on"].truthy(); pm.lobbyAuto = lob["auto"].truthy();
    const Presence mine = myPresence(pm);
    const Json track = online ? presencePayload(!signedIn, id, cn, S, "2.24.0", mine, 1765200000000.0) : Json::null();
    const OnlineSummary os = F.summary(mine);
    Json q = Json::object(); for (auto& e : os.q) q.set(e.first, e.second);
    const Json all = F.all();
    Json per = Json::array();
    for (const Json& f : all.elems()) {
      const FriendStatus st = friendStatus(f); const CanWatch w = canWatch(f, "2.24.0");
      per.push(Json::array({Json::obj({{"cls", st.cls}, {"text", st.text}}), Json::obj({{"ok", w.ok}, {"why", w.why}}), friendRank(f), friendRank(f, true)}));
    }
    const FriendsView v = F.view(online, signedIn, "2.24.0", mine);
    const auto icon = [](const std::string& rid, int size) { return "<RI " + rid + " " + std::to_string(size) + ">"; };
    Json cards = Json::array();
    for (size_t i = 0; i < all.size() && i < 3; i++) cards.push(F.cardHtml(all[i], "2.24.0", icon));
    if (rows.size()) { Json f = rows[0]; f.set("on", Json::null()); cards.push(F.cardHtml(f, "2.24.0", icon)); }
    return Json::array({F.anonId, online ? Json(F.key) : Json::null(), track0, F.online, F.list.isNullish() ? Json::null() : F.list, F.err,
      Json::obj({{"n", os.n}, {"playing", os.playing}, {"watching", os.watching}, {"q", q}}), F.onlineText(true, mine), F.onlineText(false, mine), pres, track, all, per,
      Json::array({v.refreshShown, v.note, v.list}), cards});
  }
  if (k == "WATCH" || k == "SPEC") {
    const auto personsJ = [](const Spectating& sp) {
      Json o = Json::array();
      for (auto& p : sp.people) o.push(Json::array({p.sid, p.x, p.z, p.yaw, p.n, p.look, Json(p.src), p.t}));
      return o;
    };
    const auto bodiesJ = [](const Spectating& sp) {
      Json o = Json::array(); for (auto& b : sp.bodies) o.push(Json::array({b.sid, b.x, b.z, b.yaw, b.vx, b.vz})); return o;
    };
    const auto sentJ = [](int n, int at, const std::vector<std::string>& texts) {
      Json o = Json::array();
      for (int i = 0; i < n; i++) { Json a = Json::array(); if (i == at - 1) for (auto& t : texts) a.push(t); o.push(a); }
      return o;
    };
    auto rnd = mulberry(in[0].d());
    rnd(); friendsAnonId(rnd);   // (the browser draws the guest name and Friends.anonId as settings.js / spectate.js load)
    Spectating sp; SpecCtx c; c.now = 1000; Json res = Json::array(); std::vector<bool> closed;
    const auto closedJ = [&]() { Json o = Json::array(); for (bool b : closed) o.push(b); return o; };
    if (k == "WATCH") {
      const Json& init = in[6];
      c.app = "game"; c.mode = init[0].s(); c.netMulti = init[1].truthy(); const double netTs = init[2].d();
      c.signedIn = in[1].truthy(); c.cloudName = in[2].truthy() ? in[2].s() : "";
      WatchMatch m; m.cfg = Json::obj({{"diff", "hard"}, {"target", 11}});
      m.looks = Json::array({lookOf(Json::obj({{"shirt", "#123456"}, {"hair", "bun"}})), lookOf(Json::object())});
      m.names = in[3]; m.pnames = in[4]; m.idx = int(in[5].d());
      int snapN = 0;
      for (const Json& op : in[7].elems()) {
        const std::string kk = op[0].s(); const Json& a = op[1]; const Json& b = op[2];
        SpecOut o; const int n0 = sp.watchGen;
        if (kk == "start") sp.watchHostStart(c, m, rnd, o);
        else if (kk == "open") sp.watchSocketOpen(int(a.d()) + 1);
        else if (kk == "recv") sp.watchRecv(int(a.d()) + 1, b.s(), c, m, o);
        else if (kk == "close") sp.watchClosed(int(a.d()) + 1, c, o);
        else if (kk == "retry") sp.watchRetry(c, rnd, o);
        else if (kk == "stop") sp.watchHostStop(o);
        else if (kk == "tick") {
          c.now += a.d(); c.paused = b.truthy(); const double slowmo = b.truthy() ? 0.5 : 1;
          sp.tick(a.d() / 1000, c, o);
          sp.watchTick(c, [&] { return Json::obj({{"k", "st"}, {"n", ++snapN}}); }, Spectating::watchSnapTs(c.mode, netTs, c.paused, slowmo), o);
        }
        else if (kk == "events") sp.watchEvents(a.elems(), o);
        else if (kk == "net") sp.net(a, c, o);
        else if (kk == "mode") { c.mode = a.s(); c.app = b.s(); }
        else if (kk == "reset") sp.reset(a.truthy());
        while (int(closed.size()) < sp.watchGen) closed.push_back(false);
        if (o.closeWatch) closed[size_t(o.closeWatch - 1)] = true;
        Json urls = Json::array(); if (o.openWatch) urls.push(*o.openWatch); (void)n0;
        Json timers = Json::array(); if (o.watchRetry) timers.push(15000);
        Json toasts = Json::array(); for (auto& t : o.toasts) toasts.push(Json::array({t.first, t.second}));
        Json net = Json::array(); for (auto& x : o.net) net.push(wire(x));
        Json viewers = Json::array(); for (auto& v : sp.viewers) viewers.push(v);
        Json names = Json::object(); for (auto& e : sp.names) names.set(std::to_string(e.first), e.second);
        Json sids = Json::object(); for (auto& e : sp.sids) sids.set(std::to_string(e.first), e.second);
        const auto badge = sp.watchBadge(c);
        res.push(Json::array({sentJ(sp.watchGen, sp.watchGen, o.watchSend), urls, closedJ(), timers, o.track, net, toasts,
          Json::array({sp.key, viewers, wire(names), sp.matchId, wire(sids)}), Json::array({badge.first, badge.second}), personsJ(sp), bodiesJ(sp), sp.border}));
      }
      return wire(res);
    }
    // SPEC: the spectator
    c.app = "menu"; c.mode = "single"; c.netRole = in[2].truthy() ? in[2].s() : ""; c.S = in[3]; c.cloudName = in[1].truthy() ? in[1].s() : "";
    std::vector<Box> boxes;
    for (const Json& b : in[4].elems()) boxes.push_back(Box{V3(b["min"]["x"].d(), b["min"]["y"].d(), b["min"]["z"].d()), V3(b["max"]["x"].d(), b["max"]["y"].d(), b["max"]["z"].d())});
    std::string fmsg; int pendingStarts = 0; std::set<std::string> keys; bool lockedNow = false;
    for (const Json& op : in[5].elems()) {
      const std::string kk = op[0].s(); const Json& a = op[1]; const Json& b = op[2]; const Json& cc = op[3];
      SpecOut o; Json camOut = Json::null(); int unlocks = 0;
      const auto resetSp = [&](bool all) { sp.reset(all); if (lockedNow) unlocks++; };   // (walkStop: the caller frees a locked pointer)
      if (kk == "spectate") sp.spectate(a, "2.24.0", c, o);
      else if (kk == "open") sp.specSocketOpen(int(a.d()) + 1);
      else if (kk == "recv") sp.specRecv(int(a.d()) + 1, b.s(), c, rnd, o);
      else if (kk == "close") sp.specClosed(int(a.d()) + 1, int(b.d()), c, o);
      else if (kk == "giveup") { for (int g = 1; g <= sp.specGen; g++) sp.specGiveUp(g, c, o); }
      else if (kk == "loaded") { if (pendingStarts > 0) { pendingStarts--; c.app = "game"; c.mode = "watch"; resetSp(false); sp.walkStart(boxes, rnd); sp.specLoaded(o); } }
      else if (kk == "walk") {
        c.now += a.d(); keys.clear(); for (auto& kn : b.keys()) keys.insert(kn); c.paused = cc.truthy();
        const auto cam = sp.walkCamera(a.d() / 1000, keys, c, boxes);
        camOut = cam ? Json::array({Json::array({cam->x, cam->y, cam->z}), Json::array({cam->pitch, cam->yaw, 0}), cam->fov}) : Json(false);
        sp.tick(a.d() / 1000, c, o);
      }
      else if (kk == "mouse") {
        const bool locked = op[4].truthy(); lockedNow = locked;
        if (a == Json("down")) sp.mouseDown(c, locked, o); else if (a == Json("up")) sp.mouseUp(); else sp.mouseMove(b.d(), cc.d(), locked, c);
      }
      else if (kk == "keyV") { lockedNow = b.truthy(); sp.keyV(a.truthy(), b.truthy(), c, o); }
      else if (kk == "replay") c.replay = a.truthy();
      else if (kk == "tick") { c.now += a.d(); sp.tick(a.d() / 1000, c, o); }
      else if (kk == "quit") { c.app = "menu"; sp.spectateStop(c, o); resetSp(true); }
      if (o.quit) resetSp(true);
      pendingStarts += int(o.start.size());
      if (o.friendsMsgClear) fmsg = "";
      if (o.ended) fmsg = *o.ended;
      while (int(closed.size()) < sp.specGen) closed.push_back(false);
      if (o.closeSpec) closed[size_t(o.closeSpec - 1)] = true;
      Json urls = Json::array(); if (o.openSpec) urls.push(*o.openSpec);
      Json timers = Json::array(); if (o.giveUp) timers.push(20000);
      Json starts = Json::array(); for (auto& w : o.start) starts.push(Json::array({"watch", wire(Json::obj({{"cfg", w["cfg"]}, {"watch", w}}))}));
      Json snaps = Json::array(); for (auto& x : o.snaps) snaps.push(wire(x));
      Json evs = Json::array(); for (auto& x : o.events) evs.push(x);
      Json loading = Json::array(); for (auto& x : o.loading) loading.push(x);
      Json screens = Json::array(); if (o.ended) screens.push("sFriends");
      res.push(Json::array({sentJ(sp.specGen, sp.specGen, o.specSend), urls, closedJ(), timers, starts, snaps, evs, loading, screens, o.quit ? 1 : 0, o.netClose ? 1 : 0,
        c.netRole.empty() ? Json::null() : Json(c.netRole), fmsg, Json::array({false}), o.hint ? Json(*o.hint) : Json::null(),
        Json::array({o.pointerLock ? 1 : 0, (o.pointerUnlock ? 1 : 0) + unlocks}),
        Json::array({sp.specKey, sp.who, sp.specMatchId.isNullish() ? Json("__undefined__") : sp.specMatchId, sp.pending.truthy(), sp.loadingMatch}),
        Json::array({sp.on, sp.fp, sp.sid.empty() ? Json::null() : Json(sp.sid), sp.x, sp.z, sp.yaw, sp.pitch, sp.vx, sp.vz, sp.dragging}),
        camOut, personsJ(sp), bodiesJ(sp), sp.border, c.app}));
    }
    return wire(res);
  }
  if (k == "LOCALECMP") {
    Json o = Json::array(); for (const Json& pr : in.elems()) o.push(localeCompareLower(pr[0].s(), pr[1].s())); return o;
  }
  if (k == "HUD") {
    int np = in[1].toInt32(); std::string mode = in[2].s(); std::vector<int> local; for (auto& v : in[3].elems()) local.push_back(v.toInt32());
    Cfg cfg; cfg.diff = in[4].s(); cfg.target = 5; cfg.bestOf = in[5].toInt32(); cfg.practice = in[6].truthy();
    std::string via = in[7].s();
    std::vector<Look> looks; for (auto& l : in[8].elems()) { Look L; L.paddleShape = l[0].s(); L.height = l[1].d(); L.sig = l[2].s(); looks.push_back(L); }
    std::vector<std::string> names, pnames; for (auto& v : in[9].elems()) names.push_back(v.s());
    for (auto& v : in[10].elems()) pnames.push_back(v.s());
    const Json& ops = in[11];
    rng().seed(uint32_t(in[0].d())); setArenaColliders({});
    simInit(cfg, looks, std::vector<std::string>(np, "ai"));
    Hud hud; ChargeSlots ch; Held held[2] = {{false, 0}, {false, 0}}; double rtt = 0;
    bool coOn = false; Json hintOp; std::string pingTxt; double clock = 1000; std::optional<double> lastNow;
    bool loc = mode == "local"; const double W = 1280;
    Json out = Json::array(); long ticks = 0; size_t oi = 0;
    while (Match.state != MState::Over && ticks < 120 * 70) {
      simTick(); ticks++;
      for (auto& e : Sim.events) if (e.type == "hit") { Json j = eventJson(e); hud.hitResult(jsOr(j["idx"], j["side"]).toInt32(), j["info"], local); }
      Sim.events.clear();
      const Json& op = ops[oi++];
      if (op.has("callout")) { hud.callout(); coOn = true; }
      if (op.has("hint")) { hud.hint(op["hint"].d()); hintOp = Json(1.0); }
      if (op.has("emote")) hud.emoteShow(op["emote"][0].toInt32(), op["emote"][1].s());
      if (op.has("held")) held[op["held"][0].toInt32()] = {op["held"][1].truthy(), op["held"][2].d()};
      if (op.has("charge")) { const Json& c = op["charge"]; int kk = c[0].toInt32(); if (c.size() > 1) { Charge cc; cc.t0 = c[1].d(); cc.serve = c[2].truthy(); ch.slot[kk] = cc; } else ch.slot[kk].reset(); }
      if (op.has("rtt")) rtt = op["rtt"].d();
      if (op.has("pop")) hud.hitResult(op["pop"][0].toInt32(), op["pop"][1], local);
      if (op.has("sig")) { Athlete& a = Sim.players[op["sig"][0].toInt32()]; a.sig = op["sig"][1].d(); a.sigArmed = op["sig"][2].truthy(); }
      clock += op["rd"].d();
      double rd = lastNow ? std::min(0.1, (clock - *lastNow) / 1000) : 0.016; lastNow = clock;
      // ---- hudUpdate
      Scoreboard sb = scoreboard(names, pnames);
      if (mode == "host" || mode == "guest") pingTxt = pingText(rtt, via);
      Hud::Tick tk = hud.update(op["dt"].d());
      if (tk.calloutOff) coOn = false;
      if (tk.hintOff) hintOp = Json(0.0);
      Json modes = Json::array();
      for (int i : {0, 1}) {
        bool use = size_t(i) < local.size() && (Match.state == MState::Rally || Match.state == MState::Serve);
        std::string t = modsText(use ? held[i] : Held{false, 0}); modes.push(Json::array({t, !t.empty()}));
      }
      Json per = Json::array();
      for (int kk : {0, 1}) {
        bool split = loc && np == 2, hasView = loc || kk == 0; double vx = split ? 0.5 * kk : 0, vw = split ? 0.5 : 1;   // (local doubles: one shared view)
        ChargeView cv = hud.charge(kk, rd, local, ch, hasView, vx, vw, W);
        per.push(cv.show ? Json::array({jsNumberToString(jsRound(cv.level * 100)) + "%", cv.full, cv.charging, cv.resTxt, cv.resCol}) : Json(0.0));
        per.push(cv.serveOn ? Json::array({jsNumberToString(cv.serveLevel * 100) + "%", cv.serveGreen, cv.serveFull, jsNumberToString(cv.serveLeft) + "px"}) : Json(0.0));
        const Athlete* a = size_t(kk) < local.size() ? &Sim.players[local[kk]] : nullptr;
        SigMeter sm = sigMeter(a, kk, loc);
        per.push(sm.show ? Json::array({sm.name, jsNumberToString(sm.fill) + "%", sm.full, sm.armed, sm.key, sm.right ? "auto" : "18px", sm.right ? "18px" : "auto"}) : Json(0.0));
      }
      Json emo = Json::array();
      for (int i = 0; i < 4; i++) { auto t = hud.emoteStep(i, rd, true); emo.push(t ? Json(*t) : Json(0.0)); }
      if (ticks % 3 == 0) {
        auto pips = [&](int i) { std::string h; for (bool w : sb.pips[i]) h += std::string("<i class=\"") + (w ? "on" : "") + "\"></i>"; return h; };
        Json rec = Json::array({double(ticks), sb.call, sb.sinfo, sb.server == 0, sb.server == 1, pips(0), pips(1), pingTxt, coOn, hintOp.isUndef() ? Json::null() : hintOp});
        rec.push(modes[0]); rec.push(modes[1]);
        for (int i = 0; i < 6; i++) rec.push(per[i]);
        for (auto& e : emo.elems()) rec.push(e);
        out.push(rec);
      }
    }
    return Json::array({out, double(ticks), Json::array({Match.score[0], Match.score[1]})});
  }
  if (k == "AUDIO") {
    int np = in[1].toInt32(); Cfg cfg; cfg.diff = in[2].s(); cfg.target = 4; cfg.bestOf = 1;
    AudioCtx ac; if (in[3].isStr()) ac.map = in[3].s(); ac.mode = in[4].s(); ac.localSide = in[5].toInt32();
    Json S = in[6]; const Json& ops = in[7];
    Rng ar; ar.seed(uint32_t(in[0].d()) + 1); std::function<double()> rnd = [&] { return ar.next(); };
    Json fixed = Json::array();
    for (bool g : {false, true}) {
      BusGains b = busGains(S, g); fixed.push(Json::array({b.master, b.sfx, b.amb, b.music}));
      for (const char* tr : {"", "", "auto", "1", "2"}) fixed.push(musicWanted(tr, g));
    }
    rng().seed(uint32_t(in[0].d())); setArenaColliders({});
    simInit(cfg, std::vector<Look>(np), std::vector<std::string>(np, "ai"));
    std::vector<bool> vis(np, true); Footsteps feet;
    auto cueJson = [&](const SoundCue& c) { return Json::array({c.name, c.rate, c.gain, c.spatial ? Json::array({c.pos.x, c.pos.y, c.pos.z}) : Json::null(), c.bus}); };
    Json out = Json::array(); long ticks = 0; size_t oi = 0;
    while (Match.state != MState::Over && ticks < 120 * 60) {
      simTick(); ticks++;
      Json played = Json::array();
      for (auto& e : Sim.events) for (auto& c : audioOnEvent(eventJson(e), ac, rnd)) played.push(cueJson(c));
      Sim.events.clear();
      const Json& op = ops[oi++];
      if (op.has("ev")) for (auto& c : audioOnEvent(op["ev"], ac, rnd)) played.push(cueJson(c));
      if (played.size()) out.push(Json::array({double(ticks), played}));
    }
    const Json& feetOps = ops[oi];
    for (size_t f = 0; f < feetOps.size(); f++) {
      const Json& op = feetOps[f]; Json played = Json::array();
      if (op.has("vis")) vis[op["vis"][0].toInt32()] = op["vis"][1].truthy();
      for (size_t i = 0; i < Sim.players.size(); i++) { const Json& q = op["p"][i]; Athlete& a = Sim.players[i]; a.vel.x = q[0].d(); a.vel.z = q[1].d(); a.pos.x = q[2].d(); a.pos.z = q[3].d(); }
      for (auto& c : feet.step(op["dt"].d(), vis, ac, rnd)) played.push(cueJson(c));
      if (played.size()) out.push(Json::array({-double(f), played}));
    }
    return Json::array({fixed, out, double(ticks)});
  }
  if (k == "SPECPOSTS") {
    Json o = Json::array();
    for (auto& p : specBorderPosts()) o.push(Json::array({double(float(p.first)), double(float(p.second))}));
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
    if (!same(got, c["out"], where)) { if (std::getenv("PG_DUMP") && fails < 2) std::printf("GOT %s\nEXP %s\n", got.dump().c_str(), c["out"].dump().c_str()); if (fails++ < 12) std::printf("FAIL line %d %s%s\n", lineNo, k.c_str(), where.c_str()); }
  }
  std::printf("cases:"); for (auto& [k, n] : perKind) std::printf(" %s %d", k.c_str(), n); std::printf("\n");
  std::printf("%d / %d cases match (largest relative difference %.2g)\n", checks - fails, checks, worst);
  return fails ? 1 : 0;
}
