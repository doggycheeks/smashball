// ======================= EFFECTS + CINEMATIC CAMERA =======================
// Ball trail (fading ribbon at speed), bounce squash, dust puffs on bounces, camera shake on hard
// hits, serve close-ups, a match-point banner, and a slow-motion orbit "replay" when the match is won.
const FX = {trail:[], shake:0, squash:0, slowmo:1, finale:null, serveCam:0, serveSide:0, matchPoint:false};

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
// v2.10 one smoke puff (the walkout smoke): reuses the bounce dust puffs, slower and higher
function fxPuffAt(x, z) {
  const p = puffState[puffNext]; puffNext = (puffNext + 1) % PUFF_N;
  const a = Math.random() * Math.PI * 2, sp = 0.1 + Math.random() * 0.2;
  Object.assign(p, {life:1, x, y:0.05, z, vx:Math.cos(a) * sp, vy:0.35 + Math.random() * 0.35, vz:Math.sin(a) * sp, s:1});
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
  FX.serveCam = Math.max(0, FX.serveCam - dt);
  if (typeof vfxUpdate === 'function') vfxUpdate(dt, ballPos);
}
// v2.11.2 the trail as its own step (the Customize effect showcase drives it too, with its own ball)
function fxTrailStep(dt, ballPos, ballSpeed, style, rally, force) {
  FX.trail.unshift(ballPos.clone()); if (FX.trail.length > TRAIL_N) FX.trail.pop();
  const arc = BODY_STYLE === 'arcade';
  const ts = TRAILS[style];   // v2.10 the last hitter's trail cosmetic (look.ballTrail)
  const show = S.trail === 'off' && !force ? 0 : clamp((ballSpeed - (ts ? 3 : arc ? 3 : 7)) / (arc || ts ? 5 : 8), 0, 1) * (rally ? 1 : 0.4);
  const tc = arc ? VFX.trailCol : null, tw = ts ? 2.1 : arc ? 1.9 : 0.9, now = performance.now() / 1000;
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
    const al = show * (ts ? 0.85 : 0.55) * (1 - i / TRAIL_N) ** 1.5;
    if (ts) { const c = ts.col(i / TRAIL_N, now); col.set([c.r, c.g, c.b, al, c.r, c.g, c.b, al], i * 8); }
    else if (tc) col.set([tc.r, tc.g, tc.b, al * 1.3, tc.r, tc.g, tc.b, al * 1.3], i * 8); else col.set([1, 0.95, 0.7, al, 1, 0.95, 0.7, al], i * 8);
  }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.color.needsUpdate = true;
  if (ts && show > 0.3 && ts.emit && Math.random() < ts.rate) vfxBurst(ballPos, ts.emit(), 1 + (Math.random() < 0.4 ? 1 : 0), ts.spd || 0.8, ts.up || 0.4);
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
  // v2.0: a view follows its local player(s) (local doubles: both teammates share one camera)
  const side = view.side, s = side === 0 ? 1 : -1, ps = (view.idxs || [side]).map(i => Sim.players[i]).filter(Boolean);
  // (depth: the deepest player of the team, so a doubles partner at the baseline stays in view when you go up to the net)
  const team = Sim.players.filter(p => p.side === side);
  const a = {pos:{x:ps.reduce((t, p) => t + p.pos.x, 0) / (ps.length || 1) * (team.length > 1 ? 0.6 : 1), z:Math.max(...(team.length ? team : ps).map(p => p.pos.z * s), HL * (team.length > 1 ? 1 : 0)) * s}};
  // gentle follow: drifts with the player sideways and a little toward the net when they move up
  // arcade: the small athletes get a closer, lower camera
  const cd = clamp(S.camDist || 1, 0.75, 1.5);   // (v2.2 Settings -> Camera distance)
  const arc = BODY_STYLE === 'arcade', back = (arc ? 4.3 : 5.4) * cd, high = (arc ? 2.75 : 3.3) * Math.pow(cd, 0.8);
  const tx = a.pos.x * 0.5, tz = s * (HL + back) + (a.pos.z - s * HL) * 0.3, ty = high + Math.max(0, (s * a.pos.z - HL)) * 0.15;
  cam.userData.base = cam.userData.base || new THREE.Vector3(tx, ty, tz);
  const b = cam.userData.base;
  b.x += (tx - b.x) * Math.min(1, dt * 3); b.y += (ty - b.y) * Math.min(1, dt * 3); b.z += (tz - b.z) * Math.min(1, dt * 2);
  cam.position.copy(b);
  let look = new THREE.Vector3(a.pos.x * 0.25, 0.3, -s * 2);
  let fov = 50;
  // serve close-up: zoom toward the server for a moment, then ease back out
  if (!splitScreen && S.cine !== 'off' && FX.serveCam > 0 && Match.state === 'serve') {
    const k = smooth01(FX.serveCam / 1.3);
    const sv = Sim.players[Match.serverIdx] || Sim.players[Match.server];
    look.lerp(new THREE.Vector3(sv.pos.x, 1.0, sv.pos.z), k * 0.85);
    fov = lerp(50, 30, k);
  }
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
  if (FX.shake > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(FX.shake * 2));
  cam.lookAt(look);
  if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
  FX.cam = cam;
}

// ======================= ARCADE VFX (Character style: Arcade) =======================
// Colour-coded hit sparks + shockwave rings (normal / drive / curve / dink / smash / perfect), bounce rings,
// a glowing coloured ball trail, a glow on power shots, and confetti when a point is won.
const SHOT_COL = {normal:0xfff1b0, drive:0xff5a1f, curve:0xb46cff, dink:0x5ee08a, smash:0x4fc3ff, edge:0x9aa3ad, perfect:0xffd23f};
const arcadeFx = () => BODY_STYLE === 'arcade';
const VFX = {sparks:[], rings:[], conf:[], glow:null, trailCol:new THREE.Color(1, 0.95, 0.7), shot:'normal'};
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
const ringGeo = new THREE.RingGeometry(0.82, 1, 48);
for (let i = 0; i < 10; i++) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:0, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending}));
  m.visible = false; m.frustumCulled = false; scene.add(m); VFX.rings.push({m, life:0, max:0.3, size:1, flat:false});
}
VFX.glow = new THREE.Sprite(new THREE.SpriteMaterial({map:puffTexture(), color:0xff8040, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending}));
VFX.glow.visible = false; scene.add(VFX.glow);

function vfxBurst(p, col, n, speed, up) {
  const c = new THREE.Color(col);
  for (let i = 0; i < n; i++) {
    const s = VFX.sparks[sparkNext]; sparkNext = (sparkNext + 1) % SPARK_N;
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), v = speed * (0.35 + Math.random() * 0.65);
    Object.assign(s, {life:1, x:p.x, y:p.y, z:p.z, vx:Math.sin(ph) * Math.cos(th) * v, vy:Math.abs(Math.cos(ph)) * v * (up || 0.8) + 0.5, vz:Math.sin(ph) * Math.sin(th) * v});
    s.c.copy(c).offsetHSL(0, 0, (Math.random() - 0.5) * 0.2);
  }
}
function vfxRing(p, col, size, flat, life) {
  const r = VFX.rings.reduce((a, b) => (b.life < a.life ? b : a));
  Object.assign(r, {life:1, max:life || 0.32, size, flat});
  r.m.position.set(p.x, flat ? 0.02 : p.y, p.z); r.m.material.color.set(col); r.m.visible = true;
  if (flat) r.m.rotation.set(-Math.PI / 2, 0, 0);
}
function vfxShotKind(info) {
  if (!info) return 'normal';
  if (info.edge) return 'edge';
  if (info.type === 'overhead') return 'smash';
  if (info.drive) return 'drive';
  if (info.curve) return 'curve';
  if (info.type === 'dink') return 'dink';
  return 'normal';
}
function vfxOnHit(info) {
  if (!arcadeFx() || !info) return;
  const kind = vfxShotKind(info), col = SHOT_COL[kind], p = info.p || Sim.ball.p, pw = info.power || 0.5;
  const perfect = !info.edge && Math.abs(info.dtc || 1) <= 0.025;
  VFX.shot = kind; VFX.trailCol.set(col);
  vfxBurst(p, col, Math.round(14 + pw * 26 + (kind === 'smash' || kind === 'drive' ? 18 : 0)), 2.5 + pw * 4.5);
  vfxRing(p, col, 0.45 + pw * 0.6 + (kind === 'smash' ? 0.6 : 0), false, 0.3);
  if (perfect) { vfxBurst(p, SHOT_COL.perfect, 24, 5.5, 1.1); vfxRing(p, SHOT_COL.perfect, 1.3, false, 0.42); }
  if (kind === 'smash' || kind === 'drive') FX.shake = Math.max(FX.shake, 0.03 + 0.03 * pw);
}
// v2.2 a signature move: a big burst + ring in the move's colour (in every character style), and the trail takes it on
function vfxSig(id) {
  const sg = SIGS[id] || SIGS.super, p = Sim.ball.p;
  vfxBurst(p, sg.col, 60, 7, 1.2); vfxRing(p, sg.col, 1.8, false, 0.5); vfxRing(p, 0xffffff, 1.1, false, 0.35);
  VFX.trailCol.set(sg.col); VFX.shot = 'drive';
}
function vfxOnBounce(x, z, impact) {
  if (!arcadeFx()) return;
  vfxRing({x, y:0, z}, VFX.trailCol.getHex(), 0.25 + Math.min(1, impact / 8) * 0.5, true, 0.45);
  vfxBurst({x, y:0.04, z}, VFX.trailCol.getHex(), 6, 1.6, 0.6);
}
function vfxConfetti(x, z) {
  if (!arcadeFx()) return;
  const cols = [0xff4d6d, 0xffd23f, 0x4fc3ff, 0x5ee08a, 0xb46cff, 0xffffff];
  for (let i = 0; i < 90; i++) {
    const c = VFX.conf[confNext]; confNext = (confNext + 1) % CONF_N;
    const th = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.2;
    Object.assign(c, {life:1, x:x + (Math.random() - 0.5) * 0.4, y:1.2, z:z + (Math.random() - 0.5) * 0.4, vx:Math.cos(th) * v, vy:3 + Math.random() * 3, vz:Math.sin(th) * v, ph:Math.random() * 6});
    c.c.set(cols[i % cols.length]);
  }
  vfxBurst({x, y:1.0, z}, SHOT_COL.perfect, 30, 4, 1.4);
}
function vfxUpdate(dt, ballPos) {
  const cam = FX.cam || camera;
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
  // glow around the ball on power shots and smashes
  const glowOn = arcadeFx() && (VFX.shot === 'drive' || VFX.shot === 'smash' || VFX.shot === 'curve') && Match.state === 'rally';
  VFX.glow.visible = glowOn;
  if (glowOn) { VFX.glow.position.copy(ballPos); VFX.glow.material.color.copy(VFX.trailCol); VFX.glow.scale.setScalar(0.45 + 0.08 * Math.sin(performance.now() / 60)); }
}

// ======================= v2.10 COSMETIC EFFECTS: ball trails, point-win effects, walkout effects =======================
// All from the looks (they travel online): look.ballTrail colours the trail after that player's hits, look.winFx plays
// where they stand when their team wins a point, look.walkFx surrounds them in their walkout intro.
const _tc = new THREE.Color();
const TRAILS = {
  ice:{col:(u) => _tc.setRGB(0.35 + 0.6 * (1 - u), 0.8 + 0.2 * (1 - u), 1), emit:() => 0xdff6ff, rate:0.5, spd:0.6, up:0.2},
  fire:{col:(u) => _tc.setRGB(1, 0.62 - 0.55 * u, 0.08 * (1 - u)), emit:() => (Math.random() < 0.5 ? 0xff6a00 : 0xffc23d), rate:0.8, spd:1.0, up:0.9},
  gold:{col:(u, t) => _tc.setRGB(1, 0.72 + 0.12 * Math.sin(t * 20 + u * 20), 0.12), emit:() => 0xffe27a, rate:0.7, spd:0.7, up:0.3},
  rainbow:{col:(u, t) => _tc.setHSL((u * 1.2 + t * 0.6) % 1, 0.9, 0.6), emit:null},
  electric:{col:(u, t) => _tc.setRGB(0.45 + 0.4 * Math.random(), 0.45 + 0.4 * Math.random(), 1), jitter:0.05, emit:() => (Math.random() < 0.5 ? 0x9b8cff : 0xffffff), rate:0.9, spd:2.2, up:0.5}
};
// v2.11.2 every effect pool can be moved into another scene (the Customize preview's showcase) and back
const FXH = {host:null};
function fxSetHost(h) {
  h = h || scene; if (FXH.host === h) return; FXH.host = h;
  for (const o of [trailMesh, puffs, sparkPts, confPts, VFX.glow].concat(VFX.rings.map(r => r.m))) h.add(o);
}
function fxClearAll() {   // drop every live particle / ring / bolt and empty the trail (leaving the showcase)
  for (const sp of VFX.sparks) sp.life = 0; for (const c of VFX.conf) c.life = 0; for (const r of VFX.rings) r.life = 0; for (const p of puffState) p.life = 0;
  for (const b of BOLTS) b.life = 0; FX.trail.length = 0;
  const col = trailGeo.attributes.color.array; col.fill(0); trailGeo.attributes.color.needsUpdate = true;
}
function cosTrailFrom(idx) { const r = Visual.rigs[idx]; FX.trailStyle = (r && r.look && r.look.ballTrail) || ''; }
function cosConfetti(x, z, cols, fromY, n, spread) {
  for (let i = 0; i < (n || 90); i++) {
    const c = VFX.conf[confNext]; confNext = (confNext + 1) % CONF_N;
    const th = Math.random() * Math.PI * 2, v = (spread || 1) * (1 + Math.random() * 2.2);
    Object.assign(c, {life:1, x:x + (Math.random() - 0.5) * (fromY ? 2 : 0.4), y:fromY || 1.2, z:z + (Math.random() - 0.5) * (fromY ? 2 : 0.4), vx:Math.cos(th) * v * (fromY ? 0.2 : 1), vy:fromY ? -0.5 : 3 + Math.random() * 3, vz:Math.sin(th) * v * (fromY ? 0.2 : 1), ph:Math.random() * 6});
    c.c.set(cols[i % cols.length]);
  }
}
// a jagged bolt from the sky (a few camera-facing line strips, additive), fading out
const BOLTS = [];
function cosBolt(x, z, col) {
  const pts = []; let px = x + (Math.random() - 0.5) * 0.6, pz = z + (Math.random() - 0.5) * 0.6;
  for (let y = 7; y >= 0; y -= 0.35) { pts.push(new THREE.Vector3(px, y, pz)); px += (Math.random() - 0.5) * 0.35; pz += (Math.random() - 0.5) * 0.35; px += (x - px) * 0.25; pz += (z - pz) * 0.25; }
  const line = new THREE.Mesh(cosTube(pts, 0.045, 6), new THREE.MeshBasicMaterial({color:col, transparent:true, opacity:0.55, blending:THREE.AdditiveBlending, depthWrite:false}));
  const glow = new THREE.Mesh(cosTube(pts, 0.014, 6), new THREE.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:1, depthWrite:false}));
  line.frustumCulled = glow.frustumCulled = false; (FXH.host || scene).add(line, glow); BOLTS.push({line, glow, life:0.45});
}
function cosWinFx(idx, style) { const a = Sim.players[idx]; if (a) cosWinFxAt(a.pos.x, a.pos.z, style); }
function cosWinFxAt(x, z, style, small) {   // small: the Customize preview (fireworks lower and closer, smaller rings)
  const base = {x, y:1.0, z};
  if (style === 'confetti') { cosConfetti(x, z, [0xff4d6d, 0xffd23f, 0x4fc3ff, 0x5ee08a, 0xb46cff, 0xffffff]); vfxBurst(base, 0xffd23f, 24, 4, 1.4); }
  else if (style === 'sparks') { vfxBurst(base, 0xffb238, 70, 6, 1.3); vfxRing({x, y:0, z}, 0xffb238, 1.6, true, 0.6); vfxRing(base, 0xffffff, 1.1, false, 0.4); }
  else if (style === 'stars') { for (let k = 0; k < 3; k++) setTimeout(() => { vfxBurst({x, y:1.4 + k * 0.3, z}, k % 2 ? 0xffffff : 0xffe27a, 36, 3.5, 1.1); vfxRing({x, y:1.4 + k * 0.3, z}, 0xffe27a, 0.9, false, 0.35); }, k * 140); }
  else if (style === 'fireworks') {
    const cols = [0xff4d6d, 0x4fc3ff, 0xffd23f, 0x5ee08a, 0xb46cff];
    for (let k = 0; k < 4; k++) { const sp = small ? 1.4 : 2.4, ox = x + (Math.random() - 0.5) * sp, oz = z + (Math.random() - 0.5) * sp * 0.4 - (small ? 0.5 : 0), h = small ? 1.7 + Math.random() * 0.5 : 3.2 + Math.random() * 1.4, c = cols[(Math.random() * cols.length) | 0];
      for (let j = 0; j < 6; j++) setTimeout(() => vfxBurst({x:ox, y:0.4 + h * j / 6, z:oz}, 0xffe0a0, 2, 0.4, 0.2), k * 260 + j * 45);
      setTimeout(() => { vfxBurst({x:ox, y:h, z:oz}, c, 60, small ? 3.5 : 6.5, 0.6); vfxRing({x:ox, y:h, z:oz}, c, small ? 0.9 : 2.2, false, 0.5); }, k * 260 + 300); }
  }
  else if (style === 'lightning') { cosBolt(x + 0.3, z, 0x9b8cff); setTimeout(() => cosBolt(x - 0.4, z + 0.2, 0xc4b8ff), 120); vfxRing({x, y:0, z}, 0x9b8cff, 2.4, true, 0.55); vfxBurst({x, y:0.1, z}, 0xc4b8ff, 50, 5, 1.2); FX.shake = Math.max(FX.shake, 0.04); }
  else if (style === 'royal') { cosConfetti(x, z, [0xffd23f, 0xffe9a6, 0xf4c542, 0xffffff], 4.5, 140); vfxRing({x, y:0, z}, 0xffd23f, 2.0, true, 0.8); vfxBurst({x, y:1.8, z}, 0xffd23f, 40, 3, 1.2); }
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
function cosWalkEmit(dt, st, pos, shirt) {   // (v2.11.2 also the Customize showcase)
  const a = {pos}, r = {look:{shirt}};
  WALK.acc += dt; const step = 1 / 40; if (WALK.acc < step) return; WALK.acc = 0;
  const ring = (rad, y) => { const th = Math.random() * Math.PI * 2; return {x:a.pos.x + Math.cos(th) * rad, y, z:a.pos.z + Math.sin(th) * rad}; };
  if (st === 'smoke') { for (let k = 0; k < 3; k++) vfxBurst(ring(0.5, 0.05), 0x8a93a3, 1, 0.5, 0.25); if (Math.random() < 0.6) fxPuffAt(a.pos.x + (Math.random() - 0.5) * 0.9, a.pos.z + (Math.random() - 0.5) * 0.9); }
  else if (st === 'sparkles') { for (let k = 0; k < 3; k++) vfxBurst(ring(0.35 + Math.random() * 0.3, 0.2 + Math.random() * 1.6), Math.random() < 0.5 ? 0xffe27a : 0xffffff, 1, 0.3, 0.6); }
  else if (st === 'flames') { for (let k = 0; k < 7; k++) vfxBurst(ring(0.45 + Math.random() * 0.15, 0.05), Math.random() < 0.5 ? 0xff6a00 : 0xffc23d, 1, 0.6, 2.6); if (Math.random() < 0.08) vfxRing({x:a.pos.x, y:0, z:a.pos.z}, 0xff6a00, 1.4, true, 0.5); }
  else if (st === 'aura') { const c = r.look.shirt || '#7b5cff'; for (let k = 0; k < 3; k++) vfxBurst(ring(0.4, 0.1 + Math.random() * 0.4), c, 1, 0.4, 2.6); if (Math.random() < 0.06) vfxRing({x:a.pos.x, y:0, z:a.pos.z}, c, 1.2, true, 0.7); }
  else if (st === 'storm') { if (Math.random() < 0.06) { cosBolt(a.pos.x + (Math.random() - 0.5) * 2, a.pos.z + (Math.random() - 0.5) * 2, 0x9b8cff); vfxRing({x:a.pos.x, y:0, z:a.pos.z}, 0x9b8cff, 1.4, true, 0.4); } vfxBurst(ring(0.5, 0.05), 0xc4b8ff, 1, 1.2, 0.5); }
}
