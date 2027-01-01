// Thin client: draws the server's state and sends what the player clicked.
import * as THREE from 'three';
import { VRButton } from './vendor/VRButton.js';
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
}
// Where a player's next income comes from, one line per resource.
function incomeSources(i) {
  const s = state, kinds = {money:['market'], compute:['chips', 'energy'], talent:['talent']};
  return RES.map((res, k) => {
    const held = s.regions.filter(r => r.owner === i && (isHome(r) || kinds[res].includes(r.kind)));
    const parts = [...held.map(r => `${!isHome(r) && r.kind === 'chips' ? 2 : 1} ${r.name}`)];
    const more = s.regions.filter(r => r.owner !== i && !isHome(r) && kinds[res].includes(r.kind)).map(r => r.name);
    const row = el('div', '');
    row.append(el('b', `+${s.income[i][k]} `), icon(res), ' from ', (parts.join(' + ') || 'no regions give this') + (s.war ? ', halved by war' : ''),
      el('small', `Get more by taking ${more.join(', ')}.`));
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
  const who = state.mine.includes(state.turn) ? state.turn : state.mine[0];
  $('income').replaceChildren(...(who === undefined ? [] : [el('h2', `Where ${label(state.players[who])}'s income comes from`), ...incomeSources(who)]));
}

// ---- 3D board, for headsets
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#0b1020');
const camera = new THREE.PerspectiveCamera(45, 1, .05, 50);
scene.add(new THREE.HemisphereLight('#ffffff', '#223', 2.2));
const table = new THREE.Group(); table.position.set(0, .8, -1.3); scene.add(table);
const sea = new THREE.Mesh(new THREE.BoxGeometry(2.3, .04, 1.5), new THREE.MeshStandardMaterial({color:'#12305a'}));
sea.position.y = -.02; table.add(sea);
const pos = r => new THREE.Vector3((r.x - 53) * .022, 0, (r.y - 41) * .019);

function canvasPlane(w, h, mw, mh) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), new THREE.MeshBasicMaterial({map:tex, transparent:true}));
  return {mesh, g:c.getContext('2d'), tex, w, h};
}
const tiles = {};
function buildBoard() {
  const links = state.links.split(' ').map(l => l.split('-'));
  const by = Object.fromEntries(state.regions.map(r => [r.id, r]));
  const pts = links.filter(([a, b]) => Math.abs(by[a].x - by[b].x) < 60).flatMap(([a, b]) => [pos(by[a]).setY(.004), pos(by[b]).setY(.004)]);
  table.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color:'#5f7fb8'})));
  for (const r of state.regions) {
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(.07, .075, .03, 6), new THREE.MeshStandardMaterial());
    hex.position.copy(pos(r)).setY(.015); hex.userData.region = r.id;
    const tag = canvasPlane(256, 104, .19, .077);
    tag.mesh.position.copy(pos(r)).add(new THREE.Vector3(0, .06, .05)); tag.mesh.rotation.x = -.85;
    table.add(hex, tag.mesh);
    tiles[r.id] = {hex, tag};
  }
}
function drawBoard() {
  if (!Object.keys(tiles).length) buildBoard();
  const targets = new Set(state.options?.find(o => o.action === picking)?.targets.map(t => t.target));
  for (const r of state.regions) {
    const {hex, tag} = tiles[r.id];
    const color = r.owner === null ? '#8a93a8' : state.players[r.owner].color;
    hex.material.color.set(color);
    hex.material.emissive.set(targets.has(r.id) ? '#ffffff' : '#000000'); hex.material.emissiveIntensity = .45;
    const g = tag.g; g.clearRect(0, 0, 256, 104);
    g.fillStyle = 'rgba(8,12,28,.85)'; g.beginPath(); g.roundRect(0, 0, 256, 104, 14); g.fill();
    g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = 'bold 28px system-ui'; g.fillText(r.name, 128, 32, 244);
    g.font = '22px system-ui'; g.fillStyle = '#aeb9da'; const home = r.owner !== null && state.players[r.owner].home === r.id;
    g.fillText(`${home ? 'home: +1 of each' : GIVES[r.kind]} · def ${r.stability}`, 128, 62, 244);
    const dep = r.dep.map((v, i) => [v, i]).filter(([v]) => v);
    dep.forEach(([v, i], n) => { g.fillStyle = state.players[i].color; g.font = 'bold 28px system-ui'; g.fillText(v, 128 + (n - (dep.length - 1) / 2) * 38, 95); });
    tag.tex.needsUpdate = true;
  }
}

// ---- breakthrough track, standing along the back of the board
const track = canvasPlane(2048, 520, 2.3, .584);
track.mesh.position.set(0, .26, -.9); track.mesh.rotation.x = -.35; track.mesh.visible = false; table.add(track.mesh);
function drawTrack() {
  const g = track.g, left = 300, step = (2048 - left - 20) / (state.top + 1);
  track.mesh.visible = true;
  g.fillStyle = '#141b33'; g.fillRect(0, 0, 2048, 520);
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = 'bold 36px system-ui'; g.fillText('BREAKTHROUGH', 16, 50, left - 28);
  g.fillStyle = '#aeb9da'; g.font = '26px system-ui'; g.fillText('price: compute + talent', 16, 100, left - 28);
  for (let n = 0; n <= state.top; n++) {
    const x = left + n * step;
    g.fillStyle = n === state.top ? '#7a2230' : n % 2 ? '#1c2647' : '#222d54'; g.fillRect(x, 0, step - 4, 520);
    g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = 'bold 44px system-ui'; g.fillText(n, x + step / 2, 52);
    g.fillStyle = '#aeb9da'; g.font = '26px system-ui';
    if (n) g.fillText(`${state.prices[n - 1]} + ${state.prices[n - 1]}`, x + step / 2, 98);
  }
  state.players.forEach((p, i) => {
    const y = 148 + i * 66, x = left + p.progress * step + step / 2;
    g.globalAlpha = p.out ? .3 : 1;
    g.textAlign = 'left'; g.fillStyle = p.color; g.font = `${i === state.turn ? 'bold ' : ''}32px system-ui`;
    g.fillText(`${label(p)}${p.human ? '' : ' (AI)'}${p.out ? ' out' : ''}`, 20, y + 11, left - 30);
    g.fillRect(left, y - 3, x - left, 6); g.beginPath(); g.arc(x, y, 27, 0, 7); g.fill();
    g.textAlign = 'center'; g.fillStyle = '#0b1020'; g.font = 'bold 30px system-ui'; g.fillText(p.progress, x, y + 11);
    g.globalAlpha = 1;
  });
  track.tex.needsUpdate = true;
}

// ---- in-headset panel, drawn from the same model
const panel = canvasPlane(1024, 1024, 1.1, 1.1);
panel.mesh.position.set(1.5, 1.35, -1.1); panel.mesh.rotation.y = -.75; panel.mesh.visible = false; scene.add(panel.mesh);
let hits = [];
function drawPanel(m) {
  const g = panel.g; hits = [];
  g.fillStyle = '#141b33'; g.fillRect(0, 0, 1024, 1024);
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '34px system-ui';
  let y = 46;
  for (const l of m.lines) { g.fillText(l, 24, y, 976); y += 44; }
  const cols = m.buttons.length > 9 ? 2 : 1, w = cols === 2 ? 484 : 976, h = Math.min(64, (1000 - y) / Math.ceil(m.buttons.length / cols) - 8);
  m.buttons.forEach((b, n) => {
    const x = 24 + (n % cols) * 492, by = y + Math.floor(n / cols) * (h + 8);
    g.fillStyle = b.hl ? '#4f6bd8' : '#26325c'; g.fillRect(x, by, w, h);
    g.fillStyle = b.on ? '#fff' : '#66709a'; g.font = `${Math.min(30, h * .6)}px system-ui`; g.fillText(b.text, x + 14, by + h * .68, w - 24);
    if (b.on) hits.push({x, y:by, w, h, fn:b.fn});
  });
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
  track.mesh.visible = !state.lobby;
  if (state.lobby) { $('map').replaceChildren(); $('track').replaceChildren(); $('income').replaceChildren(); }
  else {
    drawMap();
    drawFlatTrack();
    drawBoard();
    drawTrack();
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
function hitTest() {
  const found = ray.intersectObjects([panel.mesh, ...Object.values(tiles).map(t => t.hex)].filter(o => o.visible))[0];
  if (!found) return;
  if (found.object === panel.mesh) {
    const x = found.uv.x * 1024, y = (1 - found.uv.y) * 1024;
    hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h)?.fn();
  } else pickRegion(found.object.userData.region);
}
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  c.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -2)])));
  c.addEventListener('select', () => {
    ray.setFromXRController(c); hitTest();
  });
  scene.add(c);
}
renderer.xr.addEventListener('sessionstart', () => { panel.mesh.visible = true; });
renderer.xr.addEventListener('sessionend', () => { panel.mesh.visible = false; });
navigator.xr?.isSessionSupported('immersive-vr').then(ok => { if (ok) document.body.append(VRButton.createButton(renderer)); });

renderer.setAnimationLoop(() => renderer.render(scene, camera));
connect();
