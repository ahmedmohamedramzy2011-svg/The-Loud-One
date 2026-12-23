// ============================================================
//  THE LOUD ONE — procedural audio: music, sfx, 3D sound, voices
//  Everything is synthesized with the Web Audio API. Voice lines
//  use the browser's speech synthesizer with subtitles as backup.
// ============================================================
(function () {
  const S = LO.settings;
  const A = {};
  LO.audio = A;

  let ctx = null, master, musicBus, sfxBus, voiceBus, worldBus, worldMuffle = null, comp;
  let reverbSend = null, worldReverbTap = null, voiceReverbTap = null, sfxReverbTap = null;
  let reverbZones = null, curReverbZone = '';
  A.still = false; // true while the wind has died: the whole world goes silent
  let noiseBuf = null, brownBuf = null;

  function makeImpulseResponse(duration, buildSample) {
    const rate = ctx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(rate * duration));
    const buf = ctx.createBuffer(2, len, rate);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    let lpL = 0, lpR = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const wL = Math.random() * 2 - 1;
      const wR = Math.random() * 2 - 1;
      const s = buildSample(t, i, len, wL, wR);
      lpL = lpL * 0.35 + s.l * 0.65;
      lpR = lpR * 0.35 + s.r * 0.65;
      L[i] = lpL;
      R[i] = lpR;
    }
    return buf;
  }

  let reverbNode = null;
  function initReverb() {
    if (!ctx || typeof ctx.createConvolver !== 'function') return;
    try {
      reverbSend = ctx.createGain();
      reverbSend.gain.value = 1;

      worldReverbTap = ctx.createGain();
      worldReverbTap.gain.value = 0.26;
      worldBus.connect(worldReverbTap);
      worldReverbTap.connect(reverbSend);

      voiceReverbTap = ctx.createGain();
      voiceReverbTap.gain.value = 0.10;
      voiceBus.connect(voiceReverbTap);
      voiceReverbTap.connect(reverbSend);

      sfxReverbTap = ctx.createGain();
      sfxReverbTap.gain.value = 0.22;
      sfxReverbTap.connect(reverbSend);

      // Single shared lightweight stereo IR (~0.62s) — avoids running 3 parallel FFT ConvolverNodes continuously
      const sharedIR = makeImpulseResponse(0.62, (t, i, len, wL, wR) => {
        const envT = Math.min(1, t / 0.018) * Math.exp(-t * 5.8) * (1 - i / len);
        let refl = 0;
        if (Math.abs(t - 0.014) < 0.0012 || Math.abs(t - 0.036) < 0.0014 || Math.abs(t - 0.072) < 0.0016) {
          refl = 0.36;
        }
        return { l: (wL * 0.18 + refl * wL * 0.5) * envT, r: (wR * 0.18 + refl * wR * 0.5) * envT };
      });

      const conv = ctx.createConvolver();
      conv.buffer = sharedIR;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 2100;
      const g = ctx.createGain();
      g.gain.value = 0.20;
      reverbSend.connect(conv);
      conv.connect(filt);
      filt.connect(g);
      g.connect(master);
      reverbNode = { conv, filt, g };
      reverbZones = { shared: reverbNode };
      curReverbZone = 'street';
    } catch (e) {
      console.warn('[audio] ConvolverNode reverb init skipped:', e && e.message ? e.message : e);
      reverbNode = null;
      reverbZones = null;
      reverbSend = null;
    }
  }

  A.ready = false;

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4;
    master = ctx.createGain();
    musicBus = ctx.createGain(); sfxBus = ctx.createGain(); voiceBus = ctx.createGain();
    worldBus = ctx.createGain();
    worldMuffle = ctx.createBiquadFilter();
    worldMuffle.type = 'lowpass';
    worldMuffle.frequency.value = 18000;
    worldMuffle.Q.value = 0.5;
    musicBus.connect(master); sfxBus.connect(master); voiceBus.connect(master);
    worldBus.connect(worldMuffle); worldMuffle.connect(sfxBus);
    master.connect(comp); comp.connect(ctx.destination);
    initReverb();
    applyVolumes();

    // shared noise buffers
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0), b = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      d[i] = w;
      last = (last + 0.02 * w) / 1.02;
      b[i] = last * 3.5;
    }
    A.ctx = ctx;
    A.ready = true;
    loadSamples();
    startScheduler();
  };

  const REVERB_PRESETS = {
    indoor: { lp: 2600, wet: 0.32, worldTap: 0.28, voiceTap: 0.22, sfxTap: 0.36 },
    street: { lp: 2100, wet: 0.20, worldTap: 0.26, voiceTap: 0.10, sfxTap: 0.22 },
    forest: { lp: 1450, wet: 0.28, worldTap: 0.34, voiceTap: 0.14, sfxTap: 0.28 },
  };
  A.setReverbZone = function (indoor, forest) {
    if (!ctx || !reverbNode) return;
    const zone = indoor ? 'indoor' : (forest ? 'forest' : 'street');
    if (zone === curReverbZone) return;
    curReverbZone = zone;
    const preset = REVERB_PRESETS[zone];
    const t = ctx.currentTime;
    const sfxScale = A.still ? 0 : (S.sfx !== undefined ? S.sfx : 0.9);
    if (reverbNode.filt) reverbNode.filt.frequency.setTargetAtTime(preset.lp, t, 0.22);
    if (reverbNode.g) reverbNode.g.gain.setTargetAtTime(preset.wet, t, 0.24);
    if (worldReverbTap) worldReverbTap.gain.setTargetAtTime(preset.worldTap, t, 0.24);
    if (voiceReverbTap) voiceReverbTap.gain.setTargetAtTime(preset.voiceTap, t, 0.24);
    if (sfxReverbTap) sfxReverbTap.gain.setTargetAtTime(preset.sfxTap * sfxScale, t, 0.24);
  };
  A.getReverbZone = () => curReverbZone || 'street';

  const COOP_AUDIO_SCALE = 0.52;
  function coopScale() {
    return (LO.Net && LO.Net.isCoop && LO.Net.isCoop()) ? COOP_AUDIO_SCALE : 1.0;
  }

  function applyVolumes() {
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(S.master * coopScale(), t, 0.08);
    const k = A.still ? 0 : 1, tc = 0.8;
    if (A.still) {
      // the moment the wind dies, everything else cuts out instantly
      [musicBus, voiceBus, worldBus, reverbSend].forEach(b => { if (b) { b.gain.cancelScheduledValues(t); b.gain.setValueAtTime(0, t); } });
    } else {
      musicBus.gain.setTargetAtTime(S.music * 0.55, t, tc);
      if (worldBus) worldBus.gain.setTargetAtTime(1, t, tc);
      if (reverbSend && !A.worldMuted) reverbSend.gain.setTargetAtTime(1, t, tc);
    }
    sfxBus.gain.setTargetAtTime(S.sfx, t, 0.05);
    if (sfxReverbTap) {
      const p = REVERB_PRESETS[curReverbZone || 'street'] || REVERB_PRESETS.street;
      sfxReverbTap.gain.setTargetAtTime((A.still ? 0 : S.sfx) * p.sfxTap, t, 0.08);
    }
    if (!A.still) voiceBus.gain.setTargetAtTime(S.voice * k, t, tc);
  }
  A.syncMix = applyVolumes;
  A.getCoopScale = coopScale;
  LO.events.addEventListener('settings', applyVolumes);

  A.now = () => (ctx ? ctx.currentTime : 0);

  // ---------- recorded sounds: death screen music, Tenant ringing ----------
  const samples = {};
  const voiceSamples = {};   // the player's recorded lines, keyed by subtitle text
  const voicePending = {};   // in-flight fetch/decode promises keyed by subtitle text
  function decodeAudioSafe(arrayBuffer, label) {
    return new Promise(resolve => {
      if (!arrayBuffer || !arrayBuffer.byteLength || !ctx) { resolve(null); return; }
      let settled = false;
      const ok = buf => {
        if (settled) return;
        settled = true;
        resolve(buf || null);
      };
      const fail = err => {
        if (settled) return;
        settled = true;
        console.warn('[audio] Unable to decode audio data:', label || 'unknown', err && err.message ? err.message : err);
        resolve(null);
      };
      try {
        const ret = ctx.decodeAudioData(arrayBuffer, ok, fail);
        if (ret && typeof ret.then === 'function') ret.then(ok, fail);
      } catch (err) {
        fail(err);
      }
    });
  }
  function isValidAudioResponse(res) {
    if (!res || !res.ok) return false;
    const ct = (res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : '') || '';
    if (ct && /^(text\/|application\/(json|xhtml|xml|javascript))/i.test(ct)) return false;
    return true;
  }
  function looksLikeNonAudioPayload(ab) {
    if (!ab || ab.byteLength < 16) return true;
    const bytes = new Uint8Array(ab, 0, Math.min(48, ab.byteLength));
    let head = '';
    for (let i = 0; i < bytes.length; i++) head += String.fromCharCode(bytes[i]);
    const trimmed = head.trimStart().toLowerCase();
    return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<head') || trimmed.startsWith('version https://git-lfs');
  }
  function fetchAndDecodeAudio(url) {
    if (typeof fetch !== 'function' || !ctx || !url) return Promise.resolve(null);
    const candidates = [url];
    if (url.startsWith('/assets/')) candidates.push('/public' + url);
    else if (url.startsWith('assets/')) candidates.push('public/' + url);

    const tryNext = idx => {
      if (idx >= candidates.length) return Promise.resolve(null);
      const candidate = candidates[idx];
      return fetch(candidate)
        .then(res => isValidAudioResponse(res) ? res.arrayBuffer() : null)
        .then(ab => {
          if (!ab || looksLikeNonAudioPayload(ab)) return null;
          return decodeAudioSafe(ab, candidate);
        })
        .catch(err => {
          console.warn('[audio] Failed to fetch audio file:', candidate, err && err.message ? err.message : err);
          return null;
        })
        .then(buf => {
          if (buf) return buf;
          if (idx + 1 < candidates.length) return tryNext(idx + 1);
          console.warn('[audio] Failed to load or decode audio file:', url);
          return null;
        });
    };
    return tryNext(0);
  }
  function decodeB64(b64, cb, label) {
    try {
      const bin = atob(b64);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      decodeAudioSafe(buf.buffer, label || 'base64').then(decoded => {
        if (decoded && cb) cb(decoded);
      });
    } catch (e) {
      console.warn('[audio] Failed to parse base64 audio:', label || 'base64', e && e.message ? e.message : e);
    }
  }
  const voiceAttempted = {};
  function loadVoiceClip(text, val) {
    if (!val || !ctx || voiceSamples[text] || voicePending[text] || voiceAttempted[text]) return;
    voiceAttempted[text] = true;
    if (typeof val === 'string' && (val.startsWith('/') || val.startsWith('assets/') || val.startsWith('public/') || val.startsWith('http'))) {
      if (typeof fetch !== 'function') return;
      const p = fetchAndDecodeAudio(val)
        .then(buf => {
          if (buf) voiceSamples[text] = buf;
          return buf || null;
        })
        .catch(() => null)
        .then(buf => {
          delete voicePending[text];
          return buf;
        });
      voicePending[text] = p;
      return;
    }
    decodeB64(val, b => { voiceSamples[text] = b; }, 'voice:' + text.slice(0, 32));
  }
  function ensureVoiceLoaded(key) {
    if (!key || !ctx) return;
    const V = LO.VOICE_DATA;
    if (V && V[key]) loadVoiceClip(key, V[key]);
  }
  const BREATH_MAX_SEC = 12.0;
  A.BREATH_MAX_SEC = BREATH_MAX_SEC;
  function trimAudioBuffer(buf, maxSec) {
    if (!buf || !ctx) return buf;
    const maxFrames = Math.min(buf.length, Math.floor(buf.sampleRate * maxSec));
    if (maxFrames <= 0) return buf;
    const out = ctx.createBuffer(buf.numberOfChannels, maxFrames, buf.sampleRate);
    const fadeFrames = Math.min(Math.floor(buf.sampleRate * 0.03), Math.floor(maxFrames * 0.05));
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const src = buf.getChannelData(ch);
      const dst = out.getChannelData(ch);
      dst.set(src.subarray(0, maxFrames));
      for (let i = 0; i < fadeFrames; i++) {
        const k = i / fadeFrames;
        dst[i] *= k;
        dst[maxFrames - 1 - i] *= k;
      }
    }
    return out;
  }
  function loadBreathingClip() {
    if (typeof fetch !== 'function' || !ctx) return;
    const url = '/assets/aistudio/freesound_community-breathing-6091_970a27c3.mp3';
    fetchAndDecodeAudio(url).then(buf => {
      if (!buf || !ctx) return;
      samples.panting = trimAudioBuffer(buf, BREATH_MAX_SEC);
      if (breathAmt > 0.02) A.setBreathing(breathAmt);
    });
  }
  function loadSniffingClip() {
    if (typeof fetch !== 'function' || !ctx) return;
    const url = '/assets/aistudio/freesound_community-sniffing-77608_a7ceb756.mp3';
    fetchAndDecodeAudio(url).then(buf => {
      if (!buf || !ctx) return;
      samples.houndSniff = trimAudioBuffer(buf, 16.0);
    });
  }
  function loadSamples() {
    // Stagger SFX decoding gently across background slices so leaving the warning screen causes zero CPU/memory spike.
    // Voice MP3s load lazily on-demand in A.say() (with only the opening intro line warmed later).
    const D = LO.SOUND_DATA;
    if (D) {
      const keys = Object.keys(D).filter(k => k !== 'panting');
      // Decode heaviest clip ('death') last
      keys.sort((a, b) => (a === 'death' ? 1 : b === 'death' ? -1 : 0));
      let idx = 0;
      const pumpNext = () => {
        if (!ctx || idx >= keys.length) return;
        const key = keys[idx++];
        decodeB64(D[key], b => { samples[key] = b; }, 'sound:' + key);
        if (idx < keys.length) setTimeout(pumpNext, 55);
      };
      setTimeout(pumpNext, 220);
    }
    setTimeout(loadBreathingClip, 950);
    setTimeout(loadSniffingClip, 1500);
    setTimeout(() => {
      ensureVoiceLoaded('Okay. Evidence. Footprints, wreckage, anything that proves that thing was here.');
    }, 2400);
  }
  A.getBreathingDuration = () => (samples.panting ? samples.panting.duration : 0);
  let deathSrc = null, deathStart = 0;
  A.DEATH_TV_ON = 2.31;     // the click + CRT whine of the TV switching on
  A.DEATH_TAPE = 3.3;       // whine has faded: the tape starts
  A.playDeathMusic = function (onEnd) {
    A.stopDeathMusic();
    if (!ctx || !samples.death) return false;
    const s = ctx.createBufferSource();
    s.buffer = samples.death;
    // plays once; when it finishes you're sent back to the title screen
    s.onended = () => { if (deathSrc === s) { deathSrc = null; onEnd && onEnd(); } };
    const g = ctx.createGain(); g.gain.value = 1.4;
    s.connect(g); g.connect(musicBus);
    deathStart = ctx.currentTime + 0.05;
    s.start(deathStart);
    deathSrc = s;
    return true;
  };
  // seconds into the death track (unwrapped), or null if it isn't playing
  A.deathMusicTime = function () {
    if (!deathSrc) return null;
    return Math.max(0, ctx.currentTime - deathStart);
  };
  A.stopDeathMusic = function () {
    if (deathSrc) { try { deathSrc.stop(); } catch (e) {} deathSrc = null; }
  };
  let ringSrc = null;
  A.playRinging = function () {
    A.stopRinging();
    if (!ctx || !samples.ringing) return;
    const s = ctx.createBufferSource(); s.buffer = samples.ringing;
    const g = ctx.createGain(); g.gain.value = 1.0;
    s.connect(g); g.connect(sfxBus); s.start();
    ringSrc = s;
    s.onended = () => { if (ringSrc === s) ringSrc = null; };
  };
  A.sampleNames = () => Object.keys(samples);
  // the death sound. fast = the short version (noise + TV-off), otherwise the long recording.
  let deathT0 = null;
  A.deathElapsed = function () { return (ctx && deathT0 !== null) ? Math.max(0, ctx.currentTime - deathT0) : null; };
  A.playDeathNoise = function (fast) {
    deathT0 = null;
    if (!ctx) return;
    const duck = coopScale();
    if (!fast) {
      if (!samples.deathlong) return;
      const s = ctx.createBufferSource(); s.buffer = samples.deathlong;
      const g = ctx.createGain(); g.gain.value = 1.35 * Math.min(1, S.master * 1.25) * Math.max(0.4, S.sfx) * duck;
      s.connect(g); g.connect(ctx.destination);
      deathT0 = ctx.currentTime + 0.02; s.start(deathT0);
      return;
    }
    if (!samples.deathnoise) return;
    const s = ctx.createBufferSource(); s.buffer = samples.deathnoise;
    // straight to the speakers (skipping the game's compressor) so nothing squashes it
    // pushed hard into a soft saturator: louder than anything else in the game, without harsh clipping
    const drive = ctx.createGain(); drive.gain.value = 2.2;
    const sat = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) { const x = i / (curve.length - 1) * 2 - 1; curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
    sat.curve = curve; sat.oversample = '4x';
    const out = ctx.createGain(); out.gain.value = 1.0 * Math.min(1, S.master * 1.25) * Math.max(0.4, S.sfx) * duck;
    s.connect(drive); drive.connect(sat); sat.connect(out); out.connect(ctx.destination);
    const t0 = ctx.currentTime;
    s.start(t0);
    deathT0 = t0;
    // ...and the TV switching off picks up exactly where the noise ends (1.40s), so its
    // pop lands as the screen collapses (2.25s after death)
    if (samples.tvoff) {
      const tv = ctx.createBufferSource(); tv.buffer = samples.tvoff;
      const tg = ctx.createGain(); tg.gain.value = 1.4 * Math.min(1, S.master * 1.25) * Math.max(0.4, S.sfx) * duck;
      tv.connect(tg); tg.connect(ctx.destination);
      tv.start(t0 + 1.40);
      tvoffScheduled = t0;
    }
  };
  A.playJumpscareSting = function (cause) {
    if (!ctx) return;
    const allowed = cause === 'trailhound' || cause === 'mimic' || cause === 'timber' || cause === 'crowflock' ||
      cause === 'siren' || cause === 'tenant' || cause === 'silent' || cause === 'moth' ||
      cause === 'sneaky' || cause === 'exposure' || cause === 'fastone';
    if (!allowed) return;
    const t = ctx.currentTime;
    const vol = 0.85 * Math.min(1, S.master * 1.2) * Math.max(0.4, S.sfx) * coopScale();
    const out = ctx.createGain();
    out.gain.value = vol;
    out.connect(ctx.destination);

    if (cause === 'siren') {
      // twin-megaphone distorted EAS / air-raid blast + sub thump
      [310, 466, 622].forEach((freq, i) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.linearRampToValueAtTime(freq * (i === 1 ? 1.18 : 0.86), t + 0.18);
        o.frequency.exponentialRampToValueAtTime(freq * 0.45, t + 0.88);
        const og = ctx.createGain(); env(og, t, 0.008, 0.34, 0.85, 0.0001);
        o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.92);
      });
      const sub = ctx.createOscillator(); sub.type = 'sine';
      sub.frequency.setValueAtTime(110, t); sub.frequency.exponentialRampToValueAtTime(36, t + 0.65);
      const sg = ctx.createGain(); env(sg, t, 0.005, 0.9, 0.62, 0.0001);
      sub.connect(sg); sg.connect(out); sub.start(t); sub.stop(t + 0.7);
    } else if (cause === 'tenant') {
      // violent locker door slam + metallic grate shriek
      const slam = ctx.createOscillator(); slam.type = 'triangle';
      slam.frequency.setValueAtTime(160, t); slam.frequency.exponentialRampToValueAtTime(32, t + 0.55);
      const sg = ctx.createGain(); env(sg, t, 0.003, 1.0, 0.52, 0.0001);
      slam.connect(sg); sg.connect(out); slam.start(t); slam.stop(t + 0.6);
      [520, 790].forEach(f => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t + 0.02); o.frequency.exponentialRampToValueAtTime(f * 1.45, t + 0.25);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 3.5;
        const g = ctx.createGain(); env(g, t + 0.02, 0.004, 0.42, 0.45, 0.0001);
        o.connect(bp); bp.connect(g); g.connect(out); o.start(t + 0.02); o.stop(t + 0.52);
      });
    } else if (cause === 'silent') {
      // abyssal sub void drop + high dissonant tape shriek
      const sub = ctx.createOscillator(); sub.type = 'sine';
      sub.frequency.setValueAtTime(84, t); sub.frequency.exponentialRampToValueAtTime(24, t + 0.85);
      const sg = ctx.createGain(); env(sg, t, 0.005, 0.95, 0.8, 0.0001);
      sub.connect(sg); sg.connect(out); sub.start(t); sub.stop(t + 0.9);
      [1340, 1410, 2090].forEach(f => {
        const o = ctx.createOscillator(); o.type = 'square';
        o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 0.72, t + 0.72);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 2.0;
        const g = ctx.createGain(); env(g, t, 0.01, 0.24, 0.7, 0.0001);
        o.connect(bp); bp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.76);
      });
    } else if (cause === 'moth') {
      // explosive frantic wing thrash + piercing compound shriek
      [980, 1460].forEach(f => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.56, t + 0.58);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 2.5;
        const g = ctx.createGain(); env(g, t, 0.004, 0.45, 0.55, 0.0001);
        o.connect(bp); bp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.62);
      });
      for (let i = 0; i < 5; i++) {
        const st = t + i * 0.07;
        const n = noiseSrc(false, false);
        const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 1400;
        const ng = ctx.createGain(); env(ng, st, 0.004, 0.55, 0.08, 0.0001);
        n.connect(lp); lp.connect(ng); ng.connect(out); n.start(st); n.stop(st + 0.11);
      }
    } else if (cause === 'sneaky') {
      // sharp close-range hiss + jarring jaw snap + string stab
      const n = noiseSrc(false, false);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
      const ng = ctx.createGain(); env(ng, t, 0.003, 0.82, 0.28, 0.0001);
      n.connect(hp); hp.connect(ng); ng.connect(out); n.start(t); n.stop(t + 0.34);
      [660, 700, 990].forEach(f => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t + 0.01); o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.62);
        const g = ctx.createGain(); env(g, t + 0.01, 0.004, 0.34, 0.6, 0.0001);
        o.connect(g); g.connect(out); o.start(t + 0.01); o.stop(t + 0.66);
      });
    } else if (cause === 'exposure') {
      // blinding flash capacitor pop + searing 2.4kHz tube whine
      const pop = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2800; bp.Q.value = 0.9;
      const pg = ctx.createGain(); env(pg, t, 0.001, 0.95, 0.22, 0.0001);
      pop.connect(bp); bp.connect(pg); pg.connect(out); pop.start(t); pop.stop(t + 0.26);
      [2380, 1780].forEach((f, idx) => {
        const o = ctx.createOscillator(); o.type = idx ? 'sawtooth' : 'sine';
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.78, t + 0.75);
        const g = ctx.createGain(); env(g, t, 0.004, idx ? 0.22 : 0.32, 0.72, 0.0001);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.8);
      });
    } else if (cause === 'fastone') {
      // sonic fence breach boom + vicious canine snarl + fang crunch
      const boom = ctx.createOscillator(); boom.type = 'sawtooth';
      boom.frequency.setValueAtTime(260, t);
      boom.frequency.linearRampToValueAtTime(420, t + 0.06);
      boom.frequency.exponentialRampToValueAtTime(48, t + 0.68);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1650;
      const bg = ctx.createGain(); env(bg, t, 0.006, 0.92, 0.66, 0.0001);
      boom.connect(lp); lp.connect(bg); bg.connect(out); boom.start(t); boom.stop(t + 0.74);
      const snap = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.2;
      const sg = ctx.createGain(); env(sg, t + 0.03, 0.002, 0.95, 0.2, 0.0001);
      snap.connect(bp); bp.connect(sg); sg.connect(out); snap.start(t + 0.03); snap.stop(t + 0.26);
    } else if (cause === 'trailhound') {
      // savage canine snarl sweep + sub-bass impact + bone snap
      const roar = ctx.createOscillator(); roar.type = 'sawtooth';
      roar.frequency.setValueAtTime(220, t);
      roar.frequency.linearRampToValueAtTime(340, t + 0.08);
      roar.frequency.exponentialRampToValueAtTime(58, t + 0.72);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const rg = ctx.createGain(); env(rg, t, 0.01, 0.9, 0.7, 0.0001);
      roar.connect(lp); lp.connect(rg); rg.connect(out); roar.start(t); roar.stop(t + 0.78);

      const snap = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 1.1;
      const sg = ctx.createGain(); env(sg, t + 0.04, 0.003, 0.95, 0.22, 0.0001);
      snap.connect(bp); bp.connect(sg); sg.connect(out); snap.start(t + 0.04); snap.stop(t + 0.28);
    } else if (cause === 'mimic') {
      // uncanny metallic-humanoid screech + torn radio static shriek + sharp cervical neck snap
      [410, 615, 935].forEach((freq, i) => {
        const o = ctx.createOscillator(); o.type = i === 1 ? 'sawtooth' : 'square';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.linearRampToValueAtTime(freq * 1.38, t + 0.14);
        o.frequency.exponentialRampToValueAtTime(freq * 0.48, t + 0.85);
        const og = ctx.createGain(); env(og, t, 0.006, 0.34, 0.82, 0.0001);
        o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.9);
      });
      const stat = noiseSrc(false, false);
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2600; hp.Q.value = 1.4;
      const ng = ctx.createGain(); env(ng, t, 0.005, 0.65, 0.55, 0.0001);
      stat.connect(hp); hp.connect(ng); ng.connect(out); stat.start(t); stat.stop(t + 0.6);
      // crisp bone crunch at t + 0.14s
      const snapAt = t + 0.14;
      const cr = noiseSrc(false, false);
      const cbp = ctx.createBiquadFilter(); cbp.type = 'bandpass'; cbp.frequency.value = 1850; cbp.Q.value = 1.1;
      const cg = ctx.createGain(); env(cg, snapAt, 0.001, 1.0, 0.11, 0.0001);
      cr.connect(cbp); cbp.connect(cg); cg.connect(out); cr.start(snapAt); cr.stop(snapAt + 0.15);
      const thump = ctx.createOscillator(); thump.type = 'triangle';
      thump.frequency.setValueAtTime(210, snapAt); thump.frequency.exponentialRampToValueAtTime(42, snapAt + 0.12);
      const tg = ctx.createGain(); env(tg, snapAt, 0.001, 0.9, 0.12, 0.0001);
      thump.connect(tg); tg.connect(out); thump.start(snapAt); thump.stop(snapAt + 0.15);
    } else if (cause === 'timber') {
      // violent trunk crack + deep hollow wood slam + dissonant shriek
      const slam = ctx.createOscillator(); slam.type = 'triangle';
      slam.frequency.setValueAtTime(140, t); slam.frequency.exponentialRampToValueAtTime(34, t + 0.65);
      const sg = ctx.createGain(); env(sg, t, 0.005, 1.0, 0.62, 0.0001);
      slam.connect(sg); sg.connect(out); slam.start(t); slam.stop(t + 0.7);

      [195, 580].forEach((freq, i) => {
        const cr = ctx.createOscillator(); cr.type = 'sawtooth';
        cr.frequency.setValueAtTime(freq, t + 0.03);
        cr.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.72);
        const cg = ctx.createGain(); env(cg, t + 0.03, 0.008, i ? 0.35 : 0.6, 0.7, 0.0001);
        cr.connect(cg); cg.connect(out); cr.start(t + 0.03); cr.stop(t + 0.78);
      });
      const spl = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1450; bp.Q.value = 1.0;
      const spg = ctx.createGain(); env(spg, t, 0.003, 0.9, 0.36, 0.0001);
      spl.connect(bp); bp.connect(spg); spg.connect(out); spl.start(t); spl.stop(t + 0.42);
    } else if (cause === 'crowflock') {
      // explosive overlapping crow caws + frantic wing flaps
      [0, 0.06, 0.14, 0.22, 0.34].forEach((off, idx) => {
        const f = 780 + (idx % 3) * 210;
        const caw = ctx.createOscillator(); caw.type = 'sawtooth';
        caw.frequency.setValueAtTime(f, t + off);
        caw.frequency.exponentialRampToValueAtTime(f * 0.54, t + off + 0.26);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1650; bp.Q.value = 2.2;
        const g = ctx.createGain(); env(g, t + off, 0.006, 0.42, 0.25, 0.0001);
        caw.connect(bp); bp.connect(g); g.connect(out); caw.start(t + off); caw.stop(t + off + 0.29);
      });
      for (let i = 0; i < 4; i++) {
        const st = t + i * 0.1;
        const n = noiseSrc(false, false);
        const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 1100;
        const ng = ctx.createGain(); env(ng, st, 0.008, 0.5, 0.12, 0.0001);
        n.connect(lp); lp.connect(ng); ng.connect(out); n.start(st); n.stop(st + 0.16);
      }
    }
  };
  A.stopRinging = function () { if (ringSrc) { try { ringSrc.stop(); } catch (e) {} ringSrc = null; } };

  // the wind has stopped: silence music, voices and every sound the world makes
  // the player is dead: cut every sound that belongs to the living world at once
  // (flashlight, heartbeat, wind, entities, Siren Head). Death sounds and music are unaffected.
  A.worldMuted = false;
  A.silenceWorld = function (on) {
    if (!ctx) return;
    A.worldMuted = on;
    const t = ctx.currentTime;
    if (on) {
      heartAmt = 0;
      breathAmt = 0;
      [breath && breath.g, buzz && buzz.g, wind && wind.g, wind && wind.wg, forestWind && forestWind.g1, forestWind && forestWind.g2,
       tenant && tenant.g, tenant && tenant.og, tenant && tenant.gg, silent && silent.og, silent && silent.sg, silent && silent.gg,
       moth && moth.g, moth && moth.gg, expo && expo.g1, expo && expo.g2, expo && expo.g3,
       fastGrowl && fastGrowl.g, sirenGrowl && sirenGrowl.g,
       proxAmb && proxAmb.out, envHum && envHum.g, birdBus, worldBus, reverbSend]
        .forEach(g => { if (g && g.gain) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); } });
      if (breath && breath.src) { try { breath.src.stop(); } catch (e) {} breath = null; }
      if (houndSniffState) { try { houndSniffState.src.stop(); } catch (e) {} houndSniffState = null; }
      if (mimicPullState) {
        try { mimicPullState.o1.stop(); mimicPullState.o2.stop(); mimicPullState.n.stop(); mimicPullState.o3 && mimicPullState.o3.stop(); mimicPullState.lfo && mimicPullState.lfo.stop(); } catch (e) {}
        mimicPullState = null;
      }
    } else if (worldBus && !A.still) {
      worldBus.gain.cancelScheduledValues(t); worldBus.gain.setTargetAtTime(1, t, 0.3);
      if (reverbSend) { reverbSend.gain.cancelScheduledValues(t); reverbSend.gain.setTargetAtTime(1, t, 0.3); }
      if (birdBus) birdBus.gain.setTargetAtTime(birdState.enabled && !birdState.indoor ? 1 : 0, t, 0.4);
    }
  };

  A.setStillness = function (on) {
    if (A.still === on) return;
    A.still = on;
    if (on) {
      A.stopVoices();
      A.setBreathing(0);
      A.setTrailhoundSniff && A.setTrailhoundSniff(false);
      A.setMimicPull && A.setMimicPull(false);
    }
    applyVolumes();
  };

  // ---------- helpers ----------
  function noiseSrc(brown, loop) {
    const s = ctx.createBufferSource();
    s.buffer = brown ? brownBuf : noiseBuf;
    s.loop = loop !== false;
    s.loopStart = Math.random();
    return s;
  }
  function env(g, t, a, peak, d, sustain, r, end) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + d);
    if (end !== undefined) {
      g.gain.setValueAtTime(Math.max(0.0001, sustain), end);
      g.gain.exponentialRampToValueAtTime(0.0001, end + r);
    }
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  A.mtof = mtof;

  let distCurve = null;
  function distortion(amount) {
    const ws = ctx.createWaveShaper();
    if (!distCurve) {
      const n = 1024; distCurve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = i / n * 2 - 1; distCurve[i] = Math.tanh(x * amount); }
    }
    ws.curve = distCurve; ws.oversample = '2x';
    return ws;
  }

  // ---------- 3D audio ----------
  let subCamPos = { x: 0, y: 1.6, z: 0 }, subCamRight = { x: 1, z: 0 };
  const _lastListener = { px: 1e9, py: 1e9, pz: 1e9, fx: 0, fy: 0, fz: 0, ux: 0, uy: 1, uz: 0, t: -1 };
  A.setListener = function (pos, fwd, up) {
    if (!pos || !fwd || !up) return;
    const px = Number.isFinite(pos.x) ? pos.x : 0;
    const py = Number.isFinite(pos.y) ? pos.y : 0;
    const pz = Number.isFinite(pos.z) ? pos.z : 0;
    const fx = Number.isFinite(fwd.x) ? fwd.x : 0;
    const fy = Number.isFinite(fwd.y) ? fwd.y : 0;
    const fz = Number.isFinite(fwd.z) ? fwd.z : -1;
    const ux = Number.isFinite(up.x) ? up.x : 0;
    const uy = Number.isFinite(up.y) ? up.y : 1;
    const uz = Number.isFinite(up.z) ? up.z : 0;
    subCamPos = { x: px, y: py, z: pz };
    const rx = fy * uz - fz * uy;
    const rz = fx * uy - fy * ux;
    const rl = Math.hypot(rx, rz) || 1;
    subCamRight = { x: rx / rl, z: rz / rl };
    if (!ctx) return;
    const t = ctx.currentTime;
    const ll = _lastListener;
    if (ll.t >= 0 && (t - ll.t) < 0.06 &&
        Math.abs(px - ll.px) <= 0.002 && Math.abs(py - ll.py) <= 0.002 && Math.abs(pz - ll.pz) <= 0.002 &&
        Math.abs(fx - ll.fx) <= 0.002 && Math.abs(fy - ll.fy) <= 0.002 && Math.abs(fz - ll.fz) <= 0.002 &&
        Math.abs(ux - ll.ux) <= 0.002 && Math.abs(uy - ll.uy) <= 0.002 && Math.abs(uz - ll.uz) <= 0.002) {
      return;
    }
    ll.px = px; ll.py = py; ll.pz = pz;
    ll.fx = fx; ll.fy = fy; ll.fz = fz;
    ll.ux = ux; ll.uy = uy; ll.uz = uz;
    ll.t = t;
    const L = ctx.listener;
    if (L.positionX) {
      L.positionX.setTargetAtTime(px, t, 0.02); L.positionY.setTargetAtTime(py, t, 0.02); L.positionZ.setTargetAtTime(pz, t, 0.02);
      L.forwardX.setTargetAtTime(fx, t, 0.02); L.forwardY.setTargetAtTime(fy, t, 0.02); L.forwardZ.setTargetAtTime(fz, t, 0.02);
      L.upX.setTargetAtTime(ux, t, 0.02); L.upY.setTargetAtTime(uy, t, 0.02); L.upZ.setTargetAtTime(uz, t, 0.02);
    } else {
      L.setPosition(px, py, pz);
      L.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  };
  function panner(pos, ref, roll) {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = ref || 8;
    p.rolloffFactor = roll || 1;
    p.maxDistance = 10000;
    setPannerPos(p, pos);
    return p;
  }
  function setPannerPos(p, pos) {
    if (!p || !pos) return;
    const x = Number.isFinite(pos.x) ? pos.x : 0;
    const y = Number.isFinite(pos.y) ? pos.y : 0;
    const z = Number.isFinite(pos.z) ? pos.z : 0;
    if (p.positionX) {
      const t = ctx.currentTime;
      p.positionX.setTargetAtTime(x, t, 0.03); p.positionY.setTargetAtTime(y, t, 0.03); p.positionZ.setTargetAtTime(z, t, 0.03);
    } else p.setPosition(x, y, z);
  }
  A.setPannerPos = (p, pos) => ctx && setPannerPos(p, pos);

  // ---------- player SFX ----------
  A.footstep = function (kind, indoor, forest) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const vol = kind === 'run' ? 0.5 : kind === 'crouch' ? 0.09 : 0.23;
    // crisp dry pine-needle & twig crunch overlay when walking on forest ground
    if (forest && !indoor) {
      const nC = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = (kind === 'run' ? 3200 : 2500) + Math.random() * 900; bp.Q.value = 1.25;
      const gC = ctx.createGain();
      env(gC, t, 0.003, vol * (kind === 'run' ? 0.95 : kind === 'crouch' ? 0.55 : 0.78), 0.095, 0.0001);
      nC.connect(bp); bp.connect(gC); gC.connect(sfxBus);
      nC.start(t); nC.stop(t + 0.14);
      const hits = kind === 'crouch' ? 1 : 2;
      for (let i = 0; i < hits; i++) {
        const dt = i === 0 ? 0.008 : 0.032 + Math.random() * 0.025;
        const tw = noiseSrc(false, false);
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3400;
        const gt = ctx.createGain();
        env(gt, t + dt, 0.001, vol * (i === 0 ? 0.72 : 0.48), 0.028, 0.0001);
        tw.connect(hp); hp.connect(gt); gt.connect(sfxBus);
        tw.start(t + dt); tw.stop(t + dt + 0.05);
      }
    }
    const stepBufs = [samples.step1, samples.step2, samples.step3, samples.step4, samples.step5].filter(Boolean);
    if (stepBufs.length) {
      const s = ctx.createBufferSource();
      s.buffer = stepBufs[(Math.random() * stepBufs.length) | 0];
      s.playbackRate.value = (kind === 'run' ? 1.06 : kind === 'crouch' ? 0.80 : 0.94) + Math.random() * 0.11;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.value = kind === 'crouch' ? (indoor ? 950 : 1250) : kind === 'run' ? (indoor ? 3200 : 4800) : (indoor ? 1900 : 2800);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * 0.96, t);
      s.connect(f); f.connect(g); g.connect(sfxBus);
      if (sfxReverbTap) g.connect(sfxReverbTap);
      s.start(t);
      return;
    }
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.value = (indoor ? 900 : 600) + Math.random() * 300; f.Q.value = 0.9;
    const g = ctx.createGain();
    env(g, t, 0.004, vol, 0.09, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus);
    if (sfxReverbTap) g.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.2);
    // low thump
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.08);
    const g2 = ctx.createGain(); env(g2, t, 0.003, vol * 0.8, 0.1, 0.0001);
    o.connect(g2); g2.connect(sfxBus); o.start(t); o.stop(t + 0.15);
  };

  A.footstepAt = function (pos, kind, indoor, forest) {
    if (!ctx || !pos) return;
    const t = ctx.currentTime;
    const p = panner(pos, 6, 1.15);
    p.connect(worldBus);
    const vol = (kind === 'run' ? 0.42 : kind === 'crouch' ? 0.07 : 0.19);
    const stepBufs = [samples.step1, samples.step2, samples.step3, samples.step4, samples.step5].filter(Boolean);
    if (stepBufs.length) {
      const s = ctx.createBufferSource();
      s.buffer = stepBufs[(Math.random() * stepBufs.length) | 0];
      s.playbackRate.value = (kind === 'run' ? 1.06 : kind === 'crouch' ? 0.80 : 0.94) + Math.random() * 0.11;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.value = kind === 'crouch' ? (indoor ? 900 : 1150) : kind === 'run' ? (indoor ? 2800 : 4200) : (indoor ? 1700 : 2500);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * 0.9, t);
      s.connect(f); f.connect(g); g.connect(p);
      s.start(t);
      return;
    }
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.value = (forest ? 1400 : indoor ? 900 : 600) + Math.random() * 300; f.Q.value = 0.9;
    const g = ctx.createGain();
    env(g, t, 0.004, vol, 0.09, 0.0001);
    n.connect(f); f.connect(g); g.connect(p);
    n.start(t); n.stop(t + 0.2);
  };

  A.land = function (hard) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    const g = ctx.createGain(); env(g, t, 0.003, hard ? 0.9 : 0.5, 0.2, 0.0001);
    o.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
    o.start(t); o.stop(t + 0.3);
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
    const g2 = ctx.createGain(); env(g2, t, 0.002, 0.5, 0.15, 0.0001);
    n.connect(f); f.connect(g2); g2.connect(sfxBus); if (sfxReverbTap) g2.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.25);
  };

  A.jumpGrunt = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 3;
    const g = ctx.createGain(); env(g, t, 0.01, 0.25, 0.12, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.2);
  };

  // player exhaustion panting (loops only the 0..12s clip from the breathing asset)
  let breath = null, breathAmt = 0, breathStopTimer = null;
  A.setBreathing = function (amt) {
    const clean = (A.worldMuted || A.still) ? 0 : Math.max(0, Math.min(1, amt || 0));
    breathAmt = clean;
    if (!ctx || !samples.panting) return;
    const t = ctx.currentTime;
    if (clean > 0.02) {
      if (breathStopTimer) { clearTimeout(breathStopTimer); breathStopTimer = null; }
      if (!breath) {
        const src = ctx.createBufferSource();
        src.buffer = samples.panting;
        src.loop = true;
        src.loopStart = 0;
        src.loopEnd = Math.min(BREATH_MAX_SEC, samples.panting.duration);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 3200;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        src.connect(f); f.connect(g); g.connect(sfxBus);
        src.start(t, 0);
        breath = { src, f, g };
      }
      breath.f.frequency.setTargetAtTime(2400 + clean * 2400, t, 0.15);
      breath.g.gain.setTargetAtTime(0.10 + clean * 0.36, t, 0.14);
    } else if (breath) {
      breath.g.gain.setTargetAtTime(0, t, 0.16);
      if (!breathStopTimer) {
        breathStopTimer = setTimeout(() => {
          breathStopTimer = null;
          if (breathAmt <= 0.02 && breath) {
            try { breath.src.stop(); } catch (e) {}
            breath = null;
          }
        }, 650);
      }
    }
  };

  // flashlight hum (the "slight buzzing")
  let buzz = null;
  A.setFlashlightBuzz = function (on, flicker) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!buzz) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 240.7;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 4;
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(sfxBus);
      o.start(); o2.start();
      buzz = { g };
    }
    buzz.g.gain.setTargetAtTime(on ? (0.05 + (flicker || 0) * 0.1) : 0, ctx.currentTime, 0.03);
  };

  // dying interior ceiling bulb: tiny electrical arc snap + brief 120Hz ballast/filament hum
  A.bulbFlicker = function (pos, strength, style) {
    if (!ctx || A.worldMuted || A.still || !pos) return;
    const str = Math.max(0.1, Math.min(1, strength === undefined ? 0.65 : strength));
    const t = ctx.currentTime;
    const p = panner({ x: pos.x, y: pos.y, z: pos.z }, 3.2, 1.35);
    p.connect(worldBus);

    // electrical contact snap
    const snap = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = style === 'fluoro' ? (2900 + Math.random() * 900) : (1900 + Math.random() * 650);
    bp.Q.value = 2.8;
    const ng = ctx.createGain();
    env(ng, t, 0.001, 0.055 * str, 0.024, 0.0001);
    snap.connect(bp); bp.connect(ng); ng.connect(p);
    snap.start(t); snap.stop(t + 0.045);

    // brief 120Hz starter / filament buzz
    const dur = style === 'fluoro' ? (0.09 + Math.random() * 0.11) : (0.06 + Math.random() * 0.08);
    const o = ctx.createOscillator();
    o.type = style === 'fluoro' ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(119 + Math.random() * 3, t);
    const lf = ctx.createBiquadFilter();
    lf.type = 'bandpass';
    lf.frequency.value = style === 'fluoro' ? 920 : 540;
    lf.Q.value = 1.6;
    const og = ctx.createGain();
    env(og, t, 0.004, (style === 'fluoro' ? 0.042 : 0.028) * str, dur * 0.45, 0.012 * str, dur * 0.55, t + dur * 0.5);
    o.connect(lf); lf.connect(og); og.connect(p);
    o.start(t); o.stop(t + dur + 0.04);
  };

  A.click = function (hi) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(hi ? 2400 : 1600, t);
    const g = ctx.createGain(); env(g, t, 0.001, 0.15, 0.03, 0.0001);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.05);
  };

  A.shutter = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [0, 0.07].forEach((dt, i) => {
      const n = noiseSrc(false, false);
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
      const g = ctx.createGain(); env(g, t + dt, 0.001, i ? 0.35 : 0.5, 0.04, 0.0001);
      n.connect(f); f.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
      n.start(t + dt); n.stop(t + dt + 0.08);
    });
    // flash recharge whine
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1800, t + 0.15); o.frequency.exponentialRampToValueAtTime(7000, t + 1.2);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.setValueAtTime(0.02, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 1.3);
  };

  A.pickup = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [72, 79].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m);
      const g = ctx.createGain(); env(g, t + i * 0.08, 0.005, 0.18, 0.25, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + i * 0.08); o.stop(t + 0.5);
    });
  };

  A.bandageHeal = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    // soft cloth wrap rustle + gentle relief tone
    const n = noiseSrc(false, false);
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.setValueAtTime(1400, t); nf.Q.value = 1.6;
    const ng = ctx.createGain(); env(ng, t, 0.04, 0.22, 0.2, 0.0001);
    n.connect(nf); nf.connect(ng); ng.connect(sfxBus);
    n.start(t); n.stop(t + 0.52);
    [60, 67, 72].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m);
      const g = ctx.createGain(); env(g, t + 0.08 + i * 0.07, 0.02, 0.12, 0.25, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + 0.08 + i * 0.07); o.stop(t + 0.55);
    });
  };

  A.flareIgnite = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    let dest = sfxBus;
    if (pos) {
      const p = panner(pos, 5, 1.0);
      p.connect(worldBus);
      dest = p;
    }
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(3400, t);
    f.frequency.exponentialRampToValueAtTime(1600, t + 0.85);
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
    n.connect(f); f.connect(g); g.connect(dest);
    if (!pos && sfxReverbTap) g.connect(sfxReverbTap);
    n.start(t); n.stop(t + 1.1);
  };

  A.nvgToggle = function (on) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const g = ctx.createGain();
    if (on) {
      o.frequency.setValueAtTime(1600, t);
      o.frequency.exponentialRampToValueAtTime(4200, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.055, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g); g.connect(sfxBus);
      o.start(t); o.stop(t + 0.26);
    } else {
      o.frequency.setValueAtTime(3200, t);
      o.frequency.exponentialRampToValueAtTime(900, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.04, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g); g.connect(sfxBus);
      o.start(t); o.stop(t + 0.17);
    }
  };

  A.nvgFlash = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    // Capacitor pop + short sharp whine discharge
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'highpass';
    f.frequency.setValueAtTime(1800, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.28, t + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    n.connect(f); f.connect(ng); ng.connect(sfxBus);
    if (sfxReverbTap) ng.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.2);

    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(5200, t);
    o.frequency.exponentialRampToValueAtTime(1800, t + 0.26);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.08, t + 0.012);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(og); og.connect(sfxBus);
    o.start(t); o.stop(t + 0.32);
  };

  A.trackerPing = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1480, t);
    o.frequency.exponentialRampToValueAtTime(1120, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(sfxBus);
    o.start(t); o.stop(t + 0.26);
  };

  A.adrenalineInject = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(1200, t);
    f.frequency.exponentialRampToValueAtTime(420, t + 0.22);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.18, t + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    n.connect(f); f.connect(ng); ng.connect(sfxBus);
    n.start(t); n.stop(t + 0.28);

    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(220, t + 0.38);
    const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 600;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.06, t + 0.04);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(of); of.connect(og); og.connect(sfxBus);
    o.start(t); o.stop(t + 0.48);
  };

  A.reviveSuccess = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [64, 68, 71, 76].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m);
      const g = ctx.createGain(); env(g, t + i * 0.055, 0.01, 0.16, 0.26, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + i * 0.055); o.stop(t + 0.65);
    });
  };

  A.evidenceSting = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [50, 57, 62, 65].forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200;
      const g = ctx.createGain(); env(g, t + i * 0.03, 0.02, 0.07, 1.6, 0.0001);
      o.connect(f); f.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 2);
    });
  };

  A.hideDoor = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, t); o.frequency.linearRampToValueAtTime(260, t + 0.3);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 800; f.Q.value = 6;
    const g = ctx.createGain(); env(g, t, 0.02, 0.06, 0.3, 0.0001);
    o.connect(f); f.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
    o.start(t); o.stop(t + 0.4);
    const n = noiseSrc(false, false);
    const g2 = ctx.createGain(); env(g2, t + 0.28, 0.002, 0.2, 0.08, 0.0001);
    const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 900;
    n.connect(f2); f2.connect(g2); g2.connect(sfxBus); if (sfxReverbTap) g2.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.5);
  };

  // heartbeat — intensity 0..1
  let heartNext = 0, heartAmt = 0;
  A.setHeartbeat = function (amt) { heartAmt = A.worldMuted ? 0 : amt; };
  function heartTick() {
    if (!ctx || heartAmt < 0.05 || A.still) return;
    const t = ctx.currentTime;
    if (t < heartNext) return;
    const bpm = 60 + heartAmt * 90;
    heartNext = t + 60 / bpm;
    [0, 0.16].forEach((dt, i) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(70, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.12);
      const g = ctx.createGain(); env(g, t + dt, 0.005, heartAmt * (i ? 0.35 : 0.5), 0.14, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + dt); o.stop(t + dt + 0.2);
    });
  }

  // ambient wind bed
  let wind = null;
  A.setWind = function (vol, gustAmt, tc) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!wind) {
      const n = noiseSrc(true, true);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
      const lg = ctx.createGain(); lg.gain.value = 250;
      lfo.connect(lg); lg.connect(f.frequency);
      n.connect(f); f.connect(g); g.connect(sfxBus); n.start(); lfo.start();
      // a thin whistle that rises with gusts
      const n2 = noiseSrc(false, true);
      const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 9;
      const wg = ctx.createGain(); wg.gain.value = 0;
      n2.connect(wf); wf.connect(wg); wg.connect(sfxBus); n2.start();
      wind = { g, wg, wf };
    }
    // vol: overall level, gust: 0..1 strength of the current gust, tc: fade time
    const t = ctx.currentTime, gust = gustAmt === undefined ? 0.5 : gustAmt;
    wind.g.gain.setTargetAtTime(vol * (0.6 + gust * 0.8), t, tc || 1.0);
    wind.wg.gain.setTargetAtTime(vol * gust * gust * 0.5, t, tc || 1.0);
    wind.wf.frequency.setTargetAtTime(700 + gust * 700, t, 0.6);
  };

  // dynamic pine-needle canopy rustle & creaking boughs driven by game wind setting & forest proximity
  let forestWind = null;
  A.setForestWindRustle = function (windVol, gustAmt, forestProx, tc) {
    if (!ctx) return;
    if (A.worldMuted || A.still) {
      if (forestWind) {
        const t = ctx.currentTime;
        forestWind.g1.gain.setTargetAtTime(0, t, 0.15);
        forestWind.g2.gain.setTargetAtTime(0, t, 0.15);
      }
      return;
    }
    const w = Math.max(0, Math.min(1, windVol || 0));
    const p = Math.max(0, Math.min(1, forestProx || 0));
    const gust = gustAmt === undefined ? 0.5 : Math.max(0, Math.min(1, gustAmt));
    if (!forestWind) {
      if (w <= 0.005 || p <= 0.01) return;
      // pine needle canopy rustle
      const n1 = noiseSrc(false, true);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 1650; f1.Q.value = 1.1;
      const lfo1 = ctx.createOscillator(); lfo1.frequency.value = 0.22;
      const lg1 = ctx.createGain(); lg1.gain.value = 520;
      lfo1.connect(lg1); lg1.connect(f1.frequency);
      const g1 = ctx.createGain(); g1.gain.value = 0;
      n1.connect(f1); f1.connect(g1); g1.connect(worldBus);
      n1.start(); lfo1.start();
      // heavy tree-branch sway rustle
      const n2 = noiseSrc(true, true);
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 340; f2.Q.value = 1.7;
      const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.14;
      const lg2 = ctx.createGain(); lg2.gain.value = 110;
      lfo2.connect(lg2); lg2.connect(f2.frequency);
      const g2 = ctx.createGain(); g2.gain.value = 0;
      n2.connect(f2); f2.connect(g2); g2.connect(worldBus);
      n2.start(); lfo2.start();
      forestWind = { g1, g2, f1, f2 };
    }
    const t = ctx.currentTime, smoothT = tc || 0.75;
    const envLevel = w * (0.25 + gust * 0.85) * (0.08 + p * 0.92);
    forestWind.g1.gain.setTargetAtTime(envLevel * 0.055, t, smoothT);
    forestWind.g2.gain.setTargetAtTime(envLevel * 0.095, t, smoothT);
    forestWind.f1.frequency.setTargetAtTime(1350 + gust * 1150, t, 0.5);
    forestWind.f2.frequency.setTargetAtTime(280 + gust * 180, t, 0.5);
  };

  // procedural rustling forest foliage + eerie wind chimes driven by entity proximity (0..1)
  let proxAmb = null, proxLevel = 0, nextChimeAt = 0;
  const CHIME_NOTES = [523.25, 587.33, 622.25, 783.99, 932.33, 1046.5];
  A.setProximityAmbient = function (nearFactor) {
    if (!ctx) return;
    if (A.worldMuted) { proxLevel = 0; return; }
    proxLevel = Math.max(0, Math.min(1, nearFactor || 0));
    if (!proxAmb) {
      const out = ctx.createGain(); out.gain.value = 1;
      out.connect(worldBus);
      // dual swept bandpass foliage rustle
      const n1 = noiseSrc(false, true);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 2100; f1.Q.value = 1.4;
      const lfo1 = ctx.createOscillator(); lfo1.frequency.value = 0.24;
      const lg1 = ctx.createGain(); lg1.gain.value = 650;
      lfo1.connect(lg1); lg1.connect(f1.frequency);
      const rg = ctx.createGain(); rg.gain.value = 0;
      n1.connect(f1); f1.connect(rg); rg.connect(out);
      n1.start(); lfo1.start();
      proxAmb = { out, rg, f1 };
      nextChimeAt = ctx.currentTime + 2.5;
    }
    const t = ctx.currentTime;
    const rustleGain = (!A.still && !A.worldMuted) ? (0.008 + proxLevel * proxLevel * 0.068) : 0;
    proxAmb.rg.gain.setTargetAtTime(rustleGain, t, 0.35);
    proxAmb.f1.frequency.setTargetAtTime(1750 + proxLevel * 1200, t, 0.45);
  };
  function chimeTick() {
    if (!ctx || !proxAmb || A.still || A.worldMuted || proxLevel <= 0.04) return;
    const t = ctx.currentTime;
    if (t < nextChimeAt) return;
    const interval = Math.max(0.28, 3.8 - proxLevel * 3.35) * (0.65 + Math.random() * 0.7);
    nextChimeAt = t + interval;
    const hits = proxLevel > 0.55 ? (Math.random() < 0.5 ? 2 : 3) : 1;
    for (let h = 0; h < hits; h++) {
      const ht = t + h * (0.08 + Math.random() * 0.14);
      const f0 = CHIME_NOTES[(Math.random() * CHIME_NOTES.length) | 0] * (0.985 + Math.random() * 0.03);
      const dur = 1.3 + Math.random() * 1.1;
      const vol = (0.012 + proxLevel * 0.045) * (h === 0 ? 1 : 0.7);
      const dest = ctx.createStereoPanner ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = (Math.random() - 0.5) * 1.4; sp.connect(proxAmb.out); return sp; })() : proxAmb.out;
      [[1, 1.0], [2.756, 0.38], [5.404, 0.14]].forEach(([mul, amp]) => {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(f0 * mul, ht);
        o.frequency.linearRampToValueAtTime(f0 * mul * (1 + (Math.random() - 0.5) * 0.006), ht + dur);
        const g = ctx.createGain();
        env(g, ht, 0.006, vol * amp, dur, 0.0001);
        o.connect(g); g.connect(dest);
        o.start(ht); o.stop(ht + dur + 0.05);
      });
    }
  }

  // subtle randomized exterior forest birdsong — contrasts with the dead-quiet streets
  let birdBus = null;
  const birdState = { enabled: false, indoor: false, perimK: 0, nextAt: 0, calmUntil: 0, hushed: false };
  A.updateBirdsong = function (dt, pos, indoor, halfSize, enabled, disturbed) {
    if (!ctx) return;
    if (!birdBus) {
      birdBus = ctx.createGain();
      birdBus.gain.value = 0;
      birdBus.connect(worldBus);
    }
    const wasOff = !birdState.enabled || birdState.indoor;
    birdState.enabled = !!enabled;
    birdState.indoor = !!indoor;
    if (pos) {
      const lim = halfSize || 110;
      const edgeDist = Math.max(Math.abs(pos.x), Math.abs(pos.z)) / lim;
      birdState.perimK = Math.max(0, Math.min(1, (edgeDist - 0.35) / 0.65));
    } else {
      birdState.perimK = 0;
    }
    const t = ctx.currentTime;
    if (!birdState.enabled || A.still || A.worldMuted) {
      birdBus.gain.setTargetAtTime(0, t, 0.35);
      return;
    }
    if (disturbed) {
      birdState.calmUntil = Math.max(birdState.calmUntil, t + 6.5 + Math.random() * 2.5);
      birdState.hushed = true;
      birdBus.gain.setTargetAtTime(0, t, 0.22);
      return;
    }
    if (t < birdState.calmUntil) {
      birdBus.gain.setTargetAtTime(0, t, 0.3);
      return;
    }
    if (birdState.hushed) {
      birdState.hushed = false;
      birdState.nextAt = Math.max(birdState.nextAt, t + 2.0 + Math.random() * 4.5);
    }
    if (birdState.indoor) {
      birdBus.gain.setTargetAtTime(0.12, t, 0.6);
      return;
    }
    birdBus.gain.setTargetAtTime(1, t, 1.0);
    if (wasOff || birdState.nextAt <= 0) {
      birdState.nextAt = t + 4.5 + Math.random() * 5.0;
    }
  };

  function birdTick() {
    if (!ctx || !birdBus || !birdState.enabled || birdState.indoor || A.still || A.worldMuted) return;
    const t = ctx.currentTime;
    if (t < birdState.calmUntil || t < birdState.nextAt) return;
    birdState.nextAt = t + 11.0 + Math.random() * 13.5;

    const species = (Math.random() * 3) | 0;
    const count = species === 0 ? 2 : species === 1 ? 3 : 2 + ((Math.random() * 3) | 0);
    const baseFreq = species === 0 ? (1580 + Math.random() * 280)
      : species === 1 ? (2120 + Math.random() * 380)
      : (1820 + Math.random() * 340);
    const pan = (Math.random() < 0.5 ? -1 : 1) * (0.42 + Math.random() * 0.53);
    const dest = ctx.createStereoPanner
      ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = pan; sp.connect(birdBus); return sp; })()
      : birdBus;

    const scale = (0.72 + birdState.perimK * 0.38) * (0.75 + Math.random() * 0.4);
    let nt = t + 0.05;
    for (let i = 0; i < count; i++) {
      const dur = species === 0 ? (0.14 + Math.random() * 0.09)
        : species === 1 ? (0.075 + Math.random() * 0.05)
        : (0.11 + Math.random() * 0.08);
      const f0 = baseFreq * (i === 0 ? 1 : (0.9 + Math.random() * 0.24));
      const f1 = f0 * (species === 0 ? (i % 2 ? 0.84 : 1.12) : species === 1 ? 1.18 : 0.92);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = (f0 + f1) * 0.5; bp.Q.value = 3.2;

      const g = ctx.createGain();
      const peak = (0.011 + Math.random() * 0.007) * scale;
      env(g, nt, 0.014, peak, dur * 0.5, peak * 0.3, dur * 0.45, nt + 0.014 + dur * 0.55);

      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(f0, nt);
      o1.frequency.exponentialRampToValueAtTime(f1, nt + dur);

      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.setValueAtTime(f0 * 2.005, nt);
      o2.frequency.exponentialRampToValueAtTime(f1 * 2.005, nt + dur);
      const og2 = ctx.createGain(); og2.gain.value = 0.14;

      o1.connect(bp); o2.connect(og2); og2.connect(bp);
      bp.connect(g); g.connect(dest);

      // faint distant treeline echo
      const eg = ctx.createGain(); eg.gain.value = 0.24;
      const dl = ctx.createDelay ? ctx.createDelay(0.5) : null;
      if (dl) {
        dl.delayTime.value = 0.19 + Math.random() * 0.11;
        g.connect(dl); dl.connect(eg); eg.connect(dest);
      }

      o1.start(nt); o1.stop(nt + dur + 0.18);
      o2.start(nt); o2.stop(nt + dur + 0.18);
      nt += dur + (species === 1 ? 0.06 + Math.random() * 0.05 : 0.16 + Math.random() * 0.22);
    }
  }

  // startled wing-flaps & alarm chirps when a forest flock scatters overhead
  A.birdScatter = function (pos) {
    if (!ctx || A.still || A.worldMuted || !pos) return;
    const t = ctx.currentTime;
    const p = panner(pos, 18, 0.55);
    p.connect(worldBus);
    for (let i = 0; i < 5; i++) {
      const ft = t + i * (0.042 + Math.random() * 0.028);
      const n = noiseSrc(false, false);
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1550 + i * 160; hp.Q.value = 1.2;
      const g = ctx.createGain();
      env(g, ft, 0.004, 0.14 - i * 0.015, 0.065, 0.0001);
      n.connect(hp); hp.connect(g); g.connect(p);
      n.start(ft); n.stop(ft + 0.1);
    }
    for (let c = 0; c < 3; c++) {
      const ct = t + 0.02 + c * (0.08 + Math.random() * 0.06);
      const o = ctx.createOscillator(); o.type = 'sine';
      const f0 = 2100 + Math.random() * 700;
      o.frequency.setValueAtTime(f0, ct);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.32, ct + 0.045);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.92, ct + 0.09);
      const g = ctx.createGain();
      env(g, ct, 0.005, 0.06, 0.09, 0.0001);
      o.connect(g); g.connect(p);
      o.start(ct); o.stop(ct + 0.12);
    }
  };

  // subtle low mechanical hum when standing/moving near large noisy machinery (HVAC, transformers, water tanks)
  let envHum = null;
  A.setEnvHum = function (amt) {
    if (!ctx) return;
    const v = (A.worldMuted || A.still) ? 0 : Math.max(0, Math.min(1, amt || 0));
    if (!envHum) {
      if (v <= 0.01) return;
      const g = ctx.createGain(); g.gain.value = 0; g.connect(worldBus);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 60;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 120.4;
      const og1 = ctx.createGain(); og1.gain.value = 0.45;
      const og2 = ctx.createGain(); og2.gain.value = 0.25;
      const fan = noiseSrc(true, true);
      const ff = ctx.createBiquadFilter(); ff.type = 'bandpass'; ff.frequency.value = 190; ff.Q.value = 0.9;
      const fg = ctx.createGain(); fg.gain.value = 0.45;
      o1.connect(og1); og1.connect(lp);
      o2.connect(og2); og2.connect(lp);
      fan.connect(ff); ff.connect(fg); fg.connect(lp);
      lp.connect(g);
      o1.start(); o2.start(); fan.start();
      envHum = { g };
    }
    envHum.g.gain.setTargetAtTime(v * v * 0.028, ctx.currentTime, 0.18);
  };


  // ---------- THE MOTHS ----------
  let moth = null;
  // papery flutter + chitinous thorax/mandible proximity growl while your light rests on one
  A.setMothFlutter = function (amount) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!moth) {
      const n = noiseSrc(false, true);
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3500;
      const amp = ctx.createGain(); amp.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 26;
      const lg = ctx.createGain(); lg.gain.value = 0.5;
      lfo.connect(lg); lg.connect(amp.gain);
      const g = ctx.createGain(); g.gain.value = 0;
      n.connect(f); f.connect(amp); amp.connect(g); g.connect(sfxBus);
      // procedural insectoid buzzing mandible growl
      const go = ctx.createOscillator(); go.type = 'sawtooth'; go.frequency.value = 94;
      const glfo = ctx.createOscillator(); glfo.type = 'triangle'; glfo.frequency.value = 21;
      const glg = ctx.createGain(); glg.gain.value = 0.5;
      const gmod = ctx.createGain(); gmod.gain.value = 0.45;
      glfo.connect(glg); glg.connect(gmod.gain);
      const gbp = ctx.createBiquadFilter(); gbp.type = 'bandpass'; gbp.frequency.value = 460; gbp.Q.value = 2.6;
      const gg = ctx.createGain(); gg.gain.value = 0;
      go.connect(gmod); gmod.connect(gbp); gbp.connect(gg); gg.connect(sfxBus);
      n.start(); lfo.start(); go.start(); glfo.start();
      moth = { g, gg, lfo, glfo, go };
    }
    const t = ctx.currentTime, a = Math.max(0, Math.min(1, amount));
    moth.g.gain.setTargetAtTime(a * a * 0.35, t, 0.08);
    moth.lfo.frequency.setTargetAtTime(18 + a * 30, t, 0.1);
    moth.gg.gain.setTargetAtTime(a * a * 0.22, t, 0.08);
    moth.go.frequency.setTargetAtTime(92 + a * 38, t, 0.12);
    moth.glfo.frequency.setTargetAtTime(19 + a * 26, t, 0.1);
  };
  A.mothStep = function (pos) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 7);
    // rapid spidery tarsal exoskeleton clicks (triplet scuttle)
    for (let i = 0; i < 3; i++) {
      const st = t + i * (0.036 + Math.random() * 0.015);
      const n = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600 + Math.random() * 900; bp.Q.value = 4.2;
      const g = ctx.createGain(); env(g, st, 0.001, 0.16, 0.028, 0.0001);
      n.connect(bp); bp.connect(g); g.connect(dest); n.start(st); n.stop(st + 0.05);
    }
  };
  A.mothShriek = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 10, 0.8); p.connect(sfxBus);
    [1, 1.07, 1.49].forEach((mul, i) => {
      const o = ctx.createOscillator(); o.type = i === 2 ? 'square' : 'sawtooth';
      o.frequency.setValueAtTime(1300 * mul, t);
      o.frequency.linearRampToValueAtTime(2600 * mul, t + 0.25);
      o.frequency.exponentialRampToValueAtTime(500 * mul, t + 1.4);
      const g = ctx.createGain(); env(g, t, 0.01, 0.28, 1.4, 0.0001);
      o.connect(g); g.connect(p); o.start(t); o.stop(t + 1.5);
    });
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 4000; f.Q.value = 2;
    const g2 = ctx.createGain(); env(g2, t, 0.005, 0.6, 1.0, 0.0001);
    n.connect(f); f.connect(g2); g2.connect(p); n.start(t); n.stop(t + 1.2);
  };

  let tvoffScheduled = -99;
  // an old TV switching off. The recorded switch-off is scheduled with the death noise;
  // this synthesized one is only a fallback if that recording isn't available.
  A.tvOff = function () {
    if (!ctx) return;
    if (samples.tvoff && ctx.currentTime - tvoffScheduled < 6) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(9000, t); o.frequency.exponentialRampToValueAtTime(300, t + 0.45);
    const g = ctx.createGain(); env(g, t, 0.003, 0.08, 0.45, 0.0001);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.5);
    const th = ctx.createOscillator(); th.type = 'sine';
    th.frequency.setValueAtTime(90, t); th.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    const g2 = ctx.createGain(); env(g2, t, 0.002, 0.6, 0.25, 0.0001);
    th.connect(g2); g2.connect(sfxBus); th.start(t); th.stop(t + 0.3);
  };

  // ---------- police radio: key-up chirp and squelch tail around each transmission ----------
  A.radioIn = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(1250, t);
    const g = ctx.createGain(); env(g, t, 0.003, 0.06, 0.09, 0.0001);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.12);
    A.staticBurst(null, 0.18, 0.08);
  };
  A.radioOut = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
    const g = ctx.createGain(); env(g, t, 0.002, 0.14, 0.22, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 0.3);
  };

  // ---------- THE SNEAKY ONE: wet grinning throat growl + stealth steps behind you ----------
  A.sneakyBreath = function (pos) {
    if (!ctx) return { move() {}, setProgress() {}, stop() {} };
    const p = panner(pos, 1.8, 1.15);
    const n = noiseSrc(false, true);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 2.5;
    const amp = ctx.createGain(); amp.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 1.4;
    const lg = ctx.createGain(); lg.gain.value = 0.9;
    lfo.connect(lg); lg.connect(amp.gain);
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1.1, ctx.currentTime, 0.15);
    n.connect(f); f.connect(amp); amp.connect(g); g.connect(p);
    // sinister grinning low throat purr-growl layered beneath the breath
    const go = ctx.createOscillator(); go.type = 'sawtooth'; go.frequency.value = 58;
    const g2 = ctx.createOscillator(); g2.type = 'sawtooth'; g2.frequency.value = 87;
    const glfo = ctx.createOscillator(); glfo.type = 'sine'; glfo.frequency.value = 18;
    const glg = ctx.createGain(); glg.gain.value = 0.35;
    const gmod = ctx.createGain(); gmod.gain.value = 0.55;
    glfo.connect(glg); glg.connect(gmod.gain);
    const gbp = ctx.createBiquadFilter(); gbp.type = 'bandpass'; gbp.frequency.value = 390; gbp.Q.value = 2.4;
    const gg = ctx.createGain(); gg.gain.value = 0; gg.gain.setTargetAtTime(0.28, ctx.currentTime, 0.25);
    go.connect(gmod); g2.connect(gmod); gmod.connect(gbp); gbp.connect(gg); gg.connect(p);
    p.connect(worldBus);
    n.start(); lfo.start(); go.start(); g2.start(); glfo.start();
    return {
      move(pp) { setPannerPos(p, pp); },
      setProgress(k) {
        const kk = Math.max(0, Math.min(1, k || 0));
        const now = ctx.currentTime;
        gg.gain.setTargetAtTime(0.24 + kk * 0.52, now, 0.12);
        gbp.frequency.setTargetAtTime(360 + kk * 360, now, 0.15);
        go.frequency.setTargetAtTime(56 - kk * 8, now, 0.2);
      },
      stop() {
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(0, t, 0.05);
        gg.gain.setTargetAtTime(0, t, 0.05);
        try { n.stop(t + 0.4); lfo.stop(t + 0.4); go.stop(t + 0.4); g2.stop(t + 0.4); glfo.stop(t + 0.4); } catch (e) {}
      },
    };
  };
  A.sneakyStep = function (pos) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime, dest = panner(pos, 2.5, 1.2); dest.connect(worldBus);
    // soft wet barefoot tiptoe + floor-grit crunch right behind neck
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(160 + Math.random() * 25, t); o.frequency.exponentialRampToValueAtTime(62, t + 0.085);
    const og = ctx.createGain(); env(og, t, 0.004, 0.34, 0.09, 0.0001);
    o.connect(og); og.connect(dest); o.start(t); o.stop(t + 0.11);
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300 + Math.random() * 500; bp.Q.value = 2.2;
    const ng = ctx.createGain(); env(ng, t + 0.01, 0.003, 0.22, 0.06, 0.0001);
    n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t + 0.01); n.stop(t + 0.09);
  };

  // ---------- THE FAST ONE: fence smash, hound howl, rapid paws, locker slam, adrenaline ----------
  A.fenceSmash = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 70, 0.22); p.connect(worldBus);
    // distant-carry path so the breach is unmistakable from anywhere in town while preserving stereo direction
    const carry = ctx.createGain(); carry.gain.value = 0.58;
    const carryLP = ctx.createBiquadFilter(); carryLP.type = 'lowpass'; carryLP.frequency.value = 1750;
    carry.connect(carryLP); carryLP.connect(worldBus);

    // deep physical post-break thump
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t); sub.frequency.exponentialRampToValueAtTime(28, t + 0.55);
    const sg = ctx.createGain(); env(sg, t, 0.003, 1.25, 0.55, 0.0001);
    sub.connect(sg); sg.connect(p); sg.connect(carry); sub.start(t); sub.stop(t + 0.65);

    if (samples.fenceSmash) {
      const s = ctx.createBufferSource();
      s.buffer = samples.fenceSmash;
      s.playbackRate.value = 0.96 + Math.random() * 0.08;
      const g = ctx.createGain(); g.gain.value = 1.25;
      s.connect(g); g.connect(p); g.connect(carry);
      s.start(t);
      return;
    }

    const knock = ctx.createOscillator(); knock.type = 'triangle';
    knock.frequency.setValueAtTime(240, t); knock.frequency.exponentialRampToValueAtTime(52, t + 0.34);
    const kg = ctx.createGain(); env(kg, t, 0.002, 1.05, 0.34, 0.0001);
    knock.connect(kg); kg.connect(p); kg.connect(carry); knock.start(t); knock.stop(t + 0.42);

    // 2. cascading wood-plank snaps & splintering crackle
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.062;
      const n = noiseSrc(false, false);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 850 + i * 420; f.Q.value = 1.25;
      const gn = ctx.createGain(); env(gn, tt, 0.002, 1.15 - i * 0.14, 0.26, 0.0001);
      n.connect(f); f.connect(gn); gn.connect(p); gn.connect(carry); n.start(tt); n.stop(tt + 0.34);
    }

    // 3. top security-wire snap + splinter scatter tail
    const wire = ctx.createOscillator(); wire.type = 'sine';
    wire.frequency.setValueAtTime(760, t + 0.03); wire.frequency.exponentialRampToValueAtTime(460, t + 0.42);
    const wg = ctx.createGain(); env(wg, t + 0.03, 0.003, 0.28, 0.38, 0.0001);
    wire.connect(wg); wg.connect(p); wire.start(t + 0.03); wire.stop(t + 0.46);

    const tail = noiseSrc(true, false);
    const tf = ctx.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 540;
    const tg = ctx.createGain(); env(tg, t + 0.08, 0.04, 0.65, 0.85, 0.0001);
    tail.connect(tf); tf.connect(tg); tg.connect(p); tg.connect(carry); tail.start(t + 0.08); tail.stop(t + 0.98);
  };
  A.fastHowl = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 55, 0.28); p.connect(worldBus);
    const dist = distortion(4);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 780; f.Q.value = 1.5;
    dist.connect(f); f.connect(p);
    [1, 1.07].forEach((mul, i) => {
      const o = ctx.createOscillator(); o.type = i ? 'sawtooth' : 'square';
      o.frequency.setValueAtTime(220 * mul, t);
      o.frequency.linearRampToValueAtTime(580 * mul, t + 0.22);
      o.frequency.exponentialRampToValueAtTime(170 * mul, t + 1.15);
      const g = ctx.createGain(); env(g, t, 0.03, 0.58, 1.1, 0.0001);
      o.connect(g); g.connect(dist); o.start(t); o.stop(t + 1.25);
    });
  };
  let fastGrowl = null;
  A.setFastGrowl = function (amount, pos) {
    if (!ctx) return;
    const a = (A.worldMuted || A.still) ? 0 : Math.max(0, Math.min(1, amount || 0));
    if (!fastGrowl) {
      if (a <= 0.01) return;
      const p = panner(pos || { x: 0, y: 1, z: 0 }, 16, 0.78);
      p.connect(worldBus);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 62;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 124.5;
      const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 21;
      const lg = ctx.createGain(); lg.gain.value = 0.42;
      const mod = ctx.createGain(); mod.gain.value = 0.58;
      lfo.connect(lg); lg.connect(mod.gain);
      const rasp = noiseSrc(false, true);
      const rbp = ctx.createBiquadFilter(); rbp.type = 'bandpass'; rbp.frequency.value = 720; rbp.Q.value = 2.0;
      const rg = ctx.createGain(); rg.gain.value = 0.45;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 540; bp.Q.value = 1.8;
      const g = ctx.createGain(); g.gain.value = 0;
      o1.connect(mod); o2.connect(mod); rasp.connect(rbp); rbp.connect(rg); rg.connect(mod);
      mod.connect(bp); bp.connect(g); g.connect(p);
      o1.start(); o2.start(); lfo.start(); rasp.start();
      fastGrowl = { g, p, bp, lfo, o1, o2 };
    }
    const t = ctx.currentTime;
    if (pos) setPannerPos(fastGrowl.p, pos);
    fastGrowl.g.gain.setTargetAtTime(a * 0.42, t, 0.1);
    fastGrowl.bp.frequency.setTargetAtTime(420 + a * 520, t, 0.12);
    fastGrowl.lfo.frequency.setTargetAtTime(17 + a * 11, t, 0.12);
  };
  A.fastStep = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 12, 0.82); p.connect(worldBus);
    // weighted paw pad impact
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(145 + Math.random() * 25, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.08);
    const og = ctx.createGain(); env(og, t, 0.002, 0.58, 0.085, 0.0001);
    o.connect(og); og.connect(p); o.start(t); o.stop(t + 0.1);
    // gravel/claw scrape burst
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620 + Math.random() * 380; f.Q.value = 1.2;
    const g = ctx.createGain(); env(g, t, 0.002, 0.58, 0.065, 0.0001);
    n.connect(f); f.connect(g); g.connect(p); n.start(t); n.stop(t + 0.095);
    // sharp talon click
    const cl = noiseSrc(false, false);
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2350 + Math.random() * 500; hp.Q.value = 2.4;
    const cg = ctx.createGain(); env(cg, t, 0.001, 0.34, 0.032, 0.0001);
    cl.connect(hp); hp.connect(cg); cg.connect(p); cl.start(t); cl.stop(t + 0.05);
  };
  A.fastSlam = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 8, 0.8); p.connect(worldBus);
    // metallic locker slam + sub impact
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.45);
    const g = ctx.createGain(); env(g, t, 0.002, 1.3, 0.5, 0.0001);
    o.connect(g); g.connect(p); o.start(t); o.stop(t + 0.55);
    const cl = ctx.createOscillator(); cl.type = 'square';
    cl.frequency.setValueAtTime(340, t); cl.frequency.exponentialRampToValueAtTime(95, t + 0.25);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 2;
    const cg = ctx.createGain(); env(cg, t, 0.002, 0.7, 0.28, 0.0001);
    cl.connect(f); f.connect(cg); cg.connect(p); cl.start(t); cl.stop(t + 0.35);
    const n = noiseSrc(false, false);
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 1800;
    const ng = ctx.createGain(); env(ng, t, 0.002, 0.85, 0.22, 0.0001);
    n.connect(nf); nf.connect(ng); ng.connect(p); n.start(t); n.stop(t + 0.3);
  };
  A.adrenaline = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [0, 0.14].forEach((dt, i) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(85, t + dt); o.frequency.exponentialRampToValueAtTime(36, t + dt + 0.16);
      const g = ctx.createGain(); env(g, t + dt, 0.004, i ? 0.65 : 0.8, 0.18, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + dt); o.stop(t + dt + 0.22);
    });
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(1600, t + 0.5); f.Q.value = 1.5;
    const g = ctx.createGain(); env(g, t, 0.04, 0.35, 0.55, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 0.7);
  };

  // ---------- SIREN HEAD: smashing through a non-evidence building ----------
  A.buildingSmash = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 26, 0.45); p.connect(worldBus);
    // massive structural sub boom
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(115, t); sub.frequency.exponentialRampToValueAtTime(24, t + 0.85);
    const sg = ctx.createGain(); env(sg, t, 0.004, 1.5, 0.9, 0.0001);
    sub.connect(sg); sg.connect(p); sub.start(t); sub.stop(t + 0.95);
    // splintering timber & collapsing masonry bursts
    for (let i = 0; i < 6; i++) {
      const tt = t + i * 0.075;
      const n = noiseSrc(false, false);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 380 + i * 260; f.Q.value = 0.85;
      const g = ctx.createGain(); env(g, tt, 0.003, 1.15 - i * 0.14, 0.34, 0.0001);
      n.connect(f); f.connect(g); g.connect(p); n.start(tt); n.stop(tt + 0.42);
    }
    // settling rubble rumble tail
    const tail = noiseSrc(true, false);
    const lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 420;
    const tg = ctx.createGain(); env(tg, t + 0.1, 0.08, 0.85, 1.5, 0.0001);
    tail.connect(lf); lf.connect(tg); tg.connect(p); tail.start(t + 0.1); tail.stop(t + 1.65);
  };

  // ---------- THE EXPOSURE ----------
  let expo = null;
  // lens-whine, detuned hum, and analog tape-warped proximity growl in viewfinder
  A.setExposure = function (amount) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!expo) {
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 3200;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 55;
      const o3 = ctx.createOscillator(); o3.type = 'sawtooth'; o3.frequency.value = 57.3;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
      const g1 = ctx.createGain(); g1.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0;
      // spectral warped vocal-tape growl
      const go1 = ctx.createOscillator(); go1.type = 'sawtooth'; go1.frequency.value = 68;
      const go2 = ctx.createOscillator(); go2.type = 'square'; go2.frequency.value = 101;
      const glfo = ctx.createOscillator(); glfo.type = 'sine'; glfo.frequency.value = 9.5;
      const glg = ctx.createGain(); glg.gain.value = 0.42;
      const gmod = ctx.createGain(); gmod.gain.value = 0.55;
      glfo.connect(glg); glg.connect(gmod.gain);
      const gbp = ctx.createBiquadFilter(); gbp.type = 'bandpass'; gbp.frequency.value = 360; gbp.Q.value = 2.6;
      const g3 = ctx.createGain(); g3.gain.value = 0;
      o1.connect(g1); g1.connect(sfxBus);
      o2.connect(f); o3.connect(f); f.connect(g2); g2.connect(sfxBus);
      go1.connect(gmod); go2.connect(gmod); gmod.connect(gbp); gbp.connect(g3); g3.connect(sfxBus);
      o1.start(); o2.start(); o3.start(); go1.start(); go2.start(); glfo.start();
      expo = { g1, g2, g3, o1, gbp, glfo };
    }
    const t = ctx.currentTime, a = Math.max(0, Math.min(1, amount));
    expo.g1.gain.setTargetAtTime(a * a * 0.025, t, 0.15);
    expo.g2.gain.setTargetAtTime(a * 0.22, t, 0.2);
    expo.g3.gain.setTargetAtTime(a * a * 0.2, t, 0.12);
    expo.o1.frequency.setTargetAtTime(3200 + a * 1800, t, 0.3);
    expo.gbp.frequency.setTargetAtTime(280 + a * 340, t, 0.18);
    expo.glfo.frequency.setTargetAtTime(8 + a * 9, t, 0.18);
  };
  A.exposureStep = function (amount) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime, a = Math.max(0.15, Math.min(1, amount || 0.4));
    const dest = ctx.createStereoPanner
      ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = (Math.random() - 0.5) * 0.65; sp.connect(sfxBus); return sp; })()
      : sfxBus;
    // damped heavy apparition footfall + static-tape crunch
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
    const og = ctx.createGain(); env(og, t, 0.004, 0.28 * a, 0.12, 0.0001);
    o.connect(og); og.connect(dest); o.start(t); o.stop(t + 0.15);
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1750 + Math.random() * 500; bp.Q.value = 1.9;
    const ng = ctx.createGain(); env(ng, t, 0.003, 0.2 * a, 0.09, 0.0001);
    n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t); n.stop(t + 0.12);
  };
  A.exposureLunge = function () {
    if (!ctx) return;
    A.staticBurst(null, 1.0, 0.9);
    A.shutter();
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.8);
    const g = ctx.createGain(); env(g, t, 0.003, 0.5, 0.8, 0.0001);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.9);
  };

  // ---------- echolocation ping (Siren Head) ----------
  A.echoPing = function (voice) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = voice ? voice.out : worldBus;
    [0, 0.45, 0.9].forEach((dt, i) => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(2600 - i * 300, t + dt);
      o.frequency.exponentialRampToValueAtTime(420, t + dt + 0.35);
      const g = ctx.createGain(); env(g, t + dt, 0.005, 0.5, 0.4, 0.0001);
      o.connect(g); g.connect(dest); o.start(t + dt); o.stop(t + dt + 0.5);
    });
    // a long reverberant tail that seems to wash over you
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 12;
    const g2 = ctx.createGain(); env(g2, t + 1.2, 0.3, 0.25, 2.2, 0.0001);
    n.connect(f); f.connect(g2); g2.connect(worldBus); n.start(t + 1.2); n.stop(t + 4);
  };

  // thrown rock hitting the ground
  A.rockClack = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = panner(pos, 6, 1); p.connect(worldBus);
    [0, 0.12, 0.2].forEach((dt, i) => {
      const n = noiseSrc(false, false);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800 - i * 300; f.Q.value = 4;
      const g = ctx.createGain(); env(g, t + dt, 0.001, 0.9 / (i + 1), 0.08, 0.0001);
      n.connect(f); f.connect(g); g.connect(p); n.start(t + dt); n.stop(t + dt + 0.12);
    });
  };

  // ---------- THE TENANT (hiding spot lurker) ----------
  let tenant = null;
  A.setTenant = function (amount) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!tenant) {
      // whispering: band-passed noise with jittery amplitude
      const n = noiseSrc(false, true);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 3;
      const amp = ctx.createGain(); amp.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 7;
      const lg = ctx.createGain(); lg.gain.value = 0.5;
      lfo.connect(lg); lg.connect(amp.gain);
      const g = ctx.createGain(); g.gain.value = 0;
      n.connect(f); f.connect(amp); amp.connect(g); g.connect(sfxBus);
      // low breathing drone
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 44;
      const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 160;
      const og = ctx.createGain(); og.gain.value = 0;
      o.connect(of); of.connect(og); og.connect(sfxBus);
      // claustrophobic wet snarling throat growl
      const go1 = ctx.createOscillator(); go1.type = 'sawtooth'; go1.frequency.value = 56;
      const go2 = ctx.createOscillator(); go2.type = 'sawtooth'; go2.frequency.value = 83;
      const glfo = ctx.createOscillator(); glfo.type = 'triangle'; glfo.frequency.value = 15;
      const glg = ctx.createGain(); glg.gain.value = 0.42;
      const gmod = ctx.createGain(); gmod.gain.value = 0.58;
      glfo.connect(glg); glg.connect(gmod.gain);
      const gbp = ctx.createBiquadFilter(); gbp.type = 'bandpass'; gbp.frequency.value = 340; gbp.Q.value = 2.5;
      const gg = ctx.createGain(); gg.gain.value = 0;
      go1.connect(gmod); go2.connect(gmod); gmod.connect(gbp); gbp.connect(gg); gg.connect(sfxBus);
      n.start(); lfo.start(); o.start(); go1.start(); go2.start(); glfo.start();
      tenant = { g, og, gg, f, lfo, gbp, glfo };
    }
    const t = ctx.currentTime;
    const a = Math.max(0, amount);
    if (!isFinite(a)) return;
    tenant.g.gain.setTargetAtTime(a * a * 0.5, t, 0.2);
    tenant.og.gain.setTargetAtTime(a * a * 0.35, t, 0.3);
    tenant.gg.gain.setTargetAtTime(a * a * 0.34, t, 0.18);
    tenant.lfo.frequency.setTargetAtTime(5 + a * 9 + Math.random() * 3, t, 0.1);
    tenant.f.frequency.setTargetAtTime(1600 + Math.random() * 1600, t, 0.08);
    tenant.gbp.frequency.setTargetAtTime(300 + a * 260, t, 0.18);
    tenant.glfo.frequency.setTargetAtTime(13 + a * 10, t, 0.15);
  };
  let tenantStepSide = 1;
  A.tenantStep = function (hideType) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime;
    tenantStepSide = -tenantStepSide;
    const dest = ctx.createStereoPanner
      ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = tenantStepSide * (0.45 + Math.random() * 0.35); sp.connect(sfxBus); return sp; })()
      : sfxBus;
    // prowling boot/claw step circling outside locker/dumpster + subtle metal scrape
    const thud = ctx.createOscillator(); thud.type = 'sine';
    thud.frequency.setValueAtTime(135, t); thud.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    const tg = ctx.createGain(); env(tg, t, 0.003, 0.32, 0.12, 0.0001);
    thud.connect(tg); tg.connect(dest); thud.start(t); thud.stop(t + 0.15);
    const metal = ctx.createOscillator(); metal.type = 'triangle';
    metal.frequency.setValueAtTime(hideType === 'dumpster' ? 175 : 420, t);
    metal.frequency.exponentialRampToValueAtTime(hideType === 'dumpster' ? 95 : 260, t + 0.14);
    const mg = ctx.createGain(); env(mg, t, 0.002, 0.14, 0.15, 0.0001);
    metal.connect(mg); mg.connect(dest); metal.start(t); metal.stop(t + 0.18);
    const sc = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1850; bp.Q.value = 2.0;
    const sg = ctx.createGain(); env(sg, t, 0.004, 0.16, 0.09, 0.0001);
    sc.connect(bp); bp.connect(sg); sg.connect(dest); sc.start(t); sc.stop(t + 0.12);
  };
  A.tenantScream = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    A.boom(0.8);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.9);
    const d = distortion(5);
    const g = ctx.createGain(); env(g, t, 0.005, 0.7, 0.9, 0.0001);
    o.connect(d); d.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 1);
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = 1;
    const g2 = ctx.createGain(); env(g2, t, 0.005, 0.6, 0.6, 0.0001);
    n.connect(f); f.connect(g2); g2.connect(sfxBus); n.start(t); n.stop(t + 0.7);
  };
  A.knock = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    [0, 0.18, 0.32].forEach(dt => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(180, t + dt); o.frequency.exponentialRampToValueAtTime(70, t + dt + 0.08);
      const g = ctx.createGain(); env(g, t + dt, 0.002, 0.5, 0.1, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(t + dt); o.stop(t + dt + 0.15);
    });
  };

  // ---------- THE SILENT ONE ----------
  let silent = null;
  A.setSilentOne = function (amount) {
    if (A.worldMuted) return;
    if (!ctx) return;
    if (!silent) {
      // tinnitus ring + a sub-bass pressure + chesty abyssal void growl
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 7400;
      const og = ctx.createGain(); og.gain.value = 0;
      const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 31;
      const sg = ctx.createGain(); sg.gain.value = 0;
      const go1 = ctx.createOscillator(); go1.type = 'sawtooth'; go1.frequency.value = 41;
      const go2 = ctx.createOscillator(); go2.type = 'sawtooth'; go2.frequency.value = 42.7;
      const glp = ctx.createBiquadFilter(); glp.type = 'lowpass'; glp.frequency.value = 175; glp.Q.value = 3.2;
      const glfo = ctx.createOscillator(); glfo.type = 'sine'; glfo.frequency.value = 3.8;
      const glg = ctx.createGain(); glg.gain.value = 0.35;
      const gmod = ctx.createGain(); gmod.gain.value = 0.65;
      glfo.connect(glg); glg.connect(gmod.gain);
      const gg = ctx.createGain(); gg.gain.value = 0;
      o.connect(og); og.connect(sfxBus); sub.connect(sg); sg.connect(sfxBus);
      go1.connect(glp); go2.connect(glp); glp.connect(gmod); gmod.connect(gg); gg.connect(sfxBus);
      o.start(); sub.start(); go1.start(); go2.start(); glfo.start();
      silent = { og, sg, gg, o, glp };
    }
    const t = ctx.currentTime, a = Math.max(0, Math.min(1, amount));
    silent.og.gain.setTargetAtTime(a * a * 0.05, t, 0.4);
    silent.sg.gain.setTargetAtTime(a * 0.5, t, 0.4);
    silent.gg.gain.setTargetAtTime(a * a * 0.28, t, 0.3);
    silent.o.frequency.setTargetAtTime(7400 + a * 1200, t, 0.5);
    silent.glp.frequency.setTargetAtTime(140 + a * 160, t, 0.35);
  };
  A.silentStep = function (side) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime;
    const dest = ctx.createStereoPanner
      ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = Math.max(-0.9, Math.min(0.9, side || 0)); sp.connect(sfxBus); return sp; })()
      : sfxBus;
    // hollow bare-sole footstep + dry ash grit behind the neck
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(108, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const og = ctx.createGain(); env(og, t, 0.005, 0.3, 0.13, 0.0001);
    o.connect(og); og.connect(dest); o.start(t); o.stop(t + 0.16);
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1950; bp.Q.value = 2.0;
    const ng = ctx.createGain(); env(ng, t + 0.01, 0.005, 0.18, 0.08, 0.0001);
    n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t + 0.01); n.stop(t + 0.12);
  };
  A.silentHit = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
    const g = ctx.createGain(); env(g, t, 0.002, 0.45, 0.25, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 0.3);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    const g2 = ctx.createGain(); env(g2, t, 0.003, 0.8, 0.3, 0.0001);
    o.connect(g2); g2.connect(sfxBus); o.start(t); o.stop(t + 0.35);
  };
  A.hurt = function (heavy) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const hurts = (heavy ? [samples.hurt4, samples.hurt1, samples.hurt2, samples.hurt3] : [samples.hurt1, samples.hurt2, samples.hurt3, samples.hurt4]).filter(Boolean);
    if (hurts.length) {
      const s = ctx.createBufferSource();
      s.buffer = hurts[(Math.random() * hurts.length) | 0];
      s.playbackRate.value = 0.95 + Math.random() * 0.10;
      const g = ctx.createGain(); g.gain.value = 0.72;
      s.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
      s.start(t);
      return;
    }
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(500, t + 0.3); f.Q.value = 4;
    const g = ctx.createGain(); env(g, t, 0.01, 0.35, 0.3, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); if (sfxReverbTap) g.connect(sfxReverbTap);
    n.start(t); n.stop(t + 0.4);
  };

  // ---------- SIREN HEAD sounds ----------
  // A persistent positional voice for the monster
  A.createMonsterVoice = function () {
    if (!ctx) return null;
    const p = panner({ x: 0, y: 14, z: 0 }, 14, 0.9);
    const out = ctx.createGain(); out.gain.value = 1;
    out.connect(p); p.connect(worldBus);
    return { panner: p, out };
  };

  // siren wail: kind = 'call' | 'blare' | 'short' | 'die'
  A.siren = function (voice, kind, loud) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = voice ? voice.out : sfxBus;
    const dur = kind === 'blare' ? 3.2 : kind === 'short' ? 1.2 : kind === 'die' ? 6 : 4.5;
    const vol = (loud || 1) * (kind === 'blare' ? 0.55 : 0.42);
    const g = ctx.createGain();
    const dist = distortion(3);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
    g.connect(dist); dist.connect(f); f.connect(hp);
    const outG = ctx.createGain();
    hp.connect(outG); outG.connect(dest);
    env(outG, t, kind === 'blare' ? 0.05 : 0.6, vol, dur * 0.8, vol * 0.7, 0.6, t + dur - 0.6);
    // two horns slightly detuned — the classic "two sirens" sound
    [1, 1.04].forEach((mul, i) => {
      const o = ctx.createOscillator(); o.type = i ? 'square' : 'sawtooth';
      const fq = o.frequency;
      const base = 260 * mul;
      fq.setValueAtTime(base, t);
      if (kind === 'blare') {
        for (let k = 0; k < 6; k++) {
          fq.linearRampToValueAtTime(base * 2.6, t + k * 0.55 + 0.25);
          fq.linearRampToValueAtTime(base * 1.6, t + k * 0.55 + 0.55);
        }
      } else if (kind === 'die') {
        fq.linearRampToValueAtTime(base * 2.4, t + 1.5);
        fq.exponentialRampToValueAtTime(base * 0.35, t + dur);
      } else {
        fq.linearRampToValueAtTime(base * 2.4, t + dur * 0.45);
        fq.linearRampToValueAtTime(base * 1.2, t + dur);
      }
      const og = ctx.createGain(); og.gain.value = 0.5;
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + dur + 0.1);
    });
    // a little feedback-y radio squeal on top
    const sq = ctx.createOscillator(); sq.type = 'sine';
    sq.frequency.setValueAtTime(2600, t); sq.frequency.linearRampToValueAtTime(3100, t + dur);
    const sg = ctx.createGain(); env(sg, t, 0.3, 0.03 * (loud || 1), dur, 0.0001);
    sq.connect(sg); sg.connect(dest); sq.start(t); sq.stop(t + dur);
  };

  // radio static burst (siren head "tuning" between voices)
  A.staticBurst = function (voice, dur, vol) {
    if (!ctx) return;
    const t = ctx.currentTime; dur = dur || 1.2;
    const n = noiseSrc(false, true);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    // crackly envelope
    for (let k = 0; k < dur * 14; k++) {
      g.gain.setValueAtTime((vol || 0.25) * (0.3 + Math.random() * 0.7), t + k / 14);
    }
    g.gain.setValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(g); g.connect(voice ? voice.out : sfxBus);
    n.start(t); n.stop(t + dur + 0.05);
  };

  // garbled "radio voice" made of filtered noise — layered under TTS
  A.radioGarble = function (voice, dur, vol) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 95;
    const n = noiseSrc(false, true);
    const ng = ctx.createGain(); ng.gain.value = 0.3;
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 2; f2.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    let tt = t;
    while (tt < t + dur) {
      const syl = 0.08 + Math.random() * 0.16;
      f1.frequency.setValueAtTime(300 + Math.random() * 900, tt);
      o.frequency.setValueAtTime(70 + Math.random() * 50, tt);
      g.gain.linearRampToValueAtTime((vol || 0.4) * (Math.random() < 0.15 ? 0.02 : 1), tt + 0.02);
      g.gain.linearRampToValueAtTime(0.02, tt + syl);
      tt += syl + 0.02;
    }
    g.gain.linearRampToValueAtTime(0.0001, tt + 0.05);
    o.connect(f1); n.connect(ng); ng.connect(f1); f1.connect(f2); f2.connect(g);
    g.connect(voice ? voice.out : voiceBus);
    o.start(t); n.start(t); o.stop(tt + 0.1); n.stop(tt + 0.1);
  };

  // massive footstep, positional (seismic impact + debris crunch + wire rattle)
  A.giantStep = function (pos, vol) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const v = vol || 1;
    const p = panner(pos, 22, 0.68);
    p.connect(worldBus);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(66, t); o.frequency.exponentialRampToValueAtTime(22, t + 0.62);
    const g = ctx.createGain(); env(g, t, 0.005, 1.25 * v, 0.72, 0.0001);
    o.connect(g); g.connect(p); o.start(t); o.stop(t + 0.82);
    const n = noiseSrc(true, false);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g2 = ctx.createGain(); env(g2, t, 0.01, 1.0 * v, 0.52, 0.0001);
    n.connect(f); f.connect(g2); g2.connect(p); n.start(t); n.stop(t + 0.72);
    // dry timber/gravel crush + subtle skeletal rib wire rattle
    const cr = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 1.6;
    const cg = ctx.createGain(); env(cg, t + 0.015, 0.004, 0.36 * v, 0.22, 0.0001);
    cr.connect(bp); bp.connect(cg); cg.connect(p); cr.start(t + 0.015); cr.stop(t + 0.28);
    const wr = ctx.createOscillator(); wr.type = 'triangle';
    wr.frequency.setValueAtTime(290, t); wr.frequency.exponentialRampToValueAtTime(140, t + 0.22);
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 2100; wf.Q.value = 4.5;
    const wg = ctx.createGain(); env(wg, t, 0.006, 0.14 * v, 0.2, 0.0001);
    wr.connect(wf); wf.connect(wg); wg.connect(p); wr.start(t); wr.stop(t + 0.26);
  };

  // spatialized low horn-throat metallic growl when Siren Head prowls nearby
  let sirenGrowl = null;
  A.setSirenGrowl = function (amount, pos) {
    if (!ctx) return;
    const a = (A.worldMuted || A.still) ? 0 : Math.max(0, Math.min(1, amount || 0));
    if (!sirenGrowl) {
      if (a <= 0.01) return;
      const p = panner(pos || { x: 0, y: 12, z: 0 }, 20, 0.68);
      p.connect(worldBus);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 44;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 65.5;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 6.5;
      const lg = ctx.createGain(); lg.gain.value = 0.38;
      const mod = ctx.createGain(); mod.gain.value = 0.62;
      lfo.connect(lg); lg.connect(mod.gain);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 340; bp.Q.value = 2.8;
      const g = ctx.createGain(); g.gain.value = 0;
      o1.connect(mod); o2.connect(mod); mod.connect(bp); bp.connect(g); g.connect(p);
      o1.start(); o2.start(); lfo.start();
      sirenGrowl = { g, p, bp, lfo };
    }
    const t = ctx.currentTime;
    if (pos) setPannerPos(sirenGrowl.p, pos);
    sirenGrowl.g.gain.setTargetAtTime(a * a * 0.34, t, 0.18);
    sirenGrowl.bp.frequency.setTargetAtTime(280 + a * 340, t, 0.2);
    sirenGrowl.lfo.frequency.setTargetAtTime(5.5 + a * 6.5, t, 0.2);
  };

  // creak/groan of the creature's body
  A.creak = function (voice) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(60 + Math.random() * 30, t);
    o.frequency.linearRampToValueAtTime(40 + Math.random() * 40, t + 1.4);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 9;
    const g = ctx.createGain(); env(g, t, 0.2, 0.25, 1.2, 0.0001);
    o.connect(f); f.connect(g); g.connect(voice ? voice.out : sfxBus); o.start(t); o.stop(t + 1.6);
  };

  // death scream — huge, unspatialized
  A.deathScream = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    A.siren(null, 'blare', 2.2);
    A.staticBurst(null, 2.5, 0.8);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(800, t); o.frequency.exponentialRampToValueAtTime(90, t + 2.5);
    const d = distortion(6);
    const g = ctx.createGain(); env(g, t, 0.01, 0.6, 2.4, 0.0001);
    o.connect(d); d.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 2.6);
  };

  // ---------- vehicles (cutscenes) ----------
  A.engine = function () {
    if (!ctx) return null;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 38;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 76.5;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = ctx.createGain(); g.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.3;
    const road = noiseSrc(true, true);
    const rg = ctx.createGain(); rg.gain.value = 0.25;
    o.connect(f); o2.connect(g2); g2.connect(f); road.connect(rg); rg.connect(f); f.connect(g); g.connect(sfxBus);
    o.start(); o2.start(); road.start();
    return {
      set(vol, rpm) {
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(vol, t, 0.3);
        o.frequency.setTargetAtTime(30 + rpm * 30, t, 0.3);
        o2.frequency.setTargetAtTime(60 + rpm * 61, t, 0.3);
      },
      stop() { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.3); o.stop(t + 2); o2.stop(t + 2); road.stop(t + 2); },
    };
  };

  A.policeSirens = function (pos) {
    if (!ctx) return null;
    const p = panner(pos, 25, 0.6);
    const g = ctx.createGain(); g.gain.value = 0;
    p.connect(g); g.connect(sfxBus);
    const oscs = [];
    [0, 0.37].forEach((ph, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 900;
      const lfo = ctx.createOscillator(); lfo.type = i ? 'square' : 'sine'; lfo.frequency.value = i ? 1.6 : 0.35;
      const lg = ctx.createGain(); lg.gain.value = i ? 180 : 420;
      lfo.connect(lg); lg.connect(o.frequency);
      const og = ctx.createGain(); og.gain.value = 0.18;
      o.connect(og); og.connect(p); o.start(); lfo.start();
      oscs.push(o, lfo);
    });
    return {
      panner: p,
      set(vol) { g.gain.setTargetAtTime(vol, ctx.currentTime, 0.5); },
      move(pp) { setPannerPos(p, pp); },
      stop() { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.5); oscs.forEach(o => o.stop(t + 3)); },
    };
  };

  A.helicopter = function (pos) {
    if (!ctx) return null;
    const p = panner(pos, 25, 0.7);
    const n = noiseSrc(true, true);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0;
    const chop = ctx.createGain(); chop.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 11;
    const lg = ctx.createGain(); lg.gain.value = 0.5;
    lfo.connect(lg); lg.connect(chop.gain);
    n.connect(f); f.connect(chop); chop.connect(g); g.connect(p); p.connect(sfxBus);
    n.start(); lfo.start();
    return {
      set(vol) { g.gain.setTargetAtTime(vol, ctx.currentTime, 0.5); },
      move(pp) { setPannerPos(p, pp); },
      stop() { const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.5); n.stop(t + 3); lfo.stop(t + 3); },
    };
  };

  A.boom = function (vol) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noiseSrc(true, false);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(800, t); f.frequency.exponentialRampToValueAtTime(60, t + 2);
    const g = ctx.createGain(); env(g, t, 0.01, vol || 1, 2.5, 0.0001);
    n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 3);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(20, t + 1.5);
    const g2 = ctx.createGain(); env(g2, t, 0.01, (vol || 1) * 0.9, 1.6, 0.0001);
    o.connect(g2); g2.connect(sfxBus); o.start(t); o.stop(t + 2);
  };

  A.chains = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let k = 0; k < 14; k++) {
      const tt = t + k * 0.07 + Math.random() * 0.04;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1800 + Math.random() * 2400;
      const g = ctx.createGain(); env(g, tt, 0.001, 0.07, 0.08, 0.0001);
      o.connect(g); g.connect(sfxBus); o.start(tt); o.stop(tt + 0.1);
    }
  };

  // ============================================================
  //  MUSIC — a tiny step sequencer with several tracks
  // ============================================================
  let current = null; // {name, gain, step, nextTime, nodes:[]}
  const STEP_AHEAD = 0.12;
  A.intensity = 0; // 0..1, gameplay danger level (drives explore layer)

  function inst(name) {
    // instruments return nothing; they schedule into dest
    return name;
  }
  function piano(dest, m, t, dur, vel) {
    const f = mtof(m);
    const g = ctx.createGain(); env(g, t, 0.005, vel, dur, 0.0001);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    [[f, 'triangle', 1], [f * 2.003, 'sine', 0.35], [f * 0.5, 'sine', 0.3]].forEach(([fr, ty, a]) => {
      const o = ctx.createOscillator(); o.type = ty; o.frequency.value = fr;
      const og = ctx.createGain(); og.gain.value = a;
      o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.1);
    });
    lp.connect(g); g.connect(dest);
  }
  function pad(dest, notes, t, dur, vol, bright) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bright || 700;
    notes.forEach(m => {
      [-6, 6].forEach(det => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
        o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
      });
    });
    lp.connect(g); g.connect(dest);
  }
  function drum(dest, t, f0, f1, vol, dur) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); env(g, t, 0.003, vol, dur, 0.0001);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  function hat(dest, t, vol) {
    const n = noiseSrc(false, false);
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); env(g, t, 0.001, vol, 0.04, 0.0001);
    n.connect(f); f.connect(g); g.connect(dest); n.start(t); n.stop(t + 0.06);
  }
  function bass(dest, m, t, dur, vol) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(150, t + dur);
    const g = ctx.createGain(); env(g, t, 0.005, vol, dur, 0.0001);
    o.connect(lp); lp.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  function stringSlide(dest, m0, m1, t, dur, vol) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    [-8, 8].forEach(det => {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(mtof(m0), t); o.frequency.exponentialRampToValueAtTime(mtof(m1), t + dur);
      o.detune.value = det;
      const vib = ctx.createOscillator(); vib.frequency.value = 5.5;
      const vg = ctx.createGain(); vg.gain.value = 9;
      vib.connect(vg); vg.connect(o.detune);
      o.connect(lp); o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    });
    lp.connect(g); g.connect(dest);
  }
  function droneStart(dest, notes, vol, cutoff) {
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.setTargetAtTime(vol, ctx.currentTime, 2);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff || 300;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
    const lg = ctx.createGain(); lg.gain.value = (cutoff || 300) * 0.5;
    lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const nodes = [lfo];
    notes.forEach(m => {
      [-4, 4].forEach(det => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
        o.connect(lp); o.start(); nodes.push(o);
      });
    });
    lp.connect(g); g.connect(dest);
    return { g, nodes, lp };
  }

  const TRACKS = {
    title: {
      stepDur: 60 / 66 / 2, // eighth notes at 66 bpm
      start(tr) {
        tr.drone = droneStart(tr.gain, [33, 40], 0.08, 260);
      },
      step(tr, s, t) {
        const chords = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]]; // Am F Dm E
        const bar = Math.floor(s / 8) % 4, k = s % 8;
        const ch = chords[bar];
        const arp = [0, 1, 2, 1, 0, 2, 1, 2];
        if (k === 0) pad(tr.gain, ch.map(m => m - 12), t, tr.def.stepDur * 8, 0.05, 600);
        if (k === 0) piano(tr.gain, ch[0] - 24, t, 3.5, 0.18);
        piano(tr.gain, ch[arp[k]] + (k > 4 ? 12 : 0), t, 1.8, 0.09 + (k === 0 ? 0.04 : 0));
        if (s % 64 === 40) A.siren(null, 'call', 0.25);
      },
    },
    explore: {
      stepDur: 60 / 50 / 2,
      start(tr) {
        tr.drone = droneStart(tr.gain, [26, 33], 0.07, 200);
        tr.drone2 = droneStart(tr.gain, [38, 39], 0, 500);
      },
      step(tr, s, t) {
        const I = A.intensity;
        if (tr.drone2) tr.drone2.g.gain.setTargetAtTime(I * 0.05, t, 1);
        const scale = [50, 51, 53, 55, 57, 58, 62]; // D phrygian-ish
        if (Math.random() < 0.18) piano(tr.gain, scale[(Math.random() * scale.length) | 0] - (Math.random() < 0.5 ? 12 : 0), t, 3, 0.07);
        if (s % 16 === 0 && Math.random() < 0.5) pad(tr.gain, [38, 41, 44], t, tr.def.stepDur * 16, 0.035, 400);
        if (I > 0.3 && s % 2 === 0) drum(tr.gain, t, 60, 35, 0.25 * I, 0.3);
        if (I > 0.55 && s % 4 === 2) stringSlide(tr.gain, 74, 75, t, tr.def.stepDur * 4, 0.025 * I);
      },
    },
    chase: {
      stepDur: 60 / 150 / 4,
      start(tr) {
        tr.drone = droneStart(tr.gain, [26, 27], 0.06, 600);
      },
      step(tr, s, t) {
        const k = s % 16, bar = Math.floor(s / 16) % 4;
        const root = [38, 38, 39, 36][bar];
        bass(tr.gain, root - 12 + ((k % 4 === 3) ? 1 : 0), t, 0.11, 0.22);
        if (k % 4 === 0) drum(tr.gain, t, 120, 40, 0.6, 0.25);
        if (k === 6 || k === 14) drum(tr.gain, t, 200, 90, 0.35, 0.18);
        if (k % 2 === 1) hat(tr.gain, t, 0.05);
        if (k === 0) stringSlide(tr.gain, root + 36, root + 37, t, tr.def.stepDur * 16, 0.05);
        if (k === 0 && bar === 3) stringSlide(tr.gain, 86, 74, t, tr.def.stepDur * 16, 0.05);
      },
    },
    ending: {
      stepDur: 60 / 72 / 2,
      start(tr) { tr.drone = droneStart(tr.gain, [36, 43], 0.04, 400); },
      step(tr, s, t) {
        const chords = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]; // C G Am F
        const bar = Math.floor(s / 8) % 4, k = s % 8;
        const ch = chords[bar];
        if (k === 0) pad(tr.gain, ch.map(m => m - 12), t, tr.def.stepDur * 8, 0.05, 1200);
        if (k === 0) piano(tr.gain, ch[0] - 24, t, 3.5, 0.2);
        const arp = [0, 1, 2, 1, 2, 1, 0, 1];
        piano(tr.gain, ch[arp[k]] + 12, t, 1.8, 0.08);
      },
    },
    happy: { // Bright triumphant sunrise music for True Ending — Signal Stabilized
      stepDur: 60 / 104 / 2, // upbeat eighth notes at 104 bpm
      start() {},
      step(tr, s, t) {
        // 8-bar joyful progression: F -> G -> Em -> Am -> Dm -> G -> C -> C (warm major lift!)
        const chords = [
          [65, 69, 72], // Fmaj
          [67, 71, 74], // Gmaj
          [64, 67, 71], // Em
          [69, 72, 76], // Am
          [62, 65, 69], // Dm
          [67, 71, 74], // Gmaj
          [60, 64, 67], // Cmaj
          [60, 64, 67, 72], // Cmaj add octave
        ];
        const melody = [
          [77, null, 76, 72, 74, null, 72, null],
          [74, null, 76, 79, 74, null, 71, null],
          [76, null, 74, 72, 71, null, 74, null],
          [76, null, 79, 81, 79, null, 76, null],
          [77, null, 74, 72, 74, null, 77, null],
          [79, null, 77, 74, 76, null, 79, null],
          [84, null, 79, 76, 79, null, 81, null],
          [84, null, null, 79, 76, null, 72, null],
        ];
        const bar = Math.floor(s / 8) % 8, k = s % 8;
        const ch = chords[bar];
        const mel = melody[bar][k];
        // Bright soaring string/synth pad
        if (k === 0) pad(tr.gain, ch.map(m => m - 12), t, tr.def.stepDur * 8.4, 0.055, 2600);
        // Warm uplifting root bass pulse
        if (k === 0 || k === 4) {
          piano(tr.gain, ch[0] - 24, t, 1.4, k === 0 ? 0.22 : 0.14);
        }
        // Sparkling piano arpeggio
        const arp = [0, 1, 2, 1, 2, 0, 1, 2];
        const an = ch[arp[k] % ch.length];
        piano(tr.gain, an, t, 0.95, k % 2 === 0 ? 0.095 : 0.065);
        // Joyful bell/chime melody on top
        if (mel !== null) {
          piano(tr.gain, mel, t, 1.5, 0.14);
          const bo = ctx.createOscillator();
          bo.type = 'sine';
          bo.frequency.value = mtof(mel + 12);
          const bg = ctx.createGain();
          env(bg, t, 0.006, 0.032, 0.85, 0.0001);
          bo.connect(bg); bg.connect(tr.gain);
          bo.start(t); bo.stop(t + 0.9);
        }
        // Gentle cheerful rhythm
        if (k === 0 || k === 4) drum(tr.gain, t, 115, 48, 0.18, 0.18);
        if (k % 2 === 1) hat(tr.gain, t, 0.024);
      },
    },
    tension: { // used in the opening drive
      stepDur: 60 / 60 / 2,
      start(tr) { tr.drone = droneStart(tr.gain, [28, 35], 0.07, 240); },
      step(tr, s, t) {
        if (s % 8 === 0) piano(tr.gain, [40, 41, 40, 43][(s / 8 | 0) % 4], t, 4, 0.14);
        if (s % 8 === 4 && Math.random() < 0.6) piano(tr.gain, 64 + [0, 1, 3][(Math.random() * 3) | 0], t, 3, 0.05);
        if (s % 32 === 0) pad(tr.gain, [40, 43, 46], t, tr.def.stepDur * 32, 0.04, 380);
      },
    },
  };

  A.playMusic = function (name, fade) {
    if (!ctx) return;
    if (current && current.name === name) return;
    const t = ctx.currentTime;
    fade = fade === undefined ? 1.5 : fade;
    if (current) {
      const old = current;
      old.gain.gain.setTargetAtTime(0, t, fade / 3);
      old.dead = true;
      setTimeout(() => {
        [old.drone, old.drone2].forEach(d => d && d.nodes.forEach(n => { try { n.stop(); } catch (e) {} }));
        old.gain.disconnect();
      }, fade * 1000 + 1500);
    }
    current = null;
    if (!name || !TRACKS[name]) return;
    const def = TRACKS[name];
    const gain = ctx.createGain(); gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, t, Math.max(0.05, fade / 3));
    gain.connect(musicBus);
    current = { name, def, gain, step: 0, nextTime: t + 0.1 };
    def.start(current);
  };

  function startScheduler() {
    setInterval(() => {
      if (!ctx) return;
      heartTick();
      chimeTick();
      birdTick();
      if (!current) return;
      const tr = current;
      while (tr.nextTime < ctx.currentTime + STEP_AHEAD) {
        try { tr.def.step(tr, tr.step, tr.nextTime); } catch (e) { console.warn(e); }
        tr.step++;
        tr.nextTime += tr.def.stepDur;
      }
    }, 30);
  }

  // ============================================================
  //  VOICES — speech synthesis + subtitles
  // ============================================================
  const synth = window.speechSynthesis || null;
  let voices = [];
  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter(v => /^en/i.test(v.lang));
  }
  if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

  function pickVoice(role) {
    if (!voices.length) return null;
    const find = re => voices.find(v => re.test(v.name));
    if (role === 'player') return find(/Daniel|Guy|Male|David|Alex|Fred|Google UK English Male/i) || voices[0];
    if (role === 'radio') {
      // prefer deep, natural-sounding male voices when falling back to speech synthesis
      const score = v => {
        const n = v.name;
        let s = 0;
        if (/natural|neural|online|enhanced|premium|siri/i.test(n)) s += 10;
        if (/Daniel|Guy|Andrew|Brian|Christopher|Eric|Ryan|Steffan|David|Alex|Male/i.test(n)) s += 8;
        if (/Zira|Hazel|Samantha|Ava|Allison|Jenny|Michelle|Sara|Emma|Joanna/i.test(n)) s -= 4;
        if (/en[-_]US/i.test(v.lang)) s += 2;
        if (/Albert|Bad News|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|eSpeak/i.test(n)) s -= 20;
        return s;
      };
      return voices.slice().sort((a, b) => score(b) - score(a))[0] || voices[0];
    }
    if (role === 'siren') return find(/Fred|Bad News|Whisper|Zarvox|Daniel|Male/i) || voices[0];
    return voices[0];
  }

  const subsEl = () => document.getElementById('subtitles');
  const SUB_ROLES = {
    player: { name: 'You',      cls: 'player' },
    radio:  { name: 'Dispatch', cls: 'radio' },
    siren:  { name: '???',      cls: 'siren' },
  };
  let lastSubMode = '';
  A.setSubMode = function (modeStr) {
    const el = subsEl();
    if (!el) return;
    const dyn = !LO.ver || LO.ver().dynamicSubs;
    const next = dyn ? (modeStr || '') : '';
    if (next === lastSubMode) return;
    lastSubMode = next;
    el.className = next;
  };
  const cueLast = {};
  A.subCue = function (role, text, opts) {
    if (!S.subtitles) return;
    if (LO.ver && !LO.ver().dynamicSubs) return;
    if (role !== 'siren' && role !== 'player' && role !== 'radio') return;
    opts = opts || {};
    const now = performance.now();
    const cd = opts.cooldownMs === undefined ? 1400 : opts.cooldownMs;
    if (cueLast[role] && now - cueLast[role] < cd) return;
    cueLast[role] = now;
    const meta = SUB_ROLES[role] || { name: role, cls: role };
    const who = opts.who !== undefined ? opts.who : meta.name;
    showSub(who, text, meta.cls, opts.ms || 2400, opts);
  };
  function showSub(who, text, cls, ms, opts) {
    if (!S.subtitles) return;
    opts = opts || {};
    const dyn = !LO.ver || LO.ver().dynamicSubs;
    const el = subsEl();
    if (!el) return;
    const line = document.createElement('div');
    const wrap = document.createElement('div');
    wrap.className = 'sub-wrap';
    line.className = 'line ' + (cls || '') + (dyn && opts.urgent ? ' urgent' : '');
    let dirTag = '';
    if (dyn && opts.pos) {
      const dx = opts.pos.x - subCamPos.x;
      const dz = opts.pos.z - subCamPos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.5) {
        const pan = Math.max(-1, Math.min(1, (dx * subCamRight.x + dz * subCamRight.z) / d));
        const px = Math.round(pan * 95);
        wrap.style.setProperty('--sub-pan', px + 'px');
        if (pan < -0.34) dirTag = '◄ ';
        else if (pan > 0.34) dirTag = ' ►';
      }
    }
    if (who) {
      const w = document.createElement('span');
      w.className = 'who ' + (cls || '');
      w.textContent = (dirTag === '◄ ' ? '◄ ' : '') + who + (dirTag === ' ►' ? ' ►' : '') + ':';
      line.appendChild(w);
    }
    line.appendChild(document.createTextNode(text));
    wrap.appendChild(line);
    el.appendChild(wrap);
    const maxLines = dyn ? 3 : 2;
    while (el.children.length > maxLines) el.removeChild(el.firstChild);
    setTimeout(() => {
      if (!wrap.parentNode) return;
      if (dyn) {
        wrap.classList.add('out');
        setTimeout(() => { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 220);
      } else {
        wrap.parentNode.removeChild(wrap);
      }
    }, Math.max(500, ms || 2400));
  }
  A.clearSubs = function () { const el = subsEl(); if (el) el.innerHTML = ''; };

  let speaking = false;
  let voiceGen = 0;
  const queue = [];
  // say(role, text, opts) — role: player | radio | siren
  // returns a promise that resolves when the line is done
  A.say = function (role, text, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      const item = { role, text, opts, resolve };
      if (role === 'siren') return speakNow(item, true);
      queue.push(item);
      pump();
    });
  };
  function pump() {
    if (speaking || !queue.length) return;
    speakNow(queue.shift(), false);
  }
  function speakNow(item, overlay) {
    const { role, text, opts, resolve } = item;
    const gen = voiceGen;
    const dyn = !LO.ver || LO.ver().dynamicSubs;
    const meta = SUB_ROLES[role] || { name: '???', cls: role || '' };
    const legacyNames = { player: 'You', radio: 'Dispatch', siren: '???' };
    const est = Math.max(1600, text.length * 75) / (opts.rate || 1);
    const who = opts.who !== undefined ? opts.who : (dyn ? meta.name : legacyNames[role]);
    const cls = dyn ? meta.cls : (role === 'siren' ? 'siren' : role === 'radio' ? 'radio' : '');
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      if (!overlay) { speaking = false; setTimeout(pump, 250); }
      resolve();
    };
    const cancel = () => {
      if (done) return; done = true;
      resolve();
    };
    if (!overlay) speaking = true;

    const vKey = (opts && opts.voiceKey) || text;
    const playItem = () => {
      if (gen !== voiceGen) { cancel(); return; }
      if (role === 'radio' && !opts.skipRadioClicks) { A.radioIn(); }
      if (A.still) { setTimeout(finish, 50); return; } // the world is silent
      // recorded voice lines (player, dispatch & siren head), when there is a take for this line
      const rec = (role === 'player' || role === 'radio' || role === 'siren') && (voiceSamples[text] || voiceSamples[vKey]);
      if (rec && S.tts && S.voice > 0 && ctx) {
        if (role === 'siren' && sirenRec) {
          try { sirenRec._stopped = true; sirenRec.stop(); } catch (e) {}
          sirenRec = null;
        }
        const rate = role === 'siren' ? (opts.urgent ? 0.94 : 0.88 + Math.random() * 0.05) : 1;
        const durMs = (rec.duration / rate) * 1000;
        showSub(who, text, cls, durMs + 900, opts);
        const src = ctx.createBufferSource(); src.buffer = rec;
        src.playbackRate.value = rate;
        let modOsc = null, hissSrc = null;
        if (role === 'radio') {
          const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
          const warm = ctx.createBiquadFilter(); warm.type = 'peaking'; warm.frequency.value = 150; warm.Q.value = 0.9; warm.gain.value = 3.5;
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4600;
          const baseVol = (opts.volume === undefined ? 1 : opts.volume) * 1.25;
          const g = ctx.createGain();
          g.gain.value = (opts.panner || opts.pos) ? Math.max(0.05, Math.min(2.2, S.voice * baseVol)) : baseVol;
          src.connect(hp); hp.connect(warm); warm.connect(lp); lp.connect(g);
          if (opts.panner) {
            g.connect(opts.panner);
          } else if (opts.pos && ctx.createPanner) {
            const p = panner(opts.pos, 12, 1.0);
            g.connect(p);
            p.connect(worldBus);
          } else {
            g.connect(voiceBus);
          }
        } else if (role === 'siren') {
          // Distorted rusted megaphone / corroded broadcast transmission chain
          const pre = ctx.createGain(); pre.gain.value = opts.urgent ? 2.4 : 1.9;
          const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260;
          const hornPeak = ctx.createBiquadFilter(); hornPeak.type = 'peaking'; hornPeak.frequency.value = 1250; hornPeak.Q.value = 2.5; hornPeak.gain.value = 8;
          const ws = ctx.createWaveShaper();
          if (!sirenVoiceCurve) {
            const n = 2048; sirenVoiceCurve = new Float32Array(n);
            for (let i = 0; i < n; i++) {
              const x = (i / (n - 1)) * 2 - 1;
              // Asymmetric blown-horn clipping with harsh midrange grit
              const bias = x + 0.08;
              sirenVoiceCurve[i] = Math.tanh(bias * 7.5) * 0.88 + Math.sin(x * 9) * 0.06;
            }
          }
          ws.curve = sirenVoiceCurve; ws.oversample = '4x';
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3100; lp.Q.value = 1.1;
          const warbleGain = ctx.createGain(); warbleGain.gain.value = 0.85;
          modOsc = ctx.createOscillator(); modOsc.type = 'sine'; modOsc.frequency.value = 36 + Math.random() * 14;
          const modDepth = ctx.createGain(); modDepth.gain.value = 0.22;
          modOsc.connect(modDepth); modDepth.connect(warbleGain.gain);
          const outG = ctx.createGain();
          const baseVol = (opts.volume === undefined ? 1 : opts.volume) * 1.35;
          outG.gain.value = opts.panner || opts.pos ? Math.max(0.05, Math.min(2.2, S.voice * baseVol)) : baseVol;
          src.connect(pre); pre.connect(hp); hp.connect(hornPeak); hornPeak.connect(ws); ws.connect(lp); lp.connect(warbleGain); warbleGain.connect(outG);
          // Crackly carrier hiss glued to the spoken voice
          hissSrc = noiseSrc(false, true);
          const hissBp = ctx.createBiquadFilter(); hissBp.type = 'bandpass'; hissBp.frequency.value = 2400; hissBp.Q.value = 1.1;
          const hissG = ctx.createGain(); hissG.gain.value = 0.14;
          hissSrc.connect(hissBp); hissBp.connect(hissG); hissG.connect(ws);
          if (opts.panner) {
            outG.connect(opts.panner);
          } else if (opts.pos && ctx.createPanner) {
            const p = panner(opts.pos, 14, 0.9);
            outG.connect(p);
            p.connect(worldBus);
          } else {
            outG.connect(voiceBus);
          }
        } else {
          src.connect(voiceBus);
        }
        let finished = false;
        const doneRec = (quiet) => {
          if (finished) return; finished = true;
          if (modOsc) { try { modOsc.stop(); } catch (e) {} }
          if (hissSrc) { try { hissSrc.stop(); } catch (e) {} }
          if (role === 'siren') { if (sirenRec === src) sirenRec = null; }
          else { if (currentRec === src) currentRec = null; }
          if (role === 'radio' && !quiet && !opts.skipRadioClicks) A.radioOut();
          finish();
        };
        src.onended = () => doneRec(!!src._stopped);
        const nowT = ctx.currentTime;
        if (modOsc) modOsc.start(nowT);
        if (hissSrc) hissSrc.start(nowT);
        src.start(nowT);
        if (role === 'siren') sirenRec = src;
        else currentRec = src;
        setTimeout(() => doneRec(false), durMs + 1500);  // safety net
        return;
      }
      const canSpeak = synth && S.tts && S.voice > 0 && (!overlay || !synth.speaking);
      showSub(who, text, cls, est + 1200, opts);
      if (canSpeak) {
        try {
          const u = new SpeechSynthesisUtterance(text);
          const v = pickVoice(role); if (v) u.voice = v;
          if (role === 'player') { u.pitch = 0.9; u.rate = 0.98; }
          if (role === 'radio') { u.pitch = 0.78; u.rate = 0.96; }
          if (role === 'siren') { u.pitch = 0.05; u.rate = 0.55; }
          if (opts.rate) u.rate *= opts.rate;
          u.volume = Math.max(0, Math.min(1, S.voice * S.master * coopScale() * (opts.volume === undefined ? 1 : opts.volume)));
          if (role === 'radio') {
            const parts = text.split(/(?<=[.!?])\s+/).filter(Boolean);
            let i = 0;
            const next = () => {
              if (i >= parts.length) { if (!opts.skipRadioClicks) A.radioOut(); finish(); return; }
              const pu = new SpeechSynthesisUtterance(parts[i++]);
              pu.voice = u.voice; pu.pitch = u.pitch * (0.97 + Math.random() * 0.06); pu.rate = u.rate * (0.95 + Math.random() * 0.08); pu.volume = u.volume;
              pu.onend = () => setTimeout(next, 140 + Math.random() * 160); pu.onerror = () => { if (!opts.skipRadioClicks) A.radioOut(); finish(); };
              synth.speak(pu);
            };
            next();
          } else {
            u.onend = finish; u.onerror = finish;
            synth.speak(u);
          }
          // safety net in case onend never fires
          setTimeout(finish, est * 2.2 + 2500);
        } catch (e) { setTimeout(finish, est); }
      } else {
        setTimeout(finish, est);
      }
    };

    if (A.still) { setTimeout(finish, 50); return; } // the world is silent
    if ((role === 'player' || role === 'radio' || role === 'siren') && S.tts && S.voice > 0 && ctx) {
      ensureVoiceLoaded(text);
      if (vKey !== text) ensureVoiceLoaded(vKey);
      if (!(voiceSamples[text] || voiceSamples[vKey]) && (voicePending[text] || voicePending[vKey])) {
        Promise.race([
          voicePending[text] || voicePending[vKey],
          new Promise(r => setTimeout(r, 1500))
        ]).then(playItem);
        return;
      }
    }
    playItem();
  }
  let currentRec = null;
  let sirenRec = null;
  let sirenVoiceCurve = null;
  A.recordedLines = () => Object.keys(voiceSamples).length;
  A.isPlayingRecording = () => !!(currentRec || sirenRec);
  A.stopVoices = function () {
    voiceGen++;
    queue.length = 0;
    if (currentRec) { try { currentRec._stopped = true; currentRec.stop(); } catch (e) {} currentRec = null; }
    if (sirenRec) { try { sirenRec._stopped = true; sirenRec.stop(); } catch (e) {} sirenRec = null; }
    if (synth) try { synth.cancel(); } catch (e) {}
    speaking = false;
    A.clearSubs();
  };
  A.isSpeaking = () => speaking;

  // ---------- Environmental hazard SFX (v2.7.6) ----------
  function hazardBus(pos, ref) {
    if (pos && ctx.createPanner) {
      const p = panner(pos, ref || 7, 1.15);
      p.connect(worldBus);
      return p;
    }
    return worldBus || sfxBus;
  }

  A.hazardZap = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 8);
    // 60Hz transformer hum + high-voltage crackle bursts
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.setValueAtTime(120, t);
    const hg = ctx.createGain(); env(hg, t, 0.005, 0.24, 0.34, 0.0001);
    hum.connect(hg); hg.connect(dest); hum.start(t); hum.stop(t + 0.38);
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.045;
      const n = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400 + i * 650; bp.Q.value = 2.0;
      const g = ctx.createGain(); env(g, st, 0.002, 0.32, 0.06, 0.0001);
      n.connect(bp); bp.connect(g); g.connect(dest); n.start(st); n.stop(st + 0.09);
    }
  };

  A.hazardTrapSnap = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 7);
    const slam = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1450; bp.Q.value = 1.6;
    const sg = ctx.createGain(); env(sg, t, 0.002, 0.42, 0.11, 0.0001);
    slam.connect(bp); bp.connect(sg); sg.connect(dest); slam.start(t); slam.stop(t + 0.14);
    [540, 1180].forEach((freq, idx) => {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.42, t + 0.24);
      const g = ctx.createGain(); env(g, t, 0.002, idx ? 0.18 : 0.28, 0.22, 0.0001);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.28);
    });
  };

  A.hazardSteamBurn = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 7);
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t); bp.frequency.linearRampToValueAtTime(3600, t + 0.25); bp.Q.value = 0.9;
    const g = ctx.createGain(); env(g, t, 0.015, 0.36, 0.42, 0.0001);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t); n.stop(t + 0.48);
  };

  A.hazardGlass = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 6);
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.028;
      const n = noiseSrc(false, false);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4200 + i * 700;
      const g = ctx.createGain(); env(g, st, 0.002, 0.16, 0.055, 0.0001);
      n.connect(hp); hp.connect(g); g.connect(dest); n.start(st); n.stop(st + 0.08);
    }
  };

  A.hazardCreak = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 6);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(84, t); o.frequency.linearRampToValueAtTime(52, t + 0.36);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 260; bp.Q.value = 3.2;
    const g = ctx.createGain(); env(g, t, 0.025, 0.22, 0.34, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.4);
  };

  A.hazardTinClatter = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 9);
    const freqs = [310, 485, 690, 940];
    for (let i = 0; i < 3; i++) {
      const st = t + i * 0.11;
      const f = freqs[(Math.random() * freqs.length) | 0];
      const o = ctx.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(f, st); o.frequency.exponentialRampToValueAtTime(f * 0.65, st + 0.28);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.4; bp.Q.value = 2.5;
      const g = ctx.createGain(); env(g, st, 0.003, 0.22 / (i + 1), 0.28, 0.0001);
      o.connect(bp); bp.connect(g); g.connect(dest); o.start(st); o.stop(st + 0.32);
    }
  };

  // ---------- v2.8.5 / v2.9.1 Entities & Easter Egg Procedural Audio ----------
  let houndSniffState = null;
  let houndSniffFallbackCd = 0;
  const _houndSniffPos = { x: 0, y: 0, z: 0 };
  A.setTrailhoundSniff = function (active, pos, intensity) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const shouldPlay = !!(active && !A.still && !A.worldMuted && pos);
    if (!shouldPlay) {
      if (houndSniffState) {
        const hs = houndSniffState;
        houndSniffState = null;
        try { hs.g.gain.setTargetAtTime(0.0001, t, 0.08); } catch (e) {}
        setTimeout(() => { try { hs.src.stop(); } catch (e) {} }, 260);
      }
      return;
    }
    _houndSniffPos.x = Number.isFinite(pos.x) ? pos.x : 0;
    _houndSniffPos.y = (Number.isFinite(pos.y) ? pos.y : 0) + 1.0;
    _houndSniffPos.z = Number.isFinite(pos.z) ? pos.z : 0;
    if (!samples.houndSniff) {
      if (performance.now() > houndSniffFallbackCd) {
        houndSniffFallbackCd = performance.now() + 1450;
        A.trailhoundCue(_houndSniffPos);
      }
      return;
    }
    if (!houndSniffState) {
      const p = panner(_houndSniffPos, 5.5, 1.05);
      if (p) {
        p.maxDistance = 32;
        const src = ctx.createBufferSource();
        src.buffer = samples.houndSniff;
        src.loop = true;
        src.loopStart = 0;
        src.loopEnd = Math.max(0.05, samples.houndSniff.duration || 1);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        src.connect(g); g.connect(p); p.connect(worldBus);
        src.start(t, 0);
        houndSniffState = { src, p, g };
      }
    }
    if (houndSniffState) {
      setPannerPos(houndSniffState.p, _houndSniffPos);
      const rawAmt = Number.isFinite(intensity) ? intensity : 0.85;
      const amt = Math.max(0.2, Math.min(1.25, rawAmt));
      houndSniffState.g.gain.setTargetAtTime(0.72 * amt, t, 0.08);
    }
  };

  A.trailhoundCue = function (pos) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 8);
    if (samples.houndSniff) {
      const s = ctx.createBufferSource();
      s.buffer = samples.houndSniff;
      const g = ctx.createGain();
      const dur = Math.min(2.2, samples.houndSniff.duration || 1.6);
      env(g, t, 0.04, 0.72, dur - 0.1, 0.0001);
      s.connect(g); g.connect(dest);
      s.start(t, 0);
      s.stop(t + dur);
      return;
    }
    // fallback: 3 wet sniffing bursts + sharp claw-on-gravel scrape
    for (let i = 0; i < 3; i++) {
      const st = t + i * 0.14;
      const n = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520 + i * 110, st); bp.frequency.exponentialRampToValueAtTime(980, st + 0.08);
      bp.Q.value = 2.8;
      const g = ctx.createGain(); env(g, st, 0.01, 0.26, 0.08, 0.0001);
      n.connect(bp); bp.connect(g); g.connect(dest); n.start(st); n.stop(st + 0.11);
    }
    const gr = noiseSrc(false, false);
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2400; hp.Q.value = 1.6;
    const gg = ctx.createGain(); env(gg, t + 0.42, 0.01, 0.22, 0.18, 0.0001);
    gr.connect(hp); hp.connect(gg); gg.connect(dest); gr.start(t + 0.42); gr.stop(t + 0.65);
  };

  A.trailhoundAttack = function () {
    if (!ctx) return;
    const t = ctx.currentTime, dest = sfxBus;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(68, t + 0.36);
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 950;
    const g = ctx.createGain(); env(g, t, 0.008, 0.48, 0.34, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.38);
    const snap = noiseSrc(false, false);
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1850; hp.Q.value = 1.2;
    const sg = ctx.createGain(); env(sg, t + 0.04, 0.002, 0.45, 0.09, 0.0001);
    snap.connect(hp); hp.connect(sg); sg.connect(dest); snap.start(t + 0.04); snap.stop(t + 0.15);
  };

  A.trailhoundFlee = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 10);
    // panicked downward canine yelp + crashing undergrowth
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(760, t); o.frequency.exponentialRampToValueAtTime(240, t + 0.38);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2.0;
    const g = ctx.createGain(); env(g, t, 0.01, 0.36, 0.38, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.42);
    const brush = noiseSrc(false, false);
    const lpf = ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = 1600;
    const bg = ctx.createGain(); env(bg, t + 0.1, 0.03, 0.25, 0.5, 0.0001);
    brush.connect(lpf); lpf.connect(bg); bg.connect(dest); brush.start(t + 0.1); brush.stop(t + 0.68);
  };

  let mimicPullState = null;
  A.setMimicPull = function (active, pos, enrageFrac) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const on = !!(active && !A.still && !A.worldMuted && pos);
    if (!on) {
      if (mimicPullState) {
        const mh = mimicPullState;
        mimicPullState = null;
        try { mh.g.gain.setTargetAtTime(0.0001, t, 0.08); } catch (e) {}
        setTimeout(() => { try { mh.o1.stop(); mh.o2.stop(); mh.n.stop(); mh.o3 && mh.o3.stop(); mh.lfo && mh.lfo.stop(); } catch (e) {} }, 250);
      }
      return;
    }
    if (!mimicPullState) {
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 46;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 92.5;
      // Distinct eerie fluttering overtone so the Mimic reads immediately by ear
      const o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 186;
      const o3g = ctx.createGain(); o3g.gain.value = 0.04;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 4.6;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.032;
      lfo.connect(lfoG); lfoG.connect(o3g.gain);
      const n = noiseSrc(true, true);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      o1.connect(g); o2.connect(lp); lp.connect(g); n.connect(lp);
      o3.connect(o3g); o3g.connect(lp);
      g.connect(worldBus);
      o1.start(t); o2.start(t); o3.start(t); lfo.start(t); n.start(t);
      mimicPullState = { o1, o2, o3, o3g, lfo, n, lp, g };
    }
    const rawE = Number(enrageFrac);
    const e = Number.isFinite(rawE) ? Math.max(0, Math.min(1, rawE)) : 0;
    mimicPullState.o1.frequency.setTargetAtTime(42 + e * 38, t, 0.1);
    mimicPullState.o2.frequency.setTargetAtTime(84 + e * 115, t, 0.1);
    if (mimicPullState.o3) mimicPullState.o3.frequency.setTargetAtTime(178 + e * 96, t, 0.1);
    if (mimicPullState.o3g) mimicPullState.o3g.gain.setTargetAtTime(0.035 + e * 0.09, t, 0.1);
    if (mimicPullState.lfo) mimicPullState.lfo.frequency.setTargetAtTime(4.6 + e * 5.8, t, 0.1);
    mimicPullState.lp.frequency.setTargetAtTime(220 + e * 900, t, 0.1);
    mimicPullState.g.gain.setTargetAtTime(0.18 + e * 0.28, t, 0.08);
  };

  A.mimicFlickerHit = function (pos, prog) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = pos ? hazardBus(pos, 8) : sfxBus;
    const p = Math.max(0, Math.min(1, prog || 0));
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(340 + p * 420, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.11);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100 + p * 800; bp.Q.value = 2.0;
    const g = ctx.createGain(); env(g, t, 0.002, 0.28, 0.11, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.14);
  };

  A.mimicNeckSnap = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const cr = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2050; bp.Q.value = 1.0;
    const g = ctx.createGain(); env(g, t, 0.001, 0.95, 0.12, 0.0001);
    cr.connect(bp); bp.connect(g); g.connect(sfxBus); cr.start(t); cr.stop(t + 0.16);
    const sub = ctx.createOscillator(); sub.type = 'triangle';
    sub.frequency.setValueAtTime(195, t); sub.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    const sg = ctx.createGain(); env(sg, t, 0.002, 0.85, 0.14, 0.0001);
    sub.connect(sg); sg.connect(sfxBus); sub.start(t); sub.stop(t + 0.17);
  };

  A.mimicDecoy = function (pos, kind) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 9);
    if (kind === 'click') {
      [0, 0.075].forEach((off, idx) => {
        const o = ctx.createOscillator(); o.type = 'square';
        o.frequency.setValueAtTime(idx ? 1680 : 2150, t + off);
        const g = ctx.createGain(); env(g, t + off, 0.001, 0.18, 0.028, 0.0001);
        o.connect(g); g.connect(dest); o.start(t + off); o.stop(t + off + 0.035);
      });
      return;
    }
    if (kind === 'voice') {
      // hollow uncanny modulated formant hum + static breath
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(290, t); o.frequency.linearRampToValueAtTime(215, t + 0.35);
      o.frequency.linearRampToValueAtTime(255, t + 0.62);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 920; bp.Q.value = 3.8;
      const g = ctx.createGain(); env(g, t, 0.06, 0.24, 0.62, 0.0001);
      o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.72);
      const n = noiseSrc(false, false);
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2600; hp.Q.value = 2.0;
      const ng = ctx.createGain(); env(ng, t, 0.05, 0.11, 0.55, 0.0001);
      n.connect(hp); hp.connect(ng); ng.connect(dest); n.start(t); n.stop(t + 0.65);
      return;
    }
    // fake gravel footsteps
    [0, 0.34, 0.68].forEach((off, idx) => {
      const n = noiseSrc(false, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 820 + idx * 90; bp.Q.value = 1.4;
      const g = ctx.createGain(); env(g, t + off, 0.006, 0.24, 0.11, 0.0001);
      n.connect(bp); bp.connect(g); g.connect(dest); n.start(t + off); n.stop(t + off + 0.14);
    });
  };

  A.mimicScreech = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = pos ? hazardBus(pos, 7) : sfxBus;
    [520, 775, 1180].forEach((f, idx) => {
      const o = ctx.createOscillator(); o.type = idx === 1 ? 'sawtooth' : 'square';
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.56, t + 0.35);
      const g = ctx.createGain(); env(g, t, 0.004, 0.16, 0.34, 0.0001);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.38);
    });
  };

  A.mimicVanish = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 8);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(75, t + 0.32);
    const g = ctx.createGain(); env(g, t, 0.01, 0.22, 0.3, 0.0001);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.35);
  };

  A.timberCrack = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 10);
    const cr = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1650; bp.Q.value = 1.9;
    const cg = ctx.createGain(); env(cg, t, 0.003, 0.42, 0.14, 0.0001);
    cr.connect(bp); bp.connect(cg); cg.connect(dest); cr.start(t); cr.stop(t + 0.18);
    const groan = ctx.createOscillator(); groan.type = 'sawtooth';
    groan.frequency.setValueAtTime(86, t); groan.frequency.linearRampToValueAtTime(118, t + 0.18); groan.frequency.exponentialRampToValueAtTime(56, t + 0.52);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const gg = ctx.createGain(); env(gg, t + 0.02, 0.04, 0.32, 0.48, 0.0001);
    groan.connect(lp); lp.connect(gg); gg.connect(dest); groan.start(t + 0.02); groan.stop(t + 0.56);
  };

  A.timberStep = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 9);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(112, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.12);
    const g = ctx.createGain(); env(g, t, 0.004, 0.24, 0.11, 0.0001);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.14);
  };

  A.timberStrike = function () {
    if (!ctx) return;
    const t = ctx.currentTime, dest = sfxBus;
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 980; bp.Q.value = 1.2;
    const g = ctx.createGain(); env(g, t, 0.004, 0.52, 0.22, 0.0001);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t); n.stop(t + 0.26);
  };

  A.rootSnareSnap = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 7);
    const whip = ctx.createOscillator(); whip.type = 'sawtooth';
    whip.frequency.setValueAtTime(560, t); whip.frequency.exponentialRampToValueAtTime(110, t + 0.18);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 740; bp.Q.value = 1.6;
    const wg = ctx.createGain(); env(wg, t, 0.003, 0.42, 0.19, 0.0001);
    whip.connect(bp); bp.connect(wg); wg.connect(dest); whip.start(t); whip.stop(t + 0.22);
    const brush = noiseSrc(false, false);
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1900;
    const bg = ctx.createGain(); env(bg, t + 0.02, 0.005, 0.34, 0.14, 0.0001);
    brush.connect(hp); hp.connect(bg); bg.connect(dest); brush.start(t + 0.02); brush.stop(t + 0.19);
  };

  A.rootSnareFree = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400;
    const g = ctx.createGain(); env(g, t, 0.005, 0.2, 0.1, 0.0001);
    n.connect(bp); bp.connect(g); g.connect(sfxBus); n.start(t); n.stop(t + 0.13);
  };

  A.crowWarn = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 9);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(740, t); o.frequency.exponentialRampToValueAtTime(480, t + 0.17);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1350; bp.Q.value = 3.2;
    const g = ctx.createGain(); env(g, t, 0.012, 0.2, 0.16, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.2);
  };

  A.crowScreech = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime, dest = hazardBus(pos, 10);
    [0, 0.07, 0.16, 0.25].forEach((off, idx) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const f = 820 + idx * 140;
      o.frequency.setValueAtTime(f, t + off); o.frequency.exponentialRampToValueAtTime(f * 0.58, t + off + 0.22);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 2.6;
      const g = ctx.createGain(); env(g, t + off, 0.008, 0.34, 0.2, 0.0001);
      o.connect(bp); bp.connect(g); g.connect(dest); o.start(t + off); o.stop(t + off + 0.24);
    });
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.09;
      const n = noiseSrc(false, false);
      const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 950;
      const g = ctx.createGain(); env(g, st, 0.01, 0.26, 0.08, 0.0001);
      n.connect(lp); lp.connect(g); g.connect(dest); n.start(st); n.stop(st + 0.11);
    }
  };

  A.easterSheriffRadio = function (seed, leftCount, pos, onDone) {
    if (!ctx) { if (onDone) onDone(); return; }
    const t = ctx.currentTime, dest = pos ? hazardBus(pos, 7) : voiceBus;
    // Relay click + AM squelch + number-station tones encoding seed
    const n = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.6;
    const ng = ctx.createGain(); env(ng, t, 0.01, 0.28, 0.28, 0.0001);
    n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t); n.stop(t + 0.32);

    const digits = String(Math.abs(seed | 0)).slice(-4).padStart(4, '0');
    for (let i = 0; i < digits.length; i++) {
      const st = t + 0.24 + i * 0.15;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(520 + (parseInt(digits[i], 10) || 0) * 65, st);
      const g = ctx.createGain(); env(g, st, 0.008, 0.16, 0.11, 0.0001);
      o.connect(g); g.connect(dest); o.start(st); o.stop(st + 0.13);
    }
    const line = 'Dispatch relay... sector 1 2 3 4... do not pick up this handset again.';
    setTimeout(() => {
      A.say('radio', line, { urgent: true, pos: pos || null, panner: null });
      if (onDone) onDone();
    }, 850);
  };

  let gateRadioNodes = null;
  A.startGateRadio = function (pos) {
    if (!ctx || A.still || gateRadioNodes) return;
    const t = ctx.currentTime;
    const masterG = ctx.createGain();
    masterG.gain.setValueAtTime(0.0001, t);
    masterG.gain.linearRampToValueAtTime(0.18, t + 4.0);
    const amFilter = ctx.createBiquadFilter(); amFilter.type = 'bandpass'; amFilter.frequency.value = 1150; amFilter.Q.value = 1.4;
    const dest = pos ? hazardBus(pos, 10) : worldBus;
    masterG.connect(amFilter); amFilter.connect(dest);

    const hiss = noiseSrc(true, false);
    const hg = ctx.createGain(); hg.gain.value = 0.25;
    hiss.connect(hg); hg.connect(masterG);
    hiss.start(t);

    // Lo-fi 1980s warm AM chord loop (Dm9 -> C6 -> Bbmaj7 -> A7)
    const chords = [
      [146.83, 220.0, 261.63, 329.63],
      [130.81, 196.0, 220.0, 261.63],
      [116.54, 174.61, 220.0, 293.66],
      [110.0, 164.81, 207.65, 261.63],
    ];
    let step = 0, alive = true;
    const oscs = [];
    const playChord = () => {
      if (!alive || !ctx) return;
      const now = ctx.currentTime;
      const ch = chords[step % chords.length];
      step++;
      ch.forEach(f => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, now);
        o.detune.setValueAtTime((Math.random() - 0.5) * 14, now);
        const og = ctx.createGain(); env(og, now, 0.25, 0.14, 1.85, 0.0001);
        o.connect(og); og.connect(masterG);
        o.start(now); o.stop(now + 2.2);
        oscs.push(o);
      });
    };
    playChord();
    const timer = setInterval(playChord, 2100);
    gateRadioNodes = {
      stop(abrupt) {
        alive = false;
        clearInterval(timer);
        if (ctx) {
          const now = ctx.currentTime;
          try { hiss.stop(now + (abrupt ? 0.02 : 0.4)); } catch (e) {}
          masterG.gain.cancelScheduledValues(now);
          masterG.gain.linearRampToValueAtTime(0.0001, now + (abrupt ? 0.03 : 0.45));
          if (abrupt) {
            const clk = ctx.createOscillator(); clk.type = 'square'; clk.frequency.setValueAtTime(980, now);
            const cg = ctx.createGain(); env(cg, now, 0.001, 0.24, 0.025, 0.0001);
            clk.connect(cg); cg.connect(sfxBus); clk.start(now); clk.stop(now + 0.03);
          }
        }
        gateRadioNodes = null;
      },
    };
  };

  A.stopGateRadio = function (abrupt) {
    if (gateRadioNodes) gateRadioNodes.stop(!!abrupt);
  };

  A.easterMorseBlink = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime, dest = pos ? hazardBus(pos, 18) : worldBus;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1240, t);
    const g = ctx.createGain(); env(g, t, 0.003, 0.11, 0.09, 0.0001);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.11);
  };

  A.easterVhsSwap = function (toArchive) {
    if (!ctx) return;
    const t = ctx.currentTime;
    // VCR solenoid clunk
    const clunk = noiseSrc(false, false);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 540; bp.Q.value = 1.8;
    const cg = ctx.createGain(); env(cg, t, 0.002, 0.35, 0.07, 0.0001);
    clunk.connect(bp); bp.connect(cg); cg.connect(sfxBus); clunk.start(t); clunk.stop(t + 0.09);
    // 1kHz or 750Hz CRT deck tone
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(toArchive ? 1000 : 720, t + 0.07);
    const og = ctx.createGain(); env(og, t + 0.07, 0.01, 0.18, 0.2, 0.0001);
    o.connect(og); og.connect(sfxBus); o.start(t + 0.07); o.stop(t + 0.3);
  };

  // ---------- v2.8.5 Extended Mission & Berserk Evacuation Audio ----------
  A.fuelPickup = function () {
    if (!ctx) return;
    const t = ctx.currentTime;
    // hollow metallic jerrycan thump + liquid slosh + cap snap
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(175, t);
    o.frequency.exponentialRampToValueAtTime(92, t + 0.14);
    const og = ctx.createGain(); env(og, t, 0.004, 0.28, 0.14, 0.0001);
    o.connect(og); og.connect(sfxBus); o.start(t); o.stop(t + 0.16);

    const n = noiseSrc(false, false);
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass';
    lp.frequency.setValueAtTime(340, t + 0.02);
    lp.frequency.linearRampToValueAtTime(620, t + 0.12);
    lp.frequency.linearRampToValueAtTime(280, t + 0.24);
    lp.Q.value = 3.2;
    const ng = ctx.createGain(); env(ng, t + 0.02, 0.03, 0.24, 0.22, 0.0001);
    n.connect(lp); lp.connect(ng); ng.connect(sfxBus); n.start(t + 0.02); n.stop(t + 0.26);
  };

  A.ladderStep = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const pitch = 390 + Math.random() * 55;
    const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.setValueAtTime(pitch, t);
    o1.frequency.exponentialRampToValueAtTime(pitch * 0.72, t + 0.07);
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(pitch * 2.18, t);
    const g1 = ctx.createGain(); env(g1, t, 0.002, 0.22, 0.08, 0.0001);
    const g2 = ctx.createGain(); env(g2, t, 0.002, 0.12, 0.055, 0.0001);
    o1.connect(g1); g1.connect(sfxBus); o1.start(t); o1.stop(t + 0.09);
    o2.connect(g2); g2.connect(sfxBus); o2.start(t); o2.stop(t + 0.065);
  };

  A.generatorStart = function (pos) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const dest = pos ? hazardBus(pos, 26) : worldBus;
    // 2 pull-starter cranks followed by diesel catch + roar
    [0, 0.26].forEach(off => {
      const pull = noiseSrc(false, true);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, t + off);
      bp.frequency.linearRampToValueAtTime(1450, t + off + 0.12);
      const pg = ctx.createGain(); env(pg, t + off, 0.01, 0.26, 0.14, 0.0001);
      pull.connect(bp); bp.connect(pg); pg.connect(dest);
      pull.start(t + off); pull.stop(t + off + 0.16);
    });
    const rT = t + 0.52;
    const eng = ctx.createOscillator(); eng.type = 'sawtooth';
    eng.frequency.setValueAtTime(34, rT);
    eng.frequency.linearRampToValueAtTime(68, rT + 0.35);
    eng.frequency.linearRampToValueAtTime(54, rT + 1.15);
    const sub = ctx.createOscillator(); sub.type = 'triangle';
    sub.frequency.setValueAtTime(28, rT);
    sub.frequency.linearRampToValueAtTime(42, rT + 0.4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 340;
    const eg = ctx.createGain(); env(eg, rT, 0.06, 0.45, 1.35, 0.0001);
    eng.connect(lp); sub.connect(lp); lp.connect(eg); eg.connect(dest);
    eng.start(rT); sub.start(rT); eng.stop(rT + 1.45); sub.stop(rT + 1.45);
  };

  let genHumState = null;
  A.setGeneratorHum = function (gens, refPos) {
    const anyOn = !!(ctx && !A.still && gens && gens.length && gens.some(g => g.active));
    if (!anyOn) {
      if (genHumState) {
        try { genHumState.g.gain.linearRampToValueAtTime(0.0001, (ctx ? ctx.currentTime : 0) + 0.12); } catch (e) {}
        try { genHumState.o.stop((ctx ? ctx.currentTime : 0) + 0.15); genHumState.lfo.stop((ctx ? ctx.currentTime : 0) + 0.15); } catch (e) {}
        genHumState = null;
      }
      return;
    }
    if (!genHumState) {
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 52;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 13.5;
      const lfoG = ctx.createGain(); lfoG.gain.value = 6.5;
      lfo.connect(lfoG); lfoG.connect(o.frequency);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 210;
      const g = ctx.createGain(); g.gain.value = 0.0001;
      o.connect(lp); lp.connect(g); g.connect(worldBus);
      o.start(t); lfo.start(t);
      genHumState = { o, lfo, g };
    }
    let minD = 999;
    if (refPos) {
      for (let i = 0; i < gens.length; i++) {
        if (!gens[i].active) continue;
        const d = Math.hypot(gens[i].pos.x - refPos.x, gens[i].pos.z - refPos.z);
        if (d < minD) minD = d;
      }
    }
    const vol = minD > 32 ? 0.0001 : Math.max(0.0001, 0.16 * Math.pow(1 - minD / 32, 1.5));
    genHumState.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.08);
  };

  A.uploadBeep = function (progress) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const p = Math.max(0, Math.min(1, progress || 0));
    const f = 680 + p * 640;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(f, t);
    o.frequency.setValueAtTime(f * 1.25, t + 0.055);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.1; bp.Q.value = 2.0;
    const g = ctx.createGain(); env(g, t, 0.003, 0.16, 0.12, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(sfxBus);
    o.start(t); o.stop(t + 0.14);
  };

  let uploadAlarmTimer = null;
  A.setUploadAlarm = function (active, towerPos) {
    if (!active || !ctx) {
      if (uploadAlarmTimer) { clearInterval(uploadAlarmTimer); uploadAlarmTimer = null; }
      return;
    }
    if (uploadAlarmTimer) return;
    const blast = () => {
      if (!ctx || A.still) return;
      const t = ctx.currentTime;
      const dest = towerPos ? hazardBus(towerPos, 38) : worldBus;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(440, t);
      o.frequency.linearRampToValueAtTime(780, t + 0.42);
      o.frequency.linearRampToValueAtTime(420, t + 0.92);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 690; bp.Q.value = 1.6;
      const g = ctx.createGain(); env(g, t, 0.04, 0.24, 0.88, 0.0001);
      o.connect(bp); bp.connect(g); g.connect(dest);
      o.start(t); o.stop(t + 0.96);
    };
    blast();
    uploadAlarmTimer = setInterval(blast, 1380);
  };

  let evacAlarmTimer = null;
  let evacLastLeft = 30;
  A.setEvacAlarm = function (active, timeLeft) {
    evacLastLeft = timeLeft !== undefined ? timeLeft : 30;
    if (!active || !ctx) {
      if (evacAlarmTimer) { clearInterval(evacAlarmTimer); evacAlarmTimer = null; }
      return;
    }
    if (evacAlarmTimer) return;
    const fire = () => {
      if (!ctx || A.still) return;
      const t = ctx.currentTime;
      const urgent = evacLastLeft < 12 ? 1 : 0;
      const dur = urgent ? 0.26 : 0.42;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(urgent ? 720 : 590, t);
      o1.frequency.setValueAtTime(urgent ? 540 : 440, t + dur * 0.5);
      const o2 = ctx.createOscillator(); o2.type = 'triangle';
      o2.frequency.setValueAtTime(46, t);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1450;
      const g = ctx.createGain(); env(g, t, 0.012, urgent ? 0.26 : 0.19, dur, 0.0001);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(sfxBus);
      o1.start(t); o2.start(t); o1.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
    };
    fire();
    evacAlarmTimer = setInterval(fire, 740);
  };

  A.streetlightSpark = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const dest = pos ? hazardBus(pos, 18) : worldBus;
    const n = noiseSrc(false, true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 2.4;
    const g = ctx.createGain(); env(g, t, 0.001, 0.34, 0.11, 0.0001);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t); n.stop(t + 0.13);
    const hum = ctx.createOscillator(); hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(120, t);
    hum.frequency.exponentialRampToValueAtTime(48, t + 0.18);
    const hg = ctx.createGain(); env(hg, t, 0.004, 0.18, 0.18, 0.0001);
    hum.connect(hg); hg.connect(dest); hum.start(t); hum.stop(t + 0.2);
  };

  let bmtHum = null;
  let bmtEchoTimer = null;
  A.setBasementAmbience = function (active) {
    if (!active || !ctx) {
      if (bmtEchoTimer) { clearInterval(bmtEchoTimer); bmtEchoTimer = null; }
      if (bmtHum) {
        const ref = bmtHum;
        bmtHum = null;
        try {
          const t = ctx.currentTime;
          ref.g.gain.cancelScheduledValues(t);
          ref.g.gain.setTargetAtTime(0.0001, t, 0.25);
          setTimeout(() => {
            try { ref.o1.stop(); ref.o2.stop(); ref.lfo.stop(); ref.g.disconnect(); } catch (e) {}
          }, 900);
        } catch (e) {}
      }
      return;
    }
    if (bmtHum) return;
    try {
      const t = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 1.1);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 175;
      lp.Q.value = 1.2;
      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.value = 55;
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = 82.4;
      const o2g = ctx.createGain();
      o2g.gain.value = 0.28;
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 0.012;
      lfo.connect(lfoG);
      lfoG.connect(g.gain);
      o1.connect(lp);
      o2.connect(o2g); o2g.connect(lp);
      lp.connect(g);
      g.connect(worldBus);
      o1.start(t); o2.start(t); lfo.start(t);
      bmtHum = { o1, o2, lfo, g };

      const fireEchoPing = () => {
        if (!ctx || A.still || !bmtHum) return;
        const now = ctx.currentTime;
        const tone = 420 + Math.random() * 55;
        // Three decaying echoes simulate the concrete Signal Lab chamber
        [0, 0.42, 0.92].forEach((delay, idx) => {
          const p = ctx.createOscillator();
          p.type = 'sine';
          p.frequency.setValueAtTime(tone * (idx === 0 ? 1 : 0.994), now + delay);
          const pf = ctx.createBiquadFilter();
          pf.type = 'bandpass';
          pf.frequency.value = tone;
          pf.Q.value = 4.5 - idx * 0.9;
          const pg = ctx.createGain();
          const peak = [0.022, 0.011, 0.005][idx];
          env(pg, now + delay, 0.018, peak, 0.36 + idx * 0.14, 0.0001);
          p.connect(pf); pf.connect(pg); pg.connect(worldBus);
          p.start(now + delay);
          p.stop(now + delay + 0.65);
        });
      };
      bmtEchoTimer = setInterval(fireEchoPing, 6800);
    } catch (e) {}
  };

  A.playBerserkTimeoutJumpscare = function () {
    A.setUploadAlarm(false);
    A.setEvacAlarm(false);
    A.setGeneratorHum(null);
    A.setBasementAmbience(false);
    if (!ctx) return;
    const t = ctx.currentTime;
    const cutAt = t + 1.45;
    // Direct un-reverbed master gate that slams cleanly to zero at 1.45s
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1.0, t);
    bus.gain.setValueAtTime(1.0, cutAt - 0.012);
    bus.gain.exponentialRampToValueAtTime(0.0001, cutAt);
    bus.connect(sfxBus);

    // 0.00 - 0.10s: blinding supersonic air tear right before impact
    const whoosh = noiseSrc(false, true);
    const wBp = ctx.createBiquadFilter(); wBp.type = 'bandpass';
    wBp.frequency.setValueAtTime(220, t);
    wBp.frequency.exponentialRampToValueAtTime(4800, t + 0.10);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.05, t);
    wg.gain.exponentialRampToValueAtTime(0.85, t + 0.10);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    whoosh.connect(wBp); wBp.connect(wg); wg.connect(bus);
    whoosh.start(t); whoosh.stop(t + 0.30);

    // 0.10 - 1.45s: distorting dual-siren tritone shriek + screaming formant + sub slam
    const imp = t + 0.095;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 255 - 1;
      curve[i] = Math.tanh(x * 5.2);
    }
    shaper.curve = curve;
    shaper.connect(bus);

    const mod = ctx.createOscillator(); mod.type = 'square'; mod.frequency.value = 39;
    const modG = ctx.createGain(); modG.gain.value = 95;
    mod.connect(modG);
    mod.start(imp); mod.stop(cutAt);

    [312, 468, 698, 987, 1396].forEach((freq, idx) => {
      const o = ctx.createOscillator();
      o.type = idx % 2 === 0 ? 'sawtooth' : 'square';
      o.frequency.setValueAtTime(freq, imp);
      o.frequency.linearRampToValueAtTime(freq * (idx % 2 ? 1.14 : 0.88), cutAt - 0.02);
      modG.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, imp);
      og.gain.linearRampToValueAtTime(0.24, imp + 0.02);
      og.gain.setValueAtTime(0.22, cutAt - 0.02);
      og.gain.linearRampToValueAtTime(0.0001, cutAt);
      o.connect(og); og.connect(shaper);
      o.start(imp); o.stop(cutAt);
    });

    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(78, imp);
    sub.frequency.exponentialRampToValueAtTime(28, imp + 0.55);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.9, imp);
    sg.gain.linearRampToValueAtTime(0.45, cutAt - 0.02);
    sg.gain.linearRampToValueAtTime(0.0001, cutAt);
    sub.connect(sg); sg.connect(bus);
    sub.start(imp); sub.stop(cutAt);

    const blast = noiseSrc(true, true);
    const nBp = ctx.createBiquadFilter(); nBp.type = 'bandpass';
    nBp.frequency.setValueAtTime(1600, imp);
    nBp.frequency.linearRampToValueAtTime(2900, cutAt);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.68, imp);
    ng.gain.linearRampToValueAtTime(0.55, cutAt - 0.02);
    ng.gain.linearRampToValueAtTime(0.0001, cutAt);
    blast.connect(nBp); nBp.connect(ng); ng.connect(shaper);
    blast.start(imp); blast.stop(cutAt);

    // sharp analog power-off snap right as screen slams pure black
    const cutClick = ctx.createOscillator(); cutClick.type = 'square';
    cutClick.frequency.setValueAtTime(140, cutAt);
    cutClick.frequency.exponentialRampToValueAtTime(40, cutAt + 0.022);
    const cg = ctx.createGain(); env(cg, cutAt, 0.001, 0.28, 0.022, 0.0001);
    cutClick.connect(cg); cg.connect(sfxBus);
    cutClick.start(cutAt); cutClick.stop(cutAt + 0.028);
  };

  // ---------- dynamic rain storm bed, world sound-muffling, thunder & tower EM discharge ----------
  let rainBed = null;
  A.setRain = function (intensity, indoor, tc) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const r = Math.max(0, Math.min(1, intensity || 0));
    const smoothT = tc || 0.75;
    if (worldMuffle) {
      let muffleCut = 18000;
      if (!A.still && !A.worldMuted) {
        if (indoor) {
          muffleCut = Math.max(760, 2900 - r * 2050);
        } else if (r > 0.01) {
          muffleCut = Math.max(1200, 18000 - r * 12400);
        }
      }
      worldMuffle.frequency.setTargetAtTime(muffleCut, t, 0.28);
    }
    if (A.worldMuted || A.still || r <= 0.008) {
      if (rainBed) {
        rainBed.pg.gain.setTargetAtTime(0, t, A.still ? 0.05 : 0.45);
        rainBed.wg.gain.setTargetAtTime(0, t, A.still ? 0.05 : 0.45);
      }
      return;
    }
    if (!rainBed) {
      const n1 = noiseSrc(false, true);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1850; bp.Q.value = 0.8;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
      const pg = ctx.createGain(); pg.gain.value = 0;
      n1.connect(bp); bp.connect(lp); lp.connect(pg); pg.connect(worldBus);
      n1.start();

      const n2 = noiseSrc(true, true);
      const wlp = ctx.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 420;
      const wg = ctx.createGain(); wg.gain.value = 0;
      n2.connect(wlp); wlp.connect(wg); wg.connect(worldBus);
      n2.start();

      rainBed = { lp, pg, wlp, wg };
    }
    const inScale = indoor ? 0.26 : 1.0;
    rainBed.lp.frequency.setTargetAtTime(indoor ? 480 : 6200, t, 0.25);
    rainBed.wlp.frequency.setTargetAtTime(indoor ? 185 : (360 + r * 140), t, 0.25);
    rainBed.pg.gain.setTargetAtTime(r * r * 0.155 * inScale, t, smoothT);
    rainBed.wg.gain.setTargetAtTime(r * 0.17 * (indoor ? 0.45 : 1.0), t, smoothT);
  };

  A.playThunder = function (strength, azX, azZ, indoor) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime;
    const str = Math.max(0.25, Math.min(1.2, strength || 0.75));
    const inMul = indoor ? 0.55 : 1.0;

    let dest = worldBus;
    if (ctx.createStereoPanner && azX !== undefined && azZ !== undefined) {
      const sp = ctx.createStereoPanner();
      const dotR = (azX || 0) * subCamRight.x + (azZ || 0) * subCamRight.z;
      sp.pan.value = Math.max(-0.85, Math.min(0.85, dotR * 0.85));
      sp.connect(worldBus);
      dest = sp;
    }

    // Crisp initial crack on closer lightning
    if (str > 0.52) {
      const crack = noiseSrc(false, true);
      const cbp = ctx.createBiquadFilter(); cbp.type = 'bandpass';
      cbp.frequency.setValueAtTime(1450, t);
      cbp.frequency.exponentialRampToValueAtTime(220, t + 0.35);
      cbp.Q.value = 0.9;
      const cg = ctx.createGain();
      env(cg, t, 0.004, 0.34 * str * inMul, 0.26, 0.0001);
      crack.connect(cbp); cbp.connect(cg); cg.connect(dest);
      crack.start(t); crack.stop(t + 0.38);
    }

    // Deep multi-layered rolling thunder
    const dur = 3.2 + str * 2.1;
    const rumb = noiseSrc(true, true);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(185 + str * 110, t);
    lp.frequency.exponentialRampToValueAtTime(52, t + dur);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.linearRampToValueAtTime(0.56 * str * inMul, t + 0.08);
    rg.gain.linearRampToValueAtTime(0.32 * str * inMul, t + 0.75);
    rg.gain.linearRampToValueAtTime(0.40 * str * inMul, t + 1.15);
    rg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    rumb.connect(lp); lp.connect(rg); rg.connect(dest);
    rumb.start(t); rumb.stop(t + dur + 0.08);

    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(62, t);
    sub.frequency.exponentialRampToValueAtTime(29, t + 1.4);
    const sg = ctx.createGain();
    env(sg, t, 0.02, 0.32 * str * inMul, 1.35, 0.0001);
    sub.connect(sg); sg.connect(dest);
    sub.start(t); sub.stop(t + 1.45);
  };

  A.playTowerEmSurge = function (pos) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const dest = pos ? hazardBus(pos, 55) : worldBus;

    const sub = ctx.createOscillator(); sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(110, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 1.35);
    const slp = ctx.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 340;
    const sg = ctx.createGain(); env(sg, t, 0.015, 0.55, 1.35, 0.0001);
    sub.connect(slp); slp.connect(sg); sg.connect(sfxBus);
    sub.start(t); sub.stop(t + 1.4);

    const rf = ctx.createOscillator(); rf.type = 'sawtooth';
    rf.frequency.setValueAtTime(1750, t);
    rf.frequency.exponentialRampToValueAtTime(160, t + 1.5);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(260, t + 1.5);
    bp.Q.value = 3.2;
    const rg = ctx.createGain(); env(rg, t, 0.01, 0.32, 1.48, 0.0001);
    rf.connect(bp); bp.connect(rg); rg.connect(dest);
    rf.start(t); rf.stop(t + 1.55);

    const arc = noiseSrc(false, true);
    const abp = ctx.createBiquadFilter(); abp.type = 'bandpass'; abp.frequency.value = 3100; abp.Q.value = 2.0;
    const ag = ctx.createGain(); env(ag, t, 0.005, 0.28, 0.55, 0.0001);
    arc.connect(abp); abp.connect(ag); ag.connect(dest);
    arc.start(t); arc.stop(t + 0.62);
  };

  A.playAmbientCue = function (kind, intensity) {
    if (!ctx || A.still || A.worldMuted) return;
    const t = ctx.currentTime;
    const amp = Math.max(0.08, Math.min(1, intensity || 0.45));
    const dest = worldBus;
    let pannerNode = null;
    if (ctx.createStereoPanner) {
      pannerNode = ctx.createStereoPanner();
      pannerNode.pan.value = (Math.random() - 0.5) * 1.4;
      pannerNode.connect(dest);
    }
    const out = pannerNode || dest;
    if (kind === 'creak') {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const base = 180 + Math.random() * 140;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (0.58 + Math.random() * 0.18), t + 0.85);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 520 + Math.random() * 340; bp.Q.value = 6.5;
      const g = ctx.createGain();
      env(g, t, 0.08, 0.085 * amp, 0.9, 0.0001);
      osc.connect(bp); bp.connect(g); g.connect(out);
      osc.start(t); osc.stop(t + 0.95);
    } else if (kind === 'groan') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const base = 64 + Math.random() * 28;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.62, t + 2.2);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 260;
      const g = ctx.createGain();
      env(g, t, 0.35, 0.16 * amp, 2.2, 0.0001);
      osc.connect(lp); lp.connect(g); g.connect(out);
      osc.start(t); osc.stop(t + 2.3);
    } else {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(48, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 1.1);
      const g = ctx.createGain();
      env(g, t, 0.06, 0.22 * amp, 1.15, 0.0001);
      osc.connect(g); g.connect(out);
      osc.start(t); osc.stop(t + 1.2);
    }
  };

  A.playOverrideBurst = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const sweep = ctx.createOscillator();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(140, t);
    sweep.frequency.exponentialRampToValueAtTime(1880, t + 0.65);
    sweep.frequency.exponentialRampToValueAtTime(72, t + 1.9);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(620, t); bp.Q.value = 3.0;
    const sg = ctx.createGain();
    env(sg, t, 0.02, 0.42, 1.9, 0.0001);
    sweep.connect(bp); bp.connect(sg); sg.connect(sfxBus);
    sweep.start(t); sweep.stop(t + 2.0);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, t);
    sub.frequency.exponentialRampToValueAtTime(26, t + 2.2);
    const bg = ctx.createGain();
    env(bg, t, 0.03, 0.52, 2.2, 0.0001);
    sub.connect(bg); bg.connect(sfxBus);
    sub.start(t); sub.stop(t + 2.3);
  };

  A.playStabilizerPulse = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    // Lush harmonic chord wave (C5-E5-G5-B5-C6) + clean resonant sub bloom
    [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq * 0.5, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.35 + i * 0.05);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400;
      const g = ctx.createGain();
      env(g, t, 0.04, 0.14, 2.4, 0.0001);
      o.connect(lp); lp.connect(g); g.connect(sfxBus);
      o.start(t); o.stop(t + 2.6);
    });
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + 1.8);
    const bg = ctx.createGain();
    env(bg, t, 0.02, 0.42, 1.8, 0.0001);
    sub.connect(bg); bg.connect(sfxBus);
    sub.start(t); sub.stop(t + 1.9);
  };

  A.playStabilizerBeam = function (pitch) {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    const p = pitch || 1;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1250 * p, t);
    o.frequency.exponentialRampToValueAtTime(220 * p, t + 0.48);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.setValueAtTime(1400 * p, t); bp.Q.value = 2.6;
    const g = ctx.createGain();
    env(g, t, 0.008, 0.24, 0.52, 0.0001);
    o.connect(bp); bp.connect(g); g.connect(sfxBus);
    o.start(t); o.stop(t + 0.55);
    const ch = ctx.createOscillator();
    ch.type = 'sine';
    ch.frequency.setValueAtTime(784 * p, t);
    const cg = ctx.createGain();
    env(cg, t, 0.01, 0.14, 0.45, 0.0001);
    ch.connect(cg); cg.connect(sfxBus);
    ch.start(t); ch.stop(t + 0.48);
  };

  A.playDoorUnlock = function () {
    if (!ctx || A.still) return;
    const t = ctx.currentTime;
    [340, 210, 520].forEach((f, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 2 ? 'triangle' : 'square';
      o.frequency.setValueAtTime(f, t + idx * 0.085);
      o.frequency.exponentialRampToValueAtTime(f * 0.6, t + idx * 0.085 + 0.07);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      const g = ctx.createGain();
      env(g, t + idx * 0.085, 0.003, idx === 2 ? 0.2 : 0.16, 0.09, 0.0001);
      o.connect(lp); lp.connect(g); g.connect(sfxBus);
      o.start(t + idx * 0.085); o.stop(t + idx * 0.085 + 0.11);
    });
  };
})();
