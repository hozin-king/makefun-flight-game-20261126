# makefun-flight-game-20261126

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/hozin-king/makefun-flight-game-20261126/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/hozin-king/makefun-flight-game-20261126/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

**Skylark Valley** — a little bush-plane game in a big valley. Fly the rings, tour the lake, bring her home on the runway. An entry for make.fun's "Make the best flight game" bounty ($500 in USDC).

Three missions, one valley: **Ring Run** (6 rings over the valley), **Lake Tour** (5 rings low over the lake and river), **Final Approach** (land on runway 09, gentle and on the centreline). Fuel burns as you fly and tops up when you land; three lives; a score for every ring and every landing, with a landing-quality bonus for a soft, centred touchdown.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080. Or just open `game/index.html` straight from disk — the game is plain static files, no build step, no network request, no library: vanilla JavaScript and raw WebGL1, with a 2D canvas HUD and procedural WebAudio sound.

## Controls

| Keys | What they do |
| --- | --- |
| ↑ / ↓ | pitch |
| ← / → | bank and turn |
| W / S | throttle |
| hold mouse + move | steer |
| C | chase / cockpit camera |
| P | pause |
| R | restart |
| M | sound on / off |
| Space / click | confirm, start |

## Screenshots

![Title screen: the bush plane on the runway](screenshots/1-start.jpg)
![Chase view: flying the rings](screenshots/2-play.jpg)
![Touchdown on runway 09](screenshots/3-end.jpg)
![Cockpit view over the valley](screenshots/4-cockpit.jpg)

## How it is built

`game/` holds the whole game as classic scripts sharing one `SKY` namespace (no modules, so it also runs from `file://`):

- `src/config.js` — every tuning number and colour in one place
- `src/random.js` — seeded random (mulberry32), so `?seed=N` always builds the same valley
- `src/terrain.js` — value-noise heightfield, runway shelf, lake bowl, patchwork fields, trees, town, clouds
- `src/world.js` — the flight model (throttle, coordinated bank turns, stall, takeoff, landing), rings, missions, fuel, lives, score
- `src/render.js` — raw WebGL1: terrain, water, runway, town, trees, clouds, rings, the aircraft and its propeller, chase and cockpit cameras
- `src/hud.js` — airspeed, altitude, heading tape, throttle and fuel, artificial horizon, minimap, mission banner
- `src/audio.js` — procedural engine drone, wind, ring chime, touchdown thud, warning beep
- `src/shots.js` — the four screenshot scenes (`?shot=start|play|end|cockpit`), each flown by the same autopilot that plays the real rules
- `src/input.js`, `src/main.js` — keyboard/mouse input, the fixed-step loop, the five screens

`main.ts` (Node 22, standard library only) hands the entry in: it copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library. `shots.json` lists the four screenshots in order.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
