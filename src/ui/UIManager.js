import { GameState } from '../core/GameState.js';
import { WeaponDefs } from '../weapons/WeaponDefs.js';
import { MinimapRenderer } from './MinimapRenderer.js';

/**
 * Manages DOM screens, Battle Royale HUD, minimap, killfeed, settings, and results.
 */
export class UIManager {
  constructor(quality) {
    this.quality = quality;
    this.touchOverride = quality.settings?.touchOverride || 'auto';

    this.elements = {
      canvas: document.getElementById('game-canvas'),
      loadingScreen: document.getElementById('screen-loading'),
      loadingBar: document.getElementById('loading-bar'),
      loadingStatus: document.getElementById('loading-status'),
      menuScreen: document.getElementById('screen-menu'),
      lobbyScreen: document.getElementById('screen-lobby'),
      lobbyRoster: document.getElementById('lobby-roster'),
      lobbyCountdown: document.getElementById('lobby-countdown'),
      settingsScreen: document.getElementById('screen-settings'),
      pauseScreen: document.getElementById('screen-pause'),
      resultsScreen: document.getElementById('screen-results'),
      resultsTag: document.getElementById('results-tag'),
      resultsTitle: document.getElementById('results-title'),
      resultsSubtitle: document.getElementById('results-subtitle'),
      statRank: document.getElementById('stat-rank'),
      statKills: document.getElementById('stat-kills'),
      statDamage: document.getElementById('stat-damage'),
      statTime: document.getElementById('stat-time'),
      errorScreen: document.getElementById('screen-error'),
      errorMessage: document.getElementById('error-message'),
      hud: document.getElementById('hud'),
      damageVignette: document.getElementById('damage-vignette'),
      stormVignette: document.getElementById('storm-vignette'),
      minimapCanvas: document.getElementById('minimap-canvas'),
      zoneBanner: document.getElementById('zone-banner'),
      zoneStatus: document.getElementById('zone-status'),
      zoneTimer: document.getElementById('zone-timer'),
      hudAlive: document.getElementById('hud-alive'),
      hudKills: document.getElementById('hud-kills'),
      hudMoveStatus: document.getElementById('hud-move-status'),
      hudCamera: document.getElementById('hud-camera'),
      hudFps: document.getElementById('hud-fps'),
      killfeed: document.getElementById('killfeed'),
      deployBanner: document.getElementById('deploy-banner'),
      elimToast: document.getElementById('elim-toast'),
      hitmarker: document.getElementById('hitmarker'),
      actionProgress: document.getElementById('action-progress'),
      actionProgressLabel: document.getElementById('action-progress-label'),
      actionProgressFill: document.getElementById('action-progress-fill'),
      lootPrompt: document.getElementById('loot-prompt'),
      barShield: document.getElementById('bar-shield'),
      barHealth: document.getElementById('bar-health'),
      valShield: document.getElementById('val-shield'),
      valHealth: document.getElementById('val-health'),
      hudMedkits: document.getElementById('hud-medkits'),
      hudShields: document.getElementById('hud-shields'),
      slotBtn0: document.getElementById('slot-btn-0'),
      slotBtn1: document.getElementById('slot-btn-1'),
      slotName0: document.getElementById('slot-name-0'),
      slotName1: document.getElementById('slot-name-1'),
      slotAmmo0: document.getElementById('slot-ammo-0'),
      slotAmmo1: document.getElementById('slot-ammo-1'),
      btnUseMedkit: document.getElementById('btn-use-medkit'),
      btnUseShield: document.getElementById('btn-use-shield'),
      pointerHint: document.getElementById('hud-pointer-hint'),
      touchControls: document.getElementById('touch-controls'),
      joystickZone: document.getElementById('joystick-zone'),
      joystickBase: document.getElementById('joystick-base'),
      joystickKnob: document.getElementById('joystick-knob'),
      cameraDragZone: document.getElementById('camera-drag-zone'),
      touchFireBtn: document.getElementById('btn-touch-fire'),
      touchAimBtn: document.getElementById('btn-touch-aim'),
      touchReloadBtn: document.getElementById('btn-touch-reload'),
      touchJumpBtn: document.getElementById('btn-touch-jump'),
      touchSprintBtn: document.getElementById('btn-touch-sprint'),
      touchCamBtn: document.getElementById('btn-touch-cam'),
      btnPlay: document.getElementById('btn-play'),
      btnSettings: document.getElementById('btn-settings'),
      btnLobbyLaunch: document.getElementById('btn-lobby-launch'),
      btnLobbyCancel: document.getElementById('btn-lobby-cancel'),
      btnSettingsClose: document.getElementById('btn-settings-close'),
      btnPauseSettings: document.getElementById('btn-pause-settings'),
      btnResume: document.getElementById('btn-resume'),
      btnRestart: document.getElementById('btn-restart'),
      btnQuitMenu: document.getElementById('btn-quit-menu'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnResultsMenu: document.getElementById('btn-results-menu'),
      btnHudMute: document.getElementById('btn-hud-mute'),
      btnHudPause: document.getElementById('btn-hud-pause'),
      btnReload: document.getElementById('btn-reload'),
      settingQuality: document.getElementById('setting-quality'),
      settingMouseSens: document.getElementById('setting-mouse-sens'),
      settingTouchSens: document.getElementById('setting-touch-sens'),
      settingTpsDist: document.getElementById('setting-tps-distance'),
      settingVolume: document.getElementById('setting-volume'),
      settingMuted: document.getElementById('setting-muted'),
      settingAutoloot: document.getElementById('setting-autoloot'),
      settingTouchHud: document.getElementById('setting-touch-hud'),
    };

    this.minimap = new MinimapRenderer(this.elements.minimapCanvas);

    this._lastHudUpdate = 0;
    this._fpsFrames = 0;
    this._fpsElapsed = 0;
    this._currentFps = 60;
    this._hitmarkerTimer = 0;
    this._damageFlashTimer = 0;
    this._elimToastTimer = 0;
    this._settingsReturnScreen = null;
  }

  bindActions(handlers) {
    const clickWrap = (fn) => () => {
      handlers.onUiClick?.();
      fn?.();
    };

    this.elements.btnPlay?.addEventListener('click', clickWrap(handlers.onEnterLobby));
    this.elements.btnLobbyLaunch?.addEventListener('click', clickWrap(handlers.onLaunchNow));
    this.elements.btnLobbyCancel?.addEventListener('click', clickWrap(handlers.onCancelLobby));
    this.elements.btnResume?.addEventListener('click', clickWrap(handlers.onResume));
    this.elements.btnRestart?.addEventListener('click', clickWrap(handlers.onRestart));
    this.elements.btnQuitMenu?.addEventListener('click', clickWrap(handlers.onQuitToMenu));
    this.elements.btnPlayAgain?.addEventListener('click', clickWrap(handlers.onPlayAgain));
    this.elements.btnResultsMenu?.addEventListener('click', clickWrap(handlers.onQuitToMenu));
    this.elements.btnHudMute?.addEventListener('click', clickWrap(handlers.onToggleMute));
    this.elements.btnHudPause?.addEventListener('click', clickWrap(handlers.onPause));
    this.elements.btnReload?.addEventListener('click', () => window.location.reload());

    this.elements.slotBtn0?.addEventListener('click', () => handlers.onSwitchSlot?.(0));
    this.elements.slotBtn1?.addEventListener('click', () => handlers.onSwitchSlot?.(1));
    this.elements.btnUseMedkit?.addEventListener('click', () => handlers.onUseMedkit?.());
    this.elements.btnUseShield?.addEventListener('click', () => handlers.onUseShield?.());
    this.elements.lootPrompt?.addEventListener('click', () => handlers.onManualPickup?.());

    const openSettings = (from) => {
      handlers.onUiClick?.();
      this._settingsReturnScreen = from;
      this.syncSettingsControls(this.quality.settings);
      this.elements.settingsScreen?.classList.add('active');
    };

    this.elements.btnSettings?.addEventListener('click', () => openSettings('menu'));
    this.elements.btnPauseSettings?.addEventListener('click', () => openSettings('pause'));

    this.elements.btnSettingsClose?.addEventListener('click', () => {
      handlers.onUiClick?.();
      const updated = {
        qualityPreset: this.elements.settingQuality?.value || 'MEDIUM',
        mouseSensitivity: Number(this.elements.settingMouseSens?.value || 0.0022),
        mobileSensitivity: Number(this.elements.settingTouchSens?.value || 0.0042),
        tpsDistance: Number(this.elements.settingTpsDist?.value ?? 4.2),
        masterVolume: Number(this.elements.settingVolume?.value ?? 0.7),
        muted: Boolean(this.elements.settingMuted?.checked),
        autoLoot: Boolean(this.elements.settingAutoloot?.checked),
        touchOverride: this.elements.settingTouchHud?.value || 'auto',
      };
      this.touchOverride = updated.touchOverride;
      this._refreshTouchVisibility();
      this.syncMuteButton(updated.muted);
      this.elements.settingsScreen?.classList.remove('active');
      handlers.onSaveSettings?.(updated);
    });

    this.syncSettingsControls(this.quality.settings);
    this._refreshTouchVisibility();
  }

  syncSettingsControls(settings) {
    if (!settings) return;
    if (this.elements.settingQuality) this.elements.settingQuality.value = settings.qualityPreset;
    if (this.elements.settingMouseSens) this.elements.settingMouseSens.value = String(settings.mouseSensitivity);
    if (this.elements.settingTouchSens) this.elements.settingTouchSens.value = String(settings.mobileSensitivity);
    if (this.elements.settingTpsDist) this.elements.settingTpsDist.value = String(settings.tpsDistance ?? 4.2);
    if (this.elements.settingVolume) this.elements.settingVolume.value = String(settings.masterVolume);
    if (this.elements.settingMuted) this.elements.settingMuted.checked = Boolean(settings.muted);
    if (this.elements.settingAutoloot) this.elements.settingAutoloot.checked = Boolean(settings.autoLoot);
    if (this.elements.settingTouchHud) this.elements.settingTouchHud.value = settings.touchOverride || 'auto';
    this.syncMuteButton(Boolean(settings.muted));
  }

  syncMuteButton(muted) {
    if (!this.elements.btnHudMute) return;
    this.elements.btnHudMute.textContent = muted ? 'MUTE' : 'VOL';
    this.elements.btnHudMute.classList.toggle('muted', Boolean(muted));
  }

  setLoadingProgress(percent, status) {
    if (this.elements.loadingBar) {
      this.elements.loadingBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    }
    if (this.elements.loadingStatus && status) {
      this.elements.loadingStatus.textContent = status;
    }
  }

  populateLobbyRoster(callsigns) {
    if (!this.elements.lobbyRoster) return;
    this.elements.lobbyRoster.innerHTML = '';
    const human = document.createElement('div');
    human.className = 'roster-pill human';
    human.innerHTML = '<span>YOU</span><span>READY</span>';
    this.elements.lobbyRoster.appendChild(human);

    for (const name of callsigns) {
      const pill = document.createElement('div');
      pill.className = 'roster-pill';
      pill.innerHTML = `<span>${name}</span><span>AI</span>`;
      this.elements.lobbyRoster.appendChild(pill);
    }
  }

  setLobbyCountdown(seconds) {
    if (this.elements.lobbyCountdown) {
      this.elements.lobbyCountdown.textContent =
        seconds > 0 ? `DROPPING IN ${Math.ceil(seconds)}...` : 'DEPLOYING...';
    }
  }

  applyGameState(state) {
    const { loadingScreen, menuScreen, lobbyScreen, pauseScreen, resultsScreen, hud } = this.elements;

    loadingScreen?.classList.toggle('active', state === GameState.BOOT || state === GameState.LOADING);
    menuScreen?.classList.toggle('active', state === GameState.MAIN_MENU);
    lobbyScreen?.classList.toggle(
      'active',
      state === GameState.LOBBY || state === GameState.COUNTDOWN
    );
    pauseScreen?.classList.toggle('active', state === GameState.PAUSED);
    resultsScreen?.classList.toggle('active', state === GameState.RESULTS);

    const showHud = state === GameState.PLAYING || state === GameState.DEPLOYMENT;
    hud?.classList.toggle('hidden', !showHud);
    this._refreshTouchVisibility();
  }

  _refreshTouchVisibility() {
    const shouldShow =
      this.touchOverride === 'on'
        ? true
        : this.touchOverride === 'off'
          ? false
          : this.quality.isTouchDevice;

    this.elements.touchControls?.classList.toggle('hidden', !shouldShow);
    if (this.elements.pointerHint) {
      this.elements.pointerHint.classList.toggle('hidden', shouldShow);
    }
  }

  triggerHitmarker(isHeadshot = false) {
    this._hitmarkerTimer = 0.14;
    if (this.elements.hitmarker) {
      this.elements.hitmarker.classList.add('active');
      this.elements.hitmarker.classList.toggle('headshot', isHeadshot);
    }
  }

  triggerDamageFlash() {
    this._damageFlashTimer = 0.3;
    if (this.elements.damageVignette) {
      this.elements.damageVignette.style.opacity = '1';
    }
  }

  showEliminationToast(victimName) {
    this._elimToastTimer = 2.0;
    if (this.elements.elimToast) {
      this.elements.elimToast.textContent = `ELIMINATED ${victimName}`;
      this.elements.elimToast.classList.remove('hidden');
    }
  }

  addKillFeed(killer, victim, weaponShort) {
    if (!this.elements.killfeed) return;
    const item = document.createElement('div');
    item.className = 'killfeed-item';
    item.textContent = `${killer} [${weaponShort}] ${victim}`;
    this.elements.killfeed.prepend(item);

    while (this.elements.killfeed.children.length > 4) {
      this.elements.killfeed.lastChild.remove();
    }
    setTimeout(() => {
      item.remove();
    }, 5500);
  }

  clearKillFeed() {
    if (this.elements.killfeed) {
      this.elements.killfeed.innerHTML = '';
    }
  }

  showResults({ isVictory, rank, totalPlayers, kills, damage, survivalSec }) {
    if (this.elements.resultsTitle) {
      this.elements.resultsTitle.textContent = isVictory ? '#1 VICTORY ROYALE' : `#${rank} ELIMINATED`;
      this.elements.resultsTitle.classList.toggle('victory', isVictory);
      this.elements.resultsTitle.classList.toggle('eliminated', !isVictory);
    }
    if (this.elements.resultsTag) {
      this.elements.resultsTag.textContent = isVictory ? 'LAST SURVIVOR' : 'MATCH OVER';
    }
    if (this.elements.resultsSubtitle) {
      this.elements.resultsSubtitle.textContent = isVictory
        ? 'You dominated Veyron Island and claimed the Last Zone.'
        : 'Better luck next drop — review your combat report.';
    }
    if (this.elements.statRank) this.elements.statRank.textContent = `#${rank} / ${totalPlayers}`;
    if (this.elements.statKills) this.elements.statKills.textContent = String(kills);
    if (this.elements.statDamage) this.elements.statDamage.textContent = String(Math.round(damage));
    if (this.elements.statTime) {
      const m = Math.floor(survivalSec / 60);
      const s = Math.floor(survivalSec % 60);
      this.elements.statTime.textContent = `${m}:${String(s).padStart(2, '0')}`;
    }
  }

  updateHud(dt, { cameraMode, player, safeZone, aliveCount, totalPlayers, nearbyLoot, nowMs }) {
    this._fpsFrames += 1;
    this._fpsElapsed += dt;
    if (this._fpsElapsed >= 0.5) {
      this._currentFps = Math.round(this._fpsFrames / this._fpsElapsed);
      this._fpsFrames = 0;
      this._fpsElapsed = 0;
    }

    if (this._hitmarkerTimer > 0) {
      this._hitmarkerTimer -= dt;
      if (this._hitmarkerTimer <= 0) {
        this.elements.hitmarker?.classList.remove('active', 'headshot');
      }
    }

    if (this._damageFlashTimer > 0) {
      this._damageFlashTimer -= dt;
      if (this.elements.damageVignette) {
        this.elements.damageVignette.style.opacity = String(Math.max(0, this._damageFlashTimer / 0.3));
      }
    }

    if (this._elimToastTimer > 0) {
      this._elimToastTimer -= dt;
      if (this._elimToastTimer <= 0) {
        this.elements.elimToast?.classList.add('hidden');
      }
    }

    if (nowMs - this._lastHudUpdate < 70) return;
    this._lastHudUpdate = nowMs;

    if (this.elements.hudCamera) this.elements.hudCamera.textContent = cameraMode;
    if (this.elements.hudFps) this.elements.hudFps.textContent = String(this._currentFps);
    if (this.elements.hudAlive) this.elements.hudAlive.textContent = `${aliveCount}/${totalPlayers}`;

    if (player) {
      if (this.elements.hudMoveStatus) {
        let moveLabel = 'IDLE';
        if (player.isDeploying) moveLabel = 'DEPLOY';
        else if (!player.isGrounded) moveLabel = 'AIR';
        else if (player.isSprinting && player.horizontalSpeed > 0.5) moveLabel = 'SPRINT';
        else if (player.horizontalSpeed > 0.5) moveLabel = 'WALK';
        this.elements.hudMoveStatus.textContent = moveLabel;
      }
      if (this.elements.hudKills) this.elements.hudKills.textContent = String(player.kills);
      if (this.elements.barHealth) this.elements.barHealth.style.width = `${player.health}%`;
      if (this.elements.barShield) this.elements.barShield.style.width = `${player.shield}%`;
      if (this.elements.valHealth) this.elements.valHealth.textContent = String(Math.ceil(player.health));
      if (this.elements.valShield) this.elements.valShield.textContent = String(Math.ceil(player.shield));
      if (this.elements.hudMedkits) this.elements.hudMedkits.textContent = String(player.medkits);
      if (this.elements.hudShields) this.elements.hudShields.textContent = String(player.shields);

      this.elements.deployBanner?.classList.toggle('hidden', !player.isDeploying);

      // Weapons slots
      for (let i = 0; i < 2; i += 1) {
        const w = player.slots[i];
        const btn = i === 0 ? this.elements.slotBtn0 : this.elements.slotBtn1;
        const nameEl = i === 0 ? this.elements.slotName0 : this.elements.slotName1;
        const ammoEl = i === 0 ? this.elements.slotAmmo0 : this.elements.slotAmmo1;
        btn?.classList.toggle('active', player.activeSlot === i);
        if (w) {
          const def = WeaponDefs[w.id];
          if (nameEl) nameEl.textContent = def.shortName;
          if (ammoEl) ammoEl.textContent = `${w.mag}/${w.reserve}`;
        } else {
          if (nameEl) nameEl.textContent = 'EMPTY';
          if (ammoEl) ammoEl.textContent = '--';
        }
      }

      // Reload / Heal bar
      if (player.healingType) {
        const maxT = player.healingType === 'MEDKIT' ? 1.8 : 1.4;
        const pct = Math.min(100, ((maxT - player.healTimer) / maxT) * 100);
        this.elements.actionProgress?.classList.remove('hidden');
        if (this.elements.actionProgressLabel) {
          this.elements.actionProgressLabel.textContent =
            player.healingType === 'MEDKIT' ? 'APPLYING MEDKIT...' : 'CHARGING SHIELD...';
        }
        if (this.elements.actionProgressFill) {
          this.elements.actionProgressFill.style.width = `${pct}%`;
        }
      } else if (player.reloadTimer > 0 && player.activeWeapon) {
        const maxT = WeaponDefs[player.activeWeapon.id].reloadTime;
        const pct = Math.min(100, ((maxT - player.reloadTimer) / maxT) * 100);
        this.elements.actionProgress?.classList.remove('hidden');
        if (this.elements.actionProgressLabel) this.elements.actionProgressLabel.textContent = 'RELOADING...';
        if (this.elements.actionProgressFill) this.elements.actionProgressFill.style.width = `${pct}%`;
      } else {
        this.elements.actionProgress?.classList.add('hidden');
      }
    }

    // Loot prompt
    if (nearbyLoot && this.elements.lootPrompt) {
      this.elements.lootPrompt.textContent = `[E] ${nearbyLoot.label}`;
      this.elements.lootPrompt.classList.remove('hidden');
    } else {
      this.elements.lootPrompt?.classList.add('hidden');
    }

    // Safe Zone UI & Storm Vignette
    if (safeZone && player) {
      const outside = !safeZone.isInsideZone(player.position.x, player.position.z);
      if (this.elements.stormVignette) {
        this.elements.stormVignette.style.opacity = outside ? '0.85' : '0';
      }
      if (this.elements.zoneBanner) {
        this.elements.zoneBanner.classList.toggle('danger', outside || safeZone.state === 'SHRINKING');
      }
      if (this.elements.zoneStatus) {
        this.elements.zoneStatus.textContent = outside
          ? 'OUTSIDE ZONE!'
          : safeZone.state === 'SHRINKING'
            ? 'SHRINKING'
            : safeZone.state === 'FINAL'
              ? 'FINAL ZONE'
              : 'NEXT ZONE';
      }
      if (this.elements.zoneTimer) {
        const sec = Math.max(0, Math.ceil(safeZone.timer));
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        this.elements.zoneTimer.textContent = `${m}:${String(s).padStart(2, '0')}`;
      }
    }
  }

  showError(message) {
    if (this.elements.errorMessage) {
      this.elements.errorMessage.textContent = message;
    }
    this.elements.errorScreen?.classList.add('active');
    this.elements.loadingScreen?.classList.remove('active');
  }
}
