// ======================= COSMETICS (v2.10; v2.24: built in Blender, rigged) =======================
// v2.24 (owner: build them in Blender on the skeleton, not in code): the hair styles, fun headwear, the crown, glasses,
// earrings, watches and necklaces are skinned meshes in assets/models/cosmetics.glb, made by blender/build_cosmetics.py
// (it fits them to the athlete exactly as athlete.glb draws it). Shape keys: slim / strong / curvy (fitted per body
// shape - the old code measured a body with all three on), hair_<id> (the fun headwear and the crown sit on the chosen
// hair) and 'over' (a watch over a long sleeve). An athlete binds the pieces it wears to its own bones by name on first
// use (AthleteRig.bindExtra, like the extra shoes) and the game swaps in its own materials (COS_MATS, tinted per look).
// Necklaces are one mesh per top they lie on (CosNeck_<style>_<top>). Look fields: hair (+ afro / curls / mohawk /
// spiky), headwear (+ halo / catears / horns / partyhat / viking / headphones, crown), glasses (on = the original
// sunglasses, + round / aviator / star / heart / shield), chain (on = gold, + silver / cuban / pearls / medallion),
// ears ('' | studs | hoops | diamonds), watch ('' | sport | gold | smart).
const PROC_HAIR = {afro:1, curls:1, mohawk:1, spiky:1};
const PROC_HEAD = {halo:1, catears:1, horns:1, partyhat:1, viking:1, headphones:1};
const HAT_LIKE = {hat:1, backcap:1, beanie:1, bucket:1, visor:1, skimask:1, viking:1};   // a procedural hair style is hidden under these
const GLASSES_STYLES = {round:1, aviator:1, star:1, heart:1, shield:1};
const NECK_STYLES = {on:'gold', gold:'gold', silver:'silver', cuban:'cuban', pearls:'pearls', medallion:'medallion'};

// a tube along points with a radius per point (taper), round section (fx.js lightning uses it)
function cosTube(pts, rad, seg, closed) {
  const n = pts.length, R = seg || 10, P = [], I = [];
  let prevN = null;
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const t = new THREE.Vector3().subVectors(b, a).normalize();
    let nn = prevN ? prevN.clone().addScaledVector(t, -prevN.dot(t)) : new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y);
    if (nn.lengthSq() < 1e-6) nn = new THREE.Vector3(1, 0, 0).addScaledVector(t, -t.x);
    nn.normalize(); prevN = nn; const bb = new THREE.Vector3().crossVectors(t, nn);
    const r = typeof rad === 'function' ? rad(i / (n - 1), i) : rad;
    for (let k = 0; k < R; k++) { const a2 = k / R * Math.PI * 2; P.push(pts[i].clone().addScaledVector(nn, Math.cos(a2) * r).addScaledVector(bb, Math.sin(a2) * r)); }
  }
  const pos = new Float32Array(P.length * 3); P.forEach((p, i) => pos.set([p.x, p.y, p.z], i * 3));
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) for (let k = 0; k < R; k++) {
    const a = i * R + k, b = i * R + (k + 1) % R, c = ((i + 1) % n) * R + (k + 1) % R, d = ((i + 1) % n) * R + k;
    I.push(a, d, b, b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const cosMat = (col, o) => Object.assign(new THREE.MeshStandardMaterial({color:col, roughness:0.4, metalness:0}), o || {});
const GOLD = () => cosMat(0xf2c24b, {metalness:1, roughness:0.25, envMapIntensity:1.5});

// ---- the game's materials for the Blender pieces (same look as the v2.10 code-built ones) ----
const _cosPartyTex = new Map();
function cosPartyTex(col) {   // the party hat's diagonal stripes (headwear colour + its trim colour)
  if (_cosPartyTex.has(col)) return _cosPartyTex.get(col);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = col; x.fillRect(0, 0, 128, 128); x.fillStyle = '#' + trimColor(col).getHexString();
  for (let i = -128; i < 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 16, 0); x.lineTo(i + 144, 128); x.lineTo(i + 128, 128); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1);
  _cosPartyTex.set(col, t); return t;
}
const COS_FRAMES = {round:['#c9a227', '#2a2f3a'], aviator:['#d4af37', '#3b5d3a'], star:['#ff4fa3', '#ff9ad5'], heart:['#e11d48', '#ff5c8a'], shield:['#15171c', '#7b5cff']};
const COS_MATS = {   // material name -> (tint) => material; tint = the look colour for the tinted ones
  Cos_Hair:c => cosMat(c, {roughness:0.92}), Cos_HeadColor:c => cosMat(c, {roughness:0.7}), Cos_Shell:c => cosMat(c, {roughness:0.35, metalness:0.2}),
  Cos_Party:c => cosMat(0xffffff, {map:cosPartyTex(c), side:THREE.DoubleSide, roughness:0.6}),
  Cos_CatInner:() => cosMat('#ff9cc2', {roughness:0.7}), Cos_Horn:() => cosMat('#c8102e', {roughness:0.28, metalness:0.15}),
  Cos_Halo:() => new THREE.MeshStandardMaterial({color:0xffe27a, emissive:0xffd23f, emissiveIntensity:1.6, metalness:0.6, roughness:0.3}),
  Cos_Pom:() => cosMat('#ffffff', {roughness:1}), Cos_Steel:() => cosMat('#9aa3ad', {metalness:0.9, roughness:0.32, envMapIntensity:1.3}),
  Cos_Brass:() => cosMat('#c9a227', {metalness:1, roughness:0.3}), Cos_VikingHorn:() => cosMat('#f3ead2', {roughness:0.5}), Cos_Pad:() => cosMat('#1b1d22', {roughness:0.6}),
  Cos_Gold:GOLD, Cos_Silver:() => cosMat('#dfe3e8', {metalness:1, roughness:0.22, envMapIntensity:1.5}),
  Cos_Pearl:() => cosMat('#f7f1e8', {roughness:0.22, metalness:0.08, envMapIntensity:1.6}), Cos_Gem:() => cosMat('#2ec27e', {roughness:0.08, metalness:0.2, envMapIntensity:2}),
  Cos_Diamond:() => new THREE.MeshStandardMaterial({color:0xe9f6ff, metalness:0.3, roughness:0.02, envMapIntensity:3, emissive:0x223344}),
  Cos_Crown:() => new THREE.MeshStandardMaterial({color:0xf4c542, metalness:1, roughness:0.24, envMapIntensity:1.6, side:THREE.DoubleSide}),
  Cos_Jewel0:() => new THREE.MeshStandardMaterial({color:0xe0115f, metalness:0.2, roughness:0.08, envMapIntensity:2}),
  Cos_Jewel1:() => new THREE.MeshStandardMaterial({color:0x2ec27e, metalness:0.2, roughness:0.08, envMapIntensity:2}),
  Cos_Jewel2:() => new THREE.MeshStandardMaterial({color:0x3b82f6, metalness:0.2, roughness:0.08, envMapIntensity:2}),
  Cos_Band_sport:() => cosMat('#16181d', {side:THREE.DoubleSide, roughness:0.7}), Cos_Band_smart:() => cosMat('#202329', {side:THREE.DoubleSide, roughness:0.7}),
  Cos_Band_gold:() => cosMat('#d4af37', {side:THREE.DoubleSide, roughness:0.3, metalness:1}),
  Cos_Case_sport:() => cosMat('#16181d', {roughness:0.28, metalness:0.3}), Cos_Case_gold:() => cosMat('#e5c04f', {roughness:0.28, metalness:1}),
  Cos_Case_smart:() => cosMat('#2b2e35', {roughness:0.3, metalness:0.5}),
  Cos_Screen_sport:() => cosMat('#c6ff4a', {roughness:0.4}), Cos_Screen_gold:() => cosMat('#fbf6e9', {roughness:0.4}),
  Cos_Screen_smart:() => new THREE.MeshStandardMaterial({color:0x0a0f1a, emissive:0x3fd0ff, emissiveIntensity:0.9})
};
for (const [s, [fc, lc]] of Object.entries(COS_FRAMES)) {
  COS_MATS['Cos_Frame_' + s] = () => cosMat(fc, {metalness:s === 'round' || s === 'aviator' ? 1 : 0.1, roughness:0.3});
  COS_MATS['Cos_Lens_' + s] = () => new THREE.MeshStandardMaterial({color:lc, metalness:0.4, roughness:0.08, transparent:true, opacity:0.82, envMapIntensity:1.6, side:THREE.DoubleSide});
}
const COS_TINT = {Cos_Hair:l => l.hairColor || '#2b1d14', Cos_HeadColor:l => l.headColor || '#ffffff', Cos_Shell:l => l.headColor || '#ffffff', Cos_Party:l => l.headColor || '#ffffff'};
const _cosMatCache = new Map();   // (shared by every athlete: nothing changes these per athlete)
function cosMaterial(name, look) {
  const tint = COS_TINT[name] ? COS_TINT[name](look) : '', key = name + '|' + tint;
  let m = _cosMatCache.get(key);
  if (!m) { m = COS_MATS[name] ? COS_MATS[name](tint) : cosMat('#ff00ff'); m.name = name; _cosMatCache.set(key, m); }
  return m;
}

// ---- applying a look ----
function cosSrc(name) { const C = Models.core && Models.core.cosmetics; return C ? C.scene.getObjectByName(name) : null; }
function cosApply(rig, look) {
  rig.cos = rig.cos || {};
  const top = look.top in OUTFIT_MESHES.top ? look.top : 'tee';
  const want = {
    hair:PROC_HAIR[look.hair] && !HAT_LIKE[look.headwear] ? 'CosHair_' + look.hair : '',
    head:PROC_HEAD[look.headwear] ? 'CosHead_' + look.headwear : look.headwear === 'crown' ? 'CosCrown' : '',
    neck:NECK_STYLES[look.chain] ? 'CosNeck_' + NECK_STYLES[look.chain].replace('silver', 'gold') + '_' + top : '',   // (silver: the gold chain's mesh, Cos_Silver)
    glasses:GLASSES_STYLES[look.glasses] ? 'CosGlasses_' + look.glasses : '',
    ears:['studs', 'hoops', 'diamonds'].includes(look.ears) ? 'CosEars_' + look.ears : '',
    watch:['sport', 'gold', 'smart'].includes(look.watch) ? 'CosWatch_' + look.watch : ''
  };
  const morph = {[look.body || 'athletic']:1, ['hair_' + look.hair]:1, over:LONG_SLEEVES[look.top] ? 1 : 0};
  for (const [slot, name] of Object.entries(want)) {
    const cur = rig.cos[slot];
    if (cur && cur.name !== name) { cur.g.visible = false; delete rig.cos[slot]; }
    if (!name) continue;
    rig.cosObj = rig.cosObj || {};
    let g = rig.cosObj[name];
    if (g === undefined) { const src = cosSrc(name); g = rig.cosObj[name] = src ? rig.bindExtra(src) : null; }
    if (!g) continue;
    g.visible = true; rig.cos[slot] = {name, g};
    g.traverse(o => {
      if (!o.isMesh) return;
      const mn = o.userData.cosMat || (o.userData.cosMat = o.material.name);
      o.material = cosMaterial(slot === 'neck' && NECK_STYLES[look.chain] === 'silver' && mn === 'Cos_Gold' ? 'Cos_Silver' : mn, look);
      o.castShadow = slot !== 'glasses';
      if (o.morphTargetDictionary) for (const [k, i] of Object.entries(o.morphTargetDictionary)) o.morphTargetInfluences[i] = morph[k] || 0;
    });
  }
  // the crown's anchor (rank smoke / sparkles): its centre and point tips for this hair style and body
  if (rig.crown) {
    const src = cosSrc('CosCrown'); let meta = src && src.userData.__crown;
    if (src && !meta) { try { meta = src.userData.__crown = JSON.parse(src.userData.pb); } catch (e) { meta = null; } }
    const h = meta && (meta.hair[look.hair] || meta.hair.short);
    if (h) {
      const off = meta.body[look.body] || [0, 0, 0], c = new THREE.Vector3(h.c[0] + off[0], h.c[1] + off[1], h.c[2] + off[2]);
      const M = new THREE.Matrix4().copy(rig.headRestInv).multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
      M.decompose(rig.crown.position, rig.crown.quaternion, rig.crown.scale);
      rig.crownTips = h.tips.map(t => new THREE.Vector3(t[0] + off[0], t[1] + off[1], t[2] + off[2]).sub(c)); rig.crownR = h.r;
    }
  }
}

// ---- designs on bottoms and socks (the top-design shader, its height remapped to the garment) ----
function applyGarmentDesign(o, design, col, kind) {   // (v2.11 the bottom designs, laid out round each leg)
  const m = o.material, g = o.geometry;
  if (!g.attributes.aRest) g.setAttribute('aRest', g.attributes.position);
  if (!g.boundingBox) g.computeBoundingBox();
  const bi = BOTTOM_DESIGN_IDX[design] | 0, def = BOTTOM_DESIGNS[bi][2];
  applyTopDesign(o, {topDesign:'', topDesign2:'', shirt:'#' + m.color.getHexString()});
  const u = m.userData.design;
  u.uDesign.value = bi ? 100 + bi : 0;
  u.uD2.value.set(col || def || '#' + trimColor('#' + m.color.getHexString()).getHexString());
  u.uYR.value.set(1, g.boundingBox.min.y, g.boundingBox.max.y);
}
