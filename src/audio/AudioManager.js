/**
 * Procedural Web Audio API sound & music engine for LAST ZONE.
 * Separate Master, Music, and SFX buses with zero external CDN dependencies.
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
    this._sfxGain = null;
    this._noiseBuffer = null;
    this._lastFootstepTime = 0;

    this._ambienceSource = null;
    this._musicTimer = null;
    this._musicMode = 'NONE';
    this._musicStep = 0;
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

      this._sfxGain = this._ctx.createGain();
      this._sfxGain.gain.value = this.sfxVolume;
      this._sfxGain.connect(this._masterGain);

      this._noiseBuffer = this._createNoiseBuffer(2.0);
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }

    if (this._musicMode !== 'NONE' && !this._musicTimer) {
      this._startMusicScheduler();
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
        this._musicGain &&
        !this.muted &&
        this.volume > 0.005 &&
        this.musicVolume > 0.005
    );
  }

  setMusicTrack(mode) {
    if (this._musicMode === mode) return;
    this._musicMode = mode;
    this._musicStep = 0;

    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }

    if (mode === 'NONE') {
      this.stopAmbience();
      return;
    }

    if (this._ctx) {
      this.startAmbience();
      this._startMusicScheduler();
    }
  }

  _startMusicScheduler() {
    if (this._musicTimer || this._musicMode === 'NONE') return;

    const menuNotes = [110, 130.81, 146.83, 164.81, 146.83, 130.81, 98, 130.81];
    const lobbyNotes = [130.81, 164.81, 196.0, 164.81];
    const combatNotes = [98, 98, 116.54, 130.81, 98, 146.83, 130.81, 116.54];

    const stepMs = this._musicMode === 'GAMEPLAY' ? 380 : this._musicMode === 'LOBBY' ? 620 : 480;

    this._musicTimer = setInterval(() => {
      if (!this._musicReady() || this._ctx.state !== 'running') return;

      const t = this._ctx.currentTime;
      let freq = 110;
      let dur = 0.28;
      let gainPeak = 0.045;
      let wave = 'triangle';

      if (this._musicMode === 'MENU') {
        freq = menuNotes[this._musicStep % menuNotes.length];
        dur = 0.34;
        gainPeak = 0.05;
      } else if (this._musicMode === 'LOBBY') {
        freq = lobbyNotes[this._musicStep % lobbyNotes.length];
        dur = 0.48;
        gainPeak = 0.036;
        wave = 'sine';
      } else if (this._musicMode === 'GAMEPLAY') {
        freq = combatNotes[this._musicStep % combatNotes.length];
        dur = 0.2;
        gainPeak = 0.034;
        wave = 'sawtooth';
      }

      const osc = this._ctx.createOscillator();
      const filter = this._ctx.createBiquadFilter();
      const gain = this._ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(this._musicMode === 'GAMEPLAY' ? 420 : 620, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(gainPeak, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this._musicGain);
      osc.start(t);
      osc.stop(t + dur + 0.03);

      this._musicStep += 1;
    }, stepMs);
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
        // Rapid punch + tight suppressed crack + crisp bolt clack + light tail
        this._playNoise(0.075, 'bandpass', 2400, 520, 0.36 * v);
        this._playTone('triangle', 260, 72, 0.06, 0.28 * v);
        this._playTone('square', 980, 420, 0.025, 0.1 * v);
        this._playNoise(0.18, 'lowpass', 900, 180, 0.11 * v, 0.04);
        break;
      case 'SHOTGUN':
        // Heavy boom + wide blast crack + pump clack + deep outdoor tail
        this._playNoise(0.28, 'lowpass', 3200, 160, 0.62 * v);
        this._playTone('sawtooth', 155, 34, 0.22, 0.48 * v);
        this._playTone('sine', 110, 32, 0.24, 0.42 * v);
        this._playNoise(0.45, 'lowpass', 1100, 120, 0.2 * v, 0.08);
        break;
      case 'SNIPER':
        // High-caliber supersonic whip crack + heavy chest kick + valley canyon echo
        this._playNoise(0.32, 'highpass', 1900, 260, 0.58 * v);
        this._playTone('sawtooth', 360, 44, 0.26, 0.46 * v);
        this._playTone('sine', 140, 36, 0.22, 0.36 * v);
        this._playNoise(0.62, 'bandpass', 1200, 180, 0.24 * v, 0.09);
        break;
      case 'AR':
      default:
        // Tactical 5.56mm snap + carrier cycle + crisp open-air tail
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
    this._playNoise(0.22, 'highpass', 2800, 800, 0.32);
    this._playTone('sine', 880, 280, 0.18, 0.22);
  }

  playElimination() {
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

  startAmbience() {
    if (!this._ctx || !this._musicGain || !this._noiseBuffer || this._ambienceSource) return;
    const src = this._ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const filter = this._ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;

    const gain = this._ctx.createGain();
    gain.gain.value = 0.032;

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
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._playTone('triangle', n, n, 0.24, 0.24, idx * 0.12);
    });
  }

  dispose() {
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
    this.stopAmbience();
    if (this._ctx) {
      this._ctx.close().catch(() => {});
      this._ctx = null;
      this._masterGain = null;
      this._musicGain = null;
      this._sfxGain = null;
      this._noiseBuffer = null;
    }
  }
}
