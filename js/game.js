/* Tidepool Catch · game engine
   Canvas play area in pixel-art style. The menus, HUD, pause, review and
   scores are DOM (see ui.js). This file knows nothing about the DOM
   outside the canvas: it reports to ui.js through callbacks. */
(function (root) {
  'use strict';
  const TF = root.TPFractions, Font = root.TPFont, Snd = root.TPAudio;

  const LOGICAL_H = 360;
  const MIN_W = 400, MAX_W = 640;
  const NARROW_W = 440;     // play areas this narrow or narrower are phones held upright
  const SPR = 2;            // logical units per sprite pixel
  const FEET_Y = 340;       // where the crab stands
  const WATER_Y = 122;      // shells appear just under the surface
  const LAND_Y = FEET_Y - 20;
  const SINK_TIME = 0.6;    // a missed shell is gone this many seconds after it lands
  const TAG_FADE = 0.15;    // its tag is gone after this many
  const SHELLS = ['shell-conch', 'shell-scallop', 'shell-snail', 'shell-spire'];
  // Where the tag sits on each shell (logical units from the sprite center), so it covers the shell's body.
  const TAG_OFFSET = { 'shell-conch': [-4, 6], 'shell-scallop': [0, 4], 'shell-snail': [0, 4], 'shell-spire': [-6, 8] };
  const TAG_UNITS = { w: 19, h: 21 }; // tag size in font pixels, the same for every fraction
  const STEP = 44;          // one tap of an arrow key moves this far (about half the crab)
  const HOLD_DELAY = 0.14;  // seconds before a held key switches from a step to smooth walking
  const BASKET_X = 37;      // sprite columns from here right are the basket
  const WARMUP_CATCHES = 3, WARMUP_SECONDS = 14;
  const TEXT_Y = FEET_Y - 34 * SPR - 22; // catch and miss words float just over the crab's head

  /* ---------- Assets ---------- */
  const SPRITE_NAMES = ['crab-walk-1', 'crab-walk-2', 'crab-walk-3', 'crab-jump', 'shell-conch', 'shell-scallop', 'shell-snail', 'shell-spire',
    'starfish', 'bubble', 'seagull-1', 'seagull-2', 'sparkle-1', 'sparkle-2', 'sparkle-3'];
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load ' + src));
      img.src = src;
    });
  }
  function loadAssets(base) {
    const jobs = SPRITE_NAMES.map(n => loadImage(base + 'sprites/' + n + '.png').then(img => [n, img]));
    jobs.push(loadImage(base + 'background.png').then(img => ['background', img]));
    return Promise.all(jobs).then(pairs => {
      const a = Object.fromEntries(pairs);
      ['crab-walk-1', 'crab-walk-2', 'crab-walk-3'].forEach(n => {
        const [body, basket] = splitBasket(a[n]);
        a[n + '-body'] = body; a[n + '-basket'] = basket;
      });
      return a;
    });
  }
  /* Cut the basket off the crab sprite so it can shake on its own. */
  function splitBasket(img) {
    const make = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; return c; };
    const body = make(), basket = make();
    const b = body.getContext('2d'); b.drawImage(img, 0, 0); b.clearRect(BASKET_X, 11, img.width - BASKET_X, img.height - 11);
    const k = basket.getContext('2d'); k.drawImage(img, BASKET_X, 11, img.width - BASKET_X, img.height - 11, BASKET_X, 11, img.width - BASKET_X, img.height - 11);
    return [body, basket];
  }

  /* Colors for the canvas come from the brand tokens, read once. */
  function tokenColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = name => cs.getPropertyValue(name).trim();
    return { ink: v('--tl-color-ink'), paper: v('--tl-color-paper'), teal: v('--tl-color-teal'), gold: v('--tl-color-gold'), error: v('--tl-color-error'), surface: v('--tl-color-surface') };
  }

  function Game(canvas, assets, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assets = assets;
    this.opts = opts;
    this.cb = opts.callbacks || {};
    this.colors = tokenColors();
    this.level = TF.LEVELS.find(l => l.id === opts.levelId);
    this.r = TF.rng(opts.seed != null ? opts.seed : (Date.now() ^ (Math.random() * 1e9)));
    this.practice = !!opts.practice;
    this.usedPractice = this.practice;
    this.reduced = !!opts.reducedMotion;
    this.plateCache = new Map();
    this.keys = { left: false, right: false };
    this.keyDownAt = { left: 0, right: 0 };
    this.walkTo = null; this.walkMax = 330;
    this.running = false; this.paused = false; this.over = false;
    this.stats = { frames: 0, work: 0, worst: 0 };
    this.reset();
    this.resize();
    this._loop = this.loop.bind(this);
  }

  Game.prototype.reset = function () {
    this.W = this.W || MAX_W;
    this.time = 0;
    this.score = 0; this.combo = 0; this.bestCombo = 0; this.lives = 3;
    this.caught = 0; this.misses = []; this.catches = 0; this.stolen = 0;
    this.shells = []; this.effects = []; this.starfish = null;
    this.crab = { x: this.W / 2, vx: 0, facing: 1, anim: 0, hop: 0, hurt: 0, happy: 0 };
    this.modeIndex = 0; this.target = null; this.held = null; this.targetCount = 0;
    this.spawnTimer = 0.2; this.sinceGood = 0; this.spawned = 0;
    this.starTimer = 18 + this.r() * 8;
    this.gull = { state: 'away', timer: 9, x: -60, y: 50, vx: 0, vy: 0, dir: 1, prey: null, flap: 0 };
    this.flash = 0;
    this.newTarget(true);
  };

  /* ---------- Rules and targets ---------- */
  Game.prototype.modeId = function () { return this.level.modes[this.modeIndex % this.level.modes.length]; };
  Game.prototype.mode = function () { return TF.MODES[this.modeId()]; };
  Game.prototype.newTarget = function (first) {
    if (!first && this.level.modes.length > 1) this.modeIndex++;
    const prev = this.target && this.prevMode === this.modeId() ? this.target : null;
    this.target = this.mode().makeTarget(this.r, prev);
    this.prevMode = this.modeId();
    this.held = null;
    this.targetCount = 0;
    // Shells from the old target wash away so nothing on screen follows an old rule.
    for (const s of this.shells) if (s.state === 'fall') { s.state = 'wash'; s.t = 0; this.addWave(s.x, s.y + 20); }
    this.spawnTimer = Math.min(this.spawnTimer, 0.4);
    if (!first) { Snd.sfx.target(); this.announceTarget(); }
    this.emitHud(true);
  };
  /* A short banner when the target or rule changes, so nobody keeps catching for the old one.
     Adding rounds skip it on level 3: the sum flashes up at every pair instead. */
  Game.prototype.announceTarget = function () {
    const t = TF.str(this.target), id = this.modeId();
    let text;
    if (this.level.modes.length > 1) text = id === 'equivalent' ? 'EQUAL TO ' + t : id === 'compare' ? 'GREATER THAN ' + t : 'ADD 2 TO ' + t;
    else if (id !== 'add') text = 'NEW TARGET ' + t;
    if (!text) return;
    this.effects = this.effects.filter(e => e.type !== 'banner');
    this.effects.push({ type: 'banner', text, t: 0, life: 1.8 });
  };
  Game.prototype.ruleText = function () { return this.mode().rule(this.target, { held: this.held }); };

  Game.prototype.emitHud = function (targetChanged) {
    if (!this.cb.hud) return;
    this.cb.hud({
      score: this.score, combo: this.combo, mult: this.multiplier(), lives: this.lives,
      caught: this.caught, goal: this.level.goal, target: this.target, held: this.held,
      mode: this.modeId(), rule: this.ruleText(), targetChanged: !!targetChanged
    });
  };
  Game.prototype.multiplier = function () { return Math.min(5, 1 + Math.floor(this.combo / 3)); };

  /* The first seconds of a round: shells come more often and more of them match,
     but they fall no faster, so the start is lively without being harder. */
  Game.prototype.warmingUp = function () { return this.caught < WARMUP_CATCHES && this.time < WARMUP_SECONDS; };

  /* How many shells can be in view at once. A phone held upright has the narrowest
     play area (W is at its minimum), so it gets fewer: 4 on level 1, 5 on the rest. */
  Game.prototype.maxShells = function () {
    if (this.W > NARROW_W) return 6;
    return this.level.id === 1 ? 4 : 5;
  };

  /* Speed ramps gently with progress. Practice is slower and ramps half as fast. */
  Game.prototype.speed = function () {
    const ramp = Math.min(0.9, this.caught * (this.practice ? 0.018 : 0.04));
    return (this.practice ? 0.6 : 1) * (1 + ramp);
  };

  /* ---------- Sizing ---------- */
  Game.prototype.resize = function () {
    const box = this.canvas.parentElement.getBoundingClientRect();
    // The stage shrinks to fit the canvas, so the width to fill comes from the screen around it.
    const availW = Math.max(200, this.opts.maxWidth ? this.opts.maxWidth() : box.width);
    const availH = Math.max(200, this.opts.maxHeight ? this.opts.maxHeight() : box.height);
    const W = Math.round(Math.max(MIN_W, Math.min(MAX_W, availW / availH * LOGICAL_H)));
    const scale = Math.min(availW / W, availH / LOGICAL_H);
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    const cssW = Math.floor(W * scale), cssH = Math.floor(LOGICAL_H * scale);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    const oldW = this.W;
    this.W = W;
    this.k = this.canvas.width / W;           // device pixels per logical unit
    this.cssScale = scale;
    // Tags: every digit is at least 20 CSS px tall (grade 4 reading distance), whole device pixels only.
    const glyphCss = Math.max(20, 13 * scale);
    this.tagPx = Math.max(2, Math.ceil(glyphCss * dpr / 7));
    this.tagGlyphCss = this.tagPx * 7 / dpr;
    this.fs = scale * 2 * 7 >= 16 ? 2 : 3; // size of the small pixel labels
    this.plateCache.clear();
    if (oldW && oldW !== W) {
      const dx = (W - oldW) / 2;
      this.crab.x = Math.max(50, Math.min(W - 50, this.crab.x + dx));
      for (const s of this.shells) s.x = Math.max(40, Math.min(W - 40, s.x + dx));
    }
    this.ctx.imageSmoothingEnabled = false;
    if (!this.running || this.paused) this.draw();
  };

  /* ---------- Loop ---------- */
  Game.prototype.start = function () {
    this.running = true; this.paused = false; this.last = performance.now();
    this.emitHud(true);
    if (this.cb.announce) this.cb.announce(this.ruleText() + '.');
    requestAnimationFrame(this._loop);
  };
  Game.prototype.pause = function () {
    if (!this.running || this.paused || this.over) return false;
    this.paused = true; this.keys.left = this.keys.right = false; this.walkTo = null;
    this.draw();
    return true;
  };
  Game.prototype.resume = function () {
    if (!this.running || !this.paused || this.over) return;
    this.paused = false; this.last = performance.now();
    requestAnimationFrame(this._loop);
  };
  Game.prototype.stop = function () { this.running = false; };
  Game.prototype.loop = function (now) {
    if (!this.running || this.paused) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const t0 = performance.now();
    this.update(dt);
    if (!this.running) return;
    this.draw();
    const work = performance.now() - t0;
    this.stats.frames++; this.stats.work += work; this.stats.worst = Math.max(this.stats.worst, work);
    if (this.running && !this.paused) requestAnimationFrame(this._loop);
  };

  /* ---------- Update ---------- */
  Game.prototype.update = function (dt) {
    this.time += dt;
    const sp = this.speed();
    this.updateCrab(dt);

    // Spawning
    this.spawnTimer -= dt;
    // Every shell still in view counts, sinking ones too, so a narrow phone never feels crowded.
    if (this.spawnTimer <= 0 && this.shells.length < this.maxShells()) {
      if (!this.spawnShell()) this.spawnTimer = 0.15; // no room for its tag yet
      else {
        const base = this.warmingUp() ? (this.practice ? 1.25 : 0.9) : (this.practice ? 2.1 : 1.45);
        this.spawnTimer = base / Math.min(1.6, (sp / (this.practice ? 0.6 : 1)) * 0.75 + 0.25) * (0.85 + this.r() * 0.3);
      }
    }

    // Shells
    const crabTop = FEET_Y - 34 * SPR + 10;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      if (s.state === 'fall') {
        s.y += s.vy * sp * dt;
        if (!this.reduced) s.sway = Math.sin(s.t * 1.6 + s.phase) * 3;
        if (s.y >= crabTop && s.y <= FEET_Y - 8 && Math.abs(s.x + (s.sway || 0) - this.crab.x) <= 42) {
          this.catchShell(s);
          this.shells.splice(i, 1);
          continue;
        }
        if (s.y >= LAND_Y) { s.y = LAND_Y; s.state = 'sink'; s.t = 0; this.onShellLanded(s); }
      } else if (s.state === 'sink') {
        // Missed: the tag goes at once, then the shell sinks into the sand under a small wave.
        if (!this.reduced) s.y = LAND_Y + Math.min(1, s.t / SINK_TIME) * 12;
        if (s.t >= SINK_TIME) this.shells.splice(i, 1);
      } else if (s.state === 'wash') {
        if (!this.reduced) { s.x += 70 * dt; s.y += 10 * dt; }
        if (s.t >= SINK_TIME) this.shells.splice(i, 1);
      }
      // 'stolen' shells are moved by the gull
    }

    // Starfish bonus
    this.starTimer -= dt;
    if (this.starTimer <= 0 && !this.starfish) {
      this.starfish = { x: 60 + this.r() * (this.W - 120), y: WATER_Y, t: 0 };
      this.starTimer = 24 + this.r() * 10;
    }
    if (this.starfish) {
      const st = this.starfish; st.t += dt; st.y += 30 * sp * dt;
      if (st.y >= crabTop && st.y <= FEET_Y - 8 && Math.abs(st.x - this.crab.x) <= 42) {
        this.starfish = null;
        this.score += 250;
        let txt = '+250';
        if (this.lives < 3) { this.lives++; txt = '+1 LIFE'; }
        Snd.sfx.bonus();
        this.addSparkle(st.x, st.y - 10);
        this.addText(txt, st.x, st.y - 40, 'teal');
        if (this.cb.announce) this.cb.announce('Starfish bonus. ' + (txt === '+1 LIFE' ? 'You got a life back.' : '250 points.'));
        this.emitHud();
      } else if (st.y >= LAND_Y) this.starfish = null;
    }

    if (this.level.gull) this.updateGull(dt, sp);

    // Effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      if (e.t >= e.life) this.effects.splice(i, 1);
    }
    this.flash = Math.max(0, this.flash - dt);
    this.crab.hop = Math.max(0, this.crab.hop - dt);
    this.crab.hurt = Math.max(0, this.crab.hurt - dt);
    this.crab.happy = Math.max(0, this.crab.happy - dt);
  };

  /* Movement. A tap of an arrow key takes one clear step. Holding a key walks smoothly.
     A tap or click on the play area walks the crab to that spot; dragging steers it. */
  Game.prototype.updateCrab = function (dt) {
    const c = this.crab;
    const now = performance.now();
    const held = dir => this.keys[dir] && now - this.keyDownAt[dir] >= HOLD_DELAY * 1000;
    let want = 0;
    if (held('left')) want -= 1;
    if (held('right')) want += 1;
    if (want) {
      this.walkTo = null;
      c.vx += want * 2400 * dt;
      c.vx = Math.max(-300, Math.min(300, c.vx));
    } else if (this.walkTo != null) {
      // Speed up, cruise, then brake to a crisp stop exactly on the spot.
      const d = this.walkTo - c.x;
      const vt = Math.sign(d) * Math.min(this.walkMax, Math.sqrt(2 * 2600 * Math.abs(d)));
      if (Math.abs(vt) < Math.abs(c.vx) && Math.sign(vt) === Math.sign(c.vx)) c.vx = vt; // braking
      else { const lim = 3200 * dt; c.vx += Math.max(-lim, Math.min(lim, vt - c.vx)); }
      if (Math.abs(d) <= Math.max(1, Math.abs(c.vx) * dt)) { c.x = this.walkTo; c.vx = 0; this.walkTo = null; }
    } else {
      const slow = 3600 * dt; // quick, predictable stop
      c.vx = Math.abs(c.vx) <= slow ? 0 : c.vx - Math.sign(c.vx) * slow;
    }
    c.x += c.vx * dt;
    if (c.x <= 50 || c.x >= this.W - 50) {
      c.x = Math.max(50, Math.min(this.W - 50, c.x));
      if (this.walkTo != null && (this.walkTo <= 50 || this.walkTo >= this.W - 50)) { this.walkTo = null; c.vx = 0; }
    }
    if (c.vx > 10) c.facing = 1; else if (c.vx < -10) c.facing = -1;
    if (Math.abs(c.vx) > 10) c.anim += dt * Math.min(1.5, Math.abs(c.vx) / 200); else c.anim = 0;
  };

  Game.prototype.spawnShell = function () {
    const mode = this.mode();
    const state = { held: this.held };
    let f = mode.spawn(this.r, this.target, state);
    const anyGood = this.shells.some(s => s.state === 'fall' && mode.judge(s.f, this.target, state).ok);
    const warm = this.warmingUp();
    if ((warm && (this.sinceGood >= 1 || this.spawned < 2)) || (!anyGood && this.sinceGood >= 2)) {
      for (let i = 0; i < 12 && !mode.judge(f, this.target, state).ok; i++) f = mode.spawn(this.r, this.target, state);
    }
    const good = mode.judge(f, this.target, state).ok;
    const prevSince = this.sinceGood;
    this.sinceGood = good ? 0 : this.sinceGood + 1;
    // Pick a spot whose tag can't touch another tag. All shells sink at the same speed,
    // so tags that start apart stay apart.
    const tw = this.tagSize().w + 6, th = this.tagSize().h + 6;
    let x = 0, best = -1, bestX = this.W / 2;
    for (let tries = 0; tries < 16; tries++) {
      x = 48 + this.r() * (this.W - 96);
      // The first shells land within an easy walk of the crab.
      if (this.spawned < 2) x = Math.max(60, Math.min(this.W - 60, this.crab.x + (this.r() - 0.5) * 160));
      let gap = Infinity;
      for (const s of this.shells) if (s.state === 'fall' && s.y - (WATER_Y - 10) < th) gap = Math.min(gap, Math.abs(s.x - x));
      if (gap >= tw) { best = gap; bestX = x; break; }
      if (gap > best) { best = gap; bestX = x; }
    }
    x = bestX;
    if (best < tw && this.shells.some(s => s.state === 'fall' && s.y - (WATER_Y - 10) < th)) { this.sinceGood = prevSince; return false; } // no room yet
    this.spawned++;
    this.shells.push({
      f, x, y: WATER_Y - 10, vy: 36, t: 0, phase: this.r() * 6.28, sway: 0,
      sprite: SHELLS[Math.floor(this.r() * SHELLS.length)], state: 'fall'
    });
    return true;
  };

  Game.prototype.catchShell = function (s) {
    const mode = this.mode(), modeId = this.modeId();
    const res = mode.judge(s.f, this.target, { held: this.held });
    this.catches++;
    if (res.ok) {
      this.combo++; this.bestCombo = Math.max(this.bestCombo, this.combo);
      const pts = 100 * this.multiplier();
      this.score += pts;
      this.caught++;
      this.targetCount++;
      this.crab.hop = 0.3; this.crab.happy = 0.6;
      Snd.sfx.catch(this.combo);
      this.addSparkle(this.basketX(), FEET_Y - 34);
      this.addSparkle(s.x, s.y - 6);
      // One label just over the crab's head, so it never sits on a falling tag for long.
      const mult = this.multiplier();
      const comboUp = this.combo % 3 === 0 && mult > 1;
      if (comboUp && (mult === 3 || mult === 5)) this.addBurst(mult);
      this.addText('+' + pts + (comboUp && mult !== 3 && mult !== 5 ? '  COMBO x' + mult : ''), this.crab.x, this.textY(), comboUp ? 'teal' : 'ink');
      let changeTarget = false;
      if (modeId === 'add') {
        if (!this.held) { this.held = s.f; }
        else {
          this.score += 100;
          this.addText(TF.str(this.held) + '+' + TF.str(s.f) + '=' + TF.str(this.target), this.W / 2, WATER_Y + 30, 'teal');
          Snd.sfx.pair();
          if (this.cb.announce) this.cb.announce(TF.str(this.held) + ' plus ' + TF.str(s.f) + ' equals ' + TF.str(this.target) + '. Correct.');
          this.held = null;
          changeTarget = true;
        }
      } else if (this.targetCount >= this.level.perTarget[modeId]) changeTarget = true;
      if (this.caught >= this.level.goal) { this.emitHud(); this.finish(true); return; }
      if (changeTarget) { this.newTarget(false); if (this.cb.announce) this.cb.announce('New target. ' + this.ruleText() + '.'); }
      else this.emitHud();
    } else {
      const miss = { mode: modeId, shell: s.f, target: this.target, held: this.held, reason: res.reason };
      this.misses.push(miss);
      this.combo = 0;
      this.lives--;
      this.crab.hurt = 0.45; // the basket shakes (not under reduced motion)
      Snd.sfx.wrong();
      this.addText('NOT QUITE', this.crab.x, this.textY(), 'error');
      if (!this.reduced) this.flash = 0.1;
      if (this.cb.miss) this.cb.miss(miss, TF.shortWhy(miss));
      this.emitHud();
      if (this.lives <= 0) this.finish(false);
    }
  };

  Game.prototype.onShellLanded = function (s) {
    // Letting a good shell go only resets the combo. It never costs a life.
    if (this.mode().judge(s.f, this.target, { held: this.held }).ok && this.combo > 0) { this.combo = 0; this.emitHud(); }
    this.addWave(s.x, LAND_Y + 10);
    Snd.sfx.splash();
  };

  /* ---------- Seagull (level 4) ---------- */
  Game.prototype.updateGull = function (dt, sp) {
    const g = this.gull;
    g.flap += dt;
    const speed = (this.practice ? 150 : 210) * Math.min(1.4, 0.8 + sp * 0.3);
    if (g.state === 'away') {
      g.timer -= dt;
      if (g.timer <= 0) {
        const candidates = this.shells.filter(s => s.state === 'fall' && s.y < FEET_Y - 150);
        if (candidates.length) {
          const mode = this.mode();
          const good = candidates.filter(s => mode.judge(s.f, this.target, { held: this.held }).ok);
          g.prey = (good.length && this.r() < 0.7) ? good[Math.floor(this.r() * good.length)] : candidates[Math.floor(this.r() * candidates.length)];
          g.dir = g.prey.x > this.W / 2 ? -1 : 1;
          g.x = g.dir > 0 ? -50 : this.W + 50; g.y = 40;
          g.state = 'swoop';
          Snd.sfx.gull();
          if (this.cb.announce) this.cb.announce('Seagull incoming.');
        } else g.timer = 1;
      }
    } else if (g.state === 'swoop') {
      const p = g.prey;
      if (!p || p.state !== 'fall' || !this.shells.includes(p)) { g.state = 'leave'; g.prey = null; }
      else {
        const tx = p.x, ty = p.y - 18;
        const dx = tx - g.x, dy = ty - g.y, d = Math.hypot(dx, dy);
        if (d < 14) {
          p.state = 'stolen'; g.state = 'leave'; this.stolen++;
          Snd.sfx.steal();
          this.addText('STOLEN', p.x, p.y - 30, 'ink');
        } else {
          g.vx = dx / d * speed; g.vy = dy / d * speed;
          g.dir = g.vx >= 0 ? 1 : -1;
        }
      }
      g.x += g.vx * dt; g.y += g.vy * dt;
    } else if (g.state === 'leave') {
      g.vx = g.dir * speed * 1.1; g.vy = -speed * 0.55;
      g.x += g.vx * dt; g.y += g.vy * dt;
      if (g.prey) { g.prey.x = g.x; g.prey.y = g.y + 26; }
      if (g.y < -60 || g.x < -80 || g.x > this.W + 80) {
        if (g.prey) { const i = this.shells.indexOf(g.prey); if (i >= 0) this.shells.splice(i, 1); }
        g.prey = null; g.state = 'away';
        g.timer = Math.max(4.5, 11 - this.caught * 0.25) * (this.practice ? 1.4 : 1) * (0.8 + this.r() * 0.4);
      }
    }
  };

  /* ---------- Finish ---------- */
  Game.prototype.finish = function (won) {
    if (this.over) return;
    this.over = true;
    if (won) { this.score += this.lives * 300; Snd.sfx.win(); } else Snd.sfx.lose();
    this.running = false;
    this.draw();
    if (this.cb.end) this.cb.end({
      levelId: this.level.id, won, score: this.score, caught: this.caught, goal: this.level.goal,
      bestCombo: this.bestCombo, misses: this.misses.slice(), lives: this.lives, practice: this.practice || !!this.usedPractice, stolen: this.stolen
    });
  };

  /* ---------- Effects ---------- */
  Game.prototype.addSparkle = function (x, y) { this.effects.push({ type: 'sparkle', x, y, t: 0, life: this.reduced ? 0.35 : 0.36 }); };
  Game.prototype.addText = function (text, x, y, color) { this.effects.push({ type: 'text', text, x, y, color, t: 0, life: 0.9 }); };
  Game.prototype.addWave = function (x, y) { this.effects.push({ type: 'wave', x, y, t: 0, life: SINK_TIME }); };
  /* Combo burst at x3 and x5: a ring of sparkles and a banner. Reduced motion keeps only the banner. */
  Game.prototype.addBurst = function (mult) {
    Snd.sfx.combo(mult);
    const cx = this.crab.x, cy = FEET_Y - 40;
    if (!this.reduced) for (let i = 0; i < 8; i++) this.effects.push({ type: 'ray', x: cx, y: cy, a: i / 8 * Math.PI * 2, t: 0, life: 0.6 });
    this.effects = this.effects.filter(e => e.type !== 'banner'); // one banner at a time
    this.effects.push({ type: 'banner', text: 'COMBO x' + mult, t: 0, life: 1.3 });
    if (this.cb.announce) this.cb.announce('Combo times ' + mult + '.');
  };
  /* Words over the crab sit above the HAVE/NEED label in adding rounds. */
  Game.prototype.textY = function () { return this.modeId() === 'add' ? TEXT_Y - 24 : TEXT_Y; };
  Game.prototype.basketX = function () { return this.crab.x + this.crab.facing * 30; };

  /* ---------- Drawing ---------- */
  Game.prototype.draw = function () {
    const ctx = this.ctx, k = this.k, W = this.W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const sx = 0, sy = 0;

    // Background: the 320x180 art at 2x, centered and cropped on narrow screens.
    const bg = this.assets.background;
    const bx = Math.round((W - 640) / 2 * k);
    ctx.drawImage(bg, bx, 0, Math.round(640 * k), Math.round(LOGICAL_H * k));

    // Gull behind the shells when far, in front when carrying
    if (this.level.gull && this.gull.state !== 'away' && !this.gull.prey) this.drawGull();

    // Floating words go under the shells: a fraction tag must never be hidden, and the score is in the top bar too.
    for (const e of this.effects) if (e.type === 'text') this.drawEffect(e);
    for (const s of this.shells) this.drawShell(s);
    if (this.starfish) this.drawSprite('starfish', this.starfish.x, this.starfish.y, 1, this.reduced ? 0 : Math.sin(this.starfish.t * 2) * 0.15);

    this.drawCrab();
    if (this.level.gull && this.gull.state !== 'away' && this.gull.prey) this.drawGull();

    // Add-mode helper: show the shell already in the basket.
    if (this.held) {
      const label = 'HAVE ' + TF.str(this.held) + '  NEED ?';
      this.drawLabel(label, this.crab.x, FEET_Y - 34 * SPR - 18);
    }

    for (const e of this.effects) if (e.type !== 'text') this.drawEffect(e);

    if (this.flash > 0 && !this.reduced) {
      ctx.globalAlpha = 0.18 * (this.flash / 0.12);
      ctx.fillStyle = this.colors.error;
      ctx.fillRect(-sx, -sy, this.canvas.width, this.canvas.height);
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  Game.prototype.drawSprite = function (name, cx, cy, flip, rot, alpha, scale) {
    const img = this.assets[name], k = this.k, ctx = this.ctx;
    const sc = scale || 1;
    const w = img.width * SPR * k * sc, h = img.height * SPR * k * sc;
    const x = Math.round(cx * k), y = Math.round(cy * k);
    if (alpha != null && alpha < 1) ctx.globalAlpha = Math.max(0, alpha);
    if (flip === -1 || rot) {
      ctx.save();
      ctx.translate(x, y);
      if (rot) ctx.rotate(rot);
      if (flip === -1) ctx.scale(-1, 1);
      ctx.drawImage(img, Math.round(-w / 2), Math.round(-h / 2), Math.round(w), Math.round(h));
      ctx.restore();
    } else {
      ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
    }
    ctx.globalAlpha = 1;
  };

  Game.prototype.drawCrab = function () {
    const c = this.crab;
    const frames = ['crab-walk-1', 'crab-walk-2', 'crab-walk-3', 'crab-walk-2'];
    const frame = c.anim > 0 ? frames[Math.floor(c.anim * 10) % 4] : 'crab-walk-1';
    // The sheet's jump frame shows the crab out of its shell, so the happy hop uses a walk frame.
    let hop = 0, squash = 1;
    if (c.hop > 0 && !this.reduced) {
      const p = 1 - c.hop / 0.3;
      hop = Math.sin(Math.min(1, p / 0.8) * Math.PI) * 14;
      if (p > 0.8) squash = 0.9; // a little squash as it lands
    }
    const img = this.assets[frame];
    const h = img.height * SPR;
    const y = FEET_Y - h * squash / 2 - hop;
    // Wrong catch: only the basket shakes.
    const [bx, by] = this.basketOffset();
    this.drawSpriteImg(this.assets[frame + '-body'], c.x, y, c.facing, squash);
    this.drawSpriteImg(this.assets[frame + '-basket'], c.x + bx * c.facing, y + by, c.facing, squash);
    // Happy: little sparkles by the eyes.
    if (c.happy > 0) {
      const a = Math.min(1, c.happy / 0.2);
      const ex = c.x + c.facing * 6;
      this.drawSprite('sparkle-1', ex - 14, y - h / 2 - 6 - (this.reduced ? 0 : (0.6 - c.happy) * 10), 1, 0, a, 0.5);
      this.drawSprite('sparkle-1', ex + 16, y - h / 2 - 2 - (this.reduced ? 0 : (0.6 - c.happy) * 14), 1, 0, a, 0.4);
    }
  };
  /** Wrong catch: the basket shakes a few sprite pixels side to side. Never under reduced motion. */
  Game.prototype.basketOffset = function () {
    const c = this.crab;
    if (c.hurt <= 0 || this.reduced) return [0, 0];
    const side = Math.sin(c.hurt * 70) >= 0 ? 1 : -1;
    return [side * 2 * SPR * Math.min(1, c.hurt / 0.2), c.hurt > 0.3 ? SPR : 0];
  };
  Game.prototype.drawSpriteImg = function (img, cx, cy, flip, squash) {
    const k = this.k, ctx = this.ctx;
    const w = Math.round(img.width * SPR * k), h = Math.round(img.height * SPR * k * (squash || 1));
    const x = Math.round(cx * k), y = Math.round(cy * k);
    if (flip === -1) {
      ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1);
      ctx.drawImage(img, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
    } else ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
  };

  Game.prototype.drawGull = function () {
    const g = this.gull;
    const frame = Math.floor(g.flap * 6) % 2 ? 'seagull-1' : 'seagull-2';
    this.drawSprite(frame, g.x, g.y, g.dir);
    if (g.prey) this.drawShell(g.prey, true);
  };

  /** How visible a shell and its tag are. A missed shell loses its tag first, so it never looks catchable. */
  Game.prototype.shellAlpha = function (s) {
    if (s.state === 'sink' || s.state === 'wash') return { alpha: Math.max(0, 1 - s.t / SINK_TIME), tag: Math.max(0, 1 - s.t / TAG_FADE) };
    if (s.state === 'fall' && s.t < 0.25) return { alpha: s.t / 0.25, tag: s.t / 0.25 };
    return { alpha: 1, tag: 1 };
  };
  Game.prototype.drawShell = function (s, carried) {
    if (s.state === 'stolen' && !carried) return;
    const v = this.shellAlpha(s), alpha = v.alpha, tagAlpha = v.tag;
    const x = s.x + (s.sway || 0);
    this.drawSprite(s.sprite, x, s.y, 1, 0, alpha);
    if (tagAlpha > 0) {
      const off = TAG_OFFSET[s.sprite] || [0, 4];
      this.drawPlate(s.f, x + off[0], s.y + off[1], tagAlpha);
    }
  };

  /* The tag: always upright, always the same size, whatever the fraction or the shell.
     A square paper card with the fraction stacked in the pixel font, room for 2 digits. */
  Game.prototype.plate = function (f) {
    const key = f.n + '/' + f.d;
    let c = this.plateCache.get(key);
    if (c) return c;
    const px = this.tagPx;
    const top = String(f.n), bot = String(f.d);
    const inner = Font.width('00', 1);                // 11 units: every tag fits 2 digits
    const W = TAG_UNITS.w, H = TAG_UNITS.h;
    c = document.createElement('canvas');
    c.width = W * px; c.height = H * px;
    const g = c.getContext('2d');
    // Ink outline with clipped corners, paper inside.
    g.fillStyle = this.colors.ink; g.fillRect(px, 0, c.width - 2 * px, c.height); g.fillRect(0, px, c.width, c.height - 2 * px);
    g.fillStyle = this.colors.paper; g.fillRect(px, 2 * px, c.width - 2 * px, c.height - 4 * px); g.fillRect(2 * px, px, c.width - 4 * px, c.height - 2 * px);
    const ox = (W - inner) / 2, oy = (H - 17) / 2;
    Font.draw(g, top, Math.round((ox + (inner - Font.width(top, 1)) / 2) * px), Math.round(oy * px), px, this.colors.ink);
    g.fillStyle = this.colors.ink; g.fillRect(Math.round((ox - 1) * px), Math.round((oy + 8) * px), (inner + 2) * px, px);
    Font.draw(g, bot, Math.round((ox + (inner - Font.width(bot, 1)) / 2) * px), Math.round((oy + 10) * px), px, this.colors.ink);
    this.plateCache.set(key, c);
    return c;
  };
  /** Tag size in logical units. */
  Game.prototype.tagSize = function () { return { w: TAG_UNITS.w * this.tagPx / this.k, h: TAG_UNITS.h * this.tagPx / this.k }; };
  Game.prototype.drawPlate = function (f, cx, cy, alpha) {
    const c = this.plate(f), ctx = this.ctx;
    if (alpha != null && alpha < 1) ctx.globalAlpha = Math.max(0, alpha);
    ctx.drawImage(c, Math.round(cx * this.k - c.width / 2), Math.round(cy * this.k - c.height / 2));
    ctx.globalAlpha = 1;
  };

  Game.prototype.drawLabel = function (text, cx, cy) {
    const ctx = this.ctx;
    const px = Math.max(1, Math.round(this.fs * this.k * 0.75));
    const w = Font.width(text, px), h = 7 * px;
    let x = Math.round(cx * this.k - w / 2), y = Math.round(cy * this.k - h / 2);
    x = Math.max(4 * px, Math.min(this.canvas.width - w - 4 * px, x));
    ctx.fillStyle = this.colors.ink;
    ctx.fillRect(x - 3 * px, y - 3 * px, w + 6 * px, h + 6 * px);
    ctx.fillStyle = this.colors.paper;
    ctx.fillRect(x - 2 * px, y - 2 * px, w + 4 * px, h + 4 * px);
    Font.draw(ctx, text, x, y, px, this.colors.ink);
  };

  Game.prototype.drawEffect = function (e) {
    const p = e.t / e.life;
    const ctx = this.ctx, k = this.k;
    if (e.type === 'wave') {
      // A small pixel wave washes over the spot: a band of water with a foam crest, then it fades.
      const u = Math.max(1, Math.round(2 * k));
      const drift = this.reduced ? 0 : (p - 0.5) * 40;
      const fade = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8;
      for (let i = -8; i <= 8; i++) {
        const crest = Math.round(Math.cos(i / 8 * Math.PI / 2) * 4);
        const wx = Math.round((e.x + drift + i * 5) * k), wy = Math.round((e.y - crest) * k);
        ctx.globalAlpha = 0.55 * fade; ctx.fillStyle = this.colors.teal;
        ctx.fillRect(wx, wy + u, Math.round(5 * k), u * 3);
        ctx.globalAlpha = 0.95 * fade; ctx.fillStyle = this.colors.paper;
        ctx.fillRect(wx, wy, Math.round(5 * k) - (i % 2 ? u : 0), u);
      }
      ctx.globalAlpha = 1;
      return;
    }
    if (e.type === 'ray') {
      const d = 44 + p * 50;
      this.drawSprite(p < 0.5 ? 'sparkle-2' : 'sparkle-1', e.x + Math.cos(e.a) * d, e.y + Math.sin(e.a) * d * 0.6, 1, 0, 1 - p * p, 0.5);
      return;
    }
    if (e.type === 'banner') {
      // As big as fits: never wider than 90% of the play area.
      const px = Math.max(2, Math.min(Math.round(this.fs * k * 1.6), Math.floor(this.canvas.width * 0.9 / (Font.width(e.text, 1) + 8))));
      const w = Font.width(e.text, px), h = 7 * px;
      const x = Math.round((this.W * k - w) / 2), y = Math.round(WATER_Y * k + 10 * k);
      ctx.globalAlpha = p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1;
      ctx.fillStyle = this.colors.ink; ctx.fillRect(x - 4 * px, y - 3 * px, w + 8 * px, h + 6 * px);
      ctx.fillStyle = this.colors.gold; ctx.fillRect(x - 4 * px, y - 3 * px, w + 8 * px, px);
      ctx.fillStyle = this.colors.paper; ctx.fillRect(x - 3 * px, y - 2 * px + px, w + 6 * px, h + 4 * px - px);
      Font.draw(ctx, e.text, x, y, px, this.colors.teal);
      ctx.globalAlpha = 1;
      return;
    }
    if (e.type === 'sparkle') {
      const frame = this.reduced ? 'sparkle-1' : ['sparkle-1', 'sparkle-2', 'sparkle-3'][Math.min(2, Math.floor(p * 3))];
      this.drawSprite(frame, e.x, e.y, 1, 0, this.reduced ? 1 - p : 1);
    } else if (e.type === 'text') {
      const rise = this.reduced ? 0 : p * 12;
      const px = Math.max(1, Math.round(this.fs * this.k * 0.75));
      const w = Font.width(e.text, px);
      let x = Math.round(e.x * this.k - w / 2);
      x = Math.max(2 * px, Math.min(this.canvas.width - w - 2 * px, x));
      const y = Math.round((e.y - rise) * this.k);
      this.ctx.globalAlpha = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
      const color = e.color === 'error' ? this.colors.error : e.color === 'teal' ? this.colors.teal : this.colors.ink;
      // A framed paper box behind the words, like the other labels, so they read over any part of the art.
      this.ctx.fillStyle = this.colors.ink;
      this.ctx.fillRect(x - 3 * px, y - 3 * px, w + 6 * px, 13 * px);
      this.ctx.fillStyle = this.colors.paper;
      this.ctx.fillRect(x - 2 * px, y - 2 * px, w + 4 * px, 11 * px);
      Font.draw(this.ctx, e.text, x, y, px, color);
      this.ctx.globalAlpha = 1;
    }
  };

  /* ---------- Input (called by ui.js) ---------- */
  /** Key pressed (not an auto-repeat): take one step now. If it stays down, updateCrab walks smoothly. */
  Game.prototype.keyDown = function (dir) {
    if (this.keys[dir]) return;
    const c = this.crab, sgn = dir === 'left' ? -1 : 1;
    this.keys[dir] = true;
    this.keyDownAt[dir] = performance.now(); // tap or hold is judged by how long the key was really down
    // Taps in a row add up: step on from where the last step was heading.
    const from = this.walkTo != null && Math.sign(this.walkTo - c.x) === sgn ? this.walkTo : c.x;
    this.walkTo = Math.max(50, Math.min(this.W - 50, from + sgn * STEP));
    this.walkMax = 330;
  };
  Game.prototype.keyUp = function (dir) {
    if (!this.keys[dir]) return;
    this.keys[dir] = false;
    // After a hold, stop where you are. After a tap, finish the step.
    if (performance.now() - this.keyDownAt[dir] >= HOLD_DELAY * 1000) this.walkTo = null;
  };
  Game.prototype.setKey = function (dir, down) { if (down) this.keyDown(dir); else this.keyUp(dir); };
  /** Tap, click or drag on the play area: walk to that spot. The crab keeps going after the finger lifts. */
  Game.prototype.pointerTo = function (clientX) {
    if (clientX == null) return;
    const r = this.canvas.getBoundingClientRect();
    this.walkTo = Math.max(50, Math.min(this.W - 50, (clientX - r.left) / r.width * this.W));
    this.walkMax = 420;
  };
  /** For tests and bots: walk toward a logical x. */
  Game.prototype.steer = function (x) { this.walkTo = x == null ? null : Math.max(50, Math.min(this.W - 50, x)); this.walkMax = 420; };

  root.TPGame = { Game, loadAssets, LOGICAL_H };
})(typeof self !== 'undefined' ? self : this);
