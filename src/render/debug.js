// ======================= DEBUG VIEW (press H) =======================
// Draws: both paddle hitboxes (face + contact tolerance; green = live, grey = idle,
// red = just hit), each swing's planned contact point, the ball's predicted trajectory
// with predicted bounce marks (green in / red out), the actual ball trail, the last
// contact point, and the physical net top + court boundaries. Text panel shows timing.
const Debug = {on:false, group:new THREE.Group(), trail:[], panel:null, flash:[0, 0]};
scene.add(Debug.group); Debug.group.visible = false;

(function buildDebug() {
  const G = Debug.group, lm = c => new THREE.LineBasicMaterial({color:c, depthTest:false, transparent:true});
  Debug.hit = [];
  for (let i = 0; i < 2; i++) {
    const o = new THREE.Group();
    const mk = scale => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(65 * 3), 3)); const l = new THREE.Line(g, lm(0xffffff)); l.renderOrder = 999; o.add(l); return l; };
    o.userData.face = mk(); o.userData.tol = mk();
    const n = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 0.25, 0x00ffff, 0.06, 0.04); o.add(n);
    const planned = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({color:0xffff00, wireframe:true, depthTest:false}));
    G.add(o, planned); Debug.hit.push({o, planned});
  }
  const traj = new THREE.BufferGeometry(); traj.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(1200 * 3), 3));
  Debug.traj = new THREE.Line(traj, lm(0x33ddff)); G.add(Debug.traj);
  const trail = new THREE.BufferGeometry(); trail.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(240 * 3), 3));
  Debug.trailLine = new THREE.Line(trail, lm(0xff44ff)); G.add(Debug.trailLine);
  Debug.bounceMarks = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.08, 20), new THREE.MeshBasicMaterial({color:0x00ff00, side:THREE.DoubleSide, depthTest:false})); m.rotation.x = -Math.PI / 2; G.add(m); return m; });
  Debug.contact = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 12, 8), new THREE.MeshBasicMaterial({color:0xff3333, wireframe:true, depthTest:false})); G.add(Debug.contact);
  // physical net top + boundaries
  const np = []; for (let i = 0; i <= 40; i++) { const x = -NET_POST_X + 2 * NET_POST_X * i / 40; np.push(new THREE.Vector3(x, netTopAt(x), 0)); }
  G.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(np), lm(0xff8800)));
  const rect = (x, z1, z2) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-x, 0.02, z1), new THREE.Vector3(x, 0.02, z1), new THREE.Vector3(x, 0.02, z2), new THREE.Vector3(-x, 0.02, z2)]), lm(0xff2222));
  G.add(rect(HW, -HL, HL), rect(HW, -KITCHEN, KITCHEN));
  Debug.panel = document.createElement('div');
  Debug.panel.style.cssText = 'position:fixed;top:48px;right:10px;background:rgba(0,0,0,.72);padding:8px 10px;border-radius:8px;font:12px/1.45 ui-monospace,Menlo,monospace;white-space:pre;display:none;pointer-events:none;z-index:5';
  document.body.appendChild(Debug.panel);
})();

function toggleDebug() { Debug.on = !Debug.on; Debug.group.visible = Debug.on; Debug.panel.style.display = Debug.on ? 'block' : 'none'; }
function debugOnHit(side) { Debug.flash[side] = 0.35; }

function setLoop(line, a, b, n, z) {
  const arr = line.geometry.attributes.position.array;
  for (let i = 0; i <= 64; i++) {
    const th = i / 64 * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    arr[i * 3] = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n); arr[i * 3 + 1] = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n); arr[i * 3 + 2] = z;
  }
  line.geometry.attributes.position.needsUpdate = true;
}

function updateDebug(tr, dt, ballPos, fps) {
  if (!Debug.on) return;
  for (let i = 0; i < 2; i++) {
    const a = Sim.players[i], h = Debug.hit[i], d = a.dims, pose = paddlePose(a, tr);
    applyPose(h.o, pose);
    setLoop(h.o.userData.face, d.a, d.b, d.n, 0);
    setLoop(h.o.userData.tol, d.a + BALL_R * 0.75, d.b + BALL_R * 0.75, d.n, 0);
    Debug.flash[i] -= dt;
    const live = swingActive(a.swing, tr);
    const col = Debug.flash[i] > 0 ? 0xff3333 : live ? 0x33ff66 : 0x888888;
    h.o.userData.face.material.color.setHex(col); h.o.userData.tol.material.color.setHex(col); h.o.userData.tol.material.opacity = 0.5;
    h.planned.visible = !!a.swing; if (a.swing) h.planned.position.set(a.swing.C.x, a.swing.C.y, a.swing.C.z);
  }
  // predicted path
  const pred = predictPath(Sim.ball, 2.5, 1 / 240, 2), arr = Debug.traj.geometry.attributes.position.array;
  const n = Math.min(pred.pts.length, 1200);
  for (let i = 0; i < n; i++) { arr[i * 3] = pred.pts[i].x; arr[i * 3 + 1] = pred.pts[i].y; arr[i * 3 + 2] = pred.pts[i].z; }
  Debug.traj.geometry.setDrawRange(0, n); Debug.traj.geometry.attributes.position.needsUpdate = true;
  Debug.bounceMarks.forEach((m, i) => {
    const b = pred.bounces[i]; m.visible = !!b;
    if (b) { m.position.set(b.x, 0.025, b.z); m.material.color.setHex(courtCall(b.x, b.z, b.z > 0 ? 0 : 1).in ? 0x00ff00 : 0xff2222); }
  });
  // actual trail
  Debug.trail.push(ballPos.clone()); if (Debug.trail.length > 240) Debug.trail.shift();
  const ta = Debug.trailLine.geometry.attributes.position.array;
  Debug.trail.forEach((p, i) => { ta[i * 3] = p.x; ta[i * 3 + 1] = p.y; ta[i * 3 + 2] = p.z; });
  Debug.trailLine.geometry.setDrawRange(0, Debug.trail.length); Debug.trailLine.geometry.attributes.position.needsUpdate = true;
  const lc = Sim.lastContact;
  Debug.contact.visible = !!lc; if (lc) Debug.contact.position.set(lc.p.x, lc.p.y, lc.p.z);

  const b = Sim.ball, spd = vlen(b.v), rpm = vlen(b.w) * 60 / (2 * Math.PI);
  const call = Match.lastCall;
  let s = `DEBUG (H)        ${fps.toFixed(0)} fps\nphysics ${TICK_HZ} Hz x ${SUBSTEPS} substeps (${TICK_HZ * SUBSTEPS} Hz CCD)\n`;
  s += `state ${Match.state}  shots ${Match.shots}  bounces ${Match.bounces}\n`;
  s += `ball ${(spd * 3.6).toFixed(0)} km/h  spin ${rpm.toFixed(0)} rpm${b.rolling ? '  rolling' : ''}\n`;
  for (const a of Sim.players) {
    const sw = a.swing;
    s += `${NAME[a.side].padEnd(4)} ${sw ? sw.type.padEnd(8) + (swingActive(sw, tr) ? ' LIVE' : sw.hitDone ? ' hit ' : ' ----') : 'ready'}\n`;
  }
  if (lc) {
    const ms = Math.round(lc.dtc * 1000);
    s += `\nlast contact: ${NAME[lc.side]} ${lc.type}${lc.edge ? '  EDGE/FRAME' : ''}\n`;
    s += `  timing ${ms === 0 ? 'perfect' : Math.abs(ms) + ' ms ' + (ms < 0 ? 'early' : 'late')}  (${Math.round(lc.qT * 100)}%)\n`;
    s += `  sweet spot ${Math.round(lc.sweet * 100)}%  face (${(lc.lx * 100).toFixed(1)}, ${(lc.ly * 100).toFixed(1)}) cm\n`;
    s += `  power ${Math.round(lc.power * 100)}%  face ${lc.faceSide > 0 ? 'front' : 'back'}\n`;
  }
  if (call) s += `\nline call: ${call.in === false ? 'OUT' : 'IN'}  ${(Math.abs(call.margin) * 100).toFixed(1)} cm ${call.margin >= 0 ? 'inside' : 'outside'}`;
  if (typeof perfDebugLine === 'function') s += '\n' + perfDebugLine();   // (v2.20 frame timing)
  Debug.panel.textContent = s;
}
