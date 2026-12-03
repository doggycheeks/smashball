// ======================= MAP: WIMBLEDON (v2.15.4, procedural) =======================
// A grass championship court in the spirit of the owner's reference photo: striped lawn with worn baselines, dark green
// surround walls, a steep two-tier bowl packed with a summer crowd, a steel-truss roof with a translucent canopy,
// an umpire's chair, player chairs, a royal box at the far end, scoreboards and a clock. No Blender asset: the scene is
// built here once (wimbledonScene), stored as Models.map_wimbledon = {scene} and then handled by buildMapWorld like any
// exported map (Jumbotron_* screens get the live score, userData.crowd seats the animated crowd, colliders from boxes).
// No real logos / sponsor names. Coordinates: three.js (y up, the court runs along z, near player at +z).
const WIM = {wallX:6.75, wallZ:11.45, standX:8.6, standZ:13.3, rows:14, rise:0.42, depth:0.85, rows2:8, period:2.6,
  green:'#173a2a', grass1:'#5f9e48', grass2:'#4f8c3b'};

function wimStripeTex(alphaOnly) {   // one light + one dark mowing band (vertical in the canvas = along v)
  const {c, g, t} = canvasTex(256, 256);
  if (alphaOnly) {   // overlay: transparent light band, dark band = darken
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#8a8a8a'; g.fillRect(0, 128, 256, 128);
    t.colorSpace = THREE.NoColorSpace;
  } else {
    g.fillStyle = WIM.grass1; g.fillRect(0, 0, 256, 128); g.fillStyle = WIM.grass2; g.fillRect(0, 128, 256, 128);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 2600; k++) { g.fillStyle = r() < 0.5 ? 'rgba(20,50,10,0.10)' : 'rgba(200,230,150,0.08)'; g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 2 + r() * 4); }
  }
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function wimWearTex() {   // worn, sandy patches behind the baselines and along the middle
  const {c, g, t} = canvasTex(512, 1024);
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 1024);
  let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const blob = (cx, cy, rx, ry, a, n) => { for (let k = 0; k < n; k++) {
    const x = cx + (r() - 0.5) * rx * 2, y = cy + (r() - 0.5) * ry * 2, rr = 10 + r() * 34;
    const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,' + a + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); } };
  // the overlay covers 2 AW x 2 AL; baselines sit at v = 0.5 +- HL / (2 AL)
  const by = HL / (2 * (HL + 4.0)) * 1024;
  blob(256, 512 - by - 40, 150, 70, 0.55, 90); blob(256, 512 + by + 40, 150, 70, 0.55, 90);   // behind both baselines
  blob(256, 512 - by + 30, 60, 40, 0.3, 25); blob(256, 512 + by - 30, 60, 40, 0.3, 25);
  blob(256, 512, 40, 120, 0.18, 30);                                                             // a little at the net
  t.colorSpace = THREE.NoColorSpace; return t;
}

function wimbledonScene() {
  const root = new THREE.Group(); root.name = 'WimbledonMap';
  const parts = new Map();   // material -> [geometries]
  const M = (name, color, o) => Object.assign(new THREE.MeshStandardMaterial({name, color, roughness:0.85, metalness:0}), o || {});
  const mat = {
    wall:M('WimWall', WIM.green, {roughness:0.7}), panel:M('WimPanel', '#1f4a35', {roughness:0.6}), step:M('WimStep', '#38423d'),
    seat:M('WimSeat', '#1d5a3a', {roughness:0.6}), fascia:M('WimFascia', '#101814', {roughness:0.5}), steel:M('WimCeilingSteel', '#dfe3e6', {roughness:0.35, metalness:0.6}),
    wood:M('WimWood', '#5a3a22', {roughness:0.55}), chair:M('WimChair', '#1c4630', {roughness:0.5}), white:M('WimWhite', '#f2f2ee', {roughness:0.6}),
    frame:M('WimFrame', '#0e1411', {roughness:0.4}), lamp:new THREE.MeshStandardMaterial({name:'WimLamp', color:0xffffff, emissive:0xfff4dc, emissiveIntensity:2.2})
  };
  const box = (m, w, h, d, x, y, z, ry) => {
    const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z);
    if (!parts.has(m)) parts.set(m, []); parts.get(m).push(g); return g;
  };
  const flush = (name, m, group) => {
    const list = parts.get(m); if (!list || !list.length) return;
    const geo = THREE.BufferGeometryUtils ? THREE.BufferGeometryUtils.mergeGeometries(list) : list.reduce((a, b) => mergeSimple(a, b));
    const mesh = new THREE.Mesh(geo, m); mesh.name = name; (group || root).add(mesh); parts.set(m, []);
    return mesh;
  };

  // ---- the lawn: striped, a whole field round the court (the court's own apron + an overlay carry it on)
  const lawnT = wimStripeTex(false), L = 35 * WIM.period;
  lawnT.repeat.set(L / 6, L / WIM.period);
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(L, L), new THREE.MeshStandardMaterial({name:'WimGrass', map:lawnT, roughness:0.95}));
  lawn.rotation.x = -Math.PI / 2; lawn.position.y = -0.02; lawn.name = 'WimGrass'; root.add(lawn);
  // stripes + wear over the court and its apron (darken the dark band / lay a dry tint on worn patches)
  const AWc = HW + 3.0, ALc = HL + 4.0, OL = 2 * ALc;
  const stripeA = wimStripeTex(true), rep = OL / WIM.period; stripeA.repeat.set(1, rep);
  stripeA.offset.y = 0.5 - ((0.5 * rep) % 1);   // same band phase as the lawn (the lawn's centre is mid-band)
  const ov = new THREE.Mesh(new THREE.PlaneGeometry(2 * AWc, OL), new THREE.MeshBasicMaterial({name:'WimGrassStripes', color:0x0c1a08, alphaMap:stripeA,
    transparent:true, opacity:0.55, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
  ov.rotation.x = -Math.PI / 2; ov.position.y = 0.003; ov.name = 'WimGrassStripes'; ov.renderOrder = 1; root.add(ov);
  const wear = new THREE.Mesh(new THREE.PlaneGeometry(2 * AWc, 2 * ALc), new THREE.MeshLambertMaterial({name:'WimGrassWear', color:0xa39a62, alphaMap:wimWearTex(),
    transparent:true, opacity:0.38, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-3}));
  wear.rotation.x = -Math.PI / 2; wear.position.y = 0.004; wear.name = 'WimGrassWear'; wear.renderOrder = 2; root.add(wear);

  // ---- dark green surround walls round the run-back (with lighter panels), the clock, the scoreboards' frames
  const wx = WIM.wallX, wz = WIM.wallZ, wh = 1.05;
  box(mat.wall, 0.25, wh, 2 * wz + 0.25, wx, wh / 2, 0); box(mat.wall, 0.25, wh, 2 * wz + 0.25, -wx, wh / 2, 0);
  box(mat.wall, 2 * wx, wh, 0.25, 0, wh / 2, wz); box(mat.wall, 2 * wx, wh, 0.25, 0, wh / 2, -wz);
  for (const sz of [1, -1]) for (const px of [-3.2, 3.2]) box(mat.panel, 2.4, 0.55, 0.04, px, 0.6, sz * (wz - 0.14));
  const flushWalls = new THREE.Group(); flushWalls.name = 'WimWalls'; root.add(flushWalls);
  flush('WimSurroundWall', mat.wall, flushWalls); flush('WimSurroundPanel', mat.panel, flushWalls);

  // ---- the bowl: lower tier (14 rows) from a green parapet, a dark fascia, an upper tier (8 rows) set back
  const seats = [];
  const tier = (rows, d0, y0, rise, depth, spacing, skipBox) => {
    for (let side = 0; side < 4; side++) {
      const longSide = side < 2, sgn = side % 2 === 0 ? 1 : -1;
      const dist = longSide ? WIM.standX + d0 : WIM.standZ + d0;
      const span = longSide ? 2 * (WIM.standZ + d0 + rows * depth) : 2 * (WIM.standX + d0);
      for (let r = 0; r < rows; r++) {
        const d = dist + r * depth, y = y0 + r * rise;
        if (longSide) {
          box(mat.step, depth, y, span, sgn * (d + depth / 2), y / 2, 0);
          box(mat.seat, 0.34, 0.12, span, sgn * (d + 0.32), y + 0.06, 0);
          for (let k = 0; k < Math.floor(span / spacing); k++) {
            const sz = -span / 2 + 0.3 + k * spacing;
            if (skipBox && skipBox(sgn * (d + 0.3), sz, r)) continue;
            seats.push([+(sgn * (d + 0.3)).toFixed(3), +(-sz).toFixed(3), +(y + 0.1).toFixed(3)]);   // Blender (x, -z, y) for buildCrowd
          }
        } else {
          box(mat.step, span, y, depth, 0, y / 2, sgn * (d + depth / 2));
          box(mat.seat, span, 0.12, 0.34, 0, y + 0.06, sgn * (d + 0.32));
          for (let k = 0; k < Math.floor(span / spacing); k++) {
            const sx = -span / 2 + 0.3 + k * spacing;
            if (skipBox && skipBox(sx, sgn * (d + 0.3), r)) continue;
            seats.push([+sx.toFixed(3), +(-(sgn * (d + 0.3))).toFixed(3), +(y + 0.1).toFixed(3)]);
          }
        }
      }
    }
  };
  const royal = (x, z, r) => z < 0 && Math.abs(x) < 4.2 && r >= 3 && r <= 8;   // the royal box (far end) has its own seats
  const y1 = 1.35, rows = WIM.rows, rise = WIM.rise, depth = WIM.depth;
  tier(rows, 0, y1, rise, depth, 0.56, royal);
  // parapet in front of the lower tier (dark green), with a lighter band at the top
  for (const sgn of [1, -1]) {
    box(mat.wall, 0.3, y1, 2 * (WIM.standZ + rows * depth), sgn * (WIM.standX - 0.15), y1 / 2, 0);
    box(mat.wall, 2 * WIM.standX, y1, 0.3, 0, y1 / 2, sgn * (WIM.standZ - 0.15));
  }
  const yTop = y1 + rows * rise, dTop = rows * depth;
  // dark fascia (the face of the upper level) and the upper tier behind it
  const fasH = 2.4;
  for (const sgn of [1, -1]) {
    box(mat.fascia, 0.4, yTop + fasH, 2 * (WIM.standZ + dTop + 1.2), sgn * (WIM.standX + dTop + 0.2), (yTop + fasH) / 2, 0);
    box(mat.fascia, 2 * (WIM.standX + dTop + 0.4), yTop + fasH, 0.4, 0, (yTop + fasH) / 2, sgn * (WIM.standZ + dTop + 0.2));
  }
  tier(WIM.rows2, dTop + 1.2, yTop + fasH, 0.5, 0.9, 0.62);
  const yUp = yTop + fasH + WIM.rows2 * 0.5, dUp = dTop + 1.2 + WIM.rows2 * 0.9;
  for (const sgn of [1, -1]) {   // back walls at the top
    box(mat.fascia, 0.5, 4, 2 * (WIM.standZ + dUp + 1), sgn * (WIM.standX + dUp + 0.3), yUp + 2, 0);
    box(mat.fascia, 2 * (WIM.standX + dUp + 1), 4, 0.5, 0, yUp + 2, sgn * (WIM.standZ + dUp + 0.3));
  }
  // royal box: wooden frame + green cushioned seats, far end centre
  const rz0 = -(WIM.standZ + 3 * depth), rz1 = -(WIM.standZ + 9 * depth);
  box(mat.wood, 8.6, 0.25, 0.2, 0, y1 + 3 * rise + 0.5, rz0 + 0.1);
  for (const x of [-4.3, 4.3]) box(mat.wood, 0.2, 6 * rise + 1.2, 6 * depth, x, y1 + 5.5 * rise, (rz0 + rz1) / 2);
  box(mat.wood, 8.8, 0.3, 6 * depth, 0, y1 + 9 * rise + 1.0, (rz0 + rz1) / 2);   // canopy over it
  for (let r = 3; r <= 8; r++) for (let k = 0; k < 13; k++) {
    const x = -3.6 + k * 0.6, z = -(WIM.standZ + r * depth + 0.3), y = y1 + r * rise;
    box(mat.chair, 0.46, 0.14, 0.42, x, y + 0.2, z);
    seats.push([+x.toFixed(3), +(-z).toFixed(3), +(y + 0.12).toFixed(3)]);
  }
  const stands = new THREE.Group(); stands.name = 'WimStands'; root.add(stands);
  flush('WimStandSteps', mat.step, stands); flush('WimSeats', mat.seat, stands); flush('WimParapet', mat.wall, stands);
  flush('WimFascia', mat.fascia, stands); flush('WimRoyalWood', mat.wood, stands); flush('WimRoyalSeats', mat.chair, stands);
  const crowdHolder = new THREE.Object3D(); crowdHolder.name = 'WimCrowdData';
  crowdHolder.userData.crowd = JSON.stringify(seats);
  crowdHolder.userData.crowdPalette = JSON.stringify([0xffffff, 0xf6f1e7, 0xe9e3d3, 0xa9c2e2, 0x1e3a5f, 0xdcb7b7, 0xc6d9be, 0x2b2b2b, 0xf1d9a6, 0x6f93bc, 0xffffff, 0xf3e9da]);
  root.add(crowdHolder);

  // ---- scoreboards (live score) in dark green frames, both ends on the fascia; a clock on the far parapet
  for (const sgn of [-1, 1]) {
    const z = sgn * (WIM.standZ + dTop - 0.05), y = yTop + fasH / 2 + 0.1;
    box(mat.frame, 5.4, 2.3, 0.15, sgn < 0 ? -9 : 9, y, z);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 2.0), new THREE.MeshBasicMaterial({name:'Jumbotron'}));
    scr.name = 'Jumbotron_' + (sgn < 0 ? 0 : 1); scr.position.set(sgn < 0 ? -9 : 9, y, z - sgn * 0.09); root.add(scr);
  }
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshStandardMaterial({name:'WimClockFace', color:0xf4f1e8, roughness:0.4}));
  const cz = -(WIM.standZ - 0.37), cy = 0.8;
  clock.position.set(0, cy, cz); clock.name = 'WimClock'; root.add(clock);
  box(mat.frame, 0.035, 0.32, 0.015, 0, cy + 0.12, cz + 0.012); box(mat.frame, 0.24, 0.035, 0.015, 0.1, cy, cz + 0.012);   // hands
  box(mat.wood, 1.0, 1.0, 0.06, 0, cy, -(WIM.standZ - 0.33));

  // ---- umpire's chair (dark green, by the net) and the players' chairs with towels across the court
  const ux = HW + 2.0;
  for (const dx of [-0.32, 0.32]) for (const dz of [-0.32, 0.32]) box(mat.chair, 0.08, 2.0, 0.08, ux + dx, 1.0, dz);
  box(mat.chair, 0.8, 0.08, 0.8, ux, 2.0, 0); box(mat.chair, 0.7, 0.1, 0.6, ux, 2.25, 0);
  box(mat.chair, 0.1, 0.75, 0.6, ux + 0.33, 2.6, 0); box(mat.chair, 0.6, 0.35, 0.08, ux, 2.42, -0.3); box(mat.chair, 0.6, 0.35, 0.08, ux, 2.42, 0.3);
  for (let k = 0; k < 6; k++) box(mat.chair, 0.06, 0.05, 0.55, ux - 0.42, 0.25 + k * 0.32, 0);
  box(mat.chair, 0.06, 2.0, 0.06, ux - 0.42, 1.0, -0.27); box(mat.chair, 0.06, 2.0, 0.06, ux - 0.42, 1.0, 0.27);
  for (const z of [-1.4, 1.4]) {
    const cx = -(HW + 2.15);
    box(mat.chair, 0.55, 0.08, 0.55, cx, 0.48, z); box(mat.chair, 0.08, 0.6, 0.55, cx - 0.26, 0.78, z);
    for (const dx of [-0.22, 0.22]) for (const dz of [-0.22, 0.22]) box(mat.chair, 0.05, 0.48, 0.05, cx + dx, 0.24, z + dz);
    box(mat.white, 0.5, 0.05, 0.4, cx + 0.02, 0.55, z);   // towel
  }
  box(mat.chair, 0.55, 0.55, 0.9, -(HW + 2.15), 0.28, 0);   // drinks cooler
  const furniture = new THREE.Group(); furniture.name = 'WimFurniture'; root.add(furniture);
  flush('UmpireChair', mat.chair, furniture); flush('WimTowels', mat.white, furniture); flush('WimFrames', mat.frame, furniture); flush('WimClockWood', mat.wood, furniture);

  // ---- roof: white steel trusses across the bowl and a translucent canopy (no shadow: the light comes through it)
  const RX = WIM.standX + dUp + 1.5, RZ = WIM.standZ + dUp + 1.5, yR = yUp + 7.5;
  for (let z = -RZ; z <= RZ + 0.01; z += 4.4) {
    box(mat.steel, 2 * RX, 0.32, 0.32, 0, yR, z); box(mat.steel, 2 * RX, 0.22, 0.22, 0, yR - 1.4, z);
    for (let x = -RX + 1; x < RX; x += 2.2) box(mat.steel, 0.12, 1.65, 0.12, x, yR - 0.7, z, 0);
  }
  for (const sx of [-1, 1]) box(mat.steel, 0.5, 0.5, 2 * RZ, sx * RX, yR, 0);
  for (const sz of [-1, 1]) box(mat.steel, 2 * RX, 0.5, 0.5, 0, yR, sz * RZ);
  for (let z = -RZ + 2.2; z < RZ; z += 4.4) for (let x = -RX + 3; x < RX; x += 6) box(mat.lamp, 0.5, 0.12, 0.5, x, yR - 1.55, z);
  // vertical posts from the upper back walls to the roof ring
  for (const sx of [-1, 1]) for (let z = -RZ; z <= RZ + 0.01; z += 8.8) box(mat.steel, 0.4, yR - yUp, 0.4, sx * RX, (yR + yUp) / 2, z);
  const roof = new THREE.Group(); roof.name = 'WimCeiling'; root.add(roof);
  flush('WimCeilingTruss', mat.steel, roof); flush('WimCeilingLamps', mat.lamp, roof);
  const canopy = new THREE.Mesh(new THREE.PlaneGeometry(2 * RX, 2 * RZ), new THREE.MeshBasicMaterial({name:'WimCeilingGlass', color:0xe9eff3, side:THREE.DoubleSide}));
  canopy.rotation.x = Math.PI / 2; canopy.position.y = yR + 0.3; canopy.name = 'WimCeilingGlass'; roof.add(canopy);

  root.traverse(o => { if (o.isMesh) o.geometry.computeBoundingSphere(); });
  return root;
}
