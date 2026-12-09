// ======================= BLENDER MODELS + PROCEDURAL RIG POSING =======================
// Athletes are skinned meshes from assets/models/athlete.glb. Until the authored animation
// clips arrive (Part 3), they are posed procedurally every frame:
//  - right hand: the grip bone is solved onto the paddle handle (two-bone arm IK), so the
//    hand always holds the exact paddle that is used as the hitbox,
//  - torso twists/leans toward the paddle, head tracks the ball,
//  - legs: two-bone IK with a stepping gait driven by the athlete's real velocity,
//  - left arm: two-handed ready position, counter-balance during swings.
const Models = {core:null, court:null};
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _m1 = new THREE.Matrix4(), _bm = new THREE.Matrix4(), _bz = new THREE.Vector3();
// v1.5.5: a paddle pose turned half a turn about its handle (the other face forward; the paddle is symmetric)
function flipAboutTip(p) {
  const r = Object.assign({}, p); r.n = V3(-p.n.x, -p.n.y, -p.n.z); r.xa = V3(-p.xa.x, -p.xa.y, -p.xa.z); return r;
}
// rotation whose local X / Y axes map to the given orthonormal x / y
function basisQ(x, y) { return new THREE.Quaternion().setFromRotationMatrix(_bm.makeBasis(x, y, _bz.crossVectors(x, y))); }
const bn = n => THREE.PropertyBinding.sanitizeNodeName(n);

async function loadCoreModels() {
  const [ath, pad, ball] = await Promise.all(['models/athlete.glb', 'models/paddles.glb', 'models/ball.glb'].map(n => AssetLib.gltf(n)));
  let shoes = null; try { shoes = await AssetLib.gltf('models/shoes.glb'); } catch (e) { console.warn('shoes.glb', e); }   // v2.9 extra shoe models
  let bottoms = null; try { bottoms = await AssetLib.gltf('models/bottoms.glb'); } catch (e) { console.warn('bottoms.glb', e); }   // v2.11 extra bottoms
  let cosmetics = null; try { cosmetics = await AssetLib.gltf('models/cosmetics.glb'); } catch (e) { console.warn('cosmetics.glb', e); }   // v2.24 hair styles, headwear, crown, jewellery
  let machine = null; try { machine = await AssetLib.gltf('models/ballmachine.glb'); } catch (e) { console.warn('ballmachine.glb', e); }   // v2.24.2 tutorial ball machine
  Models.core = {athlete:ath, paddles:pad, ball:ball, shoes, bottoms, cosmetics, machine};
}
async function loadCourtModel() { if (!Models.court) Models.court = await AssetLib.gltf('models/court.glb'); }

function srgb(hex) { return new THREE.Color(hex); }

// ---------------------------------------------------------------- paddle
// v2.2.1 face patterns: [id, label, level needed (0 = free)]. Painted on a canvas in the face's UV space
// (u across the face, v along it; the painter's y = 0 is the throat end), then the original carbon-weave map is multiplied over it.
const PADDLE_PATTERNS = [['carbon', 'Carbon', 0], ['stripes', 'Stripes', 0], ['split', 'Two-tone', 0], ['dots', 'Polka dots', 0],
  ['checker', 'Checker', 0], ['chevron', 'Chevron', 0], ['waves', 'Waves', 0], ['gradient', 'Fade', 0], ['stars', 'Stars', 0],
  ['hex', 'Honeycomb', 0], ['flames', 'Flames', 4], ['lightning', 'Lightning', 5], ['camo', 'Camo', 7], ['galaxy', 'Galaxy', 9],
  // v2.10: 'pack' = a ranked pack reward (item 'paddle:<id>')
  ['marble', 'Marble', 0], ['pixelp', 'Pixel', 0], ['sunset', 'Sunset', 'pack'], ['neon', 'Neon Grid', 'pack'], ['tigerp', 'Tiger', 'pack'],
  ['graffiti', 'Graffiti', 'pack'], ['circuit', 'Circuit', 'pack'], ['holo', 'Hologram', 'pack'],
  // v2.25 shop items
  ['topo', 'Topo', 'pack'], ['aurora', 'Aurora', 'pack']];
const _patCache = new Map();
// v2.6 rank reward paddle finishes (unlocked by peak rank, src/core/ranking.js RANK_PADDLES). VFX (shine, smoke) later.
const PADDLE_FINISH = {
  gold:     {base:'#d9a930', hi:'#fff1a8', lo:'#8a6212', metal:0.95, rough:0.26, env:1.4, edge:'#7a5a10'},
  platinum: {base:'#dfe3e8', hi:'#ffffff', lo:'#8f98a4', metal:1.0,  rough:0.2,  env:1.5, edge:'#9aa3ad'},
  diamond:  {base:'#8fd6ff', hi:'#f2fbff', lo:'#3d8fd1', metal:0.35, rough:0.06, env:1.9, edge:'#cfe9ff', facets:true},
  ruby:     {base:'#c8103e', hi:'#ff7a96', lo:'#5c0018', metal:0.3,  rough:0.08, env:1.7, edge:'#f4c542', facets:true},
  champion: {base:'#4b1f8f', hi:'#c9a2ff', lo:'#1d0b3d', metal:0.55, rough:0.22, env:1.5, edge:'#f4c542', laurel:true}};
function paintPaddleFinish(x, W, H, id) {
  const F = PADDLE_FINISH[id]; if (!F) return;
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, F.hi); g.addColorStop(0.35, F.base); g.addColorStop(0.7, F.base); g.addColorStop(1, F.lo);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (F.facets) {   // gem facets: a fan of light / dark triangles from a few centres
    for (let i = 0; i < 70; i++) {
      const cx = rnd() * W, cy = rnd() * H, r = 30 + rnd() * 70, a = rnd() * 6.3;
      x.globalAlpha = 0.12 + rnd() * 0.22; x.fillStyle = rnd() < 0.5 ? F.hi : F.lo;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.lineTo(cx + Math.cos(a + 0.9) * r * 0.8, cy + Math.sin(a + 0.9) * r * 0.8); x.closePath(); x.fill();
    }
    x.globalAlpha = 0.5; x.strokeStyle = F.hi; x.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) { x.beginPath(); x.moveTo(rnd() * W, rnd() * H); x.lineTo(rnd() * W, rnd() * H); x.stroke(); }
  } else {   // brushed metal: fine lengthwise streaks
    for (let i = 0; i < 260; i++) { x.globalAlpha = 0.05 + rnd() * 0.08; x.fillStyle = rnd() < 0.5 ? F.hi : F.lo; x.fillRect(rnd() * W, 0, 1 + rnd() * 2, H); }
  }
  x.globalAlpha = 1;
  if (F.laurel) {   // champion: a gold laurel wreath around a star
    x.strokeStyle = '#f4c542'; x.fillStyle = '#f4c542'; x.lineWidth = 6;
    const cx = W / 2, cy = H * 0.52, R = W * 0.32;
    for (const sd of [-1, 1]) for (let k = 0; k < 7; k++) {
      const a = Math.PI / 2 + sd * (0.35 + k * 0.32), px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R * 1.3;
      x.beginPath(); x.ellipse(px, py, 7, 15, a + sd * 0.6, 0, 7); x.fill();
    }
    x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 16 : 40; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill();
  }
}
function paddleFinishTex(id, orig) {
  const key = 'fin:' + id + orig.uuid;
  if (_patCache.has(key)) return _patCache.get(key);
  const W = 256, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  paintPaddleFinish(cv.getContext('2d'), W, H, id);
  const t = new THREE.CanvasTexture(cv);
  for (const k of ['flipY', 'wrapS', 'wrapT', 'channel', 'anisotropy']) t[k] = orig[k];
  t.colorSpace = THREE.SRGBColorSpace; t.offset.copy(orig.offset); t.repeat.copy(orig.repeat); t.center.copy(orig.center); t.rotation = orig.rotation;
  t.needsUpdate = true; _patCache.set(key, t);
  return t;
}
function paintPaddlePattern(x, W, H, pat, base, acc) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.save(); x.translate(0, H); x.scale(1, -1);   // painter y = 0 is the throat end (the face UV's v runs head -> throat)
  x.fillStyle = base; x.fillRect(0, 0, W, H); x.fillStyle = acc; x.strokeStyle = acc;
  const star = (cx, cy, r) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); };
  if (pat === 'stripes') { x.lineWidth = 26; for (let i = -H; i < W + H; i += 70) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + H * 0.6, H); x.stroke(); } }
  else if (pat === 'split') { x.beginPath(); x.moveTo(0, H * 0.35); x.lineTo(W, H * 0.65); x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fill(); }
  else if (pat === 'dots') { for (let r = 0, y = 20; y < H + 30; y += 46, r++) for (let xx = r % 2 ? 23 : 0; xx < W + 30; xx += 46) { x.beginPath(); x.arc(xx, y, 12, 0, 7); x.fill(); } }
  else if (pat === 'checker') { const s = 40; for (let y = 0; y < H; y += s) for (let xx = 0; xx < W; xx += s) if (((xx + y) / s) % 2 === 0) x.fillRect(xx, y, s, s); }
  else if (pat === 'chevron') { x.lineWidth = 18; x.lineJoin = 'miter'; for (let y = -40; y < H + 60; y += 60) { x.beginPath(); for (let xx = 0, k = 0; xx <= W + 64; xx += 32, k++) x.lineTo(xx, y + (k % 2 ? 26 : 0)); x.stroke(); } }
  else if (pat === 'waves') { x.lineWidth = 16; for (let y = -20; y < H + 40; y += 48) { x.beginPath(); for (let xx = 0; xx <= W; xx += 4) x.lineTo(xx, y + 12 * Math.sin(xx / W * Math.PI * 4)); x.stroke(); } }
  else if (pat === 'gradient') { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, acc); g.addColorStop(0.75, base); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  else if (pat === 'stars') { for (let i = 0; i < 26; i++) star(rnd() * W, rnd() * H, 8 + rnd() * 14); }
  else if (pat === 'hex') { x.lineWidth = 5; const r = 22, dx = r * Math.sqrt(3); for (let row = 0, y = 0; y < H + r * 2; y += r * 1.5, row++) for (let xx = row % 2 ? dx / 2 : 0; xx < W + dx; xx += dx) { x.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; x.lineTo(xx + Math.cos(a) * r, y + Math.sin(a) * r); } x.closePath(); x.stroke(); } }
  else if (pat === 'flames') {   // tongues of flame rising from the throat
    for (let i = 0; i < 9; i++) {
      const cx = (i + 0.5) / 9 * W + (rnd() - 0.5) * 16, top = H * (0.35 + rnd() * 0.3), w = W / 9 * 1.5;
      x.beginPath(); x.moveTo(cx - w, 0); x.quadraticCurveTo(cx - w * 0.6, top * 0.6, cx + (rnd() - 0.5) * w, top); x.quadraticCurveTo(cx + w * 0.7, top * 0.55, cx + w, 0); x.closePath(); x.fill();
    }
    x.globalAlpha = 0.55; x.fillStyle = '#fff3b0'; for (let i = 0; i < 7; i++) { const cx = (i + 0.5) / 7 * W, top = H * (0.12 + rnd() * 0.12), w = W / 14; x.beginPath(); x.moveTo(cx - w, 0); x.quadraticCurveTo(cx, top * 1.2, cx + w, 0); x.fill(); } x.globalAlpha = 1;
  }
  else if (pat === 'lightning') { x.lineWidth = 6; x.beginPath(); const pts = [[0.62, 0], [0.38, 0.38], [0.58, 0.42], [0.3, 1]]; x.moveTo(pts[0][0] * W - 40, 0);
    x.lineTo(pts[0][0] * W + 30, 0); x.lineTo(0.5 * W, 0.36 * H); x.lineTo(0.68 * W, 0.4 * H); x.lineTo(0.3 * W, H); x.lineTo(0.42 * W, 0.47 * H); x.lineTo(0.24 * W, 0.43 * H); x.closePath(); x.fill(); }
  else if (pat === 'camo') {
    const c2 = new THREE.Color(base).lerp(new THREE.Color(acc), 0.5).multiplyScalar(0.7), cols = [acc, '#' + c2.getHexString(), '#1c1f17'];
    for (let i = 0; i < 60; i++) { x.fillStyle = cols[i % 3]; x.beginPath(); const cx = rnd() * W, cy = rnd() * H, r = 18 + rnd() * 30; for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = r * (0.6 + rnd() * 0.6); x.lineTo(cx + Math.cos(a) * rr * 1.3, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); }
  }
  else if (pat === 'galaxy') {
    x.fillStyle = '#0b0820'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) { const cx = rnd() * W, cy = rnd() * H, r = 60 + rnd() * 90, g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, i % 2 ? acc : base); g.addColorStop(1, 'rgba(0,0,0,0)'); x.globalAlpha = 0.55; x.fillStyle = g; x.fillRect(0, 0, W, H); }
    x.globalAlpha = 1; x.fillStyle = '#ffffff'; for (let i = 0; i < 140; i++) { x.globalAlpha = 0.4 + rnd() * 0.6; x.fillRect(rnd() * W, rnd() * H, rnd() < 0.1 ? 3 : 1.6, rnd() < 0.1 ? 3 : 1.6); } x.globalAlpha = 1;
  }
  else if (pat === 'marble') { for (let i = 0; i < 26; i++) { x.globalAlpha = 0.35 + rnd() * 0.4; x.lineWidth = 1 + rnd() * 4; x.beginPath(); let px = rnd() * W, py = 0; x.moveTo(px, py);
      while (py < H) { px += (rnd() - 0.5) * 40; py += 18 + rnd() * 20; x.lineTo(px, py); } x.stroke(); } x.globalAlpha = 1; }
  else if (pat === 'pixelp') { const s = 32; for (let y = 0; y < H; y += s) for (let xx = 0; xx < W; xx += s) if (rnd() < 0.42) { x.globalAlpha = 0.5 + rnd() * 0.5; x.fillRect(xx, y, s, s); } x.globalAlpha = 1; }
  else if (pat === 'sunset') { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b1055'); g.addColorStop(0.45, '#d53a9d'); g.addColorStop(0.75, '#ff9a3c'); g.addColorStop(1, '#ffe08a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#ffe9a8'; x.beginPath(); x.arc(W / 2, H * 0.62, W * 0.3, 0, 7); x.fill(); x.fillStyle = '#2b1055'; for (let k = 0; k < 6; k++) x.fillRect(0, H * 0.62 - W * 0.3 + k * 22 + 40, W, 4 + k * 2); }
  else if (pat === 'neon') { x.fillStyle = '#07051a'; x.fillRect(0, 0, W, H); x.strokeStyle = acc; x.shadowColor = acc; x.shadowBlur = 12; x.lineWidth = 3;
    for (let k = 0; k < 12; k++) { const y = H * (k / 12) ** 1.6; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); } for (let k = -6; k <= 6; k++) { x.beginPath(); x.moveTo(W / 2 + k * 10, 0); x.lineTo(W / 2 + k * 60, H); x.stroke(); } x.shadowBlur = 0; }
  else if (pat === 'tigerp') { x.fillStyle = '#111'; for (let k = 0; k < 18; k++) { const y = k / 18 * H + rnd() * 10, side = k % 2; x.beginPath(); x.moveTo(side ? W : 0, y); x.quadraticCurveTo(W / 2, y + 10 + rnd() * 20, side ? W * (0.2 + rnd() * 0.3) : W * (0.5 + rnd() * 0.3), y + 24); x.quadraticCurveTo(W / 2, y + 16, side ? W : 0, y + 14); x.fill(); } }
  else if (pat === 'graffiti') { const cols = [acc, '#ff3d7f', '#22d3ee', '#a3e635', '#facc15']; for (let k = 0; k < 40; k++) { x.fillStyle = cols[k % cols.length]; x.globalAlpha = 0.85; const cx = rnd() * W, cy = rnd() * H, r = 6 + rnd() * 26; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
      for (let d = 0; d < 6; d++) { x.beginPath(); x.arc(cx + (rnd() - 0.5) * r * 3, cy + (rnd() - 0.5) * r * 3, 1 + rnd() * 4, 0, 7); x.fill(); } } x.globalAlpha = 1; }
  else if (pat === 'circuit') { x.fillStyle = '#062016'; x.fillRect(0, 0, W, H); x.strokeStyle = acc === base ? '#3dffa8' : acc; x.fillStyle = x.strokeStyle; x.lineWidth = 3;
    for (let k = 0; k < 34; k++) { let px = Math.round(rnd() * 8) * 32, py = Math.round(rnd() * 16) * 32; x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 4; j++) { if (rnd() < 0.5) px += (rnd() < 0.5 ? -1 : 1) * 32; else py += (rnd() < 0.5 ? -1 : 1) * 32; x.lineTo(px, py); } x.stroke(); x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); } }
  else if (pat === 'holo') { const g = x.createLinearGradient(0, 0, W, H); ['#ff9ad5', '#9ad5ff', '#b6ffb0', '#fff59a', '#c7a6ff', '#ff9ad5'].forEach((c, i) => g.addColorStop(i / 5, c)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.globalAlpha = 0.25; x.fillStyle = '#fff'; for (let k = 0; k < 20; k++) x.fillRect(0, k * 26, W, 6); x.globalAlpha = 1; }
  else if (pat === 'topo') {   // v2.25 contour lines of a made-up hillside, every 5th line heavier
    const hs = []; for (let k = 0; k < 7; k++) hs.push([rnd() * W, rnd() * H, 60 + rnd() * 120, (rnd() < 0.3 ? -1 : 1) * (0.6 + rnd() * 0.8)]);
    const img = x.getImageData(0, 0, W, H), d = img.data, ac = new THREE.Color(acc), r = ac.r * 255, g = ac.g * 255, b = ac.b * 255;
    const hAt = (px, py) => { let h = 0.15 * Math.sin(px / 41) * Math.cos(py / 57); for (const [cx, cy, rr, a] of hs) h += a * Math.exp(-((px - cx) ** 2 + (py - cy) ** 2) / (rr * rr)); return h * 9; };
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const h = hAt(px, py), gx = hAt(px + 1, py) - h, gy = hAt(px, py + 1) - h, gl = Math.max(1e-4, Math.hypot(gx, gy));
      const f = Math.abs(h - Math.round(h)) / gl, major = Math.round(h) % 5 === 0, wpx = major ? 1.6 : 0.8, k = Math.max(0, 1 - f / wpx) * (major ? 1 : 0.8);
      if (k > 0) { const i = (py * W + px) * 4; d[i] += (r - d[i]) * k; d[i + 1] += (g - d[i + 1]) * k; d[i + 2] += (b - d[i + 2]) * k; }
    }
    x.putImageData(img, 0, 0);
  }
  else if (pat === 'aurora') {   // v2.25 soft green-violet bands over a night sky, a few stars
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#050a1e'); g.addColorStop(1, '#0d1238'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#fff'; for (let k = 0; k < 40; k++) { x.globalAlpha = 0.3 + rnd() * 0.6; x.fillRect(rnd() * W, rnd() * H, 2, 2); } x.globalAlpha = 1;
    x.globalCompositeOperation = 'lighter'; x.filter = 'blur(14px)';
    [['rgba(60,255,160,.55)', 0.3], ['rgba(40,220,255,.4)', 0.5], ['rgba(170,90,255,.45)', 0.68], ['rgba(90,255,140,.35)', 0.85]].forEach(([c, yy], k) => {
      x.strokeStyle = c; x.lineWidth = 46 - k * 6; x.beginPath();
      for (let px = -20; px <= W + 20; px += 8) x.lineTo(px, H * yy + 38 * Math.sin(px / W * Math.PI * 2 + k * 1.7) + 16 * Math.sin(px / 23 + k)); x.stroke(); });
    x.filter = 'none'; x.globalCompositeOperation = 'source-over';
  }
  x.restore();
}
function paddlePatternTex(pat, base, acc, orig) {
  const key = pat + base + acc + orig.uuid;
  if (_patCache.has(key)) return _patCache.get(key);
  const W = 256, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); paintPaddlePattern(x, W, H, pat, base, acc);
  // v2.4.1 a fine 2/2 carbon twill painted on top (the original map was multiplied in, with its dark diagonal band)
  x.globalAlpha = 0.13; x.fillStyle = '#000';
  for (let y = 0; y < H; y += 4) for (let xx = ((y / 4) % 4) * 2; xx < W; xx += 8) x.fillRect(xx, y, 4, 2);
  x.globalAlpha = 0.07; x.fillStyle = '#fff';
  for (let y = 2; y < H; y += 4) for (let xx = ((y / 4 | 0) % 4) * 2 + 4; xx < W; xx += 8) x.fillRect(xx, y, 4, 2);
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  for (const k of ['flipY', 'wrapS', 'wrapT', 'channel', 'anisotropy']) t[k] = orig[k];
  t.colorSpace = THREE.SRGBColorSpace; t.offset.copy(orig.offset); t.repeat.copy(orig.repeat); t.center.copy(orig.center); t.rotation = orig.rotation;
  t.needsUpdate = true; _patCache.set(key, t);
  return t;
}
function makePaddleModel(look) {
  const src = Models.core.paddles.scene.getObjectByName('paddle_' + (look.paddleShape || 'round'));
  const p = src.clone(true);
  p.position.set(0, 0, 0); p.rotation.set(0, 0, 0); p.scale.set(1, 1, 1);
  p.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.material = o.material.clone();
    if (o.material.name === 'PaddleFace') {
      o.material.color.set(look.paddleColor);
      const pat = look.paddlePattern || 'carbon';
      const fin = PADDLE_FINISH[look.paddleFinish];
      if (fin && o.material.map) {   // v2.6 rank reward finish (gold ... champion): its own painted face + metal / gloss
        o.material.map = paddleFinishTex(look.paddleFinish, o.material.map); o.material.color.set(0xffffff);
        o.material.roughnessMap = null; o.material.metalnessMap = null;
        Object.assign(o.material, {metalness:fin.metal, roughness:fin.rough, envMapIntensity:fin.env}); o.material.needsUpdate = true;
      } else if (o.material.map) {   // v2.2.1 patterns (v2.4.1: every face, carbon too, is painted - the baked map had a dark sweep band)
        const acc = look.paddlePatColor || '#' + trimColor(look.paddleColor).getHexString();
        o.material.map = paddlePatternTex(pat, look.paddleColor, acc, o.material.map); o.material.color.set(0xffffff);
        o.material.roughnessMap = null; o.material.roughness = 0.5; o.material.needsUpdate = true;   // (its roughness map had the band too)
      }
    }
    if (o.material.name === 'PaddleGrip') o.material.color.set(look.gripColor);
    const fin2 = PADDLE_FINISH[look.paddleFinish];
    if (fin2 && (o.material.name === 'PaddleGuard' || o.material.name === 'PaddleCap')) { o.material.color.set(fin2.edge); o.material.metalness = 0.85; o.material.roughness = 0.3; o.material.needsUpdate = true; }
    else if (look.edgeColor && (o.material.name === 'PaddleGuard' || o.material.name === 'PaddleCap')) o.material.color.set(look.edgeColor);   // v2.10 edge guard colour
    if (o.material.name === 'PaddleAccent') o.material.color.copy(trimColor(look.paddleColor));   // pinstripe, swoosh, collar
    if (/_decal/i.test(o.name) || (o.material.name === 'PaddleAccent' && !/collar/i.test(o.name))) o.visible = false;   // v2.3.1: no white outline / swoosh on the face (owner)
  });
  const g = new THREE.Group(); g.add(p);
  p.scale.setScalar(PADDLE_SCALE / 1.25 * (look.height || 1));   // the model is built at 1.25x regulation; sized to the athlete
  g.userData.dims = paddleDims(look.paddleShape, look.height);
  return g;
}

// ---------------------------------------------------------------- athlete
const OUTFIT_MESHES = {
  top:{tee:'Shirt_tee', polo:'Polo', tank:'Shirt_tank', dress:'Dress', long:'Shirt_long', hoodie:'Hoodie', sweater:'Sweater', jersey:'Jersey'},
  bottom:{shorts:'Shorts', skort:'Skort', bball:'Shorts_bball', sweats:'Sweatpants', joggers:'Joggers',
    bike:'Shorts_bike', leggings:'Leggings', capris:'Capris', board:'Shorts_board', track:'Trackpants'},   // (v2.11 bottoms.glb)
  hair:{short:'Hair_short', buzz:'Hair_buzz', ponytail:'Hair_ponytail', bun:'Hair_bun', long:'Hair_long', none:null,
    afro:'Hair_buzz', curls:'Hair_buzz', mohawk:'Hair_buzz', spiky:'Hair_short'},   // (v2.10 the procedural styles sit on a base: cosmetics.js)
  headwear:{hat:'Hat', backcap:'Hat', headband:'Headband', visor:'Visor', beanie:'Beanie', bucket:'Bucket', skimask:'SkiMask', none:null, crown:null,
    halo:null, catears:null, horns:null, partyhat:null, viking:null, headphones:null},   // (v2.24 these and the crown: cosmetics.glb, cosmetics.js)
  glasses:{on:'Sunglasses', off:null, round:null, aviator:null, star:null, heart:null, shield:null}, wristbands:{on:'Wristbands', off:null},
  chain:{off:null},   // (v2.10 every necklace - the gold chain too - is built in code, fitted to the top: the skinned Chain floated)
  shoes:{court:'Shoes', runner:'Shoes_runner', hightop:'Shoes_hightop', skate:'Shoes_skate', procourt:'Shoes_procourt', slipon:'Shoes_slipon', chunky:'Shoes_chunky', retro:'Shoes_retro', knit:'Shoes_knit', strap:'Shoes_strap'},
  sleeve:{on:'Sleeve', off:null}, knees:{on:'KneeSleeves', off:null}
};
// v2.9 the shoe models in assets/models/shoes.glb (blender/build_shoes.py), bound to each athlete's own skeleton on
// first use (AthleteRig.attachShoe). court / runner are the original two inside athlete.glb.
const SHOE_MODELS = [['court', 'Court'], ['runner', 'Runner'], ['hightop', 'Hi-Top'], ['skate', 'Skate'], ['procourt', 'Pro Court'], ['slipon', 'Slip-On'], ['chunky', 'Chunky Trainer'],
  ['retro', 'Retro Runner'], ['knit', 'Knit'], ['strap', 'Strap Court']];   // (v2.25 shop shoes)
const EXTRA_SHOES = {hightop:1, skate:1, procourt:1, slipon:1, chunky:1, retro:1, knit:1, strap:1};
const EXTRA_BOTTOMS = {bike:1, leggings:1, capris:1, board:1, track:1};   // v2.11 (blender/build_character.py, PB_EXTRA_BOTTOMS=1 -> bottoms.glb)
const FULL_LEG = {sweats:1, joggers:1, leggings:1, track:1};             // the skin under them isn't drawn
// v2.11 bottom (and sock) designs: their own patterns, laid out round each LEG (the top designs were placed round the
// torso and cut off in hard lines on legs): [id, name, default second colour]. Shader uDesign = 100 + index.
const BOTTOM_DESIGNS = [['', 'Plain'], ['stripe', 'Side stripe'], ['triple', 'Three stripes'], ['piping', 'Piping'], ['block', 'Colour block'],
  ['twotone', 'Two-tone'], ['cuffs', 'Waistband & cuffs'], ['camo', 'Camo', '#4b5d2c'], ['checker', 'Checker'], ['splatter', 'Paint splatter'],
  ['tiger', 'Tiger', '#161616'], ['flames', 'Flames', '#ff6a00'], ['lightning', 'Lightning', '#ffe14a'], ['galaxy', 'Galaxy', '#7b5cff'], ['goldpipe', 'Gold piping', '#f4c542']];
const BOTTOM_DESIGN_IDX = Object.fromEntries(BOTTOM_DESIGNS.map((d, i) => [d[0], i]));
const SHOE_FINISHES = [['', 'Standard'], ['patent', 'Patent'], ['metal', 'Metallic'], ['glow', 'Glow']];
// v2.9 top designs, drawn by a shader from each vertex's rest (bind-pose) position, so they stay put on the cloth sim
// too: [id, name, default second colour ('' = a contrast of the top colour)]. The index is the shader's uDesign.
const TOP_DESIGNS = [['', 'Plain'], ['hoops', 'Hoops'], ['pinstripes', 'Pinstripes'], ['sash', 'Sash'], ['split', 'Split'],
  ['sleeves', 'Contrast sleeves'], ['panels', 'Side panels'], ['chevron', 'Chevrons'], ['gradient', 'Fade'],
  ['dots', 'Polka Dots'], ['argyle', 'Argyle'], ['waves', 'Waves'], ['checker', 'Checkerboard'], ['pixel', 'Pixels'],
  ['tiger', 'Tiger Stripes', '#161616'], ['camo', 'Camo', '#4b5d2c'], ['tiedye', 'Tie-Dye'], ['flames', 'Flames', '#ff6a00'],
  ['lightning', 'Lightning', '#ffe14a'], ['galaxy', 'Galaxy', '#7b5cff'], ['holo', 'Holographic'], ['gold', 'Gold Trim', '#f4c542']];
const TOP_DESIGN_IDX = Object.fromEntries(TOP_DESIGNS.map((d, i) => [d[0], i]));
function topDesignColor(look) {
  const d = TOP_DESIGNS[TOP_DESIGN_IDX[look.topDesign] | 0];
  return look.topDesign2 || d[2] || '#' + trimColor(look.shirt).getHexString();
}
const TOP_DESIGN_GLSL = `
uniform int uDesign; uniform vec3 uD2; uniform vec3 uYR; varying vec3 vRest;
float dH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dH(i), dH(i + vec3(1, 0, 0)), f.x), mix(dH(i + vec3(0, 1, 0)), dH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dH(i + vec3(0, 0, 1)), dH(i + vec3(1, 0, 1)), f.x), mix(dH(i + vec3(0, 1, 1)), dH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float dF(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * dN(p); p = p * 2.03 + 3.1; a *= 0.5; } return s; }
float dBand(float d, float w) { float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, d); }
vec3 dHsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
`;
const TOP_DESIGN_MAIN = `
if (uDesign > 100) {   // v2.11 bottoms / socks: round each leg (0 = front, +pi/2 = the outer side), t = 0 hem .. 1 top
  vec3 p = vRest, c1 = diffuseColor.rgb, c2 = uD2, col = c2;
  float sx = p.x < 0.0 ? -1.0 : 1.0, la = atan((p.x - sx * 0.1) * sx, -(p.z + 0.01)), ul = la * 0.065;
  float t = clamp((p.y - uYR.y) / max(uYR.z - uYR.y, 0.001), 0.0, 1.0), m = 0.0, gl = 0.0, met = -1.0, rgh = -1.0, star = 0.0;
  float dOut = abs(la - 1.5708), dIn = abs(la + 1.5708);
  int d = uDesign - 100;
  if (d == 1) m = dBand(dOut, 0.24);
  else if (d == 2) m = dBand(dOut, 0.06) + dBand(abs(la - 1.5708 - 0.3), 0.06) + dBand(abs(la - 1.5708 + 0.3), 0.06);
  else if (d == 3) m = dBand(dOut, 0.07) + dBand(dIn, 0.07);
  else if (d == 4) m = 1.0 - smoothstep(0.43, 0.45, t);
  else if (d == 5) m = smoothstep(-0.003, 0.003, p.x);
  else if (d == 6) m = smoothstep(0.88, 0.9, t) + 1.0 - smoothstep(0.07, 0.09, t);
  else if (d == 7) { c1 = mix(c1, c1 * 0.55, smoothstep(0.56, 0.59, dF(p * 10.0 + 17.0))); m = smoothstep(0.5, 0.53, dF(p * 10.0)); }
  else if (d == 8) { vec2 q = floor(vec2(ul, p.y) / 0.045); m = mod(q.x + q.y, 2.0); }
  else if (d == 9) { vec3 q = p * 14.0; float a1 = smoothstep(0.56, 0.58, dF(q)), a2 = smoothstep(0.58, 0.6, dF(q * 1.4 + 9.0)), a3 = smoothstep(0.6, 0.62, dF(q * 2.1 + 23.0));
    col = mix(mix(c2, vec3(1.0, 0.24, 0.55), a2), vec3(0.2, 0.85, 1.0), a3); m = max(a1, max(a2, a3)); }
  else if (d == 10) { float n = dF(p * 6.0); m = smoothstep(0.55, 0.7, sin(p.y * 58.0 + sin(ul * 40.0) * 1.4 + n * 6.0)) * smoothstep(0.3, 0.45, dN(vec3(ul * 40.0, p.y * 9.0, 2.0))); }
  else if (d == 11) { float n = dF(vec3(ul * 20.0, p.y * 4.0, sx)), h = 0.08 + 0.42 * pow(0.5 + 0.5 * sin(ul * 95.0 + n * 6.0), 1.2) * (0.55 + 0.6 * n);
    m = 1.0 - smoothstep(h - 0.015, h + 0.015, t); col = mix(c2, mix(c2, vec3(1.0, 0.92, 0.45), 0.8), 1.0 - smoothstep(h - 0.14, h - 0.04, t)); gl = 0.25 * m; }
  else if (d == 12) { float tri = abs(fract(p.y / 0.12) - 0.5) * 4.0 - 1.0, dd = abs((la - 1.5708) * 0.065 - 0.018 * tri); m = dBand(dd, 0.008); c1 = mix(c1, c2, dBand(dd, 0.025) * 0.22); gl = 0.9 * m; }
  else if (d == 13) { vec3 sp = mix(vec3(0.015, 0.02, 0.06), c1 * 0.25, 0.25); sp += c2 * smoothstep(0.42, 0.82, dF(p * 3.5)) * 0.95 + vec3(0.85, 0.25, 0.7) * smoothstep(0.52, 0.9, dF(p * 5.0 + 9.0)) * 0.55;
    vec3 sc = p * 70.0; star = step(0.965, dH(floor(sc))) * (1.0 - smoothstep(0.08, 0.32, length(fract(sc) - 0.5))); c1 = sp + vec3(star); }
  else if (d == 14) { m = clamp(dBand(dOut, 0.06) + smoothstep(0.9, 0.92, t) + 1.0 - smoothstep(0.06, 0.08, t), 0.0, 1.0); col = vec3(0.95, 0.6, 0.12); met = 1.0; rgh = 0.3; gl = 0.06; }   // (always gold: v2.11.1)
  m = clamp(m, 0.0, 1.0);
  diffuseColor.rgb = mix(c1, col, m);
  if (met >= 0.0) { metalnessFactor = mix(metalnessFactor, met, m); roughnessFactor = mix(roughnessFactor, rgh, m); }
  totalEmissiveRadiance += col * gl + vec3(star) * 1.2;
} else if (uDesign > 0) {
  vec3 p = vRest, c1 = diffuseColor.rgb, c2 = uD2, col = c2;
  if (uYR.x > 0.5) p.y = 0.875 + (p.y - uYR.y) / max(uYR.z - uYR.y, 0.001) * 0.655;   // (v2.10 bottoms / socks: their height mapped onto a tee's)
  float ang = atan(p.x, -(p.z - 0.005)), u = ang * 0.13;          // round the body (0 = the front), as an arc length
  float arm = smoothstep(0.165, 0.19, abs(p.x)) * step(1.0, p.y) * (1.0 - uYR.x); // the sleeves (the rest pose holds the arms out)
  float ua = arm > 0.5 ? p.x : u;
  float m = 0.0, gl = 0.0, met = -1.0, rgh = -1.0, star = 0.0;
  if (uDesign == 1) m = dBand(abs(fract(p.y / 0.1) - 0.5), 0.25);
  else if (uDesign == 2) m = dBand(abs(fract(u / 0.032) - 0.5), 0.1) * (1.0 - arm);
  else if (uDesign == 3) m = dBand(abs((p.y - 1.2) - p.x * 0.95), 0.045) * (1.0 - arm);
  else if (uDesign == 4) m = smoothstep(-0.003, 0.003, p.x);
  else if (uDesign == 5) m = max(arm, smoothstep(1.43, 1.45, p.y));
  else if (uDesign == 6) m = smoothstep(0.86, 0.9, abs(sin(ang))) * (1.0 - arm);
  else if (uDesign == 7) m = dBand(abs(fract((p.y + abs(p.x) * 0.8) / 0.11) - 0.5), 0.17) * step(1.08, p.y) * (1.0 - step(1.45, p.y)) * (1.0 - arm);
  else if (uDesign == 8) m = smoothstep(0.95, 1.5, p.y);
  else if (uDesign == 9) { vec2 q = vec2(ua, p.y) / 0.045; q.x += 0.5 * mod(floor(q.y), 2.0); m = dBand(length(fract(q) - 0.5), 0.24); }
  else if (uDesign == 10) { vec2 q = vec2(ua, p.y) / vec2(0.09, 0.13); m = dBand(abs(fract(q.x) - 0.5) + abs(fract(q.y) - 0.5), 0.26);
    vec2 r = (vec2(ua, p.y) + vec2(0.045, 0.065)) / vec2(0.09, 0.13); c1 = mix(c1, c1 * 0.72, dBand(abs(fract(r.x) - 0.5) + abs(fract(r.y) - 0.5), 0.26)); }
  else if (uDesign == 11) m = dBand(abs(fract((p.y + 0.018 * sin(ua * 45.0)) / 0.07) - 0.5), 0.18);
  else if (uDesign == 12) { vec2 q = floor(vec2(ua, p.y) / 0.05); m = mod(q.x + q.y, 2.0); }
  else if (uDesign == 13) { vec3 cl = floor(vec3(ua, p.y, arm) / 0.032); m = step(0.6, dH(cl + 5.0)); col = mix(c2, mix(c1, c2, 0.5), step(0.82, dH(cl + 9.0))); }
  else if (uDesign == 14) { float n = dF(p * 6.0); float sr = sin(p.y * 58.0 + sin(ua * 14.0) * 1.6 + n * 6.0); m = smoothstep(0.55, 0.7, sr) * smoothstep(0.3, 0.45, dN(vec3(ua * 22.0, p.y * 9.0, 2.0))); }
  else if (uDesign == 15) { c1 = mix(c1, c1 * 0.55, smoothstep(0.56, 0.59, dF(p * 10.0 + 17.0))); m = smoothstep(0.5, 0.53, dF(p * 10.0)); }
  else if (uDesign == 16) { vec2 q = vec2(u, p.y - 1.2); col = dHsv(fract(length(q) * 7.0 + atan(q.y, q.x) / 6.2832 * 2.0 + dF(p * 4.0) * 0.5), 0.62, 1.0); m = 0.85; }
  else if (uDesign == 17) { float n = dF(vec3(ua * 12.0, p.y * 4.0, 1.0)), h = 1.0 + 0.3 * pow(0.5 + 0.5 * sin(ua * 55.0 + n * 6.0), 1.2) * (0.55 + 0.6 * n);
    m = 1.0 - smoothstep(h - 0.01, h + 0.01, p.y); col = mix(c2, mix(c2, vec3(1.0, 0.92, 0.45), 0.8), 1.0 - smoothstep(h - 0.12, h - 0.03, p.y)); gl = 0.25 * m; }
  else if (uDesign == 18) { float w = cos(ang) > 0.0 ? ang : (ang > 0.0 ? ang - 3.14159 : ang + 3.14159);
    float tri = abs(fract(p.y / 0.11) - 0.5) * 4.0 - 1.0, d = abs(w * 0.13 - 0.03 * tri), zone = step(0.9, p.y) * (1.0 - step(1.47, p.y)) * (1.0 - arm);
    m = dBand(d, 0.011) * zone; c1 = mix(c1, c2, dBand(d, 0.035) * zone * 0.22); gl = 0.9 * m; }
  else if (uDesign == 19) { vec3 sp = mix(vec3(0.015, 0.02, 0.06), c1 * 0.25, 0.25);
    sp += c2 * smoothstep(0.42, 0.82, dF(p * 3.5)) * 0.95 + vec3(0.85, 0.25, 0.7) * smoothstep(0.52, 0.9, dF(p * 5.0 + 9.0)) * 0.55;
    vec3 sc = p * 70.0; star = step(0.965, dH(floor(sc))) * (1.0 - smoothstep(0.08, 0.32, length(fract(sc) - 0.5))); c1 = sp + vec3(star); }
  else if (uDesign == 20) { float ndv = dot(normalize(normal), normalize(vViewPosition));
    col = dHsv(fract(ndv * 1.4 + dF(p * 3.0) * 0.6 + p.y * 0.8), 0.5, 1.0); m = 0.9; met = 0.55; rgh = 0.28; }
  else if (uDesign == 21) { m = clamp(dBand(abs(fract(u / 0.07) - 0.5), 0.05) * (1.0 - arm) + (1.0 - smoothstep(0.93, 0.935, p.y)) * (1.0 - step(p.y, 0.86))
      + smoothstep(1.455, 1.46, p.y) * (1.0 - smoothstep(1.485, 1.49, p.y)) * (1.0 - arm) + arm * dBand(abs(fract(p.x / 0.12) - 0.5), 0.05), 0.0, 1.0); col = vec3(0.95, 0.6, 0.12); met = 1.0; rgh = 0.3; gl = 0.06; }   // (always gold, whatever design colour: v2.11.1)
  m = clamp(m, 0.0, 1.0);
  diffuseColor.rgb = mix(c1, col, m);
  if (met >= 0.0) { metalnessFactor = mix(metalnessFactor, met, m); roughnessFactor = mix(roughnessFactor, rgh, m); }
  totalEmissiveRadiance += col * gl + vec3(star) * 1.2;
}
`;
// the shirt material of the chosen top: (re)set its design uniforms; the shader patch is added once per material
function applyTopDesign(o, look) {
  const m = o.material, g = o.geometry;
  if (!g.attributes.aRest) g.setAttribute('aRest', g.attributes.position);   // (the bind pose: shared by every rig)
  const u = m.userData.design = m.userData.design || {uDesign:{value:0}, uD2:{value:new THREE.Color()}, uYR:{value:new THREE.Vector3()}};
  u.uDesign.value = TOP_DESIGN_IDX[look.topDesign] | 0; u.uD2.value.set(topDesignColor(look));
  if (m.userData.designPatched) return;
  m.userData.designPatched = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, m.userData.design);
    sh.vertexShader = 'attribute vec3 aRest; varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = aRest;');
    sh.fragmentShader = TOP_DESIGN_GLSL + sh.fragmentShader.replace('#include <lights_physical_fragment>', TOP_DESIGN_MAIN + '#include <lights_physical_fragment>');
  };
  m.customProgramCacheKey = () => 'topdesign' + (m.userData.charHooked ? charMatKey(m) : '');
  m.needsUpdate = true;
}
const OFF_BY_DEFAULT = {glasses:1, wristbands:1, chain:1, sleeve:1, knees:1};
// Trim colour that reads against the garment: light garments get a deep shade of their own colour, dark/mid ones a near-white
function trimColor(hex) {
  const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl);
  return hsl.l > 0.62 ? c.clone().offsetHSL(0, 0.05, -0.42) : c.clone().lerp(new THREE.Color('#ffffff'), 0.86);
}
const HIDES_HAIR = {beanie:1, skimask:1};
const FLATTENS_HAIR = {hat:1, backcap:1, bucket:1, headband:1, visor:1, viking:1, headphones:1};
const THICK_TOPS = {hoodie:1, sweater:1, jersey:1};
const LONG_SLEEVES = {hoodie:1, sweater:1, long:1};
// contact time of each swing clip (from blender/pb_anims.py); the clip is time-locked to the paddle's contact
const CLIP_CONTACT = {forehand:0.27, backhand:0.27, overhead:0.3, volley:0.16, dink:0.25, serve:0.32, lunge:0.3, lunge_l:0.3, run_fh:0.27, run_bh:0.27,
  forehand_low:0.27, forehand_high:0.27, backhand_low:0.27, backhand_high:0.27, volley_bh:0.16};
// Every contact position gets its own blend: low / waist / high variants of the forehand and backhand
// (weighted by the contact height), plus volleys, dinks, smashes, lunges for wide balls and the serve.
function swingClipMix(sw) {
  const base = swingClipName(null, sw);
  if (base === 'volley' && sw.side < 0) return [['volley_bh', 1]];
  if (base !== 'forehand' && base !== 'backhand') return [[base, 1]];
  const y = sw.C.y / BODY_S, lo = clamp((0.85 - y) / 0.4, 0, 1), hi = clamp((y - 0.95) / 0.45, 0, 1);
  return [[base + '_low', lo], [base, 1 - lo - hi], [base + '_high', hi]].filter(x => x[1] > 0.001);
}
function swingClipName(a, sw) {
  if (sw.type === 'serve') return 'serve';
  if (sw.type === 'overhead') return 'overhead';
  if (sw.type === 'dink') return 'dink';
  if (sw.type === 'volley') return 'volley';
  const lat = (sw.C.x - sw.body0.x) * sw.right.x + (sw.C.z - sw.body0.z) * sw.right.z;
  if (Math.abs(lat) > 0.98 * BODY_W) return lat > 0 ? 'lunge' : 'lunge_l';
  return sw.side > 0 ? 'forehand' : 'backhand';
}
// v1.8.9: joints checked against the court while diving, with roughly how much body is around each (m, standard body)
const DIVE_FLESH = [['head', 0.1], ['chest', 0.11], ['spine', 0.11], ['hips', 0.1], ['upperarm.R', 0.05], ['upperarm.L', 0.05],
  ['forearm.R', 0.04], ['forearm.L', 0.04], ['hand.R', 0.03], ['hand.L', 0.03], ['thigh.R', 0.07], ['thigh.L', 0.07],
  ['shin.R', 0.05], ['shin.L', 0.05], ['foot.R', 0.04], ['foot.L', 0.04], ['toe.R', 0.02], ['toe.L', 0.02]];
// where the fist sits on the handle, measured from the face (0.5 = middle; pickleball players hold near the butt)
const FABRIC_RE = /^(Shirt|Shorts|Trim|Headwear|Wristband|Socks|Shoe|Sleeve|Knee|Dress|Polo)/i;   // v2.3.2 matte clothes
const SR_AFTER = 0.4;   // v2.3.2: seconds of sideways running before the athlete turns and runs (was 1.0)
const GRIP_AT = 0.52;   // v1.8.1: the mannequin's fist is ~11 cm wide; at 0.7 the little finger hung off the butt of the handle
const BONE_NAMES = ['root', 'hips', 'spine', 'chest', 'neck', 'head'].concat(
  ...['R', 'L'].map(s => ['clavicle', 'upperarm', 'forearm', 'hand', 'grip', 'thigh', 'shin', 'foot', 'toe'].map(b => b + '.' + s)));

// v2.12 monotone cubic (Fritsch-Carlson) through knots xs / ys, clamped at the ends
function monoCubic(xs, ys, x) {
  const n = xs.length; if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m.push(d[0]); for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2); m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b; if (h > 9) { const k = 3 / Math.sqrt(h); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; } }
  let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
  const h = xs[i + 1] - xs[i], u = (x - xs[i]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h * m[i + 1];
}
// quaternion of the frame whose x axis is f, y axis is p (orthonormal) and z = f x p
function frameQ(f, p) {
  const z = new THREE.Vector3().crossVectors(f, p);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, p, z));
}

class AthleteRig {
  constructor(look) {
    this.root = new THREE.Group();
    this.model = THREE.SkeletonUtils.clone(Models.core.athlete.scene);
    this.root.add(this.model);
    this.b = {};
    for (const n of BONE_NAMES) this.b[n] = this.model.getObjectByName(bn(n));
    this.meshes = {};
    this.model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; o.material = o.material.clone();
        // v2.3.2: clothes are fully matte (owner: no shine) - no specular highlight, no environment glint
        if (o.material.name === 'Chain') { o.material.polygonOffset = true; o.material.polygonOffsetFactor = -2; o.material.polygonOffsetUnits = -8; }   // v2.4.1 drawn over the shirt it lies on
        if (FABRIC_RE.test(o.material.name)) { o.material.roughness = 1; o.material.metalness = 0; o.material.envMapIntensity = 0.35; o.material.needsUpdate = true; }
        if (typeof charMatUpgrade === 'function') { o.material = charMatUpgrade(o.material); charMeshAO(o); }   // v2.21 skin / cloth / hair / eyes + baked AO (charmat.js)
      }
    });
    for (const grp of Object.values(OUTFIT_MESHES)) for (const n of Object.values(grp)) if (n) this.meshes[n] = this.model.getObjectByName(n);
    { const ch = this.model.getObjectByName('Chain'); if (ch) ch.visible = false; }   // (v2.10 replaced by the fitted necklaces in cosmetics.js)
    this.cloth = {};          // mesh name -> [ClothSim] (one per glTF primitive that has free vertices)
    const hat = this.meshes.Hat;
    if (hat && hat.isMesh) { this.hatGeo = hat.geometry; }
    this.styleScale = BODY_STYLES.realistic.rig;
    // rest pose (model at the origin, unrotated)
    this.model.updateMatrixWorld(true);
    this.rest = {};
    for (const [n, bone] of Object.entries(this.b)) this.rest[n] = {q:bone.quaternion.clone(), p:bone.position.clone(), wp:bone.getWorldPosition(new THREE.Vector3())};
    // v1.8.5 left (support) hand: its rest frame, measured from the mannequin's hand mesh (the hand bone doesn't run
    // along the fingers, and a guessed palm normal was ~30 deg off, which tipped the hand into the paddle)
    this.lhRestQ = this.b['hand.L'].getWorldQuaternion(new THREE.Quaternion());
    const fR = new THREE.Vector3(-0.474, -0.846, -0.246).normalize();
    const pR = new THREE.Vector3(0.729, -0.533, 0.43); pR.addScaledVector(fR, -pR.dot(fR)).normalize();
    this.lhRestBasis = frameQ(fR, pR); this.lhPalmRest = pR.clone(); this.lhFingerRest = fR.clone();
    const len = (a, b) => this.rest[a].wp.distanceTo(this.rest[b].wp);
    this.len = {};
    for (const s of ['R', 'L']) {
      this.len['arm1' + s] = len('upperarm.' + s, 'forearm.' + s); this.len['arm2' + s] = len('forearm.' + s, 'hand.' + s);
      this.len['leg1' + s] = len('thigh.' + s, 'shin.' + s); this.len['leg2' + s] = len('shin.' + s, 'foot.' + s);
    }
    // grip: relation between the paddle frame and the grip bone in the rest pose
    // the handle runs along the grip bone (+Y); the face is parallel to the palm (normal toward the body side, -X)
    const tipRest = new THREE.Vector3(0, 1, 0).applyQuaternion(this.b['grip.R'].getWorldQuaternion(new THREE.Quaternion())).normalize();
    const nRest = new THREE.Vector3(-1, 0, 0); nRest.addScaledVector(tipRest, -nRest.dot(tipRest)).normalize();
    const xaRest = tipRest.clone().cross(nRest);
    const qp = new THREE.Quaternion().setFromRotationMatrix(_m1.makeBasis(xaRest, tipRest, nRest));
    const qg = this.b['grip.R'].getWorldQuaternion(new THREE.Quaternion());
    this.gripCorr = qp.clone().invert().multiply(qg);
    this.gripLocalQ = this.b['grip.R'].quaternion.clone();
    this.gripLocalP = this.b['grip.R'].position.clone();
    this.hipsRestY = this.rest.hips.wp.y;
    this.state = {speed:0, fwd:0, lat:0, headYaw:0, headPitch:0, ik:1, leftIK:0, react:null, reactT:0, wReact:0, crouch:0, gripRot:0, split:0};
    this.initArmIK();
    // animation mixer: every clip plays, weights + times are set each frame (swing clips are time-locked)
    this.mixer = new THREE.AnimationMixer(this.model);
    this.act = {};
    for (const clip of AthleteRig.clips()) {
      const a = this.mixer.clipAction(clip); a.play(); a.setEffectiveWeight(0); a.enabled = false;
      this.act[clip.name] = a;
    }
    this.locoT = {idle:0, ready:0, run:0, backpedal:0, shuffle:0};
    // The mixer only writes a bone when its animated value CHANGED since the last frame. The procedural
    // layer below (crouch, IK, head look, lean) edits bones after the mixer, so without restoring the
    // mixer's own output first those edits would pile up whenever a clip holds still (v0.8 fix: the
    // "sinking into the floor" / drifting-head glitch).
    this.animBones = []; this.model.traverse(o => { if (o.isBone) this.animBones.push(o); });
    this.animP = this.animBones.map(b => b.position.clone()); this.animQ = this.animBones.map(b => b.quaternion.clone());
    // v2.3.2 tucked tops: how far above the hips joint the skort's waistband sits (bind pose, model units). A top tucked
    // into a skort is clipped just below that band so a long hem (jersey, hoodie...) can't poke out through the skort
    const sk = this.model.getObjectByName('Skort');
    if (sk) {
      this.model.updateMatrixWorld(true);
      const top = new THREE.Box3().setFromObject(sk).max.y, hp = this.b.hips.getWorldPosition(new THREE.Vector3()).y;
      this.tuckOff = top - 0.035 - hp; this.tuckPlane = new THREE.Plane();
    }
    this.buildCrown();
    this.setLook(look);
  }
  // v2.6 the Pickle King's crown (headwear 'crown'). v2.24: the crown itself is CosCrown in cosmetics.glb (built in
  // Blender, fitted to the skull + each hair style: cosmetics.js); this is only its anchor on the head bone, which
  // cosApply places at the crown's centre for the chosen hair, with the point tips (crownTips) and radius (crownR) the
  // rank smoke / sparkles use (rankfx.js). headRestInv = the head bone's rest matrix in model space, inverted.
  buildCrown() {
    const head = this.b.head; if (!head) return;
    this.model.updateMatrixWorld(true);
    this.headRestInv = new THREE.Matrix4().copy(this.model.matrixWorld).invert().multiply(head.matrixWorld).invert();
    const g = new THREE.Object3D(); g.name = 'CrownAnchor'; head.add(g);
    this.crownTips = []; this.crownR = 0.08; g.visible = false; this.crown = g;
  }
  // v2.24 bind a skinned piece from another glb (cosmetics.glb) to THIS athlete's bones by name; the caller sets its
  // materials. Kept next to the body (hidden with the model for a custom model).
  bindExtra(src) {
    const home = (this.meshes.Shoes && this.meshes.Shoes.parent) || this.model;
    const g = new THREE.Group(); g.name = src.name;
    g.position.copy(src.position); g.quaternion.copy(src.quaternion); g.scale.copy(src.scale);
    src.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const bones = o.skeleton.bones.map(b => this.model.getObjectByName(b.name)); if (bones.some(b => !b)) return;
      const m = new THREE.SkinnedMesh(o.geometry, o.material); m.name = o.name;
      if (o !== src) { m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); }
      m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix);
      if (o.morphTargetDictionary) { m.morphTargetDictionary = Object.assign({}, o.morphTargetDictionary); m.morphTargetInfluences = new Array(Object.keys(o.morphTargetDictionary).length).fill(0); }   // (shape-key names: glTF's, not the geometry's)
      m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
      g.add(m);
    });
    home.add(g);
    return g;
  }
  // v2.11 the same for a bottom from bottoms.glb (its body-type morphs come along with the shared geometry)
  attachBottom(name) {
    const src = Models.core.bottoms && Models.core.bottoms.scene.getObjectByName(name), home = this.meshes.Shorts;
    if (!src || !home) return null;
    const g = new THREE.Group(); g.name = name;
    g.position.copy(src.position); g.quaternion.copy(src.quaternion); g.scale.copy(src.scale);
    src.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const bones = o.skeleton.bones.map(b => this.model.getObjectByName(b.name)); if (bones.some(b => !b)) return;
      const m = new THREE.SkinnedMesh(o.geometry, o.material.clone()); m.name = o.name;
      if (o !== src) { m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); }
      m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix);
      m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
      m.material.roughness = 1; m.material.metalness = 0; m.material.envMapIntensity = 0.35;   // (matte like every garment)
      if (typeof charMatUpgrade === 'function') { m.material = charMatUpgrade(m.material); charMeshAO(m); }   // (v2.21)
      g.add(m);
    });
    home.parent.add(g); this.meshes[name] = g;
    return g;
  }
  // v2.9 bind one of shoes.glb's models to THIS athlete's bones (by name) and keep it next to the original shoes
  attachShoe(name) {
    const src = Models.core.shoes && Models.core.shoes.scene.getObjectByName(name), home = this.meshes.Shoes;
    if (!src || !home) return null;
    const g = new THREE.Group(); g.name = name;
    g.position.copy(src.position); g.quaternion.copy(src.quaternion); g.scale.copy(src.scale);
    src.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const bones = o.skeleton.bones.map(b => this.model.getObjectByName(b.name));
      if (bones.some(b => !b)) return;
      const m = new THREE.SkinnedMesh(o.geometry, o.material.clone()); m.name = o.name;
      if (o !== src) { m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); }
      m.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix);
      m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
      m.material.roughness = Math.max(0.55, m.material.roughness); m.material.metalness = 0; m.material.envMapIntensity = 0.35;
      if (/_(knit|suede)$/.test(m.material.name)) {   // v2.25 fabric uppers: fully matte + a soft sheen, like the clothes
        m.material.roughness = 1; if (typeof charMatUpgrade === 'function') m.material = charMatUpgrade(m.material); }
      if (typeof charMeshAO === 'function') charMeshAO(m);   // (v2.21 baked AO)
      g.add(m);
    });
    home.parent.add(g); this.meshes[name] = g;
    return g;
  }
  updateTuck() {   // the clip plane follows the pelvis (tilts with lunges and dives)
    if (!this.tuckOn) return;
    const hp = this.b.hips.getWorldPosition(_v1), sp = this.b.spine.getWorldPosition(_v2), n = _v3.subVectors(sp, hp).normalize();
    this.tuckPlane.setFromNormalAndCoplanarPoint(n, _v4.copy(hp).addScaledVector(n, this.tuckOff * this.root.scale.x));
  }

  setLook(look) {
    this.look = look;
    const shoeName = OUTFIT_MESHES.shoes[look.shoes];
    if (EXTRA_SHOES[look.shoes] && !this.meshes[shoeName]) this.attachShoe(shoeName);   // (v2.9: bound on first use)
    const botName = OUTFIT_MESHES.bottom[look.bottom];
    if (EXTRA_BOTTOMS[look.bottom] && !this.meshes[botName]) this.attachBottom(botName);   // (v2.11)
    // (if shoes.glb / bottoms.glb couldn't load, wear the court shoes / shorts: the body has nothing under them)
    let lk = EXTRA_SHOES[look.shoes] && !this.meshes[shoeName] ? Object.assign({}, look, {shoes:'court'}) : look;
    if (EXTRA_BOTTOMS[look.bottom] && !this.meshes[botName]) lk = Object.assign({}, lk, {bottom:'shorts'});
    const show = new Set();
    for (const [slot, opts] of Object.entries(OUTFIT_MESHES)) {
      let want = lk[slot] in opts ? lk[slot] : Object.keys(opts)[OFF_BY_DEFAULT[slot] ? 1 : 0];
      // v2.3.2 a skort's flared skirt can't sit under a dress's skirt (it showed through as dark patches in almost every
      // animation): under a dress it is drawn as the tight shorts, same colour - hidden by the skirt either way
      if (slot === 'bottom' && want === 'skort' && look.top === 'dress') want = 'shorts';
      if (slot === 'hair' && HIDES_HAIR[look.headwear]) continue;
      if (opts[want]) show.add(opts[want]);
    }
    for (const n of new Set(Object.values(OUTFIT_MESHES).flatMap(o => Object.values(o)).filter(Boolean)))
      if (this.meshes[n]) this.meshes[n].visible = show.has(n);
    // backwards cap: the cap rotated 180 degrees about the head's vertical axis (bind space)
    const hat = this.meshes.Hat;
    if (hat && hat.isMesh && this.hatGeo) {
      if (look.headwear === 'backcap') {
        if (!AthleteRig.backGeo) {
          const gg = this.hatGeo.clone(); gg.translate(0, 0, 0.012); gg.rotateY(Math.PI); gg.translate(0, 0, -0.012);
          AthleteRig.backGeo = gg;
        }
        hat.geometry = AthleteRig.backGeo;
      } else hat.geometry = this.hatGeo;
    }
    const upper = look.shoeColor || '#f2f2f2', accent = look.shoeAccent || look.shirt;   // v2.9 every shoe part has its colour
    const colors = {Skin:look.skin, Hair:look.hairColor || '#2b1d14', Shirt:look.shirt, Shorts:look.shorts,
      Shoes:upper, Headwear:look.headColor, Socks:'#f4f4f4', ShoeSole:look.shoeSole || '#fafafa', Wristband:look.headColor,
      ShoeAccent:accent, ShoeLining:new THREE.Color(upper).multiplyScalar(0.3),
      TrimTop:trimColor(look.shirt), TrimBottom:trimColor(look.shorts),
      Lips:new THREE.Color(look.skin).lerp(new THREE.Color('#9e3f3a'), 0.38).multiplyScalar(0.92)};
    const bodyKey = look.body || 'athletic';
    this.model.traverse(o => {
      if (!o.isMesh) return;
      const c = colors[o.material.name.split('_')[0]];   // fabric materials are named e.g. Shirt_fleece
      if (c) o.material.color.set(c);
      if (o.morphTargetDictionary) {
        const on = {[bodyKey]:1, flat:FLATTENS_HAIR[look.headwear] ? 1 : 0, low:look.headwear === 'backcap' ? 1 : 0,
          over:(o.name.startsWith('Chain') && THICK_TOPS[look.top]) || (o.name.startsWith('Wristbands') && LONG_SLEEVES[look.top]) ? 1
            : o.name.startsWith('Chain') ? (look.top === 'tank' || look.top === 'dress' ? 0.3 : 1) : 0};   // v2.4.1: a chain sits ON a thin top too (it sank into the tee)
        for (const [k, i] of Object.entries(o.morphTargetDictionary)) o.morphTargetInfluences[i] = on[k] || 0;
      }
    });
    // v2.9 the runner's heel panel (Shirt_stripe, shared with the socks' stripe) takes the shoe accent; shoe finish;
    // the chosen top's design
    if (this.meshes.Shoes_runner) this.meshes.Shoes_runner.traverse(o => { if (o.isMesh && o.material.name === 'Shirt_stripe') o.material.color.set(accent); });
    const fin = look.shoeFinish || '';
    for (const sm of Object.values(OUTFIT_MESHES.shoes)) {
      const obj = this.meshes[sm]; if (!obj) continue;
      obj.traverse(o => {
        if (!o.isMesh) return;
        const n = o.material.name, body = /^(Shoes|ShoeAccent)/.test(n) || (sm === 'Shoes_runner' && n === 'Shirt_stripe'), lace = n.startsWith('Strings');
        const M = o.material, glowP = fin === 'glow' && (n.startsWith('ShoeAccent') || lace || (sm === 'Shoes_runner' && n === 'Shirt_stripe'));
        M.metalness = body && fin === 'metal' ? 0.85 : 0;
        M.roughness = body && fin === 'metal' ? 0.3 : body && fin === 'patent' ? 0.13 : 1;
        M.envMapIntensity = body && (fin === 'metal' || fin === 'patent') ? 1.3 : 0.35;
        if (lace) M.color.set(look.shoeLaces || '#f4f4f4');   // (only the shoes' laces: the hoodie's drawstrings are Strings too)
        M.emissive.set(glowP ? M.color : 0x000000); M.emissiveIntensity = glowP ? 0.75 : 1;
      });
    }
    const topMesh = this.meshes[OUTFIT_MESHES.top[look.top in OUTFIT_MESHES.top ? look.top : 'tee']];
    if (topMesh) topMesh.traverse(o => { if (o.isMesh && /^Shirt_/.test(o.material.name) && o.material.name !== 'Shirt_stripe') applyTopDesign(o, look); });
    // v2.10 designs on the bottoms and socks, and the procedural cosmetics
    if (typeof applyGarmentDesign === 'function') {
      const bm = this.meshes[OUTFIT_MESHES.bottom[look.bottom in OUTFIT_MESHES.bottom ? look.bottom : 'shorts']];
      if (bm) bm.traverse(o => { if (o.isMesh && /^Shorts/.test(o.material.name)) applyGarmentDesign(o, look.bottomDesign || '', look.bottomDesign2 || '', 'bottom'); });
      this.model.traverse(o => { if (o.isMesh && o.material.name === 'Socks_knit') applyGarmentDesign(o, look.sockDesign || '', look.sockDesign2 || '', 'socks'); });
      cosApply(this, look);
    }
    // physics: build sims for visible garments, hide the plain skinned copies they replace
    for (const [name, sims] of Object.entries(this.cloth)) for (const c of sims) { c.mesh.visible = false; c.src.visible = false; c.ready = false; }
    this.activeCloth = [];
    for (const name of show) {
      const obj = this.meshes[name]; if (!obj) continue;
      if (!this.cloth[name] && Cloth.enabled) {   // (v2.10 clothing physics removed: no sims are built)
        this.cloth[name] = [];
        if (!CLOTH_RIGID[name]) obj.traverse(o => { if (o.isSkinnedMesh) { const c = ClothSim.create(o, this.root, CLOTH_PRESET_OF[name]); if (c) { this.cloth[name].push(c); this.root.add(c.mesh); } } });
      }
      obj.visible = true;
      obj.traverse(o => { if (o.isSkinnedMesh) o.visible = true; });
      for (const c of this.cloth[name] || []) {
        c.src.visible = !Cloth.enabled; c.mesh.visible = Cloth.enabled; c.ready = false; this.activeCloth.push(c);
        // how far each garment may swing from the body: ribbed hems (sweater, hoodie) hug the hips instead of
        // hanging straight down like a skirt when the athlete leans into the ready stance; tops tuck into a skort
        c.setLeashScale(c.isTop && look.bottom === 'skort' && name !== 'Dress' ? 0.2 : (CLOTH_LEASH[name] ?? 1));
      }
    }
    if (this.crown) this.crown.visible = look.headwear === 'crown';   // v2.6 Pickle King crown
    // v2.3.2 a top tucked into a skort is clipped at the skort's waistband (see updateTuck)
    this.tuckOn = !!this.tuckPlane && look.bottom === 'skort' && look.top !== 'dress';
    const topName = OUTFIT_MESHES.top[look.top in OUTFIT_MESHES.top ? look.top : 'tee'];
    for (const n of Object.values(OUTFIT_MESHES.top)) {
      const obj = n && this.meshes[n]; if (!obj) continue;
      obj.traverse(o => { if (o.isMesh) { o.material.clippingPlanes = this.tuckOn && n === topName ? [this.tuckPlane] : null; o.material.needsUpdate = true; } });
    }
    if (this.tuckOn) this.updateTuck();
    // hide skin that the chosen long garments cover (prevents knees/elbows poking through on bends)
    const hideLegs = FULL_LEG[look.bottom] && this.meshes[OUTFIT_MESHES.bottom[look.bottom]] ? 1 : 0;
    const hideArms = (look.top === 'hoodie' || look.top === 'sweater' || look.top === 'long') ? 1 : 0;
    // v2.5.1: skin fully under the chosen top (bit per top in `_hide_top`, blender/top_hide.py) isn't drawn either -
    // the chest poked through tight tops as skin-coloured specks
    const hideTop = Math.max(0, Object.keys(OUTFIT_MESHES.top).indexOf(look.top in OUTFIT_MESHES.top ? look.top : 'tee'));
    this.model.traverse(o => {
      if (!o.isMesh || o.material.name !== 'Skin' || !o.geometry.attributes._hide_legs) return;
      const m = o.material;
      m.userData.hide = m.userData.hide || {uHideLegs:{value:0}, uHideArms:{value:0}, uHideTop:{value:-1}};
      m.userData.hide.uHideLegs.value = hideLegs; m.userData.hide.uHideArms.value = hideArms;
      m.userData.hide.uHideTop.value = o.geometry.attributes._hide_top ? hideTop : -1;
      if (!m.userData.hidePatched) {
        m.userData.hidePatched = true;
        m.onBeforeCompile = sh => {
          if (m.userData.charPatch) m.userData.charPatch(sh);   // (v2.21 the skin shading, charmat.js)
          Object.assign(sh.uniforms, m.userData.hide);
          const top = !!o.geometry.attributes._hide_top;   // (an older athlete.glb has no per-top mask)
          sh.vertexShader = 'attribute float _hide_legs; attribute float _hide_arms; uniform float uHideLegs; uniform float uHideArms; varying float vHide;\n' +
            (top ? 'attribute float _hide_top; uniform float uHideTop;\n' : '') +
            sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHide = _hide_legs * uHideLegs + _hide_arms * uHideArms;' +
              (top ? '\n if (uHideTop >= 0.0 && mod(floor((_hide_top + 0.5) / exp2(uHideTop)), 2.0) > 0.5) vHide = 1.0;' : ''));
          sh.fragmentShader = 'varying float vHide;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n if (vHide > 0.5) discard;');
        };
        m.customProgramCacheKey = () => 'skinhide' + (o.geometry.attributes._hide_top ? 't' : '') + (m.userData.charPatch ? charMatKey(m) : '');
        m.needsUpdate = true;
      }
    });
    const bt = look.body || 'athletic';
    this.capScale = {athletic:1, slim:0.88, strong:1.1, curvy:0.97}[bt] || 1;
    this.hipScale = bt === 'curvy' ? 1.08 : this.capScale;
  }

  // Collision capsules around the body (slightly inside the skin; the backstop handles detail)
  capsules() {
    const k = this.root.scale.x;   // capsules are in world units: follow the body scale
    const ws = n => this.b[n].getWorldScale(_v4).x;
    const b = this.b, w = n => b[n].getWorldPosition(new THREE.Vector3()), s = this.capScale * ws('chest'), hs = this.hipScale * ws('hips');
    const caps = [], up = new THREE.Vector3(0, 1, 0);
    const hips = w('hips'), neck = w('neck'), chest = w('chest');
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(b.chest.getWorldQuaternion(new THREE.Quaternion()));
    for (const sg of [1, -1]) {
      caps.push({a:hips.clone().addScaledVector(side, sg * 0.045 * hs).addScaledVector(up, 0.02), b:neck.clone().addScaledVector(side, sg * 0.05 * s).addScaledVector(up, -0.09), r:0.092 * s, soft:true});
    }
    caps.push({a:neck.clone(), b:neck.clone().addScaledVector(up, 0.08), r:0.045 * s});
    const hk = ws('head'), head = w('head').addScaledVector(up, 0.085 * hk); caps.push({a:head, b:head, r:0.1 * hk});
    if (this.look.top === 'hoodie') {   // the hood (down) behind the neck: hair rests on it instead of passing through
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(b.chest.getWorldQuaternion(new THREE.Quaternion()));
      const c0 = neck.clone().addScaledVector(back, 0.1 * k).addScaledVector(up, -0.03 * k);
      caps.push({a:c0.clone().addScaledVector(side, -0.08 * k), b:c0.clone().addScaledVector(side, 0.08 * k), r:0.07 * k, hairOnly:true});
    }
    for (const sd of ['R', 'L']) {
      const th = w('thigh.' + sd), kn = w('shin.' + sd);
      const lk = ws('thigh.' + sd) * this.hipScale, ak = ws('upperarm.' + sd) * this.capScale;
      caps.push({a:th, b:kn, r:0.066 * lk});
      // tops drape over whatever is on the legs: below the hip their hem sees a fatter thigh
      const pad = ({sweats:0.058, bball:0.05, joggers:0.036, shorts:0.026, skort:0}[this.look.bottom] || 0) * k;
      if (pad) caps.push({a:th.clone().lerp(kn, 0.35), b:kn, r:0.06 * lk, topPad:pad, topOnly:true});
      // v2.3.2 a dress's skirt hangs OVER the bottom: hips + upper thigh padded by that garment's bulk (the skort /
      // shorts showed through the skirt as dark patches in most animations)
      if (this.look.top === 'dress') {
        const dp = ({skort:0.075, shorts:0.04, bball:0.06, sweats:0.065, joggers:0.045}[this.look.bottom] || 0.04) * k;
        caps.push({a:th.clone().addScaledVector(up, 0.06 * k), b:th.clone().lerp(kn, 0.5), r:0.066 * lk, topPad:dp, topOnly:true});
      }
      caps.push({a:kn, b:kn, r:0.062 * lk});                                  // knee
      caps.push({a:w('shin.' + sd), b:w('foot.' + sd), r:0.045 * lk});
      caps.push({a:w('upperarm.' + sd), b:w('forearm.' + sd), r:0.043 * ak});
      caps.push({a:w('forearm.' + sd), b:w('hand.' + sd), r:0.034 * ak});
    }
    return caps;
  }

  updateCloth(dt) {
    this.updateTuck();
    if (!Cloth.enabled || !this.activeCloth || !this.activeCloth.length) return;
    const t0 = performance.now();
    this.model.updateMatrixWorld(true);
    const caps = this.capsules();
    for (const c of this.activeCloth) c.update(dt, caps);
    Cloth.frameMs += performance.now() - t0;
  }

  // --- helpers (world-space bone control)
  setWorldQuat(bone, qw) {
    bone.parent.getWorldQuaternion(_q3);
    bone.quaternion.copy(_q3.invert().multiply(qw));
    bone.updateMatrixWorld(true);
  }
  aim(bone, child, target) {
    const bp = bone.getWorldPosition(_v1), cp = child.getWorldPosition(_v2);
    const from = cp.sub(bp).normalize(), to = _v3.copy(target).sub(bp).normalize();
    if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
    _q1.setFromUnitVectors(from, to);
    bone.getWorldQuaternion(_q2).premultiply(_q1);
    this.setWorldQuat(bone, _q2);
  }
  twoBone(b1, b2, b3, l1, l2, target, pole) {
    const ks = this.root.scale.x; l1 *= ks; l2 *= ks;   // rest lengths were measured at scale 1
    const S = b1.getWorldPosition(new THREE.Vector3());
    const d = target.clone().sub(S); let dist = d.length();
    dist = clamp(dist, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4); d.normalize();
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const perp = pole.clone().sub(d.clone().multiplyScalar(pole.dot(d)));
    if (perp.lengthSq() < 1e-6) perp.set(0, -1, 0); perp.normalize();
    const E = S.clone().addScaledVector(d, a).addScaledVector(perp, h);
    const W = S.clone().addScaledVector(d, dist);
    this.aim(b1, b2, E);
    this.aim(b2, b3, W);
    return W;
  }
  rotWorld(bone, axis, ang) { bone.getWorldQuaternion(_q2); _q1.setFromAxisAngle(axis, ang); _q2.premultiply(_q1); this.setWorldQuat(bone, _q2); }

  // ---------- v1.2 arm IK. The old solver aimed each bone with the shortest rotation from wherever the clip left
  // it, so the upper arm / forearm roll was arbitrary and could flip ~180 degrees in one frame on fast swings.
  // Now the roll comes from the elbow's bend plane (the elbow is a hinge), the elbow is placed on its circle
  // to stay out of the torso, near the preferred pole and near last frame's choice, with little wrist twist;
  // the forearm takes half of the remaining twist (pronation) so the wrist never "candy-wraps".
  initArmIK() {
    this.arm = {};
    const X = new THREE.Vector3(1, 0, 0);   // the elbow hinge in the rest pose (clips bend forearms about X)
    for (const s of ['R', 'L']) {
      const u = this.b['upperarm.' + s], f = this.b['forearm.' + s], h = this.b['hand.' + s];
      const yU = f.position.clone().normalize(), yF = h.position.clone().normalize();
      const hU = X.clone().applyQuaternion(u.getWorldQuaternion(new THREE.Quaternion()).invert()); hU.addScaledVector(yU, -hU.dot(yU)).normalize();
      const hF = X.clone().applyQuaternion(f.getWorldQuaternion(new THREE.Quaternion()).invert()); hF.addScaledVector(yF, -hF.dot(yF)).normalize();
      this.arm[s] = {qLU:basisQ(hU, yU).invert(), qLF:basisQ(hF, yF).invert(), handQ:h.quaternion.clone(), perp:null, tw:0};
    }
    this.state.clrL = 0;
  }
  // Torso as an elliptic cylinder (spine -> neck) in the chest's frame; inside(p) < 1 = inside the body.
  torsoFrame() {
    const b = this.b, sp = b.spine.getWorldPosition(new THREE.Vector3()), up = b.neck.getWorldPosition(new THREE.Vector3()).sub(sp);
    const L = up.length(); up.normalize();
    const lat = b['upperarm.R'].getWorldPosition(new THREE.Vector3()).sub(b['upperarm.L'].getWorldPosition(_v1));
    lat.addScaledVector(up, -lat.dot(up)).normalize();
    const dep = new THREE.Vector3().crossVectors(lat, up), ws = b.chest.getWorldScale(_v1).x;
    const A = 0.17 * ws, B = 0.13 * ws, d = new THREE.Vector3();
    return {sp, up, lat, dep, A, B, inside(p) {
      d.copy(p).sub(sp); const y = d.dot(up);
      if (y < -0.08 * ws || y > L + 0.03 * ws) return 9;
      return Math.hypot(d.dot(lat) / A, d.dot(dep) / B);
    }};
  }
  // twist (radians, about axis) that takes orientation qNat to qTarget
  static twistAbout(qTarget, qNat, axis) {
    const dq = qTarget.clone().multiply(qNat.clone().invert());
    if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
    return 2 * Math.atan2(dq.x * axis.x + dq.y * axis.y + dq.z * axis.z, dq.w);
  }
  armIK(s, Wt, pole, dt, qHand, T) {
    const A = this.arm[s], ks = this.root.scale.x;
    const u = this.b['upperarm.' + s], f = this.b['forearm.' + s], h = this.b['hand.' + s];
    const l1 = this.len['arm1' + s] * ks, l2 = this.len['arm2' + s] * ks;
    const S = u.getWorldPosition(new THREE.Vector3()), d = Wt.clone().sub(S);
    // never fold the elbow tighter than half the reach (a jammed paddle path could pull the hand onto the shoulder)
    const dist = clamp(d.length(), Math.max(Math.abs(l1 - l2) + 1e-3, 0.5 * (l1 + l2)), l1 + l2 - 1e-4); d.normalize();
    // the arm swings at most ~1150 deg/s: a paddle path passing over the shoulder (jammed balls) reversed the
    // shoulder->hand direction in one frame. The hand lags the path for a frame or two instead.
    if (A.d) {
      const ang = A.d.angleTo(d), mx = dt > 0 ? dt * 20 : 0.15;
      if (ang > mx) {
        const ax = _v4.crossVectors(A.d, d); if (ax.lengthSq() < 1e-10) ax.set(0, 1, 0);
        d.copy(A.d).applyAxisAngle(ax.normalize(), mx);
      }
    }
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const W = S.clone().addScaledVector(d, dist);
    const e0 = pole.clone().addScaledVector(d, -pole.dot(d));
    if (e0.lengthSq() < 1e-6) e0.set(0, -1, 0).addScaledVector(d, d.y);
    e0.normalize();
    // last frame's elbow direction, carried along with the arm (parallel transport). Projecting it onto the new
    // perpendicular plane flipped it when the arm swung toward where the elbow had been.
    let prev = null;
    if (A.perp && A.d) {
      prev = A.perp.clone().applyQuaternion(_q2.setFromUnitVectors(A.d, d));
      prev.addScaledVector(d, -prev.dot(d)).normalize();
    }
    A.d = d.clone();
    let p;
    if (dt > 0 || !prev) {
      const e1 = new THREE.Vector3().crossVectors(d, e0), cand = new THREE.Vector3(), E = new THREE.Vector3(), M = new THREE.Vector3();
      let best = e0.clone(), bc = 1e9;
      for (let i = 0; i < 24; i++) {
        const ph = i * Math.PI / 12, c = Math.cos(ph);
        cand.copy(e0).multiplyScalar(c).addScaledVector(e1, Math.sin(ph));
        E.copy(S).addScaledVector(d, a).addScaledVector(cand, hh); M.copy(E).lerp(W, 0.5);
        let cost = 1 - c;
        if (T) cost += 8 * (Math.max(0, 1 - T.inside(E)) + Math.max(0, 1 - T.inside(M)));
        if (prev && prev.lengthSq() > 0.5) cost += 1.2 * (1 - cand.dot(prev));
        if (qHand) {
          const n = _v1.crossVectors(cand, d).normalize(), d2 = _v2.copy(W).sub(E).normalize();
          const qN = basisQ(n, d2).multiply(A.qLF).multiply(A.handQ);
          cost += 1.5 * Math.abs(AthleteRig.twistAbout(qHand, qN, d2)) / Math.PI;
        }
        if (cost < bc) { bc = cost; best.copy(cand); }
      }
      p = best;
      if (prev && prev.lengthSq() > 0.5 && dt > 0) {   // turn toward the new choice smoothly (no one-frame jumps)
        const ang = Math.acos(clamp(prev.dot(best), -1, 1)), ax = new THREE.Vector3().crossVectors(prev, best);
        if (ax.lengthSq() < 1e-8) ax.copy(d); ax.normalize();
        p = prev.clone().applyAxisAngle(ax, Math.min(ang * Math.min(1, dt * 14), dt * 10));   // v1.5.5: calmer elbow (was 20 rad/s)
      }
    } else p = prev;
    p.addScaledVector(d, -p.dot(d));
    if (p.lengthSq() < 1e-8) p.copy(e0);
    p.normalize(); A.perp = p.clone();
    const E = S.clone().addScaledVector(d, a).addScaledVector(p, hh);
    const n = new THREE.Vector3().crossVectors(p, d).normalize();      // elbow hinge axis
    this.setWorldQuat(u, basisQ(n, d).multiply(A.qLU));
    const d2 = W.clone().sub(E).normalize(), qF = basisQ(n, d2).multiply(A.qLF);
    if (qHand) {
      // the forearm rolls toward half the needed twist at a limited rate: when the twist wraps past +-180 deg
      // the roll target jumps, and the forearm now turns over smoothly instead of flipping in one frame
      const tw = AthleteRig.twistAbout(qHand, qF.clone().multiply(A.handQ), d2), goal = clamp(tw * 0.5, -1.5, 1.5);
      if (dt > 0) A.tw += clamp(goal - A.tw, -dt * 7, dt * 7);   // v1.5.5: calmer forearm roll (was 12 rad/s)
      qF.premultiply(_q1.setFromAxisAngle(d2, A.tw));
      this.setWorldQuat(f, qF);
      this.setWorldQuat(h, qHand);   // the hand stays exactly on the paddle (a capped wrist left it 60 deg off at contact)
    } else this.setWorldQuat(f, qF);
    return W;
  }
  // A clip-driven arm whose elbow / forearm passes through the torso (clip blends, leans): re-solve it with
  // the IK above toward the same hand position (pushed out of the body), faded in and out so it never pops.
  clearArm(s, pole, dt, T) {
    const st = this.state, key = 'clr' + s, b = this.b;
    const E = b['forearm.' + s].getWorldPosition(new THREE.Vector3()), Wr = b['hand.' + s].getWorldPosition(new THREE.Vector3());
    const v = Math.min(T.inside(E), T.inside(E.clone().lerp(Wr, 0.5)), T.inside(Wr));
    st[key] += ((v < 1.05 ? 1 : 0) - st[key]) * Math.min(1, dt * 16);
    if (st[key] < 0.01) { this.arm[s].perp = null; this.arm[s].d = null; return; }
    const vw = T.inside(Wr);
    if (vw < 1.1) {   // push the hand radially out of the body first
      const dd = Wr.clone().sub(T.sp), y = dd.dot(T.up), x = dd.dot(T.lat), z = dd.dot(T.dep), k = 1.1 / Math.max(0.2, vw);
      Wr.copy(T.sp).addScaledVector(T.up, y).addScaledVector(T.lat, x * k).addScaledVector(T.dep, z * k);
    }
    this.blendIK(s, st[key], () => this.armIK(s, Wr, pole, dt, null, T));
  }
  // run an arm IK solve, then mix it with the arm's incoming (clip) pose by weight w (no roll pops on / off)
  blendIK(s, w, solve) {
    const bs = ['upperarm.', 'forearm.', 'hand.'].map(n => this.b[n + s]), q0 = bs.map(b => b.quaternion.clone());
    solve();
    if (w < 0.999) { bs.forEach((b, i) => b.quaternion.copy(q0[i].slerp(b.quaternion, w))); bs[0].updateMatrixWorld(true); }
  }

  // a: athlete (sim), pose: paddle pose at render time, ball: render position, dt: frame dt
  // A rally just ended for this athlete: play a celebration or a disappointed reaction.
  react(kind) { this.state.react = kind; this.state.reactT = 0; }

  setW(name, w) { const a = this.act[name]; if (!a) return; a.enabled = w > 1e-3; a.setEffectiveWeight(w); }
  // The opponent just hit: a small split-step hop so the athlete is balanced for the reply.
  splitStep() { if (this.state.speed < 2.5) this.state.split = 0.34; }

  // Clips + layered variants (built once): '<swing>#up' = upper body only (spine, arms, head) so a swing can
  // play over running legs; '<loco>#legs' = root, hips and legs only.
  static clips() {
    if (AthleteRig._clips) return AthleteRig._clips;
    const UPPER = /^(spine|chest|neck|head|clavicle|upperarm|forearm|hand|grip)/;
    // scale tracks are constant 1 in every clip: drop them (they only cost time)
    const src = Models.core.athlete.animations.map(c => new THREE.AnimationClip(c.name, c.duration, c.tracks.filter(t => !/\.scale$/.test(t.name))));
    const out = src.slice();
    for (const c of src) {
      if (CLIP_CONTACT[c.name] != null) out.push(new THREE.AnimationClip(c.name + '#up', c.duration, c.tracks.filter(t => UPPER.test(t.name))));
      if (['ready', 'run', 'backpedal', 'shuffle'].includes(c.name)) out.push(new THREE.AnimationClip(c.name + '#legs', c.duration, c.tracks.filter(t => !UPPER.test(t.name))));
    }
    return (AthleteRig._clips = out);
  }

  // a: athlete (sim), pose: hitbox paddle pose at render time, ballPos: render ball, ctx: {state}
  // Returns the paddle pose to DRAW (equals the hitbox pose during play; follows the hand otherwise).
  update(a, pose, ballPos, dt, backhand, ctx) {
    const st = this.state, t = pose.t, body = bodyAt(a, t), state = (ctx && ctx.state) || 'rally';
    const fwd = new THREE.Vector3(0, 0, a.facing), right = new THREE.Vector3(-a.facing, 0, 0), up = new THREE.Vector3(0, 1, 0);
    this.root.position.set(body.x, body.y, body.z);   // (y: v2.17 flying)
    this.root.rotation.y = a.facing > 0 ? Math.PI : 0;
    const k = x => Math.min(1, dt * x);
    // ---------- v1.8.9 dive: the 'dive' / 'dive_l' clip plays on the dive's own timeline (push-off .. contact warped
    // like a swing, then slide, lie, get up); the body turns so its diving side faces along the dive
    if (a.dive) st.dv = a.dive;
    const dv = st.dv && t < st.dv.tDone + 0.25 ? st.dv : (st.dv = null);
    const wDive = dv ? smooth01((t - dv.ts) / 0.1) * (1 - smooth01((t - dv.tDone) / 0.3)) : 0;
    let diveT = 0;
    if (dv) {
      // v2.12 the clip's timeline through the dive's key moments (push-off, contact, landed, rise, done) on a smooth
      // monotone curve - it was straight segments, so the pace jumped at every phase. The fall (contact -> landed in the
      // clip) gets at least 0.24 s even when the slide is short: it snapped down in ~0.05 s.
      const tl = Math.min(Math.max(dv.tl, dv.tB + 0.24), dv.tu - 0.08);
      diveT = Math.min(1.5, monoCubic([dv.ts, dv.tB, tl, dv.tu, dv.tDone], [0, 0.3, 0.55, 1.0, 1.5], t));
      const sx = -a.facing * dv.side;   // world x of the diving side
      let yaw = Math.atan2(-dv.uz, dv.ux) - Math.atan2(0, sx);
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      const wy = smooth01((t - dv.ts) / 0.12) * (1 - smooth01((t - dv.tu) / Math.max(0.05, dv.tDone - dv.tu)));
      this.root.rotation.y += clamp(yaw, -1.1, 1.1) * wy * wDive;
    }
    this.root.scale.setScalar((this.look.height || 1) * this.styleScale);

    // ---------- locomotion blend from the athlete's real velocity (relative to where it faces)
    const vx = a.vel.x, vz = a.vel.z, sp = Math.hypot(vx, vz);
    st.speed += (sp - st.speed) * k(10);
    st.fwd += ((vx * fwd.x + vz * fwd.z) - st.fwd) * k(10); st.lat += ((vx * right.x + vz * right.z) - st.lat) * k(10);
    const moving = smooth01(st.speed / 1.6), dl = Math.hypot(st.fwd, st.lat) || 1;
    const df = st.fwd / dl, dlat = st.lat / dl;
    const wFwd = moving * Math.max(0, df) ** 2, wBack = moving * Math.max(0, -df) ** 2, wSide = moving * dlat * dlat;
    const gaitK = smooth01((st.speed - 1.5) / 1.3), crossK = smooth01((st.speed - 2.6) / 0.9);   // walk -> run, shuffle -> crossover
    const wRun = wFwd * gaitK, wWalk = wFwd * (1 - gaitK), wShuf = wSide * (1 - crossK), wCross = wSide * crossK;
    const crossName = st.lat >= 0 ? 'crossover' : 'crossover_l';
    const play = state === 'rally' || state === 'serving' || state === 'serve';
    const wBase = 1 - (wFwd + wBack + wSide);
    const sw = a.swing && !swingOver(a.swing, t) ? a.swing : null;

    // ---------- v1.9.0 turn and run: after more than a second of hard sideways running toward an incoming ball
    // (crossing the court for it) the athlete turns its hips and runs ('turn_*' -> 'side_run*'); when it stops or
    // changes direction it plants and squares up again ('plant_*'). Shorter moves keep the shuffle / crossover.
    // Judged from the movement itself, so it is the same for the local player, an online opponent and the AI.
    // v2.3.2: it needed a full second of sideways sprinting toward an incoming ball, which on a 6 m wide court almost
    // never happened (owner: "the running animations aren't loading"). Now: ~0.4 s of real sideways running at any
    // point while the ball is live; it stays on while the run continues (a little slower is fine).
    const live = Match.state === 'rally';
    const sideways = Math.abs(st.lat) > (st.srOn ? 1.3 : 1.7) && Math.abs(st.lat) > 1.2 * Math.abs(st.fwd);
    const wantSR = !sw && !dv && play && live && sideways, dirS = st.lat >= 0 ? 1 : -1;
    if (wantSR && dirS === st.srDir) st.srT = (st.srT || 0) + dt; else { st.srT = wantSR ? dt : 0; st.srDir = wantSR ? dirS : 0; }
    const srOn = (st.srOn && wantSR && dirS === st.srSide) || st.srT > SR_AFTER;
    if (srOn && !st.srOn) { st.srSide = st.srDir; st.turnT = 0; st.plantT = null; }
    if (!srOn && st.srOn) { st.turnT = null; st.plantT = sw || dv ? null : 0; st.plantSide = st.srSide; }
    st.srOn = srOn;
    st.wSR = (st.wSR || 0) + ((srOn ? 1 : 0) - (st.wSR || 0)) * k(srOn ? 7 : 9);
    let wTurn = 0, wPlant = 0;
    if (st.turnT != null) { st.turnT += dt; const u = st.turnT / 0.32; if (u < 1) wTurn = 0.85 * Math.sin(Math.PI * u); }
    if (st.plantT != null) { st.plantT += dt; const u = st.plantT / 0.42; if (u < 1) wPlant = 0.85 * Math.sin(Math.PI * u); else st.plantT = null; }
    if (sw || dv) { wTurn = 0; wPlant = 0; st.plantT = null; }
    const wSR = st.wSR * (sw || dv ? 0 : 1), srR = (st.srSide || 1) > 0;
    // a diagonal run: the turned body follows the actual direction (within ~35 degrees)
    if (wSR > 0.01 && st.speed > 1) {
      const hc = (st.srSide || 1) * 82 * Math.PI / 180, hx = fwd.x * Math.cos(hc) + right.x * Math.sin(hc), hz = fwd.z * Math.cos(hc) + right.z * Math.sin(hc);
      const ux = fwd.x * st.fwd + right.x * st.lat, uz = fwd.z * st.fwd + right.z * st.lat;
      let dy = Math.atan2(-uz, ux) - Math.atan2(-hz, hx); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.root.rotation.y += clamp(dy, -0.6, 0.6) * wSR;
    }

    // ---------- swing clip, time-locked to the hitbox contact
    // v1.9.0: a ground stroke started while running sideways (in the direction of the stroke) uses the stroke-on-
    // the-run clip, legs still striding; whether it connects or not
    if (sw && st.swT0 !== sw.t0) {
      st.swT0 = sw.t0;
      const base = swingClipName(a, sw), lat = st.lat;
      st.swRun = /^(forehand|backhand|lunge)/.test(base) && (st.wSR > 0.5 || (Math.abs(lat) > 2.0 && Math.abs(lat) > Math.abs(st.fwd))) &&
        (sw.side > 0 ? lat > 0 : lat < 0) ? (sw.side > 0 ? 'run_fh' : 'run_bh') : null;
    }
    const runSw = sw && st.swRun && this.act[st.swRun] ? st.swRun : null;
    let swMix = [], wSw = 0, swName = null;
    if (sw) {
      swMix = runSw ? [[runSw, 1]] : swingClipMix(sw).filter(([n]) => this.act[n]);
      if (!swMix.length) swMix = [[swingClipName(a, sw), 1]];
      swName = swMix[0][0];
      wSw = smooth01((t - sw.t0) / 0.1) * (1 - smooth01((t - (sw.tEnd + HIT_GRACE)) / RECOVER));
    }
    // ---------- reaction clip
    if (st.react) { st.reactT += dt; if (st.reactT > 2.1 || play && state !== 'serve' || (st.reactT > 0.5 && st.speed > 0.7)) st.react = null; }
    st.wReact += ((st.react ? 1 : 0) - st.wReact) * k(8);
    const loco0 = (1 - wSw) * (1 - st.wReact) * (1 - wDive), loco = loco0 * (1 - wTurn - wPlant);
    for (const n of Object.keys(this.act)) this.setW(n, 0);
    const serving = state === 'serve' && ctx && ctx.server === (a.idx ?? a.side);
    const baseName = serving && this.act.serve_wait ? 'serve_wait' : play ? 'ready' : 'idle';
    // (the turned run takes over the sideways share - and, once turned, the whole stride)
    const srW = wSR * (wSide + wRun + wWalk), keep = 1 - wSR;
    this.setW(baseName, wBase * loco); this.setW('run', wRun * keep * loco); this.setW('backpedal', wBack * loco); this.setW('shuffle', wShuf * keep * loco);
    this.setW('walk', wWalk * keep * loco); this.setW(crossName, wCross * keep * loco);
    this.setW(srR ? 'side_run' : 'side_run_l', srW * loco);
    if (wTurn > 0) this.setW(srR ? 'turn_r' : 'turn_l', wTurn * loco0);
    if (wPlant > 0) this.setW((st.plantSide || 1) > 0 ? 'plant_r' : 'plant_l', wPlant * loco0);
    // swinging on the move: the stroke drives the upper body while the legs keep running (a stroke on the run has
    // its own legs)
    const mv = sw && !runSw ? smooth01((st.speed - 0.6) / 1.8) : 0;
    for (const [n, w] of swMix) { this.setW(n, wSw * w * (1 - mv) * (1 - wDive)); this.setW(n + '#up', wSw * w * mv * (1 - wDive)); }
    if (dv) { const dn = dv.side > 0 ? 'dive' : 'dive_l'; if (this.act[dn]) { this.setW(dn, wDive); this.act[dn].time = Math.min(diveT, this.act[dn].getClip().duration - 1e-3); } }
    if (mv > 0) {
      const wl = wSw * mv * (1 - st.wReact) * (1 - wDive);
      this.setW('ready#legs', wl * wBase); this.setW('run#legs', wl * (wRun + wWalk)); this.setW('backpedal#legs', wl * wBack); this.setW('shuffle#legs', wl * wSide);
    }
    if (st.reactName && st.reactName !== st.react) this.setW(st.reactName, 0);
    if (st.react) st.reactName = st.react;
    if (st.reactName) this.setW(st.reactName, st.wReact * (1 - wDive));
    // times
    const dur = n => this.act[n] ? this.act[n].getClip().duration : 1;
    this.locoT.idle += dt; this.locoT.ready += dt;
    this.locoT.run += dt * st.speed / 2.6 * dur('run');           // one run cycle = 2.6 m
    this.locoT.backpedal += dt * st.speed / 1.5 * dur('backpedal');
    this.locoT.shuffle += dt * st.speed / 1.3 * dur('shuffle');
    this.locoT.walk = (this.locoT.walk || 0) + dt * st.speed / 1.45 * dur('walk');     // one walk cycle = 1.45 m
    this.locoT.crossover = (this.locoT.crossover || 0) + dt * st.speed / 2.2 * dur('crossover');
    this.locoT.crossover_l = this.locoT.crossover; this.locoT.serve_wait = this.locoT.idle;
    this.locoT.side_run = (this.locoT.side_run || 0) + dt * st.speed / 2.6 * dur('side_run'); this.locoT.side_run_l = this.locoT.side_run;
    if (st.turnT != null && st.turnT < dt * 1.5) {   // in phase: the turn clip ends on the run cycle's first frame
      const D = dur('side_run'), ph = (0.32 - st.turnT) * st.speed / 2.6 * D;
      this.locoT.side_run = this.locoT.side_run_l = ((D - ph) % D + D) % D;
    }
    for (const n of ['turn_r', 'turn_l']) if (this.act[n] && st.turnT != null) this.act[n].time = Math.min(st.turnT, dur(n) - 1e-3);
    for (const n of ['plant_r', 'plant_l']) if (this.act[n] && st.plantT != null) this.act[n].time = Math.min(st.plantT, dur(n) - 1e-3);
    for (const n of ['idle', 'ready', 'run', 'backpedal', 'shuffle', 'walk', 'crossover', 'crossover_l', 'serve_wait', 'side_run', 'side_run_l']) if (this.act[n]) {
      this.act[n].time = this.locoT[n] % dur(n);
      if (this.act[n + '#legs']) this.act[n + '#legs'].time = this.act[n].time;
    }
    // time-warp: the wind-up stretches/compresses to the fitted swing, so the clip's contact frame lands
    // exactly when the paddle meets the ball; after contact the follow-through plays at normal speed
    for (const [n] of swMix) {
      if (!this.act[n]) continue;
      const ct = CLIP_CONTACT[n] || 0.27, pre = Math.max(0.05, sw.tc - sw.t0);
      const ctT = t < sw.tc ? ct * clamp((t - sw.t0) / pre, 0, 1) : ct + (t - sw.tc);
      this.act[n].time = clamp(ctT, 0, dur(n) - 1e-3);
      if (this.act[n + '#up']) this.act[n + '#up'].time = this.act[n].time;
    }
    if (st.reactName && this.act[st.reactName]) this.act[st.reactName].time = Math.min(st.reactT, dur(st.reactName) - 1e-3);
    const B = this.animBones;
    for (let i = 0; i < B.length; i++) { B[i].position.copy(this.animP[i]); B[i].quaternion.copy(this.animQ[i]); }
    this.mixer.update(0);
    for (let i = 0; i < B.length; i++) { this.animP[i].copy(B[i].position); this.animQ[i].copy(B[i].quaternion); }
    this.model.updateMatrixWorld(true);
    // v1.8.9: a diving body never sinks into the court (the clips are grounded for the standard body; body
    // types differ a little): lift the root by however far the lowest joint + its flesh is under
    if (wDive > 0.01) {
      const ks = this.root.scale.x; let lo = 9;
      for (const [n, r] of DIVE_FLESH) { const b = this.b[n]; if (b) lo = Math.min(lo, b.getWorldPosition(_v4).y - r * ks); }
      // (v2.12 eased: the lift follows at once when a joint goes under, and lets go smoothly - it popped)
      const need = Math.max(0, -lo) * wDive; st.diveLift = need > (st.diveLift || 0) ? need : (st.diveLift || 0) + (need - (st.diveLift || 0)) * Math.min(1, dt * 8);
      if (st.diveLift > 1e-4) { this.root.position.y += st.diveLift; this.model.updateMatrixWorld(true); }
    } else st.diveLift = 0;

    // ---------- weight: lean into acceleration, back when braking, bank into turns (smoothed)
    if (dt > 0) {
      const ax = (vx - (st.pvx ?? vx)) / dt, az = (vz - (st.pvz ?? vz)) / dt; st.pvx = vx; st.pvz = vz;
      const aF = ax * fwd.x + az * fwd.z, aL = ax * right.x + az * right.z;
      st.leanF += (clamp(aF * 0.011, -0.2, 0.22) - (st.leanF || 0)) * k(7); st.leanL += (clamp(aL * 0.009, -0.16, 0.16) - (st.leanL || 0)) * k(7);
    }
    st.leanF = st.leanF || 0; st.leanL = st.leanL || 0;
    if (Math.abs(st.leanF) + Math.abs(st.leanL) > 0.004 && wSw < 0.9 && wDive < 0.02) {
      const kk = 1 - wSw;   // a swing owns the torso
      this.rotWorld(this.b.spine, right, -st.leanF * kk); this.rotWorld(this.b.spine, fwd, st.leanL * kk);
      this.model.updateMatrixWorld(true);
    }

    // ---------- feet: remember where the clip planted them (for the crouch fix below)
    const feet = {};
    for (const s of ['R', 'L']) { const f = this.b['foot.' + s].getWorldPosition(new THREE.Vector3()); f.y = Math.max(f.y, 0.085 * this.root.scale.x); feet[s] = f; }

    // ---------- the paddle to draw: the hitbox pose whenever it can hit (swinging, and standing ready);
    // while sprinting with no swing it follows the hand, so the arms pump naturally. A new swing pulls it
    // back onto the hitbox well before contact (fully there 60% of the way into the wind-up).
    const runK = sw ? 0 : smooth01((st.speed - 1.8) / 1.6);
    // (a dive: the paddle leaves the hitbox once the stroke is over and stays in the hand on the way down and up)
    const diving = dv && wDive > 0.02 && !(sw && t <= sw.tEnd + HIT_GRACE);
    st.ik += ((diving ? 0 : sw ? 1 : play ? 1 - 0.85 * runK : 0) - st.ik) * k(diving ? 8 : sw ? 22 : 6);
    if (sw && !diving) st.ik = Math.max(st.ik, smooth01((t - sw.t0) / Math.max(0.04, (sw.tc - sw.t0) * 0.6)));
    // v1.5.5: backhands use the paddle's other face by turning the TARGET half a turn about the handle (the paddle is
    // symmetric), so paddle and hand roll over together during the wind-up (forearm rotation). The grip itself never
    // turns any more: the hand used to spin 180 degrees around the handle (up to 42 deg/frame) on every backhand.
    if (backhand) pose = flipAboutTip(pose);
    st.gripRot = 0;
    const bh = false;
    const handPose = this.handPaddlePose(a.dims, st.gripRot * st.ik);
    let vis = st.ik > 0.999 ? pose : st.ik < 0.001 ? handPose : blendPose(handPose, pose, st.ik, V3(body.x, 0, body.z), fwdOf(a), rightOf(a));
    // v1.2: the drawn paddle turns at most ~1700 deg/s. A quick wind-up asked it to spin 70-80 degrees in one
    // frame (and the wrist with it). Visual only; the hitbox path turns slowly, so it is matched again by contact.
    const qv = new THREE.Quaternion().setFromRotationMatrix(_m1.makeBasis(_v1.set(vis.xa.x, vis.xa.y, vis.xa.z), _v2.set(vis.tip.x, vis.tip.y, vis.tip.z), _v3.set(vis.n.x, vis.n.y, vis.n.z)));
    const visRate = 24;   // v1.5.5: was 30; 24 keeps the paddle within ~3 degrees of the hitbox at contact
    if (st.visQ && dt > 0 && st.visQ.angleTo(qv) > dt * visRate) {
      st.visQ.rotateTowards(qv, dt * visRate);
      const xa = _v1.set(1, 0, 0).applyQuaternion(st.visQ), tp = _v2.set(0, 1, 0).applyQuaternion(st.visQ), nn = _v3.set(0, 0, 1).applyQuaternion(st.visQ);
      vis = {P:vis.P, xa:V3(xa.x, xa.y, xa.z), tip:V3(tp.x, tp.y, tp.z), n:V3(nn.x, nn.y, nn.z)};
    } else st.visQ = qv;
    vis.t = t;

    // ---------- crouch for low balls (feet stay planted via leg IK)
    const lowBall = sw ? clamp((0.8 * BODY_S - sw.C.y) / 0.5, 0, 1) * wSw : 0;
    // split step: a 4 cm hop (feet leave the court) then a quick knee-bend on landing
    let hop = 0, land = 0;
    if (st.split > 0) {
      st.split -= dt; const u = 1 - st.split / 0.34;
      if (sw || !play || dv) st.split = 0;
      else if (u < 0.45) hop = 0.04 * Math.sin(Math.PI * u / 0.45) * this.root.scale.x;
      else land = 0.05 * Math.sin(Math.PI * (u - 0.45) / 0.55);
    }
    st.reachLow = st.reachLow || 0;
    st.crouch += (Math.max(lowBall * 0.12, clamp((0.6 - vis.P.y) / 0.4, 0, 1) * 0.1 * st.ik, st.reachLow) * (1 - wDive) - st.crouch) * k(10);
    if (hop > 0) { const hips = this.b.hips, hw = hips.getWorldPosition(new THREE.Vector3()); hw.y += hop; hips.parent.worldToLocal(hw); hips.position.copy(hw); this.model.updateMatrixWorld(true); }
    else if (st.crouch + land > 0.004) {
      const hips = this.b.hips, hw = hips.getWorldPosition(new THREE.Vector3()); hw.y -= st.crouch + land;
      hips.parent.worldToLocal(hw); hips.position.copy(hw); this.model.updateMatrixWorld(true);
      for (const [s, sg] of [['R', 1], ['L', -1]]) {
        const poleK = fwd.clone().addScaledVector(right, sg * 0.15).addScaledVector(up, 0.2);
        const fq = this.b['foot.' + s].getWorldQuaternion(new THREE.Quaternion());
        this.twoBone(this.b['thigh.' + s], this.b['shin.' + s], this.b['foot.' + s], this.len['leg1' + s], this.len['leg2' + s], feet[s], poleK);
        this.setWorldQuat(this.b['foot.' + s], fq);
      }
    }

    // ---------- right arm: grip bone onto the paddle handle. If the arm (+ spine lean) can't get there, the whole
    // body lunges / hops toward the paddle (and bends lower next frame for a low one), then solves again.
    let W = this.solveGrip(vis, a.dims, bh, dt, fwd, right, up, true);
    const gap = W.clone().sub(this.b['hand.R'].getWorldPosition(new THREE.Vector3()));
    let lowNeed = 0;
    const need = new THREE.Vector3();
    if (gap.lengthSq() > 0.012 * 0.012 && st.ik > 0.05) {
      const h = new THREE.Vector3(gap.x, 0, gap.z), hl = h.length(), maxH = 0.6 * this.styleScale / 0.92;
      if (hl > maxH) h.multiplyScalar(maxH / hl);
      need.copy(h);
      if (gap.y > 0) need.y = Math.min(gap.y, 0.3);
      else lowNeed = Math.min(-gap.y, 0.3);
    }
    // a paddle path that runs into the chest (contact tight to the body): the body makes room instead
    // (or forces the elbow into it: tight backhands / dinks where no elbow position clears the chest)
    const T0 = this.torsoFrame(), Eb = this.b['forearm.R'].getWorldPosition(new THREE.Vector3());
    const vin = Math.min(T0.inside(W), T0.inside(Eb) + 0.15, T0.inside(Eb.lerp(W, 0.5)) + 0.1);
    if (vin < 1 && st.ik > 0.05) {
      const away = T0.sp.clone().sub(W); away.y = 0;
      if (away.lengthSq() > 1e-6) need.addScaledVector(away.normalize(), (1 - vin) * T0.A);
    }
    // v1.2: the lunge is a critically damped spring (it used to be recomputed from scratch every frame, so the
    // whole body could jump 30-40 cm in one frame when the paddle went out of reach)
    st.lunge = st.lunge || new THREE.Vector3(); st.lungeV = st.lungeV || new THREE.Vector3();
    if (dt > 0) {
      const h = Math.min(dt, 0.1), w0 = 28, ex = Math.exp(-w0 * h);   // exact critically damped step
      const e = st.lunge.clone().sub(need), j = st.lungeV.clone().addScaledVector(e, w0).multiplyScalar(h);
      st.lunge.copy(need).add(e.add(j).multiplyScalar(ex));
      st.lungeV.addScaledVector(j, -w0).multiplyScalar(ex);
      if (st.lungeV.length() > 5) st.lungeV.setLength(5);
    }
    if (st.lunge.lengthSq() > 1e-8) {
      this.root.position.add(st.lunge);
      this.model.updateMatrixWorld(true);
      W = this.solveGrip(vis, a.dims, bh, 0, fwd, right, up, false);
    }
    st.reachLow += (lowNeed - st.reachLow) * k(12);
    // the paddle is DRAWN where the hand really holds it, so it can never float free of the hand
    const drawn = this.handPaddlePose(a.dims, 0); drawn.t = t;

    // ---------- left arm: second hand on the paddle in the ready stance
    st.ballHand = (st.ballHand || 0) + ((serving && !sw ? 1 : 0) - (st.ballHand || 0)) * k(10);
    const wL = play && !sw && !serving ? wBase * (1 - st.wReact) * (1 - wDive) : 0;
    st.leftIK += (wL - st.leftIK) * k(8);
    if (st.ballHand > 0.02) {   // palm under the ball until the drop
      const tgt = new THREE.Vector3(ballPos.x, ballPos.y - 0.055 * this.root.scale.x, ballPos.z);
      const poleB = right.clone().multiplyScalar(-0.7).addScaledVector(up, -1).addScaledVector(fwd, -0.2);
      this.blendIK('L', st.ballHand, () => this.armIK('L', tgt, poleB, dt, null, this.torsoFrame()));
    }
    if (st.leftIK > 0.02) {
      const tip = new THREE.Vector3(drawn.tip.x, drawn.tip.y, drawn.tip.z), n = new THREE.Vector3(drawn.n.x, drawn.n.y, drawn.n.z);
      // v1.8.5: the support hand lies flat on the BACK of the face (the side toward the body), over its wide middle
      // part, so from the front it is hidden behind the paddle - at the narrow throat its fingertips poked out round
      // the edges as loose dots
      const hs_ = this.b['hand.L'].getWorldScale(_v4).x;
      // (which face is the back is chosen relative to the body: the face normal flips on backhands)
      const nf = n.dot(fwd);
      if (st.leftSide == null || Math.abs(nf) > 0.35) st.leftSide = nf >= 0 ? 1 : -1;   // (hysteresis: the face passes edge-on)
      const nb = n.clone().multiplyScalar(st.leftSide);
      // the hand's palm (or its back, if that is nearer) turned flat onto the face with the smallest turn from where
      // the clip has it (never more than 90 deg, so it can't spin round)
      const qClip = this.b['hand.L'].getWorldQuaternion(new THREE.Quaternion());
      const pN = this.lhPalmRest.clone().applyQuaternion(qClip.clone().multiply(this.lhRestQ.clone().invert()));
      const dp = pN.dot(nb);
      if (st.leftPalmSgn == null || Math.abs(dp) > 0.35) st.leftPalmSgn = dp >= 0 ? 1 : -1;
      const pT = nb.clone().multiplyScalar(st.leftPalmSgn);
      const qT = new THREE.Quaternion().setFromUnitVectors(pN.normalize(), pT).multiply(qClip);
      st.leftQ = st.leftQ ? st.leftQ.slerp(qT, k(12)) : qT.clone();
      const qL = st.leftQ;
      // wrist placed so the middle of the hand sits on the lower-middle of the face, just behind it
      const rel_ = qL.clone().multiply(this.lhRestQ.clone().invert());
      const fN = this.lhFingerRest.clone().applyQuaternion(rel_).normalize();
      const Cc = new THREE.Vector3(drawn.P.x, drawn.P.y, drawn.P.z).addScaledVector(tip, -(a.dims.b * 0.3));
      let tgt = Cc.addScaledVector(fN, -0.083 * hs_).addScaledVector(nb, -0.038 * hs_);
      // once a swing starts the free hand lets go where it was (body-relative) instead of chasing the face
      // as the paddle sweeps past the left shoulder (that flipped the left arm)
      if (sw) { if (!st.leftRel) st.leftRel = tgt.clone().sub(this.root.position); tgt = st.leftRel.clone().add(this.root.position); }
      else st.leftRel = null;
      // (eased, body-relative: when a swing ends the target jumps from where the hand let go back onto the paddle,
      // and a jump flipped the elbow over)
      const relT = tgt.clone().sub(this.root.position);
      st.leftTgt = st.leftTgt ? st.leftTgt.lerp(relT, k(10)) : relT;
      tgt = st.leftTgt.clone().add(this.root.position);
      const poleL = right.clone().multiplyScalar(-0.6).addScaledVector(up, -1).addScaledVector(fwd, -0.4);
      this.blendIK('L', st.leftIK, () => this.armIK('L', tgt, poleL, dt, qL, this.torsoFrame()));
      // ... and the hand's own turn is blended in world space between two steady ends (the clip's hand and the
      // paddle-aligned one, < 90 deg apart): blending it relative to the moving forearm flipped it round mid-blend
      // (eased over a few frames: the clip itself can switch abruptly when a swing ends)
      const qOut = qClip.clone().slerp(qL, st.leftIK);
      st.leftOut = st.leftOut ? st.leftOut.slerp(qOut, k(22)) : qOut;
      this.setWorldQuat(this.b['hand.L'], st.leftOut);
    }
    if (st.leftIK <= 0.02) { st.leftOut = null; st.leftTgt = null; }
    if (st.ballHand <= 0.02 && st.leftIK <= 0.02) {   // clip-driven free arm: keep it out of the chest
      const poleC = right.clone().multiplyScalar(-1).addScaledVector(up, -0.6).addScaledVector(fwd, -0.2);
      this.clearArm('L', poleC, dt, this.torsoFrame());
    } else { st.clrL = 0; }

    // ---------- head tracks the ball (less while reacting)
    const head = this.b.head, hp = head.getWorldPosition(new THREE.Vector3());
    const hq = head.getWorldQuaternion(new THREE.Quaternion());
    const hf = new THREE.Vector3(0, 0, 1).applyQuaternion(hq); hf.y = 0; hf.normalize();       // head forward (model faces -Z: bone frame differs, use body)
    const tb = new THREE.Vector3(ballPos.x, ballPos.y, ballPos.z).sub(hp);
    const yawT = clamp(Math.atan2(tb.dot(right), Math.max(0.1, tb.dot(fwd))), -1.0, 1.0) * (1 - st.wReact) * (play ? 1 : 0.3) * (1 - wDive) * (1 - 0.6 * wSR);
    const pitchT = clamp(Math.atan2(tb.y, Math.hypot(tb.x, tb.z)), -0.45, 0.4) * (1 - st.wReact) * (play ? 1 : 0.3) * (1 - wDive);
    st.headYaw += (yawT - st.headYaw) * k(10); st.headPitch += (pitchT - st.headPitch) * k(10);
    this.rotWorld(head, up, -st.headYaw * 0.6);
    this.rotWorld(head, right, st.headPitch * 0.45);

    if (this.custom) {   // v2.2 imported model: the rig keeps running hidden underneath (custom_model.js)
      this.model.visible = false;
      for (const sims of Object.values(this.cloth)) for (const c of sims) c.mesh.visible = false;
      cmStep(this.custom, state === 'menu' ? 0 : Math.hypot(a.vel.x, a.vel.z), dt);
      return drawn;
    }
    this.updateCloth(dt);
    return drawn;
  }

  // Paddle pose implied by where the hand holds it (used outside rallies so the paddle follows the animation).
  handPaddlePose(d, rot) {   // rot: the backhand turn of the hand around the handle (undone so the face matches)
    const qg = this.b['grip.R'].getWorldQuaternion(new THREE.Quaternion());
    const qp = qg.multiply(this.gripCorr.clone().invert());
    if (rot) qp.multiply(_q1.setFromAxisAngle(_v4.set(0, 1, 0), -rot));
    const xa = new THREE.Vector3(1, 0, 0).applyQuaternion(qp), tip = new THREE.Vector3(0, 1, 0).applyQuaternion(qp), n = new THREE.Vector3(0, 0, 1).applyQuaternion(qp);
    const G = this.b['grip.R'].getWorldPosition(new THREE.Vector3());
    const P = G.addScaledVector(tip, d.b + d.handle * GRIP_AT);
    return {P:V3(P.x, P.y, P.z), xa:V3(xa.x, xa.y, xa.z), tip:V3(tip.x, tip.y, tip.z), n:V3(n.x, n.y, n.z)};
  }

  solveGrip(vis, d, backhand, dt, fwd, right, up, lean) {
    const st = this.state;
    const xa = new THREE.Vector3(vis.xa.x, vis.xa.y, vis.xa.z), tip = new THREE.Vector3(vis.tip.x, vis.tip.y, vis.tip.z), n = new THREE.Vector3(vis.n.x, vis.n.y, vis.n.z);
    // backhands use the other face: the hand turns smoothly around the handle (the paddle is symmetric)
    st.gripRot = 0;   // (backhands flip the target frame instead: see update())
    const qp = new THREE.Quaternion().setFromRotationMatrix(_m1.makeBasis(xa, tip, n));
    qp.multiply(_q1.setFromAxisAngle(_v4.set(0, 1, 0), st.gripRot * st.ik));
    const qGrip = qp.multiply(this.gripCorr);
    const qHand = qGrip.clone().multiply(this.gripLocalQ.clone().invert());
    const G = new THREE.Vector3(vis.P.x, vis.P.y, vis.P.z).addScaledVector(tip, -(d.b + d.handle * GRIP_AT));
    const W = G.clone().sub(this.gripLocalP.clone().multiplyScalar(this.b['hand.R'].getWorldScale(_v4).x).applyQuaternion(qHand));
    const sh = this.b['upperarm.R'].getWorldPosition(new THREE.Vector3());
    const deficit = W.distanceTo(sh) - (this.len.arm1R + this.len.arm2R) * this.root.scale.x;
    if (lean) {   // lean toward a far paddle so the hand still reaches it (v1.2: eased, it used to snap)
      // smoothed as a rotation VECTOR: easing only the amount let the axis flip (forward -> backward lean in
      // one frame when the paddle swung from in front to behind the athlete)
      const axis = new THREE.Vector3().subVectors(W, sh).cross(up).normalize().negate();
      const tgt = axis.lengthSq() > 0 ? axis.multiplyScalar(deficit > 0 ? Math.min(0.9, deficit / 0.5) : 0) : axis;
      st.leanVec = st.leanVec || new THREE.Vector3();
      st.leanVec.lerp(tgt, Math.min(1, dt * 12));
      st.reachLean = st.leanVec.length();
      if (st.reachLean > 0.003) this.rotWorld(this.b.spine, axis.copy(st.leanVec).divideScalar(st.reachLean), st.reachLean);
    }
    // preferred elbow direction: down/out/back for forehands, in front of the chest for backhands, out to
    // the side when the hand is above the shoulder (overheads, high volleys)
    const ks = this.root.scale.x, chestP = this.b.chest.getWorldPosition(new THREE.Vector3());
    const bh = smooth01((0.05 - W.clone().sub(chestP).dot(right) / ks) / 0.25), hi = smooth01((W.y - sh.y) / ks / 0.25);
    const poleR = right.clone().multiplyScalar(0.6).addScaledVector(up, -1).addScaledVector(fwd, -0.4)
      .lerp(right.clone().multiplyScalar(0.35).addScaledVector(up, -0.5).addScaledVector(fwd, 0.6), bh)
      .lerp(right.clone().addScaledVector(up, -0.15).addScaledVector(fwd, 0.15), hi);
    return this.armIK('R', W, poleR, dt, qHand, this.torsoFrame());
  }
  rootRestFootQ(s) {
    if (!this._footQ) {
      this._footQ = {};
      const m = THREE.SkeletonUtils.clone(Models.core.athlete.scene); m.updateMatrixWorld(true);
      for (const k of ['R', 'L']) this._footQ[k] = m.getObjectByName(bn('foot.' + k)).getWorldQuaternion(new THREE.Quaternion());
    }
    return this._footQ[s];
  }
}

// ---------------------------------------------------------------- court
function makeCourtModel(themeInner, themeOuter) {
  const g = Models.court.scene.clone(true);
  const inner = new THREE.Color(themeInner), kitchen = new THREE.Color(themeInner).offsetHSL(0, 0, 0.08), outer = new THREE.Color(themeOuter);
  g.traverse(o => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    const nm = o.material.name;
    o.material = o.material.clone();
    if (nm === 'CourtSurface') {
      const m = o.material;
      m.map.colorSpace = THREE.NoColorSpace; m.map.needsUpdate = true; m.map.anisotropy = 8;
      m.color.set(0xffffff);
      // v1.5.8: line paint is a soft off-white (~0.66 linear albedo; it was ~0.92, brighter than real court paint)
      // and matte, so sunny maps no longer blow the lines out into glowing bloom stripes
      const U = {uMain:{value:inner}, uKitchen:{value:kitchen}, uLine:{value:new THREE.Color(0xd9d9d3)}};
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.fragmentShader = 'uniform vec3 uMain; uniform vec3 uKitchen; uniform vec3 uLine;\n' + sh.fragmentShader.replace('#include <map_fragment>',
          `float lineMask = 0.0;
          #ifdef USE_MAP
            vec4 mk = texture2D( map, vMapUv );
            vec3 zone = mix( uMain, uKitchen, mk.b );
            vec3 paint = mix( zone * ( 0.5 + 0.55 * mk.r ), uLine * ( 0.86 + 0.1 * mk.r ), mk.g );
            diffuseColor.rgb *= paint;
            lineMask = mk.g;
          #endif`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, max( roughnessFactor, 0.9 ), lineMask );');
      };
      m.customProgramCacheKey = () => 'courtmask2';
    } else if (nm === 'Apron') o.material.color.copy(outer);
    else if (nm === 'NetCord') {   // woven-mesh texture with alpha (one surface), no solid shadow
      // v2.15.4: a cut-out (alpha test + alpha-to-coverage on the 4x MSAA match buffer) instead of a blended
      // transparent surface. Blended, it was sorted against the trail / particles / smoke behind and in front of it,
      // and the see-through holes came out as black blocks on some GPUs (owner's screenshot).
      Object.assign(o.material, {side:THREE.DoubleSide, transparent:false, depthWrite:true, alphaTest:0.35, alphaToCoverage:true});
      if (o.material.map) { o.material.map.anisotropy = 8; o.material.map.wrapS = o.material.map.wrapT = THREE.RepeatWrapping; }
      o.castShadow = false; o.renderOrder = 0;
    }
    else if (nm === 'NetTape' || nm === 'NetPost' || nm === 'PostCap') o.castShadow = true;
  });
  return g;
}

function makeBallModel(color, skin) {
  const src = Models.core.ball.scene.getObjectByName('ball') || Models.core.ball.scene;
  const b = src.clone(true); b.position.set(0, 0, 0);
  skin = skin === undefined ? (typeof S !== 'undefined' ? S.ballSkin || '' : '') : skin;
  b.traverse(o => { if (o.isMesh) { o.castShadow = true; o.material = o.material.clone(); o.material.color.set(color); if (skin) applyBallSkin(o.material, skin, color); } });
  return b;
}
// v2.10 ball skins (S.ballSkin, local like the ball colour): a shader pattern from the object-space direction
const BALL_SKINS = [['', 'Classic'], ['twotone', 'Two-tone'], ['stripe', 'Racing stripe'], ['swirl', 'Swirl'], ['rainbow', 'Rainbow'], ['glow', 'Glow'], ['galaxy', 'Galaxy'],
  ['checker', 'Checker'], ['lava', 'Lava']];   // (v2.25 shop items)
function applyBallSkin(m, skin, color) {
  const id = BALL_SKINS.findIndex(x => x[0] === skin); if (id <= 0) return;
  const c2 = new THREE.Color(color).getHSL({}).l > 0.6 ? new THREE.Color(color).offsetHSL(0.5, 0, -0.25) : new THREE.Color('#ffffff');
  m.onBeforeCompile = sh => {
    sh.uniforms.uBS = {value:id}; sh.uniforms.uB2 = {value:c2};
    sh.vertexShader = 'varying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBP = position;');
    sh.fragmentShader = 'uniform int uBS; uniform vec3 uB2; varying vec3 vBP;\n' + sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      { vec3 d = normalize(vBP); float a = atan(d.x, d.z); vec3 c = diffuseColor.rgb; float star = 0.0;
        if (uBS == 1) c = mix(c, uB2, smoothstep(-0.02, 0.02, d.y));
        else if (uBS == 2) c = mix(c, uB2, 1.0 - smoothstep(0.17, 0.2, abs(d.y)));
        else if (uBS == 3) c = mix(c, uB2, smoothstep(0.45, 0.55, 0.5 + 0.5 * sin(a * 3.0 + d.y * 6.0)));
        else if (uBS == 4) { vec3 k = clamp(abs(mod(fract(a / 6.2832 + d.y * 0.3) * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); c = mix(vec3(1.0), k, 0.75); }
        else if (uBS == 5) totalEmissiveRadiance += c * 0.9;
        else if (uBS == 6) { c = mix(vec3(0.02, 0.02, 0.08), vec3(0.45, 0.2, 0.8), 0.5 + 0.5 * sin(a * 2.0 + d.y * 5.0)) * 0.7; vec3 q = floor(d * 22.0); star = step(0.93, fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453)); c += vec3(star); totalEmissiveRadiance += vec3(star) * 1.5; }
        else if (uBS == 7) { float u = floor((a / 6.2832 + 0.5) * 8.0), v = floor(acos(clamp(d.y, -1.0, 1.0)) / 3.1416 * 6.0); c = mod(u + v, 2.0) < 0.5 ? c : uB2; }
        else if (uBS == 8) {   // lava: dark crust, glowing cracks
          float f = abs(sin(d.x * 9.0 + sin(d.y * 7.0) * 1.5) * sin(d.y * 8.0 + sin(d.z * 9.0) * 1.5) * sin(d.z * 7.0 + sin(d.x * 8.0) * 1.5));
          float cr = 1.0 - smoothstep(0.0, 0.1, f); vec3 hot = vec3(1.0, 0.38, 0.05);
          c = mix(vec3(0.09, 0.05, 0.04), hot, cr); totalEmissiveRadiance += hot * cr * 1.8; }
        diffuseColor.rgb = c; }
      #include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => 'ballskin'; m.needsUpdate = true;
}
