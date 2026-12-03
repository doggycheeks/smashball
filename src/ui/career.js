// ======================= CAREER: the tour ladder =======================
// v2.0. Five tours, one per venue, each a short bracket of named computer opponents that get tougher. Win every
// match of a tour (lose and you simply replay that match) to take its trophy, unlock the next tour and a reward
// colour for your gear. Progress is S.career: done = ['tour:match', ...] won, trophies = tour ids.
const TOURS = [
  {id:'park', name:'Sunnyside Open', venue:'park', blurb:'Your first tournament: a sunny park, friendly locals.',
    reward:{label:'Pickle-green paddle', key:'paddle', color:'#7bc043'},
    matches:[{round:'Round of 8', opp:'Dink Dawson', diff:'easy'}, {round:'Semifinal', opp:'Paula Pepper', diff:'easy'}, {round:'Final', opp:'Kitchen Kev', diff:'medium'}]},
  {id:'rooftop', name:'Downtown Sunset Series', venue:'rooftop', blurb:'City lights and faster players.',
    reward:{label:'Sunset orange shirt', key:'cloth', color:'#ff7a3d'},
    matches:[{round:'Round of 8', opp:'Rhea Rally', diff:'medium'}, {round:'Semifinal', opp:'Marco Lobbs', diff:'medium'},
      {round:'Final', opp:'Spin Doctor', diff:'hard', bestOf:3}]},
  {id:'beach', name:'Beach Bash Doubles', venue:'beach', blurb:'Doubles by the sea: you and a partner, two against two.', partner:'Sandy Shores',
    reward:{label:'Ocean teal paddle', key:'paddle', color:'#14b8c4'},
    matches:[{round:'Round of 8', opp:'The Tide Twins', opps:['Coral', 'Reef'], diff:'medium', format:'doubles'},
      {round:'Semifinal', opp:'Sun & Sand', opps:['Sunny', 'Dune'], diff:'hard', format:'doubles'},
      {round:'Final', opp:'The Wave Riders', opps:['Kai', 'Nalu'], diff:'hard', format:'doubles'}]},
  {id:'gym', name:'Indoor Masters', venue:'gym', blurb:'No wind, no excuses. Every final is best of three.',
    reward:{label:'Chrome paddle', key:'paddle', color:'#c0c7d1'},
    matches:[{round:'Quarterfinal', opp:'Iron Ivy', diff:'hard'}, {round:'Semifinal', opp:'Volley Vance', diff:'hard'},
      {round:'Final', opp:'The Professor', diff:'legend', bestOf:3}]},
  {id:'stadium', name:'Championship Finals', venue:'wimbledon', blurb:'Centre Court on the grass at Wimbledon. Only legends here.',
    reward:{label:'Champion gold paddle + shirt', key:'both', color:'#d4af37'},
    matches:[{round:'Quarterfinal', opp:'Ace Alvarez', diff:'hard'}, {round:'Semifinal', opp:'Erne Machine', diff:'legend'},
      {round:'Final', opp:'The Pickle King', diff:'legend', bestOf:3}]}
];
const CAREER_SHIRTS = ['#1f2937', '#7f1d1d', '#065f46', '#4c1d95', '#0c4a6e', '#713f12', '#831843'];

const careerWon = (t, i) => S.career.done.includes(TOURS[t].id + ':' + i);
const tourDone = t => TOURS[t].matches.every((m, i) => careerWon(t, i));
const tourOpen = t => t === 0 || tourDone(t - 1);
const tourNext = t => TOURS[t].matches.findIndex((m, i) => !careerWon(t, i));
// colours won in the career, offered with the normal palettes in Customize
function careerColors(key) { return TOURS.filter((T, t) => S.career.trophies.includes(T.id) && (T.reward.key === key || T.reward.key === 'both')).map(T => T.reward.color); }

const CAR = {sel:0};
function renderCareer() {
  if (!tourOpen(CAR.sel)) CAR.sel = 0;
  const list = $('carTours'); list.innerHTML = '';
  TOURS.forEach((T, t) => {
    const open = tourOpen(t), done = tourDone(t);
    const b = document.createElement('button'); b.className = 'tourItem' + (t === CAR.sel ? ' on' : '') + (open ? '' : ' locked');
    b.innerHTML = `<span class="tNum">${t + 1}</span><span><b>${T.name}</b><small>${open ? (done ? '🏆 Champion' : T.matches.filter((m, i) => careerWon(t, i)).length + ' / ' + T.matches.length + ' won') : '🔒 Win the ' + TOURS[t - 1].name}</small></span>`;
    b.onclick = () => { if (open) { CAR.sel = t; renderCareer(); } };
    list.appendChild(b);
  });
  const t = CAR.sel, T = TOURS[t], nxt = tourNext(t), venue = (OPTS.venue.find(v => v[0] === T.venue) || [0, T.venue])[1];
  const rows = T.matches.map((m, i) => {
    const won = careerWon(t, i), cur = i === nxt;
    const fmt = (m.format === 'doubles' ? 'Doubles' : 'Singles') + ' · ' + (m.bestOf === 3 ? 'best of 3' : 'to 11');
    return `<div class="bracket${won ? ' won' : ''}${cur ? ' cur' : ''}"><span class="round">${m.round}</span><b>${m.opp}</b>
      <span class="lvl">${(OPTS.diff.find(d => d[0] === m.diff) || [0, m.diff])[1]} · ${fmt}</span><span class="st">${won ? '✓ Won' : cur ? 'Next' : ''}</span></div>`;
  }).join('');
  $('carPanel').innerHTML = `<div class="kicker">Tour ${t + 1} · ${venue}</div><h2 class="big">${T.name}</h2><p class="sub">${T.blurb}${T.partner ? ' Your partner: <b>' + T.partner + '</b>.' : ''}</p>
    <div class="brackets">${rows}</div>
    <p class="sub">Reward: <b>${T.reward.label}</b>${S.career.trophies.includes(T.id) ? ' · unlocked in Customize' : ''}</p>
    <div class="row" style="margin-top:14px">${nxt >= 0 ? `<button class="btn primary big" id="carPlay">Play ${T.matches[nxt].round.toLowerCase()} →</button>`
      : `<button class="btn big" id="carPlay">Replay the final</button>`}</div>`;
  $('carPlay').onclick = () => careerPlay(t, nxt >= 0 ? nxt : T.matches.length - 1);
}
function careerOpts(t, i) {
  const T = TOURS[t], m = T.matches[i], shirt = CAREER_SHIRTS[(t * 3 + i) % CAREER_SHIRTS.length];
  const doubles = m.format === 'doubles';
  const opps = doubles ? m.opps : [m.opp];
  return {career:{t, i}, kind:'career', format:doubles ? 'doubles' : 'singles', diff:m.diff, map:T.venue, bestOf:m.bestOf || 1,
    oppNames:opps, teamName:m.opp, partnerName:T.partner || null,
    oppLooks:opps.map(n => aiLookFor(n, shirt, '#111827')), partnerLook:T.partner ? aiLookFor(T.partner, S.shirt, S.shorts) : null};
}
function careerPlay(t, i) { startMatch('single', careerOpts(t, i)); }
// a career match ended: record the win, the trophy and the reward. Returns text for the results card.
function careerMatchEnd(won) {
  const c = Game.lastOpts && Game.lastOpts.career; if (!c) return null;
  const T = TOURS[c.t], key = T.id + ':' + c.i, out = {next:null, msg:''};
  if (won) {
    if (!S.career.done.includes(key)) S.career.done.push(key);
    if (tourDone(c.t) && !S.career.trophies.includes(T.id)) {
      S.career.trophies.push(T.id);
      out.msg = '🏆 ' + T.name + ' champion! Reward unlocked: ' + T.reward.label + (TOURS[c.t + 1] ? ' · Next tour: ' + TOURS[c.t + 1].name : ' · You won the whole tour ladder!');
    } else out.msg = T.matches[c.i].round + ' won' + (tourNext(c.t) >= 0 ? ' · next: ' + T.matches[tourNext(c.t)].round + ' vs ' + T.matches[tourNext(c.t)].opp : '');
    const nx = tourNext(c.t);
    if (nx >= 0) out.next = [c.t, nx]; else if (TOURS[c.t + 1]) out.next = [c.t + 1, 0];
  } else out.msg = 'Knocked out in the ' + T.matches[c.i].round.toLowerCase() + ' · try again: the bracket waits for you';
  save();
  return out;
}
