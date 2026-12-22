// ============================================================
//  THE LOUD ONE — death transition
//  The screen floods red, red static eats the picture, then it
//  switches off like an old television (collapsing to a line and
//  a dot) before flicking back on into the death screen.
// ============================================================
(function () {
  const cv = document.createElement('canvas');
  cv.id = 'tvfx';
  cv.style.display = 'none';
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  let _cvVisible = false;
  function setVisible(on) {
    const v = !!on;
    if (v === _cvVisible) return;
    _cvVisible = v;
    cv.style.display = v ? 'block' : 'none';
  }
  // static is drawn at low resolution and scaled up (cheap and suitably grainy)
  const noise = document.createElement('canvas');
  const ng = noise.getContext('2d');
  let nImg = null;

  let phase = 'none', t = 0, onBlack = null, onDone = null;
  let berserkDrawn = false;
  const shockRings = [];
  const _edgeGrads = { w: 0, h: 0, band: 0, gL: null, gR: null, gT: null, gB: null };
  function ensureEdgeGrads(W, H, band) {
    const qBand = Math.max(12, Math.round(band / 4) * 4);
    if (_edgeGrads.w === W && _edgeGrads.h === H && _edgeGrads.band === qBand && _edgeGrads.gL) return _edgeGrads;
    _edgeGrads.w = W; _edgeGrads.h = H; _edgeGrads.band = qBand;
    const gL = g.createLinearGradient(0, 0, qBand, 0);
    gL.addColorStop(0, 'rgba(255, 24, 24, 0.44)'); gL.addColorStop(1, 'rgba(255, 24, 24, 0)');
    const gR = g.createLinearGradient(W, 0, W - qBand, 0);
    gR.addColorStop(0, 'rgba(28, 240, 255, 0.40)'); gR.addColorStop(1, 'rgba(28, 240, 255, 0)');
    const gT = g.createLinearGradient(0, 0, 0, qBand * 0.75);
    gT.addColorStop(0, 'rgba(255, 42, 20, 0.36)'); gT.addColorStop(1, 'rgba(255, 42, 20, 0)');
    const gB = g.createLinearGradient(0, H, 0, H - qBand * 0.75);
    gB.addColorStop(0, 'rgba(40, 215, 255, 0.32)'); gB.addColorStop(1, 'rgba(40, 215, 255, 0)');
    _edgeGrads.gL = gL; _edgeGrads.gR = gR; _edgeGrads.gT = gT; _edgeGrads.gB = gB;
    return _edgeGrads;
  }
  const OFF = 0.16, ON = 0.65;
  let BLACK = 1.9;
  // when each stage happens (seconds after death). fast = the sped-up version, slow = the long recording
  const PROFILES = {
    fast: { silIn: 0.15, silFade: 1.3, silGone: 1.9, statIn: 1.2, statFull: 1.9, grey: 1.9, end: 2.25, roomAt: 4.31 },
    slow: { silIn: 0.2, silFade: 2.9, silGone: 3.8, statIn: 2.6, statFull: 3.8, grey: 4.2, end: 5.02, roomAt: 8.78 },
  };


  function size() {
    const iw = Math.max(320, window.innerWidth || 960);
    const ih = Math.max(180, window.innerHeight || 540);
    const sc = Math.min(1, 960 / iw, 540 / ih);
    cv.width = Math.max(320, Math.round(iw * sc));
    cv.height = Math.max(180, Math.round(ih * sc));
    noise.width = Math.max(160, Math.round(cv.width / 3));
    noise.height = Math.max(90, Math.round(cv.height / 3));
    nImg = ng.createImageData(noise.width, noise.height);
    _edgeGrads.w = 0;
  }
  size();
  window.addEventListener('resize', size);

  // red: 0..1 how red the static is (1 = deep red, 0 = grey)
  function makeNoise(red) {
    const d = nImg.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.random() * 255;
      d[i] = v; d[i + 1] = v * (1 - red * 0.85); d[i + 2] = v * (1 - red * 0.85); d[i + 3] = 255;
    }
    ng.putImageData(nImg, 0, 0);
  }

  // dark silhouettes drawn into the red (sc = size in px, centred at 0,0)
  const SIL = {
    siren(g, s, k) {
      const pulse = Math.abs(Math.sin(k * 26));
      const sway = Math.sin(k * 18) * 0.04;
      g.save();
      g.rotate(sway);
      // expanding crimson/amber speaker shockwave rings radiating from horns
      for (let w = 0; w < 3; w++) {
        const phase = (k * 3.8 + w / 3) % 1;
        const rad = s * (0.14 + phase * 0.42);
        const alpha = (1 - phase) * 0.55;
        g.strokeStyle = w % 2 === 0 ? `rgba(255,65,25,${alpha})` : `rgba(255,165,45,${alpha * 0.85})`;
        g.lineWidth = s * (0.012 * (1 - phase) + 0.003);
        [-1, 1].forEach(d => {
          g.beginPath();
          g.arc(d * s * 0.34, -s * 0.24, rad, d > 0 ? -0.95 : Math.PI - 0.95, d > 0 ? 0.95 : Math.PI + 0.95);
          g.stroke();
        });
      }
      // gaunt skeletal torso, neck & reaching arms
      g.fillStyle = 'rgba(10,0,0,0.95)'; g.strokeStyle = 'rgba(10,0,0,0.95)'; g.lineCap = 'round';
      g.lineWidth = s * 0.042;
      g.beginPath(); g.moveTo(0, -s * 0.34); g.lineTo(0, s * 0.62); g.stroke();
      g.lineWidth = s * 0.028;
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(d * s * 0.14, s * 0.02);
        g.quadraticCurveTo(d * s * 0.32, s * 0.14, d * s * 0.42, s * 0.44);
        g.stroke();
      });
      // splayed ribcage bars
      g.lineWidth = s * 0.015;
      for (let i = 0; i < 8; i++) {
        const ry = s * (0.04 + i * 0.055);
        g.beginPath();
        g.moveTo(-s * (0.17 - i * 0.008), ry);
        g.quadraticCurveTo(0, ry - s * 0.025, s * (0.17 - i * 0.008), ry + Math.sin(k * 30 + i) * s * 0.01);
        g.stroke();
      }
      // twin megaphones with blazing inner cones
      [-1, 1].forEach((d, idx) => {
        const yOff = idx === 0 ? -s * 0.27 : -s * 0.21;
        g.fillStyle = 'rgba(10,0,0,0.96)';
        g.beginPath();
        g.moveTo(d * s * 0.02, yOff);
        g.lineTo(d * s * 0.36, yOff - s * 0.17);
        g.lineTo(d * s * 0.36, yOff + s * 0.17);
        g.closePath(); g.fill();
        // glowing orange-red horn interior
        g.fillStyle = `rgba(255,${Math.round(75 + pulse * 105)},30,${0.7 + pulse * 0.28})`;
        g.beginPath();
        g.ellipse(d * s * 0.36, yOff, s * (0.045 + pulse * 0.015), s * 0.155, 0, 0, 7);
        g.fill();
        g.fillStyle = 'rgba(15,0,0,0.92)';
        g.beginPath(); g.ellipse(d * s * 0.36, yOff, s * 0.016, s * 0.06, 0, 0, 7); g.fill();
      });
      // dangling wire coils
      g.strokeStyle = 'rgba(18,0,0,0.9)'; g.lineWidth = s * 0.009;
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(d * s * 0.18, -s * 0.16);
        g.quadraticCurveTo(d * s * 0.26, s * 0.02, d * s * 0.11, s * 0.16);
        g.stroke();
      });
      g.restore();
    },
    tenant(g, s, k) {
      const throb = 1 + Math.sin(k * 34) * 0.05;
      const slitW = s * (0.028 + Math.abs(Math.sin(k * 20)) * 0.016);
      // steel locker door slats prying violently outward
      g.fillStyle = 'rgba(14,8,10,0.92)';
      [-1, 1].forEach(d => {
        g.save();
        g.translate(d * s * 0.42, 0);
        g.rotate(d * (0.12 + Math.sin(k * 24) * 0.05));
        g.fillRect(-s * 0.09, -s * 0.56, s * 0.18, s * 1.12);
        g.fillStyle = 'rgba(120,145,175,0.45)';
        for (let sl = -3; sl <= 3; sl++) {
          g.fillRect(-s * 0.055, sl * s * 0.12, s * 0.11, s * 0.022);
        }
        g.restore();
        g.fillStyle = 'rgba(14,8,10,0.92)';
      });
      // colossal almond eye cavity
      g.fillStyle = 'rgba(10,0,0,0.96)';
      g.beginPath();
      g.moveTo(-s * 0.54, 0);
      g.quadraticCurveTo(0, -s * 0.39 * throb, s * 0.54, 0);
      g.quadraticCurveTo(0, s * 0.39 * throb, -s * 0.54, 0);
      g.fill();
      // blood-veined crimson sclera radial burst
      g.strokeStyle = 'rgba(255,40,25,0.72)'; g.lineWidth = s * 0.01;
      for (let v = 0; v < 12; v++) {
        const a = (v / 12) * Math.PI * 2 + Math.sin(k * 12) * 0.05;
        g.beginPath();
        g.moveTo(Math.cos(a) * s * 0.17, Math.sin(a) * s * 0.13);
        g.lineTo(Math.cos(a) * s * 0.42, Math.sin(a) * s * 0.22);
        g.stroke();
      }
      // glowing amber-crimson iris + vertical slit pupil + cold glint
      g.fillStyle = 'rgba(255,58,28,0.92)';
      g.beginPath(); g.arc(0, 0, s * 0.185 * throb, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,175,55,0.7)';
      g.beginPath(); g.arc(0, 0, s * 0.125 * throb, 0, 7); g.fill();
      g.fillStyle = 'rgba(5,0,0,0.98)';
      g.beginPath(); g.ellipse(0, 0, slitW, s * 0.165 * throb, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,245,220,0.9)';
      g.beginPath(); g.arc(-s * 0.055, -s * 0.075, s * 0.026, 0, 7); g.fill();
      // prying shadow fingers clutching eyelid edges
      g.strokeStyle = 'rgba(8,0,0,0.96)'; g.lineWidth = s * 0.032; g.lineCap = 'round';
      [-1, 1].forEach(d => {
        for (let f = 0; f < 3; f++) {
          const fx = d * s * (0.24 + f * 0.075);
          g.beginPath();
          g.moveTo(fx + d * s * 0.12, -s * 0.45);
          g.lineTo(fx, -s * (0.18 - f * 0.03));
          g.stroke();
        }
      });
    },
    silent(g, s, k) {
      const tw = Math.sin(k * 38) * s * 0.025;
      // chromatic ghostly VHS double-exposure smear in pale cyan-blue
      g.fillStyle = 'rgba(130,225,255,0.28)';
      g.beginPath(); g.ellipse(tw * 1.8 - s * 0.025, -s * 0.25, s * 0.145, s * 0.205, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,40,60,0.28)';
      g.beginPath(); g.ellipse(-tw * 1.8 + s * 0.025, -s * 0.25, s * 0.145, s * 0.205, 0, 0, 7); g.fill();
      // looming gaunt void silhouette
      g.fillStyle = 'rgba(8,0,0,0.95)'; g.strokeStyle = 'rgba(8,0,0,0.95)'; g.lineCap = 'round';
      // narrow shoulders & elongated waist
      g.beginPath();
      g.moveTo(-s * 0.3, s * 0.56);
      g.lineTo(-s * 0.26, -s * 0.06);
      g.quadraticCurveTo(0, -s * 0.15, s * 0.26, -s * 0.06);
      g.lineTo(s * 0.3, s * 0.56);
      g.closePath(); g.fill();
      // stretched featureless pale-grey skull looming down
      g.fillStyle = 'rgba(195,205,215,0.85)';
      g.beginPath(); g.ellipse(tw * 0.4, -s * 0.24, s * 0.14, s * 0.2, 0, 0, 7); g.fill();
      // sunken abyssal eye hollows + icy white pinprick stare
      g.fillStyle = 'rgba(6,0,0,0.98)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.ellipse(tw * 0.4 + d * s * 0.056, -s * 0.28, s * 0.036, s * 0.052, d * -0.1, 0, 7); g.fill();
      });
      g.fillStyle = 'rgba(215,245,255,0.96)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.arc(tw * 0.4 + d * s * 0.056, -s * 0.28, s * 0.011, 0, 7); g.fill();
      });
      // warped vertical static jaw gap
      g.fillStyle = 'rgba(6,0,0,0.98)';
      g.beginPath(); g.ellipse(tw * 0.4, -s * 0.11, s * 0.048, s * (0.08 + Math.abs(Math.sin(k * 22)) * 0.025), 0, 0, 7); g.fill();
      // razor-thin skeletal fingers clawing forward from lower corners
      g.strokeStyle = 'rgba(8,0,0,0.96)'; g.lineWidth = s * 0.022;
      [-1, 1].forEach(d => {
        for (let f = 0; f < 4; f++) {
          g.beginPath();
          g.moveTo(d * s * (0.38 - f * 0.045), s * 0.58);
          g.lineTo(d * s * (0.28 - f * 0.04), s * (0.14 + f * 0.035));
          g.stroke();
        }
      });
    },
    moth(g, s, k) {
      const fl = Math.sin(k * 52) * s * 0.075;
      // frantic pale dusty wing afterimages
      g.fillStyle = 'rgba(210,195,165,0.22)';
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(0, -s * 0.16);
        g.lineTo(d * s * 0.64, -s * 0.44 - fl);
        g.lineTo(d * s * 0.56, s * 0.04 - fl * 0.5);
        g.closePath(); g.fill();
      });
      // massive forewings & scalloped hindwings
      g.fillStyle = 'rgba(12,6,4,0.94)';
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(0, -s * 0.16);
        g.lineTo(d * s * 0.32, -s * 0.44 + fl);
        g.lineTo(d * s * 0.6, -s * 0.28 + fl * 0.6);
        g.lineTo(d * s * 0.5, s * 0.04);
        g.lineTo(0, -s * 0.02);
        g.closePath(); g.fill();
        g.beginPath();
        g.moveTo(0, -s * 0.02);
        g.lineTo(d * s * 0.45, s * 0.08 - fl * 0.4);
        g.lineTo(d * s * 0.3, s * 0.34);
        g.lineTo(0, s * 0.16);
        g.closePath(); g.fill();
      });
      // glowing golden-amber & crimson eyespots on wings
      [-1, 1].forEach(d => {
        g.fillStyle = 'rgba(255,180,55,0.9)';
        g.beginPath(); g.arc(d * s * 0.38, -s * 0.2 + fl * 0.4, s * 0.072, 0, 7); g.fill();
        g.fillStyle = 'rgba(20,5,0,0.96)';
        g.beginPath(); g.arc(d * s * 0.38, -s * 0.2 + fl * 0.4, s * 0.042, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,55,25,0.95)';
        g.beginPath(); g.arc(d * s * 0.38, -s * 0.2 + fl * 0.4, s * 0.018, 0, 7); g.fill();
      });
      // furry pale thorax tuft & segmented body
      g.fillStyle = 'rgba(215,205,185,0.88)';
      g.beginPath(); g.ellipse(0, -s * 0.12, s * 0.095, s * 0.14, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(12,6,4,0.96)';
      g.beginPath(); g.ellipse(0, s * 0.14, s * 0.07, s * 0.24, 0, 0, 7); g.fill();
      // glossy head + plumed antennae + glowing compound crimson-gold eyes
      g.beginPath(); g.ellipse(0, -s * 0.28, s * 0.085, s * 0.09, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(235,215,175,0.88)'; g.lineWidth = s * 0.012;
      [-1, 1].forEach(d => {
        g.beginPath(); g.moveTo(d * s * 0.03, -s * 0.35);
        g.quadraticCurveTo(d * s * 0.12, -s * 0.5, d * s * 0.26, -s * 0.52 + fl * 0.2); g.stroke();
      });
      g.fillStyle = 'rgba(255,80,35,0.96)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.ellipse(d * s * 0.046, -s * 0.27, s * 0.036, s * 0.048, d * -0.15, 0, 7); g.fill();
      });
      g.fillStyle = 'rgba(255,220,120,0.95)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.arc(d * s * 0.042, -s * 0.285, s * 0.012, 0, 7); g.fill();
      });
    },
    sneaky(g, s, k) {
      const chomp = Math.abs(Math.sin(k * 28)) * s * 0.032;
      const twitchX = Math.sin(k * 43) * s * 0.008;
      const twitchY = Math.cos(k * 37) * s * 0.006;
      const tilt = Math.sin(k * 19) * 0.045;
      const blink = (Math.sin(k * 23) > 0.94) ? 0.18 : 1.0;

      const drawFace = (ox, oy, alpha, eyeCol, teethCol, glowCol, shadowScale) => {
        g.save();
        g.globalAlpha *= alpha;
        g.translate(ox, oy);
        g.rotate(tilt);

        // Two eerie floating arched eyes with narrow vertical slit pupils
        g.shadowColor = glowCol;
        g.shadowBlur = s * 0.055 * shadowScale;
        g.fillStyle = eyeCol;
        [-1, 1].forEach(d => {
          g.beginPath();
          g.ellipse(d * s * 0.175, -s * 0.16, s * 0.095, s * 0.036 * blink, d * -0.18, 0, 7);
          g.fill();
        });
        g.shadowBlur = 0;
        if (blink > 0.5) {
          g.fillStyle = 'rgba(12,0,0,0.96)';
          [-1, 1].forEach(d => {
            g.beginPath();
            g.ellipse(d * s * 0.175, -s * 0.16, s * 0.015, s * 0.031, d * 0.06, 0, 7);
            g.fill();
          });
        }

        // Impossibly wide floating crescent grin stretched cheek-to-cheek (no head behind it)
        const lw = -s * 0.40, rw = s * 0.40;
        const cornerY = -s * 0.03;
        const upperMidY = s * 0.15 - chomp * 0.35;
        const lowerMidY = s * 0.38 + chomp * 1.15;

        // Subtle dark gap strictly inside the grin mouth opening so teeth read cleanly
        g.fillStyle = 'rgba(18,0,2,0.88)';
        g.beginPath();
        g.moveTo(lw, cornerY);
        g.quadraticCurveTo(0, lowerMidY + s * 0.02, rw, cornerY);
        g.quadraticCurveTo(0, upperMidY - s * 0.01, lw, cornerY);
        g.closePath();
        g.fill();

        // Glowing upper & lower lip arcs forming the floating smile
        g.shadowColor = glowCol;
        g.shadowBlur = s * 0.045 * shadowScale;
        g.strokeStyle = teethCol;
        g.lineWidth = s * 0.022;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(lw, cornerY);
        g.quadraticCurveTo(0, upperMidY, rw, cornerY);
        g.stroke();
        g.lineWidth = s * 0.018;
        g.beginPath();
        g.moveTo(lw, cornerY);
        g.quadraticCurveTo(0, lowerMidY, rw, cornerY);
        g.stroke();

        // Sharp glowing jagged upper & lower fang rows floating inside the smile
        g.fillStyle = teethCol;
        const count = 6;
        for (let i = -count; i <= count; i++) {
          const u = i / count;
          const t = (u + 1) * 0.5;
          const omt = 1 - t;
          const tx = u * s * 0.34;
          const yU = omt * omt * cornerY + 2 * omt * t * upperMidY + t * t * cornerY;
          const yL = omt * omt * cornerY + 2 * omt * t * lowerMidY + t * t * cornerY;
          const span = Math.max(0, yL - yU);
          if (span < s * 0.03) continue;
          const hU = Math.min(span * 0.52, s * (0.042 + (1 - Math.abs(u)) * 0.04));
          const hL = Math.min(span * 0.46, s * (0.036 + (1 - Math.abs(u)) * 0.034));
          const tw = s * (0.017 + (1 - Math.abs(u)) * 0.008);
          g.beginPath();
          g.moveTo(tx - tw, yU - s * 0.004);
          g.lineTo(tx, yU + hU);
          g.lineTo(tx + tw, yU - s * 0.004);
          g.closePath();
          g.fill();
          g.beginPath();
          g.moveTo(tx - tw * 0.9, yL + s * 0.004);
          g.lineTo(tx, yL - hL);
          g.lineTo(tx + tw * 0.9, yL + s * 0.004);
          g.closePath();
          g.fill();
        }
        g.shadowBlur = 0;
        g.restore();
      };

      // Faint feathered dark halo haze (NOT a head) so the floating smile pops over the red flood
      const haze = g.createRadialGradient(0, s * 0.02, s * 0.06, 0, s * 0.02, s * 0.54);
      haze.addColorStop(0, 'rgba(6,0,0,0.42)');
      haze.addColorStop(0.55, 'rgba(6,0,0,0.16)');
      haze.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = haze;
      g.fillRect(-s * 0.65, -s * 0.55, s * 1.3, s * 1.15);

      // Subtle offset eerie double-vision echoes
      drawFace(-twitchX * 3 - s * 0.018, twitchY * 2, 0.24, 'rgba(255,90,60,0.9)', 'rgba(255,140,100,0.85)', 'rgba(255,40,20,0.7)', 0.7);
      drawFace(twitchX, twitchY, 1.0, 'rgba(255,246,198,0.98)', 'rgba(255,250,232,0.98)', 'rgba(255,220,120,0.95)', 1.0);
    },
    exposure(g, s, k) {
      const jitter = Math.sin(k * 44) * s * 0.024;
      // RGB chromatic split camera-burn ghosts
      g.fillStyle = 'rgba(85,235,255,0.42)';
      g.beginPath(); g.ellipse(-s * 0.035 + jitter, -s * 0.04, s * 0.24, s * 0.33, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,40,70,0.42)';
      g.beginPath(); g.ellipse(s * 0.035 - jitter, -s * 0.04, s * 0.24, s * 0.33, 0, 0, 7); g.fill();
      // blown-out pale overexposed apparition head
      g.fillStyle = 'rgba(10,0,0,0.94)';
      g.beginPath(); g.ellipse(0, -s * 0.04, s * 0.22, s * 0.31, 0, 0, 7); g.fill();
      // overexposed white-hot weeping sockets & dilated crimson-cyan eyes
      g.fillStyle = 'rgba(225,248,255,0.95)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.ellipse(d * s * 0.085, -s * 0.09, s * 0.044, s * 0.068, 0, 0, 7); g.fill();
      });
      g.fillStyle = 'rgba(255,45,35,0.95)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.arc(d * s * 0.085, -s * 0.09, s * 0.022, 0, 7); g.fill();
      });
      // distorted screaming mouth void
      g.fillStyle = 'rgba(235,248,255,0.86)';
      g.beginPath(); g.ellipse(0, s * 0.125, s * 0.075, s * (0.055 + Math.abs(Math.sin(k * 30)) * 0.03), 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(10,0,0,0.95)';
      g.beginPath(); g.ellipse(0, s * 0.125, s * 0.055, s * 0.038, 0, 0, 7); g.fill();
      // camera viewfinder corner brackets & blinking REC indicator
      g.strokeStyle = 'rgba(235,248,255,0.82)'; g.lineWidth = s * 0.014;
      const vx = s * 0.42, vy = s * 0.36, bl = s * 0.1;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
        g.beginPath();
        g.moveTo(sx * vx, sy * (vy - bl)); g.lineTo(sx * vx, sy * vy); g.lineTo(sx * (vx - bl), sy * vy);
        g.stroke();
      });
      if (Math.sin(k * 20) > -0.2) {
        g.fillStyle = 'rgba(255,45,35,0.95)';
        g.beginPath(); g.arc(-s * 0.34, -s * 0.28, s * 0.025, 0, 7); g.fill();
      }
    },
    fastone(g, s, k) {
      const snap = Math.abs(Math.sin(k * 36)) * s * 0.075;
      // blazing crimson sonic-breach speed streaks slashing inward
      for (let i = 0; i < 8; i++) {
        const y = -s * 0.36 + i * s * 0.11;
        g.strokeStyle = i % 2 === 0 ? 'rgba(255,45,25,0.72)' : 'rgba(255,140,40,0.48)';
        g.lineWidth = s * (0.012 + (i % 3) * 0.006);
        g.beginPath(); g.moveTo(-s * 0.62, y); g.lineTo(-s * 0.18, y * 0.55); g.stroke();
        g.beginPath(); g.moveTo(s * 0.62, y); g.lineTo(s * 0.18, y * 0.55); g.stroke();
      }
      // head-on spiked skull hound leaping straight at the camera
      g.fillStyle = 'rgba(10,0,0,0.96)'; g.strokeStyle = 'rgba(10,0,0,0.96)'; g.lineCap = 'round';
      // swept-back canine ears & dorsal bone spikes
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(d * s * 0.14, -s * 0.16);
        g.lineTo(d * s * 0.34, -s * 0.42);
        g.lineTo(d * s * 0.24, -s * 0.08);
        g.closePath(); g.fill();
      });
      // bony dorsal ridge spikes behind neck
      g.fillStyle = 'rgba(195,180,160,0.82)';
      [-0.08, 0, 0.08].forEach((ox, idx) => {
        g.beginPath();
        g.moveTo(ox * s - s * 0.025, -s * 0.2);
        g.lineTo(ox * s, -s * (0.34 + (idx === 1 ? 0.07 : 0)));
        g.lineTo(ox * s + s * 0.025, -s * 0.2);
        g.fill();
      });
      // broad black skull + upper jaw
      g.fillStyle = 'rgba(10,0,0,0.96)';
      g.beginPath();
      g.moveTo(-s * 0.24, -s * 0.16);
      g.quadraticCurveTo(0, -s * 0.3, s * 0.24, -s * 0.16);
      g.lineTo(s * 0.19, s * 0.06);
      g.lineTo(-s * 0.19, s * 0.06);
      g.closePath(); g.fill();
      // snapping lower hinged jaw
      g.beginPath();
      g.moveTo(-s * 0.16, s * 0.1 + snap);
      g.lineTo(s * 0.16, s * 0.1 + snap);
      g.lineTo(0, s * 0.34 + snap);
      g.closePath(); g.fill();
      // blazing white-bone fangs
      g.fillStyle = 'rgba(245,236,218,0.95)';
      [-0.12, -0.06, 0, 0.06, 0.12].forEach(fx => {
        g.beginPath(); g.moveTo(fx * s - s * 0.018, s * 0.05); g.lineTo(fx * s, s * 0.145); g.lineTo(fx * s + s * 0.018, s * 0.05); g.fill();
      });
      // blazing neon-red predator eyes
      g.fillStyle = 'rgba(255,48,24,0.98)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.ellipse(d * s * 0.11, -s * 0.08, s * 0.05, s * 0.025, d * -0.22, 0, 7); g.fill();
      });
      g.fillStyle = 'rgba(255,215,130,0.95)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.arc(d * s * 0.105, -s * 0.08, s * 0.013, 0, 7); g.fill();
      });
      // reaching front foreclaws slamming the edges
      g.strokeStyle = 'rgba(10,0,0,0.96)'; g.lineWidth = s * 0.032;
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(d * s * 0.28, s * 0.52);
        g.lineTo(d * s * 0.2, s * 0.22);
        g.stroke();
      });
    },
    powerline(g, s, k) {
      // snapped utility cable + crackling high-voltage lightning forks
      g.strokeStyle = 'rgba(10,0,0,0.92)'; g.lineWidth = s * 0.035; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-s * 0.48, -s * 0.42); g.quadraticCurveTo(-s * 0.1, -s * 0.1, 0, s * 0.16); g.stroke();
      g.strokeStyle = 'rgba(255,215,90,0.88)'; g.lineWidth = s * 0.022;
      for (let i = 0; i < 4; i++) {
        const dx = Math.cos(i * 1.6 + k * 25) * s * 0.28, dy = Math.sin(i * 1.9) * s * 0.22;
        g.beginPath();
        g.moveTo(0, s * 0.12);
        g.lineTo(dx * 0.5 + (Math.random() - 0.5) * s * 0.08, s * 0.12 + dy * 0.5);
        g.lineTo(dx, s * 0.12 + dy);
        g.stroke();
      }
    },
    beartrap(g, s, k) {
      // serrated steel jaws snapping shut
      g.fillStyle = 'rgba(10,0,0,0.93)'; g.strokeStyle = 'rgba(10,0,0,0.93)';
      g.lineWidth = s * 0.04;
      g.beginPath(); g.arc(0, s * 0.05, s * 0.34, Math.PI, 0); g.stroke();
      g.beginPath(); g.arc(0, s * 0.05, s * 0.34, 0, Math.PI); g.stroke();
      for (let i = -3; i <= 3; i++) {
        const tx = i * s * 0.085;
        g.beginPath(); g.moveTo(tx - s * 0.03, -s * 0.05); g.lineTo(tx, s * 0.07); g.lineTo(tx + s * 0.03, -s * 0.05); g.fill();
        g.beginPath(); g.moveTo(tx - s * 0.03, s * 0.15); g.lineTo(tx, s * 0.03); g.lineTo(tx + s * 0.03, s * 0.15); g.fill();
      }
    },
    steam(g, s, k) {
      // ruptured pipe + scalding jet cone
      g.fillStyle = 'rgba(10,0,0,0.92)';
      g.fillRect(-s * 0.42, s * 0.06, s * 0.28, s * 0.12);
      g.fillStyle = 'rgba(255,140,95,0.55)';
      g.beginPath();
      g.moveTo(-s * 0.14, s * 0.12);
      g.lineTo(s * 0.48, -s * 0.26);
      g.lineTo(s * 0.48, s * 0.36);
      g.closePath(); g.fill();
    },
    trailhound(g, s, k) {
      // front-lunging bone skull hound with snapping jaws, curved horns, fanned ribcage & reaching claws
      const snap = Math.abs(Math.sin(k * 28)) * s * 0.08;
      g.fillStyle = 'rgba(10,0,0,0.94)'; g.strokeStyle = 'rgba(10,0,0,0.94)'; g.lineCap = 'round';
      // swept-back horns
      [-1, 1].forEach(d => {
        g.lineWidth = s * 0.042;
        g.beginPath();
        g.moveTo(d * s * 0.12, -s * 0.14);
        g.quadraticCurveTo(d * s * 0.28, -s * 0.36, d * s * 0.42, -s * 0.48);
        g.stroke();
      });
      // hunched shoulders & splayed ribcage behind snout
      g.lineWidth = s * 0.032;
      for (let i = 0; i < 4; i++) {
        const ry = s * (0.04 + i * 0.085);
        g.beginPath();
        g.moveTo(-s * (0.34 - i * 0.04), ry);
        g.quadraticCurveTo(0, ry - s * 0.06, s * (0.34 - i * 0.04), ry);
        g.stroke();
      }
      // skull dome & upper jaw + fangs
      g.beginPath();
      g.moveTo(-s * 0.24, -s * 0.16);
      g.quadraticCurveTo(0, -s * 0.34, s * 0.24, -s * 0.16);
      g.lineTo(s * 0.19, s * 0.06);
      g.lineTo(-s * 0.19, s * 0.06);
      g.closePath(); g.fill();
      // lower hinged jaw snapping wide
      g.beginPath();
      g.moveTo(-s * 0.15, s * 0.12 + snap);
      g.lineTo(s * 0.15, s * 0.12 + snap);
      g.lineTo(0, s * 0.34 + snap);
      g.closePath(); g.fill();
      // white bone teeth silhouettes against red void
      g.fillStyle = 'rgba(255,215,195,0.88)';
      [-0.12, -0.06, 0, 0.06, 0.12].forEach(fx => {
        g.beginPath();
        g.moveTo(fx * s - s * 0.018, s * 0.05);
        g.lineTo(fx * s, s * 0.14);
        g.lineTo(fx * s + s * 0.018, s * 0.05);
        g.fill();
      });
      // reaching foreclaws at bottom corners
      g.strokeStyle = 'rgba(10,0,0,0.94)'; g.lineWidth = s * 0.028;
      [-1, 1].forEach(d => {
        for (let c = 0; c < 3; c++) {
          g.beginPath();
          g.moveTo(d * s * (0.28 + c * 0.05), s * 0.48);
          g.lineTo(d * s * (0.18 + c * 0.04), s * (0.22 + c * 0.04));
          g.stroke();
        }
      });
      // blazing amber-red predator eyes
      g.fillStyle = 'rgba(255,155,35,0.95)';
      [-1, 1].forEach(d => {
        g.beginPath();
        g.ellipse(d * s * 0.11, -s * 0.09, s * 0.048, s * 0.028, d * -0.28, 0, 7);
        g.fill();
      });
    },
    mimic(g, s, k) {
      // uncanny crooked trenchcoat figure looming inches away with pale split face & dead pinprick eyes
      const jitter = Math.sin(k * 32) * 0.04;
      g.save();
      g.rotate(0.14 + jitter);
      // looming trenchcoat shoulders & reaching arms
      g.fillStyle = 'rgba(10,0,0,0.95)';
      g.beginPath();
      g.moveTo(-s * 0.44, s * 0.56);
      g.lineTo(-s * 0.36, -s * 0.02);
      g.quadraticCurveTo(0, -s * 0.14, s * 0.36, -s * 0.02);
      g.lineTo(s * 0.44, s * 0.56);
      g.closePath(); g.fill();
      // pale gaunt oval mask head
      g.fillStyle = 'rgba(225,210,205,0.9)';
      g.beginPath();
      g.ellipse(0, -s * 0.16, s * 0.17, s * 0.25, 0, 0, 7);
      g.fill();
      // dark eye hollows + cold white pinpricks
      g.fillStyle = 'rgba(12,0,0,0.96)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.ellipse(d * s * 0.068, -s * 0.21, s * 0.042, s * 0.052, 0, 0, 7); g.fill();
      });
      g.fillStyle = 'rgba(235,248,255,0.98)';
      [-1, 1].forEach(d => {
        g.beginPath(); g.arc(d * s * 0.068, -s * 0.21, s * 0.011, 0, 7); g.fill();
      });
      // torn gaping black jaw scream
      g.fillStyle = 'rgba(8,0,0,0.97)';
      g.beginPath();
      g.ellipse(0, -s * 0.03, s * 0.075, s * 0.115, 0, 0, 7);
      g.fill();
      // horizontal VHS interference glitch slices across neck/face
      g.fillStyle = 'rgba(255,50,40,0.55)';
      g.fillRect(-s * 0.24, -s * 0.13 + (Math.random() - 0.5) * s * 0.08, s * 0.48, s * 0.016);
      g.restore();
    },
    timber(g, s, k) {
      // towering split False Pine trunk opening into a jagged glowing amber fissure + lunging boughs
      const tw = Math.sin(k * 24) * s * 0.015;
      g.fillStyle = 'rgba(10,0,0,0.95)'; g.strokeStyle = 'rgba(10,0,0,0.95)'; g.lineCap = 'round';
      // jagged pine boughs framing upper screen
      for (let tier = 0; tier < 3; tier++) {
        const y = -s * (0.44 - tier * 0.16);
        const w = s * (0.28 + tier * 0.15);
        g.beginPath(); g.moveTo(0, y - s * 0.12); g.lineTo(-w, y + s * 0.08); g.lineTo(w, y + s * 0.08); g.closePath(); g.fill();
      }
      // thick split trunk halves
      g.fillRect(-s * 0.22 - tw, -s * 0.34, s * 0.16, s * 0.92);
      g.fillRect(s * 0.06 + tw, -s * 0.34, s * 0.16, s * 0.92);
      // crooked grasping branch-arms reaching toward center edges
      g.lineWidth = s * 0.048;
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(d * s * 0.16, s * 0.04);
        g.lineTo(d * s * 0.42, -s * 0.06);
        g.lineTo(d * s * 0.32, s * 0.24);
        g.stroke();
      });
      // glowing amber sap-cavity down center
      g.fillStyle = 'rgba(255,165,45,0.92)';
      g.beginPath();
      g.moveTo(0, -s * 0.24);
      g.lineTo(s * 0.08, s * 0.02);
      g.lineTo(0, s * 0.34);
      g.lineTo(-s * 0.08, s * 0.02);
      g.closePath(); g.fill();
      // dark wooden tooth splinters inside vertical maw
      g.fillStyle = 'rgba(12,0,0,0.96)';
      for (let i = -2; i <= 2; i++) {
        const py = i * s * 0.075 + s * 0.04;
        g.beginPath(); g.moveTo(-s * 0.085, py - s * 0.02); g.lineTo(-s * 0.01, py); g.lineTo(-s * 0.085, py + s * 0.02); g.fill();
        g.beginPath(); g.moveTo(s * 0.085, py - s * 0.02); g.lineTo(s * 0.01, py + s * 0.015); g.lineTo(s * 0.085, py + s * 0.02); g.fill();
      }
      // slanted bright slit eyes
      g.fillStyle = 'rgba(255,215,105,0.96)';
      [-1, 1].forEach(d => {
        g.beginPath();
        g.ellipse(d * s * 0.095, -s * 0.14, s * 0.055, s * 0.018, d * -0.35, 0, 7);
        g.fill();
      });
    },
    crowflock(g, s, k) {
      // explosive wraith crow swarm: giant central diving crow + flanking screeching birds
      const fl = Math.sin(k * 42) * s * 0.06;
      g.fillStyle = 'rgba(10,0,0,0.94)';
      // giant central wings
      [-1, 1].forEach(d => {
        g.beginPath();
        g.moveTo(0, -s * 0.06);
        g.lineTo(d * s * 0.36, -s * 0.38 + fl);
        g.lineTo(d * s * 0.62, -s * 0.12 - fl * 0.5);
        g.lineTo(d * s * 0.44, s * 0.14);
        g.lineTo(0, s * 0.08);
        g.closePath(); g.fill();
      });
      // central diving body + hooked open beak
      g.beginPath(); g.ellipse(0, s * 0.04, s * 0.11, s * 0.22, 0, 0, 7); g.fill();
      g.beginPath();
      g.moveTo(-s * 0.07, -s * 0.1);
      g.lineTo(0, -s * 0.34);
      g.lineTo(s * 0.16, -s * 0.18);
      g.lineTo(0, -s * 0.13);
      g.lineTo(s * 0.12, -s * 0.04);
      g.closePath(); g.fill();
      // fierce crimson eye on lead crow
      g.fillStyle = 'rgba(255,55,35,0.95)';
      g.beginPath(); g.arc(s * 0.025, -s * 0.18, s * 0.028, 0, 7); g.fill();
      // 6 orbiting swarm crows filling peripheral screen
      g.fillStyle = 'rgba(12,0,0,0.9)';
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + k * 2.5;
        const rad = s * (0.34 + (i % 2) * 0.11);
        const bx = Math.cos(a) * rad, by = Math.sin(a) * rad * 0.72;
        const w = s * 0.11, h = Math.sin(k * 36 + i * 1.3) * s * 0.045;
        g.beginPath();
        g.moveTo(bx - w, by - h);
        g.quadraticCurveTo(bx - w * 0.4, by - s * 0.06, bx, by);
        g.quadraticCurveTo(bx + w * 0.4, by - s * 0.06, bx + w, by + h);
        g.quadraticCurveTo(bx, by - s * 0.015, bx - w, by - h);
        g.fill();
      }
    },
  };

  const FX = {
    // called every frame while the player is dying (k: seconds since death)
    profile(fast) { return fast ? PROFILES.fast : PROFILES.slow; },
    dying(k, cause, P) {
      P = P || PROFILES.fast;
      phase = 'dying';
      setVisible(true);
      const W = cv.width, H = cv.height;
      g.clearRect(0, 0, W, H);
      // 1) instant red flood
      const red = Math.min(1, k / 0.12);
      g.fillStyle = `rgba(150,0,0,${0.78 * red})`; g.fillRect(0, 0, W, H);
      const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.15, W / 2, H / 2, Math.max(W, H) * 0.7);
      gr.addColorStop(0, 'rgba(200,20,10,0.15)'); gr.addColorStop(1, `rgba(40,0,0,${0.7 * red})`);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      // 2) the thing that got you, burned into the red (entities only — hazards & root-snare have no creature burn-in)
      const noBurn = cause === 'powerline' || cause === 'beartrap' || cause === 'steam' || cause === 'fall' || cause === 'rootsnare';
      if (!noBurn && k > P.silIn && k < P.silGone) {
        const a = Math.min(1, (k - P.silIn) / 0.12) * (k > P.silFade ? Math.max(0, 1 - (k - P.silFade) / (P.silGone - P.silFade)) : 1);
        const jx = (Math.random() - 0.5) * W * 0.012, jy = (Math.random() - 0.5) * H * 0.012;
        const sc = Math.min(W, H) * (0.9 + (k - P.silIn) / (P.silGone - P.silIn) * 0.25);
        const draw = SIL[cause] || SIL.siren;
        // a smeared ghost image behind it, for that distorted, burned-in look
        g.save(); g.globalAlpha = a * 0.35; g.translate(W / 2 - jx * 4 + W * 0.012, H / 2 + jy * 3); g.scale(1.06, 1.06); draw(g, sc, k); g.restore();
        g.save(); g.globalAlpha = a; g.translate(W / 2 + jx, H / 2 + jy); draw(g, sc, k);
        // scratches across the figure
        g.strokeStyle = 'rgba(15,0,0,0.6)'; g.lineWidth = Math.max(1, sc * 0.004);
        for (let i = 0; i < 26; i++) {
          const x = (Math.random() - 0.5) * sc * 0.9, y = (Math.random() - 0.5) * sc * 1.1;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * sc * 0.25, y + (Math.random() - 0.5) * sc * 0.25); g.stroke();
        }
        g.restore();
      }
      // 3) red static creeps in, then 4) it turns grey
      const stat = Math.max(0, Math.min(1, (k - P.statIn) / (P.statFull - P.statIn)));
      if (stat > 0) {
        makeNoise(k < P.grey ? 1 : 0);
        g.globalAlpha = stat;
        g.imageSmoothingEnabled = false;
        g.drawImage(noise, 0, 0, W, H);
        g.globalAlpha = 1;
      }
    },
    // switch off → black → (callback swaps to the death room) → flick back on
    off(blackCb, doneCb, blackDur) {
      phase = 'off'; t = 0; onBlack = blackCb; onDone = doneCb;
      BLACK = blackDur === undefined ? 1.9 : Math.max(0.2, blackDur);
      setVisible(true);
    },
    update(dt) {
      if (phase === 'none' || phase === 'dying') return;
      t += dt;
      const W = cv.width, H = cv.height;
      g.clearRect(0, 0, W, H);
      if (phase === 'off') {
        const p = Math.min(1, t / OFF);
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        const rh = Math.max(2, H * Math.pow(1 - p, 2.5) * 0.55);
        makeNoise(0);
        g.drawImage(noise, 0, (H - rh) / 2, W, rh);
        if (p > 0.6) { g.fillStyle = `rgba(200,200,200,${(p - 0.6) * 1.5})`; g.fillRect(0, (H - rh) / 2, W, rh); }
        if (t >= OFF) { phase = 'black'; t = 0; }
      } else if (phase === 'black') {
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        if (t >= BLACK) { phase = 'on'; t = 0; onBlack && onBlack(); }
      } else if (phase === 'on') {
        const p = Math.min(1, t / ON);
        // a bright line splits open into the new picture, with a couple of flickers
        const open = p < 0.15 ? 0.004 : Math.min(1, Math.pow((p - 0.15) / 0.55, 0.7));
        const rh = Math.max(3, H * open);
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, (H - rh) / 2);
        g.fillRect(0, (H + rh) / 2, W, H);
        const flicker = (p > 0.3 && p < 0.36) || (p > 0.5 && p < 0.53);
        if (flicker) { g.fillStyle = 'rgba(0,0,0,0.85)'; g.fillRect(0, (H - rh) / 2, W, rh); }
        const flash = Math.max(0, 1 - p * 2.2);
        if (flash > 0) { g.fillStyle = `rgba(235,240,255,${flash})`; g.fillRect(0, (H - rh) / 2, W, rh); }
        if (p >= 1) { phase = 'none'; g.clearRect(0, 0, W, H); setVisible(false); onDone && onDone(); }
      }
    },
    berserkJumpscare(k) {
      setVisible(true);
      const W = cv.width, H = cv.height;
      if (k >= 1.45) {
        phase = 'berserk_black';
        g.globalAlpha = 1;
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        return;
      }
      phase = 'berserk_scare';
      g.clearRect(0, 0, W, H);
      if (k < 0.095) {
        const p = k / 0.095;
        g.fillStyle = `rgba(18,0,0,${0.35 * p})`;
        g.fillRect(0, 0, W, H);
        return;
      }
      const st = ((k * 34) | 0) % 5;
      const bg = st === 0 ? '#b80000' : st === 2 ? '#e8e2d8' : st === 4 ? '#380000' : '#000000';
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);

      const inv = st === 2;
      const ink = inv ? '#090000' : '#f2ede6';
      const blood = inv ? '#6a0000' : '#d60e0e';
      const hole = '#000000';
      const jx = (Math.random() - 0.5) * W * 0.065;
      const jy = (Math.random() - 0.5) * H * 0.065;
      const burst = Math.min(1, (k - 0.095) / 0.12);
      const sc = Math.min(W, H) * (1.28 + burst * 0.52 + Math.sin(k * 72) * 0.09);

      g.save();
      g.translate(W / 2 + jx, H / 2 + jy);
      g.rotate((Math.random() - 0.5) * 0.14);

      // monstrous Siren pole + flared screaming twin sirens
      g.fillStyle = hole;
      g.fillRect(-sc * 0.06, -sc * 0.45, sc * 0.12, sc * 1.1);
      g.strokeStyle = blood;
      g.lineWidth = Math.max(2, sc * 0.012);
      [[-0.36, -0.14, -1], [0.36, 0.08, 1]].forEach(([hx, hy, dir]) => {
        g.save();
        g.translate(hx * sc, hy * sc);
        g.rotate(dir * 0.16);
        g.fillStyle = hole;
        g.beginPath();
        g.ellipse(0, 0, sc * 0.28, sc * 0.22, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // snapping jagged teeth lining inside the bell
        const jaw = Math.abs(Math.sin(k * 58 + dir)) * sc * 0.06;
        g.fillStyle = ink;
        for (let t = -3; t <= 3; t++) {
          const tx = t * sc * 0.065;
          g.beginPath();
          g.moveTo(tx - sc * 0.022, -sc * 0.18);
          g.lineTo(tx, -sc * 0.04 + jaw * 0.4);
          g.lineTo(tx + sc * 0.022, -sc * 0.18);
          g.fill();
          g.beginPath();
          g.moveTo(tx - sc * 0.022, sc * 0.18);
          g.lineTo(tx, sc * 0.04 - jaw * 0.4);
          g.lineTo(tx + sc * 0.022, sc * 0.18);
          g.fill();
        }
        // glowing red optical core inside bell throat
        g.fillStyle = blood;
        g.beginPath();
        g.arc(0, 0, sc * (0.045 + Math.random() * 0.025), 0, Math.PI * 2);
        g.fill();
        g.restore();
      });

      // rib-jaw / gaunt skull fracture underneath pole
      g.fillStyle = ink;
      g.beginPath();
      g.ellipse(0, sc * 0.12, sc * 0.17, sc * 0.25, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = hole;
      g.beginPath();
      g.ellipse(-sc * 0.065, sc * 0.06, sc * 0.045, sc * 0.075, -0.1, 0, Math.PI * 2);
      g.ellipse(sc * 0.065, sc * 0.06, sc * 0.045, sc * 0.075, 0.1, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = blood;
      g.beginPath();
      g.arc(-sc * 0.065, sc * 0.06, sc * 0.018, 0, Math.PI * 2);
      g.arc(sc * 0.065, sc * 0.06, sc * 0.018, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = hole;
      g.fillRect(-sc * 0.10, sc * 0.20, sc * 0.20, sc * 0.11);
      g.fillStyle = ink;
      for (let ti = -3; ti <= 3; ti++) {
        g.fillRect(ti * sc * 0.027 - sc * 0.008, sc * 0.20, sc * 0.015, sc * 0.048);
        g.fillRect(ti * sc * 0.027 - sc * 0.008, sc * 0.265, sc * 0.015, sc * 0.045);
      }
      g.restore();

      // horizontal analog VHS tear slices + red static blowout
      for (let s = 0; s < 14; s++) {
        const sy = Math.random() * H;
        const sh = 2 + Math.random() * (H * 0.035);
        g.fillStyle = s % 3 === 0 ? 'rgba(255,30,20,0.55)' : s % 3 === 1 ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.75)';
        g.fillRect(0, sy, W, sh);
      }
      makeNoise(1);
      g.globalAlpha = 0.42;
      g.imageSmoothingEnabled = false;
      g.drawImage(noise, 0, 0, W, H);
      g.globalAlpha = 1;
    },
    triggerShockwave(strength, nx, ny) {
      if (phase !== 'none') return;
      const prof = (LO.Settings && LO.Settings.getPerfProfile) ? LO.Settings.getPerfProfile() : null;
      const maxRings = prof ? prof.tvfxMaxRings : 2;
      const sc = prof ? prof.tvfxShockScale : 1;
      if (maxRings <= 0 || sc <= 0) {
        shockRings.length = 0;
        return;
      }
      setVisible(true);
      const str = Math.max(0.2, Math.min(1.6, (Number(strength) || 0.85) * sc));
      while (shockRings.length >= maxRings) shockRings.shift();
      shockRings.push({
        p: 0,
        spd: 1.5 + Math.min(0.85, str * 0.42),
        strength: str,
        nx: (typeof nx === 'number' && Number.isFinite(nx)) ? Math.max(0.05, Math.min(0.95, nx)) : 0.5,
        ny: (typeof ny === 'number' && Number.isFinite(ny)) ? Math.max(0.08, Math.min(0.92, ny)) : 0.48,
      });
    },
    updateBerserkFX(dt, time, intensity, shockLevel) {
      if (phase !== 'none') return;
      const prof = (LO.Settings && LO.Settings.getPerfProfile) ? LO.Settings.getPerfProfile() : null;
      const tvSc = prof ? prof.tvfxShockScale : 1;
      const maxRings = prof ? prof.tvfxMaxRings : 2;
      const maxTears = prof ? prof.tvfxTearCount : 4;
      const stepDt = Math.max(0, Math.min(0.06, dt || 0));
      if (maxRings <= 0) {
        shockRings.length = 0;
      } else {
        for (let i = shockRings.length - 1; i >= 0; i--) {
          shockRings[i].p += stepDt * shockRings[i].spd;
          if (shockRings[i].p >= 1) shockRings.splice(i, 1);
        }
      }
      const ev = Math.max(0, Math.min(1.3, intensity || 0));
      const sw = Math.max(0, Math.min(1.6, (shockLevel || 0) * tvSc));
      if (ev <= 0.005 && sw <= 0.005 && shockRings.length === 0) {
        if (berserkDrawn) {
          g.clearRect(0, 0, cv.width, cv.height);
          berserkDrawn = false;
        }
        setVisible(false);
        return;
      }
      setVisible(true);
      berserkDrawn = true;
      const W = cv.width, H = cv.height;
      const maxR = Math.hypot(W, H) * 0.72;
      const resScale = W / Math.max(1, window.innerWidth || W);
      const tt = time || 0;
      g.clearRect(0, 0, W, H);

      // Heavy RGB optical fringe along screen perimeter (cached gradients, globalAlpha scaled)
      const edgeAmp = Math.min(1, ev * (0.35 + 0.37 * tvSc) + sw * 0.58);
      if (edgeAmp > 0.03) {
        const band = Math.max(12, Math.min(W, H) * (0.045 + edgeAmp * 0.065));
        const eg = ensureEdgeGrads(W, H, band);
        const qb = eg.band, qbV = qb * 0.75;
        g.globalAlpha = Math.min(1, edgeAmp);
        g.fillStyle = eg.gL;
        g.fillRect(0, 0, qb, H);
        g.fillStyle = eg.gR;
        g.fillRect(W - qb, 0, qb, H);
        g.fillStyle = eg.gT;
        g.fillRect(0, 0, W, qbV);
        g.fillStyle = eg.gB;
        g.fillRect(0, H - qbV, W, qbV);
        g.globalAlpha = 1;
      }

      // Analog horizontal chromatic tear strips during high intensity / blasts (quality-gated)
      const tearCount = maxTears > 0 ? Math.min(maxTears, Math.floor(edgeAmp * 3 + sw * 2.5)) : 0;
      for (let i = 0; i < tearCount; i++) {
        if (Math.sin(tt * 31 + i * 7.3) < 0.25 && sw < 0.35) continue;
        const sy = ((Math.sin(tt * 19.7 + i * 11.1) * 0.5 + 0.5) * H) | 0;
        const sh = Math.max(1, (2 + (i % 3) * 2) * resScale);
        const shift = (Math.sin(tt * 43 + i * 5.9) * (6 + sw * 14)) * resScale;
        g.fillStyle = i % 2 === 0
          ? `rgba(255, 28, 24, ${0.14 + edgeAmp * 0.16})`
          : `rgba(38, 245, 255, ${0.12 + edgeAmp * 0.14})`;
        g.fillRect(Math.max(0, shift), sy, W - Math.abs(shift), sh);
      }

      // Expanding RGB-split radial shockwave ripples (source-over/lighter without full-screen gradients)
      for (let i = 0; i < shockRings.length; i++) {
        const ring = shockRings[i];
        const p = ring.p;
        const fade = Math.pow(1 - p, 1.35) * Math.min(1.2, ring.strength);
        const cx = ring.nx * W;
        const cy = ring.ny * H;
        const rad = (18 * resScale) + Math.pow(p, 0.78) * maxR;
        const splitPx = ((6 + ring.strength * 14) * (1 - p * 0.45)) * resScale;
        const lw = Math.max(1.2, ((14 * (1 - p) + 2) * ring.strength) * resScale);

        g.strokeStyle = `rgba(255, 32, 32, ${Math.min(0.9, 0.75 * fade)})`;
        g.lineWidth = lw;
        g.beginPath();
        g.arc(cx - splitPx * 0.45, cy, rad + splitPx * 0.6, 0, Math.PI * 2);
        g.stroke();

        g.strokeStyle = `rgba(36, 240, 255, ${Math.min(0.85, 0.7 * fade)})`;
        g.lineWidth = lw * 0.88;
        g.beginPath();
        g.arc(cx + splitPx * 0.45, cy, Math.max(3, rad - splitPx * 0.55), 0, Math.PI * 2);
        g.stroke();

        g.strokeStyle = `rgba(255, 245, 235, ${Math.min(0.8, 0.55 * fade)})`;
        g.lineWidth = Math.max(1.0, lw * 0.42);
        g.beginPath();
        g.arc(cx, cy, rad, 0, Math.PI * 2);
        g.stroke();
      }
    },
    stopBerserkFX() {
      shockRings.length = 0;
      if (phase === 'none' && berserkDrawn) {
        g.clearRect(0, 0, cv.width, cv.height);
        berserkDrawn = false;
        setVisible(false);
      }
    },
    clear() {
      phase = 'none';
      shockRings.length = 0;
      berserkDrawn = false;
      g.clearRect(0, 0, cv.width, cv.height);
      setVisible(false);
    },
    get active() { return phase !== 'none'; },
  };
  LO.TVFX = FX;
})();
