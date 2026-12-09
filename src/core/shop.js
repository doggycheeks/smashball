// ======================= ITEM SHOP + COINS (v2.25): pure logic, tested in tools/sim-test.js, ported to unreal/PickleGame =======================
// Design: docs/superpowers/specs/2026-12-09-item-shop-design.md. Everything lives in S.prof (synced with the account):
//   coins (balance), coinsTotal (coins ever received: the sync tie-break), dailyDay (todayKey of the last daily claim),
//   coinGift (the one-time starter gift was given), bought (purchases), dealsDay / dealIds (today's deals, fixed for the day).
// Coins come from WON matches only: vs CPU by its level (Rookie pays least), online with a human on the other team a flat
// rate; nothing for losses, local two-player, the tutorial, practice, spectating or a match with DEV hacks on.
// Every ranked-pack item (PACK_ITEMS, src/core/packs.js) is for sale at its rarity's price; owned items go to prof.items
// like pack rewards. Four daily deals (one per rarity, from items you don't own) are 25% off; they are picked the first
// time the shop is opened on a day and then kept, so buying one never rolls a fresh discount.
const SHOP_PRICE = {common:150, rare:400, epic:900, legendary:1350};
const DEAL_OFF = 0.25, DEALS_N = 4, DAILY_COINS = 50, STARTER_COINS = 250;
const COIN_WIN = {easy:10, medium:25, hard:45, legend:70};
const COIN_ONLINE = 50, COIN_RANKED = 60;

const shopForSale = id => packItem(id);

// m: {won, mode ('single'|'host'|'guest'|'local'|'tutorial'|'watch'), kind, practice, hacked, humanOpp, diff}
function coinsForMatch(m) {
  m = m || {};
  if (!m.won || m.practice || m.hacked || m.mode === 'local' || m.mode === 'tutorial' || m.mode === 'watch') return 0;
  if (m.humanOpp) return m.kind === 'ranked' ? COIN_RANKED : COIN_ONLINE;
  const d = String(m.diff || '');
  if (/^surv/.test(d)) return COIN_WIN.legend;
  return Object.prototype.hasOwnProperty.call(COIN_WIN, d) ? COIN_WIN[d] : COIN_WIN.easy;   // (own keys only: 'constructor' is no level)
}
// The input above, from who is human (humans[i]) and on which team (sides[i]) the players are; mySide = this player's team.
function coinsMatchInput(mode, kind, practice, hacked, diff, humans, sides, mySide) {
  let humanOpp = false;
  for (let i = 0; i < (sides || []).length; i++) if (sides[i] !== mySide && humans && humans[i]) humanOpp = true;
  return {mode, kind, practice:!!practice, hacked:!!hacked, diff, humanOpp};
}

function addCoins(prof, n) {
  n = Math.floor(+n || 0); if (n <= 0) return;
  prof.coins = (+prof.coins || 0) + n; prof.coinsTotal = (+prof.coinsTotal || 0) + n;
}
function claimDaily(prof, dayKey) {
  if (prof.dailyDay === dayKey) return 0;
  prof.dailyDay = dayKey; addCoins(prof, DAILY_COINS); return DAILY_COINS;
}
function coinStarter(prof) {
  if (prof.coinGift) return 0;
  prof.coinGift = true; addCoins(prof, STARTER_COINS); return STARTER_COINS;
}

// a random number generator seeded by the day (FNV-1a hash of the key -> mulberry32)
function shopRng(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// The day's deals for someone owning `owned`: slot i wants rarity i (common .. legendary); if none of those is left it
// takes the nearest other rarity, lower first (i-1, i+1, i-2, ...); a slot with nothing left is skipped.
function dailyDeals(dayKey, owned) {
  owned = owned || {}; const rng = shopRng(String(dayKey)), out = [];
  for (let i = 0; i < DEALS_N; i++) {
    const order = [i]; for (let k = 1; k < RARITIES.length; k++) { if (i - k >= 0) order.push(i - k); if (i + k < RARITIES.length) order.push(i + k); }
    for (const r of order) {
      const pool = PACK_ITEMS.filter(x => x[2] === RARITIES[r] && owned[x[0]] !== true && !out.includes(x[0]));
      if (!pool.length) continue;
      out.push(pool[Math.floor(rng() * pool.length) % pool.length][0]); break;
    }
  }
  return out;
}
// Today's deals, kept in the save from the first look of the day.
function shopDeals(prof, dayKey) {
  if (prof.dealsDay !== dayKey || !Array.isArray(prof.dealIds)) {
    const own = {}; for (const [k, v] of Object.entries(prof.items || {})) if (v === true) own[k] = true;
    prof.dealIds = dailyDeals(dayKey, own); prof.dealsDay = dayKey;
  }
  return prof.dealIds;
}
function shopPrice(id, dealIds) {
  const it = shopForSale(id); if (!it) return null;
  const base = SHOP_PRICE[it[2]], deal = Array.isArray(dealIds) && dealIds.includes(id);
  return {price:deal ? Math.floor(base * (1 - DEAL_OFF)) : base, base, deal};
}
function buyItem(prof, id, dayKey) {
  const pr = shopPrice(id, shopDeals(prof, dayKey));
  if (!pr) return {ok:false, why:'not-for-sale'};
  prof.items = prof.items || {};
  if (prof.items[id] === true) return {ok:false, why:'owned'};
  if ((+prof.coins || 0) < pr.price) return {ok:false, why:'coins'};
  prof.coins = (+prof.coins || 0) - pr.price; prof.items[id] = true; prof.bought = (prof.bought | 0) + 1;
  return {ok:true, price:pr.price};
}

// Is progress record a further along than b? (account sync + the progress safety copy: the whole record further along
// wins.) More XP; at equal XP more coins ever received; then more items.
function profAhead(a, b) {
  a = a || {}; b = b || {};
  const xa = +a.xp || 0, xb = +b.xp || 0; if (xa !== xb) return xa > xb;
  const ca = +a.coinsTotal || 0, cb = +b.coinsTotal || 0; if (ca !== cb) return ca > cb;
  return Object.keys(a.items || {}).length > Object.keys(b.items || {}).length;
}
