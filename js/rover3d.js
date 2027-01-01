// The rover on screen: the real 3D-printed parts, posed from what the rover reports.
import * as T from '../vendor/three.js';
import { createOrbit } from './orbit.js';

// Joint positions and axes in metres, from the CAD model (x forward, y up, z right).
const JOINTS = {
  yaw: { at: [0.045, 0.05075, 0], axis: [0, 1, 0], parts: ['bolt_shoulder_pivot', 'horn_base', 'servo_shoulder', 'turntable'] },
  shoulder: { at: [0.045, 0.11395, 0.006], axis: [0, 0, 1], parts: ['horn_shoulder', 'servo_elbow', 'upper_arm'] },
  elbow: { at: [0.045, 0.17895, 0.006], axis: [0, 0, 1], parts: ['bolt_elbow_pivot', 'bolt_grip_1', 'bolt_grip_2', 'bolt_jaw_pivot', 'forearm', 'gripper_base', 'horn_elbow', 'servo_gripper'] },
  jawA: { at: [0.0398, 0.25495, 0.02235], axis: [1, 0, 0], parts: ['jaw_drive', 'horn_gripper'] },
  jawB: { at: [0.0398, 0.25495, 0.00235], axis: [-1, 0, 0], parts: ['jaw_idler'] },
};
const COLORS = [
  [/^(arm_tower|turntable|gripper_base|esp32_tray)/, 0xff7a1a], [/^(upper_arm|forearm)/, 0xfff6e6], [/^jaw/, 0xffc81e], [/^deck/, 0x17607a], [/^motor_mount/, 0x123b4a],
  [/^wheel/, 0x22282d], [/^tt_motor/, 0xffc81e], [/^servo/, 0x2c62d6], [/^l298n/, 0xd62f2f], [/^pca9685/, 0x2a57a8], [/^esp32$/, 0x20242c], [/^buck/, 0x1f8a4c], [/^(bolt|esp32_st)/, 0xc9b26a],
];
const RAD = Math.PI / 180;
const TRAVEL = { F: [1, 0], B: [-1, 0], L: [0, 1], R: [0, -1], FL: [0.7, 0.45], FR: [0.7, -0.45] };  // forward, turn

function groundTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 256;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#d9d2c8'; g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  // A rangoli flower on every tile
  const petals = (n, r0, r1, wide) => { for (let i = 0; i < n; i++) { g.save(); g.translate(128, 128); g.rotate(i * 2 * Math.PI / n); g.beginPath(); g.moveTo(0, -r0); g.quadraticCurveTo(wide, -(r0 + r1) / 2, 0, -r1); g.quadraticCurveTo(-wide, -(r0 + r1) / 2, 0, -r0); g.stroke(); g.restore(); } };
  petals(8, 12, 46, 16); petals(16, 52, 74, 9);
  [10, 49, 80].forEach(r => { g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); });
  g.fillStyle = '#d9d2c8';
  for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; g.beginPath(); g.arc(128 + 90 * Math.cos(a), 128 + 90 * Math.sin(a), 3, 0, 7); g.fill(); }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8;
  return t;
}

export async function createRover(host) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
  host.append(renderer.domElement);

  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 0.01, 10);
  scene.add(new T.HemisphereLight(0xffffff, 0xffd9a0, 2.4));
  const sun = new T.DirectionalLight(0xffffff, 2.6);
  sun.position.set(0.25, 0.7, 0.4); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -0.3, right: 0.3, top: 0.3, bottom: -0.3, near: 0.1, far: 1.6 });
  scene.add(sun);

  // The ground turns and slides under the rover, which stays in the middle.
  const texture = groundTexture(), TILE = 0.12, SIZE = 0.62;
  const ground = new T.Mesh(new T.CircleGeometry(SIZE / 2, 96), new T.MeshBasicMaterial({ map: texture }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.001;
  texture.repeat.set(SIZE / TILE, SIZE / TILE); texture.center.set(0.5, 0.5);
  const shade = new T.Mesh(new T.CircleGeometry(SIZE / 2, 96), new T.ShadowMaterial({ opacity: 0.28 }));
  shade.rotation.x = -Math.PI / 2; shade.receiveShadow = true;
  scene.add(ground, shade);

  const root = (await new T.GLTFLoader().loadAsync('/model/saarthi.glb')).scene;
  scene.add(root);
  const line = new T.LineBasicMaterial({ color: 0x08222c, transparent: true, opacity: 0.35 });
  const parts = [];
  root.traverse(o => { if (o.isMesh) parts.push(o); });
  parts.forEach(o => {
    const c = COLORS.find(([re]) => re.test(o.name));
    o.material = new T.MeshStandardMaterial({ color: c ? c[1] : 0x3a4148, roughness: 0.6, metalness: 0, flatShading: true });
    o.castShadow = o.receiveShadow = true;
    if (!/^bolt/.test(o.name)) o.add(new T.LineSegments(new T.EdgesGeometry(o.geometry, 35), line));
  });

  // Hang each part on its joint.
  root.updateMatrixWorld(true);
  const part = name => root.getObjectByName(name), joint = {};
  const make = (name, parent) => {
    const g = new T.Group();
    g.position.set(...JOINTS[name].at); scene.add(g); g.updateMatrixWorld(true); parent.attach(g);
    joint[name] = { g, axis: new T.Vector3(...JOINTS[name].axis) };
    return g;
  };
  const yaw = make('yaw', scene), shoulder = make('shoulder', yaw), elbow = make('elbow', shoulder);
  make('jawA', elbow); make('jawB', elbow);
  Object.keys(JOINTS).forEach(k => JOINTS[k].parts.forEach(p => { const o = part(p); if (o) joint[k].g.attach(o); }));
  const wheels = [0, 1, 2, 3].map(i => {
    const o = part('wheel_' + i), box = new T.Box3().setFromObject(o), g = new T.Group();
    box.getCenter(g.position); scene.add(g); g.updateMatrixWorld(true); g.attach(o);
    return { g, left: g.position.z < 0 };
  });
  const turn = (name, deg) => joint[name].g.setRotationFromAxisAngle(joint[name].axis, deg * RAD);

  const controls = new T.OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, enablePan: false, enableZoom: false, minPolarAngle: 0.5, maxPolarAngle: 1.45 });
  controls.target.set(0.03, 0.115, 0);

  const orbit = createOrbit(scene);
  let room = 1.12;  // how wide a view has to be, against its height, to show everything
  const goal = [90, 90, 90, 90], shown = [90, 90, 90, 90];
  let drive = null, speed = 0.7, heading = 0, px = 0, pz = 0, awake = 0, last = 0, running = false, floating = false, skip = false;
  function pose() {
    turn('yaw', shown[0] - 90); turn('shoulder', shown[1] - 90); turn('elbow', shown[2] - 90);
    turn('jawA', 90 - shown[3]); turn('jawB', 90 - shown[3]);  // opens towards the lower angles
  }
  function frame(t) {
    // Floating alone is drawn at half the rate, to spare the battery.
    if (floating && !controls.dragging && (skip = !skip)) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    let busy = controls.update();
    shown.forEach((v, i) => { const d = goal[i] - v; if (Math.abs(d) > 0.05) { shown[i] = v + d * Math.min(1, dt * 12); busy = true; } else shown[i] = goal[i]; });
    pose();
    if (drive) {
      const f = drive[0] * speed * 0.3 * dt, a = drive[1] * speed * 2.2 * dt;
      heading += a; px += f * Math.cos(heading); pz -= f * Math.sin(heading);
      wheels.forEach(w => w.g.rotateZ(-(f + (w.left ? -a : a) * 0.085) / 0.0325));
      texture.rotation = -heading;
      texture.offset.set((px / TILE) % 1, (-pz / TILE) % 1);
      busy = true;
    }
    // The angle on the ground that points to the right on screen
    const eye = camera.position, beside = Math.atan2(eye.x - controls.target.x, eye.z - controls.target.z);
    const drift = orbit.step(dt, beside);
    busy = busy || drift > 0; floating = drift === 1 && !drive;
    renderer.render(scene, camera);
    if (busy) awake = t + 300;
    // Nothing is drawn while nothing moves, which saves the battery.
    if (t < awake) requestAnimationFrame(frame); else running = false;
  }
  function wake() { floating = false; awake = performance.now() + 300; if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  controls.addEventListener('start', wake); controls.addEventListener('change', wake);

  function fit() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const dir = camera.position.clone().sub(controls.target), away = 0.78 * Math.max(1, room / camera.aspect);
    if (dir.length() < 0.2) dir.set(0.72, 0.42, 0.75);
    camera.position.copy(controls.target).add(dir.setLength(away));
    controls.update(); wake();
  }
  camera.position.copy(controls.target);
  new ResizeObserver(fit).observe(host);
  fit();
  orbit.ready.then(wake);
  return {
    // The chakra, feather and flute belong to voice mode.
    setKrishna(on) { orbit.show(on); room = on ? 1.4 : 1.12; fit(); },
    setFloat(change) { orbit.set(change); wake(); },
    // Where the flute is on screen, in percent.
    flutePoint() { const v = orbit.flute.getWorldPosition(new T.Vector3()).project(camera); return [50 + v.x * 50, 50 - v.y * 50]; },
    // Remote mode looks from the other side, so the rover faces left, the way the bow shoots.
    setSide(left) {
      const p = camera.position, away = p.distanceTo(controls.target);
      p.set(0.72, 0.42, left ? -0.75 : 0.75).setLength(away).add(controls.target);
      controls.update(); wake();
    },
    setGround(color) { ground.material.color.set(color); wake(); },
    setArm(a) { a.forEach((v, i) => { goal[i] = v; }); wake(); },
    setDrive(m, percent) { drive = TRAVEL[m] || null; speed = (percent || 70) / 100; orbit.set({ drive: m, speed: percent || 70 }); wake(); },
  };
}
