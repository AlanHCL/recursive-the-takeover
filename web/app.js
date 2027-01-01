// Thin client: draws the server's state and sends what the player clicked.
import * as THREE from 'three';
import { VRButton } from './vendor/VRButton.js';

const NAMES = {invest:'Invest',research:'Research',resist:'Resist',spy:'Spy',sabotage:'Sabotage',push:'Raise tension',attack:'Attack'};
const ICON = {chips:'chips',energy:'energy',talent:'talent',market:'market'};
const SEATS = ['America','Europe','China','India','Gulf States','Brazil'];
const $ = id => document.getElementById(id);
let token = sessionStorage.getItem('takeoff');
if (!token) { token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'); sessionStorage.setItem('takeoff', token); }
let state = null, picking = null, ws;
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => send({type:'hello', token});
  ws.onmessage = e => { const next = JSON.parse(e.data); if (!next.options?.some(o => o.action === picking && o.targets.length)) picking = null; state = next; render(); };
  ws.onclose = () => { $('status').textContent = 'Disconnected. Retrying…'; setTimeout(connect, 1000); };
}

// ---- what can be pressed right now (shared by the side panel and the VR panel)
const label = p => p.is_company ? p.company : p.country;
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
  lines.push(`Round ${s.round}/${s.rounds}   Tension ${s.tension}/10${s.war ? '   WAR' : ''}`);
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
    lines.push(`Your turn: ${label(p)} (${s.actions} actions left)`, `Money ${p.money}  Compute ${p.compute}  Talent ${p.talent}`);
    if (picking) {
      const o = s.options.find(o => o.action === picking);
      lines.push(`${NAMES[picking]}: choose a target${o.targets.some(t => typeof t.target === 'string') ? ' (or click the map)' : ''}`);
      for (const t of o.targets) {
        const name = typeof t.target === 'string' ? s.regions.find(r => r.id === t.target).name : label(s.players[t.target]);
        btn(`${name} (${costText(t)})`, () => { send({type:'act', action:o.action, target:t.target}); picking = null; });
      }
      btn('Back', () => { picking = null; render(); });
    } else {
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

// ---- 3D board
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
$('scene').append(renderer.domElement);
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
    g.font = '22px system-ui'; g.fillStyle = '#aeb9da'; g.fillText(`${ICON[r.kind]} · stability ${r.stability}`, 128, 62, 244);
    const dep = r.dep.map((v, i) => [v, i]).filter(([v]) => v);
    dep.forEach(([v, i], n) => { g.fillStyle = state.players[i].color; g.font = 'bold 28px system-ui'; g.fillText(v, 128 + (n - (dep.length - 1) / 2) * 38, 95); });
    tag.tex.needsUpdate = true;
  }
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
  if (!state.lobby) state.players.forEach(p => { g.fillStyle = p.color; g.font = '26px system-ui'; g.fillText(`${label(p)}: step ${p.progress}${p.out ? ' (out)' : ''}`, 24, y, 976); y += 30; });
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
function render() {
  const m = model();
  $('status').replaceChildren(...m.lines.map(l => el('div', l)));
  $('buttons').replaceChildren(...m.buttons.map(b => el('button', b.text, {onclick:b.fn, disabled:!b.on, className:b.hl ? 'on' : ''})));
  $('players').replaceChildren(); $('log').replaceChildren();
  if (!state.lobby) {
    drawBoard();
    $('players').append(el('h2', 'Breakthrough track'), ...state.players.map(p => {
      const row = el('div', '', {className:'row'}), dot = el('span', '', {className:'dot'});
      dot.style.background = p.color;
      row.append(dot, el('span', `${label(p)} ${p.progress}/${state.top}${p.human ? '' : ' · AI'}${p.out ? ' · out' : ''}`));
      return row;
    }));
    $('log').append(...state.log.map(l => el('div', l)));
    if (state.mine.length === 0) $('buttons').append(el('button', 'Back to lobby', {onclick:() => send({type:'reset'}), disabled:state.players.some(p => p.human)}));
  }
  drawPanel(m);
}

// ---- input
const ray = new THREE.Raycaster();
function hitTest() {
  const found = ray.intersectObjects([panel.mesh, ...Object.values(tiles).map(t => t.hex)].filter(o => o.visible))[0];
  if (!found) return;
  if (found.object === panel.mesh) {
    const x = found.uv.x * 1024, y = (1 - found.uv.y) * 1024;
    hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h)?.fn();
  } else if (picking && state.options.find(o => o.action === picking)?.targets.some(t => t.target === found.object.userData.region)) {
    send({type:'act', action:picking, target:found.object.userData.region}); picking = null;
  }
}
renderer.domElement.addEventListener('click', e => {
  const b = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), camera);
  hitTest();
});
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i);
  c.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -2)])));
  c.addEventListener('select', () => {
    ray.setFromXRController(c); hitTest();
  });
  scene.add(c);
}
renderer.xr.addEventListener('sessionstart', () => { panel.mesh.visible = true; });
renderer.xr.addEventListener('sessionend', () => { panel.mesh.visible = false; resize(); });
navigator.xr?.isSessionSupported('immersive-vr').then(ok => { if (ok) document.body.append(VRButton.createButton(renderer)); });

function resize() {
  const {clientWidth:w, clientHeight:h} = $('scene');
  renderer.setSize(w, h); camera.aspect = w / h;
  // Pull the camera back until the whole table width fits.
  const d = Math.max(2.1, 1.25 / (Math.tan(camera.fov * Math.PI / 360) * camera.aspect));
  camera.position.set(0, .8 + d * .82, -1.3 + d * .57); camera.lookAt(0, .8, -1.3); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => renderer.render(scene, camera));
connect();
