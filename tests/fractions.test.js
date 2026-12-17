/* Every fraction answer in the game is checked here.
   Run with: npm test   (uses Node's built-in test runner, no installs) */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/fractions.js');
const { F, str } = T;

/* An independent checker that uses decimals-free rational maths written
   differently from the game code (common denominator by multiplication). */
function value(f) { return [f.n, f.d]; }
function eq(a, b) { return a.n * b.d === b.n * a.d; }
function gt(a, b) { return a.n * b.d > b.n * a.d; }
function sumIs(a, b, t) { return (a.n * b.d + b.n * a.d) * t.d === t.n * a.d * b.d; }

test('basic arithmetic', () => {
  assert.equal(T.gcd(12, 8), 4);
  assert.equal(T.lcm(4, 6), 12);
  assert.deepEqual(T.simplify(F(6, 8)), F(3, 4));
  assert.ok(T.equal(F(1, 2), F(4, 8)));
  assert.ok(!T.equal(F(3, 8), F(1, 2)));
  assert.equal(T.compare(F(3, 5), F(1, 2)), 1);
  assert.equal(T.compare(F(3, 8), F(3, 5)), -1);
  assert.equal(T.compare(F(2, 6), F(1, 3)), 0);
  assert.deepEqual(T.add(F(2, 8), F(3, 8)), F(5, 8));
  assert.deepEqual(T.toDenom(F(1, 2), 8), F(4, 8));
  assert.equal(T.toDenom(F(1, 3), 8), null);
  assert.equal(T.words(F(1, 2)), '1 half');
  assert.equal(T.words(F(3, 8)), '3 eighths');
});

test('brief examples for level 1: target 1/2 catches 2/4, 3/6 and 4/8', () => {
  const m = T.MODES.equivalent;
  const t = F(1, 2);
  for (const s of [F(2, 4), F(3, 6), F(4, 8), F(5, 10), F(6, 12), F(1, 2)]) assert.ok(m.judge(s, t).ok, str(s));
  for (const s of [F(1, 3), F(2, 3), F(3, 8), F(5, 8), F(2, 5), F(3, 4)]) assert.ok(!m.judge(s, t).ok, str(s));
});

test('equivalent: judge agrees with cross-multiplication for every target and every shell', () => {
  const m = T.MODES.equivalent;
  for (const t of T.EQ_TARGETS) for (const s of T.ALL_PROPER) {
    assert.equal(m.judge(s, t).ok, eq(s, t), `${str(s)} vs ${str(t)}`);
  }
});

test('compare: judge agrees for every target and every shell, equal is not greater', () => {
  const m = T.MODES.compare;
  for (const t of T.CMP_TARGETS) for (const s of T.ALL_PROPER) {
    assert.equal(m.judge(s, t).ok, gt(s, t), `${str(s)} > ${str(t)}`);
  }
  assert.equal(m.judge(F(4, 8), F(1, 2)).reason, 'equalNotGreater');
});

test('add: judge only accepts like denominators that add up exactly', () => {
  const m = T.MODES.add;
  for (const d of T.ADD_DENOMS) for (let tn = 2; tn < d; tn++) {
    const t = F(tn, d);
    for (const s of T.ALL_PROPER) {
      // First shell: must be same denominator and smaller than the target.
      const first = m.judge(s, t, { held: null }).ok;
      assert.equal(first, s.d === d && s.n < tn, `first ${str(s)} for ${str(t)}`);
      // Second shell for every possible held first part.
      for (let hn = 1; hn < tn; hn++) {
        const held = F(hn, d);
        const second = m.judge(s, t, { held }).ok;
        assert.equal(second, s.d === d && sumIs(held, s, t), `${str(held)} + ${str(s)} = ${str(t)}`);
      }
    }
  }
});

/* The generators must only ever produce proper fractions with grade 4/5
   denominators, a good share of matches, and, in add mode, never a shell
   that is mathematically right but would be marked wrong. */
function runGenerators(seed, rounds) {
  const r = T.rng(seed);
  const stats = { equivalent: [0, 0], compare: [0, 0], add: [0, 0] };
  for (let i = 0; i < rounds; i++) {
    // equivalent
    let t = T.MODES.equivalent.makeTarget(r, i ? T.EQ_TARGETS[i % T.EQ_TARGETS.length] : null);
    for (let k = 0; k < 20; k++) {
      const s = T.MODES.equivalent.spawn(r, t);
      assert.ok(T.isProper(s) && T.DENOMS.includes(s.d), 'proper ' + str(s));
      const ok = T.MODES.equivalent.judge(s, t).ok;
      assert.equal(ok, eq(s, t));
      stats.equivalent[ok ? 0 : 1]++;
    }
    // compare
    t = T.MODES.compare.makeTarget(r);
    for (let k = 0; k < 20; k++) {
      const s = T.MODES.compare.spawn(r, t);
      assert.ok(T.isProper(s) && T.DENOMS.includes(s.d), 'proper ' + str(s));
      const ok = T.MODES.compare.judge(s, t).ok;
      assert.equal(ok, gt(s, t));
      stats.compare[ok ? 0 : 1]++;
    }
    // add, with a real held state
    t = T.MODES.add.makeTarget(r);
    assert.ok(t.n >= 2 && t.n < t.d && T.ADD_DENOMS.includes(t.d), 'target ' + str(t));
    const onScreen = [];
    let held = null;
    for (let k = 0; k < 40; k++) {
      const s = T.MODES.add.spawn(r, t, { held });
      assert.ok(T.isProper(s) && T.DENOMS.includes(s.d), 'proper ' + str(s));
      onScreen.push(s);
      // Every shell that could still be on screen must be judged the same
      // by the like-denominator rule and by true arithmetic.
      for (const x of onScreen) {
        const ok = T.MODES.add.judge(x, t, { held }).ok;
        const truth = held ? sumIs(held, x, t) : (gt(t, x) && x.d === t.d);
        if (!held && x.d !== t.d) assert.ok(!gt(t, x), `trap ${str(x)} must not be smaller than ${str(t)}`);
        assert.equal(ok, truth, `${held ? str(held) + ' + ' : ''}${str(x)} for ${str(t)}`);
      }
      const ok = T.MODES.add.judge(s, t, { held }).ok;
      stats.add[ok ? 0 : 1]++;
      if (!held && ok && k > 10) held = s; // pick up a first part partway through
    }
  }
  return stats;
}

test('generators: 300 seeded rounds produce valid shells and enough matches', () => {
  for (const seed of [1, 7, 42, 2026, 99999]) {
    const stats = runGenerators(seed, 60);
    for (const [mode, [good, bad]] of Object.entries(stats)) {
      const share = good / (good + bad);
      assert.ok(share > 0.3 && share < 0.75, `${mode} match share ${share.toFixed(2)} (seed ${seed})`);
    }
  }
});

test('every target has at least 2 matching shells that look different', () => {
  for (const t of T.EQ_TARGETS) {
    const forms = T.equivalentForms(t);
    assert.ok(forms.length >= 2, str(t));
    forms.forEach(f => assert.ok(eq(f, t)));
  }
  for (const t of T.CMP_TARGETS) assert.ok(T.ALL_PROPER.some(f => gt(f, t)), str(t));
});

test('review sentences are one sentence, start with "Not quite" and state true facts', () => {
  const cases = [
    { mode: 'equivalent', shell: F(3, 8), target: F(1, 2), expect: /in eighths, 1\/2 is 4\/8/ },
    { mode: 'equivalent', shell: F(2, 5), target: F(1, 3), expect: /in fifteenths, 2\/5 is 6\/15 and 1\/3 is 5\/15/ },
    { mode: 'compare', shell: F(4, 8), target: F(1, 2), expect: /equal to 1\/2, not greater/ },
    { mode: 'compare', shell: F(2, 5), target: F(3, 5), expect: /2 parts is fewer than 3/ },
    { mode: 'compare', shell: F(3, 8), target: F(3, 5), expect: /eighths are smaller pieces than fifths/ },
    { mode: 'compare', shell: F(1, 3), target: F(1, 2), expect: /halves|sixths/ },
    { mode: 'add', reason: 'sumWrong', held: F(2, 8), shell: F(4, 8), target: F(5, 8), expect: /2\/8 \+ 4\/8 = 6\/8, not 5\/8, so you needed 3\/8/ },
    { mode: 'add', reason: 'diffDenom', held: F(2, 8), shell: F(3, 4), target: F(5, 8), expect: /fourths.*eighths/ },
    { mode: 'add', reason: 'tooBig', held: null, shell: F(7, 8), target: F(5, 8), expect: /already more than 5\/8/ },
    { mode: 'add', reason: 'wholeTarget', held: null, shell: F(5, 8), target: F(5, 8), expect: /whole target/ }
  ];
  for (const c of cases) {
    const s = T.explain(c);
    assert.match(s, /^Not quite: /);
    assert.match(s, c.expect, s);
    assert.equal((s.match(/\.\s/g) || []).length, 0, 'one sentence: ' + s);
    assert.ok(!s.includes('!'), 'no exclamation marks');
  }
  // Every sentence generated for every possible miss is true: check the numbers it quotes.
  for (const t of T.EQ_TARGETS) for (const s of T.ALL_PROPER) if (!eq(s, t)) {
    const line = T.explain({ mode: 'equivalent', shell: s, target: t });
    const pairs = [...line.matchAll(/(\d+)\/(\d+) is (\d+)\/(\d+)/g)];
    assert.ok(pairs.length >= 1, line);
    for (const p of pairs) assert.ok(eq(F(+p[1], +p[2]), F(+p[3], +p[4])), line);
  }
  for (const t of T.CMP_TARGETS) for (const s of T.ALL_PROPER) if (!gt(s, t)) {
    const line = T.explain({ mode: 'compare', shell: s, target: t });
    for (const p of line.matchAll(/(\d+)\/(\d+) is (\d+)\/(\d+)/g)) assert.ok(eq(F(+p[1], +p[2]), F(+p[3], +p[4])), line);
  }
});

test('levels: 4 levels, level 4 mixes all 3 rules and has the seagull', () => {
  assert.equal(T.LEVELS.length, 4);
  assert.deepEqual(T.LEVELS[3].modes, ['equivalent', 'compare', 'add']);
  assert.ok(T.LEVELS[3].gull);
  T.LEVELS.forEach(l => l.modes.forEach(m => assert.ok(T.MODES[m] && l.perTarget[m] > 0)));
});

test('every rule shown in the top bar is short enough for its fixed 2-line slot', () => {
  const rules = [];
  T.EQ_TARGETS.forEach(t => rules.push(T.MODES.equivalent.rule(t)));
  T.CMP_TARGETS.forEach(t => rules.push(T.MODES.compare.rule(t)));
  T.ADD_DENOMS.forEach(d => { for (let n = 2; n < d; n++) { const t = F(n, d); rules.push(T.MODES.add.rule(t, { held: null })); for (let h = 1; h < n; h++) rules.push(T.MODES.add.rule(t, { held: F(h, d) })); } });
  const longest = rules.reduce((a, b) => (b.length > a.length ? b : a));
  assert.ok(longest.length <= 40, 'longest rule: ' + longest); // the browser test checks it fits 2 lines at every size
  rules.forEach(r => assert.ok(!r.includes('!')));
});

test('every intro example follows its rule', () => {
  const parse = x => { const [n, d] = x.split('/').map(Number); return F(n, d); };
  for (const t of T.EQ_TARGETS) {
    const m = T.example('equivalent', t).match(/^For example, (\d+\/\d+) is equal to (\d+\/\d+)\.$/);
    assert.ok(m, 'equivalent example for ' + str(t));
    const f = parse(m[1]);
    assert.ok(eq(f, t) && f.d !== t.d && f.n < f.d, str(f) + ' = ' + str(t));
    assert.equal(m[2], str(t));
  }
  for (const t of T.CMP_TARGETS) {
    const m = T.example('compare', t).match(/^For example, (\d+\/\d+) is greater than (\d+\/\d+)\.$/);
    assert.ok(m, 'compare example for ' + str(t));
    const f = parse(m[1]);
    assert.ok(gt(f, t) && f.n < f.d && T.DENOMS.includes(f.d), str(f) + ' > ' + str(t));
  }
  for (const d of T.ADD_DENOMS) for (let n = 2; n < d; n++) {
    const t = F(n, d);
    const m = T.example('add', t).match(/^For example, (\d+\/\d+) \+ (\d+\/\d+) = (\d+\/\d+)\.$/);
    assert.ok(m, 'add example for ' + str(t));
    const a = parse(m[1]), b = parse(m[2]);
    assert.ok(a.d === d && b.d === d && a.n > 0 && b.n > 0 && sumIs(a, b, t), str(a) + ' + ' + str(b) + ' = ' + str(t));
    assert.equal(m[3], str(t));
  }
});

test('level card examples are true', () => {
  const pairs = T.LEVELS.map(l => l.blurb);
  assert.match(pairs[0], /like 2\/4 for 1\/2/); assert.ok(eq(F(2, 4), F(1, 2)));
  assert.match(pairs[1], /like 3\/4 for 1\/2/); assert.ok(gt(F(3, 4), F(1, 2)));
  assert.match(pairs[2], /like 1\/4 and 2\/4 for 3\/4/); assert.ok(sumIs(F(1, 4), F(2, 4), F(3, 4)));
});
