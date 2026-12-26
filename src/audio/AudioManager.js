import { SOUNDTRACKS, midiToHz } from './SoundtrackDefs.js';

/**
 * Multi-layer Web Audio API soundtrack & SFX engine for LAST ZONE V1.0.
 * Features:
 * - Separate Master, Music (with crossfade/duck bus), and SFX buses.
 * - Sample-accurate lookahead scheduler running 4 full instrumental tracks
 *   (MENU, LOBBY, GAMEPLAY, ZOMBIE) with chords, bass, arps, lead & drums.
 * - Optional external MP3/OGG override via manifest.json or local custom song upload.
 * - Visibility auto-suspend/resume and zero external CDN dependencies.
 */
export class AudioManager {
  constructor(initialMaster = 0.75, initialMuted = false, initialMusic = 0.55, initialSfx = 0.85) {
    this.volume = initialMaster;
    this.musicVolume = initialMusic;
    this.sfxVolume = initialSfx;
    this.muted = Boolean(initialMuted);

    this._ctx = null;
    this._masterGain = null;
    this._musicGain = null;
    this._musicDuckGain = null;
    this._sfxGain = null;
    this._noiseBuffer = null;
    this._lastFootstepTime = 0;

    this._ambienceSource = null;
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

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this._masterGain && this._ctx) {
      this._masterGain.gain.setTargetAtTime(this._effectiveMaster(), this._ctx.currentTime, 0.02);
    }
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

      this._sfxGain = this._ctx.createGain();
      this._sfxGain.gain.value = this.sfxVolume;
      this._sfxGain.connect(this._masterGain);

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

    // Fade in smoothly whenever playback restarts
    const now = this._ctx.currentTime;
    if (this._musicDuckGain) {
      this._musicDuckGain.gain.cancelScheduledValues(now);
      this._musicDuckGain.gain.setValueAtTime(0.08, now);
      this._musicDuckGain.gain.linearRampToValueAtTime(1.0, now + 0.3);
    }

    // Priority 1: User-uploaded custom song file
    if (this._customSongBuffer) {
      if (this._activeBufferSource) return;
      this._playLoopingBuffer(this._customSongBuffer);
      return;
    }

    // Priority 2: External manifest MP3/OGG override for this mode
    const extBuf = this._externalBuffers.get(this._musicMode);
    if (extBuf) {
      if (this._activeBufferSource) return;
      this._playLoopingBuffer(extBuf);
      return;
    }

    // Priority 3: Built-in multi-layer Web Audio synthwave song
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

    const stepSec = 60 / track.bpm / 4; // 16th-note resolution
    const scheduleAheadSec = 0.14;
    this._nextNoteTime = this._ctx.currentTime + 0.05;

    this._musicTimer = setInterval(() => {
      if (!this._ctx || this._ctx.state !== 'running') return;
      const activeTrack = SOUNDTRACKS[this._musicMode];
      if (!activeTrack) return;

      // Catch up cleanly if tab was stalled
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

    // 1. Sustained Pad Chords (every half-bar / 8 steps)
    const chord = track.chords[step];
    if (chord) {
      const dur = stepSec * 8.1;
      for (let i = 0; i < chord.length; i += 1) {
        const osc = this._ctx.createOscillator();
        const filter = this._ctx.createBiquadFilter();
        const gain = this._ctx.createGain();
        osc.type = track.padWave;
        osc.frequency.setValueAtTime(midiToHz(chord[i]), t);
        // Subtle chorus detune across chord voices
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

    // 2. Driving Bassline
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

    // 3. Arpeggio Shimmer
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

    // 4. Melody Lead (drops in on odd/even bars for evolving song structure)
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

    // 5. Drum Groove (Kick, Snare/Clap, Hi-Hat)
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
      const accent = step % 4 === 2 ? 0.055 : 0.03;
      gain.gain.setValueAtTime(accent, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  _playNoise(duration, filterType, startFreq, endFreq, gainLevel, startDelay = 0) {
    if (!this._ready() || !this._noiseBuffer) return;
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
    gain.connect(this._sfxGain);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _playTone(type, startFreq, endFreq, duration, gainLevel, startDelay = 0) {
    if (!this._ready()) return;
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
    gain.connect(this._sfxGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playWeaponFire(weaponId, distanceFactor = 1) {
    if (!this._ready() || distanceFactor <= 0.04) return;
    const v = Math.min(1, distanceFactor);

    switch (weaponId) {
      case 'SMG':
        this._playNoise(0.075, 'bandpass', 2400, 520, 0.36 * v);
        this._playTone('triangle', 260, 72, 0.06, 0.28 * v);
        this._playTone('square', 980, 420, 0.025, 0.1 * v);
        this._playNoise(0.18, 'lowpass', 900, 180, 0.11 * v, 0.04);
        break;
      case 'SHOTGUN':
        this._playNoise(0.28, 'lowpass', 3200, 160, 0.62 * v);
        this._playTone('sawtooth', 155, 34, 0.22, 0.48 * v);
        this._playTone('sine', 110, 32, 0.24, 0.42 * v);
        this._playNoise(0.45, 'lowpass', 1100, 120, 0.2 * v, 0.08);
        break;
      case 'SNIPER':
        this._playNoise(0.32, 'highpass', 1900, 260, 0.58 * v);
        this._playTone('sawtooth', 360, 44, 0.26, 0.46 * v);
        this._playTone('sine', 140, 36, 0.22, 0.36 * v);
        this._playNoise(0.62, 'bandpass', 1200, 180, 0.24 * v, 0.09);
        break;
      case 'LMG':
        // Deep heavy squad-automatic thump + metallic bolt rattle
        this._playNoise(0.16, 'lowpass', 2400, 240, 0.5 * v);
        this._playTone('sawtooth', 165, 42, 0.14, 0.38 * v);
        this._playTone('square', 640, 260, 0.032, 0.12 * v, 0.02);
        this._playNoise(0.32, 'lowpass', 880, 130, 0.18 * v, 0.06);
        break;
      case 'BURST':
        // Crisp high-tech pulse crack + tight harmonic snap
        this._playNoise(0.1, 'bandpass', 2900, 620, 0.42 * v);
        this._playTone('triangle', 520, 120, 0.08, 0.3 * v);
        this._playTone('sine', 1250, 480, 0.055, 0.16 * v);
        break;
      case 'PISTOL':
        // Sharp compact sidearm crack
        this._playNoise(0.1, 'bandpass', 2500, 460, 0.44 * v);
        this._playTone('triangle', 290, 68, 0.08, 0.34 * v);
        this._playNoise(0.22, 'lowpass', 900, 190, 0.12 * v, 0.04);
        break;
      case 'AR':
      default:
        this._playNoise(0.13, 'bandpass', 2100, 340, 0.46 * v);
        this._playTone('sawtooth', 210, 56, 0.11, 0.34 * v);
        this._playTone('square', 780, 310, 0.03, 0.11 * v, 0.02);
        this._playNoise(0.28, 'lowpass', 950, 160, 0.16 * v, 0.05);
        break;
    }
  }

  playReload() {
    this._playTone('square', 420, 290, 0.05, 0.13, 0);
    this._playTone('triangle', 220, 340, 0.07, 0.16, 0.22);
    this._playNoise(0.06, 'bandpass', 1800, 900, 0.14, 0.44);
    this._playTone('square', 680, 920, 0.06, 0.15, 0.46);
  }

  playEmptyClick() {
    this._playTone('square', 750, 420, 0.035, 0.12);
  }

  playHitmarker(isHeadshot = false) {
    if (isHeadshot) {
      this._playTone('sine', 1480, 1960, 0.08, 0.26);
    } else {
      this._playTone('triangle', 920, 620, 0.045, 0.2);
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

  playFootstep(isSprinting = false, inWater = false) {
    if (!this._ready()) return;
    const now = performance.now();
    const interval = isSprinting ? 290 : 410;
    if (now - this._lastFootstepTime < interval) return;
    this._lastFootstepTime = now;

    if (inWater) {
      this._playNoise(0.11, 'bandpass', 950, 320, 0.14);
    } else {
      this._playNoise(0.055, 'lowpass', 420, 120, isSprinting ? 0.12 : 0.08);
    }
  }

  playJump() {
    this._playTone('sine', 160, 290, 0.09, 0.12);
  }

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

  playZombieGroan(distanceFactor = 1) {
    if (!this._ready() || distanceFactor <= 0.05) return;
    const v = Math.min(1, distanceFactor);
    this._playTone('sawtooth', 115, 74, 0.34, 0.14 * v);
    this._playNoise(0.28, 'bandpass', 480, 220, 0.11 * v);
  }

  playZombieAttack() {
    this._playNoise(0.15, 'bandpass', 1200, 280, 0.26);
    this._playTone('sawtooth', 170, 62, 0.14, 0.22);
  }

  playCountdownBeep(finalGo = false) {
    if (finalGo) {
      this._playTone('triangle', 880, 1320, 0.25, 0.26);
    } else {
      this._playTone('triangle', 520, 520, 0.1, 0.18);
    }
  }

  playUiClick() {
    this._playTone('triangle', 640, 420, 0.04, 0.12);
  }

  playUiSelect() {
    this._playTone('sine', 520, 760, 0.055, 0.11);
  }

  playMatchFound() {
    this._playTone('triangle', 523.25, 659.25, 0.12, 0.18, 0);
    this._playTone('triangle', 659.25, 880, 0.16, 0.2, 0.09);
  }

  startAmbience() {
    if (!this._ctx || !this._musicGain || !this._noiseBuffer || this._ambienceSource) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const filter = this._ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    const gain = this._ctx.createGain();
    gain.gain.value = 0.024;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this._musicGain);
    src.start();

    this._ambienceSource = src;
  }

  stopAmbience() {
    if (this._ambienceSource) {
      try {
        this._ambienceSource.stop();
        this._ambienceSource.disconnect();
      } catch {
        // Already stopped
      }
      this._ambienceSource = null;
    }
  }

  playVictory() {
    this.duckMusic(0.2, 1.2);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._playTone('triangle', n, n, 0.3, 0.25, idx * 0.12);
      this._playTone('sine', n * 0.5, n * 0.5, 0.42, 0.14, idx * 0.12);
    });
  }

  playDefeat() {
    this.duckMusic(0.2, 1.2);
    const notes = [329.63, 293.66, 261.63, 220.0];
    notes.forEach((n, idx) => {
      this._playTone('sawtooth', n, n * 0.94, 0.34, 0.16, idx * 0.16);
    });
  }

  dispose() {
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
      this._sfxGain = null;
      this._noiseBuffer = null;
    }
  }
}
