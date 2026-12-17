/* Tidepool Catch · game engine
   Canvas play area in pixel-art style. The menus, HUD, pause, review and
   scores are DOM (see ui.js). This file knows nothing about the DOM
   outside the canvas: it reports to ui.js through callbacks. */
(function (root) {
  'use strict';
  const TF = root.TPFractions, Font = root.TPFont, Snd = root.TPAudio;

  const LOGICAL_H = 360;
  const MIN_W = 400, MAX_W = 640;
  const SPR = 2;            // logical units per sprite pixel
  const FEET_Y = 340;       // where the crab stands
  const WATER_Y = 122;      // shells appear just under the surface
  const LAND_Y = FEET_Y - 20;
  const SHELLS = ['shell-conch', 'shell-scallop', 'shell-snail', 'shell-spire'];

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
    return Promise.all(jobs).then(pairs => Object.fromEntries(pairs));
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
    this.pointerX = null;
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
    this.crab = { x: this.W / 2, vx: 0, facing: 1, anim: 0, hop: 0, hurt: 0 };
    this.modeIndex = 0; this.target = null; this.held = null; this.targetCount = 0;
    this.spawnTimer = 0.6; this.sinceGood = 0;
    this.starTimer = 18 + this.r() * 8;
    this.gull = { state: 'away', timer: 9, x: -60, y: 50, vx: 0, vy: 0, dir: 1, prey: null, flap: 0 };
    this.shake = 0; this.flash = 0;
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
    for (const s of this.shells) if (s.state === 'fall') { s.state = 'wash'; s.t = 0; }
    this.spawnTimer = Math.min(this.spawnTimer, 0.5);
    if (!first) Snd.sfx.target();
    this.emitHud(true);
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

  /* Speed ramps gently with progress. Practice is slower and ramps half as fast. */
  Game.prototype.speed = function () {
    const ramp = Math.min(0.9, this.caught * (this.practice ? 0.018 : 0.04));
    return (this.practice ? 0.6 : 1) * (1 + ramp);
  };

  /* ---------- Sizing ---------- */
  Game.prototype.resize = function () {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const availW = Math.max(200, box.width);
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
    // Fraction digits: at least about 16 CSS px tall.
    this.fs = scale * 2 * 7 >= 16 ? 2 : 3;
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
    this.paused = true; this.keys.left = this.keys.right = false; this.pointerX = null;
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
    const falling = this.shells.filter(s => s.state === 'fall').length;
    if (this.spawnTimer <= 0 && falling < 6) {
      this.spawnShell();
      const base = this.practice ? 2.3 : 1.65;
      this.spawnTimer = base / Math.min(1.6, (sp / (this.practice ? 0.6 : 1)) * 0.75 + 0.25) * (0.85 + this.r() * 0.3);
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
        if (s.y >= LAND_Y) { s.y = LAND_Y; s.state = 'land'; s.t = 0; this.onShellLanded(s); }
      } else if (s.state === 'land') {
        if (s.t > 0.7) this.shells.splice(i, 1);
      } else if (s.state === 'wash') {
        if (!this.reduced) s.y -= 30 * dt;
        if (s.t > 0.45) this.shells.splice(i, 1);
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
    this.shake = Math.max(0, this.shake - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.crab.hop = Math.max(0, this.crab.hop - dt);
    this.crab.hurt = Math.max(0, this.crab.hurt - dt);
  };

  Game.prototype.updateCrab = function (dt) {
    const c = this.crab;
    const maxV = 300;
    let want = 0;
    if (this.keys.left) want -= 1;
    if (this.keys.right) want += 1;
    if (want) {
      c.vx += want * 2400 * dt;
      c.vx = Math.max(-maxV, Math.min(maxV, c.vx));
    } else if (this.pointerX != null) {
      const d = this.pointerX - c.x;
      const v = Math.max(-420, Math.min(420, d * 12));
      c.vx = Math.abs(d) < 2 ? 0 : v;
    } else {
      const slow = 3600 * dt; // quick, predictable stop
      c.vx = Math.abs(c.vx) <= slow ? 0 : c.vx - Math.sign(c.vx) * slow;
    }
    c.x += c.vx * dt;
    c.x = Math.max(50, Math.min(this.W - 50, c.x));
    if (c.vx > 10) c.facing = 1; else if (c.vx < -10) c.facing = -1;
    if (Math.abs(c.vx) > 10) c.anim += dt * Math.min(1.5, Math.abs(c.vx) / 200); else c.anim = 0;
  };

  Game.prototype.spawnShell = function () {
    const mode = this.mode();
    const state = { held: this.held };
    let f = mode.spawn(this.r, this.target, state);
    const anyGood = this.shells.some(s => s.state === 'fall' && mode.judge(s.f, this.target, state).ok);
    if (!anyGood && this.sinceGood >= 2) {
      for (let i = 0; i < 12 && !mode.judge(f, this.target, state).ok; i++) f = mode.spawn(this.r, this.target, state);
    }
    const good = mode.judge(f, this.target, state).ok;
    this.sinceGood = good ? 0 : this.sinceGood + 1;
    // Pick a lane away from shells that are still high up, so labels don't overlap.
    let x = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = 48 + this.r() * (this.W - 96);
      if (!this.shells.some(s => s.state === 'fall' && s.y < WATER_Y + 110 && Math.abs(s.x - x) < 70)) break;
    }
    this.shells.push({
      f, x, y: WATER_Y - 10, vy: 32 + this.r() * 10, t: 0, phase: this.r() * 6.28, sway: 0,
      sprite: SHELLS[Math.floor(this.r() * SHELLS.length)], state: 'fall'
    });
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
      this.crab.hop = 0.25;
      Snd.sfx.catch(this.combo);
      this.addSparkle(s.x, s.y);
      this.addText('+' + pts, s.x, s.y - 30, 'ink');
      if (this.multiplier() > 1 && this.combo % 3 === 0) this.addText('COMBO x' + this.multiplier(), this.crab.x, FEET_Y - 100, 'teal');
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
      this.crab.hurt = 0.4;
      Snd.sfx.wrong();
      this.addText('NOT QUITE', this.crab.x, FEET_Y - 96, 'error');
      if (!this.reduced) { this.shake = 0.25; this.flash = 0.12; }
      if (this.cb.miss) this.cb.miss(miss, TF.shortWhy(miss));
      this.emitHud();
      if (this.lives <= 0) this.finish(false);
    }
  };

  Game.prototype.onShellLanded = function (s) {
    // Letting a good shell go only resets the combo. It never costs a life.
    if (this.mode().judge(s.f, this.target, { held: this.held }).ok && this.combo > 0) { this.combo = 0; this.emitHud(); }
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

  /* ---------- Drawing ---------- */
  Game.prototype.draw = function () {
    const ctx = this.ctx, k = this.k, W = this.W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    let sx = 0, sy = 0;
    if (this.shake > 0 && !this.reduced) {
      sx = Math.round((Math.random() - 0.5) * 8 * k); sy = Math.round((Math.random() - 0.5) * 6 * k);
      ctx.fillStyle = this.colors.ink; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    ctx.setTransform(1, 0, 0, 1, sx, sy);

    // Background: the 320x180 art at 2x, centered and cropped on narrow screens.
    const bg = this.assets.background;
    const bx = Math.round((W - 640) / 2 * k);
    ctx.drawImage(bg, bx, 0, Math.round(640 * k), Math.round(LOGICAL_H * k));

    // Gull behind the shells when far, in front when carrying
    if (this.level.gull && this.gull.state !== 'away' && !this.gull.prey) this.drawGull();

    for (const s of this.shells) this.drawShell(s);
    if (this.starfish) this.drawSprite('starfish', this.starfish.x, this.starfish.y, 1, this.reduced ? 0 : Math.sin(this.starfish.t * 2) * 0.15);

    this.drawCrab();
    if (this.level.gull && this.gull.state !== 'away' && this.gull.prey) this.drawGull();

    // Add-mode helper: show the shell already in the basket.
    if (this.held) {
      const label = 'HAVE ' + TF.str(this.held) + '  NEED ?';
      this.drawLabel(label, this.crab.x, FEET_Y - 34 * SPR - 18);
    }

    for (const e of this.effects) this.drawEffect(e);

    if (this.flash > 0 && !this.reduced) {
      ctx.globalAlpha = 0.18 * (this.flash / 0.12);
      ctx.fillStyle = this.colors.error;
      ctx.fillRect(-sx, -sy, this.canvas.width, this.canvas.height);
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  Game.prototype.drawSprite = function (name, cx, cy, flip, rot, alpha) {
    const img = this.assets[name], k = this.k, ctx = this.ctx;
    const w = img.width * SPR * k, h = img.height * SPR * k;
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
    // The sheet's jump frame shows the crab out of its shell, so the hop uses a walk frame.
    let hop = 0;
    if (c.hop > 0) hop = Math.sin((1 - c.hop / 0.25) * Math.PI) * 10;
    let jiggle = 0;
    if (c.hurt > 0 && !this.reduced) jiggle = Math.sin(c.hurt * 60) * 2;
    const h = this.assets[frame].height * SPR;
    this.drawSprite(frame, c.x + jiggle, FEET_Y - h / 2 - hop, c.facing);
  };

  Game.prototype.drawGull = function () {
    const g = this.gull;
    const frame = Math.floor(g.flap * 6) % 2 ? 'seagull-1' : 'seagull-2';
    this.drawSprite(frame, g.x, g.y, g.dir);
    if (g.prey) this.drawShell(g.prey, true);
  };

  Game.prototype.drawShell = function (s, carried) {
    let alpha = 1;
    if (s.state === 'land') alpha = 1 - Math.max(0, (s.t - 0.25) / 0.45);
    if (s.state === 'wash') alpha = 1 - s.t / 0.45;
    if (s.state === 'stolen' && !carried) return;
    if (s.t < 0.25 && s.state === 'fall') alpha = s.t / 0.25;
    const x = s.x + (s.sway || 0);
    this.drawSprite(s.sprite, x, s.y, 1, 0, alpha);
    this.drawPlate(s.f, x, s.y + 4, alpha);
  };

  /* A paper plate with the fraction stacked in the pixel font. Cached per fraction. */
  Game.prototype.plate = function (f) {
    const key = f.n + '/' + f.d;
    let c = this.plateCache.get(key);
    if (c) return c;
    const px = Math.max(1, Math.round(this.fs * this.k));
    const top = String(f.n), bot = String(f.d);
    const tw = Math.max(Font.width(top, 1), Font.width(bot, 1));
    const pad = 2, border = 1;
    const wUnits = tw + pad * 2 + border * 2, hUnits = 7 * 2 + 1 + 1 + 1 + pad * 2 + border * 2;
    c = document.createElement('canvas');
    c.width = wUnits * px; c.height = hUnits * px;
    const g = c.getContext('2d');
    g.fillStyle = this.colors.ink; g.fillRect(px, 0, c.width - 2 * px, c.height); g.fillRect(0, px, c.width, c.height - 2 * px);
    g.fillStyle = this.colors.paper; g.fillRect(px * 1, px * 2, c.width - px * 2, c.height - px * 4); g.fillRect(px * 2, px, c.width - px * 4, c.height - px * 2);
    const ox = border + pad, oy = border + pad;
    Font.draw(g, top, (ox + (tw - Font.width(top, 1)) / 2) * px, oy * px, px, this.colors.ink);
    g.fillStyle = this.colors.ink; g.fillRect(ox * px, (oy + 8) * px, tw * px, px);
    Font.draw(g, bot, (ox + (tw - Font.width(bot, 1)) / 2) * px, (oy + 10) * px, px, this.colors.ink);
    this.plateCache.set(key, c);
    return c;
  };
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
    if (e.type === 'sparkle') {
      const frame = this.reduced ? 'sparkle-1' : ['sparkle-1', 'sparkle-2', 'sparkle-3'][Math.min(2, Math.floor(p * 3))];
      this.drawSprite(frame, e.x, e.y, 1, 0, this.reduced ? 1 - p : 1);
    } else if (e.type === 'text') {
      const rise = this.reduced ? 0 : p * 22;
      const px = Math.max(1, Math.round(this.fs * this.k * 0.75));
      const w = Font.width(e.text, px);
      let x = Math.round(e.x * this.k - w / 2);
      x = Math.max(2 * px, Math.min(this.canvas.width - w - 2 * px, x));
      const y = Math.round((e.y - rise) * this.k);
      this.ctx.globalAlpha = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
      const color = e.color === 'error' ? this.colors.error : e.color === 'teal' ? this.colors.teal : this.colors.ink;
      // Paper box behind the words so they read over any part of the art.
      this.ctx.fillStyle = this.colors.paper;
      this.ctx.fillRect(x - 2 * px, y - 2 * px, w + 4 * px, 11 * px);
      Font.draw(this.ctx, e.text, x, y, px, color);
      this.ctx.globalAlpha = 1;
    }
  };

  /* ---------- Input (called by ui.js) ---------- */
  Game.prototype.setKey = function (dir, down) { this.keys[dir] = down; };
  Game.prototype.pointerTo = function (clientX) {
    if (clientX == null) { this.pointerX = null; return; }
    const r = this.canvas.getBoundingClientRect();
    this.pointerX = (clientX - r.left) / r.width * this.W;
  };

  root.TPGame = { Game, loadAssets, LOGICAL_H };
})(typeof self !== 'undefined' ? self : this);
