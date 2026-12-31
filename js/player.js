// ============================================================
//  THE LOUD ONE — the player: movement, noise, stamina,
//  flashlight, photo camera and hiding
// ============================================================
(function () {
  const V3 = THREE.Vector3;
  const RADIUS = 0.35;
  const _throwDir = new V3();
  const _flOrigin = new V3();
  const _flVel = new V3();
  const _rockVel = new V3();
  const _rockLandPos = new V3();

  // Sealed anti-cheat bridge bound once at startup by main.js.
  let _acPlayerApi = null;
  let _acPlayerBound = false;
  function _acAllowHp(amt) { if (_acPlayerApi && _acPlayerApi.allowHealthGain) _acPlayerApi.allowHealthGain(amt); }
  function _acAllowBat(amt) { if (_acPlayerApi && _acPlayerApi.allowBatteryGain) _acPlayerApi.allowBatteryGain(amt); }

  // noise radii in metres: how far away Siren Head can hear each thing
  const NOISE = {
    flashlight: 9, nvg: 2.5, crouch: 4, walk: 16, sprint: 46,
    jump: 30, land: 36, shutter: 14, hide: 5, kicked: 42,
  };
  const TENANT_LIMIT = 14;
  const TENANT_HURT = 10;    // seconds of hiding before it starts to hurt you
  const TENANT_DAMAGE = 30;
  const MAX_ROCKS = 3;
  const MAX_BATTERIES = 2;
  const MAX_BANDAGES = 2;
  const MAX_FLARES = 2;
  function kb(action) {
    return (LO.Settings && LO.Settings.getKeybind) ? LO.Settings.getKeybind(action) : '';
  }
  function gearOn(id) {
    return !!(LO.Settings && LO.Settings.isGearEnabled && LO.Settings.isGearEnabled(id));
  }
  function hasInfBattery() {
    return !!((LO.admin && LO.admin.infBattery) || (LO.activeRunMods && LO.activeRunMods.infBattery) || gearOn('aegisCore'));
  }
  function hasInfStamina() {
    return !!((LO.admin && LO.admin.infStamina) || (LO.activeRunMods && LO.activeRunMods.infStamina) || gearOn('aegisCore'));
  }
  function activeDiff() {
    return (LO.getActiveDifficulty && LO.getActiveDifficulty()) || { enemySpeed: 1, damageMult: 1, batteryDrain: 1, staminaDrain: 1, hearMult: 1 };
  }
  let _cachedPouchBonus = 0;
  function refreshCapsCache() {
    _cachedPouchBonus = gearOn('tacticalPouch') ? 1 : 0;
  }
  function getItemCaps() {
    const bonus = _cachedPouchBonus;
    const noBandages = !!activeDiff().noBandages;
    return {
      batteries: MAX_BATTERIES + bonus,
      bandages: noBandages ? 0 : (MAX_BANDAGES + bonus),
      flares: MAX_FLARES + bonus,
      rocks: MAX_ROCKS + bonus,
    };
  }
  // THE EXPOSURE: appears in the viewfinder after 4s of camera use, lunges at 10s
  const EXPO = { SHOW: 4, LUNGE: 10, DECAY: 0.6, WASTED: 2.5, LUNGE_DMG: 40, BANISH_DMG: 25 };
  LO.EXPO = EXPO;
  LO.MAX_ROCKS = MAX_ROCKS;
  LO.getItemCaps = getItemCaps;
  LO.refreshItemCaps = refreshCapsCache;
  LO.ITEM_CAPS = { batteries: MAX_BATTERIES, bandages: MAX_BANDAGES, flares: MAX_FLARES, rocks: MAX_ROCKS };
  // THE SILENT ONE (Phenomenon-249): drawn to complete silence
  const SILENT_WARN = 20, SILENT_ATTACK = 30, SILENT_DAMAGE = 10, SILENT_TICK = 1.0;
  LO.SILENT = { WARN: SILENT_WARN, ATTACK: SILENT_ATTACK };   // seconds you can hide before the Tenant loses patience
  LO.TENANT_LIMIT = TENANT_LIMIT;
  LO.NOISE = NOISE;

  function Player(camera, world, scene) {
    this.camera = camera;
    this.world = world;
    this.scene = scene;
    this.pos = new V3();
    this.vel = new V3();
    this.yaw = 0; this.pitch = 0;
    this.keys = {};
    this.enabled = false;

    // flashlight (origin tucked inward slightly so tight corridor walls don't swallow the light)
    this.flash = new THREE.SpotLight(0xfff1d6, 0, 48, 0.5, 0.45, 1.3);
    this.flash.position.set(0.18, -0.18, -0.05);
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0.06, -0.08, -10);
    camera.add(this.flash); camera.add(this.flashTarget);
    this.flash.target = this.flashTarget;
    const sh = LO.settings.shadows;
    this.flash.shadow.bias = -0.00035;
    this.flash.shadow.normalBias = 0.02;
    this.flash.shadow.camera.near = 0.18;
    this.flash.shadow.camera.far = 48;
    this.flash.shadow.camera.fov = 62;
    this.setShadowMode(sh);
    // camera flash burst
    this.burst = new THREE.PointLight(0xffffff, 0, 30, 1.5);
    camera.add(this.burst);
    this.initHandViewmodel(camera);
    scene.add(camera);

    this.raycaster = new THREE.Raycaster();
    this.reset(world.spawn, 0);
    this.bindInput();
  }
  LO.Player = Player;
  Player.bindAntiCheat = function (api) {
    if (_acPlayerBound || !api || typeof api !== 'object') return false;
    _acPlayerApi = api;
    _acPlayerBound = true;
    try { delete Player.bindAntiCheat; } catch (e) {}
    return true;
  };

  Player.prototype.setShadowMode = function (sh) {
    if (!this.flash) return;
    const enabled = sh !== 'off';
    const wantSize = sh === 'high' ? 1024 : 512;
    this.flash.castShadow = enabled;
    if (enabled && this.flash.shadow) {
      const sc = this.flash.shadow.camera;
      if (sc) {
        const wantFar = this.flash.distance || 48;
        const wantFov = Math.round((this.flash.angle || 0.5) * 2 * (180 / Math.PI) + 4);
        if (sc.near !== 0.18 || sc.far !== wantFar || sc.fov !== wantFov) {
          sc.near = 0.18;
          sc.far = wantFar;
          sc.fov = wantFov;
          sc.updateProjectionMatrix();
        }
      }
      if (this.flash.shadow.mapSize.width !== wantSize || this.flash.shadow.mapSize.height !== wantSize) {
        this.flash.shadow.mapSize.set(wantSize, wantSize);
        if (this.flash.shadow.map) {
          this.flash.shadow.map.dispose();
          this.flash.shadow.map = null;
        }
      }
    }
  };

  Player.prototype.reset = function (spawn, yaw) {
    this.pos.copy(spawn);
    this.vel.set(0, 0, 0);
    this.yaw = yaw || 0; this.pitch = 0;
    this.onGround = true;
    this.fallPeakY = spawn.y || 0;
    this.fallAir = 0;
    this.fallImpact = 0;
    this.crouch = 0;
    this.maxStamina = 100;
    this.stamina = 100;
    this.exhausted = false;
    this.houndChasing = false;
    this.panting = 0;
    LO.audio && LO.audio.setBreathing && LO.audio.setBreathing(0);
    this.battery = 100;
    this.flashOn = false;
    this.hasNvg = false;
    this.nvgOn = false;
    this.nvgFlashCd = 0;
    this.nvgFlashPulse = 0;
    this.refreshGearCache();
    this.trackerPulseT = 0;
    this.trackerCd = 0;
    this.adrenalineShots = this._gearAdrenaline ? 3 : 0;
    this.sprintToggled = false;
    this.crouchToggled = false;
    this.runItemsUsed = 0;
    this.runDamageTaken = 0;
    this.runBatteryDepleted = false;
    this.cameraUp = false;
    this.hidden = null;
    this.hideAnim = null;
    this.hideView = false;
    this.hideSpotType = 'locker';
    ((this.world && this.world.hideSpots) || []).forEach(sp => sp.setOpen && sp.setOpen(0));
    this.hideTime = 0;
    this.rocks = 0;
    this.batteries = 0;
    this.bandages = 0;
    this.flares = 0;
    this.equippedItem = null;
    this.handRaise = 0;
    this.handSwitchT = 0;
    this.handAnim = null;
    this._pendingFlare = null;
    this._handInertiaX = 0;
    this._handInertiaY = 0;
    if (this.handRoot) this.handRoot.visible = false;
    this._handLightState = 0;
    if (this.handLight) {
      this.handLight.intensity = 0;
      this.handLight.color.setHex(0xdce6ff);
      this.handLight.distance = 1.05;
      this.handLight.decay = 2.0;
      this.handLight.position.set(0.04, 0.16, -0.18);
    }
    if (this.flareLightPool) {
      for (let i = 0; i < this.flareLightPool.length; i++) {
        this.flareLightPool[i].intensity = 0;
        this.flareLightPool[i].position.set(0, -50, 0);
      }
    }
    (this.projectiles || []).forEach(r => r.mesh.parent && r.mesh.parent.remove(r.mesh));
    this.projectiles = [];
    this._releaseAllFlares();
    this.health = 100;          // never regenerates
    this.downed = false;
    this.bleedout = 0;
    this.downedCause = '';
    this.reviveGrace = 0;
    this.reviveProgress = 0;
    this.reviveTargetId = null;
    this.reviveTargetName = '';
    this.touchHoldUse = false;
    this.silentTime = 0;
    this.silentTick = 0;
    this.noSilent = false;
    this.calm = false;
    this.flickerForce = false;
    this.exposure = 0;
    this.spike = 0;
    this.noiseRadius = 0;
    this.stepPhase = 0;
    this.lastStep = 0;
    this.photoCooldown = 0;
    this.vfTimer = 0;
    this.vfTarget = null;
    this.bob = 0;
    this.shake = 0;
    this.shockwave = 0;
    this.shockwaveT = 0;
    this.shockDirX = 0;
    this.shockDirZ = 0;
    this.envShake = 0;
    this.envProx = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayVelX = 0;
    this.swayVelY = 0;
    this.prevYaw = this.yaw;
    this.prevPitch = this.pitch;
    this.prompt = '';
    this.alive = true;
    this.zoom = 0;
    this.adrenaline = 0;
    this.adrenalineCooldown = 0;
    this.adrenalineArmed = false;
    this.adrenalineSprintTime = 0;
    this.evacAdrenaline = false;
    this.evacSpeedBoost = false;
    this.windedTimer = 0;
    this.dizzy = 0;
    this.dizzyT = 0;
    this.trapSlowTimer = 0;
    this.rootPinTimer = 0;
    this.rootPinMax = 2.6;
    this.crowStaticTimer = 0;
    this.posHistory = [{ x: spawn.x, z: spawn.z, t: 0 }];
    this.hasMap = false;
    this.mapOpen = false;
    this.adminFrozen = false;
    this.fuelCans = 0;
    this.hasDish = false;
    this.hasBasementKey = false;
    this.hasStabilizer = false;
    this.inBasement = false;
    this.onLadder = null;
    this.ladderCooldown = 0;
    this.ladderStepDist = 0;
    this.onZipline = null;
    this.ziplineCooldown = 0;
    this._promptScanT = 0;
    this.adminSpeedMult = 1;
    this.adminSpeedTimer = 0;
    this.adminInvertTimer = 0;
    this.adminNoiseTimer = 0;
    this.adminGod = false;
    this._lastPX = 1e9; this._lastPY = 1e9; this._lastPZ = 1e9; this._lastPYaw = 1e9;
    this._lastPHidden = null; this._lastPMap = null; this._lastPLad = null; this._lastPZip = null;
    if (this.world && this.world.cellTower && this.world.cellTower.zipline && this.world.cellTower.zipline.setTrolleyFrac) {
      this.world.cellTower.zipline.setTrolleyFrac(0);
    }
  };

  Player.prototype.addNoise = function (radius, kind) {
    if (LO.admin && LO.admin.zeroNoise) return;
    this.spike = Math.max(this.spike || 0, radius || 0);
    this.noiseRadius = Math.max(this.noiseRadius || 0, this.spike);
    if (kind && this.onDiscreteNoise) this.onDiscreteNoise(this.pos, radius, kind);
  };

  Player.prototype.getNetState = function () {
    return {
      x: +this.pos.x.toFixed(3),
      y: +this.pos.y.toFixed(3),
      z: +this.pos.z.toFixed(3),
      yaw: +this.yaw.toFixed(3),
      pitch: +this.pitch.toFixed(3),
      crouch: +this.crouch.toFixed(2),
      flashOn: !!this.flashOn,
      nvgOn: !!this.nvgOn,
      cameraUp: !!this.cameraUp,
      hidden: !!(this.hidden || this.hideAnim),
      hideSpotIdx: this.hidden && this.hidden.idx !== undefined ? this.hidden.idx : -1,
      alive: !!this.alive,
      downed: !!this.downed,
      bleedout: this.downed ? Math.max(0, +this.bleedout.toFixed(1)) : 0,
      moving: !!this.moving,
      sprinting: !!this.sprinting,
      onZipline: !!this.onZipline,
      noiseRadius: +(this.noiseRadius || 0).toFixed(1),
      health: Math.round(this.health || 0),
    };
  };

  Player.prototype.triggerAdrenaline = function (duration) {
    if ((this.adrenalineCooldown || 0) > 0) return false;
    this.adrenaline = duration || 8.5;
    this.adrenalineCooldown = 75;
    this.adrenalineArmed = true;
    this.adrenalineSprintTime = 0;
    this.windedTimer = 0;
    this.stamina = this.maxStamina || 100;
    this.exhausted = false;
    return true;
  };

  Player.prototype.triggerEvacAdrenaline = function (duration) {
    this.adrenaline = Math.max(this.adrenaline || 0, duration || 30);
    this.evacAdrenaline = true;
    this.evacSpeedBoost = false;
    this.adrenalineArmed = false;
    this.adrenalineSprintTime = 0;
    this.windedTimer = 0;
    this.maxStamina = 100;
    this.stamina = 100;
    this.exhausted = false;
    return true;
  };

  Player.prototype.triggerEvacDoubleStamina = function () {
    this.evacAdrenaline = false;
    this.evacSpeedBoost = true;
    this.adrenaline = 0;
    this.adrenalineArmed = false;
    this.adrenalineSprintTime = 0;
    this.windedTimer = 0;
    this.exhausted = false;
    this.maxStamina = 200;
    this.stamina = 200;
    this.panting = 0;
    return true;
  };

  Player.prototype.startWinded = function () {
    if (!this.adrenalineArmed || this.evacAdrenaline) return;
    this.adrenalineArmed = false;
    this.adrenalineSprintTime = 0;
    this.adrenaline = 0;
    this.windedTimer = 5.0; // 3s paused stamina regen (>2.0), then 2s at 50% speed
    this.exhausted = true;
    this.panting = 1;
  };

  Player.prototype.bindInput = function () {
    if (this._boundHandlers) return;
    const self = this;
    const onKeyDown = e => {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      self.keys[e.code] = true;
      if (!self.enabled || self.alive === false) return;
      const kJump = kb('jump') || 'Space';
      if (e.code === kJump || e.code === 'Space') e.preventDefault();
      if (self.downed) return;
      if (!e.repeat && e.code === (kb('sprint') || 'ShiftLeft') && LO.settings.sprintMode === 'toggle') {
        self.sprintToggled = !self.sprintToggled;
      }
      if (!e.repeat && e.code === (kb('crouch') || 'KeyC') && LO.settings.crouchMode === 'toggle') {
        self.crouchToggled = !self.crouchToggled;
        if (self.crouchToggled) self.sprintToggled = false;
      }
      if (!e.repeat && e.code === (kb('flashlight') || 'KeyF')) self.toggleFlash();
      if (e.code === (kb('interact') || 'KeyE') && !e.repeat) self.interact();
      if (!e.repeat && e.code === (kb('camera') || 'KeyQ') && !self.mapOpen) self.cameraUp = !self.cameraUp;
      const matchSlotKey = (action, fallback) => {
        const k = kb(action) || fallback;
        return e.code === k || (k.indexOf('Digit') === 0 && e.code === 'Numpad' + k.slice(5));
      };
      if (e.code === (kb('throwRock') || 'KeyG') && !e.repeat) self.throwRock();
      if (matchSlotKey('slotBattery', 'Digit1') && !e.repeat) self.selectItem('battery');
      if (matchSlotKey('slotBandage', 'Digit2') && !e.repeat) self.selectItem('bandage');
      if (matchSlotKey('slotFlare', 'Digit3') && !e.repeat) self.selectItem('flare');
      if (matchSlotKey('nvg', 'Digit4') && !e.repeat) self.toggleNvg();
      if (e.code === (kb('nvgFlash') || 'KeyV') && !e.repeat && self.nvgOn) {
        self.triggerNvgFlash();
      }
      if (matchSlotKey('motionTracker', 'Digit5') && !e.repeat) {
        self.triggerTracker();
      }
      if (matchSlotKey('adrenaline', 'Digit6') && !e.repeat) {
        self.useAdrenalineShot();
      }
      if (e.code === (kb('map') || 'KeyM') || e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat && (!LO.ver || LO.ver().townMap)) self.toggleMap();
      }
    };
    const onKeyUp = e => { self.keys[e.code] = false; };
    const onMouseMove = e => {
      if (!self.enabled || document.pointerLockElement == null) return;
      const s = 0.0022 * LO.settings.sensitivity * (self.cameraUp ? 0.6 : 1);
      self.yaw -= e.movementX * s;
      self.pitch -= e.movementY * s * (LO.settings.invertY ? -1 : 1);
      self.pitch = Math.max(-1.45, Math.min(1.45, self.pitch));
    };
    const onMouseDown = e => {
      if (!self.enabled || document.pointerLockElement == null) return;
      if (self.downed || self.alive === false) return;
      if (e.button === 2 && !self.mapOpen) self.cameraUp = true;
      if (e.button === 0) {
        if (self.mapOpen) { self.toggleMap(false); return; }
        if (self.cameraUp) self.takePhoto();
        else if (self.equippedItem) self.useEquippedItem();
        else if (self.nvgOn) self.triggerNvgFlash();
        else self.hint && self.hint('Raise your camera first — hold RIGHT MOUSE or press Q' + (LO.isTouch ? ' (tap CAMERA)' : ''));
      }
    };
    const onMouseUp = e => { if (e.button === 2) self.cameraUp = false; };
    const onWheel = e => {
      if (!self.enabled || document.pointerLockElement == null) return;
      if (self.downed || self.alive === false || self.mapOpen || self.hidden || self.cameraUp) return;
      if (!e.deltaY) return;
      self.cycleEquippedItem(e.deltaY > 0 ? 1 : -1);
    };
    const onContextMenu = e => e.preventDefault();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    document.addEventListener('contextmenu', onContextMenu);
    this._boundHandlers = { onKeyDown, onKeyUp, onMouseMove, onMouseDown, onMouseUp, onWheel, onContextMenu };
  };

  Player.prototype.dispose = function () {
    const h = this._boundHandlers;
    if (h) {
      window.removeEventListener('keydown', h.onKeyDown);
      window.removeEventListener('keyup', h.onKeyUp);
      document.removeEventListener('mousemove', h.onMouseMove);
      document.removeEventListener('mousedown', h.onMouseDown);
      document.removeEventListener('mouseup', h.onMouseUp);
      if (h.onWheel) window.removeEventListener('wheel', h.onWheel);
      document.removeEventListener('contextmenu', h.onContextMenu);
      this._boundHandlers = null;
    }
    if (this.flash && this.flash.shadow && this.flash.shadow.map) {
      this.flash.shadow.map.dispose();
      this.flash.shadow.map = null;
    }
    if (this.projectiles) {
      for (let i = 0; i < this.projectiles.length; i++) {
        const m = this.projectiles[i] && this.projectiles[i].mesh;
        if (m && m.parent) m.parent.remove(m);
      }
      this.projectiles.length = 0;
    }
    if (this.activeFlares) {
      for (let i = 0; i < this.activeFlares.length; i++) {
        const f = this.activeFlares[i];
        if (f && f.mesh && f.mesh.parent) f.mesh.parent.remove(f.mesh);
      }
      this.activeFlares.length = 0;
    }
    if (this._flareWarmupMesh && this._flareWarmupMesh.parent) {
      this._flareWarmupMesh.parent.remove(this._flareWarmupMesh);
    }
    this._flareWarmupMesh = null;
    if (this.flareLightPool && this.scene) {
      for (let i = 0; i < this.flareLightPool.length; i++) {
        const fl = this.flareLightPool[i];
        if (fl && fl.parent === this.scene) this.scene.remove(fl);
      }
      this.flareLightPool.length = 0;
    }
    if (this.camera) {
      if (this.flash && this.flash.parent === this.camera) this.camera.remove(this.flash);
      if (this.flashTarget && this.flashTarget.parent === this.camera) this.camera.remove(this.flashTarget);
      if (this.burst && this.burst.parent === this.camera) this.camera.remove(this.burst);
      if (this.handLight && this.handLight.parent === this.camera) this.camera.remove(this.handLight);
      if (this.handRoot && this.handRoot.parent === this.camera) this.camera.remove(this.handRoot);
      if (this.camera.parent) this.camera.parent.remove(this.camera);
    }
    this.handLight = null;
    this.handRoot = null;
    this.world = null;
    this.scene = null;
  };

  // inside a hiding spot the flashlight is a last resort against the Tenant:
  // one blinding burst drives it off, draining 90% battery (95% in v2.1-v2.3)
  Player.prototype.blindTenant = function () {
    const V = LO.ver ? LO.ver() : { tenant: true, tenantBlind: true, tenantCost: 90 };
    if (!V.tenant || !V.tenantBlind) {
      LO.audio.click(false);
      this.hint && this.hint('Cannot use flashlight while hiding.');
      return;
    }
    const cost = V.tenantCost || 90;
    const infBat = LO.admin && LO.admin.infBattery;
    if (!infBat && this.battery < cost) {
      LO.audio.click(false);
      this.hint && this.hint(`Not enough battery (needs ${cost}%).`);
      return;
    }
    if (!infBat) this.battery -= cost;
    this.hideTime = 0;
    this.tenantTick = 0;
    this.burst.intensity = 18;
    this.onTenantBlinded && this.onTenantBlinded();
  };
  Player.prototype.toggleFlash = function () {
    if (this.hidden) { this.blindTenant(); return; }
    if (!this.flashOn && this.battery <= 0) {
      LO.audio.click(false);
      this.hint && this.hint('The flashlight is dead. Find batteries.');
      this.onFlashDeadClick && this.onFlashDeadClick();
      return;
    }
    this.flashOn = !this.flashOn;
    if (this.flashOn && this.nvgOn) {
      this.nvgOn = false;
      LO.audio.nvgToggle && LO.audio.nvgToggle(false);
    }
    LO.audio.click(this.flashOn);
    this.onFlashToggle && this.onFlashToggle(this.flashOn);
  };

  Player.prototype.toggleNvg = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if (!this.hasNvg) {
      const unlocked = LO.Settings && LO.Settings.isNvgUnlocked && LO.Settings.isNvgUnlocked();
      this.hint && this.hint(unlocked
        ? 'Pick up the Night Vision Goggles from the crate by the green flare near the car.'
        : 'Night Vision Goggles unlock after beating v2.9.2 or newer.', 3600);
      LO.audio.click && LO.audio.click(false);
      return false;
    }
    if (this.hidden || this.mapOpen) return false;
    if (!this.nvgOn && this.battery <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.hint && this.hint('Battery is dead — load a spare battery to power NVG.');
      return false;
    }
    if (this.cameraUp) this.cameraUp = false;
    this.nvgOn = !this.nvgOn;
    if (this.nvgOn && this.flashOn) {
      this.flashOn = false;
      LO.audio.click && LO.audio.click(false);
    }
    LO.audio.nvgToggle && LO.audio.nvgToggle(this.nvgOn);
    this.onNvgToggle && this.onNvgToggle(this.nvgOn);
    return this.nvgOn;
  };

  Player.prototype.triggerNvgFlash = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if (!this.hasNvg || !this.nvgOn || this.hidden || this.mapOpen) return false;
    if ((this.nvgFlashCd || 0) > 0) {
      this.hint && this.hint(`NVG FLASH recharging (${this.nvgFlashCd.toFixed(1)}s).`, 1800);
      LO.audio.click && LO.audio.click(false);
      return false;
    }
    this.nvgFlashCd = 10.0;
    this.nvgFlashPulse = 1.0;
    if (this.burst) this.burst.intensity = 22;
    LO.audio.nvgFlash && LO.audio.nvgFlash();
    this.addNoise(14, 'nvg_flash');
    this.onNvgFlash && this.onNvgFlash();
    return true;
  };

  Player.prototype.triggerTracker = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if (!this.hasTracker) {
      this.hint && this.hint('Motion Tracker is locked. Check Progress menu for unlock criteria.', 2800);
      LO.audio.click && LO.audio.click(false);
      return false;
    }
    if ((this.trackerCd || 0) > 0) {
      this.hint && this.hint(`Motion Tracker recharging (${this.trackerCd.toFixed(1)}s).`, 1600);
      LO.audio.click && LO.audio.click(false);
      return false;
    }
    this.trackerPulseT = 3.5;
    this.trackerCd = 12.0;
    LO.audio.trackerPing && LO.audio.trackerPing();
    this.addNoise(4, 'tracker');
    this.onTrackerPing && this.onTrackerPing();
    return true;
  };

  Player.prototype.useAdrenalineShot = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if ((this.adrenalineShots || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.hint && this.hint('No Adrenaline Shot carried.', 1800);
      return false;
    }
    this.adrenalineShots--;
    if (this.adrenalineShots <= 0 && this.equippedItem === 'adrenaline') this.equippedItem = null;
    this.runItemsUsed = (this.runItemsUsed || 0) + 1;
    // Bypass long cooldown so emergency syringe always fires
    this.adrenalineCooldown = 0;
    this.triggerAdrenaline(12.0);
    this.exhausted = false;
    this.windedTimer = 0;
    this.trapSlowTimer = 0;
    this.rootPinTimer = 0;
    this.stamina = this.maxStamina || 100;
    _acAllowHp(32);
    if (typeof this.health === 'number') this.health = Math.min(100, this.health + 30);
    LO.audio.adrenalineInject && LO.audio.adrenalineInject();
    this.hint && this.hint('Adrenaline Shot injected — 12s surge, +30 HP & traps cleared!', 2800);
    this.onAdrenalineUsed && this.onAdrenalineUsed();
    return true;
  };

  Player.prototype.nearestNvgCrate = function () {
    if (!this.world || !this.world.nvgCrate || this.hasNvg) return null;
    const c = this.world.nvgCrate;
    if (!c.group || !c.group.visible || c.taken) return null;
    const d = Math.hypot(this.pos.x - c.x, this.pos.z - c.z);
    if (d > 3.2 || Math.abs((this.pos.y || 0) - (c.y || 0)) > 2.2) return null;
    return c;
  };

  // ------------------------------------------------------------
  Player.prototype.update = function (dt, time) {
    const W = this.world, k = this.keys;
    const maxStam = this.maxStamina || 100;
    this.photoCooldown = Math.max(0, this.photoCooldown - dt);
    this.ladderCooldown = Math.max(0, (this.ladderCooldown || 0) - dt);
    this.ziplineCooldown = Math.max(0, (this.ziplineCooldown || 0) - dt);
    this.reviveGrace = Math.max(0, (this.reviveGrace || 0) - dt);
    this.adrenaline = Math.max(0, (this.adrenaline || 0) - dt);
    if (this.adrenaline <= 0) this.evacAdrenaline = false;
    this.adrenalineCooldown = Math.max(0, (this.adrenalineCooldown || 0) - dt);
    this.windedTimer = Math.max(0, (this.windedTimer || 0) - dt);
    this.trapSlowTimer = Math.max(0, (this.trapSlowTimer || 0) - dt);
    this.rootPinTimer = Math.max(0, (this.rootPinTimer || 0) - dt);
    this.crowStaticTimer = Math.max(0, (this.crowStaticTimer || 0) - dt);
    this.nvgFlashCd = Math.max(0, (this.nvgFlashCd || 0) - dt);
    this.nvgFlashPulse = Math.max(0, (this.nvgFlashPulse || 0) - dt * 3.8);
    this.trackerCd = Math.max(0, (this.trackerCd || 0) - dt);
    this.trackerPulseT = Math.max(0, (this.trackerPulseT || 0) - dt);
    this._aegisRegenDelay = Math.max(0, (this._aegisRegenDelay || 0) - dt);
    if (this._gearAegisCore && !this.downed && this.health > 0 && this.health < 100 && this._aegisRegenDelay <= 0) {
      this.health = Math.min(100, this.health + 6.0 * dt);
    }
    if (this.downed) {
      this.flashOn = false;
      this.nvgOn = false;
      this.cameraUp = false;
      this.mapOpen = false;
      this.silentTime = 0;
      this.silentTick = 0;
      this.exposure = 0;
      this.reviveProgress = 0;
      this.reviveTargetId = null;
      this.reviveTargetName = '';
      this.bleedout = Math.max(0, (this.bleedout || 0) - dt);
      if (this.bleedout <= 0) {
        const dc = this.downedCause || 'siren';
        this.downed = false;
        this.alive = false;
        if (this.onBleedout) this.onBleedout(dc);
        else if (this.onDeath) this.onDeath(dc);
        return;
      }
    }
    if ((this.adminSpeedTimer || 0) > 0) {
      this.adminSpeedTimer = Math.max(0, this.adminSpeedTimer - dt);
      if (this.adminSpeedTimer <= 0) this.adminSpeedMult = 1;
    }
    this.adminInvertTimer = Math.max(0, (this.adminInvertTimer || 0) - dt);
    if ((this.adminNoiseTimer || 0) > 0) {
      this.adminNoiseTimer = Math.max(0, this.adminNoiseTimer - dt);
    }
    const windedMult = this.windedTimer > 2.0 ? 0 : (this.windedTimer > 0 ? 0.5 : 1);
    if (this.dizzy > 0) {
      this.dizzy = Math.max(0, this.dizzy - dt * 0.22);
      this.dizzyT = (this.dizzyT || 0) + dt;
    }
    this.spike *= Math.exp(-dt * 3.2);
    if ((this.adminNoiseTimer || 0) > 0) this.spike = Math.max(this.spike || 0, 85);
    else if (this.spike < 0.5) this.spike = 0;

    let moving = false, sprinting = false;
    const indoor = W.isIndoor(this.pos);
    this.indoor = indoor;
    const inForest = !!(W.isForest && W.isForest(this.pos) && !indoor && this.pos.y < 0.8);
    this.inForest = inForest;

    // mid-way into or out of a hiding spot: no control until the door shuts
    if (this.hideAnim) {
      this.vel.set(0, 0, 0);
      this.updateHideAnim(dt);
      this.noiseRadius = this.spike + (this.flashOn ? NOISE.flashlight : 0);
      // the light stays on until you're fully inside (it goes off as the door shuts)
      this.flash.intensity = this.flashOn ? (LO.settings.lighting === 'simple' ? 3 : 8) * Math.min(1, 0.4 + this.battery / 40) : 0;
      LO.audio.setFlashlightBuzz(this.flashOn);
      if (this.windedTimer > 0) {
        this.panting = Math.max(this.panting, this.windedTimer > 2.0 ? 1.0 : 0.7);
      }
      const VpH = LO.ver ? LO.ver() : { panting: true };
      LO.audio.setBreathing && LO.audio.setBreathing((VpH.panting && this.enabled && this.alive && !this.calm) ? this.panting : 0);
      this.zoom = 0;
      return;
    }
    this.hideView = !!this.hidden;

    if (this.hidden) {
      if (this.adrenalineArmed) this.startWinded();
      // locked in place, can only look around a bit
      const sp = this.hidden;
      this.pos.set(sp.pos.x, sp.baseY || 0, sp.pos.z);
      this.vel.set(0, 0, 0);
      this.fallPeakY = sp.baseY || 0;
      this.fallAir = 0;
      this.fallImpact = 0;
      let d = this.yaw - (sp.yaw + Math.PI);
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      d = Math.max(-0.9, Math.min(0.9, d));
      this.yaw = sp.yaw + Math.PI + d;
      this.pitch = Math.max(-0.5, Math.min(0.4, this.pitch));
      this.flashOn = false;
      this.cameraUp = false;
      if (hasInfStamina()) {
        this.stamina = maxStam;
        this.exhausted = false;
        this.windedTimer = 0;
        this.panting = 0;
      } else {
        this.stamina = Math.min(maxStam, this.stamina + 18 * windedMult * dt);
        if (this.windedTimer > 0) {
          this.exhausted = true;
          this.panting = Math.max(this.panting, this.windedTimer > 2.0 ? 1.0 : 0.7);
        } else {
          if (this.exhausted && this.stamina > 35) this.exhausted = false;
          this.panting = Math.max(0, this.panting - dt * 0.5);
        }
      }
      // THE TENANT: something already lives in every hiding spot (v1.4+).
      // Stay too long and it throws you out.
      const Vh = LO.ver ? LO.ver() : { tenant: true };
      const adm = LO.admin || {};
      if (!Vh.tenant || adm.noTenant) {
        this.hideTime = 0;
        this.tenantTick = 0;
      } else {
        if (!this.calm) this.hideTime += dt;
        // after ~10s of hiding it starts hurting you every second, harder the closer it gets
        const eyeK = (this.hideTime - TENANT_HURT) / (TENANT_LIMIT - TENANT_HURT);
        if (eyeK >= 0 && !this.calm) {
          this.tenantTick = (this.tenantTick || 0) - dt;
          if (this.tenantTick <= 0) {
            this.tenantTick = 1;
            this.damage(Math.round(2 + eyeK * 6), 'tenant');
          }
        } else this.tenantTick = 0;   // first hit lands the moment it starts
        if (this.hideTime >= TENANT_LIMIT) { this.damage(9999, 'tenant'); }   // it reached you
      }
    } else if (this.onLadder) {
      this.hideTime = Math.max(0, this.hideTime - dt * 0.5);
      const lad = this.onLadder;
      let climbDir = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      const tm = this.touchMove || this.gamepadMove;
      if (tm && Math.abs(tm.y) > 0.25) climbDir = -Math.sign(tm.y);
      const adm = LO.admin || {};
      if (this.adminFrozen) climbDir = 0;
      const sprintClimb = (k.ShiftLeft || k.ShiftRight) && this.stamina > 5;
      const pSpeedMult = (this.adminSpeedMult !== undefined && isFinite(this.adminSpeedMult)) ? this.adminSpeedMult : 1;
      const climbSpeed = (sprintClimb ? 6.0 : 4.2) * (adm.speedMult || 1) * pSpeedMult;
      this.cameraUp = false;
      this.crouch += (0 - this.crouch) * Math.min(1, dt * 10);
      this.pos.x = lad.climbX !== undefined ? lad.climbX : lad.x;
      this.pos.z = lad.climbZ !== undefined ? lad.climbZ : lad.z;
      this.pos.y += climbDir * climbSpeed * dt;
      this.vel.set(0, climbDir * climbSpeed, 0);
      this.onGround = false;
      this.fallPeakY = this.pos.y;
      this.fallAir = 0;
      this.fallImpact = 0;
      this.ladderStepDist = (this.ladderStepDist || 0) + Math.abs(climbDir * climbSpeed * dt);
      if (this.ladderStepDist >= 0.46) {
        this.ladderStepDist -= 0.46;
        LO.audio.ladderStep && LO.audio.ladderStep();
        this.spike = Math.max(this.spike, 6.5);
      }
      if (!hasInfStamina()) {
        this.stamina = Math.min(maxStam, this.stamina + (climbDir === 0 ? 14 : 6) * dt);
      } else {
        this.stamina = maxStam;
      }
      this.moving = climbDir !== 0;
      this.sprinting = false;
      this.bob = climbDir !== 0 ? Math.sin(this.pos.y * 5.2) * 0.35 : 0;
      if (this.pos.y >= lad.topY) {
        this.dismountLadder('top');
      } else if (this.pos.y <= lad.bottomY && climbDir < 0) {
        this.dismountLadder('bottom');
      } else if (k.Space && this.pos.y < lad.bottomY + 1.8) {
        k.Space = false;
        this.dismountLadder('bottom');
      }
    } else if (this.onZipline) {
      this.hideTime = Math.max(0, this.hideTime - dt * 0.5);
      const zl = this.onZipline;
      const zip = zl.zip;
      const adm = LO.admin || {};
      zl.t = Math.min(1, zl.t + dt / Math.max(0.5, zl.dur || 2.9));
      const u = Math.min(1, zl.t * (0.65 + 0.35 * zl.t));
      this.pos.lerpVectors(zip.startPos, zip.endPos, u);
      if (zip.setTrolleyFrac) zip.setTrolleyFrac(u);
      this.vel.set(0, 0, 0);
      this.cameraUp = false;
      this.crouch = 0;
      this.onGround = false;
      this.fallPeakY = this.pos.y;
      this.fallAir = 0;
      this.fallImpact = 0;
      this.spike = 0;
      this.moving = false;
      this.sprinting = false;
      this.bob = Math.sin((time || 0) * 16) * 0.08;
      if (!hasInfStamina()) this.stamina = Math.min(maxStam, this.stamina + 14 * dt);
      else this.stamina = maxStam;
      if (zl.t >= 1) {
        this.dismountZipline();
      }
    } else {
      this.hideTime = Math.max(0, this.hideTime - dt * 0.5);
      // ---------- movement ----------
      const kCrouch = kb('crouch') || 'KeyC';
      const kFwd = kb('moveForward') || 'KeyW';
      const kBack = kb('moveBack') || 'KeyS';
      const kLeft = kb('moveLeft') || 'KeyA';
      const kRight = kb('moveRight') || 'KeyD';
      const kSprint = kb('sprint') || 'ShiftLeft';
      const crouchKeyHeld = !!(k[kCrouch] || k.ControlLeft || k.ControlRight);
      const wantCrouch = !this.downed && (LO.settings.crouchMode === 'toggle' ? !!(this.crouchToggled || k.ControlLeft || k.ControlRight) : crouchKeyHeld);
      this.crouch += ((wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);
      let fwd = (k[kFwd] || k.ArrowUp ? 1 : 0) - (k[kBack] || k.ArrowDown ? 1 : 0);
      let str = (k[kRight] || k.ArrowRight ? 1 : 0) - (k[kLeft] || k.ArrowLeft ? 1 : 0);
      // analog touch / gamepad joystick
      const tm = this.touchMove || this.gamepadMove;
      let analog = 1;
      if (tm) {
        const tLen = Math.hypot(tm.x, tm.y);
        if (tLen > 0.15) { fwd = -tm.y; str = tm.x; analog = Math.min(1, tLen); }
      }
      moving = fwd !== 0 || str !== 0;
      if (!moving && this.sprintToggled && LO.settings.sprintMode === 'toggle') {
        // Keep toggle armed briefly only if moving forward
      }
      const sprintHeld = LO.settings.sprintMode === 'toggle'
        ? !!(this.sprintToggled || k.ShiftRight)
        : !!(k[kSprint] || k.ShiftLeft || k.ShiftRight);
      const wantSprint = !this.downed && sprintHeld && moving && fwd > 0.3 && !wantCrouch && !this.cameraUp;
      if (this.adrenaline > 0) this.exhausted = false;
      if (this.windedTimer > 0) this.exhausted = true;
      else if (this.exhausted && this.stamina > 35) this.exhausted = false;
      sprinting = wantSprint && !this.exhausted && this.stamina > 0;
      if (this.adrenalineArmed) {
        if (sprinting && this.adrenaline > 0) this.adrenalineSprintTime += dt;
        if (this.adrenaline <= 0 || (this.adrenalineSprintTime > 0.25 && !sprinting)) {
          this.startWinded();
          sprinting = false;
        }
      }
      const adm = LO.admin || {};
      if (this.adminInvertTimer > 0) {
        fwd = -fwd;
        str = -str;
      }
      if (this.adminFrozen) {
        moving = false;
        sprinting = false;
        fwd = 0;
        str = 0;
      }
      const pSpeedMult = (this.adminSpeedMult !== undefined && isFinite(this.adminSpeedMult)) ? this.adminSpeedMult : 1;
      const turboMult = ((LO.activeRunMods && LO.activeRunMods.turboMode) ? 1.35 : 1) * (this._gearAegisCore ? 1.40 : 1);
      const speedMult = (adm.speedMult || 1) * pSpeedMult * turboMult;
      const sprintSpeed = this.adrenaline > 0 ? 13.8 : (this.evacSpeedBoost ? 9.8 : 6.9);
      let speed = this.downed
        ? (1.18 * Math.max(0.5, analog) * speedMult)
        : ((wantCrouch ? 1.6 : sprinting ? sprintSpeed : 3.3) * (sprinting ? 1 : Math.max(0.5, analog)) * speedMult);
      if (!this.downed) {
        if (this.cameraUp) speed *= 0.6;
        if (this.trapSlowTimer > 0) speed *= 0.28;
        if (this.rootPinTimer > 0) speed *= 0.08;
      }
      const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
      let mx = -sinY * fwd + cosY * str, mz = -cosY * fwd - sinY * str;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml; mz /= ml;

      if (adm.noclip && !this.adminFrozen) {
        const flySpeed = Math.max(8, speed * 2.2);
        const up = (k.Space ? 1 : 0) - (wantCrouch ? 1 : 0);
        this.vel.set(mx * flySpeed * (moving ? 1 : 0), up * flySpeed * 0.75, mz * flySpeed * (moving ? 1 : 0));
        this.pos.addScaledVector(this.vel, dt);
        if (!this.inBasement && this.pos.y < 0.1) this.pos.y = 0.1;
        this.onGround = (!this.inBasement && this.pos.y <= 0.11);
        this.fallPeakY = this.pos.y;
        this.fallAir = 0;
        this.fallImpact = 0;
      } else {
        const accel = this.onGround ? 12 : 3;
        if (this.adminFrozen) {
          this.vel.x = 0;
          this.vel.z = 0;
        } else {
          this.vel.x += (mx * speed * (moving ? 1 : 0) - this.vel.x) * Math.min(1, accel * dt);
          this.vel.z += (mz * speed * (moving ? 1 : 0) - this.vel.z) * Math.min(1, accel * dt);
        }

        // Root-Snare struggle vs normal jump
        const kJump = kb('jump') || 'Space';
        const jumpDown = !!(k[kJump] || k.Space);
        if (this.rootPinTimer > 0 && !this.adminFrozen) {
          if (jumpDown) {
            k[kJump] = false; k.Space = false;
            this.rootPinTimer = Math.max(0, this.rootPinTimer - 0.65);
            this.shake = Math.max(this.shake, 0.16);
            this.spike = Math.max(this.spike, 4.5);
            LO.audio.rootSnareFree && LO.audio.rootSnareFree();
          }
        } else if (!this.adminFrozen && !this.downed && jumpDown && this.onGround && (hasInfStamina() || this.stamina > 12) && !wantCrouch) {
          const lowG = !!(LO.activeRunMods && LO.activeRunMods.lowGravity);
          this.vel.y = (adm.superJump ? 8.8 : 4.6) * (lowG ? 1.32 : 1); this.onGround = false;
          this.fallPeakY = this.pos.y;
          if (!hasInfStamina()) this.stamina -= 12;
          this.spike = Math.max(this.spike, NOISE.jump);
          this.onDiscreteNoise && this.onDiscreteNoise(this.pos, NOISE.jump, 'jump');
          LO.audio.jumpGrunt();
          k[kJump] = false; k.Space = false;
        }
        const prevY = this.pos.y, wasOnGround = this.onGround;
        if (wasOnGround) this.fallPeakY = prevY;
        else this.fallPeakY = Math.max(this.fallPeakY !== undefined ? this.fallPeakY : prevY, prevY);
        this.vel.y -= (13 * ((LO.activeRunMods && LO.activeRunMods.lowGravity) ? 0.48 : 1)) * dt;
        this.pos.addScaledVector(this.vel, dt);
        this.fallPeakY = Math.max(this.fallPeakY, this.pos.y);
        const floorY = W.floorHeightAt ? W.floorHeightAt(this.pos.x, this.pos.z, prevY) : 0;
        const stepDown = wasOnGround && this.vel.y <= 0.01 && (this.pos.y - floorY) <= 0.45 && this.pos.y >= floorY;
        if (this.pos.y <= floorY || stepDown) {
          if (!wasOnGround && this.pos.y <= floorY) {
            const drop = Math.max(0, this.fallPeakY - floorY);
            const Vfd = LO.ver ? LO.ver() : { fallDamage: true };
            const safeHeight = 2.5;
            const damagePerMeter = 15;
            const dmg = (!adm.noFallDamage && Vfd.fallDamage && drop > safeHeight && this.vel.y < -7.5)
              ? Math.max(0, Math.round((drop - safeHeight) * damagePerMeter))
              : 0;
            const hard = dmg > 0 || this.vel.y < -4;
            LO.audio.land(hard);
            const landRad = dmg > 0 ? Math.min(48, NOISE.land + 10) : NOISE.land * (hard ? 1 : 0.6);
            this.spike = Math.max(this.spike, landRad);
            if (hard || dmg > 0) this.onDiscreteNoise && this.onDiscreteNoise(this.pos, landRad, 'land');
            this.shake = Math.max(this.shake, dmg > 0 ? Math.min(0.95, 0.32 + dmg * 0.008) : 0.15);
            if (dmg > 0) {
              this.fallImpact = Math.min(1, 0.45 + dmg / 80);
              this.triggerDizzy(Math.min(1.0, dmg / 85));
              this.damage(dmg, 'fall');
            }
          }
          this.pos.y = floorY; this.vel.y = 0; this.onGround = true;
          this.fallPeakY = floorY;
          this.fallAir = 0;
        } else {
          this.onGround = false;
          const curDrop = Math.max(0, this.fallPeakY - this.pos.y);
          const Vfa = LO.ver ? LO.ver() : { fallDamage: true };
          if (Vfa.fallDamage && this.vel.y < -5.8 && curDrop > 1.35) {
            const targetAir = Math.min(1, Math.max(0, (curDrop - 1.35) / 3.8) * Math.min(1, (-this.vel.y - 5.5) / 5.5));
            this.fallAir += (targetAir - (this.fallAir || 0)) * Math.min(1, dt * 10);
          } else {
            this.fallAir = Math.max(0, (this.fallAir || 0) - dt * 8);
          }
        }
        this.collide();
      }
      // Seamlessly detect walking down into / back up out of Sub-Level B1 on the real stairs
      if (!adm.noclip) {
        const sbAuto = this.world && this.world.secretBasement;
        const nowInBmt = !!(sbAuto && this.pos.y < -0.05 && sbAuto.containsXZ && sbAuto.containsXZ(this.pos.x, this.pos.z));
        if (nowInBmt !== !!this.inBasement) {
          this.inBasement = nowInBmt;
          this.onBasementStateChange && this.onBasementStateChange(nowInBmt);
        }
      }

      // stamina
      const hasInfStam = hasInfStamina();
      if (hasInfStam) {
        this.stamina = maxStam;
        this.exhausted = false;
        this.windedTimer = 0;
        this.panting = 0;
      } else if (sprinting) {
        if (this.evacAdrenaline && this.adrenaline > 0) {
          this.stamina = maxStam;
        } else {
          const Vst = LO.ver ? LO.ver() : { staminaBuff: true };
          const diffS = activeDiff();
          const dStam = (this.houndChasing && typeof diffS.houndStaminaDrain === 'number')
            ? diffS.houndStaminaDrain
            : (diffS.staminaDrain || 1);
          const baseDrain = (Vst.staminaBuff ? (this.evacSpeedBoost ? 8.0 : 10.5) : 21) * dStam;
          this.stamina -= (this.adrenaline > 0 ? 4.5 : baseDrain) * dt;
          if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; this.panting = 1; }
        }
      } else {
        this.stamina = Math.min(maxStam, this.stamina + (moving ? 9 : 15) * windedMult * dt);
      }
      if (!hasInfStam) {
        if (this.windedTimer > 0) this.panting = Math.max(this.panting, this.windedTimer > 2.0 ? 1.0 : 0.7);
        if (sprinting && this.stamina < 40) this.panting = Math.max(this.panting, 0.6);
        if (!sprinting && this.windedTimer <= 0) this.panting = Math.max(0, this.panting - dt * (this.crouch > 0.5 ? 0.25 : 0.12));
      }
      const VpB = LO.ver ? LO.ver() : { panting: true };
      LO.audio.setBreathing && LO.audio.setBreathing((VpB.panting && this.enabled && this.alive && !this.calm) ? this.panting : 0);

      // footsteps
      const hspeed = Math.hypot(this.vel.x, this.vel.z);
      if (this.onGround && hspeed > 0.5) {
        this.stepPhase += dt * hspeed * (sprinting ? 0.42 : 0.55);
        if (Math.floor(this.stepPhase) !== this.lastStep) {
          this.lastStep = Math.floor(this.stepPhase);
          LO.audio.footstep(sprinting ? 'run' : this.crouch > 0.5 ? 'crouch' : 'walk', indoor, inForest);
        }
      }
      this.bob = this.onGround ? Math.sin(this.stepPhase * Math.PI) * Math.min(1, hspeed / 4) : 0;
      this.moving = hspeed > 0.5;
      this.sprinting = sprinting && hspeed > 3;

      if (this.posHistory) {
        const lastH = this.posHistory[this.posHistory.length - 1];
        if (!lastH || ((this.pos.x - lastH.x) * (this.pos.x - lastH.x) + (this.pos.z - lastH.z) * (this.pos.z - lastH.z)) >= 0.81) {
          this.posHistory.push({ x: this.pos.x, z: this.pos.z, t: time || 0 });
          if (this.posHistory.length > 44) this.posHistory.shift();
        }
      }
    }

    // ---------- battery ----------
    const admB = LO.admin || {};
    const dBat = activeDiff().batteryDrain || 1;
    const hbOn = !!this._gearHighBeam;
    if (this.nvgOn && (this.hidden || this.mapOpen || this.cameraUp || !this.hasNvg)) {
      this.nvgOn = false;
    }
    if (hasInfBattery()) {
      this.battery = 100;
    } else if (this.flashOn) {
      this.battery = Math.max(0, this.battery - (dt * 100 / 360) * dBat * (hbOn ? 0.72 : 1));
      if (this.battery <= 0) { this.runBatteryDepleted = true; this.flashOn = false; LO.audio.click(false); this.hint && this.hint('The flashlight died.'); }
    } else if (this.nvgOn) {
      this.battery = Math.max(0, this.battery - (dt * 100 / 260) * dBat);
      if (this.battery <= 0) { this.runBatteryDepleted = true; this.nvgOn = false; LO.audio.nvgToggle && LO.audio.nvgToggle(false); this.hint && this.hint('Night vision battery depleted.'); }
    }
    let flick = 0;
    if (this.flashOn && this.battery < 15 && Math.random() < 0.08) flick = 1;
    // the Sneaky One makes the light stutter while it's behind you
    if (this.flickerForce && Math.random() < 0.35) flick = 1;
    const wantDist = admB.flashBoost ? 115 : (hbOn ? 70 : 48);
    const wantAngle = admB.flashBoost ? 0.72 : 0.5;
    this.flash.distance = wantDist;
    this.flash.angle = wantAngle;
    if (this.flash.castShadow && this.flash.shadow && this.flash.shadow.camera) {
      const sc = this.flash.shadow.camera;
      const wantFov = Math.round(wantAngle * 2 * (180 / Math.PI) + 4);
      if (sc.far !== wantDist || sc.fov !== wantFov) {
        sc.far = wantDist;
        sc.fov = wantFov;
        sc.updateProjectionMatrix();
      }
    }
    this.flash.intensity = this.flashOn ? (flick ? (this.flickerForce ? 0.02 : 0.3) : 1) * (LO.settings.lighting === 'simple' ? 3 : 8) * (admB.flashBoost ? 2.4 : (hbOn ? 1.35 : 1)) * Math.min(1, 0.4 + this.battery / 40) : 0;
    LO.audio.setFlashlightBuzz(this.flashOn, this.battery < 15 ? 1 : 0);

    // ---------- noise ----------
    // every source STACKS: walking with the light on is louder than either alone
    const Vn = LO.ver ? LO.ver() : { forestRing: true };
    const bootsMult = this._gearSilentBoots ? 0.55 : 1;
    let n = 0;
    if (this.downed) {
      n = moving ? 2 : 0;
    } else {
      if (this.flashOn) n += NOISE.flashlight;
      if (this.nvgOn) n += NOISE.nvg;
      const ghostSteps = !!(LO.activeRunMods && LO.activeRunMods.ghostSteps);
      if (this.moving && !this.hidden && !ghostSteps) {
        n += (this.sprinting ? NOISE.sprint : this.crouch > 0.5 ? NOISE.crouch : NOISE.walk) * bootsMult;
        if (Vn.forestRing && inForest) n += (this.sprinting ? 8 : this.crouch > 0.5 ? 2.5 : 5) * bootsMult;
      }
      n += this.spike;
      if (indoor) n *= 0.6;
      if (this.hidden) n = this.spike > 0 ? this.spike * 0.5 : 0;
      if (this.onZipline) { n = 0; this.spike = 0; }
      if (admB.zeroNoise) n = 0;
    }
    this.noiseRadius = n;

    // ---------- THE SILENT ONE ----------
    // any sound at all resets it; total silence (including hiding) feeds it
    const Vs = LO.ver ? LO.ver() : { silent: true, silentDamage: SILENT_DAMAGE, rocks: true, exposure: true };
    const extLock = !!(LO.entityLockout);
    if (!Vs.silent || extLock || n > 0 || this.noSilent || this.onZipline || admB.noSilent || this.calm || this.downed) { this.silentTime = 0; this.silentTick = 0; }
    else if (!this.inBasement) {
      this.silentTime += dt;
      if (this.silentTime >= SILENT_ATTACK) {
        this.silentTick -= dt;
        if (this.silentTick <= 0) {
          this.silentTick = SILENT_TICK;
          this.damage(Vs.silentDamage || SILENT_DAMAGE, 'silent');
        }
      }
    }

    // ---------- pickups ----------
    const pickups = W.pickups;
    if (!this.downed && !this.hidden) {
      const caps = getItemCaps();
      for (let pi = 0; pi < pickups.length; pi++) {
        const p = pickups[pi];
        if (p.taken) continue;
        if (p.type === 'rock' && !Vs.rocks) continue;
        const pdx = p.pos.x - this.pos.x, pdz = p.pos.z - this.pos.z;
        if (pdx * pdx + pdz * pdz < 1.96 &&
            Math.abs((p.baseY !== undefined ? p.baseY : (p.pos.y || 0)) - (this.pos.y + 0.5)) < 1.9) {
          if (p.type === 'rock') {
            if (this.rocks >= caps.rocks) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`You can only carry ${caps.rocks} rocks.`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.rocks++;
            LO.audio.click(false);
            this.onPickup && this.onPickup(pi, 'rock');
            this.hint && this.hint(`Rock picked up (${this.rocks}/${caps.rocks}). ${LO.isTouch ? 'Tap THROW' : 'Press G'} to throw and distract it.`);
            continue;
          }
          if (p.type === 'bandage') {
            if (this.bandages >= caps.bandages) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Bandages full (${caps.bandages}/${caps.bandages}).`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.bandages++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'bandage');
            this.hint && this.hint(`Bandage picked up (${this.bandages}/${caps.bandages}). Press 2 to equip, then Click or press 2 to heal.`);
            continue;
          }
          if (p.type === 'flare') {
            if (this.flares >= caps.flares) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Noise Flares full (${caps.flares}/${caps.flares}).`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.flares++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'flare');
            this.hint && this.hint(`Noise Flare picked up (${this.flares}/${caps.flares}). Press 3 to equip, then Click or press 3 to throw.`);
            continue;
          }
          // battery pickup: store spare (up to cap) or auto-charge if spares are full
          if (this.batteries < caps.batteries) {
            p.taken = true; p.mesh.visible = false;
            this.batteries++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'battery');
            this.hint && this.hint(`Battery collected (${this.batteries}/${caps.batteries}). Press 1 to equip, then Click or press 1 to load.`);
          } else if (this.battery < 98) {
            p.taken = true; p.mesh.visible = false;
            _acAllowBat(47);
            this.battery = Math.min(100, this.battery + 45);
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'battery');
            this.hint && this.hint(`Spare Batteries full (${caps.batteries}/${caps.batteries}) — loaded +45% charge directly.`);
          } else {
            if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Batteries full (${caps.batteries}/${caps.batteries}).`); }
          }
        }
      }
    }

    // ---------- thrown rocks & burning flares ----------
    this.updateRocks(dt);
    this.updateFlares(dt, time);

    // ---------- teammate revive & interaction prompt ----------
    this._promptScanT = (this._promptScanT || 0) - dt;
    if (this.downed) {
      this.reviveProgress = 0;
      this.reviveTargetId = null;
      this.reviveTargetName = '';
      this.prompt = '';
      this._promptScanT = 0;
    } else if (this.hidden) {
      this.reviveProgress = 0; this.reviveTargetId = null; this.reviveTargetName = '';
      this.prompt = '<kbd>E</kbd>Leave hiding spot';
      this._promptScanT = 0;
    } else if (this.onZipline) {
      this.reviveProgress = 0; this.reviveTargetId = null; this.reviveTargetName = '';
      this.prompt = '';
      this._promptScanT = 0;
    } else if (this.onLadder) {
      this.reviveProgress = 0; this.reviveTargetId = null; this.reviveTargetName = '';
      const lad = this.onLadder;
      if (this.pos.y >= lad.topY - 1.2 || this.pos.y <= lad.bottomY + 1.2) this.prompt = '<kbd>W</kbd>/<kbd>S</kbd>Climb · <kbd>E</kbd>Step off';
      else this.prompt = '<kbd>W</kbd>/<kbd>S</kbd>Climb Ladder';
      this._promptScanT = 0;
    } else if (this.mapOpen) {
      this.reviveProgress = 0; this.reviveTargetId = null; this.reviveTargetName = '';
      this.prompt = '';
      this._promptScanT = 0;
    } else {
      const revTarget = this.nearestDownedTeammate ? this.nearestDownedTeammate() : null;
      const eHeld = !!(k.KeyE || this.touchHoldUse || this.gamepadHoldUse);
      if (revTarget) {
        this._promptScanT = 0;
        if (eHeld) {
          if (this.reviveTargetId !== revTarget.id) {
            this.reviveProgress = 0;
            this.reviveTargetId = revTarget.id;
          }
          this.reviveTargetName = revTarget.name || 'Teammate';
          this.reviveProgress = Math.min(1, (this.reviveProgress || 0) + dt / 2.6);
          const pct = Math.round(this.reviveProgress * 100);
          this.prompt = `REVIVING ${String(this.reviveTargetName).toUpperCase()}... ${pct}%`;
          if (this.reviveProgress >= 1) {
            this.reviveProgress = 0;
            this.reviveTargetId = null;
            this.reviveTargetName = '';
            this.onReviveTeammate && this.onReviveTeammate(revTarget);
          }
        } else {
          this.reviveProgress = 0;
          this.reviveTargetId = null;
          this.reviveTargetName = '';
          this.prompt = `Hold <kbd>E</kbd>Revive ${revTarget.name || 'Teammate'} (${Math.ceil(revTarget.bleedout || 0)}s)`;
        }
      } else {
        this.reviveProgress = 0;
        this.reviveTargetId = null;
        this.reviveTargetName = '';
        const movedOrTurned = Math.abs(this.pos.x - this._lastPX) + Math.abs(this.pos.z - this._lastPZ) + Math.abs(this.pos.y - this._lastPY) >= 0.14 ||
          Math.abs(this.yaw - this._lastPYaw) >= 0.08 ||
          this.hidden !== this._lastPHidden || this.mapOpen !== this._lastPMap ||
          this.onLadder !== this._lastPLad || this.onZipline !== this._lastPZip;
        if (this._promptScanT <= 0 || movedOrTurned) {
          this._promptScanT = 0.08;
          this._lastPX = this.pos.x; this._lastPY = this.pos.y; this._lastPZ = this.pos.z; this._lastPYaw = this.yaw;
          this._lastPHidden = this.hidden; this._lastPMap = this.mapOpen; this._lastPLad = this.onLadder; this._lastPZip = this.onZipline;
          this.prompt = '';
          const evCar = this.nearestEvacCar();
          const tc = this.nearestTowerConsole();
          const zip = this.nearestZipline();
          const pickZipFirst = !!(zip && (!tc || Math.hypot(zip.mountPos.x - this.pos.x, zip.mountPos.z - this.pos.z) < Math.hypot(tc.consolePos.x - this.pos.x, tc.consolePos.z - this.pos.z)));
          const gen = this.nearestGenerator();
          const sd = this.nearestSatelliteDish();
          const bKey = this.nearestBasementKey();
          const bDoor = this.nearestBasementDoor();
          const stab = this.nearestSignalStabilizer();
          const bNote = this.nearestBasementNote();
          const fc = this.nearestFuelCan();
          const nvgC = this.nearestNvgCrate();
          const sr = this.nearestSheriffRadio();
          const wm = this.nearestWallMap();
          const lad = this.nearestLadder();
          const sp = this.nearestHideSpot();
          if (evCar) this.prompt = '<kbd>E</kbd>Evacuate in Patrol Car';
          else if (pickZipFirst) this.prompt = this.getZiplinePrompt ? this.getZiplinePrompt(zip) : '<kbd>E</kbd>Ride Zipline Down (Silent)';
          else if (tc) this.prompt = this.getTowerPrompt ? this.getTowerPrompt() : '<kbd>E</kbd>Cell Tower Uplink';
          else if (zip) this.prompt = this.getZiplinePrompt ? this.getZiplinePrompt(zip) : '<kbd>E</kbd>Ride Zipline Down (Silent)';
          else if (gen) this.prompt = gen.active ? 'Generator Online (Powering Grid)' : (this.fuelCans > 0 ? `<kbd>E</kbd>Fuel & Start Generator (${this.fuelCans}/3 Cans)` : 'Generator Offline — Need Fuel Can');
          else if (stab) this.prompt = '<kbd>E</kbd>Take Signal Stabilizer';
          else if (bNote) this.prompt = `<kbd>E</kbd>Read ${bNote.label}`;
          else if (bKey) this.prompt = '<kbd>E</kbd>Take Basement Key (B1)';
          else if (bDoor) {
            if (bDoor.kind === 'exit') this.prompt = '<kbd>E</kbd>Return Upstairs';
            else if (bDoor.sb.locked) {
              this.prompt = this.hasBasementKey
                ? '<kbd>E</kbd>Unlock Sub-Level B1 Door'
                : 'LOCKED — Needs Basement Key (Sheriff\'s Station 2F)';
            } else {
              this.prompt = '<kbd>E</kbd>Enter Secret Basement (B1)';
            }
          }
          else if (sd) this.prompt = '<kbd>E</kbd>Pick Up Satellite Dish';
          else if (fc) this.prompt = this.fuelCans >= 3 ? 'Fuel Capacity Full (3/3 Cans)' : '<kbd>E</kbd>Take Fuel Can';
          else if (nvgC) this.prompt = '<kbd>E</kbd>Take Night Vision Goggles';
          else if (wm) this.prompt = '<kbd>E</kbd>Take Town Map';
          else if (lad) this.prompt = '<kbd>E</kbd>Climb Cell Tower Ladder';
          else if (sr) this.prompt = sr.interactCount > 0 ? `<kbd>E</kbd>Do Not Pick Up (${sr.interactCount}/3)` : '<kbd>E</kbd>Inspect Dispatch Radio';
          else if (sp) this.prompt = sp._occupiedBy ? 'Someone is hiding inside...' : (sp.lockedUntil > performance.now() / 1000 ? 'Something is moving inside...' : `<kbd>E</kbd>Hide in ${sp.type}`);
        }
      }
    }

    // ---------- camera zoom & viewfinder ----------
    this.zoom += ((this.cameraUp ? 1 : 0) - this.zoom) * Math.min(1, dt * 8);

    // ---------- THE EXPOSURE ----------
    // it lives in the lens: the longer the camera is up, the closer it gets
    if (!Vs.exposure || extLock || admB.noExposure || this.calm) this.exposure = 0;
    else if (!this.inBasement && this.zoom > 0.5) this.exposure += dt;
    else if (!this.inBasement) this.exposure = Math.max(0, this.exposure - dt * EXPO.DECAY);
    if (Vs.exposure && !extLock && !admB.noExposure && this.exposure >= EXPO.LUNGE) {
      this.exposure = 0;
      this.cameraUp = false;
      this.damage(EXPO.LUNGE_DMG, 'exposure');
      if (this.health > 0) this.onExposure && this.onExposure('lunge');
    }
    this.vfTimer -= dt;
    if (this.cameraUp && this.vfTimer <= 0) { this.vfTimer = 0.12; this.vfTarget = this.findEvidence(); }
    if (this.burst.intensity > 0) {
      this.burst.intensity *= Math.exp(-dt * 25);
      if (this.burst.intensity < 0.002) this.burst.intensity = 0;
    }

    this.applyCamera(dt, time);
  };

  Player.prototype.triggerDizzy = function (strength) {
    this.dizzy = Math.max(this.dizzy || 0, Math.min(1.4, strength || 1));
  };

  Player.prototype.triggerShockwave = function (strength, srcPos) {
    const str = Math.max(0, Math.min(1.65, Number(strength) || 0.85));
    if (str >= (this.shockwave || 0) * 0.85) this.shockwaveT = 0;
    this.shockwave = Math.max(this.shockwave || 0, str);
    if (srcPos && this.pos) {
      const dx = (srcPos.x || 0) - this.pos.x;
      const dz = (srcPos.z || 0) - this.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len, nz = dz / len;
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      // Camera-relative impulse: lateral kick (right = +1, left = -1) & forward/back push
      this.shockDirX = nx * cy - nz * sy;
      this.shockDirZ = -nx * sy - nz * cy;
    } else {
      this.shockDirX = (Math.random() - 0.5) * 0.7;
      this.shockDirZ = 0.85;
    }
  };

  Player.prototype.ejectFromHide = function () {
    const s = this.hidden || (this.hideAnim && this.hideAnim.spot);
    this.hidden = null;
    this.hideAnim = null;
    this.hideView = false;
    if (s) {
      this.pos.set(s.exit.x, s.baseY || 0, s.exit.z);
    } else {
      this.pos.y = 0;
    }
    this.onGround = true;
    this.fallPeakY = this.pos.y;
    this.fallAir = 0;
    this.fallImpact = 0;
  };

  Player.prototype.applyCamera = function (dt, time) {
    const cam = this.camera;
    const eye = this.downed ? 0.56 : (this.hidden ? (this.hidden.pos.y - (this.hidden.baseY || 0)) : (1.62 - this.crouch * 0.67));
    const bobAmt = LO.settings.headBob ? 1 : 0;
    this.shake = Math.max(0, this.shake - dt * 0.8);
    this.shockwave = Math.max(0, (this.shockwave || 0) - dt * 1.32);
    this.shockwaveT = (this.shockwaveT || 0) + dt;
    const perfProf = (LO.Settings && LO.Settings.getPerfProfile) ? LO.Settings.getPerfProfile() : null;
    const accFx = LO.settings.reducedFlashShake ? 0.25 : 1;
    const shScale = (perfProf ? perfProf.shakeScale : 1) * accFx;
    const swScale = (perfProf ? perfProf.shockwaveScale : 1) * accFx;
    const dzScale = (perfProf ? perfProf.dizzyScale : 1) * accFx;
    const sw = (this.shockwave || 0) * swScale;
    const swt = this.shockwaveT || 0;
    const sh = this.shake * shScale;
    const dz = Math.min(1, this.dizzy || 0) * dzScale;
    const dtz = this.dizzyT || 0;
    const Ve = LO.ver ? LO.ver() : { envShake: true };
    let envProx = 0;
    if (Ve.envShake && !this.hidden && this.world && this.world.noisyObjects) {
      const py = this.pos.y + 0.9;
      const list = this.world.noisyObjects;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (Math.abs(py - o.y) >= 3.2) continue;
        const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
        const d2 = dx * dx + dz * dz;
        const r = o.radius;
        if (d2 < r * r) {
          const d = Math.sqrt(d2);
          const p = Math.pow(1 - d / r, 1.35) * (o.strength || 1);
          if (p > envProx) envProx = p;
        }
      }
      if (envProx > 1) envProx = 1;
    }
    this.envProx = envProx;
    const targetEnvShake = (Ve.envShake && !this.hidden && this.moving)
      ? envProx * (this.sprinting ? 1.0 : this.crouch > 0.5 ? 0.25 : 0.65)
      : 0;
    this.envShake = (this.envShake || 0) + (targetEnvShake - (this.envShake || 0)) * Math.min(1, (dt || 0.016) * 8);
    const esh = this.envShake * shScale;
    const tt = time || 0;
    const ex = esh > 0.002 ? esh * (Math.sin(tt * 31.3) * 0.011 + Math.sin(tt * 47.7) * 0.006) : 0;
    const ey = esh > 0.002 ? esh * (Math.cos(tt * 37.9) * 0.013 + Math.sin(tt * 53.1) * 0.005) : 0;
    const ez = esh > 0.002 ? esh * (Math.sin(tt * 29.1) * 0.011 + Math.cos(tt * 43.3) * 0.006) : 0;
    const eroll = esh > 0.002 ? esh * (Math.sin(tt * 34.7) * 0.0038 + Math.cos(tt * 51.9) * 0.0018) : 0;
    const swx = sw > 0.002 ? sw * (Math.sin(tt * 61.7) * 0.045 + Math.cos(tt * 37.3) * 0.024) : 0;
    const swy = sw > 0.002 ? sw * (Math.cos(tt * 53.3) * 0.052 + Math.sin(tt * 29.9) * 0.022) : 0;
    const swz = sw > 0.002 ? sw * (Math.sin(tt * 47.1) * 0.045) : 0;
    const swYaw = sw > 0.002 ? sw * (Math.cos(tt * 23.0) * 0.024 - (this.shockDirX || 0) * 0.036) : 0;
    const swPitch = sw > 0.002 ? sw * (Math.sin(tt * 28.0) * 0.032 + (this.shockDirZ || 0) * 0.034) : 0;
    const swRoll = sw > 0.002 ? sw * (Math.sin(tt * 33.0) * 0.068 - (this.shockDirX || 0) * 0.058) : 0;
    const swFov = sw > 0.002 ? sw * (Math.sin(swt * 24.0) * 9.5 + 5.0) : 0;
    this.fallImpact = Math.max(0, (this.fallImpact || 0) - (dt || 0.016) * 3.2);
    const fa = this.hidden ? 0 : (this.fallAir || 0);
    const fi = this.hidden ? 0 : (this.fallImpact || 0);
    const fallJit = fa * 0.022;
    const fallRoll = fa > 0.01 ? fa * Math.sin(tt * 41.3) * 0.012 : 0;
    const impactDip = -fi * 0.14;
    cam.position.set(
      this.pos.x + (Math.random() - 0.5) * (sh + fallJit) + ex + swx,
      this.pos.y + eye + this.bob * 0.05 * bobAmt + (Math.random() - 0.5) * (sh + fallJit) + ey + impactDip + swy,
      this.pos.z + (Math.random() - 0.5) * (sh + fallJit) + ez + swz,
    );
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + dz * Math.cos(dtz * 2.1) * 0.055 + swYaw;
    cam.rotation.x = this.pitch + dz * Math.sin(dtz * 3.1) * 0.045 + fi * 0.06 + swPitch;
    cam.rotation.z = Math.sin(this.stepPhase * Math.PI * 0.5) * 0.006 * bobAmt * (this.moving ? 1 : 0)
      + dz * (Math.sin(dtz * 2.5) * 0.14 + Math.sin(dtz * 5.2) * 0.045) + eroll + fallRoll + swRoll
      + (this.downed ? 0.15 : 0);
    const rawBoostFov = this.sprinting
      ? (this.adrenaline > 0 ? 5.5 : (this.evacSpeedBoost ? 3.8 : 3.2))
      : (this.exhausted ? -1.4 : 0);
    const fovTargetBoost = rawBoostFov * (LO.settings.reducedFlashShake ? 0.35 : 1);
    this._smoothBoostFov = (this._smoothBoostFov || 0) + (fovTargetBoost - (this._smoothBoostFov || 0)) * Math.min(1, (dt || 0.016) * 7.5);
    const fov = LO.settings.fov * (1 - this.zoom * 0.35) + this._smoothBoostFov + dz * Math.sin(dtz * 3.7) * 5.5 + fa * 6.5 - fi * 3.5 + swFov;
    if (Math.abs(cam.fov - fov) > 0.04) { cam.fov = fov; cam.updateProjectionMatrix(); }

    // dynamic handheld flashlight sway (gait figure-8 + turn inertia + idle breathing)
    const Vf = LO.ver ? LO.ver() : { flashSway: true };
    if (Vf.flashSway && !this.hidden) {
      let dYaw = this.yaw - (this.prevYaw || 0);
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      let dPitch = this.pitch - (this.prevPitch || 0);
      this.prevYaw = this.yaw;
      this.prevPitch = this.pitch;
      if (Math.abs(dYaw) > 0.6) dYaw = 0;
      if (Math.abs(dPitch) > 0.6) dPitch = 0;

      const t = time || 0;
      const hspeed = Math.hypot(this.vel.x, this.vel.z);
      const moveFactor = this.onGround ? Math.min(1.35, hspeed / 5.2) : 0.25;
      const crouchMul = 1 - this.crouch * 0.4;
      const pace = this.stepPhase * Math.PI;
      const walkX = Math.cos(pace) * 0.44 * moveFactor * crouchMul;
      const walkY = (Math.abs(Math.sin(pace)) * -0.26 + (this.sprinting ? 0.10 : 0)) * moveFactor * crouchMul;
      const breathAmp = 1 + (this.panting || 0) * 1.6 + (this.windedTimer > 0 ? 0.9 : 0);
      const idleX = Math.sin(t * 1.45) * 0.11 * breathAmp;
      const idleY = Math.cos(t * 1.05) * 0.08 * breathAmp;
      const airY = this.onGround ? 0 : Math.max(-0.4, Math.min(0.4, -this.vel.y * 0.06));
      const camDropY = -this.zoom * 0.22;
      const targetX = walkX + idleX + dz * Math.sin(dtz * 3.1) * 0.35;
      const targetY = walkY + idleY + airY + camDropY + dz * Math.cos(dtz * 2.4) * 0.25;

      // rotational lag when sweeping your view left/right/up/down
      this.swayVelX += dYaw * 9.5;
      this.swayVelY += -dPitch * 7.5;

      const stepDt = Math.min(0.05, dt || 0.016);
      const spring = 38, damp = 9.5;
      this.swayVelX += ((targetX - this.swayX) * spring - this.swayVelX * damp) * stepDt;
      this.swayVelY += ((targetY - this.swayY) * spring - this.swayVelY * damp) * stepDt;
      this.swayX = Math.max(-1.55, Math.min(1.55, this.swayX + this.swayVelX * stepDt));
      this.swayY = Math.max(-1.15, Math.min(1.15, this.swayY + this.swayVelY * stepDt));

      this.flash.position.set(0.28 + this.swayX * 0.038, -0.22 + this.swayY * 0.03, 0);
      this.flashTarget.position.set(0.08 + this.swayX * 0.85, -0.10 + this.swayY * 0.72, -10);
    } else {
      this.prevYaw = this.yaw;
      this.prevPitch = this.pitch;
      this.swayX = 0; this.swayY = 0; this.swayVelX = 0; this.swayVelY = 0;
      this.flash.position.set(0.28, -0.22, 0);
      this.flashTarget.position.set(0.1, -0.1, -10);
    }
    this.updateHandViewmodel && this.updateHandViewmodel(dt, time);
  };

  function collideList(p, list) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.disabled) continue;
      if (c.maxY < p.y + 0.3) continue;
      if (c.minY > p.y + 1.75) continue;   // e.g. the wall above a doorway
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = RADIUS - d;
        p.x += dx / d * push; p.z += dz / d * push;
      } else {
        // centre is inside the box: push out along the shortest axis
        const dL = Math.abs(c.minX - RADIUS - p.x), dR = Math.abs(c.maxX + RADIUS - p.x);
        const dB = Math.abs(c.minZ - RADIUS - p.z), dF = Math.abs(c.maxZ + RADIUS - p.z);
        const m = Math.min(dL, dR, dB, dF);
        if (m === dL) p.x = c.minX - RADIUS;
        else if (m === dR) p.x = c.maxX + RADIUS;
        else if (m === dB) p.z = c.minZ - RADIUS;
        else p.z = c.maxZ + RADIUS;
      }
    }
  }

  Player.prototype.collide = function () {
    const p = this.pos;
    const list = this.world.queryColliders ? this.world.queryColliders(p.x, p.z, 1.0) : this.world.colliders;
    collideList(p, list);
    if (this.world.evColliders.length) collideList(p, this.world.evColliders);
  };

  Player.prototype.kickOut = function () {
    const s = this.hidden;
    if (!s) return;
    this.hidden = null;
    s.lockedUntil = performance.now() / 1000 + 45;   // it keeps that spot for a while
    this.pos.set(s.exit.x, s.baseY || 0, s.exit.z);
    this.yaw = s.yaw + Math.PI;
    this.pitch = 0.1;
    // shoved out hard — and it is LOUD
    const dir = new V3(s.exit.x - s.pos.x, 0, s.exit.z - s.pos.z).normalize();
    this.vel.set(dir.x * 7, 3, dir.z * 7);
    this.onGround = false;
    this.spike = Math.max(this.spike, NOISE.kicked);
    this.onDiscreteNoise && this.onDiscreteNoise(this.pos, NOISE.kicked, 'kicked');
    this.shake = Math.max(this.shake, 0.9);
    this.hideTime = TENANT_LIMIT * 0.6;              // still restless if you dive straight back in
    this.damage(TENANT_DAMAGE, 'tenant');
    if (this.health > 0) this.onKicked && this.onKicked();
  };

  // ------------------------------------------------------------
  //  ROCKS — throw one to make a loud noise somewhere else
  // ------------------------------------------------------------
  const rockGeo = new THREE.DodecahedronGeometry(0.14);
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x77736c });
  Player.prototype.throwRock = function () {
    if (LO.ver && !LO.ver().rocks) return;
    if (!this.enabled || this.hidden || this.adminFrozen) return;
    const infRocks = !!(LO.admin && LO.admin.infRocks);
    if (!infRocks && this.rocks <= 0) { this.hint && this.hint('No rocks. Look for them on the ground.'); return; }
    if (!infRocks) this.rocks--;
    if (!infRocks && this.rocks <= 0 && this.equippedItem === 'rock') this.equippedItem = null;
    const dir = _throwDir;
    this.camera.getWorldDirection(dir);
    const mesh = new THREE.Mesh(rockGeo, rockMat);
    mesh.position.copy(this.camera.position).addScaledVector(dir, 0.6);
    this.scene.add(mesh);
    _rockVel.copy(dir).multiplyScalar(17);
    _rockVel.y += 4.5;
    const vel = _rockVel.clone();
    this.projectiles.push({ mesh, vel, spinX: Math.random() * 9, spinY: Math.random() * 9 });
    this.onRockThrow && this.onRockThrow(mesh.position, vel);
    this.spike = Math.max(this.spike, 3);   // the throw itself is quiet
    LO.audio.jumpGrunt();
  };
  function hitCollider(list, py, nx, nz) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c.disabled && py < c.maxY && py > (c.minY || 0) && nx > c.minX && nx < c.maxX && nz > c.minZ && nz < c.maxZ) return true;
    }
    return false;
  }
  Player.prototype.updateRocks = function (dt) {
    const W = this.world;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const r = this.projectiles[i], p = r.mesh.position;
      r.vel.y -= 13 * dt;
      const nx = p.x + r.vel.x * dt, nz = p.z + r.vel.z * dt;
      // hit a wall: drop straight down
      const cols = W.queryColliders ? W.queryColliders(nx, nz, 0.5) : W.colliders;
      const hit = hitCollider(cols, p.y, nx, nz) || (W.evColliders.length && hitCollider(W.evColliders, p.y, nx, nz));
      if (hit) { r.vel.x *= -0.15; r.vel.z *= -0.15; } else { p.x = nx; p.z = nz; }
      p.y += r.vel.y * dt;
      r.mesh.rotation.x += r.spinX * dt; r.mesh.rotation.y += r.spinY * dt;
      const rockFloor = (W.floorHeightAt ? W.floorHeightAt(p.x, p.z, p.y) : 0) + 0.12;
      if (p.y <= rockFloor) {
        p.y = rockFloor;
        this.projectiles.splice(i, 1);
        LO.audio.rockClack(p);
        _rockLandPos.copy(p);
        this.onRockLand && this.onRockLand(_rockLandPos);
        // the rock stays where it lands and can be picked up again
        W.pickups.push({ type: 'rock', mesh: r.mesh, pos: r.mesh.position, baseY: rockFloor, taken: false });
      }
    }
  };

  // ------------------------------------------------------------
  //  3D HAND-HELD VIEWMODEL + SURVIVAL ITEMS — Battery [1], Bandage [2], Noise Flare [3]
  // ------------------------------------------------------------
  Player.prototype.initHandViewmodel = function (camera) {
    if (!camera || this.handRoot) return;
    const root = new THREE.Group();
    root.visible = false;
    camera.add(root);
    this.handRoot = root;

    // Always-visible single pooled camera PointLight (prevents NUM_POINT_LIGHTS shader recompiles on equip/holster/flare strike)
    const hLight = new THREE.PointLight(0xdce6ff, 0, 1.05, 2.0);
    hLight.position.set(0.04, 0.16, -0.18);
    camera.add(hLight);
    this.handLight = hLight;
    this.flareHandLight = null;

    // Pre-allocated fixed pool of 2 world-space PointLights for burning flares (zero shader spikes on throw/burnout)
    this.flareLightPool = [];
    if (this.scene) {
      for (let fi = 0; fi < 2; fi++) {
        const pl = new THREE.PointLight(0xff3824, 0, 20, 1.6);
        pl.position.set(0, -50, 0);
        this.scene.add(pl);
        this.flareLightPool.push(pl);
      }
    }

    const sleeveMat = new THREE.MeshLambertMaterial({ color: 0x1f2429 });
    const cuffMat = new THREE.MeshLambertMaterial({ color: 0x13161a });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xb6876d });
    const knuckleMat = new THREE.MeshLambertMaterial({ color: 0xa4755b });

    // Share geometries across left & right arms (halves GPU buffer allocations)
    const armSleeveGeo = new THREE.CylinderGeometry(0.042, 0.052, 0.28, 10);
    const armCuffGeo = new THREE.CylinderGeometry(0.040, 0.043, 0.045, 10);
    const armPalmGeo = new THREE.BoxGeometry(0.068, 0.026, 0.082);
    const fingerSeg1Geo = new THREE.BoxGeometry(0.013, 0.015, 0.036);
    const fingerSeg2Geo = new THREE.BoxGeometry(0.012, 0.013, 0.028);
    const thumbGeo = new THREE.BoxGeometry(0.015, 0.015, 0.038);

    function buildArm(side) {
      const armPivot = new THREE.Group();
      const sleeve = new THREE.Mesh(armSleeveGeo, sleeveMat);
      sleeve.rotation.x = Math.PI * 0.5;
      sleeve.position.set(0, -0.015, 0.19);
      sleeve.frustumCulled = false;
      const cuff = new THREE.Mesh(armCuffGeo, cuffMat);
      cuff.rotation.x = Math.PI * 0.5;
      cuff.position.set(0, -0.012, 0.055);
      cuff.frustumCulled = false;
      const palm = new THREE.Mesh(armPalmGeo, skinMat);
      palm.position.set(0, -0.008, -0.008);
      palm.frustumCulled = false;
      const fingerGroup = new THREE.Group();
      fingerGroup.position.set(0, -0.004, -0.048);
      for (let f = 0; f < 4; f++) {
        const fx = (f - 1.5) * 0.0155 * side;
        const seg1 = new THREE.Mesh(fingerSeg1Geo, knuckleMat);
        seg1.position.set(fx, -0.004, -0.016);
        seg1.rotation.x = 0.55;
        seg1.frustumCulled = false;
        const seg2 = new THREE.Mesh(fingerSeg2Geo, skinMat);
        seg2.position.set(fx, -0.018, -0.034);
        seg2.rotation.x = 1.15;
        seg2.frustumCulled = false;
        fingerGroup.add(seg1, seg2);
      }
      const thumbPivot = new THREE.Group();
      thumbPivot.position.set(-0.034 * side, 0.002, 0.008);
      const thumb1 = new THREE.Mesh(thumbGeo, skinMat);
      thumb1.position.set(-0.008 * side, 0.008, -0.018);
      thumb1.rotation.set(0.32, 0.36 * side, 0);
      thumb1.frustumCulled = false;
      thumbPivot.add(thumb1);

      const itemAnchor = new THREE.Group();
      itemAnchor.position.set(-0.005 * side, 0.018, -0.024);

      armPivot.add(sleeve, cuff, palm, fingerGroup, thumbPivot, itemAnchor);
      return { root: armPivot, palm, fingers: fingerGroup, thumb: thumbPivot, anchor: itemAnchor };
    }

    this.rightHand = buildArm(1);
    this.leftHand = buildArm(-1);
    this.leftHand.root.visible = false;
    root.add(this.rightHand.root, this.leftHand.root);

    // ---- 3D Item: Battery ----
    const batGrp = new THREE.Group();
    const batBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.095, 12),
      new THREE.MeshLambertMaterial({ color: 0x1c1f24 })
    );
    const batBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0256, 0.0256, 0.018, 12),
      new THREE.MeshLambertMaterial({ color: 0xc9962b, emissive: 0x3b2905 })
    );
    batBand.position.y = -0.008;
    const batCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.030, 12),
      new THREE.MeshLambertMaterial({ color: 0xf2bf3f, emissive: 0x452d05 })
    );
    batCap.position.y = 0.034;
    const batNub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.008, 10),
      new THREE.MeshLambertMaterial({ color: 0xd8dce2 })
    );
    batNub.position.y = 0.052;
    const batBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.008, 12),
      new THREE.MeshLambertMaterial({ color: 0x9aa2ad })
    );
    batBase.position.y = -0.048;
    batGrp.add(batBody, batBand, batCap, batNub, batBase);
    batGrp.visible = false;

    // ---- 3D Item: Bandage ----
    const bndGrp = new THREE.Group();
    const bndPouch = new THREE.Mesh(
      new THREE.BoxGeometry(0.084, 0.028, 0.068),
      new THREE.MeshLambertMaterial({ color: 0xe8e3d8, emissive: 0x181715 })
    );
    const bndRoll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.066, 10),
      new THREE.MeshLambertMaterial({ color: 0xf2ede3, emissive: 0x181715 })
    );
    bndRoll.rotation.x = Math.PI * 0.5;
    bndRoll.position.set(-0.038, 0.002, 0);
    const crossMat = new THREE.MeshBasicMaterial({ color: 0xcf2626 });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.004, 0.014), crossMat);
    crossH.position.set(0.006, 0.015, 0);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.004, 0.042), crossMat);
    crossV.position.set(0.006, 0.015, 0);
    bndGrp.add(bndPouch, bndRoll, crossH, crossV);
    bndGrp.visible = false;

    // Bandage wrap cloth strip stretched across hands during apply animation
    const wrapStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.006, 0.044),
      new THREE.MeshLambertMaterial({ color: 0xf0ebe1, emissive: 0x1d1b18 })
    );
    wrapStrip.visible = false;
    root.add(wrapStrip);
    this.bandageWrapStrip = wrapStrip;

    // ---- 3D Item: Noise Flare ----
    const flrGrp = new THREE.Group();
    const flrTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.145, 12),
      new THREE.MeshLambertMaterial({ color: 0xaa1d1d, emissive: 0x220404 })
    );
    const flrGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0192, 0.0192, 0.048, 12),
      new THREE.MeshLambertMaterial({ color: 0x181a1f })
    );
    flrGrip.position.y = -0.025;
    const flrCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0205, 0.0205, 0.020, 12),
      new THREE.MeshLambertMaterial({ color: 0xd4a442, emissive: 0x2d1f07 })
    );
    flrCollar.position.y = 0.064;
    const flrHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.017, 0.016, 10),
      new THREE.MeshLambertMaterial({ color: 0x3b231d, emissive: 0x1a0804 })
    );
    flrHead.position.y = 0.080;
    const flrTipSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: _flareGlowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    flrTipSprite.position.set(0, 0.092, 0);
    flrTipSprite.scale.set(0.0, 0.0, 1);
    flrGrp.add(flrTube, flrGrip, flrCollar, flrHead, flrTipSprite);
    flrGrp.visible = false;
    this.flareTipSprite = flrTipSprite;

    // ---- 3D Item: Adrenaline Shot ----
    const adrGrp = new THREE.Group();
    const adrBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.095, 8),
      new THREE.MeshLambertMaterial({ color: 0xd9e8df, emissive: 0x0c2416 })
    );
    const adrFluid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0085, 0.0085, 0.056, 8),
      new THREE.MeshBasicMaterial({ color: 0x39ff88 })
    );
    adrFluid.position.y = -0.006;
    const adrCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 0.018, 8),
      new THREE.MeshLambertMaterial({ color: 0x1b1e24 })
    );
    adrCap.position.y = 0.050;
    const adrPlunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.032, 6),
      new THREE.MeshLambertMaterial({ color: 0xd11a1a, emissive: 0x260404 })
    );
    adrPlunger.position.y = -0.062;
    adrGrp.add(adrBody, adrFluid, adrCap, adrPlunger);
    adrGrp.visible = false;

    // ---- 3D Item: Rock (reuses projectile rockGeo / rockMat) ----
    const rckGrp = new THREE.Group();
    const rckMesh = new THREE.Mesh(rockGeo, rockMat);
    rckMesh.scale.setScalar(0.30);
    rckGrp.add(rckMesh);
    rckGrp.visible = false;

    this.rightHand.anchor.add(batGrp, bndGrp, flrGrp, adrGrp, rckGrp);
    this.handItemModels = { battery: batGrp, bandage: bndGrp, flare: flrGrp, adrenaline: adrGrp, rock: rckGrp };

    // Shared projectile glow material & hidden warmup mesh so first flare throw triggers zero uploads/compiles
    if (this.scene && !this._flareWarmupMesh) {
      const wm = this._createFlareMesh();
      wm.visible = false;
      wm.position.set(0, -50, 0);
      this.scene.add(wm);
      this._flareWarmupMesh = wm;
    }
  };

  Player.prototype.setCompileWarmup = function (on) {
    if (!this.handRoot) return;
    if (on) {
      this._warmupPrev = {
        rootVis: this.handRoot.visible,
        leftVis: this.leftHand ? this.leftHand.root.visible : false,
        stripVis: this.bandageWrapStrip ? this.bandageWrapStrip.visible : false,
        batVis: this.handItemModels && this.handItemModels.battery ? this.handItemModels.battery.visible : false,
        bndVis: this.handItemModels && this.handItemModels.bandage ? this.handItemModels.bandage.visible : false,
        flrVis: this.handItemModels && this.handItemModels.flare ? this.handItemModels.flare.visible : false,
        adrVis: this.handItemModels && this.handItemModels.adrenaline ? this.handItemModels.adrenaline.visible : false,
        rckVis: this.handItemModels && this.handItemModels.rock ? this.handItemModels.rock.visible : false,
        tipScale: this.flareTipSprite ? this.flareTipSprite.scale.x : 0,
        handInt: this.handLight ? this.handLight.intensity : 0,
        flarePoolInt: this.flareLightPool && this.flareLightPool[0] ? this.flareLightPool[0].intensity : 0,
        wmVis: this._flareWarmupMesh ? this._flareWarmupMesh.visible : false,
      };
      this.handRoot.visible = true;
      if (this.leftHand) this.leftHand.root.visible = true;
      if (this.bandageWrapStrip) this.bandageWrapStrip.visible = true;
      if (this.handItemModels) {
        if (this.handItemModels.battery) this.handItemModels.battery.visible = true;
        if (this.handItemModels.bandage) this.handItemModels.bandage.visible = true;
        if (this.handItemModels.flare) this.handItemModels.flare.visible = true;
        if (this.handItemModels.adrenaline) this.handItemModels.adrenaline.visible = true;
        if (this.handItemModels.rock) this.handItemModels.rock.visible = true;
      }
      if (this.flareTipSprite) this.flareTipSprite.scale.set(0.14, 0.14, 1);
      if (this.handLight) this.handLight.intensity = 0.55;
      if (this.flareLightPool && this.flareLightPool[0]) this.flareLightPool[0].intensity = 2.0;
      if (this._flareWarmupMesh) {
        this._flareWarmupMesh.position.set(
          this.pos ? this.pos.x : 0,
          (this.pos ? this.pos.y : 0) + 1.0,
          (this.pos ? this.pos.z : 0) + 2.0
        );
        this._flareWarmupMesh.visible = true;
      }
    } else if (this._warmupPrev) {
      const pr = this._warmupPrev;
      this._warmupPrev = null;
      this.handRoot.visible = pr.rootVis;
      if (this.leftHand) this.leftHand.root.visible = pr.leftVis;
      if (this.bandageWrapStrip) this.bandageWrapStrip.visible = pr.stripVis;
      if (this.handItemModels) {
        if (this.handItemModels.battery) this.handItemModels.battery.visible = pr.batVis;
        if (this.handItemModels.bandage) this.handItemModels.bandage.visible = pr.bndVis;
        if (this.handItemModels.flare) this.handItemModels.flare.visible = pr.flrVis;
        if (this.handItemModels.adrenaline) this.handItemModels.adrenaline.visible = pr.adrVis;
        if (this.handItemModels.rock) this.handItemModels.rock.visible = pr.rckVis;
      }
      if (this.flareTipSprite) this.flareTipSprite.scale.set(pr.tipScale, pr.tipScale, 1);
      if (this.handLight) this.handLight.intensity = pr.handInt;
      if (this.flareLightPool && this.flareLightPool[0]) this.flareLightPool[0].intensity = pr.flarePoolInt;
      if (this._flareWarmupMesh) {
        this._flareWarmupMesh.visible = pr.wmVis;
        this._flareWarmupMesh.position.set(0, -50, 0);
      }
    }
  };

  Player.prototype.refreshGearCache = function () {
    refreshCapsCache();
    this._gearSilentBoots = gearOn('silentBoots');
    this._gearTacticalPouch = gearOn('tacticalPouch');
    this._gearHighBeam = gearOn('highBeamTorch');
    this._gearAdrenaline = gearOn('adrenalineShot');
    this._gearAegisCore = gearOn('aegisCore');
    this.hasTracker = gearOn('motionTracker');
  };

  Player.prototype.getItemCount = function (type) {
    if (type === 'battery') return this.batteries || 0;
    if (type === 'bandage') return this.bandages || 0;
    if (type === 'flare') return this.flares || 0;
    if (type === 'nvg') return this.hasNvg ? 1 : 0;
    if (type === 'tracker') return this.hasTracker ? 1 : 0;
    if (type === 'adrenaline') return this.adrenalineShots || 0;
    if (type === 'rock') return this.rocks || 0;
    return 0;
  };

  Player.prototype.canSelectItem = function (type) {
    if (type === 'battery') return hasInfBattery() || (this.batteries || 0) > 0;
    if (type === 'bandage') return !activeDiff().noBandages && (this.bandages || 0) > 0;
    if (type === 'flare') return (this.flares || 0) > 0;
    if (type === 'nvg') return !!this.hasNvg && (!LO.ver || LO.ver().v292);
    if (type === 'tracker') return !!this.hasTracker;
    if (type === 'adrenaline') return (this.adrenalineShots || 0) > 0;
    if (type === 'rock') return (!LO.ver || LO.ver().rocks) && (!!(LO.admin && LO.admin.infRocks) || (this.rocks || 0) > 0);
    return false;
  };

  Player.prototype.holsterItem = function () {
    if (!this.equippedItem) return false;
    this.equippedItem = null;
    LO.audio.click && LO.audio.click(false);
    this.onEquipChange && this.onEquipChange(null, 'holster');
    return true;
  };

  Player.prototype.selectItem = function (type) {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if (this.hidden || this.onLadder || this.onZipline || this.mapOpen) return false;
    const valid = type === 'battery' || type === 'bandage' || type === 'flare' ||
      type === 'nvg' || type === 'tracker' || type === 'adrenaline' || type === 'rock';
    if (!valid) return false;
    if (this.handAnim && this.handAnim.mode === 'using') return false;

    if (!this.canSelectItem(type)) {
      if (this.equippedItem === type) this.equippedItem = null;
      LO.audio.click && LO.audio.click(false);
      this.onItemEmpty && this.onItemEmpty(type);
      const emptyMsgs = {
        battery: 'No spare batteries.',
        bandage: 'No bandages carried.',
        flare: 'No noise flares carried.',
        nvg: 'Night Vision Goggles not acquired.',
        tracker: 'Motion Tracker is locked.',
        adrenaline: 'No Adrenaline Shots carried.',
        rock: 'No rocks carried.',
      };
      this.hint && this.hint(emptyMsgs[type] || 'Item unavailable.');
      return false;
    }

    // Pressing the already-equipped slot key or clicking the equipped slot uses the item immediately
    if (this.equippedItem === type && !this.cameraUp) {
      return this.useEquippedItem();
    }

    if (this.cameraUp) this.cameraUp = false;
    const switched = this.equippedItem !== type;
    this.equippedItem = type;
    if (switched) {
      this.handSwitchT = 1.0;
      LO.audio.click && LO.audio.click(true);
      this.onEquipChange && this.onEquipChange(type, 'equip');
    }
    return true;
  };

  Player.prototype.cycleEquippedItem = function (dir) {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if (this.hidden || this.onLadder || this.onZipline || this.mapOpen || this.cameraUp) return false;
    if (this.handAnim && this.handAnim.mode === 'using') return false;

    const order = [null];
    const slotOrder = (LO.Settings && LO.Settings.getSlotOrder)
      ? LO.Settings.getSlotOrder()
      : ['battery', 'bandage', 'flare', 'nvg', 'tracker', 'adrenaline', 'rock'];
    for (let i = 0; i < slotOrder.length; i++) {
      const id = slotOrder[i];
      if (this.canSelectItem(id)) order.push(id);
    }
    if (order.length <= 1) {
      if (this.equippedItem) this.holsterItem();
      return false;
    }
    const idx = Math.max(0, order.indexOf(this.equippedItem));
    const nextIdx = (idx + (dir >= 0 ? 1 : -1) + order.length) % order.length;
    const next = order[nextIdx];
    if (next === null) return this.holsterItem();
    this.equippedItem = next;
    this.handSwitchT = 1.0;
    LO.audio.click && LO.audio.click(true);
    this.onEquipChange && this.onEquipChange(next, 'equip');
    return true;
  };

  Player.prototype.useEquippedItem = function () {
    if (!this.equippedItem) return false;
    if (this.equippedItem === 'battery') return this.useBattery();
    if (this.equippedItem === 'bandage') return this.useBandage();
    if (this.equippedItem === 'flare') return this.throwFlare();
    if (this.equippedItem === 'nvg') return this.toggleNvg();
    if (this.equippedItem === 'tracker') return this.triggerTracker();
    if (this.equippedItem === 'adrenaline') return this.useAdrenalineShot();
    if (this.equippedItem === 'rock') return this.throwRock();
    return false;
  };

  Player.prototype.clearHandViewmodel = function () {
    if (this._pendingFlare && this.scene) {
      const pf = this._pendingFlare;
      this._pendingFlare = null;
      this.spawnFlareProjectile(pf.origin, pf.vel, false);
      this.onFlareThrow && this.onFlareThrow(pf.origin, pf.vel);
    }
    this.equippedItem = null;
    this.handAnim = null;
    this.handRaise = 0;
    this.handSwitchT = 0;
    if (this.handRoot) this.handRoot.visible = false;
    if (this.handLight) {
      this.handLight.intensity = 0;
      this.handLight.color.setHex(0xdce6ff);
      this.handLight.distance = 1.05;
      this.handLight.decay = 2.0;
    }
    if (this.bandageWrapStrip) this.bandageWrapStrip.visible = false;
    if (this.leftHand) this.leftHand.root.visible = false;
  };

  Player.prototype.updateHandViewmodel = function (dt, time) {
    if (!this.handRoot) return;
    const stepDt = Math.min(0.05, dt || 0.016);
    const playing = !LO.debug || LO.debug.state === 'play';
    const canHold = playing && this.enabled && this.alive !== false && !this.downed &&
      !this.hidden && !this.hideAnim && !this.mapOpen && !this.onLadder && !this.onZipline && !this.cameraUp;

    if (!playing || this.alive === false || this.downed) {
      if (this._pendingFlare) {
        const pf = this._pendingFlare;
        this._pendingFlare = null;
        this.spawnFlareProjectile(pf.origin, pf.vel, false);
        this.onFlareThrow && this.onFlareThrow(pf.origin, pf.vel);
      }
      this.handAnim = null;
      this.handRaise = 0;
      this.handRoot.visible = false;
      if (this.handLight) this.handLight.intensity = 0;
      if (this.bandageWrapStrip) this.bandageWrapStrip.visible = false;
      if (this.leftHand) this.leftHand.root.visible = false;
      return;
    }

    // Advance active use animation
    let anim = this.handAnim;
    if (anim) {
      anim.t += stepDt;
      if (anim.item === 'flare' && this._pendingFlare && (anim.t >= 0.11 || !canHold)) {
        const pf = this._pendingFlare;
        this._pendingFlare = null;
        this.spawnFlareProjectile(pf.origin, pf.vel, false);
        this.onFlareThrow && this.onFlareThrow(pf.origin, pf.vel);
      }
      if (anim.t >= anim.dur) {
        this.handAnim = null;
        anim = null;
        const keepEq = (this.equippedItem === 'battery' && hasInfBattery()) ||
          (this.equippedItem === 'rock' && LO.admin && LO.admin.infRocks);
        if (this.equippedItem && this.getItemCount(this.equippedItem) <= 0 && !keepEq) {
          this.equippedItem = null;
        }
      }
    }

    const models = this.handItemModels || {};
    const activeItem = anim ? anim.item : (canHold ? this.equippedItem : null);
    const wantRaised = canHold && !!(activeItem && models[activeItem]);
    const riseRate = wantRaised ? 9.5 : 11.5;
    this.handRaise = Math.max(0, Math.min(1, (this.handRaise || 0) + (wantRaised ? 1 : -1) * stepDt * riseRate));
    this.handSwitchT = Math.max(0, (this.handSwitchT || 0) - stepDt * 4.2);

    if (this.handRaise <= 0.004 && !anim) {
      this.handRoot.visible = false;
      if (this.handLight) this.handLight.intensity = 0;
      if (this.bandageWrapStrip) this.bandageWrapStrip.visible = false;
      if (this.leftHand) this.leftHand.root.visible = false;
      return;
    }

    this.handRoot.visible = true;
    const raiseEase = 1 - Math.pow(1 - this.handRaise, 3);
    const swX = this.handSwitchT || 0;
    const switchDip = Math.sin(swX * Math.PI) * 0.11;

    // Show only the active 3D item (except after flare release mid-throw!)
    const flareReleased = !!(anim && anim.item === 'flare' && anim.t >= 0.11 && !this._pendingFlare);
    if (models.battery) models.battery.visible = activeItem === 'battery';
    if (models.bandage) models.bandage.visible = activeItem === 'bandage' && !(anim && anim.item === 'bandage' && anim.t > 0.24 && anim.t < 0.62);
    if (models.flare) models.flare.visible = activeItem === 'flare' && !flareReleased;
    if (models.adrenaline) models.adrenaline.visible = activeItem === 'adrenaline';
    if (models.rock) models.rock.visible = activeItem === 'rock';

    // Base rest pose per item + tactile sway
    const sx = (this.swayX || 0) * 0.022;
    const sy = (this.swayY || 0) * 0.018;
    const tNow = time || 0;
    const idleFloat = Math.sin(tNow * 2.1) * 0.004;

    let rx = 0.20 + sx, ry = -0.22 + sy + idleFloat - (1 - raiseEase) * 0.26 - switchDip, rz = -0.34;
    let rRotX = -0.14 + sy * 1.4 - (1 - raiseEase) * 0.45 - switchDip * 2.2;
    let rRotY = -0.26 - sx * 1.2 + (1 - raiseEase) * 0.35;
    let rRotZ = 0.18 + swX * 0.32;

    let lx = -0.26, ly = -0.44, lz = -0.32;
    let lRotX = 0.15, lRotY = 0.42, lRotZ = -0.32;
    let showLeft = false;
    let showStrip = false;
    let flareGlowAmt = 0;

    if (activeItem === 'battery') {
      rRotX += 0.16; rRotZ += 0.18;
      if (this.rightHand) {
        this.rightHand.fingers.rotation.x = 0.22;
        this.rightHand.thumb.rotation.z = -0.15;
      }
    } else if (activeItem === 'bandage') {
      rx -= 0.03; ry += 0.01; rz -= 0.02;
      rRotX += 0.24; rRotY -= 0.16; rRotZ -= 0.08;
      if (this.rightHand) {
        this.rightHand.fingers.rotation.x = -0.12;
        this.rightHand.thumb.rotation.z = 0.08;
      }
    } else if (activeItem === 'flare') {
      rx += 0.01; ry -= 0.01;
      rRotX += 0.32; rRotZ -= 0.12;
      if (this.rightHand) {
        this.rightHand.fingers.rotation.x = 0.35;
        this.rightHand.thumb.rotation.z = -0.22;
      }
    } else if (activeItem === 'adrenaline') {
      rx += 0.01; ry -= 0.01;
      rRotX += 0.28; rRotZ -= 0.16;
      if (this.rightHand) {
        this.rightHand.fingers.rotation.x = 0.32;
        this.rightHand.thumb.rotation.z = -0.20;
      }
    } else if (activeItem === 'rock') {
      rx -= 0.01; ry -= 0.01;
      rRotX += 0.12; rRotZ += 0.08;
      if (this.rightHand) {
        this.rightHand.fingers.rotation.x = 0.42;
        this.rightHand.thumb.rotation.z = -0.18;
      }
    }

    // Item-specific Use Choreography
    if (anim) {
      const p = Math.min(1, anim.t / anim.dur);
      if (anim.item === 'battery') {
        showLeft = p > 0.04 && p < 0.92;
        if (p < 0.36) {
          const k = p / 0.36;
          const ease = k * k * (3 - 2 * k);
          rx -= ease * 0.06;
          ry += ease * 0.07;
          rz += ease * 0.04;
          rRotX += ease * 0.55;
          rRotZ -= ease * 0.42;
          lx = -0.02 - (1 - ease) * 0.18; ly = -0.22 - (1 - ease) * 0.14; lz = -0.34;
          lRotX = 0.35; lRotY = 0.55; lRotZ = -0.25;
        } else if (p < 0.62) {
          const k = (p - 0.36) / 0.26;
          const slam = Math.sin(k * Math.PI);
          rx -= 0.06 + slam * 0.045;
          ry += 0.07 + slam * 0.045;
          rz += 0.04 + slam * 0.055;
          rRotX += 0.55 - slam * 0.24;
          rRotZ -= 0.42;
          lx = -0.02 - slam * 0.02; ly = -0.22 + slam * 0.03; lz = -0.34 + slam * 0.02;
          lRotX = 0.42; lRotY = 0.5; lRotZ = -0.2;
          if (!anim.slammed && p >= 0.40) {
            anim.slammed = true;
            this.shake = Math.max(this.shake || 0, 0.065);
          }
        } else {
          const k = (p - 0.62) / 0.38;
          const ease = 1 - k * k * (3 - 2 * k);
          rx -= ease * 0.06;
          ry += ease * 0.07;
          rz += ease * 0.04;
          rRotX += ease * 0.55;
          rRotZ -= ease * 0.42;
          lx = -0.02 - (1 - ease) * 0.24; ly = -0.22 - (1 - ease) * 0.22; lz = -0.34;
        }
      } else if (anim.item === 'bandage') {
        showLeft = true;
        if (p < 0.25) {
          const k = p / 0.25;
          const e = k * k * (3 - 2 * k);
          rx -= e * 0.10; ry += e * 0.04; rz -= e * 0.03;
          rRotX += e * 0.25; rRotY -= e * 0.25;
          lx = -0.28 + e * 0.20; ly = -0.40 + e * 0.22; lz = -0.35;
          lRotX = 0.22; lRotY = 0.48; lRotZ = -0.18;
        } else if (p < 0.78) {
          const k = (p - 0.25) / 0.53;
          const sweep = Math.sin(k * Math.PI * 2);
          const wrapArc = Math.sin(k * Math.PI);
          showStrip = true;
          rx = 0.09 + sweep * 0.055;
          ry = -0.17 + wrapArc * 0.035 + Math.cos(k * Math.PI * 2) * 0.022;
          rz = -0.36 - wrapArc * 0.03;
          rRotX = 0.25 + sweep * 0.18; rRotY = -0.45 + sweep * 0.22; rRotZ = 0.12 - sweep * 0.22;
          lx = -0.10 - sweep * 0.055;
          ly = -0.18 + wrapArc * 0.025 - Math.cos(k * Math.PI * 2) * 0.022;
          lz = -0.36 - wrapArc * 0.02;
          lRotX = 0.24 - sweep * 0.16; lRotY = 0.45 + sweep * 0.22; lRotZ = -0.16 + sweep * 0.22;
          if (this.bandageWrapStrip) {
            this.bandageWrapStrip.position.set((rx + lx) * 0.5, (ry + ly) * 0.5 + 0.015, -0.355);
            this.bandageWrapStrip.rotation.set(0.35, 0, Math.atan2(ry - ly, rx - lx));
            const span = Math.max(0.45, Math.hypot(rx - lx, ry - ly) * 3.6);
            this.bandageWrapStrip.scale.set(span, 1, 1);
          }
        } else {
          const k = (p - 0.78) / 0.22;
          const e = 1 - k * k * (3 - 2 * k);
          rx -= e * 0.10; ry += e * 0.04;
          lx = -0.28 + e * 0.20; ly = -0.40 + e * 0.22; lz = -0.35;
        }
      } else if (anim.item === 'flare') {
        if (p < 0.24) {
          // Strike striker cap & ignite tip spark!
          const k = p / 0.24;
          const spark = Math.sin(k * Math.PI);
          showLeft = true;
          flareGlowAmt = 0.45 + k * 0.75;
          rx += 0.04 * spark; ry += 0.05 * spark; rz += 0.06 * k;
          rRotX += 0.25 + spark * 0.18; rRotZ += 0.18 * spark;
          lx = 0.10 - (1 - spark) * 0.18; ly = -0.14 - (1 - spark) * 0.12; lz = -0.33;
          lRotX = 0.45; lRotY = 0.35; lRotZ = -0.4;
        } else if (p < 0.52) {
          // Crisp whip forward & follow-through release
          const k = (p - 0.24) / 0.28;
          const thrust = Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.5);
          flareGlowAmt = Math.max(0, 1 - k * 2.2);
          rx = 0.20 - thrust * 0.15;
          ry = -0.18 + thrust * 0.09;
          rz = -0.28 - thrust * 0.24;
          rRotX = -0.10 - thrust * 0.92;
          rRotY = -0.24 + thrust * 0.18;
          rRotZ = 0.12 - thrust * 0.14;
          if (this.rightHand) {
            this.rightHand.fingers.rotation.x = 0.35 * (1 - thrust) - 0.35 * thrust;
          }
        } else {
          // Smooth settle back from throw follow-through
          const k = (p - 0.52) / 0.48;
          const e = 1 - k * k * (3 - 2 * k);
          rx = 0.20 - e * 0.14;
          ry = -0.18 + e * 0.08 - (1 - e) * 0.04;
          rz = -0.34 - e * 0.18;
          rRotX = -0.02 - e * 0.85;
          if (this.rightHand) {
            this.rightHand.fingers.rotation.x = -0.25 * e + 0.35 * (1 - e);
          }
        }
      }
    }

    if (this.rightHand) {
      this.rightHand.root.position.set(rx, ry, rz);
      this.rightHand.root.rotation.set(rRotX, rRotY, rRotZ);
    }
    if (this.leftHand) {
      this.leftHand.root.visible = showLeft;
      if (showLeft) {
        this.leftHand.root.position.set(lx, ly, lz);
        this.leftHand.root.rotation.set(lRotX, lRotY, lRotZ);
      }
    }
    if (this.bandageWrapStrip) {
      this.bandageWrapStrip.visible = showStrip;
    }
    if (this.flareTipSprite) {
      const sp = flareGlowAmt > 0.01 ? (0.09 + flareGlowAmt * 0.09 + Math.sin(tNow * 45) * 0.015) : 0;
      this.flareTipSprite.scale.set(sp, sp, 1);
    }
    if (this.handLight) {
      if (flareGlowAmt > 0.01) {
        if (this._handLightState !== 2) {
          this._handLightState = 2;
          this.handLight.color.setHex(0xff5229);
          this.handLight.distance = 2.4;
          this.handLight.decay = 1.65;
          this.handLight.position.set(0.18, -0.08, -0.36);
        }
        this.handLight.intensity = Math.max(0.55 * raiseEase, 1.55 * flareGlowAmt);
      } else {
        if (this._handLightState !== 1) {
          this._handLightState = 1;
          this.handLight.color.setHex(0xdce6ff);
          this.handLight.distance = 1.05;
          this.handLight.decay = 2.0;
          this.handLight.position.set(0.04, 0.16, -0.18);
        }
        this.handLight.intensity = 0.55 * raiseEase;
      }
    }
  };

  Player.prototype.useBattery = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    const infBat = hasInfBattery();
    if (!infBat && (this.batteries || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.onItemEmpty && this.onItemEmpty('battery');
      this.hint && this.hint('No spare batteries.');
      return false;
    }
    if (this.battery >= 99.5) {
      this.hint && this.hint('Flashlight battery is already full.');
      return false;
    }
    if (!infBat) this.batteries--;
    this.runItemsUsed = (this.runItemsUsed || 0) + 1;
    _acAllowBat(47);
    this.battery = Math.min(100, this.battery + 45);
    this.handAnim = { item: 'battery', mode: 'using', t: 0, dur: 0.54, slammed: false };
    this.handRaise = Math.max(this.handRaise || 0, 0.55);
    if (!infBat && this.batteries <= 0 && this.equippedItem === 'battery') this.equippedItem = null;
    LO.audio.pickup && LO.audio.pickup();
    this.hint && this.hint(`Loaded spare battery (+45%).`);
    return true;
  };

  Player.prototype.useBandage = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if ((this.bandages || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.onItemEmpty && this.onItemEmpty('bandage');
      this.hint && this.hint('No bandages carried.');
      return false;
    }
    if (this.health >= 100 && (!this.dizzy || this.dizzy <= 0) && (!this.trapSlowTimer || this.trapSlowTimer <= 0)) {
      this.hint && this.hint('Already at full health.');
      return false;
    }
    this.bandages--;
    this.runItemsUsed = (this.runItemsUsed || 0) + 1;
    _acAllowHp(42);
    this.health = Math.min(100, (this.health || 0) + 40);
    this.dizzy = 0;
    this.trapSlowTimer = Math.min(this.trapSlowTimer || 0, 0.4);
    this.handAnim = { item: 'bandage', mode: 'using', t: 0, dur: 0.72 };
    this.handRaise = Math.max(this.handRaise || 0, 0.55);
    if (this.bandages <= 0 && this.equippedItem === 'bandage') this.equippedItem = null;
    LO.audio.bandageHeal ? LO.audio.bandageHeal() : (LO.audio.pickup && LO.audio.pickup());
    this.onHeal && this.onHeal(40);
    this.hint && this.hint('Applied bandage (+40 HP).');
    return true;
  };

  const _flareGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.28, 8);
  _flareGeo.rotateZ(Math.PI * 0.42);
  const _flareBodyMat = new THREE.MeshBasicMaterial({ color: 0xcc2626 });
  const _flareGlowTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    r.addColorStop(0, 'rgba(255,220,190,0.95)');
    r.addColorStop(0.3, 'rgba(255,60,35,0.75)');
    r.addColorStop(1, 'rgba(255,20,10,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();

  const _flareProjGlowMat = new THREE.SpriteMaterial({
    map: _flareGlowTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  Player.prototype._createFlareMesh = function () {
    const grp = new THREE.Group();
    const stick = new THREE.Mesh(_flareGeo, _flareBodyMat);
    const glow = new THREE.Sprite(_flareProjGlowMat);
    glow.position.set(0.11, 0.02, 0);
    glow.scale.set(1.2, 1.2, 1);
    grp.add(stick, glow);
    grp.userData.glow = glow;
    return grp;
  };

  Player.prototype._releaseAllFlares = function () {
    if (!this._flarePool) this._flarePool = [];
    if (this.activeFlares) {
      for (let i = 0; i < this.activeFlares.length; i++) {
        const f = this.activeFlares[i];
        if (f.mesh) {
          f.mesh.visible = false;
          if (f.mesh.parent) f.mesh.parent.remove(f.mesh);
          this._flarePool.push(f.mesh);
        }
      }
    }
    this.activeFlares = [];
  };

  Player.prototype.spawnFlareProjectile = function (origin, vel, isRemote) {
    if (!this._flarePool) this._flarePool = [];
    const grp = this._flarePool.pop() || this._createFlareMesh();
    const glow = grp.userData.glow;
    grp.visible = true;
    grp.position.copy(origin);
    grp.rotation.set(0, 0, 0);
    if (!grp.parent && this.scene) this.scene.add(grp);
    LO.audio.flareIgnite && LO.audio.flareIgnite(origin);
    this.activeFlares.push({
      mesh: grp,
      glow,
      vel: new V3(vel.x, vel.y, vel.z),
      landed: false,
      life: 10.5,
      pulseCd: 0.2,
      isRemote: !!isRemote,
    });
  };

  Player.prototype.throwFlare = function () {
    if (!this.enabled || this.downed || this.alive === false || this.hidden || this.mapOpen || this.adminFrozen) return false;
    if ((this.flares || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.onItemEmpty && this.onItemEmpty('flare');
      this.hint && this.hint('No noise flares carried.');
      return false;
    }
    this.flares--;
    this.runItemsUsed = (this.runItemsUsed || 0) + 1;
    const dir = _throwDir;
    this.camera.getWorldDirection(dir);
    _flOrigin.copy(this.camera.position).addScaledVector(dir, 0.55);
    _flVel.copy(dir).multiplyScalar(15.5);
    _flVel.y += 4.2;
    this._pendingFlare = {
      origin: { x: _flOrigin.x, y: _flOrigin.y, z: _flOrigin.z },
      vel: { x: _flVel.x, y: _flVel.y, z: _flVel.z },
    };
    this.handAnim = { item: 'flare', mode: 'using', t: 0, dur: 0.46 };
    this.handRaise = Math.max(this.handRaise || 0, 0.65);
    if (this.flares <= 0 && this.equippedItem === 'flare') this.equippedItem = null;
    this.spike = Math.max(this.spike, 4);
    LO.audio.jumpGrunt && LO.audio.jumpGrunt();
    return true;
  };

  Player.prototype.updateFlares = function (dt, time) {
    const W = this.world;
    const pool = this.flareLightPool || [];
    if (!this.activeFlares || !this.activeFlares.length) {
      for (let li = 0; li < pool.length; li++) {
        if (pool[li].intensity !== 0) pool[li].intensity = 0;
      }
      return;
    }
    for (let i = this.activeFlares.length - 1; i >= 0; i--) {
      const f = this.activeFlares[i];
      const p = f.mesh.position;
      if (!f.landed) {
        f.vel.y -= 13 * dt;
        const nx = p.x + f.vel.x * dt, nz = p.z + f.vel.z * dt;
        const cols = W.queryColliders ? W.queryColliders(nx, nz, 0.5) : W.colliders;
        const hit = hitCollider(cols, p.y, nx, nz) || (W.evColliders.length && hitCollider(W.evColliders, p.y, nx, nz));
        if (hit) { f.vel.x *= -0.18; f.vel.z *= -0.18; } else { p.x = nx; p.z = nz; }
        p.y += f.vel.y * dt;
        f.mesh.rotation.y += dt * 7;
        const flareFloor = (W.floorHeightAt ? W.floorHeightAt(p.x, p.z, p.y) : 0) + 0.08;
        if (p.y <= flareFloor) {
          p.y = flareFloor;
          f.landed = true;
          f.vel.set(0, 0, 0);
          f.pulseCd = 0;
        }
      }
      f.life -= dt;
      const flicker = 0.78 + Math.sin((time || 0) * 34 + i * 2.1) * 0.22;
      const fade = Math.max(0, Math.min(1, f.life / 1.5));
      f._lightInt = 2.6 * flicker * fade;
      if (f.glow) {
        const s = (1.1 + flicker * 0.45) * (0.4 + 0.6 * fade);
        f.glow.scale.set(s, s, 1);
      }
      if (f.landed && !f.isRemote && f.life > 0.2) {
        f.pulseCd -= dt;
        if (f.pulseCd <= 0) {
          f.pulseCd = 0.95;
          this.onFlarePulse && this.onFlarePulse(p);
        }
      }
      if (f.life <= 0) {
        if (f.mesh) {
          f.mesh.visible = false;
          if (f.mesh.parent) f.mesh.parent.remove(f.mesh);
          if (!this._flarePool) this._flarePool = [];
          this._flarePool.push(f.mesh);
        }
        this.activeFlares.splice(i, 1);
      }
    }
    // Bind pre-allocated pooled PointLights to the most recent burning flares (never add/remove lights in scene!)
    const activeCount = this.activeFlares.length;
    for (let li = 0; li < pool.length; li++) {
      const fIdx = activeCount - 1 - li;
      if (fIdx >= 0) {
        const f = this.activeFlares[fIdx];
        const p = f.mesh.position;
        pool[li].position.set(p.x, p.y + 0.24, p.z);
        pool[li].intensity = f._lightInt || 0;
      } else if (pool[li].intensity !== 0) {
        pool[li].intensity = 0;
      }
    }
  };

  Player.prototype.nearestDownedTeammate = function () {
    if (!this.getRemotePlayers || this.downed || this.hidden) return null;
    const map = this.getRemotePlayers();
    if (!map) return null;
    let best = null, bd2 = 2.6 * 2.6;
    map.forEach(rp => {
      if (!rp || rp.alive === false || !rp.downed || rp.hidden) return;
      if (Math.abs((rp.pos.y || 0) - this.pos.y) > 1.8) return;
      const dx = rp.pos.x - this.pos.x, dz = rp.pos.z - this.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd2) { bd2 = d2; best = rp; }
    });
    return best;
  };

  Player.prototype.damage = function (amount, cause) {
    if (this.downed || this.health <= 0 || (this.reviveGrace || 0) > 0) return;
    if ((LO.admin && LO.admin.god) || this.adminGod) return;
    const isHardcore = !!(LO.activeRunMods && LO.activeRunMods.hardcore);
    const hasHealth = !LO.ver || LO.ver().health;
    const dDmg = (activeDiff().damageMult || 1) * (LO.activeRunMods && LO.activeRunMods.glassCannon ? 2 : 1) * (this._gearAegisCore ? 0.5 : 1);
    const scaled = Math.max(0, Math.round(amount * dDmg));
    if (scaled > 0) this._aegisRegenDelay = 2.5;
    if (isHardcore && scaled > 0) {
      this.runDamageTaken = (this.runDamageTaken || 0) + Math.max(scaled, this.health);
      this.health = 0;
    } else {
      const actual = hasHealth ? Math.min(this.health, scaled) : this.health;
      this.runDamageTaken = (this.runDamageTaken || 0) + Math.max(0, actual);
      this.health = hasHealth ? Math.max(0, this.health - scaled) : 0;
    }
    this.shake = Math.max(this.shake, 0.3);
    this.onDamage && this.onDamage(scaled, cause);
    if (this.health <= 0) this.onDeath && this.onDeath(cause);
  };

  const _fwdTmp = new V3();
  Player.prototype.nearestHideSpot = function () {
    let best = null, bd2 = 1.7 * 1.7;
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const list = this.world.hideSpots;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.disabled) continue;
      if (Math.abs((s.baseY || 0) - this.pos.y) > 1.5) continue;
      const dx = s.interact.x - this.pos.x, dz = s.interact.z - this.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= bd2) continue;
      const tx = s.pos.x - this.pos.x, tz = s.pos.z - this.pos.z;
      const facing = (tx * _fwdTmp.x + tz * _fwdTmp.z) / (Math.hypot(tx, tz) || 1);
      if (facing > 0.3) { bd2 = d2; best = s; }
    }
    return best;
  };

  Player.prototype.nearestWallMap = function () {
    if (LO.ver && !LO.ver().townMap) return null;
    const wm = this.world && this.world.wallMap;
    if (!wm || wm.disabled || wm.taken || this.hidden) return null;
    if (Math.abs((wm.baseY !== undefined ? wm.baseY : 0.14) - this.pos.y) > 1.7) return null;
    const dx = wm.pos.x - this.pos.x, dz = wm.pos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 3.1 * 3.1) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return facing > 0.35 ? wm : null;
  };

  Player.prototype.nearestSheriffRadio = function () {
    if (LO.ver && !LO.ver().v285) return null;
    const sr = this.world && this.world.sheriffRadio;
    if (!sr || sr.used || sr.playing || this.hidden) return null;
    if (Math.abs((sr.baseY !== undefined ? sr.baseY : 0.14) - this.pos.y) > 1.8) return null;
    const dx = sr.pos.x - this.pos.x, dz = sr.pos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2.65 * 2.65) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return facing > 0.32 ? sr : null;
  };

  Player.prototype.nearestLadder = function () {
    if (this.hidden || this.onLadder || this.ladderCooldown > 0) return null;
    const lads = this.world && this.world.ladders;
    if (!lads || !lads.length) return null;
    for (let i = 0; i < lads.length; i++) {
      const l = lads[i];
      const cx = l.climbX !== undefined ? l.climbX : l.x;
      const cz = l.climbZ !== undefined ? l.climbZ : l.z;
      const tx = l.topX !== undefined ? l.topX : l.x;
      const tz = l.topZ !== undefined ? l.topZ : (l.z + 0.9);
      const rBot = l.radius;
      const rTop = rBot + 0.35;
      const atBot = Math.abs(this.pos.y - l.bottomY) < 1.5 && ((this.pos.x - cx) * (this.pos.x - cx) + (this.pos.z - cz) * (this.pos.z - cz)) <= rBot * rBot;
      const atTop = Math.abs(this.pos.y - l.topY) < 1.5 && ((this.pos.x - tx) * (this.pos.x - tx) + (this.pos.z - tz) * (this.pos.z - tz)) <= rTop * rTop;
      if (atBot || atTop) return l;
    }
    return null;
  };
  Player.prototype.mountLadder = function (lad) {
    if (!lad) return;
    const nearTop = Math.abs(this.pos.y - lad.topY) < Math.abs(this.pos.y - lad.bottomY);
    this.onLadder = lad;
    this.cameraUp = false;
    this.pos.x = lad.climbX !== undefined ? lad.climbX : lad.x;
    this.pos.z = lad.climbZ !== undefined ? lad.climbZ : lad.z;
    this.pos.y = nearTop ? Math.max(lad.bottomY + 0.5, lad.topY - 0.55) : lad.bottomY + 0.22;
    this.vel.set(0, 0, 0);
    this.yaw = lad.mountYaw !== undefined ? lad.mountYaw : Math.PI; // face toward steel rungs & deck
    this.fallPeakY = this.pos.y;
    this.ladderStepDist = 0;
    LO.audio.ladderStep && LO.audio.ladderStep();
  };
  Player.prototype.dismountLadder = function (end) {
    const lad = this.onLadder;
    if (!lad) return;
    this.onLadder = null;
    this.ladderCooldown = 0.45;
    this.vel.set(0, 0, 0);
    if (end === 'top' && lad.dismountTop) {
      this.pos.set(lad.dismountTop.x, lad.dismountTop.y, lad.dismountTop.z);
      this.onGround = true;
    } else if (lad.dismountBottom) {
      this.pos.set(lad.dismountBottom.x, lad.dismountBottom.y, lad.dismountBottom.z);
      this.onGround = true;
    }
    this.fallPeakY = this.pos.y;
    this.fallAir = 0;
    this.fallImpact = 0;
    LO.audio.ladderStep && LO.audio.ladderStep();
  };

  Player.prototype.nearestFuelCan = function () {
    const cans = this.world && this.world.fuelCans;
    if (!cans || this.hidden || this.onLadder) return null;
    let best = null, bestD2 = 2.4 * 2.4;
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    for (let i = 0; i < cans.length; i++) {
      const c = cans[i];
      if (c.taken || Math.abs((c.baseY || 0) - this.pos.y) > 1.8) continue;
      const dx = c.pos.x - this.pos.x, dz = c.pos.z - this.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > bestD2) continue;
      const d = Math.sqrt(d2);
      const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
      if (d < 1.35 || facing > 0.2) { bestD2 = d2; best = c; }
    }
    return best;
  };

  Player.prototype.nearestSatelliteDish = function () {
    const sd = this.world && this.world.satelliteDish;
    if (!sd || sd.taken || this.hidden || this.onLadder || this.onZipline) return null;
    if (Math.abs((sd.baseY || 0) - this.pos.y) > 1.8) return null;
    const dx = sd.pos.x - this.pos.x, dz = sd.pos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2.75 * 2.75) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return (d < 1.55 || facing > 0.15) ? sd : null;
  };

  Player.prototype.nearestBasementKey = function () {
    const bk = this.world && this.world.basementKey;
    if (!bk || bk.taken || this.hidden || this.onLadder || this.onZipline) return null;
    if (Math.abs((bk.baseY || 0) - (this.pos.y + 0.78)) > 2.2) return null;
    const dx = bk.pos.x - this.pos.x, dz = bk.pos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2.55 * 2.55) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return (d < 1.4 || facing > 0.15) ? bk : null;
  };

  Player.prototype.nearestBasementDoor = function () {
    const sb = this.world && this.world.secretBasement;
    if (!sb || this.hidden || this.onLadder || this.onZipline) return null;
    if (sb.hasRealStairs && !sb.locked) return null;
    if (Math.abs(this.pos.y) > 1.8) return null;
    const dx = sb.doorPos.x - this.pos.x, dz = sb.doorPos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2.75 * 2.75) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return (d < 1.65 || facing > 0.2) ? { kind: 'enter', sb } : null;
  };

  Player.prototype.nearestSignalStabilizer = function () {
    const st = this.world && this.world.signalStabilizer;
    if (!st || st.taken || this.hidden || (!this.inBasement && this.pos.y > -0.2)) return null;
    const dx = st.pos.x - this.pos.x, dz = st.pos.z - this.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2.85 * 2.85) return null;
    const d = Math.sqrt(d2);
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
    return (d < 1.65 || facing > 0.15) ? st : null;
  };

  Player.prototype.nearestBasementNote = function () {
    const notes = this.world && this.world.bmtNotes;
    if (!notes || !notes.length || this.hidden || (!this.inBasement && this.pos.y > -0.2)) return null;
    let best = null, bestD2 = 2.65 * 2.65;
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (!n || !n.pos) continue;
      const dx = n.pos.x - this.pos.x, dz = n.pos.z - this.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > bestD2) continue;
      const d = Math.sqrt(d2);
      const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
      if (d < 1.55 || facing > 0.18) { bestD2 = d2; best = n; }
    }
    return best;
  };

  Player.prototype.nearestGenerator = function () {
    const gens = this.world && this.world.generators;
    if (!gens || this.hidden || this.onLadder) return null;
    let best = null, bestD2 = 2.9 * 2.9;
    _fwdTmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    for (let i = 0; i < gens.length; i++) {
      const g = gens[i];
      if (Math.abs(this.pos.y) > 2.0) continue;
      const dx = g.pos.x - this.pos.x, dz = g.pos.z - this.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > bestD2) continue;
      const d = Math.sqrt(d2);
      const facing = (dx * _fwdTmp.x + dz * _fwdTmp.z) / (d || 1);
      if (d < 1.75 || facing > 0.15) { bestD2 = d2; best = g; }
    }
    return best;
  };

  Player.prototype.nearestTowerConsole = function () {
    const ct = this.world && this.world.cellTower;
    if (!ct || this.hidden || this.onLadder || this.onZipline) return null;
    if (Math.abs(this.pos.y - ct.deckY) > 1.7) return null;
    const dx = ct.consolePos.x - this.pos.x, dz = ct.consolePos.z - this.pos.z;
    return (dx * dx + dz * dz) <= 2.45 * 2.45 ? ct : null;
  };

  Player.prototype.nearestZipline = function () {
    const ct = this.world && this.world.cellTower;
    const zip = ct && ct.zipline;
    if (!zip || this.hidden || this.onLadder || this.onZipline || (this.ziplineCooldown || 0) > 0) return null;
    if (Math.abs(this.pos.y - ct.deckY) > 1.8) return null;
    const dx = zip.mountPos.x - this.pos.x, dz = zip.mountPos.z - this.pos.z;
    const r = zip.interactRadius || 2.55;
    return (dx * dx + dz * dz) <= r * r ? zip : null;
  };

  Player.prototype.mountZipline = function (zip) {
    if (!zip) return false;
    this.onZipline = { zip, t: 0, dur: zip.duration || 2.9 };
    this.cameraUp = false;
    this.crouch = 0;
    this.vel.set(0, 0, 0);
    this.pos.copy(zip.startPos);
    this.yaw = zip.yaw;
    this.pitch = -0.14;
    this.fallPeakY = this.pos.y;
    this.fallAir = 0;
    this.fallImpact = 0;
    this.spike = 0;
    this.noiseRadius = 0;
    if (zip.setTrolleyFrac) zip.setTrolleyFrac(0);
    if (this.onZiplineMount) this.onZiplineMount(zip);
    return true;
  };

  Player.prototype.dismountZipline = function () {
    const zl = this.onZipline;
    if (!zl) return;
    const zip = zl.zip;
    this.onZipline = null;
    this.ziplineCooldown = 0.65;
    this.vel.set(0, 0, 0);
    const fy = this.world && this.world.floorHeightAt ? this.world.floorHeightAt(zip.endPos.x, zip.endPos.z, 1.5) : 0;
    this.pos.set(zip.endPos.x, fy, zip.endPos.z);
    this.onGround = true;
    this.fallPeakY = this.pos.y;
    this.fallAir = 0;
    this.fallImpact = 0;
    this.spike = 0;
    this.noiseRadius = 0;
    if (zip.setTrolleyFrac) zip.setTrolleyFrac(0);
  };

  Player.prototype.nearestEvacCar = function () {
    const ec = this.world && this.world.evacCar;
    if (!ec || !ec.active || this.hidden || this.onLadder || this.pos.y > 2.2) return null;
    const dx = ec.pos.x - this.pos.x, dz = ec.pos.z - this.pos.z;
    return (dx * dx + dz * dz) <= 4.3 * 4.3 ? ec : null;
  };

  Player.prototype.toggleMap = function (force) {
    if (LO.ver && !LO.ver().townMap) return;
    const isAdmin = !!(LO.isLocalAdmin && LO.isLocalAdmin());
    if (!this.hasMap && !isAdmin) {
      if (force !== false) this.hint && this.hint('Find the town map on a building wall first.');
      return;
    }
    const next = force !== undefined ? !!force : !this.mapOpen;
    if (next === this.mapOpen) return;
    this.mapOpen = next;
    if (this.mapOpen) this.cameraUp = false;
    LO.audio.click(this.mapOpen);
  };

  // ---------- climbing in and out: the door/lid swings open, you move, it closes ----------
  const HIDE_ANIM = 1.0;
  const smooth = t => t * t * (3 - 2 * t);
  function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
  Player.prototype.startHideAnim = function (spot, dir) {
    if (dir === 'in' && this.adrenalineArmed) this.startWinded();
    this.hideSpotType = spot.type || 'locker';
    const baseY = spot.baseY || 0;
    this.hideAnim = {
      spot, dir, t: 0,
      fromPos: dir === 'in' ? new V3(this.pos.x, this.pos.y + 1.62, this.pos.z) : spot.pos.clone(),
      toPos: dir === 'in' ? spot.pos.clone() : new V3(spot.exit.x, baseY + 1.62, spot.exit.z),
      fromYaw: this.yaw, toYaw: spot.yaw + Math.PI,
      fromPitch: this.pitch,
    };
    LO.audio.hideDoor();
  };
  Player.prototype.updateHideAnim = function (dt) {
    const A = this.hideAnim, sp = A.spot;
    A.t = Math.min(1, A.t + dt / HIDE_ANIM);
    const t = A.t;
    // open (0-35%), hold while you move (35-65%), close (65-100%)
    const open = t < 0.35 ? smooth(t / 0.35) : t < 0.65 ? 1 : 1 - smooth((t - 0.65) / 0.35);
    sp.setOpen && sp.setOpen(open);
    const m = smooth(Math.max(0, Math.min(1, (t - 0.2) / 0.55)));
    const cam = this.camera;
    cam.position.lerpVectors(A.fromPos, A.toPos, m);
    this.yaw = A.fromYaw + angDiff(A.fromYaw, A.toYaw) * m;
    this.pitch = A.fromPitch * (1 - m);
    cam.rotation.order = 'YXZ'; cam.rotation.set(this.pitch, this.yaw, 0);
    this.hideView = A.dir === 'in' ? t > 0.82 : t < 0.18;
    if (t >= 1) {
      this.hideAnim = null;
      sp.setOpen && sp.setOpen(0);
      LO.audio.click(false);
      if (A.dir === 'in') {
        this.flashOn = false;
        this.hidden = sp;
        this.onHide && this.onHide();
      } else {
        this.pos.set(sp.exit.x, sp.baseY || 0, sp.exit.z);
        this.yaw = sp.yaw + Math.PI;
        this.spike = Math.max(this.spike, NOISE.hide);
        this.fallPeakY = this.pos.y;
        this.fallAir = 0;
        this.fallImpact = 0;
      }
    }
  };

  Player.prototype.interact = function () {
    if (this.hideAnim || this.onZipline) return;
    this._promptScanT = 0;
    if (this.mapOpen) {
      this.mapOpen = false;
      LO.audio.click(false);
      return;
    }
    if (this.hidden) {
      const s = this.hidden;
      this.hidden = null;
      this.startHideAnim(s, 'out');
      return;
    }
    if (this.onLadder) {
      const lad = this.onLadder;
      if (this.pos.y >= lad.topY - 1.2) this.dismountLadder('top');
      else if (this.pos.y <= lad.bottomY + 1.2) this.dismountLadder('bottom');
      return;
    }
    const evCar = this.nearestEvacCar();
    if (evCar) {
      this.onEvacuate && this.onEvacuate();
      return;
    }
    const tc = this.nearestTowerConsole();
    const zip = this.nearestZipline();
    if (zip && (!tc || Math.hypot(zip.mountPos.x - this.pos.x, zip.mountPos.z - this.pos.z) < Math.hypot(tc.consolePos.x - this.pos.x, tc.consolePos.z - this.pos.z))) {
      this.mountZipline(zip);
      return;
    }
    if (tc) {
      this.onTowerUpload && this.onTowerUpload(tc);
      return;
    }
    if (zip) {
      this.mountZipline(zip);
      return;
    }
    const gen = this.nearestGenerator();
    if (gen) {
      this.onGeneratorRestore && this.onGeneratorRestore(gen);
      return;
    }
    const stab = this.nearestSignalStabilizer();
    if (stab) {
      this.onStabilizerPickup && this.onStabilizerPickup(stab);
      return;
    }
    const bNote = this.nearestBasementNote();
    if (bNote) {
      this.onBasementNoteRead && this.onBasementNoteRead(bNote);
      return;
    }
    const bKey = this.nearestBasementKey();
    if (bKey) {
      this.onBasementKeyPickup && this.onBasementKeyPickup(bKey);
      return;
    }
    const bDoor = this.nearestBasementDoor();
    if (bDoor) {
      this.onBasementDoorUse && this.onBasementDoorUse(bDoor);
      return;
    }
    const sd = this.nearestSatelliteDish();
    if (sd) {
      this.onDishPickup && this.onDishPickup(sd);
      return;
    }
    const fc = this.nearestFuelCan();
    if (fc) {
      this.onFuelPickup && this.onFuelPickup(fc);
      return;
    }
    const nvgC = this.nearestNvgCrate();
    if (nvgC) {
      nvgC.taken = true;
      if (nvgC.group) nvgC.group.visible = false;
      this.hasNvg = true;
      LO.audio.pickup && LO.audio.pickup();
      this.onNvgPickup && this.onNvgPickup(nvgC);
      this.hint && this.hint(LO.isTouch
        ? 'Night Vision Goggles equipped! Tap NVG to toggle, FLASH to dispel The Mimic (10s CD).'
        : 'Night Vision Goggles collected! Press [4] to toggle, [V] or Click to FLASH Mimic (10s CD).', 5200);
      return;
    }
    const sr = this.nearestSheriffRadio();
    if (sr) {
      this.onSheriffRadioUse && this.onSheriffRadioUse(sr);
      return;
    }
    const wm = this.nearestWallMap();
    if (wm) {
      wm.taken = true;
      if (wm.mesh) wm.mesh.visible = false;
      if (wm.building) wm.building.hasMap = false;
      this.hasMap = true;
      this.cameraUp = false;
      this.mapOpen = true;
      LO.audio.pickup();
      this.onMapTaken && this.onMapTaken();
      const isAdmin = !!(LO.isLocalAdmin && LO.isLocalAdmin());
      this.hint && this.hint(isAdmin
        ? 'Town Map collected — upgraded Admin Map remains active on Tab.'
        : `Town Map collected! Press ${LO.isTouch ? 'MAP' : 'M or Tab'} anytime to view.`, 5500);
      return;
    }
    const lad = this.nearestLadder();
    if (lad) {
      this.mountLadder(lad);
      return;
    }
    const s = this.nearestHideSpot();
    if (s && s._occupiedBy) {
      LO.audio.knock && LO.audio.knock();
      this.hint && this.hint('Someone is already hiding inside.');
      return;
    }
    if (s && s.lockedUntil && s.lockedUntil > performance.now() / 1000) {
      LO.audio.knock && LO.audio.knock();
      this.hint && this.hint('It won\'t let you in.');
      return;
    }
    if (s) {
      this.cameraUp = false;
      this.startHideAnim(s, 'in');
    }
  };

  // ------------------------------------------------------------
  //  PHOTOGRAPHY
  // ------------------------------------------------------------
  const _dir = new V3(), _fwd = new V3();
  Player.prototype.findEvidence = function () {
    const cam = this.camera;
    cam.getWorldDirection(_fwd);
    let best = null, bestScore = -1, tooFar = null;
    const evList = this.world.evidence;
    for (let i = 0; i < evList.length; i++) {
      const ev = evList[i];
      if (ev.found) continue;
      _dir.copy(ev.pos).sub(cam.position);
      const dist = _dir.length();
      _dir.divideScalar(dist || 1);
      const ang = Math.acos(Math.max(-1, Math.min(1, _dir.dot(_fwd))));
      const maxAng = THREE.MathUtils.degToRad(ev.ground ? 20 : 16);
      if (ang > maxAng) continue;
      if (dist > ev.maxDist) { if (dist < ev.maxDist * 2.2) tooFar = ev; continue; }
      if (this.world.segmentHitsTree && this.world.segmentHitsTree(cam.position.x, cam.position.z, ev.pos.x, ev.pos.z)) continue;
      const margin = ev.margin || (ev.id === 'police' ? 3 : ev.id === 'tower' ? 2 : 1.2);
      if (this.world.raycastFast) {
        const hitDist = this.world.raycastFast(cam.position.x, cam.position.y, cam.position.z, _dir.x, _dir.y, _dir.z, dist, true);
        if (hitDist < dist - margin) continue;
      } else {
        this.raycaster.set(cam.position, _dir);
        this.raycaster.far = dist;
        const occl = this.world.queryOccluders
          ? this.world.queryOccluders(cam.position.x, cam.position.z, ev.pos.x, ev.pos.z)
          : this.world.occluders;
        const hits = this.raycaster.intersectObjects(occl, false);
        if (hits.length && hits[0].distance < dist - margin) continue;
        if (this.world.evOccluders.length) {
          const hits2 = this.raycaster.intersectObjects(this.world.evOccluders, false);
          if (hits2.length && hits2[0].distance < dist - margin) continue;
        }
      }
      const score = 1 - ang / maxAng;
      if (score > bestScore) { bestScore = score; best = ev; }
    }
    if (best) return { ev: best, ok: true };
    if (tooFar) return { ev: tooFar, ok: false };
    return null;
  };

  Player.prototype.takePhoto = function () {
    if (this.photoCooldown > 0) return;
    this.photoCooldown = 1.2;
    LO.audio.shutter();
    this.burst.intensity = 14;
    this.spike = Math.max(this.spike, NOISE.shutter);
    this.onDiscreteNoise && this.onDiscreteNoise(this.pos, NOISE.shutter, 'shutter');
    const res = this.findEvidence();
    const ev = res && res.ok ? res.ev : null;
    const Vp = LO.ver ? LO.ver() : { exposure: true };
    if (Vp.exposure && !this.calm && this.exposure >= EXPO.SHOW) {
      // photographing the Exposure banishes it — but the flash burns you
      this.exposure = 0;
      this.damage(EXPO.BANISH_DMG, 'exposure');
      if (this.health > 0) this.onExposure && this.onExposure('banish');
    } else if (Vp.exposure && !ev && !this.calm) {
      // wasted flashes (using the camera as a light) draw it in faster
      this.exposure += EXPO.WASTED;
    }
    this.onPhoto && this.onPhoto(ev);
  };
})();
