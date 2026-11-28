// All sprites are drawn in code (Kenney's site blocks automated downloads).
// Drawn at 2x and displayed at 0.5 scale so they stay sharp on phones.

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
  for (const [key, col] of [['ring_blue', 0x29e3ff], ['ring_red', 0xff3d8b]]) {
    gen(key, 72, 72, (g) => {
      g.lineStyle(9 * S, col, 0.18); g.strokeCircle(36 * S, 36 * S, 30 * S);
      g.lineStyle(5 * S, col, 0.35); g.strokeCircle(36 * S, 36 * S, 30 * S);
      g.lineStyle(2.5 * S, 0xffffff, 0.9); g.strokeCircle(36 * S, 36 * S, 30 * S);
    });
  }
  // bullets
  for (const [key, col, len] of [['bul_blue', 0x29e3ff, 22], ['bul_red', 0xff3d8b, 22], ['bul_blue_long', 0x7dff5a, 40], ['bul_red_long', 0xff7a3d, 40]]) {
    gen(key, len + 16, 24, (g) => {
      g.fillStyle(col, 0.12); g.fillRoundedRect(0, 0, (len + 16) * S, 24 * S, 12 * S);
      g.fillStyle(col, 0.3); g.fillRoundedRect(3 * S, 5 * S, (len + 10) * S, 14 * S, 7 * S);
      g.fillStyle(col, 0.9); g.fillRoundedRect(6 * S, 8 * S, (len + 4) * S, 8 * S, 4 * S);
      g.fillStyle(0xffffff, 1); g.fillRoundedRect(9 * S, 10 * S, (len - 2) * S, 4 * S, 2 * S);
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
  gen('leaf', 12, 8, (g) => { g.fillStyle(0x7dff5a, 1); g.fillEllipse(6 * S, 4 * S, 12 * S, 7 * S); g.fillStyle(0xd4ffb0, 1); g.fillEllipse(5 * S, 3.5 * S, 7 * S, 3 * S); });
  gen('chip', 10, 10, (g) => { g.fillStyle(0x29e3ff, 1); g.fillRect(0, 0, 10 * S, 10 * S); g.fillStyle(0xffffff, 1); g.fillRect(S, S, 5 * S, 5 * S); });

  // soft radial glow (for neon lights)
  gen('glow', 64, 64, (g) => { for (let i = 16; i >= 1; i--) { g.fillStyle(0xffffff, 0.035 + (16 - i) * 0.004); g.fillCircle(32 * S, 32 * S, i * 2 * S); } });
  // faint grid lines + a moving scan band for the arena floor
  g.clear(); g.lineStyle(2, 0x29e3ff, 0.55); g.strokeRect(0, 0, 100, 100); g.generateTexture('grid', 100, 100);
  g.clear(); for (let i = 0; i < 32; i++) { g.fillStyle(0x29e3ff, 0.05 * Math.sin(Math.PI * i / 31)); g.fillRect(0, i * 4, 8, 4); } g.generateTexture('scan', 8, 128);
  g.destroy();
}
