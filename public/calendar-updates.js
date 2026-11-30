(() => {
  'use strict';
  const marker = document.querySelector('meta[name="calendar-version"]');
  if (!marker) return;
  const pagePath = location.pathname.replace(/^\/officialwebsite\//, '').replace(/\/$/, '/index.html');
  const manifestUrl = new URL('/officialwebsite/calendar-version.json', location.origin);
  const restoreKey = 'magicj.calendar-update.restore';
  let checking = false;
  let dirty = false;
  let latest = '';
  let notice;

  function showNotice() {
    if (notice) return;
    notice = document.createElement('button');
    notice.type = 'button';
    notice.textContent = '新版已就绪，点击更新';
    notice.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9999;padding:12px 18px;border:1px solid currentColor;border-radius:12px;background:#202020;color:#fff;font:14px/1.4 system-ui;cursor:pointer';
    notice.onclick = () => { dirty = false; void applyUpdate(true).catch(() => {}); };
    document.body.append(notice);
  }

  async function applyUpdate(confirmed = false) {
    if (!latest || document.hidden) return;
    if (!confirmed && (dirty || document.querySelector('dialog[open]'))) { showNotice(); return; }
    const permission = new Event('calendar-can-update', { cancelable: true });
    window.dispatchEvent(permission);
    if (permission.defaultPrevented) { showNotice(); return; }
    const target = new URL(location.href);
    target.searchParams.set('_calendarVersion', latest);
    const response = await fetch(target, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return;
    const next = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (next.querySelector('meta[name="calendar-version"]')?.content !== latest) return;
    const state = { path: pagePath, version: latest, scroll: scrollY };
    window.dispatchEvent(new CustomEvent('calendar-before-update', { detail: state }));
    try {
      const attemptKey = 'magicj.calendar-update.attempt:' + pagePath;
      if (!confirmed && sessionStorage.getItem(attemptKey) === latest) { showNotice(); return; }
      sessionStorage.setItem(attemptKey, latest);
      sessionStorage.setItem(restoreKey, JSON.stringify(state));
    } catch { /* Navigation still works when storage is unavailable. */ }
    location.replace(target.href);
  }

  async function check() {
    if (checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      manifestUrl.searchParams.set('checked', String(Date.now()));
      const response = await fetch(manifestUrl, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) return;
      const manifest = await response.json();
      const version = manifest.schema === 1 && manifest.pages?.[pagePath]?.version;
      if (!/^[a-f0-9]{24}$/.test(version || '') || version === marker.content) return;
      latest = version;
      await applyUpdate();
    } catch { /* Keep the working page during a network interruption. */ }
    finally { checking = false; }
  }

  document.addEventListener('input', event => {
    if (event.target.matches('textarea,input:not([type="checkbox"]):not([type="radio"]):not([type="range"])')) dirty = true;
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  window.addEventListener('pageshow', check);
  setInterval(check, 60000);
  try {
    const state = JSON.parse(sessionStorage.getItem(restoreKey));
    if (state?.path === pagePath && state.version === marker.content) {
      sessionStorage.removeItem(restoreKey);
      window.dispatchEvent(new CustomEvent('calendar-after-update', { detail: state }));
      requestAnimationFrame(() => scrollTo(0, state.scroll || 0));
    }
  } catch { /* No state to restore. */ }
  void check();
})();
