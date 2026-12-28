// Behind the rover: the scenery, its name in big letters, and in remote mode the bow.
//   Voice mode:  "Saarthi", with notes rising from the flute while it listens. The chakra,
//                the feather and the flute float around the rover itself (js/orbit.js).
//   Remote mode: "Parth", with the bow drawn while the arm moves, turning and shooting
//                arrows the way the rover is driving. The flags fly harder with speed.
//   A chakra or an arrow sweeps past when the mode changes.
// The bow is drawn pointing right and mirrored in styles.css, so it points left, the way the
// rover faces on screen. Seen from there, a left turn swings towards you: downwards.
const AIM = { F: 0, FL: 20, L: 40, FR: -20, R: -40, B: 180 };
const REST = 150, DRAW = 100;  // where the string sits, and how far back it is pulled
const NOTES = ['M9 20V6l9-3v14M9 20a3.500 2.800 0 1 1-1.500-2.500M18 17a3.500 2.800 0 1 1-1.500-2.500', 'M10 20V4q6 2 6 8M10 20a3.500 2.800 0 1 1-1.500-2.500'];

export function createMotifs(host) {
  const layer = document.createElement('div');
  layer.id = 'motifs'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = `
    <img class="scene krishna" src="/img/dwarka.svg" alt=""><img class="scene arjuna" src="/img/camp.svg" alt="">
    <svg class="flags arjuna" viewBox="0 -200 1000 500" preserveAspectRatio="xMidYMax slice"><path class="pole" d="M215 300V60M560 300V90"/><path class="flag big"/><path class="flag"/></svg>
    <div class="name krishna">Saarthi</div><div class="name arjuna">Parth</div>
    <svg class="bow arjuna" viewBox="0 0 560 640" overflow="visible">
      <defs><linearGradient id="lacquer" x2="1"><stop stop-color="#4d0817"/><stop offset=".5" stop-color="#c9213f"/><stop offset="1" stop-color="#5f0c20"/></linearGradient></defs>
      <g class="aim">
        <path class="string"/>
        <g class="limb"><path d="M266 320L266 296C262 222 208 204 176 148C160 120 158 94 168 62C174 44 168 30 150 22C166 12 186 14 194 34C202 58 184 74 196 104C222 168 300 196 306 296L306 320Z"/></g>
        <g class="limb"><path d="M266 320L266 344C262 418 208 436 176 492C160 520 158 546 168 578C174 596 168 610 150 618C166 628 186 626 194 606C202 582 184 566 196 536C222 472 300 444 306 344L306 320Z"/></g>
        <path class="grip" d="M262 284h48v72h-48z"/><path class="wrap" d="M262 300h48M262 320h48M262 340h48"/>
        <g class="arrow"><path class="shaft" d="M0 320H350"/><path class="tip" d="M338 296L404 320L338 344L350 320Z"/><path class="vane" d="M30 320L8 296H62L88 320ZM30 320L8 344H62L88 320Z"/><path class="slit" d="M26 296l22 24M44 296l22 24M26 344l22-24M44 344l22-24"/></g>
      </g>
    </svg>`;
  host.prepend(layer);
  const sweep = document.createElement('div');
  sweep.id = 'sweep'; sweep.setAttribute('aria-hidden', 'true');
  sweep.innerHTML = '<img src="/img/chakra.svg" alt=""><svg viewBox="0 0 420 60"><path d="M40 30H340" stroke="#f4e3c3" stroke-width="9"/><path d="M80 8L0 30L80 52L64 30Z" fill="#fff" stroke="#4d0817" stroke-width="3"/><path d="M390 30L412 8H356L330 30ZM390 30L412 52H356L330 30Z" fill="#ffc93c" stroke="#4d0817" stroke-width="3"/></svg>';
  document.body.append(sweep);
  const flags = layer.querySelectorAll('.flag');
  const $ = s => layer.querySelector(s), limbs = layer.querySelectorAll('.limb');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const now = { mode: 'remote', drive: 'STOP', speed: 70, arm: false, voice: 'off' };
  let pull = 0, snap = 0, aim = 0, flight = -1, loaded = 1, drawing = 0;  // bow
  let wind = 0, wave = 0;                                                // flags
  let running = false, last = 0, notes = null;

  // The rover faces left, so the flags stream out behind it, to the right.
  function drawFlags() {
    [[215, 60, 120, 56], [560, 90, 100, 44]].forEach(([x, y, w, h], f) => {
      const at = (t, low) => { const lift = 1 - wind; return [x + w * t * (1 - lift * 0.45), y + (low ? h * (1 - t * 0.45) : h * t * 0.2) + lift * 46 * t * t + Math.sin(wave + f - t * 6) * 11 * t * (0.25 + wind)]; };
      let d = 'M' + at(0);
      for (let i = 1; i <= 8; i++) d += 'L' + at(i / 8).map(v => v.toFixed(1));
      for (let i = 8; i >= 0; i--) d += 'L' + at(i / 8, true).map(v => v.toFixed(1));
      flags[f].setAttribute('d', d + 'Z');
    });
  }

  function drawBow() {
    const x = REST - pull * DRAW, bend = pull * 5;      // where the hand holds the string
    const tip = [150 - pull * 20, 22 + pull * 14];
    $('.string').setAttribute('d', `M${tip[0]} ${tip[1]}L${x} 320L${tip[0]} ${640 - tip[1]}`);
    limbs[0].setAttribute('transform', `rotate(${-bend} 286 320)`); limbs[1].setAttribute('transform', `rotate(${bend} 286 320)`);
    const arrow = $('.arrow');
    arrow.setAttribute('transform', `translate(${flight >= 0 ? REST + flight : x} 0)`);
    arrow.style.opacity = flight >= 0 ? Math.max(0, 1 - Math.max(0, flight - 500) / 400) : loaded;
    $('.aim').setAttribute('transform', `rotate(${aim.toFixed(2)} 286 320)`);
  }

  function step(dt) {
    const driving = now.drive !== 'STOP';
    const blow = driving ? 0.35 + now.speed / 155 : 0;
    wind += (blow - wind) * Math.min(1, dt * (blow ? 3 : 1.4)); wave += dt * (2 + wind * 13);
    const turn = driving ? AIM[now.drive] : 0;
    aim += (turn - aim) * Math.min(1, dt * 9);
    if (flight >= 0) { flight += dt * (900 + now.speed * 8); if (flight > 900) { flight = -1; loaded = 0; drawing = 0; } }
    loaded = Math.min(1, loaded + dt * 6);
    if (driving && flight < 0) {
      drawing += dt * (1.2 + now.speed / 60);
      pull = Math.min(1, drawing); snap = 0;
      if (drawing >= 1.1) { flight = 0; drawing = 0; }
    } else if (now.arm && !driving) { pull += (0.85 - pull) * Math.min(1, dt * 4); snap = 0; drawing = pull; }
    else { drawing = 0; snap += (-pull * 900 - snap * 14) * dt; pull += snap * dt; }  // the string twangs back
  }
  const moving = () => now.drive !== 'STOP' || now.arm || flight >= 0 || loaded < 1 || Math.abs(pull) + Math.abs(snap) > 0.01 || Math.abs(aim) > 0.2 || wind > 0.01;
  function frame(t) {
    let dt = Math.min(0.06, (t - last) / 1000 || 0.016);
    last = t;
    for (; dt > 0; dt -= 0.01) step(Math.min(0.01, dt));
    if (moving() && !calm.matches) { drawBow(); drawFlags(); requestAnimationFrame(frame); } else {
      running = false; pull = snap = aim = drawing = wind = 0; flight = -1; loaded = 1;
      drawBow(); drawFlags();
    }
  }
  function wake() { if (now.mode === 'remote' && !running && !calm.matches) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

  // Flute: notes rise from it, more of them while it hears someone.
  const EVERY = { listening: 1300, hearing: 260, speaking: 480 };
  function note() {
    if (calm.matches || document.hidden) return;
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'note');
    s.innerHTML = `<path d="${NOTES[Math.random() < 0.5 ? 0 : 1]}"/>`;
    const [x, y] = api.flutePoint();
    s.style.left = x - 9 + Math.random() * 16 + '%'; s.style.top = y - 8 + '%'; s.style.setProperty('--drift', Math.random() * 60 - 30 + 'px');
    s.onanimationend = () => s.remove();
    layer.append(s);
  }
  function play() {
    clearInterval(notes);
    layer.dataset.voice = now.mode === 'voice' ? now.voice : 'off';
    const every = now.mode === 'voice' && EVERY[now.voice];
    if (every) { if (now.voice !== 'listening') note(); notes = setInterval(note, every); }
  }

  // Starts a one-time CSS animation, from the beginning if it is already running.
  function once(el, name, ms) {
    clearTimeout(el.timer); el.classList.remove(name); void el.getBoundingClientRect();
    el.classList.add(name); el.timer = setTimeout(() => el.classList.remove(name), ms);
  }

  drawBow(); drawFlags();
  const api = {
    flutePoint: () => [22, 20],  // replaced once the rover is on screen
    set(change) {
      const before = Object.assign({}, now);
      Object.assign(now, change);
      if (now.mode !== before.mode) { drawBow(); if (!calm.matches) once(sweep, now.mode, 1000); layer.querySelectorAll('.note').forEach(n => n.remove()); }
      if (now.mode !== before.mode || now.voice !== before.voice) play();
      if (now.drive !== before.drive || now.arm !== before.arm) wake();
    },
    // Stop settles everything quickly.
    settle() { now.drive = 'STOP'; now.arm = false; flight = -1; layer.querySelectorAll('.note').forEach(n => n.remove()); wake(); },
  };
  return api;
}
