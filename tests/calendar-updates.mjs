import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { chromium } from 'playwright';

const cacheCode = await readFile(new URL('../public/snooker-calendar/score-cache.js', import.meta.url), 'utf8');
const updateCode = await readFile(new URL('../public/calendar-updates.js', import.meta.url), 'utf8');
const record = (time, home = 'Ding Junhui') => ({ fetchedAt: time, matches: [{ home, away: 'Judd Trump' }] });

test('public score cache keeps the newest event, preserves absent events, and tolerates unavailable storage', () => {
  const storage = new Map();
  const context = { window: {}, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } };
  vm.runInNewContext(cacheCode, context);
  const api = context.window.CueScoreCache;
  const old = { version: 1, events: { uk: record('2026-11-29T12:00:00Z'), northern: record('2026-10-25T12:00:00Z') } };
  const fresh = { version: 1, events: { uk: record('2026-11-30T12:00:00Z', 'Mark Selby') } };
  api.save(fresh);
  const merged = api.merge(old, api.read(), { version: 1, events: {} });
  assert.equal(merged.events.uk.matches[0].home, 'Mark Selby');
  assert.ok(merged.events.northern);
  api.save(old);
  assert.equal(api.read().events.uk.fetchedAt, fresh.events.uk.fetchedAt);
  context.localStorage.getItem = () => { throw Error('storage disabled'); };
  context.localStorage.setItem = () => { throw Error('quota'); };
  assert.equal(api.read(), null);
  assert.doesNotThrow(() => api.save(fresh));
});

test('version update waits for complete publication, protects edits, reloads once, and restores state', async () => {
  const browser = await chromium.launch({ executablePath: process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined, headless: true });
  const oldVersion = 'a'.repeat(24), newVersion = 'b'.repeat(24);
  try {
    for (const protect of [false, true]) {
      const page = await browser.newPage();
      let released = false, complete = false, requests = 0;
      const html = version => `<!doctype html><meta charset="UTF-8"><meta name="calendar-version" content="${version}"><title>Calendar</title><input aria-label="日程名称"><script>window.addEventListener('calendar-before-update',e=>e.detail.selected='uk');window.addEventListener('calendar-after-update',e=>window.restored=e.detail.selected)</script><script>${updateCode}</script>`;
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('calendar-version.json')) return route.fulfill({ json: { schema: 1, pages: { 'snooker-calendar/index.html': { version: released ? newVersion : oldVersion } } } });
        if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
        requests++;
        return route.fulfill({ contentType: 'text/html', body: html(url.searchParams.has('_calendarVersion') && complete ? newVersion : oldVersion) });
      });
      await page.goto('http://calendar.test/officialwebsite/snooker-calendar/index.html?theme=neon#uk');
      if (protect) await page.locator('input').fill('尚未保存');
      released = true;
      await page.evaluate(() => dispatchEvent(new Event('focus')));
      await page.waitForTimeout(150);
      assert.ok(!page.url().includes('_calendarVersion'));
      complete = true;
      await page.evaluate(() => dispatchEvent(new Event('focus')));
      if (protect) {
        await page.getByRole('button', { name: '新版已就绪，点击更新' }).waitFor();
        assert.equal(await page.getByLabel('日程名称').inputValue(), '尚未保存');
        await page.getByRole('button', { name: '新版已就绪，点击更新' }).click();
      }
      await page.waitForURL(url => url.searchParams.get('_calendarVersion') === newVersion);
      assert.equal(new URL(page.url()).searchParams.get('theme'), 'neon');
      assert.equal(new URL(page.url()).hash, '#uk');
      assert.equal(await page.evaluate(() => window.restored), 'uk');
      const before = requests;
      await page.evaluate(() => dispatchEvent(new Event('focus')));
      await page.waitForTimeout(150);
      assert.equal(requests, before);
      await page.close();
    }
    const page = await browser.newPage();
    await page.route('**/*', route => route.request().url().includes('calendar-version.json')
      ? route.fulfill({ status: 503, body: 'offline' })
      : route.fulfill({ contentType: 'text/html', body: `<meta name="calendar-version" content="${oldVersion}"><script>${updateCode}</script>` }));
    await page.goto('http://calendar.test/officialwebsite/snooker-calendar/index.html');
    await page.waitForTimeout(150);
    assert.ok(!page.url().includes('_calendarVersion'));
  } finally { await browser.close(); }
});
