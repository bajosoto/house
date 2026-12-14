// First-person "viewmodel": a blocky right arm (party-guest style) holding a beer mug, or a wrench in the garage.
// It lives in its own scene and camera and is drawn after the house with the depth
// buffer cleared, so it never clips into walls (the usual FPS trick).
//   B toggles the arm. Walking into or out of the garage while the arm is out holsters
//   the item in hand and draws the other one; with the arm put away nothing happens
//   (the next B simply draws whatever fits the room you are in).
import * as THREE from 'three';

const SKIN = 0xd9a27e, SLEEVE = 0x2a9d8f;   // guest palette (party.js)
const RAISE_TIME = 0.32;   // seconds to draw or holster
const FIT_ASPECT = 1.2;    // narrower screens get the arm fitted (see resize)

// rest pose of a raised rig in the viewmodel camera (camera looks down -z)
const UP_POS = new THREE.Vector3(0.2, -0.13, -0.5);
const UP_ROT = new THREE.Euler(0.05, 0.2, 0.06);
// holstered: dropped below the screen and tipped away
const DOWN_POS = new THREE.Vector3(0.3, -0.62, -0.3);
const DOWN_ROT = new THREE.Euler(-0.9, -0.1, 0.6);

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...opts });
}

// box from a to b (square section w x d), its local y along a->b
function limb(a, b, w, d, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, dir.length(), d), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}
// A right arm in the party guests' style: one square skin-coloured block whose end is the
// fist (no fingers), closed round a vertical grip through the origin, and a square shirt
// sleeve running back and down out of the frame. Flat-shaded boxes only.
function buildArm() {
  const g = new THREE.Group();
  const skin = std(SKIN, { roughness: 0.85, flatShading: true });
  const sleeve = std(SLEEVE, { roughness: 0.85, flatShading: true });
  const elbow = new THREE.Vector3(0.24, -0.34, 0.36);
  const dir = elbow.clone().normalize();
  g.add(limb(dir.clone().multiplyScalar(-0.035), elbow, 0.075, 0.075, skin));
  const cuff = dir.clone().multiplyScalar(0.2);
  g.add(limb(cuff, elbow.clone().addScaledVector(dir, 0.12), 0.092, 0.092, sleeve));
  return g;
}

// blocky glass beer mug held by its handle; origin = grip centre (the handle's upright)
function buildBeer() {
  const g = new THREE.Group();
  const W = 0.085, H = 0.13;                   // mug body, square
  const cx = -(W / 2 + 0.032);                 // body centre, left of the handle
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xf2efe6, roughness: 0.05, metalness: 0,
    transparent: true, opacity: 0.18, flatShading: true });
  const glassBox = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glass); m.position.set(x, y, z); return m; };
  // beer, foam spilling over the rim, then the glass shell and its thick base
  const beer = new THREE.Mesh(new THREE.BoxGeometry(W - 0.012, H - 0.03, W - 0.012),
    std(0xf2b000, { roughness: 0.25, emissive: 0x8a5a00, emissiveIntensity: 0.45, flatShading: true }));
  beer.position.set(cx, -0.002, 0);
  g.add(beer);
  // a few square bubbles rising in the beer
  const bub = std(0xffe27a, { roughness: 0.2, emissive: 0x8a6a10, emissiveIntensity: 0.5, flatShading: true });
  for (const [x, y] of [[-0.02, -0.03], [0.012, 0.0], [-0.006, 0.03], [0.022, -0.045]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.004), bub);
    b.position.set(cx + x, y, W / 2 - 0.004);
    g.add(b);
  }
  const foam = std(0xfbf6ea, { roughness: 0.95, flatShading: true });
  const top = new THREE.Mesh(new THREE.BoxGeometry(W + 0.006, 0.028, W + 0.006), foam);
  top.position.set(cx, H / 2 + 0.004, 0);
  g.add(top);
  const drip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.03, 0.01), foam);
  drip.position.set(cx - 0.012, H / 2 - 0.022, W / 2 + 0.004);
  g.add(drip);
  g.add(glassBox(W, H, W, cx, 0, 0));
  g.add(glassBox(W + 0.002, 0.016, W + 0.002, cx, -H / 2 + 0.008, 0));
  // handle: a square C on the +x side (upright through the origin, top and bottom arms)
  g.add(glassBox(0.016, 0.085, 0.02, 0, 0, 0));
  for (const y of [0.034, -0.034]) g.add(glassBox(0.034, 0.016, 0.02, -0.017, y, 0));
  g.position.y = 0.012;
  return { group: g };
}

// chrome combination wrench, ring end up; origin = grip centre on the handle
function buildWrench() {
  const g = new THREE.Group();
  const chrome = std(0xd6dadf, { roughness: 0.22, metalness: 1 });
  const L = 0.22, W = 0.018, T = 0.007;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(W, L, T), chrome);
  handle.position.y = 0.03;
  g.add(handle);
  // ring end (12-point ring as a plain torus)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0065, 12, 28), chrome);
  ring.position.y = 0.03 + L / 2 + 0.012;
  g.add(ring);
  // open end: a C-shaped jaw, the gap facing down and out
  const jaw = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0075, 12, 24, Math.PI * 1.45), chrome);
  jaw.position.y = 0.03 - L / 2 - 0.01;
  jaw.rotation.z = -Math.PI / 2 + Math.PI * 0.275 + Math.PI;
  g.add(jaw);
  // rubber grip sleeve where the hand holds it
  const grip = new THREE.Mesh(new THREE.BoxGeometry(W + 0.004, 0.1, T + 0.004), std(0xc0392b, { roughness: 0.85 }));
  grip.position.y = -0.005;
  g.add(grip);
  g.rotation.y = -0.5;                      // show the flat face, turned a little
  return { group: g, gripR: 0.012 };
}

function buildRig(item) {
  const rig = new THREE.Group();
  const it = item();
  rig.add(it.group, buildArm());
  rig.visible = false;
  return rig;
}

export function createViewmodel() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 5);
  scene.add(camera);
  const hemi = new THREE.HemisphereLight(0xeef2f5, 0x8a7560, 0.8);
  const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
  key.position.set(-0.6, 1, 0.8);
  const rim = new THREE.DirectionalLight(0xbcd2ff, 0.6);
  rim.position.set(1, 0.3, -1);
  scene.add(hemi, key, rim);

  const rigs = { beer: buildRig(buildBeer), wrench: buildRig(buildWrench) };
  for (const r of Object.values(rigs)) camera.add(r);

  let out = false;          // the arm is wanted
  let held = 'beer';        // the rig currently in hand (raised or on its way)
  let t = 0;                // 0 holstered .. 1 raised
  let bobPhase = 0, bobAmt = 0;
  const sway = new THREE.Vector2(), lastLook = new THREE.Vector2(NaN, NaN);
  const ease = x => x * x * (3 - 2 * x);

  function update(dt, { inGarage, speed, yaw, pitch, light }) {
    const want = inGarage ? 'wrench' : 'beer';
    // with the arm away, silently switch to whatever fits the room
    if (!out && t === 0) held = want;
    const raising = out && held === want;
    t = Math.min(1, Math.max(0, t + (raising ? dt : -dt) / RAISE_TIME));
    if (t === 0 && held !== want) held = want;   // holstered: swap and draw the other one

    // walk bob and look sway
    bobAmt += ((speed > 0.3 ? Math.min(speed / 3.6, 1) : 0) - bobAmt) * (1 - Math.exp(-dt * 8));
    bobPhase += dt * (4 + speed * 2.2);
    if (!Number.isNaN(lastLook.x)) {
      let dyaw = yaw - lastLook.x;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      sway.x += THREE.MathUtils.clamp(dyaw, -0.2, 0.2) * 0.6;
      sway.y += THREE.MathUtils.clamp(pitch - lastLook.y, -0.2, 0.2) * 0.6;
    }
    lastLook.set(yaw, pitch);
    sway.multiplyScalar(Math.exp(-dt * 10));

    const e = ease(t);
    for (const [name, rig] of Object.entries(rigs)) {
      rig.visible = name === held && t > 0;
      if (!rig.visible) continue;
      rig.position.lerpVectors(DOWN_POS, UP_POS, e);
      rig.position.x += Math.cos(bobPhase) * 0.008 * bobAmt + sway.x * 0.05;
      rig.position.y += -Math.abs(Math.sin(bobPhase)) * 0.01 * bobAmt + Math.sin(performance.now() / 900) * 0.002 - sway.y * 0.05;
      rig.rotation.set(
        THREE.MathUtils.lerp(DOWN_ROT.x, UP_ROT.x, e) + sway.y * 0.4,
        THREE.MathUtils.lerp(DOWN_ROT.y, UP_ROT.y, e) + sway.x * 0.5,
        THREE.MathUtils.lerp(DOWN_ROT.z, UP_ROT.z, e) + Math.cos(bobPhase) * 0.015 * bobAmt);
    }

    // follow the house lighting roughly: sky light + time-of-day brightness
    if (light) {
      scene.environment = light.env;
      scene.environmentIntensity = light.envIntensity * 1.5;
      hemi.intensity = 0.25 + light.hemi * 0.9;
      key.intensity = 0.4 + light.sun * 0.4;
    }
  }

  // Narrow (portrait) screens: a plain 55° vertical FOV would crop the arm off the right
  // edge. Below FIT_ASPECT, project as if the screen were FIT_ASPECT wide (the arm keeps
  // its place across the width), then shrink the image vertically by aspect / FIT_ASPECT
  // toward the bottom edge, so it keeps its proportions and sits bottom-right.
  // Wider screens (every desktop window) are untouched.
  function resize() {
    const a = innerWidth / innerHeight;
    camera.aspect = Math.max(a, FIT_ASPECT);
    camera.updateProjectionMatrix();
    if (a < FIT_ASPECT) {
      const k = a / FIT_ASPECT;
      camera.projectionMatrix.premultiply(new THREE.Matrix4().set(
        1, 0, 0, 0,
        0, k, 0, k - 1,
        0, 0, 1, 0,
        0, 0, 0, 1));
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  }
  resize();

  return {
    scene, camera, update,
    toggle() { out = !out; },
    get visible() { return t > 0; },
    get out() { return out; },
    get held() { return held; },
    resize,
  };
}
