#include "pickle/game/netproto.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/game/matchflow.h"

namespace pickle {

double r3(double v) { return jsRound(v * 1000) / 1000; }

static Stroke strokeOf(const std::string& s) {
  for (int i = 0; i < 5; i++) if (s == strokeName(Stroke(i))) return Stroke(i);
  return Stroke::Ground;
}
static MState stateOf(const std::string& s) {
  for (int i = 0; i <= int(MState::Drill); i++) if (s == stateName(MState(i))) return MState(i);
  return MState::Menu;
}

Json swingToNet(const std::optional<Swing>& sw) {
  if (!sw) return Json::null();
  return Json::obj({{"ty", strokeName(sw->type)}, {"sd", sw->side}, {"C", Json::array({r3(sw->C.x), r3(sw->C.y), r3(sw->C.z)})},
    {"A", Json::array({r3(sw->aimH.x), r3(sw->aimH.z)})}, {"R", Json::array({sw->right.x, sw->right.z})},
    {"B", Json::array({r3(sw->body0.x), r3(sw->body0.z)})}, {"t", Json::array({r3(sw->t0), r3(sw->tw), r3(sw->tc), r3(sw->tEnd)})},
    {"h", sw->hitDone ? 1 : 0}});
}
std::optional<Swing> swingFromNet(const Json& o) {
  if (!o.truthy()) return std::nullopt;
  Swing s; s.type = strokeOf(o["ty"].toString()); s.side = o["sd"].toInt32();
  s.C = V3(o["C"][0].d(), o["C"][1].d(), o["C"][2].d()); s.aimH = V3(o["A"][0].d(), 0, o["A"][1].d());
  s.right = V3(o["R"][0].d(), 0, o["R"][1].d()); s.body0 = V3(o["B"][0].d(), 0, o["B"][1].d());
  s.t0 = o["t"][0].d(); s.tw = o["t"][1].d(); s.tc = o["t"][2].d(); s.tEnd = o["t"][3].d(); s.hitDone = o["h"].truthy();
  return s;
}
Json diveToNet(const std::optional<Dive>& dv) {
  if (!dv) return Json::null();
  const Dive& d = *dv;
  return Json::array({r3(d.ts), r3(d.tB), r3(d.tl), r3(d.tu), r3(d.tDone), r3(d.x0), r3(d.z0), r3(d.x1), r3(d.z1), r3(d.x2), r3(d.z2), r3(d.ux), r3(d.uz), r3(d.side)});
}
std::optional<Dive> diveFromNet(const Json& o) {
  if (!o.truthy()) return std::nullopt;
  auto v = [&](int i) { return o[i].d(); };
  return Dive{v(0), v(1), v(2), v(3), v(4), v(5), v(6), v(7), v(8), v(9), v(10), v(11), v(12), o[13].toInt32()};
}

// ---------------------------------------------------------------- host
Json snapshotObj(double slowmo) {
  const Ball& b = Sim.ball;
  const bool frozen = b.freeze && Sim.t >= b.freeze->at && Sim.t < b.freeze->until;
  Json B = Json::array();
  for (double v : {b.p.x, b.p.y, b.p.z, frozen ? 0.0 : b.v.x, frozen ? 0.0 : b.v.y, frozen ? 0.0 : b.v.z, b.w.x, b.w.y, b.w.z}) B.push(r3(v));
  Json P = Json::array();
  for (const Athlete& a : Sim.players) {
    Json p = Json::obj({{"x", r3(a.pos.x)}, {"z", r3(a.pos.z)}, {"vx", r3(a.vel.x)}, {"vz", r3(a.vel.z)}, {"f", a.frozen ? 1 : 0},
      {"s", swingToNet(a.swing)}, {"d", diveToNet(a.dive)}, {"g", r3(a.sig)}, {"a", a.sigArmed ? 1 : 0}});
    if (a.alt > 0.005) p.set("h", r3(a.alt));   // (h: flying, the DEV hack)
    P.push(p);
  }
  const MatchState& M = Match;
  return Json::obj({{"k", "st"}, {"t", r3(Sim.t)}, {"g", Sim.gen}, {"ts", slowmo},
    {"lz", b.laser ? Json::array({b.laser->s, r3(b.laser->g1), r3(b.laser->g2)}) : Json(0)}, {"b", B}, {"P", P},
    {"m", Json::array({stateName(M.state), M.score[0], M.score[1], M.server, M.serverX, M.shots, M.bounces, M.target, M.lastHitter,
      M.serverIdx, M.serverNum, M.courtR[0], M.courtR[1], M.games[0], M.games[1], M.bestOf})},
    // kitchen battles (off since v2.4.1; PickleCore doesn't keep the last grade, so it's always none)
    {"bt", Json::array({Battle.active ? 1 : 0, Battle.level, Battle.by, -1, "", -1})}});
}

Json evFilter(const std::vector<Json>& events) {
  Json out = Json::array();
  auto keep = [](const Json& e) {
    const std::string t = e["type"].toString();
    if (t == "serveSetup" || t == "rallyEnd" || t == "gameOver" || t == "netcord" || t == "battle" || t == "hit") return true;
    const std::string b = e["e"]["type"].toString();
    return t == "ball" && (b == "bounce" || b == "net" || b == "tape" || b == "wall");
  };
  for (const Json& e : events) if (keep(e)) {
    if (e["type"].toString() != "hit") { out.push(e); continue; }
    static const char* KEYS[] = {"power", "type", "dtc", "edge", "sweet", "drive", "curve", "p", "battle", "level", "dive", "sig", "serveZone", "charge"};
    Json in = Json::object(); const Json& inf = e["info"];
    for (auto* k : KEYS) if (inf.has(k) && !inf[k].isUndef()) in.set(k, inf[k]);
    out.push(Json::obj({{"type", "hit"}, {"side", e["side"]}, {"idx", e["idx"]}, {"info", in}}));
  }
  for (const Json& e : events) { const std::string t = e["type"].toString(); if (t == "sig" || t == "emote") out.push(e); }
  return out;
}

void hostInput(const Json& m, int idx, bool waiting) {
  if (idx < 0 || idx >= int(Sim.inputs.size()) || Sim.ctrl[idx] != "remote") return;
  Input& inp = Sim.inputs[idx];
  const std::string k = m["k"].toString();
  auto xz = [](const Json& a) { return XZ{a["x"].toNumber(), a["z"].toNumber()}; };
  if (k == "in") {
    inp.mx = m["mx"].toNumber(); inp.mz = m["mz"].toNumber();
    if (m["aim"].isObj()) inp.aim = xz(m["aim"]);
    if (!m["lag"].isNullish()) {   // how late the guest sees the game (per player; rally ends wait for the slowest)
      double l = m["lag"].toNumber();
      if (Sim.lagOf.size() <= size_t(idx)) Sim.lagOf.resize(size_t(idx) + 1);   // (a sparse array in the browser)
      Sim.lagOf[idx] = clamp(std::isnan(l) ? 0 : l, 0, REWIND_MAX - 0.05);
      double mx = 0; for (auto& v : Sim.lagOf) if (v) mx = std::max(mx, *v);
      Sim.remoteLag = mx;
    }
    if (m["g"].isNum() && m["g"].d() == Sim.gen) {
      inp.pos = XZ{m["x"].toNumber(), m["z"].toNumber()}; inp.vel = XZ{m["vx"].toNumber(), m["vz"].toNumber()}; inp.posT = Sim.t;
    }
    double h = m["h"].toNumber(); inp.alt = std::isnan(h) ? 0 : h;   // (the DEV hack flags 'hk' aren't ported)
  } else if (k == "arm") inp.arm = true;
  else if (k == "emote") inp.emote = int(clamp(m["n"].toInt32(), 0, 3));
  else if (k == "sw" && !waiting) {
    if (m["aim"].truthy()) inp.aim = xz(m["aim"]);
    inp.swing = true; inp.swingT = m["t"].toNumber();
    const Json& md = m["mods"];
    if (md.truthy()) {
      Mods o; o.power = md["power"].truthy(); o.curve = clamp(md["curve"].toInt32(), -1, 1);
      if (!md["charge"].isNullish()) { double c = md["charge"].toNumber(); o.charge = clamp(std::isnan(c) ? 0 : c, 0, 1); }
      inp.swingMods = o;
    } else inp.swingMods = NO_MODS;
  }
}

// ---------------------------------------------------------------- guest
double netInterp(const NetLink& N) {
  const double jit = N.jit ? N.jit : 0;
  if (N.via == "relay") return std::min(0.35, std::max(0.15, 0.1 + 3 * (N.jit ? jit : 0.03)));
  if (N.via == "server") return std::min(0.25, std::max(0.09, 0.06 + 3 * (N.jit ? jit : 0.01)));
  return 0.07;   // NET_INTERP: a direct link
}
int netEvery(const NetLink& N) { return N.via == "relay" ? 8 : N.via == "server" ? 4 : 2; }

void guestSnapshot(NetLink& N, const Json& m, double now) {
  const double t = m["t"].toNumber(), ts = m["ts"].truthy() ? m["ts"].toNumber() : 1;
  if (N.hostRecv && t > N.hostT) {   // how unevenly snapshots arrive: sizes the relay's render delay
    double d = std::abs((now - N.hostRecv) / 1000 - (t - N.hostT) / ts);
    N.jit = N.jit * 0.92 + std::min(d, 0.5) * 0.08;
  }
  N.hostT = t; N.hostRecv = now; N.ts = ts;
  N.snaps.push_back(m);
  if (N.snaps.size() > 60) N.snaps.pop_front();
}
// a steady clock: runs at the real rate and is gently pulled toward the raw estimate (snapped if far off); never more
// than 0.25 s ahead of the last snapshot
double hostNow(NetLink& N, double now) {
  const double ts = N.ts ? N.ts : 1;
  const double raw = N.hostT + std::min(0.25, ((now - N.hostRecv) / 1000 + N.rtt / 2) * ts);
  if (!N.clock || std::abs(raw - *N.clock) > 0.4) { N.clock = raw; N.clockAt = now; return raw; }
  *N.clock += std::min(0.1, (now - N.clockAt) / 1000) * ts; N.clockAt = now;
  *N.clock += (raw - *N.clock) * 0.05;
  return std::min(*N.clock, N.hostT + 0.25 * ts);
}
Json guestSwingMsg(NetLink& N, double now, const Mods& mods) {
  const int mi = N.myIdx ? *N.myIdx : 1;
  const XZ aim = mi < int(Sim.inputs.size()) ? Sim.inputs[mi].aim : XZ{0, 0};
  Json md = Json::obj({{"power", mods.power}, {"curve", mods.curve}});
  if (mods.charge) md.set("charge", *mods.charge);
  return Json::obj({{"k", "sw"}, {"t", hostNow(N, now) - netInterp(N)}, {"aim", Json::obj({{"x", aim.x}, {"z", aim.z}})}, {"mods", md}});
}

namespace {
struct DiveOff { double x, z, t; };
std::optional<DiveOff> diveOff;   // the gap between where the guest stood and where the host's dive starts (eased out)
}

GuestFrame guestFrame(NetLink& N, double now, double dt, bool watching, double& acc, long& tickCount) {
  GuestFrame F;
  const auto& snaps = N.snaps; if (snaps.size() < 2) return F;
  const double rt = hostNow(N, now) - netInterp(N);
  size_t i = snaps.size() - 2; while (i > 0 && snaps[i]["t"].toNumber() > rt) i--;
  const Json &s0 = snaps[i], &s1 = snaps[i + 1], &latest = snaps.back();
  const double t0 = s0["t"].toNumber(), t1 = s1["t"].toNumber();
  const double k = clamp((rt - t0) / std::max(1e-3, t1 - t0), 0, 1.5);
  // the match state from the newest snapshot
  const Json& m = latest["m"];
  Match.state = stateOf(m[0].toString()); Match.server = m[3].toInt32();
  Match.serverIdx = m[9].isNullish() ? m[3].toInt32() : m[9].toInt32(); Match.serverNum = m[10].isNullish() ? 1 : m[10].toInt32();
  Match.serverX = m[4].toNumber(); Match.shots = m[5].toInt32(); Match.bounces = m[6].toInt32(); Match.target = m[7].toInt32();
  Match.score[0] = m[1].toInt32(); Match.score[1] = m[2].toInt32();
  if (!m[11].isNullish()) { Match.courtR[0] = m[11].toInt32(); Match.courtR[1] = m[12].toInt32(); Match.games[0] = m[13].toInt32(); Match.games[1] = m[14].toInt32(); Match.bestOf = m[15].toInt32(); }
  if (!m[8].isNullish()) Match.lastHitter = m[8].toInt32();
  if (latest["bt"].truthy()) { const Json& q = latest["bt"]; Battle.active = q[0].truthy(); Battle.level = q[1].toInt32(); Battle.by = q[2].toInt32(); }
  // the ball follows its curve between snapshots (cubic Hermite with the snapshot velocities)
  const Json &b0 = s0["b"], &b1 = s1["b"];
  auto b = [&](int j) { return lerp(b0[j].d(), b1[j].d(), k); };
  const double sd = std::max(1e-3, t1 - t0), kk = std::min(k, 1.0), k2 = kk * kk, k3 = k2 * kk;
  auto hp = [&](int j) { return k > 1 ? b(j) : (2 * k3 - 3 * k2 + 1) * b0[j].d() + (k3 - 2 * k2 + kk) * sd * b0[j + 3].d() + (-2 * k3 + 3 * k2) * b1[j].d() + (k3 - k2) * sd * b1[j + 3].d(); };
  Sim.ball.p = V3(hp(0), std::max(BALL_R, hp(1)), hp(2)); Sim.ball.v = V3(b(3), b(4), b(5)); Sim.ball.w = V3(b1[6].d(), b1[7].d(), b1[8].d());
  const Json& lz = s1["lz"];
  if (lz.truthy()) Sim.ball.laser = Laser{lz[0].toNumber(), lz[1].toNumber(), lz[2].toNumber()}; else Sim.ball.laser.reset();
  // everybody else: interpolated
  const int mi = watching ? -1 : (N.myIdx ? *N.myIdx : 1);
  for (int j = 0; j < int(Sim.players.size()); j++) {
    const Json &p0 = s0["P"][j], &p1 = s1["P"][j];
    if (j == mi || !p1.truthy() || !p0.truthy()) continue;
    Athlete& o = Sim.players[j];
    o.prev = V3(p0["x"].d(), p0["h"].truthy() ? p0["h"].d() : 0, p0["z"].d()); o.pos = V3(p1["x"].d(), 0, p1["z"].d());
    o.vel = V3(p1["vx"].d(), 0, p1["vz"].d()); o.alt = p1["h"].truthy() ? p1["h"].d() : 0;
    o.swing = swingFromNet(latest["P"][j]["s"]);
    auto dv = diveFromNet(latest["P"][j]["d"]);
    o.dive = dv ? dv : (o.dive && rt < o.dive->tDone ? o.dive : std::nullopt);
  }
  for (int j = 0; j < int(Sim.players.size()); j++) {
    const Json& pl = latest["P"][j];
    if (pl.truthy()) { Sim.players[j].sig = pl["g"].truthy() ? pl["g"].d() : 0; Sim.players[j].sigArmed = pl["a"].truthy(); }
  }
  F.drawn = true; F.rt = rt; F.tickStart = t0; F.span = std::max(1e-3, t1 - t0);
  if (watching) { Sim.t = rt; Clock.tickStart = F.tickStart; Clock.span = F.span; return F; }
  // own athlete: predicted here at 120 Hz; adopt the host's position when it re-places us for a serve
  Athlete& me = Sim.players[mi]; Input& myIn = Sim.inputs[mi]; const Json& L = latest["P"][mi];
  me.swing = swingFromNet(L["s"]); me.frozen = L["f"].truthy();
  if (latest["g"].toInt32() != N.gen) { N.gen = latest["g"].toInt32(); me.pos = V3(L["x"].d(), 0, L["z"].d()); me.vel = V3(0, 0, 0); me.dive.reset(); }
  // the host decided this player dives: play the same dive, easing out the gap between here and the host's start
  auto dv = diveFromNet(L["d"]);
  if (dv && (!me.dive || me.dive->ts != dv->ts)) { XZ p0 = diveAt(*dv, rt); me.dive = dv; diveOff = DiveOff{me.pos.x - p0.x, me.pos.z - p0.z, rt}; }
  Sim.t = rt; acc += dt;
  while (acc >= TICK) {
    acc -= TICK; tickCount++;
    if (me.dive) {
      XZ p = diveAt(*me.dive, rt); const DiveOff off = diveOff ? *diveOff : DiveOff{0, 0, rt};
      double kd = 1 - smooth01((rt - off.t) / 0.25);
      me.vel = V3((p.x + off.x * kd - me.pos.x) / TICK, 0, (p.z + off.z * kd - me.pos.z) / TICK);
      me.pos = V3(p.x + off.x * kd, 0, p.z + off.z * kd);
      if (rt >= me.dive->tDone) { me.dive.reset(); me.vel = V3(0, 0, 0); }
    } else driveHuman(me, myIn, TICK);
    if (tickCount % netEvery(N) == 0)
      F.send.push_back(Json::obj({{"k", "in"}, {"mx", myIn.mx}, {"mz", myIn.mz}, {"aim", Json::obj({{"x", myIn.aim.x}, {"z", myIn.aim.z}})},
        {"x", me.pos.x}, {"z", me.pos.z}, {"vx", me.vel.x}, {"vz", me.vel.z}, {"g", N.gen},
        {"lag", jsRound((netInterp(N) + N.rtt / 2 + 0.04) * 1000) / 1000}, {"h", me.alt > 0.005 ? r3(me.alt) : 0}, {"hk", 0}}));
  }
  me.prev = V3(me.pos.x, me.alt, me.pos.z);
  Clock.tickStart = F.tickStart; Clock.span = F.span;
  return F;
}

}  // namespace pickle
