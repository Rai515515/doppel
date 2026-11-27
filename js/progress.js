// Progression: trophy road, skins, daily quests.
import { BRAWLERS } from './data.js';

// ---------- skins: 2 neon colour variants per brawler (body tint + glow colour) ----------
const SKIN_STYLES = {
  blaster: [['Toxic', 0xc8ff9a, 0x7dff5a], ['Solar', 0xffe08a, 0xffaa00]],
  lancer:  [['Ghost', 0xd8f6ff, 0xffffff], ['Crimson', 0xffb0b0, 0xff2a4a]],
  brute:   [['Magma', 0xffb48a, 0xff5a00], ['Glacier', 0xb8e8ff, 0x29b6ff]],
  volt:    [['Overload', 0xfff4a0, 0xfff36b], ['Void', 0xd8b8ff, 0x9d4bff]],
  phantom: [['Shade', 0x9a9ab8, 0x5a5aff], ['Neon Rose', 0xffb8e6, 0xff3d8b]],
  medic:   [['Aurora', 0xb8fff0, 0x29ffd0], ['Gold Cross', 0xffe6a0, 0xffd23f]],
};
export const SKINS = Object.entries(SKIN_STYLES).flatMap(([b, list]) =>
  list.map(([name, tint, glow], i) => ({ id: `${b}_${i + 1}`, brawler: b, name, tint, glow, cost: 60 })));
export const skinById = (id) => SKINS.find((s) => s.id === id);
export function equippedSkin(profile, brawler) {
  const id = (profile.equipped || {})[brawler];
  return id && (profile.skins || []).includes(id) ? skinById(id) : null;
}

// ---------- trophy road: a milestone every 25 trophies, each granted once ----------
export const ROAD = [
  { at: 25, coins: 100 },
  { at: 50, brawler: 'lancer' },
  { at: 75, shards: 40 },
  { at: 100, brawler: 'volt' },
  { at: 125, skin: 'blaster_1' },
  { at: 150, brawler: 'brute' },
  { at: 175, coins: 250 },
  { at: 200, brawler: 'phantom' },
  { at: 225, shards: 80 },
  { at: 250, brawler: 'medic' },
  { at: 275, skin: 'volt_2' },
  { at: 300, coins: 500, shards: 120 },
];
export const rewardText = (m) => [m.coins && `${m.coins} coins`, m.shards && `${m.shards} shards`, m.brawler && `${BRAWLERS[m.brawler].name} unlocked`, m.skin && `${skinById(m.skin).name} skin`].filter(Boolean).join(' + ');
// Grant every milestone at or below the current trophies that hasn't been granted yet.
export function claimRoad(profile) {
  profile.roadClaimed = profile.roadClaimed || []; profile.unlocked = profile.unlocked || []; profile.skins = profile.skins || [];
  const got = [];
  for (const m of ROAD) {
    if (profile.trophies < m.at || profile.roadClaimed.includes(m.at)) continue;
    profile.roadClaimed.push(m.at);
    if (m.coins) profile.coins += m.coins;
    if (m.shards) profile.shards = (profile.shards || 0) + m.shards;
    if (m.brawler && !profile.unlocked.includes(m.brawler)) profile.unlocked.push(m.brawler);
    if (m.skin && !profile.skins.includes(m.skin)) profile.skins.push(m.skin);
    got.push(m);
  }
  return got;
}

// ---------- daily quests: 3 per local day ----------
const QUESTS = [
  { id: 'deploy10', text: 'Deploy 10 clones', goal: 10, coins: 60, shards: 10, count: (r) => r.deploys },
  { id: 'capture1', text: 'Capture 1 clone', goal: 1, coins: 80, shards: 15, count: (r) => (r.captured ? 1 : 0) },
  { id: 'wincore', text: 'Win a Core Rush', goal: 1, coins: 80, shards: 15, count: (r) => (r.mode === 'core' && r.result === 'win' ? 1 : 0) },
  { id: 'winduel2', text: 'Win 2 Duels', goal: 2, coins: 70, shards: 10, count: (r) => (r.mode === 'duel' && r.result === 'win' ? 1 : 0) },
  { id: 'wave5', text: 'Reach wave 5 in Survival', goal: 1, coins: 90, shards: 20, count: (r) => (r.mode === 'survival' && r.waves >= 5 ? 1 : 0) },
  { id: 'ko6', text: 'Knock out 6 enemy brawlers', goal: 6, coins: 60, shards: 10, count: (r) => r.kos },
  { id: 'duo1', text: 'Play a Mirror Duo', goal: 1, coins: 50, shards: 10, count: (r) => (r.mode === 'duo' ? 1 : 0) },
  { id: 'super5', text: 'Use your Super 5 times', goal: 5, coins: 50, shards: 10, count: (r) => r.supers },
];
export const questDef = (id) => QUESTS.find((q) => q.id === id);
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; // local midnight
function pickFor(day) {
  let seed = [...day].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ids = QUESTS.map((q) => q.id);
  const out = [];
  while (out.length < 3) { const id = ids[Math.floor(rnd() * ids.length)]; if (!out.includes(id)) out.push(id); }
  return out;
}
// Make sure today's 3 quests exist (new day = fresh quests).
export function ensureQuests(profile, now = new Date()) {
  const day = dayKey(now);
  if (!profile.quests || profile.quests.day !== day) profile.quests = { day, list: pickFor(day).map((id) => ({ id, progress: 0, done: false })) };
  return profile.quests;
}
// Apply one finished match. Completed quests pay out immediately; returns those.
export function progressQuests(profile, r, now = new Date()) {
  const q = ensureQuests(profile, now), done = [];
  for (const it of q.list) {
    if (it.done) continue;
    const d = questDef(it.id);
    it.progress = Math.min(d.goal, it.progress + (d.count(r) || 0));
    if (it.progress >= d.goal) { it.done = true; profile.coins += d.coins; profile.shards = (profile.shards || 0) + d.shards; done.push(d); }
  }
  return done;
}
