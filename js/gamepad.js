// ============================================================
//  THE LOUD ONE — Web Gamepad API Support (Xbox / PlayStation)
// ============================================================
window.LO = window.LO || {};

(function () {
  'use strict';

  const STD_BTN = {
    A: 0,       // Cross
    B: 1,       // Circle
    X: 2,       // Square
    Y: 3,       // Triangle
    LB: 4,      // L1
    RB: 5,      // R1
    LT: 6,      // L2 (analog)
    RT: 7,      // R2 (analog)
    BACK: 8,    // View / Share / Create
    START: 9,   // Menu / Options
    L3: 10,     // Left stick click
    R3: 11,     // Right stick click
    DUP: 12,
    DDOWN: 13,
    DLEFT: 14,
    DRIGHT: 15,
    TOUCHPAD: 17, // PS4/PS5 DualShock / DualSense touchpad click
  };

  let activeIndex = -1;
  let activeName = '';
  let activeType = 'xbox'; // 'ps' | 'xbox'
  let inputMode = 'kbm';   // 'gamepad' | 'kbm' | 'touch'
  let rafId = 0;
  let lastTs = 0;
  let toastTimer = null;
  let connected = false;
  let camHeld = false;
  let useHeld = false;
  let skipHeld = false;
  let sprintHeld = false;
  let crouchHeld = false;
  let prevButtons = [];
  let bNowBuf = [];
  let _ls = { x: 0, y: 0, mag: 0 };
  let _rs = { x: 0, y: 0, mag: 0 };
  let _wdVec = { x: 0, y: 0, mag: 0 };
  let _gpMoveVec = { x: 0, y: 0 };
  let _scrollCacheY = { el: null, startEl: null, ts: 0 };
  let _scrollCacheX = { el: null, startEl: null, ts: 0 };
  let menuNavRepeatT = 0;
  let menuNavDir = '';
  let focusedEl = null;
  let lastMouseX = null;
  let lastMouseY = null;
  let cursorMode = false;
  let cursorX = (typeof window !== 'undefined' ? window.innerWidth * 0.5 : 400);
  let cursorY = (typeof window !== 'undefined' ? window.innerHeight * 0.5 : 300);
  let cursorEl = null;
  let cursorHoverEl = null;
  let cursorDragRange = null;
  let cursorClickTimer = null;
  let cursorNudgeEl = null;
  let cursorNudgeTimer = null;
  let watchdogTimer = null;
  let lastGamepadAt = 0;
  let lastKbmAt = 0;
  const origPrompts = {};

  function commitButtons(count) {
    for (let i = 0; i < count; i++) prevButtons[i] = bNowBuf[i];
    if (prevButtons.length > count) prevButtons.length = count;
  }
  function clearButtons() {
    prevButtons.length = 0;
    bNowBuf.length = 0;
  }

  function bridge() { return LO.gamepadBridge || null; }
  function settings() { return LO.settings || {}; }
  function isEnabled() { return settings().gamepadEnabled !== false; }

  function detectPadType(raw) {
    const lo = String(raw || '').toLowerCase();
    if (lo.includes('dualsense') || lo.includes('dualshock') || lo.includes('playstation') || lo.includes('wireless controller') || lo.includes('054c:')) {
      return 'ps';
    }
    return 'xbox';
  }

  function getGlyphs(type) {
    if ((type || activeType) === 'ps') {
      return {
        type: 'ps',
        confirm: '×',
        back: '○',
        quick: '□',
        jump: '△',
        lb: 'L1',
        rb: 'R1',
        lt: 'L2',
        rt: 'R2',
        map: 'SHARE',
        menu: 'OPTIONS',
        l3: 'L3',
        r3: 'R3',
        move: 'L-STICK',
      };
    }
    return {
      type: 'xbox',
      confirm: 'A',
      back: 'B',
      quick: 'X',
      jump: 'Y',
      lb: 'LB',
      rb: 'RB',
      lt: 'LT',
      rt: 'RT',
      map: 'VIEW',
      menu: 'MENU',
      l3: 'L3',
      r3: 'R3',
      move: 'L-STICK',
    };
  }

  function capHtml(kind) {
    const g = getGlyphs();
    if (kind === 'confirm') return `<span class="gp-cap gp-cap-confirm" aria-label="${g.confirm}"></span>`;
    if (kind === 'back') return `<span class="gp-cap gp-cap-back" aria-label="${g.back}"></span>`;
    if (kind === 'quick') return `<span class="gp-cap gp-cap-quick" aria-label="${g.quick}"></span>`;
    if (kind === 'jump') return `<span class="gp-cap gp-cap-jump" aria-label="${g.jump}"></span>`;
    const labels = {
      move: g.move,
      lt: g.lt,
      rt: g.rt,
      lb: g.lb,
      rb: g.rb,
      r3: g.r3,
      l3: g.l3,
      map: g.map,
      menu: g.menu,
    };
    const txt = labels[kind] || String(kind || '');
    return `<span class="gp-cap gp-cap-text">${txt}</span>`;
  }

  function formatPrompt(html) {
    if (inputMode !== 'gamepad' || !html) return html;
    return String(html)
      .replace(/<kbd>\s*E\s*<\/kbd>/gi, capHtml('confirm'))
      .replace(/<kbd>\s*W\s*<\/kbd>\s*\/\s*<kbd>\s*S\s*<\/kbd>/gi, capHtml('move'))
      .replace(/<kbd>\s*Space\s*<\/kbd>/gi, capHtml('jump'))
      .replace(/<kbd>\s*Q\s*<\/kbd>/gi, capHtml('lt'))
      .replace(/<kbd>\s*F\s*<\/kbd>/gi, capHtml('quick'))
      .replace(/<kbd>\s*G\s*<\/kbd>/gi, capHtml('r3'))
      .replace(/<kbd>\s*M\s*<\/kbd>/gi, capHtml('map'))
      .replace(/<kbd>\s*V\s*<\/kbd>/gi, capHtml('rt'));
  }

  function captureOrig(key, el) {
    if (!el || Object.prototype.hasOwnProperty.call(origPrompts, key)) return;
    origPrompts[key] = el.textContent;
  }

  function syncGlyphPrompts() {
    if (typeof document === 'undefined') return;
    const isGp = inputMode === 'gamepad';
    const g = getGlyphs();

    const gateBlink = document.querySelector('#gate .blink');
    if (gateBlink) {
      captureOrig('gateBlink', gateBlink);
      gateBlink.textContent = isGp ? 'PRESS ANY BUTTON' : origPrompts.gateBlink;
    }

    const loadCont = document.getElementById('loading-continue');
    if (loadCont && !loadCont.hidden) {
      loadCont.textContent = isGp
        ? 'PRESS ANY BUTTON TO CONTINUE'
        : (LO.isTouch ? 'TAP OR PRESS ANY KEY TO CONTINUE' : 'PRESS ANY KEY TO CONTINUE');
    }

    const mapBadge = document.getElementById('map-hud-badge');
    if (mapBadge) {
      captureOrig('mapBadge', mapBadge);
      mapBadge.textContent = isGp ? `[${g.map}] TOWN MAP` : origPrompts.mapBadge;
    }

    const specHint = document.querySelector('#spectate-bar .spec-hint');
    if (specHint) {
      captureOrig('specHint', specHint);
      specHint.textContent = isGp
        ? `[${g.lb} / ${g.rb}] Switch Teammate  ·  [${g.jump}] 1st/3rd Person  ·  [${g.menu}] Menu`
        : origPrompts.specHint;
    }

    const downedSub = document.getElementById('downed-sub');
    if (downedSub) {
      captureOrig('downedSub', downedSub);
      downedSub.textContent = isGp
        ? `A TEAMMATE MUST HOLD [${g.confirm}] TO REVIVE YOU BEFORE BLEEDOUT`
        : origPrompts.downedSub;
    }

    const snareLabel = document.querySelector('.snare-label');
    if (snareLabel) {
      captureOrig('snareLabel', snareLabel);
      snareLabel.textContent = isGp
        ? `PINNED BY ROOT-SNARE — TAP [${g.jump}] TO STRUGGLE FREE`
        : origPrompts.snareLabel;
    }

    const deathHint = document.getElementById('death-archive-hint');
    if (deathHint) {
      captureOrig('deathHint', deathHint);
      deathHint.textContent = isGp
        ? `PRESS [${g.jump}] TO SWAP ARCHIVE REEL`
        : origPrompts.deathHint;
    }

    const noteClose = document.getElementById('bmt-note-close');
    if (noteClose) {
      captureOrig('noteClose', noteClose);
      noteClose.textContent = isGp ? `CLOSE [${g.confirm} / ${g.back}]` : origPrompts.noteClose;
    }

    const itemKeys = [
      ['item-key-nvg', '↑'],
      ['item-key-trk', '→'],
      ['item-key-adr', '↓'],
      ['item-key-rck', g.r3],
    ];
    for (let i = 0; i < itemKeys.length; i++) {
      const el = document.getElementById(itemKeys[i][0]);
      if (!el) continue;
      captureOrig(itemKeys[i][0], el);
      el.textContent = isGp ? itemKeys[i][1] : origPrompts[itemKeys[i][0]];
    }
  }

  function applyCursorClasses(isGp) {
    const html = document.documentElement;
    const body = document.body;
    if (html) {
      html.classList.toggle('input-gamepad', isGp);
      html.dataset.inputMode = inputMode;
      html.dataset.padType = isGp ? activeType : '';
      if (isGp) html.style.setProperty('cursor', 'none', 'important');
      else html.style.removeProperty('cursor');
    }
    if (body) {
      body.classList.toggle('input-gamepad', isGp);
      body.dataset.inputMode = inputMode;
      body.dataset.padType = isGp ? activeType : '';
      if (isGp) body.style.setProperty('cursor', 'none', 'important');
      else body.style.removeProperty('cursor');
    }
  }

  function nudgeCursorHide() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!cursorNudgeEl || !document.body.contains(cursorNudgeEl)) {
      cursorNudgeEl = document.createElement('div');
      cursorNudgeEl.id = 'gp-cursor-nudge';
      cursorNudgeEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(cursorNudgeEl);
    }
    // Brief transparent hit-test layer forces Chromium/Safari to re-evaluate
    // and hide a stationary hardware cursor without moving the physical mouse.
    cursorNudgeEl.classList.add('active');
    if (cursorNudgeTimer) clearTimeout(cursorNudgeTimer);
    cursorNudgeTimer = setTimeout(() => {
      if (cursorNudgeEl) cursorNudgeEl.classList.remove('active');
      cursorNudgeTimer = null;
    }, 60);
  }

  function setInputMode(mode, padType) {
    const nextPad = padType || activeType;
    const changed = mode !== inputMode || (mode === 'gamepad' && nextPad !== activeType);
    inputMode = mode;
    if (padType) activeType = padType;
    LO.inputMode = inputMode;
    LO.padType = activeType;
    const isGp = mode === 'gamepad';
    const htmlMissing = document.documentElement && document.documentElement.classList.contains('input-gamepad') !== isGp;
    const bodyMissing = document.body && document.body.classList.contains('input-gamepad') !== isGp;
    applyCursorClasses(isGp);
    if (!changed && !htmlMissing && !bodyMissing && document.body && document.body.dataset.inputMode === inputMode) {
      return;
    }
    if (document.body) {
      if (isGp) {
        const ae = document.activeElement;
        if (ae && ae !== document.body && !isTextInputFocused() && typeof ae.blur === 'function') {
          try { ae.blur(); } catch (e) {}
        }
        nudgeCursorHide();
      } else {
        if (cursorNudgeEl) cursorNudgeEl.classList.remove('active');
        setCursorMode(false, true);
        clearFocus();
      }
    }
    syncGlyphPrompts();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      try {
        LO.events.dispatchEvent(new CustomEvent('inputmode', { detail: { mode: inputMode, padType: activeType } }));
      } catch (e) {}
    }
  }

  function checkInputWatchdog() {
    if (document.hidden || !isEnabled()) return;
    const pad = getActivePad();
    if (pad) {
      const dz = Math.max(0.05, Math.min(0.35, typeof settings().gamepadDeadzone === 'number' ? settings().gamepadDeadzone : 0.14));
      let active = false;
      const len = pad.buttons ? pad.buttons.length : 0;
      for (let i = 0; i < len; i++) {
        if (btnDown(pad, i, i === STD_BTN.LT ? 0.35 : i === STD_BTN.RT ? 0.45 : undefined)) {
          active = true;
          break;
        }
      }
      if (!active && pad.axes) {
        const lsM = deadzoneVec(pad.axes[0] || 0, pad.axes[1] || 0, dz, _wdVec).mag;
        const rsM = deadzoneVec(pad.axes[2] || 0, pad.axes[3] || 0, dz, _wdVec).mag;
        if (lsM > 0.01 || rsM > 0.01) active = true;
      }
      if (active) {
        lastGamepadAt = performance.now();
        if (inputMode !== 'gamepad' || !document.documentElement.classList.contains('input-gamepad')) {
          setInputMode('gamepad', detectPadType(pad.id));
        }
        return;
      }
    }
    // Keep DOM classes & inline cursor strictly synced with current inputMode
    const wantGp = inputMode === 'gamepad';
    const htmlHas = document.documentElement.classList.contains('input-gamepad');
    const bodyHas = document.body ? document.body.classList.contains('input-gamepad') : wantGp;
    if (wantGp && (!htmlHas || !bodyHas)) {
      applyCursorClasses(true);
      nudgeCursorHide();
    } else if (!wantGp && (htmlHas || bodyHas)) {
      applyCursorClasses(false);
    }
    // If the user switched to gamepad recently and hasn't moved mouse since, enforce hidden cursor
    if (pad && lastGamepadAt > lastKbmAt && inputMode !== 'gamepad' && (performance.now() - lastGamepadAt) < 1500) {
      setInputMode('gamepad', detectPadType(pad.id));
    }
  }

  function friendlyName(raw) {
    const s = String(raw || '').trim();
    if (!s) return 'Controller';
    const lo = s.toLowerCase();
    if (lo.includes('dualsense') || lo.includes('054c:0ce6') || lo.includes('054c:0df2')) return 'DualSense Controller';
    if (lo.includes('dualshock') || lo.includes('wireless controller') || lo.includes('054c:09cc') || lo.includes('054c:05c4')) return 'DualShock Controller';
    if (lo.includes('xbox')) return 'Xbox Controller';
    if (lo.includes('pro controller') || lo.includes('057e:2009')) return 'Pro Controller';
    if (lo.includes('8bitdo')) return '8BitDo Controller';
    const clean = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > 28 ? clean.slice(0, 26).trim() + '…' : (clean || 'Controller');
  }

  function showToast(msg) {
    let el = document.getElementById('gp-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'gp-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      toastTimer = null;
    }, 2600);
  }

  function getActivePad() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;
    if (activeIndex >= 0 && pads[activeIndex] && pads[activeIndex].connected) {
      return pads[activeIndex];
    }
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) {
        activeIndex = i;
        return pads[i];
      }
    }
    return null;
  }

  function deadzoneVec(x, y, dz, out) {
    const target = out || { x: 0, y: 0, mag: 0 };
    const len = Math.hypot(x || 0, y || 0);
    if (len <= dz) {
      target.x = 0; target.y = 0; target.mag = 0;
      return target;
    }
    const norm = Math.min(1, (len - dz) / Math.max(0.01, 1 - dz));
    const scale = norm / len;
    target.x = x * scale;
    target.y = y * scale;
    target.mag = norm;
    return target;
  }

  function btnVal(pad, idx) {
    const b = pad && pad.buttons && pad.buttons[idx];
    if (!b) return 0;
    return typeof b === 'number' ? b : (b.value || (b.pressed ? 1 : 0));
  }

  function btnDown(pad, idx, threshold) {
    const b = pad && pad.buttons && pad.buttons[idx];
    if (!b) return false;
    if (threshold !== undefined) return btnVal(pad, idx) > threshold;
    return !!(typeof b === 'number' ? b > 0.5 : (b.pressed || b.value > 0.5));
  }

  function clearFocus() {
    if (focusedEl && focusedEl.classList) focusedEl.classList.remove('gp-focus');
    focusedEl = null;
  }

  function clearHeld() {
    const br = bridge();
    camHeld = false;
    useHeld = false;
    skipHeld = false;
    sprintHeld = false;
    crouchHeld = false;
    menuNavDir = '';
    menuNavRepeatT = 0;
    LO.gamepadHold = false;
    LO.gamepadStick = null;
    if (br) {
      br.setMove(null);
      br.release('camera');
      br.release('use');
      br.release('sprint');
      br.release('crouch');
    }
  }

  function rumble(strong, weak, durationMs) {
    if (!isEnabled()) return;
    const S = settings();
    if (S.gamepadRumble === false || S.reducedFlashShake) return;
    const pad = getActivePad();
    if (!pad) return;
    const act = pad.vibrationActuator;
    if (!act || typeof act.playEffect !== 'function') return;
    try {
      const s = Math.max(0, Math.min(1, strong || 0));
      const w = Math.max(0, Math.min(1, weak || 0));
      const d = Math.max(20, Math.min(1200, Math.round(durationMs || 120)));
      act.playEffect(act.type || 'dual-rumble', {
        startDelay: 0,
        duration: d,
        weakMagnitude: w,
        strongMagnitude: s,
      }).catch(() => {});
    } catch (e) { /* unsupported actuator */ }
  }

  function fireKey(code) {
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
      setTimeout(() => {
        try { window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); } catch (e) {}
      }, 60);
    } catch (e) {}
  }

  // ---------- Menu / Overlay Navigation ----------
  function getActiveOverlayRoot() {
    const note = document.getElementById('bmt-note-overlay');
    if (note && note.classList.contains('show')) return note;
    const pwa = document.getElementById('pwa-guide-modal');
    if (pwa && pwa.classList.contains('active')) return pwa;
    const screens = document.querySelectorAll('.screen.active');
    if (screens.length > 0) return screens[screens.length - 1];
    return null;
  }

  function isTextInputFocused() {
    const ae = document.activeElement;
    if (!ae) return false;
    const tag = ae.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const t = (ae.type || '').toLowerCase();
      return t === 'text' || t === 'password' || t === 'search' || t === 'email' || t === 'number';
    }
    return !!ae.isContentEditable;
  }

  function isElVisible(el) {
    if (!el || el.disabled || el.hidden) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest && el.closest('[hidden]')) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  function getNavItems(root) {
    if (!root) return [];
    const sel = 'button, [role="button"], select, input[type="range"], input[type="checkbox"], a[href]';
    const raw = root.querySelectorAll(sel);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const el = raw[i];
      if (!isElVisible(el)) continue;
      out.push(el);
    }
    return out;
  }

  function setFocusEl(el) {
    if (focusedEl === el) return;
    clearFocus();
    if (!el) return;
    focusedEl = el;
    el.classList.add('gp-focus');
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
  }

  function moveMenuFocus(dir) {
    const root = getActiveOverlayRoot();
    if (!root) { clearFocus(); return; }
    const items = getNavItems(root);
    if (!items.length) { clearFocus(); return; }

    // Left / right on a range slider adjusts its value directly
    if ((dir === 'left' || dir === 'right') && focusedEl && focusedEl.tagName === 'INPUT' && focusedEl.type === 'range') {
      const step = parseFloat(focusedEl.step) || 0.05;
      const min = parseFloat(focusedEl.min);
      const max = parseFloat(focusedEl.max);
      let val = parseFloat(focusedEl.value) + (dir === 'right' ? step : -step);
      if (isFinite(min)) val = Math.max(min, val);
      if (isFinite(max)) val = Math.min(max, val);
      focusedEl.value = String(val);
      focusedEl.dispatchEvent(new Event('input', { bubbles: true }));
      focusedEl.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Left / right inside an opt-row with < and > arrows adjusts the setting choice
    if ((dir === 'left' || dir === 'right') && focusedEl && focusedEl.closest) {
      const row = focusedEl.closest('.opt-row');
      if (row) {
        const range = row.querySelector('input[type="range"]');
        if (range) {
          const step = parseFloat(range.step) || 0.05;
          const min = parseFloat(range.min);
          const max = parseFloat(range.max);
          let val = parseFloat(range.value) + (dir === 'right' ? step : -step);
          if (isFinite(min)) val = Math.max(min, val);
          if (isFinite(max)) val = Math.min(max, val);
          range.value = String(val);
          range.dispatchEvent(new Event('input', { bubbles: true }));
          range.dispatchEvent(new Event('change', { bubbles: true }));
          return;
        }
        const arrows = row.querySelectorAll('button.arrow');
        if (arrows.length === 2 && (focusedEl === arrows[0] || focusedEl === arrows[1])) {
          const target = dir === 'left' ? arrows[0] : arrows[1];
          target.click();
          // Re-sync focus after re-render
          setTimeout(() => {
            const nextRoot = getActiveOverlayRoot();
            if (!nextRoot) return;
            const nextItems = getNavItems(nextRoot);
            if (nextItems.length && (!focusedEl || !document.body.contains(focusedEl))) {
              setFocusEl(nextItems[Math.min(nextItems.length - 1, items.indexOf(focusedEl))]);
            }
          }, 0);
          return;
        }
      }
    }

    let cur = focusedEl && document.body.contains(focusedEl) ? items.indexOf(focusedEl) : -1;
    if (cur < 0) {
      const primary = items.find(el => el.classList.contains('primary') || el.id === 'btn-play' || el.id === 'btn-resume');
      setFocusEl(primary || items[0]);
      return;
    }

    if (dir === 'next' || dir === 'down' || dir === 'right') {
      cur = (cur + 1) % items.length;
    } else if (dir === 'prev' || dir === 'up' || dir === 'left') {
      cur = (cur - 1 + items.length) % items.length;
    }
    setFocusEl(items[cur]);
  }

  function clickMenuConfirm() {
    const root = getActiveOverlayRoot();
    if (!root) return false;
    if (focusedEl && document.body.contains(focusedEl) && isElVisible(focusedEl) && root.contains(focusedEl)) {
      focusedEl.click();
      return true;
    }
    const items = getNavItems(root);
    const primary = items.find(el => el.classList.contains('primary') || el.id === 'btn-play' || el.id === 'btn-resume' || el.id === 'bmt-note-close');
    if (primary) {
      setFocusEl(primary);
      primary.click();
      return true;
    }
    if (items[0]) {
      setFocusEl(items[0]);
      items[0].click();
      return true;
    }
    return false;
  }

  function clickMenuQuickStart() {
    const root = getActiveOverlayRoot();
    if (!root) return false;
    let target = null;
    if (root.id === 'solo-setup') {
      const candidates = root.querySelectorAll('[data-action="solo-start"]');
      for (let i = 0; i < candidates.length; i++) {
        if (isElVisible(candidates[i])) { target = candidates[i]; break; }
      }
    } else if (root.id === 'coop-lobby') {
      const btn = document.getElementById('coop-start-btn');
      if (btn && isElVisible(btn)) target = btn;
    } else if (root.id === 'coop-join') {
      const hostPane = document.getElementById('mp-pane-host');
      const passPrompt = document.getElementById('coop-pass-prompt');
      if (hostPane && hostPane.classList.contains('active') && !hostPane.hidden) {
        const btn = document.getElementById('coop-host-btn');
        if (btn && isElVisible(btn)) target = btn;
      } else if (passPrompt && !passPrompt.hidden && isElVisible(passPrompt)) {
        const btn = document.getElementById('coop-pass-submit');
        if (btn && isElVisible(btn)) target = btn;
      } else {
        const codeIn = document.getElementById('coop-code-input');
        const connectBtn = document.getElementById('coop-connect-btn');
        const randomBtn = document.getElementById('coop-random-btn');
        if (codeIn && String(codeIn.value || '').trim().length >= 5 && connectBtn && isElVisible(connectBtn)) {
          target = connectBtn;
        } else if (randomBtn && isElVisible(randomBtn)) {
          target = randomBtn;
        }
      }
    }
    if (target) {
      setFocusEl(target);
      target.click();
      return true;
    }
    return false;
  }

  function clickMenuBack() {
    const br = bridge();
    const note = document.getElementById('bmt-note-overlay');
    if (note && note.classList.contains('show')) {
      const c = document.getElementById('bmt-note-close');
      if (c) { c.click(); return true; }
    }
    const root = getActiveOverlayRoot();
    if (root && root.id !== 'title' && root.id !== 'death' && root.id !== 'gate') {
      const closeBtn = root.querySelector('.panel-close, [data-action="close"], [data-action="back"], [data-action="coop-cancel"], [data-action="coop-leave"], #pwa-guide-close, #btn-resume');
      if (closeBtn && isElVisible(closeBtn)) {
        closeBtn.click();
        return true;
      }
    }
    if (br && br.back && br.back()) return true;
    return false;
  }

  // ---------- Virtual Mouse Cursor Mode (PS5 Touchpad) ----------
  function ensureCursorEl() {
    if (cursorEl && document.body && document.body.contains(cursorEl)) return cursorEl;
    if (typeof document === 'undefined' || !document.body) return null;
    cursorEl = document.createElement('div');
    cursorEl.id = 'gp-cursor';
    cursorEl.setAttribute('aria-hidden', 'true');
    cursorEl.innerHTML = '<svg viewBox="0 0 28 28" width="28" height="28" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M5 3.5L22.5 13.8L14.3 15.6L11.2 23.8L5 3.5Z" fill="#101116" stroke="#f5f0e6" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<path d="M6.8 6.4L19.4 13.7L13.2 15.1L10.9 21.1L6.8 6.4Z" fill="#d11a1a" fill-opacity="0.32"/>' +
      '</svg>';
    document.body.appendChild(cursorEl);
    return cursorEl;
  }

  function updateCursorPosDOM() {
    const el = ensureCursorEl();
    if (!el) return;
    el.style.transform = `translate3d(${Math.round(cursorX)}px, ${Math.round(cursorY)}px, 0)`;
  }

  function clearCursorHover() {
    if (cursorHoverEl && cursorHoverEl.classList) {
      cursorHoverEl.classList.remove('gp-cursor-hover');
      try {
        cursorHoverEl.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true, clientX: cursorX, clientY: cursorY }));
      } catch (e) {}
    }
    cursorHoverEl = null;
  }

  function setCursorMode(on, silent) {
    const want = !!on;
    if (want === cursorMode) return;
    cursorMode = want;
    cursorDragRange = null;
    if (document.body) document.body.classList.toggle('gp-cursor-active', cursorMode);
    if (cursorMode) {
      clearFocus();
      cursorX = Math.max(8, Math.min(window.innerWidth - 8, cursorX || window.innerWidth * 0.5));
      cursorY = Math.max(8, Math.min(window.innerHeight - 8, cursorY || window.innerHeight * 0.5));
      const el = ensureCursorEl();
      if (el) el.classList.add('visible');
      updateCursorPosDOM();
      updateCursorHover(cursorX, cursorY);
      if (!silent) {
        const g = getGlyphs();
        showToast(`Virtual mouse ON — L-Stick move · R-Stick scroll · ${g.confirm} click`);
      }
    } else {
      clearCursorHover();
      if (cursorEl) cursorEl.classList.remove('visible', 'clicking');
      if (!silent) showToast('Virtual mouse OFF');
    }
  }

  function getInteractiveAt(el) {
    if (!el || !el.closest) return null;
    return el.closest('button, [role="button"], a[href], input, select, textarea, summary, label, .settings-tab, .upd li, #v1-secret-dot');
  }

  function dispatchPointer(type, target, x, y) {
    if (!target) return;
    try {
      const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
      if (typeof PointerEvent === 'function' && type.indexOf('pointer') === 0) {
        target.dispatchEvent(new PointerEvent(type, opts));
      } else {
        target.dispatchEvent(new MouseEvent(type, opts));
      }
    } catch (e) {}
  }

  function updateCursorHover(x, y) {
    const raw = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
    const hit = getInteractiveAt(raw) || raw;
    if (hit !== cursorHoverEl) {
      clearCursorHover();
      cursorHoverEl = hit;
      if (cursorHoverEl && cursorHoverEl !== document.body && cursorHoverEl !== document.documentElement) {
        if (getInteractiveAt(cursorHoverEl) && cursorHoverEl.classList) {
          cursorHoverEl.classList.add('gp-cursor-hover');
        }
        dispatchPointer('pointerover', cursorHoverEl, x, y);
        dispatchPointer('mouseover', cursorHoverEl, x, y);
      }
    }
    if (raw) {
      dispatchPointer('pointermove', raw, x, y);
      dispatchPointer('mousemove', raw, x, y);
    }
  }

  function isScrollableY(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.scrollHeight <= el.clientHeight + 2) return false;
    const cs = window.getComputedStyle(el);
    const oy = cs.overflowY;
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  }

  function isScrollableX(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.scrollWidth <= el.clientWidth + 2) return false;
    const cs = window.getComputedStyle(el);
    const ox = cs.overflowX;
    return ox === 'auto' || ox === 'scroll' || ox === 'overlay';
  }

  function findScrollContainer(startEl, axis) {
    const now = performance.now();
    const cache = axis === 'x' ? _scrollCacheX : _scrollCacheY;
    if (cache.el && cache.startEl === startEl && (now - cache.ts) < 200 && document.body && document.body.contains(cache.el)) {
      return cache.el;
    }
    const check = axis === 'x' ? isScrollableX : isScrollableY;
    let found = null;
    let cur = startEl;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (check(cur)) { found = cur; break; }
      cur = cur.parentElement;
    }
    if (!found) {
      const root = getActiveOverlayRoot();
      if (root) {
        const preferred = root.querySelectorAll('.settings-body, .panel-body, .modal-body, .panel, .upd-list, .settings-group.active');
        for (let i = 0; i < preferred.length; i++) {
          if (check(preferred[i])) { found = preferred[i]; break; }
        }
        if (!found && check(root)) found = root;
      }
    }
    if (!found) found = document.scrollingElement || document.documentElement;
    cache.el = found;
    cache.startEl = startEl;
    cache.ts = now;
    return found;
  }

  function applyScrollBy(startEl, dx, dy) {
    if (Math.abs(dy) > 0.01) {
      const scY = findScrollContainer(startEl, 'y');
      if (scY) scY.scrollTop += dy;
    }
    if (Math.abs(dx) > 0.01) {
      const scX = findScrollContainer(startEl, 'x');
      if (scX) scX.scrollLeft += dx;
    }
  }

  function setRangeFromCursor(range, x) {
    if (!range || range.disabled) return;
    const r = range.getBoundingClientRect();
    if (r.width <= 1) return;
    const t = Math.max(0, Math.min(1, (x - r.left) / r.width));
    const min = isFinite(parseFloat(range.min)) ? parseFloat(range.min) : 0;
    const max = isFinite(parseFloat(range.max)) ? parseFloat(range.max) : 1;
    const step = parseFloat(range.step) || 0.01;
    let val = min + t * (max - min);
    val = Math.round(val / step) * step;
    val = Math.max(min, Math.min(max, val));
    range.value = String(val);
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pulseCursorClick() {
    const el = ensureCursorEl();
    if (!el) return;
    el.classList.add('clicking');
    if (cursorClickTimer) clearTimeout(cursorClickTimer);
    cursorClickTimer = setTimeout(() => {
      if (cursorEl) cursorEl.classList.remove('clicking');
      cursorClickTimer = null;
    }, 120);
  }

  function clickAtCursor(x, y) {
    const raw = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
    if (!raw) return false;
    pulseCursorClick();
    const target = getInteractiveAt(raw) || raw;
    if (target.tagName === 'INPUT' && (target.type || '').toLowerCase() === 'range') {
      cursorDragRange = target;
      setRangeFromCursor(target, x);
      return true;
    }
    dispatchPointer('pointerdown', raw, x, y);
    dispatchPointer('mousedown', raw, x, y);
    dispatchPointer('pointerup', raw, x, y);
    dispatchPointer('mouseup', raw, x, y);
    if (typeof target.focus === 'function' && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      try { target.focus({ preventScroll: true }); } catch (e) {}
    }
    if (typeof target.click === 'function') {
      target.click();
    } else if (typeof raw.click === 'function') {
      raw.click();
    }
    return true;
  }

  // ---------- Main Frame Poll ----------
  function poll(ts) {
    rafId = requestAnimationFrame(poll);
    const dt = lastTs ? Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000)) : 0.016;
    lastTs = ts;

    if (document.hidden || !isEnabled()) {
      if (camHeld || useHeld || skipHeld || sprintHeld || crouchHeld || LO.gamepadStick || LO.gamepadHold) {
        clearHeld();
      }
      return;
    }

    const pad = getActivePad();
    if (!pad) {
      if (connected) {
        connected = false;
        activeIndex = -1;
        clearHeld();
        clearFocus();
      }
      return;
    }

    if (!connected) {
      connected = true;
      activeName = friendlyName(pad.id);
      activeType = detectPadType(pad.id);
      clearButtons();
    }

    const br = bridge();
    if (!br) return;

    const S = settings();
    const dz = Math.max(0.05, Math.min(0.35, typeof S.gamepadDeadzone === 'number' ? S.gamepadDeadzone : 0.14));
    const sens = Math.max(0.2, Math.min(3.0, typeof S.gamepadSensitivity === 'number' ? S.gamepadSensitivity : 1.0));
    const invertY = !!(S.gamepadInvertY || S.invertY);

    const btnCount = Math.max(18, (pad.buttons && pad.buttons.length) || 16);
    let anyBtn = false;
    let anyNewBtn = false;
    for (let i = 0; i < btnCount; i++) {
      const v = i === STD_BTN.LT
        ? btnDown(pad, i, 0.35)
        : i === STD_BTN.RT
          ? btnDown(pad, i, 0.45)
          : btnDown(pad, i);
      bNowBuf[i] = v;
      if (v) {
        anyBtn = true;
        if (!prevButtons[i]) anyNewBtn = true;
      }
    }
    const pressed = idx => !!bNowBuf[idx] && !prevButtons[idx];
    const released = idx => !bNowBuf[idx] && !!prevButtons[idx];

    const ls = deadzoneVec(pad.axes[0] || 0, pad.axes[1] || 0, dz, _ls);
    const rs = deadzoneVec(pad.axes[2] || 0, pad.axes[3] || 0, dz, _rs);
    const anyInput = anyBtn || ls.mag > 0.01 || rs.mag > 0.01;
    if (anyInput) {
      lastGamepadAt = performance.now();
      if (inputMode !== 'gamepad' || !document.documentElement.classList.contains('input-gamepad')) {
        setInputMode('gamepad', activeType);
      }
      if (br.noteInput) br.noteInput();
    }

    const gState = br.getState();
    const blocked = !!(br.isBlocked && br.isBlocked());

    // Initial warning / "CLICK OR PRESS ANY KEY" gate: accept ANY newly pressed controller button
    if (gState === 'gate') {
      if (anyNewBtn) {
        if (br.leaveGate) br.leaveGate();
        rumble(0.08, 0.14, 45);
      }
      commitButtons(btnCount);
      return;
    }

    // Loading screen ("PRESS ANY KEY TO CONTINUE"): accept ANY newly pressed controller button
    if (gState === 'loading') {
      if (anyNewBtn && br.continueLoading && br.continueLoading()) {
        rumble(0.08, 0.14, 45);
      }
      commitButtons(btnCount);
      return;
    }

    // Start / Options: Pause or Resume anytime in active play / pause / spectate
    if (pressed(STD_BTN.START)) {
      if (gState === 'play' || gState === 'paused' || gState === 'spectate') {
        if (br.pauseToggle && br.pauseToggle()) {
          clearHeld();
          clearFocus();
          commitButtons(btnCount);
          return;
        }
      }
    }

    // Opening cutscene skip / co-op vote (hold A / Cross / Start)
    if (gState === 'opening') {
      const wantSkip = bNowBuf[STD_BTN.A] || bNowBuf[STD_BTN.START];
      if (wantSkip !== skipHeld) {
        skipHeld = wantSkip;
        LO.gamepadHold = wantSkip;
      }
      commitButtons(btnCount);
      return;
    } else if (skipHeld) {
      skipHeld = false;
      LO.gamepadHold = false;
    }

    // Spectating mode
    if (gState === 'spectate' && !blocked && !getActiveOverlayRoot()) {
      clearFocus();
      if (pressed(STD_BTN.DLEFT) || pressed(STD_BTN.LB)) fireKey('ArrowLeft');
      if (pressed(STD_BTN.DRIGHT) || pressed(STD_BTN.RB)) fireKey('ArrowRight');
      if (pressed(STD_BTN.Y)) fireKey('KeyV');
      commitButtons(btnCount);
      return;
    }

    // Gameplay mode
    if (gState === 'play' && br.isReady() && !blocked) {
      if (cursorMode) setCursorMode(false, true);
      clearFocus();

      // Analog movement (Left Stick)
      if (ls.mag > 0.01) {
        _gpMoveVec.x = ls.x;
        _gpMoveVec.y = ls.y;
        LO.gamepadStick = _gpMoveVec;
        br.setMove(_gpMoveVec);
      } else if (LO.gamepadStick) {
        LO.gamepadStick = null;
        br.setMove(null);
      }

      // Smooth exponential look curve (Right Stick)
      if (rs.mag > 0.01) {
        const curve = Math.pow(rs.mag, 1.65);
        const speed = 2.65 * sens;
        const dx = (rs.x / rs.mag) * curve * speed * dt;
        const dy = (rs.y / rs.mag) * curve * speed * dt * (invertY ? -1 : 1);
        br.look(dx, dy);
      }

      // LT / L2: Hold to raise camera
      if (pressed(STD_BTN.LT)) {
        camHeld = true;
        br.press('camera_down');
      } else if (released(STD_BTN.LT) && camHeld) {
        camHeld = false;
        br.release('camera');
      }

      // RT / R2: Take photo / use equipped item / NVG flash / close map
      if (pressed(STD_BTN.RT)) br.press('fire');

      // Bumpers: cycle equipped item
      if (pressed(STD_BTN.LB)) br.press('item_prev');
      if (pressed(STD_BTN.RB)) br.press('item_next');

      // Face buttons
      if (pressed(STD_BTN.A)) {
        useHeld = true;
        br.press('use');
      } else if (released(STD_BTN.A) && useHeld) {
        useHeld = false;
        br.release('use');
      }

      if (pressed(STD_BTN.B)) {
        crouchHeld = true;
        br.press('crouch');
      } else if (released(STD_BTN.B) && crouchHeld) {
        crouchHeld = false;
        br.release('crouch');
      }

      if (pressed(STD_BTN.X)) br.press('light');
      if (pressed(STD_BTN.Y)) br.press('jump');

      // Stick clicks
      if (pressed(STD_BTN.L3)) {
        sprintHeld = true;
        br.press('sprint');
      } else if (released(STD_BTN.L3) && sprintHeld) {
        sprintHeld = false;
        br.release('sprint');
      }
      if (pressed(STD_BTN.R3)) br.press('throw');

      // D-Pad gadgets & hint
      if (pressed(STD_BTN.DUP)) br.press('nvg');
      if (pressed(STD_BTN.DDOWN)) br.press('adrenaline');
      if (pressed(STD_BTN.DLEFT)) br.press('hint');
      if (pressed(STD_BTN.DRIGHT)) br.press('tracker');

      // Back / View / Share: Town Map
      if (pressed(STD_BTN.BACK)) br.press('map');

      commitButtons(btnCount);
      return;
    }

    // Outside active gameplay — clear held gameplay actions
    if (camHeld || useHeld || sprintHeld || crouchHeld || LO.gamepadStick) {
      clearHeld();
    }

    // PS5 Touchpad click toggles virtual mouse cursor mode in menus & overlays
    if (pressed(STD_BTN.TOUCHPAD)) {
      setCursorMode(!cursorMode);
      rumble(0.06, 0.14, 40);
      commitButtons(btnCount);
      return;
    }

    // Virtual mouse cursor mode (move with L-Stick, fast scroll with R-Stick, click/drag with Cross or R2)
    if (cursorMode) {
      if (ls.mag > 0.01) {
        const accel = Math.pow(ls.mag, 1.35);
        const speed = 780 * Math.max(0.55, Math.min(2.0, sens));
        cursorX = Math.max(4, Math.min(window.innerWidth - 4, cursorX + (ls.x / ls.mag) * accel * speed * dt));
        cursorY = Math.max(4, Math.min(window.innerHeight - 4, cursorY + (ls.y / ls.mag) * accel * speed * dt));
        updateCursorPosDOM();
        if (cursorDragRange) {
          setRangeFromCursor(cursorDragRange, cursorX);
        } else {
          updateCursorHover(cursorX, cursorY);
        }
      }

      if (rs.mag > 0.01) {
        const scrollSpeed = 1150 * Math.pow(rs.mag, 1.25);
        const under = document.elementFromPoint ? document.elementFromPoint(cursorX, cursorY) : null;
        applyScrollBy(under, rs.x * scrollSpeed * dt, rs.y * scrollSpeed * dt);
        updateCursorHover(cursorX, cursorY);
      } else if (bNowBuf[STD_BTN.DUP] || bNowBuf[STD_BTN.DDOWN]) {
        const sDir = bNowBuf[STD_BTN.DUP] ? -1 : 1;
        const under = document.elementFromPoint ? document.elementFromPoint(cursorX, cursorY) : null;
        applyScrollBy(under, 0, sDir * 680 * dt);
        updateCursorHover(cursorX, cursorY);
      }

      if (pressed(STD_BTN.A) || pressed(STD_BTN.RT)) {
        if (clickAtCursor(cursorX, cursorY)) rumble(0.06, 0.12, 35);
      }
      if (!bNowBuf[STD_BTN.A] && !bNowBuf[STD_BTN.RT] && cursorDragRange) {
        cursorDragRange = null;
      }
      if (pressed(STD_BTN.X)) {
        if (clickMenuQuickStart()) rumble(0.1, 0.18, 55);
      }
      if (pressed(STD_BTN.B)) {
        if (!clickMenuBack()) setCursorMode(false);
      }
      commitButtons(btnCount);
      return;
    }

    // Menu navigation when not typing in a text field
    if (isTextInputFocused()) {
      commitButtons(btnCount);
      return;
    }

    // Right Stick fast-scrolls active menu panels even in normal focus nav mode
    if (rs.mag > 0.01) {
      const scrollSpeed = 980 * Math.pow(rs.mag, 1.25);
      applyScrollBy(focusedEl, rs.x * scrollSpeed * dt, rs.y * scrollSpeed * dt);
    }

    let dir = '';
    if (bNowBuf[STD_BTN.DUP] || ls.y < -0.55) dir = 'up';
    else if (bNowBuf[STD_BTN.DDOWN] || ls.y > 0.55) dir = 'down';
    else if (bNowBuf[STD_BTN.DLEFT] || ls.x < -0.55) dir = 'left';
    else if (bNowBuf[STD_BTN.DRIGHT] || ls.x > 0.55) dir = 'right';

    if (dir) {
      if (dir !== menuNavDir) {
        menuNavDir = dir;
        menuNavRepeatT = 0.34;
        moveMenuFocus(dir);
      } else {
        menuNavRepeatT -= dt;
        if (menuNavRepeatT <= 0) {
          menuNavRepeatT = 0.14;
          moveMenuFocus(dir);
        }
      }
    } else {
      menuNavDir = '';
      menuNavRepeatT = 0;
    }

    if (pressed(STD_BTN.A)) {
      if (clickMenuConfirm()) rumble(0.08, 0.14, 45);
    }
    if (pressed(STD_BTN.X)) {
      if (clickMenuQuickStart()) rumble(0.1, 0.18, 55);
    }
    if (pressed(STD_BTN.B)) {
      clickMenuBack();
    }

    commitButtons(btnCount);
  }

  function onConnected(e) {
    const pad = e && e.gamepad;
    if (!pad) return;
    activeIndex = pad.index;
    activeName = friendlyName(pad.id);
    activeType = detectPadType(pad.id);
    connected = true;
    clearButtons();
    if (isEnabled()) {
      lastGamepadAt = performance.now();
      setInputMode('gamepad', activeType);
      nudgeCursorHide();
      showToast(activeName + ' connected');
      rumble(0.15, 0.25, 110);
    }
  }

  function onDisconnected(e) {
    const pad = e && e.gamepad;
    if (pad && pad.index !== activeIndex) return;
    const label = activeName || 'Controller';
    connected = false;
    activeIndex = -1;
    clearHeld();
    setCursorMode(false, true);
    clearFocus();
    setInputMode(LO.isTouch ? 'touch' : 'kbm');
    if (isEnabled()) showToast(label + ' disconnected');
  }

  function onBlurOrHide() {
    clearHeld();
    clearButtons();
  }

  function onRealMouseMove(e) {
    if (!e || !e.isTrusted) return;
    if (lastMouseX === null || lastMouseY === null) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      return;
    }
    const dist = Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY);
    if (dist < 8) return;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    lastKbmAt = performance.now();
    if (inputMode === 'gamepad') setInputMode('kbm');
  }

  function onRealMouseDown(e) {
    if (!e || !e.isTrusted) return;
    lastKbmAt = performance.now();
    if (inputMode === 'gamepad') setInputMode('kbm');
  }

  function onRealKeyDown(e) {
    if (!e || !e.isTrusted) return;
    lastKbmAt = performance.now();
    if (inputMode === 'gamepad') setInputMode('kbm');
  }

  function onRealTouchStart(e) {
    if (!e || !e.isTrusted) return;
    lastKbmAt = performance.now();
    if (inputMode === 'gamepad') setInputMode('touch');
  }

  function start() {
    if (typeof window === 'undefined') return;
    if (inputMode !== 'gamepad' && !connected) {
      setInputMode(LO.isTouch ? 'touch' : 'kbm');
    } else {
      applyCursorClasses(inputMode === 'gamepad');
      if (inputMode === 'gamepad') nudgeCursorHide();
    }
    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    window.addEventListener('mousemove', onRealMouseMove, { passive: true });
    window.addEventListener('mousedown', onRealMouseDown, { passive: true });
    window.addEventListener('wheel', onRealMouseDown, { passive: true });
    window.addEventListener('keydown', onRealKeyDown, { passive: true });
    window.addEventListener('touchstart', onRealTouchStart, { passive: true });
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) onBlurOrHide();
      else checkInputWatchdog();
    });
    if (!rafId) rafId = requestAnimationFrame(poll);
    if (!watchdogTimer) watchdogTimer = setInterval(checkInputWatchdog, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  LO.gamepad = {
    isConnected: () => connected,
    isActive: () => inputMode === 'gamepad',
    isCursorMode: () => cursorMode,
    setCursorMode,
    getName: () => activeName,
    getPadType: () => activeType,
    getGlyphs,
    capHtml,
    formatPrompt,
    syncGlyphPrompts,
    rumble,
    clearHeld,
    clearFocus,
  };
})();
