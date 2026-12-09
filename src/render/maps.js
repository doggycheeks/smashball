// ======================= MAP ENVIRONMENTS + POST-PROCESSING =======================
// Each map = assets/models/map_<id>.glb (built in Blender, blender/build_maps.py) + an HDR sky
// (assets/hdri/sky_<id>.hdr, Blender physical sky + clouds/stars). This file loads them, sets the
// lighting/fog/grading for the map, and runs the live parts: stadium crowd (cheers on points),
// jumbotron score, scrolling LED ads, gym banners, ocean waves, birds.
// v2.22 (graphics update 3): the outdoor maps' haze starts nearer (park 70 m, beach / rooftop 90 m) so far scenery fades
// into the sky and depth reads; lmDirect = how much of the baked AO also darkens direct light (default 0.35).
const MAPS = {
  stadium:{name:'Tournament Stadium', sun:[0.25, 1, 0.35], sunColor:0xfff1de, sunI:2.4, hemi:[0x8fa2c8, 0x1a1f2a, 0.35], fog:[0x0b1222, 80, 260],
    exposure:1.0, env:0.3, bgI:0.9, bloom:[0.55, 0.45, 0.9], grade:{sat:1.08, con:1.08, tint:[0.98, 1.0, 1.06], vig:0.35}, bg:'hdr', shadowBox:28},
  rooftop:{name:'City Rooftop', sun:[-0.85, 0.32, 0.45], sunColor:0xffb27a, sunI:2.0, hemi:[0xffc8a0, 0x2a2440, 0.45], fog:[0x40364a, 90, 400],
    exposure:0.82, env:0.25, bgI:0.34, bloom:[0.42, 0.4, 0.92], grade:{sat:1.1, con:1.08, tint:[1.04, 0.98, 0.96], vig:0.4}, bg:'hdr', shadowBox:24},
  park:{name:'Park Court', sun:[0.6, 1.1, 0.5], sunColor:0xfff4e2, sunI:2.8, hemi:[0xcfe6ff, 0x4e6b3a, 0.55], fog:[0xc4d6e4, 70, 400],
    exposure:0.82, env:0.32, bgI:0.5, bloom:[0.12, 0.3, 0.97], grade:{sat:1.12, con:1.06, tint:[1.0, 1.0, 1.0], vig:0.25}, bg:'hdr', shadowBox:30},
  beach:{name:'Beach Court', sun:[1, 0.34, -0.15], sunColor:0xffc392, sunI:2.4, hemi:[0xffd6b8, 0x8a7458, 0.5], fog:[0xcfb6a4, 90, 440],
    exposure:0.82, env:0.3, bgI:0.3, bloom:[0.28, 0.4, 0.95], grade:{sat:1.12, con:1.06, tint:[1.04, 0.98, 0.94], vig:0.3}, bg:'hdr', shadowBox:30},
  gym:{name:'Indoor Gym', sun:[0.1, 1, 0.15], sunColor:0xfff6ea, sunI:1.45, hemi:[0xfff2e0, 0x5a4632, 0.42], fog:null,   // v2.2.1: toned down (was washed out)
    exposure:0.72, env:0.32, bgI:1, bloom:[0.08, 0.3, 0.99], grade:{sat:1.08, con:1.12, tint:[1.03, 1.0, 0.96], vig:0.35}, bg:0x2a241e, shadowBox:20, lmDirect:0.6},   // (v2.22 indoors the lamps are soft light: more of the baked AO)
  // v2.15.4: procedural grass championship court (src/render/map_wimbledon.js), summer daylight through the roof
  wimbledon:{name:'Wimbledon', sun:[0.35, 1, 0.5], sunColor:0xfff4e4, sunI:2.5, hemi:[0xe2ebf2, 0x3f5a2f, 0.5], fog:null,
    exposure:0.8, env:0.34, bgI:1, bloom:[0.1, 0.3, 0.97], grade:{sat:1.1, con:1.06, tint:[1.0, 1.01, 0.99], vig:0.28}, bg:0xd5dde4, shadowBox:30,
    court:['#5c9a46', '#4f8c3b'], crowd:'summer'}
};
// Photoreal skies (v0.8, Poly Haven CC0 HDRIs, converted by blender/import_skies.py): the sharp background is
// sky_<id>_bg.webp, stored at 1/scale of the sky's radiance; horizon = its mean colour just above the horizon,
// used for the distance fog so far-away scenery melts into the sky.
const SKY_BG = {park:{scale:12.1016, horizon:'#575a64'}, beach:{scale:5.4241, horizon:'#aaa290'},
  rooftop:{scale:4.1904, horizon:'#72757a'}, stadium:{scale:0.1243, horizon:'#848f9d'}};
const MapFX = {lm:{}, id:null, group:null, crowd:null, crowdMat:null, excite:0, jumbo:[], jumboCtx:null, jumboTex:null, lastScore:'',
  ads:[], adTex:null, ocean:null, oceanTex:null, birds:null, birdState:[], t:0, sky:{}};

async function loadMapAssets(id) {
  if (!MapFX.sky[id] && AssetLib.buffer('hdri/sky_' + id + '.hdr')) {
    const tex = new THREE.HDRLoader().parse(AssetLib.buffer('hdri/sky_' + id + '.hdr'));
    const t = new THREE.DataTexture(tex.data, tex.width, tex.height, THREE.RGBAFormat, tex.type);
    t.colorSpace = THREE.LinearSRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; t.flipY = true; t.needsUpdate = true;
    let bg = t, scale = 1;
    const bgName = 'hdri/sky_' + id + '_bg.webp';
    if (AssetLib.buffer(bgName) && SKY_BG[id]) {   // ImageBitmaps ignore flipY: flip while decoding instead
      const bmp = await createImageBitmap(new Blob([AssetLib.buffer(bgName)], {type:'image/webp'}), {imageOrientation:'flipY'});
      bg = new THREE.Texture(bmp); bg.colorSpace = THREE.SRGBColorSpace; bg.mapping = THREE.EquirectangularReflectionMapping;
      bg.flipY = false; bg.anisotropy = 4; bg.needsUpdate = true; scale = SKY_BG[id].scale;
    }
    MapFX.sky[id] = {bg, env:pmrem.fromEquirectangular(t).texture, scale};
  }
  const lmName = 'lightmaps/lm_' + id + '.webp';   // v2.22 baked ambient occlusion (blender/bake_lightmap.py)
  if (!MapFX.lm[id] && AssetLib.buffer(lmName)) {
    const bmp = await createImageBitmap(new Blob([AssetLib.buffer(lmName)], {type:'image/webp'}));
    const t = new THREE.Texture(bmp); t.flipY = false; t.channel = 1; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true;
    MapFX.lm[id] = t;
  }
  if (!Models.crowd && AssetLib.buffer('models/crowd.glb')) Models.crowd = await AssetLib.gltf('models/crowd.glb');   // v2.24.2 Blender fans
  if (!Models['map_' + id]) Models['map_' + id] = id === 'wimbledon' ? {scene:wimbledonScene()} : await AssetLib.gltf('models/map_' + id + '.glb');
}

// A flat screen / banner: make it face the court and lay its UVs out as a viewer standing on the court
// sees them (u left-to-right, v bottom-to-top), whatever orientation it was exported with.
function faceCourt(o) {
  const g = o.geometry, pos = g.attributes.position; if (!pos) return;
  o.updateWorldMatrix(true, false);
  const P = [], c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); P.push(v); c.add(v); }
  c.divideScalar(pos.count);
  const inward = new THREE.Vector3(-c.x, 0, -c.z).normalize();
  const e1 = P[1].clone().sub(P[0]), e2 = P[2].clone().sub(P[0]);
  if (g.index) { const ix = g.index; e1.copy(P[ix.getX(1)]).sub(P[ix.getX(0)]); e2.copy(P[ix.getX(2)]).sub(P[ix.getX(0)]); }
  const n = e1.cross(e2);
  if (n.dot(inward) < 0) {   // facing the wall: reverse the winding and the normals
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } g.index.needsUpdate = true; }
    const nr = g.attributes.normal; if (nr) { for (let i = 0; i < nr.count; i++) nr.setXYZ(i, -nr.getX(i), -nr.getY(i), -nr.getZ(i)); nr.needsUpdate = true; }
  }
  const right = new THREE.Vector3().crossVectors(inward.clone().negate(), new THREE.Vector3(0, 1, 0));
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const U = P.map(p => { const u = p.clone().sub(c).dot(right); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, p.y); v1 = Math.max(v1, p.y); return u; });
  const uv = g.attributes.uv || g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2)).attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (U[i] - u0) / ((u1 - u0) || 1), (P[i].y - v0) / ((v1 - v0) || 1));
  uv.needsUpdate = true;
}
function canvasTex(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return {c, g:c.getContext('2d'), t}; }

// ---------- live pieces ----------
const AD_BRANDS = [['DINKWELL', '#ffd23f', '#1b1b3a'], ['SPINLAB', '#ffffff', '#e63946'], ['KITCHEN+', '#0b132b', '#5bc0eb'], ['THIRD SHOT', '#fdfffc', '#2a9d8f'],
  ['PADDLEFORGE', '#f4f1de', '#3d405b'], ['VOLLEY & CO', '#1d3557', '#f1faee'], ['EROS ENERGY', '#111', '#a3e635'], ['NETCORD', '#fff', '#7c3aed']];
function makeAdTexture() {
  const {c, g, t} = canvasTex(4096, 128);
  const w = 4096 / AD_BRANDS.length;
  AD_BRANDS.forEach(([name, fg, bg], i) => {
    g.fillStyle = bg; g.fillRect(i * w, 0, w, 128);
    g.fillStyle = fg; g.font = '900 72px system-ui, -apple-system, Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, i * w + w / 2, 66);
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(1.5, 1);
  return t;
}
function makeBannerTexture(i) {
  const {g, t} = canvasTex(256, 360);
  const sets = [['#1d4ed8', '#fff', 'PICKLE', 'CLUB'], ['#e11d48', '#fff', 'CHAMPS', '2026'], ['#f4c542', '#111', 'DINK', 'MASTERS'], ['#0f766e', '#fff', 'NO', 'KITCHEN!']];
  const [bg, fg, a, b] = sets[i % sets.length];
  g.fillStyle = bg; g.fillRect(0, 0, 256, 360); g.fillStyle = fg;
  g.beginPath(); g.moveTo(0, 300); g.lineTo(128, 360); g.lineTo(256, 300); g.lineTo(256, 360); g.lineTo(0, 360); g.fillStyle = '#00000044'; g.fill();
  g.fillStyle = fg; g.textAlign = 'center'; g.font = '900 54px system-ui, sans-serif'; g.fillText(a, 128, 130); g.font = '800 44px system-ui, sans-serif'; g.fillText(b, 128, 200);
  return t;
}
function drawJumbo() {
  const J = MapFX.jumboCtx; if (!J) return;
  const s = Game.names[0] + ' ' + Match.score[0] + ' – ' + Match.score[1] + ' ' + Game.names[1] + '|' + Match.server + '|' + (MapFX.jumboMsg || '');
  if (s === MapFX.lastScore) return; MapFX.lastScore = s;
  const g = J.g; g.fillStyle = '#05070c'; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = '#f4c542'; g.fillRect(0, 0, 1024, 70); g.fillStyle = '#111'; g.font = '900 46px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('DINK! PICKLEBALL OPEN', 512, 52);
  g.font = '800 64px system-ui, sans-serif'; g.fillStyle = '#fff';
  for (const i of [0, 1]) {
    const y = 175 + i * 150;
    g.textAlign = 'left'; g.fillText((Match.server === i ? '● ' : '  ') + Game.names[i].toUpperCase(), 60, y);
    g.textAlign = 'right'; g.font = '900 110px system-ui, sans-serif'; g.fillText(String(Match.score[i]), 960, y + 14); g.font = '800 64px system-ui, sans-serif';
  }
  if (MapFX.jumboMsg) { g.fillStyle = '#e63946'; g.fillRect(0, 440, 1024, 72); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '900 52px system-ui, sans-serif'; g.fillText(MapFX.jumboMsg, 512, 494); }
  J.t.needsUpdate = true;
}

// Stadium crowd (v2.24.2: Blender fans, blender/build_crowd.py -> crowd.glb). One InstancedMesh per hair style
// and detail level (CrowdFan_short / long / cap / bun ~600 triangles, CrowdFan_<style>Lo ~340 for the far rows), animated
// on the GPU. The fan has no textures: its vertex colour's
// R is the PART ((part + 0.5) / 8: 0 shirt, 1 skin, 2 hair, 3 trousers, 4 shoes, 5 cap, 6 shins = trousers or bare legs),
// coloured per fan here. Its shape key `cheer` (stand up, arms up) is copied into aCheer / aCheerN and driven by uExcite:
// each fan stands at its own excitement threshold (30% stay seated), bounces while it lasts, and sits back down as the
// excitement fades.
const CROWD_SKIN = [0xf1c8a8, 0xe0ac8a, 0xc68b62, 0xa0673f, 0x7a4a2a, 0x5a3520, 0xf6d6bd, 0xd29a76];
const CROWD_HAIR = [0x16110d, 0x2b1d14, 0x4a3020, 0x6e4a2c, 0xc9a25e, 0x8c3b1f, 0x8f8a86, 0x1d1a18];
const CROWD_PANTS = [0x2f4a6b, 0x1c1c22, 0xb9a27a, 0x6b6f76, 0x1f2a44, 0x3d5a80, 0xd9d4c7, 0x2a2f38];
const CrowdGeo = {}, CROWD_NEAR = 10;
function crowdFanGeometry(name) {
  if (CrowdGeo[name] !== undefined) return CrowdGeo[name];
  let src = null;
  if (Models.crowd) Models.crowd.scene.traverse(o => { if (o.isMesh && o.name === name) src = o; });
  if (!src) return (CrowdGeo[name] = null);
  const g = src.geometry.clone(), c = g.getAttribute('color'), mp = g.morphAttributes.position, mn = g.morphAttributes.normal;
  const part = new Float32Array(c.count);
  for (let i = 0; i < c.count; i++) part[i] = c.getX(i);
  g.setAttribute('aPart', new THREE.BufferAttribute(part, 1)); g.deleteAttribute('color');
  g.setAttribute('aCheer', mp && mp[0] ? mp[0] : new THREE.BufferAttribute(new Float32Array(c.count * 3), 3));
  g.setAttribute('aCheerN', mn && mn[0] ? mn[0] : new THREE.BufferAttribute(new Float32Array(c.count * 3), 3));
  g.morphAttributes = {};
  for (const k of ['uv', 'uv1', 'tangent']) if (g.getAttribute(k)) g.deleteAttribute(k);
  return (CrowdGeo[name] = g);
}
function buildCrowd(seats, pal) {
  const grp = new THREE.Group(); grp.name = 'Crowd';
  const names = ['short', 'long', 'cap', 'bun'];
  const styles = [...names.map(s => crowdFanGeometry('CrowdFan_' + s)), ...names.map(s => crowdFanGeometry('CrowdFan_' + s + 'Lo'))];
  if (styles.some(g => !g)) { console.warn('crowd.glb missing: no crowd'); return grp; }
  const mat = new THREE.MeshLambertMaterial({color:0xffffff});
  const U = {uTime:{value:0}, uExcite:{value:0}};
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = `attribute float aPhase; attribute float aPart; attribute vec3 aCheer; attribute vec3 aCheerN;
      attribute vec3 aShirt; attribute vec3 aSkin; attribute vec3 aHair; attribute vec4 aPants; attribute vec3 aAcc;
      uniform float uTime; uniform float uExcite; varying vec3 vFanCol;
      ` + sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
       float fanTh = fract(aPhase * 7.3);
       float fanCh = fanTh < 0.3 ? 0.0 : smoothstep(fanTh * 0.6 - 0.1, fanTh * 0.6 + 0.12, uExcite);
       fanCh *= 0.84 + 0.16 * sin(uTime * 9.0 + aPhase * 12.0);
       objectNormal = normalize(objectNormal + aCheerN * fanCh);
       float fanP = floor(aPart * 8.0);
       vFanCol = fanP < 0.5 ? aShirt : fanP < 1.5 ? aSkin : fanP < 2.5 ? aHair : fanP < 3.5 ? aPants.rgb
               : fanP < 4.5 ? vec3(0.82 - 0.6 * step(0.6, fract(aPhase * 3.1))) : fanP < 5.5 ? aAcc : mix(aPants.rgb, aSkin, aPants.w);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
       transformed += aCheer * fanCh;
       transformed.x += sin(uTime * (1.1 + aPhase * 0.6) + aPhase * 6.28) * 0.025 * smoothstep(0.2, 0.9, position.y) * (1.0 - fanCh);
       transformed.x += sin(uTime * 7.0 + aPhase * 20.0) * 0.09 * fanCh * smoothstep(1.2, 1.75, transformed.y);`);
    sh.fragmentShader = 'varying vec3 vFanCol;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vFanCol, opacity );');
  };
  mat.customProgramCacheKey = () => 'crowd2';
  const palette = pal || [0xe63946, 0xf4c542, 0x2a9d8f, 0x1d4ed8, 0xffffff, 0x111827, 0xf97316, 0x7c3aed, 0x22c55e, 0xec4899];
  const hash = (i, k) => {   // well-mixed per seat + purpose (plain multiplicative hashes repeat every few seats)
    let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca77);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return h >>> 0;
  };
  const lists = styles.map(() => []);
  // fans more than CROWD_NEAR m from the court's edges (most of the stands) use the ~340-triangle Lo mesh, all of them on Low
  seats.forEach(([x, y], i) => {
    const far = S.quality === 'low' || Math.hypot(Math.max(0, Math.abs(x) - HW), Math.max(0, Math.abs(y) - HL)) > CROWD_NEAR;
    lists[hash(i, 7) % names.length + (far ? names.length : 0)].push(i);
  });
  const m4 = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Sc = new THREE.Vector3();
  styles.forEach((geo, si) => {
    const ids = lists[si], n = ids.length; if (!n) return;
    const g = geo.clone(), A = {aPhase:[1], aShirt:[3], aSkin:[3], aHair:[3], aPants:[4], aAcc:[3]};
    for (const k in A) A[k] = new Float32Array(n * A[k][0]);
    const im = new THREE.InstancedMesh(g, mat, n); im.name = 'Crowd_' + si;
    ids.forEach((i, j) => {
      const [x, y, z] = seats[i], sx = x, sy = z - 0.03, sz = -y;   // Blender (x, y, z) -> three (x, z, -y)
      const s = 0.94 + (hash(i, 3) % 100) / 100 * 0.12;
      q.setFromAxisAngle(up, Math.atan2(-sx, -sz)); m4.compose(P.set(sx, sy, sz), q, Sc.set(s * (0.95 + (hash(i, 5) % 100) / 100 * 0.12), s, s));
      im.setMatrixAt(j, m4);
      A.aPhase[j] = (i * 0.6180339) % 1;
      col.setHex(palette[hash(i, 0) % palette.length]).offsetHSL(0, 0, ((i % 13) - 6) / 60); col.toArray(A.aShirt, j * 3);
      col.setHex(CROWD_SKIN[hash(i, 1) % CROWD_SKIN.length]).toArray(A.aSkin, j * 3);
      col.setHex(CROWD_HAIR[hash(i, 2) % CROWD_HAIR.length]).toArray(A.aHair, j * 3);
      col.setHex(CROWD_PANTS[hash(i, 4) % CROWD_PANTS.length]).toArray(A.aPants, j * 4); A.aPants[j * 4 + 3] = hash(i, 6) % 10 < 3 ? 1 : 0;
      col.setHex(palette[hash(i, 8) % palette.length]).toArray(A.aAcc, j * 3);
    });
    for (const k in A) g.setAttribute(k, new THREE.InstancedBufferAttribute(A[k], k === 'aPhase' ? 1 : k === 'aPants' ? 4 : 3));
    im.instanceMatrix.needsUpdate = true; im.castShadow = false; im.receiveShadow = false;
    im.computeBoundingSphere(); im.boundingSphere.radius += 1.5;   // fans stand up / raise their arms in the shader
    grp.add(im);
  });
  MapFX.crowdU = U;
  return grp;
}
function mergeSimple(a, b) {   // tiny fallback merge (positions + normals), used by map_wimbledon.js
  const g = new THREE.BufferGeometry(), ia = a.index.array, ib = b.index.array, na = a.attributes.position.count;
  const cat = (k) => { const x = a.attributes[k].array, y = b.attributes[k].array, o = new Float32Array(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  g.setAttribute('position', new THREE.BufferAttribute(cat('position'), 3)); g.setAttribute('normal', new THREE.BufferAttribute(cat('normal'), 3));
  const idx = new Uint32Array(ia.length + ib.length); idx.set(ia); for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + na; g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
function buildBirds(area) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, -0.35, 0.05, -0.05, 0, 0, -0.1, 0, 0, 0.12, 0.35, 0.05, -0.05, 0, 0, -0.1], 3));
  geo.computeVertexNormals();
  const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({color:0x1d1d22, side:THREE.DoubleSide}), 14);
  MapFX.birdState = Array.from({length:14}, (_, i) => ({a:Math.random() * 6.28, r:area[3] * (0.4 + Math.random() * 0.6), h:area[2] + Math.random() * 10, sp:0.08 + Math.random() * 0.08, cx:area[0], cz:-area[1], f:Math.random() * 6}));
  return im;
}
function oceanNormalTexture() {
  const {c, g, t} = canvasTex(256, 256);
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const h = (u, v) => Math.sin(u * 0.098 + Math.sin(v * 0.05) * 2) * 0.5 + Math.sin((u + v) * 0.074) * 0.3 + Math.sin(v * 0.123 - u * 0.03) * 0.2;
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1), i = (y * 256 + x) * 4;
    img.data[i] = 128 - dx * 90; img.data[i + 1] = 128 - dy * 90; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 20);
  return t;
}

// Meshes that share one geometry (linked duplicates in Blender, e.g. the photoreal park trees) become a single
// InstancedMesh: one draw call per tree species instead of one per tree. On Low quality every other tree is
// skipped.
function instanceShared(root, re) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isMesh && re.test(o.name)) { const k = o.geometry.uuid + '|' + o.material.uuid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); } });
  const keep = S.quality === 'low' ? 2 : 1;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const thin = /PHTree|PHProp_?Plant/.test(list[0].name) ? keep : 1;   // Low drops half the trees / plants, never benches or chairs
    const use = list.filter((_, i) => i % thin === 0);
    const im = new THREE.InstancedMesh(list[0].geometry, list[0].material, use.length);
    use.forEach((o, i) => im.setMatrixAt(i, o.matrixWorld));
    im.castShadow = /PHProp/.test(list[0].name); im.receiveShadow = true; im.name = list[0].name + '_inst';
    im.computeBoundingSphere();
    for (const o of list) o.parent.remove(o);
    root.add(im);   // matrices are world-space and the map root sits at the origin
  }
}

// ---------- v1.3 ball colliders: one box per connected piece of each solid map mesh ----------
// The maps are built from boxes / cylinders that get joined into a few big meshes (all stand steps = one
// object), so the whole-mesh bounds would be a giant invisible block. Splitting each mesh into its
// connected pieces gives one tight box per step, wall, board, post, canopy, chair...
const COLLIDE_SKIP = /Resort_|Floor|Ground|Grass|Sand|Ocean|Foam|Sky|Hills|Skyline|Cloud|Crowd|PHTree|Leaf|Frond|Bird|Water|FloodLamp|Bulb|Glow|Wire/i;
function mapColliders(root) {
  const out = [], v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible) return;
    const mn = (o.material && o.material.name) || '';
    if (COLLIDE_SKIP.test(o.name + ' ' + mn)) return;
    if (o.material && (o.material.transparent || o.material.alphaTest > 0) && !/ChainLink|Glass/.test(mn)) return;
    const pos = o.geometry.attributes.position; if (!pos) return;
    const n = pos.count, idx = o.geometry.index;
    // weld by position (box faces have split normals / UVs), then union the vertices of every triangle
    const id = new Int32Array(n), key = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos.getX(i) * 1e3) + ',' + Math.round(pos.getY(i) * 1e3) + ',' + Math.round(pos.getZ(i) * 1e3);
      let j = key.get(k); if (j === undefined) { j = key.size; key.set(k, j); } id[i] = j;
    }
    const par = new Int32Array(key.size).map((_, i) => i);
    const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const tri = idx ? idx.count : n;
    for (let t = 0; t < tri; t += 3) {
      const a = find(id[idx ? idx.getX(t) : t]), b = find(id[idx ? idx.getX(t + 1) : t + 1]), c = find(id[idx ? idx.getX(t + 2) : t + 2]);
      par[b] = a; par[find(c)] = a;
    }
    const boxes = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(id[i]); v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      let bx = boxes.get(r); if (!bx) boxes.set(r, bx = new THREE.Box3());
      bx.expandByPoint(v);
    }
    for (const bx of boxes.values()) {
      const s = bx.getSize(v);
      if (bx.max.y < 0.15 || bx.min.y > 14) continue;                                   // ground decals / sky-high roofs
      if (Math.max(s.x, s.z) > 60 || Math.hypot(bx.min.x + bx.max.x, bx.min.z + bx.max.z) / 2 > 45) continue;   // far scenery
      if (bx.min.x < HW + 0.4 && bx.max.x > -HW - 0.4 && bx.min.z < HL + 0.4 && bx.max.z > -HL - 0.4 && bx.min.y < 3) continue; // on the court
      if (s.x + s.y + s.z < 0.12) continue;                                              // crumbs
      out.push({min:{x:bx.min.x, y:bx.min.y, z:bx.min.z}, max:{x:bx.max.x, y:bx.max.y, z:bx.max.z}});
    }
  });
  return out;
}

// v2.22 (graphics update 3): the maps looked flat. Two material patches, one clone per material per build (the cached
// glTF's materials stay untouched), combined in mapSurfaceMat:
// - baked ambient occlusion (blender/bake_lightmap.py: one grey atlas on the meshes' second UV set) darkens the ambient
//   light where surfaces meet (bleacher steps, stands on the ground, props, corners) and part of the sun / lamp light
//   (P.lmDirect, default 0.35);
// - ground detail (MAP_GROUND): large soft patches of lighter / darker colour across the ground, and on natural ground
//   (grass, sand, concrete) the texture blended with a turned, rescaled copy of itself under a noise mask, so its repeat
//   no longer shows as a grid. Wood / tiles keep their pattern (colour patches only).
const MAP_GROUND = [[/^(Grass|Sand|WetSand|StadConcrete|Path)$/, {amp:0.09, tile:true}], [/^(GymFloor|RoofDeck|LoungeDeck|Boardwalk)$/, {amp:0.06}],
  [/^Apron$/, {amp:0.05}]];
const MAP_NOISE_GLSL = `varying vec3 vMapW;
float mapHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float mapNoise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mapHash(i), mapHash(i + vec2(1, 0)), f.x), mix(mapHash(i + vec2(0, 1)), mapHash(i + vec2(1, 1)), f.x), f.y); }
`;
function mapGroundSpec(name) { for (const [re, v] of MAP_GROUND) if (re.test(name)) return v; return null; }
function mapSurfaceMat(m, lm, P, cache) {
  const g = mapGroundSpec(m.name || '');
  if (!lm && !g) return m;
  const key = m.uuid + (lm ? 'L' : '') + (g ? 'G' : '');
  let c = cache.get(key);
  if (c) return c;
  c = m.clone();
  const k = P.lmDirect != null ? P.lmDirect : 0.35;
  if (lm) { c.aoMap = lm; c.aoMapIntensity = P.lmI != null ? P.lmI : 1; }
  const tile = !!(g && g.tile && c.map), prev = c.onBeforeCompile;
  c.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    if (lm) sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>',
      '#include <aomap_fragment>\n reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, ' + k.toFixed(2) + ');');
    if (!g) return;
    sh.vertexShader = 'varying vec3 vMapW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vMapW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = MAP_NOISE_GLSL + sh.fragmentShader.replace('#include <map_fragment>', (tile ? `
 vec4 mapS = texture2D(map, vMapUv);
 vec4 mapS2 = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.71 + vec2(0.37, 0.61));
 diffuseColor *= mix(mapS, mapS2, smoothstep(0.3, 0.7, mapNoise(vMapW.xz * 0.09 + 3.1)));` : '#include <map_fragment>') + `
 { float mapN = mapNoise(vMapW.xz * 0.045) * 0.65 + mapNoise(vMapW.xz * 0.21 + 7.0) * 0.35;
   diffuseColor.rgb *= (1.0 + ${g.amp.toFixed(3)} * (mapN * 2.0 - 1.0)) * mix(vec3(1.0), vec3(1.03, 1.0, 0.95), mapNoise(vMapW.xz * 0.03 + 11.0)); }`);
  };
  c.customProgramCacheKey = () => 'mapsurf' + (lm ? 'L' + k.toFixed(2) : '') + (g ? 'G' + g.amp + (tile ? 't' : '') : '');
  cache.set(key, c);
  return c;
}

// v2.22 Wimbledon (the teammate's map, built in code: no Blender bake): contact shading worked out from its layout (WIM in
// map_wimbledon.js), added on top of its materials: the grass darkens toward the foot of the surround walls and the
// stands' parapets, and those walls darken toward the ground. Nothing in map_wimbledon.js changes.
function wimContactMat(m, cache) {
  const kind = /^WimGrass$/.test(m.name) ? 'g' : /^(WimWall|WimSurroundPanel|WimFascia|WimPanel)$/.test(m.name) ? 'w' : null;
  if (!kind || typeof WIM === 'undefined') return m;
  let c = cache.get(m.uuid + kind);
  if (c) return c;
  c = m.clone();
  const f = v => v.toFixed(3);
  const glsl = kind === 'g' ? `
 { vec2 wq = abs(vMapW.xz) - vec2(${f(WIM.wallX)}, ${f(WIM.wallZ)});
   float dW = max(abs(length(max(wq, 0.0)) + min(max(wq.x, wq.y), 0.0)) - 0.125, 0.0);
   vec2 pq = abs(vMapW.xz) - vec2(${f(WIM.standX - 0.15)}, ${f(WIM.standZ - 0.15)});
   float dP = max(abs(length(max(pq, 0.0)) + min(max(pq.x, pq.y), 0.0)) - 0.15, 0.0);
   float wimAo = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.75, min(dW, dP)));
   diffuseColor.rgb *= wimAo; }` : `
 diffuseColor.rgb *= 1.0 - 0.38 * (1.0 - smoothstep(0.0, 0.5, vMapW.y));`;
  const prev = c.onBeforeCompile;
  c.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.vertexShader = 'varying vec3 vMapW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vMapW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vMapW;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>' + glsl);
  };
  c.customProgramCacheKey = () => 'wimcontact' + kind;
  cache.set(m.uuid + kind, c);
  return c;
}

// v2.23.7 chain-link fence (owner: "the fences are bugged" - whole panels of mesh were missing). The wires are thin lines
// in a tiling texture; seen from afar or at a grazing angle the GPU samples a small mip level where they blur to ~20%
// alpha, under the 0.4 cut-off, so the mesh vanished. Here the cut-off is mip-aware: crisp wires up close, and where
// the wires are under a pixel the averaged coverage becomes an ordered-dither screen door (a faint see-through mesh,
// like a real fence far away; needs no MSAA, so every quality level gets it). alphaTest stays 0.4 so the fence's
// shadow (the depth pass) is unchanged.
// The main bug: the old code made it opaque but kept glTF's depthWrite = false, so the grass / path / court, drawn after
// it, painted over the mesh - it only showed against the sky, trees and benches.
function chainLinkMat(src) {
  const m = src.clone();
  m.alphaTest = 0.4; m.transparent = false; m.depthWrite = true; m.side = THREE.DoubleSide;   // glTF exports it blended (depthWrite off): the ground drawn later covered the mesh
  if (m.map) m.map.anisotropy = 8;
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `
  #ifdef USE_MAP
  { vec2 uvp = vMapUv * vec2(textureSize(map, 0));
    float lod = 0.5 * log2(max(max(dot(dFdx(uvp), dFdx(uvp)), dot(dFdy(uvp), dFdy(uvp))), 1e-8));
    float a = diffuseColor.a;
    float sharp = clamp((a - 0.4) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);
    a = mix(sharp, clamp(a * 1.6, 0.0, 1.0), smoothstep(0.5, 2.5, lod));
    ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0));
    const float B[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    if (a < (B[q.x + q.y * 4] + 0.5) / 16.0) discard;
    diffuseColor.a = 1.0; }
  #else
  #include <alphatest_fragment>
  #endif`);
  };
  m.customProgramCacheKey = () => 'chainlink_v2237';
  return m;
}

// ---------- build the map into the scene ----------
function buildMapWorld(id, courtTheme) {
  const P = MAPS[id] || MAPS.stadium; MapFX.id = id;
  const grp = new THREE.Group();
  const src = Models['map_' + id];
  const lm = MapFX.lm[id], lmMats = new Map();
  if (src) {
    const m = src.scene.clone(true); grp.add(m);
    m.traverse(o => {
      if (o.userData && o.userData.crowd) { try { grp.add(buildCrowd(JSON.parse(o.userData.crowd), o.userData.crowdPalette ? JSON.parse(o.userData.crowdPalette) : null)); } catch (e) { console.warn(e); } }
      if (o.userData && o.userData.birds) { try { MapFX.birds = buildBirds(JSON.parse(o.userData.birds)); grp.add(MapFX.birds); } catch (e) {} }
      if (!o.isMesh) return;
      const nm = o.name, mn = o.material.name || '';
      o.receiveShadow = true;
      o.castShadow = !/Floor|Ground|Deck|Sand|Ocean|Hills|Skyline|Ceiling|Grass/.test(nm + mn);
      o.material = mapSurfaceMat(o.material, o.geometry.attributes.uv1 && !/^AdBoard/.test(mn) ? lm : null, P, lmMats);   // v2.22 baked AO + ground detail (the stadium ad boards have a 2nd UV of their own)
      if (id === 'wimbledon') o.material = wimContactMat(o.material, lmMats);   // (v2.22 contact shading in code)
      if (/ChainLink/.test(mn)) { o.material = chainLinkMat(o.material); o.castShadow = true; }
      if (/PalmFrond|Umbrella/.test(mn)) { o.material.side = THREE.DoubleSide; }
      if (mn === 'Bulb' || /^FloodLight|GymLight/.test(mn)) { o.material = o.material.clone(); o.material.emissiveIntensity *= mn === 'Bulb' ? 0.22 : 0.5; o.castShadow = false; }
      if (mn === 'GymFloor') { o.material.roughness = 0.45; o.material.envMapIntensity = 0.6; }   // no blown-out glare under the bloom
      if (/^Facade/.test(mn)) { o.material = o.material.clone(); o.material.emissiveIntensity *= 0.45; }
      if (/^Jumbotron/.test(nm) || /^Jumbotron/.test(mn)) {
        faceCourt(o);
        if (!MapFX.jumboCtx) { MapFX.jumboCtx = canvasTex(1024, 512); }
        o.material = new THREE.MeshBasicMaterial({map:MapFX.jumboCtx.t, toneMapped:false}); MapFX.lastScore = '';
      }
      if (/^AdBoard/.test(nm) || mn === 'AdBoard') {
        MapFX.adTex = MapFX.adTex || makeAdTexture();
        o.material = new THREE.MeshBasicMaterial({map:MapFX.adTex, toneMapped:false}); MapFX.ads.push(o);
      }
      if (/^Banner/.test(nm)) { faceCourt(o); o.material = new THREE.MeshStandardMaterial({map:makeBannerTexture(MapFX.ads.length + parseInt(nm.slice(-1) || '0')), roughness:0.8, side:THREE.DoubleSide}); }
      if (/^Foam/.test(nm)) { o.material = new THREE.MeshStandardMaterial({color:0xf4f8fa, roughness:0.7, transparent:true, opacity:0.85}); o.receiveShadow = false; MapFX.foam = o; }
      if (/^Ocean/.test(nm) || mn === 'Ocean') {
        MapFX.oceanTex = oceanNormalTexture();
        o.material = new THREE.MeshStandardMaterial({color:0x1f6f86, roughness:0.08, metalness:0.15, normalMap:MapFX.oceanTex, normalScale:new THREE.Vector2(0.6, 0.6), envMapIntensity:1.2});
        o.receiveShadow = false; MapFX.ocean = o;
      }
      if (/^PHTree/.test(nm)) { o.castShadow = false; o.material.side = THREE.DoubleSide; }
    });
    try { setArenaColliders(mapColliders(m)); } catch (e) { console.warn('colliders', e); setArenaColliders([]); }
    instanceShared(m, /^PH(Tree|Prop)/);
  } else setArenaColliders([]);
  // court on top (gym: painted straight onto the wooden floor; beach: sand-coloured surround)
  const cc = P.court || THEMES[courtTheme] || THEMES.bluegreen;   // v2.15.4: a grass map always plays on grass
  const court = makeCourtModel(cc[0], cc[1]);
  court.name = 'CourtModel';   // (v2.18 Mini Pickleball scales it)
  court.traverse(o => {
    if (!o.isMesh || o.material.name !== 'Apron') return;
    if (id === 'gym') o.visible = false;
    if (id === 'beach') { o.material.color.set('#d9c29a'); }
    if (id !== 'wimbledon') o.material = mapSurfaceMat(o.material, null, P, lmMats);   // (v2.22 soft colour patches)
  });
  grp.add(court);
  // lighting for this map
  const sky = MapFX.sky[id];
  scene.background = sky ? sky.bg : new THREE.Color(P.bg);
  scene.environment = sky ? sky.env : pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = P.env;
  scene.backgroundIntensity = P.bgI * (sky ? sky.scale : 1);
  scene.fog = P.fog ? new THREE.Fog(P.fog[0], P.fog[1], P.fog[2]) : null;
  if (scene.fog && sky && sky.scale !== 1 && SKY_BG[id]) {   // fog = the sky's horizon as it is displayed
    scene.fog.color.set(SKY_BG[id].horizon).multiplyScalar(P.bgI * sky.scale);
  }
  const d = new THREE.Vector3(...P.sun).normalize();
  sun.position.copy(d.multiplyScalar(30)); sun.target.position.set(0, 0, 0);
  sun.color.setHex(P.sunColor); sun.intensity = P.sunI * Math.PI / 2.5;
  Object.assign(sun.shadow.camera, {left:-P.shadowBox / 2, right:P.shadowBox / 2, top:P.shadowBox / 2 + 4, bottom:-P.shadowBox / 2 - 4, near:1, far:80});
  sun.shadow.camera.updateProjectionMatrix();
  hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2] * Math.PI;
  renderer.toneMappingExposure = P.exposure;
  Post.configure(P);
  if (typeof liveFxBuild === 'function') liveFxBuild(id, grp);   // v2.23 gym light shafts + dust, pollen (livefx.js)
  return grp;
}

function mapUpdate(dt) {
  MapFX.t += dt;
  if (typeof liveFxStep === 'function') liveFxStep(dt);
  if (MapFX.crowdU) { MapFX.crowdU.uTime.value = MapFX.t; MapFX.excite = Math.max(0, MapFX.excite - dt * 0.35); MapFX.crowdU.uExcite.value = MapFX.excite; }
  if (MapFX.adTex) MapFX.adTex.offset.x = (MapFX.adTex.offset.x + dt * 0.04) % 1;
  if (MapFX.oceanTex) { MapFX.oceanTex.offset.x = (MapFX.t * 0.012) % 1; MapFX.oceanTex.offset.y = (MapFX.t * 0.007) % 1; }
  if (MapFX.foam) { MapFX.foam.position.z = Math.sin(MapFX.t * 0.6) * 1.2; MapFX.foam.material.opacity = 0.65 + 0.25 * Math.sin(MapFX.t * 0.6 + 1); }
  if (MapFX.birds) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    MapFX.birdState.forEach((b, i) => {
      b.a += b.sp * dt; b.f += dt * 9;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r, y = b.h + Math.sin(b.a * 3) * 1.5;
      q.setFromEuler(new THREE.Euler(0, -b.a, Math.sin(b.f) * 0.5));
      s.set(1, 1 + Math.sin(b.f) * 0.6, 1);
      m4.compose(new THREE.Vector3(x, y, z), q, s); MapFX.birds.setMatrixAt(i, m4);
    });
    MapFX.birds.instanceMatrix.needsUpdate = true;
  }
  drawJumbo();
}
function mapOnPoint(final) { MapFX.excite = final ? 1.6 : 1.0; MapFX.jumboMsg = final ? 'GAME!' : 'POINT!'; setTimeout(() => { MapFX.jumboMsg = ''; }, 1800); }
function mapReset() { Object.assign(MapFX, {foam:null, crowdU:null, ads:[], adTex:null, ocean:null, oceanTex:null, birds:null, birdState:[], jumboCtx:null, lastScore:'', excite:0}); }

// ---------- post-processing: bloom + colour grading ----------
const GradeShader = {
  uniforms:{tDiffuse:{value:null}, sat:{value:1}, con:{value:1}, tint:{value:new THREE.Vector3(1, 1, 1)}, vig:{value:0.3}},
  vertexShader:'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader:`uniform sampler2D tDiffuse; uniform float sat; uniform float con; uniform vec3 tint; uniform float vig; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb * tint;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(l), col, sat); col = (col - 0.5) * con + 0.5;
      float d = distance(vUv, vec2(0.5)); col *= 1.0 - vig * smoothstep(0.35, 0.85, d);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }`
};
const CleanShader = {
  uniforms:{tDiffuse:{value:null}},
  vertexShader:'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader:`uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() { vec4 c = texture2D(tDiffuse, vUv);
      if (c.r != c.r || c.g != c.g || c.b != c.b || c.a != c.a) c = vec4(0.0, 0.0, 0.0, 1.0);   // NaN
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), clamp(c.a, 0.0, 1.0)); }`
};
const Post = {composer:null, bloom:null, grade:null, on:false,
  init() {
    // v2.14: the composer's own targets are multisampled (4x MSAA): the renderer's antialias flag does nothing once a
    // scene goes through post-processing, so every edge in a match (clothes, lines, the net) was a stair step
    const pr = renderer.getPixelRatio(), rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, {type:THREE.HalfFloatType, samples:4});
    const c = this.composer = new THREE.EffectComposer(renderer, rt);
    this.render = new THREE.RenderPass(scene, camera); c.addPass(this.render);
    // v2.15.4: the half-float scene buffer can hold NaN / infinity / negative values (an effect blended past alpha 1, a
    // degenerate normal); the bloom then smears them into black rectangles. Clean the buffer before anything reads it.
    this.clean = new THREE.ShaderPass(CleanShader); c.addPass(this.clean);
    // (v2.23.1: the GTAO ambient-occlusion pass went with the Ultra level: the maps / players have baked AO since v2.21-22)
    this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.5, 0.85); c.addPass(this.bloom);
    this.out = new THREE.OutputPass(); c.addPass(this.out);
    this.grade = new THREE.ShaderPass(GradeShader); c.addPass(this.grade);
  },
  configure(P) {
    if (!this.composer) this.init();
    this.bloom.strength = P.bloom[0]; this.bloom.radius = P.bloom[1]; this.bloom.threshold = P.bloom[2];
    const g = this.grade.uniforms; g.sat.value = P.grade.sat; g.con.value = P.grade.con; g.tint.value.set(...P.grade.tint); g.vig.value = P.grade.vig;
    this.apply();
  },
  apply() {
    const q = S.quality;
    this.on = q !== 'low';
    if (this.grade) this.grade.enabled = q === 'high';
    if (this.composer) { this.composer.setPixelRatio(renderer.getPixelRatio()); this.composer.setSize(innerWidth, innerHeight); }
  },
  draw(cam) {
    if (!this.on || !this.composer) { renderer.render(scene, cam); return; }
    this.render.camera = cam;
    this.composer.render();
  }
};
addEventListener('resize', () => Post.apply());
