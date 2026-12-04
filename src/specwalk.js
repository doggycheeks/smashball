// ======================= SPECTATORS ON FOOT (v2.18.1) =======================
// A spectator no longer floats behind the watched player: they stand courtside in first person (no body of their own
// is drawn, so nothing clips into the camera) and walk round the court (WASD / arrows, Shift to hurry; click to look
// with the mouse, or drag; V switches to the broadcast camera and back). A rope border round the court keeps them off
// it (players can run up to HW + 1.5 / HL + 4, so the rope is just outside that); walls, stands and furniture block
// them too (the map's arena colliders).
// Everyone else sees a spectator's body walking about: the watched player's game collects its spectators (each has a
// random id 'sid'), sends their positions to its other spectators ('wspec' / 'wlook' on the watch lobby) and to the
// other players of an online match ('specs' / 'speclook' net messages); positions ~7 times a second, looks once.
const SPEC_BORDER = {x:HW + 2.1, z:HL + 4.6, pad:0.38};   // (regulation court; rebuilt from the live HW / HL in specBorderDims)
const SPEC_EYE = 1.66, SPEC_WALK = 2.2, SPEC_RUN = 4.0, SPEC_SEND = 1 / 7, SPEC_STALE = 3.5;
const SPW = {on:false, fp:true, sid:null, x:0, z:0, yaw:0, pitch:-0.12, lastSend:0, lastPub:0, people:new Map(), bodies:new Map(),
  border:null, looks:{}, lastLooks:0, dragging:false};   // (looks: sid -> {n, look}, kept across rematches)
const specSid = () => SPW.sid || (SPW.sid = 's' + Math.random().toString(36).slice(2, 10));
function specBorderDims() { return {x:HW + 2.1, z:HL + 4.6}; }

// ---------------- the rope border (posts + sagging rope), drawn when spectators are about
function specBorderShow(on) {
  if (!on) { if (SPW.border) { scene.remove(SPW.border); SPW.border = null; } return; }
  if (SPW.border) return;
  const B = specBorderDims(), g = new THREE.Group(); g.name = 'SpecBorder';
  const pts = [];   // posts round the rectangle, ~2.4 m apart
  const side = (ax, az, bx, bz) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2.4)); for (let i = 0; i < n; i++) pts.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]); };
  side(-B.x, -B.z, B.x, -B.z); side(B.x, -B.z, B.x, B.z); side(B.x, B.z, -B.x, B.z); side(-B.x, B.z, -B.x, -B.z);
  const metal = new THREE.MeshStandardMaterial({color:0xd8b45a, metalness:0.8, roughness:0.3});
  const postG = new THREE.CylinderGeometry(0.025, 0.03, 0.95, 10); postG.translate(0, 0.475, 0);
  const baseG = new THREE.CylinderGeometry(0.15, 0.17, 0.04, 16); baseG.translate(0, 0.02, 0);
  const topG = new THREE.SphereGeometry(0.045, 12, 8); topG.translate(0, 0.97, 0);
  for (const [geo, m] of [[postG, metal], [baseG, metal], [topG, metal]]) {
    const im = new THREE.InstancedMesh(geo, m, pts.length), M = new THREE.Matrix4();
    pts.forEach(([x, z], i) => im.setMatrixAt(i, M.makeTranslation(x, 0, z)));
    im.castShadow = true; g.add(im);
  }
  const ropeM = new THREE.MeshStandardMaterial({color:0xb3122e, roughness:0.75}), geos = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(ax, 0.9, az), new THREE.Vector3((ax + bx) / 2, 0.62, (az + bz) / 2), new THREE.Vector3(bx, 0.9, bz));
    geos.push(new THREE.TubeGeometry(c, 10, 0.016, 6, false));
  }
  const rope = new THREE.Mesh(specMerge(geos), ropeM); rope.castShadow = true; g.add(rope);
  scene.add(g); SPW.border = g;
}

function specMerge(geos) {   // indexed geometries with the same attributes -> one (the bundle has no BufferGeometryUtils)
  const names = Object.keys(geos[0].attributes), out = new THREE.BufferGeometry(), idx = [];
  let base = 0;
  for (const n of names) {
    const size = geos[0].attributes[n].itemSize, arr = new Float32Array(geos.reduce((t, g) => t + g.attributes[n].array.length, 0));
    let o = 0; for (const g of geos) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  for (const g of geos) { const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base); base += g.attributes.position.count; }
  out.setIndex(idx); return out;
}

// ---------------- walking (the spectator's own game)
function specWalkStart() {
  const B = specBorderDims();
  SPW.on = true; SPW.fp = true; specSid();
  SPW.x = B.x + 0.9; SPW.z = HL * 0.45; SPW.yaw = Math.PI / 2 + 0.25; SPW.pitch = -0.14;   // courtside by the kitchen line (clear of the umpire's chair), looking across the court
  specCollide();
  specBorderShow(true);
  SPW.lastSend = 0;
}
function specWalkStop() {
  SPW.on = false;
  if (document.pointerLockElement === renderer.domElement) try { document.exitPointerLock(); } catch (e) {}
}
// circle (radius pad) vs the rope rectangle (stay outside), the arena boxes (walls / stands / furniture) and a far limit
function specCollide() {
  const B = specBorderDims(), r = SPEC_BORDER.pad;
  for (let it = 0; it < 3; it++) {
    // the court inside the rope: push out the short way
    const ix = B.x + r - Math.abs(SPW.x), iz = B.z + r - Math.abs(SPW.z);
    if (ix > 0 && iz > 0) { if (ix < iz) SPW.x = Math.sign(SPW.x || 1) * (B.x + r); else SPW.z = Math.sign(SPW.z || 1) * (B.z + r); }
    for (const bx of (Arena.boxes || [])) {
      if (bx.max.y < 0.25 || bx.min.y > 1.7) continue;   // floor bits / things overhead
      const cx = clamp(SPW.x, bx.min.x, bx.max.x), cz = clamp(SPW.z, bx.min.z, bx.max.z), dx = SPW.x - cx, dz = SPW.z - cz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d > 1e-6) { SPW.x = cx + dx / d * r; SPW.z = cz + dz / d * r; }
      else {   // inside the box: out through the nearest face
        const o = [[bx.min.x - r - SPW.x, 0], [bx.max.x + r - SPW.x, 0], [0, bx.min.z - r - SPW.z], [0, bx.max.z + r - SPW.z]].sort((p, q) => Math.hypot(...p) - Math.hypot(...q))[0];
        SPW.x += o[0]; SPW.z += o[1];
      }
    }
    SPW.x = clamp(SPW.x, -18, 18); SPW.z = clamp(SPW.z, -22, 22);
  }
}
function specWalkStep(dt) {
  if (Game.paused) return;
  const k = c => !!keys[c], turn = (k('KeyQ') ? 1 : 0) - (k('KeyE') ? 1 : 0);
  SPW.yaw += turn * dt * 2.2;
  const f = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0), s = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  const sp = (k('ShiftLeft') || k('ShiftRight') ? SPEC_RUN : SPEC_WALK), n = Math.hypot(f, s) || 1;
  // forward = where you look on the ground: (-sin yaw, -cos yaw); right = (cos yaw, -sin yaw)
  const fx = -Math.sin(SPW.yaw), fz = -Math.cos(SPW.yaw), rx = Math.cos(SPW.yaw), rz = -Math.sin(SPW.yaw);
  const ox = SPW.x, oz = SPW.z;
  SPW.x += (fx * f + rx * s) / n * sp * dt; SPW.z += (fz * f + rz * s) / n * sp * dt;
  specCollide();
  SPW.vx = (SPW.x - ox) / Math.max(dt, 1e-3); SPW.vz = (SPW.z - oz) / Math.max(dt, 1e-3);
}
// called at the top of directCamera: the first-person view (returns true when it drew the camera)
function specWalkCamera(cam, dt) {
  if (Game.mode !== 'watch' || !SPW.on || !SPW.fp || FX.replay) return false;
  specWalkStep(dt);
  const bob = Math.hypot(SPW.vx || 0, SPW.vz || 0) > 0.3 ? Math.sin(performance.now() / 160) * 0.025 : 0;
  cam.position.set(SPW.x, SPEC_EYE + bob, SPW.z);
  cam.rotation.set(SPW.pitch, SPW.yaw, 0, 'YXZ');
  if (Math.abs(cam.fov - 72) > 0.01) { cam.fov = 72; cam.updateProjectionMatrix(); }
  cam.userData.base = null;   // (the broadcast camera starts fresh after V)
  return true;
}
// mouse look: click the game to lock the pointer (Esc frees it), or hold a button and drag
renderer.domElement.addEventListener('mousedown', () => {
  if (app !== 'game' || Game.mode !== 'watch' || !SPW.on || !SPW.fp) return;
  SPW.dragging = true;
  if (document.pointerLockElement !== renderer.domElement) try { renderer.domElement.requestPointerLock(); } catch (e) {}
});
addEventListener('mouseup', () => { SPW.dragging = false; });
addEventListener('mousemove', e => {
  if (app !== 'game' || Game.mode !== 'watch' || !SPW.on || !SPW.fp) return;
  const locked = document.pointerLockElement === renderer.domElement;
  if (!locked && !SPW.dragging) return;
  SPW.yaw -= (e.movementX || 0) * 0.0024; SPW.pitch = clamp(SPW.pitch - (e.movementY || 0) * 0.0022, -1.25, 1.1);
});
addEventListener('keydown', e => {
  if (app !== 'game' || Game.mode !== 'watch' || !SPW.on || e.repeat || Replay.on) return;
  if (e.code === 'KeyV') {
    SPW.fp = !SPW.fp;
    if (!SPW.fp && document.pointerLockElement === renderer.domElement) try { document.exitPointerLock(); } catch (er) {}
    hudHint(SPW.fp ? '<b>On foot</b><br>WASD walk · Shift hurry · click to look round · V: broadcast camera' : '<b>Broadcast camera</b><br>V: back on foot', 3);
  }
});

// ---------------- the registry of spectator bodies (everyone)
function specPerson(sid, o, src) {
  if (!sid || sid === SPW.sid) return;
  let p = SPW.people.get(sid);
  if (!p) { p = {sid, x:o.x || 0, z:o.z || 0, yaw:o.yaw || 0, n:'Spectator', look:null, src}; SPW.people.set(sid, p); }
  if (o.x != null) { p.x = +o.x; p.z = +o.z; p.yaw = +o.yaw || 0; }
  if (o.n) p.n = String(o.n).slice(0, 20);
  if (o.look) { p.look = o.look; SPW.looks[sid] = {n:p.n, look:o.look}; }
  else if (!p.look && SPW.looks[sid]) { p.look = SPW.looks[sid].look; p.n = SPW.looks[sid].n || p.n; }
  p.t = performance.now(); if (src) p.src = src;
  return p;
}
const specList = only => [...SPW.people.values()].filter(p => !only || p.src === only).map(p => [p.sid, +p.x.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(2)]);
function specApplyList(l, src) {
  if (!Array.isArray(l)) return;
  for (const r of l) if (Array.isArray(r) && r[0] !== SPW.sid) specPerson(String(r[0]), {x:r[1], z:r[2], yaw:r[3]}, src);
}

// watched player: messages from its spectators (spectate.js watch lobby)
function specFromViewer(from, m) {
  if (m.k === 'whi') { Watch.sids = Watch.sids || {}; Watch.sids[from] = m.sid; if (m.sid) specPerson(m.sid, {n:m.n, look:m.look}, 'local'); specSendLooks(); }
  else if (m.k === 'wpos' && m.sid) specPerson(m.sid, m, 'local');
}
function specViewerLeft(from) { const sid = Watch.sids && Watch.sids[from]; if (sid) { SPW.people.delete(sid); specBodyRemove(sid); delete Watch.sids[from]; } }
function specSendLooks() {   // every look we know: to our spectators and (our own spectators') to the match's other players
  for (const p of SPW.people.values()) if (p.look) {
    watchSend({k:'wlook', sid:p.sid, n:p.n, look:p.look});
    if (p.src === 'local' && (Game.mode === 'host' || Game.mode === 'guest')) netSend('ctrl', {k:'speclook', sid:p.sid, n:p.n, look:p.look});
  }
}
// match peers (net.js routes 'specs' / 'speclook' here)
function specNet(m) {
  if (m.k === 'specs') {
    specApplyList(m.l, 'peer');
    if (Game.mode === 'host' && Net.multi) netSend('ctrl', {k:'specs', l:m.l});   // (a lobby host passes guests' spectators on)
  } else if (m.k === 'speclook' && m.sid) {
    specPerson(m.sid, {n:m.n, look:m.look}, 'peer');
    if (Game.mode === 'host' && Net.multi) netSend('ctrl', m);
    watchSend({k:'wlook', sid:m.sid, n:m.n, look:m.look});
  }
}
// the spectator: messages from the watched player's game
function specFromHost(m) {
  if (m.k === 'wspec') specApplyList(m.l, 'host');
  else if (m.k === 'wlook') specPerson(m.sid, {n:m.n, look:m.look}, 'host');
}

// every frame in a match: send / publish positions, drop stale people, draw the bodies
function specTick(dt) {
  if (app !== 'game') return;
  const now = performance.now();
  if (Game.mode === 'watch' && SPW.on && Spec.ws && Spec.ws.readyState === 1 && now - SPW.lastSend > SPEC_SEND * 1000) {
    SPW.lastSend = now;
    Spec.ws.send(JSON.stringify({k:'wpos', sid:SPW.sid, x:+SPW.x.toFixed(2), z:+SPW.z.toFixed(2), yaw:+SPW.yaw.toFixed(2)}));
  }
  for (const [sid, p] of SPW.people) if (now - (p.t || 0) > SPEC_STALE * 1000) { SPW.people.delete(sid); specBodyRemove(sid); }
  if (Game.mode !== 'watch' && SPW.people.size && now - SPW.lastPub > SPEC_SEND * 1000) {
    SPW.lastPub = now;
    watchSend({k:'wspec', l:specList()});
    const mine = specList('local');
    if (mine.length && (Game.mode === 'host' || Game.mode === 'guest')) netSend('ctrl', {k:'specs', l:mine});
  }
  if (Game.mode !== 'watch' && now - SPW.lastLooks > 5000 && SPW.people.size) { SPW.lastLooks = now; specSendLooks(); }   // (late joiners / rematches)
  if (Game.mode !== 'watch') specBorderShow(SPW.people.size > 0);
  specBodies(dt);
}
// ---------------- bodies (an athlete rig per spectator, under a turned wrapper: the rig faces -z inside it)
function specBodies(dt) {
  for (const p of SPW.people.values()) {
    if (!p.look) continue;
    let b = SPW.bodies.get(p.sid);
    if (!b) {
      const look = Object.assign({}, p.look), wrap = new THREE.Group(), rig = new AthleteRig(look);
      wrap.add(rig.root); scene.add(wrap);
      const ath = makeAthlete(0, look); ath.facing = -1; ath.pos = {x:0, z:0}; ath.prev = {x:0, z:0}; ath.vel = {x:0, z:0};
      // name tag
      const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
      g.font = '800 52px sans-serif'; const w = Math.min(500, g.measureText('👁 ' + p.n).width + 40);
      g.fillStyle = 'rgba(12,6,48,.78)'; g.beginPath(); g.roundRect ? g.roundRect(256 - w / 2, 8, w, 80, 40) : g.rect(256 - w / 2, 8, w, 80); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('👁 ' + p.n, 256, 50);
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({map:tx, depthWrite:false, transparent:true, toneMapped:false}));
      tag.scale.set(1.4, 0.26, 1); tag.position.y = 2.2 * (look.height || 1); wrap.add(tag);
      b = {wrap, rig, ath, x:p.x, z:p.z, yaw:p.yaw, tag}; SPW.bodies.set(p.sid, b);
    }
    const k = Math.min(1, dt * 8), ox = b.x, oz = b.z;
    b.x += (p.x - b.x) * k; b.z += (p.z - b.z) * k;
    let dy = Math.atan2(Math.sin(p.yaw - b.yaw), Math.cos(p.yaw - b.yaw)); b.yaw += dy * Math.min(1, dt * 6);
    const vx = (b.x - ox) / Math.max(dt, 1e-3), vz = (b.z - oz) / Math.max(dt, 1e-3), y = b.yaw;
    b.ath.vel = {x:vx * Math.cos(y) - vz * Math.sin(y), z:vx * Math.sin(y) + vz * Math.cos(y)};   // into the rig's own frame
    b.wrap.position.set(b.x, 0, b.z); b.wrap.rotation.y = y;
    const t0 = Clock.tickStart, s0 = Clock.span; Clock.tickStart = 0; Clock.span = 0;
    try { const pose = readyPose(b.ath, 0); pose.t = 0; b.rig.update(b.ath, pose, new THREE.Vector3(b.x - Math.sin(y) * 4, 1.5, b.z - Math.cos(y) * 4), dt, false, {state:'menu'}); } catch (e) {}
    Clock.tickStart = t0; Clock.span = s0;
  }
  for (const sid of [...SPW.bodies.keys()]) if (!SPW.people.has(sid)) specBodyRemove(sid);
}
function specBodyRemove(sid) {
  const b = SPW.bodies.get(sid); if (!b) return;
  scene.remove(b.wrap); SPW.bodies.delete(sid);
}
function specReset(all) {   // a new match (the looks stay known) / back to the menu (all)
  for (const sid of [...SPW.bodies.keys()]) specBodyRemove(sid);
  SPW.people.clear(); specBorderShow(false); specWalkStop();
  if (all) { SPW.looks = {}; if (typeof Watch !== 'undefined') Watch.sids = {}; }
}
