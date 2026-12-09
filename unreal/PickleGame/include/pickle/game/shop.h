// PickleGame: port of src/core/shop.js (v2.25) - coins for won matches, the daily claim and starter gift, the item shop's
// prices, daily deals (fixed for the day once picked) and purchases. `prof` is the player's S.prof as a Json object
// (coins, coinsTotal, dailyDay, coinGift, bought, dealsDay, dealIds, items).
#pragma once
#include <string>
#include "pickle/game/json.h"

namespace pickle {

constexpr int DEALS_N = 4, DAILY_COINS = 50, STARTER_COINS = 250, COIN_ONLINE = 50, COIN_RANKED = 60;
constexpr double DEAL_OFF = 0.25;
int shopBasePrice(const std::string& rarity);          // SHOP_PRICE: 150 / 400 / 900 / 1350 (0 for an unknown rarity)
int coinWin(const std::string& diff);                  // COIN_WIN: easy 10, medium 25, hard 45, legend 70 (unknown: easy)

int coinsForMatch(const Json& m);                      // m: {won, mode, kind, practice, hacked, humanOpp, diff}
Json coinsMatchInput(const Json& mode, const Json& kind, const Json& practice, const Json& hacked, const Json& diff,
                     const Json& humans, const Json& sides, const Json& mySide);
void addCoins(Json& prof, const Json& n);
int claimDaily(Json& prof, const std::string& dayKey);
int coinStarter(Json& prof);
Json dailyDeals(const std::string& dayKey, const Json& owned);   // up to DEALS_N item ids
Json shopDeals(Json& prof, const std::string& dayKey);           // today's deals, saved in prof
Json shopPrice(const std::string& id, const Json& dealIds);      // {price, base, deal} or null
Json buyItem(Json& prof, const std::string& id, const std::string& dayKey);   // {ok, price} | {ok:false, why}
bool profAhead(const Json& a, const Json& b);

}  // namespace pickle
