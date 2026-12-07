// ======================= WEATHER + LIGHTING CONDITIONS (v2.18) =======================
// cfg.weather = {id, wx, wz, wet} is rolled at random once per match by weatherPick (it travels to online guests in cfg).
// v2.23.2 (owner): players can't pick the weather any more; every match that has weather rolls it for its map. The physics side (wind drift, wet bounces) is in src/core/physics.js (WEATHER / setWeather); this file
// does the looks: light / sky / fog changes on top of the map's own lighting, rain streaks, night floodlights, a
// wind badge in the HUD and a soft rain hiss. Ranked, the tutorial and practice always play in clear weather.
const WEATHERS = {
  clear:{name:'Clear', icon:'☀️'},
  dusk:{name:'Sunset', icon:'🌇'},
  night:{name:'Night', icon:'🌙'},
  fog:{name:'Fog', icon:'🌫️'},
  rain:{name:'Rain', icon:'🌧️', wind:[0.8, 1.8], wet:1},
  wind:{name:'Windy', icon:'💨', wind:[2.6, 4.2]}
};
const WEATHER_RANDOM = ['clear', 'clear', 'clear', 'dusk', 'night', 'fog', 'rain', 'wind'];
const INDOOR_MAPS = ['gym'];   // no rain / wind / fog indoors (lighting moods still change the outdoors through windows: none, so clear)
function weatherPick(mapId) {
  let id = WEATHER_RANDOM[Math.floor(Math.random() * WEATHER_RANDOM.length)];
  if (!WEATHERS[id] || INDOOR_MAPS.includes(mapId)) id = 'clear';
  const W = WEATHERS[id], out = {id, wx:0, wz:0, wet:W.wet || 0};
  if (W.wind) {   // mostly across the court (so it bends shots sideways), sometimes along it
    const sp = W.wind[0] + Math.random() * (W.wind[1] - W.wind[0]), ang = (Math.random() < 0.65 ? 0 : Math.PI / 2) + (Math.random() - 0.5) * 0.9 + (Math.random() < 0.5 ? Math.PI : 0);
    out.wx = Math.round(Math.cos(ang) * sp * 100) / 100; out.wz = Math.round(Math.sin(ang) * sp * 100) / 100;
  }
  return out;
}

const WX = {id:'clear', rain:null, lights:[], badge:null, hiss:null, t:0};
function weatherClear() {
  if (WX.rain) { scene.remove(WX.rain); WX.rain.geometry.dispose(); WX.rain.material.dispose(); WX.rain = null; }
  for (const l of WX.lights) { scene.remove(l); if (l.target) scene.remove(l.target); }
  WX.lights.length = 0; WX.id = 'clear';
  if (WX.badge) WX.badge.classList.add('hidden');
  if (WX.hiss) { try { WX.hiss.g.gain.setTargetAtTime(0, SND.ctx.currentTime, 0.4); const s = WX.hiss.src; setTimeout(() => { try { s.stop(); } catch (e) {} }, 1500); } catch (e) {} WX.hiss = null; }
}
// after buildWorld (which has just set the map's own lighting)
function weatherApply(w) {
  weatherClear();
  if (!w || !w.id || w.id === 'clear') return weatherBadge(w);
  WX.id = w.id;
  const fogOn = (c, near, far) => { scene.fog = new THREE.Fog(c, near, far); };
  if (w.id === 'dusk') {
    sun.position.set(-26, 6, -14); sun.color.setHex(0xff9d5c); sun.intensity *= 0.9;
    hemi.color.setHex(0xffc79a); hemi.groundColor.setHex(0x3a2a3c); hemi.intensity *= 0.75;
    renderer.toneMappingExposure *= 0.92; scene.environmentIntensity *= 0.7;
    if (scene.background && scene.background.isColor) scene.background = new THREE.Color(0xe08a5a); else scene.backgroundIntensity *= 0.6;
    fogOn(0xd98e6a, 30, 120);
  } else if (w.id === 'night') {
    sun.intensity *= 0.18; sun.color.setHex(0x9fb4ff); hemi.color.setHex(0x3a4a7a); hemi.groundColor.setHex(0x0c0f18); hemi.intensity *= 0.35;
    scene.environmentIntensity *= 0.25; scene.background = new THREE.Color(0x070b18); scene.backgroundIntensity = 1;
    fogOn(0x070b18, 35, 110);
    // floodlights on four corners, aimed at the court (two cast shadows on High+)
    const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    pts.forEach(([sx, sz], i) => {
      const L = new THREE.SpotLight(0xfff3dd, 260, 60, 0.62, 0.55, 1.6);
      L.position.set(sx * (HW + 6), 13, sz * (HL + 5)); L.target.position.set(sx * 0.6, 0, sz * 1.2);
      L.castShadow = i < 2 && S.quality !== 'low' && S.quality !== 'medium'; if (L.castShadow) { L.shadow.mapSize.set(1024, 1024); L.shadow.bias = -0.0004; }
      scene.add(L, L.target); WX.lights.push(L);
    });
  } else if (w.id === 'fog') {
    sun.intensity *= 0.55; hemi.intensity *= 0.9; scene.environmentIntensity *= 0.8;
    fogOn(0xb9c2c9, 6, 46); scene.background = new THREE.Color(0xb9c2c9); scene.backgroundIntensity = 1;
  } else if (w.id === 'rain') {
    sun.intensity *= 0.35; sun.color.setHex(0xc9d4e4); hemi.color.setHex(0x9aa8bb); hemi.intensity *= 0.8; scene.environmentIntensity *= 0.6;
    renderer.toneMappingExposure *= 0.9;
    fogOn(0x77818f, 14, 75); if (scene.background && scene.background.isColor) scene.background = new THREE.Color(0x6c7684); else scene.backgroundIntensity *= 0.45;
    weatherRain(); weatherHiss();
  } else if (w.id === 'wind') {
    sun.intensity *= 0.95;
  }
  weatherBadge(w);
}
// rain: thin streaks in a box around the court, falling and leaning with the wind (one LineSegments draw call)
function weatherRain() {
  const N = S.quality === 'low' ? 700 : 1800, pos = new Float32Array(N * 6), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const m = new THREE.LineBasicMaterial({color:0xcfd8e6, transparent:true, opacity:0.38, depthWrite:false});
  const L = new THREE.LineSegments(g, m); L.frustumCulled = false; L.renderOrder = 5;
  L.userData.drops = Array.from({length:N}, () => ({x:(Math.random() - 0.5) * 34, y:Math.random() * 16, z:(Math.random() - 0.5) * 40, v:11 + Math.random() * 4}));
  scene.add(L); WX.rain = L;
}
function weatherHiss() {   // pink-ish noise, low-passed: steady rain
  if (!SND.ctx || !SND.bus.amb) return;
  try {
    const ctx = SND.ctx, len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2 + w * 0.05) * 0.5; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.32, ctx.currentTime, 1.0);
    src.connect(lp); lp.connect(g); g.connect(SND.bus.amb); src.start();
    WX.hiss = {src, g};
  } catch (e) {}
}
function weatherBadge(w) {
  if (!WX.badge) { const el = document.createElement('div'); el.id = 'wxBadge'; el.className = 'wxBadge hidden'; ($('hud') || document.body).appendChild(el); WX.badge = el; }
  const el = WX.badge;
  if (!w || !w.id || w.id === 'clear') { el.classList.add('hidden'); return; }
  const W = WEATHERS[w.id] || {}, sp = Math.hypot(w.wx || 0, w.wz || 0);
  el.innerHTML = '<span class="wxI">' + (W.icon || '') + '</span><span>' + (W.name || '') + '</span>' + (sp > 0.3 ? '<span class="wxW"><i class="wxArrow"></i>' + sp.toFixed(1) + ' m/s</span>' : '');
  el.classList.remove('hidden');
}
function weatherUpdate(dt) {
  WX.t += dt;
  const w = Sim.cfg && Sim.cfg.weather;
  if (WX.badge && w && Math.hypot(w.wx || 0, w.wz || 0) > 0.3) {   // the arrow points where the wind blows, as seen from your camera
    const a = WX.badge.querySelector('.wxArrow'), side = Sim.players[localSides()[0]] ? Sim.players[localSides()[0]].side : 0, s = side === 0 ? 1 : -1;
    if (a) a.style.transform = 'rotate(' + Math.atan2(w.wx * s, -w.wz * s) + 'rad)';
  }
  const R = WX.rain; if (!R) return;
  const p = R.geometry.attributes.position.array, ds = R.userData.drops, wx = (w && w.wx) || 0, wz = (w && w.wz) || 0;
  let i = 0;
  for (const d of ds) {
    d.y -= d.v * dt; d.x += wx * dt; d.z += wz * dt;
    if (d.y < 0) { d.y = 14 + Math.random() * 3; d.x = (Math.random() - 0.5) * 34; d.z = (Math.random() - 0.5) * 40; }
    const k = 0.045;   // streak length: velocity x ~45 ms
    p[i++] = d.x; p[i++] = d.y; p[i++] = d.z; p[i++] = d.x - wx * k; p[i++] = d.y + d.v * k; p[i++] = d.z - wz * k;
  }
  R.geometry.attributes.position.needsUpdate = true;
}
