// The arena match: simulation + rendering + game feel.
import { BRAWLERS, ARENA, WALLS, BUSHES, SPAWNS, MATCH, CORE, levelMult, setArena, TRAP, trapsFor, survivalTrap, FWD, ownHalf } from './data.js';
import { BotBrain } from './ai.js';
import { StatsRecorder } from './clone.js';
import { ENERGY, CLONE_LIFE, CLONE_HP, costOf, rarityOf, RARITY_MULT, POOL, HAND_SIZE } from './cards.js';
import { sfx } from './audio.js';
import { makeTextures, TEX_SCALE } from './textures.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// temporary fighters (card clones, survival waves, phantom decoys) never respawn or score
const TEMP = new Set(['clone', 'wave', 'decoy']);
export const isTemp = (f) => TEMP.has(f.kind);
let BID = 1;
let AID = 1;

class Fighter {
  // kind: 'hero' / 'mate' (respawn, KOs score) or 'clone' / 'wave' / 'decoy' (temporary)
  constructor(team, brawlerId, level, name, kind = 'hero', mult = 1) {
    this.team = team; this.def = BRAWLERS[brawlerId]; this.name = name; this.level = level; this.kind = kind;
    const m = levelMult(level) * mult;
    this.maxHp = Math.round(this.def.hp * m * (TEMP.has(kind) ? CLONE_HP : 1)); this.dmgMult = m;
    this.speed = this.def.speed; this.rangeMult = 1;
    this.r = this.def.id === 'brute' ? 26 : this.def.id === 'lancer' || this.def.id === 'phantom' ? 21 : 23;
    this.isTemp = TEMP.has(kind); this.spawnDx = 0; this.stunT = 0; this.slowT = 0; this.knock = null; this.trapCd = {}; this.shield = 0; this.shieldT = 0; this.invisT = 0;
    this.kos = 0;
    this.reset();
  }
  reset() {
    const sp = SPAWNS[this.team];
    this.x = sp.x + this.spawnDx; this.y = sp.y; this.vx = 0; this.vy = 0; this.slowT = 0; this.knock = null;
    this.stunT = 0; this.shield = 0; this.shieldT = 0;
    this.hp = this.maxHp; this.alive = true; this.respawnT = 0;
    this.ammo = this.def.ammo; this.reloadT = 0; this.attackCd = 0;
    this.superCharge = this.superCharge || 0;
    this.aim = this.team === 0 ? -Math.PI / 2 : Math.PI / 2; // portrait: I face up, they face down
    this.lastDmgT = -99; this.lastAtkT = -99; this.revealT = 0;
    this.burst = []; this.dash = null; this.inBush = false; this.flashT = 0;
    this.spawnShield = 1.2;
  }
  canAttack() { return this.alive && this.attackCd <= 0 && !this.dash && this.burst.length === 0 && this.ammo >= 1 && !(this.stunT > 0); }
  superReady() { return this.alive && this.superCharge >= 1 && !this.dash && !(this.stunT > 0); }
}

export class ArenaScene extends Phaser.Scene {
  constructor() { super('arena'); }

  init(cfg) { this.cfg = cfg; }

  create() {
    const cfg = this.cfg;
    this.hud = cfg.hud; this.controls = cfg.controls;
    setArena(cfg.arena || 'classic');
    this.mode = cfg.gameMode || 'duel'; // duel | duo | survival | core | tutorial
    if (!this.textures.exists('glow')) makeTextures(this);
    this.glowOn = cfg.glow !== false;
    this.now = 0; this.clock = cfg.time || MATCH.time; this.koToWin = cfg.koToWin || MATCH.koToWin;
    this.pstats = { attacks: 0, supers: 0, deploys: 0, moved: 0, kos: 0 }; // what the human did (tutorial + quests)
    this.state = 'countdown'; this.countT = 3.6; this.lastCount = 4;
    this.slowT = 0; this.hitStop = 0; this.bullets = []; this.fx = []; this.ended = false; this.done = false; this.paused = false;
    this.score = [0, 0];

    // world
    this.cameras.main.setBackgroundColor('#05060f');
    // dim floor outside the walls, so the space below my spawn (camera keeps me 35% up) isn't a black band
    this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w + 800, ARENA.h + 1600, 'tile_floor').setDepth(-21).setTint(0x1e2340).setAlpha(0.9);
    this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w + 800, ARENA.h + 1600, 'grid').setDepth(-20.5).setAlpha(0.05).setBlendMode('ADD');
    this.add.rectangle(ARENA.w / 2, ARENA.h / 2, ARENA.w + 60, ARENA.h + 60, 0x070912).setDepth(-20);
    this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w, ARENA.h, 'tile_floor').setDepth(-10).setTint(0x5d6688);
    // faint animated neon grid
    this.grid = this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w, ARENA.h, 'grid').setDepth(-9).setAlpha(0.1).setBlendMode('ADD');
    this.scanBand = this.glowOn ? this.add.tileSprite(ARENA.w / 2, ARENA.h / 2, ARENA.w, ARENA.h, 'scan').setDepth(-8).setBlendMode('ADD').setTileScale(ARENA.w / 8, 3) : null;
    this.drawBorder();
    for (const w of WALLS) this.drawWall(w);
    this.bushGfx = BUSHES.map((b) => this.drawBush(b));

    // traps (more on higher-trophy ladders; Survival adds one per wave)
    this.traps = trapsFor(cfg.arena || 'classic', cfg.trapTier);
    this.trapG = this.add.graphics().setDepth(-4);
    this.laserG = this.add.graphics().setDepth(2600); if (this.glowOn) this.laserG.setBlendMode('ADD');
    this.trapSrc = { team: -1, kind: 'trap', name: 'trap', def: {}, kos: 0 };
    this.aimG = this.add.graphics().setDepth(2500);
    this.teleG = this.add.graphics().setDepth(-5);

    // fighters
    const me = new Fighter(0, cfg.player.brawler, cfg.player.level, cfg.player.name);
    const foe = new Fighter(1, cfg.enemy.brawler, cfg.enemy.level, cfg.enemy.name);
    me.brain = cfg.autopilot ? new BotBrain(cfg.autopilot, cfg.player.brawler) : null;
    me.skin = cfg.player.skin || null;
    foe.brain = new BotBrain(cfg.enemy.style, cfg.enemy.brawler);
    this.fighters = [me, foe];
    this.player = me; this.enemy = foe;
    if (this.mode === 'duo') { // Mirror Duo: each side gets a permanent clone teammate
      me.spawnDx = -70; foe.spawnDx = 70;
      for (const [t, m] of [[0, cfg.mate], [1, cfg.enemyMate]]) {
        const f = new Fighter(t, m.brawler, m.level, m.name, 'mate');
        f.spawnDx = t === 0 ? 70 : -70; f.brain = new BotBrain(m.style, m.brawler); f.labelColor = t === 0 ? '#d7b8ff' : '#ffc6f0';
        this.fighters.push(f);
      }
      for (const f of this.fighters) f.reset();
      [this.mate, this.enemyMate] = this.fighters.slice(2);
    }
    if (this.mode === 'survival') { // no enemy hero: waves of clones instead
      foe.alive = false; foe.respawnT = Infinity; foe.hp = 0;
      this.wave = 0; this.waveT = 2.5; this.lives = 3; this.waveKills = 0;
    }
    if (this.mode === 'core') { this.objective = CORE; this.control = [0, 0]; this.coreG = this.add.graphics().setDepth(-4); }
    for (const f of this.fighters) this.makeFighterView(f);
    this.healG = this.add.graphics().setDepth(2600); if (this.glowOn) this.healG.setBlendMode('ADD');
    this.recorder = cfg.record ? new StatsRecorder(cfg.player.brawler) : null;
    if (this.recorder) this.recorder.autoAim = true;

    // clone cards: energy + hands (team 0 = me, team 1 = opponent)
    this.energy = [ENERGY.start, ENERGY.start];
    // Clash Royale cycle: 4 cards in hand, the rest queue up; a played card goes to the back of the queue
    const prep = (d) => (d || []).map((c) => ({ ...c, cost: costOf(c) }));
    const d0 = prep(cfg.deck), d1 = prep(cfg.enemyDeck);
    this.hands = [d0.slice(0, HAND_SIZE), d1.slice(0, HAND_SIZE)];
    this.queue = [d0.slice(HAND_SIZE), d1.slice(HAND_SIZE)];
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
    // generous bounds so I can stay ~35% up from the card tray even at my spawn
    cam.setBounds(-200, -700, ARENA.w + 400, ARENA.h + 1400);
    this.combatCam = cfg.combatCam !== false; this.shakeOn = cfg.shake !== false;
    this.camK = 0; this.combatT = 9; this.camTarget = null; this.forceCombat = null;
    this.tiltM = new DOMMatrix(); this.tiltInv = new DOMMatrix(); this._tiltCss = '';
    this.fitCamera();
    this.camC = null; this.updateCamera(0);
    this.events.once('shutdown', () => { this.game.canvas.style.transform = ''; });
    this._onResize = () => setTimeout(() => { if (this.sys.isActive() && this.cameras.main) this.fitCamera(); }, 60);
    this.scale.on('resize', this._onResize);
    this.events.once('shutdown', () => this.scale.off('resize', this._onResize));

    this.hud = cfg.hud; this.controls = cfg.controls;
    this.hud.setNames(me.name, foe.name);
    this.hud.setMode && this.hud.setMode(this);
    this.hud.setHand && this.hud.setHand(this);
    if (this.hud.view) { this.viewBox = this.hud.view(); this.camC = null; this.updateCamera(0); } // re-measure now the tray has cards
    window.__doppel.scene = this;
  }
  get playerView() { return this.player.view; }

  // ~640 world px across the phone (about as far ahead as the landscape view showed)
  fitCamera() {
    const W = this.scale.width;
    this.baseZoom = W / 640;
    this.cameras.main.setZoom(this.baseZoom * (1 + 0.2 * (this.camK || 0)));
    const v = this.hud.view ? this.hud.view() : null; // playfield between the top HUD and the card tray (css px)
    this.viewBox = v || { top: 60, bottom: innerHeight - 170 };
  }
  shake(d, i) { if (this.shakeOn) this.cameras.main.shake(d, i); }
  // nearest enemy I can see inside my attack range (drives the combat camera)
  combatTarget() {
    const P = this.player;
    if (!P.alive) return null;
    const R = P.def.attack.range * P.rangeMult;
    let best = null, bd = R;
    for (const o of this.fighters) if (o.team !== 0 && o.alive && o.kind !== 'decoy' && this.teamSees(0, o)) { const d = Math.hypot(o.x - P.x, o.y - P.y); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  // Combat camera: zoom 1.0 -> 1.2, squash + skew toward the target, frame both of us; eases back 1 s after combat.
  updateCamera(realDt) {
    const P = this.player, cam = this.cameras.main, dpr = this.registry.get('dpr') || 1;
    const tg = this.combatTarget();
    if (tg) { this.combatT = 0; this.camTarget = tg; } else this.combatT += realDt;
    let want = this.combatCam && P.alive && (tg || this.combatT < 1) && this.state !== 'countdown' ? 1 : 0;
    if (this.forceCombat != null) want = this.forceCombat;
    this.camK += (want - this.camK) * (realDt ? Math.min(1, realDt / 0.1) : 0);
    if (Math.abs(want - this.camK) < 0.03) this.camK = want; // snap the last few % (invisible)
    const k = this.camK, zoom = this.baseZoom * (1 + 0.2 * k);
    cam.setZoom(zoom);
    const zc = zoom / dpr, W = innerWidth, H = innerHeight, vb = this.viewBox;
    const pY = vb.bottom - 0.35 * (vb.bottom - vb.top), pc = (vb.top + vb.bottom) / 2;
    const base = { x: P.x, y: P.y - (pY - H / 2) / zc };
    let c = base;
    const T = this.camTarget && this.camTarget.alive ? this.camTarget : null;
    if (T && k > 0) { const mx = (P.x + T.x) / 2, my = (P.y + T.y) / 2 - (pc - H / 2) / zc; c = { x: base.x + (mx - base.x) * k, y: base.y + (my - base.y) * k }; }
    if (!this.camC || !realDt) this.camC = { ...c };
    else { const a = Math.min(1, realDt * 9); this.camC.x += (c.x - this.camC.x) * a; this.camC.y += (c.y - this.camC.y) * a; }
    cam.centerOn(this.camC.x, this.camC.y);
    // pseudo-perspective on the canvas element only (the HUD, joystick and tray are separate DOM layers)
    const sk = T ? k * clamp((T.x - P.x) / 400, -1, 1) * 4 : 0, sy = 1 - 0.15 * k;
    const ox = W / 2, oy = pc;
    const m = new DOMMatrix().translate(ox, oy).skewX(sk).scale(1, sy).translate(-ox, -oy);
    const css = k > 0.001 ? m.toString() : '';
    if (css !== this._tiltCss) { this._tiltCss = css; this.game.canvas.style.transform = css; this.tiltM = k > 0.001 ? m : new DOMMatrix(); this.tiltInv = this.tiltM.inverse(); }
  }
  // world point -> screen (css px), including zoom and tilt (used by tests and the HUD)
  worldToScreen(w) {
    const cam = this.cameras.main, dpr = this.registry.get('dpr') || 1;
    const p = new DOMPoint((w.x - cam.worldView.x) * cam.zoom / dpr, (w.y - cam.worldView.y) * cam.zoom / dpr);
    const q = this.tiltM.transformPoint(p);
    return { x: q.x, y: q.y };
  }

  // ---------- drawing ----------
  drawBorder() {
    const g = this.add.graphics().setDepth(-4);
    const t = 26;
    g.fillStyle(0x10132a, 1);
    g.fillRect(-t, -t, ARENA.w + 2 * t, t); g.fillRect(-t, ARENA.h, ARENA.w + 2 * t, t);
    g.fillRect(-t, 0, t, ARENA.h); g.fillRect(ARENA.w, 0, t, ARENA.h);
    for (const [w, a] of [[10, 0.12], [5, 0.3], [2, 0.95]]) { g.lineStyle(w, 0x29e3ff, a); g.strokeRect(-2, -2, ARENA.w + 4, ARENA.h + 4); }
    // centre marking
    g.lineStyle(4, 0xff3d8b, 0.35); g.strokeCircle(ARENA.w / 2, ARENA.h / 2, 120);
    g.lineBetween(0, ARENA.h / 2, ARENA.w / 2 - 120, ARENA.h / 2); g.lineBetween(ARENA.w / 2 + 120, ARENA.h / 2, ARENA.w, ARENA.h / 2);
    this.add.image(SPAWNS[0].x, SPAWNS[0].y, 'tile_spawn').setDisplaySize(104, 104).setDepth(-5).setTint(0x9ff3ff).setAlpha(0.5);
    this.add.image(SPAWNS[1].x, SPAWNS[1].y, 'tile_spawn').setDisplaySize(104, 104).setDepth(-5).setTint(0xff9fcf).setAlpha(0.5);
  }
  drawWall(w) {
    const lift = 12, sz = Math.min(w.w, w.h, 80);
    const sh = this.add.graphics().setDepth(w.y + w.h - 1);
    sh.fillStyle(0x000000, 0.45); sh.fillRoundedRect(w.x + 6, w.y + 8, w.w, w.h, 6);
    if (this.glowOn) { sh.lineStyle(8, 0x29e3ff, 0.12); sh.strokeRoundedRect(w.x - 2, w.y - lift - 2, w.w + 4, w.h + lift + 4, 8); }
    this.add.tileSprite(w.x + w.w / 2, w.y - lift / 2 + w.h / 2, w.w, w.h + lift, 'tile_wall').setTileScale(sz / 64, (sz * (w.h + lift) / w.h) / 64).setDepth(w.y + w.h);
  }
  drawBush(b) {
    // holo-grass: tiled clumps, slightly oversized so the edges look organic
    return this.add.tileSprite(b.x + b.w / 2, b.y + b.h / 2, b.w + 12, b.h + 12, 'tile_bush').setTileScale(54 / 64).setDepth(3000);
  }
  makeFighterView(f) {
    const blue = f.team === 0;
    const v = {};
    const teamCol = blue ? 0x29e3ff : 0xff3d8b;
    v.ring = this.add.image(0, 0, blue ? 'ring_blue' : 'ring_red').setScale(TEX_SCALE * (f.r / 23)).setBlendMode('ADD');
    v.shadow = this.add.image(0, 0, 'shadow').setScale(TEX_SCALE * (f.r / 15));
    f.baseScale = (f.r * 4.1) / 128;
    v.glow = this.glowOn ? this.add.image(0, 0, 'br_' + f.def.id).setTint(teamCol).setBlendMode('ADD').setAlpha(0.5) : null;
    v.body = this.add.image(0, 0, 'br_' + f.def.id).setScale(f.baseScale);
    v.bars = this.add.graphics().setDepth(3500);
    const labelCol = f.labelColor || (blue ? '#9ff3ff' : '#ffb3d4');
    v.label = this.add.text(0, 0, f.name, { fontFamily: 'Lilita One, Arial Black, sans-serif', fontSize: '17px', color: labelCol, stroke: '#05060f', strokeThickness: 5 }).setOrigin(0.5, 1).setDepth(3500).setResolution(2);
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
    if (t.invisT > 0 && viewer.team !== t.team) return false; // Phantom vanishes after a knockout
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
      const d = this.targetScore(f, o);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) return best;
    // nobody visible: head for the nearest living enemy (waves), else the enemy hero
    let near = null; bd = 1e9;
    for (const o of this.fighters) if (o.team !== f.team && o.alive && o.kind !== 'decoy') { const d = Math.hypot(o.x - f.x, o.y - f.y); if (d < bd) { bd = d; near = o; } }
    return near || (f.team === 0 ? this.enemy : this.player);
  }

  // lower = more likely to be shot. Bots use the target priorities their style learned from a human.
  targetScore(f, o) {
    const d = Math.hypot(o.x - f.x, o.y - f.y);
    const s = f.brain && f.brain.s;
    if (!s) return d - (o.kind === 'hero' ? 60 : 0);
    const threat = o === f.lastHitBy && this.now - f.lastHitT < 3 ? 0.6 * s.tThreat : 0;
    return (0.4 + s.tNear) * (d / 600) + s.tLow * (o.hp / o.maxHp) - threat + (isTemp(o) ? 0.5 - s.tCard : s.tCard - 0.5) * 0.8;
  }

  // ---------- traps ----------
  trapState(t) {
    const T = TRAP[t.k], now = this.now + t.ph;
    if (t.k === 'pad') return 'on';
    if (t.k === 'spike') { const c = now % T.cycle; return c >= T.cycle - T.up ? 'on' : c >= T.cycle - T.up - T.warn ? 'warn' : 'off'; }
    const P = T.on + T.off, c = now % P;
    return c >= T.off ? 'on' : c >= T.off - T.warn ? 'warn' : 'off';
  }
  // is (x, y) with radius r inside trap t?
  inTrap(t, x, y, r) {
    if (t.k === 'spike') { const h = TRAP.spike.size / 2; return Math.abs(x - t.x) < h + r * 0.5 && Math.abs(y - t.y) < h + r * 0.5; }
    if (t.k === 'laser') return segCircle(t.x1, t.y1, t.x2, t.y2, x, y, r + TRAP.laser.width / 2);
    if (t.k === 'gas') return Math.hypot(x - t.x, y - t.y) < (t.r || TRAP.gas.r) + r * 0.5;
    return Math.hypot(x - t.x, y - t.y) < TRAP.pad.r + r * 0.3;
  }
  updateTraps() {
    for (const f of this.fighters) f.inGas = false;
    for (const t of this.traps) {
      const st = this.trapState(t);
      if (t.k === 'spike' && st === 'on' && t.state !== 'on') t.wave = (t.wave || 0) + 1;
      t.state = st;
      if (st !== 'on') continue;
      const T = TRAP[t.k];
      for (const f of [...this.fighters]) {
        if (!f.alive || f.dropT > 0 || !this.inTrap(t, f.x, f.y, f.r)) continue;
        if (t.k === 'spike') {
          const key = t.id + ':' + t.wave;
          if (f.spikeHit === key) continue;
          f.spikeHit = key; f.slowT = T.slowT;
          this.damage(f, T.dmg, this.trapSrc, null); this.sparks.explode(6, f.x, f.y);
        } else if (t.k === 'pad') {
          if (f.padCd > this.now || f.dash) continue;
          f.padCd = this.now + T.cooldown;
          f.knock = { t: T.time, vx: t.dx * T.speed, vy: t.dy * T.speed };
          this.ringFx(t.x, t.y, 60, 0x29e3ff); sfx.deployWhoosh();
        } else {
          if (t.k === 'gas') f.inGas = true;
          if ((f.trapCd[t.id] || 0) > this.now) continue;
          f.trapCd[t.id] = this.now + T.tick;
          this.damage(f, T.dmg, this.trapSrc, null);
        }
      }
    }
  }
  // bots: is this spot inside a trap that is firing or about to fire? (pads count: they're a launch, not a floor)
  hazardAt(x, y, r) {
    for (const t of this.traps) if ((t.state === 'on' || t.state === 'warn' || t.k === 'pad') && this.inTrap(t, x, y, r + 6)) return true;
    return false;
  }
  hazardEscape(f) {
    for (const t of this.traps) {
      if (t.k === 'pad' || !(t.state === 'on' || t.state === 'warn') || !this.inTrap(t, f.x, f.y, f.r + 30)) continue; // keep a margin
      let cx = t.x, cy = t.y;
      if (t.k === 'laser') { const dx = t.x2 - t.x1, dy = t.y2 - t.y1, l2 = dx * dx + dy * dy; const u = clamp(((f.x - t.x1) * dx + (f.y - t.y1) * dy) / l2, 0, 1); cx = t.x1 + dx * u; cy = t.y1 + dy * u; }
      const ex = f.x - cx, ey = f.y - cy, l = Math.hypot(ex, ey) || 1;
      return l < 1 ? { x: 1, y: 0 } : { x: ex / l, y: ey / l };
    }
    return null;
  }
  // nearest dangerous trap to a point (for baiting enemies into it)
  trapNear(x, y, R) {
    let best = null, bd = R;
    for (const t of this.traps) {
      if (t.k === 'pad') continue;
      let cx = t.x, cy = t.y;
      if (t.k === 'laser') { cx = (t.x1 + t.x2) / 2; cy = (t.y1 + t.y2) / 2; }
      const d = Math.hypot(cx - x, cy - y);
      if (d < bd) { bd = d; best = { x: cx, y: cy }; }
    }
    return best;
  }
  drawTraps() {
    const g = this.trapG, L = this.laserG, now = this.now; g.clear(); L.clear();
    const blink = Math.sin(now * 28) > 0;
    for (const t of this.traps) {
      const st = t.state || this.trapState(t);
      if (t.k === 'spike') {
        const h = TRAP.spike.size / 2;
        g.fillStyle(0x161a33, 1); g.fillRect(t.x - h, t.y - h, h * 2, h * 2);
        g.lineStyle(2, st === 'off' ? 0x4a5080 : 0xff2a4a, st === 'off' ? 0.8 : 1); g.strokeRect(t.x - h, t.y - h, h * 2, h * 2);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const cx = t.x - h + 11 + i * 21, cy = t.y - h + 11 + j * 21;
          if (st === 'on') { g.fillStyle(0xff2a4a, 0.35); g.fillCircle(cx, cy, 9); g.fillStyle(0xf2f4ff, 1); g.fillTriangle(cx - 6, cy + 6, cx + 6, cy + 6, cx, cy - 9); }
          else { g.fillStyle(0x05060f, 1); g.fillCircle(cx, cy, 3); }
        }
        if (st === 'warn' && blink) { g.fillStyle(0xff2a4a, 0.45); g.fillRect(t.x - h, t.y - h, h * 2, h * 2); }
      } else if (t.k === 'gas') {
        const R = t.r || TRAP.gas.r;
        g.fillStyle(0x0d1a12, 1); g.fillCircle(t.x, t.y, 16); g.lineStyle(3, 0x7dff5a, 0.5); g.strokeCircle(t.x, t.y, 16);
        if (st === 'warn') { g.lineStyle(3, 0x7dff5a, blink ? 0.9 : 0.3); g.strokeCircle(t.x, t.y, R); }
        if (st === 'on') {
          g.fillStyle(0x7dff5a, 0.2 + 0.06 * Math.sin(now * 5)); g.fillCircle(t.x, t.y, R);
          g.lineStyle(3, 0x7dff5a, 0.8); g.strokeCircle(t.x, t.y, R);
          for (let i = 0; i < 6; i++) { const a = i * 1.05 + now * 0.7, rr = ((now * 30 + i * 17) % R) * 0.9; g.fillStyle(0xb8ff9a, 0.5); g.fillCircle(t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr, 5); }
        }
      } else if (t.k === 'pad') {
        const R = TRAP.pad.r, a = Math.atan2(t.dy, t.dx), c = Math.cos(a), s2 = Math.sin(a);
        g.fillStyle(0x29e3ff, 0.16); g.fillCircle(t.x, t.y, R); g.lineStyle(3, 0x29e3ff, 0.85); g.strokeCircle(t.x, t.y, R);
        const ph = (now * 1.5) % 1;
        for (let k = 0; k < 2; k++) {
          const o = (k * 0.5 + ph) % 1 * 24 - 12, bx = t.x + c * o, by = t.y + s2 * o;
          g.lineStyle(5, 0x9ff3ff, 0.9); g.beginPath(); g.moveTo(bx - c * 10 - s2 * 13, by - s2 * 10 + c * 13); g.lineTo(bx + c * 6, by + s2 * 6); g.lineTo(bx - c * 10 + s2 * 13, by - s2 * 10 - c * 13); g.strokePath();
        }
      } else if (t.k === 'laser') {
        for (const [x, y] of [[t.x1, t.y1], [t.x2, t.y2]]) { g.fillStyle(0x2a2d4a, 1); g.fillCircle(x, y, 12); g.lineStyle(3, 0xff3d8b, st === 'off' ? 0.5 : 1); g.strokeCircle(x, y, 12); }
        if (st === 'off') { L.lineStyle(2, 0xff3d8b, 0.15); L.lineBetween(t.x1, t.y1, t.x2, t.y2); }
        else if (st === 'warn') { L.lineStyle(3, 0xff2a4a, blink ? 0.85 : 0.3); L.lineBetween(t.x1, t.y1, t.x2, t.y2); }
        else for (const [w, col, a] of [[TRAP.laser.width * 1.8, 0xff2a4a, 0.22], [TRAP.laser.width * 0.7, 0xff3d8b, 0.7], [3, 0xffffff, 1]]) { L.lineStyle(w, col, a); L.lineBetween(t.x1, t.y1, t.x2, t.y2); }
      }
    }
  }

  // ---------- main loop ----------
  update(_, deltaMs) {
    if (this.paused) return;
    const realDt = Math.min(deltaMs / 1000, 0.05), camDt = Math.min(deltaMs / 1000, 0.25); // camera uses wall-clock time
    if (this.hitStop > 0) { this.hitStop -= realDt; this.updateCamera(camDt); this.render(); return; } // 80 ms freeze on a knockout
    let dt = realDt;
    if (this.slowT > 0) { this.slowT -= realDt; dt *= 0.25; }
    const steps = this.cfg.speed || 1;
    for (let i = 0; i < steps; i++) this.step(dt, realDt);
    this.updateCamera(camDt);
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
    if (this.mode !== 'survival') this.opponentCards(dt);
    if (this.mode === 'survival') this.updateWaves(dt);
    if (this.mode === 'core') this.updateCore(dt);
    if (this.cfg.autoDeploy) this.autoDeploy(0);
    for (const ev of input.events) if (ev.type === 'deploy') this.tryDeploy(0, ev.slot, ev.screen ? this.screenToWorld(ev.screen) : null);
    this.updateFighters(dt, input, false);
    this.updateTraps();
    this.updateBullets(dt);
    this.updateFx(dt);
    if (this.recorder) this.recorder.sample(dt, this.player, this.foeFor(this.player), this.bullets.filter((b) => b.owner.team === 1));
    if (this.clock <= 0 && !this.ended) this.finish();
  }

  // ---------- Survival: waves of enemy clones ----------
  updateWaves(dt) {
    const alive = this.fighters.some((f) => f.team === 1 && f.kind === 'wave' && f.alive);
    if (alive || this.ended) return;
    this.waveT -= dt;
    if (this.waveT > 0) return;
    this.wave++; this.waveT = 3;
    this.hud.banner(`WAVE ${this.wave}`, 'bad');
    if (this.traps.filter((t) => t.id >= 100).length < TRAP.survivalMax) { const t = survivalTrap(this.wave - 1, this.traps); if (t) this.traps.push(t); } // a new trap every wave
    const n = this.wave, count = Math.min(1 + Math.ceil(n / 2), 6), k = Math.min(1, 0.5 + n * 0.06);
    for (let i = 0; i < count; i++) {
      const c = POOL[(n * 5 + i * 7) % POOL.length];
      const st = { ...c.style, acc: c.style.acc * k, dodge: c.style.dodge * k, lead: c.style.lead * k, fire: c.style.fire * (0.7 + 0.3 * k) };
      const card = { ...c, level: Math.min(8, 1 + Math.floor((n - 1) / 2)), style: st };
      const x = count === 1 ? ARENA.w / 2 : 130 + i * (640 / (count - 1));
      const f = this.deploy(1, card, x, 250 + (i % 2) * 120, 'wave');
      f.life = Infinity;
    }
  }
  // ---------- Core Rush: hold the centre zone ----------
  updateCore(dt) {
    const n = [0, 0];
    for (const f of this.fighters) if (f.alive && f.kind !== 'decoy' && !(f.dropT > 0) && Math.hypot(f.x - CORE.x, f.y - CORE.y) < CORE.r) n[f.team]++;
    this.coreHold = n[0] && !n[1] ? 0 : n[1] && !n[0] ? 1 : n[0] ? -1 : null; // -1 = contested
    if (this.coreHold === 0 || this.coreHold === 1) {
      const t = this.coreHold;
      this.control[t] = Math.min(100, this.control[t] + (2.4 + 0.9 * (n[t] - 1)) * dt);
      if (this.control[t] >= 100 && !this.ended) { this.ended = true; this.state = 'over'; setTimeout(() => this.finish(true), 700); }
    }
  }

  updateFighters(dt, input, frozen) {
    for (const f of [...this.fighters]) {
      if (isTemp(f)) {
        if (f.alive && !frozen) f.life -= dt;
        if (f.alive && f.life <= 0) { this.despawn(f, 'expired'); continue; }
        if (!f.alive) continue;
        if (f.dropT > 0) { f.dropT -= dt; if (f.dropT <= 0) this.land(f); continue; } // still dropping in
      }
      if (!f.alive) {
        f.respawnT -= dt;
        if (f === this.player) this.hud.respawn(Math.max(0, f.respawnT));
        if (f.respawnT <= 0 && !this.ended && f.respawnT > -1e8) { f.reset(); this.smoke.explode(10, f.x, f.y); if (f === this.player) this.hud.respawn(null); }
        continue;
      }
      // regen, reload, cooldowns
      f.attackCd -= dt; f.revealT -= dt; f.flashT -= dt; f.spawnShield -= dt; f.invisT -= dt;
      if (f.shieldT > 0 && (f.shieldT -= dt) <= 0) f.shield = 0;
      if (f.def.heal && !frozen) this.healAura(f, dt);
      if (f.ammo < f.def.ammo) { f.reloadT += dt; if (f.reloadT >= f.def.reload) { f.reloadT = 0; f.ammo++; } }
      if (this.now - f.lastDmgT > 3 && this.now - f.lastAtkT > 3 && f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * 0.1 * dt);

      // controller
      const isHuman = f === this.player && !f.brain;
      let cmd;
      if (f.kind === 'decoy') cmd = { mx: 0, my: 0 };
      else if (isHuman) cmd = this.humanCmd(f, input);
      else if (this.cfg.passiveEnemy && this.cfg.passiveEnemy() && f.team === 1) cmd = { mx: 0, my: 0 }; // tutorial: enemy waits
      else cmd = f.brain.think(dt, f, this.foeFor(f), this);
      if (frozen) cmd = { mx: 0, my: 0 };
      if (f.stunT > 0) { f.stunT -= dt; cmd = { mx: 0, my: 0 }; } // stunned: can't move or shoot

      // movement
      if (f.slowT > 0) f.slowT -= dt;
      if (f.dash) {
        f.dash.t -= dt;
        f.vx = Math.cos(f.dash.a) * f.dash.v; f.vy = Math.sin(f.dash.a) * f.dash.v;
        if (f.dash.t <= 0) { this.slam(f); f.dash = null; }
      } else if (f.knock) { // launched by a bounce pad
        f.knock.t -= dt; f.vx = f.knock.vx; f.vy = f.knock.vy;
        if (f.knock.t <= 0) f.knock = null;
      } else {
        const spd = f.speed * (f.slowT > 0 ? TRAP.spike.slow : 1);
        const tvx = cmd.mx * spd, tvy = cmd.my * spd;
        const k = Math.min(1, dt * 14);
        f.vx += (tvx - f.vx) * k; f.vy += (tvy - f.vy) * k;
      }
      const ox = f.x, oy = f.y;
      f.x += f.vx * dt; f.y += f.vy * dt;
      this.collide(f);
      if (isHuman) this.pstats.moved += Math.hypot(f.x - ox, f.y - oy);
      // use the real displacement as velocity (so walls don't count as "moving")
      if (dt > 0) { f.vx = (f.x - ox) / dt; f.vy = (f.y - oy) / dt; }
      const wasBush = f.inBush;
      f.inBush = this.inBush(f.x, f.y) && !f.inGas; // gas stops bush-hiding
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

  // Auto-aim: the enemy in range I'm moving toward (or the nearest if I'm standing still).
  autoTarget(f, mx = 0, my = 0) {
    const R = f.def.attack.range * f.rangeMult * 0.98, moving = Math.hypot(mx, my) > 0.3, ma = Math.atan2(my, mx);
    const options = [];
    let best = null, bs = 1e9;
    for (const o of this.fighters) {
      if (o.team === f.team || !o.alive || !this.teamSees(f.team, o)) continue;
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      if (d > R || !this.hasLOS(f.x, f.y, o.x, o.y)) continue;
      options.push(o);
      const sc = moving ? d * (1 + 0.8 * (1 - Math.cos(Math.atan2(o.y - f.y, o.x - f.x) - ma))) : d;
      if (sc < bs) { bs = sc; best = o; }
    }
    return { target: best, options };
  }
  humanCmd(f, input) {
    const cmd = { mx: input.mx, my: input.my, attack: null, super: null };
    const { target, options } = this.autoTarget(f, input.mx, input.my);
    this.autoTgt = target;
    const threat = f.lastHitBy && this.now - f.lastHitT < 3 ? f.lastHitBy : null;
    // auto-fire whenever a target is in range
    if (target && f.canAttack()) {
      cmd.attack = Math.atan2(target.y - f.y, target.x - f.x); cmd.auto = true;
      if (this.recorder) this.recorder.onTarget(f, target, options, threat);
    }
    for (const ev of input.events) {
      if (ev.type === 'deploy') continue;
      if (ev.type === 'attack' && ev.screen) { const p = this.screenToWorld(ev.screen); cmd.attack = Math.atan2(p.y - f.y, p.x - f.x); continue; } // desktop click
      if (ev.type !== 'super') continue;
      const foe = target || this.foeFor(f);
      const seen = foe && foe.alive && this.canSee(f, foe);
      let a = f.aim, dist = f.def.super.range;
      if (ev.screen) { const p = this.screenToWorld(ev.screen); a = Math.atan2(p.y - f.y, p.x - f.x); dist = Math.hypot(p.x - f.x, p.y - f.y); }
      else if (ev.dir != null) { a = ev.dir; dist = f.def.super.range * Math.max(0.15, ev.mag); }
      else if (seen && Math.hypot(foe.x - f.x, foe.y - f.y) < 1100) { a = Math.atan2(foe.y - f.y, foe.x - f.x); dist = Math.hypot(foe.x - f.x, foe.y - f.y); }
      cmd.super = { angle: a, dist: Math.min(dist, f.def.super.range) };
      if (this.recorder && f.superReady()) this.recorder.onSuperAim(f, seen ? foe : null, a, ev.dir != null || !!ev.screen);
    }
    if (this.controls.aim && this.controls.aim.kind === 'super') f.aim = this.controls.aim.angle;
    return cmd;
  }
  screenToWorld(s) {
    const dpr = this.registry.get('dpr') || 1;
    const p = this.tiltInv.transformPoint(new DOMPoint(s.x, s.y)); // undo the combat-camera tilt first
    return this.cameras.main.getWorldPoint(p.x * dpr, p.y * dpr);
  }

  // ---------- combat ----------
  attack(f, angle) {
    const A = f.def.attack;
    f.ammo -= 1; f.reloadT = Math.min(f.reloadT, f.def.reload * 0.5);
    f.attackCd = 0.32; f.aim = angle; f.lastAtkT = this.now; f.revealT = 0.9;
    const id = AID++;
    if (f === this.player) this.pstats.attacks++;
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
      if (f === this.player) this.shake(70, 0.003);
    } else this.spawnBullet(f, angle, id);
    sfx.shoot(A.kind);
    // recoil + muzzle flash
    f.vx -= Math.cos(angle) * 60; f.vy -= Math.sin(angle) * 60; f.recoil = 1;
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
    if (this.glowOn) spr.setBlendMode('ADD');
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
          const ch = b.owner.def.attack.chain;
          if (ch) { // Volt: the bolt jumps to the nearest other enemy
            let n2 = null, nd = ch.range;
            for (const o of this.fighters) if (o !== t && o.team !== b.owner.team && o.alive) { const d = Math.hypot(o.x - t.x, o.y - t.y); if (d < nd) { nd = d; n2 = o; } }
            if (n2) { this.zap(t.x, t.y, n2.x, n2.y); this.damage(n2, b.dmg * ch.mult, b.owner, Math.atan2(n2.y - t.y, n2.x - t.x)); }
          }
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
    if (t.shield > 0) { const a = Math.min(t.shield, amount); t.shield -= a; amount -= a; if (amount <= 0) { t.flashT = 0.05; this.sparks.explode(3, t.x, t.y); return; } }
    amount = Math.round(amount);
    t.hp -= amount; t.lastDmgT = this.now; t.revealT = Math.max(t.revealT, 0.6); t.flashT = 0.09;
    if (src.kind !== 'trap') { t.lastHitBy = src; t.lastHitT = this.now; }
    else if (t.team === 1 && this.recorder && this.player.alive && this.now - this.player.lastAtkT < 2.5 && (t.baitT || -9) < this.now - 1
      && Math.hypot(t.x - this.player.x, t.y - this.player.y) < this.player.def.attack.range * 1.2) { t.baitT = this.now; this.recorder.onBait(); } // I was fighting them when they hit the trap
    if (angle != null) { const kb = opts.kb || 90; t.vx += Math.cos(angle) * kb; t.vy += Math.sin(angle) * kb; }
    this.popNumber(t.x, t.y - t.r - 18, amount, src.team === 0 ? '#ffffff' : src.kind === 'trap' ? '#ffb347' : '#ff6b7a', opts.big);
    if (t === this.player) { sfx.hurt(); this.shake(110, 0.006); this.hud.hurt(); }
    else sfx.hit();
    if (t === this.enemy && this.cfg.protectEnemy && this.cfg.protectEnemy()) t.hp = Math.max(t.hp, Math.round(t.maxHp * 0.2)); // tutorial: not yet
    if (t.hp <= 0) this.knockout(t, src);
  }
  knockout(t, src) {
    if (src === this.player && t.kind !== 'decoy') this.pstats.kos++;
    if (src.def.invisAfterKO && t.kind !== 'decoy') { src.invisT = src.def.invisAfterKO; this.smoke.explode(10, src.x, src.y); }
    if (isTemp(t)) { // clones / waves / decoys are not worth a KO, only Super charge
      const hero = src.team === 0 ? this.player : src.team === 1 ? this.enemy : null;
      if (t.kind !== 'decoy' && hero) this.chargeSuper(hero, 0.5);
      if (t.kind !== 'decoy') this.hitStop = 0.08;
      if (t.kind === 'wave') this.waveKills++;
      this.despawn(t, 'ko');
      return;
    }
    if (this.mode === 'survival' && t === this.player) {
      this.lives--;
      this.hud.score([this.wave - 1, this.lives]);
      if (this.lives <= 0) { t.alive = false; t.hp = 0; t.respawnT = Infinity; sfx.ko(); this.fire.explode(26, t.x, t.y); this.slowT = 0.7; this.finishSoon(); return; }
    }
    const scores = this.mode === 'duel' || this.mode === 'duo' || this.mode === 'tutorial';
    t.alive = false; t.hp = 0; t.respawnT = MATCH.respawn; t.dash = null; t.burst = [];
    src.kos++;
    const team = src.team >= 0 ? src.team : 1 - t.team; // a trap knockout counts for the other side
    if (scores) { this.score[team]++; this.hud.score(this.score); }
    sfx.ko();
    this.fire.explode(26, t.x, t.y); this.smoke.explode(16, t.x, t.y); this.sparks.explode(20, t.x, t.y);
    this.shake(280, 0.014);
    this.slowT = 0.7; this.hitStop = 0.08;
    this.hud.banner(team === 0 ? 'KNOCKOUT!' : 'KNOCKED OUT', team === 0 ? 'good' : 'bad');
    if (scores && this.score[team] >= this.koToWin) this.finishSoon();
  }
  finishSoon() { this.ended = true; this.state = 'over'; setTimeout(() => this.finish(true), 900); }

  doSuper(f, angle, dist) {
    const S = f.def.super;
    f.superCharge = 0; f.aim = angle; f.lastAtkT = this.now; f.revealT = 1;
    const foe = this.foeFor(f);
    if (f === this.player && this.recorder && foe.alive) this.recorder.onSuper(foe.hp / foe.maxHp);
    if (f === this.player) { this.hud.superUsed(); this.pstats.supers++; this.shake(260, 0.012); }
    sfx.superFire();
    if (S.kind === 'grenade') {
      const d = clamp(dist, 60, S.range);
      const tx = clamp(f.x + Math.cos(angle) * d, 10, ARENA.w - 10), ty = clamp(f.y + Math.sin(angle) * d, 10, ARENA.h - 10);
      const spr = this.add.image(f.x, f.y, 'grenade').setScale(TEX_SCALE).setDepth(4100);
      const sh = this.add.image(f.x, f.y, 'shadow').setScale(0.3).setDepth(-3);
      this.fx.push({ kind: 'grenade', t: 0, T: S.fuse, sx: f.x, sy: f.y, tx, ty, spr, sh, owner: f, S });
    } else if (S.kind === 'beam') {
      this.fx.push({ kind: 'beam', t: 0, T: S.windup, owner: f, a: angle, S, fired: false });
    } else if (S.kind === 'stun') { // Volt: field lands at the target and freezes enemies inside
      const d = clamp(dist, 60, S.range);
      const tx = clamp(f.x + Math.cos(angle) * d, 10, ARENA.w - 10), ty = clamp(f.y + Math.sin(angle) * d, 10, ARENA.h - 10);
      this.fx.push({ kind: 'stun', t: 0, T: S.fuse, tx, ty, owner: f, S, g: this.add.graphics().setDepth(4250).setBlendMode(this.glowOn ? 'ADD' : 'NORMAL') });
    } else if (S.kind === 'blink') { // Phantom: leave a decoy, teleport forward
      const dec = new Fighter(f.team, f.def.id, f.level, f.name, 'decoy');
      dec.x = f.x; dec.y = f.y; dec.aim = f.aim; dec.maxHp = dec.hp = Math.round(S.decoyHp * f.dmgMult); dec.life = S.decoyLife; dec.labelColor = f.labelColor; dec.skin = f.skin;
      this.fighters.push(dec); this.makeFighterView(dec);
      let bx = f.x, by = f.y;
      for (let d = 20; d <= S.range; d += 20) { const nx = f.x + Math.cos(angle) * d, ny = f.y + Math.sin(angle) * d; if (this.blockedAt(nx, ny, f.r)) break; bx = nx; by = ny; }
      this.smoke.explode(14, f.x, f.y); this.sparks.explode(10, f.x, f.y);
      f.x = bx; f.y = by; f.vx = f.vy = 0;
      this.sparks.explode(14, bx, by); this.ringFx(bx, by, 70, 0xb36bff);
    } else if (S.kind === 'shield') { // Medic: bubble on every ally
      for (const o of this.fighters) if (o.team === f.team && o.alive && o.kind !== 'decoy') { o.shield = S.amount * f.dmgMult; o.shieldT = S.time; this.ringFx(o.x, o.y, 60, 0x7dff5a); }
    } else {
      f.dash = { t: S.time, a: angle, v: S.range / S.time };
      this.smoke.explode(8, f.x, f.y);
    }
  }
  slam(f) {
    const S = f.def.super;
    this.fire.explode(18, f.x, f.y); this.smoke.explode(14, f.x, f.y);
    this.ringFx(f.x, f.y, S.radius, 0xff8a3d);
    this.shake(220, 0.012); sfx.explode();
    for (const foe of this.enemiesOf(f)) if (Math.hypot(foe.x - f.x, foe.y - f.y) < S.radius + foe.r) {
      this.damage(foe, S.dmg * f.dmgMult, f, Math.atan2(foe.y - f.y, foe.x - f.x), { kb: 520, big: true });
    }
  }
  ringFx(x, y, r, col) {
    const g = this.add.graphics().setDepth(4200);
    if (this.glowOn) g.setBlendMode('ADD');
    const o = { p: 0 };
    this.tweens.add({ targets: o, p: 1, duration: 380, ease: 'Cubic.easeOut', onUpdate: () => {
      g.clear(); const rr = r * (0.3 + 0.7 * o.p);
      if (this.glowOn) { g.lineStyle(26 * (1 - o.p) + 6, col, 0.25 * (1 - o.p)); g.strokeCircle(x, y, rr); }
      g.lineStyle(10 * (1 - o.p) + 2, col, 1 - o.p); g.strokeCircle(x, y, rr);
      g.lineStyle(3, 0xffffff, 0.8 * (1 - o.p)); g.strokeCircle(x, y, rr);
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
          this.shake(260, 0.013); sfx.explode();
          for (const foe of this.enemiesOf(e.owner)) if (Math.hypot(foe.x - e.tx, foe.y - e.ty) < e.S.radius + foe.r) this.damage(foe, e.S.dmg * e.owner.dmgMult, e.owner, Math.atan2(foe.y - e.ty, foe.x - e.tx), { kb: 300, big: true });
        }
      } else if (e.kind === 'stun') {
        const g = e.g; g.clear();
        if (!e.landed) {
          g.lineStyle(3, 0x29e3ff, 0.3 + 0.5 * p); g.strokeCircle(e.tx, e.ty, e.S.radius * (0.4 + 0.6 * p));
          if (p >= 1) {
            e.landed = true; e.t = 0; e.T = e.S.stun;
            this.ringFx(e.tx, e.ty, e.S.radius, 0x29e3ff); this.sparks.explode(20, e.tx, e.ty); sfx.explode(); this.shake(160, 0.008);
            for (const foe of this.enemiesOf(e.owner)) if (Math.hypot(foe.x - e.tx, foe.y - e.ty) < e.S.radius + foe.r) { this.damage(foe, e.S.dmg * e.owner.dmgMult, e.owner, null); foe.stunT = e.S.stun; }
          }
        } else {
          for (const [w, a] of [[14, 0.15], [4, 0.6]]) { g.lineStyle(w, 0x29e3ff, a * (1 - p)); g.strokeCircle(e.tx, e.ty, e.S.radius); }
          if (p >= 1) { g.destroy(); this.fx.splice(i, 1); }
        }
      } else if (e.kind === 'beam') {
        const f = e.owner;
        if (!f.alive) { this.fx.splice(i, 1); continue; }
        if (!e.fired && p >= 1) {
          e.fired = true; e.t = 0; e.T = 0.3;
          const x2 = f.x + Math.cos(e.a) * e.S.range, y2 = f.y + Math.sin(e.a) * e.S.range;
          e.x1 = f.x; e.y1 = f.y; e.x2 = x2; e.y2 = y2;
          for (const foe of this.enemiesOf(f)) if (segCircle(f.x, f.y, x2, y2, foe.x, foe.y, foe.r + e.S.width / 2)) this.damage(foe, e.S.dmg * f.dmgMult, f, e.a, { kb: 260, big: true });
          this.shake(180, 0.01); sfx.explode();
          e.g = this.add.graphics().setDepth(4300); if (this.glowOn) e.g.setBlendMode('ADD');
          for (let k = 0; k < 10; k++) this.sparks.explode(2, f.x + Math.cos(e.a) * e.S.range * k / 10, f.y + Math.sin(e.a) * e.S.range * k / 10);
        } else if (e.fired && p >= 1) { e.g && e.g.destroy(); this.fx.splice(i, 1); }
        if (e.fired && e.g) { // neon beam fading out
          const k = 1 - p; e.g.clear();
          for (const [w, a, c] of [[e.S.width * 1.6, 0.18, 0x7dff5a], [e.S.width * 0.8, 0.45, 0x7dff5a], [6, 1, 0xffffff]]) { e.g.lineStyle(w * (0.4 + 0.6 * k), c, a * k); e.g.lineBetween(e.x1, e.y1, e.x2, e.y2); }
        } else if (!e.fired) { // wind-up sight line
          const f2 = e.owner; e.g0 = e.g0 || this.add.graphics().setDepth(4300); e.g0.clear(); e.g0.lineStyle(2, 0x7dff5a, 0.4 + 0.6 * p);
          e.g0.lineBetween(f2.x, f2.y, f2.x + Math.cos(e.a) * e.S.range, f2.y + Math.sin(e.a) * e.S.range);
        }
        if (e.fired && e.g0) { e.g0.destroy(); e.g0 = null; }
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
    if (!p) p = { x: hero.x + (Math.random() - 0.5) * 120, y: hero.y + FWD[team] * 90 };
    if (!ownHalf(team, p) || p.x < 0 || p.y < 0 || p.x > ARENA.w || p.y > ARENA.h) { if (team === 0) this.hud.toast('Drop clones in your half'); return false; }
    const spot = this.freeSpot(team, p.x, p.y);
    this.energy[team] -= card.cost;
    // Clash Royale cycle: played card to the back of the queue, the next card takes its slot
    this.queue[team].push(card);
    hand[slot] = this.queue[team].shift();
    this.deploy(team, card, spot.x, spot.y);
    if (team === 0) { this.pstats.deploys++; this.hud.setHand(this); }
    return true;
  }
  freeSpot(team, x, y) {
    const lo = team === 0 ? ARENA.h / 2 + 30 : 30, hi = team === 0 ? ARENA.h - 30 : ARENA.h / 2 - 30;
    for (let r = 0; r < 300; r += 20) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = clamp(x + Math.cos(a) * r, 30, ARENA.w - 30), py = clamp(y + Math.sin(a) * r, lo, hi);
      if (!this.blockedAt(px, py, 28)) return { x: px, y: py };
    }
    return { ...SPAWNS[team] };
  }
  deploy(team, card, x, y, kind = 'clone') {
    const self = card.owner === 'self';
    const f = new Fighter(team, card.brawler, card.level, self ? `${card.short}'s clone` : (card.short || card.name), kind, RARITY_MULT[rarityOf(card)] || 1);
    if (self) f.labelColor = team === 0 ? '#d7b8ff' : '#ffc6f0'; // my own clone: different tint from me
    f.x = x; f.y = y; f.aim = team === 0 ? -Math.PI / 2 : Math.PI / 2;
    f.life = CLONE_LIFE; f.dropT = 0.38; f.card = card; f.spawnShield = 0.8;
    f.brain = new BotBrain(card.style, card.brawler);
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
    this.shake(90, 0.004);
    sfx.deployLand();
    v.label.setScale(1.9);
    this.tweens.add({ targets: v.label, scale: 1, duration: 420, ease: 'Back.easeOut' });
  }
  despawn(f, why) {
    f.alive = false;
    if (why === 'ko') { this.fire.explode(14, f.x, f.y); this.sparks.explode(12, f.x, f.y); sfx.hit(); }
    this.smoke.explode(12, f.x, f.y);
    const v = f.view;
    for (const k of ['ring', 'shadow', 'glow', 'body', 'bars', 'label']) if (v[k]) v[k].destroy();
    this.fighters.splice(this.fighters.indexOf(f), 1);

  }
  // Opponent card AI: deploy when it has the energy and is losing a fight or pushing.
  opponentCards(dt) {
    this.oppDeployT -= dt;
    if (this.oppDeployT > 0) return;
    const hand = this.hands[1];
    if (!hand.length || this.mode === 'tutorial') return;
    const me = this.enemy, P = this.player;
    const afford = hand.map((c, i) => [c, i]).filter(([c]) => c.cost <= this.energy[1]);
    if (!afford.length) return;
    const dist = Math.hypot(P.x - me.x, P.y - me.y);
    const losing = me.alive && P.alive && dist < 600 && me.hp / me.maxHp < 0.6;
    const pushing = me.alive && (me.y > ARENA.h * 0.4 || (this.mode === 'core' && Math.hypot(me.x - CORE.x, me.y - CORE.y) < CORE.r * 2));
    const threatened = this.fighters.some((f) => f.team === 0 && f.alive && f.y < ARENA.h / 2);
    const full = this.energy[1] >= ENERGY.max - 0.5;
    if (!(losing || pushing || threatened || full)) return;
    const [, slot] = afford[Math.floor(Math.random() * afford.length)];
    const at = me.alive ? { x: me.x + (Math.random() - 0.5) * 160, y: Math.min(ARENA.h / 2 - 40, me.y + 40) } : { x: SPAWNS[1].x, y: SPAWNS[1].y + 80 };
    if (this.tryDeploy(1, slot, at)) this.oppDeployT = 2.5 + Math.random() * 2;
  }
  autoDeploy(team) { // test/autopilot helper: same rules, for my side
    const hand = this.hands[team];
    const i = hand.findIndex((c) => c.cost <= this.energy[team]);
    if (i >= 0 && Math.random() < 0.02) this.tryDeploy(team, i, null);
  }

  healAura(f, dt) {
    const H = f.def.heal;
    for (const o of this.fighters) {
      if (o === f || o.team !== f.team || !o.alive || o.kind === 'decoy' || o.hp >= o.maxHp) continue;
      if (Math.hypot(o.x - f.x, o.y - f.y) > H.radius) continue;
      o.hp = Math.min(o.maxHp, o.hp + H.perSec * f.dmgMult * dt);
      (this.healLinks || (this.healLinks = [])).push([f.x, f.y, o.x, o.y]);
    }
  }
  zap(x1, y1, x2, y2) {
    const g = this.add.graphics().setDepth(4350); if (this.glowOn) g.setBlendMode('ADD');
    const pts = [[x1, y1]]; for (let k = 1; k < 6; k++) pts.push([x1 + (x2 - x1) * k / 6 + (Math.random() - 0.5) * 26, y1 + (y2 - y1) * k / 6 + (Math.random() - 0.5) * 26]); pts.push([x2, y2]);
    for (const [w, c, a] of [[9, 0x29e3ff, 0.35], [3, 0xffffff, 1]]) { g.lineStyle(w, c, a); g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.strokePath(); }
    this.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
  }

  finish(fromSoon) {
    if (this.done) return;
    this.done = true; this.ended = true; this.state = 'over';
    let [a, b] = this.score;
    if (this.mode === 'core') { a = Math.round(this.control[0]); b = Math.round(this.control[1]); }
    let result = a > b ? 'win' : a < b ? 'loss' : 'draw';
    if (this.mode === 'survival') { a = Math.max(0, this.wave - 1); b = 0; result = a >= 1 ? 'win' : 'loss'; }
    this.hud.banner(result === 'win' ? 'VICTORY!' : result === 'loss' ? 'DEFEAT' : 'DRAW', result === 'win' ? 'good' : result === 'loss' ? 'bad' : '');
    result === 'win' ? sfx.win() : sfx.lose();
    const stats = this.recorder ? this.recorder.finish() : null;
    const out = { result, score: [a, b], stats, playerKOs: this.player.kos, raw: this.recorder, mode: this.mode, pstats: { ...this.pstats }, waves: this.mode === 'survival' ? a : 0 };
    setTimeout(() => this.cfg.onEnd(out), fromSoon ? 1400 : 1800);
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
      let alpha = !vis ? 0 : seen ? (f.inBush ? (f.team === 0 ? 0.6 : 0.85) : 1) : 0;
      if (f.invisT > 0 && f.team === 0 && alpha) alpha = 0.35;
      const drop = f.dropT > 0 ? -260 * (f.dropT / 0.38) ** 2 : 0; // falling in from above
      f.recoil = Math.max(0, (f.recoil || 0) - 0.12);
      const rk = f.recoil * 7, bx = f.x - Math.cos(f.aim) * rk, by = f.y + drop - Math.sin(f.aim) * rk;
      v.body.setPosition(bx, by).setRotation(f.aim).setAlpha(alpha).setDepth(f.y + 1 + (drop ? 3000 : 0));
      v.shadow.setPosition(f.x + 4, f.y + f.r * 0.7).setAlpha(alpha).setDepth(f.y - 1);
      v.ring.setPosition(f.x, f.y).setAlpha(alpha * 0.9).setDepth(f.y - 0.5);
      // walk bob
      const sp = Math.hypot(f.vx, f.vy);
      const sc = f.baseScale * (f.kind === 'clone' ? 0.9 : 1) * (1 + (drop ? 0.6 * f.dropT / 0.38 : 0));
      const bob = sp > 40 ? Math.sin(this.now * 16) * 0.07 : Math.sin(this.now * 3) * 0.015; // squash-and-bob walk
      v.body.setScale(sc * (1 + bob), sc * (1 - bob));
      if (f.flashT > 0) v.body.setTintFill(0xffffff);
      else if (f.stunT > 0) v.body.setTint(0x7fd9ff);
      else if (f.skin) v.body.setTint(f.skin.tint); else v.body.clearTint();
      if (v.glow && f.skin && !v.skinned) { v.glow.setTint(f.skin.glow); v.skinned = true; }
      if (v.glow) v.glow.setPosition(bx, by).setRotation(f.aim).setScale(sc * 1.16 * (1 + bob), sc * 1.16 * (1 - bob)).setAlpha(alpha * (0.42 + 0.12 * Math.sin(this.now * 4))).setDepth(f.y + 0.8 + (drop ? 3000 : 0));
      v.label.setPosition(f.x, f.y - f.r - 20 + drop).setAlpha(alpha > 0 ? 1 : 0);
      const g = v.bars; g.clear();
      if (alpha > 0) {
        const w = f.kind === 'clone' ? 54 : 64, x = f.x - w / 2, y = f.y - f.r - 16 + drop;
        g.fillStyle(0x14142a, 1); g.fillRoundedRect(x - 2, y - 2, w + 4, 11, 4);
        g.fillStyle(f.team === 0 ? 0x4cd964 : 0xff4d5e, 1); g.fillRoundedRect(x, y, Math.max(2, w * f.hp / f.maxHp), 7, 3);
        if (f.shield > 0) { g.lineStyle(3, 0x7dff5a, 0.8); g.strokeCircle(f.x, f.y + drop, f.r + 14); g.fillStyle(0x7dff5a, 0.12); g.fillCircle(f.x, f.y + drop, f.r + 14); }
        if (f.stunT > 0) for (let k = 0; k < 3; k++) { const a2 = this.now * 6 + k * 2.1; g.fillStyle(0x29e3ff, 1); g.fillCircle(f.x + Math.cos(a2) * 16, f.y - f.r - 26 + Math.sin(a2) * 5, 3); }
        if (isTemp(f) && f.life < 1e6) { // time left on the field
          g.fillStyle(0x14142a, 0.8); g.fillRect(x, y + 9, w, 4);
          g.fillStyle(0xffffff, 0.9); g.fillRect(x, y + 9, w * Math.min(1, Math.max(0, f.life) / CLONE_LIFE), 4);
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
    // medic heal beams
    this.healG.clear();
    if (this.healLinks) { for (const [x1, y1, x2, y2] of this.healLinks) { this.healG.lineStyle(5, 0x7dff5a, 0.25); this.healG.lineBetween(x1, y1, x2, y2); this.healG.lineStyle(2, 0xd4ffb0, 0.7); this.healG.lineBetween(x1, y1, x2, y2); } this.healLinks = []; }
    // Core Rush zone
    if (this.coreG) {
      const g2 = this.coreG, h = this.coreHold, col = h === 0 ? 0x29e3ff : h === 1 ? 0xff3d8b : h === -1 ? 0xffd23f : 0xffffff;
      g2.clear(); g2.fillStyle(col, 0.1 + 0.05 * Math.sin(this.now * 4)); g2.fillCircle(CORE.x, CORE.y, CORE.r);
      for (const [w, a] of [[16, 0.15], [6, 0.4], [2, 1]]) { g2.lineStyle(w, col, a); g2.strokeCircle(CORE.x, CORE.y, CORE.r); }
      const pc = this.control; g2.lineStyle(7, 0x29e3ff, 1); g2.beginPath(); g2.arc(CORE.x, CORE.y, CORE.r + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pc[0] / 100); g2.strokePath();
      g2.lineStyle(7, 0xff3d8b, 1); g2.beginPath(); g2.arc(CORE.x, CORE.y, CORE.r + 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pc[1] / 100); g2.strokePath();
    }
    if (this.scanBand) { this.scanBand.tilePositionY = -this.now * 40; this.grid.setAlpha(0.09 + 0.04 * Math.sin(this.now * 1.5)); }
    // my half lights up while a card is being dragged
    this.halfG.clear();
    if (this.dragging) { this.halfG.fillStyle(0x3d8bff, 0.16); this.halfG.fillRect(0, ARENA.h / 2, ARENA.w, ARENA.h / 2); this.halfG.lineStyle(4, 0x8fd0ff, 0.7); this.halfG.lineBetween(0, ARENA.h / 2, ARENA.w, ARENA.h / 2); }
    this.drawTraps();
    // auto-aim target marker
    const T = this.autoTgt;
    if (T && T.alive && P.alive && !P.brain) { g.lineStyle(4, 0xffd23f, 0.9); for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(T.x, T.y, T.r + 16, k * Math.PI / 2 + 0.25, k * Math.PI / 2 + 1.3); g.strokePath(); } }
    if (aim && P.alive && !P.brain) {
      const a = P.aim;
      if (aim.kind === 'super') {
        const S = P.def.super;
        if (S.kind === 'grenade') {
          const d = S.range * Math.max(0.15, aim.mag || 1);
          g.fillStyle(0xffd23f, 0.25); g.fillCircle(P.x + Math.cos(a) * d, P.y + Math.sin(a) * d, S.radius);
          g.lineStyle(3, 0xffd23f, 0.8); g.strokeCircle(P.x + Math.cos(a) * d, P.y + Math.sin(a) * d, S.radius);
        } else this.drawAimLine(g, P, a, S.kind === 'beam' ? S.range : S.range, S.kind === 'beam' ? S.width : P.r * 2, 0xffd23f);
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
