window.startCodexSync = function (display) {
  const interval = 2 * 60 * 60 * 1000;
  const url = '/api/codex-reset';
  const validPercent = n => Number.isFinite(n) && n >= 0 && n <= 100;
  let lastSync = 0;
  // Keep the last validated response only while this page is open.
  let lastData = null;
  let running = false;
  let timer;
  function show(data, message) {
    const time = lastSync ? new Date(lastSync).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai', hour12:false}) : '暂无';
    if (data) lastData = data;
    display(lastData, [message, '最后同步：' + time + (lastSync ? '（北京时间）' : '')].filter(Boolean).join(' · '), Boolean(message));
  }
  async function refresh() {
    if (running || document.hidden) return;
    running = true;
    clearTimeout(timer);
    timer = null;
    try {
      const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      const synced = Date.parse(data.syncedAt);
      const source = Date.parse(data.sourceUpdatedAt);
      if (!Number.isFinite(synced) || !Number.isFinite(source) ||
          !validPercent(data.probability48h) || !validPercent(data.probability24h) ||
          !Array.isArray(data.events) || !Array.isArray(data.timeline) || !data.timeline.length) {
        throw new Error('invalid data');
      }
      if (synced < lastSync || (lastData && source < Date.parse(lastData.sourceUpdatedAt))) {
        show(null, '同步失败，数据版本异常');
        return;
      }
      lastSync = synced;
      const remaining = Math.min(synced, source) + interval - Date.now();
      if (remaining <= 0) {
        show(data, '源站数据已超过 2 小时，概率可能已过期');
      } else {
        show(data, '');
        timer = setTimeout(refresh, Math.min(remaining, interval));
      }
    } catch {
      show(null, '同步失败，请稍后重试');
    } finally {
      running = false;
      if (!timer) timer = setTimeout(refresh, 5 * 60 * 1000);
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  refresh();
};
