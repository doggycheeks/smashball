// ======================= SETTINGS (saved in localStorage) =======================
const $ = id => document.getElementById(id);
const LS_KEY = 'pb3d-settings';
const LOOK_DEF = {
  paddleColor:'#e63946', paddleShape:'round', gripColor:'#222222',
  shirt:'#2a9d8f', shorts:'#264653', skin:'#c68642', skinT:0.5, height:1, headwear:'hat', headColor:'#ffffff',
  body:'athletic', hair:'short', hairColor:'#3b2a1d', top:'tee', bottom:'shorts', shoeColor:'#f2f2f2',
  glasses:'off', wristbands:'off', chain:'off', shoes:'court', sleeve:'off', knees:'off'
};
const P2_DEF = Object.assign({}, LOOK_DEF, {shirt:'#e11d48', shorts:'#1f2937', paddleColor:'#f59e0b', paddleShape:'wide', hair:'ponytail',
  skin:'#e0ac69', skinT:0.3, headwear:'visor', top:'tank', bottom:'skort', hairColor:'#1d140e'});
const DEF = Object.assign({}, LOOK_DEF, {
  ballColor:'#f4d35e', court:'bluegreen', map:'random', diff:'medium', target:'11',
  // settings
  quality:'high', style:'realistic', styleV18:0, autoMove:'on', physics:'on', trail:'on', shake:'on', cine:'on', meter:'on', aimMode:'mouse', focus:'on',
  volMaster:0.8, volMusic:0.5, volSfx:0.9, volAmb:0.7, musicTrack:'auto',
  p2:P2_DEF
});
let S = JSON.parse(JSON.stringify(DEF));
try {
  const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
  Object.assign(S, saved); S.p2 = Object.assign({}, P2_DEF, saved.p2 || {});
} catch (e) {}
if (!S.mapRandomV155) { S.map = 'random'; S.mapRandomV155 = 1; }   // v1.5.5: maps are random by default now (one-time switch; pick one to pin it)
if (!S.styleV18) { S.style = 'realistic'; S.styleV18 = 1; }   // v1.8: realistic proportions are the default now (one-time switch; Arcade stays in Settings)
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) {} if (typeof cloudQueueSave === 'function') cloudQueueSave(); }

const SKINS = [['#f6d1b0', 'Light'], ['#e0ac69', 'Medium light'], ['#c68642', 'Medium'], ['#8d5524', 'Medium dark'], ['#4a2c1a', 'Dark']];
function skinFromT(t) {   // continuous skin-tone slider across the five reference tones
  const stops = SKINS.map(s => new THREE.Color(s[0])), f = clamp(t, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return '#' + stops[i].clone().lerp(stops[i + 1], f - i).getHexString();
}
const AI_LOOK = {paddleColor:'#1d4ed8', paddleShape:'elongated', gripColor:'#111111', shirt:'#f97316', shorts:'#333333', skin:'#8d5524',
  headwear:'headband', headColor:'#ffffff', body:'strong', hair:'buzz', hairColor:'#1a1410', top:'tee', bottom:'shorts', shoeColor:'#202020', height:1.02};
const THEMES = {bluegreen:['#2b6cb0', '#2f855a'], redgray:['#b83232', '#6b7280'], greentan:['#3f8f4f', '#c9a66b'], purpleblack:['#6b46c1', '#2a2a2a']};

// option lists shared by the menus
const OPTS = {
  diff:[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']],
  target:[['7', 'First to 7'], ['11', 'First to 11'], ['15', 'First to 15']],
  court:[['bluegreen', 'Blue / green'], ['redgray', 'Red / gray'], ['greentan', 'Green / tan'], ['purpleblack', 'Purple / black']],
  map:[['random', 'Random'], ['stadium', 'Tournament Stadium'], ['rooftop', 'City Rooftop'], ['park', 'Park Court'], ['beach', 'Beach Court'], ['gym', 'Indoor Gym']],
  body:[['athletic', 'Athletic'], ['slim', 'Slim'], ['strong', 'Strong'], ['curvy', 'Curvy']],
  hair:[['short', 'Short'], ['buzz', 'Buzz cut'], ['ponytail', 'Ponytail'], ['bun', 'Bun'], ['long', 'Long'], ['none', 'Bald']],
  top:[['tee', 'T-shirt'], ['polo', 'Polo'], ['tank', 'Tank top'], ['dress', 'Athletic dress'], ['long', 'Long sleeve'], ['hoodie', 'Hoodie'], ['sweater', 'Crewneck sweater'], ['jersey', 'Basketball jersey']],
  bottom:[['shorts', 'Shorts'], ['skort', 'Skort'], ['bball', 'Basketball shorts'], ['sweats', 'Baggy sweatpants'], ['joggers', 'Joggers']],
  headwear:[['none', 'None'], ['hat', 'Cap'], ['backcap', 'Cap (backwards)'], ['headband', 'Headband'], ['visor', 'Visor'], ['beanie', 'Beanie'], ['bucket', 'Bucket hat'], ['skimask', 'Ski mask (shiesty)']],
  onoff:[['off', 'Off'], ['on', 'On']],
  musicTrack:[['auto', 'Auto'], ['1', 'Sunny Serve'], ['2', 'Rally Drive']],
  shoes:[['court', 'Court'], ['runner', 'Runner']],
  style:[['arcade', 'Arcade'], ['realistic', 'Realistic']],
  paddleShape:[['round', 'Round-edged'], ['elongated', 'Elongated'], ['wide', 'Wide body']],
  quality:[['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']],
  aimMode:[['mouse', 'Mouse'], ['keys', 'Keyboard']]
};
const PALETTE = {
  cloth:['#ffffff', '#111827', '#6b7280', '#e11d48', '#f97316', '#f4c542', '#22c55e', '#2a9d8f', '#0ea5e9', '#2563eb', '#7c3aed', '#ec4899', '#264653', '#7f1d1d', '#a3e635', '#f5deb3'],
  hair:['#0d0a08', '#2b1d14', '#3b2a1d', '#6b4423', '#a0652d', '#d4a25a', '#e8d38a', '#b0b0b0', '#f2f2f2', '#c0392b', '#ff6fa6', '#3b82f6'],
  paddle:['#e63946', '#1d4ed8', '#111827', '#f59e0b', '#22c55e', '#7c3aed', '#ec4899', '#0ea5e9', '#ffffff', '#64748b', '#14b8a6', '#facc15'],
  ball:['#f4d35e', '#a3e635', '#f97316', '#ffffff', '#ec4899', '#22d3ee', '#ef4444', '#facc15']
};
