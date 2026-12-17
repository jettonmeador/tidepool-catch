# Tidepool Catch: project rules

Tidepool Catch is Build 7 for Tideline Learning Studio: an arcade fractions review game for grades 4 and 5. Sections 1 to 6 and 8 below are the studio's standing rules, copied word for word from the brand kit (`jettonmeador/brand-kit`, `CLAUDE.md`). `tokens.css` and `components.css` are copied from the same repo and must not be edited here: change them in the brand kit, then copy them across again. Project notes come after the studio rules.

## 1. Use the tokens. Always.

- Every page links `tokens.css` (and `components.css` for ready-made parts). Load the fonts with the snippet at the top of `tokens.css`.
- Never write a raw color, font size, spacing value, radius or shadow in project CSS. Use the `--tl-*` variables. Prefer role tokens (`--tl-text`, `--tl-action`, `--tl-border`) over named colors (`--tl-color-teal`).
- The only place hex values live is `tokens.css`. Inline SVG artwork (logo, illustrations) is the one exception.
- If something you need isn't in the tokens, add a token to `tokens.css`, show it in `index.html`, and then use it. Don't invent one-off values.
- Use the existing `tl-` components before building new ones. New components go in `components.css` with a live example and a Copy code button in `index.html`.

## 2. Every page must pass WCAG 2.2 AA

- Text contrast: at least **4.5:1**. Large text (24px+, or 18.66px+ bold) at least **3:1**.
- Borders and icons that identify a control or state: at least **3:1** against what's next to them. Use `--tl-border-control` for input edges, not `--tl-border`.
- **Gold rules:** gold (`#FBBF24`) is never used for text on light backgrounds and never has white text on it. Gold always takes ink text (`--tl-text-on-gold`). Gold on teal is for shapes only (3.28:1), never text.
- Never show meaning with color alone. Quiz states say “Correct” or “Not quite”. Errors start with “Error:”. Callouts have a title word.
- Real, semantic HTML: `<button>` for actions, `<a>` for navigation, radio inputs for answer choices, `<label>` for every field, `aria-current="page"` in navs.
- Keyboard: everything reachable with Tab, with a visible focus ring (the components already have one, so don't remove outlines).
- Tap targets at least 44px tall (`.tl-btn` is 48px, `.tl-btn--sm` is 36px with spacing around it).
- No sideways scrolling at 390px wide. Respect `prefers-reduced-motion` (the motion tokens already do).
- Images need meaningful `alt` text, or `alt=""` if purely decorative.

## 3. Check before you finish

Run the brand check and fix every failure before saying work is done:

```bash
node scripts/check.cjs                     # this repo: index.html + directions/
node scripts/check.cjs path/to/page.html   # any page
node scripts/check.cjs --shots shots/      # also save desktop and phone screenshots
```

It tests every visible text element for AA contrast, form control borders for 3:1, sideways scrolling on a 390px phone, undefined `--tl-*` tokens, and raw hex colors in stylesheets. Needs Playwright (`npm install` here, then `npx playwright install chromium` if no browser is available). Then look at the phone screenshots yourself: the script can't judge layout quality.

## 4. Look and feel: calm and editorial

- Fraunces for headings and quiz questions, Inter for everything else. Sentence case everywhere.
- Warm paper background, white cards with hairline borders, nearly square corners (`--tl-radius-sm`).
- Flat by default. **No drop shadows on cards or buttons.** Shadows (`--tl-shadow-md`/`-lg`) are only for menus, popovers and dialogs.
- **No gradients, no purple or blue tech styling, no emoji as icons.** Use simple inline SVG line icons in `currentColor` if an icon is truly needed.
- Gold is an accent: thin rules, the card top bar, the current nav item, highlights. Teal does the work: actions, links, selection.
- Charts use the `--tl-chart-*` tokens: teal for the main series, ink with a gold marker for the one highlighted series, muted grey for the rest. Label lines directly instead of using a legend. Every chart state needs a one-sentence text summary and a Show table button. Animate line drawing with `--tl-duration-scene`, which drops to 0 for reduced motion. See the Charts section of `index.html`.

## 5. Voice and tone

Follow the Voice and tone section of `index.html`. In short: clear before clever, warm not chummy, respect what people know, praise the thinking. Use “you” and “we”, contractions, digits for numbers, and buttons that start with a verb. Wrong answers get “Not quite” plus a reason, never “Wrong!”. Avoid “simply”, “just”, “easy”, “utilize”, “leverage”, and exclamation marks.

## 6. Illustration

Use the prompt in the Illustration style section of `index.html` for every generated image. Keep the palette and the “Avoid” line exactly as written. Flat, quiet, one clear subject, lots of empty space, a wave or shoreline somewhere, no text in images.

## 7. Files in this repo

| File | What it is |
| --- | --- |
| `index.html` | The whole game: title and level select, play screen, pause dialog, review, high scores. |
| `tokens.css`, `components.css` | Copied from the brand kit. Don't edit here. |
| `game.css` | Page styles for the game. Tokens only. |
| `teacher.html` | Teacher guide: levels, standards, station rotation, reading the review. Linked from the footer and nav. |
| `TEST-PLAN.md` | What the checks cover and the hands-on pass for Chromebook, phone and keyboard only. |
| `assets/share.png`, `scripts/share-image.html` | The 1200x630 share image and its source. |
| `js/fractions.js` | Every fraction rule, target, shell generator and review sentence. No DOM. |
| `js/game.js` | The canvas engine: crab, shells, seagull, starfish, effects, scoring. |
| `js/ui.js` | Screens, HUD, settings, pause, review pictures, name entry, high scores. |
| `js/audio.js` | All sound and music, synthesized with Web Audio. No audio files. |
| `js/pixelfont.js` | The 5x7 pixel font for fractions and labels on the canvas. |
| `assets/sprites/` | Sprites cut from the art sheet at their native pixel size. |
| `assets/background.png` | The tide pool background at its native 320x180 pixel size. |
| `assets/brand/` | Logo lockup and mark from the brand kit. |
| `tests/fractions.test.js` | Checks every fraction answer. `npm test` |
| `tests/e2e.cjs` | Plays the game in Chromium at Chromebook, desktop and phone sizes. `npm run e2e` |
| `scripts/check.cjs` | The brand kit's contrast, width and token check. `npm run check` |

## 8. Git

Save finished work to `main` unless told otherwise.

## 9. Project notes for Tidepool Catch

- **Every fraction answer lives in `js/fractions.js` and is tested.** Add a target, mode or sentence there, then add a test in `tests/fractions.test.js`. The game never decides correctness anywhere else.
- **Pixel art stays crisp.** Draw sprites at whole sprite pixels with `imageSmoothingEnabled = false`, and use `image-rendering: pixelated` in CSS. Don't blur or smooth-scale the art.
- **Canvas colors come from tokens.** `js/game.js` reads `--tl-*` values at start. The sprite and background PNGs are artwork, the same exception as inline SVG art.
- **The jump frame isn't used.** `assets/sprites/crab-jump.png` shows the crab out of its shell, so the crab hops with a walk frame instead.
- **Accessibility.** Keyboard and touch both work for play. Escape or P pauses, and so does leaving the tab. Reduced motion turns off the basket shake, flashing, drifting text and the sparkle burst. Every state has words, not color alone.
- **Movement.** A key tap moves one 44-unit step (`STEP`), a key held past 0.14 s walks smoothly, and a click or tap on the canvas walks the crab to that spot. Tap timing uses real time, not game time.
- **Tags.** Every fraction tag is the same fixed, upright size whatever the shell, with glyphs at least 20 CSS px. `tests/e2e.cjs` checks size, shape and overlaps.
- **HUD.** Each top bar part has a fixed width and height so nothing moves during play. The combo reads `x1` to `x5`.
- **Juice stays calm.** Happy crab and sparkles on a catch, a basket shake on a wrong catch, a burst at x3 and x5, an intro card and a score count-up. Reduced motion drops the shake, rays and count-up animation but keeps the words.
- **Crowding.** `maxShells()` caps shells in view: 6 normally, 5 on an upright phone (play area 440 wide or less), 4 on level 1 there.
- **Changes are announced.** A new target or rule shows a canvas banner (not on level 3, where each pair shows its sum). The intro card gives a worked example from `TF.example()` and waits 6 seconds.
- **Every page** has `noindex`, Open Graph tags pointing at `assets/share.png`, and the footer with the studio name and the teacher guide link. `tests/e2e.cjs` checks all 3.
- **Privacy.** Scores (3 letters each) and settings live in `localStorage` on the device. Nothing is sent anywhere.
- **Before you finish:** `npm test`, `npm run e2e`, `npm run check`, then look at the screenshots `npm run e2e -- --shots shots/` saves.
