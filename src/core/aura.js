// v2.25.0 the aura's rules (pure: no THREE / DOM; ported to unreal/PickleGame aura.cpp and checked against this file).
// Owner: "always on, kept low". While the ball is in play (a rally, or the serve in the air) the aura stays below
// AURA_LOW (feet to hips) so it never covers the ball or the far player; otherwise (the server waiting, between points,
// the walkout, menus) it may rise to AURA_HIGH round the whole body. The height limit eases between the two over
// AURA_EASE seconds. The drawing is src/render/aura.js.
const AURA_LOW = 1.0, AURA_HIGH = 1.9, AURA_EASE = 0.4, AURA_R = 0.6;
const AURA_IDS = ['golddust', 'frost', 'shadow', 'electric', 'rainbow', 'ember'];
// is the ball in play (aura kept low) in this Match.state?
function auraLowState(state) { return state === 'rally' || state === 'serving'; }
// the height limit after dt seconds, moving toward the goal for this state at (HIGH - LOW) / EASE metres a second
function auraStep(H, state, dt) {
  const goal = auraLowState(state) ? AURA_LOW : AURA_HIGH, k = (AURA_HIGH - AURA_LOW) / AURA_EASE * Math.max(0, dt || 0);
  const h = typeof H === 'number' && isFinite(H) ? H : AURA_HIGH;
  return h < goal ? Math.min(goal, h + k) : Math.max(goal, h - k);
}
