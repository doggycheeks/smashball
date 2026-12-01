// ======================= CUSTOM PLAYER MODEL (.glb import) =======================
// v2.2. Customize -> Model lets a player load their own glTF binary (.glb). It is kept in this browser (IndexedDB,
// falls back to memory for the session) and only replaces how THIS player looks on THIS computer: online
// opponents still see the normal athlete. The game's own rig keeps running underneath (hidden) so hits, reach and
// the paddle are unchanged; the custom model is scaled to the athlete's height, stood on the court and, if it has
// clips named idle / walk / run, those play by movement speed (otherwise its first clip loops, or it stands still).
const CustomModel = {gltf:null, name:'', size:0, err:'', mem:null};
const CM_MAX = 60 * 1024 * 1024;
const CM_FOOT = 1.1;   // max width / depth as a share of the target height (a T-pose's arm span is about its height)

function cmDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('pb3d', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function cmStore(op, val) {   // op: 'get' | 'put' | 'delete' on the one 'model' record
  try {
    const db = await cmDB();
    return await new Promise((res, rej) => {
      const tx = db.transaction('files', op === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('files');
      const r = op === 'get' ? st.get('model') : op === 'put' ? st.put(val, 'model') : st.delete('model');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  } catch (e) {   // file:// in some browsers has no IndexedDB: keep it for this session only
    if (op === 'get') return CustomModel.mem;
    CustomModel.mem = op === 'put' ? val : null;
  }
}
function cmParse(buf) {
  const loader = new THREE.GLTFLoader(); if (THREE.MeshoptDecoder) loader.setMeshoptDecoder(THREE.MeshoptDecoder);
  return new Promise((res, rej) => loader.parse(buf, '', res, e => rej(e instanceof Error ? e : new Error(String(e && e.message || e)))));
}
async function cmLoadFile(file) {   // from the file picker
  CustomModel.err = '';
  if (!/\.glb$/i.test(file.name)) { CustomModel.err = 'Pick a .glb file (glTF binary).'; return false; }
  if (file.size > CM_MAX) { CustomModel.err = 'That file is over 60 MB.'; return false; }
  const buf = await file.arrayBuffer();
  try { CustomModel.gltf = await cmParse(buf.slice(0)); }
  catch (e) { CustomModel.err = 'Could not read that model: ' + e.message; return false; }
  CustomModel.name = file.name; CustomModel.size = file.size;
  await cmStore('put', {name:file.name, buf});
  return true;
}
async function cmRemove() { CustomModel.gltf = null; CustomModel.name = ''; CustomModel.size = 0; await cmStore('delete'); }
async function cmRestore() {   // at start-up
  try {
    const rec = await cmStore('get'); if (!rec || !rec.buf) return;
    CustomModel.gltf = await cmParse(rec.buf.slice(0)); CustomModel.name = rec.name; CustomModel.size = rec.buf.byteLength;
    if (typeof refreshPreview === 'function') refreshPreview();
  } catch (e) { CustomModel.err = 'Your saved model could not be loaded: ' + e.message; }
}
const cmActive = () => !!(CustomModel.gltf && S.customModel === 'on');

// Builds the stand-in for one rig. Returns {holder, mixer, acts} or null.
function cmBuild(rig) {
  const G = CustomModel.gltf; if (!G) return null;
  const sc = THREE.SkeletonUtils.clone(G.scene);
  sc.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  sc.updateMatrixWorld(true);
  // v2.2.1: downloaded models often bring a ground / shadow plane or a backdrop: big flat sheets are hidden and left
  // out of the size fit (otherwise the character shrinks to nothing, or the sheet blankets the court)
  const parts = []; sc.traverse(o => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o), z = b.getSize(new THREE.Vector3()); parts.push({o, b, flat:Math.min(z.x, z.y, z.z) < 0.02 * Math.max(z.x, z.y, z.z), big:Math.max(z.x, z.y, z.z)}); } });
  const solid = parts.filter(p => !p.flat), use = solid.length ? solid : parts;
  const fit = () => { const b = new THREE.Box3(); for (const p of use) b.union(new THREE.Box3().setFromObject(p.o)); return b; };
  let box = fit(), size = box.getSize(new THREE.Vector3());
  for (const p of parts) if (p.flat && solid.length && p.big > 1.2 * Math.max(size.x, size.y, size.z)) p.o.visible = false;
  // a model exported Z-up (lying on its back): much longer front-to-back than tall or wide -> stand it up
  if (size.y < 0.45 * size.z && size.x < 0.8 * size.z) { sc.rotation.x = -Math.PI / 2; sc.updateMatrixWorld(true); box = fit(); size = box.getSize(new THREE.Vector3()); }
  if (!(size.y > 1e-4)) return null;
  // the athlete's own height at scale 1 (the rig root carries the height slider / style scale on top)
  if (!rig.baseH) { rig.model.updateMatrixWorld(true); const hb = new THREE.Box3().setFromObject(rig.model); rig.baseH = Math.max(0.5, hb.max.y - Math.max(0, hb.min.y)); }
  // sized to the athlete's height x the Size slider, but never wider / deeper than CM_FOOT x that height (a wide
  // model, a cape or a stray ground plane can't blanket the court)
  const want = rig.baseH * clamp(+S.customSize || 1, 0.5, 1.15);
  const k = Math.min(want / size.y, want * CM_FOOT / Math.max(size.x, size.z, 1e-4)), c = box.getCenter(new THREE.Vector3());
  sc.position.set(-c.x, -box.min.y, -c.z);
  const holder = new THREE.Group(); holder.add(sc); holder.scale.setScalar(k);
  holder.rotation.y = S.customYaw === 'back' ? 0 : Math.PI;   // glTF characters face +Z, the athlete faces -Z
  const clips = G.animations || [], pick = re => clips.find(a => re.test(a.name));
  const mixer = clips.length ? new THREE.AnimationMixer(sc) : null, acts = {};
  if (mixer) {
    const idle = pick(/idle|stand|breath|rest/i) || clips[0], walk = pick(/walk/i), run = pick(/run|jog|sprint/i);
    for (const [n, c2] of [['idle', idle], ['walk', walk], ['run', run]]) if (c2) { const a = mixer.clipAction(c2); a.play(); a.setEffectiveWeight(n === 'idle' ? 1 : 0); acts[n] = a; }
  }
  return {holder, mixer, acts, w:{idle:1, walk:0, run:0}};
}
// Called by the rig: v = ground speed (m/s). Cross-fades idle / walk / run.
function cmStep(cm, v, dt) {
  if (!cm.mixer) return;
  const A = cm.acts, want = {idle:v < 0.4 ? 1 : 0, walk:v >= 0.4 && v < 3 ? 1 : 0, run:v >= 3 ? 1 : 0};
  if (!A.run) { want.walk += want.run; want.run = 0; }
  if (!A.walk) { want.run += want.walk; want.walk = 0; if (!A.run) want.idle = 1; }
  const k = Math.min(1, dt * 8);
  for (const n of ['idle', 'walk', 'run']) if (A[n]) { cm.w[n] += (want[n] - cm.w[n]) * k; A[n].setEffectiveWeight(cm.w[n]); }
  if (A.run) A.run.timeScale = clamp(v / 5, 0.6, 1.6);
  if (A.walk) A.walk.timeScale = clamp(v / 1.6, 0.6, 1.6);
  cm.mixer.update(dt);
}
// Attach to (or detach from) a rig
function cmApply(rig, on) {
  if (rig.custom) { rig.root.remove(rig.custom.holder); rig.custom = null; rig.model.visible = true; }
  if (!on) return;
  const cm = cmBuild(rig); if (!cm) return;
  rig.custom = cm; rig.root.add(cm.holder); rig.model.visible = false;
}
cmRestore();
