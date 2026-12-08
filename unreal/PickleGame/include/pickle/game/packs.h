// PickleGame: port of src/core/packs.js - ranked packs: earned every PACK_WINS ranked wins at Gold+, rolled by rarity.
// `prof` is the player's S.prof as a Json object (packWins, packs {tier:n}, items {id:true}, xp, packsOpened).
#pragma once
#include <functional>
#include <vector>
#include <string>
#include "pickle/game/json.h"

namespace pickle {

constexpr int PACK_WINS = 8, PACK_CARDS = 3;
extern const char* const PACK_TIERS[5];       // gold .. champion (= RANKS from index 2)
extern const char* const RARITIES[4];         // common, rare, epic, legendary
struct RarityDef { const char* name; const char* col; int xp; };
const RarityDef& rarity(const std::string& id);
struct PackItem { const char* id; const char* name; const char* rarity; };
const std::vector<PackItem>& packItems();     // PACK_ITEMS
const PackItem* packItem(const std::string& id);

using Rng01 = std::function<double()>;        // () -> [0, 1)
Json packTierOf(int rankIdx);                 // tier id, or null below Gold
Json packOnRankedResult(Json& prof, bool won, int rankIdx, bool placement);   // tier of a pack earned now, or null
Json rollPack(const std::string& tier, const Json& owned, const Rng01& rng);   // PACK_CARDS cards {id, name, rarity, dup, xp}
Json openPack(Json& prof, const std::string& tier, const Rng01& rng);           // cards, or null without such a pack

}  // namespace pickle
