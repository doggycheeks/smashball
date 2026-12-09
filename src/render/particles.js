// ======================= PARTICLES (v2.12) =======================
// One GPU-instanced sprite system for every effect (owner: the effects looked very basic - plain round dots). Each
// particle is a camera-facing quad textured from a small painted atlas (soft glow, hot spark streak, 4-point star,
// confetti chip, smoke puff, flame tongue, ring, ember), with its own colour / size over life, spin, flutter, twinkle,
// gravity, drag and - for sparks - stretching along its velocity on screen. Two pools: additive light (sparks, glows,
// stars, flames) and alpha-blended matter (confetti, smoke). Simulated on the CPU (a few thousand at most), drawn with
// one instanced call per pool. Emitters (rockets, fountains) live here too. API: PFX.spawn(opts), PFX.emit(opts),
// PFX.update(dt), PFX.clear(); PFX.meshes are moved between scenes by fxSetHost (fx.js).
const PT = {glow:0, spark:1, star:2, confetti:3, smoke:4, flame:5, ring:6, ember:7, heart:8, coin:9, bubble:10, petal:11};   // (v2.25 the third row: heart .. petal)
function pfxAtlas() {
  const C = 128, cv = document.createElement('canvas'); cv.width = C * 4; cv.height = C * 3; const x = cv.getContext('2d');   // (4 x 3 cells)
  const cell = (i, fn) => { x.save(); x.translate((i % 4) * C, Math.floor(i / 4) * C); fn(C); x.restore(); };
  const radial = (cx, cy, r, stops) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  cell(0, c => { x.fillStyle = radial(c / 2, c / 2, c / 2, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [0.6, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, c, c); });
  cell(1, c => {   // a streak: hot core along x, soft falloff across
    for (let i = 0; i < c; i++) { const u = i / c, a = Math.pow(Math.sin(Math.PI * u), 0.6) * (0.35 + 0.65 * u);
      const g = x.createLinearGradient(0, 0, 0, c); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(i, c * 0.3, 1, c * 0.4); } });
  cell(2, c => {   // a 4-point star with a halo
    x.fillStyle = radial(c / 2, c / 2, c / 2, [[0, 'rgba(255,255,255,.9)'], [0.18, 'rgba(255,255,255,.35)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, c, c);
    x.fillStyle = '#fff'; x.beginPath(); const m = c / 2, L = c * 0.48, w = c * 0.05;
    x.moveTo(m, m - L); x.quadraticCurveTo(m + w, m - w, m + L, m); x.quadraticCurveTo(m + w, m + w, m, m + L); x.quadraticCurveTo(m - w, m + w, m - L, m); x.quadraticCurveTo(m - w, m - w, m, m - L); x.fill(); });
  cell(3, c => {   // a confetti chip: a little rounded rectangle, lit along one edge
    const g = x.createLinearGradient(0, c * 0.3, 0, c * 0.7); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#dcdcdc'); g.addColorStop(1, '#a8a8a8');
    x.fillStyle = g; x.beginPath(); x.roundRect(c * 0.12, c * 0.3, c * 0.76, c * 0.4, c * 0.06); x.fill(); });
  cell(4, c => {   // smoke: a lumpy soft blob
    let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 14; k++) { const px = c / 2 + (r() - 0.5) * c * 0.45, py = c / 2 + (r() - 0.5) * c * 0.45, rr = c * (0.18 + r() * 0.22);
      x.fillStyle = radial(px, py, rr, [[0, 'rgba(255,255,255,.28)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, c, c); } });
  cell(5, c => {   // a flame tongue (points up), white-hot base
    x.beginPath(); x.moveTo(c / 2, c * 0.04); x.bezierCurveTo(c * 0.62, c * 0.35, c * 0.84, c * 0.55, c * 0.78, c * 0.75); x.bezierCurveTo(c * 0.7, c * 0.98, c * 0.3, c * 0.98, c * 0.22, c * 0.75);
    x.bezierCurveTo(c * 0.16, c * 0.55, c * 0.38, c * 0.35, c / 2, c * 0.04); x.closePath();
    const g = x.createLinearGradient(0, c, 0, 0); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.filter = 'blur(3px)'; x.fill(); x.filter = 'none'; });
  cell(6, c => { x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = c * 0.05; x.filter = 'blur(2px)'; x.beginPath(); x.arc(c / 2, c / 2, c * 0.42, 0, 7); x.stroke(); x.filter = 'none';
    x.fillStyle = radial(c / 2, c / 2, c / 2, [[0.75, 'rgba(255,255,255,0)'], [0.84, 'rgba(255,255,255,.35)'], [0.93, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, c, c); });
  cell(7, c => { x.fillStyle = radial(c / 2, c / 2, c * 0.22, [[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, c, c); });
  // v2.25 (shop effects) the third row
  cell(8, c => {   // a heart, soft-edged, lighter at the top-left
    x.beginPath(); const m = c / 2; x.moveTo(m, c * 0.84);
    x.bezierCurveTo(c * 0.1, c * 0.52, c * 0.08, c * 0.18, c * 0.32, c * 0.18); x.bezierCurveTo(c * 0.44, c * 0.18, m, c * 0.28, m, c * 0.34);
    x.bezierCurveTo(m, c * 0.28, c * 0.56, c * 0.18, c * 0.68, c * 0.18); x.bezierCurveTo(c * 0.92, c * 0.18, c * 0.9, c * 0.52, m, c * 0.84); x.closePath();
    const g = x.createLinearGradient(c * 0.2, c * 0.15, c * 0.7, c * 0.85); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#c8c8c8');
    x.fillStyle = g; x.filter = 'blur(1px)'; x.fill(); x.filter = 'none'; });
  cell(9, c => {   // a coin face-on: rim, a raised inner disc, a shine (tinted gold by the colour)
    const m = c / 2; x.fillStyle = '#b0b0b0'; x.beginPath(); x.arc(m, m, c * 0.42, 0, 7); x.fill();
    const g = x.createLinearGradient(0, c * 0.15, 0, c * 0.85); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#bdbdbd');
    x.fillStyle = g; x.beginPath(); x.arc(m, m, c * 0.34, 0, 7); x.fill();
    x.strokeStyle = 'rgba(150,150,150,.9)'; x.lineWidth = c * 0.03; x.beginPath(); x.arc(m, m, c * 0.25, 0, 7); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.ellipse(c * 0.4, c * 0.36, c * 0.08, c * 0.04, -0.7, 0, 7); x.fill(); });
  cell(10, c => {   // a soap bubble: clear middle, bright thin rim, a highlight
    const m = c / 2; x.fillStyle = radial(m, m, c * 0.44, [[0, 'rgba(255,255,255,.04)'], [0.78, 'rgba(255,255,255,.12)'], [0.93, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]);
    x.beginPath(); x.arc(m, m, c * 0.44, 0, 7); x.fill();
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.ellipse(c * 0.36, c * 0.33, c * 0.09, c * 0.05, -0.7, 0, 7); x.fill(); });
  cell(11, c => {   // a petal: a long soft teardrop with a crease
    x.beginPath(); x.moveTo(c / 2, c * 0.08); x.bezierCurveTo(c * 0.82, c * 0.32, c * 0.78, c * 0.8, c / 2, c * 0.92); x.bezierCurveTo(c * 0.22, c * 0.8, c * 0.18, c * 0.32, c / 2, c * 0.08); x.closePath();
    const g = x.createLinearGradient(0, c * 0.08, 0, c * 0.92); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d8d8d8');
    x.fillStyle = g; x.filter = 'blur(1px)'; x.fill(); x.filter = 'none';
    x.strokeStyle = 'rgba(190,190,190,.7)'; x.lineWidth = c * 0.02; x.beginPath(); x.moveTo(c / 2, c * 0.2); x.lineTo(c / 2, c * 0.82); x.stroke(); });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; return t;
}
const PFX_VS = `
attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSize; attribute float iRot; attribute float iTex; attribute vec3 iVel; attribute float iStr;
varying vec2 vUv; varying vec4 vCol; varying float vTex;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec2 q = position.xy * iSize;
  if (iStr > 0.0) {   // a streak: along the velocity as seen on screen, longer the faster it moves
    vec2 d = (modelViewMatrix * vec4(iVel, 0.0)).xy; float L = length(d);
    vec2 dir = L > 1e-4 ? d / L : vec2(1.0, 0.0), perp = vec2(-dir.y, dir.x);
    q = dir * position.x * (iSize.x + L * iStr) + perp * position.y * iSize.y;
  } else { float c = cos(iRot), s = sin(iRot); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
  mv.xy += q; gl_Position = projectionMatrix * mv; vUv = uv; vCol = iCol; vTex = iTex;
}`;
const PFX_FS = `
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying float vTex;
void main() {
  vec2 cell = vec2(mod(vTex, 4.0), floor(vTex / 4.0));
  vec4 t = texture2D(map, vec2((cell.x + vUv.x) / 4.0, (2.0 - cell.y + vUv.y) / 3.0));   // (the canvas is flipped: row 0 is the top third)
  gl_FragColor = vec4(vCol.rgb * t.rgb, vCol.a * t.a);
  if (gl_FragColor.a < 0.003) discard;
  #include <colorspace_fragment>
}`;
class PSystem {
  constructor(max, additive, map) {
    this.max = max; this.n = 0;
    const F = k => new Float32Array(max * k);
    // state
    this.p = F(3); this.v = F(3); this.life = F(1); this.age = F(1); this.s0 = F(2); this.s1 = F(2); this.c0 = F(4); this.c1 = F(4);
    this.rot = F(1); this.rv = F(1); this.grav = F(1); this.drag = F(1); this.tex = F(1); this.str = F(1); this.flut = F(1); this.tw = F(1);
    // GPU
    const g = new THREE.InstancedBufferGeometry(), base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    const A = (name, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = A('iPos', 3); this.aCol = A('iCol', 4); this.aSize = A('iSize', 2); this.aRot = A('iRot', 1); this.aTex = A('iTex', 1); this.aVel = A('iVel', 3); this.aStr = A('iStr', 1);
    g.instanceCount = 0; this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({uniforms:{map:{value:map}}, vertexShader:PFX_VS, fragmentShader:PFX_FS, transparent:true, depthWrite:false,
      blending:additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped:false}));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 3 : 2;
  }
  spawn(o) {
    if (this.n >= this.max) return;
    const i = this.n++, set = (arr, k, val) => { for (let j = 0; j < k; j++) arr[i * k + j] = val[j]; };
    set(this.p, 3, [o.x, o.y, o.z]); set(this.v, 3, [o.vx || 0, o.vy || 0, o.vz || 0]);
    this.life[i] = o.life || 1; this.age[i] = 0;
    const w0 = o.w != null ? o.w : o.size || 0.1, h0 = o.h != null ? o.h : w0, k1 = o.size1 != null ? o.size1 / (o.size || w0) : (o.grow != null ? o.grow : 1);
    set(this.s0, 2, [w0, h0]); set(this.s1, 2, [w0 * k1, h0 * k1]);
    const c0 = o.c0 || o.col || [1, 1, 1, 1], c1 = o.c1 || [c0[0], c0[1], c0[2], 0];
    set(this.c0, 4, c0); set(this.c1, 4, c1);
    this.rot[i] = o.rot != null ? o.rot : Math.random() * 6.28; this.rv[i] = o.spin || 0; this.grav[i] = o.grav || 0; this.drag[i] = o.drag || 0;
    this.tex[i] = o.tex || 0; this.str[i] = o.stretch || 0; this.flut[i] = o.flutter || 0; this.tw[i] = o.twinkle || 0;
  }
  kill(i) {   // move the last particle into slot i
    const j = --this.n; if (i === j) return;
    for (const [arr, k] of [[this.p, 3], [this.v, 3], [this.life, 1], [this.age, 1], [this.s0, 2], [this.s1, 2], [this.c0, 4], [this.c1, 4], [this.rot, 1], [this.rv, 1],
      [this.grav, 1], [this.drag, 1], [this.tex, 1], [this.str, 1], [this.flut, 1], [this.tw, 1]]) for (let q = 0; q < k; q++) arr[i * k + q] = arr[j * k + q];
  }
  update(dt, time) {
    for (let i = this.n - 1; i >= 0; i--) {
      const a = (this.age[i] += dt); if (a >= this.life[i]) { this.kill(i); continue; }
      const dr = Math.exp(-this.drag[i] * dt), f = this.flut[i];
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr - this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      if (f) { this.v[i * 3] += Math.sin(time * 7 + i) * f * dt; this.v[i * 3 + 2] += Math.cos(time * 6 + i * 1.7) * f * dt; }
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.p[i * 3 + 1] < 0.01 && this.grav[i] > 0) { this.p[i * 3 + 1] = 0.01; this.v[i * 3 + 1] *= -0.25; this.v[i * 3] *= 0.6; this.v[i * 3 + 2] *= 0.6; }
      this.rot[i] += this.rv[i] * dt;
    }
    const P = this.aPos.array, C = this.aCol.array, Z = this.aSize.array, R = this.aRot.array, T = this.aTex.array, V = this.aVel.array, S = this.aStr.array;
    for (let i = 0; i < this.n; i++) {
      const u = this.age[i] / this.life[i], fin = Math.min(1, this.age[i] / 0.04);   // (a 40 ms fade-in: no popping)
      let tw = 1; if (this.tw[i]) tw = 0.55 + 0.45 * Math.sin(time * this.tw[i] + i * 2.3);
      for (let k = 0; k < 3; k++) { P[i * 3 + k] = this.p[i * 3 + k]; V[i * 3 + k] = this.v[i * 3 + k]; }
      for (let k = 0; k < 4; k++) C[i * 4 + k] = this.c0[i * 4 + k] + (this.c1[i * 4 + k] - this.c0[i * 4 + k]) * u;
      C[i * 4 + 3] *= fin * tw;
      Z[i * 2] = this.s0[i * 2] + (this.s1[i * 2] - this.s0[i * 2]) * u; Z[i * 2 + 1] = this.s0[i * 2 + 1] + (this.s1[i * 2 + 1] - this.s0[i * 2 + 1]) * u;
      R[i] = this.rot[i]; T[i] = this.tex[i]; S[i] = this.str[i];
    }
    for (const a of [this.aPos, this.aCol, this.aSize, this.aRot, this.aTex, this.aVel, this.aStr]) a.needsUpdate = true;
    this.geo.instanceCount = this.n;
  }
}
// colour helpers: a hex / THREE colour -> [r, g, b, a] in the working (linear) space; mix toward white
const _pc = new THREE.Color();
const pcol = (c, a) => { _pc.set(c); return [_pc.r, _pc.g, _pc.b, a == null ? 1 : a]; };
const phot = (c, k, a) => { _pc.set(c).lerp(new THREE.Color(1, 1, 1), k); return [_pc.r, _pc.g, _pc.b, a == null ? 1 : a]; };
const PFX = {
  t:0, emitters:[],
  init() {
    if (this.add) return;
    const map = pfxAtlas();
    this.add = new PSystem(4000, true, map); this.alpha = new PSystem(2000, false, map);
    this.meshes = [this.add.mesh, this.alpha.mesh];
    const host = (typeof FXH !== 'undefined' && FXH.host) || scene;   // (the game scene unless the Customize showcase has them)
    for (const m of this.meshes) host.add(m);
  },
  spawn(o) { this.init(); (o.alpha ? this.alpha : this.add).spawn(o); },
  // an emitter: {x, y, z, vx, vy, vz, life, grav, every, tick(e, dt), done(e)}
  emit(e) { this.init(); e.age = 0; e.acc = 0; this.emitters.push(e); },
  update(dt) {
    this.init(); this.t += dt;
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i]; e.age += dt;
      e.vy -= (e.grav || 0) * dt; e.x += (e.vx || 0) * dt; e.y += (e.vy || 0) * dt; e.z += (e.vz || 0) * dt;
      if (e.tick) e.tick(e, dt);
      if (e.age >= e.life) { this.emitters.splice(i, 1); if (e.done) e.done(e); }
    }
    this.add.update(dt, this.t); this.alpha.update(dt, this.t);
  },
  clear() { this.init(); this.add.n = 0; this.alpha.n = 0; this.emitters.length = 0; this.add.geo.instanceCount = 0; this.alpha.geo.instanceCount = 0; }
};
const pRnd = (a, b) => a + Math.random() * (b - a);
const pDir = () => { const th = Math.random() * 6.2832, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z); return [r * Math.cos(th), z, r * Math.sin(th)]; };
