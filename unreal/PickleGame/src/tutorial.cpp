#include "pickle/game/tutorial.h"

#include <algorithm>
#include <cmath>

#include "pickle/constants.h"
#include "pickle/physics.h"

namespace pickle {

static std::string num(double v) { return Json(v).toString(); }

Feed feedOf(const std::string& k) {
  if (k == "deep") return {-(HL + 0.2), 0.8 * BODY_S, 1, 2.4, 4.2, 1.05, 1.45, 15};
  if (k == "high") return {-(HL + 0.2), 1.35 * BODY_S, 1, 1.2, 2.8, 1.45, 2.0, 5};
  if (k == "dink") return {-(KITCHEN + 0.5), 0.42, 1, 0.7, 1.5, 0.9, 1.25, -10};
  if (k == "volley") return {-(KITCHEN + 1.6), 1.05 * BODY_S, 0, -3.2, -1.6, 0.75, 1.1, 10};
  return {-(HL + 0.2), 0.85 * BODY_S, 1, 1.8, 3.6, 0.95, 1.35, 20};   // ground
}

const std::vector<TutStep>& tutSteps() {
  // (positions use the court size when the list is first built: the tutorial always plays on a regulation court)
  static const std::vector<TutStep> steps = {
    {"move", "Move around", 3, "", "", false, false, 0, std::nullopt, "Use <kbd>W A S D</kbd> or the <kbd>arrow keys</kbd> to run. Step into each <b>glowing ring</b>. (In rallies, once you get <b>close</b> to the ball your player is pulled onto the right spot.)"},
    {"hit", "Hit the ball", 3, "ground", "", false, false, 0, XZ{0, HL - 0.8},
      "The machine sends you a ball. Move toward it; when you are close, your player <b>slides into position by themselves</b>. Then the hit: <b>hold</b> <kbd>Space</kbd> (or the mouse button) to charge, and <b>let go just before the ball reaches you</b>. A short tap is a soft shot, a full charge (the bar under you) hits hard. Get 3 back over the net."},
    {"aim", "Aim your shot", 3, "ground", "deep", false, false, 0, XZ{0, HL - 0.8},
      "Move the <b>mouse</b>: the yellow ring on the far court is where your shot goes. Put the ring inside the <b>highlighted box</b> and land 3 shots there."},
    {"serve", "Serve", 2, "", "", true, false, 0, std::nullopt,
      "Serves are <b>underhand</b> and go <b>diagonally</b>, past the kitchen, into the highlighted box. Aim the ring into the box, then <b>hold</b> to fill the serve bar on the side and <b>let go in the green</b> zone (a little above the middle). Land 2 serves."},
    {"return", "The two-bounce rule", 2, "deep", "", false, false, 2, XZ{0.6, HL - 0.2},
      "The serve and the return of serve must <b>bounce before they are hit</b>. Pretend this ball is a serve: <b>let it bounce</b>, then return it. Do it twice."},
    {"dink", "Dinks at the kitchen", 3, "dink", "kitchen", false, false, 0, XZ{0.3, KITCHEN + 0.35},
      "The <b>kitchen</b> is the zone next to the net. Near the net, aim the ring <b>inside their kitchen</b>: you play a soft <b>dink</b> that drops low over the net and is hard to attack. Land 3 dinks in the box."},
    {"volley", "Volleys", 2, "volley", "", false, false, 0, XZ{0.3, KITCHEN + 0.35},
      "A <b>volley</b> is hitting the ball <b>before it bounces</b>. You may volley, but <b>never with your feet in the kitchen</b> (or touching its line). Stay behind the line and volley 2 balls back in."},
    {"power", "Power drive", 2, "high", "", false, false, 0, XZ{0, HL - 1.6},
      "When a ball <b>sits up high</b>, punish it! Hold <kbd>Shift</kbd> (or use <b>right-click</b>) as you swing for a <b>POWER</b> drive: fast and flat, but the timing window is tighter. Land 2 drives in."},
    {"curve", "Curve shots", 2, "ground", "", false, false, 0, XZ{0, HL - 0.8},
      "Hold <kbd>Q</kbd> to <b>curve left</b> or <kbd>E</kbd> to <b>curve right</b> while you swing. Sidespin bends the ball through the air and makes it kick on the bounce. Land 2 curve shots in."},
    {"scoring", "Score calls", 3, "", "", false, true, 0, std::nullopt,
      "Before every serve the server <b>calls the score</b>: their own score first, then the other side's, and in doubles the <b>server number</b> (1 or 2). In singles you serve from the <b>right</b> court when your score is even and the <b>left</b> when it's odd. Answer 3 questions."},
    {"done", "You're ready!", 0, "", "", false, false, 0, std::nullopt,
      "That's everything: move, time, aim, serve, let the return bounce, dink at the kitchen, volley from behind the line, and attack high balls with power or curve. Good luck against the AI!"},
  };
  return steps;
}

const std::vector<std::pair<std::string, std::string>> FREE_FEEDS = {
  {"target", "Targets"}, {"mixed", "Mixed"}, {"ground", "Groundstrokes"}, {"dink", "Dinks"}, {"volley", "Volleys"}, {"high", "High balls"}, {"serve", "Serves"}};

XZ ringSpot(int i) {
  const XZ spots[3] = {{-1.6, HL - 1.0}, {1.8, KITCHEN + 1.6}, {-0.6, KITCHEN + 0.5}};
  return spots[i % 3];
}

// ---------------------------------------------------------------- zones
void Tutorial::setZone(const std::string& kind) {
  if (kind == "deep") zoneRect = zoneSide ? ZoneRect{0.3, HW, -HL, -(KITCHEN + 2.0)} : ZoneRect{-HW, -0.3, -HL, -(KITCHEN + 2.0)};
  else if (kind == "kitchen") zoneRect = ZoneRect{-HW, HW, -KITCHEN, -0.15};
  else zoneRect.reset();
}
bool Tutorial::inZone(double x, double z) const {
  if (!zoneRect) return true;
  const ZoneRect& r = *zoneRect;
  return x >= r.x0 - CONTACT_R && x <= r.x1 + CONTACT_R && z >= r.z0 - CONTACT_R && z <= r.z1 + CONTACT_R;
}

// ---------------------------------------------------------------- ball machine
// Find a feed whose ball meets the player at the wanted height on their forehand side.
void Tutorial::feed(const std::string& kind) {
  const Feed F = feedOf(kind); const Athlete& a = Sim.players[0]; const V3 r = rightOf(a);
  const double meetX = clamp(a.pos.x + r.x * 0.72 * BODY_S, -HW + 0.3, HW - 0.3), meetZ = a.pos.z - 0.12;
  const V3 from{clamp(meetX * 0.4, -HW + 0.5, HW - 0.5), 0.95, F.fromZ};
  machinePos = {from.x, 0, from.z - 0.25}; machineYaw = std::atan2(meetX - from.x, meetZ - from.z);
  std::optional<Shot> best; double bc = 1e9;
  for (int i = 0; i <= 5; i++) for (int j = 0; j <= 3; j++) {
    const double d = lerp(F.land0, F.land1, i / 5.0), T = lerp(F.T0, F.T1, j / 3.0);
    const double tz = clamp(meetZ - d, 0.25, HL - 0.25);
    const double tx = from.x + (meetX - from.x) * (tz - from.z) / (meetZ - from.z);
    const V3 fdir = vnorm(V3{tx - from.x, 0, tz - from.z}), spin = vscale(V3{fdir.z, 0, -fdir.x}, F.spin);
    const Shot sol = solveShot(from, tx, tz, T, spin, 0.25);
    if (sol.err > 0.1) continue;
    Ball b = makeBall(); b.p = from; b.v = sol.v; b.w = sol.w;
    const Path pred = predictPath(b, 3.5, 1.0 / 240, 2);
    bool found = false; double hy = 0; int hnb = 0;   // height + bounce count where the ball crosses the player's depth
    for (size_t k = 1; k < pred.pts.size(); k++) {
      const PathPt &p0 = pred.pts[k - 1], &p1 = pred.pts[k];
      if (p0.z < meetZ && p1.z >= meetZ) { found = true; hy = p1.y; hnb = p1.nb; break; }
    }
    if (!found || hnb != F.nb || pred.net) continue;
    const double c = std::abs(hy - F.meet);
    if (c < bc) { bc = c; best = sol; }
  }
  if (!best) best = solveShot(from, meetX, clamp(meetZ - 2.5, 0.3, HL - 0.3), 1.1, V3{}, 0.25);
  Ball& ball = Sim.ball;
  ball.p = from; ball.v = best->v; ball.w = best->w; ball.rolling = false; ball.active = true; ball.hitCd = 0; ball.netCd = 0;
  Sim.prevBall = ball;
  Match.state = MState::Rally; Match.lastHitter = 1; Match.shots = free ? 3 : (tutSteps()[size_t(step)].shots ? tutSteps()[size_t(step)].shots : 3);
  Match.bounces = 0; Match.sinceHit = 0; Match.lastCall.reset();
  for (auto& p : Sim.players) { p.swing.reset(); p.frozen = false; p.volleyT = 0; }
  Attempt at; at.kind = kind; attempt = at;
}

// ---------------------------------------------------------------- flow
void Tutorial::start(Json& S, const Rand& random) {
  on = true; step = 0; count = 0; ringI = 0;
  ringVisible = machineVisible = false; zoneRect.reset();
  if (free) return freeEnter(random);
  enterStep(0, S, random);
}
void Tutorial::stop() {
  if (!on) return;
  on = false; free.reset(); target.stop(); ringVisible = machineVisible = false; zoneRect.reset();
}
void Tutorial::enterStep(int i, Json& S, const Rand& random) {
  step = i; count = 0; attempt.reset(); wait = 0.9; zoneSide = 0;
  const TutStep& st = tutSteps()[size_t(i)]; Athlete& a = Sim.players[0];
  if (st.pos) { a.pos = V3{st.pos->x, 0, st.pos->z}; a.prev = a.pos; a.vel = V3{}; a.dive.reset(); }
  Sim.ball.active = false; Sim.ball.p = V3{0, -1, -HL}; Sim.ball.v = V3{}; a.swing.reset(); a.frozen = false;
  Match.state = MState::Drill;
  setZone(st.zone);
  ringVisible = st.id == "move";
  if (st.id == "move") ringPos = ringSpot(ringI);
  machineVisible = !st.feed.empty();
  if (!st.feed.empty()) { machinePos = {0, 0, feedOf(st.feed).fromZ - 0.25}; machineYaw = 0; }
  if (st.serve) { Match.score[0] = Match.score[1] = 0; Match.server = 0; Match.serverIdx = 0; setupServe(); }
  if (st.id == "done") S.set("tutDone", true);
  render(std::string());
  if (st.quiz) quizNext(random);
}

// v2.2 the score-call quiz (lesson 'scoring')
void Tutorial::quizNext(const Rand& random) {
  quizN++;
  auto r = [&](int n) { return int(std::floor(random() * n)); };
  const int A = r(11), B = r(11), kind = r(4);
  const std::string a = std::to_string(A), b = std::to_string(B);
  if (kind == 0) { quiz.q = "Singles: you're serving and your score is <b>" + a + "</b>. Which court do you serve from?"; quiz.opts = {"Right", "Left"}; quiz.ok = A % 2 == 0 ? "Right" : "Left"; }
  else if (kind == 1) { quiz.q = "Singles: you have <b>" + a + "</b>, they have <b>" + b + "</b>, and you're serving. What do you call?"; quiz.opts = {a + "-" + b, b + "-" + a, a + "-" + b + "-1"}; quiz.ok = a + "-" + b; }
  else if (kind == 2) {
    const int n = 1 + r(2); const std::string ns = std::to_string(n);
    quiz.q = "Doubles: your team has <b>" + a + "</b>, they have <b>" + b + "</b>, and you're the <b>" + (n == 1 ? "first" : "second") + "</b> server. What do you call?";
    quiz.opts = {a + "-" + b + "-" + ns, b + "-" + a + "-" + ns, a + "-" + b + "-" + std::to_string(3 - n)}; quiz.ok = a + "-" + b + "-" + ns;
  } else { quiz.q = "Doubles: what is the call for the very first serve of a game?"; quiz.opts = {"0-0-2", "0-0-1", "0-0"}; quiz.ok = "0-0-2"; }
  for (size_t i = quiz.opts.size() - 1; i > 0; i--) std::swap(quiz.opts[i], quiz.opts[size_t(std::floor(random() * double(i + 1)))]);   // (see the header)
  std::string h = "<div class=\"quizQ\">" + quiz.q + "</div><div class=\"row quizA\">";
  for (auto& o : quiz.opts) h += "<button class=\"btn small\" data-a=\"" + o + "\">" + o + "</button>";
  fb = h + "</div>";
}
int Tutorial::quizAnswer(const std::string& ans) {
  if (ans == quiz.ok) { success("Right: " + quiz.ok + "."); return count < tutSteps()[size_t(step)].need ? 900 : 0; }
  fail("Not quite: it's " + quiz.ok + ".");
  return 1400;
}

// ---------------------------------------------------------------- v2.2 free practice (the ball machine, no lessons)
void Tutorial::freeEnter(const Rand& random) {
  Athlete& a = Sim.players[0];
  a.pos = V3{0, 0, HL - 0.8}; a.prev = a.pos; a.vel = V3{}; a.dive.reset(); a.swing.reset(); a.frozen = false;
  Sim.ball.active = false; Sim.ball.p = V3{0, -1, -HL}; Sim.ball.v = V3{};
  Match.state = MState::Drill; wait = 0.8; attempt.reset();
  setZone(""); ringVisible = false; machineVisible = free->kind != "serve";
  if (free->kind == "serve") { Match.score[0] = Match.score[1] = 0; Match.server = 0; Match.serverIdx = 0; setupServe(); }
  if (free->kind == "target") target.start(random); else target.stop();   // (v2.18 Target Practice)
  freeRender();
}
void Tutorial::freeRender() {
  const FreePractice& F = *free; const bool tgt = F.kind == "target";
  stepLabel = tgt ? "Game mode" : "Free practice"; title = tgt ? "Target Practice" : "Ball machine";
  std::string h = "<div class=\"row quizA\">";
  for (auto& [k, l] : FREE_FEEDS) h += "<button class=\"btn small" + std::string(k == F.kind ? " primary" : "") + "\" data-f=\"" + k + "\">" + l + "</button>";
  h += "</div><div style=\"margin-top:8px\">";
  // (Target Practice: the browser puts its score panel here, targetPanel(); the Unreal side draws it from `target`)
  if (!tgt) h += F.kind == "serve" ? "Serves in: <b>" + std::to_string(F.ins) + "</b>"
    : "Hits: <b>" + std::to_string(F.hits) + "</b> · in: <b>" + std::to_string(F.ins) + "</b> · sweet spot: <b>" + std::to_string(F.perfect) + "</b>";
  text = h + "</div>";
  dots.clear(); showSkip = showPlay = false; exitLabel = "Exit practice";
}

void Tutorial::success(const std::string& t) {
  count++; sounds.push_back("point_win");
  const TutStep& st = tutSteps()[size_t(step)];
  if (st.zone == "deep") { zoneSide = 1 - zoneSide; setZone("deep"); }
  const std::string msg = t.empty() ? "Nice!" : t;
  if (count >= st.need) { render("<span class=\"good\">" + msg + " Step complete!</span>"); advance = 1.4; }
  else render("<span class=\"good\">" + msg + "</span>");
}
void Tutorial::render(const std::optional<std::string>& feedback) {
  const TutStep& st = tutSteps()[size_t(step)]; const bool done = st.id == "done";
  stepLabel = done ? "Tutorial complete" : "Step " + std::to_string(step + 1) + " of " + std::to_string(tutSteps().size() - 1);
  title = st.title; text = st.text;
  dots.clear();
  for (int i = 0; i < st.need; i++) dots += std::string("<span class=\"") + (i < count ? "on" : "") + "\"></span>";
  if (feedback) fb = *feedback;
  showSkip = !done; showPlay = done; exitLabel = "Exit tutorial";
}

// called every frame while the tutorial runs
void Tutorial::update(double dt, Json& S, const Rand& random) {
  if (!on) return;
  if (free) {   // v2.2 free practice: keep feeding (or serving)
    if (free->kind == "serve") { if (Match.state == MState::Drill) setupServe(); return; }
    if (free->kind == "target") {
      target.feedback.clear();
      if (target.update(dt, S)) sounds.push_back("point_win");
      if (!target.feedback.empty()) fb = target.feedback;
      if (target.over) return;
    }
    if (Match.state == MState::Drill && (wait -= dt) <= 0) {
      static const char* TGT_KINDS[5] = {"ground", "deep", "high", "dink", "ground"};
      static const char* MIX_KINDS[5] = {"ground", "deep", "high", "dink", "volley"};
      const std::string k = free->kind == "target" ? TGT_KINDS[int(std::floor(random() * 5))] : free->kind == "mixed" ? MIX_KINDS[int(std::floor(random() * 5))] : free->kind;
      machineVisible = true; feed(k); wait = 0.6;
    }
    return;
  }
  const TutStep& st = tutSteps()[size_t(step)]; const Athlete& a = Sim.players[0];
  if (advance > 0 && (advance -= dt) <= 0) { advance = 0; if (step < int(tutSteps().size()) - 1) enterStep(step + 1, S, random); return; }
  if (advance > 0) return;
  if (st.id == "move") {
    if (std::hypot(a.pos.x - ringPos.x, a.pos.z - ringPos.z) < 0.45) {
      ringI++; success(ringI < 3 ? "Got it! Next ring." : "Great footwork!");
      if (ringI < 3) ringPos = ringSpot(ringI); else ringVisible = false;
    }
    return;
  }
  if (!st.feed.empty() && Match.state == MState::Drill) {
    if ((wait -= dt) <= 0) { feed(st.feed); wait = 0.7; }
  }
  if (st.serve && Match.state == MState::Drill) setupServe();   // the game's own serve-box highlight shows the target
}

// sim events while the tutorial runs (instead of the match HUD messages)
void Tutorial::onEvent(const Json& e, const Rand& random) {
  if (!on || advance > 0) return;
  const std::string type = e["type"].isStr() ? e["type"].s() : "";
  const Json& info = e["info"];
  if (free) {
    FreePractice& F = *free;
    if (type == "hit" && e["side"].toNumber() == 0) {
      F.hits++;
      if (info.isObj() && !(info["edge"].isBool() && info["edge"].b()) && info["sweet"].toNumber() >= 0.85 && info["qT"].toNumber() >= 0.9) F.perfect++;
      freeRender();
    } else if (type == "in" && Match.lastHitter == 0) {
      F.ins++;
      if (F.kind == "target") {
        const Json& c = e["call"]; Call call; call.x = c["x"].toNumber(); call.z = c["z"].toNumber();
        target.feedback.clear(); const int before = target.hits;
        target.onIn(call, c.isObj(), random);
        if (target.hits > before) sounds.push_back("point_win");
        if (!target.feedback.empty()) fb = target.feedback;
      }
      freeRender();
    } else if (type == "rallyEnd" && F.kind == "target" && Match.lastHitter == 0 && e["winner"].toNumber() != 0) target.onMiss();
    else if (type == "drillReady") wait = std::max(wait, 0.4);
    return;
  }
  const TutStep& st = tutSteps()[size_t(step)];
  Attempt* at = attempt ? &*attempt : nullptr;
  if (type == "hit" && e["side"].toNumber() == 0 && at) { at->hit = info.isObj() ? info : Json::object(); at->legal = e["legal"].isBool() && e["legal"].b(); }
  else if (type == "ball" && e["e"]["type"].isStr() && e["e"]["type"].s() == "bounce" && at && !at->hit && e["e"]["z"].toNumber() > 0) at->bounced = true;
  else if (type == "in" && e["call"].isObj() && Match.lastHitter == 0 && (at || st.serve) && !(at && at->resolved)) {
    const Json& c = e["call"];
    if (st.serve) { success("In! Good serve."); return; }
    at->resolved = true;
    const Json h = at->hit ? *at->hit : Json::object();
    const bool drive = h["drive"].isBool() && h["drive"].b(); const double curve = h["curve"].isNum() ? h["curve"].toNumber() : 0;
    if (st.id == "power" && !drive) return fail("In, but that was a normal shot: hold <kbd>Shift</kbd> or right-click for POWER.");
    if (st.id == "curve" && !curve) return fail("In, but no curve: hold <kbd>Q</kbd> or <kbd>E</kbd> as you swing.");
    if (st.id == "volley" && at->bounced) return fail("In, but it bounced first. Volley it <b>out of the air</b>: swing earlier, before it lands.");
    if (!st.zone.empty() && !inZone(c["x"].toNumber(), c["z"].toNumber()))
      return fail(st.zone == "kitchen" ? "In, but not in the kitchen. Aim the ring closer to the net for a dink." : "In, but outside the box. Move the ring into the green box.");
    success(st.id == "power" ? "Boom! " + num(jsRound((h["power"].isNum() ? h["power"].toNumber() : 0) * 100)) + "% power."
      : st.id == "curve" ? (curve < 0 ? "Curved left!" : "Curved right!") : st.id == "dink" ? "Lovely dink!" : st.id == "volley" ? "Clean volley!" : "Nice shot!");
  } else if (type == "rallyEnd") {
    const std::string R = e["reason"].isStr() ? e["reason"].s() : "", sub = e["sub"].isStr() ? e["sub"].s() : "";
    const bool won = e["winner"].toNumber() == 0;
    if (st.serve) {
      if (!won) fail(R == "MISSED SERVE" ? "Missed: hold, then let go in the green - the swing meets the dropped ball by itself."
                                         : (sub.empty() ? R : sub) + ". Aim the ring into the diagonal box past the kitchen.");
      return;
    }
    if (!at || at->resolved) return;
    at->resolved = true;
    if (won && !at->hit) { wait = 0.3; return; }    // the machine's feed went out: just feed again
    if (R == "TWO-BOUNCE RULE") return fail("Too soon! The return must <b>bounce first</b> (two-bounce rule).");
    if (R == "KITCHEN VIOLATION") return fail("Kitchen violation: keep your feet <b>behind the kitchen line</b> when you volley.");
    if (R == "NET") return fail("Into the net. Swing a touch earlier, or aim the ring deeper.");
    if (R == "OUT") return fail("Out (" + sub + "). Keep the ring inside the lines.");
    if (!at->swung) return fail("You didn't swing! Hold <kbd>Space</kbd> / the mouse button and let go just before the ball reaches you.");
    if (!at->hit) return fail("Missed! Let the ball come to your <b>right side</b>, about an arm's length away, and let go of the button just before it gets there.");
    fail("Missed it.");
  } else if (type == "drillReady") {
    if (!st.feed.empty()) wait = std::max(wait, 0.5);
  }
}

}  // namespace pickle
