// ======================= RANK BADGES (SVG) =======================
// v2.6.1. rankIcon(id, size) -> inline SVG. id: bronze .. champion, or 'king'.
//  - Bronze / Silver / Gold: a pickleball in a medal ring (Gold adds laurels).
//  - Platinum and up: a 3D-ish emblem with the ball and paddle(s): Platinum hexagon plate, Diamond cut gem, Ruby
//    faceted gem with crossed paddles, Champion winged shield, Pickle King the green-and-gold shield with a crown.
// The ball's holes are a real layout, not a texture: 40 holes evenly spread over a sphere (like an outdoor ball),
// tilted for a three-quarter view; only the ones facing you are drawn, foreshortened into ovals toward the rim.
let _rkIconId = 0;
const RANK_ART = {
  bronze:   {ball:'#e0a46a', metal:['#f3c28f', '#b06a2c', '#6e3b12']},
  silver:   {ball:'#e3e9f1', metal:['#ffffff', '#b9c3cf', '#6b7685']},
  gold:     {ball:'#ffd95a', metal:['#fff4b8', '#e6b42c', '#8a6212']},
  platinum: {ball:'#c9fff6', metal:['#ffffff', '#9fe9df', '#3f8d86'], face:['#f4fffd', '#8adbd2']},
  diamond:  {ball:'#d9f0ff', metal:['#ffffff', '#8fd0ff', '#2f6fb0'], face:['#eaf7ff', '#6fb8f0']},
  ruby:     {ball:'#ffd1dc', metal:['#ff9ab0', '#e0174b', '#6b0020'], face:['#ff8aa4', '#b3002e']},
  champion: {ball:'#e7d6ff', metal:['#f2e3ff', '#9b5cf0', '#3d1580'], face:['#c9a2ff', '#5b2a9e'], trim:'#f4c542'},
  king:     {ball:'#c8f59a', metal:['#e9ffcf', '#7fcf3f', '#2f6a12'], face:['#b6f07a', '#3f8f1d'], trim:'#f4c542'}
};
// 40 holes spread evenly on a unit sphere (Fibonacci lattice), tilted toward the viewer
const BALL_HOLES = (() => {
  const n = 40, out = [], ga = Math.PI * (3 - Math.sqrt(5)), ax = -0.5, ay = 0.35;
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) * 2 / n, r = Math.sqrt(1 - y * y), t = i * ga;
    let x = Math.cos(t) * r, z = Math.sin(t) * r, yy = y;
    const y1 = yy * Math.cos(ax) - z * Math.sin(ax), z1 = yy * Math.sin(ax) + z * Math.cos(ax);          // tilt about x
    const x2 = x * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x * Math.sin(ay) + z1 * Math.cos(ay);         // turn about y
    out.push({x:x2, y:y1, z:z2});
  }
  return out;
})();
function svgBall(cx, cy, r, col, uid) {
  let s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#bg${uid})"/>`;
  for (const p of BALL_HOLES) {
    if (p.z < 0.18) continue;   // only the holes facing us
    const hx = cx + p.x * r * 0.94, hy = cy - p.y * r * 0.94, hr = r * 0.105;
    const ang = Math.atan2(-p.y, p.x) * 180 / Math.PI;
    s += `<ellipse cx="${hx.toFixed(2)}" cy="${hy.toFixed(2)}" rx="${(hr * (0.35 + 0.65 * p.z)).toFixed(2)}" ry="${hr.toFixed(2)}" transform="rotate(${ang.toFixed(1)} ${hx.toFixed(2)} ${hy.toFixed(2)})" fill="rgba(40,30,10,${(0.25 + 0.3 * p.z).toFixed(2)})"/>`;
  }
  s += `<ellipse cx="${cx - r * 0.35}" cy="${cy - r * 0.42}" rx="${r * 0.32}" ry="${r * 0.2}" transform="rotate(-28 ${cx - r * 0.35} ${cy - r * 0.42})" fill="rgba(255,255,255,.55)"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#bs${uid})"/>`;   // rim shading
  return s;
}
function svgPaddle(x, y, rot, scale, face, uid) {   // a paddle with edge guard, throat and taped grip
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})" filter="url(#sh${uid})">
    <rect x="-5" y="2" width="10" height="26" rx="3.5" fill="#20232b"/><path d="M-5 8h10M-5 13h10M-5 18h10M-5 23h10" stroke="#3a3f4c" stroke-width="1.4"/>
    <rect x="-6.5" y="26" width="13" height="5" rx="2" fill="#11131a"/>
    <path d="M-7 4 Q0 -2 7 4 L5 -1 H-5 Z" fill="${face[1]}"/>
    <rect x="-17" y="-42" width="34" height="42" rx="12" fill="url(#pf${uid})" stroke="#1b1e26" stroke-width="2.6"/>
    <rect x="-13.5" y="-38.5" width="27" height="35" rx="9" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.2"/>
    <path d="M-12 -34 Q-6 -40 4 -38" stroke="rgba(255,255,255,.7)" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  </g>`;
}
function rankIcon(id, size) {
  const A = RANK_ART[id] || RANK_ART.bronze, u = ++_rkIconId, M = A.metal, F = A.face || ['#fff', '#999'];
  const defs = `<defs>
    <radialGradient id="bg${u}" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/><stop offset=".28" stop-color="${A.ball}"/><stop offset="1" stop-color="${A.ball}"/></radialGradient>
    <radialGradient id="bs${u}" cx="40%" cy="35%" r="65%"><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".32"/></radialGradient>
    <linearGradient id="mg${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${M[0]}"/><stop offset=".45" stop-color="${M[1]}"/><stop offset="1" stop-color="${M[2]}"/></linearGradient>
    <linearGradient id="md${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${M[2]}"/><stop offset="1" stop-color="#0b0f18"/></linearGradient>
    <linearGradient id="pf${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${F[0]}"/><stop offset="1" stop-color="${F[1]}"/></linearGradient>
    <linearGradient id="tr${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#f4c542"/><stop offset="1" stop-color="#a87412"/></linearGradient>
    <filter id="sh${u}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.6" flood-color="#000" flood-opacity=".5"/></filter>
  </defs>`;
  let body = '';
  const ring = (w) => `<circle cx="50" cy="50" r="44" fill="url(#md${u})" stroke="url(#mg${u})" stroke-width="${w}" filter="url(#sh${u})"/><circle cx="50" cy="50" r="${44 - w / 2 - 1}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.2"/>`;
  const laurel = (col) => { let s = ''; for (const sd of [-1, 1]) for (let k = 0; k < 6; k++) { const a = Math.PI / 2 + sd * (0.5 + k * 0.34), px = 50 + Math.cos(a) * 50, py = 51 + Math.sin(a) * 50; s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="3.6" ry="7.6" transform="rotate(${(a * 180 / Math.PI + (sd > 0 ? 90 : -90) + sd * 25).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})" fill="${col}" stroke="rgba(0,0,0,.35)" stroke-width=".6"/>`; } return s; };
  const star = (cx, cy, r, fill) => { let p = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; p += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr).toFixed(1) + ' ' + (cy + Math.sin(a) * rr).toFixed(1); } return `<path d="${p}Z" fill="${fill}" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>`; };
  if (id === 'bronze' || id === 'silver' || id === 'gold') {
    body = ring(id === 'bronze' ? 6 : 7.5) + (id === 'gold' ? laurel('url(#tr' + u + ')') : '') + svgBall(50, 50, 31, A.ball, u);
    if (id === 'silver') body += star(50, 13, 6, 'url(#mg' + u + ')');
    if (id === 'gold') body += star(50, 12, 7.5, 'url(#tr' + u + ')');
  } else if (id === 'platinum') {
    const hex = [...Array(6)].map((_, i) => { const a = Math.PI / 6 + i * Math.PI / 3; return (50 + Math.cos(a) * 46).toFixed(1) + ',' + (50 + Math.sin(a) * 46).toFixed(1); }).join(' ');
    const hexIn = [...Array(6)].map((_, i) => { const a = Math.PI / 6 + i * Math.PI / 3; return (50 + Math.cos(a) * 38).toFixed(1) + ',' + (50 + Math.sin(a) * 38).toFixed(1); }).join(' ');
    body = `<polygon points="${hex}" fill="url(#mg${u})" filter="url(#sh${u})"/><polygon points="${hexIn}" fill="url(#md${u})"/>` +
      svgPaddle(58, 58, 32, 0.95, F, u) + svgBall(40, 47, 19, A.ball, u);
  } else if (id === 'diamond') {
    body = `<polygon points="50,2 94,40 50,98 6,40" fill="url(#mg${u})" filter="url(#sh${u})"/>
      <polygon points="50,2 72,40 50,98" fill="rgba(255,255,255,.18)"/><polygon points="6,40 94,40 50,98" fill="rgba(0,40,90,.22)"/>
      <polygon points="28,21 72,21 94,40 6,40" fill="rgba(255,255,255,.3)"/>
      <polygon points="50,14 80,40 50,84 20,40" fill="url(#md${u})"/>` + svgPaddle(58, 54, 30, 0.8, F, u) + svgBall(43, 44, 16, A.ball, u);
  } else if (id === 'ruby') {
    const oct = [...Array(8)].map((_, i) => { const a = Math.PI / 8 + i * Math.PI / 4; return (50 + Math.cos(a) * 47).toFixed(1) + ',' + (50 + Math.sin(a) * 47).toFixed(1); }).join(' ');
    let facets = ''; for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4, b = a + Math.PI / 4; facets += `<polygon points="50,50 ${(50 + Math.cos(a) * 47).toFixed(1)},${(50 + Math.sin(a) * 47).toFixed(1)} ${(50 + Math.cos(b) * 47).toFixed(1)},${(50 + Math.sin(b) * 47).toFixed(1)}" fill="rgba(${i % 2 ? '255,255,255,.14' : '0,0,0,.16'})"/>`; }
    body = `<polygon points="${oct}" fill="url(#mg${u})" filter="url(#sh${u})"/>${facets}<circle cx="50" cy="50" r="33" fill="url(#md${u})"/>` +
      svgPaddle(31, 62, -38, 0.82, F, u) + svgPaddle(69, 62, 38, 0.82, F, u) + svgBall(50, 47, 15, A.ball, u);
  } else {   // champion / king: winged shield, crossed paddles, star or crown
    const king = id === 'king';
    const wing = sd => { let s = ''; for (let k = 0; k < 4; k++) s += `<path d="M${50 + sd * 22} ${40 + k * 7} Q${50 + sd * (40 + k * 2)} ${26 + k * 8} ${50 + sd * (49 - k * 3)} ${34 + k * 9} Q${50 + sd * 36} ${44 + k * 7} ${50 + sd * 22} ${46 + k * 7}Z" fill="url(#tr${u})" stroke="rgba(0,0,0,.3)" stroke-width=".6"/>`; return s; };
    const shield = 'M50 20 L76 28 L74 60 Q70 80 50 92 Q30 80 26 60 L24 28 Z';
    body = wing(-1) + wing(1) + `<path d="${shield}" fill="url(#mg${u})" stroke="url(#tr${u})" stroke-width="3" filter="url(#sh${u})"/>
      <path d="M50 27 L70 33 L68 59 Q65 75 50 85 Q35 75 32 59 L30 33 Z" fill="url(#md${u})"/>` +
      svgPaddle(33, 70, -40, 0.66, F, u) + svgPaddle(67, 70, 40, 0.66, F, u) + svgBall(50, 53, 12.5, A.ball, u);
    if (!king) body += star(50, 14, 9, 'url(#tr' + u + ')');
    else body += `<g filter="url(#sh${u})"><path d="M30 22 L33 4 L41 14 L50 0 L59 14 L67 4 L70 22 Z" fill="url(#tr${u})" stroke="#7a5410" stroke-width="1"/>
      <rect x="29" y="19" width="42" height="7" rx="2" fill="url(#tr${u})" stroke="#7a5410" stroke-width="1"/>
      <circle cx="40" cy="22.5" r="2.1" fill="#e0115f"/><circle cx="50" cy="22.5" r="2.4" fill="#2e8bff"/><circle cx="60" cy="22.5" r="2.1" fill="#2ec27e"/>
      <circle cx="33" cy="4" r="1.8" fill="#fff3b0"/><circle cx="50" cy="0.8" r="2" fill="#fff3b0"/><circle cx="67" cy="4" r="1.8" fill="#fff3b0"/></g>`;
  }
  return `<svg class="rkIcon" width="${size}" height="${size}" viewBox="${id === 'king' ? '-2 -5 104 107' : id === 'gold' ? '-5 -3 110 108' : '0 0 100 100'}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${defs}${body}</svg>`;
}
