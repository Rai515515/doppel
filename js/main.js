// App shell: menus, HUD, progression, share links.
import { BRAWLERS, BRAWLER_IDS, MAX_LEVEL, upgradeCost, loadProfile, saveProfile, isUnlocked } from './data.js';
import { PRESETS, ladderDifficulty, cloneStyle, pushHistory, encodeClone, decodeClone } from './clone.js';
import { ArenaScene } from './game.js';
import { makeTextures } from './textures.js';
import { Controls } from './input.js';
import { unlockAudio, sfx, setMuted, isMuted } from './audio.js';

const $ = (s) => document.querySelector(s);
const profile = loadProfile();
window.__doppel = { profile };
const BOT_NAMES = ['Rusty', 'Pixel', 'Nova', 'Bolt', 'Ziggy', 'Mako', 'Juno', 'Kite', 'Echo', 'Fizz'];

// ---------- Phaser ----------
const DPR = Math.min(window.devicePixelRatio || 1, 2);
class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }
  create() {
    makeTextures(this);
    this.registry.set('dpr', DPR);
    portraits = {};
    for (const id of BRAWLER_IDS) portraits[id] = this.textures.getBase64('body_' + id);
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
  setNames(a, b) { this.respawn(null); $('#banner').className = ''; $('#nm-blue').textContent = a; $('#nm-red').textContent = b; $('#sc-blue').textContent = 0; $('#sc-red').textContent = 0; },
  banner(text, cls) {
    const el = $('#banner'); el.className = ''; void el.offsetWidth; el.textContent = text; el.className = 'show ' + (cls || '');
  },
  score(s) { $('#sc-blue').textContent = s[0]; $('#sc-red').textContent = s[1]; },
  respawn(t) { const el = $('#respawn'); if (t == null) el.classList.add('hidden'); else { el.classList.remove('hidden'); el.textContent = `Respawning in ${Math.ceil(t)}…`; } },
  hurt() { const v = $('#vignette'); v.classList.add('on'); clearTimeout(this._v); this._v = setTimeout(() => v.classList.remove('on'), 60); },
  superFlash() { if (navigator.vibrate) navigator.vibrate(30); },
  superUsed() {},
  tick(sc) {
    const t = Math.max(0, Math.ceil(sc.clock));
    const s = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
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

function renderHome() {
  const sel = profile.selected;
  $('#pname').value = profile.name;
  $('#h-trophies').textContent = profile.trophies; $('#h-coins').textContent = profile.coins;
  $('#h-portrait').src = portraits[sel];
  $('#h-bname').textContent = BRAWLERS[sel].name;
  $('#h-blevel').textContent = 'Power ' + profile.levels[sel];
  $('#h-diff').textContent = 'vs ' + ladderDifficulty(profile.trophies) + ' bot · +8 / −5 🏆';
  $('#mute').textContent = isMuted() ? '🔇' : '🔊';
  const st = cloneStyle(profile.cloneHistory);
  $('#clone-card').innerHTML = st
    ? `Your clone learned from <b>${st.matches}</b> match${st.matches > 1 ? 'es' : ''} (plays ${BRAWLERS[st.brawler].name}):<br>${styleChips(st)}`
    : 'Play a match and your clone starts learning how you play.';
  if (friend) {
    $('#friend-card').classList.remove('hidden');
    $('#friend-title').textContent = `Fight ${friend.name}'s clone`;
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
        <button class="btn small blue up" ${lvl >= MAX_LEVEL || profile.coins < cost ? 'disabled' : ''}>${lvl >= MAX_LEVEL ? 'MAX' : '⬆ ' + cost + ' 🪙'}</button></div>`
        : `<div class="lock">🔒 Unlocks at ${B.unlock} 🏆</div>`);
    if (un) {
      c.querySelector('.pick').onclick = () => { sfx.click(); profile.selected = id; save(); renderSelect(); };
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
  lastMode = mode;
  const pb = opts.playerBrawler || profile.selected;
  const player = { name: profile.name, brawler: pb, level: profile.levels[pb] };
  let enemy;
  if (mode === 'ladder') {
    const diff = ladderDifficulty(profile.trophies);
    const pool = BRAWLER_IDS;
    const b = pool[Math.floor(Math.random() * pool.length)];
    enemy = { name: BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] + ' (bot)', brawler: b, level: Math.min(MAX_LEVEL, 1 + Math.floor(profile.trophies / 60)), style: PRESETS[diff] };
  } else if (mode === 'clone') {
    const st = cloneStyle(profile.cloneHistory);
    enemy = { name: profile.name + "'s clone", brawler: st.brawler, level: profile.levels[st.brawler], style: st };
  } else if (mode === 'friend') {
    enemy = { name: friend.name + "'s clone", brawler: friend.style.brawler, level: profile.levels[pb], style: friend.style };
  } else if (mode === 'sim') {
    enemy = opts.enemy;
  }
  const cfg = {
    mode, player, enemy, hud, controls,
    record: mode !== 'sim' || !!opts.record,
    autopilot: opts.autopilot || null,
    speed: opts.speed || 1,
    onEnd: (r) => endMatch(mode, r, cfg),
  };
  controls.reset();
  show('hud');
  game.loop.wake();
  if (game.scene.isActive('arena')) game.scene.stop('arena');
  game.scene.start('arena', cfg);
  window.__doppel.lastCfg = cfg;
}

function endMatch(mode, r, cfg) {
  game.scene.stop('arena');
  game.loop.sleep();
  let dT = 0, dC = 0;
  const base = r.result === 'win' ? 25 : r.result === 'draw' ? 15 : 10;
  dC = base + 3 * r.playerKOs;
  if (mode === 'ladder') dT = r.result === 'win' ? 8 : r.result === 'loss' ? -5 : 0;
  else dC = Math.round(dC / 2);
  if (mode === 'sim') { dT = 0; dC = 0; }
  const oldT = profile.trophies;
  profile.trophies = Math.max(0, profile.trophies + dT);
  profile.coins += dC;
  if (r.stats && mode !== 'sim') pushHistory(profile, r.stats);
  if (mode !== 'sim') profile.matches++;
  save();
  window.__doppel.lastResult = { ...r, raw: undefined, dT, dC };

  $('#r-title').textContent = r.result === 'win' ? 'VICTORY!' : r.result === 'loss' ? 'DEFEAT' : 'DRAW';
  $('#r-title').className = 'res-title ' + r.result;
  $('#r-score').textContent = `${cfg.player.name} ${r.score[0]} – ${r.score[1]} ${cfg.enemy.name}`;
  $('#r-trophy').textContent = `🏆 ${dT >= 0 ? '+' : '−'}${Math.abs(dT)}`;
  $('#r-trophy').classList.toggle('hidden', mode !== 'ladder');
  $('#r-coins').textContent = `🪙 +${dC}`;
  const notes = [];
  if (r.stats) notes.push('Your clone studied this match and got a little more like you.');
  else if (mode !== 'sim') notes.push('Match too short for your clone to learn from.');
  for (const id of BRAWLER_IDS) {
    if (oldT < BRAWLERS[id].unlock && profile.trophies >= BRAWLERS[id].unlock) notes.push(`🔓 ${BRAWLERS[id].name} unlocked!`);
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

function shareLink() {
  const st = cloneStyle(profile.cloneHistory);
  if (!st) return null;
  return location.origin + location.pathname + '#c=' + encodeClone(ensureName(), st);
}
async function shareClone() {
  const url = shareLink();
  if (!url) { toast('Play a match first so your clone can learn.'); return; }
  const text = `Can you beat my Doppel clone? It plays just like me.`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Doppel', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied! Send it to a friend.'); }
  catch (e) { window.__doppel.lastShare = url; toast('Copy this link: ' + url); }
}
window.__doppel.shareLink = shareLink;

// ---------- wiring ----------
function wire() {
  $('#pname').addEventListener('input', (e) => { profile.name = e.target.value.trim().slice(0, 16); save(); });
  $('#pname').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#b-ladder').onclick = () => { sfx.click(); startMatch('ladder'); };
  $('#b-clone').onclick = () => {
    unlockAudio(); sfx.click();
    if (!cloneStyle(profile.cloneHistory)) { toast('Play a Ladder match first — your clone learns by watching you.'); return; }
    startMatch('clone');
  };
  $('#b-upgrade').onclick = () => { unlockAudio(); sfx.click(); renderSelect(); };
  $('#b-brawlers').onclick = () => { unlockAudio(); sfx.click(); renderSelect(); };
  $('#sel-back').onclick = () => { sfx.click(); renderHome(); };
  $('#b-friend').onclick = () => { sfx.click(); startMatch('friend'); };
  $('#b-friend-x').onclick = () => { history.replaceState(null, '', location.pathname + location.search); friend = null; renderHome(); };
  $('#r-again').onclick = () => { sfx.click(); startMatch(lastMode === 'sim' ? 'ladder' : lastMode); };
  $('#r-home').onclick = () => { sfx.click(); renderHome(); };
  $('#r-share').onclick = () => { sfx.click(); shareClone(); };
  $('#mute').onclick = () => { unlockAudio(); setMuted(!isMuted()); renderHome(); };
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

function ready() {
  readHash();
  wire();
  renderHome();
  game.loop.sleep();
  $('#loading').remove();
  // test hooks (used by the automated checks)
  Object.assign(window.__doppel, { startMatch, renderHome, cloneStyle, encodeClone, decodeClone, PRESETS });
}
