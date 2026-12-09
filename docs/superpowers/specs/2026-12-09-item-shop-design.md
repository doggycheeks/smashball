# Item shop, coins and new cosmetics: design

Date: 2026-12-09. Status: drafted from the owner's answers, awaiting approval. Target version: v2.25.0.

## Intent

The owner wants players to **buy cosmetics to customize their character**. Today almost every non-free cosmetic comes
only from ranked packs (8 ranked wins at Gold+ per pack), so most players never see most items. The shop adds a
second, open road:

- Players earn **coins by winning**. An easier CPU pays less (owner).
- A free **daily coins** claim (owner).
- A **shop** sells cosmetics for coins. Plainer items cost less, rarer ones more (owner).
- Ranked-pack items move into the shop.
- New cosmetics come with it: an **aura** around the player, **new shoes** and **more effect choices** (owner).
- Everything that is game logic is carried into the **Unreal port** too (owner).

## Goals

- **Coin balance.** It is always visible in the top bar. Coins are earned only by winning real matches.
- **Shop screen.** It has two parts:
  - "Today's deals": 4 items at 25% off, changing daily.
  - Every item for sale, sorted by category.
  - You can try any item on before buying it.
- **Home screen "Daily coins" card**, with one claim per day.
- **Results card** shows the coins earned next to the XP.
- **Real pictures instead of emojis** on every item tile: the Shop, Customize and the pack cards. Each item is rendered
  in the game on the player's own character.
- **New cosmetics:**
  - 6 auras.
  - 3 shoe models.
  - 3 trails, 3 point-win effects and 3 walkouts.
  - 2 paddle patterns and 2 ball designs.
- **Same rules in the Unreal C++ logic (PickleGame)**, checked against the JS.

## Non-goals

- **No buying from Customize.** The owner rejected that mockup. Customize keeps its try-on for locked items and shows
  where to get them.
- **No real money**, nothing paid, nothing server-side. Coins are trust-based like XP and ELO (a local save synced to
  the account).
- **No change to ranked packs' odds, rewards or duplicate XP.**
- **Rank finishes and the crown are not for sale.** They show your rank and stay earned-only.
- **No coins for losing.** The owner said coins come from winning.
- **No database schema change.**

## Anti-goals (a failure even if it works)

- **An aura that covers the screen or the ball in rallies.** The owner gave the same rule for the rank smoke: it must
  stay skinny and out of the way.
- **Easy coin farming.** Rookie wins must pay little.
- **Losing anyone's progress or items.** `S.prof` / `S.career` are never reset or reshaped. New fields get defaults.
- **A frame-rate drop in matches.** The aura must fit the 60 FPS (High 120) budget.
- **A visible freeze when the shop opens.**

## Constraints

- **One file, plain `<script>` tags, works from file://.** These are the usual delivery rules (CLAUDE.md).
- **Saves.** New fields go in `DEF.prof` (src/settings.js), and old saves load through `Object.assign`.
- **Account sync is not a merge.** `cloudApplyProfile` (src/cloud.js) keeps whichever `prof` has more XP. Claiming
  coins or buying doesn't change XP, so a tie is possible:
  - Ties are broken by a lifetime counter `coinsTotal` (coins ever received), then by the number of owned items.
  - The record further along still wins whole. This is not a field-by-field merge.
- **Effects travel through the look.** Every effect a player wears must be a look field (`LOOK_DEF`) so online
  opponents and spectators see it, exactly like `ballTrail` / `winFx` / `walkFx`.
- **Unreal.**
  - `src/core/*.js` changes are mirrored in `unreal/PickleGame` (C++17, `-ffp-contract=off`, checked by
    `unreal/PickleGame/test/run.sh` against the JS).
  - The visual effects are NOT portable yet: the UE project doesn't exist, and no effects are ported. They go on the
    `unreal/ROADMAP.md` "later" list with their settings written out as numbers.
  - New shoes reach Unreal through `unreal/tools/export_assets.py`, which converts every model.
- **Top bar.** The owner removed the Ranked / Stats tabs; don't bring them back. A new Shop tab is what the owner asked for.
- **Workflow.** Branch + draft PR, change log, version bump, WHATS_NEW entry, sim-test (74 + new) and both Unreal test
  suites green, build, report sizes, copy the build to Downloads. Then merge (standing OK) and check the live site.

## Approaches considered

### For the item pictures (owner picked A)

- **A. Rendered live in the game (chosen).**
  - The game renders each item on the player's own character, cropped to the part that matters, or a frozen frame of
    an effect. The pictures are cached.
  - They always match what you get, effects included, and add no file size.
  - They cost about a second of drawing the first time the shop opens, so tiles fill in progressively.
- **B. Pre-rendered Blender PNGs.**
  - Most consistent and instant.
  - But effects only exist in the game's code, so they'd still need A. Every change means re-rendering, and the file
    grows a few MB.
- **C. Spinning live 3D tiles.**
  - Best looking.
  - But 60+ live views would cost frame rate, and browsers cap the number of WebGL contexts.

### For the shop layout (owner picked "both")

- **Full catalog only.** Simple, but there's no reason to come back each day.
- **Daily rotation only (Fortnite style).** The item you want may not be on sale for days.
- **Both (chosen).** Everything is always for sale, plus 4 daily deals at 25% off.

### Where you buy (owner picked option 1, rejected option 2)

- The **Shop screen** is the only place to buy.
- Customize shows locked items' price and "Shop" but has no Buy button.

### Aura visibility (owner picked "always on, kept low")

- **Chosen: always on, kept low.** During rallies it stays around the feet and legs. Between points, in the walkout
  and in menus it grows to the full body.
- Rejected: only between points (you'd rarely see what you paid for); always on at full size (blocks the view).

## The design

### Coins (pure logic: new `src/core/shop.js`, tested in `tools/sim-test.js`)

**Prices by rarity** (the rarities already used by packs, `RARITY` in packs.js):

| Rarity | Price | In today's deals (25% off, rounded down) |
|---|---|---|
| Common | 150 | 112 |
| Rare | 400 | 300 |
| Epic | 900 | 675 |
| Legendary | 1,350 (owner) | 1,012 |

**Coins per WON match** (losses pay 0):

| Match | Coins |
|---|---|
| vs CPU, Rookie (`easy`) | 10 |
| vs CPU, Amateur (`medium`) | 25 |
| vs CPU, Pro (`hard`) | 45 |
| vs CPU, Legend (`legend`, and Survival's `surv<N>` past the ladder) | 70 |
| Online casual with at least one human on the OTHER team (quick match, friend code, lobby, tournament) | 50 |
| Ranked online with at least one human on the other team (1v1 or 2v2) | 60 |

- **Online matches with no human opponent.** A lobby host alone with CPUs, two humans teamed against CPUs, or a
  ranked 2v2 queue filled with CPU opponents pays by the hardest CPU opponent's difficulty, not the flat online rate.
  Otherwise one player alone in a lobby vs Rookie CPUs would earn 50 a win. `coinsForMatch` therefore gets whether a
  human sits on the opposing team: from `Sim.ctrl` / the lobby seats, the same on every route.
- **Ranked vs CPU, career, game modes (King of the Court, Survival, Mini) and doubles vs CPU** pay by the CPU's
  difficulty from the table above. A match with mixed CPU difficulties uses the opponents' hardest.
- **Pay 0:** tutorial, practice (free practice, rally practice, Target Practice), local two-player, spectating, and any
  match with a DEV hack switched on (`Game.hacked`).

**Daily coins: 50.**

- They can be claimed once per local calendar day (the `todayKey()` already used for "first ranked win of the day").
- Coins are added only when you click Claim. Unclaimed days don't pile up.

**Starter gift: 250 coins** on first load of v2.25 (my call, see "Calls I made"), so every player can buy something
on day one. A flag in prof makes sure it is given once.

**Saves.** New `S.prof` fields, with these defaults in `DEF.prof`:

| Field | Default | Meaning |
|---|---|---|
| `coins` | 0 | the balance |
| `coinsTotal` | 0 | lifetime coins received: wins, daily, gift. It is the sync tie-breaker |
| `dailyDay` | `''` | the `todayKey()` of the last claim |
| `coinGift` | `false` | whether the starter gift has been given |
| `bought` | 0 | number of purchases, for a later title |
| `dealsDay` | `''` | the `todayKey()` the saved deals belong to |
| `dealIds` | `[]` | today's 4 (or fewer) deal item ids, fixed for the day |

Purchases add to the existing `prof.items` (the same set packs fill), so owning works everywhere already.

**Functions.** The shapes are suggestions. The builder fixes the exact signatures in the plan, and they must port 1:1 to C++.

- `coinsForMatch({won, kind, mode, diff, oppDiffs, practice, tutorial, hacked, watching})` → number.
- `shopPrice(id, dealIds)` → `{price, base, deal}`. `deal` is true when the item is in today's deals.
- `shopDeals(prof, dayKey)` → today's deal ids. If `prof.dealsDay !== dayKey`, it picks them with `dailyDeals` and
  saves them in `prof.dealsDay` / `prof.dealIds`. Otherwise it returns the saved ones unchanged. This fixes the deals
  at the first shop open of the day: buying a deal (or a pack dropping one) does NOT re-roll the others into a fresh
  discount. A bought deal shows "Owned" until midnight. Two devices on the same day can show different deals; that's
  acceptable (the save sync keeps whole records anyway).
- `dailyDeals(dayKey, owned)` → 4 item ids (pure; only called when a new day's deals are picked):
  - One per rarity: Common, Rare, Epic and Legendary.
  - Picked by a seeded random number from the day key, from items you don't own and that are for sale.
  - If a rarity has nothing unowned left, take an unowned item from the nearest other rarity. If you own everything,
    show fewer deals.
  - The same player sees the same deals all day. Different players can see different deals (it depends on what they own).
- `claimDaily(prof, dayKey)` → coins added (0 if already claimed today).
- `buyItem(prof, id, dayKey)` (uses `shopDeals` for the price) → `{ok, price}` or `{ok:false, why:'owned'|'coins'|'not-for-sale'}`. It subtracts the
  coins, sets `prof.items[id]` and counts `bought`.
- `SHOP_ITEMS` = every item for sale: `PACK_ITEMS` plus the new items below. Free items and rank-only items are not
  for sale.

### What's for sale

- **Every item in `PACK_ITEMS`** (58), at its pack rarity's price. Packs still drop them as well.
- **The new items.** They are also added to `PACK_ITEMS` so packs can drop them. None are free.

| Kind | Common | Rare | Epic | Legendary |
|---|---|---|---|---|
| Aura (new look field `aura`, item ids `aura:<id>`) | Gold Dust, Frost | Shadow | Electric, Rainbow | Ember |
| Shoes (`shoes:<id>`) | | Retro Runner, Knit | Strap Court | |
| Ball trail (`trail:`) | Smoke | Hearts | Comet | |
| Point-win (`winfx:`) | Bubbles | Coin Rain | Shockwave | |
| Walkout (`walkfx:`) | Petals | Ice | Pixel Spawn | |
| Paddle pattern (`paddle:`) | Topo lines | Aurora | | |
| Ball design (`ball:`) | Checker | | Lava | |

Names and the exact look of each piece are the builder's to refine. The rarity spread above is what sets the prices.

### The aura (new effect slot)

- **Look field `aura`** (`''` = none) in `LOOK_DEF`. It travels online and to spectators like `walkFx`.
- **Customize.** It gets a picker under Customize → Effects, with the court showcase (`previewShow`).
- **Rendering.** It is anchored at the rig root (feet) and follows the player. Each aura is one or two draw calls,
  built on `particles.js` (PFX) and/or a ground ring. Its size depends on the situation:

  | Situation | Height | Radius |
  |---|---|---|
  | During a rally (point live) | below ~1.0 m, feet to hips; ground ring and particles only | ~0.6 m |
  | Between points, walkout intro, menus / Customize / Shop preview | up to the full body, ~1.9 m | same |

  - It eases between the two sizes over ~0.4 s.
  - Particles are thin and short-lived (the rank-smoke rule), and never sit between the camera and the ball at head
    height.
- **The six auras:**

  | Aura | Look |
  |---|---|
  | Gold Dust | glittering motes |
  | Frost | snowflakes swirling at the feet, pale-blue ring |
  | Shadow | dark wisps, normal blending so it reads on bright courts |
  | Electric | small arcs crackling round the legs (reuse `cosBoltPath`) |
  | Rainbow | a hue-cycling ring on the court + a few motes |
  | Ember | sparks rising + warm glow ring |

- **Graphics quality.**
  - Low: the ground ring only.
  - Medium / High: everything.
  - The "Rank effects" off switch does not hide it: it is a purchased look item, so it is always shown, reduced on Low
    (my call).
- **Performance.** A budget check in the plan: 4 players with Ember in a doubles match must stay within the frame
  budget on the owner's Mac (measure with the v2.20 FPS readout / H panel).

### New shoes

- `blender/build_shoes.py` gets three more shapes on the same parametric last: Retro Runner (suede panels, chunky
  side stripe), Knit (sock-like collar, no laces, knit texture via the material), Strap Court (two velcro straps
  instead of laces).
- They are exported into `assets/models/shoes.glb`. `SHOE_MODELS` / `EXTRA_SHOES` get the new entries.
- Run `tools/bake_ao.py` on shoes.glb afterwards (CLAUDE.md v2.21).
- The colours follow the existing shoe colour fields.

### New effects

- **Trails, point-win effects and walkouts** are new entries in `TRAILS` / the winFx table / the walkFx table in
  `src/render/fx.js`, built with the existing PFX atlas. A new atlas sprite (heart, coin, bubble, petal) is allowed.
- **Paddle patterns** go in `PADDLE_PATTERNS`. **Ball designs** go in `BALL_SKINS`.

### Item pictures (approach A)

- **Every tile that showed an emoji (`COS_ICON`) or a painted 2D thumbnail** (`paintDesignThumb`, `paintBottomThumb`,
  `paintShoeThumb`) shows a rendered picture instead. This covers Shop tiles, Customize tiles and pack cards.
- **How they are made:**
  - The existing Customize preview renderer (`pr` in src/ui/menu.js) renders into an offscreen render target. Don't
    create another WebGL context.
  - The picture is copied to a 2D canvas / image and cached in memory by (item id + the look fields that tint it).
  - Pictures are rendered a few per frame, so tiles fill in progressively and nothing freezes.
- **Framing per kind:**

  | Kind | Framing |
  |---|---|
  | Hair, headwear, glasses, earrings | head and shoulders |
  | Necklaces | neck and chest |
  | Watches | wrist |
  | Tops / top designs | torso |
  | Bottoms / bottom and sock designs | legs |
  | Shoes | feet, 3/4 view |
  | Paddle patterns / rank finishes | paddle face |
  | Ball designs | the ball |
  | Aura, walkout | full body with a frozen effect frame |
  | Trail | ball + frozen trail |
  | Point-win | frozen burst |

- **"None" options** keep a simple drawn icon. The emoji set (`COS_ICON`) goes away.
- **The pack-opening overlay's cards** use the same pictures.

### Screens

- **Top bar.**
  - A new **Shop** tab between Customize and Career stats (`NAV_TAB`, `navUpdate`).
  - A **coin balance pill** beside the profile card, also visible under 1240 px (where the card shrinks to the
    avatar).
- **Shop screen (`sShop`).** The mockup's option 1, plus a preview stage:
  - **Left / main column:**
    - "Today's deals": 4 large cards with rarity colour, a -25% badge, the old price struck through, and a countdown to
      local midnight.
    - "All items": category chips (Auras, Shoes, Clothes designs, Hair & headwear, Accessories, Paddle, Ball, Trails,
      Point-win, Walkouts), then a grid of tiles with a picture, name, rarity colour and price, or "Owned".
  - **Right column:**
    - The character preview, using the same preview canvas as Customize, moved here like the home stage.
    - Clicking a tile tries the item on: `UI.tryOn`. Effects play the `previewShow` showcase.
    - Under the preview: name, rarity, price and a **Buy** button. Buying takes two clicks: "Buy for 1,010", then
      "Confirm".
    - Not enough coins: the button is disabled with the text "Need 230 more coins".
    - After buying, the button becomes **"Equip"**, which sets the look field and saves.
  - Leaving the screen ends the try-on (as Customize does).
- **Customize.** Locked tiles keep the try-on. Their lock label changes from the rank/pack text to "Shop · 400".
  Rank-only items keep their rank text.
- **Home.**
  - A **"Daily coins"** card in `#homeCards` (`renderHome`, lobbyhome.js), styled warm gold.
  - It says "Claim 50" when available, and "Next in 7h 42m" after.
  - Claiming plays a small coin burst and updates the pill.
- **Results card.** A line beside the XP: "Coins +45 (won vs Pro)". On a loss: nothing, or a muted "Win to earn coins"
  (builder's choice).
- **Ranked card / pack cards.** Unchanged apart from the pictures.

### Unreal

- **`unreal/PickleGame`.**
  - A new `shop` unit (`include/pickle/game/shop.h`, `src/shop.cpp`) ports `src/core/shop.js` 1:1.
  - `settings` gets the new `DEF.prof` fields and the `aura` look field.
  - `profile` / `matchflow` award the coins and show the results line text.
  - `packs` gets the new `PACK_ITEMS`.
  - The README table gets the new row.
  - `unreal/PickleGame/test/js_reference.js` + run.sh compare coins for every match kind × difficulty × won/lost, deals
    for many day keys × owned sets, claims and purchases (including refusals).
- **`unreal/ROADMAP.md`.** "Later → Effects" lists the aura and the new trails / point-win / walkout effects, with
  their parameters (particle counts, sizes, colours, lifetimes, heights) copied from the JS.
- **`unreal/tools/export_assets.py`.** Re-run so the new shoes.glb is in `unreal/assets/ue/`. `check_assets.py` must
  be ALL OK.

### Tests

- **sim-test (new section).** Covers:
  - Prices and deal prices.
  - `coinsForMatch` for every row of the table, including 0 for losses, practice, tutorial, local, watching and hacked.
  - Deals: deterministic per day, one per rarity, never owned items, fall back when a rarity is exhausted. Fixed for
    the day once saved: buying a deal leaves the other three and the day's prices unchanged.
  - Coins with and without a human opponent: a lobby alone vs Rookie CPUs pays 10, not 50.
  - Daily claim: once per day, not stacking.
  - Purchase: success, not enough coins, already owned, not for sale, rank-only refused.
  - Starter gift once.
  - The sync tie-break picks the record with more `coinsTotal` at equal XP.
  - Every `SHOP_ITEMS` id has a picker entry and renders (no unknown ids).
- **Browser checks (scratchpad scripts, muted headless Chrome).**
  - Shop opens with no freeze longer than one frame budget, and the tiles fill in.
  - Buying works end to end.
  - The daily card claims once.
  - The results card shows coins.
  - Aura screenshots in a rally vs between points.
  - The 4-player FPS check.

## Calls I made (owner can overrule)

- **Starter gift of 250 coins** to everyone on first load, so the shop isn't empty-handed for existing players.
- **Starter gift is not based on past wins.** Rejected alternative: back-paying coins for past wins (`prof.won`). It
  would give veterans thousands at once and skip the economy.
- **Daily coins reset at local midnight.** Same as "first ranked win of the day".
- **Deals are chosen per player** (from what they don't own), not one global set.
- **Pack duplicates still pay XP, not coins.**
- **Deals are fixed at the first shop open each day** (saved in prof), so buying one never re-rolls a new discount.
- **The flat online rate needs a human on the other team.** Otherwise the match pays by the hardest CPU's difficulty.
- **Hacked (DEV) matches pay no coins.**
- **The aura is always shown, reduced on Low quality.** It is not tied to the "Rank effects" switch.
- **A Buy button needs two clicks to confirm.**
- **Rarities and names of the new items** are as in the table above.
- **The Shop tab sits between Customize and Career stats.**

## Left to the builder

- Exact function signatures and file split inside the plan, keeping the C++ port 1:1.
- Visual details of each new effect, shoe, pattern and ball within the constraints above.
- Picture render size, cache size and how many to render per frame, as long as nothing freezes.
- Wording of the WHATS_NEW entry, toasts and labels (plain, player-facing).
