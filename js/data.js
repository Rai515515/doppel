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
};
export const BRAWLER_IDS = ['blaster', 'lancer', 'brute'];

export const levelMult = (lvl) => 1 + 0.08 * (lvl - 1);
export const upgradeCost = (lvl) => 60 * lvl; // cost to go from lvl -> lvl+1
export const MAX_LEVEL = 5;

// Arena 1400 x 900, mirror-symmetric left/right so both sides are fair.
export const ARENA = { w: 1400, h: 900 };
const half = [
  // [x, y, w, h] on the left half; mirrored automatically
  [300, 170, 60, 170],
  [300, 560, 60, 170],
  [470, 400, 130, 100],
  [560, 120, 160, 50],
  [560, 730, 160, 50],
];
const halfBush = [
  [150, 60, 130, 110],
  [150, 730, 130, 110],
  [400, 330, 70, 240],
  [600, 230, 100, 110],
  [600, 560, 100, 110],
];
const mirror = (r) => [ARENA.w - r[0] - r[2], r[1], r[2], r[3]];
export const WALLS = [...half, ...half.map(mirror), [665, 420, 70, 60]]
  .map(([x, y, w, h]) => ({ x, y, w, h }));
export const BUSHES = [...halfBush, ...halfBush.map(mirror)]
  .map(([x, y, w, h]) => ({ x, y, w, h }));
export const SPAWNS = [{ x: 120, y: 450 }, { x: ARENA.w - 120, y: 450 }];

export const MATCH = { time: 120, koToWin: 3, respawn: 3 };

// ---------- Profile ----------
const KEY = 'doppel.profile.v1';
const defaults = () => ({
  name: '', trophies: 0, coins: 0,
  levels: { blaster: 1, lancer: 1, brute: 1 },
  selected: 'blaster',
  cloneHistory: [], // last 5 match stat records (newest first)
  feedback: [],     // "did the clone feel like them?" answers
  matches: 0,
  deck: ['self', 'rex', 'mia', 'zed'], // 4 clone card ids
  cards: [],        // captured clone cards
  met: [],          // friend clones met through share links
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
export const isUnlocked = (p, id) => p.trophies >= BRAWLERS[id].unlock;
