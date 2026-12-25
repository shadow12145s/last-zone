import * as THREE from 'three';
import { GameState } from './GameState.js';
import { GameStateManager } from './GameStateManager.js';
import {
  QualityPresets,
  detectQualityProfile,
  saveUserSettings,
} from './QualityConfig.js';
import { SceneManager } from '../engine/SceneManager.js';
import { RendererManager } from '../engine/RendererManager.js';
import { PhysicsManager } from '../physics/PhysicsManager.js';
import { EnvironmentManager } from '../world/EnvironmentManager.js';
import { LootManager, LootType } from '../world/LootManager.js';
import { SafeZoneManager } from '../world/SafeZoneManager.js';
import { CombatEffectsManager } from '../combat/CombatEffectsManager.js';
import { PlayerController } from '../player/PlayerController.js';
import { BotManager } from '../ai/BotManager.js';
import { CameraManager } from '../camera/CameraManager.js';
import { InputManager } from '../input/InputManager.js';
import { UIManager } from '../ui/UIManager.js';
import { AudioManager } from '../audio/AudioManager.js';
import { WeaponDefs } from '../weapons/WeaponDefs.js';

const TOTAL_PARTICIPANTS = 8;
const BOT_CALLSIGNS = ['VORTEX', 'SPECTRE', 'KESTREL', 'TITAN', 'NOMAD', 'VIPER', 'APEX-7'];

/**
 * Top-level Battle Royale coordinator managing rendering, physics, combat,
 * AI bots, loot, safe zone, audio, and clean resource disposal.
 */
export class GameEngine {
  constructor(canvas) {
    if (!canvas) {
      throw new Error('GameEngine requires a valid canvas element.');
    }

    this.canvas = canvas;
    this.quality = detectQualityProfile();
    this.stateManager = new GameStateManager();
    this.uiManager = new UIManager(this.quality);
    this.audioManager = new AudioManager(
      this.quality.settings.masterVolume,
      this.quality.settings.muted
    );

    this.sceneManager = null;
    this.rendererManager = null;
    this.physicsManager = null;
    this.environmentManager = null;
    this.lootManager = null;
    this.safeZoneManager = null;
    this.effectsManager = null;
    this.playerController = null;
    this.botManager = null;
    this.cameraManager = null;
    this.inputManager = null;

    this._initialized = false;
    this._rafId = null;
    this._lastTimeMs = 0;
    this._elapsedTime = 0;
    this._matchElapsed = 0;
    this._countdownTimer = 0;
    this._lastCountdownSec = 0;
    this._zoneTickAccumulator = 0;
    this._nearbyLoot = null;
    this._unsubscribeFixed = null;
    this._unsubscribeState = null;

    // Pre-allocated combat scratch vectors
    this._aimOrigin = new THREE.Vector3();
    this._aimDir = new THREE.Vector3();
    this._muzzlePos = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
    this._botFireStart = new THREE.Vector3();
    this._botFireEnd = new THREE.Vector3();
    this._combatants = [];
  }

  async initialize() {
    if (this._initialized) {
      throw new Error('GameEngine.initialize() called more than once.');
    }
    this._initialized = true;

    this._unsubscribeState = this.stateManager.subscribe((nextState) => {
      this.uiManager.applyGameState(nextState);
    });

    this.stateManager.transition(GameState.LOADING);
    this.uiManager.setLoadingProgress(15, 'Creating Three.js renderer and scene...');

    this.sceneManager = new SceneManager(this.quality);
    this.rendererManager = new RendererManager(this.canvas, this.quality);
    this.cameraManager = new CameraManager(this.quality);
    this.cameraManager.setAspect(this.rendererManager.getAspect());

    this.inputManager = new InputManager(this.canvas, this.uiManager.elements);
    this.inputManager.setCallbacks({
      onUserInteract: () => {
        this.audioManager.unlock();
        this.audioManager.startAmbience();
      },
      onToggleCamera: () => this.toggleCamera(),
      onPauseRequested: () => this.pause(),
      onWheelZoom: (deltaY) => this.cameraManager?.adjustTpsDistance(deltaY),
      onSwitchSlot: (idx) => this.playerController?.switchSlot(idx),
      onToggleSlot: () => this.playerController?.toggleSlot(),
      onUseMedkit: () => this.playerController?.startHeal('MEDKIT'),
      onUseShield: () => this.playerController?.startHeal('SHIELD'),
    });

    this.uiManager.bindActions({
      onUiClick: () => {
        this.audioManager.unlock();
        this.audioManager.startAmbience();
        this.audioManager.playUiClick();
      },
      onEnterLobby: () => this.enterLobby(),
      onLaunchNow: () => this.launchFromLobby(),
      onCancelLobby: () => this.returnToMainMenu(),
      onResume: () => this.resume(),
      onRestart: () => this.restartMatch(),
      onPlayAgain: () => this.restartMatch(),
      onQuitToMenu: () => this.returnToMainMenu(),
      onPause: () => this.pause(),
      onToggleMute: () => {
        const nextMuted = !this.quality.settings.muted;
        this._applySettings({ ...this.quality.settings, muted: nextMuted });
        this.uiManager.syncSettingsControls(this.quality.settings);
      },
      onSwitchSlot: (idx) => this.playerController?.switchSlot(idx),
      onUseMedkit: () => this.playerController?.startHeal('MEDKIT'),
      onUseShield: () => this.playerController?.startHeal('SHIELD'),
      onManualPickup: () => this._tryManualPickup(),
      onSaveSettings: (updated) => this._applySettings(updated),
    });

    this.uiManager.setLoadingProgress(45, 'Initializing Rapier 3D physics...');
    this.physicsManager = new PhysicsManager();
    await this.physicsManager.initialize();

    this.lootManager = new LootManager(this.sceneManager);
    this.safeZoneManager = new SafeZoneManager(this.sceneManager);
    this.effectsManager = new CombatEffectsManager(this.sceneManager);
    this.botManager = new BotManager(this.sceneManager, this.physicsManager);

    this._unsubscribeFixed = this.physicsManager.onFixedStep((fixedDt) => {
      this._onFixedStep(fixedDt);
    });

    this.uiManager.setLoadingProgress(75, 'Building VEYRON ISLAND...');
    this._buildPreviewWorld();

    this.uiManager.setLoadingProgress(100, 'Ready');
    this.stateManager.transition(GameState.MAIN_MENU);
    this._startLoop();
  }

  _applySettings(updated) {
    this.quality.settings = updated;
    saveUserSettings(updated);

    const preset = QualityPresets[updated.qualityPreset] || QualityPresets.MEDIUM;
    this.quality.maxPixelRatio = preset.maxPixelRatio;
    this.quality.shadowMapSize = preset.shadowMapSize;
    this.quality.shadowsEnabled = preset.shadowsEnabled;

    if (this.rendererManager) {
      this.rendererManager.renderer.shadowMap.enabled = preset.shadowsEnabled;
      this.rendererManager.resize();
    }
    if (this.cameraManager) {
      this.cameraManager.mouseSensitivity = updated.mouseSensitivity;
      this.cameraManager.mobileSensitivity = updated.mobileSensitivity;
      this.cameraManager.setTpsDistance(updated.tpsDistance);
    }
    this.audioManager.setVolume(updated.masterVolume);
    this.audioManager.setMuted(updated.muted);
  }

  _buildPreviewWorld() {
    this._disposeMatchWorld();
    this.environmentManager = new EnvironmentManager(
      this.sceneManager,
      this.physicsManager,
      this.quality
    );
    this.environmentManager.build();
    this.uiManager.minimap.bakeTerrain();
  }

  _buildFullMatchWorld() {
    this._disposeMatchWorld();

    this.environmentManager = new EnvironmentManager(
      this.sceneManager,
      this.physicsManager,
      this.quality
    );
    this.environmentManager.build();

    this.lootManager.init(Date.now() & 0xffffff);
    this.safeZoneManager.init();
    this.effectsManager.init();
    this.uiManager.minimap.bakeTerrain();
    this.uiManager.clearKillFeed();

    this.playerController = new PlayerController(this.sceneManager, this.physicsManager);
    this.playerController.setFirstPerson(this.cameraManager.mode === 'FPS');

    const dropAngle = Math.random() * Math.PI * 2;
    const dropR = 14 + Math.random() * 24;
    this.playerController.spawn(
      Math.cos(dropAngle) * dropR,
      Math.sin(dropAngle) * dropR,
      { deployFromSky: true, altitude: 68 }
    );

    // Spawn 7 AI opponents only at MATCH_START
    this.botManager.spawnBots(7);

    this._matchElapsed = 0;
    this._zoneTickAccumulator = 0;
    this._nearbyLoot = null;

    this.cameraManager.yaw = 0;
    this.cameraManager.pitch = -0.32;
    this.cameraManager.update(
      0.016,
      this.playerController.position,
      this.physicsManager,
      this.playerController.collider,
      { isDeploying: true }
    );
    this.sceneManager.updateSunTarget(
      this.playerController.position.x,
      this.playerController.position.z
    );
  }

  _disposeMatchWorld() {
    this.botManager?.dispose();
    this.playerController?.dispose();
    this.playerController = null;
    this.lootManager?.dispose();
    this.safeZoneManager?.dispose();
    this.effectsManager?.dispose();
    this.environmentManager?.dispose();
    this.environmentManager = null;

    this.sceneManager?.clearWorldObjects();
    this.physicsManager?.resetWorld();
  }

  enterLobby() {
    this.audioManager.unlock();
    if (!this.stateManager.is(GameState.MAIN_MENU)) return;
    this.uiManager.populateLobbyRoster(BOT_CALLSIGNS);
    this.stateManager.transition(GameState.LOBBY);
    this.stateManager.transition(GameState.COUNTDOWN);
    this._countdownTimer = 3.0;
    this._lastCountdownSec = 4;
  }

  launchFromLobby() {
    if (
      !this.stateManager.is(GameState.LOBBY) &&
      !this.stateManager.is(GameState.COUNTDOWN)
    ) {
      return;
    }
    this._startBattleRoyaleMatch();
  }

  _startBattleRoyaleMatch() {
    this.stateManager.transition(GameState.MATCH_START);
    this._buildFullMatchWorld();
    this.audioManager.playCountdownBeep(true);

    this.stateManager.transition(GameState.DEPLOYMENT);
    this.inputManager.setEnabled(true);
    if (!this.quality.isTouchDevice) {
      this.inputManager.requestPointerLock();
    }
  }

  pause() {
    if (
      !this.stateManager.is(GameState.PLAYING) &&
      !this.stateManager.is(GameState.DEPLOYMENT)
    ) {
      return;
    }
    this._stateBeforePause = this.stateManager.state;
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    this.stateManager.transition(GameState.PAUSED);
  }

  resume() {
    if (!this.stateManager.is(GameState.PAUSED)) return;
    const resumeState =
      this.playerController?.isDeploying ? GameState.DEPLOYMENT : GameState.PLAYING;
    this.stateManager.transition(resumeState);
    this.inputManager.setEnabled(true);
    if (!this.quality.isTouchDevice) {
      this.inputManager.requestPointerLock();
    }
  }

  restartMatch() {
    const cur = this.stateManager.state;
    if (
      cur !== GameState.PAUSED &&
      cur !== GameState.PLAYING &&
      cur !== GameState.RESULTS
    ) {
      return;
    }

    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    this._startBattleRoyaleMatch();
  }

  returnToMainMenu() {
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();
    this._buildPreviewWorld();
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
    const wasDeploying = this.playerController.isDeploying;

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

    if (this.playerController.isGrounded && this.playerController.horizontalSpeed > 2.2) {
      this.audioManager.playFootstep(
        this.playerController.isSprinting,
        this.playerController.position.y < 0.1
      );
    }

    // Combatants list for bot awareness (reused without per-step allocation)
    this._combatants.length = 0;
    this._combatants.push(this.playerController);
    for (let i = 0; i < this.botManager.bots.length; i += 1) {
      this._combatants.push(this.botManager.bots[i]);
    }
    this.botManager.fixedUpdate(fixedDt, {
      safeZone: this.safeZoneManager,
      lootManager: this.lootManager,
      combatants: this._combatants,
      onFireWeapon: (bot, target) => this._handleBotFire(bot, target),
    });
  }

  _handlePlayerCombat(dt) {
    const player = this.playerController;
    if (!player || !player.alive || player.isDeploying) return;

    if (this.inputManager.consumeReload()) {
      if (player.startReload()) {
        this.audioManager.playReload();
      }
    }

    // Loot proximity & auto-loot
    this._nearbyLoot = this.lootManager.findNearestPickup(player.position, 2.5);
    if (this._nearbyLoot) {
      const autoEligible =
        this.quality.settings.autoLoot &&
        (this._nearbyLoot.type === LootType.AMMO ||
          (this._nearbyLoot.type === LootType.MEDKIT && player.medkits < 2) ||
          (this._nearbyLoot.type === LootType.SHIELD && player.shields < 2) ||
          (this._nearbyLoot.type === LootType.WEAPON && !player.slots[1]));

      if (autoEligible || this.inputManager.consumeInteract()) {
        this._collectLootForPlayer(this._nearbyLoot);
      }
    } else {
      this.inputManager.consumeInteract();
    }

    // Firing
    const weapon = player.activeWeapon;
    if (!weapon) return;
    const def = WeaponDefs[weapon.id];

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

      weapon.mag -= 1;
      player.fireCooldown = 1 / def.fireRate;
      player.shotsFired += 1;
      player.triggerRecoilVisual();
      this.cameraManager.applyRecoil(def.recoilKick);
      this.audioManager.playWeaponFire(def.id, 1.0);
      this.uiManager.minimap.addGunfirePing(player.position.x, player.position.z);

      this._fireRaycastShots(player, def);
    }
  }

  _collectLootForPlayer(item) {
    if (!item || !this.playerController) return;
    const picked = this.lootManager.collectPickup(item.id);
    if (picked) {
      const accepted = this.playerController.collectPickup(picked, this.audioManager);
      if (!accepted) {
        // Re-drop if inventory full
        this.lootManager.spawnPickup(picked.type, picked.x, picked.z, picked.weaponId, picked.y);
      }
    }
  }

  _tryManualPickup() {
    if (this._nearbyLoot) {
      this._collectLootForPlayer(this._nearbyLoot);
    }
  }

  _fireRaycastShots(player, def) {
    const spread = player.isAiming ? def.adsSpread : def.hipSpread;
    this._aimOrigin.copy(this.cameraManager.camera.position);
    this._muzzlePos.set(player.position.x, player.position.y + 1.4, player.position.z);

    for (let p = 0; p < def.pellets; p += 1) {
      this.cameraManager.getAimDirection(this._aimDir);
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

      if (hit) {
        this._hitPoint
          .copy(this._aimOrigin)
          .addScaledVector(this._aimDir, hit.timeOfImpact);
        this.effectsManager.spawnTracer(this._muzzlePos, this._hitPoint);

        const hitBot = this.botManager.getBotByColliderHandle(hit.collider.handle);
        if (hitBot && hitBot.alive) {
          const isHeadshot = this._hitPoint.y - hitBot.position.y >= 1.38;
          const dmg = def.damage * (isHeadshot ? def.headshotMult : 1);
          const result = hitBot.takeDamage(dmg);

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
          this.effectsManager.spawnImpact(this._hitPoint, 0xd1d5db, 3);
        }
      } else {
        this._hitPoint
          .copy(this._aimOrigin)
          .addScaledVector(this._aimDir, Math.min(80, def.range));
        this.effectsManager.spawnTracer(this._muzzlePos, this._hitPoint);
      }
    }
  }

  _handleBotFire(bot, target) {
    if (!bot.weapon || !target || !target.alive) return;
    const def = WeaponDefs[bot.weapon.id];

    const dist = bot.position.distanceTo(this.playerController.position);
    const audioFactor = Math.max(0, 1 - dist / 95);
    this.audioManager.playWeaponFire(def.id, audioFactor * 0.65);
    this.uiManager.minimap.addGunfirePing(bot.position.x, bot.position.z);

    const originX = bot.position.x;
    const originY = bot.position.y + 1.42;
    const originZ = bot.position.z;

    const tx = target.position.x - originX;
    const ty = target.position.y + 1.15 - originY;
    const tz = target.position.z - originZ;
    const len = Math.max(0.1, Math.hypot(tx, ty, tz));

    // AI spread for fair firefight feel
    const aiSpread = 0.065;
    const dx = tx / len + (Math.random() - 0.5) * aiSpread;
    const dy = ty / len + (Math.random() - 0.5) * aiSpread * 0.6;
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
        const res = this.playerController.takeDamage(def.damage * 0.65);
        this.effectsManager.spawnImpact(this._botFireEnd, 0xef4444, 4);
        this.uiManager.triggerDamageFlash();
        if (res.shieldBroken) this.audioManager.playShieldBreak();
        if (res.eliminated) {
          this._finishMatch(false, this.botManager.getAliveCount() + 1);
        }
      } else {
        const otherBot = this.botManager.getBotByColliderHandle(hit.collider.handle);
        if (otherBot && otherBot.alive) {
          const res = otherBot.takeDamage(def.damage * 0.85);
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
    this._zoneTickAccumulator += dt;
    if (this._zoneTickAccumulator < 1.0) return;
    this._zoneTickAccumulator -= 1.0;

    const dmg = this.safeZoneManager.damagePerSec;

    if (
      this.playerController?.alive &&
      !this.playerController.isDeploying &&
      !this.safeZoneManager.isInsideZone(this.playerController.position.x, this.playerController.position.z)
    ) {
      const died = this.playerController.takeZoneDamage(dmg);
      this.uiManager.triggerDamageFlash();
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

  _finishMatch(isVictory, rank) {
    if (this.stateManager.is(GameState.RESULTS)) return;
    this.inputManager.setEnabled(false);
    this.inputManager.exitPointerLock();

    if (isVictory) {
      this.audioManager.playVictory();
    }

    this.uiManager.showResults({
      isVictory,
      rank,
      totalPlayers: TOTAL_PARTICIPANTS,
      kills: this.playerController?.kills || 0,
      damage: this.playerController?.damageDealt || 0,
      survivalSec: this._matchElapsed,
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

    if (this.stateManager.is(GameState.COUNTDOWN)) {
      this._countdownTimer -= dt;
      const ceilSec = Math.ceil(this._countdownTimer);
      if (ceilSec < this._lastCountdownSec && ceilSec > 0) {
        this._lastCountdownSec = ceilSec;
        this.audioManager.playCountdownBeep(false);
      }
      this.uiManager.setLobbyCountdown(this._countdownTimer);
      if (this._countdownTimer <= 0) {
        this._startBattleRoyaleMatch();
      }
    }

    if (this.stateManager.isSimulating() && this.playerController) {
      this._elapsedTime += dt;
      this._matchElapsed += dt;

      const look = this.inputManager.consumeLookDeltas();
      if (look.mouseX !== 0 || look.mouseY !== 0) {
        this.cameraManager.applyLookDelta(look.mouseX, look.mouseY, false);
      }
      if (look.touchX !== 0 || look.touchY !== 0) {
        this.cameraManager.applyLookDelta(look.touchX, look.touchY, true);
      }

      this.physicsManager.step(dt);
      this._handlePlayerCombat(dt);

      this.safeZoneManager.update(dt);
      this._processZoneDamage(dt);

      this.lootManager.update(this._elapsedTime);
      this.effectsManager.update(dt);
      this.playerController.updateVisuals(dt, this.cameraManager.yaw);
      this.botManager.updateVisuals(dt);

      const activeDef = this.playerController.activeWeapon
        ? WeaponDefs[this.playerController.activeWeapon.id]
        : null;
      const targetFov = this.playerController.isAiming && activeDef
        ? activeDef.adsFov
        : this.playerController.isSprinting
          ? 75
          : 70;

      this.cameraManager.update(
        dt,
        this.playerController.position,
        this.physicsManager,
        this.playerController.collider,
        {
          targetFov,
          isAiming: this.playerController.isAiming,
          isDeploying: this.playerController.isDeploying,
        }
      );

      this.environmentManager.update(this._elapsedTime);
      this.sceneManager.updateSunTarget(
        this.playerController.position.x,
        this.playerController.position.z
      );

      const aliveCount =
        (this.playerController.alive ? 1 : 0) + this.botManager.getAliveCount();

      this.uiManager.minimap.render(
        dt,
        this.playerController.position,
        this.cameraManager.yaw,
        this.safeZoneManager
      );
      this.uiManager.updateHud(dt, {
        cameraMode: this.cameraManager.mode,
        player: this.playerController,
        safeZone: this.safeZoneManager,
        aliveCount,
        totalPlayers: TOTAL_PARTICIPANTS,
        nearbyLoot: this._nearbyLoot,
        nowMs,
      });
    } else if (
      this.stateManager.is(GameState.MAIN_MENU) ||
      this.stateManager.is(GameState.LOBBY) ||
      this.stateManager.is(GameState.COUNTDOWN)
    ) {
      // Orbit camera cinematically over VEYRON ISLAND in menu without simulating gameplay
      this._elapsedTime += dt;
      const orbitAngle = this._elapsedTime * 0.12;
      this.cameraManager.camera.position.set(
        Math.cos(orbitAngle) * 78,
        38,
        Math.sin(orbitAngle) * 78
      );
      this.cameraManager.camera.lookAt(0, 8, 0);
      this.environmentManager?.update(this._elapsedTime);
      this.sceneManager.updateSunTarget(0, 0);
    }

    this.rendererManager.render(this.sceneManager.scene, this.cameraManager.camera);
  }

  dispose() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._unsubscribeFixed?.();
    this._unsubscribeState?.();
    this.inputManager?.dispose();
    this._disposeMatchWorld();
    this.physicsManager?.destroyWorld();
    this.sceneManager?.dispose();
    this.rendererManager?.dispose();
    this.audioManager?.dispose();
    this._initialized = false;
  }
}
