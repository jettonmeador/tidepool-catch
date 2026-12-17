# Tidepool Catch test plan

This plan covers how Tidepool Catch is checked before each release. There are 3 automatic checks, then a short hands-on pass on a Chromebook, a phone and the keyboard alone. The automatic checks catch wrong maths, broken screens and contrast problems. The hands-on pass catches what a script can't judge: whether it feels fair, reads clearly and plays smoothly on real hardware.

## How to run the checks

You need Node 18 or later. Run this once:

```bash
npm install
```

If Playwright says it can't find a browser, also run:

```bash
npx playwright install chromium
```

Then run all 3 checks. Each one must finish with no failures.

```bash
npm test
```

```bash
npm run e2e -- --shots shots/
```

```bash
npm run check
```

After the e2e run, open the `shots/` folder and look at every picture, phone ones first. Copy them to `docs/screenshots/` when they change, because the teacher guide uses `docs/screenshots/chromebook-review-all-kinds.png`.

## What runs automatically

### `npm test`: every fraction answer (tests/fractions.test.js)

This needs no browser. The tests compare the game's rules against a separate checker that uses cross-multiplication.

- **Basic maths:** gcd, lcm, simplifying, comparing, adding, converting denominators and fraction words.
- **Level 1, equal:** the target 1/2 accepts 2/4, 3/6 and 4/8. For every target and every shell, "equal" agrees with the checker.
- **Level 2, greater:** for every target and every shell, "greater" agrees with the checker, and equal is never greater.
- **Level 3, add:** a pair is accepted only when both shells have the target's denominator and add up exactly. Decoy shells can never form a true sum.
- **Generators:** 300 seeded rounds make only valid shells, with enough matches. Every target has at least 2 matching shells that look different.
- **Words:** every review sentence is 1 sentence, starts with "Not quite" and states true facts. Every top-bar rule fits its 2-line slot. Every intro example ("For example, 2/4 is equal to 1/2.") and every level card example is true.
- **Levels:** there are 4 levels, and level 4 mixes all 3 rules and has the seagull.

### `npm run e2e`: the game in a real browser (tests/e2e.cjs)

This opens `index.html` in Chromium and plays it.

- **Keyboard only, 1366x768:**
  - Tab order and focus rings.
  - The intro card puts focus on Start now, states the rule, gives a worked example, stays up for at least 3 seconds and then starts by itself.
  - One arrow key tap moves exactly 1 step, 3 taps move 3 steps, holding walks smoothly, A and D work, and key auto-repeat doesn't add steps.
  - A click walks the crab to that exact spot.
  - Pause works with Escape, P and leaving the tab.
- **Every level:** a bot plays levels 1 to 4 through the real engine. Every miss it records is checked against the maths.
- **Review and high scores:**
  - The review shows sample misses of every kind.
  - A sum past 1 whole is drawn on 2 wholes, at the same scale as its target.
  - The name field keeps 3 letters only, a short name shows an error, and rude 3-letter words are turned away.
  - Scores save, survive a reload and can be cleared.
- **Settings:** music, sound, practice speed and reduce motion save and take effect.
- **Missed shells and the start:**
  - Missed shells sink and fade, their tags go first, and a wave washes over them.
  - Old shells wash away when the target changes.
  - The first seconds are lively without falling faster.
- **Arcade feedback:**
  - A right catch makes the crab hop with sparkles. A wrong catch shakes the basket.
  - Combo bursts come at x3 and x5, and a new target shows a banner.
  - The final score counts up.
  - Reduced motion keeps the words and drops the movement.
- **Top bar and tags, at Chromebook, phone, phone sideways and desktop sizes:**
  - The top bar doesn't move by more than half a pixel through every rule, score, combo and life count, and the combo reads x1 to x5.
  - All 42 fractions use 1 tag size, always upright, with digits at least 20 CSS px tall, and no 2 tags overlap.
- **Phone, 390x844 with touch:**
  - No sideways scrolling, and the play area fills the width.
  - Level 1 never shows more than 4 shells at once.
  - A tap walks the crab to that spot, holding a finger steers, and the Move buttons work.
- **Phone sideways, desktop and frame timing:** the layout fits. With the CPU slowed 4x to act like a school Chromebook, frames stay near 60 per second.
- **Teacher guide and page tags:**
  - Both pages set `noindex`, have Open Graph tags and a 1200x630 share image, and have a footer that names Tideline Learning Studio and links to the teacher guide.
  - The teacher guide lists the standards, loads its images, passes axe and doesn't scroll sideways at 390 px.
- **Accessibility:** axe-core scans every screen. Any page error fails the run.

### `npm run check`: the brand kit check (scripts/check.cjs)

This checks `index.html` and `teacher.html` at 1280 px and 390 px. It looks at:

- AA contrast for every visible piece of text
- 3:1 contrast for form control borders
- sideways scrolling at 390 px
- undefined `--tl-*` tokens
- raw hex colors in stylesheets

## What a person checks by hand

Allow about 20 minutes. Use the live site (https://jettonmeador.github.io/tidepool-catch/) after it updates, as well as a local copy. Write down anything that feels off, even if it's small.

### On a school Chromebook

1. Open the game in Chrome and play level 1 for a full round with the trackpad, then again with the arrow keys. Does a tap of an arrow key move a clear step? Does holding a key walk smoothly? Does a click send the crab to the spot?
2. Play level 4 to the end. Watch for stutter when the seagull, a combo burst and several shells are on screen together.
3. Can you read every fraction tag from a normal seat, about an arm and a half away?
4. Turn on sound effects. Are they clear but not loud? Turn on music. Is it calm? Does it stop on pause?
5. Close the lid, or switch tabs, during play. The game should be paused when you come back.
6. Finish a round with a high score. Type 3 letters and save. Reload the page. Is the score still there?
7. In Settings, choose Practice speed. Are the shells clearly slower? Is the score tagged "Practice"?
8. Open the teacher guide from the footer. Do the links in "On this page" jump to the right sections?

### On a phone (iPhone Safari and Android Chrome)

1. Hold the phone upright and play level 1. Are there never more than 4 shells at once? Is the screen calm and readable?
2. Tap on the play area. Does the crab walk to your finger? Drag. Does it follow? Hold the Move left and Move right buttons.
3. Make sure the page doesn't scroll, zoom or select text while you play.
4. Turn the phone sideways. Does the play area fit, without the page scrolling sideways?
5. Lock the phone during play, then unlock it. The game should be paused.
6. Share the game link in a message. Does the preview show the title, description and crab picture?
7. Turn on "Reduce motion" in the phone's accessibility settings. Is Reduce motion switched on in the game by itself?

### Keyboard only, no mouse or touch

1. Reload and press Tab. The first stop is "Skip to the game menu". Can you see the focus ring on every stop?
2. Start level 1 with Enter. Focus should land on Start now. Press Enter, or wait 6 seconds.
3. Play with the arrow keys and with A and D.
4. Press Escape. Focus should land on Resume. Tab through the settings in the pause dialog, then press Enter on Resume.
5. Press P to pause and P or Escape to resume.
6. At the end of a round, focus should land on the review heading. Tab to the name field, type your letters and press Enter. Then try Skip.
7. Tab through High scores and the teacher guide. Make sure nothing is unreachable, and focus is never trapped or lost.
8. Optional: repeat steps 1, 2 and 6 with a screen reader (ChromeVox on a Chromebook, VoiceOver on a Mac or iPhone). The rule, new targets, misses and the final score should be read out.

### Fresh-eyes questions

Before each release, ask someone who hasn't seen the game to play level 1, then level 3:

- Do they know what to catch within the first 10 seconds?
- Do they notice when the target changes?
- Can they explain a miss using the review screen?
