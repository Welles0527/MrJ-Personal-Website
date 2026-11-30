import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
import drawTools from '../scripts/snooker-draw.cjs';

const source = await readFile(new URL('../public/snooker-calendar/live-updates.js', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('  const drawInfo = '), source.indexOf('  inlineBracket = '));
const context = vm.createContext({
  window: { CueDrawModel: drawTools }, snapshot: null,
  knockoutRound: name => /^Round [3-9]|Quarter|Semi|Final/.test(name),
  bracketCenter: (round, slot) => (slot + .5) * 76 * 2 ** round,
  escape: value => String(value ?? ''), player: name => name, roundName: name => name,
  color: () => '#99ff44', status: () => 'live', time: value => value,
});
vm.runInContext(`${code}\nglobalThis.renderDraw = draw; globalThis.available = (event, data) => drawInfo(event, data).state === 'ready';`, context);
const inlineStart = source.indexOf('  inlineBracket = ');
const inlineCode = source.slice(inlineStart, source.indexOf('    if (!data?.matches?.length)', inlineStart));
vm.runInContext(`${inlineCode}\nreturn 'match list'; }; globalThis.renderInline = inlineBracket;`, context);
const match = (number, round) => ({ number, round, home: `Home ${number}`, away: `Away ${number}`, status: 'upcoming',
  ...(round === 'Round 2' ? { homeFrom: (number - 17) * 2 + 1, awayFrom: (number - 17) * 2 + 2 } : {}) });
const tournament = () => ({
  source: 'https://www.wst.tv/matches/0927fcad-18aa-4b62-bea9-2fdf915d15f5', fetchedAt: '2026-11-30T12:00:00Z',
  matches: [...Array.from({ length: 16 }, (_, index) => match(index + 1, 'Round 1')),
    ...[17, 18, 20].map(number => match(number, 'Round 2'))],
});

test('published UK first round exposes the complete draw without mutating the feed', () => {
  const data = tournament(), before = JSON.stringify(data);
  assert.equal(context.available({ id: 'uk' }, data), true);
  const html = context.renderDraw({ id: 'uk' }, data);
  assert.equal((html.match(/class="bracket-round"/g) || []).length, 5);
  assert.equal((html.match(/class="bracket-match"/g) || []).length, 31);
  for (const name of ['32强', '16强', '四分之一决赛', '半决赛', '决赛']) assert.ok(html.includes(`<h4>${name}</h4>`));
  for (let number = 1; number <= 16; number++) assert.ok(html.includes(`Home ${number}</span>`));
  assert.doesNotMatch(html, /data-missing-result|上一轮.*未同步/);
  assert.equal(JSON.stringify(data), before);
});

test('sparse second round keeps official fixture slots and unknown opponents stay winner references', () => {
  const html = context.renderDraw({ id: 'uk' }, tournament());
  const second = html.split('<h4>16强</h4>')[1].split('<section class="bracket-round"')[0];
  const numbers = [...second.matchAll(/<small>第 (\d+) 场/g)].map(match => Number(match[1]));
  assert.deepEqual(numbers, [17, 18, 19, 20, 21, 22, 23, 24]);
  assert.match(second, /第 19 场<\/small>.*Winner of Match 5<\/span>.*Winner of Match 6<\/span>/);
  assert.match(second, /第 20 场 · 时间待公布<\/small>.*Home 20<\/span>/);
  assert.match(html, /第 31 场<\/small>.*Winner of Match 29<\/span>.*Winner of Match 30<\/span>/);
  assert.doesNotMatch(html, /class="bracket-player won/);
});

test('later official fixtures replace placeholders and retain their scores', () => {
  const data = tournament();
  data.matches.push({ ...match(25, 'Quarter Finals'), homeFrom: 17, awayFrom: 18, status: 'ended', homeScore: 6, awayScore: 2 });
  const html = context.renderDraw({ id: 'uk' }, data);
  assert.match(html, /第 25 场<\/small>.*bracket-player won"><span>Home 25<\/span><b>6/);
  assert.equal((html.match(/class="bracket-match"/g) || []).length, 31);
});

test('the same draw recognition works for another tournament, year and incomplete published round', () => {
  const data = tournament();
  assert.equal(context.available({ id: 'other-event' }, data), true);
  assert.equal(context.available({ id: 'uk' }, { ...data, source: 'another-season' }), true);
  data.matches = data.matches.filter(match => match.number !== 9);
  assert.equal(context.available({ id: 'uk' }, data), true);
  assert.equal(context.available({ id: 'uk' }, null), false);
});

test('UK draw opens automatically and respects an explicit return to the match list', () => {
  context.snapshot = { events: { uk: tournament() } };
  context.state = { nav: 'favorites', matchBracketByEvent: {} };
  assert.match(context.renderInline({ id: 'uk' }), /class="bracket-stage"/);
  context.status = () => 'ended';
  assert.match(context.renderInline({ id: 'uk' }), /返回比赛明细/);
  context.state.matchBracketByEvent.uk = false;
  assert.equal(context.renderInline({ id: 'uk' }), 'match list', 'ended tournaments must retain access to all official fixtures');
  context.status = () => 'live';
  context.state.matchBracketByEvent.uk = false;
  assert.equal(context.renderInline({ id: 'uk' }), 'match list');
  context.state.matchBracketByEvent.uk = true;
  assert.match(context.renderInline({ id: 'uk' }), /class="bracket-stage"/);
});
