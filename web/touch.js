// Touch controls for phones and tablets (on when the main pointer is coarse, or with ?touch).
// Twin-stick layout: a floating joystick on the left half moves you (a little = walk, all the
// way = run), dragging on the right half looks around. Buttons: jump (fly: up), down (fly only),
// ☰ for the menu. Aiming at a door, the hint turns into Open / Style buttons; the design chips in the
// HUD are tappable. The menu replaces the key list with buttons that do what the keys do.
//
// main.js passes an `api`; joystick and look are read each frame through stick / takeLook().

const STICK_R = 55;          // joystick travel (px)
const LOOK = 0.0055;         // radians per px dragged

export function createTouch(api) {
  document.body.classList.add('touch', 'paused');

  // ---------------------------------------------------------------- DOM
  const zone = el('div', 'tzone');                 // full screen, under the buttons
  const base = el('div', 'tstick'), knob = el('div', 'tknob');
  base.appendChild(knob);
  const jump = el('button', 'tbtn tjump', '⤒');
  const down = el('button', 'tbtn tdown', '⤓');
  const menuBtn = el('button', 'tbtn tmenu', '☰');
  document.body.append(zone, base, jump, down, menuBtn);

  // the start / pause panel: buttons instead of the key list
  const panel = document.querySelector('#panel');
  panel.querySelector('table').remove();
  const menu = el('div', 'tmenu-grid');
  menu.innerHTML = `
    <div class="row">${Object.entries(api.spawns).map(([n, s]) => `<button data-tp="${n}">${s.label}</button>`).join('')}</div>
    <div class="row">
      <button data-key="KeyT">Time</button><button data-key="KeyL">Lamps</button>
      <button data-key="KeyG">Effects</button><button data-key="KeyX">Cutaway</button>
    </div>
    <div class="row">
      <button data-key="KeyF">Fly</button><button data-key="KeyB">Beer</button>
      <button data-key="KeyU">Party</button>
    </div>`;
  panel.insertBefore(menu, panel.querySelector('#status'));
  const flags = () => {          // light up the toggles that are on
    const s = api.state();
    for (const b of menu.querySelectorAll('[data-key]')) {
      const on = { KeyT: false, KeyL: s.lamps, KeyG: s.post, KeyX: s.cutaway, KeyF: s.fly, KeyB: s.beer, KeyU: s.party }[b.dataset.key];
      b.classList.toggle('on', !!on);
      if (b.dataset.key === 'KeyT') b.textContent = `Time: ${s.time}`;
    }
  };
  menu.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tp) { api.press(`Digit${b.dataset.tp}`, b.dataset.tp); api.resume(); }
    else if (b.dataset.key) { api.press(b.dataset.key); api.release(b.dataset.key); }
    flags();
  });
  flags();

  menuBtn.addEventListener('click', () => { api.pause(); flags(); });
  // a tap outside the panel closes the menu and starts / resumes
  document.querySelector('#blocker').addEventListener('click', e => { if (!e.target.closest('#panel')) api.resume(); });

  // hold buttons: they act like holding the key (Space jumps, and in fly mode rises; C sinks)
  hold(jump, 'Space');
  hold(down, 'KeyC');
  function hold(b, code) {
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('down'); api.press(code); });
    const up = () => { b.classList.remove('down'); api.release(code); };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  }

  // door hint buttons and design chips (main.js rewrites their HTML, so delegate)
  document.querySelector('#hint').addEventListener('pointerdown', e => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'door') api.door();
    if (a === 'style') api.style();
  });
  document.querySelector('#hud').addEventListener('pointerdown', e => {
    const i = e.target.closest('[data-design]')?.dataset.design;
    if (i !== undefined) api.design(Number(i));
  });

  // ---------------------------------------------------------------- sticks
  const stick = { x: 0, y: 0 };     // -1..1, y up = forward
  let moveId = null, lookId = null, ox = 0, oy = 0, lx = 0, ly = 0, dyaw = 0, dpitch = 0;

  zone.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (e.clientX < innerWidth / 2 && moveId === null) {
      moveId = e.pointerId;
      ox = e.clientX; oy = e.clientY;
      base.style.left = `${ox}px`; base.style.top = `${oy}px`;
      knob.style.transform = '';
      base.classList.add('on');
    } else if (lookId === null) {
      lookId = e.pointerId;
      lx = e.clientX; ly = e.clientY;
    } else return;
    try { zone.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId === moveId) {
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R) { dx *= STICK_R / d; dy *= STICK_R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      stick.x = dx / STICK_R; stick.y = -dy / STICK_R;
    } else if (e.pointerId === lookId) {
      dyaw -= (e.clientX - lx) * LOOK;
      dpitch -= (e.clientY - ly) * LOOK;
      lx = e.clientX; ly = e.clientY;
    }
  });
  const end = e => {
    if (e.pointerId === moveId) { moveId = null; stick.x = stick.y = 0; base.classList.remove('on'); }
    if (e.pointerId === lookId) lookId = null;
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);

  return {
    stick,
    // look movement since the last frame, in radians
    takeLook() { const r = [dyaw, dpitch]; dyaw = dpitch = 0; return r; },
    frame(s) {                 // per-frame UI state from main.js
      down.style.display = s.fly ? '' : 'none';
      jump.textContent = s.fly ? '▲' : '⤒';
      down.textContent = '▼';
    },
    reset() { moveId = lookId = null; stick.x = stick.y = 0; dyaw = dpitch = 0; base.classList.remove('on'); },
  };
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}
