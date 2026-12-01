/* CloudBase snapshot reader. Static snapshots remain the offline fallback. */
(() => {
  const envId = 'magicj-web-d5g9yvowj6862f7a2';
  const sdkUrl = 'https://static.cloudbase.net/cloudbase-js-sdk/2.28.6/cloudbase.full.js';

  async function loadCloudSnapshot() {
    if (!window.cloudbase?.init) throw new Error(`CloudBase SDK unavailable: ${sdkUrl}`);
    const app = window.cloudbase.init({ env: envId, region: 'ap-shanghai' });
    const auth = app.auth();
    const getToken = async () => {
      const hasPersonalAccount = () => Boolean(window.localStorage.getItem('mywebsite.site-auth-session.v1'));
      let existing;
      try {
        existing = await auth.getSession?.();
        if (existing?.error) throw new Error(existing.error.message || 'CloudBase session unavailable');
      } catch (error) {
        // This SDK also reports a fresh visitor's missing credentials as a null scope.
        if (hasPersonalAccount() || !/credentials not found|Cannot read properties of null \(reading 'scope'\)|null is not an object.*scope/i.test(error?.message || '')) throw error;
      }
      const existingToken = existing?.data?.session?.access_token;
      if (existingToken) return existingToken;
      // A temporary failure to restore a personal account must not replace its credentials.
      if (hasPersonalAccount()) throw new Error('Personal session temporarily unavailable; using static scores');
      const anonymous = await auth.signInAnonymously();
      if (anonymous?.error) throw new Error(anonymous.error.message || 'CloudBase anonymous session unavailable');
      return anonymous?.data?.session?.access_token;
    };
    const token = navigator.locks?.request
      ? await navigator.locks.request(`mywebsite.auth:${envId}`, getToken)
      : await getToken();
    if (!token) throw new Error('CloudBase anonymous session unavailable');
    const response = await fetch(`https://${envId}.ap-shanghai.tcb-api.tencentcloudapi.com/web?env=${envId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'functions.invokeFunction',
        dataVersion: '2020-01-10',
        env: envId,
        function_name: 'refreshScores',
        request_data: JSON.stringify({ action: 'getSnookerScores' }),
        access_token: token,
        seqId: Math.random().toString(36).slice(2),
      }),
    });
    if (!response.ok) throw new Error(`CloudBase function request failed (${response.status})`);
    const body = await response.json();
    const result = typeof body?.data?.response_data === 'string'
      ? JSON.parse(body.data.response_data)
      : body?.data?.response_data;
    const snapshot = result?.snapshot;
    if (!snapshot || snapshot.version !== 1 || !snapshot.events) {
      throw new Error('CloudBase returned an invalid snooker snapshot');
    }
    return snapshot;
  }

  // When the cloud cannot reach WST, refresh known fixtures from the same
  // official tournament directly. Keep the draw timestamp for future merges.
  async function refreshDelayedScores(snapshot) {
    const today = new Date().toISOString().slice(0, 10);
    const events = { ...snapshot.events };
    await Promise.all(Object.entries(events).map(async ([id, event]) => {
      const uuid = event.source?.match(/^https:\/\/www\.wst\.tv\/matches\/([a-f\d-]{36})$/i)?.[1];
      if (!uuid || Date.now() - Date.parse(event.fetchedAt) < 6 * 60000 ||
          !event.matches.some(m => m.startsAt?.startsWith(today))) return;
      try {
        const response = await fetch('https://tournaments.snooker.web.gc.wstservices.co.uk/v2/' + uuid,
          { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000) });
        if (!response.ok) return;
        const { data } = await response.json();
        if (data?.id !== uuid || !Array.isArray(data.attributes?.matches)) return;
        const latest = new Map(data.attributes.matches.filter(m => m.published !== false).map(m => [m.matchID, m]));
        const matches = event.matches.map(match => {
          const row = latest.get(match.id);
          if (!row || !['Completed', 'Live', 'Suspended'].includes(row.status) ||
              ![row.homePlayerScore, row.awayPlayerScore].every(n => Number.isInteger(n) && n >= 0)) return match;
          const names = [row.homePlayer, row.awayPlayer].map(player => player && [player.customFirstName || player.firstName, player.customSurname || player.surname].filter(Boolean).join(' ').trim());
          if (names[0] !== match.home || names[1] !== match.away) return match;
          return { ...match, homeScore: row.homePlayerScore, awayScore: row.awayPlayerScore,
            status: { Completed:'ended', Live:'live', Suspended:'suspended' }[row.status], sourceStatus: row.status };
        });
        events[id] = { ...event, matches };
      } catch { /* Keep the last confirmed scores and retry on the next poll. */ }
    }));
    return { ...snapshot, events };
  }

  let pending;
  window.CUE_LOAD_CLOUD_SCORES = () => {
    if (pending) return pending;
    pending = (async () => {
      let timer;
      try {
        const snapshot = await Promise.race([
          loadCloudSnapshot(),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CloudBase snapshot timeout')), 8000); }),
        ]).catch(error => { if (window.CUE_LIVE_SCORES) return window.CUE_LIVE_SCORES; throw error; });
        const merged = window.CueScoreCache?.merge(window.CUE_LIVE_SCORES, window.CueScoreCache.read(), snapshot) || snapshot;
        window.CueScoreCache?.save(merged);
        window.CUE_LIVE_SCORES = await refreshDelayedScores(merged);
        return window.CUE_LIVE_SCORES;
      } finally { clearTimeout(timer); }
    })().finally(() => { pending = null; });
    return pending;
  };
})();
