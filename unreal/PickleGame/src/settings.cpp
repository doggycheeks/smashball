#include "pickle/game/settings.h"

#include <cmath>
#include <cstdint>

#include "pickle/game/color.h"
#include "pickle/game/shop.h"

namespace pickle {

namespace {
Json strs(std::initializer_list<const char*> v) { Json a = Json::array(); for (auto s : v) a.push(s); return a; }
Json pairs(std::initializer_list<std::pair<const char*, const char*>> v) {
  Json a = Json::array(); for (auto& p : v) a.push(Json::array({p.first, p.second})); return a;
}
Json copyOf(const Json& v) { return v; }   // Json is a value: a copy is a deep copy (JSON.parse(JSON.stringify(v)))
Json assigned(const Json& a, const Json& b) { Json o = Json::object(); assign(o, a); assign(o, b); return o; }   // Object.assign({}, a, b)
}  // namespace

const Json& lookDefaults() {
  static const Json d = Json::obj({
    {"paddleColor", "#e63946"}, {"paddleShape", "round"}, {"gripColor", "#222222"}, {"paddlePattern", "carbon"}, {"paddlePatColor", ""}, {"paddleFinish", ""},
    {"shirt", "#2a9d8f"}, {"shorts", "#264653"}, {"skin", "#c68642"}, {"skinT", 0.5}, {"height", 1}, {"headwear", "hat"}, {"headColor", "#ffffff"},
    {"body", "athletic"}, {"hair", "short"}, {"hairColor", "#3b2a1d"}, {"top", "tee"}, {"bottom", "shorts"}, {"shoeColor", "#f2f2f2"},
    {"glasses", "off"}, {"wristbands", "off"}, {"chain", "off"}, {"shoes", "court"}, {"sleeve", "off"}, {"knees", "off"},
    {"topDesign", ""}, {"topDesign2", ""}, {"shoeAccent", ""}, {"shoeSole", ""}, {"shoeLaces", ""}, {"shoeFinish", ""},
    {"bottomDesign", ""}, {"bottomDesign2", ""}, {"sockDesign", ""}, {"sockDesign2", ""}, {"ears", ""}, {"watch", ""}, {"edgeColor", ""},
    {"ballTrail", ""}, {"winFx", ""}, {"walkFx", ""}, {"aura", ""},
    {"sig", "super"},
    {"nick", ""}, {"title", "rookie"}, {"phrase", ""}, {"celeb", "jump"}, {"emotes", strs({"clap", "fire", "oops", "gg"})}});
  return d;
}

const Json& p2Defaults() {
  static const Json d = assigned(lookDefaults(), Json::obj({{"shirt", "#e11d48"}, {"shorts", "#1f2937"}, {"paddleColor", "#f59e0b"},
    {"paddleShape", "wide"}, {"hair", "ponytail"}, {"skin", "#e0ac69"}, {"skinT", 0.3}, {"headwear", "visor"}, {"top", "tank"},
    {"bottom", "skort"}, {"hairColor", "#1d140e"}}));
  return d;
}

const Json& saveDefaults() {
  static const Json d = [] {
    Json prof = Json::obj({{"xp", 0}, {"rating", 2.5}, {"played", 0}, {"won", 0}, {"ranked", 0}, {"best", 0}, {"elo", 500}, {"rankedGames", 0},
      {"rank", 0}, {"shieldGames", 0}, {"shieldKind", ""}, {"bestElo", 500},
      {"season", ""}, {"seasons", Json::object()}, {"seasonPeak", 0}, {"seasonKing", false}, {"wasKing", false}, {"peakRank", 0},
      {"lossStreak", 0}, {"lastWinDay", ""}, {"place", Json::null()},
      {"packWins", 0}, {"packs", Json::object()}, {"items", Json::object()}, {"packsOpened", 0},
      {"hits", 0}, {"perfectHits", 0}, {"ralliesWon", 0}, {"ralliesLost", 0}, {"winners", 0}, {"errors", 0}, {"longestRally", 0},
      {"bestPower", 0}, {"streak", 0}, {"bestStreak", 0}, {"timePlayed", 0},
      // v2.25 coins + item shop (shop.cpp)
      {"coins", 0}, {"coinsTotal", 0}, {"dailyDay", ""}, {"coinGift", false}, {"bought", 0}, {"dealsDay", ""}, {"dealIds", Json::array()}});
    Json career = Json::obj({{"done", Json::array()}, {"trophies", Json::array()}, {"cur", Json::null()}});
    return assigned(lookDefaults(), Json::obj({
      {"ballColor", "#f4d35e"}, {"ballSkin", ""}, {"court", "bluegreen"}, {"map", "random"}, {"diff", "medium"}, {"target", "11"},
      {"quality", "high"}, {"showFps", "off"}, {"style", "realistic"}, {"styleV18", 0}, {"autoMove", "on"}, {"physics", "on"}, {"trail", "on"},
      {"shake", "on"}, {"cine", "on"}, {"landMark", "on"}, {"camDist", 1}, {"keybinds", Json::obj({{"p1", Json::object()}, {"p2", Json::object()}})},
      {"customModel", "on"}, {"customYaw", "front"}, {"customSize", 1}, {"seenVersion", ""}, {"rankFx", "on"}, {"aimMode", "mouse"},
      {"volMaster", 0.8}, {"volMusic", 0.5}, {"volSfx", 0.9}, {"volAmb", 0.7}, {"musicTrack", "auto"},
      {"p2", p2Defaults()},
      {"format", "singles"}, {"bestOf", "1"}, {"venue", "random"}, {"localFormat", "singles"}, {"rallyCam", "on"},
      {"avatar", "\U0001F952"}, {"avatarBg", "#5ec4ad"}, {"guestName", ""},
      {"prof", prof}, {"career", career}}));
  }();
  return d;
}

bool progMerge(Json& S, const Json& src) {
  if (!src.truthy()) return false;
  bool changed = false;
  const Json& sp = src["prof"];
  if (sp.truthy() && profAhead(sp, S["prof"])) { S.set("prof", assigned(saveDefaults()["prof"], sp)); changed = true; }   // (v2.25 equal XP: more coins ever received wins)
  const Json& sc = src["career"];
  if (sc.truthy()) {
    double have;
    if (!jsLength(S["career"]["done"], have)) return changed;   // (the browser game threw here: the prof change stays)
    double got; Json theirs = jsOr(sc["done"], Json::array());
    if (jsLength(theirs, got) && got > have) { S.set("career", assigned(saveDefaults()["career"], sc)); changed = true; }
  }
  return changed;
}

Json loadSave(const std::string* settingsText, const std::string* progressText, const std::function<double()>& random) {
  Json S = copyOf(saveDefaults());
  {
    bool ok; Json saved = Json::parse(settingsText && !settingsText->empty() ? *settingsText : "{}", &ok);
    if (ok) {
      assign(S, saved);
      Json p2 = saved.isObj() ? jsOr(saved["p2"], Json::object()) : Json::object();
      S.set("p2", assigned(p2Defaults(), p2));
    }
  }
  if (!S["mapRandomV155"].truthy()) { S.set("map", "random"); S.set("mapRandomV155", 1); }   // v1.5.5: random maps by default
  S.set("style", "realistic");   // v2.15: one body style
  S.erase("meter"); S.erase("meterV22");   // v2.3: no timing meter
  S.erase("weather");   // v2.23.2: the weather is always random
  if (S["quality"].isStr() && S["quality"].s() == "ultra") S.set("quality", "high");   // v2.23.1: Ultra is gone
  if (!S["guestName"].truthy()) S.set("guestName", "ROOKIE" + jsNumberToString(100 + std::floor(random() * 900)));
  S.set("prof", assigned(saveDefaults()["prof"], jsOr(S["prof"], Json::object())));
  S.set("career", assigned(saveDefaults()["career"], jsOr(S["career"], Json::object())));
  {
    bool ok; Json src = Json::parse(progressText && !progressText->empty() ? *progressText : "null", &ok);
    if (ok) progMerge(S, src);
  }
  return S;
}

std::pair<std::string, std::string> saveTexts(const Json& S, const std::string& gameVersion) {
  Json prog = Json::obj({{"prof", S["prof"]}, {"career", S["career"]}, {"v", gameVersion}});
  return {S.dump(), prog.dump()};
}

std::string skinFromT(double t) {
  const int n = 5;
  double f = std::fmax(0.0, std::fmin(1.0, t)) * (n - 1);
  int i = std::min(n - 2, int(std::floor(f)));
  return "#" + colorHexString(colorLerp(colorFromHex(SKINS[i][0]), colorFromHex(SKINS[i + 1][0]), f - i));
}

const Json& aiLookDefaults() {
  static const Json d = Json::obj({{"paddleColor", "#1d4ed8"}, {"paddleShape", "elongated"}, {"gripColor", "#111111"}, {"shirt", "#f97316"},
    {"shorts", "#333333"}, {"skin", "#8d5524"}, {"headwear", "headband"}, {"headColor", "#ffffff"}, {"body", "strong"}, {"hair", "buzz"},
    {"hairColor", "#1a1410"}, {"top", "tee"}, {"bottom", "shorts"}, {"shoeColor", "#202020"}, {"height", 1.02}});
  return d;
}
const Json& p2LookDefaults() {
  static const Json d = [] { Json o = Json::object(); assign(o, aiLookDefaults()); assign(o, Json::obj({{"shirt", "#e11d48"}, {"shorts", "#1f2937"}, {"paddleColor", "#f59e0b"}, {"hair", "ponytail"}, {"body", "athletic"}, {"skin", "#e0ac69"}, {"headwear", "visor"}, {"top", "tank"}, {"bottom", "skort"}})); return o; }();
  return d;
}

Json aiLookFor(const std::string& name, const std::string& shirt, const std::string& shorts) {
  const Json& AI_LOOK = aiLookDefaults();
  static const std::vector<std::string> AI_HAIR = {"buzz", "short", "ponytail", "bun", "long", "none", "curls", "spiky"};
  static const std::vector<double> AI_SKIN = {0.1, 0.3, 0.5, 0.7, 0.9};
  static const std::vector<std::string> AI_BODY = {"athletic", "slim", "strong", "curvy"};
  static const std::vector<std::string> AI_HEAD = {"none", "hat", "headband", "visor", "backcap", "bucket"};
  static const std::vector<std::string> AI_PADDLE = {"#1d4ed8", "#111827", "#f59e0b", "#22c55e", "#7c3aed", "#ec4899", "#0ea5e9", "#64748b"};
  // h = name hash over its characters (code points; each contributes its first UTF-16 unit, like c.charCodeAt(0))
  uint32_t h = 7;
  std::u16string u = toUtf16(name);
  for (size_t i = 0; i < u.size(); i++) {
    h = h * 31u + uint32_t(u[i]);
    if (u[i] >= 0xD800 && u[i] < 0xDC00 && i + 1 < u.size() && u[i + 1] >= 0xDC00 && u[i + 1] < 0xE000) i++;   // skip the low surrogate
  }
  auto pickIdx = [&](size_t len, int k) { return size_t((h >> k) % len); };
  auto pick = [&](const std::vector<std::string>& arr, int k) { return arr[pickIdx(arr.size(), k)]; };
  std::string hair = pick(AI_HAIR, 3), body = pick(AI_BODY, 7);
  double skinT = AI_SKIN[pickIdx(AI_SKIN.size(), 11)];
  std::vector<std::string> hairCols; for (int i = 0; i < 7; i++) hairCols.push_back(PALETTE()["hair"][i].s());
  Json emotes = strs({"clap", "fire", "cool", "gg"});
  Json o = AI_LOOK;
  assign(o, Json::obj({
    {"shirt", shirt.empty() ? AI_LOOK["shirt"] : Json(shirt)}, {"shorts", shorts.empty() ? AI_LOOK["shorts"] : Json(shorts)},
    {"hair", hair}, {"body", body}, {"skinT", skinT}, {"skin", skinFromT(skinT)},
    {"hairColor", pick(hairCols, 13)}, {"headwear", pick(AI_HEAD, 17)}, {"headColor", pick({"#ffffff", "#111827", "#f4c542", "#e11d48"}, 19)},
    {"paddleColor", pick(AI_PADDLE, 21)}, {"paddleShape", pick({"round", "elongated", "wide"}, 23)},
    {"paddlePattern", pick({"carbon", "carbon", "stripes", "split", "dots", "chevron", "waves", "gradient", "hex", "flames"}, 27)},
    {"sig", pick(SIG_IDS, 5)},
    {"nick", pick(AI_NICKS, 2)}, {"title", pick({"rookie", "rallyrat", "regular", "sweet", "floor", "sigstar", "slayer"}, 4)}, {"phrase", pick(AI_PHRASES, 6)},
    {"celeb", pick({"jump", "flex", "point"}, 8)}, {"emotes", emotes},
    {"top", body == "curvy" && (h >> 25) % 2 ? "tank" : "tee"},
    {"bottom", hair == "ponytail" || hair == "bun" ? ((h >> 27) % 2 ? "skort" : "shorts") : "shorts"},
    {"height", 0.96 + double((h >> 9) % 9) / 100},
    {"topDesign", pick({"", "", "", "hoops", "pinstripes", "sash", "split", "sleeves", "panels", "chevron", "gradient"}, 29)},
    {"shoes", pick({"court", "runner", "hightop", "skate"}, 15)},
    {"shoeColor", pick({"#f2f2f2", "#f2f2f2", "#202020", "#e5e7eb"}, 26)}}));
  return o;
}

const Json& OPTS() {
  static const Json o = Json::obj({
    {"diff", pairs({{"easy", "Rookie"}, {"medium", "Amateur"}, {"hard", "Pro"}, {"legend", "Legend"}})},
    {"format", pairs({{"singles", "Singles"}, {"doubles", "Doubles"}})},
    {"bestOf", pairs({{"1", "One game to 11"}, {"3", "Best of 3 games"}})},
    {"venue", pairs({{"random", "Random"}, {"park", "Sunnyside Park · Day"}, {"rooftop", "Downtown Rooftop · Sunset"},
      {"stadium", "Tournament Stadium · Night"}, {"beach", "Beach Court · Golden hour"}, {"gym", "Indoor Gym"}, {"wimbledon", "Wimbledon · Grass"}})},
    {"target", pairs({{"7", "First to 7"}, {"11", "First to 11"}, {"15", "First to 15"}})},
    {"court", pairs({{"bluegreen", "Blue / green"}, {"redgray", "Red / gray"}, {"greentan", "Green / tan"}, {"purpleblack", "Purple / black"}})},
    {"map", pairs({{"random", "Random"}, {"stadium", "Tournament Stadium"}, {"rooftop", "City Rooftop"}, {"park", "Park Court"}, {"beach", "Beach Court"},
      {"gym", "Indoor Gym"}, {"wimbledon", "Wimbledon"}})},
    {"body", pairs({{"athletic", "Athletic"}, {"slim", "Slim"}, {"strong", "Strong"}, {"curvy", "Curvy"}})},
    {"hair", pairs({{"short", "Short"}, {"buzz", "Buzz cut"}, {"ponytail", "Ponytail"}, {"bun", "Bun"}, {"long", "Long"}, {"none", "Bald"}})},
    {"top", pairs({{"tee", "T-shirt"}, {"polo", "Polo"}, {"tank", "Tank top"}, {"dress", "Athletic dress"}, {"long", "Long sleeve"}, {"hoodie", "Hoodie"},
      {"sweater", "Crewneck sweater"}, {"jersey", "Basketball jersey"}})},
    {"bottom", pairs({{"shorts", "Shorts"}, {"skort", "Skort"}, {"bball", "Basketball shorts"}, {"sweats", "Baggy sweatpants"}, {"joggers", "Joggers"},
      {"bike", "Bike shorts"}, {"board", "Board shorts"}, {"capris", "Capris"}, {"leggings", "Leggings"}, {"track", "Track pants"}})},
    {"headwear", pairs({{"none", "None"}, {"hat", "Cap"}, {"backcap", "Cap (backwards)"}, {"headband", "Headband"}, {"visor", "Visor"}, {"beanie", "Beanie"},
      {"bucket", "Bucket hat"}, {"skimask", "Ski mask (shiesty)"}})},
    {"onoff", pairs({{"off", "Off"}, {"on", "On"}})},
    {"musicTrack", pairs({{"auto", "Auto"}, {"1", "Sunny Serve"}, {"2", "Rally Drive"}})},
    {"shoes", pairs({{"court", "Court"}, {"runner", "Runner"}, {"hightop", "Hi-Top"}, {"skate", "Skate"}, {"procourt", "Pro Court"}, {"slipon", "Slip-On"},
      {"chunky", "Chunky Trainer"}})},
    {"paddleShape", pairs({{"round", "Round-edged"}, {"elongated", "Elongated"}, {"wide", "Wide body"}})},
    {"quality", pairs({{"low", "Low"}, {"medium", "Medium"}, {"high", "High"}})},
    {"aimMode", pairs({{"mouse", "Mouse"}, {"keys", "Keyboard"}})}});
  return o;
}

const Json& PALETTE() {
  static const Json p = Json::obj({
    {"cloth", strs({"#ffffff", "#111827", "#6b7280", "#e11d48", "#f97316", "#f4c542", "#22c55e", "#2a9d8f", "#0ea5e9", "#2563eb", "#7c3aed", "#ec4899",
      "#264653", "#7f1d1d", "#a3e635", "#f5deb3"})},
    {"hair", strs({"#0d0a08", "#2b1d14", "#3b2a1d", "#6b4423", "#a0652d", "#d4a25a", "#e8d38a", "#b0b0b0", "#f2f2f2", "#c0392b", "#ff6fa6", "#3b82f6"})},
    {"paddle", strs({"#e63946", "#1d4ed8", "#111827", "#f59e0b", "#22c55e", "#7c3aed", "#ec4899", "#0ea5e9", "#ffffff", "#64748b", "#14b8a6", "#facc15"})},
    {"ball", strs({"#f4d35e", "#a3e635", "#f97316", "#ffffff", "#ec4899", "#22d3ee", "#ef4444", "#facc15"})}});
  return p;
}

}  // namespace pickle
