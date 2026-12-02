// ======================= COSMETICS (v2.10): procedural headwear, hair, necklaces, glasses, earrings, watches =======================
// Everything here is built in code and FITTED to each athlete at construction (bind pose, skinned vertex positions, so the
// arcade style's big head works too): the skull (head-weighted body vertices), the eyes (the sunglasses mesh), the ears,
// the left wrist (the wristbands mesh) and, per top, the surface round the neck (so a necklace lies ON the chosen top -
// the old skinned chain floated off thick tops and swung loose with cloth physics). Each piece is one group attached
// rigidly to a bone (head / chest / forearm.L), so it follows every animation. AthleteRig.setLook -> cosApply(rig, look).
// Look fields: hair (+ afro / curls / mohawk / spiky), headwear (+ halo / catears / horns / partyhat / viking / headphones),
// glasses (on = the original sunglasses, + round / aviator / star / heart / shield), chain (on = gold chain, + silver /
// cuban / pearls / medallion), ears ('' | studs | hoops | diamonds), watch ('' | sport | gold | smart).
const PROC_HAIR = {afro:{base:'buzz', k:1.5, up:0.075}, curls:{base:'buzz', k:1.13, up:0.02}, mohawk:{base:'buzz', k:1.0, up:0.06}, spiky:{base:'short', k:1.08, up:0.045}};
const PROC_HEAD = {halo:1, catears:1, horns:1, partyhat:1, viking:1, headphones:1};
const HAT_LIKE = {hat:1, backcap:1, beanie:1, bucket:1, visor:1, skimask:1, viking:1};   // a procedural hair style is hidden under these
const GLASSES_STYLES = {round:1, aviator:1, star:1, heart:1, shield:1};
const NECK_STYLES = {on:'gold', gold:'gold', silver:'silver', cuban:'cuban', pearls:'pearls', medallion:'medallion'};
const _cvA = new THREE.Vector3();

// ---- small geometry helpers ----
function cosMerge(geos) {   // merge (non-indexed) position + normal
  let n = 0; const parts = geos.map(g => { const q = g.index ? g.toNonIndexed() : g; n += q.attributes.position.count; return q; });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3); let o = 0;
  for (const q of parts) { if (!q.attributes.normal) q.computeVertexNormals(); P.set(q.attributes.position.array, o * 3); N.set(q.attributes.normal.array, o * 3); o += q.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
}
// a tube along points with a radius per point (taper), round section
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
function cosSmooth(pts, it, closed) { let P = pts; for (let k = 0; k < it; k++) P = P.map((p, i) => { const a = P[closed ? (i - 1 + P.length) % P.length : Math.max(0, i - 1)], b = P[closed ? (i + 1) % P.length : Math.min(P.length - 1, i + 1)]; return new THREE.Vector3().addScaledVector(a, 0.25).addScaledVector(p, 0.5).addScaledVector(b, 0.25); }); return P; }
const cosMat = (col, o) => Object.assign(new THREE.MeshStandardMaterial({color:col, roughness:0.4, metalness:0}), o || {});
const GOLD = () => cosMat(0xf2c24b, {metalness:1, roughness:0.25, envMapIntensity:1.5});
function cosNoise(x, y, z) { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); }
function cosVnoise(x, y, z) {   // smooth value noise
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z, s = t => t * t * (3 - 2 * t), u = s(fx), v = s(fy), w = s(fz);
  const h = (a, b, c) => cosNoise(X + a, Y + b, Z + c), l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

// ---- measuring the athlete (bind pose) ----
function cosPts(obj, filter) {
  const out = []; if (!obj) return out;
  obj.traverse(m => { if (!m.isMesh || !m.geometry.attributes.position) return; const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) { const p = (m.isSkinnedMesh ? m.getVertexPosition(i, _cvA) : _cvA.fromBufferAttribute(m.geometry.attributes.position, i)).applyMatrix4(m.matrixWorld); if (!filter || filter(p)) out.push(p.clone()); } });
  return out;
}
// the same, with each point's bones + weights (for skinning a piece like the garment it lies on)
function cosPtsSkin(obj, filter) {
  const out = []; if (!obj) return out;
  obj.traverse(m => { if (!m.isSkinnedMesh) return; const g = m.geometry, n = g.attributes.position.count, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    for (let i = 0; i < n; i++) { const p = m.getVertexPosition(i, _cvA).applyMatrix4(m.matrixWorld); if (filter && !filter(p)) continue;
      out.push({p:p.clone(), b:[0, 1, 2, 3].map(k => m.skeleton.bones[si.getComponent(i, k)]), w:[0, 1, 2, 3].map(k => sw.getComponent(i, k))}); } });
  return out;
}
// turn a model-space group into skinned meshes on the body's skeleton: every vertex copies the weights of the nearest
// source point, so the piece bends exactly like the fabric / skin under it (a rigid necklace sank into the collar when
// the shoulders moved)
function cosSkinGroup(rig, g, src) {
  const body = rig.cosBody, sk = body.skeleton, inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), out = new THREE.Group();
  const chestI = Math.max(0, sk.bones.indexOf(rig.b.chest));
  g.updateMatrixWorld(true);
  g.traverse(m => {
    if (!m.isMesh) return;
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld), pos = geo.attributes.position, n = pos.count;
    const SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i); let best = null, bd = 1e9;
      for (const q of src) { const d = q.p.distanceToSquared(v); if (d < bd) { bd = d; best = q; } }
      let tot = 0;
      for (let k = 0; k < 4; k++) { const bi = best ? sk.bones.indexOf(best.b[k]) : -1, w = best ? best.w[k] : (k ? 0 : 1);
        SI[i * 4 + k] = bi >= 0 ? bi : chestI; SW[i * 4 + k] = bi >= 0 || !best ? w : 0; tot += SW[i * 4 + k]; }
      if (tot < 1e-4) { SI[i * 4] = chestI; SW[i * 4] = 1; } else for (let k = 0; k < 4; k++) SW[i * 4 + k] /= tot;
    }
    geo.applyMatrix4(inv);
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    const sm = new THREE.SkinnedMesh(geo, m.material); sm.castShadow = m.castShadow; sm.frustumCulled = false;
    sm.position.copy(body.position); sm.quaternion.copy(body.quaternion); sm.scale.copy(body.scale);
    sm.bind(sk, body.bindMatrix); out.add(sm);
  });
  body.parent.add(out);
  return out;
}
function cosFit(rig) {
  rig.model.updateMatrixWorld(true);
  const F = {}, head = rig.b.head;
  let body = null; rig.model.traverse(o => { if (o.isSkinnedMesh && /^Body/i.test(o.name) && !body) body = o; });
  if (!body || !head) return null;
  const skull = []; { const g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, hi = body.skeleton.bones.indexOf(head);
    for (let i = 0; i < g.attributes.position.count; i++) { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
      if (w >= 0.6) skull.push(body.getVertexPosition(i, _cvA).applyMatrix4(body.matrixWorld).clone()); } }
  if (skull.length < 50) return null;
  let top = -1e9, bot = 1e9; for (const p of skull) { top = Math.max(top, p.y); bot = Math.min(bot, p.y); }
  F.top = top; F.bot = bot; F.H = top - bot;
  // the cranium as an ellipsoid: its widest row is the centre height
  let best = null;
  for (let y = top - 0.55 * F.H; y < top - 0.08 * F.H; y += 0.005 * F.H / 0.2) {
    const row = skull.filter(p => Math.abs(p.y - y) < 0.006); if (row.length < 6) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of row) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    if (!best || x1 - x0 > best.w) best = {w:x1 - x0, y, cx:(x0 + x1) / 2, cz:(z0 + z1) / 2, rx:(x1 - x0) / 2, rz:(z1 - z0) / 2};
  }
  F.E = {cx:best.cx, cy:best.y, cz:best.cz, rx:best.rx, ry:top - best.y, rz:best.rz};
  // eyes (the original sunglasses mesh)
  const sg = cosPts(rig.meshes.Sunglasses);
  if (sg.length) { const b = new THREE.Box3().setFromPoints(sg); F.eye = {cx:(b.min.x + b.max.x) / 2, cy:(b.min.y + b.max.y) / 2, z:b.min.z, w:b.max.x - b.min.x}; }
  else F.eye = {cx:F.E.cx, cy:F.E.cy - 0.03 * F.H / 0.24, z:F.E.cz - F.E.rz, w:F.E.rx * 1.9};
  // ears: the outermost skull points a little below the eyes; the lobe is their lowest point
  F.ears = [-1, 1].map(s => {
    const band = skull.filter(p => p.x * s > 0 && p.y > F.eye.cy - 0.075 * F.H / 0.24 && p.y < F.eye.cy + 0.01);
    let mx = 0; for (const p of band) mx = Math.max(mx, p.x * s);
    const ear = band.filter(p => p.x * s > mx - 0.012 * F.H / 0.24);
    let lobe = ear[0] || new THREE.Vector3(s * F.E.rx, F.eye.cy - 0.04, F.E.cz); for (const p of ear) if (p.y < lobe.y) lobe = p;
    return lobe.clone();
  });
  // left wrist (the wristbands mesh, x < 0 = the athlete's left)
  const wb = cosPts(rig.meshes.Wristbands, p => p.x < 0);
  if (wb.length) { const c = new THREE.Vector3(); wb.forEach(p => c.add(p)); c.divideScalar(wb.length); let r = 0; wb.forEach(p => r += p.distanceTo(c)); F.wrist = {c, r:r / wb.length}; }
  // the surface round the neck, per top (and the skin, for open necklines): max radius by (angle, height) bins
  const nb = rig.b.neck.getWorldPosition(new THREE.Vector3());
  F.neck = {x:nb.x, z:nb.z, y:nb.y};
  rig.cosBody = body;
  const nearNeck = p => p.y > nb.y - 0.3 && p.y < nb.y + 0.05 && Math.abs(p.x) < 0.2;
  F.skinNeckS = cosPtsSkin(body, nearNeck); F.skinNeck = F.skinNeckS.map(q => q.p);
  F.topsS = {}; F.tops = {};
  for (const [id, mn] of Object.entries(OUTFIT_MESHES.top)) { F.topsS[id] = cosPtsSkin(rig.meshes[mn], nearNeck); F.tops[id] = F.topsS[id].map(q => q.p); }
  if (F.wrist) F.wristS = cosPtsSkin(body, p => p.distanceTo(F.wrist.c) < 0.09).concat(cosPtsSkin(rig.meshes.Wristbands, p => p.distanceTo(F.wrist.c) < 0.09));
  return F;
}
// the surface round the neck axis at angle a (0 = the front, -z) and height y: the FIRST layer out from the neck (skin and
// the top lying on it, within 4.2 cm of the innermost point), its outer side - the shoulders further out don't count
function cosNeckSurf(F, pts) {
  const NA = 72, bins = new Map(), cx = F.neck.x, cz = F.neck.z;
  for (const p of pts) { const a = Math.atan2(p.x - cx, -(p.z - cz)), r = Math.hypot(p.x - cx, p.z - cz), k = (Math.round((a + Math.PI) / (2 * Math.PI) * NA) % NA) + ',' + Math.round(p.y * 100);
    let b = bins.get(k); if (!b) bins.set(k, b = []); b.push(r); }
  return (a, y) => { const ai = Math.round((a + Math.PI) / (2 * Math.PI) * NA), yi = Math.round(y * 100), rs = [];
    for (let da = -1; da <= 1; da++) for (let dy = -1; dy <= 1; dy++) { const v = bins.get((((ai + da) % NA) + NA) % NA + ',' + (yi + dy)); if (v) rs.push(...v); }
    if (!rs.length) return 0.07;
    const lo = Math.min(...rs); let r = lo; for (const v of rs) if (v < lo + 0.042 && v > r) r = v; return r; };
}

// ---- builders (model space, before attaching to a bone) ----
function cosHeadOuter(F, look) {   // the head + hair envelope accessories sit on
  const ph = PROC_HAIR[look.hair], E = F.E, k = ph ? ph.k : 1.08;
  return {cx:E.cx, cy:E.cy, cz:E.cz, rx:E.rx * k, ry:E.ry * k + (ph ? ph.up * 0.5 : 0.012), rz:E.rz * k, top:F.top + (ph ? ph.up : 0.012)};
}
// a cap over the cranium ellipsoid: azimuth (0 = front) x polar angle down to the hairline thetaMax(az); infl(dir) scales it
function cosCap(E, thetaMax, infl, NA, NT) {
  NA = NA || 64; NT = NT || 22; const P = [], I = [];
  for (let j = 0; j <= NT; j++) for (let i = 0; i < NA; i++) {
    const az = i / NA * Math.PI * 2, th = thetaMax(az) * j / NT;
    const d = new THREE.Vector3(Math.sin(th) * Math.sin(az), Math.cos(th), -Math.sin(th) * Math.cos(az)), k = infl(d, th, az);
    P.push(E.cx + d.x * E.rx * k, E.cy + d.y * E.ry * k, E.cz + d.z * E.rz * k);
  }
  for (let j = 0; j < NT; j++) for (let i = 0; i < NA; i++) { const a = j * NA + i, b = j * NA + (i + 1) % NA, c = (j + 1) * NA + (i + 1) % NA, d = (j + 1) * NA + i; I.push(a, b, d, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
// the hairline as a HEIGHT (forehead high, nape low), turned into each cap's polar limit so the face stays clear
const hairY = (E, az, lo) => E.cy + E.ry * (0.42 - (0.42 + (lo || 0.3)) * Math.pow((1 - Math.cos(az)) / 2, 0.8));
const thetaAt = (Ep, y) => Math.acos(Math.max(-0.99, Math.min(0.99, (y - Ep.cy) / Ep.ry)));
function cosHair(F, style, color) {
  const E = F.E, mat = cosMat(color, {roughness:0.92}), g = new THREE.Group();
  if (style === 'afro') {   // a round puff, centred above the head
    const A = {cx:E.cx, cy:E.cy + E.ry * 0.35, cz:E.cz + E.rz * 0.06, rx:E.rx * 1.42, ry:E.ry * 1.3, rz:E.rz * 1.38};
    g.add(new THREE.Mesh(cosCap(A, az => thetaAt(A, hairY(E, az, 0.45)), d => 1 + 0.06 * cosVnoise(d.x * 9, d.y * 9, d.z * 9) + 0.035 * cosVnoise(d.x * 24, d.y * 24, d.z * 24), 80, 30), mat));
  } else if (style === 'curls') {
    const A = {cx:E.cx, cy:E.cy + E.ry * 0.05, cz:E.cz, rx:E.rx * 1.08, ry:E.ry * 1.08, rz:E.rz * 1.08};
    g.add(new THREE.Mesh(cosCap(A, az => thetaAt(A, hairY(E, az, 0.35)), d => 1 + 0.07 * Math.abs(Math.sin(d.x * 30) * Math.sin(d.y * 30 + 1) * Math.sin(d.z * 30 + 2)) ** 0.5 + 0.03 * cosVnoise(d.x * 14, d.y * 14, d.z * 14), 96, 34), mat));
  } else if (style === 'mohawk' || style === 'spiky') {
    const geos = [], spikes = [];
    if (style === 'mohawk') for (let k = 0; k <= 11; k++) { const th = -1.05 + k / 11 * 2.9; spikes.push({th:Math.abs(th), az:th < 0 ? 0 : Math.PI, h:0.05 + 0.025 * Math.sin(k / 11 * Math.PI), r:0.017}); }
    else { let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let k = 0; k < 46; k++) spikes.push({th:Math.acos(1 - rnd() * 0.75), az:rnd() * Math.PI * 2, h:0.03 + rnd() * 0.025, r:0.012 + rnd() * 0.006}); }
    for (const S of spikes) {
      const d = new THREE.Vector3(Math.sin(S.th) * Math.sin(S.az), Math.cos(S.th), -Math.sin(S.th) * Math.cos(S.az));
      const base = new THREE.Vector3(E.cx + d.x * E.rx * 1.0, E.cy + d.y * E.ry * 1.0, E.cz + d.z * E.rz * 1.0);
      const nrm = new THREE.Vector3(d.x / E.rx, d.y / E.ry, d.z / E.rz).normalize().lerp(new THREE.Vector3(0, 1, 0.25), style === 'spiky' ? 0.3 : 0.15).normalize();
      const c = new THREE.ConeGeometry(S.r, S.h, 7, 1); c.translate(0, S.h / 2 - 0.004, 0);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm)); c.translate(base.x, base.y, base.z); geos.push(c);
    }
    g.add(new THREE.Mesh(cosMerge(geos), mat));
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}
function cosHeadwear(F, id, look) {
  const O = cosHeadOuter(F, look), g = new THREE.Group(), col = look.headColor || '#ffffff', R = Math.max(O.rx, O.rz);
  if (id === 'halo') {
    const m = new THREE.Mesh(new THREE.TorusGeometry(R * 0.78, 0.0065, 10, 48), new THREE.MeshStandardMaterial({color:0xffe27a, emissive:0xffd23f, emissiveIntensity:1.6, metalness:0.6, roughness:0.3}));
    m.rotation.x = Math.PI / 2 - 0.12; m.position.set(O.cx, O.top + 0.075, O.cz + 0.01); g.add(m);
  } else if (id === 'catears' || id === 'horns') {
    for (const s of [-1, 1]) {
      const az = s * 0.62, th = 0.62, d = new THREE.Vector3(Math.sin(th) * Math.sin(az), Math.cos(th), -Math.sin(th) * Math.cos(az));
      const base = new THREE.Vector3(O.cx + d.x * O.rx * 0.97, O.cy + d.y * O.ry * 0.97, O.cz + d.z * O.rz * 0.97);
      if (id === 'catears') {
        const outer = new THREE.ConeGeometry(0.036, 0.066, 4, 1); outer.scale(1, 1, 0.42); outer.translate(0, 0.024, 0);
        const inner = new THREE.ConeGeometry(0.023, 0.043, 4, 1); inner.scale(1, 1, 0.3); inner.translate(0, 0.02, -0.005);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0, -s * 0.3));
        for (const [gg, c] of [[outer, col], [inner, '#ff9cc2']]) { gg.applyQuaternion(q); gg.translate(base.x, base.y, base.z); g.add(new THREE.Mesh(gg, cosMat(c, {roughness:0.7}))); }
      } else {
        const pts = []; for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(new THREE.Vector3(base.x + s * 0.022 * t + s * 0.01 * t * t, base.y + 0.06 * Math.sin(t * 1.3), base.z - 0.012 * t + 0.03 * t * t)); }
        g.add(new THREE.Mesh(cosTube(pts, t => 0.014 * (1 - t) + 0.0012, 10), cosMat('#c8102e', {roughness:0.28, metalness:0.15})));
      }
    }
  } else if (id === 'partyhat') {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = col; x.fillRect(0, 0, 128, 128); x.fillStyle = '#' + trimColor(col).getHexString(); for (let i = -128; i < 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 16, 0); x.lineTo(i + 144, 128); x.lineTo(i + 128, 128); x.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.135, 28, 1, true), cosMat(0xffffff, {map:t, side:THREE.DoubleSide, roughness:0.6}));
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), cosMat('#ffffff', {roughness:1}));
    const hat = new THREE.Group(); cone.position.y = 0.0675; pom.position.y = 0.137; hat.add(cone, pom);
    hat.position.set(O.cx + 0.018, O.top - 0.015, O.cz); hat.rotation.z = -0.22; g.add(hat);
  } else if (id === 'viking') {
    const steel = cosMat('#9aa3ad', {metalness:0.9, roughness:0.32, envMapIntensity:1.3}), brass = cosMat('#c9a227', {metalness:1, roughness:0.3});
    const D = {cx:O.cx, cy:O.cy, cz:O.cz, rx:O.rx * 1.04, ry:O.ry * 1.04 + 0.006, rz:O.rz * 1.04}, rimY = F.E.cy + F.E.ry * 0.36;   // (the rim sits on the brow)
    const rimTh = thetaAt(D, rimY), rim = th => new THREE.Vector3(Math.sin(rimTh), Math.cos(rimTh), 0);
    g.add(new THREE.Mesh(cosCap(D, () => rimTh, () => 1, 48, 16), steel));
    const band = []; for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; band.push(new THREE.Vector3(D.cx + Math.sin(a) * Math.sin(rimTh) * D.rx * 1.02, D.cy + Math.cos(rimTh) * D.ry, D.cz - Math.cos(a) * Math.sin(rimTh) * D.rz * 1.02)); }
    g.add(new THREE.Mesh(cosTube(band, 0.009, 8, true), brass));
    const ridge = []; for (let k = 0; k <= 20; k++) { const th = -1.5 + 3 * k / 20; ridge.push(new THREE.Vector3(O.cx, O.cy + Math.cos(th) * O.ry * 1.06 + 0.006, O.cz - Math.sin(th) * O.rz * 1.06)); }
    g.add(new THREE.Mesh(cosTube(ridge, 0.006, 8), brass));
    for (const s of [-1, 1]) { const pts = [], hy = rimY + 0.03; for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push(new THREE.Vector3(O.cx + s * (O.rx * 0.92 + 0.065 * t), hy + 0.1 * t * t - 0.01 * t, O.cz - 0.02 * t)); }
      g.add(new THREE.Mesh(cosTube(pts, t => 0.017 * (1 - t) + 0.0015, 10), cosMat('#f3ead2', {roughness:0.5}))); }
  } else if (id === 'headphones') {
    const pad = cosMat('#1b1d22', {roughness:0.6}), shell = cosMat(col, {roughness:0.35, metalness:0.2});
    const arc = []; for (let k = 0; k <= 24; k++) { const a = -Math.PI / 2 + Math.PI * k / 24; arc.push(new THREE.Vector3(O.cx + Math.sin(a) * O.rx * 1.06, O.cy + Math.cos(a) * O.ry * 1.06 + 0.004, O.cz + 0.008)); }
    g.add(new THREE.Mesh(cosTube(arc, 0.008, 10), shell));
    for (const s of [-1, 1]) {
      const ear = F.ears[s < 0 ? 0 : 1], cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 28), shell), cushion = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 8, 28), pad);
      cup.rotation.z = Math.PI / 2; cushion.rotation.y = Math.PI / 2;
      const x = ear.x + s * 0.02; cup.position.set(x + s * 0.008, ear.y + 0.02, ear.z); cushion.position.set(x - s * 0.004, ear.y + 0.02, ear.z); g.add(cup, cushion);
    }
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}
// ray casts out from the neck axis against the top + body (bind pose): the first layer hit and the outer side of the
// fabric within 4.2 cm of it (the vertex bins were too sparse on the coarse garment meshes: the chain dipped inside)
function cosNeckRay(rig, look) {
  const F = rig.cosFit, N = F.neck, targets = [], rc = new THREE.Raycaster();
  const tm = rig.meshes[OUTFIT_MESHES.top[look.top in OUTFIT_MESHES.top ? look.top : 'tee']];
  if (tm) tm.traverse(o => { if (o.isMesh) targets.push(o); }); if (rig.cosBody) targets.push(rig.cosBody);
  const vis = targets.map(o => o.visible); targets.forEach(o => { o.visible = true; });
  const f = (a, y) => {
    rc.set(new THREE.Vector3(N.x, y, N.z), new THREE.Vector3(Math.sin(a), 0, -Math.cos(a))); rc.far = 0.3;
    const hits = rc.intersectObjects(targets, false); if (!hits.length) return 0.08;
    let r = hits[0].distance; for (const h of hits) if (h.distance < hits[0].distance + 0.042) r = Math.max(r, h.distance); return r;
  };
  // v2.11.2: straight DOWN onto the shoulders at a horizontal radius from the neck axis (from below the head): the
  // height where a chain resting on the base of the neck lies
  const down = (a, rr) => {
    rc.set(new THREE.Vector3(N.x + Math.sin(a) * rr, N.y + 0.045, N.z - Math.cos(a) * rr), new THREE.Vector3(0, -1, 0)); rc.far = 0.25;
    const hits = rc.intersectObjects(targets, false); return hits.length ? hits[0].point.y : N.y - 0.03;
  };
  return {f, down, done:() => targets.forEach((o, i) => { o.visible = vis[i]; })};
}
function cosNecklace(F, style, look, rig) {
  // v2.11.2 (owner: the chain sat across the shoulders at the back): it rests on the BASE OF THE NECK - round the back and
  // sides it lies on the shoulders just outside the neck (rays cast down onto the top / skin), and only the front
  // section drops onto the chest (rays cast out from the neck axis, the first layer's outer side)
  const pts = (F.tops[look.top] || []).concat(F.skinNeck), N = F.neck, ray = rig ? cosNeckRay(rig, look) : null, surf = ray ? ray.f : cosNeckSurf(F, pts);
  let rn = 0, nn = 0; for (const p of F.skinNeck) if (p.y > N.y && p.y < N.y + 0.05) { rn += Math.hypot(p.x - N.x, p.z - N.z); nn++; }
  rn = nn ? rn / nn : 0.055;   // the neck's radius
  const drop = style === 'pearls' ? 0.085 : style === 'medallion' ? 0.14 : style === 'cuban' ? 0.1 : 0.12, A0 = 0.95;   // (front sector: |a| < A0)
  const lift = style === 'cuban' ? 0.006 : style === 'pearls' ? 0.0055 : 0.0035;
  const ringR = a => rn + 0.012 + 0.006 * Math.max(0, Math.cos(a));   // the rest ring, a little roomier toward the front
  // (each downward hit is kept to a band round the neck base; behind the neck the back is near-vertical, so a ray there slid
  // down to the shoulder blades and made a W - the back keeps the shoulders' height and wraps the neck at it)
  const yOn = a => Math.min(N.y + 0.03, Math.max(N.y - 0.05, ray ? ray.down(a, ringR(a)) : N.y - 0.02)) + lift;
  const B0 = 1.9, yB = (yOn(B0) + yOn(-B0)) / 2;
  const ySide = (yOn(A0) + yOn(-A0)) / 2, path = [];
  for (let k = 0; k < 96; k++) {
    const a = -Math.PI + k / 96 * Math.PI * 2;
    if (Math.abs(a) >= B0) { const y = yB, r = Math.max(ringR(a), Math.min(surf(a, y) + lift, rn + 0.035)); path.push(new THREE.Vector3(N.x + Math.sin(a) * r, y, N.z - Math.cos(a) * r)); continue; }
    if (Math.abs(a) >= A0) { const r = ringR(a) + lift * 0.5; path.push(new THREE.Vector3(N.x + Math.sin(a) * r, yOn(a), N.z - Math.cos(a) * r)); continue; }
    const u = 1 - Math.abs(a) / A0, y = ySide - drop * Math.pow(Math.sin(u * Math.PI / 2), 1.3);
    const r = Math.max(surf(a, y) + lift, ringR(a));
    path.push(new THREE.Vector3(N.x + Math.sin(a) * r, y, N.z - Math.cos(a) * r));
  }
  if (ray) ray.done();
  const P = cosSmooth(path, 6, true), g = new THREE.Group();
  const mat = style === 'silver' ? cosMat('#dfe3e8', {metalness:1, roughness:0.22, envMapIntensity:1.5}) : style === 'pearls' ? cosMat('#f7f1e8', {roughness:0.22, metalness:0.08, envMapIntensity:1.6}) : GOLD();
  if (style === 'pearls') {
    const geos = []; let acc = 0;
    for (let i = 0; i < P.length; i++) { const d = P[i].distanceTo(P[(i + 1) % P.length]); acc += d; if (acc >= 0.0085) { acc = 0; const s = new THREE.SphereGeometry(0.0042, 10, 8); s.translate(P[i].x, P[i].y, P[i].z); geos.push(s); } }
    g.add(new THREE.Mesh(cosMerge(geos), mat));
  } else {
    const r0 = style === 'cuban' ? 0.0042 : 0.0022, L = P.length;
    g.add(new THREE.Mesh(cosTube(P, (t, i) => r0 * (1 + 0.28 * Math.abs(Math.sin(i * 2.3))), 8, true), mat));   // (link bumps)
    if (style === 'medallion') {
      const front = P.reduce((b, p) => (p.y < b.y ? p : b)), out = new THREE.Vector3(front.x - N.x, 0, front.z - N.z).normalize();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.004, 32), GOLD()), rim = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0022, 8, 32), GOLD());
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.008), cosMat('#2ec27e', {roughness:0.08, metalness:0.2, envMapIntensity:2}));
      const md = new THREE.Group(); disc.rotation.x = Math.PI / 2; md.add(disc, rim, gem); gem.position.z = -0.003;
      md.position.copy(front).addScaledVector(out, 0.006); md.position.y -= 0.024; md.lookAt(md.position.clone().add(out.clone().multiplyScalar(-1)));
      g.add(md);
    }
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}
function cosGlasses(F, style) {
  const e = F.eye, g = new THREE.Group(), z = e.z - 0.004, dx = e.w * 0.25, cy = e.cy;
  const frameCol = {round:'#c9a227', aviator:'#d4af37', star:'#ff4fa3', heart:'#e11d48', shield:'#15171c'}[style];
  const lensCol = {round:'#2a2f3a', aviator:'#3b5d3a', star:'#ff9ad5', heart:'#ff5c8a', shield:'#7b5cff'}[style];
  const frame = cosMat(frameCol, {metalness:style === 'round' || style === 'aviator' ? 1 : 0.1, roughness:0.3});
  const lens = new THREE.MeshStandardMaterial({color:lensCol, metalness:0.4, roughness:0.08, transparent:true, opacity:0.82, envMapIntensity:1.6});
  const outline = (s) => {   // lens outline (local, around the lens centre), s = +-1 (mirrors)
    const O = [];
    for (let k = 0; k < 40; k++) {
      const a = k / 40 * Math.PI * 2;
      if (style === 'round') O.push([Math.cos(a) * 0.02, Math.sin(a) * 0.02]);
      else if (style === 'aviator') { const r = 0.021 + 0.004 * Math.sin(a) * -1; O.push([Math.cos(a) * 0.022, Math.sin(a) * r * (Math.sin(a) < 0 ? 1.15 : 0.8) - 0.002]); }
      else if (style === 'star') { const rr = (k % 4 < 2 ? 0.026 : 0.012), b = k / 40 * Math.PI * 2 + Math.PI / 2; O.push([Math.cos(b) * rr, Math.sin(b) * rr]); }
      else if (style === 'heart') { const t = a; O.push([0.0013 * 16 * Math.sin(t) ** 3, 0.0013 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); }
    }
    return style === 'star' ? O.filter((p, i) => i % 2 === 0) : O;
  };
  if (style === 'shield') {   // one wrap-round lens
    const P = [], I = [], NX = 24;
    for (let i = 0; i <= NX; i++) for (const yy of [-0.016, 0.018]) { const u = -1 + 2 * i / NX, x = e.cx + u * e.w * 0.62; P.push(x, cy + yy - 0.004 * u * u, z + 0.03 * u * u); }
    for (let i = 0; i < NX; i++) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setIndex(I); sg.computeVertexNormals();
    g.add(new THREE.Mesh(sg, Object.assign(lens.clone(), {side:THREE.DoubleSide})));
    const top = []; for (let i = 0; i <= NX; i++) { const u = -1 + 2 * i / NX; top.push(new THREE.Vector3(e.cx + u * e.w * 0.62, cy + 0.019 - 0.004 * u * u, z + 0.03 * u * u)); }
    g.add(new THREE.Mesh(cosTube(top, 0.0028, 8), frame));
  } else {
    for (const s of [-1, 1]) {
      const cx = e.cx + s * dx, O = outline(s).map(([x, y]) => [x * (style === 'aviator' ? -s * -1 : 1), y]);
      const ring = O.map(([x, y]) => new THREE.Vector3(cx + x, cy + y, z));
      g.add(new THREE.Mesh(cosTube(ring, 0.0024, 7, true), frame));
      const sh = new THREE.Shape(O.map(([x, y]) => new THREE.Vector2(x, y))), lg = new THREE.ShapeGeometry(sh, 6); lg.translate(cx, cy, z + 0.0008);
      g.add(new THREE.Mesh(lg, Object.assign(lens.clone(), {side:THREE.DoubleSide})));
    }
    const br = []; for (let k = 0; k <= 8; k++) { const t = k / 8; br.push(new THREE.Vector3(e.cx - dx + 0.02 + t * (2 * dx - 0.04), cy + 0.006 + 0.004 * Math.sin(t * Math.PI), z)); }
    g.add(new THREE.Mesh(cosTube(br, 0.0018, 6), frame));
  }
  for (const s of [-1, 1]) {   // temples back to the ears
    const ear = F.ears[s < 0 ? 0 : 1], x0 = e.cx + s * e.w * (style === 'shield' ? 0.62 : 0.5);
    const T = [new THREE.Vector3(x0, cy + 0.004, z + 0.006), new THREE.Vector3(ear.x + s * 0.004, cy + 0.006, (z + ear.z) / 2), new THREE.Vector3(ear.x + s * 0.002, ear.y + 0.03, ear.z + 0.01)];
    g.add(new THREE.Mesh(cosTube(cosSmooth(T, 0, false), 0.0019, 6), frame));
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return g;
}
function cosEarrings(F, style) {
  const g = new THREE.Group();
  for (const lobe of F.ears) {
    const s = Math.sign(lobe.x) || 1, p = lobe.clone(); p.x += s * 0.002; p.y -= 0.003;
    let m;
    if (style === 'studs') { m = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 12, 8), GOLD()); m.position.copy(p); }
    else if (style === 'diamonds') { m = new THREE.Mesh(new THREE.OctahedronGeometry(0.0048), new THREE.MeshStandardMaterial({color:0xe9f6ff, metalness:0.3, roughness:0.02, envMapIntensity:3, emissive:0x223344})); m.position.copy(p); m.rotation.y = 0.6; }
    else { m = new THREE.Mesh(new THREE.TorusGeometry(0.0095, 0.0013, 8, 28), GOLD()); m.rotation.y = Math.PI / 2; m.position.copy(p); m.position.y -= 0.0095; }
    g.add(m);
  }
  return g;
}
function cosWatch(F, style, rig) {
  if (!F.wrist) return null;
  const g = new THREE.Group(), c = F.wrist.c, r = F.wrist.r;
  const fa = rig.b['forearm.L'].getWorldPosition(new THREE.Vector3()), hd = rig.b['hand.L'].getWorldPosition(new THREE.Vector3());
  const ax = hd.sub(fa).normalize(), outv = new THREE.Vector3(-1, 0, 0).addScaledVector(ax, ax.x).normalize();
  const bandCol = {sport:'#16181d', gold:'#d4af37', smart:'#202329'}[style], caseCol = {sport:'#16181d', gold:'#e5c04f', smart:'#2b2e35'}[style];
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.016, 28, 1, true), cosMat(bandCol, {side:THREE.DoubleSide, roughness:style === 'gold' ? 0.3 : 0.7, metalness:style === 'gold' ? 1 : 0}));
  band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax); band.position.copy(c); g.add(band);
  const face = new THREE.Group();
  const cs = style === 'smart' ? new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.007, 0.03), cosMat(caseCol, {roughness:0.3, metalness:0.5}))
    : new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.007, 28), cosMat(caseCol, {roughness:0.28, metalness:style === 'gold' ? 1 : 0.3}));
  const scr = style === 'smart' ? new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.001, 0.026), new THREE.MeshStandardMaterial({color:0x0a0f1a, emissive:0x3fd0ff, emissiveIntensity:0.9}))
    : new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.001, 28), cosMat(style === 'gold' ? '#fbf6e9' : '#c6ff4a', {roughness:0.4}));
  scr.position.y = 0.0038; face.add(cs, scr);
  face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), outv); face.position.copy(c).addScaledVector(outv, r + 0.006); g.add(face);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}

// ---- applying a look ----
function cosAttach(rig, g, bone) { rig.model.add(g); g.updateMatrixWorld(true); bone.attach(g); return g; }
function cosApply(rig, look) {
  if (!rig.cosFit) return;
  const F = rig.cosFit; rig.cos = rig.cos || {};
  const want = {
    hair:PROC_HAIR[look.hair] && !HAT_LIKE[look.headwear] ? 'hair:' + look.hair + ':' + (look.hairColor || '') : '',
    head:PROC_HEAD[look.headwear] ? 'head:' + look.headwear + ':' + look.hair + ':' + (look.headColor || '') : '',
    neck:NECK_STYLES[look.chain] ? 'neck:' + NECK_STYLES[look.chain] + ':' + look.top : '',
    glasses:GLASSES_STYLES[look.glasses] ? 'glasses:' + look.glasses : '',
    ears:['studs', 'hoops', 'diamonds'].includes(look.ears) ? 'ears:' + look.ears : '',
    watch:['sport', 'gold', 'smart'].includes(look.watch) ? 'watch:' + look.watch : ''
  };
  for (const [slot, key] of Object.entries(want)) {
    const cur = rig.cos[slot];
    if (cur && cur.key === key) continue;
    if (cur) { cur.g.parent && cur.g.parent.remove(cur.g); cur.g.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } }); delete rig.cos[slot]; }
    if (!key || !rig.cosAtRest) continue;   // (only built at the bind pose: the constructor's setLook)
    const v = key.split(':')[1];
    let g = null, bone = rig.b.head;
    if (slot === 'hair') g = cosHair(F, v, look.hairColor || '#2b1d14');
    else if (slot === 'head') g = cosHeadwear(F, v, look);
    else if (slot === 'neck') { g = cosNecklace(F, v, look, rig); bone = rig.b.chest; }
    else if (slot === 'glasses') g = cosGlasses(F, v);
    else if (slot === 'ears') g = cosEarrings(F, v);
    else if (slot === 'watch') { g = cosWatch(F, v, rig); bone = rig.b['forearm.L']; }
    if (g && (slot === 'neck' || slot === 'watch') && rig.cosBody) {   // skinned like the garment / wrist under it
      const src = slot === 'neck' ? (F.topsS[look.top] || []).concat(F.skinNeckS).filter(q => { const k = q.w.indexOf(Math.max(...q.w)); return q.b[k] && !/arm|hand|clavicle/i.test(q.b[k].name); }) : F.wristS || [];
      if (src.length) { rig.cos[slot] = {key, g:cosSkinGroup(rig, g, src)}; continue; }
    }
    if (g) rig.cos[slot] = {key, g:cosAttach(rig, g, bone)};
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
