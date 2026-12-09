// v2.25.0 auras: an effect round the player's feet (look.aura, items 'aura:<id>'). Owner: "always on, kept low".
// In a rally (and while the serve is in the air) it stays below AURA_LOW, round the feet and legs, so it never covers
// the ball or the far player; between points, in the walkout and in menus it grows to the whole body (AURA_HIGH).
// Each aura = one flat ground ring per player (the only part drawn on Low quality) + particles from the shared PFX
// pools (particles.js) - thin and short-lived, like the rank smoke. Every spawn is clamped so it can't rise above the
// current height limit H (AURA_STATS records the highest point any spawn can reach, for the browser check).
const AURA_LOW = 1.0, AURA_HIGH = 1.9, AURA_EASE = 0.4, AURA_R = 0.6;
const AURA = [];   // per player idx: {style, H, acc, t, ring}
const AURA_STATS = {spawned:0, lowTop:0, highTop:0};
const _auC = new THREE.Color();

// a spawn kept under H: its start height and upward speed are capped so y can't pass H within its life
// (cap: a lower limit for this spawn, e.g. the haze; H still says which situation it's counted in)
function auraSpawn(o, H, cap) {
  const life = o.life || 1, up = Math.max(0, -(o.grav || 0)), L = cap || H;
  o.y = Math.min(o.y, L - 0.03);
  let top = o.y + Math.max(0, o.vy || 0) * life + 0.5 * up * life * life;
  if (top > L) { o.vy = Math.max(0, (L - o.y - 0.5 * up * life * life) / life); top = o.y + o.vy * life + 0.5 * up * life * life; }
  AURA_STATS.spawned++;
  if (H <= AURA_LOW + 0.001) AURA_STATS.lowTop = Math.max(AURA_STATS.lowTop, top);
  else AURA_STATS.highTop = Math.max(AURA_STATS.highTop, top);
  PFX.spawn(o);
}
const auraAng = () => Math.random() * 6.2832;
// a point round the feet: radius r0..r1 (m), height y0..y1 (clamped later)
function auraAround(pos, r0, r1, y0, y1) { const a = auraAng(), r = pRnd(r0, r1); return {x:pos.x + Math.cos(a) * r, y:pRnd(y0, y1), z:pos.z + Math.sin(a) * r, a, r}; }
// how many to spawn this frame at `rate` per second (fractional carry in st.acc)
function auraCount(st, rate, dt) { st.acc = (st.acc || 0) + rate * dt; const n = Math.floor(st.acc); st.acc -= n; return Math.min(n, 6); }

// the haze every aura sits in: big soft puffs in its colour round the legs (the whole body between points), normal
// blending so it shows on any court; their centres stay under 0.6 H, so the puffs' tops stay under H
function auraHaze(st, pos, H, dt, col, a, smoke) {
  st.hz = (st.hz || 0) + 9 * dt;
  for (; st.hz >= 1; st.hz--) { const p = auraAround(pos, 0.2, 0.45, 0.12, H * 0.5), c = col.isColor ? [col.r, col.g, col.b] : pcol(col).slice(0, 3);
    auraSpawn({alpha:true, x:p.x, y:p.y, z:p.z, vy:pRnd(0.08, 0.25), life:pRnd(0.8, 1.1), tex:PT.smoke, rot:Math.random() * 6.28, spin:pRnd(-0.6, 0.6), size:pRnd(0.34, 0.46), size1:0.56,
      c0:[c[0], c[1], c[2], a * 1.8], c1:[c[0], c[1], c[2], 0], drag:0.5}, H, H * 0.6); }
}
const AURAS = {
  golddust:{ring:{col:0xffcf4a, a:0.32}, emit(st, pos, H, dt) {   // glittering motes drifting up
    auraHaze(st, pos, H, dt, 0xffd45a, 0.16);
    for (let n = auraCount(st, 20, dt); n--;) { const p = auraAround(pos, 0.15, 0.5, 0.05, H * 0.85);
      auraSpawn({x:p.x, y:p.y, z:p.z, vy:pRnd(0.1, 0.35), life:pRnd(0.6, 1.0), tex:PT.star, size:pRnd(0.09, 0.15), size1:0.04, twinkle:14,
        c0:phot(0xffd45a, 0.45, 1), c1:pcol(0xffb020, 0), drag:0.8, spin:pRnd(-3, 3)}, H); }
  }},
  frost:{ring:{col:0xa8dcff, a:0.4}, emit(st, pos, H, dt) {   // snowflakes swirling round the feet
    auraHaze(st, pos, H, dt, 0xd2efff, 0.2);
    for (let n = auraCount(st, 18, dt); n--;) { const p = auraAround(pos, 0.35, 0.55, 0.04, Math.min(H, AURA_LOW) * 0.45), sp = pRnd(0.6, 1.0);
      auraSpawn({x:p.x, y:p.y, z:p.z, vx:-Math.sin(p.a) * sp, vz:Math.cos(p.a) * sp, vy:pRnd(0.15, 0.4) * (H > AURA_LOW + 0.1 ? 2 : 1), life:pRnd(0.7, 1.0),
        tex:PT.star, size:pRnd(0.09, 0.13), size1:0.05, spin:pRnd(-4, 4), flutter:1.5, c0:phot(0xcfeeff, 0.4, 0.95), c1:pcol(0x8fd0ff, 0), drag:1.2}, H); }
  }},
  shadow:{ring:{col:0x140a1e, a:0.55, normal:true}, emit(st, pos, H, dt) {   // dark thin wisps (normal blending: reads on a bright court)
    auraHaze(st, pos, H, dt, 0x1a0b26, 0.22, true);
    for (let n = auraCount(st, 15, dt); n--;) { const p = auraAround(pos, 0.2, 0.45, 0.03, 0.25);
      auraSpawn({alpha:true, x:p.x, y:p.y, z:p.z, vy:pRnd(0.5, 0.9), vx:pRnd(-0.1, 0.1), vz:pRnd(-0.1, 0.1), life:pRnd(0.7, 0.95), tex:PT.smoke,
        w:pRnd(0.14, 0.2), h:pRnd(0.3, 0.44), size1:0.36, rot:0, c0:[0.05, 0.02, 0.09, 0.62], c1:[0.02, 0.0, 0.04, 0], drag:0.5}, H); }
  }},
  electric:{ring:{col:0x7fb4ff, a:0.36}, emit(st, pos, H, dt) {   // small arcs crackling round the legs + sparks
    auraHaze(st, pos, H, dt, 0x7fb0ff, 0.16);
    st.arc = (st.arc || 0) - dt;
    if (st.arc <= 0 && typeof cosBoltPath === 'function') {
      st.arc = pRnd(0.35, 0.6);
      const a = auraAng(), r = pRnd(0.25, 0.4), top = Math.min(H - 0.05, pRnd(0.35, 0.8) * (H > AURA_LOW + 0.1 ? H * 0.7 : H)), b = a + pRnd(0.6, 1.4);
      const pts = cosBoltPath(pos.x + Math.cos(a) * r, 0.03, pos.z + Math.sin(a) * r, pos.x + Math.cos(b) * r * 0.7, top, pos.z + Math.sin(b) * r * 0.7, 0.06, 0.07);
      cosBoltMesh(pts, 0.006, 0x6fa8ff);
      if (H <= AURA_LOW + 0.001) AURA_STATS.lowTop = Math.max(AURA_STATS.lowTop, top); else AURA_STATS.highTop = Math.max(AURA_STATS.highTop, top);
    }
    for (let n = auraCount(st, 10, dt); n--;) { const p = auraAround(pos, 0.2, 0.45, 0.05, H * 0.6);
      auraSpawn({x:p.x, y:p.y, z:p.z, vx:pRnd(-1, 1), vy:pRnd(0.2, 1.0), vz:pRnd(-1, 1), life:pRnd(0.18, 0.32), tex:PT.spark, size:pRnd(0.06, 0.09), size1:0.02,
        stretch:0.04, c0:phot(0x9cc4ff, 0.5, 1), c1:pcol(0x4a7cff, 0), drag:3}, H); }
  }},
  rainbow:{ring:{col:0xffffff, a:0.42, hue:true}, emit(st, pos, H, dt) {   // a hue-cycling ring + a few glow motes
    auraHaze(st, pos, H, dt, _auC.setHSL((st.t * 0.25 + 0.1) % 1, 1, 0.65), 0.16);
    for (let n = auraCount(st, 10, dt); n--;) { const p = auraAround(pos, 0.3, 0.55, 0.05, H * 0.5);
      _auC.setHSL((st.t * 0.25 + Math.random() * 0.3) % 1, 1, 0.6);
      auraSpawn({x:p.x, y:p.y, z:p.z, vy:pRnd(0.2, 0.5), life:pRnd(0.7, 1.0), tex:PT.glow, size:pRnd(0.12, 0.18), size1:0.04,
        c0:[_auC.r, _auC.g, _auC.b, 0.9], c1:[_auC.r, _auC.g, _auC.b, 0], drag:0.6}, H); }
  }},
  ember:{ring:{col:0xff7a2a, a:0.4}, emit(st, pos, H, dt) {   // sparks rising off a warm glow ring
    auraHaze(st, pos, H, dt, 0xff8a3a, 0.18);
    for (let n = auraCount(st, 30, dt); n--;) { const p = auraAround(pos, 0.2, 0.5, 0.03, 0.2);
      auraSpawn({x:p.x, y:p.y, z:p.z, vx:pRnd(-0.15, 0.15), vy:pRnd(0.7, 1.6), vz:pRnd(-0.15, 0.15), life:pRnd(0.6, 1.0), tex:PT.ember, size:pRnd(0.07, 0.11),
        size1:0.025, flutter:1.2, c0:phot(0xffa040, 0.55, 1), c1:pcol(0xff3a00, 0), drag:0.4}, H); }
  }}
};

// the ground ring: a soft annulus on a flat quad (white texture, tinted per style)
let AURA_TEX = null;
function auraRingTex() {
  if (AURA_TEX) return AURA_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.45, 'rgba(255,255,255,0.12)'); g.addColorStop(0.72, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.8, 'rgba(255,255,255,1)'); g.addColorStop(0.9, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return AURA_TEX = new THREE.CanvasTexture(c);
}
function auraRingFor(st, style, host) {
  const R = AURAS[style].ring;
  if (st.ring && st.style === style && st.ring.parent === host) return st.ring;
  if (st.ring) { st.ring.parent && st.ring.parent.remove(st.ring); st.ring.material.dispose(); }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(AURA_R * 2.2, AURA_R * 2.2), new THREE.MeshBasicMaterial({map:auraRingTex(), color:R.col, transparent:true,
    opacity:R.a, depthWrite:false, blending:R.normal ? THREE.NormalBlending : THREE.AdditiveBlending, toneMapped:!!R.normal,
    polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.name = 'AuraRing'; m.frustumCulled = false;
  host.add(m); st.ring = m; st.style = style;
  return m;
}
// one frame of an aura at pos (feet) with height limit H: ring + particles (st keeps its spawn carry / clock / ring)
function auraEmitAt(style, pos, H, dt, st, host, low) {
  const A = AURAS[style];
  if (!A) { if (st.ring) st.ring.visible = false; return; }
  st.t = (st.t || 0) + dt;
  const ring = auraRingFor(st, style, host || scene), R = A.ring;
  ring.visible = true; ring.position.set(pos.x, 0.012, pos.z); ring.rotation.z = st.t * 0.6;
  const pulse = 1 + 0.06 * Math.sin(st.t * 3.1);
  ring.scale.set(pulse, pulse, 1); ring.material.opacity = R.a * (0.85 + 0.15 * Math.sin(st.t * 2.3));
  if (R.hue) ring.material.color.setHSL((st.t * 0.25) % 1, 1, 0.6);
  if (!low) A.emit(st, pos, H, dt);
}
// each match frame, per player (world.js poseAthlete): ease H toward low (ball in play) / high (else), then draw
function auraUpdate(i, rig, dt) {
  const style = rig && rig.look && rig.look.aura;
  let st = AURA[i];
  if (!style || !AURAS[style] || !rig.root.visible) { if (st && st.ring) st.ring.visible = false; return; }
  if (!st) st = AURA[i] = {H:AURA_HIGH, acc:0, t:0, ring:null, style:''};
  const low = typeof Match !== 'undefined' && (Match.state === 'rally' || Match.state === 'serving');
  const goal = low ? AURA_LOW : AURA_HIGH, k = (AURA_HIGH - AURA_LOW) / AURA_EASE * dt;
  st.H = st.H < goal ? Math.min(goal, st.H + k) : Math.max(goal, st.H - k);
  auraEmitAt(style, rig.root.position, st.H, dt, st, scene, S.quality === 'low');
}
// new players (rebuildPlayers): drop the rings; they're rebuilt on the next frame
function auraReset() {
  for (const st of AURA) if (st && st.ring) { st.ring.parent && st.ring.parent.remove(st.ring); st.ring.material.dispose(); st.ring.geometry.dispose(); }
  AURA.length = 0;
}
// the item picture (itempics.js): the whole body in a frozen frame of the aura at full height
function auraPicFrame(host, rig, look, style) {
  if (!AURAS[style]) return null;
  const st = {acc:0, t:0, ring:null, style:''}, pos = {x:0, z:0};
  const emit = () => {}; emit.step = dt => auraEmitAt(style, pos, AURA_HIGH, dt, st, host);
  const undo = picWithFx(emit, 1.0);
  return () => { undo(); if (st.ring) { host.remove(st.ring); st.ring.material.dispose(); st.ring.geometry.dispose(); } };
}
