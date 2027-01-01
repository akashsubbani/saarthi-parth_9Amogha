import { createMotifs } from './motifs.js';

const Parser = window.RoverParser, Arm = window.RoverArm, PracticeRover = window.PracticeRover;
const $ = id => document.getElementById(id);
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem('saarthi-' + k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem('saarthi-' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

/* ---------- Settings (kept on this device) ---------- */
const DEFAULTS = { lang: 'en-IN', sayOk: true, armSpeed: 60, gripOpen: Arm.OPEN, gripShut: Arm.SHUT, armStep: 25, driveSec: 2, swap0: false, swap1: false, swap2: false, cm2s: 60, turnMs: 600 };
const cfg = Object.assign({}, DEFAULTS, store.get('settings', {}));
if (cfg.grip) { if (cfg.grip !== 60) cfg.gripShut = 180 - cfg.grip; delete cfg.grip; }  // from before the gripper's direction was corrected
const between = (v, lo, hi, or) => (Number.isFinite(+v) && v !== '' ? Math.min(hi, Math.max(lo, +v)) : or);
function showSettings() { Object.keys(DEFAULTS).forEach(k => { if ($(k).type === 'checkbox') $(k).checked = cfg[k]; else $(k).value = cfg[k]; }); }
function readSettings() {
  Object.assign(cfg, {
    lang: $('lang').value, sayOk: $('sayOk').checked, armSpeed: +$('armSpeed').value,
    gripOpen: between($('gripOpen').value, 55, 125, DEFAULTS.gripOpen), gripShut: between($('gripShut').value, 55, 125, DEFAULTS.gripShut),
    armStep: Math.round(between($('armStep').value, 5, 60, DEFAULTS.armStep)), driveSec: between($('driveSec').value, 0.5, 10, DEFAULTS.driveSec),
    swap0: $('swap0').checked, swap1: $('swap1').checked, swap2: $('swap2').checked, cm2s: between($('cm2s').value, 4, 600, DEFAULTS.cm2s), turnMs: between($('turnMs').value, 100, 3000, DEFAULTS.turnMs),
  });
  store.set('settings', cfg);
  send('AV ' + cfg.armSpeed); labelGrip();
}

/* ---------- Each servo's default position and safe range ---------- */
const four = (v, or) => (Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v.slice() : or.slice());
const setup = (s => ({ low: four(s.low, Arm.MIN), high: four(s.high, Arm.MAX), def: four(s.def, Arm.HOME), unsent: !!s.unsent,
  swap: Array.isArray(s.swap) ? s.swap : [] }))(store.get('arm', null) || {});
Arm.setLimits(setup.low, setup.high);
let asked = false;  // waiting for the rover to answer about these

/* ---------- What the rover last reported ---------- */
const state = { speed: 70, drive: 'STOP', at: setup.def.map(Arm.clamp), target: setup.def.map(Arm.clamp), armMoving: false, noArm: false };
const motifs = createMotifs($('view'));
let mode = 'remote', view = null, dragging = -1, quiet = null, waiting = null;

const WORDS = { STOP: 'Ready', F: 'Going forward', B: 'Going back', L: 'Turning left', R: 'Turning right', FL: 'Forward left', FR: 'Forward right' };
function warn(text) {
  clearTimeout(warn.timer);
  $('warn').hidden = !text; $('warn').textContent = text || '';
  if (text) warn.timer = setTimeout(() => { $('warn').hidden = true; }, 6000);
}
function showDrive(m) {
  clearTimeout(quiet);
  if (m !== 'STOP') quiet = setTimeout(() => showDrive('STOP'), 1600);  // reports come twice a second
  state.drive = m; document.body.dataset.drive = m;
  if (view) view.setDrive(m, state.speed);
  motifs.set({ drive: m, speed: state.speed });
  showStatus();
}
function showStatus() {
  const link = document.body.dataset.link;
  const busy = state.drive !== 'STOP' ? WORDS[state.drive] : state.armMoving ? 'Arm moving' : '';
  $('status').textContent = link === 'seeking' ? 'Connecting' : link === 'on'
    ? (state.noArm ? 'Connected, no arm' : busy || 'Connected')
    : busy ? 'Practising: ' + busy.toLowerCase() : 'No rover connected, practising';
}
// Replies from the real rover and the practice rover both come here.
function fromRover(raw) {
  const p = raw.trim().split(' ');
  if (p[0] === 'STAT') showDrive(WORDS[p[1]] ? p[1] : 'STOP');
  else if (p[0] === 'A' && p[1] === 'NONE') {
    if (!state.noArm) warn('The rover couldn\'t start its servos. Switch it off and on again.');
    state.noArm = true; state.armMoving = false; motifs.set({ arm: false }); settle(false); showStatus();
  } else if (p[0] === 'A') {
    const a = p.slice(1, 5).map(Number);
    if (a.some(v => !Number.isFinite(v))) return;
    state.noArm = false; state.at = a; state.armMoving = p[5] === 'M';
    // The sliders follow the arm unless a finger or an unfinished move is ahead of it.
    if (!state.armMoving && dragging < 0 && !pending && !waiting) state.target = a.slice();
    if (view) view.setArm(a);
    motifs.set({ arm: state.armMoving });
    showJoints(); showStatus();
    // If the word "REACHED" got lost on the way, the position itself says so.
    if (!state.armMoving && waiting && waiting.to && a.every((v, c) => Math.abs(v - waiting.to[c]) <= 1)) settle(true, 'REACHED');
  } else if (['N', 'M', 'D'].includes(p[0])) {
    const key = { N: 'low', M: 'high', D: 'def' }[p[0]];
    setup[key] = four(p.slice(1).map(Number), setup[key]);
    if (p[0] !== 'D') return;
    asked = false;
    if (rx) { if (setup.unsent) $('defNote').textContent = 'Saved on the rover.'; setup.unsent = false; }
    keepSetup(); fillSetup(setup, true);
  } else if (p[0] === 'ERR' && asked) {
    asked = false; warn('This rover has older software, so it can\'t keep your arm setup. Upload the new firmware.');
  } else if (p[0] === 'DONE') settle(true, 'DONE');
  else if (p[0] === 'REACHED') settle(true, 'REACHED');
  else if (p[0] === 'LIMIT') { warn('Stopped: the arm is too close to the rover or the floor. ' + (mode === 'remote' ? 'Tap Default' : 'Say "default"') + ' to lift it clear.'); state.target = state.at.slice(); settle(false); }
  else if (p[0] === 'TIMEOUT') settle(false);
}

/* ---------- Bluetooth (Nordic UART Service), or the practice rover ---------- */
const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e', NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const enc = new TextEncoder(), dec = new TextDecoder();
let device = null, rx = null, chain = Promise.resolve(), wantLink = false, beat = null, practice = null, clock = null;

function startPractice() {
  if (practice) return;
  practice = new PracticeRover(fromRover);
  practice.at = state.at.slice(); practice.to = state.at.slice();
  practice.send('V ' + state.speed); practice.send('AV ' + cfg.armSpeed);
  let last = performance.now();
  clock = setInterval(() => { const now = performance.now(); if (practice) practice.tick(Math.min(1000, now - last)); last = now; }, 40);
}
function stopPractice() { clearInterval(clock); practice = null; }

function send(cmd) {
  if (practice) { practice.send(cmd); return Promise.resolve(); }
  const ch = rx;
  if (!ch) return Promise.resolve();
  // One write at a time; Bluetooth refuses overlapping ones.
  chain = chain.then(() => (ch === rx ? ch.writeValueWithResponse(enc.encode(cmd)) : null)).catch(() => {});
  return chain;
}
// A moving slider makes many positions; only the newest one is worth sending.
let pending = false;
function sendArm(target) {
  state.target = target.slice();
  if (pending) return;
  pending = true;
  setTimeout(() => { pending = false; send('A ' + state.target.map(Math.round).join(' ')); }, 50);
}

function setLink(link) {
  document.body.dataset.link = link;
  $('connectBtn').textContent = link === 'on' ? 'Disconnect' : link === 'seeking' ? 'Cancel' : 'Connect rover';
  showStatus();
}
async function openLink() {
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(NUS);
  const tx = await service.getCharacteristic(NUS_TX), write = await service.getCharacteristic(NUS_RX);
  if (!wantLink) { device.gatt.disconnect(); return; }
  cancel(); stopPractice(); showDrive('STOP'); motifs.set({ arm: false });
  state.noArm = false; state.armMoving = false; dragging = -1;
  tx.oncharacteristicvaluechanged = e => fromRover(dec.decode(e.target.value));
  rx = write; chain = Promise.resolve();
  await tx.startNotifications();
  send('V ' + state.speed); send('AV ' + cfg.armSpeed);
  if (setup.unsent) sendSetup(); else { asked = true; send('D'); }
  clearInterval(beat);
  beat = setInterval(() => send('HB'), 400);  // the rover stops if this goes quiet
  setLink('on'); keepAwake();
}
async function connect() {
  if (!navigator.bluetooth) return warn(/iPhone|iPad|Macintosh.*Mobile/.test(navigator.userAgent)
    ? 'Safari has no Bluetooth for websites. Use Chrome on an Android phone, tablet or a computer.'
    : 'This browser has no Bluetooth for websites. Open this page in Chrome or Edge.');
  try {
    const picked = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'Saarthi' }], optionalServices: [NUS] });
    if (picked !== device) picked.addEventListener('gattserverdisconnected', linkLost);
    device = picked; wantLink = true;
    setLink('seeking');
    await openLink();
    if (rx) say('Connected to ' + (device.name || 'the rover'));
  } catch (err) {
    if (err.name !== 'NotFoundError' && wantLink) warn('Couldn\'t connect. Switch the rover on, keep it close, and close any other page connected to it.');
    if (!rx) dropLink();
  }
}
function dropLink() {
  wantLink = false; rx = null; clearInterval(beat); cancel();
  if (device && device.gatt.connected) device.gatt.disconnect();
  setLink('practice'); showDrive('STOP'); startPractice();
}
async function linkLost() {
  if (!rx) return;
  rx = null; clearInterval(beat); cancel(); state.armMoving = false; showDrive('STOP'); motifs.settle();
  if (!wantLink) return;
  setLink('seeking'); warn('Lost the rover. It has stopped. Trying to reconnect.');
  for (let i = 0; i < 5 && wantLink; i++) {
    await new Promise(r => setTimeout(r, 1000 + i * 1000));
    if (!wantLink) return;
    try { await openLink(); if (rx) { warn(''); return; } } catch { /* try again */ }
  }
  if (wantLink) { dropLink(); warn('Still no rover. Switch it on and tap Connect rover.'); }
}
$('connectBtn').onclick = () => {
  if (document.body.dataset.link === 'practice') connect();
  else { const last = rx ? send('X') : Promise.resolve(); wantLink = false; last.then(dropLink); }
};

/* ---------- Doing things one after another ---------- */
let job = 0;
function settle(good, what) {
  if (!waiting || (good && what !== waiting.what)) return;
  const w = waiting; waiting = null; clearTimeout(w.timer); w.done(good);
}
function cancel() { job++; settle(false); }
// Sends a command and resolves when the rover says it has finished.
function until(what, cmd, ms, to) {
  settle(false);
  return new Promise(done => { waiting = { what, done, to, timer: setTimeout(() => settle(false), ms) }; send(cmd); });
}
const pause = ms => new Promise(r => setTimeout(r, ms));
async function moveArm(to, mine) {
  if (state.noArm) { warn('The rover couldn\'t start its servos, so the arm can\'t move.'); return false; }
  const target = to.map((v, c) => (v < 0 ? state.target[c] : Arm.clamp(v, c)));
  const far = Math.max(...target.map((v, c) => Math.abs(v - state.at[c])));
  state.target = target;
  const good = await until('REACHED', 'A ' + target.join(' '), 3000 + far / cfg.armSpeed * 1500, target);
  if (good) await pause(150);  // let the arm settle
  return good && mine === job;
}
async function run(steps) {
  cancel();
  const mine = job;
  if (state.armMoving) state.target = state.at.slice();
  for (const s of steps) {
    if (mine !== job) return;
    let good = true;
    if (s.type === 'stop') return stopAll();
    if (s.type === 'speed') setSpeed(s.to || state.speed + s.by);
    else if (s.type === 'drive') {
      if (!s.ms) return void send(s.cmd);
      good = await until('DONE', s.cmd + ' ' + s.ms, s.ms + 3000);
    } else if (s.type === 'save') savePosition();
    else if (s.type === 'play') good = await playMoves(mine);
    else if (s.type === 'arm') {
      for (const pose of Arm.MOVES[s.move](state.target, cfg.gripShut, cfg.gripOpen)) { good = await moveArm(pose, mine); if (!good) break; }
    } else if (s.type === 'default' || s.type === 'goto') {
      send('S');
      for (const pose of Arm.route(state.at, s.to || setup.def)) { good = await moveArm(pose, mine); if (!good) break; }
    } else if (s.type === 'adjust') {
      if (s.swap === 3) [cfg.gripOpen, cfg.gripShut] = [cfg.gripShut, cfg.gripOpen];
      else if (s.swap !== undefined) cfg['swap' + s.swap] = !cfg['swap' + s.swap];
      else cfg[s.key] = s.key === 'armStep' ? between(s.to, 5, 60, 25) : Math.round(between(s.to === undefined ? state.at[3] : s.to, 55, 125, DEFAULTS[s.key]));
      store.set('settings', cfg); labelGrip();
    } else if (s.type === 'setdefault') {
      const problem = saveSetup(setup.low, setup.high, state.at.map(Math.round), setup.swap);
      if (problem) warn(problem);
    } else if (s.type === 'pose') good = await moveArm(s.to, mine);
    else if (s.type === 'joint') {
      const to = [-1, -1, -1, -1], from = state.target[s.joint];
      to[s.joint] = Arm.clamp(s.to === undefined ? from + s.by : s.to, s.joint);
      if (s.to === undefined && to[s.joint] === from) warn('The ' + Arm.JOINTS[s.joint] + ' can\'t go any further that way.');
      good = await moveArm(to, mine);
    } else if (s.type === 'raise') good = await moveArm(raise(s), mine);
    if (!good) return;
  }
}
// "Up" swings the shoulder towards straight up; "arm up" then straightens the elbow too.
function raise(s) {
  const [, sh, el] = state.target, towards = v => (v < 90 ? Math.min(90, v + s.by) : Math.max(90, v - s.by));
  if (sh === 90 && (s.only || el === 90)) warn(s.only ? 'The shoulder is already straight up.' : 'The arm is already straight up.');
  return sh !== 90 || s.only ? [-1, towards(sh), -1, -1] : [-1, -1, towards(el), -1];
}
function stopAll() {
  cancel(); pending = false;
  send('X'); state.target = state.at.slice(); warn(''); motifs.settle();
  hushSpeech();
}

/* ---------- Drive wheel ---------- */
const SVG = 'http://www.w3.org/2000/svg';
const draw = (tag, attrs, parent) => { const e = document.createElementNS(SVG, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); parent.append(e); return e; };
const SECTORS = [['F', -22.5, 22.5, 'Forward'], ['FR', 22.5, 67.5, 'Forward right'], ['R', 67.5, 135, 'Turn right'], ['B', 135, 225, 'Back'], ['L', 225, 292.5, 'Turn left'], ['FL', 292.5, 337.5, 'Forward left']];
const at = (r, deg) => [r * Math.sin(deg * Math.PI / 180), -r * Math.cos(deg * Math.PI / 180)].map(v => v.toFixed(2)).join(' ');
const sectorOf = {};
draw('circle', { r: 95 }, $('spokes'));
let spokes = '';
for (let i = 0; i < 24; i++) spokes += 'M' + at(28, i * 15) + 'L' + at(93, i * 15);
draw('path', { d: spokes }, $('spokes'));
SECTORS.forEach(([cmd, a, b, label]) => {
  const g = draw('g', { class: 'sector', role: 'button', tabindex: 0, 'aria-label': label, 'data-hold': cmd }, $('sectors')), A = a + 2.5, B = b - 2.5, big = B - A > 180 ? 1 : 0;
  draw('path', { class: 'seg', d: `M${at(36, a + 5)}L${at(86, A)}A86 86 0 ${big} 1 ${at(86, B)}L${at(36, b - 5)}A36 36 0 ${big} 0 ${at(36, a + 5)}Z` }, g);
  const mid = cmd === 'R' ? 90 : cmd === 'L' ? 270 : (a + b) / 2;
  draw('path', { class: 'arrow', d: 'M0 9V-9M-8 -1L0 -9L8 -1', transform: `translate(${at(62, mid)}) rotate(${mid})` }, g);
  sectorOf[cmd] = g;
});
let held = '';
function hold(cmd) {
  if (cmd === held) return;
  if (held) sectorOf[held].classList.remove('held');
  const before = held; held = cmd;
  if (cmd) { cancel(); sectorOf[cmd].classList.add('held'); send(cmd); } else if (before) send('S');
}
const pointed = e => {
  const r = $('wheel').getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
  if (Math.hypot(x, y) < r.width * 0.15) return '';
  const deg = (Math.atan2(x, -y) * 180 / Math.PI + 360 + 22.5) % 360 - 22.5;
  return SECTORS.find(([, a, b]) => deg >= a && deg < b)[0];
};
$('sectors').addEventListener('pointerdown', e => { if (e.button) return; $('wheel').setPointerCapture(e.pointerId); hold(pointed(e)); });
$('wheel').addEventListener('pointermove', e => { if (held && $('wheel').hasPointerCapture(e.pointerId)) hold(pointed(e) || held); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => $('wheel').addEventListener(n, () => hold('')));
$('wheel').addEventListener('contextmenu', e => e.preventDefault());
$('hub').addEventListener('pointerdown', () => { cancel(); held = ''; send('S'); });
$('hub').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); cancel(); send('S'); } });
const KEYS = { ArrowUp: 'F', ArrowDown: 'B', ArrowLeft: 'L', ArrowRight: 'R' };
const keyMove = e => {
  if (mode !== 'remote' || (e.target.closest && e.target.closest('input, select, dialog'))) return '';
  const sector = e.target.closest && e.target.closest('[data-hold]');
  return sector && (e.key === ' ' || e.key === 'Enter') ? sector.dataset.hold : KEYS[e.key] || '';
};
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) return stopAll();
  const m = keyMove(e);
  if (m) { e.preventDefault(); if (!e.repeat) hold(m); }
});
addEventListener('keyup', e => { if (held && (KEYS[e.key] || e.key === ' ' || e.key === 'Enter')) hold(''); });
addEventListener('blur', () => hold(''));

const fill = el => el.style.setProperty('--at', (el.value - el.min) / (el.max - el.min) * 100 + '%');
function showSpeed() { $('speed').value = state.speed; $('speedVal').textContent = state.speed + '%'; fill($('speed')); }
function setSpeed(v) { state.speed = Math.round(Math.min(100, Math.max(20, v))); showSpeed(); send('V ' + state.speed); }
$('speed').oninput = () => { state.speed = +$('speed').value; showSpeed(); };
$('speed').onchange = () => setSpeed(+$('speed').value);

/* ---------- Arm sliders ---------- */
// Dragging right always means the word on the right.
const ENDS = [['Right', 'Left', -25, 25], ['Down', 'Back', -25, 25], ['Down', 'Up', -25, 25], ['Open', 'Close']];
const FLIP = [true, false, false, false];
const sliders = Arm.JOINTS.map((name, c) => {
  const box = document.createElement('div'), title = name[0].toUpperCase() + name.slice(1);
  let ends = ENDS[c].slice();
  if (FLIP[c]) ends = [ends[1], ends[0], ends[3], ends[2]];
  box.className = 'joint';
  box.innerHTML = `<b id="n${c}">${title}</b><output></output><input type="range" min="${Arm.MIN[c]}" max="${Arm.MAX[c]}" step="1" aria-labelledby="n${c}"><div class="zone" aria-hidden="true"></div><div class="ends"><button aria-label="${title} ${ends[0].toLowerCase()}">${ends[0]}</button><button aria-label="${title} ${ends[1].toLowerCase()}">${ends[1]}</button></div>`;
  $('joints').append(box);
  const input = box.querySelector('input'), out = box.querySelector('output'), [low, high] = box.querySelectorAll('.ends button');
  const zone = box.querySelector('.zone');
  let drawn = '';
  const showZone = () => {
    const key = state.target.map(Math.round).join() + Arm.limits.low + Arm.limits.high;
    if (key === drawn) return;
    drawn = key;
    const lo = Arm.MIN[c], hi = Arm.MAX[c], N = 36, bands = [];
    for (let i = 0; i < N; i++) {
      const v = real(lo + (hi - lo) * (i + 0.5) / N), t = state.target.slice(); t[c] = v;
      const bad = v < Arm.limits.low[c] || v > Arm.limits.high[c] || Arm.depth(t) > 0;
      bands.push((bad ? '#e3000f ' : '#2aa868 ') + (i / N * 100).toFixed(1) + '% ' + ((i + 1) / N * 100).toFixed(1) + '%');
    }
    zone.style.background = 'linear-gradient(to right, ' + bands.join(', ') + ')';
  };
  const real = v => (FLIP[c] ? Arm.MAX[c] + Arm.MIN[c] - v : +v);
  input.oninput = () => {
    if (dragging < 0) { cancel(); if (state.armMoving) state.target = state.target.slice(); }
    dragging = c;
    const t = state.target.slice(), want = real(input.value); t[c] = Arm.clamp(want, c);
    if (t[c] !== want) warn(title + ' stops at ' + t[c] + '°. Past that is its danger zone. You can change that in Arm setup.');
    sendArm(t); showJoints();
  };
  const drop = () => { if (dragging === c) dragging = -1; };
  input.onchange = drop; input.onpointercancel = drop; input.onblur = drop;
  if (c < 3) [[low, ends[2]], [high, ends[3]]].forEach(([b, v]) => { b.onclick = () => run([{ type: 'joint', joint: c, by: v }]); });  // labelGrip does the gripper's
  return { show() { const v = Math.round(state.target[c]); input.value = real(v); input.setAttribute('aria-valuetext', v + ' degrees'); out.textContent = v + '°'; fill(input); showZone(); } };
});
// The gripper may open towards either end of its slider.
function labelGrip() {
  const names = cfg.gripOpen < cfg.gripShut ? ['Open', 'Close'] : ['Close', 'Open'];
  document.querySelectorAll('.joint')[3].querySelectorAll('.ends button').forEach((b, i) => { b.textContent = names[i]; b.setAttribute('aria-label', 'Gripper ' + names[i].toLowerCase()); b.onclick = () => run([{ type: 'joint', joint: 3, to: names[i] === 'Open' ? cfg.gripOpen : cfg.gripShut }]); });
}
labelGrip();
const SAY = ['base left, base right', 'shoulder up, shoulder down', 'elbow up, elbow 60', 'gripper open, gripper close'];
const angles = Arm.JOINTS.map((name, c) => {
  const dt = document.createElement('dt'), dd = document.createElement('dd'), out = document.createElement('output');
  dt.append(name[0].toUpperCase() + name.slice(1), out); dd.textContent = SAY[c];
  $('servoTalk').append(dt, dd);
  return out;
});
// The caution under the sliders turns red when the arm is, or is about to be, close to something.
const CARE = ['Careful: if the shoulder is bent, bending the elbow too can hit the chassis. Keep the elbow near 90°.', 'Too close to the rover or the floor. Move the shoulder towards 90° first.'];
function showCare() {
  const near = Math.max(Arm.depth(state.at), Arm.depth(state.target)) > -5, el = $('armCare');
  el.classList.toggle('near', near);
  if (el.textContent !== CARE[+near]) el.textContent = CARE[+near];
}
function showJoints() { showCare(); showUse(); sliders.forEach(s => s.show()); angles.forEach((o, c) => { o.textContent = Math.round(state.at[c]) + '°'; }); }
document.querySelectorAll('[data-move]').forEach(b => { b.onclick = () => run([{ type: 'arm', move: b.dataset.move }]).then(showJoints); });

$('defaultBtn').onclick = () => run([{ type: 'default' }]).then(showJoints);

/* ---------- Arm setup ---------- */
function keepSetup() { Arm.setLimits(setup.low, setup.high); store.set('arm', setup); showJoints(); }
function sendSetup() { asked = true; send('N ' + setup.low.join(' ')); send('M ' + setup.high.join(' ')); send('D ' + setup.def.join(' ')); }
// The two ends of a safe range can be given in either order; "swap" remembers which way, to show them the same.
// Returns what is wrong, or '' once it is saved.
function saveSetup(from, to, def, swap = from.map((v, c) => v > to[c])) {
  const low = from.map((v, c) => Math.min(v, to[c])), high = from.map((v, c) => Math.max(v, to[c]));
  for (let c = 0; c < 4; c++) {
    const name = Arm.JOINTS[c][0].toUpperCase() + Arm.JOINTS[c].slice(1), all = [low[c], high[c], def[c]];
    if (!all.every(Number.isInteger)) return name + ': fill in all three boxes with whole numbers.';
    if (all.some(v => v < Arm.MIN[c] || v > Arm.MAX[c])) return name + ': use angles from ' + Arm.MIN[c] + ' to ' + Arm.MAX[c] + '.';
    if (def[c] < low[c] || def[c] > high[c]) return name + ': the default must be inside its safe range.';
  }
  if (Arm.depth(def) > 0) return 'In that default position the arm would hit the rover or the floor. Change the shoulder or elbow.';
  Object.assign(setup, { low, high, def: def.slice(), swap, unsent: true });
  keepSetup(); sendSetup();
  return '';
}
// The boxes sit under each slider, so an angle can be tried on the real arm before it is saved.
const boxes = { low: [], def: [], high: [] };
document.querySelectorAll('.joint').forEach((joint, c) => {
  const row = document.createElement('div'); row.className = 'set';
  [['low', 'Safe from'], ['def', 'Default'], ['high', 'Safe to']].forEach(([k, text]) => {
    const cell = document.createElement('div'), label = document.createElement('label'), i = document.createElement('input');
    Object.assign(i, { type: 'number', id: k + c, min: Arm.MIN[c], max: Arm.MAX[c], step: 1 }); i.setAttribute('aria-label', Arm.JOINTS[c] + ' ' + text.toLowerCase());
    i.oninput = () => { $('defNote').textContent = 'Not saved yet.'; };
    const use = document.createElement('button'); use.type = 'button'; use.className = 'use'; use.setAttribute('aria-label', Arm.JOINTS[c] + ' ' + text.toLowerCase() + ': use the angle now');
    use.onclick = () => { i.value = Math.round(state.target[c]); i.oninput(); };
    label.append(text, i); cell.append(label, use); row.append(cell); boxes[k][c] = i;
  });
  joint.append(row);
});
function showUse() { document.querySelectorAll('.joint').forEach((j, c) => j.querySelectorAll('.use').forEach(b => { b.textContent = 'Use ' + Math.round(state.target[c]) + '°'; })); }
function fillSetup(s, quiet) { Object.keys(boxes).forEach(k => { if (s[k]) boxes[k].forEach((i, c) => { i.value = s[s.swap && s.swap[c] ? { low: 'high', high: 'low', def: 'def' }[k] : k][c]; }); }); if (!quiet) $('defNote').textContent = 'Not saved yet.'; }
const typed = k => boxes[k].map(i => (i.value === '' ? NaN : +i.value));
function setting(on) { $('arm').classList.toggle('setting', on); $('defEnd').hidden = !on; fillSetup(setup, true); $('defNote').textContent = ''; $('arm').scrollTop = 0; }
$('defaultSet').onclick = () => setting(true);
$('defDone').onclick = () => setting(false);
$('defHere').onclick = () => fillSetup({ def: state.target.map(Math.round) });
$('defReset').onclick = () => fillSetup({ low: Arm.MIN, high: Arm.MAX, def: Arm.HOME });
$('defTry').onclick = () => {
  const def = typed('def');
  if (!def.every(Number.isInteger)) $('defNote').textContent = 'Fill in all four default angles first.';
  else if (Arm.depth(def) > 0) $('defNote').textContent = 'In that position the arm would hit the rover or the floor.';
  else run([{ type: 'goto', to: def }]).then(showJoints);
};
$('defSave').onclick = () => { $('defNote').textContent = 'Saving to the rover...'; const problem = saveSetup(typed('low'), typed('high'), typed('def')); if (problem || !rx) $('defNote').textContent = problem || 'Saved here. It goes to the rover when you connect.'; };

/* ---------- My commands ---------- */
let own = store.get('commands', []), changing = -1;
own = Array.isArray(own) ? own.filter(c => c && typeof c.say === 'string' && typeof c.do === 'string') : [];
const button = (text, act, label) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = act; if (label) b.setAttribute('aria-label', label); return b; };
function showOwn() {
  document.querySelectorAll('.ownList').forEach(box => box.replaceChildren(...own.map(c => button(c.say, () => {
    const cmd = parse(c.say);
    if (cmd) run(cmd.steps).then(showJoints); else warn('"' + c.say + '" no longer works. Change what it does.');
  }))));
  $('ownRows').replaceChildren(...own.map((c, i) => {
    const row = document.createElement('li'), words = document.createElement('div'), name = document.createElement('b'), does = document.createElement('span');
    name.textContent = c.say; does.textContent = c.do; words.append(name, does);
    row.append(words, button('Change', () => editOwn(i), 'Change ' + c.say), button('Delete', () => { own.splice(i, 1); keepOwn(); editOwn(-1); }, 'Delete ' + c.say));
    return row;
  }));
}
function keepOwn() { store.set('commands', own); showOwn(); }
function editOwn(i) { changing = i; $('ownSay').value = i < 0 ? '' : own[i].say; $('ownDo').value = i < 0 ? '' : own[i].do; $('ownNote').textContent = ''; if (i >= 0) $('ownSay').focus(); }
document.querySelectorAll('.ownOpen').forEach(b => { b.onclick = () => { editOwn(-1); $('own').showModal(); }; });
$('ownHere').onclick = () => { const was = $('ownDo').value.trim(); $('ownDo').value = (was ? was + ' then ' : '') + 'position ' + state.at.map(Math.round).join(' '); };
$('ownForm').onsubmit = e => {
  e.preventDefault();
  const c = { say: $('ownSay').value.trim(), do: $('ownDo').value.trim() }, same = o => Parser.phrase(o.say) === Parser.phrase(c.say);
  const problem = Parser.ownProblem(c.say, c.do) || (own.some((o, i) => i !== changing && same(o)) ? 'You already have a command with those words.' : changing < 0 && own.length >= 30 ? '30 commands is the most it can keep.' : '');
  if (problem) { $('ownNote').textContent = problem; return; }
  if (changing < 0) own.push(c); else own[changing] = c;
  keepOwn(); editOwn(-1); $('ownNote').textContent = 'Saved "' + c.say + '".';
};

/* ---------- My moves ---------- */
let mine = store.get('moves', []);
if (!Array.isArray(mine)) mine = [];
function showMine() {
  $('count').textContent = mine.length ? mine.length + (mine.length === 1 ? ' position' : ' positions') : 'Move the arm, save each position, then play them back.';
  $('playBtn').disabled = $('undoBtn').disabled = !mine.length;
}
function savePosition() {
  if (mine.length >= 40) return warn('40 positions is the most it can keep.');
  mine.push(state.target.map(Math.round)); store.set('moves', mine); showMine();
}
async function playMoves(id) {
  if (!mine.length) { warn('Save some positions first.'); return false; }
  const list = mine.map(p => p.map((v, c) => Arm.clamp(v, c))), good = list.filter(p => Arm.depth(p) <= 0);
  if (good.length < list.length) warn((list.length - good.length) + ' of your positions would hit the rover or the floor, so they are skipped.');
  else if (good.every(p => p.every((v, c) => Math.abs(v - state.at[c]) <= 1))) warn('The arm is already there. Move it, save another position, then play.');
  for (const p of good) for (const step of Arm.route(state.at, p)) if (!await moveArm(step, id)) { if (id === job) warn($('warn').hidden ? 'Playing stopped: the arm didn\'t arrive.' : $('warn').textContent); return false; }
  return true;
}
$('saveBtn').onclick = savePosition;
$('playBtn').onclick = () => run([{ type: 'play' }]);
$('undoBtn').onclick = () => { mine.pop(); store.set('moves', mine); showMine(); };

/* ---------- Voice ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, speaking = false, sayTimer = null;
let micOn = false;  // stays on in both modes until the microphone button turns it off
function hushSpeech() { clearTimeout(sayTimer); speaking = false; if (window.speechSynthesis) speechSynthesis.cancel(); again(); }
function say(text) {
  if (!cfg.sayOk || !text || !window.speechSynthesis) return again();
  closeMic();  // so it does not hear itself
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = cfg.lang.startsWith('hi') ? 'en-IN' : cfg.lang;
  const done = () => { if (speaking === u) { clearTimeout(sayTimer); speaking = false; again(); } };
  speaking = u; showVoice(); u.onend = u.onerror = done;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(done, 3000 + text.length * 100);  // Android sometimes never reports the end
  speechSynthesis.speak(u);
}
const HINTS = {
  voice: ['Listening. Say "shoulder up"', 'Tap the microphone to start listening'],
  remote: ['Listening for "voice mode" and "stop"', 'Tap the microphone to switch modes by voice'],
};
function showMic() { $('mic').setAttribute('aria-pressed', String(micOn)); $('mic').setAttribute('aria-label', micOn ? 'Stop listening' : 'Start listening'); $('hint').textContent = HINTS[mode][micOn ? 0 : 1]; showVoice(); }
function showVoice(hearing) {
  const voice = !micOn && !speaking ? 'off' : speaking ? 'speaking' : hearing ? 'hearing' : 'listening';
  motifs.set({ voice }); if (view) view.setFloat({ voice });
}
function closeMic() { const r = rec; rec = null; if (r) { try { r.abort(); } catch { /* already closed */ } } }
function again() { showVoice(); clearTimeout(again.timer); if (micOn && !speaking) again.timer = setTimeout(listen, 300); }
function setMic(on, why) { micOn = on; if (on) listen(); else closeMic(); if (why) warn(why); showMic(); }
function listen() {
  if (!SR) return setMic(false, 'This browser can\'t listen. Use Chrome, or type the command in voice mode.');
  if (rec || speaking || document.hidden) return;
  const r = new SR();
  let heard = '', stopped = false, options = [];
  Object.assign(r, { lang: cfg.lang, interimResults: true, continuous: false, maxAlternatives: 4 });
  r.onresult = e => {
    if (rec !== r) return;
    let now = '';
    heard = '';
    for (const res of e.results) { if (res.isFinal) { heard += res[0].transcript; options = [...res].map(a => a.transcript); } else now += res[0].transcript; }
    if (mode === 'voice') $('heard').textContent = heard + now;
    showVoice(true);
    if (!stopped && Parser.isStop(heard + now)) { stopped = true; $('heard').textContent = 'Stop'; stopAll(); }  // don't wait for the sentence to end
  };
  r.onerror = e => {
    if (rec !== r) return;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setMic(false, 'The microphone is blocked. Allow it from the icon beside the web address.');
    else if (e.error === 'network') setMic(false, 'Listening needs the internet. Remote mode works without it.');
    else if (e.error === 'audio-capture') setMic(false, 'No microphone found, or another app is using it.');
  };
  r.onend = () => {
    if (rec !== r) return;
    rec = null;
    if (heard.trim() && !stopped) obey([heard, ...options]); else again();
  };
  try { r.start(); rec = r; } catch { again(); }
}
const parse = t => Parser.parse(t, { turnMs: cfg.turnMs, cmPerSec: cfg.cm2s / 2, speed: state.speed, own, driveMs: cfg.driveSec * 1000, armStep: cfg.armStep, gripOpen: cfg.gripOpen, gripShut: cfg.gripShut, swap: [cfg.swap0, cfg.swap1, cfg.swap2] });
// The microphone offers several guesses; the first one that makes sense is used.
function obey(guesses) {
  const text = (guesses.find(parse) || guesses[0]).trim(), cmd = parse(text), first = cmd && cmd.steps[0].type;
  if (first === 'mode') { setMode(cmd.steps[0].to || (mode === 'voice' ? 'remote' : 'voice')); return say(mode === 'voice' ? 'Voice mode' : 'Remote mode'); }
  if (first === 'stop') { $('heard').textContent = 'Stop'; return stopAll(); }
  if (mode === 'remote') return again();
  if (!cmd) { $('heard').textContent = 'I don\'t know "' + text + '"'; return again(); }
  $('heard').textContent = text;
  run(cmd.steps);
  // While driving with no end time, keep listening instead of talking, so "stop" is heard.
  if (cmd.steps.some(s => s.type === 'drive' && !s.ms)) again(); else say(cmd.say);
}
$('mic').onclick = () => { hushSpeech(); setMic(!micOn); };
$('typeForm').onsubmit = e => { e.preventDefault(); const t = $('typeBox').value.trim(); $('typeBox').value = ''; if (t) obey([t]); };

/* ---------- Voice mode and remote mode ---------- */
// The colours themselves are at the top of styles.css.
function showTheme() {
  const css = getComputedStyle(document.body), color = name => css.getPropertyValue(name).trim();
  document.querySelector('meta[name=theme-color]').content = color('--page');
  if (view) { view.setGround(color('--ground')); view.setSide(mode === 'remote'); view.setKrishna(mode === 'voice'); }
}
function setMode(to) {
  hold('');
  if (to !== mode) { cancel(); send('S'); }  // nothing keeps driving across a switch
  mode = to; document.body.dataset.mode = to;
  showTheme();
  motifs.set({ mode });
  document.querySelectorAll('[data-to]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.to === to)));
  $('heard').textContent = to === 'voice' ? 'What should I do?' : 'Remote mode';
  showMic();
}
document.querySelectorAll('[data-to]').forEach(b => { b.onclick = () => { setMode(b.dataset.to); if (mode === 'voice' && !micOn) setMic(true); }; });

/* ---------- Everything else ---------- */
$('stopBtn').addEventListener('pointerdown', stopAll);
$('stopBtn').onclick = e => { if (e.detail === 0) stopAll(); };  // keyboard
$('helpBtn').onclick = () => $('help').showModal();
$('settingsBtn').onclick = () => { showSettings(); $('settings').showModal(); };
$('settings').onclose = readSettings;
$('adjustBtn').onclick = () => { showSettings(); $('settings').showModal(); $('voiceSet').scrollIntoView(); };
[['tryOpen', 'gripOpen'], ['tryShut', 'gripShut']].forEach(([b, k]) => { $(b).onclick = () => run([{ type: 'joint', joint: 3, to: between($(k).value, 55, 125, DEFAULTS[k]) }]); });
// Measured at 70 % speed; other speeds are worked out from that.
const calibrate = wire => { if (!rx) { $('calNote').textContent = 'Connect the rover first.'; return; } cancel(); setSpeed(70); send(wire); };
$('testDrive').onclick = () => calibrate('F 2000');
$('testTurn').onclick = () => calibrate('L ' + between($('turnMs').value, 100, 3000, DEFAULTS.turnMs));

let lock = null;
async function keepAwake() { try { if (rx && !document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { hold(''); stopAll(); closeMic(); } else { keepAwake(); again(); } });
addEventListener('pagehide', () => { send('X'); });

setLink('practice'); setMode('remote'); showSpeed(); showJoints(); showMine(); showOwn(); startPractice();
import('./rover3d.js').then(m => m.createRover($('view'))).then(v => { view = v; motifs.flutePoint = v.flutePoint; v.setArm(state.at); showTheme(); showVoice(); })
  .catch(() => { const p = document.createElement('p'); p.textContent = 'This device can\'t show the 3D rover. Everything else works.'; $('view').append(p); });
