// The arena match: simulation + rendering + game feel.
import { BRAWLERS, ARENA, WALLS, BUSHES, SPAWNS, MATCH, levelMult } from './data.js';
import { BotBrain } from './ai.js';
import { StatsRecorder } from './clone.js';
import { ENERGY, CLONE_LIFE, CLONE_HP, costOf } from './cards.js';
import { sfx } from './audio.js';
import { makeTextures, TEX_SCALE } from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let BID = 1;
let AID = 1;

class Fighter {
  // kind: 'hero' (respawns, scores KOs) or 'clone' (deployed from a card, temporary)
  constructor(team, brawlerId, level, name, kind = 'hero') {
    this.team = team; this.def = BRAWLERS[brawlerId]; this.name = name; this.level = level; this.kind = kind;
    const m = levelMult(level);
    this.maxHp = Math.round(this.def.hp * m * (kind === 'clone' ? CLONE_HP : 1)); this.dmgMult = m;
    this.speed = this.def.speed; this.rangeMult = 1;
    this.r = this.def.id === 'brute' ? 26 : this.def.id === 'lancer' ? 21 : 23;
    this.kos = 0;
    this.reset();
  }
  reset() {
    const sp = SPAWNS[this.team];
    this.x = sp.x; this.y = sp.y; this.vx = 0; this.vy = 0;
    this.hp = this.maxHp; this.alive = true; this.respawnT = 0;
    this.ammo = this.def.ammo; this.reloadT = 0; this.attackCd = 0;
    this.superCharge = this.superCharge || 0;
    this.aim = this.team === 0 ? 0 : Math.PI;
    this.lastDmgT = -99; this.lastAtkT = -99; this.revealT = 0;
    this.burst = []; this.dash = null; this.inBush = false; this.flashT = 0;
    this.spawnShield = 1.2;
  }
  canAttack() { return this.alive && this.attackCd <= 0 && !this.dash && this.burst.length === 0 && this.ammo >= 1; }
  superReady() { return this.alive && this.superCharge >= 1 && !this.dash; }
}

export class ArenaScene extends Phaser.Scene {
  constructor() { super('arena'); }

  init(cfg) { this.cfg = cfg; }

  create() {
    const cfg = this.cfg;
    if (!this.textures.exists('floor')) makeTextures(this);
    this.now = 0; this.clock = MATCH.time;
    this.state = 'countdown'; this.countT = 3.6; this.lastCount = 4;
    this.slowT = 0; this.bullets = []; this.fx = []; this.ended = false; this.done = false; this.paused = false;
    this.score = [0, 0];

    // world
    this.cameras.main.setBackgroundColor('#2b2d42');
    this.add.rectangle(ARENA.w / 2, ARENA.h / 2, ARENA.w + 60, ARENA.h + 60, 0x1d1f30).setDepth(-20);
    this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w, ARENA.h, 'floor').setDepth(-10);
    this.drawBorder();
    for (const w of WALLS) this.drawWall(w);
    this.bushGfx = BUSHES.map((b) => this.drawBush(b));

    this.aimG = this.add.graphics().setDepth(2500);
    this.teleG = this.add.graphics().setDepth(-5);

    // fighters
    const me = new Fighter(0, cfg.player.brawler, cfg.player.level, cfg.player.name);
    const foe = new Fighter(1, cfg.enemy.brawler, cfg.enemy.level, cfg.enemy.name);
    me.brain = cfg.autopilot ? new BotBrain(cfg.autopilot) : null;
    foe.brain = new BotBrain(cfg.enemy.style);
    this.fighters = [me, foe];
    this.player = me; this.enemy = foe;
    for (const f of this.fighters) this.makeFighterView(f);
    this.recorder = cfg.record ? new StatsRecorder(cfg.player.brawler) : null;

    // clone cards: energy + hands (team 0 = me, team 1 = opponent)
    this.energy = [ENERGY.start, ENERGY.start];
    this.hands = [(cfg.deck || []).map((c) => ({ ...c, cost: costOf(c) })), (cfg.enemyDeck || []).map((c) => ({ ...c, cost: costOf(c) }))];
    this.waiting = [[], []];   // cards whose clone is on the field; they rejoin the hand when it leaves
    this.oppDeployT = 6;       // opponent waits a bit before its first card
    this.deployed = [0, 0];
    this.halfG = this.add.graphics().setDepth(-6);

    // effects
    this.sparks = this.add.particles(0, 0, 'spark', { lifespan: 320, speed: { min: 80, max: 320 }, scale: { start: 0.7, end: 0 }, blendMode: 'ADD', emitting: false }).setDepth(4500);
    this.smoke = this.add.particles(0, 0, 'smoke', { lifespan: 700, speed: { min: 20, max: 120 }, scale: { start: 1.2, end: 3 }, alpha: { start: 0.5, end: 0 }, tint: 0x555566, emitting: false }).setDepth(4400);
    this.fire = this.add.particles(0, 0, 'smoke', { lifespan: 420, speed: { min: 60, max: 360 }, scale: { start: 1.4, end: 0.2 }, alpha: { start: 1, end: 0 }, tint: [0xffd23f, 0xff8a3d, 0xff4d5e], blendMode: 'ADD', emitting: false }).setDepth(4450);
    this.leaves = this.add.particles(0, 0, 'leaf', { lifespan: 600, speed: { min: 40, max: 160 }, rotate: { min: 0, max: 360 }, scale: { start: 1, end: 0.4 }, gravityY: 200, emitting: false }).setDepth(3100);
    this.chips = this.add.particles(0, 0, 'chip', { lifespan: 380, speed: { min: 60, max: 220 }, scale: { start: 0.9, end: 0.2 }, rotate: { min: 0, max: 360 }, emitting: false }).setDepth(4300);
    this.dmgPool = [];
    for (let i = 0; i < 18; i++) {
      const t = this.add.text(0, 0, '', { fontFamily: 'Lilita One, Arial Black, sans-serif', fontSize: '28px', color: '#fff', stroke: '#14142a', strokeThickness: 6 })
        .setOrigin(0.5).setDepth(5000).setVisible(false).setResolution(2);
      this.dmgPool.push(t);
    }

    // camera
    const cam = this.cameras.main;
    cam.setBounds(-150, -150, ARENA.w + 300, ARENA.h + 300);
    cam.startFollow(this.playerView.body, false, 0.1, 0.1);
    cam.centerOn(me.x, me.y);
    this.fitCamera();
    this.scale.on('resize', this.fitCamera, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitCamera, this));

    this.hud = cfg.hud; this.controls = cfg.controls;
    this.hud.setNames(me.name, foe.name);
    this.hud.setHand && this.hud.setHand(this);
    window.__doppel.scene = this;
  }
  get playerView() { return this.player.view; }

  fitCamera() {
    const cam = this.cameras.main;
    const W = this.scale.width, H = this.scale.height;
    cam.setZoom(Math.max(H / 600, W / 1500));
  }

  // ---------- drawing ----------
  drawBorder() {
    const g = this.add.graphics().setDepth(-4);
    const t = 26;
    g.fillStyle(0x14142a, 1);
    g.fillRect(-t, -t, ARENA.w + 2 * t, t); g.fillRect(-t, ARENA.h, ARENA.w + 2 * t, t);
    g.fillRect(-t, 0, t, ARENA.h); g.fillRect(ARENA.w, 0, t, ARENA.h);
    g.fillStyle(0x5b6c8f, 1);
    g.fillRect(-t + 4, -t + 4, ARENA.w + 2 * t - 8, t - 8); g.fillRect(-t + 4, ARENA.h + 4, ARENA.w + 2 * t - 8, t - 8);
    g.fillRect(-t + 4, 0, t - 8, ARENA.h); g.fillRect(ARENA.w + 4, 0, t - 8, ARENA.h);
    // centre marking
    g.lineStyle(4, 0xffffff, 0.18); g.strokeCircle(ARENA.w / 2, ARENA.h / 2, 120);
    g.lineBetween(ARENA.w / 2, 0, ARENA.w / 2, ARENA.h / 2 - 120); g.lineBetween(ARENA.w / 2, ARENA.h / 2 + 120, ARENA.w / 2, ARENA.h);
    g.fillStyle(0x3d8bff, 0.22); g.fillCircle(SPAWNS[0].x, SPAWNS[0].y, 60); g.lineStyle(4, 0x3d8bff, 0.6); g.strokeCircle(SPAWNS[0].x, SPAWNS[0].y, 60);
    g.fillStyle(0xff4d5e, 0.22); g.fillCircle(SPAWNS[1].x, SPAWNS[1].y, 60); g.lineStyle(4, 0xff4d5e, 0.6); g.strokeCircle(SPAWNS[1].x, SPAWNS[1].y, 60);
  }
  drawWall(w) {
    const g = this.add.graphics().setDepth(w.y + w.h);
    const lift = 14;
    g.fillStyle(0x000000, 0.25); g.fillRoundedRect(w.x + 6, w.y + 8, w.w, w.h, 6);
    g.fillStyle(0x14142a, 1); g.fillRoundedRect(w.x - 3, w.y - lift - 3, w.w + 6, w.h + lift + 6, 8);
    g.fillStyle(0x7a5236, 1); g.fillRoundedRect(w.x, w.y, w.w, w.h, 6); // front face
    g.fillStyle(0xb07a4f, 1); g.fillRoundedRect(w.x, w.y - lift, w.w, w.h, 6); // top
    g.lineStyle(2, 0x8a5a38, 1);
    const step = 26;
    if (w.w >= w.h) for (let x = w.x + step; x < w.x + w.w - 6; x += step) g.lineBetween(x, w.y - lift + 4, x, w.y - lift + w.h - 4);
    else for (let y = w.y - lift + step; y < w.y - lift + w.h - 6; y += step) g.lineBetween(w.x + 4, y, w.x + w.w - 4, y);
    g.fillStyle(0xd9a273, 0.6); g.fillRoundedRect(w.x + 4, w.y - lift + 3, w.w - 8, 5, 2);
  }
  drawBush(b) {
    const g = this.add.graphics().setDepth(3000);
    let seed = Math.floor(b.x * 7 + b.y * 13);
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const blobs = [];
    for (let x = b.x + 18; x <= b.x + b.w - 14; x += 26) for (let y = b.y + 18; y <= b.y + b.h - 14; y += 26) blobs.push([x + rnd() * 6 - 3, y + rnd() * 6 - 3, 20 + rnd() * 6]);
    g.fillStyle(0x14142a, 1); for (const [x, y, r] of blobs) g.fillCircle(x, y, r + 3);
    g.fillStyle(0x2e7d32, 1); for (const [x, y, r] of blobs) g.fillCircle(x, y, r);
    g.fillStyle(0x43a047, 1); for (const [x, y, r] of blobs) g.fillCircle(x - 3, y - 4, r * 0.75);
    g.fillStyle(0x81c784, 1); for (const [x, y, r] of blobs) g.fillCircle(x - 7, y - 8, r * 0.28);
    return g;
  }
  makeFighterView(f) {
    const blue = f.team === 0;
    const v = {};
    v.ring = this.add.image(0, 0, blue ? 'ring_blue' : 'ring_red').setScale(TEX_SCALE * (f.r / 23));
    v.shadow = this.add.image(0, 0, 'shadow').setScale(TEX_SCALE * (f.r / 20));
    v.body = this.add.image(0, 0, 'body_' + f.def.id).setScale(TEX_SCALE).setOrigin(0.4, 0.5);
    v.bars = this.add.graphics().setDepth(3500);
    v.label = this.add.text(0, 0, f.name, { fontFamily: 'Lilita One, Arial Black, sans-serif', fontSize: '17px', color: blue ? '#bfe0ff' : '#ffd0d4', stroke: '#14142a', strokeThickness: 5 }).setOrigin(0.5, 1).setDepth(3500).setResolution(2);
    f.view = v;
  }

  // ---------- geometry ----------
  blockedAt(x, y, r) {
    if (x < r || y < r || x > ARENA.w - r || y > ARENA.h - r) return true;
    for (const w of WALLS) {
      const cx = clamp(x, w.x, w.x + w.w), cy = clamp(y, w.y, w.y + w.h);
      if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true;
    }
    return false;
  }
  collide(f) {
    for (let k = 0; k < 2; k++) for (const w of WALLS) {
      const cx = clamp(f.x, w.x, w.x + w.w), cy = clamp(f.y, w.y, w.y + w.h);
      const dx = f.x - cx, dy = f.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= f.r * f.r) continue;
      if (d2 > 0.0001) { const d = Math.sqrt(d2); f.x += dx / d * (f.r - d); f.y += dy / d * (f.r - d); }
      else { // centre inside: push out along the shortest axis
        const opts = [[w.x - f.r - f.x, 0], [w.x + w.w + f.r - f.x, 0], [0, w.y - f.r - f.y], [0, w.y + w.h + f.r - f.y]];
        opts.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        f.x += opts[0][0]; f.y += opts[0][1];
      }
    }
    f.x = clamp(f.x, f.r, ARENA.w - f.r); f.y = clamp(f.y, f.r, ARENA.h - f.r);
  }
  hasLOS(x1, y1, x2, y2) {
    for (const w of WALLS) if (segRect(x1, y1, x2, y2, w)) return false;
    return true;
  }
  inBush(x, y) { return BUSHES.some((b) => x > b.x + 6 && x < b.x + b.w - 6 && y > b.y + 6 && y < b.y + b.h - 6); }
  canSee(viewer, t) {
    if (!t.alive) return false;
    if (!t.inBush || t.revealT > 0) return true;
    return Math.hypot(t.x - viewer.x, t.y - viewer.y) < 150;
  }
  // team vision: a team sees whatever any of its living members sees
  teamSees(team, t) {
    if (t.team === team) return t.alive;
    for (const f of this.fighters) if (f.team === team && f.alive && this.canSee(f, t)) return true;
    return false;
  }
  enemiesOf(f) { return this.fighters.filter((o) => o.team !== f.team && o.alive); }
  // who should f fight? nearest enemy it can see (heroes win ties); else the enemy hero
  foeFor(f) {
    let best = null, bd = 1e9;
    for (const o of this.fighters) {
      if (o.team === f.team || !o.alive || !this.canSee(f, o)) continue;
      const d = Math.hypot(o.x - f.x, o.y - f.y) - (o.kind === 'hero' ? 60 : 0);
      if (d < bd) { bd = d; best = o; }
    }
    return best || (f.team === 0 ? this.enemy : this.player);
  }

  // ---------- main loop ----------
  update(_, deltaMs) {
    if (this.paused) return;
    const realDt = Math.min(deltaMs / 1000, 0.05);
    let dt = realDt;
    if (this.slowT > 0) { this.slowT -= realDt; dt *= 0.25; }
    const steps = this.cfg.speed || 1;
    for (let i = 0; i < steps; i++) this.step(dt, realDt);
    this.render();
  }

  step(dt, realDt) {
    this.now += dt;
    const input = this.controls.read();
    if (this.state === 'countdown') {
      this.countT -= realDt;
      const n = Math.ceil(this.countT - 0.6);
      if (n !== this.lastCount) { this.lastCount = n; this.hud.banner(n > 0 ? String(n) : 'FIGHT!', n <= 0 ? 'go' : ''); sfx.countdown(n <= 0); }
      if (this.countT <= 0.6) { this.state = 'play'; }
      if (input.events.some((ev) => ev.type === 'deploy')) this.hud.toast('Wait for FIGHT! to deploy');
      this.updateFighters(dt, input, true);
      return;
    }
    if (this.state === 'over') { this.updateFighters(dt, { mx: 0, my: 0, events: [] }, true); this.updateBullets(dt); return; }

    this.clock -= dt;
    for (let t = 0; t < 2; t++) this.energy[t] = Math.min(ENERGY.max, this.energy[t] + dt / ENERGY.every);
    this.opponentCards(dt);
    if (this.cfg.autoDeploy) this.autoDeploy(0);
    for (const ev of input.events) if (ev.type === 'deploy') this.tryDeploy(0, ev.slot, ev.screen ? this.screenToWorld(ev.screen) : null);
    this.updateFighters(dt, input, false);
    this.updateBullets(dt);
    this.updateFx(dt);
    if (this.recorder) this.recorder.sample(dt, this.player, this.foeFor(this.player), this.bullets.filter((b) => b.owner.team === 1));
    if (this.clock <= 0 && !this.ended) this.finish();
  }

  updateFighters(dt, input, frozen) {
    for (const f of [...this.fighters]) {
      if (f.kind === 'clone') {
        if (f.alive && !frozen) f.life -= dt;
        if (f.alive && f.life <= 0) { this.despawn(f, 'expired'); continue; }
        if (!f.alive) continue;
        if (f.dropT > 0) { f.dropT -= dt; if (f.dropT <= 0) this.land(f); continue; } // still dropping in
      }
      if (!f.alive) {
        f.respawnT -= dt;
        if (f === this.player) this.hud.respawn(Math.max(0, f.respawnT));
        if (f.respawnT <= 0 && !this.ended) { f.reset(); this.smoke.explode(10, f.x, f.y); if (f === this.player) this.hud.respawn(null); }
        continue;
      }
      // regen, reload, cooldowns
      f.attackCd -= dt; f.revealT -= dt; f.flashT -= dt; f.spawnShield -= dt;
      if (f.ammo < f.def.ammo) { f.reloadT += dt; if (f.reloadT >= f.def.reload) { f.reloadT = 0; f.ammo++; } }
      if (this.now - f.lastDmgT > 3 && this.now - f.lastAtkT > 3 && f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * 0.1 * dt);

      // controller
      const isHuman = f === this.player && !f.brain;
      let cmd;
      if (isHuman) cmd = this.humanCmd(f, input);
      else cmd = f.brain.think(dt, f, this.foeFor(f), this);
      if (frozen) cmd = { mx: 0, my: 0 };

      // movement
      if (f.dash) {
        f.dash.t -= dt;
        f.vx = Math.cos(f.dash.a) * f.dash.v; f.vy = Math.sin(f.dash.a) * f.dash.v;
        if (f.dash.t <= 0) { this.slam(f); f.dash = null; }
      } else {
        const tvx = cmd.mx * f.speed, tvy = cmd.my * f.speed;
        const k = Math.min(1, dt * 14);
        f.vx += (tvx - f.vx) * k; f.vy += (tvy - f.vy) * k;
      }
      const ox = f.x, oy = f.y;
      f.x += f.vx * dt; f.y += f.vy * dt;
      this.collide(f);
      // use the real displacement as velocity (so walls don't count as "moving")
      if (dt > 0) { f.vx = (f.x - ox) / dt; f.vy = (f.y - oy) / dt; }
      const wasBush = f.inBush;
      f.inBush = this.inBush(f.x, f.y);
      if (f.inBush !== wasBush) this.leaves.explode(6, f.x, f.y);
      if (Math.hypot(f.vx, f.vy) > 30 && !cmd.attack && !cmd.super && !(isHuman && this.controls.aim)) {
        f.aim = lerpAngle(f.aim, Math.atan2(f.vy, f.vx), Math.min(1, dt * 10));
      }
      // burst follow-ups
      if (f.burst.length) {
        f.burst[0].t -= dt;
        if (f.burst[0].t <= 0) { const b = f.burst.shift(); this.spawnBullet(f, b.a, b.id); }
      }
      if (frozen) continue;
      if (cmd.attack != null && f.canAttack()) this.attack(f, cmd.attack);
      if (cmd.super && f.superReady()) this.doSuper(f, cmd.super.angle, cmd.super.dist);
    }
  }

  humanCmd(f, input) {
    const foe = this.foeFor(f);
    const cmd = { mx: input.mx, my: input.my, attack: null, super: null };
    const autoAngle = () => {
      if (foe.alive && this.canSee(f, foe) && Math.hypot(foe.x - f.x, foe.y - f.y) < 1100) return Math.atan2(foe.y - f.y, foe.x - f.x);
      return f.aim;
    };
    for (const ev of input.events) {
      if (ev.type === 'deploy') continue;
      let a;
      if (ev.screen) { const p = this.screenToWorld(ev.screen); a = Math.atan2(p.y - f.y, p.x - f.x); }
      else a = ev.dir == null ? autoAngle() : ev.dir;
      if (ev.type === 'attack') { cmd.attack = a; cmd.auto = ev.dir == null && !ev.screen; }
      else {
        let dist = f.def.super.range;
        if (ev.screen) { const p = this.screenToWorld(ev.screen); dist = Math.hypot(p.x - f.x, p.y - f.y); }
        else if (ev.dir == null && foe.alive && this.canSee(f, foe)) dist = Math.hypot(foe.x - f.x, foe.y - f.y);
        else if (ev.dir != null) dist = f.def.super.range * Math.max(0.15, ev.mag);
        cmd.super = { angle: a, dist: Math.min(dist, f.def.super.range) };
      }
    }
    if (this.controls.aim) {
      const ai = this.controls.aim;
      if (ai.screen) { const p = this.screenToWorld(ai.screen); f.aim = Math.atan2(p.y - f.y, p.x - f.x); }
      else f.aim = ai.angle;
    }
    return cmd;
  }
  screenToWorld(s) {
    const dpr = this.registry.get('dpr') || 1;
    return this.cameras.main.getWorldPoint(s.x * dpr, s.y * dpr);
  }

  // ---------- combat ----------
  attack(f, angle) {
    const A = f.def.attack;
    f.ammo -= 1; f.reloadT = Math.min(f.reloadT, f.def.reload * 0.5);
    f.attackCd = 0.32; f.aim = angle; f.lastAtkT = this.now; f.revealT = 0.9;
    const id = AID++;
    const foe = this.foeFor(f);
    if (f === this.player && this.recorder) {
      const inRange = foe.alive && Math.hypot(foe.x - f.x, foe.y - f.y) < A.range * 1.15;
      this.recorder.onAttack(f, foe, angle, id, A.speed, inRange);
    }
    if (A.kind === 'burst') {
      this.spawnBullet(f, angle + (Math.random() - 0.5) * A.spread, id);
      for (let i = 1; i < A.count; i++) f.burst.push({ t: A.gap, a: angle + (Math.random() - 0.5) * A.spread * 2, id });
    } else if (A.kind === 'shotgun') {
      for (let i = 0; i < A.count; i++) this.spawnBullet(f, angle + (i / (A.count - 1) - 0.5) * A.spread + (Math.random() - 0.5) * 0.06, id);
      if (f === this.player) this.cameras.main.shake(70, 0.003);
    } else this.spawnBullet(f, angle, id);
    sfx.shoot(A.kind);
    // recoil + muzzle flash
    f.vx -= Math.cos(angle) * 60; f.vy -= Math.sin(angle) * 60;
    this.sparks.explode(4, f.x + Math.cos(angle) * (f.r + 22), f.y + Math.sin(angle) * (f.r + 22));
  }
  spawnBullet(f, a, attackId) {
    if (!f.alive) return;
    const A = f.def.attack;
    const blue = f.team === 0;
    const long = f.def.id === 'lancer';
    const key = (blue ? 'bul_blue' : 'bul_red') + (long ? '_long' : '');
    const sx = f.x + Math.cos(a) * (f.r + 10), sy = f.y + Math.sin(a) * (f.r + 10);
    const spr = this.add.image(sx, sy, key).setScale(TEX_SCALE).setRotation(a).setDepth(4000);
    this.bullets.push({ id: BID++, owner: f, x: sx, y: sy, px: sx, py: sy, vx: Math.cos(a) * A.speed, vy: Math.sin(a) * A.speed, left: A.range * f.rangeMult, dmg: A.dmg * f.dmgMult, size: A.size, attackId, spr });
    f.aim = a;
  }
  updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.px = b.x; b.py = b.y;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.left -= Math.hypot(b.vx, b.vy) * dt;
      let dead = b.left <= 0;
      if (!dead && WALLS.some((w) => b.x > w.x && b.x < w.x + w.w && b.y > w.y - 8 && b.y < w.y + w.h)) {
        dead = true; this.chips.explode(4, b.x, b.y); sfx.wall();
      }
      if (!dead && (b.x < 0 || b.y < 0 || b.x > ARENA.w || b.y > ARENA.h)) dead = true;
      if (!dead) {
        const t = this.fighters.find((o) => o.team !== b.owner.team && o.alive && segCircle(b.px, b.py, b.x, b.y, o.x, o.y, o.r + b.size));
        if (t) {
          dead = true;
          this.damage(t, b.dmg, b.owner, Math.atan2(b.vy, b.vx));
          this.chargeSuper(b.owner, b.owner.def.superCharge);
          if (b.owner === this.player && this.recorder) this.recorder.onHit(b.attackId);
          this.sparks.explode(8, b.x, b.y);
        }
      }
      if (dead) { b.spr.destroy(); this.bullets.splice(i, 1); if (b.left <= 0) this.smoke.explode(1, b.x, b.y); }
      else b.spr.setPosition(b.x, b.y);
    }
  }
  chargeSuper(f, amt) {
    const was = f.superCharge >= 1;
    f.superCharge = Math.min(1, f.superCharge + amt);
    if (!was && f.superCharge >= 1 && f === this.player) { sfx.superReady(); this.hud.superFlash(); }
  }
  damage(t, amount, src, angle, opts = {}) {
    if (!t.alive || this.state === 'over') return;
    if (t.spawnShield > 0) amount *= 0.25;
    amount = Math.round(amount);
    t.hp -= amount; t.lastDmgT = this.now; t.revealT = Math.max(t.revealT, 0.6); t.flashT = 0.09;
    if (angle != null) { const kb = opts.kb || 90; t.vx += Math.cos(angle) * kb; t.vy += Math.sin(angle) * kb; }
    this.popNumber(t.x, t.y - t.r - 18, amount, src.team === 0 ? '#ffffff' : '#ff6b7a', opts.big);
    if (t === this.player) { sfx.hurt(); this.cameras.main.shake(110, 0.006); this.hud.hurt(); }
    else sfx.hit();
    if (t.hp <= 0) this.knockout(t, src);
  }
  knockout(t, src) {
    if (t.kind === 'clone') { // clones are not worth a KO, only Super charge
      const hero = src.team === 0 ? this.player : this.enemy;
      this.chargeSuper(hero, 0.5);
      this.despawn(t, 'ko');
      return;
    }
    t.alive = false; t.hp = 0; t.respawnT = MATCH.respawn; t.dash = null; t.burst = [];
    src.kos++; this.score[src.team]++;
    this.hud.score(this.score);
    sfx.ko();
    this.fire.explode(26, t.x, t.y); this.smoke.explode(16, t.x, t.y); this.sparks.explode(20, t.x, t.y);
    this.cameras.main.shake(280, 0.014);
    this.slowT = 0.7;
    const cam = this.cameras.main, z = cam.zoom;
    this.tweens.add({ targets: cam, zoom: z * 1.12, duration: 160, yoyo: true, ease: 'Sine.easeOut' });
    this.hud.banner(src.team === 0 ? 'KNOCKOUT!' : 'KNOCKED OUT', src.team === 0 ? 'good' : 'bad');
    // remove bullets from the dead
    if (this.score[src.team] >= MATCH.koToWin) this.finishSoon();
  }
  finishSoon() { this.ended = true; this.state = 'over'; setTimeout(() => this.finish(true), 900); }

  doSuper(f, angle, dist) {
    const S = f.def.super;
    f.superCharge = 0; f.aim = angle; f.lastAtkT = this.now; f.revealT = 1;
    const foe = this.foeFor(f);
    if (f === this.player && this.recorder && foe.alive) this.recorder.onSuper(foe.hp / foe.maxHp);
    if (f === this.player) this.hud.superUsed();
    sfx.superFire();
    if (S.kind === 'grenade') {
      const d = clamp(dist, 60, S.range);
      const tx = clamp(f.x + Math.cos(angle) * d, 10, ARENA.w - 10), ty = clamp(f.y + Math.sin(angle) * d, 10, ARENA.h - 10);
      const spr = this.add.image(f.x, f.y, 'grenade').setScale(TEX_SCALE).setDepth(4100);
      const sh = this.add.image(f.x, f.y, 'shadow').setScale(0.3).setDepth(-3);
      this.fx.push({ kind: 'grenade', t: 0, T: S.fuse, sx: f.x, sy: f.y, tx, ty, spr, sh, owner: f, S });
    } else if (S.kind === 'beam') {
      this.fx.push({ kind: 'beam', t: 0, T: S.windup, owner: f, a: angle, S, fired: false });
    } else {
      f.dash = { t: S.time, a: angle, v: S.range / S.time };
      this.smoke.explode(8, f.x, f.y);
    }
  }
  slam(f) {
    const S = f.def.super;
    this.fire.explode(18, f.x, f.y); this.smoke.explode(14, f.x, f.y);
    this.ringFx(f.x, f.y, S.radius, 0xff8a3d);
    this.cameras.main.shake(220, 0.012); sfx.explode();
    for (const foe of this.enemiesOf(f)) if (Math.hypot(foe.x - f.x, foe.y - f.y) < S.radius + foe.r) {
      this.damage(foe, S.dmg * f.dmgMult, f, Math.atan2(foe.y - f.y, foe.x - f.x), { kb: 520, big: true });
    }
  }
  ringFx(x, y, r, col) {
    const g = this.add.graphics().setDepth(4200);
    const o = { p: 0 };
    this.tweens.add({ targets: o, p: 1, duration: 380, ease: 'Cubic.easeOut', onUpdate: () => {
      g.clear(); g.lineStyle(10 * (1 - o.p) + 2, col, 1 - o.p); g.strokeCircle(x, y, r * (0.3 + 0.7 * o.p));
    }, onComplete: () => g.destroy() });
  }
  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i];
      e.t += dt;
      const p = Math.min(1, e.t / e.T);
      if (e.kind === 'grenade') {
        const x = e.sx + (e.tx - e.sx) * p, y = e.sy + (e.ty - e.sy) * p;
        const h = Math.sin(p * Math.PI) * 120;
        e.spr.setPosition(x, y - h).setRotation(p * 12).setScale(TEX_SCALE * (1 + h / 160));
        e.sh.setPosition(x, y + 6);
        if (p >= 1) {
          e.spr.destroy(); e.sh.destroy(); this.fx.splice(i, 1);
          this.fire.explode(30, e.tx, e.ty); this.smoke.explode(18, e.tx, e.ty); this.sparks.explode(14, e.tx, e.ty);
          this.ringFx(e.tx, e.ty, e.S.radius, 0xffd23f);
          this.cameras.main.shake(260, 0.013); sfx.explode();
          for (const foe of this.enemiesOf(e.owner)) if (Math.hypot(foe.x - e.tx, foe.y - e.ty) < e.S.radius + foe.r) this.damage(foe, e.S.dmg * e.owner.dmgMult, e.owner, Math.atan2(foe.y - e.ty, foe.x - e.tx), { kb: 300, big: true });
        }
      } else if (e.kind === 'beam') {
        const f = e.owner;
        if (!f.alive) { this.fx.splice(i, 1); continue; }
        if (!e.fired && p >= 1) {
          e.fired = true; e.t = 0; e.T = 0.3;
          const x2 = f.x + Math.cos(e.a) * e.S.range, y2 = f.y + Math.sin(e.a) * e.S.range;
          e.x1 = f.x; e.y1 = f.y; e.x2 = x2; e.y2 = y2;
          for (const foe of this.enemiesOf(f)) if (segCircle(f.x, f.y, x2, y2, foe.x, foe.y, foe.r + e.S.width / 2)) this.damage(foe, e.S.dmg * f.dmgMult, f, e.a, { kb: 260, big: true });
          this.cameras.main.shake(180, 0.01); sfx.explode();
          for (let k = 0; k < 10; k++) this.sparks.explode(2, f.x + Math.cos(e.a) * e.S.range * k / 10, f.y + Math.sin(e.a) * e.S.range * k / 10);
        } else if (e.fired && p >= 1) this.fx.splice(i, 1);
      }
    }
  }

  // ---------- clone cards ----------
  // Place a card's clone for `team` at world point p (or near its hero when p is null).
  tryDeploy(team, slot, p) {
    const hand = this.hands[team], card = hand[slot];
    if (!card || this.state !== 'play') return false;
    if (this.energy[team] < card.cost) { if (team === 0) this.hud.toast(`Need ${card.cost} energy`); return false; }
    const hero = team === 0 ? this.player : this.enemy;
    if (!p) p = { x: hero.x + (team === 0 ? 90 : -90), y: hero.y + (Math.random() - 0.5) * 120 };
    const ownHalf = team === 0 ? p.x <= ARENA.w / 2 : p.x >= ARENA.w / 2;
    if (!ownHalf || p.x < 0 || p.y < 0 || p.x > ARENA.w || p.y > ARENA.h) { if (team === 0) this.hud.toast('Drop clones in your half'); return false; }
    const spot = this.freeSpot(team, p.x, p.y);
    this.energy[team] -= card.cost;
    hand.splice(slot, 1);
    this.waiting[team].push(card);
    this.deploy(team, card, spot.x, spot.y);
    if (team === 0) this.hud.setHand(this);
    return true;
  }
  freeSpot(team, x, y) {
    const lo = team === 0 ? 30 : ARENA.w / 2 + 30, hi = team === 0 ? ARENA.w / 2 - 30 : ARENA.w - 30;
    for (let r = 0; r < 300; r += 20) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = clamp(x + Math.cos(a) * r, lo, hi), py = clamp(y + Math.sin(a) * r, 30, ARENA.h - 30);
      if (!this.blockedAt(px, py, 28)) return { x: px, y: py };
    }
    return { ...SPAWNS[team] };
  }
  deploy(team, card, x, y) {
    const f = new Fighter(team, card.brawler, card.level, card.short || card.name, 'clone');
    f.x = x; f.y = y; f.aim = team === 0 ? 0 : Math.PI;
    f.life = CLONE_LIFE; f.dropT = 0.38; f.card = card; f.spawnShield = 0.8;
    f.brain = new BotBrain(card.style);
    this.fighters.push(f);
    this.makeFighterView(f);
    this.deployed[team]++;
    sfx.deployWhoosh();
    return f;
  }
  // drop-in finished: dust ring + name pop
  land(f) {
    const v = f.view;
    this.smoke.explode(16, f.x, f.y + 10); this.sparks.explode(10, f.x, f.y);
    this.ringFx(f.x, f.y + 8, 90, f.team === 0 ? 0x8fd0ff : 0xff8f8f);
    this.cameras.main.shake(90, 0.004);
    sfx.deployLand();
    v.label.setScale(1.9);
    this.tweens.add({ targets: v.label, scale: 1, duration: 420, ease: 'Back.easeOut' });
  }
  despawn(f, why) {
    f.alive = false;
    if (why === 'ko') { this.fire.explode(14, f.x, f.y); this.sparks.explode(12, f.x, f.y); sfx.hit(); }
    this.smoke.explode(12, f.x, f.y);
    const v = f.view;
    for (const k of ['ring', 'shadow', 'body', 'bars', 'label']) v[k].destroy();
    this.fighters.splice(this.fighters.indexOf(f), 1);
    // the card cycles back to the end of the hand
    const w = this.waiting[f.team], i = w.indexOf(f.card);
    if (i >= 0) { w.splice(i, 1); this.hands[f.team].push(f.card); }
    if (f.team === 0) this.hud.setHand(this);
  }
  // Opponent card AI: deploy when it has the energy and is losing a fight or pushing.
  opponentCards(dt) {
    this.oppDeployT -= dt;
    if (this.oppDeployT > 0) return;
    const hand = this.hands[1];
    if (!hand.length) return;
    const me = this.enemy, P = this.player;
    const afford = hand.map((c, i) => [c, i]).filter(([c]) => c.cost <= this.energy[1]);
    if (!afford.length) return;
    const dist = Math.hypot(P.x - me.x, P.y - me.y);
    const losing = me.alive && P.alive && dist < 600 && me.hp / me.maxHp < 0.6;
    const pushing = me.alive && me.x < ARENA.w * 0.6;
    const threatened = this.fighters.some((f) => f.team === 0 && f.alive && f.x > ARENA.w / 2);
    const full = this.energy[1] >= ENERGY.max - 0.5;
    if (!(losing || pushing || threatened || full)) return;
    const [, slot] = afford[Math.floor(Math.random() * afford.length)];
    const at = me.alive ? { x: Math.max(ARENA.w / 2 + 40, me.x + 40), y: me.y + (Math.random() - 0.5) * 160 } : { x: SPAWNS[1].x - 80, y: SPAWNS[1].y };
    if (this.tryDeploy(1, slot, at)) this.oppDeployT = 2.5 + Math.random() * 2;
  }
  autoDeploy(team) { // test/autopilot helper: same rules, for my side
    const hand = this.hands[team];
    const i = hand.findIndex((c) => c.cost <= this.energy[team]);
    if (i >= 0 && Math.random() < 0.02) this.tryDeploy(team, i, null);
  }

  finish(fromSoon) {
    if (this.done) return;
    this.done = true; this.ended = true; this.state = 'over';
    const [a, b] = this.score;
    const result = a > b ? 'win' : a < b ? 'loss' : 'draw';
    this.hud.banner(result === 'win' ? 'VICTORY!' : result === 'loss' ? 'DEFEAT' : 'DRAW', result === 'win' ? 'good' : result === 'loss' ? 'bad' : '');
    result === 'win' ? sfx.win() : sfx.lose();
    const stats = this.recorder ? this.recorder.finish() : null;
    setTimeout(() => this.cfg.onEnd({ result, score: [a, b], stats, playerKOs: a, raw: this.recorder }), fromSoon ? 1400 : 1800);
  }

  popNumber(x, y, n, color, big) {
    const t = this.dmgPool.find((t) => !t.visible);
    if (!t) return;
    t.setText(String(n)).setColor(color).setPosition(x + (Math.random() - 0.5) * 20, y).setVisible(true).setAlpha(1).setScale(big ? 1.5 : 1);
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, scale: (big ? 1.5 : 1) * 1.15, duration: 750, ease: 'Cubic.easeOut', onComplete: () => t.setVisible(false) });
  }

  // ---------- render ----------
  render() {
    const P = this.player;
    for (const f of this.fighters) {
      const v = f.view;
      const seen = this.teamSees(0, f);
      const vis = f.alive;
      const alpha = !vis ? 0 : seen ? (f.inBush ? (f.team === 0 ? 0.6 : 0.85) : 1) : 0;
      const drop = f.dropT > 0 ? -260 * (f.dropT / 0.38) ** 2 : 0; // falling in from above
      v.body.setPosition(f.x, f.y + drop).setRotation(f.aim).setAlpha(alpha).setDepth(f.y + 1 + (drop ? 3000 : 0));
      v.shadow.setPosition(f.x + 4, f.y + f.r * 0.7).setAlpha(alpha).setDepth(f.y - 1);
      v.ring.setPosition(f.x, f.y).setAlpha(alpha * 0.9).setDepth(f.y - 0.5);
      // walk bob
      const sp = Math.hypot(f.vx, f.vy);
      const sc = f.kind === 'clone' ? 0.9 : 1;
      v.body.setScale(TEX_SCALE * sc * (1 + (drop ? 0.6 * f.dropT / 0.38 : 0) + (sp > 40 ? Math.sin(this.now * 18) * 0.035 : 0)));
      if (f.flashT > 0) v.body.setTintFill(0xffffff); else v.body.clearTint();
      v.label.setPosition(f.x, f.y - f.r - 20 + drop).setAlpha(alpha > 0 ? 1 : 0);
      const g = v.bars; g.clear();
      if (alpha > 0) {
        const w = f.kind === 'clone' ? 54 : 64, x = f.x - w / 2, y = f.y - f.r - 16 + drop;
        g.fillStyle(0x14142a, 1); g.fillRoundedRect(x - 2, y - 2, w + 4, 11, 4);
        g.fillStyle(f.team === 0 ? 0x4cd964 : 0xff4d5e, 1); g.fillRoundedRect(x, y, Math.max(2, w * f.hp / f.maxHp), 7, 3);
        if (f.kind === 'clone') { // time left on the field
          g.fillStyle(0x14142a, 0.8); g.fillRect(x, y + 9, w, 4);
          g.fillStyle(0xffffff, 0.9); g.fillRect(x, y + 9, w * Math.max(0, f.life) / CLONE_LIFE, 4);
        }
        if (f === P) {
          const aw = (w - 4) / 3;
          for (let k = 0; k < 3; k++) {
            const fill = k < f.ammo ? 1 : k === Math.floor(f.ammo) ? f.reloadT / f.def.reload : 0;
            g.fillStyle(0x14142a, 1); g.fillRect(x + k * (aw + 2) - 1, f.y + f.r + 10, aw + 2, 8);
            g.fillStyle(0xffa726, 1); g.fillRect(x + k * (aw + 2), f.y + f.r + 11, aw * fill, 6);
          }
        }
      }
    }
    // bushes go see-through when the player hides inside
    BUSHES.forEach((b, i) => {
      const inside = P.alive && P.x > b.x && P.x < b.x + b.w && P.y > b.y && P.y < b.y + b.h;
      this.bushGfx[i].setAlpha(inside ? 0.55 : 1);
    });
    // bullets from hidden shooters still show (firing reveals you)
    // aim indicator
    const g = this.aimG; g.clear();
    const aim = this.controls.aim;
    // my half lights up while a card is being dragged
    this.halfG.clear();
    if (this.dragging) { this.halfG.fillStyle(0x3d8bff, 0.16); this.halfG.fillRect(0, 0, ARENA.w / 2, ARENA.h); this.halfG.lineStyle(4, 0x8fd0ff, 0.7); this.halfG.lineBetween(ARENA.w / 2, 0, ARENA.w / 2, ARENA.h); }
    if (aim && P.alive && !P.brain) {
      const a = P.aim;
      if (aim.kind === 'super') {
        const S = P.def.super;
        if (S.kind === 'grenade') {
          const d = S.range * Math.max(0.15, aim.mag || 1);
          g.fillStyle(0xffd23f, 0.25); g.fillCircle(P.x + Math.cos(a) * d, P.y + Math.sin(a) * d, S.radius);
          g.lineStyle(3, 0xffd23f, 0.8); g.strokeCircle(P.x + Math.cos(a) * d, P.y + Math.sin(a) * d, S.radius);
        } else this.drawAimLine(g, P, a, S.kind === 'beam' ? S.range : S.range, S.kind === 'beam' ? S.width : P.r * 2, 0xffd23f);
      } else {
        const A = P.def.attack;
        if (A.kind === 'shotgun') {
          g.fillStyle(0xffffff, 0.22);
          g.slice(P.x, P.y, A.range, a - A.spread / 2, a + A.spread / 2); g.fillPath();
        } else this.drawAimLine(g, P, a, A.range, 14, 0xffffff);
      }
    }
    this.hud.tick(this);
  }
  drawAimLine(g, P, a, len, w, col) {
    const c = Math.cos(a), s = Math.sin(a), nx = -s * w / 2, ny = c * w / 2;
    g.fillStyle(col, 0.25);
    g.fillPoints([{ x: P.x + nx, y: P.y + ny }, { x: P.x + c * len + nx, y: P.y + s * len + ny }, { x: P.x + c * len - nx, y: P.y + s * len - ny }, { x: P.x - nx, y: P.y - ny }], true);
  }
}

function lerpAngle(a, b, t) { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + d * t; }
function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  let t = l2 ? ((cx - x1) * dx + (cy - y1) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  const px = x1 + dx * t - cx, py = y1 + dy * t - cy;
  return px * px + py * py < r * r;
}
function segRect(x1, y1, x2, y2, w) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy], q = [x1 - w.x, w.x + w.w - x1, y1 - w.y, w.y + w.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; }
    else { const t = q[i] / p[i]; if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
  }
  return true;
}
