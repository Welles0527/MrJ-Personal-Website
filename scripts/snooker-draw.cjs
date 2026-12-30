/* Shared by the cloud collector, local collector and generated browser script. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CueDrawModel = api;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const qualifying = value => /qualif|held[ -]over|pre[ -]qual/i.test(value || '');
  const grouped = value => /group|round[ -]robin|league/i.test(value || '');
  const roundOrder = name => /semi[ -]?final/i.test(name) ? 1001 : /quarter[ -]?final/i.test(name) ? 1000 :
    /^(?:the )?final$/i.test(name) ? 1002 : /^(?:last|round of)\s*(\d+)$/i.test(name) ?
      900 - Math.log2(Number(name.match(/\d+/)[0])) : Number(name.match(/^Round\s+(\d+)$/i)?.[1]) || 0;
  const isRound = name => /^Round\s+\d+$|^(?:Last|Round of)\s+\d+$|Quarter[ -]?Finals?|Semi[ -]?Finals?|^(?:The )?Final$/i.test(name || '');
  const mainMatches = record => (record?.matches || []).filter(match =>
    !qualifying(`${match.round || ''} ${match.stage || ''}`) && !grouped(match.round) && isRound(match.round));
  const powerOfTwo = number => number >= 1 && Number.isInteger(Math.log2(number));
  function reference(match, side, previous) {
    const semi = match[side]?.match(/^Winner Semi (One|Two)$/i);
    if (semi) return previous.length === 2 && previous.every(m => /semi/i.test(m.round))
      ? previous[semi[1].toLowerCase() === 'one' ? 0 : 1].number : null;
    const named = Number(match[side]?.match(/^Winner of Match\s+(\d+)$/i)?.[1]);
    const from = Number(match[`${side}From`]);
    if (named && from && named !== from) return null;
    return named || from || null;
  }
  const winner = match => match.walkoverWinner || (match.status === 'ended' && match.homeScore != null &&
    match.awayScore != null && match.homeScore !== match.awayScore ?
      Number(match.homeScore) > Number(match.awayScore) ? match.home : match.away : null);
  const pending = name => !name || /^(?:Winner of Match \d+|Winner Semi (?:One|Two)|To be decided|TBD)$/i.test(name);

  function inspect(record) {
    const matches = mainMatches(record);
    const groupMatches = (record?.matches || []).filter(match => grouped(match.round));
    if (qualifying(`${record?.name || ''} ${record?.stage || ''}`)) return { state: 'qualifying', matches: [], reason: '资格赛对阵' };
    if (!matches.length) return { state: groupMatches.length ? 'groups' : 'pending', matches,
      reason: groupMatches.length ? '按官方分组赛程展示' : '官方尚未公布可生成签表的正赛对阵' };
    const numbers = matches.map(match => match.number);
    if (numbers.some(number => !Number.isInteger(number) || number < 1) || new Set(numbers).size !== numbers.length) {
      return { state: 'invalid', matches, reason: '官方对阵场次编号缺失或重复' };
    }
    return { state: 'ready', matches, mode: /\bBritish Open\b|\bShoot[\s-]*Out\b/i.test(record.name || '') ? 'redraw' : 'fixed',
      hasGroups: groupMatches.length > 0, groupsActive: groupMatches.some(match => !['ended', 'cancelled'].includes(match.status)), reason: '' };
  }

  function layout(record) {
    const info = inspect(record);
    if (info.state !== 'ready') return null;
    // WST can retain the original fixture numbers after a redraw. A named
    // entrant must follow their actual win, even if the old number still exists.
    function feeder(group, parent, side) {
      const entrant = parent[side], from = reference(parent, side, group);
      if (!pending(entrant)) {
        const advanced = group.find(match => winner(match) === entrant);
        if (advanced) return advanced;
        const playing = group.find(match => match.status !== 'ended' && [match.home, match.away].includes(entrant));
        if (playing || info.mode === 'redraw') return playing;
      } else if (info.mode === 'redraw' && !/^Winner /i.test(entrant)) return;
      return group.find(match => match.number === from && (pending(entrant) || !winner(match)));
    }
    let rounds = [...new Set(info.matches.map(match => match.round))].sort((a, b) => roundOrder(a) - roundOrder(b));
    let groups = rounds.map(round => info.matches.filter(match => match.round === round).sort((a, b) => a.number - b.number));
    const first = groups[0], size = first.length, base = first[0].number;
    const firstRound = Number(rounds[0].match(/^Round (\d+)$/i)?.[1]);
    const depth = Math.log2(size);
    const indexOf = round => /quarter/i.test(round) ? depth - 2 : /semi/i.test(round) ? depth - 1 :
      /^(?:the )?final$/i.test(round) ? depth : /^Round \d+$/i.test(round) ? Number(round.match(/\d+/)[0]) - firstRound : -1;
    const firstNumber = index => base + size * 2 * (1 - 1 / 2 ** index);
    // Complete a future tree only after published next-round entrants confirm
    // the numbered progression. First-round-only and random draws stay published-only.
    const numbered = info.mode === 'fixed' && size >= 2 && powerOfTwo(size) && firstRound &&
      first.every((match, index) => match.number === base + index) && groups.length > 1 &&
      info.matches.every(match => {
        const index = indexOf(match.round), slot = match.number - firstNumber(index);
        if (!Number.isInteger(index) || index < 0 || index > depth || slot < 0 || slot >= size / 2 ** index) return false;
        if (index === 0) return true;
        const previous = groups.find(group => indexOf(group[0].round) === index - 1);
        return previous && ['home', 'away'].every((side, offset) =>
          feeder(previous, match, side)?.number === firstNumber(index - 1) + slot * 2 + offset);
      });
    let count, slots;
    if (numbered) {
      rounds = Array.from({ length: depth + 1 }, (_, index) => index === depth ? 'Final' : index === depth - 1 ?
        'Semi Finals' : index === depth - 2 ? 'Quarter Finals' : `Round ${firstRound + index}`);
      groups = rounds.map((_, index) => info.matches.filter(match => indexOf(match.round) === index));
      count = size;
      slots = rounds.map((round, index) => Array.from({ length: size / 2 ** index }, (_, slot) => {
        const number = firstNumber(index) + slot;
        return groups[index].find(match => match.number === number) || { number, round,
          home: `Winner of Match ${firstNumber(index - 1) + slot * 2}`,
          away: `Winner of Match ${firstNumber(index - 1) + slot * 2 + 1}`, status: 'upcoming', drawPlaceholder: true };
      }));
    } else {
      count = Math.max(...groups.map((group, index) => group.length * 2 ** index));
      slots = groups.map((group, index) => Array.from({ length: Math.ceil(count / 2 ** index) }, (_, slot) => group[slot] || null));
      for (let round = slots.length - 2; round >= 0; round--) {
        const available = [...groups[round]], aligned = slots[round].map(() => null);
        slots[round + 1].forEach((parent, index) => {
          if (!parent) return;
          ['home', 'away'].forEach((side, offset) => {
            if (index * 2 + offset >= aligned.length) return;
            const found = available.indexOf(feeder(groups[round], parent, side));
            aligned[index * 2 + offset] = found >= 0 ? available.splice(found, 1)[0] :
              parent[side] ? { missing: true, entrant: parent[side], reference: reference(parent, side, groups[round]) } : null;
          });
        });
        const firstRoundByes = /^Round 1$/i.test(rounds[round]) && groups[round].length >= 2 && powerOfTwo(groups[round].length) &&
          groups[round].every((match, index) => match.number === groups[round][0].number + index) &&
          groups[round].length < groups[round + 1].length * 2 && available.length === 0;
        if (firstRoundByes) aligned.forEach((match, index) => {
          if (match?.missing && !match.reference) aligned[index] = { directEntry: true, entrant: match.entrant };
        });
        slots[round] = aligned.map(match => match || available.shift() || null);
        // Retain unmatched published fixtures without drawing a false link.
        if (available.length) slots[round] = slots[round].map(match => match?.missing && available.length ? available.shift() : match);
      }
    }
    const links = [];
    for (let round = 0; round < slots.length - 1; round++) slots[round + 1].forEach((parent, slot) => {
      if (!parent) return;
      for (let side = 0; side < 2; side++) {
        const child = slots[round][slot * 2 + side], name = side ? 'away' : 'home';
        if (!child || child.missing) continue;
        if (!numbered && (child.directEntry ? child.entrant !== parent[name] : feeder(groups[round], parent, name)?.number !== child.number)) continue;
        links.push({ round, slot, side });
        if (pending(parent[name]) && winner(child)) {
          slots[round + 1][slot] = { ...slots[round + 1][slot], [name]: winner(child) };
        }
      }
    });
    return { ...info, rounds, groups, slots, count, links, completeTree: Boolean(numbered),
      labels: rounds.map((round, index) => numbered ? size / 2 ** index >= 8 ? `${size * 2 / 2 ** index}强` :
        round === 'Final' ? '决赛' : round === 'Semi Finals' ? '半决赛' : '四分之一决赛' : round) };
  }

  function readEvents(source, fallbackYear = new Date().getUTCFullYear()) {
    const year = Number(source.match(/(?:calendarYear\s*=\s*|start\s*:\s*['"])(20\d{2})/)?.[1] || fallbackYear);
    return [...source.matchAll(/add\('([^']+)','[^']+','([^']+)','((?:20\d{2}-)?\d{2}-\d{2})','((?:20\d{2}-)?\d{2}-\d{2})'/gm)]
      .map(([, id, name, start, end]) => {
        if (start.length === 5) start = year + '-' + start;
        if (end.length === 5) end = (Number(start.slice(0, 4)) + (end < start.slice(5) ? 1 : 0)) + '-' + end;
        return { id, name, start, end };
      });
  }

  function matchStart(eventId, value) {
    if (!value) return null;
    const time = value.replace(' ', 'T');
    // WST lists these opening sessions in Berlin local time (CET). Leave corrected UTC slots untouched.
    // https://www.wst.tv/news/2025/september/08/fixtures/
    if (eventId === '2027-german' && /^2027-01-(25T(15|20)|26T(10|15|20)):00:00$/.test(time)) {
      return new Date(time + '+01:00').toISOString().replace('.000Z', 'Z');
    }
    return time + 'Z';
  }

  function matchMetadata(match, attributes) {
    const extra = {};
    for (const side of ['home', 'away']) {
      const from = match[`unallocated${side === 'home' ? 'Home' : 'Away'}PlayerFixtureNumber`];
      if (Number.isInteger(from) && from > 0) extra[`${side}From`] = from;
    }
    const stage = match.stageName || attributes.stages?.find(item => (item.stageID || item.id) === match.stageID)?.name || attributes.stageName;
    if (stage) extra.stage = stage;
    if (match.status === 'Completed' && match.winningPlayerID && ([match.homePlayerScore, match.awayPlayerScore].some(score => score == null) || match.homePlayerScore === match.awayPlayerScore)) {
      const player = ['home', 'away'].find(side => match[`${side}PlayerID`] === match.winningPlayerID);
      const person = player && match[`${player}Player`];
      if (person) {
        extra.walkoverWinner = [person.customFirstName || person.firstName, person.customSurname || person.surname].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        extra.advancementReason = /\bbye\b/i.test(match.name || '') ? 'bye' : 'walkover';
      }
    }
    return extra;
  }

  function regression(previous, next) {
    const current = inspect(next);
    if (current.state === 'invalid') return current.reason;
    if (!previous || previous.source !== next.source) return '';
    const before = inspect(previous);
    if (['ready', 'qualifying', 'groups'].includes(before.state) && previous.matches.length > next.matches.length) return `官方返回的对阵缺少 ${previous.matches.length - next.matches.length} 场，保留上次有效签表并重试`;
    if (before.state !== 'ready') return '';
    const numbers = new Set(current.matches.map(match => match.number));
    const missing = before.matches.filter(match => !numbers.has(match.number));
    return missing.length ? `官方返回的正赛对阵缺少 ${missing.length} 场，保留上次有效签表并重试` : '';
  }
  function findTournaments(event, tournaments) {
    const clean = name => String(name || '').toLowerCase().replace(/world snooker championship/g, 'world championship')
      .replace(/^the /, '').replace(/\b20\d{2}\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const league = /championship league/i.test(event.name);
    const leagueGroup = name => /\bwinners['’]?\s+group\b/i.test(name) ? 'winners' : name.match(/\bgroup\s+(\d+)\b/i)?.[1];
    const group = leagueGroup(event.name);
    const leagueName = name => name.replace(/\bsnooker\b|\binvitational\b/gi, '')
      .replace(/\s*\((?:stage\b|group\b|winners\b)[^)]*\)\s*$/i, '').replace(/[·\s]+(?:group\s+\d+|winners['’]?\s+group)\s*$/i, '');
    const wanted = clean(league ? leagueName(event.name) : event.name);
    const candidates = tournaments.filter(item => {
      const a = item.attributes || {}, name = a.name || '';
      if (!clean(league ? leagueName(name) : name).endsWith(wanted)) return false;
      if (league && group && leagueGroup(name) !== group) return false;
      if (league && !group && /invitational/i.test(name)) return false;
      const start = Date.parse(a.customStartDate || a.startDate);
      return league && !group ? start >= Date.parse(event.start) - 3 * 86400000 && start <= Date.parse(event.end) :
        Math.abs(start - Date.parse(event.start)) <= 3 * 86400000;
    });
    if (candidates.length > 1 && !(league && !group && candidates.every(item => /\(stage\b/i.test(item.attributes.name)))) return [];
    return candidates.sort((a, b) => String(a.attributes.customStartDate || a.attributes.startDate).localeCompare(b.attributes.customStartDate || b.attributes.startDate));
  }
  function combineTournaments(event, records) {
    if (records.length === 1) return records[0];
    const byId = new Map();
    for (const record of records) for (const match of record.matches) byId.set(match.id, { ...match, stage: match.stage || record.name });
    const last = records.at(-1);
    return { ...records[0], name: event.name, matches: [...byId.values()].sort((a, b) =>
      String(a.startsAt || '9999').localeCompare(b.startsAt || '9999') || a.number - b.number),
      sources: records.map(record => record.source), winner: last.winner,
      status: last.winner || records.every(record => record.status === 'ended') ? 'ended' :
        records.some(record => record.status !== 'upcoming') ? 'live' : 'upcoming' };
  }
  return { inspect, layout, readEvents, matchStart, matchMetadata, regression, mainMatches, findTournaments, combineTournaments };
});
