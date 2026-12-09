#include "pickle/game/matchflow.h"
#include "pickle/game/shop.h"

#include <algorithm>
#include <cctype>
#include <cmath>

#include "pickle/game/camera.h"
#include "pickle/game/career.h"
#include "pickle/game/profile.h"
#include "pickle/game/ranking.h"
#include "pickle/game/settings.h"

namespace pickle {

namespace {
std::string upper(std::string s) { for (auto& c : s) c = char(std::toupper((unsigned char)c)); return s; }   // (ASCII, like names)
std::string trim(const std::string& s) {
  size_t a = s.find_first_not_of(" \t\n\r"), b = s.find_last_not_of(" \t\n\r");
  return a == std::string::npos ? "" : s.substr(a, b - a + 1);
}
const char* sigName(const std::string& id) {
  if (id == "freeze") return "Freeze";
  if (id == "feather") return "Feather Drop";
  if (id == "thunder") return "Thunder Smash";
  if (id == "moon") return "Moonball";
  if (id == "banana") return "Banana Drive";
  return "Super Strike";
}
std::string celebClip(const Json& look) {
  const Json& c = look["celeb"];
  for (auto& x : CELEBS) if (c.isStr() && c.s() == x.id) return x.clip;
  return CELEBS[0].clip;
}
std::string emoteText(const std::string& id) { for (auto& e : EMOTES) if (e.first == id) return e.second; return ""; }
}  // namespace

Json eventJson(const Event& e) {
  static const char* BOOLS[] = {"legal", "sideOut", "secondServer", "final", "crown", "dethroned", "practice", "tutorial", "dive", "live"};
  if (e.type == "ball") {   // {type:'ball', e:{type, f, x, y | z, impact}} (the physics event, as physics.js makes it)
    static const char* EVK[] = {"bounce", "net", "tape", "wall"};
    const int kind = e.num("kind"); auto n = [&](const char* k) { auto it = e.n.find(k); return it == e.n.end() ? Json() : Json(it->second); };
    Json be = Json::obj({{"type", EVK[kind]}, {"f", n("f")}, {"x", n("x")}});
    if (kind == 0) { be.set("z", n("z")); be.set("impact", n("impact")); }
    else if (kind == 3) { be.set("y", n("y")); be.set("z", n("z")); be.set("impact", n("impact")); }
    else be.set("y", n("y"));
    return Json::obj({{"type", "ball"}, {"e", be}});
  }
  if (e.type == "in") {   // {type:'in', call:{in, [reason], margin, x, z}} (rules.js: emit('in', {call:Match.lastCall}))
    Json c = Json::obj({{"in", true}});
    if (e.s.count("reason")) c.set("reason", e.s.at("reason"));
    c.set("margin", e.n.at("margin")); c.set("x", e.n.at("x")); c.set("z", e.n.at("z"));
    return Json::obj({{"type", "in"}, {"call", c}});
  }
  Json o = Json::obj({{"type", e.type}});
  for (auto& [k, v] : e.n) {
    bool isBool = false; for (auto* b : BOOLS) if (k == b) isBool = true;
    o.set(k, isBool ? Json(v != 0) : Json(v));
  }
  for (auto& [k, v] : e.s) o.set(k, v);
  if (e.type == "hit" && Sim.lastContact) {   // info = Sim.lastContact: the contact + the shot it made (sim.js applyHit)
    const LastContact& c = *Sim.lastContact; const ShotResult& s = c.shot;
    auto v3 = [](const V3& v) { return Json::obj({{"x", v.x}, {"y", v.y}, {"z", v.z}}); };
    Json in = Json::obj({{"side", c.side}, {"p", v3(c.p)}, {"t", c.t}, {"faceSide", c.faceSide}, {"type", strokeName(s.type)}, {"dtc", s.dtc}, {"qT", s.qT},
      {"sweet", s.sweet}, {"edge", s.edge}, {"lx", s.lx}, {"ly", s.ly}, {"drive", s.drive}, {"curve", s.curve}});
    if (s.charge) in.set("charge", *s.charge);
    if (!s.serveZone.empty()) in.set("serveZone", s.serveZone);
    if (s.dive) in.set("dive", true);
    in.set("v", v3(s.v)); in.set("w", v3(s.w)); in.set("power", s.power);
    in.set("target", s.target ? Json::obj({{"x", s.target->x}, {"z", s.target->z}}) : Json::null());
    if (!s.sig.empty()) in.set("sig", s.sig);
    o.set("info", in);
  }
  if (e.type == "rallyEnd" && !e.n.count("tutorial")) o.set("games", Json::array({Match.games[0], Match.games[1]}));
  return o;
}

bool MatchFlow::isLocal(int idx) const { return std::find(g.local.begin(), g.local.end(), idx) != g.local.end(); }
const Json& MatchFlow::look(int idx) const {
  static const Json none = Json::object();
  return idx >= 0 && idx < int(g.looks.size()) ? g.looks[idx] : none;
}

FlowOut MatchFlow::handle(const std::vector<Event>& events, Json& S) {
  std::vector<Json> js; js.reserve(events.size());
  for (auto& e : events) js.push_back(eventJson(e));
  return handle(js, S);
}

FlowOut MatchFlow::handle(const std::vector<Json>& events, Json& S) {
  FlowOut out;
  auto say = [&](std::string t, std::string sub, std::string kind) { out.callouts.push_back({std::move(t), std::move(sub), std::move(kind)}); };
  const bool playing = g.mode != "local" && g.mode != "watch";
  auto bump = [&](const char* key) { S["prof"].set(key, jsOr(S["prof"][key], 0).toNumber() + 1); };   // P.x = (P.x || 0) + 1
  for (const Json& e : events) {
    const std::string type = e["type"].toString();
    const int side = e["side"].toInt32(), idx = e["idx"].isNum() ? e["idx"].toInt32() : side;
    if (type == "hit") out.trailFrom.push_back(idx);
    else if (type == "rallyEnd" && !e["tutorial"].truthy()) {
      int w = e["winner"].toInt32();
      if (w >= 0 && w < int(Sim.players.size()))
        for (auto& p : Sim.players) { const Json& fx2 = look(p.idx)["winFx"]; if (p.side == w && fx2.truthy()) out.winFx.push_back({p.idx, fx2.toString()}); }
    }
    const Json& inf = e["info"];
    if (g.mode == "tutorial") {   // practice: effects + the tutorial's own feedback, no match messages
      if (type == "hit") { if (g.shake) fx.shake = shakeOnHit(fx.shake, jsOr(inf["power"], 0).toNumber(), inf["type"] == Json("overhead")); out.hitPopups.push_back(idx); }
      continue;
    }
    if (type == "hit") {
      if (g.shake) fx.shake = shakeOnHit(fx.shake, jsOr(inf["power"], 0).toNumber(), inf["type"] == Json("overhead"));
      out.hitPopups.push_back(idx);
      if (isLocal(e["idx"].toInt32()) && e["idx"].isNum() && playing && inf.truthy()) {   // the counters behind the titles
        if (!inf["edge"].truthy() && inf["sweet"].toNumber() >= 0.85 && inf["qT"].toNumber() >= 0.9) bump("perf");
        if (inf["dive"].truthy()) bump("dives");
        my.hits++;
        if (!inf["edge"].truthy() && std::abs(inf["dtc"].isNullish() ? 1 : inf["dtc"].toNumber()) <= 0.05) my.perfect++;
        my.best = jsMax(my.best, jsOr(inf["power"], 0).toNumber());
      }
      for (auto& p : Sim.players) if (p.side != side) out.splitSteps.push_back(p.idx);
      if (side >= 0 && side < 2) {
        stats.hits[side]++;
        if (!inf["edge"].truthy() && std::abs(jsOr(inf["dtc"], 1).toNumber()) <= 0.05) stats.perfect[side]++;   // (dtc || 1: like the browser)
        stats.best[side] = jsMax(stats.best[side], jsOr(inf["power"], 0).toNumber());
      }
    } else if (type == "netcord") say("NET CORD", "still in play", "info");
    else if (type == "battle") say("KITCHEN BATTLE!", "swing when the ring closes on the ball", "info");
    else if (type == "emote") {
      int n = e["n"].toInt32(); const Json& em = look(idx)["emotes"];
      std::string t = em.isArr() && n >= 0 && n < int(em.size()) ? emoteText(em[n].toString()) : "";
      static const char* DEF4[] = {"clap", "fire", "oops", "gg"};
      if (t.empty() && n >= 0 && n < 4) t = emoteText(DEF4[n]);
      if (t.empty()) t = "\U0001F44D";
      out.emotes.push_back({idx, t});
    } else if (type == "sig") {
      std::string who = pname(idx); if (who.empty()) who = N(side);
      say(upper(sigName(e["id"].toString())) + "!", who, "serve");
      fx.shake = std::max(fx.shake, 0.02);
      if (isLocal(idx) && playing) bump("sigs");
    } else if (type == "gameOver") {
      fx.slowmo = 1; out.results = gameOver(e["winner"].toInt32(), S);
    } else if (type == "serveSetup") {
      int sv = e["server"].toInt32(), svi = e["serverIdx"].isNum() ? e["serverIdx"].toInt32() : sv;
      bool mine = playing && isLocal(svi);
      int me = g.local.empty() ? -1 : g.local[0];
      bool partner = !mine && playing && me >= 0 && me < int(Sim.players.size()) && Sim.players[me].side == sv;
      std::string hint = g.mode == "local" ? (sv == 0 ? "P1: aim with W A S D · Space to serve" : "P2: aim with the arrows · Enter to serve")
                         : mine ? "Aim at the highlighted box · click to serve" : "";
      int t = Match.target; bool mp = Match.score[sv] >= t - 1 && Match.score[sv] - Match.score[1 - sv] >= 1;
      fx.matchPoint = mp; fx.finale = false; fx.slowmo = 1;
      std::string who = pname(svi); if (who.empty()) who = N(sv);
      int need = int(std::ceil((Match.bestOf ? Match.bestOf : 1) / 2.0)) - 1;
      say(mp ? (Match.games[sv] == need ? "MATCH POINT" : "GAME POINT") : mine ? "YOUR SERVE" : partner ? "PARTNER SERVES" : upper(who) + " TO SERVE",
          mp ? (mine ? "Your serve" : who + " serving")
             : isDoubles() ? std::string(Match.serverNum == 1 ? "First server" : "Second server") + (hint.empty() ? "" : " · " + hint) : hint,
          "serve");
    } else if (type == "rallyEnd") {
      int w = e["winner"].toInt32();
      stats.rallies++; stats.longest = std::max(stats.longest, Match.shots);
      if (e["reason"].toString() != "POINT") stats.faults[1 - w]++; else stats.winners[w]++;
      if (playing) {
        int me = g.local.empty() ? -1 : g.local[0];
        if (me >= 0 && me < int(Sim.players.size())) { if (w == Sim.players[me].side) my.won++; else my.lost++; my.longest = std::max(my.longest, Match.shots); }
      }
      std::string res = e["secondServer"].truthy() ? "Second server"
                      : e["sideOut"].truthy() ? "Side out · " + N(w) + " " + (N(w) == "You" ? "serve" : "serves") : "Point to " + N(w);
      std::string kind = g.mode == "local" ? "info" : w == g.localSide ? "good" : "bad";
      say(e["reason"].toString(), (e["sub"].truthy() ? e["sub"].toString() + " · " : std::string()) + res, kind);
      for (auto& p : Sim.players) out.reacts.push_back({p.idx, p.side == w ? celebClip(look(p.idx)) : "disappoint"});
      int gw = e["gameWon"].isNum() ? e["gameWon"].toInt32() : -1;
      const Json& gm = e["games"];
      if (gw >= 0 && !e["final"].truthy())
        say("GAME " + jsNumberToString(gm[0].toNumber() + gm[1].toNumber()) + " · " + upper(N(gw)),
            "Games " + gm[0].toString() + "–" + gm[1].toString() + " · best of " + std::to_string(Match.bestOf), kind);
      if (e["final"].truthy()) {
        fx.finale = true; fx.finaleWinner = w; fx.slowmo = 0.45;
        say("GAME!", N(w) + " " + (N(w) == "You" ? "win" : "wins") + " the match", kind);
      }
    }
  }
  return out;
}

Results MatchFlow::gameOver(int w, Json& S) {
  Results r;
  int me = g.local.empty() ? -1 : g.local[0];
  int mySide = me >= 0 && me < int(Sim.players.size()) ? Sim.players[me].side : 0;
  bool won = w == mySide, watching = g.mode == "watch", dbl = isDoubles();
  r.won = won; r.watching = watching; r.rematchHidden = watching;
  std::string who = N(w);
  r.title = g.mode == "local" || watching ? who + " win" + (dbl ? "!" : "s!") : won ? "You win!" : who + (dbl ? " win" : " wins");
  r.score = N(0) + " " + std::to_string(Match.score[0]) + " – " + std::to_string(Match.score[1]) + " " + N(1) +
            (Match.bestOf > 1 ? "  (games " + std::to_string(Match.games[0]) + "–" + std::to_string(Match.games[1]) + ")" : "");
  auto pct = [](double v) { return jsNumberToString(jsRound(v * 100)) + "%"; };
  const MatchStats& st = stats;
  r.rows = {{"Hits", std::to_string(st.hits[0]), std::to_string(st.hits[1])}, {"Perfect timing", std::to_string(st.perfect[0]), std::to_string(st.perfect[1])},
            {"Best shot power", pct(st.best[0]), pct(st.best[1])}, {"Rallies won by forcing an error", std::to_string(st.winners[0]), std::to_string(st.winners[1])},
            {"Faults / errors", std::to_string(st.faults[0]), std::to_string(st.faults[1])},
            {"Rallies · longest", std::to_string(st.rallies), std::to_string(st.longest) + " shots"}};
  if (watching) r.sub = "Spectating · stay here to watch their next match";
  else {
    if (g.kind == "career") {
      int t = g.career["t"].toInt32(), i = g.career["i"].toInt32();
      bool okT = t >= 0 && t < int(TOURS.size()), okI = okT && i >= 0 && i < int(TOURS[t].matches.size());
      r.sub = std::string("Career · ") + (okT ? TOURS[t].name : "undefined") + " · " + (okI ? TOURS[t].matches[i].round : "undefined");
    } else if (g.kind == "ranked") r.sub = g.mode == "single" ? "Ranked vs CPU" : dbl ? "Ranked 2v2" : "Ranked match";
    else r.sub = "Match over";
    if (won || g.mode == "local") r.sub += " · great game!";
  }
  Json next = Json::null();
  if (!g.recorded && g.mode != "local" && g.mode != "tutorial") {
    Json& P = S["prof"];
    if (won && dbl) P.set("dblWins", jsOr(P["dblWins"], 0).toNumber() + 1);
    if (won && g.mode == "single" && Sim.cfg.diff == "legend") S["prof"].set("legendWins", jsOr(S["prof"]["legendWins"], 0).toNumber() + 1);
    Json xr = profileMatchEnd(S["prof"], won, Match.score[mySide], g.kind, Sim.cfg.diff);
    Json myJ = Json::obj({{"hits", my.hits}, {"perfect", my.perfect}, {"best", my.best}, {"won", my.won}, {"lost", my.lost}, {"longest", my.longest}});
    profileStatsAdd(S["prof"], won, myJ, stats.winners[mySide], stats.faults[mySide], Sim.t);
    r.prog.push_back("+" + xr["xp"].toString() + " XP" + (xr["levelUp"].truthy() ? " · Level up! Level " + xr["level"].toString() : ""));
    {   // v2.25 coins for a win (profile.js gameOverCoins): a lobby's seats say who is human, else the match's controls
      Json humans = Json::array(), sides = Json::array();
      for (auto& p : Sim.players) {
        sides.push(p.side);
        humans.push(p.idx < int(g.ctrl.size()) && !g.ctrl[size_t(p.idx)].empty() && g.ctrl[size_t(p.idx)] != "ai");
      }
      if (g.humans.isArr()) humans = g.humans;
      Json m = coinsMatchInput(g.mode, g.kind, Sim.cfg.practice, g.hacked, Sim.cfg.diff, humans, sides, mySide);
      m.set("won", won);
      int c = coinsForMatch(m);
      if (!c) { if (!won && g.mode != "watch") r.prog.push_back("Win to earn coins"); }
      else {
        addCoins(S["prof"], c);
        std::string lvl = "Legend+";
        for (auto& d : OPTS()["diff"].elems()) if (d[0].toString() == Sim.cfg.diff) { lvl = d[1].toString(); break; }
        r.prog.push_back("+" + std::to_string(c) + " coins · " + (m["humanOpp"].b() ? std::string("online win") : "win vs " + lvl + " CPU"));
      }
    }
    if (g.kind == "ranked") {
      double oppElo = g.mode == "single" ? (cpuElo(Sim.cfg.diff) ? cpuElo(Sim.cfg.diff) : 850) : (g.peerElo ? *g.peerElo : ELO_START);
      double teamElo = NAN;
      if (g.lobby && g.lobbyElos.truthy() && me >= 0) {   // ranked lobby: the two teams' average ELO
        auto avg = [&](int sd) {
          double sum = 0; int n = 0;
          for (auto& p : Sim.players) if (p.side == sd) { const Json& v = g.lobbyElos[p.idx]; sum += v.isNullish() ? ELO_START : v.toNumber(); n++; }
          return sum / n;
        };
        oppElo = avg(1 - Sim.players[me].side); if (dbl) teamElo = avg(Sim.players[me].side);
      }
      r.ranked = rankedMatchEnd(S, dbl ? "2v2" : "1v1", won, oppElo, teamElo, g.today, g.nowMs);
      for (auto& l : r.ranked->lines) r.prog.push_back(l);
    }
    if (g.kind == "career" && g.career.truthy()) {
      Json c = careerMatchEnd(S["career"], g.career, won);
      if (c.truthy()) { r.prog.push_back(c["msg"].toString()); next = c["next"]; }
    }
  }
  r.careerNext = next;
  r.rematch = g.kind == "career" ? (won && next.truthy() ? "Next match →" : won ? "Play again" : "Try again")
            : g.lobby ? (g.lobbyAuto ? "Queue again" : g.lobbyHost ? "Back to lobby" : "Waiting for the host…") : "Rematch";
  r.rematchDisabled = g.lobby && !g.lobbyHost && !g.lobbyAuto;
  r.lost = !(won || g.mode == "local" || watching);
  if (!g.recorded && !g.hacked && g.modeId.empty()) r.recordMatch = true;
  g.recorded = true;
  Match.state = MState::Over;
  return r;
}

IntroCard MatchFlow::introCard(int idx, Json& S) {
  IntroCard c; c.idx = idx;
  const Json& lk = look(idx);
  bool mine = isLocal(idx), ai = idx < int(g.ctrl.size()) && g.ctrl[idx] == "ai";
  std::string lvl; for (auto& d : OPTS()["diff"].elems()) if (d[0].s() == Sim.cfg.diff) lvl = d[1].s();
  std::string name = trim(lk["nick"].isStr() ? lk["nick"].s() : "");
  if (name.empty()) name = mine ? (!g.accountName.empty() ? g.accountName : S["guestName"].truthy() ? S["guestName"].toString() : "PLAYER") : pname(idx);
  if (name.empty()) name = "Player";
  int me = g.local.empty() ? -1 : g.local[0];
  bool myTeam = me >= 0 && me < int(Sim.players.size()) && idx < int(Sim.players.size()) && Sim.players[me].side == Sim.players[idx].side;
  c.kick = mine ? "You" : ai ? "CPU · " + lvl : myTeam ? "Your partner" : "Opponent";
  c.name = name;
  std::string tid = lk["title"].truthy() ? lk["title"].toString() : "rookie";
  if (mine && !titleOpen(lk["title"].toString(), S["prof"], S["career"], g.isDev)) tid = "rookie";
  c.title = titleName(tid); c.dev = tid == "dev";
  if (mine) {
    Level L = levelOf(S["prof"]["xp"].toNumber()); std::string md = isDoubles() ? "2v2" : "1v1"; Json rec = myRanked(S, md);
    c.meta = "Level " + std::to_string(L.level) + " · " + rankLabel(rec, md, g.meKing) + " · " + rec["elo"].toString() + " ELO" + (md == "2v2" ? " (2v2)" : "");
  } else if (!ai && g.mode != "local") {
    std::optional<double> e = g.lobby ? (idx < int(g.peopleElo.size()) ? g.peopleElo[idx] : std::nullopt) : g.peerElo;
    if (e) c.meta = getRank(*e)["name"].toString() + " · " + jsNumberToString(*e) + " ELO";
  }
  c.phrase = lk["phrase"].truthy() ? "\"" + lk["phrase"].toString() + "\"" : "";
  c.clip = celebClip(lk);
  return c;
}

std::optional<IntroCard> MatchFlow::introStart(Json& S) {
  intro.reset();
  if (g.mode == "tutorial" || g.mode == "watch" || Sim.cfg.practice) return std::nullopt;
  intro = Intro{Sim.players.size() > 2 ? std::vector<int>{0, 2, 1, 3} : std::vector<int>{0, 1}};
  return introCard(intro->list[0], S);
}
std::optional<IntroCard> MatchFlow::introUpdate(double dt, Json& S, bool* ended) {
  if (ended) *ended = false;
  if (!intro) return std::nullopt;
  intro->t += dt;
  if (intro->t >= intro->per) {
    intro->i++; intro->t = 0;
    if (intro->i >= intro->list.size()) { intro.reset(); if (ended) *ended = true; return std::nullopt; }
    return introCard(intro->list[intro->i], S);
  }
  return std::nullopt;
}

}  // namespace pickle
