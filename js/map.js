// ============================================================
//  THE LOUD ONE — Hollow Creek Survey Map Renderer (v2.7.2)
// ============================================================
window.LO = window.LO || {};

(function () {
  const MAP_SIZE = 760;
  const MAP_PAD = 44;
  const MAP_INNER = MAP_SIZE - MAP_PAD * 2;
  let staticCache = null;
  let midCache = null;
  let lastDrawKey = '';
  let lastZoneText = '';
  let coneSprites = null;

  function makeConeSprite(radius, halfAng, c0, c1) {
    const size = radius * 2 + 4;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const cx = size * 0.5, cy = size * 0.5;
    const grad = g.createRadialGradient(cx, cy, 2, cx, cy, radius);
    grad.addColorStop(0, c0);
    grad.addColorStop(1, c1);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, radius, -Math.PI / 2 - halfAng, -Math.PI / 2 + halfAng);
    g.closePath();
    g.fill();
    return c;
  }

  function ensureConeSprites() {
    if (coneSprites) return coneSprites;
    coneSprites = {
      localLit: makeConeSprite(34, 0.42, 'rgba(255, 224, 120, 0.55)', 'rgba(209, 26, 26, 0)'),
      localDim: makeConeSprite(34, 0.42, 'rgba(209, 26, 26, 0.34)', 'rgba(209, 26, 26, 0)'),
      remoteLit: makeConeSprite(28, 0.38, 'rgba(255, 232, 160, 0.40)', 'rgba(255, 232, 160, 0)'),
    };
    return coneSprites;
  }

  function drawOutlinedText(g, text, x, y, fill, stroke, lineW, maxW) {
    if (stroke) {
      g.save();
      g.lineJoin = 'round';
      g.miterLimit = 2;
      g.strokeStyle = stroke;
      g.lineWidth = lineW || 3;
      if (maxW) g.strokeText(text, x, y, maxW);
      else g.strokeText(text, x, y);
      g.restore();
    }
    g.fillStyle = fill;
    if (maxW) g.fillText(text, x, y, maxW);
    else g.fillText(text, x, y);
  }

  function buildStaticMapLayer(w, forestRing) {
    const c = document.createElement('canvas');
    c.width = c.height = MAP_SIZE;
    const g = c.getContext('2d');
    const halfSpan = forestRing ? ((w.OUTER_E || (w.HALF + 42)) + 10) : (w.HALF + 16);
    const toX = wx => MAP_PAD + (wx + halfSpan) / (halfSpan * 2) * MAP_INNER;
    const toY = wz => MAP_PAD + (wz + halfSpan) / (halfSpan * 2) * MAP_INNER;
    const sc = MAP_INNER / (halfSpan * 2);

    // Aged surveyor paper base
    const bg = g.createLinearGradient(0, 0, MAP_SIZE, MAP_SIZE);
    bg.addColorStop(0, '#dfd2b1');
    bg.addColorStop(0.55, '#d5c49b');
    bg.addColorStop(1, '#c2ad80');
    g.fillStyle = bg;
    g.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

    // Deep forest perimeter outside playable boundary
    g.fillStyle = 'rgba(34, 52, 30, 0.25)';
    g.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

    // Playable woodland ring (clearer green-olive survey tint)
    const tx0 = toX(-w.HALF - 3), tx1 = toX(w.HALF + 3), ty0 = toY(-w.HALF - 3), ty1 = toY(w.HALF + 3);
    if (forestRing) {
      const oe = w.OUTER_E || (w.HALF + 42);
      const ox0 = toX(-oe), ox1 = toX(oe), oy0 = toY(-oe), oy1 = toY(oe);
      g.fillStyle = '#c5be96';
      g.fillRect(ox0, oy0, ox1 - ox0, oy1 - oy0);
      g.strokeStyle = 'rgba(42, 62, 34, 0.55)';
      g.lineWidth = 2;
      g.setLineDash([7, 5]);
      g.strokeRect(ox0, oy0, ox1 - ox0, oy1 - oy0);
      g.setLineDash([]);
    }

    // Hollow Creek town interior ground
    g.fillStyle = '#ddd1b2';
    g.fillRect(tx0, ty0, tx1 - tx0, ty1 - ty0);

    // Paper fold creases
    g.strokeStyle = 'rgba(90, 65, 32, 0.14)';
    g.lineWidth = 2;
    [MAP_SIZE / 3, (MAP_SIZE * 2) / 3].forEach(p => {
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, MAP_SIZE); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(MAP_SIZE, p); g.stroke();
    });

    // Winding forest trails (v2.7+)
    if (forestRing && w.trails && w.trails.length) {
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(130, 102, 64, 0.58)';
      w.trails.forEach(tr => {
        if (!tr.pts || tr.pts.length < 2) return;
        g.lineWidth = Math.max(3.5, (tr.width || 4) * sc);
        g.beginPath();
        g.moveTo(toX(tr.pts[0][0]), toY(tr.pts[0][1]));
        for (let i = 1; i < tr.pts.length; i++) g.lineTo(toX(tr.pts[i][0]), toY(tr.pts[i][1]));
        g.stroke();
      });
      g.restore();
    }

    // Highway entrance road (top edge on map at -HALF)
    g.fillStyle = '#999282';
    g.fillRect(toX(-5.5), 0, 11 * sc, toY(-w.HALF) + 2);
    g.strokeStyle = '#d4be6a';
    g.lineWidth = 1.5;
    g.setLineDash([5, 5]);
    g.beginPath(); g.moveTo(toX(0), 0); g.lineTo(toX(0), toY(-w.HALF)); g.stroke();
    g.setLineDash([]);

    // Town streets (vertical & horizontal asphalt grid)
    const stW = 11 * sc;
    g.fillStyle = '#9b9484';
    w.STREETS.forEach(s => {
      g.fillRect(toX(s) - stW / 2, toY(-w.HALF), stW, toY(w.HALF) - toY(-w.HALF));
      g.fillRect(toX(-w.HALF), toY(s) - stW / 2, toX(w.HALF) - toX(-w.HALF), stW);
    });
    // Subtle street borders
    g.strokeStyle = 'rgba(52, 44, 34, 0.35)';
    g.lineWidth = 1;
    w.STREETS.forEach(s => {
      g.strokeRect(toX(s) - stW / 2, toY(-w.HALF), stW, toY(w.HALF) - toY(-w.HALF));
      g.strokeRect(toX(-w.HALF), toY(s) - stW / 2, toX(w.HALF) - toX(-w.HALF), stW);
    });

    // Open lots (parking / park / lot)
    (w.openLots || []).forEach(l => {
      const lx = toX(l.cx - 10), ly = toY(l.cz - 10), lw = 20 * sc;
      g.fillStyle = l.type === 'park' ? 'rgba(72, 104, 62, 0.32)' : 'rgba(130, 122, 108, 0.35)';
      g.fillRect(lx, ly, lw, lw);
    });

    // Outer frame border & grid coordinates
    g.strokeStyle = '#33281d';
    g.lineWidth = 3;
    g.strokeRect(10, 10, MAP_SIZE - 20, MAP_SIZE - 20);
    g.lineWidth = 1;
    g.strokeRect(15, 15, MAP_SIZE - 30, MAP_SIZE - 30);

    // Street coordinate labels along top margin
    g.font = 'bold 11px monospace';
    g.textAlign = 'center';
    ['1ST AVE', '2ND AVE', 'MAIN ST', '4TH AVE', '5TH AVE'].forEach((lbl, idx) => {
      if (w.STREETS[idx] !== undefined) {
        drawOutlinedText(g, lbl, toX(w.STREETS[idx]), Math.max(30, toY(-w.HALF) - 10), 'rgba(42, 32, 22, 0.88)', 'rgba(235, 224, 194, 0.72)', 2.5);
      }
    });
    drawOutlinedText(g, 'HWY ENTRANCE', toX(0), 28, '#2d2116', 'rgba(240, 230, 200, 0.8)', 3);

    // Compass rose in top-right margin
    const rx = MAP_SIZE - 46, ry = 46;
    g.fillStyle = 'rgba(223, 210, 177, 0.92)';
    g.beginPath(); g.arc(rx, ry, 20, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#7e1e18'; g.lineWidth = 2;
    g.beginPath(); g.arc(rx, ry, 20, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(rx, ry - 15); g.lineTo(rx - 5, ry + 5); g.lineTo(rx, ry + 1); g.lineTo(rx + 5, ry + 5); g.closePath();
    g.fillStyle = '#8b1f18'; g.fill();
    g.fillStyle = '#2d2116'; g.font = 'bold 11px serif'; g.textAlign = 'center';
    g.fillText('N', rx, ry - 23);

    return { canvas: c, world: w, forestRing, halfSpan, toX, toY, sc };
  }

  function buildMidMapLayer(baseLayer, w, forestRing, hazards, bmtState) {
    const c = document.createElement('canvas');
    c.width = c.height = MAP_SIZE;
    const g = c.getContext('2d');
    const { canvas: base, toX, toY, sc } = baseLayer;
    g.drawImage(base, 0, 0);

    // Enterable lookup by building id for doorway / floor / POI metadata
    const entById = new Map();
    (w.enterables || []).forEach(info => {
      if (info && info.building) entById.set(info.building.id, info);
    });

    const poiQueue = [];

    // Draw all buildings (closed, enterable, outskirt, Sheriff HQ, smashed state)
    (w.buildings || []).forEach(b => {
      const bx0 = toX(b.minX), bx1 = toX(b.maxX), bz0 = toY(b.minZ), bz1 = toY(b.maxZ);
      const bw = Math.max(4, bx1 - bx0), bh = Math.max(4, bz1 - bz0);
      if (b.smashed) {
        g.fillStyle = 'rgba(92, 74, 54, 0.45)';
        g.fillRect(bx0, bz0, bw, bh);
        g.strokeStyle = '#6d2e23';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(bx0, bz0); g.lineTo(bx1, bz1);
        g.moveTo(bx1, bz0); g.lineTo(bx0, bz1);
        g.stroke();
        return;
      }
      if (b.sheriff) {
        g.fillStyle = '#4f6484';
        g.strokeStyle = '#1b2942';
        g.lineWidth = 2.2;
      } else if (b.type === 'enter') {
        g.fillStyle = '#c59d5f';
        g.strokeStyle = '#4e371b';
        g.lineWidth = 1.6;
      } else {
        g.fillStyle = b.outskirt ? '#787166' : '#857d71';
        g.strokeStyle = '#38322b';
        g.lineWidth = 1.2;
      }
      g.fillRect(bx0, bz0, bw, bh);
      g.strokeRect(bx0, bz0, bw, bh);

      const info = entById.get(b.id);
      if (info && info.F) {
        const dp = info.F.point(0, b.D / 2);
        const dx = toX(dp.x), dy = toY(dp.z);
        g.fillStyle = b.sheriff ? '#e8f1ff' : '#fff4d8';
        g.fillRect(dx - 2.5, dy - 2.5, 5, 5);
        poiQueue.push({
          cx: (bx0 + bx1) * 0.5,
          cy: (bz0 + bz1) * 0.5,
          bottom: bz1,
          bw,
          bh,
          sheriff: !!b.sheriff,
          isLeftMapHouse: !!(w.spawnLeftBuilding && info === w.spawnLeftBuilding),
          label: info.poiShort || (b.sheriff ? 'SHERIFF HQ' : (info.kind ? info.kind.toUpperCase() : 'HOUSE')),
          sub: b.sheriff ? '2F+ROOF' : info.hasRoof ? 'ROOF' : (info.floors && info.floors > 1 ? '2F' : ''),
        });
      }
    });

    // Town perimeter fences + open gates + live Fast One breaches
    if (w.fences && w.fences.length) {
      w.fences.forEach(f => {
        const cx = toX(f.basePos.x), cy = toY(f.basePos.z);
        const span = 6.0 * sc;
        if (f.permanentGate) {
          g.fillStyle = '#6f8752';
          g.strokeStyle = '#28361b';
          g.lineWidth = 1;
          g.fillRect(cx - 3, cy - 3, 6, 6);
          g.strokeRect(cx - 3, cy - 3, 6, 6);
          return;
        }
        if (f.broken) {
          g.strokeStyle = '#c42b23';
          g.lineWidth = 2.2;
          g.beginPath();
          g.moveTo(cx - 4, cy - 4); g.lineTo(cx + 4, cy + 4);
          g.moveTo(cx + 4, cy - 4); g.lineTo(cx - 4, cy + 4);
          g.stroke();
          return;
        }
        g.strokeStyle = '#534332';
        g.lineWidth = 2.6;
        g.beginPath();
        if (f.axis === 'x') {
          g.moveTo(cx - span * 0.5, cy); g.lineTo(cx + span * 0.5, cy);
        } else {
          g.moveTo(cx, cy - span * 0.5); g.lineTo(cx, cy + span * 0.5);
        }
        g.stroke();
      });
    }

    // Active utility / environmental hazards (subtle surveyor marks)
    if (hazards && hazards.length) {
      for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i];
        if (!h || !h.pos) continue;
        if (h.type === 'beartrap' && h.disarmed) continue;
        if (h.type === 'tindebris' && h.toppled) continue;
        const hx = toX(h.pos.x), hy = toY(h.pos.z);
        if (h.type === 'powerline' || h.type === 'steam' || h.type === 'beartrap') {
          g.fillStyle = h.type === 'powerline' ? '#f0a830' : (h.type === 'steam' ? '#d96f2e' : '#965c34');
          g.strokeStyle = '#261709';
          g.lineWidth = 1.2;
          g.beginPath();
          g.arc(hx, hy, 3.6, 0, Math.PI * 2);
          g.fill(); g.stroke();
        } else {
          g.fillStyle = 'rgba(200, 155, 70, 0.72)';
          g.fillRect(hx - 2, hy - 2, 4, 4);
        }
      }
    }

    // Photographed evidence markers (green check circles)
    (w.evidence || []).forEach(ev => {
      if (!ev.found || !ev.pos) return;
      const ex = toX(ev.pos.x), ey = toY(ev.pos.z);
      g.fillStyle = '#247539';
      g.strokeStyle = '#eaf7ec';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(ex, ey, 6.5, 0, Math.PI * 2); g.fill(); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(ex - 3, ey); g.lineTo(ex - 0.5, ey + 2.6); g.lineTo(ex + 3.4, ey - 2.6); g.stroke();
    });

    // Individual Enterable House / Building POI labels (drawn above buildings & fences for crisp legibility)
    g.textAlign = 'center';
    for (let i = 0; i < poiQueue.length; i++) {
      const p = poiQueue[i];
      if (p.sheriff) {
        g.font = 'bold 9.5px monospace';
        drawOutlinedText(g, '★ SHERIFF HQ', p.cx, p.cy - 1, '#f4f8ff', '#16243d', 3.2);
        g.font = 'bold 7.5px monospace';
        drawOutlinedText(g, p.sub, p.cx, p.cy + 9, '#d6e4ff', '#16243d', 2.6);
      } else {
        g.font = 'bold 9px monospace';
        const textY = p.sub ? p.cy - 1 : p.cy + 3;
        drawOutlinedText(g, p.label, p.cx, textY, '#1c1208', 'rgba(248, 240, 214, 0.92)', 3.0);
        if (p.sub) {
          g.font = 'bold 7.5px monospace';
          drawOutlinedText(g, p.sub, p.cx, p.cy + 8.5, '#5b2810', 'rgba(248, 240, 214, 0.9)', 2.4);
        }
      }
    }

    // Fire Lookout Tower POI marker & prominent orientation label (v2.7+)
    if (forestRing && w.lookout) {
      const lx = toX(w.lookout.x), ly = toY(w.lookout.z);
      g.fillStyle = '#a34d1f';
      g.strokeStyle = '#2d1609';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(lx, ly - 9);
      g.lineTo(lx + 8, ly + 6);
      g.lineTo(lx - 8, ly + 6);
      g.closePath();
      g.fill(); g.stroke();

      // Keep label well inside right canvas border
      const labelX = Math.min(lx, MAP_SIZE - 62);
      g.textAlign = 'center';
      g.font = 'bold 9.5px monospace';
      drawOutlinedText(g, 'LOOKOUT TOWER', labelX, ly + 17, '#3b1806', 'rgba(245, 236, 208, 0.95)', 3.2);
    }

    // Subtle woodland gate orientation callouts
    if (forestRing) {
      g.textAlign = 'center';
      g.font = 'bold 8px monospace';
      drawOutlinedText(g, 'E. GATE', toX(w.HALF + 3) + 2, toY(27) - 9, '#2b3d1e', 'rgba(236, 228, 200, 0.9)', 2.6);
      drawOutlinedText(g, 'N. GATE', toX(-27), toY(w.HALF + 3) + 14, '#2b3d1e', 'rgba(236, 228, 200, 0.9)', 2.6);
      drawOutlinedText(g, 'W. GATE', toX(-(w.HALF + 3)) - 2, toY(-27) - 9, '#2b3d1e', 'rgba(236, 228, 200, 0.9)', 2.6);
    }

    // Portable Generators (v2.8.5+)
    if (w.generators && w.generators.length) {
      w.generators.forEach((gen, idx) => {
        const gx = toX(gen.pos.x), gy = toY(gen.pos.z);
        g.fillStyle = gen.active ? '#2ed873' : '#e08e16';
        g.strokeStyle = '#1b1104';
        g.lineWidth = 1.6;
        g.fillRect(gx - 5.5, gy - 5.5, 11, 11);
        g.strokeRect(gx - 5.5, gy - 5.5, 11, 11);
        g.textAlign = 'center';
        g.font = 'bold 8px monospace';
        drawOutlinedText(g, `G${idx + 1}`, gx, gy - 8, gen.active ? '#8effba' : '#ffd27a', '#160d04', 2.6);
      });
    }

    // East Woodland Cell Tower & Silent Zipline (v2.8.5+)
    if (w.cellTower) {
      if (w.cellTower.zipline) {
        const z = w.cellTower.zipline;
        const x0 = toX(z.anchorStart.x), y0 = toY(z.anchorStart.z);
        const x1 = toX(z.anchorEnd.x), y1 = toY(z.anchorEnd.z);
        g.save();
        g.strokeStyle = 'rgba(110, 244, 255, 0.85)';
        g.lineWidth = 2.0;
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#52f2ff';
        g.strokeStyle = '#071b24';
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(x1, y1, 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
        g.textAlign = 'center';
        g.font = 'bold 7.5px monospace';
        drawOutlinedText(g, 'ZIPLINE', x1, y1 + 11, '#a6f4ff', '#071b24', 2.4);
        g.restore();
      }
      const cx = toX(w.cellTower.pos.x), cy = toY(w.cellTower.pos.z);
      const st = w.cellTower.state;
      g.fillStyle = st === 'done' ? '#5cffb2' : st === 'uploading' ? '#3ae2ff' : st === 'ready' ? '#3dff8a' : '#d63e36';
      g.strokeStyle = '#08121a';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(cx, cy - 8);
      g.lineTo(cx + 8, cy);
      g.lineTo(cx, cy + 8);
      g.lineTo(cx - 8, cy);
      g.closePath();
      g.fill(); g.stroke();
      const labelX = Math.max(52, Math.min(cx, MAP_SIZE - 54));
      const labelY = Math.min(cy + 18, MAP_SIZE - 18);
      g.textAlign = 'center';
      g.font = 'bold 9px monospace';
      drawOutlinedText(g, 'CELL TOWER', labelX, labelY, '#a6f4ff', '#071b24', 3.0);
    }

    // White-Highlighted Evacuation Car at South Gate (only drawn once active)
    if (w.evacCar && w.evacCar.active) {
      const ex = toX(w.evacCar.pos.x), ey = toY(w.evacCar.pos.z);
      g.save();
      g.fillStyle = 'rgba(255, 255, 255, 0.35)';
      g.beginPath(); g.arc(ex, ey, 14, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#111111';
      g.lineWidth = 2;
      g.fillRect(ex - 5, ey - 8, 10, 16);
      g.strokeRect(ex - 5, ey - 8, 10, 16);
      g.textAlign = 'center';
      g.font = 'bold 9.5px monospace';
      drawOutlinedText(g, 'EVAC CAR', ex, ey - 14, '#ffffff', '#120000', 3.4);
      g.restore();
    }

    // Subtle Sub-Level B1 clue: faint dashed survey ring once key is found, crisp cyan B1 once unlocked
    if (w.secretBasement && w.secretBasement.building && (bmtState === 1 || bmtState === 2)) {
      const bb = w.secretBasement.building;
      const bcx = (bb.minX + bb.maxX) * 0.5;
      const bcz = (bb.minZ + bb.maxZ) * 0.5;
      if (bmtState === 1) {
        // Slight deterministic offset so it feels like a rough survey clue rather than a GPS pin
        const ox = ((Math.abs(Math.round(bcx)) % 5) - 2) * 3.1;
        const oz = ((Math.abs(Math.round(bcz)) % 5) - 2) * 2.8;
        const mx = toX(bcx + ox), my = toY(bcz + oz);
        g.save();
        g.strokeStyle = 'rgba(232, 194, 112, 0.42)';
        g.fillStyle = 'rgba(232, 194, 112, 0.06)';
        g.lineWidth = 1.4;
        g.setLineDash([4, 4]);
        g.beginPath(); g.arc(mx, my, 24, 0, Math.PI * 2); g.fill(); g.stroke();
        g.setLineDash([]);
        g.textAlign = 'center';
        g.font = 'bold 8px monospace';
        g.globalAlpha = 0.72;
        drawOutlinedText(g, 'B1?', mx, my - 27, '#ebd199', '#141008', 2.2);
        g.restore();
      } else {
        const mx = toX(bcx), my = toY(bcz);
        g.save();
        g.fillStyle = 'rgba(72, 232, 214, 0.16)';
        g.strokeStyle = 'rgba(110, 244, 232, 0.75)';
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(mx, my, 8, 0, Math.PI * 2); g.fill(); g.stroke();
        g.textAlign = 'center';
        g.font = 'bold 8px monospace';
        drawOutlinedText(g, 'B1', mx, my - 11, '#9efcf3', '#071b1c', 2.4);
        g.restore();
      }
    }

    return c;
  }

  function resetCache() {
    staticCache = null;
    midCache = null;
    lastDrawKey = '';
    lastZoneText = '';
  }

  function computeMidKey(w, hazList, bmtState) {
    let smashedCount = 0;
    const blds = w.buildings || [];
    for (let i = 0; i < blds.length; i++) if (blds[i].smashed) smashedCount++;
    let brokenFenceCount = 0;
    const fns = w.fences || [];
    for (let i = 0; i < fns.length; i++) if (fns[i].broken) brokenFenceCount++;
    let foundEvCount = 0;
    const evs = w.evidence || [];
    for (let i = 0; i < evs.length; i++) if (evs[i].found) foundEvCount++;

    let hazStateCount = 0;
    if (hazList) {
      for (let i = 0; i < hazList.length; i++) {
        const h = hazList[i];
        if (h && !h.disarmed && !h.toppled) hazStateCount++;
      }
    }
    let genMask = 0;
    const gens = w.generators || [];
    for (let i = 0; i < gens.length; i++) if (gens[i].active) genMask |= (1 << i);
    const towerSt = w.cellTower ? w.cellTower.state : '';
    const evacOn = (w.evacCar && w.evacCar.active) ? 1 : 0;
    return `${smashedCount}:${brokenFenceCount}:${foundEvCount}:${hazList ? hazList.length : 0}:${hazStateCount}:g${genMask}:t${towerSt}:e${evacOn}:b${bmtState || 0}`;
  }

  function prebuild(opts) {
    opts = opts || {};
    const w = opts.world;
    if (!w) return;
    const forestRing = !!opts.forestRing;
    const hazList = opts.hazards || null;
    ensureConeSprites();
    if (!staticCache || staticCache.world !== w || staticCache.forestRing !== forestRing) {
      staticCache = buildStaticMapLayer(w, forestRing);
      midCache = null;
    }
    const bmtState = (w.secretBasement && !w.secretBasement.locked) ? 2 : (opts.basementKeyTaken ? 1 : 0);
    const midKey = computeMidKey(w, hazList, bmtState);
    if (!midCache || midCache.world !== w || midCache.forestRing !== forestRing || midCache.key !== midKey) {
      midCache = {
        world: w,
        forestRing,
        key: midKey,
        canvas: buildMidMapLayer(staticCache, w, forestRing, hazList, bmtState),
      };
    }
    // Warm up the destination canvas surface so first map pickup doesn't stall on texture upload
    const canvas = document.getElementById('map-canvas');
    if (canvas) {
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
      g.drawImage(midCache.canvas, 0, 0);
      lastDrawKey = '';
    }
  }

  function drawAdminOverlay(g, opts, w, toX, toY) {
    // 1. Pre-evac Evacuation Car outline (normal map only draws it once active)
    if (w.evacCar && !w.evacCar.active && w.evacCar.pos) {
      const ex = toX(w.evacCar.pos.x), ey = toY(w.evacCar.pos.z);
      g.save();
      g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      g.fillStyle = 'rgba(255, 255, 255, 0.16)';
      g.lineWidth = 1.6;
      g.setLineDash([3, 3]);
      g.fillRect(ex - 5, ey - 8, 10, 16);
      g.strokeRect(ex - 5, ey - 8, 10, 16);
      g.setLineDash([]);
      g.textAlign = 'center';
      g.font = 'bold 8px monospace';
      drawOutlinedText(g, 'EVAC', ex, ey - 11, '#d8eeff', '#091018', 2.6);
      g.restore();
    }

    // 2. Uncollected Town Wall Map pickup
    if (w.wallMap && !w.wallMap.taken && w.wallMap.pos) {
      const mx = toX(w.wallMap.pos.x), my = toY(w.wallMap.pos.z);
      g.fillStyle = '#f5e7bd';
      g.strokeStyle = '#33220a';
      g.lineWidth = 1.5;
      g.fillRect(mx - 4, my - 4, 8, 8);
      g.strokeRect(mx - 4, my - 4, 8, 8);
      g.textAlign = 'center';
      g.font = 'bold 7.5px monospace';
      drawOutlinedText(g, 'MAP', mx, my - 7, '#fff2c4', '#1c1205', 2.4);
    }

    // 3. Unfound Evidence Locations
    if (w.evidence && w.evidence.length) {
      for (let i = 0; i < w.evidence.length; i++) {
        const ev = w.evidence[i];
        if (!ev || ev.found || !ev.pos) continue;
        const ex = toX(ev.pos.x), ey = toY(ev.pos.z);
        g.fillStyle = '#2fe0ff';
        g.strokeStyle = '#071b24';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(ex, ey - 6);
        g.lineTo(ex + 6, ey);
        g.lineTo(ex, ey + 6);
        g.lineTo(ex - 6, ey);
        g.closePath();
        g.fill();
        g.stroke();
        g.textAlign = 'center';
        g.font = 'bold 8px monospace';
        const tag = ev.name ? ('EV:' + String(ev.name).split(' ')[0].toUpperCase()) : 'EVIDENCE';
        drawOutlinedText(g, tag, ex, ey - 8, '#8bf5ff', '#041219', 2.6);
      }
    }

    // 4. Remaining Red Fuel Cans
    if (w.fuelCans && w.fuelCans.length) {
      for (let i = 0; i < w.fuelCans.length; i++) {
        const c = w.fuelCans[i];
        if (!c || c.taken || !c.pos) continue;
        const fx = toX(c.pos.x), fy = toY(c.pos.z);
        g.fillStyle = '#ff5722';
        g.strokeStyle = '#1f0802';
        g.lineWidth = 1.5;
        g.fillRect(fx - 4, fy - 5, 8, 10);
        g.strokeRect(fx - 4, fy - 5, 8, 10);
        g.textAlign = 'center';
        g.font = 'bold 7.5px monospace';
        drawOutlinedText(g, 'FUEL', fx, fy - 7, '#ffb685', '#210802', 2.4);
      }
    }

    // 4b. Rooftop Satellite Dish (Admin Intel)
    if (w.satelliteDish && !w.satelliteDish.taken && w.satelliteDish.pos) {
      const sx = toX(w.satelliteDish.pos.x), sy = toY(w.satelliteDish.pos.z);
      g.fillStyle = '#5ee8ff';
      g.strokeStyle = '#071b24';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(sx, sy, 5, 0, Math.PI * 2); g.fill(); g.stroke();
      g.textAlign = 'center';
      g.font = 'bold 7.5px monospace';
      drawOutlinedText(g, 'DISH', sx, sy - 8, '#a6f4ff', '#071b24', 2.4);
    }

    // 5. Extra Generator Status Halos (highlight power readiness)
    if (w.generators && w.generators.length) {
      for (let i = 0; i < w.generators.length; i++) {
        const gen = w.generators[i];
        if (!gen || !gen.pos) continue;
        const gx = toX(gen.pos.x), gy = toY(gen.pos.z);
        g.strokeStyle = gen.active ? 'rgba(72, 255, 148, 0.85)' : 'rgba(255, 194, 72, 0.85)';
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(gx, gy, 9, 0, Math.PI * 2); g.stroke();
      }
    }

    // 6. Live Entities (Trailhound, Mimic, Timber Mimics, Root-Snares, Carrion Flocks, Moths, Sneaky, Fast One, Siren Head)
    const ev285 = opts.entitiesV285;
    if (ev285) {
      // Root-Snares (armed)
      const snares = ev285.snares || [];
      for (let i = 0; i < snares.length; i++) {
        const s = snares[i];
        if (!s || s.cooldown > 0 || !s.pos) continue;
        const sx = toX(s.pos.x), sy = toY(s.pos.z);
        g.strokeStyle = '#c880ff';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(sx - 3.5, sy - 3.5); g.lineTo(sx + 3.5, sy + 3.5);
        g.moveTo(sx + 3.5, sy - 3.5); g.lineTo(sx - 3.5, sy + 3.5);
        g.stroke();
      }
      // Carrion Flocks (ready)
      const flocks = ev285.flocks || [];
      for (let i = 0; i < flocks.length; i++) {
        const fl = flocks[i];
        if (!fl || fl.cooldown > 0 || !fl.pos) continue;
        const cx = toX(fl.pos.x), cy = toY(fl.pos.z);
        g.fillStyle = '#c43bff';
        g.strokeStyle = '#180524';
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill(); g.stroke();
        g.textAlign = 'center'; g.font = 'bold 7px monospace';
        drawOutlinedText(g, 'CROWS', cx, cy - 6, '#e8a8ff', '#160420', 2.4);
      }
      // Timber Mimics
      const timbers = ev285.timbers || [];
      for (let i = 0; i < timbers.length; i++) {
        const t = timbers[i];
        if (!t || !t.pos) continue;
        const tx = toX(t.pos.x), ty = toY(t.pos.z);
        const awake = t.state === 'stalk';
        g.fillStyle = awake ? '#ff6f24' : '#5ed672';
        g.strokeStyle = '#0d1a0f';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(tx, ty - 5.5); g.lineTo(tx + 5, ty + 4); g.lineTo(tx - 5, ty + 4);
        g.closePath();
        g.fill(); g.stroke();
        g.textAlign = 'center'; g.font = 'bold 7.5px monospace';
        drawOutlinedText(g, awake ? 'PINE!' : 'PINE', tx, ty - 7, awake ? '#ffae66' : '#a8ffba', '#0b140d', 2.4);
      }
      // Trailhound
      if (ev285.hound && ev285.hound.state !== 'cooldown' && ev285.hound.pos) {
        const hx = toX(ev285.hound.pos.x), hy = toY(ev285.hound.pos.z);
        const lunge = ev285.hound.state === 'lunge';
        g.fillStyle = lunge ? '#ff3a29' : '#ffa726';
        g.strokeStyle = '#1f0b02';
        g.lineWidth = 1.8;
        g.beginPath(); g.arc(hx, hy, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
        g.textAlign = 'center'; g.font = 'bold 8px monospace';
        drawOutlinedText(g, lunge ? 'HOUND!' : 'HOUND', hx, hy - 8, lunge ? '#ff9d94' : '#ffd27a', '#1b0902', 2.6);
      }
      // The Mimic
      if (ev285.mimic && ev285.mimic.state !== 'cooldown' && ev285.mimic.pos) {
        const mx = toX(ev285.mimic.pos.x), my = toY(ev285.mimic.pos.z);
        g.strokeStyle = '#e49cff';
        g.lineWidth = 2;
        g.beginPath(); g.arc(mx, my, 8, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#12081c';
        g.beginPath(); g.arc(mx, my, 4.5, 0, Math.PI * 2); g.fill();
        g.textAlign = 'center'; g.font = 'bold 8px monospace';
        drawOutlinedText(g, 'MIMIC', mx, my - 10, '#f3c2ff', '#160521', 2.6);
      }
    }

    // Moths (active)
    if (opts.moths && Array.isArray(opts.moths.moths)) {
      const ms = opts.moths.moths;
      for (let i = 0; i < ms.length; i++) {
        const m = ms[i];
        if (!m || !m.active || !m.g || !m.g.position) continue;
        const mx = toX(m.g.position.x), my = toY(m.g.position.z);
        g.fillStyle = (m.lit && m.lit > 0.1) ? '#ffffff' : '#b7d4ff';
        g.strokeStyle = '#0e1929';
        g.lineWidth = 1.3;
        g.fillRect(mx - 3, my - 3, 6, 6);
        g.strokeRect(mx - 3, my - 3, 6, 6);
      }
    }

    // The Sneaky One
    if (opts.sneaky && (opts.sneaky.attacking || (opts.sneaky.root && opts.sneaky.root.visible))) {
      const sp = (opts.sneaky.root && opts.sneaky.root.position) || opts.sneaky.headPos;
      if (sp) {
        const sx = toX(sp.x), sy = toY(sp.z);
        g.fillStyle = '#ff44cc';
        g.strokeStyle = '#24051c';
        g.lineWidth = 1.8;
        g.beginPath(); g.arc(sx, sy, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
        g.textAlign = 'center'; g.font = 'bold 8px monospace';
        drawOutlinedText(g, 'SNEAKY', sx, sy - 8, '#ffb3eb', '#21031a', 2.6);
      }
    }

    // The Fast One
    if (opts.fastone && opts.fastone.state !== 'idle' && opts.fastone.pos) {
      const fx = toX(opts.fastone.pos.x), fy = toY(opts.fastone.pos.z);
      g.fillStyle = '#ff1744';
      g.strokeStyle = '#fff0f3';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(fx, fy - 7); g.lineTo(fx + 7, fy); g.lineTo(fx, fy + 7); g.lineTo(fx - 7, fy);
      g.closePath();
      g.fill(); g.stroke();
      g.textAlign = 'center'; g.font = 'bold 8.5px monospace';
      drawOutlinedText(g, 'FAST ONE', fx, fy - 10, '#ff8aa1', '#210006', 2.8);
    }

    // Siren Head
    if (opts.siren && opts.siren.pos) {
      const shx = toX(opts.siren.pos.x), shy = toY(opts.siren.pos.z);
      g.save();
      g.strokeStyle = opts.siren.berserk ? 'rgba(255, 36, 36, 0.95)' : 'rgba(255, 72, 64, 0.72)';
      g.lineWidth = opts.siren.berserk ? 2.4 : 1.8;
      g.beginPath(); g.arc(shx, shy, 13, 0, Math.PI * 2); g.stroke();
      g.translate(shx, shy);
      g.rotate(-(opts.siren.yaw || 0));
      g.fillStyle = opts.siren.berserk ? '#ff1e1e' : '#ff4034';
      g.strokeStyle = '#fff5f5';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(0, -10); g.lineTo(7, 7); g.lineTo(0, 3.5); g.lineTo(-7, 7);
      g.closePath();
      g.fill(); g.stroke();
      g.restore();

      const tag = opts.siren.berserk
        ? 'SIREN [BERSERK]'
        : `SIREN [${String(opts.siren.state || 'calm').toUpperCase()}]`;
      g.textAlign = 'center';
      g.font = 'bold 8.5px monospace';
      drawOutlinedText(g, tag, Math.max(46, Math.min(shx, MAP_SIZE - 46)), Math.max(24, shy - 14), '#ff8f85', '#1a0202', 3.0);
    }
  }

  function buildAdminDrawKey(opts, w) {
    let evMask = 0;
    const evs = w.evidence || [];
    for (let i = 0; i < evs.length; i++) if (evs[i] && evs[i].found) evMask |= (1 << i);
    let fuelMask = 0;
    const fcs = w.fuelCans || [];
    for (let i = 0; i < fcs.length; i++) if (fcs[i] && !fcs[i].taken) fuelMask |= (1 << i);
    const wm = (w.wallMap && !w.wallMap.taken) ? 1 : 0;
    const sd = (w.satelliteDish && !w.satelliteDish.taken) ? 1 : 0;
    const sh = opts.siren && opts.siren.pos ? `${opts.siren.pos.x.toFixed(1)},${opts.siren.pos.z.toFixed(1)},${opts.siren.state},${opts.siren.berserk ? 1 : 0}` : '-';
    const fo = opts.fastone && opts.fastone.state !== 'idle' && opts.fastone.pos ? `${opts.fastone.state}:${opts.fastone.pos.x.toFixed(1)},${opts.fastone.pos.z.toFixed(1)}` : '-';
    const sk = opts.sneaky && (opts.sneaky.attacking || (opts.sneaky.root && opts.sneaky.root.visible)) && opts.sneaky.root ? `${opts.sneaky.root.position.x.toFixed(1)},${opts.sneaky.root.position.z.toFixed(1)}` : '-';
    const ev = opts.entitiesV285;
    const hd = ev && ev.hound && ev.hound.state !== 'cooldown' ? `${ev.hound.state}:${ev.hound.pos.x.toFixed(1)},${ev.hound.pos.z.toFixed(1)}` : '-';
    const mm = ev && ev.mimic && ev.mimic.state !== 'cooldown' ? `${ev.mimic.state}:${ev.mimic.pos.x.toFixed(1)},${ev.mimic.pos.z.toFixed(1)}` : '-';
    let tm = '';
    if (ev && ev.timbers) {
      for (let i = 0; i < ev.timbers.length; i++) {
        const t = ev.timbers[i];
        tm += `${t.state === 'stalk' ? 1 : 0}${t.pos.x.toFixed(0)},${t.pos.z.toFixed(0)};`;
      }
    }
    let mCount = 0;
    if (opts.moths && opts.moths.moths) {
      for (let i = 0; i < opts.moths.moths.length; i++) if (opts.moths.moths[i].active) mCount++;
    }
    return `ADM|ev${evMask}|f${fuelMask}|wm${wm}|sd${sd}|sh(${sh})|fo(${fo})|sk(${sk})|hd(${hd})|mm(${mm})|tm(${tm})|m${mCount}`;
  }

  function drawTownMap(opts) {
    opts = opts || {};
    const canvas = document.getElementById('map-canvas');
    const w = opts.world;
    const player = opts.player;
    if (!canvas || !w || !player) return;
    const forestRing = !!opts.forestRing;
    const isAdmin = !!opts.adminMap;
    if (!staticCache || staticCache.world !== w || staticCache.forestRing !== forestRing) {
      staticCache = buildStaticMapLayer(w, forestRing);
      midCache = null;
      lastDrawKey = '';
    }

    const hazList = opts.hazards || null;
    const bmtState = (w.secretBasement && !w.secretBasement.locked) ? 2 : (opts.basementKeyTaken ? 1 : 0);
    const midKey = computeMidKey(w, hazList, bmtState);
    if (!midCache || midCache.world !== w || midCache.forestRing !== forestRing || midCache.key !== midKey) {
      midCache = {
        world: w,
        forestRing,
        key: midKey,
        canvas: buildMidMapLayer(staticCache, w, forestRing, hazList, bmtState),
      };
      lastDrawKey = '';
    }

    const hintTarget = opts.hintTarget;
    const remotes = opts.remotePlayers || [];
    let remoteKey = '';
    for (let ri = 0; ri < remotes.length; ri++) {
      const rp = remotes[ri];
      if (!rp || !rp.pos) continue;
      remoteKey += `|${rp.id}:${rp.alive ? 1 : 0}:${rp.pos.x.toFixed(1)},${rp.pos.z.toFixed(1)},${(rp.yaw || 0).toFixed(2)},${rp.flashOn ? 1 : 0}`;
    }
    const adminKey = isAdmin ? ('|' + buildAdminDrawKey(opts, w)) : '';
    const drawKey = `${midKey}|${isAdmin ? 1 : 0}|${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)},${player.yaw.toFixed(2)},${player.flashOn ? 1 : 0}|${hintTarget && !hintTarget.found ? hintTarget.id : ''}${remoteKey}${adminKey}`;
    if (drawKey !== lastDrawKey) {
      lastDrawKey = drawKey;
      const cones = ensureConeSprites();
      const { toX, toY } = staticCache;
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
      g.drawImage(midCache.canvas, 0, 0);

      if (isAdmin) {
        drawAdminOverlay(g, opts, w, toX, toY);
      }

      // Active Hint target marker (amber ring)
      if (hintTarget && !hintTarget.found && hintTarget.pos) {
        const hx = toX(hintTarget.pos.x), hy = toY(hintTarget.pos.z);
        g.strokeStyle = '#d48806';
        g.lineWidth = 2.2;
        g.beginPath(); g.arc(hx, hy, 10, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#ffbf2b';
        g.font = 'bold 12px monospace';
        g.textAlign = 'center';
        g.fillText('?', hx, hy + 4);
      }

      // Remote teammates on the survey map
      for (let ri = 0; ri < remotes.length; ri++) {
        const rp = remotes[ri];
        if (!rp || !rp.pos) continue;
        const rx = toX(rp.pos.x), ry = toY(rp.pos.z);
        if (!rp.alive) {
          g.strokeStyle = rp.color || '#888';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(rx - 4, ry - 4); g.lineTo(rx + 4, ry + 4);
          g.moveTo(rx + 4, ry - 4); g.lineTo(rx - 4, ry + 4);
          g.stroke();
          continue;
        }
        g.save();
        g.translate(rx, ry);
        g.rotate(-(rp.yaw || 0));
        if (rp.flashOn) {
          const hs = cones.remoteLit.width * 0.5;
          g.drawImage(cones.remoteLit, -hs, -hs);
        }
        g.fillStyle = rp.color || '#4a78a8';
        g.strokeStyle = '#fffaf0';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, -9);
        g.lineTo(6, 6);
        g.lineTo(0, 2.5);
        g.lineTo(-6, 6);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }

      // Player view cone + live directional chevron (at yaw=0, fwd=-Z => -Y on canvas; rotate by -player.yaw)
      const px = toX(player.pos.x), py = toY(player.pos.z);
      g.save();
      g.translate(px, py);
      g.rotate(-player.yaw);
      const localCone = player.flashOn ? cones.localLit : cones.localDim;
      const lhs = localCone.width * 0.5;
      g.drawImage(localCone, -lhs, -lhs);

      g.fillStyle = '#d11a1a';
      g.strokeStyle = '#fffaf0';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -11);
      g.lineTo(7.5, 7.5);
      g.lineTo(0, 3.5);
      g.lineTo(-7.5, 7.5);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }

    // Zone text readout
    const zEl = document.getElementById('map-zone');
    if (zEl) {
      let zone = 'HOLLOW CREEK STREETS';
      if (player.hidden) zone = 'HIDING SPOT';
      else if (player.indoor) {
        let curBuildingName = null;
        for (let i = 0; i < (w.enterables || []).length; i++) {
          const ent = w.enterables[i];
          const b = ent && ent.building;
          if (!b || b.smashed) continue;
          if (player.pos.x > b.minX && player.pos.x < b.maxX && player.pos.z > b.minZ && player.pos.z < b.maxZ) {
            curBuildingName = ent.poiLabel || null;
            break;
          }
        }
        const levelTag = player.pos.y > 2.2 ? ' (UPPER / ROOF)' : '';
        zone = curBuildingName ? `${curBuildingName.toUpperCase()}${levelTag}` : (player.pos.y > 2.2 ? 'INDOORS (UPPER / ROOF)' : 'INSIDE BUILDING');
      } else if (w.lookout && Math.hypot(player.pos.x - w.lookout.x, player.pos.z - w.lookout.z) < 6) zone = 'FIRE LOOKOUT TOWER';
      else if (w.cellTower && Math.hypot(player.pos.x - w.cellTower.pos.x, player.pos.z - w.cellTower.pos.z) < 6.5) zone = player.pos.y > 10 ? 'CELL TOWER DECK' : `${(w.cellTower.siteLabel || 'WOODLAND').toUpperCase()} CELL TOWER`;
      else if (w.isForest && w.isForest(player.pos)) zone = 'WOODLAND PERIMETER';
      let extra = '';
      if (isAdmin && opts.siren && opts.siren.pos) {
        const shD = Math.round(Math.hypot(opts.siren.pos.x - player.pos.x, opts.siren.pos.z - player.pos.z));
        extra = `  ·  ADMIN INTEL  ·  SH:${shD}m`;
      }
      const nextZoneText = `${zone}  ·  ${opts.evidenceCount || 0}/${opts.evidenceNeeded || 5} EVIDENCE${extra}`;
      if (nextZoneText !== lastZoneText) {
        lastZoneText = nextZoneText;
        zEl.textContent = nextZoneText;
      }
    }
  }

  LO.Map = {
    prebuild,
    draw: drawTownMap,
    resetCache,
  };
})();
