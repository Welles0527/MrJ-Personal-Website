async function collect() {
  const response = await fetch('https://willcodexreset.com/api/reset-radar', { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Source HTTP ${response.status}`);
  const result = await response.json();
  const data = result.data;
  if (result.code !== 0 || !Array.isArray(data?.events) || !Array.isArray(data.timeline) || !Number.isFinite(data.probability48h)) throw new Error('Invalid source payload');
  const day = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
  const events = [...new Map(data.events.filter(e => e.kind === 'reset' && Number.isFinite(Date.parse(e.occurredAt)) && day(e.occurredAt) >= '2026-06-01').map(e => [e.id, { ...e, resetType: e.resetType || (e.title === 'Direct usage reset' ? 'usage' : 'unknown'), date: day(e.occurredAt) }])).values()].sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
  if (!events.length || events.some(e => !['usage', 'banked'].includes(e.resetType))) throw new Error('Missing or unknown reset records');
  if (!Array.isArray(data.tiboPosts) || !Array.isArray(data.tiboRelevantPosts)) throw new Error('Missing Tibo feeds');
  const latestFactors = data.events.filter(e => e.kind !== 'tibo' && Number.isFinite(Date.parse(e.occurredAt))).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).slice(0, 20);
  const snapshot = { latestFactors, tiboPosts: data.tiboPosts, tiboRelevantPosts: data.tiboRelevantPosts, source: 'https://willcodexreset.com/zh', syncedAt: new Date().toISOString(), sourceUpdatedAt: data.updatedAt, timeZone: 'Asia/Shanghai', startDate: '2026-06-01', probability24h: data.probability24h, probability48h: data.probability48h, events, timeline: data.timeline.filter(p => Number.isFinite(Date.parse(p.time)) && Number.isFinite(p.probability48h)), signals: data.events.filter(e => e.kind !== 'reset' && Number.isFinite(Date.parse(e.occurredAt)) && day(e.occurredAt) >= '2026-06-01') };
  if (![data.probability24h, data.probability48h].every(n => Number.isFinite(n) && n >= 0 && n <= 100) ||
      !Number.isFinite(Date.parse(data.updatedAt)) || !snapshot.timeline.length) throw Error('Invalid prediction');
  return snapshot;
}

exports.collect = collect;
exports.main = async (event) => {
  const headers = {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'};
  if (event.httpMethod !== 'GET') return {statusCode:405, headers, body:''};
  try {
    return {statusCode:200, headers, body:JSON.stringify(await collect())};
  } catch (error) {
    console.error('Codex source failed', error.message);
    return {statusCode:502, headers, body:'{"error":"Source unavailable"}'};
  }
};
