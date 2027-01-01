// Thin client: draws the server's state and sends what the player clicked.
import * as THREE from 'three';
import { LAND } from './land.js';

const NAMES = {invest:'Invest',research:'Research',resist:'Resist',spy:'Spy',sabotage:'Sabotage',push:'Raise tension',attack:'Attack'};
const GIVES = {chips:'chips +2 compute',energy:'energy +1 compute',talent:'talent +1 talent',market:'market +1 money'};
const SEATS = ['America','Europe','China','India','Gulf States','Brazil'];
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
  ws.onmessage = e => { const next = JSON.parse(e.data); if (!next.options?.some(o => o.action === picking && o.targets.length)) picking = null; state = next; render(); };
  ws.onclose = () => { $('status').textContent = 'Disconnected. Retrying…'; setTimeout(connect, 1000); };
}

// ---- what can be pressed right now (shared by the side panel and the VR panel)
const label = p => p.country;
const costText = t => ['money','compute','talent'].filter(k => t[k]).map(k => `${t[k]} ${k}`).join(', ');
function model() {
  const s = state, lines = [], buttons = [];
  const btn = (text, fn, on = true, hl = false) => buttons.push({text, fn, on, hl});
  if (s.lobby) {
    lines.push('Choose your seats. Empty seats are AI.');
    SEATS.forEach((n, i) => {
      const mine = s.mine.includes(i);
      btn(mine ? `${n}: you (release)` : s.taken[i] ? `${n}: taken` : `Play ${n}`, () => send({type: mine ? 'release' : 'claim', seat: i}), mine || !s.taken[i], mine);
    });
    btn(s.mine.length ? 'Start game' : 'Watch six AIs', () => send({type:'start'}), s.mine.length > 0 || !s.taken.some(Boolean));
    return {lines, buttons};
  }
  const p = s.players[s.turn];
  // Anyone without a seat can take one over from the AI.
  if (!s.mine.length && s.phase === 'action') {
    lines.push('You are watching. Use Options to take a seat.');
    s.players.forEach((q, i) => { if (!s.taken[i] && !q.out) { btn(`Play ${q.country}`, () => { menuOpen = false; send({type:'claim', seat:i}); }); buttons.at(-1).menu = true; } });
  }
  lines.push(`Round ${s.round}   Tension ${s.tension}/10${s.war ? '   WAR' : ''}`);
  if (s.war) lines.push('WAR: income is halved (rounded down), and Attack (2 money, 1 talent) seizes a neighbouring region outright. It ends after a full round with no region taken by attack.');
  else if (s.tension >= 10) lines.push('Tension is at 10: war starts next round.');
  if (s.phase === 'over') {
    lines.push(`${label(s.players[s.winner])} wins!`);
    btn('New game', () => send({type:'reset'}));
  } else if (s.phase === 'contain') {
    lines.push(`${label(s.players[s.contain.leader])} reached self-improvement!`, 'At most one rival can bail.');
    const seat = s.contain.waiting.find(i => s.mine.includes(i));
    if (seat === undefined) lines.push('Waiting for the other players to choose…');
    else {
      lines.push(`${label(s.players[seat])}: choose in secret.`);
      btn('Commit a quarter', () => send({type:'vote', seat, commit:true}));
      btn('Bail', () => send({type:'vote', seat, commit:false}));
    }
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
        btn(`${name} (${costText(t)})`, () => { send({type:'act', action:o.action, target:t.target}); picking = null; });
      }
      btn('Back', () => { picking = null; render(); });
    } else {
      lines.push(s.options.find(o => o.action === 'invest')?.targets.length
        ? 'Click a dashed region next to yours to invest in it.' : 'You cannot invest now: it costs 1 money and 1 compute.');
      for (const o of s.options) {
        const single = o.targets[0]?.target === null;
        btn(single ? `${NAMES[o.action]} (${costText(o.targets[0])})` : NAMES[o.action],
          () => { if (single) send({type:'act', action:o.action, target:null}); else { picking = o.action; render(); } }, o.targets.length > 0);
      }
      btn('End turn', () => send({type:'end'}));
    }
  }
  return {lines, buttons};
}

// ---- flat board for web and mobile (the 3D board below is only seen in a headset)
const svg = (tag, attrs, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
// What a click on a region does now: the chosen action, or invest if none is chosen.
// The server only lists regions next to yours that you can afford.
const clickable = () => new Set(state.options?.find(o => o.action === (picking || 'invest'))?.targets.map(t => t.target));
function pickRegion(id) {
  if (clickable().has(id)) { send({type:'act', action:picking || 'invest', target:id}); picking = null; }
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
  if (r.owner !== null) g.append(flag(r.owner, {x:-18, y:11, width:24, height:16}), svg('text', {x:15, y:24, class:'score'}, r.stability));
  return g;
}
// "+2" and an icon, centred on a tile. A home shows all three.
function adds(r) {
  const g = svg('g', {}), list = isHome(r) ? RES : [ADDS[r.kind][1]];
  const width = 24 + list.length * 20;
  g.append(svg('text', {x:-width / 2 + 11, y:7, class:'adds'}, `+${isHome(r) ? 1 : ADDS[r.kind][0]}`),
    ...list.map((res, k) => icon(res, {x:-width / 2 + 24 + k * 20, y:-8, width:19, height:19})));
  return g;
}
const RES = ['money', 'compute', 'talent'];
function drawMap() {
  const at = r => [r.x * 12.4 - 36, r.y * 10 - 34];
  const targets = clickable();
  const tiles = state.regions.map(r => {
    const [x, y] = at(r), color = r.owner === null ? '#8a93a8' : state.players[r.owner].color;
    const tile = svg('g', {transform:`translate(${x} ${y})`, class:targets.has(r.id) ? (picking ? 'tile target' : 'tile open') : 'tile', 'data-region':r.id});
    tile.append(svg('title', {}, `${r.name}: ${GIVES[r.kind]}. ` + (r.owner === null ? 'Neutral: one invest takes it.' : `Loyalty ${r.stability}: your points here must go above it to take the region.`)),
      svg('rect', {x:-52, y:-32, width:104, height:64, rx:9, fill:r.owner === null ? '#101833' : color, 'fill-opacity':r.owner === null ? .92 : 1, stroke:color, 'stroke-width':2}),
      svg('text', {y:-15, class:'name'}, r.name),
      adds(r),
      loyalty(r));
    if (r.owner !== null) tile.classList.add('owned');
    r.dep.map((v, i) => [v, i]).filter(([v]) => v).forEach(([v, i], n) => tile.append(
      svg('rect', {x:29 - n * 33, y:24, width:32, height:16, rx:3, fill:'#fff', stroke:state.players[i].color, 'stroke-width':2}),
      flag(i, {x:31 - n * 33, y:27, width:15, height:10}), svg('text', {x:53 - n * 33, y:37, class:'dep'}, v)));
    tile.addEventListener('click', () => pickRegion(r.id));
    return tile;
  });
  const map = svg('svg', {viewBox:'0 0 1240 765'});
  map.append(svg('path', {d:LAND, class:'land'}), ...tiles);
  $('map').replaceChildren(map);
  return map;
}
// Where a player's next income comes from, one entry per resource (both views use this).
function incomeData(i) {
  const s = state, kinds = {money:['market'], compute:['chips', 'energy'], talent:['talent']};
  return RES.map((res, k) => {
    const held = s.regions.filter(r => r.owner === i && (isHome(r) || kinds[res].includes(r.kind)));
    const parts = held.map(r => `${!isHome(r) && r.kind === 'chips' ? 2 : 1} ${r.name}`);
    const more = s.regions.filter(r => r.owner !== i && !isHome(r) && kinds[res].includes(r.kind)).map(r => r.name);
    return {res, n:s.income[i][k], from:(parts.join(' + ') || 'no regions give this') + (s.war ? ', halved by war' : ''),
      more:`Get more by taking ${more.join(', ')}.`};
  });
}
// Whose income to explain: yours on your turn, otherwise your first seat.
const incomeSeat = () => state.mine.includes(state.turn) ? state.turn : state.mine[0];
function incomeSources(i) {
  return incomeData(i).map(d => {
    const row = el('div', '');
    row.append(el('b', `+${d.n} `), icon(d.res), ' from ', d.from, el('small', d.more));
    return row;
  });
}
function drawFlatTrack() {
  const head = el('div', '', {className:'lane'});
  head.append(el('b', 'Player'), ...RES.map(r => { const h = el('b', '', {className:'num'}); h.append(icon(r)); return h; }),
    ...Array.from({length:state.top + 1}, (_, n) => {
      const cell = el('span', String(n), {className:'cell'});
      if (n) for (const res of ['compute', 'talent']) {
        const line = el('small', String(state.prices[n - 1]));
        line.append(icon(res));
        cell.append(line);
      }
      return cell;
    }));
  $('track').replaceChildren(el('div', 'Held now (and gained each turn) · Breakthrough track, with the price of each step', {className:'caption'}), head,
    ...state.players.map((p, i) => {
      const lane = el('div', '', {className:`lane${i === state.turn ? ' now' : ''}${p.out ? ' out' : ''}`});
      const name = el('b', `${label(p)}${p.human ? '' : ' (AI)'}${p.out ? ' out' : ''}`); name.style.color = p.color; name.prepend(flag(i));
      lane.append(name, ...RES.map((r, k) => {
        const num = el('span', String(p[r]), {className:'num'});
        num.append(el('small', ` +${state.income[i][k]}`));
        return num;
      }), ...Array.from({length:state.top + 1}, (_, n) => {
        const cell = el('span', n === p.progress ? String(n) : '', {className:'cell'});
        if (n <= p.progress) cell.style.background = n === p.progress ? p.color : p.color + '55';
        return cell;
      }));
      return lane;
    }));
  const who = incomeSeat();
  $('income').replaceChildren(...(who === undefined ? [] : [el('h2', `Where ${label(state.players[who])}'s income comes from`), ...incomeSources(who)]));
}

// ---- headset view: a wooden table in your own room, with the web page's contents on it
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
// Without pass-through there is no room to see, so a plain dark one is drawn.
const scene = new THREE.Scene(), dark = new THREE.Color('#0b1020'); scene.background = dark;
scene.add(new THREE.HemisphereLight('#fff6e8', '#4a3a2a', 2.2));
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
  const g = c.getContext('2d'); g.fillStyle = '#8a5a33'; g.fillRect(0, 0, 512, 512);
  // A fixed pseudo-random sequence, so the table looks the same every time.
  let seed = 7; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let n = 0; n < 220; n++) {
    const y = next() * 512, wave = next() * 6, phase = next() * 7;
    g.strokeStyle = next() < .55 ? `rgba(60,32,14,${.12 + next() * .3})` : `rgba(190,140,90,${.08 + next() * .2})`;
    g.lineWidth = 1 + next() * 3; g.beginPath();
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 512 * Math.PI * 2 + phase) * wave);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}
const wood = new THREE.MeshStandardMaterial({map:woodGrain(), roughness:.65});
function plank(parent, w, h, d, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood); m.position.set(x, y, z); parent.add(m); return m;
}
const board = new THREE.Group(); board.visible = false; scene.add(board);
const track = canvasPlane(2048, 420, 1.8, .369), map = canvasPlane(2480, 1530, 1.8, 1.11), news = canvasPlane(2048, 420, 1.8, .369);

const SLOPE = .52, FRONT = {y:.8, z:-.6}, DEPTH = 1.23;  // slope in radians, about 30 degrees
const back = {y:FRONT.y + DEPTH * Math.sin(SLOPE), z:FRONT.z - DEPTH * Math.cos(SLOPE)};
const top = new THREE.Group(); top.position.set(0, (FRONT.y + back.y) / 2, (FRONT.z + back.z) / 2); top.rotation.x = SLOPE; board.add(top);
plank(top, 1.96, .05, DEPTH, 0, -.025, 0);
plank(top, 1.96, .045, .04, 0, .01, DEPTH / 2 + .01);             // lip along the front edge
map.mesh.rotation.x = -Math.PI / 2; map.mesh.position.y = .002; top.add(map.mesh);

const wall = back.z - .025;
plank(board, 1.96, .88, .05, 0, back.y + .4, wall);
plank(board, 2.02, .05, .09, 0, back.y + .865, wall);              // top rail
news.mesh.position.set(0, back.y + .215, wall + .027); track.mesh.position.set(0, back.y + .62, wall + .027);
board.add(news.mesh, track.mesh);
for (const x of [-.9, .9]) {
  plank(board, .09, FRONT.y - .03, .09, x, (FRONT.y - .03) / 2, FRONT.z - .08);
  plank(board, .09, back.y - .11, .09, x, (back.y - .11) / 2, back.z + .08);   // stops below the slope
  plank(board, .05, .07, FRONT.z - back.z - .16, x, .25, (FRONT.z + back.z) / 2);
}

// The flags and resource icons from index.html, as images a canvas can draw.
const ART = {};
for (const sym of document.querySelectorAll('symbol')) {
  const img = new Image();
  img.onload = () => { if (state && !state.lobby) drawHeadset(); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sym.getAttribute('viewBox')}" width="72" height="${sym.id[0] === 'f' ? 48 : 72}">${sym.innerHTML}</svg>`);
  ART[sym.id] = img;
}
function art(g, id, x, y, w, h = w) { if (ART[id].complete) g.drawImage(ART[id], x, y, w, h); }
function clear(p, colour = '#0b1020') { p.g.fillStyle = colour; p.g.fillRect(0, 0, p.w, p.h); p.g.textAlign = 'left'; p.g.globalAlpha = 1; }

// The map is the web page's own SVG, turned into a picture.
let mapShot = 0;
function drawHeadsetMap(source) {
  const copy = source.cloneNode(true), NS = 'http://www.w3.org/2000/svg';
  copy.setAttribute('width', map.w); copy.setAttribute('height', map.h); copy.setAttribute('font-family', 'system-ui, sans-serif');
  const style = document.createElementNS(NS, 'style'); style.textContent = document.querySelector('style').textContent;
  const defs = document.createElementNS(NS, 'defs'); defs.append(...[...document.querySelectorAll('symbol')].map(e => e.cloneNode(true)));
  copy.prepend(style, defs);
  const shot = ++mapShot, img = new Image();
  img.onload = () => { if (shot !== mapShot) return; clear(map); map.g.drawImage(img, 0, 0); map.tex.needsUpdate = true; };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}
function drawHeadsetTrack() {
  clear(track);
  const g = track.g, left = 760, step = (track.w - left - 12) / (state.top + 1), col = k => 400 + k * 130;
  g.fillStyle = '#9aa6c8'; g.font = '26px system-ui'; g.fillText('Held now (and gained each turn) · Breakthrough track, with the price of each step', 16, 30);
  g.fillStyle = '#fff'; g.font = 'bold 30px system-ui'; g.fillText('Player', 16, 100);
  RES.forEach((res, k) => art(g, `i-${res}`, col(k) - 4, 72, 36));
  for (let n = 0; n <= state.top; n++) {
    const x = left + n * step, mid = x + step / 2;
    g.fillStyle = '#1c2647'; g.fillRect(x, 44, step - 4, 96);
    g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = 'bold 30px system-ui'; g.fillText(n, mid, 72);
    g.fillStyle = '#c9d3f0'; g.font = '26px system-ui';
    if (n) ['compute', 'talent'].forEach((res, k) => { g.fillText(state.prices[n - 1], mid - 14, 102 + k * 30); art(g, `i-${res}`, mid, 81 + k * 30, 26); });
  }
  state.players.forEach((p, i) => {
    const y = 148 + i * 45;
    g.globalAlpha = p.out ? .4 : 1;
    art(g, `f-${i}`, 16, y + 8, 42, 28);
    g.textAlign = 'left'; g.fillStyle = p.color; g.font = 'bold 30px system-ui';
    const name = `${label(p)}${p.human ? '' : ' (AI)'}${p.out ? ' out' : ''}`;
    g.fillText(name, 70, y + 32, 310);
    if (i === state.turn) g.fillRect(70, y + 38, Math.min(310, g.measureText(name).width), 3);
    RES.forEach((res, k) => {
      g.fillStyle = '#fff'; g.font = 'bold 30px system-ui'; g.fillText(p[res], col(k), y + 32);
      g.fillStyle = '#8fd6a8'; g.font = '24px system-ui'; g.fillText(`+${state.income[i][k]}`, col(k) + 36, y + 32);
    });
    for (let n = 0; n <= state.top; n++) {
      const x = left + n * step;
      g.fillStyle = n === p.progress ? p.color : n < p.progress ? p.color + '55' : '#1c2647'; g.fillRect(x, y + 2, step - 4, 41);
      if (n === p.progress) { g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = 'bold 30px system-ui'; g.fillText(n, x + step / 2, y + 33); }
    }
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
function drawHeadsetNews() {
  clear(news);
  const g = news.g, who = incomeSeat();
  g.fillStyle = '#9aa6c8'; g.font = 'bold 32px system-ui'; g.fillText("What's happening", 16, 40);
  g.fillStyle = '#e8ecf8'; g.font = '28px system-ui';
  let y = 82;
  for (const entry of state.log) { if (y > 405) break; y = wrap(g, entry, 16, y, 960, 34); }
  if (who !== undefined) {
    g.fillStyle = '#9aa6c8'; g.font = 'bold 32px system-ui'; g.fillText(`Where ${label(state.players[who])}'s income comes from`, 1048, 40);
    y = 82;
    for (const d of incomeData(who)) {
      g.fillStyle = '#fff'; g.font = 'bold 28px system-ui'; g.fillText(`+${d.n}`, 1048, y); art(g, `i-${d.res}`, 1098, y - 25, 32);
      g.font = '28px system-ui'; y = wrap(g, `from ${d.from}`, 1140, y, 890, 32);
      g.fillStyle = '#9aa6c8'; g.font = '23px system-ui'; y = wrap(g, d.more, 1048, y, 980, 28) + 8;
    }
  }
  news.tex.needsUpdate = true;
}
function drawHeadset() { drawHeadsetTrack(); drawHeadsetNews(); }

// ---- in-headset panel: your moves beside the board, or the splash screen in front of you
const panel = canvasPlane(1024, 1280, 1, 1.25);
panel.mesh.visible = false; scene.add(panel.mesh);
let hits = [], howTo = false;
function drawPanel(m) {
  const splash = !$('splash').hidden, g = panel.g; hits = [];
  board.visible = !splash;
  panel.mesh.position.set(splash ? 0 : 1.42, splash ? 1.35 : 1.4, splash ? -1.5 : -1.05); panel.mesh.rotation.y = splash ? 0 : -.7;
  clear(panel, '#141b33');
  g.fillStyle = '#fff'; g.font = 'bold 46px system-ui';
  let y = wrap(g, 'Recursive: The Takeover', 32, 66, 960, 54) + 4;
  const text = (line, size = 30, colour = '#e8ecf8') => { g.fillStyle = colour; g.font = `${size}px system-ui`; y = wrap(g, line, 32, y, 960, size * 1.3); };
  // Buttons flow left to right, as they do on the page.
  const buttons = list => {
    let x = 32;
    g.font = '30px system-ui';
    for (const b of list) {
      const w = Math.min(960, g.measureText(b.text).width + 44);
      if (x + w > 992) { x = 32; y += 76; }
      g.fillStyle = b.hl ? '#4f6bd8' : '#26325c'; g.beginPath(); g.roundRect(x, y - 24, w, 64, 10); g.fill();
      g.fillStyle = b.on ? '#fff' : '#66709a'; g.fillText(b.text, x + 22, y + 18, w - 40);
      if (b.on) hits.push({x, y:y - 24, w, h:64, fn:b.fn});
      x += w + 12;
    }
    if (list.length) y += 92;
  };
  const toggle = {text:howTo ? 'Hide how to play' : 'How to play', on:true, fn:() => { howTo = !howTo; drawPanel(m); }};
  if (howTo && splash) {
    buttons([toggle]);
    for (const p of document.querySelectorAll('details p')) { text(p.innerText || p.textContent, 22); y += 6; }
  } else if (splash) {
    // Whatever the web splash screen offers, the headset offers too.
    let row = [];
    for (const e of $('menu').children) {
      if (e.tagName === 'BUTTON') row.push({text:e.textContent, on:!e.disabled, hl:e.className === 'on', fn:() => e.click()});
      else { buttons(row); row = []; text(e.textContent); y += 24; }
    }
    buttons(row);
    text(`Game ${location.hash.slice(1)}. ${state.people === 1 ? 'Only you are here.' : `${state.people} browsers are here.`}`, 26, '#9aa6c8');
    y += 24; buttons([toggle]);
  } else {
    for (const line of m.lines) text(line);
    y += 24;
    buttons(m.buttons.filter(b => !b.menu));
    buttons([{text:'Options', on:true, fn:() => $('options').click()}]);
  }
  panel.tex.needsUpdate = true;
}

// ---- side panel
function el(tag, text, attrs = {}) { const e = document.createElement(tag); e.textContent = text; Object.assign(e, attrs); return e; }
// The splash screen holds everything about the game itself; the side panel only the player's moves.
let menuOpen = false, greeted = false, ending = false;
$('options').onclick = () => { menuOpen = true; ending = false; render(); };
const asButton = b => el('button', b.text, {onclick:b.fn, disabled:!b.on, className:b.hl ? 'on' : ''});
function drawSplash(m) {
  const lobby = state.lobby;
  $('splash').hidden = !(lobby || menuOpen);
  $('options').hidden = lobby;
  if (lobby) { $('menu').replaceChildren(...m.lines.map(l => el('p', l)), ...m.buttons.map(asButton)); return; }
  const items = [el('p', `A game is under way (round ${state.round}).`),
    el('button', 'Back to the game', {className:'on', onclick:() => { menuOpen = false; render(); }})];
  const seats = m.buttons.filter(b => b.menu);
  if (seats.length) items.push(el('p', 'Take over a seat from the AI:'), ...seats.map(asButton));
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
  $('status').replaceChildren(...(state.lobby ? [] : m.lines.map(l => el('div', l))));
  $('buttons').replaceChildren(...(state.lobby ? [] : m.buttons.filter(b => !b.menu).map(asButton)));
  $('log').replaceChildren();
  if (state.lobby) { $('map').replaceChildren(); $('track').replaceChildren(); $('income').replaceChildren(); }
  else {
    drawHeadsetMap(drawMap());
    drawFlatTrack();
    drawHeadset();
    $('log').append(...state.log.map(l => el('div', l)));
  }
  drawSplash(m);
  drawInvite();
  drawPanel(m);
}
function drawInvite() {
  const here = state.people === 1 ? 'Only you are here.' : `${state.people} browsers are here.`;
  const copy = el('button', 'Copy invite link', {onclick:() => navigator.clipboard?.writeText(location.href).then(() => { copy.textContent = 'Copied'; })});
  const fresh = el('button', 'New separate game', {onclick:() => { location.hash = newCode(); }});
  $('invite').replaceChildren(el('div', `Game ${location.hash.slice(1)}. ${here}`), copy, fresh, el('small', location.href));
}

// ---- input
const ray = new THREE.Raycaster();
// Where a pointer lands on the map picture, in the SVG's own units.
function regionAt(uv) {
  const x = uv.x * 1240, y = (1 - uv.y) * 765;
  return state.regions.find(r => Math.abs(x - (r.x * 12.4 - 36)) <= 52 && Math.abs(y - (r.y * 10 - 34)) <= 32)?.id;
}
function hitTest() {
  scene.updateMatrixWorld();
  const found = ray.intersectObjects(board.visible ? [panel.mesh, map.mesh] : [panel.mesh])[0];
  if (!found) return;
  if (found.object === panel.mesh) {
    const x = found.uv.x * panel.w, y = (1 - found.uv.y) * panel.h;
    hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h)?.fn();
  } else pickRegion(regionAt(found.uv));
}
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  c.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -2.5)])));
  c.addEventListener('select', () => {
    ray.setFromXRController(c); hitTest();
  });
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
    session.addEventListener('end', () => { session = null; button.textContent = enter; scene.background = dark; panel.mesh.visible = false; });
    scene.background = session.environmentBlendMode === 'opaque' ? dark : null;
    panel.mesh.visible = true; button.textContent = 'Leave the headset view';
    renderer.xr.setReferenceSpaceType('local-floor');
    await renderer.xr.setSession(session);
  };
  document.body.append(button);
}
offerHeadset();

renderer.setAnimationLoop(() => renderer.render(scene, camera));
connect();
