// App shell: menus, HUD, progression, share links.
import { BRAWLERS, BRAWLER_IDS, MAX_LEVEL, upgradeCost, loadProfile, saveProfile, isUnlocked } from './data.js';
import { PRESETS, ladderDifficulty, cloneStyle, pushHistory, encodeClone, decodeClone } from './clone.js';
import { ArenaScene } from './game.js';
import { makeTextures } from './textures.js';
import { Controls } from './input.js';
import { unlockAudio, sfx, setMuted, isMuted, setSfx, setMusic, musicPlaying } from './audio.js';
import { POOL, FOUNDERS, ROOKIES, traitsOf, costOf, allCards, selfCard, friendCard, capture, scaleSkill, MAX_CARD_LEVEL, rarityOf, DECK_SIZE } from './cards.js';
import { ROAD, SKINS, rewardText, claimRoad, ensureQuests, progressQuests, questDef, equippedSkin, skinById } from './progress.js';

const $ = (s) => document.querySelector(s);
const profile = loadProfile();
const SETTINGS_DEFAULT = { stick: 'M', sens: 1, lefty: false, sound: true, music: true, glow: true };
profile.settings = { ...SETTINGS_DEFAULT, ...(profile.settings || {}) };
window.__doppel = { profile };

// ---------- Phaser ----------
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const ART_BRAWLERS = ['blaster', 'lancer', 'brute', 'volt', 'phantom', 'medic'];
class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }
  preload() {
    for (const id of ART_BRAWLERS) this.load.image('br_' + id, `assets/br_${id}.png`);
    for (const t of ['tile_floor', 'tile_wall', 'tile_bush', 'tile_spawn']) this.load.image(t, `assets/${t}.png`);
    this.load.on('loaderror', (f) => { window.__doppel.missing = (window.__doppel.missing || []).concat(f.key); console.error('missing asset ' + f.key); });
  }
  create() {
    makeTextures(this);
    this.registry.set('dpr', DPR);
    portraits = {};
    for (const id of ART_BRAWLERS) portraits[id] = `assets/por_${id}.png`;
    ready();
  }
}
let portraits = {};
const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', backgroundColor: '#1d1f30',
  width: innerWidth * DPR, height: innerHeight * DPR,
  scale: { mode: Phaser.Scale.NONE, zoom: 1 / DPR },
  render: { antialias: true, powerPreference: 'high-performance' },
  fps: { target: 60 },
  scene: [BootScene, ArenaScene],
});
window.__doppel.game = game;
function fit() { game.scale.resize(innerWidth * DPR, innerHeight * DPR); }
window.addEventListener('resize', () => setTimeout(fit, 50));
window.addEventListener('orientationchange', () => setTimeout(fit, 250));

// ---------- HUD ----------
const hud = {
  setMode(sc) {
    this._cc = null;
    if (sc.mode === 'survival') { $('#nm-blue').textContent = 'Waves cleared'; $('#nm-red').textContent = 'Lives'; this.score([0, sc.lives]); }
    if (sc.mode === 'core') { $('#nm-blue').textContent = sc.player.name + ' · control'; $('#nm-red').textContent = sc.enemy.name + ' · control'; }
    if (sc.mode === 'duo') { $('#nm-blue').textContent = sc.player.name + ' + clone'; $('#nm-red').textContent = sc.enemy.name + ' + clone'; }
  },
  setNames(a, b) { this.respawn(null); $('#banner').className = ''; $('#nm-blue').textContent = a; $('#nm-red').textContent = b; $('#sc-blue').textContent = 0; $('#sc-red').textContent = 0; },
  banner(text, cls) {
    const el = $('#banner'); el.className = ''; void el.offsetWidth; el.textContent = text; el.className = 'show ' + (cls || '');
  },
  score(s) { $('#sc-blue').textContent = s[0]; $('#sc-red').textContent = s[1]; },
  respawn(t) { const el = $('#respawn'); if (t == null) el.classList.add('hidden'); else { el.classList.remove('hidden'); el.textContent = `Respawning in ${Math.ceil(t)}…`; } },
  hurt() { const v = $('#vignette'); v.classList.add('on'); clearTimeout(this._v); this._v = setTimeout(() => v.classList.remove('on'), 60); },
  superFlash() { if (navigator.vibrate) navigator.vibrate(30); },
  superUsed() {},
  toast(m) { toast(m); },
  // the hand of clone cards at the bottom middle
  setHand(sc) {
    const box = $('#hand'); box.innerHTML = '';
    const nx = sc.queue[0][0];
    if (nx) { const el = document.createElement('div'); el.className = 'hcard next b-' + nx.brawler + ' r-' + rarityOf(nx); el.innerHTML = `<div class="cost">${nx.cost}</div><img src="${portraits[nx.brawler]}" alt=""><div class="cn">${esc(nx.short || nx.name)}</div>`; box.appendChild(el); }
    sc.hands[0].forEach((c, i) => {
      const el = document.createElement('div');
      el.className = 'hcard b-' + c.brawler + ' r-' + rarityOf(c); el.dataset.slot = i; el.dataset.cost = c.cost;
      el.innerHTML = `<div class="cost">${c.cost}</div><img src="${portraits[c.brawler]}" alt=""><div class="cn">${esc(c.short || c.name)}</div>`;
      box.appendChild(el);
    });
    this._e = -1;
  },
  tick(sc) {
    if (tut) tutTick(sc);
    const e = sc.energy[0];
    $('#energy-fill').style.transform = `scaleX(${e / 10})`;
    const ei = Math.floor(e);
    if (ei !== this._e) {
      this._e = ei; $('#energy-num').textContent = ei;
      for (const el of document.querySelectorAll('.hcard[data-slot]')) el.classList.toggle('poor', +el.dataset.cost > e);
    }
    const t = Math.max(0, Math.ceil(sc.clock));
    let s = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    if (sc.mode === 'survival') s = `Wave ${Math.max(1, sc.wave)}`;
    if (sc.mode === 'core') { const c = sc.control.map(Math.floor); if (c.join() !== this._cc) { this._cc = c.join(); $('#sc-blue').textContent = c[0] + '%'; $('#sc-red').textContent = c[1] + '%'; } }
    if (s !== this._t) { this._t = s; const el = $('#timer'); el.textContent = s; el.classList.toggle('low', t <= 15); }
    const c = Math.round(sc.player.superCharge * 100);
    if (c !== this._c) { this._c = c; const b = $('#superbtn'); b.style.setProperty('--c', c); b.classList.toggle('ready', c >= 100); }
  },
};
const controls = new Controls($('#controls'), $('#superbtn'));
window.addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
  $('#hud').classList.toggle('hidden', id !== 'hud');
  $('#menus').classList.toggle('hidden', id === 'hud');
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2400); }
const save = () => saveProfile(profile);
const ensureName = () => { if (!profile.name) { profile.name = 'Player' + Math.floor(100 + Math.random() * 900); $('#pname').value = profile.name; save(); } return profile.name; };

let friend = null; // clone from a share link
function readHash() {
  const m = location.hash.match(/[#&]c=([A-Za-z0-9_-]+)/);
  friend = m ? decodeClone(m[1]) : null;
  window.__doppel.friend = friend;
}

function styleChips(st) {
  const chips = [];
  chips.push(st.approach > 0.6 ? 'Aggressive' : st.approach < 0.4 ? 'Cautious' : 'Balanced');
  chips.push(st.dist > 420 ? 'Long range' : st.dist < 230 ? 'Up close' : 'Mid range');
  if (st.strafe > 0.8) chips.push('Zig-zagger');
  if (st.dodge > 0.45) chips.push('Dodgy');
  if (st.lead > 0.5) chips.push('Leads shots');
  if (st.bush > 0.2) chips.push('Bush lurker');
  chips.push(st.superHp > 0.75 ? 'Supers early' : st.superHp < 0.4 ? 'Saves Super to finish' : 'Supers mid-fight');
  return chips.map((c) => `<span class="chip">${c}</span>`).join('');
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const OWNER = { self: 'Your clone', founder: 'Founder', pool: 'Captured', friend: 'Friend' };
function cardHTML(c, opts = {}) {
  const st = c.style;
  const bar = (label, v) => `<div>${label}<i><b style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></b></i></div>`;
  const rar = rarityOf(c);
  return `<div class="ccard b-${c.brawler} r-${rar}${opts.indeck ? ' indeck' : ''}" data-id="${esc(c.id)}">
    <div class="cost">${costOf(c)}</div>${c.owner !== 'self' ? `<div class="clv">Lv ${c.level}</div>` : ''}
    <img src="${portraits[c.brawler]}" alt=""><div class="cn">${esc(c.short || c.name)}</div><div class="rar">${rar}</div>
    <div class="badges">${traitsOf(st).map((t) => `<span>${t}</span>`).join('')}</div>
    ${opts.detail ? `<div class="own">${OWNER[c.owner]}${c.untrained ? ' · still learning' : ''} · ${BRAWLERS[c.brawler].name}</div>
      <div class="stats">${bar('Aggro', st.approach)}${bar('Range', st.dist / 700)}${bar('Dodge', st.dodge)}${bar('Aim', st.acc)}</div>` : ''}
  </div>`;
}
const cards = () => allCards(profile, cloneStyle);
function deckCards() {
  const all = cards();
  const d = (profile.deck || []).map((id) => all.find((c) => c.id === id)).filter(Boolean);
  return d.length ? d.slice(0, DECK_SIZE) : [all[0], ...FOUNDERS, ...ROOKIES].slice(0, DECK_SIZE);
}
function renderDeck() {
  const all = cards(), deck = deckCards();
  const avg = deck.reduce((a, c) => a + costOf(c), 0) / Math.max(1, deck.length);
  $('#deck-info').textContent = `${deck.length}/${DECK_SIZE} · avg cost ${avg.toFixed(1)}`;
  $('#deckslots').innerHTML = [...Array(DECK_SIZE).keys()].map((i) => deck[i] ? cardHTML(deck[i], { indeck: true }) : '<div class="empty">empty</div>').join('');
  const ids = deck.map((c) => c.id);
  $('#deckpool').innerHTML = all.map((c) => cardHTML(c, { indeck: ids.includes(c.id) })).join('');
  for (const el of document.querySelectorAll('#deck .ccard')) el.onclick = () => {
    const id = el.dataset.id, d = deckCards().map((c) => c.id);
    if (d.includes(id)) { if (d.length <= 1) { toast('Keep at least 1 card'); return; } profile.deck = d.filter((x) => x !== id); }
    else if (d.length >= DECK_SIZE) { toast('Deck full — tap a card in your deck to remove it'); return; }
    else profile.deck = [...d, id];
    sfx.card(); save(); renderDeck();
  };
  show('deck');
}
function renderCollection() {
  const all = cards();
  $('#col-info').textContent = `${(profile.cards || []).length} captured`;
  $('#colgrid').innerHTML = all.map((c) => cardHTML(c, { detail: true })).join('');
  show('collection');
}

function renderQuests() {
  const q = ensureQuests(profile);
  document.querySelectorAll('.s-coins').forEach((e) => (e.textContent = profile.coins));
  document.querySelectorAll('.s-shards').forEach((e) => (e.textContent = profile.shards || 0));
  $('#q-reset').textContent = 'new quests at midnight';
  $('#qlist').innerHTML = q.list.map((it) => { const d = questDef(it.id);
    return `<div class="quest${it.done ? ' done' : ''}" data-q="${it.id}"><img src="assets/ic_quest.png" alt=""><div class="qt"><div>${d.text}</div><div class="bar"><i style="width:${(100 * it.progress / d.goal).toFixed(0)}%"></i></div></div>
      <div class="rw">${it.done ? '✔ done' : `${it.progress}/${d.goal}`}<br>+${d.coins} <img class="ic" style="width:16px;vertical-align:-3px" src="assets/ic_coin.png" alt=""> +${d.shards} <i class="gem"></i></div></div>`; }).join('');
  show('quests');
}
function renderRoad() {
  $('#road-info').textContent = `${profile.trophies} trophies`;
  const next = ROAD.find((m) => !profile.roadClaimed.includes(m.at));
  $('#roadtrack').innerHTML = ROAD.map((m) => {
    const got = profile.roadClaimed.includes(m.at);
    const icon = m.brawler ? `<img src="${portraits[m.brawler]}" alt="">` : m.skin ? `<div class="sw" style="background:radial-gradient(#${skinById(m.skin).glow.toString(16).padStart(6, '0')}, #05060f)"></div>` : m.coins ? '<img src="assets/ic_coin.png" alt="">' : '<i class="gem" style="width:26px;height:26px;margin:8px"></i>';
    return `<div class="mile ${got ? 'got' : next === m ? 'next' : 'locked'}" data-at="${m.at}"><div class="at"><img class="ic" style="width:18px;height:18px" src="assets/ic_trophy.png" alt=""> ${m.at}</div>${icon}<div>${rewardText(m)}</div><div class="st">${got ? '✔ claimed' : next === m ? `${m.at - profile.trophies} to go` : ''}</div></div>`;
  }).join('');
  show('road');
}

function renderHome() {
  const sel = profile.selected;
  $('#pname').value = profile.name;
  $('#h-trophies').textContent = profile.trophies; $('#h-coins').textContent = profile.coins;
  $('#h-portrait').src = portraits[sel];
  $('#h-bname').textContent = BRAWLERS[sel].name;
  $('#h-blevel').textContent = 'Power ' + profile.levels[sel];
  { const d = ladderDifficulty(profile.trophies), m = profile.mode || 'duel';
    const L = { duel: ['Play Duel', `1v1 vs ${d === 'easy' ? 'an' : 'a'} ${d} clone · +8 / −5 🏆`], duo: ['Play Mirror Duo', '2v2: you + your clone · +8 / −5 🏆'], survival: ['Play Survival', `waves of clones · best ${profile.survivalBest[sel] || 0} with ${BRAWLERS[sel].name}`], core: ['Play Core Rush', 'hold the centre to 100% · +8 / −5 🏆'] }[m];
    $('#h-play').textContent = L[0]; $('#h-diff').textContent = L[1];
    for (const b of document.querySelectorAll('#modes button')) b.classList.toggle('on', b.dataset.m === m); }
  $('#h-shards').textContent = profile.shards || 0;
  { const q = ensureQuests(profile); const open = q.list.filter((x) => !x.done).length; $('#h-qdot').textContent = open || ''; }
  $('#h-ncards').textContent = `(${cards().length})`;
  $('#mute').textContent = isMuted() ? '🔇' : '🔊';
  const st = cloneStyle(profile.cloneHistory);
  $('#clone-card').innerHTML = st
    ? `Your clone learned from <b>${st.matches}</b> match${st.matches > 1 ? 'es' : ''} (plays ${BRAWLERS[st.brawler].name}):<br>${styleChips(st)}`
    : 'Play a match and your clone starts learning how you play.';
  if (friend) {
    $('#friend-card').classList.remove('hidden');
    $('#friend-title').textContent = `Fight ${friend.name}'s clone — win to capture it`;
    $('#friend-sub').innerHTML = `${BRAWLERS[friend.style.brawler].name} · ${styleChips(friend.style)}`;
  } else $('#friend-card').classList.add('hidden');
  show('home');
}

function renderSelect() {
  document.querySelectorAll('.s-trophies').forEach((e) => (e.textContent = profile.trophies));
  document.querySelectorAll('.s-coins').forEach((e) => (e.textContent = profile.coins));
  const box = $('#cards'); box.innerHTML = '';
  for (const id of BRAWLER_IDS) {
    const B = BRAWLERS[id], lvl = profile.levels[id], un = isUnlocked(profile, id);
    const c = document.createElement('div');
    c.className = 'card' + (profile.selected === id ? ' sel' : '') + (un ? '' : ' locked');
    const cost = upgradeCost(lvl);
    c.innerHTML = `<img src="${portraits[id]}" alt=""><div class="nm">${B.name}</div><div class="ds">${B.desc}</div>` +
      (un ? `<div class="lv">Power ${lvl}/${MAX_LEVEL} · +${(lvl - 1) * 8}% HP & dmg</div>
        <div class="row"><button class="btn small yellow pick">${profile.selected === id ? 'Selected' : 'Select'}</button>
        <button class="btn small blue up" ${lvl >= MAX_LEVEL || profile.coins < cost ? 'disabled' : ''}>${lvl >= MAX_LEVEL ? 'MAX' : '⬆ ' + cost + ' 🪙'}</button></div>
        <div class="skins">${[null, ...SKINS.filter((k) => k.brawler === id)].map((k) => {
          const own = !k || (profile.skins || []).includes(k.id), on = (equippedSkin(profile, id) || null) === k;
          const col = k ? '#' + k.glow.toString(16).padStart(6, '0') : '#29e3ff';
          return `<button class="${on ? 'on' : ''} ${own ? '' : 'lockd'}" data-skin="${k ? k.id : ''}" data-cost="${k ? k.cost + ' ◆' : ''}" title="${k ? k.name : 'Default'}" style="background:radial-gradient(${col}, #05060f 75%)"></button>`; }).join('')}</div>`
        : `<div class="lock"><img src="assets/ic_lock.png" alt=""> Unlocks at ${B.unlock} <img src="assets/ic_trophy.png" alt=""></div>`);
    if (un) {
      c.querySelector('.pick').onclick = () => { sfx.click(); profile.selected = id; save(); renderSelect(); };
      for (const b of c.querySelectorAll('.skins button')) b.onclick = () => {
        const sid = b.dataset.skin, k = skinById(sid);
        profile.skins = profile.skins || []; profile.equipped = profile.equipped || {};
        if (k && !profile.skins.includes(sid)) {
          if ((profile.shards || 0) < k.cost) { toast(`${k.name} costs ${k.cost} shards — earn them from quests`); return; }
          profile.shards -= k.cost; profile.skins.push(sid); toast(`${k.name} skin unlocked!`); sfx.capture();
        }
        profile.equipped[id] = sid || null; save(); sfx.click(); renderSelect();
      };
      c.querySelector('.up').onclick = () => {
        if (profile.coins < cost || lvl >= MAX_LEVEL) return;
        profile.coins -= cost; profile.levels[id]++; save(); sfx.superReady(); toast(`${B.name} is now Power ${lvl + 1}!`); renderSelect();
      };
    }
    box.appendChild(c);
  }
  show('select');
}

// ---------- matches ----------
let lastMode = null;
function startMatch(mode, opts = {}) {
  unlockAudio();
  ensureName();
  const pb = opts.playerBrawler || profile.selected;
  const player = { name: profile.name, brawler: pb, level: profile.levels[pb], skin: equippedSkin(profile, pb) };
  if (mode === 'duel') mode = 'ladder'; // Duel = the original ladder 1v1
  lastMode = mode;
  const gameMode = { ladder: 'duel', clone: 'duel', friend: 'duel', sim: opts.gameMode || 'duel', tutorial: 'tutorial' }[mode] || mode;
  const arena = opts.arena || { duel: 'classic', tutorial: 'classic', duo: 'foundry', survival: 'foundry', core: 'crossroads' }[gameMode];
  let enemy, prize = null;
  const diff = ladderDifficulty(profile.trophies);
  const lvl = Math.min(MAX_LEVEL, 1 + Math.floor(profile.trophies / 60));
  const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
  if (mode === 'ladder' || mode === 'duo' || mode === 'core') {
    // opponent hero = a named clone from the pool, or a friend clone you've met
    const met = (profile.met || []).map(friendCard);
    const pick = met.length && Math.random() < 0.3 ? met[Math.floor(Math.random() * met.length)] : POOL[Math.floor(Math.random() * POOL.length)];
    prize = pick;
    enemy = { name: pick.short || pick.name, brawler: pick.brawler, level: lvl, style: pick.owner === 'pool' ? scaleSkill(pick.style, diff) : pick.style };
  } else if (mode === 'clone') {
    const st = cloneStyle(profile.cloneHistory);
    enemy = { name: profile.name + "'s clone", brawler: st.brawler, level: profile.levels[st.brawler], style: st };
  } else if (mode === 'friend') {
    prize = friendCard(friend);
    enemy = { name: friend.name + "'s clone", brawler: friend.style.brawler, level: profile.levels[pb], style: friend.style };
    profile.met = [{ name: friend.name, style: friend.style }, ...(profile.met || []).filter((m) => !(m.name === friend.name && m.style.brawler === friend.style.brawler))].slice(0, 12);
    save();
  } else if (mode === 'sim') {
    enemy = opts.enemy;
  } else if (mode === 'survival') {
    enemy = { name: 'Waves', brawler: 'blaster', level: 1, style: PRESETS.easy };
  } else if (mode === 'tutorial') {
    enemy = { name: 'Training clone', brawler: 'blaster', level: 1, style: PRESETS.easy };
    Object.assign(opts, { time: 600, koToWin: 1, passiveEnemy: () => !tut || tut.step < 4 });
  }
  // decks: mine from the Deck screen; the opponent brings 4 pool clones (skill scaled to the ladder)
  // Mirror Duo: my own clone is my teammate; the opponent brings their clone too
  const myClone = cloneStyle(profile.cloneHistory) || { ...PRESETS.normal, brawler: pb };
  const mate = { name: profile.name + "'s clone", brawler: myClone.brawler || pb, level: player.level, style: myClone };
  const enemyMate = enemy && { name: enemy.name + "'s clone", brawler: enemy.brawler, level: enemy.level, style: enemy.style };
  const deck = opts.deck || deckCards();
  const enemyDeck = opts.enemyDeck || shuffle(POOL.filter((c) => !prize || c.id !== prize.id)).slice(0, DECK_SIZE)
    .map((c) => ({ ...c, level: lvl, style: mode === 'friend' ? c.style : scaleSkill(c.style, diff) }));
  const cfg = {
    mode, gameMode, arena, mate, enemyMate, player, enemy, hud, controls, deck, enemyDeck, prize: opts.prize || prize, autoDeploy: !!opts.autoDeploy,
    glow: profile.settings.glow, time: opts.time || (gameMode === 'survival' ? 1e6 : undefined), koToWin: opts.koToWin || (gameMode === 'duo' ? 5 : undefined), passiveEnemy: opts.passiveEnemy,
    record: (mode !== 'sim' && mode !== 'tutorial') || !!opts.record,
    autopilot: opts.autopilot || null,
    speed: opts.speed || 1,
    onEnd: (r) => endMatch(mode, r, cfg),
  };
  controls.reset();
  $('#welcome').classList.add('hidden');
  show('hud');
  game.loop.wake();
  if (game.scene.isActive('arena')) game.scene.stop('arena');
  game.scene.start('arena', cfg);
  window.__doppel.lastCfg = cfg;
}

function endMatch(mode, r, cfg) {
  game.scene.stop('arena');
  game.loop.sleep();
  if (mode === 'tutorial') return tutorialDone(r);
  let dT = 0, dC = 0;
  const base = r.result === 'win' ? 25 : r.result === 'draw' ? 15 : 10;
  dC = base + 3 * r.playerKOs;
  const ranked = mode === 'ladder' || mode === 'duo' || mode === 'core';
  if (ranked) dT = r.result === 'win' ? 8 : r.result === 'loss' ? -5 : 0;
  else if (mode === 'survival') dC = 10 * r.waves;
  else dC = Math.round(dC / 2);
  if (mode === 'sim') { dT = 0; dC = 0; }
  const oldT = profile.trophies;
  profile.trophies = Math.max(0, profile.trophies + dT);
  profile.coins += dC;
  if (r.stats && mode !== 'sim') pushHistory(profile, r.stats);
  let best = null;
  if (mode === 'survival') { const b = cfg.player.brawler; best = (profile.survivalBest[b] || 0) < r.waves; if (best) profile.survivalBest[b] = r.waves; }
  if (mode !== 'sim') profile.matches++;
  save();
  window.__doppel.lastResult = { ...r, raw: undefined, dT, dC };

  $('#r-title').textContent = r.result === 'win' ? 'VICTORY!' : r.result === 'loss' ? 'DEFEAT' : 'DRAW';
  $('#r-title').className = 'res-title ' + r.result;
  $('#r-score').textContent = `${cfg.player.name} ${r.score[0]} – ${r.score[1]} ${cfg.enemy.name}`;
  if (mode === 'survival') { $('#r-title').textContent = `${r.waves} WAVE${r.waves === 1 ? '' : 'S'}`; $('#r-title').className = 'res-title ' + (best ? 'win' : 'draw'); $('#r-score').textContent = `${BRAWLERS[cfg.player.brawler].name} best: ${profile.survivalBest[cfg.player.brawler] || 0} waves${best ? ' — new record!' : ''}`; }
  if (cfg.gameMode === 'core') $('#r-score').textContent = `Core control ${r.score[0]}% – ${r.score[1]}%`;
  $('#r-trophy').innerHTML = `<img class="ic" src="assets/ic_trophy.png" alt=""> ${dT >= 0 ? '+' : '−'}${Math.abs(dT)}`;
  $('#r-trophy').classList.toggle('hidden', !ranked);
  $('#r-coins').innerHTML = `<img class="ic" src="assets/ic_coin.png" alt=""> +${dC}`;
  // capture: beating a clone adds it to your collection (again = level up)
  const cap = $('#r-capture');
  let captured = null;
  if (r.result === 'win' && cfg.prize) {
    captured = capture(profile, cfg.prize);
    save();
    $('#r-cap-card').innerHTML = cardHTML(captured.card);
    $('#r-cap-card').style.animation = 'none'; void $('#r-cap-card').offsetWidth; $('#r-cap-card').style.animation = '';
    $('#r-cap-text').textContent = captured.dup ? `${captured.card.short || captured.card.name} levelled up to Lv ${captured.card.level}!` : `You captured ${captured.card.short || captured.card.name}!`;
    cap.classList.remove('hidden');
    setTimeout(() => sfx.capture(), 350);
  } else cap.classList.add('hidden');
  window.__doppel.lastCapture = captured && { id: captured.card.id, level: captured.card.level, dup: captured.dup };
  // daily quests + trophy road (each milestone is granted once)
  const rewards = [];
  if (mode !== 'sim' && mode !== 'tutorial') {
    const qr = { ...r.pstats, mode: cfg.gameMode, result: r.result, waves: r.waves, captured: !!captured };
    for (const d of progressQuests(profile, qr)) rewards.push(`Quest done: ${d.text} (+${d.coins} coins, +${d.shards} shards)`);
  }
  for (const m of claimRoad(profile)) rewards.push(`Trophy road ${m.at}: ${rewardText(m)}`);
  save();
  $('#r-rewards').innerHTML = rewards.map(esc).join('<br>');
  window.__doppel.lastRewards = rewards;
  lastCaptureFriend = captured && captured.card.owner === 'friend' ? captured.card : null;
  $('#r-share').innerHTML = lastCaptureFriend ? `📤 Tell ${esc(lastCaptureFriend.short)}` : '📤 Share my clone';
  const notes = [];
  if (r.stats) notes.push('Your clone studied this match and got a little more like you.');
  else if (mode !== 'sim') notes.push('Match too short for your clone to learn from.');
  for (const id of BRAWLER_IDS) {
    if (oldT < BRAWLERS[id].unlock && profile.trophies >= BRAWLERS[id].unlock && isUnlocked(profile, id)) notes.push(`🔓 ${BRAWLERS[id].name} unlocked!`);
  }
  $('#r-note').innerHTML = notes.join('<br>');
  const ask = $('#r-ask');
  if (mode === 'friend' || mode === 'clone') {
    ask.classList.remove('hidden');
    $('#r-ask-q').textContent = mode === 'friend' ? `Did that clone play like ${friend.name}?` : 'Did your clone play like you?';
    ask.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      profile.feedback.push({ who: mode === 'friend' ? friend.name : 'self', a: b.dataset.a, t: Date.now() });
      save(); ask.classList.add('hidden'); toast('Thanks! Noted.');
    }));
  } else ask.classList.add('hidden');
  $('#r-share').disabled = !cloneStyle(profile.cloneHistory);
  show('results');
}

let lastCaptureFriend = null;
function shareLink() {
  const st = cloneStyle(profile.cloneHistory);
  if (!st) return null;
  return location.origin + location.pathname + '#c=' + encodeClone(ensureName(), st);
}
async function shareClone() {
  const url = shareLink();
  if (!url) { toast('Play a match first so your clone can learn.'); return; }
  const text = lastCaptureFriend
    ? `I captured your clone, come win it back: ${url}`
    : `Can you beat my Doppel clone? It plays just like me.`;
  window.__doppel.lastShareText = text;
  if (navigator.share) {
    try { await navigator.share(lastCaptureFriend ? { title: 'Doppel', text } : { title: 'Doppel', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(lastCaptureFriend ? text : url); toast('Link copied! Send it to a friend.'); }
  catch (e) { window.__doppel.lastShare = url; toast('Copy this link: ' + url); }
}
window.__doppel.shareLink = shareLink;

// ---------- settings ----------
function applySettings() {
  const st = profile.settings;
  controls.configure(st);
  setSfx(st.sound); setMusic(st.music);
  const sc = window.__doppel.scene; if (sc) sc.glowOn = st.glow;
}
function renderSettings() {
  const st = profile.settings;
  $('#set-name').value = profile.name;
  for (const b of document.querySelectorAll('#set-stick button')) b.classList.toggle('on', b.dataset.v === st.stick);
  $('#set-sens').value = st.sens; $('#set-sens-v').textContent = (+st.sens).toFixed(1) + '×';
  for (const k of ['lefty', 'sound', 'music', 'glow']) $('#set-' + k).classList.toggle('on', !!st[k]);
  show('settings');
}
function wireSettings() {
  const set = (k, v) => { profile.settings[k] = v; save(); applySettings(); renderSettings(); };
  $('#b-settings').onclick = () => { unlockAudio(); sfx.click(); renderSettings(); };
  $('#set-back').onclick = () => { sfx.click(); renderHome(); };
  $('#set-name').addEventListener('input', (e) => { profile.name = e.target.value.trim().slice(0, 16); save(); });
  for (const b of document.querySelectorAll('#set-stick button')) b.onclick = () => { sfx.click(); set('stick', b.dataset.v); };
  $('#set-sens').addEventListener('input', (e) => { profile.settings.sens = +e.target.value; $('#set-sens-v').textContent = (+e.target.value).toFixed(1) + '×'; save(); applySettings(); });
  for (const k of ['lefty', 'sound', 'music', 'glow']) $('#set-' + k).onclick = () => { unlockAudio(); set(k, !profile.settings[k]); sfx.click(); };
  $('#set-tutorial').onclick = () => { sfx.click(); startTutorial(); };
}

// ---------- tutorial: a guided mini-match ----------
let tut = null;
const TUT_STEPS = [
  { text: (l) => `Drag on the ${l ? 'right' : 'left'} side to move (or WASD)`, done: (sc) => sc.pstats.moved > 220 },
  { text: (l) => `Drag on the ${l ? 'left' : 'right'} side to aim, let go to shoot. A quick tap auto-aims.`, done: (sc) => sc.pstats.attacks >= 2 },
  { text: () => 'Your SUPER is charged — tap it (or drag it to aim)', start: (sc) => { sc.player.superCharge = 1; }, done: (sc) => sc.pstats.supers >= 1 },
  { text: () => 'Drag a clone card from the bottom onto your half of the arena', start: (sc) => { sc.energy[0] = 10; }, done: (sc) => sc.pstats.deploys >= 1 },
  { text: () => 'Knock out the training clone to win!', start: (sc) => { sc.enemy.hp = Math.round(sc.enemy.maxHp * 0.45); }, done: () => false },
];
function startTutorial() {
  $('#welcome').classList.add('hidden');
  tut = { step: -1 };
  window.__doppel.tut = tut;
  startMatch('tutorial');
  $('#tutbar').classList.remove('hidden', 'done');
}
function tutTick(sc) {
  if (sc.state !== 'play') { $('#tut-text').textContent = 'Get ready…'; $('#tut-step').textContent = ''; return; }
  if (tut.step < 0 || TUT_STEPS[tut.step].done(sc)) {
    if (tut.step >= 0) sfx.superReady();
    tut.step++;
    const S = TUT_STEPS[tut.step];
    if (S.start) S.start(sc);
    $('#tut-step').textContent = `STEP ${tut.step + 1}/${TUT_STEPS.length}`;
    $('#tut-text').textContent = S.text(profile.settings.lefty);
    const bar = $('#tutbar'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = 'pop .5s';
  }
}
function endTutorial() {
  tut = null; window.__doppel.tut = null;
  $('#tutbar').classList.add('hidden');
  profile.tutorialDone = true; save();
}
function tutorialDone(r) {
  const won = r.result === 'win';
  endTutorial();
  renderHome();
  toast(won ? 'Tutorial complete! Now play the Ladder and capture clones.' : 'Tutorial over — you can replay it from Settings.');
  window.__doppel.tutorialResult = r.result;
}

// ---------- wiring ----------
function wire() {
  $('#pname').addEventListener('input', (e) => { profile.name = e.target.value.trim().slice(0, 16); save(); });
  $('#pname').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#b-ladder').onclick = () => { sfx.click(); startMatch(profile.mode === 'duel' || !profile.mode ? 'ladder' : profile.mode); };
  $('#b-clone').onclick = () => {
    unlockAudio(); sfx.click();
    if (!cloneStyle(profile.cloneHistory)) { toast('Play a Ladder match first — your clone learns by watching you.'); return; }
    startMatch('clone');
  };
  $('#b-upgrade').onclick = () => { unlockAudio(); sfx.click(); renderSelect(); };
  $('#b-brawlers').onclick = () => { unlockAudio(); sfx.click(); renderSelect(); };
  $('#sel-back').onclick = () => { sfx.click(); renderHome(); };
  $('#b-deck').onclick = () => { unlockAudio(); sfx.click(); renderDeck(); };
  $('#b-collection').onclick = () => { unlockAudio(); sfx.click(); renderCollection(); };
  $('#deck-back').onclick = () => { sfx.click(); renderHome(); };
  $('#col-back').onclick = () => { sfx.click(); renderHome(); };
  wireHand();
  wireSettings();
  for (const b of document.querySelectorAll('#modes button')) b.onclick = () => { sfx.click(); profile.mode = b.dataset.m; save(); renderHome(); };
  $('#b-quests').onclick = () => { unlockAudio(); sfx.click(); renderQuests(); };
  $('#b-road').onclick = () => { unlockAudio(); sfx.click(); renderRoad(); };
  $('#q-back').onclick = () => { sfx.click(); renderHome(); };
  $('#road-back').onclick = () => { sfx.click(); renderHome(); };
  $('#w-start').onclick = () => { unlockAudio(); sfx.click(); startTutorial(); };
  $('#w-skip').onclick = () => { unlockAudio(); sfx.click(); $('#welcome').classList.add('hidden'); profile.tutorialDone = true; save(); };
  $('#tut-skip').onclick = () => { sfx.click(); game.scene.stop('arena'); game.loop.sleep(); endTutorial(); renderHome(); };
  $('#b-friend').onclick = () => { sfx.click(); startMatch('friend'); };
  $('#b-friend-x').onclick = () => { history.replaceState(null, '', location.pathname + location.search); friend = null; renderHome(); };
  $('#r-again').onclick = () => { sfx.click(); startMatch(lastMode === 'sim' || lastMode === 'tutorial' ? 'ladder' : lastMode); };
  $('#r-home').onclick = () => { sfx.click(); renderHome(); };
  $('#r-share').onclick = () => { sfx.click(); shareClone(); };
  $('#mute').onclick = () => { unlockAudio(); setMuted(!isMuted()); renderHome(); };  // quick mute-all (settings has separate sound/music)
  $('#quit').onclick = () => {
    if ($('#quit').dataset.armed) { game.scene.stop('arena'); game.loop.sleep(); delete $('#quit').dataset.armed; renderHome(); return; }
    $('#quit').dataset.armed = '1'; toast('Tap ✕ again to leave (no rewards).');
    setTimeout(() => delete $('#quit').dataset.armed, 2500);
  };
  window.addEventListener('hashchange', () => { readHash(); if (!$('#home').classList.contains('hidden')) renderHome(); });
  document.addEventListener('visibilitychange', () => { const sc = window.__doppel.scene; if (sc && sc.sys.isActive()) sc.paused = document.hidden; });
  // pause while held in portrait on a phone
  const mq = matchMedia('(orientation: portrait) and (max-width: 900px)');
  const onOri = () => { const sc = window.__doppel.scene; if (sc && sc.sys.isActive()) sc.paused = mq.matches || document.hidden; controls.reset(); };
  mq.addEventListener ? mq.addEventListener('change', onOri) : mq.addListener(onOri);
  document.addEventListener('pointerdown', unlockAudio, { once: true });
}

// Drag a card from the hand onto your half of the arena to deploy it.
function wireHand() {
  const hand = $('#hand');
  let drag = null;
  hand.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.hcard[data-slot]');
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    try { hand.setPointerCapture(e.pointerId); } catch (_) { /* */ }
    const g = el.cloneNode(true); g.classList.add('dragghost'); g.classList.remove('poor');
    document.body.appendChild(g);
    drag = { id: e.pointerId, slot: +el.dataset.slot, g, el };
    el.style.opacity = '0.3';
    const sc = window.__doppel.scene; if (sc) sc.dragging = true;
    sfx.card(); moveGhost(e);
  });
  const handTop = () => hand.getBoundingClientRect().top - 12;
  const moveGhost = (e) => {
    drag.g.classList.toggle('over', e.clientY < handTop());
    drag.g.style.transform = `translate(${e.clientX - 28}px, ${e.clientY - (e.clientY < handTop() ? 28 : 60)}px)`;
  };
  window.addEventListener('pointermove', (e) => { if (drag && e.pointerId === drag.id) moveGhost(e); });
  const end = (e, cancel) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    d.g.remove(); d.el.style.opacity = '';
    const sc = window.__doppel.scene; if (sc) sc.dragging = false;
    if (!cancel && e.clientY < handTop()) controls.events.push({ type: 'deploy', slot: d.slot, screen: { x: e.clientX, y: e.clientY } });
    else if (!cancel) toast('Drag the card onto your half of the arena');
  };
  window.addEventListener('pointerup', (e) => end(e));
  window.addEventListener('pointercancel', (e) => end(e, true));
  window.addEventListener('keydown', (e) => {
    const n = +e.key;
    if (n >= 1 && n <= 4 && !$('#hud').classList.contains('hidden')) controls.events.push({ type: 'deploy', slot: n - 1, screen: null });
  });
}

function ready() {
  readHash();
  ensureQuests(profile);
  claimRoad(profile); // grant any milestones already reached (e.g. older saves)
  if (!isUnlocked(profile, profile.selected)) profile.selected = 'blaster';
  save();
  wire();
  applySettings();
  renderHome();
  if (!profile.tutorialDone && !friend) $('#welcome').classList.remove('hidden');
  game.loop.sleep();
  $('#loading').remove();
  // test hooks (used by the automated checks)
  Object.assign(window.__doppel, { startMatch, renderHome, renderDeck, renderCollection, renderSettings, startTutorial, renderQuests, renderRoad, ensureQuests, progressQuests, claimRoad, ROAD, SKINS, save, controls, musicPlaying, cloneStyle, encodeClone, decodeClone, PRESETS, POOL, FOUNDERS, deckCards, cards });
}
