// ======================= AUDIO (Part 6) =======================
// Every sound is original, synthesized by tools/make_audio.py (assets/audio). Short effects are WAV (no codec
// delay, so a hit sounds exactly on contact); crowds, ambience and music are AAC.
//   paddle hits: soft / medium / hard by power, pitch by the sweet spot, a dull frame "clack" on edge hits
//   bounces by surface: court, gym wood, sand / grass;  net + net cord;  footsteps + sneaker squeaks
//   crowd: cheer / "aww" / applause per map;  per-map ambience loop;  optional music (menu + quieter in game)
// Effects are positioned in 3D around the camera (WebAudio PannerNode). Volumes come from Settings (S.vol*).
const SND = {ctx:null, buf:{}, master:null, bus:{}, music:null, amb:null, ambId:null, ready:false,
  feet:[0, 1, 2, 3].map(() => ({acc:0, v:null, cd:0})), lastBounce:0};
const SND_CORE = ['hit_soft_0', 'hit_soft_1', 'hit_med_0', 'hit_med_1', 'hit_hard_0', 'hit_hard_1', 'hit_edge',
  'bounce_court_0', 'bounce_court_1', 'bounce_wood_0', 'bounce_wood_1', 'bounce_soft_0', 'bounce_soft_1', 'net', 'net_tape',
  'step_0', 'step_1', 'step_2', 'squeak_0', 'squeak_1', 'squeak_2', 'point_win', 'point_lose', 'ui_click'].map(n => 'audio/' + n + '.wav')
  .concat(['crowd_cheer', 'crowd_aww', 'crowd_clap', 'music_main', 'music_drive'].map(n => 'audio/' + n + '.m4a'));

function sndFile(name) { return SND_CORE.find(f => f.endsWith('/' + name + '.wav') || f.endsWith('/' + name + '.m4a')) || 'audio/' + name + '.m4a'; }

// Create the context (it starts suspended until the first click/key) and decode the core sounds.
async function audioLoad() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = SND.ctx = new AC();
    SND.master = ctx.createGain(); SND.master.connect(ctx.destination);
    for (const b of ['sfx', 'music', 'amb']) { SND.bus[b] = ctx.createGain(); SND.bus[b].connect(SND.master); }
    audioVolumes();
    await Promise.all(SND_CORE.map(async f => {
      if (!AssetLib.buffer(f)) return;
      try { SND.buf[f.slice(6, f.lastIndexOf('.'))] = await AssetLib.audio(ctx, f); } catch (e) { console.warn('audio decode', f, e); }
    }));
    SND.ready = true;
  } catch (e) { console.warn('audio disabled:', e); }
}
function audioUnlock() {
  if (!SND.ctx) return;
  if (SND.ctx.state === 'suspended') SND.ctx.resume();
  if (!SND.music) audioMusic(true);
}
addEventListener('pointerdown', audioUnlock); addEventListener('keydown', audioUnlock);
// UI click on every menu button / chip / tile
addEventListener('click', e => { if (e.target.closest && e.target.closest('.btn, .chip, .tile')) sndPlay('ui_click', {gain:0.5, bus:'sfx'}); });

function audioVolumes() {
  if (!SND.ctx) return;
  const t = SND.ctx.currentTime, set = (g, v) => g.gain.setTargetAtTime(v, t, 0.05);
  set(SND.master, S.volMaster ?? 0.8);
  set(SND.bus.sfx, S.volSfx ?? 0.9);
  set(SND.bus.amb, (S.volSfx ?? 0.9) * (S.volAmb ?? 0.7));
  set(SND.bus.music, (S.volMusic ?? 0.5) * (app === 'game' ? 0.7 : 1) * 0.9);    // v1.5.5: louder (was 0.45 / 0.55); still sits under the game
}

// Play a sound. name: exact buffer name, or a prefix with random variants (e.g. 'hit_med' -> hit_med_0/1).
// opts: {pos:{x,y,z} world position (3D), gain, rate, bus}
function sndPlay(name, opts) {
  if (!SND.ready || !SND.ctx || SND.ctx.state !== 'running') return null;
  opts = opts || {};
  let buf = SND.buf[name];
  if (!buf) { const v = Object.keys(SND.buf).filter(k => k.startsWith(name + '_')); if (v.length) buf = SND.buf[v[(Math.random() * v.length) | 0]]; }
  if (!buf) return null;
  const ctx = SND.ctx, src = ctx.createBufferSource(); src.buffer = buf;
  src.playbackRate.value = opts.rate || 1;
  const g = ctx.createGain(); g.gain.value = opts.gain == null ? 1 : opts.gain;
  let out = g;
  if (opts.pos && Game.mode !== 'local') {
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 4; p.rolloffFactor = 0.7; p.maxDistance = 200;
    p.positionX.value = opts.pos.x; p.positionY.value = opts.pos.y; p.positionZ.value = opts.pos.z;
    g.connect(p); out = p;
  }
  src.connect(g); out.connect(SND.bus[opts.bus || 'sfx']);
  src.start();
  return src;
}

// Looping buffer with exact loop points (AAC decoders may keep the encoder's priming silence at the start).
function sndLoop(name, bus, gain) {
  const buf = SND.buf[name]; if (!buf || !SND.ctx) return null;
  const ctx = SND.ctx, d = buf.getChannelData(0), sr = buf.sampleRate;
  let s0 = 0; const lim = Math.min(d.length, sr * 0.3); while (s0 < lim && Math.abs(d[s0]) < 1e-4) s0++;
  const L = (typeof AUDIO_LOOPS !== 'undefined' && AUDIO_LOOPS[name]) || (buf.duration - s0 / sr);
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  src.loopStart = s0 / sr; src.loopEnd = Math.min(buf.duration, s0 / sr + L);
  const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(gain == null ? 1 : gain, ctx.currentTime, 0.6);
  src.connect(g); g.connect(SND.bus[bus]); src.start(0, s0 / sr);
  return {src, g};
}
function sndStop(h, fadeS) {
  if (!h || !SND.ctx) return;
  const t = SND.ctx.currentTime; h.g.gain.cancelScheduledValues(t); h.g.gain.setTargetAtTime(0, t, (fadeS || 0.6) / 3);
  try { h.src.stop(t + (fadeS || 0.6) + 0.1); } catch (e) {}
}
// v1.4: two original tracks. Auto = 'music_main' in the menus, 'music_drive' (Rally Drive) in matches,
// crossfading when you go between them; or pin either track in Settings.
function musicWanted() {
  const tr = S.musicTrack || 'auto';
  return tr === '2' ? 'music_drive' : tr === '1' ? 'music_main' : (app === 'game' ? 'music_drive' : 'music_main');
}
function audioMusic(on) {
  if (!SND.ready) return;
  const name = musicWanted();
  if (on && !SND.music) { SND.music = sndLoop(SND.buf[name] ? name : 'music_main', 'music', 1); SND.musicName = name; }
  else if (!on && SND.music) { sndStop(SND.music, 1.2); SND.music = null; }
}
function audioMusicTrack() {
  if (!SND.music) return;
  const name = musicWanted();
  if (name === SND.musicName || !SND.buf[name]) return;
  sndStop(SND.music, 1.8); SND.music = sndLoop(name, 'music', 1); SND.musicName = name;
}
// Per-map ambience: decoded when the map loads (its file is part of that map's assets).
async function audioAmbience(mapId) {
  if (!SND.ctx) return;
  const name = 'amb_' + (mapId === 'wimbledon' ? 'stadium' : mapId);   // v2.15.4: Wimbledon shares the stadium crowd bed
  if (SND.ambId === mapId && SND.amb) return;
  sndStop(SND.amb, 1.0); SND.amb = null; SND.ambId = mapId;
  if (!mapId) return;
  if (!SND.buf[name] && AssetLib.buffer('audio/' + name + '.m4a')) {
    try { SND.buf[name] = await AssetLib.audio(SND.ctx, 'audio/' + name + '.m4a'); } catch (e) { console.warn('ambience', e); }
  }
  if (SND.ambId === mapId) SND.amb = sndLoop(name, 'amb', 1);
}

// ---------------------------------------------------------------- game events -> sounds
const SURF_OUT = {park:'bounce_soft', beach:'bounce_soft', gym:'bounce_wood', stadium:'bounce_court', rooftop:'bounce_court', wimbledon:'bounce_soft'};
function audioOnEvent(e) {
  if (!SND.ready) return;
  const map = MapFX.id || 'stadium';
  if (e.type === 'hit') {
    const inf = e.info || {}, p = (inf.p) || Sim.ball.p, pw = inf.power || 0.5, sweet = inf.sweet == null ? 0.7 : inf.sweet;
    if (inf.edge) { sndPlay('hit_edge', {pos:p, gain:0.9, rate:0.96 + Math.random() * 0.08}); return; }
    const kind = inf.drive || inf.type === 'overhead' || pw > 0.86 ? 'hit_hard' : inf.type === 'dink' || pw < 0.5 ? 'hit_soft' : 'hit_med';
    // the sweet spot rings higher and cleaner; an off-centre hit is lower with a bit of frame in it
    sndPlay(kind, {pos:p, gain:0.55 + 0.45 * pw, rate:(0.95 + 0.1 * sweet) * (0.98 + Math.random() * 0.04)});
    if (sweet < 0.35) sndPlay('hit_edge', {pos:p, gain:0.25 * (1 - sweet), rate:1.05});
  } else if (e.type === 'ball' && e.e) {
    const b = e.e;
    if (b.type === 'bounce') {
      const inCourt = Math.abs(b.x) <= HW + 0.6 && Math.abs(b.z) <= HL + 0.6;
      const name = map === 'gym' ? 'bounce_wood' : map === 'wimbledon' ? 'bounce_soft' : inCourt ? 'bounce_court' : SURF_OUT[map] || 'bounce_court';
      const imp = clamp((b.impact || 4) / 8, 0.12, 1);
      sndPlay(name, {pos:{x:b.x, y:0.05, z:b.z}, gain:imp, rate:0.92 + imp * 0.12});
    } else if (b.type === 'wall') {
      if (b.impact > 0.8) sndPlay(map === 'beach' || map === 'park' ? 'bounce_soft' : 'bounce_wood', {pos:{x:b.x, y:b.y, z:b.z}, gain:clamp(b.impact / 10, 0.1, 0.8), rate:0.8});
    } else if (b.type === 'net') sndPlay('net', {pos:{x:b.x, y:b.y || 0.5, z:0}, gain:0.9});
    else if (b.type === 'tape') sndPlay('net_tape', {pos:{x:b.x, y:b.y || 0.9, z:0}, gain:0.9});
  } else if (e.type === 'rallyEnd' && !e.tutorial) {
    const crowdG = {stadium:1, wimbledon:0.9, gym:0.4, park:0.3, beach:0.3, rooftop:0.35}[map] || 0.3, long = Math.min(1, (Match.shots || 0) / 10);
    if (e.final) sndPlay('crowd_cheer', {gain:crowdG * 1.1, bus:'amb'});
    else if (e.reason === 'POINT' || long > 0.5) sndPlay(map === 'stadium' ? 'crowd_cheer' : 'crowd_clap', {gain:crowdG * (0.55 + 0.45 * long), bus:'amb'});
    else if (map === 'stadium' && Math.random() < 0.6) sndPlay('crowd_aww', {gain:crowdG * 0.6, bus:'amb'});
    else sndPlay('crowd_clap', {gain:crowdG * 0.35, bus:'amb'});
    const mine = Game.mode !== 'local' && (Game.mode === 'host' || Game.mode === 'guest' || Game.mode === 'single');
    if (mine) sndPlay(e.winner === Game.localSide ? 'point_win' : 'point_lose', {gain:0.35});
  }
}

// Called every rendered frame: listener follows the camera, footsteps + squeaks from the athletes' motion.
function audioFrame(dt) {
  if (!SND.ready || SND.ctx.state !== 'running') return;
  audioVolumes(); audioMusicTrack();
  const L = SND.ctx.listener, cam = FX.cam || camera;
  if (Game.mode !== 'local' && cam) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) {
      L.positionX.value = cam.position.x; L.positionY.value = cam.position.y; L.positionZ.value = cam.position.z;
      L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z;
    } else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
  if (app !== 'game' || !dt) return;
  for (let i = 0; i < Sim.players.length; i++) {
    const a = Sim.players[i], st = SND.feet[i], rig = Visual.rigs[i]; if (!a || !rig || !rig.root.visible) continue;
    const sp = Math.hypot(a.vel.x, a.vel.z);
    st.cd -= dt;
    // a footfall every ~0.8 m at a jog (run cycle = 2.6 m = 2 steps; shuffles and short steps a bit shorter)
    st.acc += sp * dt;
    const stride = sp > 3.5 ? 1.25 : 0.75;
    if (sp > 0.6 && st.acc >= stride) {
      st.acc = 0;
      sndPlay('step', {pos:{x:a.pos.x, y:0.05, z:a.pos.z}, gain:clamp(0.25 + sp * 0.12, 0.2, 0.85), rate:0.9 + Math.random() * 0.2});
    }
    // sneaker squeak on a hard stop / change of direction
    if (st.v) {
      const dv = Math.hypot(a.vel.x - st.v.x, a.vel.z - st.v.z) / dt, before = Math.hypot(st.v.x, st.v.z);
      if (dv > 28 && before > 3.0 && st.cd <= 0 && MapFX.id !== 'beach') {
        st.cd = 0.9; sndPlay('squeak', {pos:{x:a.pos.x, y:0.05, z:a.pos.z}, gain:clamp(dv / 45, 0.25, 0.75), rate:0.92 + Math.random() * 0.16});
      }
    }
    st.v = {x:a.vel.x, z:a.vel.z};
  }
}
