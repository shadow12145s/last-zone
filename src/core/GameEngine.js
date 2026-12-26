import * as THREE from 'three';
import { GameState } from './GameState.js';
import { GameStateManager } from './GameStateManager.js';
import {
  QualityPresets,
  detectQualityProfile,
  saveUserSettings,
} from './QualityConfig.js';
import { ProfileStore } from './ProfileStore.js';
import { SceneManager } from '../engine/SceneManager.js';
import { RendererManager } from '../engine/RendererManager.js';
import { PhysicsManager } from '../physics/PhysicsManager.js';
import { EnvironmentManager } from '../world/EnvironmentManager.js';
import { DynamicPropsManager } from '../world/DynamicPropsManager.js';
import { VolumetricFog } from '../world/VolumetricFog.js';
import { LootManager, LootType } from '../world/LootManager.js';
import { AirdropManager } from '../world/AirdropManager.js';
import { getEffectiveWeaponStats, isAmmoCompatible } from '../world/LootDefs.js';
import {
  resolveHitZone,
  computeDistanceFalloff,
  HIT_ZONE_MULT,
} from '../combat/DamageSystem.js';
import { SafeZoneManager } from '../world/SafeZoneManager.js';
import { ZoneDevices } from '../world/ZoneDevices.js';
import { CombatEffectsManager } from '../combat/CombatEffectsManager.js';
import { ThrowableManager } from '../combat/ThrowableManager.js';
import { TrainingTargets } from '../gameplay/TrainingTargets.js';
import { LobbyStage } from '../lobby/LobbyStage.js';
import { PlayerController } from '../player/PlayerController.js';
import { RemotePlayer } from '../player/RemotePlayer.js';
import { BotManager } from '../ai/BotManager.js';
import { ZombieManager } from '../ai/ZombieManager.js';
import { VehicleManager } from '../vehicles/VehicleManager.js';
import { CameraManager } from '../camera/CameraManager.js';
import { InputManager } from '../input/InputManager.js';
import { UIManager } from '../ui/UIManager.js';
import { AudioManager } from '../audio/AudioManager.js';
import { MultiplayerClient } from '../multiplayer/MultiplayerClient.js';
import { WeaponDefs, createWeaponInstance } from '../weapons/WeaponDefs.js';
import { setActiveMap, getActiveMapId, getRoadFactor, getTerrainHeight } from '../world/TerrainNoise.js';
import { getMapPOIs } from '../world/MapPOIs.js';
import { PerfMonitor } from '../utils/PerfMonitor.js';

const OFFLINE_TOTAL_PLAYERS = 8;

/**
 * Top-level Online + Offline Battle Royale coordinator for LAST ZONE V1.0.
 * Strictly separates Main Menu / 3D Lobby / Matchmaking from active simulation,
 * supporting Offline Solo (7 AI), Training Ground, and 8-Player Socket.IO matches.
 */
export class GameEngine {
  constructor(canvas) {
    if (!canvas) {
      throw new Error('GameEngine requires a valid canvas element.');
    }

    this.canvas = canvas;
    this.quality = detectQualityProfile();
    this.profileStore = new ProfileStore();
    this.stateManager = new GameStateManager();
    this.uiManager = new UIManager(this.quality, this.profileStore);
    this.audioManager = new AudioManager(
      this.quality.settings.masterVolume,
      this.quality.settings.muted,
      this.quality.settings.musicVolume,
      this.quality.settings.sfxVolume,
      this.quality.settings.weaponVolume ?? 0.9,
      this.quality.settings.environmentVolume ?? 0.65,
      this.quality.settings.uiVolume ?? 0.8
    );
    this.netClient = new MultiplayerClient();
    this.perfMonitor = new PerfMonitor();

    this.sceneManager = null;
    this.rendererManager = null;
    this.physicsManager = null;
    this.environmentManager = null;
    this.lobbyStage = null;
    this.lootManager = null;
    this.safeZoneManager = null;
    this.zoneDevices = null;
    this.effectsManager = null;
    this.throwableManager = null;
    this.trainingTargets = null;
    this.playerController = null;
    this.botManager = null;
    this.zombieManager = null;
    this.vehicleManager = null;
    this.cameraManager = null;
    this.inputManager = null;

    this.remotePlayers = new Map(); // playerId -> RemotePlayer
    this.activeMode = 'OFFLINE_SOLO';
    this.isOnlineMatch = false;
    this._offlineReady = true;

    this._initialized = false;
    this._rafId = null;
    this._lastTimeMs = 0;
    this._elapsedTime = 0;
    this._matchElapsed = 0;
    this._phaseCountdown = 0;
    this._lastCountdownSec = 0;
    this._zoneTickAccumulator = 0;
    this._nearbyLoot = null;
    this._nearbyDevice = null;
    this._nearbyCrate = null;
    this._stageDragging = false;
    this._stageLastX = 0;

    this._unsubscribeFixed = null;
    this._unsubscribeState = null;

    // Pre-allocated combat scratch vectors
    this._aimOrigin = new THREE.Vector3();
    this._aimDir = new THREE.Vector3();
    this._muzzlePos = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
    this._botFireStart = new THREE.Vector3();
    this._botFireEnd = new THREE.Vector3();
    this._remoteMuzzle = new THREE.Vector3();
    this._combatants = [];
  }

  async initialize() {
    if (this._initialized) {
      throw new Error('GameEngine.initialize() called more than once.');
    }
    this._initialized = true;

    this._unsubscribeState = this.stateManager.subscribe((nextState) => {
      this.uiManager.applyGameState(nextState);
      this.lobbyStage?.setWideSquadView(nextState === GameState.LOBBY);
      this.lobbyStage?.setMatchmakingView(nextState === GameState.MATCHMAKING);
      this._syncMusicForState(nextState);
    });

    this.stateManager.transition(GameState.LOADING);
    this.uiManager.setLoadingProgress(15, 'Creating Three.js renderer and scene...');

    this.sceneManager = new SceneManager(this.quality);
    this.rendererManager = new RendererManager(this.canvas, this.quality);
    this.cameraManager = new CameraManager(this.quality);
    this.cameraManager.attachToScene(this.sceneManager.scene);
    this.cameraManager.setAspect(this.rendererManager.getAspect());

    this.inputManager = new InputManager(this.canvas, this.uiManager.elements);
    this.inputManager.setCallbacks({
      onUserInteract: () => {
        this.audioManager.unlock();
        this._syncMusicForState(this.stateManager.state);
      },
      onToggleCamera: () => this.toggleCamera(),
      onPauseRequested: () => this.pause(),
      onEscapeModal: () => this.uiManager?.closeTopModal(),
      onWheelZoom: (deltaY) => this.cameraManager?.adjustTpsDistance(deltaY),
      onSwitchSlot: (idx) => {
        if (this.playerController?.switchSlot(idx)) {
          this.audioManager.playWeaponSwitch();
        }
      },
      onToggleSlot: () => this.playerController?.toggleSlot(),
      onUseMedkit: () => this.playerController?.startHeal('MEDKIT'),
      onUseShield: () => this.playerController?.startHeal('SHIELD'),
      onToggleBackpack: () => this._toggleBackpack(),
      onDropWeapon: (slotIdx) => this._dropWeapon(slotIdx),
      onToggleCrouch: () => this.playerController?.toggleCrouch(),
      onThrowGrenade: () => this._throwFragGrenade(),
    });

    this._bindStageDragPreview();
    this._bindNetworkHandlers();

    this.uiManager.bindActions({
      onUiClick: () => {
        this.audioManager.unlock();
        this._syncMusicForState(this.stateManager.state);
        this.audioManager.playUiClick();
      },
      onUiSelect: () => {
        this.audioManager.unlock();
        this._syncMusicForState(this.stateManager.state);
        this.audioManager.playUiSelect();
      },
      onOpenPlayMenu: () => this.launchMode(this.uiManager.selectedMode),
      onOpenModeSelection: () => this._openModeScreen(GameState.MODE_SELECTION),
      onBackToMenu: () => this.returnToMainMenu(),
      onResetMenuView: () => {
        this.lobbyStage?.rotateHero(-0.35);
      },
      onProfileChanged: () => {
        this._refreshLobbyVisuals();
        if (this.netClient.connected && this.netClient.roomState) {
          this.netClient.selectCharacter(this.profileStore.data.selectedCharacter);
        }
      },
      onLaunchSelectedMode: (mode) => this.launchMode(mode),
      onCreateCustomRoom: () => this._createOnlineRoom('CUSTOM'),
      onJoinCustomRoom: (code) => this._joinOnlineRoom(code),
      onToggleReady: () => this._toggleLobbyReady(),
      onSelectTeam: (teamId) => this.netClient.selectTeam(teamId),
      onSetCameraMode: (mode) => {
        if (this.cameraManager && this.cameraManager.mode !== mode) {
          this.toggleCamera();
        }
      },
      onStartLobbyMatch: () => this._startFromLobby(),
      onLeaveLobby: () => this.leaveLobby(),
      onCopyInvite: () => this._copyInviteCode(),
      onCancelMatchmaking: () => this.cancelMatchmaking(),
      onResume: () => this.resume(),
      onRestart: () => this.restartMatch(),
      onPlayAgain: () => this.restartMatch(),
      onQuitToMenu: () => this.returnToMainMenu(),
      onStartSpectate: () => this.startSpectating(),
      onSpectateNext: () => this.cycleSpectateTarget(),
      onExitSpectate: () => this.exitSpectating(),
      onPause: () => this.pause(),
      onToggleCamera: () => this.toggleCamera(),
      onToggleMute: () => {
        const nextMuted = !this.quality.settings.muted;
        this._applySettings({ ...this.quality.settings, muted: nextMuted });
        this.uiManager.syncSettingsControls(this.quality.settings);
      },
      onSwitchSlot: (idx) => {
        if (this.playerController?.switchSlot(idx)) {
          this.audioManager.playWeaponSwitch();
        }
      },
      onUseMedkit: () => this.playerController?.startHeal('MEDKIT'),
      onUseShield: () => this.playerController?.startHeal('SHIELD'),
      onToggleBackpack: () => this._toggleBackpack(),
      onDropWeapon: (slotIdx) => this._dropWeapon(slotIdx),
      onSwapWeaponSlots: () => {
        if (this.playerController?.swapWeaponSlots()) {
          this.audioManager.playWeaponSwitch();
          this.uiManager.inventoryController?.resetCache();
          this.uiManager.renderBackpack(this.playerController, this._nearbyPickups || []);
        }
      },
      onReloadWeaponSlot: (slotIdx) => {
        if (!this.playerController) return;
        this.playerController.switchSlot(slotIdx);
        if (this.playerController.startReload()) this.audioManager.playReload();
      },
      onDetachAttachment: (slotIdx, attSlot) => {
        if (!this.playerController) return;
        const detached = this.playerController.detachAttachment(slotIdx, attSlot);
        if (detached) {
          const fx = this.playerController.position.x - Math.sin(this.cameraManager.yaw) * 1.1;
          const fz = this.playerController.position.z - Math.cos(this.cameraManager.yaw) * 1.1;
          this.lootManager.spawnPickup(detached.type, fx, fz, null, null, {
            itemId: detached.itemId,
            rarity: detached.rarity,
          });
          this.uiManager.addKillFeed('DETACHED', `${attSlot.toUpperCase()} DROPPED`, 'GEAR');
        }
      },
      onUseSupply: (type) => {
        if (this.playerController?.startHeal(type)) {
          this.uiManager.addKillFeed('HEALING', `USING ${type}`, 'SUPPLY');
        }
      },
      onDropSupply: (type) => {
        if (!this.playerController) return;
        const dropped = this.playerController.dropSupplyItem(type);
        if (dropped) {
          const fx = this.playerController.position.x - Math.sin(this.cameraManager.yaw) * 1.1;
          const fz = this.playerController.position.z - Math.cos(this.cameraManager.yaw) * 1.1;
          this.lootManager.spawnPickup(dropped.type, fx, fz, null, null, {
            itemId: dropped.itemId,
            rarity: dropped.rarity,
          });
          this.uiManager.addKillFeed('DROPPED', type, 'SUPPLY');
        }
      },
      onPickupItemById: (id) => this._pickupItemById(id),
      onManualPickup: () => this._tryManualPickup(),
      onSaveSettings: (updated) => this._applySettings(updated),
      onMapChanged: (mapId) => {
        setActiveMap(mapId);
        this.sceneManager?.setMapTheme(mapId);
        this.rendererManager?.setMapTheme(mapId, this.sceneManager?.scene);
        this._applySettings({ ...this.quality.settings, selectedMap: mapId });
        this.uiManager.minimap?.bakeTerrain();
        this._buildLobbyShowcaseWorld();
      },
      onSaveHudPositions: (positions, opacity) => {
        this._applySettings({
          ...this.quality.settings,
          hudCustomPositions: positions,
          ...(Number.isFinite(opacity) ? { hudOpacity: opacity } : {}),
        });
      },
      onHudEditActiveChange: (editing) => {
        if (editing) {
          this.inputManager?.setEnabled(false);
          this.inputManager?.exitPointerLock();
        } else if (this.stateManager.isSimulating()) {
          this.inputManager?.setEnabled(true);
        }
      },
      onImportCustomSong: async (file) => {
        const res = await this.audioManager.loadCustomSongFile(file);
        this.uiManager.syncTrackInfo(this.audioManager.getTrackInfo(), res.ok ? null : res.reason);
        return res;
      },
      onClearCustomSong: () => {
        this.audioManager.clearCustomSong();
        this.uiManager.syncTrackInfo(this.audioManager.getTrackInfo());
      },
    });

    this.uiManager.setLoadingProgress(45, 'Initializing Rapier 3D physics...');
    this.physicsManager = new PhysicsManager();
    await this.physicsManager.initialize();

    this.lobbyStage = new LobbyStage(this.sceneManager);
    this.lootManager = new LootManager(this.sceneManager);
    this.airdropManager = new AirdropManager(this.sceneManager, this.physicsManager, this.lootManager);
    this.airdropManager.onEvent = (ev) => {
      if (ev.type === 'INCOMING') {
        this.audioManager.playAirdropAlert();
        this.uiManager.addKillFeed('AIRDROP', `AIRCRAFT INCOMING (#${ev.dropNumber})`, 'SKY');
      } else if (ev.type === 'LANDED') {
        this.audioManager.playNotification();
        this.uiManager.addKillFeed('AIRDROP', `SUPPLY CRATE LANDED`, 'LOOT');
      } else if (ev.type === 'OPENED') this.uiManager.addKillFeed('AIRDROP', `HIGH-TIER CRATE OPENED`, 'EPIC');
      else if (ev.type === 'ALREADY_LOOTED') this.uiManager.addKillFeed('AIRDROP', `CRATE ALREADY LOOTED`, 'EMPTY');
    };
    this.safeZoneManager = new SafeZoneManager(this.sceneManager);
    this.zoneDevices = new ZoneDevices(this.sceneManager);
    this.effectsManager = new CombatEffectsManager(this.sceneManager);
    this.volumetricFog = new VolumetricFog(this.sceneManager, this.quality);
    this.throwableManager = new ThrowableManager(this.sceneManager, this.physicsManager);
    this.dynamicProps = new DynamicPropsManager(this.sceneManager, this.physicsManager);
    this.trainingTargets = new TrainingTargets(this.sceneManager, this.physicsManager);
    this.botManager = new BotManager(this.sceneManager, this.physicsManager);
    this.zombieManager = new ZombieManager(this.sceneManager, this.physicsManager);
    this.vehicleManager = new VehicleManager(this.sceneManager, this.physicsManager);

    if (typeof window !== 'undefined') {
      window.__LAST_ZONE_DIAG = () => {
        const info = this.rendererManager?.renderer?.info;
        return {
          state: this.stateManager?.state,
          activeMode: this.activeMode,
          calls: info?.render?.calls ?? 0,
          triangles: info?.render?.triangles ?? 0,
          geometries: info?.memory?.geometries ?? 0,
          textures: info?.memory?.textures ?? 0,
          programs: info?.programs?.length ?? 0,
          shadowMapSize: this.quality?.shadowMapSize ?? 0,
          maxPixelRatio: this.quality?.maxPixelRatio ?? 1,
          vehicles: this.vehicleManager?.vehicles?.filter((v) => v.alive).length ?? 0,
          aliveZombies: this.zombieManager?.getAliveCount() ?? 0,
          dynamicProps: this.dynamicProps?.aliveCount ?? 0,
          particles: this.effectsManager?.particles?.getStats?.() ?? null,
          inVehicle: Boolean(this.playerController?.inVehicle),
          isCrouching: Boolean(this.playerController?.isCrouching),
          physics: this.physicsManager?.getStats?.() ?? null,
        };
      };
    }

    this._unsubscribeFixed = this.physicsManager.onFixedStep((fixedDt) => {
      this._onFixedStep(fixedDt);
    });

    this.uiManager.setLoadingProgress(75, 'Building VEYRON ISLAND & 3D Lobby...');
    const savedMap = this.quality.settings?.selectedMap || 'VEYRON_ISLAND';
    setActiveMap(savedMap);
    this.sceneManager.setMapTheme(savedMap);
    this.rendererManager.setMapTheme(savedMap, this.sceneManager.scene);
    this._buildLobbyShowcaseWorld();

    this.uiManager.setLoadingProgress(100, 'Ready');
    this.stateManager.transition(GameState.MAIN_MENU);
    this._startLoop();

    // Non-blocking connection probe if backend exists on same origin / configured URL
    this._probeOnlineAvailability();
  }

  async _probeOnlineAvailability() {
    try {
      const base = this.netClient.resolveServerUrl(this.quality.settings.serverUrl);
      const res = await fetch(`${base}/api/health`, { method: 'GET' });
      this.uiManager.setConnectionPill(res.ok, res.ok ? 'SERVER READY' : 'OFFLINE');
    } catch {
      this.uiManager.setConnectionPill(false, 'OFFLINE');
    }
  }

  _syncMusicForState(state) {
    if (
      state === GameState.MAIN_MENU ||
      state === GameState.PLAY_MENU ||
      state === GameState.MODE_SELECTION
    ) {
      this.audioManager.setMusicTrack('MENU');
    } else if (state === GameState.LOBBY || state === GameState.MATCHMAKING) {
      this.audioManager.setMusicTrack('LOBBY');
    } else if (
      state === GameState.WAITING_AREA ||
      state === GameState.COUNTDOWN ||
      state === GameState.DEPLOYMENT ||
      state === GameState.PLAYING
    ) {
      const isZombie =
        this.activeMode === 'OFFLINE_ZOMBIE' || this.activeMode === 'ONLINE_ZOMBIE';
      this.audioManager.setMusicTrack(isZombie ? 'ZOMBIE' : 'GAMEPLAY');
    } else if (state === GameState.PAUSED || state === GameState.RESULTS) {
      this.audioManager.setMusicTrack('NONE');
    }
    this.uiManager?.syncTrackInfo?.(this.audioManager.getTrackInfo());
  }

  _bindStageDragPreview() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.stateManager.isSimulating()) return;
      this._stageDragging = true;
      this._stageLastX = e.clientX;
      this.audioManager.unlock();
      this._syncMusicForState(this.stateManager.state);
    });
    window.addEventListener('pointermove', (e) => {
      if (!this._stageDragging || this.stateManager.isSimulating()) return;
      const dx = e.clientX - this._stageLastX;
      this._stageLastX = e.clientX;
      this.lobbyStage?.rotateHero(dx * 0.01);
    });
    const endDrag = () => {
      this._stageDragging = false;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  _bindNetworkHandlers() {
    this.netClient.setHandlers({
      onConnectionChanged: ({ connected, connecting, error }) => {
        this.uiManager.setConnectionPill(connected, connecting ? 'CONNECTING' : connected ? 'ONLINE' : 'OFFLINE');
        if (error && this.stateManager.is(GameState.MATCHMAKING)) {
          this.uiManager.updateMatchmakingUI({
            mode: this.activeMode,
            playersFound: 0,
            status: 'DISCONNECTED',
            error,
          });
        }
      },
      onRoomState: (room) => {
        if (!this.isOnlineMatch) return;
        this._syncOnlineRoomUI(room);
      },
      onMatchmakingStatus: (status) => {
        this.uiManager.updateMatchmakingUI({
          mode: this.activeMode,
          playersFound: status.playersFound || 1,
          status: status.status || 'SEARCHING',
        });
      },
      onMatchPhase: (payload) => {
        if (!this.isOnlineMatch) return;
        this._handleOnlinePhaseEvent(payload);
      },
      onRemotePlayerState: (payload) => {
        const remote = this.remotePlayers.get(payload.playerId);
        if (remote) {
          remote.applyNetworkState(payload);
        }
      },
      onRemoteFire: (payload) => {
        const remote = this.remotePlayers.get(payload.playerId);
        if (remote && payload.start && payload.end && this.effectsManager) {
          this._remoteMuzzle.set(payload.start.x, payload.start.y, payload.start.z);
          this._hitPoint.set(payload.end.x, payload.end.y, payload.end.z);
          this.effectsManager.spawnTracer(this._remoteMuzzle, this._hitPoint);
          if (this.playerController) {
            this.audioManager.playWeaponFire(payload.weaponId, 0.78, {
              sourcePos: remote.position,
              listenerPos: this.playerController.position,
              listenerYaw: this.cameraManager.yaw,
              maxDist: 105,
            });
          }
        }
      },
      onCombatEvent: (ev) => {
        if (!this.isOnlineMatch || !this.playerController) return;
        const myId = this.profileStore.data.playerId;

        if (ev.targetId === myId) {
          this.playerController.health = ev.targetHealth;
          this.playerController.shield = ev.targetShield;
          this.uiManager.triggerDamageFlash();
          if (ev.shieldBroken) this.audioManager.playShieldBreak();
          if (ev.eliminated) {
            this.playerController.alive = false;
          }
        }

        if (ev.shooterId === myId) {
          this.playerController.damageDealt += ev.damage;
          this.uiManager.triggerHitmarker(ev.isHeadshot);
          this.audioManager.playHitmarker(ev.isHeadshot);
          if (ev.eliminated) {
            this.playerController.kills += 1;
            this.audioManager.playElimination();
            this.uiManager.showEliminationToast(ev.targetName);
          }
        }

        if (ev.eliminated) {
          this.uiManager.addKillFeed(ev.shooterName, ev.targetName, ev.weaponId);
          const remoteVictim = this.remotePlayers.get(ev.targetId);
          if (remoteVictim) {
            remoteVictim.alive = false;
          }
        }
      },
      onZombieDamage: (ev) => {
        if (!this.isOnlineMatch || !this.zombieManager) return;
        if (ev.wave && ev.wave !== this.zombieManager.wave) return;
        const z = this.zombieManager.zombies.find((item) => item.id === ev.zombieId);
        if (!z || !z.alive) return;
        const handleToRemove = z.colliderHandle;
        const res = z.takeDamage(ev.damage);
        if (res.eliminated || ev.eliminated) {
          if (z.alive) z.takeDamage(9999);
          if (handleToRemove !== null) this.zombieManager.colliderToZombie.delete(handleToRemove);
          this.zombieManager.totalSlain += 1;
          this.uiManager.addKillFeed(ev.shooterName || 'TEAMMATE', z.callsign, 'CO-OP');
        }
      },
      onMatchResults: (res) => {
        if (!this.isOnlineMatch) return;
        const myId = this.profileStore.data.playerId;
        const me = res.standings?.find((s) => s.playerId === myId);
        const isVictory = Boolean(me?.isWinner);
        this._finishMatch(isVictory, isVictory ? 1 : Math.max(2, res.standings?.length || 2), res.survivalSec);
      },
      onError: (msg) => {
        this.uiManager.setLobbyFeedback(msg);
      },
    });
  }

  _applySettings(updated) {
    this.quality.settings = updated;
    saveUserSettings(updated);

    const preset = QualityPresets[updated.qualityPreset] || QualityPresets.MEDIUM;
    this.quality.maxPixelRatio = preset.maxPixelRatio;
    this.quality.shadowMapSize = preset.shadowMapSize;
    this.quality.shadowsEnabled = preset.shadowsEnabled;
    this.quality.shadowFrustum = preset.shadowFrustum;
    this.quality.shadowRadius = preset.shadowRadius;
    this.quality.fogDensity = preset.fogDensity;
    this.quality.postProcess = preset.postProcess;
    this.quality.environmentIntensity = preset.environmentIntensity;

    this.sceneManager?.updateShadowQuality(this.quality);
    this.rendererManager?.updateQuality(this.quality, this.sceneManager?.scene);
    if (this.cameraManager) {
      this.cameraManager.mouseSensitivity = updated.mouseSensitivity;
      this.cameraManager.mobileSensitivity = updated.mobileSensitivity;
      this.cameraManager.setTpsDistance(updated.tpsDistance);
    }
    this.audioManager.setVolume(updated.masterVolume);
    this.audioManager.setMusicVolume(updated.musicVolume ?? 0.55);
    this.audioManager.setSfxVolume(updated.sfxVolume ?? 0.85);
    this.audioManager.setWeaponVolume(updated.weaponVolume ?? 0.9);
    this.audioManager.setEnvironmentVolume(updated.environmentVolume ?? 0.65);
    this.audioManager.setUiVolume(updated.uiVolume ?? 0.8);
    this.audioManager.setMuted(updated.muted);
    this.uiManager.applyHudCustomization(updated);
    this._probeOnlineAvailability();
  }

  _buildLobbyShowcaseWorld() {
    this._disposeMatchWorld();
    this.environmentManager = new EnvironmentManager(
      this.sceneManager,
      this.physicsManager,
      this.quality
    );
    this.environmentManager.build();
    this.volumetricFog?.build();
    this.lobbyStage.build();
    this.uiManager.minimap.bakeTerrain();
    this._refreshLobbyVisuals();
  }

  _refreshLobbyVisuals() {
    if (!this.lobbyStage) return;
    if (this.isOnlineMatch && this.netClient.roomState) {
      const slots = this.netClient.roomState.slots || [];
      this.lobbyStage.setRoster(slots, this.profileStore.data.playerId);
      this.uiManager.renderLobbyRoom(this.netClient.roomState, this.profileStore.data.playerId, true);
    } else {
      const offlineRoom = {
        mode: this.activeMode,
        map: 'VEYRON_ISLAND',
        ownerPlayerId: this.profileStore.data.playerId,
        slots: [
          {
            slotIndex: 0,
            playerId: this.profileStore.data.playerId,
            username: this.profileStore.data.username,
            level: this.profileStore.data.level,
            skinId: this.profileStore.data.selectedCharacter,
            teamId: 0,
            ready: this._offlineReady,
            connected: true,
            isHost: true,
          },
          null,
          null,
          null,
          null,
          null,
          null,
          null,
        ],
      };
      this.lobbyStage.setRoster(offlineRoom.slots, this.profileStore.data.playerId);
      this.uiManager.renderLobbyRoom(offlineRoom, this.profileStore.data.playerId, false);
    }
  }

  _buildPlayableWorld({ isWaiting = false, isTraining = false, deployFromSky = false, seed = null } = {}) {
    this._disposeMatchWorld();

    const isZombie =
      this.activeMode === 'OFFLINE_ZOMBIE' || this.activeMode === 'ONLINE_ZOMBIE';

    this.environmentManager = new EnvironmentManager(
      this.sceneManager,
      this.physicsManager,
      this.quality
    );
    this.environmentManager.build();
    this.volumetricFog?.build();
    this.safeZoneManager.init();
    this._wasOutsideZone = false;
    this.safeZoneManager.onPhaseChange = (ev) => {
      if (this.activeMode === 'TRAINING_GROUND') return;
      if (ev.state === 'SHRINKING') {
        this.uiManager.addKillFeed('BLUE ZONE', `PHASE ${ev.phase} SHRINKING (${ev.damagePerSec} DPS)`, 'RUN');
      } else if (ev.state === 'WAITING') {
        this.uiManager.addKillFeed('SAFE ZONE', `PHASE ${ev.phase} SET — MOVE IN`, `${ev.waitTime}s`);
      } else if (ev.state === 'FINAL') {
        this.uiManager.addKillFeed('LAST ZONE', `FINAL CIRCLE (${ev.damagePerSec} DPS)`, 'FINAL');
      }
    };
    this.zoneDevices.init();
    this.effectsManager.init();
    this.throwableManager?.init();
    this.dynamicProps?.init();
    this.uiManager.minimap.bakeTerrain();
    this.uiManager.clearKillFeed();

    if (isTraining) {
      this.trainingTargets.init();
      this.lootManager.init(2026, this.physicsManager);
    } else if (!isWaiting) {
      this.lootManager.init(seed ?? (Date.now() & 0xffffff), this.physicsManager);
      this.airdropManager?.init(seed ?? (Date.now() & 0xffffff));
    }

    this.playerController = new PlayerController(this.sceneManager, this.physicsManager);
    this.playerController.callsign = this.profileStore.data.username;
    this.playerController.setFirstPerson(this.cameraManager.mode === 'FPS');

    const skinId = this.profileStore.data.selectedCharacter;
    if (isWaiting || isTraining || isZombie) {
      this.playerController.spawn(14, 14, { deployFromSky: false, skinId });
      if (isTraining || isZombie) {
        const pref = this.profileStore.data.preferredWeapon || 'AR';
        this.playerController.slots[0] = createWeaponInstance(pref);
        this.playerController.slots[1] = createWeaponInstance(pref === 'SHOTGUN' ? 'AR' : 'SHOTGUN');
        this.playerController.shield = isZombie ? 50 : 0;
        this.playerController.medkits = 2;
        this.playerController.shields = 2;
      }
    } else {
      const dropAngle = Math.random() * Math.PI * 2;
      const dropR = 14 + Math.random() * 24;
      this.playerController.spawn(Math.cos(dropAngle) * dropR, Math.sin(dropAngle) * dropR, {
        deployFromSky,
        altitude: 68,
        skinId,
      });
    }

    // Bots ONLY spawn in OFFLINE_SOLO real match start (never in lobby, waiting area, training, zombie, or online)
    if (!this.isOnlineMatch && !isTraining && !isWaiting && this.activeMode === 'OFFLINE_SOLO') {
      const botCount = this.quality.settings?.botCount ?? 7;
      const botDiff = this.quality.settings?.botDifficulty;
      const mapId = this.quality.settings?.selectedMap || 'VEYRON_ISLAND';
      this.botManager.spawnBots(botCount, { difficulty: botDiff, mapId });
    }

    // Spawn remote players in online match
    if (this.isOnlineMatch && this.netClient.roomState) {
      this._spawnRemotePlayersFromRoom(this.netClient.roomState);
    }

    // Zombies ONLY spawn in ZOMBIE mode active match (Offline or Online Co-op)
    if (!isWaiting && isZombie) {
      this.zombieManager.setSeed(seed ?? 2026);
      this.zombieManager.startNextWave(14, 14);
      this.uiManager.addKillFeed('OUTBREAK', 'WAVE 1 INCOMING', 'ZOMBIE');
    }

    // Vehicles spawn in active playable matches only (never in Lobby, Menu, or Waiting Area)
    if (!isWaiting && this.vehicleManager) {
      this.vehicleManager.spawnDefaults();
    }

    this._matchElapsed = 0;
    this._zoneTickAccumulator = 0;
    this._nearbyLoot = null;
    this._nearbyDevice = null;
    this._nearbyCrate = null;

    this.cameraManager.yaw = 0;
    this.cameraManager.pitch = isWaiting ? -0.15 : -0.22;
    this.cameraManager.update(
      0.016,
      this.playerController.position,
      this.physicsManager,
      this.playerController.collider,
      { isDeploying: this.playerController.isDeploying }
    );
    this.sceneManager.updateSunTarget(
      this.playerController.position.x,
      this.playerController.position.z
    );
  }

  _spawnRemotePlayersFromRoom(room) {
    this._disposeRemotePlayers();
    const myId = this.profileStore.data.playerId;
    const me = room.slots.find((s) => s && s.playerId === myId);
    const myTeam = me?.teamId ?? 0;

    for (const slot of room.slots) {
      if (!slot || slot.playerId === myId) continue;
      const isMate = (room.mode === 'DUO' || room.mode === 'SQUAD') && slot.teamId === myTeam;
      const remote = new RemotePlayer(slot, this.sceneManager, isMate);
      this.remotePlayers.set(slot.playerId, remote);
    }
  }

  _disposeRemotePlayers() {
    for (const rp of this.remotePlayers.values()) {
      rp.dispose();
    }
    this.remotePlayers.clear();
  }

  _disposeMatchWorld() {
    this._spectating = false;
    this._spectateIndex = 0;
    this._spectateAngle = 0;
    this._burstQueue = 0;
    this._burstTimer = 0;
    this._burstWeaponId = null;
    this.uiManager?.hideAllResultsSpectator?.();
    this.audioManager?.stopVehicleEngine?.();
    this.audioManager?.setIndoorAcoustics?.(false);
    this.lobbyStage?.dispose();
    this._disposeRemotePlayers();
    this.botManager?.dispose();
    this.zombieManager?.dispose();
    this.vehicleManager?.dispose();
    this.trainingTargets?.dispose();
    this.playerController?.dispose();
    this.playerController = null;
    this.lootManager?.dispose();
    this.airdropManager?.dispose();
    this.safeZoneManager?.dispose();
    this.zoneDevices?.dispose();
    this.effectsManager?.dispose();
    this.throwableManager?.dispose();
    this.dynamicProps?.dispose();
    this.volumetricFog?.dispose();
    this.environmentManager?.dispose();
    this.environmentManager = null;

    this.sceneManager?.clearWorldObjects();
    this.physicsManager?.resetWorld();
  }

  _openModeScreen(targetState) {
    if (
      this.stateManager.is(GameState.MAIN_MENU) ||
      this.stateManager.is(GameState.PLAY_MENU) ||
      this.stateManager.is(GameState.MODE_SELECTION)
    ) {
      this.stateManager.transition(targetState);
    }
  }

  async launchMode(mode) {
    this.activeMode = mode || this.uiManager.selectedMode || 'OFFLINE_SOLO';
    this.uiManager.setModeError('');
    this.uiManager.setLobbyFeedback('');

    if (
      this.activeMode === 'OFFLINE_SOLO' ||
      this.activeMode === 'TRAINING_GROUND' ||
      this.activeMode === 'OFFLINE_ZOMBIE'
    ) {
      this._tryLockLandscape();
      this.isOnlineMatch = false;
      this._offlineReady = true;
      this._refreshLobbyVisuals();
      this.stateManager.transition(GameState.LOBBY);
      return;
    }

    if (this.activeMode === 'CUSTOM_ROOM') {
      await this._createOnlineRoom('CUSTOM');
      return;
    }

    const netMode =
      this.activeMode === 'ONLINE_DUO'
        ? 'DUO'
        : this.activeMode === 'ONLINE_SQUAD'
          ? 'SQUAD'
          : this.activeMode === 'ONLINE_ZOMBIE'
            ? 'ZOMBIE'
            : 'SOLO';

    this.isOnlineMatch = true;
    this.stateManager.transition(GameState.MATCHMAKING);
    this.uiManager.updateMatchmakingUI({
      mode: this.activeMode,
      playersFound: 0,
      status: 'CONNECTING TO SERVER...',
    });

    const conn = await this.netClient.connect(this.quality.settings.serverUrl, this.profileStore.data);
    if (!conn.ok) {
      this.uiManager.updateMatchmakingUI({
        mode: this.activeMode,
        playersFound: 0,
        status: 'CONNECTION FAILED',
        error: conn.error,
      });
      return;
    }

    const mmRes = await this.netClient.joinMatchmaking({
      mode: netMode,
      map: getActiveMapId(),
      playerId: this.profileStore.data.playerId,
      username: this.profileStore.data.username,
      level: this.profileStore.data.level,
      skinId: this.profileStore.data.selectedCharacter,
    });

    if (!mmRes.ok) {
      this.uiManager.updateMatchmakingUI({
        mode: this.activeMode,
        playersFound: 0,
        status: 'ERROR',
        error: mmRes.error,
      });
      return;
    }

    if (this.stateManager.is(GameState.MATCHMAKING) && mmRes.room) {
      this.stateManager.transition(GameState.LOBBY);
      this._syncOnlineRoomUI(mmRes.room);
    }
  }

  async _createOnlineRoom(mode = 'CUSTOM') {
    this.uiManager.setModeError('Connecting to server...');
    const conn = await this.netClient.connect(this.quality.settings.serverUrl, this.profileStore.data);
    if (!conn.ok) {
      this.uiManager.setModeError(conn.error);
      return;
    }

    this.isOnlineMatch = true;
    const res = await this.netClient.createRoom({
      mode,
      map: getActiveMapId(),
      isPrivate: true,
      playerId: this.profileStore.data.playerId,
      username: this.profileStore.data.username,
      level: this.profileStore.data.level,
      skinId: this.profileStore.data.selectedCharacter,
    });

    if (!res.ok) {
      this.uiManager.setModeError(res.error);
      return;
    }

    this.uiManager.setModeError('');
    this.stateManager.transition(GameState.LOBBY);
    this._syncOnlineRoomUI(res.room);
  }

  async _joinOnlineRoom(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) {
      this.uiManager.setModeError('Enter a valid room code first.');
      return;
    }
    this.uiManager.setModeError('Joining room...');
    const conn = await this.netClient.connect(this.quality.settings.serverUrl, this.profileStore.data);
    if (!conn.ok) {
      this.uiManager.setModeError(conn.error);
      return;
    }

    this.isOnlineMatch = true;
    const res = await this.netClient.joinRoom({
      roomCode: code,
      playerId: this.profileStore.data.playerId,
      username: this.profileStore.data.username,
      level: this.profileStore.data.level,
      skinId: this.profileStore.data.selectedCharacter,
    });

    if (!res.ok) {
      this.uiManager.setModeError(res.error);
      return;
    }

    this.uiManager.setModeError('');
    this.stateManager.transition(GameState.LOBBY);
    this._syncOnlineRoomUI(res.room);
  }

  _syncOnlineRoomUI(room) {
    if (!room) return;
    this.lobbyStage?.setRoster(room.slots, this.profileStore.data.playerId);
    this.uiManager.renderLobbyRoom(room, this.profileStore.data.playerId, true);
  }

  async _toggleLobbyReady() {
    if (!this.isOnlineMatch) {
      this._offlineReady = !this._offlineReady;
      this._refreshLobbyVisuals();
      return;
    }
    const me = this.netClient.roomState?.slots?.find(
      (s) => s && s.playerId === this.profileStore.data.playerId
    );
    const res = await this.netClient.setReady(!me?.ready);
    if (!res.ok) {
      this.uiManager.setLobbyFeedback(res.error);
    }
  }

  async _startFromLobby() {
    if (!this.stateManager.is(GameState.LOBBY)) return;
    this.uiManager.setLobbyFeedback('');

    if (!this.isOnlineMatch) {
      if (!this._offlineReady) {
        this.uiManager.setLobbyFeedback('Press READY before starting match.');
        return;
      }
      this.stateManager.transition(GameState.MATCH_PREPARATION);
      this._startOfflineWaitingArea();
      return;
    }

    const res = await this.netClient.startMatch();
    if (!res.ok) {
      this.uiManager.setLobbyFeedback(res.error);
    }
  }

  _startOfflineWaitingArea() {
    const isTraining = this.activeMode === 'TRAINING_GROUND';
    if (isTraining) {
      this.stateManager.transition(GameState.MATCH_START);
      this._buildPlayableWorld({ isWaiting: false, isTraining: true, deployFromSky: false });
      this.stateManager.transition(GameState.PLAYING);
      this.inputManager.setEnabled(true);
      if (!this.quality.isTouchDevice) this.inputManager.requestPointerLock();
      return;
    }

    this._buildPlayableWorld({ isWaiting: true, isTraining: false, deployFromSky: false });
    this._phaseCountdown = 2.5;
    this._lastCountdownSec = 3;
    this.stateManager.transition(GameState.WAITING_AREA);
    this.inputManager.setEnabled(true);
  }

  _handleOnlinePhaseEvent(payload) {
    const { phase, room } = payload;
    if (phase === 'MATCH_PREPARATION') {
      if (this.stateManager.is(GameState.LOBBY)) {
        this.stateManager.transition(GameState.MATCH_PREPARATION);
      }
    } else if (phase === 'WAITING_AREA') {
      this._buildPlayableWorld({ isWaiting: true, isTraining: false, deployFromSky: false });
      this._phaseCountdown = payload.countdownSec || 4;
      this.stateManager.transition(GameState.WAITING_AREA);
      this.inputManager.setEnabled(true);
    } else if (phase === 'COUNTDOWN') {
      this._phaseCountdown = payload.countdownSec || 3;
      this._lastCountdownSec = 4;
      this.audioManager.playMatchFound();
      if (this.stateManager.canTransition(GameState.COUNTDOWN)) {
        this.stateManager.transition(GameState.COUNTDOWN);
      }
    } else if (phase === 'PLAYING') {
      if (room) this.netClient.roomState = room;
      if (this.stateManager.canTransition(GameState.MATCH_START)) {
        this.stateManager.transition(GameState.MATCH_START);
      }
      const isZombieCoop = this.activeMode === 'ONLINE_ZOMBIE';
      this._buildPlayableWorld({
        isWaiting: false,
        isTraining: false,
        deployFromSky: !isZombieCoop,
        seed: payload.seed,
      });
      this.audioManager.playCountdownBeep(true);
      this.stateManager.transition(isZombieCoop ? GameState.PLAYING : GameState.DEPLOYMENT);
      this.inputManager.setEnabled(true);
      if (!this.quality.isTouchDevice) {
        this.inputManager.requestPointerLock();
      }
    }
  }

  _startOfflineBattleRoyaleDrop() {
    this.stateManager.transition(GameState.MATCH_START);
    const isZombie = this.activeMode === 'OFFLINE_ZOMBIE';
    this._buildPlayableWorld({
      isWaiting: false,
      isTraining: false,
      deployFromSky: !isZombie,
    });
    this.audioManager.playCountdownBeep(true);

    this.stateManager.transition(isZombie ? GameState.PLAYING : GameState.DEPLOYMENT);
    this.inputManager.setEnabled(true);
    if (!this.quality.isTouchDevice) {
      this.inputManager.requestPointerLock();
    }
  }

  async cancelMatchmaking() {
    await this.netClient.cancelMatchmaking();
    this.isOnlineMatch = false;
    this._buildLobbyShowcaseWorld();
    this.stateManager.transition(GameState.MODE_SELECTION);
  }

  async leaveLobby() {
    if (this.isOnlineMatch) {
      await this.netClient.leaveRoom();
      this.isOnlineMatch = false;
    }
    this._buildLobbyShowcaseWorld();
    this.stateManager.transition(GameState.MAIN_MENU);
  }

  _copyInviteCode() {
    const code = this.netClient.roomState?.roomCode;
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    this.uiManager.setLobbyFeedback(`Room code "${code}" ready to share!`);
  }

  pause() {
    if (this._backpackOpen) {
      this._backpackOpen = false;
      this.uiManager.setBackpackOpen(false);
      return;
    }
    if (
      !this.stateManager.is(GameState.PLAYING) &&
      !this.stateManager.is(GameState.DEPLOYMENT) &&
      !this.stateManager.is(GameState.WAITING_AREA)
    ) {
      return;
    }
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    this.stateManager.transition(GameState.PAUSED);
  }

  resume() {
    if (!this.stateManager.is(GameState.PAUSED)) return;
    const resumeState = this.playerController?.isDeploying ? GameState.DEPLOYMENT : GameState.PLAYING;
    this.stateManager.transition(resumeState);
    this.inputManager.setEnabled(true);
    if (!this.quality.isTouchDevice) {
      this.inputManager.requestPointerLock();
    }
  }

  restartMatch() {
    const cur = this.stateManager.state;
    if (cur !== GameState.PAUSED && cur !== GameState.PLAYING && cur !== GameState.RESULTS) {
      return;
    }
    if (this.isOnlineMatch) {
      this.returnToMainMenu();
      return;
    }
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    if (this.activeMode === 'TRAINING_GROUND') {
      this.stateManager.transition(GameState.MATCH_START);
      this._buildPlayableWorld({ isWaiting: false, isTraining: true, deployFromSky: false });
      this.stateManager.transition(GameState.PLAYING);
      this.inputManager.setEnabled(true);
    } else {
      this._startOfflineBattleRoyaleDrop();
    }
  }

  returnToMainMenu() {
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    if (this.isOnlineMatch) {
      this.netClient.leaveRoom();
      this.isOnlineMatch = false;
    }
    this._buildLobbyShowcaseWorld();
    this.stateManager.transition(GameState.MAIN_MENU);
  }

  toggleCamera() {
    const nextMode = this.cameraManager.toggleMode();
    if (this.playerController) {
      this.playerController.setFirstPerson(nextMode === 'FPS');
    }
    return nextMode;
  }

  _onFixedStep(fixedDt) {
    if (!this.stateManager.isSimulating() || !this.playerController) return;

    this.inputManager.updateMovementVector();
    const activeVehicle = this.playerController.inVehicle;
    if (activeVehicle && activeVehicle.alive) {
      const prevVehHp = activeVehicle.health ?? 100;
      this.vehicleManager.fixedUpdate(fixedDt, this.inputManager, (x, z, r) => {
        const obs = this.environmentManager?._buildingObstructions;
        if (!obs) return false;
        for (let i = 0; i < obs.length; i += 1) {
          if (Math.hypot(x - obs[i].x, z - obs[i].z) < Math.max(4, obs[i].r * 0.48) + r) {
            return true;
          }
        }
        return false;
      });
      if ((activeVehicle.health ?? prevVehHp) < prevVehHp) {
        this.audioManager.playVehicleCollision(Math.min(1, (prevVehHp - activeVehicle.health) / 20));
      }
      this.audioManager.updateVehicleEngine(
        true,
        activeVehicle.speedKmh ?? Math.abs(activeVehicle.speed || 0) * 3.6,
        Boolean(this.inputManager.handbrake),
        Math.abs(this.inputManager.moveY || 0) > 0.1
      );
      // Tire dust plumes behind moving vehicles (uses existing pooled GPU particle buffer)
      const vSpeed = activeVehicle.speedKmh ?? Math.abs(activeVehicle.speed || 0) * 3.6;
      if (vSpeed > 18 && Math.random() < Math.min(0.85, vSpeed / 75)) {
        const rearX = activeVehicle.position.x + Math.sin(activeVehicle.yaw) * 2.1;
        const rearZ = activeVehicle.position.z + Math.cos(activeVehicle.yaw) * 2.1;
        this.effectsManager?.particles?.emitFootDust(
          { x: rearX, y: activeVehicle.position.y + 0.12, z: rearZ },
          Math.min(1.6, vSpeed / 52),
          getActiveMapId() === 'REDROCK_CANYON'
        );
      }
      this.playerController.teleport(
        activeVehicle.position.x,
        activeVehicle.position.y + 0.55,
        activeVehicle.position.z
      );
      this.cameraManager.yaw += (activeVehicle.yaw - this.cameraManager.yaw) * Math.min(1, 2.2 * fixedDt);
    } else {
      this.audioManager.updateVehicleEngine(false);
      const wasDeploying = this.playerController.isDeploying;
      const wasGrounded = this.playerController.isGrounded;
      const prevVelY = this.playerController.velocity.y;
      this.playerController.fixedUpdate(
        fixedDt,
        this.inputManager,
        this.cameraManager.yaw,
        () => this.audioManager.playHeal(),
        () => {
          if (this.stateManager.is(GameState.DEPLOYMENT)) {
            this.stateManager.transition(GameState.PLAYING);
          }
        }
      );

      if (wasDeploying && !this.playerController.isDeploying && this.stateManager.is(GameState.DEPLOYMENT)) {
        this.stateManager.transition(GameState.PLAYING);
      }

      const px = this.playerController.position.x;
      const py = this.playerController.position.y;
      const pz = this.playerController.position.z;
      const inBuilding = this.environmentManager?.buildingSystem?.isInsideAnyBuilding?.(this.playerController.position) || null;
      const inWater = py < 0.1;
      const surface = inWater
        ? 'water'
        : inBuilding
          ? (inBuilding.kind === 'factory' || inBuilding.kind === 'military' || inBuilding.kind === 'harbor' ? 'metal' : 'concrete')
          : getRoadFactor(px, pz) > 0.3
            ? 'concrete'
            : (getActiveMapId() === 'REDROCK_CANYON' ? 'dirt' : 'grass');

      // Landing thud + subtle physical camera dip after airborne drop
      if (!wasGrounded && this.playerController.isGrounded && prevVelY < -4.2) {
        const impact = Math.abs(prevVelY);
        this.audioManager.playLanding(impact, surface);
        this.cameraManager?.applyRecoil?.(-Math.min(0.045, impact * 0.0022));
      }

      // Surface-aware, crouch-quieted footsteps
      if (this.playerController.isGrounded && this.playerController.horizontalSpeed > 1.4) {
        this.audioManager.playFootstep(
          this.playerController.isSprinting,
          inWater,
          surface,
          this.playerController.isCrouching
        );
      }

      // Biome & indoor/outdoor acoustic environment transitions
      let envKind = 'open';
      if (!inBuilding) {
        const pois = getMapPOIs(getActiveMapId());
        for (let i = 0; i < pois.length; i += 1) {
          const poi = pois[i];
          if (Math.hypot(px - poi.x, pz - poi.z) <= poi.r + 12) {
            envKind = poi.kind || 'open';
            break;
          }
        }
      }
      this.audioManager.updateEnvironmentAmbience(envKind, Boolean(inBuilding));
      this.vehicleManager?.fixedUpdate(fixedDt, { moveX: 0, moveY: 0, handbrake: true });
    }

    if (!this.isOnlineMatch && this.stateManager.is(GameState.PLAYING) && this.activeMode === 'OFFLINE_SOLO') {
      this._combatants.length = 0;
      this._combatants.push(this.playerController);
      for (let i = 0; i < this.botManager.bots.length; i += 1) {
        this._combatants.push(this.botManager.bots[i]);
      }
      this.botManager.fixedUpdate(fixedDt, {
        safeZone: this.safeZoneManager,
        lootManager: this.lootManager,
        airdropManager: this.airdropManager,
        mapId: this.quality.settings?.selectedMap || 'VEYRON_ISLAND',
        combatants: this._combatants,
        onFireWeapon: (bot, target) => this._handleBotFire(bot, target),
      });
    } else if (
      (this.activeMode === 'OFFLINE_ZOMBIE' || this.activeMode === 'ONLINE_ZOMBIE') &&
      this.stateManager.is(GameState.PLAYING)
    ) {
      const zombieTargets = [this.playerController, ...this.remotePlayers.values()];
      this.zombieManager.fixedUpdate(
        fixedDt,
        zombieTargets,
        (z, target, dmg) => {
          if (target === this.playerController && this.playerController.alive) {
            const res = this.playerController.takeDamage(dmg);
            this.audioManager.playZombieAttack();
            this.uiManager.triggerDamageFlash();
            if (res.shieldBroken) this.audioManager.playShieldBreak();
            if (res.eliminated) {
              this._finishMatch(false, 2);
            }
          }
        },
        (dist) => this.audioManager.playZombieGroan(Math.max(0, 1 - dist / 40)),
        (clearedWave) => {
          this.uiManager.addKillFeed('ZOMBIE HORDE', `WAVE ${clearedWave} CLEARED!`, '+AMMO');
            if (this.playerController?.alive) {
              this.playerController.shield = Math.min(100, this.playerController.shield + 40);
              this.playerController.grenades = Math.min(5, (this.playerController.grenades || 0) + 2);
              for (const s of this.playerController.slots) {
                if (s) s.reserve += WeaponDefs[s.id].magSize * 2;
              }
            }
        }
      );
    }
  }

  _handlePlayerCombat(dt) {
    const player = this.playerController;
    if (!player || !player.alive || player.isDeploying) return;
    if (this.stateManager.is(GameState.WAITING_AREA) || this.stateManager.is(GameState.COUNTDOWN)) return;

    if (this.inputManager.consumeReload()) {
      if (player.startReload()) {
        this.audioManager.playReload();
      }
    }

    this._nearbyCrate = this.airdropManager?.findNearestInteractable(player.position, 4.2) || null;
    this._nearbyDevice = this.zoneDevices?.findNearestReady(player.position, 3.2) || null;
    this._nearbyPickups = this.lootManager.findNearbyPickups(player.position, 3.2, 6);
    this._nearbyLoot = this._nearbyPickups[0] || null;

    const interactPressed = this.inputManager.consumeInteract();
    if (this._nearbyCrate && interactPressed) {
      this.airdropManager.openCrate(this._nearbyCrate);
    } else if (this._nearbyDevice && interactPressed) {
      const activated = this.zoneDevices.activate(
        this._nearbyDevice,
        player,
        this.safeZoneManager,
        this.audioManager
      );
      if (activated) {
        this.uiManager.addKillFeed('ZONE DEVICE', activated.message, activated.kind);
      }
    } else if (this._nearbyLoot) {
      const autoEligible =
        this.quality.settings.autoLoot &&
        ((this._nearbyLoot.type === LootType.AMMO &&
          player.slots.some((s) => s && isAmmoCompatible(this._nearbyLoot.itemId, s.id))) ||
          (this._nearbyLoot.type === LootType.MEDKIT && player.medkits < 2) ||
          (this._nearbyLoot.type === LootType.BANDAGE && player.bandages < 3) ||
          (this._nearbyLoot.type === LootType.SHIELD && player.shields < 2) ||
          (this._nearbyLoot.type === LootType.ENERGY && player.energyDrinks < 2) ||
          (this._nearbyLoot.type === LootType.WEAPON && !player.slots[1]));

      if (autoEligible || interactPressed) {
        this._collectLootForPlayer(this._nearbyLoot);
      }
    }

    const weapon = player.activeWeapon;
    if (!weapon) return;
    const def = getEffectiveWeaponStats(weapon);

    // Handle active 3-round burst queue (STRIKER-X3 PULSE)
    if (this._burstQueue > 0) {
      this._burstTimer -= dt;
      if (player.reloadTimer > 0 || player.healingType || weapon.id !== this._burstWeaponId) {
        this._burstQueue = 0;
      } else if (this._burstTimer <= 0) {
        if (weapon.mag > 0) {
          if (this.activeMode !== 'TRAINING_GROUND') weapon.mag -= 1;
          player.shotsFired += 1;
          player.triggerRecoilVisual();
          this.cameraManager.applyRecoil(def.recoilKick * 0.72);
          this.audioManager.playWeaponFire(def.id, def.fireVolume ?? 1.0);
          this.uiManager.minimap.addGunfirePing(player.position.x, player.position.z);
          this._fireRaycastShots(player, def);
          this._burstQueue -= 1;
          this._burstTimer = 0.068;
        } else {
          this._burstQueue = 0;
        }
      }
      return;
    }

    const trigger = def.automatic
      ? this.inputManager.fireHeld
      : this.inputManager.consumeFireJustPressed();

    if (trigger && player.fireCooldown <= 0 && player.reloadTimer <= 0 && !player.healingType) {
      if (weapon.mag <= 0) {
        if (weapon.reserve > 0) {
          if (player.startReload()) this.audioManager.playReload();
        } else {
          player.fireCooldown = 0.25;
          this.audioManager.playEmptyClick();
        }
        return;
      }

      if (this.activeMode !== 'TRAINING_GROUND') {
        weapon.mag -= 1;
      }
      player.fireCooldown = 1 / def.fireRate;
      player.shotsFired += 1;
      player.triggerRecoilVisual();
      this.cameraManager.applyRecoil(def.recoilKick);
      this.audioManager.playWeaponFire(def.id, def.fireVolume ?? 1.0);
      this.uiManager.minimap.addGunfirePing(player.position.x, player.position.z);

      this._fireRaycastShots(player, def);

      // Queue 2 follow-up rounds for 3-round BURST pulse rifle
      if (def.id === 'BURST' && weapon.mag > 0) {
        this._burstQueue = 2;
        this._burstTimer = 0.068;
        this._burstWeaponId = weapon.id;
      }
    }
  }

  _collectLootForPlayer(item) {
    if (!item || !this.playerController) return;
    const picked = this.lootManager.collectPickup(item.id);
    if (picked) {
      const accepted = this.playerController.collectPickup(picked, this.audioManager);
      if (!accepted) {
        this.lootManager.spawnPickup(picked.type, picked.x, picked.z, picked.weaponId, picked.y, {
          itemId: picked.itemId,
          rarity: picked.rarity,
        });
      } else {
        this.uiManager.addKillFeed('LOOT', picked.label, picked.rarity || 'PICKED');
      }
    }
  }

  _toggleBackpack() {
    this._backpackOpen = !this._backpackOpen;
    this.uiManager.setBackpackOpen(this._backpackOpen);
    if (this._backpackOpen) {
      this.inputManager.exitPointerLock();
      this.uiManager.inventoryController?.resetCache();
      this.uiManager.renderBackpack(this.playerController, this._nearbyPickups || []);
    }
  }

  _dropWeapon(slotIdx) {
    if (!this.playerController) return;
    const dropped = this.playerController.dropWeapon(
      typeof slotIdx === 'number' ? slotIdx : this.playerController.activeSlot
    );
    if (dropped) {
      const fx = this.playerController.position.x - Math.sin(this.cameraManager.yaw) * 1.1;
      const fz = this.playerController.position.z - Math.cos(this.cameraManager.yaw) * 1.1;
      this.lootManager.spawnPickup(LootType.WEAPON, fx, fz, dropped.id);
      this.uiManager.addKillFeed('DROPPED', WeaponDefs[dropped.id]?.shortName || dropped.id, 'GEAR');
    }
  }

  _pickupItemById(id) {
    const item = this.lootManager.getActiveItems().find((it) => it.id === id && it.active);
    if (item) {
      this._collectLootForPlayer(item);
    }
  }

  _throwFragGrenade() {
    const p = this.playerController;
    if (!p || !p.alive || p.isDeploying || p.inVehicle || !this.throwableManager) return;
    if ((p.grenades || 0) <= 0) {
      this.uiManager.addKillFeed('FRAG', 'NO GRENADES LEFT', '0');
      return;
    }
    p.grenades -= 1;
    const origin = new THREE.Vector3(p.position.x, p.position.y + 1.45, p.position.z);
    const dir = new THREE.Vector3();
    this.cameraManager.getAimDirection(dir);
    this.throwableManager.throwFrag(origin, dir);
    this.uiManager.addKillFeed('FRAG', `GRENADE THROWN (${p.grenades} LEFT)`, 'G');
  }

  _handleExplosion(pos, radius, maxDmg) {
    this.audioManager.playWeaponFire('SHOTGUN', 0.95);
    this.effectsManager.spawnExplosion(pos, radius);
    this.effectsManager.spawnImpact(pos, 0xff9f2b, 6);
    this.dynamicProps?.applyExplosionDamage(pos, radius, maxDmg);
    const player = this.playerController;
    if (!player) return;

    // Damage zombies inside blast radius
    if (this.zombieManager) {
      for (const z of this.zombieManager.zombies) {
        if (!z.alive) continue;
        const d = Math.hypot(z.position.x - pos.x, z.position.z - pos.z);
        if (d <= radius) {
          const dmg = Math.round(maxDmg * (1 - d / (radius * 1.15)));
          const handleToRemove = z.colliderHandle;
          const res = z.takeDamage(dmg);
          player.damageDealt += dmg;
          this.uiManager.triggerHitmarker(res.eliminated);
          if (res.eliminated) {
            if (handleToRemove !== null) this.zombieManager.colliderToZombie.delete(handleToRemove);
            player.kills += 1;
            this.zombieManager.totalSlain += 1;
            this.audioManager.playElimination();
            this.uiManager.showEliminationToast(z.callsign);
            this.lootManager.spawnPickup(LootType.AMMO, z.position.x, z.position.z);
          }
          if (this.isOnlineMatch) {
            this.netClient.sendZombieDamage({
              zombieId: z.id,
              wave: this.zombieManager.wave,
              damage: dmg,
              isHeadshot: false,
              eliminated: res.eliminated,
            });
          }
        }
      }
    }

    // Damage offline bots inside blast radius
    if (!this.isOnlineMatch && this.botManager) {
      for (const bot of this.botManager.bots) {
        if (!bot.alive) continue;
        const d = Math.hypot(bot.position.x - pos.x, bot.position.z - pos.z);
        if (d <= radius) {
          const dmg = Math.round(maxDmg * (1 - d / (radius * 1.15)));
          const res = bot.takeDamage(dmg);
          player.damageDealt += dmg;
          this.uiManager.triggerHitmarker(res.eliminated);
          if (res.eliminated) {
            this._onOpponentEliminated(bot, player.callsign, 'FRAG', true);
          }
        }
      }
    }
  }

  _tryManualPickup() {
    // Exit vehicle if currently driving
    if (this.playerController?.inVehicle) {
      const v = this.playerController.inVehicle;
      const exitPos = v.getExitPosition(this.physicsManager);
      v.occupiedBy = null;
      this.playerController.inVehicle = null;
      this.playerController.teleport(exitPos.x, exitPos.y, exitPos.z);
      this.playerController.setFirstPerson(this.cameraManager.mode === 'FPS');
      this.audioManager.stopVehicleEngine();
      this.audioManager.playVehicleExit();
      this.uiManager.addKillFeed('VEHICLE', `EXITED ${v.name}`, 'E');
      return;
    }
    // Enter nearby tactical vehicle
    if (this.playerController && this.vehicleManager) {
      const nearbyVeh = this.vehicleManager.findNearby(this.playerController.position, 4.8);
      if (nearbyVeh) {
        nearbyVeh.occupiedBy = this.playerController;
        this.playerController.inVehicle = nearbyVeh;
        this.playerController.isCrouching = false;
        this.playerController.setFirstPerson(this.cameraManager.mode === 'FPS');
        this.audioManager.playVehicleEnter();
        this.uiManager.addKillFeed('VEHICLE', `DRIVING ${nearbyVeh.name}`, 'E/F EXIT');
        return;
      }
    }
    if (this._nearbyCrate && !this._nearbyCrate.looted && this.playerController) {
      this.airdropManager.openCrate(this._nearbyCrate);
      this._nearbyCrate = null;
      return;
    }
    if (this._nearbyDevice && this.playerController) {
      const activated = this.zoneDevices.activate(
        this._nearbyDevice,
        this.playerController,
        this.safeZoneManager,
        this.audioManager
      );
      if (activated) {
        this.uiManager.addKillFeed('ZONE DEVICE', activated.message, activated.kind);
      }
      return;
    }
    if (this._nearbyLoot) {
      this._collectLootForPlayer(this._nearbyLoot);
    }
  }

  _findHitRemotePlayer(rayOrigin, rayDir, maxDist) {
    let best = null;
    let bestDist = maxDist;
    for (const remote of this.remotePlayers.values()) {
      if (!remote.alive) continue;
      const dx = remote.position.x - rayOrigin.x;
      const dy = remote.position.y + 1.05 - rayOrigin.y;
      const dz = remote.position.z - rayOrigin.z;
      const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
      if (proj < 0 || proj > bestDist) continue;
      const perpSq = dx * dx + dy * dy + dz * dz - proj * proj;
      if (perpSq <= 0.48 * 0.48) {
        best = { remote, dist: proj };
        bestDist = proj;
      }
    }
    return best;
  }

  _findAimAssistTarget(maxAngleRad = 0.11, maxRange = 95) {
    const camPos = this.cameraManager.camera.position;
    this.cameraManager.getAimDirection(this._aimDir);
    let bestTarget = null;
    let bestDot = Math.cos(maxAngleRad);

    const candidates = [];
    const isZombieMode =
      this.activeMode === 'OFFLINE_ZOMBIE' || this.activeMode === 'ONLINE_ZOMBIE';
    if (!this.isOnlineMatch) {
      for (const b of this.botManager.bots) {
        if (b.alive && !b.isDeploying) candidates.push({ x: b.position.x, y: b.position.y + 1.15, z: b.position.z, handle: b.colliderHandle });
      }
    } else {
      for (const r of this.remotePlayers.values()) {
        if (r.alive) candidates.push({ x: r.position.x, y: r.position.y + 1.15, z: r.position.z, handle: null });
      }
    }
    if (isZombieMode && this.zombieManager) {
      for (const z of this.zombieManager.zombies) {
        if (z.alive) candidates.push({ x: z.position.x, y: z.position.y + 1.1 * z.spec.scale, z: z.position.z, handle: z.colliderHandle });
      }
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const dx = c.x - camPos.x;
      const dy = c.y - camPos.y;
      const dz = c.z - camPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1.0 || dist > maxRange) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const dot = nx * this._aimDir.x + ny * this._aimDir.y + nz * this._aimDir.z;
      if (dot > bestDot) {
        // Line-of-sight guard so aim assist never locks behind solid walls
        const hit = this.physicsManager.castRay(
          camPos.x, camPos.y, camPos.z, nx, ny, nz, dist, this.playerController?.collider
        );
        if (!hit || hit.timeOfImpact >= dist - 0.8 || (c.handle !== null && hit.collider.handle === c.handle)) {
          bestDot = dot;
          bestTarget = { x: c.x, y: c.y, z: c.z, nx, ny, nz, dist };
        }
      }
    }
    return bestTarget;
  }

  _updateAimAssist(dt) {
    const mode = this.quality.settings?.aimAssist || 'MEDIUM';
    if (mode === 'OFF' || !this.playerController?.alive || this.playerController.isDeploying) {
      this.uiManager.setAimAssistActive(false);
      return;
    }
    const strength = mode === 'HIGH' ? 5.2 : mode === 'MEDIUM' ? 3.2 : 1.7;
    const cone = this.playerController.isAiming ? 0.13 : 0.095;
    const target = this._findAimAssistTarget(cone, 90);
    this.uiManager.setAimAssistActive(Boolean(target));

    if (target && (this.playerController.isAiming || this.inputManager.fireHeld)) {
      const targetYaw = Math.atan2(-target.nx, -target.nz);
      let dYaw = targetYaw - this.cameraManager.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const targetPitch = Math.asin(Math.max(-0.98, Math.min(0.98, target.ny)));
      const dPitch = targetPitch - this.cameraManager.pitch;
      const pull = Math.min(1, strength * dt);
      this.cameraManager.yaw += dYaw * pull;
      this.cameraManager.pitch = Math.max(-1.38, Math.min(1.38, this.cameraManager.pitch + dPitch * pull));
    }
  }

  _fireRaycastShots(player, def) {
    const spread = player.isAiming ? def.adsSpread : def.hipSpread;
    this._aimOrigin.copy(this.cameraManager.camera.position);
    this._muzzlePos.set(player.position.x, player.position.y + 1.4, player.position.z);

    const assistMode = this.quality.settings?.aimAssist || 'MEDIUM';
    const magPull = assistMode === 'HIGH' ? 0.55 : assistMode === 'MEDIUM' ? 0.35 : assistMode === 'LOW' ? 0.18 : 0;
    const magTarget = magPull > 0 ? this._findAimAssistTarget(0.085, def.range) : null;

    const tracerColor =
      def.id === 'BURST' ? 0xfb7185 :
      def.id === 'SNIPER' ? 0xfef08a :
      def.id === 'LMG' ? 0x38bdf8 :
      0xffcf70;
    this.effectsManager.spawnMuzzleFlash(this._muzzlePos, tracerColor, this._aimDir);

    for (let p = 0; p < def.pellets; p += 1) {
      this.cameraManager.getAimDirection(this._aimDir);
      if (magTarget && def.pellets === 1) {
        this._aimDir.x += (magTarget.nx - this._aimDir.x) * magPull;
        this._aimDir.y += (magTarget.ny - this._aimDir.y) * magPull;
        this._aimDir.z += (magTarget.nz - this._aimDir.z) * magPull;
      }
      this._aimDir.x += (Math.random() - 0.5) * spread;
      this._aimDir.y += (Math.random() - 0.5) * spread;
      this._aimDir.z += (Math.random() - 0.5) * spread;
      this._aimDir.normalize();

      const hit = this.physicsManager.castRay(
        this._aimOrigin.x,
        this._aimOrigin.y,
        this._aimOrigin.z,
        this._aimDir.x,
        this._aimDir.y,
        this._aimDir.z,
        def.range,
        player.collider
      );
      const envDist = hit ? hit.timeOfImpact : def.range;

      // Online Remote Player check (skip friendly-fire target override in co-op Zombie mode)
      const isZombieMode =
        this.activeMode === 'OFFLINE_ZOMBIE' || this.activeMode === 'ONLINE_ZOMBIE';
      if (this.isOnlineMatch && !isZombieMode) {
        const remoteHit = this._findHitRemotePlayer(this._aimOrigin, this._aimDir, envDist);
        if (remoteHit) {
          this._hitPoint.copy(this._aimOrigin).addScaledVector(this._aimDir, remoteHit.dist);
          this.effectsManager.spawnTracer(this._muzzlePos, this._hitPoint, tracerColor);
          this.effectsManager.spawnImpact(this._hitPoint, 0xef4444, 4);
          const isHead = this._hitPoint.y - remoteHit.remote.position.y >= 1.38;
          this.netClient.sendWeaponFire({
            weaponId: def.id,
            targetPlayerId: remoteHit.remote.playerId,
            isHeadshot: isHead,
            start: { x: this._muzzlePos.x, y: this._muzzlePos.y, z: this._muzzlePos.z },
            end: { x: this._hitPoint.x, y: this._hitPoint.y, z: this._hitPoint.z },
          });
          continue;
        }
      }

      if (hit) {
        this._hitPoint.copy(this._aimOrigin).addScaledVector(this._aimDir, hit.timeOfImpact);
        this.effectsManager.spawnTracer(this._muzzlePos, this._hitPoint);

        // Zombie Horde Mode target check (must run in BOTH Offline and Online Co-op Zombie mode)
        if (isZombieMode) {
          const hitZombie = this.zombieManager?.getZombieByColliderHandle(hit.collider.handle);
          if (hitZombie && hitZombie.alive) {
            const isHeadshot = this._hitPoint.y - hitZombie.position.y >= 1.35 * hitZombie.spec.scale;
            const dmg = def.damage * (isHeadshot ? 1.75 : 1);
            const handleToRemove = hitZombie.colliderHandle;
            const zRes = hitZombie.takeDamage(dmg);
            player.shotsHit += 1;
            player.damageDealt += dmg;
            this.effectsManager.spawnImpact(this._hitPoint, isHeadshot ? 0xfbbf24 : 0x22c55e, 5);
            this.uiManager.triggerHitmarker(isHeadshot);
            this.audioManager.playHitmarker(isHeadshot);
            if (zRes.eliminated) {
              if (handleToRemove !== null) this.zombieManager.colliderToZombie.delete(handleToRemove);
              player.kills += 1;
              this.zombieManager.totalSlain += 1;
              this.audioManager.playElimination();
              this.uiManager.showEliminationToast(hitZombie.callsign);
              this.lootManager.spawnPickup(LootType.AMMO, hitZombie.position.x, hitZombie.position.z);
            }
            if (this.isOnlineMatch) {
              this.netClient.sendZombieDamage({
                zombieId: hitZombie.id,
                wave: this.zombieManager.wave,
                damage: dmg,
                isHeadshot,
                eliminated: zRes.eliminated,
              });
              this.netClient.sendWeaponFire({
                weaponId: def.id,
                start: { x: this._muzzlePos.x, y: this._muzzlePos.y, z: this._muzzlePos.z },
                end: { x: this._hitPoint.x, y: this._hitPoint.y, z: this._hitPoint.z },
              });
            }
            continue;
          }
        }

        if (this.isOnlineMatch) {
          this.effectsManager.spawnImpact(this._hitPoint, 0xd1d5db, 3);
          this.netClient.sendWeaponFire({
            weaponId: def.id,
            start: { x: this._muzzlePos.x, y: this._muzzlePos.y, z: this._muzzlePos.z },
            end: { x: this._hitPoint.x, y: this._hitPoint.y, z: this._hitPoint.z },
          });
          continue;
        }

        // Training Target check
        if (this.activeMode === 'TRAINING_GROUND') {
          const tHit = this.trainingTargets.getTargetByColliderHandle(hit.collider.handle);
          if (tHit) {
            const res = this.trainingTargets.hitTarget(tHit, def.damage);
            this.effectsManager.spawnImpact(this._hitPoint, 0xfbbf24, 5);
            this.uiManager.triggerHitmarker(res.knocked);
            this.audioManager.playHitmarker(res.knocked);
            if (res.knocked) {
              player.kills += 1;
              this.uiManager.showEliminationToast(tHit.callsign);
            }
            continue;
          }
        }

        const hitBot = this.botManager.getBotByColliderHandle(hit.collider.handle);
        if (hitBot && hitBot.alive) {
          const hitZone = resolveHitZone(this._hitPoint.y - hitBot.position.y);
          const isHeadshot = hitZone === 'HEAD';
          const falloff = computeDistanceFalloff(hit.timeOfImpact, def.range || 160);
          const zoneMult = isHeadshot ? def.headshotMult : HIT_ZONE_MULT[hitZone] ?? 1.0;
          const dmg = Math.max(1, Math.round(def.damage * zoneMult * falloff));
          const result = hitBot.takeDamage(dmg, hitZone, player.position);

          player.shotsHit += 1;
          player.damageDealt += dmg;
          this.effectsManager.spawnImpact(this._hitPoint, isHeadshot ? 0xfbbf24 : 0xef4444, 5);
          this.uiManager.triggerHitmarker(isHeadshot);
          this.audioManager.playHitmarker(isHeadshot);
          if (result.shieldBroken) this.audioManager.playShieldBreak();

          if (result.eliminated) {
            this._onOpponentEliminated(hitBot, player.callsign, def.shortName, true);
          }
        } else {
          const propHit = this.dynamicProps?.applyBulletHit(
            hit.collider.handle,
            this._aimDir,
            def.damage
          );
          this.effectsManager.spawnImpact(
            this._hitPoint,
            propHit?.kind === 'BARREL' ? 0xf97316 : 0xd1d5db,
            propHit ? 5 : 3
          );
        }
      } else {
        this._hitPoint.copy(this._aimOrigin).addScaledVector(this._aimDir, Math.min(80, def.range));
        this.effectsManager.spawnTracer(this._muzzlePos, this._hitPoint);
      }
    }
  }

  _tryLockLandscape() {
    if (typeof window === 'undefined') return;
    if (this.quality.isTouchDevice && window.screen?.orientation?.lock) {
      window.screen.orientation.lock('landscape').catch(() => {});
    }
  }

  _handleBotFire(bot, target) {
    if (!bot.weapon || !target || !target.alive) return;
    const def = WeaponDefs[bot.weapon.id];

    this.audioManager.playWeaponFire(def.id, 0.72, {
      sourcePos: bot.position,
      listenerPos: this.playerController.position,
      listenerYaw: this.cameraManager.yaw,
      maxDist: 105,
    });
    this.uiManager.minimap.addGunfirePing(bot.position.x, bot.position.z);

    const originX = bot.position.x;
    const originY = bot.position.y + 1.42;
    const originZ = bot.position.z;

    const vsHuman = target === this.playerController;
    const tx = target.position.x - originX;
    const ty = target.position.y + (vsHuman ? 0.88 : 1.05) - originY;
    const tz = target.position.z - originZ;
    const len = Math.max(0.1, Math.hypot(tx, ty, tz));

    // Fair human spread scaled by active BotManager difficulty preset
    const diffSpread = this.botManager?.getDifficultyProfile?.().spreadMult ?? 1.0;
    const aiSpread = (vsHuman ? 0.145 : 0.095) * diffSpread;
    const dx = tx / len + (Math.random() - 0.5) * aiSpread;
    const dy = ty / len + (Math.random() - 0.5) * aiSpread * 0.7;
    const dz = tz / len + (Math.random() - 0.5) * aiSpread;
    const dLen = Math.hypot(dx, dy, dz);

    const hit = this.physicsManager.castRay(
      originX,
      originY,
      originZ,
      dx / dLen,
      dy / dLen,
      dz / dLen,
      def.range,
      bot.collider
    );

    this._botFireStart.set(originX, originY, originZ);
    if (hit) {
      this._botFireEnd.set(
        originX + (dx / dLen) * hit.timeOfImpact,
        originY + (dy / dLen) * hit.timeOfImpact,
        originZ + (dz / dLen) * hit.timeOfImpact
      );
      this.effectsManager.spawnTracer(this._botFireStart, this._botFireEnd);

      if (hit.collider.handle === this.playerController.colliderHandle) {
        const res = this.playerController.takeDamage(
          def.damage * 0.36,
          false,
          null,
          hit.timeOfImpact,
          def.range || 160
        );
        this.effectsManager.spawnImpact(this._botFireEnd, 0xef4444, 4);
        this.uiManager.triggerDamageFlash();
        if (res.shieldBroken) this.audioManager.playShieldBreak();
        if (res.armorBroken) this.uiManager.addKillFeed('GEAR', 'BODY ARMOR BROKEN', 'VEST');
        if (res.helmetBroken) this.uiManager.addKillFeed('GEAR', 'HELMET BROKEN', 'HLM');
        if (res.eliminated) {
          this._finishMatch(false, this.botManager.getAliveCount() + 1);
        }
      } else {
        const otherBot = this.botManager.getBotByColliderHandle(hit.collider.handle);
        if (otherBot && otherBot.alive) {
          const hitZone = resolveHitZone(this._botFireEnd.y - otherBot.position.y);
          const res = otherBot.takeDamage(def.damage * 0.85, hitZone, bot.position);
          this.effectsManager.spawnImpact(this._botFireEnd, 0xef4444, 3);
          if (res.eliminated) {
            this._onOpponentEliminated(otherBot, bot.callsign, def.shortName, false, bot);
          }
        }
      }
    }
  }

  _onOpponentEliminated(victimBot, killerName, weaponShort, killedByPlayer, killerBot = null) {
    this.lootManager.spawnDeathLoot(
      victimBot.position.x,
      victimBot.position.z,
      victimBot.weapon?.id || 'AR'
    );
    this.uiManager.addKillFeed(killerName, victimBot.callsign, weaponShort);

    if (killedByPlayer) {
      this.playerController.kills += 1;
      this.audioManager.playElimination();
      this.uiManager.showEliminationToast(victimBot.callsign);
    } else if (killerBot) {
      killerBot.kills += 1;
    }

    if (this.botManager.getAliveCount() === 0 && this.playerController.alive) {
      this._finishMatch(true, 1);
    }
  }

  _processZoneDamage(dt) {
    if (this.activeMode === 'TRAINING_GROUND') return;
    this._zoneTickAccumulator += dt;
    if (this._zoneTickAccumulator < 1.0) return;
    this._zoneTickAccumulator -= 1.0;

    const dmg = this.safeZoneManager.damagePerSec;

    if (
      !this.isOnlineMatch &&
      this.playerController?.alive &&
      !this.playerController.isDeploying
    ) {
      const outside = !this.safeZoneManager.isInsideZone(
        this.playerController.position.x,
        this.playerController.position.z
      );
      if (outside && !this._wasOutsideZone) {
        this.uiManager.addKillFeed('STORM WARNING', `OUTSIDE SAFE ZONE (-${dmg}/s)`, 'ALERT');
      } else if (!outside && this._wasOutsideZone) {
        this.uiManager.addKillFeed('SAFE ZONE', 'RETURNED TO SAFETY', 'OK');
      }
      this._wasOutsideZone = outside;
    }

    if (
      !this.isOnlineMatch &&
      this.playerController?.alive &&
      !this.playerController.isDeploying &&
      !this.safeZoneManager.isInsideZone(this.playerController.position.x, this.playerController.position.z)
    ) {
      const died = this.playerController.takeZoneDamage(dmg);
      this.uiManager.triggerDamageFlash();
      this.audioManager.playZoneCrackle();
      if (died) {
        this._finishMatch(false, this.botManager.getAliveCount() + 1);
        return;
      }
    }

    for (const bot of this.botManager.bots) {
      if (
        bot.alive &&
        !bot.isDeploying &&
        !this.safeZoneManager.isInsideZone(bot.position.x, bot.position.z)
      ) {
        const died = bot.takeZoneDamage(dmg);
        if (died) {
          this.uiManager.addKillFeed('THE ZONE', bot.callsign, 'STORM');
          if (this.botManager.getAliveCount() === 0 && this.playerController?.alive) {
            this._finishMatch(true, 1);
            return;
          }
        }
      }
    }
  }

  _finishMatch(isVictory, rank, overrideSurvivalSec = null) {
    if (this.stateManager.is(GameState.RESULTS)) return;
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();

    if (isVictory) {
      this.audioManager.playVictory();
    } else {
      this.audioManager.playDefeat();
    }

    const kills = this.playerController?.kills || 0;
    const survivalSec = overrideSurvivalSec ?? this._matchElapsed;
    const reward = this.profileStore.recordMatchOutcome({ isVictory, kills, survivalSec });
    this.uiManager.syncProfileHeader();

    const totalPlayers = this.isOnlineMatch
      ? Math.max(1, this.netClient.roomState?.playerCount || 1)
      : OFFLINE_TOTAL_PLAYERS;

    const canSpectate = !isVictory && this._getAliveSpectateTargets().length > 0;
    this.uiManager.showResults({
      isVictory,
      rank,
      totalPlayers,
      kills,
      damage: this.playerController?.damageDealt || 0,
      survivalSec,
      reward,
      canSpectate,
    });
    this.stateManager.transition(GameState.RESULTS);
  }

  _startLoop() {
    if (this._rafId !== null) return;
    this._lastTimeMs = performance.now();

    const tick = (nowMs) => {
      this._rafId = requestAnimationFrame(tick);
      this._frame(nowMs);
    };

    this._rafId = requestAnimationFrame(tick);
  }

  _frame(nowMs) {
    const dt = Math.min((nowMs - this._lastTimeMs) / 1000, 0.1);
    this._lastTimeMs = nowMs;

    this.cameraManager.setAspect(this.rendererManager.getAspect());

    if (!this.isOnlineMatch && this.stateManager.is(GameState.WAITING_AREA)) {
      this._phaseCountdown -= dt;
      if (this._phaseCountdown <= 0) {
        this._phaseCountdown = 3.0;
        this._lastCountdownSec = 4;
        this.stateManager.transition(GameState.COUNTDOWN);
      }
    } else if (this.stateManager.is(GameState.COUNTDOWN)) {
      this._phaseCountdown -= dt;
      const ceilSec = Math.ceil(this._phaseCountdown);
      if (ceilSec < this._lastCountdownSec && ceilSec > 0) {
        this._lastCountdownSec = ceilSec;
        this.audioManager.playCountdownBeep(false);
      }
      if (!this.isOnlineMatch && this._phaseCountdown <= 0) {
        this._startOfflineBattleRoyaleDrop();
      }
    }

    if (this.stateManager.isSimulating() && this.playerController) {
      this._elapsedTime += dt;
      if (this.stateManager.is(GameState.PLAYING) || this.stateManager.is(GameState.DEPLOYMENT)) {
        this._matchElapsed += dt;
      }

      const look = this.inputManager.consumeLookDeltas();
      if (look.mouseX !== 0 || look.mouseY !== 0) {
        this.cameraManager.applyLookDelta(look.mouseX, look.mouseY, false);
      }
      if (look.touchX !== 0 || look.touchY !== 0) {
        this.cameraManager.applyLookDelta(look.touchX, look.touchY, true);
      }

      if (this.perfMonitor?.visible) {
        const tp0 = performance.now();
        this.physicsManager.step(dt);
        this.perfMonitor.recordPhysicsMs(performance.now() - tp0);
      } else {
        this.physicsManager.step(dt);
      }
      this._handlePlayerCombat(dt);

      if (this.stateManager.is(GameState.PLAYING) && this.activeMode !== 'TRAINING_GROUND') {
        this.safeZoneManager.update(dt);
        this.airdropManager?.update(dt, this.safeZoneManager, this.effectsManager?.particles);
        this._processZoneDamage(dt);
      }

      this.lootManager.update(this._elapsedTime, this.playerController.position);
      this._updateAimAssist(dt);
      this.zoneDevices?.update(dt);
      this.effectsManager.update(dt);
      const isDesert = getActiveMapId() === 'REDROCK_CANYON';
      if (this.playerController?.alive) {
        this.effectsManager.particles?.updateAmbientDust(
          this.playerController.position,
          dt,
          isDesert
        );
        if (this.playerController.inVehicle) {
          const v = this.playerController.inVehicle;
          if (Math.abs(v.speed) > 4.5 && Math.random() < dt * 18) {
            this.effectsManager.particles?.emitFootDust(v.position, 1.65, isDesert);
          }
        } else if (
          this.playerController.isGrounded &&
          this.playerController.isSprinting &&
          this.playerController.horizontalSpeed > 5.0 &&
          Math.random() < dt * 11
        ) {
          this.effectsManager.particles?.emitFootDust(
            this.playerController.position,
            0.9,
            isDesert
          );
        }
      }
      this.throwableManager?.update(dt, (pos, radius, maxDmg) => {
        this._handleExplosion(pos, radius, maxDmg);
      });
      if (this.dynamicProps) {
        if (this.playerController?.alive) {
          if (this.playerController.inVehicle) {
            const v = this.playerController.inVehicle;
            this.dynamicProps.applyMoverBump(v.position, v.velocity, 1.85, 1.9);
          } else {
            this.dynamicProps.applyMoverBump(
              this.playerController.position,
              this.playerController.velocity,
              0.7,
              0.85
            );
          }
        }
        this.dynamicProps.sync((pos, radius, maxDmg) => {
          this._handleExplosion(pos, radius, maxDmg);
        });
      }
      this.trainingTargets?.update(dt);
      this.zombieManager?.updateVisuals(dt);
      this.vehicleManager?.updateVisuals();
      this.playerController.updateVisuals(dt, this.cameraManager.yaw);

      if (!this.isOnlineMatch) {
        this.botManager.updateVisuals(dt);
      } else {
        for (const remote of this.remotePlayers.values()) {
          remote.update(dt);
        }
        this.netClient.sendPlayerState(
          {
            x: this.playerController.position.x,
            y: this.playerController.position.y,
            z: this.playerController.position.z,
            yaw: this.cameraManager.yaw,
            isSprinting: this.playerController.isSprinting,
            isCrouching: this.playerController.isCrouching,
            isGrounded: this.playerController.isGrounded,
            isDeploying: this.playerController.isDeploying,
          },
          nowMs
        );
      }

      const activeDef = this.playerController.activeWeapon
        ? getEffectiveWeaponStats(this.playerController.activeWeapon)
        : null;
      const targetFov =
        this.playerController.inVehicle
          ? 76 + Math.min(8, Math.abs(this.playerController.inVehicle.speed) * 0.35)
          : this.playerController.isAiming && activeDef
            ? activeDef.adsFov
            : this.playerController.isSprinting
              ? 75
              : 70;

      const camPos = this._camFocusPos || (this._camFocusPos = new THREE.Vector3());
      camPos.copy(this.playerController.position);
      if (this.playerController.inVehicle) {
        camPos.y += 0.9;
      } else if (this.playerController.isCrouching) {
        camPos.y -= 0.48;
      }

      this.cameraManager.update(
        dt,
        camPos,
        this.physicsManager,
        this.playerController.collider,
        {
          targetFov,
          isAiming: this.playerController.isAiming && !this.playerController.inVehicle,
          isDeploying: this.playerController.isDeploying,
          weaponId: this.playerController.activeWeapon?.id,
          showViewmodel: this.playerController.alive && !this.playerController.inVehicle,
          isMoving: this.playerController.horizontalSpeed > 0.35,
          isSprinting: this.playerController.isSprinting,
          isReloading: this.playerController.reloadTimer > 0,
        }
      );

      this.environmentManager.update(this._elapsedTime, this.cameraManager.camera.position);
      this.volumetricFog?.update(this._elapsedTime, this.cameraManager.camera.position);
      this.sceneManager.updateSkyTime(this._elapsedTime);
      this.sceneManager.updateSunTarget(
        this.playerController.position.x,
        this.playerController.position.z
      );

      let aliveCount = this.playerController.alive ? 1 : 0;
      let totalPlayers = 1;
      let teamLabel = '';
      let teammates = [];

      if (this.isOnlineMatch && this.netClient.roomState) {
        const aliveRemote = [...this.remotePlayers.values()].filter((r) => r.alive).length;
        aliveCount += aliveRemote;
        totalPlayers = Math.max(1, this.netClient.roomState.playerCount || 1);
        const me = this.netClient.roomState.slots?.find(
          (s) => s && s.playerId === this.profileStore.data.playerId
        );
        if (
          me &&
          (this.netClient.roomState.mode === 'DUO' || this.netClient.roomState.mode === 'SQUAD')
        ) {
          teamLabel = `T${me.teamId + 1}`;
          teammates = [...this.remotePlayers.values()].filter((r) => r.isTeammate);
        }
      } else if (this.activeMode === 'OFFLINE_SOLO') {
        aliveCount += this.botManager.getAliveCount();
        totalPlayers = OFFLINE_TOTAL_PLAYERS;
      }

      this.uiManager.minimap.render(
        dt,
        this.playerController.position,
        this.cameraManager.yaw,
        this.safeZoneManager,
        this.zoneDevices,
        this.airdropManager
      );
      this.uiManager.updateHud(dt, {
        cameraMode: this.cameraManager.mode,
        player: this.playerController,
        safeZone: this.safeZoneManager,
        aliveCount,
        totalPlayers,
        nearbyLoot: this._nearbyLoot,
        nearbyPickups: this._nearbyPickups || [],
        nearbyDevice: this._nearbyDevice,
        nearbyCrate: this._nearbyCrate,
        nowMs,
        matchElapsed: this._matchElapsed,
        gameState: this.stateManager.state,
        countdownSec: this._phaseCountdown,
        teamLabel,
        teammates,
        isTraining: this.activeMode === 'TRAINING_GROUND',
        zombieWave: this.zombieManager?.wave || 0,
        zombieAlive: this.zombieManager?.getAliveCount() || 0,
        adsHeld: Boolean(this.inputManager?.adsHeld),
      });
    } else if (
      this.stateManager.is(GameState.MAIN_MENU) ||
      this.stateManager.is(GameState.PLAY_MENU) ||
      this.stateManager.is(GameState.MODE_SELECTION) ||
      this.stateManager.is(GameState.LOBBY) ||
      this.stateManager.is(GameState.MATCHMAKING)
    ) {
      this._elapsedTime += dt;
      this.lobbyStage?.update(dt, this.cameraManager.camera);
      this.environmentManager?.update(this._elapsedTime, this.cameraManager.camera.position);
      this.volumetricFog?.update(this._elapsedTime, this.cameraManager.camera.position);
      this.sceneManager.updateSkyTime(this._elapsedTime);
      this.sceneManager.updateSunTarget(14, 12);
      if (this.stateManager.is(GameState.MATCHMAKING)) {
        this.uiManager.tickMatchmakingTimer();
      }
    }

    if (this._spectating && this.stateManager.is(GameState.RESULTS)) {
      const list = this._getAliveSpectateTargets();
      if (list.length === 0) {
        this.exitSpectating();
      } else {
        const target = list[this._spectateIndex % list.length];
        this._spectateAngle = (this._spectateAngle || 0) + dt * 0.35;
        const p = target.position;
        const cx = p.x + Math.sin(this._spectateAngle) * 7.5;
        const cz = p.z + Math.cos(this._spectateAngle) * 7.5;
        const cy = Math.max(p.y + 4.2, getTerrainHeight(cx, cz) + 2.5);
        this.cameraManager.camera.position.set(cx, cy, cz);
        this.cameraManager.camera.lookAt(p.x, p.y + 1.2, p.z);
        if (this.uiManager.elements.spectatorName) {
          this.uiManager.elements.spectatorName.textContent = target.name;
        }
      }
    }

    this.environmentManager?.renderWaterReflection(
      this.rendererManager.renderer,
      this.sceneManager.scene,
      this.cameraManager.camera
    );
    this.rendererManager.render(this.sceneManager.scene, this.cameraManager.camera);
    this.perfMonitor?.update(
      dt,
      this.rendererManager,
      this.physicsManager,
      this.botManager?.getAliveCount?.() || 0
    );
  }

  _getAliveSpectateTargets() {
    const targets = [];
    if (this.botManager?.bots) {
      for (const b of this.botManager.bots) {
        if (b.alive) targets.push({ name: b.callsign, position: b.position });
      }
    }
    for (const rp of this.remotePlayers.values()) {
      if (rp.alive) targets.push({ name: rp.username || 'OPERATOR', position: rp.position });
    }
    return targets;
  }

  startSpectating() {
    const list = this._getAliveSpectateTargets();
    if (list.length === 0) return false;
    this._spectating = true;
    this._spectateIndex = 0;
    if (this.uiManager.elements.resultsScreen) {
      this.uiManager.elements.resultsScreen.dataset.wasResults = '1';
      this.uiManager.elements.resultsScreen.classList.remove('active');
    }
    this.uiManager.setSpectatorUI(true, list[0].name);
    return true;
  }

  cycleSpectateTarget() {
    const list = this._getAliveSpectateTargets();
    if (list.length === 0) {
      this.exitSpectating();
      return null;
    }
    this._spectateIndex = (this._spectateIndex + 1) % list.length;
    const t = list[this._spectateIndex];
    this.uiManager.setSpectatorUI(true, t.name);
    return t;
  }

  exitSpectating() {
    this._spectating = false;
    this.uiManager.setSpectatorUI(false);
    if (this.stateManager.is(GameState.RESULTS)) {
      this.uiManager.elements.resultsScreen?.classList.add('active');
    }
  }

  dispose() {
    this.perfMonitor?.dispose();
    this.perfMonitor = null;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._unsubscribeFixed?.();
    this._unsubscribeState?.();
    this.netClient?.disconnect();
    this.inputManager?.dispose();
    this._disposeMatchWorld();
    this.physicsManager?.destroyWorld();
    this.sceneManager?.dispose();
    this.rendererManager?.dispose();
    this.audioManager?.dispose();
    this._initialized = false;
  }
}
