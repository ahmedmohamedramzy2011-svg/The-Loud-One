// ============================================================
//  THE LOUD ONE — cutscenes: the drive in, and the arrest
// ============================================================
(function () {
  const V3 = THREE.Vector3;
  const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { const x = clamp01(t); return x * x * (3 - 2 * x); };

  // Generic timeline: events fire once at their time, update runs per frame
  function Timeline(duration, events, update, onEnd) {
    this.t = 0; this.duration = duration; this.events = events.map(e => Object.assign({ done: false }, e));
    this.updateFn = update; this.onEnd = onEnd; this.finished = false;
  }
  Timeline.prototype.update = function (dt) {
    if (this.finished) return;
    this.t += dt;
    this.events.forEach(e => { if (!e.done && this.t >= e.at) { e.done = true; e.fn(); } });
    this.updateFn(this.t, dt);
    if (this.t >= this.duration) this.finish();
  };
  Timeline.prototype.finish = function () {
    if (this.finished) return;
    this.finished = true;
    this.onEnd && this.onEnd();
  };

  // ==========================================================
  //  OPENING — driving into Hollow Creek
  // ==========================================================
  function opening(ctx) {
    const { world: W, camera, siren, ui } = ctx;
    const A = LO.audio;
    const carStop = W.playerCarPos;
    const carPaint = (W.M && W.M.playerCarPaint) || (W.M ? (W.M.playerCarPaint = W.mat({ color: 0x23384f, roughness: 0.4, metalness: 0.4 })) : null);
    const car = W.car(carStop.x, -480, 0, { headlightsOn: true, noCollide: true, paint: carPaint });
    // Volumetric headlight glow cones + reused pooled SpotLight (keeps scene SpotLight count constant -> zero shader recompile on skip/end)
    const beamMat = (W.M && W.M.cutBeam) || (W.M ? (W.M.cutBeam = new THREE.MeshBasicMaterial({
      color: 0xfff0d0, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })) : null);
    const beamGeo = W._cutBeamGeo || (W._cutBeamGeo = (() => {
      const g = new THREE.ConeGeometry(4.2, 26, 16, 1, true);
      g.rotateX(-Math.PI * 0.5);
      g.translate(0, 0, 13);
      return g;
    })());
    const beamCones = [];
    if (beamMat) {
      [-0.65, 0.65].forEach(x => {
        const cone = new THREE.Mesh(beamGeo, beamMat);
        cone.position.set(x, 0.72, 2.25);
        cone.rotation.x = 0.05;
        car.add(cone);
        beamCones.push(cone);
      });
    }
    const rf = W.remoteFlashLight || null;
    const setHeadlights = on => {
      for (let i = 0; i < beamCones.length; i++) beamCones[i].visible = !!on;
      if (rf) rf.intensity = on ? 6.5 : 0;
    };
    setHeadlights(true);
    ctx.cleanup.push(() => {
      if (rf) rf.intensity = 0;
      car.parent && car.parent.remove(car);
    });

    siren.scripted = true;
    siren.pos.set(0, 0, 40);
    siren.yaw = Math.PI; // facing the road
    siren.glowOverride = 0.35;
    siren.speedNow = 0;

    let engine = A.engine();
    ctx.cleanup.push(() => { if (engine) { engine.stop(); engine = null; } });

    // stand barricades intact before the car drives in, then leave them rammed afterward
    W.setBarricadesIntact && W.setBarricadesIntact();
    const cutDebris = new THREE.Group();
    W.root.add(cutDebris);
    const barShards = [];
    let rammed = false, ramClock = 0;
    ctx.cleanup.push(() => {
      cutDebris.parent && cutDebris.parent.remove(cutDebris);
      W.setBarricadesRammed && W.setBarricadesRammed();
    });

    const plankGeo = W._cutPlankGeo || (W._cutPlankGeo = new THREE.BoxGeometry(1.15, 0.06, 0.24));
    function triggerBarricadeRam(impactZ) {
      rammed = true;
      ramClock = 0;
      A.fenceSmash && A.fenceSmash({ x: carStop.x, y: 0.7, z: impactZ });
      A.boom && A.boom(0.65);
      ctx.shake(0.85);
      // spawn flying striped planks & wooden barricade splinters over/beside the hood
      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(plankGeo, i % 2 === 0 ? W.M.barricade : W.M.wood);
        m.position.set(carStop.x + (Math.random() - 0.5) * 4.2, 0.55 + Math.random() * 0.7, impactZ + (Math.random() - 0.5) * 1.4);
        m.scale.set(0.45 + Math.random() * 0.85, 0.8 + Math.random() * 0.6, 0.6 + Math.random() * 0.7);
        cutDebris.add(m);
        barShards.push({
          mesh: m,
          vx: (Math.random() - 0.5) * 11 + (i % 2 ? -2.2 : 2.2),
          vy: 3.5 + Math.random() * 6.5,
          vz: 8 + Math.random() * 14,
          rx: (Math.random() - 0.5) * 13,
          ry: (Math.random() - 0.5) * 13,
          rz: (Math.random() - 0.5) * 13,
        });
      }
    }

    // car z as a function of time (decelerates smoothly after plowing through -114)
    function carZ(t) {
      if (t < 21) return -480 + t * 16;
      const u = clamp01((t - 21) / 8);
      const k = 1 - Math.pow(1 - u, 2.4);
      return lerp(-144, carStop.z, k);
    }
    const look = new V3();
    // the shots were designed on a 38s clock; stretched to 58s to fit the recorded narration
    const KNOTS = [[0, 0], [9, 7], [19, 15], [27, 21], [37, 29], [58, 38]];
    function warp(T) {
      for (let i = 1; i < KNOTS.length; i++) {
        const [a0, b0] = KNOTS[i - 1], [a1, b1] = KNOTS[i];
        if (T <= a1) return b0 + (T - a0) / (a1 - a0) * (b1 - b0);
      }
      return 38;
    }
    const tl = new Timeline(58, [
      { at: 0.3, fn: () => { A.playMusic('tension', 3); ui.fadeIn(2.5); } },
      { at: 1.5, fn: () => ui.caption('HOLLOW CREEK', 'October 24 · 2:47 AM') },
      { at: 2.5, fn: () => A.say('player', 'Three weeks ago, Hollow Creek had two thousand people living in it. Now it has none.') },
      { at: 7.5, fn: () => ui.caption('') },
      { at: 13.0, fn: () => A.say('player', 'The news called it a gas leak. Everybody just packed up and left in the middle of the night.') },
      { at: 21.3, fn: () => A.say('player', 'But I heard the emergency calls. Those weren\'t gas leaks. Those were sirens.') },
      { at: 23.5, fn: () => A.siren(siren.voice, 'call', 0.7) },
      { at: 29.2, fn: () => A.say('player', '...Wait. What is that?') },
      { at: 32.4, fn: () => { setHeadlights(false); A.staticBurst(null, 0.6, 0.3); } },
      { at: 32.75, fn: () => { setHeadlights(true); } },
      { at: 33.0, fn: () => { setHeadlights(false); } },
      { at: 33.75, fn: () => { setHeadlights(true); siren.pos.set(W.STREETS[4], 0, W.STREETS[4]); siren.glowOverride = 0; } },
      { at: 34.4, fn: () => A.say('player', 'Gone. Okay. Okay. It\'s just the dark.') },
      { at: 39.0, fn: () => A.say('player', 'I need photos. Real proof that thing did this. Get enough, and the police will have to send in everything they\'ve got.') },
      { at: 50.6, fn: () => A.say('player', 'Stay quiet. Whatever happens... stay quiet.') },
      { at: 55.6, fn: () => ui.fadeOut(2) },
    ], (T, dt) => {
      const t = warp(T);
      const z = carZ(t);
      car.position.set(carStop.x, 0, z);
      if (rf && rf.intensity > 0) {
        rf.position.set(carStop.x, 0.88, z + 2.3);
        rf.target.position.set(carStop.x, 0.1, z + 28);
        rf.target.updateMatrixWorld();
      }
      const barLine = -(W.HALF + 4);
      if (!rammed && z + 2.2 >= barLine) {
        triggerBarricadeRam(barLine);
      }
      if (rammed && W.barricades) {
        ramClock += dt;
        const rk = ease(clamp01(ramClock / 0.85));
        W.barricades.forEach(b => {
          b.group.position.lerpVectors(b.basePos, b.ramPos, rk);
          b.group.rotation.set(
            lerp(b.baseRot.x, b.ramRot.x, rk),
            lerp(b.baseRot.y, b.ramRot.y, rk),
            lerp(b.baseRot.z, b.ramRot.z, rk)
          );
        });
        for (let i = 0; i < barShards.length; i++) {
          const s = barShards[i];
          s.vy -= 18 * dt;
          s.mesh.position.x += s.vx * dt;
          s.mesh.position.y += s.vy * dt;
          s.mesh.position.z += s.vz * dt;
          if (s.mesh.position.y <= 0.04) {
            s.mesh.position.y = 0.04;
            s.vy *= -0.22; s.vx *= 0.55; s.vz *= 0.55;
            s.rx *= 0.3; s.ry *= 0.3; s.rz *= 0.3;
          }
          s.mesh.rotation.x += s.rx * dt;
          s.mesh.rotation.y += s.ry * dt;
          s.mesh.rotation.z += s.rz * dt;
        }
      }
      if (engine) engine.set(t < 29 ? 0.35 : Math.max(0, 0.35 - (t - 29) * 0.15), t < 21 ? 1 : Math.max(0.2, 1 - (t - 21) / 8));
      if (t > 31 && engine) { engine.stop(); engine = null; }
      siren.update(dt, null, 0);

      if (t < 7) {                       // aerial over the forest
        camera.position.set(carStop.x + 30 - t * 2, 38 - t * 1.5, z - 40 + t * 2);
        look.set(carStop.x, 0, z + 30);
      } else if (t < 15) {               // tracking alongside
        const k = (t - 7) / 8;
        camera.position.set(carStop.x - 5.5, 1.2, z + lerp(4, -2, k));
        look.set(carStop.x, 0.9, z + 8);
      } else if (t < 21) {               // passing the welcome sign
        camera.position.set(-14, 1.6, -147);
        look.set(lerp(-8, carStop.x, clamp01((t - 15) / 6)), 1.5, Math.max(-150, z));
        if (t < 18) look.set(-8, 2.4, -150);
      } else if (t < 29) {               // driver's POV toward the roadblock & town
        camera.position.set(carStop.x - 0.4, 1.25, z + 0.4);
        const dip = Math.sin(clamp01((t - 23.4) / 2.2) * Math.PI);
        const ly = t < 26.2 ? lerp(9, 4.2, dip) : 3;
        const lx = t < 26.2 ? lerp(0, carStop.x * 0.4, dip) : carStop.x - 0.2 + Math.sin(t) * 0.1;
        const lz = t < 26.2 ? 40 : z + 60;
        look.set(lx, ly, lz);
      } else {                           // parked, outside the car
        const k = clamp01((t - 29) / 7);
        camera.position.set(carStop.x + 4 + k * 1.5, 1.7, carStop.z - 2 - k * 2);
        look.set(carStop.x + 0.5, 1.2, carStop.z + 6);
      }
      ctx.applyShake(look);
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }, () => {
      ctx.onDone && ctx.onDone(car);
    });
    return tl;
  }

  // ==========================================================
  //  ENDING — the heavy response arrives
  // ==========================================================
  function ending(ctx) {
    const { world: W, camera, siren, scene, ui } = ctx;
    const A = LO.audio;
    const group = new THREE.Group(); W.root.add(group);
    ctx.cleanup.push(() => W.root.remove(group));

    // ---- dawn ----
    {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#1d2638'); gr.addColorStop(0.5, '#6b5a6a'); gr.addColorStop(0.8, '#c98a62'); gr.addColorStop(1, '#e6b07a');
      g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
      W.skyMat.map = tex; W.skyMat.needsUpdate = true;
      W.stars.visible = false; W.moon.visible = false; W.moonHalo.visible = false;
      scene.fog.color.set(0x6a5a58);
      if (scene.fog.density) scene.fog.density *= 0.6;
      W.hemi.color.set(0xb8a8a8); W.hemi.groundColor.set(0x30282a); W.hemi.intensity = 0.9;
      W.moonLight.color.set(0xffc49a); W.moonLight.intensity = 1.1;
      W.moonLight.position.set(120, 40, -160);
    }

    // ---- Siren Head waits in the town centre ----
    siren.scripted = true;
    siren.pos.set(0, 0, 0);
    siren.yaw = Math.PI;
    siren.root.rotation.order = 'YXZ';
    siren.root.rotation.x = 0;
    siren.glowOverride = 0.6;
    siren.forceLean = 0.15;
    siren.speedNow = 0;
    siren.state = 'hunt';

    // ---- convoy ----
    const vehicles = [];
    function addVehicle(mesh, x, stopZ, delay, speed) {
      mesh.position.set(x, 0, -260 - delay * speed);
      group.add(mesh);
      vehicles.push({ mesh, x, stopZ, delay, speed: speed || 18 });
      return mesh;
    }
    const police = [];
    [[-3, -24, 0], [3, -28, 0.6], [-3.5, -36, 1.2], [3.5, -40, 1.8]].forEach(([x, z, d]) => {
      const c = W.car(0, 0, 0, { police: true, lightsOn: true, noCollide: true, parent: group });
      police.push(c);
      addVehicle(c, x, z, d, 20);
    });
    // ---- heavy trucks: proper cab, chassis, six rimmed wheels ----
    const chromeM = W.mat({ color: 0xa8a8a8, roughness: 0.35, metalness: 0.8 });
    const glassM = W.M.glass, darkM = W.M.dark, steelM = W.mat({ color: 0x3a3c40, roughness: 0.5, metalness: 0.6 });
    function box(w, h, d, m, x, y, z, parent, rx, ry, rz) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, rz || 0); parent.add(o); return o;
    }
    function cyl(rt, rb, h, m, x, y, z, parent, rx, rz, seg) {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 14), m); o.position.set(x, y, z); o.rotation.set(rx || 0, 0, rz || 0); parent.add(o); return o;
    }
    function truck(color, label, bed) {
      const g = new THREE.Group();
      const paint = W.mat({ color, roughness: 0.55, metalness: 0.3 });
      box(2.3, 0.35, 8.2, steelM, 0, 0.75, -0.4, g);                                   // chassis rails
      // cab with windscreen, side windows, grille, bumper, mirrors
      box(2.6, 1.5, 2.2, paint, 0, 1.75, 3.0, g);
      box(2.5, 0.85, 1.9, paint, 0, 2.9, 2.85, g);
      box(2.2, 0.7, 0.04, glassM, 0, 2.95, 3.81, g, -0.08);
      [-1, 1].forEach(sd => { box(0.04, 0.6, 1.3, glassM, sd * 1.26, 2.95, 2.95, g); box(0.1, 0.35, 0.2, darkM, sd * 1.45, 2.8, 3.6, g); });
      box(1.8, 0.8, 0.06, darkM, 0, 1.55, 4.11, g);
      for (let i = 0; i < 5; i++) box(1.7, 0.04, 0.03, chromeM, 0, 1.25 + i * 0.15, 4.15, g);
      box(2.7, 0.3, 0.3, chromeM, 0, 0.85, 4.2, g);
      [-0.95, 0.95].forEach(x => box(0.38, 0.2, 0.05, new THREE.MeshBasicMaterial({ color: 0xfff2cc }), x, 1.3, 4.14, g));
      // six wheels with rims
      const tg = new THREE.CylinderGeometry(0.55, 0.55, 0.45, 16), rg = new THREE.CylinderGeometry(0.32, 0.32, 0.47, 10);
      [[-1.25, 3.0], [1.25, 3.0], [-1.25, -1.6], [1.25, -1.6], [-1.25, -3.0], [1.25, -3.0]].forEach(([x, z]) => {
        const w = new THREE.Mesh(tg, W.M.tire); w.rotation.z = Math.PI / 2; w.position.set(x, 0.55, z); g.add(w);
        const r = new THREE.Mesh(rg, chromeM); r.rotation.z = Math.PI / 2; r.position.set(x, 0.55, z); g.add(r);
      });
      if (bed === 'box') {
        box(2.6, 2.6, 5.4, paint, 0, 2.25, -1.6, g);
        box(2.62, 0.1, 5.42, steelM, 0, 3.55, -1.6, g);
      } else {
        box(2.5, 0.25, 5.4, steelM, 0, 1.05, -1.6, g);                                  // flatbed
      }
      if (label) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 64;
        const x = c.getContext('2d'); x.fillStyle = '#ddd'; x.font = 'bold 44px Arial'; x.textAlign = 'center'; x.fillText(label, 128, 48);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
        const y = bed === 'box' ? 2.6 : 1.75, z = bed === 'box' ? -1.6 : 3.0, hx = bed === 'box' ? 1.32 : 1.32;
        m.position.set(hx, y, z); m.rotation.y = Math.PI / 2; g.add(m);
        const m2 = m.clone(); m2.position.x = -hx; m2.rotation.y = -Math.PI / 2; g.add(m2);
      }
      const beacon = box(0.6, 0.18, 0.3, new THREE.MeshBasicMaterial({ color: 0xff8800 }), 0, 3.42, 2.85, g);
      g.userData.beacon = beacon;
      return g;
    }
    const swat1 = addVehicle(truck(0x1d2430, 'S.W.A.T.', 'box'), -2.5, -52, 2.6, 16);
    const swat2 = addVehicle(truck(0x1d2430, 'S.W.A.T.', 'box'), 2.5, -60, 3.2, 16);

    // ---- power winch trucks: winch drum, hydraulic ram and a lattice boom with a hook ----
    const cranes = [];
    const yellow = W.mat({ color: 0xd8b030, roughness: 0.55, metalness: 0.2 });
    [[-4, -18, 3.6], [4, -19, 4.4]].forEach(([x, z, d]) => {
      const t = truck(0xc9a227, 'RESTRAINT', 'flat');
      // winch drum wound with cable
      cyl(0.45, 0.45, 1.8, yellow, 0, 1.75, -3.4, t, 0, Math.PI / 2);
      cyl(0.4, 0.4, 1.5, darkM, 0, 1.75, -3.4, t, 0, Math.PI / 2, 20);
      [-1, 1].forEach(sd => box(0.12, 1.2, 1.1, yellow, sd * 1.0, 1.65, -3.4, t));
      // outriggers planted on the road
      [[-1, 0.6], [1, 0.6], [-1, -3.9], [1, -3.9]].forEach(([sd, oz]) => {
        box(1.0, 0.18, 0.25, yellow, sd * 1.7, 0.9, oz, t);
        box(0.2, 0.9, 0.2, steelM, sd * 2.15, 0.45, oz, t);
        box(0.5, 0.06, 0.5, steelM, sd * 2.15, 0.03, oz, t);
      });
      // turntable + boom (pivots at its base)
      cyl(0.9, 1.0, 0.35, steelM, 0, 1.35, -1.6, t);
      const boom = new THREE.Group(); boom.position.set(0, 2.0, -1.9); t.add(boom);
      const L = 11;
      [-0.32, 0.32].forEach(xo => { box(0.16, 0.16, L, yellow, xo, 0.3, L / 2, boom); box(0.16, 0.16, L, yellow, xo, -0.3, L / 2, boom); });
      for (let i = 0; i <= 11; i++) {                                                   // lattice
        const zz = i * L / 11;
        box(0.8, 0.06, 0.06, yellow, 0, 0.3, zz, boom); box(0.8, 0.06, 0.06, yellow, 0, -0.3, zz, boom);
        [-0.32, 0.32].forEach(xo => box(0.06, 0.06, 0.95, yellow, xo, 0, zz + 0.45, boom, 0.63));
      }
      cyl(0.35, 0.35, 0.8, steelM, 0, 0, L, boom, 0, Math.PI / 2);                      // head pulley
      const hookLine = cyl(0.03, 0.03, 1.6, darkM, 0, -0.8, L, boom);
      const hook = box(0.35, 0.45, 0.25, steelM, 0, -1.7, L, boom);
      // hydraulic ram from the bed to the boom
      const ram = cyl(0.14, 0.14, 4.2, chromeM, 0, -0.6, 2.2, boom, -1.2);
      const ramBody = cyl(0.2, 0.2, 2.2, yellow, 0, -1.4, 1.1, boom, -1.2);
      boom.rotation.x = -0.05;
      const tip = new THREE.Object3D(); tip.position.z = L; boom.add(tip);
      t.userData.boom = boom; t.userData.tip = tip; t.userData.hook = [hookLine, hook];
      void ram; void ramBody;
      cranes.push(addVehicle(t, x, z, d, 15));
    });
    void swat1; void swat2;

    // ---- police helicopter ----
    const heli = new THREE.Group();
    {
      const body = W.mat({ color: 0x14213a, roughness: 0.45, metalness: 0.35 });
      const white = W.mat({ color: 0xe0e0e0, roughness: 0.5 });
      const canopy = new THREE.MeshStandardMaterial({ color: 0x0b1c24, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.85 });
      const cabin = new THREE.Mesh(new THREE.SphereGeometry(1.25, 18, 14), body); cabin.scale.set(1.05, 1.0, 1.65); heli.add(cabin);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(1.22, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), canopy);
      nose.rotation.x = Math.PI / 2 - 0.25; nose.position.set(0, 0.15, 1.0); nose.scale.set(1.0, 1.0, 0.9); heli.add(nose);
      box(2.65, 0.25, 2.2, white, 0, -0.35, -0.2, heli);                                  // police stripe
      const boomG = new THREE.CylinderGeometry(0.18, 0.42, 5.2, 12); boomG.rotateX(Math.PI / 2);
      const tailBoom = new THREE.Mesh(boomG, body); tailBoom.position.set(0, 0.25, -4.3); heli.add(tailBoom);
      box(0.12, 1.5, 0.9, body, 0, 0.9, -6.6, heli, 0.3);                                 // vertical fin
      box(1.8, 0.08, 0.6, body, 0, 0.3, -6.1, heli);                                      // stabiliser
      const tailRotor = new THREE.Group(); tailRotor.position.set(0.2, 0.9, -6.75); heli.add(tailRotor);
      box(0.04, 1.4, 0.16, darkM, 0, 0, 0, tailRotor); box(0.04, 0.16, 1.4, darkM, 0, 0, 0, tailRotor);
      // skids
      [-1, 1].forEach(sd => {
        const sk = cyl(0.07, 0.07, 3.6, steelM, sd * 0.95, -1.55, 0, heli, Math.PI / 2);
        void sk;
        [0.9, -0.9].forEach(zz => cyl(0.05, 0.05, 0.75, steelM, sd * 0.85, -1.2, zz, heli, 0, sd * 0.25));
      });
      // main rotor: mast, hub, four blades
      cyl(0.12, 0.15, 0.6, steelM, 0, 1.45, -0.2, heli);
      const rotor = new THREE.Group(); rotor.position.set(0, 1.8, -0.2); heli.add(rotor);
      cyl(0.28, 0.28, 0.18, steelM, 0, 0, 0, rotor);
      for (let i = 0; i < 4; i++) { const bl = box(5.2, 0.05, 0.32, darkM, 2.6, 0, 0, new THREE.Group(), 0, 0, 0); bl.parent.rotation.y = i * Math.PI / 2; rotor.add(bl.parent); }
      heli.userData.rotor = rotor; heli.userData.tailRotor = tailRotor;
      // searchlight under the nose + nav lights
      cyl(0.22, 0.28, 0.4, steelM, 0, -1.05, 1.3, heli, Math.PI / 2 - 0.4);
      const navR = cyl(0.07, 0.07, 0.07, new THREE.MeshBasicMaterial({ color: 0xff2020 }), -1.3, 0, -0.2, heli);
      const navG = cyl(0.07, 0.07, 0.07, new THREE.MeshBasicMaterial({ color: 0x20ff40 }), 1.3, 0, -0.2, heli);
      heli.userData.nav = [navR, navG];
      const spot = new THREE.SpotLight(0xffffff, 8, 120, 0.22, 0.4, 1);
      spot.position.set(0, -1.1, 1.4);
      const tg = new THREE.Object3D(); group.add(tg);
      spot.target = tg; heli.add(spot); heli.userData.spotTarget = tg;
      heli.position.set(0, 60, -300);
      group.add(heli);
    }

    // restraint cables — thin cylinders stretched between two points
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    const cables = [];
    function addCable(fromObj, fromLocal, toFn, start, dur) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 5), cableMat);
      m.visible = false; group.add(m);
      cables.push({ m, fromObj, fromLocal, toFn, start, dur });
    }
    const tmpA = new V3(), tmpB = new V3(), up = new V3(0, 1, 0);
    function updateCables(t) {
      cables.forEach(c => {
        const k = clamp01((t - c.start) / c.dur);
        if (k <= 0) { c.m.visible = false; return; }
        c.m.visible = true;
        c.fromObj.localToWorld(tmpA.copy(c.fromLocal));
        c.toFn(tmpB);
        tmpB.lerpVectors(tmpA, tmpB, k);
        const len = tmpA.distanceTo(tmpB);
        c.m.position.copy(tmpA).add(tmpB).multiplyScalar(0.5);
        c.m.scale.set(1, len, 1);
        c.m.quaternion.setFromUnitVectors(up, tmpB.clone().sub(tmpA).normalize());
      });
    }
    const handL = v => siren.arms[0].hand.getWorldPosition(v);
    const handR = v => siren.arms[1].hand.getWorldPosition(v);
    const neck = v => siren.neck.getWorldPosition(v).add(new V3(0, 1.2, 0));
    const hip = v => siren.hip.getWorldPosition(v);
    const tip0 = cranes[0].userData.tip, tip1 = cranes[1].userData.tip;
    addCable(tip0, new V3(), handL, 14, 0.8);
    addCable(tip1, new V3(), handR, 14.6, 0.8);
    addCable(tip0, new V3(), neck, 16.5, 0.9);
    addCable(tip1, new V3(), neck, 17.0, 0.9);
    addCable(police[0], new V3(0, 1, 2), hip, 18, 0.6);
    addCable(police[1], new V3(0, 1, 2), hip, 18.3, 0.6);
    addCable(heli, new V3(0, -1, 0), neck, 20, 1.2);

    let sirens = [], heliSnd = null, fallStart = -1;
    ctx.cleanup.push(() => { sirens.forEach(s => s.stop()); sirens = []; if (heliSnd) heliSnd.stop(); heliSnd = null; });

    function segmentHitsBox(ax, ay, az, bx, by, bz, minX, maxX, minY, maxY, minZ, maxZ) {
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const clip = (p, q) => {
        if (Math.abs(p) < 1e-8) return q >= 0;
        const r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else       { if (r < t0) return false; if (r < t1) t1 = r; }
        return true;
      };
      return clip(-dx, ax - minX) && clip(dx, maxX - ax)
          && clip(-dy, ay - minY) && clip(dy, maxY - ay)
          && clip(-dz, az - minZ) && clip(dz, maxZ - az)
          && t0 <= t1;
    }
    function ensureClearCam(camPos, target) {
      const blds = W.buildings;
      if (!blds || !blds.length) return;
      const pad = 1.6;
      for (let pass = 0; pass < 3; pass++) {
        let adjusted = false;
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
          const x0 = b.minX - pad, x1 = b.maxX + pad;
          const z0 = b.minZ - pad, z1 = b.maxZ + pad;
          const top = (b.H || 8) + 2.0;
          const inside = camPos.x >= x0 && camPos.x <= x1 && camPos.z >= z0 && camPos.z <= z1 && camPos.y < top;
          if (inside) {
            // push horizontally onto the nearest open Main/Fourth street corridor if low, or lift above roofline
            const ox = Math.abs(camPos.x) < 9 ? (camPos.x < 0 ? x1 + 0.5 : x0 - 0.5) : camPos.x;
            const oz = Math.abs(camPos.z) < 9 ? (camPos.z < 0 ? z1 + 0.5 : z0 - 0.5) : camPos.z;
            if (Math.abs(ox) < 5.2 && Math.abs(camPos.x) >= 5.2) camPos.x = ox;
            else if (Math.abs(oz) < 5.2 && Math.abs(camPos.z) >= 5.2) camPos.z = oz;
            else camPos.y = Math.max(camPos.y, top);
            adjusted = true;
          } else if (segmentHitsBox(camPos.x, camPos.y, camPos.z, target.x, target.y, target.z,
            b.minX - 0.5, b.maxX + 0.5, -0.5, (b.H || 8) + 0.8, b.minZ - 0.5, b.maxZ + 0.5)) {
            camPos.y = Math.max(camPos.y + 1.5, top);
            adjusted = true;
          }
        }
        if (!adjusted) break;
      }
    }

    const look = new V3();
    const tl = new Timeline(43, [
      { at: 0.1, fn: () => { ui.fadeIn(2.5); ui.caption('6:02 AM', 'Thirty minutes after the photos were sent'); A.playMusic('chase', 2); } },
      { at: 0.5, fn: () => { sirens.push(A.policeSirens({ x: 0, y: 1, z: -200 })); sirens[0].set(0.6); heliSnd = A.helicopter({ x: 0, y: 60, z: -300 }); heliSnd.set(0.5); } },
      { at: 1.5, fn: () => A.say('radio', 'All units, proceed to Main and Fourth. Heavy equipment is cleared to engage.') },
      { at: 5, fn: () => ui.caption('') },
      { at: 7, fn: () => { A.siren(siren.voice, 'blare', 1.6); siren.forceLean = 0.35; siren.armRaise = -0.6; } },
      { at: 8.5, fn: () => A.say('radio', 'Target in sight. My god... it\'s real. It\'s actually real.') },
      { at: 13.5, fn: () => A.say('radio', 'Fire the restraints! Fire, fire, fire!') },
      { at: 14, fn: () => A.chains() },
      { at: 14.6, fn: () => A.chains() },
      { at: 16.5, fn: () => { A.chains(); A.siren(siren.voice, 'blare', 1.8); } },
      { at: 18, fn: () => A.chains() },
      { at: 20, fn: () => { A.chains(); A.say('radio', 'Pull it down! All winches, full power!'); } },
      { at: 22.5, fn: () => { fallStart = tl.t; A.siren(siren.voice, 'die', 1.4); } },
      { at: 25.6, fn: () => { A.boom(1.2); ctx.shake(1.2); siren.glowOverride = 0; } },
      { at: 27, fn: () => { A.playMusic('ending', 3); ui.caption('SUSPECT IN CUSTODY', 'Hollow Creek, 6:12 AM'); } },
      { at: 28, fn: () => A.say('radio', 'Suspect is down and restrained. Hollow Creek is secure. Good work, everyone.') },
      { at: 33, fn: () => A.say('player', 'It\'s over. Hollow Creek can finally be quiet... for the right reasons.') },
      { at: 40.5, fn: () => ui.fadeOut(2.5) },
    ], (t, dt) => {
      // drive vehicles in
      vehicles.forEach(v => {
        if (t < v.delay) return;
        const z = v.mesh.position.z;
        if (z < v.stopZ) {
          const remaining = v.stopZ - z;
          v.mesh.position.z = Math.min(v.stopZ, z + Math.min(v.speed, remaining * 1.2 + 2) * dt);
        }
        v.mesh.position.x = v.x;
      });
      // flashing lights
      const on = Math.floor(t * 6) % 2 === 0;
      police.forEach((c, i) => {
        const r = c.userData.red, b = c.userData.blue;
        if (r) { r.material.color.set((on ^ (i % 2)) ? 0xff2020 : 0x300000); b.material.color.set((on ^ (i % 2)) ? 0x000030 : 0x2050ff); }
      });
      cranes.concat([swat1, swat2]).forEach(v => { if (v.userData.beacon) v.userData.beacon.material.color.set(Math.sin(t * 8) > 0 ? 0xff8800 : 0x331a00); });
      // crane booms rise toward the target
      cranes.forEach(c => { c.userData.boom.rotation.x = -lerp(0.05, 0.55, ease(clamp01((t - 9) / 4))); });
      // helicopter circles
      const ha = t * 0.25;
      const hr = lerp(140, 30, ease(clamp01(t / 14)));
      heli.position.set(Math.sin(ha) * hr, lerp(60, 34, clamp01(t / 14)), -Math.cos(ha) * hr - (t < 14 ? 0 : 0));
      heli.lookAt(0, heli.position.y, 0);
      heli.userData.rotor.rotation.y += dt * 30;
      heli.userData.tailRotor.rotation.x += dt * 45;
      heli.userData.nav.forEach((n, i) => { n.visible = Math.sin(t * 6 + i * Math.PI) > 0; });
      heli.userData.spotTarget.position.copy(siren.pos).setY(6);
      if (heliSnd) heliSnd.move(heli.position);
      if (sirens[0]) sirens[0].move(police[0].position);

      // struggle
      if (t > 14 && fallStart < 0) {
        siren.speedNow = 2.5 + Math.sin(t * 3) * 2;
        siren.yaw = Math.PI + Math.sin(t * 1.7) * 0.25;
        siren.forceLean = 0.25 + Math.sin(t * 2.3) * 0.2;
        siren.armRaise = -0.8 + Math.sin(t * 2.9) * 0.4;
      }
      // fall forward
      if (fallStart >= 0) {
        const k = clamp01((t - fallStart) / 3.1);
        siren.root.rotation.x = Math.pow(k, 2.2) * (Math.PI / 2 - 0.06);
        siren.speedNow = 0;
        siren.armRaise = lerp(-0.8, -2.2, k);
        siren.forceLean = 0.1;
      }
      siren.update(dt, null, t);
      updateCables(t);

      // ---- cameras (kept strictly along open street corridors / above roofs) ----
      if (t < 7) {               // high wide shot of the convoy
        camera.position.set(lerp(-30, -16, t / 7), lerp(42, 30, t / 7), lerp(-118, -86, t / 7));
        look.set(0, 2, lerp(-140, -36, t / 7));
      } else if (t < 13.5) {     // low hero angle down open Main St corridor, police lights flanking
        const k = (t - 7) / 6.5;
        camera.position.set(lerp(-1.1, 0.7, k), lerp(1.6, 2.2, k), lerp(-14.5, -10.5, k));
        look.set(0, lerp(7.5, 13.0, k), 0);
      } else if (t < 22.5) {     // restraint cables firing from open West cross-street (z in [-4, 4])
        const k = (t - 13.5) / 9;
        camera.position.set(lerp(-17, -25, k), lerp(4.0, 5.8, k), lerp(-3.2, 3.6, k));
        look.set(0, 7.8, -5.5);
      } else if (t < 27) {       // the fall: unobstructed shot from open East cross-street (z in [-3, 4])
        const k = clamp01((t - 22.5) / 4.5);
        camera.position.set(lerp(17, 22, k), lerp(4.2, 5.6, k), lerp(-2.5, 3.5, k));
        look.set(0, lerp(9.5, 1.4, clamp01((t - 22.5) / 3.2)), -6.0);
      } else {                   // aftermath: rise quickly above roofs before sweeping over -Z
        const k = clamp01((t - 27) / 13);
        camera.position.set(lerp(22, 15, k), lerp(5.6, 29, Math.pow(k, 0.72)), lerp(3.5, -34, Math.pow(k, 1.85)));
        look.set(0, 1.2, -7.5);
      }
      ensureClearCam(camera.position, look);
      ctx.applyShake(look);
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }, () => { ctx.onDone && ctx.onDone(); });
    return tl;
  }

  // ==========================================================
  //  SECRET ENDING — Signal Terminated (Tower Overcharge & Total Destruction)
  // ==========================================================
  function secretEnding(ctx) {
    const { world: W, camera, siren, scene, ui } = ctx;
    const A = LO.audio;
    const group = new THREE.Group();
    W.root.add(group);
    const savedVis = [];
    const savedHornParents = [];
    const detachedHorns = [];
    let engine = null, policeSiren = null;

    // Save pooled lights, FOV & atmosphere so cleanup restores gameplay verbatim (ZERO new GPU lights)
    const rf = W.remoteFlashLight || null;
    const rb = W.remoteBurstLight || null;
    const savedRf = rf ? {
      color: rf.color.clone(), intensity: rf.intensity, distance: rf.distance,
      angle: rf.angle, penumbra: rf.penumbra, pos: rf.position.clone(),
      tgt: rf.target ? rf.target.position.clone() : null,
    } : null;
    const savedRb = rb ? {
      color: rb.color.clone(), intensity: rb.intensity, distance: rb.distance, pos: rb.position.clone(),
    } : null;
    const savedHemi = W.hemi ? {
      color: W.hemi.color.clone(), ground: W.hemi.groundColor.clone(), intensity: W.hemi.intensity,
    } : null;
    const savedMoon = W.moonLight ? {
      color: W.moonLight.color.clone(), intensity: W.moonLight.intensity, pos: W.moonLight.position.clone(),
    } : null;
    const origFogColor = scene.fog ? scene.fog.color.clone() : null;
    const origFogDens = scene.fog ? scene.fog.density : 0.015;
    const origFov = camera.fov;
    const origSkyMap = W.skyMat ? W.skyMat.map : null;
    const origStarsVis = W.stars ? W.stars.visible : true;
    const origMoonVis = W.moon ? W.moon.visible : true;
    const origHaloVis = W.moonHalo ? W.moonHalo.visible : true;
    const origParkedVis = ctx.parkedCar ? ctx.parkedCar.visible : true;
    const ct = W.cellTower || null;
    const origZipRootVis = (ct && ct.zipRoot) ? ct.zipRoot.visible : true;

    const disposeList = [];
    const trackTex = t => { if (t) disposeList.push(() => t.dispose && t.dispose()); return t; };
    const trackRes = r => { if (r) disposeList.push(() => r.dispose && r.dispose()); return r; };
    const setSkyMap = tex => {
      if (!W.skyMat || W.skyMat.map === tex) return;
      const hadMap = !!W.skyMat.map;
      W.skyMat.map = tex;
      // Only trigger shader recompile when map presence changes (null <-> texture)
      if (hadMap !== !!tex) W.skyMat.needsUpdate = true;
    };

    const origBlackout = W.powerBlackout || 'normal';
    const killTownLights = () => {
      if (W.setStreetlightBlackout) W.setStreetlightBlackout('dead');
      if (W.streetLampPool) {
        for (let i = 0; i < W.streetLampPool.length; i++) {
          W.streetLampPool[i].intensity = 0;
          W.streetLampPool[i]._lamp = null;
        }
      }
      if (W.interiorPool) {
        for (let i = 0; i < W.interiorPool.length; i++) {
          const slot = W.interiorPool[i];
          if (slot && slot.light) slot.light.intensity = 0;
        }
      }
      if (W.generatorLight) W.generatorLight.intensity = 0;
      if (W.flickers) {
        for (let i = 0; i < W.flickers.length; i++) {
          const f = W.flickers[i];
          if (f.glow) f.glow.visible = false;
          if (f.light) f.light.intensity = 0;
        }
      }
    };

    ctx.skipWorldCull = true;
    ctx.skipWorldLamps = true;

    ctx.cleanup.push(() => {
      if (engine) { engine.stop(); engine = null; }
      if (policeSiren) { policeSiren.stop(); policeSiren = null; }
      if (camera.fov !== origFov) {
        camera.fov = origFov;
        camera.updateProjectionMatrix();
      }
      if (rf && savedRf) {
        rf.color.copy(savedRf.color);
        rf.intensity = savedRf.intensity;
        rf.distance = savedRf.distance;
        rf.angle = savedRf.angle;
        rf.penumbra = savedRf.penumbra;
        rf.position.copy(savedRf.pos);
        if (savedRf.tgt && rf.target) {
          rf.target.position.copy(savedRf.tgt);
          rf.target.updateMatrixWorld();
        }
      }
      if (rb && savedRb) {
        rb.color.copy(savedRb.color);
        rb.intensity = savedRb.intensity;
        rb.distance = savedRb.distance;
        rb.position.copy(savedRb.pos);
      }
      if (W.hemi && savedHemi) {
        W.hemi.color.copy(savedHemi.color);
        W.hemi.groundColor.copy(savedHemi.ground);
        W.hemi.intensity = savedHemi.intensity;
      }
      if (W.moonLight && savedMoon) {
        W.moonLight.color.copy(savedMoon.color);
        W.moonLight.intensity = savedMoon.intensity;
        W.moonLight.position.copy(savedMoon.pos);
      }
      for (let i = 0; i < savedHornParents.length; i++) {
        const h = savedHornParents[i];
        if (h.horn && h.parent) {
          h.parent.add(h.horn);
          h.horn.position.copy(h.pos);
          h.horn.rotation.copy(h.rot);
        }
      }
      for (let i = 0; i < savedVis.length; i++) {
        savedVis[i].obj.visible = savedVis[i].vis;
      }
      if (ct && ct.setDestroyed) ct.setDestroyed(false);
      if (ct && ct.zipRoot) ct.zipRoot.visible = origZipRootVis;
      if (ctx.parkedCar) ctx.parkedCar.visible = origParkedVis;
      if (siren && siren.root) siren.root.visible = true;
      if (origFogColor && scene.fog) {
        scene.fog.color.copy(origFogColor);
        scene.fog.density = origFogDens;
      }
      setSkyMap(origSkyMap);
      if (W.stars) W.stars.visible = origStarsVis;
      if (W.moon) W.moon.visible = origMoonVis;
      if (W.moonHalo) W.moonHalo.visible = origHaloVis;
      if (W.setStreetlightBlackout) W.setStreetlightBlackout(origBlackout);
      for (let i = 0; i < disposeList.length; i++) { try { disposeList[i](); } catch (_) {} }
      W.root.remove(group);
    });

    // Kill all streetlamp, interior bulb, and generator lights so zero lamp spots bleed onto the asphalt
    killTownLights();
    // Hide gameplay parked car so there is never an overlapping duplicate sedan
    if (ctx.parkedCar) ctx.parkedCar.visible = false;
    // Hide gameplay zipline so only the cutscene zipline is visible
    if (ct && ct.zipRoot) ct.zipRoot.visible = false;
    // Hide ambient floating dust/rain particles right from the start of the cutscene
    if (W.dust && W.dust.pts) { savedVis.push({ obj: W.dust.pts, vis: W.dust.pts.visible }); W.dust.pts.visible = false; }
    if (W.rain && W.rain.lines) { savedVis.push({ obj: W.rain.lines, vis: W.rain.lines.visible }); W.rain.lines.visible = false; }
    // Ensure white evacuation car is hidden — player uses their OWN car
    if (W.setEvacCarActive) W.setEvacCarActive(false);

    // Pre-build clear blue-hour twilight sky + clean smoky dawn sky
    const twilightTex = trackTex((() => {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#1c2b45'); gr.addColorStop(0.50, '#2e4568'); gr.addColorStop(0.82, '#4a6484'); gr.addColorStop(1, '#6f7e91');
      g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    })());
    const dawnTex = trackTex((() => {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#2c3645'); gr.addColorStop(0.52, '#695f5b'); gr.addColorStop(0.82, '#b88f72'); gr.addColorStop(1, '#e0b898');
      g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    })());

    // Crisp clear blue-hour lighting & fog disabled across Hollow Creek
    const applyTwilight = () => {
      setSkyMap(twilightTex);
      if (W.stars) W.stars.visible = true;
      if (W.moon) W.moon.visible = true;
      if (W.moonHalo) W.moonHalo.visible = true;
      if (scene.fog) {
        scene.fog.color.set(0x2e415e);
        scene.fog.density = 0.00008;
      }
      if (W.hemi) { W.hemi.color.set(0xb2c9eb); W.hemi.groundColor.set(0x4a433d); W.hemi.intensity = 1.55; }
      if (W.moonLight) { W.moonLight.color.set(0xe4f0ff); W.moonLight.intensity = 1.75; W.moonLight.position.set(95, 135, -85); }
    };
    applyTwilight();

    // Coordinates: detect active cell tower ('wgate' 25%, 'east' 25%, 'ngate' 50%)
    // and follow its exact open-street route to the player's car at (-3, 0, -105) with ZERO building clipping!
    const towerPos = (ct && ct.pos) ? ct.pos.clone() : new V3(126, 0, -26);
    const towerDeckY = (ct && typeof ct.deckY === 'number') ? ct.deckY : 14.0;
    const conPos = (ct && ct.consolePos) ? ct.consolePos.clone() : new V3(towerPos.x, towerDeckY + 1.0, towerPos.z + 1.25);
    const zip = ct && ct.zipline ? ct.zipline : null;
    const siteId = (ct && ct.siteId) || (towerPos.x < -60 ? 'wgate' : towerPos.x > 60 ? 'east' : 'ngate');
    const carStop = W.playerCarPos ? W.playerCarPos.clone() : new V3(-3, 0, -(W.HALF || 110) + 5);
    const zipStart = zip && zip.anchorStart ? zip.anchorStart.clone() : new V3(towerPos.x + (siteId === 'wgate' ? 2.4 : siteId === 'east' ? -2.4 : 0), towerDeckY + 2.18, towerPos.z);

    // Real reserved street landing pad for each tower (mirrors world.js TOWER_SITES zipEndX / zipEndZ)
    const defaultLand = siteId === 'wgate'
      ? new V3(-66.0, 2.35, -52.0)
      : siteId === 'east'
        ? new V3(104.0, 2.35, -78.0)
        : new V3(2.2, 2.35, 54.0);
    const zipLandEnd = zip && zip.anchorEnd ? zip.anchorEnd.clone() : defaultLand;

    // Exact street-centerline waypoints (STREETS = [-104, -52, 0, 52, 104], each 12m wide)
    const carEntry = new V3(carStop.x, 0, carStop.z + 1.8);
    const rawSprintPts = siteId === 'wgate'
      ? [
          new V3(zipLandEnd.x, 0, zipLandEnd.z), // (-66, -52) on cross street between 1st & 2nd Ave
          new V3(-52.0, 0, -52.0),               // turn north onto 2ND AVE
          new V3(-52.0, 0, -104.0),              // top perimeter street (HWY ENTRANCE row)
          new V3(0.0, 0, -104.0),                // MAIN ST intersection
          carEntry,                              // straight into player's sedan
        ]
      : siteId === 'east'
        ? [
            new V3(zipLandEnd.x, 0, zipLandEnd.z), // (104, -78) directly on 5TH AVE
            new V3(104.0, 0, -104.0),              // north up 5TH AVE to top perimeter street
            new V3(0.0, 0, -104.0),                // west along top perimeter street to MAIN ST
            carEntry,                              // straight into player's sedan
          ]
        : [
            new V3(zipLandEnd.x, 0, zipLandEnd.z), // (2.2, 54) directly on MAIN ST
            new V3(0.0, 0, 48.0),                  // align onto MAIN ST centerline
            new V3(0.0, 0, -52.0),                 // straight down the middle of MAIN ST
            carEntry,                              // straight into player's sedan
          ];

    // Smoothly fillet 90-degree intersection corners (radius 3.2m inside 12m-wide open streets)
    const pathPts = [];
    for (let i = 0; i < rawSprintPts.length; i++) {
      const p = rawSprintPts[i];
      if (i === 0 || i === rawSprintPts.length - 1) {
        pathPts.push(p.clone());
        continue;
      }
      const prev = rawSprintPts[i - 1];
      const next = rawSprintPts[i + 1];
      const d1x = p.x - prev.x, d1z = p.z - prev.z;
      const d2x = next.x - p.x, d2z = next.z - p.z;
      const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
      const r = Math.min(3.2, l1 * 0.3, l2 * 0.3);
      if (r < 0.2 || l1 < 0.01 || l2 < 0.01) { pathPts.push(p.clone()); continue; }
      const p0x = p.x - (d1x / l1) * r, p0z = p.z - (d1z / l1) * r;
      const p2x = p.x + (d2x / l2) * r, p2z = p.z + (d2z / l2) * r;
      const segs = 5;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs, iu = 1 - u;
        pathPts.push(new V3(
          iu * iu * p0x + 2 * iu * u * p.x + u * u * p2x,
          0,
          iu * iu * p0z + 2 * iu * u * p.z + u * u * p2z
        ));
      }
    }
    const pathCum = [0];
    for (let i = 1; i < pathPts.length; i++) {
      pathCum.push(pathCum[i - 1] + Math.hypot(pathPts[i].x - pathPts[i - 1].x, pathPts[i].z - pathPts[i - 1].z));
    }
    const pathTotalLen = pathCum[pathCum.length - 1] || 1;
    const sampleSprintPath = (u, out) => {
      const target = clamp01(u) * pathTotalLen;
      let i = 1;
      while (i < pathCum.length - 1 && pathCum[i] < target) i++;
      const a = pathPts[i - 1], b = pathPts[i];
      const segLen = Math.max(1e-5, pathCum[i] - pathCum[i - 1]);
      const k = clamp01((target - pathCum[i - 1]) / segLen);
      out.set(lerp(a.x, b.x, k), 0, lerp(a.z, b.z, k));
      return out;
    };

    // Pre-allocated math helpers so the render loop allocates ZERO garbage
    const _rfTgt = new V3();
    const _tmpMat = new THREE.Matrix4();
    const _tmpPos = new V3();
    const _tmpEuler = new THREE.Euler();
    const _tmpQuat = new THREE.Quaternion();
    const _tmpScale = new V3();
    const _tmpColor = new THREE.Color();
    const _sprintPos = new V3();
    const _sprintFwd = new V3();
    const _sprintBack = new V3();

    // Cutscene zipline cable + landing stanchion + trolley using the active tower's clear street landing pad
    const cutZipGroup = new THREE.Group();
    const steelMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x5c646c }));
    const cableMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xd8e4f0 }));
    const amberMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xffb840 }));
    const trolleyMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xd4a428 }));
    const stanBaseMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x6b6f75 }));
    const trBarMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xc2c8cf }));

    const zDx = zipLandEnd.x - zipStart.x;
    const zDy = zipLandEnd.y - zipStart.y;
    const zDz = zipLandEnd.z - zipStart.z;
    const zLen = Math.hypot(zDx, zDy, zDz) || 1;
    const zYaw = Math.atan2(-zDx, -zDz);
    const cableGeo = trackRes(new THREE.CylinderGeometry(0.032, 0.032, zLen, 6));
    const cableMesh = new THREE.Mesh(cableGeo, cableMat);
    cableMesh.position.set(
      (zipStart.x + zipLandEnd.x) * 0.5,
      (zipStart.y + zipLandEnd.y) * 0.5,
      (zipStart.z + zipLandEnd.z) * 0.5
    );
    cableMesh.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(zDx / zLen, zDy / zLen, zDz / zLen));
    cutZipGroup.add(cableMesh);

    const stanBase = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.9, 0.24, 0.9)), stanBaseMat);
    stanBase.position.set(zipLandEnd.x, 0.12, zipLandEnd.z);
    const stanPost = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 2.48, 0.24)), steelMat);
    stanPost.position.set(zipLandEnd.x, 1.24, zipLandEnd.z);
    const stanLamp = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 0.16, 0.24)), amberMat);
    stanLamp.position.set(zipLandEnd.x, 2.54, zipLandEnd.z);
    cutZipGroup.add(stanBase, stanPost, stanLamp);

    // Moving pulley trolley + hanging crossbar (visible just above first-person eye line on zipline!)
    const cutTrolley = new THREE.Group();
    const trBlock = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 0.18, 0.38)), trolleyMat);
    const trStem = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 6)), steelMat);
    trStem.position.y = -0.22;
    const trBar = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 6)), trBarMat);
    trBar.rotation.z = Math.PI / 2;
    trBar.position.y = -0.40;
    cutTrolley.add(trBlock, trStem, trBar);
    cutTrolley.rotation.y = zYaw;
    cutTrolley.position.copy(zipStart);
    cutZipGroup.add(cutTrolley);
    group.add(cutZipGroup);

    // Spawn player's own dark blue sedan parked straight down Main Street at carStop
    const carPaint = (W.M && W.M.playerCarPaint) || (W.M ? (W.M.playerCarPaint = W.mat({ color: 0x264463, roughness: 0.36, metalness: 0.42 })) : null);
    const playerCar = W.car(carStop.x, carStop.z, Math.PI, { headlightsOn: false, noCollide: true, paint: carPaint, parent: group });
    const beamMat = (W.M && W.M.cutBeam) || (W.M ? (W.M.cutBeam = new THREE.MeshBasicMaterial({
      color: 0xfff0d0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })) : null);
    const beamGeo = W._cutBeamGeo || (W._cutBeamGeo = (() => {
      const g = new THREE.ConeGeometry(4.2, 26, 16, 1, true);
      g.rotateX(-Math.PI * 0.5);
      g.translate(0, 0, 13);
      return g;
    })());
    const beamCones = [];
    if (beamMat) {
      [-0.65, 0.65].forEach(x => {
        const cone = new THREE.Mesh(beamGeo, beamMat);
        cone.position.set(x, 0.72, 2.25);
        cone.rotation.x = 0.05;
        cone.visible = false;
        playerCar.add(cone);
        beamCones.push(cone);
      });
    }
    const setPlayerHeadlights = on => {
      for (let i = 0; i < beamCones.length; i++) beamCones[i].visible = !!on;
    };

    // Siren Head begins at the VERY BACK (north end) of Main Street (z = 108)
    // and actively runs straight down Main Street after the player, reaching EXACT CENTER (0, 0, 0) at t = 13.5s!
    const shStartZ = Math.min((W.HALF || 110) - 2, 108);
    siren.scripted = true;
    siren.root.visible = true;
    siren.pos.set(0, 0, shStartZ);
    siren.yaw = Math.PI; // facing south (-Z) straight down Main Street
    siren.root.rotation.order = 'YXZ';
    siren.root.rotation.x = 0;
    siren.glowOverride = 1.0;
    siren.forceLean = 0.34;
    siren.armRaise = -0.35;
    siren.speedNow = 8.0;
    siren.state = 'hunt';
    function sirenTargetZ(t) {
      if (t <= 0) return shStartZ;
      if (t >= 13.5) return 0;
      const u = clamp01(t / 13.5);
      // Starts lumbering out of the north end, accelerates into a relentless sprint to hit (0,0,0) right at detonation
      return lerp(shStartZ, 0, Math.pow(u, 1.18));
    }

    // Cell tower detonation VFX — FrontSide + low segment counts + InstancedMesh debris (eliminates fill-rate & draw-call spikes)
    const blastRingMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0x8be2ff, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const blastRing = new THREE.Mesh(trackRes(new THREE.RingGeometry(0.8, 4.2, 32)), blastRingMat);
    blastRing.rotation.x = -Math.PI / 2;
    blastRing.position.set(towerPos.x, 1.0, towerPos.z);
    blastRing.castShadow = false; blastRing.receiveShadow = false;
    blastRing.frustumCulled = false;
    blastRing.visible = false;
    group.add(blastRing);

    const blastDomeMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0x9ef0ff, transparent: true, opacity: 0, side: THREE.FrontSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const blastDome = new THREE.Mesh(trackRes(new THREE.SphereGeometry(1, 18, 10)), blastDomeMat);
    blastDome.position.set(towerPos.x, Math.max(4, towerDeckY * 0.55), towerPos.z);
    blastDome.castShadow = false; blastDome.receiveShadow = false;
    blastDome.frustumCulled = false;
    blastDome.visible = false;
    group.add(blastDome);

    const fireCoreMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const fireCore = new THREE.Mesh(trackRes(new THREE.SphereGeometry(1, 14, 10)), fireCoreMat);
    fireCore.position.set(towerPos.x, towerDeckY * 0.65, towerPos.z);
    fireCore.castShadow = false; fireCore.receiveShadow = false;
    fireCore.frustumCulled = false;
    fireCore.visible = false;
    group.add(fireCore);

    const fireShellMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0xff7b24, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const fireShell = new THREE.Mesh(trackRes(new THREE.SphereGeometry(1, 16, 12)), fireShellMat);
    fireShell.position.set(towerPos.x, towerDeckY * 0.58, towerPos.z);
    fireShell.castShadow = false; fireShell.receiveShadow = false;
    fireShell.frustumCulled = false;
    fireShell.visible = false;
    group.add(fireShell);

    // 28 tumbling debris chunks batched into 2 InstancedMeshes (1 solid metal/rust, 1 glowing ember) instead of 28 draw calls
    const debrisGroup = new THREE.Group();
    debrisGroup.visible = false;
    const debrisGeo = trackRes(new THREE.BoxGeometry(1, 1, 1));
    const debrisSolidMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xffffff }));
    const debrisEmberMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xff9d42, emissive: 0x8a3a08 }));
    const solidDebris = [];
    const emberDebris = [];
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + Math.sin(i * 5.7) * 0.35;
      const spd = 16 + (i % 6) * 6.5;
      const entry = {
        x: towerPos.x, y: 3 + (i % 14) * 1.15, z: towerPos.z,
        vx: Math.cos(ang) * spd,
        vy: 14 + (i % 5) * 6.2,
        vz: Math.sin(ang) * spd,
        ax: 0, ay: 0, az: 0,
        rx: (Math.random() - 0.5) * 10,
        ry: (Math.random() - 0.5) * 10,
        rz: (Math.random() - 0.5) * 10,
        sx: 0.7 + (i % 4) * 0.55,
        sy: 0.5 + (i % 3) * 0.85,
        sz: 0.7 + ((i + 1) % 4) * 0.45,
        hex: (i % 3 === 1) ? 0x9e3424 : 0x3b3d42,
      };
      if (i % 3 === 2) emberDebris.push(entry);
      else solidDebris.push(entry);
    }
    const debrisSolidInst = new THREE.InstancedMesh(debrisGeo, debrisSolidMat, Math.max(1, solidDebris.length));
    const debrisEmberInst = new THREE.InstancedMesh(debrisGeo, debrisEmberMat, Math.max(1, emberDebris.length));
    debrisSolidInst.frustumCulled = false;
    debrisEmberInst.frustumCulled = false;
    debrisSolidInst.castShadow = false; debrisSolidInst.receiveShadow = false;
    debrisEmberInst.castShadow = false; debrisEmberInst.receiveShadow = false;
    debrisSolidInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    debrisEmberInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const writeDebrisInst = (inst, arr, useColor) => {
      for (let i = 0; i < arr.length; i++) {
        const d = arr[i];
        _tmpPos.set(d.x, d.y, d.z);
        _tmpEuler.set(d.ax, d.ay, d.az);
        _tmpQuat.setFromEuler(_tmpEuler);
        _tmpScale.set(d.sx, d.sy, d.sz);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        inst.setMatrixAt(i, _tmpMat);
        if (useColor) { _tmpColor.setHex(d.hex); inst.setColorAt(i, _tmpColor); }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (useColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
    };
    writeDebrisInst(debrisSolidInst, solidDebris, true);
    writeDebrisInst(debrisEmberInst, emberDebris, false);
    debrisGroup.add(debrisSolidInst, debrisEmberInst);
    group.add(debrisGroup);

    // Clean scorched aftermath overlay — 1 static InstancedMesh for 42 rubble pieces (NO square confetti/ash points!)
    const wasteland = new THREE.Group();
    wasteland.visible = false;
    // Translucent dark soot layer right above asphalt/sidewalk level so streets still read as charred ruins
    const scorchMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x1a1512, transparent: true, opacity: 0.42, depthWrite: false }));
    const scorchDisc = new THREE.Mesh(trackRes(new THREE.CircleGeometry((W.HALF || 110) * 1.25, 36)), scorchMat);
    scorchDisc.rotation.x = -Math.PI / 2;
    scorchDisc.position.set(0, 0.145, 0);
    scorchDisc.castShadow = false; scorchDisc.receiveShadow = false;
    wasteland.add(scorchDisc);
    // Dark blast crater where the cell tower detonated
    const craterMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x0d0b09, transparent: true, opacity: 0.94, depthWrite: false }));
    const craterDisc = new THREE.Mesh(trackRes(new THREE.CircleGeometry(18, 24)), craterMat);
    craterDisc.rotation.x = -Math.PI / 2;
    craterDisc.position.set(towerPos.x, 0.16, towerPos.z);
    craterDisc.castShadow = false; craterDisc.receiveShadow = false;
    wasteland.add(craterDisc);
    const rubbleMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x3b3530 }));
    const rubbleCount = 42;
    const rubbleInst = new THREE.InstancedMesh(debrisGeo, rubbleMat, rubbleCount);
    rubbleInst.castShadow = false; rubbleInst.receiveShadow = false;
    for (let i = 0; i < rubbleCount; i++) {
      const ang = (i / rubbleCount) * Math.PI * 2 + Math.sin(i * 7.3) * 0.3;
      const rad = 10 + ((i * 19.7) % ((W.HALF || 110) * 0.85));
      const sx = 1.0 + (i % 5) * 0.6;
      const sy = 0.20 + (i % 3) * 0.16;
      const sz = 0.9 + ((i + 2) % 4) * 0.5;
      _tmpPos.set(Math.cos(ang) * rad, 0.14 + sy * 0.4, Math.sin(ang) * rad);
      _tmpEuler.set(Math.sin(i) * 0.12, ang, Math.cos(i) * 0.12);
      _tmpQuat.setFromEuler(_tmpEuler);
      _tmpScale.set(sx, sy, sz);
      _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
      rubbleInst.setMatrixAt(i, _tmpMat);
    }
    rubbleInst.instanceMatrix.needsUpdate = true;
    rubbleInst.frustumCulled = false;
    wasteland.add(rubbleInst);
    group.add(wasteland);

    // Police cruisers (arrival scene — NO helicopter, NO SWAT, NO tower, NO particles)
    const policeCars = [];
    const policeStops = [[-3.2, -24, 0], [3.2, -28, 0.7], [-3.8, -36, 1.4], [3.8, -40, 2.0]];
    policeStops.forEach(([x, stopZ, delay]) => {
      const c = W.car(x, -210 - delay * 22, 0, { police: true, lightsOn: true, noCollide: true, parent: group });
      c.visible = false;
      policeCars.push({ mesh: c, x, stopZ, delay, speed: 20 });
    });

    // Pre-scan ALL structures, sprites (lamp/bulb/pickup glows), points, AND top-level scene extras (hazards, moths, fastone, dust, rain)
    const levelTargets = [];
    const sceneHideTargets = [];
    const tmpBox = new THREE.Box3();
    {
      const lim = (W.HALF || 110) + 28;
      W.root.updateMatrixWorld(true);
      W.root.children.forEach(ch => {
        if (!ch || ch === group || ch === siren.root || ch === W.sky || ch === W.stars || ch === W.moon || ch === W.moonHalo) return;
        if (ch === W.ground) return;
        if (ct && (ch === ct.root || ch === ct.zipRoot)) return;
        ch.traverse(obj => {
          if (!obj || !obj.visible || obj === group || obj === siren.root) return;
          if (obj.userData && obj.userData.alwaysShowOnTitle) return;
          if (obj.isSprite || obj.isPoints) {
            obj.getWorldPosition(_tmpPos);
            if (Math.abs(_tmpPos.x) <= lim && Math.abs(_tmpPos.z) <= lim) {
              levelTargets.push(obj);
            }
            return;
          }
          if (!obj.isMesh && !obj.isInstancedMesh && !obj.isLineSegments) return;
          if (obj.geometry && !obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          if (obj.geometry && obj.geometry.boundingBox) {
            tmpBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
            const h = tmpBox.max.y - tmpBox.min.y;
            const cx = (tmpBox.min.x + tmpBox.max.x) * 0.5;
            const cz = (tmpBox.min.z + tmpBox.max.z) * 0.5;
            // Keep only the flat asphalt/sidewalk roadbed; hide buildings, poles, debris, fences, puddles & props
            const isFlatRoad = tmpBox.max.y < 0.145 && h < 0.16 && (tmpBox.max.x - tmpBox.min.x > 6 || tmpBox.max.z - tmpBox.min.z > 6);
            if (!isFlatRoad && Math.abs(cx) <= lim && Math.abs(cz) <= lim) {
              levelTargets.push(obj);
            }
          }
        });
      });

      // Also catch direct scene children outside W.root (hazards puddles/sparks/steam, moths, fastone, dust, rain, etc.)
      const keepScene = new Set([W.root, W.sky, W.stars, W.moon, W.moonHalo, W.hemi, W.moonLight, siren.root]);
      if (W.moonLight && W.moonLight.target) keepScene.add(W.moonLight.target);
      if (W.dust && W.dust.pts) keepScene.add(W.dust.pts);
      if (W.rain && W.rain.lines) keepScene.add(W.rain.lines);
      scene.children.forEach(ch => {
        if (!ch || keepScene.has(ch) || ch.isLight) return;
        if (ch === group) return;
        sceneHideTargets.push(ch);
      });
    }

    let towerVaporized = false;
    function destroyCellTower() {
      if (towerVaporized) return;
      towerVaporized = true;
      if (ct && ct.setDestroyed) ct.setDestroyed(true);
      cutZipGroup.visible = false;
    }

    let townLeveled = false;
    function levelHollowCreek() {
      destroyCellTower();
      if (townLeveled) return;
      townLeveled = true;
      for (let i = 0; i < levelTargets.length; i++) {
        const obj = levelTargets[i];
        if (obj && obj.visible) {
          savedVis.push({ obj, vis: true });
          obj.visible = false;
        }
      }
      for (let i = 0; i < sceneHideTargets.length; i++) {
        const obj = sceneHideTargets[i];
        if (obj && obj.visible) {
          savedVis.push({ obj, vis: true });
          obj.visible = false;
        }
      }
      if (W.dust && W.dust.pts) W.dust.pts.visible = false;
      if (W.rain && W.rain.lines) W.rain.lines.visible = false;
      killTownLights();
      wasteland.visible = true;
    }

    // Physically blow Siren Head's twin siren horns clean off his head
    let hornsDetached = false;
    function blowOffSirenHorns() {
      if (hornsDetached || !siren || !siren.horns || !siren.horns.length) return;
      hornsDetached = true;
      const wp = new V3(), wq = new THREE.Quaternion();
      siren.horns.forEach((h, idx) => {
        if (!h || !h.parent) return;
        savedHornParents.push({ horn: h, parent: h.parent, pos: h.position.clone(), rot: h.rotation.clone() });
        h.getWorldPosition(wp);
        h.getWorldQuaternion(wq);
        group.add(h);
        h.position.copy(wp);
        h.quaternion.copy(wq);
        const side = idx === 0 ? -1 : 1;
        detachedHorns.push({
          obj: h,
          vx: side * (16 + Math.random() * 8),
          vy: 14 + Math.random() * 6,
          vz: -10 + side * 6,
          rx: (Math.random() - 0.5) * 14,
          ry: side * 12,
          rz: (Math.random() - 0.5) * 14,
        });
      });
      siren.glowOverride = 0;
    }

    // Switch lighting/sky to bright clean smoky dawn (ZERO weird particles, ZERO fog wall, ZERO tower)
    function applyAftermathDawn() {
      setSkyMap(dawnTex);
      if (W.stars) W.stars.visible = false;
      if (W.moon) W.moon.visible = false;
      if (W.moonHalo) W.moonHalo.visible = false;
      if (scene.fog) {
        scene.fog.color.set(0x7c7068);
        scene.fog.density = 0.0014;
      }
      if (W.hemi) { W.hemi.color.set(0xd9ccc4); W.hemi.groundColor.set(0x403832); W.hemi.intensity = 1.65; }
      if (W.moonLight) { W.moonLight.color.set(0xffdfc0); W.moonLight.intensity = 1.75; W.moonLight.position.set(120, 75, -140); }
    }

    let blastT = -1;
    let arrivalStarted = false;
    const reducedFx = !!(LO.settings && LO.settings.reducedFlashShake);
    const look = new V3();
    const deckStandX = conPos.x + (towerPos.x - conPos.x) * 1.65;
    const deckStandZ = conPos.z + (towerPos.z - conPos.z) * 1.65;
    const setFov = f => {
      if (Math.abs(camera.fov - f) > 0.08) {
        camera.fov = f;
        camera.updateProjectionMatrix();
      }
    };

    // Real GPU shader + VBO + texture pre-warming called while #loading-screen covers the canvas
    ctx.warmup = (stage, renderer, sc, cam) => {
      if (!renderer || !sc || !cam) return;
      if (stage === 'blast') {
        // Ensure full perimeter treeline is uploaded once upfront so camera speed never triggers pine uploads mid-blast
        if (W.updatePineCulling) W.updatePineCulling(null, true);
        blastRing.visible = true; blastRing.scale.set(22, 22, 1); blastRingMat.opacity = 0.05;
        blastDome.visible = true; blastDome.scale.set(22, 16, 22); blastDomeMat.opacity = 0.05;
        fireCore.visible = true; fireCore.scale.setScalar(12); fireCoreMat.opacity = 0.05;
        fireShell.visible = true; fireShell.scale.setScalar(16); fireShellMat.opacity = 0.05;
        debrisGroup.visible = true;
        wasteland.visible = true;
        setPlayerHeadlights(true);
        policeCars.forEach(p => { p.mesh.visible = true; p.mesh.position.set(p.x, 0, p.stopZ); });
        // Temporarily disable frustum culling on wasteland/police so every shader & VBO uploads regardless of angle
        const savedCull = [];
        const forceNoCull = root => root.traverse(o => {
          if (o && (o.isMesh || o.isInstancedMesh)) { savedCull.push({ o, fc: o.frustumCulled }); o.frustumCulled = false; }
        });
        forceNoCull(group);
        if (siren && siren.root) forceNoCull(siren.root);
        applyTwilight();
        cam.position.set(carStop.x, 12, carStop.z - 22);
        cam.lookAt(lerp(0, towerPos.x, 0.3), 5, lerp(0, towerPos.z, 0.3));
        cam.updateMatrixWorld();
        if (rb) { rb.color.setHex(0x9cf4ff); rb.intensity = 22; rb.distance = 175; rb.position.set(towerPos.x, towerDeckY + 4, towerPos.z); }
        if (rf) { rf.color.setHex(0xbef5ff); rf.intensity = 6.0; rf.distance = 150; rf.position.copy(cam.position); rf.target.position.set(0, 5.5, 0); rf.target.updateMatrixWorld(); }
        renderer.compile(sc, cam);
        renderer.render(sc, cam);
        for (let i = 0; i < savedCull.length; i++) savedCull[i].o.frustumCulled = savedCull[i].fc;
      } else if (stage === 'aftermath') {
        // Upload dawn sky texture + warm police arrival lighting pass
        applyAftermathDawn();
        policeCars.forEach(p => { p.mesh.visible = true; p.mesh.position.set(p.x, 0, p.stopZ); });
        wasteland.visible = true;
        cam.position.set(-18, 8, -72);
        cam.lookAt(0, 1.0, 0);
        cam.updateMatrixWorld();
        renderer.render(sc, cam);
        // Restore pristine starting state (t = 0 on tower deck) before revealing cutscene
        blastRing.visible = false; blastRing.scale.set(1, 1, 1); blastRingMat.opacity = 0;
        blastDome.visible = false; blastDome.scale.set(1, 1, 1); blastDomeMat.opacity = 0;
        fireCore.visible = false; fireCore.scale.set(1, 1, 1); fireCoreMat.opacity = 0;
        fireShell.visible = false; fireShell.scale.set(1, 1, 1); fireShellMat.opacity = 0;
        debrisGroup.visible = false;
        wasteland.visible = false;
        setPlayerHeadlights(false);
        policeCars.forEach(p => { p.mesh.visible = false; p.mesh.position.set(p.x, 0, -210 - p.delay * 22); });
        applyTwilight();
        if (rb) { rb.color.setHex(0x88e6ff); rb.intensity = 12; rb.distance = 28; rb.position.set(conPos.x, towerDeckY + 2.4, conPos.z); }
        if (rf) { rf.color.setHex(0xfff4e0); rf.intensity = 5.0; rf.distance = 32; rf.position.set(deckStandX, towerDeckY + 1.68, deckStandZ); rf.target.position.copy(conPos); rf.target.updateMatrixWorld(); }
        cam.position.set(deckStandX, towerDeckY + 1.68, deckStandZ);
        cam.lookAt(conPos);
        cam.updateMatrixWorld();
        renderer.render(sc, cam);
      }
    };

    const tl = new Timeline(43, [
      { at: 0.05, fn: () => {
        ui.fadeIn(0.6);
        ui.caption('RADIO OVERRIDE ACTIVE', 'Cell Tower Overcharge — 100%');
        A.playOverrideBurst && A.playOverrideBurst();
        ctx.shake(0.5);
      } },
      { at: 0.35, fn: () => A.say('player', 'I\'m overloading the transmitter. Sorry, Hollow Creek—I\'m ending this now.') },
      { at: 2.0, fn: () => { ui.caption(''); A.staticBurst && A.staticBurst(null, 0.5, 0.25); } },
      { at: 4.8, fn: () => {
        A.say('player', 'Come on, come on! Start!');
      } },
      { at: 9.1, fn: () => {
        setPlayerHeadlights(true);
        engine = A.engine ? A.engine() : null;
        if (engine) engine.set(0.58, 1.2);
      } },
      { at: 13.5, fn: () => {
        blastT = 0;
        blastRing.visible = true;
        blastDome.visible = true;
        fireCore.visible = true;
        fireShell.visible = true;
        debrisGroup.visible = true;
        A.playTowerEmSurge && A.playTowerEmSurge(towerPos);
        A.boom && A.boom(2.0);
        A.siren && A.siren(siren.voice, 'die', 1.8);
        ctx.shake(reducedFx ? 0.9 : 2.3);
        blowOffSirenHorns();
      } },
      { at: 13.95, fn: () => { destroyCellTower(); } },
      { at: 14.35, fn: () => { levelHollowCreek(); } },
      { at: 16.5, fn: () => A.say('player', '...It\'s gone. All of it. Nothing\'s left.') },
      { at: 21.0, fn: () => ui.fadeOut(1.6) },
      { at: 23.0, fn: () => {
        arrivalStarted = true;
        setFov(origFov);
        playerCar.visible = false;
        setPlayerHeadlights(false);
        if (engine) { engine.stop(); engine = null; }
        blastRing.visible = false;
        blastDome.visible = false;
        fireCore.visible = false;
        fireShell.visible = false;
        debrisGroup.visible = false;
        siren.root.visible = false;
        if (rb) rb.intensity = 0;
        if (rf) rf.intensity = 0;
        // Rest both severed horns FLUSH on the asphalt (rx=-0.223 matches horn taper angle so both ends touch y=0.145)
        detachedHorns.forEach((dh, i) => {
          dh.vy = 0; dh.vx = 0; dh.vz = 0; dh.rx = 0; dh.ry = 0; dh.rz = 0;
          dh.obj.position.set(i === 0 ? -3.4 : 3.8, 0.71, i === 0 ? -2.2 : 1.8);
          dh.obj.rotation.set(-0.223, i === 0 ? 1.15 : -2.15, 0);
        });
        policeCars.forEach(p => { p.mesh.visible = true; });
        applyAftermathDawn();
        levelHollowCreek();
        policeSiren = A.policeSirens ? A.policeSirens({ x: 0, y: 1, z: -180 }) : null;
        if (policeSiren) policeSiren.set(0.45);
        A.playMusic('ending', 2.8);
        ui.fadeIn(2.0);
        ui.caption('6:12 AM — HOLLOW CREEK', 'Thirty minutes after the broadcast');
      } },
      { at: 26.0, fn: () => A.say('radio', 'All units, arriving at Main and Fourth. Stand by for visual...') },
      { at: 29.8, fn: () => ui.caption('') },
      { at: 31.2, fn: () => A.say('radio', 'Huh? What the hell? There\'s nothing left. Everything has already been destroyed.') },
      { at: 36.8, fn: () => A.say('radio', 'Command, cancel heavy equipment. Hollow Creek is... it\'s gone.') },
      { at: 40.3, fn: () => ui.fadeOut(2.4) },
    ], (t, dt) => {
      // Keep dust & rain suppressed every frame during cutscene
      if (W.dust && W.dust.pts && W.dust.pts.visible) W.dust.pts.visible = false;
      if (W.rain && W.rain.lines && W.rain.lines.visible) W.rain.lines.visible = false;

      // Animate cell tower fireball, EM dome, shockwave ring & instanced debris
      if (blastT >= 0 && !arrivalStarted) {
        blastT += dt;
        const r = 1 + Math.min(260, blastT * 92);
        blastRing.scale.set(r, r, 1);
        blastRingMat.opacity = Math.max(0, 0.92 * (1 - blastT / 3.4)) * (reducedFx ? 0.45 : 1.0);
        const dr = 2 + Math.min(130, blastT * 58);
        blastDome.scale.set(dr, dr * 0.72, dr);
        blastDomeMat.opacity = Math.max(0, 0.68 * (1 - blastT / 2.4)) * (reducedFx ? 0.35 : 1.0);

        const fc = 2 + Math.min(54, blastT * 38);
        fireCore.scale.setScalar(fc);
        fireCoreMat.opacity = Math.max(0, 1.0 - blastT / 1.15) * (reducedFx ? 0.55 : 1.0);
        const fs = 3 + Math.min(72, blastT * 32);
        fireShell.scale.set(fs, fs * 0.92, fs);
        fireShellMat.opacity = Math.max(0, 0.90 * (1 - blastT / 2.8)) * (reducedFx ? 0.5 : 1.0);
        fireShell.position.y = towerDeckY * 0.55 + blastT * 5.2;

        const stepDebris = (inst, arr) => {
          for (let i = 0; i < arr.length; i++) {
            const d = arr[i];
            d.vy -= 22 * dt;
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            if (d.y < 0.4) {
              d.y = 0.4;
              d.vy *= -0.32; d.vx *= 0.65; d.vz *= 0.65;
              d.rx *= 0.5; d.ry *= 0.5; d.rz *= 0.5;
            }
            d.ax += d.rx * dt;
            d.ay += d.ry * dt;
            d.az += d.rz * dt;
            _tmpPos.set(d.x, d.y, d.z);
            _tmpEuler.set(d.ax, d.ay, d.az);
            _tmpQuat.setFromEuler(_tmpEuler);
            _tmpScale.set(d.sx, d.sy, d.sz);
            _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
            inst.setMatrixAt(i, _tmpMat);
          }
          inst.instanceMatrix.needsUpdate = true;
        };
        stepDebris(debrisSolidInst, solidDebris);
        stepDebris(debrisEmberInst, emberDebris);

        if (scene.fog && blastT < 1.8) {
          const fl = Math.max(0, 1 - blastT / 1.8) * (reducedFx ? 0.3 : 0.78);
          scene.fog.color.setRGB(lerp(0.18, 0.95, fl), lerp(0.25, 0.72, fl), lerp(0.36, 0.58, fl));
        }
        // Siren Head collapses at exact center (0, 0, 0) as his horns fly off!
        const fallK = clamp01(blastT / 2.6);
        siren.root.rotation.x = Math.pow(fallK, 2.0) * (Math.PI / 2 - 0.05);
        siren.armRaise = lerp(-0.35, -2.1, fallK);
        siren.speedNow = 0;
      }

      // Detached horn projectile physics (lands solidly on ground)
      if (hornsDetached && !arrivalStarted) {
        for (let i = 0; i < detachedHorns.length; i++) {
          const d = detachedHorns[i];
          d.vy -= 18 * dt;
          d.obj.position.x += d.vx * dt;
          d.obj.position.y += d.vy * dt;
          d.obj.position.z += d.vz * dt;
          if (d.obj.position.y < 0.71) {
            d.obj.position.y = 0.71;
            d.vy *= -0.25; d.vx *= 0.6; d.vz *= 0.6;
            d.rx *= 0.4; d.ry *= 0.4; d.rz *= 0.4;
          }
          d.obj.rotation.x += d.rx * dt;
          d.obj.rotation.y += d.ry * dt;
          d.obj.rotation.z += d.rz * dt;
        }
      }

      if (!arrivalStarted) {
        // Drive Siren Head relentlessly down Main Street from north end (z=108) -> exact center (0, 0, 0) at t=13.5s
        if (blastT < 0) {
          const prevZ = siren.pos.z;
          const nextZ = sirenTargetZ(t);
          siren.pos.set(0, 0, nextZ);
          siren.yaw = Math.PI;
          siren.speedNow = dt > 1e-4 ? Math.max(5.5, Math.min(18, Math.abs(prevZ - nextZ) / dt)) : 8.5;
          siren.forceLean = 0.34;
          siren.armRaise = -0.35;
          siren.state = 'hunt';
        }
        siren.update(dt, null, t);

        const driveK = t < 9.2 ? 0 : Math.pow((t - 9.2), 1.45) * 14.5;
        const cz = carStop.z - driveK;
        playerCar.position.set(carStop.x, 0, cz);
        playerCar.rotation.y = Math.PI;
        if (engine) engine.set(t < 9.2 ? 0.4 : 0.78, t < 9.2 ? 0.75 : 1.5);

        if (t < 1.8) {
          // 1) FIRST PERSON on top of the cell tower beside sparking console, then glancing toward the zipline
          setFov(origFov);
          const turn = smooth(clamp01((t - 1.1) / 0.7));
          camera.position.set(deckStandX, towerDeckY + 1.68, deckStandZ);
          look.set(
            lerp(conPos.x, zipStart.x, turn),
            lerp(towerDeckY + 1.0, zipStart.y - 0.8, turn),
            lerp(conPos.z, zipStart.z, turn)
          );
          if (rb) {
            rb.color.setHex(0x88e6ff);
            rb.intensity = 12 + Math.sin(t * 22) * 3;
            rb.distance = 28;
            rb.position.set(conPos.x, towerDeckY + 2.4, conPos.z);
          }
          if (rf) {
            rf.color.setHex(0xfff4e0);
            rf.intensity = 5.0;
            rf.distance = 32;
            rf.position.copy(camera.position);
            rf.target.position.copy(look);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 4.7) {
          // 2) FIRST PERSON riding the active tower's real reserved zipline straight onto open street — trolley overhead!
          setFov(origFov + 5);
          const u = clamp01((t - 1.8) / 2.9);
          const eu = ease(u);
          cutTrolley.position.lerpVectors(zipStart, zipLandEnd, eu);
          camera.position.set(cutTrolley.position.x, cutTrolley.position.y - 0.62, cutTrolley.position.z);
          // Look ahead down the taut zipline toward the landing pad, then smoothly pan toward the first avenue turn
          const panK = smooth(clamp01((u - 0.62) / 0.38));
          const firstTurn = rawSprintPts[1] || carEntry;
          look.set(
            lerp(zipLandEnd.x, firstTurn.x, panK),
            lerp(zipLandEnd.y - 0.25, 1.65, panK),
            lerp(zipLandEnd.z, firstTurn.z, panK)
          );
          if (rb) {
            rb.color.setHex(0xcbe8ff);
            rb.intensity = 8.0;
            rb.distance = 24;
            rb.position.set(cutTrolley.position.x, cutTrolley.position.y + 0.8, cutTrolley.position.z);
          }
          if (rf) {
            rf.color.setHex(0xfff4df);
            rf.intensity = 5.5;
            rf.distance = 42;
            rf.position.copy(camera.position);
            rf.target.position.copy(look);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 9.2) {
          // 3) FIRST PERSON sprint strictly along open Hollow Creek streets for THIS tower ('wgate' / 'east' / 'ngate')
          setFov(origFov + 9);
          const u = clamp01((t - 4.7) / 4.5);
          const eu = lerp(u, u * u * (3 - 2 * u), 0.28);
          sampleSprintPath(eu, _sprintPos);
          sampleSprintPath(Math.min(1, eu + 0.085), _sprintFwd);
          sampleSprintPath(Math.max(0, eu - 0.14), _sprintBack);
          const hx = _sprintPos.x;
          const hz = _sprintPos.z;
          const stride = t * 16.5;
          const bob = Math.abs(Math.sin(stride)) * 0.14;
          const sway = Math.sin(stride * 0.5) * 0.06;
          camera.position.set(hx + sway, 1.68 + bob, hz);

          // Brief glance back (t=6.55..8.05s):
          //   - ngate: straight back down MAIN ST at Siren Head charging after you
          //   - wgate/east: back down the open avenue corridor toward the glowing overcharging tower (zero wall clipping!)
          let backK = 0;
          if (t >= 6.55 && t < 8.05) {
            if (t < 6.85) backK = smooth((t - 6.55) / 0.30);
            else if (t < 7.72) backK = 1;
            else backK = 1 - smooth((t - 7.72) / 0.33);
          }
          const fwdLookX = eu > 0.90 ? carStop.x : _sprintFwd.x;
          const fwdLookY = 1.28;
          const fwdLookZ = eu > 0.90 ? (carStop.z - 6) : _sprintFwd.z;
          const backLookX = siteId === 'ngate' ? siren.pos.x : _sprintBack.x;
          const backLookY = siteId === 'ngate' ? 7.2 : 4.2;
          const backLookZ = siteId === 'ngate' ? siren.pos.z : _sprintBack.z;
          look.set(
            lerp(fwdLookX, backLookX, backK),
            lerp(fwdLookY, backLookY, backK),
            lerp(fwdLookZ, backLookZ, backK)
          );
          if (rb) {
            rb.color.setHex(backK > 0.35 ? 0xffd2c0 : 0xffead0);
            rb.intensity = backK > 0.35 ? 16 : 6.0;
            rb.distance = backK > 0.35 ? 85 : 22;
            if (backK > 0.35 && siteId === 'ngate') rb.position.set(siren.pos.x, 8.5, siren.pos.z - 6);
            else rb.position.set(hx, 2.5, hz);
          }
          if (rf) {
            rf.color.setHex(0xfff1d6);
            rf.intensity = 6.5;
            rf.distance = backK > 0.35 ? 95 : 46;
            rf.position.copy(camera.position);
            rf.target.position.copy(look);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 13.5) {
          // 4) FIRST PERSON inside your dark blue sedan peeling out down Main Street,
          //    then turning around to look straight back up Main Street at Siren Head rushing into (0, 0, 0) & the overcharging tower!
          setFov(origFov + 4);
          const turnBack = smooth(clamp01((t - 10.1) / 0.75));
          const seatY = lerp(1.32, 1.55, turnBack);
          camera.position.set(carStop.x, seatY, cz + lerp(-0.2, 1.8, turnBack));
          // Look forward down road at first, then turn back toward center (0, 0, 0) & the glowing cell tower
          const backX = lerp(siren.pos.x, towerPos.x, 0.28);
          const backY = lerp(6.8, towerDeckY * 0.65, 0.35);
          const backZ = lerp(siren.pos.z, towerPos.z, 0.28);
          look.set(
            lerp(carStop.x, backX, turnBack),
            lerp(0.95, backY, turnBack),
            lerp(cz - 30, backZ, turnBack)
          );
          if (rb) {
            rb.color.setHex(0x66e4ff);
            rb.intensity = 18 + Math.sin(t * 28) * 6;
            rb.distance = 110;
            rb.position.set(towerPos.x, towerDeckY + 2.5, towerPos.z);
          }
          if (rf) {
            rf.color.setHex(turnBack > 0.4 ? 0xd2f4ff : 0xfff0d0);
            rf.intensity = 7.0;
            rf.distance = turnBack > 0.4 ? 140 : 48;
            rf.position.set(carStop.x, 1.6, cz + (turnBack > 0.4 ? 2.4 : -2.3));
            if (turnBack > 0.4) _rfTgt.set(siren.pos.x, 6.5, siren.pos.z);
            else _rfTgt.set(carStop.x, 0.1, cz - 30);
            rf.target.position.copy(_rfTgt);
            rf.target.updateMatrixWorld();
          }
        } else {
          // 5) FIRST PERSON looking back from your escaping car as you clear the south edge —
          //    sees the cell tower DETONATE and blow Siren Head's sirens off at exact center (0, 0, 0)!
          setFov(origFov + 3);
          const u = clamp01((t - 13.5) / 7.5);
          // Slight climb as the car clears the gate so you have an unobstructed view over the flat crater & fireball
          camera.position.set(carStop.x, lerp(2.2, 16.5, ease(u)), cz + 2.2);
          look.set(
            lerp(0, towerPos.x, 0.36),
            lerp(6.8, 3.8, u),
            lerp(0, towerPos.z, 0.36)
          );
          if (rb && blastT >= 0) {
            const flash = Math.max(0, 1 - blastT / 3.8);
            rb.color.setHex(blastT < 0.7 ? 0x9cf4ff : 0xffa64a);
            rb.intensity = 45 * flash * (reducedFx ? 0.45 : 1.0);
            rb.distance = 175;
            rb.position.set(towerPos.x, towerDeckY + 4, towerPos.z);
          }
          if (rf) {
            rf.color.setHex(blastT < 0.8 ? 0xbef5ff : 0xffd19e);
            rf.intensity = 9.0;
            rf.distance = 180;
            rf.angle = 0.85;
            rf.position.set(camera.position.x, camera.position.y + 4, camera.position.z);
            rf.target.position.set(0, 5.5, 0);
            rf.target.updateMatrixWorld();
          }
        }
      } else {
        // 6) Police arrive at bright smoky dawn to NOTHING LEFT (zero tower, zero particles, zero sprites)
        const pt = t - 23.0;
        policeCars.forEach(p => {
          if (pt < p.delay) return;
          if (p.mesh.position.z < p.stopZ) {
            const rem = p.stopZ - p.mesh.position.z;
            p.mesh.position.z = Math.min(p.stopZ, p.mesh.position.z + Math.min(p.speed, rem * 1.2 + 2) * dt);
          }
          p.mesh.position.x = p.x;
        });
        const on = Math.floor(t * 6) % 2 === 0;
        policeCars.forEach((p, i) => {
          const r = p.mesh.userData.red, b = p.mesh.userData.blue;
          if (r) { r.material.color.set((on ^ (i % 2)) ? 0xff2020 : 0x300000); b.material.color.set((on ^ (i % 2)) ? 0x000030 : 0x2050ff); }
        });
        if (policeSiren) policeSiren.move(policeCars[0].mesh.position);
        if (pt < 7.0) {
          const k = clamp01(pt / 7.0);
          camera.position.set(lerp(-18, -8, k), lerp(8, 3.2, k), lerp(-72, -32, k));
          look.set(0, 1.0, 0);
        } else {
          const k = clamp01((pt - 7.0) / 11.0);
          camera.position.set(lerp(-8, 30, k), lerp(3.2, 26, ease(k)), lerp(-32, 18, k));
          look.set(0, 0.8, -4);
        }
      }
      ctx.applyShake(look);
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }, () => { ctx.onDone && ctx.onDone(); });
    return tl;
  }

  // ==========================================================
  //  TRUE ENDING — Signal Stabilized (Controlled Blasts & Town Saved)
  // ==========================================================
  function signalStabilizedEnding(ctx) {
    const { world: W, camera, siren, scene, ui } = ctx;
    const A = LO.audio;
    const group = new THREE.Group();
    W.root.add(group);
    const savedVis = [];
    const savedHornParents = [];
    const detachedHorns = [];
    let engine = null, policeSiren = null;

    const rf = W.remoteFlashLight || null;
    const rb = W.remoteBurstLight || null;
    const savedRf = rf ? {
      color: rf.color.clone(), intensity: rf.intensity, distance: rf.distance,
      angle: rf.angle, penumbra: rf.penumbra, pos: rf.position.clone(),
      tgt: rf.target ? rf.target.position.clone() : null,
    } : null;
    const savedRb = rb ? {
      color: rb.color.clone(), intensity: rb.intensity, distance: rb.distance, pos: rb.position.clone(),
    } : null;
    const savedHemi = W.hemi ? {
      color: W.hemi.color.clone(), ground: W.hemi.groundColor.clone(), intensity: W.hemi.intensity,
    } : null;
    const savedMoon = W.moonLight ? {
      color: W.moonLight.color.clone(), intensity: W.moonLight.intensity, pos: W.moonLight.position.clone(),
    } : null;
    const origFogColor = scene.fog ? scene.fog.color.clone() : null;
    const origFogDens = scene.fog ? scene.fog.density : 0.015;
    const origFov = camera.fov;
    const origSkyMap = W.skyMat ? W.skyMat.map : null;
    const origStarsVis = W.stars ? W.stars.visible : true;
    const origMoonVis = W.moon ? W.moon.visible : true;
    const origHaloVis = W.moonHalo ? W.moonHalo.visible : true;
    const origParkedVis = ctx.parkedCar ? ctx.parkedCar.visible : true;
    const ct = W.cellTower || null;
    const origZipRootVis = (ct && ct.zipRoot) ? ct.zipRoot.visible : true;
    const origBlackout = W.powerBlackout || 'normal';

    const disposeList = [];
    const trackTex = t => { if (t) disposeList.push(() => t.dispose && t.dispose()); return t; };
    const trackRes = r => { if (r) disposeList.push(() => r.dispose && r.dispose()); return r; };
    const setSkyMap = tex => {
      if (!W.skyMat || W.skyMat.map === tex) return;
      const hadMap = !!W.skyMat.map;
      W.skyMat.map = tex;
      if (hadMap !== !!tex) W.skyMat.needsUpdate = true;
    };

    const killTownLights = () => {
      if (W.setStreetlightBlackout) W.setStreetlightBlackout('dead');
      if (W.streetLampPool) {
        for (let i = 0; i < W.streetLampPool.length; i++) {
          W.streetLampPool[i].intensity = 0;
          W.streetLampPool[i]._lamp = null;
        }
      }
      if (W.interiorPool) {
        for (let i = 0; i < W.interiorPool.length; i++) {
          const slot = W.interiorPool[i];
          if (slot && slot.light) slot.light.intensity = 0;
        }
      }
      if (W.generatorLight) W.generatorLight.intensity = 0;
      if (W.flickers) {
        for (let i = 0; i < W.flickers.length; i++) {
          const f = W.flickers[i];
          if (f.glow) f.glow.visible = false;
          if (f.light) f.light.intensity = 0;
        }
      }
    };

    ctx.skipWorldCull = true;
    ctx.skipWorldLamps = true;

    ctx.cleanup.push(() => {
      if (engine) { engine.stop(); engine = null; }
      if (policeSiren) { policeSiren.stop(); policeSiren = null; }
      if (camera.fov !== origFov) {
        camera.fov = origFov;
        camera.updateProjectionMatrix();
      }
      if (rf && savedRf) {
        rf.color.copy(savedRf.color);
        rf.intensity = savedRf.intensity;
        rf.distance = savedRf.distance;
        rf.angle = savedRf.angle;
        rf.penumbra = savedRf.penumbra;
        rf.position.copy(savedRf.pos);
        if (savedRf.tgt && rf.target) {
          rf.target.position.copy(savedRf.tgt);
          rf.target.updateMatrixWorld();
        }
      }
      if (rb && savedRb) {
        rb.color.copy(savedRb.color);
        rb.intensity = savedRb.intensity;
        rb.distance = savedRb.distance;
        rb.position.copy(savedRb.pos);
      }
      if (W.hemi && savedHemi) {
        W.hemi.color.copy(savedHemi.color);
        W.hemi.groundColor.copy(savedHemi.ground);
        W.hemi.intensity = savedHemi.intensity;
      }
      if (W.moonLight && savedMoon) {
        W.moonLight.color.copy(savedMoon.color);
        W.moonLight.intensity = savedMoon.intensity;
        W.moonLight.position.copy(savedMoon.pos);
      }
      for (let i = 0; i < savedHornParents.length; i++) {
        const h = savedHornParents[i];
        if (h.horn && h.parent) {
          h.parent.add(h.horn);
          h.horn.position.copy(h.pos);
          h.horn.rotation.copy(h.rot);
        }
      }
      for (let i = 0; i < savedVis.length; i++) {
        savedVis[i].obj.visible = savedVis[i].vis;
      }
      if (ct && ct.zipRoot) ct.zipRoot.visible = origZipRootVis;
      if (ctx.parkedCar) ctx.parkedCar.visible = origParkedVis;
      if (siren && siren.root) { siren.root.visible = true; siren.root.scale.set(1, 1, 1); siren.root.rotation.set(0, 0, 0); }
      if (origFogColor && scene.fog) {
        scene.fog.color.copy(origFogColor);
        scene.fog.density = origFogDens;
      }
      setSkyMap(origSkyMap);
      if (W.stars) W.stars.visible = origStarsVis;
      if (W.moon) W.moon.visible = origMoonVis;
      if (W.moonHalo) W.moonHalo.visible = origHaloVis;
      if (W.setStreetlightBlackout) W.setStreetlightBlackout(origBlackout);
      for (let i = 0; i < disposeList.length; i++) { try { disposeList[i](); } catch (_) {} }
      W.root.remove(group);
    });

    killTownLights();
    if (ctx.parkedCar) ctx.parkedCar.visible = false;
    if (ct && ct.zipRoot) ct.zipRoot.visible = false;
    if (W.dust && W.dust.pts) { savedVis.push({ obj: W.dust.pts, vis: W.dust.pts.visible }); W.dust.pts.visible = false; }
    if (W.rain && W.rain.lines) { savedVis.push({ obj: W.rain.lines, vis: W.rain.lines.visible }); W.rain.lines.visible = false; }
    if (W.setEvacCarActive) W.setEvacCarActive(false);

    // Hide live gameplay entity instances (except Siren Head) so we stage clean cutscene targets while keeping hazards untouched
    ['moths', 'sneaky', 'fastone', 'entitiesV285'].forEach(key => {
      const e = ctx[key];
      if (e && e.root) {
        savedVis.push({ obj: e.root, vis: e.root.visible });
        e.root.visible = false;
      }
    });

    // Clear twilight sky + glorious golden-blue morning sunrise sky
    const twilightTex = trackTex((() => {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#182b47'); gr.addColorStop(0.52, '#284a70'); gr.addColorStop(0.84, '#467494'); gr.addColorStop(1, '#7098ad');
      g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    })());
    const sunriseTex = trackTex((() => {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#2f7cd4');
      gr.addColorStop(0.42, '#69b0eb');
      gr.addColorStop(0.74, '#b8ddf2');
      gr.addColorStop(0.90, '#ffe3a8');
      gr.addColorStop(1, '#ffc478');
      g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    })());

    const applyTwilight = () => {
      setSkyMap(twilightTex);
      if (W.stars) W.stars.visible = true;
      if (W.moon) W.moon.visible = true;
      if (W.moonHalo) W.moonHalo.visible = true;
      if (scene.fog) {
        scene.fog.color.set(0x2d4460);
        scene.fog.density = 0.00008;
      }
      if (W.hemi) { W.hemi.color.set(0xb8dcf5); W.hemi.groundColor.set(0x4b443e); W.hemi.intensity = 1.55; }
      if (W.moonLight) { W.moonLight.color.set(0xe4f5ff); W.moonLight.intensity = 1.85; W.moonLight.position.set(95, 135, -85); }
    };
    const applyGoldenMorning = () => {
      setSkyMap(sunriseTex);
      if (W.stars) W.stars.visible = false;
      if (W.moon) W.moon.visible = false;
      if (W.moonHalo) W.moonHalo.visible = false;
      if (scene.fog) {
        scene.fog.color.set(0xdde8f2);
        scene.fog.density = 0.00095;
      }
      if (W.hemi) { W.hemi.color.set(0xfff4de); W.hemi.groundColor.set(0x7c8a6b); W.hemi.intensity = 1.85; }
      if (W.moonLight) { W.moonLight.color.set(0xffe9be); W.moonLight.intensity = 2.05; W.moonLight.position.set(140, 115, -135); }
    };
    applyTwilight();

    // Active tower coordinates & open-street filleted escape route (exact match to secretEnding — ZERO clipping!)
    const towerPos = (ct && ct.pos) ? ct.pos.clone() : new V3(126, 0, -26);
    const towerDeckY = (ct && typeof ct.deckY === 'number') ? ct.deckY : 14.0;
    const towerApex = new V3(towerPos.x, towerDeckY + 5.6, towerPos.z);
    const conPos = (ct && ct.consolePos) ? ct.consolePos.clone() : new V3(towerPos.x, towerDeckY + 1.0, towerPos.z + 1.25);
    const zip = ct && ct.zipline ? ct.zipline : null;
    const siteId = (ct && ct.siteId) || (towerPos.x < -60 ? 'wgate' : towerPos.x > 60 ? 'east' : 'ngate');
    const carStop = W.playerCarPos ? W.playerCarPos.clone() : new V3(-3, 0, -(W.HALF || 110) + 5);
    const zipStart = zip && zip.anchorStart ? zip.anchorStart.clone() : new V3(towerPos.x + (siteId === 'wgate' ? 2.4 : siteId === 'east' ? -2.4 : 0), towerDeckY + 2.18, towerPos.z);
    const defaultLand = siteId === 'wgate'
      ? new V3(-66.0, 2.35, -52.0)
      : siteId === 'east'
        ? new V3(104.0, 2.35, -78.0)
        : new V3(2.2, 2.35, 54.0);
    const zipLandEnd = zip && zip.anchorEnd ? zip.anchorEnd.clone() : defaultLand;
    const carEntry = new V3(carStop.x, 0, carStop.z + 1.8);
    const rawSprintPts = siteId === 'wgate'
      ? [
          new V3(zipLandEnd.x, 0, zipLandEnd.z),
          new V3(-52.0, 0, -52.0),
          new V3(-52.0, 0, -104.0),
          new V3(0.0, 0, -104.0),
          carEntry,
        ]
      : siteId === 'east'
        ? [
            new V3(zipLandEnd.x, 0, zipLandEnd.z),
            new V3(104.0, 0, -104.0),
            new V3(0.0, 0, -104.0),
            carEntry,
          ]
        : [
            new V3(zipLandEnd.x, 0, zipLandEnd.z),
            new V3(0.0, 0, 48.0),
            new V3(0.0, 0, -52.0),
            carEntry,
          ];
    const pathPts = [];
    for (let i = 0; i < rawSprintPts.length; i++) {
      const p = rawSprintPts[i];
      if (i === 0 || i === rawSprintPts.length - 1) { pathPts.push(p.clone()); continue; }
      const prev = rawSprintPts[i - 1], next = rawSprintPts[i + 1];
      const d1x = p.x - prev.x, d1z = p.z - prev.z;
      const d2x = next.x - p.x, d2z = next.z - p.z;
      const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
      const r = Math.min(3.2, l1 * 0.3, l2 * 0.3);
      if (r < 0.2 || l1 < 0.01 || l2 < 0.01) { pathPts.push(p.clone()); continue; }
      const p0x = p.x - (d1x / l1) * r, p0z = p.z - (d1z / l1) * r;
      const p2x = p.x + (d2x / l2) * r, p2z = p.z + (d2z / l2) * r;
      for (let s = 0; s <= 5; s++) {
        const u = s / 5, iu = 1 - u;
        pathPts.push(new V3(iu * iu * p0x + 2 * iu * u * p.x + u * u * p2x, 0, iu * iu * p0z + 2 * iu * u * p.z + u * u * p2z));
      }
    }
    const pathCum = [0];
    for (let i = 1; i < pathPts.length; i++) {
      pathCum.push(pathCum[i - 1] + Math.hypot(pathPts[i].x - pathPts[i - 1].x, pathPts[i].z - pathPts[i - 1].z));
    }
    const pathTotalLen = pathCum[pathCum.length - 1] || 1;
    const sampleSprintPath = (u, out) => {
      const target = clamp01(u) * pathTotalLen;
      let i = 1;
      while (i < pathCum.length - 1 && pathCum[i] < target) i++;
      const a = pathPts[i - 1], b = pathPts[i];
      const segLen = Math.max(1e-5, pathCum[i] - pathCum[i - 1]);
      const k = clamp01((target - pathCum[i - 1]) / segLen);
      out.set(lerp(a.x, b.x, k), 0, lerp(a.z, b.z, k));
      return out;
    };

    const _rfTgt = new V3();
    const _tmpMat = new THREE.Matrix4();
    const _tmpPos = new V3();
    const _tmpEuler = new THREE.Euler();
    const _tmpQuat = new THREE.Quaternion();
    const _tmpScale = new V3();
    const _sprintPos = new V3();
    const _sprintFwd = new V3();
    const _sprintBack = new V3();
    const _upAxis = new V3(0, 1, 0);
    const _beamDir = new V3();

    // Mounted Signal Stabilizer core glowing on top of the cell tower console + beacon crown
    const stabMount = new THREE.Group();
    const smTi = trackRes(new THREE.MeshLambertMaterial({ color: 0xc2ccd4 }));
    const smGold = trackRes(new THREE.MeshLambertMaterial({ color: 0xe6b84c, emissive: 0x5c3c08 }));
    const smCoreMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x8efcff }));
    const smRingMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xffdd78 }));
    const smCore = new THREE.Mesh(trackRes(new THREE.OctahedronGeometry(0.32, 1)), smCoreMat);
    smCore.position.y = 0.65;
    const smRingA = new THREE.Mesh(trackRes(new THREE.TorusGeometry(0.55, 0.04, 6, 20)), smGold);
    smRingA.position.y = 0.65;
    const smRingB = new THREE.Mesh(trackRes(new THREE.TorusGeometry(0.72, 0.03, 6, 22)), smRingMat);
    smRingB.position.y = 0.65;
    const smBase = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.45, 0.55, 0.22, 10)), smTi);
    smBase.position.y = 0.11;
    stabMount.add(smBase, smCore, smRingA, smRingB);
    stabMount.position.set(conPos.x, towerDeckY + 0.98, conPos.z);
    group.add(stabMount);

    // Serene emerald-gold peace beacon crowning the tower during the bright morning aftermath
    const peaceBeaconMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x6dffcf, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    const peaceBeacon = new THREE.Mesh(trackRes(new THREE.SphereGeometry(1.1, 14, 10)), peaceBeaconMat);
    peaceBeacon.position.copy(towerApex);
    peaceBeacon.visible = false;
    group.add(peaceBeacon);

    // Cutscene zipline cable + landing stanchion + trolley
    const cutZipGroup = new THREE.Group();
    const steelMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x5c646c }));
    const cableMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xd8f4ff }));
    const cyanMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x55f0ff }));
    const trolleyMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xd4a428 }));
    const zDx = zipLandEnd.x - zipStart.x, zDy = zipLandEnd.y - zipStart.y, zDz = zipLandEnd.z - zipStart.z;
    const zLen = Math.hypot(zDx, zDy, zDz) || 1;
    const zYaw = Math.atan2(-zDx, -zDz);
    const cableMesh = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.032, 0.032, zLen, 6)), cableMat);
    cableMesh.position.set((zipStart.x + zipLandEnd.x) * 0.5, (zipStart.y + zipLandEnd.y) * 0.5, (zipStart.z + zipLandEnd.z) * 0.5);
    cableMesh.quaternion.setFromUnitVectors(_upAxis, new V3(zDx / zLen, zDy / zLen, zDz / zLen));
    cutZipGroup.add(cableMesh);
    const stanBase = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.9, 0.24, 0.9)), steelMat); stanBase.position.set(zipLandEnd.x, 0.12, zipLandEnd.z);
    const stanPost = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 2.48, 0.24)), steelMat); stanPost.position.set(zipLandEnd.x, 1.24, zipLandEnd.z);
    const stanLamp = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 0.16, 0.24)), cyanMat); stanLamp.position.set(zipLandEnd.x, 2.54, zipLandEnd.z);
    cutZipGroup.add(stanBase, stanPost, stanLamp);
    const cutTrolley = new THREE.Group();
    const trBlock = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 0.18, 0.38)), trolleyMat);
    const trStem = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 6)), steelMat); trStem.position.y = -0.22;
    const trBar = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 6)), steelMat); trBar.rotation.z = Math.PI / 2; trBar.position.y = -0.40;
    cutTrolley.add(trBlock, trStem, trBar);
    cutTrolley.rotation.y = zYaw;
    cutTrolley.position.copy(zipStart);
    cutZipGroup.add(cutTrolley);
    group.add(cutZipGroup);

    // Player's own dark blue sedan parked straight down Main Street at carStop
    const carPaint = (W.M && W.M.playerCarPaint) || (W.M ? (W.M.playerCarPaint = W.mat({ color: 0x264463, roughness: 0.36, metalness: 0.42 })) : null);
    const playerCar = W.car(carStop.x, carStop.z, Math.PI, { headlightsOn: false, noCollide: true, paint: carPaint, parent: group });
    const beamMat = (W.M && W.M.cutBeam) || (W.M ? (W.M.cutBeam = new THREE.MeshBasicMaterial({
      color: 0xfff0d0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })) : null);
    const beamGeo = W._cutBeamGeo || (W._cutBeamGeo = (() => {
      const g = new THREE.ConeGeometry(4.2, 26, 16, 1, true);
      g.rotateX(-Math.PI * 0.5);
      g.translate(0, 0, 13);
      return g;
    })());
    const beamCones = [];
    if (beamMat) {
      [-0.65, 0.65].forEach(x => {
        const cone = new THREE.Mesh(beamGeo, beamMat);
        cone.position.set(x, 0.72, 2.25); cone.rotation.x = 0.05; cone.visible = false;
        playerCar.add(cone);
        beamCones.push(cone);
      });
    }
    const setPlayerHeadlights = on => { for (let i = 0; i < beamCones.length; i++) beamCones[i].visible = !!on; };

    // Siren Head begins at north end of Main Street and charges toward center (0, 0, 0) at t = 12.8s
    const shStartZ = Math.min((W.HALF || 110) - 2, 108);
    siren.scripted = true;
    siren.root.visible = true;
    siren.root.scale.set(1, 1, 1);
    siren.pos.set(0, 0, shStartZ);
    siren.yaw = Math.PI;
    siren.root.rotation.order = 'YXZ';
    siren.root.rotation.x = 0;
    siren.glowOverride = 1.0;
    siren.forceLean = 0.34;
    siren.armRaise = -0.35;
    siren.speedNow = 8.0;
    siren.state = 'hunt';
    const sirenTargetZ = t => t <= 0 ? shStartZ : t >= 12.8 ? 0 : lerp(shStartZ, 0, Math.pow(clamp01(t / 12.8), 1.18));

    // Stage all other monster threats visibly along Main Street / intersections so the controlled beams strike EVERY threat!
    const darkMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x1a1722 }));
    const eyeGlowMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xff4238 }));
    const mothWingMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xc2b296, side: THREE.DoubleSide }));
    const mimicMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x3b3842 }));
    const makeThreat = (kind, x, y, z, hitTime) => {
      const tg = new THREE.Group();
      if (kind === 'moth') {
        const b = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.18, 0.14, 1.0, 6)), darkMat);
        b.rotation.x = Math.PI * 0.5;
        const wL = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(1.8, 0.9)), mothWingMat); wL.position.set(-0.95, 0, 0); wL.rotation.x = -Math.PI * 0.4;
        const wR = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(1.8, 0.9)), mothWingMat); wR.position.set(0.95, 0, 0); wR.rotation.x = -Math.PI * 0.4;
        const eL = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.08, 6, 5)), eyeGlowMat); eL.position.set(-0.1, 0.08, 0.48);
        const eR = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.08, 6, 5)), eyeGlowMat); eR.position.set(0.1, 0.08, 0.48);
        tg.add(b, wL, wR, eL, eR);
        tg.userData.wL = wL; tg.userData.wR = wR;
      } else if (kind === 'mimic') {
        // Tall uncanny humanoid Mimic silhouette
        const torso = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.75, 1.55, 0.42)), mimicMat); torso.position.y = 1.75;
        const head = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.32, 8, 8)), trackRes(new THREE.MeshLambertMaterial({ color: 0xc2b8a8 }))); head.position.y = 2.85;
        const l1 = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 1.0, 0.24)), darkMat); l1.position.set(-0.22, 0.5, 0);
        const l2 = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.24, 1.0, 0.24)), darkMat); l2.position.set(0.22, 0.5, 0);
        const a1 = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.16, 1.7, 0.16)), darkMat); a1.position.set(-0.56, 1.45, 0.15); a1.rotation.x = -0.3;
        const a2 = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.16, 1.7, 0.16)), darkMat); a2.position.set(0.56, 1.45, 0.15); a2.rotation.x = -0.3;
        tg.add(torso, head, l1, l2, a1, a2);
        tg.scale.setScalar(1.35);
      } else if (kind === 'hound') {
        // Trailhound quadruped predator
        const body = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.7, 0.55, 1.85)), darkMat); body.position.y = 0.95;
        const head = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.52, 0.42, 0.72)), darkMat); head.position.set(0, 1.15, 1.08);
        const e1 = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.06, 6, 5)), eyeGlowMat); e1.position.set(-0.15, 1.25, 1.44);
        const e2 = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.06, 6, 5)), eyeGlowMat); e2.position.set(0.15, 1.25, 1.44);
        [[-0.25, -0.65], [0.25, -0.65], [-0.25, 0.65], [0.25, 0.65]].forEach(([lx, lz]) => {
          const lg = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.16, 0.85, 0.16)), darkMat); lg.position.set(lx, 0.42, lz); tg.add(lg);
        });
        tg.add(body, head, e1, e2);
        tg.scale.setScalar(1.3);
      } else {
        // Whisperer (Sneaky) / Fast One crouched stalker
        const b = new THREE.Mesh(trackRes(new THREE.CylinderGeometry(0.32, 0.44, 2.2, 8)), darkMat); b.position.y = 1.1;
        const h = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.30, 8, 8)), darkMat); h.position.y = 2.42;
        const e1 = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.06, 6, 5)), eyeGlowMat); e1.position.set(-0.11, 2.46, 0.27);
        const e2 = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.06, 6, 5)), eyeGlowMat); e2.position.set(0.11, 2.46, 0.27);
        tg.add(b, h, e1, e2);
        tg.scale.setScalar(kind === 'fastone' ? 1.2 : 1.15);
      }
      tg.position.set(x, y, z);
      group.add(tg);
      return { kind, mesh: tg, basePos: new V3(x, y, z), hitTime, struck: false, fade: 0 };
    };

    const threats = [
      makeThreat('moth', -3.8, 7.2, -16, 13.7),
      makeThreat('moth', 4.6, 8.6, -24, 14.0),
      makeThreat('moth', -5.2, 9.4, -38, 14.3),
      makeThreat('moth', 3.4, 7.8, -50, 14.6),
      makeThreat('mimic', -4.2, 0, -28, 14.9),
      makeThreat('stalker', 4.0, 0, -34, 15.2),
      makeThreat('fastone', -3.6, 0, -48, 15.5),
      makeThreat('hound', 3.8, 0, -18, 15.8),
    ];

    // Controlled golden-cyan harmonic dome & expanding ground ring (buildings stay 100% INTACT!)
    const domeMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0x6cf5ff, transparent: true, opacity: 0, side: THREE.FrontSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const domeMesh = new THREE.Mesh(trackRes(new THREE.SphereGeometry(1, 20, 12)), domeMat);
    domeMesh.position.set(towerPos.x, towerDeckY * 0.55, towerPos.z);
    domeMesh.frustumCulled = false; domeMesh.visible = false;
    group.add(domeMesh);

    const ringMat = trackRes(new THREE.MeshBasicMaterial({
      color: 0xffe07d, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    const ringMesh = new THREE.Mesh(trackRes(new THREE.RingGeometry(0.85, 3.2, 32)), ringMat);
    ringMesh.rotation.x = -Math.PI * 0.5;
    ringMesh.position.set(towerPos.x, 0.9, towerPos.z);
    ringMesh.frustumCulled = false; ringMesh.visible = false;
    group.add(ringMesh);

    // Pooled surgical precision beam meshes arcing from tower apex to each target
    const beamUnitGeo = trackRes(new THREE.CylinderGeometry(0.32, 0.52, 1, 8, 1, true));
    const coreUnitGeo = trackRes(new THREE.CylinderGeometry(0.14, 0.22, 1, 6, 1, true));
    const beams = [];
    const spawnBeam = (targetPos, colorHex, thick, life) => {
      const outerMat = trackRes(new THREE.MeshBasicMaterial({
        color: colorHex, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }));
      const innerMat = trackRes(new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }));
      const bg = new THREE.Group();
      const outer = new THREE.Mesh(beamUnitGeo, outerMat);
      const inner = new THREE.Mesh(coreUnitGeo, innerMat);
      outer.scale.set(thick, 1, thick);
      inner.scale.set(thick, 1, thick);
      bg.add(outer, inner);
      _beamDir.subVectors(targetPos, towerApex);
      const len = Math.max(0.5, _beamDir.length());
      bg.position.set((towerApex.x + targetPos.x) * 0.5, (towerApex.y + targetPos.y) * 0.5, (towerApex.z + targetPos.z) * 0.5);
      outer.scale.y = len; inner.scale.y = len;
      _beamDir.divideScalar(len);
      bg.quaternion.setFromUnitVectors(_upAxis, _beamDir);
      bg.frustumCulled = false;
      group.add(bg);
      beams.push({ group: bg, outerMat, innerMat, t: 0, life: life || 0.72 });
    };

    // InstancedMesh golden-cyan spark burst (NO computeBoundingSphere()!)
    const SPARK_COUNT = 64;
    const sparkGeo = trackRes(new THREE.OctahedronGeometry(0.35, 0));
    const sparkMat = trackRes(new THREE.MeshBasicMaterial({ color: 0xbcf8ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.92, depthWrite: false, fog: false }));
    const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
    sparkInst.frustumCulled = false;
    sparkInst.visible = false;
    sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const sparks = [];
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparks.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, s: 0, life: 0 });
      _tmpPos.set(0, -999, 0); _tmpScale.setScalar(0.001); _tmpQuat.identity();
      _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
      sparkInst.setMatrixAt(i, _tmpMat);
    }
    sparkInst.instanceMatrix.needsUpdate = true;
    group.add(sparkInst);
    let sparkCursor = 0;
    const burstSparks = (pos, count) => {
      sparkInst.visible = true;
      for (let i = 0; i < count; i++) {
        const sp = sparks[sparkCursor];
        sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
        const a = Math.random() * Math.PI * 2;
        const spd = 4 + Math.random() * 14;
        sp.x = pos.x; sp.y = pos.y + 1.0; sp.z = pos.z;
        sp.vx = Math.cos(a) * spd; sp.vy = 4 + Math.random() * 14; sp.vz = Math.sin(a) * spd;
        sp.s = 0.7 + Math.random() * 1.1; sp.life = 1.0 + Math.random() * 0.9;
      }
    };

    // ========================================================
    //  REPOPULATED SUNLIT TOWN PROPS (Act 6: t >= 23.0s)
    // ========================================================
    const happyTown = new THREE.Group();
    happyTown.visible = false;
    // Colorful civilian cars cruising cheerfully both ways along Main Street & cross streets!
    const civColors = [0xd6453a, 0x3b7ec2, 0xf2f0ea, 0xe8b93a, 0x4b9468, 0x7b8896, 0xe07655];
    const civCars = [];
    const civDefs = [
      { axis: 'z', lane: 3.1, start: -95, dir: 1, spd: 13.5, col: civColors[0] },
      { axis: 'z', lane: -3.1, start: 85, dir: -1, spd: 12.0, col: civColors[1] },
      { axis: 'z', lane: 3.1, start: -32, dir: 1, spd: 11.5, col: civColors[2] },
      { axis: 'z', lane: -3.1, start: 18, dir: -1, spd: 14.0, col: civColors[3] },
      { axis: 'x', lane: -52 + 3.0, start: -92, dir: 1, spd: 12.5, col: civColors[4] },
      { axis: 'x', lane: -52 - 3.0, start: 92, dir: -1, spd: 13.0, col: civColors[5] },
      { axis: 'x', lane: 0 + 3.0, start: -70, dir: 1, spd: 11.8, col: civColors[6] },
    ];
    civDefs.forEach(d => {
      const pMat = trackRes(new THREE.MeshLambertMaterial({ color: d.col }));
      const cm = W.car(d.axis === 'z' ? d.lane : d.start, d.axis === 'z' ? d.start : d.lane,
        d.axis === 'z' ? (d.dir > 0 ? 0 : Math.PI) : (d.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
        { headlightsOn: false, noCollide: true, paint: pMat, parent: happyTown });
      civCars.push(Object.assign({ mesh: cm }, d));
    });

    // Two friendly returning sheriff cruisers patrolling peacefully
    const patrolCars = [];
    [[-3.1, -68], [3.1, -82]].forEach(([x, stopZ]) => {
      const pc = W.car(x, stopZ - 35, 0, { police: true, lightsOn: true, noCollide: true, parent: happyTown });
      patrolCars.push({ mesh: pc, x, stopZ });
    });

    // 16 cheerful townspeople strolling along Main Street sidewalks (composite head + torso + legs!)
    const people = [];
    const coatCols = [0xc94f3d, 0x2f6cb0, 0xd8a832, 0x4b9464, 0x8b5ca8, 0xd97d3b, 0xe8e4d8, 0x3b8c9e];
    const skinMat = trackRes(new THREE.MeshLambertMaterial({ color: 0xebd0b3 }));
    const pantMat = trackRes(new THREE.MeshLambertMaterial({ color: 0x363b45 }));
    for (let i = 0; i < 16; i++) {
      const pg = new THREE.Group();
      const coatMat = trackRes(new THREE.MeshLambertMaterial({ color: coatCols[i % coatCols.length] }));
      const legL = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.18, 0.72, 0.18)), pantMat); legL.position.set(-0.11, 0.36, 0);
      const legR = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.18, 0.72, 0.18)), pantMat); legR.position.set(0.11, 0.36, 0);
      const torso = new THREE.Mesh(trackRes(new THREE.BoxGeometry(0.46, 0.68, 0.28)), coatMat); torso.position.y = 1.06;
      const head = new THREE.Mesh(trackRes(new THREE.SphereGeometry(0.20, 8, 8)), skinMat); head.position.y = 1.62;
      pg.add(legL, legR, torso, head);
      const side = i % 2 === 0 ? -7.2 : 7.2;
      const z0 = -80 + (i * 10.5);
      const dir = i % 4 < 2 ? 1 : -1;
      pg.position.set(side + (Math.random() - 0.5) * 1.1, 0.14, z0);
      pg.rotation.y = dir > 0 ? 0 : Math.PI;
      happyTown.add(pg);
      people.push({ g: pg, legL, legR, side: pg.position.x, z: z0, dir, spd: 1.55 + (i % 3) * 0.35, phase: i * 1.2 });
    }

    // 10 soaring sunlit birds gliding gracefully above the rooftops
    const birds = [];
    const birdMat = trackRes(new THREE.MeshBasicMaterial({ color: 0x3b4450, side: THREE.DoubleSide }));
    for (let i = 0; i < 10; i++) {
      const bg = new THREE.Group();
      const wL = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(0.95, 0.28)), birdMat); wL.position.x = -0.46; wL.rotation.x = -Math.PI * 0.5;
      const wR = new THREE.Mesh(trackRes(new THREE.PlaneGeometry(0.95, 0.28)), birdMat); wR.position.x = 0.46; wR.rotation.x = -Math.PI * 0.5;
      bg.add(wL, wR);
      const rad = 18 + (i % 5) * 14;
      const ang = (i / 10) * Math.PI * 2;
      bg.position.set(Math.cos(ang) * rad, 22 + (i % 4) * 5, Math.sin(ang) * rad);
      happyTown.add(bg);
      birds.push({ g: bg, wL, wR, rad, ang, y: bg.position.y, spd: 0.25 + (i % 3) * 0.08, flap: i * 0.7 });
    }

    group.add(happyTown);

    // Physically detach Siren Head's twin siren horns on controlled strike
    let hornsDetached = false;
    function blowOffSirenHorns() {
      if (hornsDetached || !siren || !siren.horns || !siren.horns.length) return;
      hornsDetached = true;
      const wp = new V3(), wq = new THREE.Quaternion();
      siren.horns.forEach((h, idx) => {
        if (!h || !h.parent) return;
        savedHornParents.push({ horn: h, parent: h.parent, pos: h.position.clone(), rot: h.rotation.clone() });
        h.getWorldPosition(wp); h.getWorldQuaternion(wq);
        group.add(h); h.position.copy(wp); h.quaternion.copy(wq);
        const side = idx === 0 ? -1 : 1;
        detachedHorns.push({
          obj: h,
          vx: side * (12 + Math.random() * 6), vy: 15 + Math.random() * 5, vz: -8 + side * 4,
          rx: (Math.random() - 0.5) * 12, ry: side * 10, rz: (Math.random() - 0.5) * 12,
        });
      });
      siren.glowOverride = 0;
    }

    let pulseT = -1;
    let morningStarted = false;
    const reducedFx = !!(LO.settings && LO.settings.reducedFlashShake);
    const look = new V3();
    const deckStandX = conPos.x + (towerPos.x - conPos.x) * 1.65;
    const deckStandZ = conPos.z + (towerPos.z - conPos.z) * 1.65;
    const setFov = f => { if (Math.abs(camera.fov - f) > 0.08) { camera.fov = f; camera.updateProjectionMatrix(); } };

    // GPU Shader + VBO pre-warming behind #loading-screen
    ctx.warmup = (stage, renderer, sc, cam) => {
      if (!renderer || !sc || !cam) return;
      if (stage === 'blast') {
        if (W.updatePineCulling) W.updatePineCulling(null, true);
        domeMesh.visible = true; domeMesh.scale.set(18, 12, 18); domeMat.opacity = 0.05;
        ringMesh.visible = true; ringMesh.scale.set(18, 18, 1); ringMat.opacity = 0.05;
        sparkInst.visible = true;
        setPlayerHeadlights(true);
        applyTwilight();
        cam.position.set(carStop.x, 14, carStop.z - 22);
        cam.lookAt(0, 5, -18);
        cam.updateMatrixWorld();
        renderer.compile(sc, cam);
        renderer.render(sc, cam);
      } else if (stage === 'aftermath') {
        applyGoldenMorning();
        happyTown.visible = true;
        peaceBeacon.visible = true;
        cam.position.set(-22, 14, -76);
        cam.lookAt(0, 2, 0);
        cam.updateMatrixWorld();
        renderer.render(sc, cam);
        // Restore clean start state
        domeMesh.visible = false; domeMat.opacity = 0;
        ringMesh.visible = false; ringMat.opacity = 0;
        sparkInst.visible = false;
        happyTown.visible = false;
        peaceBeacon.visible = false;
        setPlayerHeadlights(false);
        applyTwilight();
        cam.position.set(deckStandX, towerDeckY + 1.68, deckStandZ);
        cam.lookAt(conPos);
        cam.updateMatrixWorld();
        renderer.render(sc, cam);
      }
    };

    const tl = new Timeline(44, [
      { at: 0.05, fn: () => {
        ui.fadeIn(0.6);
        ui.caption('SIGNAL STABILIZER LOCKED', 'Harmonic Frequency — Zero Collateral');
        A.playStabilizerPulse && A.playStabilizerPulse();
        ctx.shake(0.32);
      } },
      { at: 0.35, fn: () => A.say('player', 'Stabilizer is locked in. Same frequency, zero collateral. Hold on, Hollow Creek!') },
      { at: 2.0, fn: () => ui.caption('') },
      { at: 4.8, fn: () => A.say('player', 'Come on, come on! Start!') },
      { at: 9.1, fn: () => {
        setPlayerHeadlights(true);
        engine = A.engine ? A.engine() : null;
        if (engine) engine.set(0.58, 1.2);
      } },
      { at: 12.8, fn: () => {
        pulseT = 0;
        domeMesh.visible = true;
        ringMesh.visible = true;
        A.playStabilizerPulse && A.playStabilizerPulse();
        A.playStabilizerBeam && A.playStabilizerBeam(0.85);
        A.siren && A.siren(siren.voice, 'die', 1.6);
        ctx.shake(reducedFx ? 0.5 : 1.15);
        // Primary surgical beam straight onto Siren Head at center (0, 0, 0)!
        spawnBeam(new V3(0, 8.2, 0), 0x62f5ff, 2.4, 1.45);
        burstSparks(new V3(0, 8.2, 0), 22);
        blowOffSirenHorns();
      } },
      { at: 16.9, fn: () => A.say('player', 'It actually worked... every single building is still standing. They\'re all gone.') },
      { at: 21.0, fn: () => ui.fadeOut(1.6) },
      { at: 23.0, fn: () => {
        morningStarted = true;
        setFov(origFov);
        playerCar.visible = false;
        setPlayerHeadlights(false);
        if (engine) { engine.stop(); engine = null; }
        domeMesh.visible = false;
        ringMesh.visible = false;
        sparkInst.visible = false;
        siren.root.visible = false;
        threats.forEach(th => { th.mesh.visible = false; });
        beams.forEach(b => { b.group.visible = false; });
        detachedHorns.forEach(dh => { dh.obj.visible = false; });
        cutZipGroup.visible = false;
        peaceBeacon.visible = true;
        happyTown.visible = true;
        if (rb) rb.intensity = 0;
        if (rf) rf.intensity = 0;
        applyGoldenMorning();
        // Play our joyful uplifting sunrise ending song!
        A.playMusic('happy', 1.8);
        policeSiren = null;
        ui.fadeIn(2.0);
        ui.caption('7:15 AM — HOLLOW CREEK SAVED', 'Two weeks later — Signal Stabilized');
      } },
      { at: 26.2, fn: () => A.say('radio', 'All county units reporting green across Hollow Creek. Roads are open and residents are coming home.') },
      { at: 30.2, fn: () => ui.caption('') },
      { at: 32.0, fn: () => A.say('player', 'I can finally hear the birds again. Hollow Creek is safe.') },
      { at: 37.0, fn: () => A.say('radio', 'You saved the whole town, kid. Welcome back to daylight.') },
      { at: 41.2, fn: () => ui.fadeOut(2.2) },
    ], (t, dt) => {
      if (W.dust && W.dust.pts && W.dust.pts.visible) W.dust.pts.visible = false;
      if (W.rain && W.rain.lines && W.rain.lines.visible) W.rain.lines.visible = false;

      // Spin the glowing Signal Stabilizer rings on the tower console
      smCore.rotation.y = t * 4.5;
      smRingA.rotation.x = t * 3.8; smRingA.rotation.y = t * 2.4;
      smRingB.rotation.z = -t * 3.1; smRingB.rotation.x = Math.PI * 0.25 + t * 2.0;

      // Animate fluttering moths & idle threat stances before their surgical strikes
      for (let i = 0; i < threats.length; i++) {
        const th = threats[i];
        if (!th.mesh.visible) continue;
        if (th.kind === 'moth' && !th.struck) {
          th.mesh.position.y = th.basePos.y + Math.sin(t * 4.2 + i) * 0.65;
          const fl = Math.sin(t * 22 + i * 2) * 0.55;
          if (th.mesh.userData.wL) th.mesh.userData.wL.rotation.z = fl;
          if (th.mesh.userData.wR) th.mesh.userData.wR.rotation.z = -fl;
        }
        if (pulseT >= 0 && !th.struck && t >= th.hitTime) {
          th.struck = true;
          spawnBeam(th.mesh.position, i < 4 ? 0xffe07d : 0x5df2ff, 1.35, 0.72);
          burstSparks(th.mesh.position, 10);
          A.playStabilizerBeam && A.playStabilizerBeam(1.0 + i * 0.08);
          ctx.shake(reducedFx ? 0.14 : 0.3);
        }
        if (th.struck) {
          th.fade = Math.min(1, th.fade + dt * 1.9);
          const sc = Math.max(0.01, 1 - th.fade);
          th.mesh.scale.set(sc * (1 + th.fade * 0.4), sc * (1 + th.fade * 1.2), sc * (1 + th.fade * 0.4));
          th.mesh.position.y += dt * 4.5;
          if (th.fade >= 1) th.mesh.visible = false;
        }
      }

      // Fade active surgical beams cleanly
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i];
        b.t += dt;
        const a = Math.max(0, 1 - b.t / b.life);
        b.outerMat.opacity = a * 0.85;
        b.innerMat.opacity = a * 0.98;
        if (b.t >= b.life) b.group.visible = false;
      }

      // Animate golden-cyan harmonic dome & expanding ground ring + sparks
      if (pulseT >= 0 && !morningStarted) {
        pulseT += dt;
        const dr = 2 + Math.min(140, pulseT * 62);
        domeMesh.scale.set(dr, dr * 0.65, dr);
        domeMat.opacity = Math.max(0, 0.48 * (1 - pulseT / 2.8)) * (reducedFx ? 0.35 : 1.0);
        const rr = 1 + Math.min(250, pulseT * 88);
        ringMesh.scale.set(rr, rr, 1);
        ringMat.opacity = Math.max(0, 0.82 * (1 - pulseT / 3.4)) * (reducedFx ? 0.45 : 1.0);

        // Siren Head collapses & dissolves into harmless cyan-gold light motes
        const fallK = clamp01(pulseT / 2.3);
        siren.root.rotation.x = Math.pow(fallK, 2.0) * (Math.PI * 0.48);
        siren.armRaise = lerp(-0.35, -2.0, fallK);
        const dissolve = clamp01((pulseT - 1.5) / 2.2);
        if (dissolve > 0) {
          const s = Math.max(0.01, 1 - dissolve);
          siren.root.scale.set(s, s, s);
          if (dissolve >= 1) siren.root.visible = false;
        }
        siren.speedNow = 0;

        // Update spark particles
        let anySpark = false;
        for (let i = 0; i < SPARK_COUNT; i++) {
          const sp = sparks[i];
          if (sp.life <= 0) continue;
          anySpark = true;
          sp.life -= dt;
          sp.vy -= 14 * dt;
          sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.z += sp.vz * dt;
          const sz = Math.max(0.001, sp.s * Math.max(0, sp.life));
          _tmpPos.set(sp.x, Math.max(0.2, sp.y), sp.z);
          _tmpEuler.set(sp.life * 6, sp.life * 4, 0);
          _tmpQuat.setFromEuler(_tmpEuler);
          _tmpScale.setScalar(sz);
          _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
          sparkInst.setMatrixAt(i, _tmpMat);
        }
        if (anySpark) sparkInst.instanceMatrix.needsUpdate = true;

        if (scene.fog && pulseT < 1.6) {
          const fl = Math.max(0, 1 - pulseT / 1.6) * (reducedFx ? 0.25 : 0.6);
          scene.fog.color.setRGB(lerp(0.18, 0.72, fl), lerp(0.27, 0.96, fl), lerp(0.38, 1.0, fl));
        }
      }

      if (hornsDetached && !morningStarted) {
        for (let i = 0; i < detachedHorns.length; i++) {
          const d = detachedHorns[i];
          d.vy -= 18 * dt;
          d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
          if (d.obj.position.y < 0.71) { d.obj.position.y = 0.71; d.vy *= -0.25; d.vx *= 0.6; d.vz *= 0.6; }
          d.obj.rotation.x += d.rx * dt; d.obj.rotation.y += d.ry * dt; d.obj.rotation.z += d.rz * dt;
        }
      }

      if (!morningStarted) {
        if (pulseT < 0) {
          const prevZ = siren.pos.z;
          const nextZ = sirenTargetZ(t);
          siren.pos.set(0, 0, nextZ);
          siren.yaw = Math.PI;
          siren.speedNow = dt > 1e-4 ? Math.max(5.5, Math.min(18, Math.abs(prevZ - nextZ) / dt)) : 8.5;
          siren.forceLean = 0.34;
          siren.armRaise = -0.35;
          siren.state = 'hunt';
        }
        siren.update(dt, null, t);

        const driveK = t < 9.2 ? 0 : Math.pow((t - 9.2), 1.42) * 14.2;
        const cz = carStop.z - driveK;
        playerCar.position.set(carStop.x, 0, cz);
        playerCar.rotation.y = Math.PI;
        if (engine) engine.set(t < 9.2 ? 0.4 : 0.78, t < 9.2 ? 0.75 : 1.5);

        if (t < 1.8) {
          setFov(origFov);
          const turn = smooth(clamp01((t - 1.1) / 0.7));
          camera.position.set(deckStandX, towerDeckY + 1.68, deckStandZ);
          look.set(lerp(conPos.x, zipStart.x, turn), lerp(towerDeckY + 1.45, zipStart.y - 0.8, turn), lerp(conPos.z, zipStart.z, turn));
          if (rb) { rb.color.setHex(0x6df6ff); rb.intensity = 14 + Math.sin(t * 20) * 3; rb.distance = 32; rb.position.set(conPos.x, towerDeckY + 2.4, conPos.z); }
          if (rf) { rf.color.setHex(0xfff6e0); rf.intensity = 5.2; rf.distance = 34; rf.position.copy(camera.position); rf.target.position.copy(look); rf.target.updateMatrixWorld(); }
        } else if (t < 4.7) {
          setFov(origFov + 5);
          const u = clamp01((t - 1.8) / 2.9);
          cutTrolley.position.lerpVectors(zipStart, zipLandEnd, ease(u));
          camera.position.set(cutTrolley.position.x, cutTrolley.position.y - 0.62, cutTrolley.position.z);
          const panK = smooth(clamp01((u - 0.62) / 0.38));
          const firstTurn = rawSprintPts[1] || carEntry;
          look.set(lerp(zipLandEnd.x, firstTurn.x, panK), lerp(zipLandEnd.y - 0.25, 1.65, panK), lerp(zipLandEnd.z, firstTurn.z, panK));
          if (rb) { rb.color.setHex(0x9ef4ff); rb.intensity = 8; rb.distance = 24; rb.position.set(cutTrolley.position.x, cutTrolley.position.y + 0.8, cutTrolley.position.z); }
          if (rf) { rf.color.setHex(0xfff4df); rf.intensity = 5.5; rf.distance = 44; rf.position.copy(camera.position); rf.target.position.copy(look); rf.target.updateMatrixWorld(); }
        } else if (t < 9.2) {
          setFov(origFov + 9);
          const u = clamp01((t - 4.7) / 4.5);
          const eu = lerp(u, u * u * (3 - 2 * u), 0.28);
          sampleSprintPath(eu, _sprintPos);
          sampleSprintPath(Math.min(1, eu + 0.085), _sprintFwd);
          sampleSprintPath(Math.max(0, eu - 0.14), _sprintBack);
          const hx = _sprintPos.x, hz = _sprintPos.z;
          const stride = t * 16.5;
          camera.position.set(hx + Math.sin(stride * 0.5) * 0.06, 1.68 + Math.abs(Math.sin(stride)) * 0.14, hz);
          let backK = 0;
          if (t >= 6.55 && t < 8.05) {
            if (t < 6.85) backK = smooth((t - 6.55) / 0.30);
            else if (t < 7.72) backK = 1;
            else backK = 1 - smooth((t - 7.72) / 0.33);
          }
          look.set(
            lerp(eu > 0.90 ? carStop.x : _sprintFwd.x, siteId === 'ngate' ? siren.pos.x : _sprintBack.x, backK),
            lerp(1.28, siteId === 'ngate' ? 7.2 : 4.2, backK),
            lerp(eu > 0.90 ? (carStop.z - 6) : _sprintFwd.z, siteId === 'ngate' ? siren.pos.z : _sprintBack.z, backK)
          );
          if (rf) { rf.color.setHex(0xfff1d6); rf.intensity = 6.5; rf.distance = 60; rf.position.copy(camera.position); rf.target.position.copy(look); rf.target.updateMatrixWorld(); }
        } else if (t < 12.8) {
          setFov(origFov + 4);
          const turnBack = smooth(clamp01((t - 10.0) / 0.7));
          camera.position.set(carStop.x, lerp(1.32, 1.62, turnBack), cz + lerp(-0.2, 1.8, turnBack));
          look.set(
            lerp(carStop.x, lerp(siren.pos.x, towerPos.x, 0.28), turnBack),
            lerp(0.95, 7.2, turnBack),
            lerp(cz - 30, lerp(siren.pos.z, towerPos.z, 0.28), turnBack)
          );
          if (rb) { rb.color.setHex(0x66f5ff); rb.intensity = 18 + Math.sin(t * 24) * 5; rb.distance = 120; rb.position.copy(towerApex); }
          if (rf) { rf.color.setHex(turnBack > 0.4 ? 0xd2faff : 0xfff0d0); rf.intensity = 7.0; rf.distance = 140; rf.position.set(carStop.x, 1.8, cz + (turnBack > 0.4 ? 2.4 : -2.3)); _rfTgt.set(0, 6.2, -20); rf.target.position.copy(_rfTgt); rf.target.updateMatrixWorld(); }
        } else {
          // Unobstructed rising vista from departing sedan watching the controlled beams strike every creature!
          setFov(origFov + 4);
          const u = clamp01((t - 12.8) / 8.2);
          camera.position.set(carStop.x + Math.sin(u * Math.PI) * 8, lerp(2.8, 22.0, ease(u)), cz + 2.4);
          look.set(lerp(0, towerPos.x, 0.18), lerp(5.8, 4.2, u), lerp(-22, -16, u));
          if (rb && pulseT >= 0) {
            const flash = Math.max(0, 1 - pulseT / 4.2);
            rb.color.setHex(0x7cf8ff); rb.intensity = 34 * flash * (reducedFx ? 0.45 : 1.0); rb.distance = 185;
            rb.position.copy(towerApex);
          }
          if (rf) { rf.color.setHex(0xd6fcff); rf.intensity = 8.5; rf.distance = 185; rf.angle = 0.9; rf.position.set(camera.position.x, camera.position.y + 4, camera.position.z); rf.target.position.set(0, 5.5, -24); rf.target.updateMatrixWorld(); }
        }
      } else {
        // Act 6: Bright Golden Morning — Hollow Creek Saved & Bustling!
        const mt = t - 23.0;
        const bp = 0.8 + 0.25 * Math.sin(t * 2.8);
        peaceBeacon.scale.setScalar(bp);

        // Animate cheerful civilian cars driving along Main Street & cross streets
        for (let i = 0; i < civCars.length; i++) {
          const c = civCars[i];
          if (c.axis === 'z') {
            c.mesh.position.z += c.dir * c.spd * dt;
            if (c.dir > 0 && c.mesh.position.z > 98) c.mesh.position.z = -98;
            if (c.dir < 0 && c.mesh.position.z < -98) c.mesh.position.z = 98;
          } else {
            c.mesh.position.x += c.dir * c.spd * dt;
            if (c.dir > 0 && c.mesh.position.x > 98) c.mesh.position.x = -98;
            if (c.dir < 0 && c.mesh.position.x < -98) c.mesh.position.x = 98;
          }
        }
        // Friendly sheriff cruisers rolling peacefully
        const flashOn = Math.floor(t * 3.2) % 2 === 0;
        patrolCars.forEach((p, i) => {
          p.mesh.position.z += (p.stopZ - p.mesh.position.z) * Math.min(1, dt * 0.65);
          const r = p.mesh.userData.red, b = p.mesh.userData.blue;
          if (r && b) { r.material.color.set((flashOn ^ i) ? 0xff4040 : 0x350808); b.material.color.set((flashOn ^ i) ? 0x081535 : 0x3890ff); }
        });
        // Strolling townspeople on the sidewalks
        for (let i = 0; i < people.length; i++) {
          const p = people[i];
          p.z += p.dir * p.spd * dt;
          if (p.dir > 0 && p.z > 88) p.z = -88;
          if (p.dir < 0 && p.z < -88) p.z = 88;
          p.g.position.z = p.z;
          const sw = Math.sin(t * 5.2 + p.phase) * 0.42;
          p.legL.rotation.x = sw; p.legR.rotation.x = -sw;
        }
        // Soaring sunlit birds gliding peacefully
        for (let i = 0; i < birds.length; i++) {
          const b = birds[i];
          b.ang += b.spd * dt;
          b.g.position.set(Math.cos(b.ang) * b.rad, b.y + Math.sin(t * 1.4 + i) * 1.1, Math.sin(b.ang) * b.rad);
          b.g.rotation.y = -b.ang;
          const fl = Math.sin(t * 7.0 + b.flap) * 0.45;
          b.wL.rotation.z = fl; b.wR.rotation.z = -fl;
        }

        // Majestic morning camera sweeping down sunlit Main Street & rising over living Hollow Creek
        if (mt < 8.5) {
          const k = clamp01(mt / 8.5);
          camera.position.set(lerp(-14, 12, smooth(k)), lerp(8.5, 6.2, k), lerp(-76, -24, k));
          look.set(0, 3.2, 10);
        } else {
          const k = clamp01((mt - 8.5) / 12.5);
          const ek = ease(k);
          camera.position.set(lerp(12, 42, ek), lerp(6.2, 34, ek), lerp(-24, -68, ek));
          look.set(0, lerp(3.2, 2.0, ek), lerp(10, -4, ek));
        }
      }
      ctx.applyShake(look);
      camera.lookAt(look);
      camera.updateMatrixWorld();
    }, () => { ctx.onDone && ctx.onDone(); });
    return tl;
  }

  LO.Cutscenes = { opening, ending, secretEnding, signalStabilizedEnding, Timeline };
})();
