// ======================= MENUS: screens, play setup, customization, settings =======================
$('version').textContent = 'v' + GAME_VERSION + ' · ' + GAME_BUILD;

// ---------------- screen manager (fade/slide transitions in CSS) ----------------
const UI = {screen:null, prev:'sHome', editP2:false, cat:'Body', fromPause:false};
function showScreen(id) {
  if (UI.screen && UI.screen !== id) UI.prev = UI.screen;
  // (v2.8 a try-on only lasts while you're in Customize; v2.25 or the Shop: leaving either, or going from one to the other, ends it)
  if (!((id === 'sCustom' || id === 'sShop') && id === UI.screen)) { UI.tryOn = null; if (typeof previewShowStop === 'function') previewShowStop(); }
  if (id === 'sShop' && UI.screen !== 'sShop' && typeof SHOP !== 'undefined') { SHOP.sel = null; SHOP.confirm = null; }
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  UI.screen = id;
  if (id === 'sHome') { UI.editP2 = false; UI.fromPause = false; mountPreview('homeStage', 'full'); refreshPreview(); }
  if (id === 'sCustom') { mountPreview('customStage', CAT_VIEW[UI.cat] || 'full'); renderCustom(); refreshPreview(); }
  if (id === 'sShop' && typeof renderShop === 'function') { UI.editP2 = false; mountPreview('shopStage', 'full'); renderShop(); refreshPreview(); }   // v2.25
  if (typeof courtPreview === 'function') courtPreview(id === 'sCustom' && UI.cat === 'Court');
  if (id === 'sSettings') renderSettings();
  if (id === 'sAccount' && typeof renderAccount === 'function') renderAccount();
  if (id === 'sCareer' && typeof renderCareer === 'function') renderCareer();
  if (id === 'sRanked' && typeof renderRanked === 'function') { renderRanked(); refreshRankedBoard(); }
  if (id === 'sMulti') { $('friendRow').classList.add('hidden'); if (typeof renderMultiBoard === 'function') renderMultiBoard(); }
  if ((id === 'sMulti' || id === 'sPlay') && typeof netServerWake === 'function') netServerWake();   // v2.1: wake the match server early
  // v2.13: the top tab bar + the player card sit on every menu screen (not on Settings opened from the pause menu)
  navUpdate(id);
  if (id === 'sHome' && typeof renderHome === 'function') renderHome();
  if (id === 'sLobby' && typeof renderLobby === 'function') renderLobby();
  if (id === 'sFriends' && typeof renderFriends === 'function') { renderFriends(); friendsLoad(); }   // v2.8
  if (id !== 'sFriends' && typeof Friends !== 'undefined') Friends.msg = '';
  if (typeof renderProfileCard === 'function') renderProfileCard();
}
function hideScreens() { if (typeof previewShowStop === 'function') previewShowStop(); document.querySelectorAll('.screen').forEach(s => s.classList.remove('on')); UI.screen = null; navUpdate(null); }
// v2.13 top navigation: which tab each screen belongs to
const NAV_TAB = {sTour:'multi',   // (v2.23.3: no Play tab: the home screen's PLAY button opens sPlay)
  sHome:'home',   // (v2.23.5 Lobby tab, owner: a way back to the home lobby)
  sMulti:'multi', sLobby:'multi', sLocal:'multi', sPractice:'practice', sHow:'practice',
  sCustom:'custom', sShop:'shop', sAccount:'stats', sSettings:'set'};
function navUpdate(id) {
  const on = !!id && !UI.fromPause;
  $('topNav').classList.toggle('on', on); $('profCard').classList.toggle('on', on);
  for (const b of document.querySelectorAll('#topNav [data-tab]')) b.classList.toggle('on', on && NAV_TAB[id] === b.dataset.tab);
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => showScreen(b.dataset.go)));
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => {
  // (a Back lands on the previous screen; a second Back goes home instead of bouncing between Career stats and Settings)
  if (UI.fromPause) { UI.fromPause = false; hideScreens(); $('pause').classList.add('on'); } else { showScreen(UI.prev || 'sHome'); UI.prev = 'sHome'; }
}));

// ---------------- small builders ----------------
function chips(container, opts, get, set) {
  container.innerHTML = '';
  for (const [v, label] of opts) {
    const c = document.createElement('button'); c.className = 'chip' + (String(get()) === v ? ' on' : ''); c.textContent = label;
    c.onclick = () => { set(v); [...container.children].forEach(x => x.classList.remove('on')); c.classList.add('on'); };
    container.appendChild(c);
  }
}
function tiles(container, opts, get, set) {
  const box = document.createElement('div'); box.className = 'tiles';
  for (const [v, label] of opts) {
    const t = document.createElement('button'); t.className = 'tile' + (get() === v ? ' on' : ''); t.textContent = label;
    t.onclick = () => { set(v); [...box.children].forEach(x => x.classList.remove('on')); t.classList.add('on'); };
    box.appendChild(t);
  }
  container.appendChild(box);
}
function swatches(container, colors, get, set, locked, onTry) {   // v2.2 locked: [{c, need}] shown greyed with a lock (v2.8: click = preview)
  const box = document.createElement('div'); box.className = 'swatches';
  const mark = () => [...box.children].forEach(x => x.classList.toggle('on', x.dataset.c === String(get()).toLowerCase()));
  for (const c of colors) {
    const s = document.createElement('div'); s.className = 'sw'; s.style.background = c; s.dataset.c = c.toLowerCase();
    s.onclick = () => { set(c); mark(); }; box.appendChild(s);
  }
  for (const L of locked || []) {
    const s = document.createElement('div'); s.className = 'sw locked' + (isTrying(L.c) ? ' trying' : ''); s.style.background = L.c; s.title = 'Locked · ' + L.need + (onTry ? ' (click to preview)' : '');
    if (onTry) s.onclick = () => onTry(L);
    box.appendChild(s);
  }
  const cu = document.createElement('label'); cu.className = 'sw custom'; cu.title = 'Custom color';
  const inp = document.createElement('input'); inp.type = 'color'; inp.value = get();
  inp.oninput = () => { set(inp.value); mark(); }; cu.appendChild(inp); box.appendChild(cu);
  mark(); container.appendChild(box);
}
function slider(container, min, max, step, get, set, fmt) {
  const row = document.createElement('div'); row.className = 'slider';
  const inp = document.createElement('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = get();
  const out = document.createElement('span'); out.style.cssText = 'min-width:64px;text-align:right;font-weight:700;font-size:13px';
  const upd = () => { out.textContent = fmt ? fmt(+inp.value) : inp.value; };
  inp.oninput = () => { set(+inp.value); upd(); }; upd();
  row.appendChild(inp); row.appendChild(out); container.appendChild(row);
}
function heading(container, text) { const h = document.createElement('h3'); h.textContent = text; container.appendChild(h); }

// ---------------- Play screen ----------------
// v2.0 segmented pickers (quick match / local setup): data-seg = the setting, data-opts = its option list (default: same)
function seg(container, opts, get, set) {
  container.innerHTML = '';
  for (const [v, label] of opts) {
    const b = document.createElement('button'); b.className = String(get()) === v ? 'on' : ''; b.textContent = label;
    b.onclick = () => { set(v); [...container.children].forEach(x => x.classList.remove('on')); b.classList.add('on'); };
    container.appendChild(b);
  }
}
document.querySelectorAll('[data-seg]').forEach(el => seg(el, OPTS[el.dataset.opts || el.dataset.seg], () => S[el.dataset.seg], v => { S[el.dataset.seg] = v; save(); }));
$('mFriend').addEventListener('click', () => $('friendRow').classList.toggle('hidden'));

// ---------------- Customize screen ----------------
const CAT_VIEW = {Body:'full', Hair:'head', Outfit:'full', Shoes:'feet', Headwear:'head', Accessories:'upper', Effects:'full', Paddle:'paddle', Ball:'full', Court:'court', Signature:'full', Personality:'upper', Model:'full'};
const CATS = {
  Body:L => {
    heading(L.el, 'Body type'); tiles(L.el, OPTS.body, () => L.look.body, v => L.set('body', v));
    heading(L.el, 'Skin tone'); slider(L.el, 0, 1, 0.01, () => L.look.skinT ?? 0.5, v => { L.look.skinT = v; L.set('skin', skinFromT(v)); }, () => '');
    heading(L.el, 'Height'); slider(L.el, 0.94, 1.06, 0.005, () => L.look.height || 1, v => L.set('height', v), v => Math.round(178 * BODY_STYLES.realistic.rig * v) + ' cm');
  },
  Hair:L => {
    heading(L.el, 'Style'); tiles(L.el, OPTS.hair, () => L.look.hair, v => { L.set('hair', v); renderCustom(); });
    heading(L.el, 'More styles'); itemTiles(L.el, 'hair', COS_LISTS.hair, L, 'hair');   // v2.10 (cosmetics.js)
    heading(L.el, 'Color'); swatches(L.el, PALETTE.hair, () => L.look.hairColor, v => L.set('hairColor', v));
  },
  Outfit:L => {
    heading(L.el, 'Top'); tiles(L.el, OPTS.top, () => L.look.top, v => L.set('top', v));
    heading(L.el, 'Top color'); swatches(L.el, PALETTE.cloth.concat(careerColors('cloth'), packColors(true).map(x => x.c)), () => L.look.shirt, v => { L.set('shirt', v); renderCustom(); }, packColors(false), p => L.try('shirt', p.c, p.need, 'Top colour'));
    heading(L.el, 'Top design');   // v2.9 (packs.js: the fancier ones come from ranked packs)
    itemTiles(L.el, 'design', TOP_DESIGNS.map(d => [d[0], d[1]]), L, 'topDesign');
    if (L.look.topDesign && L.look.topDesign !== 'gold') { heading(L.el, 'Design color'); autoSwatches(L, 'topDesign2', () => topDesignColor(Object.assign({}, L.look, {topDesign2:''}))); }
    heading(L.el, 'Bottom'); tiles(L.el, OPTS.bottom, () => L.look.bottom, v => L.set('bottom', v));
    heading(L.el, 'Bottom color'); swatches(L.el, PALETTE.cloth.concat(packColors(true).map(x => x.c)), () => L.look.shorts, v => { L.set('shorts', v); renderCustom(); }, packColors(false), p => L.try('shorts', p.c, p.need, 'Bottom colour'));
    // v2.11 bottoms and socks have their own designs, laid out round the legs (BOTTOM_DESIGNS)
    const bAuto = (k, base) => () => BOTTOM_DESIGNS[BOTTOM_DESIGN_IDX[L.look[k]] | 0][2] || '#' + trimColor(base).getHexString();
    heading(L.el, 'Bottom design'); itemTiles(L.el, 'bdesign', BOTTOM_DESIGNS.map(d => [d[0], d[1]]), L, 'bottomDesign');
    if (BOTTOM_DESIGN_IDX[L.look.bottomDesign] && L.look.bottomDesign !== 'goldpipe') { heading(L.el, 'Bottom design color'); autoSwatches(L, 'bottomDesign2', bAuto('bottomDesign', L.look.shorts)); }
    heading(L.el, 'Socks design'); itemTiles(L.el, 'bdesign', BOTTOM_DESIGNS.map(d => [d[0], d[1]]), L, 'sockDesign');
    if (BOTTOM_DESIGN_IDX[L.look.sockDesign] && L.look.sockDesign !== 'goldpipe') { heading(L.el, 'Socks design color'); autoSwatches(L, 'sockDesign2', bAuto('sockDesign', '#f4f4f4')); }
  },
  Shoes:L => {   // v2.9 shoe models (blender/build_shoes.py), a colour per part, finishes from ranked packs
    heading(L.el, 'Shoes'); itemTiles(L.el, 'shoes', SHOE_MODELS, L, 'shoes');
    heading(L.el, 'Upper'); swatches(L.el, PALETTE.cloth, () => L.look.shoeColor, v => { L.set('shoeColor', v); renderCustom(); });
    heading(L.el, 'Accent'); autoSwatches(L, 'shoeAccent', () => L.look.shirt, 'Match top');
    heading(L.el, 'Sole'); autoSwatches(L, 'shoeSole', () => '#fafafa', 'White');
    heading(L.el, 'Laces'); autoSwatches(L, 'shoeLaces', () => '#f4f4f4', 'White');
    heading(L.el, 'Finish'); itemTiles(L.el, 'finish', SHOE_FINISHES, L, 'shoeFinish');
  },
  Headwear:L => {
    heading(L.el, 'Headwear'); tiles(L.el, OPTS.headwear.concat(S.prof.wasKing && !UI.editP2 ? [['crown', 'Pickle King crown']] : []), () => L.look.headwear, v => L.set('headwear', v));
    if (!S.prof.wasKing || UI.editP2) {   // v2.8: the locked crown can still be tried on in the preview
      const tb = document.createElement('div'); tb.className = 'tiles';
      const t = document.createElement('button'); t.className = 'tile itemTile locked' + (isTrying('crown', 'headwear') ? ' trying' : '');
      const need = UI.editP2 ? 'Player 1 only' : 'Become the Pickle King';
      t.appendChild(itemPic('head:crown', L.look, 52)); t.insertAdjacentHTML('beforeend', '<span>' + LOCK_SVG + 'Pickle King crown</span><small>' + need + ' · click to preview</small>'); t.onclick = () => L.try('headwear', 'crown', need, 'Pickle King crown');
      tb.appendChild(t); L.el.appendChild(tb);
      if (!S.prof.wasKing) { const n = document.createElement('p'); n.className = 'sub'; n.textContent = 'Pickle King crown: become the Pickle King in ranked (the single top player, Platinum or above) to unlock it for good.'; L.el.appendChild(n); }
    }
    heading(L.el, 'Fun headwear'); itemTiles(L.el, 'head', COS_LISTS.head, L, 'headwear');   // v2.10 (cosmetics.js)
    heading(L.el, 'Color (also wristbands and sleeves)'); swatches(L.el, PALETTE.cloth, () => L.look.headColor, v => { L.set('headColor', v); renderCustom(); });
  },
  Accessories:L => {   // v2.10 (was Extras): glasses, necklaces, earrings, watch are built and fitted in cosmetics.js
    heading(L.el, 'Glasses'); itemTiles(L.el, 'glasses', COS_LISTS.glasses, L, 'glasses');
    heading(L.el, 'Necklace'); itemTiles(L.el, 'neck', COS_LISTS.neck, L, 'chain');
    heading(L.el, 'Earrings'); itemTiles(L.el, 'ears', COS_LISTS.ears, L, 'ears');
    heading(L.el, 'Watch (left wrist)'); itemTiles(L.el, 'watch', COS_LISTS.watch, L, 'watch');
    heading(L.el, 'Wristbands'); tiles(L.el, OPTS.onoff, () => L.look.wristbands, v => L.set('wristbands', v));
    heading(L.el, 'Compression sleeve'); tiles(L.el, OPTS.onoff, () => L.look.sleeve || 'off', v => L.set('sleeve', v));
    heading(L.el, 'Knee sleeves'); tiles(L.el, OPTS.onoff, () => L.look.knees || 'off', v => L.set('knees', v));
  },
  Effects:L => {   // v2.10 (fx.js): they travel with your look, so everyone sees them
    const note = t => { const n = document.createElement('p'); n.className = 'sub'; n.textContent = t; L.el.appendChild(n); };
    heading(L.el, 'Ball trail'); note('Colours the ball\'s trail after your hits (Settings → Ball trail must be on).'); itemTiles(L.el, 'trail', COS_LISTS.trail, L, 'ballTrail');
    heading(L.el, 'Point-win effect'); note('Plays where you stand when your side wins a point.'); itemTiles(L.el, 'winfx', COS_LISTS.winfx, L, 'winFx');
    heading(L.el, 'Walkout effect'); note('Surrounds you in your walkout before every match.'); itemTiles(L.el, 'walkfx', COS_LISTS.walkfx, L, 'walkFx');
    heading(L.el, 'Aura'); note('Glows round your feet in rallies and rises round you between points.'); itemTiles(L.el, 'aura', COS_LISTS.aura, L, 'aura');
    note('Click an effect to see it in action on a court in the preview.');
    if (!preview.show) {   // (v2.11.2 a first showcase when you open the tab; v2.25 once the tiles' effect pictures are drawn: they borrow the same effect pools)
      const first = () => { if (UI.screen === 'sCustom' && UI.cat === 'Effects' && !preview.show) previewShow('trail', editLook().ballTrail || 'ice'); };
      if (itemPicsFxPending()) PICS.onFxIdle = first; else first();
    }
  },
  Paddle:L => {
    heading(L.el, 'Shape'); tiles(L.el, OPTS.paddleShape, () => L.look.paddleShape, v => L.set('paddleShape', v));
    heading(L.el, 'Face color'); swatches(L.el, PALETTE.paddle.concat(careerColors('paddle'), packColors(true).map(x => x.c)), () => L.look.paddleColor, v => L.set('paddleColor', v), packColors(false), p => L.try('paddleColor', p.c, p.need, 'Paddle colour'));
    heading(L.el, 'Rank finish');   // v2.6 rank rewards (Ranked): unlocked for good by reaching the rank in any season
    { const box = document.createElement('div'); box.className = 'tiles patTiles'; const peak = S.prof.peakRank | 0;
      for (const [id, name, need] of [['', 'None', 0]].concat(RANK_PADDLES)) {
        const open = !id || (rankPaddleOpen(id, peak) && !UI.editP2), b = document.createElement('div');
        b.className = 'tile' + ((L.look.paddleFinish || '') === id ? ' on' : '') + (open ? '' : ' locked') + (!open && isTrying(id, 'paddleFinish') ? ' trying' : '');
        const cv = document.createElement('canvas'); cv.width = 64; cv.height = 96; const x = cv.getContext('2d'); x.scale(0.25, 0.1875);
        if (id) paintPaddleFinish(x, 256, 512, id); else { x.fillStyle = L.look.paddleColor; x.fillRect(0, 0, 256, 512); }
        b.appendChild(cv); const t = document.createElement('span'); t.innerHTML = (open ? '' : LOCK_SVG) + esc0(name); b.appendChild(t);
        if (!open) { const s2 = document.createElement('small'); s2.textContent = UI.editP2 ? 'Player 1 only' : 'Reach ' + RANKS[need].name; b.appendChild(s2); }
        b.onclick = () => { if (!open) return L.try('paddleFinish', id, UI.editP2 ? 'Player 1 only' : 'Reach ' + RANKS[need].name, name + ' paddle'); L.set('paddleFinish', id); renderCustom(); };
        box.appendChild(b);
      }
      L.el.appendChild(box); }
    heading(L.el, (L.look.paddleFinish ? 'Pattern (hidden while a rank finish is on)' : 'Pattern'));   // v2.2.1: little painted previews; the fancier ones unlock by level
    const box = document.createElement('div'); box.className = 'tiles patTiles'; const lv = levelOf(S.prof.xp).level;
    const acc = L.look.paddlePatColor || '#' + trimColor(L.look.paddleColor).getHexString();
    for (const [id, name, need] of PADDLE_PATTERNS) {
      const pk = need === 'pack', b = document.createElement('div'), open = pk ? itemOwned('paddle:' + id) : lv >= need;   // (v2.10 'pack' = ranked packs)
      b.className = 'tile' + ((L.look.paddlePattern || 'carbon') === id ? ' on' : '') + (open ? '' : ' locked') + (!open && isTrying(id, 'paddlePattern') ? ' trying' : '');
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 96; const x = cv.getContext('2d'); x.scale(0.25, 0.1875);
      if (id === 'carbon') { x.fillStyle = L.look.paddleColor; x.fillRect(0, 0, 256, 512); x.globalAlpha = 0.18; x.fillStyle = '#000'; for (let i = 0; i < 512; i += 16) x.fillRect(0, i, 256, 8); x.globalAlpha = 1; }
      else paintPaddlePattern(x, 256, 512, id, L.look.paddleColor, acc);
      b.appendChild(cv); const t = document.createElement('span'); t.innerHTML = (open ? '' : LOCK_SVG) + esc0(name); b.appendChild(t);
      const needTxt = pk ? RARITY[itemRarity('paddle:' + id)].name + ' · Ranked packs' : 'Level ' + need;
      if (!open || pk) { const s = document.createElement('small'); s.textContent = open ? RARITY[itemRarity('paddle:' + id)].name : needTxt; if (pk) s.style.color = RARITY[itemRarity('paddle:' + id)].col; b.appendChild(s); }
      b.onclick = () => { if (!open) return L.try('paddlePattern', id, needTxt, name + ' pattern'); L.set('paddlePattern', id); renderCustom(); };
      box.appendChild(b);
    }
    L.el.appendChild(box);
    if ((L.look.paddlePattern || 'carbon') !== 'carbon') {
      heading(L.el, 'Pattern color'); swatches(L.el, ['#111111'].concat(PALETTE.paddle), () => L.look.paddlePatColor || acc, v => { L.set('paddlePatColor', v); renderCustom(); });
    }
    heading(L.el, 'Grip color'); swatches(L.el, PALETTE.cloth, () => L.look.gripColor, v => L.set('gripColor', v));
    if (!L.look.paddleFinish) { heading(L.el, 'Edge guard color'); autoSwatches(L, 'edgeColor', () => '#1b1b1b', 'Black'); }   // v2.10
  },
  Ball:L => {
    heading(L.el, 'Ball color (used in every match)'); swatches(L.el, PALETTE.ball, () => S.ballColor, v => { S.ballColor = v; save(); refreshPreview(); renderCustom(); });
    heading(L.el, 'Ball design (only you see it)'); itemTiles(L.el, 'ball', BALL_SKINS, {look:S, set:(k, v) => { UI.tryOn = null; S.ballSkin = v; save(); refreshPreview(); }, try:L.try}, 'ballSkin');   // v2.10
  },
  Signature:L => {   // v2.2 the signature move (meter fills from good hits and won points; F arms it)
    heading(L.el, 'Signature move');
    const box = document.createElement('div'); box.className = 'tiles sigTiles';
    for (const [id, sg] of Object.entries(SIGS)) {
      const t = document.createElement('button'); t.className = 'tile' + ((L.look.sig || 'super') === id ? ' on' : '');
      t.innerHTML = '<b>' + sg.name + '</b><small>' + sg.desc + '</small>';
      t.onclick = () => { L.set('sig', id); [...box.children].forEach(x => x.classList.remove('on')); t.classList.add('on'); };
      box.appendChild(t);
    }
    L.el.appendChild(box);
    const p = document.createElement('p'); p.className = 'sub'; p.style.marginTop = '12px';
    p.innerHTML = 'Your meter fills from good hits and points you win. When it\'s full, press <kbd>F</kbd> (P2: <kbd>\'</kbd>) to arm it: your next hit is the move.';
    L.el.appendChild(p);
  },
  Personality:L => {   // v2.2 nickname, title, catchphrase, celebration, emotes (all part of the look: online players see them)
    const text = (label, key, max, ph) => {
      heading(L.el, label);
      const i = document.createElement('input'); i.className = 'txtIn'; i.maxLength = max; i.placeholder = ph; i.value = L.look[key] || '';
      i.addEventListener('keydown', e => e.stopPropagation()); i.oninput = () => { L.look[key] = i.value.trim().slice(0, max); save(); };
      L.el.appendChild(i);
    };
    text('Nickname', 'nick', 16, 'Shown in your walkout intro');
    heading(L.el, 'Title');
    const tb = document.createElement('div'); tb.className = 'tiles';
    for (const [id, name, , need] of TITLES) {
      const open = titleOpen(id); if (id === 'dev' && !open) continue;   // (v2.13.1 only developers see the DEV title)
      const t = document.createElement('button');
      t.className = 'tile' + ((L.look.title || 'rookie') === id ? ' on' : '') + (open ? '' : ' locked'); t.innerHTML = (open ? '' : LOCK_SVG) + name + '<small>' + need + '</small>';
      t.onclick = () => { if (!open) return; L.set('title', id); [...tb.children].forEach(x => x.classList.remove('on')); t.classList.add('on'); };
      tb.appendChild(t);
    }
    L.el.appendChild(tb);
    text('Catchphrase', 'phrase', 40, 'Said in your walkout intro');
    heading(L.el, 'Point celebration'); tiles(L.el, CELEBS.map(c => [c[0], c[1]]), () => L.look.celeb || 'jump', v => L.set('celeb', v));
    heading(L.el, 'Emotes (keys 1 - 4 between points)');
    const em = Array.isArray(L.look.emotes) ? L.look.emotes.slice() : ['clap', 'fire', 'oops', 'gg'];
    for (let k = 0; k < 4; k++) {
      const row = document.createElement('div'); row.className = 'emoteRow'; row.innerHTML = '<kbd>' + (k + 1) + '</kbd>';
      for (const [id, txt] of Object.entries(EMOTES)) {
        const b = document.createElement('button'); b.className = 'emoteBtn' + (em[k] === id ? ' on' : ''); b.textContent = txt;
        b.onclick = () => { em[k] = id; L.set('emotes', em.slice()); renderCustom(); };
        row.appendChild(b);
      }
      L.el.appendChild(row);
    }
  },
  Model:L => {   // v2.2: import your own .glb (custom_model.js)
    const p = document.createElement('p'); p.className = 'sub';
    p.innerHTML = 'Load your own 3D character as a <b>.glb</b> file (glTF binary, e.g. exported from Blender, Mixamo or Ready Player Me). It is sized to your player and stood on the court; clips named <i>idle</i>, <i>walk</i> and <i>run</i> play as you move. It stays in this browser and only you see it: online opponents still see your normal athlete. Swings, reach and the paddle work exactly as before.';
    L.el.appendChild(p);
    heading(L.el, 'Model file');
    const row = document.createElement('div'); row.className = 'chips';
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.glb,model/gltf-binary'; inp.style.display = 'none';
    const pickB = document.createElement('button'); pickB.className = 'chip on'; pickB.textContent = CustomModel.gltf ? 'Replace model…' : 'Load a .glb…';
    pickB.onclick = () => inp.click();
    const st = document.createElement('div'); st.className = 'sub'; st.style.marginTop = '8px';
    const status = () => { st.innerHTML = CustomModel.err ? '<span style="color:#ff8a7a">' + esc0(CustomModel.err) + '</span>'
      : CustomModel.gltf ? 'Loaded: <b>' + esc0(CustomModel.name) + '</b> (' + (CustomModel.size / 1048576).toFixed(1) + ' MB, ' + (CustomModel.gltf.animations || []).length + ' clips)' : 'No model loaded: you play as the athlete you design here.'; };
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; st.textContent = 'Loading ' + f.name + '…'; await cmLoadFile(f); refreshPreview(); renderCustom(); };
    row.appendChild(pickB); row.appendChild(inp);
    if (CustomModel.gltf) { const rm = document.createElement('button'); rm.className = 'chip'; rm.textContent = 'Remove'; rm.onclick = async () => { await cmRemove(); refreshPreview(); renderCustom(); }; row.appendChild(rm); }
    L.el.appendChild(row); status(); L.el.appendChild(st);
    if (CustomModel.gltf) {
      heading(L.el, 'Use it'); tiles(L.el, [['on', 'My model'], ['off', 'The athlete']], () => S.customModel, v => { S.customModel = v; save(); refreshPreview(); });
      heading(L.el, 'Facing'); tiles(L.el, [['front', 'As exported'], ['back', 'Turned around']], () => S.customYaw, v => { S.customYaw = v; save(); refreshPreview(); });
      heading(L.el, 'Size'); slider(L.el, 0.5, 1.15, 0.01, () => S.customSize || 1, v => { S.customSize = v; save(); refreshPreview(); }, v => Math.round(v * 100) + '% of your height');
      const n = document.createElement('p'); n.className = 'sub'; n.textContent = 'Models are always fitted to a person-sized box, so nothing can cover the court. Only you see your model: other players see your normal athlete.'; L.el.appendChild(n);
    }
    if (UI.editP2) { const n = document.createElement('p'); n.className = 'sub'; n.textContent = 'The imported model is for Player 1 only.'; L.el.appendChild(n); }
  },
  Court:L => {   // v1.7.2: moved here from the Play screen, with a live preview of the court
    heading(L.el, 'Court surface (used in every match you host or play vs the AI)');
    tiles(L.el, OPTS.court, () => S.court, v => { S.court = v; save(); courtPreview(true); });
  }
};
// v2.9 swatches with an "auto" choice ('' = the automatic colour, shown by `auto()`)
function autoSwatches(L, key, auto, autoLabel) {
  const b = document.createElement('button'); b.className = 'chip autoChip' + (L.look[key] ? '' : ' on'); b.textContent = autoLabel || 'Auto';
  b.onclick = () => { L.set(key, ''); renderCustom(); }; L.el.appendChild(b);
  swatches(L.el, PALETTE.cloth, () => L.look[key] || auto(), v => { L.set(key, v); renderCustom(); });
}
function editLook() { return UI.editP2 ? S.p2 : S; }
function renderCustom() {
  chips($('playerTabs'), [['1', 'Player 1'], ['2', 'Player 2 (local)']], () => UI.editP2 ? '2' : '1', v => { UI.editP2 = v === '2'; UI.tryOn = null; refreshPreview(); renderCustom(); });
  const cl = $('catList'); cl.innerHTML = '';
  for (const c of Object.keys(CATS)) {
    const b = document.createElement('button'); b.className = 'chip' + (UI.cat === c ? ' on' : ''); b.textContent = c;
    b.onclick = () => { UI.cat = c; preview.view = CAT_VIEW[c]; if (UI.tryOn) { UI.tryOn = null; refreshPreview(); } renderCustom(); courtPreview(c === 'Court'); };
    cl.appendChild(b);
  }
  const panel = $('optPanel'), keepScroll = UI.lastCat === UI.cat ? panel.scrollTop : 0; UI.lastCat = UI.cat; panel.innerHTML = '';   // (v2.9 a re-render keeps your place)
  const h = document.createElement('h2'); h.textContent = UI.cat; panel.appendChild(h);
  CATS[UI.cat]({el:panel, look:editLook(), set:(k, v) => { UI.tryOn = null; editLook()[k] = v; save(); refreshPreview(); renderTryNote(); },
    try:(k, v, need, label) => tryOn(k, v, need, label)});
  panel.scrollTop = keepScroll;
  renderTryNote();
}
// v2.8 try-on: a locked item can be clicked to see it in the preview (nothing is saved or unlocked; picking anything
// you own, another category or leaving Customize ends it)
function isTrying(v, k) { return !!UI.tryOn && UI.tryOn.v === v && (!k || UI.tryOn.k === k); }
function tryOn(k, v, need, label) {
  UI.tryOn = isTrying(v, k) ? null : {k, v, need, label};   // (a second click on the same item puts yours back)
  refreshPreview(); renderCustom();
}
function renderTryNote() {
  let n = $('tryNote');
  if (!n) { n = document.createElement('div'); n.id = 'tryNote'; const st = $('customStage'); if (!st) return; st.appendChild(n); }
  const t = UI.tryOn;
  n.classList.toggle('on', !!t);
  if (!t) return;
  n.innerHTML = '<b>Preview</b> · ' + LOCK_SVG + esc0(t.label || 'Locked item') + '<small>' + esc0(t.need || 'Locked') + '</small><button class="btn small">Back to mine</button>';
  n.querySelector('button').onclick = () => { UI.tryOn = null; refreshPreview(); renderCustom(); };
}

// ---------------- Settings screen ----------------
function renderSettings() {
  const p = $('setPanel'); p.innerHTML = '';
  const row = (label, build, note) => {
    const r = document.createElement('div'); r.className = 'setRow';
    const l = document.createElement('label'); l.innerHTML = label + (note ? `<div class="sub" style="font-weight:500">${note}</div>` : '');
    const c = document.createElement('div'); c.style.cssText = 'flex:1;display:flex;justify-content:flex-end;min-width:220px';
    r.appendChild(l); r.appendChild(c); p.appendChild(r); build(c);
  };
  const setChips = (key, opts, after) => c => { const d = document.createElement('div'); d.className = 'chips'; c.appendChild(d); chips(d, opts, () => S[key], v => { S[key] = v; save(); after && after(v); }); };
  const vol = key => c => { const d = document.createElement('div'); d.style.width = '100%'; c.appendChild(d); slider(d, 0, 1, 0.01, () => S[key], v => { S[key] = v; save(); }, v => Math.round(v * 100) + '%'); };
  heading(p, 'Graphics');
  row('Quality', setChips('quality', OPTS.quality, () => applyGraphics()), 'Low: no shadows, 1x resolution · High: soft shadows, sharpest picture · the resolution drops a little when frames run late');
  row('Show FPS', setChips('showFps', OPTS.onoff), 'Frame rate, time per frame and how fast it could run on a faster screen');
  row('Rank effects', setChips('rankFx', OPTS.onoff), 'Smoke wisps and glints on rank reward paddles and the Pickle King crown (off on Low quality)');
  row('Ball trail', setChips('trail', OPTS.onoff));
  row('Camera shake', setChips('shake', OPTS.onoff));
  row('Cinematic camera', setChips('cine', OPTS.onoff), 'The match-winning replay');
  row('Rally camera', setChips('rallyCam', OPTS.onoff), 'In long rallies the camera slowly swings to a lower, livelier angle');
  heading(p, 'Gameplay');
  row('Auto-move to the ball', setChips('autoMove', OPTS.onoff), 'Get close to the ball and your player is pulled onto the right spot (forehand or backhand), so near misses still connect');
  row('Landing marker', setChips('landMark', OPTS.onoff), 'Shows where a ball in the air will bounce');
  row('Aim (vs AI / online)', setChips('aimMode', OPTS.aimMode), 'Keyboard: hold a direction while hitting (up = deep, down = short)');
  heading(p, 'Sound');
  row('Master volume', vol('volMaster'));
  row('Music', vol('volMusic'), 'Original soundtrack in the menus, quieter during play · 0% turns it off');
  row('Music track', setChips('musicTrack', OPTS.musicTrack), 'Auto: Sunny Serve in the menus, Rally Drive during matches');
  row('Effects', vol('volSfx'), 'Paddle hits, bounces, the net, footsteps and the crowd');
  row('Ambience', vol('volAmb'), 'Each map\'s background sound (birds, waves, city, crowd murmur)');
  heading(p, 'Controls');
  // v2.2 rebindable keys: click Change, then press the new key (Esc cancels)
  const keyName = c => !c ? '-' : ({Space:'Space', Enter:'Enter', ShiftLeft:'L-Shift', ShiftRight:'R-Shift', ControlLeft:'L-Ctrl', ControlRight:'R-Ctrl',
    AltLeft:'L-Alt', AltRight:'R-Alt', ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→', Comma:',', Period:'.', Quote:"'", Slash:'/', Semicolon:';',
    BracketLeft:'[', BracketRight:']', Backslash:'\\', Minus:'-', Equal:'=', Backquote:'`', Tab:'Tab'})[c] || c.replace(/^Key|^Digit|^Numpad/, (m) => m === 'Numpad' ? 'Num ' : '');
  for (const [who, label, k] of [['p1', 'Player 1 (and solo / online)', 0], ['p2', 'Player 2 (same keyboard)', 1]]) {
    const box = document.createElement('div'); box.className = 'bindBox';
    box.innerHTML = '<div class="bindHead"><b>' + label + '</b><button class="btn small ghost">Reset</button></div>';
    box.querySelector('button').onclick = () => { S.keybinds[who] = {}; save(); renderSettings(); };
    const b = binds(k);
    for (const [act, txt] of KEY_ACTIONS) {
      const r = document.createElement('div'); r.className = 'bindRow';
      r.innerHTML = '<span>' + txt + '</span><kbd>' + keyName(b[act]) + '</kbd>';
      const btn = document.createElement('button'); btn.className = 'btn small'; btn.textContent = 'Change';
      btn.onclick = () => { UI.rebind = {who, act}; btn.textContent = 'Press a key…'; btn.classList.add('primary'); };
      r.appendChild(btn); box.appendChild(r);
    }
    p.appendChild(box);
  }
  const g = document.createElement('p'); g.className = 'sub';
  g.innerHTML = '<b>Mouse:</b> aim with the pointer, hold the left button to charge a swing (right button = power drive). The arrow keys always move in solo / online play. ' +
    '<b>Gamepad:</b> left stick / d-pad move and aim, A = hold to charge, X or RT = power, LB / RB = curve, Y = signature move, Start = pause (pad 1 = Player 1, pad 2 = Player 2).';
  p.appendChild(g);
  row('Camera distance', c => { const d = document.createElement('div'); d.style.width = '100%'; c.appendChild(d); slider(d, 0.8, 1.4, 0.01, () => S.camDist || 1, v => { S.camDist = v; save(); }, v => Math.round(v * 100) + '%'); }, 'How far the match camera sits behind you');
  // v2.2.1 progress backup: a .json file with everything (level, rating, career, look, settings)
  heading(p, 'Progress');
  const L0 = levelOf(S.prof.xp);
  row('Backup', c => {
    const d = document.createElement('div'); d.className = 'chips'; c.appendChild(d);
    const dl = document.createElement('button'); dl.className = 'chip on'; dl.textContent = 'Download backup'; d.appendChild(dl);
    dl.onclick = () => {
      const blob = new Blob([JSON.stringify({game:'pickleball-3d', v:GAME_VERSION, saved:new Date().toISOString(), S}, null, 1)], {type:'application/json'});
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'dink-pickleball-progress-level' + levelOf(S.prof.xp).level + '.json';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    };
    const up = document.createElement('button'); up.className = 'chip'; up.textContent = 'Restore…'; d.appendChild(up);
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none'; d.appendChild(inp);
    up.onclick = () => inp.click();
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      let B; try { B = JSON.parse(await f.text()); } catch (e) { alert('That file is not a DINK! Pickleball backup.'); return; }
      if (!B || B.game !== 'pickleball-3d' || !B.S || !B.S.prof) { alert('That file is not a DINK! Pickleball backup.'); return; }
      const Lb = levelOf(B.S.prof.xp || 0), Lc = levelOf(S.prof.xp);
      if (!confirm('Restore this backup?\n\nBackup: level ' + Lb.level + ', ' + (B.S.prof.played || 0) + ' matches, ' + ((B.S.career || {}).trophies || []).length + ' trophies\nNow: level ' + Lc.level + ', ' + S.prof.played + ' matches, ' + S.career.trophies.length + ' trophies\n\nIt replaces your current progress, look and settings on this computer.')) return;
      const keepLocal = {quality:S.quality, showFps:S.showFps};
      for (const k of Object.keys(DEF)) if (k in B.S) S[k] = B.S[k];
      S.prof = Object.assign({}, DEF.prof, B.S.prof); S.career = Object.assign({}, DEF.career, B.S.career || {}); S.p2 = Object.assign({}, P2_DEF, B.S.p2 || {});
      Object.assign(S, keepLocal);
      try { localStorage.setItem(PROG_KEY, JSON.stringify({prof:S.prof, career:S.career})); } catch (e) {}   // the safety copy follows the restore
      save(); renderProfileCard(); renderSettings(); refreshPreview();
    };
  }, 'Level ' + L0.level + ' · ' + S.prof.played + ' matches · ' + S.career.trophies.length + ' trophies. Progress is saved on this computer automatically and carries over to every update. Signed in, it is also kept in your account, so it follows you to other computers and the website. A backup file is extra insurance (for example before clearing your browser data).');
}
// (captured before the game's own key handling while a binding is being changed)
addEventListener('keydown', e => {
  if (!UI.rebind) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const {who, act} = UI.rebind; UI.rebind = null;
  if (e.code !== 'Escape') { S.keybinds = S.keybinds || {p1:{}, p2:{}}; S.keybinds[who] = Object.assign({}, S.keybinds[who], {[act]:e.code}); save(); }
  renderSettings();
}, true);

// ---------------- graphics quality ----------------
function applyGraphics() {
  const q = S.quality, dpr = window.devicePixelRatio || 1;
  const cfg = {low:{pr:1, sh:0, env:0.35}, medium:{pr:1, sh:1024, env:0.45}, high:{pr:Math.min(dpr, 1.5), sh:2048, env:0.5}}[q] || {pr:1, sh:2048, env:0.5};
  Perf.basePr = cfg.pr; perfReset(); perfSetScale(1);   // (v2.20 perf.js: the automatic resolution scales this pixel ratio)
  const on = cfg.sh > 0;
  if (renderer.shadowMap.enabled !== on) { renderer.shadowMap.enabled = on; scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); }); }
  renderer.shadowMap.type = q === 'medium' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  if (on && sun.shadow.mapSize.x !== cfg.sh) { sun.shadow.mapSize.set(cfg.sh, cfg.sh); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  if (typeof Post !== 'undefined') Post.apply();
}

// ---------------- live 3D preview (one renderer, moved between Home and Customize) ----------------
const pr = new THREE.WebGLRenderer({canvas:$('preview'), antialias:true, alpha:true});
pr.localClippingEnabled = true;
pr.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
pr.toneMapping = THREE.ACESFilmicToneMapping;
pr.shadowMap.enabled = true;
const pScene = new THREE.Scene();
pScene.environment = new THREE.PMREMGenerator(pr).fromScene(new THREE.RoomEnvironment(), 0.04).texture;
pScene.environmentIntensity = 0.6;
const pHemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.55 * Math.PI); pScene.add(pHemi);
const pSun = new THREE.DirectionalLight(0xfff2e0, 1.0 * Math.PI); pSun.position.set(2.5, 5, 3.5); pSun.castShadow = true;
pSun.shadow.mapSize.set(1024, 1024); Object.assign(pSun.shadow.camera, {left:-1.5, right:1.5, top:2.5, bottom:-0.5}); pScene.add(pSun);
const pRim = new THREE.DirectionalLight(0x88bbff, 0.6 * Math.PI); pRim.position.set(-3, 3, -3); pScene.add(pRim);
const pFloor = new THREE.Mesh(new THREE.CircleGeometry(1.4, 48), new THREE.ShadowMaterial({opacity:0.35})); pFloor.rotation.x = -Math.PI / 2; pFloor.receiveShadow = true; pScene.add(pFloor);
const pCam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
const pTurn = new THREE.Group(); pScene.add(pTurn);
const preview = {rig:null, paddle:null, ball:null, ath:null, yaw:Math.PI + 0.45, dragging:false, auto:true, zoom:1, view:'full', cam:null};
const _pv = new THREE.Vector3();
const VIEWS = {full:{y:0.92, d:4.4}, upper:{y:1.25, d:2.4}, head:{y:1.62, d:1.25}, paddle:{y:1.0, d:1.3}, feet:{y:0.02, d:1.1, e:0.24}, court:{y:0.6, d:10, e:0.42, fixed:true}};
// Court preview: the real court model in the chosen colours, the player standing on the near baseline
async function courtPreview(on) {
  if (!on) { if (preview.court) preview.court.visible = false; pFloor.visible = true; pHemi.intensity = 0.55 * Math.PI; pSun.intensity = Math.PI; pScene.environmentIntensity = 0.6; return; }
  const want = S.court;
  try { await AssetLib.loadList(['models/court.glb'], () => {}); await loadCourtModel(); } catch (e) { console.warn('court preview', e); return; }
  if (UI.screen !== 'sCustom' || UI.cat !== 'Court' || S.court !== want) return;   // the user moved on meanwhile
  if (preview.court) pScene.remove(preview.court);
  const th = THEMES[S.court] || THEMES.bluegreen;
  preview.court = makeCourtModel(th[0], th[1]); preview.court.position.z = HL - 0.9; pScene.add(preview.court);
  // the preview's studio lighting is far brighter than a map's: tone the court down so its colours read like in a match
  preview.court.traverse(o => { if (o.isMesh) o.material.envMapIntensity = 0.5; });
  pFloor.visible = false;
  pHemi.intensity = 0.12 * Math.PI; pSun.intensity = 0.75 * Math.PI; pScene.environmentIntensity = 0.3;   // a horizontal court: much less flat sky light
}
function mountPreview(stageId, view) {
  const st = $(stageId); if (!st) return;
  st.appendChild($('preview')); preview.view = view || 'full';
  requestAnimationFrame(resizePreview); resizePreview();
}
function resizePreview() {
  const c = $('preview'), r = c.parentElement ? c.parentElement.getBoundingClientRect() : {width:400, height:500};
  const w = Math.max(200, r.width), h = Math.max(260, r.height);
  pr.setSize(w, h, false); c.style.width = w + 'px'; c.style.height = h + 'px';
  pCam.aspect = w / h; pCam.updateProjectionMatrix();
}
addEventListener('resize', resizePreview);
{ // drag to rotate, wheel to zoom
  const c = $('preview'); let lx = 0;
  c.addEventListener('pointerdown', e => { preview.dragging = true; preview.auto = false; lx = e.clientX; try { c.setPointerCapture(e.pointerId); } catch (err) {} c.style.cursor = 'grabbing'; });
  c.addEventListener('pointermove', e => { if (preview.dragging) { preview.yaw -= (e.clientX - lx) * 0.01; lx = e.clientX; } });
  c.addEventListener('pointerup', () => { preview.dragging = false; c.style.cursor = 'grab'; });
  c.addEventListener('wheel', e => { e.preventDefault(); preview.zoom = clamp(preview.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.45, 1.6); }, {passive:false});
}
function initPreview() { Cloth.enabled = false; refreshPreview(); }   // (v2.10 clothing physics removed: owner)
function refreshPreview() {
  if (!Models.core) return;
  const base = UI.screen === 'sCustom' && UI.editP2 ? S.p2 : S;
  const look = (UI.screen === 'sCustom' || UI.screen === 'sShop') && UI.tryOn ? Object.assign({}, base, {[UI.tryOn.k]:UI.tryOn.v}, UI.tryOn.extra || {}) : base;   // (v2.8 try-on; v2.25 the Shop too)
  if (preview.rig) pTurn.remove(preview.rig.root);
  if (preview.paddle) pTurn.remove(preview.paddle);
  if (preview.ball) pTurn.remove(preview.ball);
  if (preview.fx) preview.fx.dispose();
  preview.rig = new AthleteRig(look); pTurn.add(preview.rig.root);
  if (base === S && cmActive()) cmApply(preview.rig, true);
  preview.paddle = makePaddleModel(look); pTurn.add(preview.paddle);
  preview.ball = makeBallModel(S.ballColor, look.ballSkin !== undefined ? look.ballSkin : S.ballSkin); preview.ball.scale.setScalar(1.4); pTurn.add(preview.ball);
  preview.ath = makeAthlete(0, look);
  preview.fx = rankFxFor(look, pTurn);   // v2.7 rank paddle / crown effects in the preview too
}
function renderPreview(dt, now) {
  if (!UI.screen || !['sHome', 'sCustom', 'sShop'].includes(UI.screen)) return;
  if (preview.show && !(UI.screen === 'sCustom' && UI.cat === 'Effects') && !(UI.screen === 'sShop' && SHOP.sel && SHOP_FX[SHOP.sel.split(':')[0]])) previewShowStop();
  if (preview.show && preview.rig) { previewShowcase(dt); pr.render(pScene, pCam); return; }   // v2.12.1 the effect court
  if (preview.rig) {
    preview.swayT = (preview.swayT || 0) + dt;
    if (preview.auto) preview.yaw = Math.PI + 0.42 * Math.sin(preview.swayT * 0.35);   // gentle sway, never spins round
    const hgt = (preview.rig.look.height || 1) * BODY_S, v = VIEWS[preview.view] || VIEWS.full, d = v.d * preview.zoom;
    let tgt = new THREE.Vector3(0, v.y * hgt, 0);
    if (preview.view === 'paddle' && preview.paddle) {   // v2.2.1: the relaxed menu stance holds the paddle low at the side: look at it
      preview.paddle.getWorldPosition(_pv); _pv.y += 0.12; preview.tgt = preview.tgt || _pv.clone(); preview.tgt.lerp(_pv, Math.min(1, dt * 6)); tgt = preview.tgt.clone();
    } else preview.tgt = null;
    const yaw = v.fixed ? Math.PI + 0.35 * Math.sin(preview.swayT * 0.25) : preview.yaw;   // court view: a slow drift, ignores drag
    const want = new THREE.Vector3(Math.sin(yaw) * d, tgt.y + 0.12 + d * (v.e ?? 0.05), Math.cos(yaw) * d);
    preview.cam = preview.cam || want.clone(); preview.cam.lerp(want, Math.min(1, dt * 6));
    pCam.position.copy(preview.cam); pCam.lookAt(tgt);
    Clock.tickStart = 0; Clock.span = 0;
    const pose = readyPose(preview.ath, 0); pose.t = 0;
    const lookAt = new THREE.Vector3(0, 1.55, -4);   // the head looks straight ahead
    // v2.2.1: a relaxed stance (the idle clip, the paddle simply in the hand) instead of the match-ready crouch, whose
    // arm IK crossed both arms over the chest out here; the ball does little keep-ups on the paddle face
    let vis = preview.rig.update(preview.ath, pose, lookAt, dt, false, {state:'menu'});
    vis = menuFlatPaddle(preview.rig, preview.ath, vis);
    applyPose(preview.paddle, vis);
    if (preview.fx) preview.fx.update(dt, vis, preview.ath.dims, preview.rig);
    const n = new THREE.Vector3(vis.n.x, vis.n.y, vis.n.z); if (n.y < 0) n.negate();
    const u = (now / 620) % 1, h = 0.32 * 4 * u * (1 - u);   // a parabola: up, hang, back down onto the face
    preview.ball.position.set(vis.P.x, vis.P.y, vis.P.z).addScaledVector(n, BALL_R * 1.4 + 0.004);
    preview.ball.position.y += h;
  }
  pr.render(pScene, pCam);
}

// v2.12.1 (owner) the Effects tab turns the preview into a court and plays a scene for the effect you click: you serve
// the ball over the net with your trail, celebrate with your point-win effect, or walk out onto the court in your walkout
// effect. Every click starts a fresh scene on another court (nothing carries over from the last one: fxClearAll also
// drops the delayed parts of an effect, see fxLater). The effect pools (fx.js) move into the preview scene meanwhile
// (fxSetHost) and back when you leave.
const celebClip = look => (CELEBS.find(c => c[0] === look.celeb) || CELEBS[0])[2];
const SHOW_THEMES = Object.keys(THEMES);
const SHOWS = {   // at: where the player stands (court frame: net at z 0, the player's half z > 0); cyc: one loop (s)
  trail:{at:{x:0.9, z:HL + 0.3}, cyc:2.9},
  winfx:{at:{x:0.3, z:HL - 1.6}, cyc:3.6},
  walkfx:{at:{x:0.5, z:HL + 3.2}, cyc:5.6, to:HL - 0.6},
  aura:{at:{x:0.4, z:HL - 1.2}, cyc:5.2, low:2.5}   // v2.25 a rally (aura low: side steps + a swing), then standing still (it rises)
};
const SHOW_AIM = {x:-1.5, z:-(HL - 1.7)}, SHOW_T = 0.9;   // the serve's landing spot (diagonal service court) + flight time
// round the court: grass, a sky and a little haze, so it reads as a place rather than a floating slab
const SHOW_ENV = {ground:null, sky:null, fog:new THREE.Fog(0xcfe0ea, 22, 60)};
function showEnv(on) {
  if (!SHOW_ENV.ground) {
    SHOW_ENV.ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshStandardMaterial({color:0x4a6b45, roughness:1}));
    SHOW_ENV.ground.rotation.x = -Math.PI / 2; SHOW_ENV.ground.position.y = -0.01; SHOW_ENV.ground.receiveShadow = true;
    const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#3f7fc4'); g.addColorStop(0.55, '#8dbbe3'); g.addColorStop(1, '#d6e6ef'); x.fillStyle = g; x.fillRect(0, 0, 4, 256);
    SHOW_ENV.sky = new THREE.CanvasTexture(c); SHOW_ENV.sky.colorSpace = THREE.SRGBColorSpace;
  }
  if (on) { if (!SHOW_ENV.ground.parent) pScene.add(SHOW_ENV.ground); pScene.background = SHOW_ENV.sky; pScene.fog = SHOW_ENV.fog; }
  else { pScene.remove(SHOW_ENV.ground); pScene.background = null; pScene.fog = null; }
}
// v2.25 the showcase's aura ring lives in the preview scene: drop it with the scene
function showAuraDrop(P) { if (P && P.aura && P.aura.ring) { P.aura.ring.parent && P.aura.ring.parent.remove(P.aura.ring); P.aura.ring.material.dispose(); P.aura.ring.geometry.dispose(); P.aura.ring = null; } }
function previewShow(kind, style) {
  if (!preview.rig) return;
  showAuraDrop(preview.show);
  showEnv(true); $('preview').style.borderRadius = '14px';
  fxSetHost(pScene); fxClearAll(); FX.cam = pCam;
  preview.show = {kind, style, t:0, ct:0, ath:null};
  // a different court every time (starting from your own court colours)
  const i0 = SHOW_THEMES.indexOf(S.court);
  preview.showTheme = preview.showTheme == null ? Math.max(0, i0) : (preview.showTheme + 1) % SHOW_THEMES.length;
  showCourt(SHOW_THEMES[preview.showTheme]);
  pFloor.visible = false; if (preview.court) preview.court.visible = false;
  pHemi.intensity = 0.16 * Math.PI; pSun.intensity = 0.8 * Math.PI; pScene.environmentIntensity = 0.32;
  pScene.add(pSun.target); pCam.fov = 40; pCam.updateProjectionMatrix();
  Object.assign(pSun.shadow.camera, {left:-3, right:3, top:3, bottom:-3}); pSun.shadow.camera.updateProjectionMatrix();
  preview.cam = null; preview.camLook = null;
  if (preview.ball) preview.ball.visible = false;
  showCycle(preview.show);
}
async function showCourt(theme) {
  try { await AssetLib.loadList(['models/court.glb'], () => {}); await loadCourtModel(); } catch (e) { console.warn('effect court', e); return; }
  if (!preview.show || SHOW_THEMES[preview.showTheme] !== theme) return;   // (moved on meanwhile)
  if (preview.showCourt) pScene.remove(preview.showCourt);
  const th = THEMES[theme] || THEMES.bluegreen;
  preview.showCourt = makeCourtModel(th[0], th[1]);
  preview.showCourt.traverse(o => { if (o.isMesh) o.material.envMapIntensity = 0.5; });
  pScene.add(preview.showCourt);
}
function previewShowStop() {
  if (!preview.show) return;
  showAuraDrop(preview.show);
  preview.show = null; fxClearAll(); fxSetHost(scene); FX.cam = null;
  if (preview.sball) preview.sball.visible = false;
  if (preview.showCourt) { pScene.remove(preview.showCourt); preview.showCourt = null; }
  if (preview.ball) preview.ball.visible = true;
  if (preview.ath) { preview.ath.pos = {x:0, z:0}; preview.ath.prev = {x:0, z:0}; preview.ath.vel = {x:0, z:0}; preview.ath.swing = null; }
  if (preview.rig) preview.rig.state.react = null;
  pFloor.visible = true; pHemi.intensity = 0.55 * Math.PI; pSun.intensity = Math.PI; pScene.environmentIntensity = 0.6;
  pSun.position.set(2.5, 5, 3.5); pSun.target.position.set(0, 0, 0); pSun.target.updateMatrixWorld();
  Object.assign(pSun.shadow.camera, {left:-1.5, right:1.5, top:2.5, bottom:-0.5}); pSun.shadow.camera.updateProjectionMatrix();
  pCam.fov = 30; pCam.updateProjectionMatrix();
  $('preview').style.opacity = ''; $('preview').style.borderRadius = ''; showEnv(false);
  preview.zoom = 1; preview.cam = null;
}
// (re)start one loop of the scene
function showCycle(P) {
  const D = SHOWS[P.kind], a = preview.ath; P.ath = a; P.ct = 0; P.fired = false; P.bounced = false;
  a.pos = {x:D.at.x, z:D.at.z}; a.prev = {x:D.at.x, z:D.at.z}; a.vel = {x:0, z:0}; a.swing = null;
  const st = preview.rig.state; st.react = null; st.dv = null; P.camBall = null;
  if (P.kind !== 'winfx') preview.cam = null;   // (a cut back to the start of the loop, under the fade)
  fxClearAll();
  if (P.kind === 'trail') a.swing = planServe(a, 0.5, SHOW_AIM, NO_MODS);
}
const _shv = new THREE.Vector3(), _shp = new THREE.Vector3(), _shl = new THREE.Vector3();
function previewShowcase(dt) {
  const P = preview.show, D = SHOWS[P.kind], look = preview.rig.look;
  if (P.ath !== preview.ath) showCycle(P);   // (the look changed: a new rig / athlete)
  const a = preview.ath;
  P.t += dt; P.ct += dt;
  if (P.ct >= D.cyc) showCycle(P);
  const t = P.ct;
  Clock.tickStart = 0; Clock.span = 0;
  let state = 'menu', ballPos = null, head = _shl.set(a.pos.x, 1.55, a.pos.z - 4);
  if (!preview.sball) { preview.sball = makeBallModel(S.ballColor, S.ballSkin); preview.sball.scale.setScalar(1.3); pScene.add(preview.sball); }
  const ball = preview.sball;
  if (P.kind === 'trail') {
    // the serve: the ball sits in the free hand, drops, is struck, flies over the net into the diagonal service court,
    // bounces and runs on; the trail (and its particles) follows it from the strike
    const sw = a.swing; state = t < sw.tc + 0.05 ? 'serve' : 'rally';
    const C = sw.C, L = {x:SHOW_AIM.x, y:BALL_R, z:SHOW_AIM.z}, T = SHOW_T;
    const v = {x:(L.x - C.x) / T, z:(L.z - C.z) / T, y:(L.y - C.y + 0.5 * GRAV * T * T) / T};
    let speed = 0, vis = true;
    if (t < sw.tc) { const H = handHoldPos(a, bodyAt(a, t)), td = Math.max(0, t - sw.t0); _shv.set(H.x, H.y - 0.5 * GRAV * td * td, H.z); }
    else {
      const u = t - sw.tc;
      if (u < T) { _shv.set(C.x + v.x * u, C.y + v.y * u - 0.5 * GRAV * u * u, C.z + v.z * u); speed = Math.hypot(v.x, v.z, v.y - GRAV * u); }
      else {
        const u2 = u - T, vy = -(v.y - GRAV * T) * 0.6;
        if (!P.bounced) { P.bounced = true; fxBounce(L.x, L.z, 7); }
        _shv.set(L.x + v.x * 0.72 * u2, Math.max(BALL_R, L.y + vy * u2 - 0.5 * GRAV * u2 * u2), L.z + v.z * 0.72 * u2);
        speed = Math.hypot(v.x, v.z) * 0.72; vis = u2 < 0.75;
      }
    }
    if (t < 0.05) FX.trail.length = 0;
    ball.visible = vis; ball.position.copy(_shv); ball.rotation.x -= dt * (speed > 1 ? 20 : 0);
    ballPos = _shv;
    if (t >= sw.tc) fxTrailStep(dt, _shv, speed, P.style, true, true);
  } else {
    ball.visible = false;
    if (P.kind === 'winfx') {
      // the point is won: the effect goes off where you stand and you celebrate
      if (!P.fired && t > 0.35) { P.fired = true; if (P.style) cosWinFxAt(a.pos.x, a.pos.z, P.style, true); preview.rig.react(celebClip(look)); }
    } else if (P.kind === 'aura') {
      // a rally (the aura kept low): a couple of side steps there and back and a forehand; then standing still between
      // points, where it rises round the whole body
      const t0 = 0.25, t1 = 1.45, vx = t > t0 && t < t1 ? 2.2 * Math.sin(2 * Math.PI * (t - t0) / (t1 - t0)) : 0;
      a.vel = {x:vx, z:0}; a.pos.x += vx * dt; a.prev = {x:a.pos.x, z:a.pos.z};
      if (!P.fired && t > 1.5) {
        P.fired = true; const b = bodyAt(a, t), f = fwdOf(a), r = rightOf(a);
        a.swing = makeSwing(a, t, 'ground', 1, V3(b.x + f.x * 0.45 + r.x * 0.55, 0.8, b.z + f.z * 0.45 + r.z * 0.55), b, SHOW_AIM, false);
      }
      const A = P.aura || (P.aura = {acc:0, t:0, ring:null, style:'', H:AURA_LOW});
      if (P.ct < 0.05) A.H = AURA_LOW;
      const goal = t < D.low ? AURA_LOW : AURA_HIGH, k = (AURA_HIGH - AURA_LOW) / AURA_EASE * dt;
      A.H = A.H < goal ? Math.min(goal, A.H + k) : Math.max(goal, A.H - k);
      if (P.style) auraEmitAt(P.style, a.pos, A.H, dt, A, pScene, S.quality === 'low'); else if (A.ring) A.ring.visible = false;
      state = t < D.low ? 'rally' : 'menu';
    } else {
      // the walkout: from behind the baseline onto the court, then your celebration, the effect round you all along
      const W0 = 0.3, W1 = 3.1, ramp = 0.45, dist = D.at.z - D.to, vmax = dist / (W1 - W0 - ramp);
      const sp = t < W0 || t > W1 ? 0 : vmax * Math.min(1, (t - W0) / ramp, (W1 - t) / ramp);
      a.vel = {x:0, z:-sp}; a.pos.z = Math.max(D.to, a.pos.z - sp * dt); a.prev = {x:a.pos.x, z:a.pos.z};
      if (!P.fired && t > W1 + 0.15) { P.fired = true; preview.rig.react(celebClip(look)); }
      if (P.style) cosWalkEmit(dt, P.style, a.pos, look.shirt);
    }
  }
  // the player
  const pose = paddlePose(a, t); pose.t = t;
  const vis = preview.rig.update(a, pose, ballPos || head, dt, false, {state, server:0});
  applyPose(preview.paddle, vis);
  if (preview.fx) preview.fx.update(dt, vis, a.dims, preview.rig);
  // the sun's shadow box follows the player
  pSun.position.set(a.pos.x + 2.5, 5, a.pos.z + 3.5); pSun.target.position.set(a.pos.x, 0, a.pos.z); pSun.target.updateMatrixWorld();
  // the camera
  const drift = Math.sin(P.t * 0.3);
  let cam, tgt;
  if (P.kind === 'trail') {   // a chase camera: on the server, then along with the ball over the net
    // (it follows the ball until just after the bounce, then holds there while the ball runs off)
    if (!P.camBall || t <= a.swing.tc + SHOW_T + 0.3) P.camBall = ball.position.clone();
    const f = a.swing && t > a.swing.tc ? smooth01((t - a.swing.tc) / 0.35) : 0, B = P.camBall;
    tgt = _shv.set(lerp(a.pos.x - 0.3, B.x, f), lerp(1.0, Math.max(0.5, B.y * 0.8), f), lerp(a.pos.z - 1.0, B.z, f));
    cam = _shp.set(tgt.x + 3.4 + 0.3 * drift, 2.2, tgt.z + 3.6);
  }
  else if (P.kind === 'winfx') { cam = _shp.set(a.pos.x + 1.6 + 0.5 * drift, 1.9, a.pos.z - 5.8); tgt = _shv.set(a.pos.x, 1.25, a.pos.z); }
  else { cam = _shp.set(a.pos.x + 2.8 + 0.3 * drift, 1.8, a.pos.z - 4.6); tgt = _shv.set(a.pos.x, 1.05, a.pos.z); }
  if (!preview.cam) { preview.cam = cam.clone(); preview.camLook = tgt.clone(); }
  const ck = P.kind === 'trail' ? 7 : 5; preview.cam.lerp(cam, Math.min(1, dt * ck)); preview.camLook.lerp(tgt, Math.min(1, dt * ck));
  pCam.position.copy(preview.cam); pCam.lookAt(preview.camLook);
  // fade in each new scene (and each serve / walkout loop in and out)
  let op = Math.min(1, P.t / 0.35);
  if (P.kind !== 'winfx') op = Math.min(op, P.ct / 0.25, (D.cyc - P.ct) / 0.25);   // (each loop cuts back to the start)
  $('preview').style.opacity = String(clamp(op, 0, 1));
  fxPuffStep(dt); vfxUpdate(dt, ball.position);
}

// v2.5.1: in the menu the paddle is held FLAT (face up) for the keep-ups: the wrist turns the paddle, by the smallest
// rotation, so its face points straight up and the handle lies level; the hand stays on the grip.
const _mfQ = new THREE.Quaternion(), _mfQ2 = new THREE.Quaternion(), _mfM = new THREE.Matrix4(), _mfM2 = new THREE.Matrix4();
function menuFlatPaddle(rig, ath, vis) {
  const hand = rig.b && rig.b['hand.R']; if (!hand || !hand.parent) return vis;
  const tip = new THREE.Vector3(vis.tip.x, vis.tip.y, vis.tip.z), n = new THREE.Vector3(vis.n.x, vis.n.y, vis.n.z), xa = new THREE.Vector3(vis.xa.x, vis.xa.y, vis.xa.z);
  const up = new THREE.Vector3(0, n.y < 0 ? -1 : 1, 0);              // whichever face already looks up
  const tipH = new THREE.Vector3(tip.x, 0, tip.z); if (tipH.lengthSq() < 1e-6) return vis; tipH.normalize();
  tipH.add(new THREE.Vector3(0, 0, -0.9)).normalize();                // swing the head round to the front (the athlete faces -Z)
  _mfM.makeBasis(xa, tip, n); _mfM2.makeBasis(new THREE.Vector3().crossVectors(tipH, up), tipH, up);
  _mfQ.setFromRotationMatrix(_mfM2).multiply(_mfQ2.setFromRotationMatrix(_mfM).invert());   // world: current -> flat
  const wq = hand.getWorldQuaternion(new THREE.Quaternion()), pq = hand.parent.getWorldQuaternion(new THREE.Quaternion());
  hand.quaternion.copy(pq.invert().multiply(_mfQ.multiply(wq)));
  hand.updateMatrixWorld(true);
  return rig.handPaddlePose(ath.dims, 0);
}

// ---------------- loading screen ----------------
function showLoading(on, title) { $('loading').style.display = on ? 'flex' : 'none'; if (title) $('loadTitle').textContent = title; }
function setLoading(f, text) { $('loadBar').style.width = Math.round(f * 100) + '%'; $('loadText').textContent = text + ' · ' + Math.round(f * 100) + '%'; }
