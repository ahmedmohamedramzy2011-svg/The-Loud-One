// ============================================================
//  THE LOUD ONE — game flow, menus, HUD and main loop
// ============================================================
(function () {
  function enforceNonTestingRoute() {
    if (
      typeof window !== 'undefined' &&
      window.location &&
      typeof window.location.pathname === 'string'
    ) {
      const p = window.location.pathname.toLowerCase();
      if (p.startsWith('/testing')) {
        try { if (typeof sessionStorage !== 'undefined') sessionStorage.clear(); } catch (e) {}
        try { if (typeof document !== 'undefined' && document.body) document.body.innerHTML = ''; } catch (e) {}
        try { window.location.replace('/'); } catch (e) {}
        return true;
      }
      if (p === '/404' || p.startsWith('/404/')) {
        try { window.location.replace('/'); } catch (e) {}
        return true;
      }
    }
    return false;
  }
  if (typeof setInterval === 'function') {
    setInterval(enforceNonTestingRoute, 3000);
  }
  if (enforceNonTestingRoute()) return;

  const S = LO.settings;
  const A = LO.audio;
  const Net = LO.Net;
  const _acBridge = (LO.AntiCheat && typeof LO.AntiCheat.claimBridge === 'function')
    ? LO.AntiCheat.claimBridge()
    : null;
  let _trustedAdminFxFn = null;
  if (_acBridge) {
    if (LO.Player && typeof LO.Player.bindAntiCheat === 'function') {
      LO.Player.bindAntiCheat(_acBridge.playerApi);
    }
    if (Net && typeof Net.bindAntiCheat === 'function') {
      Net.bindAntiCheat(_acBridge.netApi, (msg, source) => {
        if (typeof _trustedAdminFxFn === 'function') _trustedAdminFxFn(msg, source);
      });
    }
  }
  const $ = id => document.getElementById(id);
  const EVIDENCE_NEEDED = 5;

  let sneaky = null, fastone = null, hazards = null;
  let renderer, scene, camera, world, siren, player, moths, deathRoom, deathShown = false, deathTimer = null, titleSpot = null;
  let state = 'gate';          // gate | title | opening | play | paused | dying | dead | spectate | ending | credits
  let cutscene = null, cutCtx = null;
  let menuReturn = 'title';    // which screen an options panel goes back to
  let worldDirty = false;
  let pendingCapture = null;
  let shakeAmt = 0;
  let clock = new THREE.Clock();
  let gameTime = 0;
  let evidenceCount = 0;
  let endingQueued = false;
  let parkedCar = null;
  let nvgCrateObj = null;
  let _nvgFlareTex = null;
  let _nvgHemiSaved = null;
  let skipHeld = 0;
  const _cutSkipVotes = new Set();
  let _cutSkipLocalVoted = false;
  let _cutSkipVoteCount = 0;
  let _cutSkipVoteTotal = 0;
  let _lastCutSkipText = '';

  // Co-op runtime state
  const CALLSIGN_KEY = 'lo_callsign';
  const remotePlayers = new Map(); // id -> LO.RemotePlayer
  const remoteRocks = [];
  const _coopPlayers = [];
  const _coopNames = [];
  const _coopMimicTargets = [];
  const _coopMimicTargetPool = [];
  const _entitiesCtx = { endingQueued: false, isCoop: false, coopNames: null, coopTargets: _coopMimicTargets };
  const _rpList = [];
  const _specTarget = new THREE.Vector3();
  let lastWorldSnap = null;
  let coopHudAccum = 0;
  let lastCoopHudHtml = null;
  let lastSpecLabelText = '';
  let netSyncAccum = 0;
  let _lastSentNetX = 0, _lastSentNetY = 0, _lastSentNetZ = 0;
  let _lastSentNetYaw = 0, _lastSentNetFlags = -1, _lastSentNetInit = false;
  let _lastSentPosAt = 0;
  let _lastSentMetaHealth = -1, _lastSentMetaHideIdx = -1, _lastSentMetaDowned = null;
  let _startGameTimer = null;
  let _loadToken = 0;
  let _endingPrepToken = 0;
  let _pendingBeginPlay = false;
  let _compiledWarmOnce = false;
  let _lastTipIdx = -1;
  let _inGameSirenBgUrl = null;
  let _loadingContinueCleanup = null;
  let _loadingContinueTrigger = null;
  let _coopLoadBarrierSeq = 0;
  let _coopLoadBarrierId = 0;
  let _coopLoadBarrierActive = false;
  const _coopLoadedPeers = new Set();
  let _waitingCoopLaunch = false;
  let _pendingCoopLaunch = false;
  let _clientLoadedRetryTimer = null;
  const LOADING_TIPS = [
    // Actual tips
    'Siren Head hunts by sound. Crouch [C], kill your flashlight, and stay off open streets when the air raid sirens roar.',
    'Flashlight beams agitate Moths—only illuminate them long enough to get your bearings or their shriek will pinpoint you.',
    'Hold completely still and cut your light when The Silent One whispers close. Moving seals your fate.',
    'Your camera flash blinds The Tenant inside buildings—keep a photo charge ready before pushing dark hallways.',
    'Once power is restored and 5 evidence photos are logged, climb the Cell Tower—and check roofs for the missing Satellite Dish if it stalls at 50%.',
    'During the 55-second evacuation countdown, ride the Cell Tower zipline toward the woods to reach the Sheriff car in time.',
    'Listen for sniffing in the tall grass. Break line of sight behind buildings fast if The Trailhound locks your scent.',
    // Self-aware jokes
    'Compiling WebGL shaders right now so Siren Head does not lag-teleport directly into your nose at 4 FPS.',
    'Yes, holding W during this loading screen makes your investigator sprint 0% faster. Appreciate the enthusiasm though.',
    'Pre-baking building rubble off-screen so Siren Head smashing a house drops fewer frames than your heartbeat.',
    'Friendly reminder: alt-tabbing right as Siren Head locks onto you is legally classified as a tactical retreat.',
    'Warming up volumetric flashlight cones and fog shaders... and kindly asking 900 pine trees to wait their turn.',
    // Random Hollow Creek BS
    'Town ordinance note: pine trees outside Hollow Creek are under maritime law and cannot testify as witnesses.',
    'Local wildlife advisory: 7 out of 9 Hollow Creek crows work part-time as unpaid surveillance drones.',
    'Fun fact: Siren Head’s sirens are tuned to B-flat, which is a misdemeanor in four neighboring counties.',
    'Sheriff’s memo #44: please stop throwing rocks at streetlights expecting AAA batteries to fall out.',
    'Every Moth in Hollow Creek holds a valid forklift certification. This knowledge will not help you survive.',
    'If you hear faint 1970s radio jazz near the wooden perimeter gates, no you didn’t. Keep moving.'
  ];
  const _rlOrigin = new THREE.Vector3();
  const _rlTarget = new THREE.Vector3();
  let _runPlayStarted = false;
  let coopMenuOpen = false;
  let spectateId = null;
  let spectateFirstPerson = false;
  let spectateFreePos = null;
  let savedLocalVersion = null;
  let coopTeamWiped = false;
  let chatOpen = false;
  let chatFadeTimer = null;
  let voiceUiAccum = 0;
  const _voiceRemotePos = new THREE.Vector3();
  let currentRunSeed = null;
  let currentEvSeed = null;
  let entitiesV285 = null;

  const MOD_KEYS = (LO.MODIFIER_KEYS && LO.MODIFIER_KEYS.length) ? LO.MODIFIER_KEYS : [
    'hardcore', 'foggy', 'infStamina', 'infBattery', 'turboMode',
    'lowGravity', 'ghostSteps', 'pitchBlack', 'bloodMoon', 'glassCannon',
  ];
  const MOD_LABELS = {
    hardcore: 'Hardcore Permadeath',
    foggy: 'Foggy Night',
    infStamina: 'Infinite Stamina',
    infBattery: 'Infinite Battery',
    turboMode: 'Hyper Speed',
    lowGravity: 'Low Gravity',
    ghostSteps: 'Ghost Steps',
    pitchBlack: 'Pitch Black',
    bloodMoon: 'Frenzy Predators',
    glassCannon: 'Double Damage',
  };
  const MOD_DESCS = {
    hardcore: '1-hit kill, no retry or revive',
    foggy: 'thick mist & dimmer moonlight',
    infStamina: 'never tire or pant',
    infBattery: 'flashlight & NVG never drain',
    turboMode: '+35% move speed',
    lowGravity: '×0.48 gravity, higher jump',
    ghostSteps: 'silent footsteps',
    pitchBlack: 'near-total darkness',
    bloodMoon: '+30% enemy speed & +25% hearing',
    glassCannon: '2× damage taken',
  };
  const MOD_PRESETS = {
    sandbox: ['infStamina', 'infBattery', 'turboMode', 'lowGravity', 'ghostSteps'],
    chaos: ['hardcore', 'foggy', 'pitchBlack', 'bloodMoon', 'glassCannon'],
    hardcore: ['hardcore'],
    clear: [],
  };
  function hasAnyModifier(mods) {
    if (LO.hasActiveModifiers) return LO.hasActiveModifiers(mods);
    if (!mods || typeof mods !== 'object') return false;
    return MOD_KEYS.some(k => !!mods[k]);
  }
  function normalizeDiffId(raw) {
    return (LO.Settings && LO.Settings.normalizeDifficulty) ? LO.Settings.normalizeDifficulty(raw) : (['easy', 'normal', 'hard', 'nightmare', 'insanity', 'unfair'].includes(raw) ? raw : 'normal');
  }
  function normalizeModifiers(raw) {
    const r = (raw && typeof raw === 'object') ? raw : {};
    const difficulty = normalizeDiffId(r.difficulty);
    const out = { preset: 'standard', difficulty };
    // Preserve legacy single-preset objects for backward compatibility
    const legacyPreset = r.preset;
    MOD_KEYS.forEach(k => { out[k] = !!r[k]; });
    if (legacyPreset === 'hardcore' && !hasAnyModifier(out)) out.hardcore = true;
    else if (legacyPreset === 'foggy' && !hasAnyModifier(out)) out.foggy = true;
    else if (legacyPreset === 'stamina' && !hasAnyModifier(out)) out.infStamina = true;
    out.preset = hasAnyModifier(out) ? 'custom' : 'standard';
    return out;
  }
  function stripModifiers(mods) {
    const out = { preset: 'standard', difficulty: normalizeDiffId(mods && mods.difficulty) };
    MOD_KEYS.forEach(k => { out[k] = false; });
    return out;
  }

  function formatModifierLabel(mods) {
    const m = normalizeModifiers(mods);
    const active = [];
    if (m.difficulty && m.difficulty !== 'normal') active.push(m.difficulty.toUpperCase());
    MOD_KEYS.forEach(k => { if (m[k]) active.push(MOD_LABELS[k] || k); });
    return active.length ? active.join(' + ') : 'Standard';
  }

  function describeModifiers(mods) {
    const m = normalizeModifiers(mods);
    const active = MOD_KEYS.filter(k => !!m[k]);
    if (!active.length) {
      return 'No modifiers selected yet — toggle any modifier above (or pick a preset).';
    }
    return `Unranked (${active.length} active): ` + active.map(k => `${MOD_LABELS[k]} (${MOD_DESCS[k]})`).join(' · ') + '.';
  }

  let soloModeTab = 'standard';
  let hostModeTab = 'standard';
  let soloModifiers = normalizeModifiers(null);
  let hostModifiers = normalizeModifiers(null);
  function isDiffUnlocked(id) {
    const clean = normalizeDiffId(id);
    return (LO.Settings && LO.Settings.isDifficultyUnlocked) ? LO.Settings.isDifficultyUnlocked(clean) : (clean !== 'insanity' && clean !== 'unfair');
  }
  function getEffectiveSoloModifiers() {
    const out = soloModeTab === 'modifiers' ? normalizeModifiers(soloModifiers) : stripModifiers(soloModifiers);
    if (!isDiffUnlocked(out.difficulty)) out.difficulty = 'normal';
    return out;
  }
  function getEffectiveHostModifiers() {
    const out = hostModeTab === 'modifiers' ? normalizeModifiers(hostModifiers) : stripModifiers(hostModifiers);
    if (!isDiffUnlocked(out.difficulty)) out.difficulty = 'normal';
    return out;
  }
  LO.activeRunMods = normalizeModifiers(null);
  let gateQuietTime = 0;
  let gateRadioActive = false;
  let gateRadioDone = false;
  let waterTowerMorseQueue = [];
  let waterTowerMorseTimer = 0;
  let corkboardStalked = false;

  // Extended v2.9.0 Mission Loop (Satellite Dish -> Generators -> Cell Tower 50s Uplink -> 30s Adrenaline Berserk Evacuation)
  const mission = {
    phase: 'gather', // 'gather' | 'uploading' | 'evacuate'
    gensMask: 0,
    dishTaken: false,
    dishInstalled: false,
    dishHolderId: null,
    uploadProgress: 0,
    uploadDuration: 50,
    uploadStalled: false,
    uploadBeepCd: 0,
    towerNoiseCd: 0,
    shockPulseCd: 0,
    evacTimer: 30,
    evacFrozen: false,
    berserkT: 0,
    ziplineGrace: false,
    ziplineWarnShown: false,
    secretOverride: false,
    basementKeyTaken: false,
    basementKeyHolderId: null,
    basementUnlocked: false,
    stabilizerTaken: false,
    stabilizerInstalled: false,
    stabilizerHolderId: null,
    signalStabilized: false,
    escapedIds: new Set(),
  };
  let _runStormSurvived = false;
  let _ambientCueCd = 22;
  let _lastDeathCtx = null;
  let _warnedLowBat = false;
  let _warnedSilent = false;
  let _dishStallSayAt = -999;
  const _projVec = new THREE.Vector3();
  const _mc = {};
  function projectWorldToScreenUV(pos) {
    if (!pos || !camera) return { nx: 0.5, ny: 0.48 };
    _projVec.set(pos.x || 0, (pos.y || 0) + 1.5, pos.z || 0);
    _projVec.project(camera);
    let sx = _projVec.x, sy = _projVec.y;
    if (_projVec.z > 1) { sx = -sx; sy = -sy; }
    return {
      nx: Math.max(0.08, Math.min(0.92, sx * 0.5 + 0.5)),
      ny: Math.max(0.10, Math.min(0.90, -sy * 0.5 + 0.5)),
    };
  }
  function fireBerserkShockwave(strength, srcPos) {
    const str = Math.max(0.25, Math.min(1.6, Number(strength) || 0.85));
    if (player && state === 'play' && player.alive !== false && player.triggerShockwave) {
      player.triggerShockwave(str, srcPos);
    }
    const uv = projectWorldToScreenUV(srcPos);
    if (LO.TVFX && LO.TVFX.triggerShockwave) LO.TVFX.triggerShockwave(str, uv.nx, uv.ny);
  }
  function clearBerserkChroma() {
    if (LO.TVFX && LO.TVFX.stopBerserkFX) LO.TVFX.stopBerserkFX();
  }
  function updateBerserkVisualFX(dt) {
    if ((state !== 'play' && state !== 'spectate') || coopMenuOpen) {
      clearBerserkChroma();
      return;
    }
    const evacActive = !!(V().extendedMission && mission.phase === 'evacuate');
    const evacFrac = evacActive ? Math.max(0, Math.min(1, 1 - mission.evacTimer / 30)) : 0;
    const evacBase = evacActive ? (0.45 + 0.55 * evacFrac) : 0;
    const refPos = (state === 'spectate' || !player) ? (camera ? camera.position : null) : player.pos;
    const dSir = (siren && siren.pos && refPos) ? Math.hypot(siren.pos.x - refPos.x, siren.pos.z - refPos.z) : 999;
    const sirenProx = (siren && siren.berserk) ? Math.max(0, 1 - dSir / 90) : 0;
    const sw = (player && state === 'play') ? (player.shockwave || 0) : 0;
    const total = Math.min(1.8, evacBase + sirenProx * 0.45 + sw * 0.95);
    if (total <= 0.015) {
      clearBerserkChroma();
      return;
    }
    if (LO.TVFX && LO.TVFX.updateBerserkFX) {
      LO.TVFX.updateBerserkFX(dt, gameTime, evacBase + sirenProx * 0.4, sw);
    }
  }
  function gensCount() {
    const m = mission.gensMask & 7;
    return ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0);
  }
  function getTakenFuelMask() {
    if (!world || !Array.isArray(world.fuelCans)) return 0;
    let m = 0;
    for (let i = 0; i < world.fuelCans.length; i++) {
      if (world.fuelCans[i] && world.fuelCans[i].taken) m |= (1 << i);
    }
    return m;
  }
  function applyFuelMask(mask) {
    if (!world || !Array.isArray(world.fuelCans)) return;
    const m = Number(mask) || 0;
    for (let i = 0; i < world.fuelCans.length; i++) {
      const c = world.fuelCans[i];
      if (!c) continue;
      c.taken = !!(m & (1 << i));
      if (c.mesh) c.mesh.visible = !c.taken;
    }
  }
  function applyGensMask(mask) {
    mission.gensMask = (Number(mask) || 0) & 7;
    if (!world || !Array.isArray(world.generators)) return;
    for (let i = 0; i < world.generators.length; i++) {
      const g = world.generators[i];
      if (!g) continue;
      const on = !!(mission.gensMask & (1 << i));
      if (g.setActive) g.setActive(on);
      else g.active = on;
    }
  }
  function applyDishTaken(taken, holderId) {
    mission.dishTaken = !!taken;
    mission.dishHolderId = mission.dishTaken ? (holderId || mission.dishHolderId || null) : null;
    if (world && world.satelliteDish) {
      world.satelliteDish.taken = !!(mission.dishTaken || mission.dishInstalled);
      if (world.satelliteDish.mesh) world.satelliteDish.mesh.visible = !world.satelliteDish.taken;
    }
    if (player) {
      const myId = (Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host';
      player.hasDish = !!(mission.dishTaken && !mission.dishInstalled && (!mission.dishHolderId || mission.dishHolderId === myId));
    }
  }
  function applyDishInstalled(installed) {
    mission.dishInstalled = !!installed;
    if (mission.dishInstalled) {
      mission.dishTaken = true;
      if (player) player.hasDish = false;
      if (world && world.satelliteDish) {
        world.satelliteDish.taken = true;
        if (world.satelliteDish.mesh) world.satelliteDish.mesh.visible = false;
      }
    }
    if (world && world.cellTower && world.cellTower.setDishInstalled) {
      world.cellTower.setDishInstalled(mission.dishInstalled);
    }
  }
  function recoverDishIfCarrierLost(lostId) {
    if (!mission.dishTaken || mission.dishInstalled || !lostId || mission.dishHolderId !== lostId) return;
    applyDishTaken(false, null);
    const roofTxt = (world && world.satelliteDish && world.satelliteDish.roofLabel) ? ` (${world.satelliteDish.roofLabel})` : '';
    showHint(`Satellite Dish dropped — recovered on rooftop${roofTxt}!`, 4800);
    if (Net && Net.isHost && Net.isHost()) broadcastMissionSync({ dishDropped: true });
  }
  function applyBasementKeyTaken(taken, holderId) {
    mission.basementKeyTaken = !!taken;
    mission.basementKeyHolderId = mission.basementKeyTaken ? (holderId || mission.basementKeyHolderId || null) : null;
    if (world && world.basementKey) {
      world.basementKey.taken = !!mission.basementKeyTaken;
      if (world.basementKey.mesh) world.basementKey.mesh.visible = !world.basementKey.taken;
    }
    if (player) {
      const myId = (Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host';
      player.hasBasementKey = !!(mission.basementKeyTaken && (!mission.basementKeyHolderId || mission.basementKeyHolderId === myId));
    }
  }
  function applyBasementUnlocked(unlocked) {
    mission.basementUnlocked = !!unlocked;
    if (world && world.secretBasement && world.secretBasement.setUnlocked) {
      world.secretBasement.setUnlocked(mission.basementUnlocked);
    }
  }
  function applyStabilizerTaken(taken, holderId) {
    mission.stabilizerTaken = !!taken;
    mission.stabilizerHolderId = mission.stabilizerTaken ? (holderId || mission.stabilizerHolderId || null) : null;
    if (world && world.signalStabilizer) {
      world.signalStabilizer.taken = !!(mission.stabilizerTaken || mission.stabilizerInstalled);
      if (world.signalStabilizer.mesh) world.signalStabilizer.mesh.visible = !world.signalStabilizer.taken;
    }
    if (player) {
      const myId = (Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host';
      player.hasStabilizer = !!(mission.stabilizerTaken && !mission.stabilizerInstalled && (!mission.stabilizerHolderId || mission.stabilizerHolderId === myId));
    }
  }
  function applyStabilizerInstalled(installed) {
    mission.stabilizerInstalled = !!installed;
    if (mission.stabilizerInstalled) {
      mission.stabilizerTaken = true;
      if (player) player.hasStabilizer = false;
      if (world && world.signalStabilizer) {
        world.signalStabilizer.taken = true;
        if (world.signalStabilizer.mesh) world.signalStabilizer.mesh.visible = false;
      }
    }
  }
  let _savedBmtHemi = null;
  let _bmtTransitioning = false;
  let bmtNoteOpen = false;
  let _bmtNoteBound = false;
  function closeBmtNote(relock) {
    if (!bmtNoteOpen) return;
    bmtNoteOpen = false;
    const el = $('bmt-note-overlay');
    if (el) el.classList.remove('open');
    const canResume = state === 'play' && !coopMenuOpen && !chatOpen && !(LO.admin && LO.admin.open);
    if (player && canResume) player.enabled = true;
    if (relock && canResume && !LO.isTouch) lockPointer();
  }
  function openBmtNote(note) {
    if (!note || state !== 'play' || coopMenuOpen || chatOpen || (LO.admin && LO.admin.open)) return;
    const el = $('bmt-note-overlay');
    if (!el) return;
    const kick = $('bmt-note-kicker');
    const title = $('bmt-note-title');
    const body = $('bmt-note-body');
    const foot = $('bmt-note-foot-text');
    if (kick) kick.textContent = note.kicker || 'SUB-LEVEL B1 · SIGNAL LAB';
    if (title) title.textContent = note.title || note.label || 'LAB NOTE';
    if (body) {
      body.innerHTML = '';
      (note.body || []).forEach(line => {
        const p = document.createElement('p');
        p.textContent = line;
        body.appendChild(p);
      });
    }
    if (foot) foot.textContent = note.footer || 'HOLLOW CREEK ACOUSTICS';
    bmtNoteOpen = true;
    if (player) {
      if (player.keys) Object.keys(player.keys).forEach(k => { player.keys[k] = false; });
      player.enabled = false;
      player.noiseRadius = 0;
    }
    el.classList.add('open');
    if (document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    A.click && A.click(true);
  }
  function transitionBasement(entering) {
    if (_bmtTransitioning || !player || !world || !world.secretBasement) return;
    _bmtTransitioning = true;
    const sb = world.secretBasement;
    ui.fadeOut(0.28);
    setTimeout(() => {
      if (entering) {
        player.inBasement = true;
        player.pos.copy(sb.entryPos);
        player.yaw = sb.entryYaw;
        player.pitch = -0.18;
        player.vel.set(0, 0, 0);
        player.onGround = true;
        player.fallPeakY = sb.entryPos.y;
        if (sneaky && sneaky.pause) sneaky.pause();
        A.setTrailhoundSniff && A.setTrailhoundSniff(false);
        A.setMimicPull && A.setMimicPull(false);
        if (world.hemi && _savedBmtHemi === null) {
          _savedBmtHemi = world.hemi.intensity;
          world.hemi.intensity = 0.22;
        }
      } else {
        player.inBasement = false;
        player.pos.copy(sb.doorStandPos);
        player.yaw = sb.doorYaw;
        player.pitch = 0;
        player.vel.set(0, 0, 0);
        player.onGround = true;
        player.fallPeakY = sb.doorStandPos.y;
        if (sneaky) sneaky.lastReal = performance.now();
        if (world.hemi && _savedBmtHemi !== null) {
          world.hemi.intensity = _savedBmtHemi;
          _savedBmtHemi = null;
        }
      }
      ui.fadeIn(0.32);
      setTimeout(() => { _bmtTransitioning = false; }, 180);
    }, 280);
  }
  function isUploadStalledForDish() {
    return !!(mission.phase === 'uploading' && !mission.dishInstalled &&
      (mission.uploadStalled || mission.uploadProgress >= mission.uploadDuration * 0.5 - 0.001));
  }
  function syncTowerState() {
    if (!world || !world.cellTower || !world.cellTower.setTerminalState) return;
    if (!V().extendedMission) { world.cellTower.setTerminalState('locked'); return; }
    if (mission.phase === 'evacuate') world.cellTower.setTerminalState('done');
    else if (mission.phase === 'uploading') world.cellTower.setTerminalState(isUploadStalledForDish() ? 'paused' : 'uploading');
    else if (evidenceCount >= EVIDENCE_NEEDED && gensCount() >= 3) world.cellTower.setTerminalState('ready');
    else world.cellTower.setTerminalState('locked');
  }
  function isEntityLockoutActive() {
    return !!(V().extendedMission && (mission.phase === 'uploading' || mission.phase === 'evacuate'));
  }
  function isPlayerAtopTower(p, ct) {
    if (!p || !ct || !ct.pos || p.alive === false || p.onZipline) return false;
    const minY = (ct.deckY || 14.0) - 1.8;
    if ((p.pos.y || 0) < minY) return false;
    return Math.abs(p.pos.x - ct.pos.x) <= 3.1 && Math.abs(p.pos.z - ct.pos.z) <= 3.1;
  }
  function getTowerPresence() {
    const ct = world && world.cellTower;
    let totalAlive = 0, onTower = 0;
    const isCoop = !!(Net && Net.isCoop && Net.isCoop());
    if (player && player.alive !== false && !player.downed && (state === 'play' || state === 'paused')) {
      totalAlive++;
      if (!ct || isPlayerAtopTower(player, ct)) onTower++;
    }
    if (isCoop && remotePlayers) {
      remotePlayers.forEach(rp => {
        if (!rp || rp.alive === false || rp.downed) return;
        totalAlive++;
        if (!ct || isPlayerAtopTower(rp, ct)) onTower++;
      });
    }
    return { totalAlive, onTower, allAtop: totalAlive > 0 && onTower === totalAlive };
  }
  function allLivingPlayersAtopTower() {
    return getTowerPresence().allAtop;
  }
  function allLivingPlayersEscaped() {
    const escaped = mission.escapedIds || (mission.escapedIds = new Set());
    let totalAlive = 0, escapedAlive = 0;
    const isCoop = !!(Net && Net.isCoop && Net.isCoop());
    const myId = (isCoop && Net.localId) ? Net.localId : 'host';
    if (player && player.alive !== false && !player.downed) {
      totalAlive++;
      if (escaped.has(myId) || state === 'ending' || state === 'credits') escapedAlive++;
    }
    if (isCoop && remotePlayers) {
      remotePlayers.forEach((rp, id) => {
        if (!rp || rp.alive === false || rp.downed) return;
        totalAlive++;
        if (escaped.has(id)) escapedAlive++;
      });
    }
    return totalAlive > 0 && escapedAlive === totalAlive;
  }
  function anyLivingPlayerOnZipline() {
    if (state === 'play' && player && player.alive !== false && player.onZipline) return true;
    if (Net && Net.isCoop && Net.isCoop() && remotePlayers) {
      let riding = false;
      remotePlayers.forEach(rp => { if (rp && rp.alive !== false && rp.onZipline) riding = true; });
      if (riding) return true;
    }
    return false;
  }
  function anyLivingPlayerExists() {
    if (state === 'play' && player && player.alive !== false) return true;
    if (Net && Net.isCoop && Net.isCoop() && remotePlayers) {
      let ok = false;
      remotePlayers.forEach(rp => { if (rp && rp.alive !== false) ok = true; });
      if (ok) return true;
    }
    return false;
  }
  function lockOutNonSirenEntities() {
    LO.entityLockout = true;
    if (fastone) {
      if (fastone.stopChase) fastone.stopChase();
      if (fastone.reset) fastone.reset();
    }
    if (sneaky) {
      if (sneaky.attacking && sneaky.vanish) sneaky.vanish(player, false);
      else if (sneaky.reset) sneaky.reset();
    }
    if (moths) {
      if (moths.moths) {
        for (let mi = 0; mi < moths.moths.length; mi++) {
          moths.moths[mi].lit = 0;
          moths.moths[mi]._stepCd = 0.12;
        }
      }
      if (moths.root) moths.root.visible = false;
    }
    if (A.setMothFlutter) A.setMothFlutter(0);
    if (entitiesV285 && entitiesV285.stopAllChases) entitiesV285.stopAllChases(player);
    if (LO.ambush) {
      LO.ambush.active = null;
      LO.ambush.gapUntil = gameTime + 999;
    }
    if (player) {
      player.silentTime = 0;
      player.silentTick = 0;
      player.exposure = 0;
      player.flickerForce = false;
    }
  }
  function releaseEntityLockout() {
    LO.entityLockout = false;
    if (moths && moths.root) moths.root.visible = true;
    if (LO.ambush && LO.ambush.gapUntil > gameTime + 12) LO.ambush.gapUntil = gameTime + 6;
  }
  function stopMissionAudioAndOverlays() {
    document.body.classList.remove('berserk-evac');
    clearBerserkChroma();
    if (player) {
      player.shockwave = 0;
      if (player.evacAdrenaline) { player.evacAdrenaline = false; player.adrenaline = 0; }
      player.evacSpeedBoost = false;
      player.maxStamina = 100;
      if (player.stamina > 100) player.stamina = 100;
    }
    const up = $('upload-panel');
    if (up) { up.classList.remove('show'); up.classList.remove('stalled'); }
    const eb = $('evac-banner'); if (eb) eb.classList.remove('show');
    if (A.setUploadAlarm) A.setUploadAlarm(false);
    if (A.setEvacAlarm) A.setEvacAlarm(false);
    if (A.setGeneratorHum) A.setGeneratorHum(null);
    if (A.setBasementAmbience) A.setBasementAmbience(false);
    closeBmtNote();
  }
  function resetMissionState() {
    mission.phase = 'gather';
    mission.gensMask = 0;
    mission.dishTaken = false;
    mission.dishInstalled = false;
    mission.dishHolderId = null;
    mission.uploadProgress = 0;
    mission.uploadStalled = false;
    mission.uploadBeepCd = 0;
    mission.towerNoiseCd = 0;
    mission.shockPulseCd = 0;
    mission.evacTimer = 30;
    mission.evacFrozen = false;
    mission.berserkT = 0;
    mission.ziplineGrace = false;
    mission.ziplineWarnShown = false;
    mission.uploadStage = 0;
    mission.evacStage = 0;
    mission.secretOverride = false;
    mission.basementKeyTaken = false;
    mission.basementKeyHolderId = null;
    mission.basementUnlocked = false;
    mission.stabilizerTaken = false;
    mission.stabilizerInstalled = false;
    mission.stabilizerHolderId = null;
    mission.signalStabilized = false;
    if (mission.escapedIds && mission.escapedIds.clear) mission.escapedIds.clear();
    else mission.escapedIds = new Set();
    if (world && world.hemi && _savedBmtHemi !== null) {
      world.hemi.intensity = _savedBmtHemi;
      _savedBmtHemi = null;
    }
    _runStormSurvived = false;
    _ambientCueCd = 22;
    _warnedLowBat = false;
    _warnedSilent = false;
    _dishStallSayAt = -999;
    releaseEntityLockout();
    stopMissionAudioAndOverlays();
    if (player) {
      player.hasDish = false;
      player.hasBasementKey = false;
      player.hasStabilizer = false;
      player.inBasement = false;
    }
    if (world) {
      applyFuelMask(0);
      applyGensMask(0);
      applyDishTaken(false, null);
      applyDishInstalled(false);
      applyBasementKeyTaken(false, null);
      applyBasementUnlocked(false);
      applyStabilizerTaken(false, null);
      applyStabilizerInstalled(false);
      if (world.cellTower && world.cellTower.setTerminalState) world.cellTower.setTerminalState('locked');
      if (world.setEvacCarActive) world.setEvacCarActive(false);
      if (world.setStreetlightBlackout) world.setStreetlightBlackout('normal');
    }
    if (siren && siren.setBerserk) siren.setBerserk(false);
  }
  function broadcastMissionSync(extra) {
    if (!Net || !Net.isHost || !Net.isHost() || !Net.broadcast) return;
    Net.broadcast(Object.assign({
      type: 'mission_sync',
      phase: mission.phase,
      gensMask: mission.gensMask,
      fuelMask: getTakenFuelMask(),
      dishTaken: !!mission.dishTaken,
      dishInstalled: !!mission.dishInstalled,
      dishHolderId: mission.dishHolderId || null,
      uploadProgress: mission.uploadProgress,
      uploadStalled: !!mission.uploadStalled,
      evacTimer: mission.evacTimer,
      evacFrozen: !!mission.evacFrozen,
      ziplineGrace: !!mission.ziplineGrace,
      secretOverride: !!mission.secretOverride,
      basementKeyTaken: !!mission.basementKeyTaken,
      basementKeyHolderId: mission.basementKeyHolderId || null,
      basementUnlocked: !!mission.basementUnlocked,
      stabilizerTaken: !!mission.stabilizerTaken,
      stabilizerInstalled: !!mission.stabilizerInstalled,
      stabilizerHolderId: mission.stabilizerHolderId || null,
      signalStabilized: !!mission.signalStabilized,
    }, extra || {}));
  }
  function abortUploadPhase(fromNet) {
    if (mission.phase !== 'uploading') return;
    mission.phase = 'gather';
    mission.uploadProgress = 0;
    mission.uploadStalled = false;
    mission.ziplineGrace = false;
    mission.ziplineWarnShown = false;
    releaseEntityLockout();
    if (A.setUploadAlarm) A.setUploadAlarm(false);
    if (A.click) A.click(false);
    syncTowerState();
    showHint('UPLINK ABORTED — You left the Cell Tower! Climb back up to restart.', 5200);
    if (A.say) A.say('player', 'Signal dropped! We have to stay on top of the tower!');
    if (!fromNet && Net && Net.isHost && Net.isHost()) broadcastMissionSync({ aborted: true });
    updateMissionUI();
  }
  function pauseUploadForDish(fromNet) {
    if (mission.phase !== 'uploading') return;
    const already = !!mission.uploadStalled;
    mission.uploadStalled = true;
    mission.uploadProgress = Math.min(mission.uploadDuration, mission.uploadDuration * 0.5);
    releaseEntityLockout();
    if (A.setUploadAlarm) A.setUploadAlarm(false);
    if (!already) {
      if (A.click) A.click(false);
      _dishStallSayAt = gameTime || 0;
      A.say && A.say('player', 'The cell tower... it isn\'t uploading anymore? I need a dish to boost the signal.');
    }
    syncTowerState();
    updateMissionUI();
    if (!fromNet && Net && Net.isHost && Net.isHost()) broadcastMissionSync({ uploadPausedDish: true });
  }
  function resumeUploadAfterDishInstall(fromNet) {
    if (mission.phase !== 'uploading') return;
    const wasStalled = !!mission.uploadStalled;
    mission.uploadStalled = false;
    mission.uploadBeepCd = 0;
    mission.towerNoiseCd = 6.0;
    const ctPos = world && world.cellTower ? world.cellTower.pos : null;
    if (A.setUploadAlarm) A.setUploadAlarm(true, ctPos);
    lockOutNonSirenEntities();
    if (siren && siren.stopChase && (!Net || !Net.isClient())) siren.stopChase();
    syncTowerState();
    updateMissionUI();
    if (wasStalled) {
      showHint('UPLINK ACTIVE — STAY ATOP THE TOWER! (Zipline safe in final 10s)', 5500);
      A.say && A.say('player', 'Signal boosted! Stay up here on the tower until the evidence finishes sending!');
    }
    if (!fromNet && Net && Net.isHost && Net.isHost()) broadcastMissionSync({ uploadResumedDish: true });
  }
  function beginUploadPhase(fromNet) {
    if (!V().extendedMission || mission.phase === 'evacuate') return;
    const already = mission.phase === 'uploading';
    mission.phase = 'uploading';
    mission.uploadStalled = false;
    mission.uploadBeepCd = 0;
    mission.towerNoiseCd = 6.0;
    if (!already) {
      mission.ziplineGrace = false;
      mission.ziplineWarnShown = false;
      mission.uploadStage = 0;
    }
    syncTowerState();
    const ctPos = world && world.cellTower ? world.cellTower.pos : null;
    if (A.setUploadAlarm) A.setUploadAlarm(true, ctPos);
    lockOutNonSirenEntities();
    if (!already) {
      // Stop Siren Head chase on start so it converges via acoustic search around tower
      if (siren && siren.stopChase && (!Net || !Net.isClient())) siren.stopChase();
      if (mission.dishInstalled) {
        showHint('UPLINK ACTIVE — STAY ATOP THE TOWER! (Zipline safe in final 10s)', 5500);
        A.say('player', 'Signal boosted! Stay up here on the tower until the evidence finishes sending!');
      } else {
        showHint('UPLINK ACTIVE — STAY ATOP THE TOWER!', 5000);
      }
    }
    if (!fromNet && (!Net || !Net.isClient())) {
      if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
    }
  }
  function beginEvacuatePhase(fromNet) {
    if (!V().extendedMission) return;
    const already = mission.phase === 'evacuate';
    mission.phase = 'evacuate';
    mission.uploadStalled = false;
    mission.uploadProgress = mission.uploadDuration;
    if (!already) { mission.evacTimer = 30; mission.evacStage = 0; }
    if (A.setUploadAlarm) A.setUploadAlarm(false);
    if (A.setEvacAlarm) A.setEvacAlarm(true, mission.evacTimer);
    lockOutNonSirenEntities();
    if (world) {
      if (world.cellTower && world.cellTower.setTerminalState) world.cellTower.setTerminalState('done');
      if (world.cellTower && world.cellTower.triggerEmSurge && !already) world.cellTower.triggerEmSurge();
      if (world.setEvacCarActive) world.setEvacCarActive(true);
      if (world.setStreetlightBlackout && !already) world.setStreetlightBlackout('berserk');
    }
    if (siren && siren.setBerserk) siren.setBerserk(true);
    if (!already && A.playTowerEmSurge) A.playTowerEmSurge(world && world.cellTower ? world.cellTower.pos : null);
    const grantsAdr = !!(world && world.cellTower && world.cellTower.grantsAdrenaline);
    if (player) {
      player.noSilent = true;
      player.exposure = 0;
      if (grantsAdr) {
        if ((!already || !player.evacAdrenaline) && player.triggerEvacAdrenaline) {
          player.triggerEvacAdrenaline(Math.max(6, mission.evacTimer || 30));
        }
      } else {
        if ((!already || (player.maxStamina || 100) < 200) && player.triggerEvacDoubleStamina) {
          player.triggerEvacDoubleStamina();
        } else {
          player.evacAdrenaline = false;
          player.adrenaline = 0;
        }
      }
    }
    document.body.classList.add('berserk-evac');
    if (!already) {
      mission.shockPulseCd = 0.75;
      if (grantsAdr && A.adrenaline) A.adrenaline();
      fireBerserkShockwave(1.38, siren ? siren.pos : null);
      showHint(grantsAdr
        ? 'ADRENALINE SURGE! Ride the Zipline (E) & reach the WHITE CAR in 30s!'
        : '2X STAMINA & SPEED BOOST! Ride Zipline (E) & reach the WHITE CAR in 30s!', 6000);
      A.say('radio', 'Evidence received! White patrol unit waiting at the South Gate — RUN! Perimeter seals in thirty seconds!');
    }
    if (!fromNet && Net && Net.isHost && Net.isHost()) broadcastMissionSync();
  }
  function triggerSecretOverride(fromNet) {
    if (!V().extendedMission || mission.secretOverride || mission.signalStabilized) return;
    if (!fromNet) {
      if (mission.phase !== 'uploading' || !mission.dishInstalled) return;
      const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
      if (rem > 10.25) return;
    }
    mission.secretOverride = true;
    // No white evacuation car in this ending — player escapes immediately in their own car!
    if (world && world.setEvacCarActive) world.setEvacCarActive(false);
    if (A.setEvacAlarm) A.setEvacAlarm(false);
    if (A.playOverrideBurst) A.playOverrideBurst();
    if (!fromNet && Net && Net.isHost && Net.isHost()) {
      broadcastMissionSync({ secretOverride: true });
      if (Net.broadcast) Net.broadcast({ type: 'ending_start', endingType: 'secret_override' });
    }
    startEnding('secret_override');
  }
  function triggerSignalStabilized(fromNet) {
    if (!V().extendedMission || mission.signalStabilized) return;
    if (!fromNet) {
      if (mission.phase !== 'uploading' || !mission.dishInstalled) return;
      if (!mission.stabilizerInstalled && !(player && player.hasStabilizer)) return;
      const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
      if (rem > 10.25) return;
    }
    mission.stabilizerInstalled = true;
    mission.signalStabilized = true;
    mission.secretOverride = false;
    if (world && world.setEvacCarActive) world.setEvacCarActive(false);
    if (A.setEvacAlarm) A.setEvacAlarm(false);
    if (A.playStabilizerPulse) A.playStabilizerPulse();
    if (!fromNet && Net && Net.isHost && Net.isHost()) {
      broadcastMissionSync({ stabilizerInstalled: true, signalStabilized: true });
      if (Net.broadcast) Net.broadcast({ type: 'ending_start', endingType: 'signal_stabilized' });
    }
    startEnding('signal_stabilized');
  }
  function applyMissionSync(m) {
    if (!m || !V().extendedMission) return;
    if (m.fuelMask !== undefined) applyFuelMask(m.fuelMask);
    if (m.gensMask !== undefined) applyGensMask(m.gensMask);
    if (m.dishTaken !== undefined) applyDishTaken(m.dishTaken, m.dishHolderId || null);
    if (m.dishInstalled !== undefined) applyDishInstalled(m.dishInstalled);
    if (m.basementKeyTaken !== undefined) applyBasementKeyTaken(m.basementKeyTaken, m.basementKeyHolderId || null);
    if (m.basementUnlocked !== undefined) applyBasementUnlocked(m.basementUnlocked);
    if (m.stabilizerTaken !== undefined) applyStabilizerTaken(m.stabilizerTaken, m.stabilizerHolderId || null);
    if (m.stabilizerInstalled !== undefined) applyStabilizerInstalled(m.stabilizerInstalled);
    if (m.dishDropped && (!Net || !Net.isHost || !Net.isHost())) {
      const roofTxt = (world && world.satelliteDish && world.satelliteDish.roofLabel) ? ` (${world.satelliteDish.roofLabel})` : '';
      showHint(`Satellite Dish dropped — recovered on rooftop${roofTxt}!`, 4800);
    }
    if (typeof m.uploadProgress === 'number') mission.uploadProgress = m.uploadProgress;
    if (typeof m.evacTimer === 'number') mission.evacTimer = m.evacTimer;
    if (m.evacFrozen !== undefined) mission.evacFrozen = !!m.evacFrozen;
    if (m.ziplineGrace !== undefined) mission.ziplineGrace = !!m.ziplineGrace;
    if (m.phase === 'uploading' && mission.phase !== 'uploading' && mission.phase !== 'evacuate') {
      beginUploadPhase(true);
    } else if (m.phase === 'evacuate' && mission.phase !== 'evacuate') {
      beginEvacuatePhase(true);
    }
    if (m.signalStabilized && !mission.signalStabilized) {
      triggerSignalStabilized(true);
    } else if (m.secretOverride && !mission.secretOverride) {
      triggerSecretOverride(true);
    }
    if (m.phase && m.phase !== mission.phase) {
      if (mission.phase === 'uploading' && m.phase === 'gather') {
        abortUploadPhase(true);
        return;
      }
      mission.phase = m.phase;
      if (mission.phase === 'gather') {
        mission.uploadStalled = false;
        mission.ziplineGrace = false;
        mission.ziplineWarnShown = false;
        releaseEntityLockout();
        stopMissionAudioAndOverlays();
        if (world && world.setEvacCarActive) world.setEvacCarActive(false);
        if (world && world.setStreetlightBlackout) world.setStreetlightBlackout('normal');
        if (siren && siren.setBerserk) siren.setBerserk(false);
      }
    }
    if (mission.phase === 'uploading') {
      if (m.uploadPausedDish || (m.uploadStalled && !mission.uploadStalled)) {
        pauseUploadForDish(true);
      } else if (m.uploadResumedDish || (m.uploadStalled === false && mission.uploadStalled && mission.dishInstalled)) {
        resumeUploadAfterDishInstall(true);
      } else if (m.uploadStalled !== undefined) {
        mission.uploadStalled = !!m.uploadStalled;
      }
    } else {
      mission.uploadStalled = false;
    }
    syncTowerState();
    updateMissionUI();
  }
  let _adminBlindTimer = null;
  function setAdminBlind(on, durationSec) {
    clearTimeout(_adminBlindTimer);
    _adminBlindTimer = null;
    const el = $('admin-blind-overlay');
    if (el) el.classList.toggle('show', !!on);
    const dur = Number(durationSec) || 0;
    if (on && dur > 0) {
      _adminBlindTimer = setTimeout(() => {
        const b = $('admin-blind-overlay');
        if (b) b.classList.remove('show');
      }, dur * 1000);
    }
  }

  function triggerBerserkTimeout(fromNet, opts) {
    const localOnly = !!(opts && opts.localOnly);
    const kickReason = (opts && opts.kickReason) ? String(opts.kickReason) : '';
    const forceFromAdmin = !!(localOnly || (opts && opts.force));
    if (state === 'berserk_timeout' || state === 'ending' || state === 'credits') return;
    if (state === 'title') {
      if (kickReason && Net && Net.isCoop && Net.isCoop() && typeof handleCoopForceExit === 'function') {
        handleCoopForceExit(kickReason);
      }
      if (!forceFromAdmin || state === 'title') return;
    }
    setAdminBlind(false);
    mission.berserkKickReason = kickReason;
    mission.berserkPreviewOnly = !!(opts && opts.previewOnly);
    mission.berserkAfterKick = (opts && typeof opts.afterKick === 'function') ? opts.afterKick : null;
    if (!fromNet && !localOnly && Net && Net.isHost && Net.isHost()) {
      Net.broadcast({ type: 'berserk_timeout' });
    }
    state = 'berserk_timeout';
    mission.berserkT = 0;
    if (LO.admin && LO.admin.open) LO.admin.closePanel(true);
    closeChat(false);
    coopMenuOpen = false;
    if (document.pointerLockElement) document.exitPointerLock();
    if (player) {
      player.enabled = false;
      player.mapOpen = false;
      if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
    }
    show('map-overlay', false);
    document.body.classList.remove('map-open', 'berserk-evac', 'spectating');
    stopMissionAudioAndOverlays();
    hideAllScreens();
    if (fastone && fastone.reset) fastone.reset();
    if (sneaky && sneaky.reset) sneaky.reset();
    if (moths && moths.root) moths.root.visible = false;
    A.stopVoices && A.stopVoices();
    A.playMusic && A.playMusic(null, 0.05);
    A.silenceWorld(true);
    A.setHeartbeat(0); A.setTenant(0); A.setSilentOne(0); A.setExposure(0);
    A.setSirenGrowl && A.setSirenGrowl(0); A.setFastGrowl && A.setFastGrowl(0);
    if (siren && camera) {
      camera.getWorldDirection(fwd);
      const fl = Math.hypot(fwd.x, fwd.z) || 1;
      const fx = fwd.x / fl, fz = fwd.z / fl;
      siren._rushStartPos = new THREE.Vector3(camera.position.x + fx * 26, 0, camera.position.z + fz * 26);
      siren._rushFwd = { x: fx, z: fz };
      siren.pos.copy(siren._rushStartPos);
      siren.root.visible = true;
      siren.glowOverride = 1.0;
    }
    if (A.playBerserkTimeoutJumpscare) A.playBerserkTimeoutJumpscare();
  }
  function updateBerserkTimeout(dt) {
    mission.berserkT += dt;
    const t = mission.berserkT;
    if (siren && camera && siren.rushToCamera && t <= 0.18) {
      const frac = Math.min(1, t / 0.10);
      const rf = siren._rushFwd || { x: 0, z: -1 };
      siren.rushToCamera(camera.position, rf.x, rf.z, frac, dt);
      camera.fov = S.fov - frac * 14;
      camera.updateProjectionMatrix();
      camera.rotation.z = (Math.random() - 0.5) * 0.18 * frac;
    }
    if (LO.TVFX && LO.TVFX.berserkJumpscare) {
      LO.TVFX.berserkJumpscare(t);
    }
    if (t >= 1.45) {
      const fEl = $('fade');
      if (fEl) { fEl.style.transition = 'none'; fEl.style.opacity = '1'; }
    }
    if (t >= 2.25) {
      if (LO.TVFX && LO.TVFX.clear) LO.TVFX.clear();
      const kr = mission.berserkKickReason;
      const previewOnly = !!mission.berserkPreviewOnly;
      const afterKick = mission.berserkAfterKick;
      mission.berserkKickReason = '';
      mission.berserkPreviewOnly = false;
      mission.berserkAfterKick = null;
      if (previewOnly) {
        const fEl = $('fade');
        if (fEl) { fEl.style.transition = 'opacity 0.6s'; fEl.style.opacity = '0'; }
        state = 'play';
        if (siren) {
          siren.glowOverride = undefined;
          siren._rushStartPos = null;
          siren._rushFwd = null;
          if (siren.spawnFar) siren.spawnFar();
        }
        if (moths && moths.root) moths.root.visible = true;
        if (player) player.enabled = !(LO.admin && LO.admin.open);
        if (camera) { camera.fov = S.fov; camera.rotation.z = 0; camera.updateProjectionMatrix(); }
        show('hud');
        A.silenceWorld && A.silenceWorld(false);
        A.playMusic && A.playMusic('explore', 1.2);
        if (kr) showHint(kr, 5500);
        if (player && player.enabled) lockPointer();
        return;
      }
      if (typeof afterKick === 'function') {
        try { afterKick(); } catch (e) {}
      }
      if (kr && typeof handleCoopForceExit === 'function') {
        handleCoopForceExit(kr);
      } else {
        goTitle();
      }
    }
  }
  const STEP_ICO_DONE = '<svg class="obj-step-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg>';
  const STEP_ICO_ACT = '<svg class="obj-step-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 15a5 5 0 1 1 5-5 5 5 0 0 1-5 5Zm0-7a2 2 0 1 0 2 2 2 2 0 0 0-2-2Z"/></svg>';
  const STEP_ICO_PEND = '<svg class="obj-step-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 4a8 8 0 1 0 8 8 8 8 0 0 0-8-8Zm0 14a6 6 0 1 1 6-6 6 6 0 0 1-6 6Z"/></svg>';
  function updateObjectiveChecklist() {
    const stepsEl = hudEl('objSteps', () => $('obj-steps'));
    if (!stepsEl || !world) return;
    const ext = !!(V().extendedMission);
    const gc = ext ? gensCount() : 0;
    const phase = ext ? mission.phase : '';
    const stalled = ext && phase === 'uploading' && isUploadStalledForDish();
    const upPct = ext ? Math.min(100, Math.round((mission.uploadProgress / (mission.uploadDuration || 50)) * 100)) : 0;
    const evSecN = (ext && phase === 'evacuate') ? Math.max(0, Math.ceil(mission.evacTimer)) : -1;
    const sig = `${ext ? 1 : 0}|${evidenceCount}|${EVIDENCE_NEEDED}|${gc}|${phase}|${stalled ? 1 : 0}|${upPct}|${evSecN}`;
    if (sig === _hc.objStepsSig) return;
    _hc.objStepsSig = sig;
    const evDone = evidenceCount >= EVIDENCE_NEEDED;
    let html = '';
    const addStep = (cls, label, val) => {
      const ico = cls === 'done' ? STEP_ICO_DONE : (cls === 'active' || cls === 'urgent') ? STEP_ICO_ACT : STEP_ICO_PEND;
      html += `<div class="obj-step ${cls}"><span>${label}</span>${val ? `<span class="obj-step-val">${val}</span>` : ''}${ico}</div>`;
    };
    if (!ext) {
      addStep(evDone ? 'done' : 'active', 'Photograph Evidence', `${evidenceCount}/${EVIDENCE_NEEDED}`);
      addStep(evDone ? 'active' : 'pending', 'Await Rescue Signal', evDone ? 'ACTIVE' : '');
    } else {
      const gensDone = gc >= 3;
      const isUp = phase === 'uploading';
      const isEvac = phase === 'evacuate';
      addStep(evDone ? 'done' : 'active', 'Photograph Evidence', `${evidenceCount}/${EVIDENCE_NEEDED}`);
      addStep(gensDone ? 'done' : (evDone || gc > 0 ? 'active' : 'pending'), 'Restore Generators', `${gc}/3`);
      const upCls = isEvac ? 'done' : ((isUp || (evDone && gensDone)) ? 'active' : 'pending');
      const upLabel = stalled ? 'Install Satellite Dish' : 'Cell Tower Uplink';
      const upVal = isEvac ? 'DONE' : (stalled ? '50%' : (isUp ? `${upPct}%` : ''));
      addStep(upCls, upLabel, upVal);
      const evSec = isEvac ? `${evSecN}s` : '';
      addStep(isEvac ? 'urgent' : 'pending', 'Evacuate at Patrol Car', evSec);
    }
    if (html !== _hc.objStepsHtml) {
      _hc.objStepsHtml = html;
      stepsEl.innerHTML = html;
    }
  }
  function updateMissionUI() {
    updateObjectiveChecklist();
    const ext = !!(V().extendedMission && (state === 'play' || state === 'spectate'));
    const up = hudEl('uploadPanel', () => $('upload-panel'));
    const eb = hudEl('evacBanner', () => $('evac-banner'));
    if (!ext) {
      if (_mc.ext !== false) {
        _mc.ext = false;
        if (up) up.classList.remove('show');
        if (eb) eb.classList.remove('show');
        document.body.classList.remove('berserk-evac');
      }
      return;
    }
    if (_mc.ext !== true) _mc.ext = true;
    const pct = Math.min(100, Math.round((mission.uploadProgress / mission.uploadDuration) * 100));
    const showUp = mission.phase === 'uploading';
    const stalled = showUp && isUploadStalledForDish();
    if (showUp !== _mc.showUp || stalled !== _mc.stalled) {
      _mc.showUp = showUp;
      _mc.stalled = stalled;
      if (up) {
        up.classList.toggle('show', showUp);
        up.classList.toggle('stalled', stalled);
      }
    }
    if (showUp && up) {
      if (pct !== _mc.upPct) {
        _mc.upPct = pct;
        const uPct = hudEl('uploadPct', () => $('upload-pct')); if (uPct) uPct.textContent = pct + '%';
        const uFill = hudEl('uploadFill', () => $('upload-fill')); if (uFill) uFill.style.width = pct + '%';
      }
      const secLeft = Math.max(0, Math.ceil(mission.uploadDuration - mission.uploadProgress));
      const zipSafe = mission.dishInstalled && secLeft <= 10;
      if (secLeft !== _mc.secLeft || zipSafe !== _mc.zipSafe || stalled !== _mc.uSubStalled) {
        _mc.secLeft = secLeft;
        _mc.zipSafe = zipSafe;
        _mc.uSubStalled = stalled;
        const uSub = hudEl('uploadSub', () => $('upload-sub'));
        if (uSub) {
          uSub.textContent = stalled
            ? 'PAUSED AT 50% — SATELLITE DISH REQUIRED TO BOOST SIGNAL'
            : zipSafe
              ? `FINAL ${secLeft}s — [E] OVERRIDE TOWER (SECRET) OR ZIPLINE DOWN (NORMAL)`
              : `TRANSMITTING EVIDENCE — STAY ATOP TOWER (${secLeft}s)`;
        }
      }
    }
    const showEv = mission.phase === 'evacuate';
    if (showEv !== _mc.showEv) {
      _mc.showEv = showEv;
      if (eb) eb.classList.toggle('show', showEv);
      document.body.classList.toggle('berserk-evac', showEv);
    }
    if (showEv && eb) {
      const grantsAdr = !!(world && world.cellTower && world.cellTower.grantsAdrenaline);
      if (grantsAdr !== _mc.evacAdr) {
        _mc.evacAdr = grantsAdr;
        const eSub = hudEl('evacSub', () => $('evac-sub'));
        if (eSub) eSub.textContent = grantsAdr
          ? 'ADRENALINE SURGE — REACH THE WHITE PATROL CAR AT THE SOUTH GATE'
          : '2X STAMINA & SPEED BOOST — REACH THE WHITE CAR IN 30S';
      }
      const left = Math.max(0, mission.evacTimer);
      const mins = Math.floor(left / 60);
      const secs = (left % 60).toFixed(1).padStart(4, '0');
      const ckTxt = `${String(mins).padStart(2, '0')}:${secs}`;
      if (ckTxt !== _mc.ckTxt) {
        _mc.ckTxt = ckTxt;
        const ck = hudEl('evacClock', () => $('evac-clock'));
        if (ck) ck.textContent = ckTxt;
      }
    }
  }
  function triggerGridFlicker(dur, fromNet) {
    if (!world || !world.triggerPowerFlicker) return;
    if (!world.triggerPowerFlicker(dur)) return;
    if (player && player.alive && !S.reducedFlashShake) {
      player.shake = Math.max(player.shake || 0, 0.14);
    }
    if (!fromNet && Net && Net.isHost && Net.isHost()) {
      Net.broadcast({ type: 'world_evt', kind: 'power_flicker', dur: Number(dur) || 2.2 });
    }
  }
  function updateMission(dt) {
    LO.missionPhase = mission.phase || 'gather';
    if (!V().extendedMission || !world) { LO.entityLockout = false; updateMissionUI(); return; }
    LO.entityLockout = isEntityLockoutActive();
    if (A.setGeneratorHum) A.setGeneratorHum(world.generators, player ? player.pos : null);
    if (mission.phase === 'uploading') {
      if (mission.uploadStalled && mission.dishInstalled) {
        resumeUploadAfterDishInstall(false);
      }
      if (isUploadStalledForDish()) {
        if (!mission.uploadStalled) {
          if (!Net || !Net.isClient()) pauseUploadForDish(false);
        }
        LO.entityLockout = false;
        updateMissionUI();
        return;
      }
      const remaining = Math.max(0, mission.uploadDuration - mission.uploadProgress);
      const fracUp = mission.uploadProgress / Math.max(1, mission.uploadDuration);
      if (fracUp >= 0.25 && (mission.uploadStage || 0) < 1) {
        mission.uploadStage = 1;
        triggerGridFlicker(1.9, !!(Net && Net.isClient && Net.isClient()));
        if (A.radioGarble) A.radioGarble(siren && siren.voice, 1.1, 0.24);
        showHint('POWER FLUCTUATING — Uplink drawing heavy grid load!', 3200);
      }
      if (fracUp >= 0.50 && (mission.uploadStage || 0) < 2) {
        mission.uploadStage = 2;
        triggerGridFlicker(2.4, !!(Net && Net.isClient && Net.isClient()));
        if ((!Net || !Net.isClient()) && siren && siren.playDecoy && player && player.pos) {
          const ang = Math.random() * Math.PI * 2;
          siren.playDecoy({ x: player.pos.x + Math.cos(ang) * 20, z: player.pos.z + Math.sin(ang) * 20 }, 'upload');
        }
      }
      if (fracUp >= 0.75 && (mission.uploadStage || 0) < 3) {
        mission.uploadStage = 3;
        triggerGridFlicker(2.6, !!(Net && Net.isClient && Net.isClient()));
        if (A.staticBurst) A.staticBurst(siren && siren.voice, 0.9, 0.32);
        if (player && player.alive && !S.reducedFlashShake) player.shake = Math.max(player.shake || 0, 0.22);
        showHint('75% SENT — Something is cutting through the interference!', 3400);
      }
      if (remaining <= 10.0 && mission.dishInstalled && !mission.ziplineWarnShown) {
        mission.ziplineWarnShown = true;
        triggerGridFlicker(3.0, !!(Net && Net.isClient && Net.isClient()));
        if ((!Net || !Net.isClient()) && siren && siren.playDecoy && player && player.pos) {
          const ang = Math.random() * Math.PI * 2;
          siren.playDecoy({ x: player.pos.x + Math.cos(ang) * 16, z: player.pos.z + Math.sin(ang) * 16 }, 'upload');
        }
        if (player && player.alive && !S.reducedFlashShake) player.shake = Math.max(player.shake || 0, 0.32);
        showHint('FINAL 10 SECONDS — Zipline READY [E]!', 4000);
      }
      if (!Net || !Net.isClient()) {
        if (remaining <= 10.05 && anyLivingPlayerOnZipline()) {
          if (!mission.ziplineGrace) {
            mission.ziplineGrace = true;
            if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
          }
        }
        if (!mission.ziplineGrace) {
          if (!allLivingPlayersAtopTower()) {
            abortUploadPhase(false);
            return;
          }
        } else if (!anyLivingPlayerExists()) {
          abortUploadPhase(false);
          return;
        }
        const maxProg = mission.dishInstalled ? mission.uploadDuration : mission.uploadDuration * 0.5;
        mission.uploadProgress = Math.min(maxProg, mission.uploadProgress + dt);
        if (!mission.dishInstalled && mission.uploadProgress >= maxProg - 0.0005) {
          pauseUploadForDish(false);
          return;
        }
      }
      mission.uploadBeepCd -= dt;
      if (mission.uploadBeepCd <= 0) {
        mission.uploadBeepCd = 1.0;
        if (A.uploadBeep) A.uploadBeep(mission.uploadProgress / mission.uploadDuration);
      }
      mission.towerNoiseCd -= dt;
      if (mission.towerNoiseCd <= 0) {
        mission.towerNoiseCd = 4.2;
        if ((!Net || !Net.isClient()) && siren && world.cellTower) {
          siren.hearNoise(world.cellTower.pos, 115);
        }
      }
      if ((!Net || !Net.isClient()) && mission.dishInstalled && mission.uploadProgress >= mission.uploadDuration) {
        beginEvacuatePhase(false);
      }
    } else if (mission.phase === 'evacuate') {
      if (A.setEvacAlarm) A.setEvacAlarm(true, mission.evacTimer);
      if (mission.evacTimer <= 20 && (mission.evacStage || 0) < 1) {
        mission.evacStage = 1;
        if (A.radioGarble) A.radioGarble(null, 0.85, 0.35);
        if (A.say) A.say('radio', 'Twenty seconds! Do not stop — straight to the white car!');
        showHint('20 SECONDS — STAY MOVING TO THE WHITE CAR!', 3000);
      }
      if (mission.evacTimer <= 10 && (mission.evacStage || 0) < 2) {
        mission.evacStage = 2;
        if (A.staticBurst) A.staticBurst(null, 0.9, 0.42);
        if (A.say) A.say('radio', 'Ten seconds! Perimeter gate is locking down!');
        if (player && player.alive && !S.reducedFlashShake) player.shake = Math.max(player.shake || 0, 0.38);
        showHint('10 SECONDS — PERIMETER CLOSING!', 3200);
      }
      if (mission.evacTimer <= 5 && (mission.evacStage || 0) < 3) {
        mission.evacStage = 3;
        if (A.siren && siren && siren.voice) A.siren(siren.voice, 'blare', 1.6);
        if (A.uploadBeep) A.uploadBeep(0.98);
        if (player && player.alive && !S.reducedFlashShake) player.shake = Math.max(player.shake || 0, 0.46);
        showHint('5 SECONDS — GET TO THE CAR!', 2800);
      }
      mission.shockPulseCd = (mission.shockPulseCd || 0) - dt;
      if (mission.shockPulseCd <= 0) {
        const urgent = mission.evacTimer <= 10;
        mission.shockPulseCd = urgent ? (1.85 + Math.random() * 0.55) : (3.1 + Math.random() * 0.9);
        const src = (siren && siren.pos) ? siren.pos : null;
        const dSir = (src && player && player.pos) ? Math.hypot(src.x - player.pos.x, src.z - player.pos.z) : 50;
        const prox = Math.max(0.45, Math.min(1.35, 1.25 - dSir / 115));
        fireBerserkShockwave(urgent ? Math.max(0.75, prox * 1.15) : prox, src);
      }
      const hostAlreadyEscaped = !!(mission.escapedIds && mission.escapedIds.has('host'));
      if (!Net || !Net.isClient()) {
        if (allLivingPlayersEscaped()) {
          mission.evacFrozen = true;
        } else {
          if (!mission.evacFrozen) mission.evacTimer = Math.max(0, mission.evacTimer - dt);
          if (mission.evacTimer <= 0 && !mission.evacFrozen) {
            triggerBerserkTimeout(false);
            return;
          }
        }
      } else if (hostAlreadyEscaped && state !== 'ending' && state !== 'credits') {
        // Keep the evac clock running locally if the host already reached the car and entered their own cutscene
        if (!mission.evacFrozen) mission.evacTimer = Math.max(0, mission.evacTimer - dt);
        if (mission.evacTimer <= 0 && !mission.evacFrozen) {
          triggerBerserkTimeout(true, { localOnly: true });
          return;
        }
      }
    }
    updateMissionUI();
  }

  function resetNetSyncCache() {
    netSyncAccum = 0;
    _lastSentNetInit = false;
    _lastSentNetFlags = -1;
    _lastSentPosAt = 0;
    _lastSentMetaHealth = -1;
    _lastSentMetaHideIdx = -1;
    _lastSentMetaDowned = null;
  }

  function computeLocalTransformSig(st) {
    if (!st) return 0;
    let sig = 0;
    if ((st.crouch || 0) > 0.5) sig |= 1;
    if (st.flashOn) sig |= 2;
    if (st.cameraUp) sig |= 4;
    if (st.hidden) sig |= 8;
    if (st.alive !== false) sig |= 16;
    if (st.moving) sig |= 32;
    if (st.sprinting) sig |= 64;
    if (st.onZipline) sig |= 128;
    if (st.downed) sig |= (1 << 28);
    const hideCode = ((typeof st.hideSpotIdx === 'number' ? st.hideSpotIdx : -1) + 2) & 0xff;
    const pitchCode = Math.round((Number(st.pitch) || 0) * 100) & 0xfff;
    return sig | (hideCode << 8) | (pitchCode << 16);
  }

  function hasLocalTransformDelta(st) {
    if (!st || !player || player.alive === false) return false;
    const me = (Net && Net.getPlayer) ? Net.getPlayer(Net.localId) : null;
    if (me && me.alive === false) return false;
    const flags = computeLocalTransformSig(st);
    if (!_lastSentNetInit) return true;
    const dx = (st.x || 0) - _lastSentNetX;
    const dy = (st.y || 0) - _lastSentNetY;
    const dz = (st.z || 0) - _lastSentNetZ;
    let dyaw = (st.yaw || 0) - _lastSentNetYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    return (dx * dx + dy * dy + dz * dz) > (0.015 * 0.015) || Math.abs(dyaw) > 0.012 || flags !== _lastSentNetFlags;
  }

  function markLocalTransformSent(st) {
    _lastSentNetX = Number(st.x) || 0;
    _lastSentNetY = Number(st.y) || 0;
    _lastSentNetZ = Number(st.z) || 0;
    _lastSentNetYaw = Number(st.yaw) || 0;
    _lastSentNetFlags = computeLocalTransformSig(st);
    _lastSentNetInit = true;
  }

  // 60-second AFK auto-kick & Match ID watermark state
  const AFK_WARN_SEC = 50;
  const AFK_KICK_SEC = 60;
  let afkLastActivityAt = Date.now();
  let afkBannerShown = false;
  let afkLastCountdown = -1;
  let afkKicking = false;
  let afkMouseX = null;
  let afkMouseY = null;
  const _afkLastPos = new THREE.Vector3();
  let _afkLastYaw = 0;
  let _afkLastPitch = 0;
  let _afkTrackInit = false;
  let _matchIdCopyTimer = null;

  // Match replay logging & Ghost playback state
  const REPLAY_KEY = 'theLoudOne.replay.v1';
  const REPLAY_SAMPLE_SEC = 0.12;
  const REPLAY_MAX_FRAMES = 4500;
  let replayFrames = [];
  let replaySampleAccum = 0;
  let _lastSavedReplayLen = 0;
  let replayCause = '';
  const _replayViewDir = new THREE.Vector3();
  const _replayLookPt = new THREE.Vector3();
  const _replayCamTarget = new THREE.Vector3();
  let replayData = null;
  let replayPlaying = false;
  let replayTime = 0;
  let replaySpeed = 1;
  let replayFirstPerson = false;
  let replayGhost = null;
  let replayPathLine = null;
  let replaySightLine = null;
  let replayDeathBeacon = null;
  let replayEnemyVis = null;

  function setAfkBanner(showBanner, secsLeft) {
    const el = $('afk-warning');
    if (!el) return;
    if (!showBanner) {
      if (afkBannerShown) {
        afkBannerShown = false;
        afkLastCountdown = -1;
        el.classList.remove('show');
        el.textContent = '';
      }
      return;
    }
    const sec = Math.max(1, Math.ceil(secsLeft || 1));
    if (!afkBannerShown || sec !== afkLastCountdown) {
      afkBannerShown = true;
      afkLastCountdown = sec;
      el.textContent = `AFK WARNING: Moving soon or you will be disconnected to save bandwidth (${sec}s)`;
      el.classList.add('show');
    }
  }

  function isAfkPausedState() {
    return state === 'title' || state === 'gate' || state === 'dying' || state === 'dead' ||
      state === 'opening' || state === 'ending' || state === 'credits' ||
      state === 'loading' || state === 'replay';
  }

  function resetAfkActivity() {
    afkLastActivityAt = Date.now();
    if (afkBannerShown) setAfkBanner(false);
  }

  function triggerAfkDisconnect() {
    if (afkKicking) return;
    afkKicking = true;
    resetAfkActivity();
    const kickReason = 'Disconnected due to inactivity (1 min AFK).';
    if (Net && Net.isHost && Net.isHost() && Net.closeRoom) {
      Net.closeRoom(kickReason, kickReason);
    } else {
      if (Net && Net.leave) Net.leave();
      handleCoopForceExit(kickReason);
    }
  }

  function checkAfkTimeout() {
    if (!Net || !Net.isCoop || !Net.isCoop()) {
      resetAfkActivity();
      _afkTrackInit = false;
      afkKicking = false;
      return false;
    }
    if (afkKicking) return true;
    // Pause AFK timer in Death Screen, Replay, and non-interactive cutscenes/loading
    if (isAfkPausedState()) {
      afkLastActivityAt = Date.now();
      setAfkBanner(false);
      return false;
    }
    const idleSec = Math.max(0, (Date.now() - afkLastActivityAt) / 1000);
    if (idleSec >= AFK_KICK_SEC) {
      triggerAfkDisconnect();
      return true;
    }
    if (idleSec >= AFK_WARN_SEC) {
      setAfkBanner(true, AFK_KICK_SEC - idleSec);
    } else {
      setAfkBanner(false);
    }
    return false;
  }

  function onAfkUserInput() {
    if (checkAfkTimeout()) return;
    resetAfkActivity();
  }

  function resetReplayRecording() {
    replayFrames = [];
    replaySampleAccum = 0;
    _lastSavedReplayLen = 0;
    replayCause = '';
  }

  function recordReplayFrame(force) {
    if (!player || !camera) return;
    camera.getWorldDirection(_replayViewDir);
    if (!isFinite(player.pos.x) || !isFinite(player.pos.y) || !isFinite(player.pos.z)) return;
    if (!isFinite(_replayViewDir.x) || !isFinite(_replayViewDir.y) || !isFinite(_replayViewDir.z)) return;
    const t = +gameTime.toFixed(3);
    const frame = {
      t,
      x: +player.pos.x.toFixed(3),
      y: +player.pos.y.toFixed(3),
      z: +player.pos.z.toFixed(3),
      vx: +_replayViewDir.x.toFixed(4),
      vy: +_replayViewDir.y.toFixed(4),
      vz: +_replayViewDir.z.toFixed(4),
      c: +(player.crouch || 0).toFixed(2),
      f: player.flashOn ? 1 : 0,
    };
    const last = replayFrames.length ? replayFrames[replayFrames.length - 1] : null;
    if (last && Math.abs(last.t - t) < 0.02) {
      if (force) replayFrames[replayFrames.length - 1] = frame;
      return;
    }
    if (!force && last) {
      const moved = Math.hypot(frame.x - last.x, frame.y - last.y, frame.z - last.z);
      const turned = Math.abs(frame.vx - last.vx) + Math.abs(frame.vy - last.vy) + Math.abs(frame.vz - last.vz);
      if (moved < 0.01 && turned < 0.005 && frame.c === last.c && frame.f === last.f && (t - last.t) < 0.6) {
        return;
      }
    }
    if (replayFrames.length >= REPLAY_MAX_FRAMES) replayFrames.shift();
    replayFrames.push(frame);
  }

  function saveReplayToStorage(causeOverride) {
    if (causeOverride) replayCause = causeOverride;
    if (!replayFrames || replayFrames.length < 2) return;
    if (!causeOverride && replayFrames.length === _lastSavedReplayLen) return;
    const duration = replayFrames[replayFrames.length - 1].t || gameTime;
    const payload = {
      version: 1,
      seed: currentRunSeed,
      evSeed: currentEvSeed,
      gameVersion: S.gameVersion || '2.8.3',
      cause: replayCause || dieCause || 'siren',
      callsign: (Net && Net.localName) || loadSavedCallsign() || 'Investigator',
      duration: +Number(duration || 0).toFixed(2),
      savedAt: Date.now(),
      frames: replayFrames,
    };
    try {
      localStorage.setItem(REPLAY_KEY, JSON.stringify(payload));
      _lastSavedReplayLen = replayFrames.length;
    } catch (e) {
      try {
        payload.frames = replayFrames.slice(-1800);
        localStorage.setItem(REPLAY_KEY, JSON.stringify(payload));
        _lastSavedReplayLen = replayFrames.length;
      } catch (e2) { /* storage unavailable or full */ }
    }
  }

  function loadReplayFromStorage() {
    try {
      const raw = localStorage.getItem(REPLAY_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.frames)) return null;
      const frames = [];
      let prevT = -1;
      for (let i = 0; i < parsed.frames.length && frames.length < REPLAY_MAX_FRAMES; i++) {
        const f = parsed.frames[i];
        if (!f || typeof f !== 'object') continue;
        const t = Number(f.t), x = Number(f.x), y = Number(f.y), z = Number(f.z);
        let vx = Number(f.vx), vy = Number(f.vy), vz = Number(f.vz);
        if (!isFinite(t) || !isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
        if (!isFinite(vx) || !isFinite(vy) || !isFinite(vz)) continue;
        const vLen = Math.hypot(vx, vy, vz);
        if (vLen > 1e-5) { vx /= vLen; vy /= vLen; vz /= vLen; }
        else { vx = 0; vy = 0; vz = -1; }
        const clampedT = Math.max(prevT, Math.max(0, t));
        prevT = clampedT;
        frames.push({
          t: clampedT,
          x, y, z,
          vx, vy, vz,
          c: isFinite(Number(f.c)) ? Math.max(0, Math.min(1, Number(f.c))) : 0,
          f: f.f ? 1 : 0,
        });
      }
      if (frames.length < 2) return null;
      const dur = Math.max(0.1, frames[frames.length - 1].t - frames[0].t);
      return {
        seed: typeof parsed.seed === 'number' && isFinite(parsed.seed) ? parsed.seed : null,
        evSeed: typeof parsed.evSeed === 'number' && isFinite(parsed.evSeed) ? parsed.evSeed : null,
        cause: sanitizeCallsign(parsed.cause || 'siren') || 'siren',
        callsign: sanitizeCallsign(parsed.callsign || 'Investigator') || 'Investigator',
        duration: dur,
        startOffset: frames[0].t,
        frames,
      };
    } catch (e) {
      return null;
    }
  }

  function syncDeathReplayButton() {
    const btn = $('death-replay-btn');
    if (!btn) return;
    const saved = loadReplayFromStorage();
    btn.style.display = (saved && saved.frames && saved.frames.length >= 2) ? '' : 'none';
  }

  function formatReplayTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function syncReplayControlsUI() {
    const playBtn = $('replay-play-btn');
    const spdBtn = $('replay-speed-btn');
    const camBtn = $('replay-cam-btn');
    const timeEl = $('replay-time');
    const scrub = $('replay-scrub');
    const dur = replayData ? replayData.duration : 0;
    if (playBtn) playBtn.textContent = replayPlaying ? '[SPACE] PAUSE' : '[SPACE] PLAY';
    if (spdBtn) spdBtn.textContent = `[F] ${replaySpeed}X`;
    if (camBtn) camBtn.textContent = replayFirstPerson ? '[V] 1ST PERSON' : '[V] 3RD PERSON';
    if (timeEl) timeEl.textContent = `${formatReplayTime(replayTime)} / ${formatReplayTime(dur)}`;
    if (scrub) {
      scrub.max = String(Math.max(0.1, dur));
      scrub.value = String(Math.max(0, Math.min(dur, replayTime)));
    }
  }

  function sampleReplayAt(relSec) {
    if (!replayData || !replayData.frames || replayData.frames.length < 2) return null;
    const frames = replayData.frames;
    const absT = (replayData.startOffset || 0) + Math.max(0, Math.min(replayData.duration, relSec));
    let lo = 0, hi = frames.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= absT) lo = mid;
      else hi = mid;
    }
    const f0 = frames[lo];
    const f1 = frames[hi];
    const span = Math.max(1e-5, f1.t - f0.t);
    const alpha = f1.t > f0.t ? Math.max(0, Math.min(1, (absT - f0.t) / span)) : 0;
    const x = f0.x + (f1.x - f0.x) * alpha;
    const y = f0.y + (f1.y - f0.y) * alpha;
    const z = f0.z + (f1.z - f0.z) * alpha;
    let vx = f0.vx + (f1.vx - f0.vx) * alpha;
    let vy = f0.vy + (f1.vy - f0.vy) * alpha;
    let vz = f0.vz + (f1.vz - f0.vz) * alpha;
    const vLen = Math.hypot(vx, vy, vz);
    if (vLen > 1e-5) { vx /= vLen; vy /= vLen; vz /= vLen; }
    else { vx = 0; vy = 0; vz = -1; }
    const crouch = f0.c + (f1.c - f0.c) * alpha;
    const flashOn = (alpha < 0.5 ? f0.f : f1.f) > 0.5;
    const dist = Math.hypot(f1.x - f0.x, f1.z - f0.z);
    const speed = f1.t > f0.t ? dist / span : 0;
    return {
      x, y, z, vx, vy, vz,
      yaw: Math.atan2(-vx, -vz),
      pitch: Math.asin(Math.max(-1, Math.min(1, vy))),
      crouch,
      flashOn,
      moving: speed > 0.25,
    };
  }

  function applyReplayFrame(snap, dt, snapCam) {
    if (!snap || !replayGhost || !camera) return;
    replayGhost.pos.set(snap.x, snap.y, snap.z);
    replayGhost.targetPos.set(snap.x, snap.y, snap.z);
    replayGhost.yaw = snap.yaw;
    replayGhost.pitch = snap.pitch;
    replayGhost.crouch = snap.crouch;
    replayGhost.flashOn = snap.flashOn;
    replayGhost.moving = replayPlaying && snap.moving;
    replayGhost.firstPersonHidden = !!replayFirstPerson;
    replayGhost.update(Math.min(0.05, dt || 0.016), camera.position);
    replayGhost.root.position.set(snap.x, snap.y, snap.z);
    replayGhost.root.rotation.y = snap.yaw;

    const eyeY = snap.y + 1.62 - snap.crouch * 0.42;
    if (replaySightLine && replaySightLine.geometry) {
      const posAttr = replaySightLine.geometry.getAttribute('position');
      if (posAttr) {
        posAttr.setXYZ(0, snap.x, eyeY, snap.z);
        posAttr.setXYZ(1, snap.x + snap.vx * 4.5, eyeY + snap.vy * 4.5, snap.z + snap.vz * 4.5);
        posAttr.needsUpdate = true;
      }
    }
    if (replayFirstPerson) {
      camera.position.set(snap.x, eyeY, snap.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(snap.pitch, snap.yaw, 0);
    } else {
      const hLen = Math.hypot(snap.vx, snap.vz);
      const hx = hLen > 0.01 ? snap.vx / hLen : -Math.sin(snap.yaw);
      const hz = hLen > 0.01 ? snap.vz / hLen : -Math.cos(snap.yaw);
      _replayCamTarget.set(snap.x - hx * 3.8, eyeY + 1.25 - snap.vy * 0.65, snap.z - hz * 3.8);
      if (snapCam) camera.position.copy(_replayCamTarget);
      else camera.position.lerp(_replayCamTarget, Math.min(1, (dt || 0.016) * 14));
      _replayLookPt.set(snap.x + snap.vx * 1.4, eyeY + snap.vy * 0.5, snap.z + snap.vz * 1.4);
      camera.lookAt(_replayLookPt);
    }
  }

  function cleanupGhostReplay() {
    document.body.classList.remove('replaying');
    const rb = $('replay-bar');
    if (rb) rb.classList.remove('show');
    if (replayGhost) {
      try { replayGhost.dispose(); } catch (e) {}
      replayGhost = null;
    }
    if (replayPathLine) {
      if (replayPathLine.parent) replayPathLine.parent.remove(replayPathLine);
      if (replayPathLine.geometry) replayPathLine.geometry.dispose();
      if (replayPathLine.material) replayPathLine.material.dispose();
      replayPathLine = null;
    }
    if (replaySightLine) {
      if (replaySightLine.parent) replaySightLine.parent.remove(replaySightLine);
      if (replaySightLine.geometry) replaySightLine.geometry.dispose();
      if (replaySightLine.material) replaySightLine.material.dispose();
      replaySightLine = null;
    }
    if (replayDeathBeacon) {
      if (replayDeathBeacon.parent) replayDeathBeacon.parent.remove(replayDeathBeacon);
      if (replayDeathBeacon.geometry) replayDeathBeacon.geometry.dispose();
      if (replayDeathBeacon.material) replayDeathBeacon.material.dispose();
      replayDeathBeacon = null;
    }
    if (replayEnemyVis) {
      if (siren && siren.root) siren.root.visible = replayEnemyVis.siren;
      if (fastone && fastone.root) fastone.root.visible = replayEnemyVis.fastone;
      if (sneaky && sneaky.root) sneaky.root.visible = replayEnemyVis.sneaky;
      if (moths && moths.root) moths.root.visible = replayEnemyVis.moths;
      replayEnemyVis = null;
    }
    replayPlaying = false;
  }

  function startGhostReplay() {
    const loaded = loadReplayFromStorage();
    if (!loaded || !loaded.frames || loaded.frames.length < 2) {
      showHint('No saved match replay available yet.', 3000);
      return;
    }
    cleanupGhostReplay();
    replayData = loaded;
    LO.TVFX.clear();
    A.stopDeathMusic();
    A.stopRinging();
    clearTimeout(deathTimer);
    A.stopVoices();
    A.silenceWorld(true);
    clearGlitch();
    clearFlashStrobe();
    clearFallFx();
    hideAllScreens();
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (e) {}
    }

    if (!world || !scene || (replayData.seed !== null && replayData.seed !== currentRunSeed)) {
      buildWorld(
        replayData.seed !== null ? replayData.seed : undefined,
        replayData.evSeed !== null ? replayData.evSeed : undefined
      );
      currentRunSeed = replayData.seed;
      currentEvSeed = replayData.evSeed;
    } else {
      restoreTitleSceneVisibility();
    }

    replayEnemyVis = {
      siren: !!(siren && siren.root && siren.root.visible),
      fastone: !!(fastone && fastone.root && fastone.root.visible),
      sneaky: !!(sneaky && sneaky.root && sneaky.root.visible),
      moths: !!(moths && moths.root && moths.root.visible),
    };
    if (siren && siren.root) siren.root.visible = false;
    if (fastone && fastone.root) fastone.root.visible = false;
    if (sneaky && sneaky.root) sneaky.root.visible = false;
    if (moths && moths.root) moths.root.visible = false;
    remotePlayers.forEach(rp => { if (rp && rp.root) rp.root.visible = false; });

    replayGhost = new LO.RemotePlayer(scene, world, {
      id: 'replay-ghost',
      slot: 0,
      name: `${replayData.callsign} · GHOST`,
      color: '#7ce8ff',
      jacketHex: 0x52c8f2,
    });
    if (Array.isArray(replayGhost._mats)) {
      const cyanTint = new THREE.Color(0x7ce8ff);
      replayGhost._mats.forEach(m => {
        if (!m) return;
        if (replayGhost.tagSprite && m === replayGhost.tagSprite.material) {
          m.opacity = 0.88;
          return;
        }
        m.transparent = true;
        m.opacity = 0.44;
        m.depthWrite = false;
        if (m.color) m.color.lerp(cyanTint, 0.55);
        if (m.emissive) {
          m.emissive.setHex(0x2899cc);
          m.emissiveIntensity = 0.65;
        }
      });
    }

    const pathPts = replayData.frames.map(f => new THREE.Vector3(f.x, f.y + 0.14, f.z));
    const pathGeo = new THREE.BufferGeometry().setFromPoints(pathPts);
    const pathMat = new THREE.LineBasicMaterial({ color: 0x6ce2ff, transparent: true, opacity: 0.45 });
    replayPathLine = new THREE.Line(pathGeo, pathMat);
    scene.add(replayPathLine);

    const sightGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -4.5),
    ]);
    const sightMat = new THREE.LineBasicMaterial({ color: 0xbef5ff, transparent: true, opacity: 0.85 });
    replaySightLine = new THREE.Line(sightGeo, sightMat);
    scene.add(replaySightLine);

    const lastF = replayData.frames[replayData.frames.length - 1];
    const beaconGeo = new THREE.CylinderGeometry(0.06, 0.24, 1.85, 12);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff5a52, transparent: true, opacity: 0.42 });
    replayDeathBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    replayDeathBeacon.position.set(lastF.x, lastF.y + 0.92, lastF.z);
    scene.add(replayDeathBeacon);

    replayTime = 0;
    replayPlaying = true;
    replaySpeed = 1;
    replayFirstPerson = false;
    state = 'replay';
    document.body.classList.add('replaying');
    document.body.classList.remove('spectating');
    show('hud');
    const rb = $('replay-bar');
    if (rb) rb.classList.add('show');
    const metaEl = $('replay-meta');
    if (metaEl) metaEl.textContent = `${replayData.cause.toUpperCase()} · ${replayData.callsign}`;
    $('fade').style.transition = 'none';
    $('fade').style.opacity = 0;
    applyDisplay();
    if (camera) { camera.fov = S.fov; camera.updateProjectionMatrix(); }

    const snap0 = sampleReplayAt(0);
    if (snap0) applyReplayFrame(snap0, 0.016, true);
    syncReplayControlsUI();
    updateMatchIdWatermark();
  }

  function updateGhostReplay(dt) {
    if (!replayData || !replayGhost) return;
    if (replayPlaying) {
      replayTime += dt * replaySpeed;
      if (replayTime >= replayData.duration) {
        replayTime = replayData.duration;
        replayPlaying = false;
      }
    }
    const snap = sampleReplayAt(replayTime);
    if (snap) applyReplayFrame(snap, dt, !replayPlaying);
    if (world && world.update) {
      _worldUpdateOpts.pos = replayGhost.pos;
      _worldUpdateOpts.disturbed = false;
      _worldUpdateOpts.still = true;
      _worldUpdateOpts.enabled = false;
      _worldUpdateOpts.threats = null;
      _worldUpdateOpts.onScatter = null;
      world.update(dt, replayTime, _worldUpdateOpts);
    }
    syncReplayControlsUI();
  }

  function exitGhostReplay() {
    if (state !== 'replay') return;
    cleanupGhostReplay();
    state = 'dead';
    hideAllScreens();
    show('death');
    $('damage').style.opacity = 0;
    $('fade').style.transition = 'none';
    $('fade').style.opacity = 0;
    syncDeathRetryUI();
    syncDeathReplayButton();
    if (V().deathRoom && deathRoom) {
      $('death').classList.remove('legacy');
      deathRoom.show(dieCause);
      deathShown = true;
      syncDeathArchiveHint();
      A.playMusic(null, 0.3);
      if (!Net || !Net.isCoop()) {
        const kickToTitle = () => {
          if (state !== 'dead') return;
          ui.fadeOut(0.25);
          setTimeout(goTitle, 300);
        };
        clearTimeout(deathTimer);
        if (!A.playDeathMusic(kickToTitle)) deathTimer = setTimeout(kickToTitle, 58000);
      } else {
        A.playDeathMusic(() => {});
      }
    } else {
      $('death').classList.add('legacy');
      const D = DEATHS[dieCause] || DEATHS.siren;
      $('death-title').textContent = D.title;
      $('death-tip').textContent = D.tips[(Math.random() * D.tips.length) | 0] || '';
      renderDeathRecap();
      A.playMusic('title', 1.5);
    }
    updateMatchIdWatermark();
  }

  function copyMatchIdToClipboard(sourceBtn) {
    const code = (Net && Net.roomCode) ? Net.roomCode : '';
    if (!code) return;
    const finish = () => {
      if (sourceBtn) {
        const prev = sourceBtn.textContent;
        sourceBtn.textContent = `COPIED: ${code}`;
        clearTimeout(_matchIdCopyTimer);
        _matchIdCopyTimer = setTimeout(() => { updateMatchIdWatermark(); }, 1600);
        if (!prev) updateMatchIdWatermark();
      }
      showHint(`Copied Match ID: ${code}`, 2200);
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(finish).catch(() => finish());
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (e) {}
      finish();
    }
  }

  function updateMatchIdWatermark() {
    const isCoop = !!(Net && Net.isCoop && Net.isCoop() && Net.roomCode);
    const inMatch = isCoop && (
      state === 'opening' || state === 'play' || state === 'paused' ||
      state === 'spectate' || state === 'dying' || state === 'dead' ||
      state === 'replay' || state === 'ending' || state === 'credits'
    );
    document.body.classList.toggle('in-coop-match', inMatch);
    const pauseEl = $('pause');
    const copyable = inMatch && !!(
      coopMenuOpen ||
      state === 'paused' ||
      (pauseEl && pauseEl.classList.contains('active')) ||
      (LO.admin && LO.admin.open)
    );
    document.body.classList.toggle('match-id-copyable', copyable);
    const wm = $('coop-match-id');
    if (wm) wm.textContent = isCoop ? `ID: ${Net.roomCode}` : 'ID: -----';
    const pm = $('pause-match-id');
    if (pm) pm.textContent = isCoop ? `MATCH ID: ${Net.roomCode}  [COPY]` : '';
  }

  function handleCoopForceExit(reason) {
    const msg = reason || 'Disconnected from match.';
    resetAfkActivity();
    afkKicking = false;
    clearChatLogs();
    updateVoiceUI();
    if (LO.admin && LO.admin.open && LO.admin.closePanel) LO.admin.closePanel(true);
    if (state !== 'title' && state !== 'gate') {
      goTitle();
    } else {
      hideAllScreens();
      show('title');
      document.body.classList.remove('in-coop', 'in-coop-match', 'match-id-copyable', 'spectating');
      updateMatchIdWatermark();
    }
    showHint(msg, 6500);
    const js = $('coop-join-status');
    if (js) {
      js.textContent = msg;
      js.classList.add('err');
      js.style.color = '';
    }
  }

  function updateAfkTracker(dt) {
    if (!Net || !Net.isCoop || !Net.isCoop()) {
      resetAfkActivity();
      _afkTrackInit = false;
      afkKicking = false;
      return;
    }
    if (afkKicking) return;
    if (isAfkPausedState()) {
      afkLastActivityAt = Date.now();
      setAfkBanner(false);
      return;
    }
    if (state === 'play' && player && !coopMenuOpen) {
      if (!_afkTrackInit) {
        _afkLastPos.copy(player.pos);
        _afkLastYaw = player.yaw || 0;
        _afkLastPitch = player.pitch || 0;
        _afkTrackInit = true;
      } else {
        const movedDist = _afkLastPos.distanceTo(player.pos);
        const lookDelta = Math.abs((player.yaw || 0) - _afkLastYaw) + Math.abs((player.pitch || 0) - _afkLastPitch);
        const ks = player.keys || {};
        const keyHeld = !!(ks.KeyW || ks.KeyA || ks.KeyS || ks.KeyD || ks.ArrowUp || ks.ArrowDown || ks.ArrowLeft || ks.ArrowRight || ks.Space || ks.ShiftLeft || ks.ShiftRight || ks.KeyE || ks.KeyF || ks.KeyG || ks.KeyQ);
        const touchActive = !!(LO.touchStick && (Math.abs(LO.touchStick.x) > 0.05 || Math.abs(LO.touchStick.y) > 0.05)) || !!LO.touchHold;
        const gpActive = !!(LO.gamepadStick && (Math.abs(LO.gamepadStick.x) > 0.05 || Math.abs(LO.gamepadStick.y) > 0.05)) || !!LO.gamepadHold;
        _afkLastPos.copy(player.pos);
        _afkLastYaw = player.yaw || 0;
        _afkLastPitch = player.pitch || 0;
        if (movedDist > 0.0025 || lookDelta > 0.0015 || keyHeld || touchActive || gpActive) {
          resetAfkActivity();
        }
      }
    } else {
      _afkTrackInit = false;
    }

    checkAfkTimeout();
  }

  function sanitizeCallsign(raw) {
    return String(raw || '').replace(/[^\w \-\.]/g, '').trim().slice(0, 16);
  }
  function loadSavedCallsign() {
    try { return sanitizeCallsign(localStorage.getItem(CALLSIGN_KEY) || ''); } catch (e) { return ''; }
  }
  function saveCallsign(raw) {
    const clean = sanitizeCallsign(raw);
    try {
      if (clean) localStorage.setItem(CALLSIGN_KEY, clean);
      else localStorage.removeItem(CALLSIGN_KEY);
    } catch (e) { /* storage unavailable */ }
    return clean;
  }
  function syncCallsignInputs(val, exceptEl) {
    const clean = sanitizeCallsign(val);
    const jEl = $('coop-name-join');
    const lEl = $('coop-name-lobby');
    if (jEl && jEl !== exceptEl) jEl.value = clean;
    if (lEl && lEl !== exceptEl) lEl.value = clean;
  }
  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function appendChatMessage(msg) {
    if (!msg || !msg.text) return;
    const html = `<span class="chat-name" style="color:${escHtml(msg.color || '#4a78a8')}">${escHtml(msg.name || 'Investigator')}${msg.dead ? '<span class="chat-dead-tag">[DEAD]</span>' : ''}:</span> <span class="chat-text">${escHtml(msg.text)}</span>`;
    ['lobby-chat-log', 'hud-chat-log'].forEach(logId => {
      const log = $(logId);
      if (!log) return;
      const line = document.createElement('div');
      line.className = 'chat-line' + (msg.dead ? ' dead' : '');
      line.innerHTML = html;
      log.appendChild(line);
      while (log.children.length > 40) log.removeChild(log.firstChild);
      log.scrollTop = log.scrollHeight;
    });
    const hudChat = $('coop-chat');
    if (hudChat) {
      hudChat.classList.add('has-new');
      clearTimeout(chatFadeTimer);
      chatFadeTimer = setTimeout(() => {
        const el = $('coop-chat');
        if (el && !chatOpen) el.classList.remove('has-new');
      }, 7500);
    }
  }
  function clearChatLogs() {
    chatOpen = false;
    clearTimeout(chatFadeTimer);
    ['lobby-chat-log', 'hud-chat-log'].forEach(logId => {
      const log = $(logId);
      if (log) log.innerHTML = '';
    });
    const hudChat = $('coop-chat');
    if (hudChat) hudChat.classList.remove('open', 'has-new');
    const cBtn = $('hud-chat-btn');
    if (cBtn) cBtn.classList.remove('active');
    const hi = $('hud-chat-input');
    if (hi) { hi.value = ''; hi.blur(); }
    const li = $('lobby-chat-input');
    if (li) li.value = '';
  }
  function openChat() {
    if (chatOpen || bmtNoteOpen || !Net || !Net.isCoop() || coopMenuOpen || (LO.admin && LO.admin.open)) return;
    if (state !== 'play' && state !== 'spectate') return;
    chatOpen = true;
    if (player && player.keys) {
      Object.keys(player.keys).forEach(k => { player.keys[k] = false; });
    }
    if (player) player.enabled = false;
    const box = $('coop-chat');
    if (box) box.classList.add('open', 'has-new');
    const cBtn = $('hud-chat-btn');
    if (cBtn) cBtn.classList.add('active');
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    const inp = $('hud-chat-input');
    if (inp) setTimeout(() => { if (chatOpen) inp.focus(); }, 0);
  }
  function closeChat(refocusPlay) {
    if (!chatOpen) return;
    chatOpen = false;
    const box = $('coop-chat');
    if (box) box.classList.remove('open');
    const cBtn = $('hud-chat-btn');
    if (cBtn) cBtn.classList.remove('active');
    const inp = $('hud-chat-input');
    if (inp && document.activeElement === inp) inp.blur();
    if (refocusPlay && state === 'play' && !coopMenuOpen && !(LO.admin && LO.admin.open)) {
      if (player) player.enabled = true;
      lockPointer();
    }
  }
  function voiceKeyLabel() {
    return (LO.Settings && LO.Settings.formatKeyCode)
      ? LO.Settings.formatKeyCode(S.toggleVoiceKey || 'KeyX')
      : 'X';
  }

  function syncVoiceKeybindLabels() {
    const kLabel = voiceKeyLabel();
    const cell = $('keybind-voice-cell');
    if (cell) cell.textContent = kLabel;
    const chatHint = $('hud-chat-hint');
    if (chatHint) chatHint.innerHTML = `[T] / [Enter] Chat &nbsp;·&nbsp; [${escHtml(kLabel)}] Mic`;
    if (LO.Settings && LO.Settings.getKeybind && LO.Settings.formatKeyCode) {
      const f = a => LO.Settings.formatKeyCode(LO.Settings.getKeybind(a));
      const setTxt = (id, t) => { const el = $(id); if (el) el.textContent = t; };
      setTxt('kb-tbl-move', `${f('moveForward')} ${f('moveLeft')} ${f('moveBack')} ${f('moveRight')}`);
      setTxt('kb-tbl-sprint', f('sprint'));
      setTxt('kb-tbl-jump', f('jump'));
      setTxt('kb-tbl-crouch', `${f('crouch')} / Ctrl`);
      setTxt('kb-tbl-flash', f('flashlight'));
      setTxt('kb-tbl-cam', f('camera'));
      setTxt('kb-tbl-use', f('interact'));
      setTxt('kb-tbl-items', `${f('slotBattery')} / ${f('slotBandage')} / ${f('slotFlare')}`);
      setTxt('kb-tbl-nvg', f('nvg'));
      setTxt('kb-tbl-nvgf', f('nvgFlash'));
      setTxt('kb-tbl-trk', f('motionTracker'));
      setTxt('kb-tbl-adr', f('adrenaline'));
      setTxt('kb-tbl-rock', f('throwRock'));
      setTxt('kb-tbl-map', `${f('map')} / Tab`);
      if (LO.Settings.SLOT_META) {
        Object.keys(LO.Settings.SLOT_META).forEach(id => {
          const m = LO.Settings.SLOT_META[id];
          const kLbl = f(m.keyAction);
          setTxt(m.keyId, kLbl);
          const slEl = $(m.domId);
          if (slEl && m.titleBase) slEl.title = `${m.titleBase} [${kLbl}]`;
        });
      } else {
        setTxt('item-key-trk', f('motionTracker'));
        setTxt('item-key-adr', f('adrenaline'));
      }
      applyItemSlotOrder();
    }
  }

  function updateVoiceUI() {
    syncVoiceKeybindLabels();
    const inCoop = !!(Net && Net.isCoop());
    document.body.classList.toggle('in-coop', inCoop);
    const lBtn = $('lobby-mic-btn');
    const lStat = $('lobby-mic-status');
    const hBtn = $('hud-mic-btn');
    const hChatBtn = $('hud-chat-btn');
    if (hChatBtn) hChatBtn.textContent = LO.isTouch ? 'CHAT' : '[T] CHAT';
    if (!inCoop || !Net) return;

    const on = !!Net.voiceEnabled;
    const forceMuted = !!(Net.adminForceMuted || Net.globalMute);
    const muted = !!(Net.micMuted || forceMuted);
    const talking = !!(on && !muted && Net.localSpeaking);
    const kLabel = voiceKeyLabel();

    if (lBtn) {
      lBtn.textContent = forceMuted ? 'ADMIN MUTED' : (!on ? (muted ? 'ENABLE MIC (MUTED)' : 'ENABLE MIC') : muted ? 'MIC MUTED' : 'MIC LIVE');
      lBtn.classList.toggle('live', on && !muted);
      lBtn.classList.toggle('muted', muted);
      lBtn.classList.toggle('talking', talking);
    }
    if (lStat) {
      if (Net.voiceError) {
        lStat.textContent = Net.voiceError;
        lStat.className = 'coop-mic-status err';
      } else if (forceMuted) {
        lStat.textContent = Net.globalMute
          ? 'GLOBAL MUTE ACTIVE — Admin has muted all microphones'
          : 'Your microphone has been muted by Admin';
        lStat.className = 'coop-mic-status err';
      } else if (!on) {
        lStat.textContent = muted
          ? `Mic muted globally ([${kLabel}] to unmute) — teammates cannot hear you`
          : `Voice off — press [${kLabel}] or click Enable Mic to talk`;
        lStat.className = 'coop-mic-status';
      } else if (muted) {
        lStat.textContent = `Microphone muted ([${kLabel}] to unmute) — teammates cannot hear you`;
        lStat.className = 'coop-mic-status';
      } else if (talking) {
        lStat.textContent = 'Transmitting voice to squad...';
        lStat.className = 'coop-mic-status talking';
      } else {
        lStat.textContent = S.disableVoiceAttenuation
          ? 'Microphone live — constant voice volume active (no 3D attenuation)'
          : 'Microphone live — 3D proximity voice active';
        lStat.className = 'coop-mic-status';
      }
    }
    if (hBtn) {
      const pfx = LO.isTouch ? '' : `[${kLabel}] `;
      hBtn.textContent = forceMuted ? (Net.globalMute ? 'GLOBAL MUTE' : 'ADMIN MUTED') : (!on ? (muted ? pfx + 'MIC MUTED' : pfx + 'MIC OFF') : muted ? (pfx + 'MIC MUTED') : (pfx + 'MIC LIVE'));
      hBtn.classList.toggle('live', on && !muted);
      hBtn.classList.toggle('muted', muted);
      hBtn.classList.toggle('talking', talking);
    }

    const rosterEl = $('coop-roster');
    if (rosterEl && Net.getVoiceState) {
      rosterEl.querySelectorAll('.coop-slot[data-pid]').forEach(slot => {
        const pid = slot.getAttribute('data-pid');
        if (!pid) return;
        const m = rosterMicMeta(Net.getVoiceState(pid));
        slot.classList.toggle('talking', m.state === 'talking');
        const speakIco = slot.querySelector('.coop-speak-ico');
        if (speakIco && speakIco.dataset.vstate !== m.state) {
          speakIco.dataset.vstate = m.state;
          speakIco.className = 'coop-speak-ico ' + m.cls;
          speakIco.title = m.title;
          speakIco.setAttribute('aria-label', m.title);
        }
        const pill = slot.querySelector('.coop-mic-pill');
        if (pill && pill.dataset.vstate !== m.state) {
          pill.dataset.vstate = m.state;
          pill.className = 'coop-mic-pill ' + m.cls;
          pill.title = m.title;
          pill.innerHTML = m.html;
        }
      });
    }
    updatePingUI();
  }
  function pingQuality(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return 'wait';
    if (ms < 80) return 'good';
    if (ms <= 160) return 'mid';
    return 'poor';
  }
  function updatePingUI() {
    const info = (Net && Net.getPingInfo) ? Net.getPingInfo() : { isHost: false, pingMs: null, maxClientPing: null, quality: 'none' };
    const inCoop = !!(Net && Net.isCoop && Net.isCoop());
    let text = '-- ms';
    let cls = 'wait';
    let title = 'Connection latency to host';
    if (!inCoop) {
      text = '-- ms';
      cls = 'wait';
    } else if (info.isHost) {
      if (typeof info.maxClientPing === 'number') {
        text = `HOST · ${info.maxClientPing} ms`;
        cls = pingQuality(info.maxClientPing);
        title = `Hosting room (highest squad ping: ${info.maxClientPing} ms)`;
      } else {
        text = 'HOST';
        cls = 'host';
        title = 'You are hosting this room';
      }
    } else if (typeof info.pingMs === 'number') {
      text = `${info.pingMs} ms`;
      cls = pingQuality(info.pingMs);
      title = `Round-trip latency to host: ${info.pingMs} ms`;
    } else {
      text = '... ms';
      cls = 'wait';
      title = 'Measuring latency to host...';
    }

    const lPill = $('coop-lobby-ping');
    const lVal = $('coop-lobby-ping-val');
    if (lPill) { lPill.className = 'coop-ping-pill ' + cls; lPill.title = title; }
    if (lVal) lVal.textContent = text;

    const hBadge = $('hud-ping-badge');
    const hVal = $('hud-ping-val');
    if (hBadge) { hBadge.className = 'hud-ping-badge ' + cls; hBadge.title = title; }
    if (hVal) hVal.textContent = text;

    const rosterEl = $('coop-roster');
    if (rosterEl && Net && Array.isArray(Net.players)) {
      rosterEl.querySelectorAll('.coop-slot[data-pid]').forEach(slot => {
        const pid = slot.getAttribute('data-pid');
        const tag = slot.querySelector('.coop-ping-tag');
        if (!tag || !pid) return;
        const p = Net.getPlayer ? Net.getPlayer(pid) : null;
        if (!p || p.id === 'host') {
          tag.style.display = 'none';
          return;
        }
        if (typeof p.ping === 'number' && isFinite(p.ping)) {
          const q = pingQuality(p.ping);
          tag.style.display = '';
          tag.className = 'coop-ping-tag ' + q;
          tag.textContent = `${p.ping} ms`;
          tag.title = `Latency to host: ${p.ping} ms`;
        } else {
          tag.style.display = '';
          tag.className = 'coop-ping-tag';
          tag.textContent = '-- ms';
          tag.title = 'Measuring latency...';
        }
      });
    }
  }
  const MIC_ON_SVG = '<svg class="coop-mic-ico" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.92V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.08A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0Z"/></svg>';
  const MIC_OFF_SVG = '<svg class="coop-mic-ico" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.92V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.08A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0Z"/><line x1="3" y1="3" x2="21" y2="21" stroke="#0b0b0e" stroke-width="4.2" stroke-linecap="round"/><line x1="3" y1="3" x2="21" y2="21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const SPEAK_ICO_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path class="spk-body" fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3Z"/><path class="spk-w1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" d="M15.4 8.6a4.8 4.8 0 0 1 0 6.8"/><path class="spk-w2" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" d="M18.3 5.7a8.8 8.8 0 0 1 0 12.6"/><line class="spk-slash" x1="3.5" y1="3.5" x2="20.5" y2="20.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  function rosterMicMeta(vs) {
    if (!vs || !vs.hasMic) {
      return {
        state: 'off',
        cls: 'off',
        title: 'Proximity voice disabled',
        html: MIC_OFF_SVG + '<span>VOICE OFF</span>',
      };
    }
    if (vs.muted) {
      return {
        state: 'muted',
        cls: 'muted',
        title: 'Microphone muted',
        html: MIC_OFF_SVG + '<span>MUTED</span>',
      };
    }
    if (vs.speaking) {
      return {
        state: 'talking',
        cls: 'talking',
        title: 'Speaking',
        html: MIC_ON_SVG + '<span>TALKING</span>',
      };
    }
    return {
      state: 'live',
      cls: 'live',
      title: 'Proximity voice enabled',
      html: MIC_ON_SVG + '<span>MIC ON</span>',
    };
  }
  function syncHideSpotOccupation(id, hidden, hideSpotIdx, rp) {
    const spots = world && world.hideSpots;
    if (!spots) return;
    const prevIdx = rp ? rp._occupiedHideIdx : -1;
    if (prevIdx !== undefined && prevIdx >= 0 && spots[prevIdx] && spots[prevIdx]._occupiedBy === id) {
      if (!hidden || prevIdx !== hideSpotIdx) spots[prevIdx]._occupiedBy = null;
    }
    const nextIdx = (hidden && hideSpotIdx !== undefined && hideSpotIdx >= 0 && spots[hideSpotIdx]) ? hideSpotIdx : -1;
    if (nextIdx >= 0) spots[nextIdx]._occupiedBy = id;
    if (rp) rp._occupiedHideIdx = nextIdx;
  }
  function clearAllHideOccupancy() {
    if (world && world.hideSpots) {
      for (let i = 0; i < world.hideSpots.length; i++) world.hideSpots[i]._occupiedBy = null;
    }
    remotePlayers.forEach(rp => { rp._occupiedHideIdx = -1; });
  }

  window.addEventListener('keydown', (e) => {
    if (state !== 'spectate' || coopMenuOpen || chatOpen) return;
    if (e.code === 'KeyV') {
      spectateFreePos = null;
      spectateFirstPerson = !spectateFirstPerson;
      updateSpectateLabel();
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'ArrowRight') {
      const step = (e.code === 'KeyA' || e.code === 'ArrowLeft') ? -1 : 1;
      cycleSpectate(step);
    }
  });
  const SYNC_INTERVAL = 0.05; // 20 Hz (50 ms)
  const V = () => LO.ver ? LO.ver() : { hint: true, darkLight: true, tenant: true, sirenFast: true, health: true, silent: true, wind: true, windStillness: true, rocks: true, echo: true, moths: true, exposure: true, deathRoom: true, tenantBlind: true, fastDeathAllowed: true, sneaky: true, fastone: true, sirenSmash: true, fastoneV2: true, staminaBuff: true, flashSway: true, dynamicSubs: true, proximityAmbient: true, richInteriors: true, cleanSubs: true, extBirdsong: true, envShake: true, forestBirds: true, birdFade: true, forestRing: true, echoClosePause: true, townMap: true, hazards: true, perfOpt276: true, reverb: true, v285: true };
  const MORSE_MAP = {
    H: '....', E: '.', L: '.-..', P: '.--.',
    R: '.-.', U: '..-', N: '-.',
  };
  function syncDeathArchiveHint() {
    const el = $('death-archive-hint');
    if (!el) return;
    const active = state === 'dead' && deathShown && V().deathRoom && V().v285 && !!deathRoom;
    el.classList.toggle('show', active);
    const arch = !!(active && deathRoom && deathRoom.archiveMode);
    el.classList.toggle('archive-on', arch);
    el.textContent = arch
      ? 'ARCHIVE REEL ACTIVE: CASE FILE #04 — CLICK TV OR [V] TO RETURN'
      : 'CLICK CRT TV OR PRESS [V] TO SWAP ARCHIVE REEL';
  }
  function queueWaterTowerMorse(phrase) {
    if (!world || !world.waterTowerBeacon || !V().v285) return;
    const text = String(phrase || 'HELP RUN').toUpperCase();
    const q = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === ' ') { q.push([false, 0.55]); continue; }
      const code = MORSE_MAP[ch];
      if (!code) continue;
      for (let j = 0; j < code.length; j++) {
        q.push([true, code[j] === '-' ? 0.42 : 0.15]);
        q.push([false, 0.14]);
      }
      q.push([false, 0.28]);
    }
    q.push([false, 0.4]);
    waterTowerMorseQueue = q;
    waterTowerMorseTimer = 0;
  }
  function updateWaterTowerMorse(dt) {
    if (!world || !world.waterTowerBeacon) return;
    if (!waterTowerMorseQueue.length) return;
    waterTowerMorseTimer -= dt;
    if (waterTowerMorseTimer <= 0) {
      const next = waterTowerMorseQueue.shift();
      const lit = !!next[0];
      waterTowerMorseTimer = next[1] || 0.15;
      world.waterTowerBeacon.setLit(lit);
      if (lit && A.easterMorseBlink) A.easterMorseBlink(world.waterTowerBeacon.pos);
    }
  }
  function updateCorkboardEasterEgg() {
    if (corkboardStalked || !V().v285 || !world || !world.corkboardPoster) return;
    if (evidenceCount >= 4) {
      corkboardStalked = true;
      world.corkboardPoster.setStalked(true);
    }
  }
  function updateGateRadioEasterEgg(dt) {
    if (state !== 'play' || !V().v285 || endingQueued || !world || !world.gateZone || !player) {
      if (gateRadioActive) {
        gateRadioActive = false;
        A.stopGateRadio && A.stopGateRadio(true);
      }
      gateQuietTime = 0;
      return;
    }
    const gz = world.gateZone;
    const d = Math.hypot(player.pos.x - gz.x, player.pos.z - gz.z);
    const quiet = d <= gz.radius && !player.flashOn && !player.hidden && Math.hypot(player.vel.x, player.vel.z) < 0.45;
    if (quiet) {
      if (!gateRadioDone && !gateRadioActive) {
        gateQuietTime += dt;
        if (gateQuietTime >= 30) {
          gateRadioActive = true;
          gateRadioDone = true;
          A.startGateRadio && A.startGateRadio(gz.radioPos);
          showHint('Faint 80s AM radio static drifts across the closed highway...', 4200);
        }
      }
    } else {
      gateQuietTime = 0;
      if (gateRadioActive) {
        gateRadioActive = false;
        A.stopGateRadio && A.stopGateRadio(true);
      }
    }
  }
  function resetEasterEggs() {
    gateQuietTime = 0;
    if (gateRadioActive) A.stopGateRadio && A.stopGateRadio(true);
    gateRadioActive = false;
    gateRadioDone = false;
    waterTowerMorseQueue = [];
    waterTowerMorseTimer = 0;
    corkboardStalked = false;
    if (world && world.waterTowerBeacon) world.waterTowerBeacon.setLit(false);
    if (world && world.corkboardPoster) world.corkboardPoster.setStalked(false);
    if (world && world.sheriffRadio) {
      world.sheriffRadio.interactCount = 0;
      world.sheriffRadio.used = false;
      world.sheriffRadio.playing = false;
      if (world.sheriffRadio.ledMat) world.sheriffRadio.ledMat.color.setHex(0x4a2018);
    }
  }
  // ---- hint system: unlocks after 3 minutes without finding evidence ----
  const HINT_DELAY = 180;
  let lastEvidenceTime = 0, hintUntil = 0, hintTarget = null;
  function hintReady() { return V().hint && state === 'play' && !endingQueued && gameTime - lastEvidenceTime >= HINT_DELAY; }
  function useHint() {
    if (!V().hint) return;
    if (!hintReady()) {
      if (state === 'play') showHint('Keep looking. A hint unlocks after 3 minutes without finding evidence.');
      return;
    }
    // closest piece of evidence that hasn't been photographed yet
    let best = null, bd = Infinity;
    world.evidence.forEach(e => {
      if (e.found) return;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (d < bd) { bd = d; best = e; }
    });
    if (!best) return;
    hintTarget = best;
    hintUntil = Infinity;              // stays up until that piece is photographed
    lastEvidenceTime = gameTime;           // next hint needs another 3 minutes
    A.pickup();
  }
  LO.useHint = useHint;
  let _hcHintDisp = '', _hcHintMode = '', _hcHintDeg = 9999, _hcHintLbl = '';
  function getCompassTarget() {
    if (!player || !player.pos || !world || state !== 'play') return null;
    // 1. Downed co-op teammate (highest urgency)
    if (Net && Net.isCoop && Net.isCoop() && Array.isArray(Net.players)) {
      let bestMate = null, bestD = Infinity;
      for (let i = 0; i < Net.players.length; i++) {
        const p = Net.players[i];
        if (!p || p.left || p.hiddenAdmin || p.alive === false || p.id === Net.localId) continue;
        const rp = remotePlayers.get(p.id);
        const isDown = !!(p.downed || (rp && rp.downed));
        if (!isDown || !rp || !rp.pos) continue;
        const d = Math.hypot(rp.pos.x - player.pos.x, rp.pos.z - player.pos.z);
        if (d < bestD) { bestD = d; bestMate = { p, rp, d }; }
      }
      if (bestMate) {
        const nm = String(bestMate.p.name || 'TEAMMATE').toUpperCase();
        const bl = Math.max(0, Math.ceil(bestMate.p.bleedout || 0));
        return {
          mode: 'downed',
          x: bestMate.rp.pos.x,
          z: bestMate.rp.pos.z,
          label: bl > 0 ? `REVIVE ${nm} · ${bl}s — ${Math.round(bestMate.d)} m` : `REVIVE ${nm} — ${Math.round(bestMate.d)} m`,
        };
      }
    }
    // 2. White Patrol Car during evacuation
    if (V().extendedMission && mission.phase === 'evacuate' && world.evacCar && world.evacCar.pos) {
      const ex = world.evacCar.pos.x, ez = world.evacCar.pos.z;
      const d = Math.hypot(ex - player.pos.x, ez - player.pos.z);
      return { mode: 'evac', x: ex, z: ez, label: `WHITE CAR — ${Math.round(d)} m` };
    }
    // 3. Key post-evidence steps so new players never miss generators, dish, or tower
    if (V().extendedMission && evidenceCount >= EVIDENCE_NEEDED) {
      if (mission.phase === 'gather') {
        if (gensCount() < 3 && Array.isArray(world.generators)) {
          let bg = null, bd = Infinity;
          for (let i = 0; i < world.generators.length; i++) {
            const g = world.generators[i];
            if (!g || g.active || !g.pos) continue;
            const d = Math.hypot(g.pos.x - player.pos.x, g.pos.z - player.pos.z);
            if (d < bd) { bd = d; bg = g; }
          }
          if (bg) return { mode: 'obj', x: bg.pos.x, z: bg.pos.z, label: `GENERATOR — ${Math.round(bd)} m` };
        } else if (world.cellTower && world.cellTower.pos) {
          const tx = world.cellTower.pos.x, tz = world.cellTower.pos.z;
          const d = Math.hypot(tx - player.pos.x, tz - player.pos.z);
          if (d > 9) return { mode: 'obj', x: tx, z: tz, label: `CELL TOWER — ${Math.round(d)} m` };
        }
      } else if (mission.phase === 'uploading' && isUploadStalledForDish()) {
        if (!mission.dishTaken && !mission.dishInstalled && world.satelliteDish && world.satelliteDish.pos) {
          const sx = world.satelliteDish.pos.x, sz = world.satelliteDish.pos.z;
          const d = Math.hypot(sx - player.pos.x, sz - player.pos.z);
          return { mode: 'obj', x: sx, z: sz, label: `SATELLITE DISH — ${Math.round(d)} m` };
        } else if (world.cellTower && world.cellTower.pos) {
          const tx = world.cellTower.pos.x, tz = world.cellTower.pos.z;
          const d = Math.hypot(tx - player.pos.x, tz - player.pos.z);
          return { mode: 'obj', x: tx, z: tz, label: `CELL TOWER — ${Math.round(d)} m` };
        }
      }
    }
    // 4. Manual 3-minute evidence hint
    if (hintTarget && hintTarget.found) hintTarget = null;
    if (hintTarget) {
      let best = hintTarget, bd = Math.hypot(hintTarget.pos.x - player.pos.x, hintTarget.pos.z - player.pos.z);
      const cur = bd;
      world.evidence.forEach(e => {
        if (e.found) return;
        const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
        if (d < bd) { bd = d; best = e; }
      });
      if (best !== hintTarget && cur - bd > 20) hintTarget = best;
      const dx = hintTarget.pos.x - player.pos.x, dz = hintTarget.pos.z - player.pos.z;
      return { mode: 'hint', x: hintTarget.pos.x, z: hintTarget.pos.z, label: `${hintTarget.name} — ${Math.round(Math.hypot(dx, dz))} m` };
    }
    return null;
  }
  function updateHintUI() {
    const btn = hudEl('hintBtn', () => $('hint-btn'));
    const tb = hudEl('touchHintBtn', () => $('t-hint'));
    const showEvHintBtn = !!V().hint;
    if (btn) {
      const wantB = showEvHintBtn ? '' : 'none';
      if (btn.style.display !== wantB) btn.style.display = wantB;
    }
    if (tb) {
      const wantTb = showEvHintBtn ? '' : 'none';
      if (tb.style.display !== wantTb) tb.style.display = wantTb;
    }
    if (showEvHintBtn) {
      const ready = hintReady();
      if (btn) btn.classList.toggle('ready', ready);
      const txt = ready
        ? (LO.isTouch ? 'HINT' : 'HINT [H]')
        : (() => {
          const left = Math.max(0, Math.ceil(HINT_DELAY - (gameTime - lastEvidenceTime)));
          return `HINT ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        })();
      if (btn && btn.textContent !== txt) btn.textContent = txt;
      if (tb) {
        if (tb.textContent !== txt) tb.textContent = txt;
        tb.classList.toggle('on', ready);
      }
    }
    const box = hudEl('hintArrow', () => $('hint-arrow'));
    if (!box) return;
    const tgt = getCompassTarget();
    const disp = tgt ? 'block' : 'none';
    if (disp !== _hcHintDisp) { _hcHintDisp = disp; box.style.display = disp; }
    if (!tgt) return;
    if (tgt.mode !== _hcHintMode) {
      _hcHintMode = tgt.mode;
      box.classList.toggle('compass-downed', tgt.mode === 'downed');
      box.classList.toggle('compass-evac', tgt.mode === 'evac');
      box.classList.toggle('compass-obj', tgt.mode === 'obj');
    }
    const dx = tgt.x - player.pos.x, dz = tgt.z - player.pos.z;
    const deg = Math.round(-(Math.atan2(-dx, -dz) - player.yaw) * 180 / Math.PI);
    if (deg !== _hcHintDeg) {
      _hcHintDeg = deg;
      const needle = hudEl('hintNeedle', () => $('hint-needle'));
      if (needle) needle.style.transform = `rotate(${deg}deg)`;
    }
    if (tgt.label !== _hcHintLbl) {
      _hcHintLbl = tgt.label;
      const lbl = hudEl('hintLabel', () => $('hint-label'));
      if (lbl) lbl.textContent = tgt.label;
    }
  }
  const seenHints = {};

  // ============================================================
  //  RENDERER / SCENE
  // ============================================================
  let _isSoftwareGl = false;
  let _builtWorldQuality = null;
  let _builtWorldSeed = null;
  let _builtWorldEvSeed = null;
  let _builtWorldVer = null;
  let _worldPristine = false;
  let pendingRunSeed = null;
  let pendingEvSeed = null;
  let _titleCulledActive = false;
  let _lastTitleShotId = null;

  function ensurePendingRunSeeds(forceNew) {
    if (forceNew || pendingRunSeed === null || pendingRunSeed === undefined) {
      pendingRunSeed = (Math.random() * 0x7fffffff) | 0;
      pendingEvSeed = (Math.random() * 0x7fffffff) | 0;
    } else if (pendingEvSeed === null || pendingEvSeed === undefined) {
      pendingEvSeed = (Math.random() * 0x7fffffff) | 0;
    }
  }

  let _builtRendererAntialias = null;
  let _builtRendererShadows = null;
  const ULTRA_OVERRIDES = {
    quality: 'ultra',
    renderScale: 1.0,
    shadows: 'high',
    antialias: true,
    textures: 'high',
    viewDistance: 'far',
    lighting: 'full',
  };
  function worldBuildTier() {
    if (S.quality === 'potato' || S.quality === 'low' || S.textures === 'low' || S.lighting === 'simple' || S.viewDistance === 'near') {
      return `${S.quality === 'potato' ? 'potato' : 'low'}|${S.textures}|${S.lighting}|${S.viewDistance}`;
    }
    return 'full';
  }
  function currentQualitySig() {
    return worldBuildTier();
  }
  function ultraQualitySig() {
    return withEffectiveSettings(true, worldBuildTier);
  }
  function withEffectiveSettings(useUltra, fn) {
    if (!useUltra) return fn();
    const saved = {};
    const keys = Object.keys(ULTRA_OVERRIDES);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      saved[k] = S[k];
      S[k] = ULTRA_OVERRIDES[k];
    }
    try {
      return fn();
    } finally {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        S[k] = saved[k];
      }
    }
  }
  let _glContextLost = false;
  let _glRenderErrors = 0;
  let _crashBannerEl = null;

  function useTitleUltra() {
    return S.quality !== 'potato' && S.quality !== 'low';
  }
  function isGlReady() {
    if (!renderer || _glContextLost) return false;
    try {
      const gl = renderer.getContext && renderer.getContext();
      if (!gl || (gl.isContextLost && gl.isContextLost())) return false;
      return true;
    } catch (e) {
      return false;
    }
  }
  function hideCrashBanner() {
    if (_crashBannerEl) _crashBannerEl.style.display = 'none';
  }
  function showCrashBanner(title, detail, offerPotato) {
    try {
      if (!_crashBannerEl) {
        const el = document.createElement('div');
        el.id = 'lo-crash-banner';
        el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(5,7,10,0.92);color:#e8eaed;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;';
        el.innerHTML =
          '<div style="max-width:460px;width:100%;background:#12161d;border:1px solid #2e3744;border-radius:10px;padding:22px 24px;box-shadow:0 20px 60px rgba(0,0,0,0.65);text-align:left;">' +
            '<h2 id="lo-crash-title" style="margin:0 0 8px;font-size:20px;color:#ff8f7a;"></h2>' +
            '<p id="lo-crash-detail" style="margin:0 0 18px;font-size:13px;line-height:1.45;color:#c2cad4;word-break:break-word;"></p>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap;">' +
              '<button id="lo-crash-potato" type="button" style="background:#2b6cb0;color:#fff;border:0;border-radius:6px;padding:9px 14px;font-size:13px;font-weight:600;cursor:pointer;">Reload in Potato Mode</button>' +
              '<button id="lo-crash-reload" type="button" style="background:#2d3748;color:#e2e8f0;border:0;border-radius:6px;padding:9px 14px;font-size:13px;cursor:pointer;">Reload Page</button>' +
              '<button id="lo-crash-dismiss" type="button" style="background:transparent;color:#9aa4b2;border:1px solid #394454;border-radius:6px;padding:9px 14px;font-size:13px;cursor:pointer;">Dismiss</button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(el);
        const pBtn = el.querySelector('#lo-crash-potato');
        const rBtn = el.querySelector('#lo-crash-reload');
        const dBtn = el.querySelector('#lo-crash-dismiss');
        if (pBtn) pBtn.onclick = () => {
          try { if (LO.Settings && LO.Settings.set) LO.Settings.set('quality', 'potato'); } catch (e) {}
          location.reload();
        };
        if (rBtn) rBtn.onclick = () => location.reload();
        if (dBtn) dBtn.onclick = () => hideCrashBanner();
        _crashBannerEl = el;
      }
      const tEl = _crashBannerEl.querySelector('#lo-crash-title');
      const dEl = _crashBannerEl.querySelector('#lo-crash-detail');
      const pEl = _crashBannerEl.querySelector('#lo-crash-potato');
      if (tEl) tEl.textContent = title || 'Graphics error';
      if (dEl) dEl.textContent = detail || 'The game ran into a graphics or memory error.';
      if (pEl) pEl.style.display = offerPotato === false ? 'none' : 'inline-block';
      _crashBannerEl.style.display = 'flex';
    } catch (e) {}
  }
  function safeRender() {
    if (!isGlReady() || !scene || !camera) return false;
    try {
      renderer.render(scene, camera);
      _glRenderErrors = 0;
      return true;
    } catch (err) {
      _glRenderErrors++;
      console.error('[render] Error:', err);
      if (_glRenderErrors >= 5) {
        _glContextLost = true;
        showCrashBanner(
          'Renderer stopped',
          'Repeated WebGL render errors occurred: ' + ((err && err.message) || String(err)),
          true
        );
      }
      return false;
    }
  }
  function releaseRenderer(r) {
    if (!r) return;
    try {
      const oldGl = r.getContext && r.getContext();
      r.dispose();
      if (oldGl) {
        const loseExt = oldGl.getExtension && oldGl.getExtension('WEBGL_lose_context');
        if (loseExt && loseExt.loseContext) loseExt.loseContext();
      }
    } catch (e) {}
    try { r.domElement && r.domElement.remove(); } catch (e) {}
  }
  function createRenderer(forceUltra) {
    const allowTitleUltra = useTitleUltra();
    const useUltra = forceUltra !== undefined ? (!!forceUltra && allowTitleUltra) : ((state === 'title' || state === 'gate') && allowTitleUltra);
    withEffectiveSettings(useUltra, () => {
      if (renderer) {
        releaseRenderer(renderer);
        renderer = null;
      }
      const attempts = [
        { antialias: !!S.antialias, powerPreference: 'high-performance', precision: 'highp' },
        { antialias: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false, precision: 'highp' },
        { antialias: false, preserveDrawingBuffer: false },
      ];
      let lastErr = null;
      for (let ai = 0; ai < attempts.length; ai++) {
        try {
          const r = new THREE.WebGLRenderer(attempts[ai]);
          const gl = r.getContext && r.getContext();
          if (gl && !(gl.isContextLost && gl.isContextLost())) {
            renderer = r;
            break;
          }
          releaseRenderer(r);
        } catch (err) {
          lastErr = err;
        }
      }
      if (!renderer) {
        _glContextLost = true;
        showCrashBanner(
          'WebGL unavailable',
          'Could not initialize 3D graphics. Close other GPU-heavy tabs or reload in Potato Mode. ' + (lastErr ? ('(' + (lastErr.message || lastErr) + ')') : ''),
          true
        );
        return;
      }
      _glContextLost = false;
      _glRenderErrors = 0;
      try {
        const gl = renderer.getContext();
        const dbg = gl && gl.getExtension && gl.getExtension('WEBGL_debug_renderer_info');
        const rName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
        _isSoftwareGl = /swiftshader|llvmpipe|softpipe|software|mesa offscreen|microsoft basic render/i.test(rName);
      } catch (e) { _isSoftwareGl = false; }
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = (!useUltra && S.quality === 'potato') ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
      renderer.shadowMap.enabled = S.shadows !== 'off';
      renderer.shadowMap.type = THREE.PCFShadowMap;
      _builtRendererAntialias = !!S.antialias;
      _builtRendererShadows = S.shadows;
      $('game-root').appendChild(renderer.domElement);
      renderer.domElement.addEventListener('click', () => {
        if (bmtNoteOpen) return;
        if (chatOpen) { closeChat(state === 'play'); return; }
        if (state === 'play' && !document.pointerLockElement && !coopMenuOpen) lockPointer();
      });
      renderer.domElement.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        _glContextLost = true;
        console.warn('[webgl] Context lost');
        showCrashBanner(
          'Graphics driver reset',
          'WebGL lost its connection to your GPU (common when graphics memory runs low or the driver resets). Try reloading in Potato Mode.',
          true
        );
      });
      renderer.domElement.addEventListener('webglcontextrestored', () => {
        _glContextLost = false;
        _glRenderErrors = 0;
        hideCrashBanner();
        applyDisplay();
        if ((state === 'title' || state === 'gate') && scene && camera) {
          safeRender();
        }
      });
    });
    if (renderer) applyDisplay();
  }

  function getBaseFogDensity() {
    const base = (LO.admin && LO.admin.noFog)
      ? 0.0001
      : (LO.admin && LO.admin.fullbright)
        ? 0.0035
        : (S.quality === 'potato' && state !== 'title' && state !== 'gate' && state !== 'ending')
          ? 0.044
          : ({ near: 0.034, medium: 0.022, far: 0.014 }[S.viewDistance] || 0.022);
    if (LO.activeRunMods && !(LO.admin && (LO.admin.noFog || LO.admin.fullbright))) {
      let dens = base;
      if (LO.activeRunMods.foggy) dens = Math.max(dens, 0.052);
      if (LO.activeRunMods.pitchBlack) dens = Math.max(dens, 0.044);
      return dens;
    }
    return base;
  }

  function applyDisplay() {
    if (!renderer) return;
    const isTitleUltra = (state === 'title' || state === 'gate') && useTitleUltra();
    withEffectiveSettings(isTitleUltra, () => {
      const shEnabled = S.shadows !== 'off';
      const shType = THREE.PCFShadowMap;
      if (renderer.shadowMap.enabled !== shEnabled || renderer.shadowMap.type !== shType) {
        renderer.shadowMap.enabled = shEnabled;
        renderer.shadowMap.type = shType;
        renderer.shadowMap.needsUpdate = true;
      }
      _builtRendererShadows = S.shadows;
      if (world && world.moonLight) {
        // Moonlight directional shadows run only for the title showcase; gameplay relies on the player spotlight shadow map
        const wantMoonShadow = isTitleUltra && !!(world._moonLightCastShadow && S.shadows === 'high');
        if (world.moonLight.castShadow !== wantMoonShadow) {
          world.moonLight.castShadow = wantMoonShadow;
          renderer.shadowMap.needsUpdate = true;
        }
      }
      if (player && player.setShadowMode) {
        player.setShadowMode(S.shadows);
      }
      if (world && world.setShadowMode) world.setShadowMode(S.shadows);
      if (siren && siren.setShadowMode) siren.setShadowMode(S.shadows);
      if (fastone && fastone.setShadowMode) fastone.setShadowMode(S.shadows);
      if (moths && moths.setShadowMode) moths.setShadowMode(S.shadows);
      if (entitiesV285 && entitiesV285.setShadowMode) entitiesV285.setShadowMode(S.shadows);
      const rawDpr = window.devicePixelRatio || 1;
      const touchCap = LO.isTouch ? (isTitleUltra ? 1.25 : 1.0) : (isTitleUltra ? 1.5 : (S.quality === 'ultra' ? 1.25 : 1.0));
      const maxDpr = touchCap;
      const capPr = (S.quality === 'potato' || S.quality === 'low' || _isSoftwareGl) ? Math.min(rawDpr, 1.0) : Math.min(rawDpr, maxDpr);
      const scaleVal = Number(S.renderScale) || 1;
      const dynMult = (!isTitleUltra && S.dynamicRes !== false) ? (_dynScaleMult || 1) : 1;
      const pr = _isSoftwareGl ? 1.0 : Math.max(0.35, Math.min(maxDpr, capPr * scaleVal * dynMult));
      const vw = Math.max(1, window.innerWidth || 1280);
      const vh = Math.max(1, window.innerHeight || 720);
      renderer.setPixelRatio(pr);
      renderer.setSize(vw, vh, false);
      const isPotato = !isTitleUltra && S.quality === 'potato';
      document.body.classList.toggle('pixelated', !isTitleUltra && S.renderScale < 0.75);
      document.body.classList.toggle('low-perf', !isTitleUltra && (S.quality === 'potato' || S.quality === 'low' || S.lighting === 'simple'));
      document.body.classList.toggle('potato-perf', isPotato);
      document.body.classList.toggle('mobile-opt', !!LO.isTouch);
      document.body.classList.toggle('hud-high-contrast', !!S.highContrastHud);
      document.body.classList.toggle('sub-large', S.subtitleSize === 'large');
      document.body.classList.toggle('sub-xl', S.subtitleSize === 'xl');
      document.body.classList.toggle('reduced-fx', !!S.reducedFlashShake);
      const wantTone = isPotato ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
      if (renderer.toneMapping !== wantTone) renderer.toneMapping = wantTone;
      renderer.toneMappingExposure = _nvgHemiSaved
        ? Math.max(1.15 * S.brightness * 1.45, 1.6)
        : 1.15 * S.brightness;
      if (camera) {
        const isLow = !isTitleUltra && S.quality === 'low';
        const wantFar = (isPotato && state !== 'ending') ? 95 : (isLow && state !== 'ending') ? 185 : 1100;
        if (camera.far !== wantFar) camera.far = wantFar;
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
      }
      if (scene && scene.fog && state !== 'ending') {
        scene.fog.density = getBaseFogDensity();
      }
      $('grain').style.display = (S.filmGrain && !isPotato) ? 'block' : 'none';
      $('vignette').style.display = (S.vignette && !isPotato) ? 'block' : 'none';
      $('fps').style.display = S.showFps ? 'block' : 'none';
    });
  }

  function applyAdminLighting() {
    if (!world || !world.hemi || !world.moonLight || !world.baseLight) return;
    if (LO.admin && LO.admin.fullbright) {
      world.hemi.intensity = 2.2;
      world.moonLight.intensity = 1.65;
    } else {
      const lightBoost = V().darkLight ? 1 : 1.45;
      const foggyHemiMult = (LO.activeRunMods && LO.activeRunMods.foggy) ? 0.52 : 1;
      const foggyMoonMult = (LO.activeRunMods && LO.activeRunMods.foggy) ? 0.42 : 1;
      const blackHemiMult = (LO.activeRunMods && LO.activeRunMods.pitchBlack) ? 0.24 : 1;
      const blackMoonMult = (LO.activeRunMods && LO.activeRunMods.pitchBlack) ? 0.16 : 1;
      world.hemi.intensity = world.baseLight.hemi * lightBoost * foggyHemiMult * blackHemiMult;
      world.moonLight.intensity = world.baseLight.moon * lightBoost * foggyMoonMult * blackMoonMult;
    }
    applyDisplay();
  }

  let _remoteRockGeo = null, _remoteRockMat = null;
  function spawnRemoteRock(msg) {
    if (!scene || !world || !msg) return;
    if (!_remoteRockGeo) _remoteRockGeo = new THREE.IcosahedronGeometry(0.11, 0);
    if (!_remoteRockMat) _remoteRockMat = new THREE.MeshStandardMaterial({ color: 0x6a645a, roughness: 0.9 });
    const mesh = new THREE.Mesh(_remoteRockGeo, _remoteRockMat);
    mesh.position.set(msg.x || 0, msg.y || 1.5, msg.z || 0);
    scene.add(mesh);
    remoteRocks.push({
      mesh,
      vx: msg.vx || 0,
      vy: msg.vy || 0,
      vz: msg.vz || 0,
      life: 6,
    });
  }
  function hitRockCol(list, py, nx, nz) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c.disabled && py < c.maxY && py > (c.minY || 0) && nx > c.minX && nx < c.maxX && nz > c.minZ && nz < c.maxZ) return true;
    }
    return false;
  }
  function updateRemoteRocks(dt) {
    if (!remoteRocks.length || !world) return;
    const W = world;
    for (let i = remoteRocks.length - 1; i >= 0; i--) {
      const r = remoteRocks[i], p = r.mesh.position;
      r.life -= dt;
      r.vy -= 13 * dt;
      const nx = p.x + r.vx * dt, nz = p.z + r.vz * dt;
      const cols = W.queryColliders ? W.queryColliders(nx, nz, 0.5) : W.colliders;
      const hit = hitRockCol(cols, p.y, nx, nz) || (W.evColliders && W.evColliders.length && hitRockCol(W.evColliders, p.y, nx, nz));
      if (hit) { r.vx *= -0.15; r.vz *= -0.15; } else { p.x = nx; p.z = nz; }
      p.y += r.vy * dt;
      r.mesh.rotation.x += 6 * dt;
      r.mesh.rotation.y += 5 * dt;
      const floorY = (W.floorHeightAt ? W.floorHeightAt(p.x, p.z, p.y) : 0) + 0.12;
      if (p.y <= floorY || r.life <= 0) {
        if (p.y <= floorY) {
          p.y = floorY;
          A.rockClack(p);
        }
        if (r.mesh.parent) r.mesh.parent.remove(r.mesh);
        remoteRocks.splice(i, 1);
      }
    }
  }

  function disposeRemotePlayers() {
    clearAllHideOccupancy();
    remotePlayers.forEach(rp => {
      if (rp && rp.dispose) rp.dispose();
    });
    remotePlayers.clear();
    for (let i = 0; i < remoteRocks.length; i++) {
      const r = remoteRocks[i];
      if (r.mesh && r.mesh.parent) r.mesh.parent.remove(r.mesh);
    }
    remoteRocks.length = 0;
  }

  function syncRemotePlayersRoster() {
    if (!Net || !Net.isCoop() || !scene || !world) return;
    const validIds = new Set();
    Net.players.forEach(p => {
      // A player who left stays in the roster for HUD/status purposes, but must
      // never get their mesh recreated by a later sync. Hidden admins never spawn a mesh.
      if (p.id === Net.localId || p.left || p.hiddenAdmin) return;
      validIds.add(p.id);
      let rp = remotePlayers.get(p.id);
      if (!rp) {
        rp = new LO.RemotePlayer(scene, world, p);
        rp._occupiedHideIdx = -1;
        if (world.spawn) {
          rp.pos.copy(world.spawn);
          rp.targetPos.copy(world.spawn);
        }
        remotePlayers.set(p.id, rp);
      } else {
        rp.setName(p.name);
      }
      if (p.alive === false) rp.alive = false;
      else rp.alive = true;
    });
    remotePlayers.forEach((rp, id) => {
      if (!validIds.has(id)) {
        syncHideSpotOccupation(id, false, -1, rp);
        if (rp && rp.dispose) rp.dispose();
        remotePlayers.delete(id);
      }
    });
  }

  function getEntitiesCoopCtx() {
    const isCoopNow = !!(Net && Net.isCoop && Net.isCoop());
    _coopNames.length = 0;
    _coopMimicTargets.length = 0;
    if (isCoopNow && Net && Array.isArray(Net.players)) {
      let tIdx = 0;
      for (let i = 0; i < Net.players.length; i++) {
        const np = Net.players[i];
        if (!np || np.id === Net.localId || np.left || np.hiddenAdmin) continue;
        if (np.name) _coopNames.push(np.name);
        const rp = remotePlayers.get(np.id);
        if (np.alive === false || (rp && rp.alive === false)) continue;
        let rec = _coopMimicTargetPool[tIdx];
        if (!rec) {
          rec = { id: null, name: '', color: '#4a78a8', jacketHex: 0x365270, flashOn: false };
          _coopMimicTargetPool[tIdx] = rec;
        }
        tIdx++;
        rec.id = np.id;
        rec.name = (rp && rp.name) || np.name || 'Investigator';
        rec.color = (rp && rp.color) || np.color || '#4a78a8';
        rec.jacketHex = (rp && rp.jacketHex !== undefined) ? rp.jacketHex : (np.jacketHex !== undefined ? np.jacketHex : 0x365270);
        rec.flashOn = !!(rp && rp.flashOn);
        _coopMimicTargets.push(rec);
      }
    }
    _entitiesCtx.endingQueued = !!endingQueued;
    _entitiesCtx.isCoop = isCoopNow;
    _entitiesCtx.coopNames = isCoopNow ? _coopNames : null;
    _entitiesCtx.coopTargets = _coopMimicTargets;
    return _entitiesCtx;
  }

  let _invState = {
    sirenHunted: false,
    tenantThreat: false,
    silentWarned: false,
    mothLitHigh: false,
    exposureWarn: false,
    fastoneActive: false,
  };

  function updateRemoteLightPool(refPos) {
    if (!world) return;
    const rf = world.remoteFlashLight;
    const rb = world.remoteBurstLight;
    if (rf) {
      // Other teammates' flashlights render strictly as a volumetric cone in front of them
      rf.intensity = 0;
      rf.castShadow = false;
    }
    if (rb) {
      let bestBurst = null, bestPow = 0.05;
      remotePlayers.forEach(rp => {
        if (!rp || rp.firstPersonHidden || rp.alive === false) return;
        if (rp.burstPower > bestPow) { bestPow = rp.burstPower; bestBurst = rp; }
      });
      if (bestBurst) {
        rb.position.set(bestBurst.pos.x, bestBurst.pos.y + 1.55 - (bestBurst.crouch || 0) * 0.4, bestBurst.pos.z);
        rb.intensity = bestPow;
      } else {
        rb.intensity = 0;
      }
    }
  }

  function warmCompileScene(opts) {
    applyDisplay();
    if (!isGlReady()) return;
    if (S.quality === 'potato' || S.quality === 'low') {
      if (opts && opts.prerenderSpawn && world && world.spawn) {
        if (world.updatePineCulling) world.updatePineCulling(world.spawn, !!(LO.admin && LO.admin.noFog));
        if (camera) {
          camera.position.set(world.spawn.x, 1.65, world.spawn.z);
          camera.lookAt(world.spawn.x, 1.65, world.spawn.z + 12);
          camera.updateMatrixWorld();
        }
        safeRender();
      }
      _compiledWarmOnce = true;
      return;
    }
    let _prevMothRootVis = false, _prevMoth0Vis = false, _prevSneakyVis = false, _prevEvacVis = false;
    let _prevDebrisB = null, _prevDebrisVis = false, _prevTowerDishVis = false, _prevRoofDishVis = false;
    let _prevParkedVis = false, _prevFlashInt = 0, _prevBurstInt = 0;
    let _prevRfInt = 0, _prevRbInt = 0, _prevLamp0Int = 0;
    if (moths) {
      _prevMothRootVis = moths.root.visible;
      moths.root.visible = true;
      if (moths.moths && moths.moths[0]) {
        _prevMoth0Vis = moths.moths[0].g.visible;
        moths.moths[0].g.visible = true;
      }
    }
    if (sneaky && sneaky.root) {
      _prevSneakyVis = sneaky.root.visible;
      sneaky.root.visible = true;
    }
    if (world && world.evacCar && world.evacCar.group) {
      _prevEvacVis = world.evacCar.group.visible;
      world.evacCar.group.visible = true;
    }
    if (parkedCar) {
      _prevParkedVis = parkedCar.visible;
      parkedCar.visible = true;
    }
    if (player && player.flash) {
      _prevFlashInt = player.flash.intensity;
      player.flash.intensity = (S.lighting === 'simple') ? 2.2 : 4.8;
    }
    if (player && player.burst) {
      _prevBurstInt = player.burst.intensity;
      player.burst.intensity = 10;
    }
    if (world && world.buildings && world.buildings.length) {
      for (let i = 0; i < world.buildings.length; i++) {
        if (world.buildings[i] && world.buildings[i].debrisGroup) {
          _prevDebrisB = world.buildings[i].debrisGroup;
          _prevDebrisVis = _prevDebrisB.visible;
          _prevDebrisB.visible = true;
          break;
        }
      }
    }
    if (world && world.cellTower && world.cellTower.dishGroup) {
      _prevTowerDishVis = world.cellTower.dishGroup.visible;
      world.cellTower.dishGroup.visible = true;
    }
    if (world && world.satelliteDish && world.satelliteDish.mesh) {
      _prevRoofDishVis = world.satelliteDish.mesh.visible;
      world.satelliteDish.mesh.visible = true;
    }
    if (world && world.remoteFlashLight) {
      _prevRfInt = world.remoteFlashLight.intensity;
      world.remoteFlashLight.intensity = 4.8;
    }
    if (world && world.remoteBurstLight) {
      _prevRbInt = world.remoteBurstLight.intensity;
      world.remoteBurstLight.intensity = 10;
    }
    if (world && world.streetLampPool && world.streetLampPool[0]) {
      _prevLamp0Int = world.streetLampPool[0].intensity;
      world.streetLampPool[0].intensity = 1.4;
    }
    if (player && player.setCompileWarmup) player.setCompileWarmup(true);
    if (hazards && hazards.setCompileWarmup) hazards.setCompileWarmup(true);
    if (entitiesV285 && entitiesV285.setCompileWarmup) entitiesV285.setCompileWarmup(true);
    let _prevNvgCrateVis = false;
    if (nvgCrateObj && nvgCrateObj.group) {
      _prevNvgCrateVis = nvgCrateObj.group.visible;
      nvgCrateObj.group.visible = true;
    }
    if (fastone) {
      fastone.getWalkGrid && fastone.getWalkGrid();
      fastone.root.visible = true;
      if (fastone.clones) fastone.clones.forEach(c => { if (c.g) c.g.visible = true; });
      if (fastone.splinterPool && fastone.splinterPool[0]) fastone.splinterPool[0].visible = true;
      if (fastone.dustPool && fastone.dustPool[0]) fastone.dustPool[0].visible = true;
      if (world && world.hideSpots && world.hideSpots[0] && world.hideSpots[0]._hlGroup) {
        world.hideSpots[0]._hlGroup.visible = true;
      }
    }
    if (opts && opts.prerenderSpawn && world && world.spawn) {
      if (world.updatePineCulling) world.updatePineCulling(world.spawn, !!(LO.admin && LO.admin.noFog));
      if (camera) {
        camera.position.set(world.spawn.x, 1.65, world.spawn.z);
        camera.lookAt(world.spawn.x, 1.65, world.spawn.z + 12);
        camera.updateMatrixWorld();
      }
    }
    if (isGlReady() && scene && camera) {
      try {
        renderer.compile(scene, camera);
      } catch (err) {
        console.warn('[warmCompile] compile error:', err);
      }
      if (opts && opts.prerenderSpawn) safeRender();
    }
    if (fastone) {
      fastone.root.visible = false;
      if (fastone.clones) fastone.clones.forEach(c => { if (c.g) c.g.visible = false; });
      if (fastone.splinterPool && fastone.splinterPool[0]) fastone.splinterPool[0].visible = false;
      if (fastone.dustPool && fastone.dustPool[0]) fastone.dustPool[0].visible = false;
      if (world && world.hideSpots && world.hideSpots[0] && world.hideSpots[0]._hlGroup) {
        world.hideSpots[0]._hlGroup.visible = false;
      }
    }
    if (nvgCrateObj && nvgCrateObj.group) nvgCrateObj.group.visible = _prevNvgCrateVis;
    if (entitiesV285 && entitiesV285.setCompileWarmup) entitiesV285.setCompileWarmup(false);
    if (hazards && hazards.setCompileWarmup) hazards.setCompileWarmup(false);
    if (player && player.setCompileWarmup) player.setCompileWarmup(false);
    if (world && world.streetLampPool && world.streetLampPool[0]) world.streetLampPool[0].intensity = _prevLamp0Int;
    if (world && world.remoteBurstLight) world.remoteBurstLight.intensity = _prevRbInt;
    if (world && world.remoteFlashLight) world.remoteFlashLight.intensity = _prevRfInt;
    if (world && world.satelliteDish && world.satelliteDish.mesh) world.satelliteDish.mesh.visible = _prevRoofDishVis;
    if (world && world.cellTower && world.cellTower.dishGroup) world.cellTower.dishGroup.visible = _prevTowerDishVis;
    if (_prevDebrisB) _prevDebrisB.visible = _prevDebrisVis;
    if (player && player.burst) player.burst.intensity = _prevBurstInt;
    if (player && player.flash) player.flash.intensity = _prevFlashInt;
    if (parkedCar) parkedCar.visible = _prevParkedVis;
    if (world && world.evacCar && world.evacCar.group) world.evacCar.group.visible = _prevEvacVis;
    if (sneaky && sneaky.root) sneaky.root.visible = _prevSneakyVis;
    if (moths) {
      moths.root.visible = _prevMothRootVis;
      if (moths.moths && moths.moths[0]) moths.moths[0].g.visible = _prevMoth0Vis;
    }
    if (opts && opts.prerenderSpawn && isGlReady() && scene && camera) {
      safeRender();
    }
    _compiledWarmOnce = true;
  }

  function buildWorld(seed, evSeed, forceUltra) {
    const allowTitleUltra = useTitleUltra();
    const useUltra = forceUltra !== undefined ? (!!forceUltra && allowTitleUltra) : ((state === 'title' || state === 'gate') && allowTitleUltra);
    _invState = {
      sirenHunted: false,
      tenantThreat: false,
      silentWarned: false,
      mothLitHigh: false,
      exposureWarn: false,
      fastoneActive: false,
    };
    if (LO.Map && LO.Map.resetCache) LO.Map.resetCache();
    disposeRemotePlayers();
    withEffectiveSettings(useUltra, () => {
      if (player && player.dispose) player.dispose();
      player = null;
      if (siren) siren.dispose();
      if (moths) moths.dispose();
      if (sneaky && sneaky.dispose) sneaky.dispose();
      else if (sneaky && scene && sneaky.root && sneaky.root.parent) sneaky.root.parent.remove(sneaky.root);
      if (fastone) fastone.dispose();
      if (hazards && hazards.dispose) hazards.dispose();
      if (entitiesV285 && entitiesV285.dispose) entitiesV285.dispose();
      entitiesV285 = null;
      if (world && world.dispose) world.dispose();
      world = null;
      if (LO.tex && LO.tex.clearOtherTiers) LO.tex.clearOtherTiers(S.textures, ['concrete', 'wood']);
      carrionSpotCache = null;
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x05070a);
      scene.fog = new THREE.FogExp2(0x010102, S.viewDistance === 'far' ? 0.014 : 0.022);
      if (!camera) camera = new THREE.PerspectiveCamera(S.fov, window.innerWidth / window.innerHeight, 0.1, 1100);
      camera.children.slice().forEach(c => camera.remove(c));
      world = LO.World.build(scene, seed !== undefined ? { seed, evSeed } : undefined);
      siren = new LO.SirenHead(scene, world);
      LO.ambush = { active: null, gapUntil: 0, now: 0 };
      moths = new LO.Moths(scene, world);
      sneaky = new LO.Sneaky(scene, world);
      sneaky.onAttack = lightOff => {
        unlockEntityDossier('sneaky');
        if (lightOff) showHint('Your equipment is flickering...', 3000);
      };
      sneaky.onResult = seen => {
        if (seen && state === 'play' && player && player.alive !== false) {
          completeEntityInvestigation('sneaky');
        }
        if (Net && Net.isClient()) Net.sendToHost({ type: 'sneaky_result', seen: !!seen });
        else if (Net && Net.isHost()) sneaky.finishHostAmbush();
      };
      fastone = new LO.FastOne(scene, world);
      fastone.onBreach = pos => {
        if ((state !== 'play' && state !== 'spectate') || !V().fastoneV2) return;
        if (state === 'play') {
          unlockEntityDossier('fastone');
          _invState.fastoneActive = true;
        }
        if (Net && Net.isClient()) {
          Net.sendToHost({ type: 'fastone_breach', x: pos.x, z: pos.z });
        } else {
          siren.investigateFence && siren.investigateFence(pos);
        }
      };
      fastone.onKillPlayer = target => {
        if (!target || target.id === 'host') {
          _invState.fastoneActive = false;
          unlockEntityDossier('fastone');
          dieBy('fastone');
        } else if (Net && Net.isHost()) {
          const canDownRemote = !!(Net.isCoop() && !(LO.activeRunMods && LO.activeRunMods.hardcore) && Net.getStandingConnectedPlayers && Net.getStandingConnectedPlayers().filter(p => p.id !== target.id).length > 0);
          const rpMeta = Net.getPlayer(target.id);
          if (canDownRemote && rpMeta && !rpMeta.downed) {
            rpMeta.downed = true;
            rpMeta.bleedout = 35;
            rpMeta.health = 0;
            Net.sendTo(target.id, { type: 'player_kill', cause: 'fastone', down: true });
            Net.broadcast({ type: 'player_downed', id: target.id, cause: 'fastone', bleedout: 35 }, target.id);
            checkMatchOver();
          } else {
            Net.sendTo(target.id, { type: 'player_kill', cause: 'fastone' });
          }
        }
      };
      hazards = LO.Hazards ? new LO.Hazards(scene, world, seed) : null;
      _builtWorldQuality = useUltra ? ultraQualitySig() : currentQualitySig();
      _builtWorldSeed = seed !== undefined ? seed : null;
      _builtWorldEvSeed = evSeed !== undefined ? evSeed : null;
      _builtWorldVer = S.gameVersion;
      _titleCulledActive = false;
      _lastTitleShotId = null;
    });
    if (hazards) {
      hazards.onNoise = (pos, radius, kind) => {
        if (Net && Net.isClient()) {
          Net.sendToHost({ type: 'noise_evt', x: pos.x, y: pos.y || 0, z: pos.z, radius, kind });
        } else if (Net && Net.isHost()) {
          Net.broadcast({ type: 'remote_sfx', kind, x: pos.x, y: pos.y || 0, z: pos.z, fromId: 'host' });
        }
      };
      hazards.onStateChange = (idx, st) => {
        if (Net && Net.isClient()) Net.sendToHost({ type: 'haz_state', idx, st });
        else if (Net && Net.isHost()) Net.broadcast({ type: 'haz_state', idx, st });
      };
    }
    const v285Seed = (seed !== undefined && seed !== null) ? seed : ((Date.now() ^ 0x28519) >>> 0);
    entitiesV285 = LO.EntitiesV285 ? new LO.EntitiesV285(scene, world, v285Seed) : null;
    if (entitiesV285) {
      entitiesV285.onDiscover = id => unlockEntityDossier(id);
      entitiesV285.onInvestigate = id => completeEntityInvestigation(id);
      entitiesV285.onHint = (msg, ms) => showHint(msg, ms);
      entitiesV285.onCrowAlert = (pos, radius) => {
        if (Net && Net.isClient()) {
          Net.sendToHost({ type: 'noise_evt', x: pos.x, y: pos.y || 0, z: pos.z, radius, kind: 'crow' });
        } else if (Net && Net.isHost()) {
          Net.broadcast({ type: 'remote_sfx', kind: 'crow', x: pos.x, y: pos.y || 0, z: pos.z, fromId: 'host' });
        }
      };
    }
    titleSpot = useUltra ? new THREE.SpotLight(0xfff1d6, 0, 90, 0.42, 0.5, 1.2) : null;
    if (titleSpot) scene.add(titleSpot, titleSpot.target);
    moths.onShriek = (pos, culprit) => {
      if (state !== 'play' && state !== 'spectate') return;
      if (state === 'play') {
        _invState.mothLitHigh = false;
        unlockEntityDossier('moth');
      }
      // a moth's shriek carries a long way and it makes him angry
      siren.anger = Math.min(100, siren.anger + 35);
      siren.hearNoise(pos, 90);
      if (player && player.alive) player.shake = Math.max(player.shake, 0.5);
      if (Net && Net.isHost()) {
        const targetId = culprit ? (culprit.id || 'host') : null;
        Net.broadcast({ type: 'moth_shriek', x: pos.x, y: pos.y || 2, z: pos.z, targetId, dmg: V().mothDamage || 20 });
      }
    };
    player = new LO.Player(camera, world, scene);
    player.id = (Net && Net.isCoop()) ? Net.localId : 'host';
    player.onTenantBlinded = () => {
      _invState.tenantThreat = false;
      unlockEntityDossier('tenant');
      completeEntityInvestigation('tenant');
      triggerFlashStrobe(0.95, 0.04, 0.28);
      A.click(true); A.staticBurst(null, 0.6, 0.45); A.setTenant(0);
    };
    player.hint = showHint;
    player.onPhoto = onPhoto;
    player.onFlashToggle = () => {
      if (entitiesV285 && entitiesV285.onPlayerFlashToggle) entitiesV285.onPlayerFlashToggle(player);
    };
    player.onFlashDeadClick = () => {
      if (entitiesV285 && entitiesV285.onPlayerFlashToggle) entitiesV285.onPlayerFlashToggle(player);
    };
    player.onNvgPickup = () => {
      triggerItemSlotAnim($('slot-nvg'), $('item-delta-nvg'), 'pickup', 'EQUIPPED');
    };
    player.onNvgToggle = on => {
      if (moths && moths.setNvgHidden) moths.setNvgHidden(!!on);
      if (!on) restoreNvgLighting();
    };
    player.onNvgFlash = () => {
      if (entitiesV285 && entitiesV285.dispelMimicWithNvgFlash) {
        entitiesV285.dispelMimicWithNvgFlash(player);
      }
      if (siren && siren.hearNoise && player && player.pos) {
        siren.hearNoise(player.pos, 14);
      }
    };
    player.onTrackerPing = () => {
      triggerItemSlotClass($('slot-trk'), 'anim-equip', 380);
    };
    player.onAdrenalineUsed = () => {
      triggerItemSlotClass($('slot-adr'), 'anim-consume', 520);
    };
    player.onFuelPickup = can => {
      if (!V().extendedMission || !can || can.taken) return;
      can.taken = true;
      if (can.mesh) can.mesh.visible = false;
      player.fuelCans = Math.min(3, (player.fuelCans || 0) + 1);
      A.fuelPickup && A.fuelPickup();
      if (Net && Net.isClient()) Net.sendToHost({ type: 'fuel_pickup', idx: can.idx });
      else if (Net && Net.isHost()) broadcastMissionSync();
      updateMissionUI();
    };
    player.onDishPickup = sd => {
      if (!V().extendedMission || !sd || sd.taken) return;
      const myId = (player && player.id) || ((Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host');
      applyDishTaken(true, myId);
      player.hasDish = true;
      A.pickup && A.pickup();
      if (Net && Net.isClient()) Net.sendToHost({ type: 'dish_pickup' });
      else if (Net && Net.isHost()) broadcastMissionSync();
      updateMissionUI();
    };
    player.onBasementKeyPickup = bk => {
      if (!bk || bk.taken) return;
      const myId = (player && player.id) || ((Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host');
      applyBasementKeyTaken(true, myId);
      A.pickup && A.pickup();
      A.say && A.say('player', 'A heavy brass key tagged B1... there must be a hidden basement somewhere in town.');
      if (Net && Net.isClient()) Net.sendToHost({ type: 'bmt_key_pickup' });
      else if (Net && Net.isHost()) broadcastMissionSync();
    };
    if (!_bmtNoteBound) {
      _bmtNoteBound = true;
      const noteEl = $('bmt-note-overlay');
      const noteBtn = $('bmt-note-close');
      if (noteBtn) noteBtn.addEventListener('click', e => { e.stopPropagation(); closeBmtNote(true); });
      if (noteEl) noteEl.addEventListener('click', e => { e.stopPropagation(); if (e.target === noteEl) closeBmtNote(true); });
    }
    player.onBasementNoteRead = note => openBmtNote(note);
    player.onBasementStateChange = entering => {
      if (entering) {
        if (sneaky && sneaky.pause) sneaky.pause();
        A.setTrailhoundSniff && A.setTrailhoundSniff(false);
        A.setMimicPull && A.setMimicPull(false);
        A.setBasementAmbience && A.setBasementAmbience(true);
        if (world && world.hemi && _savedBmtHemi === null) {
          _savedBmtHemi = world.hemi.intensity;
          world.hemi.intensity = 0.22;
        }
      } else {
        closeBmtNote(false);
        A.setBasementAmbience && A.setBasementAmbience(false);
        if (sneaky) sneaky.lastReal = performance.now();
        if (world && world.hemi && _savedBmtHemi !== null) {
          world.hemi.intensity = _savedBmtHemi;
          _savedBmtHemi = null;
        }
      }
    };
    player.onBasementDoorUse = info => {
      if (!info || !info.sb) return;
      const sb = info.sb;
      if (sb.locked) {
        if (player && player.hasBasementKey) {
          applyBasementUnlocked(true);
          A.hideDoor && A.hideDoor();
          A.playDoorUnlock && A.playDoorUnlock();
          if (Net && Net.isClient()) Net.sendToHost({ type: 'bmt_unlock' });
          else if (Net && Net.isHost()) broadcastMissionSync();
        } else {
          A.click && A.click(false);
          showHint('Locked.', 2200);
        }
        return;
      }
      if (!sb.hasRealStairs) {
        A.hideDoor && A.hideDoor();
        transitionBasement(true);
      }
    };
    player.onStabilizerPickup = st => {
      if (!st || st.taken) return;
      const myId = (player && player.id) || ((Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host');
      applyStabilizerTaken(true, myId);
      A.pickup && A.pickup();
      A.say && A.say('player', 'A Signal Stabilizer... if I pair this with the satellite dish on the tower, I can wipe out the creatures without leveling the town.');
      if (Net && Net.isClient()) Net.sendToHost({ type: 'stabilizer_pickup' });
      else if (Net && Net.isHost()) broadcastMissionSync();
    };
    player.onGeneratorRestore = gen => {
      if (!V().extendedMission || !gen || gen.active) return;
      if ((player.fuelCans || 0) <= 0) {
        showHint('Generator needs fuel.', 2800);
        A.click && A.click(false);
        return;
      }
      player.fuelCans = Math.max(0, player.fuelCans - 1);
      if (gen.setActive) gen.setActive(true);
      else gen.active = true;
      mission.gensMask |= (1 << gen.idx);
      A.generatorStart && A.generatorStart(gen.pos);
      if (Net && Net.isClient()) {
        Net.sendToHost({ type: 'gen_start', idx: gen.idx });
      } else {
        if (siren) siren.hearNoise(gen.pos, 68);
        if (Net && Net.isHost()) broadcastMissionSync();
      }
      const gc = gensCount();
      if (gc >= 3 && evidenceCount >= EVIDENCE_NEEDED) {
        A.say('player', 'Got all five and power is up. Up the Cell Tower—now.');
      }
      syncTowerState();
      updateMissionUI();
    };
    player.getTowerPrompt = () => {
      if (!V().extendedMission) return '[E] Cell Tower Console';
      if (mission.phase === 'evacuate') {
        return 'TRANSMITTER LOCKED — REACH WHITE PATROL CAR';
      }
      if (mission.phase === 'uploading') {
        if (isUploadStalledForDish()) {
          if (player && player.hasDish) return '<kbd>E</kbd>Install Satellite Dish &amp; Resume Uplink (50%)';
          return 'UPLINK PAUSED AT 50% — SATELLITE DISH REQUIRED';
        }
        const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
        if (mission.dishInstalled && rem <= 10.05) {
          if (mission.signalStabilized) return 'STABILIZING HARMONIC PULSE...';
          if (mission.secretOverride) return 'TRANSMITTER OVERLOADING...';
          if (mission.stabilizerInstalled || (player && player.hasStabilizer)) {
            return `<kbd>E</kbd>STABILIZE &amp; OVERRIDE TOWER — ${Math.max(0, Math.ceil(rem))}s`;
          }
          return `<kbd>E</kbd>OVERRIDE CELL TOWER — ${Math.max(0, Math.ceil(rem))}s`;
        }
        const pct = Math.min(100, Math.round((mission.uploadProgress / mission.uploadDuration) * 100));
        return `TRANSMITTING EVIDENCE... ${pct}%`;
      }
      if (player && player.hasDish && !mission.dishInstalled) {
        return '<kbd>E</kbd>Install Satellite Dish';
      }
      if (player && player.hasStabilizer && !mission.stabilizerInstalled) {
        return '<kbd>E</kbd>Install Signal Stabilizer';
      }
      const gc = gensCount();
      if (gc < 3 || evidenceCount < EVIDENCE_NEEDED) {
        return `UPLINK LOCKED — Need ${evidenceCount}/${EVIDENCE_NEEDED} Evidence &amp; ${gc}/3 Generators`;
      }
      const tp = getTowerPresence();
      if (!tp.allAtop) {
        return `WAITING FOR TEAM ON TOWER (${tp.onTower}/${tp.totalAlive})`;
      }
      return '[E] Boost Signal &amp; Transmit Evidence (50s)';
    };
    player.getZiplinePrompt = () => {
      if (V().extendedMission && mission.phase === 'uploading') {
        if (isUploadStalledForDish()) return '<kbd>E</kbd>Ride Zipline Down (Uplink paused at 50%)';
        const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
        if (rem <= 10.05) return `<kbd>E</kbd>Ride Zipline Down (NORMAL ENDING — ${Math.max(0, Math.ceil(rem))}s left)`;
        return '<kbd>E</kbd>Ride Zipline Down (ABORTS Uplink until 10s left!)';
      }
      return '<kbd>E</kbd>Ride Zipline Down (Silent)';
    };
    player.onZiplineMount = () => {
      if (!V().extendedMission || mission.phase !== 'uploading' || isUploadStalledForDish()) return;
      const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
      if (rem <= 10.05) {
        if (!mission.ziplineGrace) {
          mission.ziplineGrace = true;
          if (Net && Net.isClient && Net.isClient()) Net.sendToHost({ type: 'tower_zipline' });
          else if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        }
      }
    };
    player.onTowerUpload = ct => {
      if (!V().extendedMission) return;
      if (mission.phase === 'evacuate') {
        // Override window closed once upload finishes — player is locked into normal ending
        return;
      }
      if (mission.phase === 'uploading') {
        if (isUploadStalledForDish()) {
          if (player && player.hasDish) {
            applyDishInstalled(true);
            A.pickup && A.pickup();
            if (Net && Net.isClient()) Net.sendToHost({ type: 'dish_install' });
            else resumeUploadAfterDishInstall(false);
          } else {
            A.click && A.click(false);
            const now = gameTime || 0;
            if (now - _dishStallSayAt >= 7) {
              _dishStallSayAt = now;
              A.say && A.say('player', 'The cell tower... it isn\'t uploading anymore? I need a dish to boost the signal.');
            }
          }
        } else if (mission.dishInstalled && !mission.secretOverride && !mission.signalStabilized) {
          const rem = Math.max(0, mission.uploadDuration - mission.uploadProgress);
          if (rem <= 10.05) {
            if (mission.stabilizerInstalled || (player && player.hasStabilizer)) {
              applyStabilizerInstalled(true);
              if (Net && Net.isClient()) Net.sendToHost({ type: 'tower_stabilize' });
              else triggerSignalStabilized(false);
            } else {
              if (Net && Net.isClient()) Net.sendToHost({ type: 'tower_override' });
              else triggerSecretOverride(false);
            }
          }
        }
        return;
      }
      const gc = gensCount();
      if (player && player.hasDish && !mission.dishInstalled) {
        applyDishInstalled(true);
        A.pickup && A.pickup();
        if (Net && Net.isClient()) Net.sendToHost({ type: 'dish_install' });
        else if (Net && Net.isHost()) broadcastMissionSync();
        syncTowerState();
        updateMissionUI();
        return;
      }
      if (player && player.hasStabilizer && !mission.stabilizerInstalled) {
        applyStabilizerInstalled(true);
        A.pickup && A.pickup();
        if (Net && Net.isClient()) Net.sendToHost({ type: 'stabilizer_install' });
        else if (Net && Net.isHost()) broadcastMissionSync();
        syncTowerState();
        updateMissionUI();
        return;
      }
      if (gc < 3 || evidenceCount < EVIDENCE_NEEDED) {
        A.click && A.click(false);
        return;
      }
      const tp = getTowerPresence();
      if (!tp.allAtop) {
        A.click && A.click(false);
        showHint(`All alive teammates must be on the cell tower (${tp.onTower}/${tp.totalAlive}).`, 2800);
        return;
      }
      if (Net && Net.isClient()) Net.sendToHost({ type: 'tower_upload' });
      else beginUploadPhase(false);
    };
    player.onEvacuate = () => {
      if (!V().extendedMission || mission.phase !== 'evacuate') return;
      A.door && A.door();
      const isCoop = !!(Net && Net.isCoop && Net.isCoop());
      const myId = (isCoop && Net.localId) ? Net.localId : 'host';
      if (mission.escapedIds) mission.escapedIds.add(myId);
      if (isCoop) {
        if (Net.isClient()) {
          Net.sendToHost({ type: 'evacuate_start' });
        } else if (Net.isHost()) {
          Net.broadcast({ type: 'player_escaped', id: myId });
          if (allLivingPlayersEscaped()) mission.evacFrozen = true;
        }
      }
      // Each player triggers their own escape cutscene upon reaching the patrol car
      startEnding();
    };
    player.onSheriffRadioUse = sr => {
      if (!sr || sr.used || !V().v285) return;
      sr.interactCount = (sr.interactCount || 0) + 1;
      A.click && A.click(true);
      if (sr.ledMat) sr.ledMat.color.setHex(sr.interactCount >= 3 ? 0xff4234 : 0xffaa33);
      if (sr.interactCount < 3) {
        showHint(sr.interactCount === 1
          ? 'Tape on the radio reads: "DO NOT PICK UP."'
          : 'You hear wet breathing inside the squelch channel...', 2300);
        return;
      }
      sr.used = true;
      sr.playing = true;
      const leftCount = Math.max(0, EVIDENCE_NEEDED - evidenceCount);
      const activeSeed = (currentRunSeed !== null && currentRunSeed !== undefined) ? currentRunSeed : ((world && world.seed) || 4082);
      if (A.easterSheriffRadio) {
        A.easterSheriffRadio(activeSeed, leftCount, sr.pos, () => {
          if (sr) sr.playing = false;
          if (sr && sr.ledMat) sr.ledMat.color.setHex(0x4a2018);
        });
      }
    };
    player.onDiscreteNoise = (pos, radius, kind) => {
      if (Net && Net.isClient()) {
        Net.sendToHost({ type: 'noise_evt', x: pos.x, y: pos.y || 0, z: pos.z, radius, kind });
      } else if (Net && Net.isHost()) {
        siren.hearNoise(pos, radius);
        if (kind === 'shutter') Net.broadcast({ type: 'remote_photo', id: 'host' });
      }
    };
    player.onPickup = (idx, kind) => {
      if (kind === 'battery' && player && _hc.batCnt >= (LO.ITEM_CAPS ? LO.ITEM_CAPS.batteries : 2) && player.batteries === _hc.batCnt) {
        triggerItemSlotAnim($('slot-bat'), $('item-delta-bat'), 'pickup', '+45%');
      }
      if (Net && Net.isClient()) Net.sendToHost({ type: 'pickup_taken', idx });
      else if (Net && Net.isHost()) Net.broadcast({ type: 'pickup_sync', idx });
    };
    player.onItemEmpty = (type) => {
      const mapId = type === 'battery' ? 'slot-bat' : type === 'bandage' ? 'slot-bnd' : type === 'flare' ? 'slot-flr' : '';
      if (mapId) triggerItemSlotClass($(mapId), 'anim-deny', 320);
    };
    player.onMapTaken = () => {
      if (Net && Net.isClient()) Net.sendToHost({ type: 'map_found' });
      else if (Net && Net.isHost()) Net.broadcast({ type: 'map_sync', finderName: Net.localName });
    };
    player.getRemotePlayers = () => remotePlayers;
    player.onHeal = () => {
      if (Net && Net.isCoop && Net.isCoop()) syncLocalPlayerNetState();
    };
    player.onFlareThrow = (pos, vel) => {
      const pkt = { type: 'flare_throw', x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z, fromId: Net ? Net.localId : 'host' };
      if (Net && Net.isClient()) Net.sendToHost(pkt);
      else if (Net && Net.isHost()) Net.broadcast(pkt);
    };
    player.onFlarePulse = pos => {
      if (state !== 'play') return;
      if (entitiesV285 && entitiesV285.onFlarePulse && V().v285) entitiesV285.onFlarePulse(pos);
      if (!Net || !Net.isClient()) siren.hearNoise(pos, 52);
      else Net.sendToHost({ type: 'noise_evt', x: pos.x, y: pos.y || 0, z: pos.z, radius: 52, kind: 'flare' });
    };
    player.onReviveTeammate = rp => {
      if (!rp || !Net || !Net.isCoop()) return;
      A.reviveSuccess && A.reviveSuccess();
      if (LO.Settings && LO.Settings.recordRevive) LO.Settings.recordRevive(LO.activeRunMods);
      if (Net.isClient()) {
        Net.sendToHost({ type: 'revive_teammate', targetId: rp.id });
      } else if (Net.isHost()) {
        const mate = Net.getPlayer(rp.id);
        if (mate && mate.alive !== false && mate.downed) {
          mate.downed = false;
          mate.bleedout = 0;
          mate.health = 35;
          rp.downed = false;
          rp.bleedout = 0;
          rp.health = 35;
          Net.broadcast({ type: 'player_revived', id: rp.id, health: 35, reviverId: 'host', reviverName: Net.localName });
          updateCoopTeamHUD();
        }
      }
      showHint(`Revived ${rp.name || 'teammate'}!`, 2600);
    };
    player.onBleedout = cause => {
      finalizeDeath(cause || 'siren', cause === 'siren');
    };
    player.onRockThrow = (pos, vel) => {
      const pkt = { type: 'rock_throw', x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z, fromId: Net ? Net.localId : 'host' };
      if (Net && Net.isClient()) Net.sendToHost(pkt);
      else if (Net && Net.isHost()) Net.broadcast(pkt);
    };
    player.onDamage = (amount, cause) => {
      if (player.health > 0 && cause !== 'tenant') A.hurt();
      if (LO.gamepad && LO.gamepad.rumble) {
        const heavy = amount >= 30 || cause === 'siren' || cause === 'fast';
        LO.gamepad.rumble(heavy ? 0.85 : 0.45, heavy ? 0.65 : 0.35, heavy ? 320 : 180);
      }
      const d = $('damage');
      if (d) {
        d.style.transition = 'none'; d.style.opacity = 0.9;
        setTimeout(() => { d.style.transition = 'opacity 0.8s'; d.style.opacity = 0; }, 60);
      }
      if (cause === 'silent' || cause === 'tenant') {
        unlockEntityDossier(cause);
        A.silentHit();
      }
      if (Net && Net.isCoop && Net.isCoop() && player.alive !== false && !Net.localHiddenAdmin) {
        const hp = Math.max(0, Math.min(100, Math.round(player.health || 0)));
        const hIdx = player.hidden && player.hidden.idx !== undefined ? player.hidden.idx : -1;
        _lastSentMetaHealth = hp;
        _lastSentMetaHideIdx = hIdx;
        _lastSentMetaDowned = !!player.downed;
        const meta = {
          type: 'p_meta',
          id: Net.localId,
          health: hp,
          hideSpotIdx: hIdx,
          hidden: !!(player.hidden || player.hideAnim),
          downed: !!player.downed,
          bleedout: player.downed ? Math.max(0, Math.ceil(player.bleedout || 0)) : 0,
        };
        if (Net.isHost && Net.isHost()) {
          const hm = Net.getPlayer && Net.getPlayer('host');
          if (hm) { hm.health = hp; hm.downed = !!player.downed; hm.bleedout = meta.bleedout; }
          if (Net.broadcast) Net.broadcast(meta);
        } else if (Net.sendToHost) {
          Net.sendToHost(meta);
        }
      }
    };
    player.onDeath = cause => dieBy(cause);
    player.onExposure = kind => {
      unlockEntityDossier('exposure');
      if (kind === 'banish') {
        _invState.exposureWarn = false;
        completeEntityInvestigation('exposure');
      }
      const f = $('exposure-face');
      if (kind === 'lunge') {
        _invState.exposureWarn = false;
        A.exposureLunge();
        f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
      } else {
        A.staticBurst(null, 0.8, 0.4);
      }
    };
    player.onRockLand = pos => {
      if (state !== 'play') return;
      if (!Net || !Net.isClient()) siren.hearNoise(pos, 45);
      else Net.sendToHost({ type: 'noise_evt', x: pos.x, y: pos.y || 0, z: pos.z, radius: 45, kind: 'rock' });
      if (siren && siren.pos && Math.hypot(pos.x - siren.pos.x, pos.z - siren.pos.z) <= 55) {
        completeEntityInvestigation('siren');
      }
      if (hazards && hazards.onRockImpact) hazards.onRockImpact(pos, msg => showHint(msg, 3200));
      if (entitiesV285 && entitiesV285.onRockImpact && V().v285) entitiesV285.onRockImpact(pos);
    };
    siren.onEcho = d => {
      if ((state !== 'play' && state !== 'spectate') || A.still) return;
      const r = $('echo-ring');
      r.classList.remove('go'); void r.offsetWidth; r.classList.add('go');
    };
    siren.onAudioEvent = evt => {
      if (Net && Net.isHost()) Net.broadcast({ type: 'siren_sfx', evt });
    };
    player.onKicked = () => {
      A.tenantScream();
      A.playRinging();      // your ears ring after it throws you out
      const f = $('tenant-face');
      f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
    };
    siren.onCatch = caughtPlayer => {
      if (Net && Net.isHost()) {
        if (!caughtPlayer || caughtPlayer.id === 'host') {
          onCaught();
        } else {
          const rpMeta = Net.getPlayer(caughtPlayer.id);
          const canDownRemote = !!(Net.isCoop() && !(LO.activeRunMods && LO.activeRunMods.hardcore) && Net.getStandingConnectedPlayers && Net.getStandingConnectedPlayers().filter(p => p.id !== caughtPlayer.id).length > 0);
          if (canDownRemote && rpMeta && !rpMeta.downed) {
            rpMeta.downed = true;
            rpMeta.bleedout = 35;
            rpMeta.health = 0;
            Net.sendTo(caughtPlayer.id, { type: 'player_caught', down: true });
            Net.broadcast({ type: 'player_downed', id: caughtPlayer.id, cause: 'siren', bleedout: 35 }, caughtPlayer.id);
            checkMatchOver();
          } else {
            if (rpMeta) { rpMeta.alive = false; rpMeta.downed = false; rpMeta.bleedout = 0; }
            Net.sendTo(caughtPlayer.id, { type: 'player_caught' });
            Net.broadcast({ type: 'player_dead', id: caughtPlayer.id, cause: 'siren' }, caughtPlayer.id);
            checkMatchOver();
          }
        }
        return;
      }
      onCaught();
    };
    siren.onStep = p => {
      if (state !== 'play' && state !== 'spectate') return;
      const refPos = state === 'spectate' ? camera.position : player.pos;
      const d = Math.hypot(p.x - refPos.x, p.z - refPos.z);
      if (d < 80 && state === 'play') player.shake = Math.max(player.shake, Math.pow(1 - d / 80, 1.4) * 0.95);
      if ((siren.berserk || (V().extendedMission && mission.phase === 'evacuate')) && d < 65 && (player.shockwave || 0) < 0.35) {
        fireBerserkShockwave(Math.pow(1 - d / 65, 1.25) * 0.72, p);
      }
    };
    siren.onSmash = (b, pos, isBerserkRadius) => {
      if (state !== 'play' && state !== 'spectate') return;
      const fastActive = LO.ambush && LO.ambush.active === 'fastone';
      if (isBerserkRadius) {
        const curSpot = player.hidden || (player.hideAnim && player.hideAnim.spot);
        if (curSpot && curSpot.disabled && (player.hidden || player.hideAnim)) player.ejectFromHide();
        if (Net && Net.isHost()) {
          Net.broadcast({ type: 'world_evt', kind: 'smash_radius', x: b.cx, z: b.cz, radius: 15.5, dx: Math.sin(siren.yaw), dz: Math.cos(siren.yaw) });
          Net.players.forEach(np => {
            if (np.id !== 'host' && np.hidden && np.hideSpotIdx >= 0) {
              const sp = world.hideSpots[np.hideSpotIdx];
              if (sp && sp.disabled) Net.sendTo(np.id, { type: 'eject_hide' });
            }
          });
        }
      } else {
        if (!fastActive && b && b.hideSpots && b.hideSpots.length && (player.hidden || player.hideAnim)) {
          const curSpot = player.hidden || (player.hideAnim && player.hideAnim.spot);
          if (curSpot && b.hideSpots.includes(curSpot)) player.ejectFromHide();
        }
        if (Net && Net.isHost() && b) {
          Net.broadcast({ type: 'world_evt', kind: 'smash_building', bId: b.id, x: pos.x, z: pos.z, dx: Math.sin(siren.yaw), dz: Math.cos(siren.yaw), forceAll: !!siren.berserk });
          if (!fastActive && b.hideSpots && b.hideSpots.length) {
            Net.players.forEach(np => {
              if (np.id !== 'host' && np.hidden && np.hideSpotIdx >= 0) {
                const sp = world.hideSpots[np.hideSpotIdx];
                if (sp && b.hideSpots.includes(sp)) Net.sendTo(np.id, { type: 'eject_hide' });
              }
            });
          }
        }
      }
      const d = Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z);
      if (d < 120) player.shake = Math.max(player.shake, Math.max(0.4, 1.25 * (1 - d / 120)));
      if (d < 100) player.triggerDizzy(Math.max(0.45, 1.15 * (1 - d / 100)));
      if (d < 125) {
        const smashStr = Math.max(0.45, Math.min(1.55, ((siren.berserk || isBerserkRadius) ? 1.55 : 1.1) * (1 - d / 125)));
        fireBerserkShockwave(smashStr, pos);
      }
    };
    siren.onStateChange = s => {
      if (state !== 'play') return;
      if (s === 'hunt') {
        A.say('player', ['Oh no. Oh no no no.', 'He\'s coming. Quiet. Be quiet.', 'Don\'t move. Don\'t breathe.'][(Math.random() * 3) | 0]);
      }
    };
    if (Net && Net.isCoop()) syncRemotePlayersRoster();
    parkedCar = null;
    nvgCrateObj = null;
    _nvgHemiSaved = null;
    worldDirty = false;
    warmCompileScene();
    prepareTitleWorldCache(world);
    if (LO.Map && LO.Map.prebuild && world && (!LO.ver || V().townMap)) {
      LO.Map.prebuild({
        world,
        forestRing: !!V().forestRing,
        hazards: (hazards && V().hazards && !(LO.admin && LO.admin.noHazards)) ? hazards.list : null,
      });
    }
    _worldPristine = true;
  }

  // ============================================================
  //  UI helpers
  // ============================================================
  function show(id, on) { $(id).classList.toggle('active', on !== false); }
  function hideAllScreens() { document.querySelectorAll('.screen').forEach(s => s.classList.remove('active')); }

  const fade = $('fade');
  const ui = {
    fadeIn(sec) { fade.style.transition = `opacity ${sec || 1.2}s ease`; fade.style.opacity = 0; },
    fadeOut(sec) { fade.style.transition = `opacity ${sec || 1.2}s ease`; fade.style.opacity = 1; },
    caption(title, sub) {
      const el = $('cut-caption');
      if (!title) { el.style.opacity = 0; return; }
      el.innerHTML = '';
      el.appendChild(document.createTextNode(title));
      if (sub) { const s = document.createElement('small'); s.textContent = sub; el.appendChild(s); }
      el.style.opacity = 1;
    },
  };

  let hintTimer = null;
  function showHint(msg, ms) {
    const el = $('hint');
    el.textContent = msg;
    el.style.opacity = 1;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { el.style.opacity = 0; }, ms || 4500);
  }
  function hintOnce(key, msg, ms) { if (seenHints[key]) return; seenHints[key] = true; showHint(msg, ms || 6000); }

  let entityToastTimer = null;
  function showEntityToast(entry, mode) {
    const el = $('entity-toast');
    if (!el || !entry) return;
    const isInv = mode === 'investigated';
    el.classList.toggle('investigated', isInv);
    el.innerHTML = '';
    const eyebrow = document.createElement('div');
    eyebrow.className = 'entity-toast-tag';
    eyebrow.textContent = isInv ? 'INVESTIGATION COMPLETE' : 'ENTITY DOSSIER LOGGED';
    const title = document.createElement('div');
    title.className = 'entity-toast-name';
    title.textContent = `${entry.name} · ${entry.code}`;
    const sub = document.createElement('div');
    sub.className = 'entity-toast-sub';
    sub.textContent = isInv
      ? 'Full Lore & origin archive unlocked in Bestiary'
      : 'Field notes & survival tips unlocked in Bestiary';
    el.append(eyebrow, title, sub);
    el.classList.add('show');
    clearTimeout(entityToastTimer);
    entityToastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3800);
  }

  function unlockEntityDossier(id) {
    if (state !== 'play' && state !== 'dying') return false;
    if (Net && Net.localHiddenAdmin) return false;
    if (!LO.Settings || !LO.Settings.discoverEntity) return false;
    const newlyDiscovered = LO.Settings.discoverEntity(id);
    if (!newlyDiscovered) return false;
    const codex = Array.isArray(LO.Settings.ENTITY_CODEX) ? LO.Settings.ENTITY_CODEX : [];
    const entry = codex.find(e => e.id === id);
    if (state === 'play' && entry) showEntityToast(entry, 'discovered');
    const bestiaryPanel = $('bestiary');
    if (bestiaryPanel && bestiaryPanel.classList.contains('active')) {
      renderEntitiesSettings();
    }
    return true;
  }

  function completeEntityInvestigation(id) {
    if (state !== 'play') return false;
    if (Net && Net.localHiddenAdmin) return false;
    if (!LO.Settings || !LO.Settings.investigateEntity) return false;
    const newlyInvestigated = LO.Settings.investigateEntity(id);
    if (!newlyInvestigated) return false;
    const codex = Array.isArray(LO.Settings.ENTITY_CODEX) ? LO.Settings.ENTITY_CODEX : [];
    const entry = codex.find(e => e.id === id);
    if (entry) showEntityToast(entry, 'investigated');
    const bestiaryPanel = $('bestiary');
    if (bestiaryPanel && bestiaryPanel.classList.contains('active')) {
      renderEntitiesSettings();
    }
    return true;
  }

  // ---------- options panels ----------
  let activeKeybindCleanup = null;
  function cancelKeybindListen() {
    if (activeKeybindCleanup) {
      activeKeybindCleanup();
      activeKeybindCleanup = null;
    }
  }

  function renderOptions(listId, defs) {
    cancelKeybindListen();
    const list = $(listId);
    list.innerHTML = '';
    defs.forEach(def => {
      if (def.touchOnly && !LO.isTouch) return;
      if (def.section) {
        const s = document.createElement('div'); s.className = 'opt-section'; s.textContent = def.section;
        list.appendChild(s); return;
      }
      const row = document.createElement('div'); row.className = 'opt-row';
      const lab = document.createElement('div');
      const l1 = document.createElement('div'); l1.className = 'opt-label'; l1.textContent = def.label; lab.appendChild(l1);
      if (def.desc) { const d = document.createElement('div'); d.className = 'opt-desc'; d.textContent = def.desc; lab.appendChild(d); }
      row.appendChild(lab);
      const ctrl = document.createElement('div'); ctrl.className = 'opt-ctrl';
      if (def.type === 'action') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'keybind-btn';
        btn.dataset.action = def.action || '';
        btn.textContent = def.btnText || 'OPEN';
        ctrl.append(btn);
      } else if (def.type === 'choice') {
        const prev = document.createElement('button'); prev.className = 'arrow'; prev.textContent = '<';
        const val = document.createElement('span'); val.className = 'val';
        const next = document.createElement('button'); next.className = 'arrow'; next.textContent = '>';
        const idx = () => { const i = def.values.indexOf(S[def.key]); return i < 0 ? def.values.length - 1 : i; };
        const refresh = () => { val.textContent = def.labels[idx()]; };
        const step = d => {
          let i = idx() + d;
          let values = def.values;
          if (def.key === 'quality') values = values.filter(v => v !== 'custom');
          i = (idx() + d + values.length) % values.length;
          if (def.key === 'quality' && S.quality === 'custom') i = d > 0 ? 0 : values.length - 1;
          changeSetting(def.key, values[i]);
          renderOptions(listId, defs);
        };
        prev.onclick = () => step(-1); next.onclick = () => step(1);
        refresh();
        ctrl.append(prev, val, next);
      } else if (def.type === 'keybind') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'keybind-btn';
        const fmt = (LO.Settings && LO.Settings.formatKeyCode) ? LO.Settings.formatKeyCode : (c => c);
        btn.textContent = fmt(S[def.key] || 'KeyX');
        btn.onclick = ev => {
          ev.stopPropagation();
          cancelKeybindListen();
          btn.classList.add('listening');
          btn.textContent = 'PRESS KEY...';
          const cleanup = () => {
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('pointerdown', onOutside, true);
            btn.classList.remove('listening');
            btn.textContent = fmt(S[def.key] || 'KeyX');
            if (activeKeybindCleanup === cleanup) activeKeybindCleanup = null;
          };
          const onKey = ke => {
            ke.preventDefault();
            ke.stopPropagation();
            if (ke.code && ke.code !== 'Escape' && ke.code !== 'Unidentified') {
              changeSetting(def.key, ke.code);
              updateVoiceUI();
            }
            cleanup();
          };
          const onOutside = pe => {
            if (pe.target !== btn) cleanup();
          };
          activeKeybindCleanup = cleanup;
          window.addEventListener('keydown', onKey, true);
          window.addEventListener('pointerdown', onOutside, true);
        };
        ctrl.append(btn);
      } else if (def.type === 'mic_meter') {
        row.classList.add('opt-row-mic');
        ctrl.classList.add('opt-mic-ctrl');
        const toPct = (LO.Settings && LO.Settings.rmsToMicPct) ? LO.Settings.rmsToMicPct : (v => Math.round((v / 0.16) * 100));
        const toRms = (LO.Settings && LO.Settings.micPctToRms) ? LO.Settings.micPctToRms : (p => (p / 100) * 0.16);
        const curPct = Math.round(toPct(S[def.key] !== undefined ? S[def.key] : 0.022));

        const top = document.createElement('div'); top.className = 'mic-cal-top';
        const left = document.createElement('div'); left.className = 'mic-cal-left';
        const ico = document.createElement('span');
        ico.className = 'coop-speak-ico off';
        ico.innerHTML = SPEAK_ICO_SVG;
        const stateEl = document.createElement('span'); stateEl.className = 'mic-cal-state'; stateEl.textContent = 'OFF';
        const readoutEl = document.createElement('span'); readoutEl.className = 'mic-cal-readout'; readoutEl.textContent = curPct + '%';
        left.append(ico, stateEl, readoutEl);

        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'mic-cal-test-btn';
        testBtn.textContent = 'TEST MIC';

        top.append(left, testBtn);

        const trackWrap = document.createElement('div'); trackWrap.className = 'mic-cal-track-wrap';
        const bar = document.createElement('div'); bar.className = 'mic-cal-bar';
        const fillEl = document.createElement('div'); fillEl.className = 'mic-cal-fill';
        const peakEl = document.createElement('div'); peakEl.className = 'mic-cal-peak';
        const threshEl = document.createElement('div'); threshEl.className = 'mic-cal-thresh';
        threshEl.style.left = curPct + '%';
        bar.append(fillEl, peakEl, threshEl);

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'mic-cal-slider';
        slider.id = 'mic-sensitivity-slider';
        slider.min = def.min;
        slider.max = def.max;
        slider.step = def.step;
        slider.value = curPct;
        slider.setAttribute('aria-label', 'Microphone sensitivity threshold');
        trackWrap.append(bar, slider);

        const errEl = document.createElement('div'); errEl.className = 'mic-cal-err';

        micCalRefs = { ico, stateEl, readoutEl, testBtn, fillEl, peakEl, threshEl, sliderEl: slider, errEl };

        slider.oninput = () => {
          const pct = parseFloat(slider.value);
          const rmsThresh = toRms(pct);
          changeSetting(def.key, rmsThresh);
          if (Net && Net.notifyMicThresholdChanged) Net.notifyMicThresholdChanged();
          updateMicCalibratorUI(0);
        };

        testBtn.onclick = () => {
          if (!Net) return;
          if (Net.isMicMonitorActive && Net.isMicMonitorActive()) {
            Net.stopMicMonitor && Net.stopMicMonitor();
            micCalPeakPct = 0;
            updateMicCalibratorUI(0);
          } else if (Net.startMicMonitor) {
            testBtn.disabled = true;
            Net.startMicMonitor().finally(() => {
              testBtn.disabled = false;
              updateMicCalibratorUI(0);
            });
          }
        };

        ctrl.append(top, trackWrap, errEl);
        updateMicCalibratorUI(0);
      } else {
        const r = document.createElement('input'); r.type = 'range';
        r.min = def.min; r.max = def.max; r.step = def.step; r.value = S[def.key];
        const val = document.createElement('span'); val.className = 'val'; val.textContent = def.fmt(S[def.key]);
        r.oninput = () => { const v = parseFloat(r.value); val.textContent = def.fmt(v); changeSetting(def.key, v); };
        ctrl.append(r, val);
      }
      row.appendChild(ctrl);
      list.appendChild(row);
    });
    if (listId === 'graphics-list' && worldDirty && state !== 'title') {
      const n = document.createElement('div'); n.className = 'opt-desc'; n.style.marginTop = '12px';
      n.textContent = 'Some changes (textures, lighting, shadows) apply the next time you start a game.';
      list.appendChild(n);
    }
  }

  let micCalRefs = null;
  let micCalPeakPct = 0;
  function updateMicCalibratorUI(dt) {
    if (!micCalRefs) return;
    const settingsEl = $('settings');
    if (settingsEl && !settingsEl.classList.contains('active')) return;
    const toPct = (LO.Settings && LO.Settings.rmsToMicPct) ? LO.Settings.rmsToMicPct : (v => Math.min(100, (v / 0.16) * 100));
    const thresh = (Net && Net.getMicThreshold) ? Net.getMicThreshold() : (typeof S.micThreshold === 'number' ? S.micThreshold : 0.022);
    const threshPct = toPct(thresh);
    const coopMicLive = !!(Net && Net.isCoop && Net.isCoop() && Net.voiceEnabled);
    const previewLive = !!(Net && Net.isMicMonitorActive && Net.isMicMonitorActive());
    const muted = !!(coopMicLive && Net.micMuted);
    const monitoring = !muted && (coopMicLive || previewLive);
    const rms = (monitoring && Net && Net.getLocalMicLevel) ? Net.getLocalMicLevel() : 0;
    const levelPct = monitoring ? toPct(rms) : 0;

    if (levelPct > micCalPeakPct) micCalPeakPct = levelPct;
    else micCalPeakPct = Math.max(0, micCalPeakPct - (dt || 0.016) * 38);

    const active = monitoring && rms > thresh;
    const r = micCalRefs;
    if (r.fillEl) {
      r.fillEl.style.width = levelPct.toFixed(1) + '%';
      r.fillEl.classList.toggle('hot', active);
    }
    if (r.peakEl) {
      r.peakEl.style.left = micCalPeakPct.toFixed(1) + '%';
      r.peakEl.classList.toggle('show', micCalPeakPct > 1.5);
    }
    if (r.threshEl) r.threshEl.style.left = threshPct.toFixed(1) + '%';
    if (r.readoutEl) r.readoutEl.textContent = Math.round(threshPct) + '%';
    if (r.ico) {
      const icoState = muted ? 'muted' : active ? 'talking' : (coopMicLive || previewLive) ? 'live' : 'off';
      if (r.ico.dataset.vstate !== icoState) {
        r.ico.dataset.vstate = icoState;
        r.ico.className = 'coop-speak-ico ' + icoState;
      }
    }
    if (r.stateEl) {
      const stTxt = muted ? 'MUTED' : active ? 'ACTIVE' : (coopMicLive || previewLive) ? 'QUIET' : 'OFF';
      if (r.stateEl.textContent !== stTxt) r.stateEl.textContent = stTxt;
      r.stateEl.className = 'mic-cal-state' + (active ? ' hot' : muted ? ' muted' : '');
    }
    if (r.testBtn) {
      r.testBtn.style.display = coopMicLive ? 'none' : '';
      r.testBtn.textContent = previewLive ? 'STOP TEST' : 'TEST MIC';
      r.testBtn.classList.toggle('active', previewLive);
    }
    if (r.errEl) {
      const errTxt = (Net && Net._micMonitorError) || '';
      if (r.errEl.textContent !== errTxt) r.errEl.textContent = errTxt;
    }
  }

  function createLockedEntityIcon(id) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', '46');
    svg.setAttribute('height', '46');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('ent-locked-svg');
    const mk = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
      return el;
    };
    if (id === 'siren') {
      svg.append(
        mk('line', { x1: '24', y1: '10', x2: '24', y2: '39' }),
        mk('path', { d: 'M22 15 L10 11 L10 21 L22 18 Z' }),
        mk('path', { d: 'M26 17 L38 13 L38 23 L26 20 Z' }),
        mk('path', { d: 'M7 13 C4 16, 4 19, 7 22' }),
        mk('path', { d: 'M41 15 C44 18, 44 21, 41 24' })
      );
    } else if (id === 'tenant') {
      svg.append(
        mk('rect', { x: '13', y: '8', width: '22', height: '32', rx: '1' }),
        mk('ellipse', { cx: '24', cy: '23', rx: '7.5', ry: '4.5' }),
        mk('circle', { cx: '24', cy: '23', r: '2.2' })
      );
    } else if (id === 'silent') {
      svg.append(
        mk('ellipse', { cx: '24', cy: '14', rx: '4.5', ry: '6' }),
        mk('path', { d: 'M17 24 L31 24 L29 40 L19 40 Z' }),
        mk('line', { x1: '11', y1: '11', x2: '37', y2: '37' })
      );
    } else if (id === 'moth') {
      svg.append(
        mk('path', { d: 'M24 22 C16 12, 6 14, 7 23 C8 29, 17 29, 24 26' }),
        mk('path', { d: 'M24 22 C32 12, 42 14, 41 23 C40 29, 31 29, 24 26' }),
        mk('ellipse', { cx: '24', cy: '25', rx: '2.6', ry: '8' }),
        mk('path', { d: 'M22 16 L18 11' }),
        mk('path', { d: 'M26 16 L30 11' })
      );
    } else if (id === 'sneaky') {
      svg.append(
        mk('ellipse', { cx: '17', cy: '20', rx: '4.5', ry: '2.2' }),
        mk('ellipse', { cx: '31', cy: '20', rx: '4.5', ry: '2.2' }),
        mk('path', { d: 'M11 28 Q24 38 37 28' })
      );
    } else if (id === 'exposure') {
      svg.append(
        mk('path', { d: 'M10 16 L10 10 L16 10' }),
        mk('path', { d: 'M32 10 L38 10 L38 16' }),
        mk('path', { d: 'M10 32 L10 38 L16 38' }),
        mk('path', { d: 'M32 38 L38 38 L38 32' }),
        mk('circle', { cx: '24', cy: '20', r: '4.2' }),
        mk('path', { d: 'M18 33 C18 26, 30 26, 30 33' })
      );
    } else if (id === 'trailhound') {
      svg.append(
        mk('path', { d: 'M10 30 L18 22 L32 23 L38 17 L41 21 L35 26 L34 36' }),
        mk('path', { d: 'M16 24 L14 36' }),
        mk('path', { d: 'M24 23 L23 36' }),
        mk('path', { d: 'M36 16 L33 11' }),
        mk('line', { x1: '6', y1: '36', x2: '15', y2: '36' })
      );
    } else if (id === 'mimic') {
      svg.append(
        mk('ellipse', { cx: '24', cy: '13', rx: '5.2', ry: '6.6' }),
        mk('path', { d: 'M15 21 L33 21 L35 34 L29 32 L24 35 L19 32 L13 34 Z' }),
        mk('line', { x1: '14', y1: '40', x2: '34', y2: '40' }),
        mk('path', { d: 'M36 10 C40 13, 40 18, 36 21' }),
        mk('path', { d: 'M39 7 C44 12, 44 19, 39 24' })
      );
    } else if (id === 'timber') {
      svg.append(
        mk('path', { d: 'M24 7 L14 23 L34 23 Z' }),
        mk('path', { d: 'M24 16 L11 33 L37 33 Z' }),
        mk('rect', { x: '21', y: '33', width: '6', height: '8' }),
        mk('line', { x1: '21', y1: '26', x2: '23', y2: '26' }),
        mk('line', { x1: '25', y1: '26', x2: '27', y2: '26' })
      );
    } else if (id === 'rootsnare') {
      svg.append(
        mk('ellipse', { cx: '24', cy: '34', rx: '14', ry: '4.5' }),
        mk('path', { d: 'M15 33 L18 16 L22 32' }),
        mk('path', { d: 'M22 32 L24 12 L27 32' }),
        mk('path', { d: 'M27 32 L31 17 L34 33' })
      );
    } else if (id === 'crowflock') {
      svg.append(
        mk('path', { d: 'M7 18 Q15 11 23 18' }),
        mk('path', { d: 'M25 14 Q33 8 41 15' }),
        mk('path', { d: 'M14 29 Q24 21 34 29' }),
        mk('circle', { cx: '24', cy: '29', r: '1.5' })
      );
    } else {
      svg.append(
        mk('path', { d: 'M11 31 L20 20 L34 19 L39 24 L31 28 L27 36' }),
        mk('path', { d: 'M19 20 L16 14 L23 18' }),
        mk('line', { x1: '7', y1: '24', x2: '15', y2: '24' }),
        mk('line', { x1: '6', y1: '29', x2: '13', y2: '29' })
      );
    }
    return svg;
  }

  function renderEntitiesSettings() {
    const container = $('entities-list');
    if (!container || !LO.Settings) return;
    const codex = Array.isArray(LO.Settings.ENTITY_CODEX) ? LO.Settings.ENTITY_CODEX : [];
    const discoveredMap = LO.Settings.getDiscoveredEntities ? LO.Settings.getDiscoveredEntities() : {};
    const investigatedMap = LO.Settings.getInvestigatedEntities ? LO.Settings.getInvestigatedEntities() : {};
    const total = codex.length;
    const unlockedCount = codex.filter(e => !!discoveredMap[e.id]).length;
    const investigatedCount = codex.filter(e => !!investigatedMap[e.id]).length;
    const pctDisc = total > 0 ? Math.round((unlockedCount / total) * 100) : 0;
    const pctInv = total > 0 ? Math.round((investigatedCount / total) * 100) : 0;

    container.innerHTML = '';

    // Collection progress header + dual progress bar
    const summary = document.createElement('div');
    summary.className = 'ent-summary';

    const sumTop = document.createElement('div');
    sumTop.className = 'ent-summary-top';

    const sumText = document.createElement('div');
    sumText.className = 'ent-summary-text';
    const sumLabel = document.createElement('span');
    sumLabel.className = 'ent-summary-title';
    sumLabel.textContent = 'HOLLOW CREEK BESTIARY';
    const sumCount = document.createElement('span');
    sumCount.className = 'ent-summary-count';
    sumCount.textContent = `${unlockedCount} / ${total} DISCOVERED (${pctDisc}%) · ${investigatedCount} / ${total} INVESTIGATED`;
    sumText.append(sumLabel, sumCount);
    sumTop.appendChild(sumText);

    if ((unlockedCount > 0 || investigatedCount > 0) && LO.Settings.resetDiscoveredEntities) {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'ent-reset-btn';
      resetBtn.textContent = 'RESET DOSSIER';
      resetBtn.addEventListener('click', () => {
        A.click(true);
        LO.Settings.resetDiscoveredEntities();
        renderEntitiesSettings();
      });
      sumTop.appendChild(resetBtn);
    }

    const track = document.createElement('div');
    track.className = 'ent-progress-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Entities encountered and investigated progress');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', String(total));
    track.setAttribute('aria-valuenow', String(unlockedCount));

    const fillDisc = document.createElement('div');
    fillDisc.className = 'ent-progress-fill discovered';
    fillDisc.style.width = `${pctDisc}%`;

    const fillInv = document.createElement('div');
    fillInv.className = 'ent-progress-fill investigated' + (investigatedCount >= total && total > 0 ? ' complete' : '');
    fillInv.style.width = `${pctInv}%`;

    track.append(fillDisc, fillInv);

    const subNote = document.createElement('div');
    subNote.className = 'ent-summary-note';
    subNote.textContent = investigatedCount >= total && total > 0
      ? 'Full Hollow Creek Bestiary & Lore archives recovered.'
      : 'Encounter entities to log survival notes, then survive or counter them in the field to unlock full Lore.';

    summary.append(sumTop, track, subNote);
    container.appendChild(summary);

    const grid = document.createElement('div');
    grid.className = 'ent-grid';

    codex.forEach(entry => {
      const unlocked = !!discoveredMap[entry.id];
      const investigated = !!investigatedMap[entry.id];
      const card = document.createElement('div');
      card.className = 'ent-card' + (unlocked ? ' unlocked' : ' locked') + (investigated ? ' investigated' : '');

      if (unlocked) {
        const sketchWrap = document.createElement('div');
        sketchWrap.className = 'ent-sketch-wrap';
        const canvas = document.createElement('canvas');
        canvas.className = 'ent-sketch';
        canvas.width = 192;
        canvas.height = 255;
        if (LO.renderEntitySketch) LO.renderEntitySketch(entry.id, canvas);
        sketchWrap.appendChild(canvas);

        const info = document.createElement('div');
        info.className = 'ent-info';

        const head = document.createElement('div');
        head.className = 'ent-card-head';
        const nameEl = document.createElement('div');
        nameEl.className = 'ent-name';
        nameEl.textContent = entry.name;
        const codeEl = document.createElement('div');
        codeEl.className = 'ent-code' + (investigated ? ' investigated' : '');
        codeEl.textContent = investigated
          ? `${entry.num} · ${entry.code} · FULLY INVESTIGATED`
          : `${entry.num} · ${entry.code}`;
        head.append(nameEl, codeEl);

        const threatEl = document.createElement('div');
        threatEl.className = 'ent-threat';
        threatEl.textContent = entry.threat;

        const descEl = document.createElement('p');
        descEl.className = 'ent-desc';
        descEl.textContent = entry.summary;

        const tipsHead = document.createElement('div');
        tipsHead.className = 'ent-tips-head';
        tipsHead.textContent = 'SURVIVAL NOTES';

        const tipsList = document.createElement('ul');
        tipsList.className = 'ent-tips';
        (entry.tips || []).forEach(tipText => {
          const li = document.createElement('li');
          li.textContent = tipText;
          tipsList.appendChild(li);
        });

        const loreBox = document.createElement('div');
        loreBox.className = 'ent-lore-box ' + (investigated ? 'unlocked' : 'locked');

        if (investigated) {
          const loreHead = document.createElement('div');
          loreHead.className = 'ent-lore-head';
          loreHead.textContent = 'LORE & ORIGINS';

          const loreBody = document.createElement('p');
          loreBody.className = 'ent-lore-text';
          loreBody.textContent = entry.lore || '';

          const loreInsp = document.createElement('div');
          loreInsp.className = 'ent-lore-insp';
          loreInsp.textContent = entry.loreInspirations || '';

          loreBox.append(loreHead, loreBody);
          if (entry.loreInspirations) loreBox.appendChild(loreInsp);
        } else {
          const loreHead = document.createElement('div');
          loreHead.className = 'ent-lore-head locked';
          loreHead.textContent = 'LORE · SEALED';

          const loreLockedText = document.createElement('div');
          loreLockedText.className = 'ent-lore-locked-msg';
          const goal = entry.investigationGoal || 'Survive and counter this entity in the field.';
          loreLockedText.textContent = `Complete full field investigation to unlock Lore — ${goal}`;

          loreBox.append(loreHead, loreLockedText);
        }

        info.append(head, threatEl, descEl, tipsHead, tipsList, loreBox);
        card.append(sketchWrap, info);
      } else {
        const hintText = entry.lockedTooltip || 'Origin: Unknown disturbance reported in Hollow Creek.';
        const iconBox = document.createElement('div');
        iconBox.className = 'ent-sketch-wrap locked';
        iconBox.tabIndex = 0;
        iconBox.setAttribute('role', 'img');
        iconBox.setAttribute('aria-label', `Locked Entity ${entry.num}. ${hintText}`);
        iconBox.setAttribute('title', hintText);

        const qMark = document.createElement('div');
        qMark.className = 'ent-locked-badge';
        qMark.textContent = '?';

        const svgIcon = createLockedEntityIcon(entry.id);

        const hintFoot = document.createElement('div');
        hintFoot.className = 'ent-locked-hover-cue';
        hintFoot.textContent = 'HOVER FOR CLUE';

        const tooltip = document.createElement('div');
        tooltip.className = 'ent-tooltip';
        tooltip.setAttribute('role', 'tooltip');
        const tipTitle = document.createElement('div');
        tipTitle.className = 'ent-tooltip-head';
        tipTitle.textContent = `FILE ${entry.num} · ORIGIN INTEL`;
        const tipBody = document.createElement('div');
        tipBody.className = 'ent-tooltip-body';
        tipBody.textContent = hintText;
        tooltip.append(tipTitle, tipBody);

        iconBox.append(qMark, svgIcon, hintFoot, tooltip);

        const info = document.createElement('div');
        info.className = 'ent-info';

        const head = document.createElement('div');
        head.className = 'ent-card-head';
        const nameEl = document.createElement('div');
        nameEl.className = 'ent-name';
        nameEl.textContent = 'UNIDENTIFIED ENTITY';
        const codeEl = document.createElement('div');
        codeEl.className = 'ent-code';
        codeEl.textContent = `ENTRY ${entry.num} · [CLASSIFIED]`;
        head.append(nameEl, codeEl);

        const descEl = document.createElement('p');
        descEl.className = 'ent-desc';
        descEl.textContent = 'Encounter this creature in Hollow Creek to unlock its field sketch, classification, and survival notes.';

        info.append(head, descEl);
        card.append(iconBox, info);
      }

      grid.appendChild(card);
    });

    container.appendChild(grid);
  }

  let settingsTab = 'all';
  function setSettingsTab(tab) {
    settingsTab = tab || 'all';
    document.querySelectorAll('#settings-tabs button[data-stab]').forEach(b => {
      b.classList.toggle('active', b.dataset.stab === settingsTab);
    });
    document.querySelectorAll('#settings .settings-group').forEach(g => {
      const cat = g.dataset.scat;
      g.classList.toggle('hidden', settingsTab !== 'all' && cat !== settingsTab);
    });
  }
  let bestiaryTab = 'bestiary';
  function setBestiaryTab(tab) {
    bestiaryTab = (tab === 'progress') ? 'progress' : 'bestiary';
    document.querySelectorAll('#bp-tabs button[data-bptab]').forEach(b => {
      const on = b.dataset.bptab === bestiaryTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('#bestiary .bp-pane').forEach(p => {
      p.classList.toggle('hidden', p.dataset.bpane !== bestiaryTab);
    });
  }
  function renderKeybindRemapList() {
    const wrap = $('keybind-remap-list');
    if (!wrap || !LO.Settings || !LO.Settings.KEYBIND_ACTIONS) return;
    const fmt = LO.Settings.formatKeyCode || (c => c);
    wrap.innerHTML = '';
    LO.Settings.KEYBIND_ACTIONS.forEach(act => {
      const row = document.createElement('div');
      row.className = 'opt-row kb-remap-row';
      const lbl = document.createElement('div');
      lbl.className = 'opt-label';
      lbl.textContent = act.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'keybind-btn';
      btn.textContent = fmt(LO.Settings.getKeybind(act.id));
      btn.onclick = ev => {
        ev.stopPropagation();
        cancelKeybindListen();
        btn.classList.add('listening');
        btn.textContent = 'PRESS KEY...';
        const cleanup = () => {
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('pointerdown', onOutside, true);
          btn.classList.remove('listening');
          btn.textContent = fmt(LO.Settings.getKeybind(act.id));
          if (activeKeybindCleanup === cleanup) activeKeybindCleanup = null;
        };
        const onKey = ke => {
          ke.preventDefault();
          ke.stopPropagation();
          if (ke.code && ke.code !== 'Escape' && ke.code !== 'Unidentified') {
            LO.Settings.setKeybind(act.id, ke.code);
            syncVoiceKeybindLabels();
          }
          cleanup();
        };
        const onOutside = pe => { if (pe.target !== btn) cleanup(); };
        activeKeybindCleanup = cleanup;
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('pointerdown', onOutside, true);
      };
      row.append(lbl, btn);
      wrap.appendChild(row);
    });
  }
  let _lastSlotOrderSig = '';
  function applyItemSlotOrder() {
    const bar = $('item-bar');
    if (!bar || !LO.Settings || !LO.Settings.getSlotOrder || !LO.Settings.SLOT_META) return;
    const order = LO.Settings.getSlotOrder();
    const sig = order.join(',');
    if (sig === _lastSlotOrderSig) return;
    _lastSlotOrderSig = sig;
    for (let i = 0; i < order.length; i++) {
      const m = LO.Settings.SLOT_META[order[i]];
      if (!m) continue;
      const el = $(m.domId);
      if (el) bar.appendChild(el);
    }
  }
  function renderSlotOrderList() {
    const wrap = $('slot-order-list');
    const hint = $('slot-order-hint');
    const rstBtn = $('reset-slot-order-btn');
    if (!wrap || !LO.Settings || !LO.Settings.getSlotOrder || !LO.Settings.SLOT_META) return;
    const unlocked = !!(LO.Settings.hasBeatenNormal && LO.Settings.hasBeatenNormal());
    const fmt = LO.Settings.formatKeyCode || (c => c);
    if (hint) {
      hint.classList.toggle('unlocked', unlocked);
      hint.textContent = unlocked
        ? 'Unlocked: reorder slots and their keys update automatically. Empty items stay hidden.'
        : 'Beat the game on Normal once to customize slot order. Default order stays locked until then (empty items stay hidden).';
    }
    if (rstBtn) rstBtn.disabled = !unlocked;
    const order = LO.Settings.getSlotOrder();
    wrap.innerHTML = '';
    const moveSlot = (idx, delta) => {
      if (!unlocked) return;
      const target = idx + delta;
      if (target < 0 || target >= order.length) return;
      const next = order.slice();
      const aId = next[idx];
      const bId = next[target];
      next[idx] = bId;
      next[target] = aId;
      // Swap keybinds of the two swapped slots so key numbers follow the new order
      const mA = LO.Settings.SLOT_META[aId];
      const mB = LO.Settings.SLOT_META[bId];
      if (mA && mB && LO.Settings.getKeybind && LO.Settings.setKeybind) {
        const kA = LO.Settings.getKeybind(mA.keyAction);
        const kB = LO.Settings.getKeybind(mB.keyAction);
        LO.Settings.setKeybind(mA.keyAction, kB);
        LO.Settings.setKeybind(mB.keyAction, kA);
      }
      LO.Settings.setSlotOrder(next);
      A.click && A.click(true);
      _lastSlotOrderSig = '';
      applyItemSlotOrder();
      renderSlotOrderList();
      renderKeybindRemapList();
      syncVoiceKeybindLabels();
    };
    order.forEach((id, idx) => {
      const m = LO.Settings.SLOT_META[id];
      if (!m) return;
      const row = document.createElement('div');
      row.className = 'slot-order-row' + (unlocked ? '' : ' locked');
      const info = document.createElement('div');
      info.className = 'slot-order-info';
      const pos = document.createElement('span');
      pos.className = 'slot-order-pos';
      pos.textContent = `${idx + 1}.`;
      const name = document.createElement('span');
      name.className = 'slot-order-name';
      name.textContent = m.label;
      const key = document.createElement('span');
      key.className = 'slot-order-key';
      key.textContent = fmt(LO.Settings.getKeybind(m.keyAction));
      info.append(pos, name, key);
      const btns = document.createElement('div');
      btns.className = 'slot-order-btns';
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'slot-order-move-btn';
      upBtn.textContent = '▲';
      upBtn.title = `Move ${m.label} earlier`;
      upBtn.disabled = !unlocked || idx === 0;
      upBtn.onclick = ev => { ev.stopPropagation(); moveSlot(idx, -1); };
      const dnBtn = document.createElement('button');
      dnBtn.type = 'button';
      dnBtn.className = 'slot-order-move-btn';
      dnBtn.textContent = '▼';
      dnBtn.title = `Move ${m.label} later`;
      dnBtn.disabled = !unlocked || idx === order.length - 1;
      dnBtn.onclick = ev => { ev.stopPropagation(); moveSlot(idx, 1); };
      btns.append(upBtn, dnBtn);
      row.append(info, btns);
      wrap.appendChild(row);
    });
  }

  function formatRunTime(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function renderProgressPanel() {
    const statsGrid = $('prog-stats-grid');
    const medalsGrid = $('prog-medals-grid');
    const achGrid = $('prog-ach-grid');
    const gearGrid = $('prog-gear-grid');
    if (!LO.Settings) return;
    const st = S.stats || {};
    const escapes = st.escapes || 0;
    const total = st.totalRuns || 0;
    const winRate = total > 0 ? Math.round((escapes / total) * 100) + '%' : '—';
    const hiDiff = st.highestDifficulty ? String(st.highestDifficulty).toUpperCase() : 'NONE';
    const bestTime = st.bestEscapeSec !== null && st.bestEscapeSec !== undefined ? formatRunTime(st.bestEscapeSec) : '—';
    const lowDmg = st.lowestDamageEscape !== null && st.lowestDamageEscape !== undefined ? `${st.lowestDamageEscape} HP` : '—';
    if (statsGrid) {
      const cells = [
        ['TOTAL RUNS', total],
        ['ESCAPES', escapes],
        ['BAD ENDINGS', st.secretEscapes || 0],
        ['TRUE ENDINGS', st.trueEscapes || 0],
        ['DEATHS', st.deaths || 0],
        ['WIN RATE', winRate],
        ['BEST TIME', bestTime],
        ['HIGHEST TIER', hiDiff],
        ['LOWEST DMG', lowDmg],
        ['ITEMS USED', st.totalItemsUsed || 0],
        ['REVIVES', st.totalRevives || 0],
      ];
      statsGrid.innerHTML = cells.map(([k, v]) =>
        `<div class="prog-stat-card"><div class="prog-stat-label">${escHtml(k)}</div><div class="prog-stat-val">${escHtml(String(v))}</div></div>`
      ).join('');
    }
    if (medalsGrid && LO.Settings.getDifficultyMedals) {
      const m = LO.Settings.getDifficultyMedals();
      const medalDefs = [
        ['easy', 'EASY', 'Neutral Ending'],
        ['normal', 'NORMAL', 'Neutral Ending'],
        ['hard', 'HARD', 'Neutral Ending'],
        ['nightmare', 'NIGHTMARE', 'Neutral Ending'],
        ['insanity', 'INSANITY', 'Neutral Ending'],
        ['unfair', 'UNFAIR', 'Neutral Ending'],
        ['secret', 'OVERRIDE', 'Bad Ending'],
      ];
      medalsGrid.innerHTML = medalDefs.map(([id, label, sub]) =>
        `<div class="prog-medal ${m[id] ? 'earned' : 'locked'} medal-${id}">
          <div class="prog-medal-icon" aria-hidden="true">${m[id] ? (id === 'secret' ? '◈' : '★') : '◇'}</div>
          <div class="prog-medal-name">${escHtml(label)}</div>
          <div class="prog-medal-sub">${m[id] ? 'EARNED' : escHtml(sub)}</div>
        </div>`
      ).join('');
    }
    if (gearGrid) {
      gearGrid.innerHTML = (LO.Settings.GEAR_CATALOG || []).map(g => {
        const unlocked = LO.Settings.isGearUnlocked(g.id);
        const enabled = LO.Settings.isGearEnabled(g.id);
        return `<div class="prog-gear-card ${unlocked ? 'unlocked' : 'locked'}">
          <div class="prog-gear-top">
            <div>
              <div class="prog-gear-name">${escHtml(g.name)}</div>
              <div class="prog-gear-tag">${escHtml(g.tag)}</div>
            </div>
            ${unlocked
              ? `<button type="button" class="prog-gear-toggle ${enabled ? 'on' : ''}" data-gear-toggle="${escHtml(g.id)}">${enabled ? 'EQUIPPED' : 'OFF'}</button>`
              : `<span class="prog-gear-lock">LOCKED</span>`}
          </div>
          <div class="prog-gear-eff">${escHtml(g.effect)}</div>
          <div class="prog-gear-req">${unlocked ? 'Unlocked' : escHtml(g.requirement)}</div>
        </div>`;
      }).join('');
      gearGrid.querySelectorAll('button[data-gear-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
          const gid = btn.dataset.gearToggle;
          if (!gid) return;
          A.click && A.click(true);
          LO.Settings.toggleGearEnabled(gid);
          renderProgressPanel();
        });
      });
    }
    if (achGrid && LO.Settings.ACHIEVEMENT_CATALOG) {
      achGrid.innerHTML = LO.Settings.ACHIEVEMENT_CATALOG.map(a => {
        const got = LO.Settings.isAchievementUnlocked && LO.Settings.isAchievementUnlocked(a.id);
        return `<div class="prog-ach-card ${got ? 'earned' : 'locked'}">
          <div class="prog-ach-top">
            <span class="prog-ach-name">${escHtml(a.name)}</span>
            <span class="prog-ach-tag">${got ? 'UNLOCKED' : escHtml(a.tag)}</span>
          </div>
          <div class="prog-ach-desc">${escHtml(a.desc)}</div>
        </div>`;
      }).join('');
    }
  }

  let _lastSummaryOpenFrom = 'title';
  function renderRunSummary(summary) {
    const sum = summary || (S.stats && S.stats.lastRunSummary);
    if (!sum) return false;
    const escaped = sum.outcome === 'escaped';
    const isTrueEnd = escaped && sum.endingType === 'signal_stabilized';
    const isSecret = escaped && sum.endingType === 'secret_override';
    const isUnranked = !!(sum.unranked || hasAnyModifier(sum.modifiers));
    const kicker = $('sum-kicker');
    const title = $('sum-title');
    if (kicker) {
      kicker.textContent = isUnranked
        ? 'UNRANKED — MODIFIERS ACTIVE'
        : (isTrueEnd ? 'TRUE ENDING — HOLLOW CREEK SAVED' : (isSecret ? 'BAD ENDING — BROADCAST OVERRIDDEN' : (escaped ? 'NEUTRAL ENDING — EVACUATION CONFIRMED' : 'INVESTIGATION TERMINATED')));
      kicker.classList.toggle('unranked', isUnranked);
      kicker.classList.toggle('win', !isUnranked && escaped);
      kicker.classList.toggle('loss', !isUnranked && !escaped);
    }
    if (title) title.textContent = isTrueEnd ? 'SIGNAL STABILIZED' : (isSecret ? 'SIGNAL TERMINATED' : (escaped ? 'ESCAPED HOLLOW CREEK' : (sum.cause ? `KIA — ${String(sum.cause).toUpperCase()}` : 'YOU DIED')));
    const unrNote = $('sum-unranked-note');
    if (unrNote) unrNote.hidden = !isUnranked;
    const grid = $('sum-stats-grid');
    if (grid) {
      const modStr = formatModifierLabel(Object.assign({ preset: 'custom' }, sum.modifiers || {}, { difficulty: sum.difficulty }));
      const cells = [
        ['MODE', isUnranked ? 'UNRANKED (MODS)' : 'RANKED · STANDARD'],
        ['ENDING', escaped ? (isTrueEnd ? 'TRUE · SIGNAL STABILIZED' : (isSecret ? 'BAD · SIGNAL TERMINATED' : 'NEUTRAL ENDING')) : '—'],
        ['DIFFICULTY', String(sum.difficulty || 'normal').toUpperCase()],
        ['RUN TIME', formatRunTime(sum.durationSec)],
        ['DAMAGE TAKEN', `${sum.damageTaken || 0} HP`],
        ['ITEMS USED', sum.itemsUsed || 0],
        ['STORM', sum.stormSurvived ? 'SURVIVED' : 'CALM'],
        ['MODIFIERS', modStr],
        ['BUILD', 'v' + (sum.version || S.gameVersion || '2.9.4')],
      ];
      grid.innerHTML = cells.map(([k, v]) =>
        `<div class="prog-stat-card"><div class="prog-stat-label">${escHtml(k)}</div><div class="prog-stat-val">${escHtml(String(v))}</div></div>`
      ).join('');
    }
    const recWrap = $('sum-records-wrap');
    const recList = $('sum-records-list');
    if (recWrap && recList) {
      const recs = (!isUnranked ? ([]).concat(sum.newRecords || [], sum.newMedals || []) : []);
      recWrap.hidden = !recs.length;
      recList.innerHTML = recs.map(r => `<div class="sum-item">${escHtml(r)}</div>`).join('');
    }
    const unlWrap = $('sum-unlocks-wrap');
    const unlList = $('sum-unlocks-list');
    if (unlWrap && unlList) {
      const unls = (!isUnranked && Array.isArray(sum.newUnlocks)) ? sum.newUnlocks : [];
      unlWrap.hidden = !unls.length;
      const cat = (LO.Settings && LO.Settings.GEAR_CATALOG) || [];
      unlList.innerHTML = unls.map(id => {
        const g = cat.find(x => x.id === id);
        return `<div class="sum-item unlock">${escHtml(g ? `${g.name} (${g.tag})` : id)}</div>`;
      }).join('');
    }
    const achWrap = $('sum-ach-wrap');
    const achList = $('sum-ach-list');
    if (achWrap && achList) {
      const achs = (!isUnranked && Array.isArray(sum.newAchievements)) ? sum.newAchievements : [];
      achWrap.hidden = !achs.length;
      const cat = (LO.Settings && LO.Settings.ACHIEVEMENT_CATALOG) || [];
      achList.innerHTML = achs.map(id => {
        const a = cat.find(x => x.id === id);
        return `<div class="sum-item ach">${escHtml(a ? `${a.name} — ${a.desc}` : id)}</div>`;
      }).join('');
    }
    const retryBtn = $('sum-retry-btn');
    if (retryBtn) retryBtn.style.display = ((Net && Net.isClient && Net.isClient()) || (LO.activeRunMods && LO.activeRunMods.hardcore)) ? 'none' : '';
    return true;
  }

  function openRunSummary(summary, fromState) {
    let ok = renderRunSummary(summary);
    if (!ok) {
      const fallback = {
        outcome: state === 'credits' ? 'escaped' : (state === 'dead' ? 'died' : 'escaped'),
        endingType: (mission && mission.signalStabilized) ? 'signal_stabilized' : ((mission && mission.secretOverride) ? 'secret_override' : 'standard'),
        difficulty: (LO.activeRunMods && LO.activeRunMods.difficulty) || 'normal',
        durationSec: _runStartMs > 0 ? Math.max(0, Math.round((Date.now() - _runStartMs) / 1000)) : Math.round(gameTime || 0),
        damageTaken: player ? (player.runDamageTaken || 0) : 0,
        itemsUsed: player ? (player.runItemsUsed || 0) : 0,
        stormSurvived: !!_runStormSurvived,
        modifiers: LO.activeRunMods || {},
        version: (V && V().id) || S.gameVersion || '2.9.4',
        unranked: !!hasAnyModifier(LO.activeRunMods),
        newRecords: [], newMedals: [], newUnlocks: [], newAchievements: [],
      };
      ok = renderRunSummary(fallback);
    }
    if (!ok) return;
    _lastSummaryOpenFrom = fromState || state || 'title';
    const el = $('run-summary');
    if (el) el.classList.add('active');
  }
  function closeRunSummary() {
    const el = $('run-summary');
    if (el) el.classList.remove('active');
  }

  function renderUnifiedSettings() {
    micCalRefs = null;
    renderOptions('graphics-list', LO.Settings.GRAPHICS_OPTIONS);
    if (LO.pwa && LO.pwa.syncUI) LO.pwa.syncUI();
    const aOpts = LO.Settings.AUDIO_OPTIONS || [];
    const ctrlIdx = aOpts.findIndex(o => o.section === 'GAMEPLAY' || o.section === 'CONTROLS');
    const audioOnly = ctrlIdx >= 0 ? aOpts.slice(0, ctrlIdx) : aOpts;
    const ctrlOnly = ctrlIdx >= 0 ? aOpts.slice(ctrlIdx) : [];
    renderOptions('audio-list', audioOnly);
    renderOptions('controls-list', ctrlOnly);
    renderOptions('accessibility-list', LO.Settings.ACCESSIBILITY_OPTIONS || []);
    renderSlotOrderList();
    const rstSlotBtn = $('reset-slot-order-btn');
    if (rstSlotBtn) {
      rstSlotBtn.onclick = () => {
        if (!LO.Settings.hasBeatenNormal || !LO.Settings.hasBeatenNormal()) return;
        A.click && A.click(true);
        LO.Settings.resetSlotOrder();
        if (LO.Settings.SLOT_META && LO.Settings.DEFAULT_KEYBINDS && LO.Settings.setKeybind) {
          Object.keys(LO.Settings.SLOT_META).forEach(id => {
            const act = LO.Settings.SLOT_META[id].keyAction;
            if (act && LO.Settings.DEFAULT_KEYBINDS[act]) {
              LO.Settings.setKeybind(act, LO.Settings.DEFAULT_KEYBINDS[act]);
            }
          });
        }
        _lastSlotOrderSig = '';
        applyItemSlotOrder();
        renderSlotOrderList();
        renderKeybindRemapList();
        syncVoiceKeybindLabels();
      };
    }
    renderKeybindRemapList();
    const rstBtn = $('reset-keybinds-btn');
    if (rstBtn) {
      rstBtn.onclick = () => {
        A.click && A.click(true);
        LO.Settings.resetKeybinds();
        renderSlotOrderList();
        renderKeybindRemapList();
        syncVoiceKeybindLabels();
      };
    }
    syncVoiceKeybindLabels();
    setSettingsTab(settingsTab);
    updateMicCalibratorUI(0);
  }

  const REBUILD_KEYS = ['textures', 'lighting', 'quality', 'viewDistance'];
  function changeSetting(key, value) {
    if (key === 'renderScale' || key === 'quality' || key === 'dynamicRes') {
      _dynScaleMult = 1.0;
      _dynHighSec = 0;
      _dynCooldown = 1.5;
    }
    const beforeUltra = useTitleUltra();
    const before = { antialias: S.antialias, textures: S.textures, lighting: S.lighting, quality: S.quality, viewDistance: S.viewDistance };
    LO.Settings.set(key, value);
    const afterUltra = useTitleUltra();
    const needRebuild = before.textures !== S.textures || before.lighting !== S.lighting ||
      (before.quality === 'potato') !== (S.quality === 'potato') ||
      (before.quality === 'low') !== (S.quality === 'low') ||
      (before.viewDistance === 'near') !== (S.viewDistance === 'near');
    if (state === 'title') {
      if (beforeUltra !== afterUltra || (!afterUltra && REBUILD_KEYS.includes(key) && needRebuild)) {
        const titleUltra = afterUltra;
        withEffectiveSettings(titleUltra, () => {
          if (!renderer || _glContextLost || (!titleUltra && before.antialias !== S.antialias) || (beforeUltra !== afterUltra)) {
            createRenderer(titleUltra);
          }
        });
        ensurePendingRunSeeds(false);
        buildWorld(pendingRunSeed, pendingEvSeed, titleUltra);
        setupTitleScene();
        _lastTitleShotId = null;
      }
    } else {
      if (before.antialias !== S.antialias) createRenderer();
      if (needRebuild && REBUILD_KEYS.includes(key)) worldDirty = true;
    }
    applyDisplay();
  }

  function syncVersionUI() {
    const latest = (LO.VERSIONS && LO.VERSIONS[0] && LO.VERSIONS[0].id) || '2.6';
    const cur = S.gameVersion || latest;
    const btn = $('version-btn');
    if (btn) btn.textContent = 'v' + cur;
    document.querySelectorAll('#updates .upd').forEach(u => {
      const match = u.dataset.ver === cur;
      u.classList.toggle('active-ver', match);
      const h3 = u.querySelector('h3');
      if (!h3) return;
      let sp = h3.querySelector('span');
      if (match) {
        if (!sp) { sp = document.createElement('span'); h3.appendChild(sp); }
        sp.textContent = cur === latest ? 'current' : 'playing';
      } else if (sp) {
        sp.remove();
      }
    });
  }

  function renderVersions() {
    const list = $('version-list');
    if (!list || !LO.VERSIONS) return;
    list.innerHTML = '';
    const latest = (LO.VERSIONS[0] && LO.VERSIONS[0].id) || '2.6';
    const cur = S.gameVersion || latest;
    LO.VERSIONS.forEach((v, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ver-item' + (v.id === cur ? ' selected' : '');
      const top = document.createElement('div'); top.className = 'ver-top';
      const num = document.createElement('span'); num.className = 'ver-num'; num.textContent = v.label;
      const badge = document.createElement('span'); badge.className = 'ver-badge';
      badge.textContent = v.id === cur ? 'ACTIVE' : idx === 0 ? 'LATEST' : 'SELECT';
      top.append(num, badge);
      const era = document.createElement('div'); era.className = 'ver-era'; era.textContent = v.era;
      b.append(top, era);
      b.onclick = () => {
        A.click(true);
        LO.Settings.set('autoLatest', v.id === latest ? latest : 'pinned');
        LO.Settings.set('gameVersion', v.id);
        syncVersionUI();
        syncCoopVersionBadge();
        renderVersions();
        if (Net && Net.isHost && Net.isHost() && Net.setHostVersion) Net.setHostVersion(v.id);
        if (state === 'title') {
          ensurePendingRunSeeds(true);
          buildWorld(pendingRunSeed, pendingEvSeed, useTitleUltra());
          setupTitleScene();
        } else {
          worldDirty = true;
        }
        closePanel();
      };
      list.appendChild(b);
    });
  }

  function syncCoopVersionBadge() {
    const ver = (Net && Net.isCoop() && Net.hostVersion) ? Net.hostVersion : (S.gameVersion || '2.8.4');
    const el = $('coop-ver-badge');
    if (el) {
      el.textContent = 'v' + ver;
      const isClient = !!(Net && Net.isClient && Net.isClient());
      el.disabled = isClient;
      el.title = isClient ? 'Build version controlled by host' : 'Click to change build version';
    }
    const hostVerBtn = $('coop-host-ver-btn');
    if (hostVerBtn) {
      hostVerBtn.textContent = 'v' + (S.gameVersion || '2.8.4');
    }
    const soloVerBtn = $('solo-ver-btn');
    if (soloVerBtn) {
      soloVerBtn.textContent = 'v' + (S.gameVersion || '2.8.4');
    }
  }

  let mpActiveTab = 'join';
  let mpHostVisibility = 'public';
  let mpHostPassRequired = false;
  let mpRoomsPollTimer = null;
  let mpRoomsHooks = null;

  function stopMpRoomsPoll() {
    if (mpRoomsPollTimer) {
      clearInterval(mpRoomsPollTimer);
      mpRoomsPollTimer = null;
    }
  }

  function startMpRoomsPoll() {
    stopMpRoomsPoll();
    if (mpActiveTab !== 'join') return;
    if (mpRoomsHooks && mpRoomsHooks.refresh) {
      mpRoomsHooks.refresh(true);
      mpRoomsPollTimer = setInterval(() => {
        const panel = $('coop-join');
        if (panel && panel.classList.contains('active') && mpActiveTab === 'join') {
          mpRoomsHooks.refresh(false);
        } else {
          stopMpRoomsPoll();
        }
      }, 5000);
    }
  }

  function setMpTab(tab) {
    mpActiveTab = tab === 'host' ? 'host' : 'join';
    const tabJoin = $('mp-tab-join');
    const tabHost = $('mp-tab-host');
    const paneJoin = $('mp-pane-join');
    const paneHost = $('mp-pane-host');
    if (tabJoin) {
      tabJoin.classList.toggle('active', mpActiveTab === 'join');
      tabJoin.setAttribute('aria-selected', mpActiveTab === 'join' ? 'true' : 'false');
    }
    if (tabHost) {
      tabHost.classList.toggle('active', mpActiveTab === 'host');
      tabHost.setAttribute('aria-selected', mpActiveTab === 'host' ? 'true' : 'false');
    }
    if (paneJoin) {
      paneJoin.classList.toggle('active', mpActiveTab === 'join');
      paneJoin.hidden = mpActiveTab !== 'join';
    }
    if (paneHost) {
      paneHost.classList.toggle('active', mpActiveTab === 'host');
      paneHost.hidden = mpActiveTab !== 'host';
    }
    const hostErr = $('coop-host-status');
    if (hostErr) { hostErr.textContent = ''; hostErr.classList.remove('err'); }
    if (mpActiveTab === 'join') {
      const panel = $('coop-join');
      if (panel && panel.classList.contains('active')) startMpRoomsPoll();
    } else {
      stopMpRoomsPoll();
      if (mpRoomsHooks && mpRoomsHooks.hidePassPrompt) mpRoomsHooks.hidePassPrompt();
      setHostModeTab(hostModeTab);
    }
  }

  function setSoloModeTab(tab) {
    soloModeTab = tab === 'modifiers' ? 'modifiers' : 'standard';
    const tStd = $('solo-tab-standard');
    const tMod = $('solo-tab-modifiers');
    const pStd = $('solo-pane-standard');
    const pMod = $('solo-pane-modifiers');
    if (tStd) { tStd.classList.toggle('active', soloModeTab === 'standard'); tStd.setAttribute('aria-selected', soloModeTab === 'standard' ? 'true' : 'false'); }
    if (tMod) { tMod.classList.toggle('active', soloModeTab === 'modifiers'); tMod.setAttribute('aria-selected', soloModeTab === 'modifiers' ? 'true' : 'false'); }
    if (pStd) { pStd.classList.toggle('active', soloModeTab === 'standard'); pStd.hidden = soloModeTab !== 'standard'; }
    if (pMod) { pMod.classList.toggle('active', soloModeTab === 'modifiers'); pMod.hidden = soloModeTab !== 'modifiers'; }
  }

  function setHostModeTab(tab) {
    hostModeTab = tab === 'modifiers' ? 'modifiers' : 'standard';
    const tStd = $('host-tab-standard');
    const tMod = $('host-tab-modifiers');
    const pStd = $('host-pane-standard');
    const pMod = $('host-pane-modifiers');
    if (tStd) { tStd.classList.toggle('active', hostModeTab === 'standard'); tStd.setAttribute('aria-selected', hostModeTab === 'standard' ? 'true' : 'false'); }
    if (tMod) { tMod.classList.toggle('active', hostModeTab === 'modifiers'); tMod.setAttribute('aria-selected', hostModeTab === 'modifiers' ? 'true' : 'false'); }
    if (pStd) pStd.hidden = hostModeTab !== 'standard';
    if (pMod) pMod.hidden = hostModeTab !== 'modifiers';
    const hb = $('coop-host-btn');
    if (hb) hb.textContent = hostModeTab === 'modifiers' ? 'HOST MODDED CO-OP' : 'HOST CO-OP RUN';
  }

  function openPanel(id, from) {
    menuReturn = from;
    hideAllScreens();
    if (id !== 'coop-join') stopMpRoomsPoll();
    if (id === 'settings' || id === 'graphics' || id === 'audio') {
      if (id === 'graphics') settingsTab = 'graphics';
      else if (id === 'audio') settingsTab = 'audio';
      id = 'settings';
      renderUnifiedSettings();
    }
    if (id === 'credits-panel') {
      settingsTab = 'credits';
      id = 'settings';
      renderUnifiedSettings();
    }
    if (id === 'progress') {
      bestiaryTab = 'progress';
      id = 'bestiary';
    }
    if (id === 'bestiary') {
      renderEntitiesSettings();
      renderProgressPanel();
      setBestiaryTab(bestiaryTab);
    }
    if (id === 'versions') renderVersions();
    if (id === 'updates') syncVersionUI();
    if (id === 'coop-join' || id === 'coop-lobby') {
      const saved = loadSavedCallsign();
      const jEl = $('coop-name-join');
      const lEl = $('coop-name-lobby');
      if (saved && ((jEl && !jEl.value.trim()) || (lEl && !lEl.value.trim()))) {
        syncCallsignInputs(saved);
      }
      if (id === 'coop-join') {
        const js = $('coop-join-status');
        if (js && !(Net && Net.isCoop())) { js.textContent = ''; js.classList.remove('err'); js.style.color = ''; }
        const hs = $('coop-host-status');
        if (hs) { hs.textContent = ''; hs.classList.remove('err'); }
        if (mpRoomsHooks && mpRoomsHooks.hidePassPrompt) mpRoomsHooks.hidePassPrompt();
      }
      syncCoopVersionBadge();
      if (id === 'coop-lobby') {
        if (!Net || !Net.roomCode) {
          const rc = $('coop-room-code'); if (rc) rc.textContent = '-----';
          const rm = $('coop-lobby-room-meta'); if (rm) rm.textContent = '';
          const vb = $('coop-lobby-vis-btn'); if (vb) vb.style.display = 'none';
        }
        updateVoiceUI();
      }
    }
    if (id !== 'settings' && Net && Net.stopMicMonitor) {
      Net.stopMicMonitor();
      micCalPeakPct = 0;
    }
    if (id === 'solo-setup') { syncCoopVersionBadge(); setSoloModeTab(soloModeTab); }
    show(id);
    if (id === 'coop-join') {
      setMpTab(mpActiveTab);
    }
    updateMatchIdWatermark();
    if (id === 'settings') updateMicCalibratorUI(0);
  }
  function closePanel() {
    cancelKeybindListen();
    stopMpRoomsPoll();
    if (Net && Net.stopMicMonitor) Net.stopMicMonitor();
    micCalPeakPct = 0;
    hideAllScreens();
    if (menuReturn === 'pause' || coopMenuOpen || state === 'paused') { show('pause'); show('hud'); }
    else if (menuReturn === 'lobby') { show('coop-lobby'); }
    else if (menuReturn === 'solo-setup') { openPanel('solo-setup', 'title'); return; }
    else if (menuReturn === 'coop-join') { openPanel('coop-join', 'title'); return; }
    else if (state === 'play' || state === 'spectate') { show('hud'); }
    else if (state === 'credits') { goTitle(); return; }
    else show('title');
    updateMatchIdWatermark();
  }
  document.addEventListener('wheel', e => {
    const t = e.target;
    const scr = t && t.closest ? t.closest('.panel-screen.active, #pause.active') : null;
    if (!scr || e.ctrlKey || e.deltaY === 0) return;
    if (t.closest('.mp-tab-body, .panel-body, .panel.small, .mp-rooms-list, .coop-chat-log, textarea, select')) return;
    const scroller = scr.querySelector('.mp-tab-body, .panel-body, .panel.small');
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) return;
    scroller.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * scroller.clientHeight : e.deltaY;
    e.preventDefault();
  }, { passive: false });

  let adminAuthOpen = false;
  let adminAuthReturn = 'title';
  let adminInitialized = false;
  function ensureAdminInit() {
    if (!adminInitialized && LO.isTesting && LO.admin && LO.admin.init) {
      adminInitialized = true;
      LO.admin.init();
    }
  }
  function openAdminAuthModal(from) {
    const modal = $('admin-auth-modal');
    if (!modal || adminAuthOpen) return;
    adminAuthReturn = from || (state === 'paused' || coopMenuOpen ? 'pause' : state === 'play' ? 'play' : 'title');
    adminAuthOpen = true;
    if (adminAuthReturn === 'play') {
      if (player) player.enabled = false;
      if (document.pointerLockElement) document.exitPointerLock();
    }
    const inp = $('adm-auth-input');
    const err = $('adm-auth-error');
    const btn = $('adm-auth-submit');
    if (err) err.textContent = '';
    if (btn) { btn.disabled = false; btn.textContent = 'VERIFY'; }
    if (inp) inp.value = '';
    modal.classList.add('active');
    setTimeout(() => { if (adminAuthOpen && inp) inp.focus(); }, 0);
  }
  function closeAdminAuthModal(restorePlay) {
    if (!adminAuthOpen) return;
    adminAuthOpen = false;
    const modal = $('admin-auth-modal');
    if (modal) modal.classList.remove('active');
    const inp = $('adm-auth-input');
    if (inp) inp.value = '';
    if (restorePlay && adminAuthReturn === 'play' && state === 'play' && !coopMenuOpen && !(LO.admin && LO.admin.open)) {
      if (player) player.enabled = true;
      lockPointer();
    }
  }

  function restoreLocalVersion() {
    if (savedLocalVersion !== null) {
      S.gameVersion = savedLocalVersion;
      savedLocalVersion = null;
      syncVersionUI();
      syncCoopVersionBadge();
      worldDirty = true;
    }
  }

  function applyHostVersion(ver) {
    if (!ver) return;
    if (savedLocalVersion === null) savedLocalVersion = S.gameVersion;
    if (S.gameVersion !== ver) {
      S.gameVersion = ver;
      syncVersionUI();
      worldDirty = true;
    }
    syncCoopVersionBadge();
  }

  // ============================================================
  //  TITLE SCREEN
  // ============================================================
  let titleT = 0;
  const _titleCullCam = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
  const _titleFrustum = new THREE.Frustum();
  const _titleProjView = new THREE.Matrix4();
  const _titleSphere = new THREE.Sphere();
  const _titleLook = new THREE.Vector3();
  const _titleFwd = new THREE.Vector3();
  const TITLE_SHOT_CULL_CFG = {
    siren_street:   { far: 92, trees: true,  hills: false, birds: true,  hazards: true,  snare: -1, flock: -1 },
    highway_sign:   { far: 76, trees: true,  hills: false, birds: true,  hazards: false, snare: -1, flock: -1 },
    siren_horns:    { far: 58, trees: false, hills: false, birds: false, hazards: false, snare: -1, flock: -1 },
    moth_alley:     { far: 44, trees: false, hills: false, birds: false, hazards: true,  snare: -1, flock: -1 },
    cell_tower:     { far: 82, trees: true,  hills: false, birds: true,  hazards: true,  snare: -1, flock: -1 },
    siren_stalk:    { far: 95, trees: true,  hills: false, birds: true,  hazards: true,  snare: -1, flock: -1 },
    fastone_blur:   { far: 78, trees: true,  hills: false, birds: false, hazards: true,  snare: -1, flock: -1 },
    moth_doorway:   { far: 38, trees: false, hills: false, birds: false, hazards: true,  snare: -1, flock: -1 },
    carrion_snares: { far: 58, trees: true,  hills: false, birds: false, hazards: false, snare: 0,  flock: 0  },
    road_closed:    { far: 75, trees: true,  hills: false, birds: false, hazards: true,  snare: -1, flock: -1 },
  };
  function prepareTitleWorldCache(w) {
    if (!w || w._titleSpecialRoots) return w && w._titleSpecialRoots;
    const s = new Set();
    if (w.debrisGroup) s.add(w.debrisGroup);
    if (w.fenceDebrisGroup) s.add(w.fenceDebrisGroup);
    if (w.evGroup) s.add(w.evGroup);
    if (w.birdsGroup) s.add(w.birdsGroup);
    if (w.hillsMesh) s.add(w.hillsMesh);
    if (w.pineTrunk) s.add(w.pineTrunk);
    if (w.pineTop) s.add(w.pineTop);
    if (w.generatorLight) s.add(w.generatorLight);
    if (w.evacCar && w.evacCar.group) s.add(w.evacCar.group);
    if (w.buildings) {
      for (let i = 0; i < w.buildings.length; i++) {
        const b = w.buildings[i];
        if (!b || !b.group) continue;
        s.add(b.group);
        if (b.debrisGroup) s.add(b.debrisGroup);
        if (!b._titleBox) b._titleBox = new THREE.Box3().setFromObject(b.group).expandByScalar(2.0);
      }
    }
    if (w.fences) {
      for (let i = 0; i < w.fences.length; i++) {
        const f = w.fences[i];
        if (f && f.mesh) s.add(f.mesh);
      }
    }
    if (w.pickups) {
      for (let i = 0; i < w.pickups.length; i++) {
        const p = w.pickups[i];
        if (p && p.mesh) s.add(p.mesh);
      }
    }
    if (w.fuelCans) {
      for (let i = 0; i < w.fuelCans.length; i++) {
        const c = w.fuelCans[i];
        if (c && c.mesh) s.add(c.mesh);
      }
    }
    if (w.satelliteDish && w.satelliteDish.mesh) s.add(w.satelliteDish.mesh);
    if (w.cellTower && w.cellTower.dishGroup) s.add(w.cellTower.dishGroup);
    if (w.generators) {
      for (let i = 0; i < w.generators.length; i++) {
        const g = w.generators[i];
        if (g && g.group) s.add(g.group);
      }
    }
    if (w.flickers) {
      for (let i = 0; i < w.flickers.length; i++) {
        const fl = w.flickers[i];
        if (fl && fl.glow) s.add(fl.glow);
      }
    }
    const wallMesh = w.wallMap && w.wallMap.mesh;
    if (w.root) {
      const staticCull = [];
      const rc = w.root.children;
      for (let i = 0; i < rc.length; i++) {
        const ch = rc[i];
        if (!ch || ch.isLight || (ch.userData && ch.userData.alwaysShowOnTitle)) continue;
        if (s.has(ch) || ch === wallMesh) continue;
        if (!ch.userData._titleBox && !ch.userData._titleBoxEmpty) {
          const bx = new THREE.Box3().setFromObject(ch);
          if (bx.isEmpty()) ch.userData._titleBoxEmpty = true;
          else { bx.expandByScalar(1.5); ch.userData._titleBox = bx; }
        }
        if (!ch.userData._titleBoxEmpty) staticCull.push(ch);
      }
      w._titleStaticCull = staticCull;
    }
    if (w.evGroup) {
      const ec = w.evGroup.children;
      for (let i = 0; i < ec.length; i++) {
        const ch = ec[i];
        if (!ch) continue;
        if (!ch.userData._titleBox && !ch.userData._titleBoxEmpty) {
          const bx = new THREE.Box3().setFromObject(ch);
          if (bx.isEmpty()) ch.userData._titleBoxEmpty = true;
          else { bx.expandByScalar(1.2); ch.userData._titleBox = bx; }
        }
      }
    }
    w._titleSpecialRoots = s;
    return s;
  }
  function applyTitleShotCulling(shotId, lookX, lookY, lookZ) {
    if (!world || !camera) return;
    _titleCulledActive = true;
    // Static shot culling, pine packing, and directional shadow framing only run once per shot transition
    if (shotId === _lastTitleShotId) return;

    prepareTitleWorldCache(world);
    const cfg = TITLE_SHOT_CULL_CFG[shotId] || { far: 86, trees: true, hills: false, birds: false, hazards: true, snare: -1, flock: -1 };
    const isPotatoOrLow = !useTitleUltra();
    const cullFar = isPotatoOrLow ? Math.min(cfg.far, S.quality === 'potato' ? 76 : 92) : cfg.far;
    const maxShotFar = (S.quality === 'potato') ? 95 : (S.quality === 'low' ? 185 : 1100);
    const wantShotFar = Math.min(maxShotFar, cullFar + 22);
    if (camera.far !== wantShotFar) {
      camera.far = wantShotFar;
      camera.updateProjectionMatrix();
    }
    _titleCullCam.fov = Math.min(115, (camera.fov || 75) + 14);
    _titleCullCam.aspect = camera.aspect || (window.innerWidth / Math.max(1, window.innerHeight));
    _titleCullCam.near = camera.near;
    _titleCullCam.far = cullFar + 12;
    camera.getWorldDirection(_titleFwd);
    _titleCullCam.position.copy(camera.position).addScaledVector(_titleFwd, -3.5);
    _titleCullCam.quaternion.copy(camera.quaternion);
    _titleCullCam.updateMatrixWorld();
    _titleCullCam.updateProjectionMatrix();
    _titleProjView.multiplyMatrices(_titleCullCam.projectionMatrix, _titleCullCam.matrixWorldInverse);
    _titleFrustum.setFromProjectionMatrix(_titleProjView);

    if (world.moonLight) {
      const fx = (camera.position.x + lookX) * 0.5;
      const fz = (camera.position.z + lookZ) * 0.5;
      world.moonLight.target.position.set(fx, 0, fz);
      world.moonLight.target.updateMatrixWorld();
      world.moonLight.position.set(fx - 60, 120, fz + 110);
      world.moonLight.updateMatrixWorld();
      if (world.moonLight.castShadow && world.moonLight.shadow && world.moonLight.shadow.camera) {
        const sc = world.moonLight.shadow.camera;
        const sr = Math.min(44, Math.max(28, cullFar * 0.40));
        if (sc.left !== -sr || sc.right !== sr) {
          sc.left = -sr; sc.right = sr; sc.top = sr; sc.bottom = -sr;
          sc.updateProjectionMatrix();
        }
      }
    }

    if (world.debrisGroup) world.debrisGroup.visible = false;
    if (world.fenceDebrisGroup) world.fenceDebrisGroup.visible = false;
    if (world.evacCar && world.evacCar.group) world.evacCar.group.visible = false;
    if (world.hillsMesh) world.hillsMesh.visible = !!cfg.hills;
    if (world.birdsGroup) world.birdsGroup.visible = !!(V().forestBirds && cfg.birds);

    if (parkedCar) parkedCar.visible = false;
    if (world.buildings) {
      for (let i = 0; i < world.buildings.length; i++) {
        const b = world.buildings[i];
        if (!b || !b.group) continue;
        if (b.debrisGroup) b.debrisGroup.visible = !!b.smashed && _titleFrustum.intersectsBox(b._titleBox);
        if (b.smashed) { b.group.visible = false; continue; }
        b.group.visible = _titleFrustum.intersectsBox(b._titleBox);
      }
    }

    if (world.wallMap && world.wallMap.mesh) {
      const wm = world.wallMap.mesh;
      _titleSphere.set(wm.position, 2.5);
      wm.visible = !world.wallMap.disabled && _titleFrustum.intersectsSphere(_titleSphere);
    }
    if (world._titleStaticCull) {
      const sc = world._titleStaticCull;
      for (let i = 0; i < sc.length; i++) {
        const ch = sc[i];
        ch.visible = _titleFrustum.intersectsBox(ch.userData._titleBox);
      }
    }

    if (world.evGroup) {
      world.evGroup.visible = true;
      const ec = world.evGroup.children;
      for (let i = 0; i < ec.length; i++) {
        const ch = ec[i];
        if (ch && ch.userData._titleBox) ch.visible = _titleFrustum.intersectsBox(ch.userData._titleBox);
      }
    }

    if (world.fences) {
      for (let i = 0; i < world.fences.length; i++) {
        const f = world.fences[i];
        if (!f || !f.mesh) continue;
        if (f.broken) { f.mesh.visible = false; continue; }
        _titleSphere.set(f.pos, 4.0);
        f.mesh.visible = _titleFrustum.intersectsSphere(_titleSphere);
      }
    }

    if (world.pickups) {
      for (let i = 0; i < world.pickups.length; i++) {
        const p = world.pickups[i];
        if (!p || !p.mesh) continue;
        if (p.taken) { p.mesh.visible = false; continue; }
        _titleSphere.set(p.pos, 1.5);
        p.mesh.visible = _titleFrustum.intersectsSphere(_titleSphere);
      }
    }

    if (world.fuelCans) {
      for (let i = 0; i < world.fuelCans.length; i++) {
        const c = world.fuelCans[i];
        if (!c || !c.mesh) continue;
        if (c.taken) { c.mesh.visible = false; continue; }
        _titleSphere.set(c.pos, 1.5);
        c.mesh.visible = _titleFrustum.intersectsSphere(_titleSphere);
      }
    }
    if (world.satelliteDish && world.satelliteDish.mesh) {
      const sd = world.satelliteDish;
      if (sd.taken) sd.mesh.visible = false;
      else {
        _titleSphere.set(sd.pos, 2.0);
        sd.mesh.visible = _titleFrustum.intersectsSphere(_titleSphere);
      }
    }
    if (world.cellTower && world.cellTower.dishGroup) {
      world.cellTower.dishGroup.visible = false;
    }

    if (world.generators) {
      for (let i = 0; i < world.generators.length; i++) {
        const g = world.generators[i];
        if (!g || !g.group) continue;
        _titleSphere.set(g.pos, 2.5);
        g.group.visible = _titleFrustum.intersectsSphere(_titleSphere);
      }
    }

    if (world.flickers) {
      for (let i = 0; i < world.flickers.length; i++) {
        const fl = world.flickers[i];
        if (!fl || !fl.glow) continue;
        if (!fl.on) { fl.glow.visible = false; continue; }
        if (fl.wp) {
          _titleSphere.set(fl.wp, 2.8);
          fl.glow.visible = _titleFrustum.intersectsSphere(_titleSphere);
        }
      }
    }

    if (world.pineTrunk && world.pineTop && world.pineCoords && world.pineOrigMatrices) {
      if (!cfg.trees) {
        world.pineTrunk.visible = false;
        world.pineTop.visible = false;
      } else {
        const n = world.pineCount || 0;
        const coords = world.pineCoords;
        const src = world.pineOrigMatrices;
        const dstT = world.pineTrunk.instanceMatrix.array;
        const dstC = world.pineTop.instanceMatrix.array;
        const sharedBuf = (dstC === dstT);
        const camX = _titleCullCam.position.x, camZ = _titleCullCam.position.z;
        const nearR2 = 22 * 22;
        const maxR2 = (cullFar + 18) * (cullFar + 18);
        let k = 0;
        for (let i = 0; i < n; i++) {
          const tx = coords[i * 2], tz = coords[i * 2 + 1];
          const dx = tx - camX, dz = tz - camZ;
          const d2 = dx * dx + dz * dz;
          if (d2 > maxR2) continue;
          if (d2 > nearR2) {
            _titleSphere.center.set(tx, 5.5, tz);
            _titleSphere.radius = 7.5;
            if (!_titleFrustum.intersectsSphere(_titleSphere)) continue;
          }
          const sOff = i * 16, dOff = k * 16;
          dstT.set(src.subarray(sOff, sOff + 16), dOff);
          if (!sharedBuf) dstC.set(src.subarray(sOff, sOff + 16), dOff);
          k++;
        }
        world.pineTrunk.count = k;
        world.pineTop.count = k;
        world.pineTrunk.visible = k > 0;
        world.pineTop.visible = k > 0;
        if (k > 0) {
          world.pineTrunk.instanceMatrix.updateRange = { offset: 0, count: k * 16 };
          world.pineTrunk.instanceMatrix.needsUpdate = true;
          if (!sharedBuf) {
            world.pineTop.instanceMatrix.updateRange = { offset: 0, count: k * 16 };
            world.pineTop.instanceMatrix.needsUpdate = true;
          }
        }
      }
    }

    if (hazards && hazards.root) {
      hazards.root.visible = !!cfg.hazards;
      if (cfg.hazards && hazards.list) {
        for (let i = 0; i < hazards.list.length; i++) {
          const h = hazards.list[i];
          if (!h || !h.group) continue;
          _titleSphere.set(h.pos, 3.0);
          h.group.visible = _titleFrustum.intersectsSphere(_titleSphere);
        }
      }
    }

    if (moths && moths.root) {
      moths.root.visible = (shotId === 'moth_alley' || shotId === 'moth_doorway');
    }
    if (fastone && fastone.fxGroup) {
      fastone.fxGroup.visible = (shotId === 'fastone_blur');
    }
    if (sneaky && sneaky.root) sneaky.root.visible = false;

    if (entitiesV285) {
      if (entitiesV285.hound && entitiesV285.hound.group) entitiesV285.hound.group.visible = false;
      if (entitiesV285.mimic && entitiesV285.mimic.group) {
        entitiesV285.mimic.group.visible = false;
      }
      if (entitiesV285.timbers) {
        for (let i = 0; i < entitiesV285.timbers.length; i++) {
          const tb = entitiesV285.timbers[i];
          if (tb && tb.group) tb.group.visible = false;
        }
      }
      if (entitiesV285.snares) {
        for (let i = 0; i < entitiesV285.snares.length; i++) {
          const sn = entitiesV285.snares[i];
          if (sn && sn.group) sn.group.visible = (i === cfg.snare);
        }
      }
      if (entitiesV285.flocks) {
        for (let i = 0; i < entitiesV285.flocks.length; i++) {
          const fl = entitiesV285.flocks[i];
          if (fl && fl.group) fl.group.visible = (i === cfg.flock);
        }
      }
    }

    _lastTitleShotId = shotId;
  }
  function restoreTitleSceneVisibility() {
    _lastTitleShotId = null;
    if (!world || !_titleCulledActive) { _titleCulledActive = false; return; }
    const showRocks = V().rocks;
    if (world.debrisGroup) world.debrisGroup.visible = true;
    if (world.fenceDebrisGroup) world.fenceDebrisGroup.visible = true;
    if (world.hillsMesh) world.hillsMesh.visible = true;
    if (world.birdsGroup) world.birdsGroup.visible = !!V().forestBirds;
    if (world.evacCar && world.evacCar.group) world.evacCar.group.visible = !!world.evacCar.active;
    if (world.buildings) {
      for (let i = 0; i < world.buildings.length; i++) {
        const b = world.buildings[i];
        if (!b) continue;
        if (b.group) b.group.visible = !b.smashed;
        if (b.debrisGroup) b.debrisGroup.visible = !!b.smashed;
      }
    }
    if (world.wallMap && world.wallMap.mesh) {
      world.wallMap.mesh.visible = !world.wallMap.disabled && !world.wallMap.taken;
    }
    if (world._titleStaticCull) {
      const sc = world._titleStaticCull;
      for (let i = 0; i < sc.length; i++) sc[i].visible = true;
    }
    if (world.evGroup) {
      world.evGroup.visible = true;
      const ec = world.evGroup.children;
      for (let i = 0; i < ec.length; i++) {
        if (ec[i]) ec[i].visible = true;
      }
    }
    if (world.fences) {
      for (let i = 0; i < world.fences.length; i++) {
        const f = world.fences[i];
        if (f && f.mesh) f.mesh.visible = !f.broken;
      }
    }
    if (world.pickups) {
      for (let i = 0; i < world.pickups.length; i++) {
        const p = world.pickups[i];
        if (!p) continue;
        const noBandages = !!(LO.getActiveDifficulty && LO.getActiveDifficulty().noBandages);
        const taken = !!p.taken || (p.type === 'rock' && !showRocks) || (p.type === 'bandage' && (!V().health || noBandages));
        if (p.mesh) p.mesh.visible = !taken;
      }
    }
    if (world.fuelCans) {
      for (let i = 0; i < world.fuelCans.length; i++) {
        const c = world.fuelCans[i];
        if (c && c.mesh) c.mesh.visible = !c.taken;
      }
    }
    if (world.satelliteDish && world.satelliteDish.mesh) {
      world.satelliteDish.mesh.visible = !world.satelliteDish.taken;
    }
    if (world.cellTower && world.cellTower.dishGroup) {
      world.cellTower.dishGroup.visible = !!world.cellTower.dishInstalled;
    }
    if (world.generators) {
      for (let i = 0; i < world.generators.length; i++) {
        const g = world.generators[i];
        if (g && g.group) g.group.visible = true;
      }
    }
    if (world.flickers) {
      for (let i = 0; i < world.flickers.length; i++) {
        const fl = world.flickers[i];
        if (fl && fl.glow) fl.glow.visible = !!fl.on;
      }
    }
    if (world.pineTrunk && world.pineTop && world.pineOrigMatrices) {
      const n = world.pineCount || 0;
      const sharedBuf = (world.pineTop.instanceMatrix === world.pineTrunk.instanceMatrix);
      world.pineTrunk.instanceMatrix.array.set(world.pineOrigMatrices);
      if (!sharedBuf) world.pineTop.instanceMatrix.array.set(world.pineOrigMatrices);
      world.pineTrunk.count = n;
      world.pineTop.count = n;
      world.pineTrunk.visible = true;
      world.pineTop.visible = true;
      world.pineTrunk.instanceMatrix.updateRange = { offset: 0, count: n * 16 };
      world.pineTrunk.instanceMatrix.needsUpdate = true;
      if (!sharedBuf) {
        world.pineTop.instanceMatrix.updateRange = { offset: 0, count: n * 16 };
        world.pineTop.instanceMatrix.needsUpdate = true;
      }
      world._lastPineCullR = -1;
    }
    if (world.moonLight) {
      world.moonLight.position.set(-60, 120, 110);
      world.moonLight.target.position.set(0, 0, 0);
      world.moonLight.target.updateMatrixWorld();
      world.moonLight.updateMatrixWorld();
      if (world.moonLight.shadow && world.moonLight.shadow.camera) {
        const sc = world.moonLight.shadow.camera;
        sc.left = -130; sc.right = 130; sc.top = 130; sc.bottom = -130;
        sc.updateProjectionMatrix();
      }
    }
    if (hazards && hazards.root) {
      hazards.root.visible = true;
      if (hazards.list) {
        for (let i = 0; i < hazards.list.length; i++) {
          const h = hazards.list[i];
          if (h && h.group) h.group.visible = true;
        }
      }
    }
    if (moths && moths.root) moths.root.visible = !!V().moths;
    if (fastone && fastone.fxGroup) fastone.fxGroup.visible = true;
    if (entitiesV285) {
      if (entitiesV285.timbers) {
        for (let i = 0; i < entitiesV285.timbers.length; i++) {
          if (entitiesV285.timbers[i] && entitiesV285.timbers[i].group) entitiesV285.timbers[i].group.visible = true;
        }
      }
      if (entitiesV285.snares) {
        for (let i = 0; i < entitiesV285.snares.length; i++) {
          if (entitiesV285.snares[i] && entitiesV285.snares[i].group) entitiesV285.snares[i].group.visible = true;
        }
      }
      if (entitiesV285.flocks) {
        for (let i = 0; i < entitiesV285.flocks.length; i++) {
          if (entitiesV285.flocks[i] && entitiesV285.flocks[i].group) entitiesV285.flocks[i].group.visible = true;
        }
      }
    }
    _titleCulledActive = false;
  }

  function setupTitleScene() {
    if (!world || !siren) return;
    _lastTitleShotId = null;
    if (parkedCar) parkedCar.visible = false;
    siren.scripted = true;
    siren.pos.set(world.STREETS[3], 0, world.STREETS[3] + 8);
    siren.yaw = Math.PI * 1.15;
    siren.glowOverride = 0.45;
    siren.forceLean = 0.2;
    siren.neckDip = 0; siren.armRaise = 0;
    siren.root.rotation.x = 0;
    if (fastone && fastone.root) {
      fastone.root.visible = false;
      if (fastone.head) fastone.head.rotation.y = 0;
      if (fastone.jaw) fastone.jaw.rotation.x = 0;
    }
    if (sneaky && sneaky.root) sneaky.root.visible = false;
    if (entitiesV285 && entitiesV285.reset) entitiesV285.reset();
    // Precompute shot anchor spots upfront so mid-loop shot transitions never hitch
    titleMothSpot();
    titleFastOneSpot();
    if (entitiesV285 && entitiesV285.flocks && entitiesV285.flocks[0]) titleCarrionSpot(entitiesV285.flocks[0]);
    if (world.hemi) world.hemi.intensity = 0.3;
    if (world.moonLight) world.moonLight.intensity = 0.35;
    titleT = 0;
  }
  // ---- title screen: slow atmospheric shots fading through black ----
  const SHOT_LEN = 6.5;
  const _tv = new THREE.Vector3();
  function titleMoth(i, x, z, faceX, faceZ, t) {
    const m = moths && moths.moths && moths.moths[i];
    if (!m) return;
    m.g.visible = true;
    m.g.position.set(x, 0.12, z);
    m.g.rotation.y = Math.atan2(faceX - x, faceZ - z) + Math.sin(t * 0.7 + i) * 0.08;
    const q = 0.15 + Math.max(0, Math.sin(t * 2.3 + i * 2)) * 0.25;
    m.wings.forEach(w => { w.mesh.rotation.y = w.side * (0.5 + q + Math.sin(t * 30 + w.side) * q * 0.25); });
    m.head.rotation.z = Math.sin(t * 9 + i) * 0.04;
  }
  // an alley spot with nothing between the camera and the moth
  let mothSpotCache = null;
  function titleMothSpot() {
    if (mothSpotCache && mothSpotCache.world === world) return mothSpotCache;
    const blocked = (x, z) => world.colliders.some(c => c.maxY > 0.5 && x > c.minX - 0.4 && x < c.maxX + 0.4 && z > c.minZ - 0.4 && z < c.maxZ + 0.4);
    let found = { x: LO.World.BLOCK_C[3], z: LO.World.BLOCK_C[2] };
    outer: for (const bx of LO.World.BLOCK_C) for (const bz of LO.World.BLOCK_C) for (let o = -12; o <= 12; o += 2) {
      const x = bx + o, z = bz;
      let clear = true;
      for (let t = 0; t <= 9; t += 0.5) if (blocked(x - t, z)) { clear = false; break; }
      if (clear) { found = { x, z }; break outer; }
    }
    mothSpotCache = Object.assign(found, { world });
    return mothSpotCache;
  }
  let fastOneSpotCache = null;
  let carrionSpotCache = null;
  function titleForestClear(x, z, bPad, tPad) {
    if (!world) return false;
    if (Math.hypot(x - 140, z - 27) < 16) return false;
    if (world.cellTower && world.cellTower.pos && Math.hypot(x - world.cellTower.pos.x, z - world.cellTower.pos.z) < 12) return false;
    const cols = world.colliders || [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.disabled || c.maxY < 0.4) continue;
      if (x > c.minX - bPad && x < c.maxX + bPad && z > c.minZ - bPad && z < c.maxZ + bPad) return false;
    }
    const trees = world.treeColliders || [];
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const rr = (tr.r || 0.5) + tPad;
      const dx = x - tr.x, dz = z - tr.z;
      if (dx * dx + dz * dz < rr * rr) return false;
    }
    return true;
  }
  function titleBuildingClear3D(x, y, z, pad) {
    if (!world) return false;
    if (Math.hypot(x - 140, z - 27) < (11 + pad) && y < 23) return false;
    if (world.cellTower && world.cellTower.pos && Math.hypot(x - world.cellTower.pos.x, z - world.cellTower.pos.z) < (10 + pad) && y < 24) return false;
    const blds = world.buildings || [];
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      const top = (b.H || 18) + 2.5;
      if (y <= top && x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return false;
    }
    const cols = world.colliders || [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.disabled || c.maxY < 0.4) continue;
      const sx = c.maxX - c.minX, sz = c.maxZ - c.minZ;
      // Ignore invisible outer world containment walls (~305m x 5m at +-OUTER_E)
      if (sx > 60 || sz > 60) continue;
      // Thin colliders (<= 2.2m) in world.colliders are pine tree trunks; test them at trunk pad during low flight
      const isTreeTrunk = sx <= 2.2 && sz <= 2.2;
      const pUse = isTreeTrunk ? Math.min(pad, 1.35) : pad;
      const topY = isTreeTrunk ? (y < 6.5 ? c.maxY : -999) : (c.maxY + 2.0);
      if (y <= topY && y >= (c.minY || 0) - 2.0 && x > c.minX - pUse && x < c.maxX + pUse && z > c.minZ - pUse && z < c.maxZ + pUse) return false;
    }
    return true;
  }
  function titleCrowTakeoffClear(tx, tz, ux, uz) {
    const awayBaseYaw = Math.atan2(-ux, -uz);
    const scAngles = [-0.52, -0.14, 0.18, 0.56];
    const banks = [-0.26, 0.14, -0.12, 0.28];
    const climbs = [3.6, 4.1, 3.85, 3.4];
    const speeds = [6.2, 7.1, 6.6, 5.9];
    for (let bi = 0; bi < 4; bi++) {
      for (let flyT = 0.25; flyT <= 4.25; flyT += 0.35) {
        const heading = awayBaseYaw + scAngles[bi] + banks[bi] * Math.min(2.2, flyT);
        const dist = speeds[bi] * flyT + 1.65 * flyT * flyT;
        const alt = 0.14 + climbs[bi] * flyT + 1.15 * flyT * flyT;
        const fx = tx + Math.sin(heading) * dist;
        const fz = tz + Math.cos(heading) * dist;
        if (!titleBuildingClear3D(fx, alt, fz, 3.2)) return false;
        if (flyT <= 1.75 && alt < 9.0 && !titleForestClear(fx, fz, 1.8, 1.45)) return false;
      }
    }
    return true;
  }
  function findClearForestCorridor(seedCandidates, distMin, distMax, opts) {
    const checkFlight = !!(opts && opts.checkFlightCone);
    const cands = seedCandidates.slice();
    if (world && Array.isArray(world.trails)) {
      for (let ti = 0; ti < world.trails.length && cands.length < 22; ti++) {
        const pts = world.trails[ti].pts || [];
        for (let pi = 0; pi < pts.length && cands.length < 22; pi += 3) {
          const [px, pz] = pts[pi];
          if (Math.max(Math.abs(px), Math.abs(pz)) >= 117 && Math.max(Math.abs(px), Math.abs(pz)) <= 147) {
            cands.push([px, pz]);
          }
        }
      }
    }
    cands.push(
      [142, 46], [142, -46], [-142, 46], [-142, -46],
      [46, 142], [-46, 142], [46, -142], [-46, -142],
      [136, 62], [124, 98], [-132, 68], [76, 134], [-82, -134], [134, -76],
      [-136, -62], [136, 0], [0, 138], [-138, 0], [42, -136], [-42, 136],
      [-134, 118], [134, 118], [-134, -118], [134, -118]
    );
    const angCount = checkFlight ? 24 : 16;
    for (let ci = 0; ci < cands.length; ci++) {
      const [tx, tz] = cands[ci];
      if (Math.max(Math.abs(tx), Math.abs(tz)) < 116 || Math.max(Math.abs(tx), Math.abs(tz)) > 147) continue;
      if (!titleForestClear(tx, tz, 1.8, 2.0)) continue;
      // Sort angles so flights heading outward away from town/buildings are tested first
      const invR = 1 / (Math.hypot(tx, tz) || 1);
      const outX = tx * invR, outZ = tz * invR;
      const dirs = [];
      for (let ai = 0; ai < angCount; ai++) {
        const ang = (ai / angCount) * Math.PI * 2;
        const ux = Math.cos(ang), uz = Math.sin(ang);
        const awayDot = (-ux) * outX + (-uz) * outZ;
        dirs.push({ ux, uz, score: awayDot });
      }
      if (checkFlight) dirs.sort((a, b) => b.score - a.score);
      for (let di = 0; di < dirs.length; di++) {
        const { ux, uz } = dirs[di];
        const cx = tx + ux * distMax, cz = tz + uz * distMax;
        if (Math.max(Math.abs(cx), Math.abs(cz)) < 115 || Math.max(Math.abs(cx), Math.abs(cz)) > 148) continue;
        let ok = true;
        for (let d = distMin; d <= distMax; d += 0.75) {
          const sx = tx + ux * d, sz = tz + uz * d;
          if (!titleForestClear(sx, sz, 1.5, 1.9)) { ok = false; break; }
          if (d >= distMax - 1.5) {
            const px = -uz * 0.85, pz = ux * 0.85;
            if (!titleForestClear(sx + px, sz + pz, 1.0, 1.7) || !titleForestClear(sx - px, sz - pz, 1.0, 1.7)) {
              ok = false; break;
            }
          }
        }
        if (ok && checkFlight && !titleCrowTakeoffClear(tx, tz, ux, uz)) ok = false;
        if (ok) return { tx, tz, cx, cz, ux, uz };
      }
    }
    return null;
  }
  function titleFastOneSpot() {
    if (fastOneSpotCache && fastOneSpotCache.world === world) return fastOneSpotCache;
    const S0 = world.STREETS;
    const pairs = [
      [S0[2], S0[1]],
      [S0[2], S0[2]],
      [S0[1], S0[2]],
      [S0[3], S0[1]],
      [S0[2], S0[3]],
    ];
    const blocked = (x, z) => world.colliders.some(c =>
      !c.disabled && c.maxY > 0.4 && x > c.minX - 0.8 && x < c.maxX + 0.8 && z > c.minZ - 0.8 && z < c.maxZ + 0.8
    );
    let best = { ix: S0[2], iz: S0[1] };
    for (let i = 0; i < pairs.length; i++) {
      const [ix, iz] = pairs[i];
      let clear = true;
      for (let z = iz - 26; z <= iz + 8; z += 1.5) {
        if (blocked(ix, z) || blocked(ix - 1.5, z)) { clear = false; break; }
      }
      if (clear) {
        for (let x = ix - 16; x <= ix + 16; x += 1.5) {
          if (blocked(x, iz + 1.5)) { clear = false; break; }
        }
      }
      if (clear) { best = { ix, iz }; break; }
    }
    fastOneSpotCache = Object.assign(best, { world });
    return fastOneSpotCache;
  }
  function titleCarrionSpot(fl) {
    if (carrionSpotCache && carrionSpotCache.world === world) return carrionSpotCache;
    const seeds = fl ? [[fl.homeX !== undefined ? fl.homeX : fl.pos.x, fl.homeZ !== undefined ? fl.homeZ : fl.pos.z]] : [];
    const found = findClearForestCorridor(seeds, 1.6, 8.6, { checkFlightCone: true })
      || findClearForestCorridor([[138, 68], [-138, 68], [68, 138], [-68, -138]], 1.6, 8.6, { checkFlightCone: true })
      || { tx: 138, tz: 62, cx: 129.4, cz: 62, ux: -1, uz: 0 };
    const px = -found.uz, pz = found.ux;
    // Place Root-Snare in low foreground slightly left of center (~3.3m ahead of camera)
    const sx = found.cx - found.ux * 3.3 + px * 0.72;
    const sz = found.cz - found.uz * 3.3 + pz * 0.72;
    carrionSpotCache = Object.assign({}, found, { sx, sz, world });
    return carrionSpotCache;
  }
  const _titleShots = [];
  const _titleWorldOpts = { pos: null, still: false, enabled: false, skipFenceCull: true, skipPineCull: true };
  function updateTitle(dt) {
    if (!world || !siren || !camera) return;
    titleT += dt;
    const ver = V();
    _titleShots.length = 0;
    _titleShots.push('siren_street', 'highway_sign', 'siren_horns');
    if (ver.moths && moths && moths.moths) _titleShots.push('moth_alley');
    if (ver.extendedMission && world.cellTower && world.cellTower.pos) _titleShots.push('cell_tower');
    _titleShots.push('siren_stalk');
    if (ver.fastone && fastone && fastone.root) _titleShots.push('fastone_blur');
    if (ver.moths && world.enterables && world.enterables.length) _titleShots.push('moth_doorway');
    if (ver.v285 && entitiesV285 && entitiesV285.flocks && entitiesV285.flocks.length && entitiesV285.snares && entitiesV285.snares.length) _titleShots.push('carrion_snares');
    _titleShots.push('road_closed');

    const shotIdx = Math.floor(titleT / SHOT_LEN) % _titleShots.length;
    const shotId = _titleShots[shotIdx];
    const k = (titleT % SHOT_LEN) / SHOT_LEN, lt = titleT % SHOT_LEN;
    // fade to black at the start and end of every shot
    const f = lt < 1.2 ? 1 - lt / 1.2 : lt > SHOT_LEN - 1.2 ? (lt - (SHOT_LEN - 1.2)) / 1.2 : 0;
    const tf = $('title-fade');
    if (tf) tf.style.opacity = f;
    try {
      if (world.updateWind) world.updateWind(dt, 0.8, camera.position, titleT);
      if (moths && moths.moths) moths.moths.forEach(m => { m.g.visible = false; });
      if (fastone && fastone.root) {
        if (shotId !== 'fastone_blur') {
          fastone.root.visible = false;
          fastone.trail.length = 0;
          fastone.trailFade = 0;
          if (fastone.clones) fastone.clones.forEach(c => { c.g.visible = false; });
          if (fastone.head) fastone.head.rotation.y = 0;
          if (fastone.jaw) fastone.jaw.rotation.x = 0.25;
        }
      }
      if (sneaky && sneaky.root) sneaky.root.visible = false;
      if (entitiesV285) {
        if (entitiesV285.mimic && entitiesV285.mimic.group) {
          entitiesV285.mimic.group.visible = false;
        }
        if (shotId !== 'carrion_snares') {
          if (entitiesV285.snares && entitiesV285.snares[0]) {
            const sn = entitiesV285.snares[0];
            if (sn.homeX !== undefined && sn.homeZ !== undefined) sn.pos.set(sn.homeX, 0, sn.homeZ);
            sn.thorns.forEach(sp => { sp.rotation.x = 0.16; });
            (sn.thornPivs || []).forEach(pv => { pv.position.y = -0.52; });
          }
          if (entitiesV285.flocks && entitiesV285.flocks[0]) {
            const fl = entitiesV285.flocks[0];
            fl.group.visible = false;
            if (fl.homeX !== undefined && fl.homeZ !== undefined) fl.pos.set(fl.homeX, 0, fl.homeZ);
            fl.birds.forEach(b => {
              b.g.position.set(b.baseX, b.baseY !== undefined ? b.baseY : 0.14, b.baseZ);
              b.g.rotation.set(0, b.baseYaw, 0);
              if (entitiesV285.poseCrow) {
                entitiesV285.poseCrow(b, { fold: 1, flap: 0, tailFan: 0.12, legTuck: 0 });
              }
            });
          }
        }
      }
      if (titleSpot) {
        titleSpot.intensity = 0;
        titleSpot.color.setHex(0xfff1d6);
      }
      siren.root.visible = true;
      siren.scripted = true;
      const S0 = world.STREETS;
      if (shotId === 'siren_street') {                         // looking up at Siren Head in the street
        siren.pos.set(S0[3], 0, 20); siren.yaw = Math.PI * 1.1; siren.speedNow = 0; siren.glowOverride = 0.35;
        camera.position.set(S0[3] - 3, 1.3 + k * 0.8, -6 + k * 5);
        _titleLook.set(S0[3] + 7, 9 + k * 3, 20);
        if (titleSpot) { titleSpot.position.set(S0[3] - 3, 1, -4); titleSpot.target.position.set(S0[3], 10, 20); titleSpot.intensity = 9; }
      } else if (shotId === 'highway_sign') {                  // Hollow Creek highway sign (front face) & dark pine treeline
        siren.root.visible = false;
        camera.position.set(-4.8 - k * 2.2, 2.25, -140.5 + k * 1.0);
        _titleLook.set(-8.0, 3.2, -150.0);
        if (titleSpot) {
          titleSpot.position.copy(camera.position);
          titleSpot.target.position.set(-8.0, 3.3, -150.0);
          titleSpot.intensity = 6.0;
        }
      } else if (shotId === 'siren_horns') {                   // close on the horns
        siren.pos.set(S0[3], 0, 20); siren.yaw = Math.PI * 1.1; siren.speedNow = 0; siren.glowOverride = 0.55 + Math.sin(titleT * 2) * 0.1;
        siren.root.position.copy(siren.pos);
        siren.root.rotation.y = siren.yaw;
        siren.root.updateMatrixWorld(true);
        siren.headWorldPos(_tv);
        camera.position.set(_tv.x - 6 + k * 2, _tv.y - 1.5, _tv.z - 8 + k);
        _titleLook.set(_tv.x, _tv.y - 0.3, _tv.z);
      } else if (shotId === 'moth_alley') {                    // a moth at the end of an alley, caught in a torch beam
        siren.root.visible = false;
        const spot = titleMothSpot();
        const mx = spot.x, mz = spot.z;
        camera.position.set(mx - 8 + k * 2, 1.6, mz);
        titleMoth(0, mx, mz, camera.position.x, camera.position.z, titleT);
        _titleLook.set(mx, 1.5, mz - 2.8);
        if (titleSpot) { titleSpot.position.copy(camera.position); titleSpot.target.position.set(mx, 1.4, mz); titleSpot.intensity = 7; }
      } else if (shotId === 'cell_tower') {                    // Cell Tower steel lattice, zipline cable & beacon in fog
        siren.root.visible = false;
        const ct = world.cellTower;
        const zipEnd = ct.zipline && ct.zipline.anchorEnd ? ct.zipline.anchorEnd : { x: ct.pos.x - 24, z: ct.pos.z };
        const zdx = zipEnd.x - ct.pos.x, zdz = zipEnd.z - ct.pos.z;
        const zLen = Math.hypot(zdx, zdz) || 1;
        const ux = zdx / zLen, uz = zdz / zLen;
        const px = -uz, pz = ux;
        const cx = ct.pos.x + ux * (15.5 - k * 3.2) + px * (-5.8 + k * 2.8);
        const cz = ct.pos.z + uz * (15.5 - k * 3.2) + pz * (-5.8 + k * 2.8);
        camera.position.set(cx, 2.0 + k * 2.4, cz);
        _titleLook.set(ct.pos.x + ux * 1.4, 11.2 + k * 4.8, ct.pos.z + uz * 1.4);
        if (titleSpot) {
          titleSpot.position.copy(camera.position);
          titleSpot.target.position.set(ct.pos.x, 14.0 + k * 3.5, ct.pos.z);
          titleSpot.intensity = 9.5;
        }
      } else if (shotId === 'siren_stalk') {                   // Siren Head stalking between buildings
        siren.pos.set(S0[2], 0, -40 + k * 14); siren.yaw = 0; siren.speedNow = 2.2; siren.glowOverride = 0.3;
        camera.position.set(S0[2] - 3.5, 2.2, -72 + k * 3);
        _titleLook.set(S0[2] + 5, 8, -34 + k * 14);
        if (titleSpot) { titleSpot.position.set(S0[2] - 3.5, 1.5, -70); titleSpot.target.position.set(S0[2], 9, -34 + k * 14); titleSpot.intensity = 10; }
      } else if (shotId === 'fastone_blur') {                  // Calm Main Street intersection that flashes red as The Fast One streaks across
        siren.root.visible = false;
        const sp = titleFastOneSpot();
        const ix = sp.ix, iz = sp.iz;
        camera.position.set(ix - 1.5 + k * 0.9, 1.62, iz - 25.0 + k * 2.2);
        _titleLook.set(ix, 1.72, iz + 6.0);
        const streakStart = 3.25, streakEnd = 4.45;
        if (lt >= streakStart && lt <= streakEnd) {
          const p = (lt - streakStart) / (streakEnd - streakStart);
          const fx = ix - 18 + p * 36;
          fastone.root.visible = true;
          fastone.pos.set(fx, 0, iz + 1.5);
          fastone.root.rotation.y = Math.PI * 0.5;
          fastone.animateRun(dt, 31, titleT, true);
          fastone.updateAfterimages(dt, true);
          const pulse = Math.sin(p * Math.PI);
          if (titleSpot) {
            titleSpot.color.setHex(0xff1e1e);
            titleSpot.position.set(ix, 7.2, iz - 4.0);
            titleSpot.target.position.set(ix + (p - 0.5) * 8, 0.9, iz + 1.5);
            titleSpot.intensity = 6 + pulse * 22;
          }
        } else {
          fastone.root.visible = false;
          if (lt < streakStart) {
            fastone.trail.length = 0;
            fastone.trailFade = 0;
          }
          fastone.updateAfterimages(dt, false);
          if (titleSpot) {
            titleSpot.color.setHex(0xffe0b2);
            titleSpot.position.set(ix - 4.0, 6.8, iz - 3.0);
            titleSpot.target.position.set(ix, 0.5, iz + 2.0);
            titleSpot.intensity = 4.5;
          }
        }
      } else if (shotId === 'moth_doorway') {                  // two moths waiting just inside a doorway
        siren.root.visible = false;
        const b = world.enterables.find(e => !e.sheriff) || world.enterables[0];
        const m1 = b.F.point(-0.7, b.hd - 1.6), m2 = b.F.point(0.8, b.hd - 3.2), cp = b.F.point(0.3 * Math.sin(titleT * 0.2), b.hd + 5.5 - k * 1.5);
        camera.position.set(cp.x, 1.55, cp.z);
        titleMoth(1, m1.x, m1.z, cp.x, cp.z, titleT);
        titleMoth(2, m2.x, m2.z, cp.x, cp.z, titleT);
        const in1 = b.F.point(0, b.hd - 2.2);
        _titleLook.set(in1.x, 1.5, in1.z);
        if (titleSpot) { titleSpot.position.copy(camera.position); titleSpot.target.position.set(in1.x, 1.3, in1.z); titleSpot.intensity = 6; }
      } else if (shotId === 'carrion_snares') {                // Low forest floor drift past Root-Snare briars as Carrion Flock startles and flies away
        siren.root.visible = false;
        const fl = entitiesV285.flocks[0];
        const sn = entitiesV285.snares[0];
        const sp = titleCarrionSpot(fl);
        const camX = sp.cx - sp.ux * (k * 2.1);
        const camZ = sp.cz - sp.uz * (k * 2.1);
        const liftT = Math.max(0, Math.min(1, (lt - 2.15) / 2.4));
        const smoothLift = liftT * liftT * (3 - 2 * liftT);
        camera.position.set(camX, 0.58 + k * 0.24, camZ);
        _titleLook.set(sp.tx, 0.34 + k * 0.08 + smoothLift * 2.35, sp.tz);

        sn.pos.set(sp.sx, 0, sp.sz);
        for (let ti = 0; ti < sn.thorns.length; ti++) {
          sn.thorns[ti].rotation.x = 0.06 + Math.sin(titleT * 3.0 + ti) * 0.03;
          if (sn.thornPivs && sn.thornPivs[ti]) sn.thornPivs[ti].position.y = -0.46;
        }

        fl.group.visible = true;
        fl.pos.set(sp.tx, 0, sp.tz);
        const camFaceYaw = Math.atan2(camX - sp.tx, camZ - sp.tz);
        const awayBaseYaw = Math.atan2(-sp.ux, -sp.uz);
        const takeoffDelays = [0.0, 0.17, 0.08, 0.25];
        const scatterAngles = [-0.52, -0.14, 0.18, 0.56];
        const bankCurves = [-0.26, 0.14, -0.12, 0.28];
        const climbRates = [3.6, 4.1, 3.85, 3.4];
        const fwdSpeeds = [6.2, 7.1, 6.6, 5.9];

        for (let bi = 0; bi < fl.birds.length; bi++) {
          const b = fl.birds[bi];
          const by = b.baseY !== undefined ? b.baseY : 0.14;
          const takeoffAt = 2.05 + takeoffDelays[bi % takeoffDelays.length];
          const preWarn = lt >= takeoffAt - 0.42 && lt < takeoffAt;

          if (lt < takeoffAt) {
            const u = preWarn ? (lt - (takeoffAt - 0.42)) / 0.42 : 0;
            const jump = preWarn ? Math.sin(u * Math.PI) * 0.09 : 0;
            b.g.position.set(b.baseX, by + jump, b.baseZ);
            b.g.rotation.set(0, camFaceYaw + (bi - 1.5) * 0.42, 0);
            const lookWave = Math.sin(titleT * 2.4 + bi * 1.9);
            const headYaw = preWarn ? Math.sin(titleT * 18 + bi) * 0.25 : (lookWave > 0.35 ? Math.sin(titleT * 9 + bi) * 0.45 : 0);
            if (entitiesV285.poseCrow) {
              entitiesV285.poseCrow(b, {
                fold: preWarn ? Math.max(0.15, 1 - u * 0.9) : 1,
                flap: preWarn ? -0.35 * u : 0,
                wristLag: preWarn ? -0.2 * u : 0,
                tailFan: preWarn ? 0.15 + u * 0.75 : 0.12,
                legTuck: preWarn ? u * 0.25 : 0,
                bodyPitch: preWarn ? -0.26 : -0.16,
                headYaw,
                headPitch: preWarn ? -0.15 : (lookWave < -0.55 ? 0.26 : 0.10),
                headRoll: headYaw * 0.3,
              });
            }
          } else {
            const flyT = lt - takeoffAt;
            const scAng = scatterAngles[bi % scatterAngles.length];
            const bankRate = bankCurves[bi % bankCurves.length];
            const heading = awayBaseYaw + scAng + bankRate * Math.min(2.2, flyT);
            const dist = fwdSpeeds[bi % fwdSpeeds.length] * flyT + 1.65 * flyT * flyT;
            const alt = by + climbRates[bi % climbRates.length] * flyT + 1.15 * flyT * flyT;
            const sinH = Math.sin(heading), cosH = Math.cos(heading);
            const hx = b.baseX + sinH * dist;
            const hz = b.baseZ + cosH * dist;
            const wingBob = Math.sin(flyT * 26 + bi * 1.35) * 0.055;
            b.g.position.set(hx, alt + wingBob, hz);
            b.g.rotation.set(0, heading, 0);

            const beatRate = flyT < 0.7 ? 27 : 21;
            const flap = Math.sin(flyT * beatRate + bi * 1.35) * 0.92;
            const wristLag = Math.sin(flyT * beatRate + bi * 1.35 - 0.62) * 0.44;
            if (entitiesV285.poseCrow) {
              entitiesV285.poseCrow(b, {
                fold: 0,
                flap,
                wristLag,
                tailFan: 1.0,
                legTuck: 1.0,
                bodyPitch: -0.34,
                bodyRoll: -bankRate * 1.35,
                headPitch: 0.18,
                headYaw: 0,
              });
            }
          }
        }
        if (titleSpot) {
          titleSpot.position.set(camX, camera.position.y + 0.45, camZ);
          titleSpot.target.position.set(sp.tx, 0.28 + smoothLift * 2.1, sp.tz);
          titleSpot.intensity = 9.0;
        }
      } else {                                                 // Type-III ROAD CLOSED barricades & debris at the town gate
        siren.root.visible = false;
        camera.position.set(-6.8 + k * 3.8, 1.55, -124.0 + k * 2.2);
        _titleLook.set(-1.2, 1.1, -113.5);
        if (titleSpot) {
          titleSpot.position.copy(camera.position);
          titleSpot.target.position.set(0.2, 0.9, -113.5);
          titleSpot.intensity = 7.5;
        }
      }
      camera.lookAt(_titleLook);
      camera.updateMatrixWorld();
      siren.update(dt, null, titleT);
      const shotCfg = TITLE_SHOT_CULL_CFG[shotId];
      if (world.update) {
        withEffectiveSettings(useTitleUltra(), () => {
          _titleWorldOpts.pos = camera.position;
          _titleWorldOpts.enabled = !!(ver.forestBirds && (!shotCfg || shotCfg.birds));
          world.update(dt, titleT, _titleWorldOpts);
          if (world.updateStorm) world.updateStorm(dt, camera.position, 0, 0);
        });
      }
      applyTitleShotCulling(shotId, _titleLook.x, _titleLook.y, _titleLook.z);
    } catch (err) {
      console.warn('[title] Title scene update error:', err);
      if (tf) tf.style.opacity = 0;
    }
  }

  function goTitle() {
    _loadToken++;
    _endingPrepToken++;
    _pendingBeginPlay = false;
    _waitingCoopLaunch = false;
    _pendingCoopLaunch = false;
    _coopLoadBarrierActive = false;
    _coopLoadedPeers.clear();
    cleanupLoadingContinue();
    if (_clientLoadedRetryTimer) { clearInterval(_clientLoadedRetryTimer); _clientLoadedRetryTimer = null; }
    if (Net && Net.setLoadBarrierActive) Net.setLoadBarrierActive(false);
    if (_startGameTimer) { clearTimeout(_startGameTimer); _startGameTimer = null; }
    _runPlayStarted = false;
    cleanupGhostReplay();
    clearGlitch();
    clearFlashStrobe();
    setAdminBlind(false);
    if (world && world.remoteFlashLight) world.remoteFlashLight.intensity = 0;
    if (world && world.remoteBurstLight) world.remoteBurstLight.intensity = 0;
    A.silenceWorld(false);
    if (cutscene) endCutscene();
    LO.TVFX.clear();
    A.stopDeathMusic(); A.stopRinging(); clearTimeout(deathTimer);
    A.stopVoices();
    closeChat(false);
    clearChatLogs();
    coopMenuOpen = false;
    spectateId = null;
    spectateFreePos = null;
    coopTeamWiped = false;
    lastWorldSnap = null;
    lastCoopHudHtml = null;
    resetNetSyncCache();
    resetAfkActivity();
    afkKicking = false;
    if (_acBridge && _acBridge.reset) _acBridge.reset();
    if (Net && Net.isCoop()) {
      // Everyone in the roster is leaving with us: treat them all as gone so a
      // stale DEAD/HP status can never linger, and drop their meshes.
      Net.players.forEach(p => { p.left = true; p.alive = false; });
      Net.leave();
    }
    disposeRemotePlayers();
    restoreLocalVersion();
    LO.activeRunMods = normalizeModifiers(null);
    document.body.classList.remove('spectating', 'in-coop', 'in-coop-match', 'match-id-copyable');
    updateMatchIdWatermark();
    updateVoiceUI();
    const sb = $('spectate-bar'); if (sb) sb.classList.remove('show');
    const th = $('coop-team-hud'); if (th) { th.classList.remove('show'); th.innerHTML = ''; }
    hideAllScreens();
    syncDeathArchiveHint();
    resetMissionState();
    resetEasterEggs();
    if (document.pointerLockElement) document.exitPointerLock();
    if (player) { player.enabled = false; player.flashOn = false; player.mapOpen = false; }
    show('map-overlay', false);
    const mb = $('map-hud-badge'); if (mb) mb.classList.remove('show', 'open');
    document.body.classList.remove('map-open', 'has-map');
    resetHudCache();
    A.setReverbZone && A.setReverbZone(false, false);
    A.setFlashlightBuzz(false); A.setHeartbeat(0); A.setTenant(0); A.setSilentOne(0);
    A.setBreathing && A.setBreathing(0);
    A.setTrailhoundSniff && A.setTrailhoundSniff(false);
    A.setMimicPull && A.setMimicPull(false);
    A.setStillness(false); document.body.classList.remove('still'); A.setMothFlutter(0);
    A.setProximityAmbient && A.setProximityAmbient(0);
    A.updateBirdsong && A.updateBirdsong(0, null, true, 110, false);
    A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.15);
    A.setEnvHum && A.setEnvHum(0);
    $('silent-one').style.opacity = 0;
    state = 'title';
    const titleUltra = useTitleUltra();
    withEffectiveSettings(titleUltra, () => {
      if (!renderer || _builtRendererAntialias !== !!S.antialias) createRenderer(titleUltra);
    });
    ensurePendingRunSeeds(true);
    const wantTitleSig = titleUltra ? ultraQualitySig() : currentQualitySig();
    if (!world || worldDirty || !_worldPristine || _builtWorldQuality !== wantTitleSig || !titleSpot || _builtWorldVer !== S.gameVersion || _builtWorldSeed !== pendingRunSeed) {
      buildWorld(pendingRunSeed, pendingEvSeed, titleUltra);
    } else {
      restoreTitleSceneVisibility();
    }
    if (parkedCar) parkedCar.visible = false;
    applyDisplay();
    setupTitleScene();
    show('title');
    $('credits-roll').classList.remove('rolling');
    ui.fadeIn(1.5);
    A.playMusic('title', 2);
    A.setWind(0.12);
    resetStormState();
    camera.fov = S.fov; camera.updateProjectionMatrix();
  }

  // ============================================================
  //  GAME FLOW
  // ============================================================
  function resetRun(seed, evSeed) {
    _runPlayStarted = false;
    lastWorldSnap = null;
    lastCoopHudHtml = null;
    resetNetSyncCache();
    currentRunSeed = seed !== undefined ? seed : null;
    currentEvSeed = evSeed !== undefined ? evSeed : null;
    if (!Net || !Net.isCoop || !Net.isCoop()) {
      LO.activeRunMods = getEffectiveSoloModifiers();
    } else if (!LO.activeRunMods) {
      LO.activeRunMods = normalizeModifiers(Net.hostModifiers);
    }
    const wantSig = currentQualitySig();
    const canReuseWorld = !!world && !worldDirty &&
      _builtWorldQuality === wantSig &&
      _builtWorldVer === S.gameVersion &&
      (seed === undefined ? !V().randomSheriff : _builtWorldSeed === seed);
    if (!canReuseWorld) {
      buildWorld(seed, evSeed, false);
    } else {
      restoreTitleSceneVisibility();
      if (world.buildings) {
        for (let i = 0; i < world.buildings.length; i++) {
          const b = world.buildings[i];
          if (b && b.smashed && b.restore) b.restore();
        }
      }
      const sameCleanEvidence = _worldPristine && evSeed !== undefined && evSeed === _builtWorldEvSeed;
      if (!sameCleanEvidence) {
        world.placeEvidence(evSeed);
        _builtWorldEvSeed = evSeed !== undefined ? evSeed : null;
      }
    }
    applyAdminLighting();
    clearAllHideOccupancy();
    coopTeamWiped = false;
    spectateId = null;
    spectateFreePos = null;
    coopMenuOpen = false;
    document.body.classList.remove('spectating');
    const sb = $('spectate-bar'); if (sb) sb.classList.remove('show');
    if (Net && Net.isCoop()) {
      Net.players.forEach(p => { p.alive = !p.hiddenAdmin; p.downed = false; p.bleedout = 0; p.hidden = false; p.hideSpotIdx = -1; p.health = 100; });
      syncRemotePlayersRoster();
    }
    if (titleSpot) titleSpot.intensity = 0; siren.root.visible = true; $('title-fade').style.opacity = 0;
    if (!parkedCar && world && world.car && world.playerCarPos) {
      const c = world.playerCarPos;
      const carPaint = (world.M && world.M.playerCarPaint) || (world.M ? (world.M.playerCarPaint = world.mat({ color: 0x23384f, roughness: 0.4, metalness: 0.4 })) : null);
      parkedCar = world.car(c.x, c.z, 0, { paint: carPaint });
    }
    if (parkedCar) parkedCar.visible = false;
    ensureNvgCrate(false, true);
    const showRocks = V().rocks;
    if (world.shufflePickups) world.shufflePickups(seed !== undefined ? seed : ((Math.random() * 0x7fffffff) | 0));
    const noBandages = !!(LO.getActiveDifficulty && LO.getActiveDifficulty().noBandages);
    world.pickups.forEach(p => {
      p.taken = (p.type === 'rock' && !showRocks) || (p.type === 'bandage' && (!V().health || noBandages));
      p.mesh.visible = !p.taken;
    });
    evidenceCount = 0; endingQueued = false;
    resetMissionState();
    siren.scripted = false;
    siren.root.rotation.x = 0;
    siren.glowOverride = undefined; siren.forceLean = undefined; siren.armRaise = 0; siren.neckDip = 0;
    siren.anger = 0; siren.catchDisabled = false; siren.state = 'wander'; siren.path = []; siren.lastHeardTime = -999;
    siren.fenceDistractUntil = 0; siren.ignorePlayerUntil = 0; siren.fenceLockPos = null;
    if (siren.setPatrolSeed) siren.setPatrolSeed(seed !== undefined ? seed : ((Math.random() * 0x7fffffff) | 0));
    if (siren.setLightningReveal) siren.setLightningReveal(0);
    siren.spawnFar();
    const slotOff = (Net && Net.isCoop()) ? (Net.localSlot - 1.5) * 1.15 : 0;
    const spawnPos = world.spawn.clone();
    spawnPos.x += slotOff;
    player.reset(spawnPos, Math.PI);
    if (_acBridge) {
      _acBridge.reset && _acBridge.reset();
      _acBridge.grantGrace && _acBridge.grantGrace(4000);
      _acBridge.syncBaseline && _acBridge.syncBaseline(player);
    }
    moths.reset();
    LO.ambush = { active: null, gapUntil: 0, now: 0 };
    sneaky.reset();
    if (fastone) fastone.reset();
    if (hazards && hazards.reset) hazards.reset();
    if (entitiesV285 && entitiesV285.endJumpscare) entitiesV285.endJumpscare(camera);
    if (typeof endClassicJumpscare === 'function') endClassicJumpscare();
    if (entitiesV285 && entitiesV285.reset) entitiesV285.reset();
    resetEasterEggs();
    resetStormState(38 + Math.random() * 18);
    gameTime = 0;
    lastEvidenceTime = 0; hintUntil = 0; hintTarget = null;
    updateEvidenceUI();
    updateMissionUI();
    if (LO.Map && LO.Map.prebuild && world && (!LO.ver || V().townMap)) {
      LO.Map.prebuild({
        world,
        forestRing: !!V().forestRing,
        hazards: (hazards && V().hazards && !(LO.admin && LO.admin.noHazards)) ? hazards.list : null,
      });
    }
  }

  function nextPaintFrame() {
    return new Promise(resolve => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      if (!document.hidden && window.requestAnimationFrame) {
        requestAnimationFrame(() => setTimeout(fin, 0));
        setTimeout(fin, 80);
      } else {
        setTimeout(fin, 16);
      }
    });
  }

  function waitLoadingMs(ms, token) {
    return new Promise(resolve => setTimeout(() => resolve(token === _loadToken), ms));
  }

  function setLoadingProgress(pct, statusText) {
    const fill = $('loading-fill');
    const pctEl = $('loading-pct');
    const stEl = $('loading-status');
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if (fill) fill.style.width = p + '%';
    if (pctEl) pctEl.textContent = p + '%';
    if (stEl && statusText) stEl.textContent = statusText;
  }

  function pickLoadingTip() {
    if (!LOADING_TIPS.length) return '';
    let idx = (Math.random() * LOADING_TIPS.length) | 0;
    if (LOADING_TIPS.length > 1 && idx === _lastTipIdx) {
      idx = (idx + 1 + ((Math.random() * (LOADING_TIPS.length - 1)) | 0)) % LOADING_TIPS.length;
    }
    _lastTipIdx = idx;
    return LOADING_TIPS[idx];
  }

  function cleanupLoadingContinue() {
    _loadingContinueTrigger = null;
    if (_loadingContinueCleanup) {
      try { _loadingContinueCleanup(); } catch (e) {}
      _loadingContinueCleanup = null;
    }
    const contEl = $('loading-continue');
    if (contEl) {
      contEl.hidden = true;
      contEl.style.display = 'none';
    }
  }

  function proceedAfterLoading(skipIntro) {
    cleanupLoadingContinue();
    _waitingCoopLaunch = false;
    _pendingCoopLaunch = false;
    if (_clientLoadedRetryTimer) { clearInterval(_clientLoadedRetryTimer); _clientLoadedRetryTimer = null; }
    if (player && player.keys) {
      for (const k in player.keys) player.keys[k] = false;
    }
    skipHeld = 0;
    if (skipIntro || _pendingBeginPlay) {
      _pendingBeginPlay = false;
      beginPlay();
      return;
    }
    show('loading-screen', false);
    state = 'opening';
    show('cutscene');
    const skipHint = document.querySelector('.skip-hint');
    const skipBar = $('skip-bar');
    if (skipHint) skipHint.style.display = '';
    if (skipBar) skipBar.style.display = '';
    updateCutSkipUI();
    cutCtx = makeCutCtx(() => {
      endCutscene();
      if (Net && Net.isHost && Net.isHost()) {
        if (Net.markTransitionLoading) Net.markTransitionLoading(35000);
        Net.broadcast({ type: 'begin_play' });
      }
      beginPlay();
    });
    cutscene = LO.Cutscenes.opening(cutCtx);
  }

  function ensureLoadingContinueEl() {
    let contEl = $('loading-continue');
    if (!contEl) {
      const box = document.querySelector('#loading-screen .loading-content');
      if (box) {
        contEl = document.createElement('div');
        contEl.id = 'loading-continue';
        contEl.style.marginTop = '10px';
        contEl.style.padding = '8px 16px';
        contEl.style.border = '1px solid rgba(224, 42, 34, 0.55)';
        contEl.style.background = 'rgba(14, 6, 6, 0.78)';
        contEl.style.textAlign = 'center';
        contEl.style.fontFamily = 'var(--font-title), Anton, sans-serif';
        contEl.style.fontSize = 'clamp(16px, 2.1vw, 22px)';
        contEl.style.letterSpacing = '3.5px';
        contEl.style.color = '#ffffff';
        contEl.style.textShadow = '0 2px 14px rgba(0, 0, 0, 0.98)';
        box.appendChild(contEl);
      }
    }
    return contEl;
  }

  function waitForSoloContinue(token, skipIntro) {
    cleanupLoadingContinue();
    const isGpMode = (LO.gamepad && LO.gamepad.isActive && LO.gamepad.isActive()) || (LO.gamepad && LO.gamepad.isConnected && LO.gamepad.isConnected() && LO.inputMode !== 'kbm' && LO.inputMode !== 'touch');
    const promptTxt = isGpMode
      ? 'PRESS ANY BUTTON TO CONTINUE'
      : (LO.isTouch ? 'TAP OR PRESS ANY KEY TO CONTINUE' : 'PRESS ANY KEY TO CONTINUE');
    const contEl = ensureLoadingContinueEl();
    if (contEl) {
      contEl.textContent = promptTxt;
      contEl.hidden = false;
      contEl.style.display = 'block';
    }
    setLoadingProgress(100, 'READY — ' + promptTxt);
    const isModifierOnly = code =>
      code === 'ShiftLeft' || code === 'ShiftRight' ||
      code === 'ControlLeft' || code === 'ControlRight' ||
      code === 'AltLeft' || code === 'AltRight' ||
      code === 'MetaLeft' || code === 'MetaRight' ||
      code === 'CapsLock';
    let done = false;
    const trigger = e => {
      if (done || token !== _loadToken || state !== 'loading') return;
      if (e && e.type === 'keydown') {
        if (e.repeat) return;
        if (e.ctrlKey && e.shiftKey && e.code === 'F9') return;
        if (isModifierOnly(e.code)) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
      }
      done = true;
      cleanupLoadingContinue();
      A.init();
      proceedAfterLoading(skipIntro);
    };
    _loadingContinueTrigger = () => trigger({ type: 'gamepad' });
    const screenEl = $('loading-screen');
    window.addEventListener('keydown', trigger);
    if (screenEl) screenEl.addEventListener('pointerdown', trigger);
    _loadingContinueCleanup = () => {
      window.removeEventListener('keydown', trigger);
      if (screenEl) screenEl.removeEventListener('pointerdown', trigger);
    };
  }

  function getCoopLoadTargets() {
    const ids = ['host'];
    if (!Net || !Array.isArray(Net.players)) return ids;
    for (let i = 0; i < Net.players.length; i++) {
      const p = Net.players[i];
      if (!p || p.id === 'host' || p.left || p.hiddenAdmin) continue;
      if (Net.conns && !Net.conns.has(p.id)) continue;
      ids.push(p.id);
    }
    return ids;
  }

  function checkCoopAllLoaded() {
    if (!_coopLoadBarrierActive || !Net || !Net.isHost || !Net.isHost()) return;
    const targets = getCoopLoadTargets();
    let readyCount = 0;
    for (let i = 0; i < targets.length; i++) {
      if (_coopLoadedPeers.has(targets[i])) readyCount++;
    }
    const totalCount = targets.length;
    if (readyCount >= totalCount && _coopLoadedPeers.has('host')) {
      _coopLoadBarrierActive = false;
      const finBarrierId = _coopLoadBarrierId;
      if (Net.setLoadBarrierActive) Net.setLoadBarrierActive(false);
      if (Net.broadcast) Net.broadcast({ type: 'coop_launch', barrierId: finBarrierId });
      if (state === 'loading') {
        proceedAfterLoading(false);
      }
      return;
    }
    if (_coopLoadedPeers.has('host') && state === 'loading') {
      setLoadingProgress(100, `WAITING FOR INVESTIGATORS (${readyCount}/${totalCount} READY)...`);
    }
    if (Net.broadcast) {
      Net.broadcast({
        type: 'load_wait_status',
        ready: readyCount,
        total: totalCount,
        barrierId: _coopLoadBarrierId,
      });
    }
  }

  function startCoopRunHost() {
    if (!Net || !Net.isHost || !Net.isHost()) return;
    if (Array.isArray(Net.players)) {
      Net.players = Net.players.filter(p => !p.left);
      Net.players.forEach(p => { p.alive = !p.hiddenAdmin; p.hidden = false; p.hideSpotIdx = -1; p.health = 100; });
    }
    coopTeamWiped = false;
    const seed = (Math.random() * 0x7fffffff) | 0;
    const evSeed = (Math.random() * 0x7fffffff) | 0;
    const barrierId = ++_coopLoadBarrierSeq;
    _coopLoadBarrierId = barrierId;
    _coopLoadBarrierActive = true;
    _coopLoadedPeers.clear();
    _waitingCoopLaunch = false;
    _pendingCoopLaunch = false;
    const runMods = normalizeModifiers((Net && Net.hostModifiers) || hostModifiers);
    LO.activeRunMods = runMods;
    Net.inGame = true;
    if (Net.setLoadBarrierActive) Net.setLoadBarrierActive(true);
    if (Net.broadcast) Net.broadcast({ type: 'start_run', seed, evSeed, barrierId, modifiers: runMods });
    startGame(false, seed, evSeed, barrierId);
    Net.pushRoomHeartbeat && Net.pushRoomHeartbeat();
  }

  async function startGame(skipIntro, seed, evSeed, barrierId) {
    if (seed === undefined && (!Net || !Net.isCoop())) {
      if (pendingRunSeed !== null && pendingRunSeed !== undefined) {
        seed = pendingRunSeed;
        if (evSeed === undefined && pendingEvSeed !== null && pendingEvSeed !== undefined) {
          evSeed = pendingEvSeed;
        }
      } else {
        seed = (Math.random() * 0x7fffffff) | 0;
        if (evSeed === undefined) evSeed = (Math.random() * 0x7fffffff) | 0;
      }
    }
    pendingRunSeed = null;
    pendingEvSeed = null;
    if (_startGameTimer) { clearTimeout(_startGameTimer); _startGameTimer = null; }
    if (cutscene) endCutscene();
    resetCutSkipVotes();
    const myToken = ++_loadToken;
    _endingPrepToken++;
    _pendingBeginPlay = false;
    cleanupLoadingContinue();
    _waitingCoopLaunch = false;
    if (_clientLoadedRetryTimer) { clearInterval(_clientLoadedRetryTimer); _clientLoadedRetryTimer = null; }
    if (barrierId !== undefined) _coopLoadBarrierId = barrierId;
    cleanupGhostReplay();
    clearGlitch();
    LO.TVFX.clear();
    A.stopDeathMusic(); A.stopRinging(); clearTimeout(deathTimer);
    A.init();
    A.stopVoices();
    hideAllScreens();
    state = 'loading';
    resetAfkActivity();
    if (Net && Net.isHost && Net.isHost()) {
      if (Net.setLoadBarrierActive) Net.setLoadBarrierActive(true);
      if (Net.markTransitionLoading) Net.markTransitionLoading(45000);
    }
    if (Net && Net.isClient && Net.isClient() && Net.sendKeepalivePing) Net.sendKeepalivePing();

    const tipEl = $('loading-tip');
    if (tipEl) tipEl.textContent = pickLoadingTip();
    const bgImg = $('loading-bg');
    if (bgImg) {
      if (_inGameSirenBgUrl) {
        if (bgImg.getAttribute('src') !== _inGameSirenBgUrl) bgImg.src = _inGameSirenBgUrl;
        bgImg.style.display = '';
      } else {
        bgImg.removeAttribute('src');
        bgImg.style.display = 'none';
      }
    }
    const fill = $('loading-fill');
    if (fill) { fill.style.transition = 'none'; fill.style.width = '8%'; }
    setLoadingProgress(8, 'PREPARING HOLLOW CREEK...');
    show('loading-screen');
    ui.fadeIn(0.2);
    if (fill) {
      void fill.offsetWidth;
      fill.style.transition = '';
    }
    if (bgImg && !bgImg.complete && bgImg.decode) {
      await Promise.race([bgImg.decode().catch(() => {}), new Promise(r => setTimeout(r, 180))]);
    }
    await nextPaintFrame();
    if (myToken !== _loadToken || state !== 'loading') return;

    setLoadingProgress(36, 'BUILDING TOWN & FOREST...');
    await nextPaintFrame();
    if (myToken !== _loadToken || state !== 'loading') return;

    try {
      withEffectiveSettings(false, () => {
        if (!renderer || _glContextLost || _builtRendererAntialias !== !!S.antialias) {
          createRenderer(false);
        }
      });
      resetRun(seed, evSeed);
      if (myToken !== _loadToken || state !== 'loading') return;

      if (Net && Net.isHost && Net.isHost() && Net.refreshAllLastSeen) Net.refreshAllLastSeen();
      if (Net && Net.isClient && Net.isClient() && Net.sendKeepalivePing) Net.sendKeepalivePing();

      setLoadingProgress(74, 'COMPILING SHADERS & LIGHTING...');
      await nextPaintFrame();
      if (myToken !== _loadToken || state !== 'loading') return;

      warmCompileScene({ prerenderSpawn: true });
      if (myToken !== _loadToken || state !== 'loading') return;
    } catch (err) {
      console.error('[startGame] Failed to load run:', err);
      showCrashBanner(
        'Failed to load match',
        ((err && err.message) || String(err)) + ' — try reloading in Potato Mode.',
        true
      );
      return;
    }

    if (Net && Net.isHost && Net.isHost() && Net.refreshAllLastSeen) Net.refreshAllLastSeen();
    if (Net && Net.isClient && Net.isClient() && Net.sendKeepalivePing) Net.sendKeepalivePing();

    setLoadingProgress(100, 'ENTERING HOLLOW CREEK...');
    const ok = await waitLoadingMs(180, myToken);
    if (!ok || myToken !== _loadToken || state !== 'loading') return;

    if (_pendingBeginPlay) {
      proceedAfterLoading(true);
      return;
    }

    if (Net && Net.isCoop && Net.isCoop()) {
      if (Net.isHost && Net.isHost()) {
        _coopLoadedPeers.add('host');
        checkCoopAllLoaded();
      } else {
        if (_pendingCoopLaunch) {
          proceedAfterLoading(false);
          return;
        }
        _waitingCoopLaunch = true;
        setLoadingProgress(100, 'WAITING FOR OTHER INVESTIGATORS...');
        const activeBarrierId = _coopLoadBarrierId;
        const sendReady = () => {
          if (!_waitingCoopLaunch || state !== 'loading' || myToken !== _loadToken) {
            if (_clientLoadedRetryTimer) { clearInterval(_clientLoadedRetryTimer); _clientLoadedRetryTimer = null; }
            return;
          }
          Net.sendToHost && Net.sendToHost({ type: 'client_loaded', barrierId: activeBarrierId });
        };
        sendReady();
        _clientLoadedRetryTimer = setInterval(sendReady, 2000);
      }
      return;
    }

    waitForSoloContinue(myToken, !!skipIntro);
  }

  function makeCutCtx(onDone) {
    return {
      world, camera, siren, scene, ui, parkedCar,
      moths, sneaky, fastone, entitiesV285, hazards,
      cleanup: [], onDone,
      shake(a) { shakeAmt = Math.max(shakeAmt, a); },
      applyShake(v) { if (shakeAmt > 0) { v.x += (Math.random() - 0.5) * shakeAmt; v.y += (Math.random() - 0.5) * shakeAmt; } },
    };
  }
  function getCutSkipEligibleIds() {
    if (!Net || !Net.isCoop || !Net.isCoop() || !Array.isArray(Net.players)) return [];
    const ids = [];
    for (let i = 0; i < Net.players.length; i++) {
      const p = Net.players[i];
      if (!p || p.left || p.hiddenAdmin || !p.id) continue;
      if (!ids.includes(p.id)) ids.push(p.id);
    }
    return ids;
  }
  function isCoopCutSkipVoteNeeded() {
    return getCutSkipEligibleIds().length > 1;
  }
  function resetCutSkipVotes() {
    _cutSkipVotes.clear();
    _cutSkipLocalVoted = false;
    _cutSkipVoteCount = 0;
    _cutSkipVoteTotal = 0;
    _lastCutSkipText = '';
    const skipHint = document.querySelector('.skip-hint');
    const skipBar = $('skip-bar');
    if (skipHint) {
      skipHint.classList.remove('vote-active', 'vote-ready');
      skipHint.textContent = 'Hold SPACE (or touch the screen) to skip';
    }
    if (skipBar) {
      skipBar.classList.remove('vote-ready');
    }
  }
  function updateCutSkipUI() {
    const skipHint = document.querySelector('.skip-hint');
    const skipBar = $('skip-bar');
    const skipFill = skipBar && (skipBar.firstElementChild || skipBar.firstChild);
    const total = _cutSkipVoteTotal || getCutSkipEligibleIds().length;
    const count = _cutSkipVoteCount || 0;
    const coopMulti = total > 1;
    const gpActive = !!(LO.gamepad && LO.gamepad.isActive && LO.gamepad.isActive());
    const gg = gpActive && LO.gamepad.getGlyphs ? LO.gamepad.getGlyphs() : null;
    let txt = gpActive && gg
      ? `Hold ${gg.confirm} (or ${gg.menu}) to skip`
      : 'Hold SPACE (or touch the screen) to skip';
    let clsActive = false;
    let clsReady = false;
    if (coopMulti) {
      if (_cutSkipLocalVoted) {
        txt = `Waiting for all players to skip (${count}/${total})`;
        clsReady = true;
      } else if (count > 0) {
        txt = gpActive && gg
          ? `Skip requested (${count}/${total}) — Hold ${gg.confirm} to agree`
          : `Skip requested (${count}/${total}) — Hold SPACE or touch to agree`;
        clsActive = true;
      } else {
        txt = gpActive && gg
          ? `Hold ${gg.confirm} to vote skip (0/${total})`
          : `Hold SPACE (or touch) to vote skip (0/${total})`;
      }
    }
    if (skipHint && txt !== _lastCutSkipText) {
      _lastCutSkipText = txt;
      skipHint.textContent = txt;
    }
    if (skipHint) {
      skipHint.classList.toggle('vote-active', clsActive);
      skipHint.classList.toggle('vote-ready', clsReady);
    }
    if (skipBar) {
      skipBar.classList.toggle('vote-ready', clsReady);
      if (clsReady && skipFill && skipFill.style) skipFill.style.width = '100%';
    }
  }
  function hostFinishCutSkip() {
    _cutSkipVotes.clear();
    _cutSkipLocalVoted = false;
    _cutSkipVoteCount = 0;
    _cutSkipVoteTotal = 0;
    _coopLoadBarrierActive = false;
    _waitingCoopLaunch = false;
    if (Net && Net.setLoadBarrierActive) Net.setLoadBarrierActive(false);
    if (typeof endCutscene === 'function') endCutscene();
    if (Net && Net.broadcast) Net.broadcast({ type: 'begin_play' });
    if (typeof beginPlay === 'function') beginPlay();
  }
  function hostSyncCutSkipVotes(skipIfUnanimous) {
    if (!Net || !Net.isHost || !Net.isHost()) return false;
    const eligible = getCutSkipEligibleIds();
    const eligibleSet = new Set(eligible);
    _cutSkipVotes.forEach(id => {
      if (!eligibleSet.has(id)) _cutSkipVotes.delete(id);
    });
    const total = eligible.length;
    const count = _cutSkipVotes.size;
    _cutSkipVoteCount = count;
    _cutSkipVoteTotal = total;
    const myId = (Net && Net.localId) || 'host';
    _cutSkipLocalVoted = _cutSkipVotes.has(myId);
    if (skipIfUnanimous && total > 0 && count >= total && (state === 'opening' || state === 'loading' || !!cutscene)) {
      hostFinishCutSkip();
      return true;
    }
    if (Net && Net.broadcast) {
      Net.broadcast({
        type: 'cut_skip_state',
        count,
        total,
        votedIds: Array.from(_cutSkipVotes),
      });
    }
    updateCutSkipUI();
    return false;
  }
  function hostRegisterCutSkipVote(voterId) {
    if (!Net || !Net.isHost || !Net.isHost()) return;
    if (!(state === 'opening' || state === 'loading' || !!cutscene)) return;
    const eligible = getCutSkipEligibleIds();
    if (eligible.length <= 1) {
      hostFinishCutSkip();
      return;
    }
    if (voterId && eligible.includes(voterId)) {
      _cutSkipVotes.add(voterId);
    }
    hostSyncCutSkipVotes(true);
  }
  function endCutscene() {
    if (_startGameTimer) { clearTimeout(_startGameTimer); _startGameTimer = null; }
    if (cutCtx) cutCtx.cleanup.forEach(f => { try { f(); } catch (e) { console.warn(e); } });
    cutscene = null; cutCtx = null;
    skipHeld = 0;
    resetCutSkipVotes();
    const sb = $('skip-bar');
    const bar = sb && (sb.firstElementChild || sb.firstChild);
    if (bar && bar.style) bar.style.width = '0';
    ui.caption('');
  }

  let _runStartMs = 0;
  let _runStatsRecorded = false;
  function beginPlay() {
    if (_runPlayStarted) return;
    _runPlayStarted = true;
    _runStartMs = Date.now();
    _runStatsRecorded = false;
    _worldPristine = false;
    if (_startGameTimer) { clearTimeout(_startGameTimer); _startGameTimer = null; }
    A.silenceWorld(false);
    A.stopVoices();
    hideAllScreens();
    if (world.setBarricadesRammed) world.setBarricadesRammed();
    if (!parkedCar && world && world.car && world.playerCarPos) {
      const c = world.playerCarPos;
      const carPaint = (world.M && world.M.playerCarPaint) || (world.M ? (world.M.playerCarPaint = world.mat({ color: 0x23384f, roughness: 0.4, metalness: 0.4 })) : null);
      parkedCar = world.car(c.x, c.z, 0, { paint: carPaint });
    }
    if (parkedCar) parkedCar.visible = true;
    ensureNvgCrate(true);
    siren.scripted = false;
    siren.glowOverride = undefined;
    siren.spawnFar();
    siren.state = 'wander'; siren.path = [];
    siren.fenceDistractUntil = 0; siren.ignorePlayerUntil = 0; siren.fenceLockPos = null;
    const slotOff = (Net && Net.isCoop()) ? (Net.localSlot - 1.5) * 1.15 : 0;
    const spawnPos = world.spawn.clone();
    spawnPos.x += slotOff;
    player.reset(spawnPos, Math.PI);
    if (_acBridge) {
      _acBridge.grantGrace && _acBridge.grantGrace(3500);
      _acBridge.syncBaseline && _acBridge.syncBaseline(player);
    }
    const ver = V();
    applyAdminLighting();
    const hpRow = $('health-fill') && $('health-fill').closest('.bar-row');
    if (hpRow) hpRow.style.display = ver.health ? '' : 'none';
    const throwBtn = $('t-throw');
    if (throwBtn) throwBtn.style.display = ver.rocks ? '' : 'none';
    lastEvidenceTime = gameTime; hintUntil = 0; hintTarget = null;
    player.enabled = true;
    coopMenuOpen = false;
    show('map-overlay', false);
    const mb = $('map-hud-badge'); if (mb) mb.classList.remove('show', 'open');
    document.body.classList.remove('map-open', 'has-map', 'spectating');
    resetHudCache();
    resetAfkActivity();
    _afkTrackInit = false;
    resetReplayRecording();
    state = 'play';
    recordReplayFrame(true);
    show('hud');
    updateMatchIdWatermark();
    updateVoiceUI();
    updateCoopTeamHUD();
    if (Net && Net.isHost && Net.isHost()) {
      if (Net.markTransitionLoading) Net.markTransitionLoading(35000);
      if (Net.pushRoomHeartbeat) Net.pushRoomHeartbeat();
    } else if (Net && Net.isClient && Net.isClient() && Net.sendKeepalivePing) {
      Net.sendKeepalivePing();
    }
    ui.fadeIn(1.5);
    A.playMusic('explore', 3);
    windStrength = 1;
    A.setWind(ver.wind ? 0.26 : 0, 0.5);
    if (!(LO.admin && LO.admin.open)) lockPointer();
    setTimeout(() => {
      if (state !== 'play') return;
      showHint(`Photograph ${EVIDENCE_NEEDED} pieces of evidence. Raise your camera with ${LO.isTouch ? 'the CAMERA button' : 'RIGHT MOUSE or Q'}.`, 7000);
      A.say('player', 'Okay. Evidence. Footprints, wreckage, anything that proves that thing was here.');
    }, 1800);
  }

  function lockPointer() {
    if (LO.isTouch || chatOpen || bmtNoteOpen || (LO.admin && LO.admin.open)) return;
    const el = renderer.domElement;
    try {
      const p = el.requestPointerLock && el.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* user gesture needed */ }
  }

  LO.pauseGame = () => pause();
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && (state === 'play' || state === 'spectate') && !coopMenuOpen && !chatOpen && !bmtNoteOpen && !(LO.admin && LO.admin.open)) pause();
  });

  function pause() {
    // A dead co-op player can open the same menu while spectating a teammate.
    if (state !== 'play' && state !== 'spectate') return;
    closeChat(false);
    closeBmtNote(false);
    if (LO.admin && LO.admin.open) LO.admin.closePanel(true);
    if (LO.gamepad && LO.gamepad.clearHeld) LO.gamepad.clearHeld();
    saveReplayToStorage();
    if (world && world.remoteFlashLight) world.remoteFlashLight.intensity = 0;
    if (world && world.remoteBurstLight) world.remoteBurstLight.intensity = 0;
    if (Net && Net.isCoop()) {
      coopMenuOpen = true;
      player.enabled = false;
      player.mapOpen = false;
      show('map-overlay', false);
      document.body.classList.remove('map-open');
      show('pause');
      updateMatchIdWatermark();
      return;
    }
    state = 'paused';
    player.enabled = false;
    player.mapOpen = false;
    show('map-overlay', false);
    document.body.classList.remove('map-open');
    if (sneaky && sneaky.pause) sneaky.pause();
    clearGlitch();
    clearBerserkChroma();
    clearFlashStrobe();
    clearFallFx();
    if (gateRadioActive) { gateRadioActive = false; A.stopGateRadio && A.stopGateRadio(true); }
    show('pause');
    updateMatchIdWatermark();
    if (window.speechSynthesis) try { speechSynthesis.pause(); } catch (e) {}
    A.setFlashlightBuzz(false); A.setTenant(0); A.setSilentOne(0); A.setMothFlutter(0); A.setExposure(0);
    A.setSirenGrowl && A.setSirenGrowl(0); A.setFastGrowl && A.setFastGrowl(0);
    A.setGeneratorHum && A.setGeneratorHum(null);
    A.setBreathing && A.setBreathing(0);
    A.setRain && A.setRain(0, false, 0.08);
    A.setTrailhoundSniff && A.setTrailhoundSniff(false);
    A.setMimicPull && A.setMimicPull(false);
    A.setProximityAmbient && A.setProximityAmbient(0);
    A.updateBirdsong && A.updateBirdsong(0, null, true, 110, false);
    A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.15);
    A.setEnvHum && A.setEnvHum(0);
    A.setBasementAmbience && A.setBasementAmbience(false);
    closeBmtNote(false);
  }
  function resume() {
    hideAllScreens();
    show('hud');
    if (player && player.inBasement && A.setBasementAmbience) A.setBasementAmbience(true);
    if (Net && Net.isCoop()) {
      coopMenuOpen = false;
      const me = Net.getPlayer ? Net.getPlayer(Net.localId) : null;
      const localDead = !!(me && me.alive === false) || !!(player && player.alive === false) || !!Net.localHiddenAdmin;
      // Resuming from the pause menu must not put a dead player back in control.
      state = localDead ? 'spectate' : 'play';
      if (state === 'play') {
        player.enabled = true;
        lockPointer();
      } else {
        player.enabled = false;
        updateSpectateLabel();
      }
      updateMatchIdWatermark();
      return;
    }
    state = 'play';
    player.enabled = true;
    clock.getDelta();
    if (window.speechSynthesis) try { speechSynthesis.resume(); } catch (e) {}
    lockPointer();
  }

  // ---------- evidence ----------
  const EVIDENCE_LINES = [
    'Got it. They can\'t call that a gas leak.',
    'That\'s two. Keep going. Quietly.',
    'Three. Two more.',
    'Four. One more and I can call it in.',
    'That\'s five. That should do it.',
    'More proof. Good.',
  ];
  function onEvidenceGoalReached() {
    if (V().extendedMission) {
      syncTowerState();
      updateMissionUI();
      const gc = gensCount();
      if (gc >= 3) {
        A.say('player', 'Got all five and power is up. Up the Cell Tower—now.');
      } else {
        A.say('player', 'That\'s five. Now I need all three generators running so the Cell Tower can send them.');
      }
      return;
    }
    if (!endingQueued) queueEnding();
  }
  function applyEvidenceSync(foundIds, evName, finderName, reset, finderId) {
    if (!world || !Array.isArray(world.evidence)) return;
    if (reset) {
      world.evidence.forEach(e => { e.found = false; });
      evidenceCount = 0;
      endingQueued = false;
      if (player) { player.calm = false; player.noSilent = false; }
      hintTarget = null;
      updateEvidenceUI();
      syncTowerState();
      updateMissionUI();
      return;
    }
    let newlyAdded = 0;
    if (Array.isArray(foundIds)) {
      const idSet = new Set(foundIds);
      world.evidence.forEach(e => {
        if (idSet.has(e.id) && !e.found) {
          e.found = true;
          newlyAdded++;
        }
      });
    }
    evidenceCount = world.evidence.filter(e => e.found).length;
    if (hintTarget && hintTarget.found) hintTarget = null;
    updateEvidenceUI();
    syncTowerState();
    updateMissionUI();
    if (newlyAdded > 0 && (!Net || finderId !== Net.localId)) {
      lastEvidenceTime = gameTime;
      A.evidenceSting();
      if (evName) {
        const who = finderName ? `${finderName} photographed` : 'Evidence photographed';
        showHint(`${who}: ${evName}`, 3600);
      }
    }
    if (Net && Net.isHost && Net.isHost() && evidenceCount >= EVIDENCE_NEEDED && !endingQueued) {
      onEvidenceGoalReached();
    }
  }

  function onPhoto(ev) {
    if (LO.gamepad && LO.gamepad.rumble) LO.gamepad.rumble(0.28, 0.55, 110);
    if (V().photoStrobe) triggerFlashStrobe(0.92, 0.025, 0.155);
    else triggerFlashStrobe(0.85, 0.04, 0.36);
    pendingCapture = { ev };
    if (Net && Net.isClient()) Net.sendToHost({ type: 'remote_photo', id: Net.localId });
    else if (Net && Net.isHost()) Net.broadcast({ type: 'remote_photo', id: 'host' });
    // Easter Egg #4: Rooftop Signal Flicker (photo from Lookout Tower aimed at Water Tower)
    if (V().v285 && world && world.waterTowerPos && world.waterTowerBeacon && player && player.pos && camera) {
      const p = player.pos;
      if (p.x >= 137.0 && p.x <= 143.0 && p.z >= 24.0 && p.z <= 30.0 && p.y >= 4.0) {
        camera.getWorldDirection(fwd);
        const dx = world.waterTowerPos.x - camera.position.x;
        const dy = world.waterTowerPos.y - camera.position.y;
        const dz = world.waterTowerPos.z - camera.position.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        if (((dx / len) * fwd.x + (dy / len) * fwd.y + (dz / len) * fwd.z) >= 0.80) {
          queueWaterTowerMorse('HELP RUN');
          showHint('A crimson lamp atop the Water Tower blinks back in Morse code...', 3800);
        }
      }
    }
    if (!ev) return;
    if (Net && Net.isClient()) {
      if (!ev.found) {
        ev.found = true;
        evidenceCount = world && Array.isArray(world.evidence)
          ? world.evidence.filter(e => e.found).length
          : (evidenceCount + 1);
        lastEvidenceTime = gameTime;
        if (ev === hintTarget) hintTarget = null;
        A.evidenceSting();
        updateEvidenceUI();
        syncTowerState();
        updateMissionUI();
        A.say('player', EVIDENCE_LINES[Math.min(EVIDENCE_LINES.length - 1, Math.max(0, evidenceCount - 1))]);
      }
      Net.sendToHost({ type: 'ev_found', evId: ev.id });
      return;
    }
    if (ev.found) return;
    ev.found = true;
    evidenceCount = world && Array.isArray(world.evidence)
      ? world.evidence.filter(e => e.found).length
      : (evidenceCount + 1);
    lastEvidenceTime = gameTime;
    if (ev === hintTarget) hintTarget = null;
    A.evidenceSting();
    updateEvidenceUI();
    A.say('player', EVIDENCE_LINES[Math.min(EVIDENCE_LINES.length - 1, Math.max(0, evidenceCount - 1))]);
    if (Net && Net.isHost()) {
      Net.broadcast({
        type: 'ev_sync',
        foundIds: world.evidence.filter(e => e.found).map(e => e.id),
        evidenceCount,
        evName: ev.name,
        finderName: Net.localName,
        finderId: 'host',
      });
      Net.pushRoomHeartbeat && Net.pushRoomHeartbeat();
    }
    if (evidenceCount >= EVIDENCE_NEEDED && !endingQueued) onEvidenceGoalReached();
  }

  function updateEvidenceUI() {
    $('ev-count').textContent = evidenceCount;
    $('ev-need').textContent = EVIDENCE_NEEDED;
    updateObjectiveChecklist();
    const list = $('ev-list');
    let html = '';
    const found = world.evidence.filter(e => e.found);
    for (let i = 0; i < found.length; i++) {
      html += `<div class="got">${escHtml(found[i].name)}</div>`;
    }
    const left = Math.max(0, EVIDENCE_NEEDED - evidenceCount);
    if (left) html += `<div>${left} more needed</div>`;
    if (html !== _hc.evListHtml) {
      _hc.evListHtml = html;
      list.innerHTML = html;
    }
  }

  function queueEnding() {
    endingQueued = true;
    // every entity except Siren Head is switched off while you wait for the police
    player.calm = true;
    player.noSilent = true;
    player.exposure = 0;
    if (fastone) fastone.clearHighlight();
    A.setTenant(0); A.setSilentOne(0); A.setMothFlutter(0); A.setExposure(0);
    A.setSirenGrowl && A.setSirenGrowl(0); A.setFastGrowl && A.setFastGrowl(0);
    if (Net && Net.isHost()) Net.broadcast({ type: 'ending_queue' });
    setTimeout(async () => {
      await A.say('player', 'That\'s enough. Sending everything to the county sheriff now.');
      await A.say('radio', 'Hollow Creek caller, we received your photos. Stay where you are. All units, heavy response to Hollow Creek. This is not a drill. I repeat, this is not a drill.');
      await A.say('player', 'They\'re coming. They\'re actually coming.');
      if (Net && Net.isHost()) {
        if (state === 'play' || state === 'spectate' || state === 'paused') {
          Net.broadcast({ type: 'ending_start' });
          startEnding();
        }
      } else if (!Net || Net.isSolo()) {
        if (state === 'play' || state === 'paused') startEnding();
      }
    }, 2500);
  }

  async function startEnding(endingTypeOverride) {
    if (state === 'ending' && !endingTypeOverride) return;
    const prepToken = ++_endingPrepToken;
    restoreNvgLighting();
    if (player) { player.nvgOn = false; }
    const nvgOv = $('nvg-overlay');
    if (nvgOv) nvgOv.classList.remove('active');
    document.body.classList.remove('nvg-on');
    const isTrueEnding = endingTypeOverride === 'signal_stabilized' || !!mission.signalStabilized;
    const isSecretEnding = !isTrueEnding && (endingTypeOverride === 'secret_override' || !!mission.secretOverride);
    if (isTrueEnding) { mission.signalStabilized = true; mission.secretOverride = false; }
    else if (isSecretEnding) mission.secretOverride = true;
    const cLead = $('credits-lead');
    const cL2 = $('credits-line2');
    const cL3 = $('credits-line3');
    if (cLead) cLead.textContent = isTrueEnding
      ? 'At 5:58 AM, the stabilized cell tower fired controlled harmonic pulses across Hollow Creek.'
      : (isSecretEnding ? 'At 5:58 AM, the overcharged cell tower detonated across Hollow Creek.' : 'Siren Head was taken into custody at 6:12 AM.');
    if (cL2) cL2.textContent = isTrueEnding
      ? 'Siren Head, the Moths, the Mimic, and every creature fell — without destroying a single building.'
      : (isSecretEnding ? 'The EM blast blew Siren Head\'s sirens clean off and leveled every building to nothing.' : 'Hollow Creek remains closed to the public.');
    if (cL3) cL3.textContent = isTrueEnding
      ? 'Two weeks later, the lights are back on and families are home. TRUE ENDING — SIGNAL STABILIZED.'
      : (isSecretEnding ? 'Police arrived at 6:12 AM to an empty crater. BAD ENDING — SIGNAL TERMINATED.' : 'The sirens have not been heard since. NEUTRAL ENDING.');

    let pendingUnlockHint = '';
    if (LO.Settings && LO.Settings.recordRunResult && !_runStatsRecorded) {
      _runStatsRecorded = true;
      const runSec = _runStartMs > 0 ? Math.round((Date.now() - _runStartMs) / 1000) : Math.round(gameTime || 0);
      const res = LO.Settings.recordRunResult({
        outcome: 'escaped',
        endingType: isTrueEnding ? 'signal_stabilized' : (isSecretEnding ? 'secret_override' : 'standard'),
        stormSurvived: !!_runStormSurvived,
        difficulty: (LO.activeRunMods && LO.activeRunMods.difficulty) || 'normal',
        modifiers: LO.activeRunMods || {},
        durationSec: runSec,
        damageTaken: player ? (player.runDamageTaken || 0) : 0,
        itemsUsed: player ? (player.runItemsUsed || 0) : 0,
        batteryDepleted: !!(player && player.runBatteryDepleted),
        version: V().id,
      });
      if (res) {
        const parts = [];
        if (res.newUnlocks && res.newUnlocks.length) {
          parts.push('GEAR: ' + res.newUnlocks.map(id => {
            const g = (LO.Settings.GEAR_CATALOG || []).find(x => x.id === id);
            return g ? g.name : id;
          }).join(', '));
        }
        if (res.newAchievements && res.newAchievements.length) {
          parts.push('ACHIEVEMENTS: ' + res.newAchievements.map(id => {
            const a = (LO.Settings.ACHIEVEMENT_CATALOG || []).find(x => x.id === id);
            return a ? a.name : id;
          }).join(', '));
        }
        if (parts.length) {
          pendingUnlockHint = `UNLOCKED ${parts.join(' · ')}!`;
        }
      }
    } else if (LO.Settings && LO.Settings.unlockNvgForVersion && !hasAnyModifier(LO.activeRunMods)) {
      const newlyUnlocked = LO.Settings.unlockNvgForVersion(V().id);
      if (newlyUnlocked) {
        pendingUnlockHint = 'NIGHT VISION GOGGLES UNLOCKED — check the green-flare crate near the car next run!';
      }
    }

    if (sneaky) sneaky.reset();
    if (fastone) fastone.reset();
    if (moths) { moths.root.visible = false; A.setMothFlutter(0); }
    stopMissionAudioAndOverlays();
    if (world && world.setEvacCarActive) world.setEvacCarActive(false);
    if (siren && siren.setBerserk) siren.setBerserk(false);
    if (cutscene) endCutscene();
    state = 'ending';
    coopMenuOpen = false;
    spectateId = null;
    document.body.classList.remove('spectating');
    const sb = $('spectate-bar'); if (sb) sb.classList.remove('show');
    closeChat(false);
    remotePlayers.forEach(rp => { rp.root.visible = false; if (rp.spot) rp.spot.intensity = 0; });
    if (player) {
      player.enabled = false;
      player.mapOpen = false;
      player.flashOn = false;
      if (player.flash) player.flash.intensity = 0;
    }
    show('map-overlay', false);
    const mb = $('map-hud-badge'); if (mb) mb.classList.remove('show', 'open');
    document.body.classList.remove('map-open', 'has-map');
    if (document.pointerLockElement) document.exitPointerLock();
    clearGlitch();
    clearFlashStrobe();
    clearFallFx();
    if (gateRadioActive) { gateRadioActive = false; A.stopGateRadio && A.stopGateRadio(true); }
    A.setFlashlightBuzz(false); A.setHeartbeat(0);
    A.setBreathing && A.setBreathing(0);
    A.setTrailhoundSniff && A.setTrailhoundSniff(false);
    A.setMimicPull && A.setMimicPull(false);
    A.setProximityAmbient && A.setProximityAmbient(0);
    A.updateBirdsong && A.updateBirdsong(0, null, true, 110, false);
    A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.15);
    A.setEnvHum && A.setEnvHum(0);
    resetStormState();
    hideAllScreens();

    // Present smooth loading screen while constructing heavy ending assets & pre-compiling shaders
    cleanupLoadingContinue();
    const tipEl = $('loading-tip');
    if (tipEl) {
      tipEl.textContent = pickLoadingTip();
    }
    const bgImg = $('loading-bg');
    if (bgImg) {
      if (_inGameSirenBgUrl) {
        if (bgImg.getAttribute('src') !== _inGameSirenBgUrl) bgImg.src = _inGameSirenBgUrl;
        bgImg.style.display = '';
      } else {
        bgImg.removeAttribute('src');
        bgImg.style.display = 'none';
      }
    }
    const fill = $('loading-fill');
    if (fill) { fill.style.transition = 'none'; fill.style.width = '14%'; }
    setLoadingProgress(14, isTrueEnding ? 'LOCKING HARMONIC STABILIZER...' : (isSecretEnding ? 'OVERCHARGING CELL TOWER RELAY...' : 'TRANSMITTING EVIDENCE TO COUNTY...'));
    show('loading-screen');
    ui.fadeIn(0.2);
    if (fill) {
      void fill.offsetWidth;
      fill.style.transition = '';
    }
    await nextPaintFrame();
    if (prepToken !== _endingPrepToken || state !== 'ending') return;

    setLoadingProgress(48, isTrueEnding ? 'STAGING CONTROLLED PULSE & DAWN TOWN...' : (isSecretEnding ? 'STAGING BLAST & AFTERMATH ASSETS...' : 'DISPATCHING RESPONSE CONVOY...'));
    await nextPaintFrame();
    if (prepToken !== _endingPrepToken || state !== 'ending') return;

    camera.fov = 60; camera.updateProjectionMatrix();
    const nextCutCtx = makeCutCtx(() => { endCutscene(); rollCredits(); });
    let builtCutscene = null;
    try {
      builtCutscene = (isTrueEnding && LO.Cutscenes.signalStabilizedEnding)
        ? LO.Cutscenes.signalStabilizedEnding(nextCutCtx)
        : ((isSecretEnding && LO.Cutscenes.secretEnding)
          ? LO.Cutscenes.secretEnding(nextCutCtx)
          : LO.Cutscenes.ending(nextCutCtx));
    } catch (err) {
      console.error('Ending cutscene build failed:', err);
      try { nextCutCtx.cleanup.forEach(f => f()); } catch (e) {}
      show('loading-screen', false);
      rollCredits();
      return;
    }
    if (prepToken !== _endingPrepToken || state !== 'ending') {
      try { nextCutCtx.cleanup.forEach(f => f()); } catch (e) {}
      return;
    }

    setLoadingProgress(64, isTrueEnding ? 'PRE-WARMING EMP BLAST & ENTITIES...' : (isSecretEnding ? 'PRE-WARMING EXPLOSION & SHADERS...' : 'COMPILING ENDING SHADERS...'));
    await nextPaintFrame();
    if (prepToken !== _endingPrepToken || state !== 'ending') {
      try { nextCutCtx.cleanup.forEach(f => f()); } catch (e) {}
      return;
    }

    try {
      if (nextCutCtx.warmup && renderer && scene && camera) {
        nextCutCtx.warmup('blast', renderer, scene, camera);
      } else if (renderer && scene && camera) {
        renderer.compile(scene, camera);
      }
    } catch (e) {}

    if (nextCutCtx.warmup) {
      setLoadingProgress(88, (isTrueEnding || isSecretEnding) ? 'PRE-WARMING AFTERMATH & DAWN SKY...' : 'FINALIZING CUTSCENE...');
      await nextPaintFrame();
      if (prepToken !== _endingPrepToken || state !== 'ending') {
        try { nextCutCtx.cleanup.forEach(f => f()); } catch (e) {}
        return;
      }
      try {
        if (renderer && scene && camera) nextCutCtx.warmup('aftermath', renderer, scene, camera);
      } catch (e) {}
    }

    setLoadingProgress(100, isTrueEnding ? 'TRUE ENDING — SIGNAL STABILIZED...' : (isSecretEnding ? 'BAD ENDING — SIGNAL TERMINATED...' : 'NEUTRAL ENDING — EVACUATING...'));
    await new Promise(resolve => setTimeout(resolve, 140));
    if (prepToken !== _endingPrepToken || state !== 'ending') {
      try { nextCutCtx.cleanup.forEach(f => f()); } catch (e) {}
      return;
    }

    cutCtx = nextCutCtx;
    cutscene = builtCutscene;
    worldDirty = true;
    show('loading-screen', false);
    show('cutscene');
    const skipHint = document.querySelector('.skip-hint');
    const skipBar = $('skip-bar');
    if (skipHint) skipHint.style.display = 'none';
    if (skipBar) skipBar.style.display = 'none';
    ui.fadeIn(0.45);
    if (pendingUnlockHint) {
      try { showHint(pendingUnlockHint, 7500); } catch (e) {}
    }
  }

  function rollCredits() {
    state = 'credits';
    hideAllScreens();
    show('credits');
    const roll = $('credits-roll');
    roll.classList.remove('rolling'); void roll.offsetWidth; roll.classList.add('rolling');
    ui.fadeIn(1);
    A.playMusic((mission && mission.signalStabilized) ? 'happy' : 'ending', 2);
  }

  // ---------- death ----------
  let dieT = 0;
  let dieCause = 'siren', deathP = null;
  function startDeathSound() {
    deathP = LO.TVFX.profile(S.fastDeath);
    A.playDeathNoise(S.fastDeath);
  }
  // seconds since death, from the audio clock when possible so pictures and sound stay locked
  function deathClock(dt) { const a = A.deathElapsed(); return a !== null ? a : dieT + dt; }
  const DEATHS = {
    siren: { title: 'YOU WERE TOO LOUD', tips: [
      'He only hunts what he can hear. Stand still and switch off your light.',
      'Sprinting is the loudest thing you can do. Crouch-walk near him.',
      'Hide in dumpsters and lockers — inside, you make no sound at all.',
      'Watch the marker on the noise bar: it shows how close he is.',
      'Out of breath? Crouch to hold your breath.',
    ] },
    silent: { title: 'YOU WERE TOO QUIET', tips: [
      'The Silent One comes for anyone who stays silent for 30 seconds. Make a small sound — click your flashlight or take a step.',
      'Hiding is silent too. Don\'t wait out Siren Head forever.',
    ] },
    moth: { title: 'YOU STARED TOO LONG', tips: [
      'Moths shriek if your light stays on them for 2 seconds. Sweep your beam past them.',
      'A moth\'s shriek takes 10 HP and tells Siren Head exactly where to look.',
    ] },
    tenant: { title: 'YOU OVERSTAYED YOUR WELCOME', tips: [
      'The Tenant takes 30 HP every time it throws you out. Leave before the red bar fills.',
      'Your health never comes back. Every hit counts.',
    ] },
    sneaky: { title: 'NEVER LOOKED BACK', tips: [
      'When your flashlight flickers and you hear breathing behind you, turn around within ~2.5 seconds.',
    ] },
    exposure: { title: 'IN THE VIEWFINDER', tips: [
      'Do not keep your camera raised for too long. Lower it and use your flashlight to see.',
    ] },
    fastone: { title: 'TOO SLOW', tips: [
      'When The Fast One breaches the perimeter fence, sprint straight to the blue-outlined locker or dumpster.',
      'In the forest with nowhere to hide, look directly at The Fast One when it gets close to drive it back into the trees.',
      'If safety is far away, an adrenaline surge doubles your sprint speed.',
    ] },
    powerline: { title: 'HIGH VOLTAGE', tips: [
      'Downed power lines cycle every few seconds. Wait for the puddle glow and sparking buzz to fade before crossing.',
      'Getting shocked strips 42 HP and sends a loud crack echoing across Hollow Creek.',
    ] },
    beartrap: { title: 'CAUGHT IN THE JAWS', tips: [
      'Bear traps sit along woodland trails and forest edges. Watch your flashlight beam before sprinting off-road.',
      'Throw a rock ([G]) onto a bear trap to snap it shut safely from a distance.',
    ] },
    steam: { title: 'SCALDED', tips: [
      'Pressurized alley pipes hiss softly before erupting with boiling steam. Hold back for 3 seconds until the vent clears.',
    ] },
    fall: { title: 'FELL TO YOUR DEATH', tips: [
      'Drops over 2.5m hurt — 1F roofs bruise (~15 HP), while 2F roofs strip ~68 HP and towers are lethal.',
      'Use interior stairwells to climb down safely instead of leaping off high rooftops.',
    ] },
    trailhound: { title: 'CAUGHT ON YOUR OWN TRAIL', tips: [
      'Listen for wet sniffing directly behind you — there is no HUD warning.',
      'Keep moving forward and avoid touching or backing into the Trailhound; Siren Head’s approach drives it off.',
    ] },
    mimic: { title: 'WRONG VOICE IN THE FOG', tips: [
      'When The Mimic forces your vision toward it, repeatedly flicker your flashlight ([F]) on and off to dispel it.',
      'Do not let your gaze rest on it for too long (whether your light is on or off) or it will enrage and snap your neck.',
    ] },
    timber: { title: 'FALSE PINE IN THE TREES', tips: [
      'Avoid sprinting noisily through off-trail pines. If wood cracks behind you, turn and watch it directly to lock it still.',
      'Hold steady eye contact for ~2 seconds to force a Timber Mimic back dormant.',
    ] },
    rootsnare: { title: 'SNARED IN THE BRIARS', tips: [
      'Watch woodland dirt trails closely — Root-Snares stay buried underground with only dark thorn tips poking out.',
      'Mash [SPACE] to break free faster, or throw a rock ([G]) onto suspicious spikes to trigger them safely.',
    ] },
    crowflock: { title: 'STARTLED THE ROOST', tips: [
      'Wraith Crows roost in forest clearings. Kill your flashlight and crouch-walk ([C]) past.',
      'Diving crows strip 12 HP, blind you with static, and beacon Siren Head from 72m away.',
    ] },
  };
  // death by damage (the Silent One / the Tenant)
  function clearGlitch() {
    const gr = document.getElementById('game-root');
    if (gr) gr.style.filter = '';
    const vf = $('viewfinder');
    if (vf) vf.style.opacity = '';
    _hc.vfOp = '';
    lastRootFilter = '';
  }
  function clearFallFx() {
    _hc.fallOp = '';
    _hc.fallScale = '';
    _hc.fallDisp = 'none';
    const el = hudEl('fallFx', () => $('fall-fx'));
    if (el) {
      el.style.display = 'none';
      el.style.opacity = '0';
      el.style.transform = '';
    }
  }
  function checkMatchOver() {
    if (!Net || !Net.isHost || !Net.isHost() || !Net.inGame || coopTeamWiped) return false;
    if (state === 'ending' || state === 'credits' || state === 'dead' || state === 'replay' || state === 'title' || state === 'gate') {
      return false;
    }
    const standingConnectedPlayers = Net.getStandingConnectedPlayers
      ? Net.getStandingConnectedPlayers()
      : Net.players.filter(p => p && !p.left && !p.hiddenAdmin && p.alive !== false && !p.downed && (p.id === Net.localId || (Net.conns && Net.conns.has(p.id))));
    if (standingConnectedPlayers.length === 0) {
      coopTeamWiped = true;
      if (Net.broadcast) Net.broadcast({ type: 'team_wipe' });
      if (state === 'spectate' || state === 'paused' || coopMenuOpen) {
        coopMenuOpen = false;
        if ($('pause')) show('pause', false);
        showTeamWipeDeath();
      } else if (state !== 'dying') {
        showTeamWipeDeath();
      }
      return true;
    }
    return false;
  }

  function markLocalDeadInCoop(cause) {
    if (!Net || !Net.isCoop()) return;
    if (player) { player.hasDish = false; player.downed = false; player.bleedout = 0; }
    const me = Net.getPlayer(Net.localId);
    if (me) { me.alive = false; me.downed = false; me.bleedout = 0; }
    if (Net.isClient()) Net.sendToHost({ type: 'player_dead', cause });
    else if (Net.isHost()) {
      recoverDishIfCarrierLost('host');
      Net.broadcast({ type: 'player_dead', id: 'host', cause });
      checkMatchOver();
    }
    updateCoopTeamHUD();
  }

  const _classicCamDir = new THREE.Vector3();
  let _classicJumpscare = null;
  function startClassicJumpscare(cause) {
    if (cause !== 'siren' && cause !== 'fastone' && cause !== 'sneaky' && cause !== 'moth' &&
        cause !== 'tenant' && cause !== 'silent' && cause !== 'exposure') {
      _classicJumpscare = null;
      return false;
    }
    camera.getWorldDirection(_classicCamDir);
    const len = Math.hypot(_classicCamDir.x, _classicCamDir.z) || 1;
    const dx = _classicCamDir.x / len, dz = _classicCamDir.z / len;
    const faceYaw = Math.atan2(-dx, -dz);
    const camX = camera.position.x, camY = camera.position.y, camZ = camera.position.z;
    const baseY = player && player.pos ? player.pos.y : 0;
    const startFov = typeof camera.fov === 'number' ? camera.fov : S.fov;
    let target = null;

    if (cause === 'fastone' && fastone && fastone.root) {
      fastone.clearHighlight && fastone.clearHighlight();
      if (fastone.clones) fastone.clones.forEach(c => { if (c && c.g) c.g.visible = false; });
      fastone.root.visible = true;
      fastone.root.position.set(camX + dx * 2.3, baseY, camZ + dz * 2.3);
      fastone.root.rotation.set(0, faceYaw, 0);
      if (fastone.body) fastone.body.rotation.set(0, 0, 0);
      target = fastone;
    } else if (cause === 'sneaky' && sneaky && sneaky.root) {
      sneaky.root.visible = true;
      sneaky.root.position.set(camX + dx * 1.8, baseY, camZ + dz * 1.8);
      sneaky.root.lookAt(camX, baseY, camZ);
      if (sneaky.eyes) sneaky.eyes.forEach(e => { e.scale.y = 1.05; });
      target = sneaky;
    } else if (cause === 'moth' && moths && moths.moths && moths.moths.length) {
      const m = moths.moths[0];
      target = { m, wasActive: m.active, wasVisible: m.g.visible };
      moths.root.visible = true;
      m.active = true;
      m.g.visible = true;
      m.g.position.set(camX + dx * 1.65, camY - 2.15, camZ + dz * 1.65);
      m.g.rotation.set(0, faceYaw, 0);
    } else if (cause === 'exposure') {
      const exEl = $('exposure');
      if (exEl) exEl.style.opacity = '0.9';
    }

    _classicJumpscare = {
      cause,
      t: 0,
      dx,
      dz,
      faceYaw,
      camX,
      camY,
      camZ,
      baseY,
      startFov,
      target,
    };
    return true;
  }

  function updateClassicJumpscare(dt) {
    const j = _classicJumpscare;
    if (!j || !camera) return false;
    j.t += dt;
    const lunge = 1 - Math.pow(1 - Math.min(1, j.t / 0.19), 3);
    const jx = j.camX + (Math.random() - 0.5) * 0.12;
    const jy = j.camY + (Math.random() - 0.5) * 0.09;
    const jz = j.camZ + (Math.random() - 0.5) * 0.12;

    if (j.cause === 'fastone' && j.target && j.target.root) {
      const f = j.target;
      const dist = 2.3 - lunge * 1.42;
      f.root.position.set(j.camX + j.dx * dist, j.baseY + lunge * 0.42, j.camZ + j.dz * dist);
      f.root.rotation.y = j.faceYaw + Math.sin(j.t * 36) * 0.09;
      if (f.head) {
        f.head.rotation.z = Math.sin(j.t * 32) * 0.18;
        f.head.rotation.x = Math.cos(j.t * 28) * 0.12 - 0.1;
      }
      if (f.jaw) f.jaw.rotation.x = 0.45 + Math.abs(Math.sin(j.t * 38)) * 0.48;
      if (f.legs) {
        f.legs.forEach((l, li) => {
          l.hip.rotation.x = -0.85 + Math.sin(j.t * 44 + li * 1.6) * 0.42;
          l.knee.rotation.x = 0.65 + Math.cos(j.t * 44 + li) * 0.35;
        });
      }
      camera.position.set(jx, jy, jz);
      camera.lookAt(f.root.position.x, f.root.position.y + 0.78, f.root.position.z);
    } else if (j.cause === 'sneaky' && j.target && j.target.root) {
      const sk = j.target;
      const dist = 1.8 - lunge * 1.1;
      sk.root.position.set(j.camX + j.dx * dist, j.baseY, j.camZ + j.dz * dist);
      sk.root.lookAt(j.camX, j.baseY, j.camZ);
      sk.root.rotation.z = Math.sin(j.t * 36) * 0.22;
      if (sk.eyes) sk.eyes.forEach(e => { e.scale.y = 1.0 + Math.sin(j.t * 30) * 0.22; });
      camera.position.set(jx, jy, jz);
      camera.lookAt(sk.root.position.x, j.baseY + 1.94, sk.root.position.z);
    } else if (j.cause === 'moth' && j.target && j.target.m) {
      const m = j.target.m;
      const dist = 1.65 - lunge * 1.02;
      m.g.position.set(j.camX + j.dx * dist, j.camY - 2.18, j.camZ + j.dz * dist);
      m.g.rotation.y = j.faceYaw + Math.sin(j.t * 32) * 0.1;
      m.head.rotation.z = Math.sin(j.t * 42) * 0.35;
      if (m.wings) {
        for (let wi = 0; wi < m.wings.length; wi++) {
          const w = m.wings[wi];
          w.mesh.rotation.y = w.side * (0.9 + Math.sin(j.t * 54 + w.side) * 0.72);
        }
      }
      camera.position.set(jx, jy, jz);
      camera.lookAt(m.g.position.x, j.camY + 0.08, m.g.position.z);
    } else {
      // tenant, silent, exposure: sharp directional shock shake + camera-burn snap
      if (j.cause === 'exposure') {
        const exEl = $('exposure');
        if (exEl) exEl.style.opacity = String(Math.max(0, 0.9 - j.t * 3.2));
      }
      const snap = Math.max(0, 1 - j.t / 0.45);
      const rollDir = j.cause === 'tenant' ? Math.sin(j.t * 42) * 0.22 : Math.sin(j.t * 28) * 0.12;
      camera.position.set(
        j.camX + (Math.random() - 0.5) * (0.16 * snap + 0.04),
        Math.max(0.28, j.camY - Math.max(0, j.t - 0.28) * 1.15),
        j.camZ + (Math.random() - 0.5) * (0.16 * snap + 0.04)
      );
      camera.rotation.z = rollDir * snap + Math.max(0, (j.t - 0.25) / 1.1) * 0.95;
      camera.rotation.x = player.pitch * (1 - Math.min(1, j.t / 0.8)) - 0.15 * lunge;
    }

    if (typeof camera.fov === 'number' && typeof camera.updateProjectionMatrix === 'function') {
      const wantFov = Math.max(48, j.startFov - lunge * 16);
      if (Math.abs(camera.fov - wantFov) > 0.1) {
        camera.fov = wantFov;
        camera.updateProjectionMatrix();
      }
    }
    return true;
  }

  function endClassicJumpscare() {
    const j = _classicJumpscare;
    if (!j) return;
    if (camera && typeof j.startFov === 'number' && typeof camera.fov === 'number' && typeof camera.updateProjectionMatrix === 'function') {
      if (Math.abs(camera.fov - j.startFov) > 0.05) {
        camera.fov = j.startFov;
        camera.updateProjectionMatrix();
      }
    }
    if (j.cause === 'fastone' && fastone) {
      fastone.reset && fastone.reset();
    } else if (j.cause === 'sneaky' && sneaky && sneaky.root) {
      sneaky.root.rotation.z = 0;
      sneaky.root.visible = false;
    } else if (j.cause === 'moth' && j.target && j.target.m) {
      const m = j.target.m;
      m.g.visible = false;
      m.active = j.target.wasActive;
      m.head.rotation.z = 0;
    } else if (j.cause === 'exposure') {
      const exEl = $('exposure');
      if (exEl) exEl.style.opacity = '0';
    }
    _classicJumpscare = null;
  }

  function canGoDowned(cause) {
    if (!Net || !Net.isCoop || !Net.isCoop()) return false;
    if (LO.activeRunMods && LO.activeRunMods.hardcore) return false;
    if (cause === 'admin') return false;
    const standingOther = Net.getStandingConnectedPlayers
      ? Net.getStandingConnectedPlayers().filter(p => p.id !== Net.localId)
      : [];
    return standingOther.length > 0;
  }

  function enterDownedState(cause) {
    if (!player || player.downed || player.alive === false) return;
    if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
    player.onLadder = null;
    player.onZipline = null;
    player.downed = true;
    player.clearHandViewmodel && player.clearHandViewmodel();
    player.bleedout = 35;
    player.downedCause = cause || 'siren';
    player.health = 0;
    player.flashOn = false;
    if (player.flash) player.flash.intensity = 0;
    player.cameraUp = false;
    player.mapOpen = false;
    player.rootPinTimer = 0;
    player.reviveProgress = 0;
    show('map-overlay', false);
    document.body.classList.remove('map-open');
    A.setFlashlightBuzz && A.setFlashlightBuzz(false);
    A.setTenant && A.setTenant(0);
    A.hurt && A.hurt(true);
    const d = $('damage');
    if (d) {
      d.style.transition = 'none'; d.style.opacity = 0.95;
      setTimeout(() => { d.style.transition = 'opacity 0.9s'; d.style.opacity = 0; }, 90);
    }
    const me = Net.getPlayer ? Net.getPlayer(Net.localId) : null;
    if (me) { me.downed = true; me.bleedout = 35; me.health = 0; }
    if (Net.isClient && Net.isClient()) {
      Net.sendToHost({ type: 'player_downed', cause: player.downedCause, bleedout: 35 });
    } else if (Net.isHost && Net.isHost()) {
      Net.broadcast({ type: 'player_downed', id: 'host', cause: player.downedCause, bleedout: 35 });
      checkMatchOver();
    }
    updateCoopTeamHUD();
    showHint('DOWNED! Crawl to cover — a teammate must hold [E] to revive you (35s).', 4200);
  }

  function finalizeDeath(cause, isSirenCatch) {
    if (isSirenCatch) {
      unlockEntityDossier('siren');
      clearGlitch();
      clearBerserkChroma();
      clearFlashStrobe();
      clearFallFx();
      setAdminBlind(false);
      if (sneaky && sneaky.attacking) sneaky.vanish(player, false);
      if (fastone && (!Net || !Net.isCoop())) fastone.reset();
      if (state === 'play' && !siren.catchDisabled && (!Net || !Net.isCoop())) A.silenceWorld(true);
      if (state !== 'play' || siren.catchDisabled) return;
      recordReplayFrame(true);
      saveReplayToStorage('siren');
      dieCause = 'siren';
      state = 'dying';
      coopMenuOpen = false;
      closeChat(false);
      dieT = 0;
      player.alive = false;
      player.downed = false;
      player.clearHandViewmodel && player.clearHandViewmodel();
      player.bleedout = 0;
      player.onZipline = null;
      player.evacAdrenaline = false;
      player.evacSpeedBoost = false;
      player.adrenaline = 0;
      player.maxStamina = 100;
      if (player.stamina > 100) player.stamina = 100;
      player.enabled = false;
      player.flashOn = false;
      player.mapOpen = false;
      player.reviveProgress = 0;
      if ($('downed-banner')) $('downed-banner').hidden = true;
      if ($('revive-bar-wrap')) $('revive-bar-wrap').hidden = true;
      show('map-overlay', false);
      document.body.classList.remove('map-open');
      markLocalDeadInCoop('siren');
      A.stopVoices();
      A.setBreathing && A.setBreathing(0);
      A.setTrailhoundSniff && A.setTrailhoundSniff(false);
      A.setMimicPull && A.setMimicPull(false);
      resetStormState();
      if (document.pointerLockElement) document.exitPointerLock();
      if (!Net || !Net.isCoop()) {
        siren.scripted = true;
        siren.forceLean = 0.95;
        siren.glowOverride = 1;
        siren.speedNow = 0;
        siren.yaw = Math.atan2(player.pos.x - siren.pos.x, player.pos.z - siren.pos.z);
        startClassicJumpscare('siren');
      }
      startDeathSound();
      A.playJumpscareSting && A.playJumpscareSting('siren');
      A.playMusic(null, 0.5);
      return;
    }

    if (cause === 'tenant') _invState.tenantThreat = false;
    if (cause === 'silent') _invState.silentWarned = false;
    if (cause === 'fastone') _invState.fastoneActive = false;
    if (cause === 'exposure') _invState.exposureWarn = false;
    unlockEntityDossier(cause);
    clearGlitch();
    clearBerserkChroma();
    clearFlashStrobe();
    clearFallFx();
    setAdminBlind(false);
    if (gateRadioActive) { gateRadioActive = false; A.stopGateRadio && A.stopGateRadio(true); }
    if (state === 'play' && (!Net || !Net.isCoop())) A.silenceWorld(true);
    if (sneaky && cause !== 'sneaky' && sneaky.attacking) sneaky.vanish(player, false);
    if (fastone && (!Net || !Net.isCoop())) { fastone.clearHighlight(); if (cause !== 'fastone') fastone.reset(); }
    else if (fastone) fastone.clearHighlight();
    if (state !== 'play') return;
    recordReplayFrame(true);
    saveReplayToStorage(cause);
    const runSecAtDeath = _runStartMs > 0 ? Math.round((Date.now() - _runStartMs) / 1000) : Math.round(gameTime || 0);
    _lastDeathCtx = {
      cause: String(cause || 'siren'),
      timeSec: runSecAtDeath,
      bat: player ? Math.round(player.battery || 0) : 0,
      evidence: evidenceCount || 0,
      evNeed: EVIDENCE_NEEDED || 5,
      indoor: !!(player && player.indoor),
      nvg: !!(player && player.nvgOn),
      rain: storm.rain >= 0.35,
      noise: player ? Math.round(player.noiseRadius || 0) : 0,
    };
    if (LO.Settings && LO.Settings.recordRunResult && !_runStatsRecorded) {
      _runStatsRecorded = true;
      LO.Settings.recordRunResult({
        outcome: 'dead',
        stormSurvived: !!_runStormSurvived,
        cause: String(cause || 'siren'),
        difficulty: (LO.activeRunMods && LO.activeRunMods.difficulty) || 'normal',
        modifiers: LO.activeRunMods || {},
        durationSec: runSecAtDeath,
        damageTaken: player ? (player.runDamageTaken || 0) : 0,
        itemsUsed: player ? (player.runItemsUsed || 0) : 0,
        batteryDepleted: !!(player && player.runBatteryDepleted),
        version: V().id,
      });
    }
    dieCause = cause;
    state = 'dying';
    coopMenuOpen = false;
    closeChat(false);
    dieT = 0;
    player.alive = false;
    player.downed = false;
    player.clearHandViewmodel && player.clearHandViewmodel();
    player.bleedout = 0;
    player.onZipline = null;
    player.evacAdrenaline = false;
    player.evacSpeedBoost = false;
    player.adrenaline = 0;
    player.maxStamina = 100;
    if (player.stamina > 100) player.stamina = 100;
    player.enabled = false;
    player.flashOn = false;
    player.mapOpen = false;
    player.reviveProgress = 0;
    if ($('downed-banner')) $('downed-banner').hidden = true;
    if ($('revive-bar-wrap')) $('revive-bar-wrap').hidden = true;
    show('map-overlay', false);
    document.body.classList.remove('map-open');
    markLocalDeadInCoop(cause);
    A.stopVoices();
    A.setBreathing && A.setBreathing(0);
    A.setTrailhoundSniff && A.setTrailhoundSniff(false);
    A.setMimicPull && A.setMimicPull(false);
    A.setTenant(0);
    resetStormState();
    if (document.pointerLockElement) document.exitPointerLock();
    A.playMusic(null, 0.5);
    startDeathSound();
    A.playJumpscareSting && A.playJumpscareSting(cause);
    const handledV285 = !!(entitiesV285 && entitiesV285.triggerJumpscare && entitiesV285.triggerJumpscare(cause, camera, player));
    if (!handledV285 && (!Net || !Net.isCoop())) {
      startClassicJumpscare(cause);
    }
    A.setMothFlutter(0);
  }

  function dieBy(cause) {
    if (state === 'play' && canGoDowned(cause) && player && !player.downed) {
      enterDownedState(cause);
      return;
    }
    finalizeDeath(cause, false);
  }
  function onCaught() {
    if (state === 'play' && !siren.catchDisabled && canGoDowned('siren') && player && !player.downed) {
      enterDownedState('siren');
      return;
    }
    finalizeDeath('siren', true);
  }
  const _dieMat = new THREE.Matrix4(), _dieQuat = new THREE.Quaternion(), _dieUp = new THREE.Vector3(0, 1, 0);
  function updateDying(dt) {
    dieT = deathClock(dt);
    const P = deathP || LO.TVFX.profile(S.fastDeath);
    LO.TVFX.dying(dieT, dieCause, P);    // red flood + the creature, red static, grey static
    if (dieCause !== 'siren' || (Net && Net.isCoop())) {
      if (entitiesV285 && entitiesV285._jumpscare && entitiesV285.updateJumpscare) {
        entitiesV285.updateJumpscare(dt, camera, player);
        if (dieT > P.end && state === 'dying') finishDeath();
        return;
      }
      if ((!Net || !Net.isCoop()) && _classicJumpscare && updateClassicJumpscare(dt)) {
        if (dieT > P.end && state === 'dying') finishDeath();
        return;
      }
      // collapse to the ground (in co-op, Siren Head stays live for surviving teammates; hazards & Root-Snare fall cleanly)
      const k = Math.min(1, dieT / 1.4);
      camera.position.y = Math.max(0.25, camera.position.y - dt * 1.4);
      camera.rotation.z = k * 1.2;
      camera.rotation.x = player.pitch * (1 - k) + 0.2 * k;
      if (dieT > P.end) finishDeath();
      return;
    }
    siren.neckDip = Math.min(1, dieT) * -0.5;
    siren.update(dt, null, dieT);
    const hp = siren.headWorldPos();
    const cam = camera;
    const lunge = 1 - Math.pow(1 - Math.min(1, dieT / 0.22), 3);
    cam.position.set(player.pos.x + (Math.random() - 0.5) * 0.2, 1.45 + Math.min(1, dieT) * 0.68, player.pos.z + (Math.random() - 0.5) * 0.2);
    _dieMat.lookAt(cam.position, hp, _dieUp);
    _dieQuat.setFromRotationMatrix(_dieMat);
    cam.quaternion.slerp(_dieQuat, Math.min(1, dt * 8));
    if (_classicJumpscare && _classicJumpscare.cause === 'siren' && typeof cam.fov === 'number' && typeof cam.updateProjectionMatrix === 'function') {
      const wantFov = Math.max(48, _classicJumpscare.startFov - lunge * 16);
      if (Math.abs(cam.fov - wantFov) > 0.1) {
        cam.fov = wantFov;
        cam.updateProjectionMatrix();
      }
    }
    if (dieT > P.end && state === 'dying') finishDeath();
  }
  function enterSpectate(targetId) {
    state = 'spectate';
    remotePlayers.forEach(rp => { rp.firstPersonHidden = false; });
    spectateId = targetId;
    spectateFreePos = null;
    LO.TVFX.clear();
    hideAllScreens();
    show('hud');
    document.body.classList.add('spectating');
    const sb = $('spectate-bar');
    if (sb) sb.classList.add('show');
    A.silenceWorld(false);
    A.setSilentOne(0); A.setExposure(0); A.setMothFlutter(0); A.setTenant(0);
    A.setFlashlightBuzz(false); A.setBreathing && A.setBreathing(0);
    A.setStillness(false); document.body.classList.remove('still');
    $('silent-one').style.opacity = 0;
    $('damage').style.opacity = 0;
    $('fade').style.transition = 'none'; $('fade').style.opacity = 0;
    updateSpectateLabel();
    updateCoopTeamHUD();
    updateMatchIdWatermark();
  }

  function updateSpectateLabel() {
    const el = $('spec-target');
    if (!el) return;
    if (spectateFreePos) {
      const tgtLabel = String(spectateFreePos.targetName || 'PLAYER').toUpperCase();
      const nextFreeTxt = `CAMERA WARPED TO ${tgtLabel} · PRESS [A/D] OR [V] TO FOLLOW`;
      if (nextFreeTxt !== lastSpecLabelText) {
        lastSpecLabelText = nextFreeTxt;
        el.textContent = nextFreeTxt;
      }
      return;
    }
    const mate = spectateId && Net ? Net.getPlayer(spectateId) : null;
    const rp = spectateId ? remotePlayers.get(spectateId) : null;
    const hpTxt = rp ? ` (${Math.max(0, Math.round(rp.health))} HP)` : '';
    const prefix = (Net && Net.localHiddenAdmin) ? 'ADMIN SPECTATING (HIDDEN): ' : 'SPECTATING: ';
    const nextTxt = mate ? `${prefix}${mate.name.toUpperCase()}${hpTxt}` : 'SPECTATING TEAMMATE';
    if (nextTxt !== lastSpecLabelText) {
      lastSpecLabelText = nextTxt;
      el.textContent = nextTxt;
    }
  }

  function cycleSpectate(dir) {
    if (state !== 'spectate' || !Net) return;
    spectateFreePos = null;
    // Prefer standing teammates, falling back to any living teammate.
    const livingAll = Net.getLivingConnectedPlayers
      ? Net.getLivingConnectedPlayers().filter(p => p.id !== Net.localId)
      : Net.players.filter(p => p.alive !== false && !p.left && !p.hiddenAdmin && p.id !== Net.localId);
    const standing = livingAll.filter(p => !p.downed);
    const alive = standing.length ? standing : livingAll;
    if (!alive.length) {
      if (Net.isHost && Net.isHost()) checkMatchOver();
      return;
    }
    const curIdx = alive.findIndex(p => p.id === spectateId);
    const nextIdx = curIdx < 0
      ? (dir < 0 ? alive.length - 1 : 0)
      : (curIdx + (dir || 1) + alive.length) % alive.length;
    if (spectateId && remotePlayers.has(spectateId)) remotePlayers.get(spectateId).firstPersonHidden = false;
    spectateId = alive[nextIdx].id;
    lastSpecLabelText = '';
    updateSpectateLabel();
  }

  function syncDeathRetryUI() {
    const isHardcore = !!(LO.activeRunMods && LO.activeRunMods.hardcore);
    const retryBtn = document.querySelector('#death button[data-action="retry"]');
    if (retryBtn) {
      retryBtn.style.display = ((Net && Net.isClient()) || isHardcore) ? 'none' : '';
    }
    const hcNote = $('death-hardcore-note');
    if (hcNote) hcNote.hidden = !isHardcore;
  }

  function showTeamWipeDeath() {
    coopTeamWiped = true;
    state = 'dead';
    updateMatchIdWatermark();
    if (Net && Net.isHost && Net.isHost() && Net.pushRoomHeartbeat) Net.pushRoomHeartbeat();
    deathShown = false;
    spectateId = null;
    spectateFreePos = null;
    document.body.classList.remove('spectating');
    const sb = $('spectate-bar'); if (sb) sb.classList.remove('show');
    if ($('downed-banner')) $('downed-banner').hidden = true;
    if ($('revive-bar-wrap')) $('revive-bar-wrap').hidden = true;
    A.silenceWorld(true);
    A.setSilentOne(0); A.setExposure(0); A.setMothFlutter(0); A.setTenant(0);
    A.setBreathing && A.setBreathing(0);
    A.setProximityAmbient && A.setProximityAmbient(0);
    A.updateBirdsong && A.updateBirdsong(0, null, true, 110, false);
    A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.15);
    A.setEnvHum && A.setEnvHum(0);
    A.setStillness(false); document.body.classList.remove('still');
    $('silent-one').style.opacity = 0;
    syncDeathRetryUI();
    syncDeathReplayButton();
    const deathEl = $('death');
    if (!V().deathRoom) {
      LO.TVFX.clear();
      hideAllScreens();
      deathEl.classList.add('legacy');
      const D = DEATHS[dieCause] || DEATHS.siren;
      $('death-title').textContent = D.title;
      $('death-tip').textContent = D.tips[(Math.random() * D.tips.length) | 0] || '';
      renderDeathRecap();
      show('death');
      syncDeathReplayButton();
      $('damage').style.opacity = 0;
      $('fade').style.transition = 'none'; $('fade').style.opacity = 0;
      A.playMusic('title', 1.5);
      A.stopRinging();
      return;
    }
    deathEl.classList.remove('legacy');
    LO.TVFX.off(() => {
      hideAllScreens();
      show('death');
      syncDeathReplayButton();
      $('damage').style.opacity = 0;
      deathRoom.show(dieCause);
      deathShown = true;
      syncDeathArchiveHint();
      A.playMusic(null, 0.3);
      A.stopRinging();
      if (!Net || !Net.isCoop()) {
        const kickToTitle = () => {
          if (state !== 'dead') return;
          ui.fadeOut(0.25);
          setTimeout(goTitle, 300);
        };
        clearTimeout(deathTimer);
        if (!A.playDeathMusic(kickToTitle)) deathTimer = setTimeout(kickToTitle, 58000);
      } else {
        A.playDeathMusic(() => {});
      }
      $('fade').style.transition = 'none'; $('fade').style.opacity = 0;
    }, null, (() => { const P = deathP || LO.TVFX.profile(S.fastDeath); const now = A.deathElapsed(); return now === null ? P.roomAt - P.end - 0.16 : P.roomAt - now - 0.16; })());
  }

  function finishDeath() {
    {
      if (state !== 'dying') return;
      if (entitiesV285 && entitiesV285.endJumpscare) entitiesV285.endJumpscare(camera);
      endClassicJumpscare();
      if (Net && Net.isCoop()) {
        if (Net.isHost()) checkMatchOver();
        if (coopTeamWiped) {
          showTeamWipeDeath();
          return;
        }
        const aliveMates = Net.getLivingConnectedPlayers
          ? Net.getLivingConnectedPlayers().filter(p => p.id !== Net.localId)
          : Net.players.filter(p => p.alive !== false && !p.left && !p.hiddenAdmin && p.id !== Net.localId);
        if (aliveMates.length > 0 && !coopTeamWiped) {
          enterSpectate(aliveMates[0].id);
          return;
        }
        if (Net.isHost() && !coopTeamWiped) {
          coopTeamWiped = true;
          Net.broadcast({ type: 'team_wipe' });
        }
        showTeamWipeDeath();
        return;
      }
      syncDeathRetryUI();
      state = 'dead';
      syncDeathReplayButton();
      deathShown = false;
      A.setSilentOne(0); A.setExposure(0); A.setMothFlutter(0); A.setTenant(0);
      A.setBreathing && A.setBreathing(0);
      A.setProximityAmbient && A.setProximityAmbient(0);
      A.updateBirdsong && A.updateBirdsong(0, null, true, 110, false);
      A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.15);
      A.setEnvHum && A.setEnvHum(0);
      A.setStillness(false); document.body.classList.remove('still');
      $('silent-one').style.opacity = 0;
      const deathEl = $('death');
      if (!V().deathRoom) {
        LO.TVFX.clear();
        hideAllScreens();
        deathEl.classList.add('legacy');
        const D = DEATHS[dieCause] || DEATHS.siren;
        $('death-title').textContent = D.title;
        $('death-tip').textContent = D.tips[(Math.random() * D.tips.length) | 0] || '';
        renderDeathRecap();
        show('death');
        syncDeathReplayButton();
        $('damage').style.opacity = 0;
        $('fade').style.transition = 'none'; $('fade').style.opacity = 0;
        A.playMusic('title', 1.5);
        A.stopRinging();
        return;
      }
      deathEl.classList.remove('legacy');
      // the picture switches off like an old TV, then flicks back on in the death room
      LO.TVFX.off(() => {
        hideAllScreens();
        show('death');
        syncDeathReplayButton();
        $('damage').style.opacity = 0;
        deathRoom.show(dieCause);
        deathShown = true;
        syncDeathArchiveHint();
        A.playMusic(null, 0.3);
        A.stopRinging();
        const kickToTitle = () => {
          if (state !== 'dead') return;
          ui.fadeOut(0.25);
          setTimeout(goTitle, 300);
        };
        clearTimeout(deathTimer);
        if (!A.playDeathMusic(kickToTitle)) deathTimer = setTimeout(kickToTitle, 58000);
        $('fade').style.transition = 'none'; $('fade').style.opacity = 0;
      }, null, (() => { const P = deathP || LO.TVFX.profile(S.fastDeath); const now = A.deathElapsed(); return now === null ? P.roomAt - P.end - 0.16 : P.roomAt - now - 0.16; })());
    }
  }

  // ---------- wind & dynamic storms ----------
  const WIND_STOP = 15;
  let windStrength = 1, gustT = 0;
  let adminWindOverride = 'normal'; // 'normal' | 'still' | 'gale'
  const _stormFogBase = new THREE.Color(0x010102);
  const _stormFogRain = new THREE.Color(0x070b13);
  const _stormFogFlash = new THREE.Color(0x1f2f4a);
  const _stormBgBase = new THREE.Color(0x05070a);
  const _stormBgFlash = new THREE.Color(0x223452);
  LO.storm = { intensity: 0, muffle: 1 };
  const storm = {
    phase: 'calm',
    timer: 42,
    rain: 0,
    targetRain: 0,
    peakRain: 0.85,
    flash: 0,
    boltX: -0.45,
    boltZ: 0.85,
    nextBoltCd: 0,
    preStrikeDone: false,
    thunderQueue: [],
  };

  function resetStormState(calmDelay) {
    storm.phase = 'calm';
    storm.timer = calmDelay !== undefined ? calmDelay : (38 + Math.random() * 18);
    storm.rain = 0;
    storm.targetRain = 0;
    storm.peakRain = 0.85;
    storm.flash = 0;
    storm.nextBoltCd = 0;
    storm.preStrikeDone = false;
    storm.thunderQueue.length = 0;
    LO.storm.intensity = 0;
    LO.storm.muffle = 1;
    if (scene) {
      if (scene.fog) {
        scene.fog.color.copy(_stormFogBase);
        if (state !== 'ending') scene.fog.density = getBaseFogDensity();
      }
      if (scene.background && scene.background.isColor) {
        scene.background.copy(_stormBgBase);
      }
    }
    if (world && world.updateStorm) world.updateStorm(0, camera ? camera.position : null, 0, 0);
    if (A.setRain) A.setRain(0, false, 0.12);
  }

  function triggerStormLightning(str, bx, bz, thDelay, fromNet) {
    const s = Math.max(0.55, Math.min(1.25, str || 0.9));
    const ax = typeof bx === 'number' ? bx : -0.45;
    const az = typeof bz === 'number' ? bz : 0.85;
    const td = Math.max(0.25, Math.min(2.2, thDelay !== undefined ? thDelay : (0.45 + (1.25 - s) * 1.45)));
    storm.boltX = ax;
    storm.boltZ = az;
    storm.flash = Math.max(storm.flash, 0.72 + s * 0.44);
    if (world && world.spawnLightningBolt && camera) {
      world.spawnLightningBolt(camera.position, ax, az, s);
    }
    storm.thunderQueue.push({ t: td, str: s, bx: ax, bz: az });
    if (!fromNet && Net && Net.isHost && Net.isHost() && Net.broadcast) {
      Net.broadcast({
        type: 'storm_bolt',
        str: Math.round(s * 100) / 100,
        bx: Math.round(ax * 1000) / 1000,
        bz: Math.round(az * 1000) / 1000,
        thDelay: Math.round(td * 100) / 100,
      });
    }
  }

  function updateStormState(dt, passiveSpectate) {
    const isClient = !!(Net && Net.isClient && Net.isClient());
    if (isClient || passiveSpectate) {
      const snapRain = (lastWorldSnap && typeof lastWorldSnap.stormRain === 'number') ? lastWorldSnap.stormRain : storm.targetRain;
      storm.targetRain = Math.max(0, Math.min(1, snapRain || 0));
      storm.rain += (storm.targetRain - storm.rain) * Math.min(1, dt * 1.6);
    } else {
      storm.timer -= dt;
      if (storm.phase === 'calm') {
        storm.targetRain = 0;
        if (storm.timer <= 0 && !endingQueued) {
          storm.phase = 'in';
          storm.timer = 13 + Math.random() * 5;
          storm.peakRain = 0.76 + Math.random() * 0.24;
          storm.preStrikeDone = false;
          storm.nextBoltCd = 3 + Math.random() * 3.5;
        }
      } else if (storm.phase === 'in') {
        storm.targetRain = storm.peakRain;
        if (!storm.preStrikeDone && storm.rain > 0.36) {
          storm.preStrikeDone = true;
          const ang = Math.random() * Math.PI * 2;
          triggerStormLightning(0.68 + Math.random() * 0.25, Math.cos(ang), Math.sin(ang), 0.9 + Math.random() * 0.8, false);
        }
        if (endingQueued) {
          storm.phase = 'out';
          storm.timer = 10;
        } else if (storm.timer <= 0) {
          storm.phase = 'peak';
          storm.timer = 32 + Math.random() * 18;
          storm.nextBoltCd = 1.5 + Math.random() * 3.5;
        }
      } else if (storm.phase === 'peak') {
        storm.targetRain = storm.peakRain * (0.88 + 0.12 * Math.sin(gameTime * 0.65));
        storm.nextBoltCd -= dt;
        if (storm.nextBoltCd <= 0) {
          storm.nextBoltCd = 4.2 + Math.random() * 6.5;
          const ang = Math.random() * Math.PI * 2;
          const str = 0.72 + Math.random() * 0.48;
          const thDelay = 0.35 + (1.2 - str) * 1.35 + Math.random() * 0.4;
          triggerStormLightning(str, Math.cos(ang), Math.sin(ang), thDelay, false);
        }
        if (storm.timer <= 0 || endingQueued) {
          storm.phase = 'out';
          storm.timer = 14 + Math.random() * 4;
        }
      } else {
        storm.targetRain = 0;
        if (storm.timer <= 0 && storm.rain < 0.025) {
          storm.phase = 'calm';
          storm.timer = 75 + Math.random() * 45;
        }
      }
      const rate = (storm.phase === 'in' || storm.phase === 'out') ? 0.26 : 0.45;
      storm.rain += (storm.targetRain - storm.rain) * Math.min(1, dt * rate);
      if (storm.rain < 0.002 && storm.targetRain === 0) storm.rain = 0;
    }

    storm.flash = Math.max(storm.flash - dt * 3.15, 0);
    const evFrac = EVIDENCE_NEEDED > 0 ? Math.max(0, Math.min(1, evidenceCount / EVIDENCE_NEEDED)) : 0;
    const isIndoor = passiveSpectate
      ? !!(world && world.isIndoor && camera && world.isIndoor(camera.position))
      : !!(player && player.indoor);

    // Track storm survival achievement & escalate storm pacing with evidence collected
    if (!isClient && !passiveSpectate && storm.rain >= 0.62) _runStormSurvived = true;
    if (!isClient && !passiveSpectate && storm.phase === 'calm' && evFrac >= 0.6 && storm.timer > 22) {
      storm.timer = 22;
    }

    // Subtle escalating eerie ambient cues as tension rises
    if (!passiveSpectate && state === 'play' && !A.still && adminWindOverride !== 'still' && A.playAmbientCue) {
      _ambientCueCd -= dt * (1 + evFrac * 0.9 + storm.rain * 0.5);
      if (_ambientCueCd <= 0) {
        _ambientCueCd = 18 + Math.random() * 20;
        const cueKinds = ['creak', 'groan', 'pulse'];
        const ck = isIndoor ? (Math.random() < 0.7 ? 'creak' : 'pulse') : cueKinds[(Math.random() * cueKinds.length) | 0];
        A.playAmbientCue(ck, 0.25 + evFrac * 0.45 + storm.rain * 0.2);
      }
    }

    // Contextual entity/survival warning polish
    if (!passiveSpectate && state === 'play' && player && player.alive !== false) {
      if ((player.battery || 0) < 10 && (player.battery || 0) > 0 && !_warnedLowBat && (player.flashOn || player.nvgOn)) {
        _warnedLowBat = true;
        showHint('LOW BATTERY (<10%) — Press [1] to load a spare before the lights die!', 3600);
      } else if ((player.battery || 0) >= 20) {
        _warnedLowBat = false;
      }
      if ((player.silentTime || 0) >= 22 && !player.noSilent && V().silentOne && !_warnedSilent) {
        _warnedSilent = true;
        showHint('DEAD CALM — Make a small sound or step before The Silent One finds you!', 3600);
      } else if ((player.silentTime || 0) < 10) {
        _warnedSilent = false;
      }
    }

    for (let i = storm.thunderQueue.length - 1; i >= 0; i--) {
      const q = storm.thunderQueue[i];
      q.t -= dt;
      if (q.t <= 0) {
        if (!A.still && adminWindOverride !== 'still' && A.playThunder) {
          A.playThunder(q.str, q.bx, q.bz, isIndoor);
        }
        storm.thunderQueue.splice(i, 1);
      }
    }

    const reducedFx = !!(S && S.reducedFlashShake);
    const visFlash = reducedFx ? storm.flash * 0.42 : storm.flash;
    LO.storm.intensity = storm.rain;
    LO.storm.muffle = 1 - 0.45 * storm.rain;

    // Brief lightning silhouette reveal on Siren Head (zero extra lights!)
    if (siren && siren.setLightningReveal) {
      siren.setLightningReveal(visFlash > 0.04 ? Math.min(1, visFlash * 0.95) : 0);
    }

    // Subtle storm HUD badge showing active noise masking
    const sBadge = hudEl('stormBadge', () => $('storm-hud-badge'));
    if (sBadge) {
      const showStorm = state === 'play' && storm.rain >= 0.32 && !A.still && adminWindOverride !== 'still';
      if (sBadge.hidden === showStorm) sBadge.hidden = !showStorm;
      if (showStorm) {
        const pct = Math.round((1 - LO.storm.muffle) * 100);
        const txt = isIndoor ? `STORM · INDOOR MUFFLED` : `RAIN · NOISE MASKED -${pct}%`;
        if (sBadge.textContent !== txt) sBadge.textContent = txt;
      }
    }

    if (scene && scene.fog && state !== 'ending') {
      const baseDens = getBaseFogDensity();
      const noFog = !!(LO.admin && LO.admin.noFog);
      const fullbright = !!(LO.admin && LO.admin.fullbright);
      const rainBoost = S.viewDistance === 'near' ? 0.017 : (S.viewDistance === 'far' ? 0.013 : 0.0155);
      const tensionDens = (noFog || fullbright) ? 0 : evFrac * 0.0022;
      const extraDens = (noFog || fullbright) ? 0 : (storm.rain * rainBoost + tensionDens);
      const flashClear = noFog ? 0 : Math.min(extraDens * 0.4 + 0.002, visFlash * 0.0032);
      scene.fog.density = Math.max(0.0001, (baseDens + extraDens - flashClear) * (_nvgHemiSaved ? 0.6 : 1));
      scene.fog.color.copy(_stormFogBase).lerp(_stormFogRain, storm.rain * 0.65);
      if (_nvgHemiSaved) {
        scene.fog.color.setHex(0x133b1d);
      }
      if (visFlash > 0.01 && !fullbright) {
        scene.fog.color.lerp(_stormFogFlash, Math.min(0.85, visFlash * 0.72));
      }
      if (scene.background && scene.background.isColor) {
        if (_nvgHemiSaved) scene.background.setHex(0x103318);
        else scene.background.copy(_stormBgBase);
        if (visFlash > 0.01 && !fullbright) {
          scene.background.lerp(_stormBgFlash, Math.min(0.85, visFlash * 0.65));
        }
      }
    }

    if (world && world.updateStorm && camera) {
      world.updateStorm(dt, camera.position, storm.rain, visFlash, storm.boltX, storm.boltZ);
    }
    if (A.setRain) {
      A.setRain(adminWindOverride === 'still' ? 0 : storm.rain, isIndoor, 0.35);
    }
  }

  function renderDeathRecap() {
    const el = $('death-recap');
    if (!el) return;
    const c = _lastDeathCtx;
    if (!c) { el.hidden = true; return; }
    el.hidden = false;
    const tags = [];
    if (c.indoor) tags.push('INDOORS');
    if (c.rain) tags.push('RAIN MASKED');
    if (c.nvg) tags.push('NVG ON');
    if (c.noise >= 30) tags.push('LOUD');
    else if (c.noise <= 5) tags.push('SILENT');
    el.innerHTML = [
      `<span><b>TIME</b> ${escHtml(formatRunTime(c.timeSec))}</span>`,
      `<span><b>EVIDENCE</b> ${c.evidence}/${c.evNeed}</span>`,
      `<span><b>BATTERY</b> ${c.bat}%</span>`,
      tags.length ? `<span><b>STATE</b> ${escHtml(tags.join(' · '))}</span>` : '',
    ].filter(Boolean).join('');
  }

  function updateWindState(dt) {
    const ver = V();
    if (!ver.wind && adminWindOverride === 'normal') {
      A.setWind(0, 0, 1.2);
      A.setForestWindRustle && A.setForestWindRustle(0, 0, 0, 0.2);
      A.setStillness(false);
      if (_hc.bodyStill !== false) { _hc.bodyStill = false; document.body.classList.remove('still'); }
      world.updateWind(dt, 0.35 + storm.rain * 0.45, camera.position, gameTime);
      return;
    }
    const still = adminWindOverride === 'still'
      ? true
      : (adminWindOverride === 'gale' ? false : !!(ver.windStillness && player.silentTime >= WIND_STOP));
    const target = still ? 0 : (adminWindOverride === 'gale' ? 1.85 : (1 + storm.rain * 0.52));
    // it stops quickly and eerily, and comes back gradually
    windStrength += (target - windStrength) * Math.min(1, dt * (still ? 2.5 : 0.9));
    if (windStrength < 0.01) windStrength = 0;
    gustT += dt;
    const rawGust = 0.45 + Math.sin(gustT * 0.31) * 0.3 + Math.sin(gustT * 0.83 + 1.7) * 0.25 + storm.rain * 0.18;
    const gust = adminWindOverride === 'gale' ? 1.0 : Math.max(0, Math.min(1, rawGust));
    A.setWind(still ? 0 : (adminWindOverride === 'gale' ? 0.38 : 0.26) * windStrength, gust, still ? 0.01 : 1.2);
    A.setForestWindRustle && A.setForestWindRustle(still ? 0 : windStrength, gust, world.forestProximity ? world.forestProximity(player.pos) : 0, still ? 0.01 : 0.75);
    // when the wind dies, everything else dies with it: sounds, voices, text
    A.setStillness(still);
    if (_hc.bodyStill !== still) { _hc.bodyStill = still; document.body.classList.toggle('still', still); }
    world.updateWind(dt, windStrength * (0.6 + gust * 0.6), camera.position, gameTime);
  }

  // ============================================================
  //  HUD
  // ============================================================
  const STATUS_TEXT = {
    calm: 'HE CAN\'T HEAR YOU', heard: 'HE HEARD SOMETHING', searching: 'HE\'S SEARCHING — STAY SILENT',
    angry: 'HE\'S ANGRY — GO SILENT!', hidden: 'HIDDEN — YOU MAKE NO SOUND',
    shielded: 'SIGNAL SHIELDED · B1',
  };
  let lastStatus = '', lastRootFilter = '', lastHideType = '';
  const _hud = {};
  const _hc = {
    hasMap: null, adminMap: null, mapOpen: null, noiseW: '', markLeft: '', stamW: '',
    stamTired: null, stamCrit: null, stamLow: null, batW: '', batLow: null,
    prompt: null, crossDisp: '', hpW: '', hpNum: '', hpLow: null, hpBeat: null,
    vfOpen: null, vfLocked: null, vfInfo: '', vfFilm: '', vfFlareVis: null, vfOp: '',
    subMode: '', fallOp: '', fallScale: '', fallDisp: 'none',
    hideView: null, hideRestless: null, hideText: '', tenantOp: '', tenantTf: '', tenantRed: '',
    expoOp: '', expoS: '', expoB: '', expoTwitch: null,
    soOp: '', soAttack: null, soK: '', soText: '',
    objStepsHtml: '', evListHtml: '',
    batCnt: -1, bndCnt: -1, flrCnt: -1, rckCnt: -1, batUrg: null, bndUrg: null,
    downVis: null, downClock: '', downW: '',
    revVis: null, revW: ''
  };
  let _mapDrawAccum = 0;
  const _flPos = new THREE.Vector3(), _flDir = new THREE.Vector3(), _flCamDir = new THREE.Vector3();
  const _flProj = new THREE.Vector3(), _flBounceHit = new THREE.Vector3();
  const _flRay = new THREE.Raycaster();
  const _flState = {
    int: 0, x: 0, y: 0, r: 255, g: 224, b: 178, s: 1,
    occT: 0, bounceT: 0, lampClear: false, moonClear: false,
    lastLamp: null, bounceValid: false, bounceDist: 99,
  };
  const _strobe = { active: false, justTriggered: false, elapsed: 0, peak: 0.92, hold: 0.025, fade: 0.155 };
  function triggerFlashStrobe(peak, hold, fade) {
    _strobe.active = true;
    _strobe.justTriggered = true;
    _strobe.elapsed = 0;
    const rawPeak = peak !== undefined ? peak : 0.92;
    _strobe.peak = S.reducedFlashShake ? rawPeak * 0.28 : rawPeak;
    _strobe.hold = hold !== undefined ? hold : 0.025;
    _strobe.fade = fade !== undefined ? fade : 0.155;
  }
  function clearFlashStrobe() {
    _strobe.active = false;
    _strobe.justTriggered = false;
    _strobe.elapsed = 0;
    const f = hudEl('flash', () => $('flash'));
    if (f) f.style.opacity = '0';
  }
  function updateFlashStrobe(dt) {
    if (!_strobe.active) return;
    const f = hudEl('flash', () => $('flash'));
    if (!f) { _strobe.active = false; return; }
    if (_strobe.justTriggered) {
      _strobe.justTriggered = false;
      f.style.opacity = _strobe.peak.toFixed(3);
      return;
    }
    _strobe.elapsed += dt;
    if (_strobe.elapsed <= _strobe.hold) {
      f.style.opacity = _strobe.peak.toFixed(3);
      return;
    }
    const u = Math.min(1, (_strobe.elapsed - _strobe.hold) / Math.max(0.01, _strobe.fade));
    if (u >= 1) {
      _strobe.active = false;
      f.style.opacity = '0';
      return;
    }
    const op = _strobe.peak * Math.pow(1 - u, 2.4);
    f.style.opacity = op.toFixed(3);
  }
  function resetFlareState() {
    _flState.int = 0; _flState.x = 0; _flState.y = 0; _flState.s = 1;
    _flState.occT = 0; _flState.bounceT = 0; _flState.lastLamp = null;
    _flState.lampClear = false; _flState.moonClear = false; _flState.bounceValid = false;
    const fl = hudEl('vfFlare', () => $('vf-flare'));
    if (fl) fl.style.opacity = '0';
  }
  function updateViewfinderFlare(dt, active) {
    const fl = hudEl('vfFlare', () => $('vf-flare'));
    if (!fl) return;
    if (!active) {
      if (_hc.vfFlareVis !== false) {
        _hc.vfFlareVis = false;
        _flState.int = 0;
        fl.style.opacity = '0';
      }
      return;
    }
    camera.getWorldDirection(_flCamDir);
    let bestInt = 0, bestX = 0, bestY = 0, bestR = 255, bestG = 224, bestB = 178, bestS = 1;

    // 1. Camera shutter flash burst
    const burst = player.burst ? player.burst.intensity : 0;
    if (burst > 0.15) {
      const bi = Math.min(1, burst / 10) * 0.94;
      bestInt = bi; bestX = 0; bestY = 0; bestR = 236; bestG = 245; bestB = 255; bestS = 1.45;
    }

    // 2. Flashlight bounce glare & lens scatter
    if (player.flashOn && !player.hidden && player.flash && player.flash.intensity > 0.05) {
      const fNorm = Math.min(1.15, player.flash.intensity / (LO.settings.lighting === 'simple' ? 3 : 8));
      // Subtle ambient lens scatter from handheld beam
      const baseInt = fNorm * 0.16;
      const gx = 0.18 + (player.swayX || 0) * 0.05;
      const gy = -0.14 + (player.swayY || 0) * 0.04;
      if (baseInt > bestInt) {
        bestInt = baseInt; bestX = gx; bestY = gy; bestR = 255; bestG = 236; bestB = 198; bestS = 0.72;
      }
      // Wall / prop specular bounce check (throttled ~20 Hz)
      _flState.bounceT -= dt;
      if (_flState.bounceT <= 0 && world) {
        _flState.bounceT = (S.quality === 'potato') ? 0.12 : 0.05;
        player.flash.getWorldPosition(_flPos);
        player.flashTarget.getWorldPosition(_flDir);
        _flDir.sub(_flPos).normalize();
        if (world.raycastFast) {
          const hitDist = world.raycastFast(_flPos.x, _flPos.y, _flPos.z, _flDir.x, _flDir.y, _flDir.z, 12.0, true);
          if (hitDist < 11.5) {
            _flState.bounceValid = true;
            _flState.bounceDist = hitDist;
            _flBounceHit.copy(_flPos).addScaledVector(_flDir, hitDist);
          } else {
            _flState.bounceValid = false;
          }
        } else if (world.occluders && world.occluders.length) {
          _flRay.set(_flPos, _flDir);
          _flRay.far = 12.0;
          const bx = _flPos.x + _flDir.x * 12.0, bz = _flPos.z + _flDir.z * 12.0;
          const occl = world.queryOccluders ? world.queryOccluders(_flPos.x, _flPos.z, bx, bz) : world.occluders;
          const hits = occl.length ? _flRay.intersectObjects(occl, false) : [];
          if (hits.length && hits[0].distance < 11.5) {
            _flState.bounceValid = true;
            _flState.bounceDist = hits[0].distance;
            _flBounceHit.copy(hits[0].point);
          } else {
            _flState.bounceValid = false;
          }
        }
      }
      if (_flState.bounceValid) {
        _flProj.copy(_flBounceHit).project(camera);
        if (_flProj.z < 1 && Math.abs(_flProj.x) <= 1.15 && Math.abs(_flProj.y) <= 1.15) {
          const prox = Math.pow(Math.max(0, 1 - _flState.bounceDist / 11.5), 1.35);
          const edge = Math.max(0.2, 1 - Math.hypot(_flProj.x, _flProj.y) * 0.45);
          const bInt = Math.min(0.86, prox * edge * fNorm * 0.85);
          if (bInt > bestInt) {
            bestInt = bInt; bestX = _flProj.x; bestY = _flProj.y;
            bestR = 255; bestG = 232; bestB = 186; bestS = 0.95 + prox * 0.55;
          }
        }
      }
    } else {
      _flState.bounceValid = false;
    }

    // 3. External light sources: lit/flickering streetlamps & moonlight
    _flState.occT -= dt;
    const doOcc = _flState.occT <= 0;
    if (doOcc) _flState.occT = 0.06;

    if (world && world.flickers && world.flickers.length) {
      let cand = null, candScore = 0, candNx = 0, candNy = 0, candDist = 999;
      for (let i = 0; i < world.flickers.length; i++) {
        const f = world.flickers[i];
        const fInt = f.light ? f.light.intensity : (f.intensity || 0);
        const fPos = f.wp || (f.light && f.light.position);
        if (!f.on || !fPos || fInt <= 0.08) continue;
        _flPos.copy(fPos).sub(camera.position);
        const dist = _flPos.length();
        if (dist < 0.8 || dist > 68) continue;
        _flDir.copy(_flPos).divideScalar(dist);
        const dot = _flDir.dot(_flCamDir);
        if (dot <= 0.35) continue;
        _flProj.copy(fPos).project(camera);
        if (_flProj.z >= 1 || Math.abs(_flProj.x) > 1.2 || Math.abs(_flProj.y) > 1.2) continue;
        const centerW = Math.max(0, 1 - Math.hypot(_flProj.x, _flProj.y) * 0.55);
        const distW = Math.pow(1 - dist / 68, 1.15);
        const lInt = Math.min(1, fInt / 1.4);
        const sc = distW * (0.35 + centerW * 0.65) * lInt;
        if (sc > candScore) {
          candScore = sc; cand = f; candNx = _flProj.x; candNy = _flProj.y; candDist = dist;
        }
      }
      if (cand) {
        if (cand !== _flState.lastLamp || doOcc) {
          _flState.lastLamp = cand;
          const lp = cand.wp || cand.light.position;
          if (world.segmentHitsTree && world.segmentHitsTree(camera.position.x, camera.position.z, lp.x, lp.z)) {
            _flState.lampClear = false;
          } else {
            _flPos.copy(lp).sub(camera.position).normalize();
            const lim = Math.max(0.5, candDist - 1.4);
            if (world.raycastFast) {
              _flState.lampClear = world.raycastFast(camera.position.x, camera.position.y, camera.position.z, _flPos.x, _flPos.y, _flPos.z, lim, true) >= lim;
            } else {
              _flRay.set(camera.position, _flPos);
              _flRay.far = lim;
              const occl = world.queryOccluders
                ? world.queryOccluders(camera.position.x, camera.position.z, lp.x, lp.z)
                : world.occluders;
              const hits = (occl && occl.length) ? _flRay.intersectObjects(occl, false) : [];
              _flState.lampClear = hits.length === 0;
            }
          }
        }
        if (_flState.lampClear) {
          const lInt = Math.min(0.88, candScore * 0.92);
          if (lInt > bestInt) {
            bestInt = lInt; bestX = candNx; bestY = candNy;
            bestR = 255; bestG = 204; bestB = 132; bestS = 0.9 + candScore * 0.5;
          }
        }
      } else {
        _flState.lastLamp = null;
        _flState.lampClear = false;
      }
    }

    if (world && world.moon && world.moon.visible) {
      _flPos.copy(world.moon.position).sub(camera.position).normalize();
      const mDot = _flPos.dot(_flCamDir);
      if (mDot > 0.42) {
        _flProj.copy(world.moon.position).project(camera);
        if (_flProj.z < 1 && Math.abs(_flProj.x) <= 1.15 && Math.abs(_flProj.y) <= 1.15) {
          if (doOcc) {
            const mx = camera.position.x + _flPos.x * 160, mz = camera.position.z + _flPos.z * 160;
            if (world.segmentHitsTree && world.segmentHitsTree(camera.position.x, camera.position.z, mx, mz)) {
              _flState.moonClear = false;
            } else if (world.raycastFast) {
              _flState.moonClear = world.raycastFast(camera.position.x, camera.position.y, camera.position.z, _flPos.x, _flPos.y, _flPos.z, 160, true) >= 160;
            } else {
              _flRay.set(camera.position, _flPos);
              _flRay.far = 160;
              const occl = world.queryOccluders
                ? world.queryOccluders(camera.position.x, camera.position.z, mx, mz)
                : world.occluders;
              const hits = (occl && occl.length) ? _flRay.intersectObjects(occl, false) : [];
              _flState.moonClear = hits.length === 0;
            }
          }
          if (_flState.moonClear) {
            const cW = Math.max(0, 1 - Math.hypot(_flProj.x, _flProj.y) * 0.5);
            const mInt = 0.24 + cW * 0.34;
            if (mInt > bestInt) {
              bestInt = mInt; bestX = _flProj.x; bestY = _flProj.y;
              bestR = 194; bestG = 216; bestB = 255; bestS = 0.95 + cW * 0.35;
            }
          }
        }
      }
    }

    const rate = bestInt > _flState.int ? 22 : 12;
    const k = Math.min(1, (dt || 0.016) * rate);
    _flState.int += (bestInt - _flState.int) * k;
    const pk = Math.min(1, (dt || 0.016) * 18);
    _flState.x += (bestX - _flState.x) * pk;
    _flState.y += (bestY - _flState.y) * pk;
    _flState.r += (bestR - _flState.r) * pk;
    _flState.g += (bestG - _flState.g) * pk;
    _flState.b += (bestB - _flState.b) * pk;
    _flState.s += (bestS - _flState.s) * pk;

    if (_flState.int < 0.015) {
      if (_hc.vfFlareVis !== false) { _hc.vfFlareVis = false; fl.style.opacity = '0'; }
      return;
    }
    _hc.vfFlareVis = true;
    const hw = window.innerWidth * 0.5, hh = window.innerHeight * 0.5;
    const px = _flState.x * hw;
    const py = -_flState.y * hh;
    fl.style.opacity = Math.min(0.95, _flState.int).toFixed(3);
    fl.style.setProperty('--fx', px.toFixed(1) + 'px');
    fl.style.setProperty('--fy', py.toFixed(1) + 'px');
    fl.style.setProperty('--gx1', (-px * 0.42).toFixed(1) + 'px');
    fl.style.setProperty('--gy1', (-py * 0.42).toFixed(1) + 'px');
    fl.style.setProperty('--gx2', (-px * 0.88).toFixed(1) + 'px');
    fl.style.setProperty('--gy2', (-py * 0.88).toFixed(1) + 'px');
    fl.style.setProperty('--gx3', (px * 0.34).toFixed(1) + 'px');
    fl.style.setProperty('--gy3', (py * 0.34).toFixed(1) + 'px');
    fl.style.setProperty('--flare-rgb', `${Math.round(_flState.r)}, ${Math.round(_flState.g)}, ${Math.round(_flState.b)}`);
    fl.style.setProperty('--bloom-s', _flState.s.toFixed(2));
    fl.style.setProperty('--streak-s', (0.75 + _flState.int * 0.7).toFixed(2));
  }
  function triggerItemSlotAnim(slotEl, deltaEl, kind, deltaText) {
    if (!slotEl) return;
    if (slotEl._animTimer) { clearTimeout(slotEl._animTimer); slotEl._animTimer = null; }
    if (slotEl._animRaf) { cancelAnimationFrame(slotEl._animRaf); slotEl._animRaf = null; }
    slotEl.classList.remove('anim-pickup', 'anim-consume', 'anim-equip', 'anim-holster', 'anim-deny');
    if (deltaEl) deltaEl.textContent = deltaText || '';
    const cls = kind === 'pickup' ? 'anim-pickup' : 'anim-consume';
    slotEl._animRaf = requestAnimationFrame(() => {
      slotEl._animRaf = null;
      slotEl.classList.add(cls);
      slotEl._animTimer = setTimeout(() => {
        slotEl.classList.remove('anim-pickup', 'anim-consume');
        slotEl._animTimer = null;
      }, 740);
    });
  }
  function triggerItemSlotClass(slotEl, cls, ms) {
    if (!slotEl) return;
    if (slotEl._stateTimer) { clearTimeout(slotEl._stateTimer); slotEl._stateTimer = null; }
    if (slotEl._stateRaf) { cancelAnimationFrame(slotEl._stateRaf); slotEl._stateRaf = null; }
    slotEl.classList.remove('anim-equip', 'anim-holster', 'anim-deny', 'anim-consume');
    slotEl._stateRaf = requestAnimationFrame(() => {
      slotEl._stateRaf = null;
      slotEl.classList.add(cls);
      slotEl._stateTimer = setTimeout(() => {
        slotEl.classList.remove(cls);
        slotEl._stateTimer = null;
      }, ms || 420);
    });
  }
  function clearItemSlotAnims() {
    ['slot-bat', 'slot-bnd', 'slot-flr', 'slot-nvg', 'slot-trk', 'slot-adr', 'slot-rck'].forEach(id => {
      const el = $(id);
      if (!el) return;
      if (el._animTimer) { clearTimeout(el._animTimer); el._animTimer = null; }
      if (el._stateTimer) { clearTimeout(el._stateTimer); el._stateTimer = null; }
      if (el._animRaf) { cancelAnimationFrame(el._animRaf); el._animRaf = null; }
      if (el._stateRaf) { cancelAnimationFrame(el._stateRaf); el._stateRaf = null; }
      el.classList.remove('anim-pickup', 'anim-consume', 'anim-equip', 'anim-holster', 'anim-deny', 'equipped');
    });
    const eh = $('item-equip-hint');
    if (eh) eh.hidden = true;
  }
  function getNvgFlareGlowTex() {
    if (_nvgFlareTex) return _nvgFlareTex;
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    const g = cv.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    rg.addColorStop(0, 'rgba(215,255,220,1)');
    rg.addColorStop(0.22, 'rgba(80,255,120,0.88)');
    rg.addColorStop(0.55, 'rgba(22,190,65,0.34)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 128);
    _nvgFlareTex = new THREE.CanvasTexture(cv);
    return _nvgFlareTex;
  }
  function ensureNvgCrate(showInPlay, resetTaken) {
    if (!world || !scene || !world.playerCarPos) return null;
    if (!nvgCrateObj) {
      const c = world.playerCarPos;
      const cx = c.x + 2.35;
      const cz = c.z + 0.65;
      const grp = new THREE.Group();
      grp.position.set(cx, 0, cz);
      grp.rotation.y = -0.32;

      const crateMat = new THREE.MeshStandardMaterial({ color: 0x2f3c2d, roughness: 0.85, metalness: 0.15 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e241f, roughness: 0.65, metalness: 0.45 });
      const lensMat = new THREE.MeshBasicMaterial({ color: 0x56ff78 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.46, 0.58), crateMat);
      body.position.set(0, 0.23, 0);
      grp.add(body);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.09, 0.62), trimMat);
      lid.position.set(0, 0.49, 0);
      grp.add(lid);
      const strapGeo = new THREE.BoxGeometry(0.08, 0.52, 0.60);
      [-0.28, 0.28].forEach(sx => {
        const strap = new THREE.Mesh(strapGeo, trimMat);
        strap.position.set(sx, 0.27, 0);
        grp.add(strap);
      });
      // Green stencil indicator strip on top of crate
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 0.08), lensMat);
      strip.position.set(0, 0.545, 0.12);
      grp.add(strip);

      // Green signal flare resting next to the crate (emissive + sprite glow — NO PointLight)
      const flareStick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.042, 0.34, 8),
        new THREE.MeshStandardMaterial({ color: 0x236a35, roughness: 0.6, metalness: 0.1 })
      );
      flareStick.position.set(0.68, 0.09, 0.18);
      flareStick.rotation.set(0.18, 0.35, 1.24);
      grp.add(flareStick);

      const flareTip = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xaaffb4 })
      );
      flareTip.position.set(0.84, 0.15, 0.21);
      grp.add(flareTip);

      const flareGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getNvgFlareGlowTex(),
        color: 0x52ff72,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      flareGlow.position.set(0.84, 0.22, 0.21);
      flareGlow.scale.set(1.65, 1.65, 1);
      grp.add(flareGlow);

      scene.add(grp);
      nvgCrateObj = { group: grp, x: cx, y: 0, z: cz, taken: false, flareGlow, flareTip };
      world.nvgCrate = nvgCrateObj;
    }
    if (resetTaken) nvgCrateObj.taken = false;
    const unlocked = !!(LO.Settings && LO.Settings.isNvgUnlocked && LO.Settings.isNvgUnlocked());
    const eligible = !!(showInPlay && V().v292 && unlocked && !nvgCrateObj.taken && !(player && player.hasNvg));
    nvgCrateObj.group.visible = eligible;
    return nvgCrateObj;
  }
  function applyNvgLighting(on) {
    if (!world || !world.hemi) return;
    if (on) {
      if (!_nvgHemiSaved) {
        _nvgHemiSaved = {
          intensity: world.hemi.intensity,
          colorHex: world.hemi.color.getHex(),
          groundHex: world.hemi.groundColor.getHex(),
          moonIntensity: world.moonLight ? world.moonLight.intensity : null,
          moonColorHex: world.moonLight ? world.moonLight.color.getHex() : null,
          exposure: renderer ? renderer.toneMappingExposure : null,
        };
      }
      world.hemi.color.setHex(0xc8ffd4);
      world.hemi.groundColor.setHex(0x479e58);
      world.hemi.intensity = Math.max(_nvgHemiSaved.intensity, 2.35);
      if (world.moonLight) {
        world.moonLight.color.setHex(0xb8ffca);
        world.moonLight.intensity = Math.max(_nvgHemiSaved.moonIntensity || 0, 1.55);
      }
      if (renderer) {
        renderer.toneMappingExposure = Math.max(1.15 * S.brightness * 1.45, 1.6);
      }
      if (scene && scene.fog) {
        scene.fog.color.setHex(0x133b1d);
        scene.fog.density = Math.max(0.0001, getBaseFogDensity() * 0.6);
      }
      if (scene && scene.background && scene.background.isColor) {
        scene.background.setHex(0x103318);
      }
    } else {
      restoreNvgLighting();
    }
  }
  function restoreNvgLighting() {
    if (!world || !world.hemi || !_nvgHemiSaved) return;
    world.hemi.color.setHex(_nvgHemiSaved.colorHex);
    world.hemi.groundColor.setHex(_nvgHemiSaved.groundHex);
    world.hemi.intensity = _nvgHemiSaved.intensity;
    if (world.moonLight && _nvgHemiSaved.moonIntensity !== null) {
      world.moonLight.color.setHex(_nvgHemiSaved.moonColorHex);
      world.moonLight.intensity = _nvgHemiSaved.moonIntensity;
    }
    if (renderer && _nvgHemiSaved.exposure !== null) {
      renderer.toneMappingExposure = 1.15 * S.brightness;
    }
    _nvgHemiSaved = null;
    if (scene && scene.fog && state !== 'ending') {
      scene.fog.color.copy(_stormFogBase);
      scene.fog.density = getBaseFogDensity();
    }
    if (scene && scene.background && scene.background.isColor) {
      scene.background.copy(_stormBgBase);
    }
  }
  function hudEl(key, getter) { return _hud[key] || (_hud[key] = getter()); }
  function resetHudCache() {
    for (const k in _hc) _hc[k] = null;
    for (const k in _mc) _mc[k] = undefined;
    _hc.noiseW = _hc.markLeft = _hc.stamW = _hc.batW = _hc.crossDisp = _hc.hpW = _hc.hpNum = _hc.vfInfo = _hc.vfFilm = _hc.vfOp = _hc.subMode = _hc.fallOp = _hc.fallScale = '';
    _hc.hideText = _hc.tenantOp = _hc.tenantTf = _hc.tenantRed = _hc.expoOp = _hc.expoS = _hc.expoB = _hc.soOp = _hc.soK = _hc.soText = '';
    _hc.objStepsHtml = _hc.evListHtml = '';
    _hc.batCnt = _hc.bndCnt = _hc.flrCnt = _hc.rckCnt = -1;
    _hc.batUrg = _hc.bndUrg = _hc.downVis = _hc.revVis = null;
    _hc.nvgOn = null; _hc.nvgHas = null; _hc.nvgFlashTxt = ''; _hc.nvgBatTxt = ''; _hc.nvgSlotState = ''; _hc.nvgPulseVis = null;
    _hc.equippedItem = '';
    _hc.equipHintVis = null;
    _hc.equipHintTxt = '';
    _hc.trkState = ''; _hc.adrState = ''; _hc.diffBadge = ''; _hc.unrankedBadge = '';
    _hc.trackerHud = ''; _hc.trackerDeg = 9999; _hc.trackerTxt = ''; _hc.soundArcT = 0; _hc.soundArcVis = null;
    _nvgUnlockedCache = !!(LO.Settings && LO.Settings.isNvgUnlocked && LO.Settings.isNvgUnlocked());
    _hc.downClock = _hc.downW = _hc.revW = '';
    _hc.fallDisp = 'none';
    clearItemSlotAnims();
    _lastSlotOrderSig = '';
    applyItemSlotOrder();
    restoreNvgLighting();
    const nvgOv = $('nvg-overlay'); if (nvgOv) nvgOv.classList.remove('active', 'flash-pulse');
    document.body.classList.remove('nvg-on');
    const db = $('downed-banner'); if (db) db.hidden = true;
    const rb = $('revive-bar-wrap'); if (rb) rb.hidden = true;
    _mapDrawAccum = 0;
    lastStatus = ''; lastHideType = '';
    resetFlareState();
    clearFlashStrobe();
    clearFallFx();
    const hpBar = $('health-fill') && $('health-fill').parentNode;
    if (hpBar) {
      hpBar.classList.remove('low');
      if (hpBar.parentNode) hpBar.parentNode.classList.remove('health-crit');
    }
    const stamFill = $('stamina-fill');
    if (stamFill && stamFill.parentNode) {
      stamFill.parentNode.classList.remove('boosted');
      const row = stamFill.parentNode.parentNode;
      if (row) {
        row.classList.remove('stamina-boosted');
        const lbl = row.querySelector('label');
        if (lbl) lbl.textContent = 'STAMINA';
      }
    }
  }
  let _tenantStepCd = 0.35, _expoStepCd = 0.25, _silentStepCd = 0.3, _silentSide = 1;
  let _nvgUnlockedCache = false;
  const _hudThreatSiren = { label: 'SIREN HEAD', x: 0, z: 0, range: 95, color: '#ff4b3a' };
  const _hudThreatFast = { label: 'FAST ONE', x: 0, z: 0, range: 80, color: '#ff7034' };
  const _hudThreatHound = { label: 'TRAILHOUND', x: 0, z: 0, range: 55, color: '#e6b85c' };
  const _hudThreatBuf = [];
  let _saPathEls = null;
  function fillHudThreats() {
    _hudThreatBuf.length = 0;
    if (siren && siren.pos) {
      _hudThreatSiren.x = siren.pos.x; _hudThreatSiren.z = siren.pos.z;
      _hudThreatBuf.push(_hudThreatSiren);
    }
    if (fastone && fastone.active && fastone.pos) {
      _hudThreatFast.x = fastone.pos.x; _hudThreatFast.z = fastone.pos.z;
      _hudThreatBuf.push(_hudThreatFast);
    }
    if (entitiesV285 && entitiesV285.trailhound && entitiesV285.trailhound.active && entitiesV285.trailhound.pos) {
      const th = entitiesV285.trailhound.pos;
      _hudThreatHound.x = th.x; _hudThreatHound.z = th.z;
      _hudThreatBuf.push(_hudThreatHound);
    }
    return _hudThreatBuf;
  }
  function ensureSoundArcPaths(saSvg) {
    if (_saPathEls && _saPathEls.length === 3) return _saPathEls;
    const ns = 'http://www.w3.org/2000/svg';
    _saPathEls = [];
    for (let i = 0; i < 3; i++) {
      const el = document.createElementNS(ns, 'path');
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('visibility', 'hidden');
      saSvg.appendChild(el);
      _saPathEls.push(el);
    }
    return _saPathEls;
  }
  function updateHUD(dt) {
    const verNow = V();
    const adminMap = !!(verNow.townMap && LO.isLocalAdmin && LO.isLocalAdmin());
    const hasMap = !!(verNow.townMap && (player.hasMap || adminMap));
    const mapOpen = !!(player.mapOpen && hasMap);
    if (_hc.adminMap !== adminMap) {
      _hc.adminMap = adminMap;
      _mapDrawAccum = 0;
      const badge = hudEl('badge', () => $('map-hud-badge'));
      if (badge) {
        badge.classList.toggle('admin-map', adminMap);
        badge.textContent = adminMap ? '[TAB] ADMIN INTEL MAP' : '[M] TOWN MAP';
      }
      const ov = $('map-overlay');
      if (ov) {
        ov.classList.toggle('admin-map', adminMap);
        const mt = ov.querySelector('.map-title');
        if (mt) mt.textContent = adminMap ? 'HOLLOW CREEK — ADMIN INTEL MAP' : 'HOLLOW CREEK — SURVEY MAP';
      }
    }
    if (_hc.hasMap !== hasMap) {
      _hc.hasMap = hasMap;
      document.body.classList.toggle('has-map', hasMap);
      const badge = hudEl('badge', () => $('map-hud-badge'));
      if (badge) badge.classList.toggle('show', hasMap);
    }
    const mapToggledOpen = mapOpen && _hc.mapOpen !== true;
    if (_hc.mapOpen !== mapOpen) {
      _hc.mapOpen = mapOpen;
      document.body.classList.toggle('map-open', mapOpen);
      const badge = hudEl('badge', () => $('map-hud-badge'));
      if (badge) badge.classList.toggle('open', mapOpen);
      show('map-overlay', mapOpen);
      if (!mapOpen) _mapDrawAccum = 0;
    }
    if (mapOpen && LO.Map) {
      _mapDrawAccum -= dt;
      if (mapToggledOpen || _mapDrawAccum <= 0) {
        _mapDrawAccum = 0.05;
        let rpList = null;
        if (Net && Net.isCoop()) {
          _rpList.length = 0;
          remotePlayers.forEach(rp => _rpList.push(rp));
          rpList = _rpList;
        }
        LO.Map.draw({
          world,
          player,
          remotePlayers: rpList,
          hintTarget,
          evidenceCount,
          evidenceNeeded: EVIDENCE_NEEDED,
          forestRing: !!verNow.forestRing,
          hazards: (hazards && verNow.hazards && !(LO.admin && LO.admin.noHazards)) ? hazards.list : null,
          adminMap,
          siren: adminMap ? siren : null,
          fastone: adminMap ? fastone : null,
          sneaky: adminMap ? sneaky : null,
          moths: adminMap ? moths : null,
          entitiesV285: adminMap ? entitiesV285 : null,
          basementKeyTaken: !!(mission && mission.basementKeyTaken),
        });
      }
    }

    const noiseW = Math.min(100, player.noiseRadius / 50 * 100).toFixed(1) + '%';
    if (noiseW !== _hc.noiseW) { _hc.noiseW = noiseW; hudEl('noiseFill', () => $('noise-fill')).style.width = noiseW; }

    const d = siren.distToPlayer || 999;
    const markLeft = Math.min(99, d / 50 * 100).toFixed(1) + '%';
    if (markLeft !== _hc.markLeft) { _hc.markLeft = markLeft; hudEl('barMark', () => $('bars').querySelector('.bar-mark')).style.left = markLeft; }

    const maxStam = player.maxStamina || 100;
    const stamPct = Math.max(0, Math.min(100, (player.stamina / maxStam) * 100));
    const stamW = stamPct.toFixed(1) + '%';
    const stamBar = hudEl('stamBar', () => $('stamina-fill').parentNode);
    if (stamW !== _hc.stamW) { _hc.stamW = stamW; hudEl('stamFill', () => $('stamina-fill')).style.width = stamW; }
    const stamBoost = maxStam > 100;
    if (stamBoost !== _hc.stamBoost) {
      _hc.stamBoost = stamBoost;
      stamBar.classList.toggle('boosted', stamBoost);
      const stamRow = stamBar.parentNode;
      if (stamRow) {
        stamRow.classList.toggle('stamina-boosted', stamBoost);
        const stamLbl = stamRow.querySelector('label');
        if (stamLbl) stamLbl.textContent = stamBoost ? 'STAMINA 2X' : 'STAMINA';
      }
    }
    const isTired = !!(player.exhausted || player.windedTimer > 0);
    const isCrit = !isTired && stamPct <= 25;
    const isStamLow = !isTired && stamPct > 25 && stamPct <= 55;
    if (isTired !== _hc.stamTired) { _hc.stamTired = isTired; stamBar.classList.toggle('tired', isTired); }
    if (isCrit !== _hc.stamCrit) { _hc.stamCrit = isCrit; stamBar.classList.toggle('critical', isCrit); }
    if (isStamLow !== _hc.stamLow) { _hc.stamLow = isStamLow; stamBar.classList.toggle('low', isStamLow); }

    const batW = player.battery.toFixed(1) + '%';
    if (batW !== _hc.batW) { _hc.batW = batW; hudEl('batFill', () => $('battery-fill')).style.width = batW; }
    const batLow = player.battery < 15;
    if (batLow !== _hc.batLow) { _hc.batLow = batLow; hudEl('batBar', () => $('battery-fill').parentNode).classList.toggle('low', batLow); }

    const st = player.inBasement ? 'shielded' : siren.status(player);
    if (st !== lastStatus) {
      lastStatus = st;
      hudEl('shStatus', () => $('sh-status')).className = st;
      hudEl('shText', () => $('sh-text')).textContent = STATUS_TEXT[st];
    }
    const curInputMode = LO.inputMode || 'kbm';
    const curPadType = LO.padType || '';
    if (player.prompt !== _hc.rawPrompt || curInputMode !== _hc.rawPadMode || curPadType !== _hc.rawPadType) {
      _hc.rawPrompt = player.prompt;
      _hc.rawPadMode = curInputMode;
      _hc.rawPadType = curPadType;
      const dispPrompt = (LO.gamepad && LO.gamepad.formatPrompt) ? LO.gamepad.formatPrompt(player.prompt) : player.prompt;
      if (dispPrompt !== _hc.prompt) {
        _hc.prompt = dispPrompt;
        hudEl('prompt', () => $('prompt')).innerHTML = dispPrompt;
      }
    }
    const crossDisp = (player.cameraUp || mapOpen) ? 'none' : 'block';
    if (crossDisp !== _hc.crossDisp) {
      _hc.crossDisp = crossDisp;
      hudEl('crosshair', () => $('crosshair')).style.display = crossDisp;
    }
    const hideEl = hudEl('hideEl', () => $('hide-overlay'));
    const hideVis = !!player.hideView;
    if (hideVis !== _hc.hideView) {
      _hc.hideView = hideVis;
      show('hide-overlay', hideVis);
    }
    const hideType = hideVis ? (player.hideSpotType || 'locker') : '';
    if (hideType !== lastHideType) {
      lastHideType = hideType;
      hideEl.classList.toggle('type-locker', hideType === 'locker');
      hideEl.classList.toggle('type-dumpster', hideType === 'dumpster');
    }
    // the Tenant grows restless the longer you hide + Siren Head proximity spikes tension
    const tf = Math.min(1, player.hideTime / LO.TENANT_LIMIT);
    let tenantEye = 0;
    if (player.hidden) {
      // Measure real Siren Head distance so hiding feels tense when it stalks right past
      let hideProx = 0;
      if (siren && siren.pos && player.pos) {
        const sd = siren.pos.distanceTo(player.pos);
        hideProx = Math.max(0, Math.min(1, 1 - (sd - 5) / 28));
      }
      const nearThreat = hideProx > 0.25 && !S.reducedFlashShake;
      const ex = hudEl('tenantEye', () => $('tenant-eye'));
      tenantEye = Math.max(0, (tf - 0.25) / 0.75);
      const tOp = tenantEye > 0 ? Math.min(1, 0.35 + tenantEye).toFixed(3) : '0';
      const tTf = `translate(-50%, -50%) scale(${(0.18 + Math.pow(tenantEye, 1.6) * 3.6).toFixed(3)})`;
      const tRed = (Math.pow(tenantEye, 1.3) * 0.95).toFixed(3);
      const isGpHide = !!(LO.gamepad && LO.gamepad.isActive && LO.gamepad.isActive() && LO.gamepad.capHtml);
      const leaveVerb = isGpHide
        ? `press ${LO.gamepad.capHtml('confirm')}`
        : (LO.isTouch ? 'tap USE' : 'press E');
      const hTxt = tenantEye > 0
        ? 'GET OUT OF THERE'
        : hideProx > 0.72
          ? 'HOLD YOUR BREATH'
          : hideProx > 0.35
            ? 'SOMETHING IS CLOSE'
            : `HIDING — ${leaveVerb} to leave`;
      const hRest = tenantEye > 0.6;
      const hDanger = hideProx > 0.25 && tenantEye <= 0.6;
      if (tOp !== _hc.tenantOp) { _hc.tenantOp = tOp; ex.style.opacity = tOp; }
      if (tTf !== _hc.tenantTf) { _hc.tenantTf = tTf; ex.style.transform = tTf; }
      if (tRed !== _hc.tenantRed) { _hc.tenantRed = tRed; hudEl('tenantRed', () => $('tenant-red')).style.opacity = tRed; }
      if (hTxt !== _hc.hideText) { _hc.hideText = hTxt; hudEl('hideText', () => $('hide-text')).innerHTML = hTxt; }
      if (hRest !== _hc.hideRestless) { _hc.hideRestless = hRest; hideEl.classList.toggle('restless', hRest); }
      if (hDanger !== _hc.hideDanger) { _hc.hideDanger = hDanger; hideEl.classList.toggle('danger-near', hDanger); }
      if (hDanger) {
        const hpStr = hideProx.toFixed(2);
        const hpPulse = (Math.max(0.45, 1.25 - hideProx * 0.75)).toFixed(2) + 's';
        if (hpStr !== _hc.hideProx) { _hc.hideProx = hpStr; hideEl.style.setProperty('--hide-prox', hpStr); }
        if (hpPulse !== _hc.hidePulse) { _hc.hidePulse = hpPulse; hideEl.style.setProperty('--hide-pulse', hpPulse); }
      }
      if (nearThreat && hideProx > 0.55 && player.shake !== undefined) {
        player.shake = Math.max(player.shake, (hideProx - 0.5) * 0.045);
      }
      A.setTenant(Math.max(0, (tf - 0.3) / 0.7));
      if (tenantEye > 0 && !A.still) {
        _tenantStepCd -= dt;
        if (_tenantStepCd <= 0) {
          A.tenantStep && A.tenantStep(hideType);
          _tenantStepCd = Math.max(0.42, 0.96 - tenantEye * 0.48);
        }
      } else {
        _tenantStepCd = 0.35;
      }
    } else {
      if (_hc.hideDanger) { _hc.hideDanger = false; hideEl.classList.remove('danger-near'); }
      A.setTenant(0);
      _tenantStepCd = 0.35;
    }

    // the Exposure, seen only through the viewfinder
    const ex = hudEl('exposure', () => $('exposure'));
    const ek = Math.max(0, Math.min(1, (player.exposure - LO.EXPO.SHOW) / (LO.EXPO.LUNGE - LO.EXPO.SHOW)));
    if (player.zoom > 0.5 && player.exposure >= LO.EXPO.SHOW - 0.5) {
      const eOp = (0.25 + ek * 0.75).toFixed(3);
      const eS = (0.3 + ek * 1.2).toFixed(3);
      const eB = (6 - ek * 4).toFixed(1) + 'px';
      const eTw = ek > 0.6;
      if (eOp !== _hc.expoOp) { _hc.expoOp = eOp; ex.style.opacity = eOp; }
      if (eS !== _hc.expoS) { _hc.expoS = eS; ex.style.setProperty('--s', eS); }
      if (eB !== _hc.expoB) { _hc.expoB = eB; ex.style.setProperty('--b', eB); }
      if (eTw !== _hc.expoTwitch) { _hc.expoTwitch = eTw; ex.classList.toggle('twitch', eTw); }
      A.setExposure(0.2 + ek * 0.8);
      if (ek > 0.12 && !A.still) {
        _expoStepCd -= dt;
        if (_expoStepCd <= 0) {
          A.exposureStep && A.exposureStep(0.3 + ek * 0.7);
          _expoStepCd = Math.max(0.38, 0.86 - ek * 0.42);
        }
      } else {
        _expoStepCd = 0.25;
      }
    } else {
      if (_hc.expoOp !== '0') { _hc.expoOp = '0'; ex.style.opacity = '0'; }
      if (_hc.expoTwitch !== false) { _hc.expoTwitch = false; ex.classList.remove('twitch'); }
      A.setExposure(0);
      _expoStepCd = 0.25;
    }

    // health + accelerating heartbeat pulse below 30%
    const hpVal = Math.max(0, Math.min(100, player.health));
    const hpW = hpVal.toFixed(1) + '%';
    const hpCeil = Math.ceil(hpVal);
    const hpNum = String(hpCeil);
    const hpLow = hpVal > 0 && hpVal < 30;
    const hpBar = hudEl('hpBar', () => $('health-fill').parentNode);
    const hpRow = hudEl('hpRow', () => hpBar.parentNode);
    if (hpW !== _hc.hpW) { _hc.hpW = hpW; hudEl('hpFill', () => $('health-fill')).style.width = hpW; }
    if (hpNum !== _hc.hpNum) { _hc.hpNum = hpNum; hudEl('hpNum', () => $('health-num')).textContent = hpNum; }
    if (hpLow !== _hc.hpLow) {
      _hc.hpLow = hpLow;
      hpBar.classList.toggle('low', hpLow);
      if (hpRow) hpRow.classList.toggle('health-crit', hpLow);
    }
    const hbBeat = hpLow ? hpCeil : -1;
    if (hbBeat !== _hc.hpBeat) {
      _hc.hpBeat = hbBeat;
      if (hpLow) {
        const t = Math.max(0, Math.min(1, (30 - hpVal) / 29));
        const dur = (1.05 - t * 0.63).toFixed(2) + 's';
        const scale = (1.10 + t * 0.28).toFixed(3);
        const glow = (6 + t * 18).toFixed(1) + 'px';
        const bright = (1.2 + t * 0.65).toFixed(2);
        const target = hpRow || hpBar;
        target.style.setProperty('--hb-dur', dur);
        target.style.setProperty('--hb-scale', scale);
        target.style.setProperty('--hb-glow', glow);
        target.style.setProperty('--hb-bright', bright);
      }
    }

    // the Silent One: warnings from 20s of silence, attack from 30s
    const st2 = player.silentTime, W2 = LO.SILENT.WARN, AT = LO.SILENT.ATTACK;
    const so = hudEl('silentOne', () => $('silent-one'));
    if (st2 >= W2) {
      const k = Math.min(1, (st2 - W2) / (AT - W2));
      const attacking = st2 >= AT;
      const soOp = attacking ? '1' : (0.25 + k * 0.6).toFixed(3);
      const soK = k.toFixed(3);
      const soTxt = attacking ? 'MAKE A SOUND' : k < 0.5 ? 'it\'s too quiet...' : 'something is standing very close to you...';
      if (soOp !== _hc.soOp) { _hc.soOp = soOp; so.style.opacity = soOp; }
      if (attacking !== _hc.soAttack) { _hc.soAttack = attacking; so.classList.toggle('attack', attacking); }
      if (soK !== _hc.soK) { _hc.soK = soK; so.style.setProperty('--k', soK); }
      if (soTxt !== _hc.soText) { _hc.soText = soTxt; hudEl('soText', () => $('so-text')).textContent = soTxt; }
      A.setSilentOne(attacking ? 1 : 0.2 + k * 0.6);
      if (!A.still) {
        _silentStepCd -= dt;
        if (_silentStepCd <= 0) {
          _silentSide = -_silentSide;
          A.silentStep && A.silentStep(_silentSide * (0.45 + Math.random() * 0.35));
          _silentStepCd = Math.max(0.45, 1.2 - k * 0.65);
        }
      }
    } else {
      if (_hc.soOp !== '0') { _hc.soOp = '0'; so.style.opacity = '0'; }
      if (_hc.soAttack !== false) { _hc.soAttack = false; so.classList.remove('attack'); }
      A.setSilentOne(0);
      _silentStepCd = 0.3;
    }
    const vfOpen = player.zoom > 0.5;
    if (vfOpen !== _hc.vfOpen) { _hc.vfOpen = vfOpen; show('viewfinder', vfOpen); }
    // the Sneaky One makes your camera glitch too, and Siren Head smashes cause dizziness blur
    const glitch = !!(sneaky && sneaky.attacking && vfOpen);
    const vfEl = hudEl('viewfinder', () => $('viewfinder'));
    const vfOp = glitch ? (Math.random() < 0.4 ? '0.15' : '1') : '';
    if (vfOp !== _hc.vfOp) { _hc.vfOp = vfOp; vfEl.style.opacity = vfOp; }
    const rootEl = hudEl('gameRoot', () => document.getElementById('game-root'));
    const nextFilter = (glitch && Math.random() < 0.3) ? 'brightness(0.15) contrast(1.6)' : '';
    if (nextFilter !== lastRootFilter) {
      lastRootFilter = nextFilter;
      rootEl.style.filter = nextFilter;
    }
    if (vfOpen) {
      const vf = player.vfTarget;
      const locked = !!(vf && vf.ok);
      const vfInfo = !vf ? 'NO SUBJECT' : vf.ok ? 'EVIDENCE: ' + vf.ev.name.toUpperCase() : 'MOVE CLOSER';
      const vfFilm = `EVIDENCE ${evidenceCount}/${EVIDENCE_NEEDED}`;
      if (locked !== _hc.vfLocked) { _hc.vfLocked = locked; vfEl.classList.toggle('locked', locked); }
      if (vfInfo !== _hc.vfInfo) { _hc.vfInfo = vfInfo; hudEl('vfInfo', () => $('vf-info')).textContent = vfInfo; }
      if (vfFilm !== _hc.vfFilm) { _hc.vfFilm = vfFilm; hudEl('vfFilm', () => $('vf-film')).textContent = vfFilm; }
    }
    updateViewfinderFlare(dt, !!(vfOpen && verNow.viewfinderFlare));
    // dynamic subtitle placement + intense readability mode + dossier encounter & investigation triggers
    if (tenantEye > 0.05) unlockEntityDossier('tenant');
    if (tenantEye > 0.2) _invState.tenantThreat = true;
    else if (_invState.tenantThreat && !player.hidden && !player.hideAnim && player.alive !== false) {
      _invState.tenantThreat = false;
      completeEntityInvestigation('tenant');
    }
    if (vfOpen && player.exposure >= LO.EXPO.SHOW) {
      unlockEntityDossier('exposure');
      _invState.exposureWarn = true;
    } else if (_invState.exposureWarn && !vfOpen && player.exposure < 0.05 && player.alive !== false) {
      _invState.exposureWarn = false;
      completeEntityInvestigation('exposure');
    }
    if (st2 >= W2) {
      unlockEntityDossier('silent');
      _invState.silentWarned = true;
    } else if (_invState.silentWarned && st2 < 0.8 && player.alive !== false) {
      _invState.silentWarned = false;
      completeEntityInvestigation('silent');
    }
    if (A.setSubMode) {
      const intense = siren.state === 'hunt' || d < 42 ||
        (fastone && fastone.state !== 'idle') ||
        (sneaky && sneaky.attacking) ||
        st2 >= W2 ||
        tenantEye > 0.05 ||
        (vfOpen && player.exposure >= LO.EXPO.SHOW);
      let mode = '';
      if (vfOpen) mode += 'mode-viewfinder ';
      if (player.hideView) mode += 'mode-hiding ';
      if (intense) mode += 'mode-intense';
      const trimmed = mode.trim();
      if (trimmed !== _hc.subMode) { _hc.subMode = trimmed; A.setSubMode(trimmed); }
    }
    const hound = (verNow.v285 && !verNow.v291 && entitiesV285) ? entitiesV285.hound : null;
    const houndWarn = !!(hound && (hound.state === 'scent_lock' || hound.state === 'lunge'));
    const scentEl = hudEl('scentWarn', () => $('scent-lock-warn'));
    if (scentEl) {
      if (_hc.scentWarn !== houndWarn) { _hc.scentWarn = houndWarn; scentEl.classList.toggle('show', houndWarn); }
      const houndLunge = !!(hound && hound.state === 'lunge');
      if (_hc.scentLunge !== houndLunge) { _hc.scentLunge = houndLunge; scentEl.classList.toggle('lunge', houndLunge); }
      if (houndWarn) {
        const sf = hudEl('scentFill', () => $('scent-fill'));
        const pct = houndLunge ? 100 : Math.max(0, Math.min(100, Math.round((hound.backtrack || 0) * 100)));
        if (sf && _hc.scentPct !== pct) { _hc.scentPct = pct; sf.style.width = pct + '%'; }
      }
    }
    const rooted = !!(verNow.v285 && player.rootPinTimer > 0);
    const snareEl = hudEl('rootSnareBar', () => $('root-snare-bar'));
    if (snareEl) {
      if (_hc.rooted !== rooted) { _hc.rooted = rooted; snareEl.classList.toggle('show', rooted); }
      if (rooted) {
        const sFill = hudEl('rootSnareFill', () => $('root-snare-fill'));
        const sPct = Math.max(0, Math.min(100, (player.rootPinTimer / (player.rootPinMax || 2.6)) * 100)).toFixed(1) + '%';
        if (sFill && _hc.rootPct !== sPct) { _hc.rootPct = sPct; sFill.style.width = sPct; }
      }
    }
    const diffHud = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
    const diffBadgeEl = hudEl('diffBadge', () => $('hud-diff-badge'));
    if (diffBadgeEl) {
      const dId = (diffHud && diffHud.id) || 'normal';
      const dLbl = (diffHud && diffHud.label) || 'NORMAL';
      if (_hc.diffBadgeId !== dId) {
        _hc.diffBadgeId = dId;
        diffBadgeEl.dataset.diff = dId;
        diffBadgeEl.textContent = dLbl;
      }
    }
    const mimicObj = (verNow.v285 && entitiesV285) ? entitiesV285.mimic : null;
    const mimicPull = !!(mimicObj && mimicObj.state === 'gaze_lock' && !player.hidden && !player.hideAnim && player.alive && !player.downed);
    const mimicEl = hudEl('mimicPrompt', () => $('mimic-pull-prompt'));
    if (mimicEl) {
      if (_hc.mimicPull !== mimicPull) { _hc.mimicPull = mimicPull; mimicEl.classList.toggle('show', mimicPull); }
      if (mimicPull) {
        const lim = mimicObj.enrageLimit || 4.0;
        const pct = Math.max(0, Math.min(100, ((mimicObj.gazeTime || 0) / lim) * 100));
        const paused = (mimicObj.flickerDisrupt || 0) > 0;
        const danger = !paused && pct >= 68;
        if (_hc.mimicPaused !== paused) { _hc.mimicPaused = paused; mimicEl.classList.toggle('paused', paused); }
        if (_hc.mimicDanger !== danger) { _hc.mimicDanger = danger; mimicEl.classList.toggle('danger', danger); }
        const gFill = hudEl('mimicGazeFill', () => $('mimic-gaze-fill'));
        const pctStr = pct.toFixed(1) + '%';
        if (gFill && _hc.mimicPct !== pctStr) { _hc.mimicPct = pctStr; gFill.style.width = pctStr; }
        const mTxtEl = hudEl('mimicPromptText', () => $('mimic-pull-text'));
        let mTxt = '';
        if (!verNow.v292) {
          mTxt = 'SPAM [F] TO DISPEL';
        } else if (paused) {
          mTxt = 'GAZE PAUSED · ' + (player.hasNvg && (player.nvgFlashCd || 0) <= 0 ? (player.nvgOn ? '[V] NVG FLASH TO DISPEL' : '[4]+[V] NVG FLASH TO DISPEL') : 'KEEP FLICKERING [F]');
        } else if (player.hasNvg && (player.nvgFlashCd || 0) <= 0) {
          mTxt = player.nvgOn
            ? '[V] NVG FLASH TO DISPEL · [F] PAUSE'
            : '[4] + [V] NVG FLASH TO DISPEL · [F] PAUSE';
        } else if (player.hasNvg && (player.nvgFlashCd || 0) > 0) {
          mTxt = `[F] PAUSE GAZE · NVG FLASH ${player.nvgFlashCd.toFixed(1)}s`;
        } else {
          mTxt = '[F] PAUSE GAZE · FIND NVG CRATE FOR [V] FLASH';
        }
        if (mTxtEl && _hc.mimicText !== mTxt) { _hc.mimicText = mTxt; mTxtEl.textContent = mTxt; }
      }
    }
    const crowEl = hudEl('crowStatic', () => $('crow-static'));
    if (crowEl) {
      if (verNow.v285 && player.crowStaticTimer > 0) {
        const str = Math.min(1, player.crowStaticTimer / 2.2);
        const op = (str * (0.28 + Math.random() * 0.42)).toFixed(2);
        crowEl.style.opacity = op;
        _hc.crowOp = op;
      } else if (_hc.crowOp !== '0') {
        _hc.crowOp = '0';
        crowEl.style.opacity = '0';
      }
    }
    const fallEl = hudEl('fallFx', () => $('fall-fx'));
    if (fallEl) {
      const fAir = player.hidden ? 0 : (player.fallAir || 0);
      const fImp = player.hidden ? 0 : (player.fallImpact || 0);
      const fInt = Math.min(1, Math.max(fAir * 0.85, fImp * 0.9));
      const fOp = fInt > 0.015 ? fInt.toFixed(2) : '0';
      const fDisp = fOp !== '0' ? 'block' : 'none';
      const fSc = fOp !== '0' ? `scale(${(1.06 - fInt * 0.06).toFixed(3)})` : '';
      if (fDisp !== _hc.fallDisp) { _hc.fallDisp = fDisp; fallEl.style.display = fDisp; }
      if (fOp !== _hc.fallOp) { _hc.fallOp = fOp; fallEl.style.opacity = fOp; }
      if (fOp !== '0' && fSc !== _hc.fallScale) { _hc.fallScale = fSc; fallEl.style.transform = fSc; }
    }

    // Survival item bar counts & highlights
    const caps = (LO.getItemCaps && LO.getItemCaps()) || LO.ITEM_CAPS || { batteries: 2, bandages: 2, flares: 2, rocks: 3 };
    const batN = player.batteries || 0;
    const bndN = player.bandages || 0;
    const flrN = player.flares || 0;
    const rckN = player.rocks || 0;
    const batUrg = batN > 0 && player.battery < 35;
    const bndUrg = bndN > 0 && player.health < 60 && !player.downed;
    if (batN !== _hc.batCnt || batUrg !== _hc.batUrg) {
      const prevBat = _hc.batCnt;
      _hc.batCnt = batN; _hc.batUrg = batUrg;
      const sl = hudEl('slotBat', () => $('slot-bat'));
      const ct = hudEl('cntBat', () => $('item-count-bat'));
      const dl = hudEl('delBat', () => $('item-delta-bat'));
      if (ct) ct.textContent = `${batN}/${caps.batteries}`;
      if (sl) {
        sl.hidden = batN <= 0;
        sl.classList.toggle('empty', batN <= 0);
        sl.classList.toggle('urgent', batUrg);
        if (prevBat >= 0 && batN !== prevBat && !sl.hidden) {
          triggerItemSlotAnim(sl, dl, batN > prevBat ? 'pickup' : 'consume', batN > prevBat ? `+${batN - prevBat}` : '+45%');
        }
      }
    }
    const bndDisabled = !!(diffHud && diffHud.noBandages);
    if (bndN !== _hc.bndCnt || bndUrg !== _hc.bndUrg || bndDisabled !== _hc.bndDis) {
      const prevBnd = _hc.bndCnt;
      _hc.bndCnt = bndN; _hc.bndUrg = bndUrg; _hc.bndDis = bndDisabled;
      const sl = hudEl('slotBnd', () => $('slot-bnd'));
      const ct = hudEl('cntBnd', () => $('item-count-bnd'));
      const dl = hudEl('delBnd', () => $('item-delta-bnd'));
      const showBnd = !bndDisabled && bndN > 0;
      if (ct) ct.textContent = `${bndN}/${caps.bandages}`;
      if (sl) {
        sl.hidden = !showBnd;
        sl.classList.remove('slot-disabled');
        sl.classList.toggle('empty', !showBnd);
        sl.classList.toggle('urgent', showBnd && bndUrg);
        if (showBnd && prevBnd >= 0 && bndN !== prevBnd) {
          triggerItemSlotAnim(sl, dl, bndN > prevBnd ? 'pickup' : 'consume', bndN > prevBnd ? `+${bndN - prevBnd}` : '+40 HP');
        }
      }
    }
    if (flrN !== _hc.flrCnt) {
      const prevFlr = _hc.flrCnt;
      _hc.flrCnt = flrN;
      const sl = hudEl('slotFlr', () => $('slot-flr'));
      const ct = hudEl('cntFlr', () => $('item-count-flr'));
      const dl = hudEl('delFlr', () => $('item-delta-flr'));
      if (ct) ct.textContent = `${flrN}/${caps.flares}`;
      if (sl) {
        sl.hidden = flrN <= 0;
        sl.classList.toggle('empty', flrN <= 0);
        if (prevFlr >= 0 && flrN !== prevFlr && !sl.hidden) {
          triggerItemSlotAnim(sl, dl, flrN > prevFlr ? 'pickup' : 'consume', flrN > prevFlr ? `+${flrN - prevFlr}` : '-1');
        }
      }
    }
    if (rckN !== _hc.rckCnt) {
      _hc.rckCnt = rckN;
      const sl = hudEl('slotRck', () => $('slot-rck'));
      const ct = hudEl('cntRck', () => $('item-count-rck'));
      if (ct) ct.textContent = `${rckN}/${caps.rocks}`;
      if (sl) {
        sl.hidden = rckN <= 0;
        sl.classList.toggle('empty', rckN <= 0);
      }
    }

    // Night Vision Goggles slot & green-tint tactical overlay (hidden until found)
    const nvgHas = !!player.hasNvg;
    const nvgShowSlot = !!(verNow.v292 && nvgHas);
    const nvgOn = !!(player.nvgOn && nvgHas && !player.hidden && !player.downed && !player.mapOpen && !player.cameraUp);
    const nvgCd = Math.max(0, player.nvgFlashCd || 0);
    const nvgSlotState = `${nvgShowSlot ? 1 : 0}:${nvgHas ? 1 : 0}:${nvgOn ? 1 : 0}:${Math.ceil(nvgCd)}`;
    if (nvgSlotState !== _hc.nvgSlotState) {
      _hc.nvgSlotState = nvgSlotState;
      const slN = hudEl('slotNvg', () => $('slot-nvg'));
      const ctN = hudEl('cntNvg', () => $('item-count-nvg'));
      if (slN) {
        slN.hidden = !nvgShowSlot;
        slN.classList.toggle('empty', !nvgHas);
        slN.classList.toggle('equipped', nvgOn || player.equippedItem === 'nvg');
        slN.classList.toggle('nvg-active', nvgOn);
      }
      if (ctN) {
        ctN.textContent = nvgOn ? (nvgCd > 0 ? `${Math.ceil(nvgCd)}s` : 'ON') : 'OFF';
      }
    }
    if (nvgOn !== _hc.nvgOn) {
      _hc.nvgOn = nvgOn;
      document.body.classList.toggle('nvg-on', nvgOn);
      const ov = hudEl('nvgOverlay', () => $('nvg-overlay'));
      if (ov) ov.classList.toggle('active', nvgOn);
      applyNvgLighting(nvgOn);
      if (moths && moths.setNvgHidden) moths.setNvgHidden(nvgOn);
    }
    if (nvgOn) {
      const wantPulse = (player.nvgFlashPulse || 0) > 0.08;
      if (wantPulse !== _hc.nvgPulseVis) {
        _hc.nvgPulseVis = wantPulse;
        const ov = hudEl('nvgOverlay', () => $('nvg-overlay'));
        if (ov) ov.classList.toggle('flash-pulse', wantPulse);
      }
      const nvgBatTxt = `${Math.round(player.battery || 0)}%`;
      if (nvgBatTxt !== _hc.nvgBatTxt) {
        _hc.nvgBatTxt = nvgBatTxt;
        const nb = hudEl('nvgBat', () => $('nvg-bat-readout'));
        if (nb) nb.textContent = nvgBatTxt;
      }
      const nvgFlashLbl = (LO.gamepad && LO.gamepad.isActive && LO.gamepad.isActive() && LO.gamepad.getGlyphs)
        ? `[${LO.gamepad.getGlyphs().rt}] FLASH READY`
        : (LO.isTouch ? 'FLASH READY' : '[V] FLASH READY');
      const nvgFlashTxt = nvgCd > 0.05 ? `FLASH ${nvgCd.toFixed(1)}s` : nvgFlashLbl;
      if (nvgFlashTxt !== _hc.nvgFlashTxt) {
        _hc.nvgFlashTxt = nvgFlashTxt;
        const nf = hudEl('nvgFlashBtn', () => $('nvg-flash-btn'));
        if (nf) {
          nf.textContent = nvgFlashTxt;
          nf.classList.toggle('ready', nvgCd <= 0.05);
          nf.disabled = nvgCd > 0.05;
        }
      }
    }

    // Motion Tracker [5] & Adrenaline Shot [6] slots + Difficulty badge + directional Sound Arcs
    const hasTrk = !!player.hasTracker;
    const trkCd = Math.max(0, player.trackerCd || 0);
    const pulseActive = (player.trackerPulseT || 0) > 0;
    const trkState = `${hasTrk ? 1 : 0}:${Math.ceil(trkCd)}:${pulseActive ? 1 : 0}`;
    if (trkState !== _hc.trkState) {
      _hc.trkState = trkState;
      const slT = hudEl('slotTrk', () => $('slot-trk'));
      const ctT = hudEl('cntTrk', () => $('item-count-trk'));
      if (slT) {
        slT.hidden = !hasTrk;
        slT.classList.toggle('empty', trkCd > 0.05);
        slT.classList.toggle('equipped', pulseActive || player.equippedItem === 'tracker');
      }
      if (ctT) ctT.textContent = trkCd > 0.05 ? `${Math.ceil(trkCd)}s` : 'RDY';
    }
    const adrOnGear = !!player._gearAdrenaline;
    const adrN = player.adrenalineShots || 0;
    const adrShow = !!(adrOnGear && adrN > 0);
    const adrState = `${adrShow ? 1 : 0}:${adrN}`;
    if (adrState !== _hc.adrState) {
      _hc.adrState = adrState;
      const slA = hudEl('slotAdr', () => $('slot-adr'));
      const ctA = hudEl('cntAdr', () => $('item-count-adr'));
      if (slA) {
        slA.hidden = !adrShow;
        slA.classList.toggle('empty', adrN <= 0);
      }
      if (ctA) ctA.textContent = `${adrN}/3`;
    }
    const curDiff = (LO.activeRunMods && LO.activeRunMods.difficulty) || 'normal';
    if (curDiff !== _hc.diffBadge) {
      _hc.diffBadge = curDiff;
      const dbEl = hudEl('diffBadge', () => $('diff-hud-badge'));
      if (dbEl) {
        dbEl.hidden = curDiff === 'normal';
        dbEl.textContent = curDiff.toUpperCase();
        dbEl.dataset.diff = curDiff;
      }
    }
    const isUnranked = hasAnyModifier(LO.activeRunMods) ? '1' : '0';
    if (isUnranked !== _hc.unrankedBadge) {
      _hc.unrankedBadge = isUnranked;
      const ubEl = hudEl('unrankedBadge', () => $('unranked-hud-badge'));
      if (ubEl) ubEl.hidden = isUnranked !== '1';
    }
    const wantArcs = !!S.soundArcs && state === 'play' && !player.downed;
    const runArcUpdate = wantArcs && (gameTime - (_hc.soundArcT || 0) >= 0.085);
    const threats = (pulseActive || runArcUpdate) ? fillHudThreats() : null;

    const thHud = hudEl('trackerHud', () => $('tracker-hud'));
    if (thHud) {
      if (_hc.trackerHud !== pulseActive) { _hc.trackerHud = pulseActive; thHud.hidden = !pulseActive; }
      if (pulseActive && threats) {
        let best = null, bd = Infinity;
        for (let i = 0; i < threats.length; i++) {
          const d = Math.hypot(threats[i].x - player.pos.x, threats[i].z - player.pos.z);
          if (d < bd) { bd = d; best = threats[i]; }
        }
        let deg = 0, txt = 'NO CONTACT';
        if (best) {
          const ang = Math.atan2(best.x - player.pos.x, best.z - player.pos.z);
          const rel = ang - (Math.PI - player.yaw);
          deg = Math.round(((rel * 180 / Math.PI) + 540) % 360 - 180);
          txt = `${best.label} · ${Math.round(bd)}m`;
        }
        if (deg !== _hc.trackerDeg) {
          _hc.trackerDeg = deg;
          const arrEl = hudEl('trackerArr', () => $('tracker-arrow'));
          if (arrEl) arrEl.style.transform = `rotate(${-deg}deg)`;
        }
        if (txt !== _hc.trackerTxt) {
          _hc.trackerTxt = txt;
          const lblEl = hudEl('trackerLbl', () => $('tracker-label'));
          if (lblEl) lblEl.textContent = txt;
        }
      }
    }
    const saSvg = hudEl('soundArcs', () => $('sound-arcs'));
    if (saSvg) {
      if (_hc.soundArcVis !== wantArcs) { _hc.soundArcVis = wantArcs; saSvg.hidden = !wantArcs; }
      if (runArcUpdate && threats) {
        _hc.soundArcT = gameTime;
        const pathEls = ensureSoundArcPaths(saSvg);
        let pi = 0;
        for (let i = 0; i < threats.length && pi < 3; i++) {
          const t = threats[i];
          const dx = t.x - player.pos.x, dz = t.z - player.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > t.range || d < 0.5) continue;
          const intensity = Math.max(0.22, Math.min(1, 1 - d / t.range));
          const worldBearing = Math.atan2(dx, -dz);
          const fwdAngle = -player.yaw;
          const rel = worldBearing - fwdAngle;
          const span = 0.28 + intensity * 0.25;
          const a0 = rel - Math.PI / 2 - span;
          const a1 = rel - Math.PI / 2 + span;
          const r = 92;
          const x0 = (120 + Math.cos(a0) * r).toFixed(1);
          const y0 = (120 + Math.sin(a0) * r).toFixed(1);
          const x1 = (120 + Math.cos(a1) * r).toFixed(1);
          const y1 = (120 + Math.sin(a1) * r).toFixed(1);
          const el = pathEls[pi++];
          el.setAttribute('d', `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`);
          el.setAttribute('stroke', t.color);
          el.setAttribute('stroke-width', (2.5 + intensity * 4.5).toFixed(1));
          el.setAttribute('opacity', (intensity * 0.9).toFixed(2));
          el.setAttribute('visibility', 'visible');
        }
        while (pi < 3) {
          pathEls[pi++].setAttribute('visibility', 'hidden');
        }
      }
    }

    // Active equipped slot highlight + tactile HUD equip/holster animations
    const eqNow = player.equippedItem || '';
    if (eqNow !== _hc.equippedItem) {
      const prevEq = _hc.equippedItem;
      _hc.equippedItem = eqNow;
      const slotMap = {
        battery: hudEl('slotBat', () => $('slot-bat')),
        bandage: hudEl('slotBnd', () => $('slot-bnd')),
        flare: hudEl('slotFlr', () => $('slot-flr')),
        nvg: hudEl('slotNvg', () => $('slot-nvg')),
        tracker: hudEl('slotTrk', () => $('slot-trk')),
        adrenaline: hudEl('slotAdr', () => $('slot-adr')),
        rock: hudEl('slotRck', () => $('slot-rck')),
      };
      Object.keys(slotMap).forEach(k => {
        const el = slotMap[k];
        if (!el) return;
        const keepActive = (k === 'nvg' && nvgOn) || (k === 'tracker' && pulseActive);
        const isEq = eqNow === k || keepActive;
        el.classList.toggle('equipped', isEq);
        if (eqNow === k) triggerItemSlotClass(el, 'anim-equip', 380);
        else if (prevEq === k && !el.classList.contains('anim-consume')) triggerItemSlotClass(el, 'anim-holster', 260);
      });
    }
    const eqHintShow = !!(eqNow && !player.downed && !player.hidden && !player.cameraUp && !player.mapOpen);
    const eh = hudEl('equipHint', () => $('item-equip-hint'));
    if (eh) {
      if (eqHintShow !== _hc.equipHintVis) { _hc.equipHintVis = eqHintShow; eh.hidden = !eqHintShow; }
      if (eqHintShow) {
        const isGp = !!(LO.gamepad && LO.gamepad.isActive && LO.gamepad.isActive());
        const gpG = isGp && LO.gamepad.getGlyphs ? LO.gamepad.getGlyphs() : null;
        const useBtn = gpG ? gpG.rt : 'CLICK';
        const cycHint = gpG ? `${gpG.lb}/${gpG.rb} HOLSTER` : 'SCROLL HOLSTER';
        const kf = (act, fb) => (LO.Settings && LO.Settings.getKeybind && LO.Settings.formatKeyCode) ? LO.Settings.formatKeyCode(LO.Settings.getKeybind(act)) : fb;
        let hintStr = '';
        if (eqNow === 'battery') {
          hintStr = LO.isTouch && !isGp ? 'TAP BATTERY TO LOAD (+45%)' : `[${useBtn}${gpG ? '' : ' / ' + kf('slotBattery', '1')}] LOAD BATTERY  ·  ${cycHint}`;
        } else if (eqNow === 'bandage') {
          hintStr = LO.isTouch && !isGp ? 'TAP BANDAGE TO HEAL (+40 HP)' : `[${useBtn}${gpG ? '' : ' / ' + kf('slotBandage', '2')}] APPLY BANDAGE  ·  ${cycHint}`;
        } else if (eqNow === 'flare') {
          hintStr = LO.isTouch && !isGp ? 'TAP FLARE TO THROW DECOY' : `[${useBtn}${gpG ? '' : ' / ' + kf('slotFlare', '3')}] THROW FLARE  ·  ${cycHint}`;
        } else if (eqNow === 'nvg') {
          const nvgLbl = player.nvgOn ? 'DISABLE NIGHT VISION' : 'ENABLE NIGHT VISION';
          hintStr = LO.isTouch && !isGp ? `TAP NVG TO ${player.nvgOn ? 'DISABLE' : 'ENABLE'}` : `[${useBtn}${gpG ? ' / ↑' : ' / ' + kf('nvg', '4')}] ${nvgLbl}  ·  ${cycHint}`;
        } else if (eqNow === 'tracker') {
          hintStr = LO.isTouch && !isGp ? 'TAP TRACKER TO PING' : `[${useBtn}${gpG ? ' / →' : ' / ' + kf('motionTracker', '5')}] PING TRACKER  ·  ${cycHint}`;
        } else if (eqNow === 'adrenaline') {
          hintStr = LO.isTouch && !isGp ? 'TAP ADRENALINE TO INJECT' : `[${useBtn}${gpG ? ' / ↓' : ' / ' + kf('adrenaline', '6')}] INJECT ADRENALINE  ·  ${cycHint}`;
        } else if (eqNow === 'rock') {
          hintStr = LO.isTouch && !isGp ? 'TAP ROCK TO THROW' : `[${useBtn}${gpG ? ' / ' + gpG.r3 : ' / ' + kf('throwRock', 'G')}] THROW ROCK  ·  ${cycHint}`;
        }
        if (hintStr !== _hc.equipHintTxt) { _hc.equipHintTxt = hintStr; eh.textContent = hintStr; }
      }
    }

    // Co-op Downed banner & bleedout bar
    const downVis = !!player.downed;
    const db = hudEl('downedBanner', () => $('downed-banner'));
    if (db) {
      if (downVis !== _hc.downVis) { _hc.downVis = downVis; db.hidden = !downVis; }
      if (downVis) {
        const bSec = Math.max(0, Math.ceil(player.bleedout || 0)) + 's';
        const bW = Math.max(0, Math.min(100, ((player.bleedout || 0) / 35) * 100)).toFixed(1) + '%';
        if (bSec !== _hc.downClock) { _hc.downClock = bSec; const dc = hudEl('downedClock', () => $('downed-clock')); if (dc) dc.textContent = bSec; }
        if (bW !== _hc.downW) { _hc.downW = bW; const df = hudEl('downedFill', () => $('downed-bleed-fill')); if (df) df.style.width = bW; }
      }
    }

    // Teammate hold-E revive progress bar
    const revVis = !player.downed && (player.reviveProgress || 0) > 0;
    const rb = hudEl('reviveWrap', () => $('revive-bar-wrap'));
    if (rb) {
      if (revVis !== _hc.revVis) { _hc.revVis = revVis; rb.hidden = !revVis; }
      if (revVis) {
        const rW = Math.max(0, Math.min(100, (player.reviveProgress || 0) * 100)).toFixed(1) + '%';
        if (rW !== _hc.revW) { _hc.revW = rW; const rf = hudEl('reviveFill', () => $('revive-bar-fill')); if (rf) rf.style.width = rW; }
      }
    }
  }

  let _photoCapCanvas = null, _photoCapCtx = null, _photoBlobUrl = '';
  function showCapturedPhoto(url, ev) {
    const img = $('photo-img');
    if (img) img.src = url || '';
    $('photo-caption').textContent = ev ? ev.name : 'Nothing useful...';
    const pop = $('photo-pop');
    pop.classList.add('show');
    clearTimeout(pop._t);
    pop._t = setTimeout(() => pop.classList.remove('show'), ev ? 3200 : 1800);
    if (!ev) hintOnce('nothing', 'Nothing useful in that shot.', 3000);
  }
  function capturePhoto() {
    if (!pendingCapture) return;
    const { ev } = pendingCapture;
    pendingCapture = null;
    try {
      const src = renderer && renderer.domElement;
      if (!src) { showCapturedPhoto('', ev); return; }
      if (!_photoCapCanvas) {
        _photoCapCanvas = document.createElement('canvas');
        _photoCapCanvas.width = 320;
        _photoCapCanvas.height = 200;
        _photoCapCtx = _photoCapCanvas.getContext('2d');
      }
      if (_photoCapCtx) {
        _photoCapCtx.drawImage(src, 0, 0, _photoCapCanvas.width, _photoCapCanvas.height);
        if (_photoCapCanvas.toBlob && typeof URL !== 'undefined' && URL.createObjectURL) {
          _photoCapCanvas.toBlob(blob => {
            if (_photoBlobUrl && URL.revokeObjectURL) {
              try { URL.revokeObjectURL(_photoBlobUrl); } catch (e) { /* ignore */ }
              _photoBlobUrl = '';
            }
            if (blob) {
              _photoBlobUrl = URL.createObjectURL(blob);
              showCapturedPhoto(_photoBlobUrl, ev);
            } else {
              showCapturedPhoto('', ev);
            }
          }, 'image/jpeg', 0.76);
          return;
        }
        showCapturedPhoto(_photoCapCanvas.toDataURL('image/jpeg', 0.76), ev);
        return;
      }
    } catch (e) { /* ignore */ }
    showCapturedPhoto('', ev);
  }

  // ============================================================
  //  MAIN LOOP
  // ============================================================
  let fpsAcc = 0, fpsFrames = 0;
  const fwd = new THREE.Vector3(), upv = new THREE.Vector3();
  const _threatSiren = { pos: null, radius: 24 };
  const _threatFast = { pos: null, radius: 20 };
  const _threatsList = [];
  const _onBirdScatter = p => { A.birdScatter && A.birdScatter(p); };
  const _worldUpdateOpts = { pos: null, disturbed: false, still: false, enabled: true, threats: null, onScatter: _onBirdScatter };
  let _rafPending = false;
  function buildLocalNetState() {
    if (!player) return null;
    return player.getNetState ? player.getNetState() : {
      x: player.pos.x, y: player.pos.y, z: player.pos.z,
      yaw: player.yaw, pitch: player.pitch, crouch: player.crouch || 0,
      flashOn: !!player.flashOn, cameraUp: !!player.cameraUp,
      hidden: !!(player.hidden || player.hideAnim),
      hideSpotIdx: player.hidden && player.hidden.idx !== undefined ? player.hidden.idx : -1,
      alive: player.alive !== false,
      downed: !!player.downed,
      bleedout: player.downed ? Math.max(0, Math.ceil(player.bleedout || 0)) : 0,
      moving: !!player.moving,
      sprinting: !!player.sprinting, onZipline: !!player.onZipline, noiseRadius: player.noiseRadius || 0,
      health: player.health !== undefined ? player.health : 100,
    };
  }

  function syncLocalPlayerNetState() {
    if (!Net || !Net.isCoop || !Net.isCoop() || !player) return;
    if (player.alive === false || Net.localHiddenAdmin) return;
    const lp = buildLocalNetState();
    if (!lp) return;
    const isHost = Net.isHost && Net.isHost();
    if (isHost) {
      const hm = Net.getPlayer('host');
      if (hm) {
        hm.alive = player.alive !== false;
        hm.downed = !!lp.downed;
        hm.bleedout = lp.downed ? Math.max(0, Math.ceil(lp.bleedout || 0)) : 0;
        hm.hidden = !!lp.hidden;
        hm.hideSpotIdx = lp.hideSpotIdx !== undefined ? lp.hideSpotIdx : -1;
        hm.health = lp.health;
      }
    }
    const now = Date.now();
    const shouldSendPos = hasLocalTransformDelta(lp) || (now - _lastSentPosAt) >= 250;
    if (shouldSendPos && Net.sendTransformPacket) {
      Net.sendTransformPacket(lp, isHost ? 0 : Net.localSlot);
      markLocalTransformSent(lp);
      _lastSentPosAt = now;
    }
    const hp = typeof lp.health === 'number' ? Math.round(lp.health) : 100;
    const hIdx = lp.hideSpotIdx !== undefined ? lp.hideSpotIdx : -1;
    const dn = !!lp.downed;
    if (hp !== _lastSentMetaHealth || hIdx !== _lastSentMetaHideIdx || dn !== _lastSentMetaDowned) {
      _lastSentMetaHealth = hp;
      _lastSentMetaHideIdx = hIdx;
      _lastSentMetaDowned = dn;
      const meta = {
        type: 'p_meta',
        id: Net.localId,
        health: hp,
        hideSpotIdx: hIdx,
        hidden: !!lp.hidden,
        downed: dn,
        bleedout: dn ? Math.max(0, Math.ceil(lp.bleedout || 0)) : 0,
      };
      if (isHost && Net.broadcast) Net.broadcast(meta);
      else if (!isHost && Net.sendToHost) Net.sendToHost(meta);
    }
  }

  function broadcastHostWorldSnap() {
    if (!Net || !Net.isHost() || !Net.broadcast) return;
    syncLocalPlayerNetState();
    const playersSnap = [];
    if (Array.isArray(Net.players)) {
      for (let i = 0; i < Net.players.length; i++) {
        const p = Net.players[i];
        if (!p || p.left || p.hiddenAdmin) continue;
        if (p.id === 'host' && player) {
          playersSnap.push({
            id: 'host',
            hp: Math.max(0, Math.min(100, Math.round(player.health !== undefined ? player.health : 100))),
            a: player.alive !== false ? 1 : 0,
            dn: player.downed ? 1 : 0,
            bl: player.downed ? Math.max(0, Math.ceil(player.bleedout || 0)) : 0,
            h: (player.hidden || player.hideAnim) ? 1 : 0,
            hs: (player.hidden && player.hidden.idx !== undefined) ? player.hidden.idx : -1,
            x: Math.round((player.pos.x || 0) * 100) / 100,
            y: Math.round((player.pos.y || 0) * 100) / 100,
            z: Math.round((player.pos.z || 0) * 100) / 100,
          });
        } else {
          const rp = remotePlayers.get(p.id);
          const st = Net.remoteStates && Net.remoteStates.get(p.id);
          const x = rp ? rp.pos.x : (st && typeof st.x === 'number' ? st.x : 0);
          const y = rp ? rp.pos.y : (st && typeof st.y === 'number' ? st.y : 0);
          const z = rp ? rp.pos.z : (st && typeof st.z === 'number' ? st.z : 0);
          const hp = rp && typeof rp.health === 'number' ? rp.health : (typeof p.health === 'number' ? p.health : 100);
          const dn = (rp ? rp.downed : p.downed) ? 1 : 0;
          const bl = dn ? Math.max(0, Math.ceil((rp && rp.bleedout > 0) ? rp.bleedout : (p.bleedout || 0))) : 0;
          playersSnap.push({
            id: p.id,
            hp: Math.max(0, Math.min(100, Math.round(hp))),
            a: p.alive !== false ? 1 : 0,
            dn,
            bl,
            h: p.hidden ? 1 : 0,
            hs: (p.hidden && p.hideSpotIdx !== undefined) ? p.hideSpotIdx : -1,
            x: Math.round((x || 0) * 100) / 100,
            y: Math.round((y || 0) * 100) / 100,
            z: Math.round((z || 0) * 100) / 100,
          });
        }
      }
    }
    const evIds = (world && Array.isArray(world.evidence))
      ? world.evidence.filter(e => e.found).map(e => e.id)
      : [];
    Net.broadcast({
      type: 'world_snap',
      siren: siren ? siren.getNetState() : null,
      moths: moths ? moths.getNetSync() : null,
      players: playersSnap,
      evIds,
      evCount: evIds.length,
      stormRain: Math.round(storm.rain * 1000) / 1000,
      mission: V().extendedMission ? {
        phase: mission.phase,
        gensMask: mission.gensMask,
        fuelMask: getTakenFuelMask(),
        dishTaken: !!mission.dishTaken,
        dishInstalled: !!mission.dishInstalled,
        dishHolderId: mission.dishHolderId || null,
        uploadProgress: mission.uploadProgress,
        uploadStalled: !!mission.uploadStalled,
        evacTimer: mission.evacTimer,
        evacFrozen: !!mission.evacFrozen,
      } : null,
    });
  }

  const _loopErrTimes = Object.create(null);
  function reportLoopErr(tag, err) {
    const now = performance.now();
    if (!_loopErrTimes[tag] || now - _loopErrTimes[tag] > 4000) {
      _loopErrTimes[tag] = now;
      console.error('[loop:' + tag + ']', err);
    }
  }

  function loop() {
    _rafPending = false;
    if (state === 'gate') return;
    if (!document.hidden && !_rafPending) {
      _rafPending = true;
      requestAnimationFrame(loop);
    }
    const dt = Math.min(0.05, clock.getDelta());
    shakeAmt = Math.max(0, shakeAmt - dt * 1.5);
    if (state === 'title') {
      A.setReverbZone && A.setReverbZone(false, false);
      updateTitle(dt);
    } else if (state === 'play') {
      const adm = LO.isTesting ? LO.admin : null;
      const frozenByPanel = !!(adm && adm.open && adm.freezeWhenOpen);
      const simDt = frozenByPanel ? 0 : dt * (adm && typeof adm.timeScale === 'number' ? adm.timeScale : 1);
      if (simDt > 0) {
        gameTime += simDt;
        LO.ambush.now = gameTime;
        // Ease ambush dogpiling during late-game objectives without making runs feel empty
        LO.ambush.minGap = (mission && mission.phase === 'uploading') ? 36
          : ((evidenceCount >= 4 || gensCount() >= 2) ? 28 : 20);
        player.update(simDt, gameTime);
        if (LO.AntiCheat && LO.AntiCheat.tick) {
          LO.AntiCheat.tick({ state, player, world, dt: simDt, gameTime, net: Net });
        }

        const isCoop = !!(Net && Net.isCoop());
        const isClient = !!(Net && Net.isClient());
        let hasRemoteBeam = false;

        if (isCoop) {
          syncRemotePlayersRoster();
          _coopPlayers.length = 0;
          if (player && player.alive !== false && !player.downed) _coopPlayers.push(player);
          remotePlayers.forEach((rp, id) => {
            const st = Net.remoteStates && Net.remoteStates.get(id);
            if (st) rp.applyNetState(st);
            const np = Net.getPlayer ? Net.getPlayer(id) : null;
            if (np && np.alive === false) rp.alive = false;
            syncHideSpotOccupation(id, rp.hidden && rp.alive !== false, rp.hideSpotIdx, rp);
            rp.update(simDt, camera ? camera.position : null);
            if (rp.alive !== false && !rp.downed) {
              _coopPlayers.push(rp);
              if (rp.flashOn && !rp.hidden) hasRemoteBeam = true;
            }
          });
          if (_coopPlayers.length === 0 && player) _coopPlayers.push(player);
          updateRemoteLightPool(camera ? camera.position : player.pos);
          updateRemoteRocks(simDt);
        } else {
          updateRemoteLightPool(null);
        }

        const entLock = isEntityLockoutActive();
        LO.entityLockout = entLock;
        if (entLock && LO.ambush) {
          LO.ambush.active = null;
          LO.ambush.gapUntil = gameTime + 999;
        }
        const inBmt = !!(player && player.inBasement);
        if (isClient) {
          siren.applyNetState(lastWorldSnap ? lastWorldSnap.siren : null, simDt, player.pos);
          if (state === 'play' && !entLock && !inBmt) moths.applyNetSync(lastWorldSnap ? lastWorldSnap.moths : null, player, hasRemoteBeam, camera, gameTime);
        } else {
          if (adm && adm.chaosMode && siren) siren.anger = 100;
          let activeTarget;
          if (isCoop) {
            const buf = (LO._activeTargetBuf = LO._activeTargetBuf || []);
            buf.length = 0;
            for (let ti = 0; ti < _coopPlayers.length; ti++) {
              if (!_coopPlayers[ti].inBasement) buf.push(_coopPlayers[ti]);
            }
            activeTarget = buf;
          } else {
            activeTarget = inBmt ? null : player;
          }
          if (isCoop ? activeTarget.length > 0 : !inBmt) siren.update(simDt, activeTarget, gameTime);
          if (state === 'play' && !entLock && !(adm && adm.freezeAllEntities) && (isCoop ? activeTarget.length > 0 : !inBmt)) moths.update(simDt, activeTarget, camera, gameTime);
        }

        if (isCoop) {
          netSyncAccum += simDt;
          if (netSyncAccum >= SYNC_INTERVAL) {
            netSyncAccum = 0;
            if (Net.isHost()) {
              broadcastHostWorldSnap();
            } else {
              syncLocalPlayerNetState();
            }
          }
          coopHudAccum += simDt;
          if (coopHudAccum >= 0.2) {
            coopHudAccum = 0;
            updateCoopTeamHUD();
          }
        }

        if (state === 'play' && !entLock && !inBmt) {
          const sneakyRes = sneaky.update(simDt, player, camera, siren);
          if (sneakyRes === 'kill') {
            dieBy('sneaky');
          } else if (sneakyRes === 'hit') {
            if (player.health > 0 && !player.downed) {
              player.triggerDizzy && player.triggerDizzy(0.65);
              A.staticBurst && A.staticBurst(null, 0.55, 0.55);
              const diffSn = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
              if ((diffSn && diffSn.ambushLethal) || (LO.activeRunMods && LO.activeRunMods.hardcore)) {
                dieBy('sneaky');
              } else {
                player.damage(45, 'sneaky');
                if (player.health > 0 && !player.downed) {
                  showHint('The Sneaky One struck from behind — spin around fast when your light flickers!', 3800);
                }
              }
            }
          }
        }
        if (state === 'play' && !entLock && !inBmt && fastone.update(simDt, player, camera, siren, gameTime) === 'kill') dieBy('fastone');
        if (state === 'play' && hazards && !inBmt) {
          try { hazards.update(simDt, player, siren, gameTime); } catch (e) { reportLoopErr('hazards', e); }
        }
        if (state === 'play' && !entLock && !inBmt && entitiesV285 && entitiesV285.update) {
          try { entitiesV285.update(simDt, player, camera, siren, gameTime, getEntitiesCoopCtx()); } catch (e) { reportLoopErr('entitiesV285', e); }
        }
        if (nvgCrateObj && nvgCrateObj.group && nvgCrateObj.group.visible && nvgCrateObj.flareGlow) {
          const flk = 0.85 + Math.sin(gameTime * 19.3) * 0.12 + Math.sin(gameTime * 31.7) * 0.07;
          nvgCrateObj.flareGlow.scale.set(1.55 * flk, 1.55 * flk, 1);
          nvgCrateObj.flareGlow.material.opacity = Math.min(1, 0.78 + Math.sin(gameTime * 23.1) * 0.18);
        }
        if (state === 'play') {
          updateCorkboardEasterEgg();
          updateGateRadioEasterEgg(simDt);
          updateWaterTowerMorse(simDt);
        }
        const verNow = V();
        const birdDisturbed = !!(player.sprinting || player.noiseRadius >= 28 || player.spike >= 12);
        _threatsList.length = 0;
        if (siren && siren.pos) { _threatSiren.pos = siren.pos; _threatsList.push(_threatSiren); }
        if (fastone && fastone.state !== 'idle' && fastone.pos) { _threatFast.pos = fastone.pos; _threatsList.push(_threatFast); }
        _worldUpdateOpts.pos = player.pos;
        _worldUpdateOpts.disturbed = birdDisturbed && !!verNow.birdFade;
        _worldUpdateOpts.still = A.still;
        _worldUpdateOpts.enabled = !!verNow.forestBirds;
        _worldUpdateOpts.threats = verNow.forestRing ? _threatsList : null;
        _worldUpdateOpts.onScatter = verNow.forestRing ? _onBirdScatter : null;
        world.update(simDt, gameTime, _worldUpdateOpts);
        if (state === 'play') {
          updateMission(simDt);
          if (state !== 'play') return;
          updateHUD(simDt);
          updateBerserkVisualFX(simDt);
          updateHintUI();
          updateStormState(simDt, false);
          updateWindState(simDt);
          const inForest = !!(world && world.isForest && world.isForest(player.pos) && !player.indoor);
          if (A.setReverbZone) {
            if (verNow.reverb) A.setReverbZone(!!player.indoor, inForest);
            else A.setReverbZone(false, false);
          }
          // music & heartbeat follow the danger
          const d = siren.distToPlayer || 999;
          const near = Math.max(0, 1 - d / 70);
          if (d < 48 || (siren.state !== 'wander' && d < 85)) unlockEntityDossier('siren');
          const _curDiff = LO.getActiveDifficulty ? LO.getActiveDifficulty() : null;
          if (_curDiff && _curDiff.angryKick && siren && siren.state === 'hunt' && !siren.berserk && !siren.scripted && !siren.catchDisabled && mission.phase !== 'evacuate' && (!Net || !Net.isClient())) {
            triggerBerserkTimeout(false);
            return;
          }
          if (siren.state === 'hunt' && d < 95) _invState.sirenHunted = true;
          else if (_invState.sirenHunted && siren.state !== 'hunt' && player.alive !== false) {
            _invState.sirenHunted = false;
            completeEntityInvestigation('siren');
          }
          if (fastone && fastone.state !== 'idle') {
            unlockEntityDossier('fastone');
            _invState.fastoneActive = true;
          } else if (_invState.fastoneActive && fastone && fastone.state === 'idle' && player.alive !== false) {
            _invState.fastoneActive = false;
            completeEntityInvestigation('fastone');
          }
          if (moths && moths.maxLit > 0.15 && player.flashOn) unlockEntityDossier('moth');
          if (moths && moths.maxLit >= 0.35 && player.flashOn) _invState.mothLitHigh = true;
          else if (_invState.mothLitHigh && (!moths || moths.maxLit < 0.08) && player.alive !== false) {
            _invState.mothLitHigh = false;
            completeEntityInvestigation('moth');
          }
          // entity proximity layer: rustling forest + wind chimes grow in frequency and volume when any entity is nearby
          let entNear = Math.max(0, 1 - d / 46);
          let fastDist = 999;
          if (fastone && fastone.state !== 'idle' && fastone.pos) {
            const fdx = fastone.pos.x - player.pos.x, fdz = fastone.pos.z - player.pos.z;
            const fd2 = fdx * fdx + fdz * fdz;
            if (fd2 < 42 * 42) fastDist = Math.sqrt(fd2);
            if (fastDist < 32) entNear = Math.max(entNear, 1 - fastDist / 32);
          }
          if (sneaky && sneaky.attacking) entNear = Math.max(entNear, 0.85);
          if (moths && moths.moths) {
            let dm2 = 22 * 22;
            const mArr = moths.moths;
            for (let mi = 0; mi < mArr.length; mi++) {
              const m = mArr[mi];
              if (!m.active) continue;
              const mdx = m.g.position.x - player.pos.x, mdz = m.g.position.z - player.pos.z;
              const d2 = mdx * mdx + mdz * mdz;
              if (d2 < dm2) dm2 = d2;
            }
            if (dm2 < 484) entNear = Math.max(entNear, Math.max(0, 1 - Math.sqrt(dm2) / 22) * 0.72);
          }
          A.setProximityAmbient && A.setProximityAmbient(verNow.proximityAmbient && !A.still ? entNear : 0);
          const sirenGrowlAmt = (A.still || d >= 44) ? 0 : Math.pow(1 - d / 44, 1.35) * (siren.state === 'hunt' ? 1.0 : siren.state === 'wander' ? 0.45 : 0.78);
          A.setSirenGrowl && A.setSirenGrowl(sirenGrowlAmt, siren.pos);
          let fastGrowlAmt = 0;
          if (!A.still && fastone && fastone.state !== 'idle' && fastone.state !== 'cooldown' && fastDist < 42) {
            fastGrowlAmt = Math.pow(1 - fastDist / 42, 1.25);
          }
          A.setFastGrowl && A.setFastGrowl(fastGrowlAmt, fastone && fastone.pos);
          A.updateBirdsong && A.updateBirdsong(simDt, player.pos, player.indoor, world.HALF, !!verNow.extBirdsong, birdDisturbed && !!verNow.birdFade);
          A.setEnvHum && A.setEnvHum(verNow.envShake && !A.still ? (player.envProx || 0) : 0);
          // the ground trembles when he's right on top of you
          if (d < 35 && !A.still) player.shake = Math.max(player.shake, Math.pow(1 - d / 35, 1.5) * 0.3);
          if (siren.state === 'hunt') A.playMusic('chase', 1);
          else A.playMusic('explore', 4);
          A.intensity = Math.min(1, near * 0.7 + ((siren.state === 'investigate' || siren.state === 'investigate_breach') ? 0.4 : siren.state === 'search' ? 0.5 : 0));
          A.setHeartbeat(siren.state === 'wander' ? near * 0.5 : Math.max(0.35, near));

          // Log coordinate + camera view vector frames for Ghost Match Replay (persisted on pause/end/unload to avoid frame hitches)
          replaySampleAccum += simDt;
          if (replaySampleAccum >= REPLAY_SAMPLE_SEC) {
            replaySampleAccum = 0;
            recordReplayFrame(false);
          }
        }
      }
    } else if (state === 'berserk_timeout') {
      updateBerserkTimeout(dt);
    } else if (state === 'dying') {
      updateDying(dt);
      world.update(dt, gameTime, { still: true, enabled: !!V().forestBirds });
    } else if (cutscene) {
      A.setReverbZone && A.setReverbZone(false, false);
      const sb = $('skip-bar');
      const skipFill = sb && (sb.firstElementChild || sb.firstChild);
      // hold space (or touch) to skip — in co-op intro, all players must agree
      if (state === 'opening') {
        const coopVote = isCoopCutSkipVoteNeeded();
        if (_cutSkipLocalVoted && coopVote) {
          if (skipFill && skipFill.style) skipFill.style.width = '100%';
          updateCutSkipUI();
        } else if (player && (player.keys.Space || LO.touchHold || LO.gamepadHold)) {
          skipHeld += dt;
          if (skipFill && skipFill.style) skipFill.style.width = Math.min(100, skipHeld / 1.2 * 100) + '%';
          if (skipHeld > 1.2) {
            if (coopVote) {
              skipHeld = 0;
              _cutSkipLocalVoted = true;
              if (Net && Net.isHost && Net.isHost()) {
                hostRegisterCutSkipVote((Net && Net.localId) || 'host');
              } else if (Net && Net.isClient && Net.isClient() && Net.sendToHost) {
                if (_cutSkipVoteTotal < 2) _cutSkipVoteTotal = getCutSkipEligibleIds().length;
                if (_cutSkipVoteCount < 1) _cutSkipVoteCount = 1;
                Net.sendToHost({ type: 'cut_skip' });
                updateCutSkipUI();
              }
            } else {
              A.stopVoices();
              if (Net && Net.isClient && Net.isClient() && Net.sendToHost) {
                Net.sendToHost({ type: 'cut_skip' });
              }
              if (cutscene && cutscene.finish) cutscene.finish();
              return;
            }
          }
        } else if (skipHeld) {
          skipHeld = 0;
          if (skipFill && skipFill.style) skipFill.style.width = '0';
        }
      }
      if (cutscene) cutscene.update(dt);
      if (!cutscene || (state !== 'opening' && state !== 'ending')) return;
      A.setSubMode && A.setSubMode('mode-cutscene');
      if (world && world.updateWind) world.updateWind(dt, 0.5, camera.position, gameTime);
      const skipCull = !!(cutCtx && cutCtx.skipWorldCull);
      const skipLamps = !!(cutCtx && cutCtx.skipWorldLamps);
      if (world) {
        _worldUpdateOpts.pos = camera.position;
        _worldUpdateOpts.disturbed = false;
        _worldUpdateOpts.still = false;
        _worldUpdateOpts.enabled = !!V().forestBirds;
        _worldUpdateOpts.threats = null;
        _worldUpdateOpts.onScatter = null;
        _worldUpdateOpts.skipPineCull = skipCull;
        _worldUpdateOpts.skipFenceCull = skipCull;
        _worldUpdateOpts.skipLamps = skipLamps;
        world.update(dt, gameTime += dt, _worldUpdateOpts);
        _worldUpdateOpts.skipPineCull = false;
        _worldUpdateOpts.skipFenceCull = false;
        _worldUpdateOpts.skipLamps = false;
      }
    } else if (state === 'spectate') {
      gameTime += dt;
      LO.ambush.now = gameTime;
      const isCoop = !!(Net && Net.isCoop());
      const isClient = !!(Net && Net.isClient());
      let hasRemoteBeam = false;
      if (isCoop) {
        syncRemotePlayersRoster();
        _coopPlayers.length = 0;
        remotePlayers.forEach((rp, id) => {
          const st = Net.remoteStates && Net.remoteStates.get(id);
          if (st) rp.applyNetState(st);
          const np = Net.getPlayer ? Net.getPlayer(id) : null;
          if (np && np.alive === false) rp.alive = false;
          syncHideSpotOccupation(id, rp.hidden && rp.alive !== false, rp.hideSpotIdx, rp);
          rp.update(dt, camera ? camera.position : null);
          if (rp.alive !== false && !rp.downed) {
            _coopPlayers.push(rp);
            if (rp.flashOn && !rp.hidden) hasRemoteBeam = true;
          }
        });
        if (_coopPlayers.length === 0 && player) _coopPlayers.push(player);
        updateRemoteLightPool(camera ? camera.position : null);
        updateRemoteRocks(dt);
      } else {
        updateRemoteLightPool(null);
      }
      const specEntLock = isEntityLockoutActive();
      LO.entityLockout = specEntLock;
      if (isClient) {
        if (siren) siren.applyNetState(lastWorldSnap ? lastWorldSnap.siren : null, dt, camera ? camera.position : null);
        if (moths && !specEntLock) moths.applyNetSync(lastWorldSnap ? lastWorldSnap.moths : null, null, hasRemoteBeam, camera, gameTime);
      } else {
        if (siren) siren.update(dt, isCoop ? _coopPlayers : player, gameTime);
        if (moths && !specEntLock) moths.update(dt, isCoop ? _coopPlayers : player, camera, gameTime);
        // Keep co-op waves advancing for surviving clients if the host is dead/spectating (unless entity lockout is active).
        if (Net && Net.isHost() && !specEntLock && _coopPlayers.length > 1) {
          if (fastone && V().fastone && !(LO.admin && LO.admin.noFastOne) && !LO.ambush.active && LO.ambush.now >= LO.ambush.gapUntil) {
            if (fastone.cooldown > 0) fastone.cooldown = Math.max(0, fastone.cooldown - dt);
            else {
              fastone.timer -= dt;
              if (fastone.timer <= 0) {
                Net.broadcast({ type: 'fast_wave' });
                fastone.timer = 135 + Math.random() * 45;
                fastone.cooldown = 35;
              }
            }
          }
          if (sneaky && V().sneaky && !(LO.admin && LO.admin.noSneaky) && !LO.ambush.active && LO.ambush.now >= LO.ambush.gapUntil) {
            sneaky.timer -= dt;
            if (sneaky.timer <= 0) {
              Net.broadcast({ type: 'sneaky_wave' });
              sneaky.timer = 150 + Math.random() * 60;
            }
          }
        }
      }
      if (Net && Net.isHost()) {
        netSyncAccum += dt;
        if (netSyncAccum >= SYNC_INTERVAL) {
          netSyncAccum = 0;
          broadcastHostWorldSnap();
        }
      }
      if (spectateFreePos && camera) {
        remotePlayers.forEach(rp => { if (rp.firstPersonHidden) rp.firstPersonHidden = false; });
        camera.position.set(spectateFreePos.x, spectateFreePos.y, spectateFreePos.z);
        camera.lookAt(spectateFreePos.lookX, spectateFreePos.lookY, spectateFreePos.lookZ);
        const verNow = V();
        if (A.setReverbZone) {
          if (verNow.reverb) {
            const specIn = !!(world && world.isIndoor && world.isIndoor(spectateFreePos));
            const specFor = !!(world && world.isForest && world.isForest(spectateFreePos) && !specIn);
            A.setReverbZone(specIn, specFor);
          } else A.setReverbZone(false, false);
        }
        if (world) {
          _worldUpdateOpts.pos = spectateFreePos;
          _worldUpdateOpts.disturbed = false;
          _worldUpdateOpts.still = false;
          _worldUpdateOpts.enabled = !!verNow.forestBirds;
          _worldUpdateOpts.threats = null;
          _worldUpdateOpts.onScatter = null;
          world.update(dt, gameTime, _worldUpdateOpts);
        }
      } else {
        const spectateMeta = (spectateId && Net && Net.getPlayer) ? Net.getPlayer(spectateId) : null;
        const spectateConnected = !!(
          spectateMeta &&
          !spectateMeta.left &&
          !spectateMeta.hiddenAdmin &&
          spectateMeta.alive !== false &&
          (!Net.isHost || !Net.isHost() || (Net.conns && Net.conns.has(spectateId)))
        );
        let targetRp = (spectateId && spectateConnected) ? remotePlayers.get(spectateId) : null;
        if (!spectateConnected || !targetRp || !targetRp.alive) {
          if (targetRp) targetRp.firstPersonHidden = false;
          const alive = (Net && Net.getLivingConnectedPlayers)
            ? Net.getLivingConnectedPlayers().filter(p => p.id !== Net.localId)
            : (Net ? Net.players.filter(p => p.alive !== false && !p.left && !p.hiddenAdmin && p.id !== Net.localId) : []);
          if (alive.length > 0) {
            spectateId = alive[0].id;
            targetRp = remotePlayers.get(spectateId);
            lastSpecLabelText = '';
            updateSpectateLabel();
          } else {
            if (spectateId && remotePlayers.has(spectateId)) {
              remotePlayers.get(spectateId).firstPersonHidden = false;
            }
            spectateId = null;
            targetRp = null;
            if (Net && Net.isHost && Net.isHost()) checkMatchOver();
          }
        }
        remotePlayers.forEach((rp, id) => {
          if (id !== spectateId && rp.firstPersonHidden) rp.firstPersonHidden = false;
        });
        if (targetRp && camera) {
          targetRp.firstPersonHidden = !!spectateFirstPerson;
          if (spectateFirstPerson) {
            const eyeY = targetRp.pos.y + 1.62 - (targetRp.crouch || 0) * 0.42;
            camera.position.set(targetRp.pos.x, eyeY, targetRp.pos.z);
            camera.rotation.order = 'YXZ';
            camera.rotation.set(targetRp.pitch || 0, targetRp.yaw || 0, 0);
          } else {
            const yaw = targetRp.yaw || 0;
            const behindX = targetRp.pos.x + Math.sin(yaw) * 3.2;
            const behindZ = targetRp.pos.z + Math.cos(yaw) * 3.2;
            _specTarget.set(behindX, targetRp.pos.y + 2.1, behindZ);
            camera.position.lerp(_specTarget, Math.min(1, dt * 12));
            camera.lookAt(targetRp.pos.x, targetRp.pos.y + 1.45, targetRp.pos.z);
          }
          const verNow = V();
          if (A.setReverbZone) {
            if (verNow.reverb) {
              const specIn = !!(world && world.isIndoor && world.isIndoor(targetRp.pos));
              const specFor = !!(world && world.isForest && world.isForest(targetRp.pos) && !specIn);
              A.setReverbZone(specIn, specFor);
            } else A.setReverbZone(false, false);
          }
          if (world) {
            _worldUpdateOpts.pos = targetRp.pos;
            _worldUpdateOpts.disturbed = false;
            _worldUpdateOpts.still = false;
            _worldUpdateOpts.enabled = !!verNow.forestBirds;
            _worldUpdateOpts.threats = null;
            _worldUpdateOpts.onScatter = null;
            world.update(dt, gameTime, _worldUpdateOpts);
          }
        }
      }
      if (siren && camera) {
        const dSpec = Math.hypot(siren.pos.x - camera.position.x, siren.pos.z - camera.position.z);
        const nearSpec = Math.max(0, 1 - dSpec / 70);
        if (siren.state === 'hunt') A.playMusic('chase', 1);
        else A.playMusic('explore', 4);
        A.setHeartbeat(siren.state === 'wander' ? nearSpec * 0.5 : Math.max(0.35, nearSpec));
      }
      coopHudAccum += dt;
      if (coopHudAccum >= 0.2) {
        coopHudAccum = 0;
        updateSpectateLabel();
        updateCoopTeamHUD();
      }
      updateMissionUI();
      updateBerserkVisualFX(dt);
      updateStormState(dt, true);
    } else if (state === 'replay') {
      A.setReverbZone && A.setReverbZone(false, false);
      A.setSubMode && A.setSubMode('');
      clearBerserkChroma();
      updateGhostReplay(dt);
    } else if (state !== 'play') {
      A.setReverbZone && A.setReverbZone(false, false);
      A.setSubMode && A.setSubMode('');
      A.setRain && A.setRain(0, false, 0.12);
      clearBerserkChroma();
    }

    if (LO.admin && LO.admin.update) LO.admin.update(dt);

    if (world && world.sky) { world.sky.position.copy(camera.position); world.stars.position.copy(camera.position); }
    if (state === 'dead') {
      if (deathShown && V().deathRoom && isGlReady()) {
        try {
          deathRoom.update(dt, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), A.deathMusicTime());
          deathRoom.render(renderer);
        } catch (err) { console.error('[deathRoom] render error:', err); }
      }
    } else if (state !== 'credits') {
      safeRender();
    }
    if (pendingCapture) capturePhoto();
    updateFlashStrobe(dt);

    // 3D audio listener & directional subtitle tracker follow the camera
    camera.getWorldDirection(fwd);
    upv.set(0, 1, 0).applyQuaternion(camera.quaternion);
    A.setListener(camera.position, fwd, upv);
    updateAfkTracker(dt);
    if (Net && Net.isCoop() && Net.updateVoiceProximity) {
      const inCutscene = (state === 'opening' || state === 'ending' || state === 'credits' || state === 'loading' || state === 'dying' || state === 'dead' || state === 'replay' || !!cutscene);
      const inWorld = !inCutscene && (state === 'play' || state === 'spectate');
      Net.updateVoiceProximity(
        camera ? camera.position : null,
        id => {
          const rp = remotePlayers.get(id);
          if (!rp) return null;
          _voiceRemotePos.copy(rp.pos);
          return _voiceRemotePos;
        },
        inWorld,
        inCutscene
      );
      voiceUiAccum += dt;
      if (voiceUiAccum >= 0.12) {
        voiceUiAccum = 0;
        updateVoiceUI();
        if (Net.inGame) updateCoopTeamHUD();
      }
    }
    updateMicCalibratorUI(dt);
    LO.TVFX.update(dt);
    if (S.dynamicRes !== false && state === 'play' && !_isSoftwareGl && renderer) {
      updateDynamicRes(dt);
    }
    if (S.showFps) {
      fpsAcc += dt; fpsFrames++;
      if (fpsAcc > 0.5) { $('fps').textContent = Math.round(fpsFrames / fpsAcc) + ' FPS'; fpsAcc = 0; fpsFrames = 0; }
    }
  }

  let _dynScaleMult = 1.0, _dynAcc = 0, _dynFrames = 0, _dynHighSec = 0, _dynCooldown = 2.0;
  function updateDynamicRes(dt) {
    if (!dt || dt <= 0 || dt > 0.25) return;
    if (_dynCooldown > 0) { _dynCooldown -= dt; return; }
    _dynAcc += dt;
    _dynFrames++;
    if (_dynAcc < 1.0) return;
    const avgFps = _dynFrames / _dynAcc;
    _dynAcc = 0;
    _dynFrames = 0;
    const lowThresh = (S.quality === 'high' || S.quality === 'ultra') ? 34 : 42;
    let next = _dynScaleMult;
    if (avgFps < lowThresh && _dynScaleMult > 0.55) {
      _dynHighSec = 0;
      next = Math.max(0.55, +(Math.round((_dynScaleMult - 0.08) * 100) / 100));
    } else if (avgFps >= 56 && _dynScaleMult < 1.0) {
      _dynHighSec += 1.0;
      if (_dynHighSec >= 3.0) {
        _dynHighSec = 0;
        next = Math.min(1.0, +(Math.round((_dynScaleMult + 0.05) * 100) / 100));
      }
    } else {
      _dynHighSec = 0;
    }
    if (next !== _dynScaleMult) {
      _dynScaleMult = next;
      _dynCooldown = 1.8;
      const rawDpr = window.devicePixelRatio || 1;
      const maxDpr = LO.isTouch ? 1.0 : (S.quality === 'ultra' ? 1.25 : 1.0);
      const capPr = (S.quality === 'potato' || S.quality === 'low') ? Math.min(rawDpr, 1.0) : Math.min(rawDpr, maxDpr);
      const scaleVal = Number(S.renderScale) || 1;
      const pr = Math.max(0.35, Math.min(maxDpr, capPr * scaleVal * _dynScaleMult));
      renderer.setPixelRatio(pr);
      renderer.setSize(Math.max(1, window.innerWidth || 1280), Math.max(1, window.innerHeight || 720), false);
    }
  }

  // ============================================================
  //  BOOT
  // ============================================================
  function wireMenus() {
    document.body.addEventListener('click', e => {
      const stab = e.target.closest('#settings-tabs button[data-stab]');
      if (stab) { A.click(true); setSettingsTab(stab.dataset.stab); return; }
      const bptab = e.target.closest('#bp-tabs button[data-bptab]');
      if (bptab) { A.click(true); setBestiaryTab(bptab.dataset.bptab); return; }
      const b = e.target.closest('button[data-action]');
      if (!b) return;
      A.click(true);
      const act = b.dataset.action;
      const inPause = state === 'paused' || coopMenuOpen || !!b.closest('#pause');
      switch (act) {
        case 'play':
          openPanel('solo-setup', 'title');
          break;
        case 'solo-start':
          LO.activeRunMods = getEffectiveSoloModifiers();
          startGame(false);
          break;
        case 'multiplayer':
          mpActiveTab = 'join';
          openPanel('coop-join', 'title');
          break;
        case 'coop-host':
          if (LO.Net && LO.Net.host) {
            const passInp = $('coop-host-password');
            const roomNameInp = $('coop-host-room-name');
            const hostStatus = $('coop-host-status');
            const rawPass = passInp ? String(passInp.value || '') : '';
            if (mpHostPassRequired && !rawPass.trim()) {
              if (hostStatus) {
                hostStatus.textContent = 'Enter a room password or select No Password.';
                hostStatus.classList.add('err');
              }
              if (passInp) passInp.focus();
              break;
            }
            if (hostStatus) { hostStatus.textContent = ''; hostStatus.classList.remove('err'); }
            const nameEl = document.getElementById('coop-name-join') || document.getElementById('coop-name-lobby');
            const rawName = nameEl ? nameEl.value : loadSavedCallsign();
            const clean = saveCallsign(rawName);
            syncCallsignInputs(clean);
            stopMpRoomsPoll();
            openPanel('coop-lobby', 'title');
            LO.Net.host(clean, LO.settings && LO.settings.gameVersion, {
              visibility: mpHostVisibility,
              password: mpHostPassRequired ? rawPass : '',
              roomName: roomNameInp ? roomNameInp.value : '',
              modifiers: getEffectiveHostModifiers(),
            }).catch(() => {});
          }
          break;
        case 'coop-connect':
          if (mpRoomsHooks && mpRoomsHooks.connectByCode) {
            const codeEl = document.getElementById('coop-code-input');
            mpRoomsHooks.connectByCode(codeEl ? codeEl.value : '', '', true);
          } else if (LO.Net && LO.Net.join) {
            const codeEl = document.getElementById('coop-code-input');
            const nameEl = document.getElementById('coop-name-join');
            const code = codeEl ? codeEl.value : '';
            const rawName = nameEl ? nameEl.value : loadSavedCallsign();
            const clean = saveCallsign(rawName);
            syncCallsignInputs(clean);
            LO.Net.join(code, clean).then(res => {
              syncCallsignInputs(clean);
              if (!res || !res.inGame) openPanel('coop-lobby', 'title');
            }).catch(() => {});
          }
          break;
        case 'coop-start':
          if (LO.Net && LO.Net.isHost()) {
            startCoopRunHost();
          }
          break;
        case 'coop-leave':
        case 'coop-cancel':
          if (LO.Net && LO.Net.leave) LO.Net.leave();
          resetAfkActivity();
          clearChatLogs();
          updateVoiceUI();
          restoreLocalVersion();
          closePanel();
          break;
        case 'bestiary':
          bestiaryTab = 'bestiary';
          openPanel('bestiary', inPause ? 'pause' : 'title');
          break;
        case 'progress':
          closeRunSummary();
          if (state === 'credits') goTitle();
          bestiaryTab = 'progress';
          openPanel('bestiary', inPause ? 'pause' : 'title');
          break;
        case 'run-summary':
          openRunSummary(null, state);
          break;
        case 'close-summary':
          closeRunSummary();
          break;
        case 'settings': settingsTab = 'all'; openPanel('settings', inPause ? 'pause' : 'title'); break;
        case 'touch-layout':
          if (LO.touchEditor && LO.touchEditor.open) {
            if (b.closest('#settings')) closePanel();
            LO.touchEditor.open();
          }
          break;
        case 'toggle-fullscreen':
          if (LO.toggleFullscreen) LO.toggleFullscreen();
          break;
        case 'install-app':
          if (LO.pwa && LO.pwa.install) LO.pwa.install();
          break;
        case 'graphics': openPanel('graphics', inPause ? 'pause' : 'title'); break;
        case 'audio': openPanel('audio', inPause ? 'pause' : 'title'); break;
        case 'updates': openPanel('updates', 'title'); break;
        case 'credits-panel': settingsTab = 'credits'; openPanel('settings', inPause ? 'pause' : 'title'); break;
        case 'versions': openPanel('versions', 'title'); break;
        case 'back': closePanel(); break;
        case 'resume':
          if (LO.touchEditor && LO.touchEditor.isOpen && LO.touchEditor.isOpen()) LO.touchEditor.close();
          resume();
          break;
        case 'retry':
          closeRunSummary();
          if (LO.activeRunMods && LO.activeRunMods.hardcore) break;
          if (Net && Net.isCoop() && Net.isHost()) {
            startCoopRunHost();
          } else {
            startGame(true);
          }
          break;
        case 'replay': startGhostReplay(); break;
        case 'quit': closeRunSummary(); ui.fadeOut(0.6); setTimeout(goTitle, 650); break;
      }
    });
    let _f9SpamTimes = [];
    window.addEventListener('keydown', e => {
      if (e.ctrlKey && e.shiftKey && e.code === 'F9' && state !== 'gate') {
        e.preventDefault();
        const isVerifiedAdm = !!(LO.isTesting && LO.AdminAuth && LO.AdminAuth.getToken() && LO.admin);
        if (!isVerifiedAdm && !e.repeat && _acBridge && _acBridge.flagExternalAttempt) {
          const nowTs = Date.now();
          _f9SpamTimes = _f9SpamTimes.filter(t => (nowTs - t) <= 6000);
          _f9SpamTimes.push(nowTs);
          if (_f9SpamTimes.length >= 5) {
            if (adminAuthOpen) closeAdminAuthModal(true);
            _acBridge.flagExternalAttempt(
              'ADMIN_PANEL_SPAM',
              `Rapid Ctrl+Shift+F9 spam (${_f9SpamTimes.length}x in 6s)`,
              2.4,
              player
            );
            return;
          }
        }
        if (adminAuthOpen) {
          closeAdminAuthModal(true);
        } else if (isVerifiedAdm) {
          ensureAdminInit();
          LO.admin.toggle(state);
        } else {
          const pausedNow = state === 'paused' || coopMenuOpen;
          openAdminAuthModal(pausedNow ? 'pause' : state === 'play' ? 'play' : 'title');
        }
        return;
      }
      if (adminAuthOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closeAdminAuthModal(true);
        }
        return;
      }
      if (chatOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closeChat(state === 'play');
        }
        return;
      }
      if (bmtNoteOpen) {
        const interactKey = (S.keybinds && S.keybinds.interact) || 'KeyE';
        if ((e.code === 'Escape' || e.code === 'KeyE' || e.code === interactKey) && !e.repeat) {
          e.preventDefault();
          e.stopImmediatePropagation();
          closeBmtNote(true);
        }
        return;
      }
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      if (state === 'replay') {
        if (e.code === 'Escape') {
          e.preventDefault();
          exitGhostReplay();
          return;
        }
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          if (replayData && replayTime >= replayData.duration) replayTime = 0;
          replayPlaying = !replayPlaying;
          syncReplayControlsUI();
          return;
        }
        if (e.code === 'KeyV' && !e.repeat) {
          e.preventDefault();
          replayFirstPerson = !replayFirstPerson;
          const snap = sampleReplayAt(replayTime);
          if (snap) applyReplayFrame(snap, 0.016, true);
          syncReplayControlsUI();
          return;
        }
        if (e.code === 'KeyF' && !e.repeat) {
          e.preventDefault();
          replaySpeed = replaySpeed === 1 ? 2 : replaySpeed === 2 ? 4 : 1;
          syncReplayControlsUI();
          return;
        }
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          replayTime = Math.max(0, replayTime - 2);
          const snap = sampleReplayAt(replayTime);
          if (snap) applyReplayFrame(snap, 0.016, true);
          syncReplayControlsUI();
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          const dur = replayData ? replayData.duration : 0;
          replayTime = Math.min(dur, replayTime + 2);
          const snap = sampleReplayAt(replayTime);
          if (snap) applyReplayFrame(snap, 0.016, true);
          syncReplayControlsUI();
          return;
        }
      }
      if (!activeKeybindCleanup && state !== 'gate' && Net && e.code === (S.toggleVoiceKey || 'KeyX') && !e.repeat) {
        e.preventDefault();
        A.init && A.init();
        if (Net.toggleMicMute) {
          Net.toggleMicMute().then(() => {
            updateVoiceUI();
            if (state === 'play' || state === 'spectate') {
              showHint(Net.micMuted ? 'Microphone muted' : 'Microphone live', 1400);
            }
          });
        }
        return;
      }
      if (Net && Net.isCoop() && (state === 'play' || state === 'spectate') && !coopMenuOpen && !(LO.admin && LO.admin.open)) {
        if ((e.code === 'KeyT' || e.code === 'Enter') && !e.repeat) {
          e.preventDefault();
          openChat();
          return;
        }
      }
      if (state === 'dead' && deathShown && V().deathRoom && V().v285 && deathRoom && (e.code === 'KeyV' || e.code === 'Digit4') && !e.repeat) {
        e.preventDefault();
        deathRoom.toggleArchiveTape();
        syncDeathArchiveHint();
        return;
      }
      if (e.code === 'KeyH' && state === 'play' && !(LO.admin && LO.admin.open)) useHint();
      if (e.code === 'Escape') {
        if (LO.admin && LO.admin.open) { LO.admin.closePanel(); return; }
        if ((state === 'paused' || coopMenuOpen) && $('pause').classList.contains('active')) resume();
        else if (document.querySelector('.panel-screen.active')) closePanel();
        else if ((state === 'play' || state === 'spectate') && !coopMenuOpen) pause();
      }
    });
    window.addEventListener('keydown', onAfkUserInput, { passive: true });
    window.addEventListener('keyup', onAfkUserInput, { passive: true });
    window.addEventListener('mousedown', onAfkUserInput, { passive: true });
    window.addEventListener('touchstart', onAfkUserInput, { passive: true });
    window.addEventListener('wheel', onAfkUserInput, { passive: true });
    window.addEventListener('input', onAfkUserInput, { passive: true });
    window.addEventListener('mousemove', e => {
      const dx = Math.abs(e.movementX || 0) + (afkMouseX !== null ? Math.abs(e.clientX - afkMouseX) : 0);
      const dy = Math.abs(e.movementY || 0) + (afkMouseY !== null ? Math.abs(e.clientY - afkMouseY) : 0);
      afkMouseX = e.clientX;
      afkMouseY = e.clientY;
      if (dx > 0 || dy > 0) onAfkUserInput();
    }, { passive: true });
    const rpPlay = $('replay-play-btn');
    if (rpPlay) rpPlay.addEventListener('click', () => {
      A.click(true);
      if (replayData && replayTime >= replayData.duration) replayTime = 0;
      replayPlaying = !replayPlaying;
      syncReplayControlsUI();
    });
    const rpSpeed = $('replay-speed-btn');
    if (rpSpeed) rpSpeed.addEventListener('click', () => {
      A.click(true);
      replaySpeed = replaySpeed === 1 ? 2 : replaySpeed === 2 ? 4 : 1;
      syncReplayControlsUI();
    });
    const rpCam = $('replay-cam-btn');
    if (rpCam) rpCam.addEventListener('click', () => {
      A.click(true);
      replayFirstPerson = !replayFirstPerson;
      const snap = sampleReplayAt(replayTime);
      if (snap) applyReplayFrame(snap, 0.016, true);
      syncReplayControlsUI();
    });
    const rpExit = $('replay-exit-btn');
    if (rpExit) rpExit.addEventListener('click', () => {
      A.click(true);
      exitGhostReplay();
    });
    const rpScrub = $('replay-scrub');
    if (rpScrub) rpScrub.addEventListener('input', () => {
      replayTime = parseFloat(rpScrub.value) || 0;
      replayPlaying = false;
      const snap = sampleReplayAt(replayTime);
      if (snap) applyReplayFrame(snap, 0.016, true);
      syncReplayControlsUI();
    });
    const authForm = $('adm-auth-form');
    const authClose = $('adm-auth-close');
    const authCancel = $('adm-auth-cancel');
    const authModal = $('admin-auth-modal');
    if (authClose) authClose.addEventListener('click', () => { A.click(true); closeAdminAuthModal(true); });
    if (authCancel) authCancel.addEventListener('click', () => { A.click(true); closeAdminAuthModal(true); });
    if (authModal) authModal.addEventListener('click', e => { if (e.target === authModal) closeAdminAuthModal(true); });
    if (authForm) {
      authForm.addEventListener('submit', async e => {
        e.preventDefault();
        const inp = $('adm-auth-input');
        const err = $('adm-auth-error');
        const btn = $('adm-auth-submit');
        const password = inp ? inp.value : '';
        if (!password) {
          if (err) err.textContent = 'Enter the admin password.';
          if (inp) inp.focus();
          return;
        }
        if (err) err.textContent = '';
        if (btn) { btn.disabled = true; btn.textContent = 'VERIFYING...'; }
        try {
          const res = await fetch('/api/admin-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password }),
            cache: 'no-store',
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json || !json.authorized || !json.token) {
            if (err) err.textContent = (json && json.error) || 'Invalid admin password.';
            if (btn) { btn.disabled = false; btn.textContent = 'VERIFY'; }
            if (inp) { inp.value = ''; inp.focus(); }
            return;
          }
          if (_acBridge && _acBridge.grantAdminSession) _acBridge.grantAdminSession(json.token);
          if (LO.AdminAuth && LO.AdminAuth.set) LO.AdminAuth.set(json.token);
          if (LO.Net && LO.Net.verifyAdminProofToHost) LO.Net.verifyAdminProofToHost();
          const returnCtx = adminAuthReturn;
          closeAdminAuthModal(false);
          ensureAdminInit();
          if (LO.admin && LO.admin.openPanel) LO.admin.openPanel(returnCtx);
        } catch (ex) {
          if (err) err.textContent = 'Failed to reach /api/admin-auth.';
          if (btn) { btn.disabled = false; btn.textContent = 'VERIFY'; }
        }
      });
    }
    const matchIdBtn = $('coop-match-id');
    if (matchIdBtn) matchIdBtn.addEventListener('click', e => { e.stopPropagation(); copyMatchIdToClipboard(matchIdBtn); });
    const pauseMatchBtn = $('pause-match-id');
    if (pauseMatchBtn) pauseMatchBtn.addEventListener('click', e => { e.stopPropagation(); copyMatchIdToClipboard(pauseMatchBtn); });
    $('hint-btn').addEventListener('click', e => { e.stopPropagation(); useHint(); });
    const mapBadge = $('map-hud-badge');
    if (mapBadge) mapBadge.addEventListener('click', e => { e.stopPropagation(); if (player) player.toggleMap(); });
    const mapClose = $('map-close-btn');
    if (mapClose) mapClose.addEventListener('click', e => { e.stopPropagation(); if (player) player.toggleMap(false); });
    const wireItemSlot = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', e => { e.stopPropagation(); if (state === 'play' && player) fn(); });
    };
    wireItemSlot('slot-bat', () => player.selectItem && player.selectItem('battery'));
    wireItemSlot('slot-bnd', () => player.selectItem && player.selectItem('bandage'));
    wireItemSlot('slot-flr', () => player.selectItem && player.selectItem('flare'));
    wireItemSlot('slot-nvg', () => player.toggleNvg && player.toggleNvg());
    wireItemSlot('slot-trk', () => player.triggerTracker && player.triggerTracker());
    wireItemSlot('slot-adr', () => player.useAdrenalineShot && player.useAdrenalineShot());
    wireItemSlot('slot-rck', () => player.throwRock && player.throwRock());
    const secretDot = $('v1-secret-dot');
    if (secretDot) {
      secretDot.addEventListener('click', e => {
        e.stopPropagation();
        if (state === 'play' || state === 'paused' || state === 'spectate') return;
        if (LO.isTesting && LO.AdminAuth && LO.AdminAuth.getToken() && LO.admin) {
          ensureAdminInit();
          LO.admin.toggle(state);
        } else {
          openAdminAuthModal('title');
        }
      });
    }
    const nvgFlashBtn = $('nvg-flash-btn');
    if (nvgFlashBtn) {
      nvgFlashBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (state === 'play' && player && player.triggerNvgFlash) player.triggerNvgFlash();
      });
    }
    window.addEventListener('resize', applyDisplay);
    let fsToastTimer = null;
    const isStandalone = () => !!(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
    const getFsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const canFs = () => {
      const el = document.documentElement;
      return !!(el && (el.requestFullscreen || el.webkitRequestFullscreen));
    };
    const showFsToast = msg => {
      let el = document.getElementById('fs-toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'fs-toast';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      el.classList.add('show');
      if (fsToastTimer) clearTimeout(fsToastTimer);
      fsToastTimer = setTimeout(() => el.classList.remove('show'), 4200);
    };
    const syncFsButtons = () => {
      const active = !!(getFsEl() || isStandalone());
      const label = isStandalone() ? 'FULLSCREEN ON' : active ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
      document.querySelectorAll('[data-action="toggle-fullscreen"]').forEach(btn => {
        btn.textContent = label;
      });
    };
    const enterFullscreen = silent => {
      if (getFsEl() || isStandalone()) { syncFsButtons(); return; }
      const el = document.documentElement;
      if (!canFs()) {
        if (!silent) {
          const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
          showFsToast(isIOS ? 'iPhone blocks web fullscreen — tap Share → Add to Home Screen for true fullscreen.' : 'Fullscreen is not supported by this browser.');
        }
        return;
      }
      try {
        const req = el.requestFullscreen
          ? el.requestFullscreen({ navigationUI: 'hide' }).catch(() => el.requestFullscreen())
          : Promise.resolve(el.webkitRequestFullscreen());
        if (req && typeof req.then === 'function') {
          req.then(() => { syncFsButtons(); applyDisplay(); }).catch(() => {
            if (!silent) showFsToast('Fullscreen blocked — try tapping again or Add to Home Screen.');
          });
        }
        if (LO.isTouch) { try { window.scrollTo(0, 1); } catch (_) {} }
      } catch (_) {
        if (!silent) showFsToast('Fullscreen blocked — try Add to Home Screen.');
      }
    };
    const toggleFullscreen = () => {
      if (isStandalone()) {
        showFsToast('Already running in Home Screen fullscreen.');
        return;
      }
      if (getFsEl()) {
        try {
          if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } catch (_) {}
      } else {
        enterFullscreen(false);
      }
    };
    LO.toggleFullscreen = toggleFullscreen;
    LO.enterFullscreen = enterFullscreen;
    document.addEventListener('fullscreenchange', () => { syncFsButtons(); applyDisplay(); });
    document.addEventListener('webkitfullscreenchange', () => { syncFsButtons(); applyDisplay(); });
    const tryAutoFs = () => {
      if (LO.settings && LO.settings.autoFullscreen && !getFsEl() && !isStandalone()) {
        enterFullscreen(true);
      }
    };
    document.addEventListener('pointerdown', tryAutoFs, { capture: true, passive: true });
    document.addEventListener('touchend', tryAutoFs, { capture: true, passive: true });
    syncFsButtons();
    if (LO.events && typeof LO.events.addEventListener === 'function') {
      LO.events.addEventListener('settings', e => {
        applyDisplay();
        _lastSlotOrderSig = '';
        applyItemSlotOrder();
        syncFsButtons();
        if (e && e.detail && e.detail.key === 'autoFullscreen' && e.detail.value) {
          enterFullscreen(false);
        }
      });
      LO.events.addEventListener('gear-updated', () => {
        if (LO.refreshItemCaps) LO.refreshItemCaps();
        if (player && player.refreshGearCache) player.refreshGearCache();
      });
      LO.events.addEventListener('progression-updated', () => {
        _nvgUnlockedCache = !!(LO.Settings && LO.Settings.isNvgUnlocked && LO.Settings.isNvgUnlocked());
        _lastSlotOrderSig = '';
        applyItemSlotOrder();
      });
    }
    if (window.LO && LO.Net) {
      const codeDisplay = document.getElementById('coop-room-code');
      const rosterEl = document.getElementById('coop-roster');
      const lobbyStatus = document.getElementById('coop-lobby-status');
      const joinStatus = document.getElementById('coop-join-status');
      const startBtn = document.getElementById('coop-start-btn');
      const copyBtn = document.getElementById('coop-copy-btn');
      const joinNameInput = document.getElementById('coop-name-join');
      const lobbyNameInput = document.getElementById('coop-name-lobby');

      const savedCallsign = loadSavedCallsign();
      if (savedCallsign) {
        syncCallsignInputs(savedCallsign);
        LO.Net.localName = LO.Net.sanitizeName ? LO.Net.sanitizeName(savedCallsign, 0) : savedCallsign;
      }

      const wireCallsignInput = el => {
        if (!el) return;
        const onInput = () => {
          const clean = saveCallsign(el.value);
          syncCallsignInputs(clean, el);
          if (LO.Net.setLocalName) LO.Net.setLocalName(clean);
        };
        el.addEventListener('input', onInput);
        el.addEventListener('change', () => {
          const clean = saveCallsign(el.value);
          el.value = clean;
          syncCallsignInputs(clean, el);
          if (LO.Net.setLocalName) LO.Net.setLocalName(clean);
        });
      };
      wireCallsignInput(joinNameInput);
      wireCallsignInput(lobbyNameInput);

      LO.Net.onStatus = (msg, isErr) => {
        [lobbyStatus, joinStatus].forEach(el => {
          if (!el) return;
          el.textContent = msg || '';
          el.classList.toggle('err', !!isErr);
          el.style.color = '';
        });
      };

      LO.Net.onChat = msg => appendChatMessage(msg);
      LO.Net.onVoiceChange = () => updateVoiceUI();
      LO.Net.onPingUpdate = () => updatePingUI();
      LO.Net.onDataTick = () => checkAfkTimeout();
      LO.Net.checkMatchOver = () => checkMatchOver();
      LO.Net.onPlayerLeave = () => checkMatchOver();

      LO.Net.onBanListChange = () => {
        if (LO.admin && LO.admin.open && LO.admin.activeTab === 'multiplayer' && LO.admin.renderBody) {
          LO.admin.renderBody();
        }
      };

      LO.Net.onAdminLogChange = () => {
        if (LO.admin && LO.admin.open && LO.admin.activeTab === 'logs' && LO.admin.renderBody) {
          LO.admin.renderBody();
        }
      };

      LO.Net.onAutoKickChange = () => {
        if (LO.Net && LO.Net.onLobbyUpdate && LO.Net.roomCode) {
          LO.Net.onLobbyUpdate(LO.Net.players ? LO.Net.players.slice() : [], LO.Net.roomCode);
        }
        if (LO.admin && LO.admin.open && LO.admin.activeTab === 'multiplayer' && LO.admin.renderBody) {
          const bodyEl = $('adm-body');
          const ae = document.activeElement;
          const isEditing = !!(ae && bodyEl && bodyEl.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA'));
          if (!isEditing) LO.admin.renderBody();
        }
      };

      let adminBannerTimer = null;
      function showAdminAnnouncement(rawText, durationMs) {
        const clean = String(rawText || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
        if (!clean) return;
        const dur = Math.max(2000, Math.min(15000, Number(durationMs) || 5500));
        let el = document.getElementById('admin-alert-banner');
        if (!el) {
          el = document.createElement('div');
          el.id = 'admin-alert-banner';
          const kicker = document.createElement('div');
          kicker.className = 'adm-ann-kicker';
          kicker.textContent = 'ADMIN ANNOUNCEMENT';
          const bodyEl = document.createElement('div');
          bodyEl.className = 'adm-ann-text';
          el.append(kicker, bodyEl);
          document.body.appendChild(el);
        }
        const txtNode = el.querySelector('.adm-ann-text');
        if (txtNode) txtNode.textContent = clean;
        else el.textContent = clean;
        el.classList.add('show');
        clearTimeout(adminBannerTimer);
        adminBannerTimer = setTimeout(() => {
          const b = document.getElementById('admin-alert-banner');
          if (b) b.classList.remove('show');
        }, dur);
        if (A.click) A.click(true);
        appendChatMessage({
          name: 'ADMIN',
          color: '#ff6e6e',
          text: clean,
          dead: false,
        });
      }

      function teleportLocalPlayer(tx, ty, tz) {
        if (!player || !world) return;
        const x = Number.isFinite(Number(tx)) ? Number(tx) : player.pos.x;
        const z = Number.isFinite(Number(tz)) ? Number(tz) : player.pos.z;
        const yIn = Number.isFinite(Number(ty)) ? Number(ty) : (player.pos.y || 0);
        if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
        const adm = LO.admin || {};
        const finalY = adm.noclip
          ? Math.max(0.2, yIn)
          : (world.floorHeightAt ? world.floorHeightAt(x, z, yIn + 0.5) : yIn);
        player.pos.set(x, finalY, z);
        player.vel.set(0, 0, 0);
        player.onGround = true;
        player.fallPeakY = finalY;
        if (_acBridge) {
          _acBridge.grantGrace && _acBridge.grantGrace(2000);
          _acBridge.syncBaseline && _acBridge.syncBaseline(player);
        }
        if (player.applyCamera) player.applyCamera(0.016, gameTime);
        if (Net && Net.isCoop && Net.isCoop()) syncLocalPlayerNetState();
      }

      function reviveLocalPlayer(x, y, z) {
        if (!player || !world) return;
        coopTeamWiped = false;
        clearTimeout(deathTimer);
        setAdminBlind(false);
        LO.TVFX && LO.TVFX.clear && LO.TVFX.clear();
        document.body.classList.remove('spectating');
        const sb = $('spectate-bar'); if (sb) sb.classList.remove('show');
        remotePlayers.forEach(rp => { rp.firstPersonHidden = false; });
        spectateId = null;
        spectateFreePos = null;
        coopMenuOpen = false;
        hideAllScreens();
        if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
        player.alive = true;
        player.health = 100;
        player.stamina = player.maxStamina || 100;
        player.exhausted = false;
        player.windedTimer = 0;
        player.trapSlowTimer = 0;
        player.rootPinTimer = 0;
        player.silentTime = 0;
        player.silentTick = 0;
        player.calm = false;
        player.noSilent = false;
        player.adminFrozen = false;
        player.adminSpeedMult = 1;
        player.adminSpeedTimer = 0;
        player.adminInvertTimer = 0;
        player.adminNoiseTimer = 0;
        player.adminGod = false;
        if (_acBridge && _acBridge.approveAdminAction) {
          _acBridge.approveAdminAction('revive', null, player);
        }
        state = 'play';
        player.enabled = !(LO.admin && LO.admin.open);
        const dest = (Number.isFinite(Number(x)) && Number.isFinite(Number(z)))
          ? { x: Number(x), y: Number.isFinite(Number(y)) ? Number(y) : 0, z: Number(z) }
          : (world.spawn || { x: 0, y: 0, z: 0 });
        teleportLocalPlayer(dest.x, dest.y, dest.z);
        if (Net && Net.getPlayer) {
          const me = Net.getPlayer(Net.localId);
          if (me) {
            me.alive = true; me.health = 100; me.hiddenAdmin = false; Net.localHiddenAdmin = false;
            me.adminFrozen = false; me.adminSpeedMult = 1; me.adminBlind = false; me.adminGod = false; me.adminInverted = false;
          }
        }
        show('hud');
        A.silenceWorld && A.silenceWorld(false);
        A.stopDeathMusic && A.stopDeathMusic();
        A.playMusic && A.playMusic('explore', 1.5);
        A.setStillness && A.setStillness(false);
        document.body.classList.remove('still');
        updateMatchIdWatermark();
        updateCoopTeamHUD();
        if (player.enabled && !(LO.admin && LO.admin.open)) lockPointer();
        if (Net && Net.isCoop()) syncLocalPlayerNetState();
      }

      function resolvePlayerWorldPos(id) {
        if (id && Net && id === Net.localId && player && player.pos) {
          return { x: player.pos.x, y: player.pos.y, z: player.pos.z };
        }
        if (id === 'host' && Net && Net.isHost && Net.isHost() && player && player.pos) {
          return { x: player.pos.x, y: player.pos.y, z: player.pos.z };
        }
        const rp = id ? remotePlayers.get(id) : null;
        if (rp && rp.pos) return { x: rp.pos.x, y: rp.pos.y, z: rp.pos.z };
        const rs = (id && Net && Net.remoteStates) ? Net.remoteStates.get(id) : null;
        if (rs) return { x: rs.x || 0, y: rs.y || 0, z: rs.z || 0 };
        return (world && world.spawn) ? { x: world.spawn.x, y: world.spawn.y || 0, z: world.spawn.z } : { x: 0, y: 0, z: 0 };
      }

      function applyCameraWarp(tx, ty, tz, targetId, targetName, lookX, lookY, lookZ) {
        if (!camera) return { ok: false };
        const baseX = Number.isFinite(Number(tx)) ? Number(tx) : 0;
        const baseY = Number.isFinite(Number(ty)) ? Number(ty) : 0;
        const baseZ = Number.isFinite(Number(tz)) ? Number(tz) : 0;
        const lx = Number.isFinite(Number(lookX)) ? Number(lookX) : baseX;
        const ly = Number.isFinite(Number(lookY)) ? Number(lookY) : (baseY + 1.45);
        const lz = Number.isFinite(Number(lookZ)) ? Number(lookZ) : baseZ;
        const isAlivePlay = !!(player && player.alive && state !== 'spectate' && !(Net && Net.localHiddenAdmin));
        if (isAlivePlay) {
          const camX = baseX + 1.5;
          const camZ = baseZ + 1.5;
          teleportLocalPlayer(camX, baseY, camZ);
          if (player.pos) {
            const dx = lx - player.pos.x;
            const dz = lz - player.pos.z;
            if (Math.hypot(dx, dz) > 0.05) {
              player.yaw = Math.atan2(-dx, -dz);
              const dy = ly - (player.pos.y + 1.62);
              player.pitch = Math.max(-1.0, Math.min(1.0, Math.atan2(dy, Math.hypot(dx, dz))));
              player.applyCamera && player.applyCamera(0.016, gameTime);
            }
          }
          safeRender();
          return { ok: true, pos: { x: baseX, y: baseY, z: baseZ }, mode: 'player' };
        }
        if (state !== 'spectate' && state !== 'play' && state !== 'paused') {
          state = 'spectate';
          hideAllScreens();
          show('hud');
          document.body.classList.add('spectating');
        }
        if (targetId && Net && targetId !== Net.localId) spectateId = targetId;
        const camY = baseY + 2.1;
        spectateFreePos = {
          x: baseX + 2.0,
          y: camY,
          z: baseZ + 2.0,
          lookX: lx,
          lookY: ly,
          lookZ: lz,
          targetId: targetId || '',
          targetName: targetName || 'Player',
        };
        camera.position.set(spectateFreePos.x, spectateFreePos.y, spectateFreePos.z);
        camera.lookAt(spectateFreePos.lookX, spectateFreePos.lookY, spectateFreePos.lookZ);
        if (state === 'spectate') {
          lastSpecLabelText = '';
          updateSpectateLabel();
        }
        safeRender();
        return { ok: true, pos: { x: baseX, y: baseY, z: baseZ }, mode: 'camera' };
      }

      _trustedAdminFxFn = (msg, source) => {
        if (!msg || typeof msg !== 'object') return;
        const kind = msg.kind;
        // Pre-approve genuine host/admin actions so they never trigger anti-cheat penalties.
        if (_acBridge && _acBridge.approveAdminAction) {
          _acBridge.approveAdminAction(kind, msg, player);
        }
        if (kind === 'teleport') {
          if (msg.cameraOnly || !player || !player.alive || state === 'spectate' || (Net && Net.localHiddenAdmin)) {
            applyCameraWarp(msg.x, msg.y, msg.z, msg.targetId, msg.targetName, msg.lookX, msg.lookY, msg.lookZ);
          } else {
            teleportLocalPlayer(msg.x, msg.y, msg.z);
            if (Number.isFinite(Number(msg.lookX)) && Number.isFinite(Number(msg.lookZ)) && player.pos) {
              const dx = Number(msg.lookX) - player.pos.x;
              const dz = Number(msg.lookZ) - player.pos.z;
              if (Math.hypot(dx, dz) > 0.05) {
                player.yaw = Math.atan2(-dx, -dz);
                player.applyCamera && player.applyCamera(0.016, gameTime);
              }
            }
            safeRender();
          }
          showHint(msg.label || (msg.targetName ? `Teleported to ${msg.targetName}.` : 'Teleported by Admin.'), 2400);
        } else if (kind === 'heal') {
          if (player) {
            player.health = 100;
            player.stamina = player.maxStamina || 100;
            player.exhausted = false;
            player.windedTimer = 0;
            player.trapSlowTimer = 0;
            player.rootPinTimer = 0;
            player.adminFrozen = false;
            player.adminSpeedMult = 1;
            player.adminSpeedTimer = 0;
            player.adminInvertTimer = 0;
            player.adminNoiseTimer = 0;
            setAdminBlind(false);
            if (_acBridge && _acBridge.syncBaseline) _acBridge.syncBaseline(player);
            if (Net && Net.isCoop()) syncLocalPlayerNetState();
            updateCoopTeamHUD();
            showHint('Restored to 100 HP & cleared debuffs (Admin).', 2600);
          }
        } else if (kind === 'dmg') {
          if (player && player.alive && player.damage) {
            const amt = Math.max(1, Number(msg.amount) || 25);
            const wasGod = !!(LO.admin && LO.admin.god);
            const wasPGod = !!player.adminGod;
            if (msg.force) { if (LO.admin) LO.admin.god = false; player.adminGod = false; }
            player.damage(amt, msg.cause || 'siren');
            if (msg.force) { if (LO.admin) LO.admin.god = wasGod; player.adminGod = wasPGod; }
            showHint(`Struck by Admin (-${amt} HP).`, 2200);
          }
        } else if (kind === 'set_hp_one') {
          if (player && player.alive) {
            player.health = 1;
            if (_acBridge && _acBridge.syncBaseline) _acBridge.syncBaseline(player);
            player.shake = Math.max(player.shake || 0, 1.0);
            A.staticBurst && A.staticBurst(null, 0.55, 0.75);
            if (Net && Net.isCoop()) syncLocalPlayerNetState();
            updateCoopTeamHUD();
            showHint('Vitality crushed to 1 HP by Admin!', 2800);
          }
        } else if (kind === 'kill') {
          if (player && player.alive && (state === 'play' || state === 'paused' || state === 'spectate')) {
            if (state === 'paused') { hideAllScreens(); show('hud'); state = 'play'; }
            if (LO.admin && LO.admin.open) LO.admin.closePanel(true);
            const wasGod = !!(LO.admin && LO.admin.god);
            const wasPGod = !!player.adminGod;
            if (LO.admin) LO.admin.god = false;
            player.adminGod = false;
            if (siren) siren.catchDisabled = false;
            const cause = msg.cause || 'siren';
            if (cause === 'siren' && typeof onCaught === 'function') onCaught();
            else dieBy(cause);
            if (LO.admin) LO.admin.god = wasGod;
            player.adminGod = wasPGod;
          }
        } else if (kind === 'timeout_kick') {
          const reason = msg.reason || 'Timed out (0.1s Berserk Kick) by Admin.';
          triggerBerserkTimeout(true, { localOnly: true, kickReason: reason });
        } else if (kind === 'revive') {
          reviveLocalPlayer(msg.x, msg.y, msg.z);
          showHint('Revived by Admin!', 2800);
        } else if (kind === 'eject_hide') {
          if (player && (player.hidden || player.hideAnim)) {
            player.ejectFromHide && player.ejectFromHide();
            showHint('Ejected from hiding spot by Admin.', 2500);
          }
        } else if (kind === 'freeze') {
          if (player) {
            player.adminFrozen = !!msg.frozen;
            showHint(player.adminFrozen ? 'Frozen in place by Admin.' : 'Unfrozen by Admin.', 2600);
          }
        } else if (kind === 'set_speed') {
          if (player) {
            const m = Math.max(0.05, Math.min(8, Number(msg.mult) || 1));
            const speedDur = Math.max(0, Number(msg.duration) || 0);
            if (_acBridge && _acBridge.setHostAuthorized) _acBridge.setHostAuthorized('speed', m, speedDur);
            player.adminSpeedMult = m;
            player.adminSpeedTimer = speedDur;
            if (Math.abs(m - 1) < 0.05) {
              showHint('Movement speed restored to 1.0x.', 2200);
            } else {
              showHint(m < 1 ? `Movement CRIPPLED (${m}x speed) by Admin!` : `Movement HYPER BOOST (${m}x speed) by Admin!`, 2600);
            }
          }
        } else if (kind === 'invert_controls') {
          if (player) {
            const dur = Math.max(0, Number(msg.duration) || 0);
            player.adminInvertTimer = dur;
            showHint(dur > 0 ? `Movement controls INVERTED for ${Math.round(dur)}s!` : 'Movement controls restored.', 2600);
          }
        } else if (kind === 'root_pin') {
          if (player && player.alive) {
            const dur = Math.max(1, Number(msg.duration) || 6);
            player.rootPinTimer = Math.max(player.rootPinTimer || 0, dur);
            player.trapSlowTimer = Math.max(player.trapSlowTimer || 0, dur);
            player.shake = Math.max(player.shake || 0, 0.85);
            A.rootSnare && A.rootSnare();
            showHint('SNARED IN PLACE by Admin! Mash SPACE to struggle free!', 3200);
          }
        } else if (kind === 'drain_stamina') {
          if (player) {
            const dur = Math.max(1, Number(msg.duration) || 8);
            player.stamina = 0;
            player.exhausted = true;
            player.windedTimer = Math.max(player.windedTimer || 0, dur);
            player.adrenaline = 0;
            player.adrenalineArmed = false;
            showHint(`Stamina drained & winded (${Math.round(dur)}s) by Admin!`, 2600);
          }
        } else if (kind === 'adrenaline_boost') {
          if (player) {
            const dur = Math.max(2, Number(msg.duration) || 10);
            player.adrenaline = Math.max(player.adrenaline || 0, dur);
            player.exhausted = false;
            player.windedTimer = 0;
            player.stamina = player.maxStamina || 100;
            A.adrenaline && A.adrenaline();
            showHint(`Adrenaline Surge granted (${Math.round(dur)}s) by Admin!`, 2600);
          }
        } else if (kind === 'blind') {
          const on = msg.enabled !== false;
          const dur = Math.max(0, Number(msg.duration) || 0);
          setAdminBlind(on, dur);
          if (on) {
            A.staticBurst && A.staticBurst(null, 0.65, 0.7);
            showHint(dur > 0 ? `Blackout Blinded (${Math.round(dur)}s) by Admin!` : 'Screen Blackout enabled by Admin!', 2400);
          } else {
            showHint('Vision restored by Admin.', 2200);
          }
        } else if (kind === 'strip_gear') {
          if (player) {
            if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
            player.hasMap = false;
            player.mapOpen = false;
            show('map-overlay', false);
            document.body.classList.remove('map-open');
            player.rocks = 0;
            player.battery = 0;
            player.flashOn = false;
            A.click && A.click(false);
            showHint('Map, rocks & flashlight battery STRIPPED by Admin!', 3200);
          }
        } else if (kind === 'god_grant') {
          if (player) {
            const godOn = !!msg.enabled;
            if (_acBridge && _acBridge.setHostAuthorized) _acBridge.setHostAuthorized('god', godOn);
            player.adminGod = godOn;
            showHint(player.adminGod ? 'Invincibility GRANTED by Admin!' : 'Invincibility REVOKED by Admin.', 2800);
          }
        } else if (kind === 'mute') {
          if (Net && Net.setAdminForceMuted) {
            Net.setAdminForceMuted(!!msg.muted);
          }
          updateVoiceUI();
          showHint(msg.muted ? (msg.global ? 'GLOBAL MUTE enabled by Admin.' : 'Microphone muted by Admin.') : 'Microphone unmuted by Admin.', 2800);
        } else if (kind === 'give_map') {
          if (player) {
            player.hasMap = true;
            if (world && world.wallMap) {
              world.wallMap.taken = true;
              if (world.wallMap.mesh) world.wallMap.mesh.visible = false;
              if (world.wallMap.building) world.wallMap.building.hasMap = false;
            }
            A.pickup && A.pickup();
            showHint(`Admin granted the Town Map! Press ${LO.isTouch ? 'MAP' : 'M or Tab'} to view.`, 3800);
          }
        } else if (kind === 'cut_lights') {
          if (player) {
            player.flashOn = false;
            player.battery = msg.drainFull ? 0 : Math.min(player.battery || 100, 15);
            A.click && A.click(false);
            showHint(msg.drainFull ? 'Flashlight Battery DRAINED (0%) by Admin!' : 'Power Surge! Flashlight cut out (Admin).', 2600);
          }
        } else if (kind === 'shake') {
          if (player) {
            player.shake = Math.max(player.shake || 0, 1.35);
            player.triggerDizzy && player.triggerDizzy(1.1);
          }
          A.staticBurst && A.staticBurst(null, 1.1, 0.75);
        } else if (kind === 'loud_noise') {
          A.init && A.init();
          const preset = msg.preset || 'siren_blare';
          if (preset === 'siren_blare') {
            A.siren && A.siren(null, 'blare', 2.4);
            A.boom && A.boom(1.8);
            if (player) { player.shake = Math.max(player.shake || 0, 1.4); player.triggerDizzy && player.triggerDizzy(0.85); }
          } else if (preset === 'death_scream') {
            A.deathScream && A.deathScream();
            A.staticBurst && A.staticBurst(null, 1.4, 0.95);
            if (player) player.shake = Math.max(player.shake || 0, 1.5);
          } else if (preset === 'ear_ringing') {
            A.playRinging && A.playRinging();
            A.staticBurst && A.staticBurst(null, 2.2, 1.0);
            A.radioGarble && A.radioGarble(null, 2.0, 0.9);
            if (player) player.triggerDizzy && player.triggerDizzy(1.25);
          } else if (preset === 'jumpscare') {
            A.playJumpscareSting && A.playJumpscareSting(msg.cause || 'mimic');
            A.trailhoundAttack && A.trailhoundAttack();
            if (player) player.shake = Math.max(player.shake || 0, 1.6);
          } else if (preset === 'mimic_screech') {
            A.mimicScreech && A.mimicScreech(player && player.pos);
            A.tenantScream && A.tenantScream();
            if (player) player.shake = Math.max(player.shake || 0, 1.25);
          } else if (preset === 'noise_beacon') {
            if (player) {
              const dur = Math.max(4, Number(msg.duration) || 12);
              player.adminNoiseTimer = Math.max(player.adminNoiseTimer || 0, dur);
              player.spike = Math.max(player.spike || 0, 85);
              player.shake = Math.max(player.shake || 0, 1.1);
            }
            A.siren && A.siren(null, 'blare', 1.8);
            A.radioGarble && A.radioGarble(null, 1.5, 0.9);
            showHint('85m LOUD NOISE BEACON ON YOU — Siren Head is locking in!', 3800);
          }
        } else if (kind === 'entity_attack') {
          if (player && player.alive && (state === 'play' || state === 'paused')) {
            const ent = msg.entity || 'fastone';
            if (ent === 'fastone' && fastone && fastone.triggerLocalAttack) {
              fastone.triggerLocalAttack(player, gameTime);
            } else if (ent === 'sneaky' && sneaky) {
              sneaky.cooldown = 0;
              if (sneaky.forceSpawn && camera) sneaky.forceSpawn(player, camera);
              else { sneaky.waveActive = true; sneaky.timer = 0.25; }
            } else if (ent === 'mimic' && entitiesV285 && entitiesV285.forceMimic) {
              entitiesV285.forceMimic(player, getEntitiesCoopCtx());
            } else if (ent === 'trailhound' && entitiesV285 && entitiesV285.forceTrailhound) {
              entitiesV285.forceTrailhound(player);
            } else if (ent === 'timber' && entitiesV285 && entitiesV285.forceTimber) {
              entitiesV285.forceTimber(player);
            }
          }
        } else if (kind === 'announce') {
          showAdminAnnouncement(msg.text, msg.durationMs);
        }
      };

      LO.Net.onAdminCommand = (senderId, pkt) => {
        if (!Net || !Net.isHost || !Net.isHost() || !pkt || typeof pkt !== 'object') return;
        const cmd = String(pkt.cmd || '').trim();
        const targetId = pkt.targetId || 'all';
        const extra = (pkt.extra && typeof pkt.extra === 'object') ? pkt.extra : {};
        const senderPlayer = senderId === 'host' ? Net.getPlayer('host') : Net.getPlayer(senderId);
        const actorLabel = senderId === 'host'
          ? `${(senderPlayer && senderPlayer.name) || Net.localName || 'Admin'} (Host)`
          : `${(senderPlayer && senderPlayer.name) || senderId} (Admin)`;
        const targetPlayer = (targetId && targetId !== 'all') ? Net.getPlayer(targetId) : null;
        const targetLabel = targetId === 'all' ? 'All Players' : ((targetPlayer && targetPlayer.name) || targetId);
        const recordAudit = (category, action, detail, overrideTarget) => {
          if (!Net.addAdminLog) return;
          Net.addAdminLog({
            category,
            action,
            actor: actorLabel,
            target: overrideTarget || targetLabel,
            detail,
            scope: 'ROOM',
          });
        };
        const senderPos = () => {
          if (senderId === 'host' && player && player.pos) return { x: player.pos.x, y: player.pos.y, z: player.pos.z };
          const rs = Net.remoteStates && Net.remoteStates.get(senderId);
          if (rs) return { x: rs.x || 0, y: rs.y || 0, z: rs.z || 0 };
          return (world && world.spawn) ? { x: world.spawn.x, y: world.spawn.y || 0, z: world.spawn.z } : { x: 0, y: 0, z: 0 };
        };
        const getPlayerPos = id => resolvePlayerWorldPos(id);
        const targets = targetId === 'all'
          ? Net.players.filter(p => p && !p.left && !p.hiddenAdmin).map(p => p.id)
          : [targetId];

        if (cmd === 'tp_to') {
          const pPos = getPlayerPos(targetId);
          if (!extra.cameraOnly) {
            if (Net.grantRemoteGrace) Net.grantRemoteGrace(senderId, 2500);
            Net.broadcastAdminFx({
              kind: 'teleport',
              x: pPos.x + 1.5,
              y: pPos.y,
              z: pPos.z + 1.5,
              lookX: pPos.x,
              lookY: pPos.y + 1.45,
              lookZ: pPos.z,
              targetId,
              targetName: targetLabel,
            }, senderId);
          } else if (senderId !== 'host') {
            Net.broadcastAdminFx({
              kind: 'teleport',
              cameraOnly: true,
              x: pPos.x,
              y: pPos.y,
              z: pPos.z,
              lookX: pPos.x,
              lookY: pPos.y + 1.45,
              lookZ: pPos.z,
              targetId,
              targetName: targetLabel,
            }, senderId);
          }
          recordAudit('SQUAD', 'TELEPORT', `Warped camera to ${targetLabel} (${pPos.x.toFixed(1)}, ${pPos.y.toFixed(1)}, ${pPos.z.toFixed(1)})`);
        } else if (cmd === 'bring') {
          const sPos = senderPos();
          targets.forEach((tid, idx) => {
            if (tid === senderId) return;
            const ang = idx * 1.4;
            if (Net.grantRemoteGrace) Net.grantRemoteGrace(tid, 2500);
            Net.broadcastAdminFx({
              kind: 'teleport',
              x: sPos.x + Math.cos(ang) * 1.8,
              y: sPos.y,
              z: sPos.z + Math.sin(ang) * 1.8,
            }, tid);
          });
          recordAudit('SQUAD', 'BRING', `Brought ${targetLabel} to ${actorLabel}`);
        } else if (cmd === 'tp_to_siren') {
          if (siren && siren.pos) {
            const ang = Math.atan2(siren.pos.x, siren.pos.z);
            targets.forEach((tid, idx) => {
              const a = ang + (idx - (targets.length - 1) * 0.5) * 0.55;
              const tx = siren.pos.x + Math.sin(a) * 4.5;
              const tz = siren.pos.z + Math.cos(a) * 4.5;
              const ty = (world && world.floorHeightAt) ? world.floorHeightAt(tx, tz, 1) : 0;
              if (Net.grantRemoteGrace) Net.grantRemoteGrace(tid, 2500);
              Net.broadcastAdminFx({
                kind: 'teleport',
                x: tx,
                y: ty,
                z: tz,
                lookX: siren.pos.x,
                lookY: (siren.pos.y || 0) + 5.5,
                lookZ: siren.pos.z,
                label: 'Dropped right in front of Siren Head!',
              }, tid);
            });
            recordAudit('WORLD', 'TP TO SIREN', `Teleported ${targetLabel} directly in front of Siren Head`);
          }
        } else if (cmd === 'scatter_tp') {
          targets.forEach(tid => {
            let sx = 0, sz = 0, sy = 0;
            for (let attempt = 0; attempt < 24; attempt++) {
              const r = 32 + Math.random() * 98;
              const a = Math.random() * Math.PI * 2;
              const cx = Math.cos(a) * r;
              const cz = Math.sin(a) * r;
              let blocked = false;
              const cols = (world && world.queryColliders) ? world.queryColliders(cx, cz, 1.4) : (world && world.colliders ? world.colliders : []);
              for (let ci = 0; ci < cols.length; ci++) {
                const c = cols[ci];
                if (!c || c.disabled || c.maxY < 0.3 || c.minY > 1.8) continue;
                if (cx + 0.7 > c.minX && cx - 0.7 < c.maxX && cz + 0.7 > c.minZ && cz - 0.7 < c.maxZ) { blocked = true; break; }
              }
              if (!blocked) {
                sx = cx; sz = cz;
                sy = (world && world.floorHeightAt) ? world.floorHeightAt(sx, sz, 1) : 0;
                break;
              }
            }
            if (Net.grantRemoteGrace) Net.grantRemoteGrace(tid, 2500);
            Net.broadcastAdminFx({ kind: 'teleport', x: sx, y: sy, z: sz, label: 'Randomly scattered across Hollow Creek!' }, tid);
          });
          recordAudit('SQUAD', 'SCATTER TP', `Randomly teleported ${targetLabel}`);
        } else if (cmd === 'swap_players') {
          if (targetId && targetId !== 'all' && targetId !== senderId) {
            const sPos = senderPos();
            const tPos = getPlayerPos(targetId);
            if (Net.grantRemoteGrace) {
              Net.grantRemoteGrace(senderId, 2500);
              Net.grantRemoteGrace(targetId, 2500);
            }
            Net.broadcastAdminFx({ kind: 'teleport', x: tPos.x, y: tPos.y, z: tPos.z, label: `Swapped positions with ${targetLabel}!` }, senderId);
            Net.broadcastAdminFx({ kind: 'teleport', x: sPos.x, y: sPos.y, z: sPos.z, label: `Swapped positions with ${actorLabel}!` }, targetId);
            recordAudit('SQUAD', 'SWAP', `Swapped positions between ${actorLabel} and ${targetLabel}`);
          }
        } else if (cmd === 'heal') {
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) {
              p.health = 100;
              p.adminFrozen = false;
              p.adminSpeedMult = 1;
              p.adminBlind = false;
              p.adminInverted = false;
            }
            Net.broadcastAdminFx({ kind: 'heal' }, tid);
          });
          recordAudit('SQUAD', 'HEAL', `Restored ${targetLabel} to 100 HP & cleared debuffs`);
        } else if (cmd === 'dmg') {
          const amt = Math.max(1, Number(extra.amount) || 25);
          Net.broadcastAdminFx({ kind: 'dmg', amount: amt, cause: extra.cause || 'siren', force: !!extra.force }, targetId);
          recordAudit('SQUAD', 'DAMAGE', `Damaged ${targetLabel} (-${amt} HP)`);
        } else if (cmd === 'set_hp_one') {
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p && p.alive !== false) p.health = 1;
            Net.broadcastAdminFx({ kind: 'set_hp_one' }, tid);
          });
          recordAudit('MODERATION', '1 HP', `Crushed ${targetLabel} down to 1 HP`);
        } else if (cmd === 'kill') {
          const cause = extra.cause || 'siren';
          Net.broadcastAdminFx({ kind: 'kill', cause }, targetId);
          recordAudit('MODERATION', 'KILL', `Eliminated ${targetLabel} (${cause})`);
        } else if (cmd === 'timeout_kick') {
          const reason = String(extra.reason || 'Timed out (0.1s Berserk Kick) by Admin.').slice(0, 140);
          let kickedCount = 0;
          targets.forEach(tid => {
            if (!tid || tid === 'host' || tid === senderId) return;
            kickedCount++;
            Net.broadcastAdminFx({ kind: 'timeout_kick', reason }, tid);
            setTimeout(() => {
              if (Net && Net.kickPeer && Net.getPlayer) {
                const pl = Net.getPlayer(tid);
                if (pl && !pl.left) Net.kickPeer(tid, reason);
              }
            }, 2650);
          });
          if (kickedCount > 0) {
            recordAudit('MODERATION', '0.1S TIMEOUT KICK', `0.1s Berserk Timeout Kicked ${targetLabel} (${reason})`);
          }
        } else if (cmd === 'match_timeout') {
          if (Net.inGame) {
            triggerBerserkTimeout(false);
            recordAudit('WORLD', 'GLOBAL 0.1S TIMEOUT', 'Triggered 0.1s Berserk Timeout across entire match', 'All Players');
          }
        } else if (cmd === 'revive') {
          coopTeamWiped = false;
          const sPos = senderPos();
          targets.forEach((tid, idx) => {
            const p = Net.getPlayer(tid);
            if (!p || p.left || p.hiddenAdmin) return;
            p.alive = true;
            p.health = 100;
            p.adminFrozen = false;
            p.adminSpeedMult = 1;
            p.adminBlind = false;
            p.adminGod = false;
            p.adminInverted = false;
            const rp = remotePlayers.get(tid);
            if (rp) { rp.alive = true; rp.health = 100; if (rp.root) rp.root.visible = true; }
            const off = extra.atSender ? { x: sPos.x + Math.cos(idx) * 1.8, y: sPos.y, z: sPos.z + Math.sin(idx) * 1.8 } : (world && world.spawn ? world.spawn : { x: 0, y: 0, z: 0 });
            if (Net.grantRemoteGrace) Net.grantRemoteGrace(tid, 3000);
            Net.broadcastAdminFx({ kind: 'revive', x: off.x, y: off.y || 0, z: off.z }, tid);
            Net.broadcast({ type: 'player_revived', id: tid, health: 100 });
          });
          updateCoopTeamHUD();
          recordAudit('SQUAD', 'REVIVE', `Revived ${targetLabel}`);
        } else if (cmd === 'eject_hide') {
          if (Net.grantRemoteGrace) Net.grantRemoteGrace(targetId, 1500);
          Net.broadcastAdminFx({ kind: 'eject_hide' }, targetId);
          recordAudit('SQUAD', 'EJECT HIDE', `Ejected ${targetLabel} from hiding spot`);
        } else if (cmd === 'freeze') {
          const fr = !!extra.frozen;
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) p.adminFrozen = fr;
            Net.broadcastAdminFx({ kind: 'freeze', frozen: fr }, tid);
          });
          recordAudit('MODERATION', fr ? 'FREEZE' : 'UNFREEZE', `${fr ? 'Froze' : 'Unfroze'} movement for ${targetLabel}`);
        } else if (cmd === 'set_speed') {
          const mult = Math.max(0.05, Math.min(8, Number(extra.mult) || 1));
          const dur = Math.max(0, Number(extra.duration) || 0);
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) p.adminSpeedMult = mult;
            Net.broadcastAdminFx({ kind: 'set_speed', mult, duration: dur }, tid);
          });
          recordAudit('MODERATION', 'SPEED SCALE', `Set ${targetLabel} speed to ${mult}x${dur > 0 ? ` (${dur}s)` : ''}`);
        } else if (cmd === 'invert_controls') {
          const dur = Math.max(0, Number(extra.duration) || 0);
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) p.adminInverted = dur > 0;
            Net.broadcastAdminFx({ kind: 'invert_controls', duration: dur }, tid);
          });
          recordAudit('MODERATION', 'INVERT WASD', dur > 0 ? `Inverted controls for ${targetLabel} (${dur}s)` : `Restored controls for ${targetLabel}`);
        } else if (cmd === 'root_pin') {
          const dur = Math.max(1, Number(extra.duration) || 6);
          Net.broadcastAdminFx({ kind: 'root_pin', duration: dur }, targetId);
          recordAudit('MODERATION', 'ROOT SNARE', `Pinned ${targetLabel} with Root-Snare (${dur}s)`);
        } else if (cmd === 'drain_stamina') {
          const dur = Math.max(1, Number(extra.duration) || 8);
          Net.broadcastAdminFx({ kind: 'drain_stamina', duration: dur }, targetId);
          recordAudit('MODERATION', 'DRAIN STAMINA', `Drained stamina & winded ${targetLabel} (${dur}s)`);
        } else if (cmd === 'adrenaline_boost') {
          const dur = Math.max(2, Number(extra.duration) || 10);
          if (Net.authorizeRemoteBoost) Net.authorizeRemoteBoost(targetId, dur);
          Net.broadcastAdminFx({ kind: 'adrenaline_boost', duration: dur }, targetId);
          recordAudit('SQUAD', 'ADRENALINE', `Granted ${dur}s Adrenaline Surge to ${targetLabel}`);
        } else if (cmd === 'blind') {
          const on = extra.enabled !== false;
          const dur = Math.max(0, Number(extra.duration) || 0);
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) p.adminBlind = on;
            Net.broadcastAdminFx({ kind: 'blind', enabled: on, duration: dur }, tid);
          });
          recordAudit('MODERATION', on ? 'BLACKOUT BLIND' : 'UNBLIND', on ? `Blinded ${targetLabel}${dur > 0 ? ` (${dur}s)` : ''}` : `Restored vision for ${targetLabel}`);
        } else if (cmd === 'strip_gear') {
          Net.broadcastAdminFx({ kind: 'strip_gear' }, targetId);
          recordAudit('MODERATION', 'STRIP GEAR', `Stripped map, rocks & battery from ${targetLabel}`);
        } else if (cmd === 'god_grant') {
          const on = !!extra.enabled;
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) p.adminGod = on;
            Net.broadcastAdminFx({ kind: 'god_grant', enabled: on }, tid);
          });
          recordAudit('SQUAD', 'GOD MODE', `${on ? 'Granted' : 'Revoked'} Invincibility for ${targetLabel}`);
        } else if (cmd === 'loud_noise') {
          const preset = String(extra.preset || 'siren_blare');
          const dur = Math.max(4, Number(extra.duration) || 12);
          Net.broadcastAdminFx({ kind: 'loud_noise', preset, cause: extra.cause || 'mimic', duration: dur }, targetId);
          if (preset === 'noise_beacon' && siren && Net.inGame) {
            const firstTid = targets[0] || 'host';
            const pos = getPlayerPos(firstTid);
            siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
            siren.anger = Math.max(siren.anger || 0, 88);
            siren.lastHeard.set(pos.x, pos.y || 0, pos.z);
            siren.lastHeardTime = gameTime;
            if (siren.hearNoise) siren.hearNoise(pos, 95, firstTid);
          }
          recordAudit('MODERATION', 'LOUD NOISE', `Blasted "${preset}" audio at ${targetLabel}`);
        } else if (cmd === 'siren_hunt_target') {
          if (siren && Net.inGame) {
            const tid = (targetId === 'all' ? (senderId === 'host' ? 'host' : targets[0]) : targetId) || 'host';
            const pos = getPlayerPos(tid);
            if (extra.warpClose) {
              const ang = Math.random() * Math.PI * 2;
              siren.pos.set(pos.x + Math.cos(ang) * 28, 0, pos.z + Math.sin(ang) * 28);
              if (siren.root) siren.root.visible = true;
            }
            siren.anger = 100;
            siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
            siren.lastHeard.set(pos.x, pos.y || 0, pos.z);
            siren.lastHeardTime = gameTime;
            siren.startHunt(Math.hypot(pos.x - siren.pos.x, pos.z - siren.pos.z));
            Net.broadcastAdminFx({ kind: 'announce', text: targetId === 'all' ? 'Siren Head is hunting the squad!' : `Siren Head locked onto ${targetLabel}!`, durationMs: 4200 }, targetId);
            recordAudit('WORLD', 'SIREN LOCK', `Sent Siren Head hunting ${targetLabel}${extra.warpClose ? ' (warped close)' : ''}`);
          }
        } else if (cmd === 'entity_attack') {
          const ent = String(extra.entity || 'fastone');
          Net.broadcastAdminFx({ kind: 'entity_attack', entity: ent }, targetId);
          recordAudit('WORLD', 'ENTITY ASSAULT', `Dispatched ${ent} onto ${targetLabel}`);
        } else if (cmd === 'storm_burst') {
          if (Net.inGame) {
            storm.phase = 'peak';
            storm.timer = Math.max(storm.timer || 0, 26);
            storm.peakRain = 1;
            const ang = Math.random() * Math.PI * 2;
            triggerStormLightning(1.18, Math.cos(ang), Math.sin(ang), 0.35, false);
            recordAudit('WORLD', 'STORM BURST', 'Summoned peak rainstorm & close lightning strike', 'Room');
          }
        } else if (cmd === 'mute') {
          const muted = !!extra.muted;
          targets.forEach(tid => {
            const p = Net.getPlayer(tid);
            if (p) {
              p.adminMuted = muted;
              if (muted) p.muted = true;
              Net.broadcast({
                type: 'voice_state',
                id: tid,
                hasMic: !!p.hasMic,
                muted: !!p.muted,
                adminMuted: !!p.adminMuted,
                micThreshold: p.micThreshold,
              });
            }
            Net.broadcastAdminFx({ kind: 'mute', muted }, tid);
          });
          Net._emitVoiceChange && Net._emitVoiceChange();
          recordAudit('VOICE', muted ? 'MUTE PLAYER' : 'UNMUTE PLAYER', `${muted ? 'Muted' : 'Unmuted'} microphone for ${targetLabel}`);
        } else if (cmd === 'global_mute') {
          const gm = !!extra.muted;
          Net.globalMute = gm;
          Net.players.forEach(p => {
            if (!p || p.left || p.hiddenAdmin) return;
            p.adminMuted = gm;
            p.muted = gm;
            Net.broadcast({
              type: 'voice_state',
              id: p.id,
              hasMic: !!p.hasMic,
              muted: !!p.muted,
              adminMuted: !!p.adminMuted,
              micThreshold: p.micThreshold,
            });
          });
          Net.broadcast({ type: 'global_mute_sync', muted: gm });
          Net.broadcastAdminFx({ kind: 'mute', muted: gm, global: true }, 'all');
          Net._emitVoiceChange && Net._emitVoiceChange();
          recordAudit('VOICE', 'GLOBAL MUTE', `Global Mute ${gm ? 'ENABLED' : 'DISABLED'} across entire room`, 'All Players');
        } else if (cmd === 'kick') {
          if (targetId && targetId !== 'host') {
            const reason = extra.reason || 'Kicked from match by Admin.';
            const ok = Net.kickPeer && Net.kickPeer(targetId, reason);
            if (ok) recordAudit('MODERATION', 'KICK', `Kicked ${targetLabel} (${reason})`);
          }
        } else if (cmd === 'ban') {
          if (targetId && targetId !== 'host') {
            const reason = extra.reason || 'Banned from match by Admin.';
            const ok = Net.banPeer && Net.banPeer(targetId, reason);
            if (ok) recordAudit('MODERATION', 'BAN', `Banned ${targetLabel} (${reason})`);
          }
        } else if (cmd === 'unban_entry') {
          const banKey = extra.key || targetId;
          const ok = Net.unbanEntry && Net.unbanEntry(banKey);
          if (ok) recordAudit('MODERATION', 'UNBAN', `Removed ban entry ${banKey}`, String(banKey));
        } else if (cmd === 'ban_manual') {
          const manualTarget = extra.target || targetId;
          const reason = extra.reason || 'Banned by Admin.';
          const ok = Net.banEntry && Net.banEntry(manualTarget, reason);
          if (ok) recordAudit('MODERATION', 'MANUAL BAN', `Banned ${manualTarget} (${reason})`, String(manualTarget));
        } else if (cmd === 'request_bans') {
          if (Net._syncBanListToAdmins) Net._syncBanListToAdmins();
        } else if (cmd === 'request_logs') {
          if (Net._syncAdminLogsToAdmins) Net._syncAdminLogsToAdmins();
        } else if (cmd === 'clear_logs') {
          if (Net.clearAdminLogs) Net.clearAdminLogs();
        } else if (cmd === 'unban_all') {
          const clearedCnt = Net.unbanAll ? Net.unbanAll() : 0;
          recordAudit('MODERATION', 'UNBAN ALL', `Cleared room ban list (${clearedCnt} removed)`, 'Ban List');
        } else if (cmd === 'give_map') {
          Net.broadcastAdminFx({ kind: 'give_map' }, targetId);
          recordAudit('SQUAD', 'GIVE MAP', `Granted Town Map to ${targetLabel}`);
        } else if (cmd === 'start_match') {
          if (!Net.inGame) {
            startCoopRunHost();
            recordAudit('WORLD', 'START MATCH', 'Force-started multiplayer match', 'Room');
          }
        } else if (cmd === 'skip_cutscene') {
          if (state === 'loading' || state === 'opening' || cutscene) {
            hostFinishCutSkip();
            recordAudit('WORLD', 'SKIP CUTSCENE', 'Force-skipped opening cutscene for squad', 'Room');
          }
        } else if (cmd === 'force_ending') {
          if (Net.inGame) {
            const endingType = (extra && extra.endingType === 'signal_stabilized')
              ? 'signal_stabilized'
              : ((extra && extra.endingType === 'secret_override') ? 'secret_override' : undefined);
            Net.broadcast({ type: 'ending_start', endingType });
            startEnding(endingType);
            recordAudit('WORLD', 'FORCE ENDING', `Triggered ${endingType === 'signal_stabilized' ? 'TRUE Signal Stabilized' : (endingType === 'secret_override' ? 'secret Signal Terminated' : 'standard')} ending sequence`, 'Room');
          }
        } else if (cmd === 'force_wipe') {
          if (Net.inGame) {
            Net.players.forEach(p => { if (p && !p.hiddenAdmin) p.alive = false; });
            coopTeamWiped = true;
            Net.broadcast({ type: 'team_wipe' });
            if (state === 'play' || state === 'spectate' || state === 'paused' || state === 'dying') {
              showTeamWipeDeath();
            }
            recordAudit('MODERATION', 'TEAM WIPE', 'Triggered forced squad wipe', 'All Players');
          }
        } else if (cmd === 'hunt_all') {
          if (siren && Net.inGame) {
            const pos = getPlayerPos(targetId === 'all' ? 'host' : targetId);
            siren.anger = 100;
            siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
            siren.lastHeard.set(pos.x, pos.y || 0, pos.z);
            siren.lastHeardTime = gameTime;
            siren.startHunt(Math.hypot(pos.x - siren.pos.x, pos.z - siren.pos.z));
            Net.broadcastAdminFx({ kind: 'announce', text: 'Siren Head is hunting the squad!', durationMs: 4500 }, 'all');
            recordAudit('WORLD', 'SIREN HUNT', 'Forced Siren Head hunt on squad', 'All Players');
          }
        } else if (cmd === 'fast_wave') {
          if (fastone && Net.inGame) {
            if (LO.ambush) { LO.ambush.active = null; LO.ambush.gapUntil = 0; }
            fastone.cooldown = 0;
            fastone.timer = 0;
            Net.broadcast({ type: 'fast_wave' });
            if (player && player.alive && fastone.triggerLocalAttack) fastone.triggerLocalAttack(player, gameTime);
            recordAudit('WORLD', 'FAST ONE', 'Dispatched The Fast One wave', 'All Players');
          }
        } else if (cmd === 'sneaky_wave') {
          if (sneaky && Net.inGame) {
            if (LO.ambush) { LO.ambush.active = null; LO.ambush.gapUntil = 0; }
            sneaky.waveActive = true;
            sneaky.timer = 1.0;
            Net.broadcast({ type: 'sneaky_wave' });
            recordAudit('WORLD', 'SNEAKY ONE', 'Dispatched The Sneaky One wave', 'All Players');
          }
        } else if (cmd === 'cut_lights') {
          Net.broadcastAdminFx({ kind: 'cut_lights', drainFull: !!extra.drainFull }, targetId);
          recordAudit('WORLD', 'CUT LIGHTS', `Triggered flashlight power surge${extra.drainFull ? ' (0% Drain)' : ''} on ${targetLabel}`);
        } else if (cmd === 'global_shake') {
          Net.broadcastAdminFx({ kind: 'shake' }, targetId);
          recordAudit('WORLD', 'TREMOR', `Triggered static & tremor burst on ${targetLabel}`);
        } else if (cmd === 'announce') {
          const text = String(extra.text || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
          const durationMs = Math.max(2000, Math.min(15000, Number(extra.durationMs) || 5500));
          if (text) {
            Net.broadcastAdminFx({ kind: 'announce', text, durationMs }, targetId);
            recordAudit('MODERATION', 'ANNOUNCE', `Broadcast "${text}" (${Math.round(durationMs / 1000)}s)`);
          }
        } else if (cmd === 'clear_strikes') {
          const strikeKey = extra.key || (targetId !== 'all' ? targetId : '');
          if (Net.clearChatStrikes && Net.clearChatStrikes(strikeKey)) {
            recordAudit('MODERATION', 'CLEAR STRIKES', strikeKey ? `Cleared chat strikes for ${strikeKey}` : 'Cleared all room chat strikes', strikeKey ? String(strikeKey) : 'All Players');
          }
        } else if (cmd === 'request_autokick') {
          if (Net._syncAutoKickToAdmins) Net._syncAutoKickToAdmins();
        }
      };

      const lobbyMicBtn = $('lobby-mic-btn');
      if (lobbyMicBtn) {
        lobbyMicBtn.addEventListener('click', () => {
          A.init && A.init();
          if (LO.Net.toggleMicMute) LO.Net.toggleMicMute().then(() => updateVoiceUI());
        });
      }
      const hudMicBtn = $('hud-mic-btn');
      if (hudMicBtn) {
        hudMicBtn.addEventListener('click', e => {
          e.stopPropagation();
          A.init && A.init();
          if (LO.Net.toggleMicMute) LO.Net.toggleMicMute().then(() => {
            updateVoiceUI();
            if (state === 'play' && !chatOpen && !coopMenuOpen) lockPointer();
          });
        });
      }
      const hudChatBtn = $('hud-chat-btn');
      if (hudChatBtn) {
        hudChatBtn.addEventListener('click', e => {
          e.stopPropagation();
          if (chatOpen) closeChat(state === 'play');
          else openChat();
        });
      }
      const lobbyChatForm = $('lobby-chat-form');
      const lobbyChatInput = $('lobby-chat-input');
      if (lobbyChatForm && lobbyChatInput) {
        lobbyChatForm.addEventListener('submit', e => {
          e.preventDefault();
          const val = lobbyChatInput.value;
          if (LO.Net.sendChat && LO.Net.sendChat(val)) lobbyChatInput.value = '';
          lobbyChatInput.focus();
        });
      }
      const hudChatForm = $('hud-chat-form');
      const hudChatInput = $('hud-chat-input');
      if (hudChatForm && hudChatInput) {
        hudChatForm.addEventListener('submit', e => {
          e.preventDefault();
          const val = hudChatInput.value;
          if (LO.Net.sendChat && LO.Net.sendChat(val)) hudChatInput.value = '';
          closeChat(state === 'play');
        });
      }

      const verBadge = $('coop-ver-badge');
      if (verBadge) {
        verBadge.addEventListener('click', () => {
          if (LO.Net && LO.Net.isClient && LO.Net.isClient()) return;
          A.click(true);
          openPanel('versions', 'lobby');
        });
      }

      LO.Net.getSessionSnapshot = () => {
        let wave = 'Lobby';
        let status = 'lobby';
        if (LO.Net.inGame) {
          if (coopTeamWiped || state === 'dead') { wave = 'Team Wipe'; status = 'wipe'; }
          else if (state === 'opening') { wave = 'Opening'; status = 'opening'; }
          else if (endingQueued || state === 'ending' || state === 'credits') { wave = 'Ending'; status = 'ending'; }
          else if (fastone && fastone.state && fastone.state !== 'idle') { wave = `Fast One · ${evidenceCount}/${EVIDENCE_NEEDED}`; status = 'playing'; }
          else if (siren && siren.state === 'hunt') { wave = `Siren Hunt · ${evidenceCount}/${EVIDENCE_NEEDED}`; status = 'playing'; }
          else { wave = `Evidence ${evidenceCount}/${EVIDENCE_NEEDED}`; status = 'playing'; }
        }
        return { wave, status };
      };

      LO.Net.getRunSyncState = () => ({
        seed: currentRunSeed,
        evSeed: currentEvSeed,
        gameTime,
        modifiers: LO.activeRunMods,
        foundIds: (world && world.evidence) ? world.evidence.filter(e => e.found).map(e => e.id) : [],
        evidenceCount,
        mapTaken: !!(world && world.wallMap && world.wallMap.taken),
        endingQueued: !!endingQueued,
        runPhase: state,
        mission: V().extendedMission ? {
          phase: mission.phase,
          gensMask: mission.gensMask,
          fuelMask: getTakenFuelMask(),
          dishTaken: !!mission.dishTaken,
          dishInstalled: !!mission.dishInstalled,
          dishHolderId: mission.dishHolderId || null,
          uploadProgress: mission.uploadProgress,
          uploadStalled: !!mission.uploadStalled,
          evacTimer: mission.evacTimer,
          evacFrozen: !!mission.evacFrozen,
        } : null,
      });

      LO.Net.onForceExit = (reason, kind) => {
        handleCoopForceExit(reason, kind);
      };

      const lobbyRoomMeta = $('coop-lobby-room-meta');
      const lobbyVisBtn = $('coop-lobby-vis-btn');
      const publicRoomsEl = $('coop-public-rooms');
      const roomsSummaryEl = $('coop-rooms-summary');
      const refreshRoomsBtn = $('coop-refresh-rooms-btn');
      const randomRoomBtn = $('coop-random-btn');
      const passPromptEl = $('coop-pass-prompt');
      const passPromptLabel = $('coop-pass-prompt-label');
      const joinPassInput = $('coop-join-password');
      const passSubmitBtn = $('coop-pass-submit');
      const passCancelBtn = $('coop-pass-cancel');
      const codeJoinInput = $('coop-code-input');
      const hostVisSeg = $('coop-host-vis-seg');
      const hostVisHint = $('coop-host-vis-hint');
      const hostPassSeg = $('coop-host-pass-seg');
      const hostPassWrap = $('coop-host-pass-wrap');
      const hostPassInput = $('coop-host-password');
      const hostPassToggle = $('coop-host-pass-toggle');
      const hostPassHint = $('coop-host-pass-hint');
      const hostVerBtn = $('coop-host-ver-btn');

      let pendingPassCode = '';
      let pendingPassTitle = '';
      let publicRoomsCache = [];
      let publicRoomsFetching = false;

      const hidePassPrompt = () => {
        pendingPassCode = '';
        pendingPassTitle = '';
        if (passPromptEl) passPromptEl.hidden = true;
        if (joinPassInput) joinPassInput.value = '';
      };

      const openPassPrompt = (code, label, focusInput) => {
        pendingPassCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        pendingPassTitle = label || pendingPassCode;
        if (!passPromptEl || !pendingPassCode) return;
        if (passPromptLabel) {
          passPromptLabel.textContent = `PASSWORD FOR ${pendingPassTitle} (${pendingPassCode})`;
        }
        passPromptEl.hidden = false;
        if (joinPassInput) {
          joinPassInput.value = '';
          if (focusInput !== false) setTimeout(() => joinPassInput.focus(), 0);
        }
      };

      const joinRoomWithPassSupport = (rawCode, password, clearTitle) => {
        if (!LO.Net || !LO.Net.join) return Promise.resolve(false);
        if (clearTitle) pendingPassTitle = '';
        const cleanCode = String(rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        const rawName = joinNameInput ? joinNameInput.value : loadSavedCallsign();
        const clean = saveCallsign(rawName);
        syncCallsignInputs(clean);
        if (codeJoinInput && cleanCode) codeJoinInput.value = cleanCode;
        return LO.Net.join(cleanCode, clean, { password: password || '' }).then(res => {
          hidePassPrompt();
          stopMpRoomsPoll();
          syncCallsignInputs(clean);
          if (!res || !res.inGame) openPanel('coop-lobby', 'title');
          return true;
        }).catch(err => {
          if (err && (err.code === 'PASSWORD_REQUIRED' || err.code === 'WRONG_PASSWORD')) {
            openPassPrompt(cleanCode, pendingPassTitle || cleanCode, true);
          }
          return false;
        });
      };

      const renderPublicRoomsList = (rooms, loading, errMsg) => {
        if (!publicRoomsEl) return;
        publicRoomsEl.innerHTML = '';
        if (errMsg) {
          if (roomsSummaryEl) roomsSummaryEl.textContent = 'Offline';
          const errDiv = document.createElement('div');
          errDiv.className = 'mp-rooms-empty err';
          errDiv.textContent = errMsg;
          publicRoomsEl.appendChild(errDiv);
          return;
        }
        if (loading && (!rooms || !rooms.length)) {
          if (roomsSummaryEl) roomsSummaryEl.textContent = 'Scanning...';
          const loadDiv = document.createElement('div');
          loadDiv.className = 'mp-rooms-empty';
          loadDiv.textContent = 'Scanning for open Hollow Creek lobbies...';
          publicRoomsEl.appendChild(loadDiv);
          return;
        }
        const list = Array.isArray(rooms) ? rooms : [];
        if (roomsSummaryEl) {
          roomsSummaryEl.textContent = list.length === 1 ? '1 open room' : `${list.length} open rooms`;
        }
        if (!list.length) {
          const emptyDiv = document.createElement('div');
          emptyDiv.className = 'mp-rooms-empty';
          emptyDiv.textContent = 'No open public rooms right now. Switch to HOST to start a lobby, or connect with a 5-character Room Code below.';
          publicRoomsEl.appendChild(emptyDiv);
          return;
        }
        list.forEach(room => {
          const row = document.createElement('div');
          row.className = 'mp-room-row';

          const info = document.createElement('div');
          info.className = 'mp-room-info';

          const title = document.createElement('div');
          title.className = 'mp-room-title';
          const hostCall = room.hostCallsign || 'Investigator 1';
          title.textContent = room.roomName ? room.roomName : `${hostCall}'s Room`;

          const meta = document.createElement('div');
          meta.className = 'mp-room-meta';
          const verStr = room.version ? `v${room.version}` : 'v2.8.4';
          const lockStr = room.hasPassword ? 'Password' : 'Open';
          meta.textContent = `${room.roomId} · Host: ${hostCall} · ${verStr} · ${room.playerCount || 1}/${room.maxPlayers || 4} · ${lockStr}`;

          info.append(title, meta);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'coop-btn primary mp-room-join-btn';
          btn.textContent = 'JOIN';
          btn.addEventListener('click', () => {
            A.click && A.click(true);
            const label = room.roomName || `${hostCall}'s Room`;
            if (room.hasPassword) {
              if (codeJoinInput) codeJoinInput.value = room.roomId || '';
              if (joinStatus) {
                joinStatus.textContent = `Enter the password for ${label}.`;
                joinStatus.classList.remove('err');
              }
              openPassPrompt(room.roomId, label, true);
            } else {
              hidePassPrompt();
              pendingPassTitle = label;
              joinRoomWithPassSupport(room.roomId, '');
            }
          });

          row.append(info, btn);
          publicRoomsEl.appendChild(row);
        });
      };

      const refreshPublicRooms = async showLoading => {
        if (!LO.Net || !LO.Net.fetchPublicRooms || publicRoomsFetching) return publicRoomsCache;
        publicRoomsFetching = true;
        if (showLoading) renderPublicRoomsList(publicRoomsCache, true, '');
        if (refreshRoomsBtn) refreshRoomsBtn.disabled = true;
        try {
          const rooms = await LO.Net.fetchPublicRooms();
          publicRoomsCache = Array.isArray(rooms) ? rooms : [];
          renderPublicRoomsList(publicRoomsCache, false, '');
          return publicRoomsCache;
        } catch (e) {
          renderPublicRoomsList(publicRoomsCache, false, 'Could not load public room list. Try Refresh or use a Room Code.');
          return publicRoomsCache;
        } finally {
          publicRoomsFetching = false;
          if (refreshRoomsBtn) refreshRoomsBtn.disabled = false;
        }
      };

      mpRoomsHooks = {
        refresh: refreshPublicRooms,
        hidePassPrompt,
        connectByCode: joinRoomWithPassSupport,
      };

      document.querySelectorAll('#mp-tabs button[data-mptab]').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
          A.click && A.click(true);
          setMpTab(tabBtn.dataset.mptab);
        });
      });

      if (refreshRoomsBtn) {
        refreshRoomsBtn.addEventListener('click', () => {
          A.click && A.click(true);
          refreshPublicRooms(true);
        });
      }

      if (randomRoomBtn) {
        randomRoomBtn.addEventListener('click', async () => {
          A.click && A.click(true);
          randomRoomBtn.disabled = true;
          const prevTxt = randomRoomBtn.textContent;
          randomRoomBtn.textContent = 'SEARCHING...';
          try {
            const rooms = await refreshPublicRooms(true);
            const openRooms = (rooms || []).filter(r =>
              r && !r.hasPassword && r.roomId && r.roomId !== LO.Net.roomCode && (r.playerCount || 1) < (r.maxPlayers || 4)
            );
            if (openRooms.length) {
              const pick = openRooms[(Math.random() * openRooms.length) | 0];
              if (joinStatus) {
                joinStatus.textContent = `Match found! Joining ${pick.roomName || pick.hostCallsign || pick.roomId}...`;
                joinStatus.classList.remove('err');
              }
              await joinRoomWithPassSupport(pick.roomId, '');
            } else {
              const lockedRooms = (rooms || []).filter(r => r && r.hasPassword);
              if (joinStatus) {
                joinStatus.textContent = lockedRooms.length
                  ? 'Only password-protected public rooms are open right now — select one above to enter its password.'
                  : 'No open public rooms found right now. Switch to HOST to start one!';
                joinStatus.classList.toggle('err', false);
              }
            }
          } finally {
            randomRoomBtn.disabled = false;
            randomRoomBtn.textContent = prevTxt;
          }
        });
      }

      if (passCancelBtn) {
        passCancelBtn.addEventListener('click', () => {
          A.click && A.click(true);
          hidePassPrompt();
        });
      }
      const submitPassPrompt = () => {
        if (!pendingPassCode) return;
        const pwd = joinPassInput ? joinPassInput.value : '';
        if (!pwd) {
          if (joinStatus) {
            joinStatus.textContent = 'Enter the room password first.';
            joinStatus.classList.add('err');
          }
          if (joinPassInput) joinPassInput.focus();
          return;
        }
        joinRoomWithPassSupport(pendingPassCode, pwd);
      };
      if (passSubmitBtn) {
        passSubmitBtn.addEventListener('click', () => {
          A.click && A.click(true);
          submitPassPrompt();
        });
      }
      if (joinPassInput) {
        joinPassInput.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submitPassPrompt();
          }
        });
      }
      if (codeJoinInput) {
        codeJoinInput.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            joinRoomWithPassSupport(codeJoinInput.value, '', true);
          }
        });
      }

      if (hostVisSeg) {
        hostVisSeg.querySelectorAll('button[data-vis]').forEach(btn => {
          btn.addEventListener('click', () => {
            A.click && A.click(true);
            mpHostVisibility = btn.dataset.vis === 'private' ? 'private' : 'public';
            hostVisSeg.querySelectorAll('button[data-vis]').forEach(b => {
              b.classList.toggle('active', b === btn);
            });
            if (hostVisHint) {
              hostVisHint.textContent = mpHostVisibility === 'private'
                ? 'Invite-only — hidden from the public browser and Random Matchmaking.'
                : 'Listed in the public browser & Find Random Room.';
            }
          });
        });
      }

      if (hostPassSeg) {
        hostPassSeg.querySelectorAll('button[data-passmode]').forEach(btn => {
          btn.addEventListener('click', () => {
            A.click && A.click(true);
            mpHostPassRequired = btn.dataset.passmode === 'required';
            hostPassSeg.querySelectorAll('button[data-passmode]').forEach(b => {
              b.classList.toggle('active', b === btn);
            });
            if (hostPassWrap) hostPassWrap.hidden = !mpHostPassRequired;
            if (hostPassHint) {
              hostPassHint.textContent = mpHostPassRequired
                ? 'Players must enter this password to enter the lobby.'
                : 'Anyone with access can join without a password.';
            }
            if (mpHostPassRequired && hostPassInput) {
              setTimeout(() => hostPassInput.focus(), 0);
            }
          });
        });
      }

      if (hostPassToggle && hostPassInput) {
        hostPassToggle.addEventListener('click', () => {
          A.click && A.click(true);
          const showPlain = hostPassInput.type === 'password';
          hostPassInput.type = showPlain ? 'text' : 'password';
          hostPassToggle.textContent = showPlain ? 'HIDE' : 'SHOW';
        });
      }

      if (hostVerBtn) {
        hostVerBtn.addEventListener('click', () => {
          A.click && A.click(true);
          openPanel('versions', 'coop-join');
        });
      }

      const soloVerBtn = $('solo-ver-btn');
      if (soloVerBtn) {
        soloVerBtn.addEventListener('click', () => {
          A.click && A.click(true);
          openPanel('versions', 'solo-setup');
        });
      }

      document.querySelectorAll('#solo-mode-tabs button[data-solotab]').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
          A.click && A.click(true);
          setSoloModeTab(tabBtn.dataset.solotab);
        });
      });
      document.querySelectorAll('#host-mode-tabs button[data-hosttab]').forEach(tabBtn => {
        tabBtn.addEventListener('click', () => {
          A.click && A.click(true);
          setHostModeTab(tabBtn.dataset.hosttab);
        });
      });

      const matchesPreset = (cur, keys) => {
        const set = new Set(keys);
        return MOD_KEYS.every(k => !!cur[k] === set.has(k));
      };

      const bindModifierControls = (presetRowId, hintId, chkPrefix, getState, setState, startBtnId) => {
        const presetRowEl = $(presetRowId);
        const hintEl = $(hintId);
        const startBtnEl = startBtnId ? $(startBtnId) : null;
        const chks = {};
        MOD_KEYS.forEach(k => { chks[k] = $(chkPrefix + k); });

        const syncUI = () => {
          const cur = normalizeModifiers(getState());
          let activeCount = 0;
          MOD_KEYS.forEach(k => {
            if (cur[k]) activeCount++;
            if (chks[k]) chks[k].checked = !!cur[k];
          });
          if (presetRowEl) {
            presetRowEl.querySelectorAll('button[data-modpreset]').forEach(btn => {
              const p = btn.dataset.modpreset;
              const keys = MOD_PRESETS[p];
              btn.classList.toggle('active', Array.isArray(keys) && keys.length > 0 && matchesPreset(cur, keys));
            });
          }
          if (hintEl) hintEl.textContent = describeModifiers(cur);
          if (startBtnEl) {
            startBtnEl.textContent = activeCount > 0 ? `START MODDED RUN (${activeCount})` : 'START RUN (NO MODS)';
          }
        };

        if (presetRowEl) {
          presetRowEl.querySelectorAll('button[data-modpreset]').forEach(btn => {
            btn.addEventListener('click', () => {
              A.click && A.click(true);
              const p = btn.dataset.modpreset || 'clear';
              const keys = MOD_PRESETS[p] || [];
              const prev = normalizeModifiers(getState());
              const next = stripModifiers(prev);
              keys.forEach(k => { next[k] = true; });
              setState(normalizeModifiers(next));
              syncUI();
            });
          });
        }

        MOD_KEYS.forEach(k => {
          const chk = chks[k];
          if (!chk) return;
          chk.addEventListener('change', () => {
            A.click && A.click(true);
            const next = normalizeModifiers(getState());
            next[k] = !!chk.checked;
            setState(normalizeModifiers(next));
            syncUI();
          });
        });

        syncUI();
        return syncUI;
      };

      const formatDiffStatsHtml = (d) => {
        if (!d) return '';
        const spd = Number(d.enemySpeed || 1).toFixed(2).replace(/\.?0+$/, '') + '×';
        const hear = Number(d.hearMult || 1).toFixed(2).replace(/\.?0+$/, '') + '×';
        const dmg = Number(d.damageMult || 1).toFixed(2).replace(/\.?0+$/, '') + '×';
        const bat = Number(d.batteryDrain || 1).toFixed(2).replace(/\.?0+$/, '') + '×';
        const stam = Number(d.staminaDrain || 1).toFixed(2).replace(/\.?0+$/, '') + '×';
        const snOn = (typeof d.sneakyWindowOn === 'number') ? d.sneakyWindowOn : 2.5 * (d.sneakyWindowMult || 1);
        const snOff = (typeof d.sneakyWindowOff === 'number') ? d.sneakyWindowOff : 3.5 * (d.sneakyWindowMult || 1);
        const mimLim = (4.0 * (d.mimicLimitMult || 1)).toFixed(2) + 's';
        const mimPull = Math.round(((typeof d.mimicPullMult === 'number') ? d.mimicPullMult : 0.5) * 100) + '%';
        const hMin = (typeof d.houndMinT === 'number' ? d.houndMinT : 90) / 60;
        const hMax = (typeof d.houndMaxT === 'number' ? d.houndMaxT : 300) / 60;
        const hRange = (Number.isInteger(hMin) ? hMin : hMin.toFixed(1)) + '–' + (Number.isInteger(hMax) ? hMax : hMax.toFixed(1)) + 'm';
        const cells = [
          ['SPEED', spd],
          ['HEARING', hear],
          ['DAMAGE', dmg],
          ['BATTERY', bat],
          ['SPRINT', stam],
          ['SNEAKY', `${snOn.toFixed(2)}/${snOff.toFixed(2)}s`],
          ['MIMIC', `${mimLim} · ${mimPull}`],
          ['HOUND CD', hRange],
        ];
        const tags = [];
        if (d.ambushLethal === false) tags.push('NON-LETHAL AMBUSHES');
        if (d.noBandages) tags.push('NO BANDAGES');
        if (typeof d.houndStaminaDrain === 'number') tags.push(`${Number(d.houndStaminaDrain).toFixed(1)}× VS HOUND`);
        if (d.angryKick) tags.push('ANGRY KICK');
        const cellsHtml = cells.map(([k, v]) => `<div class="diff-stat-cell"><span>${k}</span><strong>${v}</strong></div>`).join('');
        const tagsHtml = tags.length ? `<div class="diff-stat-tags">${tags.map(t => `<span class="diff-stat-tag${t === 'ANGRY KICK' ? ' danger' : ''}">${t}</span>`).join('')}</div>` : '';
        return cellsHtml + tagsHtml;
      };

      const bindDifficultyControls = (segIds, hintId, getState, setState, statsIds, warnIds) => {
        const segEls = (Array.isArray(segIds) ? segIds : [segIds]).map(id => $(id)).filter(Boolean);
        const hintEl = $(hintId);
        const statsEls = (Array.isArray(statsIds) ? statsIds : (statsIds ? [statsIds] : [])).map(id => $(id)).filter(Boolean);
        const warnEls = (Array.isArray(warnIds) ? warnIds : (warnIds ? [warnIds] : [])).map(id => $(id)).filter(Boolean);
        const syncUI = () => {
          const cur = normalizeModifiers(getState());
          if (!isDiffUnlocked(cur.difficulty)) {
            cur.difficulty = 'normal';
            setState(normalizeModifiers(cur));
          }
          const d = (LO.DIFFICULTIES && LO.DIFFICULTIES[cur.difficulty]) || { label: 'NORMAL', desc: '' };
          segEls.forEach(segEl => {
            segEl.querySelectorAll('button[data-diff]').forEach(btn => {
              const unlocked = isDiffUnlocked(btn.dataset.diff);
              btn.classList.toggle('locked', !unlocked);
              btn.classList.toggle('active', unlocked && btn.dataset.diff === cur.difficulty);
              btn.setAttribute('aria-disabled', unlocked ? 'false' : 'true');
              if (!unlocked) btn.title = 'Locked — escape on Normal or harder to unlock.';
              else btn.removeAttribute('title');
            });
          });
          if (hintEl) {
            hintEl.textContent = d.desc || '';
            hintEl.dataset.diff = cur.difficulty;
          }
          const statsHtml = formatDiffStatsHtml(d);
          statsEls.forEach(el => {
            el.innerHTML = statsHtml;
            el.dataset.diff = cur.difficulty;
          });
          const showUnfairWarn = !!d.angryKick;
          warnEls.forEach(el => { el.hidden = !showUnfairWarn; });
        };
        segEls.forEach(segEl => {
          segEl.querySelectorAll('button[data-diff]').forEach(btn => {
            btn.addEventListener('click', () => {
              const target = normalizeDiffId(btn.dataset.diff);
              if (!isDiffUnlocked(target)) {
                A.click && A.click(false);
                if (hintEl) {
                  hintEl.textContent = 'Locked — escape on Normal or harder once to unlock.';
                  hintEl.dataset.diff = 'locked';
                }
                return;
              }
              A.click && A.click(true);
              const prev = normalizeModifiers(getState());
              prev.difficulty = target;
              setState(normalizeModifiers(prev));
              syncUI();
            });
          });
        });
        syncUI();
        return syncUI;
      };
      const syncSoloDiffUI = bindDifficultyControls(
        ['solo-diff-seg', 'solo-mod-diff-seg'],
        'solo-diff-hint',
        () => soloModifiers,
        next => { soloModifiers = next; },
        ['solo-diff-stats', 'solo-mod-diff-stats'],
        ['solo-unfair-warn', 'solo-mod-unfair-warn']
      );
      const syncHostDiffUI = bindDifficultyControls(
        ['coop-host-diff-seg', 'coop-host-mod-diff-seg'],
        'coop-host-diff-hint',
        () => hostModifiers,
        next => { hostModifiers = next; },
        ['coop-host-diff-stats', 'coop-host-mod-diff-stats'],
        ['coop-host-unfair-warn', 'coop-host-mod-unfair-warn']
      );
      if (LO.events && typeof LO.events.addEventListener === 'function') {
        LO.events.addEventListener('progression-updated', () => { syncSoloDiffUI(); syncHostDiffUI(); });
      }

      bindModifierControls(
        'solo-mod-presets',
        'solo-mod-hint',
        'solo-mod-chk-',
        () => soloModifiers,
        next => { soloModifiers = next; },
        'solo-mod-start-btn'
      );
      bindModifierControls(
        'coop-host-mod-presets',
        'coop-host-mod-hint',
        'coop-host-mod-chk-',
        () => hostModifiers,
        next => { hostModifiers = next; },
        null
      );
      setSoloModeTab(soloModeTab);
      setHostModeTab(hostModeTab);

      if (lobbyVisBtn) {
        lobbyVisBtn.addEventListener('click', () => {
          if (!LO.Net || !LO.Net.isHost || !LO.Net.isHost() || LO.Net.inGame) return;
          A.click && A.click(true);
          const nextVis = LO.Net.hostVisibility === 'private' ? 'public' : 'private';
          if (LO.Net.setRoomVisibility) LO.Net.setRoomVisibility(nextVis);
        });
      }

      LO.Net.onLobbyUpdate = (players, roomCode) => {
        if (codeDisplay) codeDisplay.textContent = roomCode || '-----';
        if (startBtn) startBtn.style.display = LO.Net.isHost() ? '' : 'none';
        if (lobbyRoomMeta) {
          const visLabel = LO.Net.hostVisibility === 'private' ? 'Private' : 'Public';
          const lockLabel = (LO.Net.hostHasPassword || !!LO.Net.hostPassword) ? 'Password Protected' : 'Open';
          const modLabel = formatModifierLabel(LO.Net.hostModifiers);
          const namePart = LO.Net.hostRoomName ? `${LO.Net.hostRoomName} · ` : '';
          lobbyRoomMeta.textContent = roomCode ? `${namePart}${visLabel} · ${lockLabel} · ${modLabel}` : '';
        }
        if (lobbyVisBtn) {
          const canToggleVis = !!(LO.Net.isHost && LO.Net.isHost() && !LO.Net.inGame);
          lobbyVisBtn.style.display = canToggleVis ? '' : 'none';
          if (canToggleVis) {
            lobbyVisBtn.textContent = LO.Net.hostVisibility === 'private' ? 'MAKE PUBLIC' : 'MAKE PRIVATE';
          }
        }
        if (LO.Net.isClient() && LO.Net.hostVersion) applyHostVersion(LO.Net.hostVersion);
        else syncCoopVersionBadge();
        updateMatchIdWatermark();
        if (rosterEl) {
          const list = Array.isArray(players) ? players.filter(m => m && !m.hiddenAdmin) : [];
          let html = '';
          for (let i = 0; i < LO.Net.MAX_PLAYERS; i++) {
            const p = list.find(m => m.slot === i) || list[i];
            if (p) {
              const role = p.id === 'host' ? 'HOST' : (p.id === LO.Net.localId ? 'YOU' : 'READY');
              const vs = LO.Net.getVoiceState ? LO.Net.getVoiceState(p.id) : { hasMic: !!p.hasMic, muted: !!p.muted, speaking: false };
              const m = rosterMicMeta(vs);
              const pingTag = p.id === 'host'
                ? '<span class="coop-ping-tag" style="display:none"></span>'
                : `<span class="coop-ping-tag ${typeof p.ping === 'number' ? pingQuality(p.ping) : ''}">${typeof p.ping === 'number' ? Math.round(p.ping) + ' ms' : '-- ms'}</span>`;
              html += `<div class="coop-slot${m.state === 'talking' ? ' talking' : ''}" data-pid="${escHtml(p.id)}">
                <span class="coop-slot-left">
                  <i class="coop-swatch" style="background:${escHtml(p.color || '#4a78a8')}"></i>
                  <span class="coop-slot-name">${escHtml(p.name)}</span>
                  <span class="coop-speak-ico ${m.cls}" data-vstate="${m.state}" title="${m.title}" aria-label="${m.title}">${SPEAK_ICO_SVG}</span>
                </span>
                <span class="coop-slot-right">
                  ${pingTag}
                  <span class="coop-mic-pill ${m.cls}" data-vstate="${m.state}" title="${m.title}">${m.html}</span>
                  <span class="coop-badge ${p.id === 'host' ? 'host' : ''}">${role}</span>
                </span>
              </div>`;
            } else {
              html += `<div class="coop-slot empty"><span class="coop-slot-left">Waiting for investigator...</span><span class="coop-badge">OPEN</span></div>`;
            }
          }
          rosterEl.innerHTML = html;
        }
        updateVoiceUI();
      };

      if (copyBtn) {
        copyBtn.addEventListener('click', () => {
          if (LO.Net.roomCode && navigator.clipboard) {
            navigator.clipboard.writeText(LO.Net.roomCode);
            if (lobbyStatus) lobbyStatus.textContent = 'Copied room code: ' + LO.Net.roomCode;
          }
        });
      }

      LO.Net.onDisconnect = reason => {
        const msg = reason || 'Disconnected from host.';
        resetAfkActivity();
        clearChatLogs();
        updateVoiceUI();
        if (state !== 'title' && state !== 'gate') {
          goTitle();
          showHint(msg, 5000);
        } else if (joinStatus) {
          joinStatus.textContent = msg;
          joinStatus.classList.add('err');
        }
      };

      LO.Net.onMessage = (senderId, msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'start_run') {
          resetAfkActivity();
          coopTeamWiped = false;
          _waitingCoopLaunch = false;
          _pendingCoopLaunch = false;
          _coopLoadBarrierId = msg.barrierId || 0;
          LO.activeRunMods = normalizeModifiers(msg.modifiers || (Net && Net.hostModifiers));
          if (Array.isArray(Net.players)) {
            Net.players = Net.players.filter(p => !p.left);
            Net.players.forEach(p => { p.alive = !p.hiddenAdmin; p.downed = false; p.bleedout = 0; p.hidden = false; p.hideSpotIdx = -1; p.health = 100; });
          }
          LO.Net.inGame = true;
          startGame(false, msg.seed, msg.evSeed, msg.barrierId);
        } else if (msg.type === 'client_loaded') {
          if (Net.isHost() && _coopLoadBarrierActive && (!msg.barrierId || msg.barrierId === _coopLoadBarrierId)) {
            _coopLoadedPeers.add(senderId);
            checkCoopAllLoaded();
          }
        } else if (msg.type === 'load_wait_status') {
          if (!Net.isHost() && state === 'loading' && _waitingCoopLaunch && (!msg.barrierId || msg.barrierId === _coopLoadBarrierId)) {
            setLoadingProgress(100, `WAITING FOR INVESTIGATORS (${msg.ready || 0}/${msg.total || 1} READY)...`);
          }
        } else if (msg.type === 'coop_launch') {
          if (!Net.isHost() && (!msg.barrierId || msg.barrierId === _coopLoadBarrierId)) {
            if (state === 'loading') {
              if (_waitingCoopLaunch) {
                proceedAfterLoading(false);
              } else {
                _pendingCoopLaunch = true;
              }
            }
          }
        } else if (msg.type === 'admin_midjoin') {
          _loadToken++;
          _pendingBeginPlay = false;
          if (_startGameTimer) { clearTimeout(_startGameTimer); _startGameTimer = null; }
          if (cutscene) endCutscene();
          const rs = msg.runState || {};
          LO.activeRunMods = normalizeModifiers(rs.modifiers || (Net && Net.hostModifiers));
          coopTeamWiped = false;
          LO.Net.inGame = true;
          A.init();
          A.stopVoices();
          hideAllScreens();
          const seedArg = rs.seed !== null && rs.seed !== undefined ? rs.seed : undefined;
          const evSeedArg = rs.evSeed !== null && rs.evSeed !== undefined ? rs.evSeed : undefined;
          resetRun(seedArg, evSeedArg);
          if (world && world.evidence && Array.isArray(rs.foundIds)) {
            const idSet = new Set(rs.foundIds);
            world.evidence.forEach(e => { e.found = idSet.has(e.id); });
            evidenceCount = world.evidence.filter(e => e.found).length;
          } else if (typeof rs.evidenceCount === 'number') {
            evidenceCount = rs.evidenceCount;
          }
          if (rs.mapTaken && world && world.wallMap) {
            world.wallMap.taken = true;
            if (world.wallMap.mesh) world.wallMap.mesh.visible = false;
            if (world.wallMap.building) world.wallMap.building.hasMap = false;
            if (player) player.hasMap = true;
          }
          if (typeof rs.gameTime === 'number') gameTime = rs.gameTime;
          endingQueued = !!rs.endingQueued;
          if (rs.mission) applyMissionSync(rs.mission);
          updateEvidenceUI();
          syncRemotePlayersRoster();
          if (msg.adminHidden) {
            const me = Net.getPlayer ? Net.getPlayer(Net.localId) : null;
            if (me) { me.alive = false; me.hiddenAdmin = true; }
            if (player) { player.alive = false; player.enabled = false; }
            const aliveMates = Net.players.filter(p => p && !p.left && !p.hiddenAdmin && p.alive !== false && p.id !== Net.localId);
            const targetId = aliveMates.length ? aliveMates[0].id : 'host';
            enterSpectate(targetId);
            showHint(`Admin joined match ${Net.roomCode} (hidden spectator).`, 3500);
          } else {
            beginPlay();
            showHint(`Admin joined match ${Net.roomCode}.`, 3500);
          }
          updateMatchIdWatermark();
        } else if (msg.type === 'world_snap') {
          lastWorldSnap = msg;
          if (typeof msg.stormRain === 'number') storm.targetRain = msg.stormRain;
          if (Array.isArray(msg.evIds) && world && Array.isArray(world.evidence)) {
            applyEvidenceSync(msg.evIds, null, null, false, null);
          }
          if (msg.mission) applyMissionSync(msg.mission);
          if (Net.isClient && Net.isClient() && V().extendedMission && world && (state === 'play' || state === 'spectate')) {
            updateMission(0);
          }
        } else if (msg.type === 'storm_bolt') {
          if (Net.isClient && Net.isClient() && (state === 'play' || state === 'spectate')) {
            triggerStormLightning(msg.str, msg.bx, msg.bz, msg.thDelay, true);
          }
        } else if (msg.type === 'fuel_pickup') {
          if (!Net.isHost() || !world || !Array.isArray(world.fuelCans)) return;
          const can = world.fuelCans[msg.idx];
          if (can && !can.taken) {
            can.taken = true;
            if (can.mesh) can.mesh.visible = false;
            broadcastMissionSync();
          }
        } else if (msg.type === 'dish_pickup') {
          if (!Net.isHost() || !world || !world.satelliteDish) return;
          if (!mission.dishTaken && !mission.dishInstalled) {
            applyDishTaken(true, senderId);
            broadcastMissionSync();
          }
        } else if (msg.type === 'dish_install') {
          if (!Net.isHost() || !world || !world.cellTower) return;
          if (!mission.dishInstalled) {
            applyDishInstalled(true);
            if (mission.phase === 'uploading' && mission.uploadStalled) {
              resumeUploadAfterDishInstall(false);
            } else {
              syncTowerState();
              updateMissionUI();
              broadcastMissionSync();
            }
          }
        } else if (msg.type === 'gen_start') {
          if (!Net.isHost() || !world || !Array.isArray(world.generators)) return;
          const gen = world.generators[msg.idx];
          if (gen && !gen.active) {
            if (gen.setActive) gen.setActive(true); else gen.active = true;
            mission.gensMask |= (1 << gen.idx);
            A.generatorStart && A.generatorStart(gen.pos);
            if (siren) siren.hearNoise(gen.pos, 68);
            syncTowerState();
            updateMissionUI();
            broadcastMissionSync();
          }
        } else if (msg.type === 'tower_upload') {
          if (Net.isHost() && V().extendedMission && mission.phase === 'gather' && evidenceCount >= EVIDENCE_NEEDED && gensCount() >= 3 && getTowerPresence().allAtop) {
            beginUploadPhase(false);
          }
        } else if (msg.type === 'bmt_key_pickup') {
          if (!Net.isHost() || !world || !world.basementKey) return;
          if (!mission.basementKeyTaken) { applyBasementKeyTaken(true, senderId); broadcastMissionSync(); }
        } else if (msg.type === 'bmt_unlock') {
          if (!Net.isHost() || !world || !world.secretBasement) return;
          if (!mission.basementUnlocked) { applyBasementUnlocked(true); broadcastMissionSync(); }
        } else if (msg.type === 'stabilizer_pickup') {
          if (!Net.isHost() || !world || !world.signalStabilizer) return;
          if (!mission.stabilizerTaken && !mission.stabilizerInstalled) { applyStabilizerTaken(true, senderId); broadcastMissionSync(); }
        } else if (msg.type === 'stabilizer_install') {
          if (!Net.isHost() || !world || !world.cellTower) return;
          if (!mission.stabilizerInstalled) { applyStabilizerInstalled(true); broadcastMissionSync(); }
        } else if (msg.type === 'tower_stabilize') {
          if (Net.isHost() && V().extendedMission && mission.phase === 'uploading' && mission.dishInstalled && (mission.uploadDuration - mission.uploadProgress) <= 10.5 && !mission.signalStabilized) {
            triggerSignalStabilized(false);
          }
        } else if (msg.type === 'tower_override') {
          if (Net.isHost() && V().extendedMission && mission.phase === 'uploading' && mission.dishInstalled && (mission.uploadDuration - mission.uploadProgress) <= 10.5 && !mission.secretOverride && !mission.signalStabilized) {
            triggerSecretOverride(false);
          }
        } else if (msg.type === 'tower_zipline') {
          if (Net.isHost() && V().extendedMission && mission.phase === 'uploading' && (mission.uploadDuration - mission.uploadProgress) <= 10.25) {
            if (!mission.ziplineGrace) {
              mission.ziplineGrace = true;
              broadcastMissionSync();
            }
          }
        } else if (msg.type === 'evacuate_start') {
          if (Net.isHost() && V().extendedMission && mission.phase === 'evacuate') {
            if (mission.escapedIds && senderId) mission.escapedIds.add(senderId);
            Net.broadcast({ type: 'player_escaped', id: senderId });
            if (allLivingPlayersEscaped()) mission.evacFrozen = true;
            const rpEsc = Net.getPlayer && Net.getPlayer(senderId);
            const escName = (rpEsc && rpEsc.name) || 'A teammate';
            if (state === 'play' || state === 'spectate') showHint(`${escName} reached the patrol car!`, 2600);
          }
        } else if (msg.type === 'player_escaped') {
          if (mission.escapedIds && msg.id) mission.escapedIds.add(msg.id);
          if (Net.isCoop && msg.id !== Net.localId && (state === 'play' || state === 'spectate')) {
            const rpEsc = Net.getPlayer && Net.getPlayer(msg.id);
            const escName = (rpEsc && rpEsc.name) || 'A teammate';
            showHint(`${escName} reached the patrol car!`, 2600);
          }
        } else if (msg.type === 'mission_sync') {
          applyMissionSync(msg);
        } else if (msg.type === 'berserk_timeout') {
          triggerBerserkTimeout(true);
        } else if (msg.type === 'sneaky_wave') {
          if (!isEntityLockoutActive() && sneaky && !sneaky.attacking) {
            sneaky.waveActive = true;
            sneaky.timer = Math.random() * 10;
          }
        } else if (msg.type === 'sneaky_result') {
          if (Net.isHost() && sneaky && sneaky.finishHostAmbush) sneaky.finishHostAmbush();
        } else if (msg.type === 'fast_wave') {
          if (!isEntityLockoutActive() && fastone && player && fastone.triggerLocalAttack) {
            fastone.triggerLocalAttack(player, gameTime);
          }
        } else if (msg.type === 'fastone_breach') {
          if (Net.isHost() && siren && siren.investigateFence && V().fastoneV2) {
            siren.investigateFence({ x: msg.x || 0, z: msg.z || 0 });
          }
        } else if (msg.type === 'cut_skip') {
          if (Net.isHost() && (state === 'loading' || state === 'opening' || cutscene)) {
            hostRegisterCutSkipVote(senderId);
          }
        } else if (msg.type === 'cut_skip_state') {
          if (Net.isClient && Net.isClient()) {
            const voted = Array.isArray(msg.votedIds) ? msg.votedIds : [];
            _cutSkipVotes.clear();
            voted.forEach(id => { if (id) _cutSkipVotes.add(id); });
            _cutSkipVoteCount = typeof msg.count === 'number' ? msg.count : _cutSkipVotes.size;
            _cutSkipVoteTotal = typeof msg.total === 'number' ? msg.total : getCutSkipEligibleIds().length;
            _cutSkipLocalVoted = !!(Net.localId && _cutSkipVotes.has(Net.localId));
            if (state === 'opening') updateCutSkipUI();
          }
        } else if (msg.type === 'begin_play') {
          _coopLoadBarrierActive = false;
          const wasWaitingLaunch = _waitingCoopLaunch;
          _waitingCoopLaunch = false;
          _pendingCoopLaunch = false;
          if (_clientLoadedRetryTimer) { clearInterval(_clientLoadedRetryTimer); _clientLoadedRetryTimer = null; }
          if (state === 'loading') {
            if (wasWaitingLaunch) {
              proceedAfterLoading(true);
            } else {
              _pendingBeginPlay = true;
            }
          } else {
            if (typeof endCutscene === 'function') endCutscene();
            if (typeof beginPlay === 'function') beginPlay();
          }
        } else if (msg.type === 'p_meta') {
          const rp = remotePlayers.get(senderId);
          if (rp) {
            if (typeof msg.health === 'number') rp.health = msg.health;
            if (msg.hideSpotIdx !== undefined) rp.hideSpotIdx = msg.hideSpotIdx;
            if (msg.hidden !== undefined) rp.hidden = !!msg.hidden;
            if (msg.downed !== undefined) rp.downed = !!msg.downed;
            if (typeof msg.bleedout === 'number') rp.bleedout = Math.max(0, msg.bleedout);
            syncHideSpotOccupation(senderId, rp.hidden && rp.alive !== false, rp.hideSpotIdx, rp);
          }
        } else if (msg.type === 'p_state') {
          syncRemotePlayersRoster();
          const mate = Net.getPlayer ? Net.getPlayer(senderId) : null;
          if (mate && mate.alive === false) msg.alive = false;
          if (mate && msg.downed !== undefined) {
            mate.downed = !!msg.downed;
            if (typeof msg.bleedout === 'number') mate.bleedout = Math.max(0, msg.bleedout);
          }
          const rp = remotePlayers.get(senderId);
          if (rp) {
            const firstSync = !rp._hasNetSync;
            rp.applyNetState(msg);
            syncHideSpotOccupation(senderId, rp.hidden && rp.alive !== false, rp.hideSpotIdx, rp);
            if (firstSync && msg.x !== undefined) {
              rp.pos.set(msg.x, msg.y || 0, msg.z);
              rp.yaw = msg.yaw !== undefined ? msg.yaw : rp.yaw;
              rp._hasNetSync = true;
            }
          }
        } else if (msg.type === 'ev_found') {
          if (!Net.isHost() || !world || !world.evidence) return;
          const ev = world.evidence.find(e => e.id === msg.evId);
          if (!ev) return;
          const wasFound = !!ev.found;
          if (!wasFound) {
            ev.found = true;
            evidenceCount = world.evidence.filter(e => e.found).length;
            lastEvidenceTime = gameTime;
            if (ev === hintTarget) hintTarget = null;
            A.evidenceSting();
            updateEvidenceUI();
          } else {
            evidenceCount = world.evidence.filter(e => e.found).length;
          }
          const finder = Net.getPlayer ? Net.getPlayer(senderId) : null;
          const finderName = finder ? finder.name : 'Teammate';
          if (!wasFound) {
            showHint(`${finderName} photographed: ${ev.name}`, 3600);
          }
          Net.broadcast({
            type: 'ev_sync',
            foundIds: world.evidence.filter(e => e.found).map(e => e.id),
            evidenceCount,
            evName: ev.name,
            finderName,
            finderId: senderId,
          });
          Net.pushRoomHeartbeat && Net.pushRoomHeartbeat();
          if (evidenceCount >= EVIDENCE_NEEDED && !endingQueued) onEvidenceGoalReached();
        } else if (msg.type === 'ev_sync') {
          applyEvidenceSync(msg.foundIds, msg.evName, msg.finderName, !!msg.reset, msg.finderId);
        } else if (msg.type === 'ending_queue') {
          if (!endingQueued) {
            endingQueued = true;
            if (player) { player.calm = true; player.noSilent = true; player.exposure = 0; }
            if (fastone) fastone.clearHighlight();
            A.setTenant(0); A.setSilentOne(0); A.setMothFlutter(0); A.setExposure(0);
            A.setSirenGrowl && A.setSirenGrowl(0); A.setFastGrowl && A.setFastGrowl(0);
            setTimeout(async () => {
              if (state !== 'play' && state !== 'spectate') return;
              await A.say('player', 'That\'s enough. Sending everything to the county sheriff now.');
              if (state !== 'play' && state !== 'spectate') return;
              await A.say('radio', 'Hollow Creek caller, we received your photos. Stay where you are. All units, heavy response to Hollow Creek. This is not a drill. I repeat, this is not a drill.');
              if (state !== 'play' && state !== 'spectate') return;
              await A.say('player', 'They\'re coming. They\'re actually coming.');
            }, 2500);
          }
        } else if (msg.type === 'ending_start') {
          if (state === 'play' || state === 'spectate' || state === 'paused') startEnding(msg.endingType);
        } else if (msg.type === 'pickup_taken') {
          if (!Net.isHost()) return;
          const p = world && world.pickups && world.pickups[msg.idx];
          if (p && !p.taken) {
            p.taken = true;
            if (p.mesh) p.mesh.visible = false;
            Net.broadcast({ type: 'pickup_sync', idx: msg.idx });
          }
        } else if (msg.type === 'pickup_sync') {
          const p = world && world.pickups && world.pickups[msg.idx];
          if (p) { p.taken = true; if (p.mesh) p.mesh.visible = false; }
        } else if (msg.type === 'map_found') {
          if (!Net.isHost()) return;
          const wm = world && world.wallMap;
          if (wm && !wm.taken) {
            wm.taken = true;
            if (wm.mesh) wm.mesh.visible = false;
            if (wm.building) wm.building.hasMap = false;
            if (player) player.hasMap = true;
            A.pickup();
            const finder = Net.getPlayer ? Net.getPlayer(senderId) : null;
            const finderName = finder ? finder.name : 'Teammate';
            showHint(`${finderName} picked up the Town Map! Press ${LO.isTouch ? 'MAP' : 'M or Tab'} to view.`, 5000);
            Net.broadcast({ type: 'map_sync', finderName });
          }
        } else if (msg.type === 'map_sync') {
          const wm = world && world.wallMap;
          if (wm) {
            wm.taken = true;
            if (wm.mesh) wm.mesh.visible = false;
            if (wm.building) wm.building.hasMap = false;
          }
          if (player && !player.hasMap) {
            player.hasMap = true;
            A.pickup();
            const who = msg.finderName || 'Teammate';
            showHint(`${who} picked up the Town Map! Press ${LO.isTouch ? 'MAP' : 'M or Tab'} to view.`, 5000);
          }
        } else if (msg.type === 'flare_throw') {
          if (Net.isHost()) Net.broadcast(msg, senderId);
          if (msg.fromId !== Net.localId && player && player.spawnFlareProjectile) {
            player.spawnFlareProjectile({ x: msg.x, y: msg.y, z: msg.z }, { x: msg.vx, y: msg.vy, z: msg.vz }, true);
          }
        } else if (msg.type === 'rock_throw') {
          if (Net.isHost()) Net.broadcast(msg, senderId);
          if (msg.fromId !== Net.localId) spawnRemoteRock(msg);
        } else if (msg.type === 'noise_evt') {
          if (!Net.isHost()) return;
          const pos = { x: msg.x || 0, y: msg.y || 0, z: msg.z || 0 };
          if (msg.kind === 'flare' && entitiesV285 && entitiesV285.onFlarePulse && V().v285) {
            entitiesV285.onFlarePulse(pos);
          }
          if (siren && siren.hearNoise) siren.hearNoise(pos, msg.radius || 20);
          if (msg.kind === 'shutter') {
            Net.broadcast({ type: 'remote_photo', id: senderId });
          } else if (msg.kind && msg.kind !== 'jump' && msg.kind !== 'land' && msg.kind !== 'kicked' && msg.kind !== 'rock' && msg.kind !== 'flare') {
            Net.broadcast({ type: 'remote_sfx', kind: msg.kind, x: pos.x, y: pos.y, z: pos.z, fromId: senderId });
          }
        } else if (msg.type === 'remote_photo') {
          if (msg.id && msg.id !== Net.localId) {
            const rp = remotePlayers.get(msg.id);
            if (rp && rp.triggerPhotoFlash) rp.triggerPhotoFlash();
          }
        } else if (msg.type === 'haz_state') {
          if (Net.isHost()) Net.broadcast(msg, senderId);
          if (hazards && hazards.applyRemoteState) hazards.applyRemoteState(msg.idx, msg.st);
        } else if (msg.type === 'remote_sfx') {
          if (msg.fromId === Net.localId) return;
          const pos = { x: msg.x || 0, y: msg.y || 0, z: msg.z || 0 };
          if (msg.kind === 'powerline' && A.hazardZap) A.hazardZap(pos);
          else if (msg.kind === 'beartrap' && A.hazardTrapSnap) A.hazardTrapSnap(pos);
          else if (msg.kind === 'steam' && A.hazardSteamBurn) A.hazardSteamBurn(pos);
          else if (msg.kind === 'glass' && A.hazardGlass) A.hazardGlass(pos);
          else if (msg.kind === 'floorboard' && A.hazardCreak) A.hazardCreak(pos);
          else if (msg.kind === 'crow' && A.crowScreech) A.crowScreech(pos);
        } else if (msg.type === 'moth_shriek') {
          const pos = { x: msg.x || 0, y: msg.y || 2, z: msg.z || 0 };
          if (state === 'play') unlockEntityDossier('moth');
          if (A.mothShriek) A.mothShriek(pos);
          if (player && player.alive) player.shake = Math.max(player.shake, 0.5);
          if (msg.targetId === Net.localId && player && player.alive && player.damage) {
            player.damage(msg.dmg || (V().mothDamage || 20), 'moth');
          }
        } else if (msg.type === 'siren_sfx' && msg.evt && siren) {
          const e = msg.evt;
          if (e.kind === 'echo') {
            if (A.echoPing) A.echoPing(siren.voice);
            siren.onEcho && siren.onEcho(siren.distToPlayer || 0);
          } else if (e.kind === 'siren') {
            A.siren && A.siren(siren.voice, e.sirenKind, e.loud);
          } else if (e.kind === 'static') {
            A.staticBurst && A.staticBurst(siren.voice, e.dur, e.vol);
          } else if (e.kind === 'creak') {
            A.creak && A.creak(siren.voice);
          } else if (e.kind === 'say' && !A.still) {
            if (e.lineKind === 'static') A.staticBurst && A.staticBurst(siren.voice, 1.2, 0.6);
            else if (e.lineKind === 'radio') A.radioGarble && A.radioGarble(siren.voice, 2.2, 0.7);
            else if (e.line) A.say('siren', e.line, { panner: siren.voice && siren.voice.panner, pos: siren.pos, urgent: e.lineKind === 'hunt' });
          } else if (e.kind === 'decoy' && !A.still && siren.playDecoy) {
            siren.playDecoy({ x: e.x || 0, z: e.z || 0 }, e.lineKind, e.line, true);
          }
        } else if (msg.type === 'world_evt') {
          if (msg.kind === 'power_flicker') {
            triggerGridFlicker(msg.dur || 2.2, true);
          } else if (msg.kind === 'smash_building' && world && world.buildings && world.smashBuilding) {
            const b = world.buildings.find(x => x.id === msg.bId);
            if (b) {
              world.smashBuilding(b, { x: msg.x || 0, z: msg.z || 0 }, { x: msg.dx || 0, z: msg.dz || 1 }, { forceAll: !!msg.forceAll });
              A.buildingSmash && A.buildingSmash({ x: msg.x || 0, y: 2, z: msg.z || 0 });
              if (player && player.alive) {
                const d = Math.hypot((msg.x || 0) - player.pos.x, (msg.z || 0) - player.pos.z);
                if (d < 120) player.shake = Math.max(player.shake, Math.max(0.4, 1.25 * (1 - d / 120)));
                if (d < 100) player.triggerDizzy(Math.max(0.45, 1.15 * (1 - d / 100)));
                if (d < 125) fireBerserkShockwave(Math.max(0.45, Math.min(1.5, (msg.forceAll ? 1.5 : 1.05) * (1 - d / 125))), { x: msg.x || 0, y: 2, z: msg.z || 0 });
              }
            }
          } else if (msg.kind === 'smash_radius' && world && world.smashBuildingsInRadius) {
            const smashed = world.smashBuildingsInRadius(msg.x || 0, msg.z || 0, msg.radius || 15.5, { x: msg.dx || 0, z: msg.dz || 1 }, { forceAll: true });
            if (smashed > 0) {
              A.buildingSmash && A.buildingSmash({ x: msg.x || 0, y: 2, z: msg.z || 0 });
              if (player && player.alive) {
                const curSpot = player.hidden || (player.hideAnim && player.hideAnim.spot);
                if (curSpot && curSpot.disabled && (player.hidden || player.hideAnim)) player.ejectFromHide();
                const d = Math.hypot((msg.x || 0) - player.pos.x, (msg.z || 0) - player.pos.z);
                if (d < 120) player.shake = Math.max(player.shake, Math.max(0.4, 1.25 * (1 - d / 120)));
                if (d < 100) player.triggerDizzy(Math.max(0.45, 1.15 * (1 - d / 100)));
                if (d < 125) fireBerserkShockwave(Math.max(0.5, Math.min(1.55, 1.55 * (1 - d / 125))), { x: msg.x || 0, y: 2, z: msg.z || 0 });
              }
            }
          }
        } else if (msg.type === 'eject_hide') {
          if (player && (player.hidden || player.hideAnim)) player.ejectFromHide();
        } else if (msg.type === 'player_caught') {
          if (msg.down) enterDownedState('siren');
          else finalizeDeath('siren', true);
        } else if (msg.type === 'player_kill') {
          if (msg.down) enterDownedState(msg.cause || 'fastone');
          else dieBy(msg.cause || 'fastone');
        } else if (msg.type === 'player_downed') {
          const dId = msg.id || senderId;
          const mate = Net.getPlayer ? Net.getPlayer(dId) : null;
          if (mate && mate.alive !== false) {
            mate.downed = true;
            mate.bleedout = msg.bleedout || 35;
            mate.health = 0;
          }
          const rp = remotePlayers.get(dId);
          if (rp) {
            syncHideSpotOccupation(dId, false, -1, rp);
            rp.downed = true;
            rp.bleedout = msg.bleedout || 35;
            rp.health = 0;
          }
          if (dId !== Net.localId) {
            showHint(`${(mate && mate.name) || 'Teammate'} is DOWNED — hold [E] near them to revive!`, 4200);
          }
          if (typeof updateCoopTeamHUD === 'function') updateCoopTeamHUD();
          if (Net.isHost()) {
            Net.broadcast({ type: 'player_downed', id: dId, cause: msg.cause || 'siren', bleedout: msg.bleedout || 35 }, senderId);
            checkMatchOver();
          }
        } else if (msg.type === 'revive_teammate') {
          if (!Net.isHost()) return;
          const tid = msg.targetId;
          const mate = Net.getPlayer ? Net.getPlayer(tid) : null;
          if (!mate || mate.alive === false || !mate.downed) return;
          mate.downed = false;
          mate.bleedout = 0;
          mate.health = 35;
          const reviver = Net.getPlayer ? Net.getPlayer(senderId) : null;
          const reviverName = reviver ? reviver.name : 'Teammate';
          if (tid === Net.localId && player) {
            player.downed = false;
            player.alive = true;
            player.bleedout = 0;
            if (_acBridge && _acBridge.approveAdminAction) _acBridge.approveAdminAction('player_revived', { health: 35 }, player);
            player.health = 35;
            player.reviveGrace = 2.8;
            if (_acBridge && _acBridge.syncBaseline) _acBridge.syncBaseline(player);
            const db = $('downed-banner'); if (db) db.hidden = true;
            A.reviveSuccess && A.reviveSuccess();
            showHint(`Revived by ${reviverName}!`, 3000);
          }
          const rp = remotePlayers.get(tid);
          if (rp) { rp.downed = false; rp.bleedout = 0; rp.alive = true; rp.health = 35; }
          Net.broadcast({ type: 'player_revived', id: tid, health: 35, reviverId: senderId, reviverName });
          if (typeof updateCoopTeamHUD === 'function') updateCoopTeamHUD();
        } else if (msg.type === 'player_revived') {
          coopTeamWiped = false;
          const rid = msg.id;
          const hpVal = typeof msg.health === 'number' ? msg.health : 100;
          const mate = Net.getPlayer ? Net.getPlayer(rid) : null;
          if (mate) { mate.alive = true; mate.downed = false; mate.bleedout = 0; mate.health = hpVal; }
          const rp = remotePlayers.get(rid);
          if (rp) { rp.alive = true; rp.downed = false; rp.bleedout = 0; rp.health = hpVal; if (rp.root) rp.root.visible = true; }
          if (rid === Net.localId && player) {
            player.downed = false;
            player.alive = true;
            player.bleedout = 0;
            if (_acBridge && _acBridge.approveAdminAction) _acBridge.approveAdminAction('player_revived', { health: hpVal }, player);
            player.health = hpVal;
            player.reviveGrace = 2.8;
            if (_acBridge && _acBridge.syncBaseline) _acBridge.syncBaseline(player);
            const db = $('downed-banner'); if (db) db.hidden = true;
            A.reviveSuccess && A.reviveSuccess();
            showHint(msg.reviverName ? `Revived by ${msg.reviverName}!` : 'Revived!', 3000);
          }
          if (typeof updateCoopTeamHUD === 'function') updateCoopTeamHUD();
          if (typeof updateSpectateLabel === 'function') updateSpectateLabel();
        } else if (msg.type === 'player_dead') {
          const deadId = msg.id || senderId;
          const mate = Net.getPlayer ? Net.getPlayer(deadId) : null;
          if (mate) { mate.alive = false; mate.downed = false; mate.bleedout = 0; mate.hidden = false; mate.hideSpotIdx = -1; }
          const rp = remotePlayers.get(deadId);
          if (rp) {
            syncHideSpotOccupation(deadId, false, -1, rp);
            rp.alive = false;
            rp.downed = false;
            rp.bleedout = 0;
            if (rp.root) rp.root.visible = false;
          }
          if (typeof updateCoopTeamHUD === 'function') updateCoopTeamHUD();
          if (typeof updateSpectateLabel === 'function') updateSpectateLabel();
          if (Net.isHost()) {
            recoverDishIfCarrierLost(deadId);
            Net.broadcast({ type: 'player_dead', id: deadId, cause: msg.cause });
            checkMatchOver();
          }
        } else if (msg.type === 'team_wipe') {
          if (!coopTeamWiped) showTeamWipeDeath();
        } else if (msg.type === 'player_left' || msg.type === 'PLAYER_LEFT') {
          const leftId = msg.id || senderId;
          const mate = Net.getPlayer ? Net.getPlayer(leftId) : null;
          if (mate) { mate.left = true; mate.alive = false; mate.hidden = false; mate.hideSpotIdx = -1; }
          const rp = remotePlayers.get(leftId);
          if (rp) {
            syncHideSpotOccupation(leftId, false, -1, rp);
            if (rp.dispose) rp.dispose();
            remotePlayers.delete(leftId);
          }
          if (Net.remoteStates && Net.remoteStates.delete) Net.remoteStates.delete(leftId);
          if (Net.isHost()) recoverDishIfCarrierLost(leftId);
          if (spectateId === leftId) {
            spectateId = null;
            if (state === 'spectate') cycleSpectate(1);
          }
          if (typeof updateCoopTeamHUD === 'function') updateCoopTeamHUD();
          if (typeof updateSpectateLabel === 'function') updateSpectateLabel();
          if (Net.isHost()) {
            _coopLoadedPeers.delete(leftId);
            if (_coopLoadBarrierActive) checkCoopAllLoaded();
            if (_cutSkipVotes.has(leftId) || state === 'opening') {
              _cutSkipVotes.delete(leftId);
              if (state === 'opening' || state === 'loading' || cutscene) {
                hostSyncCutSkipVotes(true);
              }
            }
            Net.broadcast({ type: 'player_left', id: leftId });
            checkMatchOver();
          }
        }
      };
    }
  }

function captureInGameSirenShot() {
    if (!isGlReady() || !scene || !camera || !world || !siren) return null;
    try {
      const S0 = world.STREETS;
      const sx = S0[3], sz = 20;
      const prevFogD = scene.fog ? scene.fog.density : 0.022;
      siren.root.visible = true;
      siren.scripted = true;
      siren.pos.set(sx, 0, sz);
      siren.yaw = Math.PI * 1.07;
      siren.speedNow = 0;
      siren.glowOverride = 0.58;
      siren.forceLean = 0.16;
      siren.neckDip = 0;
      siren.armRaise = 0;
      siren.root.rotation.x = 0;
      siren.update(0.016, null, 0);
      camera.fov = S.fov;
      camera.updateProjectionMatrix();
      camera.position.set(sx - 3.6, 1.65, -2.5);
      _titleLook.set(sx + 0.6, 7.2, sz);
      camera.lookAt(_titleLook);
      camera.updateMatrixWorld();
      if (titleSpot) {
        titleSpot.color.setHex(0xfff1d6);
        titleSpot.position.set(sx - 4.0, 2.2, -1.0);
        titleSpot.target.position.set(sx, 7.8, sz);
        titleSpot.target.updateMatrixWorld();
        titleSpot.intensity = 10;
      }
      if (scene.fog) scene.fog.density = 0.0175;
      _lastTitleShotId = null;
      applyTitleShotCulling('siren_street', sx + 0.6, 7.2, sz);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/jpeg', 0.92);
      if (scene.fog) scene.fog.density = prevFogD;
      _lastTitleShotId = null;
      titleT = 0;
      return (url && url.length > 4000) ? url : null;
    } catch (e) {
      return null;
    }
  }

function boot() {
    if (enforceNonTestingRoute()) return;
    window.addEventListener('error', ev => {
      const msg = ev && (ev.message || (ev.error && ev.error.message));
      if (!msg || msg === 'Script error.' || /websocket|resizeobserver/i.test(msg)) return;
      console.error('[fatal]', ev.error || msg);
      if (state === 'loading' || !_compiledWarmOnce) {
        showCrashBanner('Game crashed', msg, true);
      }
    });
    window.addEventListener('unhandledrejection', ev => {
      const r = ev && ev.reason;
      const msg = r ? (r.message || String(r)) : '';
      if (!msg || /websocket|abort|play\(\) request|notallowed|peerjs|network/i.test(msg)) return;
      console.error('[unhandledrejection]', r);
      if (state === 'loading') {
        showCrashBanner('Game crashed while loading', msg, true);
      }
    });
    document.body.classList.toggle('testing-build', !!LO.isTesting);
    document.body.classList.toggle('has-touch', !!LO.isTouch);
    window.addEventListener('pagehide', () => {
      if (state === 'play' || state === 'paused' || state === 'spectate') saveReplayToStorage();
    });
    try {
      const grain = LO.tex.canvas('grainOverlay');
      $('grain').style.backgroundImage = `url(${grain.toDataURL()})`;
    } catch (e) { /* non-fatal */ }
    createRenderer();
    try { deathRoom = new LO.DeathRoom(); } catch (e) { console.warn('[boot] DeathRoom init error:', e); }
    try { document.fonts && document.fonts.load('40px Caveat'); } catch (e) { /* fallback fonts are fine */ }
    try {
      ensurePendingRunSeeds(true);
      const titleUltra = useTitleUltra();
      buildWorld(pendingRunSeed, pendingEvSeed, titleUltra);
      setupTitleScene();
      if (isGlReady() && scene && camera) {
        _inGameSirenBgUrl = captureInGameSirenShot();
        const bgImg = $('loading-bg');
        if (bgImg) {
          if (_inGameSirenBgUrl) {
            bgImg.src = _inGameSirenBgUrl;
            bgImg.style.display = '';
          } else {
            bgImg.removeAttribute('src');
            bgImg.style.display = 'none';
          }
        }
        setupTitleScene();
        updateTitle(0.02);
        safeRender();
      }
    } catch (e) {
      console.warn('[boot] Title scene init error:', e);
    }
    syncVersionUI();
    wireMenus();
    if (_acBridge && _acBridge.init) {
      _acBridge.init({
        onWarn(msg) {
          if (state === 'play' || state === 'paused' || state === 'spectate' || state === 'title') {
            showHint(msg, 4200);
          }
        },
        onFlag(info) {
          const src = info.source || 'EXTERNAL';
          if (Net && Net.isClient && Net.isClient() && Net.sendToHost) {
            Net.sendToHost({ type: 'ac_flag', step: info.step, code: info.code, detail: info.detail, source: src });
          } else if (Net && Net.isHost && Net.isHost() && Net.addAdminLog) {
            Net.addAdminLog({
              category: 'ANTI-CHEAT',
              action: `STEP ${info.step}`,
              actor: 'Anti-Cheat',
              target: Net.localName || 'Host',
              detail: `[${src}] ${info.code}${info.detail ? ' — ' + info.detail : ''}`,
              scope: 'ROOM',
            });
          }
        },
        onKick(reason) {
          const isCoop = !!(Net && Net.isCoop && Net.isCoop());
          const isHost = !!(isCoop && Net.isHost && Net.isHost());
          const finishRemoval = () => {
            if (isCoop) {
              if (isHost && Net.closeRoom) Net.closeRoom('Host ended session (anti-cheat).', reason);
              else if (Net.leave) Net.leave();
            }
          };
          if (state === 'play' || state === 'paused' || state === 'spectate') {
            triggerBerserkTimeout(true, {
              localOnly: true,
              kickReason: reason,
              afterKick: isCoop ? finishRemoval : null,
            });
          } else {
            finishRemoval();
            if (isCoop) handleCoopForceExit(reason);
            else {
              goTitle();
              showHint(reason, 6500);
            }
          }
        },
        onHostRemoteFlag(ev) {
          if (!Net || !Net.isHost || !Net.isHost()) return;
          const rp = Net.getPlayer && Net.getPlayer(ev.peerId);
          const who = (rp && rp.name) || ev.peerId;
          const src = ev.source || 'REMOTE_CLIENT';
          Net.addAdminLog && Net.addAdminLog({
            category: 'ANTI-CHEAT',
            action: ev.step >= 4 ? 'AUTO-KICK' : `STEP ${ev.step}`,
            actor: 'Anti-Cheat',
            target: who,
            detail: `[${src}] ${ev.code} — ${ev.detail}`,
            scope: 'ROOM',
          });
          if (ev.step >= 3 && (state === 'play' || state === 'spectate')) {
            showHint(`Anti-cheat flagged ${who} (${ev.code}).`, 3200);
          }
        },
      });
    }
    if (Net) {
      Net.onAntiCheatFlag = (peerId, who, step, code, detail, source) => {
        if (step >= 3 && (state === 'play' || state === 'spectate')) {
          showHint(`Anti-cheat Step ${step}: ${who} (${code}).`, 3400);
        }
      };
    }
    ui.fadeIn(0.1);
    clock.start();
    loop();
    document.addEventListener('visibilitychange', () => {
      if (checkAfkTimeout()) return;
      if (!document.hidden && state !== 'gate') {
        clock.getDelta();
        if (!_rafPending) {
          _rafPending = true;
          requestAnimationFrame(loop);
        }
      }
    });
    setInterval(() => {
      if (document.hidden && Net && Net.isCoop()) {
        if (checkAfkTimeout()) return;
        loop();
      }
    }, 100);
    const gate = $('gate');
    const leaveGate = () => {
      if (state !== 'gate') return;
      try { A.init(); } catch (e) { console.warn('[audio] Init error:', e); }
      ui.fadeOut(0.01);
      gate.classList.remove('active');
      state = 'title';
      applyDisplay();
      clock.getDelta();
      try {
        updateTitle(0.016);
        safeRender();
      } catch (e) { /* non-fatal */ }
      if (!document.hidden && !_rafPending) {
        _rafPending = true;
        requestAnimationFrame(loop);
      }
      show('title');
      setTimeout(() => ui.fadeIn(2.2), 40);
      try {
        A.playMusic('title', 3);
        A.setWind(0.12);
      } catch (e) { /* non-fatal */ }
      window.removeEventListener('keydown', leaveGate);
    };
    gate.addEventListener('click', leaveGate);
    window.addEventListener('keydown', leaveGate);
    document.addEventListener('click', ev => {
      if (state !== 'dead' || !deathShown || !V().deathRoom || !V().v285 || !deathRoom) return;
      if (ev.target && ev.target.closest('button, .menu, .panel-screen.active, #admin-panel')) return;
      const ndcX = (ev.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ndcY = -(ev.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
      if (deathRoom.handleClick(ndcX, ndcY)) syncDeathArchiveHint();
    });
    LO.adminHost = {
      getState: () => state,
      isPaused: () => state === 'paused' || coopMenuOpen,
      getGameTime: () => gameTime,
      getEvidenceCount: () => evidenceCount,
      getWorld: () => world,
      getSiren: () => siren,
      getPlayer: () => player,
      getMoths: () => moths,
      getSneaky: () => sneaky,
      getFastOne: () => fastone,
      getHazards: () => hazards,
      getEntitiesV285: () => entitiesV285,
      getCoopEntitiesCtx: getEntitiesCoopCtx,
      forceTrailhound: () => entitiesV285 && player && entitiesV285.forceTrailhound(player),
      forceMimic: () => entitiesV285 && player && entitiesV285.forceMimic(player, getEntitiesCoopCtx()),
      forceTimber: () => entitiesV285 && player && entitiesV285.forceTimber(player),
      triggerMorseEasterEgg: () => queueWaterTowerMorse('HELP RUN'),
      toggleDeathArchive: () => { if (deathRoom) { deathRoom.toggleArchiveTape(); syncDeathArchiveHint(); } },
      getRenderer: () => renderer,
      getScene: () => scene,
      getCamera: () => camera,
      pause,
      resume,
      lockPointer,
      startPlay: () => startGame(true),
      goTitle,
      showHint,
      applyDisplay,
      applyAdminLighting,
      scatterBirds: () => world && world.scatterBirdsAt && player && world.scatterBirdsAt(player.pos, 45, gameTime),
      resetSilence: () => { if (player) { player.silentTime = 0; player.silentTick = 0; } },
      markEvidence(ev) {
        if (!ev || ev.found) return;
        ev.found = true;
        evidenceCount = (world && Array.isArray(world.evidence)) ? world.evidence.filter(e => e.found).length : (evidenceCount + 1);
        lastEvidenceTime = gameTime;
        if (ev === hintTarget) hintTarget = null;
        A.evidenceSting();
        updateEvidenceUI();
        if (Net && Net.isHost && Net.isHost()) {
          Net.broadcast({
            type: 'ev_sync',
            foundIds: world.evidence.filter(e => e.found).map(e => e.id),
            evidenceCount,
            evName: ev.name,
            finderName: Net.localName,
            finderId: 'host',
          });
          Net.pushRoomHeartbeat && Net.pushRoomHeartbeat();
        }
        syncTowerState();
        updateMissionUI();
        if (evidenceCount >= EVIDENCE_NEEDED && !endingQueued) onEvidenceGoalReached();
      },
      resetEvidence() {
        world.evidence.forEach(e => { e.found = false; });
        evidenceCount = 0;
        endingQueued = false;
        player.calm = false;
        player.noSilent = false;
        hintTarget = null;
        updateEvidenceUI();
        syncTowerState();
        updateMissionUI();
        if (Net && Net.isHost && Net.isHost()) {
          Net.broadcast({ type: 'ev_sync', reset: true, foundIds: [], evidenceCount: 0 });
          Net.pushRoomHeartbeat && Net.pushRoomHeartbeat();
        }
      },
      unlockHint() {
        lastEvidenceTime = gameTime - HINT_DELAY;
        updateHintUI();
        if (state === 'play') useHint();
      },
      queueEnding() { if (!endingQueued) queueEnding(); },
      startEnding(endingType) { startEnding(endingType); },
      triggerSecretOverrideNow() {
        mission.secretOverride = true;
        if (world && world.setEvacCarActive) world.setEvacCarActive(false);
        if (A.setEvacAlarm) A.setEvacAlarm(false);
        if (A.playOverrideBurst) A.playOverrideBurst();
        if (Net && Net.isHost && Net.isHost()) {
          broadcastMissionSync({ secretOverride: true });
          if (Net.broadcast) Net.broadcast({ type: 'ending_start', endingType: 'secret_override' });
        }
        startEnding('secret_override');
        return true;
      },
      triggerSignalStabilizedNow() {
        mission.signalStabilized = true;
        mission.secretOverride = false;
        mission.stabilizerInstalled = true;
        if (world && world.setEvacCarActive) world.setEvacCarActive(false);
        if (A.setEvacAlarm) A.setEvacAlarm(false);
        if (A.playStabilizerPulse) A.playStabilizerPulse();
        if (Net && Net.isHost && Net.isHost()) {
          broadcastMissionSync({ stabilizerInstalled: true, signalStabilized: true });
          if (Net.broadcast) Net.broadcast({ type: 'ending_start', endingType: 'signal_stabilized' });
        }
        startEnding('signal_stabilized');
        return true;
      },
      getStormState: () => ({
        phase: storm.phase,
        rain: storm.rain,
        targetRain: storm.targetRain,
        timer: storm.timer,
        flash: storm.flash,
        intensity: LO.storm ? LO.storm.intensity : storm.rain,
        muffle: LO.storm ? LO.storm.muffle : 1,
        thunderQueued: storm.thunderQueue ? storm.thunderQueue.length : 0,
      }),
      forceStorm(mode) {
        if (mode === 'peak') {
          storm.phase = 'peak';
          storm.timer = 45;
          storm.peakRain = 1.0;
          storm.targetRain = 1.0;
          storm.rain = Math.max(storm.rain, 0.92);
          storm.preStrikeDone = true;
          storm.nextBoltCd = 1.6;
        } else if (mode === 'calm') {
          resetStormState(90);
        }
        return storm.phase;
      },
      strikeLightning() {
        const ang = Math.random() * Math.PI * 2;
        triggerStormLightning(1.15, Math.cos(ang), Math.sin(ang), 0.4, false);
        return true;
      },
      giveSurvivalItems() {
        if (!player) return null;
        const bonus = (LO.Settings && LO.Settings.isGearEnabled && LO.Settings.isGearEnabled('tacticalPouch')) ? 1 : 0;
        const caps = LO.ITEM_CAPS || { batteries: 2, bandages: 2, flares: 2, rocks: 3 };
        player.batteries = (caps.batteries || 2) + bonus;
        player.bandages = (caps.bandages || 2) + bonus;
        player.flares = (caps.flares || 2) + bonus;
        player.rocks = (caps.rocks || 3) + bonus;
        player.battery = 100;
        A.pickup && A.pickup();
        return { batteries: player.batteries, bandages: player.bandages, flares: player.flares, rocks: player.rocks };
      },
      giveNvg(activateNow) {
        if (!player) return false;
        if (LO.Settings && LO.Settings.unlockNvgForVersion) {
          LO.Settings.unlockNvgForVersion(V().id);
        }
        player.hasNvg = true;
        player.nvgFlashCd = 0;
        if (world && world.nvgCrate) {
          world.nvgCrate.taken = true;
          if (world.nvgCrate.group) world.nvgCrate.group.visible = false;
        }
        if (activateNow && !player.nvgOn && !player.hidden && !player.mapOpen) {
          player.nvgOn = true;
          if (player.flashOn) player.flashOn = false;
          A.nvgToggle && A.nvgToggle(true);
        } else {
          A.pickup && A.pickup();
        }
        return true;
      },
      toggleNvg() {
        if (!player) return false;
        if (!player.hasNvg) player.hasNvg = true;
        return !!(player.toggleNvg && player.toggleNvg());
      },
      resetNvgFlashCd() {
        if (!player) return false;
        player.nvgFlashCd = 0;
        return true;
      },
      pingTracker() {
        if (!player) return false;
        player.hasTracker = true;
        player.trackerCd = 0;
        const wasEnabled = player.enabled;
        player.enabled = true;
        const ok = !!(player.triggerTracker && player.triggerTracker());
        player.enabled = wasEnabled;
        return ok;
      },
      giveAdrenalineShot() {
        if (!player) return 0;
        player.adrenalineShots = Math.min(3, (player.adrenalineShots || 0) + 1);
        A.pickup && A.pickup();
        return player.adrenalineShots;
      },
      unlockAllGearQa() {
        if (LO.Settings && LO.Settings.adminUnlockAllGear) LO.Settings.adminUnlockAllGear();
        if (player) {
          if (player.refreshGearCache) player.refreshGearCache();
          player.hasNvg = true;
          player.hasTracker = true;
          player.adrenalineShots = Math.max(player.adrenalineShots || 0, 1);
          const bonus = 1;
          const caps = LO.ITEM_CAPS || { batteries: 2, bandages: 2, flares: 2, rocks: 3 };
          player.batteries = Math.max(player.batteries || 0, (caps.batteries || 2) + bonus);
          player.bandages = Math.max(player.bandages || 0, (caps.bandages || 2) + bonus);
          player.flares = Math.max(player.flares || 0, (caps.flares || 2) + bonus);
          player.rocks = Math.max(player.rocks || 0, (caps.rocks || 3) + bonus);
        }
        if (world && world.nvgCrate) {
          world.nvgCrate.taken = true;
          if (world.nvgCrate.group) world.nvgCrate.group.visible = false;
        }
        if (typeof renderProgressPanel === 'function') renderProgressPanel();
        return true;
      },
      getMissionState: () => ({
        phase: mission.phase,
        gensCount: gensCount(),
        gensMask: mission.gensMask,
        fuelCans: player ? (player.fuelCans || 0) : 0,
        dishTaken: !!mission.dishTaken,
        dishInstalled: !!mission.dishInstalled,
        uploadProgress: mission.uploadProgress,
        uploadDuration: mission.uploadDuration,
        evacTimer: mission.evacTimer,
        evacFrozen: !!mission.evacFrozen,
        berserk: !!(siren && siren.berserk),
        blackout: world ? (world.powerBlackout || 'normal') : 'normal',
        evacCarActive: !!(world && world.evacCar && world.evacCar.active),
      }),
      giveDish() {
        if (!world) return false;
        const myId = (player && player.id) || ((Net && Net.isCoop && Net.isCoop()) ? Net.localId : 'host');
        applyDishTaken(true, myId);
        if (player) player.hasDish = true;
        A.pickup && A.pickup();
        if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        return true;
      },
      installDish() {
        if (!world) return false;
        applyDishInstalled(true);
        A.pickup && A.pickup();
        if (mission.phase === 'uploading' && mission.uploadStalled) {
          resumeUploadAfterDishInstall(false);
        } else {
          syncTowerState();
          updateMissionUI();
          if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        }
        return true;
      },
      giveFuelCan(n) {
        if (!player) return 0;
        player.fuelCans = Math.min(3, (player.fuelCans || 0) + (n || 1));
        A.fuelPickup && A.fuelPickup();
        updateMissionUI();
        return player.fuelCans;
      },
      restoreGenerator(idx) {
        if (!world || !Array.isArray(world.generators)) return 0;
        if (idx === 'all') {
          world.generators.forEach((g, i) => {
            if (g && !g.active) {
              if (g.setActive) g.setActive(true); else g.active = true;
              mission.gensMask |= (1 << i);
            }
          });
          if (world.generators[0]) A.generatorStart && A.generatorStart(world.generators[0].pos);
        } else {
          const g = world.generators[idx] || world.generators.find(x => !x.active);
          if (g) {
            if (g.setActive) g.setActive(true); else g.active = true;
            mission.gensMask |= (1 << g.idx);
            A.generatorStart && A.generatorStart(g.pos);
            if (siren) siren.hearNoise(g.pos, 68);
          }
        }
        syncTowerState();
        updateMissionUI();
        if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        return gensCount();
      },
      startTowerUpload(completeNow) {
        if (!world) return false;
        if (completeNow) {
          if (!mission.dishInstalled) applyDishInstalled(true);
          mission.uploadProgress = mission.uploadDuration;
          beginEvacuatePhase(false);
        } else {
          mission.phase = 'gather';
          mission.uploadProgress = 0;
          beginUploadPhase(false);
        }
        updateMissionUI();
        return true;
      },
      setEvacTimer(sec) {
        mission.evacTimer = Math.max(0, Number(sec) || 0);
        updateMissionUI();
        if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        return mission.evacTimer;
      },
      toggleEvacFreeze() {
        mission.evacFrozen = !mission.evacFrozen;
        updateMissionUI();
        if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        return mission.evacFrozen;
      },
      toggleSirenBerserk() {
        if (!siren) return false;
        const next = !siren.berserk;
        if (siren.setBerserk) siren.setBerserk(next);
        else siren.berserk = next;
        return !!siren.berserk;
      },
      setStreetlightBlackout(mode) {
        if (!world || !world.setStreetlightBlackout) return 'normal';
        world.setStreetlightBlackout(mode || 'normal');
        return world.powerBlackout || 'normal';
      },
      setEvacCarActive(on) {
        if (!world || !world.setEvacCarActive) return false;
        world.setEvacCarActive(!!on);
        return !!(world.evacCar && world.evacCar.active);
      },
      triggerBerserkTimeoutNow() {
        triggerBerserkTimeout(false);
        return true;
      },
      getAntiCheatStatus() {
        return {
          exempt: !!(LO.AntiCheat && LO.AntiCheat.isExempt && LO.AntiCheat.isExempt()),
          heat: (LO.AntiCheat && LO.AntiCheat.getHeat) ? LO.AntiCheat.getHeat() : 0,
        };
      },
      getAntiCheatTelemetry() {
        if (!LO.isLocalAdmin || !LO.isLocalAdmin()) return null;
        const snap = (_acBridge && _acBridge.getSnapshot)
          ? _acBridge.getSnapshot()
          : {
              exempt: !!(LO.AntiCheat && LO.AntiCheat.isExempt && LO.AntiCheat.isExempt()),
              heat: (LO.AntiCheat && LO.AntiCheat.getHeat) ? LO.AntiCheat.getHeat() : 0,
              lastStep: 0,
              thresholds: { warn: 2.0, quarantine: 4.0, kick: 6.5 },
              quarantineRemainingMs: 0,
              graceRemainingMs: 0,
              hostAuth: { god: false, speedMult: 1, speedRemainingMs: 0, adrenalineRemainingMs: 0 },
              remoteTrackers: [],
              recent: [],
            };
        const trackerMap = new Map();
        (snap.remoteTrackers || []).forEach(r => trackerMap.set(r.peerId, r));
        const players = [];
        if (Net && Net.isCoop && Net.isCoop() && Array.isArray(Net.players)) {
          Net.players.forEach(p => {
            if (!p || p.left || p.hiddenAdmin) return;
            const tr = trackerMap.get(p.id);
            players.push({
              id: p.id,
              name: p.name || p.id,
              isLocal: p.id === Net.localId,
              isHost: p.id === 'host',
              isAdmin: !!(p.id === Net.localId && snap.exempt),
              heat: p.id === Net.localId ? snap.heat : (tr ? tr.heat : 0),
              step: p.id === Net.localId ? snap.lastStep : (tr ? tr.step : 0),
              lastFlagAt: tr ? tr.lastFlagAt : 0,
            });
          });
        }
        // Merge recent local/host snapshot entries with room audit ANTI-CHEAT logs (so remote admins see them too).
        const merged = [];
        const seen = new Set();
        const addEntry = (e) => {
          if (!e) return;
          const k = `${Math.floor((e.ts || 0) / 500)}|${e.target}|${e.step}|${e.code}|${e.detail}`;
          if (seen.has(k)) return;
          seen.add(k);
          merged.push(e);
        };
        (snap.recent || []).forEach(e => {
          const pl = (e.peerId && Net && Net.getPlayer) ? Net.getPlayer(e.peerId) : null;
          addEntry(Object.assign({}, e, {
            target: pl ? (pl.name || e.target) : e.target,
          }));
        });
        const audit = (Net && Net.getAdminLogs) ? Net.getAdminLogs() : [];
        audit.forEach(log => {
          if (!log || String(log.category || '').toUpperCase() !== 'ANTI-CHEAT') return;
          const actStr = String(log.action || '').toUpperCase();
          let step = 0;
          if (actStr.includes('AUTO-KICK') || actStr.includes('STEP 4')) step = 4;
          else if (actStr.includes('STEP 3')) step = 3;
          else if (actStr.includes('STEP 2')) step = 2;
          else if (actStr.includes('STEP 1')) step = 1;
          const rawDetail = String(log.detail || '');
          const srcMatch = rawDetail.match(/^\[([A-Z0-9_\-]+)\]\s*(.*)$/i);
          const source = srcMatch ? srcMatch[1].toUpperCase() : 'REMOTE_CLIENT';
          const rest = srcMatch ? srcMatch[2] : rawDetail;
          const codeMatch = rest.match(/^([A-Z0-9_\-]+)/i);
          const code = codeMatch ? codeMatch[1].toUpperCase() : actStr;
          addEntry({
            ts: log.ts || Date.now(),
            scope: 'ROOM',
            target: log.target || '-',
            step,
            action: actStr,
            code,
            detail: rest,
            source,
            heat: null,
          });
        });
        merged.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        if (merged.length > 120) merged.length = 120;
        return Object.assign({}, snap, {
          inCoop: !!(Net && Net.isCoop && Net.isCoop()),
          isHost: !!(Net && Net.isHost && Net.isHost()),
          players,
          entries: merged,
        });
      },
      clearAntiCheatLogs() {
        if (!LO.isLocalAdmin || !LO.isLocalAdmin()) return false;
        if (_acBridge && _acBridge.clearHistory) _acBridge.clearHistory();
        return true;
      },
      testAntiCheatStep(stepNum) {
        if (!LO.isLocalAdmin || !LO.isLocalAdmin()) return { ok: false, msg: 'Verified admin required.' };
        const s = Number(stepNum) || 0;
        if (s === 1) {
          showHint('[SIMULATION] Anti-cheat Step 1: soft correction applied (no penalty).', 3800);
          return { ok: true, msg: 'Simulated Step 1 (soft correction notice — 0 heat).' };
        }
        if (s === 2) {
          showHint('Integrity check: unusual game state detected. Disable cheats to avoid removal.', 4200);
          return { ok: true, msg: 'Simulated Step 2 (warning banner — 0 heat, not logged against you).' };
        }
        if (s === 3) {
          showHint('Anti-cheat penalty active: state reset. Continued tampering will kick you.', 4500);
          if (player && state === 'play') {
            player.exhausted = true;
            player.stamina = Math.min(player.stamina || 0, 10);
            player.windedTimer = Math.max(player.windedTimer || 0, 4.0);
            if (player.vel && player.vel.set) player.vel.set(0, 0, 0);
          }
          return { ok: true, msg: 'Simulated Step 3 (5s exhausted penalty preview — 0 heat, no kick).' };
        }
        if (s === 4) {
          if (state !== 'play' && state !== 'paused' && state !== 'spectate') {
            return { ok: false, msg: 'Start a run first to preview the 0.1s Timeout Kick jumpscare.' };
          }
          triggerBerserkTimeout(true, {
            localOnly: true,
            previewOnly: true,
            kickReason: 'Removed by anti-cheat (SIMULATED_TEST) — preview only, no penalty.',
          });
          return { ok: true, msg: 'Previewing Step 4 (0.1s Berserk Timeout Kick — returns to game, no penalty).' };
        }
        return { ok: false, msg: 'Unknown test step.' };
      },
      clearAntiCheatTest() {
        if (!LO.isLocalAdmin || !LO.isLocalAdmin()) return false;
        if (player) {
          player.exhausted = false;
          player.windedTimer = 0;
          player.stamina = player.maxStamina || 100;
        }
        const el = $('hint');
        if (el) el.style.opacity = 0;
        return true;
      },
      pulseBerserkShockwave(strength) {
        const src = (siren && siren.pos) ? siren.pos : null;
        fireBerserkShockwave(strength || 1.35, src);
        return true;
      },
      resetMission() {
        resetMissionState();
        syncTowerState();
        updateMissionUI();
        if (Net && Net.isHost && Net.isHost()) broadcastMissionSync();
        return true;
      },
      triggerDeath(cause) {
        if (LO.admin && LO.admin.open) LO.admin.closePanel(true);
        if (state === 'paused') { hideAllScreens(); show('hud'); state = 'play'; }
        if (state !== 'play') return false;
        const wasGod = !!(LO.admin && LO.admin.god);
        if (LO.admin) LO.admin.god = false;
        siren.catchDisabled = false;
        if (cause === 'siren') onCaught();
        else dieBy(cause || 'siren');
        if (LO.admin) LO.admin.god = wasGod;
        return true;
      },
      showScreen: (id, on) => show(id, on),
      hideAllScreens,
      setPlayEnabled: on => { if (player) player.enabled = !!on; },
      syncClock: () => { clock.getDelta(); },
      syncMatchIdUI: () => { updateMatchIdWatermark(); },
      getRemotePlayers: () => remotePlayers,
      getSquadSnapshot() {
        if (!Net || !Net.players) return [];
        return Net.players.filter(p => p && !p.hiddenAdmin).map(p => {
          const isMe = p.id === Net.localId;
          const rp = isMe ? null : remotePlayers.get(p.id);
          const vs = Net.getVoiceState ? Net.getVoiceState(p.id) : { hasMic: !!p.hasMic, muted: !!p.muted, adminMuted: !!p.adminMuted, speaking: false };
          const pos = isMe && player && player.pos
            ? { x: player.pos.x, y: player.pos.y, z: player.pos.z }
            : (rp && rp.pos ? { x: rp.pos.x, y: rp.pos.y, z: rp.pos.z } : { x: 0, y: 0, z: 0 });
          const hp = isMe && player ? player.health : (rp ? rp.health : p.health);
          const speedMult = isMe && player && player.adminSpeedMult !== undefined
            ? player.adminSpeedMult
            : (p.adminSpeedMult !== undefined ? p.adminSpeedMult : 1);
          return {
            id: p.id,
            slot: p.slot,
            name: p.name || 'Investigator',
            color: p.color || '#4a78a8',
            isMe,
            isHost: p.id === 'host',
            left: !!p.left,
            alive: p.alive !== false && !p.left,
            hidden: !!(isMe && player ? (player.hidden || player.hideAnim) : p.hidden),
            frozen: !!(isMe && player ? player.adminFrozen : p.adminFrozen),
            speedMult,
            blind: !!((isMe ? ($('admin-blind-overlay') && $('admin-blind-overlay').classList.contains('show')) : p.adminBlind)),
            inverted: !!(isMe && player ? (player.adminInvertTimer > 0) : p.adminInverted),
            god: !!(isMe && player ? player.adminGod : p.adminGod),
            ping: typeof p.ping === 'number' ? Math.round(p.ping) : null,
            health: typeof hp === 'number' ? Math.max(0, Math.round(hp)) : 100,
            hasMic: !!vs.hasMic,
            muted: !!vs.muted,
            adminMuted: !!(vs.adminMuted || p.adminMuted),
            speaking: !!vs.speaking,
            pos,
          };
        });
      },
      sendAdminCommand(cmd, targetId, extra) {
        if (!Net || !Net.sendAdminCommand) return false;
        return Net.sendAdminCommand(cmd, targetId, extra);
      },
      spectatePlayer(peerId) {
        if (!Net || !peerId || peerId === Net.localId) return false;
        const p = Net.getPlayer ? Net.getPlayer(peerId) : null;
        if (!p || p.left || p.hiddenAdmin || p.alive === false) return false;
        if (player) { player.enabled = false; }
        enterSpectate(peerId);
        return true;
      },
      teleportTo(x, y, z) {
        if (!player || !world) return false;
        const nx = Number.isFinite(Number(x)) ? Number(x) : player.pos.x;
        const nz = Number.isFinite(Number(z)) ? Number(z) : player.pos.z;
        const ny = Number.isFinite(Number(y)) ? Number(y) : (player.pos.y || 0);
        if (player.hidden || player.hideAnim) player.ejectFromHide && player.ejectFromHide();
        const finalY = (LO.admin && LO.admin.noclip) ? Math.max(0.2, ny) : (world.floorHeightAt ? world.floorHeightAt(nx, nz, ny + 0.5) : ny);
        player.pos.set(nx, finalY, nz);
        player.vel.set(0, 0, 0);
        player.onGround = true;
        player.fallPeakY = finalY;
        player.applyCamera && player.applyCamera(0.016, gameTime);
        return true;
      },
      advanceGameTime(sec) {
        const dtAdd = Math.max(0, Number(sec) || 0);
        gameTime += dtAdd;
        if (LO.ambush) LO.ambush.now = gameTime;
        if (fastone) {
          if (fastone.cooldown > 0) fastone.cooldown = Math.max(0, fastone.cooldown - dtAdd);
          else fastone.timer = Math.max(0, fastone.timer - dtAdd);
        }
        if (sneaky && !sneaky.attacking) sneaky.timer = Math.max(0, sneaky.timer - dtAdd);
        if (siren && siren.echoTimer > 0) siren.echoTimer = Math.max(0, siren.echoTimer - dtAdd);
        return gameTime;
      },
      setWindOverride(mode) {
        adminWindOverride = (mode === 'still' || mode === 'gale') ? mode : 'normal';
        return adminWindOverride;
      },
      getWindOverride: () => adminWindOverride,
      getReplayCount: () => replayFrames.length,
      clearReplay() {
        replayFrames = [];
        try { localStorage.removeItem(REPLAY_KEY); } catch (e) {}
        return true;
      },
      breakAllFences() {
        if (!world || !world.fences) return 0;
        let cnt = 0;
        world.fences.forEach(f => {
          if (f && !f.broken && !f.permanentGate) {
            f.broken = true;
            if (f.mesh) f.mesh.visible = false;
            if (f.collider) f.collider.disabled = true;
            cnt++;
          }
        });
        if (cnt > 0 && A.buildingSmash && player) A.buildingSmash(player.pos);
        return cnt;
      },
      smashAllBuildings() {
        if (!world || !world.buildings || !world.smashBuilding) return 0;
        let cnt = 0;
        world.buildings.forEach(b => {
          if (b && !b.hasEvidence && !b.smashed) {
            const dir = { x: Math.sin(siren ? siren.yaw : 0), z: Math.cos(siren ? siren.yaw : 0) };
            if (world.smashBuilding(b, new THREE.Vector3(b.cx, 0, b.cz), dir)) cnt++;
          }
        });
        if (cnt > 0 && player) {
          A.buildingSmash && A.buildingSmash(player.pos);
          player.shake = Math.max(player.shake || 0, 1.0);
        }
        return cnt;
      },
      setHideSpotsDisabled(disabled) {
        if (!world || !world.hideSpots) return 0;
        const flag = !!disabled;
        if (flag && player && (player.hidden || player.hideAnim)) {
          player.ejectFromHide && player.ejectFromHide();
        }
        let cnt = 0;
        world.hideSpots.forEach(sp => {
          if (sp) { sp.disabled = flag; if (flag && sp.setOpen) sp.setOpen(0); cnt++; }
        });
        return cnt;
      },
      triggerRandomAmbush() {
        if (!player || (state !== 'play' && state !== 'paused')) return '';
        if (LO.ambush) { LO.ambush.active = null; LO.ambush.gapUntil = 0; }
        if (Math.random() < 0.5 && fastone && fastone.forceSpawn) {
          fastone.forceSpawn(player, gameTime);
          return 'fastone';
        }
        if (sneaky && sneaky.forceSpawn) {
          sneaky.forceSpawn(player, camera);
          return 'sneaky';
        }
        return '';
      },
      getBannedCount: () => (Net && Net.getBannedCount ? Net.getBannedCount() : 0),
      getBanList: () => (Net && Net.getBanList ? Net.getBanList() : []),
      getAutoKickState: () => (Net && Net.getAutoKickState ? Net.getAutoKickState() : { config: { enabled: true, threshold: 3, blocklist: [] }, strikes: [] }),
      clearChatStrikes: key => (Net && Net.clearChatStrikes ? Net.clearChatStrikes(key) : false),
      getAdminLogs: () => (Net && Net.getAdminLogs ? Net.getAdminLogs() : []),
      addLocalAdminLog: entry => (Net && Net.addLocalAdminLog ? Net.addLocalAdminLog(entry) : null),
      clearAdminLogs: () => (Net && Net.clearAdminLogs ? Net.clearAdminLogs() : false),
      teleportToPlayerCamera(peerId) {
        if (!Net || !peerId) return { ok: false };
        const mate = Net.getPlayer ? Net.getPlayer(peerId) : null;
        if (!mate || mate.left) return { ok: false };
        const pos = resolvePlayerWorldPos(peerId);
        return applyCameraWarp(pos.x, pos.y, pos.z, peerId, mate.name || peerId, pos.x, pos.y + 1.45, pos.z);
      },
      async joinMatchAdmin(roomId, hidden) {
        if (!LO.Net || !LO.Net.join || !LO.Net.authorizeAdminJoin) throw new Error('Networking unavailable');
        const joinEl = $('coop-name-join');
        const rawName = (joinEl && joinEl.value) || loadSavedCallsign() || 'Admin';
        const clean = saveCallsign(rawName) || 'Admin';
        const adminJoinToken = await LO.Net.authorizeAdminJoin(roomId, !!hidden);
        const res = await LO.Net.join(roomId, clean, {
          adminJoin: true,
          adminHidden: !!hidden,
          adminJoinToken,
        });
        if (LO.admin && LO.admin.open) LO.admin.closePanel(true);
        if (!res || !res.inGame) {
          openPanel('coop-lobby', 'title');
        }
        return res;
      },
      async shutdownMatchAdmin(roomId) {
        if (!LO.Net || !LO.Net.adminRemoteShutdown) return { ok: false };
        return await LO.Net.adminRemoteShutdown(roomId, 'Match shut down by Admin');
      },
    };
    LO.isInActiveRun = () => {
      const inRunState = state === 'loading' || state === 'opening' || state === 'play' ||
        state === 'paused' || state === 'dying' || state === 'dead' || state === 'spectate' ||
        state === 'ending' || state === 'replay';
      const inCoopGame = !!(LO.Net && LO.Net.isCoop && LO.Net.isCoop() && LO.Net.inGame);
      return inRunState || inCoopGame;
    };
    // Scoped touch-controller bridge (works in production builds without exposing LO.debug)
    let touchJumpTimer = null;
    let touchCrouchHeld = false;
    let touchSprintHeld = false;
    const touchKey = action => {
      const kbs = LO.settings && LO.settings.keybinds;
      const mapped = kbs && typeof kbs[action] === 'string' && kbs[action];
      if (mapped) return mapped;
      if (action === 'crouch') return 'KeyC';
      if (action === 'sprint') return 'ShiftLeft';
      if (action === 'jump') return 'Space';
      return '';
    };
    const clearTouchJump = () => {
      if (touchJumpTimer) { clearTimeout(touchJumpTimer); touchJumpTimer = null; }
      if (player && player.keys) {
        const kj = touchKey('jump');
        if (kj) player.keys[kj] = false;
        player.keys.Space = false;
      }
    };
    const clearTouchHeld = () => {
      touchCrouchHeld = false;
      touchSprintHeld = false;
      LO.touchStick = null;
      if (!player) { clearTouchJump(); return; }
      player.touchMove = null;
      player.touchHoldUse = false;
      player.crouchToggled = false;
      player.sprintToggled = false;
      if (player.keys) {
        const kc = touchKey('crouch');
        const ks = touchKey('sprint');
        if (kc) player.keys[kc] = false;
        if (ks) player.keys[ks] = false;
        player.keys.KeyC = false;
        player.keys.ShiftLeft = false;
      }
      clearTouchJump();
    };
    LO.touchBridge = {
      getState: () => state,
      isPlaying: () => state === 'play',
      isReady: () => !!(state === 'play' && player && player.enabled),
      setMove(vec) {
        if (!player || !player.enabled || state !== 'play') {
          LO.touchStick = null;
          if (player) player.touchMove = null;
          return false;
        }
        if (vec && Number.isFinite(vec.x) && Number.isFinite(vec.y)) {
          const m = {
            x: Math.max(-1, Math.min(1, vec.x)),
            y: Math.max(-1, Math.min(1, vec.y)),
          };
          player.touchMove = m;
          LO.touchStick = m;
        } else {
          player.touchMove = null;
          LO.touchStick = null;
        }
        return true;
      },
      look(dx, dy, widthScale) {
        if (!player || !player.enabled || state !== 'play') return false;
        const touchSens = (LO.settings && typeof LO.settings.touchSensitivity === 'number' && isFinite(LO.settings.touchSensitivity))
          ? LO.settings.touchSensitivity
          : 1.0;
        const s = 0.0052 * (Number.isFinite(widthScale) ? widthScale : 1) *
          touchSens * (player.cameraUp ? 0.58 : 1);
        player.yaw -= dx * s;
        player.pitch -= dy * s * (LO.settings.invertY ? -1 : 1);
        player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
        return true;
      },
      press(act) {
        if (act === 'pause') {
          if (state === 'play') pause();
          return;
        }
        if (!player || !player.enabled || state !== 'play') return;
        switch (act) {
          case 'sprint':
            if (LO.settings.sprintMode === 'toggle') {
              player.sprintToggled = !player.sprintToggled;
              if (player.sprintToggled) {
                touchCrouchHeld = false;
                player.crouchToggled = false;
                const kc = touchKey('crouch');
                if (kc && player.keys) player.keys[kc] = false;
              }
            } else {
              touchSprintHeld = true;
              const ks = touchKey('sprint');
              if (ks && player.keys) player.keys[ks] = true;
            }
            break;
          case 'jump': {
            const kj = touchKey('jump');
            if (player.keys) {
              if (kj) player.keys[kj] = true;
              player.keys.Space = true;
            }
            if (touchJumpTimer) clearTimeout(touchJumpTimer);
            touchJumpTimer = setTimeout(clearTouchJump, 150);
            break;
          }
          case 'crouch':
            if (LO.settings.crouchMode === 'toggle') {
              player.crouchToggled = !player.crouchToggled;
              if (player.crouchToggled) player.sprintToggled = false;
            } else {
              touchCrouchHeld = !touchCrouchHeld;
              const kc = touchKey('crouch');
              if (kc && player.keys) player.keys[kc] = touchCrouchHeld;
              if (touchCrouchHeld && touchSprintHeld) {
                touchSprintHeld = false;
                const ks = touchKey('sprint');
                if (ks && player.keys) player.keys[ks] = false;
              }
            }
            break;
          case 'light': player.toggleFlash && player.toggleFlash(); break;
          case 'camera':
            if (!player.mapOpen) player.cameraUp = !player.cameraUp;
            break;
          case 'shutter': if (player.cameraUp && player.takePhoto) player.takePhoto(); break;
          case 'nvg': player.toggleNvg && player.toggleNvg(); break;
          case 'nvg-flash': if ((player.nvgFlashCd || 0) <= 0.05) player.triggerNvgFlash && player.triggerNvgFlash(); break;
          case 'tracker': if ((player.trackerCd || 0) <= 0.05) player.triggerTracker && player.triggerTracker(); break;
          case 'adrenaline': player.useAdrenalineShot && player.useAdrenalineShot(); break;
          case 'use': player.touchHoldUse = true; player.interact && player.interact(); break;
          case 'map': player.toggleMap && player.toggleMap(); break;
          case 'hint': useHint && useHint(); break;
          case 'throw': if ((player.rocks || 0) > 0 && player.throwRock) player.throwRock(); break;
        }
      },
      release(act) {
        if (!player) return;
        if (act === 'sprint' && LO.settings.sprintMode !== 'toggle') {
          touchSprintHeld = false;
          const ks = touchKey('sprint');
          if (ks && player.keys) player.keys[ks] = false;
        } else if (act === 'use') {
          player.touchHoldUse = false;
        }
      },
      clearHeld: clearTouchHeld,
      getHudState() {
        if (!player) return null;
        const cOn = LO.settings.crouchMode === 'toggle' ? !!player.crouchToggled : !!touchCrouchHeld;
        const sOn = LO.settings.sprintMode === 'toggle' ? !!player.sprintToggled : !!touchSprintHeld;
        return {
          state,
          enabled: !!player.enabled,
          prompt: player.prompt || '',
          mapOpen: !!player.mapOpen,
          hidden: !!player.hidden,
          hasDownedTeammate: !!(player.nearestDownedTeammate && player.nearestDownedTeammate()),
          flashOn: !!player.flashOn,
          cameraUp: !!player.cameraUp,
          crouchOn: cOn,
          sprintOn: sOn,
          hasMap: !!player.hasMap,
          hasNvg: !!player.hasNvg,
          nvgOn: !!player.nvgOn,
          nvgFlashCd: Math.max(0, player.nvgFlashCd || 0),
          hasTracker: !!player.hasTracker,
          trackerCd: Math.max(0, player.trackerCd || 0),
          rocks: player.rocks || 0,
          gearAdrenaline: !!player._gearAdrenaline,
          adrenalineShots: player.adrenalineShots || 0,
          hintReady: !!hintReady(),
        };
      },
    };
    let gpCrouchHeld = false;
    let gpSprintHeld = false;
    let gpJumpTimer = null;
    const clearGpJump = () => {
      if (gpJumpTimer) { clearTimeout(gpJumpTimer); gpJumpTimer = null; }
      if (player && player.keys) {
        const kj = touchKey('jump');
        if (kj) player.keys[kj] = false;
        player.keys.Space = false;
      }
    };
    LO.gamepadBridge = {
      getState: () => state,
      isPlaying: () => state === 'play',
      isReady: () => !!(state === 'play' && player && player.enabled && !player.downed && player.alive !== false),
      isBlocked: () => !!(chatOpen || bmtNoteOpen || adminAuthOpen || coopMenuOpen || (LO.admin && LO.admin.open)),
      noteInput: () => { if (typeof onAfkUserInput === 'function') onAfkUserInput(); },
      leaveGate() {
        if (state !== 'gate') return false;
        const g = $('gate');
        if (g) { g.click(); return true; }
        return false;
      },
      continueLoading() {
        if (state !== 'loading' || typeof _loadingContinueTrigger !== 'function') return false;
        _loadingContinueTrigger();
        return true;
      },
      pauseToggle() {
        if (state === 'play' || state === 'spectate') {
          if (coopMenuOpen) resume();
          else pause();
          return true;
        }
        if (state === 'paused') {
          resume();
          return true;
        }
        return false;
      },
      back() {
        if (adminAuthOpen) { closeAdminAuthModal(true); return true; }
        if (chatOpen) { closeChat(state === 'play'); return true; }
        if (bmtNoteOpen) { closeBmtNote(state === 'play'); return true; }
        if (player && player.mapOpen && player.toggleMap) { player.toggleMap(false); return true; }
        if (state === 'paused' || coopMenuOpen) { resume(); return true; }
        if (typeof closePanel === 'function') { closePanel(); return true; }
        return false;
      },
      setMove(vec) {
        if (!player || !player.enabled || state !== 'play') {
          LO.gamepadStick = null;
          if (player) player.gamepadMove = null;
          return false;
        }
        if (vec && Number.isFinite(vec.x) && Number.isFinite(vec.y)) {
          const m = {
            x: Math.max(-1, Math.min(1, vec.x)),
            y: Math.max(-1, Math.min(1, vec.y)),
          };
          player.gamepadMove = m;
          LO.gamepadStick = m;
        } else {
          player.gamepadMove = null;
          LO.gamepadStick = null;
        }
        return true;
      },
      look(dx, dy) {
        if (!player || !player.enabled || state !== 'play') return false;
        const scale = player.cameraUp ? 0.58 : 1;
        player.yaw -= dx * scale;
        player.pitch -= dy * scale;
        player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
        return true;
      },
      press(act) {
        if (!player || !player.enabled || state !== 'play') return;
        switch (act) {
          case 'sprint':
            if (LO.settings.sprintMode === 'toggle') {
              player.sprintToggled = !player.sprintToggled;
              if (player.sprintToggled) {
                gpCrouchHeld = false;
                player.crouchToggled = false;
                const kc = touchKey('crouch');
                if (kc && player.keys) player.keys[kc] = false;
              }
            } else {
              gpSprintHeld = true;
              const ks = touchKey('sprint');
              if (ks && player.keys) player.keys[ks] = true;
            }
            break;
          case 'jump': {
            const kj = touchKey('jump');
            if (player.keys) {
              if (kj) player.keys[kj] = true;
              player.keys.Space = true;
            }
            if (gpJumpTimer) clearTimeout(gpJumpTimer);
            gpJumpTimer = setTimeout(clearGpJump, 150);
            break;
          }
          case 'crouch':
            if (player.mapOpen && player.toggleMap) { player.toggleMap(false); break; }
            if (LO.settings.crouchMode === 'toggle') {
              player.crouchToggled = !player.crouchToggled;
              if (player.crouchToggled) player.sprintToggled = false;
            } else {
              gpCrouchHeld = true;
              const kc = touchKey('crouch');
              if (kc && player.keys) player.keys[kc] = true;
              if (gpSprintHeld) {
                gpSprintHeld = false;
                const ks = touchKey('sprint');
                if (ks && player.keys) player.keys[ks] = false;
              }
            }
            break;
          case 'light': player.toggleFlash && player.toggleFlash(); break;
          case 'camera_down':
            if (!player.mapOpen) player.cameraUp = true;
            break;
          case 'fire':
            if (player.mapOpen && player.toggleMap) { player.toggleMap(false); break; }
            if (player.cameraUp && player.takePhoto) player.takePhoto();
            else if (player.equippedItem && player.useEquippedItem) player.useEquippedItem();
            else if (player.nvgOn && (player.nvgFlashCd || 0) <= 0.05 && player.triggerNvgFlash) player.triggerNvgFlash();
            else player.hint && player.hint('Hold LT / L2 to raise your camera first');
            break;
          case 'item_prev':
            if (!player.mapOpen && !player.hidden && !player.cameraUp && player.cycleEquippedItem) player.cycleEquippedItem(-1);
            break;
          case 'item_next':
            if (!player.mapOpen && !player.hidden && !player.cameraUp && player.cycleEquippedItem) player.cycleEquippedItem(1);
            break;
          case 'nvg': player.toggleNvg && player.toggleNvg(); break;
          case 'tracker': if ((player.trackerCd || 0) <= 0.05) player.triggerTracker && player.triggerTracker(); break;
          case 'adrenaline': player.useAdrenalineShot && player.useAdrenalineShot(); break;
          case 'use': player.gamepadHoldUse = true; player.interact && player.interact(); break;
          case 'map': player.toggleMap && player.toggleMap(); break;
          case 'hint': useHint && useHint(); break;
          case 'throw': if ((player.rocks || 0) > 0 && player.throwRock) player.throwRock(); break;
        }
      },
      release(act) {
        if (!player) return;
        if (act === 'camera') {
          player.cameraUp = false;
        } else if (act === 'sprint' && LO.settings.sprintMode !== 'toggle') {
          gpSprintHeld = false;
          const ks = touchKey('sprint');
          if (ks && player.keys) player.keys[ks] = false;
        } else if (act === 'crouch' && LO.settings.crouchMode !== 'toggle') {
          gpCrouchHeld = false;
          const kc = touchKey('crouch');
          if (kc && player.keys) player.keys[kc] = false;
        } else if (act === 'use') {
          player.gamepadHoldUse = false;
        }
      },
    };
    if (LO.events && typeof LO.events.addEventListener === 'function') {
      LO.events.addEventListener('inputmode', () => {
        _hc.rawPrompt = null;
        _hc.prompt = '';
        _hc.hideText = '';
        _hc.nvgFlashTxt = '';
        _hc.equipHintTxt = '';
        _lastCutSkipText = '';
        if (typeof updateCutSkipUI === 'function') updateCutSkipUI();
      });
    }
    // expose for debugging only in testing builds
    if (LO.isTesting) {
      LO.debug = { setTitleT(t) { titleT = t; }, get deathRoom() { return deathRoom; }, setGameTime(t) { gameTime = t; }, get cutscene() { return cutscene; }, get state() { return state; }, get world() { return world; }, get siren() { return siren; }, get player() { return player; }, get moths() { return moths; }, get sneaky() { return sneaky; }, get fastone() { return fastone; }, get hazards() { return hazards; }, get entitiesV285() { return entitiesV285; }, startGame, startEnding, beginPlay };
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  function updateCoopTeamHUD() {
    const el = hudEl('coopTeamHud', () => document.getElementById('coop-team-hud'));
    if (!el) return;
    if (!window.LO || !LO.Net || LO.Net.mode === 'solo') {
      if (_hc.coopHudShow !== false) { _hc.coopHudShow = false; el.classList.remove('show'); }
      if (lastCoopHudHtml !== '') {
        lastCoopHudHtml = '';
        el.innerHTML = '';
      }
      return;
    }
    if (_hc.coopHudShow !== true) { _hc.coopHudShow = true; el.classList.add('show'); }
    const rawPlayers = Array.isArray(LO.Net.players) ? LO.Net.players : [];
    let html = '';
    for (let i = 0; i < rawPlayers.length; i++) {
      const p = rawPlayers[i];
      if (!p || p.hiddenAdmin) continue;
      const rp = p.id !== LO.Net.localId ? remotePlayers.get(p.id) : null;
      const hp = p.id === LO.Net.localId && player ? player.health : (rp ? rp.health : p.health);
      const isDead = p.left || p.alive === false;
      const isDowned = !isDead && !!(rp ? rp.downed : p.downed);
      const bleedSec = isDowned ? Math.max(0, Math.ceil((rp && rp.bleedout > 0) ? rp.bleedout : (p.id === LO.Net.localId && player ? player.bleedout : p.bleedout) || 0)) : 0;
      const status = p.left ? 'LEFT' : p.alive === false ? 'DEAD' : isDowned ? `DOWN ${bleedSec}s` : (p.hidden ? 'HIDDEN' : (typeof hp === 'number' ? Math.max(0, Math.ceil(hp)) + ' HP' : 'OK'));
      const vs = LO.Net.getVoiceState ? LO.Net.getVoiceState(p.id) : null;
      const m = rosterMicMeta(vs);
      const micTag = !p.left && vs && vs.hasMic ? (vs.speaking ? 'TALK' : vs.muted ? 'MUTE' : 'MIC') : '';
      const cls = 'coop-mate' + (isDead ? ' dead' : '') + (isDowned ? ' downed' : '') + (vs && vs.speaking ? ' talking' : '') + (vs && vs.hasMic && vs.muted ? ' mic-muted' : '');
      html += `<div class="${cls}">
        <span class="coop-mate-dot" style="background:${escHtml(p.color || '#4a78a8')}"></span>
        <span class="coop-mate-name">${escHtml(p.name || 'Investigator')}</span>
        ${!p.left ? `<span class="coop-speak-ico compact ${m.cls}" data-vstate="${m.state}" title="${m.title}" aria-label="${m.title}">${SPEAK_ICO_SVG}</span>` : ''}
        ${micTag ? `<span class="coop-mate-mic">${micTag}</span>` : ''}
        <span class="coop-mate-hp">${status}</span>
      </div>`;
    }
    if (html !== lastCoopHudHtml) {
      lastCoopHudHtml = html;
      el.innerHTML = html;
    }
  }
})();