// Bot brain. Ladder bots and clones use the same brain; only the "style" differs.
import { BUSHES, ARENA } from './data.js';
import { PRESETS } from './clone.js';

const rand = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class BotBrain {
  constructor(style, brawler) {
    this.s = { ...PRESETS.normal, ...style }; // older styles have no target/Super/bait keys
    this.role = brawler === 'medic' ? 'support' : brawler === 'phantom' ? 'flanker' : 'fighter';
    this.flankSide = Math.random() < 0.5 ? 1 : -1;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.nextFlip = this.flipDelay();
    this.fireWait = rand(0.4, 0.9);
    this.history = []; // enemy positions for reaction delay
    this.seen = new Set();
    this.dodge = null;
    this.bushMode = false; this.bushTimer = 0;
    this.lastSeen = null;
    this.stuck = 0;
  }
  flipDelay() {
    const rate = Math.max(0.05, this.s.strafe);
    return clamp(-Math.log(1 - Math.random()) / rate, 0.25, 8);
  }

  think(dt, me, enemy, game) {
    const out = { mx: 0, my: 0, attack: null, super: null };
    if (!me.alive) return out;
    const s = this.s, B = me.def;
    const now = game.now;

    // perception with reaction delay (forget the old target's trail when switching targets)
    if (enemy !== this.target) { this.target = enemy; this.history = []; this.lastSeen = null; }
    const visible = enemy.alive && game.canSee(me, enemy);
    if (visible) this.history.push({ t: now, x: enemy.x, y: enemy.y, vx: enemy.vx, vy: enemy.vy });
    while (this.history.length > 1 && now - this.history[1].t > s.reaction) this.history.shift();
    const perceived = this.history.length && now - this.history[0].t < 1.5 ? this.history[0] : null;
    if (visible) this.lastSeen = { x: enemy.x, y: enemy.y, t: now };

    let dx = 0, dy = 0;
    const goal = perceived || (this.lastSeen && now - this.lastSeen.t < 4 ? this.lastSeen : null);

    if (!enemy.alive || !goal) {
      // roam toward the centre / a bush
      const tgt = this.bushMode ? nearestBush(me) : { x: ARENA.w / 2 + Math.sin(now * 0.3) * 200, y: ARENA.h / 2 };
      dx = tgt.x - me.x; dy = tgt.y - me.y;
    } else {
      const ex = goal.x - me.x, ey = goal.y - me.y;
      const d = Math.hypot(ex, ey) || 1;
      const ux = ex / d, uy = ey / d;
      const range = B.attack.range * me.rangeMult;
      const want = clamp(s.dist, 70, range * 1.05);
      const los = game.hasLOS(me.x, me.y, goal.x, goal.y);
      let radial = 0;
      if (!los || !visible) radial = 0.9; // go find them
      else if (d > want + 45) radial = 0.35 + 0.65 * s.approach;
      else if (d < want - 45) radial = -(0.35 + 0.65 * (1 - s.approach));
      // hungry for the kill: aggressive players push weak targets
      if (visible && enemy.hp / enemy.maxHp < 0.3 && s.approach > 0.55) radial = Math.max(radial, 0.8);
      this.nextFlip -= dt;
      if (this.nextFlip <= 0) { this.strafeDir *= -1; this.nextFlip = this.flipDelay(); }
      const lat = los && visible ? clamp(0.25 + s.strafe * 0.5, 0.25, 1) : 0.15;
      dx = ux * radial - uy * lat * this.strafeDir;
      dy = uy * radial + ux * lat * this.strafeDir;
      // brawler-specific habits
      if (this.role === 'flanker' && d > 280) { // Phantom: swing wide and come in from the side
        dx = ux * 0.55 - uy * 0.85 * this.flankSide; dy = uy * 0.55 + ux * 0.85 * this.flankSide;
      }
      if (this.role === 'support') { // Medic: stay behind the nearest ally, between them and safety
        const mate = game.fighters.filter((o) => o !== me && o.team === me.team && o.alive && o.kind !== 'decoy')
          .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
        if (mate) {
          const mx = mate.x - ux * 150, my = mate.y - uy * 150; // 150 px behind the ally, away from the enemy
          const md = Math.hypot(mx - me.x, my - me.y) || 1;
          if (md > 40) { dx = (mx - me.x) / md + dx * 0.25; dy = (my - me.y) / md + dy * 0.25; }
        }
      }

      // trap baiting (learned): stand so the enemy backs away from me into a trap
      if (visible && s.bait > 0.15 && game.trapNear) {
        const T = game.trapNear(goal.x, goal.y, 260);
        if (T) {
          const tx = goal.x - T.x, ty = goal.y - T.y, tl = Math.hypot(tx, ty) || 1;
          const px = goal.x + tx / tl * Math.min(want, 240) - me.x, py = goal.y + ty / tl * Math.min(want, 240) - me.y, pl = Math.hypot(px, py) || 1;
          const b = Math.min(0.8, s.bait * 0.9);
          dx = dx * (1 - b) + px / pl * b; dy = dy * (1 - b) + py / pl * b;
        }
      }

      // bushes
      this.bushTimer -= dt;
      if (this.bushTimer <= 0) { this.bushMode = Math.random() < s.bush * 1.6; this.bushTimer = rand(2.5, 5); }
      if (this.bushMode && !me.inBush) {
        const b = nearestBush(me);
        const bd = Math.hypot(b.x - me.x, b.y - me.y);
        if (bd < 320) { dx = dx * 0.4 + (b.x - me.x) / bd; dy = dy * 0.4 + (b.y - me.y) / bd; }
      } else if (this.bushMode && me.inBush && d > want - 40) { dx *= 0.15; dy *= 0.15; }

      // attack
      this.fireWait -= dt;
      if (visible && perceived && los && d < range * 0.98 && me.ammo >= 1 && this.fireWait <= 0 && me.canAttack()) {
        const tt = d / B.attack.speed;
        const lead = clamp(s.lead, 0, 1.3);
        // aim from where they are now, leading by the velocity we noticed (reaction-delayed),
        // so a clone leads its shots about as much as the human it copies
        const ax = enemy.x + perceived.vx * tt * lead - me.x;
        const ay = enemy.y + perceived.vy * tt * lead - me.y;
        const jitter = (1 - s.acc) * 0.32 * gauss();
        out.attack = Math.atan2(ay, ax) + jitter;
        this.fireWait = clamp((1 / Math.max(0.2, s.fire)) * rand(0.6, 1.4), 0.2, 4);
      }
      // super
      if (me.superReady() && visible && los) {
        const sp = B.super;
        const frac = enemy.hp / enemy.maxHp;
        const reach = sp.kind === 'dash' ? sp.range + sp.radius * 0.6 : sp.kind === 'shield' ? 520 : sp.kind === 'blink' ? sp.range + 160 : sp.range;
        const want = sp.kind === 'shield' ? me.hp / me.maxHp < 0.6 || d < 420 : frac <= s.superHp + 0.05;
        if (want && d < reach) { // lead the Super the way the human it copies does
          const k = clamp(s.sLead || 0, 0, 1.3) * 0.5;
          const lx = ex + (perceived ? perceived.vx : 0) * k, ly = ey + (perceived ? perceived.vy : 0) * k;
          out.super = { angle: Math.atan2(ly, lx), dist: Math.min(Math.hypot(lx, ly), sp.range || 0) };
        }
      }
    }

    // objective (Core Rush): stand on the zone unless an enemy is right on us
    if (game.objective) {
      const o = game.objective, od = Math.hypot(o.x - me.x, o.y - me.y);
      const fighting = enemy.alive && visible && Math.hypot(enemy.x - me.x, enemy.y - me.y) < B.attack.range * 0.8;
      if (od > o.r * 0.6 && !fighting) { dx = (o.x - me.x) / od + dx * 0.3; dy = (o.y - me.y) / od + dy * 0.3; }
      else if (od > o.r * 0.85) { dx += (o.x - me.x) / od * 0.6; dy += (o.y - me.y) / od * 0.6; }
    }

    // dodge incoming bullets
    if (this.dodge && (this.dodge.t -= dt) > 0) { dx = this.dodge.x; dy = this.dodge.y; }
    else {
      this.dodge = null;
      for (const b of game.bullets) {
        if (b.owner.team === me.team || this.seen.has(b.id)) continue;
        const rx = me.x - b.x, ry = me.y - b.y;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const bx = b.vx / sp, by = b.vy / sp;
        const along = rx * bx + ry * by;
        if (along <= 0 || along / sp > 0.55) continue;
        const cross = -rx * by + ry * bx;
        if (Math.abs(cross) > me.r + 14) continue;
        this.seen.add(b.id);
        if (Math.random() < s.dodge) {
          const side = cross >= 0 ? 1 : -1;
          this.dodge = { t: 0.28, x: -by * side, y: bx * side };
          dx = this.dodge.x; dy = this.dodge.y;
          break;
        }
      }
      if (this.seen.size > 200) this.seen.clear();
    }

    // traps: get out of an active / about-to-fire trap first
    const esc = game.hazardEscape ? game.hazardEscape(me) : null;
    if (esc) { dx = esc.x; dy = esc.y; }

    // steer around walls and live traps
    const len = Math.hypot(dx, dy);
    if (len > 0.05) {
      let a = Math.atan2(dy, dx);
      const mag = esc ? 1 : Math.min(1, len);
      const tries = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4];
      let found = false;
      for (const t of tries) {
        const aa = a + t * (this.strafeDir || 1), px = me.x + Math.cos(aa) * 46, py = me.y + Math.sin(aa) * 46;
        if (!game.blockedAt(px, py, me.r) && !(game.hazardAt && !esc && game.hazardAt(px, py, me.r))) { a = aa; found = true; break; }
      }
      if (!found) for (const t of tries) {
        const aa = a + t * (this.strafeDir || 1);
        if (!game.blockedAt(me.x + Math.cos(aa) * 46, me.y + Math.sin(aa) * 46, me.r)) { a = aa; break; }
      }
      out.mx = Math.cos(a) * mag; out.my = Math.sin(a) * mag;
    }
    return out;
  }
}

function nearestBush(me) {
  let best = null, bd = 1e9;
  for (const b of BUSHES) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const d = Math.hypot(cx - me.x, cy - me.y);
    if (d < bd) { bd = d; best = { x: cx, y: cy }; }
  }
  return best;
}
