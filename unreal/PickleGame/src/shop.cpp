#include "pickle/game/shop.h"

#include <cmath>
#include <cstdint>
#include <vector>
#include "pickle/game/packs.h"

namespace pickle {

static double num0(const Json& v) { double d = v.toNumber(); return std::isnan(d) || d == 0 ? 0.0 : d; }   // +v || 0

int shopBasePrice(const std::string& r) { return r == "common" ? 150 : r == "rare" ? 400 : r == "epic" ? 900 : r == "legendary" ? 1350 : 0; }
int coinWin(const std::string& d) { return d == "medium" ? 25 : d == "hard" ? 45 : d == "legend" ? 70 : 10; }

int coinsForMatch(const Json& m) {
  static const Json empty = Json::object();
  const Json& o = m.truthy() ? m : empty;
  const Json& mode = o["mode"];
  if (!o["won"].truthy() || o["practice"].truthy() || o["hacked"].truthy()) return 0;
  if (mode.isStr() && (mode.s() == "local" || mode.s() == "tutorial" || mode.s() == "watch")) return 0;
  if (o["humanOpp"].truthy()) return o["kind"].isStr() && o["kind"].s() == "ranked" ? COIN_RANKED : COIN_ONLINE;
  std::string d = o["diff"].truthy() ? o["diff"].toString() : std::string();
  if (d.rfind("surv", 0) == 0) return 70;
  return coinWin(d);
}

Json coinsMatchInput(const Json& mode, const Json& kind, const Json& practice, const Json& hacked, const Json& diff,
                     const Json& humans, const Json& sides, const Json& mySide) {
  bool humanOpp = false;
  if (sides.isArr()) for (size_t i = 0; i < sides.size(); i++) if (sides[i] != mySide && humans.truthy() && humans[i].truthy()) humanOpp = true;
  return Json::obj({{"mode", mode}, {"kind", kind}, {"practice", practice.truthy()}, {"hacked", hacked.truthy()}, {"diff", diff}, {"humanOpp", humanOpp}});
}

void addCoins(Json& prof, const Json& nIn) {
  const Json& P = prof; double n = std::floor(num0(nIn)); if (!(n > 0)) return;
  prof.set("coins", num0(P["coins"]) + n); prof.set("coinsTotal", num0(P["coinsTotal"]) + n);
}
int claimDaily(Json& prof, const std::string& dayKey) {
  const Json& P = prof; if (P["dailyDay"].isStr() && P["dailyDay"].s() == dayKey) return 0;
  prof.set("dailyDay", dayKey); addCoins(prof, DAILY_COINS); return DAILY_COINS;
}
int coinStarter(Json& prof) {
  const Json& P = prof; if (P["coinGift"].truthy()) return 0;
  prof.set("coinGift", true); addCoins(prof, STARTER_COINS); return STARTER_COINS;
}

// FNV-1a hash of the key -> mulberry32 (same bits as shopRng in shop.js)
static std::function<double()> shopRng(const std::string& key) {
  uint32_t h = 2166136261u;
  for (unsigned char c : key) { h ^= c; h *= 16777619u; }
  auto a = std::make_shared<uint32_t>(h);
  return [a] {
    *a += 0x6D2B79F5u; uint32_t t = *a;
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return double(t ^ (t >> 14)) / 4294967296.0;
  };
}

Json dailyDeals(const std::string& dayKey, const Json& ownedIn) {
  static const Json empty = Json::object();
  const Json& owned = ownedIn.truthy() ? ownedIn : empty;
  auto rng = shopRng(dayKey); Json out = Json::array();
  for (int i = 0; i < DEALS_N; i++) {
    std::vector<int> order = {i}; for (int k = 1; k < 4; k++) { if (i - k >= 0) order.push_back(i - k); if (i + k < 4) order.push_back(i + k); }
    for (int r : order) {
      std::vector<const PackItem*> pool;
      for (auto& x : packItems()) {
        const Json& o = owned[x.id];
        if (std::string(x.rarity) == RARITIES[r] && !(o.isBool() && o.b()) && !out.includes(Json(x.id))) pool.push_back(&x);
      }
      if (pool.empty()) continue;
      out.push(pool[size_t(std::floor(rng() * double(pool.size()))) % pool.size()]->id); break;
    }
  }
  return out;
}

Json shopDeals(Json& prof, const std::string& dayKey) {
  const Json& P = prof;
  if (!(P["dealsDay"].isStr() && P["dealsDay"].s() == dayKey) || !P["dealIds"].isArr()) {
    Json own = Json::object(); const Json& items = P["items"];
    if (items.isObj()) for (auto& k : items.keys()) if (items[k].isBool() && items[k].b()) own.set(k, true);
    prof.set("dealIds", dailyDeals(dayKey, own)); prof.set("dealsDay", dayKey);
  }
  return P["dealIds"];
}

Json shopPrice(const std::string& id, const Json& dealIds) {
  const PackItem* it = packItem(id); if (!it) return Json::null();
  int base = shopBasePrice(it->rarity); bool deal = dealIds.isArr() && dealIds.includes(Json(id));
  return Json::obj({{"price", deal ? std::floor(base * (1 - DEAL_OFF)) : double(base)}, {"base", base}, {"deal", deal}});
}

Json buyItem(Json& prof, const std::string& id, const std::string& dayKey) {
  Json pr = shopPrice(id, shopDeals(prof, dayKey));
  if (pr.isNull()) return Json::obj({{"ok", false}, {"why", "not-for-sale"}});
  const Json& P = prof;
  if (!P["items"].truthy()) prof.set("items", Json::object());
  const Json& have = P["items"][id];
  if (have.isBool() && have.b()) return Json::obj({{"ok", false}, {"why", "owned"}});
  double price = pr["price"].d();
  if (num0(P["coins"]) < price) return Json::obj({{"ok", false}, {"why", "coins"}});
  prof.set("coins", num0(P["coins"]) - price); prof["items"].set(id, true); prof.set("bought", P["bought"].toInt32() + 1);
  return Json::obj({{"ok", true}, {"price", price}});
}

static size_t keyCount(const Json& v) {   // Object.keys(v || {}).length
  if (!v.truthy()) return 0;
  if (v.isObj() || v.isArr()) return v.size();
  if (v.isStr()) return v.s().size();
  return 0;
}
bool profAhead(const Json& aIn, const Json& bIn) {
  static const Json empty = Json::object();
  const Json& a = aIn.truthy() ? aIn : empty; const Json& b = bIn.truthy() ? bIn : empty;
  double xa = num0(a["xp"]), xb = num0(b["xp"]); if (xa != xb) return xa > xb;
  double ca = num0(a["coinsTotal"]), cb = num0(b["coinsTotal"]); if (ca != cb) return ca > cb;
  return keyCount(a["items"]) > keyCount(b["items"]);
}

}  // namespace pickle
