// Portrait touch controls (DOM overlay): ONE floating joystick + auto-fire, and a SUPER button
// (tap = auto-aim, drag = aim it yourself). Desktop: WASD to move, click to shoot, E / Space for Super.
let STICK_R = 54;         // px radius of a full stick push (set by joystick size)
let AIM_R = 60;           // px of drag for a full Super push (set by aim sensitivity)
let TAP_PX = 18;          // Super drags shorter than this count as a tap (auto-aim)
const SIZES = { S: 42, M: 54, L: 68 };

export class Controls {
  constructor(root, superBtn) {
    this.root = root; this.superBtn = superBtn;
    this.aim = null;      // { kind:'super', angle, mag } while dragging the Super
    this.events = [];     // queued fire / deploy events
    this.keys = new Set();
    this.mouse = null;    // last mouse screen pos
    this.sticks = new Map(); // pointerId -> stick ('move' or 'super')
    this.els = { lb: mk(root, 'stick-base'), lk: mk(root, 'stick-knob'), sb: mk(root, 'stick-base aim'), sk: mk(root, 'stick-knob aim') };
    this.lefty = false;
    this.bind();
  }
  // settings: joystick size S/M/L, Super aim sensitivity 0.5..2, left-handed (SUPER button on the left)
  configure({ stick = 'M', sens = 1, lefty = false } = {}) {
    STICK_R = SIZES[stick] || 54;
    AIM_R = Math.round(60 / sens);
    TAP_PX = Math.max(10, Math.round(18 / Math.sqrt(sens)));
    this.lefty = !!lefty;
    document.documentElement.style.setProperty('--stick', (STICK_R / 54).toFixed(2));
    document.body.classList.toggle('lefty', this.lefty);
  }
  bind() {
    const r = this.root;
    r.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.moveEv(e), { passive: false });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e, true));
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    this.superBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.down(e, 'super'); });
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if ((k === ' ' || k === 'e') && !e.repeat) { this.events.push({ type: 'super', screen: this.mouse }); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.reset(); });
  }
  down(e, forced) {
    e.preventDefault();
    if (e.pointerType === 'mouse' && !forced) { // desktop: click = shoot at the cursor
      this.mouse = { x: e.clientX, y: e.clientY };
      if (e.button === 2) this.events.push({ type: 'super', screen: this.mouse });
      else if (e.button === 0) this.events.push({ type: 'attack', screen: this.mouse });
      return;
    }
    try { (forced ? this.superBtn : this.root).setPointerCapture(e.pointerId); } catch (_) { /* */ }
    const kind = forced === 'super' ? 'super' : 'move';
    for (const s of this.sticks.values()) if (s.kind === kind) return; // one of each
    this.sticks.set(e.pointerId, { kind, ox: e.clientX, oy: e.clientY, x: 0, y: 0, dist: 0 });
    this.paint();
  }
  moveEv(e) {
    if (e.pointerType === 'mouse') this.mouse = { x: e.clientX, y: e.clientY };
    const st = this.sticks.get(e.pointerId);
    if (!st) return;
    e.preventDefault();
    let dx = e.clientX - st.ox, dy = e.clientY - st.oy;
    const d = Math.hypot(dx, dy);
    st.dist = Math.max(st.dist, d);
    if (st.kind === 'move' && d > STICK_R * 1.4) { // the stick follows the thumb
      st.ox += dx * (1 - (STICK_R * 1.4) / d); st.oy += dy * (1 - (STICK_R * 1.4) / d);
      dx = e.clientX - st.ox; dy = e.clientY - st.oy;
    }
    const m = Math.min(1, Math.hypot(dx, dy) / (st.kind === 'move' ? STICK_R : AIM_R));
    const a = Math.atan2(dy, dx);
    st.x = Math.cos(a) * m; st.y = Math.sin(a) * m;
    if (Math.hypot(dx, dy) < 4) { st.x = 0; st.y = 0; }
    this.paint();
  }
  up(e, cancel) {
    const st = this.sticks.get(e.pointerId);
    if (!st) return;
    this.sticks.delete(e.pointerId);
    if (!cancel && st.kind === 'super') {
      const tap = st.dist < TAP_PX;
      this.events.push({ type: 'super', dir: tap ? null : Math.atan2(st.y, st.x), mag: Math.hypot(st.x, st.y) });
    }
    this.paint();
  }
  reset() { this.sticks.clear(); this.events = []; this.paint(); }

  // Called each frame by the game.
  read() {
    let mx = 0, my = 0;
    for (const s of this.sticks.values()) if (s.kind === 'move') { mx = s.x; my = s.y; }
    const k = this.keys;
    const kx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    const ky = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    if (kx || ky) { const l = Math.hypot(kx, ky); mx = kx / l; my = ky / l; }
    this.aim = null;
    for (const s of this.sticks.values()) if (s.kind === 'super' && s.dist >= TAP_PX) this.aim = { kind: 'super', angle: Math.atan2(s.y, s.x), mag: Math.hypot(s.x, s.y) };
    const ev = this.events; this.events = [];
    return { mx, my, events: ev };
  }
  paint() {
    const E = this.els;
    let mv = null, sp = null;
    for (const s of this.sticks.values()) { if (s.kind === 'move') mv = s; else sp = s; }
    place(E.lb, E.lk, mv, STICK_R);
    place(E.sb, E.sk, sp && sp.dist >= TAP_PX ? sp : null, AIM_R);
    this.superBtn.classList.toggle('held', !!sp);
  }
}

function mk(root, cls) { const d = document.createElement('div'); d.className = cls; d.style.display = 'none'; root.appendChild(d); return d; }
function place(base, knob, s, r) {
  if (!s) { base.style.display = knob.style.display = 'none'; return; }
  base.style.display = knob.style.display = 'block';
  const k = STICK_R / 54;
  base.style.transform = `translate(${s.ox - 60}px, ${s.oy - 60}px) scale(${k})`;
  knob.style.transform = `translate(${s.ox + s.x * r - 27}px, ${s.oy + s.y * r - 27}px) scale(${k})`;
}
