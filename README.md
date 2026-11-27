# Doppel — Phase 1 prototype

A 1v1 top-down arena shooter in which every player has an AI **clone** that learns how they play. You can fight your own clone, or share a link so friends can fight it.

Play: open `index.html` through any static web server (e.g. `python3 -m http.server`). No build step. Phaser 3 loads from the jsDelivr CDN.

## Controls
- **Phone (landscape):** left thumb moves. Right thumb drags to aim and fires on release, and a quick tap auto-aims. The SUPER button works the same way (drag to aim, tap to auto-aim).
- **Desktop:** WASD to move, click to shoot, E / Space / right-click for Super.

## Brawlers
| | Attack | Super | Unlock |
|---|---|---|---|
| Blaster | mid-range 3-shot burst | grenade | start |
| Lancer | long-range sniper, low HP | piercing beam | 50 🏆 |
| Brute | short-range shotgun, high HP | dash slam | 150 🏆 |

Each power level (1–5) adds +8% HP and damage. Upgrades cost coins.

## Clone system
- `js/clone.js` records, during every human match: preferred distance, approach-vs-retreat ratio, strafe changes per second, dodge rate, aim lead, accuracy, the enemy's HP when you use your Super, time spent in bushes, fire rate, and favourite brawler.
- It keeps the last 5 matches in localStorage as a weighted average (newest counts most).
- `js/ai.js` is one bot brain driven by those numbers. Ladder bots (easy/normal/hard) use the same brain with preset numbers.
- Share links put the clone in the URL: `#c=<base64url>` (about 22 characters).

## Files
`index.html`, `css/style.css`, `js/main.js` (menus, HUD, progression), `js/game.js` (match), `js/ai.js`, `js/clone.js`, `js/input.js`, `js/audio.js` (WebAudio synth), `js/textures.js`, `js/data.js`.

## Credits
- Engine: [Phaser 3](https://phaser.io) (MIT).
- Font: Lilita One (Google Fonts, OFL).
- Art: the plan was to use [Kenney](https://kenney.nl)'s free CC0 packs (Top-down Shooter, Topdown Tanks, UI Pack). Thank you, Kenney! kenney.nl blocked the automated download, so this prototype draws all of its sprites in code (`js/textures.js`). Kenney art can be added to `assets/` later.
