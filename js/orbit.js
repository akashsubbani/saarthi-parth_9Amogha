// Voice mode: the chakra floats around the rover like a halo, and the feather and the flute
// float beside it and go along when it turns.
import * as T from '../vendor/three.js';

const SPIN = { F: 1, FR: 1, R: 1, B: -1, L: -1, FL: -1 };   // which way it turns for each move
const TALK = { listening: 14, hearing: 70, speaking: 40 };  // slow turning while the microphone is on
const RAD = Math.PI / 180, INNER = 0.176, OUTER = 0.196, TEETH = 28;
const HEIGHT = 0.045;                                        // metres above the ground
// Where the feather and the flute rest: beside the rover, as seen from the camera.
const HOME = { feather: { turn: 0, radius: 0.175, y: 0.15 }, flute: { turn: Math.PI, radius: 0.175, y: 0.185 } };

function chakraShape() {
  const s = new T.Shape(), at = (r, a) => [r * Math.cos(a), r * Math.sin(a)], pitch = 2 * Math.PI / TEETH;
  s.moveTo(...at(OUTER, 0));
  // Each blade is a curved flame leaning the way the chakra turns.
  for (let i = 0; i < TEETH; i++) {
    const a = i * pitch;
    s.quadraticCurveTo(...at(OUTER + 0.017, a + pitch * 0.35), ...at(OUTER + 0.03, a + pitch * 1.15));
    s.quadraticCurveTo(...at(OUTER + 0.01, a + pitch * 0.95), ...at(OUTER, a + pitch));
  }
  const hole = new T.Path(); hole.absarc(0, 0, INNER, 0, 2 * Math.PI, true);
  s.holes.push(hole);
  return s;
}

function picture(src, w, h) {
  const c = document.createElement('canvas'), t = new T.CanvasTexture(c), img = new Image();
  c.width = w; c.height = h; t.colorSpace = T.SRGBColorSpace;
  const ready = new Promise(done => { img.onload = () => { c.getContext('2d').drawImage(img, 0, 0, w, h); t.needsUpdate = true; done(); }; img.onerror = done; });
  img.src = src;
  return { sprite: new T.Sprite(new T.SpriteMaterial({ map: t, alphaTest: 0.05 })), ready };
}

export function createOrbit(scene) {
  const group = new T.Group(), chakra = new T.Group();
  const gold = new T.MeshStandardMaterial({ color: 0xffb01f, emissive: 0x3a1c00, roughness: 0.45, flatShading: false });
  const ring = new T.Mesh(new T.ExtrudeGeometry(chakraShape(), { depth: 0.005, bevelEnabled: false, curveSegments: 96 }), gold);
  ring.rotation.x = -Math.PI / 2; ring.castShadow = true;
  chakra.add(ring);
  const stud = new T.CircleGeometry(0.0055, 16), blue = new T.MeshBasicMaterial({ color: 0x0b3f8f });
  for (let i = 0; i < TEETH; i++) {
    const m = new T.Mesh(stud, blue), a = i * 2 * Math.PI / TEETH, r = (INNER + OUTER) / 2;
    m.position.set(r * Math.cos(a), 0.0055, r * Math.sin(a)); m.rotation.x = -Math.PI / 2;
    chakra.add(m);
  }
  const feather = picture('/img/feather.svg', 512, 922), flute = picture('/img/flute.svg', 1024, 110);
  feather.sprite.scale.set(0.111, 0.2, 1); flute.sprite.scale.set(0.155, 0.0166, 1);
  group.add(chakra, feather.sprite, flute.sprite);
  scene.add(group);

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const now = { drive: 'STOP', speed: 70, arm: false, voice: 'off' };
  let spin = 0, angle = 0, along = 0, sway = 0, swing = 0, clock = 0;
  function place(beside) {
    chakra.rotation.y = angle * RAD;
    chakra.position.y = HEIGHT + 0.005 * Math.sin(clock * 1.5);
    group.position.x = 0.012;  // the middle of the rover
    [['feather', feather.sprite, 0], ['flute', flute.sprite, 2]].forEach(([name, s, late]) => {
      const h = HOME[name], a = beside + h.turn + along * RAD;
      s.position.set(h.radius * Math.cos(a), h.y + 0.007 * Math.sin(clock * 1.8 + late), -h.radius * Math.sin(a));
    });
    feather.sprite.material.rotation = (-8 + sway) * RAD;
    flute.sprite.material.rotation = (10 + (now.voice === 'hearing' ? 5 * Math.sin(clock * 9) : 2 * Math.sin(clock * 1.8)) + sway * 0.4) * RAD;
  }
  return {
    ready: Promise.all([feather.ready, flute.ready]),
    show(on) { group.visible = on; },
    set(change) { Object.assign(now, change); },
    flute: flute.sprite,
    // Moves everything on by dt seconds. beside is the angle that is to the right on screen.
    // Returns 2 while something really moves, 1 while it only floats, 0 at rest.
    step(dt, beside) {
      if (calm.matches || !group.visible) { place(beside); return 0; }
      const driving = SPIN[now.drive] || 0, want = driving ? driving * (110 + now.speed * 1.6) : TALK[now.voice] || 0;
      spin += (want - spin) * Math.min(1, dt * 2.6); angle = (angle + spin * dt) % 360;
      // The feather and the flute go round with the chakra, then come back the short way.
      if (driving) along += spin * 0.45 * dt;
      else { along -= 360 * Math.round(along / 360); along -= along * Math.min(1, dt * 2.2); }
      swing += (((now.arm ? Math.sin(clock * 4.2) * 14 : 0) - sway) * 26 - swing * 3.4) * dt; sway += swing * dt;
      const real = driving || now.arm || now.voice === 'hearing' || Math.abs(along) > 0.5 || Math.abs(sway) + Math.abs(swing) > 0.3 || Math.abs(spin - want) > 3;
      const floating = real || now.voice !== 'off';
      if (floating) clock += dt; else { spin = along = sway = swing = 0; }
      place(beside);
      return real ? 2 : floating ? 1 : 0;
    },
    get state() { return { angle, along, sway }; },
  };
}
