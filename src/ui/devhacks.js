// ======================= DEV HACKS (v2.16) =======================
// Owner: the developer accounts (isDev(): DEV_HASH in profile.js) get hacks to troll their friends. Never in ranked
// (Sim.hackOK is false there and the host ignores a guest's flags), and a hacked match isn't recorded to the account
// stats / leaderboard (Game.hacked). The ` key opens the panel during a match. The switches are kept in S.devHacks.
// The hacks themselves are in src/core/sim.js (hackOf / hackHit / flyStep); full-power hits in swingPressed (main.js).
const HACKS = [
  ['reach', 'Hit from anywhere', 'Swing and you hit the ball wherever it is on the map'],
  ['auto', 'Auto hit', 'Every ball that comes to your side goes straight back'],
  ['sig', 'Power-up always full', 'Your signature move is always ready (F)'],
  ['power', 'Full-power hits', 'Every hit at full charge, even a tap'],
  ['fly', 'Flying', 'Hold R to go up, C to come down. Fly anywhere, balls pass through you']];
const hacksAllowed = () => Game.kind !== 'ranked' && Game.kind !== 'watch' && Game.mode !== 'watch';
function hackFlags() {
  if (!isDev() || !hacksAllowed()) return null;
  const h = S.devHacks || {};
  return HACKS.some(([id]) => h[id]) ? {reach:!!h.reach, auto:!!h.auto, sig:!!h.sig, power:!!h.power, fly:!!h.fly} : null;
}
const hackNet = f => f ? {r:f.reach ? 1 : 0, a:f.auto ? 1 : 0, s:f.sig ? 1 : 0, f:f.fly ? 1 : 0} : 0;   // (guest -> host, in its 'in' messages)
// every frame (readInputs): this machine's own player (slot 0) gets the flags; remote players' come from the network
function hackSync() {
  Sim.hackOK = hacksAllowed();
  const idx = localSides()[0], a = idx != null && Sim.players[idx], f = hackFlags();
  if (!a) return;
  Sim.hack[idx] = f;
  const inp = Sim.inputs[idx];
  inp.fu = !!(f && f.fly && keys.KeyR); inp.fd = !!(f && f.fly && keys.KeyC);
  if (f) Game.hacked = true;
  hackBadge(!!f);
}

// ---------- the panel
let hackEl = null, hackPill = null;
function hackBuild() {
  if (hackEl) return;
  const css = document.createElement('style');
  css.textContent = `
  #devHacks{position:fixed;left:18px;top:50%;transform:translateY(-50%);z-index:60;width:300px;padding:14px 14px 12px;
    background:rgba(21,15,74,.94);border:2px solid var(--accent);border-radius:12px;box-shadow:0 6px 0 rgba(0,0,0,.35);
    color:#fff;font-family:var(--font);display:none;pointer-events:auto}
  #devHacks.on{display:block}
  #devHacks h3{margin:0 0 2px;font-family:var(--head);font-style:italic;font-size:22px;color:var(--accent)}
  #devHacks .sub{font-size:12px;opacity:.7;margin-bottom:10px}
  #devHacks button{display:flex;align-items:center;gap:10px;width:100%;margin:6px 0 0;padding:8px 10px;text-align:left;
    background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:8px;color:#fff;cursor:pointer}
  #devHacks button:hover{background:rgba(255,255,255,.13)}
  #devHacks .sw{flex:none;width:34px;height:18px;border-radius:9px;background:rgba(255,255,255,.2);position:relative;transition:background .15s}
  #devHacks .sw::after{content:'';position:absolute;left:2px;top:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:left .15s}
  #devHacks button.on .sw{background:var(--accent)} #devHacks button.on .sw::after{left:18px;background:var(--ink)}
  #devHacks b{display:block;font-size:14px} #devHacks small{display:block;font-size:11px;opacity:.65;line-height:1.3}
  #devHacks .off{margin-top:10px;font-size:12px;color:var(--pop)}
  #devHacksPill{position:fixed;left:18px;bottom:18px;z-index:59;padding:4px 10px;border-radius:6px;background:var(--accent);color:var(--ink);
    font:700 12px var(--font);letter-spacing:.04em;display:none;pointer-events:none}
  #devHacksPill.on{display:block}`;
  document.head.appendChild(css);
  hackEl = document.createElement('div'); hackEl.id = 'devHacks';
  hackPill = document.createElement('div'); hackPill.id = 'devHacksPill'; hackPill.textContent = 'DEV HACKS ON';
  document.body.append(hackEl, hackPill);
  // (keep clicks / keys in the panel away from the game)
  hackEl.addEventListener('mousedown', e => e.stopPropagation());
  hackEl.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') e.preventDefault(); });
}
function hackRender() {
  const h = S.devHacks || {}, ok = hacksAllowed();
  hackEl.innerHTML = `<h3>DEV HACKS</h3><div class="sub">Only you can open this. Press \` to close.</div>` +
    HACKS.map(([id, name, info]) => `<button data-h="${id}" class="${h[id] ? 'on' : ''}" tabindex="-1"><span class="sw"></span><span><b>${name}</b><small>${info}</small></span></button>`).join('') +
    (ok ? '' : '<div class="off">Hacks are off in ranked matches.</div>');
  hackEl.querySelectorAll('button').forEach(b => b.onclick = () => {
    S.devHacks = Object.assign({}, S.devHacks || {}, {[b.dataset.h]: !(S.devHacks || {})[b.dataset.h]});
    save(); hackRender();
  });
}
function hackPanel(show) {
  hackBuild();
  if (show) hackRender();
  hackEl.classList.toggle('on', !!show);
}
function hackBadge(on) { if (on) hackBuild(); if (hackPill) hackPill.classList.toggle('on', on && !(hackEl && hackEl.classList.contains('on'))); }
addEventListener('keydown', e => {
  if (e.code !== 'Backquote' || e.repeat || app !== 'game' || !isDev() || Game.mode === 'watch') return;
  e.preventDefault();
  hackPanel(!(hackEl && hackEl.classList.contains('on')));
});
setInterval(() => { if (app !== 'game' && hackEl) { hackEl.classList.remove('on'); hackPill.classList.remove('on'); } }, 400);
