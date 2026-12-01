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
function fxHit(info) {
  const p = info && info.power || 0;
  if (p > 0.6 || (info && info.type === 'overhead')) FX.shake = Math.max(FX.shake, 0.035 * p + (info.type === 'overhead' ? 0.03 : 0));
}

function fxUpdate(dt, ballPos, ballSpeed) {
  // trail
  FX.trail.unshift(ballPos.clone()); if (FX.trail.length > TRAIL_N) FX.trail.pop();
  const arc = BODY_STYLE === 'arcade';
  const show = S.trail === 'off' ? 0 : clamp((ballSpeed - (arc ? 3 : 7)) / (arc ? 5 : 8), 0, 1) * (Match.state === 'rally' ? 1 : 0.4);
  const tc = arc ? VFX.trailCol : null, tw = arc ? 1.9 : 0.9;
  const pos = trailGeo.attributes.position.array, col = trailGeo.attributes.color.array;
  const cam = FX.cam || camera;
  for (let i = 0; i < TRAIL_N; i++) {
    const p = FX.trail[Math.min(i, FX.trail.length - 1)], q = FX.trail[Math.min(i + 1, FX.trail.length - 1)];
    const dir = _fxv1.subVectors(p, q); if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1);
    const toCam = _fxv2.subVectors(cam.position, p).normalize();
    const side = dir.cross(toCam).normalize().multiplyScalar(BALL_R * tw * (1 - i / TRAIL_N));
    pos.set([p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z], i * 6);
    const al = show * 0.55 * (1 - i / TRAIL_N) ** 1.5;
    if (tc) col.set([tc.r, tc.g, tc.b, al * 1.3, tc.r, tc.g, tc.b, al * 1.3], i * 8); else col.set([1, 0.95, 0.7, al, 1, 0.95, 0.7, al], i * 8);
  }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.color.needsUpdate = true;
  // squash: briefly flatten the ball when it hits the court
  if (FX.squash > 0) { FX.squash -= dt; const k = Math.max(0, FX.squash) / 0.075; ballRoot.scale.set(1 + 0.2 * k, 1 - 0.3 * k, 1 + 0.2 * k); }
  else ballRoot.scale.set(1, 1, 1);
  // puffs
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
  FX.shake = Math.max(0, FX.shake - dt * 0.15);
  FX.serveCam = Math.max(0, FX.serveCam - dt);
  if (typeof vfxUpdate === 'function') vfxUpdate(dt, ballPos);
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
    fov = lerp(50, FX.matchPoint ? 22 : 30, k);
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
