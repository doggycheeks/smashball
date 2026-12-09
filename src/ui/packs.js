// ======================= RANKED PACKS UI + COSMETIC UNLOCKS (v2.9) =======================
// The rules / odds live in src/core/packs.js. Here: what is free and what a pack unlocks, the little painted
// thumbnails used in Customize and on the pack cards, the Ranked "Packs" card and the pack-opening screen (a foil pack
// that charges up and bursts open, then three cards to flip, coloured by rarity).
const FREE_ITEMS = new Set(['aura:', 'design:', 'design:hoops', 'design:pinstripes', 'design:sash', 'design:split', 'design:sleeves',
  'design:panels', 'design:chevron', 'design:gradient', 'shoes:court', 'shoes:runner', 'shoes:hightop', 'shoes:skate', 'finish:',
  // v2.10
  'hair:curls', 'hair:spiky', 'head:partyhat', 'head:headphones', 'glasses:off', 'glasses:on', 'glasses:round', 'neck:off', 'neck:on', 'neck:silver',
  'ears:', 'ears:studs', 'watch:', 'watch:sport', 'paddle:marble', 'paddle:pixelp', 'ball:', 'ball:twotone', 'ball:stripe', 'trail:', 'trail:ice',
  'winfx:', 'winfx:confetti', 'winfx:sparks', 'walkfx:', 'walkfx:smoke',
  'bdesign:', 'bdesign:stripe', 'bdesign:triple', 'bdesign:piping', 'bdesign:block', 'bdesign:twotone', 'bdesign:cuffs']);   // (v2.11)
// v2.10 the item lists of each new Customize section: [value, name]
const COS_LISTS = {
  hair:[['afro', 'Afro'], ['curls', 'Curls'], ['mohawk', 'Mohawk'], ['spiky', 'Spiky']],
  head:[['partyhat', 'Party hat'], ['headphones', 'Headphones'], ['catears', 'Cat ears'], ['horns', 'Devil horns'], ['viking', 'Viking helmet'], ['halo', 'Halo']],
  glasses:[['off', 'None'], ['on', 'Sunglasses'], ['round', 'Round'], ['aviator', 'Aviators'], ['heart', 'Heart'], ['star', 'Star'], ['shield', 'Shield shades']],
  neck:[['off', 'None'], ['on', 'Gold chain'], ['silver', 'Silver chain'], ['pearls', 'Pearls'], ['cuban', 'Cuban link'], ['medallion', 'Medallion']],
  ears:[['', 'None'], ['studs', 'Studs'], ['hoops', 'Hoops'], ['diamonds', 'Diamonds']],
  watch:[['', 'None'], ['sport', 'Sport'], ['smart', 'Smart'], ['gold', 'Gold']],
  trail:[['', 'Standard'], ['ice', 'Ice'], ['fire', 'Fire'], ['gold', 'Gold'], ['rainbow', 'Rainbow'], ['electric', 'Electric'],
    ['smoke', 'Smoke'], ['hearts', 'Hearts'], ['comet', 'Comet']],
  winfx:[['', 'None'], ['confetti', 'Confetti'], ['sparks', 'Sparks'], ['stars', 'Star burst'], ['fireworks', 'Fireworks'], ['lightning', 'Lightning strike'], ['royal', 'Royal shower'],
    ['bubbles', 'Bubbles'], ['coins', 'Coin rain'], ['shockwave', 'Shockwave']],
  walkfx:[['', 'None'], ['smoke', 'Smoke'], ['sparkles', 'Sparkles'], ['flames', 'Flames'], ['aura', 'Aura'], ['storm', 'Storm'],
    ['petals', 'Petals'], ['ice', 'Ice'], ['pixel', 'Pixel']],
  aura:[['', 'None'], ['golddust', 'Gold Dust'], ['frost', 'Frost'], ['shadow', 'Shadow'], ['electric', 'Electric'], ['rainbow', 'Rainbow'], ['ember', 'Ember']]   // v2.25 (aura.js)
};
function itemOwned(id) { return FREE_ITEMS.has(id) || !!(S.prof.items && S.prof.items[id]); }
function itemRarity(id) { const it = packItem(id); return it ? it[2] : null; }
const PACK_TIER_COL = {gold:['#ffe08a', '#d39b12', '#6b4300'], platinum:['#f1fbff', '#9fd2e6', '#2f5566'], diamond:['#d8f4ff', '#3fb3ff', '#0a3a74'],
  ruby:['#ffc2cf', '#e3194b', '#5a0018'], champion:['#f6dcff', '#9b4dff', '#2c0a5c']};
const tierName = t => (RANKS.find(r => r.id === t) || {name:t}).name;

// ---- item pictures (v2.25: rendered on your character by src/ui/itempics.js; the emojis and the painted 2D
// thumbnails are gone) ----
function itemThumb(id, look, size, key) { return itemPic(id, look, size || 64, key); }
// a small drawn padlock for locked tiles (instead of an emoji)
const LOCK_SVG = '<svg class="lockIco" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="2.5" y="7" width="11" height="8" rx="2" fill="currentColor"/></svg>';
// Customize: a row of item tiles (thumbnail + name; locked = rarity + "Ranked packs", click previews it)
function itemTiles(container, kind, opts, L, key) {
  const box = document.createElement('div'); box.className = 'tiles itemTiles';
  for (const [v, name] of opts) {
    const id = kind + ':' + v, open = itemOwned(id), r = itemRarity(id), t = document.createElement('div');
    t.className = 'tile itemTile' + ((L.look[key] || '') === v ? ' on' : '') + (open ? '' : ' locked') + (!open && isTrying(v, key) ? ' trying' : '');
    if (r) t.style.setProperty('--rar', RARITY[r].col);
    t.appendChild(itemThumb(id, L.look, 52, key));
    const nm = document.createElement('span'); nm.innerHTML = (open ? '' : LOCK_SVG) + esc0(name); t.appendChild(nm);
    const sale = !open && typeof shopPrice === 'function' && shopPrice(id, shopDeals(S.prof, todayKey()));   // (v2.25 for sale in the Shop)
    if (r) { const sm = document.createElement('small'); sm.className = 'rar'; sm.textContent = open ? RARITY[r].name : sale ? 'Shop · ' + sale.price.toLocaleString('en-US') : RARITY[r].name + ' · Ranked packs'; t.appendChild(sm); }
    t.onclick = () => {
      const show = {trail:1, winfx:1, walkfx:1, aura:1}[kind] && typeof previewShow === 'function';   // (v2.11.2 the Effects showcase)
      if (!open) { L.try(key, v, RARITY[r].name + (sale ? ' · in the Shop for ' + sale.price.toLocaleString('en-US') + ' coins' : ' · from Ranked packs'), name); if (show) previewShow(kind, v); return; }
      L.set(key, v); renderCustom(); if (show) previewShow(kind, v);
    };
    box.appendChild(t);
  }
  container.appendChild(box);
}

// ---- earning (called from rankedMatchEnd) ----
function packsAfterRanked(won, rec, placement) {
  const tier = packOnRankedResult(S.prof, won, rec.rank, placement); save();
  if (tier) return `<div class="rkPromo packEarned">🎁 ${tierName(tier)} Pack earned! Open it in Ranked → Packs</div>`;
  if (won && !placement && packTierOf(rec.rank)) return `<div class="dim">🎁 Pack progress: ${S.prof.packWins} / ${PACK_WINS} wins</div>`;
  return '';
}
function packsTotal() { return Object.values(S.prof.packs || {}).reduce((a, b) => a + (b | 0), 0); }

// ---- Ranked screen card ----
function renderRankedPacks() {
  const el = $('rkPacks'); if (!el) return;
  const rec = myRanked(RK.mode), tier = packTierOf(rec.rank), n = S.prof.packWins | 0, packs = S.prof.packs || {};
  let h = '<h3>Ranked packs</h3>';
  h += tier ? `<div class="pkProg"><div class="dim">Next ${tierName(tier)} Pack: <b>${n} / ${PACK_WINS}</b> wins</div><div class="rkBar"><i style="width:${Math.round(n / PACK_WINS * 100)}%;background:${PACK_TIER_COL[tier][1]}"></i></div></div>`
    : `<div class="dim" style="margin-bottom:8px">Reach <b style="color:${RANKS[2].col}">Gold</b> to start earning packs: every ${PACK_WINS} ranked wins at your rank = 1 pack of that rank (higher ranks hold rarer rewards).</div>`;
  const have = PACK_TIERS.filter(t => packs[t] > 0);
  h += have.length ? '<div class="pkStacks">' + have.map(t => `<button class="pkStack" data-tier="${t}" style="--p1:${PACK_TIER_COL[t][0]};--p2:${PACK_TIER_COL[t][1]};--p3:${PACK_TIER_COL[t][2]}">
      <span class="pkMini">${rankIcon(t, 30)}</span><b>${tierName(t)} Pack</b><span class="pkCount">×${packs[t]}</span><em>Open</em></button>`).join('') + '</div>'
    : '<div class="dim">No packs to open yet.</div>';
  const owned = PACK_ITEMS.filter(x => itemOwned(x[0])).length;
  h += `<div class="dim pkColl">Collection: <b>${owned} / ${PACK_ITEMS.length}</b> pack rewards · <a href="#" id="pkOdds">odds</a></div>`;
  el.innerHTML = h;
  for (const b of el.querySelectorAll('[data-tier]')) b.onclick = () => packOpenStart(b.dataset.tier);
  $('pkOdds').onclick = e => { e.preventDefault(); alert(PACK_TIERS.map(t => tierName(t) + ': ' + RARITIES.map((r, i) => RARITY[r].name + ' ' + PACK_ODDS[t][i] + '%').join(', ')).join('\n') + '\n\nEvery pack has at least one Rare or better; a Champion pack at least one Epic. Items you already own are skipped while new ones are left; a duplicate gives XP.'); };
}

// ---- the opening screen ----
const PK = {tier:null, cards:null, stage:'', fx:null, raf:0, revealed:0};
function packOpenStart(tier) {
  if ((S.prof.packs[tier] | 0) <= 0) return;
  PK.tier = tier; PK.cards = null; PK.stage = 'idle'; PK.revealed = 0;
  const C = PACK_TIER_COL[tier], ov = $('packOpen');
  ov.style.setProperty('--p1', C[0]); ov.style.setProperty('--p2', C[1]); ov.style.setProperty('--p3', C[2]);
  $('pkStage').innerHTML = `<div class="pkRays"></div><div class="pkPack" id="pkPack"><div class="pkFoil"></div><div class="pkCrimp top"></div><div class="pkCrimp bot"></div>
    <div class="pkEmblem">${rankIcon(tier, 120)}</div><div class="pkLabel"><b>${tierName(tier).toUpperCase()}</b><span>RANKED PACK</span><small>${PACK_CARDS} REWARDS</small></div><div class="pkSheen"></div></div>
    <div class="pkHint" id="pkHint">Click the pack to open it</div>`;
  $('pkCards').innerHTML = ''; $('pkBtns').innerHTML = '';
  ov.className = 'overlay on packOpen idle';
  pkFxStart();
  $('pkPack').onclick = packCharge;
  try { sndPlay('ui_click'); } catch (e) {}
}
function packCharge() {
  if (PK.stage !== 'idle') return;
  PK.stage = 'charge'; $('packOpen').classList.replace('idle', 'charge'); $('pkHint').textContent = '';
  PK.cards = openPack(S.prof, PK.tier); save(); renderProfileCard();
  const best = PK.cards.reduce((b, c) => Math.max(b, RARITIES.indexOf(c.rarity)), 0);
  PK.bestCol = RARITY[RARITIES[best]].col;
  pkFx().charge(PK.bestCol);
  setTimeout(() => {   // burst
    PK.stage = 'burst'; $('packOpen').classList.replace('charge', 'burst');
    pkFx().burst(PK.bestCol, best);
    try { sndPlay(best >= 3 ? 'crowd_cheer' : 'point_win'); } catch (e) {}
    setTimeout(packDeal, 650);
  }, 1250);
}
function packDeal() {
  PK.stage = 'cards'; $('packOpen').classList.replace('burst', 'cards');
  const box = $('pkCards'); box.innerHTML = '';
  PK.cards.forEach((c, i) => {
    const R = RARITY[c.rarity], d = document.createElement('div');
    d.className = 'pkCard ' + c.rarity; d.style.setProperty('--rc', R.col); d.style.animationDelay = (i * 0.12) + 's';
    d.innerHTML = `<div class="pkIn"><div class="pkBack"><div class="pkBackMark">${rankIcon(PK.tier, 64)}</div><div class="pkBackGlow"></div></div>
      <div class="pkFront"><div class="pkRar">${R.name}</div><div class="pkArt"></div><div class="pkName">${esc0(c.name)}</div>
      <div class="pkTag">${c.dup ? 'Duplicate · +' + c.xp + ' XP' : 'NEW!'}</div></div></div>`;
    d.querySelector('.pkArt').appendChild(itemThumb(c.id, S, 92));
    d.onclick = () => packFlip(d, c);
    box.appendChild(d);
  });
  $('pkBtns').innerHTML = '<button class="btn primary" id="pkAll">Reveal all</button>';
  $('pkAll').onclick = () => [...box.children].forEach((d, i) => setTimeout(() => packFlip(d, PK.cards[i]), i * 260));
}
function packFlip(d, c) {
  if (d.classList.contains('flip')) return;
  d.classList.add('flip'); PK.revealed++;
  const r = d.getBoundingClientRect(), lvl = RARITIES.indexOf(c.rarity);
  pkFx().pop(r.left + r.width / 2, r.top + r.height / 2, RARITY[c.rarity].col, lvl);
  if (lvl >= 3) { $('packOpen').classList.add('shake'); setTimeout(() => $('packOpen').classList.remove('shake'), 500); }
  try { sndPlay('ui_click'); } catch (e) {}
  if (PK.revealed === PK.cards.length) packDone();
}
function packDone() {
  const more = (S.prof.packs[PK.tier] | 0) > 0, fresh = PK.cards.filter(c => !c.dup);
  let h = '';
  if (fresh.length) h += `<button class="btn" id="pkTry">See ${fresh.length > 1 ? 'them' : 'it'} in Customize</button>`;
  if (more) h += `<button class="btn primary" id="pkNext">Open another (${S.prof.packs[PK.tier]})</button>`;
  h += `<button class="btn ${more ? 'ghost' : 'primary'}" id="pkClose">Done</button>`;
  $('pkBtns').innerHTML = h;
  $('pkClose').onclick = packClose;
  if (more) $('pkNext').onclick = () => packOpenStart(PK.tier);
  if (fresh.length) $('pkTry').onclick = () => {
    const c = fresh[fresh.length - 1], [kind] = c.id.split(':');
    packClose(); UI.cat = {design:'Outfit', bdesign:'Outfit', shoes:'Shoes', finish:'Shoes', hair:'Hair', head:'Headwear', paddle:'Paddle', ball:'Ball', trail:'Effects', winfx:'Effects', walkfx:'Effects'}[kind] || 'Accessories'; UI.editP2 = false; showScreen('sCustom');
  };
}
function packClose() {
  $('packOpen').className = 'overlay packOpen'; pkFxStop();
  if (UI.screen === 'sRanked') renderRanked();
  renderProfileCard();
}

// ---- particles (one full-screen 2D canvas, additive) ----
function pkFx() { return PK.fx; }
function pkFxStart() {
  const cv = $('pkFx'), x = cv.getContext('2d'); const P = [];
  const F = PK.fx = {P, t:0, mode:'idle', col:'#fff', rings:[],
    charge(col) { F.mode = 'charge'; F.col = col; F.t0 = F.t; },
    burst(col, lvl) {
      F.mode = 'burst'; F.col = col; const cx = innerWidth / 2, cy = innerHeight * 0.45, n = 140 + lvl * 90;
      for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * (10 + lvl * 4); P.push({x:cx, y:cy, vx:Math.cos(a) * sp, vy:Math.sin(a) * sp - 2, life:1, dec:0.008 + Math.random() * 0.012, r:1 + Math.random() * 2.8, col:Math.random() < 0.65 ? col : '#ffffff', g:0.12, streak:true}); }
      F.rings.push({x:cx, y:cy, r:20, a:1, col}, {x:cx, y:cy, r:5, a:0.8, col:'#fff', sp:22});
    },
    pop(px, py, col, lvl) {
      const n = 30 + lvl * 45;
      for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * (5 + lvl * 3); P.push({x:px, y:py, vx:Math.cos(a) * sp, vy:Math.sin(a) * sp - 1.5, life:1, dec:0.012 + Math.random() * 0.016, r:1 + Math.random() * 2.2, col:Math.random() < 0.7 ? col : '#fff', g:0.1, streak:true}); }
      F.rings.push({x:px, y:py, r:10, a:0.9, col, sp:9 + lvl * 3});
    }};
  const frame = () => {
    PK.raf = requestAnimationFrame(frame);
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    F.t += 1 / 60; x.clearRect(0, 0, cv.width, cv.height); x.globalCompositeOperation = 'lighter';
    const cx = innerWidth / 2, cy = innerHeight * 0.45;
    // ambient motes drifting up; while charging they spiral into the pack
    if (F.mode !== 'burst' && Math.random() < (F.mode === 'charge' ? 0.9 : 0.25)) {
      const a = Math.random() * Math.PI * 2, R = F.mode === 'charge' ? 260 + Math.random() * 120 : 0;
      P.push(F.mode === 'charge' ? {x:cx + Math.cos(a) * R, y:cy + Math.sin(a) * R, tx:cx, ty:cy, spin:a, R, life:1, dec:0.016, r:1.5 + Math.random() * 2, col:Math.random() < 0.6 ? F.col : '#fff', inward:true}
        : {x:Math.random() * innerWidth, y:innerHeight + 10, vx:(Math.random() - 0.5) * 0.4, vy:-0.6 - Math.random() * 1.2, life:1, dec:0.004, r:1 + Math.random() * 1.8, col:getComputedStyle($('packOpen')).getPropertyValue('--p1') || '#fff', g:0});
    }
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      if (p.inward) { p.R *= 0.94; p.spin += 0.09; p.x = cx + Math.cos(p.spin) * p.R; p.y = cy + Math.sin(p.spin) * p.R; if (p.R < 8) p.life = 0; }
      else { p.vx *= 0.985; p.vy = p.vy * 0.985 + (p.g || 0); p.x += p.vx; p.y += p.vy; }
      p.life -= p.dec; if (p.life <= 0) { P.splice(i, 1); continue; }
      x.globalAlpha = Math.min(1, p.life * 1.4); x.fillStyle = p.col; x.strokeStyle = p.col;
      if (p.streak) { x.lineWidth = p.r; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); x.stroke(); }
      else { x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.fill(); }
    }
    for (let i = F.rings.length - 1; i >= 0; i--) {
      const r = F.rings[i]; r.r += r.sp || 14; r.a *= 0.93; if (r.a < 0.02) { F.rings.splice(i, 1); continue; }
      x.globalAlpha = r.a; x.strokeStyle = r.col; x.lineWidth = 6 * r.a + 1; x.beginPath(); x.arc(r.x, r.y, r.r, 0, 7); x.stroke();
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  };
  cancelAnimationFrame(PK.raf); frame();
}
function pkFxStop() { cancelAnimationFrame(PK.raf); PK.fx = null; const cv = $('pkFx'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }
addEventListener('keydown', e => { if (e.key === 'Escape' && $('packOpen') && $('packOpen').classList.contains('on') && PK.stage === 'cards' && PK.revealed === (PK.cards || []).length) packClose(); });
