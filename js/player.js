// ============================================================
//  THE LOUD ONE — the player: movement, noise, stamina,
//  flashlight, photo camera and hiding
// ============================================================
(function () {
  const V3 = THREE.Vector3;
  const RADIUS = 0.35;
  const _throwDir = new V3();

  // noise radii in metres: how far away Siren Head can hear each thing
  const NOISE = {
    flashlight: 9, crouch: 4, walk: 16, sprint: 46,
    jump: 30, land: 36, shutter: 14, hide: 5, kicked: 42,
  };
  const TENANT_LIMIT = 14;
  const TENANT_HURT = 10;    // seconds of hiding before it starts to hurt you
  const TENANT_DAMAGE = 30;
  const MAX_ROCKS = 3;
  const MAX_BATTERIES = 2;
  const MAX_BANDAGES = 2;
  const MAX_FLARES = 2;
  // THE EXPOSURE: appears in the viewfinder after 4s of camera use, lunges at 10s
  const EXPO = { SHOW: 4, LUNGE: 10, DECAY: 0.6, WASTED: 2.5, LUNGE_DMG: 40, BANISH_DMG: 25 };
  LO.EXPO = EXPO;
  LO.MAX_ROCKS = MAX_ROCKS;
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

    // flashlight
    this.flash = new THREE.SpotLight(0xfff1d6, 0, 48, 0.5, 0.45, 1.3);
    this.flash.position.set(0.28, -0.22, 0);
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0.1, -0.1, -10);
    camera.add(this.flash); camera.add(this.flashTarget);
    this.flash.target = this.flashTarget;
    const sh = LO.settings.shadows;
    this.flash.shadow.bias = -0.0005;
    this.flash.shadow.camera.near = 0.3;
    this.setShadowMode(sh);
    // camera flash burst
    this.burst = new THREE.PointLight(0xffffff, 0, 30, 1.5);
    camera.add(this.burst);
    scene.add(camera);

    this.raycaster = new THREE.Raycaster();
    this.reset(world.spawn, 0);
    this.bindInput();
  }
  LO.Player = Player;

  Player.prototype.setShadowMode = function (sh) {
    if (!this.flash) return;
    const enabled = sh !== 'off';
    const wantSize = sh === 'high' ? 768 : 512;
    this.flash.castShadow = enabled;
    if (enabled && this.flash.shadow) {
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
    this.panting = 0;
    LO.audio && LO.audio.setBreathing && LO.audio.setBreathing(0);
    this.battery = 100;
    this.flashOn = false;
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
    (this.projectiles || []).forEach(r => r.mesh.parent && r.mesh.parent.remove(r.mesh));
    this.projectiles = [];
    (this.activeFlares || []).forEach(f => {
      if (f.mesh && f.mesh.parent) f.mesh.parent.remove(f.mesh);
      if (f.light && f.light.parent) f.light.parent.remove(f.light);
    });
    this.activeFlares = [];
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
      if (e.code === 'Space') e.preventDefault();
      if (self.downed) return;
      if (e.code === 'KeyF') self.toggleFlash();
      if (e.code === 'KeyE' && !e.repeat) self.interact();
      if (e.code === 'KeyQ' && !self.mapOpen) self.cameraUp = !self.cameraUp;
      if (e.code === 'KeyG' && !e.repeat) self.throwRock();
      if ((e.code === 'Digit1' || e.code === 'Numpad1') && !e.repeat) self.useBattery();
      if ((e.code === 'Digit2' || e.code === 'Numpad2') && !e.repeat) self.useBandage();
      if ((e.code === 'Digit3' || e.code === 'Numpad3') && !e.repeat) self.throwFlare();
      if (e.code === 'KeyM' || e.code === 'Tab') {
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
        else self.hint && self.hint('Raise your camera first — hold RIGHT MOUSE or press Q' + (LO.isTouch ? ' (tap CAMERA)' : ''));
      }
    };
    const onMouseUp = e => { if (e.button === 2) self.cameraUp = false; };
    const onContextMenu = e => e.preventDefault();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('contextmenu', onContextMenu);
    this._boundHandlers = { onKeyDown, onKeyUp, onMouseMove, onMouseDown, onMouseUp, onContextMenu };
  };

  Player.prototype.dispose = function () {
    const h = this._boundHandlers;
    if (h) {
      window.removeEventListener('keydown', h.onKeyDown);
      window.removeEventListener('keyup', h.onKeyUp);
      document.removeEventListener('mousemove', h.onMouseMove);
      document.removeEventListener('mousedown', h.onMouseDown);
      document.removeEventListener('mouseup', h.onMouseUp);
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
        if (f && f.light && f.light.parent) f.light.parent.remove(f.light);
      }
      this.activeFlares.length = 0;
    }
    if (this.camera) {
      if (this.flash && this.flash.parent === this.camera) this.camera.remove(this.flash);
      if (this.flashTarget && this.flashTarget.parent === this.camera) this.camera.remove(this.flashTarget);
      if (this.burst && this.burst.parent === this.camera) this.camera.remove(this.burst);
      if (this.camera.parent) this.camera.parent.remove(this.camera);
    }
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
    LO.audio.click(this.flashOn);
    this.onFlashToggle && this.onFlashToggle(this.flashOn);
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
    if (this.downed) {
      this.flashOn = false;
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
      if ((LO.admin && LO.admin.infStamina) || (LO.activeRunMods && LO.activeRunMods.infStamina)) {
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
      const tm = this.touchMove;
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
      if (!(adm.infStamina || (LO.activeRunMods && LO.activeRunMods.infStamina))) {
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
      if (!(adm.infStamina || (LO.activeRunMods && LO.activeRunMods.infStamina))) this.stamina = Math.min(maxStam, this.stamina + 14 * dt);
      else this.stamina = maxStam;
      if (zl.t >= 1) {
        this.dismountZipline();
      }
    } else {
      this.hideTime = Math.max(0, this.hideTime - dt * 0.5);
      // ---------- movement ----------
      const wantCrouch = !this.downed && (k.KeyC || k.ControlLeft || k.ControlRight);
      this.crouch += ((wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);
      let fwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      let str = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      // analog touch joystick
      const tm = this.touchMove;
      let analog = 1;
      if (tm && Math.hypot(tm.x, tm.y) > 0.15) { fwd = -tm.y; str = tm.x; analog = Math.min(1, Math.hypot(tm.x, tm.y)); }
      moving = fwd !== 0 || str !== 0;
      const wantSprint = !this.downed && (k.ShiftLeft || k.ShiftRight) && moving && fwd > 0.3 && !wantCrouch && !this.cameraUp;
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
      const speedMult = (adm.speedMult || 1) * pSpeedMult;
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
        if (this.pos.y < 0.1) this.pos.y = 0.1;
        this.onGround = this.pos.y <= 0.11;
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
        if (this.rootPinTimer > 0 && !this.adminFrozen) {
          if (k.Space) {
            k.Space = false;
            this.rootPinTimer = Math.max(0, this.rootPinTimer - 0.65);
            this.shake = Math.max(this.shake, 0.16);
            this.spike = Math.max(this.spike, 4.5);
            LO.audio.rootSnareFree && LO.audio.rootSnareFree();
          }
        } else if (!this.adminFrozen && !this.downed && k.Space && this.onGround && (adm.infStamina || (LO.activeRunMods && LO.activeRunMods.infStamina) || this.stamina > 12) && !wantCrouch) {
          this.vel.y = adm.superJump ? 8.8 : 4.6; this.onGround = false;
          this.fallPeakY = this.pos.y;
          if (!(adm.infStamina || (LO.activeRunMods && LO.activeRunMods.infStamina))) this.stamina -= 12;
          this.spike = Math.max(this.spike, NOISE.jump);
          this.onDiscreteNoise && this.onDiscreteNoise(this.pos, NOISE.jump, 'jump');
          LO.audio.jumpGrunt();
          k.Space = false;
        }
        const prevY = this.pos.y, wasOnGround = this.onGround;
        if (wasOnGround) this.fallPeakY = prevY;
        else this.fallPeakY = Math.max(this.fallPeakY !== undefined ? this.fallPeakY : prevY, prevY);
        this.vel.y -= 13 * dt;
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

      // stamina
      const hasInfStamina = !!(adm.infStamina || (LO.activeRunMods && LO.activeRunMods.infStamina));
      if (hasInfStamina) {
        this.stamina = maxStam;
        this.exhausted = false;
        this.windedTimer = 0;
        this.panting = 0;
      } else if (sprinting) {
        if (this.evacAdrenaline && this.adrenaline > 0) {
          this.stamina = maxStam;
        } else {
          const Vst = LO.ver ? LO.ver() : { staminaBuff: true };
          const baseDrain = Vst.staminaBuff ? (this.evacSpeedBoost ? 8.0 : 10.5) : 21;
          this.stamina -= (this.adrenaline > 0 ? 4.5 : baseDrain) * dt;
          if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; this.panting = 1; }
        }
      } else {
        this.stamina = Math.min(maxStam, this.stamina + (moving ? 9 : 15) * windedMult * dt);
      }
      if (!hasInfStamina) {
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
        if (!lastH || Math.hypot(this.pos.x - lastH.x, this.pos.z - lastH.z) >= 0.9) {
          this.posHistory.push({ x: this.pos.x, z: this.pos.z, t: time || 0 });
          if (this.posHistory.length > 44) this.posHistory.shift();
        }
      }
    }

    // ---------- battery ----------
    const admB = LO.admin || {};
    if (admB.infBattery) {
      this.battery = 100;
    } else if (this.flashOn) {
      this.battery = Math.max(0, this.battery - dt * 100 / 360);
      if (this.battery <= 0) { this.flashOn = false; LO.audio.click(false); this.hint && this.hint('The flashlight died.'); }
    }
    let flick = 0;
    if (this.flashOn && this.battery < 15 && Math.random() < 0.08) flick = 1;
    // the Sneaky One makes the light stutter while it's behind you
    if (this.flickerForce && Math.random() < 0.35) flick = 1;
    this.flash.distance = admB.flashBoost ? 115 : 48;
    this.flash.angle = admB.flashBoost ? 0.72 : 0.5;
    this.flash.intensity = this.flashOn ? (flick ? (this.flickerForce ? 0.02 : 0.3) : 1) * (LO.settings.lighting === 'simple' ? 3 : 8) * (admB.flashBoost ? 2.4 : 1) * Math.min(1, 0.4 + this.battery / 40) : 0;
    LO.audio.setFlashlightBuzz(this.flashOn, this.battery < 15 ? 1 : 0);

    // ---------- noise ----------
    // every source STACKS: walking with the light on is louder than either alone
    const Vn = LO.ver ? LO.ver() : { forestRing: true };
    let n = 0;
    if (this.downed) {
      n = moving ? 2 : 0;
    } else {
      if (this.flashOn) n += NOISE.flashlight;
      if (this.moving && !this.hidden) {
        n += this.sprinting ? NOISE.sprint : this.crouch > 0.5 ? NOISE.crouch : NOISE.walk;
        if (Vn.forestRing && inForest) n += this.sprinting ? 8 : this.crouch > 0.5 ? 2.5 : 5;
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
    else {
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
      for (let pi = 0; pi < pickups.length; pi++) {
        const p = pickups[pi];
        if (p.taken) continue;
        if (p.type === 'rock' && !Vs.rocks) continue;
        const pdx = p.pos.x - this.pos.x, pdz = p.pos.z - this.pos.z;
        if (pdx * pdx + pdz * pdz < 1.96 &&
            Math.abs((p.baseY !== undefined ? p.baseY : (p.pos.y || 0)) - (this.pos.y + 0.5)) < 1.9) {
          if (p.type === 'rock') {
            if (this.rocks >= MAX_ROCKS) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`You can only carry ${MAX_ROCKS} rocks.`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.rocks++;
            LO.audio.click(false);
            this.onPickup && this.onPickup(pi, 'rock');
            this.hint && this.hint(`Rock picked up (${this.rocks}/${MAX_ROCKS}). ${LO.isTouch ? 'Tap THROW' : 'Press G'} to throw and distract it.`);
            continue;
          }
          if (p.type === 'bandage') {
            if (this.bandages >= MAX_BANDAGES) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Bandages full (${MAX_BANDAGES}/${MAX_BANDAGES}).`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.bandages++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'bandage');
            this.hint && this.hint(`Bandage picked up (${this.bandages}/${MAX_BANDAGES}). Press 2 to heal +40 HP.`);
            continue;
          }
          if (p.type === 'flare') {
            if (this.flares >= MAX_FLARES) {
              if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Noise Flares full (${MAX_FLARES}/${MAX_FLARES}).`); }
              continue;
            }
            p.taken = true; p.mesh.visible = false;
            this.flares++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'flare');
            this.hint && this.hint(`Noise Flare picked up (${this.flares}/${MAX_FLARES}). Press 3 to throw a 52m decoy.`);
            continue;
          }
          // battery pickup: store spare (up to 2) or auto-charge if spares are full
          if (this.batteries < MAX_BATTERIES) {
            p.taken = true; p.mesh.visible = false;
            this.batteries++;
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'battery');
            this.hint && this.hint(`Battery collected (${this.batteries}/${MAX_BATTERIES}). Press 1 to load (+45%).`);
          } else if (this.battery < 98) {
            p.taken = true; p.mesh.visible = false;
            this.battery = Math.min(100, this.battery + 45);
            LO.audio.pickup();
            this.onPickup && this.onPickup(pi, 'battery');
            this.hint && this.hint('Spare Batteries full (2/2) — loaded +45% charge directly.');
          } else {
            if (!p.fullWarned) { p.fullWarned = true; this.hint && this.hint(`Batteries full (${MAX_BATTERIES}/${MAX_BATTERIES}).`); }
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
      const eHeld = !!(k.KeyE || this.touchHoldUse);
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
          const fc = this.nearestFuelCan();
          const sr = this.nearestSheriffRadio();
          const wm = this.nearestWallMap();
          const lad = this.nearestLadder();
          const sp = this.nearestHideSpot();
          if (evCar) this.prompt = '<kbd>E</kbd>Evacuate in Patrol Car';
          else if (pickZipFirst) this.prompt = this.getZiplinePrompt ? this.getZiplinePrompt(zip) : '<kbd>E</kbd>Ride Zipline Down (Silent)';
          else if (tc) this.prompt = this.getTowerPrompt ? this.getTowerPrompt() : '<kbd>E</kbd>Cell Tower Uplink';
          else if (zip) this.prompt = this.getZiplinePrompt ? this.getZiplinePrompt(zip) : '<kbd>E</kbd>Ride Zipline Down (Silent)';
          else if (gen) this.prompt = gen.active ? 'Generator Online (Powering Grid)' : (this.fuelCans > 0 ? `<kbd>E</kbd>Fuel & Start Generator (${this.fuelCans}/3 Cans)` : 'Generator Offline — Need Fuel Can');
          else if (sd) this.prompt = '<kbd>E</kbd>Pick Up Satellite Dish';
          else if (fc) this.prompt = this.fuelCans >= 3 ? 'Fuel Capacity Full (3/3 Cans)' : '<kbd>E</kbd>Take Fuel Can';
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
    else if (this.zoom > 0.5) this.exposure += dt;
    else this.exposure = Math.max(0, this.exposure - dt * EXPO.DECAY);
    if (Vs.exposure && !extLock && !admB.noExposure && this.exposure >= EXPO.LUNGE) {
      this.exposure = 0;
      this.cameraUp = false;
      this.damage(EXPO.LUNGE_DMG, 'exposure');
      if (this.health > 0) this.onExposure && this.onExposure('lunge');
    }
    this.vfTimer -= dt;
    if (this.cameraUp && this.vfTimer <= 0) { this.vfTimer = 0.12; this.vfTarget = this.findEvidence(); }
    this.burst.intensity *= Math.exp(-dt * 25);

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
    const shScale = perfProf ? perfProf.shakeScale : 1;
    const swScale = perfProf ? perfProf.shockwaveScale : 1;
    const dzScale = perfProf ? perfProf.dizzyScale : 1;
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
    const boostFov = this.sprinting ? (this.adrenaline > 0 ? 5.5 : (this.evacSpeedBoost ? 3.2 : 0)) : 0;
    const fov = LO.settings.fov * (1 - this.zoom * 0.35) + boostFov + dz * Math.sin(dtz * 3.7) * 5.5 + fa * 6.5 - fi * 3.5 + swFov;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }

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
    const dir = _throwDir;
    this.camera.getWorldDirection(dir);
    const mesh = new THREE.Mesh(rockGeo, rockMat);
    mesh.position.copy(this.camera.position).addScaledVector(dir, 0.6);
    this.scene.add(mesh);
    const vel = dir.clone().multiplyScalar(17); vel.y += 4.5;
    this.projectiles.push({ mesh, vel, spin: new V3(Math.random() * 9, Math.random() * 9, 0) });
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
      r.mesh.rotation.x += r.spin.x * dt; r.mesh.rotation.y += r.spin.y * dt;
      const rockFloor = (W.floorHeightAt ? W.floorHeightAt(p.x, p.z, p.y) : 0) + 0.12;
      if (p.y <= rockFloor) {
        p.y = rockFloor;
        this.projectiles.splice(i, 1);
        LO.audio.rockClack(p);
        this.onRockLand && this.onRockLand(p.clone());
        // the rock stays where it lands and can be picked up again
        W.pickups.push({ type: 'rock', mesh: r.mesh, pos: r.mesh.position, baseY: rockFloor, taken: false });
      }
    }
  };

  // ------------------------------------------------------------
  //  SURVIVAL ITEMS — Battery [1], Bandage [2], Noise Flare [3]
  // ------------------------------------------------------------
  Player.prototype.useBattery = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    const infBat = !!(LO.admin && LO.admin.infBattery);
    if (!infBat && (this.batteries || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.hint && this.hint('No spare batteries.');
      return false;
    }
    if (this.battery >= 99.5) {
      this.hint && this.hint('Flashlight battery is already full.');
      return false;
    }
    if (!infBat) this.batteries--;
    this.battery = Math.min(100, this.battery + 45);
    LO.audio.pickup && LO.audio.pickup();
    this.hint && this.hint(`Loaded spare battery (+45%).`);
    return true;
  };

  Player.prototype.useBandage = function () {
    if (!this.enabled || this.downed || this.alive === false || this.adminFrozen) return false;
    if ((this.bandages || 0) <= 0) {
      LO.audio.click && LO.audio.click(false);
      this.hint && this.hint('No bandages carried.');
      return false;
    }
    if (this.health >= 100 && (!this.dizzy || this.dizzy <= 0) && (!this.trapSlowTimer || this.trapSlowTimer <= 0)) {
      this.hint && this.hint('Already at full health.');
      return false;
    }
    this.bandages--;
    this.health = Math.min(100, (this.health || 0) + 40);
    this.dizzy = 0;
    this.trapSlowTimer = Math.min(this.trapSlowTimer || 0, 0.4);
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

  Player.prototype.spawnFlareProjectile = function (origin, vel, isRemote) {
    const grp = new THREE.Group();
    const stick = new THREE.Mesh(_flareGeo, _flareBodyMat);
    const spMat = new THREE.SpriteMaterial({ map: _flareGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Sprite(spMat);
    glow.position.set(0.11, 0.02, 0);
    glow.scale.set(1.2, 1.2, 1);
    grp.add(stick, glow);
    grp.position.copy(origin);
    this.scene.add(grp);
    const light = new THREE.PointLight(0xff3824, 2.4, 20, 1.6);
    light.position.copy(origin);
    this.scene.add(light);
    LO.audio.flareIgnite && LO.audio.flareIgnite(origin);
    this.activeFlares.push({
      mesh: grp,
      glow,
      glowMat: spMat,
      light,
      vel: vel.clone(),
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
      this.hint && this.hint('No noise flares carried.');
      return false;
    }
    this.flares--;
    const dir = _throwDir;
    this.camera.getWorldDirection(dir);
    const origin = this.camera.position.clone().addScaledVector(dir, 0.55);
    const vel = dir.clone().multiplyScalar(15.5); vel.y += 4.2;
    this.spawnFlareProjectile(origin, vel, false);
    this.onFlareThrow && this.onFlareThrow(origin, vel);
    this.spike = Math.max(this.spike, 4);
    LO.audio.jumpGrunt && LO.audio.jumpGrunt();
    return true;
  };

  Player.prototype.updateFlares = function (dt, time) {
    const W = this.world;
    if (!this.activeFlares || !this.activeFlares.length) return;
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
      if (f.light) {
        f.light.position.set(p.x, p.y + 0.24, p.z);
        f.light.intensity = 2.6 * flicker * fade;
      }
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
        if (f.mesh && f.mesh.parent) f.mesh.parent.remove(f.mesh);
        if (f.light && f.light.parent) f.light.parent.remove(f.light);
        if (f.glowMat && f.glowMat.dispose) f.glowMat.dispose();
        this.activeFlares.splice(i, 1);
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
    if (isHardcore && amount > 0) {
      this.health = 0;
    } else {
      this.health = hasHealth ? Math.max(0, this.health - amount) : 0;
    }
    this.shake = Math.max(this.shake, 0.3);
    this.onDamage && this.onDamage(amount, cause);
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
