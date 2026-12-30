// ============================================================
//  THE LOUD ONE — Siren Head: model, animation and hearing AI
// ============================================================
(function () {
  const V3 = THREE.Vector3;

  const LINES = {
    wander: ['...is anyone... out there...', '...this is not a drill...', '...please remain indoors...', '...come home... come home...', '...the town is quiet now...'],
    heard: ['...I hear you...', '...who is there...', '...little noise...', '...something moved...'],
    search: ['...where did you go...', '...I know you are here...', '...make a sound... for me...', '...so quiet... so quiet...'],
    hunt: ['...FOUND YOU...', '...EMERGENCY... EMERGENCY...', '...run... run...', '...LOUD... SO LOUD...'],
    decoy: ['...hey... over here...', '...help me... by the car...', '...I found it... come look...', '...wait up... it is me...', '...over here... hurry...'],
    upload: ['...transmission intercepted...', '...stop the signal...', '...no one hears you...', '...come down from there...'],
  };

  function SirenHead(scene, world) {
    this.world = world;
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.buildModel();

    this.pos = this.root.position;
    this.yaw = 0;
    this.state = 'wander';
    this.anger = 0;
    this.lastHeard = new V3();
    this.lastHeardTime = -999;
    this.stateTime = 0;
    this.target = null;
    this.path = [];
    this.repathTimer = 0;
    this.speed = 0;
    this.phase = 0;
    this.lastStepSign = 1;
    this.callTimer = 10 + Math.random() * 10;
    this.lineTimer = 6;
    this.scripted = false;
    this.lean = 0;
    this.headTurn = 0;
    this.glow = 0;
    this.creakTimer = 4;
    this.decoyTimer = 28 + Math.random() * 18;
    this.decoyVoice = LO.audio.createMonsterVoice();
    this.hunting = false;
    this.echoTimer = 50 + Math.random() * 15;
    this.echoCount = 0;
    this.smashPulse = 0;
    this.fenceDistractUntil = 0;
    this.ignorePlayerUntil = 0;
    this.fenceLockPos = null;
    this.berserk = false;
    this.berserkSmashCd = 0;
    this.berserkTarget = null;
    this.berserkTargetTimer = 0;
    this.berserkChaseUntil = 0;
    this._playersBuf = [];
    this.voice = LO.audio.createMonsterVoice();
    this.spawnFar();
  }
  LO.SirenHead = SirenHead;

  SirenHead.prototype.buildModel = function () {
    const S = LO.settings;
    const simple = S.lighting === 'simple';
    const Mat = o => simple ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.82 }, o));
    const skinTex = LO.tex.get('skin');
    const skin = Mat({ map: skinTex, color: 0xa39282 });
    const darkSkin = Mat({ map: skinTex, color: 0x5a4c42 });
    const bone = Mat({ map: skinTex, color: 0xc2b29c });
    const metal = Mat({ color: 0x55554e, metalness: 0.65, roughness: 0.45 });
    const rust = Mat({ map: LO.tex.get('metal', { color: '#5a4636' }), metalness: 0.5, roughness: 0.65 });
    const porcelain = Mat({ color: 0xd8d4c8, roughness: 0.3 });
    const wireMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0a });
    const inside = new THREE.MeshBasicMaterial({ color: 0x050303, side: THREE.BackSide });
    this.mats = { skin, darkSkin, bone, metal, rust, porcelain, wireMat, inside };
    const V2 = THREE.Vector2;

    // a tapered, slightly muscled limb from a radius profile [[r, t], ...] (t: 0 = top, 1 = bottom)
    function lathe(len, prof, m, seg) {
      const pts = prof.map(([r, t]) => new V2(r, -t * len));
      if (pts.length > 1 && pts[pts.length - 1].y < pts[0].y) pts.reverse();
      return new THREE.Mesh(new THREE.LatheGeometry(pts, seg || 10), m);
    }
    const knobGeo = r => new THREE.SphereGeometry(r, 10, 8);
    const knob = (r, m) => new THREE.Mesh(knobGeo(r), m);
    const R = this.root;
    const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pp = new THREE.Vector3(), _ps = new THREE.Vector3();
    function mergeParts(entries) {
      const geos = [];
      let n = 0;
      for (let i = 0; i < entries.length; i++) {
        const it = entries[i];
        const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
        _pq.setFromEuler(_pe.set(it.rx || 0, it.ry || 0, it.rz || 0));
        _pp.set(it.x || 0, it.y || 0, it.z || 0);
        _ps.set(it.sx !== undefined ? it.sx : 1, it.sy !== undefined ? it.sy : 1, it.sz !== undefined ? it.sz : 1);
        g.applyMatrix4(_pm.compose(_pp, _pq, _ps));
        n += g.attributes.position.count;
        geos.push(g);
      }
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (let i = 0; i < geos.length; i++) {
        const g = geos[i], c = g.attributes.position.count;
        pos.set(g.attributes.position.array, o * 3);
        if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += c;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.computeBoundingSphere();
      return out;
    }

    // ---------------- hips & legs ----------------
    const hip = new THREE.Group(); hip.position.y = 9.0; R.add(hip); this.hip = hip;
    const pelvis = lathe(0.9, [[0.05, 0], [0.62, 0.15], [0.7, 0.5], [0.45, 0.85], [0.05, 1]], darkSkin, 12);
    pelvis.position.y = 0.45; pelvis.scale.z = 0.55; hip.add(pelvis);
    this.legs = [-1, 1].map(side => {
      const thigh = new THREE.Group(); thigh.position.set(side * 0.5, 0, 0); hip.add(thigh);
      thigh.add(knob(0.3, darkSkin));
      thigh.add(lathe(4.7, [[0.05, 0], [0.32, 0.05], [0.36, 0.25], [0.24, 0.7], [0.19, 0.95], [0.05, 1]], skin));
      const knee = new THREE.Group(); knee.position.y = -4.7; thigh.add(knee);
      const kc = knob(0.27, bone); kc.scale.set(1, 1.2, 1.15); kc.position.z = 0.05; knee.add(kc);
      knee.add(lathe(4.4, [[0.05, 0], [0.22, 0.05], [0.25, 0.2], [0.14, 0.75], [0.11, 0.95], [0.05, 1]], skin));
      const ankle = new THREE.Group(); ankle.position.y = -4.4; knee.add(ankle);
      ankle.add(knob(0.16, darkSkin));
      const foot = lathe(1.5, [[0.05, 0], [0.2, 0.15], [0.17, 0.7], [0.06, 1]], darkSkin, 8);
      foot.rotation.x = -Math.PI / 2 + 0.05; foot.position.set(0, -0.12, -0.2); ankle.add(foot);
      for (let i = 0; i < 4; i++) {                                  // long, gripping toes
        const toe = lathe(0.75, [[0.05, 0], [0.06, 0.2], [0.035, 0.85], [0.005, 1]], darkSkin, 6);
        toe.rotation.x = -Math.PI / 2 + 0.35; toe.position.set((i - 1.5) * 0.11, -0.15, 1.2);
        ankle.add(toe);
      }
      return { thigh, knee, ankle, side };
    });

    // ---------------- torso ----------------
    const torso = new THREE.Group(); torso.position.y = 0.40; hip.add(torso); this.torso = torso;
    const waist = lathe(1.8, [[0.44, 0], [0.33, 0.25], [0.27, 0.52], [0.34, 0.78], [0.42, 1]], skin, 12);
    waist.position.y = 1.65; waist.scale.z = 0.65; torso.add(waist);
    const chest = new THREE.Group(); chest.position.y = 1.45; torso.add(chest); this.chest = chest;
    const cage = lathe(2.4, [[0.42, 1], [0.72, 0.75], [0.8, 0.45], [0.72, 0.15], [0.45, 0]], skin, 14);
    cage.position.y = 2.4; cage.scale.z = 0.62; chest.add(cage);
    const chestBoneParts = [];
    for (let i = 0; i < 6; i++) {                                    // ribs pushing through the skin
      const rr = 0.66 + Math.sin(i / 5 * Math.PI) * 0.12;
      const rg = new THREE.TorusGeometry(rr, 0.045, 5, 16, Math.PI * 1.1);
      chestBoneParts.push({ geo: rg, x: 0, y: 0.45 + i * 0.3, z: 0.03, rx: Math.PI / 2, ry: 0, rz: -Math.PI * 0.05, sx: 1, sy: 0.64, sz: 1, _dispose: rg });
    }
    const sternG = new THREE.BoxGeometry(0.1, 1.5, 0.08);
    chestBoneParts.push({ geo: sternG, x: 0, y: 1.4, z: 0.47, _dispose: sternG });
    const spineKnobG = knobGeo(0.09);
    const spineZs = [-0.22, -0.18, -0.22, -0.28, -0.41, -0.47, -0.48, -0.45, -0.37];
    for (let i = 0; i < 9; i++) {                                    // spine knuckles down the back
      chestBoneParts.push({ geo: spineKnobG, x: 0, y: -1.30 + i * 0.43, z: spineZs[i] });
    }
    const clavG = new THREE.CylinderGeometry(0.09, 0.09, 2.3, 6);
    chestBoneParts.push({ geo: clavG, x: 0, y: 2.38, z: 0.18, rz: Math.PI / 2, _dispose: clavG });
    chest.add(new THREE.Mesh(mergeParts(chestBoneParts), bone));
    chestBoneParts.forEach(p => p._dispose && p._dispose.dispose());
    spineKnobG.dispose();

    const sbG = new THREE.BoxGeometry(0.55, 0.7, 0.08);
    chest.add(new THREE.Mesh(mergeParts([
      { geo: sbG, x: -0.4, y: 1.8, z: -0.5, ry: -0.4 },
      { geo: sbG, x: 0.4, y: 1.8, z: -0.5, ry: 0.4 },
    ]), darkSkin));
    sbG.dispose();

    // ---------------- arms: long enough to drag past the knees ----------------
    this.arms = [-1, 1].map(side => {
      const sh = new THREE.Group(); sh.position.set(side * 1.12, 2.3, 0); chest.add(sh);
      sh.add(knob(0.22, darkSkin));
      sh.add(lathe(3.9, [[0.05, 0], [0.22, 0.05], [0.24, 0.25], [0.15, 0.8], [0.12, 0.95], [0.05, 1]], skin));
      const elbow = new THREE.Group(); elbow.position.y = -3.9; sh.add(elbow);
      elbow.add(knob(0.15, bone));
      elbow.add(lathe(3.7, [[0.05, 0], [0.15, 0.05], [0.17, 0.3], [0.09, 0.92], [0.05, 1]], skin));
      const wrist = new THREE.Group(); wrist.position.y = -3.7; elbow.add(wrist);
      const hand = new THREE.Group(); wrist.add(hand);
      const palm = lathe(0.6, [[0.06, 0], [0.2, 0.2], [0.22, 0.7], [0.16, 1]], darkSkin, 8); palm.scale.z = 0.45; hand.add(palm);
      const fingers = [];
      for (let i = 0; i < 4; i++) {                                  // two-jointed, overlong fingers
        const f1 = new THREE.Group(); f1.position.set((i - 1.5) * 0.11, -0.58, 0); hand.add(f1);
        f1.add(lathe(0.75, [[0.045, 0], [0.04, 0.9], [0.035, 1]], darkSkin, 6));
        const f2 = new THREE.Group(); f2.position.y = -0.75; f1.add(f2);
        f2.add(lathe(0.7, [[0.035, 0], [0.025, 0.85], [0.004, 1]], darkSkin, 6));
        f1.rotation.z = (i - 1.5) * 0.06;
        fingers.push({ f1, f2 });
      }
      const th = new THREE.Group(); th.position.set(side * -0.17, -0.25, 0.08); th.rotation.z = side * -0.6; hand.add(th);
      th.add(lathe(0.55, [[0.04, 0], [0.03, 0.9], [0.005, 1]], darkSkin, 6));
      return { sh, elbow, wrist, hand, fingers, side };
    });

    // ---------------- neck: a utility pole growing out of the body ----------------
    const neck = new THREE.Group(); neck.position.y = 2.40; chest.add(neck); this.neck = neck;
    const stump = lathe(1.05, [[0.20, 0], [0.27, 0.35], [0.46, 0.68], [0.55, 0.90], [0.50, 1]], skin, 12);
    stump.position.y = 0.68; stump.scale.z = 0.68; neck.add(stump);
    const sinewG = new THREE.LatheGeometry([[0.015, 1], [0.05, 0.7], [0.055, 0]].map(([r, t]) => new V2(r, -t * 1.40)), 5);
    const sinewParts = [];
    for (let i = 0; i < 5; i++) {                                    // sinew wrapping up the pole from shoulders
      const a = i / 5 * Math.PI * 2;
      sinewParts.push({ geo: sinewG, x: Math.cos(a) * 0.15, y: 1.40, z: Math.sin(a) * 0.15, rx: -Math.sin(a) * 0.19, rz: Math.cos(a) * 0.19 });
    }
    neck.add(new THREE.Mesh(mergeParts(sinewParts), darkSkin));
    sinewG.dispose();
    const poleG = new THREE.CylinderGeometry(0.13, 0.19, 4.9, 10); poleG.translate(0, 2.10, 0);
    const crossG = new THREE.BoxGeometry(1.5, 0.12, 0.12);
    neck.add(new THREE.Mesh(mergeParts([
      { geo: poleG, x: 0, y: 0, z: 0 },
      { geo: crossG, x: 0, y: 3.6, z: 0 },
    ]), rust));
    poleG.dispose(); crossG.dispose();
    const insG = new THREE.CylinderGeometry(0.05, 0.07, 0.2, 8);
    neck.add(new THREE.Mesh(mergeParts([-0.6, -0.2, 0.2, 0.6].map(x => ({ geo: insG, x, y: 3.76, z: 0 }))), porcelain));
    insG.dispose();

    // ---------------- head: two civil-defence sirens ----------------
    const head = new THREE.Group(); head.position.y = 4.50; neck.add(head); this.head = head;
    const brkG = new THREE.BoxGeometry(1.6, 0.14, 0.3);
    const mntG = new THREE.CylinderGeometry(0.16, 0.16, 0.5, 10);
    head.add(new THREE.Mesh(mergeParts([{ geo: brkG }, { geo: mntG, y: -0.25 }]), metal));
    brkG.dispose(); mntG.dispose();
    this.mouths = [];
    this.horns = [];
    const hornProfile = [[0.26, 0], [0.3, 0.25], [0.42, 0.55], [0.62, 0.78], [0.95, 0.94], [1.08, 1]];
    const ringZ = [0.5, 1.1, 1.7], ringRadii = [0.33, 0.47, 0.78];
    const ringGs = ringRadii.map(rr => new THREE.TorusGeometry(rr, 0.035, 5, 18));
    const housingG = new THREE.CylinderGeometry(0.42, 0.46, 0.8, 14);
    const capG = new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const hornRustGeo = mergeParts([
      ...ringZ.map((z, i) => ({ geo: ringGs[i], z })),
      { geo: housingG, z: -0.3, rx: Math.PI / 2 },
      { geo: capG, z: -0.7, rx: -Math.PI / 2 },
    ]);
    ringGs.forEach(g => g.dispose()); housingG.dispose(); capG.dispose();
    [-1, 1].forEach(side => {
      const s = new THREE.Group();
      s.position.set(side * 0.68, 0.32, 0.05);
      s.rotation.y = side * 0.72;
      s.userData.basePos = s.position.clone();
      s.userData.baseRot = s.rotation.clone();
      s.userData.side = side;
      const pts = hornProfile.map(([r, t]) => new V2(r, t * 2.2));
      const hornG = new THREE.LatheGeometry(pts, 20); hornG.rotateX(Math.PI / 2);
      s.add(new THREE.Mesh(hornG, metal));
      const innerM = new THREE.Mesh(hornG.clone(), inside); innerM.scale.set(0.96, 0.96, 1); s.add(innerM);
      s.add(new THREE.Mesh(hornRustGeo, rust));
      const lip = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.07, 6, 24), metal); lip.position.z = 2.2; s.add(lip);
      const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.95, 20), new THREE.MeshBasicMaterial({ color: 0xff2200, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      mouth.position.z = 0.7; s.add(mouth);
      this.mouths.push(mouth);
      this.horns.push(s);
      head.add(s);
    });
    // sagging cables from the cross-arm down to the shoulder collar
    const wireGeos = [[-0.6, -0.78], [0.6, 0.82], [-0.2, -0.42]].map(([x0, x1]) => {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x0, 3.8, 0), new THREE.Vector3((x0 + x1) / 2, 2.1, 0.28), new THREE.Vector3(x1, 0.35, 0.16)]);
      return { geo: new THREE.TubeGeometry(curve, 12, 0.025, 4) };
    });
    neck.add(new THREE.Mesh(mergeParts(wireGeos), wireMat));
    wireGeos.forEach(w => w.geo.dispose());
    this.headGlow = new THREE.PointLight(0xff2a10, 0, 30, 2);
    this.headGlow.position.set(0, 0.3, 2.2); head.add(this.headGlow);

    this.setShadowMode(S.shadows);
  };

  SirenHead.prototype.setShadowMode = function (sh) {
    const on = (sh || (LO.settings && LO.settings.shadows) || 'off') !== 'off';
    if (!this.root) return;
    this.root.traverse(o => {
      if (o.isMesh) {
        const isBasic = o.material && o.material.isMeshBasicMaterial;
        o.castShadow = on && !isBasic;
        o.receiveShadow = on && !isBasic;
      }
    });
  };

  SirenHead.prototype.headWorldPos = function (out) {
    return this.head.getWorldPosition(out || new V3());
  };

  SirenHead.prototype.setPatrolSeed = function (seed) {
    let s = ((Number(seed) || 1337) ^ 0x27d4eb2d) >>> 0;
    const rng = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this._patrolRng = rng;
    this._patrolQueue = [];
    this._patrolCursor = 0;
    const corners = [[0, 4], [4, 4], [4, 0]];
    const pick = corners[(rng() * corners.length) | 0];
    this._spawnCorner = pick;
    const nodes = (this.world && this.world.nodes) ? this.world.nodes : [];
    for (let i = 0; i < nodes.length; i++) this._patrolQueue.push(nodes[i]);
    for (let i = this._patrolQueue.length - 1; i > 0; i--) {
      const j = (rng() * (i + 1)) | 0;
      const tmp = this._patrolQueue[i];
      this._patrolQueue[i] = this._patrolQueue[j];
      this._patrolQueue[j] = tmp;
    }
  };

  SirenHead.prototype.spawnFar = function () {
    const c = this._spawnCorner || [4, 4];
    const n = this.world.nodeAt(c[0], c[1]);
    this.pos.set(n.x, 0, n.z);
    this.smashPulse = 0;
  };

  SirenHead.prototype.setLightningReveal = function (amt) {
    const a = Math.max(0, Math.min(1, amt || 0));
    if (this._lastLightningAmt === a) return;
    this._lastLightningAmt = a;
    if (!this.mats) return;
    const keys = ['skin', 'darkSkin', 'bone', 'metal', 'rust'];
    for (let i = 0; i < keys.length; i++) {
      const m = this.mats[keys[i]];
      if (!m || !m.emissive) continue;
      if (a > 0.02) {
        m.emissive.setHex(0x3a5478);
        m.emissiveIntensity = a * 0.62;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  };

  SirenHead.prototype.setState = function (s) {
    if (this.state === s) return;
    this.state = s;
    this.stateTime = 0;
    this.path = [];
    this.onStateChange && this.onStateChange(s);
  };

  SirenHead.prototype.stopChase = function () {
    this.hunting = false;
    this.anger = 0;
    this.target = null;
    this.path = [];
    this.lastHeardTime = -999;
    this.echoApproach = false;
    this.reached = false;
    this.fenceLockPos = null;
    this.ignorePlayerUntil = 0;
    this.fenceDistractUntil = 0;
    this.setState('wander');
  };

  SirenHead.prototype.say = function (kind, dist) {
    const arr = LINES[kind] || LINES.wander;
    const line = arr[(Math.random() * arr.length) | 0];
    const vol = Math.max(0.18, 1 - dist / 140);
    LO.audio.staticBurst(this.voice, 0.42, 0.22);
    LO.audio.radioGarble(this.voice, 0.9, 0.14);
    LO.audio.say('siren', line, { volume: vol, pos: this.pos, panner: this.voice && this.voice.panner, urgent: kind === 'hunt' || dist < 45 });
    this.onAudioEvent && this.onAudioEvent({ kind: 'say', lineKind: kind, line });
  };

  SirenHead.prototype.playDecoy = function (worldPos, lineKind, customLine, fromNet) {
    if (!worldPos || !LO.audio) return false;
    const kind = (lineKind && LINES[lineKind]) ? lineKind : 'decoy';
    const arr = LINES[kind];
    const line = customLine || arr[(Math.random() * arr.length) | 0];
    const pos = { x: worldPos.x || 0, y: 2.2, z: worldPos.z || 0 };
    if (!this.decoyVoice && LO.audio.createMonsterVoice) {
      this.decoyVoice = LO.audio.createMonsterVoice();
    }
    const v = this.decoyVoice || this.voice;
    if (v && v.panner && LO.audio.setPannerPos) {
      LO.audio.setPannerPos(v.panner, pos);
    }
    LO.audio.staticBurst && LO.audio.staticBurst(v, 0.52, 0.28);
    LO.audio.radioGarble && LO.audio.radioGarble(v, 1.05, 0.22);
    LO.audio.say && LO.audio.say('siren', line, {
      volume: kind === 'upload' ? 0.62 : 0.48,
      pos,
      panner: v && v.panner,
      urgent: kind === 'upload',
    });
    if (!fromNet && this.onAudioEvent) {
      this.onAudioEvent({ kind: 'decoy', x: pos.x, z: pos.z, lineKind: kind, line });
    }
    return true;
  };

  // ------------------------------------------------------------
  //  AI update. `playerOrList` accepts a Player or an array of Players (Co-op)
  // ------------------------------------------------------------
  SirenHead.prototype.update = function (dt, playerOrList, time) {
    if (this.scripted || !playerOrList) { this.animate(dt); return; }
    if (LO.admin && (LO.admin.sirenFreeze || LO.admin.freezeAllEntities)) { this.speedNow = 0; this.animate(dt); return; }
    const allPlayers = Array.isArray(playerOrList) ? playerOrList : null;
    const players = this._playersBuf;
    players.length = 0;
    if (allPlayers) {
      for (let i = 0; i < allPlayers.length; i++) {
        const p = allPlayers[i];
        if (p && p.alive !== false) players.push(p);
      }
    } else if (playerOrList && playerOrList.alive !== false) {
      players.push(playerOrList);
    }
    const player = players[0] || (allPlayers ? allPlayers[0] : playerOrList);
    if (!player) { this.animate(dt); return; }

    this.stateTime += dt;
    this.lastTime = time;
    if (this.berserkSmashCd > 0) this.berserkSmashCd -= dt;
    const W = this.world;
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);

    const V = LO.ver ? LO.ver() : { echo: true, sirenFast: true, sirenSmash: true, fastoneV2: true };
    const adminIgnore = !!(LO.admin && LO.admin.sirenIgnore);
    const fastActive = !!(LO.ambush && LO.ambush.active === 'fastone');

    // Nearest living player (plus local host distance for HUD/music)
    let nearestP = player, minDist = Infinity, localDist = Infinity;
    let directSpotClose = false, directP = null;
    const HEAR = 1.3;
    const weatherMuffle = (LO.storm && typeof LO.storm.muffle === 'number') ? LO.storm.muffle : 1;
    let heard = false, strength = 0, heardP = null;

    const dHear = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().hearMult : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.25 : 1);
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const pdx = p.pos.x - this.pos.x, pdz = p.pos.z - this.pos.z;
      const pd = Math.sqrt(pdx * pdx + pdz * pdz);
      if (i === 0) localDist = pd;
      if (p.inBasement) continue;
      if (pd < minDist) { minDist = pd; nearestP = p; }
      const dot = pd > 0.01 ? ((pdx / pd) * sinY + (pdz / pd) * cosY) : 1;
      if (!adminIgnore && !fastActive && !p.hidden && pd < 8.5 && dot > 0.4 && p.noiseRadius > 0) {
        directSpotClose = true;
        directP = p;
      }
      const pRad = (p.noiseRadius || 0) * HEAR * weatherMuffle * dHear;
      if (!adminIgnore && !p.hidden && pRad > 0 && pd < pRad) {
        const st = 1 - pd / pRad;
        if (!heard || st > strength) {
          heard = true;
          strength = st;
          heardP = p;
        }
      }
    }
    const dist = minDist === Infinity ? 999 : minDist;
    this.distToPlayer = localDist === Infinity ? dist : localDist;

    if (directSpotClose && this.state === 'investigate_breach') {
      this.fenceLockPos = null;
      this.ignorePlayerUntil = 0;
      this.fenceDistractUntil = 0;
    }
    const fenceLocked = !!(V.fastoneV2 && this.fenceLockPos && (fastActive || time < this.ignorePlayerUntil) && !directSpotClose);
    if (!fenceLocked && time >= this.ignorePlayerUntil && time >= this.fenceDistractUntil) {
      this.fenceLockPos = null;
    }

    // ---------- HEARING ----------
    if (this.berserk) {
      this.fenceLockPos = null;
      this.ignorePlayerUntil = 0;
      this.fenceDistractUntil = 0;
      this.echoApproach = false;
      this.glowOverride = 1.0;
      this.anger = 100;
      this.hunting = true;

      // Berserk is furious & destructive, NOT omnipotent: detect via scaled noise, close sight, or flashlight beam
      let detectedP = null, bestDetectScore = 0;
      if (!adminIgnore) {
        const blds = W && W.buildings;
        const canBoxLos = !!(blds && W.segmentHitsBox);
        const hearBaseB = HEAR * 0.78 * weatherMuffle * dHear;
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (p.hidden || p.inBasement) continue;
          const pdx = p.pos.x - this.pos.x, pdz = p.pos.z - this.pos.z;
          const pd = Math.sqrt(pdx * pdx + pdz * pdz);
          const dot = pd > 0.01 ? ((pdx / pd) * sinY + (pdz / pd) * cosY) : 1;
          const bRad = (p.noiseRadius || 0) * hearBaseB;
          const heardHere = bRad > 0 && pd < bRad;
          const sightCone = (!p.indoor || pd < 14) && ((pd < 24 && dot > 0.05) || (p.flashOn && pd < 42 && dot > 0.25));
          let seenHere = false;
          if (sightCone) {
            let blocked = false;
            if (canBoxLos) {
              for (let bi = 0; bi < blds.length; bi++) {
                const b = blds[bi];
                if (b.smashed) continue;
                if (W.segmentHitsBox(this.pos.x, this.pos.z, p.pos.x, p.pos.z, b.minX, b.maxX, b.minZ, b.maxZ, 0.35)) { blocked = true; break; }
              }
            }
            seenHere = !blocked;
          }
          if (heardHere || seenHere) {
            const score = (seenHere ? 2 : 1) / Math.max(1, pd);
            if (!detectedP || score > bestDetectScore) {
              bestDetectScore = score;
              detectedP = p;
            }
          }
        }
      }

      if (detectedP) {
        heard = true;
        strength = 1;
        heardP = detectedP;
        this.lastHeard.set(detectedP.pos.x, 0, detectedP.pos.z);
        this.lastHeardTime = time;
        this.berserkChaseUntil = time + 2.25;
        this.berserkTarget = null;
      } else {
        heard = false;
        heardP = null;
        if (time <= (this.berserkChaseUntil || 0)) {
          // Charge toward the last detected spot; once reached, pivot back to town rampage
          if (Math.hypot(this.lastHeard.x - this.pos.x, this.lastHeard.z - this.pos.z) < 4.0) {
            this.berserkChaseUntil = 0;
          }
        }
        if (time > (this.berserkChaseUntil || 0)) {
          this.berserkTargetTimer = (this.berserkTargetTimer || 0) - dt;
          if (!this.berserkTarget || Math.hypot(this.berserkTarget.x - this.pos.x, this.berserkTarget.z - this.pos.z) < 9 || this.berserkTargetTimer <= 0) {
            this.pickBerserkRampageTarget();
          }
          this.lastHeard.copy(this.berserkTarget);
          this.lastHeardTime = time;
        }
      }
      if (this.state !== 'hunt') this.setState('hunt');
    } else if (fenceLocked) {
      heard = false;
    }
    this.heardNow = heard;
    if (this.berserk) {
      // handled above
    } else if (fenceLocked) {
      this.anger = Math.max(0, this.anger - 35 * dt);
      this.hunting = false;
      this.echoApproach = false;
      this.lastHeard.copy(this.fenceLockPos);
      this.lastHeardTime = time;
      if (this.state !== 'investigate_breach') {
        this.reached = false;
        this.setState('investigate_breach');
      }
    } else if (heard && heardP) {
      const hpDist = Math.hypot(heardP.pos.x - this.pos.x, heardP.pos.z - this.pos.z);
      const err = Math.min(6, hpDist * 0.07);
      // while hunting he leads his target, aiming where you are running to
      const lead = this.state === 'hunt' ? 1.2 : 0.4;
      const vx = heardP.vel ? heardP.vel.x : 0;
      const vz = heardP.vel ? heardP.vel.z : 0;
      const rawLeadX = heardP.pos.x + vx * lead + (Math.random() - 0.5) * err;
      const rawLeadZ = heardP.pos.z + vz * lead + (Math.random() - 0.5) * err;
      const clampedLead = this.clampOutsideEvidence({ x: rawLeadX, z: rawLeadZ });
      this.lastHeard.set(clampedLead.x, 0, clampedLead.z);
      this.lastHeardTime = time;
      this.stalkTimer = 0;
      const rate = (26 + 115 * strength) * (this.state === 'hunt' ? 1.5 : this.state === 'search' ? 1.3 : 1);
      this.anger = Math.min(100, this.anger + rate * dt);
    } else {
      const decay = this.state === 'hunt' ? 3 : this.state === 'search' ? 5 : 5;
      if (time - this.lastHeardTime > 2.5) this.anger = Math.max(0, this.anger - decay * dt);
    }
    const sinceHeard = time - this.lastHeardTime;
    this.stalkTimer = fenceLocked ? 0 : (this.stalkTimer || 0) + dt;

    // ---------- ECHOLOCATION ----------
    // roughly once a minute he pings the town. It finds you even if you are
    // silent or hidden, and every ping narrows down where you are.
    // v2.7+: within 50m of any player, echolocation resets to 1 min and pauses until >50m away.
    if (V.echo && !adminIgnore) {
      if (V.echoClosePause && dist <= 50) {
        this.echoTimer = 60;
      } else {
        this.echoTimer -= dt;
        if (!fenceLocked && this.echoTimer <= 0 && this.state !== 'hunt') {
          this.echoTimer = 52 + Math.random() * 16;
          this.echoCount++;
          LO.audio.echoPing(this.voice);
          const surfacePlayers = players.filter(p => p && !p.inBasement);
          if (!surfacePlayers.length) { this.echoTimer = 15; }
          else {
          const echoTarget = surfacePlayers[(Math.random() * surfacePlayers.length) | 0];
          const eDist = Math.hypot(echoTarget.pos.x - this.pos.x, echoTarget.pos.z - this.pos.z);
          const err = Math.max(6, Math.min(45, eDist * 0.45) * Math.pow(0.8, this.echoCount - 1));
          const a = Math.random() * Math.PI * 2, r = Math.random() * err;
          const ep = this.clampOutsideEvidence({ x: echoTarget.pos.x + Math.cos(a) * r, z: echoTarget.pos.z + Math.sin(a) * r });
          this.lastHeard.set(ep.x, 0, ep.z);
          this.lastHeardTime = time;
          this.echoApproach = true;
          this.setState('investigate');
          this.onEcho && this.onEcho(eDist);
          this.onAudioEvent && this.onAudioEvent({ kind: 'echo' });
          }
        } else if (fenceLocked && this.echoTimer <= 0) {
          this.echoTimer = 10; // defer echo until fence distraction finishes
        }
      }
    }
    if (heard) {
      this.echoApproach = false;
      this.fenceDistractUntil = 0;
      this.fenceLockPos = null;
    }

    // ---------- STATE MACHINE ----------
    switch (this.state) {
      case 'wander': {
        const dSpd = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().enemySpeed : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.3 : 1);
        this.speed = (V.sirenFast ? 3.1 : 2.6) * dSpd;
        if (heard) { this.setState('investigate'); this.say('heard', dist); LO.audio.siren(this.voice, 'short', 0.8); this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'short', loud: 0.8 }); break; }
        // he "senses" the living: every so often he heads straight for a player's area
        if (!adminIgnore && !fenceLocked && this.stalkTimer > 40) {
          this.stalkTimer = 0;
          const surfacePlayers = players.filter(p => p && !p.inBasement);
          if (surfacePlayers.length) {
            const stalkTarget = surfacePlayers[(Math.random() * surfacePlayers.length) | 0];
            const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 18;
            const p = this.clampOutsideEvidence(W.projectToStreet({ x: stalkTarget.pos.x + Math.cos(a) * r, z: stalkTarget.pos.z + Math.sin(a) * r }));
            this.path = this.buildSafeStreetPath(this.pos, p);
            break;
          }
        }
        if (!this.path.length) {
          const nodes = W.nodes;
          let n = null;
          if (this._patrolQueue && this._patrolQueue.length && Math.random() < 0.65) {
            n = this._patrolQueue[this._patrolCursor % this._patrolQueue.length];
            this._patrolCursor++;
          } else if (Math.random() < 0.7) {
            const near = W.nearestNode(nearestP.pos);
            const i = Math.max(0, Math.min(4, near.i + ((Math.random() * 3) | 0) - 1));
            const j = Math.max(0, Math.min(4, near.j + ((Math.random() * 3) | 0) - 1));
            n = W.nodeAt(i, j);
          } else {
            n = nodes[(Math.random() * nodes.length) | 0];
          }
          this.path = this.buildSafeStreetPath(this.pos, n);
        }
        break;
      }
      case 'investigate_breach': {
        // High-priority fence breach response: 1.5x investigate speed to cover Hollow Creek quickly
        const dSpd = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().enemySpeed : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.3 : 1);
        this.speed = (V.sirenFast ? 5.0 : 4.2) * 1.5 * dSpd;
        if (directSpotClose && directP) {
          this.setState('investigate');
          this.lastHeard.set(directP.pos.x, 0, directP.pos.z);
          this.anger = Math.max(this.anger, 75);
          break;
        }
        if (!fenceLocked && heard) {
          if (this.anger >= 100) this.startHunt(dist);
          else { this.setState('investigate'); this.say('heard', dist); LO.audio.siren(this.voice, 'short', 0.8); this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'short', loud: 0.8 }); }
          break;
        }
        const target = this.fenceLockPos || this.lastHeard;
        this.goTo(target, dt);
        const fenceHold = this.fenceDistractUntil && time < this.fenceDistractUntil;
        if (!fenceLocked && this.reached && sinceHeard > 2.5) {
          this.fenceDistractUntil = 0;
          this.fenceLockPos = null;
          this.setState('search');
        } else if (!fenceLocked && !fenceHold) {
          this.fenceLockPos = null;
          this.setState('search');
        }
        break;
      }
      case 'investigate': {
        // an echo only gives him a rough idea: he creeps closer slowly
        const dSpd = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().enemySpeed : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.3 : 1);
        this.speed = (this.echoApproach ? 2.6 : (V.sirenFast ? 5.0 : 4.2)) * dSpd;
        if (!fenceLocked && this.anger >= 100) { this.startHunt(dist); break; }
        this.goTo(this.lastHeard, dt);
        const fenceHold = this.fenceDistractUntil && time < this.fenceDistractUntil;
        if (!fenceLocked && this.reached && sinceHeard > 2.5) {
          this.fenceDistractUntil = 0;
          this.fenceLockPos = null;
          this.setState('search');
        } else if (!fenceLocked && !fenceHold && sinceHeard > 18) {
          this.setState('search');
        }
        break;
      }
      case 'hunt': {
        const dSpd = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().enemySpeed : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.3 : 1);
        this.speed = (this.berserk ? 10.2 : (V.sirenFast ? 7.4 : 6.0)) * dSpd; // faster than you can sprint (or classic v1.0 speed)
        this.goTo(this.lastHeard, dt);
        if (!this.berserk && sinceHeard > 9 && this.anger < 60 && this.stateTime > 6) {
          this.setState('search');
          LO.audio.siren(this.voice, 'short', 0.7);
          this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'short', loud: 0.7 });
          this.hunting = false;
        }
        // CATCH — check any living, noisy (or any unhidden in berserk), unhidden player within catch range
        if (!adminIgnore && !(LO.admin && LO.admin.god) && !fenceLocked && this.stateTime > 0.6) {
          for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (!p || p.alive === false || p.downed || p.inBasement || (p.reviveGrace || 0) > 0) continue;
            if (p.hidden || (!this.berserk && (p.noiseRadius || 0) <= 0)) continue;
            if (this.berserk && p.onZipline && (p.pos.y || 0) > 4.0) continue;
            const pd = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
            if (pd < (this.berserk ? 5.2 : 7)) {
              this.onCatch && this.onCatch(p);
              return;
            }
          }
        }
        break;
      }
      case 'search': {
        // sweeps the area around the last sound instead of standing still
        const dSpd = ((LO.getActiveDifficulty ? LO.getActiveDifficulty().enemySpeed : 1) || 1) * (LO.activeRunMods && LO.activeRunMods.bloodMoon ? 1.3 : 1);
        this.speed = 2.6 * dSpd;
        if (heard) {
          if (this.anger >= 100) this.startHunt(dist);
          else { this.setState('investigate'); if (Math.random() < 0.5) this.say('heard', dist); }
          break;
        }
        this.searchPause = (this.searchPause || 0) - dt;
        if (!this.path.length && this.searchPause <= 0) {
          // Sweep outward across varied angular sectors instead of clustering on the same side
          if (this._searchAngle === undefined) this._searchAngle = Math.random() * Math.PI * 2;
          this._searchAngle += (1.75 + Math.random() * 1.15) * (Math.random() < 0.25 ? -1 : 1);
          const a = this._searchAngle;
          const r = 6 + ((this._searchStep = ((this._searchStep || 0) + 1) % 3) * 4.2) + Math.random() * 4.5;
          const rawP = { x: this.lastHeard.x + Math.cos(a) * r, z: this.lastHeard.z + Math.sin(a) * r };
          const outerLim = (W.OUTER_E || (W.HALF + 3)) - 5;
          const p = (V.forestRing && W.isForest && (W.isForest(this.lastHeard) || W.isForest(this.pos)))
            ? { x: Math.max(-outerLim, Math.min(outerLim, rawP.x)), z: Math.max(-outerLim, Math.min(outerLim, rawP.z)) }
            : W.projectToStreet(rawP);
          const safeP = this.clampOutsideEvidence(p);
          const ev = W.hitsEvidenceBuilding && W.hitsEvidenceBuilding(this.pos, safeP, 1.8);
          if (ev) {
            const det = this.detourPoint(this.pos, safeP, ev);
            det.push(safeP);
            this.path = det;
          } else {
            this.path = [safeP];
          }
          this.searchPause = 1.9 + Math.random() * 1.7;
        }
        if (this.path.length) this.followPath(dt); else this.speedNow = 0;
        if (this.stateTime > 18) { this._searchAngle = undefined; this.setState('wander'); this.hunting = false; }
        break;
      }
    }

    // timers: calls and voice lines
    this.callTimer -= dt;
    this.lineTimer -= dt;
    if (this.state === 'hunt') {
      if (this.callTimer <= 0) {
        LO.audio.siren(this.voice, 'blare', this.berserk ? 1.55 : 1.3);
        this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'blare', loud: this.berserk ? 1.55 : 1.3 });
        this.callTimer = this.berserk ? (1.8 + Math.random() * 1.4) : (3.5 + Math.random() * 2);
      }
      if (this.lineTimer <= 0 && !heard) { this.say('hunt', dist); this.lineTimer = 7 + Math.random() * 5; }
    } else if (this.state === 'search') {
      if (this.lineTimer <= 0) { this.say('search', dist); this.lineTimer = 9 + Math.random() * 6; }
      if (this.callTimer <= 0) { LO.audio.staticBurst(this.voice, 1.4, 0.3); this.onAudioEvent && this.onAudioEvent({ kind: 'static', dur: 1.4, vol: 0.3 }); this.callTimer = 4 + Math.random() * 3; }
    } else if (this.state === 'wander') {
      if (this.callTimer <= 0) { LO.audio.siren(this.voice, 'call', 1); this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'call', loud: 1 }); this.callTimer = 22 + Math.random() * 20; }
      if (this.lineTimer <= 0) { this.say('wander', dist); this.lineTimer = 26 + Math.random() * 20; }
    }
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) { LO.audio.creak(this.voice); this.onAudioEvent && this.onAudioEvent({ kind: 'creak' }); this.creakTimer = 5 + Math.random() * 8; }
    // Decoy / mimic voice cast from a flank away from Siren Head's actual body
    if (!this.berserk && !fenceLocked && this.state !== 'hunt' && players.length) {
      this.decoyTimer -= dt;
      if (this.decoyTimer <= 0) {
        const uploading = LO.missionPhase === 'uploading';
        const anchor = players[(Math.random() * players.length) | 0];
        if (anchor && anchor.pos) {
          const ang = Math.random() * Math.PI * 2;
          const off = uploading ? (16 + Math.random() * 14) : (20 + Math.random() * 16);
          const dx = anchor.pos.x + Math.cos(ang) * off;
          const dz = anchor.pos.z + Math.sin(ang) * off;
          const kind = uploading ? (Math.random() < 0.62 ? 'upload' : 'decoy') : 'decoy';
          this.playDecoy({ x: dx, z: dz }, kind);
          if (uploading && this.world && this.world.triggerPowerFlicker && Math.random() < 0.45) {
            this.world.triggerPowerFlicker(1.6 + Math.random() * 0.9);
          }
        }
        this.decoyTimer = uploading ? (16 + Math.random() * 8) : (34 + Math.random() * 18);
      }
    }

    // ---------- MOVEMENT ----------
    if (this.state === 'wander') this.followPath(dt);
    this.animate(dt);
  };

  // a noise that is not the player (a thrown rock) — he goes to check it out
  SirenHead.prototype.hearNoise = function (pos, radius) {
    if (this.scripted) return false;
    const now = this.lastTime || 0;
    const V = LO.ver ? LO.ver() : { fastoneV2: true };
    if (V.fastoneV2 && this.fenceLockPos && ((LO.ambush && LO.ambush.active === 'fastone') || now < this.ignorePlayerUntil)) {
      return false;
    }
    const d = Math.hypot(pos.x - this.pos.x, pos.z - this.pos.z);
    const weatherMuffle = (LO.storm && typeof LO.storm.muffle === 'number') ? LO.storm.muffle : 1;
    const hearMul = (this.berserk ? 1.35 : 1.3) * (radius >= 95 ? 1 : (0.65 + 0.35 * weatherMuffle));
    if (d > radius * hearMul) return false;
    this.lastHeard.set(pos.x, 0, pos.z);
    this.lastHeardTime = now;
    this.echoApproach = false;
    this.path = [];
    if (this.berserk) {
      this.berserkChaseUntil = now + 2.8;
      this.berserkTarget = null;
      return true;
    }
    if (this.state === 'hunt') return true;           // keeps hunting — but toward the rock
    this.anger = Math.min(90, this.anger + 15);
    this.setState('investigate');
    if (Math.random() < 0.6) this.say('heard', d);
    LO.audio.siren(this.voice, 'short', 0.8);
    return true;
  };

  // loud perimeter fence breach (The Fast One entry/exit) — enters high-priority INVESTIGATE_BREACH
  SirenHead.prototype.investigateFence = function (pos) {
    if (this.scripted || !pos) return false;
    const now = this.lastTime || 0;
    const d = Math.hypot(pos.x - this.pos.x, pos.z - this.pos.z);
    this.fenceLockPos = new V3(pos.x, 0, pos.z);
    this.lastHeard.copy(this.fenceLockPos);
    this.lastHeardTime = now;
    this.ignorePlayerUntil = now + 12;
    this.fenceDistractUntil = now + 24;
    this.anger = 0;
    this.echoApproach = false;
    this.path = [];
    this.hunting = false;
    this.reached = false;
    this.stateTime = 0;
    this.setState('investigate_breach');
    if (d < 120) this.say('heard', d);
    LO.audio.siren(this.voice, 'short', 0.9);
    return true;
  };

  SirenHead.prototype.startHunt = function (dist) {
    this.setState('hunt');
    this.hunting = true;
    LO.audio.siren(this.voice, 'blare', 1.5);
    this.onAudioEvent && this.onAudioEvent({ kind: 'siren', sirenKind: 'blare', loud: 1.5 });
    this.callTimer = 3;
    this.lineTimer = 2;
    this.say('hunt', dist);
  };

  // compute 1- or 2-corner padded detour around an evidence building
  SirenHead.prototype.detourPoint = function (from, to, b) {
    const W = this.world;
    const pad = 2.4;
    const x0 = b.minX - pad, x1 = b.maxX + pad, z0 = b.minZ - pad, z1 = b.maxZ + pad;
    const corners = [
      new V3(x0, 0, z0),
      new V3(x1, 0, z0),
      new V3(x1, 0, z1),
      new V3(x0, 0, z1),
    ];
    const clear = (a, c) => !W.segmentHitsBox(a.x, a.z, c.x, c.z, b.minX, b.maxX, b.minZ, b.maxZ, 1.5);
    let best = null, bestLen = Infinity;
    for (let i = 0; i < 4; i++) {
      const c = corners[i];
      if (clear(from, c) && clear(c, to)) {
        const len = Math.hypot(c.x - from.x, c.z - from.z) + Math.hypot(to.x - c.x, to.z - c.z);
        if (len < bestLen) { bestLen = len; best = [c]; }
      }
    }
    if (best) return best;
    for (let i = 0; i < 4; i++) {
      for (const step of [1, 3]) {
        const c1 = corners[i], c2 = corners[(i + step) & 3];
        if (clear(from, c1) && clear(c2, to)) {
          const len = Math.hypot(c1.x - from.x, c1.z - from.z) +
            Math.hypot(c2.x - c1.x, c2.z - c1.z) +
            Math.hypot(to.x - c2.x, to.z - c2.z);
          if (len < bestLen) { bestLen = len; best = [c1, c2]; }
        }
      }
    }
    return best || [corners[0]];
  };

  SirenHead.prototype.pickBerserkRampageTarget = function () {
    const W = this.world;
    const blds = W && W.buildings;
    const mid = [], any = [];
    if (blds && blds.length) {
      for (let i = 0; i < blds.length; i++) {
        const b = blds[i];
        if (!b || b.smashed || b.outskirt) continue;
        const cx = (b.minX + b.maxX) * 0.5, cz = (b.minZ + b.maxZ) * 0.5;
        const d = Math.hypot(cx - this.pos.x, cz - this.pos.z);
        any.push({ x: cx, z: cz });
        if (d >= 24 && d <= 125) mid.push({ x: cx, z: cz });
      }
    }
    const pool = mid.length ? mid : any;
    if (pool.length) {
      const pick = pool[(Math.random() * pool.length) | 0];
      this.berserkTarget = new V3(pick.x, 0, pick.z);
    } else {
      this.berserkTarget = new V3((Math.random() - 0.5) * 190, 0, (Math.random() - 0.5) * 190);
    }
    this.berserkTargetTimer = 5.5 + Math.random() * 4.5;
    return this.berserkTarget;
  };

  SirenHead.prototype.setBerserk = function (on) {
    this.berserk = !!on;
    if (this.berserk) {
      this.anger = 100;
      this.hunting = true;
      this.fenceLockPos = null;
      this.ignorePlayerUntil = 0;
      this.fenceDistractUntil = 0;
      this.echoApproach = false;
      this.glowOverride = 1.0;
      this.state = 'hunt';
      this.stateTime = 0;
      this.path = [];
      this.berserkSmashCd = 0;
      this._berserkScanCd = 0;
      this.berserkTarget = null;
      this.berserkTargetTimer = 0;
      this.berserkChaseUntil = 0;
      this.lastHeardTime = -999;
      this.pickBerserkRampageTarget();
      if (this.berserkTarget) this.lastHeard.copy(this.berserkTarget);
      this.callTimer = 0.2;
    } else {
      this.glowOverride = undefined;
      this.forceLean = undefined;
      this.armRaise = 0;
      this.pos.y = 0;
      this.berserkChaseUntil = 0;
      this.berserkTarget = null;
    }
  };

  SirenHead.prototype.rushToCamera = function (camPos, fwdX, fwdZ, frac, dt) {
    const k = Math.max(0, Math.min(1, frac));
    const ease = k * k;
    const dist = 14.0 - ease * 12.15;
    this.pos.x = camPos.x + fwdX * dist;
    this.pos.z = camPos.z + fwdZ * dist;
    this.pos.y = Math.max(-10.5, (camPos.y - 11.45) * Math.min(1, k * 1.15));
    this.yaw = Math.atan2(-fwdX, -fwdZ);
    this.state = 'hunt';
    this.speedNow = 95;
    this.forceLean = 0.58;
    this.armRaise = -1.05;
    this.glowOverride = 1.0;
    this.animate(dt || 0.016);
  };

  SirenHead.prototype.clampOutsideEvidence = function (pt) {
    if (this.berserk) return new V3(pt.x, 0, pt.z);
    const W = this.world;
    const out = new V3(pt.x, 0, pt.z);
    const b = W.evidenceBuildingAt && W.evidenceBuildingAt(out.x, out.z, 1.6);
    if (!b) return out;
    const pad = 1.9;
    const dL = Math.abs(out.x - (b.minX - pad)), dR = Math.abs((b.maxX + pad) - out.x);
    const dB = Math.abs(out.z - (b.minZ - pad)), dF = Math.abs((b.maxZ + pad) - out.z);
    const m = Math.min(dL, dR, dB, dF);
    if (m === dL) out.x = b.minX - pad;
    else if (m === dR) out.x = b.maxX + pad;
    else if (m === dB) out.z = b.minZ - pad;
    else out.z = b.maxZ + pad;
    return out;
  };

  SirenHead.prototype.buildSafeStreetPath = function (from, dest) {
    const W = this.world;
    const safeDest = this.clampOutsideEvidence(dest);
    const p = W.path(from, safeDest).map(n => new V3(n.x, 0, n.z));
    if (p.length > 1) {
      const a = p[0], b = p[1];
      const along = (b.x - a.x) * (from.x - a.x) + (b.z - a.z) * (from.z - a.z);
      if (along > 0) p.shift();
    }
    if (!this.berserk && p.length && W.hitsEvidenceBuilding) {
      const evFirst = W.hitsEvidenceBuilding(from, p[0], 1.7);
      if (evFirst) {
        const det = this.detourPoint(from, p[0], evFirst);
        p.unshift(...det);
      }
    }
    const last = p.length ? p[p.length - 1] : from;
    const evLast = !this.berserk && W.hitsEvidenceBuilding && W.hitsEvidenceBuilding(last, safeDest, 1.7);
    if (evLast) {
      p.push(...this.detourPoint(last, safeDest, evLast));
    }
    p.push(new V3(safeDest.x, 0, safeDest.z));
    return p;
  };

  // go toward a point: cut straight across non-evidence blocks when close/hunting,
  // but always path around buildings that contain evidence (unless berserk)
  SirenHead.prototype.goTo = function (target, dt) {
    const W = this.world;
    const V = LO.ver ? LO.ver() : { forestRing: true };
    const dest = this.clampOutsideEvidence(target);
    const d = Math.hypot(dest.x - this.pos.x, dest.z - this.pos.z);
    this.reached = d < 3.5;
    if (this.reached) { this.speedNow = 0; this.path = []; return; }
    this.repathTimer -= dt;
    if (this.berserk) {
      this.path = [dest];
      this.followPath(dt);
      return;
    }
    const inForestArea = !!(V.forestRing && W.isForest && (W.isForest(this.pos) || W.isForest(dest)));
    const directLimit = inForestArea ? 78 : (this.state === 'hunt' ? 52 : 34);
    const blockedEv = W.hitsEvidenceBuilding && W.hitsEvidenceBuilding(this.pos, dest, 1.8);
    if (d < directLimit && !blockedEv) {
      this.path = [dest];
    } else if (d < 26 && blockedEv) {
      if (this.repathTimer <= 0 || !this.path.length) {
        this.repathTimer = 0.6;
        const det = this.detourPoint(this.pos, dest, blockedEv);
        det.push(dest);
        this.path = det;
      }
    } else if (this.repathTimer <= 0 || !this.path.length) {
      this.repathTimer = 1.4;
      const proj = inForestArea ? dest : W.projectToStreet(dest);
      this.path = this.buildSafeStreetPath(this.pos, proj);
    }
    this.followPath(dt);
  };

  SirenHead.prototype.followPath = function (dt) {
    if (!this.path.length) { this.speedNow = 0; return; }
    const W = this.world;
    const V = LO.ver ? LO.ver() : { forestRing: true };
    const t = this.path[0];
    const dx = t.x - this.pos.x, dz = t.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.2) { this.path.shift(); return; }
    const want = Math.atan2(dx, dz);
    let diff = want - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnRate = this.berserk ? 6.5 : (this.state === 'investigate_breach' ? 4.2 : 1.6);
    this.yaw += Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));
    const facing = Math.max(0, Math.cos(diff));
    const forestSlow = (!this.berserk && V.forestRing && W.isForest && W.isForest(this.pos)) ? 0.68 : 1;
    const admMult = (LO.admin && typeof LO.admin.sirenSpeedMult === 'number') ? LO.admin.sirenSpeedMult : 1;
    const step = this.speed * admMult * forestSlow * dt * (0.25 + 0.75 * facing);
    const move = Math.min(step, d);
    let nx = this.pos.x + Math.sin(this.yaw) * move;
    let nz = this.pos.z + Math.cos(this.yaw) * move;

    // never clip into an evidence-containing building — slide outside its perimeter and detour (unless berserk)
    const evB = !this.berserk && W.evidenceBuildingAt && W.evidenceBuildingAt(nx, nz, 1.5);
    if (evB) {
      const pad = 1.65;
      const dL = Math.abs(nx - (evB.minX - pad)), dR = Math.abs((evB.maxX + pad) - nx);
      const dB = Math.abs(nz - (evB.minZ - pad)), dF = Math.abs((evB.maxZ + pad) - nz);
      const m = Math.min(dL, dR, dB, dF);
      if (m === dL) nx = evB.minX - pad;
      else if (m === dR) nx = evB.maxX + pad;
      else if (m === dB) nz = evB.minZ - pad;
      else nz = evB.maxZ + pad;
      if (W.segmentHitsBox && W.segmentHitsBox(this.pos.x, this.pos.z, t.x, t.z, evB.minX, evB.maxX, evB.minZ, evB.maxZ, 1.4)) {
        const det = this.detourPoint({ x: nx, z: nz }, t, evB);
        if (det.length) this.path = det.concat(this.path);
      }
    }

    this.pos.x = nx;
    this.pos.z = nz;
    this.speedNow = step / Math.max(dt, 1e-4);

    // smash straight through buildings (every building in sight during Berserk evac!)
    if (this.berserk && W.smashBuildingsInRadius) {
      this._berserkScanCd = (this._berserkScanCd || 0) - dt;
      if (this._berserkScanCd <= 0) {
        this._berserkScanCd = 0.16;
        const dir = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
        const ax = this.pos.x + dir.x * 4.2, az = this.pos.z + dir.z * 4.2;
        const smashed = W.smashBuildingsInRadius(ax, az, 15.5, dir, { forceAll: true });
        if (smashed > 0) {
          this.smashPulse = 0.95;
          if ((this.berserkSmashCd || 0) <= 0) {
            this.berserkSmashCd = 0.48;
            LO.audio.buildingSmash(this.pos);
            this.onSmash && this.onSmash({ cx: ax, cz: az }, this.pos, true);
          }
        }
      }
    } else if (!LO.ver || LO.ver().sirenSmash) {
      const hit = W.smashableBuildingAt && W.smashableBuildingAt(this.pos.x, this.pos.z, 1.3);
      if (hit) {
        const dir = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
        if (W.smashBuilding(hit, this.pos, dir)) {
          LO.audio.buildingSmash(this.pos);
          this.smashPulse = 0.65;
          this.onSmash && this.onSmash(hit, this.pos);
        }
      }
    }
    // break through perimeter fences if touched (leaving persistent scattered wood planks)
    const fLim = (W.HALF || 110) - 5;
    if (W.fences && (Math.abs(this.pos.x) > fLim || Math.abs(this.pos.z) > fLim)) {
      for (let i = 0; i < W.fences.length; i++) {
        const f = W.fences[i];
        if (f.broken) continue;
        const dx = Math.abs(this.pos.x - f.pos.x), dz = Math.abs(this.pos.z - f.pos.z);
        const hit = f.axis === 'z' ? (dx < 1.8 && dz < 3.15) : (dz < 1.8 && dx < 3.15);
        if (hit) {
          const dir = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
          if (W.smashFence) W.smashFence(f, this.pos, dir);
          else {
            f.broken = true;
            f.mesh.visible = false;
            if (f.collider) f.collider.disabled = true;
          }
          LO.audio.fenceSmash && LO.audio.fenceSmash(f.pos);
        }
      }
    }
  };

  // ------------------------------------------------------------
  //  ANIMATION
  // ------------------------------------------------------------
  SirenHead.prototype.animate = function (dt) {
    const v = this.speedNow || 0;
    this.root.rotation.y = this.yaw;
    this.animT = (this.animT || 0) + dt;
    const T = this.animT;
    this.phase += dt * (0.5 + v * 0.34);
    const ph = this.phase;
    const amp = Math.min(1, v / 3.5);
    const hunt = this.state === 'hunt' ? 1 : 0;
    this.huntK = (this.huntK || 0) + (hunt - (this.huntK || 0)) * Math.min(1, dt * 2);
    const H = this.huntK;

    // ---- legs: long, heavy strides; knees fold during the swing, feet stay flat-ish
    for (let li = 0; li < this.legs.length; li++) {
      const L = this.legs[li];
      const p = ph + (L.side > 0 ? Math.PI : 0);
      L.thigh.rotation.x = -Math.sin(p) * 0.55 * amp - 0.06;
      L.knee.rotation.x = 0.1 + (0.15 + Math.max(0, -Math.cos(p)) * 0.95) * amp;
      L.ankle.rotation.x = -(L.thigh.rotation.x + L.knee.rotation.x) * 0.75;
      L.thigh.rotation.z = L.side * 0.04;
    }
    // footstep when a stride lands
    const sgn = Math.sign(Math.sin(ph));
    if (amp > 0.1 && sgn !== this.lastStepSign) {
      this.lastStepSign = sgn;
      const footX = this.pos.x + Math.cos(this.yaw) * sgn * 0.6, footZ = this.pos.z - Math.sin(this.yaw) * sgn * 0.6;
      LO.audio.giantStep({ x: footX, y: 0, z: footZ }, 0.5 + amp * 0.6);
      this.onStep && this.onStep(this.pos);
    }
    // ---- hips: drop on each step and sway side to side
    this.hip.position.y = 9.0 - Math.abs(Math.cos(ph)) * 0.42 * amp;
    this.hip.rotation.z = Math.sin(ph) * 0.06 * amp;
    this.hip.rotation.y = Math.sin(ph) * 0.1 * amp;

    // ---- posture
    this.smashPulse = Math.max(0, (this.smashPulse || 0) - dt * 1.8);
    const sp = this.smashPulse;
    const searching = this.state === 'search' || ((this.state === 'investigate' || this.state === 'investigate_breach') && this.reached);
    const targetLean = this.forceLean !== undefined ? this.forceLean : (searching ? 0.5 : 0.14 + H * 0.22 + sp * 0.45);
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 1.5);
    this.torso.rotation.x = this.lean;
    this.torso.rotation.y = -Math.sin(ph) * 0.13 * amp;            // shoulders counter-swing the hips
    this.torso.rotation.z = -Math.sin(ph) * 0.04 * amp;
    const breathe = Math.sin(T * 1.2) * 0.025;
    this.chest.scale.set(1 + breathe, 1 + breathe * 0.4, 1 + breathe);

    // ---- arms: dangle and swing with a lagging elbow; reach forward when hunting
    for (let ai = 0; ai < this.arms.length; ai++) {
      const A = this.arms[ai];
      const p = ph + (A.side > 0 ? 0 : Math.PI);
      A.sh.rotation.x = Math.sin(p) * 0.34 * amp - this.lean * 0.85 + (this.armRaise || 0) - H * 0.35 - sp * 0.7;
      A.sh.rotation.z = A.side * (0.07 + H * 0.18 + sp * 0.22) + Math.sin(T * 0.7 + A.side) * 0.015;
      A.elbow.rotation.x = -(0.25 + Math.max(0, Math.sin(p - 0.7)) * 0.4 * amp) - H * 0.45;
      A.wrist.rotation.x = Math.sin(p - 1.3) * 0.25 * amp - 0.1;
      const curl = 0.25 + H * 0.55 + Math.max(0, Math.sin(T * 5 + A.side * 2)) * 0.06;
      const fins = A.fingers;
      for (let i = 0; i < fins.length; i++) {
        fins[i].f1.rotation.x = curl + i * 0.03;
        fins[i].f2.rotation.x = curl * 1.3;
      }
    }

    // ---- head: delayed bob, listening turns, and the odd twitch
    this.headTurnT = (this.headTurnT || 0) + dt;
    const look = searching
      ? Math.tanh(Math.sin(this.headTurnT * 0.65) * 2.2) * 0.92
      : Math.sin(this.headTurnT * 0.3) * 0.2;
    this.headTurn += (look - this.headTurn) * Math.min(1, dt * (searching ? 2.4 : 2));
    this.twitchT = (this.twitchT || 3) - dt;
    if (this.twitchT <= 0) { this.twitch = (Math.random() - 0.5) * 0.5; this.twitchT = 2 + Math.random() * 6; }
    this.twitch = (this.twitch || 0) * Math.exp(-dt * 6);
    this.neck.rotation.y = this.headTurn + this.twitch;
    this.neck.rotation.z = Math.sin(this.headTurnT * 0.9) * 0.05 + this.twitch * 0.4;
    this.neck.rotation.x = -this.lean * 0.45 + (this.neckDip || 0) + Math.sin(ph * 2 - 0.8) * 0.04 * amp;
    this.head.rotation.z = Math.sin(T * 0.5) * 0.03;

    // ---- horn glow by anger
    const g = this.glowOverride !== undefined ? this.glowOverride : this.anger / 100;
    this.glow += (g - this.glow) * Math.min(1, dt * 3);
    const flick = this.state === 'hunt' ? 0.75 + Math.random() * 0.25 : 1;
    for (let mi = 0; mi < this.mouths.length; mi++) this.mouths[mi].material.opacity = this.glow * 0.9 * flick;
    this.headGlow.intensity = this.glow * 3 * flick;

    // sound emitter follows the head
    if (this.voice) {
      const hp = this.headWorldPos(tmp);
      LO.audio.setPannerPos(this.voice.panner, hp);
    }
  };
  const tmp = new V3();

  SirenHead.prototype.getNetState = function () {
    return {
      x: +this.pos.x.toFixed(2),
      z: +this.pos.z.toFixed(2),
      yaw: +this.yaw.toFixed(3),
      state: this.state,
      speedNow: +(this.speedNow || 0).toFixed(2),
      anger: Math.round(this.anger || 0),
      hunting: !!this.hunting,
      reached: !!this.reached,
      smashPulse: +(this.smashPulse || 0).toFixed(2),
      berserk: !!this.berserk,
    };
  };

  SirenHead.prototype.applyNetState = function (snap, dt, refPos) {
    if (!snap) { this.animate(dt); return; }
    const k = Math.min(1, 1 - Math.exp(-14 * (dt || 0.016)));
    this.pos.x += (snap.x - this.pos.x) * k;
    this.pos.z += (snap.z - this.pos.z) * k;
    let dYaw = snap.yaw - this.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.yaw += dYaw * k;
    if (snap.state && snap.state !== this.state) {
      this.state = snap.state;
      this.stateTime = 0;
    }
    this.speedNow = snap.speedNow || 0;
    this.anger = snap.anger || 0;
    this.hunting = !!snap.hunting;
    this.reached = !!snap.reached;
    if (!!snap.berserk !== this.berserk) {
      this.berserk = !!snap.berserk;
      this.glowOverride = this.berserk ? 1.0 : undefined;
    }
    if (snap.smashPulse > (this.smashPulse || 0)) this.smashPulse = snap.smashPulse;
    this.distToPlayer = refPos ? Math.hypot(this.pos.x - refPos.x, this.pos.z - refPos.z) : 999;
    this.animate(dt);
  };

  SirenHead.prototype.status = function (player) {
    if (player.hidden && this.state !== 'wander') return 'hidden';
    if (this.state === 'hunt') return 'angry';
    if (this.state === 'search') return 'searching';
    if (this.state === 'investigate' || this.state === 'investigate_breach') return 'heard';
    return 'calm';
  };

  SirenHead.prototype.dispose = function () {
    if (this.root && this.root.parent) this.root.parent.remove(this.root);
    else if (this.scene && this.root) this.scene.remove(this.root);
    if (this.voice) { try { this.voice.out.disconnect(); } catch (e) {} }
    const seenG = new Set(), seenM = new Set();
    if (this.root) {
      this.root.traverse(o => {
        if (o.geometry && !seenG.has(o.geometry)) {
          seenG.add(o.geometry);
          o.geometry.dispose();
        }
        const m = o.material;
        if (m) {
          const arr = Array.isArray(m) ? m : [m];
          for (let i = 0; i < arr.length; i++) {
            const mat = arr[i];
            if (!mat || seenM.has(mat)) continue;
            seenM.add(mat);
            if (mat.map && (!mat.map.userData || !mat.map.userData._cachedTex) && mat.map.dispose) mat.map.dispose();
            mat.dispose();
          }
        }
      });
    }
    if (this.mats) {
      const vals = Object.values(this.mats);
      for (let i = 0; i < vals.length; i++) {
        const mat = vals[i];
        if (!mat || seenM.has(mat)) continue;
        seenM.add(mat);
        if (mat.map && (!mat.map.userData || !mat.map.userData._cachedTex) && mat.map.dispose) mat.map.dispose();
        mat.dispose();
      }
    }
    if (this._playersBuf) this._playersBuf.length = 0;
  };
})();
