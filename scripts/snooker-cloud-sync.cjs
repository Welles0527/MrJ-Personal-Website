"use strict";
const drawTools = require('./snooker-draw.cjs');

const WST_ENDPOINT = "https://tournaments.snooker.web.gc.wstservices.co.uk/v2/";
const RANKINGS_ENDPOINT = 'https://rankings.snooker.web.gc.wstservices.co.uk/v2?rankingsLimit=200&showOfficial=true';
const MAXIMUMS_URL = 'https://www.wst.tv/147s/allofficial147s/';
const normalizeRankings = (payload, fetchedAt) => {
  const board = payload?.data?.find(item => item.id === 'abfba8fe-1423-5a2a-a96b-d77e8b413ca8');
  if (!board || board.attributes.live !== false || board.attributes.published !== true) throw new Error('Official world rankings unavailable');
  const rows = [...board.attributes.positions].sort((a, b) => a.position - b.position).slice(0, 16);
  if (rows.length !== 16 || rows.some((row, i) => row.position !== i + 1 || !row.playerID ||
      !row.player?.firstName || !row.player?.surname || !Number.isFinite(row.prizeMoney) || row.prizeMoney < 0) ||
      new Set(rows.map(row => row.playerID)).size !== 16) throw new Error('Invalid official top 16');
  return { fetchedAt, basis: board.attributes.recalculateAfter, source: 'https://www.wst.tv/rankings/',
    players: rows.map(row => ({ id: row.playerID, rank: row.position,
      name: `${row.player.firstName} ${row.player.surname}`, amount: row.prizeMoney })) };
};
const normalizeMaximums = (html, fetchedAt, minimum = 246) => {
  const page = String(html || '');
  const introduction = page.indexOf('Steve Davis made the first ever official 147');
  const contentStart = page.lastIndexOf("content:'", introduction);
  const boundary = /',(?:contentDouble:[^,]+,)?imageKey:/g;
  boundary.lastIndex = Math.max(0, introduction);
  const contentEnd = boundary.exec(page)?.index ?? -1;
  if (introduction < 0 || contentStart < 0 || contentEnd < 0) {
    throw new Error('WST 147 list content missing');
  }
  const text = page.slice(contentStart + 9, contentEnd)
    .replace(/\\n/g, '\n')
    .replace(/\\'/g, "'")
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&rsquo;|&#8217;/gi, '’')
    .replace(/&amp;/gi, '&');
  const rows = [...text.matchAll(/^\s*(\d{1,3})\s*\.\s*([A-Za-z][A-Za-z .’'\-]+?)(?:\s*[–,-]\s*|\s+)(?:19|20)\d{2}\b/gm)]
    .map(([, number, name]) => ({ number: Number(number), name: name.replace(/\s+/g, ' ').trim() }));
  if (rows.length < minimum || rows.some((row, index) => row.number !== index + 1)) {
    throw new Error(`Incomplete WST 147 list (${rows.length} entries; sequence ${rows.slice(0, 3).map(row => row.number)} ... ${rows.slice(-3).map(row => row.number)})`);
  }
  const counts = new Map();
  for (const { name } of rows) {
    const key = name.replace(/[‘’]/g, "'");
    const record = counts.get(key) || { name: key, count: 0 };
    record.count += 1;
    counts.set(key, record);
  }
  const players = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { fetchedAt, source: MAXIMUMS_URL, total: rows.length, players };
};
// Use the existing five-minute timer. Refresh one honours source per run, after live results.
const association = 'https://www.wpbsa.com';
const tour = 'https://www.wst.tv';
const cleanText = text => text.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&rsquo;|&#8217;|[‘’]/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const totals = names => {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};

function tableRows(page, id, headings) {
  const table = page.split('id="' + id + '"')[1]?.split('</table>')[0] || '';
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row =>
    [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell => cleanText(cell[1])));
  if (rows.shift()?.join(' ') !== headings || rows.some(row => row.length !== 2 || !row[0] || !row[1])) {
    throw new Error('Unexpected WPBSA table: ' + id);
  }
  return rows;
}

function countTable(page, id, headings, minimum) {
  const rows = tableRows(page, id, headings).map(([name, value]) => [name, Number(value.replace(/\*$/, ''))]);
  if (rows.length < minimum || new Set(rows.map(row => row[0])).size !== rows.length || rows.some(([, n], i) =>
    !Number.isInteger(n) || n < 1 || (i && n > rows[i - 1][1]))) throw new Error('Invalid count table');
  return rows;
}

function champions(page, firstYear) {
  const list = page.match(/Roll of Honour.{0,160}?body:"([^"]+)"/i)?.[1];
  const years = list?.split(/<br\s*\/?>/i).map(line => cleanText(line).match(/^(\d{4}) (.+)$/)).reverse();
  if (!years || years.length < 2027 - firstYear || years.some((m, i) => !m || +m[1] !== firstYear + i)) {
    throw new Error('Incomplete WST roll of honour');
  }
  return years.map(m => m[2]);
}

// WST writes the record in words ("five minutes and eight seconds").
function clockNumber(value) {
  if (/^\d+$/.test(value)) return +value;
  const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const [first, second] = value.toLowerCase().split(/[- ]/);
  const tens = ['twenty', 'thirty', 'forty', 'fifty'].indexOf(first);
  const ones = units.indexOf(second);
  if (tens === -1) return second ? NaN : units.indexOf(first);
  if (second && (ones <= 0 || ones > 9)) return NaN;
  return 20 + tens * 10 + (second ? ones : 0);
}

const honourSources = {
  async titles(get) {
    const html = await get(association + '/about-us/history/ranking-event-winners/');
    const event = html.match(/Updated following (?:the )?([^<)]+)\)/i)?.[1];
    if (!event) throw new Error('Missing WPBSA update reference');
    return { label: cleanText(event), rows: countTable(html, 'tablepress-1', 'Name Titles', 84) };
  },
  async weeks(get) {
    const html = await get(association + '/rankings/ranking-records/');
    const date = html.match(/Total Weeks Spent As World Number One \(updated (\d\d)\/(\d\d)\/(\d{4})\)/i);
    const seasons = tableRows(html, 'season-number-one', 'Season Player');
    if (!date || seasons.length < 50 || seasons.some(([s], i) => parseInt(s, 10) !== 1976 + i)) {
      throw new Error('Incomplete WPBSA ranking history');
    }
    return { label: date[3] + '-' + date[2] + '-' + date[1], rows: countTable(html, 'total-weeks', 'Name Weeks', 12),
      season: seasons.at(-1)[0], leaders: totals(seasons.map(row => row[1])) };
  },
  async crown(get) {
    const lists = await Promise.all(['worldchampionship', 'ukchampionship', 'themasters'].map(async (path, index) =>
      champions(await get(tour + '/' + path + '/'), index === 2 ? 1975 : 1977)));
    const years = lists.map((names, i) => names.length + (i === 2 ? 1974 : 1976));
    // The Crucible roll starts in 1977. The only Triple Crown member with an earlier world title won in 1972.
    lists[0].push('Alex Higgins');
    const counts = lists.map(names => new Map(totals(names)));
    const rows = [...counts[0].keys()].filter(name => counts.every(table => table.has(name))).map(name => {
      const wins = counts.map(table => table.get(name));
      return [name, wins.reduce((sum, n) => sum + n, 0), ...wins];
    }).sort((a, b) => b[1] - a[1]);
    if (rows.length < 11) throw new Error('Incomplete Triple Crown membership');
    return { rows, years };
  },
  async fastest(get) {
    const page = await get(tour + '/147s/fascinatingfactsabout147s/');
    const line = cleanText(page.match(/fastest ever 147\?",body:"([^"]+)/i)?.[1] || '');
    const match = line.match(/(\d{4}) ([^,]+), (.+?) made a 147 in (?:just )?([\w-]+) minutes? and ([\w-]+(?: [a-z]+)?) seconds?/i);
    if (!match) throw new Error('Unrecognised WST timing');
    const minutes = clockNumber(match[4]), remainder = clockNumber(match[5]);
    const seconds = minutes * 60 + remainder;
    if (!Number.isInteger(seconds) || minutes < 1 || remainder < 0 || remainder >= 60 || seconds > 308 || match[3].length > 60) {
      throw new Error('Invalid WST time');
    }
    return { rows: [[match[3], seconds, +match[1], match[2]]] };
  },
};

function failureReason(error) {
  if (error?.name === 'TimeoutError' || error?.message?.includes('deadline')) return 'timeout';
  if (error?.name === 'TypeError') return 'network';
  if (error?.message === 'Older honours data') return 'stale';
  return error?.message?.match(/^Calendar HTTP (\d{3})$/)?.[1] || 'format';
}

function retryInterval(last) {
  if (!last?.failed) return 86400000;
  // Older snapshots did not distinguish failed requests from invalid data.
  return last.reason ? 3600000 : 0;
}

// WST's complete list through March 2024 covers these players without current
// WPBSA profiles. A change to any career total requires a fresh profile check.
const historicalTotals = new Map([
  ['Stephen Hendry', 36], ['Steve Davis', 28], ['John Parrott', 9], ['Peter Ebdon', 9],
  ['Ken Doherty', 6], ['Ray Reardon', 5], ['Stephen Lee', 5],
]);

async function seasonRows(get, name, count) {
  const slug = name.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-');
  const page = await get(association + '/player/' + slug + '/');
  // Some profile heading counts lag the list, e.g. Ali Carter's seventh title.
  const list = page.match(/WST Ranking Event Titles\s*\(\d+\)<\/h\d>\s*<ul[^>]*>([\s\S]*?)<\/ul>/i);
  if (!list) throw new Error('Missing ranking titles');
  const years = [...list[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(m => {
    const [, season, titles] = cleanText(m[1]).match(/^(\d{4}\/\d{2}):\s*(.+)$/) || [];
    if (!season) throw new Error('Missing season');
    return [name, titles.split(/,\s*/).length, season];
  });
  if (years.reduce((sum, row) => sum + row[1], 0) !== count) throw new Error('Incomplete player history');
  return years.filter(row => row[1] >= 5);
}

async function checkSeason(books, get, now) {
  const previous = books.seasons || { reviewed: {}, rows: [] };
  const pending = books.titles?.rows?.filter(([name, count]) => {
    const last = previous.reviewed[name];
    return count >= 5 && last?.count !== count && !(last?.failed && now - Date.parse(last.checkedAt) < retryInterval(last));
  });
  if (!pending?.length) return;
  const checkedAt = now.toISOString();
  const next = { ...previous, reviewed: { ...previous.reviewed } };
  const history = pending.filter(([name, count]) => historicalTotals.get(name) === count);
  const groups = pending.filter(pair => !history.includes(pair)).slice(0, 2).map(pair => [pair]);
  if (history.length) groups.unshift(history);
  async function check(group) {
    try {
      let rows;
      if (group === history) {
        const article = cleanText(await get(tour + '/news/2024/march/24/trump-wins-fifth-title-of-marvellous-season/'));
        if (!/only other players[^.]+Hendry \(five in 1990\/91\)[^.]+Ding[^.]+Selby[^.]+O'Sullivan/i.test(article)) {
          throw new Error('Unrecognised WST season record');
        }
        rows = group.some(([name]) => name === 'Stephen Hendry') ? [['Stephen Hendry', 5, '1990/91']] : [];
      } else {
        rows = await seasonRows(get, ...group[0]);
      }
      for (const [name, count] of group) {
        next.reviewed[name] = { checkedAt, count, source: group === history ? 'WST' : 'WPBSA' };
      }
      next.rows = next.rows.filter(row => !group.some(([name]) => name === row[0])).concat(rows);
      next.checkedAt = checkedAt;
    } catch (error) {
      for (const [name] of group) next.reviewed[name] = { checkedAt, failed: true, reason: failureReason(error) };
    }
  }
  // One shared archive and at most two changed profiles per five-minute cycle.
  await Promise.all(groups.map(check));
  books.seasons = next;
}

async function refreshHonours(previous, now, fetchImpl) {
  const books = { ...previous };
  const checkedAt = now.toISOString();
  const get = url => requestText(url, fetchImpl);
  for (const [key, load] of Object.entries(honourSources)) {
    const last = books[key];
    if (now - Date.parse(last?.checkedAt) < retryInterval(last)) continue;
    try {
      const result = await load(get);
      if (result.rows.length < (last?.rows?.length || 0) || (key === 'weeks' && result.label < last?.label) ||
          (key === 'titles' && result.rows[0][1] < last?.rows?.[0]?.[1]) ||
          (key === 'fastest' && result.rows[0][1] > last?.rows?.[0]?.[1]) ||
          (key === 'crown' && result.years.some((year, i) => year < last?.years?.[i]))) {
        throw new Error('Older honours data');
      }
      books[key] = { ...result, fetchedAt: checkedAt, checkedAt };
    } catch (error) {
      books[key] = { ...last, checkedAt, failed: true, reason: failureReason(error) };
    }
    return books;
  }
  await checkSeason(books, get, now);
  return books;
}

const CALENDAR_URL = "https://www.magicj.cn/officialwebsite/snooker-calendar/index.html";
const COLLECTION = "snookerLiveScores";
const INTERVAL_MS = 5 * 60 * 1000;
const SNAPSHOT_ID = "current";

const readEvents = drawTools.readEvents;

const findTournament = (event, tournaments) => {
  const candidates = drawTools.findTournaments(event, tournaments);
  return candidates.length === 1 ? candidates[0] : null;
};

const normalizeTournament = (id, tournament, fetchedAt) => {
  const attributes = tournament?.data?.attributes;
  if (!attributes || !Array.isArray(attributes.matches)) throw new Error("WST tournament response has no matches array");
  const statusMap = {
    Scheduled: "upcoming",
    Live: "live",
    Completed: "ended",
    Postponed: "postponed",
    Suspended: "suspended",
    Cancelled: "cancelled",
    Abandoned: "cancelled",
  };
  const playerName = (player, fallback) => player
    ? [player.customFirstName || player.firstName, player.customSurname || player.surname]
      .filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
    : String(fallback || "To be decided").replace(/\s+/g, " ").trim();
  const matches = attributes.matches
    .filter((match) => match.published !== false)
    .map((match) => {
      if (!match.matchID || !match.round || !statusMap[match.status]) {
        throw new Error(`Unknown WST match status/shape: ${match.status}`);
      }
      const names = String(match.name || "").split(" vs ");
      const scores = [match.homePlayerScore, match.awayPlayerScore];
      if (scores.some((score) => score !== null && (!Number.isInteger(score) || score < 0))) {
        throw new Error("Invalid WST score");
      }
      const metadata = drawTools.matchMetadata(match, attributes);
      if (["Live", "Completed"].includes(match.status) && scores.some((score) => score === null) && !metadata.walkoverWinner) {
        throw new Error("Missing WST score");
      }
      const startsAt = match.startDateTime ? `${match.startDateTime.replace(" ", "T")}Z` : null;
      if (startsAt && !Number.isFinite(Date.parse(startsAt))) throw new Error("Invalid WST start time");
      const end = match.status === 'Completed' && (match.endDateTime || match.endedAt || match.completedAt);
      const endedAt = typeof end === 'string' && Date.parse(end.replace(' ', 'T').replace(/(T[\d:.]+)$/, '$1Z'));
      return {
        id: match.matchID,
        round: match.round,
        number: match.fixtureNumber,
        home: playerName(match.homePlayer, names[0]),
        away: playerName(match.awayPlayer, names[1]),
        homeScore: scores[0],
        awayScore: scores[1],
        startsAt,
        ...(Number.isFinite(endedAt) && (!startsAt || endedAt >= Date.parse(startsAt))
          ? { endedAt: new Date(endedAt).toISOString() } : {}),
        status: statusMap[match.status],
        sourceStatus: match.status,
        sourceDetail: match.statusMeta || null,
        source: `https://www.wst.tv/match-centre/${match.matchID}`,
        ...metadata,
      };
    })
    .sort((left, right) => (left.startsAt || "9999").localeCompare(right.startsAt || "9999") || left.number - right.number);
  const final = matches.find((match) => /^(the )?final$/i.test(match.round) && match.status === "ended");
  return {
    id,
    name: attributes.name,
    ...(attributes.stageName ? { stage: attributes.stageName } : {}),
    status: attributes.winner || final ? "ended"
      : matches.some((match) => ["live", "ended", "suspended"].includes(match.status)) ? "live" : "upcoming",
    fetchedAt,
    matches,
    winner: attributes.winner || (final
      ? final.walkoverWinner || (final.homeScore > final.awayScore ? final.home : final.away)
      : null),
    source: `https://www.wst.tv/matches/${tournament.data.id}`,
  };
};

const requestJson = async (url, fetchImpl) => {
  const target = new URL(url);
  if (![new URL(WST_ENDPOINT).origin, new URL(RANKINGS_ENDPOINT).origin].includes(target.origin)) throw new Error("Unexpected WST pagination host");
  const response = await fetchImpl(target, {
    signal: AbortSignal.timeout(25000),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`WST HTTP ${response.status}`);
  return response.json();
};

const requestText = async (url, fetchImpl) => {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(25000),
    headers: { Accept: "text/html" },
  });
  if (!response.ok) throw new Error(`Calendar HTTP ${response.status}`);
  return response.text();
};

const emptySnapshot = () => ({ version: 1, intervalMs: INTERVAL_MS, events: {}, failures: {} });

// WST usually supplies only a start time. Record a transition once, never
// assign the first import time to a whole archive of completed matches.
function trackResults(previous, next) {
  if (!previous || previous.source !== next.source) return next;
  const before = new Map(previous.matches.map(match => [match.id, match]));
  for (const match of next.matches) {
    const old = before.get(match.id);
    if (!old || match.status !== 'ended' || old.home !== match.home || old.away !== match.away) continue;
    if (old.status === 'ended') {
      if (old.endedAt && !match.endedAt) match.endedAt = old.endedAt;
      if (old.resultConfirmedAt) match.resultConfirmedAt = old.resultConfirmedAt;
    } else if (['live', 'suspended', 'upcoming'].includes(old.status)) {
      match.resultConfirmedAt = next.fetchedAt;
    }
  }
  return next;
}

async function readSnookerSnapshot(db) {
  try {
    const result = await db.collection(COLLECTION).doc(SNAPSHOT_ID).get();
    const record = result.data?.[0];
    return record?.snapshot || null;
  } catch (error) {
    if (String(error?.code || '').includes('COLLECTION_NOT_EXIST')) return null;
    throw error;
  }
}

async function ensureSnookerCollection(db) {
  try {
    await db.createCollection(COLLECTION);
  } catch (error) {
    const message = `${error?.code || ''} ${error?.message || ''}`;
    if (!/already|exist|duplicate/i.test(message)) throw error;
  }
}

async function refreshSnookerScores(db, { now = new Date(), fetchImpl = fetch } = {}) {
  // Leave time to persist successful results even when several upstream calls stall.
  const deadline = Date.now() + 42000;
  const request = fetchImpl;
  const withTimeout = limit => (url, options) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Collection deadline reached; retry next cycle');
    return request(url, { ...options, signal: AbortSignal.timeout(Math.min(limit, remaining)) });
  };
  fetchImpl = withTimeout(6000);
  await ensureSnookerCollection(db);
  const previous = (await readSnookerSnapshot(db)) || emptySnapshot();
  const fetchedAt = now.toISOString();
  const next = { ...previous, intervalMs: INTERVAL_MS, checkedAt: fetchedAt, failures: {}, events: { ...previous.events } };
  // An established tournament can refresh without re-discovering its ID. This
  // also works if the calendar, rankings or tournament listing is unavailable.
  const day = fetchedAt.slice(0, 10);
  const refreshed = new Set();
  const current = Object.entries(previous.events).filter(([, event]) =>
    !event.sources && event.matches?.some(match => match.startsAt?.startsWith(day)) &&
    /^https:\/\/www\.wst\.tv\/matches\/[0-9a-f-]{36}$/i.test(event.source));
  await Promise.all(current.map(async ([id, event]) => {
    try {
      const uuid = event.source.split('/').pop();
      const payload = await requestJson(WST_ENDPOINT + uuid, fetchImpl);
      if (payload.data?.id !== uuid) throw new Error('Official tournament identity changed');
      const result = normalizeTournament(id, payload, fetchedAt);
      const regression = drawTools.regression(event, result);
      if (regression || !result.matches.length) throw new Error(regression || 'Official fixtures missing');
      next.events[id] = trackResults(event, result);
      refreshed.add(id);
    } catch (error) {
      next.failures[id] = { checkedAt: fetchedAt, message: error.message };
    }
  }));
  // The timer runs every 5 minutes; only fetch rankings when at least 30 minutes old.
  if (!previous.rankings || now - Date.parse(previous.rankings.fetchedAt) >= 30 * 60 * 1000) {
    try {
      next.rankings = normalizeRankings(await requestJson(RANKINGS_ENDPOINT, fetchImpl), fetchedAt);
    } catch (error) {
      next.failures.rankings = { checkedAt: fetchedAt, message: error.message };
    }
  }
  if (!previous.maximums || now - Date.parse(previous.maximums.fetchedAt) >= 60 * 60 * 1000) {
    try {
      next.maximums = normalizeMaximums(
        await requestText(MAXIMUMS_URL, fetchImpl), fetchedAt, previous.maximums?.total || 246
      );
    } catch (error) {
      next.failures.maximums = { checkedAt: fetchedAt, message: error.message };
    }
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
  const cutoff = new Date(Date.parse(today) - 2 * 86400000).toISOString().slice(0, 10);
  const tournaments = [];
  let url = WST_ENDPOINT;
  try {
    const calendar = await requestText(CALENDAR_URL, fetchImpl);
    const source = /<script\b[^>]*\bsrc=["'](?:\.\/)?tournaments\.js(?:\?[^"']*)?["']/i.test(calendar)
      ? await requestText(new URL('tournaments.js', CALENDAR_URL).href, fetchImpl) : calendar;
    const schedule = readEvents(source, Number(today.slice(0, 4)));
    if (!schedule.length) throw new Error('未能读取斯诺克赛事列表');
    const events = schedule.filter((event) => event.end >= cutoff || previous.events[event.id] && previous.events[event.id].status !== 'ended');
    for (let page = 0; url && page < 10; page += 1) {
      const response = await requestJson(url, fetchImpl);
      if (!Array.isArray(response.data)) throw new Error("Invalid WST tournament list");
      tournaments.push(...response.data);
      url = response.links?.next || null;
    }
    if (url) throw new Error("Incomplete WST tournament list");
    for (const event of events) {
      if (refreshed.has(event.id)) continue;
      try {
        const tournamentsForEvent = drawTools.findTournaments(event, tournaments);
        if (!tournamentsForEvent.length) throw new Error("WST 尚无可匹配的赛事数据");
        const records = [];
        for (const tournament of tournamentsForEvent) records.push(normalizeTournament(event.id, await requestJson(WST_ENDPOINT + tournament.id, fetchImpl), fetchedAt));
        const result = drawTools.combineTournaments(event, records);
        const previousEvent = previous.events[event.id];
        if (!result.matches.length && previousEvent?.matches.length) throw new Error('WST 尚未返回原有场次，保留上次记录并重试');
        const regression = drawTools.regression(previousEvent, result);
        if (regression) throw new Error(regression);
        next.events[event.id] = trackResults(previousEvent, result);
        delete next.failures[event.id];
      } catch (error) {
        next.failures[event.id] = { checkedAt: fetchedAt, message: error.message };
      }
    }
  } catch (error) {
    next.failures.source = { checkedAt: fetchedAt, message: error.message };
  }
  if (deadline - Date.now() > 6500) {
    try {
      next.honours = await refreshHonours(previous.honours, now, withTimeout(12000));
    } catch {
      next.failures.honours = { checkedAt: fetchedAt, message: 'Honours refresh unavailable' };
    }
  }
  await db.collection(COLLECTION).doc(SNAPSHOT_ID).set({
    snapshot: next,
    updatedAt: fetchedAt,
    source: "WST 官方赛事数据",
  });
  const updated = Object.values(next.events).filter((event) => event.fetchedAt === fetchedAt);
  return {
    success: true,
    checkedAt: fetchedAt,
    draws: updated.map(event => ({ id: event.id, state: drawTools.inspect(event).state, matches: drawTools.mainMatches(event).length })),
    updated: updated.map((event) => ({
      id: event.id,
      matches: event.matches.length,
      live: event.matches.filter((match) => match.status === "live").length,
      completed: event.matches.filter((match) => match.status === "ended").length,
    })),
    failures: next.failures,
  };
}

// Called only after the entry point has verified the platform timer context.
const scheduledRefreshAction = event => event?.TriggerName === 'refresh-snooker-every-5-minutes'
  ? 'refreshSnookerScores' : 'refreshAll';

module.exports = { refreshHonours, findTournament, normalizeTournament, normalizeRankings, normalizeMaximums, readEvents, readSnookerSnapshot, refreshSnookerScores, scheduledRefreshAction };
