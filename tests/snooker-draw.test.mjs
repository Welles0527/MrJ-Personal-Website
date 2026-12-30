import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import draw from '../scripts/snooker-draw.cjs';
import { normalizeTournament } from '../scripts/sync-snooker-scores.mjs';
import cloud from '../scripts/snooker-cloud-sync.cjs';

const firstRound = count => Array.from({ length: count }, (_, index) => ({ number: index + 1, round: 'Round 1',
  home: `Player ${index * 2 + 1}`, away: `Player ${index * 2 + 2}`, status: 'upcoming' }));
const record = (matches, name = 'Future Masters 2027') => ({ name, source: 'https://www.wst.tv/matches/future-2027',
  fetchedAt: '2027-01-01T00:00:00Z', status: 'upcoming', matches });

test('16/32/64/128 player first-round draws are available before play without inventing future pairings', () => {
  for (const players of [16, 32, 64, 128]) {
    const data = record(firstRound(players / 2)), before = JSON.stringify(data), layout = draw.layout(data);
    assert.equal(layout.state, 'ready');
    assert.equal(layout.slots[0].filter(Boolean).length, players / 2);
    assert.equal(layout.rounds.length, 1);
    assert.equal(layout.completeTree, false);
    assert.equal(JSON.stringify(data), before);
  }
});

test('qualifying tournaments and held-over matches stay separate from main-stage Round 1/2', () => {
  assert.equal(draw.inspect(record(firstRound(8), 'Future Masters 2027 Qualifiers')).state, 'qualifying');
  const data = record([...firstRound(8), { ...firstRound(1)[0], number: 9, round: 'Round 1 (Held Over)' },
    { ...firstRound(1)[0], number: 10, round: 'Pre-Qualifier' }]);
  assert.equal(draw.inspect(data).matches.length, 8);
  data.matches[0].stage = 'Qualifying';
  assert.equal(draw.inspect(data).matches.length, 7);
});

test('group and round-robin play stays grouped; published knockout rounds become available', () => {
  const data = record([{ ...firstRound(1)[0], round: 'Group A' }]);
  assert.equal(draw.inspect(data).state, 'groups');
  data.matches.push({ ...firstRound(1)[0], number: 2, round: 'Semi-Finals' });
  assert.equal(draw.inspect(data).state, 'ready');
  assert.equal(draw.inspect(data).groupsActive, true);
  data.matches[0].status = 'ended';
  assert.equal(draw.inspect(data).groupsActive, false);
  data.matches[0].status = 'cancelled';
  assert.equal(draw.inspect(data).groupsActive, false);
});

test('random draws connect only published opponents, even when next-round numbering looks sequential', () => {
  for (const name of ['TAOM Shoot Out 2027', 'British Open 2027', 'Snooker Shoot-Out 2027']) {
    const data = record([...firstRound(4), { number: 5, round: 'Round 2', home: 'Winner of Match 1',
      away: 'Winner of Match 4', homeFrom: 1, awayFrom: 4, status: 'upcoming' }], name);
    const layout = draw.layout(data);
    assert.equal(layout.mode, 'redraw');
    assert.equal(layout.completeTree, false);
    assert.deepEqual(layout.rounds, ['Round 1', 'Round 2']);
    assert.equal(layout.slots.flat().filter(match => match?.drawPlaceholder).length, 0);
    assert.deepEqual(layout.slots[0].slice(0, 2).map(match => match.number), [1, 4]);
  }
});

test('redraws follow winners through every round despite stale fixture references', () => {
  const opening = firstRound(4).map(match => ({ ...match, status: 'ended', homeScore: 0, awayScore: 1 }));
  const later = [
    { number: 5, round: 'Semi Finals', home: 'Player 6', away: 'Player 2', homeFrom: 1, awayFrom: 2,
      status: 'ended', homeScore: 1, awayScore: 0 },
    { number: 6, round: 'Semi Finals', home: 'Player 8', away: 'Player 4', homeFrom: 3, awayFrom: 4,
      status: 'ended', walkoverWinner: 'Player 4' },
    { number: 7, round: 'Final', home: 'Player 4', away: 'Player 6', homeFrom: 5, awayFrom: 6, status: 'upcoming' },
  ];
  for (const name of ['British Open', 'Shoot Out', 'Masters']) {
    const layout = draw.layout(record([...opening, ...later], name));
    assert.deepEqual(layout.slots.map(group => group.map(match => match.number)), [[4, 2, 3, 1], [6, 5], [7]]);
    assert.equal(layout.links.length, 6);
  }
});

test('an unconfirmed entrant cannot advance a defeated player or hide the published match', () => {
  const matches = firstRound(2).map(match => ({ ...match, status: 'ended', homeScore: 0, awayScore: 1 }));
  matches.push({ number: 3, round: 'Final', home: 'Player 1', away: 'Player 4', homeFrom: 1, awayFrom: 2 });
  const layout = draw.layout(record(matches));
  assert.deepEqual(layout.slots[0].map(match => match.number), [1, 2]);
  assert.deepEqual(layout.links, [{ round: 0, slot: 0, side: 1 }]);
});

test('fixed draws fill known winners in future slots without changing the feed or advancing a live leader', () => {
  const opening = firstRound(4);
  Object.assign(opening[2], { status: 'ended', homeScore: 2, awayScore: 4 });
  Object.assign(opening[3], { status: 'live', homeScore: 3, awayScore: 1 });
  const data = record([...opening, { number: 5, round: 'Semi Finals', home: 'Winner of Match 1', away: 'Winner of Match 2' }]);
  const before = JSON.stringify(data), layout = draw.layout(data);
  assert.equal(layout.slots[1][1].home, 'Player 6');
  assert.equal(layout.slots[1][1].away, 'Winner of Match 4');
  assert.equal(JSON.stringify(data), before);
});

test('semifinal winner labels refer to the two published semifinals of this event', () => {
  const data = record([
    { number: 23, round: 'Semi Final', home: 'C', away: 'D', status: 'upcoming' },
    { number: 22, round: 'Semi Final', home: 'A', away: 'B', status: 'ended', homeScore: 2, awayScore: 4 },
    { number: 24, round: 'Final', home: 'Winner Semi One', away: 'Winner Semi Two', status: 'upcoming' },
  ]);
  const layout = draw.layout(data);
  assert.equal(layout.links.length, 2);
  assert.equal(layout.slots[1][0].home, 'B');
  assert.equal(layout.slots[1][0].away, 'Winner Semi Two');
});

test('redraws do not assign unknown entrants from old fixture numbers', () => {
  const data = record([...firstRound(2), { number: 3, round: 'Final', home: 'To be decided', away: 'To be decided',
    homeFrom: 1, awayFrom: 2, status: 'upcoming' }], 'Shoot Out');
  const layout = draw.layout(data);
  assert.equal(layout.links.length, 0);
  assert.deepEqual(layout.slots[0].map(match => match.number), [1, 2]);
});

test('fixed trees require confirmed progression and accept explicit winner references', () => {
  const data = record([...firstRound(8), { number: 9, round: 'Round 2', home: 'Winner of Match 1',
    away: 'Winner of Match 2', homeFrom: 1, awayFrom: 2, status: 'upcoming' }]);
  const layout = draw.layout(data);
  assert.equal(layout.completeTree, true);
  assert.equal(layout.slots.flat().length, 15);
  data.matches.at(-1).awayFrom = 8;
  assert.equal(draw.layout(data).completeTree, false);
});

test('official byes and withdrawals advance without inventing a score, with local/cloud normalization parity', () => {
  for (const opponent of ['Bye', 'Other']) {
    const raw = { matchID: 'bye-id', fixtureNumber: 1, round: 'Round 1', status: 'Completed', published: true,
      name: `Player One vs ${opponent}`, homePlayerID: 'one', winningPlayerID: 'one', homePlayerScore: null, awayPlayerScore: null,
      homePlayer: { firstName: 'Player', surname: 'One' }, unallocatedHomePlayerFixtureNumber: 7 };
    const payload = { data: { id: 'future-2027', attributes: { name: 'Future Masters 2027', matches: [raw] } } };
    const local = normalizeTournament('future', payload, '2027-01-01T00:00:00Z');
    assert.deepEqual(local, cloud.normalizeTournament('future', payload, local.fetchedAt));
    assert.equal(local.matches[0].homeScore, null);
    assert.equal(local.matches[0].walkoverWinner, 'Player One');
    assert.equal(local.matches[0].advancementReason, opponent === 'Bye' ? 'bye' : 'walkover');
    assert.equal(local.matches[0].homeFrom, 7);
  }
});

test('lost or malformed draws are rejected even when play starts or total match count does not decrease', () => {
  const previous = record(firstRound(8));
  const reduced = { ...previous, status: 'live', matches: previous.matches.slice(1) };
  assert.match(draw.regression(previous, reduced), /缺少 1 场/);
  reduced.matches.push({ ...firstRound(1)[0], number: 9, round: 'Round 2' });
  assert.match(draw.regression(previous, reduced), /缺少 1 场/);
  assert.equal(draw.regression(previous, { ...reduced, source: 'https://www.wst.tv/matches/another-year' }), '');
  assert.equal(draw.inspect(record([firstRound(1)[0], firstRound(1)[0]])).state, 'invalid');
  for (const name of ['Future Masters Qualifiers', 'Championship League']) {
    const previous = record(firstRound(8).map(match => ({ ...match, round: name.includes('League') ? 'Group A' : 'Round 1' })), name);
    assert.match(draw.regression(previous, { ...previous, matches: previous.matches.slice(1) }), /缺少 1 场/);
  }
});

test('Berlin local opening times are normalized once without changing UTC schedules', () => {
  assert.equal(draw.matchStart('2027-german', '2027-01-25 15:00:00'), '2027-01-25T14:00:00Z');
  assert.equal(draw.matchStart('2027-german', '2027-01-25 14:00:00'), '2027-01-25T14:00:00Z');
  assert.equal(draw.matchStart('2027-german', '2027-01-26 20:00:00'), '2027-01-26T19:00:00Z');
  assert.equal(draw.matchStart('2027-masters', '2027-01-10 13:00:00'), '2027-01-10T13:00:00Z');
});

test('the collector and browser agree on both years and keep the winners group separate', async () => {
  const source = await readFile(new URL('../public/snooker-calendar/tournaments.js', import.meta.url), 'utf8');
  const context = { window: {} };
  vm.runInNewContext(source, context);
  const rows = draw.readEvents(source, 2028);
  const calendar = Array.from(context.window.CUE_TOURNAMENTS, ({ id, en, start, end }) => ({ id, name: en, start, end }));
  assert.deepEqual(rows, calendar);
  assert.equal(new Set(rows.map(e => e.id)).size, rows.length);
  assert.equal(rows.filter(e => e.start.startsWith('2027-')).length, 23);
  const last = rows.find(e => e.id === '2027-league-winners');
  const feed = ['Group 7', 'Winners Group'].map(group => ({ id: group, attributes: {
    name: 'BetVictor Championship League Snooker Invitational 2027 (' + group + ')', startDate: last.start
  }}));
  assert.deepEqual(draw.findTournaments(last, feed).map(t => t.id), ['Winners Group']);
});

test('calendar years and cross-year events are read from the shared calendar, not a fixed 2026 year', () => {
  const source = "function add(){return {start:'2027-'+start}}\nadd('future','未来','Future Masters','12-28','01-03');";
  assert.deepEqual(draw.readEvents(source, 2026), [{ id: 'future', name: 'Future Masters', start: '2027-12-28', end: '2028-01-03' }]);
});

test('browser cache preserves the last valid draw on incomplete newer responses and accepts a complete retry', async () => {
  const values = new Map();
  const context = { window: { CueDrawModel: draw }, localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } };
  vm.runInNewContext(await readFile(new URL('../public/snooker-calendar/score-cache.js', import.meta.url), 'utf8'), context);
  const cache = context.window.CueScoreCache, previous = record(firstRound(8));
  const incomplete = { ...previous, fetchedAt: '2027-01-01T00:05:00Z', matches: previous.matches.slice(1) };
  cache.save({ version: 1, events: { future: previous } });
  cache.save({ version: 1, checkedAt: incomplete.fetchedAt, events: { future: incomplete } });
  assert.equal(cache.read().events.future.matches.length, 8);
  const merged = cache.merge(cache.read(), { version: 1, checkedAt: incomplete.fetchedAt, events: { future: incomplete } });
  assert.match(merged.failures.future.message, /缺少/);
  const complete = { ...previous, fetchedAt: '2027-01-01T00:10:00Z' };
  cache.save({ version: 1, checkedAt: complete.fetchedAt, events: { future: complete } });
  assert.equal(cache.read().events.future.fetchedAt, complete.fetchedAt);
});

test('Championship League ranking stages match the event window while an invitational group matches only its group', () => {
  const entry = (id, name, start) => ({ id, attributes: { name, startDate: start } });
  const parts = [entry('week1', 'BetVictor Championship League Snooker 2026 (Stage One/WK1)', '2026-06-22'),
    entry('final', 'BetVictor Championship League Snooker 2026 (Stage Three & Final)', '2026-07-15'),
    entry('invite1', 'BetVictor Championship League Snooker Invitational 2027 (Group 1)', '2026-12-21'),
    entry('invite2', 'BetVictor Championship League Snooker Invitational 2027 (Group 2)', '2026-12-21')];
  assert.deepEqual(draw.findTournaments({ name: 'Championship League', start: '2026-06-22', end: '2026-07-15' }, parts).map(p => p.id), ['week1', 'final']);
  assert.deepEqual(draw.findTournaments({ name: 'Championship League · Group 1', start: '2026-12-21', end: '2026-12-22' }, parts).map(p => p.id), ['invite1']);
});

test('combining league stages preserves distinct official match IDs even when fixture numbers repeat', () => {
  const one = record([{ ...firstRound(1)[0], id: 'a', round: 'Group A' }]);
  const two = { ...record([{ ...firstRound(1)[0], id: 'b', round: 'Group B' }]), source: 'https://www.wst.tv/matches/phase-two', status: 'ended', winner: 'Player 1' };
  const combined = draw.combineTournaments({ name: 'Championship League' }, [one, two]);
  assert.deepEqual(combined.matches.map(match => match.id), ['a', 'b']);
  assert.equal(combined.sources.length, 2);
  assert.equal(combined.status, 'ended');
  assert.equal(draw.inspect(combined).state, 'groups');
});

test('first-round seeded byes stay distinct from missing official match results and connect to the next round', () => {
  const data = record([...firstRound(4), ...Array.from({ length: 4 }, (_, index) => ({ number: index + 5,
    round: 'Quarter Finals', home: `Seed ${index + 1}`, away: `Winner of Match ${index + 1}`, awayFrom: index + 1, status: 'upcoming' }))]);
  const layout = draw.layout(data);
  assert.equal(layout.slots[0].filter(match => match?.directEntry).length, 4);
  assert.equal(layout.slots[0].filter(match => match?.missing).length, 0);
  assert.equal(layout.links.length, 8);
});
