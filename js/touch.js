// ============================================================
//  THE LOUD ONE — mobile / touch controls (v2.9.76 fix)
//  Uses LO.touchBridge so controls work in production builds too.
//  Left thumb: responsive joystick. Right thumb: drag to look.
//  Multi-touch safe: isolated touch IDs for stick, look, and hold buttons.
// ============================================================
(function () {
  if (!LO.isTouch) return;
  document.body.classList.add('touch', 'mobile-opt');

  const $ = id => document.getElementById(id);
  const B = () => LO.touchBridge || null;
  const ready = () => {
    const b = B();
    return !!(b && b.isReady && b.isReady());
  };

  // ---------- joystick ----------
  const stick = $('t-stick'), knob = $('t-knob');
  let stickId = null, sx = 0, sy = 0, maxR = 52;
  const STICK_DEADZONE = 0.08;
  function updateStickGeom() {
    if (!stick) return;
    const r = stick.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      maxR = Math.max(36, Math.min(60, r.width * 0.42));
      sx = r.left + r.width / 2;
      sy = r.top + r.height / 2;
    }
  }
  function hasTouchId(touchList, id) {
    if (id === null || !touchList) return false;
    for (let i = 0; i < touchList.length; i++) {
      if (touchList[i].identifier === id) return true;
    }
    return false;
  }
  if (stick) {
    stick.addEventListener('touchstart', e => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!ready()) { endStick(); return; }
      // Ignore a second finger landing on the stick while already dragging
      if (stickId !== null && hasTouchId(e.touches, stickId)) return;
      const t = e.changedTouches[0];
      if (!t) return;
      stickId = t.identifier;
      updateStickGeom();
      stick.classList.add('active');
      moveStick(t);
    }, { passive: false });
  }
  function moveStick(t) {
    const b = B();
    if (!b || !b.isReady()) { endStick(); return; }
    let dx = t.clientX - sx, dy = t.clientY - sy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
    if (knob) knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    const norm = Math.min(1, d / maxR);
    if (norm < STICK_DEADZONE) {
      b.setMove(null);
    } else {
      const scaled = (norm - STICK_DEADZONE) / (1 - STICK_DEADZONE);
      const invD = d > 0.001 ? scaled / d : 0;
      b.setMove({ x: dx * invD, y: dy * invD });
    }
  }
  function endStick() {
    stickId = null;
    if (stick) stick.classList.remove('active');
    if (knob) knob.style.transform = '';
    const b = B();
    if (b) b.setMove(null);
  }

  // ---------- look ----------
  const look = $('t-look');
  let lookId = null, lx = 0, ly = 0;
  let lookWidthScale = Math.min(1.4, Math.max(0.75, 800 / Math.max(360, window.innerWidth || 800)));
  window.addEventListener('resize', () => {
    lookWidthScale = Math.min(1.4, Math.max(0.75, 800 / Math.max(360, window.innerWidth || 800)));
    if (stickId !== null) updateStickGeom();
  }, { passive: true });
  if (look) {
    look.addEventListener('touchstart', e => {
      if (e.cancelable) e.preventDefault();
      if (!ready()) { lookId = null; return; }
      // Ignore extra fingers touching the look zone while one thumb is already dragging
      if (lookId !== null && hasTouchId(e.touches, lookId)) return;
      const t = e.changedTouches[0];
      if (!t) return;
      lookId = t.identifier;
      lx = t.clientX;
      ly = t.clientY;
    }, { passive: false });
  }

  window.addEventListener('touchmove', e => {
    if (stickId === null && lookId === null) return;
    const touches = e.changedTouches;
    let handled = false;
    for (let i = 0; i < touches.length; i++) {
      const t = touches[i];
      if (t.identifier === stickId) {
        handled = true;
        moveStick(t);
      } else if (t.identifier === lookId) {
        handled = true;
        const b = B();
        if (b && b.isReady()) {
          const dx = t.clientX - lx;
          const dy = t.clientY - ly;
          // Guard against extreme single-frame touch-ID jump glitches
          if (Math.abs(dx) < 240 && Math.abs(dy) < 240) {
            b.look(dx, dy, lookWidthScale);
          }
          lx = t.clientX;
          ly = t.clientY;
        } else {
          lookId = null;
        }
      }
    }
    if (handled && e.cancelable) e.preventDefault();
  }, { passive: false });

  // ---------- buttons (per-touch tracking for hold buttons) ----------
  const activeBtnTouches = new Map(); // touchId -> { el, act }
  const btnNodes = Array.from(document.querySelectorAll('#touch .t-btn'));
  function releaseButtonTouch(tid) {
    const rec = activeBtnTouches.get(tid);
    if (!rec) return;
    activeBtnTouches.delete(tid);
    const { el: node, act } = rec;
    let stillHeld = false;
    activeBtnTouches.forEach(v => {
      if (v.el === node) stillHeld = true;
    });
    if (!stillHeld) {
      node.classList.remove('pressed');
      const b = B();
      if (b && (act === 'sprint' || act === 'use')) b.release(act);
    }
  }
  btnNodes.forEach(btn => {
    const act = btn.dataset.t;
    btn.addEventListener('touchstart', e => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const b = B();
      if (!b) return;
      const t = e.changedTouches[0];
      if (t) activeBtnTouches.set(t.identifier, { el: btn, act });
      btn.classList.add('pressed');
      if (act === 'pause') {
        b.press('pause');
        return;
      }
      if (!b.isReady()) return;
      b.press(act);
    }, { passive: false });
    const onBtnEnd = e => {
      if (e && e.cancelable) e.preventDefault();
      const touches = e && e.changedTouches ? e.changedTouches : [];
      if (!touches.length) {
        btn.classList.remove('pressed');
        const b = B();
        if (b && (act === 'sprint' || act === 'use')) b.release(act);
        return;
      }
      for (let i = 0; i < touches.length; i++) {
        releaseButtonTouch(touches[i].identifier);
      }
    };
    btn.addEventListener('touchend', onBtnEnd, { passive: false });
    btn.addEventListener('touchcancel', onBtnEnd, { passive: true });
  });

  const endTouch = e => {
    const touches = e.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const id = touches[i].identifier;
      if (id === stickId) endStick();
      if (id === lookId) lookId = null;
      releaseButtonTouch(id);
    }
    if (e.touches && e.touches.length === 0) {
      LO.touchHold = false;
    }
  };
  window.addEventListener('touchend', endTouch, { passive: true });
  window.addEventListener('touchcancel', endTouch, { passive: true });

  // ---------- reset stuck inputs on blur / tab switch ----------
  function resetAll() {
    if (stickId !== null) endStick();
    lookId = null;
    LO.touchHold = false;
    activeBtnTouches.forEach(rec => rec.el.classList.remove('pressed'));
    activeBtnTouches.clear();
    const b = B();
    if (b && b.clearHeld) b.clearHeld();
  }
  window.addEventListener('blur', resetAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetAll();
  });

  // ---------- hold anywhere to skip the opening cutscene ----------
  window.addEventListener('touchstart', () => {
    const b = B();
    if (b && b.getState && b.getState() === 'opening') LO.touchHold = true;
  }, { passive: true });
  window.addEventListener('touchend', e => {
    if (!e.touches.length) LO.touchHold = false;
  }, { passive: true });

  // ---------- cached button references + throttled sync (~10 Hz) ----------
  const el = {
    light: $('t-light'),
    camera: $('t-camera'),
    crouch: $('t-crouch'),
    sprint: $('t-sprint'),
    use: $('t-use'),
    map: $('t-map'),
    nvg: $('t-nvg'),
    nvgFlash: $('t-nvg-flash'),
    trk: $('t-trk'),
    adr: $('t-adr'),
    throwBtn: $('t-throw'),
  };
  const prev = {};
  let lastSync = 0;

  function setClass(node, key, cls, on) {
    if (!node || prev[key] === on) return;
    prev[key] = on;
    node.classList.toggle(cls, on);
  }
  function setText(node, key, txt) {
    if (!node || prev[key] === txt) return;
    prev[key] = txt;
    node.textContent = txt;
  }
  function setShow(node, key, show) {
    if (!node || prev[key] === show) return;
    prev[key] = show;
    node.style.display = show ? '' : 'none';
  }
  function setOpacity(node, key, val) {
    if (!node || prev[key] === val) return;
    prev[key] = val;
    node.style.opacity = val;
  }

  function sync(ts) {
    requestAnimationFrame(sync);
    if (document.hidden || ts - lastSync < 95) return;
    lastSync = ts;
    const b = B();
    const s = b && b.getHudState ? b.getHudState() : null;
    if (!s) return;
    if (s.state !== 'play' || !s.enabled) {
      if (stickId !== null || lookId !== null || activeBtnTouches.size > 0 || s.crouchOn || s.sprintOn) {
        resetAll();
      }
      setClass(document.body, 'bodyCam', 'cam-up', false);
      return;
    }

    let useTxt = 'USE';
    let useActive = !!(s.prompt || s.mapOpen);
    if (s.mapOpen) {
      useTxt = 'CLOSE';
    } else if (s.hidden) {
      useTxt = 'LEAVE';
    } else {
      const pr = s.prompt || '';
      if (pr) {
        if (pr.includes('Revive')) useTxt = 'REVIVE';
        else if (pr.includes('Evacuate')) useTxt = 'EVAC';
        else if (pr.includes('Read ')) useTxt = 'READ';
        else if (pr.includes('Signal Stabilizer')) useTxt = 'TAKE';
        else if (pr.includes('Basement Key')) useTxt = 'KEY';
        else if (pr.includes('Unlock Sub-Level')) useTxt = 'UNLOCK';
        else if (pr.includes('Secret Basement')) useTxt = 'DOOR';
        else if (pr.includes('Satellite Dish')) useTxt = 'DISH';
        else if (pr.includes('Fuel Can') || pr.includes('Fuel & Start')) useTxt = 'FUEL';
        else if (pr.includes('Night Vision')) useTxt = 'TAKE NVG';
        else if (pr.includes('Town Map')) useTxt = 'MAP';
        else if (pr.includes('Hide in')) useTxt = 'HIDE';
        else if (pr.includes('Climb')) useTxt = 'CLIMB';
        else if (pr.includes('Zipline')) useTxt = 'RIDE';
        else if (pr.includes('Cell Tower')) useTxt = 'UPLINK';
      } else if (s.hasDownedTeammate) {
        useTxt = 'REVIVE';
        useActive = true;
      }
    }

    setClass(el.light, 'lightOn', 'on', !!s.flashOn);
    setClass(el.camera, 'camOn', 'on', !!s.cameraUp);
    setClass(el.crouch, 'crouchOn', 'on', !!s.crouchOn);
    setClass(el.sprint, 'sprintOn', 'on', !!s.sprintOn);
    setClass(el.use, 'useOn', 'on', useActive);
    setText(el.use, 'useTxt', useTxt);

    const mapAllowed = !LO.ver || LO.ver().townMap;
    const isAdmin = !!(LO.isLocalAdmin && LO.isLocalAdmin());
    setShow(el.map, 'mapShow', !!((s.hasMap || isAdmin) && mapAllowed));
    setClass(el.map, 'mapOn', 'on', !!s.mapOpen);

    const showNvg = !!s.hasNvg;
    const nvgOn = !!(s.nvgOn && showNvg);
    const nvgCd = Math.max(0, s.nvgFlashCd || 0);
    setShow(el.nvg, 'nvgShow', showNvg);
    setClass(el.nvg, 'nvgOn', 'nvg-on', nvgOn);
    setText(el.nvg, 'nvgTxt', nvgOn ? 'NVG ON' : 'NVG');
    setShow(el.nvgFlash, 'nvgFlashShow', nvgOn);
    setClass(el.nvgFlash, 'nvgFlashRdy', 'ready', nvgCd <= 0.05);
    setText(el.nvgFlash, 'nvgFlashTxt', nvgCd > 0.05 ? `FLASH ${Math.ceil(nvgCd)}s` : 'FLASH');
    setOpacity(el.nvgFlash, 'nvgFlashOp', nvgCd > 0.05 ? '0.52' : '');

    const hasTrk = !!s.hasTracker;
    const trkCd = Math.max(0, s.trackerCd || 0);
    setShow(el.trk, 'trkShow', hasTrk);
    setClass(el.trk, 'trkRdy', 'ready', trkCd <= 0.05);
    setText(el.trk, 'trkTxt', trkCd > 0.05 ? `PING ${Math.ceil(trkCd)}s` : 'PING');
    setOpacity(el.trk, 'trkOp', trkCd > 0.05 ? '0.52' : '');

    const hasRocks = (s.rocks || 0) > 0;
    setOpacity(el.throwBtn, 'throwOp', hasRocks ? '' : '0.42');

    const adrN = s.adrenalineShots || 0;
    setShow(el.adr, 'adrShow', !!s.gearAdrenaline && adrN > 0);
    setText(el.adr, 'adrTxt', `SHOT ${adrN}`);

    setClass(document.body, 'bodyCam', 'cam-up', !!s.cameraUp);
  }
  requestAnimationFrame(sync);
})();
