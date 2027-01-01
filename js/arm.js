// What the arm can do: its ready-made movements, and the same collision check
// that runs in the firmware (used by practice mode).
// No browser code in here, so tests/run_tests.js can load it in Node.
(function (root) {
  'use strict';
  const JOINTS = ['base', 'shoulder', 'elbow', 'gripper'];
  const MIN = [0, 0, 0, 55], MAX = [180, 180, 180, 125];
  const OPEN = 65, SHUT = 120, HOME = [90, 90, 90, 90], CARRY = [90, 110, 10, -1];
  // The safe range the person has set for each servo; outside it is that servo's danger zone.
  const limits = { low: MIN.slice(), high: MAX.slice() };
  const clamp = (v, c) => Math.min(limits.high[c], Math.max(limits.low[c], Math.round(v)));
  function setLimits(low, high) {
    const within = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or);
    for (let c = 0; c < 4; c++) { limits.low[c] = within(low[c], MIN[c], MAX[c], MIN[c]); limits.high[c] = within(high[c], limits.low[c], MAX[c], MAX[c]); }
  }

  // Each step is [base, shoulder, elbow, gripper]; -1 leaves that joint alone.
  // Lifting first keeps the gripper off the deck, wherever the arm starts.
  const lift = at => (at[1] < 45 || at[1] > 130 ? [[-1, 90, 90, -1]] : []);
  const MOVES = {
    home: at => [...lift(at), HOME],
    carry: at => [...lift(at), CARRY],
    // Picks up something about 5 cm in front of the bumper.
    pick: (at, shut, open) => [...lift(at), [90, 40, 40, open || OPEN], [90, 0, 18, -1], [-1, -1, -1, shut || SHUT], [90, 40, 40, -1], CARRY],
    put: (at, shut, open) => [...lift(at), [90, 40, 40, -1], [90, 0, 18, -1], [-1, -1, -1, open || OPEN], [90, 40, 40, -1], HOME],
    wave: at => [...lift(at), [90, 90, 90, -1], [90, 90, 55, -1], [90, 90, 125, -1], [90, 90, 55, -1], [90, 90, 125, -1], [90, 90, 90, -1]],
  };

  // x0, x1, top, z0, z1 in mm: floor, deck, wheels, L298N, ESP32, PCA9685, buck, arm tower.
  // Same numbers as in the firmware; the tests compare the two.
  const SOLID = [
    [-1000, 1000, 0, -1000, 1000], [-100, 100, 60, -70, 70],
    [26, 98, 68, -100, -69], [26, 98, 68, 69, 100], [-98, -26, 68, -100, -69], [-98, -26, 68, 69, 100],
    [-80, -30, 88, 12, 60], [-81, -9, 76, -64, -20], [11, 79, 75, -66, -34], [-14, 14, 67, 21, 70], [11, 79, 88, -34, 34],
  ];
  const BODY_GAP = 8;  // mm to stay clear of the rover itself (not the floor)
  function depth(j) {
    const rad = Math.PI / 180, yaw = (j[0] - 90) * rad, s = j[1] * rad, f = (j[1] + j[2] - 90) * rad;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cf = Math.cos(f), sf = Math.sin(f), open = 90 - j[3];  // the gripper opens towards the lower angles
    const tip = open > 0 ? 119 - open * 0.45 : 119, half = open > 0 ? 30 + open * 0.55 : 30 + open * 0.25;
    const zl = 12.3 - half, zr = 12.3 + half;
    const points = [
      [tip, 17, zl], [tip, 17, zr], [tip, 5, zl], [tip, 5, zr], [tip, 11, 12],
      [98, 17, zl], [98, 17, zr], [98, 5, zl], [98, 5, zr], [108, 17, -9], [108, 17, 34], [75, 14, -5], [75, 14, 48],
      [86, -11, -5], [86, -11, 48], [72, -24, 12], [72, -24, 44], [82, -24, 12], [82, -24, 44],
      [59, -11, -5], [59, -11, 48], [59, 11, -5], [59, 11, 48],
      [30, -11, 2], [30, -11, 22], [30, 11, 2], [30, 11, 22], [-21, 0, 2], [-21, 0, 22],
    ];
    const ex = 65 * Math.cos(s), ey = 114 + 65 * Math.sin(s);
    let worst = -1000;
    for (const p of points) {
      const r = ex + p[0] * cf - p[1] * sf, y = ey + p[0] * sf + p[1] * cf;
      const x = 45 + r * cy + p[2] * sy, z = p[2] * cy - r * sy;
      SOLID.forEach((b, i) => { worst = Math.max(worst, Math.min(x - b[0], b[1] - x, z - b[3], b[4] - z, b[2] - y) + (i ? BODY_GAP : 0)); });
    }
    return worst;
  }

  // Can the arm go straight from one position to another without touching anything?
  function clear(from, to) {
    for (let k = 1; k <= 60; k++) if (depth(from.map((v, c) => v + (to[c] - v) * k / 60)) > 0) return false;
    return true;
  }
  // The steps to a position: straight there, or the first way round that touches nothing.
  function route(from, to) {
    const [b, s, e, g] = from, up = [b, 90, 90, g];
    const ways = [[to], [up, to], [[b, s, 90, g], to], [[b, 90, e, g], to], [up, HOME, to], [[b, s, 90, g], up, HOME, to], [[b, 90, e, g], up, HOME, to], [[90, s, e, g], HOME, to]];
    for (const w of ways) {
      const way = w.map(p => p.map(clamp));   // stay out of the danger zones on the way
      if (way.every((p, i) => clear(i ? way[i - 1] : from, p))) return way;
    }
    return [...MOVES.home(from), to];
  }

    const api = { JOINTS, MIN, MAX, OPEN, SHUT, HOME, MOVES, limits, setLimits, clamp, depth, clear, route };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RoverArm = api;
})(typeof self !== 'undefined' ? self : this);
