#include "pickle/game/packs.h"

#include <algorithm>
#include <cmath>
#include <vector>

namespace pickle {

const char* const PACK_TIERS[5] = {"gold", "platinum", "diamond", "ruby", "champion"};
const char* const RARITIES[4] = {"common", "rare", "epic", "legendary"};
static const RarityDef RARITY_DEFS[4] = {{"Common", "#9fb3c8", 50}, {"Rare", "#3ba4ff", 100}, {"Epic", "#b65cff", 200}, {"Legendary", "#ffc23d", 400}};
static int rarityIndex(const std::string& r) { for (int i = 0; i < 4; i++) if (r == RARITIES[i]) return i; return -1; }
const RarityDef& rarity(const std::string& id) { int i = rarityIndex(id); return RARITY_DEFS[i < 0 ? 0 : i]; }

static const int PACK_ODDS[5][4] = {{62, 28, 8, 2}, {50, 32, 14, 4}, {40, 34, 19, 7}, {30, 36, 24, 10}, {20, 35, 30, 15}};

const std::vector<PackItem>& packItems() {
  static const std::vector<PackItem> items = {
    {"design:dots", "Polka Dots", "common"}, {"design:argyle", "Argyle", "common"}, {"design:waves", "Waves", "common"},
    {"design:checker", "Checkerboard", "common"}, {"design:pixel", "Pixels", "common"},
    {"design:tiger", "Tiger Stripes", "rare"}, {"design:camo", "Camo", "rare"}, {"design:tiedye", "Tie-Dye", "rare"},
    {"shoes:procourt", "Pro Court shoes", "rare"}, {"shoes:slipon", "Slip-On shoes", "rare"}, {"finish:patent", "Patent shoe finish", "rare"},
    {"design:flames", "Flames", "epic"}, {"design:lightning", "Lightning", "epic"}, {"shoes:chunky", "Chunky Trainers", "epic"},
    {"finish:metal", "Metallic shoe finish", "epic"},
    {"design:galaxy", "Galaxy", "legendary"}, {"design:holo", "Holographic", "legendary"}, {"design:gold", "Gold Trim", "legendary"},
    {"finish:glow", "Glow shoe finish", "legendary"},
    {"glasses:aviator", "Aviators", "common"}, {"neck:pearls", "Pearl necklace", "common"}, {"ears:hoops", "Hoop earrings", "common"},
    {"paddle:sunset", "Sunset paddle", "common"}, {"ball:swirl", "Swirl ball", "common"}, {"winfx:stars", "Star burst", "common"}, {"walkfx:sparkles", "Sparkle walkout", "common"},
    {"hair:afro", "Afro", "rare"}, {"head:catears", "Cat ears", "rare"}, {"glasses:heart", "Heart glasses", "rare"}, {"glasses:star", "Star glasses", "rare"},
    {"neck:cuban", "Cuban link chain", "rare"}, {"ears:diamonds", "Diamond earrings", "rare"}, {"watch:smart", "Smart watch", "rare"}, {"paddle:tigerp", "Tiger paddle", "rare"},
    {"paddle:neon", "Neon Grid paddle", "rare"}, {"ball:rainbow", "Rainbow ball", "rare"}, {"trail:fire", "Fire trail", "rare"}, {"trail:gold", "Gold trail", "rare"},
    {"winfx:fireworks", "Fireworks", "rare"}, {"walkfx:flames", "Flame walkout", "rare"},
    {"hair:mohawk", "Mohawk", "epic"}, {"head:horns", "Devil horns", "epic"}, {"head:viking", "Viking helmet", "epic"}, {"glasses:shield", "Shield shades", "epic"},
    {"neck:medallion", "Medallion", "epic"}, {"watch:gold", "Gold watch", "epic"}, {"paddle:graffiti", "Graffiti paddle", "epic"}, {"paddle:circuit", "Circuit paddle", "epic"},
    {"ball:glow", "Glow ball", "epic"}, {"trail:rainbow", "Rainbow trail", "epic"}, {"winfx:lightning", "Lightning strike", "epic"}, {"walkfx:aura", "Aura walkout", "epic"},
    {"head:halo", "Halo", "legendary"}, {"paddle:holo", "Hologram paddle", "legendary"}, {"ball:galaxy", "Galaxy ball", "legendary"}, {"trail:electric", "Electric trail", "legendary"},
    {"winfx:royal", "Royal shower", "legendary"}, {"walkfx:storm", "Storm walkout", "legendary"},
    {"bdesign:camo", "Camo bottoms", "common"}, {"bdesign:checker", "Checker bottoms", "common"}, {"bdesign:splatter", "Paint splatter bottoms", "rare"},
    {"bdesign:tiger", "Tiger bottoms", "rare"}, {"bdesign:flames", "Flame bottoms", "epic"}, {"bdesign:lightning", "Lightning bottoms", "epic"},
    {"bdesign:galaxy", "Galaxy bottoms", "legendary"}, {"bdesign:goldpipe", "Gold piping", "legendary"},
    // v2.25 shop launch
    {"aura:golddust", "Gold Dust aura", "common"}, {"aura:frost", "Frost aura", "common"}, {"aura:shadow", "Shadow aura", "rare"},
    {"aura:electric", "Electric aura", "epic"}, {"aura:rainbow", "Rainbow aura", "epic"}, {"aura:ember", "Ember aura", "legendary"},
    {"shoes:retro", "Retro Runner shoes", "rare"}, {"shoes:knit", "Knit shoes", "rare"}, {"shoes:strap", "Strap Court shoes", "epic"},
    {"trail:smoke", "Smoke trail", "common"}, {"trail:hearts", "Hearts trail", "rare"}, {"trail:comet", "Comet trail", "epic"},
    {"winfx:bubbles", "Bubbles", "common"}, {"winfx:coins", "Coin rain", "rare"}, {"winfx:shockwave", "Shockwave", "epic"},
    {"walkfx:petals", "Petal walkout", "common"}, {"walkfx:ice", "Ice walkout", "rare"}, {"walkfx:pixel", "Pixel walkout", "epic"},
    {"paddle:topo", "Topo paddle", "common"}, {"paddle:aurora", "Aurora paddle", "rare"}, {"ball:checker", "Checker ball", "common"}, {"ball:lava", "Lava ball", "epic"}};
  return items;
}
const PackItem* packItem(const std::string& id) { for (auto& x : packItems()) if (id == x.id) return &x; return nullptr; }

Json packTierOf(int rankIdx) { return rankIdx >= 2 ? Json(PACK_TIERS[std::min(4, rankIdx - 2)]) : Json::null(); }

Json packOnRankedResult(Json& prof, bool won, int rankIdx, bool placement) {
  prof.set("packWins", prof["packWins"].toInt32());
  if (!prof["packs"].truthy()) prof.set("packs", Json::object());
  Json tier = packTierOf(rankIdx);
  if (!won || placement || !tier.truthy()) return Json::null();
  prof.set("packWins", prof["packWins"].toNumber() + 1);
  if (prof["packWins"].toNumber() < PACK_WINS) return Json::null();
  prof.set("packWins", 0); prof["packs"].set(tier.s(), prof["packs"][tier.s()].toInt32() + 1);
  return tier;
}

Json rollPack(const std::string& tier, const Json& ownedIn, const Rng01& rng) {
  Json owned = Json::object(); assign(owned, ownedIn);
  int ti = 0; for (int i = 0; i < 5; i++) if (tier == PACK_TIERS[i]) ti = i;   // (unknown tier: gold odds)
  const int* odds = PACK_ODDS[ti];
  auto pickRarity = [&]() -> int { double r = rng() * 100; for (int i = 0; i < 4; i++) { r -= odds[i]; if (r < 0) return i; } return 0; };
  std::vector<int> rar; for (int i = 0; i < PACK_CARDS; i++) rar.push_back(pickRarity());
  auto best = [&] { return *std::max_element(rar.begin(), rar.end()); };
  if (best() < 1) rar[PACK_CARDS - 1] = 1;
  if (tier == "champion" && best() < 2) rar[PACK_CARDS - 1] = 2;
  std::stable_sort(rar.begin(), rar.end());   // the best card is revealed last
  Json cards = Json::array();
  for (int r : rar) {
    std::vector<const PackItem*> pool, fresh;
    for (auto& x : packItems()) if (rarityIndex(x.rarity) == r) { pool.push_back(&x); if (!owned[x.id].truthy()) fresh.push_back(&x); }
    const auto& from = fresh.empty() ? pool : fresh;
    size_t k = size_t(std::floor(rng() * double(from.size()))) % from.size();
    const PackItem* it = from[k];
    bool dup = owned[it->id].truthy(); owned.set(it->id, true);
    cards.push(Json::obj({{"id", it->id}, {"name", it->name}, {"rarity", RARITIES[r]}, {"dup", dup}, {"xp", dup ? RARITY_DEFS[r].xp : 0}}));
  }
  return cards;
}

Json openPack(Json& prof, const std::string& tier, const Rng01& rng) {
  if (!prof["packs"].truthy()) prof.set("packs", Json::object());
  if (!prof["items"].truthy()) prof.set("items", Json::object());
  if (prof["packs"][tier].toInt32() <= 0) return Json::null();
  prof["packs"].set(tier, prof["packs"][tier].toNumber() - 1);
  Json cards = rollPack(tier, prof["items"], rng);
  for (const Json& c : cards.elems()) {
    if (c["dup"].b()) prof.set("xp", (prof["xp"].truthy() ? prof["xp"].toNumber() : 0) + c["xp"].toNumber());
    else prof["items"].set(c["id"].s(), true);
  }
  prof.set("packsOpened", prof["packsOpened"].toInt32() + 1);
  return cards;
}

}  // namespace pickle
