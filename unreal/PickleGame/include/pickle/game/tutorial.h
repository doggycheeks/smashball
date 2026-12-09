// PickleGame: port of src/ui/tutorial.js - the tutorial (11 lessons on a practice court with a ball machine) and
// free practice (the ball machine with no lessons, plus Target Practice). Logic only: the Unreal side draws the machine
// at machinePos / machineYaw, the green box from zoneRect, the ring at ringPos, and the panel from the text fields
// (they are the browser's HTML, so the two games word everything the same). Engine-free C++17.
//
// Per frame, in this order (main.js): simTick()s -> onEvent(eventJson(e)) for each sim event -> update(dt).
// A local swing press calls onSwing(slot) first (main.js swingPressed). Start the match with cfg.tutorial = true and
// ctrl {'human', 'machine'}, then start() (or startFree(kind)); stop() when leaving.
// Deviation: the quiz shuffles its answers with a Fisher-Yates shuffle on the given random numbers (the browser sorts
// with a random comparator, whose result depends on the JS engine's sort).
#pragma once
#include <functional>
#include <optional>
#include <string>
#include <vector>
#include "pickle/game/json.h"
#include "pickle/game/modes_flow.h"
#include "pickle/sim.h"

namespace pickle {

// Ball-machine feed kinds: where the ball should meet you and how it travels (FEEDS; depths follow the court size)
struct Feed { double fromZ, meet; int nb; double land0, land1, T0, T1, spin; };
Feed feedOf(const std::string& kind);   // ground, deep, high, dink, volley

struct TutStep { std::string id, title; int need; std::string feed, zone; bool serve, quiz; int shots; std::optional<XZ> pos; std::string text; };
const std::vector<TutStep>& tutSteps();   // TUT_STEPS
extern const std::vector<std::pair<std::string, std::string>> FREE_FEEDS;   // {kind, label}
XZ ringSpot(int i);                        // RING_SPOTS[i % 3]

struct ZoneRect { double x0, x1, z0, z1; };
struct FreePractice { std::string kind; int hits = 0, ins = 0, perfect = 0; };

struct Tutorial {
  using Rand = std::function<double()>;
  bool on = false; int step = 0, count = 0, ringI = 0, zoneSide = 0; double wait = 0, advance = 0;
  struct Attempt { std::string kind; bool swung = false; std::optional<Json> hit; bool legal = false, bounced = false, resolved = false; };
  std::optional<Attempt> attempt;
  std::optional<ZoneRect> zoneRect;          // the highlighted box (null = none)
  bool ringVisible = false, machineVisible = false; XZ ringPos; V3 machinePos; double machineYaw = 0;
  std::optional<FreePractice> free;          // free practice (no lessons)
  TargetGame target;                         // Target Practice (free practice kind 'target')
  // the panel (#tutStep, #tutTitle, #tutText, #tutDots, #tutFb; Skip / Play buttons; the exit button's label)
  std::string stepLabel, title, text, dots, fb, exitLabel; bool showSkip = false, showPlay = false;
  struct Quiz { std::string q, ok; std::vector<std::string> opts; } quiz; int quizN = 0;   // quizN: questions asked so far
  std::vector<std::string> sounds;           // sounds to play ('point_win'); the caller drains it

  void start(Json& S, const Rand& random);                          // tutorialStart (free practice if `free` is set)
  void startFree(const std::string& kind, Json& S, const Rand& random) { free = FreePractice{kind.empty() ? "mixed" : kind}; start(S, random); }
  void stop();                                                      // tutorialStop
  void enterStep(int i, Json& S, const Rand& random);               // tutEnterStep
  void skip(Json& S, const Rand& random) { if (step < int(tutSteps().size()) - 1) enterStep(step + 1, S, random); }
  void quizNext(const Rand& random);
  int quizAnswer(const std::string& a);      // a button: returns ms until quizNext() should run (0 = never)
  void freeEnter(const Rand& random);
  void freePick(const std::string& kind, const Rand& random) { free->kind = kind; free->hits = free->ins = free->perfect = 0; freeEnter(random); }
  void feed(const std::string& kind);        // tutFeed: launch a ball at the player
  void update(double dt, Json& S, const Rand& random);              // tutorialUpdate (dt = the game's slowed dt)
  void onSwing(int slot) { if (on && attempt && slot == 0) attempt->swung = true; }
  void onEvent(const Json& e, const Rand& random);                  // tutorialEvent (browser-shaped events: eventJson)
  bool inZone(double x, double z) const;

 private:
  void setZone(const std::string& kind);
  void success(const std::string& text);
  void fail(const std::string& text) { render("<span class=\"bad\">" + text + "</span>"); }
  void render(const std::optional<std::string>& feedback);
  void freeRender();
};

}  // namespace pickle
