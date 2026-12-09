// ======================= ITEM SHOP (v2.25) =======================
// The Shop tab: today's 4 deals (25% off, new ones at local midnight), then every item for sale by category. Clicking an
// item puts it on your player in the preview (a try-on, like Customize's); the panel under the preview buys it (Buy ->
// Confirm within 3 s) or equips what you own. Rules / prices / deals: src/core/shop.js. Pictures: src/ui/itempics.js.
const SHOP_CATS = [['aura', 'Auras', ['aura']], ['shoes', 'Shoes', ['shoes', 'finish']], ['clothes', 'Clothes designs', ['design', 'bdesign']],
  ['hair', 'Hair & headwear', ['hair', 'head']], ['acc', 'Accessories', ['glasses', 'neck', 'ears', 'watch']], ['paddle', 'Paddle', ['paddle']],
  ['ball', 'Ball', ['ball']], ['trail', 'Trails', ['trail']], ['winfx', 'Point-win', ['winfx']], ['walkfx', 'Walkouts', ['walkfx']]];
const SHOP_KIND = {aura:'Aura', shoes:'Shoes', finish:'Shoe finish', design:'Top design', bdesign:'Bottom design', hair:'Hair', head:'Headwear',
  glasses:'Glasses', neck:'Necklace', ears:'Earrings', watch:'Watch', paddle:'Paddle pattern', ball:'Ball design', trail:'Ball trail',
  winfx:'Point-win effect', walkfx:'Walkout effect'};
const SHOP_FX = {trail:1, winfx:1, walkfx:1, aura:1};   // effects: selecting one plays it in the preview
const SHOP = {cat:'aura', sel:null, confirm:null, day:'', priceShown:null, lock:null, timer:0};
const shopItem = id => PACK_ITEMS.find(x => x[0] === id);
const shopCatOf = id => (SHOP_CATS.find(c => c[2].includes(id.split(':')[0])) || SHOP_CATS[0])[0];
const shopNum = n => Math.round(n).toLocaleString('en-US');
const shopCoin = '<i class="coinIco"></i>';
// the look field an item sets (ball designs live in S.ballSkin; a design you own also works on socks, but the Shop
// equips it on the bottoms)
function shopField(id) { return ITEM_KEY[id.split(':')[0]]; }
function shopEquipped(id) { const f = shopField(id), v = id.split(':')[1]; return (S[f] || '') === v; }

function renderShop() {
  if (!$('sShop')) return;
  const day = todayKey(), deals = shopDeals(S.prof, day);
  if (SHOP.day && SHOP.day !== day) save();   // (shopDeals stored the new day's deals)
  SHOP.day = day;
  // today's deals
  let h = `<div class="shopHead"><h2>Today's deals</h2><span class="shopTimer" id="shopTimer">New deals in ${untilMidnight()}</span></div><div class="shopDeals" id="shopDeals">`;
  for (const id of deals) {
    const it = shopItem(id); if (!it) continue;
    const R = RARITY[it[2]], pr = shopPrice(id, deals), own = itemOwned(id);
    h += `<button class="shopDeal${SHOP.sel === id ? ' sel' : ''}" data-id="${id}" style="--c:${R.col}"><span class="shopOff">-25%</span><span class="shopArt" data-pic="${id}"></span>
      <span class="shopRar">${R.name} · ${SHOP_KIND[id.split(':')[0]]}</span><b class="shopNm">${esc0(it[1])}</b>
      <span class="shopPrice">${own ? '<em class="shopOwn">Owned</em>' : shopCoin + shopNum(pr.price) + ' <s>' + shopNum(pr.base) + '</s>'}</span></button>`;
  }
  h += '</div>';
  // every item, by category
  h += '<div class="shopHead"><h2>All items</h2></div><div class="seg shopCats" id="shopCats">' +
    SHOP_CATS.map(([k, name]) => `<button class="${SHOP.cat === k ? 'on' : ''}" data-cat="${k}">${name}</button>`).join('') + '</div><div class="shopGrid" id="shopGrid">';
  const kinds = (SHOP_CATS.find(c => c[0] === SHOP.cat) || SHOP_CATS[0])[2];
  for (const it of PACK_ITEMS.filter(x => kinds.includes(x[0].split(':')[0])).sort((a, b) => RARITIES.indexOf(a[2]) - RARITIES.indexOf(b[2]))) {
    const id = it[0], R = RARITY[it[2]], pr = shopPrice(id, deals), own = itemOwned(id);
    h += `<button class="shopIt${SHOP.sel === id ? ' sel' : ''}" data-id="${id}" style="--c:${R.col}"><span class="shopArt" data-pic="${id}"></span><b class="shopNm">${esc0(it[1])}</b>
      <span class="shopPrice">${own ? '<em class="shopOwn">' + (shopEquipped(id) ? 'Equipped' : 'Owned') + '</em>' : shopCoin + shopNum(pr.price) + (pr.deal ? ' <s>' + shopNum(pr.base) + '</s>' : '')}</span></button>`;
  }
  h += '</div>';
  const keep = $('shopMain').scrollTop; $('shopMain').innerHTML = h; $('shopMain').scrollTop = keep;   // (a re-render keeps your place)
  for (const a of $('shopMain').querySelectorAll('[data-pic]')) {
    const id = a.dataset.pic, big = !!a.closest('.shopDeal');
    a.appendChild(itemPic(id, S, big ? 112 : 72, id.startsWith('bdesign:') ? 'bottomDesign' : undefined));
  }
  for (const b of $('shopMain').querySelectorAll('[data-id]')) b.onclick = () => shopSelect(SHOP.sel === b.dataset.id ? null : b.dataset.id);
  for (const b of $('shopCats').querySelectorAll('[data-cat]')) b.onclick = () => shopCatClick(b.dataset.cat);
  renderShopBuy();
}
function shopCatClick(cat) { SHOP.cat = cat; renderShop(); }

// pick an item: try it on (effects play on the preview court) and show its buy panel; null = back to your own look
function shopSelect(id) {
  if (id && !shopItem(id)) return;   // (only items for sale)
  SHOP.sel = id || null; SHOP.confirm = null;
  if (!id) { UI.tryOn = null; if (typeof previewShowStop === 'function') previewShowStop(); refreshPreview(); renderShop(); return; }
  const kind = id.split(':')[0], v = id.split(':')[1], it = shopItem(id), field = shopField(id);
  UI.tryOn = {k:field, v, need:'', label:it ? it[1] : id, extra:kind === 'paddle' ? {paddleFinish:''} : null};   // (a rank finish hides a pattern)
  refreshPreview();
  if (SHOP_FX[kind]) previewShow(kind, v);
  else if (typeof previewShowStop === 'function') previewShowStop();
  preview.view = {hair:'head', head:'head', glasses:'head', ears:'head', neck:'upper', watch:'upper', shoes:'feet', finish:'feet', paddle:'paddle'}[kind] || 'full';
  renderShop();
}

// the panel under the preview: name, rarity, price and the button (Buy -> Confirm, Need N more, Equip / Equipped)
function renderShopBuy() {
  const el = $('shopBuy'); if (!el) return;
  const id = SHOP.sel;
  if (!id) {
    el.innerHTML = `<div class="shopPick"><b>Pick an item</b><span>It goes on your player so you can see it before you buy.</span></div>`;
    return;
  }
  const it = shopItem(id), R = RARITY[it[2]], pr = shopPrice(id, shopDeals(S.prof, todayKey())), own = itemOwned(id), coins = +S.prof.coins || 0;
  SHOP.priceShown = pr.price;
  let btn, sub;
  if (own) { const on = shopEquipped(id); btn = `<button class="btn primary shopBtn" id="shopBuyBtn"${on ? ' disabled' : ''}>${on ? 'Equipped' : 'Equip'}</button>`; sub = 'You own this'; }
  else if (coins < pr.price) { btn = `<button class="btn shopBtn" id="shopBuyBtn" disabled>Need ${shopNum(pr.price - coins)} more coins</button>`; sub = 'Win matches and claim your daily coins'; }
  else if (SHOP.confirm && SHOP.confirm.id === id && performance.now() < SHOP.confirm.until) { btn = `<button class="btn primary shopBtn confirm" id="shopBuyBtn">${shopCoin}Confirm · ${shopNum(pr.price)}</button>`; sub = 'Click again to buy'; }
  else { btn = `<button class="btn primary shopBtn" id="shopBuyBtn">${shopCoin}Buy for ${shopNum(pr.price)}</button>`; sub = pr.deal ? '25% off today' : 'Also in ranked packs'; }
  el.innerHTML = `<div class="shopSel" style="--c:${R.col}"><span class="shopRar">${R.name} · ${SHOP_KIND[id.split(':')[0]]}</span><b>${esc0(it[1])}</b>
    ${own ? '' : `<span class="shopPrice">${shopCoin}${shopNum(pr.price)}${pr.deal ? ' <s>' + shopNum(pr.base) + '</s>' : ''}</span>`}</div>${btn}<div class="shopSub">${sub}</div>`;
  $('shopBuyBtn').onclick = shopBuyClick;
}
function shopBuyClick() {
  const id = SHOP.sel; if (!id || (SHOP.lock && SHOP.lock.id === id && performance.now() < SHOP.lock.until)) return;
  if (itemOwned(id)) return shopEquip(id);
  if (!(SHOP.confirm && SHOP.confirm.id === id && performance.now() < SHOP.confirm.until)) {   // first click: ask
    SHOP.confirm = {id, from:performance.now(), until:performance.now() + 3000}; renderShopBuy();
    clearTimeout(SHOP.timer); SHOP.timer = setTimeout(() => { if (SHOP.confirm && SHOP.confirm.id === id) { SHOP.confirm = null; renderShopBuy(); } }, 3050);
    return;
  }
  if (performance.now() - SHOP.confirm.from < 400) return;   // (the second click of a double-click on Buy: not a Confirm)
  SHOP.confirm = null; clearTimeout(SHOP.timer);
  // never charge a price the player didn't see (the deals roll over at midnight between Buy and Confirm)
  if (shopPrice(id, shopDeals(S.prof, todayKey())).price !== SHOP.priceShown) {
    renderShop(); if (typeof toast === 'function') toast('The price changed (new day, new deals). Check it and buy again.'); return; }
  const r = buyItem(S.prof, id, todayKey());
  if (!r.ok) { renderShop(); return; }
  SHOP.lock = {id, until:performance.now() + 600};   // (a double click on Confirm must not also equip it)
  save(); coinPillUpdate(); if (typeof renderProfileCard === 'function') renderProfileCard();
  try { sndPlay('point_win'); } catch (e) {}
  const it = shopItem(id); if (typeof toast === 'function') toast('Bought ' + (it ? it[1] : id) + ' · equip it from here or in Customize');
  renderShop();
}
function shopEquip(id) {
  const f = shopField(id), v = id.split(':')[1];
  if (!itemOwned(id) || !f) return;
  S[f] = v; if (id.startsWith('paddle:')) S.paddleFinish = '';   // (a rank finish would hide the pattern)
  UI.tryOn = null; save(); refreshPreview(); renderShop();
}
// the countdown, and new deals at midnight (while the Shop is open)
setInterval(() => {
  if (UI.screen !== 'sShop') return;
  if (todayKey() !== SHOP.day) { renderShop(); return; }
  const t = $('shopTimer'); if (t) t.textContent = 'New deals in ' + untilMidnight();
}, 30000);
