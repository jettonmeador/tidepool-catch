/* Tidepool Catch · fraction rules
   ------------------------------------------------------------------
   Everything that decides whether a shell is a match lives here, so
   the tests in tests/fractions.test.js can check every answer.
   Works as a classic browser script (window.TPFractions) and as a
   CommonJS module for Node tests. No DOM access. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TPFractions = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Grade 4 and 5 denominators (CCSS 4.NF uses 2, 3, 4, 5, 6, 8, 10, 12, 100). */
  const DENOMS = [2, 3, 4, 5, 6, 8, 10, 12];

  /* ---------- Basic arithmetic (integers only, no floating point) ---------- */
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { const t = a % b; a = b; b = t; } return a; }
  function lcm(a, b) { return (a / gcd(a, b)) * b; }
  function F(n, d) { return { n, d }; }
  function simplify(f) { const g = gcd(f.n, f.d) || 1; return F(f.n / g, f.d / g); }
  /** -1, 0 or 1, by cross-multiplying. */
  function compare(a, b) { const l = a.n * b.d, r = b.n * a.d; return l < r ? -1 : l > r ? 1 : 0; }
  function equal(a, b) { return compare(a, b) === 0; }
  function sameForm(a, b) { return a.n === b.n && a.d === b.d; }
  function add(a, b) { const d = lcm(a.d, b.d); return F(a.n * (d / a.d) + b.n * (d / b.d), d); }
  function sub(a, b) { const d = lcm(a.d, b.d); return F(a.n * (d / a.d) - b.n * (d / b.d), d); }
  function str(f) { return f.n + '/' + f.d; }
  function isProper(f) { return f.n >= 1 && f.n < f.d; }
  /** Rewrite f with denominator d, or null if that isn't a whole-number numerator. */
  function toDenom(f, d) { const n = f.n * d; return n % f.d === 0 ? F(n / f.d, d) : null; }

  /* ---------- Words, for screen readers and sentences ---------- */
  const DEN_WORDS = { 2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['fourth', 'fourths'], 5: ['fifth', 'fifths'],
    6: ['sixth', 'sixths'], 8: ['eighth', 'eighths'], 10: ['tenth', 'tenths'], 12: ['twelfth', 'twelfths'],
    15: ['fifteenth', 'fifteenths'], 20: ['twentieth', 'twentieths'], 24: ['twenty-fourth', 'twenty-fourths'],
    30: ['thirtieth', 'thirtieths'], 40: ['fortieth', 'fortieths'], 60: ['sixtieth', 'sixtieths'] };
  function denomWord(d, plural) {
    const w = DEN_WORDS[d];
    if (w) return plural ? w[1] : w[0];
    return plural ? d + 'ths' : d + 'th';
  }
  /** "3 eighths", "1 half" */
  function words(f) { return f.n + ' ' + denomWord(f.d, f.n !== 1); }

  /* ---------- Seeded random numbers (mulberry32) ---------- */
  function rng(seed) {
    let s = seed >>> 0;
    const next = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)); // inclusive
    next.pick = arr => arr[Math.floor(next() * arr.length)];
    next.chance = p => next() < p;
    return next;
  }

  /** Every proper fraction with a grade 4/5 denominator, unsimplified forms included. */
  const ALL_PROPER = [];
  DENOMS.forEach(d => { for (let n = 1; n < d; n++) ALL_PROPER.push(F(n, d)); });

  /* =====================================================================
     Modes. Each mode has:
       makeTarget(r)                -> target fraction
       judge(shell, target, state)  -> { ok, reason }
       spawn(r, target, state)      -> a shell fraction (generator, biased toward good ones)
     state is only used by "add" ({ held: fraction|null }).
     ===================================================================== */

  /* ---------- 1. Equivalent fractions ---------- */
  const EQ_TARGETS = [F(1, 2), F(1, 3), F(2, 3), F(1, 4), F(3, 4), F(2, 5), F(3, 5), F(5, 6)];
  function equivalentForms(t) {
    return DENOMS.map(d => toDenom(t, d)).filter(Boolean);
  }
  const equivalent = {
    id: 'equivalent',
    makeTarget(r, prev) {
      // Start with 1/2, as in the design brief, then move through the list.
      if (!prev) return F(1, 2);
      const options = EQ_TARGETS.filter(t => !sameForm(t, prev));
      return r.pick(options);
    },
    rule(t) { return 'Catch shells equal to ' + str(t); },
    judge(s, t) {
      return equal(s, t) ? { ok: true, reason: 'equal' } : { ok: false, reason: 'notEqual' };
    },
    spawn(r, t) {
      const forms = equivalentForms(t);
      if (r.chance(0.45)) {
        // Prefer forms that look different from the target.
        const different = forms.filter(f => !sameForm(f, t));
        return r.pick(different.length && r.chance(0.85) ? different : forms);
      }
      // Near miss: an equivalent form with the numerator nudged by 1,
      // or a fraction that shares the numerator or denominator.
      for (let tries = 0; tries < 30; tries++) {
        let f;
        if (r.chance(0.6)) {
          const base = r.pick(forms);
          f = F(base.n + (r.chance(0.5) ? 1 : -1), base.d);
        } else {
          f = r.pick(ALL_PROPER);
        }
        if (isProper(f) && !equal(f, t)) return f;
      }
      return F(t.n === 1 && t.d > 2 ? 2 : 1, t.d === 2 ? 3 : t.d); // fallback, never equal
    }
  };

  /* ---------- 2. Compare: catch shells greater than the target ---------- */
  const CMP_TARGETS = [F(1, 2), F(1, 3), F(2, 3), F(1, 4), F(3, 4), F(2, 5), F(3, 5), F(3, 8), F(5, 8), F(3, 10), F(7, 10), F(5, 12)];
  const compareMode = {
    id: 'compare',
    makeTarget(r, prev) {
      const options = prev ? CMP_TARGETS.filter(t => !sameForm(t, prev)) : CMP_TARGETS;
      return r.pick(options);
    },
    rule(t) { return 'Catch shells greater than ' + str(t); },
    judge(s, t) {
      const c = compare(s, t);
      if (c > 0) return { ok: true, reason: 'greater' };
      return { ok: false, reason: c === 0 ? 'equalNotGreater' : 'less' };
    },
    spawn(r, t) {
      const tv = t.n / t.d;
      const near = ALL_PROPER.filter(f => Math.abs(f.n / f.d - tv) <= 0.34 && !sameForm(f, t));
      const good = near.filter(f => compare(f, t) > 0);
      const bad = near.filter(f => compare(f, t) < 0);
      const eq = near.filter(f => compare(f, t) === 0);
      const roll = r();
      if (roll < 0.45 && good.length) return r.pick(good);
      if (roll < 0.55 && eq.length) return r.pick(eq); // the "equal is not greater" trap
      if (bad.length) return r.pick(bad);
      return r.pick(good);
    }
  };

  /* ---------- 3. Add like denominators: catch 2 shells that add up to the target ----------
     Shells in this mode always use the target's denominator, except "trap" shells
     whose denominator is different AND whose value can't make a true sum. The
     tests check that the like-denominator rule and true arithmetic always agree. */
  const ADD_DENOMS = [4, 5, 6, 8, 10, 12];
  const addMode = {
    id: 'add',
    makeTarget(r, prev) {
      for (let tries = 0; tries < 50; tries++) {
        const d = r.pick(ADD_DENOMS);
        const n = r.int(2, d - 1);
        const t = F(n, d);
        if (!prev || !sameForm(t, prev)) return t;
      }
      return F(3, 4);
    },
    rule(t, state) {
      if (state && state.held) return 'You have ' + str(state.held) + '. Catch what makes ' + str(t);
      return 'Catch 2 shells that add to ' + str(t);
    },
    judge(s, t, state) {
      const held = state && state.held;
      if (s.d !== t.d) return { ok: false, reason: 'diffDenom' };
      if (!held) {
        if (s.n >= t.n) return { ok: false, reason: s.n === t.n ? 'wholeTarget' : 'tooBig' };
        return { ok: true, reason: 'firstPart' };
      }
      if (held.n + s.n === t.n) return { ok: true, reason: 'sumMatches' };
      return { ok: false, reason: 'sumWrong' };
    },
    spawn(r, t, state) {
      const held = state && state.held;
      const d = t.d;
      if (!held) {
        if (r.chance(0.6)) return F(r.int(1, t.n - 1), d);              // a usable first part
        if (t.n + 1 <= d - 1 && r.chance(0.6)) return F(r.int(t.n + 1, d - 1), d); // too big
        // Different-denominator trap: value at least the target, so it can never be part of a sum.
        const traps = ALL_PROPER.filter(f => f.d !== d && compare(f, t) >= 0);
        if (traps.length) return r.pick(traps);
        return F(r.int(1, t.n - 1), d);
      }
      const need = t.n - held.n;
      const roll = r();
      if (roll < 0.5) return F(need, d);                                     // the missing part
      if (roll < 0.8) {                                                      // a wrong numerator
        const options = [];
        for (let n = 1; n < d; n++) if (n !== need) options.push(n);
        return F(r.pick(options), d);
      }
      // Trap: right numerator, wrong denominator (and never a true complement).
      const missing = F(need, d);
      const traps = DENOMS.filter(x => x !== d && need < x).map(x => F(need, x)).filter(f => !equal(f, missing));
      if (traps.length) return r.pick(traps);
      return F(need === 1 ? 2 : 1, d);
    }
  };

  const MODES = { equivalent, compare: compareMode, add: addMode };

  /* ---------- Levels ---------- */
  const LEVELS = [
    { id: 1, name: 'Equal shells', short: 'Equivalent fractions', modes: ['equivalent'], goal: 15, perTarget: { equivalent: 5 }, gull: false,
      blurb: 'Catch shells equal to the target, like 2/4 for 1/2.' },
    { id: 2, name: 'Bigger catch', short: 'Compare fractions', modes: ['compare'], goal: 15, perTarget: { compare: 5 }, gull: false,
      blurb: 'Catch shells greater than the target, like 3/4 for 1/2.' },
    { id: 3, name: 'Two make one', short: 'Add like denominators', modes: ['add'], goal: 16, perTarget: { add: 2 }, gull: false,
      blurb: 'Catch 2 shells that add up to the target, like 1/4 and 2/4 for 3/4.' },
    { id: 4, name: 'Seagull showdown', short: 'Mixed boss round', modes: ['equivalent', 'compare', 'add'], goal: 20, perTarget: { equivalent: 4, compare: 4, add: 2 }, gull: true,
      blurb: 'All 3 rules take turns, and a seagull steals shells. Read the target each time.' }
  ];

  /* ---------- Intro card: 1 worked example for the current target ---------- */
  /** A short example that follows the rule, e.g. "For example, 2/4 is equal to 1/2." */
  function example(modeId, t) {
    if (modeId === 'equivalent') {
      const f = equivalentForms(t).find(x => x.d !== t.d);
      return f ? 'For example, ' + str(f) + ' is equal to ' + str(t) + '.' : '';
    }
    if (modeId === 'compare') {
      // A fraction with a different denominator, a clear step above the target, so the example teaches.
      const f = ALL_PROPER.find(x => x.d !== t.d && compare(x, t) > 0 && (x.n * t.d - t.n * x.d) * 6 >= x.d * t.d);
      return f ? 'For example, ' + str(f) + ' is greater than ' + str(t) + '.' : '';
    }
    if (modeId === 'add') {
      const a = F(1, t.d), b = F(t.n - 1, t.d);
      return 'For example, ' + str(a) + ' + ' + str(b) + ' = ' + str(t) + '.';
    }
    return '';
  }

  /* ---------- Review: one sentence on why a catch was a miss ---------- */
  function commonForms(a, b) {
    const d = lcm(a.d, b.d);
    return { d, a: F(a.n * d / a.d, d), b: F(b.n * d / b.d, d) };
  }
  function explain(miss) {
    const s = miss.shell, t = miss.target;
    switch (miss.mode) {
      case 'equivalent': {
        const m = toDenom(t, s.d);
        if (m) return 'Not quite: in ' + denomWord(s.d, true) + ', ' + str(t) + ' is ' + str(m) + ', so ' + str(s) + ' is not equal to it.';
        const c = commonForms(s, t);
        return 'Not quite: in ' + denomWord(c.d, true) + ', ' + str(s) + ' is ' + str(c.a) + ' and ' + str(t) + ' is ' + str(c.b) + ', so they are not equal.';
      }
      case 'compare': {
        const cmp = compare(s, t);
        if (cmp === 0) return 'Not quite: ' + str(s) + ' is equal to ' + str(t) + ', not greater than it.';
        if (s.d === t.d) return 'Not quite: both are ' + denomWord(s.d, true) + ', and ' + s.n + ' parts is fewer than ' + t.n + ', so ' + str(s) + ' is less.';
        if (s.n === t.n) return 'Not quite: ' + denomWord(s.d, true) + ' are smaller pieces than ' + denomWord(t.d, true) + ', so ' + str(s) + ' is less than ' + str(t) + '.';
        const c = commonForms(s, t);
        return 'Not quite: in ' + denomWord(c.d, true) + ', ' + str(s) + ' is ' + str(c.a) + ' and ' + str(t) + ' is ' + str(c.b) + ', so ' + str(s) + ' is less.';
      }
      case 'add': {
        const h = miss.held;
        if (miss.reason === 'diffDenom') return 'Not quite: ' + str(s) + ' is in ' + denomWord(s.d, true) + ', and this sum needs like denominators, so look for ' + denomWord(t.d, true) + '.';
        if (miss.reason === 'wholeTarget') return 'Not quite: ' + str(s) + ' is the whole target by itself, and you need 2 shells that add up to ' + str(t) + '.';
        if (miss.reason === 'tooBig') return 'Not quite: ' + str(s) + ' is already more than ' + str(t) + ', so there is no room for a second shell.';
        const sum = F(h.n + s.n, t.d);
        return 'Not quite: ' + str(h) + ' + ' + str(s) + ' = ' + str(sum) + ', not ' + str(t) + ', so you needed ' + str(F(t.n - h.n, t.d)) + '.';
      }
    }
    return 'Not quite.';
  }

  /* Short line for the in-game toast (keeps the same reasoning, fewer words). */
  function shortWhy(miss) {
    const s = miss.shell, t = miss.target;
    if (miss.mode === 'equivalent') return str(s) + ' is not equal to ' + str(t);
    if (miss.mode === 'compare') return compare(s, t) === 0 ? str(s) + ' is equal, not greater' : str(s) + ' is less than ' + str(t);
    if (miss.reason === 'diffDenom') return str(s) + ' has a different denominator';
    if (miss.reason === 'tooBig' || miss.reason === 'wholeTarget') return str(s) + ' leaves no room for a 2nd shell';
    return str(miss.held) + ' + ' + str(s) + ' is not ' + str(t);
  }

  return { DENOMS, ADD_DENOMS, ALL_PROPER, EQ_TARGETS, CMP_TARGETS, LEVELS, MODES,
    gcd, lcm, F, simplify, compare, equal, sameForm, add, sub, str, words, denomWord, isProper, toDenom,
    equivalentForms, rng, explain, shortWhy, example };
});
