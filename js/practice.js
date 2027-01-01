// A pretend rover that understands the same commands as the firmware, so the
// website can be tried with no rover connected.
// No browser code in here, so tests/run_tests.js can load it in Node.
(function (root) {
  'use strict';
  const Arm = typeof module !== 'undefined' && module.exports ? require('./arm.js') : root.RoverArm;
  const DRIVES = ['F', 'B', 'L', 'R', 'FL', 'FR'];

  class PracticeRover {
    constructor(reply) {
      this.reply = reply; this.now = 0;
      this.move = 'STOP'; this.moveEnds = 0; this.speed = 70; this.lastStat = 0;
      this.at = Arm.HOME.slice(); this.to = Arm.HOME.slice(); this.armSpeed = 60; this.moving = false; this.lastArm = 0; this.changed = true;
    }
    stat() { this.lastStat = this.now; this.reply('STAT ' + this.move + ' ' + this.speed); }
    drive(m, ms) { this.move = m; this.moveEnds = ms ? this.now + ms : 0; this.stat(); }
    hold() { this.to = this.at.slice(); this.moving = false; this.changed = true; }
    send(line) {
      const [word, ...rest] = line.trim().toUpperCase().split(/\s+/), n = rest.map(Number);
      if (DRIVES.includes(word)) this.drive(word, n.length ? Math.min(10000, Math.max(50, n[0])) : 0);
      else if (word === 'S') this.drive('STOP', 0);
      else if (word === 'X') { this.drive('STOP', 0); this.hold(); }
      else if (word === 'V') this.speed = Math.min(100, Math.max(0, n[0]));
      else if (word === 'AV') this.armSpeed = Math.min(180, Math.max(10, n[0]));
      else if (word === 'A' && n.length === 4) { this.to = n.map((v, c) => (v < 0 ? this.at[c] : Arm.clamp(v, c))); this.moving = true; }
      else if (['N', 'M', 'D'].includes(word)) { if (n.length === 4) this.reply(word + ' ' + n.join(' ')); }
      else if (word === 'PING') this.reply('PONG');
      else if (word !== 'HB') this.reply('ERR UNKNOWN');
    }
    tick(ms) {
      this.now += ms;
      if (this.moveEnds && this.now >= this.moveEnds) { this.drive('STOP', 0); this.reply('DONE'); }
      for (let left = ms; this.moving && left > 0; left -= 20) this.armTick(Math.min(20, left));
      if (this.now - this.lastArm >= 1000 || (this.changed && this.now - this.lastArm >= 100)) {
        this.lastArm = this.now; this.changed = false;
        this.reply('A ' + this.at.map(Math.round).join(' ') + (this.moving ? ' M' : ' I'));
      }
      if (this.now - this.lastStat >= 500) this.stat();
    }
    armTick(ms) {
      const far = Math.max(...this.to.map((v, c) => Math.abs(v - this.at[c]))), step = this.armSpeed * ms / 1000;
      const share = far <= step ? 1 : step / far, next = this.at.map((v, c) => (share >= 1 ? this.to[c] : v + (this.to[c] - v) * share));
      const depth = Arm.depth(next);
      if (depth > 0 && depth >= Arm.depth(this.at)) { this.hold(); return this.reply('LIMIT'); }
      this.at = next; this.changed = true;
      if (share >= 1) { this.moving = false; this.reply('REACHED'); }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = PracticeRover; else root.PracticeRover = PracticeRover;
})(typeof self !== 'undefined' ? self : this);
