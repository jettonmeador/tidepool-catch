/* Tidepool Catch · screens, HUD, settings, review and high scores */
(function () {
  'use strict';
  const TF = window.TPFractions, Snd = window.TPAudio, { Game, loadAssets } = window.TPGame;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');

  /* ---------- Storage (this device only) ---------- */
  const KEY_SETTINGS = 'tidepool-catch:settings:v1';
  const KEY_SCORES = 'tidepool-catch:scores:v1';
  function read(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settings = Object.assign({ music: false, sound: true, speed: 'regular', reducedMotion: prefersReduced }, read(KEY_SETTINGS, {}));
  function saveSettings() { write(KEY_SETTINGS, settings); }

  function scores() { return read(KEY_SCORES, {}); }
  function topFor(levelId) { return (scores()[levelId] || []).slice(0, 5); }
  function qualifies(levelId, score) {
    if (score <= 0) return false;
    const list = topFor(levelId);
    return list.length < 5 || score > list[list.length - 1].score;
  }
  function addScore(levelId, entry) {
    const all = scores();
    const list = (all[levelId] || []).concat([entry]).sort((a, b) => b.score - a.score).slice(0, 5);
    all[levelId] = list;
    write(KEY_SCORES, all);
    return list.indexOf(entry);
  }

  /* ---------- Fractions in the DOM ---------- */
  function fracHTML(f, cls) {
    return '<span class="tp-frac ' + (cls || '') + '" role="img" aria-label="' + TF.words(f) + '"><span class="tp-frac__n">' + f.n + '</span><span class="tp-frac__d">' + f.d + '</span></span>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

  /* ---------- Announcements ---------- */
  let liveTimer = null;
  function announce(msg, urgent) {
    const el = urgent ? $('#live-urgent') : $('#live');
    el.textContent = '';
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { el.textContent = msg; }, 60);
  }

  /* ---------- Screens ---------- */
  let current = 'title';
  function show(name, opts) {
    if (name === 'how') { show('title'); const how = $('#how'); how.scrollIntoView({ block: 'start' }); how.focus({ preventScroll: true }); return; }
    if (current === 'game' && name !== 'game') endGame();
    current = name;
    $$('.tp-screen').forEach(s => { s.hidden = s.id !== 'screen-' + name; });
    document.body.classList.toggle('is-playing', name === 'game');
    const navFor = name === 'scores' ? 'scores' : 'title';
    $$('.tl-nav__link').forEach(a => {
      if (a.dataset.go === navFor) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (name === 'title') renderLevels();
    if (name === 'scores') renderScores();
    if (!(opts && opts.noFocus)) {
      const h = document.querySelector('#screen-' + name + ' h1');
      if (h) h.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-go]');
    if (!go) return;
    e.preventDefault();
    Snd.sfx.click();
    show(go.dataset.go);
  });

  /* ---------- Level cards ---------- */
  const LEVEL_ICONS = {
    1: '<path d="M5 9h14M5 15h14"/>',
    2: '<path d="M8 6l8 6-8 6"/>',
    3: '<path d="M12 5v14M5 12h14"/>',
    4: '<path d="M3 14c3-4 6-4 9 0s6 4 9 0M7 7l5 3 5-3"/>'
  };
  function renderLevels() {
    const ul = $('#level-list');
    ul.innerHTML = TF.LEVELS.map(l => {
      const best = topFor(l.id)[0];
      return '<li class="tl-card tp-level">' +
        '<span class="tl-label">Level ' + l.id + ' · ' + esc(l.short) + '</span>' +
        '<h3 class="tl-card__title">' + esc(l.name) + '</h3>' +
        '<p class="tl-card__body">' + esc(l.blurb) + '</p>' +
        '<div class="tl-card__meta"><span>' + (best ? 'Best: ' + best.score.toLocaleString() + ' by ' + esc(best.name) : 'No high score yet') + '</span>' +
        '<button class="tl-btn tl-btn--primary" type="button" data-level="' + l.id + '">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + LEVEL_ICONS[l.id] + '</svg>' +
        'Play level ' + l.id + '</button></div></li>';
    }).join('');
  }
  $('#level-list').addEventListener('click', e => {
    const b = e.target.closest('[data-level]');
    if (b) { Snd.ensure(); Snd.sfx.click(); startGame(+b.dataset.level); }
  });

  /* ---------- Settings (title card and pause dialog share one template) ---------- */
  let settingsId = 0;
  function mountSettings() {
    const tpl = $('#settings-template');
    $$('[data-settings]').forEach(host => {
      host.appendChild(tpl.content.cloneNode(true));
      const id = ++settingsId;
      host.querySelectorAll('input[type=radio]').forEach(r => { r.name = 'speed-' + id; });
    });
    syncSettings();
    document.addEventListener('change', e => {
      const input = e.target.closest('[data-setting]');
      if (!input) return;
      const key = input.dataset.setting;
      settings[key] = input.type === 'checkbox' ? input.checked : input.value;
      saveSettings();
      applySettings();
      syncSettings();
      if (key === 'sound' && settings.sound) Snd.sfx.click();
    });
  }
  function syncSettings() {
    $$('[data-setting]').forEach(input => {
      const v = settings[input.dataset.setting];
      if (input.type === 'checkbox') input.checked = !!v; else input.checked = input.value === v;
    });
    $$('[data-state-for]').forEach(el => { el.textContent = settings[el.dataset.stateFor] ? 'On' : 'Off'; });
  }
  function applySettings() {
    Snd.setSound(settings.sound);
    Snd.setMusic(settings.music);
    document.documentElement.classList.toggle('tp-reduced', !!settings.reducedMotion);
    if (game) {
      game.reduced = !!settings.reducedMotion;
      // Speed applies at once. A round that used practice speed at any point is saved as practice.
      game.practice = settings.speed === 'practice';
      if (game.practice) game.usedPractice = true;
    }
  }

  /* ---------- Game ---------- */
  let assets = null, game = null, lastLevel = 1, lastResult = null;
  const canvas = $('#play');

  function stageMaxHeight() {
    // Fit the play area between the HUD and the bottom of the window.
    const stage = $('#stage');
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const below = $('#controls-hint').offsetHeight + $('#touchpad').offsetHeight + 20;
    return Math.max(220, window.innerHeight - (top - window.scrollY) - below - 8);
  }

  function startGame(levelId, opts) {
    lastLevel = levelId;
    show('game');
    if (game) game.stop();
    const level = TF.LEVELS.find(l => l.id === levelId);
    $('#game-h').textContent = 'Playing level ' + level.id + ': ' + level.name;
    $('#hud-progress').setAttribute('aria-valuemax', level.goal);
    game = new Game(canvas, assets, {
      levelId,
      practice: settings.speed === 'practice',
      reducedMotion: settings.reducedMotion,
      seed: params.has('seed') ? +params.get('seed') : undefined,
      maxHeight: stageMaxHeight,
      maxWidth: () => $('#screen-game').clientWidth,
      callbacks: { hud: updateHud, announce: m => announce(m), miss: onMiss, end: onEnd }
    });
    if (DEBUG) window.__tp = { game, settings };
    Snd.ensure();
    window.scrollTo(0, 0);
    if (opts && opts.skipIntro) beginPlay();
    else showIntro(level);
  }

  /* ---------- Level intro card: a short "get ready" before the shells fall ---------- */
  let introTimer = null;
  const intro = $('#intro');
  function showIntro(level) {
    game.draw();
    $('#intro-kicker').textContent = 'Level ' + level.id + ' · ' + level.short;
    $('#intro-title').textContent = level.name;
    $('#intro-rule').textContent = game.ruleText() + '.';
    $('#intro-example').textContent = TF.example(game.modeId(), game.target);
    $('#intro-goal').textContent = level.id === 3 ? 'Make ' + level.goal / 2 + ' pairs (' + level.goal + ' shells) to finish the round.'
      : 'Catch ' + level.goal + ' shells to finish the round.' + (level.gull ? ' The rule changes as you go, and a seagull steals shells.' : '');
    intro.hidden = false;
    intro.classList.remove('is-leaving');
    Snd.sfx.intro();
    announce('Level ' + level.id + ', ' + level.name + '. ' + game.ruleText() + '. Starting in a moment.');
    $('#intro-start').focus({ preventScroll: true });
    clearTimeout(introTimer);
    introTimer = setTimeout(beginPlay, INTRO_MS);
  }
  const INTRO_MS = 6000; // long enough for a grade 4 reader; Start now skips it
  function introShowing() { return !intro.hidden; }
  function beginPlay() {
    clearTimeout(introTimer);
    if (!game || game.running || game.over) return;
    intro.hidden = true;
    Snd.startMusic();
    game.start();
    canvas.focus({ preventScroll: true });
  }
  $('#intro-start').addEventListener('click', () => { Snd.ensure(); beginPlay(); });

  function endGame() {
    clearTimeout(introTimer);
    intro.hidden = true;
    if (game) { game.stop(); }
    Snd.stopMusic();
    const d = $('#pause-dialog'); if (d.open) d.close('silent');
  }

  let lastLives = 3;
  function updateHud(h) {
    $('#hud-target').innerHTML = '<span class="tp-frac__n">' + h.target.n + '</span><span class="tp-frac__d">' + h.target.d + '</span>';
    $('#hud-rule').textContent = h.rule;
    $('#hud-score').textContent = h.score.toLocaleString();
    $('#hud-combo').textContent = 'x' + h.mult;
    const lives = $('#hud-lives');
    if (lives.childElementCount !== 3) lives.innerHTML = '<img class="tp-pixel" src="assets/sprites/bubble.png" alt="" width="30" height="30">'.repeat(3);
    Array.from(lives.children).forEach((img, i) => img.classList.toggle('is-lost', i >= h.lives));
    $('#hud-lives-text').textContent = h.lives + ' of 3';
    $('#hud-progress-text').textContent = 'Shells ' + h.caught + ' of ' + h.goal;
    $('#hud-progress').setAttribute('aria-valuenow', h.caught);
    $('#hud-progress-bar').style.width = Math.round(h.caught / h.goal * 100) + '%';
    $('#hud').dataset.mode = h.mode;
    if (h.targetChanged) {
      const t = $('#hud-target');
      t.classList.remove('is-new'); void t.offsetWidth; t.classList.add('is-new');
    }
    if (h.lives < lastLives) announce('Lives left: ' + h.lives + ' of 3.', true);
    lastLives = h.lives;
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }
  function onMiss(miss, why) {
    toast('Not quite: ' + why + '.');
    announce('Not quite. ' + why + '.');
  }

  function onEnd(result) {
    lastResult = result;
    Snd.stopMusic();
    setTimeout(() => showReview(result), settings.reducedMotion ? 200 : 900);
  }

  /* ---------- Pause ---------- */
  const dialog = $('#pause-dialog');
  function pauseGame(reason) {
    if (introShowing()) { clearTimeout(introTimer); return; } // wait on the intro card until they press Start
    if (!game || current !== 'game' || dialog.open) return;
    if (!game.pause()) return;
    Snd.stopMusic();
    Snd.sfx.pause();
    $('#pause-rule').textContent = 'Your target: ' + game.ruleText() + '.' + (reason === 'blur' ? ' We paused because the game lost focus.' : '');
    dialog.showModal();
  }
  function resumeGame() {
    if (!game) return;
    Snd.sfx.resume();
    Snd.startMusic();
    game.resume();
    canvas.focus({ preventScroll: true });
  }
  dialog.addEventListener('close', () => {
    const v = dialog.returnValue;
    dialog.returnValue = '';
    if (v === 'silent') return;
    if (v === 'restart') startGame(lastLevel);
    else if (v === 'quit') show('title');
    else resumeGame(); // Resume button or Escape
  });
  $('#btn-pause').addEventListener('click', () => pauseGame('button'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame('blur'); });
  window.addEventListener('blur', () => pauseGame('blur'));

  /* ---------- Keyboard ---------- */
  const LEFT = new Set(['ArrowLeft', 'a', 'A']), RIGHT = new Set(['ArrowRight', 'd', 'D']);
  document.addEventListener('keydown', e => {
    // P works both ways: it pauses, and in the pause dialog it resumes.
    if (dialog.open && (e.key === 'p' || e.key === 'P') && !e.repeat) { e.preventDefault(); dialog.close('resume'); return; }
    if (current !== 'game' || !game || dialog.open) return;
    if (introShowing()) {
      if (LEFT.has(e.key) || RIGHT.has(e.key)) beginPlay(); // an arrow key starts at once and takes the step
      else return;
    }
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { e.preventDefault(); pauseGame('key'); return; }
    if (e.target.closest && e.target.closest('button, a, input') && (e.key === 'Enter' || e.key === ' ')) return;
    const dir = LEFT.has(e.key) ? 'left' : RIGHT.has(e.key) ? 'right' : null;
    if (!dir) return;
    e.preventDefault();
    if (!e.repeat) game.keyDown(dir); // auto-repeat must not add extra steps
  });
  document.addEventListener('keyup', e => {
    if (!game) return;
    if (LEFT.has(e.key)) game.keyUp('left');
    if (RIGHT.has(e.key)) game.keyUp('right');
  });

  /* ---------- Touch and mouse: drag or tap to move ---------- */
  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    if (!game) return;
    if (introShowing()) beginPlay();
    dragging = true;
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    game.pointerTo(e.clientX);
    Snd.ensure();
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => { if (dragging && game) game.pointerTo(e.clientX); });
  const up = () => { dragging = false; }; // the crab finishes walking to the spot
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.tabIndex = 0;

  /* On-screen move buttons for touch screens: hold to move. */
  $$('[data-move]').forEach(btn => {
    const dir = btn.dataset.move;
    const on = e => { if (!game) return; if (introShowing()) beginPlay(); game.setKey(dir, true); Snd.ensure(); e.preventDefault(); };
    const off = () => { if (game) game.setKey(dir, false); };
    btn.addEventListener('pointerdown', on);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => btn.addEventListener(t, off));
    btn.addEventListener('contextmenu', e => e.preventDefault());
  });

  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { if (game && current === 'game') game.resize(); });
  });

  /* ---------- Review ---------- */
  function showReview(r) {
    const level = TF.LEVELS.find(l => l.id === r.levelId);
    show('review');
    $('#review-kicker').textContent = 'Level ' + level.id + ' · ' + level.name + (r.practice ? ' · Practice speed' : '');
    $('#review-h').textContent = r.won ? 'Round complete' : 'Out of bubbles';
    $('#review-lead').textContent = r.won
      ? 'You caught all ' + r.goal + ' shells' + (r.misses.length ? ', and the misses below are worth a second look.' : ' without a single wrong catch. That careful checking paid off.')
      : 'You caught ' + r.caught + ' of ' + r.goal + ' shells. Each miss below shows what the fractions look like, so the next round goes further.';
    $('#review-summary').innerHTML =
      '<div><dt>Score</dt><dd><span class="tp-visually-hidden">' + r.score.toLocaleString() + '</span><span aria-hidden="true" id="score-count">' + (settings.reducedMotion ? r.score.toLocaleString() : '0') + '</span></dd></div>' +
      '<div><dt>Shells caught</dt><dd>' + r.caught + ' of ' + r.goal + '</dd></div>' +
      '<div><dt>Best combo</dt><dd>' + (r.bestCombo ? r.bestCombo + ' in a row' : 'None yet') + '</dd></div>' +
      '<div><dt>Misses</dt><dd>' + r.misses.length + '</dd></div>';

    countUp($('#score-count'), r.score);
    const list = $('#miss-list');
    list.innerHTML = r.misses.map(m => '<li class="tl-card tp-miss">' + missFigure(m) + '<p class="tp-miss__why">' + esc(TF.explain(m)) + '</p></li>').join('');
    $('#misses-empty').hidden = r.misses.length > 0;

    const next = $('#btn-next');
    next.hidden = !(r.won && r.levelId < 4);

    const form = $('#name-form');
    form.hidden = !qualifies(r.levelId, r.score);
    $('#name-input').value = settings.lastName || '';
    $('#name-error').hidden = true;
    $('#name-field').classList.remove('tl-field--error');
    announce((r.won ? 'Round complete. ' : 'Out of bubbles. ') + 'Score ' + r.score + '. ' + r.misses.length + ' misses to review.' + (form.hidden ? '' : ' New high score: enter your 3 letters.'));
  }

  /* End-of-round score count-up (about 1.2 s). Reduced motion shows the final score at once.
     Screen readers get the final number from a hidden copy, never the moving one. */
  let countRaf = 0;
  function countUp(el, to) {
    cancelAnimationFrame(countRaf);
    if (settings.reducedMotion || to <= 0) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now(), dur = Math.min(1600, 600 + to / 10);
    let lastTick = 0;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * eased).toLocaleString();
      if (now - lastTick > 70 && p < 1) { Snd.sfx.count(); lastTick = now; }
      if (p < 1) countRaf = requestAnimationFrame(step);
      else el.closest('dd').classList.add('is-done');
    };
    countRaf = requestAnimationFrame(step);
  }

  /* Fraction bar pictures for the review. Text labels carry the meaning;
     the bars show it. Parts are drawn as cells so the size of each part is visible. */
  function bar(f, label, opts) {
    const o = opts || {};
    const W = 300, H = 28, x0 = 0;
    // A sum past 1 whole is drawn on 2 wholes side by side, at the same scale as its target.
    const wholes = o.wholes || 1;
    const cell = W / (f.d * wholes);
    let cells = '';
    for (let i = 0; i < f.d * wholes; i++) {
      let cls = 'tp-bar__empty';
      if (o.split != null) cls = i < o.split ? 'tp-bar__fill' : (i < f.n ? 'tp-bar__fill2' : 'tp-bar__empty');
      else if (i < f.n) cls = 'tp-bar__fill';
      cells += '<rect class="' + cls + '" x="' + (x0 + i * cell).toFixed(2) + '" y="0" width="' + cell.toFixed(2) + '" height="' + H + '"/>';
    }
    if (wholes > 1) cells += '<rect class="tp-bar__whole" x="' + (W / 2 - 1).toFixed(2) + '" y="-1" width="2" height="' + (H + 2) + '"/>';
    return '<div class="tp-bar"><span class="tp-bar__label">' + label + '</span>' +
      '<svg class="tp-bar__svg" viewBox="-1 -1 ' + (W + 2) + ' ' + (H + 2) + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + cells + '</svg></div>';
  }
  function missFigure(m) {
    const t = m.target, s = m.shell;
    let rows = '', caption = '';
    if (m.mode === 'add') {
      if (m.held && m.reason === 'sumWrong') {
        const sum = TF.F(m.held.n + s.n, t.d);
        const over = sum.n > sum.d;
        const wholes = over ? 2 : 1;
        rows += bar(t, 'Target ' + fracHTML(t), { wholes });
        rows += bar(sum, 'You made ' + fracHTML(m.held) + ' + ' + fracHTML(s) + ' = ' + fracHTML(sum), { split: m.held.n, wholes });
        caption = 'Add up to the target, with ' + TF.str(m.held) + ' in the basket';
      } else {
        rows += bar(t, 'Target ' + fracHTML(t));
        rows += bar(s, 'You caught ' + fracHTML(s));
        caption = 'Add up to the target' + (m.held ? ', with ' + TF.str(m.held) + ' in the basket' : '');
      }
    } else {
      rows += bar(t, (m.mode === 'compare' ? 'Target (catch greater) ' : 'Target ') + fracHTML(t));
      rows += bar(s, 'You caught ' + fracHTML(s));
      caption = m.mode === 'compare' ? 'Greater than the target' : 'Equal to the target';
    }
    return '<figure class="tp-miss__fig"><figcaption class="tl-label">' + caption + '</figcaption>' + rows + '</figure>';
  }

  $('#btn-again').addEventListener('click', () => { Snd.sfx.click(); startGame(lastLevel); });
  $('#btn-next').addEventListener('click', () => { Snd.sfx.click(); startGame(Math.min(4, lastLevel + 1)); });

  /* ---------- Name entry ---------- */
  // Scores show on a shared class device, so a few rude 3-letter words are turned away.
  const BLOCKED_NAMES = ['ASS', 'CUM', 'DIK', 'DIC', 'FAG', 'FUC', 'FUK', 'FCK', 'FKU', 'KKK', 'NIG', 'NGR', 'SEX', 'TIT', 'WTF', 'XXX', 'JIZ', 'KYS', 'HOE', 'PNS', 'VAG', 'COK', 'KOK', 'SUK', 'NAZ'];
  const nameInput = $('#name-input');
  nameInput.addEventListener('input', () => {
    const clean = nameInput.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (clean !== nameInput.value) nameInput.value = clean;
  });
  $('#name-form').addEventListener('submit', e => {
    e.preventDefault();
    const name = nameInput.value.toUpperCase();
    const blocked = BLOCKED_NAMES.includes(name);
    if (!/^[A-Z]{3}$/.test(name) || blocked) {
      $('#name-error').textContent = blocked ? 'Those letters can\u2019t go on the board. Try different ones.' : 'Enter 3 letters, like ABC.';
      $('#name-error').hidden = false;
      $('#name-field').classList.add('tl-field--error');
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.focus();
      return;
    }
    nameInput.removeAttribute('aria-invalid');
    settings.lastName = name; saveSettings();
    const r = lastResult;
    const rank = addScore(r.levelId, { name, score: r.score, practice: r.practice, date: new Date().toISOString().slice(0, 10) });
    $('#name-form').hidden = true;
    show('scores');
    announce('Saved. ' + name + ' is number ' + (rank + 1) + ' on level ' + r.levelId + '.');
    const row = document.querySelector('[data-row="' + r.levelId + '-' + rank + '"]');
    if (row) row.classList.add('is-new');
  });
  $('#name-skip').addEventListener('click', () => { $('#name-form').hidden = true; $('#misses-h').setAttribute('tabindex', '-1'); $('#misses-h').focus(); });

  /* ---------- High scores ---------- */
  function renderScores() {
    $('#score-grid').innerHTML = TF.LEVELS.map(l => {
      const list = topFor(l.id);
      const rows = list.length ? list.map((s, i) =>
        '<tr data-row="' + l.id + '-' + i + '"><td>' + (i + 1) + '</td><td class="tp-initials">' + esc(s.name) + '</td><td class="tp-num">' + s.score.toLocaleString() + '</td><td>' + (s.practice ? '<span class="tl-tag">Practice</span>' : 'Regular') + '</td></tr>').join('')
        : '<tr><td colspan="4" class="tp-empty">No scores yet. Play level ' + l.id + ' to set one.</td></tr>';
      return '<section class="tl-card tp-score-card" aria-labelledby="sc-' + l.id + '"><span class="tl-label">Level ' + l.id + '</span>' +
        '<h2 class="tl-card__title" id="sc-' + l.id + '">' + esc(l.name) + '</h2>' +
        '<table class="tp-table"><caption class="tp-visually-hidden">Top scores for level ' + l.id + '</caption>' +
        '<thead><tr><th scope="col">Rank</th><th scope="col">Name</th><th scope="col">Score</th><th scope="col">Speed</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
    }).join('');
  }
  $('#btn-clear-scores').addEventListener('click', () => {
    if (!window.confirm('Clear every high score saved on this device? This can\u2019t be undone.')) return;
    write(KEY_SCORES, {});
    renderScores();
    announce('All high scores on this device are cleared.');
  });

  /* ---------- Boot ---------- */
  mountSettings();
  applySettings();
  renderLevels();
  $$('.tp-level button').forEach(b => { b.disabled = true; });
  loadAssets('assets/').then(a => {
    assets = a;
    $$('.tp-level button').forEach(b => { b.disabled = false; });
    document.body.dataset.ready = 'true';
    if (DEBUG) window.__tpReady = true;
    if (params.has('level')) startGame(+params.get('level'));
  }).catch(err => {
    const p = document.createElement('p');
    p.className = 'tl-callout tl-callout--caution';
    p.innerHTML = '<span class="tl-callout__title">Error</span>We couldn\u2019t load the game pictures. Check your connection and reload the page.';
    $('#level-list').before(p);
    console.error(err);
  });

  if (DEBUG) {
    window.__tpDebug = {
      start: (l, withIntro) => startGame(l, { skipIntro: !withIntro }), show, pause: pauseGame, settings, scores, beginPlay,
      endRound(won) {
        if (!game) return;
        // Add sample misses of every kind so the review can be checked.
        const F = TF.F;
        game.misses.push(
          { mode: 'equivalent', shell: F(3, 8), target: F(1, 2), held: null, reason: 'notEqual' },
          { mode: 'compare', shell: F(3, 8), target: F(3, 5), held: null, reason: 'less' },
          { mode: 'add', shell: F(4, 8), target: F(5, 8), held: F(2, 8), reason: 'sumWrong' },
          { mode: 'add', shell: F(3, 4), target: F(5, 8), held: F(2, 8), reason: 'diffDenom' },
          { mode: 'add', shell: F(5, 8), target: F(7, 8), held: F(6, 8), reason: 'sumWrong' });
        game.score += 4321; game.caught = won ? game.level.goal : game.caught;
        game.finish(!!won);
      }
    };
  }
})();
