// ============================================================
//  THE LOUD ONE — PWA install / download & offline support (v2.9.5)
// ============================================================
window.LO = window.LO || {};

(function () {
  let deferredPrompt = null;
  let installed = false;

  const isStandalone = () => !!(
    (window.matchMedia && (
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: standalone)').matches
    )) ||
    window.navigator.standalone === true
  );
  const ua = (navigator.userAgent || '').toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);

  installed = isStandalone();

  function syncUI() {
    document.body.classList.toggle('pwa-installed', installed);
    document.querySelectorAll('[data-action="install-app"]').forEach(btn => {
      if (btn.closest('#title')) {
        btn.hidden = installed;
      } else if (installed) {
        btn.textContent = 'INSTALLED';
        btn.disabled = true;
      } else if (deferredPrompt) {
        btn.textContent = 'INSTALL NOW';
        btn.disabled = false;
      } else {
        btn.textContent = isIOS ? 'HOW TO INSTALL' : 'DOWNLOAD APP';
        btn.disabled = false;
      }
    });
  }

  function ensureGuideModal() {
    let modal = document.getElementById('pwa-guide-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'pwa-guide-modal';
    modal.className = 'screen panel-screen';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'pwa-guide-title');
    modal.innerHTML = `
      <div class="panel small pwa-guide-panel">
        <div class="panel-head">
          <h2 id="pwa-guide-title">INSTALL APP</h2>
          <button type="button" class="panel-close" data-pwa-close aria-label="Close">✕</button>
        </div>
        <div class="pwa-guide-body" id="pwa-guide-body"></div>
        <div class="coop-actions">
          <button type="button" class="coop-btn primary" data-pwa-close>GOT IT</button>
        </div>
      </div>
    `;
    modal.addEventListener('click', e => {
      if (e.target === modal || (e.target.closest && e.target.closest('[data-pwa-close]'))) {
        modal.classList.remove('active');
      }
    });
    document.body.appendChild(modal);
    return modal;
  }

  function openGuide() {
    const modal = ensureGuideModal();
    const body = document.getElementById('pwa-guide-body');
    if (body) {
      if (installed) {
        body.innerHTML = '<p><strong>The Loud One</strong> is already installed on this device and running in app mode with local asset caching.</p>';
      } else if (isIOS) {
        body.innerHTML = `
          <p class="pwa-lead">Install on iPhone / iPad for true fullscreen &amp; cached offline startup:</p>
          <ol class="pwa-steps">
            <li>Tap the <strong>Share</strong> button in Safari (or Chrome menu → Share).</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong>, then launch <strong>Loud One</strong> from your Home Screen.</li>
          </ol>
          <p class="pwa-note">Installed mode removes browser toolbars and keeps files cached locally. Tip: try <strong>Low</strong> quality with <strong>Dynamic Resolution</strong> on before dropping to Potato mode.</p>
        `;
      } else if (isAndroid) {
        body.innerHTML = `
          <p class="pwa-lead">Install on Android for fullscreen app mode &amp; cached local files:</p>
          <ol class="pwa-steps">
            <li>Open your browser menu (<strong>⋮</strong>).</li>
            <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            <li>Launch <strong>Loud One</strong> directly from your home screen.</li>
          </ol>
          <p class="pwa-note">Tip: once installed, you can often bump quality up from Potato to <strong>Low</strong> with <strong>Dynamic Resolution</strong> enabled.</p>
        `;
      } else {
        body.innerHTML = `
          <p class="pwa-lead">Install on desktop for a dedicated fullscreen window &amp; cached startup:</p>
          <ol class="pwa-steps">
            <li>Click the <strong>Install</strong> icon in your browser's address bar (Chrome / Edge), or use <strong>File → Add to Dock</strong> in Safari.</li>
            <li>Confirm installation to launch <strong>The Loud One</strong> in its own window.</li>
          </ol>
          <p class="pwa-note">All scripts, UI, and audio files are cached locally once loaded.</p>
        `;
      }
    }
    modal.classList.add('active');
  }

  async function install() {
    if (installed) {
      openGuide();
      return true;
    }
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          installed = true;
          deferredPrompt = null;
          syncUI();
          return true;
        }
        return false;
      } catch (_) {
        openGuide();
        return false;
      }
    }
    openGuide();
    return false;
  }

  function syncOnline() {
    let badge = document.getElementById('offline-badge');
    const online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    if (online) {
      if (badge) badge.classList.remove('show');
      return;
    }
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'offline-badge';
      badge.setAttribute('role', 'status');
      badge.textContent = 'OFFLINE — CACHED MODE';
      document.body.appendChild(badge);
    }
    badge.classList.add('show');
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    syncUI();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    syncUI();
  });

  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);

  if (window.matchMedia) {
    try {
      window.matchMedia('(display-mode: standalone)').addEventListener('change', () => {
        installed = isStandalone();
        syncUI();
      });
      window.matchMedia('(display-mode: fullscreen)').addEventListener('change', () => {
        installed = isStandalone();
        syncUI();
      });
    } catch (_) {}
  }

  if ('serviceWorker' in navigator) {
    const proto = location.protocol;
    const host = location.hostname || '';
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    const isPreviewHost = /(^|\.)ais-(dev|pre)-/i.test(host) || /\.scf\.usercontent\.goog$/i.test(host);
    if (isPreviewHost) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.getRegistrations()
          .then(regs => Promise.all(regs.map(r => r.unregister())))
          .catch(() => {});
        if (window.caches && caches.keys) {
          caches.keys()
            .then(keys => Promise.all(keys.filter(k => k.startsWith('the-loud-one-')).map(k => caches.delete(k))))
            .catch(() => {});
        }
      });
    } else if (proto === 'https:' || isLocal) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { syncUI(); syncOnline(); });
  } else {
    syncUI();
    syncOnline();
  }

  LO.pwa = {
    isInstalled: () => installed,
    isInstallable: () => !!deferredPrompt,
    isIOS: () => isIOS,
    install,
    openGuide,
    syncUI,
  };
})();
