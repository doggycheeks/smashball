// ======================= ITEM PICTURES (v2.25) =======================
// Every cosmetic tile (Customize, the Shop, pack cards) shows a real picture of the item, rendered by the Customize
// preview's renderer (`pr`, menu.js: no second WebGL context) into an offscreen target: the item on your own character
// (hair, hats, glasses, clothes, shoes, accessories), the paddle face, the ball, or a frozen frame of the effect. The
// owner asked for this instead of emojis.
// - itemPic(id, look, size, key) gives a canvas at once (a rarity-tinted disc); the picture is drawn into it when its
//   turn comes. itemPicsPump() (main.js, every menu frame) keeps one picture in flight: shaders compile in parallel
//   and the pixels come back asynchronously, so nothing stalls a frame.
// - Pictures are cached by itemPicKey (the item + the look fields that tint it), an LRU of PIC_LRU.
// - three r187 does no tone mapping / sRGB output into a render target, so the scene is rendered into a half-float
//   multisampled target and a quad pass (three's own ACES + sRGB chunks) writes the 8-bit picture that is read back.
const ITEM_KEY = {design:'topDesign', bdesign:'bottomDesign', shoes:'shoes', finish:'shoeFinish', hair:'hair',
  head:'headwear', glasses:'glasses', neck:'chain', ears:'ears', watch:'watch', paddle:'paddlePattern',
  ball:'ballSkin', trail:'ballTrail', winfx:'winFx', walkfx:'walkFx', aura:'aura'};
const PIC_LRU = 160, PIC_PX = 192;
// the "None" options get a drawn no-entry sign instead of a render
const PIC_NONE = new Set(['glasses:off', 'neck:off', 'ears:', 'watch:', 'winfx:', 'walkfx:', 'aura:']);
const PIC_FX = {trail:1, winfx:1, walkfx:1, aura:1};   // kinds that borrow the effect pools (fx.js)
const PIC_BODY = {design:1, bdesign:1, shoes:1, finish:1, hair:1, head:1, glasses:1, neck:1, ears:1, watch:1, walkfx:1, aura:1, winfx:1};
// point-win effects: how long after it goes off the frame is taken (fireworks need their rockets to burst)
const PIC_WIN_T = {confetti:0.5, sparks:0.45, stars:0.3, fireworks:1.0, lightning:0.08, royal:0.6, bubbles:0.9, coins:0.9, shockwave:0.18};
// the look fields that change how a body picture looks
const PIC_LOOK = ['skin', 'hair', 'hairColor', 'headwear', 'headColor', 'glasses', 'chain', 'ears', 'watch', 'shirt', 'shorts', 'top',
  'bottom', 'shoes', 'shoeColor', 'shoeAccent', 'shoeSole', 'shoeLaces', 'shoeFinish', 'topDesign', 'topDesign2', 'bottomDesign',
  'bottomDesign2', 'sockDesign', 'sockDesign2', 'body', 'height', 'aura'];
const PICS = {cache:new Map(), jobs:new Map(), queue:[], scene:null, busy:null, onFxIdle:null};

function itemPicField(id, key) { const kind = id.split(':')[0]; return key || ITEM_KEY[kind]; }
function itemPicKey(id, look, key) {
  const kind = id.split(':')[0];
  let f;
  if (kind === 'paddle') f = [look.paddleColor, look.paddlePatColor, look.paddleShape, look.edgeColor, look.gripColor];
  else if (kind === 'ball' || kind === 'trail') f = [S.ballColor];
  else f = PIC_LOOK.map(k => look[k]);
  return id + '|' + (key || '') + '|' + f.join(',');
}

// ---- the 2D parts: placeholder, "none" sign, copying a cached picture into a tile ----
function picPlaceholder(cv, id) {
  const x = cv.getContext('2d'), w = cv.width, r = itemRarity(id), col = r ? RARITY[r].col : '#9aa6c8';
  const g = x.createRadialGradient(w / 2, w / 2, w * 0.05, w / 2, w / 2, w * 0.42);
  g.addColorStop(0, col + '55'); g.addColorStop(1, col + '00');
  x.clearRect(0, 0, w, w); x.fillStyle = g; x.beginPath(); x.arc(w / 2, w / 2, w * 0.42, 0, 7); x.fill();
}
function picNone(cv) {
  const x = cv.getContext('2d'), w = cv.width, r = w * 0.27;
  x.clearRect(0, 0, w, w); x.strokeStyle = 'rgba(220,228,255,0.55)'; x.lineWidth = w * 0.06; x.lineCap = 'round';
  x.beginPath(); x.arc(w / 2, w / 2, r, 0, 7); x.stroke();
  x.beginPath(); x.moveTo(w / 2 - r * 0.7, w / 2 + r * 0.7); x.lineTo(w / 2 + r * 0.7, w / 2 - r * 0.7); x.stroke();
}
function picBlit(cv, src) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, cv.width, cv.height);
  cv.dataset.pic = 'done';
}

// a picture of an item: a canvas, filled now from the cache or later by itemPicsPump
function itemPic(id, look, size, key) {
  size = size || 64;
  const cv = document.createElement('canvas'); cv.width = cv.height = size * 2; cv.style.width = cv.style.height = size + 'px'; cv.className = 'itemPic';
  if (PIC_NONE.has(id)) { picNone(cv); cv.dataset.pic = 'done'; return cv; }
  const pk = itemPicKey(id, look, key), hit = PICS.cache.get(pk);
  if (hit) { PICS.cache.delete(pk); PICS.cache.set(pk, hit); picBlit(cv, hit); return cv; }   // (re-set = most recently used)
  picPlaceholder(cv, id); cv.dataset.pic = 'wait';
  let job = PICS.jobs.get(pk);
  if (!job) { job = {pk, id, key, look:Object.assign({}, look), tiles:[]}; PICS.jobs.set(pk, job); PICS.queue.push(job); }
  job.tiles.push(cv);
  return cv;
}

// ---- the 3D side ----
function picInit() {
  if (PICS.scene) return true;
  if (typeof pr === 'undefined' || typeof Models === 'undefined' || !Models.core) return false;
  const sc = PICS.scene = new THREE.Scene();
  sc.environment = pScene.environment; sc.environmentIntensity = 0.55;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 0.5 * Math.PI));
  const key = new THREE.DirectionalLight(0xfff2e0, 0.95 * Math.PI); key.position.set(-1.8, 3.2, -3.6); sc.add(key);   // front-left (the athlete faces -Z)
  const rim = new THREE.DirectionalLight(0x9cc4ff, 0.7 * Math.PI); rim.position.set(2.5, 3.5, 3.5); sc.add(rim);
  PICS.cam = new THREE.PerspectiveCamera(30, 1, 0.02, 80);
  PICS.rt = new THREE.WebGLRenderTarget(PIC_PX, PIC_PX, {samples:4, type:THREE.HalfFloatType});
  PICS.rt2 = new THREE.WebGLRenderTarget(PIC_PX, PIC_PX);
  PICS.buf = new Uint8Array(PIC_PX * PIC_PX * 4);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms:{tMap:{value:PICS.rt.texture}, toneMappingExposure:{value:1}}, depthTest:false, depthWrite:false,
    vertexShader:'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader:`#include <common>
#include <tonemapping_pars_fragment>
uniform sampler2D tMap; varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv); float a = clamp(c.a, 0.0, 1.0);
  vec3 col = a > 0.004 ? c.rgb / max(c.a, a) : vec3(0.0);   // (transparent effects over nothing are premultiplied)
  gl_FragColor = sRGBTransferOETF(vec4(ACESFilmicToneMapping(col), a));
}`}));
  PICS.qScene = new THREE.Scene(); PICS.qScene.add(quad); PICS.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return true;
}
function picRig(look) {
  if (!PICS.rig) {
    PICS.rig = new AthleteRig(look); PICS.scene.add(PICS.rig.root);
    PICS.ath = makeAthlete(0, look);
    PICS.lookKey = PIC_LOOK.map(k => look[k]).join(',');
    picPose(1 / 3, 4);   // (settle the idle blend)
    return PICS.rig;
  }
  const lk = PIC_LOOK.map(k => look[k]).join(',');
  if (lk !== PICS.lookKey) { PICS.rig.setLook(look); setAthleteLook(PICS.ath, look); PICS.lookKey = lk; }
  PICS.rig.root.visible = true;
  picPose(1 / 60, 1);
  return PICS.rig;
}
const _picLook = new THREE.Vector3(0, 1.55, -4);
function picPose(dt, n) {
  const a = PICS.ath; a.pos = {x:0, z:0}; a.prev = {x:0, z:0}; a.vel = {x:0, z:0}; a.swing = null;
  Clock.tickStart = 0; Clock.span = 0;
  for (let i = 0; i < n; i++) { const pose = readyPose(a, 0); pose.t = 0; PICS.rig.update(a, pose, _picLook, dt, false, {state:'menu'}); }
  PICS.rig.root.updateMatrixWorld(true);
}
const _pb = new THREE.Vector3(), _pb2 = new THREE.Vector3(), _pc2 = new THREE.Vector3();
function picBone(n, v) { const b = PICS.rig.b[n]; return b ? b.getWorldPosition(v || new THREE.Vector3()) : (v || new THREE.Vector3()).set(0, 1, 0); }
// aim the camera at tgt from direction dir (from the target toward the camera), far enough to show `span` metres
function picAim(tgt, dir, span) {
  const d = span / 2 / Math.tan(THREE.MathUtils.degToRad(PICS.cam.fov / 2));
  PICS.cam.position.copy(tgt).addScaledVector(dir.normalize(), d); PICS.cam.lookAt(tgt);
  PICS.cam.near = Math.max(0.01, d * 0.2); PICS.cam.far = d * 6 + 20; PICS.cam.updateProjectionMatrix();
}
// frame a loose object (paddle, ball) face-on: the camera looks along its thinnest axis
function picFit(obj, tilt) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const ax = size.x <= size.y && size.x <= size.z ? 'x' : size.y <= size.z ? 'y' : 'z';
  const dir = new THREE.Vector3(); dir[ax] = -1;
  if (tilt) dir.add(new THREE.Vector3(ax === 'x' ? 0 : 0.35, ax === 'y' ? 0 : 0.25, ax === 'z' ? 0 : 0.35));
  picAim(c, dir, Math.max(size.x, size.y, size.z) * 1.12);
}
// borrow the effect pools (fx.js) for one frozen frame: run fn (spawns), step the pools for `t` seconds, render, clear
function picWithFx(fn, t) {
  const host = FXH.host, cam = FX.cam, later = fxLater;
  fxClearAll(); fxSetHost(PICS.scene); FX.cam = PICS.cam;
  fxLater = f => f();   // (delayed parts of an effect go off at once: they all show in the one frame)
  try { fn(); const st = 1 / 30; for (let s = 0; s < t; s += st) { if (fn.step) fn.step(st); vfxUpdate(st, _pb); fxPuffStep(st); } }
  finally { fxLater = later; }
  return () => { fxClearAll(); cosWalkUpdate(0.01); fxSetHost(host); FX.cam = cam; };
}

// set the pic scene up for one job: returns what to undo afterwards
function picSetup(job) {
  const [kind, v] = job.id.split(':'), field = itemPicField(job.id, job.key);
  const look = Object.assign({}, job.look); if (field) look[field] = v;
  if (kind === 'bdesign' && job.key === 'sockDesign') look.sockDesign = v;
  if (kind === 'paddle') look.paddleFinish = '';
  if (kind === 'hair') look.headwear = 'none';   // (a hat would hide the style)
  const extra = [];
  let undo = null;
  {
    if (PICS.rig) PICS.rig.root.visible = false;
    if (PIC_BODY[kind]) {
      const rig = picRig(look), h = (look.height || 1) * BODY_S;
      const head = picBone('head');
      if (kind === 'hair' || kind === 'head') picAim(head.clone().add(new THREE.Vector3(0, 0.06 * h, 0)), new THREE.Vector3(-0.45, 0.25, -1), 0.5 * h);
      else if (kind === 'glasses') picAim(head.clone().add(new THREE.Vector3(0, 0.02 * h, 0)), new THREE.Vector3(-0.3, 0.08, -1), 0.3 * h);
      else if (kind === 'ears') picAim(head.clone(), new THREE.Vector3(-1, 0.1, -0.55), 0.3 * h);
      else if (kind === 'neck') picAim(picBone('neck').lerp(picBone('chest', _pb), 0.55), new THREE.Vector3(-0.25, 0.2, -1), 0.36 * h);
      else if (kind === 'watch') { const w = picBone('hand.L'), sh = picBone('forearm.L', _pb); picAim(w.lerp(sh, 0.3), new THREE.Vector3(-1, 0.25, -0.7), 0.26 * h); }
      else if (kind === 'design') picAim(picBone('chest').lerp(picBone('hips', _pb), 0.3), new THREE.Vector3(-0.3, 0.06, -1), 0.72 * h);
      else if (kind === 'bdesign' && job.key === 'sockDesign') { const f = picBone('foot.R').lerp(picBone('shin.R', _pb), 0.14); picAim(f, new THREE.Vector3(1, 0.2, -0.7), 0.2 * h); }
      else if (kind === 'bdesign') picAim(picBone('hips').lerp(picBone('shin.R', _pb), 0.45), new THREE.Vector3(-0.3, 0.05, -1), 0.5 * h);
      else if (kind === 'shoes') { const f = picBone('foot.R').lerp(picBone('toe.R', _pb), 0.5); f.y = Math.max(f.y, 0.05); picAim(f, new THREE.Vector3(0.8, 0.45, -0.75), 0.3 * h); }
      else if (kind === 'finish') { const f = picBone('foot.R').lerp(picBone('toe.R', _pb), 0.5); f.y = Math.max(f.y, 0.05); picAim(f, new THREE.Vector3(1, 0.3, -0.25), 0.3 * h); }
      else {   // walkout / aura / point-win: the whole body in a frozen frame of the effect
        picAim(new THREE.Vector3(0, (kind === 'winfx' ? 1.15 : 0.98) * h, 0), new THREE.Vector3(-0.35, 0.12, -1), (kind === 'winfx' ? 2.7 : 2.25) * h);
        if (kind === 'winfx') undo = picWithFx(() => cosWinFxAt(0, 0, v, true), PIC_WIN_T[v] || 0.4);
        else if (kind === 'walkfx') { const emit = () => {}; emit.step = st => cosWalkEmit(st, v, {x:0, z:0}, look.shirt); undo = picWithFx(emit, 0.9); }
        else if (typeof auraPicFrame === 'function') undo = auraPicFrame(PICS.scene, rig, look, v);   // (aura.js)
      }
    } else if (kind === 'paddle') {
      const p = makePaddleModel(look); PICS.scene.add(p); extra.push(p); picFit(p, true);
    } else if (kind === 'ball') {
      const b = makeBallModel(S.ballColor, v); b.rotation.set(0.5, 0.7, 0); PICS.scene.add(b); extra.push(b); picFit(b, false);
      PICS.cam.position.sub(new THREE.Box3().setFromObject(b).getCenter(_pc2)).multiplyScalar(0.8).add(_pc2);   // (a sphere: a bit closer)
    } else if (kind === 'trail') {
      // the ball near the right edge, its trail streaming back over the frame
      const b = makeBallModel(S.ballColor); b.scale.setScalar(1.6); PICS.scene.add(b); extra.push(b);
      const P0 = new THREE.Vector3(-1.1, 0.55, 0), P1 = new THREE.Vector3(0.45, 1.0, 0);
      picAim(new THREE.Vector3(-0.15, 0.84, 0), new THREE.Vector3(0.05, 0.08, -1), 1.35);
      const run = () => {}; let t = 0;
      run.step = st => { t += st; const u = Math.min(1, t / 0.3); _pb.copy(P0).lerp(P1, u); _pb.y += 0.18 * Math.sin(Math.PI * u); b.position.copy(_pb); fxTrailStep(st, _pb.clone(), 16, v, true, true); };
      undo = picWithFx(run, 0.3);
    }
  }
  return {extra, undo};
}
function picTeardown(st) {
  if (st.undo) st.undo();
  for (const o of st.extra) { PICS.scene.remove(o); o.traverse(m => { if (m.isMesh) m.material.dispose(); }); }
}
// issue the draws (scene -> half float MSAA -> tone mapped 8-bit) and start reading the picture back
function picDraw() {
  const cc = pr.getClearColor(new THREE.Color()), ca = pr.getClearAlpha(), prevRT = pr.getRenderTarget();
  pr.setClearColor(0x000000, 0);
  pr.setRenderTarget(PICS.rt); pr.clear(); pr.render(PICS.scene, PICS.cam);
  pr.setRenderTarget(PICS.rt2); pr.clear(); pr.render(PICS.qScene, PICS.qCam);
  const read = pr.readRenderTargetPixelsAsync(PICS.rt2, 0, 0, PIC_PX, PIC_PX, PICS.buf);
  pr.setRenderTarget(prevRT); pr.setClearColor(cc, ca);
  return read;
}
// compile a job's shaders without stalling (KHR_parallel_shader_compile): for the target each scene is drawn into
function picCompile() {
  const prevRT = pr.getRenderTarget();
  pr.setRenderTarget(PICS.rt); const a = pr.compileAsync(PICS.scene, PICS.cam);
  pr.setRenderTarget(PICS.rt2); const b = pr.compileAsync(PICS.qScene, PICS.qCam);
  pr.setRenderTarget(prevRT);
  return Promise.all([a, b]);
}
// one picture, start to finish. Effect pictures are drawn in the frame they are set up (they borrow the effect pools);
// the others wait for their shaders first. Nothing waits on the GPU: the read-back is asynchronous.
async function picRender(job) {
  const fx = !!PIC_FX[job.id.split(':')[0]];
  const st = picSetup(job); let read;
  try {
    if (!fx) await picCompile();   // (the pic scene is only ours: it stays as set up while the preview draws meanwhile)
    read = picDraw();
  } finally { picTeardown(st); }
  await read;
  const img = new ImageData(PIC_PX, PIC_PX), row = PIC_PX * 4;
  for (let y = 0; y < PIC_PX; y++) img.data.set(PICS.buf.subarray((PIC_PX - 1 - y) * row, (PIC_PX - y) * row), y * row);   // (GL rows run bottom-up)
  const c = document.createElement('canvas'); c.width = c.height = PIC_PX; c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

// one picture in flight at a time (main.js calls this every menu frame). An effect picture borrows the effect pools
// for one frame: during a preview showcase the showcase's loop then starts over (showCycle); jobs whose tiles all left the page are dropped (they come back if the
// tiles are shown again). PICS.onFxIdle runs once when no effect picture is left to draw (the Effects tab starts its
// showcase then).
function itemPicsFxPending() { return PICS.queue.some(j => PIC_FX[j.id.split(':')[0]]) || !!(PICS.busy && PIC_FX[PICS.busy.id.split(':')[0]]); }
function itemPicsPump() {
  if (PICS.onFxIdle && !itemPicsFxPending()) { const f = PICS.onFxIdle; PICS.onFxIdle = null; f(); }
  if (PICS.busy || !PICS.queue.length || !picInit()) return;
  const fxBusy = typeof app !== 'undefined' && app === 'game';
  for (let i = 0; i < PICS.queue.length;) {
    const job = PICS.queue[i];
    job.tiles = job.tiles.filter(c => c.isConnected);
    if (!job.tiles.length && job.seen) { PICS.queue.splice(i, 1); PICS.jobs.delete(job.pk); continue; }
    job.seen = true;   // (a tile made this frame may not be in the page yet: give it one frame)
    if (!job.tiles.length || (fxBusy && PIC_FX[job.id.split(':')[0]])) { i++; continue; }
    PICS.queue.splice(i, 1); PICS.busy = job;
    const run = picRender(job);   // (an effect picture is drawn right here, before the first await)
    if (PIC_FX[job.id.split(':')[0]] && typeof preview !== 'undefined' && preview.show) showCycle(preview.show);
    run.then(pic => {
      PICS.cache.set(job.pk, pic);
      if (PICS.cache.size > PIC_LRU) PICS.cache.delete(PICS.cache.keys().next().value);
      for (const c of job.tiles) picBlit(c, pic);
    }).catch(e => { console.warn('item picture', job.id, e); for (const c of job.tiles) c.dataset.pic = 'done'; })
      .finally(() => { PICS.jobs.delete(job.pk); PICS.busy = null; });
    return;
  }
}
