#include "pickle/game/modes_flow.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/game/settings.h"
#include "pickle/game/setup.h"
#include "pickle/game/survival.h"

namespace pickle {

std::string esc0(const std::string& s) {
  std::string o; o.reserve(s.size());
  for (char c : s) {
    switch (c) {
      case '&': o += "&amp;"; break; case '<': o += "&lt;"; break; case '>': o += "&gt;"; break;
      case '"': o += "&quot;"; break; case '\'': o += "&#39;"; break; default: o += c;
    }
  }
  return o;
}
static std::string num(double v) { return Json(v).toString(); }
static std::string noCrown(std::string s) {   // .replace('👑 ', '') (the first one)
  const std::string c = "\xF0\x9F\x91\x91 "; auto p = s.find(c); if (p != std::string::npos) s.erase(p, c.size()); return s;
}
static std::string crown() { return "\xF0\x9F\x91\x91 "; }

std::string survivalLabel(int round) {
  const std::string id = survivalDiff(round);
  for (auto& d : OPTS()["diff"].elems()) if (d[0].toString() == id) return d[1].toString();
  return "Legend+" + num(round - 8);
}

// ---------------------------------------------------------------- the modes' starts
Json Modes::kocStart(const Json& S, const std::function<double()>& random) {
  KocRun K; K.pool = KOC_NAMES;
  if (random) for (size_t i = K.pool.size(); i > 1; i--) std::swap(K.pool[i - 1], K.pool[size_t(std::floor(random() * double(i)))]);
  koc = K;
  const std::string nm = K.pool[0];
  return Json::obj({{"modeId", "koc"}, {"diff", S["diff"]}, {"map", S["venue"]}, {"weather", true}, {"oppNames", Json::array({nm, nm})},
    {"modeCfg", Json::obj({{"koc", true}, {"target", KOC_TARGET}})}});
}
Json Modes::survStart(int round) {
  survRound = round;
  const std::string nm = AI_NAMES[size_t(round * 5) % AI_NAMES.size()];
  return Json::obj({{"modeId", "survival"}, {"diff", survivalDiff(round)}, {"map", "random"}, {"weather", true}, {"oppNames", Json::array({nm, nm})},
    {"modeCfg", Json::obj({{"rally", true}, {"winBy", 1}, {"target", SURV.target}})}, {"survival", Json::obj({{"round", round}})}});
}
Json Modes::miniOpts(const Json& S) {
  return Json::obj({{"modeId", "mini"}, {"format", S["format"]}, {"diff", S["diff"]}, {"map", S["venue"]}, {"weather", true},
    {"modeCfg", Json::obj({{"mini", true}, {"rally", true}, {"target", MINI.target}, {"speed", MINI.speed}})}});
}

// ---------------------------------------------------------------- King of the Court
void Modes::kocNames(FlowGame& g) const {
  if (!koc || !Sim.cfg.koc) return;
  const std::string& opp = koc->pool[size_t(koc->n - 1) % koc->pool.size()];
  g.names = {(Match.king == 0 ? crown() : "") + "You", (Match.king == 1 ? crown() : "") + opp};
  g.pnames = g.names;
}
std::optional<Hint> Modes::kocNextChallenger(FlowGame& g) {
  if (!koc) return std::nullopt;
  KocRun& K = *koc; K.n++; K.beaten++;
  const std::string nm = K.pool[size_t(K.n - 1) % K.pool.size()];
  static const char* COLS[6] = {"#e63946", "#2a9d8f", "#f4a261", "#7c3aed", "#1d4ed8", "#22c55e"};
  Athlete& a = Sim.players[1];
  Json look = aiLookFor(nm + std::to_string(K.n), COLS[K.n % 6], aiLookDefaults()["shorts"].s());
  look.set("height", a.look.height);   // same size: the sim's reach stays the same
  Look L = a.look; L.paddleShape = look["paddleShape"].toString(); L.sig = look["sig"].isStr() ? look["sig"].s() : L.sig;
  setAthleteLook(a, L);
  if (g.looks.size() > 1) g.looks[1] = look;
  kocNames(g);
  return Hint{"<b>Next challenger: " + esc0(nm) + "</b><br>Challenger " + std::to_string(K.n) + " · " +
    (Match.king == 0 ? std::string("you hold the court") : esc0(noCrown(g.names[1])) + " holds the court"), 4};
}

// ---------------------------------------------------------------- per-player stats + mode events
std::vector<Hint> Modes::onStart(FlowGame& g) {
  pstats.assign(Sim.players.size(), PStat{}); lastHit[0] = lastHit[1] = -1; mvp.reset(); replayHintShown = false;
  std::vector<Hint> h;
  if (g.modeId == "koc") kocNames(g);
  if (g.modeId == "survival" && survRound) { g.names[1] = "Round " + std::to_string(*survRound) + " · " + g.names[1]; g.pnames = g.names; }
  if (g.modeId == "mini") h.push_back({"<b>Mini Pickleball</b><br>Smaller court, faster game · rally scoring: every rally is a point · first to " + num(MINI.target), 6});
  if (g.modeId == "koc") h.push_back({"<b>King of the Court</b><br>" + noCrown(g.names[1]) + " holds the court. Win a rally to take it, then win rallies as king for crowns.<br>The challenger serves · first to " + std::to_string(KOC_TARGET) + " crowns", 8});
  if (g.modeId == "survival" && survRound) h.push_back({"<b>Survival · round " + std::to_string(*survRound) + "</b><br>" + survivalLabel(*survRound) + " opponent · rally scoring to " + std::to_string(SURV.target) + " · lose once and it's over", 6});
  return h;
}

ModesOut Modes::onEvent(const Json& e, FlowGame& g) {
  ModesOut out; if (pstats.empty()) return out;
  const std::string type = e["type"].toString();
  auto P = [&](int i) -> PStat* { return i >= 0 && i < int(pstats.size()) ? &pstats[size_t(i)] : nullptr; };
  if (type == "hit" && !e["idx"].isNullish() && P(e["idx"].toInt32())) {
    const int idx = e["idx"].toInt32(); P(idx)->hits++; lastHit[e["side"].toInt32() & 1] = idx;
    const Json& inf = e["info"];
    if (inf.truthy() && !inf["edge"].truthy() && inf["sweet"].toNumber() >= 0.85) P(idx)->sweet++;
  } else if (type == "serveSetup") {
    lastHit[0] = lastHit[1] = -1;
    if (koc && koc->swap && Sim.cfg.koc) { koc->swap = false; if (auto h = kocNextChallenger(g)) { out.hints.push_back(*h); out.swapped = true; } }
  } else if (type == "rallyEnd" && !e["tutorial"].truthy() && !e["practice"].truthy()) {
    if (!replayHintShown && (g.mode == "single" || g.mode == "local") && !e["final"].truthy()) { replayHintShown = true; out.replayHint = true; }
    const int w = e["winner"].toInt32(), lw = lastHit[w & 1], ll = lastHit[(1 - w) & 1];
    if (e["reason"].toString() == "POINT") { if (lw >= 0 && P(lw)) P(lw)->winners++; }
    else if (ll >= 0 && P(ll)) P(ll)->errors++;
    else { const int srv = Match.serverIdx; if (P(srv) && Sim.players[size_t(srv)].side != w) P(srv)->errors++; }
    if (Sim.cfg.koc) {
      const std::string opp = noCrown(g.names[1]); const int n = koc ? koc->n : 0;
      kocNames(g);
      if (!e["final"].truthy()) {
        const int king = e["king"].toInt32(); const std::string kind = king == 0 ? "good" : "bad";
        if (e["crown"].truthy()) out.later.push_back({0.9, "CROWN!", (king == 0 ? std::string("You hold") : opp + " holds") + " the court · " + std::to_string(Match.score[king & 1]) + " / " + std::to_string(Match.target), kind, n});
        else if (e["dethroned"].truthy()) out.later.push_back({0.9, king == 0 ? "YOU TAKE THE COURT!" : "DETHRONED", king == 0 ? std::string("Now win rallies as king for crowns") : opp + " is the new king", kind, n});
        else out.later.push_back({0.9, "", "", "", n});   // (nothing to say: an empty text)
      }
      if (w == 0 && !e["final"].truthy() && koc) koc->swap = true;   // the beaten computer player leaves; the next one walks on
    }
  }
  return out;
}
void Modes::quit() { koc.reset(); survRound.reset(); mvp.reset(); }

ModeResults Modes::gameOver(const FlowGame& g, bool won, Json& S, bool hasReplay) {
  ModeResults r; r.showReplay = hasReplay;
  Json& P = S["prof"];
  auto best = [&](const char* k) { return jsOr(P[k], 0).toNumber(); };
  if (g.modeId == "koc" && koc) {
    const int beaten = koc->beaten + (won ? 1 : 0);
    if (beaten > best("kocBest")) P.set("kocBest", beaten);
    r.sub = "King of the Court · " + std::to_string(beaten) + " challenger" + (beaten == 1 ? "" : "s") + " beaten · best " + num(best("kocBest"));
    r.rematch = "Play again";
  } else if (g.modeId == "survival" && survRound) {
    const int rd = *survRound;
    if (won) {
      if (rd > best("survBest")) P.set("survBest", rd);
      r.title = "Round " + std::to_string(rd) + " cleared!";
      r.sub = "Survival · next: round " + std::to_string(rd + 1) + " (" + survivalLabel(rd + 1) + ")";
      r.rematch = "Next round \xE2\x86\x92";
    } else {
      r.title = "Knocked out in round " + std::to_string(rd);
      r.sub = "Survival · you cleared " + std::to_string(rd - 1) + " round" + (rd == 2 ? "" : "s") + " · best " + num(best("survBest"));
      r.rematch = "Start again";
    }
  } else if (g.modeId == "mini") r.sub = std::string("Mini Pickleball") + (won ? " · great game!" : "");
  return r;
}
std::optional<Json> Modes::rematch(const FlowGame& g, const Json& S, const std::function<double()>& random) {
  if (g.modeId == "koc") return kocStart(S, random);
  if (g.modeId == "survival" && survRound) {
    const int me = g.local.empty() ? 0 : g.local[0];
    const bool won = me < int(Sim.players.size()) && Match.pendingWinner == Sim.players[size_t(me)].side;
    return survStart(won ? *survRound + 1 : 1);
  }
  return std::nullopt;
}

// ---------------------------------------------------------------- the MVP vote
constexpr double MVP_WAIT = 15;
double Modes::mvpScore(int i) const {
  if (i < 0 || i >= int(pstats.size())) return 0;
  const PStat& p = pstats[size_t(i)];
  return p.hits + 3 * p.winners - 2 * p.errors + p.sweet * 0.5;
}
void Modes::mvpStart(const FlowGame& g, double now, const std::function<double()>& random) {
  if (!isDoubles() || g.mode == "watch" || g.mode == "tutorial" || pstats.empty()) { mvp.reset(); return; }
  const bool online = g.mode == "host" || g.mode == "guest";
  mvp = Mvp{}; mvp->end = now + MVP_WAIT * 1000; mvp->online = online;
  for (int i = 0; i < int(Sim.players.size()); i++) {
    const bool cpu = Sim.ctrl[size_t(i)] == "ai", local2 = g.mode == "local" && !g.local.empty() && i != g.local[0];
    if ((cpu && (!online || g.mode == "host")) || local2) mvp->votes[i] = mvpPick(i, random);
  }
}
int Modes::mvpPick(int voter, const std::function<double()>& random) const {
  int best = -1; double bs = -1e9;
  for (int i = 0; i < int(Sim.players.size()); i++) { if (i == voter) continue; double sc = mvpScore(i) + random() * 3; if (sc > bs) { bs = sc; best = i; } }
  return best;
}
bool Modes::mvpAllIn() const {
  for (int i = 0; i < int(Sim.players.size()); i++) if (!mvp->votes.count(i)) return false;
  return true;
}
static bool hasIdx(const FlowGame& g, int i) { return std::find(g.local.begin(), g.local.end(), i) != g.local.end(); }
static void mvpAward(const Mvp& M, const FlowGame& g, Json& S) {
  if (hasIdx(g, M.win) && g.mode != "local") S["prof"].set("mvps", jsOr(S["prof"]["mvps"], 0).toNumber() + 1);
}
std::vector<Json> Modes::mvpVote(int i, const FlowGame& g, Json& S) {
  std::vector<Json> send;
  if (!mvp || mvp->done || mvp->mine) return send;
  const int me = g.local.empty() ? 0 : g.local[0]; if (i == me) return send;
  mvp->mine = i; mvp->votes[me] = i;
  if (g.mode == "guest") send.push_back(Json::obj({{"k", "mvpv"}, {"v", i}}));
  if (!mvp->online && mvp->votes.size() >= Sim.players.size()) for (auto& m : mvpFinish(g, S)) send.push_back(m);
  return send;
}
std::vector<Json> Modes::mvpFinish(const FlowGame& g, Json& S) {
  std::vector<Json> send;
  if (!mvp || mvp->done) return send;
  Mvp& M = *mvp;
  std::vector<int> tally(Sim.players.size(), 0);
  for (auto& [voter, v] : M.votes) if (v >= 0 && v < int(tally.size())) tally[size_t(v)]++;
  int win = 0;
  for (int i = 0; i < int(tally.size()); i++) if (tally[size_t(i)] > tally[size_t(win)] || (tally[size_t(i)] == tally[size_t(win)] && mvpScore(i) > mvpScore(win))) win = i;
  M.done = true; M.win = win; M.tally = tally;
  if (g.mode == "host") { Json t = Json::array(); for (int n : tally) t.push(n); send.push_back(Json::obj({{"k", "mvp"}, {"win", win}, {"tally", t}})); }
  mvpAward(M, g, S);
  return send;
}
std::vector<Json> Modes::mvpTick(const FlowGame& g, double now, Json& S) {
  if (!mvp || mvp->done) return {};
  if (!mvp->online || g.mode == "host") { if (now >= mvp->end || mvpAllIn()) return mvpFinish(g, S); }
  return {};
}
std::vector<Json> Modes::mvpNet(const Json& m, const FlowGame& g, Json& S) {
  const std::string k = m["k"].toString();
  if (k == "mvpv" && g.mode == "host" && mvp && !mvp->done && !m["_idx"].isNullish() && !(m["v"] == m["_idx"])) {
    mvp->votes[m["_idx"].toInt32()] = m["v"].toInt32();
    if (mvpAllIn()) return mvpFinish(g, S);
  } else if (k == "mvp" && g.mode == "guest" && mvp && !mvp->done) {
    mvp->done = true; mvp->win = m["win"].toInt32(); mvp->tally.clear();
    if (m["tally"].isArr()) for (auto& x : m["tally"].elems()) mvp->tally.push_back(x.toInt32());
    mvpAward(*mvp, g, S);
  }
  return {};
}

// ---------------------------------------------------------------- Target Practice
void TargetGame::start(const std::function<double()>& random) {
  stop();
  on = true; score = 0; combo = 0; left = TARGET.time; over = false; hits = 0; shots = 0; list.clear(); feedback.clear();
  for (int i = 0; i < TARGET.count; i++) {
    list.push_back(Target{TARGET.sizes[i % 3][0], TARGET.sizes[i % 3][1]});
    place(list.size() - 1, random);
  }
}
void TargetGame::stop() { list.clear(); on = false; }
void TargetGame::place(size_t ti, const std::function<double()>& random) {   // somewhere on the far half, not on another target
  Target& t = list[ti];
  for (int k = 0; k < 30; k++) {
    const double x = (random() * 2 - 1) * (HW - t.r - 0.1), z = -(0.6 + t.r + random() * (HL - 1.2 - 2 * t.r));
    bool ok = true;
    for (size_t j = 0; j < list.size(); j++) if (j != ti && !(std::hypot(list[j].x - x, list[j].z - z) > list[j].r + t.r + 0.3)) { ok = false; break; }
    if (ok) { t.x = x; t.z = z; break; }
  }
  t.pop = 0;
}
bool TargetGame::update(double dt, Json& S) {
  if (!on) return false;
  for (auto& t : list) t.pop = std::min(1.0, t.pop + dt * 4);
  if (over) return false;
  left -= dt;
  if (left <= 0) {
    left = 0; over = true;
    const double best = jsOr(S["prof"]["targetBest"], 0).toNumber();
    if (score > best) S["prof"].set("targetBest", score);
    feedback = "<span class=\"good\">Time! " + num(score) + " points" + (score > best ? std::string(" · new best!") : " · best " + num(best)) + "</span>";
    return true;
  }
  return false;
}
double TargetGame::streak() const { return std::min(3.0, 1 + std::floor(std::max(0, combo - 1) / 2.0) * 0.5); }
void TargetGame::onIn(const Call& call, bool hasCall, const std::function<double()>& random) {
  if (!on || over || !hasCall) return;
  shots++;
  int hit = -1; bool eye = false;
  for (size_t i = 0; i < list.size(); i++) {
    const double d = std::hypot(call.x - list[i].x, call.z - list[i].z);
    if (d <= list[i].r + CONTACT_R) { hit = int(i); eye = d <= list[i].r * 0.25; break; }
  }
  if (hit < 0) { combo = 0; feedback = "<span class=\"bad\">In, but no target · streak reset</span>"; return; }
  combo++; hits++;
  const double mult = std::min(3.0, 1 + std::floor((combo - 1) / 2.0) * 0.5), pts = jsRound(list[size_t(hit)].pts * (eye ? 2 : 1) * mult);
  score += pts;
  feedback = "<span class=\"good\">" + std::string(eye ? "BULLSEYE! " : "Target! ") + "+" + num(pts) + (mult > 1 ? " (streak x" + num(mult) + ")" : std::string()) + "</span>";
  place(size_t(hit), random);
}
void TargetGame::onMiss() { if (on && !over) combo = 0; }

}  // namespace pickle
