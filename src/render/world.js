// ======================= RENDERING: renderer, scene, court, players =======================
// Court, net, athletes, paddles and ball are Blender models (src/render/models.js).
// Surroundings stay simple until the full map environments (Part 5).
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.localClippingEnabled = true;   // v2.3.2: tops tucked into a skort are clipped at its waistband
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.insertBefore(renderer.domElement, document.body.firstChild);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);
camera.position.set(0, 3.4, HL + 5.5);
const PI = Math.PI; // three r155+ uses physical light units
const hemi = new THREE.HemisphereLight(0xdfefff, 0x4a5a40, 0.6 * PI);
const sun = new THREE.DirectionalLight(0xfff4e0, 1.1 * PI);
sun.position.set(7, 16, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {left:-11, right:11, top:15, bottom:-15, near:2, far:45});
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025;
scene.add(hemi, sun, sun.target);
// Image-based lighting for the PBR materials (procedural studio environment, no files needed)
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
let world = new THREE.Group(); scene.add(world);

const mat = c => new THREE.MeshLambertMaterial({color:c});
function box(w, h, d, c) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.receiveShadow = true; return m; }

function buildWorld(courtTheme, mapId) {
  scene.remove(world); mapReset();
  world = buildMapWorld(mapId || 'stadium', courtTheme); scene.add(world);
}

// Paddle pose -> object transform (paddle local frame: +X across, +Y tip, +Z face normal)
const _m4 = new THREE.Matrix4(), _vx = new THREE.Vector3(), _vy = new THREE.Vector3(), _vz = new THREE.Vector3();
function applyPose(obj, pose) {
  _vx.set(pose.xa.x, pose.xa.y, pose.xa.z); _vy.set(pose.tip.x, pose.tip.y, pose.tip.z); _vz.set(pose.n.x, pose.n.y, pose.n.z);
  _m4.makeBasis(_vx, _vy, _vz);
  obj.quaternion.setFromRotationMatrix(_m4);
  obj.position.set(pose.P.x, pose.P.y, pose.P.z);
}

// Ball, blob shadow (helps judge height), aim ring, serve box
const ballRoot = new THREE.Group(); scene.add(ballRoot);   // position + squash; the inner model spins
let ballMesh = new THREE.Group(); ballRoot.add(ballMesh);
function setBallColor(c) { ballRoot.remove(ballMesh); ballMesh = makeBallModel(c); ballRoot.add(ballMesh); }
const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.3, 16), new THREE.MeshBasicMaterial({color:0x000000, transparent:true, opacity:0.25, depthWrite:false}));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
const markers = [0xffff66, 0x66e0ff].map(c => { const m = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 32), new THREE.MeshBasicMaterial({color:c, side:THREE.DoubleSide, transparent:true, opacity:0.85})); m.rotation.x = -Math.PI / 2; scene.add(m); return m; });
// v2.2 landing marker: where the ball in flight will bounce (a ring + centre dot on the court, shrinking as it comes down)
const landMark = (() => {
  const g = new THREE.Group();
  const mat = c => new THREE.MeshBasicMaterial({color:c, transparent:true, opacity:0.9, depthWrite:false, side:THREE.DoubleSide});
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.33, 44), mat(0xff9a3d)); ring.rotation.x = -Math.PI / 2;
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.06, 20), mat(0xffffff)); dot.rotation.x = -Math.PI / 2; dot.position.y = 0.001;
  g.add(ring, dot); g.userData = {ring, dot}; g.visible = false; g.renderOrder = 2; scene.add(g);
  return g;
})();
const serveBox = new THREE.Mesh(new THREE.BoxGeometry(HW - 0.05, 0.003, HL - KITCHEN - 0.05),
  new THREE.MeshBasicMaterial({color:0xffee55, transparent:true, opacity:0.22, depthWrite:false}));
scene.add(serveBox);

const Visual = {rigs:[null, null], paddles:[null, null], fx:[]};
function rebuildPlayers(looks) {   // one rig + paddle per player (2 singles, 4 doubles)
  for (let i = 0; i < Visual.rigs.length; i++) { if (Visual.rigs[i]) scene.remove(Visual.rigs[i].root); if (Visual.paddles[i]) scene.remove(Visual.paddles[i]); }
  for (const f of Visual.fx) if (f) f.dispose();
  Visual.fx = looks.map(l => rankFxFor(l, scene));   // v2.7 smoke + glints for rank paddles / the crown
  Visual.rigs.length = looks.length; Visual.paddles.length = looks.length;
  if (typeof contactShadowsBuild === 'function') contactShadowsBuild(looks.length);   // v2.23 soft shadow under each player
  if (typeof auraReset === 'function') auraReset();   // v2.25 (aura.js)
  for (let i = 0; i < looks.length; i++) {
    Visual.rigs[i] = new AthleteRig(looks[i]); scene.add(Visual.rigs[i].root);
    Visual.paddles[i] = makePaddleModel(looks[i]); scene.add(Visual.paddles[i]);
  }
}
// Pose one athlete's rig + paddle for render time tr.
function poseAthlete(i, a, tr, ballPos, dt) {
  const pose = paddlePose(a, tr); pose.t = tr;
  const backhand = !!(a.swing && a.swing.side < 0 && !swingOver(a.swing, tr));
  const vis = Visual.rigs[i].update(a, pose, ballPos, dt, backhand, {state:Match.state, server:Match.serverIdx});
  applyPose(Visual.paddles[i], vis);
  if (Visual.fx[i]) Visual.fx[i].update(dt, vis, a.dims, Visual.rigs[i]);
  if (typeof contactShadowUpdate === 'function') contactShadowUpdate(i, Visual.rigs[i]);   // v2.23 (livefx.js)
  if (typeof auraUpdate === 'function') auraUpdate(i, Visual.rigs[i], dt);   // v2.25 the player's aura (aura.js)
}
