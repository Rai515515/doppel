# Doppel — v3b: 6 brawlers, 4 modes, progression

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
| Volt | mid-range bolt that chains to a 2nd nearby target | stun field (1.5 s) | 100 🏆 |
| Brute | short-range shotgun, high HP | dash slam | 150 🏆 |
| Phantom | short-range twin blades, fast; invisible for 1 s after a knockout | blink forward, leaving a decoy | 200 🏆 |
| Medic | weak shot; heals nearby allies and deployed clones | shield bubble on all allies | 250 🏆 |

Brawlers unlock on the trophy road. Each power level (1–5) adds +8% HP and damage. Upgrades cost coins. Clones play with brawler habits: Medic stays behind allies, Phantom flanks.

## Modes (picked on Home)
| Mode | What happens | Arena |
|---|---|---|
| Duel | 1v1 against a ladder clone, with cards. First to 3 KOs or most at 2:00. | Neon Yard |
| Mirror Duo | 2v2: you + your own clone vs the opponent + their clone. Cards allowed. First to 5 KOs. | Foundry |
| Survival | Waves of enemy clones that grow in number and level. 3 lives. Score = waves survived; best saved per brawler. | Foundry |
| Core Rush | Hold the glowing centre zone (deployed clones count). First to 100% control, or most at 2:00. | Crossroads |

Duel, Mirror Duo and Core Rush give +8 / −5 trophies. Survival gives coins per wave.

## Progression
- **8-card deck** that cycles like Clash Royale: 4 cards in hand and the next card shown. A played card goes to the back of the queue. New players get their own clone, 3 founders (Rex, Mia, Zed) and 4 Rookies.
- **Rarity** comes from clone strength and how many strong traits it has: common / rare / epic / legendary (legendary needs 3 traits). Founders are rare and Rookies are common. Rarer cards cost more energy (2/3/4/5) and are stronger (×0.9/1.0/1.12/1.25).
- **Daily quests:** 3 per day, chosen by date and reset at local midnight. They pay coins and shards.
- **Trophy road:** a milestone every 25 trophies (coins, shards, brawler unlocks, skins). Each is granted once only.
- **Skins:** 2 neon colour variants per brawler (body tint + glow colour), bought with shards or earned on the road.

## Where the balance numbers live
- `js/data.js`: brawler stats (HP, speed, reload, damage, range, Super values, Volt chain, Medic heal), arena layouts, match time and KOs to win.
- `js/cards.js`: energy rate/max/start (`ENERGY`), clone lifetime (`CLONE_LIFE`), clone HP share (`CLONE_HP`), rarity costs and multipliers (`RARITY_COST`, `RARITY_MULT`), rarity thresholds (`rarityOf`), trait formulas, founders, rookies and the 12 ladder personalities.
- `js/progress.js`: trophy-road rewards (`ROAD`), skins and prices (`SKINS`), quests and rewards (`QUESTS`).
- `js/game.js`: Survival wave size/level (`updateWaves`), Core Rush fill rate (`updateCore`), Mirror Duo KOs (set in `js/main.js`).

## Clone system
- `js/clone.js` records, during every human match: preferred distance, approach-vs-retreat ratio, strafe changes per second, dodge rate, aim lead, accuracy, the enemy's HP when you use your Super, time spent in bushes, fire rate, and favourite brawler.
- It keeps the last 5 matches in localStorage as a weighted average (newest counts most).
- `js/ai.js` is one bot brain driven by those numbers. Ladder bots (easy/normal/hard) use the same brain with preset numbers.
- Share links put the clone in the URL: `#c=<base64url>` (about 22 characters).

## v2 core loop: clone cards
- **Capture:** beat a clone (ladder opponent or a friend's share link) and it joins your collection as a card. Capturing the same clone again levels it up (+8% HP/damage per level, max Lv 10).
- **Cards** show the owner's name, brawler, 2 trait badges worked out from its stats (Rusher, Bush camper, Sniper, Dodger, Finisher, Zig-zagger), a rarity frame and an energy cost.
- **In a match:** energy fills 1 point every 2.5 s (max 10). Drag a card from the hand (bottom middle) onto your half of the arena, or press 1–4 on desktop. The clone drops in as an ally for 20 s, or until it's knocked out. Deployed clones have 75% of a hero's HP.
- **Opponents:** ladder heroes are drawn from 12 seeded clone personalities plus friend clones you've met. They bring 8 cards and deploy with the same energy rules.
- **Scoring:** only hero knockouts count (first to 3, or most after 2:00). Knocking out a deployed clone gives your hero 50% Super charge.

## Files
`index.html`, `css/style.css`, `js/main.js` (menus, HUD, progression), `js/game.js` (match), `js/ai.js`, `js/clone.js`, `js/cards.js` (clone cards, pools, rarity), `js/progress.js` (quests, trophy road, skins), `js/input.js`, `js/audio.js` (WebAudio synth), `js/textures.js`, `js/data.js`.

## v3a: art, settings, polish
- **Art** was generated with ChatGPT in one conversation using a fixed style lock (prompts in `assets/raw/PROMPTS.md`). It was cleaned (fake backgrounds removed), trimmed and resized by script into `assets/` (about 0.8 MB total). Raw originals stay local and are git-ignored.
- **Brawlers** are image sprites with an additive team-coloured glow, squash-and-bob walking and recoil. Bullets, Supers, rings and the deploy ring are additive neon. The arena is dark metal with a faint animated grid. Cards use rarity frames (common/rare/epic/legendary, see `rarityOf` in `js/cards.js`).
- **Settings** (saved in localStorage): joystick size S/M/L, aim sensitivity, left-handed layout, sound, music (WebAudio synth loop), glow effects, player name, replay tutorial.
- **Tutorial:** shown on first launch, with 5 guided steps (move → aim → Super → deploy a card → win). It can be skipped, and replayed from Settings.
- Your own deployed clone is labelled "<name>'s clone" in a lilac tint.

## Portrait preview (in testing): `/preview/`
A portrait rebuild lives in `preview/` and is served at `rai515515.github.io/doppel/preview/`. The root game above is unchanged until it ships.
- **Layout:** portrait only (390×844 target, notch / home-bar safe areas), Clash-style menus with a bottom tab bar (Skins · Brawlers · Battle · Clones · Quests) and a card tray with the NEXT card. Landscape shows "Rotate your phone".
- **Controls:** one floating joystick (thumb anywhere) and **auto-fire** at the enemy in range you move toward. SUPER: tap = auto-aim, drag = aim it yourself. Left-handed puts SUPER on the left.
- **Arenas** are the same layouts rotated 90° (distances unchanged): my side at the bottom.
- **Traps** (`TRAP` and layouts in `preview/js/data.js`): spike tiles, laser gates, gas vents, bounce pads. They hit everyone, are never within 2 tiles of a spawn, scale with trophies (0 / 60 / 150), and Survival adds one per wave. Bots avoid live traps.
- **Clone learning** adds target priority (lowest HP / closest / attacker / cards), Super aim (drag vs tap, lead) and trap baiting. Auto-fire matches don't overwrite older aim data. Share links are v2 (v1 links still load).
- **Combat camera:** zoom ×1.2 + tilt when an enemy is in range, eases back 1 s after; 80 ms hit-stop on knockouts. Settings: Combat camera, Screen shake.
- **Save:** separate key `doppel.profile.v1_preview`. On first open it copies your main save (read-only), so the real profile is never touched.
- Font: Lilita One is self-hosted in `fonts/` (OFL, see `fonts/OFL.txt`).

## Credits
- Engine: [Phaser 3](https://phaser.io) (MIT).
- Font: Lilita One (Google Fonts, OFL).
- Art: brawlers, tiles, card frames, icons, logo and background were generated with ChatGPT (image generation) for this project. Particle and effect textures are drawn in code (`js/textures.js`). (Phase 1 planned to use Kenney's CC0 packs, but kenney.nl blocked automated downloads.)
