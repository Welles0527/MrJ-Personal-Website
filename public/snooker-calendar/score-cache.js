/* Public snooker snapshots only. Account and favorite data are never stored here. */
(() => {
  'use strict';
  const key = 'magicj.snooker-scores.v1';
  const valid = snapshot => snapshot?.version === 1 && snapshot.events && typeof snapshot.events === 'object';
  const newer = (a, b) => !b || Date.parse(a?.fetchedAt) > Date.parse(b?.fetchedAt);

  function merge(...snapshots) {
    const result = { version: 1, events: {} };
    const retained = {};
    for (const snapshot of snapshots.filter(valid)) {
      for (const [id, record] of Object.entries(snapshot.events)) {
        if (!Array.isArray(record?.matches) || !Number.isFinite(Date.parse(record.fetchedAt))) continue;
        if (newer(record, result.events[id])) {
          const regression = record.source && window.CueDrawModel?.regression(result.events[id], record);
          if (regression) retained[id] = { checkedAt: snapshot.checkedAt || record.fetchedAt, message: regression };
          else { result.events[id] = record; delete retained[id]; }
        }
      }
      for (const name of ['rankings', 'maximums']) {
        if (snapshot[name] && newer(snapshot[name], result[name])) result[name] = snapshot[name];
      }
      if (snapshot.honours) {
        result.honours ||= {};
        for (const name of ['titles', 'weeks', 'crown', 'fastest', 'seasons']) {
          const book = snapshot.honours[name], last = result.honours[name];
          if (!book || (last && Date.parse(last.checkedAt) > Date.parse(book.checkedAt))) continue;
          result.honours[name] = book.failed && last?.rows ? { ...last, checkedAt: book.checkedAt, failed: true } : book;
        }
      }
      if (!result.checkedAt || Date.parse(snapshot.checkedAt) > Date.parse(result.checkedAt)) {
        result.checkedAt = snapshot.checkedAt;
        result.failures = snapshot.failures || {};
      }
    }
    result.failures = { ...result.failures, ...retained };
    return result;
  }

  function read() {
    try {
      const snapshot = JSON.parse(localStorage.getItem(key));
      return valid(snapshot) ? merge(snapshot) : null;
    } catch { return null; }
  }

  function save(snapshot) {
    if (!valid(snapshot)) return;
    try { localStorage.setItem(key, JSON.stringify(merge(read(), snapshot))); } catch { /* Storage may be unavailable. */ }
  }

  window.CueScoreCache = { read, save, merge };
})();
