// ======================= RANKED PACKS (v2.9): pure logic, tested in tools/sim-test.js =======================
// Win ranked matches at Gold or above: every PACK_WINS wins earn a pack of your CURRENT rank (gold .. champion). A pack
// holds PACK_CARDS rewards rolled by rarity (higher ranks roll rarer); an item you already own comes back as XP instead.
// Items are cosmetics. Their ids are '<kind>:<value>': design (tops, bottoms and socks) | shoes | finish | hair | head |
// glasses | neck | ears | watch | paddle (face pattern) | ball (skin) | trail | winfx | walkfx (v2.10: every category) | aura (v2.25).
// v2.25: every item here can also be bought for coins in the Shop (src/core/shop.js). Progress lives in S.prof (packWins, packs,
// items), so it syncs with the account like the rest of the profile.
const PACK_WINS = 8, PACK_CARDS = 3;
const PACK_TIERS = ['gold', 'platinum', 'diamond', 'ruby', 'champion'];   // = RANKS ids from index 2 up
const RARITY = {
  common:   {name:'Common', col:'#9fb3c8', xp:50},
  rare:     {name:'Rare', col:'#3ba4ff', xp:100},
  epic:     {name:'Epic', col:'#b65cff', xp:200},
  legendary:{name:'Legendary', col:'#ffc23d', xp:400}
};
const RARITIES = ['common', 'rare', 'epic', 'legendary'];
// chance (%) of each rarity per card, by pack tier
const PACK_ODDS = {gold:[62, 28, 8, 2], platinum:[50, 32, 14, 4], diamond:[40, 34, 19, 7], ruby:[30, 36, 24, 10], champion:[20, 35, 30, 15]};
// [id, name, rarity]: everything a pack can hold
const PACK_ITEMS = [
  ['design:dots', 'Polka Dots', 'common'], ['design:argyle', 'Argyle', 'common'], ['design:waves', 'Waves', 'common'],
  ['design:checker', 'Checkerboard', 'common'], ['design:pixel', 'Pixels', 'common'],
  ['design:tiger', 'Tiger Stripes', 'rare'], ['design:camo', 'Camo', 'rare'], ['design:tiedye', 'Tie-Dye', 'rare'],
  ['shoes:procourt', 'Pro Court shoes', 'rare'], ['shoes:slipon', 'Slip-On shoes', 'rare'], ['finish:patent', 'Patent shoe finish', 'rare'],
  ['design:flames', 'Flames', 'epic'], ['design:lightning', 'Lightning', 'epic'], ['shoes:chunky', 'Chunky Trainers', 'epic'],
  ['finish:metal', 'Metallic shoe finish', 'epic'],
  ['design:galaxy', 'Galaxy', 'legendary'], ['design:holo', 'Holographic', 'legendary'], ['design:gold', 'Gold Trim', 'legendary'],
  ['finish:glow', 'Glow shoe finish', 'legendary'],
  // v2.10: every category (cosmetics.js, fx.js, models.js)
  ['glasses:aviator', 'Aviators', 'common'], ['neck:pearls', 'Pearl necklace', 'common'], ['ears:hoops', 'Hoop earrings', 'common'],
  ['paddle:sunset', 'Sunset paddle', 'common'], ['ball:swirl', 'Swirl ball', 'common'], ['winfx:stars', 'Star burst', 'common'], ['walkfx:sparkles', 'Sparkle walkout', 'common'],
  ['hair:afro', 'Afro', 'rare'], ['head:catears', 'Cat ears', 'rare'], ['glasses:heart', 'Heart glasses', 'rare'], ['glasses:star', 'Star glasses', 'rare'],
  ['neck:cuban', 'Cuban link chain', 'rare'], ['ears:diamonds', 'Diamond earrings', 'rare'], ['watch:smart', 'Smart watch', 'rare'], ['paddle:tigerp', 'Tiger paddle', 'rare'],
  ['paddle:neon', 'Neon Grid paddle', 'rare'], ['ball:rainbow', 'Rainbow ball', 'rare'], ['trail:fire', 'Fire trail', 'rare'], ['trail:gold', 'Gold trail', 'rare'],
  ['winfx:fireworks', 'Fireworks', 'rare'], ['walkfx:flames', 'Flame walkout', 'rare'],
  ['hair:mohawk', 'Mohawk', 'epic'], ['head:horns', 'Devil horns', 'epic'], ['head:viking', 'Viking helmet', 'epic'], ['glasses:shield', 'Shield shades', 'epic'],
  ['neck:medallion', 'Medallion', 'epic'], ['watch:gold', 'Gold watch', 'epic'], ['paddle:graffiti', 'Graffiti paddle', 'epic'], ['paddle:circuit', 'Circuit paddle', 'epic'],
  ['ball:glow', 'Glow ball', 'epic'], ['trail:rainbow', 'Rainbow trail', 'epic'], ['winfx:lightning', 'Lightning strike', 'epic'], ['walkfx:aura', 'Aura walkout', 'epic'],
  ['head:halo', 'Halo', 'legendary'], ['paddle:holo', 'Hologram paddle', 'legendary'], ['ball:galaxy', 'Galaxy ball', 'legendary'], ['trail:electric', 'Electric trail', 'legendary'],
  ['winfx:royal', 'Royal shower', 'legendary'], ['walkfx:storm', 'Storm walkout', 'legendary'],
  // v2.11 bottom / sock designs (laid out round the legs)
  ['bdesign:camo', 'Camo bottoms', 'common'], ['bdesign:checker', 'Checker bottoms', 'common'], ['bdesign:splatter', 'Paint splatter bottoms', 'rare'],
  ['bdesign:tiger', 'Tiger bottoms', 'rare'], ['bdesign:flames', 'Flame bottoms', 'epic'], ['bdesign:lightning', 'Lightning bottoms', 'epic'],
  ['bdesign:galaxy', 'Galaxy bottoms', 'legendary'], ['bdesign:goldpipe', 'Gold piping', 'legendary'],
  // v2.25 shop launch: auras (look.aura), shoes, effects, paddle patterns, ball designs
  ['aura:golddust', 'Gold Dust aura', 'common'], ['aura:frost', 'Frost aura', 'common'], ['aura:shadow', 'Shadow aura', 'rare'],
  ['aura:electric', 'Electric aura', 'epic'], ['aura:rainbow', 'Rainbow aura', 'epic'], ['aura:ember', 'Ember aura', 'legendary'],
  ['shoes:retro', 'Retro Runner shoes', 'rare'], ['shoes:knit', 'Knit shoes', 'rare'], ['shoes:strap', 'Strap Court shoes', 'epic'],
  ['trail:smoke', 'Smoke trail', 'common'], ['trail:hearts', 'Hearts trail', 'rare'], ['trail:comet', 'Comet trail', 'epic'],
  ['winfx:bubbles', 'Bubbles', 'common'], ['winfx:coins', 'Coin rain', 'rare'], ['winfx:shockwave', 'Shockwave', 'epic'],
  ['walkfx:petals', 'Petal walkout', 'common'], ['walkfx:ice', 'Ice walkout', 'rare'], ['walkfx:pixel', 'Pixel walkout', 'epic'],
  ['paddle:topo', 'Topo paddle', 'common'], ['paddle:aurora', 'Aurora paddle', 'rare'], ['ball:checker', 'Checker ball', 'common'], ['ball:lava', 'Lava ball', 'epic']
];
const packItem = id => PACK_ITEMS.find(x => x[0] === id) || null;

// tier of the pack a win at rank index `rankIdx` counts toward (null below Gold)
function packTierOf(rankIdx) { return rankIdx >= 2 ? PACK_TIERS[Math.min(PACK_TIERS.length - 1, rankIdx - 2)] : null; }

// After a ranked result: counts a win at Gold+ and returns the tier of a pack earned now (or null).
// prof: {packWins, packs:{tier:n}} (fields are created if missing). Placement games don't count (no rank yet).
function packOnRankedResult(prof, won, rankIdx, placement) {
  prof.packWins = prof.packWins | 0; prof.packs = prof.packs || {};
  const tier = packTierOf(rankIdx);
  if (!won || placement || !tier) return null;
  prof.packWins++;
  if (prof.packWins < PACK_WINS) return null;
  prof.packWins = 0; prof.packs[tier] = (prof.packs[tier] | 0) + 1;
  return tier;
}

// Roll one pack. owned: {id:true}. rng: () => [0, 1). Returns PACK_CARDS cards {id, name, rarity, dup, xp}.
// Guarantees: at least one Rare or better in every pack, and an Epic or better in a Champion pack. A rarity whose items
// you all own still pays its XP; otherwise an item you don't have yet is preferred (no duplicates while new ones exist).
function rollPack(tier, owned, rng) {
  rng = rng || Math.random; owned = Object.assign({}, owned || {});
  const odds = PACK_ODDS[tier] || PACK_ODDS.gold, cards = [];
  const pickRarity = () => { let r = rng() * 100; for (let i = 0; i < 4; i++) { r -= odds[i]; if (r < 0) return RARITIES[i]; } return 'common'; };
  const rar = []; for (let i = 0; i < PACK_CARDS; i++) rar.push(pickRarity());
  const best = () => Math.max(...rar.map(r => RARITIES.indexOf(r)));
  if (best() < 1) rar[PACK_CARDS - 1] = 'rare';
  if (tier === 'champion' && best() < 2) rar[PACK_CARDS - 1] = 'epic';
  rar.sort((a, b) => RARITIES.indexOf(a) - RARITIES.indexOf(b));   // the best card is revealed last
  for (const r of rar) {
    const pool = PACK_ITEMS.filter(x => x[2] === r), fresh = pool.filter(x => !owned[x[0]]);
    const from = fresh.length ? fresh : pool, it = from[Math.floor(rng() * from.length) % from.length];
    const dup = !!owned[it[0]]; owned[it[0]] = true;
    cards.push({id:it[0], name:it[1], rarity:r, dup, xp:dup ? RARITY[r].xp : 0});
  }
  return cards;
}

// Open one pack of `tier` from prof.packs: rolls it, adds the new items to prof.items, duplicate XP to prof.xp.
function openPack(prof, tier, rng) {
  prof.packs = prof.packs || {}; prof.items = prof.items || {};
  if ((prof.packs[tier] | 0) <= 0) return null;
  prof.packs[tier]--;
  const cards = rollPack(tier, prof.items, rng);
  for (const c of cards) { if (c.dup) prof.xp = (prof.xp || 0) + c.xp; else prof.items[c.id] = true; }
  prof.packsOpened = (prof.packsOpened | 0) + 1;
  return cards;
}
