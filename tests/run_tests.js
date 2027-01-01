'use strict';
const assert = require('assert');
const P = require('../js/parser.js'), Arm = require('../js/arm.js'), Rover = require('../js/practice.js');
let n = 0;
const ok = (name, got, want) => { n++; try { assert.deepStrictEqual(got, want); } catch (e) { console.error('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); process.exitCode = 1; } };

/* ---- What people say ---- */
const J = ['base', 'shoulder', 'elbow', 'gripper'];
const short = t => { const r = P.parse(t); return r && r.steps.map(s => ({
  drive: () => s.cmd + (s.ms ? ' ' + s.ms : ''), arm: () => s.move, joint: () => J[s.joint] + (s.to !== undefined ? '=' + s.to : (s.by > 0 ? '+' : '') + s.by),
  raise: () => (s.only ? 'shoulder up ' : 'raise ') + s.by, speed: () => 'V' + (s.to || (s.by > 0 ? '+' : '') + s.by), stop: () => 'X', save: () => 'save', play: () => 'play', default: () => 'default', setdefault: () => 'setdefault', pose: () => 'pose ' + s.to.join(), mode: () => 'mode ' + (s.to || 'other') })[s.type]()).join('; '); };
const cases = [
  // Wheels
  ['Go forward', 'F 2000'], ['Saarthi go forward', 'F 2000'], ['hey sarthi, turn left', 'L 600'], ['सारथी आगे चलो', 'F 2000'], ['move ahead for 3 seconds', 'F 3000'], ['go back', 'B 2000'], ['reverse two seconds', 'B 2000'],
  ['turn right 45 degrees', 'R 300'], ['forward left', 'FL 2000'], ['go a little forward', 'F 1000'], ['go forward 60 cm', 'F 2000'], ['go half a metre forward', 'F 1667'], ['move a metre back', 'B 3333'],
  ['go straight 6 metres', 'F 10000; F 10000'], ['go forward for 25 seconds', 'F 10000; F 10000; F 5000'], ['keep going forward', 'F'], ['go forward until I say stop', 'F'], ['turn around', 'R 1200'],
  ['faster', 'V+20'], ['slow down', 'V-20'], ['speed 40', 'V40'], ['speed 55%', 'V55'], ['peeche jao', 'B 2000'], ['बाएं मुड़ो', 'L 600'], ['तीन सेकंड आगे', 'F 3000'], ['turn left 50 cm', null],
  // Stopping
  ['STOP', 'X'], ['stop the arm', 'X'], ['please stop right now', 'X'], ["don't move", 'X'], ['ruko', 'X'], ['रुको', 'X'],
  // Arm
  ['arm up', 'raise 25'], ['raise the arm', 'raise 25'], ['lift your arm a little', 'raise 10'], ['move the arm down', 'shoulder-25'], ['lower the arm 40 degrees', 'shoulder-40'], ['harm up', 'raise 25'],
  ['arm left', 'base+25'], ['turn the arm right 60 degrees', 'base-60'], ['rotate the base left', 'base+25'], ['set base to 120', 'base=120'], ['move the arm left and up', 'base+25; raise 25'],
  ['shoulder 45', 'shoulder=45'], ['elbow to 30 degrees', 'elbow=30'], ['elbow up', 'elbow+25'], ['bend the elbow', 'elbow-25'], ['straighten the elbow', 'elbow=90'], ['arm forward', 'shoulder-25'], ['arm back', 'shoulder+25'],
  ['open the gripper', 'gripper=65'], ['open', 'gripper=65'], ['close the claw', 'gripper=120'], ['close clipper', 'gripper=120'], ['grab it', 'gripper=120'], ['drop it', 'gripper=65'], ['let go', 'gripper=65'], ['half open the gripper', 'gripper=90'], ['gripper 80', 'gripper=80'],
  ['pick it up', 'pick'], ['pick up the ball', 'pick'], ['put it down', 'put'], ['place the box', 'put'], ['arm home', 'home'], ['reset', 'home'], ['straighten the arm', null], ['arm straight', 'home'], ['fold the arm', 'carry'], ['carry it', 'carry'], ['wave', 'wave'], ['wave your arm', 'wave'], ['say hello', 'wave'], ['namaste', 'wave'],
  ['हाथ ऊपर', 'raise 25'], ['हाथ नीचे करो', 'shoulder-25'], ['ग्रिपर खोलो', 'gripper=65'], ['ग्रिपर बंद करो', 'gripper=120'], ['इसे उठाओ', 'pick'], ['haath upar', 'raise 25'], ['gripper kholo', 'gripper=65'], ['pakdo', 'gripper=120'], ['chhodo', 'gripper=65'], ['utha lo', 'pick'], ['rakh do', 'put'], ['haath baaye karo', 'base+25'],
  ['save this position', 'save'], ['play my moves', 'play'], ['replay', 'play'],
  // Every servo by its name
  ['base left', 'base+25'], ['base right 40 degrees', 'base-40'], ['base 120', 'base=120'], ['base straight', 'base=90'], ['bass left', 'base+25'],
  ['shoulder up', 'shoulder up 25'], ['shoulder down', 'shoulder-25'], ['shoulder 60 degrees', 'shoulder=60'], ['solder up a little', 'shoulder up 10'], ['shoulder forward', 'shoulder-25'],
  ['elbow down', 'elbow-25'], ['elbow 60', 'elbow=60'], ['elbow sixty degrees', 'elbow=60'], ['el bow up', 'elbow+25'], ['set the elbow to 45', 'elbow=45'],
  ['gripper open', 'gripper=65'], ['gripper close', 'gripper=120'], ['grip her open', 'gripper=65'], ['gripper half', 'gripper=90'], ['gripper 100 degrees', 'gripper=100'], ['base left then elbow down then gripper close', 'base+25; elbow-25; gripper=120'],
  ['कोहनी ऊपर', 'elbow+25'], ['कंधा नीचे', 'shoulder-25'], ['बेस बाएं', 'base+25'], ['base up', null], ['gripper left', null], ['elbow left', null],
  // Default position, and the whole arm at once
  ['default', 'default'], ['Saarthi go to default position', 'default'], ['move everything to the default position', 'default'], ['डिफ़ॉल्ट', 'default'], ['go back then default', 'B 2000; default'], ['that is the default setting', null],
  ['save as default', 'setdefault'], ['set this as default', 'setdefault'], ['set to default', 'default'],
  ['position 90 60 80 90', 'pose 90,60,80,90'], ['position 90 60', null],
  // Modes
  ['voice mode', 'mode voice'], ['switch to voice control', 'mode voice'], ['Saarthi, voice mode please', 'mode voice'], ['remote mode', 'mode remote'], ['remote control', 'mode remote'], ['go to manual mode', 'mode remote'], ['voice mood', 'mode voice'],
  ['switch mode', 'mode other'], ['change the mode', 'mode other'], ['वॉइस मोड', 'mode voice'], ['रिमोट मोड चालू करो', 'mode remote'], ['mode badlo', 'mode other'], ['remote', 'mode remote'], ['where is the remote', null], ['your voice is nice', null], ['mode', null], ['switch on', null],
  // Both
  ['go forward 60 cm then pick it up', 'F 2000; pick'], ['pick it up and go back and put it down', 'pick; B 2000; put'], ['open the gripper then turn left', 'gripper=65; L 600'], ['keep going forward then pick it up', null],
  // Ordinary talk
  ['I have to go to school', null], ['what is an arm', null], ['open the door', null], ['close the window please', null], ['go to the ball', null], ['pick a colour', null], ['who made you', null], ['go up', null], ['put your phone down', null], ['lift is broken', null], ['Saarthi', null], ['', null],
];
cases.forEach(([t, want]) => ok('"' + t + '"', short(t), want));
ok('slower speed takes longer', P.parse('go forward 60 cm', { speed: 40 }).steps[0].ms, Math.round(2000 * P.pace(40)));

/* ---- People's own commands ---- */
const own = [{ say: 'Dance', do: 'base left then base right then default' }, { say: 'wave', do: 'elbow 60' }, { say: 'loop', do: 'loop' }];
const types = t => { const r = P.parse(t, { own }); return r && r.steps.map(s => s.type); };
ok('own command runs its steps', types('saarthi dance'), ['joint', 'joint', 'default']);
ok('own command can replace a built-in one', types('wave'), ['joint']);
ok('own command can\'t call itself', types('loop'), null);
ok('stop still stops', types('stop dance'), ['stop']);
ok('unknown without it', P.parse('dance'), null);
ok('good command is accepted', P.ownProblem('dance', own[0].do), '');
ok('bad commands are refused', [['', 'base left'], ['stop now', 'base left'], ['default', 'base left'], ['voice mode', 'base left'], ['dance', 'fly away'], ['dance', 'stop'], ['dance', '']].map(([a, b]) => P.ownProblem(a, b) !== ''), Array(7).fill(true));

/* ---- Adjusted commands ---- */
const adj = (t, o) => { const r = P.parse(t, o); return r && r.steps.map(s => [s.joint, s.by, s.to]); };
const mineOpts = { armStep: 10, gripOpen: 70, gripShut: 115, swap: [true, true, false], driveMs: 1000 };
ok('adjusted gripper', [adj('gripper open', mineOpts), adj('close the gripper', mineOpts)], [[[3, undefined, 70]], [[3, undefined, 115]]]);
ok('adjusted step and swapped words', ['base left', 'shoulder up', 'shoulder down', 'elbow up', 'base 120'].map(t => adj(t, mineOpts)[0]), [[0, -10, undefined], [1, -10, undefined], [1, 10, undefined], [2, 10, undefined], [0, undefined, 120]]);
ok('adjusted driving time', P.parse('go forward', mineOpts).steps[0].ms, 1000);
ok('adjusting by voice', ['set gripper open to 70', 'save this as gripper close', 'swap the base', 'set step to 15'].map(t => { const s = P.parse(t).steps[0]; return [s.type, s.key, s.to, s.swap]; }),
  [['adjust', 'gripOpen', 70, undefined], ['adjust', 'gripShut', undefined, undefined], ['adjust', undefined, undefined, 0], ['adjust', 'armStep', 15, undefined]]);
ok('open and close are the right way round', [Arm.OPEN, Arm.SHUT, Arm.OPEN === P.parse('gripper open').steps[0].to, Arm.SHUT === P.parse('gripper close').steps[0].to], [65, 120, true, true]);

/* ---- The practice rover ---- */
const start = () => { const heard = [], r = new Rover(m => heard.push(m)); return { r, heard, go: ms => { for (let t = 0; t < ms; t += 40) r.tick(40); } }; };
let s = start();
s.r.send('F 1000'); s.go(960); ok('drives', s.r.move, 'F'); s.go(80); ok('timed drive ends', [s.r.move, s.heard.includes('DONE')], ['STOP', true]);
s.r.send('F'); s.go(4000); ok('open drive keeps going', s.r.move, 'F'); s.r.send('X'); ok('X stops', s.r.move, 'STOP');
s = start(); s.r.send('A 120 -1 -1 200'); s.go(2000); ok('arm arrives, inside its limits', [s.r.at, s.heard.includes('REACHED')], [[120, 90, 90, 125], true]);
s = start(); s.r.send('A 0 0 0 90'); s.go(4000); ok('arm stops before hitting a wheel', [s.heard.includes('LIMIT'), Arm.depth(s.r.at) <= 0], [true, true]);
s.r.send('A 90 90 90 90'); s.go(4000); ok('and can move away again', s.r.at, [90, 90, 90, 90]);
s = start(); s.r.send('A 180 -1 -1 -1'); s.go(400); s.r.send('X'); const held = s.r.at.slice(); s.go(1000); ok('X holds the arm', s.r.at, held);
s = start(); s.r.send('A 100 100 100 100'); s.go(3000); s.r.send('A 180 180 180 125'); ok('replies fit one Bluetooth packet', s.heard.every(m => m.length <= 20), true);

/* ---- Ready-made movements: no collision from any clear starting position ---- */
for (const [name, plan] of Object.entries(Arm.MOVES)) {
  let hits = 0;
  for (let b = 0; b <= 180; b += 45) for (let sh = 0; sh <= 180; sh += 20) for (let e = 0; e <= 180; e += 20) for (const g of [55, 90, 125]) {
    let at = [b, sh, e, g];
    if (Arm.depth(at) > 0) continue;
    for (const step of plan(at)) {
      const to = step.map((v, c) => (v < 0 ? at[c] : v));
      for (let k = 1; k <= 30; k++) if (Arm.depth(at.map((v, c) => v + (to[c] - v) * k / 30)) > 0) hits++;
      at = to;
    }
  }
  ok('"' + name + '" never hits the rover or the floor', hits, 0);
}

/* ---- Going to a default position, and the danger zones ---- */
let bumps = 0;
for (const to of [[90, 90, 90, 90], [90, 110, 10, 90], [45, 60, 60, 60], [150, 120, 100, 110]]) for (let b = 0; b <= 180; b += 45) for (let sh = 0; sh <= 180; sh += 20) for (let e = 0; e <= 180; e += 20) {
  let at = [b, sh, e, 90];
  if (Arm.depth(at) > 0) continue;
  for (const step of Arm.route(at, to)) { if (!Arm.clear(at, step)) bumps++; at = step; }
}
ok('the way to a default position is always clear', bumps, 0);
Arm.setLimits([10, 40, 30, 60], [170, 130, 150, 200]);
ok('limits are applied', [[0, 0, 0, 0], [180, 180, 180, 180]].map(p => p.map(Arm.clamp)), [[10, 40, 30, 60], [170, 130, 150, 125]]);
s = start(); s.r.send('A 90 0 90 90'); s.go(3000); ok('the arm stays out of a danger zone', s.r.at, [90, 40, 90, 90]);
Arm.setLimits([120, 0, 0, 55], [60, 180, 180, 125]); ok('a range never turns inside out', [Arm.limits.low[0], Arm.limits.high[0]], [120, 120]);
Arm.setLimits([0, 100, 20, 55], [80, 150, 80, 125]); ok('a range does not need 90 in it', Arm.route([40, 120, 50, 90], [70, 105, 30, 90]), [[70, 105, 30, 90]]);
Arm.setLimits(Arm.MIN, Arm.MAX);

/* ---- The advice in the caution note ---- */
let unsafe = 0;
for (let b = 0; b <= 180; b += 5) for (let sh = 0; sh <= 165; sh += 5) for (const g of [55, 90, 125]) if (Arm.depth([b, sh, 90, g]) > 0) unsafe++;
ok('elbow at 90 is clear for any base and shoulder up to 165', unsafe, 0);
ok('shoulder and elbow both bent is refused', [Arm.depth([90, 0, 10, 90]) > 0, Arm.depth([90, 165, 150, 90]) > 0], [true, true]);

/* ---- The website and the firmware hold the same numbers ---- */
const ino = require('fs').readFileSync(__dirname + '/../firmware/Saarthi_Rover_BLE/Saarthi_Rover_BLE.ino', 'utf8').split('[guard]')[1].split('[/guard]')[0];
const js = require('fs').readFileSync(__dirname + '/../js/arm.js', 'utf8');
const digits = (text, from, to) => text.split(from)[1].split(to)[0].replace(/\/\/.*/g, '').match(/-?\d+(\.\d+)?/g).map(Number);
ok('same boxes', digits(js, 'SOLID = [', '];'), digits(ino, 'SOLID[] = {', '\n};'));
ok('same points', digits(js, 'points = [', '];'), digits(ino, 'P[][3] = {', '\n  };'));
const gap = t => +t.match(/BODY_GAP = (\d+)/)[1];
ok('same gap', gap(js), gap(ino));
console.log(process.exitCode ? 'Some tests FAILED' : 'All ' + n + ' tests passed');
