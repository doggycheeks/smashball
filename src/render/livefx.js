// ======================= CHEAP LIVE EFFECTS (v2.23, graphics update 4) =======================
// Only effects that cost next to nothing per frame (each is one draw call, no extra render pass), so High keeps its
// ~8 ms budget for 120 FPS:
// - Contact shadows: a soft dark patch on the court under each player (every quality level: Low has no shadow maps at
//   all, so players floated there). It shrinks and fades as the player leaves the ground (flying hack, dives' lift).
// - Light shafts + dust in the gym: soft beams slanting in from one row of windows (additive, no depth write) and slow
//   dust motes. Pollen / fluff drifting over the park, fine sand specks over the beach. Medium and up.
// Motes move in their vertex shader (uTime): no per-frame CPU work besides one uniform.
const LIVE_FX = {
  gym:{shafts:{side:1, xs:[-12.5, -7.5, -2.5, 2.5, 7.5, 12.5], x:11.84, y:7.4, w:3.2, h:1.6, dir:[-1, -0.85, 0.12], len:11, a:0.6},
    motes:{n:420, box:[-10, 0.4, -16, 10, 8.5, 16], col:0xfff1d6, size:0.022, a:0.5, drift:0.05, rise:0.012}},
  park:{motes:{n:260, box:[-16, 0.3, -22, 16, 6, 22], col:0xfffbe8, size:0.03, a:0.55, drift:0.35, rise:0.03}},
  beach:{motes:{n:220, box:[-16, 0.15, -22, 16, 3, 22], col:0xf2dcb8, size:0.016, a:0.45, drift:0.6, rise:0.01}}};
const LiveFX = {group:null, mats:[], shadows:[], shTex:null};

function liveFxBuild(id, grp) {
  LiveFX.mats = []; LiveFX.group = null;
  const cfg = LIVE_FX[id];
  if (!cfg || S.quality === 'low') return;
  const g = LiveFX.group = new THREE.Group(); g.name = 'LiveFX'; grp.add(g);
  if (cfg.shafts) g.add(liveShafts(cfg.shafts));
  if (cfg.motes) g.add(liveMotes(cfg.motes));
}
function liveFxStep(dt) {
  for (const m of LiveFX.mats) m.uniforms.uTime.value += dt;
}

// soft beams from a row of windows: boxes along the light's direction, brightest near the window, fading with length
// and toward grazing angles (so the edges have no hard outline)
function liveShafts(c) {
  const mat = new THREE.ShaderMaterial({
    uniforms:{uA:{value:c.a}, uCol:{value:new THREE.Color(0xfff3dc)}},
    vertexShader:`varying float vT; varying vec3 vN; varying vec3 vV;
      void main() { vT = position.x + 0.5; vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader:`uniform float uA; uniform vec3 uCol; varying float vT; varying vec3 vN; varying vec3 vV;
      void main() { float t = clamp(vT, 0.0, 1.0), f = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
        float a = uA * pow(1.0 - t, 1.6) * smoothstep(0.0, 0.08, t) * f * sqrt(f);   // (clamped: pow of a hair below 0 is NaN -> black dashes)
        gl_FragColor = vec4(uCol * a, a); }`,
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide, fog:false, toneMapped:false});
  const g = new THREE.Group(), d = new THREE.Vector3(...c.dir).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (const z of c.xs) {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(c.len, c.h, c.w); m.quaternion.copy(q);
    m.position.set(c.side * c.x, c.y, z).addScaledVector(d, c.len / 2);
    m.renderOrder = 3; m.frustumCulled = false; g.add(m);
  }
  return g;
}

// drifting motes: each point wanders on slow sines round its home, rises and wraps inside the box
function liveMotes(c) {
  const [x0, y0, z0, x1, y1, z1] = c.box, n = c.n, P = new Float32Array(n * 3), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    P[i * 3] = x0 + Math.random() * (x1 - x0); P[i * 3 + 1] = y0 + Math.random() * (y1 - y0); P[i * 3 + 2] = z0 + Math.random() * (z1 - z0);
    R[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('aR', new THREE.BufferAttribute(R, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms:{uTime:{value:0}, uCol:{value:new THREE.Color(c.col)}, uA:{value:c.a}, uSize:{value:c.size}, uDrift:{value:c.drift}, uRise:{value:c.rise},
      uY:{value:new THREE.Vector2(y0, y1 - y0)}, uScale:{value:innerHeight}},
    vertexShader:`attribute float aR; uniform float uTime, uSize, uDrift, uRise, uScale; uniform vec2 uY; varying float vA;
      void main() { vec3 p = position; float t = uTime, r = aR * 6.2832;
        p.x += sin(t * 0.21 + r) * 0.6 + t * uDrift * (0.5 + aR); p.z += cos(t * 0.17 + r * 1.3) * 0.6;
        p.y = uY.x + mod(p.y - uY.x + t * uRise * (0.5 + aR) + sin(t * 0.3 + r) * 0.2, uY.y);
        p.x = ${x0.toFixed(1)} + mod(p.x - ${x0.toFixed(1)}, ${(x1 - x0).toFixed(1)});
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.0, uSize * uScale / -mv.z);
        vA = (0.55 + 0.45 * sin(t * (1.0 + aR * 2.0) + r)) * smoothstep(40.0, 8.0, -mv.z); }`,
    fragmentShader:`uniform vec3 uCol; uniform float uA; varying float vA;
      void main() { vec2 q = gl_PointCoord - 0.5; float a = uA * vA * smoothstep(0.5, 0.0, length(q)); gl_FragColor = vec4(uCol * a, a); }`,
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, fog:false, toneMapped:false});
  LiveFX.mats.push(mat);
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 3;
  return pts;
}
addEventListener('resize', () => { for (const m of LiveFX.mats) m.uniforms.uScale.value = innerHeight; });

// ---- contact shadows (world.js: rebuildPlayers makes one per player, poseAthlete moves it)
function contactShadowTex() {
  if (LiveFX.shTex) return LiveFX.shTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return LiveFX.shTex = new THREE.CanvasTexture(c);
}
function contactShadowsBuild(n) {
  for (const m of LiveFX.shadows) if (m) { scene.remove(m); m.material.dispose(); }
  LiveFX.shadows = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({map:contactShadowTex(), color:0x000000, transparent:true,
      opacity:0.42, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1}));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 1; m.name = 'ContactShadow'; scene.add(m); LiveFX.shadows.push(m);
  }
}
function contactShadowUpdate(i, rig) {
  const m = LiveFX.shadows[i];
  if (!m) return;
  m.visible = !!(rig && rig.root.visible);
  if (!m.visible) return;
  const p = rig.root.position, lift = Math.max(0, p.y), k = Math.max(0, 1 - lift / 1.2), s = (rig.look && rig.look.height || 1) * 0.95;
  m.position.set(p.x, 0.006, p.z); m.scale.set(s * (1 + lift * 0.4), s * 0.8 * (1 + lift * 0.4), 1);
  m.material.opacity = 0.42 * k;
}
