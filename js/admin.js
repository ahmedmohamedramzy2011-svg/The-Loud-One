// ============================================================
//  THE LOUD ONE — Admin & Testing Panel
//  Comprehensive live QA controls: entities, player cheats,
//  teleports, evidence, world tools, time scale & debug visuals
// ============================================================
(function () {
  const V3 = THREE.Vector3;
  const $ = id => document.getElementById(id);

  const admin = {
    open: false,
    returnTo: 'title',     // 'play' | 'pause' | 'title'
    activeTab: 'entities', // 'entities' | 'hazards' | 'player' | 'world' | 'debug'
    freezeWhenOpen: true,
    timeScale: 1,
    // cheats & overrides
    god: false,
    infStamina: false,
    infBattery: false,
    zeroNoise: false,
    noclip: false,
    fullbright: false,
    noFog: false,
    speedMult: 1,
    sirenIgnore: false,
    sirenFreeze: false,
    noFastOne: false,
    noSneaky: false,
    noMoths: false,
    noSilent: false,
    noTenant: false,
    noExposure: false,
    noTrailhound: false,
    noMimic: false,
    noTimber: false,
    noRootSnare: false,
    noCrowFlock: false,
    // hazards
    noHazards: false,
    noPowerlines: false,
    noBearTraps: false,
    noSteam: false,
    noNoiseHazards: false,
    // 3D debug helpers
    dbgSiren: false,
    dbgEvidence: false,
    dbgHideSpots: false,
    dbgHazards: false,
    dbgPlayers: false,
    dbgHighlightEntities: false,
    dbgObjectives: false,
    dbgFreezeBirds: false,
    // extended entity/player/world controls
    freezeAllEntities: false,
    chaosMode: false,
    sirenSpeedMult: 1,
    infRocks: false,
    noFallDamage: false,
    superJump: false,
    flashBoost: false,
    windOverride: 'normal',
    adminFreezeAllClients: false,
    tpX: 0,
    tpY: 0,
    tpZ: 0,
    broadcastText: '',
    announceDuration: 5500,
    mpSubTab: 'squad',
    mpTargetId: 'all',
    manualBanInput: '',
    manualBanReason: '',
    quickRoomCode: '',
    logFilter: 'ALL',
    // multiplayer admin controls
    adminJoinHidden: true,
    sessions: [],
    sessionsLoading: false,
    sessionsError: '',
  };
  window.LO = window.LO || {};
  LO.admin = admin;

  const host = () => LO.adminHost;
  let statusMsg = '';
  let statusTimer = null;
  let uiAccum = 0;
  let sessPollAccum = 0;

  // 3D overlay scene references (rebuilt automatically if scene changes)
  let dbgScene = null;
  let dbgGroup = null;
  let dbgSirenLine = null;
  let dbgSirenTarget = null;
  let dbgEvidenceGroup = null;
  let dbgHideGroup = null;
  let dbgHazardGroup = null;
  let dbgPlayersGroup = null;
  let dbgHighlightGroup = null;
  let dbgObjectivesGroup = null;

  function setStatus(msg) {
    statusMsg = msg || '';
    const el = $('adm-toast');
    if (el) {
      el.textContent = statusMsg;
      el.classList.toggle('show', !!statusMsg);
    }
    clearTimeout(statusTimer);
    if (statusMsg) {
      statusTimer = setTimeout(() => {
        statusMsg = '';
        if ($('adm-toast')) $('adm-toast').classList.remove('show');
      }, 3200);
    }
  }

  function inRun() {
    const H = host();
    if (!H) return false;
    const s = H.getState();
    return s === 'play' || s === 'paused';
  }

  function ensurePlayContext() {
    const H = host();
    if (!H) return false;
    const s = H.getState();
    if (s === 'play' || s === 'paused') return true;
    setStatus('Start a run first (use "Start Play (Skip Intro)" below).');
    return false;
  }

  function isBlocked(world, x, z, y) {
    if (!world || !world.colliders) return false;
    const r = 0.45;
    const py = y || 0;
    const cols = world.queryColliders ? world.queryColliders(x, z, r + 0.5) : world.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.disabled || c.maxY < py + 0.3 || c.minY > py + 1.75) continue;
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
    }
    const evc = world.evColliders;
    if (evc && evc.length) {
      for (let i = 0; i < evc.length; i++) {
        const c = evc[i];
        if (c.disabled || c.maxY < py + 0.3 || c.minY > py + 1.75) continue;
        if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
      }
    }
    return false;
  }

  function safeTeleport(pos, lookAt) {
    const H = host();
    if (!H || !ensurePlayContext()) return;
    const player = H.getPlayer();
    const world = H.getWorld();
    if (!player || !world) return;
    if (player.hidden || player.hideAnim) player.ejectFromHide();

    let tx = pos.x, tz = pos.z;
    const baseY = pos.y || 0;
    const targetFloor = admin.noclip
      ? Math.max(0.2, baseY || 0.2)
      : (world.floorHeightAt ? world.floorHeightAt(tx, tz, baseY + 0.5) : baseY);
    if (!admin.noclip && isBlocked(world, tx, tz, targetFloor)) {
      let found = false;
      const radii = [1.5, 2.8, 4.2, 6.0];
      for (const rad of radii) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const cx = pos.x + Math.cos(a) * rad, cz = pos.z + Math.sin(a) * rad;
          const cf = world.floorHeightAt ? world.floorHeightAt(cx, cz, baseY + 0.5) : baseY;
          if (!isBlocked(world, cx, cz, cf)) { tx = cx; tz = cz; found = true; break; }
        }
        if (found) break;
      }
      if (!found && world.projectToStreet && targetFloor < 1.5) {
        const sp = world.projectToStreet(pos);
        tx = sp.x; tz = sp.z;
      }
    }
    const finalY = admin.noclip
      ? Math.max(0.2, baseY || 0.2)
      : (world.floorHeightAt ? world.floorHeightAt(tx, tz, baseY + 0.5) : baseY);
    player.pos.set(tx, finalY, tz);
    player.vel.set(0, 0, 0);
    player.onGround = true;
    player.fallPeakY = finalY;
    if (lookAt) {
      const dx = lookAt.x - tx, dz = lookAt.z - tz;
      player.yaw = Math.atan2(-dx, -dz);
      const dy = (lookAt.y !== undefined ? lookAt.y : (finalY + 1.5)) - (finalY + 1.62);
      player.pitch = Math.max(-1.0, Math.min(1.0, Math.atan2(dy, Math.hypot(dx, dz) || 1)));
    }
    player.applyCamera(0.016, H.getGameTime());
  }

  // ---------------- Debug 3D Scene Helpers ----------------
  function disposeGroup(g) {
    if (!g) return;
    if (g.parent) g.parent.remove(g);
    g.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
        else o.material.dispose();
      }
    });
  }

  function syncDebugVisuals() {
    const H = host();
    if (!H) return;
    const scene = H.getScene();
    const world = H.getWorld();
    const siren = H.getSiren();
    if (!scene) return;

    const hazards = H.getHazards ? H.getHazards() : null;
    const anyOn = admin.dbgSiren || admin.dbgEvidence || admin.dbgHideSpots || admin.dbgHazards || admin.dbgPlayers || admin.dbgHighlightEntities || admin.dbgObjectives;
    if (!anyOn) {
      if (dbgGroup) { disposeGroup(dbgGroup); dbgGroup = null; dbgScene = null; dbgSirenLine = null; dbgSirenTarget = null; dbgEvidenceGroup = null; dbgHideGroup = null; dbgHazardGroup = null; dbgPlayersGroup = null; dbgHighlightGroup = null; dbgObjectivesGroup = null; }
      return;
    }

    if (dbgScene !== scene) {
      if (dbgGroup) disposeGroup(dbgGroup);
      dbgGroup = new THREE.Group();
      scene.add(dbgGroup);
      dbgScene = scene;
      dbgSirenLine = null; dbgSirenTarget = null;
      dbgEvidenceGroup = null; dbgHideGroup = null; dbgHazardGroup = null; dbgPlayersGroup = null; dbgHighlightGroup = null; dbgObjectivesGroup = null;
    }

    // 1. Siren Head path & target marker
    if (admin.dbgSiren && siren) {
      if (!dbgSirenTarget) {
        dbgSirenTarget = new THREE.Mesh(
          new THREE.SphereGeometry(0.9, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xff3333, wireframe: true })
        );
        dbgGroup.add(dbgSirenTarget);
      }
      if (!dbgSirenLine) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
        dbgSirenLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xff4444 }));
        dbgSirenLine.frustumCulled = false;
        dbgGroup.add(dbgSirenLine);
      }
      const tgt = siren.fenceLockPos || siren.lastHeard || siren.pos;
      dbgSirenTarget.visible = true;
      dbgSirenTarget.position.set(tgt.x, 3.0, tgt.z);

      const pts = [new V3(siren.pos.x, 3.0, siren.pos.z)];
      if (siren.path && siren.path.length) {
        for (let i = 0; i < Math.min(20, siren.path.length); i++) {
          pts.push(new V3(siren.path[i].x, 3.0, siren.path[i].z));
        }
      }
      pts.push(new V3(tgt.x, 3.0, tgt.z));
      const posAttr = dbgSirenLine.geometry.attributes.position;
      for (let i = 0; i < Math.min(24, pts.length); i++) {
        posAttr.setXYZ(i, pts[i].x, pts[i].y, pts[i].z);
      }
      posAttr.needsUpdate = true;
      dbgSirenLine.geometry.setDrawRange(0, Math.min(24, pts.length));
      dbgSirenLine.visible = true;
    } else {
      if (dbgSirenTarget) dbgSirenTarget.visible = false;
      if (dbgSirenLine) dbgSirenLine.visible = false;
    }

    // 2. Evidence beacons
    if (admin.dbgEvidence && world && world.evidence) {
      if (!dbgEvidenceGroup || dbgEvidenceGroup._evRef !== world.evidence) {
        if (dbgEvidenceGroup) disposeGroup(dbgEvidenceGroup);
        dbgEvidenceGroup = new THREE.Group();
        dbgEvidenceGroup._evRef = world.evidence;
        const beamGeo = new THREE.CylinderGeometry(0.18, 0.18, 28, 6);
        world.evidence.forEach(ev => {
          const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0x44ddff, transparent: true, opacity: 0.45, depthWrite: false }));
          beam.position.set(ev.pos.x, 14, ev.pos.z);
          beam._ev = ev;
          dbgEvidenceGroup.add(beam);
        });
        dbgGroup.add(dbgEvidenceGroup);
      }
      dbgEvidenceGroup.visible = true;
      dbgEvidenceGroup.children.forEach(c => {
        c.visible = !(c._ev && c._ev.found);
      });
    } else if (dbgEvidenceGroup) {
      dbgEvidenceGroup.visible = false;
    }

    // 3. Hiding spots coverage markers
    if (admin.dbgHideSpots && world && world.hideSpots) {
      if (!dbgHideGroup || dbgHideGroup._spotCount !== world.hideSpots.length) {
        if (dbgHideGroup) disposeGroup(dbgHideGroup);
        dbgHideGroup = new THREE.Group();
        dbgHideGroup._spotCount = world.hideSpots.length;
        const boxGeo = new THREE.OctahedronGeometry(0.5, 0);
        world.hideSpots.forEach(sp => {
          const isDumpster = sp.type === 'dumpster';
          const m = new THREE.Mesh(
            boxGeo,
            new THREE.MeshBasicMaterial({ color: isDumpster ? 0x38aaff : 0x55ee77, wireframe: true })
          );
          m.position.set(sp.pos.x, (sp.baseY || 0) + 4.0, sp.pos.z);
          m._sp = sp;
          dbgHideGroup.add(m);
        });
        dbgGroup.add(dbgHideGroup);
      }
      dbgHideGroup.visible = true;
      dbgHideGroup.children.forEach(c => {
        c.visible = !(c._sp && c._sp.disabled);
        c.rotation.y += 0.03;
      });
    } else if (dbgHideGroup) {
      dbgHideGroup.visible = false;
    }

    // 4. Hazard beacons
    if (admin.dbgHazards && hazards && hazards.list && hazards.list.length) {
      if (!dbgHazardGroup || dbgHazardGroup._hazRef !== hazards.list) {
        if (dbgHazardGroup) disposeGroup(dbgHazardGroup);
        dbgHazardGroup = new THREE.Group();
        dbgHazardGroup._hazRef = hazards.list;
        const hazGeo = new THREE.OctahedronGeometry(0.45, 0);
        const cols = {
          powerline: 0x55d8ff,
          beartrap: 0xff5544,
          steam: 0xffaa33,
          glass: 0xb8ecff,
          floorboard: 0xd8a862,
          tindebris: 0xd4d8dc,
        };
        for (let i = 0; i < hazards.list.length; i++) {
          const h = hazards.list[i];
          const m = new THREE.Mesh(
            hazGeo,
            new THREE.MeshBasicMaterial({ color: cols[h.type] || 0xf0a830, wireframe: true })
          );
          m.position.set(h.pos.x, (h.pos.y || 0) + 2.8, h.pos.z);
          m._h = h;
          dbgHazardGroup.add(m);
        }
        dbgGroup.add(dbgHazardGroup);
      }
      dbgHazardGroup.visible = true;
      for (let i = 0; i < dbgHazardGroup.children.length; i++) {
        const c = dbgHazardGroup.children[i];
        const h = c._h;
        c.visible = !!(h && h.group && h.group.visible && !h.disarmed && !h.toppled);
        c.rotation.y += 0.035;
      }
    } else if (dbgHazardGroup) {
      dbgHazardGroup.visible = false;
    }

    // 5. Co-op Teammate Beacons
    const remotes = H.getRemotePlayers ? H.getRemotePlayers() : null;
    if (admin.dbgPlayers && remotes && remotes.size > 0) {
      if (!dbgPlayersGroup) {
        dbgPlayersGroup = new THREE.Group();
        dbgGroup.add(dbgPlayersGroup);
      }
      if (!dbgPlayersGroup._pool) dbgPlayersGroup._pool = new Map();
      dbgPlayersGroup.visible = true;
      const activeIds = new Set();
      remotes.forEach((rp, id) => {
        if (!rp || !rp.pos || rp.alive === false) return;
        activeIds.add(id);
        let marker = dbgPlayersGroup._pool.get(id);
        if (!marker) {
          const col = rp.color || 0x44ddff;
          marker = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.22, 24, 6),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.42, depthWrite: false })
          );
          dbgPlayersGroup._pool.set(id, marker);
          dbgPlayersGroup.add(marker);
        }
        marker.visible = true;
        marker.position.set(rp.pos.x, (rp.pos.y || 0) + 12, rp.pos.z);
      });
      dbgPlayersGroup._pool.forEach((marker, id) => {
        if (!activeIds.has(id)) marker.visible = false;
      });
    } else if (dbgPlayersGroup) {
      dbgPlayersGroup.visible = false;
    }

    // 6. Highlight All Active Entities in Red (X-Ray outlines + sky tracers)
    if (admin.dbgHighlightEntities) {
      if (!dbgHighlightGroup) {
        dbgHighlightGroup = new THREE.Group();
        dbgHighlightGroup._slots = [];
        dbgHighlightGroup._boxGeo = new THREE.BoxGeometry(1, 1, 1);
        dbgHighlightGroup._beamGeo = new THREE.CylinderGeometry(0.12, 0.12, 1, 6);
        dbgHighlightGroup._gemGeo = new THREE.OctahedronGeometry(0.42, 0);
        dbgHighlightGroup._wireMat = new THREE.MeshBasicMaterial({
          color: 0xff2424,
          wireframe: true,
          transparent: true,
          opacity: 0.94,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        dbgHighlightGroup._beamMat = new THREE.MeshBasicMaterial({
          color: 0xff2828,
          transparent: true,
          opacity: 0.38,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        dbgHighlightGroup._dormantWireMat = new THREE.MeshBasicMaterial({
          color: 0xff5252,
          wireframe: true,
          transparent: true,
          opacity: 0.62,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        dbgGroup.add(dbgHighlightGroup);
      }
      dbgHighlightGroup.visible = true;

      let slotIdx = 0;
      const placeHighlight = (x, y, z, w, h, d, beamH, yaw, soft) => {
        let entry = dbgHighlightGroup._slots[slotIdx];
        if (!entry) {
          const grp = new THREE.Group();
          const box = new THREE.Mesh(dbgHighlightGroup._boxGeo, dbgHighlightGroup._wireMat);
          const beam = new THREE.Mesh(dbgHighlightGroup._beamGeo, dbgHighlightGroup._beamMat);
          const gem = new THREE.Mesh(dbgHighlightGroup._gemGeo, dbgHighlightGroup._wireMat);
          box.renderOrder = 999;
          beam.renderOrder = 998;
          gem.renderOrder = 999;
          box.frustumCulled = false;
          beam.frustumCulled = false;
          gem.frustumCulled = false;
          grp.add(box, beam, gem);
          dbgHighlightGroup.add(grp);
          entry = { grp, box, beam, gem };
          dbgHighlightGroup._slots[slotIdx] = entry;
        }
        slotIdx++;
        entry.grp.visible = true;
        entry.grp.position.set(x, y || 0, z);
        entry.grp.rotation.y = yaw || 0;
        entry.box.material = soft ? dbgHighlightGroup._dormantWireMat : dbgHighlightGroup._wireMat;
        entry.gem.material = soft ? dbgHighlightGroup._dormantWireMat : dbgHighlightGroup._wireMat;
        entry.box.scale.set(w, h, d);
        entry.box.position.set(0, h * 0.5, 0);
        if (beamH > 0) {
          entry.beam.visible = true;
          entry.beam.scale.set(1, beamH, 1);
          entry.beam.position.set(0, beamH * 0.5, 0);
        } else {
          entry.beam.visible = false;
        }
        entry.gem.position.set(0, h + 0.9, 0);
        entry.gem.rotation.y += 0.05;
      };

      const fastone = H.getFastOne ? H.getFastOne() : null;
      const sneaky = H.getSneaky ? H.getSneaky() : null;
      const moths = H.getMoths ? H.getMoths() : null;
      const ev285 = H.getEntitiesV285 ? H.getEntitiesV285() : null;

      if (siren && siren.root && siren.root.visible && siren.pos) {
        placeHighlight(siren.pos.x, siren.pos.y || 0, siren.pos.z, 2.7, 11.4, 2.3, 30, siren.yaw || 0, false);
      }
      if (!admin.noFastOne && fastone && fastone.state !== 'idle' && fastone.root && fastone.root.visible && fastone.pos) {
        placeHighlight(fastone.pos.x, fastone.pos.y || 0, fastone.pos.z, 1.5, 2.4, 1.3, 22, fastone.root.rotation ? fastone.root.rotation.y : 0, false);
      }
      if (!admin.noSneaky && sneaky && sneaky.attacking && sneaky.root && sneaky.root.visible) {
        const sp = sneaky.root.position;
        placeHighlight(sp.x, sp.y || 0, sp.z, 1.2, 2.1, 1.2, 20, sneaky.root.rotation ? sneaky.root.rotation.y : 0, false);
      }
      if (!admin.noMoths && moths && (!moths.root || moths.root.visible) && Array.isArray(moths.moths)) {
        for (let i = 0; i < moths.moths.length; i++) {
          const m = moths.moths[i];
          if (m && m.active && m.g && m.g.visible) {
            placeHighlight(m.g.position.x, m.g.position.y - 0.5, m.g.position.z, 1.4, 1.4, 1.4, 10, m.g.rotation ? m.g.rotation.y : 0, m.lit <= 0.1);
          }
        }
      }
      const v285On = !LO.ver || LO.ver().v285;
      if (v285On && ev285 && (!ev285.root || ev285.root.visible)) {
        if (!admin.noTrailhound && ev285.hound && ev285.hound.group && ev285.hound.group.visible && ev285.hound.state !== 'cooldown') {
          const h = ev285.hound;
          placeHighlight(h.pos.x, h.pos.y || 0, h.pos.z, 1.2, 1.35, 1.9, 22, h.group.rotation ? h.group.rotation.y : 0, false);
        }
        if (!admin.noMimic && ev285.mimic && ev285.mimic.group && ev285.mimic.group.visible && ev285.mimic.state !== 'cooldown') {
          const m = ev285.mimic;
          placeHighlight(m.pos.x, m.pos.y || 0, m.pos.z, 1.15, 2.25, 1.15, 22, m.group.rotation ? m.group.rotation.y : 0, false);
        }
        if (!admin.noTimber && Array.isArray(ev285.timbers)) {
          for (let i = 0; i < ev285.timbers.length; i++) {
            const t = ev285.timbers[i];
            if (!t || !t.pos) continue;
            if (t.state === 'stalk') {
              placeHighlight(t.pos.x, t.pos.y || 0, t.pos.z, 1.9, 6.2, 1.9, 22, t.group ? t.group.rotation.y : 0, false);
            } else if (t.cooldown <= 0) {
              placeHighlight(t.pos.x, t.pos.y || 0, t.pos.z, 1.4, 5.2, 1.4, 10, t.group ? t.group.rotation.y : 0, true);
            }
          }
        }
        if (!admin.noRootSnare && Array.isArray(ev285.snares)) {
          for (let i = 0; i < ev285.snares.length; i++) {
            const s = ev285.snares[i];
            if (s && s.pos && (s.cooldown <= 0 || s.snapT > 0)) {
              placeHighlight(s.pos.x, s.pos.y || 0, s.pos.z, 2.0, 0.75, 2.0, 8, 0, s.snapT <= 0);
            }
          }
        }
        if (!admin.noCrowFlock && Array.isArray(ev285.flocks)) {
          for (let i = 0; i < ev285.flocks.length; i++) {
            const f = ev285.flocks[i];
            if (f && f.pos && (f.cooldown <= 0 || f.burstTimer > 0)) {
              placeHighlight(f.pos.x, f.pos.y || 0, f.pos.z, 2.8, 1.4, 2.8, 12, 0, f.burstTimer <= 0 && (f.agitation || 0) < 0.25);
            }
          }
        }
      }

      for (let i = slotIdx; i < dbgHighlightGroup._slots.length; i++) {
        dbgHighlightGroup._slots[i].grp.visible = false;
      }
    } else if (dbgHighlightGroup) {
      dbgHighlightGroup.visible = false;
    }

    // 7. Mission Objectives Beacons (Fuel Cans, Generators, Cell Tower, White Evac Car)
    if (admin.dbgObjectives && world) {
      if (!dbgObjectivesGroup || dbgObjectivesGroup._worldRef !== world) {
        if (dbgObjectivesGroup) disposeGroup(dbgObjectivesGroup);
        dbgObjectivesGroup = new THREE.Group();
        dbgObjectivesGroup._worldRef = world;
        dbgObjectivesGroup._fuels = [];
        dbgObjectivesGroup._gens = [];
        const fuelGeo = new THREE.CylinderGeometry(0.14, 0.14, 18, 6);
        const genGeo = new THREE.CylinderGeometry(0.22, 0.22, 26, 6);
        if (Array.isArray(world.fuelCans)) {
          world.fuelCans.forEach(c => {
            const m = new THREE.Mesh(fuelGeo, new THREE.MeshBasicMaterial({ color: 0xff5a22, transparent: true, opacity: 0.45, depthWrite: false }));
            m.position.set(c.pos.x, 9, c.pos.z);
            m._can = c;
            dbgObjectivesGroup.add(m);
            dbgObjectivesGroup._fuels.push(m);
          });
        }
        if (Array.isArray(world.generators)) {
          world.generators.forEach(g => {
            const mat = new THREE.MeshBasicMaterial({ color: 0xffb830, transparent: true, opacity: 0.50, depthWrite: false });
            const m = new THREE.Mesh(genGeo, mat);
            m.position.set(g.pos.x, 13, g.pos.z);
            m._gen = g;
            dbgObjectivesGroup.add(m);
            dbgObjectivesGroup._gens.push(m);
          });
        }
        if (world.cellTower) {
          const ct = world.cellTower;
          const tm = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 42, 8), new THREE.MeshBasicMaterial({ color: 0x44ccff, transparent: true, opacity: 0.42, depthWrite: false }));
          tm.position.set(ct.pos.x, 21, ct.pos.z);
          dbgObjectivesGroup.add(tm);
        }
        if (world.satelliteDish) {
          const sd = world.satelliteDish;
          const dm = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 32, 8), new THREE.MeshBasicMaterial({ color: 0x5ee8ff, transparent: true, opacity: 0.52, depthWrite: false }));
          dm.position.set(sd.pos.x, (sd.baseY || 0) + 16, sd.pos.z);
          dbgObjectivesGroup._dish = dm;
          dbgObjectivesGroup.add(dm);
        }
        if (world.evacCar) {
          const ec = world.evacCar;
          const em = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 40, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, depthWrite: false }));
          em.position.set(ec.pos.x, 20, ec.pos.z);
          dbgObjectivesGroup._evac = em;
          dbgObjectivesGroup.add(em);
        }
        dbgGroup.add(dbgObjectivesGroup);
      }
      dbgObjectivesGroup.visible = true;
      dbgObjectivesGroup._fuels.forEach(m => { m.visible = !!(m._can && !m._can.taken); });
      dbgObjectivesGroup._gens.forEach(m => {
        if (!m._gen) return;
        m.material.color.setHex(m._gen.active ? 0x44ee66 : 0xffb830);
      });
      if (dbgObjectivesGroup._dish) {
        dbgObjectivesGroup._dish.visible = !!(world.satelliteDish && !world.satelliteDish.taken);
      }
      if (dbgObjectivesGroup._evac) {
        dbgObjectivesGroup._evac.visible = !!(world.evacCar && world.evacCar.active);
      }
    } else if (dbgObjectivesGroup) {
      dbgObjectivesGroup.visible = false;
    }
  }

  // ---------------- Open / Close Panel ----------------
  admin.openPanel = function (from) {
    const tok = (LO.AdminAuth && LO.AdminAuth.getToken) ? LO.AdminAuth.getToken() : '';
    if (!LO.isTesting || !tok) {
      if (admin.open) admin.closePanel(true);
      return;
    }
    const H = host();
    if (!H) return;
    if (admin.open) return;
    admin.returnTo = from || H.getState() || 'title';
    admin.open = true;

    if (admin.returnTo === 'play') {
      H.setPlayEnabled(false);
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (admin.returnTo === 'pause') {
      H.showScreen('pause', false);
    } else if (admin.returnTo === 'title') {
      H.showScreen('title', false);
    }

    renderBody();
    refreshLiveUI();
    $('admin-panel').classList.add('active');
    H.syncMatchIdUI && H.syncMatchIdUI();
    sessPollAccum = 0;
    if (admin.activeTab === 'multiplayer') refreshSessions();
  };

  admin.closePanel = function (silentTransition) {
    if (!admin.open) return;
    const H = host();
    admin.open = false;
    $('admin-panel').classList.remove('active');
    if (H && H.syncMatchIdUI) H.syncMatchIdUI();
    if (silentTransition || !H) return;

    if (admin.returnTo === 'play' && H.getState() === 'play') {
      H.showScreen('hud', true);
      H.setPlayEnabled(true);
      H.syncClock();
      H.lockPointer();
    } else if (admin.returnTo === 'pause' && (H.getState() === 'paused' || (H.isPaused && H.isPaused()))) {
      H.showScreen('pause', true);
      H.showScreen('hud', true);
    } else if (H.getState() === 'title') {
      H.showScreen('title', true);
    }
  };

  admin.toggle = function (currentState) {
    const tok = (LO.AdminAuth && LO.AdminAuth.getToken) ? LO.AdminAuth.getToken() : '';
    if (!LO.isTesting || !tok) {
      if (admin.open) admin.closePanel(true);
      return;
    }
    if (admin.open) {
      admin.closePanel();
      return;
    }
    if (currentState === 'gate' || currentState === 'opening' || currentState === 'ending' || currentState === 'credits' || currentState === 'dying') return;
    const H = host();
    const paused = currentState === 'paused' || !!(H && H.isPaused && H.isPaused());
    const from = paused ? 'pause' : currentState === 'play' ? 'play' : 'title';
    admin.openPanel(from);
  };

  // ---------------- Actions ----------------
  function doAction(act, arg) {
    const H = host();
    if (!H) return;
    const player = H.getPlayer();
    const world = H.getWorld();
    const siren = H.getSiren();
    const moths = H.getMoths();
    const sneaky = H.getSneaky();
    const fastone = H.getFastOne();
    const camera = H.getCamera();
    const gt = H.getGameTime();

    switch (act) {
      case 'start-play':
        admin.closePanel(true);
        H.startPlay();
        setStatus('Jumped straight into Hollow Creek.');
        return;

      case 'restart-run':
        admin.closePanel(true);
        H.startPlay();
        return;

      case 'go-title':
        admin.closePanel(true);
        H.goTitle();
        return;

      // ---- Fast One ----
      case 'fo-spawn':
        if (!ensurePlayContext() || !fastone) return;
        admin.noFastOne = false;
        fastone.forceSpawn(player, gt);
        setStatus('The Fast One breached the farthest fence!');
        break;
      case 'fo-chase':
        if (!ensurePlayContext() || !fastone) return;
        if (fastone.state === 'idle') fastone.forceSpawn(player, gt);
        if (fastone.state === 'telegraph') {
          fastone.state = 'chase';
          fastone.chaseT = 0;
          fastone.trailFade = 1;
        }
        setStatus('Fast One skipped straight to pursuit.');
        break;
      case 'fo-exit':
        if (!ensurePlayContext() || !fastone) return;
        if (fastone.state === 'idle') { setStatus('Fast One is idle.'); break; }
        fastone.startExit(player);
        setStatus('Fast One forced into distant exit sprint.');
        break;
      case 'fo-despawn':
        if (!ensurePlayContext() || !fastone) return;
        fastone.clearHighlight();
        fastone.finishEncounter();
        setStatus('Fast One dismissed.');
        break;
      case 'fo-timer3':
        if (!ensurePlayContext() || !fastone) return;
        if (fastone.state !== 'idle') fastone.finishEncounter();
        LO.ambush.active = null; LO.ambush.gapUntil = 0;
        fastone.cooldown = 0;
        fastone.timer = 3;
        setStatus('Fast One cooldown cleared & timer set to 3s.');
        break;
      case 'fo-rand-ambush': {
        if (!ensurePlayContext()) return;
        const kind = H.triggerRandomAmbush ? H.triggerRandomAmbush() : '';
        setStatus(kind ? `Triggered random ambush (${kind})!` : 'Ambush could not trigger right now.');
        break;
      }

      // ---- Sneaky One ----
      case 'sn-spawn':
        if (!ensurePlayContext() || !sneaky) return;
        admin.noSneaky = false;
        sneaky.forceSpawn(player, camera);
        setStatus('The Sneaky One spawned right behind you!');
        break;
      case 'sn-vanish':
        if (!ensurePlayContext() || !sneaky) return;
        if (sneaky.attacking) sneaky.vanish(player, true);
        setStatus('The Sneaky One banished.');
        break;
      case 'sn-timer5':
        if (!ensurePlayContext() || !sneaky) return;
        LO.ambush.active = null; LO.ambush.gapUntil = 0;
        sneaky.timer = 5;
        setStatus('Sneaky One timer set to 5s.');
        break;

      // ---- Siren Head (single entity) ----
      case 'sh-wander':
        if (!ensurePlayContext() || !siren) return;
        siren.anger = 0; siren.hunting = false; siren.echoApproach = false;
        siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
        siren.setState('wander');
        setStatus('Siren Head set to WANDER.');
        break;
      case 'sh-investigate':
        if (!ensurePlayContext() || !siren) return;
        siren.lastHeard.copy(player.pos);
        siren.lastHeardTime = gt;
        siren.echoApproach = false;
        siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
        siren.setState('investigate');
        setStatus('Siren Head investigating your current position.');
        break;
      case 'sh-breach-far': {
        if (!ensurePlayContext() || !siren || !world) return;
        const f = fastone && fastone.farthestFence ? fastone.farthestFence(player.pos) : null;
        const pos = f ? f.pos : new V3(-90, 0, 90);
        siren.investigateFence(pos);
        setStatus('Siren Head locked onto farthest fence breach (12s commit, 1.5x speed).');
        break;
      }
      case 'sh-search':
        if (!ensurePlayContext() || !siren) return;
        siren.hunting = false;
        siren.lastHeard.copy(player.pos);
        siren.lastHeardTime = gt;
        siren.setState('search');
        setStatus('Siren Head searching near you.');
        break;
      case 'sh-hunt':
        if (!ensurePlayContext() || !siren) return;
        siren.anger = 100;
        siren.lastHeard.copy(player.pos);
        siren.lastHeardTime = gt;
        siren.fenceLockPos = null; siren.ignorePlayerUntil = 0; siren.fenceDistractUntil = 0;
        siren.startHunt(Math.hypot(player.pos.x - siren.pos.x, player.pos.z - siren.pos.z));
        setStatus('Siren Head HUNTING you!');
        break;
      case 'sh-echo':
        if (!ensurePlayContext() || !siren) return;
        siren.echoTimer = 0;
        setStatus('Echolocation ping queued.');
        break;
      case 'sh-tp-near': {
        if (!ensurePlayContext() || !siren || !world) return;
        const dest = world.projectToStreet({
          x: player.pos.x - Math.sin(player.yaw) * 35,
          z: player.pos.z - Math.cos(player.yaw) * 35,
        });
        siren.pos.set(dest.x, 0, dest.z);
        siren.path = [];
        setStatus('Teleported Siren Head ~35m ahead on street.');
        break;
      }
      case 'sh-tp-far':
        if (!ensurePlayContext() || !siren) return;
        siren.spawnFar();
        siren.path = [];
        setStatus('Teleported Siren Head to far town corner.');
        break;
      case 'sh-anger-0':
        if (!ensurePlayContext() || !siren) return;
        siren.anger = 0; siren.hunting = false;
        setStatus('Siren Head anger reset to 0%.');
        break;
      case 'sh-anger-100':
        if (!ensurePlayContext() || !siren) return;
        siren.anger = 100;
        setStatus('Siren Head anger set to 100%.');
        break;
      case 'sh-speedmult':
        admin.sirenSpeedMult = parseFloat(arg) || 1;
        setStatus(`Siren Head speed multiplier set to ${admin.sirenSpeedMult}x`);
        break;
      case 'sh-berserk': {
        if (!ensurePlayContext() || !H.toggleSirenBerserk) return;
        const on = H.toggleSirenBerserk();
        setStatus(on ? 'Siren Head BERSERK ON (11.4m/s, destroys EVERY building in sight)!' : 'Siren Head Berserk mode OFF.');
        break;
      }
      case 'sh-berserk-timeout':
        if (!ensurePlayContext() || !H.triggerBerserkTimeoutNow) return;
        admin.closePanel(true);
        H.triggerBerserkTimeoutNow();
        return;

      // ---- Moths / Silent / Tenant / Exposure ----
      case 'moth-shriek': {
        if (!ensurePlayContext() || !moths) return;
        const active = moths.moths.filter(m => m.active);
        if (!active.length) { setStatus('No active moths available.'); break; }
        active.sort((a, b) => a.g.position.distanceTo(player.pos) - b.g.position.distanceTo(player.pos));
        moths.shriek(active[0], player);
        setStatus('Triggered nearest moth shriek!');
        break;
      }
      case 'moth-reset':
        if (!ensurePlayContext() || !moths) return;
        moths.reset();
        setStatus('All moths reset & placed.');
        break;
      case 'silent-warn':
        if (!ensurePlayContext()) return;
        admin.noSilent = false; player.noSilent = false;
        player.silentTime = (LO.SILENT ? LO.SILENT.WARN : 20) + 2;
        setStatus('Silent One set to warning stage (22s).');
        break;
      case 'silent-atk':
        if (!ensurePlayContext()) return;
        admin.noSilent = false; player.noSilent = false;
        player.silentTime = (LO.SILENT ? LO.SILENT.ATTACK : 30) + 0.5;
        player.silentTick = 0;
        setStatus('Silent One attacking!');
        break;
      case 'silent-clear':
        if (!ensurePlayContext()) return;
        player.silentTime = 0; player.silentTick = 0;
        setStatus('Silent One timer cleared.');
        break;
      case 'tenant-max':
        if (!ensurePlayContext()) return;
        if (!player.hidden) { setStatus('Hide in a locker or dumpster first to test The Tenant.'); break; }
        admin.noTenant = false;
        player.hideTime = LO.TENANT_LIMIT - 0.8;
        setStatus('Tenant at critical threshold!');
        break;
      case 'tenant-clear':
        if (!ensurePlayContext()) return;
        player.hideTime = 0; player.tenantTick = 0;
        setStatus('Tenant agitation reset to 0s.');
        break;
      case 'tenant-blind':
        if (!ensurePlayContext()) return;
        if (!player.hidden) { setStatus('Hide inside a spot first, or press F while hiding.'); break; }
        player.blindTenant();
        setStatus('Tenant blinded!');
        break;
      case 'expo-show':
        if (!ensurePlayContext()) return;
        admin.noExposure = false;
        player.cameraUp = true;
        player.exposure = (LO.EXPO ? LO.EXPO.SHOW : 4) + 1.5;
        setStatus('Exposure raised to viewfinder stage (raise camera to see).');
        break;
      case 'expo-lunge':
        if (!ensurePlayContext()) return;
        admin.noExposure = false;
        player.cameraUp = true;
        player.exposure = (LO.EXPO ? LO.EXPO.LUNGE : 10) - 0.35;
        setStatus('Exposure about to lunge!');
        break;
      case 'expo-clear':
        if (!ensurePlayContext()) return;
        player.exposure = 0;
        setStatus('Exposure cleared.');
        break;

      // ---- v2.8.5 Forest Entities & Easter Eggs ----
      case 'v285-hound':
        if (!ensurePlayContext() || !H.forceTrailhound) return;
        admin.noTrailhound = false;
        H.forceTrailhound();
        setStatus('The Trailhound locked onto your breadcrumb trail!');
        break;
      case 'v285-hound-lunge': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.forceTrailhoundLunge) return;
        admin.noTrailhound = false;
        ev.forceTrailhoundLunge(player);
        setStatus('The Trailhound lunged along your trail!');
        break;
      }
      case 'v285-hound-flee': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.forceTrailhoundFlee) return;
        ev.forceTrailhoundFlee(player, siren);
        setStatus('The Trailhound panicked and fled into the forest!');
        break;
      }
      case 'v285-hound-clear': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.dismissTrailhound) return;
        ev.dismissTrailhound();
        setStatus('The Trailhound dismissed into cooldown.');
        break;
      }
      case 'v285-hound-tp': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.hound) return;
        if (ev.hound.state === 'cooldown' && H.forceTrailhound) {
          admin.noTrailhound = false;
          H.forceTrailhound();
        }
        safeTeleport({ x: ev.hound.pos.x + 5.5, y: 0, z: ev.hound.pos.z + 5.5 }, ev.hound.pos);
        setStatus('Teleported near The Trailhound.');
        break;
      }
      case 'v285-mimic':
        if (!ensurePlayContext() || !H.forceMimic) return;
        admin.noMimic = false;
        H.forceMimic();
        setStatus('The Mimic manifested — flicker your flashlight to dispel!');
        break;
      case 'v285-mimic-decoy': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.emitMimicDecoyNow) return;
        admin.noMimic = false;
        const ctx = H.getCoopEntitiesCtx ? H.getCoopEntitiesCtx() : { coopNames: (LO.Net && LO.Net.players) ? LO.Net.players.map(p => p.name) : [] };
        ev.emitMimicDecoyNow(player, ctx);
        setStatus('The Mimic emitted an audio decoy cue!');
        break;
      }
      case 'v285-mimic-surge': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.forceMimicSurge) return;
        admin.noMimic = false;
        const ctx = H.getCoopEntitiesCtx ? H.getCoopEntitiesCtx() : { coopNames: (LO.Net && LO.Net.players) ? LO.Net.players.map(p => p.name) : [] };
        ev.forceMimicSurge(player, ctx);
        setStatus('The Mimic gaze pull escalated!');
        break;
      }
      case 'v285-mimic-clear': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.dismissMimic) return;
        ev.dismissMimic();
        setStatus('The Mimic dismissed into cooldown.');
        break;
      }
      case 'v285-mimic-tp': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.mimic) return;
        if (ev.mimic.state === 'cooldown' && H.forceMimic) {
          admin.noMimic = false;
          H.forceMimic();
        }
        safeTeleport({ x: ev.mimic.pos.x + 6.0, y: 0, z: ev.mimic.pos.z + 6.0 }, ev.mimic.pos);
        setStatus('Teleported facing The Mimic.');
        break;
      }
      case 'v285-timber':
        if (!ensurePlayContext() || !H.forceTimber) return;
        admin.noTimber = false;
        H.forceTimber();
        setStatus('A False Pine cracked open nearby — watch it to freeze it!');
        break;
      case 'v285-timber-all': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.forceAllTimbers) return;
        admin.noTimber = false;
        const n = ev.forceAllTimbers(player);
        setStatus(`Awakened all ${n} Timber Mimic${n === 1 ? '' : 's'}!`);
        break;
      }
      case 'v285-timber-clear': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.dismissTimbers) return;
        const n = ev.dismissTimbers();
        setStatus(`Returned ${n} Timber Mimic${n === 1 ? '' : 's'} to dormant trunks.`);
        break;
      }
      case 'v285-timber-tp': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.timbers || !ev.timbers.length) { setStatus('No Timber Mimics spawned.'); break; }
        const pick = ev.timbers.slice().sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))[0];
        safeTeleport({ x: pick.pos.x + 6.5, y: 0, z: pick.pos.z + 6.5 }, pick.pos);
        setStatus('Teleported facing nearest False Pine.');
        break;
      }
      case 'v285-snare-tp': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.snares || !ev.snares.length) { setStatus('No Root-Snares spawned.'); break; }
        const s = ev.snares.slice().sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))[0];
        safeTeleport({ x: s.pos.x + 2.4, y: 0, z: s.pos.z + 2.4 }, s.pos);
        setStatus('Teleported near nearest Root-Snare.');
        break;
      }
      case 'v285-snare-pin': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.triggerRootPin) return;
        admin.noRootSnare = false;
        ev.triggerRootPin(player);
        setStatus('Snapped Root-Snare & pinned movement (2.6s)!');
        break;
      }
      case 'v285-snare-reset': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.resetAllSnares) return;
        const n = ev.resetAllSnares(player);
        setStatus(`Re-armed all ${n} Root-Snare${n === 1 ? '' : 's'} & freed movement.`);
        break;
      }
      case 'v285-crow-tp': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.flocks || !ev.flocks.length) { setStatus('No Carrion Flocks spawned.'); break; }
        const f = ev.flocks.slice().sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))[0];
        safeTeleport({ x: f.pos.x + 4.5, y: 0, z: f.pos.z + 4.5 }, f.pos);
        setStatus('Teleported near nearest Carrion Flock roost.');
        break;
      }
      case 'v285-crow-startle': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.triggerCrowStartle) return;
        admin.noCrowFlock = false;
        ev.triggerCrowStartle(player, siren);
        setStatus('Carrion Flock burst skyward — Siren Head alerted!');
        break;
      }
      case 'v285-crow-reset': {
        if (!ensurePlayContext()) return;
        const ev = H.getEntitiesV285 && H.getEntitiesV285();
        if (!ev || !ev.resetAllFlocks) return;
        const n = ev.resetAllFlocks(player);
        setStatus(`Restored all ${n} Carrion Flock roost${n === 1 ? '' : 's'}.`);
        break;
      }
      case 'v285-morse':
        if (!ensurePlayContext() || !H.triggerMorseEasterEgg) return;
        H.triggerMorseEasterEgg();
        setStatus('Water Tower Morse beacon pulsing HELP / RUN.');
        break;
      case 'v285-gate':
        if (!ensurePlayContext() || !world || !world.gateZone) return;
        safeTeleport({ x: world.gateZone.x, y: 0, z: world.gateZone.z + 4.5 }, world.gateZone.radioPos);
        setStatus('Teleported to South Roadblock gate zone.');
        break;

      // ---- Player Meters & Cheats ----
      case 'p-heal':
        if (!ensurePlayContext()) return;
        player.health = 100;
        setStatus('Health restored to 100 HP.');
        break;
      case 'p-dmg':
        if (!ensurePlayContext()) return;
        player.health = Math.max(1, player.health - 25);
        player.shake = Math.max(player.shake, 0.35);
        setStatus(`Health set to ${Math.ceil(player.health)} HP.`);
        break;
      case 'p-stamina':
        if (!ensurePlayContext()) return;
        {
          const maxS = player.maxStamina || 100;
          player.stamina = maxS; player.exhausted = false; player.windedTimer = 0; player.panting = 0;
          setStatus(`Stamina refilled (${maxS}) & Winded cleared.`);
        }
        break;
      case 'p-battery':
        if (!ensurePlayContext()) return;
        player.battery = 100;
        setStatus('Flashlight battery refilled to 100%.');
        break;
      case 'p-rocks':
        if (!ensurePlayContext()) return;
        player.rocks = (LO.ITEM_CAPS ? LO.ITEM_CAPS.rocks : 3) + (player._gearTacticalPouch ? 1 : 0);
        setStatus(`Inventory set to ${player.rocks} rocks.`);
        break;
      case 'p-items-max': {
        if (!ensurePlayContext() || !H.giveSurvivalItems) return;
        const it = H.giveSurvivalItems();
        setStatus(it
          ? `Refilled items — Bat:${it.batteries} · Bandage:${it.bandages} · Flare:${it.flares} · Rock:${it.rocks}.`
          : 'Survival items refilled.');
        break;
      }
      case 'p-give-nvg':
        if (!ensurePlayContext() || !H.giveNvg) return;
        H.giveNvg(false);
        setStatus('NVG granted & crate marked collected ([4] toggles NVG, [V] triggers NVG Flash).');
        break;
      case 'p-toggle-nvg': {
        if (!ensurePlayContext() || !H.toggleNvg) return;
        const wasEnabled = player.enabled;
        player.enabled = true;
        const on = H.toggleNvg();
        player.enabled = wasEnabled;
        setStatus(on ? 'Night Vision Goggles ENABLED.' : 'Night Vision Goggles DISABLED.');
        break;
      }
      case 'p-nvg-flash-cd':
        if (!ensurePlayContext() || !H.resetNvgFlashCd) return;
        H.resetNvgFlashCd();
        setStatus('NVG Flash cooldown reset to 0s (press V while NVG is active).');
        break;
      case 'p-tracker-ping':
        if (!ensurePlayContext() || !H.pingTracker) return;
        H.pingTracker();
        setStatus('Motion Tracker ping fired!');
        break;
      case 'p-give-adr-shot': {
        if (!ensurePlayContext() || !H.giveAdrenalineShot) return;
        const shots = H.giveAdrenalineShot();
        setStatus(`Adrenaline Shots carried: ${shots} ([6] to inject).`);
        break;
      }
      case 'p-unlock-gear':
        if (!H.unlockAllGearQa) return;
        H.unlockAllGearQa();
        setStatus('QA: All 6 Challenge Gear unlocked & enabled (and granted in current run if active).');
        break;
      case 'p-adrenaline':
        if (!ensurePlayContext()) return;
        player.adrenalineCooldown = 0;
        player.triggerAdrenaline(9.0);
        LO.audio.adrenaline && LO.audio.adrenaline();
        H.showHint('Adrenaline surge activated (Admin)!', 2600);
        setStatus('Adrenaline activated!');
        break;
      case 'p-adrenaline-cd':
        if (!ensurePlayContext()) return;
        player.adrenalineCooldown = 0;
        setStatus('Adrenaline cooldown reset to 0s.');
        break;
      case 'p-winded':
        if (!ensurePlayContext()) return;
        player.adrenalineArmed = true;
        player.startWinded();
        setStatus('Applied 5s Exhausted / Winded penalty.');
        break;
      case 'p-dizzy':
        if (!ensurePlayContext()) return;
        player.triggerDizzy(1.25);
        player.shake = Math.max(player.shake, 1.0);
        setStatus('Applied heavy shake & dizziness.');
        break;
      case 'p-give-map':
        if (!ensurePlayContext()) return;
        player.hasMap = true;
        if (world && world.wallMap) {
          world.wallMap.taken = true;
          if (world.wallMap.mesh) world.wallMap.mesh.visible = false;
          if (world.wallMap.building) world.wallMap.building.hasMap = false;
        }
        setStatus('Town Map granted (press M or Tab to view).');
        break;
      case 'p-clear-slow':
        if (!ensurePlayContext()) return;
        player.trapSlowTimer = 0;
        player.rootPinTimer = 0;
        player.crowStaticTimer = 0;
        setStatus('Cleared bear trap, root-snare pin & crow static.');
        break;

      // ---- World / Evidence / Teleports ----
      case 'ev-mark': {
        if (!ensurePlayContext() || !world) return;
        const ev = world.evidence[parseInt(arg, 10)];
        if (ev) { H.markEvidence(ev); setStatus(`Marked "${ev.name}" as found.`); }
        break;
      }
      case 'ev-tp': {
        if (!ensurePlayContext() || !world) return;
        const ev = world.evidence[parseInt(arg, 10)];
        if (ev) {
          const offsetPos = { x: ev.pos.x + 2.8, y: Math.max(0, (ev.pos.y || 0) - 0.8), z: ev.pos.z + 2.8 };
          safeTeleport(offsetPos, ev.pos);
          setStatus(`Teleported to ${ev.name}.`);
        }
        break;
      }
      case 'ev-4': {
        if (!ensurePlayContext() || !world) return;
        let count = H.getEvidenceCount();
        for (const ev of world.evidence) {
          if (count >= 4) break;
          if (!ev.found) { H.markEvidence(ev); count++; }
        }
        setStatus('Collected 4/5 evidence items.');
        break;
      }
      case 'ev-all':
        if (!ensurePlayContext() || !world) return;
        for (const ev of world.evidence) {
          if (H.getEvidenceCount() >= 5) break;
          if (!ev.found) H.markEvidence(ev);
        }
        setStatus('5/5 evidence marked! Ending sequence queued.');
        break;
      case 'ev-ending':
        if (!ensurePlayContext()) return;
        admin.closePanel(true);
        H.startEnding('standard');
        return;
      case 'ev-ending-secret':
        if (!ensurePlayContext() || !H.triggerSecretOverrideNow) return;
        admin.closePanel(true);
        H.triggerSecretOverrideNow();
        return;
      case 'ev-ending-true':
        if (!ensurePlayContext() || !H.triggerSignalStabilizedNow) return;
        admin.closePanel(true);
        H.triggerSignalStabilizedNow();
        return;
      case 'tp-basement-key': {
        if (!ensurePlayContext() || !world || !world.basementKey) return;
        const bk = world.basementKey;
        player.inBasement = false;
        player.pos.set(bk.pos.x, 3.68, bk.pos.z - 1.2);
        player.vel.set(0, 0, 0);
        setStatus('Teleported to Sheriff 2F Basement Key.');
        break;
      }
      case 'tp-basement-door': {
        if (!ensurePlayContext() || !world || !world.secretBasement) return;
        const sb = world.secretBasement;
        player.inBasement = false;
        player.pos.copy(sb.doorStandPos);
        player.vel.set(0, 0, 0);
        setStatus(`Teleported to Secret Basement Door (${sb.buildingLabel}).`);
        break;
      }
      case 'ev-reset':
        if (!ensurePlayContext()) return;
        H.resetEvidence();
        setStatus('All evidence reset to unfound.');
        break;
      case 'ev-hint':
        if (!ensurePlayContext()) return;
        H.unlockHint();
        setStatus('Hint unlocked & pointing to nearest evidence.');
        break;

      case 'tp-spawn':
        if (!ensurePlayContext() || !world) return;
        safeTeleport(world.spawn, { x: 0, y: 1.5, z: 0 });
        setStatus('Teleported to spawn car.');
        break;
      case 'tp-sheriff': {
        if (!ensurePlayContext() || !world) return;
        const sh = (world.enterables || []).find(b => b.sheriff);
        if (sh) {
          const p = sh.F.point(0, sh.hd + 4.5);
          safeTeleport({ x: p.x, y: 0, z: p.z }, { x: sh.cx, y: 1.5, z: sh.cz });
          setStatus('Teleported outside Sheriff\'s Station.');
        }
        break;
      }
      case 'tp-center':
        if (!ensurePlayContext()) return;
        safeTeleport({ x: 0, y: 0, z: 0 });
        setStatus('Teleported to town center (0, 0).');
        break;
      case 'tp-hide': {
        if (!ensurePlayContext() || !world) return;
        const spots = (world.hideSpots || []).filter(s => !s.disabled);
        if (!spots.length) break;
        spots.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
        safeTeleport({ x: spots[0].exit.x, y: spots[0].baseY || spots[0].exit.y || 0, z: spots[0].exit.z }, spots[0].pos);
        setStatus(`Teleported to nearest ${spots[0].type}.`);
        break;
      }
      case 'tp-dumpster': {
        if (!ensurePlayContext() || !world) return;
        const dumpsters = (world.hideSpots || []).filter(s => !s.disabled && s.type === 'dumpster');
        if (!dumpsters.length) break;
        const cur = dumpsters.find(d => d.pos.distanceTo(player.pos) > 8) || dumpsters[0];
        dumpsters.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
        const pick = dumpsters[0].pos.distanceTo(player.pos) < 5 && dumpsters[1] ? dumpsters[1] : cur;
        safeTeleport(pick.exit, pick.pos);
        setStatus('Teleported to exterior dumpster.');
        break;
      }
      case 'tp-fence': {
        if (!ensurePlayContext() || !world || !world.fences || !world.fences.length) return;
        let far = world.fences[0], bd = -1;
        for (const f of world.fences) {
          const d = f.pos.distanceTo(player.pos);
          if (d > bd) { bd = d; far = f; }
        }
        const inward = new V3(-far.pos.x, 0, -far.pos.z).normalize();
        safeTeleport({ x: far.pos.x + inward.x * 5, y: 0, z: far.pos.z + inward.z * 5 }, far.pos);
        setStatus('Teleported near farthest perimeter fence.');
        break;
      }
      case 'tp-wallmap': {
        if (!ensurePlayContext() || !world) return;
        const wm = world.wallMap;
        if (!wm || wm.disabled) { setStatus('Town Map disabled in selected game version.'); break; }
        const stepOut = 2.0;
        const px = wm.pos.x + Math.sin(wm.yaw) * stepOut;
        const pz = wm.pos.z + Math.cos(wm.yaw) * stepOut;
        safeTeleport({ x: px, y: wm.baseY || 0.14, z: pz }, wm.pos);
        setStatus(wm.taken ? 'Teleported to Wall Map building (already collected).' : 'Teleported inside facing the Town Wall Map.');
        break;
      }
      case 'tp-lookout': {
        if (!ensurePlayContext() || !world) return;
        if (!world.lookout) { setStatus('Fire Lookout Tower not available in selected game version.'); break; }
        const lx = world.lookout.x, lz = world.lookout.z;
        safeTeleport({ x: lx - 8, y: 0, z: lz }, { x: lx, y: 6, z: lz });
        setStatus('Teleported to Fire Lookout Tower clearing.');
        break;
      }

      // ---- Extended v2.8.5 Mission Controls ----
      case 'm-give-fuel': {
        if (!ensurePlayContext() || !H.giveFuelCan) return;
        const c = H.giveFuelCan(1);
        setStatus(`Fuel cans carried: ${c} / 3.`);
        break;
      }
      case 'm-tp-fuel': {
        if (!ensurePlayContext() || !world || !Array.isArray(world.fuelCans) || !world.fuelCans.length) {
          setStatus('No Fuel Cans in this game version.'); break;
        }
        const avail = world.fuelCans.filter(c => !c.taken);
        const list = avail.length ? avail : world.fuelCans;
        list.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
        const pick = list[0];
        safeTeleport({ x: pick.pos.x + 2.2, y: 0, z: pick.pos.z + 2.2 }, pick.pos);
        setStatus(pick.taken ? 'Teleported to Fuel Can spot (already picked up).' : 'Teleported to nearest Red Fuel Can.');
        break;
      }
      case 'm-tp-gen': {
        if (!ensurePlayContext() || !world || !Array.isArray(world.generators) || !world.generators.length) {
          setStatus('No Generators in this game version.'); break;
        }
        const off = world.generators.filter(g => !g.active);
        const list = off.length ? off : world.generators;
        list.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
        const pick = list[0];
        safeTeleport({ x: pick.pos.x + 2.8, y: 0, z: pick.pos.z + 2.8 }, pick.pos);
        setStatus(`Teleported to Generator #${pick.idx + 1} (${pick.active ? 'ONLINE' : 'OFFLINE'}).`);
        break;
      }
      case 'm-gen-one': {
        if (!ensurePlayContext() || !H.restoreGenerator) return;
        const cnt = H.restoreGenerator();
        setStatus(`Powered Generator (${cnt} / 3 online).`);
        break;
      }
      case 'm-gen-all': {
        if (!ensurePlayContext() || !H.restoreGenerator) return;
        const cnt = H.restoreGenerator('all');
        setStatus(`All ${cnt} / 3 Generators powered online!`);
        break;
      }
      case 'm-tp-dish': {
        if (!ensurePlayContext() || !world || !world.satelliteDish) {
          setStatus('No rooftop Satellite Dish in this game version.'); break;
        }
        const sd = world.satelliteDish;
        safeTeleport({ x: sd.pos.x + 1.4, y: sd.baseY || 0, z: sd.pos.z + 1.4 }, sd.pos);
        setStatus(`Teleported to rooftop Satellite Dish (${sd.roofLabel || 'ROOF'}).`);
        break;
      }
      case 'm-give-dish': {
        if (!ensurePlayContext() || !H.giveDish) return;
        H.giveDish();
        setStatus('Satellite Dish placed in inventory.');
        break;
      }
      case 'm-install-dish': {
        if (!ensurePlayContext() || !H.installDish) return;
        H.installDish();
        setStatus('Satellite Dish installed on Cell Tower.');
        break;
      }
      case 'm-tp-tower': {
        if (!ensurePlayContext() || !world || !world.cellTower) { setStatus('Cell Tower not spawned in this build.'); break; }
        const lad = world.ladders && world.ladders[0];
        const ct = world.cellTower.pos;
        const tp = (lad && lad.dismountBottom) ? lad.dismountBottom : { x: ct.x - 5.2, y: 0, z: ct.z };
        safeTeleport({ x: tp.x, y: 0, z: tp.z }, { x: ct.x, y: 8, z: ct.z });
        setStatus(`Teleported to ${world.cellTower.siteLabel || 'Cell'} Tower ladder.`);
        break;
      }
      case 'm-tp-tower-top': {
        if (!ensurePlayContext() || !world || !world.cellTower) { setStatus('Cell Tower not spawned in this build.'); break; }
        const ct = world.cellTower.pos;
        const con = world.cellTower.consolePos || ct;
        safeTeleport({ x: ct.x, y: world.cellTower.deckY || 14.0, z: ct.z }, { x: con.x, y: (world.cellTower.deckY || 14.0) + 1.1, z: con.z });
        setStatus(`Teleported onto ${world.cellTower.siteLabel || 'Cell'} Tower top uplink deck.`);
        break;
      }
      case 'm-upload-start': {
        if (!ensurePlayContext() || !H.startTowerUpload) return;
        if (world && world.cellTower && player && player.pos.y < (world.cellTower.deckY || 14.0) - 1.5) {
          const ct = world.cellTower.pos;
          const con = world.cellTower.consolePos || ct;
          safeTeleport({ x: ct.x, y: world.cellTower.deckY || 14.0, z: ct.z }, { x: con.x, y: (world.cellTower.deckY || 14.0) + 1.1, z: con.z });
        }
        H.startTowerUpload(false);
        setStatus('Teleported atop tower & started 50s Uplink (only Siren Head remains active)!');
        break;
      }
      case 'm-upload-finish': {
        if (!ensurePlayContext() || !H.startTowerUpload) return;
        H.startTowerUpload(true);
        const hasAdr = !!(world && world.cellTower && world.cellTower.grantsAdrenaline);
        setStatus(`Upload finished -> 30s BERSERK Evacuation (${hasAdr ? 'N. Gate Adrenaline + ' : 'No Adrenaline, '}blackout + white car)!`);
        break;
      }
      case 'm-evac-set10':
        if (!ensurePlayContext() || !H.setEvacTimer) return;
        H.setEvacTimer(10);
        setStatus('Evacuation timer set to 10.0s!');
        break;
      case 'm-evac-set30':
      case 'm-evac-set120':
        if (!ensurePlayContext() || !H.setEvacTimer) return;
        H.setEvacTimer(30);
        setStatus('Evacuation timer reset to 30.0s.');
        break;
      case 'm-evac-freeze': {
        if (!ensurePlayContext() || !H.toggleEvacFreeze) return;
        const fr = H.toggleEvacFreeze();
        setStatus(fr ? 'Evacuation countdown FROZEN.' : 'Evacuation countdown RESUMED.');
        break;
      }
      case 'm-blackout': {
        if (!ensurePlayContext() || !H.setStreetlightBlackout) return;
        const mode = H.setStreetlightBlackout(arg || 'normal');
        setStatus(`Streetlights set to ${String(mode).toUpperCase()}.`);
        break;
      }
      case 'm-evac-car': {
        if (!ensurePlayContext() || !H.setEvacCarActive) return;
        const ms = H.getMissionState ? H.getMissionState() : { evacCarActive: false };
        const on = H.setEvacCarActive(!ms.evacCarActive);
        setStatus(on ? 'White-highlighted Evacuation Car ACTIVATED at South Gate.' : 'Evacuation Car hidden.');
        break;
      }
      case 'm-tp-evac-car': {
        if (!ensurePlayContext() || !world || !world.evacCar) { setStatus('Evacuation Car unavailable.'); break; }
        const ep = world.evacCar.pos;
        safeTeleport({ x: ep.x - 2.6, y: 0, z: ep.z + 4.5 }, ep);
        setStatus('Teleported near White Evacuation Car at South Gate.');
        break;
      }
      case 'm-shockwave':
        if (!ensurePlayContext() || !H.pulseBerserkShockwave) return;
        H.pulseBerserkShockwave(1.4);
        setStatus('Triggered Berserk Chromatic Shockwave pulse!');
        break;
      case 'm-reset':
        if (!ensurePlayContext() || !H.resetMission) return;
        H.resetMission();
        setStatus('Extended mission state reset to Phase 1.');
        break;

      case 'w-repair-fences':
        if (!ensurePlayContext() || !world || !world.fences) return;
        if (world.repairFences) {
          world.repairFences();
        } else {
          world.fences.forEach(f => {
            f.broken = false;
            f.mesh.visible = true;
            f.mesh.position.copy(f.basePos);
            f.mesh.rotation.copy(f.baseRot);
            if (f.collider) f.collider.disabled = false;
          });
        }
        setStatus('All perimeter fences repaired.');
        break;
      case 'w-smash-bldg': {
        if (!ensurePlayContext() || !world || !world.buildings) return;
        const cands = world.buildings.filter(b => !b.hasEvidence && !b.smashed);
        if (!cands.length) { setStatus('No non-evidence buildings left to smash.'); break; }
        cands.sort((a, b) => Math.hypot(a.cx - player.pos.x, a.cz - player.pos.z) - Math.hypot(b.cx - player.pos.x, b.cz - player.pos.z));
        const b = cands[0];
        const dir = { x: Math.sin(siren ? siren.yaw : 0), z: Math.cos(siren ? siren.yaw : 0) };
        if (world.smashBuilding(b, new V3(b.cx, 0, b.cz), dir)) {
          LO.audio.buildingSmash && LO.audio.buildingSmash(new V3(b.cx, 0, b.cz));
          const d = Math.hypot(b.cx - player.pos.x, b.cz - player.pos.z);
          if (d < 120) player.shake = Math.max(player.shake, Math.max(0.4, 1.2 * (1 - d / 120)));
          if (d < 100) player.triggerDizzy(Math.max(0.45, 1.1 * (1 - d / 100)));
          setStatus('Smashed nearest non-evidence building!');
        }
        break;
      }
      case 'w-restore-bldgs':
        if (!ensurePlayContext() || !world || !world.buildings) return;
        world.buildings.forEach(b => { if (b.smashed && b.restore) b.restore(); });
        setStatus('Restored all smashed buildings.');
        break;
      case 'w-scatter-birds':
        if (!ensurePlayContext()) return;
        if (H.scatterBirds && H.scatterBirds()) setStatus('Scattered nearby perched birds!');
        else setStatus('No perched birds nearby to scatter.');
        break;
      case 'w-break-fences': {
        if (!ensurePlayContext()) return;
        const cnt = H.breakAllFences ? H.breakAllFences() : 0;
        setStatus(`Broke ${cnt} perimeter fence section${cnt === 1 ? '' : 's'}.`);
        break;
      }
      case 'w-smash-all': {
        if (!ensurePlayContext()) return;
        const cnt = H.smashAllBuildings ? H.smashAllBuildings() : 0;
        setStatus(`Smashed ${cnt} non-evidence building${cnt === 1 ? '' : 's'}.`);
        break;
      }
      case 'w-disable-hides': {
        if (!ensurePlayContext()) return;
        const cnt = H.setHideSpotsDisabled ? H.setHideSpotsDisabled(true) : 0;
        setStatus(`Disabled ${cnt} hiding spot${cnt === 1 ? '' : 's'}.`);
        break;
      }
      case 'w-enable-hides': {
        if (!ensurePlayContext()) return;
        const cnt = H.setHideSpotsDisabled ? H.setHideSpotsDisabled(false) : 0;
        setStatus(`Restored ${cnt} hiding spot${cnt === 1 ? '' : 's'}.`);
        break;
      }
      case 'w-time-add': {
        if (!ensurePlayContext()) return;
        const sec = parseFloat(arg) || 60;
        if (H.advanceGameTime) H.advanceGameTime(sec);
        setStatus(`Advanced match clock & ambush timers by +${sec}s.`);
        break;
      }
      case 'w-wind':
        admin.windOverride = H.setWindOverride ? H.setWindOverride(arg) : (arg || 'normal');
        setStatus(`Wind / Atmosphere override: ${admin.windOverride.toUpperCase()}`);
        break;
      case 'w-storm-peak':
        if (!ensurePlayContext() || !H.forceStorm) return;
        H.forceStorm('peak');
        if (H.strikeLightning) H.strikeLightning();
        setStatus('Forced PEAK RAINSTORM + lightning bolt (noise masked -45%)!');
        break;
      case 'w-storm-calm':
        if (!ensurePlayContext() || !H.forceStorm) return;
        H.forceStorm('calm');
        setStatus('Cleared storm to CALM night sky.');
        break;
      case 'w-storm-bolt':
        if (!ensurePlayContext() || !H.strikeLightning) return;
        H.strikeLightning();
        setStatus('Struck lightning bolt & queued directional thunder!');
        break;
      case 'tp-coords':
        if (!ensurePlayContext()) return;
        if (H.teleportTo && H.teleportTo(admin.tpX, admin.tpY, admin.tpZ)) {
          setStatus(`Teleported to (${Number(admin.tpX) || 0}, ${Number(admin.tpY) || 0}, ${Number(admin.tpZ) || 0}).`);
        }
        break;
      case 'dbg-clear-replay':
        if (H.clearReplay) H.clearReplay();
        setStatus('Cleared saved match replay buffer.');
        break;

      // ---- Hazards ----
      case 'haz-tp': {
        if (!ensurePlayContext()) return;
        const haz = H.getHazards && H.getHazards();
        if (!haz || !haz.list || !haz.list.length) { setStatus('Hazards not spawned.'); break; }
        const matches = haz.list.filter(h => h.type === arg);
        if (!matches.length) { setStatus(`No ${arg} hazards found in this world.`); break; }
        matches.sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z));
        const pick = matches[0];
        const baseY = pick.pos.y > 1.5 ? pick.pos.y : 0;
        safeTeleport({ x: pick.pos.x + 2.7, y: baseY, z: pick.pos.z + 2.7 }, pick.pos);
        setStatus(`Teleported near ${pick.label}.`);
        break;
      }
      case 'haz-disarm-traps': {
        if (!ensurePlayContext()) return;
        const haz = H.getHazards && H.getHazards();
        const n = haz && haz.disarmAllTraps ? haz.disarmAllTraps() : 0;
        setStatus(`Disarmed ${n} bear trap${n === 1 ? '' : 's'}.`);
        break;
      }
      case 'haz-reset-tin': {
        if (!ensurePlayContext()) return;
        const haz = H.getHazards && H.getHazards();
        const n = haz && haz.resetTin ? haz.resetTin() : 0;
        setStatus(`Restored ${n} tin debris pile${n === 1 ? '' : 's'}.`);
        break;
      }
      case 'haz-reset-all': {
        if (!ensurePlayContext()) return;
        const haz = H.getHazards && H.getHazards();
        if (haz && haz.reset) haz.reset();
        setStatus('All hazards reset to active/initial state.');
        break;
      }

      case 'timescale':
        admin.timeScale = parseFloat(arg) || 1;
        setStatus(`Time scale set to ${admin.timeScale}x`);
        break;

      case 'speedmult':
        admin.speedMult = parseFloat(arg) || 1;
        setStatus(`Player speed multiplier set to ${admin.speedMult}x`);
        break;

      // ---- Test Death Screens ----
      case 'die':
        if (!ensurePlayContext()) return;
        H.triggerDeath(arg || 'siren');
        return;

      // ---- Anti-Cheat Simulation (never counts against admin) ----
      case 'ac-test': {
        if (!H || !H.testAntiCheatStep) {
          setStatus('Anti-cheat test bridge unavailable.');
          break;
        }
        const res = H.testAntiCheatStep(arg);
        if (res && res.msg) setStatus(res.msg);
        if (Number(arg) === 4 && res && res.ok) return;
        break;
      }
      case 'ac-test-clear': {
        if (H && H.clearAntiCheatTest) H.clearAntiCheatTest();
        setStatus('Cleared anti-cheat simulation preview (0 heat, no penalties).');
        break;
      }
    }
    if (statusMsg && act !== 'ac-test' && act !== 'ac-test-clear' && H && H.addLocalAdminLog) {
      H.addLocalAdminLog({
        category: 'LOCAL',
        action: String(act || 'ACTION').toUpperCase(),
        actor: (LO.Net && LO.Net.localName) ? LO.Net.localName : 'Admin',
        target: arg !== undefined && arg !== null ? String(arg) : 'Local',
        detail: statusMsg,
      });
    }
    renderBody();
    refreshLiveUI();
    syncDebugVisuals();
  }

  function toggleFlag(key) {
    const H = host();
    admin[key] = !admin[key];
    if ((key === 'fullbright' || key === 'noFog') && H) H.applyAdminLighting();
    if (key === 'showFps') {
      LO.Settings && LO.Settings.set('showFps', !LO.settings.showFps);
      admin.showFps = !!LO.settings.showFps;
    }
    if (key === 'dbgSiren' || key === 'dbgEvidence' || key === 'dbgHideSpots' || key === 'dbgHazards' || key === 'dbgPlayers' || key === 'dbgHighlightEntities' || key === 'dbgObjectives') syncDebugVisuals();
    if (H && H.addLocalAdminLog) {
      const valNow = key === 'showFps' ? !!(LO.settings && LO.settings.showFps) : !!admin[key];
      H.addLocalAdminLog({
        category: 'LOCAL',
        action: 'TOGGLE',
        actor: (LO.Net && LO.Net.localName) ? LO.Net.localName : 'Admin',
        target: String(key),
        detail: `Set ${key} -> ${valNow ? 'ON' : 'OFF'}`,
      });
    }
    renderBody();
    refreshLiveUI();
  }

  // ---------------- Rendering ----------------
  function btn(label, act, arg, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'adm-btn' + (cls ? ' ' + cls : '');
    b.textContent = label;
    b.onclick = () => { LO.audio && LO.audio.click(true); doAction(act, arg); };
    return b;
  }

  function toggleBtn(label, key, note) {
    const b = document.createElement('button');
    b.type = 'button';
    const on = key === 'showFps' ? !!LO.settings.showFps : !!admin[key];
    b.className = 'adm-toggle' + (on ? ' on' : '');
    b.innerHTML = `<span>${label}${note ? `<small>${note}</small>` : ''}</span><b>${on ? 'ON' : 'OFF'}</b>`;
    b.onclick = () => { LO.audio && LO.audio.click(true); toggleFlag(key); };
    return b;
  }

  function group(title, elList) {
    const card = document.createElement('div');
    card.className = 'adm-card';
    const h = document.createElement('div');
    h.className = 'adm-card-title';
    h.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'adm-grid';
    elList.forEach(el => grid.appendChild(el));
    card.append(h, grid);
    return card;
  }

  function renderBody() {
    const body = $('adm-body');
    if (!body) return;
    body.innerHTML = '';

    document.querySelectorAll('#adm-tabs button').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === admin.activeTab);
    });
    const fw = $('adm-freeze-btn');
    if (fw) {
      fw.classList.toggle('on', admin.freezeWhenOpen);
      fw.textContent = admin.freezeWhenOpen ? 'FREEZE WHEN OPEN: ON' : 'FREEZE WHEN OPEN: OFF';
    }

    const H = host();
    if (!inRun() && admin.activeTab !== 'multiplayer' && admin.activeTab !== 'logs' && admin.activeTab !== 'anticheat') {
      const banner = document.createElement('div');
      banner.className = 'adm-banner';
      const txt = document.createElement('span');
      txt.textContent = 'Currently on Title / Outside Play — start immediately to test entities & teleports.';
      banner.append(txt, btn('START PLAY (SKIP INTRO)', 'start-play', null, 'primary'));
      body.appendChild(banner);
    }

    if (admin.activeTab === 'entities') {
      const ev285 = H && H.getEntitiesV285 ? H.getEntitiesV285() : null;
      const evSum = ev285 && ev285.getSummary ? ev285.getSummary() : null;

      body.appendChild(group('ENTITY VISIBILITY & GLOBAL OVERRIDES', [
        toggleBtn('Highlight All Active Entities (Red)', 'dbgHighlightEntities', 'Crimson X-ray outline & beacons on active threats'),
        toggleBtn('Freeze All Entities', 'freezeAllEntities', 'Pauses Siren, Moths, Ambushers & Forest AI'),
        toggleBtn('Chaos Mode (Max Aggro)', 'chaosMode', '100% anger + 2.5x spawn & ambush rate'),
        toggleBtn('Ignore Player / No Catch', 'sirenIgnore', 'Allows watching AI safely'),
      ]));

      body.appendChild(group('THE FAST ONE (PHENOMENON-242)', [
        btn('Spawn Breach Now', 'fo-spawn', null, 'danger'),
        btn('Skip Telegraph -> Chase', 'fo-chase'),
        btn('Force Distant Exit', 'fo-exit'),
        btn('Finish / Despawn', 'fo-despawn'),
        btn('Set Timer = 3s', 'fo-timer3'),
        btn('Trigger Random Ambush', 'fo-rand-ambush', null, 'danger'),
        toggleBtn('Disable Fast One', 'noFastOne'),
      ]));

      body.appendChild(group('THE SNEAKY ONE (PHENOMENON-241)', [
        btn('Ambush Behind Now', 'sn-spawn', null, 'danger'),
        btn('Banish / Vanish Now', 'sn-vanish'),
        btn('Set Timer = 5s', 'sn-timer5'),
        toggleBtn('Disable Sneaky One', 'noSneaky'),
      ]));

      body.appendChild(group('SIREN HEAD (PHENOMENON-240)', [
        btn('State: Wander', 'sh-wander'),
        btn('State: Investigate Here', 'sh-investigate'),
        btn('State: Breach Far Fence', 'sh-breach-far'),
        btn('State: Search Here', 'sh-search'),
        btn('State: Hunt Me', 'sh-hunt', null, 'danger'),
        btn('Trigger Echo Ping', 'sh-echo'),
        btn('TP ~35m Front (Street)', 'sh-tp-near'),
        btn('TP Far Corner', 'sh-tp-far'),
        btn('Anger -> 0%', 'sh-anger-0'),
        btn('Anger -> 100%', 'sh-anger-100'),
        btn('Toggle Berserk Mode', 'sh-berserk', null, 'danger'),
        btn('Test 0.1s Timeout Jumpscare -> Kick', 'sh-berserk-timeout', null, 'danger'),
        toggleBtn('Freeze Siren AI', 'sirenFreeze'),
      ]));

      const shSpdCard = document.createElement('div');
      shSpdCard.className = 'adm-card';
      const shSpdH = document.createElement('div');
      shSpdH.className = 'adm-card-title';
      shSpdH.textContent = 'SIREN HEAD SPEED MULTIPLIER';
      const shSpdRow = document.createElement('div');
      shSpdRow.className = 'adm-row-pills';
      [0.5, 1, 1.5, 2.5].forEach(v => {
        shSpdRow.appendChild(btn(v + 'x', 'sh-speedmult', v, admin.sirenSpeedMult === v ? 'active' : ''));
      });
      shSpdCard.append(shSpdH, shSpdRow);
      body.appendChild(shSpdCard);

      body.appendChild(group('THE MOTHS · SILENT ONE · TENANT · EXPOSURE', [
        btn('Shriek Nearest Moth', 'moth-shriek'),
        btn('Reset All Moths', 'moth-reset'),
        toggleBtn('Disable Moth Shrieks', 'noMoths'),
        btn('Silent One: Warn (22s)', 'silent-warn'),
        btn('Silent One: Attack (31s)', 'silent-atk', null, 'danger'),
        btn('Silent One: Clear (0s)', 'silent-clear'),
        toggleBtn('Disable Silent One', 'noSilent'),
        btn('Tenant: Max Agitation', 'tenant-max', null, 'danger'),
        btn('Tenant: Reset (0s)', 'tenant-clear'),
        btn('Tenant: Blind Flash', 'tenant-blind'),
        toggleBtn('Disable Tenant', 'noTenant'),
        btn('Exposure: Viewfinder (5s)', 'expo-show'),
        btn('Exposure: Pre-Lunge (9.5s)', 'expo-lunge', null, 'danger'),
        btn('Exposure: Clear', 'expo-clear'),
        toggleBtn('Disable Exposure', 'noExposure'),
      ]));

      const v285Banner = document.createElement('div');
      v285Banner.className = 'adm-banner';
      const v285Txt = document.createElement('span');
      v285Txt.textContent = evSum
        ? `v2.8.5 LIVE — Hound:${String(evSum.houndState).toUpperCase()} · Mimic:${String(evSum.mimicState).toUpperCase()} · False Pines:${evSum.timberAwake}/${evSum.timberCount} · Snares:${evSum.snaresArmed}/${evSum.snaresTotal} · Crows:${evSum.flocksReady}/${evSum.flocksTotal}`
        : 'v2.8.5 Forest & Paranoia entities spawn during active play.';
      v285Banner.appendChild(v285Txt);
      body.appendChild(v285Banner);

      body.appendChild(group('THE TRAILHOUND (PHENOMENON-246)', [
        btn('Spawn Scent-Lock', 'v285-hound', null, 'danger'),
        btn('Force Backtrack Lunge', 'v285-hound-lunge', null, 'danger'),
        btn('Force Siren-Flee', 'v285-hound-flee'),
        btn('TP Near Trailhound', 'v285-hound-tp'),
        btn('Dismiss / Cooldown', 'v285-hound-clear'),
        toggleBtn('Disable Trailhound', 'noTrailhound', 'Blocks scent-lock ambushes'),
      ]));

      body.appendChild(group('THE MIMIC (PHENOMENON-255)', [
        btn('Spawn Gaze Pull', 'v285-mimic', null, 'danger'),
        btn('Emit Voice / Click Decoy', 'v285-mimic-decoy'),
        btn('Force Enrage Surge', 'v285-mimic-surge', null, 'danger'),
        btn('TP Facing Mimic', 'v285-mimic-tp'),
        btn('Dismiss / Cooldown', 'v285-mimic-clear'),
        toggleBtn('Disable The Mimic', 'noMimic', 'Blocks co-op voice/flashlight decoys'),
      ]));

      body.appendChild(group('THE TIMBER MIMIC (FALSE PINE)', [
        btn('Awaken Nearest False Pine', 'v285-timber', null, 'danger'),
        btn('Awaken All False Pines', 'v285-timber-all', null, 'danger'),
        btn('TP Facing False Pine', 'v285-timber-tp'),
        btn('Reset All to Dormant', 'v285-timber-clear'),
        toggleBtn('Disable Timber Mimics', 'noTimber', 'Keeps False Pines harmless'),
      ]));

      body.appendChild(group('THE ROOT-SNARE & CARRION FLOCK', [
        btn('TP Nearest Root-Snare', 'v285-snare-tp'),
        btn('Snap & Pin Player (2.6s)', 'v285-snare-pin', null, 'danger'),
        btn('Reset All Root-Snares', 'v285-snare-reset'),
        toggleBtn('Disable Root-Snares', 'noRootSnare', 'Disables ground vine traps'),
        btn('TP Nearest Carrion Flock', 'v285-crow-tp'),
        btn('Startle Flock + Alert Siren', 'v285-crow-startle', null, 'danger'),
        btn('Restore All Flocks', 'v285-crow-reset'),
        toggleBtn('Disable Carrion Flocks', 'noCrowFlock', 'Disables crow roost alerts'),
      ]));
    } else if (admin.activeTab === 'hazards') {
      const haz = H && H.getHazards && H.getHazards();
      const sum = haz && haz.getSummary ? haz.getSummary() : null;
      const summaryNote = sum
        ? `Powerlines:${sum.powerline} · Traps:${sum.beartrapActive}/${sum.beartrap} · Steam:${sum.steam} · Glass:${sum.glass} · Boards:${sum.floorboard} · Tin:${sum.tinIntact}/${sum.tindebris}`
        : 'Hazards spawn during active play.';
      const banner = document.createElement('div');
      banner.className = 'adm-banner';
      const txt = document.createElement('span');
      txt.textContent = summaryNote;
      banner.append(txt);
      body.appendChild(banner);

      body.appendChild(group('HAZARD TOGGLES & VISUALS', [
        toggleBtn('Disable All Hazards', 'noHazards', 'Master switch for all 6 types'),
        toggleBtn('Disable Power Lines', 'noPowerlines', 'Street puddle shock arcs'),
        toggleBtn('Disable Bear Traps', 'noBearTraps', 'Forest trail traps + slow'),
        toggleBtn('Disable Steam Leaks', 'noSteam', 'Alley pipe bursts'),
        toggleBtn('Disable Noise Hazards', 'noNoiseHazards', 'Glass, boards, tin piles'),
        toggleBtn('Show Hazard Beacons', 'dbgHazards', 'Floating diamonds above hazards'),
      ]));

      body.appendChild(group('TELEPORT TO NEAREST HAZARD', [
        btn('Nearest Power Line', 'haz-tp', 'powerline'),
        btn('Nearest Bear Trap', 'haz-tp', 'beartrap'),
        btn('Nearest Steam Leak', 'haz-tp', 'steam'),
        btn('Nearest Broken Glass', 'haz-tp', 'glass'),
        btn('Nearest Creak Boards', 'haz-tp', 'floorboard'),
        btn('Nearest Tin Debris', 'haz-tp', 'tindebris'),
      ]));

      body.appendChild(group('HAZARD STATE ACTIONS', [
        btn('Disarm All Bear Traps', 'haz-disarm-traps'),
        btn('Restore Tin Debris', 'haz-reset-tin'),
        btn('Reset All Hazards', 'haz-reset-all', null, 'primary'),
        btn('Clear Bear Trap Slow', 'p-clear-slow'),
      ]));

      body.appendChild(group('TEST HAZARD DEATH TAPES', [
        btn('Die: Power Line (Zap)', 'die', 'powerline', 'danger'),
        btn('Die: Bear Trap (Jaws)', 'die', 'beartrap', 'danger'),
        btn('Die: Steam Leak (Scald)', 'die', 'steam', 'danger'),
      ]));
    } else if (admin.activeTab === 'player') {
      body.appendChild(group('SURVIVAL & UTILITY CHEATS', [
        toggleBtn('God Mode (Invincible)', 'god', 'Blocks all damage & catches'),
        toggleBtn('Infinite Stamina', 'infStamina', 'No exhaustion or winded'),
        toggleBtn('Infinite Battery', 'infBattery', 'Also free Tenant blinds'),
        toggleBtn('Zero Noise (0m)', 'zeroNoise', 'Silent sprint / jump / light'),
        toggleBtn('Noclip / Fly Mode', 'noclip', 'Space up · C/Ctrl down'),
        toggleBtn('Fullbright + Clear Fog', 'fullbright', 'Bright night inspection'),
        toggleBtn('Night Vision / Flash Boost', 'flashBoost', '2.4x beam + long range'),
        toggleBtn('Infinite Rocks', 'infRocks', 'Never run out of rocks'),
        toggleBtn('No Fall Damage', 'noFallDamage', 'Drop from any height safely'),
        toggleBtn('Super Jump (2x)', 'superJump', 'High roof & fence hops'),
      ]));

      body.appendChild(group('METERS & STATUS EFFECTS', [
        btn('Heal 100 HP', 'p-heal', null, 'primary'),
        btn('Damage -25 HP', 'p-dmg'),
        btn('Refill Stamina', 'p-stamina'),
        btn('Refill Battery 100%', 'p-battery'),
        btn('Give Max Survival Items', 'p-items-max', null, 'primary'),
        btn('Give Max Rocks', 'p-rocks'),
        btn('Trigger Adrenaline', 'p-adrenaline'),
        btn('Reset Adr. Cooldown', 'p-adrenaline-cd'),
        btn('Apply Winded (5s)', 'p-winded'),
        btn('Clear Slow / Pin / Static', 'p-clear-slow'),
        btn('Test Dizzy + Shake', 'p-dizzy'),
        btn('Give Town Map', 'p-give-map', null, 'primary'),
      ]));

      const plNow = H && H.getPlayer && H.getPlayer();
      const gearTitle = plNow
        ? `CHALLENGE GEAR & GADGETS · NVG:${plNow.hasNvg ? (plNow.nvgOn ? 'ON' : 'READY') : 'NONE'} · TRK:${plNow.hasTracker ? ((plNow.trackerCd || 0) > 0 ? Math.ceil(plNow.trackerCd) + 's' : 'READY') : 'LOCKED'} · ADR SHOTS:${plNow.adrenalineShots || 0}`
        : 'CHALLENGE GEAR & GADGETS';
      body.appendChild(group(gearTitle, [
        btn('Give NVG Crate Item', 'p-give-nvg', null, 'primary'),
        btn('Toggle NVG Vision', 'p-toggle-nvg'),
        btn('Reset NVG Flash CD [V]', 'p-nvg-flash-cd'),
        btn('Ping Motion Tracker [5]', 'p-tracker-ping', null, 'primary'),
        btn('Give +1 Adrenaline Shot [6]', 'p-give-adr-shot', null, 'primary'),
        btn('Unlock All 6 Gear (QA)', 'p-unlock-gear', null, 'danger'),
      ]));

      const speedCard = document.createElement('div');
      speedCard.className = 'adm-card';
      const sh = document.createElement('div');
      sh.className = 'adm-card-title';
      sh.textContent = 'MOVEMENT SPEED MULTIPLIER';
      const sg = document.createElement('div');
      sg.className = 'adm-row-pills';
      [0.5, 1, 1.5, 2.5, 4, 6, 8].forEach(v => {
        const b = btn(v + 'x', 'speedmult', v, admin.speedMult === v ? 'active' : '');
        sg.appendChild(b);
      });
      speedCard.append(sh, sg);
      body.appendChild(speedCard);

      const tpCard = document.createElement('div');
      tpCard.className = 'adm-card';
      const tph = document.createElement('div');
      tph.className = 'adm-card-title';
      tph.textContent = 'TELEPORT TO COORDINATES';
      const tpRow = document.createElement('div');
      tpRow.className = 'adm-input-row';
      const makeCoord = (lbl, key) => {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'adm-input adm-coord-input';
        inp.placeholder = lbl;
        inp.value = String(admin[key] || 0);
        inp.oninput = () => { admin[key] = parseFloat(inp.value) || 0; };
        return inp;
      };
      const curPlayer = H && H.getPlayer && H.getPlayer();
      if (curPlayer && curPlayer.pos && admin.tpX === 0 && admin.tpY === 0 && admin.tpZ === 0) {
        admin.tpX = Math.round(curPlayer.pos.x);
        admin.tpY = Math.round(curPlayer.pos.y);
        admin.tpZ = Math.round(curPlayer.pos.z);
      }
      tpRow.append(
        makeCoord('X', 'tpX'),
        makeCoord('Y', 'tpY'),
        makeCoord('Z', 'tpZ'),
        btn('Teleport to Coords', 'tp-coords', null, 'primary')
      );
      tpCard.append(tph, tpRow);
      body.appendChild(tpCard);
    } else if (admin.activeTab === 'world') {
      const world = H && H.getWorld();
      const evCard = document.createElement('div');
      evCard.className = 'adm-card';
      const eh = document.createElement('div');
      eh.className = 'adm-card-title';
      eh.textContent = 'EVIDENCE CHECKLIST & TELEPORTS';
      const eList = document.createElement('div');
      eList.className = 'adm-ev-list';
      if (world && world.evidence && world.evidence.length) {
        world.evidence.forEach((ev, idx) => {
          const row = document.createElement('div');
          row.className = 'adm-ev-row' + (ev.found ? ' found' : '');
          const name = document.createElement('span');
          name.textContent = `${ev.found ? '✓ ' : '• '}${ev.name}`;
          const ctrls = document.createElement('div');
          ctrls.className = 'adm-ev-ctrls';
          ctrls.appendChild(btn('TP', 'ev-tp', idx));
          if (!ev.found) ctrls.appendChild(btn('Mark Found', 'ev-mark', idx));
          row.append(name, ctrls);
          eList.appendChild(row);
        });
      } else {
        const empty = document.createElement('div');
        empty.className = 'adm-muted';
        empty.textContent = 'No world evidence loaded.';
        eList.appendChild(empty);
      }
      const bulk = document.createElement('div');
      bulk.className = 'adm-grid';
      bulk.style.marginTop = '10px';
      bulk.append(
        btn('Collect 4 / 5', 'ev-4'),
        btn('Collect 5 / 5 (Unlock / Queue)', 'ev-all', null, 'primary'),
        btn('Trigger Neutral Ending', 'ev-ending', null, 'primary'),
        btn('Trigger Bad Ending (Terminated)', 'ev-ending-secret', null, 'danger'),
        btn('Trigger True Ending (Stabilized)', 'ev-ending-true', null, 'primary'),
        btn('TP: Basement Key (2F)', 'tp-basement-key'),
        btn('TP: Secret Basement Door', 'tp-basement-door'),
        btn('Reset Evidence', 'ev-reset'),
        btn('Unlock Hint Now', 'ev-hint')
      );
      evCard.append(eh, eList, bulk);
      body.appendChild(evCard);

      const ms = H && H.getMissionState ? H.getMissionState() : null;
      const msCard = document.createElement('div');
      msCard.className = 'adm-card';
      const mh = document.createElement('div');
      mh.className = 'adm-card-title';
      mh.textContent = ms
        ? `v2.9.0 MISSION LOOP — ${String(ms.phase).toUpperCase()} · GEN ${ms.gensCount}/3 · FUEL ${ms.fuelCans}/3 · DISH ${ms.dishInstalled ? 'INSTALLED' : (ms.dishTaken ? 'CARRIED' : 'ROOF')} · EVAC ${Math.ceil(ms.evacTimer)}s`
        : 'v2.9.0 MISSION LOOP (POWER · CELL TOWER · 30s EVACUATION)';
      const mGrid = document.createElement('div');
      mGrid.className = 'adm-grid';
      mGrid.append(
        btn('Give +1 Fuel Can', 'm-give-fuel', null, 'primary'),
        btn('TP Red Fuel Can', 'm-tp-fuel'),
        btn('TP Satellite Dish (Roof)', 'm-tp-dish'),
        btn('Give Satellite Dish', 'm-give-dish', null, 'primary'),
        btn('Install Dish on Tower', 'm-install-dish', null, 'primary'),
        btn('Power Next Generator', 'm-gen-one', null, 'primary'),
        btn('Power All 3 Generators', 'm-gen-all', null, 'primary'),
        btn('TP Nearest Generator', 'm-tp-gen'),
        btn('TP Cell Tower Ladder', 'm-tp-tower'),
        btn('TP Cell Tower Deck', 'm-tp-tower-top'),
        btn('Start 50s Uplink Now', 'm-upload-start', null, 'danger'),
        btn('Skip Upload -> Berserk Evac!', 'm-upload-finish', null, 'danger'),
        btn('Override Tower (BAD ENDING)', 'ev-ending-secret', null, 'danger'),
        btn('Evac Timer -> 10s', 'm-evac-set10', null, 'danger'),
        btn('Evac Timer -> 30s', 'm-evac-set30'),
        btn(ms && ms.evacFrozen ? 'Unfreeze Evac Clock' : 'Freeze Evac Clock', 'm-evac-freeze'),
        btn(ms && ms.evacCarActive ? 'Hide White Evac Car' : 'Spawn White Evac Car', 'm-evac-car', null, 'primary'),
        btn('TP White Evac Car', 'm-tp-evac-car'),
        btn('Streetlights: Normal', 'm-blackout', 'normal'),
        btn('Streetlights: Strobing', 'm-blackout', 'berserk'),
        btn('Streetlights: Blackout', 'm-blackout', 'dead', 'danger'),
        btn('Pulse Shockwave + Chroma', 'm-shockwave', null, 'danger'),
        btn('Trigger 0.1s Timeout Kick', 'sh-berserk-timeout', null, 'danger'),
        btn('Reset Mission State', 'm-reset')
      );
      msCard.append(mh, mGrid);
      body.appendChild(msCard);

      body.appendChild(group('LANDMARK TELEPORTS', [
        btn('Spawn Car', 'tp-spawn'),
        btn('Sheriff\'s Station', 'tp-sheriff'),
        btn('Fire Lookout Tower', 'tp-lookout'),
        btn('Center Crossroads', 'tp-center'),
        btn('Nearest Hiding Spot', 'tp-hide'),
        btn('Nearest Exterior Dumpster', 'tp-dumpster'),
        btn('Farthest Perimeter Fence', 'tp-fence'),
        btn('Wall Map Location', 'tp-wallmap'),
        btn('South Gate Roadblock', 'v285-gate'),
        btn('Trigger Water Tower Morse', 'v285-morse'),
      ]));

      body.appendChild(group('WORLD & PROPS', [
        btn('Repair All Fences', 'w-repair-fences'),
        btn('Break All Fences', 'w-break-fences', null, 'danger'),
        btn('Smash Nearest Building', 'w-smash-bldg'),
        btn('Smash All Non-Ev Buildings', 'w-smash-all', null, 'danger'),
        btn('Restore Smashed Buildings', 'w-restore-bldgs'),
        btn('Disable All Hiding Spots', 'w-disable-hides'),
        btn('Restore All Hiding Spots', 'w-enable-hides'),
        btn('Scatter Nearby Birds', 'w-scatter-birds'),
        btn('Time +60s', 'w-time-add', 60),
        btn('Time +5m', 'w-time-add', 300),
        btn('Restart Run (Skip Intro)', 'restart-run'),
        btn('Quit To Title', 'go-title'),
      ]));

      const stormLive = H && H.getStormState ? H.getStormState() : null;
      const stormLbl = stormLive
        ? `DYNAMIC STORM & WEATHER — ${String(stormLive.phase).toUpperCase()} · RAIN ${Math.round((stormLive.rain || 0) * 100)}% · NOISE MASK -${Math.round((1 - (stormLive.muffle || 1)) * 100)}%`
        : 'DYNAMIC STORM & WEATHER CONTROL';
      body.appendChild(group(stormLbl, [
        btn('Force Peak Rainstorm', 'w-storm-peak', null, 'primary'),
        btn('Strike Lightning Bolt', 'w-storm-bolt', null, 'danger'),
        btn('Clear Storm to Calm', 'w-storm-calm'),
      ]));

      const windCard = document.createElement('div');
      windCard.className = 'adm-card';
      const wh = document.createElement('div');
      wh.className = 'adm-card-title';
      wh.textContent = 'WIND / ATMOSPHERE OVERRIDE';
      const wg = document.createElement('div');
      wg.className = 'adm-row-pills';
      const curWind = H && H.getWindOverride ? H.getWindOverride() : admin.windOverride;
      [['Normal', 'normal'], ['Dead Calm', 'still'], ['Gale', 'gale']].forEach(([lbl, val]) => {
        wg.appendChild(btn(lbl, 'w-wind', val, curWind === val ? 'active' : ''));
      });
      windCard.append(wh, wg);
      body.appendChild(windCard);

      const tsCard = document.createElement('div');
      tsCard.className = 'adm-card';
      const th = document.createElement('div');
      th.className = 'adm-card-title';
      th.textContent = 'SIMULATION TIME SCALE';
      const tg = document.createElement('div');
      tg.className = 'adm-row-pills';
      [0.25, 0.5, 1, 2].forEach(v => {
        tg.appendChild(btn(v + 'x', 'timescale', v, admin.timeScale === v ? 'active' : ''));
      });
      tsCard.append(th, tg);
      body.appendChild(tsCard);
    } else if (admin.activeTab === 'debug') {
      const rend = H && H.getRenderer && H.getRenderer();
      const world = H && H.getWorld && H.getWorld();
      const haz = H && H.getHazards && H.getHazards();
      const player = H && H.getPlayer && H.getPlayer();
      const siren = H && H.getSiren && H.getSiren();
      const moths = H && H.getMoths && H.getMoths();
      const info = rend && rend.info ? rend.info : null;
      const perfCard = document.createElement('div');
      perfCard.className = 'adm-card';
      const ph = document.createElement('div');
      ph.className = 'adm-card-title';
      ph.textContent = 'LIVE PERF & PARTS TELEMETRY';
      const pBody = document.createElement('div');
      pBody.className = 'adm-muted';
      pBody.style.lineHeight = '1.55';
      pBody.innerHTML = info
        ? `Draw Calls: <b>${info.render.calls}</b> · Triangles: <b>${info.render.triangles.toLocaleString()}</b> · Geometries: <b>${info.memory.geometries}</b> · Textures: <b>${info.memory.textures}</b><br>` +
          `Tree Colliders: <b>${world && world.treeColliders ? world.treeColliders.length : 0}</b> · Occluders: <b>${world && world.occluders ? world.occluders.length : 0}</b> · Birds: <b>${world && world.birds ? world.birds.length : 0}</b> · Hazards: <b>${haz && haz.list ? haz.list.length : 0}</b>`
        : 'Renderer telemetry unavailable.';
      perfCard.append(ph, pBody);
      body.appendChild(perfCard);

      // Live distances card
      const distCard = document.createElement('div');
      distCard.className = 'adm-card';
      const dh = document.createElement('div');
      dh.className = 'adm-card-title';
      dh.textContent = 'LIVE DISTANCES & WORLD TELEMETRY';
      const dBody = document.createElement('div');
      dBody.className = 'adm-muted';
      dBody.style.lineHeight = '1.55';
      const ev285 = H && H.getEntitiesV285 && H.getEntitiesV285();
      let shDist = '-', mothDist = '-', evDist = '-', hideDist = '-', houndDist = '-', mimicDist = '-', timberDist = '-';
      if (player && player.pos) {
        if (siren && siren.pos) shDist = Math.round(Math.hypot(siren.pos.x - player.pos.x, siren.pos.z - player.pos.z)) + 'm';
        if (moths && Array.isArray(moths.moths)) {
          let best = Infinity;
          moths.moths.forEach(m => {
            if (m && m.active && m.g && m.g.position) best = Math.min(best, m.g.position.distanceTo(player.pos));
          });
          if (best < Infinity) mothDist = Math.round(best) + 'm';
        }
        if (world && Array.isArray(world.evidence)) {
          let best = Infinity;
          world.evidence.forEach(ev => {
            if (ev && !ev.found && ev.pos) best = Math.min(best, Math.hypot(ev.pos.x - player.pos.x, ev.pos.z - player.pos.z));
          });
          if (best < Infinity) evDist = Math.round(best) + 'm';
        }
        if (world && Array.isArray(world.hideSpots)) {
          let best = Infinity;
          world.hideSpots.forEach(sp => {
            if (sp && !sp.disabled && sp.pos) best = Math.min(best, Math.hypot(sp.pos.x - player.pos.x, sp.pos.z - player.pos.z));
          });
          if (best < Infinity) hideDist = Math.round(best) + 'm';
        }
        if (ev285) {
          if (ev285.hound && ev285.hound.state !== 'cooldown') houndDist = Math.round(ev285.hound.pos.distanceTo(player.pos)) + 'm';
          if (ev285.mimic && ev285.mimic.state !== 'cooldown') mimicDist = Math.round(ev285.mimic.pos.distanceTo(player.pos)) + 'm';
          if (Array.isArray(ev285.timbers) && ev285.timbers.length) {
            let best = Infinity;
            ev285.timbers.forEach(t => { if (t && t.pos) best = Math.min(best, t.pos.distanceTo(player.pos)); });
            if (best < Infinity) timberDist = Math.round(best) + 'm';
          }
        }
      }
      const repCnt = H && H.getReplayCount ? H.getReplayCount() : 0;
      const evSum = ev285 && ev285.getSummary ? ev285.getSummary() : null;
      const stDbg = H && H.getStormState ? H.getStormState() : null;
      const stormDbgTxt = stDbg
        ? `Phase: <b>${String(stDbg.phase).toUpperCase()}</b> · Rain: <b>${Math.round((stDbg.rain || 0) * 100)}%</b> · Noise Mask: <b>-${Math.round((1 - (stDbg.muffle || 1)) * 100)}%</b>`
        : '-';
      dBody.innerHTML =
        `Siren Head: <b>${shDist}</b> · Nearest Moth: <b>${mothDist}</b> · Nearest Evidence: <b>${evDist}</b> · Nearest Hide Spot: <b>${hideDist}</b><br>` +
        `Trailhound: <b>${evSum ? String(evSum.houndState).toUpperCase() : '-'} (${houndDist})</b> · Mimic: <b>${evSum ? String(evSum.mimicState).toUpperCase() : '-'} (${mimicDist})</b> · False Pine: <b>${timberDist}</b><br>` +
        `Storm: ${stormDbgTxt} · Replay Buffer: <b>${repCnt}</b> frames`;
      distCard.append(dh, dBody);
      body.appendChild(distCard);

      body.appendChild(group('3D DEBUG OVERLAYS & STATS', [
        toggleBtn('Highlight All Active Entities (Red)', 'dbgHighlightEntities', 'Crimson X-ray wireframe & sky beacons'),
        toggleBtn('Siren Head Path & Target', 'dbgSiren', 'Red line + target sphere'),
        toggleBtn('Unfound Evidence Beams', 'dbgEvidence', 'Tall cyan beacons'),
        toggleBtn('Objective Beacons', 'dbgObjectives', 'Fuel cans, Generators, Cell Tower & Evac Car'),
        toggleBtn('Hiding Spot Markers', 'dbgHideSpots', 'Blue dumpster · Green locker'),
        toggleBtn('Hazard Beacons', 'dbgHazards', 'Color-coded diamonds above hazards'),
        toggleBtn('Teammate Beacons (Co-op)', 'dbgPlayers', 'Tall colored pillars over squad'),
        toggleBtn('Freeze Bird Flocks', 'dbgFreezeBirds', 'Stops bird scatter & flapping'),
        toggleBtn('Disable Scene Fog', 'noFog', 'Clear long-distance visibility'),
        toggleBtn('Show FPS Counter', 'showFps'),
        btn('Clear Saved Replay', 'dbg-clear-replay'),
      ]));

      body.appendChild(group('TEST DEATH SCREENS & CRT TAPES', [
        btn('Die: Siren Head', 'die', 'siren', 'danger'),
        btn('Die: The Fast One', 'die', 'fastone', 'danger'),
        btn('Die: The Sneaky One', 'die', 'sneaky', 'danger'),
        btn('Die: The Silent One', 'die', 'silent', 'danger'),
        btn('Die: The Tenant', 'die', 'tenant', 'danger'),
        btn('Die: The Moths', 'die', 'moth', 'danger'),
        btn('Die: The Exposure', 'die', 'exposure', 'danger'),
        btn('Die: Power Line', 'die', 'powerline', 'danger'),
        btn('Die: Bear Trap', 'die', 'beartrap', 'danger'),
        btn('Die: Steam Leak', 'die', 'steam', 'danger'),
        btn('Die: Fall Damage', 'die', 'fall', 'danger'),
        btn('Die: The Trailhound', 'die', 'trailhound', 'danger'),
        btn('Die: The Mimic', 'die', 'mimic', 'danger'),
        btn('Die: Timber Mimic', 'die', 'timber', 'danger'),
        btn('Die: Root-Snare', 'die', 'rootsnare', 'danger'),
        btn('Die: Carrion Flock', 'die', 'crowflock', 'danger'),
      ]));

      const acCard = document.createElement('div');
      acCard.className = 'adm-card';
      const ach = document.createElement('div');
      ach.className = 'adm-card-title';
      ach.textContent = 'TEST ANTI-CHEAT (SIMULATION — NO PENALTY)';
      const acInfo = document.createElement('div');
      acInfo.className = 'adm-muted';
      acInfo.style.lineHeight = '1.5';
      acInfo.style.marginBottom = '8px';
      const acSt = (H && H.getAntiCheatStatus) ? H.getAntiCheatStatus() : { exempt: false, heat: 0 };
      acInfo.innerHTML =
        `Status: <b>${acSt.exempt ? 'EXEMPT (Verified Admin)' : 'ACTIVE'}</b> · Real Heat: <b>${(Number(acSt.heat) || 0).toFixed(1)} / 6.5</b><br>` +
        `Running these previews never adds heat, never logs a violation, and never kicks or bans you.`;
      const acGrid = document.createElement('div');
      acGrid.className = 'adm-grid';
      acGrid.append(
        btn('Step 1: Soft Fix Notice', 'ac-test', 1),
        btn('Step 2: Warning Banner', 'ac-test', 2),
        btn('Step 3: 5s Penalty Preview', 'ac-test', 3),
        btn('Step 4: 0.1s Timeout Kick', 'ac-test', 4, 'danger'),
        btn('Clear Simulation Preview', 'ac-test-clear')
      );
      acCard.append(ach, acInfo, acGrid);
      body.appendChild(acCard);
    } else if (admin.activeTab === 'multiplayer') {
      const Net = LO.Net;
      const inCoop = !!(Net && Net.isCoop && Net.isCoop());
      const runCmd = (cmd, targetId, extra, label) => {
        if (!H || !H.sendAdminCommand) {
          setStatus('Multiplayer command bridge unavailable.');
          return;
        }
        const ok = H.sendAdminCommand(cmd, targetId || 'all', extra);
        if (ok) {
          setStatus(label || `Sent "${cmd}" to ${targetId || 'all'}.`);
          setTimeout(() => { if (admin.open && admin.activeTab === 'multiplayer') renderBody(); }, 80);
        } else {
          setStatus('Command blocked (must be connected in Co-op with verified Admin session).');
        }
      };

      if (inCoop && Net.roomCode) {
        const curBanner = document.createElement('div');
        curBanner.className = 'adm-banner';
        const curTxt = document.createElement('span');
        curTxt.textContent = `Current Match ID: ${Net.roomCode} (${Net.isHost() ? 'HOST' : 'CLIENT'}${Net.localHiddenAdmin ? ' · HIDDEN SPECTATOR' : ''}${Net.globalMute ? ' · GLOBAL MUTE ON' : ''})`;
        const curCopy = document.createElement('button');
        curCopy.type = 'button';
        curCopy.className = 'adm-btn';
        curCopy.textContent = 'Copy Match ID';
        curCopy.onclick = () => {
          LO.audio && LO.audio.click(true);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(Net.roomCode).catch(() => {});
          }
          setStatus(`Copied Match ID: ${Net.roomCode}`);
        };
        curBanner.append(curTxt, curCopy);
        body.appendChild(curBanner);
      }

      const bannedList = (H && H.getBanList) ? H.getBanList() : ((Net && Net.getBanList) ? Net.getBanList() : []);
      const bannedCnt = bannedList.length || (H && H.getBannedCount ? H.getBannedCount() : 0);

      // ---- Sub-tabs inside MULTIPLAYER section ----
      const subBar = document.createElement('div');
      subBar.className = 'adm-subtabs';
      const mkSubTab = (id, label) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'adm-subtab' + (admin.mpSubTab === id ? ' active' : '');
        b.textContent = label;
        b.onclick = () => {
          LO.audio && LO.audio.click(true);
          admin.mpSubTab = id;
          if (id === 'bans' && inCoop && H && H.sendAdminCommand) {
            H.sendAdminCommand('request_bans', 'all', null);
          } else if (id === 'squad' && inCoop && H && H.sendAdminCommand) {
            H.sendAdminCommand('request_autokick', 'all', null);
          }
          renderBody();
        };
        return b;
      };
      subBar.append(
        mkSubTab('squad', 'SQUAD & CONTROLS'),
        mkSubTab('bans', `BANS (${bannedCnt})`)
      );
      body.appendChild(subBar);

      if (admin.mpSubTab === 'bans') {
        const banCard = document.createElement('div');
        banCard.className = 'adm-card';
        const bHead = document.createElement('div');
        bHead.className = 'adm-sess-head';
        const bTitle = document.createElement('div');
        bTitle.className = 'adm-card-title';
        bTitle.style.marginBottom = '0';
        bTitle.style.borderBottom = 'none';
        bTitle.style.paddingBottom = '0';
        bTitle.textContent = `BANNED IP / SESSION IDS (${bannedCnt})`;

        const bCtrls = document.createElement('div');
        bCtrls.style.display = 'flex';
        bCtrls.style.gap = '6px';
        const unbanAllBtn = document.createElement('button');
        unbanAllBtn.type = 'button';
        unbanAllBtn.className = 'adm-btn danger';
        unbanAllBtn.textContent = `Unban All (${bannedCnt})`;
        unbanAllBtn.disabled = !inCoop || bannedCnt === 0;
        unbanAllBtn.onclick = () => {
          LO.audio && LO.audio.click(true);
          runCmd('unban_all', 'all', null, 'Cleared all room bans.');
        };
        bCtrls.appendChild(unbanAllBtn);
        bHead.append(bTitle, bCtrls);
        banCard.appendChild(bHead);

        // Manual IP / Session ID ban bar
        const mRow = document.createElement('div');
        mRow.className = 'adm-input-row';
        mRow.style.marginBottom = '10px';
        const mIdInp = document.createElement('input');
        mIdInp.type = 'text';
        mIdInp.maxLength = 64;
        mIdInp.className = 'adm-input';
        mIdInp.placeholder = 'Ban IP or Session ID (e.g. 203.0.113.5 or SES-...)';
        mIdInp.value = admin.manualBanInput || '';
        mIdInp.oninput = () => { admin.manualBanInput = mIdInp.value; };
        const mReasonInp = document.createElement('input');
        mReasonInp.type = 'text';
        mReasonInp.maxLength = 80;
        mReasonInp.className = 'adm-input';
        mReasonInp.placeholder = 'Reason (optional)';
        mReasonInp.value = admin.manualBanReason || '';
        mReasonInp.oninput = () => { admin.manualBanReason = mReasonInp.value; };
        const mBanBtn = document.createElement('button');
        mBanBtn.type = 'button';
        mBanBtn.className = 'adm-btn danger';
        mBanBtn.textContent = 'Add Ban';
        mBanBtn.disabled = !inCoop;
        mBanBtn.onclick = () => {
          LO.audio && LO.audio.click(true);
          const target = String(mIdInp.value || '').trim();
          if (!target) { setStatus('Enter an IP or Session ID to ban.'); return; }
          const reason = String(mReasonInp.value || '').trim() || 'Banned by Admin.';
          admin.manualBanInput = '';
          admin.manualBanReason = '';
          mIdInp.value = '';
          mReasonInp.value = '';
          runCmd('ban_manual', 'all', { target, reason }, `Added ban for ${target}.`);
        };
        mRow.append(mIdInp, mReasonInp, mBanBtn);
        banCard.appendChild(mRow);

        const bList = document.createElement('div');
        bList.className = 'adm-ban-list';
        if (!inCoop) {
          const msg = document.createElement('div');
          msg.className = 'adm-muted';
          msg.textContent = 'Host or join a Co-op room as verified Admin to manage session & IP bans.';
          bList.appendChild(msg);
        } else if (!bannedList.length) {
          const emp = document.createElement('div');
          emp.className = 'adm-muted';
          emp.textContent = 'No banned IP or Session IDs in this room.';
          bList.appendChild(emp);
        } else {
          bannedList.forEach(entry => {
            const row = document.createElement('div');
            row.className = 'adm-ban-row';

            const info = document.createElement('div');
            info.className = 'adm-ban-info';

            const top = document.createElement('div');
            top.className = 'adm-ban-top';
            const idBadge = document.createElement('span');
            idBadge.className = 'adm-ban-id';
            idBadge.textContent = entry.ip || entry.sessionId || entry.peerId || entry.key || 'UNKNOWN';
            const nameEl = document.createElement('span');
            nameEl.className = 'adm-player-name';
            nameEl.textContent = entry.name || 'Banned User';
            top.append(idBadge, nameEl);

            const meta = document.createElement('div');
            meta.className = 'adm-ban-meta';
            const parts = [];
            if (entry.sessionId && entry.sessionId !== entry.ip) parts.push(`Session: ${entry.sessionId}`);
            if (entry.peerId && entry.peerId !== entry.sessionId) parts.push(`Peer: ${entry.peerId}`);
            if (entry.ip) parts.push(`IP: ${entry.ip}`);
            if (entry.reason) parts.push(`Reason: ${entry.reason}`);
            if (entry.bannedAt) {
              const dtStr = new Date(entry.bannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
              parts.push(`At ${dtStr}`);
            }
            meta.textContent = parts.join(' · ') || 'Active Room Ban';
            info.append(top, meta);

            const unbanBtn = document.createElement('button');
            unbanBtn.type = 'button';
            unbanBtn.className = 'adm-btn primary';
            unbanBtn.textContent = 'Unban';
            unbanBtn.onclick = () => {
              LO.audio && LO.audio.click(true);
              runCmd('unban_entry', 'all', { key: entry.key }, `Unbanned ${entry.name || entry.key}.`);
            };

            row.append(info, unbanBtn);
            bList.appendChild(row);
          });
        }
        banCard.appendChild(bList);
        body.appendChild(banCard);
      } else {
      // ---- Global Voice & Squad Director Controls ----
      const dirCard = document.createElement('div');
      dirCard.className = 'adm-card';
      const dirH = document.createElement('div');
      dirH.className = 'adm-card-title';
      dirH.textContent = 'GLOBAL VOICE & SQUAD DIRECTOR';

      const gmOn = !!(Net && Net.globalMute);
      const gmBtn = document.createElement('button');
      gmBtn.type = 'button';
      gmBtn.className = 'adm-toggle adm-global-mute' + (gmOn ? ' on' : '');
      gmBtn.style.width = '100%';
      gmBtn.style.marginBottom = '8px';
      const gmLabel = document.createElement('span');
      const gmMain = document.createTextNode('Global Mute (Override All Microphones)');
      const gmNote = document.createElement('small');
      gmNote.textContent = gmOn ? 'All player microphones are currently silenced by Admin' : 'Click to mute and lock all players\' microphones';
      gmLabel.append(gmMain, gmNote);
      const gmState = document.createElement('b');
      gmState.textContent = gmOn ? 'ON' : 'OFF';
      gmBtn.append(gmLabel, gmState);
      gmBtn.disabled = !inCoop;
      gmBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        const next = !gmOn;
        runCmd('global_mute', 'all', { muted: next }, next ? 'Global Mute ENABLED — all mics silenced.' : 'Global Mute DISABLED — players may unmute.');
      };

      const dirGrid = document.createElement('div');
      dirGrid.className = 'adm-grid';
      const mkDirBtn = (label, cls, fn, disabled) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'adm-btn' + (cls ? ' ' + cls : '');
        b.textContent = label;
        b.disabled = !!disabled;
        b.onclick = () => { LO.audio && LO.audio.click(true); fn(); };
        return b;
      };
      dirGrid.append(
        mkDirBtn('Revive All', 'primary', () => runCmd('revive', 'all', { atSender: true }, 'Revived all players.'), !inCoop),
        mkDirBtn('Heal All', 'primary', () => runCmd('heal', 'all', null, 'Healed all players to 100 HP.'), !inCoop),
        mkDirBtn('Bring All Here', '', () => runCmd('bring', 'all', null, 'Teleported squad to your position.'), !inCoop),
        mkDirBtn('Eject All Hiding', '', () => runCmd('eject_hide', 'all', null, 'Ejected all players from hiding spots.'), !inCoop),
        mkDirBtn(admin.adminFreezeAllClients ? 'Unfreeze All' : 'Freeze All', '', () => {
          admin.adminFreezeAllClients = !admin.adminFreezeAllClients;
          runCmd('freeze', 'all', { frozen: admin.adminFreezeAllClients }, admin.adminFreezeAllClients ? 'Froze all players.' : 'Unfroze all players.');
        }, !inCoop),
        mkDirBtn('Give Map (All)', '', () => runCmd('give_map', 'all', null, 'Granted Town Map to squad.'), !inCoop),
        mkDirBtn('Force Start Match', 'primary', () => runCmd('start_match', 'all', null, 'Force-starting match...'), !inCoop || !!(Net && Net.inGame)),
        mkDirBtn('Skip Cutscene', '', () => runCmd('skip_cutscene', 'all', null, 'Skipped opening cutscene for squad.'), !inCoop),
        mkDirBtn('Force Neutral Ending', 'primary', () => runCmd('force_ending', 'all', null, 'Triggered Neutral Ending sequence for squad.'), !inCoop || !(Net && Net.inGame)),
        mkDirBtn('Force Bad Ending', 'danger', () => runCmd('force_ending', 'all', { endingType: 'secret_override' }, 'Triggered BAD ENDING (Signal Terminated) for squad!'), !inCoop || !(Net && Net.inGame)),
        mkDirBtn('Force True Ending', 'primary', () => runCmd('force_ending', 'all', { endingType: 'signal_stabilized' }, 'Triggered TRUE ENDING (Signal Stabilized) for squad!'), !inCoop || !(Net && Net.inGame)),
        mkDirBtn('Force Team Wipe', 'danger', () => runCmd('force_wipe', 'all', null, 'Triggered squad wipe!'), !inCoop || !(Net && Net.inGame)),
        mkDirBtn(`Unban All (${bannedCnt})`, '', () => runCmd('unban_all', 'all', null, 'Cleared room ban list.'), !inCoop || bannedCnt === 0)
      );
      dirCard.append(dirH, gmBtn, dirGrid);
      body.appendChild(dirCard);

      // ---- Active 3-Strike Chat Filter Violations (read-only when strikes exist) ----
      const akState = (H && H.getAutoKickState)
        ? H.getAutoKickState()
        : ((Net && Net.getAutoKickState) ? Net.getAutoKickState() : { strikes: [] });
      const akStrikes = (akState && Array.isArray(akState.strikes)) ? akState.strikes : [];
      if (inCoop && akStrikes.length > 0) {
        const akCard = document.createElement('div');
        akCard.className = 'adm-card';
        const akHead = document.createElement('div');
        akHead.className = 'adm-sess-head';
        const akTitle = document.createElement('div');
        akTitle.className = 'adm-card-title';
        akTitle.style.marginBottom = '0';
        akTitle.style.borderBottom = 'none';
        akTitle.style.paddingBottom = '0';
        akTitle.textContent = `CHAT FILTER STRIKES (${akStrikes.length} · 3-STRIKE AUTO-KICK)`;
        const akClrAllBtn = document.createElement('button');
        akClrAllBtn.type = 'button';
        akClrAllBtn.className = 'adm-btn danger';
        akClrAllBtn.textContent = `Clear All Strikes (${akStrikes.length})`;
        akClrAllBtn.onclick = () => {
          LO.audio && LO.audio.click(true);
          runCmd('clear_strikes', 'all', {}, 'Cleared all chat filter strikes.');
        };
        akHead.append(akTitle, akClrAllBtn);
        const sWrap = document.createElement('div');
        sWrap.className = 'adm-strike-list';
        akStrikes.forEach(st => {
          const sRow = document.createElement('div');
          sRow.className = 'adm-strike-row';
          const sInfo = document.createElement('div');
          sInfo.className = 'adm-strike-info';
          const sName = document.createElement('span');
          sName.className = 'adm-player-name';
          sName.textContent = st.name || st.peerId || 'Investigator';
          const sDetail = document.createElement('span');
          sDetail.className = 'adm-muted';
          sDetail.textContent = `Strikes: ${st.count || 0}/3${st.kicked ? ' [AUTO-KICKED]' : ''}${st.lastTerm ? ` · Matched "${st.lastTerm}"` : ''}`;
          sInfo.append(sName, sDetail);
          const clrBtn = document.createElement('button');
          clrBtn.type = 'button';
          clrBtn.className = 'adm-mini-btn';
          clrBtn.textContent = 'Clear';
          clrBtn.onclick = () => {
            LO.audio && LO.audio.click(true);
            runCmd('clear_strikes', 'all', { key: st.key }, `Cleared chat strikes for ${st.name || st.key}.`);
          };
          sRow.append(sInfo, clrBtn);
          sWrap.appendChild(sRow);
        });
        akCard.append(akHead, sWrap);
        body.appendChild(akCard);
      }

      // ---- Connected Players Roster with Kick / Ban / Mute / Moderation ----
      if (inCoop) {
        const squad = H && H.getSquadSnapshot ? H.getSquadSnapshot() : [];
        const pCard = document.createElement('div');
        pCard.className = 'adm-card';
        const pHead = document.createElement('div');
        pHead.className = 'adm-card-title';
        pHead.textContent = `CONNECTED PLAYERS IN ROOM (${squad.length})`;
        pCard.appendChild(pHead);

        const pList = document.createElement('div');
        pList.className = 'adm-player-list';
        if (!squad.length) {
          const emp = document.createElement('div');
          emp.className = 'adm-muted';
          emp.textContent = 'No visible players in room (only hidden spectator).';
          pList.appendChild(emp);
        } else {
          squad.forEach(pl => {
            const row = document.createElement('div');
            row.className = 'adm-player-row' + (!pl.alive ? ' dead' : '');

            const headRow = document.createElement('div');
            headRow.className = 'adm-player-head';

            const left = document.createElement('div');
            left.className = 'adm-player-ident';
            const dot = document.createElement('span');
            dot.className = 'adm-player-dot';
            dot.style.background = pl.color || '#4a78a8';
            const nm = document.createElement('span');
            nm.className = 'adm-player-name';
            nm.textContent = pl.name || 'Investigator';
            left.append(dot, nm);

            const tags = [];
            if (pl.isHost) tags.push('HOST');
            if (pl.isMe) tags.push('YOU');
            if (pl.left) tags.push('LEFT');
            else if (!pl.alive) tags.push('DEAD');
            else if (pl.hidden) tags.push('HIDDEN');
            if (pl.frozen) tags.push('FROZEN');
            if (typeof pl.speedMult === 'number' && Math.abs(pl.speedMult - 1) > 0.05) tags.push(`${pl.speedMult}x SPD`);
            if (pl.blind) tags.push('BLIND');
            if (pl.inverted) tags.push('INVERT');
            if (pl.god) tags.push('GOD');
            if (pl.adminMuted || gmOn) tags.push('ADMIN MUTE');
            if (tags.length) {
              const tagEl = document.createElement('span');
              tagEl.className = 'adm-player-tags';
              tagEl.textContent = tags.map(t => `[${t}]`).join(' ');
              left.appendChild(tagEl);
            }

            const stats = document.createElement('div');
            stats.className = 'adm-player-stats';
            const micLabel = !pl.hasMic ? 'NO MIC' : (pl.speaking ? 'TALK' : ((pl.muted || pl.adminMuted || gmOn) ? 'MUTED' : 'LIVE'));
            const pingLabel = pl.isHost ? 'HOST' : (typeof pl.ping === 'number' ? `${pl.ping}ms` : '--ms');
            stats.textContent = `${pl.health} HP · ${pingLabel} · ${micLabel}`;

            headRow.append(left, stats);

            const acts = document.createElement('div');
            acts.className = 'adm-player-actions';
            const mkMini = (label, cls, fn, disabled) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'adm-mini-btn' + (cls ? ' ' + cls : '');
              b.textContent = label;
              b.disabled = !!disabled;
              b.onclick = () => { LO.audio && LO.audio.click(true); fn(); };
              return b;
            };

            const isSelectedTgt = admin.mpTargetId === pl.id;
            acts.append(
              mkMini(isSelectedTgt ? 'Targeted ✓' : 'Select', isSelectedTgt ? 'active' : '', () => {
                admin.mpTargetId = isSelectedTgt ? 'all' : pl.id;
                renderBody();
              }, pl.left),
              mkMini('Teleport', 'primary', () => {
                const res = H && H.teleportToPlayerCamera ? H.teleportToPlayerCamera(pl.id) : null;
                if (inCoop && !pl.isMe && H && H.sendAdminCommand) {
                  H.sendAdminCommand('tp_to', pl.id, { cameraOnly: !(res && res.mode === 'player') });
                } else if (pl.isMe && H && H.addLocalAdminLog && res && res.pos) {
                  H.addLocalAdminLog({
                    category: 'SQUAD',
                    action: 'TELEPORT',
                    actor: (Net && Net.localName) || 'Admin',
                    target: pl.name || 'Self',
                    detail: `Warped camera to ${pl.name} (${res.pos.x.toFixed(1)}, ${res.pos.y.toFixed(1)}, ${res.pos.z.toFixed(1)})`,
                  });
                }
                const pTxt = res && res.pos ? ` (${res.pos.x.toFixed(1)}, ${res.pos.y.toFixed(1)}, ${res.pos.z.toFixed(1)})` : '';
                setStatus(`Teleported camera to ${pl.name}${pTxt}.`);
                refreshLiveUI();
                setTimeout(() => { if (admin.open && admin.activeTab === 'multiplayer') renderBody(); }, 80);
              }, pl.left)
            );
            if (!pl.isMe) {
              acts.append(
                mkMini('Bring', '', () => runCmd('bring', pl.id, null, `Brought ${pl.name} to you.`), pl.left),
                mkMini('Spectate', '', () => {
                  if (H && H.spectatePlayer && H.spectatePlayer(pl.id)) {
                    if (H.addLocalAdminLog) {
                      H.addLocalAdminLog({
                        category: 'SQUAD',
                        action: 'SPECTATE',
                        actor: (Net && Net.localName) || 'Admin',
                        target: pl.name || pl.id,
                        detail: `Attached spectator camera to ${pl.name}`,
                      });
                    }
                    admin.closePanel(true);
                    setStatus(`Spectating ${pl.name}.`);
                  }
                }, pl.left || !pl.alive)
              );
            }
            const isSlowed = typeof pl.speedMult === 'number' && pl.speedMult < 0.9;
            acts.append(
              mkMini('Heal', 'primary', () => runCmd('heal', pl.id, null, `Healed ${pl.name}.`), pl.left),
              mkMini('Dmg -25', '', () => runCmd('dmg', pl.id, { amount: 25, force: true }, `Damaged ${pl.name} (-25 HP).`), pl.left || !pl.alive),
              mkMini('Kill', 'danger', () => runCmd('kill', pl.id, { cause: 'siren' }, `Killed ${pl.name}.`), pl.left || !pl.alive),
              mkMini('Revive', 'primary', () => runCmd('revive', pl.id, { atSender: true }, `Revived ${pl.name}.`), pl.left),
              mkMini(isSlowed ? 'Speed 1x' : 'Slow 0.3x', isSlowed ? 'active' : '', () => runCmd('set_speed', pl.id, { mult: isSlowed ? 1 : 0.3 }, `${isSlowed ? 'Restored speed for' : 'Slowed'} ${pl.name}.`), pl.left),
              mkMini('Loud SFX', 'danger', () => runCmd('loud_noise', pl.id, { preset: 'jumpscare', cause: 'siren' }, `Blasted loud jumpscare noise at ${pl.name}!`), pl.left),
              mkMini('Eject', '', () => runCmd('eject_hide', pl.id, null, `Ejected ${pl.name} from hide spot.`), pl.left),
              mkMini(pl.frozen ? 'Unfreeze' : 'Freeze', '', () => runCmd('freeze', pl.id, { frozen: !pl.frozen }, `${pl.frozen ? 'Unfroze' : 'Froze'} ${pl.name}.`), pl.left),
              mkMini(pl.adminMuted ? 'Unmute' : 'Mute', pl.adminMuted ? 'active' : '', () => runCmd('mute', pl.id, { muted: !pl.adminMuted }, `${pl.adminMuted ? 'Unmuted' : 'Muted'} ${pl.name}.`), pl.left)
            );
            if (!pl.isHost && !pl.isMe) {
              acts.append(
                mkMini('0.1s Kick', 'danger', () => runCmd('timeout_kick', pl.id, { reason: 'Timed out (0.1s Berserk Kick) by Admin.' }, `Triggered 0.1s timeout kick on ${pl.name}!`), pl.left),
                mkMini('Kick', 'danger', () => runCmd('kick', pl.id, { reason: 'Kicked from room by Admin.' }, `Kicked ${pl.name}.`), false),
                mkMini('Ban', 'danger', () => runCmd('ban', pl.id, { reason: 'Banned from room by Admin.' }, `Banned ${pl.name}.`), false)
              );
            }

            row.append(headRow, acts);
            pList.appendChild(row);
          });
        }
        pCard.appendChild(pList);
        body.appendChild(pCard);

        // ---- Overpowered Targeted & Squad Arsenal ----
        const activePlayers = squad.filter(pl => !pl.left);
        if (admin.mpTargetId !== 'all' && !activePlayers.some(pl => pl.id === admin.mpTargetId)) {
          admin.mpTargetId = 'all';
        }
        const selectedPl = admin.mpTargetId === 'all' ? null : activePlayers.find(pl => pl.id === admin.mpTargetId);
        const tgtId = selectedPl ? selectedPl.id : 'all';
        const tgtName = selectedPl ? (selectedPl.name || selectedPl.id) : 'All Players';
        const canKickSelected = selectedPl ? (!selectedPl.isHost && !selectedPl.isMe) : activePlayers.some(pl => !pl.isHost && !pl.isMe);
        const inMatch = !!(Net && Net.inGame);

        const opCard = document.createElement('div');
        opCard.className = 'adm-card';
        const opHead = document.createElement('div');
        opHead.className = 'adm-card-title';
        opHead.textContent = `OVERPOWERED TARGETED & SQUAD ARSENAL · TARGET: ${tgtName.toUpperCase()}`;
        opCard.appendChild(opHead);

        const tgtBar = document.createElement('div');
        tgtBar.className = 'adm-target-bar';
        const mkChip = (id, label, color) => {
          const ch = document.createElement('button');
          ch.type = 'button';
          ch.className = 'adm-target-chip' + (tgtId === id ? ' active' : '');
          if (color) {
            const d = document.createElement('span');
            d.className = 'adm-target-dot';
            d.style.background = color;
            ch.appendChild(d);
          }
          ch.appendChild(document.createTextNode(label));
          ch.onclick = () => { LO.audio && LO.audio.click(true); admin.mpTargetId = id; renderBody(); };
          return ch;
        };
        tgtBar.appendChild(mkChip('all', `ALL PLAYERS (${activePlayers.length})`, '#ff5555'));
        activePlayers.forEach(pl => {
          const hpTxt = pl.alive ? `${pl.health}HP` : 'DEAD';
          tgtBar.appendChild(mkChip(pl.id, `${pl.name || 'Player'} (${hpTxt})`, pl.color || '#4a78a8'));
        });
        opCard.appendChild(tgtBar);

        const mkSubLbl = txt => {
          const d = document.createElement('div');
          d.className = 'adm-subsect-lbl';
          d.textContent = txt;
          return d;
        };
        const mkOpGrid = btns => {
          const g = document.createElement('div');
          g.className = 'adm-grid';
          btns.forEach(b => g.appendChild(b));
          return g;
        };

        opCard.appendChild(mkSubLbl('LETHAL & KICKS (BYPASSES GOD MODE)'));
        opCard.appendChild(mkOpGrid([
          mkDirBtn('0.1s Timeout Kick', 'danger', () => runCmd('timeout_kick', tgtId, { reason: 'Timed out (0.1s Berserk Kick) by Admin.' }, `0.1s Timeout Kicked ${tgtName}!`), !canKickSelected),
          mkDirBtn('Global 0.1s Match Timeout', 'danger', () => runCmd('match_timeout', 'all', null, 'Triggered Global 0.1s Match Timeout!'), !inMatch),
          mkDirBtn('Kill: Siren Head', 'danger', () => runCmd('kill', tgtId, { cause: 'siren' }, `Killed ${tgtName} (Siren Head).`), !inMatch),
          mkDirBtn('Kill: The Mimic', 'danger', () => runCmd('kill', tgtId, { cause: 'mimic' }, `Killed ${tgtName} (Mimic).`), !inMatch),
          mkDirBtn('Kill: Trailhound', 'danger', () => runCmd('kill', tgtId, { cause: 'trailhound' }, `Killed ${tgtName} (Trailhound).`), !inMatch),
          mkDirBtn('Kill: Fast One', 'danger', () => runCmd('kill', tgtId, { cause: 'fastone' }, `Killed ${tgtName} (Fast One).`), !inMatch),
          mkDirBtn('Kill: Sneaky One', 'danger', () => runCmd('kill', tgtId, { cause: 'sneaky' }, `Killed ${tgtName} (Sneaky One).`), !inMatch),
          mkDirBtn('Kill: Timber', 'danger', () => runCmd('kill', tgtId, { cause: 'timber' }, `Killed ${tgtName} (Timber).`), !inMatch),
          mkDirBtn('Kill: Carrion Flock', 'danger', () => runCmd('kill', tgtId, { cause: 'crowflock' }, `Killed ${tgtName} (Carrion Flock).`), !inMatch),
          mkDirBtn('Kill: The Tenant', 'danger', () => runCmd('kill', tgtId, { cause: 'tenant' }, `Killed ${tgtName} (The Tenant).`), !inMatch),
          mkDirBtn('Kill: Powerline', 'danger', () => runCmd('kill', tgtId, { cause: 'powerline' }, `Killed ${tgtName} (Powerline).`), !inMatch),
          mkDirBtn('Set 1 HP', 'danger', () => runCmd('set_hp_one', tgtId, null, `Dropped ${tgtName} to 1 HP!`), !inMatch),
          mkDirBtn('Damage -50 HP', 'danger', () => runCmd('dmg', tgtId, { amount: 50, force: true }, `Dealt 50 DMG to ${tgtName}.`), !inMatch)
        ]));

        opCard.appendChild(mkSubLbl('SPEED, CONTROL & SIGHT MANIPULATION'));
        opCard.appendChild(mkOpGrid([
          mkDirBtn('Speed 0.15x (Crawl)', '', () => runCmd('set_speed', tgtId, { mult: 0.15 }, `Set ${tgtName} speed to 0.15x crawl.`), !inMatch),
          mkDirBtn('Speed 0.4x (Slow)', '', () => runCmd('set_speed', tgtId, { mult: 0.4 }, `Slowed ${tgtName} to 0.4x speed.`), !inMatch),
          mkDirBtn('Speed 1.0x (Normal)', 'primary', () => runCmd('set_speed', tgtId, { mult: 1 }, `Restored ${tgtName} speed to 1.0x.`), !inMatch),
          mkDirBtn('Speed 2.5x (Turbo)', 'primary', () => runCmd('set_speed', tgtId, { mult: 2.5 }, `Boosted ${tgtName} to 2.5x turbo.`), !inMatch),
          mkDirBtn('Speed 5.0x (Hyper)', 'primary', () => runCmd('set_speed', tgtId, { mult: 5 }, `Boosted ${tgtName} to 5.0x hyper!`), !inMatch),
          mkDirBtn('Invert WASD (12s)', 'danger', () => runCmd('invert_controls', tgtId, { duration: 12 }, `Inverted controls for ${tgtName} (12s).`), !inMatch),
          mkDirBtn('Restore WASD', '', () => runCmd('invert_controls', tgtId, { duration: 0 }, `Restored controls for ${tgtName}.`), !inMatch),
          mkDirBtn('Root-Snare Pin (6s)', 'danger', () => runCmd('root_pin', tgtId, { duration: 6 }, `Root-Snare pinned ${tgtName}!`), !inMatch),
          mkDirBtn('Drain Stamina (8s)', '', () => runCmd('drain_stamina', tgtId, { duration: 8 }, `Drained & winded ${tgtName}.`), !inMatch),
          mkDirBtn('Blackout Blind (6s)', 'danger', () => runCmd('blind', tgtId, { enabled: true, duration: 6 }, `Blackout blinded ${tgtName} (6s).`), !inMatch),
          mkDirBtn('Blackout Blind (Hold)', 'danger', () => runCmd('blind', tgtId, { enabled: true, duration: 0 }, `Blackout blinded ${tgtName}.`), !inMatch),
          mkDirBtn('Unblind', 'primary', () => runCmd('blind', tgtId, { enabled: false }, `Restored sight for ${tgtName}.`), !inMatch),
          mkDirBtn('Drain Battery 0%', '', () => runCmd('cut_lights', tgtId, { drainFull: true }, `Drained flashlight to 0% for ${tgtName}.`), !inMatch),
          mkDirBtn('Strip Map & Gear', 'danger', () => runCmd('strip_gear', tgtId, null, `Stripped map, rocks & light from ${tgtName}!`), !inMatch),
          mkDirBtn('Grant Adrenaline', 'primary', () => runCmd('adrenaline_boost', tgtId, { duration: 12 }, `Granted 12s Adrenaline to ${tgtName}.`), !inMatch),
          mkDirBtn('Grant God Mode', 'primary', () => runCmd('god_grant', tgtId, { enabled: true }, `Granted Invincibility to ${tgtName}.`), !inMatch),
          mkDirBtn('Revoke God Mode', '', () => runCmd('god_grant', tgtId, { enabled: false }, `Revoked Invincibility for ${tgtName}.`), !inMatch)
        ]));

        opCard.appendChild(mkSubLbl('LOUD NOISES & AUDIO HARASSMENT'));
        opCard.appendChild(mkOpGrid([
          mkDirBtn('BLAST: Siren Horn', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'siren_blare' }, `Blasted Siren Horn at ${tgtName}!`), false),
          mkDirBtn('BLAST: Death Scream', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'death_scream' }, `Blasted Death Scream at ${tgtName}!`), false),
          mkDirBtn('BLAST: Ear Ringing', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'ear_ringing' }, `Blasted Deafening Ring + Static at ${tgtName}!`), false),
          mkDirBtn('BLAST: Jumpscare', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'jumpscare', cause: 'siren' }, `Blasted Jumpscare Sting at ${tgtName}!`), false),
          mkDirBtn('BLAST: Mimic Screech', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'mimic_screech' }, `Blasted Mimic + Tenant Screech at ${tgtName}!`), false),
          mkDirBtn('85m Noise Beacon (12s)', 'danger', () => runCmd('loud_noise', tgtId, { preset: 'noise_beacon', duration: 12 }, `Activated 85m Noise Beacon on ${tgtName}!`), !inMatch)
        ]));

        opCard.appendChild(mkSubLbl('TARGETED MONSTER ASSAULTS & TELEPORTS'));
        opCard.appendChild(mkOpGrid([
          mkDirBtn('Send Siren Head -> Target', 'danger', () => runCmd('siren_hunt_target', tgtId, { warpClose: true }, `Warped Siren Head close & locked onto ${tgtName}!`), !inMatch),
          mkDirBtn('TP Target -> Siren Head', 'danger', () => runCmd('tp_to_siren', tgtId, null, `Dropped ${tgtName} right in front of Siren Head!`), !inMatch),
          mkDirBtn('Spawn Mimic -> Target', 'danger', () => runCmd('entity_attack', tgtId, { entity: 'mimic' }, `Spawned The Mimic on ${tgtName}!`), !inMatch),
          mkDirBtn('Spawn Trailhound -> Target', 'danger', () => runCmd('entity_attack', tgtId, { entity: 'trailhound' }, `Unleashed Trailhound on ${tgtName}!`), !inMatch),
          mkDirBtn('Send Fast One -> Target', 'danger', () => runCmd('entity_attack', tgtId, { entity: 'fastone' }, `Dispatched Fast One at ${tgtName}!`), !inMatch),
          mkDirBtn('Send Sneaky One -> Target', 'danger', () => runCmd('entity_attack', tgtId, { entity: 'sneaky' }, `Dispatched Sneaky One behind ${tgtName}!`), !inMatch),
          mkDirBtn('Spawn Timber -> Target', 'danger', () => runCmd('entity_attack', tgtId, { entity: 'timber' }, `Spawned Timber near ${tgtName}!`), !inMatch),
          mkDirBtn('Scatter Random TP', '', () => runCmd('scatter_tp', tgtId, null, `Randomly scattered ${tgtName} across town!`), !inMatch),
          mkDirBtn('Swap Places w/ Target', '', () => runCmd('swap_players', tgtId, null, `Swapped places with ${tgtName}!`), !inMatch || !selectedPl || selectedPl.isMe),
          mkDirBtn('Storm + Lightning Strike', '', () => runCmd('storm_burst', 'all', null, 'Summoned peak storm & close lightning strike!'), !inMatch)
        ]));
        body.appendChild(opCard);

        // ---- Announcements (Centered Screen Overlay Broadcast) ----
        const annCard = document.createElement('div');
        annCard.className = 'adm-card';
        const annH = document.createElement('div');
        annH.className = 'adm-card-title';
        annH.textContent = `ANNOUNCEMENTS (OVERLAY · TARGET: ${tgtName.toUpperCase()})`;

        const bcRow = document.createElement('div');
        bcRow.className = 'adm-input-row';
        const bcInp = document.createElement('input');
        bcInp.type = 'text';
        bcInp.maxLength = 140;
        bcInp.className = 'adm-input';
        bcInp.placeholder = `Broadcast announcement to ${tgtName}...`;
        bcInp.value = admin.broadcastText || '';
        bcInp.oninput = () => { admin.broadcastText = bcInp.value; };
        const bcBtn = document.createElement('button');
        bcBtn.type = 'button';
        bcBtn.className = 'adm-btn primary';
        bcBtn.textContent = 'Send Announcement';
        bcBtn.onclick = () => {
          LO.audio && LO.audio.click(true);
          const msg = String(bcInp.value || '').trim();
          if (!msg) { setStatus('Enter an announcement message first.'); return; }
          admin.broadcastText = '';
          bcInp.value = '';
          runCmd('announce', tgtId, { text: msg, durationMs: admin.announceDuration || 5500 }, `Announcement sent to ${tgtName}.`);
        };
        bcRow.append(bcInp, bcBtn);

        const durRow = document.createElement('div');
        durRow.className = 'adm-row-pills';
        durRow.style.marginTop = '7px';
        [[4000, '4s Display'], [5500, '6s Display'], [10000, '10s Display']].forEach(([ms, lbl]) => {
          const db = document.createElement('button');
          db.type = 'button';
          db.className = 'adm-mini-btn' + ((admin.announceDuration || 5500) === ms ? ' active' : '');
          db.textContent = lbl;
          db.onclick = () => { LO.audio && LO.audio.click(true); admin.announceDuration = ms; renderBody(); };
          durRow.appendChild(db);
        });
        [
          'Stay quiet — Siren Head nearby',
          'Prepare for Ambush!',
          'Regroup at Town Center',
        ].forEach(preset => {
          const pb = document.createElement('button');
          pb.type = 'button';
          pb.className = 'adm-mini-btn';
          pb.textContent = preset;
          pb.onclick = () => {
            LO.audio && LO.audio.click(true);
            runCmd('announce', tgtId, { text: preset, durationMs: admin.announceDuration || 5500 }, `Sent to ${tgtName}: "${preset}"`);
          };
          durRow.appendChild(pb);
        });
        annCard.append(annH, bcRow, durRow);
        body.appendChild(annCard);

        // ---- Remote Disruption ----
        const fxCard = document.createElement('div');
        fxCard.className = 'adm-card';
        const fxH = document.createElement('div');
        fxH.className = 'adm-card-title';
        fxH.textContent = 'SQUAD-WIDE DISRUPTION';
        const fxGrid = document.createElement('div');
        fxGrid.className = 'adm-grid';
        fxGrid.append(
          mkDirBtn('Hunt Squad (Siren)', 'danger', () => runCmd('hunt_all', 'all', null, 'Sent Siren Head hunting the squad!'), !inMatch),
          mkDirBtn('Fast One Wave', 'danger', () => runCmd('fast_wave', 'all', null, 'Triggered Fast One wave across squad!'), !inMatch),
          mkDirBtn('Sneaky Wave', 'danger', () => runCmd('sneaky_wave', 'all', null, 'Triggered Sneaky One wave!'), !inMatch),
          mkDirBtn('Cut Lights (15% Cap)', '', () => runCmd('cut_lights', tgtId, null, `Cut flashlights for ${tgtName}!`), !inMatch),
          mkDirBtn('Shake + Static', '', () => runCmd('global_shake', tgtId, null, `Triggered screen shake + static on ${tgtName}.`), !inMatch)
        );
        fxCard.append(fxH, fxGrid);
        body.appendChild(fxCard);
      }

      // ---- Quick Room Action & Active Sessions ----
      const card = document.createElement('div');
      card.className = 'adm-card';
      const head = document.createElement('div');
      head.className = 'adm-sess-head';
      const title = document.createElement('div');
      title.className = 'adm-card-title';
      title.style.marginBottom = '0';
      title.style.borderBottom = 'none';
      title.style.paddingBottom = '0';
      title.textContent = 'ACTIVE MULTIPLAYER SESSIONS';

      const ctrls = document.createElement('div');
      ctrls.style.display = 'flex';
      ctrls.style.flexWrap = 'wrap';
      ctrls.style.gap = '6px';
      ctrls.style.alignItems = 'center';

      const hiddenToggle = toggleBtn('Hidden Spectator Join', 'adminJoinHidden', 'Join invisibly without player slot');
      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'adm-btn primary';
      refreshBtn.textContent = admin.sessionsLoading ? 'Refreshing...' : 'Refresh';
      refreshBtn.disabled = !!admin.sessionsLoading;
      refreshBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        refreshSessions();
      };
      ctrls.append(hiddenToggle, refreshBtn);
      head.append(title, ctrls);
      card.appendChild(head);

      // Quick Room ID bar
      const qRow = document.createElement('div');
      qRow.className = 'adm-input-row';
      qRow.style.marginBottom = '8px';
      const qInp = document.createElement('input');
      qInp.type = 'text';
      qInp.maxLength = 5;
      qInp.className = 'adm-input adm-code-input';
      qInp.placeholder = 'ROOM CODE';
      qInp.value = admin.quickRoomCode || '';
      qInp.oninput = () => {
        qInp.value = qInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        admin.quickRoomCode = qInp.value;
      };
      const mkQuick = (label, cls, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'adm-btn' + (cls ? ' ' + cls : '');
        b.textContent = label;
        b.onclick = () => {
          LO.audio && LO.audio.click(true);
          const code = String(qInp.value || '').trim().toUpperCase();
          if (code.length < 4) { setStatus('Enter a valid room code first.'); return; }
          fn(code);
        };
        return b;
      };
      qRow.append(
        qInp,
        mkQuick('Join', 'primary', async code => {
          if (!H || !H.joinMatchAdmin) return;
          setStatus(`Joining ${code}...`);
          try { await H.joinMatchAdmin(code, false); }
          catch (err) {
            if (err && err.status === 401) { evictUnauthorizedAdmin(); return; }
            setStatus((err && err.message) || `Failed to join ${code}.`);
          }
        }),
        mkQuick('Join (Hidden)', '', async code => {
          if (!H || !H.joinMatchAdmin) return;
          setStatus(`Joining ${code} invisibly...`);
          try { await H.joinMatchAdmin(code, true); }
          catch (err) {
            if (err && err.status === 401) { evictUnauthorizedAdmin(); return; }
            setStatus((err && err.message) || `Failed to join ${code}.`);
          }
        }),
        mkQuick('Shut Down', 'danger', async code => {
          if (!H || !H.shutdownMatchAdmin) return;
          const res = await H.shutdownMatchAdmin(code);
          if (res && res.ok) { setStatus(`Shut down ${code}.`); setTimeout(() => refreshSessions(), 350); }
          else {
            if (res && res.status === 401) { evictUnauthorizedAdmin(); return; }
            setStatus((res && res.error) || `Failed to shut down ${code}.`);
          }
        })
      );
      card.appendChild(qRow);

      const listEl = document.createElement('div');
      listEl.className = 'adm-sess-list';

      if (admin.sessionsError) {
        const errEl = document.createElement('div');
        errEl.className = 'adm-muted';
        errEl.style.color = '#ff8a80';
        errEl.textContent = admin.sessionsError;
        listEl.appendChild(errEl);
      } else if (admin.sessionsLoading && (!admin.sessions || !admin.sessions.length)) {
        const loadingEl = document.createElement('div');
        loadingEl.className = 'adm-muted';
        loadingEl.textContent = 'Querying active multiplayer sessions...';
        listEl.appendChild(loadingEl);
      } else if (!admin.sessions || !admin.sessions.length) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'adm-muted';
        emptyEl.textContent = 'No active multiplayer sessions found (25s heartbeat TTL). Host a Co-op room or click Refresh.';
        listEl.appendChild(emptyEl);
      } else {
        admin.sessions.forEach(sess => {
          const row = document.createElement('div');
          row.className = 'adm-sess-row';

          const info = document.createElement('div');
          info.className = 'adm-sess-info';

          const top = document.createElement('div');
          top.className = 'adm-sess-top';
          const idBadge = document.createElement('span');
          idBadge.className = 'adm-sess-id';
          idBadge.textContent = sess.roomId || '-----';
          const hostName = document.createElement('span');
          const roomLabel = sess.roomName ? `${sess.roomName} · ` : '';
          hostName.textContent = `${roomLabel}Host: ${sess.hostCallsign || 'Investigator 1'}`;
          top.append(idBadge, hostName);

          const meta = document.createElement('div');
          meta.className = 'adm-sess-meta';
          const visTxt = sess.visibility === 'private' ? 'Private' : 'Public';
          const lockTxt = sess.hasPassword ? 'Password' : 'Open';
          const verTxt = sess.version ? ` · v${sess.version}` : '';
          const playersTxt = `${sess.playerCount || 1}/${sess.maxPlayers || 4} Players`;
          const waveTxt = `${sess.wave || 'Lobby'} (${String(sess.status || 'lobby').toUpperCase()})`;
          const uptimeTxt = `Uptime ${formatUptime(sess.uptimeMs)}`;
          meta.textContent = `${visTxt} · ${lockTxt}${verTxt} · ${playersTxt} · ${waveTxt} · ${uptimeTxt}`;

          info.append(top, meta);

          const actions = document.createElement('div');
          actions.className = 'adm-sess-actions';

          const joinBtn = document.createElement('button');
          joinBtn.type = 'button';
          joinBtn.className = 'adm-btn primary';
          const isHere = !!(Net && Net.isCoop && Net.isCoop() && Net.roomCode === sess.roomId);
          joinBtn.textContent = isHere ? 'Connected' : (admin.adminJoinHidden ? 'Join (Hidden)' : 'Join Match');
          joinBtn.disabled = isHere;
          joinBtn.onclick = async () => {
            LO.audio && LO.audio.click(true);
            if (!H || !H.joinMatchAdmin) return;
            joinBtn.disabled = true;
            joinBtn.textContent = 'Connecting...';
            setStatus(`Connecting to match ${sess.roomId}...`);
            try {
              await H.joinMatchAdmin(sess.roomId, admin.adminJoinHidden);
            } catch (err) {
              if (err && err.status === 401) {
                evictUnauthorizedAdmin();
                return;
              }
              setStatus((err && err.message) ? err.message : `Failed to join ${sess.roomId}.`);
              joinBtn.disabled = false;
              joinBtn.textContent = admin.adminJoinHidden ? 'Join (Hidden)' : 'Join Match';
            }
          };

          const shutBtn = document.createElement('button');
          shutBtn.type = 'button';
          shutBtn.className = 'adm-btn danger';
          shutBtn.textContent = 'Shut Down Match';
          shutBtn.onclick = async () => {
            LO.audio && LO.audio.click(true);
            if (!H || !H.shutdownMatchAdmin) return;
            shutBtn.disabled = true;
            shutBtn.textContent = 'Shutting down...';
            try {
              const res = await H.shutdownMatchAdmin(sess.roomId);
              if (res && res.ok) {
                setStatus(`Shut down match ${sess.roomId}.`);
                setTimeout(() => refreshSessions(), 350);
              } else {
                setStatus((res && res.error) || `Failed to shut down ${sess.roomId}.`);
                shutBtn.disabled = false;
                shutBtn.textContent = 'Shut Down Match';
                if (res && res.status === 401) {
                  evictUnauthorizedAdmin();
                }
              }
            } catch (err) {
              setStatus(`Failed to shut down ${sess.roomId}.`);
              shutBtn.disabled = false;
              shutBtn.textContent = 'Shut Down Match';
            }
          };

          actions.append(joinBtn, shutBtn);
          row.append(info, actions);
          listEl.appendChild(row);
        });
      }

      card.appendChild(listEl);
      body.appendChild(card);
      }
    } else if (admin.activeTab === 'anticheat') {
      const Net = LO.Net;
      const inCoop = !!(Net && Net.isCoop && Net.isCoop());
      const tel = (H && H.getAntiCheatTelemetry) ? H.getAntiCheatTelemetry() : null;
      const thresh = (tel && tel.thresholds) ? tel.thresholds : { warn: 2.0, quarantine: 4.0, kick: 6.5 };
      const maxHeat = Math.max(1, Number(thresh.kick) || 6.5);
      const curHeat = tel ? (Number(tel.heat) || 0) : 0;
      const heatPct = Math.max(0, Math.min(100, (curHeat / maxHeat) * 100));
      const allEntries = (tel && Array.isArray(tel.entries)) ? tel.entries : [];
      const filter = admin.acFilter || 'ALL';
      const filtered = allEntries.filter(e => {
        if (!e) return false;
        if (filter === 'ALL') return true;
        if (filter === 'EXTERNAL') return String(e.source || '').toUpperCase() === 'EXTERNAL';
        if (filter === 'REMOTE_CLIENT') return String(e.source || '').toUpperCase() === 'REMOTE_CLIENT';
        if (filter === 'STEP 2+') return (Number(e.step) || 0) >= 2;
        if (filter === 'STEP 4') return (Number(e.step) || 0) >= 4;
        return true;
      });
      admin._acLastSig = `${allEntries.length}|${allEntries[0] ? allEntries[0].ts : 0}|${tel && tel.players ? tel.players.length : 0}`;

      // Card 1: Local status & live heat meter
      const ovCard = document.createElement('div');
      ovCard.className = 'adm-card';
      const ovHead = document.createElement('div');
      ovHead.className = 'adm-card-title';
      ovHead.textContent = 'LIVE ANTI-CHEAT STATUS & HEAT LEVEL';
      ovCard.appendChild(ovHead);

      const stats = document.createElement('div');
      stats.className = 'adm-ac-stats';
      const mkStat = (lbl, val, cls, idKey) => {
        const box = document.createElement('div');
        box.className = 'adm-ac-stat';
        const l = document.createElement('div');
        l.className = 'adm-ac-stat-lbl';
        l.textContent = lbl;
        const v = document.createElement('div');
        v.className = 'adm-ac-stat-val' + (cls ? ' ' + cls : '');
        v.textContent = val;
        if (idKey) v.dataset.acLive = idKey;
        box.append(l, v);
        return box;
      };
      const stepLabels = ['CLEAN', 'STEP 1 (SOFT)', 'STEP 2 (WARN)', 'STEP 3 (PENALTY)', 'STEP 4 (REMOVAL)'];
      const curStep = tel ? Math.max(0, Math.min(4, Number(tel.lastStep) || 0)) : 0;
      const quarTxt = (tel && tel.quarantineRemainingMs > 0) ? `${(tel.quarantineRemainingMs / 1000).toFixed(1)}s` : 'None';
      const graceTxt = (tel && tel.graceRemainingMs > 0) ? `${(tel.graceRemainingMs / 1000).toFixed(1)}s` : 'None';
      const ha = (tel && tel.hostAuth) || {};
      const authParts = [];
      if (ha.god) authParts.push('GOD');
      if (ha.speedMult && ha.speedMult > 1) authParts.push(`SPD ${ha.speedMult}x`);
      if (ha.adrenalineRemainingMs > 0) authParts.push(`ADR ${(ha.adrenalineRemainingMs / 1000).toFixed(0)}s`);
      stats.append(
        mkStat('PROTECTION', tel && tel.exempt ? 'EXEMPT (ADMIN)' : 'ACTIVE', tel && tel.exempt ? 'ok' : 'warn', 'exempt'),
        mkStat('LOCAL HEAT', `${curHeat.toFixed(1)} / ${maxHeat.toFixed(1)}`, curHeat >= thresh.kick ? 'danger' : (curHeat >= thresh.warn ? 'warn' : 'ok'), 'heat'),
        mkStat('CURRENT STEP', stepLabels[curStep], curStep >= 4 ? 'danger' : (curStep >= 2 ? 'warn' : 'ok'), 'step'),
        mkStat('PENALTY / GRACE', `${quarTxt} / ${graceTxt}`, '', 'timers'),
        mkStat('HOST GRANTS', authParts.length ? authParts.join(' · ') : 'None', authParts.length ? 'ok' : '', 'grants'),
        mkStat('LOGGED FLAGS', String(allEntries.length), allEntries.length ? 'warn' : '', 'count')
      );
      ovCard.appendChild(stats);

      const meter = document.createElement('div');
      meter.className = 'adm-ac-meter';
      const fill = document.createElement('div');
      fill.className = 'adm-ac-fill';
      fill.dataset.acLive = 'fill';
      fill.style.width = `${heatPct.toFixed(1)}%`;
      const warnTick = document.createElement('div');
      warnTick.className = 'adm-ac-tick';
      warnTick.style.left = `${Math.min(100, (thresh.warn / maxHeat) * 100).toFixed(1)}%`;
      warnTick.title = `Step 2 Warning (${thresh.warn})`;
      const penTick = document.createElement('div');
      penTick.className = 'adm-ac-tick';
      penTick.style.left = `${Math.min(100, (thresh.quarantine / maxHeat) * 100).toFixed(1)}%`;
      penTick.title = `Step 3 Penalty (${thresh.quarantine})`;
      meter.append(fill, warnTick, penTick);
      const legend = document.createElement('div');
      legend.className = 'adm-ac-legend';
      legend.innerHTML = `<span>0.0 CLEAN</span><span>${thresh.warn.toFixed(1)} WARN</span><span>${thresh.quarantine.toFixed(1)} PENALTY</span><span>${maxHeat.toFixed(1)} 0.1s KICK</span>`;
      ovCard.append(meter, legend);
      body.appendChild(ovCard);

      // Card 2: Co-op peer heat levels
      const peerCard = document.createElement('div');
      peerCard.className = 'adm-card';
      const pHead = document.createElement('div');
      pHead.className = 'adm-card-title';
      pHead.textContent = inCoop ? `CO-OP PEER HEAT LEVELS (${tel && tel.players ? tel.players.length : 0})` : 'CO-OP PEER HEAT LEVELS';
      peerCard.appendChild(pHead);
      if (!inCoop || !tel || !tel.players || !tel.players.length) {
        const emp = document.createElement('div');
        emp.className = 'adm-muted';
        emp.textContent = 'Solo session — join or host a co-op match to monitor live peer heat levels.';
        peerCard.appendChild(emp);
      } else {
        tel.players.forEach(pl => {
          const prow = document.createElement('div');
          prow.className = 'adm-ac-peer';
          const info = document.createElement('div');
          info.className = 'adm-ac-peer-info';
          const top = document.createElement('div');
          top.className = 'adm-ac-peer-top';
          const nm = document.createElement('b');
          nm.textContent = pl.name + (pl.isLocal ? ' (You)' : '') + (pl.isHost ? ' [Host]' : '');
          const stBadge = document.createElement('span');
          const ps = Math.max(0, Math.min(4, Number(pl.step) || 0));
          stBadge.className = `adm-ac-step step-${ps}`;
          stBadge.textContent = pl.isAdmin ? 'ADMIN EXEMPT' : stepLabels[ps];
          const ht = document.createElement('span');
          ht.className = 'adm-muted';
          ht.style.marginLeft = 'auto';
          ht.dataset.acPeerHeat = pl.id;
          ht.textContent = `${(Number(pl.heat) || 0).toFixed(1)} / ${maxHeat.toFixed(1)}`;
          top.append(nm, stBadge, ht);
          const pm = document.createElement('div');
          pm.className = 'adm-ac-meter';
          pm.style.height = '7px';
          const pf = document.createElement('div');
          pf.className = 'adm-ac-fill';
          pf.dataset.acPeerFill = pl.id;
          pf.style.width = `${Math.max(0, Math.min(100, ((Number(pl.heat) || 0) / maxHeat) * 100)).toFixed(1)}%`;
          pm.appendChild(pf);
          info.append(top, pm);
          prow.appendChild(info);
          if (!pl.isLocal && !pl.isAdmin && tel.isHost && H && H.sendAdminCommand) {
            const kb = document.createElement('button');
            kb.type = 'button';
            kb.className = 'adm-mini-btn danger';
            kb.textContent = '0.1s Kick';
            kb.onclick = () => {
              LO.audio && LO.audio.click(true);
              H.sendAdminCommand('timeout_kick', pl.id, { reason: 'Removed by anti-cheat (ADMIN_REVIEW).' });
              setStatus(`Triggered 0.1s timeout kick on ${pl.name}.`);
            };
            prow.appendChild(kb);
          }
          peerCard.appendChild(prow);
        });
      }
      body.appendChild(peerCard);

      // Card 3: Recent violation flags & anti-cheat logs
      const logCard = document.createElement('div');
      logCard.className = 'adm-card';
      const lHead = document.createElement('div');
      lHead.className = 'adm-sess-head';
      const lTitle = document.createElement('div');
      lTitle.className = 'adm-card-title';
      lTitle.style.marginBottom = '0';
      lTitle.style.borderBottom = 'none';
      lTitle.style.paddingBottom = '0';
      lTitle.textContent = `RECENT VIOLATION FLAGS (${filtered.length}${filter !== 'ALL' ? ` / ${allEntries.length}` : ''})`;
      const lCtrls = document.createElement('div');
      lCtrls.style.display = 'flex';
      lCtrls.style.flexWrap = 'wrap';
      lCtrls.style.gap = '6px';

      const refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'adm-btn';
      refBtn.textContent = 'Refresh';
      refBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        if (inCoop && H && H.sendAdminCommand) H.sendAdminCommand('request_logs', 'all', null);
        renderBody();
        setStatus('Refreshed anti-cheat telemetry.');
      };

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'adm-btn';
      copyBtn.textContent = 'Copy Flags';
      copyBtn.disabled = filtered.length === 0;
      copyBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        const lines = filtered.map(e => {
          const tsStr = e.ts ? new Date(e.ts).toISOString() : '';
          return `[${tsStr}] [${e.source || 'EXTERNAL'}] [STEP ${e.step || 0}] [${e.code || 'TAMPER'}] ${e.target || '-'}: ${e.detail || ''}`;
        }).join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lines).catch(() => {});
        }
        setStatus(`Copied ${filtered.length} anti-cheat flags to clipboard.`);
      };

      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'adm-btn danger';
      clrBtn.textContent = 'Clear History';
      clrBtn.disabled = allEntries.length === 0;
      clrBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        if (H && H.clearAntiCheatLogs) H.clearAntiCheatLogs();
        setStatus('Cleared local anti-cheat violation history.');
        renderBody();
      };
      lCtrls.append(refBtn, copyBtn, clrBtn);
      lHead.append(lTitle, lCtrls);
      logCard.appendChild(lHead);

      const fBar = document.createElement('div');
      fBar.className = 'adm-log-toolbar';
      ['ALL', 'EXTERNAL', 'REMOTE_CLIENT', 'STEP 2+', 'STEP 4'].forEach(cat => {
        const cnt = allEntries.filter(e => {
          if (!e) return false;
          if (cat === 'ALL') return true;
          if (cat === 'EXTERNAL') return String(e.source || '').toUpperCase() === 'EXTERNAL';
          if (cat === 'REMOTE_CLIENT') return String(e.source || '').toUpperCase() === 'REMOTE_CLIENT';
          if (cat === 'STEP 2+') return (Number(e.step) || 0) >= 2;
          if (cat === 'STEP 4') return (Number(e.step) || 0) >= 4;
          return false;
        }).length;
        const fb = document.createElement('button');
        fb.type = 'button';
        fb.className = 'adm-mini-btn' + (filter === cat ? ' active' : '');
        fb.textContent = `${cat} (${cnt})`;
        fb.onclick = () => {
          LO.audio && LO.audio.click(true);
          admin.acFilter = cat;
          renderBody();
        };
        fBar.appendChild(fb);
      });
      logCard.appendChild(fBar);

      const listEl = document.createElement('div');
      listEl.className = 'adm-log-list';
      if (!filtered.length) {
        const emp = document.createElement('div');
        emp.className = 'adm-muted';
        emp.textContent = allEntries.length
          ? `No violation flags match "${filter}".`
          : 'Clean session — no anti-cheat violations detected yet.';
        listEl.appendChild(emp);
      } else {
        filtered.forEach(entry => {
          const row = document.createElement('div');
          row.className = 'adm-log-row';
          const top = document.createElement('div');
          top.className = 'adm-log-top';

          const timeEl = document.createElement('span');
          timeEl.className = 'adm-log-time';
          timeEl.textContent = entry.ts
            ? new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
            : '--:--:--';

          const stNum = Math.max(0, Math.min(4, Number(entry.step) || 0));
          const stepEl = document.createElement('span');
          stepEl.className = `adm-ac-step step-${stNum}`;
          stepEl.textContent = entry.action && stNum === 0 ? entry.action : `STEP ${stNum}`;

          const srcKey = String(entry.source || 'EXTERNAL').toUpperCase();
          const srcEl = document.createElement('span');
          srcEl.className = `adm-ac-src src-${srcKey.toLowerCase()}`;
          srcEl.textContent = srcKey;

          const codeEl = document.createElement('span');
          codeEl.className = 'adm-log-action';
          codeEl.textContent = String(entry.code || 'TAMPER').toUpperCase();

          const tgtEl = document.createElement('span');
          tgtEl.className = 'adm-log-actor';
          tgtEl.textContent = `${entry.target || '-'}${typeof entry.heat === 'number' ? ` · heat ${entry.heat.toFixed(1)}` : ''}`;

          top.append(timeEl, stepEl, srcEl, codeEl, tgtEl);

          const detailEl = document.createElement('div');
          detailEl.className = 'adm-log-detail';
          detailEl.textContent = entry.detail || 'Flagged by anti-cheat';

          row.append(top, detailEl);
          listEl.appendChild(row);
        });
      }
      logCard.appendChild(listEl);
      body.appendChild(logCard);

      // Card 4: Quick simulation controls
      body.appendChild(group('QUICK SIMULATION (NO PENALTY)', [
        btn('Step 1: Soft Fix Notice', 'ac-test', 1),
        btn('Step 2: Warning Banner', 'ac-test', 2),
        btn('Step 3: 5s Penalty Preview', 'ac-test', 3),
        btn('Step 4: 0.1s Timeout Kick', 'ac-test', 4, 'danger'),
        btn('Clear Preview', 'ac-test-clear'),
      ]));
    } else if (admin.activeTab === 'logs') {
      const Net = LO.Net;
      const inCoop = !!(Net && Net.isCoop && Net.isCoop());
      const allLogs = (H && H.getAdminLogs) ? H.getAdminLogs() : ((Net && Net.getAdminLogs) ? Net.getAdminLogs() : []);
      const filter = admin.logFilter || 'ALL';
      const filtered = filter === 'ALL'
        ? allLogs
        : allLogs.filter(entry => entry && String(entry.category || 'LOCAL').toUpperCase() === filter);

      const card = document.createElement('div');
      card.className = 'adm-card';

      const head = document.createElement('div');
      head.className = 'adm-sess-head';
      const title = document.createElement('div');
      title.className = 'adm-card-title';
      title.style.marginBottom = '0';
      title.style.borderBottom = 'none';
      title.style.paddingBottom = '0';
      title.textContent = `ADMIN AUDIT LOGS (${filtered.length}${filter !== 'ALL' ? ` / ${allLogs.length}` : ''})`;

      const ctrls = document.createElement('div');
      ctrls.style.display = 'flex';
      ctrls.style.flexWrap = 'wrap';
      ctrls.style.gap = '6px';

      const refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'adm-btn';
      refBtn.textContent = 'Refresh';
      refBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        if (inCoop && H && H.sendAdminCommand) H.sendAdminCommand('request_logs', 'all', null);
        renderBody();
        setStatus('Refreshed audit logs.');
      };

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'adm-btn';
      copyBtn.textContent = 'Copy Logs';
      copyBtn.disabled = filtered.length === 0;
      copyBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        const lines = filtered.map(e => {
          const tsStr = e.ts ? new Date(e.ts).toISOString() : '';
          return `[${tsStr}] [${e.category || 'LOCAL'}] [${e.action || 'ACTION'}] ${e.actor || 'Admin'} -> ${e.target || '-'}: ${e.detail || ''}`;
        }).join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lines).catch(() => {});
        }
        setStatus(`Copied ${filtered.length} log entries to clipboard.`);
      };

      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'adm-btn danger';
      clrBtn.textContent = 'Clear Logs';
      clrBtn.disabled = allLogs.length === 0;
      clrBtn.onclick = () => {
        LO.audio && LO.audio.click(true);
        if (inCoop && H && H.sendAdminCommand) {
          H.sendAdminCommand('clear_logs', 'all', null);
        }
        if (H && H.clearAdminLogs) H.clearAdminLogs();
        setStatus('Cleared admin audit logs.');
        renderBody();
      };

      ctrls.append(refBtn, copyBtn, clrBtn);
      head.append(title, ctrls);
      card.appendChild(head);

      const filterBar = document.createElement('div');
      filterBar.className = 'adm-log-toolbar';
      ['ALL', 'ANTI-CHEAT', 'MODERATION', 'VOICE', 'SQUAD', 'WORLD', 'LOCAL'].forEach(cat => {
        const cnt = cat === 'ALL'
          ? allLogs.length
          : allLogs.filter(e => e && String(e.category || 'LOCAL').toUpperCase() === cat).length;
        const fb = document.createElement('button');
        fb.type = 'button';
        fb.className = 'adm-mini-btn' + (filter === cat ? ' active' : '');
        fb.textContent = `${cat} (${cnt})`;
        fb.onclick = () => {
          LO.audio && LO.audio.click(true);
          admin.logFilter = cat;
          renderBody();
        };
        filterBar.appendChild(fb);
      });
      card.appendChild(filterBar);

      const listEl = document.createElement('div');
      listEl.className = 'adm-log-list';
      if (!filtered.length) {
        const emp = document.createElement('div');
        emp.className = 'adm-muted';
        emp.textContent = allLogs.length
          ? `No log entries match "${filter}".`
          : 'No admin actions recorded yet. Moderation, voice, teleport, and director actions appear here with timestamps.';
        listEl.appendChild(emp);
      } else {
        filtered.forEach(entry => {
          const row = document.createElement('div');
          row.className = 'adm-log-row';

          const top = document.createElement('div');
          top.className = 'adm-log-top';

          const timeEl = document.createElement('span');
          timeEl.className = 'adm-log-time';
          timeEl.textContent = entry.ts
            ? new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
            : '--:--:--';

          const cat = String(entry.category || 'LOCAL').toUpperCase();
          const catEl = document.createElement('span');
          catEl.className = `adm-log-cat cat-${cat.toLowerCase()}`;
          catEl.textContent = cat;

          const actEl = document.createElement('span');
          actEl.className = 'adm-log-action';
          actEl.textContent = String(entry.action || 'ACTION').toUpperCase();

          const actorEl = document.createElement('span');
          actorEl.className = 'adm-log-actor';
          actorEl.textContent = `${entry.actor || 'Admin'} -> ${entry.target || '-'}`;

          top.append(timeEl, catEl, actEl, actorEl);

          const detailEl = document.createElement('div');
          detailEl.className = 'adm-log-detail';
          detailEl.textContent = entry.detail || `${entry.action || 'Action'} executed`;

          row.append(top, detailEl);
          listEl.appendChild(row);
        });
      }

      card.appendChild(listEl);
      body.appendChild(card);
    }
  }

  function formatUptime(ms) {
    const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }

  function evictUnauthorizedAdmin() {
    if (LO.AdminAuth && LO.AdminAuth.clear) LO.AdminAuth.clear();
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.clear(); } catch (e) {}
    admin.sessions = [];
    admin.sessionsError = 'Admin authorization required.';
    admin.closePanel(true);
    const panelEl = $('admin-panel');
    if (panelEl) panelEl.classList.remove('active');
    try {
      if (typeof window !== 'undefined' && window.location && typeof window.location.replace === 'function') {
        window.location.replace('/');
      }
    } catch (e) {}
  }

  async function refreshSessions() {
    if (admin.sessionsLoading) return;
    const token = (LO.AdminAuth && LO.AdminAuth.getToken) ? LO.AdminAuth.getToken() : '';
    if (!token) {
      admin.sessions = [];
      admin.sessionsError = 'Admin authorization required.';
      if (admin.open && admin.activeTab === 'multiplayer') renderBody();
      return;
    }
    admin.sessionsLoading = true;
    admin.sessionsError = '';
    if (admin.open && admin.activeTab === 'multiplayer') renderBody();
    try {
      const res = await fetch('/api/rooms', {
        headers: {
          'X-Admin-Secret': token,
          'Authorization': `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      if (res && res.status === 401) {
        evictUnauthorizedAdmin();
        return;
      }
      if (!res || !res.ok) throw new Error('Could not load active rooms.');
      const json = await res.json();
      admin.sessions = (json && Array.isArray(json.rooms)) ? json.rooms : [];
    } catch (err) {
      admin.sessionsError = (err && err.message) ? err.message : 'Failed to query /api/rooms.';
    } finally {
      admin.sessionsLoading = false;
      if (admin.open && admin.activeTab === 'multiplayer') {
        const bodyEl = $('adm-body');
        const activeInp = document.activeElement && bodyEl && bodyEl.contains(document.activeElement) && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA');
        if (!activeInp) renderBody();
      }
    }
  }
  admin.refreshSessions = refreshSessions;
  admin.renderBody = renderBody;

  function refreshLiveUI() {
    const H = host();
    const strip = $('adm-telemetry');
    if (!H || !strip) return;
    const player = H.getPlayer();
    const siren = H.getSiren();
    const fastone = H.getFastOne();
    const sneaky = H.getSneaky();
    const world = H.getWorld();
    const haz = H.getHazards && H.getHazards();
    const rend = H.getRenderer && H.getRenderer();
    const st = H.getState();
    const cam = H.getCamera && H.getCamera();
    const posSrc = (st === 'spectate' && cam && cam.position) ? cam.position : (player ? player.pos : null);

    const px = posSrc ? posSrc.x.toFixed(1) : '0';
    const py = posSrc ? posSrc.y.toFixed(1) : '0';
    const pz = posSrc ? posSrc.z.toFixed(1) : '0';
    const hp = player ? Math.ceil(player.health) : 100;
    const sta = player ? Math.round(player.stamina) : 100;
    const maxSta = player ? (player.maxStamina || 100) : 100;
    const staTxt = maxSta > 100 ? `${sta}/${maxSta} STA` : `${sta}% STA`;
    const bat = player ? Math.round(player.battery) : 100;
    const noise = player ? Math.round(player.noiseRadius) : 0;
    const adr = player && player.adrenaline > 0
      ? `ACTIVE ${player.adrenaline.toFixed(1)}s`
      : player && player.adrenalineCooldown > 0
        ? `CD ${Math.ceil(player.adrenalineCooldown)}s`
        : 'READY';
    const shState = siren ? siren.state.toUpperCase() : '-';
    const shDist = siren && siren.distToPlayer !== undefined ? Math.round(siren.distToPlayer) + 'm' : '-';
    const shAnger = siren ? Math.round(siren.anger) + '%' : '0%';
    const foTxt = fastone
      ? (fastone.state === 'idle'
          ? (fastone.cooldown > 0
              ? `CD ${Math.ceil(fastone.cooldown)}s+${Math.max(0, Math.ceil(fastone.timer))}s`
              : `${Math.max(0, Math.ceil(fastone.timer))}s`)
          : fastone.state.toUpperCase())
      : '-';
    const snTxt = sneaky ? (sneaky.attacking ? 'ATTACK' : `${Math.max(0, Math.ceil(sneaky.timer))}s`) : '-';
    const brokenFences = world && world.fences ? world.fences.filter(f => f.broken).length : 0;
    const smashedBldgs = world && world.buildings ? world.buildings.filter(b => b.smashed).length : 0;
    const mapTxt = !player ? '-' : (player.hasMap ? (player.mapOpen ? 'OPEN' : 'CARRIED') : 'ON WALL');
    const hazCnt = haz && haz.list ? haz.list.length : 0;
    const dc = rend && rend.info ? rend.info.render.calls : '-';
    const tris = rend && rend.info ? rend.info.render.triangles : '-';
    const slowTxt = player && player.trapSlowTimer > 0 ? ` · SLOW ${player.trapSlowTimer.toFixed(1)}s` : '';
    const pinTxt = player && player.rootPinTimer > 0 ? ` · PIN ${player.rootPinTimer.toFixed(1)}s` : '';
    const ev285 = H.getEntitiesV285 && H.getEntitiesV285();
    const evSum = ev285 && ev285.getSummary ? ev285.getSummary() : null;
    const msLive = H && H.getMissionState ? H.getMissionState() : null;
    const stLive = H && H.getStormState ? H.getStormState() : null;
    const gearParts = [];
    if (player) {
      gearParts.push(`BAT:${player.batteries || 0}`);
      gearParts.push(`BND:${player.bandages || 0}`);
      gearParts.push(`FLR:${player.flares || 0}`);
      gearParts.push(`RCK:${player.rocks || 0}`);
      if (player.hasNvg) gearParts.push(`NVG:${player.nvgOn ? 'ON' : 'RDY'}(V:${Math.ceil(player.nvgFlashCd || 0)}s)`);
      if (player.hasTracker) gearParts.push(`TRK:${Math.ceil(player.trackerCd || 0)}s`);
      if (player.adrenalineShots) gearParts.push(`SHOT:${player.adrenalineShots}`);
    }
    const itemsGearTxt = gearParts.length ? gearParts.join(' · ') : '-';
    const stormTxt = stLive
      ? `${String(stLive.phase).toUpperCase()} (${Math.round((stLive.rain || 0) * 100)}% · MASK -${Math.round((1 - (stLive.muffle || 1)) * 100)}%)`
      : '-';
    const v285Txt = evSum
      ? `HOUND:${String(evSum.houndState).toUpperCase()} · MIMIC:${String(evSum.mimicState).toUpperCase()} · PINES:${evSum.timberAwake}/${evSum.timberCount} · SNARES:${evSum.snaresArmed}/${evSum.snaresTotal} · CROWS:${evSum.flocksReady}/${evSum.flocksTotal}`
      : '-';
    const msTxt = msLive
      ? `PHASE:${String(msLive.phase).toUpperCase()} · GEN:${msLive.gensCount}/3 · FUEL:${msLive.fuelCans}/3 · UP:${Math.round((msLive.uploadProgress / msLive.uploadDuration) * 100)}% · EVAC:${Math.ceil(msLive.evacTimer)}s${msLive.evacFrozen ? '(FRZ)' : ''}${msLive.berserk ? ' · BERSERK' : ''}`
      : '-';

    strip.innerHTML =
      `<div><b>STATE</b> ${st.toUpperCase()} (${LO.settings ? 'v' + LO.settings.gameVersion : ''})</div>` +
      `<div><b>POS</b> ${px}, ${py}, ${pz}</div>` +
      `<div><b>PLAYER</b> ${hp}HP · ${staTxt} · ${bat}% BAT · ${noise}m NOISE · MAP ${mapTxt}${slowTxt}${pinTxt}</div>` +
      `<div><b>GEAR</b> ${itemsGearTxt}</div>` +
      `<div><b>ADRENALINE</b> ${adr}${player && player.windedTimer > 0 ? ` · WINDED ${player.windedTimer.toFixed(1)}s` : ''}</div>` +
      `<div><b>SIREN</b> ${shState} · ${shDist} · ANGER ${shAnger}</div>` +
      `<div><b>AMBUSH</b> FAST:${foTxt} · SNEAKY:${snTxt}</div>` +
      `<div><b>v2.8.5</b> ${v285Txt}</div>` +
      `<div><b>MISSION</b> ${msTxt}</div>` +
      `<div><b>WEATHER</b> ${stormTxt}</div>` +
      `<div><b>WORLD</b> EV ${H.getEvidenceCount()}/5 · FENCES BROKEN ${brokenFences} · SMASHED ${smashedBldgs} · HAZ ${hazCnt}</div>` +
      `<div><b>PERF</b> CALLS ${dc} · TRIS ${tris}</div>`;
  }

  admin.update = function (dt) {
    if (!LO.isTesting) return;
    syncDebugVisuals();
    if (!admin.open) return;
    uiAccum += dt;
    if (uiAccum >= 0.12) {
      uiAccum = 0;
      refreshLiveUI();
      if (admin.activeTab === 'anticheat') {
        const H = host();
        const acBody = $('adm-body');
        if (H && H.getAntiCheatTelemetry && acBody) {
          const tel = H.getAntiCheatTelemetry();
          if (tel) {
            const thresh = tel.thresholds || { warn: 2.0, quarantine: 4.0, kick: 6.5 };
            const maxHeat = Math.max(1, Number(thresh.kick) || 6.5);
            const curHeat = Number(tel.heat) || 0;
            const sig = `${tel.entries.length}|${tel.entries[0] ? tel.entries[0].ts : 0}|${tel.players.length}`;
            if (sig !== admin._acLastSig) {
              renderBody();
            } else {
              const stepLabels = ['CLEAN', 'STEP 1 (SOFT)', 'STEP 2 (WARN)', 'STEP 3 (PENALTY)', 'STEP 4 (REMOVAL)'];
              const cs = Math.max(0, Math.min(4, Number(tel.lastStep) || 0));
              const setTxt = (k, t, cls) => {
                const el = acBody.querySelector(`[data-ac-live="${k}"]`);
                if (el) {
                  if (el.textContent !== t) el.textContent = t;
                  if (cls !== undefined) el.className = 'adm-ac-stat-val' + (cls ? ' ' + cls : '');
                }
              };
              setTxt('exempt', tel.exempt ? 'EXEMPT (ADMIN)' : 'ACTIVE', tel.exempt ? 'ok' : 'warn');
              setTxt('heat', `${curHeat.toFixed(1)} / ${maxHeat.toFixed(1)}`, curHeat >= thresh.kick ? 'danger' : (curHeat >= thresh.warn ? 'warn' : 'ok'));
              setTxt('step', stepLabels[cs], cs >= 4 ? 'danger' : (cs >= 2 ? 'warn' : 'ok'));
              const qt = tel.quarantineRemainingMs > 0 ? `${(tel.quarantineRemainingMs / 1000).toFixed(1)}s` : 'None';
              const gt = tel.graceRemainingMs > 0 ? `${(tel.graceRemainingMs / 1000).toFixed(1)}s` : 'None';
              setTxt('timers', `${qt} / ${gt}`);
              const ha = tel.hostAuth || {};
              const ap = [];
              if (ha.god) ap.push('GOD');
              if (ha.speedMult && ha.speedMult > 1) ap.push(`SPD ${ha.speedMult}x`);
              if (ha.adrenalineRemainingMs > 0) ap.push(`ADR ${(ha.adrenalineRemainingMs / 1000).toFixed(0)}s`);
              setTxt('grants', ap.length ? ap.join(' · ') : 'None', ap.length ? 'ok' : '');
              const fill = acBody.querySelector('[data-ac-live="fill"]');
              if (fill) fill.style.width = `${Math.max(0, Math.min(100, (curHeat / maxHeat) * 100)).toFixed(1)}%`;
              if (Array.isArray(tel.players)) {
                tel.players.forEach(pl => {
                  const ph = acBody.querySelector(`[data-ac-peer-heat="${pl.id}"]`);
                  if (ph) ph.textContent = `${(Number(pl.heat) || 0).toFixed(1)} / ${maxHeat.toFixed(1)}`;
                  const pf = acBody.querySelector(`[data-ac-peer-fill="${pl.id}"]`);
                  if (pf) pf.style.width = `${Math.max(0, Math.min(100, ((Number(pl.heat) || 0) / maxHeat) * 100)).toFixed(1)}%`;
                });
              }
            }
          }
        }
      }
    }
    if (admin.activeTab === 'multiplayer') {
      sessPollAccum += dt;
      if (sessPollAccum >= 10) {
        sessPollAccum = 0;
        refreshSessions();
      }
    } else {
      sessPollAccum = 0;
    }
  };

  admin.init = function () {
    if (!LO.isTesting) return;
    const closeBtn = $('adm-close');
    if (closeBtn) closeBtn.onclick = () => { LO.audio && LO.audio.click(true); admin.closePanel(); };

    const fw = $('adm-freeze-btn');
    if (fw) {
      fw.onclick = () => {
        LO.audio && LO.audio.click(true);
        admin.freezeWhenOpen = !admin.freezeWhenOpen;
        renderBody();
      };
    }

    document.querySelectorAll('#adm-tabs button').forEach(b => {
      b.onclick = () => {
        LO.audio && LO.audio.click(true);
        admin.activeTab = b.dataset.tab;
        renderBody();
        if (admin.activeTab === 'multiplayer') {
          refreshSessions();
          if (LO.Net && LO.Net.isCoop && LO.Net.isCoop() && host() && host().sendAdminCommand) {
            host().sendAdminCommand('request_autokick', 'all', null);
          }
        }
        if ((admin.activeTab === 'logs' || admin.activeTab === 'anticheat') && LO.Net && LO.Net.isCoop && LO.Net.isCoop() && host() && host().sendAdminCommand) {
          host().sendAdminCommand('request_logs', 'all', null);
        }
      };
    });

    const backdrop = $('admin-panel');
    if (backdrop) {
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) admin.closePanel();
      });
    }
    admin.showFps = !!(LO.settings && LO.settings.showFps);
  };
})();
