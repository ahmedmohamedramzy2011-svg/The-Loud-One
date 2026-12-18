// ============================================================
//  THE LOUD ONE — mobile / touch controls (v2.9.2 overhaul)
//  Left thumb: responsive joystick. Right thumb: drag to look.
//  Ergonomic buttons: USE, LIGHT, CAM, SNAP, NVG, FLASH, CROUCH, JUMP, SPRINT, THROW, MAP, HINT, PAUSE.
//  Optimized: DOM state sync throttled to ~12 Hz to cut mobile main-thread churn.
// ============================================================
(function () {
  if (!LO.isTouch) return;
  document.body.classList.add('touch', 'mobile-opt');

  const $ = id => document.getElementById(id);
  const P = () => LO.debug && LO.debug.player;
  const playing = () => LO.debug && LO.debug.state === 'play';

  // ---------- joystick ----------
  const stick = $('t-stick'), knob = $('t-knob');
  let stickId = null, sx = 0, sy = 0, maxR = 52;
  if (stick) {
    stick.addEventListener('touchstart', e => {
      const t = e.changedTouches[0];
      stickId = t.identifier;
      const r = stick.getBoundingClientRect();
      maxR = Math.max(38, Math.min(60, r.width * 0.42));
      sx = r.left + r.width / 2;
      sy = r.top + r.height / 2;
      stick.classList.add('active');
      moveStick(t);
      e.preventDefault();
    }, { passive: false });
  }
  function moveStick(t) {
    let dx = t.clientX - sx, dy = t.clientY - sy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = dx / d * maxR; dy = dy / d * maxR; }
    if (knob) knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    const p = P(); if (p) p.touchMove = { x: dx / maxR, y: dy / maxR };
  }
  function endStick() {
    stickId = null;
    if (stick) stick.classList.remove('active');
    if (knob) knob.style.transform = '';
    const p = P(); if (p) p.touchMove = null;
  }

  // ---------- look ----------
  const look = $('t-look');
  let lookId = null, lx = 0, ly = 0;
  if (look) {
    look.addEventListener('touchstart', e => {
      const t = e.changedTouches[0];
      lookId = t.identifier;
      lx = t.clientX;
      ly = t.clientY;
      e.preventDefault();
    }, { passive: false });
  }

  window.addEventListener('touchmove', e => {
    if (stickId === null && lookId === null) return;
    const touches = e.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const t = touches[i];
      if (t.identifier === stickId) moveStick(t);
      else if (t.identifier === lookId) {
        const p = P();
        if (p && p.enabled) {
          const s = 0.0055 * (LO.settings.sensitivity || 1) * (p.cameraUp ? 0.6 : 1);
          p.yaw -= (t.clientX - lx) * s;
          p.pitch -= (t.clientY - ly) * s * (LO.settings.invertY ? -1 : 1);
          p.pitch = Math.max(-1.45, Math.min(1.45, p.pitch));
        }
        lx = t.clientX; ly = t.clientY;
      }
    }
    e.preventDefault();
  }, { passive: false });
  const endTouch = e => {
    const touches = e.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const t = touches[i];
      if (t.identifier === stickId) endStick();
      if (t.identifier === lookId) lookId = null;
    }
  };
  window.addEventListener('touchend', endTouch, { passive: true });
  window.addEventListener('touchcancel', endTouch, { passive: true });

  // ---------- buttons ----------
  let crouchOn = false;
  document.querySelectorAll('#touch .t-btn').forEach(b => {
    const act = b.dataset.t;
    b.addEventListener('touchstart', e => {
      e.preventDefault(); e.stopPropagation();
      b.classList.add('pressed');
      const p = P();
      if (act === 'pause') { if (playing()) LO.pauseGame(); return; }
      if (!p || !p.enabled) return;
      switch (act) {
        case 'sprint': p.keys.ShiftLeft = true; b.classList.add('on'); break;
        case 'jump': p.keys.Space = true; setTimeout(() => { p.keys.Space = false; }, 150); break;
        case 'crouch': crouchOn = !crouchOn; p.keys.KeyC = crouchOn; break;
        case 'light': p.toggleFlash(); break;
        case 'camera': p.cameraUp = !p.cameraUp; break;
        case 'shutter': if (p.cameraUp) p.takePhoto(); break;
        case 'nvg': p.toggleNvg && p.toggleNvg(); break;
        case 'nvg-flash': p.triggerNvgFlash && p.triggerNvgFlash(); break;
        case 'tracker': p.triggerTracker && p.triggerTracker(); break;
        case 'adrenaline': p.useAdrenalineShot && p.useAdrenalineShot(); break;
        case 'use': p.touchHoldUse = true; p.interact(); break;
        case 'map': p.toggleMap && p.toggleMap(); break;
        case 'hint': LO.useHint && LO.useHint(); break;
        case 'throw': p.throwRock(); break;
      }
    }, { passive: false });
    const release = e => {
      if (e && e.cancelable) e.preventDefault();
      b.classList.remove('pressed');
      const p = P();
      if (act === 'sprint') { if (p) p.keys.ShiftLeft = false; b.classList.remove('on'); }
      if (act === 'use' && p) { p.touchHoldUse = false; }
    };
    b.addEventListener('touchend', release, { passive: false });
    b.addEventListener('touchcancel', release, { passive: true });
  });

  // ---------- hold anywhere to skip the opening cutscene ----------
  window.addEventListener('touchstart', () => {
    if (LO.debug && LO.debug.state === 'opening') LO.touchHold = true;
  }, { passive: true });
  window.addEventListener('touchend', e => {
    if (!e.touches.length) LO.touchHold = false;
  }, { passive: true });

  // ---------- cached button references + throttled sync (~12 Hz) ----------
  const el = {
    light: $('t-light'),
    camera: $('t-camera'),
    crouch: $('t-crouch'),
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

  function sync(ts) {
    requestAnimationFrame(sync);
    if (ts - lastSync < 80) return;
    lastSync = ts;
    const p = P();
    if (!p) return;
    if (!playing()) {
      if (crouchOn || p.keys.ShiftLeft) { crouchOn = false; p.keys.KeyC = false; p.keys.ShiftLeft = false; }
      if (p.touchHoldUse) p.touchHoldUse = false;
      if (stickId !== null) endStick();
    }
    const downedNear = !!(p.nearestDownedTeammate && p.nearestDownedTeammate());
    const wallMap = !!(p.nearestWallMap && p.nearestWallMap());
    const nvgCrate = !!(p.nearestNvgCrate && p.nearestNvgCrate());
    setClass(el.light, 'lightOn', 'on', !!p.flashOn);
    setClass(el.camera, 'camOn', 'on', !!p.cameraUp);
    setClass(el.crouch, 'crouchOn', 'on', crouchOn);
    setClass(el.use, 'useOn', 'on', !!(p.prompt || p.mapOpen || downedNear || nvgCrate));
    setText(
      el.use,
      'useTxt',
      p.mapOpen ? 'CLOSE'
        : p.hidden ? 'LEAVE'
        : downedNear ? 'REVIVE'
        : nvgCrate ? 'TAKE NVG'
        : wallMap ? 'MAP'
        : 'USE'
    );

    const mapAllowed = !LO.ver || LO.ver().townMap;
    const isAdmin = !!(LO.isLocalAdmin && LO.isLocalAdmin());
    setShow(el.map, 'mapShow', !!((p.hasMap || isAdmin) && mapAllowed));
    setClass(el.map, 'mapOn', 'on', !!p.mapOpen);

    const showNvg = !!p.hasNvg;
    const nvgOn = !!(p.nvgOn && showNvg);
    const nvgCd = Math.max(0, p.nvgFlashCd || 0);
    setShow(el.nvg, 'nvgShow', showNvg);
    setClass(el.nvg, 'nvgOn', 'nvg-on', nvgOn);
    setText(el.nvg, 'nvgTxt', nvgOn ? 'NVG ON' : 'NVG');
    setShow(el.nvgFlash, 'nvgFlashShow', nvgOn);
    setClass(el.nvgFlash, 'nvgFlashRdy', 'ready', nvgCd <= 0.05);
    setText(el.nvgFlash, 'nvgFlashTxt', nvgCd > 0.05 ? `FLASH ${Math.ceil(nvgCd)}s` : 'FLASH');

    const hasTrk = !!p.hasTracker;
    const trkCd = Math.max(0, p.trackerCd || 0);
    setShow(el.trk, 'trkShow', hasTrk);
    setClass(el.trk, 'trkRdy', 'ready', trkCd <= 0.05);
    setText(el.trk, 'trkTxt', trkCd > 0.05 ? `PING ${Math.ceil(trkCd)}s` : 'PING');

    const adrGear = !!p._gearAdrenaline;
    const adrN = p.adrenalineShots || 0;
    setShow(el.adr, 'adrShow', adrGear && adrN > 0);
    setText(el.adr, 'adrTxt', `SHOT ${adrN}`);

    setClass(document.body, 'bodyCam', 'cam-up', !!p.cameraUp);
  }
  requestAnimationFrame(sync);
})();
