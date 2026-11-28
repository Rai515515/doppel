// Static game data + saved profile (localStorage).

export const BRAWLERS = {
  blaster: {
    id: 'blaster', name: 'Blaster', color: 0x3fa9ff, accent: 0xffd23f,
    desc: 'Mid range. 3-shot burst. Super: grenade.',
    hp: 3200, speed: 235, reload: 1.25, ammo: 3,
    attack: { kind: 'burst', count: 3, gap: 0.09, dmg: 340, range: 430, speed: 950, size: 7, spread: 0.05 },
    superCharge: 0.12, // per hit landed
    super: { kind: 'grenade', range: 380, radius: 115, dmg: 1400, fuse: 0.55 },
    unlock: 0,
  },
  lancer: {
    id: 'lancer', name: 'Lancer', color: 0x46e08a, accent: 0xe6fff2,
    desc: 'Long-range sniper. Slow fire, low HP. Super: piercing beam.',
    hp: 2300, speed: 225, reload: 1.9, ammo: 3,
    attack: { kind: 'single', count: 1, dmg: 1150, range: 700, speed: 1550, size: 6, spread: 0 },
    superCharge: 0.34,
    super: { kind: 'beam', range: 800, width: 34, dmg: 1700, windup: 0.18 },
    unlock: 50,
  },
  brute: {
    id: 'brute', name: 'Brute', color: 0xff8a3d, accent: 0x5a2d0c,
    desc: 'Short-range shotgun, high HP. Super: dash slam.',
    hp: 4800, speed: 245, reload: 1.1, ammo: 3,
    attack: { kind: 'shotgun', count: 5, dmg: 300, range: 255, speed: 1050, size: 6, spread: 0.55 },
    superCharge: 0.05,
    super: { kind: 'dash', range: 280, radius: 125, dmg: 1400, time: 0.24 },
    unlock: 150,
  },
  volt: {
    id: 'volt', name: 'Volt', color: 0x29e3ff, accent: 0xfff36b,
    desc: 'Mid range. Bolts chain to a 2nd target. Super: stun field.',
    hp: 2900, speed: 235, reload: 1.3, ammo: 3,
    attack: { kind: 'single', count: 1, dmg: 560, range: 460, speed: 1150, size: 7, spread: 0.02, chain: { range: 230, mult: 0.6 } },
    superCharge: 0.16,
    super: { kind: 'stun', range: 380, radius: 135, dmg: 450, stun: 1.5, fuse: 0.35 },
    unlock: 100,
  },
  phantom: {
    id: 'phantom', name: 'Phantom', color: 0xb36bff, accent: 0x29e3ff,
    desc: 'Short range, fast. Vanishes for 1 s after a knockout. Super: blink + decoy.',
    hp: 2700, speed: 285, reload: 1.0, ammo: 3,
    attack: { kind: 'shotgun', count: 2, dmg: 470, range: 210, speed: 1250, size: 7, spread: 0.22 },
    superCharge: 0.11,
    super: { kind: 'blink', range: 300, decoyHp: 900, decoyLife: 3 },
    invisAfterKO: 1,
    unlock: 200,
  },
  medic: {
    id: 'medic', name: 'Medic', color: 0x7dff5a, accent: 0xffffff,
    desc: 'Weak shot, heals nearby allies and clones. Super: shield bubble on all allies.',
    hp: 3000, speed: 230, reload: 1.2, ammo: 3,
    attack: { kind: 'single', count: 1, dmg: 280, range: 420, speed: 1000, size: 6, spread: 0.03 },
    superCharge: 0.22,
    super: { kind: 'shield', amount: 1100, time: 4 },
    heal: { radius: 260, perSec: 220 },
    unlock: 250,
  },
};
export const BRAWLER_IDS = ['blaster', 'lancer', 'brute', 'volt', 'phantom', 'medic'];

export const levelMult = (lvl) => 1 + 0.08 * (lvl - 1);
export const upgradeCost = (lvl) => 60 * lvl; // cost to go from lvl -> lvl+1
export const MAX_LEVEL = 5;

// Arenas are drawn in "landscape" coordinates (1400 x 900, my side on the LEFT, mirror-symmetric
// left/right) and then rotated for the portrait phone: 900 x 1400, my side at the BOTTOM.
// Every distance is unchanged by the rotation, so ranges and balance feel the same.
// WALLS / BUSHES / TRAPS / CORE are live bindings: setArena() swaps them before a match.
const OW = 1400, OH = 900;
export const ARENA = { w: OH, h: OW };
export const TILE = 64;
const mirror = (r) => [OW - r[0] - r[2], r[1], r[2], r[3]];
// rotate a landscape point/rect/vector into portrait: (x, y) -> (y, OW - x)
const rotP = (x, y) => ({ x: y, y: OW - x });
const rotR = ([x, y, w, h]) => ({ x: y, y: OW - x - w, w: h, h: w });
const build = (half, halfBush, centre = []) => ({
  walls: [...half, ...half.map(mirror), ...centre].map(rotR),
  bushes: [...halfBush, ...halfBush.map(mirror)].map(rotR),
});
export const ARENAS = {
  classic: { name: 'Neon Yard', ...build(
    [[300, 170, 60, 170], [300, 560, 60, 170], [470, 400, 130, 100], [560, 120, 160, 50], [560, 730, 160, 50]],
    [[150, 60, 130, 110], [150, 730, 130, 110], [400, 330, 70, 240], [600, 230, 100, 110], [600, 560, 100, 110]],
    [[665, 420, 70, 60]]) },
  // open hall with scattered pillars: room for 2v2 and for waves to surround you
  foundry: { name: 'Foundry', ...build(
    [[260, 140, 64, 64], [260, 696, 64, 64], [470, 300, 64, 64], [470, 536, 64, 64], [640, 160, 64, 64], [640, 676, 64, 64]],
    [[110, 380, 110, 140], [380, 60, 140, 90], [380, 750, 140, 90]],
    [[668, 418, 64, 64]]) },
  // lanes that funnel into a clear centre circle (Core Rush)
  crossroads: { name: 'Crossroads', ...build(
    [[250, 120, 200, 50], [250, 730, 200, 50], [420, 300, 50, 120], [420, 480, 50, 120], [560, 60, 50, 170], [560, 670, 50, 170]],
    [[120, 250, 110, 120], [120, 530, 110, 120], [470, 400, 90, 100]]) },
};
export let WALLS = ARENAS.classic.walls;
export let BUSHES = ARENAS.classic.bushes;
export const SPAWNS = [rotP(120, 450), rotP(OW - 120, 450)]; // me at the bottom, them at the top
export const CORE = { x: ARENA.w / 2, y: ARENA.h / 2, r: 115 };
export const FWD = [-1, 1]; // which way is "forward" (y) for team 0 / team 1
export const ownHalf = (team, p) => (team === 0 ? p.y >= ARENA.h / 2 : p.y <= ARENA.h / 2);

// ---------- traps (balance numbers) ----------
// spike:  pops up on a cycle; red warning flash first; damage + brief slow
// laser:  beam between two posts on an on/off timer; glows before firing; damage ticks
// gas:    poison circle that pulses on; damage ticks; you can't hide in bushes inside it
// pad:    bounce pad, always on; launches whoever steps on it in a fixed direction
export const TRAP = {
  spike: { size: 64, cycle: 3, warn: 0.6, up: 0.6, dmg: 450, slow: 0.55, slowT: 0.8 },
  laser: { on: 1.5, off: 2.5, warn: 0.6, width: 16, dmg: 350, tick: 0.3 },
  gas:   { r: 70, on: 3, off: 3, warn: 0.6, dmg: 220, tick: 0.5 },
  pad:   { r: 38, speed: 900, time: 0.35, cooldown: 0.6 },
  spawnClear: 2 * TILE, // nothing within 2 tiles of a spawn (plus the trap's own size)
  tierAt: (trophies) => (trophies < 60 ? 0 : trophies < 150 ? 1 : 2), // more traps higher up the ladder
  survivalMax: 8,       // Survival adds one extra trap per wave, up to this many
};
// Trap layouts in landscape coordinates for MY half (mirrored for the enemy); `centre` traps are not mirrored.
// t = tier needed (0 = always, 1 = 60+ trophies, 2 = 150+). Each trap gets a phase offset so they don't all fire together.
const LAYOUT = {
  classic: { half: [{ k: 'spike', x: 430, y: 250, t: 0 }, { k: 'pad', x: 330, y: 450, dx: 0.857, dy: 0.514, t: 0 }, { k: 'gas', x: 520, y: 640, t: 1 }, { k: 'spike', x: 430, y: 650, t: 1, ph: 1.5 }],
    centre: [{ k: 'laser', x1: 700, y1: 180, x2: 700, y2: 380, t: 2 }, { k: 'laser', x1: 700, y1: 520, x2: 700, y2: 720, t: 2, ph: 2 }] },
  foundry: { half: [{ k: 'spike', x: 380, y: 450, t: 0 }, { k: 'pad', x: 560, y: 450, dx: 0, dy: 1, t: 0 }, { k: 'gas', x: 560, y: 790, t: 1 }, { k: 'spike', x: 310, y: 580, t: 1, ph: 1.5 }],
    centre: [{ k: 'laser', x1: 700, y1: 240, x2: 700, y2: 400, t: 2 }, { k: 'laser', x1: 700, y1: 500, x2: 700, y2: 660, t: 2, ph: 2 }] },
  crossroads: { half: [{ k: 'spike', x: 340, y: 220, t: 0 }, { k: 'pad', x: 330, y: 450, dx: 1, dy: 0, t: 0 }, { k: 'gas', x: 640, y: 290, r: 60, t: 1 }, { k: 'spike', x: 480, y: 650, t: 1, ph: 1.5 }],
    centre: [{ k: 'laser', x1: 700, y1: 180, x2: 700, y2: 320, t: 2 }, { k: 'laser', x1: 700, y1: 580, x2: 700, y2: 720, t: 2, ph: 2 }] },
};
const rotTrap = (d) => {
  const o = { ...d };
  if (d.k === 'laser') { const a = rotP(d.x1, d.y1), b = rotP(d.x2, d.y2); Object.assign(o, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
  else { const p = rotP(d.x, d.y); o.x = p.x; o.y = p.y; }
  if (d.k === 'pad') { o.dx = d.dy; o.dy = -d.dx; } // rotate the launch direction too
  return o;
};
const mirT = (d) => (d.k === 'laser' ? { ...d, x1: OW - d.x1, x2: OW - d.x2 } : { ...d, x: OW - d.x, dx: d.dx != null ? -d.dx : undefined });
// how far a trap reaches from its centre (for the spawn-clearance rule)
export const trapReach = (t) => (t.k === 'spike' ? TRAP.spike.size * 0.71 : t.k === 'gas' ? (t.r || TRAP.gas.r) : t.k === 'pad' ? TRAP.pad.r : 0);
export function trapClearOfSpawns(t) {
  const pts = t.k === 'laser' ? [[t.x1, t.y1], [t.x2, t.y2], [(t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2]] : [[t.x, t.y]];
  return SPAWNS.every((s) => pts.every(([x, y]) => Math.hypot(x - s.x, y - s.y) >= TRAP.spawnClear + trapReach(t) + 40));
}
export function trapsFor(arena, tier) {
  if (tier == null || tier < 0) return [];
  const L = LAYOUT[arena] || LAYOUT.classic;
  const all = [...L.half, ...L.half.map(mirT), ...L.centre].filter((d) => d.t <= tier).map(rotTrap);
  return all.filter(trapClearOfSpawns).map((d, i) => ({ ...d, id: i, ph: d.ph || 0 }));
}
// Survival: one extra trap per wave, on a free spot (clear of spawns, walls and other traps).
export function survivalTrap(n, existing) {
  let seed = 4242;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots = [];
  for (let y = 300; y <= 1100; y += 80) for (let x = 130; x <= 770; x += 80) spots.push([x, y]);
  const order = spots.map((p) => [rnd(), p]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  for (const [x, y] of order) {
    const t = { k: n % 2 ? 'spike' : 'gas', x, y, id: 100 + n, ph: (n * 0.7) % 3, t: 0 };
    const reach = trapReach(t);
    if (!trapClearOfSpawns(t)) continue;
    if (WALLS.some((w) => Math.hypot(x - Math.max(w.x, Math.min(x, w.x + w.w)), y - Math.max(w.y, Math.min(y, w.y + w.h))) < reach + 12)) continue;
    if (existing.some((o) => Math.hypot((o.x ?? (o.x1 + o.x2) / 2) - x, (o.y ?? (o.y1 + o.y2) / 2) - y) < 150)) continue;
    return t;
  }
  return null;
}
export let TRAPS = [];
export function setTraps(list) { TRAPS = list; }

export let arenaId = 'classic';
export function setArena(id) { const a = ARENAS[id] || ARENAS.classic; arenaId = ARENAS[id] ? id : 'classic'; WALLS = a.walls; BUSHES = a.bushes; }

export const MATCH = { time: 120, koToWin: 3, respawn: 3 };

// ---------- Profile ----------
// The portrait preview keeps its own save so it can never touch the real profile.
const KEY = 'doppel.profile.v1_preview';
const REAL_KEY = 'doppel.profile.v1'; // read once (never written) to start the preview with your progress
const defaults = () => ({
  name: '', trophies: 0, coins: 0,
  levels: { blaster: 1, lancer: 1, brute: 1, volt: 1, phantom: 1, medic: 1 },
  selected: 'blaster',
  cloneHistory: [], // last 5 match stat records (newest first)
  feedback: [],     // "did the clone feel like them?" answers
  matches: 0,
  deck: ['self', 'rex', 'mia', 'zed', 'rk:Ana', 'rk:Bo', 'rk:Cy', 'rk:Dee'], // 8 clone card ids
  cards: [],        // captured clone cards
  met: [],          // friend clones met through share links
  shards: 0,        // second currency (quests, trophy road) for skins
  unlocked: [],     // brawlers unlocked on the trophy road
  roadClaimed: [],  // trophy-road milestones already granted (once only)
  skins: [], equipped: {},
  quests: null,     // { day, list: [{ id, progress, done }] }
  survivalBest: {}, // best wave per brawler
  mode: 'duel',
});

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(REAL_KEY));
    if (p) return { ...defaults(), ...p, levels: { ...defaults().levels, ...p.levels } };
  } catch (e) { /* ignore */ }
  return defaults();
}
export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
}
export const isUnlocked = (p, id) => BRAWLERS[id].unlock === 0 || (p.unlocked || []).includes(id);
