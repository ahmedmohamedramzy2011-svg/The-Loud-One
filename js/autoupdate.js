// Auto-refresh open tabs when a new Vercel deployment goes live after a GitHub push.
// Delays reloading while a single-player or multiplayer run is active, then updates once the run ends.
(() => {
  'use strict';

  const POLL_MS = 15000;
  const SAFE_CHECK_MS = 1000;
  const RELOAD_KEY = 'lo_autoupdate_reloaded_ver';
  let baselineVersion = null;
  let pendingVersion = null;
  let reloading = false;
  let inFlight = false;
  let pollTimer = null;
  let waitTimer = null;

  function isInActiveRun() {
    try {
      if (window.LO && typeof window.LO.isInActiveRun === 'function') {
        return !!window.LO.isInActiveRun();
      }
    } catch (e) {}
    return false;
  }

  function showBanner(text, subtle) {
    let el = document.getElementById('lo-update-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lo-update-banner';
      el.style.position = 'fixed';
      el.style.zIndex = '999999';
      el.style.fontFamily = "'Special Elite', monospace";
      el.style.letterSpacing = '0.08em';
      el.style.textTransform = 'uppercase';
      el.style.pointerEvents = 'none';
      el.style.color = '#f5f1ec';
      el.style.background = 'rgba(12, 10, 12, 0.9)';
      el.style.boxShadow = '0 4px 18px rgba(0, 0, 0, 0.6)';
      document.body.appendChild(el);
    }
    el.textContent = text;
    if (subtle) {
      el.style.top = '12px';
      el.style.right = '12px';
      el.style.bottom = '';
      el.style.left = '';
      el.style.transform = '';
      el.style.padding = '6px 12px';
      el.style.fontSize = '11px';
      el.style.opacity = '0.78';
      el.style.border = '1px solid rgba(215, 48, 48, 0.55)';
    } else {
      el.style.left = '50%';
      el.style.bottom = '22px';
      el.style.top = '';
      el.style.right = '';
      el.style.transform = 'translateX(-50%)';
      el.style.padding = '10px 18px';
      el.style.fontSize = '13px';
      el.style.opacity = '1';
      el.style.border = '1px solid rgba(215, 48, 48, 0.85)';
    }
  }

  function triggerReload(nextVersion) {
    if (reloading) return;
    try {
      if (window.sessionStorage.getItem(RELOAD_KEY) === nextVersion) {
        baselineVersion = nextVersion;
        pendingVersion = null;
        return;
      }
      window.sessionStorage.setItem(RELOAD_KEY, nextVersion);
    } catch (e) {}
    reloading = true;
    pendingVersion = null;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (waitTimer) { clearInterval(waitTimer); waitTimer = null; }
    showBanner('NEW UPDATE LIVE — REFRESHING...', false);
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (e) {
        window.location.href = window.location.href;
      }
    }, 1400);
  }

  function schedulePendingReload(nextVersion) {
    pendingVersion = nextVersion;
    try {
      if (window.sessionStorage.getItem(RELOAD_KEY) === nextVersion) {
        baselineVersion = nextVersion;
        pendingVersion = null;
        return;
      }
    } catch (e) {}
    if (!isInActiveRun()) {
      triggerReload(nextVersion);
      return;
    }
    showBanner('UPDATE READY — REFRESHES AFTER RUN', true);
    if (!waitTimer) {
      waitTimer = setInterval(() => {
        if (reloading || !pendingVersion) {
          clearInterval(waitTimer);
          waitTimer = null;
          return;
        }
        if (!isInActiveRun()) {
          triggerReload(pendingVersion);
        }
      }, SAFE_CHECK_MS);
    }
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
        schedulePendingReload(ver);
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
