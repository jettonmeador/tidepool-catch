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
      const want = falling.filter(s => m.judge(s.f, g.target, { held: g.held }).ok === (mode === 'perfect'));
      const avoid = falling.filter(s => m.judge(s.f, g.target, { held: g.held }).ok !== (mode === 'perfect'));
      want.sort((a, b) => b.y - a.y);
      let x = want.length ? want[0].x : g.crab.x;
      if (mode === 'perfect') {
        // Step aside if a wrong shell is about to land on the crab.
        const danger = avoid.find(s => s.y > 230 && Math.abs(s.x - g.crab.x) < 60 && !(want[0] && Math.abs(want[0].x - s.x) > 120 && want[0].y > s.y));
        if (danger && !(want[0] && want[0].y > danger.y)) x = danger.x > g.W / 2 ? danger.x - 110 : danger.x + 110;
      }
      g.pointerX = x;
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
  ok(await page.evaluate(() => document.activeElement.id === 'game-h'), 'focus moves to the game heading');
  const x0 = await page.evaluate(() => window.__tp.game.crab.x);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(200);
  const x1 = await page.evaluate(() => window.__tp.game.crab.x);
  ok(x1 > x0 + 40, `ArrowRight moves the crab (${Math.round(x0)} -> ${Math.round(x1)})`);
  await page.keyboard.down('a'); await page.waitForTimeout(300); await page.keyboard.up('a');
  ok(await page.evaluate(() => window.__tp.game.crab.x) < x1 - 30, 'A moves the crab left');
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
  ok(!(await page.isVisible('#name-form')), 'no high score form for a score of 0');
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
  ok(await page.$$eval('#miss-list li', l => l.length) === 4, 'review lists sample misses of all kinds');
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
    return { shake: g.shake, flash: g.flash, reduced: g.reduced, practiceSpeed: sp, lives: g.lives };
  });
  ok(rm.reduced && rm.shake === 0 && rm.flash === 0 && rm.lives === 2, 'reduced motion: a wrong catch has no screen shake or flash');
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
    return { shake: g.shake, speed: g.speed() };
  });
  ok(fx.shake > 0 && fx.speed === 1, 'regular motion and speed come back when switched off');
  ok(page.errors.length === 0, 'no page errors' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
  await page.context().close();

  /* ---------- 5. Phone with touch ---------- */
  console.log('Phone (390x844, touch)');
  page = await open(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await shot(page, 'phone-title');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on the title screen');
  await page.tap('[data-level="1"]');
  await page.waitForTimeout(300);
  ok(await page.isVisible('#touchpad'), 'move buttons show on a touch screen');
  const box = await page.locator('#play').boundingBox();
  ok(box.width >= 370 && box.height >= 300, `play area fills the phone width (${Math.round(box.width)}x${Math.round(box.height)})`);
  const px0 = await page.evaluate(() => window.__tp.game.crab.x);
  await page.touchscreen.tap(box.x + box.width * 0.1, box.y + box.height * 0.8);
  const cdp = await page.context().newCDPSession(page);
  const tx = box.x + box.width * 0.1, ty = box.y + box.height * 0.8;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] });
  await page.waitForTimeout(500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const px1 = await page.evaluate(() => window.__tp.game.crab.x);
  ok(px1 < px0 - 40, `holding a finger on the left moves the crab left (${Math.round(px0)} -> ${Math.round(px1)})`);
  const bb = await page.locator('[data-move=right]').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }] });
  await page.waitForTimeout(400);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const px2 = await page.evaluate(() => window.__tp.game.crab.x);
  ok(px2 > px1 + 40, `holding "Move right" moves the crab right (${Math.round(px1)} -> ${Math.round(px2)})`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling while playing');
  await page.waitForTimeout(2500);
  await shot(page, 'phone-play-level1');
  await page.tap('#btn-pause');
  await page.waitForTimeout(150);
  await shot(page, 'phone-pause');
  ok(await page.evaluate(() => window.__tp.game.paused), 'Pause button pauses');
  await page.evaluate(() => document.querySelector('#pause-dialog').close());
  await page.evaluate(() => window.__tpDebug.start(3));
  await page.evaluate(() => { const g = window.__tp.game; g.running = false; for (let i = 0; i < 400 && !g.held; i++) { const m = g.mode(); const s = g.shells.filter(s => s.state === 'fall' && m.judge(s.f, g.target, { held: g.held }).ok).sort((a, b) => b.y - a.y)[0]; g.pointerX = s ? s.x : g.crab.x; g.update(1 / 60); } for (let i = 0; i < 90; i++) g.update(1 / 60); g.draw(); });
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
      g.pointerX = s ? s.x : null;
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
