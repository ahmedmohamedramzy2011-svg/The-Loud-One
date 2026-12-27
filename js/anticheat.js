// ============================================================
//  THE LOUD ONE — Client & Co-op Host Anti-Cheat (multi-step)
//  Source-trust model:
//    - ADMIN (verified session / host-originated admin_fx): always approved.
//    - INTERNAL (one-shot sealed bridge from game modules): trusted.
//    - EXTERNAL (console/injected scripts, spoofed globals, forged calls): filtered & escalated.
// ============================================================
(function () {
  if (!window.LO) window.LO = {};
  const LO = window.LO;

  // Capture native references & original auth gates at boot before external scripts can patch them.
  const _nowDate = Date.now.bind(Date);
  const _perf = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? performance
    : null;
  const _nowPerf = _perf ? _perf.now.bind(_perf) : _nowDate;
  const _hypot = Math.hypot;
  const _sqrt = Math.sqrt;
  const _isFinite = Number.isFinite;
  const _fnToString = Function.prototype.toString;
  const _objFreeze = Object.freeze;
  const _defProp = Object.defineProperty;

  const _adminAuthObj = LO.AdminAuth || null;
  const _bootIsVerifiedRef = (_adminAuthObj && typeof _adminAuthObj.isVerified === 'function')
    ? _adminAuthObj.isVerified
    : null;
  const _bootIsVerified = _bootIsVerifiedRef
    ? _bootIsVerifiedRef.bind(_adminAuthObj)
    : () => false;
  const _bootClearAdminAuth = (_adminAuthObj && typeof _adminAuthObj.clear === 'function')
    ? _adminAuthObj.clear.bind(_adminAuthObj)
    : null;

  // Verified admin session state (strictly private; granted only via sealed internal bridge after /api/admin-auth).
  let _verifiedAdminSession = false;
  let _verifiedAdminToken = '';
  let _bridgeClaimed = false;

  // Admin panel exemption: only server-verified admin sessions bypass checks.
  function isAdminExempt() {
    try {
      if (!_verifiedAdminSession || !_verifiedAdminToken) return false;
      if (!_bootIsVerified() || !LO.isTesting) {
        _verifiedAdminSession = false;
        _verifiedAdminToken = '';
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function grantAdminSession(token) {
    const clean = typeof token === 'string' ? token.trim() : '';
    if (!clean) return false;
    _verifiedAdminToken = clean;
    _verifiedAdminSession = true;
    // Admin session immediately clears any pending heat/penalty.
    _heat = 0;
    _lastStep = 0;
    _quarantineUntil = 0;
    return true;
  }

  function revokeAdminSession() {
    _verifiedAdminSession = false;
    _verifiedAdminToken = '';
  }

  // Rolling enforcement thresholds (Steps 1 -> 4).
  const STEP_WARN_HEAT = 2.0;
  const STEP_QUARANTINE_HEAT = 4.0;
  const STEP_KICK_HEAT = 6.5;
  const HEAT_DECAY_PER_SEC = 0.08;
  const MAX_WORLD_COORD = 650;
  const MAX_WORLD_Y = 65;
  const MIN_WORLD_Y = -28;

  // Private closure state (cannot be mutated directly from window).
  let _heat = 0;
  let _lastStep = 0;
  let _graceUntil = 0;
  let _quarantineUntil = 0;
  let _lastActionAt = 0;
  let _lastWarnAt = 0;
  let _lastExtFlagAt = 0;
  let _integrityTimer = 0;
  let _hbSeq = 1;

  // Baseline tracking for movement, resources & run modifiers.
  let _hasLastPos = false;
  let _lastPosX = 0;
  let _lastPosY = 0;
  let _lastPosZ = 0;
  let _lastPosT = 0;
  let _lastInBmt = false;
  let _lastHealth = 100;
  let _lastBattery = 100;
  let _allowHpGain = 0;
  let _allowBatGain = 0;
  let _allowJumpUntil = 0;
  let _runModBaseline = null;

  // Host/admin-authorized effects granted via genuine admin_fx or verified local admin actions.
  let _hostAuthGod = false;
  let _hostAuthSpeedMult = 1;
  let _hostAuthSpeedUntil = 0;
  let _hostAuthAdrenalineUntil = 0;

  // Clock speedhack detector state.
  let _clkStartPerf = _nowPerf();
  let _clkStartDate = _nowDate();
  let _clkBadWindows = 0;

  // Method integrity fingerprints captured on first active play tick.
  let _fnBaselines = null;

  // Host-side per-peer movement trackers for co-op sanity checks.
  const _remoteTrackers = new Map();

  // Rolling violation history for the Admin Panel Anti-Cheat tab (max 120, newest first).
  const MAX_RECENT_VIOLATIONS = 120;
  let _recentViolations = [];
  function pushViolationEntry(entry) {
    _recentViolations.unshift(entry);
    if (_recentViolations.length > MAX_RECENT_VIOLATIONS) {
      _recentViolations.length = MAX_RECENT_VIOLATIONS;
    }
  }

  // Callbacks wired strictly via sealed bridge from main.js.
  let _hooks = {
    onWarn: null,
    onFlag: null,
    onKick: null,
    onHostRemoteFlag: null,
  };

  function snapshotRunMods() {
    const m = LO.activeRunMods;
    if (!m || typeof m !== 'object') {
      _runModBaseline = { infBattery: false, infStamina: false, turboMode: false };
      return;
    }
    _runModBaseline = {
      infBattery: !!m.infBattery,
      infStamina: !!m.infStamina,
      turboMode: !!m.turboMode,
    };
  }

  function captureFnBaselines(player, net) {
    if (_fnBaselines) return;
    const out = [];
    const add = (label, fn) => {
      if (typeof fn === 'function') {
        let src = '';
        try { src = _fnToString.call(fn); } catch (e) { src = ''; }
        out.push({ label, ref: fn, src });
      }
    };
    if (player) {
      add('player.damage', player.damage);
      add('player.reset', player.reset);
      add('player.useBandage', player.useBandage);
      add('player.useBattery', player.useBattery);
    }
    if (net) {
      add('net.sendToHost', net.sendToHost);
      add('net.broadcast', net.broadcast);
    }
    add('Date.now', Date.now);
    add('Math.hypot', Math.hypot);
    add('Math.sqrt', Math.sqrt);
    if (_perf && typeof _perf.now === 'function') {
      add('performance.now', _perf.now);
    }
    if (_bootIsVerifiedRef) {
      add('AdminAuth.isVerified', _bootIsVerifiedRef);
    }
    if (out.length) _fnBaselines = out;
  }

  function hasInfBatteryActive() {
    const base = _runModBaseline ? _runModBaseline.infBattery : !!(LO.activeRunMods && LO.activeRunMods.infBattery);
    return !!(base || (LO.Settings && LO.Settings.isGearEnabled && LO.Settings.isGearEnabled('aegisCore')));
  }

  function hasInfStaminaActive() {
    const base = _runModBaseline ? _runModBaseline.infStamina : !!(LO.activeRunMods && LO.activeRunMods.infStamina);
    return !!(base || (LO.Settings && LO.Settings.isGearEnabled && LO.Settings.isGearEnabled('aegisCore')));
  }

  function getCaps() {
    if (typeof LO.getItemCaps === 'function') {
      try {
        const c = LO.getItemCaps();
        if (c && typeof c === 'object') return c;
      } catch (e) {}
    }
    const bonus = (LO.Settings && LO.Settings.isGearEnabled && LO.Settings.isGearEnabled('tacticalPouch')) ? 1 : 0;
    return { batteries: 2 + bonus, bandages: 2 + bonus, flares: 2 + bonus, rocks: 3 + bonus };
  }

  function getAllowedSpeedMult(player, now) {
    let mult = 1;
    const turbo = _runModBaseline ? _runModBaseline.turboMode : !!(LO.activeRunMods && LO.activeRunMods.turboMode);
    if (turbo) mult *= 1.35;
    if (player && player._gearAegisCore) mult *= 1.40;
    if (_hostAuthSpeedMult > 1) {
      if (_hostAuthSpeedUntil === 0 || now <= _hostAuthSpeedUntil) {
        mult *= Math.min(8, _hostAuthSpeedMult);
      }
    }
    return mult;
  }

  function revertPos(player) {
    if (!player || !_hasLastPos || !player.pos) return;
    player.pos.set(_lastPosX, _lastPosY, _lastPosZ);
    if (player.vel && player.vel.set) player.vel.set(0, 0, 0);
  }

  function recordViolation(code, detail, weight, player, opts) {
    if (isAdminExempt()) return;
    const now = _nowDate();
    const o = opts || {};
    const source = o.source || 'EXTERNAL';
    _heat = Math.min(12, _heat + Math.max(0.25, weight || 1));

    let step = 1;
    if (_heat >= STEP_KICK_HEAT) step = 4;
    else if (_heat >= STEP_QUARANTINE_HEAT) step = 3;
    else if (_heat >= STEP_WARN_HEAT) step = 2;

    const escalated = step > _lastStep;
    if (escalated) _lastStep = step;

    pushViolationEntry({
      ts: now,
      scope: 'LOCAL',
      target: 'Local Player',
      step,
      code,
      detail: detail || '',
      source,
      heat: Number(_heat.toFixed(2)),
    });

    // Step 1: soft correction (already applied by caller or via opts).
    if (o.revertPos) revertPos(player);

    // Step 2: warning banner (rate-limited).
    if (step === 2 && (escalated || (now - _lastWarnAt) > 3500)) {
      _lastWarnAt = now;
      if (_hooks.onWarn) {
        try { _hooks.onWarn('Integrity check: unusual game state detected. Disable cheats to avoid removal.'); } catch (e) {}
      }
      if (_hooks.onFlag && (escalated || (now - _lastActionAt) > 2000)) {
        _lastActionAt = now;
        try { _hooks.onFlag({ step: 2, code, detail, source }); } catch (e) {}
      }
    }

    // Step 3: quarantine & debuff (5s sprint lock + clear unauthorized boosts).
    if (step === 3 && (escalated || (now - _lastActionAt) > 2000)) {
      _lastActionAt = now;
      _quarantineUntil = now + 5000;
      if (player) {
        player.exhausted = true;
        player.stamina = Math.min(player.stamina || 0, 10);
        player.windedTimer = Math.max(player.windedTimer || 0, 4.0);
        if (player.vel && player.vel.set) player.vel.set(0, 0, 0);
        revertPos(player);
      }
      if (_hooks.onWarn) {
        try { _hooks.onWarn('Anti-cheat penalty active: state reset. Continued tampering will kick you.'); } catch (e) {}
      }
      if (_hooks.onFlag) {
        try { _hooks.onFlag({ step: 3, code, detail, source }); } catch (e) {}
      }
    }

    // Step 4: remove from match / invalidate solo run.
    if (step >= 4) {
      const reason = `Removed by anti-cheat (${code}).`;
      if (_hooks.onFlag) {
        try { _hooks.onFlag({ step: 4, code, detail, source }); } catch (e) {}
      }
      resetSession();
      if (_hooks.onKick) {
        try { _hooks.onKick(reason, code, detail, source); } catch (e) {}
      }
    }
  }

  // Flag attempts from outside/untrusted code (console, injected scripts, spoofed API calls).
  function flagExternalAttempt(code, detail, weight, player) {
    if (isAdminExempt()) return;
    const now = _nowDate();
    if ((now - _lastExtFlagAt) < 400 && code === 'EXTERNAL_API_CALL') return;
    _lastExtFlagAt = now;
    recordViolation(code, detail, weight || 2.6, player || null, { source: 'EXTERNAL' });
  }

  // Layer 1a: Unauthorized local LO.admin flag injection.
  function checkAdminFlags(player) {
    const adm = LO.admin;
    if (!adm || typeof adm !== 'object') return;
    const tampered = [];
    const boolFlags = [
      'god', 'noclip', 'infStamina', 'infBattery', 'freezeAllEntities',
      'invisible', 'zeroNoise', 'noFallDamage', 'superJump', 'fullbright',
    ];
    for (let i = 0; i < boolFlags.length; i++) {
      const k = boolFlags[i];
      if (adm[k]) {
        tampered.push('admin.' + k);
        try { adm[k] = false; } catch (e) {}
      }
    }
    if (typeof adm.speedMult === 'number' && adm.speedMult !== 1) {
      tampered.push('admin.speedMult=' + adm.speedMult);
      try { adm.speedMult = 1; } catch (e) {}
    }
    if (typeof adm.timeScale === 'number' && adm.timeScale !== 1) {
      tampered.push('admin.timeScale=' + adm.timeScale);
      try { adm.timeScale = 1; } catch (e) {}
    }
    if (tampered.length) {
      recordViolation('ADMIN_FLAG_TAMPER', tampered.join(', '), 2.6, player, { revertPos: true, source: 'EXTERNAL' });
    }
  }

  // Layer 1b: Spoofed LO.AdminAuth / LO.isTesting tampering without real server-verified session.
  function checkAdminAuthTamper(player) {
    let tampered = '';
    if (LO.AdminAuth !== _adminAuthObj && _adminAuthObj) {
      tampered = 'Replaced LO.AdminAuth';
    } else if (_adminAuthObj && _bootIsVerifiedRef && _adminAuthObj.isVerified !== _bootIsVerifiedRef) {
      tampered = 'Patched LO.AdminAuth.isVerified';
    } else if (!_verifiedAdminSession && (_bootIsVerified() || LO.isTesting)) {
      tampered = _bootIsVerified() ? 'Unverified AdminAuth.set call' : 'Forced LO.isTesting=true';
      try { if (_bootClearAdminAuth) _bootClearAdminAuth(); } catch (e) {}
      try { LO.isTesting = false; } catch (e) {}
      if (typeof document !== 'undefined' && document.body) {
        try { document.body.classList.remove('testing-build'); } catch (e) {}
      }
    }
    if (tampered) {
      recordViolation('SPOOFED_ADMIN_AUTH', tampered, 3.0, player, { source: 'EXTERNAL' });
    }
  }

  // Layer 1c: Mid-run mutation of LO.activeRunMods flags compared to run-start snapshot.
  function checkRunModsTamper(player) {
    if (!_runModBaseline) {
      snapshotRunMods();
      return;
    }
    const m = LO.activeRunMods;
    if (!m || typeof m !== 'object') return;
    const tampered = [];
    if (!!m.infBattery && !_runModBaseline.infBattery) {
      m.infBattery = false;
      tampered.push('infBattery');
    }
    if (!!m.infStamina && !_runModBaseline.infStamina) {
      m.infStamina = false;
      tampered.push('infStamina');
    }
    if (!!m.turboMode && !_runModBaseline.turboMode) {
      m.turboMode = false;
      tampered.push('turboMode');
    }
    if (tampered.length) {
      recordViolation('MOD_FLAG_TAMPER', tampered.join(', '), 2.6, player, { source: 'EXTERNAL' });
    }
  }

  // Layer 2: Clock/speedhack drift check (performance.now vs Date.now).
  function checkClockDrift(player, nowDate) {
    if (typeof document !== 'undefined' && document.hidden) {
      _clkStartPerf = _nowPerf();
      _clkStartDate = nowDate;
      _clkBadWindows = 0;
      return;
    }
    const nowPerf = _nowPerf();
    const dPerf = nowPerf - _clkStartPerf;
    const dDate = nowDate - _clkStartDate;
    if (dDate < 2000 && dPerf < 2000) return;
    _clkStartPerf = nowPerf;
    _clkStartDate = nowDate;
    if (dDate < 1200 || dPerf < 600 || dDate > 15000 || dPerf > 15000) {
      _clkBadWindows = 0;
      return;
    }
    const ratio = dPerf / dDate;
    if (ratio > 1.55 || ratio < 0.42) {
      _clkBadWindows++;
      if (_clkBadWindows >= 2) {
        _clkBadWindows = 0;
        recordViolation('CLOCK_SPEEDHACK', `Clock ratio ${ratio.toFixed(2)}x`, 2.4, player, { source: 'EXTERNAL' });
      }
    } else {
      _clkBadWindows = Math.max(0, _clkBadWindows - 1);
    }
  }

  // Layer 3: Critical function/prototype tampering check.
  function checkFunctionIntegrity(player, net) {
    if (!_fnBaselines) return;
    for (let i = 0; i < _fnBaselines.length; i++) {
      const b = _fnBaselines[i];
      let cur = null;
      if (b.label === 'player.damage' && player) cur = player.damage;
      else if (b.label === 'player.reset' && player) cur = player.reset;
      else if (b.label === 'player.useBandage' && player) cur = player.useBandage;
      else if (b.label === 'player.useBattery' && player) cur = player.useBattery;
      else if (b.label === 'net.sendToHost' && net) cur = net.sendToHost;
      else if (b.label === 'net.broadcast' && net) cur = net.broadcast;
      else if (b.label === 'Date.now') cur = Date.now;
      else if (b.label === 'Math.hypot') cur = Math.hypot;
      else if (b.label === 'Math.sqrt') cur = Math.sqrt;
      else if (b.label === 'performance.now' && _perf) cur = _perf.now;
      else if (b.label === 'AdminAuth.isVerified' && _adminAuthObj) cur = _adminAuthObj.isVerified;
      if (!cur) continue;
      if (cur !== b.ref) {
        recordViolation('FUNC_TAMPER', `Patched ${b.label}`, 3.2, player, { source: 'EXTERNAL' });
        return;
      }
      if (b.src && typeof cur === 'function') {
        try {
          if (_fnToString.call(cur) !== b.src) {
            recordViolation('FUNC_TAMPER', `Modified ${b.label}`, 3.2, player, { source: 'EXTERNAL' });
            return;
          }
        } catch (e) {}
      }
    }
  }

  // Layer 4: Resource, stat, inventory & host-authorized flag guard.
  function checkResources(player, now) {
    if (!player) return;

    // Unauthorized player.adminGod (only approved if host/admin granted it).
    if (player.adminGod && !_hostAuthGod) {
      player.adminGod = false;
      recordViolation('GOD_FLAG_TAMPER', 'Unauthorized player.adminGod', 2.6, player, { source: 'EXTERNAL' });
    }

    // Unauthorized player.adminSpeedMult (only approved within host/admin grant).
    if (typeof player.adminSpeedMult === 'number' && _isFinite(player.adminSpeedMult)) {
      const authActive = (_hostAuthSpeedUntil === 0 || now <= _hostAuthSpeedUntil + 1500);
      const maxAllowed = authActive ? Math.max(1, _hostAuthSpeedMult) : 1;
      if (player.adminSpeedMult > maxAllowed + 0.08) {
        player.adminSpeedMult = maxAllowed;
        recordViolation('SPEED_MULT_TAMPER', 'Unauthorized adminSpeedMult', 2.4, player, { source: 'EXTERNAL' });
      }
    } else if (player.adminSpeedMult !== undefined) {
      player.adminSpeedMult = 1;
    }

    // Health range & impossible upward spikes
    if (typeof player.health === 'number' && _isFinite(player.health)) {
      if (player.health > 100.5) {
        player.health = 100;
        recordViolation('HP_OVERFLOW', 'Health exceeded 100', 2.1, player, { source: 'EXTERNAL' });
      } else if (player.health < -0.5) {
        player.health = 0;
      } else {
        const gain = player.health - _lastHealth;
        const aegisBudget = player._gearAegisCore ? 12.0 : 0;
        const allowed = _allowHpGain + aegisBudget + 2.5;
        if (gain > allowed && player.alive !== false && now > _graceUntil) {
          player.health = Math.max(0, Math.min(100, _lastHealth + _allowHpGain));
          recordViolation('HP_SPIKE', `Unauthorized +${Math.round(gain)} HP`, 2.2, player, { source: 'EXTERNAL' });
        }
      }
      _lastHealth = Math.max(0, Math.min(100, player.health));
    } else {
      player.health = _lastHealth;
      recordViolation('HP_NAN', 'Invalid health value', 2.4, player, { source: 'EXTERNAL' });
    }

    // Battery range & impossible upward spikes
    if (typeof player.battery === 'number' && _isFinite(player.battery)) {
      if (player.battery > 100.5) {
        player.battery = 100;
        recordViolation('BAT_OVERFLOW', 'Battery exceeded 100', 1.8, player, { source: 'EXTERNAL' });
      } else if (player.battery < 0) {
        player.battery = 0;
      } else if (!hasInfBatteryActive()) {
        const bGain = player.battery - _lastBattery;
        if (bGain > (_allowBatGain + 3.0) && now > _graceUntil) {
          player.battery = Math.max(0, Math.min(100, _lastBattery + _allowBatGain));
          recordViolation('BAT_SPIKE', `Unauthorized +${Math.round(bGain)}% battery`, 1.9, player, { source: 'EXTERNAL' });
        }
      }
      _lastBattery = Math.max(0, Math.min(100, player.battery));
    } else {
      player.battery = _lastBattery;
    }

    // Stamina cap
    const maxStam = (typeof player.maxStamina === 'number' && _isFinite(player.maxStamina)) ? Math.min(100, Math.max(50, player.maxStamina)) : 100;
    if (typeof player.maxStamina === 'number' && player.maxStamina > 101) {
      player.maxStamina = 100;
      recordViolation('STAMINA_MAX_TAMPER', 'maxStamina > 100', 2.0, player, { source: 'EXTERNAL' });
    }
    if (typeof player.stamina === 'number' && _isFinite(player.stamina)) {
      if (player.stamina > maxStam + 1.5) {
        player.stamina = maxStam;
        recordViolation('STAMINA_OVERFLOW', 'Stamina exceeded cap', 1.8, player, { source: 'EXTERNAL' });
      }
    } else {
      player.stamina = maxStam;
    }

    // Inventory caps
    const caps = getCaps();
    const checks = [
      ['rocks', caps.rocks],
      ['batteries', caps.batteries],
      ['bandages', caps.bandages],
      ['flares', caps.flares],
    ];
    for (let i = 0; i < checks.length; i++) {
      const [key, maxVal] = checks[i];
      const v = player[key];
      if (typeof v === 'number' && v > maxVal) {
        player[key] = maxVal;
        recordViolation('ITEM_CAP_TAMPER', `${key}=${v} > ${maxVal}`, 2.1, player, { source: 'EXTERNAL' });
      } else if (typeof v !== 'number' || !_isFinite(v) || v < 0) {
        player[key] = 0;
      }
    }

    // Quarantine enforcement keeps speed/sprint locked during Step 3 penalty.
    if (now < _quarantineUntil && !hasInfStaminaActive()) {
      player.exhausted = true;
      player.stamina = Math.min(player.stamina || 0, 8);
    }

    // Decay one-shot resource budgets slowly each frame.
    _allowHpGain = Math.max(0, _allowHpGain - 0.5);
    _allowBatGain = Math.max(0, _allowBatGain - 0.5);
  }

  // Layer 5: Movement speed, teleport, flight & bounds guard.
  function checkMovement(player, now) {
    if (!player || !player.pos) return;
    const x = player.pos.x, y = player.pos.y, z = player.pos.z;
    if (!_isFinite(x) || !_isFinite(y) || !_isFinite(z)) {
      revertPos(player);
      recordViolation('POS_NAN', 'Non-finite player coordinates', 2.8, player, { revertPos: true, source: 'EXTERNAL' });
      return;
    }
    if (Math.abs(x) > MAX_WORLD_COORD || Math.abs(z) > MAX_WORLD_COORD || y > MAX_WORLD_Y || y < MIN_WORLD_Y) {
      revertPos(player);
      recordViolation('OUT_OF_BOUNDS', `Coords (${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)})`, 2.2, player, { revertPos: true, source: 'EXTERNAL' });
      return;
    }

    const skipMoveCheck = now < _graceUntil || now < _allowJumpUntil ||
      !!player.onZipline || !!player.onLadder || !!player.hidden || !!player.hideAnim ||
      player.alive === false;

    if (!_hasLastPos || skipMoveCheck || _lastInBmt !== !!player.inBasement) {
      _hasLastPos = true;
      _lastPosX = x; _lastPosY = y; _lastPosZ = z;
      _lastPosT = now;
      _lastInBmt = !!player.inBasement;
      return;
    }

    const dtSec = Math.max(0.016, Math.min(1.5, (now - _lastPosT) / 1000));
    const dx = x - _lastPosX;
    const dz = z - _lastPosZ;
    const hDist = _hypot(dx, dz);
    const mult = getAllowedSpeedMult(player, now);
    const isAdrenaline = (player.adrenaline > 0) || now < _hostAuthAdrenalineUntil;
    // Max legal horizontal speed: sprint 6.9, evac 9.8, adrenaline 13.8 (plus generous jitter/lag buffer).
    const baseMaxSpd = isAdrenaline ? 14.5 : (player.evacSpeedBoost ? 10.6 : 7.8);
    const maxAllowedDist = Math.max(6.5, baseMaxSpd * mult * 1.55 * dtSec + 3.0);

    if (hDist > 22 && dtSec < 0.75) {
      recordViolation('TELEPORT', `Jumped ${hDist.toFixed(1)}m in ${dtSec.toFixed(2)}s`, 2.5, player, { revertPos: true, source: 'EXTERNAL' });
      return;
    }
    if (hDist > maxAllowedDist && hDist > 5.0) {
      recordViolation('SPEEDHACK', `${(hDist / dtSec).toFixed(1)}m/s > max ${(baseMaxSpd * mult).toFixed(1)}m/s`, 1.45, player, { revertPos: true, source: 'EXTERNAL' });
      return;
    }

    _lastPosX = x; _lastPosY = y; _lastPosZ = z;
    _lastPosT = now;
    _lastInBmt = !!player.inBasement;
  }

  // ---- Sealed internal helper implementations (never exposed raw on window.LO.AntiCheat) ----
  function _syncBaseline(player) {
    snapshotRunMods();
    if (!player) return;
    _hasLastPos = !!(player.pos && _isFinite(player.pos.x));
    if (_hasLastPos) {
      _lastPosX = player.pos.x;
      _lastPosY = player.pos.y;
      _lastPosZ = player.pos.z;
      _lastPosT = _nowDate();
      _lastInBmt = !!player.inBasement;
    }
    _lastHealth = (typeof player.health === 'number' && _isFinite(player.health)) ? Math.max(0, Math.min(100, player.health)) : 100;
    _lastBattery = (typeof player.battery === 'number' && _isFinite(player.battery)) ? Math.max(0, Math.min(100, player.battery)) : 100;
    _allowHpGain = 0;
    _allowBatGain = 0;
  }

  function _grantGrace(ms) {
    const until = _nowDate() + Math.max(500, Math.min(15000, Number(ms) || 2500));
    if (until > _graceUntil) _graceUntil = until;
    _allowJumpUntil = Math.max(_allowJumpUntil, until);
    _hasLastPos = false;
  }

  function _allowHealthGain(amount) {
    _allowHpGain += Math.max(0, Number(amount) || 0);
  }

  function _allowBatteryGain(amount) {
    _allowBatGain += Math.max(0, Number(amount) || 0);
  }

  function _setHostAuthorized(key, value, durationSec) {
    const now = _nowDate();
    if (key === 'god') {
      _hostAuthGod = !!value;
    } else if (key === 'speed') {
      const m = Math.max(0.05, Math.min(8, Number(value) || 1));
      _hostAuthSpeedMult = m;
      const dur = Number(durationSec) || 0;
      _hostAuthSpeedUntil = (m > 1 && dur > 0) ? (now + dur * 1000 + 2000) : (m > 1 ? 0 : now);
    } else if (key === 'adrenaline') {
      const dur = Math.max(0, Number(durationSec) || 0);
      _hostAuthAdrenalineUntil = dur > 0 ? (now + dur * 1000 + 2500) : 0;
    }
  }

  // Explicitly approve a legitimate host/admin-originated effect (always trusted, never penalized).
  function _approveAdminAction(kind, meta, player) {
    const now = _nowDate();
    const m = (meta && typeof meta === 'object') ? meta : {};
    if (kind === 'heal') {
      _quarantineUntil = 0;
      _allowHealthGain(100);
      _setHostAuthorized('speed', 1, 0);
      _grantGrace(1500);
      _lastHealth = 100;
    } else if (kind === 'revive') {
      _quarantineUntil = 0;
      _allowHealthGain(100);
      _setHostAuthorized('god', false);
      _setHostAuthorized('speed', 1, 0);
      _grantGrace(2500);
      _lastHealth = 100;
    } else if (kind === 'player_revived') {
      const hpVal = (typeof m.health === 'number' && _isFinite(m.health)) ? m.health : 100;
      _allowHealthGain(hpVal + 2);
      _lastHealth = Math.max(0, Math.min(100, hpVal));
    } else if (kind === 'teleport') {
      _grantGrace(2000);
      _hasLastPos = false;
    } else if (kind === 'eject_hide') {
      _grantGrace(1200);
    } else if (kind === 'set_speed') {
      const mult = Math.max(0.05, Math.min(8, Number(m.mult) || 1));
      const dur = Math.max(0, Number(m.duration) || 0);
      _setHostAuthorized('speed', mult, dur);
      if (mult > 1) _quarantineUntil = 0;
    } else if (kind === 'god_grant') {
      _setHostAuthorized('god', !!m.enabled);
    } else if (kind === 'adrenaline_boost') {
      const dur = Math.max(2, Number(m.duration) || 10);
      _quarantineUntil = 0;
      _setHostAuthorized('adrenaline', true, dur);
      _grantGrace(1000);
    } else if (kind === 'set_hp_one') {
      _allowHpGain = 0;
      _lastHealth = 1;
    } else if (kind === 'strip_gear') {
      _allowBatGain = 0;
      _lastBattery = 0;
    } else if (kind === 'cut_lights') {
      _allowBatGain = 0;
      _lastBattery = m.drainFull ? 0 : Math.min(_lastBattery, 15);
    } else if (kind === 'dmg') {
      if (player && typeof player.health === 'number' && _isFinite(player.health)) {
        _lastHealth = Math.max(0, Math.min(100, player.health));
      }
    } else if (kind === 'freeze' || kind === 'root_pin' || kind === 'drain_stamina' || kind === 'invert_controls' || kind === 'blind') {
      // Admin-imposed debuffs are always approved.
      if (player && kind === 'freeze') _hasLastPos = false;
    }
    return now;
  }

  function resetSession() {
    _heat = 0;
    _lastStep = 0;
    _quarantineUntil = 0;
    _hasLastPos = false;
    _allowHpGain = 0;
    _allowBatGain = 0;
    _hostAuthGod = false;
    _hostAuthSpeedMult = 1;
    _hostAuthSpeedUntil = 0;
    _hostAuthAdrenalineUntil = 0;
    _runModBaseline = null;
    _clkStartPerf = _nowPerf();
    _clkStartDate = _nowDate();
    _clkBadWindows = 0;
    _remoteTrackers.clear();
  }

  // Host-side sanity check for incoming client compact position packets (t: 'p').
  function checkRemotePacket(peerId, st, prev, nowTs, opts) {
    if (!peerId || !st || (opts && opts.skip)) return { ok: true };
    const now = nowTs || _nowDate();
    const x = Number(st.x), y = Number(st.y), z = Number(st.z);
    if (!_isFinite(x) || !_isFinite(y) || !_isFinite(z) ||
        Math.abs(x) > MAX_WORLD_COORD || Math.abs(z) > MAX_WORLD_COORD || y > MAX_WORLD_Y || y < MIN_WORLD_Y) {
      return _flagRemote(peerId, 'REMOTE_OOB', `Coords (${x}, ${y}, ${z})`, 2.5, now);
    }

    let tr = _remoteTrackers.get(peerId);
    if (!tr) {
      tr = { x, y, z, t: now, heat: 0, lastFlagAt: 0 };
      _remoteTrackers.set(peerId, tr);
      return { ok: true };
    }
    const dtSec = (now - tr.t) / 1000;
    if (dtSec > 0) tr.heat = Math.max(0, tr.heat - dtSec * 0.08);
    if (dtSec < 0.08 || st.alive === false || st.hidden || st.onZipline || (opts && opts.grace)) {
      tr.x = x; tr.y = y; tr.z = z; tr.t = now;
      return { ok: true };
    }
    if (dtSec <= 2.2) {
      const hDist = _hypot(x - tr.x, z - tr.z);
      const speedMult = (opts && typeof opts.speedMult === 'number') ? Math.max(1, opts.speedMult) : 1;
      const adrenalineBoost = (opts && opts.adrenalineGrace) ? 1.35 : 1;
      // Generous upper bound accounting for adrenaline (13.8), aegisCore (1.4x), turbo (1.35x) & jitter.
      const maxSpd = 26.5 * speedMult * adrenalineBoost;
      const maxDist = maxSpd * dtSec + 8.5;
      if (hDist > 38 && dtSec < 0.9) {
        tr.t = now;
        return _flagRemote(peerId, 'REMOTE_TELEPORT', `${hDist.toFixed(1)}m in ${dtSec.toFixed(2)}s`, 2.4, now, tr);
      }
      if (hDist > maxDist && hDist > 12) {
        tr.t = now;
        return _flagRemote(peerId, 'REMOTE_SPEEDHACK', `${(hDist / dtSec).toFixed(1)}m/s`, 1.4, now, tr);
      }
    }
    tr.x = x; tr.y = y; tr.z = z; tr.t = now;
    return { ok: true };
  }

  function _flagRemote(peerId, code, detail, weight, now, tr) {
    if (!tr) {
      tr = _remoteTrackers.get(peerId) || { x: 0, y: 0, z: 0, t: now, heat: 0, lastFlagAt: 0 };
      _remoteTrackers.set(peerId, tr);
    }
    tr.heat = Math.min(12, tr.heat + weight);
    let step = 1;
    if (tr.heat >= STEP_KICK_HEAT) step = 4;
    else if (tr.heat >= STEP_QUARANTINE_HEAT) step = 3;
    else if (tr.heat >= STEP_WARN_HEAT) step = 2;
    if (step >= 2 && (now - tr.lastFlagAt) > 2500 && _hooks.onHostRemoteFlag) {
      tr.lastFlagAt = now;
      try { _hooks.onHostRemoteFlag({ peerId, step, code, detail, heat: tr.heat, source: 'REMOTE_CLIENT' }); } catch (e) {}
    }
    pushViolationEntry({
      ts: now,
      scope: 'REMOTE',
      target: peerId,
      peerId,
      step,
      code,
      detail: detail || '',
      source: 'REMOTE_CLIENT',
      heat: Number(tr.heat.toFixed(2)),
    });
    return { ok: step < 4, step, code, detail, source: 'REMOTE_CLIENT' };
  }

  function clearRemotePeer(peerId) {
    _remoteTrackers.delete(peerId);
  }

  function tick(ctx) {
    const token = (_hbSeq = (_hbSeq + 1) & 0x7fffffff);
    if (isAdminExempt()) return token;
    // Always verify auth tampering even outside active gameplay if someone tries to spoof LO.isTesting / AdminAuth.
    checkAdminAuthTamper(ctx && ctx.player);
    if (!ctx || ctx.state !== 'play' || !ctx.player) return token;

    const player = ctx.player;
    const net = ctx.net || LO.Net;
    const dt = Math.max(0.001, Math.min(0.25, Number(ctx.dt) || 0.016));
    const now = _nowDate();

    captureFnBaselines(player, net);

    if (_heat > 0) _heat = Math.max(0, _heat - HEAT_DECAY_PER_SEC * dt);

    // Layer 1 & 2 run every tick (cheap).
    checkAdminFlags(player);
    checkRunModsTamper(player);
    checkMovement(player, now);
    checkResources(player, now);

    // Layer 3 & clock drift run roughly every 0.8s.
    _integrityTimer += dt;
    if (_integrityTimer >= 0.8) {
      _integrityTimer = 0;
      checkClockDrift(player, now);
      checkFunctionIntegrity(player, net);
    }

    return token;
  }

  function _getSnapshot() {
    const now = _nowDate();
    const remotes = [];
    _remoteTrackers.forEach((tr, peerId) => {
      if (!tr) return;
      let step = 1;
      if (tr.heat >= STEP_KICK_HEAT) step = 4;
      else if (tr.heat >= STEP_QUARANTINE_HEAT) step = 3;
      else if (tr.heat >= STEP_WARN_HEAT) step = 2;
      else if (tr.heat < 0.05) step = 0;
      remotes.push({
        peerId,
        heat: Number(tr.heat.toFixed(2)),
        step,
        lastFlagAt: tr.lastFlagAt || 0,
      });
    });
    return {
      exempt: isAdminExempt(),
      heat: Number(_heat.toFixed(2)),
      lastStep: _lastStep,
      thresholds: {
        warn: STEP_WARN_HEAT,
        quarantine: STEP_QUARANTINE_HEAT,
        kick: STEP_KICK_HEAT,
      },
      quarantineRemainingMs: Math.max(0, _quarantineUntil - now),
      graceRemainingMs: Math.max(0, _graceUntil - now),
      hostAuth: {
        god: _hostAuthGod,
        speedMult: _hostAuthSpeedMult,
        speedRemainingMs: _hostAuthSpeedUntil === 0
          ? (_hostAuthSpeedMult > 1 ? -1 : 0)
          : Math.max(0, _hostAuthSpeedUntil - now),
        adrenalineRemainingMs: Math.max(0, _hostAuthAdrenalineUntil - now),
      },
      remoteTrackers: remotes,
      recent: _recentViolations.slice(),
    };
  }

  function _clearHistory() {
    _recentViolations.length = 0;
  }

  // Sealed bridge object returned ONLY once to main.js during synchronous startup.
  const bridge = _objFreeze({
    init(hooks) {
      if (hooks && typeof hooks === 'object') {
        _hooks = Object.assign({}, _hooks, hooks);
      }
    },
    reset: resetSession,
    syncBaseline: _syncBaseline,
    grantGrace: _grantGrace,
    allowHealthGain: _allowHealthGain,
    allowBatteryGain: _allowBatteryGain,
    setHostAuthorized: _setHostAuthorized,
    approveAdminAction: _approveAdminAction,
    grantAdminSession,
    revokeAdminSession,
    flagExternalAttempt,
    checkRemotePacket,
    clearRemotePeer,
    getSnapshot: _getSnapshot,
    clearHistory: _clearHistory,
    playerApi: _objFreeze({
      allowHealthGain: _allowHealthGain,
      allowBatteryGain: _allowBatteryGain,
    }),
    netApi: _objFreeze({
      checkRemotePacket,
      clearRemotePeer,
      revokeAdminSession,
      flagExternalAttempt,
    }),
  });

  // Public API on LO.AntiCheat: read-only / guarded against external/untrusted whitelist calls.
  function rejectExternal(name) {
    if (isAdminExempt()) return;
    flagExternalAttempt('EXTERNAL_API_CALL', `Blocked external call: AntiCheat.${name}()`, 2.8, null);
  }

  const api = _objFreeze({
    isExempt: isAdminExempt,
    claimBridge() {
      if (_bridgeClaimed) {
        rejectExternal('claimBridge');
        return null;
      }
      _bridgeClaimed = true;
      return bridge;
    },
    init() { rejectExternal('init'); },
    tick,
    reset() { rejectExternal('reset'); },
    syncBaseline() { rejectExternal('syncBaseline'); },
    grantGrace() { rejectExternal('grantGrace'); },
    allowHealthGain() { rejectExternal('allowHealthGain'); },
    allowBatteryGain() { rejectExternal('allowBatteryGain'); },
    setHostAuthorized() { rejectExternal('setHostAuthorized'); },
    checkRemotePacket() { rejectExternal('checkRemotePacket'); return { ok: true }; },
    clearRemotePeer() { rejectExternal('clearRemotePeer'); },
    getHeat() { return _heat; },
  });

  try {
    _defProp(LO, 'AntiCheat', {
      value: api,
      writable: false,
      configurable: false,
      enumerable: false,
    });
  } catch (e) {
    LO.AntiCheat = api;
  }
})();
