// Twin-stick touch controls (DOM overlay) + WASD/mouse for desktop.
let STICK_R = 60;         // px radius of a full stick push (set by joystick size)
let AIM_R = 60;           // px of drag for a full aim/Super push (set by aim sensitivity)
let TAP_PX = 18;          // drags shorter than this count as a tap (auto-aim)
const SIZES = { S: 46, M: 60, L: 76 };

export class Controls {
  constructor(root, superBtn) {
    this.root = root; this.superBtn = superBtn;
    this.move = { x: 0, y: 0 };
    this.aim = null;      // { kind:'attack'|'super', x, y, mag } while dragging
    this.events = [];     // queued fire events
    this.keys = new Set();
    this.mouse = null;    // last mouse screen pos
    this.mouseAiming = false;
    this.sticks = new Map(); // pointerId -> stick
    this.enabled = true;
    this.els = {
      lb: mk(root, 'stick-base'), lk: mk(root, 'stick-knob'),
      rb: mk(root, 'stick-base aim'), rk: mk(root, 'stick-knob aim'),
    };
    this.lefty = false;
    this.bind();
  }
  // settings: joystick size S/M/L, aim sensitivity 0.5..2, left-handed swap
  configure({ stick = 'M', sens = 1, lefty = false } = {}) {
    STICK_R = SIZES[stick] || 60;
    AIM_R = Math.round(60 / sens);
    TAP_PX = Math.max(10, Math.round(18 / Math.sqrt(sens)));
    this.lefty = !!lefty;
    document.documentElement.style.setProperty('--stick', (STICK_R / 60).toFixed(2));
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
      if ((k === ' ' || k === 'e') && this.enabled) { this.events.push({ type: 'super', screen: this.mouse }); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); this.reset(); });
  }
  down(e, forced) {
    if (!this.enabled) return;
    e.preventDefault();
    if (e.pointerType === 'mouse') {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (e.button === 2 || forced === 'super') this.events.push({ type: 'super', screen: this.mouse });
      else if (e.button === 0) this.mouseAiming = true;
      return;
    }
    try { (forced ? this.superBtn : this.root).setPointerCapture(e.pointerId); } catch (_) { /* */ }
    const onLeft = e.clientX < window.innerWidth * 0.45, onRight = e.clientX > window.innerWidth * 0.55;
    const left = (this.lefty ? onRight : onLeft) && !forced; // left-handed: move with the right thumb
    const kind = forced === 'super' ? 'super' : left ? 'move' : 'attack';
    for (const s of this.sticks.values()) if (s.kind === kind) return; // one of each
    const st = { kind, ox: e.clientX, oy: e.clientY, x: 0, y: 0, dist: 0 };
    this.sticks.set(e.pointerId, st);
    this.paint();
  }
  moveEv(e) {
    if (e.pointerType === 'mouse') { this.mouse = { x: e.clientX, y: e.clientY }; return; }
    const st = this.sticks.get(e.pointerId);
    if (!st) return;
    e.preventDefault();
    let dx = e.clientX - st.ox, dy = e.clientY - st.oy;
    const d = Math.hypot(dx, dy);
    st.dist = Math.max(st.dist, d);
    if (st.kind === 'move' && d > STICK_R * 1.4) { // stick follows the thumb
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
    if (e.pointerType === 'mouse') {
      if (this.mouseAiming && e.button === 0 && !cancel && this.enabled) this.events.push({ type: 'attack', screen: { x: e.clientX, y: e.clientY } });
      this.mouseAiming = false;
      return;
    }
    const st = this.sticks.get(e.pointerId);
    if (!st) return;
    this.sticks.delete(e.pointerId);
    if (!cancel && this.enabled && st.kind !== 'move') {
      const tap = st.dist < TAP_PX;
      this.events.push({ type: st.kind, dir: tap ? null : Math.atan2(st.y, st.x), mag: Math.hypot(st.x, st.y) });
    }
    this.paint();
  }
  reset() { this.sticks.clear(); this.events = []; this.mouseAiming = false; this.paint(); }

  // Called each frame by the game.
  read() {
    let mx = 0, my = 0;
    for (const s of this.sticks.values()) if (s.kind === 'move') { mx = s.x; my = s.y; }
    const k = this.keys;
    const kx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    const ky = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    if (kx || ky) { const l = Math.hypot(kx, ky); mx = kx / l; my = ky / l; }
    this.aim = null;
    for (const s of this.sticks.values()) {
      if (s.kind !== 'move' && s.dist >= TAP_PX) this.aim = { kind: s.kind, angle: Math.atan2(s.y, s.x), mag: Math.hypot(s.x, s.y) };
    }
    if (this.mouseAiming && this.mouse) this.aim = { kind: 'attack', screen: this.mouse };
    const ev = this.events; this.events = [];
    return { mx, my, events: ev };
  }
  paint() {
    const E = this.els;
    let mv = null, at = null;
    for (const s of this.sticks.values()) { if (s.kind === 'move') mv = s; else at = s; }
    place(E.lb, E.lk, mv);
    place(E.rb, E.rk, at);
    this.superBtn.classList.toggle('held', !!at && at.kind === 'super');
  }
}

function mk(root, cls) { const d = document.createElement('div'); d.className = cls; d.style.display = 'none'; root.appendChild(d); return d; }
function place(base, knob, s) {
  if (!s) { base.style.display = knob.style.display = 'none'; return; }
  base.style.display = knob.style.display = 'block';
  const k = STICK_R / 60, r = s.kind === 'move' ? STICK_R : AIM_R;
  base.style.transform = `translate(${s.ox - 70}px, ${s.oy - 70}px) scale(${k})`;
  knob.style.transform = `translate(${s.ox + s.x * r - 30}px, ${s.oy + s.y * r - 30}px) scale(${k})`;
}
