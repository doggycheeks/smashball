// ======================= EFFECTS + CINEMATIC CAMERA =======================
// Ball trail (fading ribbon at speed), bounce squash, dust puffs on bounces, camera shake on hard
// hits, serve close-ups, a match-point banner, and a slow-motion orbit "replay" when the match is won.
const FX = {trail:[], shake:0, squash:0, slowmo:1, finale:null, matchPoint:false};

// ---- ball trail: camera-facing ribbon with per-vertex alpha
const TRAIL_N = 22;
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage));
{ const idx = []; for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trailGeo.setIndex(idx); }
const trailMesh = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({vertexColors:true, transparent:true, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending}));
trailMesh.frustumCulled = false; scene.add(trailMesh);

// ---- dust puffs (pooled points)
function puffTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const PUFF_N = 64;
const puffGeo = new THREE.BufferGeometry();
puffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFF_N * 3), 3).setUsage(THREE.DynamicDrawUsage));
puffGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PUFF_N * 4), 4).setUsage(THREE.DynamicDrawUsage));
const puffs = new THREE.Points(puffGeo, new THREE.PointsMaterial({size:0.22, map:puffTexture(), vertexColors:true, transparent:true, depthWrite:false, sizeAttenuation:true}));
puffs.frustumCulled = false; scene.add(puffs);
const puffState = Array.from({length:PUFF_N}, () => ({life:0, x:0, y:0, z:0, vx:0, vy:0, vz:0, s:1}));
let puffNext = 0;

function fxBounce(x, z, impact) {
  FX.squash = 0.075 * Math.min(1, impact / 6);
  const n = Math.round(clamp(impact * 1.2, 2, 8));
  for (let i = 0; i < n; i++) {
    const p = puffState[puffNext]; puffNext = (puffNext + 1) % PUFF_N;
    const a = Math.random() * Math.PI * 2, sp = 0.3 + Math.random() * 0.5;
    Object.assign(p, {life:1, x, y:0.03, z, vx:Math.cos(a) * sp, vy:0.25 + Math.random() * 0.3, vz:Math.sin(a) * sp, s:1});
  }
}
function fxHit(info) {
  const p = info && info.power || 0;
  if (p > 0.6 || (info && info.type === 'overhead')) FX.shake = Math.max(FX.shake, 0.035 * p + (info.type === 'overhead' ? 0.03 : 0));
}

function fxUpdate(dt, ballPos, ballSpeed) {
  fxTrailStep(dt, ballPos, ballSpeed, FX.trailStyle, Match.state === 'rally');
  // squash: briefly flatten the ball when it hits the court
  if (FX.squash > 0) { FX.squash -= dt; const k = Math.max(0, FX.squash) / 0.075; ballRoot.scale.set(1 + 0.2 * k, 1 - 0.3 * k, 1 + 0.2 * k); }
  else ballRoot.scale.set(1, 1, 1);
  fxPuffStep(dt);
  FX.shake = Math.max(0, FX.shake - dt * 0.15);
  if (typeof vfxUpdate === 'function') vfxUpdate(dt, ballPos);
}
// v2.11.2 the trail as its own step (the Customize effect showcase drives it too, with its own ball)
function fxTrailStep(dt, ballPos, ballSpeed, style, rally, force) {
  // the trail's points are kept every 1/60 s of game time (the head follows the ball every frame), so it is the same
  // length at any frame rate: one point per frame made it 2x longer at 30 FPS, 4x at 15 and half as long at 120
  const T = FX.trail, step = 1 / 60;
  if (!T.length) { T.push(ballPos.clone()); FX.trailAcc = 0; }
  else {
    FX.trailAcc = (FX.trailAcc || 0) + Math.max(0, dt || 0);
    let n = Math.floor(FX.trailAcc / step);
    if (n > 0) {
      FX.trailAcc -= n * step; n = Math.min(n, TRAIL_N);
      const from = T[0].clone();
      for (let k = 1; k <= n; k++) T.unshift(from.clone().lerp(ballPos, k / n));
    } else T[0].copy(ballPos);
    if (T.length > TRAIL_N) T.length = TRAIL_N;
  }
  const ts = TRAILS[style];   // v2.10 the last hitter's trail cosmetic (look.ballTrail)
  const show = S.trail === 'off' && !force ? 0 : clamp((ballSpeed - (ts ? 3 : 7)) / (ts ? 5 : 8), 0, 1) * (rally ? 1 : 0.4);
  const tw = ts ? (ts.width || 2.1) : 0.9, fe = ts && ts.fade || 1.5, now = performance.now() / 1000;
  const blend = ts && !ts.additive ? THREE.NormalBlending : THREE.AdditiveBlending;   // (v2.10 a coloured trail washed out to white when added onto a bright court)
  if (trailMesh.material.blending !== blend) { trailMesh.material.blending = blend; trailMesh.material.toneMapped = !ts; trailMesh.material.needsUpdate = true; }
  const pos = trailGeo.attributes.position.array, col = trailGeo.attributes.color.array;
  const cam = FX.cam || camera;
  for (let i = 0; i < TRAIL_N; i++) {
    const p = FX.trail[Math.min(i, FX.trail.length - 1)], q = FX.trail[Math.min(i + 1, FX.trail.length - 1)];
    const dir = _fxv1.subVectors(p, q); if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1);
    const toCam = _fxv2.subVectors(cam.position, p).normalize();
    const side = dir.cross(toCam).normalize().multiplyScalar(BALL_R * tw * (1 - i / TRAIL_N));
    let jx = 0, jy = 0; if (ts && ts.jitter && i > 1) { jx = (Math.random() - 0.5) * ts.jitter; jy = (Math.random() - 0.5) * ts.jitter; }
    pos.set([p.x + side.x + jx, p.y + side.y + jy, p.z + side.z, p.x - side.x + jx, p.y - side.y + jy, p.z - side.z], i * 6);
    const al = show * (ts ? 0.85 : 0.55) * (1 - i / TRAIL_N) ** fe;
    if (ts) { const c = ts.col(i / TRAIL_N, now); col.set([c.r, c.g, c.b, al, c.r, c.g, c.b, al], i * 8); }
    else col.set([1, 0.95, 0.7, al, 1, 0.95, 0.7, al], i * 8);
  }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.color.needsUpdate = true;
  if (ts && show > 0.3 && ts.fx) ts.fx(ballPos);   // (v2.12 particles.js)
}
function fxPuffStep(dt) {
  const pp = puffGeo.attributes.position.array, pc = puffGeo.attributes.color.array;
  const dusty = MapFX.id === 'beach' ? [0.95, 0.86, 0.7] : MapFX.id === 'gym' ? [0.85, 0.82, 0.76] : [0.92, 0.9, 0.85];
  for (let i = 0; i < PUFF_N; i++) {
    const p = puffState[i];
    if (p.life > 0) {
      p.life -= dt * 1.6; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vx *= 0.92; p.vz *= 0.92; p.vy *= 0.9;
    }
    pp[i * 3] = p.x; pp[i * 3 + 1] = p.y; pp[i * 3 + 2] = p.z;
    pc.set([dusty[0], dusty[1], dusty[2], Math.max(0, p.life) * 0.35], i * 4);
  }
  puffGeo.attributes.position.needsUpdate = true; puffGeo.attributes.color.needsUpdate = true;
}
const _fxv1 = new THREE.Vector3(), _fxv2 = new THREE.Vector3();

// ---- camera director: follow, serve close-up, shake, finale orbit
function directCamera(cam, view, dt, splitScreen) {
  if (typeof specWalkCamera === 'function' && specWalkCamera(cam, dt)) return;   // (v2.18.1 a spectator on foot, first person)
  // v2.0: a view follows its local player(s) (local doubles: both teammates share one camera)
  const side = view.side, s = side === 0 ? 1 : -1, ps = (view.idxs || [side]).map(i => Sim.players[i]).filter(Boolean);
  // (depth: the deepest player of the team, so a doubles partner at the baseline stays in view when you go up to the net)
  const team = Sim.players.filter(p => p.side === side);
  const a = {pos:{x:ps.reduce((t, p) => t + p.pos.x, 0) / (ps.length || 1) * (team.length > 1 ? 0.6 : 1), z:Math.max(...(team.length ? team : ps).map(p => p.pos.z * s), HL * (team.length > 1 ? 1 : 0)) * s}};
  // gentle follow: drifts with the player sideways and a little toward the net when they move up
  const cd = clamp(S.camDist || 1, 0.75, 1.5);   // (v2.2 Settings -> Camera distance)
  const back = 5.4 * cd, high = 3.3 * Math.pow(cd, 0.8), fly = Math.max(0, ...ps.map(p => p.alt || 0));   // (v2.17 the camera rises with a flyer)
  const tx = a.pos.x * 0.5, tz = s * (HL + back) + (a.pos.z - s * HL) * 0.3, ty = high + Math.max(0, (s * a.pos.z - HL)) * 0.15 + fly;
  cam.userData.base = cam.userData.base || new THREE.Vector3(tx, ty, tz);
  const b = cam.userData.base;
  b.x += (tx - b.x) * Math.min(1, dt * 3); b.y += (ty - b.y) * Math.min(1, dt * 3); b.z += (tz - b.z) * Math.min(1, dt * 2);
  cam.position.copy(b);
  let look = new THREE.Vector3(a.pos.x * 0.25, 0.3 + fly * 0.8, -s * 2);
  let fov = 50;
  // (v2.8.0: no serve close-up at all, owner: it got in the way of aiming)
  // v2.2 walkout intro: in front of the featured player, a slow swing around them
  if (FX.intro && !splitScreen) {
    const p = Sim.players[FX.intro.idx];
    if (p) {
      const tt = (performance.now() - FX.intro.t0) / 1000, ang = 0.45 - tt * 0.22, d = 2.5 * BODY_S / 0.92;
      cam.position.set(p.pos.x + Math.sin(ang) * d, 1.3 * BODY_S + 0.15, p.pos.z + p.facing * Math.cos(ang) * d);
      look = new THREE.Vector3(p.pos.x, 1.05 * BODY_S, p.pos.z); fov = 40;
    }
  }
  // finale: slow-motion orbit around the match winner
  if (FX.finale && !splitScreen && S.cine !== 'off') {
    const f = FX.finale, w = Sim.players.find(p => p.side === f.winner && localSides().includes(p.idx)) || Sim.players.find(p => p.side === f.winner);
    f.t += dt;
    const ang = f.a0 + f.t * 0.55, r = 3.2;
    cam.position.set(w.pos.x + Math.sin(ang) * r, 1.55, w.pos.z + Math.cos(ang) * r);
    look = new THREE.Vector3(w.pos.x, 1.15, w.pos.z); fov = 38;
  }
  // v2.18 replays: a broadcast side camera on the ball · long rallies: the match camera swings to a livelier angle
  if (FX.replay && !splitScreen && typeof replayCamera === 'function') fov = replayCamera(cam, look);
  else if (!splitScreen && typeof rallyCamera === 'function') fov += rallyCamera(cam, look, s, dt, a.pos.x);
  if (FX.shake > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(FX.shake * 2));
  cam.lookAt(look);
  if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
  FX.cam = cam;
}

// ======================= VFX: bursts + rings (signature moves, cosmetic effects) =======================
// (v2.15: the Arcade style's hit sparks, bounce rings, power-shot glow and point confetti went with the style)
const VFX = {sparks:[], rings:[], conf:[]};
const SPARK_N = 220, CONF_N = 160;
function vfxPoints(n, size, additive, map) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
  const p = new THREE.Points(g, new THREE.PointsMaterial({size, map:map || null, vertexColors:true, transparent:true, depthWrite:false,
    blending:additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation:true}));
  p.frustumCulled = false; scene.add(p); return p;
}
const sparkPts = vfxPoints(SPARK_N, 0.14, true, puffTexture()), confPts = vfxPoints(CONF_N, 0.07, false, null);
for (let i = 0; i < SPARK_N; i++) VFX.sparks.push({life:0, x:0, y:-9, z:0, vx:0, vy:0, vz:0, c:new THREE.Color()});
for (let i = 0; i < CONF_N; i++) VFX.conf.push({life:0, x:0, y:-9, z:0, vx:0, vy:0, vz:0, ph:0, c:new THREE.Color()});
let sparkNext = 0, confNext = 0;
// v2.12 rings: a soft glowing band (a painted texture) instead of a hard flat annulus
function ringTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0.62, 'rgba(255,255,255,0)'); g.addColorStop(0.8, 'rgba(255,255,255,.35)'); g.addColorStop(0.88, 'rgba(255,255,255,1)'); g.addColorStop(0.93, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ringGeo = new THREE.PlaneGeometry(2.2, 2.2), ringTex = ringTexture();
for (let i = 0; i < 14; i++) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({map:ringTex, color:0xffffff, transparent:true, opacity:0, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending, toneMapped:false}));
  m.visible = false; m.frustumCulled = false; scene.add(m); VFX.rings.push({m, life:0, max:0.3, size:1, flat:false});
}

// v2.12 a burst: hot streaks that stretch with their speed, glowing embers and a flash (particles.js)
function vfxBurst(p, col, n, speed, up) {
  const hot = phot(col, 0.6), c1 = pcol(col, 0);
  for (let i = 0; i < n; i++) {
    const d = pDir(), v = speed * pRnd(0.35, 1);
    PFX.spawn({x:p.x, y:p.y, z:p.z, vx:d[0] * v, vy:Math.abs(d[1]) * v * (up || 0.8) + 0.5, vz:d[2] * v, life:pRnd(0.35, 0.8),
      tex:PT.spark, w:0.05, h:0.018, stretch:0.05, c0:hot, c1, grav:5.5, drag:1.3});
  }
  for (let i = 0; i < Math.ceil(n / 4); i++) { const d = pDir(), v = speed * pRnd(0.15, 0.55);
    PFX.spawn({x:p.x, y:p.y, z:p.z, vx:d[0] * v, vy:d[1] * v + 0.4, vz:d[2] * v, life:pRnd(0.4, 0.9), tex:PT.ember, size:0.06, size1:0.012, c0:hot, c1, grav:1.8, drag:1.5}); }
  PFX.spawn({x:p.x, y:p.y, z:p.z, life:0.2, tex:PT.glow, size:0.3 + n * 0.008, size1:0.08, c0:phot(col, 0.4, 0.85), c1:pcol(col, 0)});
}
function vfxRing(p, col, size, flat, life) {
  const r = VFX.rings.reduce((a, b) => (b.life < a.life ? b : a));
  Object.assign(r, {life:1, max:life || 0.32, size, flat});
  r.m.position.set(p.x, flat ? 0.02 : p.y, p.z); r.m.material.color.set(col); r.m.visible = true;
  if (flat) r.m.rotation.set(-Math.PI / 2, 0, 0);
}
// v2.2 a signature move: a big burst + ring in the move's colour
function vfxSig(id) {
  const sg = SIGS[id] || SIGS.super, p = Sim.ball.p;
  vfxBurst(p, sg.col, 60, 7, 1.2); vfxRing(p, sg.col, 1.8, false, 0.5); vfxRing(p, 0xffffff, 1.1, false, 0.35);
}
function vfxUpdate(dt, ballPos) {
  const cam = FX.cam || camera;
  PFX.update(dt);   // v2.12 the particle engine (particles.js)
  cosWalkUpdate(dt);   // v2.10
  const sp = sparkPts.geometry.attributes.position.array, sc = sparkPts.geometry.attributes.color.array;
  for (let i = 0; i < SPARK_N; i++) {
    const s = VFX.sparks[i];
    if (s.life > 0) { s.life -= dt * 2.4; s.vy -= 6 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.vx *= 0.94; s.vz *= 0.94; if (s.y < 0.02) { s.y = 0.02; s.vy *= -0.3; } }
    const a = Math.max(0, s.life);
    sp[i * 3] = s.x; sp[i * 3 + 1] = s.life > 0 ? s.y : -9; sp[i * 3 + 2] = s.z;
    sc[i * 4] = s.c.r; sc[i * 4 + 1] = s.c.g; sc[i * 4 + 2] = s.c.b; sc[i * 4 + 3] = a * a;
  }
  sparkPts.geometry.attributes.position.needsUpdate = true; sparkPts.geometry.attributes.color.needsUpdate = true;
  const cp = confPts.geometry.attributes.position.array, cc = confPts.geometry.attributes.color.array;
  for (let i = 0; i < CONF_N; i++) {
    const c = VFX.conf[i];
    if (c.life > 0) { c.life -= dt * 0.45; c.vy = Math.max(c.vy - 7 * dt, -0.9); c.ph += dt * 9; c.x += (c.vx + Math.sin(c.ph) * 0.4) * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.vx *= 0.97; c.vz *= 0.97; if (c.y < 0.03) { c.y = 0.03; c.vx = c.vz = 0; } }
    cp[i * 3] = c.x; cp[i * 3 + 1] = c.life > 0 ? c.y : -9; cp[i * 3 + 2] = c.z;
    cc[i * 4] = c.c.r; cc[i * 4 + 1] = c.c.g; cc[i * 4 + 2] = c.c.b; cc[i * 4 + 3] = Math.min(1, c.life * 3);
  }
  confPts.geometry.attributes.position.needsUpdate = true; confPts.geometry.attributes.color.needsUpdate = true;
  for (const r of VFX.rings) {
    if (r.life <= 0) { r.m.visible = false; continue; }
    r.life -= dt / r.max; const k = 1 - Math.max(0, r.life);
    r.m.scale.setScalar(r.size * (0.15 + 0.85 * (1 - (1 - k) * (1 - k))));
    r.m.material.opacity = Math.max(0, r.life) * 0.9;
    if (!r.flat) r.m.quaternion.copy(cam.quaternion);
  }
}

// ======================= v2.10 COSMETIC EFFECTS: ball trails, point-win effects, walkout effects =======================
// All from the looks (they travel online): look.ballTrail colours the trail after that player's hits, look.winFx plays
// where they stand when their team wins a point, look.walkFx surrounds them in their walkout intro.
const _tc = new THREE.Color();
const TRAILS = {   // col: the ribbon's colour along it (u 0 head .. 1 tail); fx(p): particles shed at the ball each frame
  ice:{col:(u) => _tc.setRGB(0.35 + 0.6 * (1 - u), 0.8 + 0.2 * (1 - u), 1), fx:p => {
    if (Math.random() < 0.6) PFX.spawn({x:p.x + pRnd(-0.03, 0.03), y:p.y + pRnd(-0.03, 0.03), z:p.z + pRnd(-0.03, 0.03), vy:-0.25, life:pRnd(0.5, 0.9), tex:PT.star, size:pRnd(0.05, 0.09), size1:0.01, spin:pRnd(-3, 3), twinkle:22, c0:pcol(0xe8f8ff), c1:pcol(0x8fd8ff, 0), drag:1});
    if (Math.random() < 0.4) PFX.spawn({alpha:true, x:p.x, y:p.y, z:p.z, life:0.6, tex:PT.smoke, size:0.12, size1:0.3, c0:pcol(0xdff4ff, 0.25), c1:pcol(0xdff4ff, 0)}); }},
  fire:{col:(u) => _tc.setRGB(1, 0.62 - 0.55 * u, 0.08 * (1 - u)), fx:p => {
    for (let k = 0; k < 2; k++) PFX.spawn({alpha:k === 0, x:p.x + pRnd(-0.03, 0.03), y:p.y, z:p.z + pRnd(-0.03, 0.03), vy:pRnd(0.4, 1.0), life:pRnd(0.22, 0.4), tex:PT.flame, rot:0, w:0.09, h:0.15, size1:0.03, c0:k === 0 ? [1, 0.55, 0.1, 0.95] : [1, 0.8, 0.4, 0.7], c1:[0.85, 0.1, 0.01, 0]});
    if (Math.random() < 0.5) { const d = pDir(); PFX.spawn({x:p.x, y:p.y, z:p.z, vx:d[0] * 0.8, vy:Math.abs(d[1]) * 1.5, vz:d[2] * 0.8, life:pRnd(0.4, 0.8), tex:PT.ember, size:0.035, size1:0.008, c0:[1, 0.7, 0.2, 1], c1:[1, 0.2, 0, 0], grav:-0.4}); }
    if (Math.random() < 0.3) PFX.spawn({alpha:true, x:p.x, y:p.y + 0.05, z:p.z, vy:0.5, life:0.8, tex:PT.smoke, size:0.12, size1:0.4, c0:pcol(0x3a3330, 0.18), c1:pcol(0x3a3330, 0)}); }},
  gold:{col:(u, t) => _tc.setRGB(1, 0.72 + 0.12 * Math.sin(t * 20 + u * 20), 0.12), fx:p => {
    for (let k = 0; k < 2; k++) PFX.spawn({x:p.x + pRnd(-0.05, 0.05), y:p.y + pRnd(-0.05, 0.05), z:p.z + pRnd(-0.05, 0.05), vy:pRnd(-0.3, 0.2), life:pRnd(0.5, 0.9), tex:PT.star, size:pRnd(0.05, 0.1), size1:0.01, twinkle:26, spin:pRnd(-4, 4), c0:[1, 0.9, 0.5, 1], c1:[1, 0.6, 0.1, 0], drag:1.2}); }},
  rainbow:{col:(u, t) => _tc.setHSL((u * 1.2 + t * 0.6) % 1, 0.9, 0.6), fx:p => {
    _tc.setHSL((PFX.t * 0.8) % 1, 0.95, 0.62); PFX.spawn({x:p.x, y:p.y, z:p.z, vy:pRnd(-0.2, 0.2), life:0.55, tex:PT.glow, size:0.12, size1:0.02, c0:[_tc.r, _tc.g, _tc.b, 0.9], c1:[_tc.r, _tc.g, _tc.b, 0]}); }},
  electric:{col:(u, t) => _tc.setRGB(0.45 + 0.4 * Math.random(), 0.45 + 0.4 * Math.random(), 1), jitter:0.05, fx:p => {
    for (let k = 0; k < 2; k++) { const d = pDir(), v = pRnd(1.5, 3.5); PFX.spawn({x:p.x, y:p.y, z:p.z, vx:d[0] * v, vy:d[1] * v, vz:d[2] * v, life:pRnd(0.08, 0.16), tex:PT.spark, w:0.05, h:0.015, stretch:0.04, c0:[0.85, 0.85, 1, 1], c1:[0.55, 0.4, 1, 0]}); }
    if (Math.random() < 0.5) PFX.spawn({x:p.x, y:p.y, z:p.z, life:0.12, tex:PT.glow, size:0.25, size1:0.1, c0:[0.6, 0.5, 1, 0.6], c1:[0.6, 0.5, 1, 0]}); }},
  // v2.25 shop trails (width: ribbon width x the ball's radius; fade: how fast the ribbon fades toward its tail)
  smoke:{col:(u) => _tc.setRGB(0.55 + 0.25 * (1 - u), 0.55 + 0.25 * (1 - u), 0.58 + 0.25 * (1 - u)), width:1.3, fx:p => {   // a thin grey ribbon shedding puffs
    if (Math.random() < 0.55) PFX.spawn({alpha:true, x:p.x + pRnd(-0.03, 0.03), y:p.y, z:p.z + pRnd(-0.03, 0.03), vy:pRnd(0.05, 0.25), life:pRnd(0.6, 0.9), tex:PT.smoke,
      size:pRnd(0.1, 0.14), size1:0.32, spin:pRnd(-1, 1), c0:pcol(0x9a9aa2, 0.4), c1:pcol(0xb8b8c0, 0), drag:1.5}); }},
  hearts:{col:(u) => _tc.setRGB(1, 0.42 + 0.35 * (1 - u), 0.66 + 0.2 * (1 - u)), fx:p => {   // a pink ribbon, little hearts floating off it
    if (Math.random() < 0.45) PFX.spawn({alpha:true, x:p.x + pRnd(-0.05, 0.05), y:p.y, z:p.z + pRnd(-0.05, 0.05), vy:pRnd(0.2, 0.45), life:pRnd(0.7, 1.0), tex:PT.heart,
      size:pRnd(0.13, 0.19), size1:0.06, rot:pRnd(-0.35, 0.35), spin:pRnd(-1, 1), flutter:1.2, c0:Math.random() < 0.3 ? [1, 0.85, 0.92, 1] : [1, 0.3, 0.55, 1], c1:[1, 0.4, 0.6, 0], drag:1}); }},
  comet:{col:(u) => _tc.setRGB(0.7 + 0.3 * (1 - u) ** 2, 0.82 + 0.18 * (1 - u), 1), width:2.6, fade:0.8, additive:true, fx:p => {   // a white-blue head, a long fading tail, sparks
    PFX.spawn({x:p.x, y:p.y, z:p.z, life:0.1, tex:PT.glow, size:0.38, size1:0.2, c0:[0.85, 0.93, 1, 0.9], c1:[0.5, 0.7, 1, 0]});
    for (let k = 0; k < 2; k++) { const d = pDir(), v = pRnd(0.6, 1.6); PFX.spawn({x:p.x, y:p.y, z:p.z, vx:d[0] * v, vy:d[1] * v, vz:d[2] * v, life:pRnd(0.25, 0.5), tex:PT.spark,
      w:0.05, h:0.014, stretch:0.05, c0:[0.8, 0.9, 1, 1], c1:[0.3, 0.5, 1, 0], drag:2}); } }}
};
// v2.11.2 every effect pool can be moved into another scene (the Customize preview's showcase) and back
const FXH = {host:null, gen:0};
function fxLater(fn, ms) { const g = FXH.gen; setTimeout(() => { if (FXH.gen === g) fn(); }, ms); }   // (v2.12.1 a delayed part of an effect is dropped once the effects are cleared)
function fxSetHost(h) {
  h = h || scene; if (FXH.host === h) return; FXH.host = h;
  PFX.init();
  for (const o of [trailMesh, puffs, sparkPts, confPts].concat(VFX.rings.map(r => r.m), PFX.meshes)) h.add(o);
}
function fxClearAll() {   // drop every live particle / ring / bolt and empty the trail (leaving the showcase)
  FXH.gen++;
  for (const sp of VFX.sparks) sp.life = 0; for (const c of VFX.conf) c.life = 0; for (const r of VFX.rings) r.life = 0; for (const p of puffState) p.life = 0;
  for (const b of BOLTS) b.life = 0; FX.trail.length = 0; PFX.clear();
  const col = trailGeo.attributes.color.array; col.fill(0); trailGeo.attributes.color.needsUpdate = true;
}
function cosTrailFrom(idx) { const r = Visual.rigs[idx]; FX.trailStyle = (r && r.look && r.look.ballTrail) || ''; }
// v2.12 confetti: little chips that spin, flutter and tumble down (alpha-blended), glinting stars among them
function cosConfetti(x, z, cols, fromY, n, spread) {
  for (let i = 0; i < (n || 90); i++) {
    const c = cols[i % cols.length], th = Math.random() * Math.PI * 2, v = (spread || 1) * pRnd(1, 3.2);
    const o = fromY ? {x:x + pRnd(-1.4, 1.4), y:fromY + pRnd(0, 1.2), z:z + pRnd(-1.4, 1.4), vx:pRnd(-0.3, 0.3), vy:pRnd(-0.6, 0), vz:pRnd(-0.3, 0.3)}
      : {x:x + pRnd(-0.2, 0.2), y:1.2, z:z + pRnd(-0.2, 0.2), vx:Math.cos(th) * v, vy:pRnd(3, 6.5), vz:Math.sin(th) * v};
    PFX.spawn(Object.assign(o, {alpha:true, life:pRnd(2.4, 3.4), tex:PT.confetti, w:0.1, h:0.1, spin:pRnd(-14, 14), grav:2.4, drag:2.0, flutter:5, c0:pcol(c, 1), c1:pcol(c, 0)}));
  }
  for (let i = 0; i < (n || 90) / 6; i++) PFX.spawn({x:x + pRnd(-0.8, 0.8), y:(fromY || 1.6) + pRnd(-0.3, 0.6), z:z + pRnd(-0.8, 0.8), vy:-0.3, life:pRnd(0.8, 1.6), tex:PT.star, size:pRnd(0.08, 0.14), size1:0.02, twinkle:18, c0:[1, 1, 1, 1], c1:[1, 0.9, 0.6, 0]});
}
// a jagged bolt from the sky (a few camera-facing line strips, additive), fading out
const BOLTS = [];
// v2.12 a lightning strike: a jagged main bolt with branches (glow + white core), a flash where it lands, sparks, smoke
function cosBoltPath(x0, y0, z0, x1, y1, z1, rough, step) {
  const pts = [], n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0, z1 - z0) / step));
  for (let k = 0; k <= n; k++) { const u = k / n, j = Math.sin(Math.PI * u) * rough;
    pts.push(new THREE.Vector3(x0 + (x1 - x0) * u + (k && k < n ? pRnd(-j, j) : 0), y0 + (y1 - y0) * u, z0 + (z1 - z0) * u + (k && k < n ? pRnd(-j, j) : 0))); }
  return pts;
}
function cosBoltMesh(pts, r, col) {
  const host = FXH.host || scene;
  const line = new THREE.Mesh(cosTube(pts, r * 3, 6), new THREE.MeshBasicMaterial({color:col, transparent:true, opacity:0.5, blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false}));
  const glow = new THREE.Mesh(cosTube(pts, r, 6), new THREE.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:1, depthWrite:false, toneMapped:false}));
  line.frustumCulled = glow.frustumCulled = false; host.add(line, glow); BOLTS.push({line, glow, life:0.45});
}
function cosBolt(x, z, col) {
  const main = cosBoltPath(x + pRnd(-0.5, 0.5), 7, z + pRnd(-0.5, 0.5), x, 0, z, 0.55, 0.3);
  cosBoltMesh(main, 0.016, col);
  for (let b = 0; b < 3; b++) {   // branches off the upper two thirds
    const p = main[2 + Math.floor(Math.random() * (main.length * 0.6))], ang = Math.random() * 6.28, L = pRnd(0.8, 1.8);
    cosBoltMesh(cosBoltPath(p.x, p.y, p.z, p.x + Math.cos(ang) * L, p.y - L * 1.1, p.z + Math.sin(ang) * L, 0.25, 0.25), 0.008, col);
  }
  PFX.spawn({x, y:0.3, z, life:0.3, tex:PT.glow, size:3.2, size1:1.2, c0:[0.8, 0.75, 1, 0.9], c1:[0.5, 0.4, 1, 0]});
  for (let k = 0; k < 30; k++) { const d = pDir(), v = pRnd(2, 6); PFX.spawn({x, y:0.05, z, vx:d[0] * v, vy:Math.abs(d[1]) * v, vz:d[2] * v, life:pRnd(0.3, 0.7), tex:PT.spark, w:0.06, h:0.02, stretch:0.05, c0:[0.95, 0.95, 1, 1], c1:[0.55, 0.4, 1, 0], grav:6, drag:1.2}); }
  for (let k = 0; k < 6; k++) PFX.spawn({alpha:true, x:x + pRnd(-0.3, 0.3), y:0.1, z:z + pRnd(-0.3, 0.3), vx:pRnd(-0.4, 0.4), vy:pRnd(0.3, 0.8), vz:pRnd(-0.4, 0.4), life:pRnd(1.2, 1.8), tex:PT.smoke, size:0.4, size1:1.4, spin:pRnd(-0.5, 0.5), c0:pcol(0x4a4a5a, 0.35), c1:pcol(0x4a4a5a, 0)});
}
function cosWinFx(idx, style) { const a = Sim.players[idx]; if (a) cosWinFxAt(a.pos.x, a.pos.z, style); }
function cosWinFxAt(x, z, style, small) {   // small: the Customize preview (fireworks lower and closer, smaller rings)
  const base = {x, y:1.0, z}, K = small ? 0.6 : 1;
  if (style === 'confetti') {   // two confetti cannons + a pop of light
    for (const s of [-1, 1]) cosConfetti(x + s * 0.5, z, [0xff4d6d, 0xffd23f, 0x4fc3ff, 0x5ee08a, 0xb46cff, 0xffffff], 0, 60, 1.1);
    vfxBurst(base, 0xffd23f, 26, 4, 1.4); vfxRing({x, y:0, z}, 0xffd23f, 1.2 * K, true, 0.5);
  } else if (style === 'sparks') {   // a fountain of sparks for half a second
    PFX.emit({x, y:0.05, z, life:0.6, tick:e => { for (let k = 0; k < 6; k++) { const a = Math.random() * 6.28, r = pRnd(0.3, 1.2), v = pRnd(4, 7) * K;
      PFX.spawn({x:e.x, y:e.y, z:e.z, vx:Math.cos(a) * r, vy:v, vz:Math.sin(a) * r, life:pRnd(0.6, 1.1), tex:PT.spark, w:0.05, h:0.016, stretch:0.05, c0:[1, 0.95, 0.7, 1], c1:[1, 0.45, 0.05, 0], grav:9, drag:0.6}); } }});
    vfxRing({x, y:0, z}, 0xffb238, 1.6 * K, true, 0.6); PFX.spawn({x, y:0.2, z, life:0.5, tex:PT.glow, size:1.4 * K, size1:0.4, c0:[1, 0.7, 0.3, 0.8], c1:[1, 0.5, 0.1, 0]});
  } else if (style === 'stars') {   // three bursts of spinning, twinkling stars
    for (let k = 0; k < 3; k++) fxLater(() => { const y = (1.3 + k * 0.3) * (small ? 0.85 : 1);
      for (let i = 0; i < 22; i++) { const d = pDir(), v = pRnd(1.5, 3.2) * K; PFX.spawn({x, y, z, vx:d[0] * v, vy:d[1] * v, vz:d[2] * v, life:pRnd(0.7, 1.2), tex:PT.star, size:pRnd(0.12, 0.2) * K, size1:0.02, spin:pRnd(-6, 6), twinkle:16, drag:2.2, grav:0.6, c0:k % 2 ? [1, 1, 1, 1] : [1, 0.9, 0.45, 1], c1:[1, 0.85, 0.3, 0]}); }
      vfxRing({x, y, z}, 0xffe27a, 1.0 * K, false, 0.4); }, k * 150);
  } else if (style === 'fireworks') {   // rockets with spark trails that burst into shells, then crackle
    const cols = [0xff4d6d, 0x4fc3ff, 0xffd23f, 0x5ee08a, 0xb46cff];
    for (let k = 0; k < 4; k++) fxLater(() => {
      const sp = small ? 1.4 : 2.4, h = small ? pRnd(1.7, 2.2) : pRnd(3.4, 4.8), g = 9, vy = Math.sqrt(2 * g * h), c = cols[(Math.random() * cols.length) | 0];
      PFX.emit({x:x + pRnd(-sp, sp) * 0.5, y:0.3, z:z + pRnd(-sp, sp) * 0.2 - (small ? 0.5 : 0), vx:pRnd(-0.4, 0.4), vy, vz:0, grav:g, life:vy / g,
        tick:e => PFX.spawn({x:e.x, y:e.y, z:e.z, vx:pRnd(-0.2, 0.2), vy:pRnd(-0.6, 0), vz:pRnd(-0.2, 0.2), life:pRnd(0.3, 0.5), tex:PT.ember, size:0.05, size1:0.01, c0:[1, 0.85, 0.5, 1], c1:[1, 0.4, 0.1, 0]}),
        done:e => {
          const hot = phot(c, 0.55), c1 = pcol(c, 0), V = small ? 3.2 : 5.5;
          for (let i = 0; i < 90; i++) { const d = pDir(), v = V * pRnd(0.85, 1.05); PFX.spawn({x:e.x, y:e.y, z:e.z, vx:d[0] * v, vy:d[1] * v, vz:d[2] * v, life:pRnd(1.0, 1.5), tex:PT.spark, w:0.06, h:0.02, stretch:0.06, c0:hot, c1, grav:2.2, drag:1.6}); }
          PFX.spawn({x:e.x, y:e.y, z:e.z, life:0.35, tex:PT.glow, size:2.4 * K, size1:0.6, c0:phot(c, 0.5, 0.9), c1:pcol(c, 0)});
          fxLater(() => { for (let i = 0; i < 26; i++) { const d = pDir(), r = pRnd(0.5, 1.6) * K; PFX.spawn({x:e.x + d[0] * r, y:e.y + d[1] * r - 0.3, z:e.z + d[2] * r, vy:-0.4, life:pRnd(0.25, 0.5), tex:PT.star, size:pRnd(0.06, 0.11), size1:0.01, twinkle:40, c0:[1, 1, 1, 1], c1:[1, 0.9, 0.6, 0]}); } }, 550);
        }});
    }, k * 260);
  } else if (style === 'bubbles') {   // v2.25 a froth of bubbles rising round you, popping as they go
    PFX.emit({x, y:0.1, z, life:0.8, tick:(e, dt) => { for (e.n = (e.n || 0) + 150 * dt; e.n >= 1; e.n--) { const a = Math.random() * 6.28, r = pRnd(0.1, 0.8) * K;
      PFX.spawn({alpha:true, x:x + Math.cos(a) * r, y:pRnd(0.05, 0.5), z:z + Math.sin(a) * r, vx:pRnd(-0.2, 0.2), vy:pRnd(0.5, 1.3) * K, vz:pRnd(-0.2, 0.2), life:pRnd(1.0, 1.8),
        tex:PT.bubble, size:pRnd(0.1, 0.24) * K, size1:0.2 * K, spin:pRnd(-1, 1), flutter:1.4, c0:[0.85, 0.95, 1, 0.9], c1:[0.75, 0.9, 1, 0.5], drag:0.4}); } }});
    for (const ms of [700, 1000, 1300, 1600]) fxLater(() => { for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, r = pRnd(0.2, 0.9) * K;
      PFX.spawn({x:x + Math.cos(a) * r, y:pRnd(0.8, 2.0) * K, z:z + Math.sin(a) * r, life:0.22, tex:PT.ring, size:0.08, size1:0.3, c0:[0.9, 0.97, 1, 0.9], c1:[0.8, 0.95, 1, 0]}); } }, ms);
    vfxRing({x, y:0, z}, 0x9fe3ff, 1.3 * K, true, 0.5);
  } else if (style === 'coins') {   // v2.25 a gold flash, then coins rain down spinning and bounce on the court
    PFX.spawn({x, y:1.0, z, life:0.45, tex:PT.glow, size:1.8 * K, size1:0.5, c0:[1, 0.85, 0.35, 0.85], c1:[1, 0.7, 0.2, 0]});
    vfxRing({x, y:0, z}, 0xffd23f, 1.6 * K, true, 0.5);
    PFX.emit({x, y:0, z, life:0.9, tick:(e, dt) => { for (e.n = (e.n || 0) + 160 * dt; e.n >= 1; e.n--) { const a = Math.random() * 6.28, r = pRnd(0, 1.0) * K;
      PFX.spawn({alpha:true, x:x + Math.cos(a) * r, y:(small ? 2.0 : 3.0) + pRnd(0, 0.6), z:z + Math.sin(a) * r, vy:pRnd(-1, 0), life:pRnd(1.3, 1.8), tex:PT.coin,
        w:pRnd(0.15, 0.2) * (small ? 0.9 : 1), h:pRnd(0.06, 0.2) * (small ? 0.9 : 1), spin:pRnd(-8, 8), grav:7, c0:[1, 0.8, 0.22, 1], c1:[1, 0.75, 0.2, 0], drag:0.3}); } }});
  } else if (style === 'shockwave') {   // v2.25 two fast rings along the court, a skirt of dust, a small camera shake
    vfxRing({x, y:0, z}, 0xffffff, 3.2 * K, true, 0.35); fxLater(() => vfxRing({x, y:0, z}, 0x9fd4ff, 4.4 * K, true, 0.5), 120);
    for (let i = 0; i < 34; i++) { const a = i / 34 * 6.28 + pRnd(-0.08, 0.08), v = pRnd(3, 5) * K;
      PFX.spawn({alpha:true, x:x + Math.cos(a) * 0.3, y:0.08, z:z + Math.sin(a) * 0.3, vx:Math.cos(a) * v, vy:pRnd(0.1, 0.5), vz:Math.sin(a) * v, life:pRnd(0.6, 0.9),
        tex:PT.smoke, size:0.25, size1:0.7, spin:pRnd(-1, 1), c0:pcol(0xcfc6b4, 0.45), c1:pcol(0xcfc6b4, 0), drag:3}); }
    PFX.spawn({x, y:0.3, z, life:0.25, tex:PT.glow, size:1.4 * K, size1:2.2 * K, c0:[0.8, 0.9, 1, 0.7], c1:[0.6, 0.8, 1, 0]});
    if (!small) FX.shake = Math.max(FX.shake, 0.06);
  } else if (style === 'lightning') {
    cosBolt(x + 0.3, z, 0x9b8cff); fxLater(() => cosBolt(x - 0.4, z + 0.2, 0xc4b8ff), 130);
    vfxRing({x, y:0, z}, 0x9b8cff, 2.4 * K, true, 0.55); if (!small) FX.shake = Math.max(FX.shake, 0.04);
  } else if (style === 'royal') {   // a shower of gold: confetti, glinting stars, a golden ring and a column of light
    cosConfetti(x, z, [0xffd23f, 0xffe9a6, 0xf4c542, 0xffffff, 0xe2a821], small ? 3 : 4.5, 150);
    vfxRing({x, y:0, z}, 0xffd23f, 2.0 * K, true, 0.8);
    for (let i = 0; i < 60; i++) PFX.spawn({x:x + pRnd(-0.35, 0.35), y:pRnd(0, 0.4), z:z + pRnd(-0.35, 0.35), vy:pRnd(1, 3.2), life:pRnd(0.9, 1.7), tex:i % 3 ? PT.glow : PT.star, size:pRnd(0.12, 0.28), size1:0.02, twinkle:i % 3 ? 0 : 20, c0:[1, 0.85, 0.4, 0.9], c1:[1, 0.7, 0.2, 0], drag:0.6});
    PFX.spawn({x, y:0.9, z, life:0.9, tex:PT.glow, w:1.2 * K, h:3.2 * K, size1:0.4, rot:0, c0:[1, 0.85, 0.45, 0.35], c1:[1, 0.75, 0.3, 0]});
  }
}
// walkout: each frame of a player's intro card, effects round their feet
const WALK = {acc:0};
function cosWalkUpdate(dt) {
  for (let i = BOLTS.length - 1; i >= 0; i--) { const b = BOLTS[i]; b.life -= dt; const o = Math.max(0, b.life / 0.45); b.line.material.opacity = o; b.glow.material.opacity = o * 0.9;
    if (b.life <= 0) { b.line.parent && b.line.parent.remove(b.line); b.glow.parent && b.glow.parent.remove(b.glow); b.line.geometry.dispose(); b.glow.geometry.dispose(); BOLTS.splice(i, 1); } }
  const I = FX.intro; if (!I || !Sim.players[I.idx]) return;
  const r = Visual.rigs[I.idx], st = r && r.look && r.look.walkFx; if (!st) return;
  cosWalkEmit(dt, st, Sim.players[I.idx].pos, r.look.shirt);
}
function cosWalkEmit(dt, st, pos, shirt) {   // (v2.11.2 also the Customize showcase; v2.12 rebuilt on particles.js)
  WALK.acc += dt; const step = 1 / 40; if (WALK.acc < step) return; WALK.acc = 0;
  const ring = (rad, y) => { const th = Math.random() * Math.PI * 2; return {x:pos.x + Math.cos(th) * rad, y, z:pos.z + Math.sin(th) * rad}; };
  if (st === 'smoke') {   // thick billowing smoke rolling round the feet and rising
    if (Math.random() < 0.7) { const p = ring(pRnd(0.35, 0.7), 0.05); PFX.spawn(Object.assign(p, {alpha:true, vx:(p.x - pos.x) * 0.5, vy:pRnd(0.25, 0.55), vz:(p.z - pos.z) * 0.5, life:pRnd(1.4, 2.0), tex:PT.smoke, size:pRnd(0.25, 0.35), size1:pRnd(0.75, 1.05), spin:pRnd(-0.6, 0.6), drag:0.6, c0:pcol(0xc4c8d2, 0.26), c1:pcol(0x9a9ea8, 0)})); }
  } else if (st === 'sparkles') {   // twinkling stars drifting up round the body
    for (let k = 0; k < 2; k++) { const p = ring(pRnd(0.3, 0.6), pRnd(0.1, 1.8)); PFX.spawn(Object.assign(p, {vy:pRnd(0.2, 0.6), life:pRnd(0.8, 1.4), tex:PT.star, size:pRnd(0.08, 0.15), size1:0.02, spin:pRnd(-3, 3), twinkle:pRnd(10, 20), c0:Math.random() < 0.5 ? [1, 0.92, 0.55, 1] : [1, 1, 1, 1], c1:[1, 0.85, 0.4, 0]})); }
    if (Math.random() < 0.4) { const p = ring(pRnd(0.2, 0.5), pRnd(0.2, 1.6)); PFX.spawn(Object.assign(p, {vy:0.3, life:1.2, tex:PT.glow, size:0.12, size1:0.02, c0:[1, 0.9, 0.6, 0.7], c1:[1, 0.8, 0.4, 0]})); }
  } else if (st === 'flames') {   // a ring of fire round the feet: flame tongues, embers, a little smoke
    // (the tongues are drawn solid, not added: added orange on a bright green court came out tan; the glow is separate)
    for (let k = 0; k < 4; k++) { const p = ring(pRnd(0.42, 0.58), 0.02); PFX.spawn(Object.assign(p, {alpha:true, vy:pRnd(0.9, 1.6), life:pRnd(0.45, 0.75), tex:PT.flame, rot:0, w:pRnd(0.16, 0.24), h:pRnd(0.3, 0.42), size1:0.04, c0:[1, 0.62, 0.12, 0.95], c1:[0.85, 0.1, 0.02, 0]})); }
    if (Math.random() < 0.5) { const p = ring(pRnd(0.42, 0.58), 0.06); PFX.spawn(Object.assign(p, {vy:pRnd(0.6, 1.2), life:pRnd(0.3, 0.5), tex:PT.flame, rot:0, w:0.1, h:0.18, size1:0.02, c0:[1, 0.85, 0.45, 0.7], c1:[1, 0.4, 0.05, 0]})); }
    if (Math.random() < 0.5) { const p = ring(0.5, 0.1); PFX.spawn(Object.assign(p, {vx:pRnd(-0.3, 0.3), vy:pRnd(1.2, 2.2), vz:pRnd(-0.3, 0.3), life:pRnd(0.8, 1.3), tex:PT.ember, size:0.04, size1:0.01, c0:[1, 0.7, 0.2, 1], c1:[1, 0.2, 0, 0], flutter:2})); }
    if (Math.random() < 0.15) { const p = ring(0.5, 0.5); PFX.spawn(Object.assign(p, {alpha:true, vy:0.6, life:1.4, tex:PT.smoke, size:0.3, size1:1.0, c0:pcol(0x2a2420, 0.25), c1:pcol(0x2a2420, 0)})); }
  } else if (st === 'aura') {   // a column of light in the top's colour: rising motes, soft glows, pulses at the feet
    for (let k = 0; k < 3; k++) { const p = ring(pRnd(0.25, 0.5), pRnd(0, 0.6)); PFX.spawn(Object.assign(p, {vy:pRnd(0.7, 1.4), life:pRnd(1.0, 1.6), tex:PT.glow, size:pRnd(0.08, 0.16), size1:0.02, c0:phot(shirt, 0.35, 0.95), c1:pcol(shirt, 0)})); }
    if (Math.random() < 0.25) { const p = ring(pRnd(0, 0.2), pRnd(0.2, 1.4)); PFX.spawn(Object.assign(p, {vy:0.2, life:1.0, tex:PT.glow, size:0.9, size1:1.2, c0:pcol(shirt, 0.12), c1:pcol(shirt, 0)})); }
    if (Math.random() < 0.06) vfxRing({x:pos.x, y:0, z:pos.z}, shirt || '#7b5cff', 1.3, true, 0.8);
  } else if (st === 'storm') {   // a dark storm cloud swirling round, crackling sparks, now and then a strike
    if (Math.random() < 0.6) { const p = ring(pRnd(0.4, 0.9), pRnd(0.05, 0.4)); PFX.spawn(Object.assign(p, {alpha:true, vx:-(p.z - pos.z) * 1.2, vy:pRnd(0.1, 0.3), vz:(p.x - pos.x) * 1.2, life:pRnd(1.2, 1.8), tex:PT.smoke, size:0.4, size1:1.0, spin:pRnd(-1, 1), c0:pcol(0x6c6488, 0.35), c1:pcol(0x4a4466, 0)})); }
    if (Math.random() < 0.35) { const p = ring(pRnd(0.3, 0.7), pRnd(0.2, 1.2)); PFX.spawn(Object.assign(p, {life:0.14, tex:PT.glow, size:pRnd(0.3, 0.6), size1:0.1, c0:[0.6, 0.55, 1, 0.5], c1:[0.5, 0.4, 1, 0]})); }
    if (Math.random() < 0.8) { const p = ring(0.5, pRnd(0.1, 0.5)), d = pDir(); PFX.spawn(Object.assign(p, {vx:d[0] * 2, vy:Math.abs(d[1]) * 2, vz:d[2] * 2, life:0.15, tex:PT.spark, w:0.05, h:0.015, stretch:0.04, c0:[0.85, 0.85, 1, 1], c1:[0.55, 0.4, 1, 0]})); }
    if (Math.random() < 0.05) cosBolt(pos.x + pRnd(-1, 1), pos.z + pRnd(-1, 1), 0x9b8cff);
  } else if (st === 'petals') {   // v2.25 blossom petals swirling round you
    for (let k = 0; k < 2; k++) { const p = ring(pRnd(0.35, 0.8), pRnd(0.2, 1.8)), sp = pRnd(0.6, 1.1), w = Math.random();
      PFX.spawn(Object.assign(p, {alpha:true, vx:-(p.z - pos.z) * sp, vy:pRnd(-0.15, 0.25), vz:(p.x - pos.x) * sp, life:pRnd(1.2, 1.8), tex:PT.petal, w:pRnd(0.07, 0.09), h:pRnd(0.11, 0.15),
        size1:0.06, spin:pRnd(-3, 3), flutter:2, c0:w < 0.35 ? [1, 0.93, 0.96, 1] : w < 0.75 ? [1, 0.66, 0.8, 1] : [0.98, 0.5, 0.7, 1], c1:[1, 0.75, 0.85, 0], drag:0.6})); }
  } else if (st === 'ice') {   // v2.25 a frost ring at your feet, ice crystals rising, a cold mist
    for (let k = 0; k < 2; k++) { const p = ring(pRnd(0.3, 0.6), pRnd(0, 0.4)); PFX.spawn(Object.assign(p, {vy:pRnd(0.4, 1.0), life:pRnd(0.8, 1.3), tex:PT.star, size:pRnd(0.08, 0.14), size1:0.02,
      spin:pRnd(-3, 3), twinkle:18, c0:phot(0xbfe8ff, 0.4, 1), c1:pcol(0x7fc8ff, 0), drag:0.5})); }
    if (Math.random() < 0.35) { const p = ring(pRnd(0.3, 0.7), 0.05); PFX.spawn(Object.assign(p, {alpha:true, vx:(p.x - pos.x) * 0.3, vy:0.08, vz:(p.z - pos.z) * 0.3, life:pRnd(1.2, 1.6),
      tex:PT.smoke, size:0.3, size1:0.8, c0:pcol(0xe6f6ff, 0.35), c1:pcol(0xe6f6ff, 0), drag:0.8})); }
    if (Math.random() < 0.06) vfxRing({x:pos.x, y:0, z:pos.z}, 0xa8e0ff, 1.4, true, 0.9);
  } else if (st === 'pixel') {   // v2.25 square pixels rising round you in your shirt colour (the confetti chip's 0.76 x 0.4 drawn square)
    for (let k = 0; k < 3; k++) { const p = ring(pRnd(0.25, 0.6), pRnd(0, 0.9)), s = pRnd(0.06, 0.095), r = Math.random();
      PFX.spawn(Object.assign(p, {alpha:true, vy:pRnd(0.6, 1.3), life:pRnd(0.8, 1.2), tex:PT.confetti, rot:0, w:s, h:s * 1.9, size1:s * 0.4,
        c0:r < 0.2 ? [1, 1, 1, 1] : r < 0.6 ? pcol(shirt || '#4fc3ff', 1) : phot(shirt || '#4fc3ff', 0.45, 1), c1:pcol(shirt || '#4fc3ff', 0)})); }
  }
}
