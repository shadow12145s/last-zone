import { GameState } from '../core/GameState.js';
import { CharacterSkins, LiveEventsData, NewsFeedData } from '../core/ProfileStore.js';
import { WeaponDefs } from '../weapons/WeaponDefs.js';
import { ISLAND_CONFIG, MAP_DEFS, getRoadFactor, getTerrainHeight } from '../world/TerrainNoise.js';
import { MinimapRenderer } from './MinimapRenderer.js';
import { HudCustomizer } from './HudCustomizer.js';
import { HudAutoLayout } from './HudAutoLayout.js';
import { InventoryController } from './InventoryController.js';
import {
  getRarityCss,
  getLootDisplayInfo,
  getLootIconSvg,
  ATTACHMENT_DEFS,
} from '../world/LootDefs.js';

function getWeaponSvg(weaponId) {
  switch (weaponId) {
    case 'SNIPER':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="4" y="9" width="22" height="5" rx="1"/><rect x="26" y="7" width="24" height="6"/><rect x="50" y="9" width="28" height="2.4"/><rect x="31" y="3" width="16" height="3.2" rx="1"/><rect x="28" y="13" width="6" height="5"/></svg>';
    case 'SHOTGUN':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="6" y="9" width="22" height="5" rx="1"/><rect x="28" y="7" width="22" height="6"/><rect x="50" y="7.5" width="22" height="3"/><rect x="46" y="11" width="18" height="3"/><rect x="26" y="13" width="6" height="5"/></svg>';
    case 'LMG':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="4" y="8" width="20" height="6" rx="1"/><rect x="24" y="6" width="28" height="7"/><rect x="52" y="8.5" width="24" height="3"/><rect x="34" y="13" width="12" height="6"/><rect x="56" y="11.5" width="2.5" height="6"/></svg>';
    case 'SMG':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="14" y="8" width="14" height="5"/><rect x="28" y="6.5" width="22" height="6.5"/><rect x="50" y="8" width="14" height="3.2"/><rect x="36" y="13" width="5" height="6"/><rect x="47" y="13" width="4" height="5"/></svg>';
    case 'BURST':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="8" y="8" width="18" height="5.5"/><rect x="26" y="6.5" width="26" height="6.5"/><rect x="52" y="8.2" width="20" height="2.8"/><rect x="34" y="3.8" width="11" height="2.6"/><rect x="34" y="13" width="5" height="6"/></svg>';
    case 'PISTOL':
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="26" y="6" width="28" height="5.5" rx="1"/><rect x="30" y="11.5" width="9" height="7.5" rx="1"/><rect x="54" y="7.5" width="9" height="2.5"/></svg>';
    case 'AR':
    default:
      return '<svg viewBox="0 0 80 20" fill="currentColor"><rect x="6" y="8.5" width="19" height="5.5"/><rect x="25" y="6.5" width="25" height="6.5"/><rect x="50" y="8.5" width="22" height="2.6"/><rect x="32" y="3.6" width="9" height="2.8"/><rect x="35" y="13" width="5.5" height="6"/></svg>';
  }
}

const MODE_LABELS = Object.freeze({
  OFFLINE_SOLO: 'OFFLINE SOLO',
  TRAINING_GROUND: 'TRAINING GROUND',
  OFFLINE_ZOMBIE: 'ZOMBIE HORDE',
  ONLINE_ZOMBIE: 'ZOMBIE CO-OP',
  ONLINE_SOLO: 'ONLINE SOLO',
  ONLINE_DUO: 'ONLINE DUO',
  ONLINE_SQUAD: 'ONLINE SQUAD',
  CUSTOM_ROOM: 'CUSTOM ROOM',
});

const FIELD_TIPS = [
  'Press V or tap the Eye icon anytime to toggle TPS & FPS camera seamlessly.',
  'Activate Zone Scanner Beacons & Shield Pylons [E] across Veyron Island for storm intel & shields.',
  'In Zombie Mode, aim for glowing headshots (1.75x damage) to clear hordes before Brutes close in!',
  'Stay inside the Safe Zone ring — Storm damage escalates every phase.',
];

/**
 * Manages DOM menus, 3D Lobby HUD, Matchmaking, Armory/Shop/Events/News drawers,
 * Settings, Results, and Gameplay Battle Royale HUD.
 */
export class UIManager {
  constructor(quality, profileStore) {
    this.quality = quality;
    this.profileStore = profileStore;
    this.touchOverride = quality.settings?.touchOverride || 'auto';
    this.selectedMode = 'OFFLINE_SOLO';
    this.selectedMap = quality.settings?.selectedMap || 'VEYRON_ISLAND';

    this.elements = {
      canvas: document.getElementById('game-canvas'),
      rotateBanner: document.getElementById('rotate-banner'),
      btnRotateLock: document.getElementById('btn-rotate-lock'),
      loadingScreen: document.getElementById('screen-loading'),
      loadingBar: document.getElementById('loading-bar'),
      loadingStatus: document.getElementById('loading-status'),
      loadingPct: document.getElementById('loading-pct'),
      loadingTip: document.getElementById('loading-tip'),
      loadStepEngine: document.getElementById('load-step-engine'),
      loadStepPhysics: document.getElementById('load-step-physics'),
      loadStepIsland: document.getElementById('load-step-island'),
      loadStepNet: document.getElementById('load-step-net'),

      menuScreen: document.getElementById('screen-menu'),
      menuUsername: document.getElementById('menu-username'),
      menuSquadLeader: document.getElementById('menu-squad-leader'),
      menuNetModeTag: document.getElementById('menu-net-mode-tag'),
      menuPlayerId: document.getElementById('menu-player-id'),
      menuLevel: document.getElementById('menu-level'),
      menuXpBar: document.getElementById('menu-xp-bar'),
      menuCredits: document.getElementById('menu-credits'),
      netStatusPill: document.getElementById('net-status-pill'),
      menuSelectedMode: document.getElementById('menu-selected-mode'),
      menuMapName: document.getElementById('menu-map-name'),
      menuSelectedSkin: document.getElementById('menu-selected-skin'),

      btnProfileEdit: document.getElementById('btn-profile-edit'),
      btnPlay: document.getElementById('btn-play'),
      btnGameModes: document.getElementById('btn-game-modes'),
      btnCharacter: document.getElementById('btn-character'),
      btnInventory: document.getElementById('btn-inventory'),
      btnShop: document.getElementById('btn-shop'),
      btnEvents: document.getElementById('btn-events'),
      btnNews: document.getElementById('btn-news'),
      btnSettings: document.getElementById('btn-settings'),
      btnMenuFullscreen: document.getElementById('btn-menu-fullscreen'),
      btnMenuExit: document.getElementById('btn-menu-exit'),

      modesScreen: document.getElementById('screen-modes'),
      btnModesBack: document.getElementById('btn-modes-back'),
      btnTabOffline: document.getElementById('btn-tab-offline'),
      btnTabOnline: document.getElementById('btn-tab-online'),
      btnMapVeyron: document.getElementById('btn-map-veyron'),
      btnMapRedrock: document.getElementById('btn-map-redrock'),
      modeCardsGrid: document.getElementById('mode-cards-grid'),
      customRoomBar: document.getElementById('custom-room-bar'),
      inputRoomCode: document.getElementById('input-room-code'),
      btnJoinCustom: document.getElementById('btn-join-custom'),
      btnCreateCustom: document.getElementById('btn-create-custom'),
      modeStatusMsg: document.getElementById('mode-status-msg'),
      btnModesLaunch: document.getElementById('btn-modes-launch'),

      drawerScreen: document.getElementById('screen-drawer'),
      drawerKicker: document.getElementById('drawer-kicker'),
      drawerTitle: document.getElementById('drawer-title'),
      drawerBody: document.getElementById('drawer-body'),
      btnDrawerBack: document.getElementById('btn-drawer-back'),

      lobbyScreen: document.getElementById('screen-lobby'),
      lobbyModeTag: document.getElementById('lobby-mode-tag'),
      lobbyTitle: document.getElementById('lobby-title'),
      lobbyCodeChip: document.getElementById('lobby-code-chip'),
      lobbyCodeText: document.getElementById('lobby-code-text'),
      btnLobbyInvite: document.getElementById('btn-lobby-invite'),
      btnLobbyLeave: document.getElementById('btn-lobby-leave'),
      btnLobbySettings: document.getElementById('btn-lobby-settings'),
      btnLobbyEvents: document.getElementById('btn-lobby-events'),
      btnLobbyShop: document.getElementById('btn-lobby-shop'),
      btnLobbySlotsToggle: document.getElementById('btn-lobby-slots-toggle'),
      btnLobbyStore: document.getElementById('btn-lobby-store'),
      btnLobbyLooks: document.getElementById('btn-lobby-looks'),
      btnLobbyGear: document.getElementById('btn-lobby-gear'),
      btnLobbyNews: document.getElementById('btn-lobby-news'),
      lobbySlotsDrawer: document.getElementById('lobby-slots-drawer'),
      lobbyDrawerClose: document.getElementById('lobby-drawer-close'),
      lobbyStatusLine: document.getElementById('lobby-status-line'),
      btnLobbyTps: document.getElementById('btn-lobby-tps'),
      btnLobbyFps: document.getElementById('btn-lobby-fps'),
      lobbyPillMode: document.getElementById('lobby-pill-mode'),
      lobbyPillNet: document.getElementById('lobby-pill-net'),
      lobbySlotCount: document.getElementById('lobby-slot-count'),
      lobbyRoster: document.getElementById('lobby-roster'),
      lobbyTeamRow: document.getElementById('lobby-team-row'),
      lobbyTeamButtons: document.getElementById('lobby-team-buttons'),
      lobbyFeedback: document.getElementById('lobby-feedback'),
      btnLobbyReady: document.getElementById('btn-lobby-ready'),
      btnLobbyLaunch: document.getElementById('btn-lobby-launch'),

      matchmakingScreen: document.getElementById('screen-matchmaking'),
      mmMode: document.getElementById('mm-mode'),
      mmPlayers: document.getElementById('mm-players'),
      mmStatus: document.getElementById('mm-status'),
      mmTimer: document.getElementById('mm-timer'),
      mmFeedback: document.getElementById('mm-feedback'),
      mmMapCanvas: document.getElementById('mm-map-canvas'),
      mmOpName: document.getElementById('mm-operator-name'),
      mmOpLvl: document.getElementById('mm-operator-lvl'),
      mmTaskMatches: document.getElementById('mm-task-matches'),
      mmTaskKills: document.getElementById('mm-task-kills'),
      mmTaskWins: document.getElementById('mm-task-wins'),
      btnMmCancel: document.getElementById('btn-mm-cancel'),

      settingsScreen: document.getElementById('screen-settings'),
      pauseScreen: document.getElementById('screen-pause'),
      resultsScreen: document.getElementById('screen-results'),
      resultsTag: document.getElementById('results-tag'),
      resultsTitle: document.getElementById('results-title'),
      resultsSubtitle: document.getElementById('results-subtitle'),
      resultsReward: document.getElementById('results-reward'),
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
      hudTimer: document.getElementById('hud-timer'),
      hudTeamChip: document.getElementById('hud-team-chip'),
      hudTeam: document.getElementById('hud-team'),
      hudTeammates: document.getElementById('hud-teammates'),
      hudMoveStatus: document.getElementById('hud-move-status'),
      btnHudCamEye: document.getElementById('btn-hud-cam-eye'),
      hudCamera: document.getElementById('hud-camera'),
      hudFps: document.getElementById('hud-fps'),
      killfeed: document.getElementById('killfeed'),
      waitingBanner: document.getElementById('waiting-banner'),
      waitingBannerLabel: document.getElementById('waiting-banner-label'),
      waitingTimerSec: document.getElementById('waiting-timer-sec'),
      deployBanner: document.getElementById('deploy-banner'),
      elimToast: document.getElementById('elim-toast'),
      hitmarker: document.getElementById('hitmarker'),
      actionProgress: document.getElementById('action-progress'),
      actionProgressLabel: document.getElementById('action-progress-label'),
      actionProgressFill: document.getElementById('action-progress-fill'),
      lootPrompt: document.getElementById('loot-prompt'),
      crosshair: document.getElementById('crosshair'),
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
      slotIcon0: document.getElementById('slot-icon-0'),
      slotIcon1: document.getElementById('slot-icon-1'),
      slotAccent0: document.getElementById('slot-accent-0'),
      slotAccent1: document.getElementById('slot-accent-1'),
      slotAmmo0: document.getElementById('slot-ammo-0'),
      slotAmmo1: document.getElementById('slot-ammo-1'),
      btnHudBackpack: document.getElementById('btn-hud-backpack'),
      hudBagCount: document.getElementById('hud-bag-count'),
      btnHudDrop: document.getElementById('btn-hud-drop'),
      pickupList: document.getElementById('pickup-list'),
      backpackDrawer: document.getElementById('backpack-drawer'),
      btnBackpackClose: document.getElementById('btn-backpack-close'),
      bpGroundList: document.getElementById('bp-ground-list'),
      bpSuppliesList: document.getElementById('bp-supplies-list'),
      bpWeaponsList: document.getElementById('bp-weapons-list'),
      bpCapFill: document.getElementById('bp-cap-fill'),
      bpCapText: document.getElementById('bp-cap-text'),
      bpInspector: document.getElementById('bp-inspector'),
      btnUseMedkit: document.getElementById('btn-use-medkit'),
      btnUseShield: document.getElementById('btn-use-shield'),
      pointerHint: document.getElementById('hud-pointer-hint'),
      touchControls: document.getElementById('touch-controls'),
      joystickZone: document.getElementById('joystick-zone'),
      joystickBase: document.getElementById('joystick-base'),
      joystickKnob: document.getElementById('joystick-knob'),
      cameraDragZoneLeft: document.getElementById('camera-drag-zone-left'),
      cameraDragZone: document.getElementById('camera-drag-zone'),
      touchFireBtn: document.getElementById('btn-touch-fire'),
      touchAimBtn: document.getElementById('btn-touch-aim'),
      touchReloadBtn: document.getElementById('btn-touch-reload'),
      touchCrouchBtn: document.getElementById('btn-touch-crouch'),
      touchInteractBtn: document.getElementById('btn-touch-interact'),
      touchFragBtn: document.getElementById('btn-touch-frag'),
      touchJumpBtn: document.getElementById('btn-touch-jump'),
      touchSprintBtn: document.getElementById('btn-touch-sprint'),
      touchCamBtn: document.getElementById('btn-touch-cam'),

      btnSettingsClose: document.getElementById('btn-settings-close'),
      btnOpenHudEditor: document.getElementById('btn-open-hud-editor'),
      btnPauseHudEditor: document.getElementById('btn-pause-hud-editor'),
      hudEditToolbar: document.getElementById('hud-edit-toolbar'),
      hudEditSelectedLabel: document.getElementById('hud-edit-selected-label'),
      btnHudScaleDown: document.getElementById('btn-hud-scale-down'),
      btnHudScaleUp: document.getElementById('btn-hud-scale-up'),
      hudEditOpacity: document.getElementById('hud-edit-opacity'),
      hudRatioBadge: document.getElementById('hud-ratio-badge'),
      btnHudEditReset: document.getElementById('btn-hud-edit-reset'),
      btnHudEditDone: document.getElementById('btn-hud-edit-done'),
      btnPauseSettings: document.getElementById('btn-pause-settings'),
      btnResume: document.getElementById('btn-resume'),
      btnRestart: document.getElementById('btn-restart'),
      btnQuitMenu: document.getElementById('btn-quit-menu'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnResultsMenu: document.getElementById('btn-results-menu'),
      btnResultsSpectate: document.getElementById('btn-results-spectate'),
      spectatorBar: document.getElementById('spectator-bar'),
      spectatorName: document.getElementById('spectator-name'),
      btnSpectateNext: document.getElementById('btn-spectate-next'),
      btnSpectateExit: document.getElementById('btn-spectate-exit'),
      btnHudMute: document.getElementById('btn-hud-mute'),
      btnHudFullscreen: document.getElementById('btn-hud-fullscreen'),
      btnHudPause: document.getElementById('btn-hud-pause'),
      btnReload: document.getElementById('btn-reload'),

      settingQuality: document.getElementById('setting-quality'),
      settingMouseSens: document.getElementById('setting-mouse-sens'),
      settingTouchSens: document.getElementById('setting-touch-sens'),
      settingTpsDist: document.getElementById('setting-tps-distance'),
      settingVolume: document.getElementById('setting-volume'),
      settingMusicVol: document.getElementById('setting-music-volume'),
      settingSfxVol: document.getElementById('setting-sfx-volume'),
      settingWeaponVol: document.getElementById('setting-weapon-volume'),
      settingEnvVol: document.getElementById('setting-env-volume'),
      settingUiVol: document.getElementById('setting-ui-volume'),
      settingMuted: document.getElementById('setting-muted'),
      settingAutoloot: document.getElementById('setting-autoloot'),
      settingTouchHud: document.getElementById('setting-touch-hud'),
      settingAimAssist: document.getElementById('setting-aim-assist'),
      settingHudLayout: document.getElementById('setting-hud-layout'),
      settingHudScale: document.getElementById('setting-hud-scale'),
      settingHudOpacity: document.getElementById('setting-hud-opacity'),
      settingCrosshairStyle: document.getElementById('setting-crosshair-style'),
      settingCrosshairColor: document.getElementById('setting-crosshair-color'),
      settingServerUrl: document.getElementById('setting-server-url'),
      settingNowPlaying: document.getElementById('setting-now-playing'),
      settingCustomSongInput: document.getElementById('setting-custom-song-input'),
      btnClearCustomSong: document.getElementById('btn-clear-custom-song'),
      modesMapLabel: document.getElementById('modes-map-label'),
      lobbyPillMap: document.getElementById('lobby-pill-map'),
      mmMapLabel: document.getElementById('mm-map-label'),
      mmRadarPin: document.getElementById('mm-radar-pin'),
      valSettingMouseSens: document.getElementById('val-setting-mouse-sens'),
      valSettingTouchSens: document.getElementById('val-setting-touch-sens'),
      valSettingTpsDist: document.getElementById('val-setting-tps-distance'),
      valSettingVolume: document.getElementById('val-setting-volume'),
      valSettingMusicVol: document.getElementById('val-setting-music-volume'),
      valSettingSfxVol: document.getElementById('val-setting-sfx-volume'),
      valSettingWeaponVol: document.getElementById('val-setting-weapon-volume'),
      valSettingEnvVol: document.getElementById('val-setting-env-volume'),
      valSettingUiVol: document.getElementById('val-setting-ui-volume'),
      valSettingHudScale: document.getElementById('val-setting-hud-scale'),
      valSettingHudOpacity: document.getElementById('val-setting-hud-opacity'),
    };

    this.minimap = new MinimapRenderer(this.elements.minimapCanvas);
    this.hudCustomizer = new HudCustomizer(
      this.elements.hud,
      {
        toolbar: this.elements.hudEditToolbar,
        label: this.elements.hudEditSelectedLabel,
        btnScaleDown: this.elements.btnHudScaleDown,
        btnScaleUp: this.elements.btnHudScaleUp,
        opacityInput: this.elements.hudEditOpacity,
        btnReset: this.elements.btnHudEditReset,
        btnDone: this.elements.btnHudEditDone,
        onOpacityChange: (val) => {
          if (this.elements.settingHudOpacity) this.elements.settingHudOpacity.value = String(val);
        },
        onActiveChange: (editing) => {
          this._handlers.onHudEditActiveChange?.(editing);
        },
      },
      (positions) => {
        const opacity = Number(this.elements.hudEditOpacity?.value ?? this.quality.settings?.hudOpacity ?? 1);
        this._handlers.onSaveHudPositions?.(positions, opacity);
      }
    );
    this.hudCustomizer.init(quality.settings?.hudCustomPositions || {});
    this.hudAutoLayout = new HudAutoLayout(this.elements.hud, {
      badgeEl: this.elements.hudRatioBadge,
      onLayoutChange: () => this.hudCustomizer?.reclampAll(),
    });
    this.hudAutoLayout.start();
    this.inventoryController = new InventoryController(
      {
        drawer: this.elements.backpackDrawer,
        groundList: this.elements.bpGroundList,
        suppliesList: this.elements.bpSuppliesList,
        weaponsList: this.elements.bpWeaponsList,
        capFill: this.elements.bpCapFill,
        capText: this.elements.bpCapText,
        inspector: this.elements.bpInspector,
      },
      {
        onUiClick: () => this._handlers.onUiClick?.(),
        onSwitchSlot: (idx) => this._handlers.onSwitchSlot?.(idx),
        onSwapSlots: () => this._handlers.onSwapWeaponSlots?.(),
        onReloadSlot: (idx) => this._handlers.onReloadWeaponSlot?.(idx),
        onDropWeapon: (idx) => this._handlers.onDropWeapon?.(idx),
        onDetachAttachment: (slotIdx, attSlot) => this._handlers.onDetachAttachment?.(slotIdx, attSlot),
        onUseSupply: (type) => this._handlers.onUseSupply?.(type),
        onDropSupply: (type) => this._handlers.onDropSupply?.(type),
        onPickupItemById: (id) => this._handlers.onPickupItemById?.(id),
      },
      getWeaponSvg
    );
    this._bakeMatchmakingRadarMap();
    this._mmSearchStartedAt = 0;
    this._lastHudUpdate = 0;
    this._lastPickupKey = '';
    this._lastBackpackKey = '';
    this._lastMatesKey = '';
    this._lastSlotIcons = ['', ''];
    this._fpsFrames = 0;
    this._fpsElapsed = 0;
    this._currentFps = 60;
    this._hitmarkerTimer = 0;
    this._damageFlashTimer = 0;
    this._elimToastTimer = 0;
    this._handlers = {};
  }

  bindActions(handlers) {
    this._handlers = handlers;
    const clickWrap = (fn) => () => {
      handlers.onUiClick?.();
      fn?.();
    };

    this.elements.btnPlay?.addEventListener('click', clickWrap(handlers.onOpenPlayMenu));
    this.elements.btnRotateLock?.addEventListener('click', () => {
      handlers.onUiClick?.();
      document.documentElement.requestFullscreen?.().catch(() => {});
      window.screen?.orientation?.lock?.('landscape').catch(() => {});
      this.elements.rotateBanner?.classList.add('dismissed');
    });
    this.elements.btnGameModes?.addEventListener('click', clickWrap(handlers.onOpenModeSelection));
    this.elements.btnModesBack?.addEventListener('click', clickWrap(handlers.onBackToMenu));
    this.elements.btnModesLaunch?.addEventListener('click', clickWrap(() => handlers.onLaunchSelectedMode?.(this.selectedMode)));
    this.elements.btnCreateCustom?.addEventListener('click', clickWrap(handlers.onCreateCustomRoom));
    this.elements.btnJoinCustom?.addEventListener(
      'click',
      clickWrap(() => handlers.onJoinCustomRoom?.(this.elements.inputRoomCode?.value || ''))
    );

    this._soloIsOnline = false;

    this.elements.btnTabOffline?.addEventListener('click', () => {
      handlers.onUiClick?.();
      this._soloIsOnline = false;
      this.elements.btnTabOffline.classList.add('active');
      this.elements.btnTabOnline?.classList.remove('active');
      if (this.selectedMode === 'ONLINE_SOLO') this.setSelectedMode('OFFLINE_SOLO');
      if (this.selectedMode === 'ONLINE_ZOMBIE') this.setSelectedMode('OFFLINE_ZOMBIE');
    });

    this.elements.btnTabOnline?.addEventListener('click', () => {
      handlers.onUiClick?.();
      this._soloIsOnline = true;
      this.elements.btnTabOnline.classList.add('active');
      this.elements.btnTabOffline?.classList.remove('active');
      if (this.selectedMode === 'OFFLINE_SOLO') this.setSelectedMode('ONLINE_SOLO');
      if (this.selectedMode === 'OFFLINE_ZOMBIE') this.setSelectedMode('ONLINE_ZOMBIE');
    });

    const selectMap = (mapId) => {
      (handlers.onUiSelect || handlers.onUiClick)?.();
      this.setSelectedMap(mapId);
      handlers.onMapChanged?.(mapId);
    };
    this.elements.btnMapVeyron?.addEventListener('click', () => selectMap('VEYRON_ISLAND'));
    this.elements.btnMapRedrock?.addEventListener('click', () => selectMap('REDROCK_CANYON'));

    const openHudEditor = () => {
      handlers.onUiClick?.();
      this.elements.settingsScreen?.classList.remove('active');
      this.hudCustomizer.open();
    };
    this.elements.btnOpenHudEditor?.addEventListener('click', openHudEditor);
    this.elements.btnPauseHudEditor?.addEventListener('click', openHudEditor);

    this.elements.modeCardsGrid?.querySelectorAll('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        (handlers.onUiSelect || handlers.onUiClick)?.();
        let mode = card.getAttribute('data-mode') || 'SOLO';
        if (mode === 'SOLO') {
          mode = this._soloIsOnline ? 'ONLINE_SOLO' : 'OFFLINE_SOLO';
        } else if (mode === 'ZOMBIE') {
          mode = this._soloIsOnline ? 'ONLINE_ZOMBIE' : 'OFFLINE_ZOMBIE';
        }
        this.setSelectedMode(mode);
      });
    });

    this.elements.btnCharacter?.addEventListener('click', clickWrap(() => this.openDrawer('CHARACTER')));
    this.elements.btnInventory?.addEventListener('click', clickWrap(() => this.openDrawer('INVENTORY')));
    this.elements.btnShop?.addEventListener('click', clickWrap(() => this.openDrawer('SHOP')));
    this.elements.btnEvents?.addEventListener('click', clickWrap(() => this.openDrawer('EVENTS')));
    this.elements.btnNews?.addEventListener('click', clickWrap(() => this.openDrawer('NEWS')));
    this.elements.btnProfileEdit?.addEventListener('click', clickWrap(() => this.openDrawer('PROFILE')));
    this.elements.btnDrawerBack?.addEventListener('click', clickWrap(() => this.closeDrawer()));
    this.elements.btnMenuExit?.addEventListener('click', clickWrap(handlers.onResetMenuView));

    this.elements.btnLobbyReady?.addEventListener('click', clickWrap(handlers.onToggleReady));
    this.elements.btnLobbyLaunch?.addEventListener('click', clickWrap(handlers.onStartLobbyMatch));
    this.elements.btnLobbyLeave?.addEventListener('click', clickWrap(handlers.onLeaveLobby));
    this.elements.btnLobbyInvite?.addEventListener('click', clickWrap(handlers.onCopyInvite));
    this.elements.btnLobbySettings?.addEventListener('click', () => {
      handlers.onUiClick?.();
      this.syncSettingsControls(this.quality.settings);
      this.elements.settingsScreen?.classList.add('active');
    });
    this.elements.btnLobbyEvents?.addEventListener('click', clickWrap(() => this.openDrawer('EVENTS')));
    this.elements.btnLobbyShop?.addEventListener('click', clickWrap(() => this.openDrawer('SHOP')));
    this.elements.btnLobbyStore?.addEventListener('click', clickWrap(() => this.openDrawer('SHOP')));
    this.elements.btnLobbyLooks?.addEventListener('click', clickWrap(() => this.openDrawer('CHARACTER')));
    this.elements.btnLobbyGear?.addEventListener('click', clickWrap(() => this.openDrawer('INVENTORY')));
    this.elements.btnLobbyNews?.addEventListener('click', clickWrap(() => this.openDrawer('NEWS')));

    const toggleSlotsDrawer = () => {
      handlers.onUiClick?.();
      const hidden = this.elements.lobbySlotsDrawer?.classList.toggle('hidden');
      this.elements.btnLobbySlotsToggle?.classList.toggle('active', !hidden);
    };
    this.elements.btnLobbySlotsToggle?.addEventListener('click', toggleSlotsDrawer);
    this.elements.lobbyDrawerClose?.addEventListener('click', toggleSlotsDrawer);

    this.elements.btnLobbyTps?.addEventListener('click', () => {
      handlers.onUiClick?.();
      handlers.onSetCameraMode?.('TPS');
      this.elements.btnLobbyTps.classList.add('active');
      this.elements.btnLobbyFps?.classList.remove('active');
    });
    this.elements.btnLobbyFps?.addEventListener('click', () => {
      handlers.onUiClick?.();
      handlers.onSetCameraMode?.('FPS');
      this.elements.btnLobbyFps.classList.add('active');
      this.elements.btnLobbyTps?.classList.remove('active');
    });

    this.elements.btnMmCancel?.addEventListener('click', clickWrap(handlers.onCancelMatchmaking));

    this.elements.btnResume?.addEventListener('click', clickWrap(handlers.onResume));
    this.elements.btnRestart?.addEventListener('click', clickWrap(handlers.onRestart));
    this.elements.btnQuitMenu?.addEventListener('click', clickWrap(handlers.onQuitToMenu));
    this.elements.btnPlayAgain?.addEventListener('click', clickWrap(handlers.onPlayAgain));
    this.elements.btnResultsMenu?.addEventListener('click', clickWrap(handlers.onQuitToMenu));
    this.elements.btnResultsSpectate?.addEventListener('click', clickWrap(handlers.onStartSpectate));
    this.elements.btnSpectateNext?.addEventListener('click', clickWrap(handlers.onSpectateNext));
    this.elements.btnSpectateExit?.addEventListener('click', clickWrap(handlers.onExitSpectate));
    this.elements.btnHudMute?.addEventListener('click', clickWrap(handlers.onToggleMute));
    this.elements.btnHudPause?.addEventListener('click', clickWrap(handlers.onPause));
    this.elements.btnHudCamEye?.addEventListener('click', clickWrap(handlers.onToggleCamera));
    const toggleFullscreen = () => {
      handlers.onUiClick?.();
      if (handlers.onToggleFullscreen) {
        handlers.onToggleFullscreen();
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    this.elements.btnMenuFullscreen?.addEventListener('click', toggleFullscreen);
    this.elements.btnHudFullscreen?.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      const isFs = Boolean(document.fullscreenElement);
      this.elements.btnMenuFullscreen?.classList.toggle('active', isFs);
      this.elements.btnHudFullscreen?.classList.toggle('active', isFs);
    });
    this.elements.btnReload?.addEventListener('click', () => window.location.reload());

    this.elements.slotBtn0?.addEventListener('click', () => handlers.onSwitchSlot?.(0));
    this.elements.slotBtn1?.addEventListener('click', () => handlers.onSwitchSlot?.(1));
    this.elements.btnHudBackpack?.addEventListener('click', clickWrap(handlers.onToggleBackpack));
    this.elements.btnBackpackClose?.addEventListener('click', clickWrap(handlers.onToggleBackpack));
    this.elements.btnHudDrop?.addEventListener('click', clickWrap(() => handlers.onDropWeapon?.()));
    this.elements.btnUseMedkit?.addEventListener('click', () => handlers.onUseMedkit?.());
    this.elements.btnUseShield?.addEventListener('click', () => handlers.onUseShield?.());
    this.elements.lootPrompt?.addEventListener('click', () => handlers.onManualPickup?.());

    const openSettings = () => {
      handlers.onUiClick?.();
      this.syncSettingsControls(this.quality.settings);
      this.elements.settingsScreen?.classList.add('active');
    };
    this.elements.btnSettings?.addEventListener('click', openSettings);
    this.elements.btnPauseSettings?.addEventListener('click', openSettings);

    this.elements.settingCustomSongInput?.addEventListener('change', async (e) => {
      const file = e.target?.files?.[0];
      if (!file) return;
      handlers.onUiClick?.();
      await handlers.onImportCustomSong?.(file);
      e.target.value = '';
    });
    this.elements.btnClearCustomSong?.addEventListener('click', () => {
      handlers.onUiClick?.();
      handlers.onClearCustomSong?.();
    });

    const sliderBindings = [
      [this.elements.settingMouseSens, () => this._updateSettingReadouts()],
      [this.elements.settingTouchSens, () => this._updateSettingReadouts()],
      [this.elements.settingTpsDist, () => this._updateSettingReadouts()],
      [this.elements.settingVolume, () => this._updateSettingReadouts()],
      [this.elements.settingMusicVol, () => this._updateSettingReadouts()],
      [this.elements.settingSfxVol, () => this._updateSettingReadouts()],
      [this.elements.settingWeaponVol, () => this._updateSettingReadouts()],
      [this.elements.settingEnvVol, () => this._updateSettingReadouts()],
      [this.elements.settingUiVol, () => this._updateSettingReadouts()],
      [this.elements.settingHudScale, () => this._updateSettingReadouts()],
      [this.elements.settingHudOpacity, () => this._updateSettingReadouts()],
    ];
    for (const [el, fn] of sliderBindings) {
      el?.addEventListener('input', fn);
    }

    this.elements.btnSettingsClose?.addEventListener('click', () => {
      handlers.onUiClick?.();
      const updated = {
        qualityPreset: this.elements.settingQuality?.value || 'MEDIUM',
        mouseSensitivity: Number(this.elements.settingMouseSens?.value || 0.0022),
        mobileSensitivity: Number(this.elements.settingTouchSens?.value || 0.0042),
        tpsDistance: Number(this.elements.settingTpsDist?.value ?? 4.2),
        masterVolume: Number(this.elements.settingVolume?.value ?? 0.75),
        musicVolume: Number(this.elements.settingMusicVol?.value ?? 0.55),
        sfxVolume: Number(this.elements.settingSfxVol?.value ?? 0.85),
        weaponVolume: Number(this.elements.settingWeaponVol?.value ?? 0.9),
        environmentVolume: Number(this.elements.settingEnvVol?.value ?? 0.65),
        uiVolume: Number(this.elements.settingUiVol?.value ?? 0.8),
        muted: Boolean(this.elements.settingMuted?.checked),
        autoLoot: Boolean(this.elements.settingAutoloot?.checked),
        touchOverride: this.elements.settingTouchHud?.value || 'auto',
        aimAssist: this.elements.settingAimAssist?.value || 'MEDIUM',
        hudLayout: this.elements.settingHudLayout?.value || 'DEFAULT',
        hudScale: Number(this.elements.settingHudScale?.value || 1.0),
        hudOpacity: Number(this.elements.settingHudOpacity?.value || 1.0),
        crosshairStyle: this.elements.settingCrosshairStyle?.value || 'TACTICAL',
        crosshairColor: this.elements.settingCrosshairColor?.value || '#ffffff',
        serverUrl: String(this.elements.settingServerUrl?.value || '').trim(),
      };
      this.touchOverride = updated.touchOverride;
      this.applyHudCustomization(updated);
      this._refreshTouchVisibility();
      this.syncMuteButton(updated.muted);
      this.elements.settingsScreen?.classList.remove('active');
      handlers.onSaveSettings?.(updated);
    });

    this.syncSettingsControls(this.quality.settings);
    this.applyHudCustomization(this.quality.settings);
    this.syncProfileHeader();
    this.setSelectedMap(this.selectedMap);
    this.setSelectedMode(this.selectedMode);
    this._refreshTouchVisibility();
  }

  setSelectedMap(mapId) {
    const def = MAP_DEFS[mapId] || MAP_DEFS.VEYRON_ISLAND;
    this.selectedMap = def.id;
    this.elements.btnMapVeyron?.classList.toggle('active', def.id === 'VEYRON_ISLAND');
    this.elements.btnMapRedrock?.classList.toggle('active', def.id === 'REDROCK_CANYON');
    if (this.elements.menuMapName) {
      this.elements.menuMapName.textContent = def.name;
    }
    if (this.elements.modesMapLabel) {
      this.elements.modesMapLabel.textContent = def.name;
    }
    if (this.elements.lobbyPillMap) {
      this.elements.lobbyPillMap.textContent = def.name;
    }
    if (this.elements.mmMapLabel) {
      this.elements.mmMapLabel.textContent = def.name;
    }
    if (this.elements.mmRadarPin) {
      this.elements.mmRadarPin.textContent = `${def.name} // DROP ZONE`;
    }
    this._bakeMatchmakingRadarMap();
  }

  setSelectedMode(mode) {
    this.selectedMode = mode;
    const isSolo = mode === 'OFFLINE_SOLO' || mode === 'ONLINE_SOLO';
    const isZombie = mode === 'OFFLINE_ZOMBIE' || mode === 'ONLINE_ZOMBIE';
    this.elements.modeCardsGrid?.querySelectorAll('.mode-card').forEach((card) => {
      const cardMode = card.getAttribute('data-mode');
      card.classList.toggle(
        'active',
        cardMode === mode || (cardMode === 'SOLO' && isSolo) || (cardMode === 'ZOMBIE' && isZombie)
      );
    });
    const preferOnline = mode.startsWith('ONLINE_') || mode === 'CUSTOM_ROOM';
    this.elements.btnTabOnline?.classList.toggle('active', preferOnline);
    this.elements.btnTabOffline?.classList.toggle('active', !preferOnline);

    this.elements.customRoomBar?.classList.toggle('hidden', mode !== 'CUSTOM_ROOM');
    this.setModeError('');
    if (this.elements.menuSelectedMode) {
      this.elements.menuSelectedMode.textContent = MODE_LABELS[mode] || mode;
    }
  }

  setModeError(message) {
    if (!this.elements.modeStatusMsg) return;
    if (!message) {
      this.elements.modeStatusMsg.classList.add('hidden');
      this.elements.modeStatusMsg.textContent = '';
    } else {
      this.elements.modeStatusMsg.textContent = message;
      this.elements.modeStatusMsg.classList.remove('hidden');
    }
  }

  setConnectionPill(connected, label = null) {
    const el = this.elements.netStatusPill;
    if (el) {
      el.classList.toggle('online', Boolean(connected));
      el.classList.toggle('offline', !connected);
      el.textContent = label || (connected ? 'ONLINE' : 'OFFLINE');
    }
    if (this.elements.menuNetModeTag) {
      this.elements.menuNetModeTag.textContent = connected ? 'ONLINE' : 'LOCAL';
    }
  }

  syncProfileHeader() {
    if (!this.profileStore) return;
    const d = this.profileStore.data;
    if (this.elements.menuUsername) this.elements.menuUsername.textContent = d.username;
    if (this.elements.menuSquadLeader) this.elements.menuSquadLeader.textContent = d.username;
    if (this.elements.menuPlayerId) this.elements.menuPlayerId.textContent = `ID: ${d.playerId}`;
    if (this.elements.menuLevel) this.elements.menuLevel.textContent = String(d.level);
    if (this.elements.menuCredits) this.elements.menuCredits.textContent = String(d.credits);
    if (this.elements.menuXpBar) {
      const pct = Math.min(100, (d.xp / this.profileStore.xpForNextLevel) * 100);
      this.elements.menuXpBar.style.width = `${pct.toFixed(0)}%`;
    }
    if (this.elements.menuSelectedSkin) {
      this.elements.menuSelectedSkin.textContent =
        CharacterSkins[d.selectedCharacter]?.name || d.selectedCharacter;
    }
  }

  openDrawer(kind) {
    const body = this.elements.drawerBody;
    if (!body || !this.profileStore) return;
    body.innerHTML = '';
    const d = this.profileStore.data;

    if (kind === 'PROFILE') {
      this.elements.drawerKicker.textContent = 'PLAYER DOSSIER';
      this.elements.drawerTitle.textContent = 'PROFILE';
      body.innerHTML = `
        <div class="drawer-item">
          <strong>Callsign</strong>
          <div style="display:flex;gap:8px;">
            <input id="profile-name-input" class="text-input" maxlength="16" value="${d.username}" />
            <button id="btn-save-callsign" class="btn btn-primary btn-sm" type="button">SAVE</button>
          </div>
          <small>Player ID: ${d.playerId} &bull; Level ${d.level} (${d.xp}/${this.profileStore.xpForNextLevel} XP)</small>
          <small>Matches: ${d.matchesPlayed} &bull; Wins: ${d.wins} &bull; Eliminations: ${d.kills}</small>
        </div>
      `;
      body.querySelector('#btn-save-callsign')?.addEventListener('click', () => {
        this._handlers.onUiClick?.();
        const val = body.querySelector('#profile-name-input')?.value || '';
        this.profileStore.setUsername(val);
        this.syncProfileHeader();
        this._handlers.onProfileChanged?.();
        this.closeDrawer();
      });
    } else if (kind === 'CHARACTER' || kind === 'SHOP') {
      this.elements.drawerKicker.textContent = kind === 'SHOP' ? `CREDITS: ${d.credits}` : 'OPERATOR LOADOUT';
      this.elements.drawerTitle.textContent = kind === 'SHOP' ? 'ARMORY SHOP' : 'CHARACTERS';
      const grid = document.createElement('div');
      grid.className = 'drawer-grid';
      for (const skin of Object.values(CharacterSkins)) {
        const owned = d.ownedCharacters.includes(skin.id);
        const equipped = d.selectedCharacter === skin.id;
        const card = document.createElement('div');
        card.className = `drawer-item${equipped ? ' equipped' : ''}`;
        const hex = `#${skin.armorColor.toString(16).padStart(6, '0')}`;
        const acc = `#${skin.accentColor.toString(16).padStart(6, '0')}`;
        card.innerHTML = `
          <div class="swatch-bar" style="background:linear-gradient(90deg, ${hex}, ${acc});"></div>
          <strong>${skin.name} (${skin.role})</strong>
          <small>${skin.description}</small>
          <button class="btn ${equipped ? 'btn-ghost' : 'btn-primary'} btn-sm" type="button">
            ${equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `UNLOCK (${skin.cost} CR)`}
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => {
          this._handlers.onUiClick?.();
          const res = owned
            ? { ok: this.profileStore.selectCharacter(skin.id) }
            : this.profileStore.buyCharacter(skin.id);
          if (res.ok) {
            this.syncProfileHeader();
            this._handlers.onProfileChanged?.();
            this.openDrawer(kind);
          } else {
            card.querySelector('small').textContent = res.reason || 'Insufficient credits';
          }
        });
        grid.appendChild(card);
      }
      body.appendChild(grid);
    } else if (kind === 'INVENTORY') {
      this.elements.drawerKicker.textContent = 'OWNED GEAR & PREFERRED STARTER';
      this.elements.drawerTitle.textContent = 'INVENTORY';
      const grid = document.createElement('div');
      grid.className = 'drawer-grid';
      for (const [wId, def] of Object.entries(WeaponDefs)) {
        const eq = d.preferredWeapon === wId;
        const card = document.createElement('div');
        card.className = `drawer-item${eq ? ' equipped' : ''}`;
        card.innerHTML = `
          <strong>${def.name}</strong>
          <small>Damage: ${def.damage} &bull; Mag: ${def.magSize} &bull; Range: ${def.range}m</small>
          <button class="btn ${eq ? 'btn-ghost' : 'btn-secondary'} btn-sm" type="button">
            ${eq ? 'TRAINING PRIMARY' : 'SET PRIMARY'}
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => {
          this._handlers.onUiClick?.();
          this.profileStore.setPreferredWeapon(wId);
          this.openDrawer('INVENTORY');
        });
        grid.appendChild(card);
      }
      body.appendChild(grid);
    } else if (kind === 'EVENTS') {
      this.elements.drawerKicker.textContent = 'LIVE CHALLENGES';
      this.elements.drawerTitle.textContent = 'EVENTS';
      for (const ev of LiveEventsData) {
        const el = document.createElement('div');
        el.className = 'drawer-item';
        el.innerHTML = `<span class="brand-tag">${ev.badge}</span><strong>${ev.title}</strong><small>${ev.summary}</small>`;
        body.appendChild(el);
      }
    } else if (kind === 'NEWS') {
      this.elements.drawerKicker.textContent = 'STUDIO DISPATCH';
      this.elements.drawerTitle.textContent = 'NEWS';
      for (const n of NewsFeedData) {
        const el = document.createElement('div');
        el.className = 'drawer-item';
        el.innerHTML = `<span class="brand-tag">${n.date}</span><strong>${n.title}</strong><small>${n.body}</small>`;
        body.appendChild(el);
      }
    }

    this.elements.drawerScreen?.classList.add('active');
  }

  closeTopModal() {
    if (this.elements.settingsScreen?.classList.contains('active')) {
      this.elements.settingsScreen.classList.remove('active');
      return true;
    }
    if (this.elements.drawerScreen?.classList.contains('active')) {
      this.closeDrawer();
      return true;
    }
    if (this.elements.modesScreen?.classList.contains('active')) {
      this._handlers.onBackToMenu?.();
      return true;
    }
    return false;
  }

  closeDrawer() {
    this.elements.drawerScreen?.classList.remove('active');
  }

  syncSettingsControls(settings) {
    if (!settings) return;
    if (this.elements.settingQuality) this.elements.settingQuality.value = settings.qualityPreset;
    if (this.elements.settingMouseSens) this.elements.settingMouseSens.value = String(settings.mouseSensitivity);
    if (this.elements.settingTouchSens) this.elements.settingTouchSens.value = String(settings.mobileSensitivity);
    if (this.elements.settingTpsDist) this.elements.settingTpsDist.value = String(settings.tpsDistance ?? 4.2);
    if (this.elements.settingVolume) this.elements.settingVolume.value = String(settings.masterVolume);
    if (this.elements.settingMusicVol) this.elements.settingMusicVol.value = String(settings.musicVolume ?? 0.55);
    if (this.elements.settingSfxVol) this.elements.settingSfxVol.value = String(settings.sfxVolume ?? 0.85);
    if (this.elements.settingWeaponVol) this.elements.settingWeaponVol.value = String(settings.weaponVolume ?? 0.9);
    if (this.elements.settingEnvVol) this.elements.settingEnvVol.value = String(settings.environmentVolume ?? 0.65);
    if (this.elements.settingUiVol) this.elements.settingUiVol.value = String(settings.uiVolume ?? 0.8);
    if (this.elements.settingMuted) this.elements.settingMuted.checked = Boolean(settings.muted);
    if (this.elements.settingAutoloot) this.elements.settingAutoloot.checked = Boolean(settings.autoLoot);
    if (this.elements.settingTouchHud) this.elements.settingTouchHud.value = settings.touchOverride || 'auto';
    if (this.elements.settingAimAssist) this.elements.settingAimAssist.value = settings.aimAssist || 'MEDIUM';
    if (this.elements.settingHudLayout) this.elements.settingHudLayout.value = settings.hudLayout || 'DEFAULT';
    if (this.elements.settingHudScale) this.elements.settingHudScale.value = String(settings.hudScale ?? 1.0);
    if (this.elements.settingHudOpacity) this.elements.settingHudOpacity.value = String(settings.hudOpacity ?? 1.0);
    if (this.elements.hudEditOpacity) this.elements.hudEditOpacity.value = String(settings.hudOpacity ?? 1.0);
    if (this.elements.settingCrosshairStyle) this.elements.settingCrosshairStyle.value = settings.crosshairStyle || 'TACTICAL';
    if (this.elements.settingCrosshairColor) this.elements.settingCrosshairColor.value = settings.crosshairColor || '#ffffff';
    if (this.elements.settingServerUrl) this.elements.settingServerUrl.value = settings.serverUrl || '';
    this._updateSettingReadouts();
    this.syncMuteButton(Boolean(settings.muted));
  }

  _updateSettingReadouts() {
    if (this.elements.valSettingMouseSens && this.elements.settingMouseSens) {
      this.elements.valSettingMouseSens.textContent = (Number(this.elements.settingMouseSens.value) * 1000).toFixed(1);
    }
    if (this.elements.valSettingTouchSens && this.elements.settingTouchSens) {
      this.elements.valSettingTouchSens.textContent = (Number(this.elements.settingTouchSens.value) * 1000).toFixed(1);
    }
    if (this.elements.valSettingTpsDist && this.elements.settingTpsDist) {
      this.elements.valSettingTpsDist.textContent = `${Number(this.elements.settingTpsDist.value).toFixed(1)}m`;
    }
    if (this.elements.valSettingVolume && this.elements.settingVolume) {
      this.elements.valSettingVolume.textContent = `${Math.round(Number(this.elements.settingVolume.value) * 100)}%`;
    }
    if (this.elements.valSettingMusicVol && this.elements.settingMusicVol) {
      this.elements.valSettingMusicVol.textContent = `${Math.round(Number(this.elements.settingMusicVol.value) * 100)}%`;
    }
    if (this.elements.valSettingSfxVol && this.elements.settingSfxVol) {
      this.elements.valSettingSfxVol.textContent = `${Math.round(Number(this.elements.settingSfxVol.value) * 100)}%`;
    }
    if (this.elements.valSettingWeaponVol && this.elements.settingWeaponVol) {
      this.elements.valSettingWeaponVol.textContent = `${Math.round(Number(this.elements.settingWeaponVol.value) * 100)}%`;
    }
    if (this.elements.valSettingEnvVol && this.elements.settingEnvVol) {
      this.elements.valSettingEnvVol.textContent = `${Math.round(Number(this.elements.settingEnvVol.value) * 100)}%`;
    }
    if (this.elements.valSettingUiVol && this.elements.settingUiVol) {
      this.elements.valSettingUiVol.textContent = `${Math.round(Number(this.elements.settingUiVol.value) * 100)}%`;
    }
    if (this.elements.valSettingHudScale && this.elements.settingHudScale) {
      this.elements.valSettingHudScale.textContent = `${Math.round(Number(this.elements.settingHudScale.value) * 100)}%`;
    }
    if (this.elements.valSettingHudOpacity && this.elements.settingHudOpacity) {
      this.elements.valSettingHudOpacity.textContent = `${Math.round(Number(this.elements.settingHudOpacity.value) * 100)}%`;
    }
  }

  applyHudCustomization(settings = {}) {
    if (this.elements.hud) {
      const scale = Math.max(0.75, Math.min(1.25, Number(settings.hudScale ?? 1.0)));
      const opacity = Math.max(0.4, Math.min(1.0, Number(settings.hudOpacity ?? 1.0)));
      this.elements.hud.style.setProperty('--hud-scale', String(scale));
      this.elements.hud.style.setProperty('--hud-opacity', String(opacity));
    }
    this.elements.touchControls?.classList.toggle('layout-left', settings.hudLayout === 'LEFT_HANDED');
    if (this.elements.crosshair) {
      const ch = this.elements.crosshair;
      ch.classList.toggle('style-dot', settings.crosshairStyle === 'DOT');
      ch.classList.toggle('style-circle', settings.crosshairStyle === 'CIRCLE');
      ch.style.setProperty('--ch-color', settings.crosshairColor || '#ffffff');
    }
  }

  setAimAssistActive(locked) {
    this.elements.crosshair?.classList.toggle('assist-lock', Boolean(locked));
  }

  syncTrackInfo(info, errorMsg = null) {
    const el = this.elements.settingNowPlaying;
    if (!el) return;
    if (errorMsg) {
      el.textContent = errorMsg;
      el.classList.add('error');
      return;
    }
    el.classList.remove('error');
    if (!info || info.mode === 'NONE') {
      el.textContent = 'Paused';
      return;
    }
    el.textContent = info.bpm
      ? `${info.title} (${info.bpm} BPM)`
      : `${info.title}${info.isCustom ? ' [CUSTOM]' : ''}`;
  }

  syncMuteButton(muted) {
    const btn = this.elements.btnHudMute;
    if (!btn) return;
    const isMuted = Boolean(muted);
    btn.classList.toggle('muted', isMuted);
    btn.setAttribute('aria-pressed', String(isMuted));
    btn.setAttribute('title', isMuted ? 'Unmute Audio' : 'Mute Audio');
    const iconOn = btn.querySelector('.icon-vol-on');
    const iconOff = btn.querySelector('.icon-vol-off');
    if (iconOn && iconOff) {
      iconOn.classList.toggle('hidden', isMuted);
      iconOff.classList.toggle('hidden', !isMuted);
    } else {
      btn.textContent = isMuted ? 'MUTE' : 'VOL';
    }
  }

  setSpectatorUI(active, targetName = '') {
    this.elements.spectatorBar?.classList.toggle('hidden', !active);
    this.elements.resultsScreen?.classList.toggle('active', !active && this.elements.resultsScreen?.dataset?.wasResults === '1');
    if (this.elements.spectatorName && targetName) {
      this.elements.spectatorName.textContent = targetName;
    }
  }

  hideAllResultsSpectator() {
    if (this.elements.resultsScreen) delete this.elements.resultsScreen.dataset.wasResults;
    this.elements.spectatorBar?.classList.add('hidden');
  }

  setLoadingProgress(percent, status) {
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    if (this.elements.loadingBar) {
      this.elements.loadingBar.style.width = `${pct}%`;
    }
    if (this.elements.loadingPct) {
      this.elements.loadingPct.textContent = `${pct}%`;
    }
    if (this.elements.loadingStatus && status) {
      this.elements.loadingStatus.textContent = status;
    }
    this.elements.loadStepEngine?.classList.toggle('active', pct >= 10);
    this.elements.loadStepPhysics?.classList.toggle('active', pct >= 40);
    this.elements.loadStepIsland?.classList.toggle('active', pct >= 70);
    this.elements.loadStepNet?.classList.toggle('active', pct >= 95);
    if (this.elements.loadingTip) {
      const idx = Math.min(FIELD_TIPS.length - 1, Math.floor(pct / 26));
      this.elements.loadingTip.textContent = FIELD_TIPS[idx];
    }
  }

  renderLobbyRoom(room, localPlayerId, isOnline) {
    if (!this.elements.lobbyRoster) return;
    const slots = room?.slots || [];
    const maxSlots = 8;
    const occupied = slots.filter(Boolean).length;

    if (this.elements.lobbyModeTag) {
      const mapDef = MAP_DEFS[room?.map] || MAP_DEFS[this.selectedMap] || MAP_DEFS.VEYRON_ISLAND;
      this.elements.lobbyModeTag.textContent = `${room?.mode || this.selectedMode} // ${mapDef.name}`;
      if (this.elements.lobbyPillMap) this.elements.lobbyPillMap.textContent = mapDef.name;
    }
    if (this.elements.lobbyTitle) {
      this.elements.lobbyTitle.textContent = isOnline
        ? `ONLINE ROOM ${room?.roomCode || ''}`
        : `OFFLINE ${room?.mode || 'SOLO'} STAGING`;
    }
    if (this.elements.lobbySlotCount) {
      this.elements.lobbySlotCount.textContent = `${occupied}/${maxSlots}`;
    }
    if (this.elements.lobbyPillMode) {
      this.elements.lobbyPillMode.textContent = room?.mode || this.selectedMode;
    }
    if (this.elements.lobbyPillNet) {
      this.elements.lobbyPillNet.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
    }
    if (this.elements.lobbyStatusLine) {
      this.elements.lobbyStatusLine.textContent = isOnline
        ? `Room ${room?.roomCode || ''} • ${occupied}/8 connected on Veyron Island`
        : `${room?.mode || 'OFFLINE'} Staging • Press START MATCH to deploy`;
    }

    this.elements.lobbyCodeChip?.classList.toggle('hidden', !isOnline || !room?.roomCode);
    if (this.elements.btnLobbyInvite) {
      this.elements.btnLobbyInvite.classList.toggle('hidden', !isOnline && occupied < 1);
    }
    if (this.elements.lobbyCodeText && room?.roomCode) {
      this.elements.lobbyCodeText.textContent = room.roomCode;
    }

    this.elements.lobbyRoster.innerHTML = '';
    for (let i = 0; i < maxSlots; i += 1) {
      const p = slots[i] || null;
      const row = document.createElement('div');
      if (!p) {
        row.className = 'slot-row empty';
        row.innerHTML = `<span>SLOT ${i + 1}</span><span>OPEN SLOT</span>`;
      } else {
        const isLocal = p.playerId === localPlayerId;
        row.className = `slot-row${isLocal ? ' human' : ''}`;
        const teamLabel = room?.mode === 'DUO' || room?.mode === 'SQUAD' ? ` • T${p.teamId + 1}` : '';
        row.innerHTML = `
          <div class="slot-meta">
            <strong>${p.username}${p.isHost ? ' [HOST]' : ''}</strong>
            <span class="slot-sub">LVL ${p.level} • ${p.connected ? 'CONNECTED' : 'RECONNECTING'}${teamLabel}</span>
          </div>
          <div class="slot-badges">
            <span class="${p.ready ? 'badge-rdy' : 'badge-wait'}">${p.ready ? 'READY' : 'WAIT'}</span>
          </div>
        `;
      }
      this.elements.lobbyRoster.appendChild(row);
    }

    // Team selector for Online DUO / SQUAD
    const showTeams = isOnline && (room?.mode === 'DUO' || room?.mode === 'SQUAD');
    this.elements.lobbyTeamRow?.classList.toggle('hidden', !showTeams);
    if (showTeams && this.elements.lobbyTeamButtons) {
      const numTeams = room.mode === 'SQUAD' ? 2 : 4;
      this.elements.lobbyTeamButtons.innerHTML = '';
      for (let t = 0; t < numTeams; t += 1) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-secondary btn-sm';
        btn.type = 'button';
        btn.textContent = `TEAM ${t + 1}`;
        btn.addEventListener('click', () => {
          this._handlers.onUiClick?.();
          this._handlers.onSelectTeam?.(t);
        });
        this.elements.lobbyTeamButtons.appendChild(btn);
      }
    }

    const me = slots.find((s) => s && s.playerId === localPlayerId);
    if (this.elements.btnLobbyReady) {
      this.elements.btnLobbyReady.textContent = me?.ready ? 'UNREADY' : 'READY';
    }
    const isHost = !isOnline || (room?.ownerPlayerId === localPlayerId);
    if (this.elements.btnLobbyLaunch) {
      this.elements.btnLobbyLaunch.disabled = !isHost;
      this.elements.btnLobbyLaunch.textContent = isHost ? 'START MATCH' : 'WAITING HOST';
    }
  }

  setLobbyFeedback(msg = '') {
    if (!this.elements.lobbyFeedback) return;
    if (!msg) {
      this.elements.lobbyFeedback.classList.add('hidden');
      this.elements.lobbyFeedback.textContent = '';
    } else {
      this.elements.lobbyFeedback.textContent = msg;
      this.elements.lobbyFeedback.classList.remove('hidden');
    }
  }

  _bakeMatchmakingRadarMap() {
    const canvas = this.elements.mmMapCanvas;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.createImageData(w, h);
    const half = ISLAND_CONFIG.size * 0.5;

    for (let py = 0; py < h; py += 1) {
      const worldZ = ((py / h) * 2 - 1) * half;
      for (let px = 0; px < w; px += 1) {
        const worldX = ((px / w) * 2 - 1) * half;
        const elev = getTerrainHeight(worldX, worldZ);
        const road = getRoadFactor(worldX, worldZ);
        const idx = (py * w + px) * 4;

        if (elev <= 0) {
          img.data[idx] = 8;
          img.data[idx + 1] = 20;
          img.data[idx + 2] = 26;
        } else if (road > 0.3) {
          img.data[idx] = 52;
          img.data[idx + 1] = 92;
          img.data[idx + 2] = 68;
        } else {
          const shade = Math.min(255, Math.round(28 + elev * 5.2));
          img.data[idx] = Math.round(shade * 0.55);
          img.data[idx + 1] = Math.round(shade * 1.15);
          img.data[idx + 2] = Math.round(shade * 0.72);
        }
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  updateMatchmakingUI({ mode, playersFound = 0, status = 'SEARCHING...', error = '' }) {
    if (this.elements.mmMode) this.elements.mmMode.textContent = MODE_LABELS[mode] || mode;
    if (this.elements.mmPlayers) this.elements.mmPlayers.textContent = `${playersFound} / 8`;
    if (this.elements.mmStatus) this.elements.mmStatus.textContent = status;
    if (this.profileStore) {
      const d = this.profileStore.data;
      if (this.elements.mmOpName) this.elements.mmOpName.textContent = d.username;
      if (this.elements.mmOpLvl) this.elements.mmOpLvl.textContent = String(d.level);
      if (this.elements.mmTaskMatches) this.elements.mmTaskMatches.textContent = `${Math.min(3, d.matchesPlayed)}/3`;
      if (this.elements.mmTaskKills) this.elements.mmTaskKills.textContent = `${d.kills} KILLS`;
      if (this.elements.mmTaskWins) this.elements.mmTaskWins.textContent = `${d.wins} WINS`;
    }
    if (this.elements.mmTimer) {
      this.tickMatchmakingTimer();
    }
    if (this.elements.mmFeedback) {
      this.elements.mmFeedback.classList.toggle('hidden', !error);
      this.elements.mmFeedback.textContent = error;
    }
  }

  tickMatchmakingTimer() {
    if (!this.elements.mmTimer || !this._mmSearchStartedAt) return;
    const sec = Math.max(0, Math.floor((Date.now() - this._mmSearchStartedAt) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    this.elements.mmTimer.textContent = `(${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')})`;
  }

  applyGameState(state) {
    const {
      loadingScreen,
      menuScreen,
      modesScreen,
      lobbyScreen,
      matchmakingScreen,
      pauseScreen,
      resultsScreen,
      hud,
    } = this.elements;

    loadingScreen?.classList.toggle(
      'active',
      state === GameState.BOOT || state === GameState.LOADING || state === GameState.MATCH_PREPARATION
    );
    menuScreen?.classList.toggle('active', state === GameState.MAIN_MENU);
    modesScreen?.classList.toggle(
      'active',
      state === GameState.PLAY_MENU || state === GameState.MODE_SELECTION
    );
    lobbyScreen?.classList.toggle('active', state === GameState.LOBBY);
    if (state === GameState.MATCHMAKING && this._mmSearchStartedAt === 0) {
      this._mmSearchStartedAt = Date.now();
    } else if (state !== GameState.MATCHMAKING) {
      this._mmSearchStartedAt = 0;
    }
    matchmakingScreen?.classList.toggle('active', state === GameState.MATCHMAKING);
    pauseScreen?.classList.toggle('active', state === GameState.PAUSED);
    resultsScreen?.classList.toggle('active', state === GameState.RESULTS);

    const showHud =
      state === GameState.WAITING_AREA ||
      state === GameState.COUNTDOWN ||
      state === GameState.DEPLOYMENT ||
      state === GameState.PLAYING;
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
    setTimeout(() => item.remove(), 5500);
  }

  clearKillFeed() {
    if (this.elements.killfeed) {
      this.elements.killfeed.innerHTML = '';
    }
  }

  showResults({ isVictory, rank, totalPlayers, kills, damage, survivalSec, reward = null, canSpectate = false }) {
    this.elements.btnResultsSpectate?.classList.toggle('hidden', Boolean(isVictory || !canSpectate));
    this.setSpectatorUI(false);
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
    if (this.elements.resultsReward) {
      if (reward) {
        this.elements.resultsReward.textContent = `+${reward.gainedXp} XP  •  +${reward.gainedCredits} CREDITS`;
        this.elements.resultsReward.classList.remove('hidden');
      } else {
        this.elements.resultsReward.classList.add('hidden');
      }
    }
  }

  setBackpackOpen(open) {
    this.elements.backpackDrawer?.classList.toggle('hidden', !open);
  }

  renderBackpack(player, nearbyPickups = []) {
    if (!player || !this.elements.backpackDrawer || this.elements.backpackDrawer.classList.contains('hidden')) return;
    this.inventoryController?.render(player, nearbyPickups);
  }

  renderPickupList(nearbyPickups = []) {
    const el = this.elements.pickupList;
    if (!el || this.hudCustomizer?.active) return;
    const key = nearbyPickups && nearbyPickups.length > 0
      ? nearbyPickups.slice(0, 4).map((i) => i.id).join(',')
      : '';
    if (key === this._lastPickupKey) return;
    this._lastPickupKey = key;
    if (!key) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = '';
    nearbyPickups.slice(0, 4).forEach((item, idx) => {
      const info = getLootDisplayInfo(item);
      const color = getRarityCss(info.rarity);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'pubg-pickup-row';
      row.style.borderLeft = `3px solid ${color}`;
      row.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px"><span style="color:${color}">${getLootIconSvg(info.icon)}</span><span>${info.label}${info.detail ? ` <small style="opacity:.75">${info.detail}</small>` : ''}</span></span>${idx === 0 ? '<span class="pubg-pickup-key">E</span>' : ''}`;
      row.addEventListener('click', () => {
        this._handlers.onUiClick?.();
        this._handlers.onPickupItemById?.(item.id);
      });
      el.appendChild(row);
    });
  }

  updateHud(dt, context) {
    const {
      cameraMode,
      player,
      safeZone,
      aliveCount,
      totalPlayers,
      nearbyLoot,
      nearbyPickups = [],
      nearbyDevice = null,
      nearbyCrate = null,
      nowMs,
      matchElapsed = 0,
      gameState,
      countdownSec = 0,
      teamLabel = '',
      teammates = [],
      isTraining = false,
      zombieWave = 0,
      zombieAlive = 0,
      adsHeld = false,
    } = context;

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
    if (this.elements.hudAlive) {
      this.elements.hudAlive.textContent = isTraining
        ? 'RANGE'
        : zombieWave > 0
          ? `W${zombieWave} (${zombieAlive})`
          : `${aliveCount}/${totalPlayers}`;
    }
    if (this.elements.hudTimer) {
      const m = Math.floor(matchElapsed / 60);
      const s = Math.floor(matchElapsed % 60);
      this.elements.hudTimer.textContent = `${m}:${String(s).padStart(2, '0')}`;
    }
    if (this.elements.hudTeamChip && this.elements.hudTeam) {
      this.elements.hudTeamChip.classList.toggle('hidden', !teamLabel);
      if (teamLabel) this.elements.hudTeam.textContent = teamLabel;
    }

    if (this.elements.hudTeammates) {
      this.elements.hudTeammates.classList.toggle('hidden', teammates.length === 0);
      if (teammates.length > 0) {
        this.elements.hudTeammates.innerHTML = teammates
          .map(
            (m) =>
              `<div class="ros-mate-chip" style="border-bottom-color:${m.alive ? '#22c55e' : '#ef4444'}">${m.username}</div>`
          )
          .join('');
      }
    }

    const isWaitingOrCountdown =
      gameState === GameState.WAITING_AREA || gameState === GameState.COUNTDOWN;
    if (this.elements.waitingBanner) {
      this.elements.waitingBanner.classList.toggle('hidden', !isWaitingOrCountdown);
      if (isWaitingOrCountdown) {
        const sec = Math.max(0, Math.ceil(countdownSec));
        if (this.elements.waitingBannerLabel) {
          this.elements.waitingBannerLabel.textContent =
            gameState === GameState.COUNTDOWN ? 'DROPPING IN' : 'WAITING FOR PLAYERS';
        }
        if (this.elements.waitingTimerSec) {
          this.elements.waitingTimerSec.textContent = `${sec}s`;
        }
      }
    }

    if (player) {
      if (this.elements.hudMoveStatus) {
        let moveLabel = 'IDLE';
        if (isWaitingOrCountdown) moveLabel = 'WAIT';
        else if (player.isDeploying) moveLabel = 'DEPLOY';
        else if (!player.isGrounded) moveLabel = 'AIR';
        else if (player.isSprinting && player.horizontalSpeed > 0.5) moveLabel = 'SPRINT';
        else if (player.horizontalSpeed > 0.5) moveLabel = 'WALK';
        this.elements.hudMoveStatus.textContent = moveLabel;
      }
      if (this.elements.hudKills) this.elements.hudKills.textContent = String(player.kills);
      if (this.elements.barHealth) this.elements.barHealth.style.width = `${player.health}%`;
      if (this.elements.barShield) this.elements.barShield.style.width = `${player.shield}%`;
      if (this.elements.valHealth) this.elements.valHealth.textContent = String(Math.ceil(player.health));
      if (this.elements.valShield) {
        const shd = Math.ceil(player.shield);
        const hlv = player.helmetLevel || 0;
        const alv = player.armorLevel || 0;
        const gearTag = hlv || alv ? ` H${hlv}/V${alv}` : '';
        this.elements.valShield.textContent = `${shd}${gearTag}`;
      }
      this.elements.barHealth?.closest('.fn-bar-hp-row')?.classList.toggle(
        'low-hp',
        player.alive && player.health <= 30
      );
      if (this.elements.crosshair) {
        const ch = this.elements.crosshair;
        const moving = !player.isGrounded || player.horizontalSpeed > 2.2;
        ch.classList.toggle('ads', Boolean(adsHeld));
        ch.classList.toggle('spread', !adsHeld && moving);
        ch.classList.toggle('reloading', player.reloadTimer > 0);
      }
      if (this.elements.hudMedkits) this.elements.hudMedkits.textContent = String(player.medkits);
      if (this.elements.hudShields) this.elements.hudShields.textContent = String(player.shields);
      if (this.elements.hudBagCount) {
        this.elements.hudBagCount.textContent = String(
          (player.medkits || 0) +
            (player.bandages || 0) +
            (player.shields || 0) +
            (player.energyDrinks || 0)
        );
      }

      this.elements.deployBanner?.classList.toggle('hidden', !player.isDeploying);

      for (let i = 0; i < 2; i += 1) {
        const w = player.slots[i];
        const btn = i === 0 ? this.elements.slotBtn0 : this.elements.slotBtn1;
        const nameEl = i === 0 ? this.elements.slotName0 : this.elements.slotName1;
        const iconEl = i === 0 ? this.elements.slotIcon0 : this.elements.slotIcon1;
        const accentEl = i === 0 ? this.elements.slotAccent0 : this.elements.slotAccent1;
        const ammoEl = i === 0 ? this.elements.slotAmmo0 : this.elements.slotAmmo1;
        btn?.classList.toggle('active', player.activeSlot === i);
        if (w) {
          const def = WeaponDefs[w.id];
          if (nameEl) nameEl.textContent = def.shortName;
          if (iconEl && this._lastSlotIcons[i] !== def.id) {
            this._lastSlotIcons[i] = def.id;
            iconEl.innerHTML = getWeaponSvg(def.id);
          }
          if (accentEl) accentEl.style.background = `#${def.rarityColor.toString(16).padStart(6, '0')}`;
          if (ammoEl) ammoEl.textContent = `${w.mag}/${w.reserve}`;
        } else {
          if (nameEl) nameEl.textContent = 'EMPTY';
          if (iconEl && this._lastSlotIcons[i] !== '') {
            this._lastSlotIcons[i] = '';
            iconEl.innerHTML = '';
          }
          if (accentEl) accentEl.style.background = 'rgba(255,255,255,0.16)';
          if (ammoEl) ammoEl.textContent = '--';
        }
      }

      this.renderPickupList(nearbyPickups);
      this.renderBackpack(player, nearbyPickups);

      if (player.healingType) {
        const healMeta = {
          MEDKIT: { time: 1.8, label: 'APPLYING MEDKIT...' },
          BANDAGE: { time: 1.0, label: 'WRAPPING BANDAGE...' },
          SHIELD: { time: 1.4, label: 'CHARGING SHIELD...' },
          ENERGY: { time: 1.0, label: 'DRINKING ENERGY...' },
        };
        const meta = healMeta[player.healingType] || healMeta.MEDKIT;
        const pct = Math.min(100, Math.max(0, ((meta.time - player.healTimer) / meta.time) * 100));
        this.elements.actionProgress?.classList.remove('hidden');
        if (this.elements.actionProgressLabel) {
          this.elements.actionProgressLabel.textContent = meta.label;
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

    if (nearbyCrate && !nearbyCrate.looted && this.elements.lootPrompt) {
      this.elements.lootPrompt.textContent = `[E] OPEN SUPPLY CRATE`;
      this.elements.lootPrompt.classList.remove('hidden');
    } else if (nearbyDevice && this.elements.lootPrompt) {
      this.elements.lootPrompt.textContent = `[E] ${nearbyDevice.label}`;
      this.elements.lootPrompt.classList.remove('hidden');
    } else if (nearbyLoot && this.elements.lootPrompt) {
      this.elements.lootPrompt.textContent = `[E] ${nearbyLoot.label}`;
      this.elements.lootPrompt.classList.remove('hidden');
    } else {
      this.elements.lootPrompt?.classList.add('hidden');
    }

    if (isTraining && this.elements.zoneStatus && this.elements.zoneTimer) {
      this.elements.zoneStatus.textContent = 'TRAINING';
      this.elements.zoneTimer.textContent = 'SAFE';
      if (this.elements.stormVignette) this.elements.stormVignette.style.opacity = '0';
      this.elements.zoneBanner?.classList.remove('danger');
    } else if (safeZone && player) {
      const outside = !safeZone.isInsideZone(player.position.x, player.position.z);
      if (this.elements.stormVignette) {
        this.elements.stormVignette.style.opacity = outside ? '0.85' : '0';
      }
      if (this.elements.zoneBanner) {
        this.elements.zoneBanner.classList.toggle('danger', outside || safeZone.state === 'SHRINKING');
      }
      if (this.elements.zoneStatus) {
        this.elements.zoneStatus.textContent = outside
          ? `STORM -${safeZone.damagePerSec}/s`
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
