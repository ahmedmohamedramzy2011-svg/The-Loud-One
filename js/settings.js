// ============================================================
//  THE LOUD ONE — settings (graphics / audio / controls)
// ============================================================
window.LO = window.LO || {};
if (!window.LO.events && typeof EventTarget !== 'undefined') {
  window.LO.events = new EventTarget();
}

(function () {
  const KEY = 'theLoudOne.settings.v1';

  const PRESETS = {
    potato: { renderScale: 0.4,  shadows: 'off',  antialias: false, textures: 'low',  viewDistance: 'near',   lighting: 'simple' },
    low:    { renderScale: 0.6,  shadows: 'off',  antialias: false, textures: 'low',  viewDistance: 'near',   lighting: 'simple' },
    medium: { renderScale: 0.85, shadows: 'off',  antialias: false, textures: 'high', viewDistance: 'medium', lighting: 'full' },
    high:   { renderScale: 1.0,  shadows: 'low',  antialias: true,  textures: 'high', viewDistance: 'far',    lighting: 'full' },
    ultra:  { renderScale: 1.25, shadows: 'high', antialias: true,  textures: 'high', viewDistance: 'far',    lighting: 'full' },
  };

  const PERF_PROFILES = {
    potato: { tier: 'potato', debrisSpawn: 0,  debrisCap: 0,  debrisTrimTo: 0,  debrisLife: 0,   fenceDebrisCount: 0,  shakeScale: 0.08, shockwaveScale: 0.08, dizzyScale: 0.0,  tvfxShockScale: 0.08, tvfxMaxRings: 0, tvfxTearCount: 0 },
    low:    { tier: 'low',    debrisSpawn: 0,  debrisCap: 0,  debrisTrimTo: 0,  debrisLife: 0,   fenceDebrisCount: 0,  shakeScale: 0.12, shockwaveScale: 0.12, dizzyScale: 0.0,  tvfxShockScale: 0.15, tvfxMaxRings: 0, tvfxTearCount: 0 },
    medium: { tier: 'medium', debrisSpawn: 2,  debrisCap: 10, debrisTrimTo: 6,  debrisLife: 2.0, fenceDebrisCount: 6,  shakeScale: 0.34, shockwaveScale: 0.28, dizzyScale: 0.25, tvfxShockScale: 0.35, tvfxMaxRings: 1, tvfxTearCount: 1 },
    high:   { tier: 'high',   debrisSpawn: 5,  debrisCap: 24, debrisTrimTo: 18, debrisLife: 3.2, fenceDebrisCount: 10, shakeScale: 0.62, shockwaveScale: 0.58, dizzyScale: 0.60, tvfxShockScale: 0.65, tvfxMaxRings: 2, tvfxTearCount: 2 },
    ultra:  { tier: 'ultra',  debrisSpawn: 12, debrisCap: 56, debrisTrimTo: 44, debrisLife: 5.0, fenceDebrisCount: 18, shakeScale: 1.00, shockwaveScale: 1.00, dizzyScale: 1.00, tvfxShockScale: 1.00, tvfxMaxRings: 3, tvfxTearCount: 4 },
  };

  const DEFAULTS = Object.assign({
    quality: 'medium',
    dynamicRes: true,
    autoFullscreen: false,
    fov: 75,
    brightness: 1.0,
    filmGrain: true,
    vignette: true,
    headBob: true,
    showFps: false,
    // audio
    master: 0.8, music: 0.6, sfx: 0.9, voice: 1.0, micThreshold: 0.022, disableVoiceAttenuation: false, subtitles: true, tts: true,
    // controls
    sensitivity: 1.0, touchSensitivity: 1.0, touchScale: 1.0, touchLayout: null, invertY: false,
    gamepadEnabled: true, gamepadSensitivity: 1.0, gamepadDeadzone: 0.14, gamepadInvertY: false, gamepadRumble: true,
    toggleVoiceKey: 'KeyX',
    micMutedPref: false,
    voiceAutoJoin: false,
    fastDeath: false,
    // entity field dossier (unlocked per encountered & fully investigated monster)
    discoveredEntities: {},
    investigatedEntities: {},
    // strictly version-gated NVG unlock (must beat the game on v2.9.2 or newer)
    nvgUnlockedVer: '',
    // accessibility
    sprintMode: 'hold',
    crouchMode: 'hold',
    reducedFlashShake: false,
    subtitleSize: 'normal',
    highContrastHud: false,
    soundArcs: false,
    // remappable keybinds (falls back to DEFAULT_KEYBINDS)
    keybinds: {},
    // custom bottom item slot order (unlocked after beating Normal once)
    slotOrder: null,
    // progression & run records
    stats: {
      totalRuns: 0,
      escapes: 0,
      deaths: 0,
      bestEscapeSec: null,
      highestDifficulty: '',
      totalItemsUsed: 0,
      totalRevives: 0,
      lowestDamageEscape: null,
      lastRunSummary: null,
    },
    unlockedGear: {},
    enabledGear: {},
    // playable version
    gameVersion: '2.9.5',
    autoLatest: '2.9.5',
  }, PRESETS.medium);

  const VERSIONS = [
    { id: '2.9.5', label: 'v2.9.5', era: 'Installable app mode (PWA), Force Fullscreen & streamlined mobile controls' },
    { id: '2.9.4', label: 'v2.9.4', era: 'General quality of life fixes and refinements' },
    { id: '2.9.3', label: 'v2.9.3', era: 'New Endings & General Quality of Life' },
    { id: '2.9.2', label: 'v2.9.2', era: 'Night Vision Goggles, Mobile Overhaul & Survival Polish' },
    { id: '2.9.1', label: 'v2.9.1', era: 'The Mimic & Trailhound Reworks' },
    { id: '2.9.0', label: 'v2.9.0', era: 'Expanded Objective Loop, Final Evacuation, Chromatic Shockwaves & Timeout Jumpscare' },
    { id: '2.8.5', label: 'v2.8.5', era: '5 New Entities, Hidden Easter Eggs, Flickering Bulbs & Audio/Jumpscare Rework' },
    { id: '2.8.4', label: 'v2.8.4', era: 'Revamped Multiplayer browser, Public/Private rooms, chat filter & Bestiary' },
    { id: '2.8.3', label: 'v2.8.3', era: 'Location reverb, unified Multiplayer, 3D proximity voice & text chat' },
    { id: '2.8.2', label: 'v2.8.2', era: 'Co-op disconnect/spectate fixes & co-op entity synchronization' },
    { id: '2.8.1', label: 'v2.8.1', era: 'Rebalanced fall damage, falling HUD/camera effects & hazard transitions' },
    { id: '2.8',   label: 'v2.8',   era: 'Fall damage, open rooftops & clipping fixes' },
    { id: '2.7.7', label: 'v2.7.7', era: 'Bug fixes' },
    { id: '2.7.6', label: 'v2.7.6', era: '6 hazards, hazard death tapes & FPS optimization' },
    { id: '2.7.5', label: 'v2.7.5', era: 'Camera strobe flash & 3 Town Map wall locations' },
    { id: '2.7.4', label: 'v2.7.4', era: 'Viewfinder lens flare, 12s panting audio & ending camera fix' },
    { id: '2.7.3', label: 'v2.7.3', era: 'Low-HP heartbeat pulse, Moth legs fix, Settings menu & Credits' },
    { id: '2.7.2', label: 'v2.7.2', era: 'Map POI labels, left-building map spawn, sealed seams & optimization' },
    { id: '2.7.1', label: 'v2.7.1', era: 'Collectible Town Survey Map with live tracking & breaches' },
    { id: '2.7',   label: 'v2.7',   era: 'Woodland Perimeter Ring, Lookout Tower & forest AI' },
    { id: '2.6.3', label: 'v2.6.3', era: '3D forest birds & reactive birdsong' },
    { id: '2.6.2', label: 'v2.6.2', era: 'Interior/camera bug fixes & machinery shake' },
    { id: '2.6.1', label: 'v2.6.1', era: '10 building presets, Sheriff HQ & stamina gradient' },
    { id: '2.6',   label: 'v2.6',   era: 'Multi-floor interiors, forest audio & performance pass' },
    { id: '2.5.1', label: 'v2.5.1', era: 'Flashlight sway, color-coded subtitles & title polish' },
    { id: '2.5',   label: 'v2.5',   era: 'Dispatcher audio, locker slits, 2x stamina & foliage' },
    { id: '2.4.5', label: 'v2.4.5', era: 'Roadblocks, highway signs & fence collisions' },
    { id: '2.4.4', label: 'v2.4.4', era: 'Clearer footprint, Fast One balance & random Sheriff HQ' },
    { id: '2.4.3', label: 'v2.4.3', era: 'Exterior dumpsters & Fast One updates' },
    { id: '2.4.2', label: 'v2.4.2', era: 'Version switcher, death room sketches & CRT upgrade' },
    { id: '2.4.1', label: 'v2.4.1', era: 'Building destruction & geometry pass' },
    { id: '2.4',   label: 'v2.4',   era: 'The Fast One & balance changes' },
    { id: '2.3',   label: 'v2.3',   era: 'Remodeled props, vehicles & hiding animations' },
    { id: '2.2',   label: 'v2.2',   era: 'The Sneaky One & The Moths updates' },
    { id: '2.1',   label: 'v2.1',   era: 'Death Room TV, voice lines & The Tenant rework' },
    { id: '2.0',   label: 'v2.0',   era: 'The Exposure & 3D Death Room' },
    { id: '1.9',   label: 'v1.9',   era: 'The Moths' },
    { id: '1.8',   label: 'v1.8',   era: 'Throwable rocks & sound mechanics' },
    { id: '1.6',   label: 'v1.6',   era: 'Wind atmosphere' },
    { id: '1.5',   label: 'v1.5',   era: 'Health bar & The Silent One' },
    { id: '1.4',   label: 'v1.4',   era: 'The Tenant & Siren Head updates' },
    { id: '1.3',   label: 'v1.3',   era: 'Hint system & darker lighting' },
    { id: '1.0',   label: 'v1.0',   era: 'Original release (Siren Head only)' },
  ];

  function verNum(id) {
    const parts = String(id || '2.4.4').split('.').map(n => parseInt(n, 10) || 0);
    return parts[0] * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
  }

  function versionFeatures(id) {
    const v = verNum(id || S.gameVersion);
    return {
      id: id || S.gameVersion || '2.4.4',
      hint: v >= 10300,
      darkLight: v >= 10300,
      tenant: v >= 10400,
      sirenFast: v >= 10400,
      health: v >= 10500,
      silent: v >= 10500,
      wind: v >= 10600,
      windStillness: v >= 10800,
      rocks: v >= 10800,
      echo: v >= 10800,
      moths: v >= 10900,
      exposure: v >= 20000,
      deathRoom: v >= 20000,
      tenantBlind: v >= 20100,
      fastDeathAllowed: v >= 20100,
      sneaky: v >= 20200,
      fastMoths: v >= 20200,
      mothCount: v >= 20200 ? 24 : 12,
      mothLimit: v >= 20200 ? 1.0 : 2.0,
      mothDamage: v >= 20200 ? 20 : 10,
      fastone: v >= 20400,
      silentDamage: v >= 20400 ? 10 : 5,
      tenantCost: v >= 20400 ? 90 : 95,
      sirenSmash: v >= 20401,
      fastoneV2: v >= 20403,
      fastoneCooldown: v >= 20404,
      randomSheriff: v >= 20404,
      clearFootprint: v >= 20404,
      staminaBuff: v >= 20500,
      flashSway: v >= 20501,
      dynamicSubs: v >= 20501,
      proximityAmbient: v >= 20600,
      richInteriors: v >= 20600,
      cleanSubs: v >= 20600,
      extBirdsong: v >= 20602,
      envShake: v >= 20602,
      forestBirds: v >= 20603,
      birdFade: v >= 20603,
      forestRing: v >= 20700,
      echoClosePause: v >= 20700,
      townMap: v >= 20701,
      leftBuildingMap: v >= 20702,
      viewfinderFlare: v >= 20704,
      panting: v >= 20704,
      photoStrobe: v >= 20705,
      mapThreeSpots: v >= 20705,
      hazards: v >= 20706,
      perfOpt276: v >= 20706,
      fallDamage: v >= 20800,
      reverb: v >= 20803,
      v285: v >= 20805,
      extendedMission: v >= 20900,
      v291: v >= 20901,
      v292: v >= 20902,
      v293: v >= 20903,
    };
  }

  const LATEST_VER = VERSIONS[0].id;
  const NVG_MIN_VER_NUM = 20902;
  const S = Object.assign({}, DEFAULTS);
  let loadedAuto = null;
  let hadSavedSettings = false;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      hadSavedSettings = true;
      const parsed = JSON.parse(raw);
      loadedAuto = parsed.autoLatest;
      Object.assign(S, parsed);
    }
  } catch (e) { /* storage unavailable — defaults are fine */ }
  // Default first-time mobile/touch users to a leaner preset for smoother framerates
  if (!hadSavedSettings && typeof window !== 'undefined') {
    const touchFirst = ('ontouchstart' in window || (navigator && navigator.maxTouchPoints > 0)) &&
      (window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : true);
    if (touchFirst) {
      const lowMem = (navigator && ((navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)));
      const tier = lowMem ? 'low' : 'medium';
      S.quality = tier;
      Object.assign(S, PRESETS[tier]);
      if (lowMem) S.filmGrain = false;
    }
  }
  // Strictly sanitize nvgUnlockedVer — pre-2.9.2 completions or legacy flags NEVER unlock NVG
  if (typeof S.nvgUnlockedVer !== 'string' || verNum(S.nvgUnlockedVer) < NVG_MIN_VER_NUM) {
    S.nvgUnlockedVer = '';
  }

  // ---------- Difficulties ----------
  const DIFFICULTY_ORDER = ['easy', 'normal', 'hard', 'nightmare', 'insanity', 'unfair'];
  const DIFFICULTIES = {
    easy: {
      id: 'easy', label: 'EASY', rank: 1,
      desc: 'Forgiving patrols, slower enemies, lower damage & longer battery life. Mimic & Sneaky One deal heavy damage only.',
      enemySpeed: 0.86, damageMult: 0.7, batteryDrain: 0.72, staminaDrain: 0.78, hearMult: 0.88,
      ambushLethal: false, sneakyWindowMult: 1.0, mimicLimitMult: 1.0, mimicPullMult: 0.35,
    },
    normal: {
      id: 'normal', label: 'NORMAL', rank: 2,
      desc: 'Classic Hollow Creek balance — Mimic & Sneaky One instant-kill if they catch you.',
      enemySpeed: 1.0, damageMult: 1.0, batteryDrain: 1.0, staminaDrain: 1.0, hearMult: 1.0,
      ambushLethal: true, sneakyWindowMult: 1.0, mimicLimitMult: 1.0, mimicPullMult: 0.50,
    },
    hard: {
      id: 'hard', label: 'HARD', rank: 3,
      desc: 'Faster predators, heavier hits, sharper hearing, tighter Mimic/Sneaky One reaction windows & instant-kill ambushes.',
      enemySpeed: 1.14, damageMult: 1.35, batteryDrain: 1.25, staminaDrain: 1.18, hearMult: 1.12,
      ambushLethal: true, sneakyWindowMult: 0.76, mimicLimitMult: 0.82, mimicPullMult: 0.65,
    },
    nightmare: {
      id: 'nightmare', label: 'NIGHTMARE', rank: 4,
      desc: 'Relentless speed, lethal strikes, scarce endurance, very short Mimic/Sneaky One reaction windows & instant-kill ambushes.',
      enemySpeed: 1.26, damageMult: 1.75, batteryDrain: 1.48, staminaDrain: 1.35, hearMult: 1.24,
      ambushLethal: true, sneakyWindowMult: 0.56, mimicLimitMult: 0.68, mimicPullMult: 0.80,
    },
    insanity: {
      id: 'insanity', label: 'INSANITY', rank: 5,
      desc: 'Hell on earth — 1.5× speed & hearing, 2× damage & battery drain, 1.5× sprint drain (1.0× vs Trailhound), brutal Mimic/Sneaky One windows, 2–6m Trailhound cooldown, no bandages.',
      enemySpeed: 1.5, damageMult: 2.0, batteryDrain: 2.0, staminaDrain: 1.5, houndStaminaDrain: 1.0, hearMult: 1.5,
      ambushLethal: true, sneakyWindowMult: 0.36, mimicLimitMult: 0.55, mimicPullMult: 0.90, houndMinT: 120, houndMaxT: 360, noBandages: true,
    },
    unfair: {
      id: 'unfair', label: 'UNFAIR', rank: 6,
      desc: 'Unfair by design — 1.65× speed & hearing, 2.5× damage & battery drain, 1.5× sprint drain (1.0× vs Trailhound), tighter Sneaky One window, 2–6m Trailhound cooldown, no bandages, and angering Siren Head triggers an instant 0.1s timeout kick.',
      enemySpeed: 1.65, damageMult: 2.5, batteryDrain: 2.5, staminaDrain: 1.5, houndStaminaDrain: 1.0, hearMult: 1.65,
      ambushLethal: true, sneakyWindowMult: 0.30, sneakyWindowOn: 0.75, sneakyWindowOff: 1.0, mimicLimitMult: 0.55, mimicPullMult: 1.0, houndMinT: 120, houndMaxT: 360, noBandages: true, angryKick: true,
    },
  };
  function normalizeDifficulty(id) {
    const clean = String(id || 'normal').toLowerCase();
    return Object.prototype.hasOwnProperty.call(DIFFICULTIES, clean) ? clean : 'normal';
  }
  function hasBeatenNormal() {
    const st = sanitizeStats(S.stats);
    const bestRank = st.highestDifficulty && DIFFICULTIES[st.highestDifficulty] ? DIFFICULTIES[st.highestDifficulty].rank : 0;
    if (bestRank >= 2) return true;
    const m = st.difficultyMedals || {};
    return !!(m.normal || m.hard || m.nightmare || m.insanity || m.unfair);
  }
  function isDifficultyUnlocked(id) {
    const clean = normalizeDifficulty(id);
    const d = DIFFICULTIES[clean];
    if (!d || d.rank < 5) return true;
    return hasBeatenNormal();
  }
  function getActiveDifficulty() {
    const id = (LO.activeRunMods && LO.activeRunMods.difficulty) ? normalizeDifficulty(LO.activeRunMods.difficulty) : 'normal';
    return DIFFICULTIES[id] || DIFFICULTIES.normal;
  }

  // ---------- Keybinds ----------
  const DEFAULT_KEYBINDS = {
    moveForward: 'KeyW',
    moveBack: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    sprint: 'ShiftLeft',
    jump: 'Space',
    crouch: 'KeyC',
    flashlight: 'KeyF',
    interact: 'KeyE',
    camera: 'KeyQ',
    throwRock: 'KeyG',
    map: 'KeyM',
    slotBattery: 'Digit1',
    slotBandage: 'Digit2',
    slotFlare: 'Digit3',
    nvg: 'Digit4',
    nvgFlash: 'KeyV',
    motionTracker: 'Digit5',
    adrenaline: 'Digit6',
  };
  const KEYBIND_ACTIONS = [
    { id: 'moveForward', label: 'Move Forward' },
    { id: 'moveBack', label: 'Move Backward' },
    { id: 'moveLeft', label: 'Strafe Left' },
    { id: 'moveRight', label: 'Strafe Right' },
    { id: 'sprint', label: 'Sprint' },
    { id: 'jump', label: 'Jump' },
    { id: 'crouch', label: 'Crouch' },
    { id: 'flashlight', label: 'Flashlight' },
    { id: 'interact', label: 'Interact / Hide / Revive' },
    { id: 'camera', label: 'Raise Camera' },
    { id: 'throwRock', label: 'Throw Rock' },
    { id: 'map', label: 'Toggle Town Map' },
    { id: 'slotBattery', label: 'Equip Battery' },
    { id: 'slotBandage', label: 'Equip Bandage' },
    { id: 'slotFlare', label: 'Equip Flare' },
    { id: 'nvg', label: 'Toggle NVG' },
    { id: 'nvgFlash', label: 'NVG FLASH' },
    { id: 'motionTracker', label: 'Motion Tracker Ping' },
    { id: 'adrenaline', label: 'Adrenaline Shot' },
  ];
  function sanitizeKeybinds(raw) {
    const out = Object.assign({}, DEFAULT_KEYBINDS);
    if (raw && typeof raw === 'object') {
      Object.keys(DEFAULT_KEYBINDS).forEach(k => {
        const val = raw[k];
        if (typeof val === 'string' && val.length > 0 && val.length < 32 && val !== 'Escape' && val !== 'Unidentified') {
          out[k] = val;
        }
      });
    }
    return out;
  }
  S.keybinds = sanitizeKeybinds(S.keybinds);

  // ---------- Item Slot Order (customizable after beating Normal once) ----------
  const DEFAULT_SLOT_ORDER = ['battery', 'bandage', 'flare', 'nvg', 'tracker', 'adrenaline', 'rock'];
  const SLOT_META = {
    battery:    { id: 'battery',    domId: 'slot-bat', keyId: 'item-key-bat', label: 'Battery',    titleBase: 'Equip / Load Spare Battery',   keyAction: 'slotBattery' },
    bandage:    { id: 'bandage',    domId: 'slot-bnd', keyId: 'item-key-bnd', label: 'Bandage',    titleBase: 'Equip / Apply Field Bandage',  keyAction: 'slotBandage' },
    flare:      { id: 'flare',      domId: 'slot-flr', keyId: 'item-key-flr', label: 'Flare',      titleBase: 'Equip / Throw Noise Flare',    keyAction: 'slotFlare' },
    nvg:        { id: 'nvg',        domId: 'slot-nvg', keyId: 'item-key-nvg', label: 'NVG',        titleBase: 'Toggle Night Vision Goggles',  keyAction: 'nvg' },
    tracker:    { id: 'tracker',    domId: 'slot-trk', keyId: 'item-key-trk', label: 'Tracker',    titleBase: 'Ping Motion Tracker',          keyAction: 'motionTracker' },
    adrenaline: { id: 'adrenaline', domId: 'slot-adr', keyId: 'item-key-adr', label: 'Adrenaline', titleBase: 'Inject Adrenaline Shot',       keyAction: 'adrenaline' },
    rock:       { id: 'rock',       domId: 'slot-rck', keyId: 'item-key-rck', label: 'Rock',       titleBase: 'Throw Rock',                   keyAction: 'throwRock' },
  };
  function sanitizeSlotOrder(raw) {
    const out = [];
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const id = raw[i];
        if (Object.prototype.hasOwnProperty.call(SLOT_META, id) && !out.includes(id)) {
          out.push(id);
        }
      }
    }
    for (let i = 0; i < DEFAULT_SLOT_ORDER.length; i++) {
      const id = DEFAULT_SLOT_ORDER[i];
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }
  S.slotOrder = sanitizeSlotOrder(S.slotOrder);
  function getSlotOrder() {
    return hasBeatenNormal() ? sanitizeSlotOrder(S.slotOrder) : DEFAULT_SLOT_ORDER.slice();
  }
  function setSlotOrder(order) {
    if (!hasBeatenNormal()) return false;
    S.slotOrder = sanitizeSlotOrder(order);
    save();
    LO.events && LO.events.dispatchEvent(new CustomEvent('settings', { detail: { key: 'slotOrder', value: S.slotOrder.slice() } }));
    return true;
  }
  function resetSlotOrder() {
    S.slotOrder = DEFAULT_SLOT_ORDER.slice();
    save();
    LO.events && LO.events.dispatchEvent(new CustomEvent('settings', { detail: { key: 'slotOrder', value: S.slotOrder.slice() } }));
  }

  if (S.sprintMode !== 'toggle') S.sprintMode = 'hold';
  if (S.crouchMode !== 'toggle') S.crouchMode = 'hold';
  S.reducedFlashShake = !!S.reducedFlashShake;
  if (!['normal', 'large', 'xl'].includes(S.subtitleSize)) S.subtitleSize = 'normal';
  S.highContrastHud = !!S.highContrastHud;
  S.soundArcs = !!S.soundArcs;
  S.dynamicRes = S.dynamicRes !== false;
  S.touchSensitivity = (typeof S.touchSensitivity === 'number' && isFinite(S.touchSensitivity))
    ? Math.max(0.3, Math.min(3.0, S.touchSensitivity))
    : 1.0;
  S.touchScale = (typeof S.touchScale === 'number' && isFinite(S.touchScale))
    ? Math.max(0.75, Math.min(1.35, S.touchScale))
    : 1.0;
  function sanitizeTouchLayout(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = {};
    const clamp = (v, lo, hi) => (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, Math.round(v))) : 0;
    ['stick', 'buttons', 'pause'].forEach(k => {
      const e = raw[k];
      if (!e || typeof e !== 'object') return;
      out[k] = {
        dx: clamp(e.dx, -900, 900),
        dy: clamp(e.dy, -900, 900),
      };
    });
    return Object.keys(out).length ? out : null;
  }
  S.touchLayout = sanitizeTouchLayout(S.touchLayout);

  // ---------- Modifiers & Disqualification (Single Source of Truth) ----------
  const MODIFIER_KEYS = [
    'hardcore',
    'foggy',
    'infStamina',
    'infBattery',
    'turboMode',
    'lowGravity',
    'ghostSteps',
    'pitchBlack',
    'bloodMoon',
    'glassCannon',
  ];
  function hasActiveModifiers(mods) {
    if (!mods || typeof mods !== 'object') return false;
    for (let i = 0; i < MODIFIER_KEYS.length; i++) {
      if (mods[MODIFIER_KEYS[i]]) return true;
    }
    return false;
  }

  // ---------- Gear Catalog & Progression Stats ----------
  const GEAR_ORDER = ['nvg', 'tacticalPouch', 'highBeamTorch', 'silentBoots', 'motionTracker', 'adrenalineShot', 'aegisCore'];
  const GEAR_CATALOG = [
    {
      id: 'nvg',
      name: 'Night Vision Goggles',
      tag: 'CRATE · [4]',
      effect: 'Green-tint vision, quieter than flashlight, hides Moths, and includes FLASH [V] to dispel The Mimic (10s CD).',
      requirement: 'Escape on v2.9.2 or newer.',
      strictNvg: true,
    },
    {
      id: 'tacticalPouch',
      name: 'Tactical Pouch',
      tag: 'PASSIVE',
      effect: 'Carry +1 extra Battery (3), Bandage (3), Noise Flare (3), and Rock (4).',
      requirement: 'Escape on Hard+ after using 3+ items in one run.',
    },
    {
      id: 'highBeamTorch',
      name: 'High-Beam Torch',
      tag: 'PASSIVE',
      effect: '+45% flashlight beam range, brighter illumination, and 28% slower battery drain.',
      requirement: 'Escape on Hard+ without hitting 0% battery or escape on Nightmare+.',
    },
    {
      id: 'silentBoots',
      name: 'Silent Boots',
      tag: 'PASSIVE',
      effect: 'Reduces walking, crouching, and sprinting footstep noise by 45%.',
      requirement: 'Escape on Hard+ taking under 15 damage or escape on Nightmare+.',
    },
    {
      id: 'motionTracker',
      name: 'Motion Tracker',
      tag: 'ACTIVE · [5]',
      effect: 'Pings the nearest major threat bearing & distance for 3.5s (12s cooldown).',
      requirement: 'Escape on Nightmare+ (v2.9.2 or newer).',
    },
    {
      id: 'adrenalineShot',
      name: 'Adrenaline Shot',
      tag: 'INSANITY · [6]',
      effect: 'Start each run with 3 emergency syringes: each triggers a 12s speed & stamina surge, restores +30 HP, and clears traps/exhaustion.',
      requirement: 'Escape on Insanity.',
    },
    {
      id: 'aegisCore',
      name: 'Aegis Core',
      tag: 'UNFAIR · PASSIVE',
      effect: 'OP RELIC — +40% speed, infinite stamina & battery, -50% damage taken, and passive HP regeneration (+6 HP/s out of combat).',
      requirement: 'Escape on Unfair.',
    },
  ];
  const ACHIEVEMENT_CATALOG = [
    { id: 'first_escape', name: 'First Escape', tag: 'RUN', desc: 'Escape Hollow Creek in Standard mode.' },
    { id: 'signal_breaker', name: 'Signal Breaker', tag: 'BAD END', desc: 'Override the Cell Tower radio before escaping (Bad Ending — Signal Terminated).' },
    { id: 'signal_stabilized', name: 'Savior of Hollow Creek', tag: 'TRUE END', desc: 'Install the Signal Stabilizer and save Hollow Creek (Good / True Ending).' },
    { id: 'storm_survivor', name: 'Eye of the Storm', tag: 'WEATHER', desc: 'Escape after surviving a heavy rainstorm.' },
    { id: 'untouched', name: 'Ghost of Hollow Creek', tag: 'STEALTH', desc: 'Escape taking 0 damage in Standard mode.' },
    { id: 'hard_survivor', name: 'Iron Will', tag: 'TIER', desc: 'Escape on Hard difficulty or higher.' },
    { id: 'nightmare_legend', name: 'Nightmare Legend', tag: 'TIER', desc: 'Escape on Nightmare difficulty or higher.' },
    { id: 'insanity_survivor', name: 'Hell on Earth', tag: 'TIER', desc: 'Escape on Insanity difficulty.' },
    { id: 'unfair_survivor', name: 'Beyond Unfair', tag: 'TIER', desc: 'Escape on Unfair difficulty without ever angering Siren Head.' },
    { id: 'scavenger', name: 'Field Scavenger', tag: 'ITEMS', desc: 'Use 5 or more items during a single escape.' },
    { id: 'battery_saver', name: 'Conservationist', tag: 'POWER', desc: 'Escape on Normal+ without battery hitting 0%.' },
    { id: 'speed_runner', name: 'Against the Clock', tag: 'SPEED', desc: 'Escape Hollow Creek in under 6 minutes.' },
    { id: 'gear_collector', name: 'Fully Equipped', tag: 'GEAR', desc: 'Unlock all 7 challenge gear items.' },
  ];
  function sanitizeMedals(raw, minRank) {
    const r = (raw && typeof raw === 'object') ? raw : {};
    const out = {
      easy: !!r.easy,
      normal: !!r.normal,
      hard: !!r.hard,
      nightmare: !!r.nightmare,
      insanity: !!r.insanity,
      unfair: !!r.unfair,
      secret: !!r.secret,
      trueEnd: !!r.trueEnd,
    };
    let maxRank = Number(minRank) || 0;
    for (let i = 0; i < DIFFICULTY_ORDER.length; i++) {
      const id = DIFFICULTY_ORDER[i];
      if (out[id] && DIFFICULTIES[id] && DIFFICULTIES[id].rank > maxRank) {
        maxRank = DIFFICULTIES[id].rank;
      }
    }
    if (maxRank > 0) {
      for (let i = 0; i < DIFFICULTY_ORDER.length; i++) {
        const id = DIFFICULTY_ORDER[i];
        if (DIFFICULTIES[id] && DIFFICULTIES[id].rank <= maxRank) {
          out[id] = true;
        }
      }
    }
    return out;
  }
  function sanitizeStats(raw) {
    const r = (raw && typeof raw === 'object') ? raw : {};
    const numOrNull = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const ach = {};
    if (r.achievements && typeof r.achievements === 'object') {
      for (const k in r.achievements) {
        if (r.achievements[k]) ach[k] = Number(r.achievements[k]) || 1;
      }
    }
    const highestDifficulty = DIFFICULTIES[r.highestDifficulty] ? r.highestDifficulty : '';
    const bestRank = highestDifficulty ? DIFFICULTIES[highestDifficulty].rank : 0;
    return {
      totalRuns: Math.max(0, Math.floor(Number(r.totalRuns) || 0)),
      escapes: Math.max(0, Math.floor(Number(r.escapes) || 0)),
      deaths: Math.max(0, Math.floor(Number(r.deaths) || 0)),
      secretEscapes: Math.max(0, Math.floor(Number(r.secretEscapes) || 0)),
      trueEscapes: Math.max(0, Math.floor(Number(r.trueEscapes) || 0)),
      bestEscapeSec: numOrNull(r.bestEscapeSec),
      highestDifficulty,
      totalItemsUsed: Math.max(0, Math.floor(Number(r.totalItemsUsed) || 0)),
      totalRevives: Math.max(0, Math.floor(Number(r.totalRevives) || 0)),
      lowestDamageEscape: numOrNull(r.lowestDamageEscape),
      difficultyMedals: sanitizeMedals(r.difficultyMedals, bestRank),
      achievements: ach,
      lastRunSummary: (r.lastRunSummary && typeof r.lastRunSummary === 'object') ? r.lastRunSummary : null,
    };
  }
  S.stats = sanitizeStats(S.stats);
  if (!S.unlockedGear || typeof S.unlockedGear !== 'object') S.unlockedGear = {};
  if (!S.enabledGear || typeof S.enabledGear !== 'object') S.enabledGear = {};
  // Ensure strict NVG gating never leaks via unlockedGear
  delete S.unlockedGear.nvg;
  if (loadedAuto !== 'pinned' && (S.gameVersion === '2.4.3' || S.gameVersion === '2.4.4' || S.gameVersion === '2.4.5' || S.gameVersion === '2.5' || S.gameVersion === '2.5.1' || S.gameVersion === '2.6' || S.gameVersion === '2.6.1' || S.gameVersion === '2.6.2' || S.gameVersion === '2.6.3' || S.gameVersion === '2.7' || S.gameVersion === '2.7.1' || S.gameVersion === '2.7.2' || S.gameVersion === '2.7.3' || S.gameVersion === '2.7.4' || S.gameVersion === '2.7.5' || S.gameVersion === '2.7.6' || S.gameVersion === '2.7.7' || S.gameVersion === '2.8' || S.gameVersion === '2.8.1' || S.gameVersion === '2.8.2' || S.gameVersion === '2.8.3' || S.gameVersion === '2.8.4' || S.gameVersion === '2.8.5' || S.gameVersion === '2.9.0' || S.gameVersion === '2.9.1' || S.gameVersion === '2.9.2' || S.gameVersion === '2.9.4' || S.gameVersion === loadedAuto)) {
    S.gameVersion = LATEST_VER;
    S.autoLatest = LATEST_VER;
  }
  if (!VERSIONS.some(x => x.id === S.gameVersion)) S.gameVersion = LATEST_VER;

  const MIC_MAX_RMS = 0.16;
  const MIC_PCT_MIN = 8;
  const MIC_PCT_MAX = 90;
  function clampMicThreshold(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0.022;
    return Math.max(0.002, Math.min(0.15, n));
  }
  function rmsToMicPct(rms) {
    const r = Math.max(0, Number(rms) || 0);
    return Math.max(0, Math.min(100, Math.pow(r / MIC_MAX_RMS, 0.58) * 100));
  }
  function micPctToRms(pct) {
    const p = Math.max(MIC_PCT_MIN, Math.min(MIC_PCT_MAX, Number(pct) || 32));
    return clampMicThreshold(Math.pow(p / 100, 1 / 0.58) * MIC_MAX_RMS);
  }
  S.micThreshold = clampMicThreshold(S.micThreshold);

  const DEFAULT_AUTO_KICK_BLOCKLIST = [
    'fuck', 'shit', 'bitch', 'asshole', 'cunt', 'nigger', 'nigga', 'faggot', 'retard', 'kys', 'kill yourself',
  ];
  const AUTO_KICK_STRIKE_LIMIT = 3;
  // Clean up legacy configurable chat-filter settings if previously persisted
  delete S.autoKickEnabled;
  delete S.autoKickThreshold;
  delete S.autoKickBlocklist;

  const ENTITY_ORDER = ['siren', 'tenant', 'silent', 'moth', 'sneaky', 'exposure', 'fastone', 'trailhound', 'mimic', 'timber', 'rootsnare', 'crowflock'];
  const ENTITY_CODEX = [
    {
      id: 'siren',
      num: '01',
      name: 'SIREN HEAD',
      code: 'THE LOUD ONE',
      threat: 'APEX ACOUSTIC PREDATOR',
      lockedTooltip: 'Origin: Pinewood perimeter & utility poles — acoustic apex predator drawn to every loud sound.',
      investigationGoal: 'Survive a Siren Head hunt or lure it with a thrown rock.',
      summary: 'A towering, skeletal silhouette crowned with rusted twin sirens. It stalks Hollow Creek almost entirely by sound and pulses echolocation pings to pinpoint footsteps.',
      tips: [
        'Crouch with [C] or [Ctrl] to dampen footsteps; sprinting and jumping carry across town.',
        'Throw rocks with [G] to lure it away from evidence buildings before entering.',
        'When an echolocation ring flares nearby, freeze and stay completely silent.',
      ],
      lore: 'Standing forty feet above Hollow Creek’s utility poles, the apex predator broadcasts distorted emergency chatter from twin corroded horns while hunting almost purely by acoustics. Investigators who crouch with [C]/[Ctrl], hold position during echolocation pings, and toss decoy rocks with [G] can pull its search away from evidence sites and outlast full hunts.',
      loreInspirations: 'Inspired by Trevor Henderson’s original Siren Head cryptid design, siren-broadcast lore, and sound-mimicry horror.',
    },
    {
      id: 'tenant',
      num: '02',
      name: 'THE TENANT',
      code: 'PHENOMENON-225',
      threat: 'ENCLOSURE STALKER',
      lockedTooltip: 'Origin: Darkened lockers & sealed dumpsters — manifests when you hide inside cramped spaces too long.',
      investigationGoal: 'Blind it with [F] inside cover or exit safely after its red eye appears.',
      summary: 'A single bloodshot eye waiting inside dark lockers and exterior dumpsters. Staying hidden inside any enclosure for more than ~14 seconds draws it right up to the slats.',
      tips: [
        'Never stay tucked inside a locker or dumpster past ~14 seconds.',
        'Watch for the creeping red eye in the slats and press [E] to slip out before it strikes.',
        'In an emergency while hidden, tap [F] to blind it at the cost of 90% flashlight battery.',
      ],
      lore: 'A territorial presence infesting cramped lockers and exterior dumpsters across Hollow Creek. Brief shelter keeps you hidden from roaming threats, but lingering past ~14 seconds draws its bloodshot eye up to the slats—forcing you to slip out with [E] in time or discharge 90% of your flashlight battery with [F] to drive it back.',
      loreInspirations: 'Inspired by Hide from DOORS (by LSPLASH, Roblox), punishing overstaying inside hiding spots.',
    },
    {
      id: 'silent',
      num: '03',
      name: 'THE SILENT ONE',
      code: 'PHENOMENON-249',
      threat: 'STILLNESS STALKER',
      lockedTooltip: 'Origin: Sudden dead-calm pockets — preys on investigators who stay motionless and silent for too long.',
      investigationGoal: 'Break a stillness warning alive when the wind cuts out.',
      summary: 'A tall, faceless figure drawn to total quiet. When the town wind abruptly dies out and the air goes still, it begins closing in around 20 to 30 seconds of silence.',
      tips: [
        'Avoid staying completely silent for more than 20–30 seconds.',
        'If the wind cuts out and warning text fades in, walk, jump, or speak on proximity voice.',
        'A brief footstep or rock throw breaks its hold without summoning Siren Head across town.',
      ],
      lore: 'Unlike the acoustic predators prowling Hollow Creek, Phenomenon-249 manifests only when every breeze dies and an unnatural dead calm settles over the streets. Remaining silent past 20 to 30 seconds lets the faceless figure close in, until a soft step, tossed rock, or quiet voice check breaks the vacuum.',
      loreInspirations: 'Original Loud One Project stillness stalker, paired with post-defeat field tips and death-room notebooks inspired by DOORS (LSPLASH) and Rooms & Doors (Roblox).',
    },
    {
      id: 'moth',
      num: '04',
      name: 'THE MOTHS',
      code: 'PHENOMENON-250',
      threat: 'PHOTOTROPIC SWARM',
      lockedTooltip: 'Origin: Shadowed corners & dim alleys — nocturnal mimics invisible until caught in direct light.',
      investigationGoal: 'Illuminate a Moth and cut or sweep your light away before it shrieks.',
      summary: 'Pale, furred moth-like humanoids with giant black compound eyes that stand motionless in dark corners until your flashlight beam rests on them.',
      tips: [
        'Keep your flashlight sweeping — never hold your beam fixed on a motionless silhouette.',
        'Staring directly at a lit Moth triggers a piercing shriek that enrages Siren Head.',
        'When muffled wing flutters start up or huge dark eyes catch your beam, flick [F] off or look away.',
      ],
      lore: 'Pale, furred mimics perched lifelessly inside dark corners and overgrown alleys around Hollow Creek. Practically invisible until touched by artificial light, holding your beam steady on their compound eyes triggers rapid wing quivers and a town-wide shriek that enrages Siren Head unless you snap [F] off or look away.',
      loreInspirations: 'Inspired by classic Mothman cryptid folklore and light-reactive ambush horror.',
    },
    {
      id: 'sneaky',
      num: '05',
      name: 'THE SNEAKY ONE',
      code: 'PHENOMENON-241',
      threat: 'BLINDSPOT AMBUSH',
      lockedTooltip: 'Origin: Directly behind your shoulders — an ambush stalker heralded by flickering bulbs and ragged breathing.',
      investigationGoal: 'Turn around in time during an ambush to banish it.',
      summary: 'Two pale eyes and a stretched grin that materialize silently right behind your neck while your attention is fixed ahead. Its reaction window shrinks sharply on harder difficulties (2.5s / 3.5s on Normal down to 0.75s / 1.00s on Unfair).',
      tips: [
        'Listen for sudden breathing directly behind you and watch for flashlight or viewfinder glitches.',
        'Turn around fast and lock your sightline on its face — ~2.5s (3.5s light off) on Normal, tightening to 0.75s (1.00s light off) on Unfair.',
        'Stop walking forward the instant your equipment begins flickering unexpectedly.',
      ],
      lore: 'An opportunistic blindspot stalker that slips directly behind an investigator’s neck while their focus is locked down a hallway or street. Subtle flashlight glitches and sudden breathing give roughly 2.5 seconds on Normal (3.5s with light off) to whirl around and lock eyes with its grin—shrinking to 1.90s/2.66s on Hard, 1.40s/1.96s on Nightmare, 0.90s/1.26s on Insanity, and just 0.75s/1.00s on Unfair.',
      loreInspirations: 'Inspired by Screech from DOORS (by LSPLASH, Roblox), combining equipment-flicker cues with rapid turn-around counterplay.',
    },
    {
      id: 'exposure',
      num: '06',
      name: 'THE EXPOSURE',
      code: 'PHENOMENON-237',
      threat: 'OPTICAL PARASITE',
      lockedTooltip: 'Origin: Inside camera viewfinders — exists only on film and creeps forward while recording.',
      investigationGoal: 'Banish it with a camera flash or lower your viewfinder in time.',
      summary: 'A blurred figure trapped inside your camera viewfinder. Every second spent staring through the lens brings the silhouette closer until it lunges.',
      tips: [
        'Lower your camera with [Right Click] or [Q] immediately if a smeared figure forms in the frame.',
        'Navigate town using your flashlight [F] and only raise the camera to capture confirmed evidence.',
        'Holding the viewfinder open continuously for ~10 seconds guarantees a close-range ambush.',
      ],
      lore: 'An optical parasite that exists strictly inside camera sensors and viewfinder optics, unseen by the naked eye. Every consecutive second spent framing shots through [Right Click] or [Q] drags the blurred silhouette nearer—leaving investigators to drop the lens immediately or fire a desperate shutter flash to banish it.',
      loreInspirations: 'Inspired by Fatal Frame, Outlast, Phasmophobia, Slender: The Eight Pages, and analog VHS found-footage horror.',
    },
    {
      id: 'fastone',
      num: '07',
      name: 'THE FAST ONE',
      code: 'PHENOMENON-242',
      threat: 'PERIMETER BREACHER',
      lockedTooltip: 'Origin: Beyond the town perimeter fences — a high-speed crimson hound that smashes through barricades.',
      investigationGoal: 'Survive a perimeter fence breach and wait out its sweep inside cover.',
      summary: 'A gaunt, spiked hound leaving red afterimages in its wake. It shatters a distant perimeter fence before charging down survivors at lethal speed.',
      tips: [
        'At the thunderous fence crash, sprint immediately toward the highlighted blue-lit locker or dumpster.',
        'Use the sudden adrenaline surge to dive into cover within 6 seconds.',
        'Do not try to outrun it across open pavement — seal yourself inside cover with [E] until it passes.',
      ],
      lore: 'A spiked crimson hound that patrols outside Hollow Creek’s fenced boundary before slamming straight through wooden barricades. That shattering breach grants a brief adrenaline surge and roughly 6 seconds to sprint toward a blue-lit locker or dumpster and latch the door with [E] before it sweeps the block.',
      loreInspirations: 'Inspired by A-60 from Rooms & Doors (Roblox) and Rush / Ambush from DOORS (LSPLASH, Roblox), pairing audio telegraphs with locker-dive survival.',
    },
    {
      id: 'trailhound',
      num: '08',
      name: 'THE TRAILHOUND',
      code: 'PHENOMENON-246',
      threat: 'SCENT-LOCK TRACKER',
      lockedTooltip: 'Origin: Town streets & forest clearings — silently stalks your trail from behind, heralded only by heavy sniffing.',
      investigationGoal: 'Keep moving forward while its sniffing pursues you, or scare it off near Siren Head.',
      summary: 'A gaunt ribbed quadrupod with an elongated horned skull that tracks right behind your boots. With no HUD warning, only wet sniffing directly behind your neck betrays its approach—and brushing against it triggers an instant maul.',
      tips: [
        'Listen closely for rapid sniffing directly behind you and keep pushing forward without turning into it.',
        'Do not touch or back straight into the hound while it shadows your heels—contact wounds instantly.',
        'Siren Head outranks it: if Siren Head closes nearby, the Trailhound panics and bolts into the treeline.',
      ],
      lore: 'A skeletal canine scavenger that skulks noiselessly along your recent trail with its skull lowered to the dirt. Only ragged wet sniffing reveals how close it is creeping behind your heels, punishing anyone who stops, backtracks, or collides with it.',
      loreInspirations: 'Original Loud One anti-looping stalker built to keep routes dynamic alongside Siren Head’s acoustic stealth.',
    },
    {
      id: 'mimic',
      num: '09',
      name: 'THE MIMIC',
      code: 'PHENOMENON-255',
      threat: 'GAZE-LOCK DECOY',
      lockedTooltip: 'Origin: Unlit corners & fog-veiled streets — hovers silently off the ground while dragging your gaze toward it and imitating familiar voices.',
      investigationGoal: 'Dispel it with NVG FLASH [V] (v2.9.2+) or hold off its gaze lock until it withdraws.',
      summary: 'A legless, pale-faced figure that hovers slightly off the ground and drags your vision straight toward it. Whether your flashlight is on or off, resting your gaze too long triggers an instant fatal neck snap on Normal+. On v2.9.2+, only NVG FLASH ([4] + [V]) instantly dispels it; flickering [F] pauses its gaze lock.',
      tips: [
        'On v2.9.2+, equip Night Vision Goggles [4] and fire NVG FLASH [V] (10s cooldown) to dispel The Mimic immediately.',
        'While NVG FLASH is unavailable or recharging, tap [F] rapidly to disrupt its pull and pause gaze-lock buildup.',
        'Do not freeze and stare—gaze buildup enrages it with your light on or off (pre-v2.9.2 builds dispel after 6 [F] flickers).',
        'Listen critically in Co-op—false footsteps, switch clicks, and stolen callsigns often precede the pull.',
      ],
      lore: 'Phenomenon-255 manifests as a legless shrouded figure drifting inches above the ground, forcing an investigator’s head round toward its blank stare while replaying stolen audio. On v2.9.2+ rulesets, standard flashlight flickers [F] only disrupt and briefly pause its gaze lock; a high-output NVG FLASH ([4] + [V], 10s cooldown) is required to banish it outright (earlier builds dispel after 6 flashlight toggles).',
      loreInspirations: 'Inspired by Trevor Henderson’s mimic folklore, Skinwalker urban legends, and paranoid co-op audio horror.',
    },
    {
      id: 'timber',
      num: '10',
      name: 'THE TIMBER MIMIC',
      code: 'FALSE PINE',
      threat: 'ARBOREAL AMBUSH',
      lockedTooltip: 'Origin: Off-trail pine groves — indistinguishable from dark woodland trunks until loud noise splits its bark.',
      investigationGoal: 'Freeze an awakened False Pine with sustained eye contact until it returns dormant.',
      summary: 'A hollowed conifer ambush predator rooted along the Woodland Perimeter Ring. Loud sprints or noise blasts split open its bark seams, sending crooked branch-limbs creeping forward whenever your back is turned.',
      tips: [
        'Walk softly off-trail in the outer woods so dormant False Pines stay asleep.',
        'If a trunk splits with glowing eye slits and crackling bark, lock eyes on it — it freezes solid while watched.',
        'Hold your gaze for a couple of seconds to force the creature back into dormancy before backing away.',
      ],
      lore: 'Anchored among Hollow Creek’s ancient pines, the Timber Mimic mimics ringed evergreens down to the crown. Shockwaves from sprinting or thrown debris crack its chest plates open, initiating a predator game of freeze-tag under the forest canopy.',
      loreInspirations: 'Inspired by Weeping Angels, Eyestalk-style arboreal anomalies, and the dark-woodland Watchers mythos.',
    },
    {
      id: 'rootsnare',
      num: '11',
      name: 'THE ROOT-SNARE',
      code: 'HOLLOW STALKER',
      threat: 'TERRITORIAL TRAP',
      lockedTooltip: 'Origin: Woodland dirt trails — coiled subterranean thorns erupting beneath careless boots.',
      investigationGoal: 'Disarm a thorny root patch from safety by tossing a rock [G] onto it.',
      summary: 'Subterranean briar snares buried completely underground along Woodland Ring trails with only sharp thorn tips poking above the soil. Stepping onto one erupts barbed spikes around your ankles, pinning you in place and slashing your legs.',
      tips: [
        'Keep your flashlight angled downward to catch thin dark thorn tips poking out of woodland dirt trails.',
        'If caught in the thorns, mash [Space] repeatedly to rip free faster while keeping noise low.',
        'Toss a rock with [G] onto suspicious ground spikes to spring and disarm the snare from afar.',
      ],
      lore: 'Subterranean tendrils seeded beneath Hollow Creek’s outer logging paths, concealing their coils underground until only jagged thorn tips break the dirt. Once sprung, the buried spikes thrust upward around an intruder’s ankles until forced open by desperation or triggered prematurely by heavy stone.',
      loreInspirations: 'Directly inspired by Snare from DOORS (by LSPLASH, Roblox), adapted to Hollow Creek’s overgrown forest trails.',
    },
    {
      id: 'crowflock',
      num: '12',
      name: 'THE CARRION FLOCK',
      code: 'WRAITH CROWS',
      threat: 'OPTIC / ACOUSTIC ALARM',
      lockedTooltip: 'Origin: Woodland Ring clearings — crimson-eyed roosts erupting when startled by noise or harsh light.',
      investigationGoal: 'Slip cleanly past an active Wraith Crow roost while crouching stealthily.',
      summary: 'Swarms of soot-feathered, glowing-eyed crows perched around forest clearings. Sprinting, loud stomps, or shining a prolonged beam across the roost triggers an explosive screech dive that scratches you, jams your camera with heavy static, and beacons Siren Head.',
      tips: [
        'Crouch with [C] or [Ctrl] and click off [F] when creeping close to red-eyed birds in the woods.',
        'If they begin hopping and cawing warnings, freeze immediately and cut your flashlight.',
        'Startling the flock blinds your viewfinder briefly and sends a massive 70m noise spike straight to Siren Head.',
      ],
      lore: 'Mutated carrion birds nesting outside the town fences, acting as living perimeter tripwires for Hollow Creek’s apex predator. Those who crawl quietly in the dark glide right beneath their crimson stare—while careless light or thunderous steps bring wings, static, and Siren Head crashing down.',
      loreInspirations: 'Original Hollow Creek woodland hazard inspired by Bloodborne/Hunt: Showdown crow alarms and found-footage signal interference.',
    },
  ];
  const VALID_ENTITY_SET = new Set(ENTITY_ORDER);

  function sanitizeEntityRecordMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (let i = 0; i < ENTITY_ORDER.length; i++) {
      const id = ENTITY_ORDER[i];
      if (Object.prototype.hasOwnProperty.call(raw, id) && raw[id]) {
        const ts = Number(raw[id]);
        out[id] = Number.isFinite(ts) && ts > 0 ? Math.round(ts) : 1;
      }
    }
    return out;
  }
  S.discoveredEntities = sanitizeEntityRecordMap(S.discoveredEntities);
  S.investigatedEntities = sanitizeEntityRecordMap(S.investigatedEntities);

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
  }

  function isEntityDiscovered(id) {
    if (!VALID_ENTITY_SET.has(id)) return false;
    return !!(S.discoveredEntities && S.discoveredEntities[id]);
  }

  function getDiscoveredEntities() {
    return Object.assign({}, sanitizeEntityRecordMap(S.discoveredEntities));
  }

  function discoverEntity(id) {
    if (!VALID_ENTITY_SET.has(id)) return false;
    if (!S.discoveredEntities || typeof S.discoveredEntities !== 'object') {
      S.discoveredEntities = {};
    }
    if (S.discoveredEntities[id]) return false;
    S.discoveredEntities[id] = Date.now();
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('entity-discovered', { detail: { id } }));
    }
    return true;
  }

  function isEntityInvestigated(id) {
    if (!VALID_ENTITY_SET.has(id)) return false;
    return !!(S.investigatedEntities && S.investigatedEntities[id]);
  }

  function getInvestigatedEntities() {
    return Object.assign({}, sanitizeEntityRecordMap(S.investigatedEntities));
  }

  function investigateEntity(id) {
    if (!VALID_ENTITY_SET.has(id)) return false;
    if (!S.discoveredEntities || typeof S.discoveredEntities !== 'object') {
      S.discoveredEntities = {};
    }
    if (!S.investigatedEntities || typeof S.investigatedEntities !== 'object') {
      S.investigatedEntities = {};
    }
    if (S.investigatedEntities[id]) return false;
    const now = Date.now();
    if (!S.discoveredEntities[id]) {
      S.discoveredEntities[id] = now;
    }
    S.investigatedEntities[id] = now;
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('entity-investigated', { detail: { id } }));
    }
    return true;
  }

  function isNvgUnlocked() {
    return typeof S.nvgUnlockedVer === 'string' && S.nvgUnlockedVer.length > 0 && verNum(S.nvgUnlockedVer) >= NVG_MIN_VER_NUM;
  }

  function unlockNvgForVersion(verId) {
    const clean = String(verId || '');
    if (!clean || verNum(clean) < NVG_MIN_VER_NUM) return false;
    const already = isNvgUnlocked();
    if (!already || verNum(clean) > verNum(S.nvgUnlockedVer)) {
      S.nvgUnlockedVer = clean;
      save();
    }
    if (!already && LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('nvg-unlocked', { detail: { version: clean } }));
    }
    return !already;
  }

  function getKeybind(action) {
    if (S.keybinds && typeof S.keybinds[action] === 'string' && S.keybinds[action]) return S.keybinds[action];
    return DEFAULT_KEYBINDS[action] || '';
  }
  function setKeybind(action, code) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_KEYBINDS, action)) return false;
    const clean = String(code || '').trim();
    if (!clean || clean.length >= 32 || clean === 'Escape' || clean === 'Unidentified') return false;
    if (!S.keybinds || typeof S.keybinds !== 'object') S.keybinds = Object.assign({}, DEFAULT_KEYBINDS);
    S.keybinds[action] = clean;
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('settings', { detail: { key: 'keybinds', action, value: clean } }));
    }
    return true;
  }
  function resetKeybinds() {
    S.keybinds = Object.assign({}, DEFAULT_KEYBINDS);
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('settings', { detail: { key: 'keybinds', reset: true } }));
    }
  }

  function isGearUnlocked(id) {
    if (id === 'nvg') return isNvgUnlocked();
    return !!(S.unlockedGear && S.unlockedGear[id]);
  }
  function isGearEnabled(id) {
    if (!isGearUnlocked(id)) return false;
    if (!S.enabledGear || S.enabledGear[id] === undefined) return true;
    return !!S.enabledGear[id];
  }
  function toggleGearEnabled(id) {
    if (!isGearUnlocked(id)) return false;
    if (!S.enabledGear || typeof S.enabledGear !== 'object') S.enabledGear = {};
    const next = !isGearEnabled(id);
    S.enabledGear[id] = next;
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('gear-updated', { detail: { id, enabled: next } }));
    }
    return next;
  }
  function adminUnlockAllGear() {
    S.nvgUnlockedVer = LATEST_VER;
    if (!S.unlockedGear || typeof S.unlockedGear !== 'object') S.unlockedGear = {};
    if (!S.enabledGear || typeof S.enabledGear !== 'object') S.enabledGear = {};
    for (let i = 0; i < GEAR_ORDER.length; i++) {
      const id = GEAR_ORDER[i];
      if (id !== 'nvg') S.unlockedGear[id] = true;
      S.enabledGear[id] = true;
    }
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('nvg-unlocked', { detail: { version: LATEST_VER } }));
      LO.events.dispatchEvent(new CustomEvent('gear-updated', { detail: { all: true } }));
    }
    return true;
  }
  function getGearProgressHint(id) {
    if (isGearUnlocked(id)) return 'Unlocked';
    if (id === 'nvg') return 'Escape on v2.9.2 or newer';
    if (id === 'tacticalPouch') return 'Escape on Hard+ with 3+ items used';
    if (id === 'highBeamTorch') return 'Escape on Hard+ (battery > 0%) or Nightmare+';
    if (id === 'silentBoots') return 'Escape on Hard+ (<15 dmg) or Nightmare+';
    if (id === 'motionTracker') return 'Escape on Nightmare+ (v2.9.2 or newer)';
    if (id === 'adrenalineShot') return 'Escape on Insanity';
    if (id === 'aegisCore') return 'Escape on Unfair';
    return '';
  }
  function recordRevive(mods) {
    const active = (mods && typeof mods === 'object') ? mods : LO.activeRunMods;
    if (hasActiveModifiers(active)) return false;
    S.stats = sanitizeStats(S.stats);
    S.stats.totalRevives++;
    save();
    return true;
  }
  function buildModSnapshot(mods) {
    const m = (mods && typeof mods === 'object') ? mods : {};
    const out = {};
    for (let i = 0; i < MODIFIER_KEYS.length; i++) {
      const k = MODIFIER_KEYS[i];
      out[k] = !!m[k];
    }
    return out;
  }
  function recordRunResult(summary) {
    const s = (summary && typeof summary === 'object') ? summary : {};
    S.stats = sanitizeStats(S.stats);
    const st = S.stats;
    const outcome = s.outcome === 'escaped' ? 'escaped' : 'dead';
    const diffId = normalizeDifficulty(s.difficulty);
    const diffRank = (DIFFICULTIES[diffId] || DIFFICULTIES.normal).rank;
    const mods = buildModSnapshot(s.modifiers);
    const unranked = hasActiveModifiers(mods);
    const durationSec = Math.max(0, Math.round(Number(s.durationSec) || 0));
    const damageTaken = Math.max(0, Math.round(Number(s.damageTaken) || 0));
    const itemsUsed = Math.max(0, Math.floor(Number(s.itemsUsed) || 0));
    const batteryDepleted = !!s.batteryDepleted;
    const endingType = s.endingType === 'signal_stabilized'
      ? 'signal_stabilized'
      : (s.endingType === 'secret_override' ? 'secret_override' : 'standard');
    const stormSurvived = !!s.stormSurvived;
    const verId = String(s.version || S.gameVersion || LATEST_VER);

    const newRecords = [];
    const newUnlocks = [];
    const newMedals = [];
    const newAchievements = [];

    if (!unranked) {
      st.totalRuns++;
      st.totalItemsUsed += itemsUsed;
      st.difficultyMedals = sanitizeMedals(st.difficultyMedals);
      if (!st.achievements || typeof st.achievements !== 'object') st.achievements = {};

      if (outcome === 'escaped') {
        st.escapes++;
        if (endingType === 'secret_override') st.secretEscapes = (st.secretEscapes || 0) + 1;
        if (endingType === 'signal_stabilized') st.trueEscapes = (st.trueEscapes || 0) + 1;
        for (let i = 0; i < DIFFICULTY_ORDER.length; i++) {
          const id = DIFFICULTY_ORDER[i];
          if (DIFFICULTIES[id] && DIFFICULTIES[id].rank <= diffRank && !st.difficultyMedals[id]) {
            st.difficultyMedals[id] = true;
            newMedals.push(`${DIFFICULTIES[id].label} MEDAL`);
          }
        }
        if (endingType === 'secret_override' && !st.difficultyMedals.secret) {
          st.difficultyMedals.secret = true;
          newMedals.push('SIGNAL OVERRIDE CROWN');
        }
        if (endingType === 'signal_stabilized' && !st.difficultyMedals.trueEnd) {
          st.difficultyMedals.trueEnd = true;
          newMedals.push('SIGNAL STABILIZER SEAL');
        }
        if (st.bestEscapeSec === null || (durationSec > 0 && durationSec < st.bestEscapeSec)) {
          st.bestEscapeSec = durationSec;
          newRecords.push('NEW BEST ESCAPE TIME');
        }
        if (st.lowestDamageEscape === null || damageTaken < st.lowestDamageEscape) {
          st.lowestDamageEscape = damageTaken;
          if (st.escapes > 1 || damageTaken < 25) newRecords.push('LOWEST DAMAGE RUN');
        }
        const prevRank = st.highestDifficulty && DIFFICULTIES[st.highestDifficulty] ? DIFFICULTIES[st.highestDifficulty].rank : 0;
        if (diffRank > prevRank) {
          st.highestDifficulty = diffId;
          newRecords.push(`CLEARED ${DIFFICULTIES[diffId].label}`);
        }

        // Evaluate strict NVG + 5 challenge-unlocked gear items (Standard mode only)
        if (unlockNvgForVersion(verId)) newUnlocks.push('nvg');
        const grant = id => {
          if (!S.unlockedGear[id]) {
            S.unlockedGear[id] = Date.now();
            if (S.enabledGear[id] === undefined) S.enabledGear[id] = true;
            newUnlocks.push(id);
          }
        };
        if (diffRank >= 3 && itemsUsed >= 3) grant('tacticalPouch');
        if ((diffRank >= 3 && !batteryDepleted) || diffRank >= 4) grant('highBeamTorch');
        if (diffRank >= 4 || (diffRank >= 3 && damageTaken < 15)) grant('silentBoots');
        if (verNum(verId) >= NVG_MIN_VER_NUM && diffRank >= 4) grant('motionTracker');
        if (diffRank >= 5) grant('adrenalineShot');
        if (diffRank >= 6) grant('aegisCore');

        // Evaluate achievements (Standard mode only)
        const earnAch = id => {
          if (!st.achievements[id]) {
            st.achievements[id] = Date.now();
            newAchievements.push(id);
          }
        };
        earnAch('first_escape');
        if (endingType === 'secret_override') earnAch('signal_breaker');
        if (endingType === 'signal_stabilized') earnAch('signal_stabilized');
        if (stormSurvived) earnAch('storm_survivor');
        if (damageTaken === 0) earnAch('untouched');
        if (diffRank >= 3) earnAch('hard_survivor');
        if (diffRank >= 4) earnAch('nightmare_legend');
        if (diffRank >= 5) earnAch('insanity_survivor');
        if (diffRank >= 6) earnAch('unfair_survivor');
        if (itemsUsed >= 5) earnAch('scavenger');
        if (diffRank >= 2 && !batteryDepleted) earnAch('battery_saver');
        if (durationSec > 0 && durationSec <= 360) earnAch('speed_runner');
        if (GEAR_ORDER.every(id => isGearUnlocked(id))) earnAch('gear_collector');
      } else {
        st.deaths++;
      }
    }

    const stored = {
      outcome,
      endingType,
      stormSurvived,
      cause: String(s.cause || ''),
      difficulty: diffId,
      modifiers: mods,
      unranked,
      durationSec,
      damageTaken,
      itemsUsed,
      batteryDepleted,
      version: verId,
      newRecords,
      newUnlocks,
      newMedals,
      newAchievements,
      timestamp: Date.now(),
    };
    st.lastRunSummary = stored;
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('progression-updated', { detail: stored }));
    }
    return { newRecords, newUnlocks, newMedals, newAchievements, unranked, summary: stored };
  }
  function isAchievementUnlocked(id) {
    return !!(S.stats && S.stats.achievements && S.stats.achievements[id]);
  }
  function getDifficultyMedals() {
    return sanitizeMedals(S.stats && S.stats.difficultyMedals);
  }

  function resetDiscoveredEntities() {
    S.discoveredEntities = {};
    S.investigatedEntities = {};
    save();
    if (LO.events && typeof LO.events.dispatchEvent === 'function') {
      LO.events.dispatchEvent(new CustomEvent('entity-discovered', { detail: { reset: true } }));
    }
  }

  // Option definitions drive the menu UI.
  // type: 'choice' (values/labels) or 'range' (min/max/step/format)
  const GRAPHICS_OPTIONS = [
    { section: 'PRESET' },
    { key: 'quality', label: 'Graphics Quality', desc: 'Use Potato (60 FPS) for older CPUs/integrated graphics', type: 'choice',
      values: ['potato', 'low', 'medium', 'high', 'ultra', 'custom'], labels: ['Potato (60 FPS)', 'Low', 'Medium', 'High', 'Ultra', 'Custom'] },
    { section: 'DISPLAY' },
    { key: 'renderScale', label: 'Resolution Scale', type: 'choice', custom: true,
      values: [0.35, 0.4, 0.45, 0.5, 0.6, 0.75, 0.85, 1.0, 1.25, 1.5], labels: ['35%', '40%', '45%', '50%', '60%', '75%', '85%', '100%', '125%', '150%'] },
    { key: 'dynamicRes', label: 'Dynamic Resolution', desc: 'Automatically lowers render scale during FPS drops on weak devices', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'autoFullscreen', label: 'Force Fullscreen', desc: 'Auto-enter fullscreen on tap/play (iPhone: use Share → Add to Home Screen)', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { label: 'Fullscreen Mode', desc: 'Enter or exit fullscreen right now', type: 'action', action: 'toggle-fullscreen', btnText: 'FULLSCREEN' },
    { label: 'Download App', desc: 'Install on mobile or desktop for fullscreen mode & cached offline startup', type: 'action', action: 'install-app', btnText: 'DOWNLOAD APP' },
    { key: 'antialias', label: 'Anti-Aliasing', type: 'choice', custom: true, values: [false, true], labels: ['Off', 'On'] },
    { key: 'fov', label: 'Field of View', type: 'range', min: 55, max: 105, step: 1, fmt: v => v + '°' },
    { key: 'brightness', label: 'Brightness', desc: 'Raise this if you cannot see anything', type: 'range', min: 0.5, max: 2.0, step: 0.05, fmt: v => Math.round(v * 100) + '%' },
    { section: 'QUALITY' },
    { key: 'shadows', label: 'Shadows', type: 'choice', custom: true, values: ['off', 'low', 'high'], labels: ['Off', 'Low', 'High'] },
    { key: 'textures', label: 'Texture Detail', type: 'choice', custom: true, values: ['low', 'high'], labels: ['Low', 'High'] },
    { key: 'lighting', label: 'Lighting Model', desc: 'Simple is faster, Full is physically based', type: 'choice', custom: true, values: ['simple', 'full'], labels: ['Simple', 'Full'] },
    { key: 'viewDistance', label: 'View Distance', type: 'choice', custom: true, values: ['near', 'medium', 'far'], labels: ['Near', 'Medium', 'Far'] },
    { section: 'EFFECTS' },
    { key: 'filmGrain', label: 'Film Grain', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'vignette', label: 'Vignette', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'headBob', label: 'Head Bob', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'showFps', label: 'Show FPS', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
  ];

  function formatKeyCode(code) {
    const c = String(code || 'KeyX');
    if (c.startsWith('Key') && c.length === 4) return c.slice(3);
    if (c.startsWith('Digit') && c.length === 6) return c.slice(5);
    if (c.startsWith('Numpad')) return 'Num ' + c.slice(6);
    const map = {
      Space: 'Space', Tab: 'Tab', CapsLock: 'Caps', Enter: 'Enter', Backspace: 'Backspace',
      ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl',
      AltLeft: 'L-Alt', AltRight: 'R-Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
      Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
      Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
    };
    return map[c] || c;
  }

  const AUDIO_OPTIONS = [
    { section: 'VOLUME' },
    { key: 'master', label: 'Master', type: 'range', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + '%' },
    { key: 'music', label: 'Music', type: 'range', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + '%' },
    { key: 'sfx', label: 'Sound Effects', type: 'range', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + '%' },
    { key: 'voice', label: 'Voices', type: 'range', min: 0, max: 1, step: 0.05, fmt: v => Math.round(v * 100) + '%' },
    { key: 'micThreshold', label: 'Microphone Sensitivity', desc: 'Calibrate the volume threshold that lights up your roster voice icon', type: 'mic_meter', min: MIC_PCT_MIN, max: MIC_PCT_MAX, step: 1 },
    { key: 'disableVoiceAttenuation', label: 'Disable 3D Voice Attenuation', desc: 'Keep voice chat volume constant regardless of distance', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'tts', label: 'Spoken Voice Lines', desc: 'Off shows subtitles only', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'subtitles', label: 'Subtitles', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { section: 'GAMEPLAY' },
    { key: 'fastDeath', label: 'Fast Death', desc: 'Shorter death sequence before the death screen', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { section: 'CONTROLS' },
    { key: 'sensitivity', label: 'Mouse Sensitivity', type: 'range', min: 0.2, max: 3, step: 0.05, fmt: v => v.toFixed(2) + 'x' },
    { key: 'invertY', label: 'Invert Y', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'toggleVoiceKey', label: 'Toggle Voice', desc: 'Mute/unmute your microphone globally across matches', type: 'keybind' },
    { section: 'CONTROLLER (GAMEPAD)' },
    { key: 'gamepadEnabled', label: 'Controller Support', desc: 'Enable standard Xbox and PlayStation controllers (USB or Bluetooth)', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'gamepadSensitivity', label: 'Stick Look Sensitivity', desc: 'Right-stick camera turn speed', type: 'range', min: 0.2, max: 3, step: 0.05, fmt: v => v.toFixed(2) + 'x' },
    { key: 'gamepadDeadzone', label: 'Stick Deadzone', desc: 'Ignore tiny stick drift near center', type: 'range', min: 0.05, max: 0.35, step: 0.01, fmt: v => Math.round(v * 100) + '%' },
    { key: 'gamepadInvertY', label: 'Invert Controller Y', desc: 'Flip vertical look direction on right stick', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'gamepadRumble', label: 'Controller Vibration', desc: 'Haptic rumble feedback for photos, damage, and events', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { section: 'TOUCH CONTROLS', touchOnly: true },
    { key: 'touchSensitivity', label: 'Touch Look Sensitivity', desc: 'Independent camera drag speed for phones and tablets', type: 'range', min: 0.3, max: 3, step: 0.05, fmt: v => v.toFixed(2) + 'x', touchOnly: true },
    { key: 'touchScale', label: 'Touch Control Size', desc: 'Resize the joystick and action button grid', type: 'range', min: 0.75, max: 1.35, step: 0.05, fmt: v => Math.round(v * 100) + '%', touchOnly: true },
    { label: 'Touch Button Layout', desc: 'Drag the joystick, buttons, or pause icon anywhere on screen', type: 'action', action: 'touch-layout', btnText: 'CUSTOMIZE', touchOnly: true },
  ];

  const ACCESSIBILITY_OPTIONS = [
    { section: 'ACCESSIBILITY' },
    { key: 'sprintMode', label: 'Sprint Mode', desc: 'Hold or press once to toggle sprinting', type: 'choice', values: ['hold', 'toggle'], labels: ['Hold', 'Toggle'] },
    { key: 'crouchMode', label: 'Crouch Mode', desc: 'Hold or press once to toggle crouching', type: 'choice', values: ['hold', 'toggle'], labels: ['Hold', 'Toggle'] },
    { key: 'reducedFlashShake', label: 'Reduced Flash & Shake', desc: 'Softens camera shake, strobe flashes, shockwaves, and dizzy roll', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'subtitleSize', label: 'Subtitle Size', desc: 'Adjusts caption text readability during gameplay', type: 'choice', values: ['normal', 'large', 'xl'], labels: ['Normal', 'Large', 'XL'] },
    { key: 'highContrastHud', label: 'High-Contrast HUD', desc: 'Darker opaque panels and sharper borders for better clarity', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
    { key: 'soundArcs', label: 'Visual Sound Arcs', desc: 'Directional threat arcs around screen center for nearby loud entities', type: 'choice', values: [false, true], labels: ['Off', 'On'] },
  ];

  function set(key, value) {
    S[key] = value;
    if (key === 'quality' && PRESETS[value]) {
      Object.assign(S, PRESETS[value]);
      if (value === 'potato') {
        S.filmGrain = false;
        S.vignette = false;
      }
    } else {
      const def = GRAPHICS_OPTIONS.find(o => o.key === key);
      if (def && def.custom) {
        // if values no longer match a preset, mark custom
        const match = Object.keys(PRESETS).find(p =>
          Object.keys(PRESETS[p]).every(k => PRESETS[p][k] === S[k]));
        S.quality = match || 'custom';
      }
    }
    save();
    LO.events && LO.events.dispatchEvent(new CustomEvent('settings', { detail: { key, value } }));
  }

  const ADMIN_AUTH_KEY = 'theLoudOne.adminAuth.v1';

  let adminAuthToken = '';
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(ADMIN_AUTH_KEY);
  } catch (e) { /* ignore */ }

  function getAdminAuth() {
    if (typeof adminAuthToken === 'string' && adminAuthToken.length > 0) {
      return { authorized: true, token: adminAuthToken };
    }
    return null;
  }

  function setAdminAuth(token) {
    const clean = typeof token === 'string' ? token.trim() : '';
    if (!clean) return false;
    adminAuthToken = clean;
    LO.isTesting = true;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.add('testing-build');
    }
    return true;
  }

  function clearAdminAuth() {
    adminAuthToken = '';
    LO.isTesting = false;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove('testing-build');
    }
  }

  const isTesting = false;
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('testing-build', isTesting);
  }

  function getQualityTier() {
    if (PERF_PROFILES[S.quality]) return S.quality;
    if ((Number(S.renderScale) || 1) <= 0.45) return 'potato';
    if (S.lighting === 'simple' || (Number(S.renderScale) || 1) <= 0.65) return 'low';
    if (S.shadows === 'high' && (Number(S.renderScale) || 1) >= 1.1) return 'ultra';
    if (S.shadows !== 'off' || (Number(S.renderScale) || 1) >= 0.95) return 'high';
    return 'medium';
  }
  function getPerfProfile() {
    return PERF_PROFILES[getQualityTier()] || PERF_PROFILES.medium;
  }

  LO.events = LO.events || new EventTarget();
  LO.isTesting = isTesting;
  LO.AdminAuth = {
    get: getAdminAuth,
    set: setAdminAuth,
    clear: clearAdminAuth,
    getToken: () => adminAuthToken || '',
    isVerified: () => !!(typeof adminAuthToken === 'string' && adminAuthToken.length > 0),
  };
  LO.isLocalAdmin = () => !!(LO.isTesting && (!LO.AdminAuth || !LO.AdminAuth.isVerified || LO.AdminAuth.isVerified()));
  LO.settings = S;
  LO.VERSIONS = VERSIONS;
  LO.DIFFICULTIES = DIFFICULTIES;
  LO.DIFFICULTY_ORDER = DIFFICULTY_ORDER;
  LO.getActiveDifficulty = getActiveDifficulty;
  LO.MODIFIER_KEYS = MODIFIER_KEYS;
  LO.hasActiveModifiers = hasActiveModifiers;
  LO.versionFeatures = versionFeatures;
  LO.ver = () => versionFeatures(S.gameVersion);
  LO.Settings = {
    set,
    save,
    getQualityTier,
    getPerfProfile,
    PERF_PROFILES,
    formatKeyCode,
    clampMicThreshold,
    rmsToMicPct,
    micPctToRms,
    DEFAULT_AUTO_KICK_BLOCKLIST,
    AUTO_KICK_STRIKE_LIMIT,
    ENTITY_ORDER,
    ENTITY_CODEX,
    discoverEntity,
    isEntityDiscovered,
    getDiscoveredEntities,
    investigateEntity,
    isEntityInvestigated,
    getInvestigatedEntities,
    resetDiscoveredEntities,
    verNum,
    NVG_MIN_VER_NUM,
    isNvgUnlocked,
    unlockNvgForVersion,
    MODIFIER_KEYS,
    hasActiveModifiers,
    DIFFICULTIES,
    DIFFICULTY_ORDER,
    normalizeDifficulty,
    hasBeatenNormal,
    isDifficultyUnlocked,
    getActiveDifficulty,
    DEFAULT_KEYBINDS,
    KEYBIND_ACTIONS,
    getKeybind,
    setKeybind,
    resetKeybinds,
    DEFAULT_SLOT_ORDER,
    SLOT_META,
    getSlotOrder,
    setSlotOrder,
    resetSlotOrder,
    GEAR_ORDER,
    GEAR_CATALOG,
    ACHIEVEMENT_CATALOG,
    isAchievementUnlocked,
    getDifficultyMedals,
    isGearUnlocked,
    isGearEnabled,
    toggleGearEnabled,
    adminUnlockAllGear,
    getGearProgressHint,
    recordRevive,
    recordRunResult,
    PRESETS,
    DEFAULTS,
    GRAPHICS_OPTIONS,
    AUDIO_OPTIONS,
    ACCESSIBILITY_OPTIONS,
  };
})();

// touch device detection (phones / tablets)
LO.isTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && (
  (window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : true) ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);
