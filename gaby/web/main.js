// First-person walkthrough of out/house.glb (built by blender/build_house.py).
// Coordinates: glTF is Y-up. Blender (X, Y, Z) -> three (X, Z, -Y): the street
// facade is at z = 0 and the garden facade at z = -10.8; x = 0 is the inner face
// of the left party wall.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createViewmodel } from './viewmodel.js?v=b7cd90d';
import { createParty } from './party.js?v=b7cd90d';
import { createTouch } from './touch.js?v=b7cd90d';

// phones and tablets (or ?touch): on-screen sticks and buttons, lighter rendering
const TOUCH = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');

const MODEL = '../out/house.glb';
const ROOMS = '../out/rooms.json';

const EYE = 1.65;        // eye height above the floor (m)
const RADIUS = 0.25;     // body radius; narrowest door opening is 0.81
const STEP = 0.4;        // highest step you can walk up (stair rise is 0.193)
const WALK = 1.6, RUN = 3.6, FLY = 4.0, GRAVITY = 9.81;
const JUMP = 3.6;          // take-off speed (m/s): about 0.65 m high
const RAY_HEIGHTS = [0.45, 1.0, 1.6];

// ------------------------------------------------------------------ renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const PIXEL_RATIO = Math.min(devicePixelRatio, TOUCH ? 1 : 1.5);   // post effects are per pixel: cap for speed
renderer.setPixelRatio(PIXEL_RATIO);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// the scene is static, so the sun's shadow map is only redrawn when something changes
// (time of day, a door moving, a design variant, the cutaway): call shadowsDirty()
renderer.shadowMap.autoUpdate = false;
const shadowsDirty = () => { renderer.shadowMap.needsUpdate = true; };
renderer.toneMapping = THREE.NeutralToneMapping;   // Khronos PBR Neutral: true base colours, soft highlights
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb9d3e6, 40, 140);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

// ------------------------------------------------------------------ light / atmosphere
// A physical sky draws the background and, prefiltered, lights the scene (image-based light).
// Screen-space ambient occlusion darkens corners, skirting lines and under furniture; the
// shadowed sun makes the window pools. Three presets: T cycles day / golden hour / night,
// L toggles the lamps (the glTF point lights + glowing shades), G toggles post effects.
const sky = new Sky();
sky.scale.setScalar(250);
sky.userData.sky = true;          // applyCutaway leaves sky objects alone
scene.add(sky);

// night: a dark gradient dome, stars and a moon where the (moon)light comes from
const night = new THREE.Group();
night.visible = false;
scene.add(night);
const nightDome = new THREE.Mesh(new THREE.SphereGeometry(240, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { zenith: { value: new THREE.Color(0x02040a) }, horizon: { value: new THREE.Color(0x14203a) } },
  vertexShader: `varying vec3 vDir;
    void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; varying vec3 vDir;
    void main() { float h = clamp(vDir.y, 0.0, 1.0);
      gl_FragColor = vec4(mix(horizon, zenith, pow(h, 0.45)), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
nightDome.renderOrder = -2;
const starPos = [], starCol = [];
for (let i = 0; i < 2500; i++) {
  const y = Math.pow(Math.random(), 0.7) * 0.98 + 0.02;      // above the horizon, thinning upwards
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
  starPos.push(Math.cos(a) * r * 220, y * 220, Math.sin(a) * r * 220);
  const b = 0.35 + Math.pow(Math.random(), 3) * 1.6, warm = Math.random();
  starCol.push(b * (0.85 + 0.15 * warm), b * 0.92, b * (1.05 - 0.15 * warm));
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
starGeo.setAttribute('color', new THREE.Float32BufferAttribute(starCol, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
  size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true }));
stars.renderOrder = -1;
const moon = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf2eedd).multiplyScalar(2.2), fog: false, toneMapped: false }));
night.add(nightDome, stars, moon);
night.traverse(o => { o.userData.sky = true; });
const envSky = new Sky();                 // a second sky inside the cube camera's range
envSky.scale.setScalar(50);
envSky.material = sky.material;
const envScene = new THREE.Scene();
envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

// ground colour = warm light bounced up from floors and walls; keeps ceilings from going cold grey
const hemi = new THREE.HemisphereLight(0xeef2f5, 0xd9c7ad, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 3);
const SUN_TARGET = new THREE.Vector3(2.8, 0, -5.4);
sun.target.position.copy(SUN_TARGET);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(TOUCH ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 80 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.025;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
// a faint fill that travels with you, so deep interior corners never go fully black
const headlamp = new THREE.PointLight(0xfff4e5, 0.6, 7, 2);
camera.add(headlamp);

// azimuth: 0 = from the street (+z), 90 = from the right (+x); elevation above the horizon (deg)
const TIMES = {
  day: { az: -60, el: 40, sunColor: 0xfff3e2, sun: 3.2, hemi: 0.6, env: 0.3, exposure: 0.9,
         sky: { turbidity: 3, rayleigh: 1.2, mie: 0.004, g: 0.8 }, fog: 0xc4d8e8, lamps: false, head: 0.5 },
  golden: { az: 150, el: 9, sunColor: 0xffb067, sun: 3.0, hemi: 0.4, env: 0.2, exposure: 0.85,
            sky: { turbidity: 6, rayleigh: 2.5, mie: 0.006, g: 0.85 }, fog: 0xe2b996, lamps: true, head: 0.5 },
  night: { az: 60, el: 35, sunColor: 0x9db4ff, sun: 0.25, hemi: 0.06, env: 0.08, exposure: 1.0,
           sky: null, bg: 0x0b1422, fog: 0x0b1422, lamps: true, head: 0.35 },
};
const TIME_ORDER = ['day', 'golden', 'night'];
const LAMP_SCALE = { day: 0.0015, golden: 0.0015, night: 0.0025 };   // glTF W -> candela, see load
let timeName = 'day', lampsOn = false, postOn = true;
const lamps = [];               // { light, base, pos } - the glTF lights, kept hidden
const LAMP_POOL = 8;            // only the nearest lamps really shine (see updateLampPool)
const glowMats = new Map();     // emissive material -> base emissiveIntensity
const _sunDir = new THREE.Vector3();

function applyTime(name = timeName) {
  timeName = name;
  const t = TIMES[name];
  const az = THREE.MathUtils.degToRad(t.az), el = THREE.MathUtils.degToRad(t.el);
  _sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  sun.position.copy(SUN_TARGET).addScaledVector(_sunDir, 40);
  sun.color.set(t.sunColor);
  sun.intensity = t.sun;
  hemi.intensity = t.hemi;
  headlamp.intensity = t.head;
  renderer.toneMappingExposure = t.exposure;
  scene.fog.color.set(t.fog);

  if (t.sky) {
    const u = sky.material.uniforms;
    u.turbidity.value = t.sky.turbidity;
    u.rayleigh.value = t.sky.rayleigh;
    u.mieCoefficient.value = t.sky.mie;
    u.mieDirectionalG.value = t.sky.g;
    u.sunPosition.value.copy(_sunDir);
    sky.visible = true;
    scene.background = null;
    envScene.background = null;
    envSky.visible = true;
    night.visible = false;
  } else {
    night.visible = true;
    sky.visible = false;
    scene.background = null;
    moon.position.copy(_sunDir).multiplyScalar(200);   // night's 'sun' is the moonlight
    envScene.background = new THREE.Color(t.bg).multiplyScalar(1.6);
    envSky.visible = false;
  }
  shadowsDirty();
  envRT?.dispose();
  envRT = pmrem.fromScene(envScene, 0, 0.1, 100);
  scene.environment = envRT.texture;
  scene.environmentIntensity = t.env;
  setLamps(t.lamps);
}

function setLamps(on) {
  lampsOn = on;
  for (const [m, base] of glowMats) m.emissiveIntensity = on ? base : base * 0.04;
  updateLampPool();
}

// Every point light costs every pixel, and changing how many lights are visible recompiles
// every material. So the glTF lamps stay hidden, and a fixed pool of LAMP_POOL lights is
// moved onto the lamps nearest to you (lamps on other floors count as further away).
// Off = intensity 0, so the light count never changes.
const lampPool = [];
for (let i = 0; i < LAMP_POOL; i++) {
  const l = new THREE.PointLight(0xffefda, 0, 7, 2);
  lampPool.push(l);
  scene.add(l);
}
const _lampOrder = [];
function updateLampPool() {
  _lampOrder.length = 0;
  if (lampsOn) {
    for (const l of lamps) {
      if (l.light.userData.varOff) continue;
      const dx = l.pos.x - camera.position.x, dz = l.pos.z - camera.position.z;
      const dy = (l.pos.y - camera.position.y) * 3;
      l.d2 = dx * dx + dy * dy + dz * dz;
      _lampOrder.push(l);
    }
    _lampOrder.sort((a, b) => a.d2 - b.d2);
  }
  const k = LAMP_SCALE[timeName];
  lampPool.forEach((p, i) => {
    const l = _lampOrder[i];
    if (!l) { p.intensity = 0; return; }
    p.position.copy(l.pos);
    p.color.copy(l.light.color);
    p.distance = l.light.distance;
    p.intensity = l.base * k;
  });
}

// post: MSAA render -> ambient occlusion -> bloom (lamps, sun glints) -> tone map + sRGB
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, {
  type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(PIXEL_RATIO);
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const ao = new GTAOPass(scene, camera, innerWidth, innerHeight);
ao.updateGtaoMaterial({ radius: 0.8, distanceExponent: 1.2, thickness: 1.2, scale: 1.6, samples: 16 });
ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
ao.blendIntensity = 1.0;
// glass must not occlude: hide it (and the sky box) from the AO depth/normal pass
const aoHide = ao.overrideVisibility.bind(ao);
ao.overrideVisibility = function () {
  aoHide();
  this.scene.traverse(o => { if (o.userData.glass || o.userData.sky) o.visible = false; });
};
composer.addPass(ao);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.28, 0.55, 1.6);
composer.addPass(bloom);
// first-person arm (B): its own scene, drawn over the house with depth cleared so it never clips walls
const vm = createViewmodel();
const vmPass = new RenderPass(vm.scene, vm.camera);
vmPass.clear = false;
vmPass.clearDepth = true;
composer.addPass(vmPass);
composer.addPass(new OutputPass());

applyTime('day');

// ground: grass, driveways and street in front of the terrace
// a speckled tile (blotches + grain) so large flat areas don't read as plastic
function noiseTexture(amount, blotch) {
  const n = 256, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 160; i++) {          // soft blotches, wrapped so the tile is seamless
    const x = Math.random() * n, y = Math.random() * n, r = 8 + Math.random() * 36;
    const v = Math.round(255 * (1 - blotch * Math.random()));
    for (const [ox, oy] of [[0, 0], [n, 0], [-n, 0], [0, n], [0, -n]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
      gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr;
      g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
  const img = g.getImageData(0, 0, n, n);
  for (let i = 0; i < img.data.length; i += 4) {
    const k = 1 - amount * Math.random();
    img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const TEX = { grass: noiseTexture(0.35, 0.5), stone: noiseTexture(0.18, 0.25), asphalt: noiseTexture(0.3, 0.2) };

function slab(w, d, color, x, z, y = 0, tex = null, tile = 2) {
  let map = null;
  if (tex) { map = TEX[tex].clone(); map.repeat.set(w / tile, d / tile); map.needsUpdate = true; }
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), new THREE.MeshStandardMaterial({ color, map, roughness: 0.95 }));
  m.position.set(x, y - 0.05, z);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
const ground = [
  slab(200, 200, 0x7a9a55, 2.8, -40, -0.06, 'grass', 3),    // grass (lowest, so street and gardens show)
  slab(60, 6.0, 0xa8a095, 2.8, 3.0, 0, 'stone', 0.6),        // driveways (brick pavers)
  slab(60, 7.0, 0x8d8a86, 2.8, 9.5, -0.04, 'stone', 1.2),    // street (also paved)
  slab(60, 8.0, 0x8aa863, 2.8, -14.8, -0.01, 'grass', 3),    // gardens
];

// ------------------------------------------------------------------ state
const controls = new PointerLockControls(camera, document.body);
const feet = new THREE.Vector3();
const vel = new THREE.Vector3();
let grounded = false;
const keys = new Set();
let fly = false, cutaway = false, eyeY = 0;
const collidables = [];
const solids = [];          // every collidable; collidables = these minus switched-off designs
const doors = [];           // { pivot, open, t, kind }
const party = createParty(scene, () => collidables, () => rooms);   // U: a party all over the house
let rooms = null;

const hud = document.querySelector('#hud');
const hint = document.querySelector('#hint');
const blocker = document.querySelector('#blocker');
const status = document.querySelector('#status');

const SPAWNS = {
  1: { b: [2.8, -9.0, 0], yaw: 0, label: 'street' },
  2: { b: [4.1, 7.4, 0], yaw: 0.75, label: 'kitchen' },   // clear of the island in every kitchen design
  3: { b: [3.0, 3.5, 2.7], yaw: Math.PI, label: 'living room' },   // clear floor in every living room design
  4: { b: [3.2, 5.0, 5.4], yaw: Math.PI, label: 'top floor' },
  5: { b: [2.8, 2.0, 8.05], yaw: 0, label: 'roof' },
  6: { b: [4.1, 11.6, 0], yaw: 0.45, label: 'patio' },   // out of the garden doors, clear in every design
};
function teleport(n) {
  const s = SPAWNS[n];
  feet.set(s.b[0], s.b[2], -s.b[1]);
  vel.set(0, 0, 0);
  eyeY = feet.y + EYE;
  camera.rotation.set(0, s.yaw, 0);
}

// ------------------------------------------------------------------ load
const loader = new GLTFLoader();
Promise.all([
  loader.loadAsync(MODEL),
  fetch(ROOMS).then(r => (r.ok ? r.json() : null)).catch(() => null),
]).then(([gltf, roomData]) => {
  rooms = roomData;
  const house = gltf.scene;
  house.traverse(o => {
    if (!o.isMesh) return;
    // glass = a transparent material, or a door pane (<leaf>_glass). Materials are shared by
    // name across the whole house, so only ever touch the transparent ones: a furniture
    // piece with "glass" in its name (the drinks cabinet) must not make black_metal, brass
    // or oak lose depthWrite everywhere (that made every lamp, table and cabinet see-through)
    const mats = [].concat(o.material);
    const glass = mats.some(m => m.transparent) || /_glass(_\d+)?$/.test(o.name);
    if (glass) {
      o.userData.glass = true;
      for (const m of mats) {
        if (!m.transparent) continue;
        m.depthWrite = false;
        m.envMapIntensity = 1.5;
        if (!/frosted/.test(m.name)) m.roughness = 0.05;
        // clear glass: Blender's pale-blue base at 20-35% opacity lays a lit grey film over
        // everything behind it (desaturated, "black and white"). Real glass has almost no
        // diffuse colour: a near-black tint at low opacity lets the colours through and
        // leaves the env reflections to show the pane
        if (/glass|acrylic/.test(m.name) && !/frosted/.test(m.name) && m.opacity <= 0.4) {
          m.color.setRGB(0.02, 0.035, 0.04);
          m.opacity = 0.15;
        }
      }
    }
    for (const m of mats) m.side = THREE.DoubleSide;   // walls are cut open in places; also lets rays hit from inside
    o.castShadow = !glass;
    o.receiveShadow = true;
  });
  // lamps exported from Blender arrive in physical units (W -> candela); this scene's
  // other lights are artistic, so setLamps scales them per time of day (LAMP_SCALE)
  house.traverse(o => {
    if (o.isLight) {
      o.updateWorldMatrix(true, false);
      lamps.push({ light: o, base: o.intensity, pos: o.getWorldPosition(new THREE.Vector3()), d2: 0 });
      o.distance = 7;
      o.castShadow = false;
      o.visible = false;   // the pool lights stand in for it
    }
    const m = o.isMesh && o.material;
    if (m && m.emissive && m.emissive.getHex() !== 0 && !glowMats.has(m)) glowMats.set(m, m.emissiveIntensity);
  });
  setLamps(TIMES[timeName].lamps);
  scene.add(house);

  // neighbours: the same type-A shell either side, so the street reads as a terrace
  for (const dx of [-6, 6, -12, 12]) {
    const n = house.clone(true);
    n.position.x = dx;
    n.userData.neighbour = true;
    // the neighbours get our shell, not our furniture, finishes or lamps (and doors in their default style)
    const mine = [];
    n.traverse(o => (/^(Furn|Fin)_/.test(o.name) ||
      (o.userData.doorstyle && Number(o.userData.doorstyle.split(':')[1]) !== (o.userData.doorstyle_default ?? 0))) && mine.push(o));
    mine.forEach(o => o.removeFromParent());
    scene.add(n);
    n.updateMatrixWorld(true);
  }
  house.updateMatrixWorld(true);

  // doors you can open: the front door swings in, the garden doors swing out (a pair, both
  // at once), the kitchen and pantry doors swing into the kitchen, the garage door rolls up.
  // <wall>_door<i> hinges at its low-x edge, <wall>_doorR<i> at its high-x edge;
  // <name>_glass (pane) and <name>_handle move with it, and so do the <name>_s<k>* parts of
  // a door with styles (see DOOR_STYLES in house_params; right-click cycles them).
  const leaves = new Map();
  for (const o of [...house.children]) {
    const m = o.isMesh && o.name.match(/^(.*)_(door(R?)|garage)(\d+)(_s\d+)?(_glass|_handle)?$/);
    if (!m) continue;
    const key = o.name.replace(/(_s\d+)?(_glass|_handle)?$/, '');
    if (!leaves.has(key)) leaves.set(key, { wall: m[1], kind: m[2] === 'garage' ? 'roll' : 'swing', right: m[3] === 'R', meshes: [] });
    leaves.get(key).meshes.push(o);
  }
  // interior leaves carry door_along / door_into / door_label (glTF extras, set in
  // build_house.interior_door): the hinge edge runs across a wall along x or along y, and
  // the leaf swings toward door_into (a plan direction; default +y, into the house/kitchen)
  const DOOR_SWING = { GF_core_rear_doorR1: 80 };   // degrees; the pantry door stops on the kitchen radiator
  const INTO = { '+x': [1, 0], '-x': [-1, 0], '+y': [0, -1], '-y': [0, 1] };   // plan -> three (x, z)
  for (const [key, l] of leaves) {
    const box = new THREE.Box3();
    l.meshes.forEach(o => box.expandByObject(o));
    const ud = l.meshes.find(o => o.userData.door_into)?.userData ?? {};
    const pivot = new THREE.Group();
    const mid = box.getCenter(new THREE.Vector3());
    if (ud.door_along === 'y') pivot.position.set(mid.x, box.min.y, l.right ? box.min.z : box.max.z);   // plan high y = three low z
    else pivot.position.set(l.right ? box.max.x : box.min.x, box.min.y, mid.z);
    // +rotation.y turns (x, z) toward (z, -x): pick the sign that sends the leaf toward door_into
    const [nx, nz] = INTO[ud.door_into ?? '+y'];
    const sign = ((mid.z - pivot.position.z) * nx - (mid.x - pivot.position.x) * nz) >= 0 ? 1 : -1;
    house.add(pivot);
    l.meshes.forEach(o => pivot.attach(o));
    const label = ud.door_label ?? (l.kind === 'roll' ? 'garage door' : /rear/.test(l.wall) ? 'garden doors' : 'front door');
    doors.push({ key, pivot, kind: l.kind, wall: l.wall, sign, label, open: false, t: 0, box, swing: (DOOR_SWING[key] ?? 90) * Math.PI / 180,
                 height: box.max.y - box.min.y, center: mid });
  }
  // door styles: nodes tagged doorstyle "<leaf>:<k>" (lining, leaf, glass, handle of style k)
  house.traverse(o => {
    const v = o.userData.doorstyle;
    if (!v) return;
    const [leaf, k] = v.split(':');
    const st = (doorStyles[leaf] ??= { names: [], nodes: [], def: o.userData.doorstyle_default ?? 0 });
    st.names[Number(k)] = o.userData.doorstyle_name ?? `Style ${Number(k) + 1}`;
    st.nodes.push({ node: o, k: Number(k) });
  });
  // aiming: every mesh that moves with a leaf maps to its door; the handles (or, for doors
  // without one, the leaf itself) glow while the crosshair is on the door
  for (const d of doors) {
    const parts = [];
    d.pivot.traverse(o => { if (o.isMesh) { doorOfMesh.set(o, d); parts.push(o); } });
    const handles = parts.filter(o => /_handle$/.test(o.name));
    d.handleGlow = handles.length > 0;
    d.glowParts = handles.length ? handles : parts.filter(o => !/_glass$|garage_door_panel/.test(o.name));
  }
  for (const [leaf, st] of Object.entries(doorStyles)) {
    const d = doors.find(x => x.key === leaf);
    if (d) d.styles = leaf;
    setDoorStyle(leaf, Number(localStorage.getItem(`doorstyle:${leaf}`) ?? st.def), false);
  }
  // the insulation boards on the inside of the garage door go up with it
  const roll = doors.find(d => d.kind === 'roll' && /front/.test(d.wall));
  if (roll) [...house.children].filter(o => /garage_door_panel/.test(o.name)).forEach(o => roll.pivot.attach(o));
  house.traverse(o => o.isMesh && solids.push(o));
  // collider-only walls (the vide railing): rays still hit them (three ignores visibility)
  scene.traverse(o => { for (let p = o; p; p = p.parent) if (p.userData.collider) { o.userData.collider = true; o.visible = false; break; } });
  solids.push(...ground);
  for (const n of scene.children) if (n !== house && n.userData.neighbour) n.traverse(o => o.isMesh && solids.push(o));

  // design variants: nodes tagged variant "<group>:<i>" in the glTF extras (see
  // interior_params.VARIANTS); Shift+1, 2, ... picks the design of the room you are in
  house.traverse(o => {
    const v = o.userData.variant;
    if (!v) return;
    const [g, i] = v.split(':');
    (variantNodes[g] ??= []).push({ node: o, idx: Number(i) });
  });
  for (const g of Object.keys(variantNodes)) setVariant(g, Number(localStorage.getItem(`design:${g}`) ?? 0), false);
  refreshCollidables();

  teleport(1);
  shadowsDirty();
  status.textContent = TOUCH ? '' : 'Click to start';
}).catch(err => {
  status.textContent = `Could not load ${MODEL}. Build it first: blender -b -P blender/build_house.py`;
  console.error(err);
});

// ------------------------------------------------------------------ door styles
const doorStyles = {};      // leaf name -> { names, nodes: [{ node, k }], def, idx }

function setDoorStyle(leaf, k, refresh = true) {
  const st = doorStyles[leaf];
  if (!st) return;
  if (!(k >= 0 && k < st.names.length)) k = st.def;
  st.idx = k;
  localStorage.setItem(`doorstyle:${leaf}`, k);
  for (const { node, k: i } of st.nodes) node.traverse(o => (o.userData.styleOff = i !== k));
  shadowsDirty();
  if (refresh) { refreshCollidables(); hudTimer = 0; }
}

// right-click: the next style of the door you are looking at
function cycleDoorStyle() {
  ray.set(camera.getWorldPosition(new THREE.Vector3()), camera.getWorldDirection(new THREE.Vector3()));
  ray.far = 4;
  let leaf = null;
  for (let o = ray.intersectObjects(collidables, false)[0]?.object; o && !leaf; o = o.parent)
    leaf = o.userData.doorstyle?.split(':')[0] ?? null;
  ray.far = Infinity;
  leaf ??= aimed?.styles ?? null;
  const st = doorStyles[leaf];
  if (st) setDoorStyle(leaf, (st.idx + 1) % st.names.length);
}

// ------------------------------------------------------------------ design variants
const variantNodes = {};    // group -> [{ node, idx }]
const design = {};          // group -> chosen index

function refreshCollidables() {
  collidables.length = 0;
  for (const o of solids) if (!o.userData.varOff && !o.userData.styleOff) collidables.push(o);
}

function setVariant(group, idx, refresh = true) {
  const names = rooms?.variants?.[group]?.names ?? [];
  if (!variantNodes[group]) return;
  if (idx < 0 || (names.length && idx >= names.length)) {
    if (design[group] !== undefined) return;
    idx = 0;   // first load with a stale saved choice
  }
  design[group] = idx;
  localStorage.setItem(`design:${group}`, idx);
  for (const { node, idx: i } of variantNodes[group]) {
    const off = i !== idx;
    node.traverse(o => { o.userData.varOff = off; if (!o.isMesh && !o.isLight) o.visible = !off; });
  }
  setLamps(lampsOn);
  shadowsDirty();
  if (refresh) { refreshCollidables(); hudTimer = 0; }
}

// the variant group whose rooms you are standing in (or the only one there is)
function variantGroupHere() {
  const gs = Object.keys(rooms?.variants ?? {}).filter(g => variantNodes[g]);
  const r = currentRoom();
  return gs.find(g => r && rooms.variants[g].rooms.includes(r.id)) ?? (gs.length === 1 ? gs[0] : null);
}

// ------------------------------------------------------------------ input
// desktop: pointer lock (mouse look); touch: a tap outside the menu starts, ☰ pauses
let touchPlaying = false;
const playing = () => (TOUCH ? touchPlaying : controls.isLocked);
if (!TOUCH) blocker.addEventListener('click', () => controls.lock());
controls.addEventListener('lock', () => (blocker.style.display = 'none'));
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousedown', e => { if (e.button === 2 && controls.isLocked) cycleDoorStyle(); });
controls.addEventListener('unlock', () => (blocker.style.display = 'flex'));

// one key press, from the keyboard or a touch button (key = e.key, for the teleport digits)
function pressKey(code, key = '', shiftKey = false) {
  keys.add(code);
  const digit = code.match(/^Digit([0-9])$/);
  if (digit && shiftKey) {
    const g = variantGroupHere();
    if (g) setVariant(g, (Number(digit[1]) + 9) % 10);   // 0 = the tenth
  } else if (SPAWNS[key]) teleport(Number(key));
  if (code === 'KeyF') { fly = !fly; vel.set(0, 0, 0); }
  if (code === 'Space' && !fly && grounded) { vel.y = JUMP; grounded = false; }
  if (code === 'KeyE') toggleAimedDoor();
  if (code === 'KeyX') cutaway = !cutaway;
  if (code === 'KeyT') applyTime(TIME_ORDER[(TIME_ORDER.indexOf(timeName) + 1) % TIME_ORDER.length]);
  if (code === 'KeyL') setLamps(!lampsOn);
  if (code === 'KeyG') postOn = !postOn;
  if (code === 'KeyB') vm.toggle();
  if (code === 'KeyU') party.toggle(feet, JSON.stringify(design));
}
addEventListener('keydown', e => {
  if (e.repeat) { keys.add(e.code); return; }
  pressKey(e.code, e.key, e.shiftKey);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const touch = TOUCH ? createTouch({
  spawns: SPAWNS,
  press: pressKey,
  release: code => keys.delete(code),
  resume() { touchPlaying = true; blocker.style.display = 'none'; document.body.classList.remove('paused'); },
  pause() { touchPlaying = false; keys.clear(); touch.reset(); blocker.style.display = 'flex'; document.body.classList.add('paused'); },
  door: () => toggleAimedDoor(),
  style: () => cycleDoorStyle(),
  design(i) { const g = variantGroupHere(); if (g) setVariant(g, i); },
  state: () => ({ time: timeName, lamps: lampsOn, post: postOn, cutaway, fly, beer: vm.visible, party: party.on }),
}) : null;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  vm.resize();
});

// ------------------------------------------------------------------ doors: aim + highlight
// the door under the crosshair (first thing the view ray hits, within reach) is the one E
// opens and right-click restyles; its handle glows white while you look at it
const REACH = 2.6;          // m from the eye
const doorOfMesh = new Map();   // mesh -> door (leaf, glass, handle, all styles)
let aimed = null;           // door under the crosshair
let glowing = null;         // door whose parts wear the glow material
let glowT = 0;

function doorAt(o) {
  for (; o; o = o.parent) {
    const d = doorOfMesh.get(o);
    if (d) return d;
    const leaf = o.userData.doorstyle?.split(':')[0];   // a styled lining counts as its door
    if (leaf) return doors.find(x => x.key === leaf) ?? null;
  }
  return null;
}
function aimedDoor() {
  ray.set(camera.getWorldPosition(new THREE.Vector3()), camera.getWorldDirection(new THREE.Vector3()));
  ray.far = REACH;
  const hit = ray.intersectObjects(collidables, false).find(h => h.object.visible || h.object.userData.collider);
  ray.far = Infinity;
  return hit ? doorAt(hit.object) : null;
}
function setGlow(d) {
  if (glowing === d) return;
  if (glowing) for (const o of glowing.glowParts) if (o.userData.baseMat) o.material = o.userData.baseMat;
  glowing = d;
  if (!d) return;
  for (const o of d.glowParts) {
    if (!o.userData.glowMat) {
      o.userData.baseMat = o.material;
      const m = o.material.clone();
      if (m.emissive) m.emissive.set(0xffffff);
      o.userData.glowMat = m;
    }
    o.material = o.userData.glowMat;
  }
}
function updateAim(dt) {
  aimed = playing() ? aimedDoor() : null;
  setGlow(aimed);
  if (!glowing) return;
  // a soft pulse; handles glow past the bloom threshold, a whole leaf only brightens a little
  glowT += dt;
  const k = 0.75 + 0.25 * Math.sin(glowT * 5);
  for (const o of glowing.glowParts) o.material.emissiveIntensity = (glowing.handleGlow ? 3 : 0.3) * k;
}

function toggleAimedDoor() {
  const d = aimed ?? aimedDoor();
  if (!d) return;
  const open = !d.open;
  // both leaves of a pair: same wall, leaves touching (not just any door in that wall)
  for (const o of doors) if (o === d || (o.wall === d.wall && o.kind === d.kind && o.box.clone().expandByScalar(0.05).intersectsBox(d.box))) o.open = open;
}

// ------------------------------------------------------------------ physics
const ray = new THREE.Raycaster();
const tmp = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

// distance you can move along unit vector `dir` before touching a wall (<= want)
function clearance(dir, want) {
  const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(RADIUS * 0.8);
  let allowed = want;
  for (const h of RAY_HEIGHTS) {
    for (const s of [-1, 0, 1]) {
      tmp.set(feet.x + side.x * s, feet.y + h, feet.z + side.z * s);
      ray.set(tmp, dir);
      ray.far = want + RADIUS;
      const hit = ray.intersectObjects(collidables, false)[0];
      if (hit) allowed = Math.min(allowed, Math.max(0, hit.distance - RADIUS));
    }
  }
  return allowed;
}

// is there room for your body between the step-up height and the top of your head?
const UP = new THREE.Vector3(0, 1, 0);
function headroom() {
  ray.set(tmp.set(feet.x, feet.y + STEP + 0.01, feet.z), UP);
  ray.far = EYE + 0.12 - STEP;
  return ray.intersectObjects(collidables, false).length === 0;
}

function bumpsHead(rise) {
  ray.set(tmp.set(feet.x, feet.y + EYE, feet.z), UP);
  ray.far = rise + 0.12;
  return ray.intersectObjects(collidables, false).length > 0;
}

function groundBelow() {
  ray.set(tmp.set(feet.x, feet.y + STEP, feet.z), DOWN);
  ray.far = STEP + 50;
  const hit = ray.intersectObjects(collidables, false)[0];
  return hit ? hit.point.y : -Infinity;
}

function update(dt) {
  // turning with arrow keys works without pointer lock too
  if (keys.has('ArrowLeft')) camera.rotation.y += 1.8 * dt;
  if (keys.has('ArrowRight')) camera.rotation.y -= 1.8 * dt;

  if (touch) {
    const [dyaw, dpitch] = touch.takeLook();
    camera.rotation.y += dyaw;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x + dpitch, -1.45, 1.45);
  }

  const fwd = new THREE.Vector3(-Math.sin(camera.rotation.y), 0, -Math.cos(camera.rotation.y));
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const move = new THREE.Vector3();
  if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
  if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (move.lengthSq()) move.normalize();
  const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');   // run by default, Shift walks
  const speed = fly ? FLY * (shift ? 1 : 2.5) : (shift ? WALK : RUN);
  // the touch stick: its tilt sets the speed (a little = walk, all the way = run)
  if (touch && !move.lengthSq() && (touch.stick.x || touch.stick.y)) {
    move.addScaledVector(fwd, touch.stick.y).addScaledVector(right, touch.stick.x);
    if (move.length() > 1) move.normalize();
  }
  move.multiplyScalar(speed * dt);

  if (fly) {
    feet.add(move);
    if (keys.has('Space')) feet.y += FLY * dt;
    if (keys.has('KeyC') || keys.has('ControlLeft')) feet.y -= FLY * dt;
    eyeY = feet.y + EYE;
  } else {
    // move per axis so you slide along walls instead of sticking
    for (const axis of ['x', 'z']) {
      const d = move[axis];
      if (!d) continue;
      const dir = new THREE.Vector3(axis === 'x' ? Math.sign(d) : 0, 0, axis === 'z' ? Math.sign(d) : 0);
      const prev = feet[axis];
      feet[axis] += Math.sign(d) * clearance(dir, Math.abs(d));
      if (!headroom()) feet[axis] = prev;   // thin stair treads overhead: you'd bump your head
    }
    const g = groundBelow();
    grounded = feet.y - g < 0.02 && vel.y <= 0;
    if (grounded) {   // standing, or stepping up a stair
      feet.y = g;
      vel.y = 0;
    } else {
      if (vel.y > 0 && bumpsHead(vel.y * dt)) vel.y = 0;   // jumped into the ceiling
      vel.y -= GRAVITY * dt;
      feet.y = Math.max(g, feet.y + vel.y * dt);
      if (feet.y === g) vel.y = 0;
    }
    if (feet.y < -20) teleport(1);
    eyeY += (feet.y + EYE - eyeY) * (1 - Math.exp(-dt * 14));   // smooth the stair steps
  }
  camera.position.set(feet.x, eyeY, feet.z);

  // doors
  for (const d of doors) {
    const goal = d.open ? 1 : 0;
    if (Math.abs(goal - d.t) > 1e-4) shadowsDirty();
    d.t += (goal - d.t) * (1 - Math.exp(-dt * 5));
    if (d.kind === 'swing') d.pivot.rotation.y = d.sign * d.t * d.swing;
    else d.pivot.position.y = d.t * (d.height - 0.25);
  }
}

// ------------------------------------------------------------------ HUD
function levelHere() {
  return feet.y > 7.9 ? 3 : feet.y > 5.2 ? 2 : feet.y > 2.5 ? 1 : 0;
}
function currentRoom() {
  if (!rooms) return null;
  const bx = feet.x, by = -feet.z, level = levelHere();
  const inR = r => bx >= r[0] && bx <= r[1] && by >= r[2] && by <= r[3];
  return rooms.rooms.find(r => r.level === level && r.add.some(inR) && !r.sub.some(inR)) ?? null;
}

function whereAmI() {
  if (!rooms) return ['', ''];
  const bx = feet.x, by = -feet.z;
  const level = levelHere();
  const room = currentRoom();
  const levelName = ['ground floor', 'first floor', 'second floor', 'roof'][level];
  const [fx0, fx1, fy0, fy1] = rooms.footprint;
  const inside = bx > fx0 && bx < fx1 && by > fy0 && by < fy1;
  if (room) {
    const drw = room.area_drawing_m2 ? ` (drawing ${room.area_drawing_m2})` : '';
    return [room.en || room.name, `${room.id} · ${levelName} · ${room.area_m2} m²${drw}`];
  }
  if (level === 3 && inside) return ['Roof', `+${feet.y.toFixed(2)} m`];
  return [inside ? (level === 0 && by < 0.85 ? 'Porch' : 'Stairs / hall') : 'Outside', levelName];
}

let hudTimer = 0;
function updateHud(dt) {
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.15;
  const [a, b] = whereAmI();
  const pos = `x ${(feet.x * 1000).toFixed(0)} · y ${(-feet.z * 1000).toFixed(0)} · z ${(feet.y * 1000).toFixed(0)} mm`;
  hud.innerHTML = `<div class="room">${a}</div><div class="sub">${b}</div>` +
    `<div class="sub">${pos}${fly ? ' · FLY' : ''}${cutaway ? ' · CUTAWAY' : ''}${party.on ? ' · PARTY' : ''} · ${timeName}${lampsOn ? ', lamps on' : ''}</div>` +
    designHud();
  const d = aimed;
  hint.style.display = d ? 'block' : 'none';
  // key icons as in the start menu; the label stays on the door object (d.label) for debugging
  // touch: tappable buttons instead (only rewritten when they change, so a tap isn't lost)
  const html = !d ? '' : touch
    ? `<button data-act="door">${d.open ? 'Close' : 'Open'}</button>` + (d.styles ? '<button data-act="style">Style</button>' : '')
    : `<kbd>E</kbd> ${d.open ? 'close' : 'open'}` + (d.styles ? ' · <kbd>Right-click</kbd> style' : '');
  if (hint.dataset.html !== html) { hint.innerHTML = html; hint.dataset.html = html; }
  touch?.frame({ fly });
}

function designHud() {
  const r = currentRoom();
  const g = Object.keys(rooms?.variants ?? {}).find(k => variantNodes[k] && r && rooms.variants[k].rooms.includes(r.id));
  if (!g) return '';
  const names = rooms.variants[g].names;
  // touch: short numbered chips to tap, with the chosen design's full name above them
  if (touch) return `<div class="sub dname">${names[design[g]] ?? ''}</div><div class="designs">` +
    names.map((n, i) => `<div class="opt${i === design[g] ? ' on' : ''}" data-design="${i}">${i || 'Now'}</div>`).join('') + '</div>';
  const items = names.map((n, i) =>
    `<div class="opt${i === design[g] ? ' on' : ''}"><kbd>Shift</kbd>+<kbd>${(i + 1) % 10}</kbd> ${n}</div>`);
  return `<div class="designs">${items.join('')}</div>`;
}

function applyCutaway() {
  // hide everything that starts above your head (slabs, walls of the floors above)
  const limit = feet.y + 2.0;
  scene.traverse(o => {
    if (!o.isMesh || ground.includes(o) || o.userData.sky || o.userData.collider) return;
    if (o.userData.minY === undefined) o.userData.minY = new THREE.Box3().setFromObject(o).min.y;
    const v = !o.userData.varOff && !o.userData.styleOff && (!cutaway || o.userData.minY < limit);
    if (o.visible !== v) { o.visible = v; shadowsDirty(); }
  });
}

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
const lastFeet = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (collidables.length) {
    update(dt);
    party.collide(feet, RADIUS);
    party.update(dt, { player: camera.position, designSig: JSON.stringify(design), paused: !playing() });
    applyCutaway();
    updateLampPool();
    if (night.visible) { night.position.copy(camera.position); night.updateMatrixWorld(); moon.lookAt(camera.position); }
    updateAim(dt);
    updateHud(dt);
  }
  const speed = Math.hypot(feet.x - lastFeet.x, feet.z - lastFeet.z) / Math.max(dt, 1e-4);
  lastFeet.copy(feet);
  vm.update(dt, { inGarage: currentRoom()?.id === 'A.0.4', speed: fly ? 0 : speed,
    yaw: camera.rotation.y, pitch: camera.rotation.x,
    light: { env: scene.environment, envIntensity: scene.environmentIntensity, hemi: hemi.intensity, sun: sun.intensity } });
  if (postOn) composer.render(dt);
  else {
    renderer.render(scene, camera);
    if (vm.visible) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(vm.scene, vm.camera);
      renderer.autoClear = true;
    }
  }
});

// handy for debugging from the console
window.walk = { touch, vm, party, aimedDoor, setGlow, get aimed() { return aimed; }, setVariant, design, variantNodes, doorStyles, setDoorStyle, cycleDoorStyle, feet, teleport, applyTime, setLamps, ao, bloom, sun, scene, renderer, doors, camera, clearance, headroom, groundBelow, collidables, get fly() { return fly; } };
