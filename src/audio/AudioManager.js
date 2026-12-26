import { SOUNDTRACKS, midiToHz } from './SoundtrackDefs.js';

/**
 * Multi-layer Web Audio API soundtrack, spatial SFX, vehicle engine & biome ambience engine (TASK 16).
 * Features:
 * - Dedicated Master, Music (with crossfade/duck bus), SFX, Weapon, Environment, and UI buses.
 * - Indoor/outdoor dynamic lowpass acoustics filter.
 * - Stereo spatial panning + distance attenuation with active-voice cap for mobile safety.
 * - Continuous RPM-modulated vehicle engine loop, surface-aware footsteps, distant gunfire tails,
 *   weapon switch/reload/empty/impact cues, and biome ambience transitions.
 * - Sample-accurate lookahead scheduler running 4 procedural tracks + optional custom MP3/OGG.
 */
export class AudioManager {
  constructor(
    initialMaster = 0.75,
    initialMuted = false,
    initialMusic = 0.55,
    initialSfx = 0.85,
    initialWeapon = 0.9,
    initialEnv = 0.65,
    initialUi = 0.8
  ) {
    this.volume = initialMaster;
    this.musicVolume = initialMusic;
    this.sfxVolume = initialSfx;
    this.weaponVolume = initialWeapon;
    this.environmentVolume = initialEnv;
    this.uiVolume = initialUi;
    this.muted = Boolean(initialMuted);

    this._ctx = null;
    this._masterGain = null;
    this._musicGain = null;
    this._musicDuckGain = null;
    this._sfxFilter = null;
    this._sfxGain = null;
    this._weaponGain = null;
    this._envGain = null;
    this._uiGain = null;
    this._noiseBuffer = null;

    this._lastFootstepTime = 0;
    this._activeVoices = 0;
    this._maxConcurrentVoices = 24;
    this._isIndoor = false;
    this._envKind = 'open';
    this._birdTimer = null;

    // Continuous vehicle engine nodes (pooled, 1 active at a time)
    this._engineOsc = null;
    this._engineSub = null;
    this._engineGain = null;
    this._engineFilter = null;
    this._engineActive = false;

    this._ambienceSource = null;
    this._ambienceFilter = null;
    this._ambienceGain = null;

    this._musicTimer = null;
    this._musicMode = 'NONE';
    this._musicStep = 0;
    this._nextNoteTime = 0;
    this._barCount = 0;

    // External decoded AudioBuffers (manifest overrides or local user upload)
    this._externalBuffers = new Map();
    this._activeBufferSource = null;
    this._customSongBuffer = null;
    this._customSongName = null;
    this._manifestLoaded = false;

    this._onVisibilityChange = () => {
      if (!this._ctx) return;
      if (document.hidden) {
        if (this._ctx.state === 'running') {
          this._ctx.suspend().catch(() => {});
        }
      } else if (!this.muted && this._ctx.state === 'suspended') {
        this._ctx.resume().catch(() => {});
        this._nextNoteTime = this._ctx.currentTime + 0.05;
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  _effectiveMaster() {
    return this.muted ? 0 : this.volume;
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._masterGain && this._ctx) {
      this._masterGain.gain.setTargetAtTime(this._effectiveMaster(), this._ctx.currentTime, 0.02);
    }
  }

  setMusicVolume(vol) {
    this.musicVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._musicGain && this._ctx) {
      this._musicGain.gain.setTargetAtTime(this.musicVolume, this._ctx.currentTime, 0.03);
    }
  }

  setSfxVolume(vol) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._sfxGain && this._ctx) {
      this._sfxGain.gain.setTargetAtTime(this.sfxVolume, this._ctx.currentTime, 0.02);
    }
  }

  setWeaponVolume(vol) {
    this.weaponVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._weaponGain && this._ctx) {
      this._weaponGain.gain.setTargetAtTime(this.weaponVolume, this._ctx.currentTime, 0.02);
    }
  }

  setEnvironmentVolume(vol) {
    this.environmentVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._envGain && this._ctx) {
      this._envGain.gain.setTargetAtTime(this.environmentVolume, this._ctx.currentTime, 0.04);
    }
  }

  setUiVolume(vol) {
    this.uiVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this._uiGain && this._ctx) {
      this._uiGain.gain.setTargetAtTime(this.uiVolume, this._ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this._masterGain && this._ctx) {
      this._masterGain.gain.setTargetAtTime(this._effectiveMaster(), this._ctx.currentTime, 0.02);
    }
  }

  getVolumeState() {
    return {
      master: this.volume,
      music: this.musicVolume,
      sfx: this.sfxVolume,
      weapon: this.weaponVolume,
      environment: this.environmentVolume,
      ui: this.uiVolume,
      muted: this.muted,
      indoor: this._isIndoor,
      envKind: this._envKind,
      engineActive: this._engineActive,
    };
  }

  getTrackInfo() {
    if (this._customSongBuffer && this._customSongName) {
      return {
        mode: this._musicMode,
        title: this._customSongName,
        bpm: null,
        isCustom: true,
      };
    }
    const track = SOUNDTRACKS[this._musicMode] || null;
    if (!track) {
      return { mode: this._musicMode, title: 'Stopped', bpm: null, isCustom: false };
    }
    return {
      mode: track.id,
      title: track.title,
      bpm: track.bpm,
      isCustom: this._externalBuffers.has(track.id),
    };
  }

  unlock() {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this._ctx) {
      this._ctx = new AudioCtx();
      this._masterGain = this._ctx.createGain();
      this._masterGain.gain.value = this._effectiveMaster();
      this._masterGain.connect(this._ctx.destination);

      this._musicGain = this._ctx.createGain();
      this._musicGain.gain.value = this.musicVolume;
      this._musicGain.connect(this._masterGain);

      this._musicDuckGain = this._ctx.createGain();
      this._musicDuckGain.gain.value = 1;
      this._musicDuckGain.connect(this._musicGain);

      this._sfxFilter = this._ctx.createBiquadFilter();
      this._sfxFilter.type = 'lowpass';
      this._sfxFilter.frequency.value = 18500;
      this._sfxFilter.Q.value = 0.6;
      this._sfxFilter.connect(this._masterGain);

      this._sfxGain = this._ctx.createGain();
      this._sfxGain.gain.value = this.sfxVolume;
      this._sfxGain.connect(this._sfxFilter);

      this._weaponGain = this._ctx.createGain();
      this._weaponGain.gain.value = this.weaponVolume;
      this._weaponGain.connect(this._sfxGain);

      this._envGain = this._ctx.createGain();
      this._envGain.gain.value = this.environmentVolume;
      this._envGain.connect(this._masterGain);

      this._uiGain = this._ctx.createGain();
      this._uiGain.gain.value = this.uiVolume;
      this._uiGain.connect(this._masterGain);

      this._noiseBuffer = this._createNoiseBuffer(2.0);
      this.loadManifest('./assets/audio/manifest.json').catch(() => {});
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }

    if (this._musicMode !== 'NONE') {
      this._ensureMusicPlaying();
    }
  }

  async loadManifest(url) {
    if (this._manifestLoaded || typeof fetch !== 'function') return;
    this._manifestLoaded = true;
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const manifest = await res.json();
      const tracks = manifest?.tracks || {};
      const entries = Object.entries(tracks).filter(([, src]) => Boolean(src));
      for (const [id, src] of entries) {
        try {
          const audioRes = await fetch(src);
          if (!audioRes.ok) continue;
          const arr = await audioRes.arrayBuffer();
          if (this._ctx) {
            const buf = await this._ctx.decodeAudioData(arr);
            this._externalBuffers.set(id, buf);
            if (this._musicMode === id && !this._customSongBuffer) {
              this._restartMusicPlayback();
            }
          }
        } catch {
          // Keep procedural synth fallback for this track
        }
      }
    } catch {
      // Manifest missing or offline — procedural tracks remain active
    }
  }

  async loadCustomSongFile(file) {
    if (!file) return { ok: false, reason: 'No audio file selected.' };
    this.unlock();
    if (!this._ctx) return { ok: false, reason: 'Web Audio API unavailable.' };

    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await this._ctx.decodeAudioData(arrayBuf);
      this._customSongBuffer = decoded;
      this._customSongName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Custom Song';
      if (this._musicMode !== 'NONE') {
        this._restartMusicPlayback();
      }
      return { ok: true, title: this._customSongName };
    } catch (err) {
      return { ok: false, reason: err?.message || 'Unsupported audio format.' };
    }
  }

  clearCustomSong() {
    this._customSongBuffer = null;
    this._customSongName = null;
    if (this._musicMode !== 'NONE') {
      this._restartMusicPlayback();
    }
  }

  duckMusic(targetGain = 0.35, holdSec = 0.55) {
    if (!this._musicDuckGain || !this._ctx) return;
    const t = this._ctx.currentTime;
    const g = this._musicDuckGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(targetGain, t, 0.03);
    g.setTargetAtTime(1, t + holdSec, 0.22);
  }

  /**
   * Smoothly adjusts acoustic warmth/muffling when stepping inside or outside buildings.
   */
  setIndoorAcoustics(isIndoor) {
    const next = Boolean(isIndoor);
    if (this._isIndoor === next) return;
    this._isIndoor = next;
    if (this._sfxFilter && this._ctx) {
      const cutoff = next ? 1650 : 18500;
      this._sfxFilter.frequency.setTargetAtTime(cutoff, this._ctx.currentTime, 0.14);
    }
    this._applyAmbienceTarget();
  }

  /**
   * Computes 2D/3D stereo pan [-1..1] and inverse-distance gain [0..1] relative to camera yaw.
   */
  computeSpatialParams(sourcePos, listenerPos, listenerYaw = 0, maxDist = 95) {
    if (!sourcePos || !listenerPos) return { gain: 1, pan: 0, distance: 0 };
    const dx = sourcePos.x - listenerPos.x;
    const dy = (sourcePos.y || 0) - (listenerPos.y || 0);
    const dz = sourcePos.z - listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.05) return { gain: 1, pan: 0, distance: 0 };
    const norm = Math.min(1, dist / Math.max(1, maxDist));
    const gain = Number(Math.max(0, (1 - norm) * (1 - norm * 0.35)).toFixed(3));
    // Listener right vector from yaw (matches Three.js camera facing -Z at yaw=0)
    const rightX = Math.cos(listenerYaw);
    const rightZ = -Math.sin(listenerYaw);
    const horizLen = Math.max(0.05, Math.hypot(dx, dz));
    const pan = Number(Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / horizLen)).toFixed(3));
    return { gain, pan, distance: dist };
  }

  _routeWithPan(node, destination, pan = 0) {
    if (!this._ctx || !destination) return;
    if (pan !== 0 && typeof this._ctx.createStereoPanner === 'function') {
      const panner = this._ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(destination);
    } else {
      node.connect(destination);
    }
  }

  _createNoiseBuffer(durationSec) {
    const sampleRate = this._ctx.sampleRate;
    const len = Math.floor(sampleRate * durationSec);
    const buffer = this._ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _ready() {
    return Boolean(this._ctx && this._sfxGain && !this.muted && this.volume > 0.005);
  }

  _musicReady() {
    return Boolean(
      this._ctx &&
        this._musicDuckGain &&
        !this.muted &&
        this.volume > 0.005 &&
        this.musicVolume > 0.005
    );
  }

  _reserveVoice(durationSec) {
    if (this._activeVoices >= this._maxConcurrentVoices) return false;
    this._activeVoices += 1;
    setTimeout(() => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
    }, Math.max(40, Math.round((durationSec + 0.04) * 1000)));
    return true;
  }

  setMusicTrack(mode) {
    if (this._musicMode === mode) {
      if (mode !== 'NONE' && this._ctx) this._ensureMusicPlaying();
      return;
    }
    this._musicMode = mode;
    this._musicStep = 0;
    this._barCount = 0;

    this._stopAllMusicPlayback();

    if (mode === 'NONE') {
      this.stopAmbience();
      return;
    }

    if (this._ctx) {
      this.startAmbience();
      this._ensureMusicPlaying();
    }
  }

  _stopAllMusicPlayback() {
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
    if (this._activeBufferSource) {
      try {
        this._activeBufferSource.stop();
        this._activeBufferSource.disconnect();
      } catch {
        // Already stopped
      }
      this._activeBufferSource = null;
    }
  }

  _restartMusicPlayback() {
    this._stopAllMusicPlayback();
    if (this._musicMode !== 'NONE' && this._ctx) {
      this._ensureMusicPlaying();
    }
  }

  _ensureMusicPlaying() {
    if (!this._ctx || this._musicMode === 'NONE') return;

    const now = this._ctx.currentTime;
    if (this._musicDuckGain) {
      this._musicDuckGain.gain.cancelScheduledValues(now);
      this._musicDuckGain.gain.setValueAtTime(0.08, now);
      this._musicDuckGain.gain.linearRampToValueAtTime(1.0, now + 0.3);
    }

    if (this._customSongBuffer) {
      if (this._activeBufferSource) return;
      this._playLoopingBuffer(this._customSongBuffer);
      return;
    }

    const extBuf = this._externalBuffers.get(this._musicMode);
    if (extBuf) {
      if (this._activeBufferSource) return;
      this._playLoopingBuffer(extBuf);
      return;
    }

    this._startMusicScheduler();
  }

  _playLoopingBuffer(buffer) {
    if (!this._ctx || !this._musicDuckGain) return;
    const src = this._ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(this._musicDuckGain);
    src.start(this._ctx.currentTime);
    this._activeBufferSource = src;
  }

  _startMusicScheduler() {
    if (this._musicTimer || this._musicMode === 'NONE') return;
    const track = SOUNDTRACKS[this._musicMode];
    if (!track) return;

    const stepSec = 60 / track.bpm / 4;
    const scheduleAheadSec = 0.14;
    this._nextNoteTime = this._ctx.currentTime + 0.05;

    this._musicTimer = setInterval(() => {
      if (!this._ctx || this._ctx.state !== 'running') return;
      const activeTrack = SOUNDTRACKS[this._musicMode];
      if (!activeTrack) return;

      if (this._nextNoteTime < this._ctx.currentTime - 0.25) {
        this._nextNoteTime = this._ctx.currentTime + 0.04;
      }

      while (this._nextNoteTime < this._ctx.currentTime + scheduleAheadSec) {
        if (this._musicReady()) {
          this._scheduleTrackStep(activeTrack, this._musicStep, this._nextNoteTime, stepSec);
        }
        this._nextNoteTime += stepSec;
        this._musicStep += 1;
        if (this._musicStep >= activeTrack.steps) {
          this._musicStep = 0;
          this._barCount += 1;
        }
      }
    }, 35);
  }

  _scheduleTrackStep(track, step, t, stepSec) {
    const dest = this._musicDuckGain;
    if (!dest) return;

    const chord = track.chords[step];
    if (chord) {
      const dur = stepSec * 8.1;
      for (let i = 0; i < chord.length; i += 1) {
        const osc = this._ctx.createOscillator();
        const filter = this._ctx.createBiquadFilter();
        const gain = this._ctx.createGain();
        osc.type = track.padWave;
        osc.frequency.setValueAtTime(midiToHz(chord[i]), t);
        osc.detune.setValueAtTime((i - 1.5) * 5.5, t);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(track.padCutoff, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(track.padGain, t + 0.14);
        gain.gain.setValueAtTime(track.padGain * 0.85, t + dur - 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        osc.start(t);
        osc.stop(t + dur + 0.04);
      }
    }

    const bassMidi = track.bass[step];
    if (bassMidi > 0) {
      const dur = stepSec * 1.45;
      const osc = this._ctx.createOscillator();
      const filter = this._ctx.createBiquadFilter();
      const gain = this._ctx.createGain();
      osc.type = track.bassWave;
      osc.frequency.setValueAtTime(midiToHz(bassMidi), t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(track.bassCutoff * 1.65, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, track.bassCutoff * 0.55), t + dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(track.bassGain, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }

    const arpMidi = track.arp[step];
    if (arpMidi > 0) {
      const dur = stepSec * 0.88;
      const osc = this._ctx.createOscillator();
      const gain = this._ctx.createGain();
      osc.type = track.arpWave;
      osc.frequency.setValueAtTime(midiToHz(arpMidi), t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(track.arpGain, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    const playLead = this._musicMode !== 'LOBBY' || this._barCount % 2 === 1;
    const leadMidi = playLead ? track.lead[step] : 0;
    if (leadMidi > 0) {
      const dur = stepSec * 2.1;
      const osc = this._ctx.createOscillator();
      const filter = this._ctx.createBiquadFilter();
      const gain = this._ctx.createGain();
      osc.type = track.leadWave;
      osc.frequency.setValueAtTime(midiToHz(leadMidi), t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(track.leadCutoff, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(400, track.leadCutoff * 0.45), t + dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(track.leadGain, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }

    if (track.kick[step] === 'x') {
      const osc = this._ctx.createOscillator();
      const gain = this._ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      gain.gain.setValueAtTime(0.32, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.2);
    }

    if (track.snare[step] === 'x' && this._noiseBuffer) {
      const src = this._ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const filter = this._ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1950, t);
      const gain = this._ctx.createGain();
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.15);
    }

    if (track.hat[step] === 'x' && this._noiseBuffer) {
      const src = this._ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const filter = this._ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(6800, t);
      const gain = this._ctx.createGain();
      gain.gain.setValueAtTime(step % 4 === 2 ? 0.055 : 0.03, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  _playNoise(duration, filterType, startFreq, endFreq, gainLevel, startDelay = 0, dest = null, pan = 0) {
    if (!this._ready() || !this._noiseBuffer) return;
    if (!this._reserveVoice(duration + startDelay)) return;
    const t = this._ctx.currentTime + startDelay;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = this._ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);

    const gain = this._ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    this._routeWithPan(gain, dest || this._sfxGain, pan);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _playTone(type, startFreq, endFreq, duration, gainLevel, startDelay = 0, dest = null, pan = 0) {
    if (!this._ready()) return;
    if (!this._reserveVoice(duration + startDelay)) return;
    const t = this._ctx.currentTime + startDelay;
    const osc = this._ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + duration);
    }

    const gain = this._ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(gain);
    this._routeWithPan(gain, dest || this._sfxGain, pan);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playWeaponFire(weaponId, distanceFactor = 1, spatial = null) {
    if (!this._ready()) return;
    let v = Math.min(1, distanceFactor);
    let pan = 0;
    if (spatial?.sourcePos && spatial?.listenerPos) {
      const sp = this.computeSpatialParams(
        spatial.sourcePos,
        spatial.listenerPos,
        spatial.listenerYaw ?? 0,
        spatial.maxDist ?? 110
      );
      v *= sp.gain;
      pan = sp.pan;
    }
    if (v <= 0.04) return;
    const bus = this._weaponGain || this._sfxGain;

    switch (weaponId) {
      case 'SMG':
        this._playNoise(0.075, 'bandpass', 2400, 520, 0.36 * v, 0, bus, pan);
        this._playTone('triangle', 260, 72, 0.06, 0.28 * v, 0, bus, pan);
        this._playTone('square', 980, 420, 0.025, 0.1 * v, 0, bus, pan);
        this._playNoise(0.18, 'lowpass', 900, 180, 0.11 * v, 0.04, bus, pan);
        break;
      case 'SHOTGUN':
        this._playNoise(0.28, 'lowpass', 3200, 160, 0.62 * v, 0, bus, pan);
        this._playTone('sawtooth', 155, 34, 0.22, 0.48 * v, 0, bus, pan);
        this._playTone('sine', 110, 32, 0.24, 0.42 * v, 0, bus, pan);
        this._playNoise(0.45, 'lowpass', 1100, 120, 0.2 * v, 0.08, bus, pan);
        break;
      case 'SNIPER':
        this._playNoise(0.32, 'highpass', 1900, 260, 0.58 * v, 0, bus, pan);
        this._playTone('sawtooth', 360, 44, 0.26, 0.46 * v, 0, bus, pan);
        this._playTone('sine', 140, 36, 0.22, 0.36 * v, 0, bus, pan);
        this._playNoise(0.62, 'bandpass', 1200, 180, 0.24 * v, 0.09, bus, pan);
        break;
      case 'LMG':
        this._playNoise(0.16, 'lowpass', 2400, 240, 0.5 * v, 0, bus, pan);
        this._playTone('sawtooth', 165, 42, 0.14, 0.38 * v, 0, bus, pan);
        this._playTone('square', 640, 260, 0.032, 0.12 * v, 0.02, bus, pan);
        this._playNoise(0.32, 'lowpass', 880, 130, 0.18 * v, 0.06, bus, pan);
        break;
      case 'BURST':
        this._playNoise(0.1, 'bandpass', 2900, 620, 0.42 * v, 0, bus, pan);
        this._playTone('triangle', 520, 120, 0.08, 0.3 * v, 0, bus, pan);
        this._playTone('sine', 1250, 480, 0.055, 0.16 * v, 0, bus, pan);
        break;
      case 'PISTOL':
        this._playNoise(0.1, 'bandpass', 2500, 460, 0.44 * v, 0, bus, pan);
        this._playTone('triangle', 290, 68, 0.08, 0.34 * v, 0, bus, pan);
        this._playNoise(0.22, 'lowpass', 900, 190, 0.12 * v, 0.04, bus, pan);
        break;
      case 'AR':
      default:
        this._playNoise(0.13, 'bandpass', 2100, 340, 0.46 * v, 0, bus, pan);
        this._playTone('sawtooth', 210, 56, 0.11, 0.34 * v, 0, bus, pan);
        this._playTone('square', 780, 310, 0.03, 0.11 * v, 0.02, bus, pan);
        this._playNoise(0.28, 'lowpass', 950, 160, 0.16 * v, 0.05, bus, pan);
        break;
    }

    // Distant low-end boom/echo tail for far-off firefights
    if (v < 0.48) {
      this._playNoise(0.36, 'lowpass', 620, 120, 0.22 * v, 0.07, bus, pan);
    }
  }

  playBulletImpact(surface = 'concrete', distanceFactor = 1, spatial = null) {
    if (!this._ready()) return;
    let v = Math.min(1, distanceFactor);
    let pan = 0;
    if (spatial?.sourcePos && spatial?.listenerPos) {
      const sp = this.computeSpatialParams(spatial.sourcePos, spatial.listenerPos, spatial.listenerYaw ?? 0, 55);
      v *= sp.gain;
      pan = sp.pan;
    }
    if (v <= 0.05) return;
    const bus = this._weaponGain || this._sfxGain;
    if (surface === 'metal') {
      this._playTone('triangle', 1680, 620, 0.09, 0.18 * v, 0, bus, pan);
      this._playNoise(0.05, 'highpass', 3000, 1200, 0.12 * v, 0, bus, pan);
    } else if (surface === 'flesh') {
      this._playNoise(0.055, 'lowpass', 920, 220, 0.18 * v, 0, bus, pan);
    } else {
      this._playNoise(0.065, 'bandpass', 1800, 420, 0.15 * v, 0, bus, pan);
    }
  }

  playWeaponSwitch() {
    const bus = this._weaponGain || this._sfxGain;
    this._playTone('triangle', 320, 480, 0.055, 0.11, 0, bus);
    this._playNoise(0.045, 'bandpass', 2200, 1100, 0.09, 0.04, bus);
  }

  playReload() {
    const bus = this._weaponGain || this._sfxGain;
    this._playTone('square', 420, 290, 0.05, 0.13, 0, bus);
    this._playTone('triangle', 220, 340, 0.07, 0.16, 0.22, bus);
    this._playNoise(0.06, 'bandpass', 1800, 900, 0.14, 0.44, bus);
    this._playTone('square', 680, 920, 0.06, 0.15, 0.46, bus);
  }

  playEmptyClick() {
    this._playTone('square', 750, 420, 0.035, 0.12, 0, this._weaponGain || this._sfxGain);
  }

  playHitmarker(isHeadshot = false) {
    if (isHeadshot) {
      this._playTone('sine', 1480, 1960, 0.08, 0.26, 0, this._weaponGain || this._sfxGain);
    } else {
      this._playTone('triangle', 920, 620, 0.045, 0.2, 0, this._weaponGain || this._sfxGain);
    }
  }

  playShieldBreak() {
    this.duckMusic(0.55, 0.35);
    this._playNoise(0.22, 'highpass', 2800, 800, 0.32);
    this._playTone('sine', 880, 280, 0.18, 0.22);
  }

  playElimination() {
    this.duckMusic(0.45, 0.4);
    this._playTone('triangle', 523.25, 659.25, 0.12, 0.24, 0);
    this._playTone('triangle', 659.25, 1046.5, 0.18, 0.26, 0.09);
  }

  playPickup() {
    this._playTone('sine', 520, 880, 0.09, 0.18);
  }

  playHeal() {
    this._playTone('sine', 420, 660, 0.18, 0.18, 0);
    this._playTone('sine', 660, 990, 0.22, 0.18, 0.12);
  }

  playFootstep(isSprinting = false, inWater = false, surface = 'grass', isCrouching = false) {
    if (!this._ready()) return;
    const now = performance.now();
    const interval = isCrouching ? 520 : isSprinting ? 270 : 390;
    if (now - this._lastFootstepTime < interval) return;
    this._lastFootstepTime = now;

    const vol = isCrouching ? 0.055 : isSprinting ? 0.14 : 0.09;
    if (inWater || surface === 'water') {
      this._playNoise(0.12, 'bandpass', 960, 310, Math.max(0.08, vol * 1.15));
    } else if (surface === 'metal') {
      this._playTone('triangle', 260, 120, 0.06, vol * 0.9);
      this._playNoise(0.05, 'highpass', 1800, 900, vol * 0.7);
    } else if (surface === 'concrete') {
      this._playNoise(0.05, 'bandpass', 1250, 360, vol);
    } else if (surface === 'dirt') {
      this._playNoise(0.065, 'lowpass', 720, 180, vol);
    } else {
      // grass
      this._playNoise(0.06, 'lowpass', 460, 130, vol * 0.95);
    }
  }

  playJump() {
    this._playTone('sine', 160, 290, 0.09, 0.12);
  }

  playLanding(impactSpeed = 8, surface = 'grass') {
    if (!this._ready()) return;
    const v = Math.max(0.08, Math.min(0.28, impactSpeed * 0.02));
    if (surface === 'water') {
      this._playNoise(0.22, 'bandpass', 880, 220, v);
    } else if (surface === 'metal') {
      this._playTone('triangle', 180, 75, 0.12, v);
    } else {
      this._playNoise(0.1, 'lowpass', 520, 90, v);
    }
  }

  // --- Vehicle Continuous Audio & Transitions ---
  playVehicleEnter() {
    this._playNoise(0.08, 'lowpass', 620, 180, 0.22);
    this._playTone('sawtooth', 78, 128, 0.24, 0.14, 0.08);
  }

  playVehicleExit() {
    this._playNoise(0.07, 'lowpass', 520, 140, 0.18);
  }

  playVehicleCollision(intensity = 0.6) {
    const v = Math.max(0.08, Math.min(0.45, intensity * 0.4));
    this._playNoise(0.24, 'lowpass', 1400, 110, v);
    this._playTone('sawtooth', 120, 38, 0.18, v * 0.85);
  }

  updateVehicleEngine(active, speedKmh = 0, braking = false, throttle = false) {
    if (!this._ctx || !this._sfxGain) return;
    if (!active || this.muted || this.volume <= 0.005) {
      if (this._engineActive) this.stopVehicleEngine();
      return;
    }

    if (!this._engineActive) {
      this._engineOsc = this._ctx.createOscillator();
      this._engineSub = this._ctx.createOscillator();
      this._engineFilter = this._ctx.createBiquadFilter();
      this._engineGain = this._ctx.createGain();
      this._engineOsc.type = 'sawtooth';
      this._engineSub.type = 'triangle';
      this._engineOsc.frequency.value = 52;
      this._engineSub.frequency.value = 26;
      this._engineFilter.type = 'lowpass';
      this._engineFilter.frequency.value = 240;
      this._engineGain.gain.value = 0.001;
      this._engineOsc.connect(this._engineFilter);
      this._engineSub.connect(this._engineFilter);
      this._engineFilter.connect(this._engineGain);
      this._engineGain.connect(this._sfxGain);
      this._engineOsc.start();
      this._engineSub.start();
      this._engineActive = true;
    }

    const t = this._ctx.currentTime;
    const speedNorm = Math.min(1, Math.max(0, speedKmh / 110));
    const gearMod = (speedKmh % 26) / 26; // subtle gear shift cadence
    const baseHz = 48 + speedNorm * 68 + gearMod * 18 + (throttle ? 10 : 0);
    this._engineOsc.frequency.setTargetAtTime(baseHz, t, 0.08);
    this._engineSub.frequency.setTargetAtTime(baseHz * 0.5, t, 0.08);
    this._engineFilter.frequency.setTargetAtTime(braking ? 180 : 210 + speedNorm * 420, t, 0.08);
    const targetGain = 0.055 + speedNorm * 0.055 + (throttle ? 0.025 : 0);
    this._engineGain.gain.setTargetAtTime(targetGain, t, 0.08);
  }

  stopVehicleEngine() {
    for (const node of [this._engineOsc, this._engineSub]) {
      if (node) {
        try { node.stop(); node.disconnect(); } catch {}
      }
    }
    this._engineFilter?.disconnect?.();
    this._engineGain?.disconnect?.();
    this._engineOsc = null;
    this._engineSub = null;
    this._engineFilter = null;
    this._engineGain = null;
    this._engineActive = false;
  }

  // --- Zone, Devices, Zombies & Notifications ---
  playZoneWarning() {
    this._playTone('sawtooth', 340, 280, 0.18, 0.12, 0);
    this._playTone('sawtooth', 340, 280, 0.18, 0.12, 0.24);
  }

  playZoneCrackle() {
    this._playNoise(0.14, 'highpass', 2600, 1100, 0.09);
    this._playTone('sawtooth', 110, 88, 0.12, 0.05);
  }

  playDeviceActivate() {
    this._playTone('sine', 440, 880, 0.16, 0.18, 0);
    this._playTone('triangle', 880, 1320, 0.2, 0.16, 0.12);
  }

  playAirdropAlert() {
    this._playTone('triangle', 392, 523.25, 0.18, 0.16, 0, this._uiGain || this._sfxGain);
    this._playTone('triangle', 523.25, 659.25, 0.22, 0.18, 0.16, this._uiGain || this._sfxGain);
  }

  playZombieGroan(distanceFactor = 1, spatial = null) {
    if (!this._ready()) return;
    let v = Math.min(1, distanceFactor);
    let pan = 0;
    if (spatial?.sourcePos && spatial?.listenerPos) {
      const sp = this.computeSpatialParams(spatial.sourcePos, spatial.listenerPos, spatial.listenerYaw ?? 0, 42);
      v *= sp.gain;
      pan = sp.pan;
    }
    if (v <= 0.05) return;
    this._playTone('sawtooth', 115, 74, 0.34, 0.14 * v, 0, this._sfxGain, pan);
    this._playNoise(0.28, 'bandpass', 480, 220, 0.11 * v, 0, this._sfxGain, pan);
  }

  playZombieAttack() {
    this._playNoise(0.15, 'bandpass', 1200, 280, 0.26);
    this._playTone('sawtooth', 170, 62, 0.14, 0.22);
  }

  playCountdownBeep(finalGo = false) {
    const bus = this._uiGain || this._sfxGain;
    if (finalGo) {
      this._playTone('triangle', 880, 1320, 0.25, 0.24, 0, bus);
    } else {
      this._playTone('triangle', 520, 520, 0.1, 0.16, 0, bus);
    }
  }

  // --- UI Sound Effects Bus ---
  playUiClick() {
    this._playTone('triangle', 640, 420, 0.04, 0.12, 0, this._uiGain || this._sfxGain);
  }

  playUiSelect() {
    this._playTone('sine', 520, 760, 0.055, 0.11, 0, this._uiGain || this._sfxGain);
  }

  playInventoryAction() {
    this._playTone('triangle', 460, 680, 0.048, 0.1, 0, this._uiGain || this._sfxGain);
  }

  playNotification() {
    this._playTone('sine', 698.46, 987.77, 0.09, 0.13, 0, this._uiGain || this._sfxGain);
  }

  playMatchFound() {
    const bus = this._uiGain || this._sfxGain;
    this._playTone('triangle', 523.25, 659.25, 0.12, 0.18, 0, bus);
    this._playTone('triangle', 659.25, 880, 0.16, 0.2, 0.09, bus);
  }

  // --- Biome & Indoor Environment Ambience ---
  startAmbience() {
    if (!this._ctx || !this._envGain || !this._noiseBuffer || this._ambienceSource) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const filter = this._ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    const gain = this._ctx.createGain();
    gain.gain.value = 0.028;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this._envGain);
    src.start();

    this._ambienceSource = src;
    this._ambienceFilter = filter;
    this._ambienceGain = gain;
    this._applyAmbienceTarget();

    if (!this._birdTimer && typeof setInterval === 'function') {
      this._birdTimer = setInterval(() => {
        if (!this._ready() || this._isIndoor || this._musicMode !== 'GAMEPLAY') return;
        if (this._envKind !== 'open' && this._envKind !== 'village') return;
        if (Math.random() < 0.35) {
          this._playTone('sine', 2400 + Math.random() * 500, 3100, 0.08, 0.022, 0, this._envGain, Math.random() * 1.6 - 0.8);
          this._playTone('sine', 2900, 2200, 0.06, 0.016, 0.11, this._envGain, Math.random() * 1.6 - 0.8);
        }
      }, 4200);
    }
  }

  updateEnvironmentAmbience(envKind = 'open', isIndoor = false) {
    this._envKind = envKind;
    this.setIndoorAcoustics(isIndoor);
    this._applyAmbienceTarget();
  }

  _applyAmbienceTarget() {
    if (!this._ctx || !this._ambienceFilter || !this._ambienceGain) return;
    const t = this._ctx.currentTime;
    if (this._isIndoor) {
      this._ambienceFilter.frequency.setTargetAtTime(190, t, 0.25);
      this._ambienceGain.gain.setTargetAtTime(0.014, t, 0.25);
      return;
    }
    if (this._envKind === 'factory' || this._envKind === 'military') {
      this._ambienceFilter.frequency.setTargetAtTime(240, t, 0.25);
      this._ambienceGain.gain.setTargetAtTime(0.042, t, 0.25);
    } else if (this._envKind === 'city' || this._envKind === 'harbor') {
      this._ambienceFilter.frequency.setTargetAtTime(420, t, 0.25);
      this._ambienceGain.gain.setTargetAtTime(0.036, t, 0.25);
    } else {
      this._ambienceFilter.frequency.setTargetAtTime(340, t, 0.25);
      this._ambienceGain.gain.setTargetAtTime(0.028, t, 0.25);
    }
  }

  stopAmbience() {
    if (this._birdTimer) {
      clearInterval(this._birdTimer);
      this._birdTimer = null;
    }
    if (this._ambienceSource) {
      try {
        this._ambienceSource.stop();
        this._ambienceSource.disconnect();
      } catch {
        // Already stopped
      }
      this._ambienceSource = null;
    }
    this._ambienceFilter = null;
    this._ambienceGain = null;
  }

  playVictory() {
    this.duckMusic(0.2, 1.2);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._playTone('triangle', n, n, 0.3, 0.25, idx * 0.12, this._uiGain || this._sfxGain);
      this._playTone('sine', n * 0.5, n * 0.5, 0.42, 0.14, idx * 0.12, this._uiGain || this._sfxGain);
    });
  }

  playDefeat() {
    this.duckMusic(0.2, 1.2);
    const notes = [329.63, 293.66, 261.63, 220.0];
    notes.forEach((n, idx) => {
      this._playTone('sawtooth', n, n * 0.94, 0.34, 0.16, idx * 0.16, this._uiGain || this._sfxGain);
    });
  }

  dispose() {
    this.stopVehicleEngine();
    this._stopAllMusicPlayback();
    this.stopAmbience();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this._ctx) {
      this._ctx.close().catch(() => {});
      this._ctx = null;
      this._masterGain = null;
      this._musicGain = null;
      this._musicDuckGain = null;
      this._sfxFilter = null;
      this._sfxGain = null;
      this._weaponGain = null;
      this._envGain = null;
      this._uiGain = null;
      this._noiseBuffer = null;
    }
  }
}
