// Clone system: record how a human plays, average it, share it.
import { BRAWLER_IDS } from './data.js';

// A "style" is the same shape for clones and for ladder bots:
// dist     preferred distance to the enemy (world px)
// approach 0..1  share of radial movement that is toward the enemy (aggression)
// strafe   strafe-direction changes per second of combat
// dodge    0..1  chance of side-stepping an incoming bullet
// lead     0..1+ how far ahead of a moving target they aim (0 = at the body)
// acc      0..1  share of attacks that hit
// superHp  0..1  enemy HP fraction when they fire their Super
// bush     0..1  share of time spent in bushes
// fire     attacks per second during combat (trigger-happiness)
export const STAT_KEYS = ['dist', 'approach', 'strafe', 'dodge', 'lead', 'acc', 'superHp', 'bush', 'fire'];
// Portrait version (auto-aim): the clone also learns WHO you shoot, how you aim your Super, and trap baiting.
// tLow    0..1  how often you focus the lowest-HP enemy in range
// tNear   0..1  how often you focus the closest enemy
// tThreat 0..1  how often you focus whoever just hit you
// tCard   0..1  how often you shoot deployed clones rather than brawlers
// sLead   0..1+ how far ahead of a moving target you drag your Super (0 = at the body)
// sManual 0..1  share of Supers you drag-aim instead of tapping
// bait    0..1  how often enemies near you take trap damage while you're fighting them
export const NEW_KEYS = ['tLow', 'tNear', 'tThreat', 'tCard', 'sLead', 'sManual', 'bait'];
export const ALL_KEYS = [...STAT_KEYS, ...NEW_KEYS];

export const PRESETS = {
  easy:   { dist: 380, approach: 0.5,  strafe: 0.25, dodge: 0.08, lead: 0.0, acc: 0.30, superHp: 0.9, bush: 0.08, fire: 0.55, reaction: 0.45, tLow: 0.2, tNear: 0.7, tThreat: 0.2, tCard: 0.4, sLead: 0, sManual: 0, bait: 0 },
  normal: { dist: 340, approach: 0.55, strafe: 0.6,  dodge: 0.3,  lead: 0.3, acc: 0.5,  superHp: 0.6, bush: 0.15, fire: 0.85, reaction: 0.28, tLow: 0.4, tNear: 0.5, tThreat: 0.4, tCard: 0.3, sLead: 0.3, sManual: 0.4, bait: 0.2 },
  hard:   { dist: 320, approach: 0.6,  strafe: 1.0,  dodge: 0.6,  lead: 0.7, acc: 0.7,  superHp: 0.45, bush: 0.2, fire: 1.1, reaction: 0.16, tLow: 0.6, tNear: 0.4, tThreat: 0.5, tCard: 0.2, sLead: 0.6, sManual: 0.7, bait: 0.45 },
};
export const ladderDifficulty = (trophies) => trophies < 40 ? 'easy' : trophies < 140 ? 'normal' : 'hard';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export class StatsRecorder {
  constructor(brawler) {
    this.brawler = brawler;
    this.t = { alive: 0, combat: 0, bush: 0 };
    this.distSum = 0; this.distN = 0;
    this.toward = 0; this.away = 0;
    this.latSign = 0; this.flips = 0;
    this.threats = new Map(); this.dodged = 0; this.threatN = 0;
    this.leadSum = 0; this.leadN = 0;
    this.attacks = 0; this.attackHits = new Set();
    this.superHp = []; this.combatAttacks = 0;
    this.autoAim = false;   // auto-fire matches don't overwrite your old aim data (acc / lead)
    this.pick = { n: 0, low: 0, near: 0, threat: 0, card: 0 };
    this.sup = { n: 0, manual: 0, leadSum: 0, leadN: 0 };
    this.baitN = 0;
  }
  // which enemy did I shoot, out of the ones I could have shot?
  onTarget(me, target, options, threat) {
    if (!target || options.length < 2) return;
    const P = this.pick; P.n++;
    const frac = (o) => o.hp / o.maxHp, dist = (o) => Math.hypot(o.x - me.x, o.y - me.y);
    if (options.every((o) => frac(target) <= frac(o) + 0.02)) P.low++;
    if (options.every((o) => dist(target) <= dist(o) + 1)) P.near++;
    if (threat && target === threat) P.threat++;
    if (target.isTemp) P.card++;
  }
  // a Super: was it dragged (manual) and how far did it lead the target?
  onSuperAim(me, foe, dir, manual) {
    const S = this.sup; S.n++;
    if (!manual) return;
    S.manual++;
    if (!foe || !foe.alive) return;
    const dx = foe.x - me.x, dy = foe.y - me.y, d = Math.hypot(dx, dy);
    const a0 = Math.atan2(dy, dx), a1 = Math.atan2(dy + foe.vy * 0.5, dx + foe.vx * 0.5);
    const span = angDiff(a1, a0);
    if (d > 900 || Math.abs(span) < 0.05) return;
    S.leadSum += clamp(angDiff(dir, a0) / span, -0.5, 1.5); S.leadN++;
  }
  onBait() { this.baitN++; }
  // called every frame for the recorded human
  sample(dt, me, enemy, enemyBullets) {
    if (!me.alive) return;
    this.t.alive += dt;
    if (me.inBush) this.t.bush += dt;
    if (!enemy.alive) return;
    const dx = enemy.x - me.x, dy = enemy.y - me.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > 1000) return;
    this.t.combat += dt;
    this.distSum += d * dt; this.distN += dt;
    const ux = dx / d, uy = dy / d;
    const radial = me.vx * ux + me.vy * uy;
    const lateral = -me.vx * uy + me.vy * ux;
    const s = me.speed;
    if (radial > 0.3 * s) this.toward += dt; else if (radial < -0.3 * s) this.away += dt;
    const sign = lateral > 0.35 * s ? 1 : lateral < -0.35 * s ? -1 : 0;
    if (sign !== 0) { if (this.latSign !== 0 && sign !== this.latSign) this.flips++; this.latSign = sign; }
    // dodge: bullets that would hit within 0.6s
    for (const b of enemyBullets) {
      if (this.threats.has(b.id)) continue;
      const rx = me.x - b.x, ry = me.y - b.y;
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const bx = b.vx / sp, by = b.vy / sp;
      const along = rx * bx + ry * by;
      if (along <= 0 || along / sp > 0.6) continue;
      const perp = Math.abs(-rx * by + ry * bx);
      if (perp > me.r + 14) continue;
      this.threats.set(b.id, { t: 0, perpSum: 0, bx, by });
    }
    for (const [id, th] of this.threats) {
      if (th.done) continue;
      th.t += dt;
      th.perpSum += Math.abs(-me.vx * th.by + me.vy * th.bx) * dt;
      if (th.t >= 0.25) {
        th.done = true; this.threatN++;
        if (th.perpSum / th.t > 0.5 * s) this.dodged++;
      }
    }
  }
  onAttack(me, enemy, dir, attackId, bulletSpeed, inRange) {
    this.attacks++;
    if (inRange) this.combatAttacks++;
    if (!enemy.alive) return;
    const dx = enemy.x - me.x, dy = enemy.y - me.y;
    const d = Math.hypot(dx, dy);
    if (d > 1000) return;
    const a0 = Math.atan2(dy, dx);
    const tt = d / bulletSpeed;
    const a1 = Math.atan2(dy + enemy.vy * tt, dx + enemy.vx * tt);
    const span = angDiff(a1, a0);
    if (Math.abs(span) < 0.05) return; // target not crossing — lead undefined
    this.leadSum += clamp(angDiff(dir, a0) / span, -0.5, 1.5); this.leadN++;
  }
  onHit(attackId) { this.attackHits.add(attackId); }
  onSuper(enemyHpFrac) { this.superHp.push(enemyHpFrac); }

  finish() {
    if (this.t.alive < 15 || this.distN < 5) return null; // too little data
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const radialT = this.toward + this.away;
    return {
      brawler: this.brawler,
      dist: this.distSum / this.distN,
      approach: radialT > 1 ? this.toward / radialT : 0.5,
      strafe: this.flips / Math.max(1, this.t.combat),
      dodge: this.threatN >= 3 ? this.dodged / this.threatN : null,
      lead: !this.autoAim && this.leadN >= 3 ? this.leadSum / this.leadN : null,
      acc: !this.autoAim && this.attacks >= 3 ? this.attackHits.size / this.attacks : null,
      superHp: this.superHp.length ? avg(this.superHp) : null,
      bush: this.t.bush / this.t.alive,
      fire: this.combatAttacks / Math.max(1, this.t.combat),
      tLow: this.pick.n >= 3 ? this.pick.low / this.pick.n : null,
      tNear: this.pick.n >= 3 ? this.pick.near / this.pick.n : null,
      tThreat: this.pick.n >= 3 ? this.pick.threat / this.pick.n : null,
      tCard: this.pick.n >= 3 ? this.pick.card / this.pick.n : null,
      sLead: this.sup.leadN >= 1 ? clamp(this.sup.leadSum / this.sup.leadN, 0, 1.3) : null,
      sManual: this.sup.n >= 1 ? this.sup.manual / this.sup.n : null,
      bait: clamp(this.baitN / Math.max(1, this.t.combat / 20), 0, 1),
    };
  }
}

// Weighted rolling average of the last 5 matches (newest weighs most).
export function pushHistory(profile, rec) {
  if (!rec) return;
  profile.cloneHistory = [rec, ...(profile.cloneHistory || [])].slice(0, 5);
}
export function cloneStyle(history) {
  if (!history || !history.length) return null;
  const W = [5, 4, 3, 2, 1];
  const out = {};
  for (const k of ALL_KEYS) { // old saves have no NEW_KEYS: those fall back to the normal preset
    let s = 0, w = 0;
    history.forEach((h, i) => { if (h[k] != null && isFinite(h[k])) { s += h[k] * W[i]; w += W[i]; } });
    out[k] = w ? s / w : PRESETS.normal[k];
  }
  const counts = {};
  history.forEach((h) => { counts[h.brawler] = (counts[h.brawler] || 0) + 1; });
  out.brawler = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  out.matches = history.length;
  out.reaction = clamp(0.4 - out.acc * 0.3, 0.14, 0.4);
  return out;
}

// ---------- Share link codec ----------
// bytes: version, brawler, 9 stat bytes, then the name in UTF-8.
// v2 adds the 7 portrait keys after the 9 original ones; v1 links still decode.
const SCALE = { dist: 4, approach: 1 / 255, strafe: 1 / 85, dodge: 1 / 255, lead: 1 / 170, acc: 1 / 255, superHp: 1 / 255, bush: 1 / 255, fire: 1 / 85,
  tLow: 1 / 255, tNear: 1 / 255, tThreat: 1 / 255, tCard: 1 / 255, sLead: 1 / 170, sManual: 1 / 255, bait: 1 / 255 };
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function encodeClone(name, style) {
  const bytes = [2, Math.max(0, BRAWLER_IDS.indexOf(style.brawler))];
  for (const k of ALL_KEYS) bytes.push(clamp(Math.round((style[k] ?? PRESETS.normal[k]) / SCALE[k]), 0, 255));
  const nb = new TextEncoder().encode((name || 'Player').slice(0, 16));
  return b64url([...bytes, ...nb.slice(0, 24)]);
}
export function decodeClone(code) {
  try {
    const b = unb64url(code);
    const keys = b[0] === 1 ? STAT_KEYS : b[0] === 2 ? ALL_KEYS : null;
    if (!keys || b.length < 2 + keys.length) return null;
    const style = { brawler: BRAWLER_IDS[b[1]] || 'blaster' };
    keys.forEach((k, i) => { style[k] = b[2 + i] * SCALE[k]; });
    for (const k of NEW_KEYS) if (style[k] == null) style[k] = PRESETS.normal[k];
    style.reaction = clamp(0.4 - style.acc * 0.3, 0.14, 0.4);
    const name = new TextDecoder().decode(b.slice(2 + keys.length)) || 'Player';
    return { name, style };
  } catch (e) { return null; }
}
