// PickleGame: src/settings.js - the save file (settings + look + progress), its defaults, loading an old save,
// the progress safety copy, the computer players' looks, and the option lists the menus show.
//
// The save stays a JSON document (Json) with the browser game's exact keys, so a save can move between the two
// games, and Unreal can store it as text (USaveGame / a file). NEVER rename the keys or reshape `prof` / `career`:
// that is everyone's progress (new fields get defaults, old saves load through assign over the defaults).
#pragma once
#include <functional>
#include <string>
#include <utility>
#include <vector>

#include "pickle/game/json.h"

namespace pickle {

inline const char* const LS_KEY = "pb3d-settings";    // the browser game's storage keys (keep: a port may import them)
inline const char* const PROG_KEY = "pb3d-progress";

const Json& lookDefaults();      // LOOK_DEF: a player's look + personality
const Json& p2Defaults();        // P2_DEF: the second local player's look
const Json& saveDefaults();      // DEF: the whole save (look + settings + p2 + prof + career)

// Loads a save the way the game does at start-up. settingsText / progressText: what was stored under LS_KEY /
// PROG_KEY (nullptr = nothing stored). random: Math.random (only used to name a new guest 'ROOKIE<100..999>').
// A save that isn't a JSON object is ignored (the browser game copied a string's characters in as keys).
Json loadSave(const std::string* settingsText, const std::string* progressText, const std::function<double()>& random);
// progMerge: keeps whichever progress record is further along (more XP / more career matches won). True if S changed.
bool progMerge(Json& S, const Json& src);
// save(): the two texts to store (LS_KEY = the whole save, PROG_KEY = {prof, career, v}).
std::pair<std::string, std::string> saveTexts(const Json& S, const std::string& gameVersion);

// Skin tones: the slider runs across these five reference tones.
inline const char* const SKINS[5][2] = {{"#f6d1b0", "Light"}, {"#e0ac69", "Medium light"}, {"#c68642", "Medium"}, {"#8d5524", "Medium dark"}, {"#4a2c1a", "Dark"}};
std::string skinFromT(double t);   // '#rrggbb'
// A computer player's look, varied by its name (the same name always gives the same look). shirt / shorts: the
// team colours ('' = the default computer colours).
Json aiLookFor(const std::string& name, const std::string& shirt = "", const std::string& shorts = "");
const Json& aiLookDefaults();   // AI_LOOK: the default computer player
const Json& p2LookDefaults();   // P2_LOOK (main.js): an online opponent before their look arrives

// Signature moves in the game's order (SIGS in constants.js).
inline const std::vector<std::string> SIG_IDS = {"super", "freeze", "feather", "thunder", "moon", "banana"};
inline const std::vector<std::string> AI_NICKS = {"The Wall", "Dink Machine", "Kitchen Ghost", "Spin City", "Big Serve", "Lobster", "The Professor", "Net Ninja", "Slice", "Rocket"};
inline const std::vector<std::string> AI_PHRASES = {"See you at the kitchen line.", "Bring it.", "I never miss a dink.", "Hope you like lobs.", "Third shot drop incoming.", "Let's dance."};
// emote id -> what it shows; celebrations: id, name, animation clip
inline const std::vector<std::pair<std::string, std::string>> EMOTES = {
  {"clap", "\U0001F44F"}, {"fire", "\U0001F525"}, {"oops", "\U0001F605"}, {"gg", "GG!"}, {"cool", "\U0001F60E"}, {"nice", "Nice shot!"},
  {"go", "Let's go!"}, {"wow", "\U0001F62E"}, {"laugh", "\U0001F602"}, {"flex", "\U0001F4AA"}, {"heart", "❤️"}, {"sleepy", "\U0001F634"},
  {"trophy", "\U0001F3C6"}, {"pickle", "\U0001F952"}, {"crown", "\U0001F451"}, {"hundred", "\U0001F4AF"}, {"target", "\U0001F3AF"},
  {"mindblown", "\U0001F92F"}, {"cold", "\U0001F976"}, {"pray", "\U0001F64F"}, {"eyes", "\U0001F440"}, {"party", "\U0001F973"}, {"skull", "\U0001F480"}, {"rocket", "\U0001F680"}};
struct Celeb { const char* id; const char* name; const char* clip; };
inline const Celeb CELEBS[3] = {{"jump", "Jump & fist pump", "celebrate"}, {"flex", "Double flex", "cel_flex"}, {"point", "Point to the sky", "cel_point"}};
// court colour themes: id -> {lines-in colour, apron colour}
inline const std::vector<std::pair<std::string, std::pair<std::string, std::string>>> THEMES = {
  {"bluegreen", {"#2b6cb0", "#2f855a"}}, {"redgray", {"#b83232", "#6b7280"}}, {"greentan", {"#3f8f4f", "#c9a66b"}}, {"purpleblack", {"#6b46c1", "#2a2a2a"}}};

// The menus' option lists: OPTS[name] = [[id, label], ...]; PALETTE[name] = ['#rrggbb', ...].
const Json& OPTS();
const Json& PALETTE();

}  // namespace pickle
