// Turns short spoken or typed commands into rover steps, on the phone itself:
// no AI service and no key. A phrase counts only if every word in it is known,
// so ordinary talk nearby does not move the rover.
// No browser code in here, so tests/run_tests.js can load it in Node.
(function (root) {
  'use strict';

  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, half: 0.5,
    ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5 };

  // Hindi speech arrives in Devanagari; common words become the romanised forms used below.
  const HINDI = {
    'आगे': 'aage', 'पीछे': 'peeche', 'बाएं': 'baaye', 'बायें': 'baaye', 'बाये': 'baaye', 'बाईं': 'baaye', 'दाएं': 'daaye', 'दायें': 'daaye', 'दाये': 'daaye', 'दाईं': 'daaye',
    'रुको': 'ruko', 'रुक': 'ruk', 'रोको': 'ruko', 'बस': 'bas', 'जाओ': 'jao', 'जा': 'jao', 'तेज': 'tez', 'धीरे': 'dheere', 'बंद': 'band',
    'सेकंड': 'second', 'सेकेंड': 'second', 'घूम': 'ghoom', 'घूमो': 'ghoom', 'सीधा': 'seedha', 'सीधे': 'seedha', 'चलो': 'chalo', 'चल': 'chal',
    'स्टॉप': 'stop', 'स्टाप': 'stop', 'लेफ्ट': 'left', 'राइट': 'right', 'फॉरवर्ड': 'forward', 'बैक': 'back', 'स्पीड': 'speed', 'गो': 'go', 'टर्न': 'turn',
    'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'char', 'पांच': 'paanch', 'करो': 'karo', 'कर': 'karo', 'मुड़ो': 'mudo', 'मुड़': 'mud', 'डिग्री': 'degrees',
    'फिर': 'phir', 'और': 'aur', 'थोड़ा': 'thoda', 'मत': 'mat', 'की': 'ki', 'को': 'ko', 'तरफ': 'taraf', 'से': 'se', 'रोवर': 'rover', 'गाड़ी': 'rover',
    'हाथ': 'arm', 'आर्म': 'arm', 'बाजू': 'arm', 'ग्रिपर': 'gripper', 'पंजा': 'gripper', 'शोल्डर': 'shoulder', 'कंधा': 'shoulder', 'एल्बो': 'elbow', 'कोहनी': 'elbow', 'बेस': 'base',
    'ऊपर': 'up', 'नीचे': 'down', 'खोलो': 'open', 'खोल': 'open', 'ओपन': 'open', 'क्लोज': 'close', 'उठाओ': 'uthao', 'उठा': 'uthao', 'लो': 'lo', 'पकड़ो': 'grab', 'पकड़': 'grab', 'छोड़ो': 'release', 'छोड़': 'release', 'रखो': 'rakho', 'रख': 'rakho',
    'वॉइस': 'voice', 'वॉयस': 'voice', 'वाइस': 'voice', 'आवाज': 'voice', 'रिमोट': 'remote', 'मैनुअल': 'remote', 'मोड': 'mode', 'कंट्रोल': 'control', 'बदलो': 'change', 'चालू': 'chalu', 'ऑन': 'on',
    'नमस्ते': 'namaste', 'होम': 'home', 'पिक': 'pick', 'अप': 'up', 'डाउन': 'down', 'इसे': 'it', 'इसको': 'it', 'डिफॉल्ट': 'default', 'डिफाल्ट': 'default',
  };
  const strip = w => w.replace(/\u093c/g, '').replace(/\u0901/g, '\u0902').normalize('NFC');
  const FIX = {
    // What the microphone often hears instead, and romanised Hindi
    mod: 'mode', mood: 'mode', modes: 'mode', boys: 'voice', wise: 'voice', manual: 'remote', remotes: 'remote', controls: 'control', badlo: 'change', awaaz: 'voice',
    harm: 'arm', arms: 'arm', aarm: 'arm', hand: 'arm', haath: 'arm', hath: 'arm', alarm: 'arm',
    clipper: 'gripper', slipper: 'gripper', flipper: 'gripper', ripper: 'gripper', griper: 'gripper', grippers: 'gripper', claw: 'gripper', claws: 'gripper', jaw: 'gripper', jaws: 'gripper', fingers: 'gripper', panja: 'gripper',
    shoulders: 'shoulder', soldier: 'shoulder', kandha: 'shoulder', elbows: 'elbow', albo: 'elbow', kohni: 'elbow', bass: 'base', based: 'base', vase: 'base', bases: 'base', solder: 'shoulder', boulder: 'shoulder', elbo: 'elbow', yellow: 'elbow', grippa: 'gripper',
    upar: 'up', oopar: 'up', upwards: 'up', upward: 'up', raise: 'up', neeche: 'down', niche: 'down', downwards: 'down', downward: 'down', lower: 'down',
    kholo: 'open', khol: 'open', shut: 'close', pakdo: 'grab', pakad: 'grab', catch: 'grab', chhodo: 'release', chodo: 'release', chhod: 'release', drop: 'release', utha: 'uthao', rakh: 'rakho', rover: 'car', robot: 'car',
  };
  Object.keys(HINDI).forEach(k => { FIX[strip(k.normalize('NFD'))] = FIX[HINDI[k]] || HINDI[k]; });

  function normalise(text) {
    return String(text || '').toLowerCase()
      .replace(/[\u0966-\u096f]/g, d => String(d.charCodeAt(0) - 0x0966))
      .replace(/(\d)\.(\d)/g, '$1_$2')
      .replace(/%/g, ' percent ').replace(/°/g, ' degrees ')
      .replace(/[^a-z0-9_\u0900-\u097f ]+/g, ' ').replace(/_/g, '.')
      .replace(/(\d)(s|sec|secs|seconds?)\b/g, '$1 seconds')
      .replace(/(\d)(cms?|m|ft)\b/g, '$1 $2')
      .replace(/\bel bow\b/g, 'elbow').replace(/\bgrip (her|are|a)\b/g, 'gripper')
      .replace(/\s+/g, ' ').trim()
      .split(' ').map(w => FIX[strip(w.normalize('NFD'))] || w).join(' ');
  }

  const STOP = /\b(stop|halt|freeze|brake|ruko|ruk|bas)\b/;
  const DONT = /\b(do not|don t|dont|mat)\b.*\b(move|go|drive|turn|chalo|jao|karo|pick|open|close)\b|\b(jao|chalo) mat\b/;
  const N = '(\\d+(?:\\.\\d+)?|' + Object.keys(NUM).join('|') + ')';
  const DURATION = new RegExp('\\b' + N + '( a)? (seconds?|secs?)\\b');
  const LENGTH = new RegExp('\\b(?:' + N + '|(a))( a)? (centimet(?:er|re)s?|cms?|met(?:er|re)s?|m|feet|foot|ft|inch|inches)\\b');
  const DEGREES = new RegExp('\\b' + N + ' degrees?\\b');
  const CM = u => (/^c/.test(u) ? 1 : /^m/.test(u) ? 100 : /^f/.test(u) ? 30.48 : 2.54);
  const num = w => (NUM[w] !== undefined ? NUM[w] : parseFloat(w));
  // Wheel speed roughly follows motor power, which the firmware maps from 100/255 up to 232/255.
  // Times are calibrated at 70 % speed and stretched or shortened for other speeds.
  const power = s => 100 + Math.max(0, s - 1) / 99 * 132;
  const pace = s => power(70) / power(Math.max(20, Number(s) || 70));

  const set = s => s.split(' ');
  const COMMON = set('turn go move drive take make spin rotate come run start left right for a an the and please now car seconds second sec secs degree degrees percent your you can could will hey ok okay hello to by at set '
    + 'little bit thoda karo kar jao ja ko ki ka se taraf aage aagey peeche piche pichhe back backward backwards forward forwards ahead front straight seedha sidha '
    + 'baaye baye bayen baen daaye daye dayen daen').concat(Object.keys(NUM));
  const DRIVE_WORDS = new Set(COMMON.concat(set('reverse around faster fast slower slow speed up down keep going moving continuous continuously nonstop non cm cms centimeter centimeters centimetre centimetres meter meters metre metres m feet foot ft inch inches u uturn '
    + 'chalo chal mudo mud ghoom tez jaldi dheere dhire lagatar')));
  const ARM_WORDS = new Set(COMMON.concat(set('arm gripper shoulder elbow base joint up down open close grab grip hold release let pick put place lift bend straighten carry fold home reset rest position pose normal wave namaste hi say play replay repeat back my moves '
    + 'save remember it that this is in on off with object box block ball cup bottle toy thing uthao rakho lo do band fully full wide half way of more')));
  const known = (t, words) => t.split(' ').every(w => words.has(w) || /^\d+(\.\d+)?$/.test(w));

  const has = (t, re) => new RegExp('\\b(?:' + re + ')\\b').test(t);
  const LEFT = 'left|baaye|baye|bayen|baen', RIGHT = 'right|daaye|daye|dayen|daen', BACK = 'back|backward|backwards|peeche|piche|pichhe', AHEAD = 'forward|forwards|ahead|front|aage|aagey';

  /* ---------- Switching between voice mode and remote mode ---------- */
  const MODE_WORDS = new Set(set('voice remote mode control switch change go turn set start use activate enable to into in the on please now my it back karo kar do chalu mein me ko par'));
  function parseMode(t) {
    if (!known(t, MODE_WORDS)) return null;
    const voice = has(t, 'voice'), remote = has(t, 'remote');
    if ((voice && remote) || !(has(t, 'mode|control|switch|change') || /^(voice|remote)$/.test(t))) return null;
    if (!voice && !remote && !(has(t, 'mode') && has(t, 'switch|change'))) return null;
    return { steps: [{ type: 'mode', to: voice ? 'voice' : remote ? 'remote' : '' }], say: '' };
  }

  /* ---------- Everything back to its default position, or the whole arm to four angles ---------- */
  const DEFAULT_WORDS = new Set(set('default go move come return back to in into the a please now set reset everything all rover car arm servo servos position pose mode karo kar do pe par me mein jao'));
  function parsePose(t) {
    if (has(t, 'default') && !/^set .*\bas\b/.test(t) && known(t, DEFAULT_WORDS) && !/\d/.test(t)) return { steps: [{ type: 'default' }], say: 'Default position' };
    if (/^(save|remember|set|make) (this |it |here )?(position )?as (the |my )?default( position)?$|^save (the |my )?default( position)?$/.test(t)) return { steps: [{ type: 'setdefault' }], say: 'Default saved' };
    const p = t.match(/^(?:position|pose) (\d{1,3}) (\d{1,3}) (\d{1,3}) (\d{1,3})$/);
    return p && { steps: [{ type: 'pose', to: p.slice(1).map(Number) }], say: 'Moving the arm' };
  }

  /* ---------- Changing what the voice commands do, by voice ---------- */
  function parseAdjust(t) {
    const one = (step, say) => ({ steps: [Object.assign({ type: 'adjust' }, step)], say });
    let m = t.match(/^(?:set|change|adjust|make) (?:the )?gripper (open|close) (?:to |at )?(\d{1,3})(?: degrees?)?$/);
    if (m) return one({ key: m[1] === 'open' ? 'gripOpen' : 'gripShut', to: +m[2] }, 'Gripper ' + m[1] + ' is now ' + m[2] + ' degrees');
    m = t.match(/^(?:set|save|remember|make) (?:this|it|here) as (?:the )?gripper (open|close)$/);
    if (m) return one({ key: m[1] === 'open' ? 'gripOpen' : 'gripShut' }, 'Gripper ' + m[1] + ' saved');
    m = t.match(/^(?:set|change|adjust|make) (?:the )?(?:arm )?step (?:to )?(\d{1,2})(?: degrees?)?$/);
    if (m) return one({ key: 'armStep', to: +m[1] }, 'Each step is now ' + m[1] + ' degrees');
    m = t.match(/^(?:swap|reverse|flip) (?:the )?(base|shoulder|elbow|gripper)(?: (?:direction|commands?))?$/);
    if (m) return one({ swap: ['base', 'shoulder', 'elbow', 'gripper'].indexOf(m[1]) }, m[1][0].toUpperCase() + m[1].slice(1) + ' swapped');
    return null;
  }

  /* ---------- Arm ---------- */
  function parseArm(t, o) {
    if (!known(t, ARM_WORDS)) return null;
    const move = (name, say) => ({ steps: [{ type: 'arm', move: name }], say });
    const part = has(t, 'gripper') ? 3 : has(t, 'elbow') ? 2 : has(t, 'shoulder') ? 1 : has(t, 'base') ? 0 : -1;
    const arm = has(t, 'arm') || part >= 0;
    const up = has(t, 'up|lift|uthao'), down = has(t, 'down');
    const left = has(t, LEFT), right = has(t, RIGHT);
    const m = t.match(DEGREES) || t.match(/\b(\d{1,3})\b/), n = m ? Math.min(180, num(m[1])) : null;

    if (!m && /^(please )?(say )?(hello|hi|namaste|wave)( (karo|please|now))?$/.test(t.replace(/\b(wave) (your |the )?arm\b|\barm (wave)\b/, 'wave'))) return move('wave', 'Hello!');
    if (/^(save|remember)\b/.test(t)) return { steps: [{ type: 'save' }], say: 'Position saved' };
    if (has(t, 'play|replay|repeat') && !arm) return { steps: [{ type: 'play' }], say: 'Playing your moves' };
    if (!m && has(t, 'carry|fold')) return move('carry', 'Ready to carry');
    if (!m && has(t, 'pick') || (!arm && has(t, 'uthao')) || (!arm && has(t, 'lift') && has(t, 'it|that|this|object|box|block|ball|cup|bottle|toy|thing'))) return move('pick', 'Picking it up');
    if (!m && (has(t, 'rakho|place') || (has(t, 'put') && down && !arm))) return move('put', 'Putting it down');
    if (part < 0 && !m && ((arm && has(t, 'home|reset|rest|straight|seedha|sidha|normal')) || /^(home|reset|(go )?(to )?home position)$/.test(t))) return move('home', 'Arm straight up');

    // Opening and closing only ever means the gripper.
    const open = has(t, 'open|release|let go'), close = has(t, 'close|grab|grip|hold|band');
    if (open && close) return null;
    if (part === 3 && !m && has(t, 'half') && !open && !close) return { steps: [{ type: 'joint', joint: 3, to: 90 }], say: 'Gripper half open' };
    if ((open || close) && (part === 3 || part < 0) && (part === 3 || !(left || right || up || down))) {
      if (has(t, 'half')) return { steps: [{ type: 'joint', joint: 3, to: 90 }], say: 'Gripper half open' };
      return { steps: [{ type: 'joint', joint: 3, to: open ? o.gripOpen : o.gripShut }], say: open ? 'Gripper open' : 'Gripper closed' };
    }
    if (!arm || (left && right) || (up && down)) return null;

    const by = has(t, 'little|bit|thoda') ? Math.round(o.armStep * 0.4) : n !== null ? n : o.armStep;
    const turn = (joint, sign, say) => ({ steps: [{ type: 'joint', joint, by: sign * by }], say });
    const absolute = n !== null && (has(t, 'to|at|set') || !(left || right || up || down || has(t, BACK + '|' + AHEAD + '|bend')));
    if (absolute) return part >= 0 ? { steps: [{ type: 'joint', joint: part, to: n }], say: ['Base', 'Shoulder', 'Elbow', 'Gripper'][part] + ' to ' + n + ' degrees' } : null;
    if ((left || right) && part <= 0) return turn(0, left ? 1 : -1, (part === 0 ? 'Base ' : 'Arm ') + (left ? 'left' : 'right'));
    if (part === 0) return has(t, 'straight|forward|front|seedha|sidha|home|reset') ? { steps: [{ type: 'joint', joint: 0, to: 90 }], say: 'Arm to the front' } : null;
    if (part === 3 || left || right) return null;
    if (part === 2) {
      if (has(t, 'straight|straighten|seedha|sidha')) return { steps: [{ type: 'joint', joint: 2, to: 90 }], say: 'Elbow straight' };
      if (up || has(t, BACK)) return turn(2, 1, 'Elbow up');
      if (down || has(t, 'bend|' + AHEAD)) return turn(2, -1, 'Elbow down');
      return null;
    }
    if (part === 1 && has(t, 'straight|seedha|sidha')) return { steps: [{ type: 'joint', joint: 1, to: 90 }], say: 'Shoulder straight up' };
    if (up) return { steps: [{ type: 'raise', by, only: part === 1 }], say: part === 1 ? 'Shoulder up' : 'Arm up' };
    const name = part === 1 ? 'Shoulder' : 'Arm';
    if (down) return turn(1, -1, name + ' down');
    if (has(t, AHEAD)) return turn(1, -1, name + ' forward');
    if (has(t, BACK)) return turn(1, 1, name + ' back');
    return null;
  }

  /* ---------- Wheels ---------- */
  function parseDrive(t, o) {
    if (!known(t, DRIVE_WORDS)) return null;
    const act = (cmd, ms, say) => ({ steps: [{ type: 'drive', cmd, ms }], say });
    const speed = (to, by, say) => ({ steps: [{ type: 'speed', to, by }], say });
    const sp = t.match(/\bspeed (?:to |at )?(\d{1,3})\b/) || t.match(/\b(\d{1,3}) percent\b/);
    if (sp) { const v = Math.max(20, Math.min(100, parseInt(sp[1], 10))); return speed(v, 0, 'Speed ' + v + ' percent'); }

    const back = has(t, BACK + '|reverse'), ahead = has(t, AHEAD + '|straight|seedha|sidha');
    const left = has(t, LEFT), right = has(t, RIGHT), around = has(t, 'around|u turn|uturn|ghoom|spin|rotate');
    if (!back && !ahead && !left && !right && !around) {
      if (has(t, 'faster|fast|speed up|tez|jaldi')) return speed(0, 20, 'Faster');
      if (has(t, 'slower|slow|dheere|dhire')) return speed(0, -20, 'Slowing down');
      if (has(t, 'up|down')) return null;
    }
    if (left && right) return null;

    let ms = null;
    const quarter = o.turnMs * pace(o.speed);
    const len = t.match(LENGTH);
    if (len && (left || right || around) && !ahead && !back) return null;  // "turn left 50 cm" is unclear
    if (len) ms = Math.max(50, Math.round((len[2] ? 1 : num(len[1])) * CM(len[4]) / o.cmPerSec * 1000 * pace(o.speed)));
    const d = t.match(DURATION);
    if (d) ms = Math.round(Math.min(30, num(d[1])) * 1000);
    const deg = t.match(DEGREES);
    if (deg && (left || right || around)) ms = Math.max(50, Math.min(10000, Math.round(num(deg[1]) / 90 * quarter)));
    if (has(t, 'keep|continuous|continuously|nonstop|non|lagatar')) ms = 0;
    const small = has(t, 'little|bit|thoda') ? 0.5 : 1;
    const drive = ms !== null ? ms : Math.round(o.driveMs * small), turn = ms !== null ? ms : Math.round(quarter * small);

    if (around && !left && !right && !ahead) return act('R', ms !== null ? ms : Math.round(quarter * 2), 'Turning around');
    if (back) return act('B', drive, 'Going back');
    if (ahead && left) return act('FL', drive, 'Forward left');
    if (ahead && right) return act('FR', drive, 'Forward right');
    if (left) return act('L', turn, 'Turning left');
    if (right) return act('R', turn, 'Turning right');
    if (ahead || has(t, 'go|move|drive|run|start|chalo|chal')) return act('F', drive, 'Going forward');
    return null;
  }

  const NAMES = 'saarthi|sarthi|sarathi|saarathi|sarti|shakti|सारथी|सारथि|साथी|car';
  const WAKE = new RegExp('^(?:(?:hey|hi|ok|okay|hello) )?(?:' + NAMES + ')(?: |$)');

  // A phrase as it is compared: small differences in spelling and the rover's name don't count.
  const phrase = raw => normalise(raw).replace(WAKE, '').trim();

  // opts: { driveMs, turnMs, cmPerSec, speed, own } -> null or { steps, say }
  // own is the person's own commands: [{ say: 'dance', do: 'base left then base right' }]
  function parse(raw, opts) {
    const o = Object.assign({ driveMs: 2000, turnMs: 600, cmPerSec: 30, speed: 70, armStep: 25, gripOpen: 65, gripShut: 120, swap: [] }, opts || {});
    let t = phrase(raw);
    if (!t) return null;
    const until = /\b(until|till) (i|you) (say|hear) (stop|ruko)\b/, forever = until.test(t);
    t = t.replace(until, '').replace(/\s+/g, ' ').trim();
    if (STOP.test(t) || DONT.test(t)) return { steps: [{ type: 'stop' }], say: 'Stopping' };

    const mode = parseMode(t);
    if (mode) return mode;
    const own = (o.own || []).find(c => phrase(c.say) === t);
    if (own) {
      const does = parse(own.do, Object.assign({}, o, { own: null }));
      return does && { steps: does.steps, say: 'Okay, ' + own.say };
    }

    const steps = [], says = [];
    let armBefore = false;
    for (const raw of t.split(/\b(?:and then|then|after that|and|phir|aur)\b/)) {
      const p = raw.replace(/\s+/g, ' ').trim();
      if (!p) continue;
      // "move the arm left and up": the second half still means the arm.
      const one = parsePose(p) || parseAdjust(p) || parseArm(p, o) || (armBefore && /^(up|down|left|right)\b/.test(p) && parseArm('arm ' + p, o)) || parseDrive(p, o);
      if (!one) return null;
      armBefore = /\barm\b/.test(p);
      let s = one.steps[0];
      // A joint whose two directions the person has swapped
      if (s.type === 'joint' && s.by && o.swap[s.joint]) s = Object.assign({}, s, { by: -s.by });
      else if (s.type === 'raise' && o.swap[1]) s = { type: 'joint', joint: 1, by: -s.by };
      if (s.type === 'drive' && s.ms > 10000) {   // the rover takes at most 10 seconds at a time
        let left = Math.min(30000, s.ms);
        for (; left > 10000; left -= 10000) steps.push(Object.assign({}, s, { ms: 10000 }));
        steps.push(Object.assign({}, s, { ms: left }));
      } else steps.push(s);
      says.push(one.say);
    }
    if (!steps.length) return null;
    const last = steps[steps.length - 1];
    if (forever && last.type === 'drive') last.ms = 0;
    // Nothing can follow a drive with no end.
    if (steps.slice(0, -1).some(s => s.type === 'drive' && !s.ms)) return null;
    return { steps, say: says.length > 2 ? 'Okay, here I go' : says.join(', then ').replace(/, then (.)/, (m, c) => ', then ' + c.toLowerCase()) };
  }
  // Why a person's own command can't be saved, or '' if it can.
  function ownProblem(say, does) {
    if (!phrase(say)) return 'Type the words you want to say.';
    const now = parse(say), first = now && now.steps[0].type;
    if (['stop', 'mode', 'default'].includes(first)) return 'Those words are already used for stop, default or changing the mode. Choose others.';
    const r = parse(does);
    if (!r || ['stop', 'mode'].includes(r.steps[0].type)) return 'The rover doesn\'t know that movement. Try something like "base left then elbow 60".';
    return '';
  }
  const isStop = raw => STOP.test(normalise(raw));

  const api = { parse, isStop, normalise, pace, phrase, ownProblem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RoverParser = api;
})(typeof self !== 'undefined' ? self : this);
