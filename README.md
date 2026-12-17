# Tidepool Catch

An arcade fractions review game for grades 4 and 5. Build 7 for Tideline Learning Studio. Milestone 1 of 3: the full playable game.

Guide a hermit crab along the sand and catch the shells that match the target. Rounds take 2 to 4 minutes, so the game fits a station rotation, and it plays fine with the sound off.

## Play it

Open `index.html` in a browser. There's no build step and no server needed: it works from a folder, a USB stick or any static host.

| Level | Rule | Goal |
| --- | --- | --- |
| 1 · Equal shells | Catch shells equal to the target (1/2 → 2/4, 3/6, 4/8) | 15 shells |
| 2 · Bigger catch | Catch shells greater than the target | 15 shells |
| 3 · Two make one | Catch 2 shells with like denominators that add up to the target | 8 pairs |
| 4 · Seagull showdown | All 3 rules in turn, and a seagull that swoops in and steals shells | 20 shells |

- **Move:** tap an arrow key (or A and D) for one clear step, or hold it to walk smoothly. Click, tap or drag on the play area and the crab walks to that spot. Phones also get Move buttons.
- **Start:** a short card names the level and its rule, then the round starts on its own (or press Start now). The first shells fall quickly and near the crab.
- **Missed shells** sink into the sand or wash away with a small wave, so only falling shells can be caught.
- **Lives:** 3 bubbles. Catching a wrong shell costs 1. Letting a matching shell reach the sand only ends your combo.
- **Combo:** every 3 catches in a row raises the multiplier, up to x5.
- **Starfish:** catch one to get a bubble back, or 250 points with all 3.
- **Pause:** Escape, P or the Pause button. The game also pauses when the tab loses focus.
- **Review:** after each round, every miss is shown as fraction bars with one sentence on why.
- **High scores:** the top 5 per level, with 3 letters, saved on this device only.
- **Teachers:** `teacher.html` covers what each level practices, the standards, station rotations and how to read the review.
- **Settings:** Music (off by default), Sound effects, Practice speed, Reduce motion.

## Check it

```bash
npm install
```

```bash
npm test
```

```bash
npm run e2e -- --shots shots/
```

```bash
npm run check
```

`npm test` checks every fraction answer and review sentence with Node's built-in test runner (no install needed). `npm run e2e` plays the game in Chromium at Chromebook (1366x768), desktop (1920x1080) and phone (390x844 and 844x390) sizes, runs an axe accessibility scan on every screen, and measures frame time with the CPU slowed 4x. `npm run check` is the brand kit's contrast and token check.

Screenshots from the last run are in `docs/screenshots/`.

## Brand

Styles come from the studio brand kit (`jettonmeador/brand-kit`): `tokens.css`, `components.css` and the standing rules in `CLAUDE.md` are copied from it. The play area keeps its pixel-art look.
