// ======================= RANKED PACKS UI + COSMETIC UNLOCKS (v2.9) =======================
// The rules / odds live in src/core/packs.js. Here: what is free and what a pack unlocks, the little painted
// thumbnails used in Customize and on the pack cards, the Ranked "Packs" card and the pack-opening screen (a foil pack
// that charges up and bursts open, then three cards to flip, coloured by rarity).
const FREE_ITEMS = new Set(['design:', 'design:hoops', 'design:pinstripes', 'design:sash', 'design:split', 'design:sleeves',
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
  trail:[['', 'Standard'], ['ice', 'Ice'], ['fire', 'Fire'], ['gold', 'Gold'], ['rainbow', 'Rainbow'], ['electric', 'Electric']],
  winfx:[['', 'None'], ['confetti', 'Confetti'], ['sparks', 'Sparks'], ['stars', 'Star burst'], ['fireworks', 'Fireworks'], ['lightning', 'Lightning strike'], ['royal', 'Royal shower']],
  walkfx:[['', 'None'], ['smoke', 'Smoke'], ['sparkles', 'Sparkles'], ['flames', 'Flames'], ['aura', 'Aura'], ['storm', 'Storm']]
};
const COS_ICON = {'hair:afro':'🦁', 'hair:curls':'🌀', 'hair:mohawk':'🦔', 'hair:spiky':'⚡', 'head:partyhat':'🥳', 'head:headphones':'🎧', 'head:catears':'🐱', 'head:horns':'😈',
  'head:viking':'🪓', 'head:halo':'😇', 'glasses:off':'🚫', 'glasses:on':'🕶️', 'glasses:round':'👓', 'glasses:aviator':'🕶️', 'glasses:heart':'💖', 'glasses:star':'⭐', 'glasses:shield':'🥽',
  'neck:off':'🚫', 'neck:on':'🔗', 'neck:silver':'⛓️', 'neck:pearls':'📿', 'neck:cuban':'🔗', 'neck:medallion':'🏅', 'ears:':'🚫', 'ears:studs':'✨', 'ears:hoops':'⭕', 'ears:diamonds':'💎',
  'watch:':'🚫', 'watch:sport':'⌚', 'watch:smart':'📱', 'watch:gold':'⌚', 'trail:':'🎾', 'trail:ice':'❄️', 'trail:fire':'🔥', 'trail:gold':'✨', 'trail:rainbow':'🌈', 'trail:electric':'⚡',
  'winfx:':'🚫', 'winfx:confetti':'🎉', 'winfx:sparks':'🎇', 'winfx:stars':'🌟', 'winfx:fireworks':'🎆', 'winfx:lightning':'🌩️', 'winfx:royal':'👑',
  'walkfx:':'🚫', 'walkfx:smoke':'💨', 'walkfx:sparkles':'✨', 'walkfx:flames':'🔥', 'walkfx:aura':'🔮', 'walkfx:storm':'⛈️'};
function itemOwned(id) { return FREE_ITEMS.has(id) || !!(S.prof.items && S.prof.items[id]); }
function itemRarity(id) { const it = packItem(id); return it ? it[2] : null; }
const PACK_TIER_COL = {gold:['#ffe08a', '#d39b12', '#6b4300'], platinum:['#f1fbff', '#9fd2e6', '#2f5566'], diamond:['#d8f4ff', '#3fb3ff', '#0a3a74'],
  ruby:['#ffc2cf', '#e3194b', '#5a0018'], champion:['#f6dcff', '#9b4dff', '#2c0a5c']};
const tierName = t => (RANKS.find(r => r.id === t) || {name:t}).name;

// ---- thumbnails (2D canvas) ----
function paintDesignThumb(x, w, h, id, c1, c2) {
  x.save(); x.clearRect(0, 0, w, h);
  // a T-shirt silhouette
  const P = new Path2D(), s = w / 100;
  P.moveTo(30 * s, 12 * s); P.lineTo(40 * s, 8 * s); P.quadraticCurveTo(50 * s, 18 * s, 60 * s, 8 * s); P.lineTo(70 * s, 12 * s);
  P.lineTo(94 * s, 30 * s); P.lineTo(84 * s, 44 * s); P.lineTo(72 * s, 36 * s); P.lineTo(72 * s, 92 * s); P.lineTo(28 * s, 92 * s);
  P.lineTo(28 * s, 36 * s); P.lineTo(16 * s, 44 * s); P.lineTo(6 * s, 30 * s); P.closePath();
  x.clip(P); x.fillStyle = c1; x.fillRect(0, 0, w, h); x.fillStyle = c2; x.strokeStyle = c2;
  const rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(1234);
  const arm = xx => xx < 28 * s || xx > 72 * s;
  switch (id) {
    case 'hoops': for (let y = 6; y < 100; y += 12) x.fillRect(0, y * s, w, 6 * s); break;
    case 'pinstripes': for (let i = 30; i < 72; i += 5) x.fillRect(i * s, 0, 1.2 * s, h); break;
    case 'sash': x.beginPath(); x.moveTo(26 * s, 20 * s); x.lineTo(36 * s, 20 * s); x.lineTo(76 * s, 74 * s); x.lineTo(66 * s, 74 * s); x.fill(); break;
    case 'split': x.fillRect(50 * s, 0, w, h); break;
    case 'sleeves': x.fillRect(0, 0, 28 * s, h); x.fillRect(72 * s, 0, w, h); x.fillRect(0, 0, w, 15 * s); break;
    case 'panels': x.fillRect(28 * s, 30 * s, 8 * s, h); x.fillRect(64 * s, 30 * s, 8 * s, h); break;
    case 'chevron': for (let k = 0; k < 3; k++) { x.lineWidth = 4 * s; x.beginPath(); x.moveTo(30 * s, (26 + k * 11) * s); x.lineTo(50 * s, (38 + k * 11) * s); x.lineTo(70 * s, (26 + k * 11) * s); x.stroke(); } break;
    case 'gradient': { const g = x.createLinearGradient(0, h, 0, 0); g.addColorStop(0.3, c1); g.addColorStop(0.9, c2); x.fillStyle = g; x.fillRect(0, 0, w, h); } break;
    case 'dots': for (let yy = 4, r = 0; yy < 100; yy += 8, r++) for (let xx = r % 2 ? 4 : 8; xx < 100; xx += 8) { x.beginPath(); x.arc(xx * s, yy * s, 2.2 * s, 0, 7); x.fill(); } break;
    case 'argyle': for (let yy = 0; yy < 110; yy += 18) for (let xx = 0; xx < 110; xx += 14) { x.beginPath(); x.moveTo(xx * s, (yy - 9) * s); x.lineTo((xx + 7) * s, yy * s); x.lineTo(xx * s, (yy + 9) * s); x.lineTo((xx - 7) * s, yy * s); x.fill(); } break;
    case 'waves': x.lineWidth = 3.5 * s; for (let yy = 6; yy < 100; yy += 8) { x.beginPath(); for (let xx = 0; xx <= 100; xx += 2) x.lineTo(xx * s, (yy + 2.2 * Math.sin(xx * 0.35)) * s); x.stroke(); } break;
    case 'checker': for (let yy = 0; yy < 100; yy += 8) for (let xx = 0; xx < 100; xx += 8) if ((xx + yy) / 8 % 2 === 0) x.fillRect(xx * s, yy * s, 8 * s, 8 * s); break;
    case 'pixel': for (let yy = 0; yy < 100; yy += 5) for (let xx = 0; xx < 100; xx += 5) if (rnd() > 0.6) x.fillRect(xx * s, yy * s, 5 * s, 5 * s); break;
    case 'tiger': x.lineWidth = 3 * s; for (let k = 0; k < 14; k++) { const yy = 8 + k * 7, xx = rnd() * 60 + 20; x.beginPath(); x.moveTo((xx - 18) * s, yy * s); x.quadraticCurveTo(xx * s, (yy + 5) * s, (xx + 14) * s, (yy - 2) * s); x.stroke(); } break;
    case 'camo': for (let k = 0; k < 26; k++) { x.fillStyle = k % 3 ? c2 : shade(c1, 0.55); x.beginPath(); x.ellipse(rnd() * w, rnd() * h, (6 + rnd() * 10) * s, (4 + rnd() * 6) * s, rnd() * 3, 0, 7); x.fill(); } break;
    case 'tiedye': for (let r = 60; r > 0; r -= 5) { x.fillStyle = 'hsl(' + (r * 9 % 360) + ',80%,62%)'; x.beginPath(); x.arc(50 * s, 50 * s, r * s, 0, 7); x.fill(); } break;
    case 'flames': { const g = x.createLinearGradient(0, h, 0, h * 0.4); g.addColorStop(0, '#ffe680'); g.addColorStop(1, c2); x.fillStyle = g; x.beginPath(); x.moveTo(0, h);
      for (let xx = 0; xx <= 100; xx += 10) { x.lineTo((xx + 5) * s, (52 + rnd() * 18) * s); x.lineTo((xx + 10) * s, (78 + rnd() * 8) * s); } x.lineTo(w, h); x.fill(); } break;
    case 'lightning': x.shadowColor = c2; x.shadowBlur = 8 * s; x.beginPath(); x.moveTo(54 * s, 12 * s); x.lineTo(42 * s, 48 * s); x.lineTo(53 * s, 48 * s); x.lineTo(44 * s, 88 * s); x.lineTo(62 * s, 42 * s); x.lineTo(51 * s, 42 * s); x.lineTo(60 * s, 12 * s); x.fill(); break;
    case 'galaxy': { x.fillStyle = '#070a1c'; x.fillRect(0, 0, w, h); for (let k = 0; k < 6; k++) { const g = x.createRadialGradient(rnd() * w, rnd() * h, 0, rnd() * w, rnd() * h, 30 * s); g.addColorStop(0, k % 2 ? c2 : '#d84bb0'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
      x.fillStyle = '#fff'; for (let k = 0; k < 40; k++) x.fillRect(rnd() * w, rnd() * h, 1.2 * s, 1.2 * s); } break;
    case 'holo': { const g = x.createLinearGradient(0, 0, w, h); ['#ff9ad5', '#9ad5ff', '#b6ffb0', '#fff59a', '#ff9ad5'].forEach((c, i) => g.addColorStop(i / 4, c)); x.fillStyle = g; x.fillRect(0, 0, w, h); } break;
    case 'gold': { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#fff2b0'); g.addColorStop(0.5, '#e2a821'); g.addColorStop(1, '#fff2b0'); x.fillStyle = g;
      for (let i = 32; i < 72; i += 7) x.fillRect(i * s, 0, 1.6 * s, h); x.fillRect(0, 84 * s, w, 8 * s); x.fillRect(0, 0, w, 15 * s); } break;
  }
  x.restore(); x.lineWidth = 1.2 * s; x.strokeStyle = 'rgba(0,0,0,.35)'; x.stroke(P);
}
// v2.11 a pair of trousers (or, for the socks, a sock) with a bottom design. Every branch is braced: an unbraced loop
// ending in an `if` swallowed the next `else` (v2.11.0: six designs never drew).
function paintBottomThumb(x, W, id, c1, c2, sock) {
  const s = W / 100, P = new Path2D();
  if (sock) { P.moveTo(36 * s, 6 * s); P.lineTo(64 * s, 6 * s); P.lineTo(64 * s, 62 * s); P.quadraticCurveTo(66 * s, 70 * s, 76 * s, 72 * s); P.lineTo(84 * s, 74 * s);
    P.quadraticCurveTo(94 * s, 80 * s, 86 * s, 92 * s); P.lineTo(46 * s, 92 * s); P.quadraticCurveTo(34 * s, 90 * s, 36 * s, 76 * s); P.closePath(); }
  else { P.moveTo(26 * s, 8 * s); P.lineTo(74 * s, 8 * s); P.lineTo(80 * s, 94 * s); P.lineTo(56 * s, 94 * s); P.lineTo(50 * s, 36 * s); P.lineTo(44 * s, 94 * s); P.lineTo(20 * s, 94 * s); P.closePath(); }
  const sides = sock ? [36] : [20, 74], top = sock ? 6 : 8, bot = sock ? 92 : 94;   // (outer edges: where side stripes go)
  x.save(); x.clip(P); x.fillStyle = c1; x.fillRect(0, 0, W, W); x.fillStyle = c2;
  const rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(99);
  const gold = () => { const g = x.createLinearGradient(0, 0, W, W); g.addColorStop(0, '#fff2b0'); g.addColorStop(0.5, '#e2a821'); g.addColorStop(1, '#fff2b0'); return g; };
  if (id === 'stripe') { for (const e of sides) x.fillRect(e * s, 0, 6 * s, W); }
  else if (id === 'triple') { for (const e of sides) for (const o of [0, 4, 8]) x.fillRect((e + o) * s, 0, 2 * s, W); }
  else if (id === 'piping') { for (const e of sides) x.fillRect((e + 1) * s, 0, 2 * s, W); if (!sock) x.fillRect(48 * s, 36 * s, 4 * s, W); else x.fillRect(61 * s, 0, 2 * s, 64 * s); }
  else if (id === 'block') { x.fillRect(0, (sock ? 52 : 58) * s, W, W); }
  else if (id === 'twotone') { x.fillRect(50 * s, 0, W, W); }
  else if (id === 'cuffs') { x.fillRect(0, top * s, W, 9 * s); if (!sock) x.fillRect(0, (bot - 8) * s, W, 9 * s); else x.fillRect(78 * s, 60 * s, W, W); }
  else if (id === 'camo') { for (let k = 0; k < 22; k++) { x.fillStyle = k % 3 ? c2 : shade(c1, 0.55); x.beginPath(); x.ellipse(rnd() * W, rnd() * W, (6 + rnd() * 8) * s, (4 + rnd() * 5) * s, rnd() * 3, 0, 7); x.fill(); } }
  else if (id === 'checker') { for (let yy = 0; yy < 100; yy += 8) { for (let xx = 0; xx < 100; xx += 8) { if ((xx + yy) / 8 % 2 === 0) x.fillRect(xx * s, yy * s, 8 * s, 8 * s); } } }
  else if (id === 'splatter') { for (let k = 0; k < 34; k++) { x.fillStyle = ['#ff3d7f', '#22d3ee', c2][k % 3]; x.beginPath(); x.arc(rnd() * W, rnd() * W, (2 + rnd() * 6) * s, 0, 7); x.fill(); } }
  else if (id === 'tiger') { x.lineWidth = 3 * s; x.strokeStyle = c2; for (let k = 0; k < 12; k++) { const yy = 10 + k * 7; x.beginPath(); x.moveTo(15 * s, yy * s); x.quadraticCurveTo(30 * s, (yy + 5) * s, 46 * s, yy * s); x.moveTo(54 * s, (yy + 3) * s); x.quadraticCurveTo(70 * s, (yy - 2) * s, 88 * s, (yy + 4) * s); x.stroke(); } }
  else if (id === 'flames') { const g = x.createLinearGradient(0, W, 0, W * 0.4); g.addColorStop(0, '#ffe680'); g.addColorStop(1, c2); x.fillStyle = g; x.beginPath(); x.moveTo(0, W); for (let xx = 0; xx <= 100; xx += 8) { x.lineTo((xx + 4) * s, (55 + rnd() * 20) * s); x.lineTo((xx + 8) * s, (80 + rnd() * 8) * s); } x.lineTo(W, W); x.fill(); }
  else if (id === 'lightning') { x.shadowColor = c2; x.shadowBlur = 6 * s; x.lineWidth = 2.5 * s; x.strokeStyle = c2; for (const e of sides) { x.beginPath(); x.moveTo((e + 3) * s, 10 * s); for (let k = 1; k <= 8; k++) x.lineTo((e + 3 + (k % 2 ? 4 : -2)) * s, (10 + k * 10) * s); x.stroke(); } }
  else if (id === 'galaxy') { x.fillStyle = '#070a1c'; x.fillRect(0, 0, W, W); for (let k = 0; k < 5; k++) { const g = x.createRadialGradient(rnd() * W, rnd() * W, 0, rnd() * W, rnd() * W, 30 * s); g.addColorStop(0, k % 2 ? c2 : '#d84bb0'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W); } x.fillStyle = '#fff'; for (let k = 0; k < 30; k++) x.fillRect(rnd() * W, rnd() * W, 1.2 * s, 1.2 * s); }
  else if (id === 'goldpipe') { x.fillStyle = gold(); for (const e of sides) x.fillRect((e + 1) * s, 0, 3 * s, W); x.fillRect(0, top * s, W, 6 * s); x.fillRect(0, (bot - 6) * s, W, 6 * s); }
  x.restore(); x.lineWidth = 1.2 * s; x.strokeStyle = 'rgba(0,0,0,.35)'; x.stroke(P);
}
function shade(hex, k) { const c = new THREE.Color(hex).multiplyScalar(k); return '#' + c.getHexString(); }
// a side-view shoe: upper, accent, sole (enough to tell the models apart in a tile / pack card)
function paintShoeThumb(x, w, h, id, up, acc, sole) {
  x.clearRect(0, 0, w, h); const s = w / 100;
  const prof = {court:[34, 20], runner:[32, 22], hightop:[54, 18], skate:[33, 26], procourt:[35, 22], slipon:[29, 18], chunky:[36, 34]}[id] || [34, 20];
  const top = 70 - prof[0], soleH = prof[1] * 0.6;
  x.fillStyle = sole; x.beginPath(); x.roundRect(8 * s, (78 - soleH) * s, 86 * s, soleH * s, 5 * s); x.fill();
  x.fillStyle = up; x.beginPath(); x.moveTo(12 * s, (78 - soleH) * s); x.lineTo(12 * s, top * s); x.quadraticCurveTo(22 * s, (top - 4) * s, 34 * s, top * s);
  x.quadraticCurveTo(48 * s, (top + 14) * s, 66 * s, (60 - soleH * 0.2) * s); x.quadraticCurveTo(92 * s, (64 - soleH * 0.3) * s, 92 * s, (78 - soleH) * s); x.closePath(); x.fill();
  x.fillStyle = acc; x.globalAlpha = 0.95;
  if (id === 'hightop') x.fillRect(12 * s, top * s, 26 * s, 12 * s);
  else if (id === 'skate') { x.beginPath(); x.moveTo(24 * s, (top + 16) * s); x.bezierCurveTo(40 * s, (top + 8) * s, 50 * s, (top + 28) * s, 72 * s, (top + 22) * s); x.lineWidth = 4 * s; x.strokeStyle = acc; x.stroke(); x.fillRect(8 * s, (78 - soleH * 0.65) * s, 86 * s, 3 * s); }
  else if (id === 'chunky') { x.fillRect(8 * s, (78 - soleH * 0.55) * s, 86 * s, 5 * s); x.beginPath(); x.moveTo(30 * s, (78 - soleH) * s); x.lineTo(40 * s, (top + 14) * s); x.lineTo(50 * s, (78 - soleH - 6) * s); x.lineTo(60 * s, (top + 18) * s); x.lineTo(70 * s, (78 - soleH) * s); x.fill(); }
  else if (id === 'slipon') { x.beginPath(); x.ellipse(78 * s, (66 - soleH * 0.3) * s, 15 * s, 7 * s, 0.1, 0, 7); x.fill(); }
  else { x.beginPath(); x.moveTo(34 * s, (74 - soleH) * s); x.lineTo(58 * s, (top + 16) * s); x.lineTo(64 * s, (top + 18) * s); x.lineTo(44 * s, (76 - soleH) * s); x.fill(); x.fillRect(12 * s, (top + 4) * s, 7 * s, (70 - top - soleH) * s); }
  x.globalAlpha = 1; x.strokeStyle = 'rgba(0,0,0,.3)'; x.lineWidth = 1.2 * s; x.strokeRect(0, 0, 0, 0);
}
function finishThumbCss(id) {
  return id === 'metal' ? 'linear-gradient(135deg,#f5f7fa,#9aa6b2 45%,#e8edf2 55%,#6b7785)' : id === 'patent' ? 'radial-gradient(circle at 30% 25%,#fff 0 8%,#333 30%,#0b0b0b)'
    : id === 'glow' ? 'radial-gradient(circle,#c6ff5a 0 25%,#2fff9a 45%,#063 80%)' : 'linear-gradient(135deg,#e9e9e9,#cfcfcf)';
}
// a thumbnail element for an item id ('design:x', 'shoes:x', 'finish:x') in the given look's colours
function itemThumb(id, look, size, key) {
  const [kind, v] = id.split(':'); size = size || 64;
  if (COS_ICON[id]) { const d = document.createElement('div'); d.className = 'emoThumb'; d.style.cssText = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.58)}px`; d.textContent = COS_ICON[id]; return d; }
  if (kind === 'bdesign') {   // v2.11 a pair of trousers (or a sock, for the socks key) with the pattern
    const cv = document.createElement('canvas'); cv.width = cv.height = size * 2; cv.style.width = cv.style.height = size + 'px';
    const sock = key === 'sockDesign', base = sock ? '#f4f4f4' : look.shorts || '#264653', pick = sock ? look.sockDesign2 : look.bottomDesign2;
    paintBottomThumb(cv.getContext('2d'), size * 2, v, base, pick || (BOTTOM_DESIGNS[BOTTOM_DESIGN_IDX[v] | 0][2]) || '#' + trimColor(base).getHexString(), sock);
    return cv;
  }
  if (kind === 'paddle' || kind === 'ball') {
    const cv = document.createElement('canvas'); cv.width = cv.height = size * 2; cv.style.width = cv.style.height = size + 'px'; const x = cv.getContext('2d');
    if (kind === 'paddle') { x.save(); x.beginPath(); x.ellipse(size, size * 0.86, size * 0.55, size * 0.78, 0, 0, 7); x.clip(); x.scale(size * 2 / 256, size * 2 / 512); paintPaddlePattern(x, 256, 512, v, look.paddleColor || '#e63946', look.paddlePatColor || '#' + trimColor(look.paddleColor || '#e63946').getHexString()); x.restore(); x.fillStyle = '#222'; x.fillRect(size * 0.86, size * 1.62, size * 0.28, size * 0.38); }
    else { const c = S.ballColor || '#f4d35e', r = size * 0.8, g = x.createRadialGradient(size * 0.75, size * 0.7, r * 0.1, size, size, r);
      const cols = {'':[c, c], twotone:[c, '#ffffff'], stripe:[c, c], swirl:[c, '#ffffff'], rainbow:['#ff6b6b', '#4fc3ff'], glow:['#ffffff', c], galaxy:['#7b5cff', '#07051a']}[v] || [c, c];
      g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]); x.fillStyle = g; x.beginPath(); x.arc(size, size, r, 0, 7); x.fill();
      if (v === 'stripe') { x.fillStyle = '#fff'; x.fillRect(size - r, size - r * 0.18, 2 * r, r * 0.36); }
      if (v === 'twotone') { x.fillStyle = '#fff'; x.beginPath(); x.arc(size, size, r, Math.PI, 0); x.fill(); }
      if (v === 'galaxy') { x.fillStyle = '#fff'; for (let k = 0; k < 14; k++) x.fillRect(size + (Math.random() - 0.5) * r * 1.4, size + (Math.random() - 0.5) * r * 1.4, 2, 2); }
      if (v === 'glow') { x.shadowColor = c; x.shadowBlur = 20; x.strokeStyle = c; x.lineWidth = 4; x.stroke(); } }
    return cv;
  }
  if (kind === 'finish') { const d = document.createElement('div'); d.className = 'finThumb'; d.style.cssText = `width:${size}px;height:${size}px;background:${finishThumbCss(v)}`; return d; }
  const cv = document.createElement('canvas'); cv.width = cv.height = size * 2; cv.style.width = cv.style.height = size + 'px';
  const x = cv.getContext('2d');
  if (kind === 'design') paintDesignThumb(x, size * 2, size * 2, v, look.shirt, topDesignColor(Object.assign({}, look, {topDesign:v})));
  else paintShoeThumb(x, size * 2, size * 2, v, look.shoeColor || '#f2f2f2', look.shoeAccent || look.shirt, look.shoeSole || '#fafafa');
  return cv;
}
function itemName(id) {
  const [kind, v] = id.split(':'), it = packItem(id);
  if (it) return it[1];
  if (kind === 'design') return (TOP_DESIGNS.find(d => d[0] === v) || [0, v])[1];
  if (kind === 'bdesign') return (BOTTOM_DESIGNS.find(d => d[0] === v) || [0, v])[1];
  if (COS_LISTS[kind]) return (COS_LISTS[kind].find(d => d[0] === v) || [0, v])[1];
  if (kind === 'paddle') return (PADDLE_PATTERNS.find(d => d[0] === v) || [0, v])[1] + ' paddle';
  if (kind === 'ball') return (BALL_SKINS.find(d => d[0] === v) || [0, v])[1] + ' ball';
  if (kind === 'shoes') return (SHOE_MODELS.find(d => d[0] === v) || [0, v])[1] + ' shoes';
  return (SHOE_FINISHES.find(d => d[0] === v) || [0, v])[1];
}
// Customize: a row of item tiles (thumbnail + name; locked = rarity + "Ranked packs", click previews it)
function itemTiles(container, kind, opts, L, key) {
  const box = document.createElement('div'); box.className = 'tiles itemTiles';
  for (const [v, name] of opts) {
    const id = kind + ':' + v, open = itemOwned(id), r = itemRarity(id), t = document.createElement('div');
    t.className = 'tile itemTile' + ((L.look[key] || '') === v ? ' on' : '') + (open ? '' : ' locked') + (!open && isTrying(v, key) ? ' trying' : '');
    if (r) t.style.setProperty('--rar', RARITY[r].col);
    t.appendChild(itemThumb(id, L.look, 52, key));
    const nm = document.createElement('span'); nm.textContent = (open ? '' : '🔒 ') + name; t.appendChild(nm);
    if (r) { const sm = document.createElement('small'); sm.className = 'rar'; sm.textContent = RARITY[r].name + (open ? '' : ' · Ranked packs'); t.appendChild(sm); }
    t.onclick = () => {
      const show = {trail:1, winfx:1, walkfx:1}[kind] && typeof previewShow === 'function';   // (v2.11.2 the Effects showcase)
      if (!open) { L.try(key, v, RARITY[r].name + ' · from Ranked packs', name); if (show) previewShow(kind, v); return; }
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
