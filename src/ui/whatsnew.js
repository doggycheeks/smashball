// ======================= WHAT'S NEW (update log) =======================
// v2.4.1. Shown once when a player first loads a new version (S.seenVersion, kept on this computer), and any time from
// the version label on the home screen. Newest first; keep each line short and written for players.
// When you ship an update: add an entry at the top (same version as src/version.js).
const WHATS_NEW = [
  ['2.25.0', 'The Item Shop', [
    'New: the Shop (top bar). Spend coins on cosmetics: commons 150, rares 400, epics 900, legendaries 1,350.',
    'Four daily deals at 25% off, new every day at midnight.',
    'Earn coins by winning: 10 to 70 against the computer (more for harder levels), 50 online, 60 in ranked.',
    'Claim 50 free coins every day on the home screen. Everyone starts with 250.',
    'Auras: six effects that glow round your feet in rallies and rise round you between points.',
    'Three new shoes (Retro Runner, Knit, Strap Court), new trails, point-win effects, walkouts, paddle patterns and ball designs.',
    'Item pictures now show the item on your own player instead of emojis.']],
  ['2.24.3', 'Wimbledon, rebuilt', [
    'Wimbledon is now built like the other venues, with soft baked shadows where the stands, walls and seats meet.',
    'Same court, same crowd, same stripes: it should look just like before, only a little more solid.']],
  ['2.24.2', 'A real crowd', [
    'The Stadium and Wimbledon crowds are proper fans now: they sit in their seats, with different hair, caps, skin tones and clothes.',
    'Win a point and they jump to their feet with their arms in the air, then sit back down as the cheering dies away.',
    'The ball machine in the tutorial and free practice is a real machine on wheels, with a basket full of balls in your ball colour.']],
  ['2.24.1', 'No more slow motion', [
    'The game no longer slows down as the ball reaches you: every shot plays at full speed.',
    'The "Slow motion when hitting" setting is gone with it.']],
  ['2.24.0', 'Better-fitting accessories', [
    'Hair styles, fun hats, the crown, glasses, earrings, watches and necklaces are now real models that move with your player.',
    'The Pickle King crown sits properly on every hair style, even the afro.',
    'Necklaces, watches and glasses fit every body type (they used to be sized for one build).',
    'Headphones go round big hair instead of through it, and the watch hugs the wrist (looser over long sleeves).']],
  ['2.23.7', 'Photoreal park', [
    'The Park has real wooden benches, Victorian street lamps, picnic tables and shrubs in wood-chip beds instead of the old blocky ones.',
    'Every bench now faces the court.',
    'Fixed the chain-link fences: the mesh used to vanish wherever grass or path was behind it, and far-away panels faded out. It now shows properly up close and in the distance, on every map.']],
  ['2.23.6', 'Bug fixes', [
    'The ball trail is the same length at any frame rate (on slower computers it used to stretch across half the court).',
    'Fixed a rare serve that could hang in the air and freeze the match.',
    'Menus: the Wimbledon venue button no longer runs off the screen, Back no longer bounces between Career stats and Settings, and small layout fixes.',
    'Online play is safer: other players\' names can no longer break or take over your results screen, and broken messages are ignored.']],
  ['2.23.5', 'Career stats', [
    'New Career stats tab in the top bar: matches played, won and lost, win rate, win streaks, hits, perfect-timing hits, winners, errors, longest rally, best shot power, time played and more.',
    'Your ranked 1v1 and 2v2 ranks, mode bests and career trophies are there too. Ranked is still in Play, on the home screen card and on this page.',
    'New Lobby tab in the top bar takes you straight back to the home screen.',
    'The Ranked and Stats tabs left the top bar. Hits, rallies and streaks count from this update on.']],
  ['2.23.4', 'Friends on home', [
    'Friends now has its own card on the home screen: see how many players are online and who is in a match, then tap it to watch them play.',
    'Friends is no longer on the Multiplayer screen.']],
  ['2.23.3', 'One Play button', [
    'One way in: the big PLAY button on the home screen opens the game modes (Quick match, Ranked, Career, Game modes). Pick one there.',
    'The Play tab in the top bar and the quick-match shortcut box are gone.']],
  ['2.23.2', 'Random weather', [
    'The weather is now a surprise: every quick match, game mode and tournament match rolls its own weather for the court you play on (sun, sunset, night, fog, rain or wind).',
    'The weather picker is gone. The Indoor Gym is always clear; ranked, career, practice and the tutorial stay clear too.']],
  ['2.23.1', 'Three quality levels', [
    'The Ultra graphics setting is gone: it ran at half the frame rate of High and looked the same. If you had it on, you\'re on High now.',
    'High is the sharpest setting, and on every level the resolution drops a touch when frames run late, then sharpens again.']],
  ['2.23.0', 'Live touches', [
    'Every player now has a soft shadow right under their feet, even on Low quality, so nobody looks like they float.',
    'In the gym, sunbeams slant in through the windows over the stands, with dust drifting in the light.',
    'Pollen drifts over the park and fine sand specks over the beach (Medium quality and up).',
    'That finishes the graphics upgrade: players, maps and effects.']],
  ['2.22.0', 'Deeper maps', [
    'Every court has soft shading where things meet: bleacher steps, stands, benches and walls sit on the ground instead of floating.',
    'Grass, sand, concrete and floors have gentle natural patches, so they no longer look like one flat repeated texture.',
    'The City Rooftop has a bar under a pergola, benches, wooden walkways, solar panels, a stair hut and potted trees.',
    'A little more haze in the distance on the park, beach and rooftop.']],
  ['2.21.0', 'Lifelike players', [
    'Players look less like plastic: skin is softer, with light that glows through at the edges and a little natural colour variation; clothes have a soft fabric sheen; hair catches the light; eyes and lips look wet.',
    'Soft shading in the creases: under the chin, round the eyes and ears, inside collars, cuffs and shoes.',
    'Low quality keeps the old, faster look. Maps are next in the graphics upgrade.']],
  ['2.20.0', 'Smoother frames', [
    'Settings -> Show FPS: see your frame rate, and how fast your computer could run the game on a faster screen.',
    'On High quality and below, the game now lowers the resolution a touch when it starts to stutter, then sharpens again. Ultra always stays full sharpness.',
    'First step of a bigger graphics upgrade: better-looking players and maps are next.']],
  ['2.19.0', 'Beach resort', [
    'The Beach Court has a whole resort round it now: beachside hotels with balconies and pools, towers behind the dunes, piers out into the sea, tiki bars, beach huts, loungers under umbrellas, a volleyball net and sailboats.',
    'Auto-move no longer holds you in place: near the ball your own keys always win, so you can chase a curving shot. Let go and it still pulls you onto the ball.',
    'Rank paddles and the Pickle King crown: much shorter smoke trails, plus sparkles and little puffs of smoke in the paddle\'s colours.']],
  ['2.18.1', 'Spectators on foot', [
    'Spectating puts you courtside in first person: walk round the court with WASD (Shift to hurry), click to look round, V for the broadcast camera.',
    'A rope border keeps spectators off the court, and the players (and other spectators) see you standing there.']],
  ['2.18.0', 'Game modes, weather, replays and tournaments', [
    'New Game modes (Play -> Game modes): King of the Court (winners stay on, challengers rotate in), Survival (ever tougher opponents, one loss and you\'re out), Target Practice (60 seconds, land shots in the targets) and Mini Pickleball (a smaller court and a faster game).',
    'Tournaments: make a 1v1 or 2v2 bracket with friends online and share the code. Computer players fill the empty spots.',
    'MVP vote after every doubles match.',
    'Weather and lighting: sunset, night under floodlights, fog, rain (lower bounces) and wind that pushes the ball. Pick it in Quick match, or Random.',
    'Instant replays in slow motion: press T between points, or Watch replay after the match.',
    'Long rallies get a livelier camera angle (Settings -> Rally camera).']],
  ['2.17.2', 'Bigger ranked gains', [
    'Ranked wins are worth twice as much ELO, and every win gives at least +15.',
    'A loss only costs half of what that match would have paid for a win.',
    'First win of the day: +20 ELO (was +5).']],
  ['2.17.1', 'Fairer computer players', [
    'Computer players mistime their shots much more often, so they no longer rack up far more Perfect timing hits than you. Their mistimed shots are softer and less accurate, and they make a few more errors.']],
  ['2.17.0', 'Developer tools', [
    'New tools for the game\'s developers (developer accounts only). They never work in ranked matches.']],
  ['2.16.1', 'Wimbledon', [
    'New venue: Wimbledon. A striped grass court with worn baselines, dark green walls, a packed two-tier bowl, a royal box, an umpire\'s chair and a steel roof.',
    'The career Championship Finals are now played at Wimbledon.',
    'Fixed the net sometimes showing black blocks around it.']],
  ['2.15.3', 'Ready stance', [
    'Between shots your player now holds the paddle low by their side, head angled toward the court, ready to swing - not straight up in front of their chest.',
  ]],
  ['2.15.2', 'New website address', [
    'The game\'s website has moved to dink-pickelball.onrender.com, and password reset emails now open it.']],
  ['2.15.1', 'Password reset fix', [
    'The link in the "reset your password" email now opens the game\'s website, where you choose a new password. (The 6-digit code in the email still works in the game too.)']],
  ['2.15.0', 'One character style', [
    'The Arcade character style is gone: everyone now plays as life-size athletes, and the Character style setting has been removed.']],
  ['2.14.0', 'Smoother players', [
    'Clothes, hair and hats are smooth now: no more little jagged corners on sleeves, hems, hoods, ponytails and hat brims.',
    'Collars sit neatly around the neck, and skin no longer pokes through at necklines, straps and ankles.',
    'Matches are anti-aliased on Medium, High and Ultra: court lines, the net and the players have clean edges instead of stair-steps.']],
  ['2.13.1', 'DEV title', [
    'The game\'s developers now wear a DEV title in their walkout intro and on their player card.']],
  ['2.13.0', 'New lobby look', [
    'A brand-new look for every menu: bright arena colours, a tab bar across the top (Play, Multiplayer, Practice, Customize, Ranked, Stats, Settings) and your player card on every screen.',
    'The home screen is a lobby: your player on a lit stage, cards for your rank, your career and the latest update, and a big PLAY button that starts a quick match (Change picks the format and level).',
    'Play, Multiplayer and Practice choices are big colour tiles; Customize items look like shop cards with their rarity colour.',
    'In a match: a new broadcast-style scoreboard, power bars, call-outs, pause menu, results screen and loading screen.']],
  ['2.12.3', 'Round-number ranks', [
    'Ranks now start at round numbers, 200 apart: Silver 600, Gold 800, Platinum 1000, Diamond 1200, Ruby 1400, Champion 1600. You keep your ELO.',
    'The Pickle King is the single top player at Platinum (1000) or above. Ranked computer opponents moved to match the new ranks.']],
  ['2.12.2', 'Faster ranking, softer curves, steady dives', [
    'Ranking up is faster: every rank needs a quarter less ELO - Silver 750, Gold 900, Platinum 1050, Diamond 1200, Ruby 1350, Champion 1500. You keep your ELO, so you may already be a rank higher.',
    'The Pickle King is now the single top player who is Platinum or above.',
    'Curve shots bend less (about 35 cm instead of almost 60 at full charge). The Banana signature move still curves big.',
    'Dives move at one steady speed instead of speeding up and flying at the ball.']],
  ['2.12.1', 'Effects shown on a court', [
    'Customize → Effects now turns the preview into a court: ball trails follow your serve over the net, point-win effects go off as you celebrate on court, and walkout effects come with you as you walk out onto the court.',
    'Every effect you click starts its own scene on a fresh court, so nothing from the last one is left over.']],
  ['2.12.0', 'Smoother dives and better effects', [
    'Dives are smoother: a push-off, a real fall with your free hand reaching for the court, a sliding landing, then rolling over, up onto hands and knees, one knee and back on your feet - no more snapping between poses. (The time it takes to get back up is the same.)',
    'Every effect is rebuilt: streaking sparks, real flames, billowing smoke, twinkling stars, fluttering confetti, fireworks with trails and crackle, branching lightning and soft glowing rings - for trails, point-win and walkout effects, hit effects and signature moves.']],
  ['2.11.2', 'Necklaces fixed, effect previews', [
    'Necklaces now rest on the base of the neck all the way round (they sat across the shoulders and back) and drop neatly onto the chest at the front.',
    'Customize → Effects plays your pick: a ball flies past with the trail, the point-win effect goes off as you celebrate, and the walkout effect surrounds you.']],
  ['2.11.1', 'Sock previews and gold designs', [
    'The Socks design pickers now show socks (they showed trousers), and the Paint splatter, Tiger, Flames, Lightning, Galaxy and Gold piping previews now draw.',
    'Gold Trim (tops) and Gold piping (bottoms and socks) are always gold, whatever design colour you pick.']],
  ['2.11.0', 'More bottoms and new leg designs', [
    'Five new bottoms: Bike shorts, Board shorts, Capris, Leggings and Track pants (Customize → Outfit).',
    'Bottoms and socks now have their own designs, made for legs: side stripe, three stripes, piping, colour block, two-tone, waistband & cuffs - plus Camo, Checker, Paint splatter, Tiger, Flames, Lightning, Galaxy and Gold piping from ranked packs.',
    'Fixed: the shirt designs on bottoms were cut off in hard lines on the legs.']],
  ['2.10.1', 'Stronger curves at full charge', [
    'Curve shots (Q / E) now bend more the harder you hit them. A fully charged curve - and a curved power drive - used to fly so fast that the bend and the sideways kick on the bounce barely showed.',
    'The curve still lands where you aim.']],
  ['2.10.0', 'Cosmetics for everything', [
    'New hair: Afro, Curls, Mohawk and Spiky. New headwear: party hat, headphones, cat ears, devil horns, viking helmet and a halo.',
    'Accessories (the old Extras tab): 6 kinds of glasses, 5 necklaces (gold, silver, pearls, Cuban link, medallion), earrings and watches. Necklaces now lie properly on whatever top you wear - the old chain floated off thick tops.',
    'Designs now work on your bottoms and socks too. New paddle patterns (Marble, Pixel, Sunset, Neon Grid, Tiger, Graffiti, Circuit, Hologram), a paddle edge colour and ball designs.',
    'New Effects tab: ball trails (Ice, Fire, Gold, Rainbow, Electric), point-win effects (Confetti, Sparks, Stars, Fireworks, Lightning, Royal shower) and walkout effects (Smoke, Sparkles, Flames, Aura, Storm). Plus 12 new emotes.',
    'Lots of it is free; the rest comes from ranked packs, which now hold 58 different rewards.',
    'Clothing and hair physics are gone - clothes stay neatly on the body.']],
  ['2.9.0', 'Ranked packs, new shoes and top designs', [
    'Ranked packs: from Gold up, every 8 ranked wins earns a pack of your rank (Gold, Platinum, Diamond, Ruby, Champion). Open them in Play → Ranked for 3 rewards each - higher ranks hold rarer ones. Duplicates turn into XP.',
    'New shoes: Hi-Top and Skate (free), plus Pro Court, Slip-On and Chunky Trainers from packs. Customize → Shoes now has its own tab with a close-up view.',
    'Colour every part of your shoes: upper, accent, sole and laces. Pack finishes: Patent, Metallic and Glow.',
    '22 top designs (Customize → Outfit → Top design) with their own colour: hoops, pinstripes, sash, chevrons and more for free, plus pack designs like Camo, Tie-Dye, Flames, Lightning, Galaxy, Holographic and Gold Trim.',
    'The Pickle King crown now sits properly on top of the head (it slipped down onto the forehead).']],
  ['2.8.6', 'More rank paddle smoke', [
    'Rank paddles (Gold to Champion) give off a little more smoke: more wisps round the rim and longer trails, still thin so they never hide the court.']],
  ['2.8.5', 'Shots go where you aim', [
    'A well-timed hit now goes exactly where you aim, even at full charge. Your timing used to turn the ball a few degrees, which sent full-power shots near the lines out.',
    'A clearly early or late release can still pull the ball off line, so timing still matters.']],
  ['2.8.4', 'Slower power-ups, fairer AI', [
    'Signature move meters fill more slowly for everyone, and the computer players fill theirs much more slowly than before: they no longer have their move ready before yours is half full.',
    'Computer players are no longer perfect every time: they sometimes mistime a shot or hit it off the sweet spot, and only their really clean hits charge their meter.',
    'Super Strike is much harder for computer players to return (a Legend now gets about 1 in 4 back, a Pro about 1 in 5).']],
  ['2.8.3', 'Full power serves', [
    'A full serve bar is now a full-power serve, not an "overcharged" wild one. Holding it to the top no longer sends serves long or wide: you will still miss now and then, but no more than in the green zone.',
    'The green zone is still the most accurate serve. The top of the bar now glows gold (full power) instead of red.']],
  ['2.8.2', 'Official singles serving again', [
    'Singles serving is back to the official rule: the server serves from the right on an even score and from the left on an odd score, so after a side out both players may change sides.']],
  ['2.8.1', 'Serve sides, rooftop lights', [
    'Singles: you and your opponent only change sides when the server wins a point. Losing your serve no longer moves anyone.',
    'City Rooftop: the string lights hang much higher, so they no longer glow in front of the court.']],
  ['2.8.0', 'Friends, spectating and ranked 2v2', [
    'Friends (Multiplayer -> Friends): everybody with an account is on your list. See who is online, who is queuing (and for what) and who is in a match.',
    'Spectate: click a friend who is playing and press Spectate to watch their match live. You follow them into their next match too. The player sees who is watching.',
    'A live online count on the home screen: how many players are on, in a match, and queuing for each mode.',
    'Ranked 2v2 has its own queue and its own rank (separate from 1v1), with its own leaderboard and its own Pickle King. Switch between Ranked 1v1 and Ranked 2v2 at the top of the Ranked screen. If the 2v2 queue is short on players, computer players fill the empty seats.',
    'Placement games no longer move your ELO: after your placement games your ELO and rank are set from how you did, so you start climbing from your real rank.',
    'Super Strike is now a laser: really fast, dead straight, and it always lands in the court wherever you aim.',
    'No more camera zoom on the server before a serve (or on match point), so aiming your serve is easier.',
    'Customize: click a locked colour, pattern, rank paddle or the crown to preview it on your player.']],
  ['2.7.1', 'DINK! Pickleball', [
    'The game has a name: DINK! Pickleball.',
    'Main menu: your player holds the paddle flat while bouncing the ball on it.',
    'Skin no longer shows through tops (the little skin-coloured specks on the chest of tight shirts).',
  ]],
  ['2.7.0', 'Rank smoke effects', [
    'Rank reward paddles now trail thin, curling wisps of smoke in their colour - gold, platinum, diamond, ruby or champion purple and gold - with little sparkles on the face. Swing and the smoke streaks behind the paddle.',
    'The Pickle King crown smokes too: gold and green wisps drift up from its points.',
    'The smoke is kept skinny so it never hides the court. Turn it off in Settings -> Rank effects (it is also off on Low graphics).']],
  ['2.6.1', 'New rank badges', [
    'Brand-new rank badges: Bronze, Silver and Gold medals (Gold with laurels), and from Platinum up 3D emblems with paddles - a Platinum plate, a Diamond gem, a Ruby gem with crossed paddles, a winged Champion shield.',
    'The Pickle King badge wears the crown.',
    'The pickleball on every badge has its holes laid out like a real ball.']],
  ['2.6.0', 'Seasons, rank rewards and the crown', [
    'Ranked seasons: each season is one calendar month. A new season squeezes high ELO back toward 1000 (2100 becomes 1550) and gives you 5 placement games. Your best rank each season is remembered.',
    'Rank reward paddles: Gold, Platinum, Diamond, Ruby and Champion finishes unlock for good when you reach that rank (Customize -> Paddle, or Ranked -> Rank rewards).',
    'The Pickle King crown: become the Pickle King once and the crown is yours to wear (Headwear).',
    'Tilt guard: after 3 ranked losses in a row, losses only cost half until you win again.',
    'First win of the day: +5 ELO and +100 XP.',
    'Ranked 2v2: switch an online lobby to Ranked when every seat is a player - each team\'s average ELO counts.']],
  ['2.5.0', 'Ranked: Bronze to Pickle King', [
    'New Ranked screen (Play -> Ranked): climb Bronze, Silver, Gold, Platinum, Diamond, Ruby and Champion with an ELO rating. Everyone starts at 500.',
    'The single highest player at 2000+ ELO is crowned the Pickle King - pass them and the crown is yours.',
    'Beating a stronger opponent is worth more. Your first 10 ranked games are placement games with bigger swings.',
    'Derank protection: you only drop a rank once you are 25 below it, a promotion gives you a 3-game shield, and a demotion lands you softly just under the old rank.',
    'Play ranked online, or ranked vs a CPU picked for your level (no account needed for CPU ranked).',
    'Your rank and ELO show on your profile card, in walkout intros and after every ranked match.']],
  ['2.4.2', 'Paint the lines', [
    'Your aim can now go right up to the lines (a ball that touches a line is in), so you can go for line shots. Close to the line, a shot can still drift out.',
    'On your serve you can aim onto the sideline, baseline and centreline - but not the kitchen line (a serve on it is a fault).']],
  ['2.4.1', 'Rulebook serving, faster Super Strike, aim stays in', [
    'Serving follows the official USA Pickleball rulebook again: in singles you serve from the right on an even score and from the left on an odd one; in doubles the serving team switches sides after each point it wins, and every game starts "0-0-2".',
    'Your aim stays inside the court, and on your serve it stays inside the diagonal service box you have to hit.',
    'Super Strike is much faster (about twice a normal hit).',
    'Freeze: you can now hit the ball while it hangs in the air.',
    'Kitchen battles are turned off.',
    'Online: nobody can serve until every player has finished loading.',
    'Fixed: the last match flashing up while the next one loads.',
    'The paddle face has no dark stripe any more, and the chain sits on your shirt instead of sinking into it.',
    'This update log!']],
  ['2.4.0', 'Smarter AI, running animations', [
    'The computer plays smarter: drop shots, cross-court dinks, angles into the open court, and better positioning. Amateur and up react and move a little faster.',
    'Running sideways now turns your player into a proper side run after about half a second.',
    'Clothes are fully matte, and skorts no longer show through dresses or long tops.']],
  ['2.3.1', 'Freeze anywhere', [
    'Freeze is used the moment you press F: the ball stops wherever it is for a second.',
    'The white outline and swoosh are gone from the paddle face.']],
  ['2.3.0', 'No timing bar', [
    'The timing bar is gone: hold to charge and let go when the ball arrives, judging it by eye. It is forgiving.']],
  ['2.2.2', 'Progress backup', [
    'Your progress has a safety copy, and Settings -> Progress lets you download or restore a backup file.']],
  ['2.2.1', 'Paddle patterns', [
    '13 paddle patterns (4 unlock with levels) with your own pattern colour.',
    'Imported 3D models are sized to a player and can never cover the court.',
    'Online, everyone sees their own ball colour. The indoor gym is less bright.']],
  ['2.2.0', 'The big one', [
    'Hold to charge your hits, plus a serve power bar with a green zone.',
    '2v2: with a CPU partner, against CPUs, or online lobbies for up to four players.',
    'Signature moves, personalities (nickname, titles, emotes, celebrations, walkout intros), ranked tiers, practice modes, gamepad support, rebindable keys and custom 3D models.']]
];
function whatsNewOpen() {
  const seen = S.seenVersion || '';
  const box = $('wnList'); box.innerHTML = '';
  for (const [v, title, items] of WHATS_NEW) {
    const sec = document.createElement('div'); sec.className = 'wnVer' + (!seen || vNewer(v, seen) ? ' new' : '');
    sec.innerHTML = '<div class="wnHead"><b>v' + v + '</b><span>' + esc0(title) + '</span>' + (!seen || vNewer(v, seen) ? '<em>NEW</em>' : '') + '</div><ul>' +
      items.map(t => '<li>' + esc0(t) + '</li>').join('') + '</ul>';
    box.appendChild(sec);
  }
  $('whatsNew').classList.add('on');
  S.seenVersion = GAME_VERSION; save();
}
function vNewer(a, b) {   // is version a newer than b ("2.4.1" vs "2.3.0")
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
function whatsNewMaybe() { if (S.seenVersion !== GAME_VERSION) whatsNewOpen(); }
$('wnClose').addEventListener('click', () => $('whatsNew').classList.remove('on'));
$('version').addEventListener('click', whatsNewOpen);
