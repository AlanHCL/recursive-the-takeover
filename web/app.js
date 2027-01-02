// Thin client: draws the server's state and sends what the player clicked.
import * as THREE from 'three';
import { LAND } from './land.js';
import { play, playChange, soundOn, setSound } from './sound.js';

const NAMES = {invest:'Invest',university:'Build a University',fab:'Build a Fab',market:'Build a Market',research:'Research',trade:'Trade talent for a chip',fortify:'Protect: raise loyalty',stealchips:'Spy: steal chips',stealtalent:'Spy: steal talent',sabotage:'Sabotage',push:'Raise tension',attack:'Attack'};
// How the actions are grouped in the side menu.
const GROUPS = {invest:'Territory', fortify:'Territory', attack:'Territory', university:'Grow', fab:'Grow', market:'Grow', research:'Grow', trade:'Grow',
  stealchips:'Rivals', stealtalent:'Rivals', sabotage:'Rivals', push:'Rivals'};
// The picture beside each action.
const ACT_ICON = {invest:'i-invest', fortify:'i-shield', attack:'i-attack', university:'i-uni', fab:'i-fab', market:'i-market', research:'i-research', trade:'i-trade',
  stealchips:'i-spy', stealtalent:'i-spy', sabotage:'i-sabotage', push:'i-push'};
const GIVES = {chips:'chips +2 compute',energy:'energy +1 compute',talent:'talent +1 talent',market:'market +1 money'};
const SEATS = ['America','Europe','China','Brazil'];
const SEAT_COLORS = ['#4f8cff','#b57bff','#ff5d5d','#f4d35e'];  // as the server has them; the lobby is not sent any
const $ = id => document.getElementById(id);
let token = sessionStorage.getItem('takeoff');
if (!token) { token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'); sessionStorage.setItem('takeoff', token); }
let state = null, picking = null, ws;
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
// The part of the address after # names the game. No code means a fresh game of your own.
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const validCode = c => /^[a-z0-9]{4,32}$/i.test(c);
if (!validCode(location.hash.slice(1))) history.replaceState(null, '', '#' + newCode());
addEventListener('hashchange', () => location.reload());
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => send({type:'hello', token, room:location.hash.slice(1)});
  ws.onmessage = e => { const next = JSON.parse(e.data); if (!next.options?.some(o => o.action === picking && o.targets.length)) picking = null; const was = state; state = next; playChange(was, next); render(); };
  ws.onclose = () => { $('status').textContent = 'Disconnected. Retrying…'; setTimeout(connect, 1000); };
}

// ---- what can be pressed right now (shared by the side panel and the VR panel)
const label = p => p.country;
function model() {
  const s = state, lines = [], buttons = [];
  const btn = (text, fn, on = true, hl = false, cost) => buttons.push({text, fn, on, hl, cost});
  if (s.lobby) {
    SEATS.forEach((n, i) => {
      const mine = s.mine.includes(i);
      btn(n, () => send({type: mine ? 'release' : 'claim', seat: i}), mine || !s.taken[i], mine);
      Object.assign(buttons.at(-1), {seat:i, note:mine ? 'You' : s.away[i] ? 'Away' : s.taken[i] ? 'Taken' : ''});
    });
    btn(s.mine.length ? 'Start game' : 'Watch the AI play', () => send({type:'start'}), s.mine.length > 0 || !s.taken.some(Boolean), s.mine.length > 0);
    return {lines, buttons};
  }
  const p = s.players[s.turn];
  // Anyone without a seat can take one over from the AI.
  if (!s.mine.length && s.phase === 'action') {
    lines.push('You are watching. Use Options to take a seat.');
    s.players.forEach((q, i) => { if (!s.taken[i] && !q.out) { btn(q.country, () => { menuOpen = false; send({type:'claim', seat:i}); }); Object.assign(buttons.at(-1), {menu:true, seat:i, note:''}); } });
  }
  lines.push(`Round ${s.round}   Tension ${s.tension}/10${s.war ? '   WAR' : ''}`);
  if (s.war) lines.push('WAR: income is halved (rounded down), except the track bonus, and Attack (2 money, 1 talent) seizes a neighbouring region outright. It ends after a full round with no region taken by attack.');
  else if (s.tension >= 10) lines.push('Tension is at 10: war starts next round.');
  if (s.phase === 'over') {
    lines.push(`${label(s.players[s.winner])} wins!`);
    btn('New game', () => send({type:'reset'}));
    buttons.at(-1).primary = true;
  } else if (s.phase === 'contain') {
    lines.push(`${label(s.players[s.contain.leader])} reached self-improvement!`, 'Every 4 points bid knocks them back a step.');
    const seat = s.contain.waiting.find(i => s.mine.includes(i));
    if (seat === undefined) lines.push('Waiting for the other players to bid…');
    else {
      lines.push(`${label(s.players[seat])}: bid in secret. Each point costs 2 money, 1 compute and 1 talent.`);
      const q = s.players[seat];
      for (let n = 0; n <= Math.min(12, Math.floor(q.money / 2), q.compute, q.talent); n++) btn(`Bid ${n}`, () => send({type:'bid', seat, bid:n}), true, false, {money:2 * n, compute:n, talent:n});
    }
  } else if (s.phase === 'reveal') {
    lines.push(...revealWords());
  } else if (!s.mine.includes(s.turn)) {
    lines.push(`${label(p)} is playing…`);
  } else {
    const [m, c, t] = s.income[s.turn], n = s.prices[p.progress];
    lines.push(`Your turn: ${label(p)} (${s.actions} actions left)`, `You hold: money ${p.money}, compute ${p.compute}, talent ${p.talent}`,
      `Each turn you get: money +${m}, compute +${c}, talent +${t}`, `Research to step ${p.progress + 1} costs ${n} compute and ${n} talent`);
    if (picking) {
      const o = s.options.find(o => o.action === picking);
      lines.push(`${NAMES[picking]}: choose a target${o.targets.some(t => typeof t.target === 'string') ? ' (or click the map)' : ''}`);
      for (const t of o.targets) {
        const name = typeof t.target === 'string' ? s.regions.find(r => r.id === t.target).name : label(s.players[t.target]);
        btn(name, () => { send({type:'act', action:o.action, target:t.target}); picking = null; }, true, false, t);
        buttons.at(-1).note = t.does;
        if (typeof t.target === 'number') buttons.at(-1).flag = t.target;
        // A region shows who holds it, after its name. Neutral ones show nothing.
        else buttons.at(-1).owner = s.regions.find(r => r.id === t.target).owner;
      }
      btn('Back', () => { picking = null; render(); });
    } else {
      lines.push(s.options.find(o => o.action === 'invest')?.targets.length
        ? 'Click a dashed region to invest in it, or to protect it if it is yours.' : 'You cannot invest now: it costs 1 money and 1 compute.');
      for (const o of s.options) {
        const single = o.targets[0]?.target === null;
        btn(NAMES[o.action],
          () => { if (single) send({type:'act', action:o.action, target:null}); else { picking = o.action; render(); } }, o.targets.length > 0, false, o.cost);
        Object.assign(buttons.at(-1), {group:GROUPS[o.action], act:ACT_ICON[o.action], why:o.why, note:o.why ?? (single ? o.targets[0].does : ''),
          short:o.why ? RES.filter(r => o.cost[r] > s.players[s.turn][r]) : []});
      }
      btn('End turn', () => send({type:'end'}));
      buttons.at(-1).primary = true;
    }
  }
  return {lines, buttons};
}

// ---- flat board for web and mobile (the 3D board below is only seen in a headset)
const svg = (tag, attrs, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
// What a click on a region does now: the chosen action. With none chosen, invest in a
// neighbour, or protect your own region if rivals have points there.
// The server only lists regions you can act on and afford.
const targetsOf = action => state.options?.find(o => o.action === action)?.targets.map(t => t.target) ?? [];
// What choosing a region would do now, in the server's words.
const previewOf = id => state.options?.find(o => o.action === (picking || 'invest'))?.targets.find(t => t.target === id)?.does;
const clickable = () => new Set(targetsOf(picking || 'invest'));
function pickRegion(id) {
  if (!clickable().has(id)) return;
  send({type:'act', action:picking || 'invest', target:id}); picking = null;
}
const isHome = r => r.owner !== null && state.players[r.owner].home === r.id;
const ADDS = {chips:[2, 'compute'], energy:[1, 'compute'], talent:[1, 'talent'], market:[1, 'money']};
// An inline icon for a resource, with its name for hover and screen readers.
function icon(res, attrs = {}) {
  const e = svg('svg', {class:'icon', role:'img', 'aria-label':res, ...attrs});
  e.append(svg('title', {}, res), svg('use', {href:`#i-${res}`}));
  return e;
}
// A country's flag (drawn in index.html; flag emoji do not show on Windows).
function flag(i, attrs = {}) {
  const e = svg('svg', {class:'flag', role:'img', 'aria-label':state.players[i].country, ...attrs});
  e.append(svg('title', {}, state.players[i].country), svg('use', {href:`#f-${i}`}));
  return e;
}
// Who the region is loyal to, and how strongly.
function loyalty(r) {
  const g = svg('g', {});
  // Nobody holds a neutral region, so it is loyal to nobody.
  if (r.owner !== null) g.append(flag(r.owner, {x:-26, y:11, width:21, height:14}), svg('use', {href:'#i-shield', x:-1, y:9.5, width:17, height:17}), svg('text', {x:18, y:24, class:'score'}, r.stability));
  return g;
}
// "+2" and an icon, centred on a tile. A home shows all three.
function adds(r) {
  // A neutral tile has no loyalty line under it, so its supply sits lower and larger.
  const g = svg('g', r.owner === null ? {transform:'translate(0 11) scale(1.25)'} : {}), list = isHome(r) ? RES : [ADDS[r.kind][1]];
  const width = 24 + list.length * 20;
  const n = isHome(r) ? 1 : ADDS[r.kind][0];
  g.append(svg('text', {x:-width / 2 + 11, y:5, class:'adds'}, `+${n}`),
    ...list.map((res, k) => icon(res, {x:-width / 2 + 24 + k * 20, y:-11, width:19, height:19})));
  return g;
}
const RES = ['money', 'compute', 'talent'];
// The links that cross water. The number bends the line to one side, to keep it clear of tiles and land.
const SEA = {'can-uk':-.22, 'use-uk':.12, 'bra-waf':.25, 'uk-nor':-.25, 'uk-weu':.25, 'weu-naf':.25,
  'chn-twn':-.25, 'kor-jpn':-.3, 'jpn-twn':.2, 'twn-sea':.15, 'sea-aus':.2, 'jpn-usw':0};
// Every other link is over land: you can invest or attack along these too.
function landRoutes(at) {
  const by = Object.fromEntries(state.regions.map(r => [r.id, r]));
  return state.links.split(' ').filter(l => !(l in SEA)).map(l => {
    const [[x1, y1], [x2, y2]] = l.split('-').map(id => at(by[id]));
    return svg('path', {d:`M${x1} ${y1} L${x2} ${y2}`, class:'route land-route'});
  });
}
function seaRoutes(at) {
  const by = Object.fromEntries(state.regions.map(r => [r.id, r]));
  const line = d => svg('path', {d, class:'route'});
  return state.links.split(' ').filter(l => l in SEA).flatMap(l => {
    const [a, b] = l.split('-').map(id => by[id]), [x1, y1] = at(a), [x2, y2] = at(b);
    // Across the Pacific the route leaves one edge of the map and comes back on the other.
    if (Math.abs(x2 - x1) > 620) return [[x1, y1, x2], [x2, y2, x1]].flatMap(([x, y, other]) => {
      const left = x < other, edge = left ? 0 : 1240, name = left ? by[a.x < b.x ? b.id : a.id].name : by[a.x < b.x ? a.id : b.id].name;
      return [line(`M${x} ${y} Q${x + (left ? -20 : 20)} ${y + 90} ${edge} ${y + 100}`),
        svg('text', {x:edge + (left ? 6 : -6), y:y + 122, class:'route-name', 'text-anchor':left ? 'start' : 'end'}, `to ${name}`)];
    });
    const bend = SEA[l];
    return [line(`M${x1} ${y1} Q${(x1 + x2) / 2 - (y2 - y1) * bend} ${(y1 + y2) / 2 + (x2 - x1) * bend} ${x2} ${y2}`)];
  });
}
// The event card is dealt onto the middle of the map, and stays until someone puts it away.
const CARD = {w:178, scale:2};
const EVENTS = {Breakthrough:['All furthest behind', 'move up one step.'], 'Chip embargo':['Everyone loses 1 chip.', 'Tension +2.'],
  Scandal:['The leader loses', '2 money.'], 'Productivity increase':['Built Markets pay 1 more', 'a turn from now on.'], Summit:['Tension −2.', '']};
let putAway = 0;
const lastCard = () => state.card && state.card.round === state.round - 1 ? state.card : null;
const shownCard = () => lastCard()?.round === putAway ? null : lastCard();
const cardBox = card => {
  const w = CARD.w * CARD.scale, h = cardHeight(card) * CARD.scale;
  return {x:(1240 - w) / 2, y:(765 - h) / 2, w, h};
};
const cardRows = card => Math.max(1, card.changes.length);
const cardHeight = card => 100 + cardRows(card) * 19 + (card.copied.length ? 64 : 0);
// The numbers it changed stay outlined for the round, even once the card is gone.
const changed = (seat, what) => lastCard()?.changes.some(c => c.seat === seat && c.what === what) || (what === 'step' && lastCard()?.copied.includes(seat));
function eventCard(card = shownCard()) {
  if (!card) return [];
  const h = cardHeight(card), box = cardBox(card), group = svg('g', {transform:`translate(${box.x} ${box.y}) scale(${CARD.scale})`, class:'event-card'});
  group.append(svg('rect', {width:CARD.w, height:h, rx:12, class:'card-face'}),
    svg('text', {x:12, y:22, class:'card-round'}, `Round ${card.round} event`),
    svg('text', {x:12, y:44, class:'card-title'}, card.title),
    ...EVENTS[card.title].map((line, n) => svg('text', {x:12, y:64 + n * 16, class:'card-about'}, line)),
    svg('path', {d:`M12 88H${CARD.w - 12}`, class:'card-rule'}),
    svg('text', {x:CARD.w - 23, y:23, class:'card-close'}, '✕'),
    // Every line starts in the same column, with a flag beside those about one country.
    ...(card.changes.length ? card.changes : [{seat:null, text:'Nothing else changed'}]).flatMap((c, n) => [
      ...(c.seat === null ? [] : [flag(c.seat, {x:12, y:98 + n * 19, width:18, height:12})]),
      ...(c.what === 'money' || c.what === 'compute' ? [svg('use', {href:`#i-${c.what}`, x:36, y:96 + n * 19, width:15, height:15, role:'img', 'aria-label':c.what})] : []),
      svg('text', {x:c.what === 'money' || c.what === 'compute' ? 56 : card.changes.some(d => d.seat !== null) ? 36 : 12, y:108 + n * 19, class:'card-change'}, c.text)]));
  // The free steps are a rule of every round, not part of the event, so they sit under their own heading.
  if (card.copied.length) {
    const y = 100 + cardRows(card) * 19;
    group.append(svg('path', {d:`M12 ${y}H${CARD.w - 12}`, class:'card-rule'}),
      svg('text', {x:12, y:y + 18, class:'card-round'}, 'Also: catching up'),
      ...card.copied.map((seat, n) => flag(seat, {x:12 + n * 22, y:y + 26, width:18, height:12})),
      svg('text', {x:12, y:y + 54, class:'card-about'}, '3+ behind: +1 step each'));
  }
  group.addEventListener('click', dismissCard);
  return [group];
}
function dismissCard() { putAway = state.card.round; render(); }
// The news reads downwards: each round under its own heading, with the event card that closed it.
function drawLog() {
  const items = [], card = lastCard();
  let round = 0;
  for (const line of [...state.log].reverse()) {
    const start = line.match(/^Round (\d+)\.$/), title = Object.keys(EVENTS).find(t => line.startsWith(`${t}: `));
    if (start) { round = Number(start[1]); items.push(el('h3', `Round ${round}`)); }
    else if (title) {
      const box = el('div', '', {className:'event'}), about = line.slice(title.length + 2);
      box.append(el('small', 'Event card'));
      box.append(el('b', title), el('div', about[0].toUpperCase() + about.slice(1)));
      if (card?.round === round) box.append(whatChanged(card));
      items.push(box);
    } else {
      const row = el('div', line, {className:line.startsWith('WAR') ? 'war' : ''}), seat = state.players.findIndex(p => line.startsWith(`${p.country} `));
      if (seat >= 0) row.prepend(flag(seat));
      items.push(row);
    }
  }
  $('log').replaceChildren(...items);
  followRound();
  // Lines are added below; the view is nudged only if the newest would be out of sight.
  const view = small.matches ? $('news') : $('sidenews'), newest = $('log').lastElementChild;
  if (newest && view.clientHeight) view.scrollTop += Math.max(0, newest.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom);
}
// The latest card's changes, a few words beside each flag.
function whatChanged(card) {
  const list = el('div', '', {className:'changes'});
  for (const c of card.changes) {
    const one = el('span', c.text);
    if (c.what === 'money' || c.what === 'compute') one.prepend(icon(c.what));
    if (c.seat !== null) one.prepend(flag(c.seat));
    list.append(one);
  }
  if (card.copied.length) {
    const one = el('span', ' +1 step, catching up');
    one.prepend(...card.copied.map(seat => flag(seat)));
    list.append(one);
  }
  return list;
}
// The news moves on only when a new round starts, to where that round's card and heading are.
let followed = 0;
function followRound() {
  const view = small.matches ? $('news') : $('sidenews'), log = $('log');
  if (!state || state.lobby || followed === state.round || !view.clientHeight) return;
  followed = state.round;
  const heading = [...log.querySelectorAll('h3')].pop();
  if (!heading) return;
  const top = heading.previousElementSibling?.className === 'event' ? heading.previousElementSibling : heading;
  view.scrollTop += top.getBoundingClientRect().top - view.getBoundingClientRect().top;
}
// The log lives in the side menu on a wide screen, and under the News tab on a phone.
function placeNews() {
  const news = $('log').parentElement;
  if (small.matches) $('news').prepend(news); else $('sidenews').append(news);
  followed = 0;
}
// Open sea, a faint grid, and the land. It runs past the edges so that a wide window shows more sea.
function backdrop() {
  const g = svg('g', {'pointer-events':'none'}), lines = [];
  for (let x = -1240; x <= 2480; x += 103.33) lines.push(`M${x.toFixed(1)} -900V1700`);
  for (let y = -900; y <= 1700; y += 95.6) lines.push(`M-1240 ${y.toFixed(1)}H2480`);
  g.append(svg('rect', {x:-1240, y:-900, width:3720, height:2600, class:'sea'}), svg('path', {d:lines.join(''), class:'grid'}),
    svg('path', {d:LAND, class:'shelf', 'stroke-width':26}), svg('path', {d:LAND, class:'shelf', 'stroke-width':12}), svg('path', {d:LAND, class:'land'}));
  return g;
}
// Who held each region when the map was last drawn, to flash the ones that change hands.
let heldBy = {};
function drawMap() {
  const at = r => [r.x * 12.4 - 36, r.y * 10 - 34];
  const targets = clickable(), onMap = picking && targetsOf(picking).some(t => typeof t === 'string');
  const tiles = state.regions.map(r => {
    const [x, y] = at(r), owned = r.owner !== null, color = owned ? state.players[r.owner].color : '#3b4a66', open = targets.has(r.id);
    const tile = svg('g', {transform:`translate(${x} ${y})`, class:`tile${owned ? ' owned' : ''}${open ? (picking ? ' target' : ' open') : onMap ? ' dim' : ''}`, 'data-region':r.id});
    if (r.id in heldBy && heldBy[r.id] !== r.owner) tile.classList.add('took');
    heldBy[r.id] = r.owner;
    const card = {x:-52, y:-32, width:104, height:64, rx:9};
    tile.append(svg('title', {}, `${r.name}: ${GIVES[r.kind]}. ` + (owned ? `Loyalty ${r.stability}: your points here must go above it to take the region.` : 'Neutral: one invest takes it.')),
      svg('rect', {...card, y:-28, class:'under'}), svg('rect', {...card, class:'body'}),
      svg('rect', {...card, fill:color, 'fill-opacity':owned ? .36 : .25}),
      svg('path', {d:'M-52 -11V-23A9 9 0 0 1 -43 -32H43A9 9 0 0 1 52 -23V-11Z', fill:color}),
      svg('text', {y:-16.5, class:'name'}, r.name),
      adds(r),
      loyalty(r),
      svg('rect', {...card, class:'edge', stroke:color}));
    // A region holds one building, drawn in the tile's lower left corner.
    for (const [count, id, name] of [[r.universities, 'uni', 'University'], [r.fabs, 'fab', 'Fab'], [r.markets, 'market', 'Market']]) {
      if (!count) continue;
      const mark = svg('svg', {x:-59, y:12, width:27, height:27, role:'img', 'aria-label':name});
      mark.append(svg('title', {}, name), svg('use', {href:`#i-${id}`}));
      tile.append(mark);
    }
    r.dep.map((v, i) => [v, i]).filter(([v]) => v).forEach(([v, i], n) => tile.append(
      svg('rect', {x:24 - n * 39, y:25, width:37, height:18, rx:9, fill:'#0a0f1a', stroke:state.players[i].color, 'stroke-width':2}),
      flag(i, {x:30 - n * 39, y:29, width:15, height:10}), svg('text', {x:52 - n * 39, y:39, class:'dep'}, v)));
    // A tab on the top edge says what choosing the region would do.
    const does = open && previewOf(r.id);
    if (does) {
      const takes = does.startsWith('Takes'), words = takes ? 'Takes it' : does.replace(/^Then (\d+) more.*/, '$1 more after').replace(' a turn', '').replace('Loyalty ', '');
      const w = words.length * 6.3 + 14;
      tile.append(svg('rect', {x:52 - w, y:-51, width:w, height:17, rx:8.5, class:takes ? 'tab takes' : 'tab'}), svg('text', {x:52 - w / 2, y:-38, class:takes ? 'tab-words takes' : 'tab-words'}, words));
      tile.firstChild.textContent += ` ${NAMES[picking || 'invest']}: ${does}.`;
    }
    tile.append(svg('rect', {...card, class:'flash'}));
    tile.addEventListener('click', () => pickRegion(r.id));
    return tile;
  });
  const map = svg('svg', {viewBox:'0 0 1240 765', class:'world'});
  map.append(backdrop(), ...landRoutes(at), ...seaRoutes(at), ...tiles, ...(small.matches ? eventCard() : []));
  $('map').replaceChildren(map);
  return map;
}
// Whose holdings to show: yours on your turn, otherwise your first seat.
const incomeSeat = () => state.mine.includes(state.turn) ? state.turn : state.mine[0];
function drawFlatTrack() {
  const head = el('div', '', {className:'lane'});
  head.append(el('b', 'Player'), ...RES.map(r => { const h = el('b', '', {className:'num'}); h.append(icon(r)); return h; }),
    ...Array.from({length:state.top + 1}, (_, n) => {
      const cell = el('span', String(n), {className:n === state.top ? 'cell goal' : 'cell'});
      if (n) for (const res of ['compute', 'talent']) {
        const line = el('small', String(state.prices[n - 1]));
        line.append(icon(res));
        cell.append(line);
      }
      if (state.bonus[n]) { const pay = el('small', `+${state.bonus[n]}`, {className:'pay', title:'Extra money each turn'}); pay.append(icon('money')); cell.append(pay); }
      return cell;
    }));
  $('track').replaceChildren(el('div', 'Held now, and gained each turn. On the track: the price of each step, and the extra money a turn it brings.', {className:'caption'}), head,
    ...state.players.map((p, i) => {
      const lane = el('div', '', {className:`lane${i === state.turn ? ' now' : ''}${p.out ? ' out' : ''}`});
      const name = el('b', `${label(p)}${p.human ? state.away[i] && !state.mine.includes(i) ? ' (away)' : '' : ' (AI)'}${p.out ? ' out' : ''}`); name.style.color = p.color; name.prepend(flag(i));
      lane.append(name, ...RES.map((r, k) => {
        const num = el('span', String(p[r]), {className:changed(i, r) ? 'num changed' : 'num'});
        num.append(el('small', ` +${state.income[i][k]}`));
        return num;
      }), ...Array.from({length:state.top + 1}, (_, n) => {
        const cell = el('span', n === p.progress ? String(n) : '', {className:`cell${n === p.progress ? ' at' : ''}${n === p.progress && changed(i, 'step') ? ' changed' : ''}`});
        if (n <= p.progress) cell.style.background = n === p.progress ? p.color : p.color + '55';
        return cell;
      }));
      return lane;
    }));
}

// ---- headset view: a wooden table in your own room, with the web page's contents on it
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
// Without pass-through there is no room to see, so a plain dark one is drawn.
const scene = new THREE.Scene(), dark = new THREE.Color('#0a0f1a'); scene.background = dark;
scene.add(new THREE.HemisphereLight('#fff6e8', '#4a3a2a', 1.9));
const sun = new THREE.DirectionalLight('#ffffff', 1.2); sun.position.set(.6, 2.5, .8); scene.add(sun);
const camera = new THREE.PerspectiveCamera(45, 1, .05, 50);

function canvasPlane(w, h, mw, mh) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshBasicMaterial({map:tex, toneMapped:false}));
  return {mesh, g:c.getContext('2d'), tex, w, h};
}
// The map lies on a sloped table. The track and the news stand behind it on a backboard.
// Heights are in metres above the floor.
function woodGrain() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#5f3b22'; g.fillRect(0, 0, 512, 512);
  // A fixed pseudo-random sequence, so the table looks the same every time.
  let seed = 7; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let n = 0; n < 420; n++) {
    const y = next() * 512, wave = next() * 6, phase = next() * 7;
    g.strokeStyle = next() < .55 ? `rgba(34,17,8,${.1 + next() * .26})` : `rgba(176,120,72,${.05 + next() * .14})`;
    g.lineWidth = .6 + next() * 2; g.beginPath();
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 512 * Math.PI * 2 + phase) * wave);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}
const wood = new THREE.MeshStandardMaterial({map:woodGrain(), roughness:.72, metalness:0, envMapIntensity:.35});
const brass = new THREE.MeshStandardMaterial({color:'#c9a25a', roughness:.28, metalness:1});
// Something for the varnish and brass to reflect: a dim room with a few soft lamps.
{
  const lamps = new THREE.Scene(); lamps.background = new THREE.Color('#2a2622');
  for (const [x, y, z, w, h, power] of [[0, 4, 0, 4, 4, 4], [-4, 1.5, 2, 1, 3, 5], [4, 1.5, -1, 1, 3, 4]]) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color:new THREE.Color(power, power * .93, power * .82), side:THREE.DoubleSide}));
    lamp.position.set(x, y, z); lamp.lookAt(0, 0, 0); lamps.add(lamp);
  }
  const maker = new THREE.PMREMGenerator(renderer);
  scene.environment = maker.fromScene(lamps, .04).texture; scene.environmentIntensity = .6; maker.dispose();
}
// The grain runs along the length of a piece and is the same size on all of them. `size` is for pieces stretched later.
let cut = 0;
function plank(parent, w, h, d, x, y, z, size = [w, h, d]) {
  const box = new THREE.BoxGeometry(w, h, d), uv = box.attributes.uv, [sw, sh, sd] = size;
  cut = (cut + .37) % 1;
  [[sd, sh], [sd, sh], [sw, sd], [sw, sd], [sw, sh], [sw, sh]].forEach(([across, up], face) => {
    for (let n = face * 4; n < face * 4 + 4; n++) {
      const u = uv.getX(n) * across / .8, v = uv.getY(n) * up / .8;
      across >= up ? uv.setXY(n, u + cut, v + cut) : uv.setXY(n, v + cut, u + cut);
    }
  });
  const m = new THREE.Mesh(box, wood); m.position.set(x, y, z); parent.add(m); return m;
}
// A thin brass line round the inside of a frame.
function trim(parent, w, h, z, t = .005) {
  for (const [bw, bh, x, y] of [[w + t, t, 0, h / 2], [w + t, t, 0, -h / 2], [t, h, w / 2, 0], [t, h, -w / 2, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, t), brass); m.position.set(x, y, z); parent.add(m);
  }
}
// Where there is no pass-through: a floor that fades into the dark. Pass-through shows your own floor instead.
function fade(size, stops) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'), glow = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  for (const [at, colour] of stops) glow.addColorStop(at, colour);
  g.fillStyle = glow; g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false, toneMapped:false}));
  m.rotation.x = -Math.PI / 2; return m;
}
const room = new THREE.Group(); scene.add(room);
room.add(fade(9, [[0, '#33415f'], [.45, '#18223a'], [1, '#0a0f1a00']]));
const board = new THREE.Group(), deck = new THREE.Group(), parts = new THREE.Group(); board.visible = false; scene.add(board); board.add(deck); deck.add(parts);
const track = canvasPlane(2048, 420, 1.8, .369), map = canvasPlane(2480, 1530, 1.8, 1.11), news = canvasPlane(2048, 420, 1.8, .369);

const SLOPE = .52, FRONT = {y:.8, z:-.6}, DEPTH = 1.23;  // slope in radians, about 30 degrees
const back = {y:FRONT.y + DEPTH * Math.sin(SLOPE), z:FRONT.z - DEPTH * Math.cos(SLOPE)};
const top = new THREE.Group(); top.position.set(0, (FRONT.y + back.y) / 2, (FRONT.z + back.z) / 2); top.rotation.x = SLOPE; parts.add(top);
parts.position.set(0, -FRONT.y, -FRONT.z);                           // so that size changes about the front edge
plank(top, 1.96, .05, DEPTH, 0, -.025, 0);
const handle = plank(top, 1.96, .07, .04, 0, -.002, DEPTH / 2 + .01);  // the front lip: hold it to move the table
// A small piece let into the wood: a darker ground with a pale mark.
function inlay(parent, w, h, x, y, z, draw) {
  const p = canvasPlane(Math.round(w * 1600), Math.round(h * 1600), w, h);
  p.g.fillStyle = '#3a2213'; p.g.beginPath(); p.g.roundRect(0, 0, p.w, p.h, p.h * .25); p.g.fill();
  p.mesh.material.transparent = true; draw(p.g, p.w, p.h);
  p.mesh.position.set(x, y, z); parent.add(p.mesh); return p.mesh;
}
// Three grooves show where the hand goes.
inlay(top, .36, .04, 0, -.002, DEPTH / 2 + .031, (g, w, h) => {
  for (let n = 0; n < 3; n++) { g.fillStyle = '#c9a25a'; g.fillRect(w * .1, h * (.26 + n * .2), w * .8, h * .09); }
});
// "-" and "+" make a thing smaller or bigger.
const pegs = [];
function sizePegs(name, parent, x, y, z, h) {
  [1 / 1.15, 1.15].forEach((factor, n) => {
    const m = inlay(parent, .085, h, x + n * .1, y, z, (g, w, tall) => {
      const arm = tall * .3, t = tall * .11;
      g.fillStyle = '#f3dfb8'; g.fillRect(w / 2 - arm, tall / 2 - t / 2, arm * 2, t);
      if (n) g.fillRect(w / 2 - t / 2, tall / 2 - arm, t, arm * 2);
    });
    m.userData.size = {name, factor}; pegs.push(m);
  });
}
sizePegs('table', top, .75, -.002, DEPTH / 2 + .031, .06);
map.mesh.rotation.x = -Math.PI / 2; map.mesh.position.y = .002; top.add(map.mesh);
trim(map.mesh, 1.805, 1.115, .002);

const wall = back.z - .025;
plank(parts, 1.96, 1, .05, 0, back.y + .46, wall);
plank(parts, 2.02, .05, .09, 0, back.y + .985, wall);              // top rail
// A wooden frame round a display. Holding the frame moves the display.
function frame(display, w, h, edge = .045) {
  const m = display.mesh;
  m.userData.frame = [[w + 2 * edge, edge, 0, (h + edge) / 2], [w + 2 * edge, edge, 0, -(h + edge) / 2],
    [edge, h, (w + edge) / 2, 0], [edge, h, -(w + edge) / 2, 0]].map(([bw, bh, x, y]) => plank(m, bw, bh, .03, x, y, -.005));
  trim(m, w, h, .01);
}
frame(track, 1.8, .369); frame(news, 1.8, .369);
sizePegs('track', track.mesh, .74, -.207, .012, .04); sizePegs('news', news.mesh, .74, -.207, .012, .04);
const HOME = {news:new THREE.Vector3(0, back.y + .25, wall + .045), track:new THREE.Vector3(0, back.y + .71, wall + .045)};
parts.add(news.mesh, track.mesh);

// Where the table stands and how big it is. Remembered between visits.
const DEFAULT_PLACE = {x:0, y:FRONT.y, z:FRONT.z, s:2 / 3, yaw:0};
let place = {...DEFAULT_PLACE};
try { Object.assign(place, JSON.parse(localStorage.getItem('table'))); } catch { /* keep the default */ }
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// A soft shadow on the floor settles the table into the room, real or not.
const shadow = fade(1, [[0, '#000000b0'], [.5, '#00000070'], [1, '#00000000']]); shadow.renderOrder = 1; board.add(shadow);
const legs = [-1, 1].flatMap(side => [0, 1, 2].map(kind => ({side, kind, mesh:plank(board, 1, 1, 1, 0, 0, 0, kind < 2 ? [.09, .9, .09] : [.05, .07, .9])})));
function placeTable() {
  place.s = within(place.s, .3, 1.6); place.y = within(place.y, .35, 1.4);
  const {x, y, z, s, yaw} = place, rise = DEPTH * Math.sin(SLOPE), depth = DEPTH * Math.cos(SLOPE);
  board.position.set(x, y, z); board.rotation.y = yaw; deck.scale.setScalar(s);
  shadow.position.set(0, .004 - y, -depth / 2 * s); shadow.scale.set(3 * s, 2.2 * s, 1);
  // The legs are not scaled with the table: they always reach from it down to the floor.
  for (const {side, kind, mesh} of legs) {
    const height = kind === 0 ? y - .03 * s : y + (rise - .11) * s;
    if (kind < 2) { mesh.scale.set(.09 * s, height, .09 * s); mesh.position.set(side * .9 * s, height / 2 - y, (kind ? .08 - depth : -.08) * s); }
    else { mesh.scale.set(.05 * s, .07 * s, (depth - .16) * s); mesh.position.set(side * .9 * s, .25 - y, -depth / 2 * s); }
  }
}
// How far each display has been moved from where it belongs, and its size.
let moved = {};
try { moved = JSON.parse(localStorage.getItem('displays')) ?? {}; } catch { /* keep them where they belong */ }
const offset = name => moved[name] ?? {x:0, y:0, z:0, s:name === 'panel' ? .75 : 1, yaw:null};
function keepPlace() {
  try { localStorage.setItem('table', JSON.stringify(place)); localStorage.setItem('displays', JSON.stringify(moved)); } catch { /* private window */ }
}
function resize(name, factor) {
  if (name === 'table') { place.s *= factor; placeTable(); }
  else { const o = offset(name); moved[name] = {...o, s:within(o.s * factor, .4, 2.5)}; }
  placeDisplays(); keepPlace(); if (state) drawPanel(model());
}
function resetLayout() { place = {...DEFAULT_PLACE}; moved = {}; placeTable(); placeDisplays(); keepPlace(); if (state) drawPanel(model()); }
placeTable();

// The flags and resource icons from index.html, as images a canvas can draw.
const ART = {};
for (const sym of document.querySelectorAll('symbol')) {
  const img = new Image();
  img.onload = () => { if (inHeadset && state && !state.lobby) drawHeadset(); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sym.getAttribute('viewBox')}" width="72" height="${sym.id[0] === 'f' ? 48 : 72}">${sym.innerHTML}</svg>`);
  ART[sym.id] = img;
}
const banner = new Image();
banner.onload = () => { if (state) drawPanel(model()); };
banner.src = 'banner.svg';
function art(g, id, x, y, w, h = w) { if (ART[id].complete) g.drawImage(ART[id], x, y, w, h); }
function clear(p, colour = '#0a0f1a') { p.g.fillStyle = colour; p.g.fillRect(0, 0, p.w, p.h); p.g.textAlign = 'left'; p.g.globalAlpha = 1; }

// A picture cannot fetch a font, so the map's carries its own copy.
let fontRules = '';
async function loadFonts() {
  const rules = await Promise.all([['500', '400 600'], ['700', '700 900']].map(async ([file, weights]) => {
    const bytes = new Uint8Array(await (await fetch(`vendor/barlow/${file}.woff2`)).arrayBuffer());
    return `@font-face{font-family:Barlow;font-weight:${weights};src:url(data:font/woff2;base64,${btoa(bytes.reduce((s, b) => s + String.fromCharCode(b), ''))}) format("woff2")}`;
  }));
  await Promise.all([document.fonts.load('500 20px Barlow'), document.fonts.load('bold 20px Barlow')]);
  fontRules = rules.join('');
  if (state) render();
}
// The map is the web page's own SVG, turned into a picture.
let mapShot = 0;
function drawHeadsetMap(source) {
  const copy = source.cloneNode(true), NS = 'http://www.w3.org/2000/svg';
  copy.setAttribute('width', map.w); copy.setAttribute('height', map.h); copy.setAttribute('font-family', 'Barlow, system-ui, sans-serif');
  const style = document.createElementNS(NS, 'style'); 
  const defs = document.createElementNS(NS, 'defs'); defs.append(...[...document.querySelectorAll('symbol')].map(e => e.cloneNode(true)));
  // The page's own font rule comes after and would win with an address a picture cannot open.
  style.textContent = fontRules + document.querySelector('style').textContent.replace(/@font-face\{[^}]*\}/g, '');
  copy.prepend(style, defs);
  const shot = ++mapShot, img = new Image();
  img.onload = () => { if (shot !== mapShot) return; clear(map); map.g.drawImage(img, 0, 0); map.tex.needsUpdate = true; };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}
function drawHeadsetTrack() {
  clear(track);
  const g = track.g, left = 760, step = (track.w - left - 12) / (state.top + 1), col = k => 400 + k * 130;
  g.fillStyle = '#9aa5bd'; g.font = '26px Barlow, system-ui'; g.fillText('Held now, and gained each turn. On the track: the price of each step, and the extra money a turn it brings.', 16, 30);
  g.fillStyle = '#fff'; g.font = 'bold 30px Barlow, system-ui'; g.fillText('Player', 16, 100);
  RES.forEach((res, k) => art(g, `i-${res}`, col(k) - 4, 72, 36));
  for (let n = 0; n <= state.top; n++) {
    const x = left + n * step, mid = x + step / 2;
    g.fillStyle = '#1a2438'; g.fillRect(x, 44, step - 4, 104);
    g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = 'bold 30px Barlow, system-ui'; g.fillText(n, mid, 72);
    if (n === state.top) { g.strokeStyle = '#f2c75c'; g.lineWidth = 3; g.strokeRect(x + 1, 45, step - 6, 102); }
    g.fillStyle = '#c6cfe0'; g.font = '26px Barlow, system-ui';
    g.font = '23px Barlow, system-ui';
    if (n) ['compute', 'talent'].forEach((res, k) => { g.fillText(state.prices[n - 1], mid - 13, 97 + k * 24); art(g, `i-${res}`, mid, 78 + k * 24, 23); });
    if (state.bonus[n]) { g.fillStyle = '#8fd6a8'; g.fillText(`+${state.bonus[n]}`, mid - 18, 145); art(g, 'i-money', mid, 126, 23); }
  }
  state.players.forEach((p, i) => {
    const y = 154 + i * 66;
    if (i === state.turn) { g.fillStyle = '#1a2438'; g.beginPath(); g.roundRect(8, y, track.w - 16, 62, 10); g.fill(); }
    g.globalAlpha = p.out ? .4 : 1;
    art(g, `f-${i}`, 20, y + 15, 48, 32);
    g.textAlign = 'left'; g.fillStyle = p.color; g.font = 'bold 38px Barlow, system-ui';
    const name = `${label(p)}${p.human ? state.away[i] && !state.mine.includes(i) ? ' (away)' : '' : ' (AI)'}${p.out ? ' out' : ''}`;
    g.fillText(name, 82, y + 44, 300);
    RES.forEach((res, k) => {
      if (changed(i, res)) { g.strokeStyle = '#f2c75c'; g.lineWidth = 4; g.strokeRect(col(k) - 10, y + 7, 116, 48); }
      g.fillStyle = '#fff'; g.font = 'bold 38px Barlow, system-ui'; g.fillText(p[res], col(k), y + 44);
      const held = g.measureText(p[res]).width;
      g.fillStyle = '#8fd6a8'; g.font = '28px Barlow, system-ui'; g.fillText(`+${state.income[i][k]}`, col(k) + held + 8, y + 44);
    });
    for (let n = 0; n <= state.top; n++) {
      const x = left + n * step;
      g.fillStyle = n === p.progress ? p.color : n < p.progress ? p.color + '55' : '#1a2438'; g.fillRect(x, y + 6, step - 4, 50);
      if (n === p.progress) { g.textAlign = 'center'; g.fillStyle = '#0a0f1a'; g.font = 'bold 40px Barlow, system-ui'; g.fillText(n, x + step / 2 - 2, y + 45); }
    }
    if (changed(i, 'step')) { g.strokeStyle = '#f2c75c'; g.lineWidth = 4; g.strokeRect(left + p.progress * step, y + 6, step - 4, 50); }
    g.globalAlpha = 1;
  });
  track.tex.needsUpdate = true;
}
// Writes text over as many lines as it needs and returns where the next line goes.
function wrap(g, text, x, y, width, line) {
  let row = '';
  for (const word of String(text).split(' ')) {
    const next = row ? `${row} ${word}` : word;
    if (row && g.measureText(next).width > width) { g.fillText(row, x, y); y += line; row = word; } else row = next;
  }
  g.fillText(row, x, y);
  return y + line;
}
function write2(g, words, x, y, size, colour, weight = '') { g.fillStyle = colour; g.font = `${weight} ${size}px Barlow, system-ui`; g.fillText(words, x, y); }
// This round's news from the top down, so that lines already there never move; a new round starts a new page.
function drawHeadsetNews() {
  clear(news);
  if (guide !== null) {
    const g = news.g, step = GUIDE[guide];
    write2(g, `${guide + 1} of ${GUIDE.length}`, 40, 64, 32, '#f2c75c'); write2(g, step.title, 40, 130, 60, '#fff', 'bold');
    g.fillStyle = '#e9edf6'; g.font = '42px Barlow, system-ui'; wrap(g, step.text, 40, 200, 1960, 52);
    for (const [x, words, fill, ink] of [[40, guide === GUIDE.length - 1 ? 'Got it' : 'Next', '#e9edf6', '#0a0f1a'], [360, 'Skip', '#1a2438', '#e9edf6']]) {
      g.fillStyle = fill; g.beginPath(); g.roundRect(x, 318, 290, 76, 14); g.fill();
      g.textAlign = 'center'; write2(g, words, x + 145, 370, 40, ink, 'bold'); g.textAlign = 'left';
    }
    news.tex.needsUpdate = true; return;
  }
  const g = news.g, start = state.log.findIndex(l => /^Round \d+\.$/.test(l));
  const lines = state.log.slice(0, start < 0 ? state.log.length : start).reverse();
  const last = start < 0 ? undefined : state.log.slice(start + 1, start + 4).find(l => Object.keys(EVENTS).some(t => l.startsWith(`${t}: `)));
  g.fillStyle = '#9aa5bd'; g.font = 'bold 32px Barlow, system-ui'; g.fillText(`What's happening · Round ${state.round}`, 16, 40);
  let y = 82, x = 16;
  if (last) {
    g.fillStyle = '#f2c75c'; g.font = 'bold 28px Barlow, system-ui'; y = wrap(g, `Event card · ${last}`, x, y, 960, 34) + 6;
  }
  const top = y;
  g.fillStyle = '#e9edf6'; g.font = '28px Barlow, system-ui';
  for (const line of lines) {
    if (y > 405 && x < 1000) { x = 1048; y = top; }
    y = wrap(g, line, x, y, 960, 34);
  }
  news.tex.needsUpdate = true;
}
function drawHeadset() { drawHeadsetTrack(); drawHeadsetNews(); }

// ---- in-headset panel: your moves beside the board, or the splash screen in front of you
const panel = canvasPlane(1024, 1280, 1, 1.25);
panel.mesh.visible = false; scene.add(panel.mesh);
let hits = [], howTo = false;
frame(panel, 1, 1.25, .06);
sizePegs('panel', panel.mesh, .34, -.655, .012, .052);
const UP = new THREE.Vector3(0, 1, 0);
// Where a display belongs, in its parent's space, and which way that place turns.
function home(name) {
  if (name === 'track' || name === 'news') return {at:HOME[name], yaw:0, turn:0};
  if (name === 'splash') return {at:new THREE.Vector3(0, 1.35, -1.5), yaw:0, turn:0};
  const {x, y, z, s, yaw} = place;   // the moves panel stays beside the table wherever it goes
  return {at:new THREE.Vector3(.98 * s + .38, .5, -.4 * s).applyAxisAngle(UP, yaw).add(new THREE.Vector3(x, y, z)), yaw:yaw - .65, turn:yaw};
}
function placeDisplay(name, mesh) {
  const h = home(name), o = offset(name);
  mesh.position.set(o.x, o.y, o.z).applyAxisAngle(UP, h.turn).add(h.at);
  mesh.rotation.y = o.yaw === null ? h.yaw : h.turn + o.yaw;
  mesh.scale.setScalar(o.s);
}
const panelName = () => $('splash').hidden ? 'panel' : 'splash';
function placeDisplays() { placeDisplay('track', track.mesh); placeDisplay('news', news.mesh); placeDisplay(panelName(), panel.mesh); }
placeDisplays();
// The panel is the web page's side menu (and start screen), drawn on a canvas.
function box(x, y, w, h, fill, stroke, r = 12) {
  const g = panel.g;
  g.beginPath(); g.roundRect(x, y, w, h, r);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
}
// One line of text; `align` says which part of it sits at x.
function write(words, x, y, size, colour = '#e9edf6', align = 'left', weight = '', width) {
  const g = panel.g;
  g.fillStyle = colour; g.font = `${weight} ${size}px Barlow, system-ui`; g.textAlign = align; g.fillText(words, x, y, width); g.textAlign = 'left';
}
const press = (x, y, w, h, fn) => hits.push({x, y, w, h, fn});
// A button with its words in the middle.
function plain(b, x, y, w, h = 58) {
  box(x, y, w, h, b.hl ? '#e9edf6' : '#1a2438', b.hl ? '#ffffff' : '#33415f');
  write(b.text, x + w / 2, y + h / 2 + 9, 27, b.hl ? '#0a0f1a' : b.on ? '#fff' : '#7b86a0', 'center', b.hl ? 'bold' : '', w - 24);
  if (b.on) press(x, y, w, h, b.fn);
}
// A full-width action: flag and name on the left, cost on the right.
function actionRow(b, x, y, w, h) {
  const g = panel.g, mid = y + h / 2 + 9;
  if (b.primary) return plain({...b, hl:true}, x, y, w, h);
  g.globalAlpha = b.on ? 1 : .5;
  box(x, y, w, h, b.on ? '#1a2438' : null, '#33415f', 10);
  let at = x + 18;
  if (b.act) { art(g, b.act, at - 2, y + h / 2 - 16, 32); at += 44; }
  if (b.flag !== undefined) { art(g, `f-${b.flag}`, at, y + h / 2 - 13, 39, 26); at += 53; }
  write(b.text, at, mid, 26);
  if (b.owner != null) art(g, `f-${b.owner}`, at + g.measureText(b.text).width + 14, y + h / 2 - 13, 39, 26);
  let end = x + w - 16;
  for (const [res, n] of spends(b).reverse()) {
    art(g, `i-${res}`, end - 32, y + h / 2 - 16, 32);
    write(n, end - 38, mid, 26, b.short?.includes(res) ? '#ff8a5c' : '#fff', 'right');
    end -= 38 + g.measureText(n).width + 22;
  }
  if (b.note && !b.seat) write(b.note, end - 8, mid, 23, b.note.startsWith('Takes') ? '#8fd6a8' : '#c6cfe0', 'right');
  g.globalAlpha = 1;
  if (b.on) press(x, y, w, h, b.fn);
}
// Ends the headset session from inside it; the page is still there underneath.
const leaveXr = {text:'Leave XR', on:true, fn:() => renderer.xr.getSession()?.end()};
function drawHowTo(y) {
  const g = panel.g, start = y;
  // Two columns, so that all of it fits on the panel.
  let column = 0;
  for (const e of document.querySelectorAll('.how h3, .how p, .how li, .how tr')) {
    const head = e.tagName === 'H3';
    // A new column starts at a heading, once the first is full enough.
    if (head && !column && y > 700) { column = 1; y = start; }
    const words = e.tagName === 'TR' ? [...e.children].map(c => c.textContent).join('   ') : `${e.tagName === 'LI' ? '• ' : ''}${e.textContent}`;
    if (head) y += 10;
    g.fillStyle = head ? '#c6cfe0' : '#e9edf6'; g.font = `${head ? 'bold ' : ''}20px Barlow, system-ui`;
    y = wrap(g, words, 32 + column * 490, y, 460, 25);
  }
}
function drawStart(m) {
  const g = panel.g, toggle = {text:howTo ? 'Hide how to play' : 'How to play', on:true, fn:() => { howTo = !howTo; drawPanel(m); }};
  if (howTo) {
    write('How to play', 32, 70, 44, '#fff', 'left', 'bold');
    plain(toggle, 692, 28, 300);
    plain(leaveXr, 492, 28, 184);
    return drawHowTo(136);
  }
  if (banner.complete) g.drawImage(banner, 0, 0, panel.w, panel.w / 3);
  write('Recursive', 512, 418, 72, '#e9edf6', 'center', 'bold');
  write('The Takeover', 512, 462, 36, '#c6cfe0', 'center');
  let y = 482;
  // Whatever the web start screen offers, the headset offers too.
  for (const e of $('menu').children) {
    if (e.tagName === 'H2') { write(e.textContent, 512, y + 34, 28, '#e9edf6', 'center', 'bold'); y += 54; }
    else if (e.className === 'seats') {
      [...e.children].forEach((tile, n) => {
        const x = 32 + (n % 4) * 243, top = y + Math.floor(n / 4) * 150, on = tile.className === 'on', seat = tile.dataset.seat;
        box(x, top, 231, 138, '#0f1626');
        box(x, top, 231, 138, SEAT_COLORS[seat] + (on ? '66' : '26'), SEAT_COLORS[seat] + (on ? '' : '88'));
        g.globalAlpha = tile.disabled ? .38 : 1;
        art(g, `f-${seat}`, x + 80, top + 16, 72, 48);
        write(tile.querySelector('span').textContent, x + 115, top + 99, 30, '#fff', 'center');
        write(tile.querySelector('small').textContent, x + 115, top + 126, 22, '#c6cfe0', 'center');
        g.globalAlpha = 1;
        if (!tile.disabled) press(x, top, 231, 138, () => tile.click());
      });
      y += Math.ceil(e.children.length / 4) * 150;
    } else if (e.tagName === 'BUTTON') {
      plain({text:e.textContent, on:!e.disabled, hl:e.className === 'on', fn:() => e.click()}, 32, y + 6, 960); y += 72;
    } else { write(e.textContent, 512, y + 28, 24, '#9aa5bd', 'center', '', 960); y += 46; }
  }
  write(`Game ${location.hash.slice(1)}. ${state.people === 1 ? 'Only you are here.' : `${state.people} browsers are here.`}`, 512, y + 34, 22, '#9aa5bd', 'center');
  plain(toggle, 32, y + 56, 474);
  plain({text:'Reset layout', on:true, fn:resetLayout}, 518, y + 56, 474);
  write('Hold the wooden frame to move this screen. Press − or + to change its size.', 512, y + 152, 22, '#9aa5bd', 'center', '', 960);
  plain(leaveXr, 832, 24, 168, 50);
}
function drawMoves(m) {
  const g = panel.g, status = $('status');
  const read = q => status.querySelector(q)?.textContent ?? '';
  // The header strip, with Options in its corner.
  g.save(); g.beginPath(); g.rect(0, 0, panel.w, 126); g.clip();
  if (banner.complete) g.drawImage(banner, 0, -100, panel.w, panel.w / 3);
  g.restore();
  write('Recursive', 28, 76, 50, '#fff', 'left', 'bold');
  write('The Takeover', 30, 108, 26, '#c6cfe0');
  plain({text:'Options', on:true, fn:() => $('options').click()}, 832, 16, 172, 50);
  plain({text:'Reset layout', on:true, fn:resetLayout}, 832, 72, 172, 42);
  plain(leaveXr, 644, 16, 172, 50);
  // Whose turn it is.
  const shown = state.phase === 'over' ? state.winner : attacked() ? state.contain.leader : state.turn;
  box(28, 140, 968, 88, '#1a2438');
  box(28, 140, 968, 88, state.players[shown].color + '44', state.players[shown].color + '99');
  art(g, `f-${shown}`, 58, 160, 72, 48);
  write(read('.turn small'), 152, 174, 23, '#9aa5bd');
  write(read('.turn b'), 152, 213, 34, '#fff', 'left', 'bold');
  const pips = status.querySelectorAll('.pips i');
  pips.forEach((pip, n) => {
    g.beginPath(); g.arc(968 - (pips.length - 1 - n) * 42, 184, 13, 0, Math.PI * 2);
    g.lineWidth = 3; g.strokeStyle = g.fillStyle = '#e9edf6'; g.stroke(); if (pip.className === 'on') g.fill();
  });
  // Round and tension.
  write(`Round ${state.round}`, 32, 266, 24, '#9aa5bd');
  for (let n = 0; n < 10; n++) box(170 + n * 62, 250, 56, 14, n < state.tension ? '#ff8a5c' : '#263149', null, 4);
  write(state.war ? 'War' : `Tension ${state.tension}/10`, 992, 266, 24, '#9aa5bd', 'right');
  let y = 284;
  const seat = incomeSeat();
  if (seat !== undefined) {
    RES.forEach((res, k) => {
      const x = 28 + k * 328;
      box(x, y, 312, 78, '#0a101c');
      write(state.players[seat][res], x + 152, y + 40, 36, '#fff', 'right', 'bold');
      art(g, `i-${res}`, x + 164, y + 11, 34);
      write(`+${state.income[seat][k]} a turn`, x + 156, y + 68, 20, '#8fd6a8', 'center');
    });
    y += 90;
  }
  for (const e of status.querySelectorAll('.notice')) { const win = e.classList.contains('win'); box(28, y, 968, 40, win ? '#1d1a17' : '#35201c', win ? '#f2c75c' : '#8a4a33', 8); 
    const kick = e.querySelector('button');
    if (kick) { write(e.firstChild.textContent, 44, y + 28, 22, '#fff', 'left', '', 720); plain({text:kick.textContent, on:true, hl:true, fn:() => kick.click()}, 776, y + 2, 218, 36); }
    else write(e.textContent, 512, y + 28, 22, '#fff', 'center', '', 940);
    y += 48; }
  for (const e of status.querySelectorAll('.hint')) { write(e.textContent, 32, y + 24, 22, '#9aa5bd', 'left', '', 960); y += 36; }
  if (state.phase === 'reveal') return drawHeadsetReveal(y);
  // The moves, in the same groups as the page, with End turn last.
  const list = grouped(m.buttons.filter(b => !b.menu));
  const columns = list.length > 13 && !list.some(b => b.group) ? 2 : 1;
  let group;
  list.forEach((b, n) => {
    if (columns === 2) return actionRow(b, 28 + (n % 2) * 490, y + Math.floor(n / 2) * 60, 478, 54);
    if (b.group && b.group !== group) { group = b.group; write(group, 32, y + 28, 23, '#9aa5bd', 'left', 'bold'); y += 36; }
    if (b.primary) y += 8;
    actionRow(b, 28, y, 968, b.primary ? 62 : 48); y += b.primary ? 70 : 53;
  });
}
// ---- the cyber attack: the bids are turned over one at a time, with a running total
const PER_STEP = 4;
// What the bids so far add up to, as [headline, detail].
function revealWords() {
  const {leader, down, total, steps} = state.contain, who = label(state.players[leader]), n = `${steps} step${steps === 1 ? '' : 's'}`;
  if (down.length) return [`Cyber attack on ${who}`, steps ? `Enough to knock ${who} back ${n} so far` : `${PER_STEP - total} more needed to stop ${who}`];
  return steps ? [`${who} is knocked back ${n}`, `Down to step ${state.players[leader].progress - steps}`] : ['The attack fails', `${who} wins the race`];
}
// Who has bid what, in seat order. A bid still face down has no number.
const revealCards = () => state.players.map((_, i) => i).filter(i => state.contain.down.includes(i) || state.contain.bids.some(b => b[0] === i))
  .map(i => ({seat:i, bid:state.contain.bids.find(b => b[0] === i)?.[1], fresh:state.contain.bids.at(-1)?.[0] === i}));
let revealed = -1;
function drawReveal() {
  const box = $('reveal'), on = !state.lobby && state.phase === 'reveal';
  box.hidden = !on;
  if (!on) { revealed = -1; return; }
  const {leader, bids, total, steps, down} = state.contain, [head, detail] = revealWords();
  // Someone else joining or leaving sends the state again; only a new bid is animated.
  const fresh = revealed !== bids.length; revealed = bids.length;
  const card = el('div', '', {className:`reveal-card${down.length ? '' : steps ? ' stopped' : ' failed'}`});
  card.style.setProperty('--seat', state.players[leader].color);
  const row = el('div', '', {className:'bids'});
  for (const c of revealCards()) {
    const one = el('div', '', {className:`bid${c.bid === undefined ? ' down' : ''}${c.fresh && fresh ? ' fresh' : ''}`});
    one.style.setProperty('--seat', state.players[c.seat].color);
    one.append(flag(c.seat), el('small', label(state.players[c.seat])), el('b', c.bid === undefined ? '?' : String(c.bid)));
    row.append(one);
  }
  const sum = el('p', '', {className:'sum'}); sum.append(el('b', String(total)), ' points bid');
  // One block for every 4 points, and always room for the next.
  const meter = el('div', '', {className:'meter'});
  for (let k = 0; k < Math.max(3, Math.floor(total / PER_STEP) + 1); k++) {
    const part = el('i', ''); part.style.setProperty('--full', `${Math.min(1, Math.max(0, total / PER_STEP - k)) * 100}%`);
    part.append(el('span', `−${k + 1}`)); meter.append(part);
  }
  const title = el('h2', head); title.prepend(flag(leader));
  card.append(title, row, sum, meter, el('p', detail, {className:'detail'}));
  box.replaceChildren(card);
}
function drawHeadsetReveal(y) {
  const g = panel.g, {total, down, steps} = state.contain, [head, detail] = revealWords(), cards = revealCards(), w = 300;
  write(head, 512, y + 56, 46, '#fff', 'center', 'bold', 960); y += 90;
  cards.forEach((c, n) => {
    const x = 512 + (n - (cards.length - 1) / 2) * 324 - w / 2, colour = state.players[c.seat].color;
    box(x, y, w, 300, '#0a0f1a', c.bid === undefined ? '#33415f' : colour, 18);
    if (c.bid !== undefined) box(x, y, w, 300, colour + '30', colour, 18);
    art(g, `f-${c.seat}`, x + w / 2 - 36, y + 26, 72, 48);
    write(label(state.players[c.seat]), x + w / 2, y + 112, 28, '#c6cfe0', 'center');
    write(c.bid === undefined ? '?' : c.bid, x + w / 2, y + 240, 120, c.bid === undefined ? '#7b86a0' : '#fff', 'center', 'bold');
  });
  y += 350;
  write(`${total} points bid`, 512, y + 40, 44, '#fff', 'center', 'bold'); y += 76;
  const parts = Math.max(3, Math.floor(total / PER_STEP) + 1), each = 960 / parts;
  for (let k = 0; k < parts; k++) {
    const full = Math.min(1, Math.max(0, total / PER_STEP - k));
    box(32 + k * each, y, each - 8, 44, '#263149', null, 8);
    if (full) box(32 + k * each, y, (each - 8) * full, 44, '#ff8a5c', null, 8);
    write(`−${k + 1}`, 32 + k * each + each / 2, y + 32, 26, full === 1 ? '#0a0f1a' : '#9aa5bd', 'center', 'bold');
  }
  write(detail, 512, y + 110, 36, down.length ? '#c6cfe0' : steps ? '#8fd6a8' : '#ff8a5c', 'center', 'bold', 960);
}

// ---- the guided first turn
// Each step points at part of the page; `tab` is where that is on a phone. `done` moves on by itself once the player has done it.
const GUIDE = [
  {title:'You have 3 actions a turn', text:'The dots show how many are left. Below them is what you hold: money, chips and talent.', at:'#status', tab:'actions'},
  {title:'This is the race', text:'Be first to step 10. Each step costs chips and talent, shown on the track.', at:'#track', tab:'track'},
  {title:'Take a region', text:'Dashed regions are next to yours. Press one marked “Takes it”. Each region pays you every turn.', at:'#map', tab:'map', done:(was, now) => now.actions < was.actions},
  {title:'Your other moves', text:'Research climbs the track. Markets, Fabs and Universities raise your income. A greyed-out move says what it needs.', at:'#buttons', tab:'actions'},
  {title:'End your turn', text:'Use up your actions, or press End turn to save the rest of your money. Then the others play.', at:'#buttons .primary', tab:'actions'},
];
let guide = null, guideFrom = null, guideWanted = true;
try { guideWanted = localStorage.getItem('guided') !== 'yes'; } catch { /* shown every time */ }
function guideTo(n) {
  if (n >= GUIDE.length) return endGuide();
  guide = n; guideFrom = state;
  if (small.matches) showTab(GUIDE[n].tab); else showSide('actions');
  $(GUIDE[n].at.slice(1).split(' ')[0]).scrollTop = 0;
  render();
}
function endGuide() {
  guide = null; guideWanted = false;
  try { localStorage.setItem('guided', 'yes'); } catch { /* not kept */ }
  render();
}
// Starts on the player's own turn, moves on when they do what it asks, and stops when the turn is over.
function followGuide() {
  const playable = !state.lobby && state.phase === 'action' && state.mine.includes(state.turn);
  if (guide === null) { if (guideWanted && playable && !menuOpen && state.actions === 3) guideTo(0); return; }
  if (!playable || state.turn !== guideFrom.turn || state.round !== guideFrom.round) { state.lobby ? guide = null : endGuide(); return; }
  if (GUIDE[guide].done?.(guideFrom, state)) guideTo(guide + 1);
}
function drawGuide() {
  const on = guide !== null && !state.lobby && !menuOpen;
  $('coach').hidden = $('spot').hidden = !on;
  if (!on) return;
  const step = GUIDE[guide], last = guide === GUIDE.length - 1, row = el('div', '', {className:'coach-row'});
  row.append(el('small', `${guide + 1} of ${GUIDE.length}`), el('button', 'Skip', {className:'link', onclick:endGuide}),
    el('button', last ? 'Got it' : 'Next', {className:'on', onclick:() => guideTo(guide + 1)}));
  $('coach').replaceChildren(el('b', step.title), el('p', step.text), row);
  placeGuide();
}
// The note sits beside what it is about: under it, over it, to its left, or else inside its lower edge.
function placeGuide() {
  if (guide === null || $('coach').hidden) return;
  const target = document.querySelector(GUIDE[guide].at);
  if (!target) return;
  const note = $('coach'), t = target.getBoundingClientRect(), gap = 12, W = innerWidth, H = innerHeight, {offsetWidth:w, offsetHeight:h} = note;
  Object.assign($('spot').style, {left:`${t.left - 4}px`, top:`${t.top - 4}px`, width:`${t.width + 8}px`, height:`${t.height + 8}px`});
  let x = t.left + t.width / 2 - w / 2, y = t.bottom + gap;
  if (y + h > H - gap) y = t.top - h - gap;
  if (y < gap) {
    y = Math.min(t.bottom, H) - h - gap;
    if (t.left > w + 2 * gap) { x = t.left - w - gap; y = t.top + gap; }
  }
  note.style.left = `${within(x, gap, W - w - gap)}px`; note.style.top = `${within(y, gap, H - h - gap)}px`;
}
addEventListener('resize', () => placeGuide());

function drawPanel(m) {
  const splash = !$('splash').hidden; hits = [];
  board.visible = !splash;
  placeDisplays();
  clear(panel, '#0f1626');
  if (splash) drawStart(m); else drawMoves(m);
  panel.tex.needsUpdate = true;
}

// ---- side panel
// While bids are made and turned over, the country under attack is shown instead of whose turn it is.
const attacked = () => state.phase === 'contain' || state.phase === 'reveal';
function el(tag, text, attrs = {}) { const e = document.createElement(tag); e.textContent = text; Object.assign(e, attrs); return e; }
// The top of the side menu: whose turn it is, how tense the world is, and what you hold.
function drawStatus() {
  const s = state, p = s.players[s.turn], mine = s.mine.includes(s.turn), out = [];
  const pips = (n, of) => Array.from({length:of}, (_, k) => el('i', '', {className:k < n ? 'on' : ''}));
  const shown = s.phase === 'over' ? s.winner : s.turn;
  const turn = el('div', '', {className:'turn'}), who = el('div', '');
  turn.style.setProperty('--seat', s.players[shown].color);
  who.append(el('small', s.phase === 'over' ? 'Winner' : attacked() ? 'Cyber attack' : mine ? 'Your turn' : 'Now playing'),
    el('b', label(s.players[attacked() ? s.contain.leader : shown])));
  turn.append(flag(attacked() ? s.contain.leader : shown), who);
  if (mine && s.phase === 'action') {
    const left = el('span', '', {className:'pips', role:'img', ariaLabel:`${s.actions} actions left`, title:`${s.actions} actions left`});
    left.append(...pips(s.actions, 3)); turn.append(left);
  }
  const meta = el('div', '', {className:'meta'}), bar = el('span', '', {className:'bar'});
  bar.append(...pips(s.tension, 10));
  meta.append(el('span', `Round ${s.round}`), bar, el('span', s.war ? 'War' : `Tension ${s.tension}/10`, {className:s.war || s.tension >= 8 ? 'hot' : ''}));
  out.push(turn, meta);
  const seat = incomeSeat();
  if (seat !== undefined) {
    const res = el('div', '', {className:'res'});
    res.append(...RES.map((r, k) => {
      const box = el('div', '');
      box.append(el('b', String(s.players[seat][r])), icon(r), el('small', `+${s.income[seat][k]} a turn`));
      return box;
    }));
    out.push(res);
  }
  const notice = t => out.push(el('div', t, {className:'notice'})), hint = (t, key) => out.push(el('div', t, {className:key ? 'hint key' : 'hint'}));
  if (s.phase === 'over') out.push(el('div', `${label(s.players[s.winner])} wins!`, {className:'notice win'}));
  else if (s.war) notice('War: income is halved (not the track bonus), and Attack takes a neighbouring region outright.');
  else if (s.tension >= 10) notice('War starts next round.');
  if (s.phase === 'over') hint(`The race took ${s.round} rounds.`, true);
  else if (s.phase === 'contain') {
    notice(`${label(s.players[s.contain.leader])} reached self-improvement. Every 4 points bid knocks them back a step.`);
    const voter = s.contain.waiting.find(i => s.mine.includes(i));
    hint(voter === undefined ? 'Waiting for the other players to bid…' : `${label(s.players[voter])}: bid in secret.`, true);
  } else if (s.phase === 'reveal') hint('The bids are in.', true);
  else if (!s.mine.length) hint('You are watching. Use Options to take a country.');
  else if (!mine) hint(`Waiting for ${label(p)}…`);
  else if (picking) hint(`${NAMES[picking]}: choose a target${s.options.find(o => o.action === picking).targets.some(t => typeof t.target === 'string') ? ', here or on the map' : ''}.`, true);
  else hint(targetsOf('invest').length ? 'Choose an action, or click a dashed region on the map.' : 'Choose an action or end your turn.');
  if (s.phase !== 'over') out.push(...awayNotes());
  $('status').replaceChildren(...out);
}
// Players who have gone: after a minute anyone playing can hand their country to the AI.
const nameOf = i => state.players?.[i].country ?? SEATS[i];
const kickButton = i => el('button', `Kick ${nameOf(i)}`, {onclick:() => send({type:'kick', seat:i})});
function awayNotes() {
  return state.away.flatMap((how, i) => {
    if (!how || state.mine.includes(i)) return [];
    const note = el('div', '', {className:'notice away'}), can = how === 'kick' && state.mine.length && state.phase !== 'reveal';
    note.append(el('span', how === 'kick' ? `${nameOf(i)}’s player is away.${can ? ' The AI can take over.' : ''}` : `${nameOf(i)}’s player has left. You can kick them after a minute.`));
    if (can) note.append(kickButton(i));
    return [note];
  });
}
// Keeps each group together, with End turn (no group) last.
const ORDER = ['Territory', 'Grow', 'Rivals', undefined];
function grouped(list) { return [...list].sort((a, z) => ORDER.indexOf(a.group) - ORDER.indexOf(z.group)); }
// One row per action: its name, then what it costs.
function drawActions(list) {
  const rows = [];
  let group;
  for (const b of grouped(list)) {
    if (b.group && b.group !== group) rows.push(el('h2', group = b.group));
    const e = asButton({...b, text:''});
    e.className = b.primary ? 'primary' : '';
    const name = el('span', b.text, {className:'name'});
    if (b.owner != null) name.append(' ', flag(b.owner));
    const parts = [name];
    if (b.note) parts.push(el('span', b.note, {className:b.note.startsWith('Takes') ? 'note good' : 'note'}));
    spends(b).forEach(([res], n) => { if (b.short?.includes(res)) e.querySelectorAll('.cost')[n].classList.add('short'); });
    if (b.flag !== undefined) parts.unshift(flag(b.flag));
    if (b.act) { const mark = svg('svg', {class:'icon act', 'aria-hidden':'true'}); mark.append(svg('use', {href:`#${b.act}`})); parts.unshift(mark); }
    e.prepend(...parts);
    rows.push(e);
  }
  $('buttons').replaceChildren(...rows);
}
// Countries to choose from, as flag tiles under one heading.
function seatGrid(list) {
  const grid = el('div', '', {className:'seats'});
  grid.append(...list.map(b => {
    const e = el('button', '', {onclick:b.fn, disabled:!b.on, className:b.hl ? 'on' : ''});
    e.dataset.seat = b.seat; e.style.setProperty('--seat', SEAT_COLORS[b.seat]); e.setAttribute('aria-pressed', b.hl);
    const mark = svg('svg', {class:'flag', 'aria-hidden':'true'});
    mark.append(svg('use', {href:`#f-${b.seat}`}));
    e.append(mark, el('span', b.text), el('small', b.note));
    return e;
  }));
  return grid;
}
// The splash screen holds everything about the game itself; the side panel only the player's moves.
let inHeadset = false;   // the headset's pictures are only drawn while someone is wearing it
let menuOpen = false, greeted = false, ending = false;
function drawSound() {
  const b = $('sound'), on = soundOn();
  b.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on'); b.title = on ? 'Sound is on' : 'Sound is off';
  b.firstElementChild.firstElementChild.setAttribute('href', on ? '#t-sound' : '#t-mute');
}
const flipSound = () => { setSound(!soundOn()); drawSound(); if (state) render(); };
$('sound').onclick = flipSound; drawSound();
$('options').onclick = () => { menuOpen = true; ending = false; render(); };
// The resources a button spends, as [name, amount] pairs.
const spends = b => RES.filter(r => b.cost?.[r]).map(r => [r, b.cost[r]]);
function asButton(b) {
  const e = el('button', b.text, {onclick:b.fn, disabled:!b.on, className:b.hl ? 'on' : ''});
  for (const [res, n] of spends(b)) { const c = el('span', String(n), {className:'cost'}); c.append(icon(res)); e.append(c); }
  return e;
}
// On a small screen the page shows one section at a time.
const small = matchMedia('(max-width:700px), (max-height:500px)');
let xrButton = null, cardSeen = 0, mapSeen = false;
small.addEventListener('change', () => { placeNews(); if (state) render(); });
placeNews();
function showTab(tab) {
  document.body.dataset.tab = tab;
  followRound();
  for (const b of $('tabs').children) b.className = b.dataset.tab === tab ? 'on' : '';
  // The event card lies in the middle of a map wider than the screen.
  if (tab === 'map' && state && !state.lobby) {
    const m = $('map'), seat = incomeSeat(), home = state.regions.find(r => r.id === state.players[seat]?.home);
    if (shownCard()) m.scrollLeft = (m.scrollWidth - m.clientWidth) / 2;
    else if (home && !mapSeen) m.scrollLeft = (home.x * 12.4 - 36) / 1240 * m.scrollWidth - m.clientWidth / 2;
    mapSeen = true;
  }
  markCard();
}
// A dot on the Map tab says there is a new event card to see.
let sideSeen = 0;
function showSide(side) {
  document.body.dataset.side = side;
  followRound();
  for (const b of $('sidetabs').children) b.classList.toggle('on', b.dataset.side === side);
  markCard();
}
for (const b of $('sidetabs').children) b.onclick = () => showSide(b.dataset.side);
// When your turn ends the news comes up. When you are wanted again the Actions tab calls for a click.
let playing = null;
function followTurn() {
  if (state.lobby) { playing = null; return; }
  const turn = `${state.round}:${state.turn}`;
  if (playing && playing !== turn && state.phase === 'action') small.matches ? showTab('news') : showSide('news');
  playing = state.phase === 'action' && state.mine.includes(state.turn) ? turn : null;
}
const wanted = () => !!state && !state.lobby && (state.phase === 'action' ? state.mine.includes(state.turn)
  : state.phase === 'contain' && state.contain.waiting.some(i => state.mine.includes(i)));
function markCard() {
  const onNews = document.body.dataset.side === 'news', away = (document.body.dataset.tab || 'actions') !== 'actions';
  $('sidetabs').firstElementChild.classList.toggle('call', wanted() && onNews);
  $('tabs').querySelector('[data-tab=actions]').classList.toggle('call', wanted() && away);
  // A gold dot on News says there is a card not yet seen.
  const dealt = state && !state.lobby ? shownCard() : null, news = $('sidetabs').lastElementChild;
  $('sidetabs').hidden = !state || state.lobby;
  if (dealt && document.body.dataset.side === 'news') sideSeen = dealt.round;
  news.classList.toggle('new', !!dealt && dealt.round !== sideSeen);
  const card = state && !state.lobby ? shownCard() : null, map = $('tabs').querySelector('[data-tab=map]');
  if (card && document.body.dataset.tab === 'map') cardSeen = card.round;
  map.classList.toggle('new', !!card && card.round !== cardSeen);
}
for (const b of $('tabs').children) b.onclick = () => showTab(b.dataset.tab);
showTab('actions');
// The headset button floats in a corner, or on a small screen sits in the menu.
function placeXr() {
  if (!xrButton) return;
  if (!small.matches) return document.body.append(xrButton);
  if ($('splash').hidden) xrButton.remove(); else $('menu').append(xrButton);
}
small.addEventListener('change', () => { if (state) render(); else placeXr(); });
function drawSplash(m) {
  const lobby = state.lobby;
  $('splash').hidden = !(lobby || menuOpen);
  $('options').hidden = $('sound').hidden = lobby;
  if (lobby) {
    $('menu').replaceChildren(el('h2', 'Choose your country'), seatGrid(m.buttons.filter(b => b.seat !== undefined)),
      el('p', 'The AI plays any country nobody picks.'), ...m.buttons.filter(b => b.seat === undefined).map(asButton),
      ...(state.mine.length ? state.away.flatMap((how, i) => how === 'kick' && !state.mine.includes(i) ? [kickButton(i)] : []) : []));
    return;
  }
  const items = [el('p', `A game is under way (round ${state.round}).`),
    el('button', 'Back to the game', {className:'on', onclick:() => { menuOpen = false; render(); }})];
  if (state.mine.length) items.push(el('button', 'Guide me through a turn', {onclick:() => { guideWanted = true; guide = null; menuOpen = false; render(); }}));
  items.push(el('button', soundOn() ? 'Turn sound off' : 'Turn sound on', {onclick:flipSound}));
  const seats = m.buttons.filter(b => b.menu);
  if (seats.length) items.push(el('h2', 'Take over a country'), seatGrid(seats));
  for (const i of state.mine) items.push(el('button', `Hand ${state.players[i].country} to the AI`,
    {disabled:state.phase !== 'action', onclick:() => send({type:'release', seat:i})}));
  // Ending the game affects everyone in it, so it takes two presses.
  if (state.mine.length || !state.players.some(p => p.human)) items.push(el('button', ending ? 'Press again to end it for everyone' : 'End this game',
    {onclick:() => { if (ending) { menuOpen = false; send({type:'reset'}); } ending = !ending; render(); }}));
  $('menu').replaceChildren(...items);
}
function render() {
  if (state.lobby) { menuOpen = false; greeted = false; }
  // Someone arriving at a game in progress without a seat sees the main screen first.
  else if (!greeted) { greeted = true; if (!state.mine.length) menuOpen = true; }
  const m = model();
  if (state.lobby) { $('status').replaceChildren(); $('buttons').replaceChildren(); }
  else { drawStatus(); drawActions(m.buttons.filter(b => !b.menu)); }
  if (state.lobby) { followed = 0; mapSeen = false; heldBy = {}; $('log').replaceChildren(); $('map').replaceChildren(); $('track').replaceChildren(); }
  else {
    // The headset has no page around its map, so its card stays on it.
    const flat = drawMap();
    if (inHeadset) {
      const board = flat.cloneNode(true);
      for (const e of board.querySelectorAll('.took')) e.classList.remove('took');
      if (!small.matches) board.append(...eventCard());
      drawHeadsetMap(board);
      drawHeadset();
    }
    drawFlatTrack();
    drawLog();
  }
  drawSplash(m);
  placeXr();
  $('tabs').hidden = state.lobby;
  drawReveal();
  followTurn();
  markCard();
  drawInvite();
  drawPanel(m);
  followGuide();
  drawGuide();
}
function drawInvite() {
  const here = state.people === 1 ? 'only you are here' : `${state.people} browsers are here`;
  const copy = el('button', 'Copy invite link', {className:'link', onclick:() => navigator.clipboard?.writeText(location.href).then(() => { copy.textContent = 'Link copied'; })});
  const fresh = el('button', 'New game', {className:'link', onclick:() => { location.hash = newCode(); }});
  $('invite').replaceChildren(el('div', `Game ${location.hash.slice(1)} · ${here}`), copy, fresh, el('button', soundOn() ? 'Turn sound off' : 'Turn sound on', {className:'link', onclick:flipSound}));
}

// ---- input
// Now and then tells the server that the player is still here, so that thinking is not taken for having left.
let toldActive = 0;
function active() { if (Date.now() - toldActive > 10000 && ws?.readyState === 1) { toldActive = Date.now(); send({type:'active'}); } }
for (const sign of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove']) addEventListener(sign, active, {passive:true, capture:true});
document.addEventListener('click', e => { if (e.isTrusted && e.target.closest?.('button, .tile.open, .tile.target')) play('click'); });
const ray = new THREE.Raycaster();
// Where a pointer lands on the map picture, in the SVG's own units.
function onCard(uv) {
  const card = shownCard(), x = uv.x * 1240, y = (1 - uv.y) * 765;
  if (!card) return false;
  const box = cardBox(card);
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}
function regionAt(uv) {
  const x = uv.x * 1240, y = (1 - uv.y) * 765;
  return state.regions.find(r => Math.abs(x - (r.x * 12.4 - 36)) <= 52 && Math.abs(y - (r.y * 10 - 34)) <= 32)?.id;
}
function hitTest() {
  scene.updateMatrixWorld();
  const peg = ray.intersectObjects(shownPegs(), false)[0];
  if (peg) { const {name, factor} = peg.object.userData.size; return resize(name === 'panel' ? panelName() : name, factor); }
  const found = ray.intersectObjects(board.visible ? [panel.mesh, map.mesh, track.mesh, news.mesh] : [panel.mesh], false)[0];
  if (!found) return;
  if (found.object === panel.mesh) {
    const x = found.uv.x * panel.w, y = (1 - found.uv.y) * panel.h;
    const hit = hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    if (hit) { play('click'); hit.fn(); }
  } else if (found.object === news.mesh && guide !== null) {
    const x = found.uv.x * news.w, y = (1 - found.uv.y) * news.h;
    if (y >= 318 && y <= 394) { if (x >= 40 && x <= 330) guideTo(guide + 1); else if (x >= 360 && x <= 650) endGuide(); }
  } else if (found.object === map.mesh) onCard(found.uv) ? dismissCard() : pickRegion(regionAt(found.uv));
}
// Moving and resizing. One hand holding a thing moves it and turns it to face you;
// two hands on it also resize it as they move apart or together.
const held = new Set();
let grab = null, holding = null;   // holding is 'table', 'track', 'news', 'panel' or 'splash'
const where = c => c.getWorldPosition(new THREE.Vector3());
const middle = points => points[0].clone().add(points[1] ?? points[0]).multiplyScalar(.5);
const meshOf = name => name === 'track' ? track.mesh : name === 'news' ? news.mesh : panel.mesh;
const shownPegs = () => pegs.filter(m => m.userData.size.name === 'panel' ? panel.mesh.visible : board.visible);
function pegAt(c) { ray.setFromXRController(c); scene.updateMatrixWorld(); return ray.intersectObjects(shownPegs(), false)[0]; }
// What a controller points at. With the grip button the face of a screen counts, as well as its frame.
function pointedAt(c, faces) {
  ray.setFromXRController(c); scene.updateMatrixWorld();
  const things = [[panelName(), panel.mesh], ...(board.visible ? [['track', track.mesh], ['news', news.mesh], ['table', handle]] : [])];
  let best = null;
  for (const [name, mesh] of things) {
    if (!mesh.visible) continue;
    const grips = name === 'table' ? [mesh] : [...mesh.userData.frame, ...(faces ? [mesh] : [])];
    const hit = ray.intersectObjects(grips, false)[0];
    if (hit && (!best || hit.distance < best.distance)) best = {name, distance:hit.distance};
  }
  return best?.name;
}
function regrab() {
  const points = [...held].map(where);
  if (!points.length) { grab = holding = null; return; }
  let from;
  if (holding === 'table') from = {...place};
  else { const m = meshOf(holding); scene.updateMatrixWorld(); from = {at:m.getWorldPosition(new THREE.Vector3()), s:m.scale.x}; }
  grab = {from, at:middle(points), apart:points[1] ? points[0].distanceTo(points[1]) : 0};
}
// How much bigger two hands make a thing. The first 8 cm they move apart or together do nothing, so that
// carrying it with both keeps its size. In all, 30 cm makes it about a quarter bigger or smaller.
const SLACK = .08;
function stretch(from, now) { const moved = now - from; return Math.exp(Math.sign(moved) * Math.max(0, Math.abs(moved) - SLACK)); }
// The second hand only joins in if it takes hold of the same thing.
const canJoin = (c, faces) => !holding || pointedAt(c, faces) === holding;
function hold(c, name) { if (name) { holding ??= name; held.add(c); regrab(); } }
function release(c) { if (held.delete(c)) { regrab(); keepPlace(); if (state) drawPanel(model()); } }
function drag() {
  if (!grab) return;
  const points = [...held].map(where), by = middle(points).sub(grab.at);
  const zoom = points[1] ? stretch(grab.apart, points[0].distanceTo(points[1])) : 1;
  const head = renderer.xr.isPresenting ? renderer.xr.getCamera().position : camera.position;
  const facing = p => Math.atan2(head.x - p.x, head.z - p.z);
  if (holding === 'table') {
    place.x = grab.from.x + by.x; place.y = grab.from.y + by.y; place.z = grab.from.z + by.z;
    place.s = grab.from.s * zoom; place.yaw = facing(place);
    placeTable();
  } else {
    const target = grab.from.at.clone().add(by), m = meshOf(holding), h = home(holding), yaw = facing(target);
    const local = m.parent.worldToLocal(target).sub(h.at).applyAxisAngle(UP, -h.turn);
    // A screen on the backboard turns with the table, so its own turn is counted from there.
    const base = holding === 'track' || holding === 'news' ? place.yaw : h.turn;
    moved[holding] = {x:local.x, y:local.y, z:local.z, s:within(grab.from.s * zoom, .4, 2.5), yaw:yaw - base};
  }
  placeDisplays();
}
// A trigger or pinch holds if it is on the table's front bar or a frame.
function startSelect(c) { if (!pegAt(c) && canJoin(c, false)) hold(c, holding ?? pointedAt(c, false)); }
// Each frame: end the beam where it lands, mark the spot, and light up what a press would choose.
const pointers = [];
function aim() {
  scene.updateMatrixWorld();
  for (const {c, beam, dot, glow} of pointers) {
    if (!beam.visible) continue;
    ray.setFromXRController(c);
    const screens = board.visible ? [panel.mesh, map.mesh, track.mesh, news.mesh] : [panel.mesh];
    const hit = ray.intersectObjects([...shownPegs(), ...screens], false)[0];
    beam.scale.z = hit ? hit.distance : 2.5;
    dot.visible = !!hit; glow.visible = false;
    if (!hit) continue;
    hit.object.getWorldQuaternion(dot.quaternion);
    dot.position.copy(hit.point).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(dot.quaternion), .003);
    light(glow, hit);
  }
}
function light(glow, {object, uv}) {
  let spot;   // centre and size in the object's own plane
  if (object === panel.mesh) {
    const x = uv.x * panel.w, y = (1 - uv.y) * panel.h, on = hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    if (on) spot = [(on.x + on.w / 2) / panel.w - .5, (.5 - (on.y + on.h / 2) / panel.h) * 1.25, on.w / panel.w, on.h / panel.h * 1.25];
  } else if (object === map.mesh && state && !state.lobby && !onCard(uv)) {
    const r = state.regions.find(r => r.id === regionAt(uv));
    if (r && clickable().has(r.id)) spot = [((r.x * 12.4 - 36) / 1240 - .5) * 1.8, (.5 - (r.y * 10 - 34) / 765) * 1.11, 104 / 1240 * 1.8, 64 / 765 * 1.11];
  }
  if (!spot) return;
  glow.visible = true; object.add(glow);
  glow.position.set(spot[0], spot[1], .002); glow.scale.set(spot[2], spot[3], 1);
}
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({vertexColors:true, transparent:true}));
  beam.geometry.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, .9, 1, 1, 1, .1], 4));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(.007, 24), new THREE.MeshBasicMaterial({color:'#ffffff', depthTest:false, transparent:true, toneMapped:false}));
  dot.renderOrder = 10; dot.visible = false; scene.add(dot);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({color:'#ffffff', transparent:true, opacity:.16, depthWrite:false, toneMapped:false}));
  glow.visible = false; scene.add(glow);
  c.add(beam); beam.visible = false; pointers.push({c, beam, dot, glow});
  c.addEventListener('connected', () => { beam.visible = true; }); c.addEventListener('disconnected', () => { beam.visible = dot.visible = glow.visible = false; });
  c.addEventListener('selectstart', () => startSelect(c));
  c.addEventListener('select', () => { if (!held.has(c)) { ray.setFromXRController(c); hitTest(); } });
  c.addEventListener('squeezestart', () => { if (canJoin(c, true)) hold(c, holding ?? pointedAt(c, true) ?? (board.visible ? 'table' : panelName())); });
  for (const end of ['selectend', 'squeezeend', 'disconnected']) c.addEventListener(end, () => release(c));
  scene.add(c);
}

// Pass-through (immersive-ar) where the headset has it, otherwise plain VR.
async function offerHeadset() {
  const can = mode => navigator.xr?.isSessionSupported(mode).catch(() => false);
  const mode = await can('immersive-ar') ? 'immersive-ar' : await can('immersive-vr') ? 'immersive-vr' : null;
  if (!mode) return;
  const enter = mode === 'immersive-ar' ? 'Enter mixed reality' : 'Enter VR';
  const button = el('button', enter, {id:'xr'});
  let session = null;
  button.onclick = async () => {
    if (session) return session.end();
    session = await navigator.xr.requestSession(mode, {optionalFeatures:['local-floor']});
    session.addEventListener('end', () => { session = null; inHeadset = false; button.textContent = enter; scene.background = dark; panel.mesh.visible = false; });
    scene.background = session.environmentBlendMode === 'opaque' ? dark : null;
    room.visible = scene.background === dark;
    inHeadset = true; if (state) render();
    panel.mesh.visible = true; button.textContent = 'Leave XR';
    renderer.xr.setReferenceSpaceType('local-floor');
    await renderer.xr.setSession(session);
  };
  xrButton = button;
  placeXr();
}
offerHeadset();
// Without the font the headset falls back to the system's.
loadFonts().catch(() => {});

renderer.setAnimationLoop(() => { if (!renderer.xr.isPresenting) return; active(); drag(); aim(); renderer.render(scene, camera); });
connect();
