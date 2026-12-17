# Tidepool Catch

An arcade review game for fractions in grades 4 and 5. It's Build 7 for Tideline Learning Studio.

You guide a hermit crab along the sand of a tide pool and catch the shells whose fractions match the target at the top. A round takes 2 to 4 minutes, so it fits a station rotation. It plays fine with the sound off, and it ends with a review that draws every miss as fraction bars, with 1 sentence on why.

Play it live at **https://jettonmeador.github.io/tidepool-catch/**. Teachers can start with the [teacher guide](https://jettonmeador.github.io/tidepool-catch/teacher.html).

## The levels

| Level | What you catch | Goal | Practices |
| --- | --- | --- | --- |
| 1 · Equal shells | Shells equal to the target, like 2/4 for 1/2 | 15 shells | Equivalent fractions (4.NF.A.1) |
| 2 · Bigger catch | Shells greater than the target, like 3/4 for 1/2 | 15 shells | Comparing fractions (4.NF.A.2) |
| 3 · Two make one | 2 shells that add up to the target, like 1/4 and 2/4 for 3/4 | 8 pairs | Adding like denominators (4.NF.B.3) |
| 4 · Seagull showdown | All 3 rules, taking turns, while a seagull steals shells | 20 shells | All of the above |

All fractions are less than 1, with denominators 2, 3, 4, 5, 6, 8, 10 and 12.

## How to play

1. Choose a level. A card states the rule and gives a worked example. Play starts after 6 seconds, or when you press **Start now**.
2. Move the crab under shells that match the target and catch them in its basket.
3. Leave the others. A shell you skip sinks into the sand and is gone.
4. When the target changes, a banner shows the new one and the old shells wash away.
5. At the end, read the review. Each miss shows the target and your catch as fraction bars.

- **Lives:** 3 bubbles. A wrong catch costs 1. Letting a matching shell go only ends your combo.
- **Combo:** every 3 catches in a row raise the multiplier, up to x5. There's a burst at x3 and x5.
- **Starfish:** catch one to get a bubble back, or 250 points if you have all 3.
- **High scores:** the top 5 per level, with 3 letters, kept on this device only.

## Controls

| Input | What it does |
| --- | --- |
| Tap ← or → (or A or D) | Take 1 clear step |
| Hold ← or → (or A or D) | Walk smoothly |
| Click or tap on the play area | Walk to that spot |
| Drag on the play area | Steer the crab |
| Move left / Move right buttons | Walk while held (touch screens) |
| Escape or P, or the Pause button | Pause, with settings, Restart and Quit |
| Tab, Enter, Space | Every menu, button and form |

The game also pauses when the tab or window loses focus.

## Accessibility

- **Keyboard only:** you can play every screen with the keyboard. Each control has a visible focus ring, and focus moves to the right place: Start now on the intro card, Resume on pause, and the heading on the review.
- **Screen readers:** menus, the review and the high scores are real HTML. The rule, new targets, misses, lives and combo bursts are announced. Fractions in the review are read as words, like "3 eighths".
- **Never color alone:** wrong catches say "Not quite" with a reason, lives show as "2 of 3", and errors start with "Error:".
- **Reduce motion:** this is on automatically when the device asks for less motion, and you can switch it in Settings. It turns off the basket shake, flashing, moving bursts, drifting text and the score count-up. The words stay.
- **Readable fractions:** every tag is upright and the same size whatever the shell, with digits at least 20 px tall. On a phone held upright, level 1 keeps no more than 4 shells in view.
- **Contrast and layout:** everything passes WCAG 2.2 AA contrast. Nothing scrolls sideways at 390 px wide. Tap targets are at least 44 px.
- **Gentler pace:** Practice speed makes shells fall slower and speed up more gently. Its scores are tagged "Practice".
- **Sound:** music is off by default and sound effects can be turned off. Every sound has a visual match.

## Privacy

There are no accounts, and nothing is sent anywhere. Settings and high scores are saved in `localStorage` on the device. A short list of rude 3-letter names is turned away. To clear the scores, go to High scores and choose "Clear all scores on this device". Every page is marked `noindex`.

## Run it locally

There's no build step. Download or clone the repo, then open `index.html` in a browser. It works from a folder, a USB stick or any static host.

To serve it over HTTP instead, run this from the repo folder and open http://localhost:8000:

```bash
python3 -m http.server 8000
```

## Run the checks

Install once (Node 18 or later):

```bash
npm install
```

If Playwright can't find a browser, also run:

```bash
npx playwright install chromium
```

Then:

```bash
npm test
```

```bash
npm run e2e -- --shots shots/
```

```bash
npm run check
```

- `npm test` checks every fraction answer, example and review sentence. It uses Node's built-in test runner.
- `npm run e2e` plays the game in Chromium at Chromebook, desktop and phone sizes. It runs an axe accessibility scan on every screen and measures frame time with the CPU slowed 4x. With `--shots` it saves screenshots.
- `npm run check` is the brand kit's contrast, width and token check.

[TEST-PLAN.md](TEST-PLAN.md) lists what each check covers, and what a person should still check by hand.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The game: title and levels, play, pause, review and high scores |
| `teacher.html` | The teacher guide |
| `js/fractions.js` | Every fraction rule, target, example and review sentence. No DOM. |
| `js/game.js` | The canvas engine |
| `js/ui.js` | Screens, HUD, settings, review, names and scores |
| `js/audio.js` | Sound and music, made with Web Audio |
| `js/pixelfont.js` | The pixel font for fractions on the canvas |
| `game.css` | Page styles, made from brand tokens only |
| `tokens.css`, `components.css` | Copied from the brand kit. Don't edit them here. |
| `assets/` | Sprites, background, brand marks and the share image |
| `scripts/share-image.html` | Source for `assets/share.png` |
| `tests/` | Unit tests and the browser play-through |
| `docs/screenshots/` | Screenshots from the last full test run |

## Brand

Styles come from the studio brand kit (`jettonmeador/brand-kit`). `tokens.css`, `components.css` and the standing rules in `CLAUDE.md` are copied from it. The play area keeps its pixel-art look.
