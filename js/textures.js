// All sprites are drawn in code (Kenney's site blocks automated downloads).
// Drawn at 2x and displayed at 0.5 scale so they stay sharp on phones.
import { BRAWLERS } from './data.js';

export const TEX_SCALE = 0.5;
const S = 2;
const OUT = 0x14142a;

export function makeTextures(scene) {
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const gen = (key, w, h, draw) => { g.clear(); draw(g); g.generateTexture(key, w * S, h * S); };

  // soft shadow
  gen('shadow', 64, 32, (g) => {
    for (let i = 6; i >= 1; i--) { g.fillStyle(0x000000, 0.06); g.fillEllipse(32 * S, 16 * S, (20 + i * 4) * S, (8 + i * 2) * S); }
  });
  // team rings
  for (const [key, col] of [['ring_blue', 0x3d8bff], ['ring_red', 0xff4d5e]]) {
    gen(key, 72, 72, (g) => {
      g.lineStyle(5 * S, OUT, 0.6); g.strokeCircle(36 * S, 36 * S, 30 * S);
      g.lineStyle(3.5 * S, col, 1); g.strokeCircle(36 * S, 36 * S, 30 * S);
    });
  }
  // brawler bodies (facing right)
  for (const id of Object.keys(BRAWLERS)) gen('body_' + id, 120, 96, (g) => drawBrawler(g, BRAWLERS[id]));

  // bullets
  for (const [key, col, len] of [['bul_blue', 0x8fd0ff, 22], ['bul_red', 0xff8f8f, 22], ['bul_blue_long', 0xb8ffd8, 40], ['bul_red_long', 0xffc0c0, 40]]) {
    gen(key, len + 16, 24, (g) => {
      g.fillStyle(col, 0.25); g.fillRoundedRect(2 * S, 4 * S, (len + 12) * S, 16 * S, 8 * S);
      g.fillStyle(OUT, 1); g.fillRoundedRect(6 * S, 7 * S, (len + 4) * S, 10 * S, 5 * S);
      g.fillStyle(col, 1); g.fillRoundedRect(7.5 * S, 8.5 * S, (len + 1) * S, 7 * S, 3.5 * S);
      g.fillStyle(0xffffff, 0.9); g.fillRoundedRect((len - 6) * S, 9.5 * S, 10 * S, 3 * S, 1.5 * S);
    });
  }
  gen('grenade', 36, 36, (g) => {
    g.fillStyle(OUT, 1); g.fillCircle(18 * S, 19 * S, 13 * S);
    g.fillStyle(0x4d6b2e, 1); g.fillCircle(18 * S, 19 * S, 10.5 * S);
    g.fillStyle(0x7fa84a, 1); g.fillCircle(15 * S, 16 * S, 5 * S);
    g.fillStyle(0xcccccc, 1); g.fillRect(15 * S, 3 * S, 6 * S, 6 * S);
    g.fillStyle(0xffd23f, 1); g.fillCircle(24 * S, 4 * S, 3 * S);
  });
  gen('spark', 16, 16, (g) => { g.fillStyle(0xffffff, 0.35); g.fillCircle(8 * S, 8 * S, 8 * S); g.fillStyle(0xffffff, 1); g.fillCircle(8 * S, 8 * S, 4 * S); });
  gen('smoke', 32, 32, (g) => { for (let i = 5; i >= 1; i--) { g.fillStyle(0xffffff, 0.12); g.fillCircle(16 * S, 16 * S, i * 3 * S); } });
  gen('leaf', 12, 8, (g) => { g.fillStyle(0x2f7d32, 1); g.fillEllipse(6 * S, 4 * S, 12 * S, 7 * S); g.fillStyle(0x66bb6a, 1); g.fillEllipse(5 * S, 3.5 * S, 7 * S, 3 * S); });
  gen('chip', 10, 10, (g) => { g.fillStyle(0x8d6e4a, 1); g.fillRect(0, 0, 10 * S, 10 * S); g.fillStyle(0xc49a6c, 1); g.fillRect(S, S, 5 * S, 5 * S); });

  // floor tile
  g.clear();
  const T = 100;
  g.fillStyle(0xd9c48f, 1); g.fillRect(0, 0, T * 2, T * 2);
  g.fillStyle(0xcfb983, 1); g.fillRect(0, 0, T, T); g.fillRect(T, T, T, T);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) { g.fillStyle(rnd() < 0.5 ? 0xbfa874 : 0xe6d4a3, 0.7); g.fillCircle(rnd() * T * 2, rnd() * T * 2, 1 + rnd() * 2.5); }
  g.lineStyle(2, 0xbba56f, 0.5); g.strokeRect(0, 0, T * 2, T * 2);
  g.generateTexture('floor', T * 2, T * 2);
  g.destroy();
}

function drawBrawler(g, b) {
  const cx = 48 * S, cy = 48 * S;
  const col = b.color, acc = b.accent;
  const dark = Phaser.Display.Color.ValueToColor(col).darken(30).color;
  const light = Phaser.Display.Color.ValueToColor(col).lighten(25).color;
  const R = (b.id === 'brute' ? 27 : b.id === 'lancer' ? 21 : 24) * S;
  // weapon first (under the body outline)
  g.fillStyle(OUT, 1);
  if (b.id === 'blaster') {
    g.fillRoundedRect(cx + 4 * S, cy + 2 * S, 40 * S, 16 * S, 4 * S);
    g.fillStyle(0x50566b, 1); g.fillRoundedRect(cx + 6 * S, cy + 4.5 * S, 36 * S, 11 * S, 3 * S);
    g.fillStyle(acc, 1); g.fillRect(cx + 36 * S, cy + 5 * S, 6 * S, 10 * S);
  } else if (b.id === 'lancer') {
    g.fillRoundedRect(cx + 2 * S, cy + 3 * S, 66 * S, 9 * S, 3 * S);
    g.fillStyle(0x3b3f52, 1); g.fillRect(cx + 4 * S, cy + 5 * S, 62 * S, 5 * S);
    g.fillStyle(OUT, 1); g.fillRoundedRect(cx + 18 * S, cy - 4 * S, 18 * S, 9 * S, 3 * S);
    g.fillStyle(0x9ad7ff, 1); g.fillRoundedRect(cx + 20 * S, cy - 2.5 * S, 14 * S, 5 * S, 2 * S);
  } else {
    g.fillRoundedRect(cx + 6 * S, cy - 4 * S, 34 * S, 24 * S, 5 * S);
    g.fillStyle(0x5d4037, 1); g.fillRoundedRect(cx + 8 * S, cy - 2 * S, 14 * S, 20 * S, 3 * S);
    g.fillStyle(0x6b7080, 1); g.fillRect(cx + 20 * S, cy - 1.5 * S, 18 * S, 8 * S); g.fillRect(cx + 20 * S, cy + 9 * S, 18 * S, 8 * S);
    g.fillStyle(OUT, 1); g.fillCircle(cx + 38 * S, cy + 2.5 * S, 3 * S); g.fillCircle(cx + 38 * S, cy + 13 * S, 3 * S);
  }
  // body
  g.fillStyle(OUT, 1); g.fillCircle(cx, cy, R + 3.5 * S);
  g.fillStyle(dark, 1); g.fillCircle(cx, cy, R);
  g.fillStyle(col, 1); g.fillCircle(cx - 2 * S, cy - 2 * S, R - 3 * S);
  g.fillStyle(light, 1); g.fillCircle(cx - R * 0.35, cy - R * 0.35, R * 0.35);
  // per-brawler headgear
  if (b.id === 'blaster') {
    g.fillStyle(OUT, 1); g.fillRoundedRect(cx + 2 * S, cy - 14 * S, 18 * S, 14 * S, 5 * S);
    g.fillStyle(acc, 1); g.fillRoundedRect(cx + 4 * S, cy - 12 * S, 14 * S, 10 * S, 4 * S);
    g.fillStyle(0xffffff, 0.8); g.fillRect(cx + 7 * S, cy - 10 * S, 6 * S, 2.5 * S);
  } else if (b.id === 'lancer') {
    g.fillStyle(OUT, 1); g.fillTriangle(cx - 26 * S, cy, cx - 6 * S, cy - 20 * S, cx - 6 * S, cy + 20 * S);
    g.fillStyle(dark, 1); g.fillTriangle(cx - 22 * S, cy, cx - 8 * S, cy - 15 * S, cx - 8 * S, cy + 15 * S);
    eyes(g, cx + 8 * S, cy - 7 * S, 4.5);
  } else {
    g.fillStyle(OUT, 1); g.fillTriangle(cx - 8 * S, cy - 22 * S, cx - 2 * S, cy - 40 * S, cx + 6 * S, cy - 20 * S);
    g.fillTriangle(cx - 8 * S, cy + 22 * S, cx - 2 * S, cy + 40 * S, cx + 6 * S, cy + 20 * S);
    g.fillStyle(0xf3e5c8, 1); g.fillTriangle(cx - 5 * S, cy - 23 * S, cx - 2 * S, cy - 35 * S, cx + 3 * S, cy - 22 * S);
    g.fillTriangle(cx - 5 * S, cy + 23 * S, cx - 2 * S, cy + 35 * S, cx + 3 * S, cy + 22 * S);
    eyes(g, cx + 10 * S, cy - 8 * S, 5);
  }
  if (b.id === 'blaster') eyes(g, cx + 9 * S, cy + 5 * S, 4.5, true);
}
function eyes(g, x, y, r, single) {
  const pts = single ? [[x, y]] : [[x, y], [x, y + 14 * S]];
  for (const [ex, ey] of pts) {
    g.fillStyle(OUT, 1); g.fillCircle(ex, ey, (r + 1.5) * S);
    g.fillStyle(0xffffff, 1); g.fillCircle(ex, ey, r * S);
    g.fillStyle(OUT, 1); g.fillCircle(ex + 1.8 * S, ey, r * 0.5 * S);
  }
}
