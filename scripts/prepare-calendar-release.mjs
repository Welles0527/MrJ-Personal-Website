import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { synchronize, readEvents } from './sync-snooker-scores.mjs';
import drawTools from './snooker-draw.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = path.join(root, 'public');
const cueRoot = path.join(publicRoot, 'snooker-calendar');
const checkOnly = process.argv.includes('--check');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = name => readFile(path.join(publicRoot, name), 'utf8');
const drawSource = await readFile(path.join(root, 'scripts/snooker-draw.cjs'), 'utf8');
if (checkOnly) {
  if (await read('snooker-calendar/draw-model.js') !== drawSource) throw new Error('签表模型与采集程序不一致');
} else await writeFile(path.join(cueRoot, 'draw-model.js'), drawSource);
function parseScores(source) {
  const context = { window: {} };
  vm.runInNewContext(source, context, { timeout: 1000 });
  return context.window.CUE_LIVE_SCORES;
}

let scores = parseScores(await read('snooker-calendar/live-scores.js'));
const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const schedule = await read('snooker-calendar/tournaments.js');
const active = readEvents(schedule).filter(event => event.start <= today && event.end >= today);
const fresh = event => scores?.events?.[event.id]?.matches?.length > 0
  && Date.now() - Date.parse(scores.events[event.id].fetchedAt) < 30 * 60000;
if (!checkOnly && active.some(event => !fresh(event))) {
  const result = await synchronize({ root: cueRoot });
  scores = parseScores(await read('snooker-calendar/live-scores.js'));
  if (result.failures?.source) throw new Error('赛事备用数据刷新失败，停止发布');
}
for (const event of active) {
  if (!fresh(event)) throw new Error(`赛事备用数据过期或缺失：${event.name}`);
}
for (const record of Object.values(scores.events || {})) {
  const info = drawTools.inspect(record);
  if (info.state === 'invalid') throw new Error(`${record.name}：${info.reason}`);
  if (info.state === 'ready') {
    const layout = drawTools.layout(record);
    const published = new Set(layout.slots.flat().filter(match => match && !match.missing && !match.drawPlaceholder).map(match => match.number));
    if (info.matches.some(match => !published.has(match.number))) throw new Error(`${record.name}：已公布对阵没有完整进入签表`);
  }
}
if (!checkOnly) {
  const name = 'super-calendar/daily-board.html';
  let html = await read(name);
  const marker = '<script type="application/json" id="board-data">';
  const start = html.indexOf(marker) + marker.length;
  const end = html.indexOf('</script>', start);
  if (start < marker.length || end < start) throw new Error('面板数据边界无效');
  const data = JSON.parse(html.slice(start, end));
  const context = { window: {} };
  vm.runInNewContext(schedule, context, { timeout: 1000 });
  data.tournaments = context.window.CUE_TOURNAMENTS.map(({id, name, city, venue, start, end}) =>
    ({id, name, city, venue, start, end}));
  data.scores = scores.events;
  html = html.slice(0, start) + JSON.stringify(data).replace(/</g, '\\u003c') + html.slice(end);
  await writeFile(path.join(publicRoot, name), html);
}

const pages = ['snooker-calendar/index.html', 'super-calendar/daily-board.html'];
const dependencies = ['calendar-updates.js', 'snooker-calendar/score-cache.js', 'snooker-calendar/cloud-live-scores.js',
  'snooker-calendar/live-updates.js', 'snooker-calendar/live-scores.js', 'snooker-calendar/tournaments.js', 'snooker-calendar/draw-model.js',
  'snooker-calendar/redesign.js', 'snooker-calendar/schedule-live-view.js', 'super-calendar/investment-calendar.js'];
const assets = Object.fromEntries(await Promise.all(dependencies.map(async name => [name, hash(await read(name))])));
const manifest = { schema: 1, pages: {} };
for (const name of pages) {
  let html = await read(name);
  if (name === 'snooker-calendar/index.html' && !html.includes('src="./draw-model.js')) {
    html = html.replace('<script src="./score-cache.js', '<script src="./draw-model.js"></script><script src="./score-cache.js');
  }
  if (name === 'snooker-calendar/index.html' && !html.includes('src="./live-scores.js')) {
    html = html.replace('<script src="./cloud-live-scores.js', '<script src="./live-scores.js"></script><script src="./cloud-live-scores.js');
  }
  // Every local script URL changes when its content changes.
  html = html.replace(/(<script\b[^>]*\bsrc=")([^"?]+)(?:\?[^"']*)?(")/g, (full, before, src, after) => {
    const key = path.posix.normalize(path.posix.join(path.posix.dirname(name), src));
    return assets[key] ? `${before}${src}?v=${assets[key].slice(0, 16)}${after}` : full;
  });
  const normalized = html.replace(/(<meta name="calendar-version" content=")[^"]+(">)/, '$1pending$2');
  const version = hash(normalized + JSON.stringify(assets)).slice(0, 24);
  html = html.replace(/(<meta name="calendar-version" content=")[^"]+(">)/, `$1${version}$2`);
  if (!html.includes(`name="calendar-version" content="${version}"`)) throw new Error(`Missing version marker: ${name}`);
  if (checkOnly && html !== await read(name)) throw new Error(`发布版本未准备：${name}`);
  if (!checkOnly) await writeFile(path.join(publicRoot, name), html);
  manifest.pages[name] = { version };
}
const manifestText = JSON.stringify(manifest, null, 2) + '\n';
if (checkOnly) {
  if (await read('calendar-version.json') !== manifestText) throw new Error('版本清单与页面不一致');
} else await writeFile(path.join(publicRoot, 'calendar-version.json'), manifestText);
console.log(`Calendar release verified: ${active.length} active events, ${pages.length} pages`);
