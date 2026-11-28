// Tiny WebAudio synth for sound effects (no audio files needed).
let ctx = null, master = null, noiseBuf = null;
let muted = false;
let sfxOn = true, musicOn = true, musicGain = null, sfxGain = null, musicTimer = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    sfxGain = ctx.createGain(); sfxGain.gain.value = sfxOn ? 1 : 0; sfxGain.connect(master);
    musicGain = ctx.createGain(); musicGain.gain.value = musicOn ? 0.32 : 0; musicGain.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  if (musicOn) startMusic();
}
export function setSfx(on) { sfxOn = on; if (sfxGain) sfxGain.gain.value = on ? 1 : 0; }
export function setMusic(on) {
  musicOn = on;
  if (musicGain) musicGain.gain.setTargetAtTime(on ? 0.32 : 0, ctx.currentTime, 0.2);
  if (on && ctx) startMusic();
}

// ---- background music: synth bass + arpeggio, scheduled ahead in small chunks ----
const BPM = 112, STEP = 60 / BPM / 4; // 16th notes
const CHORDS = [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 59]]; // Am F G Em (MIDI)
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
let nextT = 0, stepN = 0;
function voice(type, f, t, dur, vol, cutoff) {
  const o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl); fl.connect(g); g.connect(musicGain); o.start(t); o.stop(t + dur + 0.05);
}
function schedule() {
  if (!ctx || !musicOn) return;
  while (nextT < ctx.currentTime + 0.25) {
    const bar = Math.floor(stepN / 16) % 4, s16 = stepN % 16, ch = CHORDS[bar];
    if (s16 % 4 === 0 || s16 === 14) voice('sawtooth', hz(ch[0] - 12), nextT, STEP * 3, 0.22, 380);       // bass
    const arp = [1, 2, 3, 2][s16 % 4] ;
    voice('square', hz(ch[arp] + 12), nextT, STEP * 0.9, 0.045, 2400 + 900 * Math.sin(stepN / 9));       // arpeggio
    if (s16 % 8 === 4) { const n = ctx.createBufferSource(); n.buffer = noiseBuf; const g = ctx.createGain(); g.gain.setValueAtTime(0.05, nextT); g.gain.exponentialRampToValueAtTime(0.001, nextT + 0.08); n.connect(g); g.connect(musicGain); n.start(nextT); n.stop(nextT + 0.1); }
    nextT += STEP; stepN++;
  }
}
function startMusic() {
  if (musicTimer || !ctx) return;
  nextT = ctx.currentTime + 0.1;
  musicTimer = setInterval(schedule, 90);
}
export const musicPlaying = () => !!musicTimer && musicOn;
export const setMuted = (m) => { muted = m; if (master) master.gain.value = m ? 0 : 0.5; };
export const isMuted = () => muted;

function tone(type, f0, f1, dur, vol = 0.3, delay = 0) {
  if (!ctx || muted || !sfxOn) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 1200, q = 1, delay = 0) {
  if (!ctx || muted || !sfxOn) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxGain); s.start(t); s.stop(t + dur + 0.02);
}

let last = {};
const throttle = (k, ms) => { const n = performance.now(); if (last[k] && n - last[k] < ms) return true; last[k] = n; return false; };

export const sfx = {
  shoot(kind) {
    if (throttle('shoot' + kind, 40)) return;
    if (kind === 'single') { tone('sawtooth', 900, 120, 0.18, 0.18); noise(0.12, 0.25, 3000, 0.7); }
    else if (kind === 'shotgun') { noise(0.2, 0.45, 900, 0.6); tone('square', 200, 60, 0.15, 0.15); }
    else { tone('square', 700, 300, 0.07, 0.1); noise(0.05, 0.15, 2500, 1); }
  },
  hit() { if (throttle('hit', 30)) return; tone('triangle', 520, 180, 0.08, 0.25); noise(0.05, 0.2, 1800, 2); },
  hurt() { if (throttle('hurt', 60)) return; tone('square', 220, 90, 0.12, 0.18); },
  wall() { if (throttle('wall', 50)) return; noise(0.04, 0.08, 4000, 3); },
  superReady() { tone('sine', 660, 990, 0.12, 0.2); tone('sine', 990, 1320, 0.14, 0.2, 0.1); },
  superFire() { tone('sawtooth', 200, 900, 0.25, 0.2); noise(0.25, 0.25, 600, 0.5); },
  explode() { noise(0.5, 0.6, 300, 0.4); tone('sine', 120, 40, 0.5, 0.45); },
  ko() { tone('sine', 200, 40, 0.7, 0.5); noise(0.4, 0.4, 500, 0.5); tone('square', 880, 440, 0.3, 0.12, 0.05); },
  deployWhoosh() { noise(0.35, 0.3, 1800, 0.8); tone('sine', 1400, 300, 0.35, 0.12); },
  deployLand() { tone('sine', 160, 50, 0.3, 0.45); noise(0.2, 0.35, 400, 0.6); tone('triangle', 660, 990, 0.12, 0.15, 0.05); },
  capture() { [784, 988, 1175, 1568].forEach((f, i) => tone('triangle', f, f, 0.22, 0.22, i * 0.08)); tone('sine', 392, 392, 0.9, 0.2, 0.35); tone('sine', 494, 494, 0.9, 0.16, 0.35); noise(0.6, 0.12, 6000, 1, 0.3); },
  card() { tone('sine', 500, 700, 0.06, 0.15); },
  click() { tone('sine', 800, 1200, 0.05, 0.15); },
  countdown(final) { tone('sine', final ? 1040 : 520, final ? 1040 : 520, final ? 0.35 : 0.12, 0.25); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.2, 0.25, i * 0.11)); },
  lose() { [392, 330, 262].forEach((f, i) => tone('triangle', f, f * 0.97, 0.28, 0.25, i * 0.16)); },
};
