// ======================= CLOTH + HAIR PHYSICS =======================
// Skinned position-based dynamics ("max-distance" cloth, as used in game engines):
//  - every garment vertex has a target: where plain skinning (with the body-type morph) puts it,
//  - a per-vertex leash `_CLOTH` (metres, painted in Blender) says how far it may swing away from
//    that target: 0 where the fabric hugs the body (collar, waistband, cuffs), several cm at hems,
//    baggy legs, sleeves, hood, drawstrings, ponytails and the chain,
//  - Verlet integration with gravity, damping and partial world-space inertia (fabric lags and
//    swings when the athlete sprints, stops, turns or swings),
//  - stretch + bend constraints keep the fabric's shape, a backstop keeps it from sinking into the
//    skin, and capsules around the limbs/torso/head stop it passing through the body (skort vs
//    thighs, ponytail vs back, sleeves vs torso).
// Fixed 120 Hz sub-steps, independent of frame rate.
const CLOTH_PRESETS = {
  default:  {damp:0.965, stretch:0.95, bend:0.42, inertia:0.55, grav:1.0, iters:4, backstop:0.004},
  baggy:    {damp:0.96,  stretch:0.92, bend:0.34, inertia:0.6,  grav:1.0, iters:4, backstop:0.006},
  skirt:    {damp:0.955, stretch:0.95, bend:0.2,  inertia:0.65, grav:1.0, iters:5, backstop:0.004},
  hair:     {damp:0.972, stretch:1.0,  bend:0.6,  inertia:0.7,  grav:0.9, iters:5, backstop:0.002},
  strings:  {damp:0.95,  stretch:1.0,  bend:0.08, inertia:0.7,  grav:1.2, iters:5, backstop:0.0},
  chain:    {damp:0.95,  stretch:1.0,  bend:0.35, inertia:0.6,  grav:1.4, iters:5, backstop:0.002},
  hat:      {damp:0.94,  stretch:1.0,  bend:0.5,  inertia:0.5,  grav:0.6, iters:3, backstop:0.0}
};
const CLOTH_TOPS = {Shirt_tee:1, Shirt_tank:1, Shirt_long:1, Hoodie:1, Sweater:1, Jersey:1, Polo:1, Dress:1};
const CLOTH_PRESET_OF = {
  Hoodie:'baggy', Sweater:'baggy', Jersey:'baggy', Sweatpants:'baggy', Shorts_bball:'baggy', Skort:'skirt',
  Hair_ponytail:'hair', Hair_long:'hair', Chain:'chain', Beanie:'hat', Bucket:'hat', Dress:'skirt'
};
// Stiff items never simulate: a cap, visor or headband sitting loose on cloth physics wobbled and slid around the head.
const CLOTH_RIGID = {Hat:1, Visor:1, Headband:1, SkiMask:1, Sunglasses:1, Wristbands:1, Sleeve:1, KneeSleeves:1, Shoes:1, Shoes_runner:1, Shoes_hightop:1, Shoes_skate:1, Shoes_procourt:1, Shoes_slipon:1, Shoes_chunky:1};
// Leash scale per garment (1 = as painted in Blender). Hems with an elastic band stay close to the body.
const CLOTH_LEASH = {Polo:0.5, Dress:0.65, Sweater:0.18, Hoodie:0.22, Jersey:0.5, Shirt_tee:0.55, Shirt_long:0.5, Shirt_tank:0.55, Skort:0.6, Beanie:0.3, Bucket:0.5, Sweatpants:0.7, Shorts_bball:0.7};
const CLOTH_DT = 1 / 60;   // 60 Hz Verlet is plenty for fabric; constraint iterations do the work
const Cloth = {enabled:false, gravity:9.81, frameMs:0};   // v2.10 off for good (owner: it looked weird); the sim is no longer created
const CLOTH_PIN = 0.006;
const CHAIN_PAD = 0.016;   // v2.4.1: the chain rests on the shirt, not on the skin under it   // vertices with a smaller leash than this just follow the skin

class ClothSim {
  // mesh: THREE.SkinnedMesh (one glTF primitive), root: the athlete root (cloth is written in its local space)
  static create(mesh, root, presetName) {
    const g = mesh.geometry, at = g.attributes._cloth;
    if (!at) return null;
    let free = 0; for (let i = 0; i < at.count; i++) if (at.getX(i) > CLOTH_PIN) free++;
    if (free < 3) return null;
    return new ClothSim(mesh, root, presetName);
  }
  constructor(mesh, root, presetName) {
    this.src = mesh; this.root = root;
    let top = mesh; while (top.parent && !CLOTH_TOPS[top.name] && top.parent.type !== 'Bone' && top.parent.type !== 'Scene') top = top.parent;
    this.isTop = !!CLOTH_TOPS[mesh.name] || !!CLOTH_TOPS[top.name];
    this.isHair = mesh.name.startsWith('Hair') || (mesh.parent && mesh.parent.name.startsWith('Hair'));
    this.isChain = mesh.name.startsWith('Chain') || (mesh.parent && mesh.parent.name.startsWith('Chain'));
    const isStrings = mesh.material.name === 'Strings';
    this.P = Object.assign({}, CLOTH_PRESETS[isStrings ? 'strings' : (presetName || 'default')]);
    const g = mesh.geometry, pos = g.attributes.position, n = pos.count;
    // ---- weld duplicate vertices (UV / normal seams) into particles
    const key = new Map(), vp = new Int32Array(n), reps = [];
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos.getX(i) * 2e4) + ',' + Math.round(pos.getY(i) * 2e4) + ',' + Math.round(pos.getZ(i) * 2e4);
      let p = key.get(k); if (p === undefined) { p = reps.length; key.set(k, p); reps.push(i); }
      vp[i] = p;
    }
    const m = reps.length; this.n = m; this.vp = vp; this.reps = reps;
    this.maxD = new Float32Array(m); this.inv = new Float32Array(m);
    for (let p = 0; p < m; p++) { const d = g.attributes._cloth.getX(reps[p]); this.maxD[p] = d; this.inv[p] = d > CLOTH_PIN ? 1 : 0; }
    this.maxD0 = this.maxD.slice();
    // ---- topology: stretch edges + bend pairs (opposite vertices of adjacent triangles)
    const idx = g.index ? g.index.array : [...Array(n).keys()];
    const edges = new Map(), tri = [];
    const addE = (a, b, t) => {
      if (a === b) return; const k = a < b ? a * m + b : b * m + a;
      let e = edges.get(k); if (!e) { e = {a:Math.min(a, b), b:Math.max(a, b), opp:[]}; edges.set(k, e); }
      e.opp.push(t);
    };
    for (let i = 0; i < idx.length; i += 3) {
      const a = vp[idx[i]], b = vp[idx[i + 1]], c = vp[idx[i + 2]];
      tri.push(a, b, c); addE(a, b, c); addE(b, c, a); addE(c, a, b);
    }
    this.tri = new Int32Array(tri);
    const E = [], B = [];
    for (const e of edges.values()) {
      if (this.inv[e.a] + this.inv[e.b] > 0) E.push(e.a, e.b);
      if (e.opp.length === 2 && this.inv[e.opp[0]] + this.inv[e.opp[1]] > 0) B.push(e.opp[0], e.opp[1]);
    }
    this.E = new Int32Array(E); this.B = new Int32Array(B);
    this.Erest = new Float32Array(E.length / 2); this.Brest = new Float32Array(B.length / 2);
    // ---- state
    this.x = new Float32Array(m * 3); this.px = new Float32Array(m * 3);
    this.T = new Float32Array(m * 3); this.N = new Float32Array(m * 3);
    this.free = []; for (let p = 0; p < m; p++) if (this.inv[p]) this.free.push(p);
    this.free = new Int32Array(this.free);
    // ---- render mesh (root-local positions written every frame)
    const rg = new THREE.BufferGeometry();
    this.rpos = new Float32Array(n * 3); this.rnrm = new Float32Array(n * 3);
    rg.setAttribute('position', new THREE.BufferAttribute(this.rpos, 3).setUsage(THREE.DynamicDrawUsage));
    rg.setAttribute('normal', new THREE.BufferAttribute(this.rnrm, 3).setUsage(THREE.DynamicDrawUsage));
    if (g.attributes.uv) rg.setAttribute('uv', g.attributes.uv);
    rg.setAttribute('aRest', g.attributes.aRest || g.attributes.position);   // v2.9 top designs are drawn from the rest pose
    if (g.index) rg.setIndex(g.index);
    this.mesh = new THREE.Mesh(rg, mesh.material);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.mesh.name = mesh.name + '_cloth';
    this.pn = new Float32Array(m * 3);
    this.boneM = null; this.ready = false; this.lastRoot = new THREE.Vector3(); this.acc = 0;
    this._v = new THREE.Vector3();
  }

  setLeashScale(k) { for (let p = 0; p < this.n; p++) this.maxD[p] = this.maxD0[p] * k; }

  // Skin every particle (morph + bones) into world space -> T (targets) and N (normals)
  computeTargets() {
    const sm = this.src, g = sm.geometry, sk = sm.skeleton;
    sk.update();
    const nb = sk.bones.length;
    if (!this.boneM || this.boneM.length !== nb * 16) this.boneM = new Float32Array(nb * 16);
    const M = new THREE.Matrix4(), tmp = new THREE.Matrix4();
    for (let j = 0; j < nb; j++) {   // world = matrixWorld * bindMatrixInverse * boneMatrix_j * bindMatrix
      tmp.fromArray(sk.boneMatrices, j * 16);
      M.copy(sm.matrixWorld).multiply(sm.bindMatrixInverse).multiply(tmp).multiply(sm.bindMatrix);
      M.toArray(this.boneM, j * 16);
    }
    const pos = g.attributes.position.array, nrm = g.attributes.normal.array;
    const si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array;
    const morphs = g.morphAttributes.position || [], infl = sm.morphTargetInfluences || [];
    const BM = this.boneM, T = this.T, N = this.N, reps = this.reps;
    for (let p = 0; p < this.n; p++) {
      const v = reps[p];
      let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      for (let k = 0; k < morphs.length; k++) {
        const w = infl[k]; if (!w) continue;
        const a = morphs[k].array; x += a[v * 3] * w; y += a[v * 3 + 1] * w; z += a[v * 3 + 2] * w;
      }
      const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
      let tx = 0, ty = 0, tz = 0, ux = 0, uy = 0, uz = 0;
      for (let c = 0; c < 4; c++) {
        const w = sw[v * 4 + c]; if (!w) continue;
        const o = si[v * 4 + c] * 16;
        tx += w * (BM[o] * x + BM[o + 4] * y + BM[o + 8] * z + BM[o + 12]);
        ty += w * (BM[o + 1] * x + BM[o + 5] * y + BM[o + 9] * z + BM[o + 13]);
        tz += w * (BM[o + 2] * x + BM[o + 6] * y + BM[o + 10] * z + BM[o + 14]);
        ux += w * (BM[o] * nx + BM[o + 4] * ny + BM[o + 8] * nz);
        uy += w * (BM[o + 1] * nx + BM[o + 5] * ny + BM[o + 9] * nz);
        uz += w * (BM[o + 2] * nx + BM[o + 6] * ny + BM[o + 10] * nz);
      }
      T[p * 3] = tx; T[p * 3 + 1] = ty; T[p * 3 + 2] = tz;
      const l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; N[p * 3] = ux / l; N[p * 3 + 1] = uy / l; N[p * 3 + 2] = uz / l;
    }
  }

  reset() {
    this.computeTargets();
    this.x.set(this.T); this.px.set(this.T);
    const x = this.x;
    const len = (a, b) => Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    for (let i = 0; i < this.Erest.length; i++) this.Erest[i] = len(this.E[i * 2], this.E[i * 2 + 1]);
    for (let i = 0; i < this.Brest.length; i++) this.Brest[i] = len(this.B[i * 2], this.B[i * 2 + 1]);
    this.root.getWorldPosition(this.lastRoot);
    this.ready = true;
  }

  // caps: [{a:Vector3, b:Vector3, r}] body capsules in world space
  update(dt, caps) {
    if (!this.ready) { this.reset(); this.write(); return; }
    const rootNow = this.root.getWorldPosition(this._v);
    const jump = rootNow.distanceTo(this.lastRoot);
    if (jump > 1.0) { this.reset(); this.write(); return; }   // teleported (new point): no whip
    this.computeTargets();
    const P = this.P, x = this.x, px = this.px, T = this.T, N = this.N, inv = this.inv, maxD = this.maxD, free = this.free;
    // carry part of the root motion with the cloth (otherwise fabric lags metres behind a sprint)
    const carry = 1 - P.inertia;
    const dx = (rootNow.x - this.lastRoot.x) * carry, dz = (rootNow.z - this.lastRoot.z) * carry;
    this.lastRoot.copy(rootNow);
    for (let k = 0; k < free.length; k++) { const i = free[k] * 3; x[i] += dx; x[i + 2] += dz; px[i] += dx; px[i + 2] += dz; }
    this.acc = Math.min(this.acc + dt, 4 * CLOTH_DT);
    while (this.acc >= CLOTH_DT) { this.acc -= CLOTH_DT; this.step(CLOTH_DT, caps); }
    // pinned particles follow the skin exactly
    for (let p = 0; p < this.n; p++) if (!inv[p]) { x[p * 3] = T[p * 3]; x[p * 3 + 1] = T[p * 3 + 1]; x[p * 3 + 2] = T[p * 3 + 2]; }
    this.write();
  }

  step(h, caps) {
    const P = this.P, x = this.x, px = this.px, T = this.T, N = this.N, inv = this.inv, maxD = this.maxD, free = this.free;
    const g = Cloth.gravity * P.grav * h * h, damp = P.damp;
    for (let k = 0; k < free.length; k++) {
      const i = free[k] * 3;
      const vx = (x[i] - px[i]) * damp, vy = (x[i + 1] - px[i + 1]) * damp, vz = (x[i + 2] - px[i + 2]) * damp;
      px[i] = x[i]; px[i + 1] = x[i + 1]; px[i + 2] = x[i + 2];
      x[i] += vx; x[i + 1] += vy - g; x[i + 2] += vz;
    }
    for (let p = 0; p < this.n; p++) if (!inv[p]) { const i = p * 3; x[i] = T[i]; x[i + 1] = T[i + 1]; x[i + 2] = T[i + 2]; }
    const E = this.E, ER = this.Erest, B = this.B, BR = this.Brest;
    for (let it = 0; it < P.iters; it++) {
      this.solvePairs(E, ER, P.stretch);
      if (!(it & 1)) this.solvePairs(B, BR, P.bend * 1.6);
      // leash to the skinned target + backstop against the skin surface
      for (let k = 0; k < free.length; k++) {
        const p = free[k], i = p * 3;
        let ox = x[i] - T[i], oy = x[i + 1] - T[i + 1], oz = x[i + 2] - T[i + 2];
        const d = Math.sqrt(ox * ox + oy * oy + oz * oz), md = maxD[p];
        if (d > md) { const s = md / d; ox *= s; oy *= s; oz *= s; }
        const along = ox * N[i] + oy * N[i + 1] + oz * N[i + 2];
        if (along < -P.backstop) { const c = -P.backstop - along; ox += N[i] * c; oy += N[i + 1] * c; oz += N[i + 2] * c; }
        x[i] = T[i] + ox; x[i + 1] = T[i + 1] + oy; x[i + 2] = T[i + 2] + oz;
      }
      if (it === P.iters - 1) this.collide(caps);
    }
    for (let k = 0; k < free.length; k++) { const i = free[k] * 3 + 1; if (x[i] < 0.01) x[i] = 0.01; }
  }

  solvePairs(C, R, k) {
    if (k <= 0) return;
    const x = this.x, inv = this.inv;
    for (let e = 0; e < R.length; e++) {
      const a = C[e * 2] * 3, b = C[e * 2 + 1] * 3, wa = inv[C[e * 2]], wb = inv[C[e * 2 + 1]], ws = wa + wb;
      if (!ws) continue;
      const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < 1e-7) continue;
      const c = (d - R[e]) / d * k / ws;
      x[a] += dx * c * wa; x[a + 1] += dy * c * wa; x[a + 2] += dz * c * wa;
      x[b] -= dx * c * wb; x[b + 1] -= dy * c * wb; x[b + 2] -= dz * c * wb;
    }
  }

  collide(caps) {
    if (!caps) return;
    const x = this.x, free = this.free;
    for (const cp of caps) {
      if (cp.topOnly && !this.isTop) continue;
      if (cp.hairOnly && !this.isHair) continue;
      const ax = cp.a.x, ay = cp.a.y, az = cp.a.z, bx = cp.b.x - ax, by = cp.b.y - ay, bz = cp.b.z - az;
      const r = cp.r + (this.isTop ? cp.topPad || 0 : 0) + (this.isChain ? CHAIN_PAD : 0), bb = bx * bx + by * by + bz * bz || 1e-9, r2 = r * r;
      const minx = Math.min(ax, cp.b.x) - r, maxx = Math.max(ax, cp.b.x) + r;
      const miny = Math.min(ay, cp.b.y) - r, maxy = Math.max(ay, cp.b.y) + r;
      const minz = Math.min(az, cp.b.z) - r, maxz = Math.max(az, cp.b.z) + r;
      const T = this.T;
      for (let k = 0; k < free.length; k++) {
        const i = free[k] * 3, X = x[i], Y = x[i + 1], Z = x[i + 2];
        if (X < minx || X > maxx || Y < miny || Y > maxy || Z < minz || Z > maxz) continue;
        // torso capsules: a particle whose resting spot is itself inside (sleeve at the armpit) is left alone
        if (cp.soft) {
        let tt = ((T[i] - ax) * bx + (T[i + 1] - ay) * by + (T[i + 2] - az) * bz) / bb; tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
        const ex = T[i] - (ax + bx * tt), ey = T[i + 1] - (ay + by * tt), ez = T[i + 2] - (az + bz * tt);
        if (ex * ex + ey * ey + ez * ez < r2) continue;
        }
        let t = ((X - ax) * bx + (Y - ay) * by + (Z - az) * bz) / bb; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = X - (ax + bx * t), qy = Y - (ay + by * t), qz = Z - (az + bz * t), d2 = qx * qx + qy * qy + qz * qz;
        if (d2 < r2 && d2 > 1e-12) { const d = Math.sqrt(d2), s = (r - d) / d; x[i] += qx * s; x[i + 1] += qy * s; x[i + 2] += qz * s; }
      }
    }
  }

  // particles -> render vertices (root-local), smooth normals over the welded topology
  write() {
    const inv = this._inv || (this._inv = new THREE.Matrix4());
    this.root.updateWorldMatrix(true, false);
    inv.copy(this.root.matrixWorld).invert();
    const e = inv.elements, x = this.x, n = this.n, pn = this.pn, tri = this.tri;
    pn.fill(0);
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
      const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2];
      const vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      pn[a] += nx; pn[a + 1] += ny; pn[a + 2] += nz; pn[b] += nx; pn[b + 1] += ny; pn[b + 2] += nz; pn[c] += nx; pn[c + 1] += ny; pn[c + 2] += nz;
    }
    const vp = this.vp, rp = this.rpos, rn = this.rnrm;
    for (let v = 0; v < vp.length; v++) {
      const p = vp[v] * 3, X = x[p], Y = x[p + 1], Z = x[p + 2];
      rp[v * 3] = e[0] * X + e[4] * Y + e[8] * Z + e[12];
      rp[v * 3 + 1] = e[1] * X + e[5] * Y + e[9] * Z + e[13];
      rp[v * 3 + 2] = e[2] * X + e[6] * Y + e[10] * Z + e[14];
      const nx = pn[p], ny = pn[p + 1], nz = pn[p + 2];
      const lx = e[0] * nx + e[4] * ny + e[8] * nz, ly = e[1] * nx + e[5] * ny + e[9] * nz, lz = e[2] * nx + e[6] * ny + e[10] * nz;
      const l = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1;
      rn[v * 3] = lx / l; rn[v * 3 + 1] = ly / l; rn[v * 3 + 2] = lz / l;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
    if (!g.boundingSphere) g.computeBoundingSphere();
  }
}
