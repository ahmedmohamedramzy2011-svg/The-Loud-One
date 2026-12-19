// ============================================================
//  THE LOUD ONE — cutscenes: the drive in, and the arrest
// ============================================================
(function () {
  const V3 = THREE.Vector3;
  const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const lerp = (a, b, t) => a + (b - a) * t;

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

    // Save pooled lights & atmosphere so cleanup restores gameplay verbatim (ZERO new GPU lights)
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
    const origSkyMap = W.skyMat ? W.skyMat.map : null;
    const origStarsVis = W.stars ? W.stars.visible : true;
    const origMoonVis = W.moon ? W.moon.visible : true;
    const origHaloVis = W.moonHalo ? W.moonHalo.visible : true;
    const origParkedVis = ctx.parkedCar ? ctx.parkedCar.visible : true;
    const ct = W.cellTower || null;
    const origZipRootVis = (ct && ct.zipRoot) ? ct.zipRoot.visible : true;

    let hero = null;
    const disposeList = [];
    const trackTex = t => { if (t) disposeList.push(() => t.dispose && t.dispose()); return t; };

    ctx.cleanup.push(() => {
      if (engine) { engine.stop(); engine = null; }
      if (policeSiren) { policeSiren.stop(); policeSiren = null; }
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
      if (W.skyMat) { W.skyMat.map = origSkyMap; W.skyMat.needsUpdate = true; }
      if (W.stars) W.stars.visible = origStarsVis;
      if (W.moon) W.moon.visible = origMoonVis;
      if (W.moonHalo) W.moonHalo.visible = origHaloVis;
      if (hero && hero.dispose) hero.dispose();
      for (let i = 0; i < disposeList.length; i++) { try { disposeList[i](); } catch (_) {} }
      W.root.remove(group);
    });

    // Hide gameplay parked car so there is never an overlapping duplicate sedan
    if (ctx.parkedCar) ctx.parkedCar.visible = false;
    // Hide gameplay zipline so only the cutscene center-landing zipline is visible
    if (ct && ct.zipRoot) ct.zipRoot.visible = false;
    // Ensure white evacuation car is hidden — player uses their OWN car
    if (W.setEvacCarActive) W.setEvacCarActive(false);

    // Pre-build clear blue-hour twilight sky (bright enough to read every silhouette) + smoky dawn sky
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

    // Immediately switch to crisp clear blue-hour lighting & disable fog across Hollow Creek
    if (W.skyMat) { W.skyMat.map = twilightTex; W.skyMat.needsUpdate = true; }
    if (W.stars) W.stars.visible = true;
    if (W.moon) W.moon.visible = true;
    if (W.moonHalo) W.moonHalo.visible = true;
    if (scene.fog) {
      scene.fog.color.set(0x2e415e);
      scene.fog.density = 0.00008; // effectively zero fog across entire town, no shader recompile
    }
    if (W.hemi) { W.hemi.color.set(0xb2c9eb); W.hemi.groundColor.set(0x4a433d); W.hemi.intensity = 1.55; }
    if (W.moonLight) { W.moonLight.color.set(0xe4f0ff); W.moonLight.intensity = 1.75; W.moonLight.position.set(95, 135, -85); }

    // Coordinates: Cell tower -> exact center of Hollow Creek (0, 0, 0) -> Main Street straight to car (-3, 0, -105)
    const towerPos = (ct && ct.pos) ? ct.pos.clone() : new V3(126, 0, -26);
    const towerDeckY = (ct && typeof ct.deckY === 'number') ? ct.deckY : 14.0;
    const conPos = (ct && ct.consolePos) ? ct.consolePos.clone() : new V3(towerPos.x, towerDeckY + 1.0, towerPos.z + 1.25);
    const zip = ct && ct.zipline ? ct.zipline : null;
    const zipStart = zip && zip.anchorStart ? zip.anchorStart.clone() : new V3(towerPos.x - 2.4, towerDeckY + 2.18, towerPos.z);
    // Landing stanchion sits directly in the exact center intersection of Hollow Creek (Main St & 4th St)
    const zipCenterEnd = new V3(0, 2.35, 0);
    const zipGroundCenter = new V3(0, 0, 0);
    const carStop = W.playerCarPos ? W.playerCarPos.clone() : new V3(-3, 0, -(W.HALF || 110) + 5);

    // Cutscene zipline cable + center landing stanchion + trolley running straight to (0, 0, 0)
    const cutZipGroup = new THREE.Group();
    const steelMat = new THREE.MeshLambertMaterial({ color: 0x5c646c });
    const cableMat = new THREE.MeshBasicMaterial({ color: 0xd0dce8 });
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xffb840 });
    const trolleyMat = new THREE.MeshLambertMaterial({ color: 0xd4a428 });

    // Cable segment from tower deck pylon to exact center stanchion (0, 2.35, 0)
    const zDx = zipCenterEnd.x - zipStart.x;
    const zDy = zipCenterEnd.y - zipStart.y;
    const zDz = zipCenterEnd.z - zipStart.z;
    const zLen = Math.hypot(zDx, zDy, zDz) || 1;
    const zYaw = Math.atan2(-zDx, -zDz);
    const cableGeo = new THREE.CylinderGeometry(0.032, 0.032, zLen, 6);
    const cableMesh = new THREE.Mesh(cableGeo, cableMat);
    cableMesh.position.set(
      (zipStart.x + zipCenterEnd.x) * 0.5,
      (zipStart.y + zipCenterEnd.y) * 0.5,
      (zipStart.z + zipCenterEnd.z) * 0.5
    );
    cableMesh.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(zDx / zLen, zDy / zLen, zDz / zLen));
    cutZipGroup.add(cableMesh);

    // Landing stanchion at exact center (0, 0, 0)
    const stanBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.24, 0.9), new THREE.MeshLambertMaterial({ color: 0x6b6f75 }));
    stanBase.position.set(0, 0.12, 0);
    const stanPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.48, 0.24), steelMat);
    stanPost.position.set(0, 1.24, 0);
    const stanLamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.24), amberMat);
    stanLamp.position.set(0, 2.54, 0);
    cutZipGroup.add(stanBase, stanPost, stanLamp);

    // Moving pulley trolley + hanging crossbar
    const cutTrolley = new THREE.Group();
    const trBlock = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.38), trolleyMat);
    const trStem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 6), steelMat);
    trStem.position.y = -0.22;
    const trBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 6), new THREE.MeshLambertMaterial({ color: 0xc2c8cf }));
    trBar.rotation.z = Math.PI / 2;
    trBar.position.y = -0.40;
    cutTrolley.add(trBlock, trStem, trBar);
    cutTrolley.rotation.y = zYaw;
    cutTrolley.position.copy(zipStart);
    cutZipGroup.add(cutTrolley);
    group.add(cutZipGroup);

    // Spawn visible 3D hero character using existing LO.RemotePlayer model
    if (LO.RemotePlayer) {
      hero = new LO.RemotePlayer(group, W, {
        id: 'cut_hero', slot: 0, name: '', color: '#58b4ff', jacketHex: 0x3b74ad,
      });
      if (hero.tagSprite) hero.tagSprite.visible = false;
      if (hero.headlampLensMat) hero.headlampLensMat.color.setHex(0xfff4d6);
      if (hero.cone) hero.cone.visible = true;
      // Stand near tower console initially facing the screen
      const deckStandX = conPos.x + (towerPos.x - conPos.x) * 1.65;
      const deckStandZ = conPos.z + (towerPos.z - conPos.z) * 1.65;
      hero.root.position.set(deckStandX, towerDeckY, deckStandZ);
      hero.root.rotation.y = Math.atan2(-(conPos.x - deckStandX), -(conPos.z - deckStandZ));
    }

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

    // Siren Head stands just behind center intersection (clear of the hero's south sprint z: 0 -> -105)
    const shPos = new V3(2.5, 0, 18);
    siren.scripted = true;
    siren.root.visible = true;
    siren.pos.copy(shPos);
    siren.yaw = Math.PI;
    siren.root.rotation.order = 'YXZ';
    siren.root.rotation.x = 0;
    siren.glowOverride = 1.0;
    siren.forceLean = 0.15;
    siren.armRaise = 0.35;
    siren.speedNow = 0;
    siren.state = 'hunt';

    // Precompute dynamic blast camera vectors so ANY random tower site + Siren Head are framed cleanly together
    const blastDir = new V3(shPos.x - towerPos.x, 0, shPos.z - towerPos.z);
    if (blastDir.lengthSq() < 1) blastDir.set(0, 0, 1);
    blastDir.normalize();
    const blastPerp = new V3(-blastDir.z, 0, blastDir.x);

    // Cell tower detonation VFX: white-hot core fireball + orange blast shell + cyan EM dome + ground shockwave + 28 flying debris chunks
    const blastRingMat = new THREE.MeshBasicMaterial({
      color: 0x8be2ff, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const blastRing = new THREE.Mesh(new THREE.RingGeometry(0.8, 4.2, 44), blastRingMat);
    blastRing.rotation.x = -Math.PI / 2;
    blastRing.position.set(towerPos.x, 1.0, towerPos.z);
    blastRing.visible = false;
    group.add(blastRing);

    const blastDomeMat = new THREE.MeshBasicMaterial({
      color: 0x9ef0ff, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const blastDome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), blastDomeMat);
    blastDome.position.set(towerPos.x, Math.max(4, towerDeckY * 0.55), towerPos.z);
    blastDome.visible = false;
    group.add(blastDome);

    const fireCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const fireCore = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), fireCoreMat);
    fireCore.position.set(towerPos.x, towerDeckY * 0.65, towerPos.z);
    fireCore.visible = false;
    group.add(fireCore);

    const fireShellMat = new THREE.MeshBasicMaterial({
      color: 0xff7b24, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const fireShell = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), fireShellMat);
    fireShell.position.set(towerPos.x, towerDeckY * 0.58, towerPos.z);
    fireShell.visible = false;
    group.add(fireShell);

    const debrisGroup = new THREE.Group();
    debrisGroup.visible = false;
    const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    const debrisMats = [
      new THREE.MeshLambertMaterial({ color: 0x3b3d42 }),
      new THREE.MeshLambertMaterial({ color: 0x9e3424 }),
      new THREE.MeshLambertMaterial({ color: 0xff9d42, emissive: 0x8a3a08 }),
    ];
    const debrisList = [];
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(debrisGeo, debrisMats[i % debrisMats.length]);
      const ang = (i / 28) * Math.PI * 2 + Math.sin(i * 5.7) * 0.35;
      const spd = 16 + (i % 6) * 6.5;
      const sx = 0.7 + (i % 4) * 0.55;
      const sy = 0.5 + (i % 3) * 0.85;
      const sz = 0.7 + ((i + 1) % 4) * 0.45;
      m.scale.set(sx, sy, sz);
      m.position.set(towerPos.x, 3 + (i % 14) * 1.15, towerPos.z);
      debrisGroup.add(m);
      debrisList.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 14 + (i % 5) * 6.2,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 10,
        ry: (Math.random() - 0.5) * 10,
        rz: (Math.random() - 0.5) * 10,
      });
    }
    group.add(debrisGroup);

    // Scorched wasteland rubble overlay (shown right after Hollow Creek is leveled)
    const wasteland = new THREE.Group();
    wasteland.visible = false;
    const scorchMat = new THREE.MeshBasicMaterial({ color: 0x1a1715, transparent: true, opacity: 0.92, depthWrite: false });
    const scorchDisc = new THREE.Mesh(new THREE.CircleGeometry((W.HALF || 110) * 1.35, 36), scorchMat);
    scorchDisc.rotation.x = -Math.PI / 2;
    scorchDisc.position.set(0, 0.08, 0);
    wasteland.add(scorchDisc);
    // Dark blast crater disc right where the cell tower used to stand
    const craterMat = new THREE.MeshBasicMaterial({ color: 0x0e0c0a, transparent: true, opacity: 0.96, depthWrite: false });
    const craterDisc = new THREE.Mesh(new THREE.CircleGeometry(14, 24), craterMat);
    craterDisc.rotation.x = -Math.PI / 2;
    craterDisc.position.set(towerPos.x, 0.11, towerPos.z);
    wasteland.add(craterDisc);
    const rubbleGeo = new THREE.BoxGeometry(1, 1, 1);
    const rubbleMat = new THREE.MeshLambertMaterial({ color: 0x38322e });
    for (let i = 0; i < 48; i++) {
      const ang = (i / 48) * Math.PI * 2 + Math.sin(i * 7.3) * 0.3;
      const rad = 8 + ((i * 19.7) % ((W.HALF || 110) * 0.85));
      const m = new THREE.Mesh(rubbleGeo, rubbleMat);
      const sx = 1.1 + (i % 5) * 0.65;
      const sy = 0.25 + (i % 3) * 0.18;
      const sz = 1.0 + ((i + 2) % 4) * 0.55;
      m.scale.set(sx, sy, sz);
      m.position.set(Math.cos(ang) * rad, sy * 0.5, Math.sin(ang) * rad);
      m.rotation.set(Math.sin(i) * 0.18, ang, Math.cos(i) * 0.15);
      wasteland.add(m);
    }
    group.add(wasteland);

    // Rising ash/smoke particles across the leveled town
    const ashCount = 120;
    const ashArr = new Float32Array(ashCount * 3);
    for (let i = 0; i < ashCount; i++) {
      ashArr[i * 3] = (Math.random() - 0.5) * (W.HALF || 110) * 1.6;
      ashArr[i * 3 + 1] = Math.random() * 20;
      ashArr[i * 3 + 2] = (Math.random() - 0.5) * (W.HALF || 110) * 1.6;
    }
    const ashGeo = new THREE.BufferGeometry();
    ashGeo.setAttribute('position', new THREE.BufferAttribute(ashArr, 3));
    const ashMat = new THREE.PointsMaterial({ color: 0xc9bbb0, size: 0.68, transparent: true, opacity: 0, depthWrite: false });
    const ashPts = new THREE.Points(ashGeo, ashMat);
    ashPts.visible = false;
    group.add(ashPts);

    // Police cruisers (arrival scene — NO helicopter, NO SWAT, NO cranes, NO tower)
    const policeCars = [];
    const policeStops = [[-3.2, -24, 0], [3.2, -28, 0.7], [-3.8, -36, 1.4], [3.8, -40, 2.0]];
    policeStops.forEach(([x, stopZ, delay]) => {
      const c = W.car(x, -210 - delay * 22, 0, { police: true, lightsOn: true, noCollide: true, parent: group });
      c.visible = false;
      policeCars.push({ mesh: c, x, stopZ, delay, speed: 20 });
    });

    // Pre-scan Hollow Creek structures during ending load so leveling at t=14.3s is instantaneous
    const levelTargets = [];
    const tmpBox = new THREE.Box3();
    {
      const lim = (W.HALF || 110) + 26;
      W.root.updateMatrixWorld(true);
      W.root.children.forEach(ch => {
        if (!ch || ch === group || ch === siren.root || ch === W.sky || ch === W.stars || ch === W.moon || ch === W.moonHalo) return;
        if (ch === W.ground || ch === W.dust) return;
        if (ct && (ch === ct.root || ch === ct.zipRoot)) return;
        ch.traverse(obj => {
          if (!obj || !obj.visible || obj === group || obj === siren.root) return;
          if (!obj.isMesh && !obj.isInstancedMesh && !obj.isPoints && !obj.isLineSegments) return;
          if (obj.geometry && !obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          if (obj.geometry && obj.geometry.boundingBox) {
            tmpBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
            const h = tmpBox.max.y - tmpBox.min.y;
            const cx = (tmpBox.min.x + tmpBox.max.x) * 0.5;
            const cz = (tmpBox.min.z + tmpBox.max.z) * 0.5;
            const isFlatRoad = tmpBox.max.y < 0.25 && h < 0.35;
            if (!isFlatRoad && Math.abs(cx) <= lim && Math.abs(cz) <= lim && tmpBox.max.y > 0.38) {
              levelTargets.push(obj);
            }
          }
        });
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
        if (obj) {
          savedVis.push({ obj, vis: obj.visible });
          obj.visible = false;
        }
      }
      wasteland.visible = true;
      ashPts.visible = true;
      ashMat.opacity = 0.72;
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

    // Switch lighting/sky to bright clear smoky dawn for police arrival (zero fog wall, zero tower)
    function applyAftermathDawn() {
      if (W.skyMat) { W.skyMat.map = dawnTex; W.skyMat.needsUpdate = true; }
      if (W.stars) W.stars.visible = false;
      if (W.moon) W.moon.visible = false;
      if (W.moonHalo) W.moonHalo.visible = false;
      if (scene.fog) {
        scene.fog.color.set(0x7c7068);
        scene.fog.density = 0.0018;
      }
      if (W.hemi) { W.hemi.color.set(0xd9ccc4); W.hemi.groundColor.set(0x403832); W.hemi.intensity = 1.6; }
      if (W.moonLight) { W.moonLight.color.set(0xffdfc0); W.moonLight.intensity = 1.75; W.moonLight.position.set(120, 75, -140); }
    }

    let blastT = -1;
    let arrivalStarted = false;
    const reducedFx = !!(LO.settings && LO.settings.reducedFlashShake);
    const look = new V3();
    const sprintDirX = carStop.x - zipGroundCenter.x;
    const sprintDirZ = carStop.z - zipGroundCenter.z;
    const sprintYaw = Math.atan2(-sprintDirX, -sprintDirZ);
    const deckStandX = conPos.x + (towerPos.x - conPos.x) * 1.65;
    const deckStandZ = conPos.z + (towerPos.z - conPos.z) * 1.65;
    const deckToConYaw = Math.atan2(-(conPos.x - deckStandX), -(conPos.z - deckStandZ));

    const tl = new Timeline(43, [
      { at: 0.05, fn: () => {
        ui.fadeIn(0.6);
        ui.caption('RADIO OVERRIDE ACTIVE', 'Cell Tower Overcharge — 100%');
        A.playOverrideBurst && A.playOverrideBurst();
        ctx.shake(0.55);
      } },
      { at: 0.35, fn: () => A.say('player', 'I\'m overloading the transmitter. Sorry, Hollow Creek—I\'m ending this now.') },
      { at: 2.0, fn: () => { ui.caption(''); A.staticBurst && A.staticBurst(null, 0.5, 0.25); } },
      { at: 4.8, fn: () => {
        A.say('player', 'Come on, come on! Start!');
        setPlayerHeadlights(true);
        engine = A.engine ? A.engine() : null;
        if (engine) engine.set(0.55, 1.15);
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
        playerCar.visible = false;
        if (hero && hero.root) hero.root.visible = false;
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
        // Rest severed horns on the flat scorched ground near center
        detachedHorns.forEach((dh, i) => {
          dh.vy = 0; dh.vx = 0; dh.vz = 0; dh.rx = 0; dh.ry = 0; dh.rz = 0;
          dh.obj.position.set(i === 0 ? -4.2 : 5.1, 0.85, i === 0 ? -3.5 : 2.2);
          dh.obj.rotation.set(0.35, i === 0 ? 1.1 : -2.2, i === 0 ? 0.55 : -0.6);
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
      // Animate cell tower fireball, EM dome, shockwave ring & flying debris
      if (blastT >= 0 && !arrivalStarted) {
        blastT += dt;
        const r = 1 + blastT * 96;
        blastRing.scale.set(r, r, 1);
        blastRingMat.opacity = Math.max(0, 0.92 * (1 - blastT / 3.4)) * (reducedFx ? 0.45 : 1.0);
        const dr = 2 + blastT * 82;
        blastDome.scale.set(dr, dr * 0.72, dr);
        blastDomeMat.opacity = Math.max(0, 0.72 * (1 - blastT / 2.4)) * (reducedFx ? 0.35 : 1.0);

        const fc = 2 + blastT * 42;
        fireCore.scale.setScalar(fc);
        fireCoreMat.opacity = Math.max(0, 1.0 - blastT / 1.15) * (reducedFx ? 0.55 : 1.0);
        const fs = 3 + blastT * 36;
        fireShell.scale.set(fs, fs * 0.92, fs);
        fireShellMat.opacity = Math.max(0, 0.92 * (1 - blastT / 2.8)) * (reducedFx ? 0.5 : 1.0);
        fireShell.position.y = towerDeckY * 0.55 + blastT * 5.2;

        for (let i = 0; i < debrisList.length; i++) {
          const d = debrisList[i];
          d.vy -= 22 * dt;
          d.mesh.position.x += d.vx * dt;
          d.mesh.position.y += d.vy * dt;
          d.mesh.position.z += d.vz * dt;
          if (d.mesh.position.y < 0.4) {
            d.mesh.position.y = 0.4;
            d.vy *= -0.32; d.vx *= 0.65; d.vz *= 0.65;
            d.rx *= 0.5; d.ry *= 0.5; d.rz *= 0.5;
          }
          d.mesh.rotation.x += d.rx * dt;
          d.mesh.rotation.y += d.ry * dt;
          d.mesh.rotation.z += d.rz * dt;
        }

        if (scene.fog && blastT < 1.8) {
          const fl = Math.max(0, 1 - blastT / 1.8) * (reducedFx ? 0.3 : 0.78);
          scene.fog.color.setRGB(lerp(0.18, 0.95, fl), lerp(0.25, 0.72, fl), lerp(0.36, 0.58, fl));
        }
        // Siren Head collapses clearly in the blast light as his horns fly away
        const fallK = clamp01(blastT / 2.6);
        siren.root.rotation.x = Math.pow(fallK, 2.0) * (Math.PI / 2 - 0.05);
        siren.armRaise = lerp(0.35, -2.1, fallK);
        siren.speedNow = 0;
      }

      // Detached horn projectile physics
      if (hornsDetached && !arrivalStarted) {
        for (let i = 0; i < detachedHorns.length; i++) {
          const d = detachedHorns[i];
          d.vy -= 18 * dt;
          d.obj.position.x += d.vx * dt;
          d.obj.position.y += d.vy * dt;
          d.obj.position.z += d.vz * dt;
          if (d.obj.position.y < 0.8) {
            d.obj.position.y = 0.8;
            d.vy *= -0.25; d.vx *= 0.6; d.vz *= 0.6;
            d.rx *= 0.4; d.ry *= 0.4; d.rz *= 0.4;
          }
          d.obj.rotation.x += d.rx * dt;
          d.obj.rotation.y += d.ry * dt;
          d.obj.rotation.z += d.rz * dt;
        }
      }

      // Gentle drifting ash after town is leveled
      if (ashPts.visible) ashPts.rotation.y += dt * 0.02;

      if (!arrivalStarted) {
        const driveK = t < 9.2 ? 0 : Math.pow((t - 9.2), 1.45) * 14.5;
        const cz = carStop.z - driveK;
        playerCar.position.set(carStop.x, 0, cz);
        playerCar.rotation.y = Math.PI;
        if (engine) engine.set(t < 9.2 ? 0.4 : 0.72, t < 9.2 ? 0.75 : 1.45);
        siren.update(dt, null, t);

        if (t < 1.8) {
          // 1) Top of cell tower beside sparking console — crisp bright hero lighting
          if (hero) {
            hero.root.visible = true;
            hero.root.position.set(deckStandX, towerDeckY, deckStandZ);
            hero.root.rotation.y = deckToConYaw;
            hero.hip.position.y = 0.88;
            hero.torso.rotation.x = 0.14;
            hero.armL.rotation.x = 0.85 + Math.sin(t * 10) * 0.12;
            hero.armR.rotation.x = 1.05 + Math.sin(t * 14) * 0.16;
            hero.legs.forEach(l => { l.thigh.rotation.x = 0; l.knee.rotation.x = 0; });
          }
          camera.position.set(deckStandX + 3.2, towerDeckY + 2.55, deckStandZ - 3.2);
          look.set((deckStandX + conPos.x) * 0.5, towerDeckY + 1.15, (deckStandZ + conPos.z) * 0.5);
          if (rb) {
            rb.color.setHex(0x88e6ff);
            rb.intensity = 12 + Math.sin(t * 22) * 3;
            rb.distance = 28;
            rb.position.set(conPos.x, towerDeckY + 2.6, conPos.z);
          }
          if (rf) {
            rf.color.setHex(0xfff4e0);
            rf.intensity = 5.5;
            rf.distance = 36;
            rf.position.copy(camera.position);
            rf.target.position.copy(look);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 4.7) {
          // 2) Riding cutscene zipline straight down to exact center of Hollow Creek (0, 0, 0)
          const u = clamp01((t - 1.8) / 2.9);
          const eu = ease(u);
          cutTrolley.position.lerpVectors(zipStart, zipCenterEnd, eu);
          if (hero) {
            hero.root.visible = true;
            hero.root.position.set(cutTrolley.position.x, cutTrolley.position.y - 2.26, cutTrolley.position.z);
            hero.root.rotation.y = zYaw;
            hero.hip.position.y = 0.88;
            hero.torso.rotation.x = 0.22 + Math.sin(t * 6) * 0.05;
            hero.armL.rotation.x = Math.PI * 0.92;
            hero.armR.rotation.x = Math.PI * 0.92;
            hero.legs.forEach((l, li) => {
              l.thigh.rotation.x = -0.26 + Math.sin(t * 7 + li * 0.8) * 0.08;
              l.knee.rotation.x = 0.55;
            });
          }
          // Trailing clear elevated shot showing hero hanging beneath trolley descending straight into (0, 0, 0)
          const trailDirX = -Math.sin(zYaw), trailDirZ = -Math.cos(zYaw);
          camera.position.set(
            cutTrolley.position.x - trailDirX * 7.2 + 2.2,
            cutTrolley.position.y + 1.85,
            cutTrolley.position.z - trailDirZ * 7.2 + 2.0
          );
          look.set(cutTrolley.position.x, cutTrolley.position.y - 1.25, cutTrolley.position.z);
          if (rb) {
            rb.color.setHex(0xcbe8ff);
            rb.intensity = 10.5;
            rb.distance = 26;
            rb.position.set(cutTrolley.position.x, cutTrolley.position.y + 1.4, cutTrolley.position.z);
          }
          if (rf) {
            rf.color.setHex(0xfff4df);
            rf.intensity = 6.5;
            rf.distance = 36;
            rf.position.copy(camera.position);
            rf.target.position.copy(look);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 9.2) {
          // 3) Sprinting straight south down open Main Street from (0, 0, 0) to (-3, 0, -105) — zero buildings!
          const u = clamp01((t - 4.7) / 4.5);
          const eu = lerp(u, u * u * (3 - 2 * u), 0.35);
          const hx = lerp(zipGroundCenter.x, carStop.x, eu);
          const hz = lerp(zipGroundCenter.z, carStop.z + 2.4, eu);
          if (hero) {
            hero.root.visible = true;
            hero.root.position.set(hx, 0, hz);
            hero.root.rotation.y = sprintYaw;
            const swing = Math.sin(t * 17.5);
            hero.hip.position.y = 0.88 + Math.abs(swing) * 0.08;
            hero.torso.rotation.x = 0.24;
            hero.legs[0].thigh.rotation.x = swing * 0.95;
            hero.legs[0].knee.rotation.x = Math.max(0, -swing) * 0.85;
            hero.legs[1].thigh.rotation.x = -swing * 0.95;
            hero.legs[1].knee.rotation.x = Math.max(0, swing) * 0.85;
            hero.armL.rotation.x = -swing * 0.88;
            hero.armR.rotation.x = 0.52 + swing * 0.32;
          }
          // Keep chase cam strictly inside the open Main Street corridor (x in [-4.2, +1.5])
          const camX = Math.max(-4.4, Math.min(4.4, hx + 1.05));
          camera.position.set(camX, 2.75 + Math.abs(Math.sin(t * 17.5)) * 0.09, hz + 6.4);
          look.set(hx, 1.32, hz - 3.5);
          if (rb) {
            rb.color.setHex(0xffead0);
            rb.intensity = 9.0;
            rb.distance = 24;
            rb.position.set(hx + 0.4, 2.8, hz + 1.2);
          }
          if (rf) {
            rf.color.setHex(0xfff1d6);
            rf.intensity = 6.0;
            rf.distance = 44;
            rf.position.set(camX, 2.8, hz + 5.8);
            rf.target.position.set(hx, 1.1, hz - 4.0);
            rf.target.updateMatrixWorld();
          }
        } else if (t < 13.5) {
          // 4) Inside the dark blue sedan peeling out down Main Street, looking back at the glowing overcharging tower
          if (hero && hero.root) hero.root.visible = false;
          const u = clamp01((t - 9.2) / 4.3);
          camera.position.set(carStop.x + lerp(-4.2, -9.5, u), lerp(2.8, 13.5, u), cz - lerp(10, 22, u));
          look.set(towerPos.x * 0.45 + shPos.x * 0.55, towerDeckY * 0.48, towerPos.z * 0.45 + shPos.z * 0.55);
          if (rb) {
            rb.color.setHex(0x66e4ff);
            rb.intensity = 18 + Math.sin(t * 28) * 6;
            rb.distance = 90;
            rb.position.set(towerPos.x, towerDeckY + 2.5, towerPos.z);
          }
          if (rf) {
            rf.color.setHex(0xfff0d0);
            rf.intensity = 6.5;
            rf.distance = 48;
            rf.position.set(carStop.x, 0.9, cz - 2.3);
            rf.target.position.set(carStop.x, 0.1, cz - 30);
            rf.target.updateMatrixWorld();
          }
        } else {
          // 5) Unobstructed aerial shot framing BOTH exploding Cell Tower AND Siren Head getting blasted apart!
          const u = clamp01((t - 13.5) / 7.5);
          const dDist = lerp(34, 48, ease(u));
          const dSide = lerp(16, 26, ease(u));
          camera.position.set(
            shPos.x + blastDir.x * dDist + blastPerp.x * dSide,
            lerp(19, 34, ease(u)),
            shPos.z + blastDir.z * dDist + blastPerp.z * dSide
          );
          look.set(
            lerp(shPos.x, towerPos.x, 0.42),
            lerp(6.5, 4.0, u),
            lerp(shPos.z, towerPos.z, 0.42)
          );
          if (rb && blastT >= 0) {
            const flash = Math.max(0, 1 - blastT / 3.8);
            rb.color.setHex(blastT < 0.7 ? 0x9cf4ff : 0xffa64a);
            rb.intensity = 45 * flash * (reducedFx ? 0.45 : 1.0);
            rb.distance = 160;
            rb.position.set(towerPos.x, towerDeckY + 4, towerPos.z);
          }
          if (rf) {
            // Wide blast spotlight illuminating Siren Head so his siren-detachment reads crisply
            rf.color.setHex(blastT < 0.8 ? 0xbef5ff : 0xffd19e);
            rf.intensity = 9.0;
            rf.distance = 160;
            rf.angle = 0.85;
            rf.position.set(camera.position.x, camera.position.y + 4, camera.position.z);
            rf.target.position.set(shPos.x, 5.5, shPos.z);
            rf.target.updateMatrixWorld();
          }
        }
      } else {
        // 6) Police arrive at bright smoky dawn to NOTHING LEFT (zero tower, zero EM waves)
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
          // Wide slow sweep across the flat crater & severed Siren Head horns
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

  LO.Cutscenes = { opening, ending, secretEnding, Timeline };
})();
