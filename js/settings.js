// ============================================================
//  THE LOUD ONE — settings (graphics / audio / controls)
// ============================================================
window.LO = window.LO || {};

(function () {
  const KEY = 'theLoudOne.settings.v1';

  const PRESETS = {
    low:    { renderScale: 0.6,  shadows: 'off',  antialias: false, textures: 'low',  viewDistance: 'near',   lighting: 'simple' },
    medium: { renderScale: 0.85, shadows: 'off',  antialias: false, textures: 'high', viewDistance: 'medium', lighting: 'full' },
    high:   { renderScale: 1.0,  shadows: 'low',  antialias: true,  textures: 'high', viewDistance: 'far',    lighting: 'full' },
    ultra:  { renderScale: 1.25, shadows: 'high', antialias: true,  textures: 'high', viewDistance: 'far',    lighting: 'full' },
  };

  const PERF_PROFILES = {
    low:    { tier: 'low',    debrisSpawn: 0,  debrisCap: 0,  debrisTrimTo: 0,  debrisLife: 0,   fenceDebrisCount: 0,  shakeScale: 0.12, shockwaveScale: 0.12, dizzyScale: 0.0,  tvfxShockScale: 0.15, tvfxMaxRings: 0, tvfxTearCount: 0 },
    medium: { tier: 'medium', debrisSpawn: 2,  debrisCap: 10, debrisTrimTo: 6,  debrisLife: 2.0, fenceDebrisCount: 6,  shakeScale: 0.34, shockwaveScale: 0.28, dizzyScale: 0.25, tvfxShockScale: 0.35, tvfxMaxRings: 1, tvfxTearCount: 1 },
    high:   { tier: 'high',   debrisSpawn: 5,  debrisCap: 24, debrisTrimTo: 18, debrisLife: 3.2, fenceDebrisCount: 10, shakeScale: 0.62, shockwaveScale: 0.58, dizzyScale: 0.60, tvfxShockScale: 0.65, tvfxMaxRings: 2, tvfxTearCount: 2 },
    ultra:  { tier: 'ultra',  debrisSpawn: 12, debrisCap: 56, debrisTrimTo: 44, debrisLife: 5.0, fenceDebrisCount: 18, shakeScale: 1.00, shockwaveScale: 1.00, dizzyScale: 1.00, tvfxShockScale: 1.00, tvfxMaxRings: 3, tvfxTearCount: 4 },
  };

  const DEFAULTS = Object.assign({
    quality: 'medium',
    fov: 75,
    brightness: 1.0,
    filmGrain: true,
    vignette: true,
    headBob: true,
    showFps: false,
    // audio
    master: 0.8, music: 0.6, sfx: 0.9, voice: 1.0, micThreshold: 0.022, disableVoiceAttenuation: false, subtitles: true, tts: true,
    // controls
    sensitivity: 1.0, invertY: false,
    toggleVoiceKey: 'KeyX',
    micMutedPref: false,
    voiceAutoJoin: false,
    fastDeath: false,
    // entity field dossier (unlocked per encountered & fully investigated monster)
    discoveredEntities: {},
    investigatedEntities: {},
    // strictly version-gated NVG unlock (must beat the game on v2.9.2 or newer)
    nvgUnlockedVer: '',
    // playable version
    gameVersion: '2.9.2',
    autoLatest: '2.9.2',
  }, PRESETS.medium);

  const VERSIONS = [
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
  if (loadedAuto !== 'pinned' && (S.gameVersion === '2.4.3' || S.gameVersion === '2.4.4' || S.gameVersion === '2.4.5' || S.gameVersion === '2.5' || S.gameVersion === '2.5.1' || S.gameVersion === '2.6' || S.gameVersion === '2.6.1' || S.gameVersion === '2.6.2' || S.gameVersion === '2.6.3' || S.gameVersion === '2.7' || S.gameVersion === '2.7.1' || S.gameVersion === '2.7.2' || S.gameVersion === '2.7.3' || S.gameVersion === '2.7.4' || S.gameVersion === '2.7.5' || S.gameVersion === '2.7.6' || S.gameVersion === '2.7.7' || S.gameVersion === '2.8' || S.gameVersion === '2.8.1' || S.gameVersion === '2.8.2' || S.gameVersion === '2.8.3' || S.gameVersion === '2.8.4' || S.gameVersion === '2.8.5' || S.gameVersion === '2.9.0' || S.gameVersion === '2.9.1' || S.gameVersion === loadedAuto)) {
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
      investigationGoal: 'Turn around within ~2.5 seconds during an ambush to banish it.',
      summary: 'Two pale eyes and a stretched grin that materialize silently right behind your neck while your attention is fixed ahead.',
      tips: [
        'Listen for sudden breathing directly behind you and watch for flashlight or viewfinder glitches.',
        'Turn around within ~2.5 seconds and shine your sightline at its face to banish it.',
        'Stop walking forward the instant your equipment begins flickering unexpectedly.',
      ],
      lore: 'An opportunistic blindspot stalker that slips directly behind an investigator’s neck while their focus is locked down a hallway or street. Subtle flashlight glitches and sudden breathing give roughly 2.5 seconds to whirl around and lock eyes with its grin before it strikes.',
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
      investigationGoal: 'Rapidly flicker your flashlight on and off to break a Mimic’s gaze lock before it enrages.',
      summary: 'A legless, pale-faced figure that hovers slightly off the ground and naturally forces your vision straight toward it. Whether your flashlight is on or off, letting your gaze linger too long enrages it into an instant fatal neck snap.',
      tips: [
        'The instant your camera gets tugged toward a hovering pale silhouette, rapidly spam [F] to flicker your flashlight on and off.',
        'Do not freeze and stare—resting your gaze on it too long (light on or off) triggers an instant fatal neck snap.',
        'Listen critically in Co-op—false footsteps, switch clicks, and stolen callsigns often precede the pull.',
      ],
      lore: 'Phenomenon-255 manifests as a legless shrouded figure drifting inches above the ground, forcing an investigator’s head round toward its blank stare while replaying stolen audio. Only rapid capacitor surges from flickering a flashlight on and off break its hold before its patience snaps.',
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
    { key: 'quality', label: 'Graphics Quality', desc: 'Sets visuals, flying debris & screen shake intensity', type: 'choice',
      values: ['low', 'medium', 'high', 'ultra', 'custom'], labels: ['Low', 'Medium', 'High', 'Ultra', 'Custom'] },
    { section: 'DISPLAY' },
    { key: 'renderScale', label: 'Resolution Scale', type: 'choice', custom: true,
      values: [0.5, 0.6, 0.75, 0.85, 1.0, 1.25, 1.5], labels: ['50%', '60%', '75%', '85%', '100%', '125%', '150%'] },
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
  ];

  function set(key, value) {
    S[key] = value;
    if (key === 'quality' && PRESETS[value]) Object.assign(S, PRESETS[value]);
    else {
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
    PRESETS,
    DEFAULTS,
    GRAPHICS_OPTIONS,
    AUDIO_OPTIONS,
  };
})();

// touch device detection (phones / tablets)
LO.isTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) &&
  (window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : true);
