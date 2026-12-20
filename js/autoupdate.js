// Auto-refresh open tabs when a new Vercel deployment goes live after a GitHub push.
(() => {
  'use strict';

  const POLL_MS = 15000;
  const RELOAD_KEY = 'lo_autoupdate_reloaded_ver';
  let baselineVersion = null;
  let reloading = false;
  let inFlight = false;
  let pollTimer = null;

  function showUpdateBanner() {
    if (document.getElementById('lo-update-banner')) return;
    const el = document.createElement('div');
    el.id = 'lo-update-banner';
    el.textContent = 'NEW UPDATE LIVE — REFRESHING...';
    el.style.position = 'fixed';
    el.style.left = '50%';
    el.style.bottom = '22px';
    el.style.transform = 'translateX(-50%)';
    el.style.zIndex = '999999';
    el.style.padding = '10px 18px';
    el.style.background = 'rgba(12, 10, 12, 0.94)';
    el.style.border = '1px solid rgba(215, 48, 48, 0.85)';
    el.style.color = '#f5f1ec';
    el.style.fontFamily = "'Special Elite', monospace";
    el.style.fontSize = '13px';
    el.style.letterSpacing = '0.09em';
    el.style.textTransform = 'uppercase';
    el.style.pointerEvents = 'none';
    el.style.boxShadow = '0 6px 24px rgba(0, 0, 0, 0.65)';
    document.body.appendChild(el);
  }

  function triggerReload(nextVersion) {
    if (reloading) return;
    try {
      if (window.sessionStorage.getItem(RELOAD_KEY) === nextVersion) {
        baselineVersion = nextVersion;
        return;
      }
      window.sessionStorage.setItem(RELOAD_KEY, nextVersion);
    } catch (e) {}
    reloading = true;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    showUpdateBanner();
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (e) {
        window.location.href = window.location.href;
      }
    }, 1400);
  }

  async function checkVersion() {
    if (reloading || inFlight) return;
    inFlight = true;
    try {
      const res = await fetch('/api/version?t=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const ver = data && typeof data.version === 'string' ? data.version.trim() : '';
      if (!ver) return;
      if (baselineVersion === null) {
        baselineVersion = ver;
        try {
          if (window.sessionStorage.getItem(RELOAD_KEY) !== ver) {
            window.sessionStorage.removeItem(RELOAD_KEY);
          }
        } catch (e) {}
        return;
      }
      if (ver !== baselineVersion) {
        triggerReload(ver);
      }
    } catch (e) {
      // Quietly ignore transient offline/network errors
    } finally {
      inFlight = false;
    }
  }

  function start() {
    checkVersion();
    pollTimer = setInterval(checkVersion, POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkVersion();
    });
    window.addEventListener('focus', checkVersion);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
