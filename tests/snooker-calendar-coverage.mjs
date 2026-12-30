import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../public/', import.meta.url));
const server = http.createServer(async (req, res) => {
  const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname.replace(/^\/officialwebsite/, '')));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': ({ '.js': 'application/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.json': 'application/json' })[path.extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = process.env.COVERAGE_BASE || `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const report = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('cue-calendar-tour-v1', 'done'));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('account-entry.js')) return route.fulfill({ contentType: 'application/javascript', body: '' });
      if (['image', 'font', 'media'].includes(route.request().resourceType())) return route.abort();
      if (!process.env.COVERAGE_BASE && url.hostname !== '127.0.0.1') return route.abort();
      return route.continue();
    });
    await page.goto(base + '/officialwebsite/snooker-calendar/index.html?theme=neon&view=year', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.CUE_LIVE_SCORES && window.CueDrawModel);
    await page.waitForTimeout(200);
    const items = await page.evaluate(() => events.map(event => ({ id: event.id, name: event.name })));
    for (const item of items) {
      const result = await page.evaluate(id => {
        const event = events.find(event => event.id === id), data = window.CUE_LIVE_SCORES.events[id];
        if (!data) return { id, missingRecord: true };
        state.year = Number(event.start.slice(0, 4));
        const info = window.CueDrawModel.inspect(data);
        state.nav = 'favorites'; state.favorites = new Set([id]); state.expandedEvent = id;
        state.types.add(event.type); state.regions.add(event.region); state.statuses = new Set(['upcoming', 'live', 'ended']);
        if (info.hasGroups) state.matchBracketByEvent[id] = true;
        else delete state.matchBracketByEvent[id];
        render();
        const getPanel = () => document.querySelector(`[data-inline-event-id="${id}"]`) || document.querySelector('.inline-bracket');
        // Verify the initial Beijing date, then check coverage on the complete draw.
        const initial = getPanel();
        initial?.closest('details')?.setAttribute('open', '');
        const today = initial?.querySelector(`[data-draw-filter="day"][value="${TODAY}"]`);
        if (today) {
          if (today.getAttribute('aria-pressed') !== 'true' || !initial.querySelector('[data-draw-hit]')) {
            throw new Error(`${id}: today's draw was not selected`);
          }
          initial.querySelector('[data-draw-filter="day"][value=""]').click();
        }
        const graph = getPanel();
        const chartIds = new Set([...graph?.querySelectorAll('[data-live-match]') || []].map(node => node.dataset.liveMatch).filter(Boolean));
        const chartMissing = info.state === 'ready' ? info.matches.filter(match => !chartIds.has(match.id)).map(match => match.id) : [];
        const hasChart = Boolean(graph?.querySelector('.bracket-stage'));
        const advancementErrors = [];
        const columns = [...graph?.querySelectorAll('.bracket-round') || []].map(column => [...column.querySelectorAll('.bracket-match')]);
        for (let round = 1; round < columns.length; round++) columns[round].forEach((parent, slot) => {
          parent.querySelectorAll('.bracket-player > span').forEach((entrant, side) => {
            const child = columns[round - 1][slot * 2 + side];
            const advanced = child?.querySelector('.bracket-player.won > span') ||
              (child?.textContent.includes('首轮轮空') && child.querySelector('span'));
            if (advanced && advanced.textContent !== entrant.textContent) {
              advancementErrors.push([child.dataset.liveMatch, advanced.textContent, parent.dataset.liveMatch, entrant.textContent]);
            }
          });
        });
        state.matchBracketByEvent[id] = false; render();
        const panel = getPanel(); panel?.closest('details')?.setAttribute('open', '');
        const ids = [...panel?.querySelectorAll('[data-live-match]') || []].map(node => node.dataset.liveMatch).filter(Boolean);
        const found = new Set(ids);
        return { id, name: event.name, official: data.matches.length, state: info.state, hasChart,
          chartMissing, advancementErrors, list: found.size, missing: data.matches.filter(match => !found.has(match.id)).map(match => match.id),
          hidden: status(event) === 'ended' ? [...panel?.querySelectorAll('[data-live-match]') || []].filter(node => node.dataset.liveMatch && node.offsetParent === null).map(node => node.dataset.liveMatch) : [],
          notices: ids.filter(id => id.startsWith('confirmed-walkover:')).length,
          duplicates: ids.length - found.size, overflow: document.documentElement.scrollWidth > innerWidth };
      }, item.id);
      assert.equal(result.missingRecord, undefined, `${width}px ${item.id}: official snapshot missing`);
      assert.deepEqual(result.chartMissing, [], `${width}px ${item.id}: published knockout matches missing from chart`);
      assert.deepEqual(result.advancementErrors, [], `${width}px ${item.id}: winner does not match next-round entrant`);
      if (result.missing.length) console.log(JSON.stringify(await page.evaluate(() => ({ panel: document.querySelector('.inline-bracket')?.outerHTML.slice(0,1200), rows: [...document.querySelectorAll('.match-fixture,.knockout-match')].slice(0,2).map(node=>node.outerHTML.slice(0,450)) }))));
      assert.equal(result.missing.length, 0, `${width}px ${item.id}: ${result.missing.length} official matches missing from full list`);
      assert.equal(result.duplicates, 0, `${width}px ${item.id}: duplicate official matches`);
      assert.deepEqual(result.hidden, [], `${width}px ${item.id}: full historical fixtures remain hidden`);
      assert.equal(result.overflow, false, `${width}px ${item.id}: page overflow`);
      if (process.env.COVERAGE_SCREENSHOTS && ['german', 'league', 'tour', 'shanghai'].includes(item.id)) {
        if (['tour', 'shanghai'].includes(item.id)) await page.evaluate(id => { state.matchBracketByEvent[id] = true; render(); document.querySelector(`[data-inline-event-id="${id}"]`)?.closest('details')?.setAttribute('open', ''); }, item.id);
        await page.screenshot({ path: path.join(process.env.COVERAGE_SCREENSHOTS, `${item.id}-${width}.png`), fullPage: true });
        if (['tour', 'shanghai'].includes(item.id)) {
          await page.getByRole('button', { name: '返回比赛明细', exact: true }).click();
          await page.locator(`[data-inline-event-id="${item.id}"] .match-fixture`).first().waitFor();
        }
      }
      report.push({ width, ...result });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
if (process.env.COVERAGE_OUTPUT) await writeFile(process.env.COVERAGE_OUTPUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ events: report.length / 2, officialMatches: report.filter(row => row.width === 1440).reduce((sum, row) => sum + row.official, 0), viewports: [1440, 390], missing: 0, duplicates: 0 }));
