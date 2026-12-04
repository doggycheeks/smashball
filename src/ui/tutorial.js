// ======================= TUTORIAL: interactive practice with a ball machine =======================
// A practice court with a ball machine on the far side. Each step teaches one thing and waits until
// you've done it a few times: move, time the swing, aim, serve, the two-bounce rule, dinks, volleys,
// power drives and curve shots. The machine aims every ball at wherever you are standing.
const TUT = {on:false, step:0, count:0, attempt:null, wait:0, ringI:0, zoneSide:0, machine:null, zone:null, ring:null, msgT:0, free:null};

// Ball-machine feed kinds: where the ball should meet you and how it travels
//   ground: bounces in front of you, reaches you at waist height
//   high:   a high, slow bounce that sits up at chest height (perfect to drive)
//   dink:   soft, from the far kitchen, lands in your kitchen and stays low
//   volley: doesn't bounce before it reaches you (chest height)
const FEEDS = {
  ground:{fromZ:-(HL + 0.2), meet:0.85 * BODY_S, nb:1, land:[1.8, 3.6], T:[0.95, 1.35], spin:20},
  deep:  {fromZ:-(HL + 0.2), meet:0.8 * BODY_S, nb:1, land:[2.4, 4.2], T:[1.05, 1.45], spin:15},
  high:  {fromZ:-(HL + 0.2), meet:1.35 * BODY_S, nb:1, land:[1.2, 2.8], T:[1.45, 2.0], spin:5},
  dink:  {fromZ:-(KITCHEN + 0.5), meet:0.42, nb:1, land:[0.7, 1.5], T:[0.9, 1.25], spin:-10},
  volley:{fromZ:-(KITCHEN + 1.6), meet:1.05 * BODY_S, nb:0, land:[-3.2, -1.6], T:[0.75, 1.1], spin:10}
};

const TUT_STEPS = [
  {id:'move', title:'Move around', need:3, text:'Use <kbd>W A S D</kbd> or the <kbd>arrow keys</kbd> to run. Step into each <b>glowing ring</b>. (In rallies, once you get <b>close</b> to the ball your player is pulled onto the right spot.)'},
  {id:'hit', title:'Hit the ball', need:3, feed:'ground', pos:{x:0, z:HL - 0.8},
    text:'The machine sends you a ball. Move toward it; when you are close, your player <b>slides into position by themselves</b>. Then the hit: <b>hold</b> <kbd>Space</kbd> (or the mouse button) to charge, and <b>let go just before the ball reaches you</b>. A short tap is a soft shot, a full charge (the bar under you) hits hard. Get 3 back over the net.'},
  {id:'aim', title:'Aim your shot', need:3, feed:'ground', zone:'deep', pos:{x:0, z:HL - 0.8},
    text:'Move the <b>mouse</b>: the yellow ring on the far court is where your shot goes. Put the ring inside the <b>highlighted box</b> and land 3 shots there.'},
  {id:'serve', title:'Serve', need:2, serve:true,
    text:'Serves are <b>underhand</b> and go <b>diagonally</b>, past the kitchen, into the highlighted box. Aim the ring into the box, then <b>hold</b> to fill the serve bar on the side and <b>let go in the green</b> zone (a little above the middle). Land 2 serves.'},
  {id:'return', title:'The two-bounce rule', need:2, feed:'deep', shots:2, pos:{x:0.6, z:HL - 0.2},
    text:'The serve and the return of serve must <b>bounce before they are hit</b>. Pretend this ball is a serve: <b>let it bounce</b>, then return it. Do it twice.'},
  {id:'dink', title:'Dinks at the kitchen', need:3, feed:'dink', zone:'kitchen', pos:{x:0.3, z:KITCHEN + 0.35},
    text:'The <b>kitchen</b> is the zone next to the net. Near the net, aim the ring <b>inside their kitchen</b>: you play a soft <b>dink</b> that drops low over the net and is hard to attack. Land 3 dinks in the box.'},
  {id:'volley', title:'Volleys', need:2, feed:'volley', pos:{x:0.3, z:KITCHEN + 0.35},
    text:'A <b>volley</b> is hitting the ball <b>before it bounces</b>. You may volley, but <b>never with your feet in the kitchen</b> (or touching its line). Stay behind the line and volley 2 balls back in.'},
  {id:'power', title:'Power drive', need:2, feed:'high', pos:{x:0, z:HL - 1.6},
    text:'When a ball <b>sits up high</b>, punish it! Hold <kbd>Shift</kbd> (or use <b>right-click</b>) as you swing for a <b>POWER</b> drive: fast and flat, but the timing window is tighter. Land 2 drives in.'},
  {id:'curve', title:'Curve shots', need:2, feed:'ground', pos:{x:0, z:HL - 0.8},
    text:'Hold <kbd>Q</kbd> to <b>curve left</b> or <kbd>E</kbd> to <b>curve right</b> while you swing. Sidespin bends the ball through the air and makes it kick on the bounce. Land 2 curve shots in.'},
  {id:'scoring', title:'Score calls', need:3, quiz:true,
    text:'Before every serve the server <b>calls the score</b>: their own score first, then the other side\'s, and in doubles the <b>server number</b> (1 or 2). In singles you serve from the <b>right</b> court when your score is even and the <b>left</b> when it\'s odd. Answer 3 questions.'},
  {id:'done', title:'You\'re ready!', need:0,
    text:'That\'s everything: move, time, aim, serve, let the return bounce, dink at the kitchen, volley from behind the line, and attack high balls with power or curve. Good luck against the AI!'}
];

// ---------------------------------------------------------------- scene helpers
function tutBuildProps() {
  if (TUT.machine) return;
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({color:0x2a3240, roughness:0.55, metalness:0.3});
  const accent = new THREE.MeshStandardMaterial({color:0xf4c542, roughness:0.4, metalness:0.1});
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.45), dark); body.position.y = 0.45; g.add(body);
  const legGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.25, 8);
  for (const [x, z] of [[-0.22, -0.17], [0.22, -0.17], [-0.22, 0.17], [0.22, 0.17]]) { const l = new THREE.Mesh(legGeo, dark); l.position.set(x, 0.12, z); g.add(l); }
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.18, 0.3, 16, 1, true), accent); hopper.position.y = 0.85; g.add(hopper);
  hopper.material.side = THREE.DoubleSide;
  const ballGeo = new THREE.SphereGeometry(BALL_R, 12, 8), ballMat = new THREE.MeshStandardMaterial({color:new THREE.Color(S.ballColor || '#f4d35e'), roughness:0.6});
  for (let i = 0; i < 14; i++) { const b = new THREE.Mesh(ballGeo, ballMat); const a = i * 2.4, r = 0.06 + (i % 4) * 0.04; b.position.set(Math.cos(a) * r, 0.86 + (i % 3) * 0.04, Math.sin(a) * r); g.add(b); }
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.4, 14), dark); tube.rotation.x = Math.PI / 2; tube.position.set(0, 0.62, 0.3); g.add(tube);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  TUT.machine = g;
  TUT.zone = new THREE.Mesh(new THREE.BoxGeometry(1, 0.004, 1), new THREE.MeshBasicMaterial({color:0x5ee08a, transparent:true, opacity:0.38, depthWrite:false}));
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), new THREE.LineBasicMaterial({color:0xb6ffcb}));
  edge.position.y = 0.004; TUT.zone.add(edge);
  TUT.ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 40), new THREE.MeshBasicMaterial({color:0x5ee08a, transparent:true, opacity:0.9}));
  TUT.ring.rotation.x = Math.PI / 2;
}
function tutShowProps(on) {
  tutBuildProps();
  for (const o of [TUT.machine, TUT.zone, TUT.ring]) { if (on) scene.add(o); else scene.remove(o); }
  TUT.zone.visible = TUT.ring.visible = false;
}
function tutSetZone(kind) {
  const z = TUT.zone;
  if (!kind) { z.visible = false; TUT.zoneRect = null; return; }
  let r;
  if (kind === 'deep') r = TUT.zoneSide ? {x0:0.3, x1:HW, z0:-HL, z1:-(KITCHEN + 2.0)} : {x0:-HW, x1:-0.3, z0:-HL, z1:-(KITCHEN + 2.0)};
  else if (kind === 'kitchen') r = {x0:-HW, x1:HW, z0:-KITCHEN, z1:-0.15};
  else if (kind === 'serve') r = null;
  if (!r) { z.visible = false; TUT.zoneRect = null; return; }
  TUT.zoneRect = r;
  z.scale.set(r.x1 - r.x0, 1, r.z1 - r.z0); z.position.set((r.x0 + r.x1) / 2, 0.012, (r.z0 + r.z1) / 2); z.visible = true;
}
const tutInZone = (x, z) => !TUT.zoneRect || (x >= TUT.zoneRect.x0 - CONTACT_R && x <= TUT.zoneRect.x1 + CONTACT_R && z >= TUT.zoneRect.z0 - CONTACT_R && z <= TUT.zoneRect.z1 + CONTACT_R);

// ---------------------------------------------------------------- ball machine
// Find a feed whose ball meets the player at the wanted height on their forehand side.
function tutFeed(kind) {
  const F = FEEDS[kind], a = Sim.players[0], r = rightOf(a);
  const meetX = clamp(a.pos.x + r.x * 0.72 * BODY_S, -HW + 0.3, HW - 0.3), meetZ = a.pos.z - 0.12;
  const from = V3(clamp(meetX * 0.4, -HW + 0.5, HW - 0.5), 0.95, F.fromZ);
  TUT.machine.position.set(from.x, 0, from.z - 0.25); TUT.machine.rotation.y = Math.atan2(meetX - from.x, meetZ - from.z);
  let best = null, bc = 1e9;
  for (let i = 0; i <= 5; i++) for (let j = 0; j <= 3; j++) {
    const d = lerp(F.land[0], F.land[1], i / 5), T = lerp(F.T[0], F.T[1], j / 3);
    const tz = clamp(meetZ - d, 0.25, HL - 0.25);
    const tgt = {x:from.x + (meetX - from.x) * (tz - from.z) / (meetZ - from.z), z:tz};
    const fdir = vnorm(V3(tgt.x - from.x, 0, tgt.z - from.z)), spin = vscale(V3(fdir.z, 0, -fdir.x), F.spin);
    const sol = solveShot(from, tgt, T, spin, 0.25);
    if (sol.err > 0.1) continue;
    const b = makeBall(); b.p = vcopy(from); b.v = vcopy(sol.v); b.w = vcopy(sol.w);
    const pred = predictPath(b, 3.5, 1 / 240, 2);
    let h = null;   // height + bounce count where the ball crosses the player's depth
    for (let k = 1; k < pred.pts.length; k++) { const p0 = pred.pts[k - 1], p1 = pred.pts[k]; if (p0.z < meetZ && p1.z >= meetZ) { h = {y:p1.y, nb:p1.nb}; break; } }
    if (!h || h.nb !== F.nb || pred.net) continue;
    const c = Math.abs(h.y - F.meet);
    if (c < bc) { bc = c; best = sol; }
  }
  if (!best) best = solveShot(from, {x:meetX, z:clamp(meetZ - 2.5, 0.3, HL - 0.3)}, 1.1, V3(), 0.25);
  const ball = Sim.ball;
  ball.p = from; ball.v = vcopy(best.v); ball.w = vcopy(best.w); ball.rolling = false; ball.active = true; ball.hitCd = 0; ball.netCd = 0;
  Sim.prevBall = cloneBall(ball);
  Object.assign(Match, {state:'rally', lastHitter:1, shots:TUT.free ? 3 : TUT_STEPS[TUT.step].shots || 3, bounces:0, sinceHit:0, lastCall:null});
  for (const p of Sim.players) { p.swing = null; p.frozen = false; p.volleyT = 0; }
  TUT.attempt = {kind, swung:false, hit:null, resolved:false};
}

// ---------------------------------------------------------------- flow
function tutorialStart() {
  TUT.on = true; TUT.step = 0; TUT.count = 0; TUT.ringI = 0;
  if (TUT.free) { tutShowProps(true); if (Visual.rigs[1]) Visual.rigs[1].root.visible = false; if (Visual.paddles[1]) Visual.paddles[1].visible = false;
    $('hud').classList.add('tut'); $('hint').style.opacity = 0; HUD.hintT = 0; $('tutPanel').classList.add('on'); return freeEnter(); }
  tutShowProps(true);
  if (Visual.rigs[1]) Visual.rigs[1].root.visible = false;
  if (Visual.paddles[1]) Visual.paddles[1].visible = false;
  $('hud').classList.add('tut'); $('hint').style.opacity = 0; HUD.hintT = 0;
  $('tutPanel').classList.add('on');
  tutEnterStep(0);
}
function tutorialStop() {
  if (!TUT.on) return;
  TUT.on = false; TUT.free = null; tutShowProps(false); if (typeof targetStop === 'function') targetStop(); $('tutPanel').classList.remove('tgtSide');
  if (Visual.rigs[1]) Visual.rigs[1].root.visible = true;
  if (Visual.paddles[1]) Visual.paddles[1].visible = true;
  $('hud').classList.remove('tut'); $('tutPanel').classList.remove('on');
}
function tutEnterStep(i) {
  TUT.step = i; TUT.count = 0; TUT.attempt = null; TUT.wait = 0.9; TUT.zoneSide = 0;
  const st = TUT_STEPS[i], a = Sim.players[0];
  if (st.pos) { a.pos = {...st.pos}; a.prev = {...st.pos}; a.vel = {x:0, z:0}; a.dive = null; }
  Sim.ball.active = false; Sim.ball.p = V3(0, -1, -HL); Sim.ball.v = V3(); a.swing = null; a.frozen = false;
  Match.state = 'drill';
  tutSetZone(st.zone || null);
  TUT.ring.visible = st.id === 'move';
  if (st.id === 'move') tutPlaceRing();
  TUT.machine.visible = !!st.feed;
  if (st.feed) { const F = FEEDS[st.feed]; TUT.machine.position.set(0, 0, F.fromZ - 0.25); TUT.machine.rotation.y = 0; }
  if (st.serve) { Match.score = [0, 0]; Match.server = 0; Match.serverIdx = 0; setupServe(); }
  if (st.id === 'done') { try { S.tutDone = true; save(); } catch (e) {} }
  tutRender('');
  if (st.quiz) quizNext();
}
// v2.2 the score-call quiz (lesson 'scoring')
function quizNext() {
  const r = n => Math.floor(Math.random() * n), A = r(11), B = r(11), kind = r(4);
  let q, opts, ok;
  if (kind === 0) { q = 'Singles: you\'re serving and your score is <b>' + A + '</b>. Which court do you serve from?'; opts = ['Right', 'Left']; ok = A % 2 === 0 ? 'Right' : 'Left'; }
  else if (kind === 1) { q = 'Singles: you have <b>' + A + '</b>, they have <b>' + B + '</b>, and you\'re serving. What do you call?'; opts = [A + '-' + B, B + '-' + A, A + '-' + B + '-1']; ok = A + '-' + B; }
  else if (kind === 2) { const n = 1 + r(2); q = 'Doubles: your team has <b>' + A + '</b>, they have <b>' + B + '</b>, and you\'re the <b>' + (n === 1 ? 'first' : 'second') + '</b> server. What do you call?';
    opts = [A + '-' + B + '-' + n, B + '-' + A + '-' + n, A + '-' + B + '-' + (3 - n)]; ok = A + '-' + B + '-' + n; }
  else { q = 'Doubles: what is the call for the very first serve of a game?'; opts = ['0-0-2', '0-0-1', '0-0']; ok = '0-0-2'; }
  opts.sort(() => Math.random() - 0.5);
  $('tutFb').innerHTML = '<div class="quizQ">' + q + '</div><div class="row quizA">' + opts.map(o => '<button class="btn small" data-a="' + o + '">' + o + '</button>').join('') + '</div>';
  for (const b of $('tutFb').querySelectorAll('button')) b.onclick = () => {
    if (b.dataset.a === ok) { tutSuccess('Right: ' + ok + '.'); if (TUT.count < TUT_STEPS[TUT.step].need) setTimeout(quizNext, 900); }
    else { tutFail('Not quite: it\'s ' + ok + '.'); setTimeout(quizNext, 1400); }
  };
}

// ---------------------------------------------------------------- v2.2 free practice (the ball machine, no lessons)
const FREE_FEEDS = [['target', 'Targets'], ['mixed', 'Mixed'], ['ground', 'Groundstrokes'], ['dink', 'Dinks'], ['volley', 'Volleys'], ['high', 'High balls'], ['serve', 'Serves']];
function practiceFree(kind) { TUT.free = {kind:kind || 'mixed', hits:0, ins:0, perfect:0}; startMatch('tutorial'); }
function freeEnter() {
  const F = TUT.free, a = Sim.players[0];
  a.pos = {x:0, z:HL - 0.8}; a.prev = {...a.pos}; a.vel = {x:0, z:0}; a.dive = null; a.swing = null; a.frozen = false;
  Sim.ball.active = false; Sim.ball.p = V3(0, -1, -HL); Sim.ball.v = V3();
  Match.state = 'drill'; TUT.wait = 0.8; TUT.attempt = null;
  tutSetZone(null); TUT.ring.visible = false; TUT.machine.visible = F.kind !== 'serve';
  if (F.kind === 'serve') { Match.score = [0, 0]; Match.server = 0; Match.serverIdx = 0; setupServe(); }
  if (F.kind === 'target') targetStart(); else targetStop();   // (v2.18 Target Practice, src/ui/modes.js)
  freeRender();
}
function freeRender() {
  const F = TUT.free;
  $('tutPanel').classList.toggle('tgtSide', F.kind === 'target');   // (v2.18 out of the way of the targets)
  $('tutStep').textContent = F.kind === 'target' ? 'Game mode' : 'Free practice'; $('tutTitle').textContent = F.kind === 'target' ? 'Target Practice' : 'Ball machine';
  $('tutText').innerHTML = '<div class="row quizA">' + FREE_FEEDS.map(([k, l]) => '<button class="btn small' + (k === F.kind ? ' primary' : '') + '" data-f="' + k + '">' + l + '</button>').join('') + '</div>' +
    (F.kind === 'target' ? '<div style="margin-top:8px">' + targetPanel() + '</div>' : '<div style="margin-top:8px">' + (F.kind === 'serve' ? 'Serves in: <b>' + F.ins + '</b>' : 'Hits: <b>' + F.hits + '</b> · in: <b>' + F.ins + '</b> · sweet spot: <b>' + F.perfect + '</b>') + '</div>');
  for (const b of $('tutText').querySelectorAll('button[data-f]')) b.onclick = () => { F.kind = b.dataset.f; F.hits = F.ins = F.perfect = 0; freeEnter(); };
  if ($('tgtAgain')) $('tgtAgain').onclick = () => freeEnter();
  $('tutDots').innerHTML = ''; $('tutSkip').style.display = 'none'; $('tutPlay').style.display = 'none';
  $('tutExit').textContent = 'Exit practice';
}
const RING_SPOTS = [{x:-1.6, z:HL - 1.0}, {x:1.8, z:KITCHEN + 1.6}, {x:-0.6, z:KITCHEN + 0.5}];
function tutPlaceRing() { const p = RING_SPOTS[TUT.ringI % RING_SPOTS.length]; TUT.ring.position.set(p.x, 0.03, p.z); }

function tutSuccess(text) {
  TUT.count++; sndPlay('point_win', {gain:0.22});
  const st = TUT_STEPS[TUT.step];
  if (st.zone === 'deep') { TUT.zoneSide = 1 - TUT.zoneSide; tutSetZone('deep'); }
  if (TUT.count >= st.need) {
    tutRender('<span class="good">' + (text || 'Nice!') + ' Step complete!</span>');
    TUT.advance = 1.4;
  } else tutRender('<span class="good">' + (text || 'Nice!') + '</span>');
}
function tutFail(text) { tutRender('<span class="bad">' + text + '</span>'); }

function tutRender(feedback) {
  const st = TUT_STEPS[TUT.step];
  $('tutStep').textContent = st.id === 'done' ? 'Tutorial complete' : 'Step ' + (TUT.step + 1) + ' of ' + (TUT_STEPS.length - 1);
  $('tutTitle').textContent = st.title;
  $('tutText').innerHTML = st.text;
  $('tutDots').innerHTML = st.need ? Array.from({length:st.need}, (_, i) => '<span class="' + (i < TUT.count ? 'on' : '') + '"></span>').join('') : '';
  if (feedback != null) $('tutFb').innerHTML = feedback;
  $('tutSkip').style.display = st.id === 'done' ? 'none' : '';
  $('tutPlay').style.display = st.id === 'done' ? '' : 'none';
  $('tutExit').textContent = 'Exit tutorial';
}

// called every frame while the tutorial runs
function tutorialUpdate(dt) {
  if (!TUT.on || Game.paused) return;
  if (TUT.free) {   // v2.2 free practice: keep feeding (or serving)
    if (TUT.free.kind === 'serve') { if (Match.state === 'drill') setupServe(); return; }
    if (TUT.free.kind === 'target') { targetUpdate(dt); if (TGT.over) return; }
    if (Match.state === 'drill' && (TUT.wait -= dt) <= 0) {
      const k = TUT.free.kind === 'target' ? ['ground', 'deep', 'high', 'dink', 'ground'][Math.floor(Math.random() * 5)] : TUT.free.kind === 'mixed' ? ['ground', 'deep', 'high', 'dink', 'volley'][Math.floor(Math.random() * 5)] : TUT.free.kind;
      TUT.machine.visible = true; tutFeed(k); TUT.wait = 0.6;
    }
    return;
  }
  const st = TUT_STEPS[TUT.step], a = Sim.players[0];
  if (TUT.advance > 0 && (TUT.advance -= dt) <= 0) { TUT.advance = 0; if (TUT.step < TUT_STEPS.length - 1) tutEnterStep(TUT.step + 1); return; }
  if (TUT.advance > 0) return;
  if (st.id === 'move') {
    TUT.ring.material.opacity = 0.6 + 0.3 * Math.sin(performance.now() / 180);
    if (Math.hypot(a.pos.x - TUT.ring.position.x, a.pos.z - TUT.ring.position.z) < 0.45) {
      TUT.ringI++; tutSuccess(TUT.ringI < 3 ? 'Got it! Next ring.' : 'Great footwork!');
      if (TUT.ringI < 3) tutPlaceRing(); else TUT.ring.visible = false;
    }
    return;
  }
  if (TUT.zone.visible) TUT.zone.material.opacity = 0.3 + 0.12 * Math.sin(performance.now() / 260);
  if (st.feed && Match.state === 'drill') {
    if ((TUT.wait -= dt) <= 0) { tutFeed(st.feed); TUT.wait = 0.7; }
  }
  if (st.serve && Match.state === 'drill') setupServe();   // the game's own serve-box highlight shows the target
}
function tutorialOnSwing(side) { if (TUT.on && TUT.attempt && side === 0) TUT.attempt.swung = true; }

// sim events while the tutorial runs (instead of the match HUD messages)
function tutorialEvent(e) {
  if (!TUT.on || TUT.advance > 0) return;
  if (TUT.free) {
    const F = TUT.free;
    if (e.type === 'hit' && e.side === 0) { F.hits++; if (!(e.info || {}).edge && (e.info || {}).sweet >= 0.85 && (e.info || {}).qT >= 0.9) F.perfect++; freeRender(); }
    else if (e.type === 'in' && Match.lastHitter === 0) { F.ins++; if (F.kind === 'target') targetOnIn(e.call); freeRender(); }
    else if (e.type === 'rallyEnd' && F.kind === 'target' && Match.lastHitter === 0 && e.winner !== 0) targetOnMiss();
    else if (e.type === 'drillReady') TUT.wait = Math.max(TUT.wait, 0.4);
    return;
  }
  const st = TUT_STEPS[TUT.step], at = TUT.attempt;
  if (e.type === 'hit' && e.side === 0 && at) { at.hit = e.info || {}; at.legal = e.legal; }
  else if (e.type === 'ball' && e.e.type === 'bounce' && at && !at.hit && e.e.z > 0) at.bounced = true;
  else if (e.type === 'in' && e.call && Match.lastHitter === 0 && (at || st.serve) && !(at && at.resolved)) {
    const c = e.call;
    if (st.serve) { tutSuccess('In! Good serve.'); return; }
    at.resolved = true;
    const h = at.hit || {};
    if (st.id === 'power' && !h.drive) return tutFail('In, but that was a normal shot: hold <kbd>Shift</kbd> or right-click for POWER.');
    if (st.id === 'curve' && !h.curve) return tutFail('In, but no curve: hold <kbd>Q</kbd> or <kbd>E</kbd> as you swing.');
    if (st.id === 'volley' && at.bounced) return tutFail('In, but it bounced first. Volley it <b>out of the air</b>: swing earlier, before it lands.');
    if (st.zone && !tutInZone(c.x, c.z)) return tutFail(st.zone === 'kitchen' ? 'In, but not in the kitchen. Aim the ring closer to the net for a dink.' : 'In, but outside the box. Move the ring into the green box.');
    tutSuccess(st.id === 'power' ? 'Boom! ' + Math.round((h.power || 0) * 100) + '% power.' : st.id === 'curve' ? (h.curve < 0 ? 'Curved left!' : 'Curved right!') : st.id === 'dink' ? 'Lovely dink!' : st.id === 'volley' ? 'Clean volley!' : 'Nice shot!');
  } else if (e.type === 'rallyEnd') {
    if (st.serve) { if (e.winner !== 0) tutFail(e.reason === 'MISSED SERVE' ? 'Missed: hold, then let go in the green - the swing meets the dropped ball by itself.' : (e.sub || e.reason) + '. Aim the ring into the diagonal box past the kitchen.'); return; }
    if (!at || at.resolved) return;
    at.resolved = true;
    if (e.winner === 0 && !at.hit) { TUT.wait = 0.3; return; }    // the machine's feed went out: just feed again
    const R = e.reason;
    if (R === 'TWO-BOUNCE RULE') return tutFail('Too soon! The return must <b>bounce first</b> (two-bounce rule).');
    if (R === 'KITCHEN VIOLATION') return tutFail('Kitchen violation: keep your feet <b>behind the kitchen line</b> when you volley.');
    if (R === 'NET') return tutFail('Into the net. Swing a touch earlier, or aim the ring deeper.');
    if (R === 'OUT') return tutFail('Out (' + (e.sub || '') + '). Keep the ring inside the lines.');
    if (!at.swung) return tutFail('You didn\'t swing! Hold <kbd>Space</kbd> / the mouse button and let go just before the ball reaches you.');
    if (!at.hit) return tutFail('Missed! Let the ball come to your <b>right side</b>, about an arm\'s length away, and let go of the button just before it gets there.');
    tutFail('Missed it.');
  } else if (e.type === 'drillReady') {
    if (st.feed) TUT.wait = Math.max(TUT.wait, 0.5);
  }
}
$('tutSkip').addEventListener('click', () => { if (TUT.step < TUT_STEPS.length - 1) tutEnterStep(TUT.step + 1); });
$('tutExit').addEventListener('click', () => quitToMenu());
$('tutPlay').addEventListener('click', () => { tutorialStop(); startMatch('single'); });

// v2.0: the lesson count on the menus
{ const n = (TUT_STEPS.length - 1) + ' interactive lessons, free practice and rally practice'; if ($('tutCount')) $('tutCount').textContent = n; }
