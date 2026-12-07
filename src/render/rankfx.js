// ======================= RANK VFX: smoke wisps + glints (v2.7) =======================
// For the rank reward paddles (look.paddleFinish: gold .. champion) and the Pickle King crown (look.headwear 'crown').
// Smoke: thin wisps released continuously from points that slide around the paddle rim (or from the crown's
// points). Every wisp is a chain of smoke particles living in the WORLD: they rise, curl on a swirling flow field and
// stay behind when the paddle moves, so a swing leaves a thin trail. The chain is drawn as one narrow ribbon
// (about a centimetre wide, tapering), turned toward whichever camera draws it in the vertex shader, and broken up by a
// scrolling wispy-noise texture so it reads as smoke, not a stripe. Glints: tiny four-point stars that pop on the
// paddle face / crown now and then. All additive, no depth write: light, never covering much of the screen.
// Off with Settings -> Rank effects, and on Low graphics.
const RANKFX_STYLE = {
  gold:     {cols:['#ffd25a', '#fff0b0', '#ffae2e'], glint:'#fff6cf', glints:5},
  platinum: {cols:['#eafcff', '#bfe6ff', '#ffffff'], glint:'#ffffff', glints:5},
  diamond:  {cols:['#86d3ff', '#d6f4ff', '#4fb0ff'], glint:'#eefcff', glints:9},
  ruby:     {cols:['#ff2d5a', '#ff86a0', '#d4103f'], glint:'#ffd6e0', glints:5},
  champion: {cols:['#b77bff', '#f4c542', '#9050ff'], glint:'#ffe9a6', glints:6},
  crown:    {cols:['#f4c542', '#9be15d', '#fff1b0'], glint:'#fff6cf', glints:5}
};
const RankFX = {tex:null, star:null, puff:null, t:0};
const PADDLE_WISPS = 5;   // smoke wisps sliding round a rank paddle's rim (v2.8.6; 3 before)
const rankFxOn = () => S.rankFx !== 'off' && S.quality !== 'low';

// A tileable, streaky noise (smoke breaks up along the wisp): periodic value-noise fbm, stretched along x.
function rankFxNoiseTex() {
  if (RankFX.tex) return RankFX.tex;
  const W = 256, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), img = x.createImageData(W, H);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const oct = [[8, 2, 0.55], [16, 4, 0.25], [32, 8, 0.13], [64, 16, 0.07]].map(([gx, gy, amp]) => ({gx, gy, amp, v:Array.from({length:gx * gy}, rnd)}));
  const sm = t => t * t * (3 - 2 * t);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let n = 0;
    for (const o of oct) {
      const fx = i / W * o.gx, fy = j / H * o.gy, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const g = (a, b) => o.v[((b % o.gy) + o.gy) % o.gy * o.gx + ((a % o.gx) + o.gx) % o.gx];
      n += o.amp * ((g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty);
    }
    const v = Math.max(0, Math.min(255, (n - 0.25) * 1.9 * 255)), k = (j * W + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return (RankFX.tex = t);
}
function rankFxStarTex() {   // a soft four-point star for the glints
  if (RankFX.star) return RankFX.star;
  const S2 = 64, cv = document.createElement('canvas'); cv.width = cv.height = S2;
  const x = cv.getContext('2d'), c = S2 / 2;
  const g = x.createRadialGradient(c, c, 0, c, c, c); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, S2, S2);
  x.fillStyle = 'rgba(255,255,255,.9)';
  for (const r of [0, Math.PI / 2]) { x.save(); x.translate(c, c); x.rotate(r); x.beginPath(); x.moveTo(-c, 0); x.quadraticCurveTo(0, -2.2, c, 0); x.quadraticCurveTo(0, 2.2, -c, 0); x.fill(); x.restore(); }
  const t = new THREE.CanvasTexture(cv); t.needsUpdate = true;
  return (RankFX.star = t);
}

const WISP_VS = `
  attribute vec3 aTan; attribute float aSide; attribute float aW; attribute float aU;
  uniform float uTime; uniform float uSeed; uniform float uWidth;
  varying vec2 vUv;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 toCam = normalize(cameraPosition - wp.xyz);
    vec3 side = cross(normalize(aTan + vec3(1e-5)), toCam);
    float sl = length(side); side = sl > 1e-4 ? side / sl : vec3(0.0, 1.0, 0.0);
    // puffs: the width swells and pinches along the wisp, and the pattern drifts up it
    float puff = 0.62 + 0.38 * sin(aU * 17.0 - uTime * 4.0 + uSeed * 3.0) + 0.22 * sin(aU * 41.0 - uTime * 7.0 + uSeed);
    wp.xyz += side * aW * aSide * puff * uWidth;
    vUv = vec2(aU, aSide * 0.5 + 0.5);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const WISP_FS = `
  uniform sampler2D uTex; uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uSeed;
  varying vec2 vUv;
  void main() {
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    across = smoothstep(0.0, 0.85, across);
    float n1 = texture2D(uTex, vec2(vUv.x * 2.4 - uTime * 0.6 + uSeed, vUv.y * 0.45 + uSeed * 0.7)).r;
    float n2 = texture2D(uTex, vec2(vUv.x * 1.1 - uTime * 0.3 + uSeed * 1.9, vUv.y * 0.25 + 0.31 + uTime * 0.05)).r;
    float wisp = 0.25 + 0.75 * smoothstep(0.15, 0.8, n1 * 0.7 + n2 * 0.55);
    float along = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.5, 1.0, vUv.x));
    float a = across * along * wisp * uOpacity;
    if (a < 0.003) discard;
    // premultiplied: the colour is added, and a little of what is behind is covered (keeps its tint on bright sand)
    gl_FragColor = vec4(uColor * (0.75 + 0.7 * n1) * a, a * 0.45);
  }`;
const GLINT_VS = `
  attribute float aSize; attribute float aA;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / -mv.z);
    vA = aA;
    gl_Position = projectionMatrix * mv;
  }`;
const GLINT_FS = `
  uniform sampler2D uStar; uniform vec3 uColor; varying float vA;
  void main() { vec4 s = texture2D(uStar, gl_PointCoord); float a = s.a * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor * s.rgb, a); }`;

// One wisp: a ring of smoke particles drawn as a ribbon from the newest (at the emitter) to the oldest.
class SmokeWisp {
  constructor(color, o) {
    this.M = 46; this.life = o.life || 0.85; this.width = o.width || 0.006; this.buoy = o.buoy || 0.55; this.turb = o.turb || 1.0; this.follow = o.follow != null ? o.follow : 0.6;
    this.p = new Float32Array(this.M * 3); this.v = new Float32Array(this.M * 3); this.age = new Float32Array(this.M).fill(9);
    this.head = 0; this.acc = 0; this.seed = Math.random() * 10; this.prev = null;
    const N = this.M + 1, g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 2 * 3); this.tan = new Float32Array(N * 2 * 3); this.wid = new Float32Array(N * 2); this.u = new Float32Array(N * 2);
    const side = new Float32Array(N * 2), idx = [];
    for (let k = 0; k < N; k++) { side[k * 2] = -1; side[k * 2 + 1] = 1; if (k < N - 1) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTan', new THREE.BufferAttribute(this.tan, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aW', new THREE.BufferAttribute(this.wid, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aU', new THREE.BufferAttribute(this.u, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({vertexShader:WISP_VS, fragmentShader:WISP_FS, transparent:true, depthWrite:false, side:THREE.DoubleSide, toneMapped:false,
      blending:THREE.CustomBlending, blendSrc:THREE.OneFactor, blendDst:THREE.OneMinusSrcAlphaFactor, blendEquation:THREE.AddEquation,
      uniforms:{uTex:{value:rankFxNoiseTex()}, uColor:{value:new THREE.Color(color)}, uTime:{value:0}, uOpacity:{value:o.opacity || 0.85}, uSeed:{value:this.seed}, uWidth:{value:1}}});
    // the soft haze around the thin core: the same ribbon, ~3x wider and a third as bright (smoke, not a wire)
    this.haloMat = this.mat.clone(); this.haloMat.uniforms.uTex.value = rankFxNoiseTex(); this.haloMat.uniforms.uWidth.value = 3.4; this.haloMat.uniforms.uOpacity.value = (o.opacity || 0.85) * 0.3;
    this.mesh = new THREE.Group();
    const core = new THREE.Mesh(g, this.mat), halo = new THREE.Mesh(g, this.haloMat);
    for (const m of [halo, core]) { m.frustumCulled = false; this.mesh.add(m); }
    halo.renderOrder = 4; core.renderOrder = 5;
  }
  // a small swirling flow field (sums of sines, different per wisp): enough to curl the smoke, cheap enough for every frame
  flow(x, y, z, t, out) {
    const s = this.seed;
    // two scales: a slow lazy sway (~0.5 m) and a softer curl (~25 cm) that makes the wisp writhe (tighter kinked into lightning)
    out[0] = Math.sin(y * 11 + t * 1.3 + s) + 0.55 * Math.sin(y * 23 + z * 8 + t * 2.3 + s * 2.1);
    out[1] = 0.25 * Math.sin(x * 19 + z * 13 - t * 2.0 + s * 0.7);
    out[2] = Math.sin(x * 9 - t * 1.1 + s * 1.3) + 0.55 * Math.sin(y * 21 - x * 9 - t * 2.1 + s * 0.4);
  }
  // emitter: where new smoke leaves (world), out: the direction it is pushed (world), dt: frame time
  update(dt, t, emitter, out, on) {
    const M = this.M, p = this.p, v = this.v, age = this.age, f = [0, 0, 0];
    // emitter velocity: the new smoke inherits a little of it (a swing streaks the wisp out behind the paddle)
    const jump = this.prev ? Math.hypot(emitter.x - this.prev.x, emitter.y - this.prev.y, emitter.z - this.prev.z) : 0;
    let ev = this.prev && jump < 0.25 ? [(emitter.x - this.prev.x) / Math.max(dt, 1e-3), (emitter.y - this.prev.y) / Math.max(dt, 1e-3), (emitter.z - this.prev.z) / Math.max(dt, 1e-3)] : [0, 0, 0];
    const evl = Math.hypot(ev[0], ev[1], ev[2]); if (evl > 3) ev = ev.map(c => c * 3 / evl);   // (a fast swing: a streak, not a javelin)
    if (jump >= 0.25) age.fill(9);
    else if (this.prev && this.follow) {   // young smoke travels with the emitter, older smoke is left behind as a trail
      const dx = emitter.x - this.prev.x, dy = emitter.y - this.prev.y, dz = emitter.z - this.prev.z;
      for (let i = 0; i < M; i++) if (age[i] < this.life) { const c = this.follow * Math.pow(1 - age[i] / this.life, 2); p[i * 3] += dx * c; p[i * 3 + 1] += dy * c; p[i * 3 + 2] += dz * c; }
    }   // the emitter jumped (new point / respawn): start a fresh wisp, no bar across
    this.prev = {x:emitter.x, y:emitter.y, z:emitter.z};
    const step = this.life / (M - 2);
    if (on) for (this.acc += dt; this.acc >= step; this.acc -= step) {
      this.head = (this.head + 1) % M; const i = this.head, k = i * 3, back = this.acc;   // (placed as if released `back` ago)
      v[k] = out.x * 0.16 + ev[0] * 0.2; v[k + 1] = out.y * 0.16 + ev[1] * 0.2 + 0.04; v[k + 2] = out.z * 0.16 + ev[2] * 0.2;
      p[k] = emitter.x - ev[0] * back; p[k + 1] = emitter.y - ev[1] * back; p[k + 2] = emitter.z - ev[2] * back;
      age[i] = back;
    }
    else this.acc = 0;
    const damp = Math.exp(-2.0 * dt);
    for (let i = 0; i < M; i++) {
      if (age[i] >= this.life) continue;
      const k = i * 3; age[i] += dt;
      this.flow(p[k], p[k + 1], p[k + 2], t, f);
      const g = 0.25 + 1.3 * age[i] / this.life;   // older smoke swirls more (the first centimetres leave cleanly)
      v[k] = (v[k] + f[0] * this.turb * g * dt) * damp;
      v[k + 1] = (v[k + 1] + (this.buoy + f[1] * this.turb * g) * dt) * damp;
      v[k + 2] = (v[k + 2] + f[2] * this.turb * g * dt) * damp;
      p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt;
    }
    // the ribbon: vertex 0 = the emitter, then the particles from newest to oldest
    const pts = [[emitter.x, emitter.y, emitter.z, 0]];
    for (let j = 0; j < M; j++) { const i = ((this.head - j) % M + M) % M; if (age[i] < this.life) pts.push([p[i * 3], p[i * 3 + 1], p[i * 3 + 2], age[i] / this.life]); else break; }
    // two light smoothing passes (1-2-1): rounds the kinks between particles so a wisp curls instead of zig-zagging
    for (let pass = 0; pass < 2; pass++) for (let j = pts.length - 2, nx = pts[pts.length - 1]; j >= 1; j--) {
      const q = pts[j], pr = pts[j - 1], c = [q[0], q[1], q[2]];
      for (let d = 0; d < 3; d++) q[d] = 0.25 * pr[d] + 0.5 * q[d] + 0.25 * nx[d];
      nx = c;
    }
    const N = M + 1, n = pts.length;
    for (let kk = 0; kk < N; kk++) {
      const q = pts[Math.min(kk, n - 1)], a = pts[Math.max(0, Math.min(kk, n - 1) - 1)], b = pts[Math.min(n - 1, kk + 1)];
      const u = q[3], live = kk < n && n > 2 && on !== null;
      // thin: grows a little as it rises, tapers to nothing at both ends
      const w = live ? this.width * (0.35 + 1.1 * u) * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05 + 0.03)), 0.7) : 0;
      for (let s2 = 0; s2 < 2; s2++) {
        const o = (kk * 2 + s2) * 3;
        this.pos[o] = q[0]; this.pos[o + 1] = q[1]; this.pos[o + 2] = q[2];
        this.tan[o] = b[0] - a[0]; this.tan[o + 1] = b[1] - a[1]; this.tan[o + 2] = b[2] - a[2];
        this.wid[kk * 2 + s2] = w; this.u[kk * 2 + s2] = u;
      }
    }
    const G = this.mesh.children[0].geometry;
    G.attributes.position.needsUpdate = G.attributes.aTan.needsUpdate = G.attributes.aW.needsUpdate = G.attributes.aU.needsUpdate = true;
    this.mat.uniforms.uTime.value = this.haloMat.uniforms.uTime.value = t;
    this.haloMat.uniforms.uOpacity.value = this.mat.uniforms.uOpacity.value * 0.3;
  }
}

// Glints: a few tiny stars that swell and fade at random spots (local coordinates given by a callback).
class Glints {
  constructor(color, count) {
    this.n = count; this.ph = Float32Array.from({length:count}, () => -Math.random() * 1.5); this.uv = Array.from({length:count}, () => [0, 0]);
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * 3); this.size = new Float32Array(count); this.a = new Float32Array(count);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({vertexShader:GLINT_VS, fragmentShader:GLINT_FS, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, toneMapped:false,
      uniforms:{uStar:{value:rankFxStarTex()}, uColor:{value:new THREE.Color(color)}}}));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  update(dt, place, on) {   // place(u, v) -> world point; u, v in -1..1
    for (let i = 0; i < this.n; i++) {
      this.ph[i] += dt / 0.55;
      if (this.ph[i] >= 1) { this.ph[i] = -(0.4 + Math.random() * 1.8); const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 0.85; this.uv[i] = [Math.cos(a) * r, Math.sin(a) * r]; }
      const ph = this.ph[i], k = Math.max(0, Math.sin(Math.PI * Math.max(0, ph)));
      const w = place(this.uv[i][0], this.uv[i][1]);
      this.pos[i * 3] = w.x; this.pos[i * 3 + 1] = w.y; this.pos[i * 3 + 2] = w.z;
      this.size[i] = on && ph > 0 ? 0.05 * (0.4 + 0.6 * k) : 0; this.a[i] = on ? k : 0;
    }
    const G = this.mesh.geometry; G.attributes.position.needsUpdate = G.attributes.aSize.needsUpdate = G.attributes.aA.needsUpdate = true;
  }
}

// v2.19 (owner: add sparkle and particle smoke, coloured like the paddle): soft smoke puffs that swell, rise and fade
// (premultiplied, like the wisps) and tiny twinkling sparkles that spray off and drift down (additive). World-space
// points; each size is in metres (the shader turns it into pixels from the viewport it's drawn in).
const RPART_VS = `
  attribute float aSize; attribute float aA; attribute vec3 aCol; attribute float aRot;
  uniform float uH;
  varying float vA; varying vec3 vCol; varying float vRot;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = max(0.0, aSize * projectionMatrix[1][1] * uH * 0.5 / max(0.05, -mv.z));
    vA = aA; vCol = aCol; vRot = aRot;
    gl_Position = projectionMatrix * mv;
  }`;
const RPART_FS = `
  uniform sampler2D uTex; uniform float uPremul;
  varying float vA; varying vec3 vCol; varying float vRot;
  void main() {
    vec2 c = gl_PointCoord - 0.5; float cs = cos(vRot), sn = sin(vRot);
    vec4 s = texture2D(uTex, vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y) + 0.5);
    float a = s.a * vA; if (a < 0.004) discard;
    gl_FragColor = uPremul > 0.5 ? vec4(vCol * s.rgb * a, a * 0.5) : vec4(vCol * s.rgb, a);
  }`;
function rankFxPuffTex() {   // a soft, lumpy smoke puff
  if (RankFX.puff) return RankFX.puff;
  const S2 = 64, cv = document.createElement('canvas'); cv.width = cv.height = S2;
  const x = cv.getContext('2d'); let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * 6.283, r = rnd() * 12, cx = 32 + Math.cos(a) * r, cy = 32 + Math.sin(a) * r, R = 10 + rnd() * 12;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, R); g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, S2, S2);
  }
  const t = new THREE.CanvasTexture(cv); t.needsUpdate = true;
  return (RankFX.puff = t);
}
class RankParticles {
  constructor(cols, o) {
    this.cols = cols.map(c => new THREE.Color(c)); this.o = o; this.acc = [0, 0]; this.group = new THREE.Group();
    this.sets = [this.make(o.puffs * 1.0 | 0, rankFxPuffTex(), true), this.make(o.sparks * 0.8 | 0, rankFxStarTex(), false)];
    for (const st of this.sets) this.group.add(st.mesh);
  }
  make(n, tex, premul) {
    n = Math.max(4, n);
    const g = new THREE.BufferGeometry(), st = {n, p:new Float32Array(n * 3), v:new Float32Array(n * 3), age:new Float32Array(n).fill(9), life:new Float32Array(n).fill(1),
      size:new Float32Array(n), a:new Float32Array(n), col:new Float32Array(n * 3), rot:new Float32Array(n), spin:new Float32Array(n), base:new Float32Array(n), next:0, premul};
    g.setAttribute('position', new THREE.BufferAttribute(st.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(st.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(st.a, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(st.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRot', new THREE.BufferAttribute(st.rot, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({vertexShader:RPART_VS, fragmentShader:RPART_FS, transparent:true, depthWrite:false, toneMapped:false,
      uniforms:{uTex:{value:tex}, uH:{value:800}, uPremul:{value:premul ? 1 : 0}},
      ...(premul ? {blending:THREE.CustomBlending, blendSrc:THREE.OneFactor, blendDst:THREE.OneMinusSrcAlphaFactor, blendEquation:THREE.AddEquation} : {blending:THREE.AdditiveBlending})});
    st.mesh = new THREE.Points(g, mat); st.mesh.frustumCulled = false; st.mesh.renderOrder = premul ? 3 : 7;
    const vp = new THREE.Vector4();
    st.mesh.onBeforeRender = r => { r.getCurrentViewport(vp); mat.uniforms.uH.value = vp.w || 800; };
    return st;
  }
  spawn(st, e, puff) {
    const i = st.next; st.next = (st.next + 1) % st.n; const k = i * 3, c = this.cols[(Math.random() * this.cols.length) | 0];
    st.p[k] = e.x; st.p[k + 1] = e.y; st.p[k + 2] = e.z;
    const sp = puff ? 0.05 + Math.random() * 0.06 : 0.25 + Math.random() * 0.45, j = puff ? 0.04 : 0.25;
    st.v[k] = e.ox * sp + (Math.random() - 0.5) * j; st.v[k + 1] = e.oy * sp + (Math.random() - 0.5) * j + (puff ? 0.12 : 0.25); st.v[k + 2] = e.oz * sp + (Math.random() - 0.5) * j;
    st.age[i] = 0; st.life[i] = puff ? 0.45 + Math.random() * 0.35 : 0.3 + Math.random() * 0.35;
    st.base[i] = (puff ? this.o.puffSize : this.o.sparkSize) * (0.7 + Math.random() * 0.6);
    st.rot[i] = Math.random() * 6.283; st.spin[i] = (Math.random() - 0.5) * (puff ? 1.5 : 4);
    const w = puff ? 0.85 : 1.25; st.col[k] = Math.min(1.6, c.r * w + (puff ? 0 : 0.25)); st.col[k + 1] = Math.min(1.6, c.g * w + (puff ? 0 : 0.25)); st.col[k + 2] = Math.min(1.6, c.b * w + (puff ? 0 : 0.25));
  }
  // smokeAt / sparkAt() -> an emission point {x, y, z, ox, oy, oz} (world, ox.. = outward direction)
  update(dt, t, smokeAt, sparkAt) {
    const rates = [this.o.puffs, this.o.sparks], at = [smokeAt, sparkAt];
    this.sets.forEach((st, s) => {
      for (this.acc[s] += dt * rates[s]; this.acc[s] >= 1; this.acc[s]--) this.spawn(st, at[s](), st.premul);
      const damp = Math.exp(-(st.premul ? 2.2 : 1.2) * dt);
      for (let i = 0; i < st.n; i++) {
        const k = i * 3;
        if (st.age[i] >= st.life[i]) { st.a[i] = 0; st.size[i] = 0; continue; }
        st.age[i] += dt; const u = Math.min(1, st.age[i] / st.life[i]);
        st.v[k] *= damp; st.v[k + 2] *= damp;
        st.v[k + 1] = st.v[k + 1] * damp + (st.premul ? 0.35 : -0.9) * dt;   // smoke rises, sparkles arc down
        st.p[k] += st.v[k] * dt; st.p[k + 1] += st.v[k + 1] * dt; st.p[k + 2] += st.v[k + 2] * dt;
        st.rot[i] += st.spin[i] * dt;
        if (st.premul) { st.size[i] = st.base[i] * (0.6 + 1.6 * u); st.a[i] = 0.7 * Math.sin(Math.PI * Math.min(1, u * 1.2 + 0.05)) * (1 - u * 0.4); }
        else { st.size[i] = st.base[i] * (1 - 0.5 * u); st.a[i] = (1 - u) * (0.55 + 0.45 * Math.sin(t * 38 + i * 2.7)); }   // twinkle
      }
      const G = st.mesh.geometry.attributes;
      G.position.needsUpdate = G.aSize.needsUpdate = G.aA.needsUpdate = G.aCol.needsUpdate = G.aRot.needsUpdate = true;
    });
  }
}

// Everything for one player: wisps + glints for the paddle finish and / or the crown.
class PlayerRankFX {
  constructor(look, parent) {
    this.group = new THREE.Group(); parent.add(this.group);
    this.paddle = null; this.crown = null; this.t = Math.random() * 10;
    const fin = RANKFX_STYLE[look.paddleFinish];
    if (fin) this.paddle = {style:fin, glints:new Glints(fin.glint, fin.glints), phase:Math.random() * 6.28,
      // v2.8.6 (owner: a little more smoke): 5 wisps (was 3, one per colour), longer trails, a touch denser; still skinny
      // v2.19 (owner: the trails got very long and distracting): life 1.45 -> 0.6 s and the young smoke sticks to the paddle
      wisps:Array.from({length:PADDLE_WISPS}, (_, i) => new SmokeWisp(fin.cols[i % fin.cols.length], {life:0.6, width:0.0055, buoy:0.55, turb:0.55, follow:0.85, opacity:i % 3 === 1 ? 0.78 : 1})),
      parts:new RankParticles(fin.cols, {puffs:16, sparks:22, puffSize:0.05, sparkSize:0.022})};
    if (look.headwear === 'crown') { const st = RANKFX_STYLE.crown;
      this.crown = {glints:new Glints(st.glint, st.glints), wisps:st.cols.map((c, i) => new SmokeWisp(c, {life:0.5, width:0.0045, buoy:0.38, turb:0.95, follow:0.85, opacity:0.8})),   // (v2.19 life 0.95 -> 0.5)
        parts:new RankParticles(st.cols, {puffs:9, sparks:14, puffSize:0.04, sparkSize:0.018})}; }
    for (const part of [this.paddle, this.crown]) if (part) { for (const w of part.wisps) this.group.add(w.mesh); this.group.add(part.glints.mesh); this.group.add(part.parts.group); }
  }
  // vis: the drawn paddle pose {P, xa, tip, n}; dims: {a, b} half width / length; rig: for the crown
  update(dt, vis, dims, rig) {
    const on = rankFxOn(); this.group.visible = on;
    if (!on) return;
    this.t += dt; const t = this.t;
    if (this.paddle && vis) {
      const P = vis.P, xa = vis.xa, tp = vis.tip, n = vis.n, A = dims.a * 0.97, B = dims.b * 0.97;
      this.paddle.phase += dt * 0.55;
      this.paddle.wisps.forEach((w, i) => {
        // each emitter slides round the rim at its own pace (they never bunch up)
        const ang = this.paddle.phase * (1 + 0.17 * i) + i * 6.2832 / PADDLE_WISPS, ca = Math.cos(ang), sa = Math.sin(ang);
        const e = {x:P.x + xa.x * A * ca + tp.x * B * sa, y:P.y + xa.y * A * ca + tp.y * B * sa, z:P.z + xa.z * A * ca + tp.z * B * sa};
        const o = {x:xa.x * ca + tp.x * sa, y:xa.y * ca + tp.y * sa, z:xa.z * ca + tp.z * sa};
        w.update(dt, t, e, o, true);
      });
      // v2.19 particle smoke + sparkles: from random points on the rim (smoke) and the face (sparkles)
      this.paddle.parts.update(dt, t, () => { const a = Math.random() * 6.2832, ca = Math.cos(a), sa = Math.sin(a);
        return {x:P.x + xa.x * A * ca + tp.x * B * sa, y:P.y + xa.y * A * ca + tp.y * B * sa, z:P.z + xa.z * A * ca + tp.z * B * sa, ox:xa.x * ca + tp.x * sa, oy:xa.y * ca + tp.y * sa, oz:xa.z * ca + tp.z * sa}; },
        () => { const a = Math.random() * 6.2832, r = Math.sqrt(Math.random()), u = Math.cos(a) * r * A, v = Math.sin(a) * r * B, sd = Math.random() < 0.5 ? -1 : 1;
          return {x:P.x + xa.x * u + tp.x * v + n.x * 0.01 * sd, y:P.y + xa.y * u + tp.y * v + n.y * 0.01 * sd, z:P.z + xa.z * u + tp.z * v + n.z * 0.01 * sd, ox:n.x * sd, oy:n.y * sd, oz:n.z * sd}; });
      this.paddle.glints.update(dt, (u, v) => ({x:P.x + xa.x * A * u + tp.x * B * v + n.x * 0.006, y:P.y + xa.y * A * u + tp.y * B * v + n.y * 0.006, z:P.z + xa.z * A * u + tp.z * B * v + n.z * 0.006}), true);
    }
    if (this.crown && rig && rig.crown && rig.crown.visible && !rig.custom && rig.crownTips) {
      rig.crown.updateMatrixWorld(true);
      const tips = rig.crownTips, cc = this.group.parent.worldToLocal(rig.crown.getWorldPosition(new THREE.Vector3()));
      this.crown.wisps.forEach((w, i) => {
        // three points round the crown, each smoking on and off at its own rhythm
        const k = [0, 3, 5][i] % tips.length, q = this.group.parent.worldToLocal(tips[k].clone().applyMatrix4(rig.crown.matrixWorld));
        w.mat.uniforms.uOpacity.value = 0.85 * (0.6 + 0.4 * Math.sin(t * 0.8 + i * 2.1));
        // pushed up and a little outward from the crown, so the wisps fan out instead of standing like incense sticks
        const ox = q.x - cc.x, oz = q.z - cc.z, ol = Math.hypot(ox, oz) || 1;
        w.update(dt, t, q, {x:ox / ol * 0.7, y:0.8, z:oz / ol * 0.7}, true);
      });
      const c = cc, r = (rig.crownR || 0.08) * rig.root.scale.x;
      const tipAt = () => { const q = this.group.parent.worldToLocal(tips[(Math.random() * tips.length) | 0].clone().applyMatrix4(rig.crown.matrixWorld)), ox = q.x - c.x, oz = q.z - c.z, ol = Math.hypot(ox, oz) || 1;
        return {x:q.x, y:q.y, z:q.z, ox:ox / ol * 0.6, oy:0.8, oz:oz / ol * 0.6}; };
      this.crown.parts.update(dt, t, tipAt, tipAt);
      this.crown.glints.update(dt, (u, v) => ({x:c.x + u * r, y:c.y + 0.02 + (v + 1) * r * 0.35, z:c.z + v * r * 0.5}), true);
    }
  }
  dispose() {
    this.group.parent && this.group.parent.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
}
function rankFxFor(look, parent) { return look && (RANKFX_STYLE[look.paddleFinish] || look.headwear === 'crown') ? new PlayerRankFX(look, parent) : null; }
