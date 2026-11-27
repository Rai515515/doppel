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

// Arenas are 1400 x 900 and mirror-symmetric left/right so both sides are fair.
// WALLS / BUSHES / SPAWNS / CORE are live bindings: setArena() swaps them before a match.
export const ARENA = { w: 1400, h: 900 };
const mirror = (r) => [ARENA.w - r[0] - r[2], r[1], r[2], r[3]];
const build = (half, halfBush, centre = []) => ({
  walls: [...half, ...half.map(mirror), ...centre].map(([x, y, w, h]) => ({ x, y, w, h })),
  bushes: [...halfBush, ...halfBush.map(mirror)].map(([x, y, w, h]) => ({ x, y, w, h })),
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
export const SPAWNS = [{ x: 120, y: 450 }, { x: ARENA.w - 120, y: 450 }];
export const CORE = { x: ARENA.w / 2, y: ARENA.h / 2, r: 115 };
export let arenaId = 'classic';
export function setArena(id) { const a = ARENAS[id] || ARENAS.classic; arenaId = ARENAS[id] ? id : 'classic'; WALLS = a.walls; BUSHES = a.bushes; }

export const MATCH = { time: 120, koToWin: 3, respawn: 3 };

// ---------- Profile ----------
const KEY = 'doppel.profile.v1';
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
    const p = JSON.parse(localStorage.getItem(KEY));
    if (p) return { ...defaults(), ...p, levels: { ...defaults().levels, ...p.levels } };
  } catch (e) { /* ignore */ }
  return defaults();
}
export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
}
export const isUnlocked = (p, id) => BRAWLERS[id].unlock === 0 || (p.unlocked || []).includes(id);
