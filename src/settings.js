// ======================= SETTINGS (saved in localStorage) =======================
const $ = id => document.getElementById(id);
const LS_KEY = 'pb3d-settings';
const LOOK_DEF = {
  paddleColor:'#e63946', paddleShape:'round', gripColor:'#222222', paddlePattern:'carbon', paddlePatColor:'', paddleFinish:'',   // (v2.6 paddleFinish: a rank reward, overrides the pattern)
    // v2.2.1 face pattern ('' = automatic contrast colour)
  shirt:'#2a9d8f', shorts:'#264653', skin:'#c68642', skinT:0.5, height:1, headwear:'hat', headColor:'#ffffff',
  body:'athletic', hair:'short', hairColor:'#3b2a1d', top:'tee', bottom:'shorts', shoeColor:'#f2f2f2',
  glasses:'off', wristbands:'off', chain:'off', shoes:'court', sleeve:'off', knees:'off',
  // v2.9 top design + its colour ('' = automatic), shoe parts ('' = automatic: accent = the top colour, white sole / laces),
  // shoe finish (a ranked pack reward)
  topDesign:'', topDesign2:'', shoeAccent:'', shoeSole:'', shoeLaces:'', shoeFinish:'',
  // v2.10 bottom / sock designs, earrings, watch, paddle edge colour, ball trail, point-win and walkout effects (cosmetics.js, fx.js)
  bottomDesign:'', bottomDesign2:'', sockDesign:'', sockDesign2:'', ears:'', watch:'', edgeColor:'', ballTrail:'', winFx:'', walkFx:'', aura:'',   // (v2.25 aura: a shop item, src/render/aura.js)
  sig:'super',  // v2.2 signature move (SIGS in constants.js)
  // v2.2 personality (travels with the look, so online players see it): nickname, earned title, catchphrase,
  // point celebration, the four emotes (keys 1-4)
  nick:'', title:'rookie', phrase:'', celeb:'jump', emotes:['clap', 'fire', 'oops', 'gg']
};
const P2_DEF = Object.assign({}, LOOK_DEF, {shirt:'#e11d48', shorts:'#1f2937', paddleColor:'#f59e0b', paddleShape:'wide', hair:'ponytail',
  skin:'#e0ac69', skinT:0.3, headwear:'visor', top:'tank', bottom:'skort', hairColor:'#1d140e'});
const DEF = Object.assign({}, LOOK_DEF, {
  ballColor:'#f4d35e', ballSkin:'', court:'bluegreen', map:'random', diff:'medium', target:'11',
  // settings
  quality:'high', showFps:'off', style:'realistic', styleV18:0, autoMove:'on', physics:'on', trail:'on', shake:'on', cine:'on', landMark:'on', camDist:1, keybinds:{p1:{}, p2:{}}, customModel:'on', customYaw:'front', customSize:1, seenVersion:'', rankFx:'on', aimMode:'mouse',
  volMaster:0.8, volMusic:0.5, volSfx:0.9, volAmb:0.7, musicTrack:'auto',
  p2:P2_DEF,
  // v2.0 quick match setup, profile card, career
  format:'singles', bestOf:'1', venue:'random', localFormat:'singles', rallyCam:'on',   // (v2.18 rally camera)
  avatar:'🥒', avatarBg:'#5ec4ad', guestName:'',
  prof:{xp:0, rating:2.5, played:0, won:0, ranked:0, best:0, elo:500, rankedGames:0, rank:0, shieldGames:0, shieldKind:'', bestElo:500,
    season:'', seasons:{}, seasonPeak:0, seasonKing:false, wasKing:false, peakRank:0, lossStreak:0, lastWinDay:'', place:null,
    packWins:0, packs:{}, items:{}, packsOpened:0,
    // v2.23.5 lifetime career stats (counted from v2.23.5 on; older saves start at 0)
    hits:0, perfectHits:0, ralliesWon:0, ralliesLost:0, winners:0, errors:0, longestRally:0, bestPower:0, streak:0, bestStreak:0, timePlayed:0,
    // v2.25 coins + item shop (src/core/shop.js)
    coins:0, coinsTotal:0, dailyDay:'', coinGift:false, bought:0, dealsDay:'', dealIds:[]},   // v2.9 ranked packs (src/core/packs.js)   // v2.6 seasons + rewards   // v2.5 ranked ELO (src/core/ranking.js)   // level comes from xp; rating 2.00-8.00 (pickleball style)
  career:{done:[], trophies:[], cur:null}                         // done: 'tour:match' keys won; trophies: tour ids won
});
let S = JSON.parse(JSON.stringify(DEF));
try {
  const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
  Object.assign(S, saved); S.p2 = Object.assign({}, P2_DEF, saved.p2 || {});
} catch (e) {}
if (!S.mapRandomV155) { S.map = 'random'; S.mapRandomV155 = 1; }   // v1.5.5: maps are random by default now (one-time switch; pick one to pin it)
S.style = 'realistic';   // v2.15: the Arcade style is gone (old saves that picked it play the one body style)
delete S.meter; delete S.meterV22;   // v2.3: the timing meter is gone (you time the release by sight)
delete S.weather;   // v2.23.2: the weather is always random (no picker any more)
if (S.quality === 'ultra') S.quality = 'high';   // v2.23.1: Ultra is gone (half the frame rate of High for no visible difference)
if (!S.guestName) S.guestName = 'ROOKIE' + (100 + Math.floor(Math.random() * 900));   // the profile name until you sign in
S.prof = Object.assign({}, DEF.prof, S.prof || {}); S.career = Object.assign({}, DEF.career, S.career || {});   // v1.8: realistic proportions are the default now (one-time switch; Arcade stays in Settings)
// v2.2.1 progress safety net: a second copy of the progress (level / rating / counters, career) under its own key.
// If the main save ever comes back behind it (corrupted, or reset by a bad update), the further-along copy wins.
// NEVER rename LS_KEY / PROG_KEY or reset S.prof / S.career in an update: that is everyone's progress.
const PROG_KEY = 'pb3d-progress';
function progMerge(src) {   // keep whichever record is further along (same rule as the account sync in cloud.js)
  if (!src) return false; let changed = false;
  if (src.prof && profAhead(src.prof, S.prof)) { S.prof = Object.assign({}, DEF.prof, src.prof); changed = true; }   // (v2.25 equal XP: more coins ever received wins)
  if (src.career && (src.career.done || []).length > S.career.done.length) { S.career = Object.assign({}, DEF.career, src.career); changed = true; }
  return changed;
}
try { progMerge(JSON.parse(localStorage.getItem(PROG_KEY) || 'null')); } catch (e) {}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); localStorage.setItem(PROG_KEY, JSON.stringify({prof:S.prof, career:S.career, v:typeof GAME_VERSION !== 'undefined' ? GAME_VERSION : ''})); } catch (e) {}
  if (typeof cloudQueueSave === 'function') cloudQueueSave();
}

const SKINS = [['#f6d1b0', 'Light'], ['#e0ac69', 'Medium light'], ['#c68642', 'Medium'], ['#8d5524', 'Medium dark'], ['#4a2c1a', 'Dark']];
function skinFromT(t) {   // continuous skin-tone slider across the five reference tones
  const stops = SKINS.map(s => new THREE.Color(s[0])), f = clamp(t, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return '#' + stops[i].clone().lerp(stops[i + 1], f - i).getHexString();
}
const AI_LOOK = {paddleColor:'#1d4ed8', paddleShape:'elongated', gripColor:'#111111', shirt:'#f97316', shorts:'#333333', skin:'#8d5524',
  headwear:'headband', headColor:'#ffffff', body:'strong', hair:'buzz', hairColor:'#1a1410', top:'tee', bottom:'shorts', shoeColor:'#202020', height:1.02};
// v2.0: computer players for doubles and the career: a varied look per name (team shirts are set by the caller)
const AI_NICKS = ['The Wall', 'Dink Machine', 'Kitchen Ghost', 'Spin City', 'Big Serve', 'Lobster', 'The Professor', 'Net Ninja', 'Slice', 'Rocket'];
const AI_PHRASES = ['See you at the kitchen line.', 'Bring it.', 'I never miss a dink.', 'Hope you like lobs.', 'Third shot drop incoming.', 'Let\'s dance.'];
const EMOTES = {clap:'👏', fire:'🔥', oops:'😅', gg:'GG!', cool:'😎', nice:'Nice shot!', go:'Let\'s go!', wow:'😮', laugh:'😂', flex:'💪', heart:'❤️', sleepy:'😴',
  trophy:'🏆', pickle:'🥒', crown:'👑', hundred:'💯', target:'🎯', mindblown:'🤯', cold:'🥶', pray:'🙏', eyes:'👀', party:'🥳', skull:'💀', rocket:'🚀'};   // (v2.10 more)
const CELEBS = [['jump', 'Jump & fist pump', 'celebrate'], ['flex', 'Double flex', 'cel_flex'], ['point', 'Point to the sky', 'cel_point']];
const AI_HAIR = ['buzz', 'short', 'ponytail', 'bun', 'long', 'none', 'curls', 'spiky'], AI_SKIN = [0.1, 0.3, 0.5, 0.7, 0.9], AI_BODY = ['athletic', 'slim', 'strong', 'curvy'];
const AI_HEAD = ['none', 'hat', 'headband', 'visor', 'backcap', 'bucket'], AI_PADDLE = ['#1d4ed8', '#111827', '#f59e0b', '#22c55e', '#7c3aed', '#ec4899', '#0ea5e9', '#64748b'];
function aiLookFor(name, shirt, shorts) {
  let h = 7; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pick = (arr, k) => arr[(h >>> k) % arr.length], hair = pick(AI_HAIR, 3), body = pick(AI_BODY, 7);
  const skinT = pick(AI_SKIN, 11);
  return Object.assign({}, AI_LOOK, {shirt:shirt || AI_LOOK.shirt, shorts:shorts || AI_LOOK.shorts, hair, body, skinT, skin:typeof skinFromT === 'function' ? skinFromT(skinT) : AI_LOOK.skin,
    hairColor:pick(PALETTE.hair.slice(0, 7), 13), headwear:pick(AI_HEAD, 17), headColor:pick(['#ffffff', '#111827', '#f4c542', '#e11d48'], 19),
    paddleColor:pick(AI_PADDLE, 21), paddleShape:pick(['round', 'elongated', 'wide'], 23), paddlePattern:pick(['carbon', 'carbon', 'stripes', 'split', 'dots', 'chevron', 'waves', 'gradient', 'hex', 'flames'], 27), sig:pick(Object.keys(SIGS), 5),
    nick:pick(AI_NICKS, 2), title:pick(['rookie', 'rallyrat', 'regular', 'sweet', 'floor', 'sigstar', 'slayer'], 4), phrase:pick(AI_PHRASES, 6),
    celeb:pick(['jump', 'flex', 'point'], 8), emotes:['clap', 'fire', 'cool', 'gg'], top:body === 'curvy' && (h >>> 25) % 2 ? 'tank' : 'tee',
    bottom:hair === 'ponytail' || hair === 'bun' ? ((h >>> 27) % 2 ? 'skort' : 'shorts') : 'shorts', height:0.96 + ((h >>> 9) % 9) / 100,
    // v2.9 the free designs / shoes, so computer players show some variety (pack items stay with players)
    topDesign:pick(['', '', '', 'hoops', 'pinstripes', 'sash', 'split', 'sleeves', 'panels', 'chevron', 'gradient'], 29), shoes:pick(['court', 'runner', 'hightop', 'skate'], 15),
    shoeColor:pick(['#f2f2f2', '#f2f2f2', '#202020', '#e5e7eb'], 26)});
}
const THEMES = {bluegreen:['#2b6cb0', '#2f855a'], redgray:['#b83232', '#6b7280'], greentan:['#3f8f4f', '#c9a66b'], purpleblack:['#6b46c1', '#2a2a2a']};

// option lists shared by the menus
const OPTS = {
  diff:[['easy', 'Rookie'], ['medium', 'Amateur'], ['hard', 'Pro'], ['legend', 'Legend']],   // (internal ids kept)
  format:[['singles', 'Singles'], ['doubles', 'Doubles']],
  bestOf:[['1', 'One game to 11'], ['3', 'Best of 3 games']],
  venue:[['random', 'Random'], ['park', 'Sunnyside Park · Day'], ['rooftop', 'Downtown Rooftop · Sunset'], ['stadium', 'Tournament Stadium · Night'],
    ['beach', 'Beach Court · Golden hour'], ['gym', 'Indoor Gym'], ['wimbledon', 'Wimbledon · Grass']],
  target:[['7', 'First to 7'], ['11', 'First to 11'], ['15', 'First to 15']],
  court:[['bluegreen', 'Blue / green'], ['redgray', 'Red / gray'], ['greentan', 'Green / tan'], ['purpleblack', 'Purple / black']],
  map:[['random', 'Random'], ['stadium', 'Tournament Stadium'], ['rooftop', 'City Rooftop'], ['park', 'Park Court'], ['beach', 'Beach Court'], ['gym', 'Indoor Gym'], ['wimbledon', 'Wimbledon']],
  body:[['athletic', 'Athletic'], ['slim', 'Slim'], ['strong', 'Strong'], ['curvy', 'Curvy']],
  hair:[['short', 'Short'], ['buzz', 'Buzz cut'], ['ponytail', 'Ponytail'], ['bun', 'Bun'], ['long', 'Long'], ['none', 'Bald']],
  top:[['tee', 'T-shirt'], ['polo', 'Polo'], ['tank', 'Tank top'], ['dress', 'Athletic dress'], ['long', 'Long sleeve'], ['hoodie', 'Hoodie'], ['sweater', 'Crewneck sweater'], ['jersey', 'Basketball jersey']],
  bottom:[['shorts', 'Shorts'], ['skort', 'Skort'], ['bball', 'Basketball shorts'], ['sweats', 'Baggy sweatpants'], ['joggers', 'Joggers'],
    ['bike', 'Bike shorts'], ['board', 'Board shorts'], ['capris', 'Capris'], ['leggings', 'Leggings'], ['track', 'Track pants']],   // (v2.11)
  headwear:[['none', 'None'], ['hat', 'Cap'], ['backcap', 'Cap (backwards)'], ['headband', 'Headband'], ['visor', 'Visor'], ['beanie', 'Beanie'], ['bucket', 'Bucket hat'], ['skimask', 'Ski mask (shiesty)']],
  onoff:[['off', 'Off'], ['on', 'On']],
  musicTrack:[['auto', 'Auto'], ['1', 'Sunny Serve'], ['2', 'Rally Drive']],
  shoes:[['court', 'Court'], ['runner', 'Runner'], ['hightop', 'Hi-Top'], ['skate', 'Skate'], ['procourt', 'Pro Court'], ['slipon', 'Slip-On'], ['chunky', 'Chunky Trainer']],
  paddleShape:[['round', 'Round-edged'], ['elongated', 'Elongated'], ['wide', 'Wide body']],
  quality:[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']],   // (v2.23.1: Ultra removed, owner)
  aimMode:[['mouse', 'Mouse'], ['keys', 'Keyboard']]
};
const PALETTE = {
  cloth:['#ffffff', '#111827', '#6b7280', '#e11d48', '#f97316', '#f4c542', '#22c55e', '#2a9d8f', '#0ea5e9', '#2563eb', '#7c3aed', '#ec4899', '#264653', '#7f1d1d', '#a3e635', '#f5deb3'],
  hair:['#0d0a08', '#2b1d14', '#3b2a1d', '#6b4423', '#a0652d', '#d4a25a', '#e8d38a', '#b0b0b0', '#f2f2f2', '#c0392b', '#ff6fa6', '#3b82f6'],
  paddle:['#e63946', '#1d4ed8', '#111827', '#f59e0b', '#22c55e', '#7c3aed', '#ec4899', '#0ea5e9', '#ffffff', '#64748b', '#14b8a6', '#facc15'],
  ball:['#f4d35e', '#a3e635', '#f97316', '#ffffff', '#ec4899', '#22d3ee', '#ef4444', '#facc15']
};
