// Every sound is made here from a few notes, so there are no files to load.
let ctx = null, out = null, on = true;
try { on = localStorage.getItem('sound') !== 'off'; } catch { /* private window: on */ }
export const soundOn = () => on;
export function setSound(to) {
  on = to;
  try { localStorage.setItem('sound', on ? 'on' : 'off'); } catch { /* not kept */ }
  if (on) play('click');
}
// Browsers only allow sound after a press.
function wake() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = new Ctx(); out = ctx.createDynamicsCompressor();
    const volume = ctx.createGain(); volume.gain.value = .5; out.connect(volume).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}
for (const press of ['pointerdown', 'keydown']) addEventListener(press, wake, {capture:true});

// One note: pitch in Hz, when it starts and how long it rings in seconds, and where it slides to.
function note(hz, {at = 0, long = .2, loud = .2, wave = 'sine', to = hz} = {}) {
  const t = ctx.currentTime + at, osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = wave; osc.frequency.setValueAtTime(hz, t); osc.frequency.exponentialRampToValueAtTime(to, t + long);
  gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(loud, t + .008); gain.gain.exponentialRampToValueAtTime(.0008, t + long);
  osc.connect(gain).connect(out); osc.start(t); osc.stop(t + long + .02);
}
// A short burst of filtered noise: a card sliding, a thump on a table.
function brush({at = 0, long = .12, loud = .2, from = 2400, to = 800} = {}) {
  const t = ctx.currentTime + at, size = Math.ceil(ctx.sampleRate * long), data = ctx.createBuffer(1, size, ctx.sampleRate), samples = data.getChannelData(0);
  for (let n = 0; n < size; n++) samples[n] = (Math.random() * 2 - 1) * (1 - n / size) ** 2;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  source.buffer = data; filter.type = 'bandpass'; filter.Q.value = .9;
  filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + long); gain.gain.value = loud;
  source.connect(filter).connect(gain).connect(out); source.start(t);
}
const tune = (notes, gap, rest) => notes.forEach((hz, n) => note(hz, {at:n * gap, ...rest}));
const SOUNDS = {
  click: () => note(900, {long:.05, loud:.06, wave:'triangle'}),
  turn: () => tune([523, 784], .13, {long:.5, loud:.17}),
  take: () => { brush({from:500, to:140, long:.18, loud:.6}); note(196, {long:.3, loud:.2, to:147}); },
  lost: () => { brush({from:400, to:120, long:.22, loud:.6}); tune([311, 233], .14, {long:.35, loud:.16, wave:'triangle'}); },
  build: () => { brush({from:1600, to:900, long:.06, loud:.5}); brush({at:.13, from:1800, to:1000, long:.06, loud:.5}); note(392, {at:.13, long:.25, loud:.1}); },
  // Each step up the track is a tone higher.
  step: k => { tune([262, 330], .09, {long:.35, loud:.13}); note(262 * 2 ** (k / 6), {at:.18, long:.6, loud:.16}); },
  card: () => { brush({from:1200, to:4200, long:.2, loud:.35}); note(1175, {at:.16, long:.5, loud:.07}); },
  tension: () => note(147, {long:.25, loud:.15, wave:'triangle', to:156}),
  war: () => tune([110, 110, 87], .32, {long:.55, loud:.2, wave:'sawtooth'}),
  alarm: () => tune([440, 587, 440, 587], .16, {long:.2, loud:.11, wave:'square'}),
  bid: k => { brush({from:900, to:200, long:.15, loud:.6}); note(165 * 2 ** (k / 12), {long:.5, loud:.22, wave:'triangle'}); },
  stopped: () => tune([392, 330, 262, 196], .13, {long:.45, loud:.16, wave:'triangle'}),
  win: () => tune([392, 523, 659, 784, 1047], .13, {long:.8, loud:.16}),
  lose: () => tune([330, 311, 262, 196], .22, {long:.7, loud:.15}),
};
export function play(name, k) { if (on && ctx?.state === 'running' && !document.hidden) SOUNDS[name](k); }

// What to play when the game moves on from one state to the next. Only the most important thing is heard.
export function playChange(was, now) {
  if (!was || was.lobby || now.lobby) return;
  const mine = i => now.mine.includes(i);
  if (now.phase === 'over' && was.phase !== 'over') return play(!now.mine.length || mine(now.winner) ? 'win' : 'lose');
  if (now.phase === 'contain' && was.phase !== 'contain') return play('alarm');
  if (now.phase === 'reveal') {
    if (was.phase !== 'reveal') return play('alarm');
    return now.contain.bids.length > was.contain.bids.length ? play('bid', now.contain.total) : undefined;
  }
  if (was.phase === 'reveal' && now.phase === 'action') return play('stopped');
  if (now.war && !was.war) return play('war');
  const taken = now.regions.filter((r, n) => r.owner !== was.regions[n].owner), count = (s, k) => s.regions.reduce((sum, r) => sum + r[k], 0);
  const climber = now.players.findIndex((p, i) => p.progress > was.players[i].progress && (mine(i) || now.turn === was.turn));
  if (taken.some(r => mine(was.regions.find(o => o.id === r.id).owner))) return play('lost');
  if (now.round !== was.round) play('card');
  // Your turn is announced over whatever the last country did.
  if (now.phase === 'action' && mine(now.turn) && now.turn !== was.turn) return play('turn');
  if (now.round !== was.round) return;
  if (taken.length) return play('take');
  if (climber >= 0) return play('step', now.players[climber].progress);
  if (['universities', 'fabs', 'markets'].some(k => count(now, k) > count(was, k))) return play('build');
  if (now.tension > was.tension) return play('tension');
}
