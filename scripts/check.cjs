#!/usr/bin/env node
/*
  Tideline brand check
  --------------------
  Opens each page in Chromium (Playwright) at desktop (1280px) and phone
  (390px) widths and fails if:
    1. any visible text is below WCAG AA contrast
       (4.5:1 normal text, 3:1 for 24px+ or 18.66px+ bold),
    2. any form control's border is below 3:1 against its background,
    3. the page scrolls sideways on a phone,
    4. a stylesheet uses a --tl-* variable that tokens.css doesn't define,
    5. a project stylesheet other than tokens.css contains a raw hex color.

  Usage:
    node scripts/check.cjs                       # index.html + directions/*.html
    node scripts/check.cjs page.html other.html  # specific pages
    node scripts/check.cjs --shots out/          # also save screenshots

  Needs Playwright: npm install --save-dev playwright && npx playwright install chromium
*/
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
let shots = null;
const pages = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--shots') shots = path.resolve(args[++i]);
  else pages.push(args[i]);
}
if (!pages.length) {
  pages.push('index.html');
  const dir = path.join(root, 'directions');
  if (fs.existsSync(dir)) fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort().forEach(f => pages.push('directions/' + f));
}
if (shots) fs.mkdirSync(shots, { recursive: true });

const WIDTHS = [1280, 390];
let failures = 0;
function fail(msg) { failures++; console.log('  FAIL ' + msg); }

// 5. Raw hex colors outside tokens.css (project stylesheets in the repo root only).
function checkHex() {
  console.log('Stylesheets');
  const files = fs.readdirSync(root).filter(f => f.endsWith('.css') && f !== 'tokens.css');
  for (const f of files) {
    const css = fs.readFileSync(path.join(root, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/url\([^)]*\)/g, '');
    const hits = css.match(/#[0-9a-fA-F]{3,8}\b/g);
    if (hits) fail(`${f} uses raw hex colors (${[...new Set(hits)].join(', ')}). Use --tl- tokens.`);
    else console.log(`  ok   ${f}: no raw hex colors`);
  }
}

async function checkPage(browser, rel) {
  const file = path.resolve(root, rel);
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto('file://' + file, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const parse = c => { const m = c.match(/[\d.]+/g); return m ? m.map(Number) : null; };
      const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const bgOf = el => {
        for (let e = el; e; e = e.parentElement) {
          const c = parse(getComputedStyle(e).backgroundColor);
          if (c && (c.length < 4 || c[3] > 0.5)) return c;
        }
        return [255, 255, 255];
      };
      const visible = el => {
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        return !el.closest('details:not([open]) > :not(summary)');
      };
      const text = [], controls = [];
      let checked = 0;
      const seen = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const t = walker.currentNode;
        if (!t.textContent.trim()) continue;
        const el = t.parentElement;
        if (!el || seen.has(el) || el.closest('svg, script, style, noscript, title')) continue;
        seen.add(el);
        if (!visible(el)) continue;
        const cs = getComputedStyle(el);
        const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
        const need = (size >= 24 || (bold && size >= 18.66)) ? 3 : 4.5;
        const r = ratio(parse(cs.color), bgOf(el));
        checked++;
        if (r < need) text.push(`${r.toFixed(2)}:1 (needs ${need}) "${t.textContent.trim().slice(0, 50)}" ${cs.color} on rgb(${bgOf(el).slice(0, 3).join(', ')})`);
      }
      // Control borders (text inputs, selects, textareas).
      document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea').forEach(el => {
        if (!visible(el)) return;
        const cs = getComputedStyle(el);
        if (parseFloat(cs.borderTopWidth) === 0) return;
        const r = ratio(parse(cs.borderTopColor), bgOf(el.parentElement));
        if (r < 3) controls.push(`${r.toFixed(2)}:1 border on #${el.id || el.name || el.tagName}`);
      });
      // Undefined --tl-* tokens.
      const used = new Set();
      for (const sheet of document.styleSheets) {
        let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
        for (const rule of rules) (rule.cssText.match(/var\(--tl-[a-z0-9-]+/g) || []).forEach(v => used.add(v.slice(4)));
      }
      document.querySelectorAll('[style]').forEach(el => (el.getAttribute('style').match(/var\(--tl-[a-z0-9-]+/g) || []).forEach(v => used.add(v.slice(4))));
      const rootCs = getComputedStyle(document.documentElement);
      const missing = [...used].filter(v => !rootCs.getPropertyValue(v).trim());
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      return { checked, text, controls, missing, overflow };
    });
    console.log(`${rel} @ ${width}px: ${r.checked} text elements checked`);
    r.text.forEach(m => fail('contrast ' + m));
    r.controls.forEach(m => fail('control ' + m));
    if (width === WIDTHS[0]) r.missing.forEach(m => fail('undefined token ' + m));
    if (r.overflow > 1) fail(`page scrolls sideways by ${r.overflow}px at ${width}px wide`);
    if (!r.text.length && !r.controls.length && r.overflow <= 1) console.log('  ok   contrast, controls and width');
    if (shots) await page.screenshot({ path: path.join(shots, rel.replace(/[\\/]/g, '_').replace('.html', '') + `-${width}.png`), fullPage: true });
    await page.close();
  }
}

(async () => {
  checkHex();
  const browser = await chromium.launch();
  for (const p of pages) await checkPage(browser, p);
  await browser.close();
  console.log(failures ? `\n${failures} problem(s) found.` : '\nAll checks passed.');
  process.exit(failures ? 1 : 0);
})();
