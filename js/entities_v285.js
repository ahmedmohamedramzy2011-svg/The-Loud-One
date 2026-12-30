// ============================================================
//  THE LOUD ONE — v2.8.5 Entities
//  1. The Trailhound (Phenomenon-246)  — Episodic Anti-Backtracking Stalker
//     * Flees immediately into the forest if Siren Head gets close
//  2. The Mimic (Phenomenon-255)       — Audio & Co-op Paranoia Decoy
//  3. The Timber Mimic (False Pine)    — Weeping-Angel Woodland Predator
//  4. The Root-Snare (Hollow Stalker)  — DOORS-style Trail Thorn Trap
//  5. The Carrion Flock (Wraith Crows) — Stealth Roost / Static & Siren Alarm
// ============================================================
window.LO = window.LO || {};

(function () {
  const V3 = THREE.Vector3;
  const AMBUSH_MIN_T = 90;
  const AMBUSH_MAX_T = 300;
  const AMBUSH_MIN_GAP = 20;

  const _crowPose = {
    fold: 1, flap: 0, wristLag: 0, tailFan: 0.12, legTuck: 0,
    bodyPitch: undefined, bodyRoll: 0, headPitch: undefined, headYaw: 0, headRoll: 0,
  };
  function _setCrowPose(fold, flap, wristLag, tailFan, legTuck, bodyPitch, bodyRoll, headPitch, headYaw, headRoll) {
    _crowPose.fold = fold;
    _crowPose.flap = flap;
    _crowPose.wristLag = wristLag;
    _crowPose.tailFan = tailFan;
    _crowPose.legTuck = legTuck;
    _crowPose.bodyPitch = bodyPitch;
    _crowPose.bodyRoll = bodyRoll;
    _crowPose.headPitch = headPitch;
    _crowPose.headYaw = headYaw;
    _crowPose.headRoll = headRoll;
    return _crowPose;
  }

  function rng32(seed) {
    let a = (seed >>> 0) || 285285285;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function EntitiesV285(scene, world, seed) {
    this.scene = scene;
    this.world = world;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.onDiscover = null;     // fn(entityId)
    this.onInvestigate = null;  // fn(entityId)
    this.onCrowAlert = null;    // fn(pos, noiseRadius)
    this.onHint = null;         // fn(text, durationMs)
    this.onDamage = null;       // fn(amount, cause)

    this._rand = rng32(seed || 0x285BEEF);
    this._camDir = new V3();
    this._toEnt = new V3();
    this._tmpA = new V3();
    this._tmpB = new V3();

    this._initMaterials();
    this._buildTrailhound();
    this._buildMimic();
    this._buildTimbers();
    this._buildRootSnares();
    this._buildCrowFlocks();
    this.setShadowMode(LO.settings.shadows);
    this.reset();
  }
  LO.EntitiesV285 = EntitiesV285;

  EntitiesV285.prototype.setShadowMode = function (sh) {
    const on = (sh || (LO.settings && LO.settings.shadows) || 'off') !== 'off';
    if (!this.root) return;
    this.root.traverse(o => {
      if (o.isMesh) {
        const m = o.material;
        const skip = !!(m && (m.isMeshBasicMaterial || (m.transparent && m.depthWrite === false)));
        o.castShadow = on && !skip;
        o.receiveShadow = on && !skip;
      }
    });
  };

  EntitiesV285.prototype._nextAmbushTime = function () {
    return AMBUSH_MIN_T + this._rand() * (AMBUSH_MAX_T - AMBUSH_MIN_T);
  };

  EntitiesV285.prototype._nextHoundTime = function () {
    const d = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
    const minT = (d && typeof d.houndMinT === 'number') ? d.houndMinT : AMBUSH_MIN_T;
    const maxT = (d && typeof d.houndMaxT === 'number') ? d.houndMaxT : AMBUSH_MAX_T;
    return minT + this._rand() * (maxT - minT);
  };

  EntitiesV285.prototype._canStartAmbush = function () {
    const amb = LO.ambush;
    if (!amb) return true;
    const now = amb.now || 0;
    const minGap = amb.minGap || AMBUSH_MIN_GAP;
    const lastSpawn = amb.lastSpawnAt !== undefined ? amb.lastSpawnAt : -999;
    const lastEnd = amb.lastEndAt !== undefined ? amb.lastEndAt : -999;
    const minReady = Math.max(amb.gapUntil || 0, lastSpawn + minGap, lastEnd + minGap);
    return !amb.active && now >= minReady;
  };

  EntitiesV285.prototype._claimAmbush = function (tag) {
    LO.ambush = LO.ambush || { active: null, gapUntil: 0, now: 0 };
    LO.ambush.active = tag;
    LO.ambush.lastSpawnAt = LO.ambush.now || 0;
  };

  EntitiesV285.prototype._releaseAmbush = function (tag, applyGap) {
    const amb = LO.ambush;
    if (!amb || (tag && amb.active !== tag)) return;
    amb.active = null;
    if (applyGap !== false) {
      const now = amb.now || 0;
      const minGap = amb.minGap || AMBUSH_MIN_GAP;
      amb.lastEndAt = now;
      amb.gapUntil = Math.max(amb.gapUntil || 0, now + minGap);
    }
  };

  EntitiesV285.prototype._initMaterials = function () {
    const simple = LO.settings && LO.settings.lighting === 'simple';
    const M = (o) => simple ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85 }, o));
    this.mats = {
      bone: M({ color: 0xc2b8a3, roughness: 0.72 }),
      houndHide: M({ color: 0x1e1918, roughness: 0.92 }),
      amberEye: new THREE.MeshBasicMaterial({ color: 0xffa638 }),
      mimicSkin: M({ color: 0x9aa0a6, roughness: 0.68 }),
      mimicCoat: M({ color: 0x16181c, roughness: 0.95 }),
      mimicHem: M({ color: 0x0e1013, roughness: 0.98 }),
      mimicHollow: M({ color: 0x060709, roughness: 0.96 }),
      mimicEye: new THREE.MeshBasicMaterial({ color: 0xeaf4ff }),
      pineBark: M({ color: 0x2f2419, roughness: 0.96 }),
      pineNeedle: M({ color: 0x152518, roughness: 0.94 }),
      timberGlow: new THREE.MeshBasicMaterial({ color: 0xffb347 }),
      rootMud: new THREE.MeshBasicMaterial({ color: 0x1b1511, transparent: true, opacity: 0.92, depthWrite: false }),
      rootBriar: M({ color: 0x2c1b14, roughness: 0.9 }),
      rootThorn: M({ color: 0x5c231a, roughness: 0.75 }),
      rootSpore: new THREE.MeshBasicMaterial({ color: 0xb97b2c }),
      crowBlack: M({ color: 0x0f1014, roughness: 0.86, metalness: 0.05 }),
      crowSheen: M({ color: 0x1d2230, roughness: 0.42, metalness: 0.24 }),
      crowWingTip: M({ color: 0x07080b, roughness: 0.92, metalness: 0.02 }),
      crowEye: new THREE.MeshBasicMaterial({ color: 0xff2820 }),
      crowPupil: new THREE.MeshBasicMaterial({ color: 0x120202 }),
      crowBeak: M({ color: 0x3f3a35, roughness: 0.40, metalness: 0.15 }),
      crowTalon: M({ color: 0x26221f, roughness: 0.64, metalness: 0.10 }),
    };
  };

  // ============================================================
  //  1. THE TRAILHOUND (Phenomenon-246)
  // ============================================================
  EntitiesV285.prototype._buildTrailhound = function () {
    const g = new THREE.Group();
    g.visible = false;

    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 1.45), this.mats.houndHide);
    spine.position.set(0, 0.76, 0);
    g.add(spine);

    for (let i = -2; i <= 2; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 5, 10, Math.PI * 1.25), this.mats.bone);
      rib.position.set(0, 0.74, i * 0.22);
      rib.rotation.x = Math.PI * 0.5;
      rib.rotation.z = -Math.PI * 0.62;
      g.add(rib);
    }

    const head = new THREE.Group();
    head.position.set(0, 0.92, 0.82);
    const skull = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.62, 6), this.mats.bone);
    skull.rotation.x = Math.PI * 0.5;
    skull.position.z = 0.22;
    head.add(skull);
    [-0.12, 0.12].forEach(sx => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 5), this.mats.bone);
      horn.position.set(sx, 0.16, -0.04);
      horn.rotation.x = -0.55;
      horn.rotation.z = sx < 0 ? 0.35 : -0.35;
      head.add(horn);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), this.mats.amberEye);
      eye.position.set(sx * 0.68, 0.05, 0.24);
      head.add(eye);
    });
    g.add(head);

    const legs = [];
    [[-0.20, 0.55], [0.20, 0.55], [-0.20, -0.55], [0.20, -0.55]].forEach(([lx, lz]) => {
      const piv = new THREE.Group();
      piv.position.set(lx, 0.72, lz);
      const limb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.76, 0.11), this.mats.houndHide);
      limb.position.y = -0.36;
      piv.add(limb);
      g.add(piv);
      legs.push(piv);
    });

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.75, 5), this.mats.houndHide);
    tail.rotation.x = -Math.PI * 0.42;
    tail.position.set(0, 0.84, -0.95);
    g.add(tail);

    this.root.add(g);
    this.hound = {
      group: g,
      head,
      legs,
      pos: g.position,
      yaw: 0,
      state: 'cooldown', // 'cooldown' | 'scent_lock' | 'lunge' | 'flee'
      timer: AMBUSH_MIN_T,
      scentLeft: 0,
      scentDuration: 12,
      backtrack: 0,
      touchCd: 0,
      phase: 0,
      fleeDir: new V3(1, 0, 0),
    };
  };

  // ============================================================
  //  2. THE MIMIC (Phenomenon-255)
  // ============================================================
  EntitiesV285.prototype._buildMimic = function () {
    const g = new THREE.Group();
    g.visible = false;

    const trueGroup = new THREE.Group();
    g.add(trueGroup);

    // Floating body pivot so the legless figure hovers slightly above ground (~0.48m clearance)
    const body = new THREE.Group();
    trueGroup.add(body);

    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.30, 0.92, 8), this.mats.mimicCoat);
    coat.position.y = 1.06;
    body.add(coat);

    // Tattered lower coat strips showing open air beneath (no legs)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const stripH = 0.16 + (i % 2) * 0.08;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.11, stripH, 0.04), this.mats.mimicHem);
      strip.position.set(Math.sin(a) * 0.25, 0.60 - stripH * 0.42, Math.cos(a) * 0.25);
      strip.rotation.y = a;
      strip.rotation.x = 0.14;
      body.add(strip);
    }

    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.24), this.mats.mimicCoat);
    shoulders.position.y = 1.50;
    body.add(shoulders);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 8, 1, true), this.mats.mimicHem);
    collar.position.y = 1.59;
    body.add(collar);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.20, 7), this.mats.mimicSkin);
    neck.position.set(0, 1.66, 0.01);
    body.add(neck);

    const head = new THREE.Group();
    head.position.set(0, 1.85, 0.02);
    head.rotation.z = 0.22;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), this.mats.mimicSkin);
    face.scale.set(0.82, 1.24, 0.88);
    head.add(face);
    [-0.072, 0.072].forEach(ex => {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 6), this.mats.mimicHollow);
      socket.scale.set(1.0, 1.15, 0.45);
      socket.position.set(ex, 0.045, 0.162);
      head.add(socket);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 6), this.mats.mimicEye);
      eye.position.set(ex, 0.045, 0.184);
      head.add(eye);
    });
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.032, 0.035), this.mats.mimicHollow);
    mouth.position.set(0, -0.095, 0.172);
    head.add(mouth);
    // Faint cold-slate silhouette rim behind the shoulders so the floating form reads eerily in fog
    const rimTex = this.world && this.world.glowTex ? this.world.glowTex('rgba(165,195,220,0.42)') : null;
    const rimSprite = rimTex ? new THREE.Sprite(new THREE.SpriteMaterial({
      map: rimTex, transparent: true, opacity: 0.24, depthWrite: false,
    })) : null;
    if (rimSprite) {
      rimSprite.scale.set(1.55, 2.35, 1);
      rimSprite.position.set(0, 1.32, -0.22);
      body.add(rimSprite);
    }
    this._mimicRimSprite = rimSprite;
    body.add(head);

    const arms = [];
    [-0.27, 0.27].forEach((ax, idx) => {
      const arm = new THREE.Group();
      arm.position.set(ax, 1.50, 0.02);
      arm.rotation.z = idx ? -0.14 : 0.18;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.48, 0.095), this.mats.mimicCoat);
      upper.position.y = -0.24;
      arm.add(upper);
      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.085, idx ? 0.44 : 0.38, 0.085), this.mats.mimicHem);
      forearm.position.set(0, idx ? -0.66 : -0.63, 0.04);
      forearm.rotation.x = -0.16;
      arm.add(forearm);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.15, 0.045), this.mats.mimicSkin);
      hand.position.set(0, idx ? -0.92 : -0.86, 0.08);
      hand.rotation.x = -0.22;
      arm.add(hand);
      body.add(arm);
      arms.push(arm);
    });

    // Reusable Co-op investigator disguise rig (rotated PI so RemotePlayer -Z front matches Mimic +Z front)
    const disguiseGroup = new THREE.Group();
    disguiseGroup.visible = false;
    disguiseGroup.rotation.y = Math.PI;
    g.add(disguiseGroup);

    const simple = LO.settings && LO.settings.lighting === 'simple';
    const RM = (o) => simple
      ? new THREE.MeshLambertMaterial(o)
      : new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.82, metalness: 0.05 }, o));
    const dJacketMat = RM({ color: 0x365270 });
    const dTrimMat = RM({ color: 0x1b1d21 });
    const dPantsMat = RM({ color: 0x202328 });
    const dSkinMat = RM({ color: 0xc2ab93 });
    const dPackMat = RM({ color: 0x2a2722 });
    const dMetalMat = RM({ color: 0x484d54, metalness: 0.55, roughness: 0.45 });
    const dBadgeMat = new THREE.MeshBasicMaterial({ color: 0x4a78a8 });
    const dLensMat = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });

    const dHip = new THREE.Group();
    dHip.position.set(0, 0.88, 0);
    disguiseGroup.add(dHip);

    const dPelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.24), dPantsMat);
    dPelvis.position.y = 0.02;
    dHip.add(dPelvis);

    const dThighG = new THREE.BoxGeometry(0.16, 0.42, 0.17);
    const dShinG = new THREE.BoxGeometry(0.13, 0.40, 0.14);
    const dBootG = new THREE.BoxGeometry(0.14, 0.10, 0.23);
    [-1, 1].forEach(side => {
      const thigh = new THREE.Group();
      thigh.position.set(side * 0.125, -0.02, 0);
      dHip.add(thigh);
      const tMesh = new THREE.Mesh(dThighG, dPantsMat);
      tMesh.position.y = -0.20;
      thigh.add(tMesh);

      const knee = new THREE.Group();
      knee.position.y = -0.41;
      thigh.add(knee);
      const sMesh = new THREE.Mesh(dShinG, dPantsMat);
      sMesh.position.y = -0.19;
      knee.add(sMesh);

      const bMesh = new THREE.Mesh(dBootG, dTrimMat);
      bMesh.position.set(0, -0.40, -0.04);
      knee.add(bMesh);
    });

    const dTorso = new THREE.Group();
    dTorso.position.y = 0.10;
    dHip.add(dTorso);

    const dChest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.26), dJacketMat);
    dChest.position.y = 0.28;
    dTorso.add(dChest);

    const dCollar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.22), dTrimMat);
    dCollar.position.set(0, 0.57, 0);
    dTorso.add(dCollar);

    const dBadge = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.27), dBadgeMat);
    dBadge.position.set(0, 0.47, 0);
    dTorso.add(dBadge);

    const dPack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.40, 0.15), dPackMat);
    dPack.position.set(0, 0.30, 0.18);
    dTorso.add(dPack);

    const dHeadPivot = new THREE.Group();
    dHeadPivot.position.set(0, 0.62, 0);
    dTorso.add(dHeadPivot);

    const dHeadMesh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.27, 0.25), dSkinMat);
    dHeadMesh.position.y = 0.14;
    dHeadPivot.add(dHeadMesh);

    const dCap = new THREE.Mesh(new THREE.BoxGeometry(0.265, 0.11, 0.265), dTrimMat);
    dCap.position.y = 0.24;
    dHeadPivot.add(dCap);

    const dStrap = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.04, 0.27), dPackMat);
    dStrap.position.y = 0.21;
    dHeadPivot.add(dStrap);

    const dLampHousing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.05), dMetalMat);
    dLampHousing.position.set(0, 0.21, -0.14);
    dHeadPivot.add(dLampHousing);

    const dLens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 8), dLensMat);
    dLens.position.set(0, 0.21, -0.168);
    dLens.rotation.y = Math.PI;
    dHeadPivot.add(dLens);

    const dConeLen = 11.5;
    const dConeGeo = new THREE.ConeGeometry(2.5, dConeLen, 14, 1, true);
    dConeGeo.translate(0, -dConeLen * 0.5, 0);
    dConeGeo.rotateX(Math.PI / 2);
    const dConeMat = new THREE.MeshBasicMaterial({
      color: 0xffe8be,
      transparent: true,
      opacity: 0.085,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    const dCone = new THREE.Mesh(dConeGeo, dConeMat);
    dCone.position.set(0.12, 0.16, -0.22);
    dCone.visible = false;
    dHeadPivot.add(dCone);

    const dArmG = new THREE.BoxGeometry(0.12, 0.48, 0.12);
    const dArmL = new THREE.Group();
    dArmL.position.set(-0.30, 0.50, 0);
    dTorso.add(dArmL);
    const dArmLMesh = new THREE.Mesh(dArmG, dJacketMat);
    dArmLMesh.position.y = -0.21;
    dArmL.add(dArmLMesh);

    const dArmR = new THREE.Group();
    dArmR.position.set(0.30, 0.50, 0);
    dTorso.add(dArmR);
    const dArmRMesh = new THREE.Mesh(dArmG, dJacketMat);
    dArmRMesh.position.y = -0.21;
    dArmR.add(dArmRMesh);

    const dTorchGroup = new THREE.Group();
    dTorchGroup.position.set(0, -0.44, -0.10);
    dArmR.add(dTorchGroup);
    const dTorchBodyG = new THREE.CylinderGeometry(0.032, 0.026, 0.22, 8);
    dTorchBodyG.rotateX(Math.PI / 2);
    dTorchGroup.add(new THREE.Mesh(dTorchBodyG, dMetalMat));

    const dTagCanvas = (typeof document !== 'undefined' && document.createElement) ? document.createElement('canvas') : null;
    if (dTagCanvas) {
      dTagCanvas.width = 256;
      dTagCanvas.height = 64;
    }
    const dTagCtx = dTagCanvas && dTagCanvas.getContext ? dTagCanvas.getContext('2d') : null;
    const dTagTex = dTagCanvas ? new THREE.CanvasTexture(dTagCanvas) : null;
    if (dTagTex && THREE.sRGBEncoding !== undefined) dTagTex.encoding = THREE.sRGBEncoding;
    const dTagMat = new THREE.SpriteMaterial({
      map: dTagTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const dTagSprite = new THREE.Sprite(dTagMat);
    dTagSprite.scale.set(1.35, 0.34, 1);
    dTagSprite.position.set(0, 2.02, 0);
    disguiseGroup.add(dTagSprite);

    this.root.add(g);
    this.mimic = {
      group: g,
      trueGroup,
      disguiseGroup,
      disguiseTorso: dTorso,
      disguiseHeadPivot: dHeadPivot,
      disguiseArmL: dArmL,
      disguiseArmR: dArmR,
      disguiseJacketMat: dJacketMat,
      disguiseBadgeMat: dBadgeMat,
      disguiseLensMat: dLensMat,
      disguiseCone: dCone,
      disguiseTagSprite: dTagSprite,
      disguiseTagCanvas: dTagCanvas,
      disguiseTagCtx: dTagCtx,
      disguiseTagTex: dTagTex,
      disguised: false,
      disguisePlayerId: null,
      disguiseName: '',
      disguiseColor: '',
      disguiseJacketHex: 0x365270,
      disguiseFlashOn: false,
      body,
      head,
      arms,
      pos: g.position,
      yaw: 0,
      state: 'cooldown', // 'cooldown' | 'lurk' | 'gaze_lock' | 'surge'
      timer: AMBUSH_MIN_T,
      windowLeft: 0,
      decoyCd: 0,
      reveal: 0,
      gazeTime: 0,
      enrageLimit: 4.0,
      flickerCount: 0,
      flickerTarget: 6,
      flickerDisrupt: 0,
      lastDecoyText: '',
    };
  };

  EntitiesV285.prototype._setMimicDisguise = function (target) {
    const m = this.mimic;
    if (!m) return false;
    if (!target) {
      m.disguised = false;
      m.disguisePlayerId = null;
      m.disguiseName = '';
      m.disguiseFlashOn = false;
      if (m.trueGroup) m.trueGroup.visible = true;
      if (m.disguiseGroup) {
        m.disguiseGroup.visible = false;
        m.disguiseGroup.position.set(0, 0, 0);
      }
      if (m.disguiseCone) m.disguiseCone.visible = false;
      if (m.disguiseLensMat && m.disguiseLensMat.color) m.disguiseLensMat.color.setHex(0x2a2a2a);
      return false;
    }

    const nextName = String(target.name || 'INVESTIGATOR');
    const nextColor = target.color || '#4a78a8';
    const nextJacketHex = target.jacketHex !== undefined ? target.jacketHex : 0x365270;
    const nextFlash = !!target.flashOn;

    m.disguised = true;
    m.disguisePlayerId = target.id !== undefined ? target.id : null;
    if (m.disguiseName !== nextName || m.disguiseColor !== nextColor) {
      m.disguiseName = nextName;
      m.disguiseColor = nextColor;
      const g2 = m.disguiseTagCtx;
      if (g2) {
        g2.clearRect(0, 0, 256, 64);
        g2.fillStyle = 'rgba(8, 8, 10, 0.72)';
        g2.fillRect(18, 14, 220, 36);
        g2.strokeStyle = nextColor;
        g2.lineWidth = 3;
        g2.strokeRect(18, 14, 220, 36);
        g2.fillStyle = nextColor;
        g2.fillRect(24, 20, 8, 24);
        g2.fillStyle = '#e8e2d4';
        g2.font = 'bold 21px "Courier New", monospace';
        g2.textAlign = 'center';
        g2.textBaseline = 'middle';
        g2.fillText(nextName.slice(0, 14), 134, 33);
        if (m.disguiseTagTex) m.disguiseTagTex.needsUpdate = true;
      }
      if (m.disguiseBadgeMat && m.disguiseBadgeMat.color) {
        m.disguiseBadgeMat.color.set(nextColor);
      }
    }
    if (m.disguiseJacketHex !== nextJacketHex) {
      m.disguiseJacketHex = nextJacketHex;
      if (m.disguiseJacketMat && m.disguiseJacketMat.color) {
        m.disguiseJacketMat.color.setHex(nextJacketHex);
      }
    }
    m.disguiseFlashOn = nextFlash;
    if (m.disguiseLensMat && m.disguiseLensMat.color) {
      m.disguiseLensMat.color.setHex(nextFlash ? 0xfff4cf : 0x2a2a2a);
    }
    if (m.disguiseCone) m.disguiseCone.visible = nextFlash;
    if (m.trueGroup) m.trueGroup.visible = false;
    if (m.disguiseGroup) m.disguiseGroup.visible = true;
    return true;
  };

  EntitiesV285.prototype._pickMimicDisguise = function (ctx, preferCurrent) {
    const m = this.mimic;
    if (!m) return false;
    const targets = (ctx && ctx.isCoop && Array.isArray(ctx.coopTargets) && ctx.coopTargets.length > 0)
      ? ctx.coopTargets
      : null;
    if (!targets) {
      this._setMimicDisguise(null);
      return false;
    }
    if (preferCurrent && m.disguised && m.disguisePlayerId !== null) {
      for (let i = 0; i < targets.length; i++) {
        if (targets[i] && targets[i].id === m.disguisePlayerId) {
          this._setMimicDisguise(targets[i]);
          return true;
        }
      }
    }
    const chosen = targets[(this._rand() * targets.length) | 0];
    this._setMimicDisguise(chosen || null);
    return !!chosen;
  };

  // ============================================================
  //  3. THE TIMBER MIMIC (False Pine)
  // ============================================================
  EntitiesV285.prototype._buildTimbers = function () {
    this.timbers = [];
    const anchors = [
      [126, 78],
      [-128, 86],
      [-124, -92],
      [124, -96],
    ];
    const isTimberClear = (x, z) => {
      if (Math.hypot(x - 140, z - 27) < 16) return false;
      if (this.world && this.world.cellTower && this.world.cellTower.pos && Math.hypot(x - this.world.cellTower.pos.x, z - this.world.cellTower.pos.z) < 14) return false;
      const cols = (this.world && this.world.colliders) || [];
      for (let ci = 0; ci < cols.length; ci++) {
        const c = cols[ci];
        if (c.disabled || c.maxY < 0.4) continue;
        if (x > c.minX - 2.0 && x < c.maxX + 2.0 && z > c.minZ - 2.0 && z < c.maxZ + 2.0) return false;
      }
      const trees = (this.world && this.world.treeColliders) || [];
      for (let ti = 0; ti < trees.length; ti++) {
        const tr = trees[ti];
        const rr = (tr.r || 0.5) + 2.4;
        const dx = x - tr.x, dz = z - tr.z;
        if (dx * dx + dz * dz < rr * rr) return false;
      }
      return true;
    };
    for (let i = 0; i < 3; i++) {
      const [ax, az] = anchors[(i + (this._rand() * 2) | 0) % anchors.length];
      let px = ax + (this._rand() - 0.5) * 14;
      let pz = az + (this._rand() - 0.5) * 14;
      for (let tries = 0; tries < 24; tries++) {
        const [ca, cb] = anchors[(i + tries) % anchors.length];
        const cx = ca + (this._rand() - 0.5) * 26;
        const cz = cb + (this._rand() - 0.5) * 26;
        if (Math.max(Math.abs(cx), Math.abs(cz)) >= 117 && Math.max(Math.abs(cx), Math.abs(cz)) <= 146 && isTimberClear(cx, cz)) {
          px = cx; pz = cz; break;
        }
      }
      const g = new THREE.Group();
      g.position.set(px, 0, pz);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 5.2, 7), this.mats.pineBark);
      trunk.position.y = 2.6;
      g.add(trunk);

      [3.4, 5.1, 6.7].forEach((cy, ti) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1 - ti * 0.42, 2.5 - ti * 0.25, 7), this.mats.pineNeedle);
        cone.position.y = cy;
        g.add(cone);
      });

      const facePanel = new THREE.Group();
      facePanel.position.set(0, 1.78, 0.43);
      facePanel.visible = false;
      [-0.11, 0.11].forEach(ex => {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.036, 0.045), this.mats.timberGlow);
        slit.position.set(ex, 0.14, 0.045);
        slit.rotation.z = ex < 0 ? -0.18 : 0.18;
        facePanel.add(slit);
      });
      const maw = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.38, 0.055), this.mats.timberGlow);
      maw.position.set(0, -0.16, 0.03);
      facePanel.add(maw);
      g.add(facePanel);

      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.14), this.mats.pineBark);
      armL.position.set(-0.48, 1.65, 0.22);
      armL.rotation.z = 0.24;
      armL.visible = false;
      const armR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 0.14), this.mats.pineBark);
      armR.position.set(0.48, 1.65, 0.22);
      armR.rotation.z = -0.24;
      armR.visible = false;
      g.add(armL, armR);

      this.root.add(g);
      this.timbers.push({
        id: 'timber_' + i,
        group: g,
        facePanel,
        armL,
        armR,
        homeX: px,
        homeZ: pz,
        pos: g.position,
        yaw: 0,
        state: 'dormant', // 'dormant' | 'stalk' | 'cooldown'
        cooldown: 0,
        stareTime: 0,
        stepCd: 0,
        isWatched: false,
      });
    }
  };

  // ============================================================
  //  4. THE ROOT-SNARE (Hollow Stalker — DOORS Snare inspired)
  // ============================================================
  EntitiesV285.prototype._buildRootSnares = function () {
    this.snares = [];
    const spots = [];
    const W = this.world;
    if (W && Array.isArray(W.trails) && W.trails.length) {
      for (let ti = 0; ti < W.trails.length; ti++) {
        const pts = W.trails[ti].pts || [];
        for (let pi = 1; pi < pts.length - 1; pi += 2) {
          const [tx, tz] = pts[pi];
          // Avoid Lookout Tower clearing and town core
          if (Math.hypot(tx - 140, tz - 27) < 16) continue;
          if (Math.max(Math.abs(tx), Math.abs(tz)) < 114) continue;
          spots.push([tx + (this._rand() - 0.5) * 1.4, tz + (this._rand() - 0.5) * 1.4]);
        }
      }
    }
    if (!spots.length) {
      spots.push([123, 46], [134, 96], [-27, 128], [-126, 62], [-128, -54], [96, -135]);
    }
    const maxSnares = Math.min(9, spots.length);
    for (let i = 0; i < maxSnares; i++) {
      const idx = Math.floor((i / maxSnares) * spots.length);
      const [sx, sz] = spots[idx];
      const g = new THREE.Group();
      g.position.set(sx, 0, sz);

      // Base ring & roots stay buried underground so only thorn tips break the surface
      const mud = new THREE.Mesh(new THREE.CircleGeometry(1.05, 10), this.mats.rootMud);
      mud.rotation.x = -Math.PI / 2;
      mud.position.y = -0.28;
      g.add(mud);

      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 5, 10), this.mats.rootBriar);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = -0.26;
      g.add(coil);

      const thorns = [];
      const thornPivs = [];
      const ringSpecs = [];
      for (let k = 0; k < 7; k++) {
        ringSpecs.push({ a: (k / 7) * Math.PI * 2 + 0.18, r: 0.56 + (k % 2) * 0.12 });
      }
      ringSpecs.push({ a: 0.7, r: 0.22 }, { a: 3.85, r: 0.24 });
      for (let k = 0; k < ringSpecs.length; k++) {
        const { a, r } = ringSpecs[k];
        const piv = new THREE.Group();
        piv.position.set(Math.cos(a) * r, -0.52, Math.sin(a) * r);
        piv.rotation.y = -a + Math.PI * 0.5;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.74, 5), this.mats.rootThorn);
        spike.position.y = 0.37;
        spike.rotation.x = 0.16; // mostly buried; only ~0.21m thorn tips poke above soil
        piv.add(spike);
        g.add(piv);
        thorns.push(spike);
        thornPivs.push(piv);
      }

      this.root.add(g);
      this.snares.push({
        id: 'rootsnare_' + i,
        group: g,
        thorns,
        thornPivs,
        homeX: sx,
        homeZ: sz,
        pos: g.position,
        cooldown: 0,
        snapT: 0, // > 0 while visually snapped up
      });
    }
  };

  // ============================================================
  //  5. THE CARRION FLOCK (Wraith Crows)
  // ============================================================
  EntitiesV285.prototype.poseCrow = function (b, opts) {
    if (!b) return;
    const o = opts || {};
    const fold = o.fold !== undefined ? o.fold : 1;
    const flap = o.flap || 0;
    const wristLag = o.wristLag || 0;
    const tailFan = o.tailFan !== undefined ? o.tailFan : (1 - fold * 0.75);
    const legTuck = o.legTuck !== undefined ? o.legTuck : 0;

    if (b.bodyGroup) {
      b.bodyGroup.rotation.x = o.bodyPitch !== undefined ? o.bodyPitch : (-0.18 * fold);
      b.bodyGroup.rotation.z = o.bodyRoll || 0;
    }
    if (b.head) {
      b.head.rotation.x = o.headPitch !== undefined ? o.headPitch : (0.12 * fold);
      b.head.rotation.y = o.headYaw || 0;
      b.head.rotation.z = o.headRoll || 0;
    }
    if (b.tail) {
      b.tail.rotation.x = 0.24 - (1 - fold) * 0.34;
      b.tail.scale.set(0.58 + tailFan * 0.65, 1, 1);
    }
    if (b.legL && b.legR) {
      const lx = legTuck * 0.95;
      b.legL.rotation.x = lx;
      b.legR.rotation.x = lx;
    }
    // Folded pose sweeps wings backward along flanks/back; spread pose extends along ±X for flight
    if (b.wingL) {
      b.wingL.rotation.x = -fold * 0.12;
      b.wingL.rotation.y = -fold * 1.26;
      b.wingL.rotation.z = fold * 0.24 + (1 - fold) * flap;
    }
    if (b.wingR) {
      b.wingR.rotation.x = -fold * 0.12;
      b.wingR.rotation.y = fold * 1.26;
      b.wingR.rotation.z = -fold * 0.24 - (1 - fold) * flap;
    }
    if (b.wristL) {
      b.wristL.rotation.y = -fold * 0.24 - (1 - fold) * 0.08;
      b.wristL.rotation.z = -fold * 0.14 + (1 - fold) * wristLag;
    }
    if (b.wristR) {
      b.wristR.rotation.y = fold * 0.24 + (1 - fold) * 0.08;
      b.wristR.rotation.z = fold * 0.14 - (1 - fold) * wristLag;
    }
  };

  EntitiesV285.prototype._buildCrowFlocks = function () {
    this.flocks = [];

    // Shared detailed corvid geometries across all 16 crows
    const torsoPts = [
      new THREE.Vector2(0.001, -0.175),
      new THREE.Vector2(0.036, -0.13),
      new THREE.Vector2(0.068, -0.05),
      new THREE.Vector2(0.084, 0.03),
      new THREE.Vector2(0.072, 0.105),
      new THREE.Vector2(0.044, 0.145),
      new THREE.Vector2(0.001, 0.162),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPts, 8);
    torsoGeo.rotateX(Math.PI * 0.5);
    torsoGeo.scale(0.86, 1.0, 1.0);

    const breastGeo = new THREE.SphereGeometry(0.062, 7, 6);
    breastGeo.scale(0.88, 0.92, 1.18);

    const ruffGeo = new THREE.ConeGeometry(0.030, 0.095, 4);
    ruffGeo.rotateX(-Math.PI * 0.5);

    const skullGeo = new THREE.SphereGeometry(0.054, 8, 6);
    skullGeo.scale(0.86, 0.88, 1.14);

    const crestGeo = new THREE.ConeGeometry(0.016, 0.068, 4);
    crestGeo.rotateX(-Math.PI * 0.5);

    const browGeo = new THREE.BoxGeometry(0.016, 0.012, 0.042);
    const eyeGeo = new THREE.SphereGeometry(0.0145, 6, 6);
    const pupilGeo = new THREE.SphereGeometry(0.0062, 5, 5);
    const cereGeo = new THREE.SphereGeometry(0.022, 6, 5);
    cereGeo.scale(0.85, 0.72, 1.05);

    const upperBeakGeo = new THREE.ConeGeometry(0.021, 0.084, 5);
    upperBeakGeo.rotateX(Math.PI * 0.5);
    upperBeakGeo.scale(0.70, 0.92, 1.0);

    const hookTipGeo = new THREE.ConeGeometry(0.010, 0.030, 4);
    hookTipGeo.rotateX(Math.PI * 0.5 + 0.55);

    const lowerBeakGeo = new THREE.ConeGeometry(0.014, 0.064, 4);
    lowerBeakGeo.rotateX(Math.PI * 0.5);
    lowerBeakGeo.scale(0.75, 0.70, 1.0);

    const tailFeatherGeo = new THREE.BoxGeometry(0.034, 0.008, 0.165);
    tailFeatherGeo.translate(0, 0, -0.082);

    const wingArmGeo = new THREE.BoxGeometry(0.155, 0.024, 0.042);
    const covertGeo = new THREE.BoxGeometry(0.155, 0.016, 0.072);
    const secFeatherGeo = new THREE.BoxGeometry(0.042, 0.008, 0.125);
    secFeatherGeo.translate(0, 0, -0.062);

    const alulaGeo = new THREE.ConeGeometry(0.010, 0.065, 4);
    alulaGeo.rotateZ(-Math.PI * 0.38);

    const primFeatherGeo = new THREE.BoxGeometry(0.195, 0.007, 0.028);
    const thighGeo = new THREE.ConeGeometry(0.023, 0.062, 6);
    thighGeo.rotateX(Math.PI);
    const tarsusGeo = new THREE.CylinderGeometry(0.0065, 0.0055, 0.068, 5);
    const toeGeo = new THREE.ConeGeometry(0.0045, 0.038, 4);
    toeGeo.rotateX(Math.PI * 0.5);

    const buildWing = (side) => {
      const wing = new THREE.Group();
      wing.position.set(side * 0.056, 0.045, 0.032);

      const arm = new THREE.Mesh(wingArmGeo, this.mats.crowSheen);
      arm.position.set(side * 0.075, 0, 0.008);
      wing.add(arm);

      const covert = new THREE.Mesh(covertGeo, this.mats.crowSheen);
      covert.position.set(side * 0.075, 0.004, -0.025);
      wing.add(covert);

      for (let s = 0; s < 4; s++) {
        const sec = new THREE.Mesh(secFeatherGeo, s % 2 === 0 ? this.mats.crowBlack : this.mats.crowSheen);
        sec.position.set(side * (0.032 + s * 0.034), -0.002 - s * 0.001, -0.022);
        sec.rotation.y = side * (0.10 + s * 0.035);
        wing.add(sec);
      }

      const wrist = new THREE.Group();
      wrist.position.set(side * 0.148, 0, -0.004);
      wing.add(wrist);

      const alula = new THREE.Mesh(alulaGeo, this.mats.crowSheen);
      alula.position.set(side * 0.015, 0.009, 0.024);
      alula.rotation.z = side > 0 ? -Math.PI * 0.38 : Math.PI * 0.38;
      if (side < 0) alula.scale.x = -1;
      wrist.add(alula);

      const primCount = 5;
      for (let p = 0; p < primCount; p++) {
        const pf = new THREE.Mesh(primFeatherGeo, p === 0 ? this.mats.crowSheen : this.mats.crowWingTip);
        const fanA = side * (-0.12 - p * 0.21);
        const lenScale = 1.12 - p * 0.13;
        pf.scale.set(lenScale, 1, 1);
        pf.rotation.y = fanA;
        pf.rotation.x = 0.04 * p;
        pf.position.set(
          Math.cos(fanA) * side * 0.092 * lenScale,
          -0.002 - p * 0.0015,
          -Math.sin(Math.abs(fanA)) * 0.088 * lenScale - 0.012
        );
        wrist.add(pf);
      }

      return { wing, wrist };
    };

    const buildLeg = (side) => {
      const leg = new THREE.Group();
      leg.position.set(side * 0.042, -0.042, -0.006);

      const thigh = new THREE.Mesh(thighGeo, this.mats.crowBlack);
      thigh.position.set(0, -0.022, 0.004);
      leg.add(thigh);

      const tarsus = new THREE.Mesh(tarsusGeo, this.mats.crowTalon);
      tarsus.position.set(0, -0.064, -0.004);
      tarsus.rotation.x = 0.14;
      leg.add(tarsus);

      const foot = new THREE.Group();
      foot.position.set(0, -0.096, 0.002);
      [-0.36, 0, 0.36].forEach(ta => {
        const toe = new THREE.Mesh(toeGeo, this.mats.crowTalon);
        toe.position.set(Math.sin(ta) * 0.016, 0.002, Math.cos(ta) * 0.018);
        toe.rotation.y = ta;
        toe.rotation.x = 0.12;
        foot.add(toe);
      });
      const hallux = new THREE.Mesh(toeGeo, this.mats.crowTalon);
      hallux.scale.set(0.85, 0.85, 0.72);
      hallux.position.set(0, 0.002, -0.016);
      hallux.rotation.y = Math.PI;
      hallux.rotation.x = 0.12;
      foot.add(hallux);
      leg.add(foot);
      return leg;
    };

    const centers = [
      [126, 12],
      [68, 134],
      [-132, 34],
      [-74, -132],
    ];
    for (let i = 0; i < centers.length; i++) {
      const [cx, cz] = centers[i];
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const birds = [];
      const count = 4;
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + i * 0.7;
        const rad = 1.05 + (b % 2) * 0.78;
        const bg = new THREE.Group();
        const bx = Math.cos(ang) * rad, bz = Math.sin(ang) * rad;
        const sc = 0.96 + ((b + i) % 3) * 0.08;
        const baseY = 0.14 * sc;
        bg.position.set(bx, baseY, bz);
        bg.rotation.y = ang + Math.PI * 0.4;
        bg.scale.setScalar(sc);

        const bodyGroup = new THREE.Group();
        bg.add(bodyGroup);

        const torso = new THREE.Mesh(torsoGeo, this.mats.crowBlack);
        bodyGroup.add(torso);

        const breast = new THREE.Mesh(breastGeo, this.mats.crowSheen);
        breast.position.set(0, -0.016, 0.056);
        bodyGroup.add(breast);

        // Ragged neck mantle feathers
        for (let r = 0; r < 4; r++) {
          const ra = -0.65 + (r / 3) * 1.3;
          const ruff = new THREE.Mesh(ruffGeo, r % 2 === 0 ? this.mats.crowSheen : this.mats.crowBlack);
          ruff.position.set(Math.sin(ra) * 0.044, 0.045 + (r === 1 || r === 2 ? 0.018 : -0.005), 0.102);
          ruff.rotation.y = ra * 0.55;
          ruff.rotation.x = 0.28;
          bodyGroup.add(ruff);
        }

        const head = new THREE.Group();
        head.position.set(0, 0.092, 0.140);
        const skull = new THREE.Mesh(skullGeo, this.mats.crowBlack);
        head.add(skull);

        [-0.018, 0.018].forEach((cxOff, ci) => {
          const crest = new THREE.Mesh(crestGeo, this.mats.crowSheen);
          crest.position.set(cxOff, 0.044, -0.018);
          crest.rotation.x = 0.35;
          crest.rotation.y = ci === 0 ? -0.22 : 0.22;
          head.add(crest);
        });

        [-1, 1].forEach(side => {
          const brow = new THREE.Mesh(browGeo, this.mats.crowSheen);
          brow.position.set(side * 0.036, 0.025, 0.030);
          brow.rotation.z = side * -0.22;
          brow.rotation.y = side * 0.18;
          head.add(brow);

          const eye = new THREE.Mesh(eyeGeo, this.mats.crowEye);
          eye.position.set(side * 0.037, 0.011, 0.033);
          head.add(eye);

          const pupil = new THREE.Mesh(pupilGeo, this.mats.crowPupil);
          pupil.position.set(side * 0.043, 0.011, 0.043);
          head.add(pupil);
        });

        const cere = new THREE.Mesh(cereGeo, this.mats.crowSheen);
        cere.position.set(0, 0.003, 0.055);
        head.add(cere);

        const upperBeak = new THREE.Mesh(upperBeakGeo, this.mats.crowBeak);
        upperBeak.position.set(0, 0.002, 0.094);
        upperBeak.rotation.x = 0.14;
        head.add(upperBeak);

        const beakHook = new THREE.Mesh(hookTipGeo, this.mats.crowBeak);
        beakHook.position.set(0, -0.010, 0.133);
        head.add(beakHook);

        const lowerBeak = new THREE.Mesh(lowerBeakGeo, this.mats.crowTalon);
        lowerBeak.position.set(0, -0.012, 0.084);
        lowerBeak.rotation.x = 0.06;
        head.add(lowerBeak);

        bodyGroup.add(head);

        const tail = new THREE.Group();
        tail.position.set(0, 0.006, -0.155);
        for (let tf = -2; tf <= 2; tf++) {
          const feather = new THREE.Mesh(tailFeatherGeo, tf === 0 ? this.mats.crowSheen : this.mats.crowWingTip);
          feather.rotation.y = tf * 0.17;
          feather.position.y = Math.abs(tf) * -0.002;
          tail.add(feather);
        }
        bodyGroup.add(tail);

        const { wing: wingL, wrist: wristL } = buildWing(-1);
        const { wing: wingR, wrist: wristR } = buildWing(1);
        bodyGroup.add(wingL, wingR);

        const legL = buildLeg(-1);
        const legR = buildLeg(1);
        bg.add(legL, legR);

        g.add(bg);
        const birdObj = {
          g: bg,
          bodyGroup,
          head,
          tail,
          wingL,
          wingR,
          wristL,
          wristR,
          legL,
          legR,
          baseX: bx,
          baseY,
          baseZ: bz,
          baseYaw: bg.rotation.y,
          angOffset: ang,
          scale: sc,
        };
        this.poseCrow(birdObj, { fold: 1, flap: 0, tailFan: 0.12, legTuck: 0 });
        birds.push(birdObj);
      }
      this.root.add(g);
      this.flocks.push({
        id: 'crow_' + i,
        group: g,
        birds,
        homeX: cx,
        homeZ: cz,
        pos: g.position,
        agitation: 0,
        warnCd: 0,
        cooldown: 0,
        burstTimer: 0,
        stealthedNear: false,
        investigated: false,
      });
    }
  };

  EntitiesV285.prototype.reset = function () {
    const h = this.hound;
    if (h) {
      h.state = 'cooldown';
      h.timer = this._nextHoundTime();
      h.scentLeft = 0;
      h.backtrack = 0;
      h.touchCd = 0;
      h.group.visible = false;
    }
    const m = this.mimic;
    if (m) {
      m.state = 'cooldown';
      m.timer = this._nextAmbushTime();
      m.windowLeft = 0;
      m.decoyCd = 0;
      m.reveal = 0;
      m.gazeTime = 0;
      m.flickerCount = 0;
      m.flickerDisrupt = 0;
      m.lastDecoyText = '';
      if (m.body) { m.body.position.set(0, 0, 0); m.body.rotation.set(0, 0, 0); }
      this._setMimicDisguise(null);
      m.group.visible = false;
    }
    this._releaseAmbush('trailhound', false);
    this._releaseAmbush('mimic', false);
    LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
    LO.audio.setMimicPull && LO.audio.setMimicPull(false);
    (this.timbers || []).forEach(t => {
      t.state = 'dormant';
      t.cooldown = 0;
      t.stareTime = 0;
      t.isWatched = false;
      t.pos.set(t.homeX, 0, t.homeZ);
      t.facePanel.visible = false;
      t.armL.visible = false;
      t.armR.visible = false;
    });
    (this.snares || []).forEach(s => {
      s.cooldown = 0;
      s.snapT = 0;
      s.group.visible = true;
      if (s.homeX !== undefined && s.homeZ !== undefined) s.pos.set(s.homeX, 0, s.homeZ);
      s.thorns.forEach(sp => { sp.rotation.x = 0.16; });
      (s.thornPivs || []).forEach(pv => { pv.position.y = -0.52; });
    });
    (this.flocks || []).forEach(f => {
      f.agitation = 0;
      f.warnCd = 0;
      f.cooldown = 0;
      f.burstTimer = 0;
      f.stealthedNear = false;
      f.group.visible = true;
      if (f.homeX !== undefined && f.homeZ !== undefined) f.pos.set(f.homeX, 0, f.homeZ);
      f.birds.forEach(b => {
        b.g.position.set(b.baseX, b.baseY !== undefined ? b.baseY : 0.14, b.baseZ);
        b.g.rotation.set(0, b.baseYaw, 0);
        this.poseCrow(b, { fold: 1, flap: 0, tailFan: 0.12, legTuck: 0 });
      });
    });
    this._jumpscare = null;
  };

  EntitiesV285.prototype.triggerJumpscare = function (cause, camera, player) {
    if (cause !== 'trailhound' && cause !== 'mimic' && cause !== 'timber' && cause !== 'crowflock') return false;
    const fx = camera ? (camera.getWorldDirection(this._camDir), this._camDir.x) : -Math.sin(player ? player.yaw : 0);
    const fz = camera ? this._camDir.z : -Math.cos(player ? player.yaw : 0);
    const len = Math.hypot(fx, fz) || 1;
    const dx = fx / len, dz = fz / len;
    const baseY = player && player.pos ? player.pos.y : 0;
    const camX = camera && camera.position ? camera.position.x : (player && player.pos ? player.pos.x : 0);
    const camY = camera && camera.position ? camera.position.y : (baseY + 1.62);
    const camZ = camera && camera.position ? camera.position.z : (player && player.pos ? player.pos.z : 0);
    const faceYaw = Math.atan2(-dx, -dz);

    let target = null;
    if (cause === 'trailhound' && this.hound) {
      const h = this.hound;
      h.group.visible = true;
      h.pos.set(camX + dx * 2.1, baseY + 0.45, camZ + dz * 2.1);
      h.group.rotation.y = faceYaw;
      target = h;
    } else if (cause === 'mimic' && this.mimic) {
      const m = this.mimic;
      this._setMimicDisguise(null);
      m.group.visible = true;
      if (m.body) { m.body.position.set(0, 0.04, 0); m.body.rotation.set(0.06, 0, 0); }
      m.pos.set(camX + dx * 1.9, baseY, camZ + dz * 1.9);
      m.group.rotation.y = faceYaw;
      target = m;
    } else if (cause === 'timber' && this.timbers && this.timbers.length) {
      const pVec = player && player.pos ? player.pos : { x: camX, y: baseY, z: camZ };
      const sorted = this.timbers.slice().sort((a, b) => a.pos.distanceTo(pVec) - b.pos.distanceTo(pVec));
      const t = sorted[0];
      t.state = 'stalk';
      t.pos.set(camX + dx * 2.5, baseY, camZ + dz * 2.5);
      t.group.rotation.y = faceYaw;
      t.facePanel.visible = true;
      t.armL.visible = true;
      t.armR.visible = true;
      target = t;
    } else if (cause === 'crowflock' && this.flocks && this.flocks.length) {
      const pVec = player && player.pos ? player.pos : { x: camX, y: baseY, z: camZ };
      const sorted = this.flocks.slice().sort((a, b) => a.pos.distanceTo(pVec) - b.pos.distanceTo(pVec));
      const f = sorted[0];
      f.group.visible = true;
      f.pos.set(camX + dx * 1.2, camY - 0.1, camZ + dz * 1.2);
      target = f;
    }

    this._jumpscare = {
      cause,
      t: 0,
      dx,
      dz,
      faceYaw,
      baseY,
      camX,
      camY,
      camZ,
      startFov: camera && typeof camera.fov === 'number' ? camera.fov : 75,
      target,
    };
    return true;
  };

  EntitiesV285.prototype.updateJumpscare = function (dt, camera, player) {
    const j = this._jumpscare;
    if (!j) return false;
    j.t += dt;
    const lunge = 1 - Math.pow(1 - Math.min(1, j.t / 0.18), 3);
    const jitterX = (Math.random() - 0.5) * 0.11;
    const jitterY = (Math.random() - 0.5) * 0.09;
    const jx = j.camX + jitterX, jy = j.camY + jitterY, jz = j.camZ + (Math.random() - 0.5) * 0.11;

    let lookX = j.camX + j.dx * 1.2;
    let lookY = j.camY;
    let lookZ = j.camZ + j.dz * 1.2;

    if (j.cause === 'trailhound' && j.target) {
      const h = j.target;
      const dist = 2.1 - lunge * 1.18;
      h.pos.set(j.camX + j.dx * dist, j.baseY + 0.45 + lunge * 0.18, j.camZ + j.dz * dist);
      h.group.rotation.y = j.faceYaw + Math.sin(j.t * 38) * 0.08;
      if (h.head) {
        h.head.rotation.x = Math.sin(j.t * 42) * 0.24 - 0.12;
        h.head.rotation.z = Math.cos(j.t * 34) * 0.18;
      }
      if (h.legs) {
        h.legs[0].rotation.x = -0.95 + Math.sin(j.t * 44) * 0.35;
        h.legs[1].rotation.x = -0.95 - Math.sin(j.t * 44) * 0.35;
      }
      lookX = h.pos.x; lookY = h.pos.y + 0.92; lookZ = h.pos.z;
    } else if (j.cause === 'mimic' && j.target) {
      const m = j.target;
      const dist = 1.9 - lunge * 0.98;
      m.pos.set(j.camX + j.dx * dist, j.baseY, j.camZ + j.dz * dist);
      m.group.rotation.y = j.faceYaw + Math.sin(j.t * 28) * 0.06;
      if (m.body) m.body.position.y = 0.05 + Math.sin(j.t * 14) * 0.03;
      if (m.head) {
        m.head.rotation.z = Math.sin(j.t * 36) * 0.46;
        m.head.rotation.x = -0.1 + Math.sin(j.t * 22) * 0.1;
      }
      if (m.arms && m.arms.length >= 2) {
        m.arms[0].rotation.x = -1.25 + Math.sin(j.t * 32) * 0.25;
        m.arms[1].rotation.x = -1.25 - Math.sin(j.t * 32) * 0.25;
      }
      lookX = m.pos.x; lookY = m.pos.y + 1.84; lookZ = m.pos.z;
    } else if (j.cause === 'timber' && j.target) {
      const t = j.target;
      const dist = 2.5 - lunge * 1.32;
      t.pos.set(j.camX + j.dx * dist, j.baseY, j.camZ + j.dz * dist);
      t.group.rotation.y = j.faceYaw + Math.sin(j.t * 24) * 0.04;
      if (t.armL && t.armR) {
        t.armL.rotation.x = -1.05 + Math.sin(j.t * 30) * 0.25;
        t.armR.rotation.x = -1.05 - Math.sin(j.t * 30) * 0.25;
      }
      lookX = t.pos.x; lookY = t.pos.y + 1.78; lookZ = t.pos.z;
    } else if (j.cause === 'crowflock' && j.target) {
      const f = j.target;
      f.pos.set(j.camX + j.dx * (1.2 - lunge * 0.35), j.camY - 0.08, j.camZ + j.dz * (1.2 - lunge * 0.35));
      (f.birds || []).forEach((b, bi) => {
        if (bi === 0) {
          // Lead wraith crow plunging straight toward eyes
          b.g.position.set(0, Math.sin(j.t * 36) * 0.08, (0.35 - lunge * 0.45));
          b.g.rotation.y = j.faceYaw;
        } else {
          const oa = b.angOffset + j.t * 11;
          const r = 0.52 + (bi % 2) * 0.22;
          b.g.position.set(Math.cos(oa) * r, Math.sin(oa * 1.3) * 0.32, Math.sin(oa) * r);
          b.g.rotation.y = oa + Math.PI * 0.5;
        }
        const fl = Math.sin(j.t * 48 + bi * 1.4) * 0.95;
        const wLag = Math.sin(j.t * 48 + bi * 1.4 - 0.6) * 0.45;
        this.poseCrow(b, _setCrowPose(0, fl, wLag, 1.0, 1.0, 0.12, 0, -0.05, 0, 0));
      });
      lookX = f.pos.x; lookY = f.pos.y + 0.06; lookZ = f.pos.z;
    }

    if (camera) {
      if (camera.position) camera.position.set(jx, jy, jz);
      if (camera.lookAt) camera.lookAt(lookX, lookY, lookZ);
      if (j.cause === 'mimic' && j.t > 0.14 && camera.rotateZ) {
        const snapFrac = Math.min(1, (j.t - 0.14) / 0.07);
        camera.rotateZ(snapFrac * 1.22);
      }
      if (typeof camera.fov === 'number' && typeof camera.updateProjectionMatrix === 'function') {
        const wantFov = Math.max(48, j.startFov - lunge * 16);
        if (Math.abs(camera.fov - wantFov) > 0.1) {
          camera.fov = wantFov;
          camera.updateProjectionMatrix();
        }
      }
    }
    return true;
  };

  EntitiesV285.prototype.endJumpscare = function (camera) {
    const j = this._jumpscare;
    if (!j) return;
    if (j.cause === 'mimic' && this.mimic && this.mimic.state === 'cooldown' && this.mimic.group) {
      this._setMimicDisguise(null);
      this.mimic.group.visible = false;
    } else if (j.cause === 'trailhound' && this.hound && this.hound.state === 'cooldown' && this.hound.group) {
      this.hound.group.visible = false;
    }
    if (camera && typeof j.startFov === 'number' && typeof camera.fov === 'number' && typeof camera.updateProjectionMatrix === 'function') {
      if (Math.abs(camera.fov - j.startFov) > 0.05) {
        camera.fov = j.startFov;
        camera.updateProjectionMatrix();
      }
    }
    this._jumpscare = null;
  };

  EntitiesV285.prototype.setCompileWarmup = function (on) {
    if (this.hound && this.hound.group) {
      if (on) this.hound.group.visible = true;
      else if (this.hound.state === 'cooldown') this.hound.group.visible = false;
    }
    if (this.mimic && this.mimic.group) {
      if (on) {
        this.mimic.group.visible = true;
        if (this.mimic.trueGroup) this.mimic.trueGroup.visible = true;
        if (this.mimic.disguiseGroup) this.mimic.disguiseGroup.visible = true;
      } else {
        if (this.mimic.trueGroup) this.mimic.trueGroup.visible = !this.mimic.disguised;
        if (this.mimic.disguiseGroup) this.mimic.disguiseGroup.visible = !!this.mimic.disguised;
        if (this.mimic.state === 'cooldown') this.mimic.group.visible = false;
      }
    }
    (this.timbers || []).forEach(t => {
      if (on) { t.facePanel.visible = true; t.armL.visible = true; t.armR.visible = true; }
      else if (t.state === 'dormant') { t.facePanel.visible = false; t.armL.visible = false; t.armR.visible = false; }
    });
  };

  EntitiesV285.prototype._pickClearSpot = function (pPos, yaw, angOffset, dist) {
    const tries = [angOffset, -angOffset, angOffset * 0.5, 0, Math.PI * 0.75, -Math.PI * 0.75];
    for (let i = 0; i < tries.length; i++) {
      const a = yaw + tries[i];
      const d = dist * (i > 2 ? 0.8 : 1);
      const x = pPos.x - Math.sin(a) * d;
      const z = pPos.z - Math.cos(a) * d;
      if (!this.world || typeof this.world.collides !== 'function' || !this.world.collides(x, z, 0.7)) {
        return { x, z };
      }
    }
    const a = yaw + angOffset;
    return { x: pPos.x - Math.sin(a) * dist, z: pPos.z - Math.cos(a) * dist };
  };

  EntitiesV285.prototype.onPlayerFlashToggle = function (player) {
    const m = this.mimic;
    if (!m || m.state !== 'gaze_lock') return false;
    const V = LO.ver ? LO.ver() : { v292: true };
    if (V.v292) {
      // On v2.9.2+, regular flashlight flickering cannot dispel The Mimic — NVG FLASH is required
      m.flickerDisrupt = Math.max(m.flickerDisrupt || 0, 0.14);
      if (this.onHint && !m._nvgHintShown) {
        m._nvgHintShown = true;
        if (player && player.hasNvg) {
          this.onHint('The Mimic resists normal light — use NVG [4] and FLASH [V] to dispel it!', 4000);
        } else {
          this.onHint('The Mimic resists normal light — use NVG FLASH (unlock by beating v2.9.2+) or look away!', 4200);
        }
      }
      return false;
    }
    m.flickerCount = (m.flickerCount || 0) + 1;
    m.flickerDisrupt = 0.22;
    const prog = m.flickerCount / (m.flickerTarget || 6);
    LO.audio.mimicFlickerHit && LO.audio.mimicFlickerHit(m.pos, prog);
    if (m.flickerCount >= (m.flickerTarget || 6)) {
      LO.audio.mimicVanish && LO.audio.mimicVanish(m.pos);
      LO.audio.setMimicPull && LO.audio.setMimicPull(false);
      m.state = 'cooldown';
      m.timer = this._nextAmbushTime();
      m.gazeTime = 0;
      m.flickerCount = 0;
      m.flickerDisrupt = 0;
      m._nvgHintShown = false;
      m.group.visible = false;
      this._setMimicDisguise(null);
      this._releaseAmbush('mimic', true);
      this.onInvestigate && this.onInvestigate('mimic');
      return true;
    }
    return false;
  };

  EntitiesV285.prototype.dispelMimicWithNvgFlash = function (player) {
    const m = this.mimic;
    if (!m || (m.state !== 'gaze_lock' && m.state !== 'lurk' && m.state !== 'surge')) return false;
    const dist = player && player.pos ? Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) : 0;
    if (dist > 34) return false;
    LO.audio.mimicVanish && LO.audio.mimicVanish(m.pos);
    LO.audio.setMimicPull && LO.audio.setMimicPull(false);
    m.state = 'cooldown';
    m.timer = this._nextAmbushTime();
    m.gazeTime = 0;
    m.reveal = 0;
    m.flickerCount = 0;
    m.flickerDisrupt = 0;
    m._nvgHintShown = false;
    if (m.group) m.group.visible = false;
    this._setMimicDisguise(null);
    this._releaseAmbush('mimic', true);
    this.onInvestigate && this.onInvestigate('mimic');
    this.onHint && this.onHint('NVG FLASH dispelled The Mimic!', 2800);
    return true;
  };

  EntitiesV285.prototype.forceTrailhound = function (player) {
    const h = this.hound;
    if (!h || !player) return false;
    const V = LO.ver ? LO.ver() : { v291: true };
    const hist = player.posHistory || [];
    const anchor = (!V.v291 && hist.length > 3)
      ? hist[Math.max(0, hist.length - 6)]
      : {
          x: player.pos.x + Math.sin(player.yaw) * 8.5,
          z: player.pos.z + Math.cos(player.yaw) * 8.5,
        };
    h.pos.set(anchor.x, 0, anchor.z);
    h.state = 'scent_lock';
    h.scentDuration = 12;
    h.scentLeft = 12;
    h.backtrack = 0;
    h.touchCd = 0;
    h.group.visible = true;
    this._claimAmbush('trailhound');
    this.onDiscover && this.onDiscover('trailhound');
    LO.audio.trailhoundCue && LO.audio.trailhoundCue(h.pos);
    return true;
  };

  EntitiesV285.prototype.forceMimic = function (player, ctx) {
    const m = this.mimic;
    if (!m || !player) return false;
    const V = LO.ver ? LO.ver() : { v291: true };
    if (V.v291) {
      const spot = this._pickClearSpot(player.pos, player.yaw, (this._rand() < 0.5 ? 1 : -1) * 0.52, 11.5);
      m.pos.set(spot.x, 0, spot.z);
      m.state = 'gaze_lock';
      m.windowLeft = 18;
      m.decoyCd = 0.4;
      m.reveal = 0;
      m.gazeTime = 0;
      const diffF = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
      m.enrageLimit = 4.0 * (diffF && diffF.mimicLimitMult ? diffF.mimicLimitMult : 1);
      m.flickerCount = 0;
      m.flickerTarget = 6;
      m.flickerDisrupt = 0;
      this._pickMimicDisguise(ctx, false);
      m.group.visible = true;
      this._claimAmbush('mimic');
      this.onDiscover && this.onDiscover('mimic');
      this._emitMimicDecoy(m, player, ctx);
      return true;
    }
    const sideAng = player.yaw + Math.PI * (0.78 + (this._rand() - 0.5) * 0.55);
    const dist = 20;
    m.pos.set(player.pos.x - Math.sin(sideAng) * dist, 0, player.pos.z - Math.cos(sideAng) * dist);
    m.state = 'lurk';
    m.windowLeft = 16;
    m.decoyCd = 0.4;
    m.reveal = 0;
    this._pickMimicDisguise(ctx, false);
    m.group.visible = true;
    this._claimAmbush('mimic');
    this.onDiscover && this.onDiscover('mimic');
    this._emitMimicDecoy(m, player, ctx);
    return true;
  };

  EntitiesV285.prototype.forceTimber = function (player) {
    if (!this.timbers || !this.timbers.length || !player) return null;
    const t = this.timbers[0];
    t.pos.set(player.pos.x + Math.sin(player.yaw) * 14, 0, player.pos.z + Math.cos(player.yaw) * 14);
    t.state = 'stalk';
    t.cooldown = 0;
    t.stareTime = 0;
    t.facePanel.visible = true;
    t.armL.visible = true;
    t.armR.visible = true;
    this.onDiscover && this.onDiscover('timber');
    LO.audio.timberCrack && LO.audio.timberCrack(t.pos);
    return t;
  };

  EntitiesV285.prototype.forceTrailhoundLunge = function (player) {
    const h = this.hound;
    if (!h || !player) return false;
    const hist = player.posHistory || [];
    const anchor = hist.length > 3 ? hist[Math.max(0, hist.length - 5)] : {
      x: player.pos.x + Math.sin(player.yaw) * 9,
      z: player.pos.z + Math.cos(player.yaw) * 9,
    };
    h.pos.set(anchor.x, 0, anchor.z);
    h.state = 'lunge';
    h.timer = 3.0;
    h.backtrack = 1;
    h.touchCd = 0;
    h.group.visible = true;
    this.onDiscover && this.onDiscover('trailhound');
    LO.audio.trailhoundCue && LO.audio.trailhoundCue(h.pos);
    return true;
  };

  EntitiesV285.prototype.forceTrailhoundFlee = function (player, siren) {
    const h = this.hound;
    if (!h) return false;
    h.group.visible = true;
    h.state = 'flee';
    h.timer = 3.2;
    const sx = (siren && siren.pos) ? siren.pos.x : (player ? player.pos.x : 0);
    const sz = (siren && siren.pos) ? siren.pos.z : (player ? player.pos.z : 0);
    const ax = h.pos.x - sx, az = h.pos.z - sz;
    const len = Math.hypot(ax, az) || 1;
    h.fleeDir.set(ax / len, 0, az / len);
    LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
    LO.audio.trailhoundFlee && LO.audio.trailhoundFlee(h.pos);
    return true;
  };

  EntitiesV285.prototype.dismissTrailhound = function () {
    const h = this.hound;
    if (!h) return false;
    h.state = 'cooldown';
    h.timer = this._nextHoundTime();
    h.backtrack = 0;
    h.touchCd = 0;
    h.group.visible = false;
    this._releaseAmbush('trailhound', false);
    LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
    return true;
  };

  EntitiesV285.prototype.emitMimicDecoyNow = function (player, ctx) {
    const m = this.mimic;
    if (!m || !player) return false;
    if (m.state === 'cooldown' || !m.group.visible) {
      return this.forceMimic(player, ctx);
    }
    this._emitMimicDecoy(m, player, ctx);
    m.decoyCd = 3.0;
    return true;
  };

  EntitiesV285.prototype.forceMimicSurge = function (player, ctx) {
    const m = this.mimic;
    if (!m || !player) return false;
    const V = LO.ver ? LO.ver() : { v291: true };
    if (m.state === 'cooldown' || !m.group.visible) {
      this.forceMimic(player, ctx);
    } else {
      this._pickMimicDisguise(ctx, true);
    }
    if (V.v291) {
      m.state = 'gaze_lock';
      m.windowLeft = 18;
      m.gazeTime = Math.max(m.gazeTime || 0, 1.5);
    } else {
      m.state = 'surge';
      m.windowLeft = 8;
      m.reveal = 0;
    }
    m.group.visible = true;
    this._claimAmbush('mimic');
    return true;
  };

  EntitiesV285.prototype.dismissMimic = function () {
    const m = this.mimic;
    if (!m) return false;
    m.state = 'cooldown';
    m.timer = this._nextAmbushTime();
    m.reveal = 0;
    m.gazeTime = 0;
    m.flickerCount = 0;
    m.flickerDisrupt = 0;
    this._setMimicDisguise(null);
    m.group.visible = false;
    this._releaseAmbush('mimic', false);
    LO.audio.setMimicPull && LO.audio.setMimicPull(false);
    return true;
  };

  EntitiesV285.prototype.forceAllTimbers = function (player) {
    if (!this.timbers || !this.timbers.length) return 0;
    let cnt = 0;
    this.timbers.forEach(t => {
      t.state = 'stalk';
      t.cooldown = 0;
      t.stareTime = 0;
      t.facePanel.visible = true;
      t.armL.visible = true;
      t.armR.visible = true;
      cnt++;
    });
    if (cnt > 0) {
      this.onDiscover && this.onDiscover('timber');
      LO.audio.timberCrack && LO.audio.timberCrack(player ? player.pos : this.timbers[0].pos);
    }
    return cnt;
  };

  EntitiesV285.prototype.dismissTimbers = function () {
    if (!this.timbers || !this.timbers.length) return 0;
    let cnt = 0;
    this.timbers.forEach(t => {
      t.state = 'dormant';
      t.cooldown = 18;
      t.stareTime = 0;
      t.isWatched = false;
      t.pos.set(t.homeX, 0, t.homeZ);
      t.facePanel.visible = false;
      t.armL.visible = false;
      t.armR.visible = false;
      cnt++;
    });
    return cnt;
  };

  EntitiesV285.prototype.triggerRootPin = function (player) {
    if (!player) return false;
    let pick = null;
    if (this.snares && this.snares.length) {
      const sorted = this.snares.slice().sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
      pick = sorted[0];
      pick.cooldown = 22;
      pick.snapT = 2.8;
      LO.audio.rootSnareSnap && LO.audio.rootSnareSnap(pick.pos);
    } else {
      LO.audio.rootSnareSnap && LO.audio.rootSnareSnap(player.pos);
    }
    player.rootPinMax = 2.6;
    player.rootPinTimer = 2.6;
    player.spike = Math.max(player.spike || 0, 20);
    this.onDiscover && this.onDiscover('rootsnare');
    return true;
  };

  EntitiesV285.prototype.resetAllSnares = function (player) {
    let cnt = 0;
    (this.snares || []).forEach(s => {
      s.cooldown = 0;
      s.snapT = 0;
      (s.thorns || []).forEach(sp => { sp.rotation.x = 0.16; });
      (s.thornPivs || []).forEach(pv => { pv.position.y = -0.52; });
      cnt++;
    });
    if (player) player.rootPinTimer = 0;
    return cnt;
  };

  EntitiesV285.prototype.triggerCrowStartle = function (player, siren) {
    if (!this.flocks || !this.flocks.length) return false;
    const pool = player
      ? this.flocks.slice().sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))
      : this.flocks;
    const f = pool[0];
    f.agitation = 0;
    f.cooldown = 40;
    f.burstTimer = 2.4;
    f.stealthedNear = false;
    f.group.visible = true;
    LO.audio.crowScreech && LO.audio.crowScreech(f.pos);
    this.onDiscover && this.onDiscover('crowflock');
    if (player) {
      player.crowStaticTimer = Math.max(player.crowStaticTimer || 0, 4.5);
      player.shake = Math.max(player.shake || 0, 0.55);
      player.spike = Math.max(player.spike || 0, 46);
    }
    if (siren && siren.hearNoise) siren.hearNoise(f.pos, 72);
    this.onCrowAlert && this.onCrowAlert(f.pos, 72);
    return true;
  };

  EntitiesV285.prototype.resetAllFlocks = function (player) {
    let cnt = 0;
    (this.flocks || []).forEach(f => {
      f.cooldown = 0;
      f.agitation = 0;
      f.burstTimer = 0;
      f.stealthedNear = false;
      f.group.visible = true;
      (f.birds || []).forEach(b => {
        b.g.position.set(b.baseX, b.baseY !== undefined ? b.baseY : 0.14, b.baseZ);
        b.g.rotation.set(0, b.baseYaw, 0);
        this.poseCrow(b, { fold: 1, flap: 0, tailFan: 0.12, legTuck: 0 });
      });
      cnt++;
    });
    if (player) player.crowStaticTimer = 0;
    return cnt;
  };

  EntitiesV285.prototype.stopAllChases = function (player) {
    const h = this.hound;
    if (h && h.state !== 'cooldown') {
      h.state = 'cooldown';
      h.scentLeft = 0;
      h.backtrack = 0;
      h.touchCd = 0;
      h.timer = Math.max(h.timer || 0, this._nextHoundTime());
      h.group.visible = false;
    }
    this._releaseAmbush('trailhound', false);
    if (player) player.houndChasing = false;
    LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
    const m = this.mimic;
    if (m && m.state !== 'cooldown') {
      m.state = 'cooldown';
      m.windowLeft = 0;
      m.reveal = 0;
      m.gazeTime = 0;
      m.flickerCount = 0;
      m.flickerDisrupt = 0;
      m.timer = Math.max(m.timer || 0, this._nextAmbushTime());
      this._setMimicDisguise(null);
      m.group.visible = false;
    }
    this._releaseAmbush('mimic', false);
    LO.audio.setMimicPull && LO.audio.setMimicPull(false);
    const timbers = this.timbers || [];
    for (let i = 0; i < timbers.length; i++) {
      const t = timbers[i];
      if (t.state !== 'dormant') {
        t.state = 'dormant';
        t.cooldown = Math.max(t.cooldown || 0, 16);
        t.stareTime = 0;
        t.isWatched = false;
        t.pos.set(t.homeX, 0, t.homeZ);
        t.facePanel.visible = false;
        t.armL.visible = false;
        t.armR.visible = false;
      }
    }
    const flocks = this.flocks || [];
    for (let i = 0; i < flocks.length; i++) {
      const f = flocks[i];
      f.agitation = 0;
      f.warnCd = 0;
      if (f.burstTimer > 0) {
        f.burstTimer = 0;
        f.stealthedNear = false;
      }
    }
    if (player) player.crowStaticTimer = 0;
  };

  EntitiesV285.prototype._emitMimicDecoy = function (m, player, ctx) {
    const names = (ctx && Array.isArray(ctx.coopNames) && ctx.coopNames.length) ? ctx.coopNames : null;
    const r = this._rand();
    const kind = r < 0.36 ? 'step' : (r < 0.66 ? 'click' : 'voice');
    LO.audio.mimicDecoy && LO.audio.mimicDecoy(m.pos, kind);
    if (kind === 'voice') {
      const targetName = (m && m.disguised && m.disguiseName)
        ? m.disguiseName
        : (names ? names[(this._rand() * names.length) | 0] : null);
      m.lastDecoyText = targetName
        ? `${targetName}... over here, hurry...`
        : ['...over here...', '...did you hear that?...', '...wait up...'][(this._rand() * 3) | 0];
      if (LO.audio && LO.audio.say && !LO.audio.still) {
        LO.audio.say('radio', m.lastDecoyText, {
          pos: m.pos,
          volume: 0.55,
          voiceKey: targetName ? '...over here, hurry...' : m.lastDecoyText,
          skipRadioClicks: true,
        });
      }
    } else if (kind === 'click') {
      m.lastDecoyText = '*flashlight click in the fog*';
    } else {
      m.lastDecoyText = '*footsteps behind cover*';
    }
  };

  EntitiesV285.prototype.onRockImpact = function (pos) {
    if (!pos) return false;
    let disarmed = false;
    for (let i = 0; i < (this.snares || []).length; i++) {
      const s = this.snares[i];
      if (s.cooldown > 0) continue;
      if (Math.hypot(pos.x - s.pos.x, pos.z - s.pos.z) <= 2.2) {
        s.cooldown = 22;
        s.snapT = 2.6;
        LO.audio.rootSnareSnap && LO.audio.rootSnareSnap(s.pos);
        this.onDiscover && this.onDiscover('rootsnare');
        this.onInvestigate && this.onInvestigate('rootsnare');
        this.onHint && this.onHint('Thrown rock sprang a Root-Snare safely!', 3000);
        disarmed = true;
      }
    }
    return disarmed;
  };

  EntitiesV285.prototype.onFlarePulse = function (pos) {
    if (!pos) return;
    const h = this.hound;
    if (h && (h.state === 'stalk' || h.state === 'charge') && h.pos) {
      const d = Math.hypot(h.pos.x - pos.x, h.pos.z - pos.z);
      if (d < 46) {
        h.scentLock = Math.max(0, (h.scentLock || 0) - 0.35);
        h.patrolTarget = { x: pos.x, z: pos.z };
      }
    }
  };

  EntitiesV285.prototype.update = function (dt, player, camera, siren, gameTime, ctx) {
    if (!player || player.alive === false || player.downed) {
      if (player && player.downed) {
        LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
        LO.audio.setMimicPull && LO.audio.setMimicPull(false);
        if (this.mimic && this.mimic.state !== 'cooldown' && this.mimic.state !== 'idle') {
          this.mimic.state = 'cooldown';
          this.mimic.timer = this._nextAmbushTime ? this._nextAmbushTime() : 40;
          if (this.mimic.group) this.mimic.group.visible = false;
          this._releaseAmbush && this._releaseAmbush('mimic', false);
        }
      }
      return;
    }
    const V = LO.ver ? LO.ver() : { v285: true };
    if (!V.v285) return;
    const adm = (LO.isTesting && LO.admin) ? LO.admin : {};
    if (adm.freezeAllEntities) return;

    const pPos = player.pos;
    const sDist = (siren && siren.pos) ? Math.hypot(siren.pos.x - pPos.x, siren.pos.z - pPos.z) : 999;
    const sirenDanger = sDist < 40 || !!(siren && siren.state === 'hunt' && sDist < 54);
    const ending = !!(ctx && ctx.endingQueued);
    if (camera) camera.getWorldDirection(this._camDir);
    else this._camDir.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));

    // ---- 1. TRAILHOUND ----
    const h = this.hound;
    if (h && adm.noTrailhound) {
      if (h.state !== 'cooldown') {
        h.state = 'cooldown';
        h.group.visible = false;
        LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
        this._releaseAmbush('trailhound', false);
      }
    } else if (h && !adm.noTrailhound) {
      h.touchCd = Math.max(0, (h.touchCd || 0) - dt);
      if (ending) {
        if (h.state !== 'cooldown') {
          h.state = 'cooldown';
          h.group.visible = false;
          LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
          this._releaseAmbush('trailhound', false);
        }
      } else if (h.state === 'cooldown') {
        h.group.visible = false;
        LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
        h.timer -= dt * (adm.chaosMode ? 2.2 : 1);
        if (h.timer <= 0 && !player.hidden && !player.hideAnim && !sirenDanger && (player.posHistory && player.posHistory.length >= 6) && this._canStartAmbush()) {
          const hist = player.posHistory;
          const anchor = hist[Math.max(0, hist.length - (V.v291 ? 6 : 8))];
          h.pos.set(anchor.x, 0, anchor.z);
          h.state = 'scent_lock';
          h.scentDuration = 12;
          h.scentLeft = 12;
          h.backtrack = 0;
          h.touchCd = 0.25;
          h.group.visible = true;
          this._claimAmbush('trailhound');
          this.onDiscover && this.onDiscover('trailhound');
          if (!V.v291) LO.audio.trailhoundCue && LO.audio.trailhoundCue(h.pos);
          else LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(true, h.pos, 0.85);
        } else if (h.timer <= 0) {
          h.timer = 0;
        }
      } else if (h.state === 'scent_lock' || h.state === 'lunge') {
        if (sirenDanger) {
          // SIREN HEAD SAFETY OVERRIDE: bolts straight into the forest if Siren Head closes near
          h.state = 'flee';
          h.timer = 3.2;
          const awayX = pPos.x - (siren && siren.pos ? siren.pos.x : 0);
          const awayZ = pPos.z - (siren && siren.pos ? siren.pos.z : 0);
          const len = Math.hypot(awayX, awayZ) || 1;
          h.fleeDir.set(awayX / len, 0, awayZ / len);
          LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
          LO.audio.trailhoundFlee && LO.audio.trailhoundFlee(h.pos);
          this.onInvestigate && this.onInvestigate('trailhound');
          this.onHint && this.onHint('The Trailhound bolted into the woods at the sound of Siren Head!', 3200);
        } else if (h.state === 'scent_lock') {
          h.scentLeft -= dt;
          // Evaluate whether player is retracing their breadcrumb trail
          const hist = player.posHistory || [];
          const speedH = Math.sqrt(player.vel.x * player.vel.x + player.vel.z * player.vel.z);
          let backDot = 0;
          if (hist.length >= 5 && speedH > 1.15 && !player.hidden) {
            const oldPt = hist[Math.max(0, hist.length - 6)];
            const tx = oldPt.x - pPos.x, tz = oldPt.z - pPos.z;
            const tLen = Math.sqrt(tx * tx + tz * tz) || 1;
            backDot = (player.vel.x / speedH) * (tx / tLen) + (player.vel.z / speedH) * (tz / tLen);
          }
          if (backDot > 0.44) {
            h.backtrack = Math.min(1.0, h.backtrack + dt * (V.v291 ? 0.92 : 0.65));
          } else {
            h.backtrack = Math.max(0, h.backtrack - dt * 0.28);
          }

          const dx = pPos.x - h.pos.x, dz = pPos.z - h.pos.z;
          const curDist = Math.sqrt(dx * dx + dz * dz) || 1;
          if (V.v291) {
            // Skulk visibly right behind the player (~4.6–6.2m shadow range) so turning around reveals it
            const tailIdx = Math.max(0, hist.length - 4);
            const shadowPt = hist[tailIdx];
            const rearX = pPos.x + Math.sin(player.yaw) * 4.9;
            const rearZ = pPos.z + Math.cos(player.yaw) * 4.9;
            const tgtX = shadowPt ? (shadowPt.x * 0.45 + rearX * 0.55) : rearX;
            const tgtZ = shadowPt ? (shadowPt.z * 0.45 + rearZ * 0.55) : rearZ;
            const tdx = tgtX - h.pos.x, tdz = tgtZ - h.pos.z;
            const tDist = Math.sqrt(tdx * tdx + tdz * tdz) || 1;
            const pursueSpd = curDist > 7.5 ? 7.6 : 5.4;
            const moveStep = Math.min(tDist, pursueSpd * dt);
            if (tDist > 0.25) {
              h.pos.x += (tdx / tDist) * moveStep;
              h.pos.z += (tdz / tDist) * moveStep;
            }
            if (h.head) h.head.rotation.x = 0.34 + Math.sin(gameTime * 11) * 0.08;
            LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(true, h.pos, Math.max(0.45, Math.min(1.15, 1.25 - curDist / 16)));
          } else {
            const shadowPt = hist[Math.max(0, hist.length - 7)] || h.pos;
            this._tmpA.set(shadowPt.x, 0, shadowPt.z);
            h.pos.lerp(this._tmpA, Math.min(1, dt * 1.4));
          }

          h.yaw = Math.atan2(pPos.x - h.pos.x, pPos.z - h.pos.z);
          h.group.rotation.y = h.yaw;
          h.phase += dt * (V.v291 ? 9.5 : 7);
          for (let li = 0; li < h.legs.length; li++) {
            h.legs[li].rotation.x = Math.sin(h.phase + (li % 2 ? Math.PI : 0)) * 0.35;
          }

          const cdx = pPos.x - h.pos.x, cdz = pPos.z - h.pos.z;
          const contactD2 = cdx * cdx + cdz * cdz;
          if (V.v291 && !player.hidden && !player.hideAnim && h.touchCd <= 0 && contactD2 < 2.15 * 2.15) {
            h.touchCd = 1.35;
            LO.audio.trailhoundAttack && LO.audio.trailhoundAttack();
            LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
            player.shake = Math.max(player.shake, 0.8);
            player.damage(36, 'trailhound');
            h.state = 'cooldown';
            h.timer = this._nextHoundTime();
            h.scentLeft = 0;
            h.backtrack = 0;
            h.group.visible = false;
            if (h.head) h.head.rotation.x = 0;
            this._releaseAmbush('trailhound', true);
          } else if (h.backtrack >= 1.0) {
            h.state = 'lunge';
            h.timer = 2.6;
            if (!V.v291) LO.audio.trailhoundCue && LO.audio.trailhoundCue(h.pos);
          } else if (h.scentLeft <= 0 || (V.v291 && player.hidden)) {
            h.state = 'cooldown';
            h.timer = this._nextHoundTime();
            h.group.visible = false;
            if (h.head) h.head.rotation.x = 0;
            LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
            this._releaseAmbush('trailhound', true);
            this.onInvestigate && this.onInvestigate('trailhound');
          }
        } else {
          // 'lunge' pursuit
          h.timer -= dt;
          const dx = pPos.x - h.pos.x, dz = pPos.z - h.pos.z;
          const dist = Math.hypot(dx, dz) || 1;
          h.yaw = Math.atan2(dx, dz);
          h.group.rotation.y = h.yaw;
          const step = Math.min(dist, 13.5 * dt);
          h.pos.x += (dx / dist) * step;
          h.pos.z += (dz / dist) * step;
          h.phase += dt * 15;
          for (let li = 0; li < h.legs.length; li++) {
            h.legs[li].rotation.x = Math.sin(h.phase + (li % 2 ? Math.PI : 0)) * 0.65;
          }
          if (V.v291) LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(true, h.pos, 1.2);
          if (dist < (V.v291 ? 2.15 : 1.85) && !player.hidden && !player.hideAnim && (!V.v291 || h.touchCd <= 0)) {
            h.touchCd = 1.35;
            LO.audio.trailhoundAttack && LO.audio.trailhoundAttack();
            LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
            player.shake = Math.max(player.shake, 0.78);
            player.damage(V.v291 ? 36 : 34, 'trailhound');
            h.state = 'cooldown';
            h.timer = this._nextHoundTime();
            h.scentLeft = 0;
            h.backtrack = 0;
            h.group.visible = false;
            if (h.head) h.head.rotation.x = 0;
            this._releaseAmbush('trailhound', true);
          } else if (h.timer <= 0 || player.hidden) {
            h.state = 'cooldown';
            h.timer = this._nextHoundTime();
            h.group.visible = false;
            if (h.head) h.head.rotation.x = 0;
            LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
            this._releaseAmbush('trailhound', true);
          }
        }
      } else if (h.state === 'flee') {
        LO.audio.setTrailhoundSniff && LO.audio.setTrailhoundSniff(false);
        h.timer -= dt;
        h.pos.x += h.fleeDir.x * 16 * dt;
        h.pos.z += h.fleeDir.z * 16 * dt;
        h.group.rotation.y = Math.atan2(h.fleeDir.x, h.fleeDir.z);
        h.phase += dt * 16;
        for (let li = 0; li < h.legs.length; li++) {
          h.legs[li].rotation.x = Math.sin(h.phase + (li % 2 ? Math.PI : 0)) * 0.7;
        }
        if (h.timer <= 0) {
          h.state = 'cooldown';
          h.timer = this._nextHoundTime();
          h.group.visible = false;
          this._releaseAmbush('trailhound', true);
        }
      }
    }
    player.houndChasing = !!(h && !adm.noTrailhound && !ending && (h.state === 'scent_lock' || h.state === 'lunge'));

    // ---- 2. THE MIMIC (Phenomenon-255) ----
    const m = this.mimic;
    if (m && adm.noMimic) {
      if (m.state !== 'cooldown') {
        m.state = 'cooldown';
        this._setMimicDisguise(null);
        m.group.visible = false;
        LO.audio.setMimicPull && LO.audio.setMimicPull(false);
        this._releaseAmbush('mimic', false);
      }
    } else if (m && !adm.noMimic) {
      if (ending) {
        if (m.state !== 'cooldown') {
          m.state = 'cooldown';
          this._setMimicDisguise(null);
          m.group.visible = false;
          LO.audio.setMimicPull && LO.audio.setMimicPull(false);
          this._releaseAmbush('mimic', false);
        }
      } else if (m.state === 'cooldown') {
        if (m.disguised) this._setMimicDisguise(null);
        m.group.visible = false;
        LO.audio.setMimicPull && LO.audio.setMimicPull(false);
        m.timer -= dt * (adm.chaosMode ? 2.0 : 1);
        if (m.timer <= 0 && !player.hidden && !player.hideAnim && this._canStartAmbush()) {
          if (V.v291) {
            const angOff = (this._rand() < 0.5 ? 1 : -1) * (0.35 + this._rand() * 0.75);
            const r = 10.5 + this._rand() * 3.5;
            const spot = this._pickClearSpot(pPos, player.yaw, angOff, r);
            m.pos.set(spot.x, 0, spot.z);
            m.state = 'gaze_lock';
            m.windowLeft = 18;
            m.decoyCd = 0.4;
            m.reveal = 0;
            m.gazeTime = 0;
            const diffS = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
            m.enrageLimit = 4.0 * (diffS && diffS.mimicLimitMult ? diffS.mimicLimitMult : 1);
            m.flickerCount = 0;
            m.flickerTarget = 6;
            m.flickerDisrupt = 0;
            m._nvgHintShown = false;
            this._pickMimicDisguise(ctx, false);
            m.group.visible = true;
            this._claimAmbush('mimic');
            this.onDiscover && this.onDiscover('mimic');
            this._emitMimicDecoy(m, player, ctx);
          } else {
            const ang = player.yaw + (this._rand() < 0.5 ? 1 : -1) * (1.2 + this._rand() * 1.4);
            const r = 18 + this._rand() * 10;
            const mx = pPos.x - Math.sin(ang) * r;
            const mz = pPos.z - Math.cos(ang) * r;
            m.pos.set(mx, 0, mz);
            m.state = 'lurk';
            m.windowLeft = 16;
            m.decoyCd = 0.6;
            m.reveal = 0;
            this._pickMimicDisguise(ctx, false);
            m.group.visible = true;
            this._claimAmbush('mimic');
            this.onDiscover && this.onDiscover('mimic');
          }
        } else if (m.timer <= 0) {
          m.timer = 0;
        }
      } else if (m.state === 'gaze_lock') {
        if (player.hidden || player.hideAnim) {
          m.state = 'cooldown';
          m.timer = this._nextAmbushTime();
          m.gazeTime = 0;
          m.flickerCount = 0;
          this._setMimicDisguise(null);
          m.group.visible = false;
          this._releaseAmbush('mimic', true);
          LO.audio.setMimicPull && LO.audio.setMimicPull(false);
        } else {
          // Live-sync disguise with living teammates (revert to true form if last teammate died/left)
          this._pickMimicDisguise(ctx, true);

          m.windowLeft -= dt;
          if (m.flickerDisrupt > 0) m.flickerDisrupt = Math.max(0, m.flickerDisrupt - dt);
          if (player.cameraUp) player.cameraUp = false;

          const floatOff = Math.sin(gameTime * 2.2) * 0.065;
          const eyeY = (pPos.y || 0) + (player.crouch > 0.5 ? 0.95 : 1.62);
          const dx = m.pos.x - pPos.x;
          const dz = m.pos.z - pPos.z;
          const mimicHeadY = m.disguised ? 1.56 : (1.84 + floatOff);
          const dy = (m.pos.y + mimicHeadY) - eyeY;
          const distH = Math.hypot(dx, dz) || 1;
          const enrageFrac = Math.max(0, Math.min(1, (m.gazeTime || 0) / (m.enrageLimit || 4.0)));

          m.yaw = Math.atan2(-dx, -dz);
          m.group.rotation.y = m.yaw;

          if (m.disguised && m.disguiseGroup) {
            const flinchX = m.flickerDisrupt > 0 ? (Math.random() - 0.5) * 0.08 : 0;
            const flinchZ = m.flickerDisrupt > 0 ? (Math.random() - 0.5) * 0.08 : 0;
            m.disguiseGroup.position.set(flinchX, 0, flinchZ);
            if (m.disguiseHeadPivot) {
              m.disguiseHeadPivot.rotation.z = m.flickerDisrupt > 0
                ? (Math.random() - 0.5) * 0.45
                : (0.10 + enrageFrac * 0.16 + Math.sin(gameTime * (3.5 + enrageFrac * 8)) * (0.04 + enrageFrac * 0.08));
              m.disguiseHeadPivot.rotation.x = Math.sin(gameTime * 2.1) * 0.04;
            }
            if (m.disguiseTorso) {
              m.disguiseTorso.rotation.x = 0.04 + enrageFrac * 0.08;
              m.disguiseTorso.rotation.z = Math.cos(gameTime * 1.4) * 0.025;
            }
            if (m.disguiseArmL) {
              m.disguiseArmL.rotation.x = enrageFrac * 0.45 + Math.sin(gameTime * 2.2) * 0.05;
            }
            if (m.disguiseArmR) {
              m.disguiseArmR.rotation.x = (m.disguiseFlashOn ? 1.15 : 0.15) + enrageFrac * 0.35;
            }
            if (m.disguiseTagSprite && m.disguiseTagSprite.material) {
              m.disguiseTagSprite.visible = distH < 24;
              m.disguiseTagSprite.material.opacity = Math.max(0, Math.min(0.9, (24 - distH) / 8));
            }
          } else {
            m.head.rotation.z = (m.flickerDisrupt > 0 ? (Math.random() - 0.5) * 0.55 : 0.22 + Math.sin(gameTime * (4 + enrageFrac * 10)) * (0.08 + enrageFrac * 0.14));

            if (m.body) {
              const flinchX = m.flickerDisrupt > 0 ? (Math.random() - 0.5) * 0.08 : 0;
              const flinchY = m.flickerDisrupt > 0 ? (Math.random() - 0.5) * 0.06 : 0;
              m.body.position.set(flinchX, floatOff + flinchY, 0);
              m.body.rotation.x = 0.06 + Math.sin(gameTime * 1.6) * 0.035;
              m.body.rotation.z = Math.cos(gameTime * 1.3) * 0.045;
            }
            if (m.arms && m.arms.length >= 2) {
              m.arms[0].rotation.x = -0.16 - enrageFrac * 0.85 + Math.sin(gameTime * 2.4) * 0.07;
              m.arms[1].rotation.x = -0.12 - enrageFrac * 0.85 - Math.sin(gameTime * 2.4) * 0.07;
            }
            if (this._mimicRimSprite && this._mimicRimSprite.material) {
              const pulse = Math.sin(gameTime * (2.6 + enrageFrac * 7.5)) * 0.05;
              this._mimicRimSprite.material.opacity = Math.max(0.16, Math.min(0.56, 0.22 + enrageFrac * 0.26 + pulse));
            }
          }

          m.decoyCd -= dt;
          if (m.decoyCd <= 0) {
            m.decoyCd = 3.2 + this._rand() * 1.4;
            this._emitMimicDecoy(m, player, ctx);
          }

          // Compelling gaze pull toward the figure
          const targetYaw = Math.atan2(-dx, -dz);
          const targetPitch = Math.max(-1.15, Math.min(1.15, Math.atan2(dy, distH)));
          const dYaw = Math.atan2(Math.sin(targetYaw - player.yaw), Math.cos(targetYaw - player.yaw));
          const dPitch = targetPitch - player.pitch;
          if (m.flickerDisrupt <= 0) {
            const diffP = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
            const pullMult = (diffP && typeof diffP.mimicPullMult === 'number') ? diffP.mimicPullMult : 0.5;
            const pull = Math.min(1, dt * (3.8 + enrageFrac * 5.0) * pullMult);
            player.yaw += dYaw * pull;
            player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch + dPitch * pull));
            if (camera && camera.rotation) {
              camera.rotation.order = 'YXZ';
              camera.rotation.set(player.pitch, player.yaw, 0);
            }
          }
          player.shake = Math.max(player.shake || 0, 0.06 + enrageFrac * 0.24);
          LO.audio.setMimicPull && LO.audio.setMimicPull(true, m.pos, enrageFrac);

          // Gaze check — resting gaze on Mimic enrages it REGARDLESS of flashlight ON or OFF
          const cosP = Math.cos(player.pitch);
          const lx = -Math.sin(player.yaw) * cosP;
          const ly = Math.sin(player.pitch);
          const lz = -Math.cos(player.yaw) * cosP;
          const d3 = Math.hypot(dx, dy, dz) || 1;
          const gazeDot = (dx * lx + dy * ly + dz * lz) / d3;

          if (gazeDot > 0.84) {
            if (!(m.flickerDisrupt > 0)) m.gazeTime += dt;
          } else {
            m.gazeTime = Math.max(0, m.gazeTime - dt * 0.45);
          }

          if (m.gazeTime >= (m.enrageLimit || 4.0)) {
            LO.audio.setMimicPull && LO.audio.setMimicPull(false);
            LO.audio.mimicScreech && LO.audio.mimicScreech(m.pos);
            LO.audio.mimicNeckSnap && LO.audio.mimicNeckSnap();
            // Lunge away after ripping free instead of unfair instant-kill unless Hardcore or low HP
            const pushLen = Math.hypot(pPos.x - m.pos.x, pPos.z - m.pos.z) || 1;
            const pxDir = (pPos.x - m.pos.x) / pushLen;
            const pzDir = (pPos.z - m.pos.z) / pushLen;
            this._setMimicDisguise(null);
            m.state = 'cooldown';
            m.timer = this._nextAmbushTime();
            m.gazeTime = 0;
            m.flickerCount = 0;
            m.flickerDisrupt = 0;
            m.group.visible = false;
            this._releaseAmbush('mimic', true);
            if (player.vel) {
              player.vel.x += pxDir * 6.5;
              player.vel.z += pzDir * 6.5;
            }
            if (player.triggerDizzy) player.triggerDizzy(0.85);
            player.shake = Math.max(player.shake || 0, 1.0);
            const diffH = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
            const mimicLethal = !!((diffH && diffH.ambushLethal) || (LO.activeRunMods && LO.activeRunMods.hardcore));
            player.damage(mimicLethal ? 9999 : 48, 'mimic');
            if (player.health > 0 && !player.downed && this.onHint) {
              this.onHint('Broke free of The Mimic! Look away before its gaze locks next time.', 4000);
            }
          } else if (m.windowLeft <= 0) {
            LO.audio.setMimicPull && LO.audio.setMimicPull(false);
            m.state = 'cooldown';
            m.timer = this._nextAmbushTime();
            m.gazeTime = 0;
            m.flickerCount = 0;
            this._setMimicDisguise(null);
            m.group.visible = false;
            this._releaseAmbush('mimic', true);
          }
        }
      } else if (m.state === 'lurk' || m.state === 'surge') {
        this._pickMimicDisguise(ctx, true);
        m.windowLeft -= dt;
        const dx = m.pos.x - pPos.x, dz = m.pos.z - pPos.z;
        const dist = Math.hypot(dx, dz) || 1;
        m.yaw = Math.atan2(-dx, -dz);
        m.group.rotation.y = m.yaw;
        if (m.disguised && m.disguiseGroup) {
          if (m.disguiseHeadPivot) m.disguiseHeadPivot.rotation.z = 0.12 + Math.sin(gameTime * 3.1) * 0.06;
        } else {
          m.head.rotation.z = 0.22 + Math.sin(gameTime * 3.1) * 0.08;
          if (m.body) {
            m.body.position.set(0, Math.sin(gameTime * 2.1) * 0.055, 0);
            m.body.rotation.set(0.05, 0, Math.cos(gameTime * 1.4) * 0.04);
          }
        }
        if (m.state === 'surge' && dist > 1.5) {
          m.pos.x -= (dx / dist) * 7.5 * dt;
          m.pos.z -= (dz / dist) * 7.5 * dt;
        }

        m.decoyCd -= dt;
        if (m.decoyCd <= 0) {
          m.decoyCd = 3.2 + this._rand() * 1.4;
          this._emitMimicDecoy(m, player, ctx);
        }

        // Check if player spots / shines beam directly at Mimic (on v2.9.2+, requires NVG FLASH instead)
        if (!V.v292) {
          const dot = (dx / dist) * this._camDir.x + (dz / dist) * this._camDir.z;
          const lightMult = player.flashOn ? 1.5 : 0.75;
          if (dist < 24 && dot > 0.87) {
            m.reveal += dt * lightMult;
            if (m.disguised && m.disguiseHeadPivot) m.disguiseHeadPivot.rotation.z += (Math.random() - 0.5) * 0.22;
            else m.head.rotation.z += (Math.random() - 0.5) * 0.22;
          } else {
            m.reveal = Math.max(0, m.reveal - dt * 0.45);
          }

          if (m.reveal >= 0.85) {
            LO.audio.mimicVanish && LO.audio.mimicVanish(m.pos);
            m.state = 'cooldown';
            m.timer = this._nextAmbushTime();
            this._setMimicDisguise(null);
            m.group.visible = false;
            this._releaseAmbush('mimic', true);
            this.onInvestigate && this.onInvestigate('mimic');
          }
        }
        if (dist < 3.8 && !player.hidden) {
          this._setMimicDisguise(null);
          LO.audio.mimicScreech && LO.audio.mimicScreech(m.pos);
          player.shake = Math.max(player.shake, 0.8);
          const diffL = (LO.getActiveDifficulty && LO.getActiveDifficulty()) || null;
          const mimicLethalL = !!((diffL && diffL.ambushLethal) || (LO.activeRunMods && LO.activeRunMods.hardcore));
          player.damage(mimicLethalL ? 9999 : 28, 'mimic');
          m.state = 'cooldown';
          m.timer = this._nextAmbushTime();
          m.group.visible = false;
          this._releaseAmbush('mimic', true);
        } else if (m.windowLeft <= 0 || player.hidden) {
          m.state = 'cooldown';
          m.timer = this._nextAmbushTime();
          this._setMimicDisguise(null);
          m.group.visible = false;
          this._releaseAmbush('mimic', true);
        }
      }
    }

    // ---- 3. THE TIMBER MIMIC (False Pine) ----
    const weatherMuffle = (LO.storm && typeof LO.storm.muffle === 'number') ? LO.storm.muffle : 1;
    if (this.timbers && !adm.noTimber) {
      const timberHearR = 19 * (0.72 + 0.28 * weatherMuffle);
      for (let i = 0; i < this.timbers.length; i++) {
        const t = this.timbers[i];
        if (ending) { t.state = 'dormant'; t.facePanel.visible = false; t.armL.visible = false; t.armR.visible = false; continue; }
        if (t.cooldown > 0) t.cooldown = Math.max(0, t.cooldown - dt);

        const dx = t.pos.x - pPos.x, dz = t.pos.z - pPos.z;
        const dist2 = dx * dx + dz * dz;
        if (t.state === 'dormant') {
          t.isWatched = false;
          t.stareTime = 0;
          if (t.cooldown <= 0 && !player.hidden && dist2 < timberHearR * timberHearR && (player.sprinting || (player.noiseRadius || 0) * weatherMuffle >= 22)) {
            t.state = 'stalk';
            t.facePanel.visible = true;
            t.armL.visible = true;
            t.armR.visible = true;
            this.onDiscover && this.onDiscover('timber');
            LO.audio.timberCrack && LO.audio.timberCrack(t.pos);
          }
        } else if (t.state === 'stalk') {
          const dist = Math.sqrt(dist2) || 1;
          t.group.rotation.y = Math.atan2(-dx, -dz);
          const dot = (dx / dist) * this._camDir.x + (dz / dist) * this._camDir.z;
          const watched = dist2 < 34 * 34 && dot > 0.65 && !player.hidden;
          t.isWatched = watched;

          if (watched) {
            t.stareTime += dt;
            if (t.stareTime >= 2.3) {
              // Sustained gaze forces False Pine back dormant
              t.state = 'dormant';
              t.cooldown = 24;
              t.stareTime = 0;
              t.facePanel.visible = false;
              t.armL.visible = false;
              t.armR.visible = false;
              LO.audio.timberStep && LO.audio.timberStep(t.pos);
              this.onInvestigate && this.onInvestigate('timber');
            }
          } else {
            t.stareTime = Math.max(0, t.stareTime - dt * 0.4);
            if (dist2 < 42 * 42 && !player.hidden) {
              const spd = 6.2;
              t.pos.x -= (dx / dist) * spd * dt;
              t.pos.z -= (dz / dist) * spd * dt;
              t.stepCd -= dt;
              if (t.stepCd <= 0) {
                t.stepCd = 0.45;
                LO.audio.timberStep && LO.audio.timberStep(t.pos);
              }
              t.armL.rotation.x = Math.sin(gameTime * 7) * 0.35;
              t.armR.rotation.x = -Math.sin(gameTime * 7) * 0.35;
              if (dist2 < 1.95 * 1.95) {
                LO.audio.timberStrike && LO.audio.timberStrike();
                player.shake = Math.max(player.shake, 0.85);
                player.damage(38, 'timber');
                t.state = 'dormant';
                t.cooldown = 26;
                t.facePanel.visible = false;
                t.armL.visible = false;
                t.armR.visible = false;
              }
            } else {
              // Player fled far away -> reset quietly
              t.state = 'dormant';
              t.cooldown = 16;
              t.pos.set(t.homeX, 0, t.homeZ);
              t.facePanel.visible = false;
              t.armL.visible = false;
              t.armR.visible = false;
            }
          }
        }
      }
    }

    // ---- 4. THE ROOT-SNARE (Hollow Stalker) ----
    if (this.snares && !adm.noRootSnare) {
      for (let i = 0; i < this.snares.length; i++) {
        const s = this.snares[i];
        if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
        if (s.snapT > 0) {
          s.snapT = Math.max(0, s.snapT - dt);
          const erupting = s.snapT > 0.4;
          const targetRot = erupting ? -0.22 : 0.16;
          const targetY = erupting ? -0.04 : -0.52;
          const kRot = Math.min(1, dt * 16);
          for (let ti = 0; ti < s.thorns.length; ti++) {
            const sp = s.thorns[ti];
            sp.rotation.x += (targetRot - sp.rotation.x) * kRot;
            const pv = s.thornPivs && s.thornPivs[ti];
            if (pv) pv.position.y += (targetY - pv.position.y) * kRot;
          }
        }
        if (s.cooldown <= 0 && !player.hidden && pPos.y < 0.7) {
          const sdx = pPos.x - s.pos.x, sdz = pPos.z - s.pos.z;
          if (sdx * sdx + sdz * sdz < 1.22 * 1.22) {
            s.cooldown = 22;
            s.snapT = 2.8;
            LO.audio.rootSnareSnap && LO.audio.rootSnareSnap(s.pos);
            this.onDiscover && this.onDiscover('rootsnare');
            player.rootPinMax = 2.6;
            player.rootPinTimer = 2.6;
            player.spike = Math.max(player.spike || 0, 20);
            player.damage(18, 'rootsnare');
          }
        }
      }
    }

    // ---- 5. THE CARRION FLOCK (Wraith Crows) ----
    if (this.flocks && !adm.noCrowFlock) {
      for (let i = 0; i < this.flocks.length; i++) {
        const f = this.flocks[i];
        if (f.cooldown > 0) {
          f.cooldown = Math.max(0, f.cooldown - dt);
          if (f.burstTimer > 0) {
            f.burstTimer = Math.max(0, f.burstTimer - dt);
            const alt = (2.4 - f.burstTimer) * 4.2;
            const rad = 1.8 + alt * 0.4;
            for (let bi = 0; bi < f.birds.length; bi++) {
              const b = f.birds[bi];
              const orbitA = b.angOffset + gameTime * 6.5;
              b.g.position.set(Math.cos(orbitA) * rad, 0.3 + alt, Math.sin(orbitA) * rad);
              b.g.rotation.set(0, orbitA + Math.PI * 0.5, 0);
              const fl = Math.sin(gameTime * 28 + bi) * 0.85;
              const wLag = Math.sin(gameTime * 28 + bi - 0.55) * 0.38;
              this.poseCrow(b, _setCrowPose(0, fl, wLag, 1.0, 1.0, -0.24, -0.28, undefined, 0, 0));
            }
          } else {
            f.group.visible = false;
            if (f.cooldown <= 0.1) {
              f.group.visible = true;
              for (let bi = 0; bi < f.birds.length; bi++) {
                const b = f.birds[bi];
                b.g.position.set(b.baseX, b.baseY !== undefined ? b.baseY : 0.14, b.baseZ);
                b.g.rotation.set(0, b.baseYaw, 0);
                this.poseCrow(b, _setCrowPose(1, 0, 0, 0.12, 0, undefined, 0, undefined, 0, 0));
              }
            }
          }
          continue;
        }
        const dx = f.pos.x - pPos.x, dz = f.pos.z - pPos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 42 * 42 && f.agitation <= 0) {
          if (f.group.visible) f.group.visible = false;
          continue;
        }
        f.group.visible = true;
        if (f.warnCd > 0) f.warnCd = Math.max(0, f.warnCd - dt);

        const d = Math.sqrt(d2) || 1;
        if (d < 9.5 && player.crouch > 0.5 && !player.flashOn) {
          f.stealthedNear = true;
          this.onDiscover && this.onDiscover('crowflock');
        }
        if (f.stealthedNear && d >= 13.5 && !f.investigated && f.agitation < 0.35) {
          f.investigated = true;
          this.onInvestigate && this.onInvestigate('crowflock');
        }

        const dot = (dx / d) * this._camDir.x + (dz / d) * this._camDir.z;
        const beamHit = player.flashOn && d < 15.5 && dot > 0.78;
        const crowSprintR = 13 * (0.7 + 0.3 * weatherMuffle);
        const crowNoiseR = 11 * (0.7 + 0.3 * weatherMuffle);
        const noisyClose = !player.hidden && ((player.sprinting && d < crowSprintR) || ((player.noiseRadius || 0) * weatherMuffle >= 18 && d < crowNoiseR) || (d < 5.5 && player.crouch <= 0.5));
        if ((beamHit || noisyClose) && !ending) {
          const rate = (player.sprinting ? 1.45 : 0.9) + (beamHit ? 0.65 : 0);
          f.agitation = Math.min(1, f.agitation + dt * rate);
          this.onDiscover && this.onDiscover('crowflock');
          if (f.warnCd <= 0 && f.agitation < 0.88) {
            f.warnCd = 0.85;
            LO.audio.crowWarn && LO.audio.crowWarn(f.pos);
          }
        } else {
          f.agitation = Math.max(0, f.agitation - dt * 0.45);
        }

        // Restless hopping while agitated, or alert head ticks while perched
        if (f.agitation > 0.01) {
          const hopAmp = f.agitation * 0.28;
          const hopFreq = 5 + f.agitation * 12;
          const fold = Math.max(0, 1 - f.agitation * 1.45);
          for (let bi = 0; bi < f.birds.length; bi++) {
            const b = f.birds[bi];
            const by = b.baseY !== undefined ? b.baseY : 0.14;
            b.g.position.y = by + Math.abs(Math.sin(gameTime * hopFreq + bi * 1.4)) * hopAmp;
            const wAng = f.agitation > 0.15 ? Math.sin(gameTime * 20 + bi) * (0.45 + f.agitation * 0.5) : 0;
            const wLag = Math.sin(gameTime * 20 + bi - 0.5) * 0.32;
            this.poseCrow(b, _setCrowPose(
              fold, wAng, wLag, 0.2 + f.agitation * 0.75, Math.min(0.45, hopAmp * 1.5),
              undefined, 0, -0.08 * f.agitation, Math.sin(gameTime * 6 + bi * 2.1) * 0.32, 0
            ));
          }
        } else {
          const skipFarIdle = d2 > 22 * 22 && ((f._idleTick = ((f._idleTick || 0) + 1) & 1) !== 0);
          if (!skipFarIdle) {
            for (let bi = 0; bi < f.birds.length; bi++) {
              const b = f.birds[bi];
              const by = b.baseY !== undefined ? b.baseY : 0.14;
              b.g.position.set(b.baseX, by, b.baseZ);
              b.g.rotation.set(0, b.baseYaw, 0);
              const lookCycle = Math.sin(gameTime * 1.4 + bi * 1.9);
              const twitch = lookCycle > 0.65 ? Math.sin(gameTime * 11 + bi) * 0.42 : 0;
              this.poseCrow(b, _setCrowPose(
                1, 0, 0, 0.12, 0, undefined, 0,
                0.12 + (lookCycle < -0.7 ? 0.22 : 0), twitch, twitch * 0.35
              ));
            }
          }
        }

        if (f.agitation >= 1.0) {
          f.agitation = 0;
          f.cooldown = 40;
          f.burstTimer = 2.4;
          f.stealthedNear = false;
          LO.audio.crowScreech && LO.audio.crowScreech(f.pos);
          player.crowStaticTimer = Math.max(player.crowStaticTimer || 0, 4.5);
          player.shake = Math.max(player.shake, 0.55);
          player.spike = Math.max(player.spike || 0, 46);
          player.damage(12, 'crowflock');
          if (siren && siren.hearNoise) siren.hearNoise(f.pos, 72);
          this.onCrowAlert && this.onCrowAlert(f.pos, 72);
        }
      }
    }
  };

  EntitiesV285.prototype.getSummary = function () {
    const h = this.hound;
    const m = this.mimic;
    return {
      houndState: h ? h.state : '-',
      houndCooldown: h ? Math.max(0, Math.round(h.timer)) : 0,
      scentActive: !!(h && h.state === 'scent_lock'),
      scentLeft: h ? Math.max(0, h.scentLeft) : 0,
      backtrack: h ? h.backtrack : 0,
      mimicState: m ? m.state : '-',
      mimicText: m ? m.lastDecoyText : '',
      timberAwake: (this.timbers || []).filter(t => t.state === 'stalk').length,
      timberCount: (this.timbers || []).length,
      snaresArmed: (this.snares || []).filter(s => s.cooldown <= 0).length,
      snaresTotal: (this.snares || []).length,
      flocksReady: (this.flocks || []).filter(f => f.cooldown <= 0).length,
      flocksTotal: (this.flocks || []).length,
    };
  };

  EntitiesV285.prototype.dispose = function () {
    if (this.mimic && this.mimic.disguiseTagTex && this.mimic.disguiseTagTex.dispose) {
      this.mimic.disguiseTagTex.dispose();
      this.mimic.disguiseTagTex = null;
    }
    if (this.root && this.root.parent) this.root.parent.remove(this.root);
    const seenG = new Set(), seenM = new Set();
    if (this.root) {
      this.root.traverse(o => {
        if (o.geometry) seenG.add(o.geometry);
        if (Array.isArray(o.material)) {
          for (let i = 0; i < o.material.length; i++) seenM.add(o.material[i]);
        } else if (o.material) {
          seenM.add(o.material);
        }
      });
    }
    Object.values(this.mats || {}).forEach(m => { if (m) seenM.add(m); });
    seenG.forEach(g => { if (g && g.dispose) g.dispose(); });
    seenM.forEach(m => { if (m && m.dispose) m.dispose(); });
  };
})();
