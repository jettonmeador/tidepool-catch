#!/usr/bin/env node
/* Tidepool Catch · end-to-end checks in Chromium (Playwright).
   node tests/e2e.cjs [--shots shots/]

   Covers: keyboard-only play, pause on Escape / P / tab blur, touch drag and
   move buttons, reduced motion, practice speed, a bot that plays every level
   through the real engine, the review screen, name entry, high scores that
   survive a reload, an axe accessibility scan of every screen, and frame
   timing with the CPU slowed down to roughly a school Chromebook. */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(root, 'index.html') + '?debug=1&seed=7';
const args = process.argv.slice(2);
const shotsDir = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
let axeSource = null;
try { axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch (e) { /* optional */ }

let failures = 0, passes = 0;
function ok(cond, msg) { if (cond) { passes++; console.log('  ok   ' + msg); } else { failures++; console.log('  FAIL ' + msg); } }

async function open(browser, viewport, extra) {
  const ctx = await browser.newContext(Object.assign({ viewport }, extra || {}));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  // axe fetches stylesheets with XHR, which file:// pages refuse: ignore errors while axe runs.
  page.on('console', m => { if (m.type() === 'error' && !page.inAxe && !/fonts\.(googleapis|gstatic)/.test(m.text())) page.errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => window.__tpReady === true);
  return page;
}
async function shot(page, name) { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, name + '.png') }); }

/* A bot that steers with the same pointer input a player uses.
   perfect: chases the lowest matching shell. greedy-wrong: chases wrong ones.
   Runs the engine in simulated time (update + draw), so a full round takes
   a second or two of real time. */
async function botPlay(page, mode, maxSeconds) {
  return page.evaluate(([mode, maxSeconds]) => {
    const g = window.__tp.game;
    g.running = false; // take over the loop
    const TF = window.TPFractions;
    const dt = 1 / 60;
    let t = 0;
    while (!g.over && t < maxSeconds) {
      const m = g.mode();
      const falling = g.shells.filter(s => s.state === 'fall');
      const isGood = sh => m.judge(sh.f, g.target, { held: g.held }).ok;
      const want = falling.filter(sh => isGood(sh) === (mode === 'perfect'));
      const avoid = falling.filter(sh => isGood(sh) !== (mode === 'perfect'));
      const cx = g.crab.x, top = 282;
      let x = cx;
      if (mode === 'perfect') {
        // A careful player: go for the most urgent matching shell it can reach without
        // walking under a wrong shell that is low enough to be caught on the way.
        const safe = tx => !avoid.some(b => b.y > 190 && b.x > Math.min(cx, tx) - 46 && b.x < Math.max(cx, tx) + 46);
        const reachable = want.filter(sh => (top - sh.y) / (sh.vy * g.speed()) + 0.15 > Math.abs(sh.x - cx) / 330 && safe(sh.x)).sort((p, q) => q.y - p.y);
        if (reachable.length) x = reachable[0].x;
        const danger = avoid.find(b => b.y > 220 && Math.abs(b.x - cx) < 50);
        if (danger && !(reachable.length && Math.abs(reachable[0].x - cx) < 4 && reachable[0].y > danger.y)) x = danger.x > cx ? Math.max(50, danger.x - 100) : Math.min(g.W - 50, danger.x + 100);
      } else {
        want.sort((p, q) => q.y - p.y);
        if (want.length) x = want[0].x;
      }
      g.steer(x);
      g.update(dt);
      t += dt;
    }
    g.draw();
    return { over: g.over, won: g.lives > 0 && g.caught >= g.level.goal, caught: g.caught, goal: g.level.goal, lives: g.lives,
      misses: g.misses.map(m => ({ mode: m.mode, reason: m.reason, shell: TF.str(m.shell), target: TF.str(m.target), held: m.held && TF.str(m.held),
        check: m.mode === 'equivalent' ? !TF.equal(m.shell, m.target)
          : m.mode === 'compare' ? TF.compare(m.shell, m.target) <= 0
          : (m.held ? (m.shell.d !== m.target.d || m.held.n + m.shell.n !== m.target.n) : (m.shell.d !== m.target.d || m.shell.n >= m.target.n)) })),
      seconds: Math.round(t), stolen: g.stolen, score: g.score };
  }, [mode, maxSeconds]);
}


/* Every page: noindex, share tags with a real image, and the studio footer with a teacher link. */
async function pageMeta(page, label) {
  const m = await page.evaluate(async () => {
    const meta = sel => { const e = document.querySelector(sel); return e ? e.getAttribute('content') : null; };
    const img = meta('meta[property="og:image"]');
    const local = img && new URL(img).pathname.split('/').pop();
    const ok = local ? await new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = 'assets/' + local; }) : null;
    const f = document.querySelector('footer');
    return { robots: meta('meta[name="robots"]'), title: meta('meta[property="og:title"]'), desc: meta('meta[property="og:description"]'), img, size: ok,
      footer: f && f.textContent.includes('Tideline Learning Studio'), teacherLink: !!(f && f.querySelector('a[href="teacher.html"]')) };
  });
  ok(/noindex/.test(m.robots || ''), `${label}: noindex is set`);
  ok(m.title && m.desc && /^https:\/\/.*\/assets\/share\.png$/.test(m.img || ''), `${label}: Open Graph title, description and share image`);
  ok(m.size && m.size[0] === 1200 && m.size[1] === 630, `${label}: the share image is 1200x630 (${m.size})`);
  ok(m.footer && m.teacherLink, `${label}: the footer names Tideline Learning Studio and links to the teacher guide`);
}

/* (3) The top bar never moves: drive it through every rule, score, combo and life count. */
async function hudStable(page, label) {
  await page.evaluate(() => document.fonts.ready);
  const r = await page.evaluate(() => {
    const g = window.__tp.game, TF = window.TPFractions;
    const sel = ['.tp-hud', '#hud-target', '#hud-rule', '#hud-score', '#hud-combo', '#hud-lives', '#hud-progress', '#btn-pause', '#play'];
    const rects = () => sel.map(q => { const e = document.querySelector(q); if (!e || !e.offsetParent) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; });
    const base = rects();
    let worst = 0, what = '', clipped = [];
    const states = [];
    TF.EQ_TARGETS.forEach(t => states.push({ mode: 'equivalent', target: t, rule: TF.MODES.equivalent.rule(t) }));
    TF.CMP_TARGETS.forEach(t => states.push({ mode: 'compare', target: t, rule: TF.MODES.compare.rule(t) }));
    TF.ADD_DENOMS.forEach(d => { for (let n = 2; n < d; n++) { const t = TF.F(n, d); states.push({ mode: 'add', target: t, rule: TF.MODES.add.rule(t, { held: null }) }); for (let h = 1; h < n; h++) states.push({ mode: 'add', target: t, held: TF.F(h, d), rule: TF.MODES.add.rule(t, { held: TF.F(h, d) }) }); } });
    const scores = [0, 5, 950, 12345, 99999], combos = [0, 1, 2, 3, 5, 6, 9, 12, 14], lives = [3, 2, 1, 0];
    states.forEach((st, i) => {
      const combo = combos[i % combos.length];
      g.cb.hud({ score: scores[i % scores.length], combo, mult: Math.min(5, 1 + Math.floor(combo / 3)), lives: lives[i % lives.length],
        caught: i % 21, goal: 20, target: st.target, held: st.held || null, mode: st.mode, rule: st.rule, targetChanged: i % 7 === 0 });
      const now = rects();
      now.forEach((b, j) => { if (!b || !base[j]) return; for (let k = 0; k < 4; k++) { const d = Math.abs(b[k] - base[j][k]); if (d > worst) { worst = d; what = sel[j] + ' with "' + st.rule + '"'; } } });
      const rule = document.querySelector('#hud-rule');
      if (rule.scrollHeight > rule.clientHeight + 1 || rule.scrollWidth > rule.clientWidth + 1) clipped.push(st.rule);
    });
    g.emitHud();
    return { n: states.length, worst, what, clipped: [...new Set(clipped)].slice(0, 3), combo: document.querySelector('#hud-combo').textContent };
  });
  ok(r.worst <= 0.5, `${label}: top bar holds still through ${r.n} targets, scores, combos and lives (largest shift ${r.worst.toFixed(1)} px${r.worst > 0.5 ? ': ' + r.what : ''})`);
  ok(r.clipped.length === 0, `${label}: every rule fits its 2-line slot${r.clipped.length ? ' (clipped: ' + r.clipped.join(' | ') + ')' : ''}`);
  ok(/^x[1-5]$/.test(r.combo), `${label}: the combo reads simply, like "${r.combo}"`);
}

/* (2) Tags: one size for every fraction, digits at least 20 CSS px tall, never overlapping. */
async function tagsReadable(page, label) {
  const r = await page.evaluate(() => {
    const g = window.__tp.game, TF = window.TPFractions;
    const sizes = new Set(TF.ALL_PROPER.map(f => { const c = g.plate(f); return c.width + 'x' + c.height; }));
    const tag = g.tagSize();
    // Play 60 s and check every pair of tags on screen, every frame.
    g.running = false;
    let overlaps = 0, frames = 0;
    for (let i = 0; i < 3600 && !g.over; i++) {
      const s = g.shells.filter(s => s.state === 'fall').sort((a, b) => b.y - a.y)[0];
      g.steer(s ? s.x : null);
      g.update(1 / 60); frames++;
      const live = g.shells.filter(s => s.state === 'fall' && s.t > 0.25);
      for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) {
        const A = live[a], B = live[b];
        if (Math.abs((A.x + A.sway) - (B.x + B.sway)) < tag.w && Math.abs(A.y - B.y) < tag.h) overlaps++;
      }
      if (g.lives < 2) g.lives = 3;
    }
    return { sizes: [...sizes], glyph: g.tagGlyphCss, w: tag.w, h: tag.h, overlaps, frames };
  });
  ok(r.sizes.length === 1, `${label}: all 42 fractions use one tag size (${r.sizes[0]} device px), always upright`);
  ok(r.glyph >= 20, `${label}: tag digits are ${r.glyph.toFixed(1)} CSS px tall (at least 20)`);
  ok(r.h / r.w < 1.2, `${label}: tags are close to square, not tall and thin (${r.w.toFixed(0)}x${r.h.toFixed(0)} units)`);
  ok(r.overlaps === 0, `${label}: no 2 tags overlap in ${r.frames} frames of play`);
}

async function axe(page, label) {
  if (!axeSource) { console.log('  skip axe (npm install to enable)'); return; }
  page.inAxe = true;
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map(v => v.id + ': ' + v.nodes.length + ' (' + v.nodes[0].target.join(' ') + ')');
  });
  await page.waitForTimeout(100);
  page.inAxe = false;
  ok(res.length === 0, 'axe ' + label + (res.length ? ': ' + res.join('; ') : ''));
}

(async () => {
  const browser = await chromium.launch();

  /* ---------- 1. Keyboard only, Chromebook size ---------- */
  console.log('Keyboard only (1366x768)');
  let page = await open(browser, { width: 1366, height: 768 });
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await page.waitForFunction(() => window.__tpReady === true);
  await shot(page, 'chromebook-title');
  await axe(page, 'title screen');
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    await page.keyboard.press('Tab');
    found = await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim() === 'Play level 1');
  }
  ok(found, 'Tab reaches "Play level 1"');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  ok(await page.isVisible('#screen-game'), 'Enter starts the game');
  // (6) Level intro card
  ok(await page.isVisible('#intro') && await page.evaluate(() => document.activeElement.id === 'intro-start'), 'a level intro card shows, with focus on "Start now"');
  ok((await page.textContent('#intro-rule')).includes('Catch shells equal to 1/2'), 'the intro card states the rule');
  await page.waitForTimeout(400);
  await shot(page, 'chromebook-intro');
  ok(await page.evaluate(() => !window.__tp.game.running), 'shells wait while the intro card shows');
  ok(/^For example, 2\/4 is equal to 1\/2\.$/.test(await page.textContent('#intro-example')), 'the intro card gives a worked example');
  await page.waitForTimeout(3000);
  ok(await page.isVisible('#intro'), 'the intro card stays up long enough to read (3 seconds in)');
  await page.waitForTimeout(3200);
  ok(!(await page.isVisible('#intro')) && await page.evaluate(() => window.__tp.game.running), 'the intro card closes by itself and play starts');

  // (1) One tap of an arrow key is a clear step; holding walks smoothly.
  const crabX = () => page.evaluate(() => window.__tp.game.crab.x);
  let x0 = await crabX();
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(30); await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(500);
  let x1 = await crabX();
  ok(Math.abs(x1 - x0 - 44) < 1, `one quick ArrowRight tap moves one clear step (${Math.round(x1 - x0)} of 44 units, about half the crab)`);
  x0 = x1;
  // Fired from inside the page so harness lag can't stretch a tap into a hold.
  await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); await wait(25);
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true })); await wait(40);
    }
  });
  await page.waitForTimeout(500);
  x1 = await crabX();
  ok(Math.abs(x0 - x1 - 132) < 1, `3 quick ArrowLeft taps move 3 steps (${Math.round(x0 - x1)} of 132)`);
  await page.evaluate(() => { const g = window.__tp.game; g.crab.x = 80; g.crab.vx = 0; g.walkTo = null; });
  await page.keyboard.down('ArrowRight');
  const samples = [];
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(50); samples.push(await crabX()); }
  await page.keyboard.up('ArrowRight');
  const steps = samples.slice(1).map((v, i) => v - samples[i]);
  const later = steps.slice(4);
  ok(steps.every(d => d > 0) && Math.max(...later) - Math.min(...later) < 6, `holding ArrowRight walks smoothly with no pauses (steps per 50 ms: ${steps.map(d => Math.round(d)).join(', ')})`);
  await page.waitForTimeout(300);
  const stopX = await crabX(); await page.waitForTimeout(300);
  ok(Math.abs(await crabX() - stopX) < 0.5, 'letting go after a hold stops the crab');
  x0 = await crabX();
  await page.keyboard.down('a'); await page.waitForTimeout(30); await page.keyboard.up('a');
  await page.waitForTimeout(500);
  ok(Math.abs(x0 - await crabX() - 44) < 1, 'A works the same as ArrowLeft');
  // Auto-repeat keydown events must not add extra steps.
  x0 = await crabX();
  await page.evaluate(() => { for (let i = 0; i < 5; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', repeat: i > 0, bubbles: true })); document.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true })); });
  await page.waitForTimeout(500);
  ok(Math.abs(x0 - await crabX() - 44) < 1, 'key auto-repeat does not add extra steps');
  // A single click on the play area walks the crab all the way there.
  const pbox = await page.locator('#play').boundingBox();
  for (const frac of [0.85, 0.2]) {
    await page.mouse.click(pbox.x + pbox.width * frac, pbox.y + pbox.height * 0.5);
    await page.waitForTimeout(1300);
    const want = await page.evaluate(f => Math.max(50, Math.min(window.__tp.game.W - 50, f * window.__tp.game.W)), frac);
    const got = await crabX();
    ok(Math.abs(got - want) < 2, `one click at ${Math.round(frac * 100)}% across walks the crab to that spot (${Math.round(got)} vs ${Math.round(want)})`);
  }
  await page.waitForTimeout(2500);
  await shot(page, 'chromebook-play-level1');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.querySelector('#pause-dialog').open && window.__tp.game.paused), 'Escape pauses and opens the pause dialog');
  ok(await page.evaluate(() => document.activeElement.id === 'btn-resume'), 'focus starts on Resume');
  await shot(page, 'chromebook-pause');
  await axe(page, 'pause dialog');
  const tBefore = await page.evaluate(() => window.__tp.game.time);
  await page.waitForTimeout(400);
  ok(await page.evaluate(t => window.__tp.game.time === t, tBefore), 'time stops while paused');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#pause-dialog').open && !window.__tp.game.paused), 'Escape again resumes');
  await page.keyboard.press('p');
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__tp.game.paused), 'P pauses');
  await page.keyboard.press('Enter'); // Resume button has focus
  await page.waitForTimeout(150);
  ok(await page.evaluate(() => !window.__tp.game.paused), 'Enter on Resume resumes');
  await page.keyboard.press('p'); await page.waitForTimeout(150);
  await page.keyboard.press('p'); await page.waitForTimeout(150);
  ok(await page.evaluate(() => !document.querySelector('#pause-dialog').open && !window.__tp.game.paused), 'P again resumes');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__tp.game.paused && /lost focus/.test(document.querySelector('#pause-rule').textContent)), 'losing window focus pauses');
  await page.evaluate(() => document.querySelector('#pause-dialog').close());
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__tp.game.paused), 'hiding the tab pauses');
  await page.evaluate(() => { delete document.hidden; document.querySelector('#pause-dialog').close(); });

  /* ---------- 2. Bot plays every level through the real engine ---------- */
  console.log('Every level, played by a bot');
  for (const level of [1, 2, 3, 4]) {
    await page.evaluate(l => window.__tpDebug.start(l), level);
    const r = await botPlay(page, 'perfect', 600);
    ok(r.won && r.misses.every(m => m.check), `level ${level}: careful bot wins (misses ${JSON.stringify(r.misses.map(m => (m.held ? m.held + '+' : '') + m.shell + ' vs ' + m.target))}, caught ${r.caught}/${r.goal}, lives ${r.lives}, ${r.seconds}s, score ${r.score}${level === 4 ? ', seagull stole ' + r.stolen : ''})`);
    if (level === 4) ok(r.stolen > 0, 'level 4: the seagull steals shells');
    await page.waitForTimeout(1200);
    await page.evaluate(l => window.__tpDebug.start(l), level);
    const w = await botPlay(page, 'wrong', 600);
    ok(w.over && !w.won && w.lives === 0 && w.misses.length === 3, `level ${level}: catching wrong shells loses 3 bubbles`);
    ok(w.misses.every(m => m.check), `level ${level}: every recorded miss is really wrong (${w.misses.map(m => (m.held ? m.held + '+' : '') + m.shell + ' vs ' + m.target).join(', ')})`);
    await page.waitForTimeout(1200);
  }

  /* ---------- 3. Review, name entry and high scores ---------- */
  console.log('Review and high scores');
  ok(await page.isVisible('#screen-review'), 'review screen appears after a round');
  ok(!(await page.isVisible('#btn-next')), '"Try the next level" stays hidden after a lost round');
  const lastScore = await page.evaluate(() => window.__tp.game.score);
  ok((await page.isVisible('#name-form')) === (lastScore > 0), `the high score form shows only for a score worth saving (score ${lastScore})`);
  const misses = await page.$$eval('#miss-list li', lis => lis.map(li => ({ svg: !!li.querySelector('svg rect'), text: li.querySelector('.tp-miss__why').textContent })));
  ok(misses.length === 3 && misses.every(m => m.svg && /^Not quite: /.test(m.text)), 'each miss shows a fraction bar picture and a "Not quite" sentence');
  ok(await page.evaluate(() => document.activeElement.id === 'review-h'), 'focus moves to the review heading');
  await shot(page, 'chromebook-review');
  await axe(page, 'review screen');
  await page.evaluate(() => window.__tpDebug.start(2));
  const won = await botPlay(page, 'perfect', 600);
  await page.waitForTimeout(1200);
  ok(won.won && await page.isVisible('#btn-next'), '"Try the next level" shows after a won round');
  ok(await page.isVisible('#name-form'), 'name form appears for a new high score');
  await page.fill('#name-input', '');
  await page.type('#name-input', 'a1b');
  ok(await page.inputValue('#name-input') === 'AB', 'name field keeps letters only and uppercases them');
  await page.click('#name-form button[type=submit]');
  ok(await page.isVisible('#name-error') && /^Error: /.test(await page.textContent('#name-error').then(t => 'Error: ' + t)), 'a short name shows an error');
  await page.fill('#name-input', 'KKK');
  await page.click('#name-form button[type=submit]');
  ok(await page.isVisible('#name-error') && /different/.test(await page.textContent('#name-error')) && await page.isVisible('#name-form'), 'rude letters are turned away with a kind error');
  await page.fill('#name-input', 'AB');
  await page.type('#name-input', 'cz');
  ok(await page.inputValue('#name-input') === 'ABC', 'max 3 letters');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  ok(await page.isVisible('#screen-scores'), 'saving goes to high scores');
  ok((await page.textContent('#score-grid')).includes('ABC'), 'the new score is listed');
  await shot(page, 'chromebook-scores');
  await axe(page, 'high scores');
  await page.reload(); await page.waitForFunction(() => window.__tpReady === true);
  ok(await page.evaluate(() => JSON.stringify(window.__tpDebug.scores()).includes('ABC')), 'scores survive a reload (saved on this device)');

  /* Review with sample misses of every kind (equivalent, compare, both add reasons). */
  await page.evaluate(() => window.__tpDebug.start(3));
  await page.evaluate(() => window.__tpDebug.endRound(false));
  await page.waitForTimeout(1200);
  ok(await page.$$eval('#miss-list li', l => l.length) === 5, 'review lists sample misses of all kinds');
  const over = await page.$$eval('#miss-list li:last-child svg', svgs => svgs.map(v => [v.querySelectorAll('rect:not(.tp-bar__whole)').length, v.querySelectorAll('.tp-bar__whole').length, v.querySelectorAll('.tp-bar__fill, .tp-bar__fill2').length]));
  ok(over.length === 2 && over.every(b => b[0] === 16 && b[1] === 1) && over[0][2] === 7 && over[1][2] === 11,
    `a sum past 1 whole (6/8 + 5/8 = 11/8) is drawn on 2 wholes at the target's scale (${JSON.stringify(over)})`);
  await page.click('#name-skip');
  ok(!(await page.isVisible('#name-form')) && await page.evaluate(() => document.activeElement.id === 'misses-h'), 'Skip hides the name form and moves to the misses');
  await shot(page, 'chromebook-review-all-kinds');
  await axe(page, 'review with every kind of miss');

  /* ---------- 4. Reduced motion and practice speed ---------- */
  console.log('Settings');
  await page.evaluate(() => window.__tpDebug.show('title'));
  await page.check('#screen-title [data-setting=reducedMotion]', { force: true });
  await page.check('#screen-title [data-setting=speed][value=practice]');
  await page.check('#screen-title [data-setting=music]', { force: true });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tidepool-catch:settings:v1')));
  ok(saved.reducedMotion && saved.speed === 'practice' && saved.music, 'settings save on this device');
  await page.evaluate(() => window.__tpDebug.start(1));
  const rm = await page.evaluate(() => {
    const g = window.__tp.game; g.running = false;
    const sp = g.speed();
    const TF = window.TPFractions;
    // Force a wrong catch right on the crab.
    g.shells.push({ f: TF.F(1, 3), x: g.crab.x, y: 300, vy: 30, t: 1, phase: 0, sway: 0, sprite: 'shell-snail', state: 'fall' });
    g.update(1 / 60);
    g.update(0.05);
    return { basket: g.basketOffset(), flash: g.flash, reduced: g.reduced, practiceSpeed: sp, lives: g.lives };
  });
  ok(rm.reduced && rm.basket[0] === 0 && rm.flash === 0 && rm.lives === 2, 'reduced motion: a wrong catch has no basket shake or flash');
  ok(rm.practiceSpeed < 0.7, `practice speed is slower (${rm.practiceSpeed.toFixed(2)} vs 1.00)`);
  await page.evaluate(() => window.__tpDebug.show('title'));
  await page.uncheck('#screen-title [data-setting=reducedMotion]', { force: true });
  await page.check('#screen-title [data-setting=speed][value=regular]');
  await page.uncheck('#screen-title [data-setting=music]', { force: true });
  await page.evaluate(() => window.__tpDebug.start(1));
  const fx = await page.evaluate(() => {
    const g = window.__tp.game; g.running = false;
    g.shells.push({ f: window.TPFractions.F(1, 3), x: g.crab.x, y: 300, vy: 30, t: 1, phase: 0, sway: 0, sprite: 'shell-snail', state: 'fall' });
    g.update(1 / 60);
    g.update(0.05);
    return { basket: g.basketOffset(), speed: g.speed() };
  });
  ok(fx.basket[0] !== 0 && fx.speed === 1, `a wrong catch shakes the basket (offset ${fx.basket.join(', ')}), and regular speed comes back`);

  /* ---------- Missed shells, pacing and juice ---------- */
  console.log('Missed shells, a lively start, and arcade feedback');
  await page.evaluate(() => window.__tpDebug.start(1));
  const sink = await page.evaluate(() => {
    const g = window.__tp.game; g.running = false;
    g.crab.x = 50; g.steer(null);
    const seen = new Map(); let late = 0, tagShown = 0, caughtMissed = 0, landed = 0;
    for (let i = 0; i < 1800; i++) {
      g.crab.x = 50; g.walkTo = null; // stand still at the edge so shells land
      g.update(1 / 60);
      for (const s of g.shells) {
        if (s.state === 'sink') {
          if (!seen.has(s)) { seen.set(s, 0); landed++; }
          seen.set(s, seen.get(s) + 1 / 60);
          if (s.t > 0.62) late++;
          if (s.t > 0.16 && g.shellAlpha(s).tag > 0) tagShown++;
        }
      }
    }
    const lingering = g.shells.filter(s => s.state === 'sink' && s.t > 0.62).length;
    const waves = 0;
    return { landed, late, tagShown, lingering };
  });
  ok(sink.landed > 5 && sink.late === 0 && sink.lingering === 0, `missed shells sink into the sand and are gone within 0.6 s (${sink.landed} checked)`);
  ok(sink.tagShown === 0, 'a missed shell loses its tag within 0.15 s, so it never looks catchable');
  const waveShot = await page.evaluate(() => {
    const g = window.__tp.game; g.running = false;
    for (let i = 0; i < 600; i++) { g.crab.x = 50; g.walkTo = null; g.update(1 / 60); if (g.effects.some(e => e.type === 'wave' && e.t > 0.15 && e.t < 0.3)) break; }
    g.draw();
    return g.effects.filter(e => e.type === 'wave').length;
  });
  ok(waveShot > 0, 'a small wave washes over each missed shell');
  await shot(page, 'chromebook-missed-shell-wave');

  // (5) Lively start: a careful player has 3 catches within about 15 s, but shells fall no faster.
  const pace = await page.evaluate(() => {
    window.__tpDebug.start(1);
    const g = window.__tp.game; g.running = false;
    const fallSpeeds = new Set();
    let first = null, at15 = 0, at60 = 0, warmFall = 0, laterFall = 0;
    for (let i = 0; i < 3600 && !g.over; i++) {
      const s = g.shells.filter(s => s.state === 'fall').filter(s => g.mode().judge(s.f, g.target, { held: g.held }).ok).sort((a, b) => b.y - a.y)[0];
      g.steer(s ? s.x : null);
      const warm = g.warmingUp();
      g.update(1 / 60);
      for (const sh of g.shells) if (sh.state === 'fall') { const v = sh.vy * g.speed(); if (warm) warmFall = Math.max(warmFall, v); else if (!laterFall) laterFall = v; }
      if (first == null && g.caught > 0) first = g.time;
      if (g.time <= 15) at15 = g.caught;
      if (g.time <= 60) at60 = g.caught;
    }
    return { first, at15, at60, warmFall, laterFall };
  });
  ok(pace.first != null && pace.first < 6, `the first catch comes within ${pace.first.toFixed(1)} s`);
  ok(pace.at15 >= 3, `${pace.at15} shells caught in the first 15 s (was 3 in about a minute)`);
  ok(pace.at60 >= 12, `${pace.at60} of 15 shells caught in the first minute by a careful player`);
  ok(pace.warmFall <= pace.laterFall + 0.01, `warm-up shells fall no faster than later ones (${pace.warmFall.toFixed(0)} vs ${pace.laterFall.toFixed(0)} units/s)`);

  // (6) Juice: happy crab and sparkle on a right catch, combo bursts at x3 and x5.
  const juice = await page.evaluate(() => {
    window.__tpDebug.start(1);
    const g = window.__tp.game, TF = window.TPFractions; g.running = false;
    const drop = good => {
      g.shells.length = 0; g.spawnTimer = 99; g.starfish = null;
      let f; for (let i = 0; i < 200; i++) { f = g.mode().spawn(g.r, g.target, { held: g.held }); if (g.mode().judge(f, g.target, { held: g.held }).ok === good) break; }
      g.shells.push({ f, x: g.crab.x, y: 300, vy: 36, t: 1, phase: 0, sway: 0, sprite: 'shell-conch', state: 'fall' });
      g.update(1 / 60);
    };
    drop(true);
    const happy = g.crab.happy > 0 && g.effects.filter(e => e.type === 'sparkle').length >= 2;
    const out = { happy, bursts: [], targets: [] };
    for (let i = 2; i <= 12; i++) {
      drop(true);
      const fresh = e => e.t <= 1 / 60 + 1e-9;
      const banner = g.effects.find(e => e.type === 'banner' && fresh(e) && e.text.startsWith('COMBO'));
      const tb = g.effects.find(e => e.type === 'banner' && fresh(e) && e.text.startsWith('NEW TARGET'));
      if (tb) out.targets.push({ text: tb.text, target: TF.str(g.target) });
      if (banner) out.bursts.push({ combo: g.combo, text: banner.text, rays: g.effects.filter(e => e.type === 'ray' && fresh(e)).length });
      for (let k = 0; k < 90; k++) { g.spawnTimer = 99; g.update(1 / 60); }
    }
    g.draw();
    return out;
  });
  ok(juice.targets.length === 2 && juice.targets.every(t => t.text === 'NEW TARGET ' + t.target), `a new target shows a banner with the new target (${juice.targets.map(t => t.text).join(', ')})`);
  ok(juice.happy, 'a right catch makes the crab hop happily, with sparkles at the basket and the shell');
  ok(juice.bursts.length === 2 && juice.bursts[0].text === 'COMBO x3' && juice.bursts[1].text === 'COMBO x5' && juice.bursts.every(b => b.rays === 8),
    `combo bursts fire at x3 and x5 (${juice.bursts.map(b => b.text + ' at ' + b.combo + ' in a row').join(', ')})`);
  await page.evaluate(() => {
    const g = window.__tp.game; g.combo = 11; g.update(1 / 60);
    let f; for (let i = 0; i < 200; i++) { f = g.mode().spawn(g.r, g.target, { held: g.held }); if (g.mode().judge(f, g.target, {}).ok) break; }
    g.shells.push({ f, x: g.crab.x, y: 300, vy: 36, t: 1, phase: 0, sway: 0, sprite: 'shell-conch', state: 'fall' });
    for (let i = 0; i < 14; i++) g.update(1 / 60);
    g.draw();
  });
  await shot(page, 'chromebook-combo-burst');
  const rmJuice = await page.evaluate(() => {
    window.__tpDebug.start(1);
    const g = window.__tp.game; g.running = false; g.reduced = true; g.combo = 5;
    let f; for (let i = 0; i < 200; i++) { f = g.mode().spawn(g.r, g.target, {}); if (g.mode().judge(f, g.target, {}).ok) break; }
    g.shells.push({ f, x: g.crab.x, y: 300, vy: 36, t: 1, phase: 0, sway: 0, sprite: 'shell-conch', state: 'fall' });
    g.update(1 / 60);
    return { banner: g.effects.some(e => e.type === 'banner'), rays: g.effects.filter(e => e.type === 'ray').length };
  });
  ok(rmJuice.banner && rmJuice.rays === 0, 'reduced motion keeps the combo banner but drops the moving sparkle burst');

  // End-of-round score count-up.
  await page.evaluate(() => window.__tpDebug.start(1));
  await botPlay(page, 'perfect', 600);
  await page.waitForTimeout(1050);
  const mid = await page.evaluate(() => [document.querySelector('#score-count').textContent, document.querySelector('#review-summary dd .tp-visually-hidden').textContent]);
  await page.waitForTimeout(1800);
  const end = await page.evaluate(() => document.querySelector('#score-count').textContent);
  ok(mid[0] !== mid[1] && end === mid[1], `the score counts up on the review (${mid[0]} ... ${end}), and screen readers get the final score`);
  await page.evaluate(() => { window.__tp.settings.reducedMotion = true; window.__tpDebug.start(1); });
  await botPlay(page, 'perfect', 600);
  await page.waitForTimeout(1000);
  const rmCount = await page.evaluate(() => [document.querySelector('#score-count').textContent, document.querySelector('#review-summary dd .tp-visually-hidden').textContent]);
  ok(rmCount[0] === rmCount[1], 'reduced motion shows the final score at once');
  await page.evaluate(() => { window.__tp.settings.reducedMotion = false; });

  /* ---------- Layout checks at Chromebook size ---------- */
  await page.evaluate(() => window.__tpDebug.start(4));
  await hudStable(page, 'Chromebook');
  await page.evaluate(() => window.__tpDebug.start(1));
  await tagsReadable(page, 'Chromebook');
  ok(page.errors.length === 0, 'no page errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  await page.context().close();

  /* ---------- 5. Phone with touch ---------- */
  console.log('Phone (390x844, touch)');
  page = await open(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await shot(page, 'phone-title');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on the title screen');
  await page.tap('[data-level="1"]');
  await page.waitForTimeout(500);
  ok(await page.isVisible('#intro'), 'the level intro card shows on a phone');
  await shot(page, 'phone-intro');
  await page.tap('#intro-start');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__tp.game.running), '"Start now" starts at once');
  ok(await page.isVisible('#touchpad'), 'move buttons show on a touch screen');
  // Milestone 3: level 1 on a phone held upright never has more than 4 shells in view.
  const crowd = await page.evaluate(() => {
    const g = window.__tp.game; let most = 0;
    const saved = { x: g.crab.x, running: g.running }; g.running = false;
    // The crab stays in a corner and the round never ends, so the shells pile up as much as they can.
    for (let i = 0; i < 60 * 90; i++) { g.crab.x = 50; g.walkTo = null; g.lives = 3; g.caught = 0; g.update(1 / 60); most = Math.max(most, g.shells.length); }
    const out = { most, W: g.W };
    window.__tpDebug.start(1);
    return out;
  });
  ok(crowd.most <= 4 && crowd.most >= 3, `level 1 on an upright phone shows at most 4 shells at once (${crowd.most}, play area ${crowd.W} wide)`);
  const box = await page.locator('#play').boundingBox();
  ok(box.width >= 370 && box.height >= 300, `play area fills the phone width (${Math.round(box.width)}x${Math.round(box.height)})`);
  // (1) A single quick tap walks the crab all the way to that spot.
  await page.touchscreen.tap(box.x + box.width * 0.85, box.y + box.height * 0.8);
  await page.waitForTimeout(1300);
  const tapWant = await page.evaluate(() => Math.min(window.__tp.game.W - 50, 0.85 * window.__tp.game.W));
  const tapGot = await page.evaluate(() => window.__tp.game.crab.x);
  ok(Math.abs(tapGot - tapWant) < 1, `one quick tap walks the crab to that spot (${Math.round(tapGot)} vs ${Math.round(tapWant)})`);
  const px0 = await page.evaluate(() => window.__tp.game.crab.x);
  const cdp = await page.context().newCDPSession(page);
  const tx = box.x + box.width * 0.1, ty = box.y + box.height * 0.8;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] });
  await page.waitForTimeout(500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const px1 = await page.evaluate(() => window.__tp.game.crab.x);
  ok(px1 < px0 - 40, `holding a finger on the left moves the crab left (${Math.round(px0)} -> ${Math.round(px1)})`);
  await page.waitForTimeout(700); // let it finish walking to the finger
  const px1b = await page.evaluate(() => window.__tp.game.crab.x);
  const bb = await page.locator('[data-move=right]').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }] });
  await page.waitForTimeout(400);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const px2 = await page.evaluate(() => window.__tp.game.crab.x);
  ok(px2 > px1b + 80, `holding "Move right" walks the crab right (${Math.round(px1b)} -> ${Math.round(px2)})`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling while playing');
  await page.waitForTimeout(2500);
  await shot(page, 'phone-play-level1');
  await page.tap('#btn-pause');
  await page.waitForTimeout(150);
  await shot(page, 'phone-pause');
  ok(await page.evaluate(() => window.__tp.game.paused), 'Pause button pauses');
  await page.evaluate(() => document.querySelector('#pause-dialog').close());
  await page.evaluate(() => window.__tpDebug.start(4));
  await hudStable(page, 'Phone');
  await page.evaluate(() => window.__tpDebug.start(1));
  await tagsReadable(page, 'Phone');
  await page.evaluate(() => window.__tpDebug.start(3));
  await page.evaluate(() => { const g = window.__tp.game; g.running = false; for (let i = 0; i < 400 && !g.held; i++) { const m = g.mode(); const s = g.shells.filter(s => s.state === 'fall' && m.judge(s.f, g.target, { held: g.held }).ok).sort((a, b) => b.y - a.y)[0]; g.steer(s ? s.x : g.crab.x); g.update(1 / 60); } for (let i = 0; i < 90; i++) g.update(1 / 60); g.draw(); });
  await shot(page, 'phone-play-level3-holding');
  await page.evaluate(() => window.__tpDebug.endRound(false));
  await page.waitForTimeout(1200);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on the review');
  await shot(page, 'phone-review');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'phone-review-full.png'), fullPage: true });
  ok(page.errors.length === 0, 'no page errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  await page.context().close();

  /* ---------- 6. Phone held sideways ---------- */
  console.log('Phone landscape (844x390)');
  page = await open(browser, { width: 844, height: 390 }, { hasTouch: true, isMobile: true });
  await page.evaluate(() => window.__tpDebug.start(2));
  await page.waitForTimeout(3000);
  const lb = await page.locator('#play').boundingBox();
  ok(lb.y + lb.height <= 390 + 1, `play area fits on screen sideways (${Math.round(lb.width)}x${Math.round(lb.height)}, bottom ${Math.round(lb.y + lb.height)})`);
  await shot(page, 'phone-landscape-play-level2');
  await hudStable(page, 'Phone sideways');
  await page.evaluate(() => window.__tpDebug.start(1));
  await tagsReadable(page, 'Phone sideways');
  await page.context().close();

  /* ---------- 7. Desktop and frame timing on a slowed CPU ---------- */
  console.log('Desktop (1920x1080) and Chromebook frame timing');
  page = await open(browser, { width: 1920, height: 1080 });
  await shot(page, 'desktop-title');
  await page.evaluate(() => window.__tpDebug.start(4));
  await page.waitForTimeout(500);
  await page.evaluate(() => { const g = window.__tp.game; g.gull.timer = 0.2; });
  await page.waitForTimeout(1400);
  await shot(page, 'desktop-play-level4');
  await hudStable(page, 'Desktop');
  await page.evaluate(() => window.__tpDebug.start(1));
  await tagsReadable(page, 'Desktop');

  /* ---------- 8. Teacher guide ---------- */
  console.log('Teacher guide');
  await page.evaluate(() => window.__tpDebug.show('title'));
  await pageMeta(page, 'game page');
  await page.click('footer a[href="teacher.html"]');
  await page.waitForLoadState('load');
  await pageMeta(page, 'teacher guide');
  ok(page.url().endsWith('teacher.html'), 'the footer links to the teacher guide');
  const tText = await page.textContent('main');
  ok(['4.NF.A.1', '4.NF.A.2', '4.NF.B.3a', '4.NF.B.3b', '5.NF.A.1'].every(c => tText.includes(c)), 'it lists the grade 4 and 5 standards');
  ok(['What each level practices', 'station rotation', 'Reading the review screen'].every(c => tText.includes(c)), 'it covers levels, station rotations and the review screen');
  ok(await page.evaluate(() => [...document.images].every(i => i.complete && i.naturalWidth > 0)), 'its images load');
  await axe(page, 'teacher guide');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'desktop-teacher.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on the teacher guide at 390px');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'phone-teacher.png'), fullPage: true });
  await page.context().close();

  page = await open(browser, { width: 1366, height: 768 });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => window.__tpDebug.start(4));
  // Keep the round busy: steer at shells, and make the seagull come often.
  const perf = await page.evaluate(() => new Promise(resolve => {
    const g = window.__tp.game;
    g.stats = { frames: 0, work: 0, worst: 0 };
    const gaps = []; let last = performance.now(); const t0 = last;
    function step(now) {
      gaps.push(now - last); last = now;
      const s = g.shells.filter(s => s.state === 'fall').sort((a, b) => b.y - a.y)[0];
      g.steer(s ? s.x : null);
      if (g.gull.state === 'away') g.gull.timer = Math.min(g.gull.timer, 1);
      if (g.lives < 2) g.lives = 3;
      if (now - t0 < 6000 && !g.over) requestAnimationFrame(step);
      else {
        gaps.sort((a, b) => a - b);
        resolve({ frames: g.stats.frames, avgWork: g.stats.work / Math.max(1, g.stats.frames), worst: g.stats.worst,
          medianGap: gaps[Math.floor(gaps.length / 2)], p95Gap: gaps[Math.floor(gaps.length * 0.95)], seconds: (now - t0) / 1000 });
      }
    }
    requestAnimationFrame(step);
  }));
  const fps = perf.frames / perf.seconds;
  console.log(`  info CPU slowed 4x: ${fps.toFixed(1)} fps, game work ${perf.avgWork.toFixed(2)} ms/frame avg, ${perf.worst.toFixed(1)} ms worst, frame gap median ${perf.medianGap.toFixed(1)} ms, p95 ${perf.p95Gap.toFixed(1)} ms`);
  ok(fps >= 55, `holds about 60 fps with the CPU slowed 4x (${fps.toFixed(1)} fps)`);
  ok(perf.avgWork < 8, `each frame's game work stays well under the 16.7 ms budget (${perf.avgWork.toFixed(2)} ms)`);
  ok(page.errors.length === 0, 'no page errors');
  await page.context().close();

  await browser.close();
  console.log(`\n${passes} passed, ${failures} failed.`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
