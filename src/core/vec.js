// Tiny {x,y,z} vector helpers (allocation-light enough for this game's scale).
const V3 = (x = 0, y = 0, z = 0) => ({x, y, z});
const vcopy = a => ({x:a.x, y:a.y, z:a.z});
const vadd = (a, b) => ({x:a.x + b.x, y:a.y + b.y, z:a.z + b.z});
const vsub = (a, b) => ({x:a.x - b.x, y:a.y - b.y, z:a.z - b.z});
const vscale = (a, s) => ({x:a.x * s, y:a.y * s, z:a.z * s});
const vmad = (a, b, s) => ({x:a.x + b.x * s, y:a.y + b.y * s, z:a.z + b.z * s}); // a + b*s
const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const vcross = (a, b) => ({x:a.y * b.z - a.z * b.y, y:a.z * b.x - a.x * b.z, z:a.x * b.y - a.y * b.x});
const vlen = a => Math.hypot(a.x, a.y, a.z);
const vnorm = a => { const l = vlen(a) || 1; return {x:a.x / l, y:a.y / l, z:a.z / l}; };
const vlerp = (a, b, t) => ({x:a.x + (b.x - a.x) * t, y:a.y + (b.y - a.y) * t, z:a.z + (b.z - a.z) * t});
const UP = V3(0, 1, 0);
// Rotate a horizontal vector around +y by angle (radians, counter-clockwise seen from above).
const vrotY = (a, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return {x:a.x * c + a.z * s, y:a.y, z:-a.x * s + a.z * c}; };
