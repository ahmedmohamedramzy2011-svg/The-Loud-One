// ============================================================
//  THE LOUD ONE — mobile / touch controls (v2.9.77)
//  Uses LO.touchBridge so controls work in production builds too.
//  Includes saved scale, independent sensitivity, and drag-to-move layout editor.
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

  const stick = $('t-stick'), knob = $('t-knob');
  const look = $('t-look');
  const buttonsWrap = $('t-buttons');
  const pauseBtn = $('t-pause');
  let editing = false;

  // ---------- custom layout & scaling (localStorage via LO.settings) ----------
  const getScale = () => {
    const v = LO.settings && typeof LO.settings.touchScale === 'number' ? LO.settings.touchScale : 1;
    return isFinite(v) ? Math.max(0.75, Math.min(1.35, v)) : 1;
  };
  const getLayout = () => {
    const raw = LO.settings && LO.settings.touchLayout;
    return (raw && typeof raw === 'object') ? raw : {};
  };
  const getOffset = key => {
    const e = getLayout()[key];
    return e && isFinite(e.dx) && isFinite(e.dy) ? { dx: e.dx, dy: e.dy } : { dx: 0, dy: 0 };
  };
  function applyLayout() {
    const scale = getScale();
    if (stick) {
      const o = getOffset('stick');
      stick.style.transform = `translate3d(${o.dx}px, ${o.dy}px, 0) scale(${scale.toFixed(2)})`;
    }
    if (buttonsWrap) {
      const o = getOffset('buttons');
      buttonsWrap.style.transform = `translate3d(${o.dx}px, ${o.dy}px, 0) scale(${scale.toFixed(2)})`;
    }
    if (pauseBtn) {
      const o = getOffset('pause');
      pauseBtn.style.transform = `translate3d(calc(-50% + ${o.dx}px), ${o.dy}px, 0)`;
    }
  }
  applyLayout();
  if (LO.events && LO.events.addEventListener) {
    LO.events.addEventListener('settings', e => {
      const k = e && e.detail && e.detail.key;
      if (k === 'touchScale' || k === 'touchLayout') {
        applyLayout();
        if (stickId !== null) updateStickGeom();
      }
    });
  }

  // ---------- joystick ----------
  let stickId = null, sx = 0, sy = 0, maxR = 52;
  const STICK_DEADZONE = 0.08;
  function updateStickGeom() {
    if (!stick) return;
    const r = stick.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      maxR = Math.max(32, Math.min(72, r.width * 0.42));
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
      if (editing) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!ready()) { endStick(); return; }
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
    if (!b || !b.isReady() || editing) { endStick(); return; }
    const scale = getScale();
    let dx = t.clientX - sx, dy = t.clientY - sy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
    // Convert screen delta back into the scaled stick's local coordinate space
    if (knob) {
      const lx = dx / scale;
      const ly = dy / scale;
      knob.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
    }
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
  let lookId = null, lx = 0, ly = 0;
  let lookWidthScale = Math.min(1.4, Math.max(0.75, 800 / Math.max(360, window.innerWidth || 800)));
  window.addEventListener('resize', () => {
    lookWidthScale = Math.min(1.4, Math.max(0.75, 800 / Math.max(360, window.innerWidth || 800)));
    applyLayout();
    if (stickId !== null) updateStickGeom();
  }, { passive: true });
  if (look) {
    look.addEventListener('touchstart', e => {
      if (editing) return;
      if (e.cancelable) e.preventDefault();
      if (!ready()) { lookId = null; return; }
      if (lookId !== null && hasTouchId(e.touches, lookId)) return;
      const t = e.changedTouches[0];
      if (!t) return;
      lookId = t.identifier;
      lx = t.clientX;
      ly = t.clientY;
    }, { passive: false });
  }

  window.addEventListener('touchmove', e => {
    if (editing || (stickId === null && lookId === null)) return;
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
  const activeBtnTouches = new Map();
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
  let smartAct = 'use';
  btnNodes.forEach(btn => {
    const rawAct = btn.dataset.t;
    btn.addEventListener('touchstart', e => {
      if (editing) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const b = B();
      if (!b) return;
      const act = rawAct === 'use' ? smartAct : rawAct;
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
      if (editing) return;
      if (e && e.cancelable) e.preventDefault();
      const touches = e && e.changedTouches ? e.changedTouches : [];
      if (!touches.length) {
        btn.classList.remove('pressed');
        const b = B();
        const act = rawAct === 'use' ? smartAct : rawAct;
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
    if (editing) return;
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

  // ---------- drag-to-move / resize layout editor ----------
  const edBar = $('touch-editor-bar');
  const edSize = $('te-size'), edSizeVal = $('te-size-val');
  const edSens = $('te-sens'), edSensVal = $('te-sens-val');
  const edReset = $('te-reset'), edDone = $('te-done');

  function syncEditorControls() {
    const sc = getScale();
    const sens = (LO.settings && typeof LO.settings.touchSensitivity === 'number') ? LO.settings.touchSensitivity : 1;
    if (edSize) edSize.value = sc.toFixed(2);
    if (edSizeVal) edSizeVal.textContent = Math.round(sc * 100) + '%';
    if (edSens) edSens.value = sens.toFixed(2);
    if (edSensVal) edSensVal.textContent = sens.toFixed(2) + 'x';
  }
  function saveLayoutOffset(key, dx, dy) {
    const cur = Object.assign({}, getLayout());
    cur[key] = { dx: Math.round(dx), dy: Math.round(dy) };
    if (LO.Settings && LO.Settings.set) {
      LO.Settings.set('touchLayout', cur);
    } else if (LO.settings) {
      LO.settings.touchLayout = cur;
      applyLayout();
    }
  }
  let dragState = null;
  function startDrag(key, node, e) {
    if (!editing || !node) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    const p = e.touches ? e.touches[0] : e;
    if (!p) return;
    const off = getOffset(key);
    const rect = node.getBoundingClientRect();
    dragState = {
      key, node,
      startX: p.clientX, startY: p.clientY,
      baseDx: off.dx, baseDy: off.dy,
      baseLeft: rect.left - off.dx,
      baseTop: rect.top - off.dy,
      w: rect.width, h: rect.height,
    };
    node.classList.add('te-dragging');
  }
  function moveDrag(e) {
    if (!dragState) return;
    if (e.cancelable) e.preventDefault();
    const p = e.touches ? e.touches[0] : e;
    if (!p) return;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    const rawDx = dragState.baseDx + (p.clientX - dragState.startX);
    const rawDy = dragState.baseDy + (p.clientY - dragState.startY);
    const minLeft = 4, minTop = 4;
    const maxLeft = Math.max(minLeft, vw - dragState.w - 4);
    const maxTop = Math.max(minTop, vh - dragState.h - 4);
    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, dragState.baseLeft + rawDx));
    const clampedTop = Math.max(minTop, Math.min(maxTop, dragState.baseTop + rawDy));
    const dx = Math.round(clampedLeft - dragState.baseLeft);
    const dy = Math.round(clampedTop - dragState.baseTop);
    dragState.dx = dx; dragState.dy = dy;
    const scale = getScale();
    if (dragState.key === 'pause') {
      dragState.node.style.transform = `translate3d(calc(-50% + ${dx}px), ${dy}px, 0)`;
    } else {
      dragState.node.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale.toFixed(2)})`;
    }
  }
  function endDrag() {
    if (!dragState) return;
    const { key, node, dx, dy } = dragState;
    node.classList.remove('te-dragging');
    if (typeof dx === 'number' && typeof dy === 'number') {
      saveLayoutOffset(key, dx, dy);
    }
    dragState = null;
  }
  [[stick, 'stick'], [buttonsWrap, 'buttons'], [pauseBtn, 'pause']].forEach(([node, key]) => {
    if (!node) return;
    node.addEventListener('touchstart', e => startDrag(key, node, e), { passive: false, capture: true });
    node.addEventListener('mousedown', e => startDrag(key, node, e), { capture: true });
  });
  window.addEventListener('touchmove', moveDrag, { passive: false });
  window.addEventListener('mousemove', moveDrag);
  window.addEventListener('touchend', endDrag, { passive: true });
  window.addEventListener('touchcancel', endDrag, { passive: true });
  window.addEventListener('mouseup', endDrag);

  if (edSize) {
    edSize.addEventListener('input', () => {
      const v = Math.max(0.75, Math.min(1.35, parseFloat(edSize.value) || 1));
      if (edSizeVal) edSizeVal.textContent = Math.round(v * 100) + '%';
      if (LO.Settings && LO.Settings.set) LO.Settings.set('touchScale', v);
      else if (LO.settings) { LO.settings.touchScale = v; applyLayout(); }
    });
  }
  if (edSens) {
    edSens.addEventListener('input', () => {
      const v = Math.max(0.3, Math.min(3.0, parseFloat(edSens.value) || 1));
      if (edSensVal) edSensVal.textContent = v.toFixed(2) + 'x';
      if (LO.Settings && LO.Settings.set) LO.Settings.set('touchSensitivity', v);
      else if (LO.settings) LO.settings.touchSensitivity = v;
    });
  }
  if (edReset) {
    edReset.addEventListener('click', () => {
      if (LO.Settings && LO.Settings.set) {
        LO.Settings.set('touchLayout', null);
        LO.Settings.set('touchScale', 1.0);
        LO.Settings.set('touchSensitivity', 1.0);
      } else if (LO.settings) {
        LO.settings.touchLayout = null;
        LO.settings.touchScale = 1.0;
        LO.settings.touchSensitivity = 1.0;
      }
      applyLayout();
      syncEditorControls();
    });
  }
  function openEditor() {
    resetAll();
    editing = true;
    syncEditorControls();
    applyLayout();
    document.body.classList.add('touch-editing');
  }
  function closeEditor() {
    endDrag();
    editing = false;
    document.body.classList.remove('touch-editing');
    applyLayout();
  }
  if (edDone) edDone.addEventListener('click', closeEditor);
  LO.touchEditor = { open: openEditor, close: closeEditor, isOpen: () => editing };

  // ---------- hold anywhere to skip the opening cutscene ----------
  window.addEventListener('touchstart', () => {
    if (editing) return;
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
    if (document.hidden || editing || ts - lastSync < 95) return;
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

    let useTxt = 'ACT';
    let useMode = 'idle';
    let nextSmart = 'use';
    const pr = s.prompt || '';
    const nvgCd = Math.max(0, s.nvgFlashCd || 0);
    if (s.mapOpen) {
      useTxt = 'CLOSE';
      useMode = 'interact';
      nextSmart = 'map';
    } else if (s.hidden) {
      useTxt = 'LEAVE';
      useMode = 'interact';
      nextSmart = 'use';
    } else if (pr) {
      nextSmart = 'use';
      useMode = 'interact';
      if (pr.includes('Revive')) { useTxt = 'REVIVE'; useMode = 'urgent'; }
      else if (pr.includes('Evacuate')) { useTxt = 'EVAC'; useMode = 'urgent'; }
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
      else useTxt = 'USE';
    } else if (s.cameraUp) {
      useTxt = 'SNAP';
      useMode = 'snap';
      nextSmart = 'shutter';
    } else if (s.hasDownedTeammate) {
      useTxt = 'REVIVE';
      useMode = 'urgent';
      nextSmart = 'use';
    } else if (s.nvgOn && s.hasNvg) {
      useTxt = nvgCd > 0.05 ? `FLASH ${Math.ceil(nvgCd)}s` : 'FLASH';
      useMode = nvgCd > 0.05 ? 'idle' : 'flash';
      nextSmart = 'nvg-flash';
    } else if (s.hintReady) {
      useTxt = 'HINT';
      useMode = 'hint';
      nextSmart = 'hint';
    }
    smartAct = nextSmart;

    setClass(el.light, 'lightOn', 'on', !!s.flashOn);
    setClass(el.camera, 'camOn', 'on', !!s.cameraUp);
    setClass(el.crouch, 'crouchOn', 'on', !!s.crouchOn);
    setClass(el.sprint, 'sprintOn', 'on', !!s.sprintOn);
    setText(el.use, 'useTxt', useTxt);
    setClass(el.use, 'useInteract', 'on', useMode === 'interact' || useMode === 'urgent');
    setClass(el.use, 'useSnap', 'mode-snap', useMode === 'snap');
    setClass(el.use, 'useFlash', 'mode-flash', useMode === 'flash');
    setClass(el.use, 'useHint', 'mode-hint', useMode === 'hint');
    setClass(el.use, 'useUrgent', 'mode-urgent', useMode === 'urgent');
    setClass(el.use, 'useIdle', 'mode-idle', useMode === 'idle');

    const mapAllowed = !LO.ver || LO.ver().townMap;
    const isAdmin = !!(LO.isLocalAdmin && LO.isLocalAdmin());
    const showMap = !!((s.hasMap || isAdmin) && mapAllowed);
    setShow(el.map, 'mapShow', showMap);
    setClass(el.map, 'mapOn', 'on', !!s.mapOpen);
    setClass(document.body, 'bodyMap', 'has-map', showMap);
    setClass(document.body, 'bodyCam', 'cam-up', !!s.cameraUp);
  }
  requestAnimationFrame(sync);
})();
