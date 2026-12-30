import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readEvents, findTournament, normalizeTournament, normalizeRankings, rankingsEndpoint, synchronize } from '../scripts/sync-snooker-scores.mjs';
import cloudSync from '../scripts/snooker-cloud-sync.cjs';

test('official 147 list updates counts and rejects incomplete upstream pages', () => {
  const lines = Array.from({ length: 246 }, (_, index) =>
    `<strong>${index + 1}.</strong>&nbsp;${index ? 'Ronnie O\\\'Sullivan' : 'Steve Davis'}${index === 97 ? ' ' : ' &ndash; '}2026 Example<br>`).join('');
  const html = `<script>window.__NUXT__={content:'<p>Steve Davis made the first ever official 147</p><p>${lines}</p>',imageKey:n}</script>`;
  const result = cloudSync.normalizeMaximums(html, '2026-10-22T00:00:00Z');
  assert.equal(result.total, 246);
  assert.deepEqual(cloudSync.normalizeMaximums(html.replace('imageKey:n', 'contentDouble:n,imageKey:n'), result.fetchedAt), result);
  assert.deepEqual(result.players[0], { name: "Ronnie O'Sullivan", count: 245 });
  assert.throws(() => cloudSync.normalizeMaximums(html.replace('<strong>246.</strong>', ''), result.fetchedAt));
});

test('147 refresh persists when the separate tournament feed fails', async () => {
  const lines = Array.from({ length: 246 }, (_, index) =>
    `<strong>${index + 1}.</strong>&nbsp;${index ? 'Ronnie O\\\'Sullivan' : 'Steve Davis'} &ndash; 2026 Example<br>`).join('');
  const html = `content:'<p>Steve Davis made the first ever official 147</p><p>${lines}</p>',imageKey:n`;
  let saved;
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({ data: [] }), set: async record => { saved = record.snapshot; }
  }) }) };
  const fetchImpl = async url => String(url).includes('/147s/allofficial147s/')
    ? { ok: true, text: async () => html }
    : { ok: false, status: 503 };
  await cloudSync.refreshSnookerScores(db, { now: new Date('2026-10-22T00:00:00Z'), fetchImpl });
  assert.equal(saved.maximums.total, 246);
  assert.ok(saved.failures.source);
});

test('five failed refresh cycles still persist the last official score', async () => {
  const match = { id: 'final', status: 'ended', score1: 9, score2: 7 };
  let saved = { events: { example: { matches: [match] } } };
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({ data: [{ snapshot: saved }] }), set: async record => { saved = record.snapshot; }
  }) }) };
  const fetchImpl = async () => ({ ok: false, status: 503 });
  for (let i = 0; i < 5; i++) {
    const now = new Date(Date.UTC(2026, 11, 26, 0, 5 * i));
    await cloudSync.refreshSnookerScores(db, { now, fetchImpl });
    assert.equal(saved.checkedAt, now.toISOString());
    assert.deepEqual(saved.events.example.matches, [match]);
  }
});

test('WPBSA titles refresh daily and retain their last verified rows on failure', async () => {
  const rows = Array.from({ length: 84 }, (_, i) => '<tr><td>Player ' + i + '</td><td>' + (84 - i) + '</td></tr>').join('');
  const html = 'Updated following the Test Open)<table id="tablepress-1"><tr><th>Name</th><th>Titles</th></tr>' + rows + '</table>';
  const start = Date.UTC(2026, 11, 26);
  const first = await cloudSync.refreshHonours({}, new Date(start), async () => ({ ok: true, text: async () => html }));
  assert.equal(first.titles.rows.length, 84);
  const offline = async () => ({ ok: false, status: 503 });
  const early = await cloudSync.refreshHonours(first, new Date(start + 86400000 - 1), offline);
  assert.deepEqual(early.titles, first.titles);
  const due = await cloudSync.refreshHonours(early, new Date(start + 86400000), offline);
  assert.equal(due.titles.failed, true);
  assert.equal(due.titles.fetchedAt, first.titles.fetchedAt);
  assert.deepEqual(due.titles.rows, first.titles.rows);
});

test('stale WPBSA weeks retain both rankings and report a safe failure class', async () => {
  const now = new Date('2026-12-30T00:00:00Z'), checkedAt = now.toISOString();
  const weeks = { checkedAt, failed: true, rows: [['A', 7]], leaders: [['B', 2]] };
  const current = { titles: { checkedAt }, weeks, crown: { checkedAt }, fastest: { checkedAt } };
  const failed = await cloudSync.refreshHonours(current, now, async () => {
    throw new DOMException('private request details', 'TimeoutError');
  });
  assert.deepEqual(failed.weeks, { ...weeks, reason: 'timeout' });
  let calls = 0;
  const offline = async () => { calls++; return { ok: false, status: 503 }; };
  await cloudSync.refreshHonours(failed, new Date(+now + 300000), offline);
  assert.equal(calls, 0);
  const later = await cloudSync.refreshHonours(failed, new Date(+now + 3600000), offline);
  assert.equal(later.weeks.reason, '503');
  assert.equal(calls, 1);
});

test('season records use the WST archive and reconcile profile details with the career table', async () => {
  const now = new Date('2026-12-30T00:00:00Z'), checkedAt = now.toISOString();
  const current = { titles: { checkedAt, rows: [['Stephen Hendry', 36], ['Steve Davis', 28], ['Ali Carter', 7], ['Another Player', 6]] },
    weeks: { checkedAt }, crown: { checkedAt }, fastest: { checkedAt },
    seasons: { reviewed: { 'Stephen Hendry': { checkedAt } }, rows: [['Another Player', 5, '2010/11']] } };
  const requests = [];
  const next = await cloudSync.refreshHonours(current, now, async url => {
    requests.push(url);
    const html = url.includes('/news/') ? 'The only other players were Hendry (five in 1990/91), Ding, Mark Selby and O&rsquo;Sullivan.' :
      '<h3>WST Ranking Event Titles (6)</h3><ul><li>2019/20: A, B, C, D, E</li><li>2020/21: F, G</li></ul>';
    return { ok: true, text: async () => html };
  });
  assert.equal(requests.length, 3);
  assert.equal(next.seasons.reviewed['Steve Davis'].source, 'WST');
  assert.equal(next.seasons.reviewed['Ali Carter'].count, 7);
  assert.equal(next.seasons.reviewed['Another Player'].reason, 'format');
  assert.deepEqual(next.seasons.rows.sort(), [['Ali Carter', 5, '2019/20'], ['Another Player', 5, '2010/11'], ['Stephen Hendry', 5, '1990/91']]);
});

test('additional five-minute timer refreshes snooker without increasing the shared football schedule', () => {
  assert.equal(cloudSync.scheduledRefreshAction({ TriggerName: 'refresh-snooker-every-5-minutes' }), 'refreshSnookerScores');
  assert.equal(cloudSync.scheduledRefreshAction({ TriggerName: 'refresh-scores-every-20-minutes' }), 'refreshAll');
  assert.equal(cloudSync.scheduledRefreshAction({}), 'refreshAll');
});

test('official rankings validate all sixteen positions and retain the last success on failure', async () => {
  const board = { data: [{ id: 'abfba8fe-1423-5a2a-a96b-d77e8b413ca8', attributes: {
    live: false, published: true, recalculateAfter: 'After tournament', positions: Array.from({ length: 16 }, (_, i) => ({
      position: i + 1, playerID: String(i), prizeMoney: 100000 - i * 1000, player: { firstName: 'Player', surname: String(i) }
    })).reverse()
  } }] };
  assert.equal(normalizeRankings(board, now.toISOString()).players[0].rank, 1);
  const invalid = structuredClone(board);
  invalid.data[0].attributes.positions.pop();
  assert.throws(() => normalizeRankings(invalid, now.toISOString()));
  const root = await mkdtemp(path.join(tmpdir(), 'cue-rank-test-'));
  try {
    await writeFile(path.join(root, 'index.html'), '');
    const request = async url => url === rankingsEndpoint ? board : { data: [] };
    await synchronize({ root, now, request });
    const read = async () => JSON.parse((await readFile(path.join(root, 'live-scores.js'), 'utf8')).replace('window.CUE_LIVE_SCORES = ', '').trim().replace(/;$/, ''));
    const valid = (await read()).rankings;
    await synchronize({ root, now: new Date(+now + 1800000), request: async () => { throw new Error('offline'); } });
    const failed = await read();
    assert.deepEqual(failed.rankings, valid);
    assert.equal(failed.failures.rankings.message, 'offline');
  } finally { await rm(root, { recursive: true, force: true }); }
});

const now = new Date('2026-09-28T09:00:00Z');
const event = { id: 'shenzhen', name: 'Shenzhen Open', start: '2026-09-28', end: '2026-10-04' };
const entry = { id: 'official-id', attributes: { name: 'Shenzhen Open 2026', startDate: event.start } };
const match = (id, status, overrides = {}) => ({ matchID: id, name: 'One vs Two', round: 'Round 2 (Held Over)',
  status, homePlayerScore: 0, awayPlayerScore: 0, fixtureNumber: 1,
  startDateTime: '2026-09-28 01:30:00', ...overrides });
const payload = matches => ({ data: { id: entry.id, attributes: { ...entry.attributes, matches } } });

test('uses official status; an elapsed scheduled time does not imply the match started', () => {
  const data = normalizeTournament(event.id, payload([
    match('scheduled', 'Scheduled'), match('live', 'Live', { homePlayerScore: 2, awayPlayerScore: 2 }),
    match('complete', 'Completed', { homePlayerScore: 5, awayPlayerScore: 2 })
  ]), now.toISOString());
  assert.deepEqual(data.matches.map(m => m.status), ['upcoming', 'live', 'ended']);
  assert.equal(data.matches[0].startsAt, '2026-09-28T01:30:00Z');
  assert.equal(data.status, 'live');
  assert.equal(normalizeTournament(event.id, payload([match('early-round', 'Completed')]), now.toISOString()).status, 'live');
});

test('final completion ends the tournament and records the winner', () => {
  const data = normalizeTournament(event.id, payload([match('final', 'Completed', {
    round: 'Final', homePlayerScore: 10, awayPlayerScore: 8
  })]), now.toISOString());
  assert.equal(data.status, 'ended');
  assert.equal(data.winner, 'One');
  assert.throws(() => normalizeTournament(event.id, payload([match('bad', 'Unexpected')]), now.toISOString()));
});

test('matches event names and dates without mixing qualifiers or different years', () => {
  assert.equal(findTournament(event, [entry])?.id, entry.id);
  assert.equal(findTournament(event, [{ ...entry, attributes: { ...entry.attributes, name: 'Shenzhen Open 2026 Qualifiers' } }]), null);
  assert.equal(findTournament(event, [{ ...entry, attributes: { ...entry.attributes, startDate: '2025-09-28' } }]), null);
  assert.equal(findTournament(event, [entry, entry]), null);
  assert.deepEqual(readEvents("add('shenzhen','深圳公开赛','Shenzhen Open','09-28','10-04','ranking');"), [event]);
});

test('local and cloud collectors follow a future-year draw beyond 30 days, preserve it on loss, and recover on retry', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cue-future-draw-'));
  const source = "function add(){return {start:'2027-'+start}}\nadd('future','未来大师赛','Future Masters','01-15','01-20');";
  const future = { id: 'future-main-2027', attributes: { name: 'Future Masters 2027', startDate: '2027-01-15' } };
  const full = Array.from({ length: 4 }, (_, index) => match(`future-${index}`, 'Scheduled', { round: 'Round 1',
    fixtureNumber: index + 1, startDateTime: '2027-01-15 13:00:00' }));
  let phase = 0, saved;
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({ data: saved ? [{ snapshot: saved }] : [] }), set: async record => { saved = record.snapshot; }
  }) }) };
  const request = async url => {
    if (String(url).includes('rankings.')) throw new Error('rankings offline');
    if (!String(url).endsWith('/future-main-2027')) return { data: [future] };
    const matches = phase === 1 ? full.slice(1) : structuredClone(full);
    if (phase) matches[0] = { ...matches[0], status: 'Live', homePlayerScore: 2 };
    if (phase === 3) matches.push(match('future-final', 'Completed', { round: 'Final', fixtureNumber: 7,
      homePlayerScore: 10, awayPlayerScore: 8, startDateTime: '2027-01-20 13:00:00' }));
    return { data: { ...future, attributes: { ...future.attributes, matches } } };
  };
  const fetchImpl = async url => String(url).endsWith('/snooker-calendar/index.html') ? { ok: true, text: async () => source } :
    String(url).includes('rankings.') || String(url).includes('/147s/') ? { ok: false, status: 503 } : { ok: true, json: () => request(url) };
  try {
    await writeFile(path.join(root, 'index.html'), source);
    let valid;
    for (phase = 0; phase < 4; phase++) {
      const now = phase === 3 ? new Date('2027-01-30T00:00:00Z') : new Date(Date.parse('2026-11-30T00:00:00Z') + phase * 300000);
      const local = await synchronize({ root, now, request });
      const remote = await cloudSync.refreshSnookerScores(db, { now, fetchImpl });
      const snapshot = JSON.parse((await readFile(path.join(root, 'live-scores.js'), 'utf8')).replace('window.CUE_LIVE_SCORES = ', '').replace(/;\s*$/, ''));
      assert.deepEqual(snapshot.events.future, saved.events.future);
      if (phase === 0) { valid = structuredClone(saved.events.future); assert.equal(local.updated[0].matches, 4); }
      if (phase === 1) {
        assert.deepEqual(saved.events.future, valid);
        assert.match(local.failures.future.message, /缺少 1 场/);
        assert.match(remote.failures.future.message, /缺少 1 场/);
      }
      if (phase === 2) {
        assert.equal(saved.events.future.status, 'live');
        assert.equal(saved.events.future.matches.length, 4);
        assert.equal(saved.failures.future, undefined);
      }
      if (phase === 3) assert.equal(saved.events.future.status, 'ended', 'missed finals must still be retried after the event is over');
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an explicit full-history audit collects finished events outside the live synchronization window', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cue-history-'));
  try {
    await writeFile(path.join(root, 'index.html'), "add('shenzhen','深圳公开赛','Shenzhen Open','09-28','10-04');");
    const request = async url => String(url).endsWith('/official-id') ? payload([match('archived', 'Completed', { round: 'Round 3' })]) : { data: [entry] };
    const at = new Date('2026-11-30T00:00:00Z');
    assert.equal((await synchronize({ root, now: at, request })).updated.length, 0);
    assert.equal((await synchronize({ root, now: at, request, fullHistory: true })).updated[0].matches, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('local and cloud sync follow the shared tournament script and retain scores if it fails', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cue-shared-calendar-'));
  const now = new Date('2026-11-09T10:00:00Z');
  const calendar = '<script src="./tournaments.js?v=20261108-all-events"></script>';
  const source = "add('champions','冠中冠','Champion of Champions','11-09','11-15','invite');";
  const tournament = { id: 'champions-2026', attributes: { name: 'Sportsbet.io Champion of Champions 2026', startDate: '2026-11-09' } };
  const official = { data: { ...tournament, attributes: { ...tournament.attributes, matches: [match('champion-opener', 'Scheduled', {
    round: 'Group Semi Finals', startDateTime: '2026-11-09 13:00:00',
    homePlayer: { firstName: 'Mark', surname: 'Selby' }, awayPlayer: { firstName: 'Alfie', surname: 'Burden' }
  })] } } };
  const request = async url => String(url).includes('rankings.') ? (() => { throw new Error('rankings offline'); })()
    : String(url).endsWith('/champions-2026') ? official : { data: [tournament] };
  let saved;
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({ data: saved ? [{ snapshot: saved }] : [] }), set: async record => { saved = record.snapshot; }
  }) }) };
  let sourceFails = false;
  let sharedSource = source;
  const fetchImpl = async url => {
    url = String(url);
    if (url.endsWith('/snooker-calendar/index.html')) return { ok: true, text: async () => calendar };
    if (url.endsWith('/snooker-calendar/tournaments.js')) return sourceFails
      ? { ok: false, status: 503 } : { ok: true, text: async () => sharedSource };
    if (url.includes('rankings.') || url.includes('/147s/')) return { ok: false, status: 503 };
    return { ok: true, json: () => request(url) };
  };
  try {
    await writeFile(path.join(root, 'index.html'), calendar);
    await writeFile(path.join(root, 'tournaments.js'), source);
    const localResult = await synchronize({ root, now, request });
    const cloudResult = await cloudSync.refreshSnookerScores(db, { now, fetchImpl });
    assert.equal(localResult.updated[0].id, 'champions');
    assert.equal(cloudResult.updated[0].id, 'champions');
    const read = async () => JSON.parse((await readFile(path.join(root, 'live-scores.js'), 'utf8'))
      .replace('window.CUE_LIVE_SCORES = ', '').trim().replace(/;$/, ''));
    assert.deepEqual((await read()).events.champions, saved.events.champions);
    assert.equal(saved.events.champions.matches[0].home, 'Mark Selby');
    const valid = structuredClone(saved.events.champions);
    sourceFails = true;
    await rm(path.join(root, 'tournaments.js'));
    await synchronize({ root, now, request });
    await cloudSync.refreshSnookerScores(db, { now, fetchImpl });
    assert.deepEqual((await read()).events.champions, valid);
    assert.deepEqual(saved.events.champions, valid);
    assert.ok((await read()).failures.source);
    assert.match(saved.failures.source.message, /503/);
    await writeFile(path.join(root, 'tournaments.js'), '/* unavailable schedule */');
    await synchronize({ root, now, request });
    assert.match((await read()).failures.source.message, /未能读取/);
    sourceFails = false;
    sharedSource = '';
    await cloudSync.refreshSnookerScores(db, { now, fetchImpl });
    assert.match(saved.failures.source.message, /未能读取/);
    assert.deepEqual(saved.events.champions, valid);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('follows list pagination and preserves last valid scores and timestamp after upstream failure', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cue-sync-test-'));
  try {
    await writeFile(path.join(root, 'index.html'), "add('shenzhen','深圳公开赛','Shenzhen Open','09-28','10-04','ranking');");
    const request = async url => url.endsWith('official-id') ? payload([match('m1', 'Live')])
      : url.endsWith('page=2') ? { data: [entry] } : { data: [], links: { next: 'https://example.test/page=2' } };
    assert.equal((await synchronize({ now, root, request })).updated[0].matches, 1);
    const read = async () => JSON.parse((await readFile(path.join(root, 'live-scores.js'), 'utf8'))
      .replace('window.CUE_LIVE_SCORES = ', '').trim().replace(/;$/, ''));
    const valid = await read();
    await synchronize({ now: new Date(now.getTime() + 300000), root, request: async () => { throw new Error('HTTP 503'); } });
    const failed = await read();
    assert.deepEqual(failed.events, valid.events);
    assert.equal(failed.failures.source.message, 'HTTP 503');
    await synchronize({ now: new Date(now.getTime() + 600000), root,
      request: async url => url.endsWith('official-id') ? payload([]) : { data: [entry] } });
    assert.deepEqual((await read()).events, valid.events);
    const scheduled = normalizeTournament(event.id, payload([match('m1', 'Scheduled'), match('m2', 'Scheduled')]), now.toISOString());
    await writeFile(path.join(root, 'live-scores.js'), 'window.CUE_LIVE_SCORES = ' + JSON.stringify({ version: 1, events: { [event.id]: scheduled } }) + ';');
    await synchronize({ now, root, request });
    const started = await read();
    assert.equal(started.events[event.id].status, 'live');
    assert.equal(started.events[event.id].matches.length, 1);
    assert.equal(started.failures[event.id], undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('live score persists when the calendar and auxiliary sources are unavailable', async () => {
  const uuid = '0927fcad-18aa-4b62-bea9-2fdf915d15f5';
  const official = payload([match('live-id', 'Live', {homePlayerScore: 5, awayPlayerScore: 2})]);
  official.data.id = uuid;
  const record = cloudSync.normalizeTournament('uk', official, now.toISOString());
  record.matches[0].homeScore = 0;
  let saved = { version: 1, events: { uk: record } };
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({data: [{snapshot: saved}]}), set: async value => { saved = value.snapshot; }
  }) }) };
  await cloudSync.refreshSnookerScores(db, { now, fetchImpl: async url => String(url).endsWith(uuid)
    ? {ok: true, json: async () => official} : {ok: false, status: 503} });
  assert.equal(saved.events.uk.matches[0].homeScore, 5);
  assert.ok(saved.failures.source);
});

test('completed matches keep their first result confirmation across both cloud refresh paths', async () => {
  const uuid = '0927fcad-18aa-4b62-bea9-2fdf915d15f5';
  const official = payload([
    match('archive', 'Completed'),
    match('first', 'Live', { fixtureNumber: 2 }),
    match('second', 'Scheduled', { fixtureNumber: 3 }),
  ]);
  official.data.id = uuid;
  let saved;
  const db = { createCollection: async () => {}, collection: () => ({ doc: () => ({
    get: async () => ({ data: saved ? [{ snapshot: saved }] : [] }), set: async value => { saved = value.snapshot; }
  }) }) };
  const fetchImpl = async input => {
    const url = String(input);
    if (url.endsWith('/snooker-calendar/index.html')) return { ok: true,
      text: async () => "add('shenzhen','深圳公开赛','Shenzhen Open','09-28','10-04','ranking');" };
    if (url.includes('rankings.') || url.includes('/147s/')) return { ok: false, status: 503 };
    return { ok: true, json: async () => url.endsWith(uuid) ? official : { data: [{ ...entry, id: uuid }] } };
  };
  const poll = async minutes => {
    await cloudSync.refreshSnookerScores(db, { now: new Date(+now + minutes * 60000), fetchImpl });
    assert.ok(saved.events.shenzhen, JSON.stringify(saved.failures));
    return Object.fromEntries(saved.events.shenzhen.matches.map(row => [row.id, row]));
  };
  const [, first, second] = official.data.attributes.matches;
  assert.equal((await poll(0)).archive.resultConfirmedAt, undefined);
  first.status = 'Completed';
  const initial = await poll(5);
  assert.equal(initial.first.resultConfirmedAt, '2026-09-28T09:05:00.000Z');
  second.status = 'Completed';
  second.endDateTime = '2026-09-28 09:07:22';
  const next = await poll(10);
  assert.equal(next.first.resultConfirmedAt, initial.first.resultConfirmedAt);
  assert.equal(next.second.endedAt, '2026-09-28T09:07:22.000Z');
  assert.equal(next.second.resultConfirmedAt, '2026-09-28T09:10:00.000Z');
  assert.equal(next.archive.resultConfirmedAt, undefined);
  first.status = 'Live';
  assert.equal((await poll(15)).first.resultConfirmedAt, undefined);
  first.status = 'Completed';
  // On the following UTC day, refresh by tournament discovery, not the fast path.
  const rechecked = await poll(24 * 60);
  assert.equal(rechecked.first.resultConfirmedAt, '2026-09-29T09:00:00.000Z');
  assert.equal(rechecked.second.resultConfirmedAt, next.second.resultConfirmedAt);
});
