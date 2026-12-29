// Anonymous login form only. Never store cookies, session state or account data.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, 'login-baselines', process.platform);
const url = 'http://127.0.0.1:43140/login';
async function run() {
  const record = process.argv.includes('--record');
  if (record) fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let changes = 0;
  try {
    for (const width of [360, 768, 1366]) {
      const ctx = await browser.newContext({
        locale: 'tr-TR',
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
        deviceScaleFactor: 1,
        hasTouch: width < 1000,
      });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.locator('#email').waitFor();
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
        });
        assert.equal(page.url(), url);
        assert(
          await page
            .locator('form input')
            .evaluateAll(
              (fields) => fields.length > 0 && fields.every((x) => !x.value),
            ),
        );
        assert(
          await page.evaluate(
            () =>
              matchMedia('(prefers-reduced-motion: reduce)').matches &&
              getComputedStyle(document.documentElement).scrollBehavior ===
                'auto',
          ),
        );
        const target = path.join(dir, width + '-' + colorScheme + '.png');
        const shot = await page
          .locator('form')
          .screenshot({ animations: 'disabled', caret: 'hide' });
        if (record) fs.writeFileSync(target, shot, { flag: 'wx' });
        else if (!fs.readFileSync(target).equals(shot)) {
          changes++;
          console.log('DIFF', width, colorScheme);
        }
      }
      await ctx.close();
    }
    console.log(
      'Chrome',
      browser.version(),
      record ? 'recorded' : 'compared',
      6,
      'differences',
      changes,
    );
    assert.equal(changes, 0);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error('Visual run failed', e.name, e.code);
  process.exitCode = 1;
});
