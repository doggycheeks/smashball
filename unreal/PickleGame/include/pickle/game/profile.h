// PickleGame: src/ui/profile.js (the logic, not the card) - XP and levels, titles, the DEV check, colour packs,
// what a finished match adds to the player's record (S.prof).
#pragma once
#include <string>
#include <vector>

#include "pickle/game/json.h"

namespace pickle {

inline const std::vector<std::string> AVATARS = {"\U0001F952", "\U0001F3D3", "\U0001F525", "⚡", "\U0001F438", "\U0001F98A", "\U0001F43C", "\U0001F996",
  "\U0001F335", "\U0001F349", "\U0001F34B", "\U0001F951", "\U0001F451", "\U0001F3AF", "\U0001F680", "\U0001F988"};
inline const std::vector<std::string> AVATAR_BG = {"#5ec4ad", "#f4c542", "#e76f51", "#7c3aed", "#2563eb", "#ec4899", "#22c55e", "#334155"};

// XP to go from level L to L + 1 (300, 400, 500 ...)
inline double xpStep(int L) { return 300 + 100 * (L - 1); }
struct Level { int level; double into, need; };
Level levelOf(double xp);
Json levelJson(const Level& l);   // {level, into, need}

// Titles: id, name, how to earn it. Chosen in Customize -> Personality.
struct Title { const char* id; const char* name; const char* need; };
extern const std::vector<Title> TITLES;
std::string titleName(const std::string& id);   // unknown ids read as the first title
// earned? prof = S.prof, career = S.career, isDev = this account is a developer's (devHashOk)
bool titleOpen(const std::string& id, const Json& prof, const Json& career, bool isDev);

// DEV title: one-way hashes (cyrb53, base 36) of the developers' account ids; the repo holds no ids.
extern const std::vector<std::string> DEV_HASH;
std::string devHash(const std::string& str, uint32_t seed = 0x5eed);
bool devHashOk(const std::string& accountId);

// Colour packs unlocked by level: {c, need} for each colour that is (open = true) / isn't yet (false) unlocked.
struct ColorPack { const char* name; const char* need; int level; std::vector<std::string> cols; };
extern const std::vector<ColorPack> COLOR_PACKS;
Json packColors(const Json& prof, bool open);

// A match is over (this machine's player): XP for everyone. kind casual | ranked | career | ...; diff = the AI level id.
// Returns {xp, levelUp, level}. The caller saves.
Json profileMatchEnd(Json& prof, bool won, const Json& myPts, const std::string& kind, const std::string& diff);
// Lifetime stats (Career stats page), once per finished match. my = {hits, perfect, won, lost, longest, best}.
void profileStatsAdd(Json& prof, bool won, const Json& my, const Json& winners, const Json& errors, const Json& secs);

}  // namespace pickle
