/* Tidepool Catch · sound
   Every sound effect and the music loop is synthesized with Web Audio.
   There are no audio files. Music is off by default. */
(function (root) {
  'use strict';
  let ctx = null, master = null, sfxBus = null, musicBus = null;
  let soundOn = true, musicOn = false, musicWanted = false;
  let musicTimer = null, nextNoteTime = 0, step = 0;

  function ensure() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.16; musicBus.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, opts) {
    if (!soundOn || !ensure()) return;
    const o = opts || {};
    const t0 = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t0 + dur);
    const v = o.vol == null ? 0.3 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(sfxBus);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  let noiseBuf = null;
  function noise(dur, opts) {
    if (!soundOn || !ensure()) return;
    const o = opts || {};
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = o.filter || 'bandpass'; f.frequency.value = o.freq || 1200; f.Q.value = o.q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol || 0.2, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(sfxBus);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);

  const sfx = {
    click() { tone(660, 0.05, { type: 'square', vol: 0.12 }); },
    move() {},
    catch(combo) {
      const base = 72 + Math.min(combo, 12);
      tone(NOTE(base), 0.07, { type: 'square', vol: 0.2 });
      tone(NOTE(base + 7), 0.11, { type: 'square', vol: 0.2, delay: 0.06 });
    },
    pair() { [76, 79, 84].forEach((n, i) => tone(NOTE(n), 0.1, { type: 'triangle', vol: 0.3, delay: i * 0.07 })); },
    wrong() {
      tone(220, 0.22, { type: 'sawtooth', vol: 0.14, slide: 110 });
      noise(0.12, { freq: 500, vol: 0.12 });
    },
    combo(mult) { const top = mult >= 5 ? 88 : 84; [72, 76, 79, top].forEach((n, i) => tone(NOTE(n), 0.1, { type: 'square', vol: 0.16, delay: i * 0.055 })); },
    count() { tone(NOTE(84), 0.03, { type: 'square', vol: 0.05 }); },
    intro() { tone(NOTE(67), 0.1, { type: 'triangle', vol: 0.22 }); tone(NOTE(72), 0.16, { type: 'triangle', vol: 0.22, delay: 0.12 }); },
    bonus() { [72, 76, 79, 84, 88].forEach((n, i) => tone(NOTE(n), 0.09, { type: 'triangle', vol: 0.3, delay: i * 0.06 })); },
    target() { tone(NOTE(79), 0.08, { type: 'triangle', vol: 0.25 }); tone(NOTE(84), 0.14, { type: 'triangle', vol: 0.25, delay: 0.09 }); },
    gull() {
      tone(1100, 0.12, { type: 'square', vol: 0.08, slide: 700 });
      tone(1000, 0.16, { type: 'square', vol: 0.08, slide: 600, delay: 0.14 });
      noise(0.2, { freq: 2500, q: 2, vol: 0.06 });
    },
    steal() { noise(0.15, { freq: 3000, q: 3, vol: 0.08 }); tone(500, 0.15, { type: 'triangle', vol: 0.15, slide: 900 }); },
    splash() { noise(0.18, { freq: 900, q: 0.7, vol: 0.05, filter: 'lowpass' }); },
    pause() { tone(NOTE(67), 0.08, { type: 'triangle', vol: 0.2 }); tone(NOTE(60), 0.12, { type: 'triangle', vol: 0.2, delay: 0.08 }); },
    resume() { tone(NOTE(60), 0.08, { type: 'triangle', vol: 0.2 }); tone(NOTE(67), 0.12, { type: 'triangle', vol: 0.2, delay: 0.08 }); },
    win() { [60, 64, 67, 72, 67, 72, 76].forEach((n, i) => tone(NOTE(n), i === 6 ? 0.4 : 0.12, { type: 'square', vol: 0.16, delay: i * 0.11 })); },
    lose() { [67, 64, 60, 55].forEach((n, i) => tone(NOTE(n), 0.2, { type: 'triangle', vol: 0.25, delay: i * 0.16 })); }
  };

  /* ---------- Music: a short, calm loop (C major pentatonic) ---------- */
  const BPM = 104, STEP = 60 / BPM / 2; // eighth notes
  // 32 steps. 0 = rest.
  const LEAD = [72, 0, 76, 0, 79, 0, 76, 74, 72, 0, 69, 0, 67, 0, 0, 0,
    69, 0, 72, 0, 74, 0, 76, 79, 76, 0, 74, 0, 72, 0, 0, 0];
  const BASS = [48, 0, 0, 0, 55, 0, 0, 0, 45, 0, 0, 0, 52, 0, 0, 0,
    41, 0, 0, 0, 48, 0, 0, 0, 43, 0, 0, 0, 43, 0, 47, 0];
  function scheduleNote(n, t, type, len, vol) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = NOTE(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(g); g.connect(musicBus); osc.start(t); osc.stop(t + len + 0.02);
  }
  function tick() {
    while (nextNoteTime < ctx.currentTime + 0.12) {
      const i = step % LEAD.length;
      if (LEAD[i]) scheduleNote(LEAD[i], nextNoteTime, 'square', STEP * 1.6, 0.18);
      if (BASS[i]) scheduleNote(BASS[i], nextNoteTime, 'triangle', STEP * 3.5, 0.5);
      if (i % 4 === 2) { // soft shaker
        const src = ctx.createBufferSource();
        if (!noiseBuf) noise(0.001, { vol: 0.0001 });
        if (noiseBuf) {
          src.buffer = noiseBuf;
          const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6000;
          const g = ctx.createGain(); g.gain.setValueAtTime(0.12, nextNoteTime); g.gain.exponentialRampToValueAtTime(0.0001, nextNoteTime + 0.05);
          src.connect(f); f.connect(g); g.connect(musicBus); src.start(nextNoteTime); src.stop(nextNoteTime + 0.06);
        }
      }
      nextNoteTime += STEP; step++;
    }
  }
  function startMusic() {
    musicWanted = true;
    if (!musicOn || musicTimer || !ensure()) return;
    nextNoteTime = ctx.currentTime + 0.05;
    musicTimer = setInterval(tick, 30);
  }
  function stopMusic() {
    musicWanted = false;
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  }

  root.TPAudio = {
    ensure, sfx,
    startMusic, stopMusic,
    setSound(on) { soundOn = !!on; },
    setMusic(on) {
      musicOn = !!on;
      if (!musicOn && musicTimer) { clearInterval(musicTimer); musicTimer = null; }
      if (musicOn && musicWanted) startMusic();
    },
    get soundOn() { return soundOn; },
    get musicOn() { return musicOn; }
  };
})(typeof self !== 'undefined' ? self : this);
