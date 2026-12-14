// Party mode (U): blocky guests dancing all over the house (every room but the hall,
// landings and cupboards, plus the patio), a disco ball in the bigger rooms, two coloured
// lights that circle the ball nearest you, and a little synthesised house beat (WebAudio,
// no files) heard everywhere in the house and dulled outside it.
// Guests are made of boxes only, merged into one vertex-coloured mesh per moving part (six
// draw calls a guest). Their spots are picked on free floor (rays straight down must reach
// the floor), for whichever designs are showing, and picked again when a design changes.
// You can't walk through them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BPM = 124;
// guests per room (room ids from rooms.json); rooms not listed stay empty
const CROWD = { 'A.0.5': 9, 'A.1.2': 12, 'tuin': 7, 'A.0.4': 4, 'A.2.3': 3, 'A.2.5': 3, 'A.2.2': 2, 'A.2.6': 1, 'A.2.4': 1 };
const BALL_MIN_GUESTS = 3;                                     // rooms this busy get a disco ball
const WALL_MARGIN = 0.42;                                      // keep spots off walls and doorways
const BODY_R = 0.08;                                           // player keeps this far + own radius (guests
                                                               // stand 0.75 apart, so you can always pass)

const SKINS = [0xf1c7a5, 0xd9a27e, 0xb07850, 0x8a5a3a, 0x5c3a24, 0xe8b894];
const SHIRTS = [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0x9b5de5, 0xf15bb5, 0x00bbf9, 0xfee440, 0x06d6a0, 0xffffff, 0x222222];
const PANTS = [0x1d3557, 0x2b2d42, 0x3d405b, 0x6b4f3a, 0x111111, 0x4a5a3a];
const HAIRS = [0x1b1209, 0x3b2314, 0x6b4423, 0xc9a050, 0xa33b20, 0x222222, 0xd8d8d8];
const STYLES = ['pump', 'sway', 'jump', 'twist', 'robot', 'nod'];

const guestMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
const col = new THREE.Color();
// a box of the given colour, centred at (x, y, z), for baking into a part
function bx(list, w, h, d, color, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  col.setHex(color);
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  list.push(g);
}
// a moving part: a pivot holding one mesh merged from its boxes
function part(parent, x, y, z, fill) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  const list = [];
  fill(list);
  const m = new THREE.Mesh(mergeGeometries(list), guestMat);
  for (const g of list) g.dispose();
  p.add(m);
  parent.add(p);
  return p;
}
const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];

// One guest, facing +z. Pivots: body (bob), legs (hips), torso (waist), head (neck), arms (shoulders).
function buildGuest(rnd) {
  const skin = pick(SKINS, rnd), shirt = pick(SHIRTS, rnd), pants = pick(PANTS, rnd), hair = pick(HAIRS, rnd);
  const s = 0.92 + rnd() * 0.16;          // height variation
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.scale.setScalar(s);
  const legs = [-1, 1].map(side => part(body, side * 0.085, 0.84, 0, L => {
    bx(L, 0.14, 0.78, 0.16, pants, 0, -0.39, 0);
    bx(L, 0.15, 0.07, 0.24, 0x1a1a1a, 0, -0.805, 0.035);              // shoe
  }));
  const belt = rnd() < 0.4;
  const torso = part(body, 0, 0.84, 0, L => {
    bx(L, 0.36, 0.56, 0.21, shirt, 0, 0.28, 0);
    if (belt) bx(L, 0.37, 0.06, 0.22, 0x2b2b2b, 0, 0.02, 0);
  });
  const h = rnd(), capC = pick(SHIRTS, rnd), shades = rnd() < 0.2;
  const head = part(torso, 0, 0.56, 0, L => {
    bx(L, 0.07, 0.05, 0.07, skin, 0, 0.02, 0);                          // neck
    bx(L, 0.26, 0.26, 0.26, skin, 0, 0.17, 0);
    for (const x of [-0.06, 0.06]) bx(L, 0.045, 0.045, 0.01, 0x111111, x, 0.19, 0.131);
    bx(L, 0.09, 0.02, 0.01, 0x7a3b2e, 0, 0.1, 0.131);                   // mouth
    // hair: a cap of hair, or a long block down the back, or a baseball cap
    if (h < 0.75) bx(L, 0.28, 0.07, 0.28, hair, 0, 0.32, -0.005);
    if (h >= 0.45 && h < 0.75) bx(L, 0.28, 0.3, 0.06, hair, 0, 0.17, -0.12);
    if (h >= 0.75) { bx(L, 0.28, 0.08, 0.28, capC, 0, 0.33, 0); bx(L, 0.24, 0.025, 0.12, capC, 0, 0.3, 0.18); }
    if (shades) bx(L, 0.27, 0.05, 0.02, 0x111111, 0, 0.2, 0.135);
  });
  // some hold a drink in the right hand (-x side when facing +z): a red cup or a bottle
  const drink = rnd() < 0.6 ? (rnd() < 0.5 ? 'cup' : 'bottle') : null;
  const arms = [-1, 1].map(side => part(torso, side * 0.245, 0.52, 0, L => {
    bx(L, 0.12, 0.2, 0.13, shirt, 0, -0.08, 0);                         // sleeve
    bx(L, 0.11, 0.38, 0.11, skin, 0, -0.34, 0);
    if (side < 0 && drink === 'cup') { bx(L, 0.07, 0.11, 0.07, 0xd62828, 0, -0.53, 0.06); bx(L, 0.072, 0.012, 0.072, 0xffffff, 0, -0.48, 0.06); }
    if (side < 0 && drink === 'bottle') {
      bx(L, 0.06, 0.12, 0.06, 0x5a2a08, 0, -0.53, 0.06); bx(L, 0.03, 0.06, 0.03, 0x5a2a08, 0, -0.445, 0.06);
      bx(L, 0.062, 0.04, 0.062, 0xefe4c8, 0, -0.54, 0.06);
    }
  }));
  return { root, body, legs, torso, head, arms, scale: s };
}

// beat-driven pose. b = beat count (float), g = guest
function dance(g, b, dt) {
  const ph = b * Math.PI * 2;                 // one cycle per beat
  const on = Math.pow(1 - (b % 1), 3);        // a hit on each beat that decays
  const [aR, aL] = g.arms, [lR, lL] = g.legs;
  let bob = -Math.abs(Math.sin(ph / 2)) * 0.05, yawT = 0;
  const set = (o, x, y, z) => o.rotation.set(x, y, z);
  switch (g.style) {
    case 'pump': {   // fist pumping on every beat, knees bouncing
      set(aR, -2.6 - on * 0.5, 0, -0.2); set(aL, -0.3, 0, 0.15);
      set(g.head, 0.15 * on, 0, 0); set(lR, 0.1, 0, 0); set(lL, -0.1, 0, 0);
      bob = -on * 0.07; break;
    }
    case 'sway': {   // side to side, arms loose
      const s = Math.sin(ph / 2);
      set(g.torso, 0, s * 0.25, s * 0.12); set(aR, -0.4 - s * 0.3, 0, -0.3); set(aL, -0.4 + s * 0.3, 0, 0.3);
      set(g.head, 0, 0, -s * 0.15); set(lR, 0, 0, -s * 0.06); set(lL, 0, 0, -s * 0.06);
      g.body.position.x = s * 0.06; break;
    }
    case 'jump': {   // hops with both arms up
      const hop = Math.max(0, Math.sin(ph)) * 0.16;
      set(aR, -2.9 + hop * 2, 0, -0.25); set(aL, -2.9 + hop * 2, 0, 0.25);
      set(lR, hop, 0, 0); set(lL, hop, 0, 0); set(g.head, -0.2 + hop, 0, 0);
      bob = hop; break;
    }
    case 'twist': {  // torso and arms twisting against the hips
      const s = Math.sin(ph);
      set(g.torso, 0, s * 0.5, 0); set(aR, -1.3, 0, -0.6); set(aL, -1.3, 0, 0.6);
      set(lR, 0.15 * s, 0, 0); set(lL, -0.15 * s, 0, 0); set(g.head, 0, -s * 0.3, 0); break;
    }
    case 'robot': {  // poses snapping on the beat
      const step = Math.floor(b) % 4;
      const P = [[-1.57, 0, 0, 1.57], [0, -1.57, 1.57, 0], [-1.57, -1.57, 0, 0], [-3.0, 0, 0, 0.3]][step];
      set(aR, P[0], 0, -P[2]); set(aL, P[1], 0, P[3]);
      set(g.head, 0, [0.5, -0.5, 0, 0][step], 0); set(g.torso, 0, [0.2, -0.2, 0, 0][step], 0);
      set(lR, 0, 0, 0); set(lL, 0, 0, 0); bob = -on * 0.03; break;
    }
    default: {       // 'nod': drink raised, nodding along
      set(aR, -1.1 + Math.sin(ph / 4) * 0.15, 0, -0.15); set(aL, -0.15, 0, 0.1);
      set(g.head, 0.25 * on, 0, 0); set(lR, 0, 0, 0); set(lL, 0, 0, 0); bob = -on * 0.025;
    }
  }
  // now and then a guest turns to face somebody else, then back to the room
  g.turnT -= dt;
  if (g.turnT < 0) { g.turnT = 4 + Math.random() * 6; g.yawOff = Math.random() < 0.5 ? 0 : (Math.random() - 0.5) * 2.4; }
  yawT = g.baseYaw + g.yawOff;
  let dy = yawT - g.root.rotation.y;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  g.root.rotation.y += dy * (1 - Math.exp(-dt * 3));
  g.body.position.y = bob;
}

// ------------------------------------------------------------------ music
function createMusic() {
  let ctx = null, master, filter, timer = 0, next = 0, step = 0, start = 0, noise;
  const SPB = 60 / BPM / 4;                   // seconds per 16th
  const ROOTS = [55, 43.65, 65.41, 49.0];     // A F C G (bass, Hz)
  const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function kick(t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.002, 1, 0.33); o.connect(g).connect(master); o.start(t); o.stop(t + 0.4);
  }
  function hiss(t, type, freq, peak, d) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = type; f.frequency.value = freq;
    env(g, t, 0.002, peak, d); s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + d + 0.05);
  }
  function tone(t, freq, type, peak, d, cutoff) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = cutoff;
    env(g, t, 0.005, peak, d); o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + d + 0.05);
  }
  function play(i, t) {
    const s = i % 16, bar = Math.floor(i / 16) % 4;
    if (s % 4 === 0) kick(t);
    if (s === 4 || s === 12) hiss(t, 'bandpass', 1400, 0.5, 0.16);           // clap
    if (s % 4 === 2) hiss(t, 'highpass', 7000, 0.28, 0.12);                   // open hat
    else hiss(t, 'highpass', 9000, 0.06, 0.03);                               // closed hat
    if (s % 4 === 2 || s === 7 || s === 15) tone(t, ROOTS[bar] * (s === 15 ? 2 : 1), 'sawtooth', 0.32, 0.16, 500);
    if (s === 0 || s === 6 || s === 10) for (const f of CHORDS[bar]) tone(t, f, 'square', 0.05, 0.12, 2200);
  }
  function tick() {
    // after a stall (hidden tab: timers throttled to 1/s or 1/min; a suspended context)
    // skip the missed steps, keeping the bar position, instead of firing them all at once
    const late = ctx.currentTime - next;
    if (late > 0.05) { const n = Math.ceil(late / SPB); step += n; next += n * SPB; }
    while (next < ctx.currentTime + 0.12) { play(step++, next); next += SPB; }
  }
  let lastV = -1, lastF = -1;
  return {
    start() {
      if (!ctx) {
        ctx = new AudioContext();
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 20000;
        master = ctx.createGain(); master.gain.value = 0;
        master.connect(filter).connect(ctx.destination);
      }
      ctx.resume();
      step = 0; next = start = ctx.currentTime + 0.05;
      timer = setInterval(tick, 25); tick();
    },
    stop() {
      clearInterval(timer);
      if (master) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
      lastV = lastF = -1;
    },
    // the browser can suspend the context (an audio device change, sleep, a tab left in the
    // background, or a start without a real key press); it may only resume on a user gesture
    wake() { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume(); },
    // beats since the start, in step with what you hear
    // for debugging from the console (walk.party.audio)
    state() { return ctx && { state: ctx.state, time: ctx.currentTime, gain: master.gain.value, cutoff: filter.frequency.value, step }; },
    beat() { return ctx ? Math.max(0, ctx.currentTime - start) * BPM / 60 : performance.now() / 1000 * BPM / 60; },
    // quieter and duller with distance (and walls)
    mix(dist, paused) {
      if (!ctx) return;
      const v = paused ? 0 : 0.45 * THREE.MathUtils.clamp(1.3 - dist / 12, 0.04, 1);
      const f = 300 + 19000 * Math.exp(-Math.max(0, dist - 3.5) / 1.5);
      // only queue a ramp when the target really moves (not 60 automation events a second)
      if (Math.abs(v - lastV) > 0.005) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
        lastV = v;
      }
      if (Math.abs(f - lastF) > f * 0.03) {
        filter.frequency.cancelScheduledValues(ctx.currentTime);
        filter.frequency.setTargetAtTime(f, ctx.currentTime, 0.1);
        lastF = f;
      }
    },
  };
}

// ------------------------------------------------------------------ the party
export function createParty(scene, getCollidables, getRooms) {
  const group = new THREE.Group();
  group.name = 'Party';
  group.visible = false;
  scene.add(group);

  // two coloured lights; they stay in the scene at intensity 0 when the party is off so
  // toggling never changes the light count (no shader recompiles)
  const lights = [0xff2d95, 0x2dc8ff].map(c => {
    const l = new THREE.PointLight(c, 0, 7, 1.6);
    l.castShadow = false;
    scene.add(l);
    return l;
  });
  const ballGeo = new THREE.IcosahedronGeometry(0.16, 1);
  const ballMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.15, flatShading: true });
  const wireGeo = new THREE.BoxGeometry(0.01, 0.12, 0.01).translate(0, 0.2, 0);
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x222222 });

  const music = createMusic();
  let on = false, guests = [], hubs = [], sig = '', spawned = false;
  for (const ev of ['keydown', 'mousedown', 'pointerdown']) addEventListener(ev, () => on && music.wake(), true);
  document.addEventListener('pointerlockchange', () => on && music.wake());
  const rays = new THREE.Raycaster();
  const DOWN = new THREE.Vector3(0, -1, 0);
  const from = new THREE.Vector3();
  const lightAt = new THREE.Vector3(), lightGoal = new THREE.Vector3();
  let lightInit = false;

  // free floor: rays straight down from below the ceiling must land on the floor (at floor
  // height y), at the spot and 0.3 m around it
  function free(x, y, z, coll) {
    for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0.21, 0.21], [-0.21, -0.21], [0.21, -0.21], [-0.21, 0.21]]) {
      rays.set(from.set(x + dx, y + 2.1, z + dz), DOWN);
      rays.far = 2.4;
      const hit = rays.intersectObjects(coll, false)[0];
      if (!hit || Math.abs(hit.point.y - y) > 0.06) return false;
    }
    return true;
  }

  // a random point of a room (plan metres), off its walls and out of its cut-outs
  function roomPoint(room, rnd) {
    const rects = room.add.map(([x0, x1, y0, y1]) => [x0 + WALL_MARGIN, x1 - WALL_MARGIN, y0 + WALL_MARGIN, y1 - WALL_MARGIN])
      .filter(([x0, x1, y0, y1]) => x1 > x0 && y1 > y0);
    if (!rects.length) return null;
    const areas = rects.map(([x0, x1, y0, y1]) => (x1 - x0) * (y1 - y0));
    let r = rnd() * areas.reduce((a, b) => a + b), i = 0;
    while (r > areas[i] && i < rects.length - 1) r -= areas[i++];
    const [x0, x1, y0, y1] = rects[i];
    const bx = x0 + rnd() * (x1 - x0), by = y0 + rnd() * (y1 - y0);
    const m = WALL_MARGIN * 0.8;
    if (room.sub.some(([a, b, c, d]) => bx > a - m && bx < b + m && by > c - m && by < d + m)) return null;
    return [bx, by];
  }

  function clear() {
    for (const g of guests) {
      g.root.traverse(o => o.isMesh && o.geometry.dispose());
      group.remove(g.root);
    }
    for (const h of hubs) if (h.ball) group.remove(h.ball);
    guests = []; hubs = [];
  }

  function spawn(player) {
    clear();
    const rooms = getRooms();
    spawned = !!rooms;
    if (!rooms) return;
    const coll = getCollidables();
    rooms.rooms.forEach((room, ri) => {
      const want = CROWD[room.id];
      if (!want) return;
      const y = rooms.levels[room.level] ?? 0;
      let seed = 7 + ri * 7919;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const spots = [];
      for (let tries = 0; tries < 60 * want && spots.length < want; tries++) {
        const p = roomPoint(room, rnd);
        if (!p) continue;
        const x = p[0], z = -p[1];
        if (spots.some(s => Math.hypot(s.x - x, s.z - z) < 0.75)) continue;
        if (player && Math.abs(player.y - y) < 1.5 && Math.hypot(player.x - x, player.z - z) < 0.8) continue;
        if (!free(x, y, z, coll)) continue;
        spots.push({ x, z });
      }
      if (!spots.length) return;
      // the dance floor's middle: everybody faces it, the ball hangs over it, the music comes from it
      const c = new THREE.Vector3(spots.reduce((a, s) => a + s.x, 0) / spots.length, y,
        spots.reduce((a, s) => a + s.z, 0) / spots.length);
      const hub = { center: c, level: room.level, ball: null };
      if (spots.length >= BALL_MIN_GUESTS && room.id !== 'tuin') {
        hub.ball = new THREE.Mesh(ballGeo, ballMat);
        hub.ball.add(new THREE.Mesh(wireGeo, wireMat));
        hub.ball.position.set(c.x, y + 2.2, c.z);
        group.add(hub.ball);
      }
      hubs.push(hub);
      spots.forEach((p, i) => {
        const g = buildGuest(rnd);
        g.style = STYLES[(i + ri) % STYLES.length];
        g.offset = rnd() * 0.15;
        g.root.position.set(p.x, y, p.z);
        g.baseYaw = Math.hypot(c.x - p.x, c.z - p.z) < 0.3 ? rnd() * 6.28
          : Math.atan2(c.x - p.x, c.z - p.z) + (rnd() - 0.5) * 0.6;
        g.root.rotation.y = g.baseYaw;
        g.yawOff = 0; g.turnT = rnd() * 6;
        group.add(g.root);
        guests.push(g);
      });
    });
    lightInit = false;
  }

  // the hub nearest the player (floors apart count 3x, as with the lamp pool)
  function nearestHub(p) {
    let best = null, bd = Infinity;
    for (const h of hubs) {
      const d = Math.hypot(h.center.x - p.x, (h.center.y + 1.2 - p.y) * 3, h.center.z - p.z);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  return {
    get on() { return on; },
    get guests() { return guests; },
    get hubs() { return hubs; },
    get audio() { return music.state(); },
    toggle(player, designSig) {
      on = !on;
      group.visible = on;
      if (on) { spawn(player); sig = designSig; music.start(); }
      else { music.stop(); clear(); for (const l of lights) l.intensity = 0; }
    },
    // keep the player out of the guests (feet: three Vector3, moved in place)
    collide(feet, radius) {
      if (!on) return;
      for (const g of guests) {
        if (Math.abs(feet.y - g.root.position.y) > 1) continue;
        const dx = feet.x - g.root.position.x, dz = feet.z - g.root.position.z;
        const d = Math.hypot(dx, dz), min = BODY_R + radius;
        if (d < min && d > 1e-4) { feet.x += dx / d * (min - d); feet.z += dz / d * (min - d); }
      }
    },
    update(dt, { player, designSig, paused }) {
      if (!on) return;
      if (designSig !== sig || (!spawned && getRooms())) { sig = designSig; spawn(player); }
      const b = music.beat();
      for (const g of guests) dance(g, b + g.offset, dt);
      const t = performance.now() / 1000;
      for (const h of hubs) if (h.ball) h.ball.rotation.y = t * 0.8;
      // the lights circle the dance floor nearest you, gliding over when you change rooms
      const hub = nearestHub(player);
      if (hub) {
        lightGoal.set(hub.center.x, hub.center.y + 2.0, hub.center.z);
        if (!lightInit) { lightAt.copy(lightGoal); lightInit = true; }
        lightAt.lerp(lightGoal, 1 - Math.exp(-dt * 3));
      }
      const pulse = 0.55 + 0.45 * Math.pow(1 - (b % 1), 2);
      lights.forEach((l, i) => {
        const a = t * 1.3 + i * Math.PI;
        l.position.set(lightAt.x + Math.cos(a) * 1.4, lightAt.y, lightAt.z + Math.sin(a) * 1.0);
        l.intensity = hub ? 5 * pulse : 0;
      });
      // the music plays all over: loudness from the nearest dance floor
      const d = hub ? player.distanceTo(from.set(hub.center.x, hub.center.y + 1.2, hub.center.z)) : 99;
      music.mix(d, paused);
    },
  };
}
