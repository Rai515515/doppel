// Clone cards: what a captured clone is, its traits, its energy cost, and the starter/ladder pools.
import { BRAWLER_IDS } from './data.js';
export const DECK_SIZE = 8, HAND_SIZE = 4;
import { PRESETS } from './clone.js';

export const MAX_CARD_LEVEL = 10;
export const ENERGY = { max: 10, every: 2.5, start: 4 };
export const CLONE_LIFE = 20;      // seconds a deployed clone stays
export const CLONE_HP = 0.75;      // deployed clones have 75% of a hero's HP (keeps heroes central)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const withReaction = (s) => ({ ...s, reaction: clamp(0.4 - s.acc * 0.3, 0.14, 0.4) });

// Trait scores: ~1 = typical, higher = more pronounced. The top two become badges.
const TRAITS = {
  'Rusher':      (s) => (s.approach - 0.45) * 3 + (300 - s.dist) / 150,
  'Bush camper': (s) => s.bush / 0.12,
  'Sniper':      (s) => (s.dist - 300) / 120 + (s.brawler === 'lancer' ? 0.8 : 0),
  'Dodger':      (s) => s.dodge / 0.35,
  'Finisher':    (s) => (0.65 - s.superHp) / 0.2,
  'Zig-zagger':  (s) => s.strafe / 0.75,
};
export function traitsOf(style) {
  return Object.entries(TRAITS).map(([k, f]) => [k, f(style)]).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
}
// Strength 0..1 from skill stats → energy cost 2..5 (higher levels cost a little more).
export function strengthOf(style) {
  return clamp(style.acc * 0.35 + style.dodge * 0.25 + clamp(style.lead / 1.2, 0, 1) * 0.15 + clamp(style.fire / 1.4, 0, 1) * 0.15 + style.approach * 0.1, 0, 1);
}
// Energy cost and stat bonus come from rarity: rarer clones cost more and hit harder.
const RARITY_COST = { common: 2, rare: 3, epic: 4, legendary: 5 };
export const RARITY_MULT = { common: 0.9, rare: 1, epic: 1.12, legendary: 1.25 };
export function costOf(card) { return RARITY_COST[rarityOf(card)]; }

export const FOUNDERS = [
  { id: 'rex', name: 'Rex the Rusher', short: 'Rex', brawler: 'brute', level: 1, owner: 'founder',
    style: withReaction({ dist: 110, approach: 0.95, strafe: 0.5, dodge: 0.25, lead: 0.2, acc: 0.55, superHp: 0.85, bush: 0.02, fire: 1.4 }) },
  { id: 'mia', name: 'Mia the Camper', short: 'Mia', brawler: 'blaster', level: 1, owner: 'founder',
    style: withReaction({ dist: 360, approach: 0.25, strafe: 0.35, dodge: 0.4, lead: 0.4, acc: 0.55, superHp: 0.35, bush: 0.75, fire: 0.7 }) },
  { id: 'zed', name: 'Zed the Sniper', short: 'Zed', brawler: 'lancer', level: 1, owner: 'founder',
    style: withReaction({ dist: 640, approach: 0.2, strafe: 0.6, dodge: 0.35, lead: 0.9, acc: 0.6, superHp: 0.5, bush: 0.1, fire: 0.6 }) },
];

// 4 rookie clones so a new player can fill an 8-card deck (always common).
export const ROOKIES = [
  ['Ana', 'blaster', { dist: 300, approach: 0.6, strafe: 0.7, dodge: 0.2, lead: 0.2, acc: 0.4, superHp: 0.7, bush: 0.1, fire: 0.8 }],
  ['Bo', 'brute', { dist: 150, approach: 0.8, strafe: 0.4, dodge: 0.15, lead: 0.1, acc: 0.4, superHp: 0.8, bush: 0.05, fire: 1.0 }],
  ['Cy', 'lancer', { dist: 560, approach: 0.3, strafe: 0.5, dodge: 0.2, lead: 0.4, acc: 0.45, superHp: 0.6, bush: 0.1, fire: 0.5 }],
  ['Dee', 'blaster', { dist: 340, approach: 0.4, strafe: 0.9, dodge: 0.25, lead: 0.2, acc: 0.38, superHp: 0.5, bush: 0.3, fire: 0.7 }],
].map(([name, brawler, st]) => ({ id: 'rk:' + name, name: 'Rookie ' + name, short: name, brawler, level: 1, owner: 'rookie', style: withReaction(st) }));

// 12 ladder personalities, generated from a fixed seed so every phone gets the same ones.
const POOL_NAMES = ['Rusty', 'Pixel', 'Nova', 'Bolt', 'Ziggy', 'Mako', 'Juno', 'Kite', 'Echo', 'Fizz', 'Onyx', 'Tala'];
const ARCHETYPES = [
  { dist: [100, 200], approach: [0.75, 0.95], bush: [0, 0.08], superHp: [0.6, 0.9] },   // rusher
  { dist: [320, 420], approach: [0.2, 0.4], bush: [0.4, 0.7], superHp: [0.3, 0.5] },    // camper
  { dist: [520, 680], approach: [0.15, 0.35], bush: [0.05, 0.2], superHp: [0.4, 0.6] }, // sniper
  { dist: [240, 340], approach: [0.45, 0.65], bush: [0.05, 0.2], superHp: [0.15, 0.3] },// finisher
];
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
export const POOL = POOL_NAMES.map((name, i) => {
  const r = seeded(1000 + i * 7919);
  const A = ARCHETYPES[i % 4];
  const pick = ([a, b]) => a + r() * (b - a);
  const brawler = { Juno: 'medic', Pixel: 'volt' }[name] || (i % 4 === 2 ? 'lancer' : i % 4 === 0 ? 'brute' : BRAWLER_IDS[Math.floor(r() * 6)]);
  const style = withReaction({
    dist: pick(A.dist), approach: pick(A.approach), bush: pick(A.bush), superHp: pick(A.superHp),
    strafe: 0.2 + r() * 1.6, dodge: 0.1 + r() * 0.6, lead: r() * 0.9, acc: 0.35 + r() * 0.35, fire: 0.6 + r() * 0.7,
  });
  return { id: 'p:' + name, name, short: name, brawler, level: 1, owner: 'pool', style };
});

// Ladder skill scaling: weaker clones at low trophies.
export function scaleSkill(style, diff) {
  const k = diff === 'easy' ? 0.6 : diff === 'normal' ? 0.82 : 1;
  return withReaction({ ...style, acc: style.acc * k, dodge: style.dodge * k, lead: style.lead * k, fire: style.fire * (0.75 + 0.25 * k) });
}

export function selfCard(profile, cloneStyleFn) {
  const st = cloneStyleFn(profile.cloneHistory);
  const style = st || { ...PRESETS.normal, brawler: profile.selected };
  return { id: 'self', name: (profile.name || 'You') + ' (you)', short: profile.name || 'You', brawler: st ? st.brawler : profile.selected, level: 1, owner: 'self', style, untrained: !st };
}
export function friendCard(f) {
  return { id: 'f:' + f.name + ':' + f.style.brawler, name: f.name, short: f.name, brawler: f.style.brawler, level: 1, owner: 'friend', style: { ...f.style } };
}

// collection = founders + self + captured (stored in profile.cards)
export function allCards(profile, cloneStyleFn) {
  return [selfCard(profile, cloneStyleFn), ...FOUNDERS, ...ROOKIES, ...(profile.cards || [])];
}
export function capture(profile, card) {
  profile.cards = profile.cards || [];
  const have = profile.cards.find((c) => c.id === card.id);
  if (have) { have.level = Math.min(MAX_CARD_LEVEL, have.level + 1); have.style = { ...card.style }; return { card: have, dup: true }; }
  const c = { ...card, level: 1, capturedAt: Date.now() };
  profile.cards.push(c);
  return { card: c, dup: false };
}

// Rarity from clone strength + how many traits are pronounced. Founders are always rare.
export const RARITIES = ['common', 'rare', 'epic', 'legendary'];
export function strongTraits(style) { return Object.values(TRAITS).filter((f) => f(style) >= 1.6).length; }
export function rarityOf(card) {
  if (card.owner === 'founder') return 'rare';
  if (card.owner === 'rookie') return 'common';
  const st = strengthOf(card.style), n = strongTraits(card.style);
  if (n >= 3 && st >= 0.55) return 'legendary';
  if (st >= 0.56 || (n >= 3 && st >= 0.45)) return 'epic';
  if (st >= 0.45 || n >= 2) return 'rare';
  return 'common';
}
