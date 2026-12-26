import * as THREE from 'three';
import { getTerrainHeight } from '../world/TerrainNoise.js';
import { getMapPOIs } from '../world/MapPOIs.js';
import { WeaponDefs, WEAPON_IDS, createWeaponInstance } from '../weapons/WeaponDefs.js';
import { NavGrid } from './NavGrid.js';
import { buildWeaponMesh } from '../weapons/WeaponBuilder.js';
import { getMaterialLibrary, createContactShadowMesh } from '../engine/MaterialLibrary.js';
import {
  LootType,
  WEAPON_RARITY,
  BACKPACK_CAPS,
  isAmmoCompatible,
} from '../world/LootDefs.js';
import {
  calculateDamage,
  HIT_ZONES,
  HELMET_MAX_DURABILITY,
  ARMOR_MAX_DURABILITY,
} from '../combat/DamageSystem.js';

const CAPSULE_RADIUS = 0.4;
const CAPSULE_HALF_HEIGHT = 0.55;
const CAPSULE_CENTER_TO_FEET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;
const MAP_BOUND = 285;

const RARITY_RANK = Object.freeze({
  COMMON: 1,
  UNCOMMON: 2,
  RARE: 3,
  EPIC: 4,
  LEGENDARY: 5,
});

const BOT_ARMOR_COLORS = [
  0x991b1b,
  0x1e40af,
  0x065f46,
  0x6b21a8,
  0x9a3412,
  0x374151,
  0x0f766e,
];

export const BOT_AI_STATES = Object.freeze({
  IDLE: 'IDLE',
  PATROL: 'PATROL',
  EXPLORE: 'EXPLORE',
  SEARCH: 'SEARCH',
  LOOT: 'LOOT',
  ALERT: 'ALERT',
  COMBAT: 'COMBAT',
  RETREAT: 'RETREAT',
  HEAL: 'HEAL',
  FOLLOW_ZONE: 'FOLLOW_ZONE',
});

/**
 * Advanced AI opponent driven by Rapier KinematicCharacterController and a 10-state
 * tactical Battle Royale FSM (TASK 11).
 * Uses shared DamageSystem, LootDefs, LootManager, and MapPOIs without cheating.
 */
export class BotController {
  constructor(id, callsign, colorIndex, sceneManager, physicsManager) {
    this.id = id;
    this.callsign = callsign;
    this.colorHex = BOT_ARMOR_COLORS[colorIndex % BOT_ARMOR_COLORS.length];
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;

    this.alive = true;
    this.isDeploying = true;
    this.health = 100;
    this.shield = 25;
    this.kills = 0;

    // Equipment & durability (shared with DamageSystem)
    this.helmetLevel = 0;
    this.helmetDurability = 0;
    this.armorLevel = 0;
    this.armorDurability = 0;
    this.backpackLevel = 0;

    // Dual weapon slots & supplies
    this.weapon = null;
    this.secondaryWeapon = null;
    this.medkits = 1;
    this.bandages = 1;
    this.shields = 1;
    this.energyDrinks = 0;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.healTimer = 0;
    this._activeHealKind = null;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.isGrounded = false;
    this.yaw = 0;

    this._body = null;
    this._collider = null;
    this._controller = null;

    // 10-state tactical FSM
    this._aiState = BOT_AI_STATES.PATROL;
    this._role = ['RUSHER', 'FLANKER', 'TACTICAL'][id % 3];
    this._decisionTimer = 0;
    this._idleTimer = 0;
    this._alertTimer = 0;
    this._searchTimer = 0;
    this._strafeDir = id % 2 === 0 ? 1 : -1;
    this._strafeTimer = 0;
    this._burstRemaining = 0;
    this._burstPauseTimer = 0;
    this._jumpDodgeTimer = 1.6 + Math.random() * 2.5;
    this._stuckTimer = 0;
    this._avoidTimer = 0;
    this._avoidBias = 0;
    this._navPath = null;
    this._navCooldown = 0;
    this._lastCheckPos = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._lastKnownEnemyPos = new THREE.Vector3();
    this._hasLastKnownEnemy = false;
    this._targetEnemy = null;
    this._visitedPois = new Set();

    // Animation state
    this._animPhase = Math.random() * Math.PI * 2;
    this._scanOffset = id % 3;
    this._desiredYaw = 0;
    this._retreatTimer = 0;
    this._recoilAnim = 0;
    this._hitFlashTimer = 0;
    this._deathAnimActive = false;
    this._deathAnimTimer = 0;

    this._root = new THREE.Group();
    this._root.name = `Bot_${callsign}`;
    this._chute = null;
    this._gunMesh = null;
    this._parts = {};
    this._matArmor = null;

    this._desiredDelta = { x: 0, y: 0, z: 0 };
    this._nextPos = { x: 0, y: 0, z: 0 };
    this._tmpDir = new THREE.Vector3();
  }

  get backpackCount() {
    return this.medkits + this.bandages + this.shields + this.energyDrinks;
  }

  get backpackCap() {
    return BACKPACK_CAPS[this.backpackLevel] ?? 4;
  }

  spawn(x, z, startAltitude = 62) {
    const groundY = getTerrainHeight(x, z);
    const spawnY = Math.max(groundY + 12, startAltitude);

    const handle = this.physicsManager.createKinematicPlayer(
      x,
      spawnY + CAPSULE_CENTER_TO_FEET,
      z,
      CAPSULE_RADIUS,
      CAPSULE_HALF_HEIGHT
    );
    this._body = handle.body;
    this._collider = handle.collider;
    this._controller = handle.controller;

    this.position.set(x, spawnY, z);
    this._lastCheckPos.copy(this.position);
    this._targetPos.set(x + (Math.random() - 0.5) * 18, groundY, z + (Math.random() - 0.5) * 18);

    const starterPool = ['AR', 'SMG', 'BURST', 'AR', 'LMG', 'PISTOL', 'SHOTGUN'];
    const wId = starterPool[this.id % starterPool.length] || WEAPON_IDS[0];
    this.weapon = createWeaponInstance(wId);
    this.weapon.mag = Math.max(4, Math.floor(this.weapon.mag * 0.8));

    this._buildMesh();
    this.sceneManager.addWorldObject(this._root);
  }

  _buildMesh() {
    this._root.clear();
    const mats = getMaterialLibrary();
    const matBody = new THREE.MeshStandardMaterial({
      color: 0x262f3b,
      map: mats.armorFabricTex || null,
      roughness: 0.78,
      flatShading: true,
    });
    const matArmor = new THREE.MeshStandardMaterial({
      color: this.colorHex,
      roughness: 0.52,
      metalness: 0.25,
      flatShading: true,
    });
    this._matArmor = matArmor;
    const matSkin = new THREE.MeshStandardMaterial({ color: 0xdcb494, roughness: 0.85, flatShading: true });
    const matVisor = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });

    this._root.add(createContactShadowMesh(0.7));

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.31), matBody);
    torso.position.y = 1.12;
    torso.castShadow = true;
    this._root.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.37), matArmor);
    vest.position.y = 1.16;
    vest.castShadow = true;
    this._root.add(vest);

    const pGeo = new THREE.BoxGeometry(0.22, 0.13, 0.26);
    const pL = new THREE.Mesh(pGeo, matArmor);
    pL.position.set(-0.38, 1.4, 0);
    pL.rotation.z = 0.2;
    const pR = pL.clone();
    pR.position.x = 0.38;
    pR.rotation.z = -0.2;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.1, 0.34), mats.rubber);
    belt.position.y = 0.81;
    this._root.add(pL, pR, belt);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
    head.position.y = 1.62;
    head.castShadow = true;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.2, 0.4), matArmor);
    helmet.position.set(0, 1.74, 0.01);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.1, 0.07), matVisor);
    visor.position.set(0, 1.65, -0.18);
    this._root.add(head, helmet, visor);

    const makeArm = (px) => {
      const pivot = new THREE.Group();
      pivot.position.set(px, 1.38, 0);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.27, 0.17), matBody);
      upper.position.y = -0.14;
      upper.castShadow = true;
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.27, 0.15), matArmor);
      fore.position.y = -0.39;
      fore.castShadow = true;
      pivot.add(upper, fore);
      this._root.add(pivot);
      return pivot;
    };

    const makeLeg = (px) => {
      const pivot = new THREE.Group();
      pivot.position.set(px, 0.78, 0);
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.22), matArmor);
      thigh.position.y = -0.16;
      thigh.castShadow = true;
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.28, 0.2), matBody);
      shin.position.y = -0.46;
      shin.castShadow = true;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.14, 0.28), mats.rubber);
      boot.position.set(0, -0.66, -0.04);
      pivot.add(thigh, shin, boot);
      this._root.add(pivot);
      return pivot;
    };

    this._parts.armL = makeArm(-0.39);
    this._parts.armR = makeArm(0.39);
    this._parts.legL = makeLeg(-0.15);
    this._parts.legR = makeLeg(0.15);

    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.4, 0.19), matArmor);
    pack.position.set(0, 1.15, 0.24);
    this._root.add(pack);

    this._refreshGunMesh();

    const chuteGroup = new THREE.Group();
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(2.1, 1.1, 7),
      new THREE.MeshStandardMaterial({ color: this.colorHex, roughness: 0.8, flatShading: true })
    );
    canopy.position.y = 3.6;
    chuteGroup.add(canopy);
    this._root.add(chuteGroup);
    this._chute = chuteGroup;
  }

  _refreshGunMesh() {
    if (!this._parts.armR) return;
    if (this._gunMesh && this._gunMesh.parent) {
      this._gunMesh.parent.remove(this._gunMesh);
      this._gunMesh.traverse((c) => {
        c.geometry?.dispose?.();
        if (Array.isArray(c.material)) c.material.forEach((m) => m?.dispose?.());
        else c.material?.dispose?.();
      });
      this._gunMesh = null;
    }
    const wId = this.weapon?.id || 'AR';
    const gun = buildWeaponMesh(wId);
    gun.scale.setScalar(0.95);
    gun.position.set(0, -0.4, -0.24);
    this._parts.armR.add(gun);
    this._gunMesh = gun;
  }

  _turnTowardYaw(targetYaw, dt, speed = 8.0) {
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, speed * dt);
  }

  _switchToSecondaryIfBetter() {
    if (!this.secondaryWeapon) return false;
    const secAmmo = this.secondaryWeapon.mag + this.secondaryWeapon.reserve;
    const curAmmo = this.weapon ? this.weapon.mag + this.weapon.reserve : 0;
    if (curAmmo <= 0 && secAmmo > 0) {
      const prev = this.weapon;
      this.weapon = this.secondaryWeapon;
      this.secondaryWeapon = prev;
      this.reloadTimer = 0;
      this._refreshGunMesh();
      return true;
    }
    return false;
  }

  get collider() {
    return this._collider;
  }

  get colliderHandle() {
    return this._collider ? this._collider.handle : null;
  }

  notifyDamaged(attackerPos) {
    if (!this.alive || !attackerPos) return;
    this._lastKnownEnemyPos.set(attackerPos.x, attackerPos.y || this.position.y, attackerPos.z);
    this._hasLastKnownEnemy = true;
    this._searchTimer = 4.5;
    if (this._aiState !== BOT_AI_STATES.COMBAT && this._aiState !== BOT_AI_STATES.RETREAT) {
      this._aiState = this.health < 35 ? BOT_AI_STATES.RETREAT : BOT_AI_STATES.ALERT;
      this._alertTimer = 0.2;
      this._desiredYaw = Math.atan2(
        -(attackerPos.x - this.position.x),
        -(attackerPos.z - this.position.z)
      );
    }
  }

  takeDamage(amount, hitZone = HIT_ZONES.BODY, attackerPos = null) {
    if (!this.alive) return { hit: false, shieldBroken: false, eliminated: false };

    const res = calculateDamage({
      baseDamage: amount,
      hitZone,
      distance: 0,
      applyZoneMult: false,
      helmetLevel: this.helmetLevel,
      helmetDurability: this.helmetDurability,
      armorLevel: this.armorLevel,
      armorDurability: this.armorDurability,
      shield: this.shield,
      health: this.health,
    });

    this.helmetLevel = res.nextHelmetLevel;
    this.helmetDurability = res.nextHelmetDurability;
    this.armorLevel = res.nextArmorLevel;
    this.armorDurability = res.nextArmorDurability;
    this.shield = res.nextShield;
    this.health = res.nextHealth;
    this._hitFlashTimer = 0.14;

    if (attackerPos) {
      this.notifyDamaged(attackerPos);
    }

    if (res.eliminated) {
      this.alive = false;
      this._deathAnimActive = true;
      this._deathAnimTimer = 0;
      return { hit: true, shieldBroken: res.shieldBroken, eliminated: true };
    }
    return { hit: true, shieldBroken: res.shieldBroken, eliminated: false };
  }

  takeZoneDamage(amount) {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount);
    this._hitFlashTimer = 0.12;
    if (this.health <= 0) {
      this.alive = false;
      this._deathAnimActive = true;
      this._deathAnimTimer = 0;
      return true;
    }
    return false;
  }

  fixedUpdate(dt, context) {
    if (!this.alive || !this._body || !this._collider || !this._controller) return;

    const { safeZone, lootManager, combatants, onFireWeapon, tickCount, difficultyProfile, mapId, airdropManager } = context;
    const diff = difficultyProfile || {
      sightRange: 64,
      reactionDelay: 0.42,
      spreadMult: 1.0,
      decisionInterval: 0.24,
      burstPauseMult: 1.0,
      healThreshold: 48,
      dodgeChance: 0.45,
      turnSpeed: 8.6,
      lootRadius: 34,
    };

    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this._recoilAnim > 0) this._recoilAnim = Math.max(0, this._recoilAnim - dt * 6);
    if (this._hitFlashTimer > 0) this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
    if (this._retreatTimer > 0) this._retreatTimer -= dt;
    if (this._burstPauseTimer > 0) this._burstPauseTimer -= dt;

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0 && this.weapon) {
        const def = WeaponDefs[this.weapon.id];
        const needed = def.magSize - this.weapon.mag;
        const load = Math.min(needed, this.weapon.reserve);
        this.weapon.mag += load;
        this.weapon.reserve -= load;
      }
    }

    // Parachute Deployment glide
    if (this.isDeploying) {
      this.velocity.y = -11.5;
      this._tmpDir.set(
        this._targetPos.x - this.position.x,
        0,
        this._targetPos.z - this.position.z
      );
      const dist = this._tmpDir.length();
      if (dist > 1) {
        this._tmpDir.normalize();
        this.velocity.x = this._tmpDir.x * 7.5;
        this.velocity.z = this._tmpDir.z * 7.5;
        this.yaw = Math.atan2(-this._tmpDir.x, -this._tmpDir.z);
      } else {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }

      this._moveCharacter(dt);
      if (this.isGrounded || this.position.y <= getTerrainHeight(this.position.x, this.position.z) + 0.6) {
        this.isDeploying = false;
        if (this._chute) this._chute.visible = false;
      }
      return;
    }

    // Staggered AI perception & tactical decision
    this._decisionTimer -= dt;
    this._strafeTimer -= dt;
    if (this._strafeTimer <= 0) {
      this._strafeTimer = 0.8 + Math.random() * 1.1;
      this._strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    if (this._decisionTimer <= 0 && tickCount % 3 === this._scanOffset) {
      this._decisionTimer = diff.decisionInterval;
      this._evaluateAI(safeZone, lootManager, combatants, diff, mapId, airdropManager);
    }

    // Execute current AI state
    let moveSpeed = 5.6;
    let moveX = 0;
    let moveZ = 0;

    if (this._aiState === BOT_AI_STATES.IDLE) {
      this._idleTimer -= dt;
      this._turnTowardYaw(this._desiredYaw + Math.sin(this._animPhase * 0.4) * 0.6, dt, 2.5);
      if (this._idleTimer <= 0) {
        this._aiState = BOT_AI_STATES.PATROL;
      }
    } else if (this._aiState === BOT_AI_STATES.HEAL) {
      moveSpeed = 3.2;
      this.healTimer += dt;
      moveX = Math.cos(this._animPhase * 0.5) * 0.35;
      moveZ = Math.sin(this._animPhase * 0.5) * 0.35;
      const healDuration = this._activeHealKind === 'BANDAGE' || this._activeHealKind === 'ENERGY' ? 1.05 : 1.5;
      if (this.healTimer >= healDuration) {
        this.healTimer = 0;
        if (this._activeHealKind === 'MEDKIT' && this.medkits > 0) {
          this.medkits -= 1;
          this.health = Math.min(100, this.health + 50);
        } else if (this._activeHealKind === 'BANDAGE' && this.bandages > 0) {
          this.bandages -= 1;
          this.health = Math.min(100, this.health + 20);
        } else if (this._activeHealKind === 'SHIELD' && this.shields > 0) {
          this.shields -= 1;
          this.shield = Math.min(100, this.shield + 50);
        } else if (this._activeHealKind === 'ENERGY' && this.energyDrinks > 0) {
          this.energyDrinks -= 1;
          this.health = Math.min(100, this.health + 15);
          this.shield = Math.min(100, this.shield + 25);
        }
        this._activeHealKind = null;
        this._aiState = BOT_AI_STATES.PATROL;
      }
    } else if (this._aiState === BOT_AI_STATES.ALERT) {
      this._alertTimer -= dt;
      if (this._targetEnemy && this._targetEnemy.alive) {
        const ex = this._targetEnemy.position.x - this.position.x;
        const ez = this._targetEnemy.position.z - this.position.z;
        this._desiredYaw = Math.atan2(-ex, -ez);
      }
      this._turnTowardYaw(this._desiredYaw, dt, diff.turnSpeed);
      if (this._alertTimer <= 0) {
        this._aiState =
          this._targetEnemy && this._targetEnemy.alive
            ? BOT_AI_STATES.COMBAT
            : this._hasLastKnownEnemy
              ? BOT_AI_STATES.SEARCH
              : BOT_AI_STATES.PATROL;
      }
    } else if (this._aiState === BOT_AI_STATES.COMBAT && this._targetEnemy && this._targetEnemy.alive) {
      const ex = this._targetEnemy.position.x - this.position.x;
      const ez = this._targetEnemy.position.z - this.position.z;
      const dist = Math.hypot(ex, ez);
      const dirX = dist > 0.01 ? ex / dist : 0;
      const dirZ = dist > 0.01 ? ez / dist : -1;

      this._lastKnownEnemyPos.copy(this._targetEnemy.position);
      this._hasLastKnownEnemy = true;

      this._desiredYaw = Math.atan2(-dirX, -dirZ);
      this._turnTowardYaw(this._desiredYaw, dt, diff.turnSpeed);

      const strafeX = -dirZ * this._strafeDir;
      const strafeZ = dirX * this._strafeDir;
      const preferredDist = this._role === 'RUSHER' ? 12 : this._role === 'FLANKER' ? 20 : 28;
      let approach = dist > preferredDist + 6 ? 0.72 : dist < preferredDist - 6 ? -0.55 : 0;
      if (this.health < 35 || this._retreatTimer > 0) {
        approach = -0.88;
      }

      moveX = dirX * approach + strafeX * (this._role === 'FLANKER' ? 0.92 : 0.72);
      moveZ = dirZ * approach + strafeZ * (this._role === 'FLANKER' ? 0.92 : 0.72);
      moveSpeed = this.health < 35 ? 6.9 : this._role === 'RUSHER' ? 6.4 : 5.5;

      // Difficulty-tuned jump dodge
      if (this.isGrounded && dist < 30 && Math.random() < diff.dodgeChance) {
        this._jumpDodgeTimer -= dt;
        if (this._jumpDodgeTimer <= 0) {
          this.velocity.y = 7.9;
          this._jumpDodgeTimer = 2.4 + Math.random() * 2.8;
        }
      }

      // Reload or switch to loaded secondary weapon
      if (this.weapon && this.weapon.mag <= 0 && this.reloadTimer <= 0) {
        if (!this._switchToSecondaryIfBetter() && this.weapon.reserve > 0) {
          this.reloadTimer = WeaponDefs[this.weapon.id].reloadTime;
          this._retreatTimer = 1.1;
        }
      } else if (
        this.weapon &&
        this.weapon.mag > 0 &&
        this.reloadTimer <= 0 &&
        this.fireCooldown <= 0 &&
        this._burstPauseTimer <= 0 &&
        this._hasLineOfSight(this._targetEnemy)
      ) {
        const def = WeaponDefs[this.weapon.id];
        if (this._burstRemaining <= 0) {
          this._burstRemaining = def.automatic ? 2 + Math.floor(Math.random() * 3) : 1;
        }
        this.weapon.mag -= 1;
        this._burstRemaining -= 1;
        this._recoilAnim = 1.0;
        this.fireCooldown = (1 / def.fireRate) * (1.25 + Math.random() * 0.45);
        if (this._burstRemaining <= 0) {
          this._burstPauseTimer = (0.35 + Math.random() * 0.5) * diff.burstPauseMult;
        }
        onFireWeapon(this, this._targetEnemy);
      }
    } else if (this._aiState === BOT_AI_STATES.RETREAT) {
      const ref = this._targetEnemy?.alive
        ? this._targetEnemy.position
        : this._hasLastKnownEnemy
          ? this._lastKnownEnemyPos
          : null;
      if (ref) {
        const awayX = this.position.x - ref.x;
        const awayZ = this.position.z - ref.z;
        const d = Math.max(0.1, Math.hypot(awayX, awayZ));
        const perpX = -awayZ / d * this._strafeDir * 0.45;
        const perpZ = awayX / d * this._strafeDir * 0.45;
        moveX = awayX / d + perpX;
        moveZ = awayZ / d + perpZ;
        this._desiredYaw = Math.atan2(-moveX, -moveZ);
        this._turnTowardYaw(this._desiredYaw, dt, diff.turnSpeed);
        moveSpeed = 7.4;
      }
      if (this._retreatTimer <= 0) {
        this._aiState = this._canStartHeal(diff.healThreshold) ? BOT_AI_STATES.HEAL : BOT_AI_STATES.PATROL;
      }
    } else {
      // Navigation states: PATROL, EXPLORE, SEARCH, LOOT, FOLLOW_ZONE
      if (this._navCooldown > 0) this._navCooldown -= dt;
      let goalX = this._targetPos.x;
      let goalZ = this._targetPos.z;
      if (this._navPath && this._navPath.length > 0) {
        const wp = this._navPath[0];
        if (Math.hypot(wp.x - this.position.x, wp.z - this.position.z) < 1.6) {
          this._navPath.shift();
        }
        if (this._navPath.length > 0) {
          goalX = this._navPath[0].x;
          goalZ = this._navPath[0].z;
        } else {
          this._navPath = null;
        }
      }

      const tx = goalX - this.position.x;
      const tz = goalZ - this.position.z;
      const dist = Math.hypot(tx, tz);
      if (dist > 1.8) {
        moveX = tx / dist;
        moveZ = tz / dist;

        // Lightweight whisker obstacle steering every 0.2s; trigger local A* only when blocked
        this._avoidTimer -= dt;
        if (this._avoidTimer <= 0) {
          this._avoidTimer = 0.2;
          this._avoidBias = this._computeAvoidanceBias(moveX, moveZ);
          if (this._avoidBias !== 0 && !this._navPath && this._navCooldown <= 0) {
            this._navPath = NavGrid.findLocalPath(
              this.physicsManager,
              this.position,
              this._targetPos,
              this._collider
            );
            this._navCooldown = 1.6;
          }
        }
        if (this._avoidBias !== 0) {
          const sx = -moveZ * this._avoidBias;
          const sz = moveX * this._avoidBias;
          moveX = moveX * 0.42 + sx * 0.9;
          moveZ = moveZ * 0.42 + sz * 0.9;
        }

        this._desiredYaw = Math.atan2(-moveX, -moveZ);
        this._turnTowardYaw(this._desiredYaw, dt, Math.min(8.5, diff.turnSpeed));
        moveSpeed =
          this._aiState === BOT_AI_STATES.FOLLOW_ZONE
            ? 8.4
            : this._aiState === BOT_AI_STATES.EXPLORE || this._aiState === BOT_AI_STATES.SEARCH
              ? 6.8
              : 5.8;
      } else if (this._aiState === BOT_AI_STATES.SEARCH) {
        this._searchTimer -= dt;
        this._turnTowardYaw(this._desiredYaw + Math.sin(this._animPhase * 0.9) * 1.1, dt, 4.5);
        if (this._searchTimer <= 0) {
          this._hasLastKnownEnemy = false;
          this._aiState = BOT_AI_STATES.PATROL;
        }
      } else if (this._aiState === BOT_AI_STATES.PATROL) {
        this._aiState = BOT_AI_STATES.IDLE;
        this._idleTimer = 0.7 + Math.random() * 0.9;
      }

      // Opportunistic loot pickup near feet
      if (lootManager) {
        const nearby = lootManager.findNearestPickup(this.position, 2.3);
        if (nearby) {
          this._collectLoot(nearby, lootManager);
        }
      }
      // Opportunistic supply crate opening
      if (airdropManager) {
        const crate = airdropManager.findNearestInteractable(this.position, 3.8);
        if (crate && !crate.looted) {
          airdropManager.openCrate(crate);
        }
      }
    }

    const len = Math.hypot(moveX, moveZ);
    if (len > 0.001) {
      moveX /= len;
      moveZ /= len;
    }

    this.velocity.x += (moveX * moveSpeed - this.velocity.x) * Math.min(1, 10 * dt);
    this.velocity.z += (moveZ * moveSpeed - this.velocity.z) * Math.min(1, 10 * dt);

    // Jump if stuck on obstacle while trying to move
    if (len > 0.2 && this.isGrounded) {
      const movedDist = this.position.distanceTo(this._lastCheckPos);
      if (movedDist < 0.025) {
        this._stuckTimer += dt;
        if (this._stuckTimer > 0.45) {
          this.velocity.y = 8.4;
          this._stuckTimer = 0;
          this._strafeDir = -this._strafeDir;
        }
      } else {
        this._stuckTimer = 0;
      }
    }
    this._lastCheckPos.copy(this.position);

    if (!this.isGrounded) {
      this.velocity.y = Math.max(-34, this.velocity.y - 22 * dt);
    } else if (this.velocity.y < 0) {
      this.velocity.y = -0.5;
    }

    this._moveCharacter(dt);
  }

  _computeAvoidanceBias(dirX, dirZ) {
    if (!this.physicsManager?.castRay) return 0;
    const eyeY = this.position.y + 1.0;
    const front = this.physicsManager.castRay(
      this.position.x,
      eyeY,
      this.position.z,
      dirX,
      0,
      dirZ,
      3.4,
      this._collider
    );
    if (!front || front.timeOfImpact > 3.1) return 0;

    // Probe left & right whiskers (±38 deg) to steer around walls/buildings
    const cos = 0.788;
    const sin = 0.616;
    const lx = dirX * cos - dirZ * sin;
    const lz = dirX * sin + dirZ * cos;
    const rx = dirX * cos + dirZ * sin;
    const rz = -dirX * sin + dirZ * cos;

    const hitL = this.physicsManager.castRay(this.position.x, eyeY, this.position.z, lx, 0, lz, 4.5, this._collider);
    const hitR = this.physicsManager.castRay(this.position.x, eyeY, this.position.z, rx, 0, rz, 4.5, this._collider);
    const distL = hitL ? hitL.timeOfImpact : 4.5;
    const distR = hitR ? hitR.timeOfImpact : 4.5;
    return distL >= distR ? 1 : -1;
  }

  _hasLineOfSight(other) {
    if (!other || !other.alive) return false;
    const eyeY = this.position.y + 1.5;
    const targetY = other.position.y + 1.3;
    const dx = other.position.x - this.position.x;
    const dy = targetY - eyeY;
    const dz = other.position.z - this.position.z;
    const len = Math.hypot(dx, dy, dz);
    if (len <= 0.1) return true;
    const hit = this.physicsManager.castRay(
      this.position.x,
      eyeY,
      this.position.z,
      dx / len,
      dy / len,
      dz / len,
      len,
      this._collider
    );
    return !hit || hit.collider.handle === other.colliderHandle;
  }

  _canStartHeal(healThreshold) {
    if (this.health < healThreshold && (this.medkits > 0 || this.bandages > 0)) {
      this._activeHealKind = this.medkits > 0 ? 'MEDKIT' : 'BANDAGE';
      return true;
    }
    if (this.shield < 30 && (this.shields > 0 || this.energyDrinks > 0)) {
      this._activeHealKind = this.shields > 0 ? 'SHIELD' : 'ENERGY';
      return true;
    }
    return false;
  }

  _moveCharacter(dt) {
    this._desiredDelta.x = this.velocity.x * dt;
    this._desiredDelta.y = this.velocity.y * dt;
    this._desiredDelta.z = this.velocity.z * dt;

    this._controller.computeColliderMovement(this._collider, this._desiredDelta);
    const resolved = this._controller.computedMovement();
    this.isGrounded = this._controller.computedGrounded();

    const cur = this._body.translation();
    this._nextPos.x = Math.max(-MAP_BOUND, Math.min(MAP_BOUND, cur.x + resolved.x));
    this._nextPos.y = Math.max(-2.0, cur.y + resolved.y);
    this._nextPos.z = Math.max(-MAP_BOUND, Math.min(MAP_BOUND, cur.z + resolved.z));

    this._body.setNextKinematicTranslation(this._nextPos);
    this.position.set(
      this._nextPos.x,
      this._nextPos.y - CAPSULE_CENTER_TO_FEET,
      this._nextPos.z
    );
  }

  _evaluateAI(safeZone, lootManager, combatants, diff, mapId, airdropManager) {
    // 1. Safe Zone urgency always wins
    const outsideDist = safeZone ? safeZone.distanceOutside(this.position.x, this.position.z) : 0;
    const nearEdge =
      safeZone &&
      Math.hypot(this.position.x - safeZone.currentX, this.position.z - safeZone.currentZ) >
        safeZone.currentRadius * 0.86;

    if (outsideDist > 0 || nearEdge) {
      this._aiState = BOT_AI_STATES.FOLLOW_ZONE;
      this._targetEnemy = null;
      const angle = Math.random() * Math.PI * 2;
      const r = (safeZone.targetRadius || 30) * 0.42 * Math.random();
      this._targetPos.set(
        safeZone.targetX + Math.cos(angle) * r,
        0,
        safeZone.targetZ + Math.sin(angle) * r
      );
      return;
    }

    // 2. Scan for visible enemy within difficulty sightRange (never ignore an enemy in front of you to pop a shield!)
    let closestEnemy = null;
    let closestDist = diff.sightRange || 64;
    for (let i = 0; i < combatants.length; i += 1) {
      const other = combatants[i];
      if (!other.alive || other === this || other.isDeploying) continue;
      const d = this.position.distanceTo(other.position);
      if (d < closestDist && this._hasLineOfSight(other)) {
        closestDist = d;
        closestEnemy = other;
      }
    }

    const hasAmmo =
      (this.weapon && this.weapon.mag + this.weapon.reserve > 0) ||
      (this.secondaryWeapon && this.secondaryWeapon.mag + this.secondaryWeapon.reserve > 0);

    if (closestEnemy && hasAmmo) {
      this._lastKnownEnemyPos.copy(closestEnemy.position);
      this._hasLastKnownEnemy = true;
      this._searchTimer = 4.0;
      const wasEngaging =
        this._aiState === BOT_AI_STATES.COMBAT || this._aiState === BOT_AI_STATES.ALERT;
      this._targetEnemy = closestEnemy;

      if (this.health < 30 && closestDist < 22) {
        this._aiState = BOT_AI_STATES.RETREAT;
        this._retreatTimer = 1.6;
      } else if (!wasEngaging) {
        this._aiState = BOT_AI_STATES.ALERT;
        this._alertTimer = diff.reactionDelay;
      } else if (this._aiState !== BOT_AI_STATES.ALERT) {
        this._aiState = BOT_AI_STATES.COMBAT;
      }
      return;
    }

    // 3. Heal when out of direct enemy sightline (or if already actively healing)
    if (this._aiState !== BOT_AI_STATES.HEAL && this._canStartHeal(diff.healThreshold)) {
      this._aiState = BOT_AI_STATES.HEAL;
      this.healTimer = 0;
      return;
    }
    if (this._aiState === BOT_AI_STATES.HEAL) {
      return;
    }

    // 4. Search last known enemy position if LOS recently broke
    if (this._hasLastKnownEnemy && this._searchTimer > 0) {
      this._targetEnemy = null;
      this._aiState = BOT_AI_STATES.SEARCH;
      this._targetPos.copy(this._lastKnownEnemyPos);
      return;
    }

    this._targetEnemy = null;

    // 5. Seek nearby unlooted airdrop crate within 65m
    if (airdropManager?.crates) {
      for (let i = 0; i < airdropManager.crates.length; i += 1) {
        const c = airdropManager.crates[i];
        if (c.state === 'FALLING' || c.looted) continue;
        const d = Math.hypot(c.x - this.position.x, c.z - this.position.z);
        if (d < 65 && (!safeZone || safeZone.distanceOutside(c.x, c.z) <= 0)) {
          this._aiState = BOT_AI_STATES.LOOT;
          this._targetPos.set(c.x, c.groundY, c.z);
          return;
        }
      }
    }

    // 6. Seek prioritized useful loot
    if (lootManager) {
      const items = lootManager.getActiveItems();
      let bestLoot = null;
      let bestScore = 0;
      const maxR = diff.lootRadius || 34;
      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (!it.active) continue;
        const d = Math.hypot(it.x - this.position.x, it.z - this.position.z);
        if (d > maxR) continue;
        const priority = this._scoreLootItem(it);
        if (priority <= 0) continue;
        const score = priority / (1 + d * 0.08);
        if (score > bestScore) {
          bestScore = score;
          bestLoot = it;
        }
      }
      if (bestLoot) {
        this._aiState = BOT_AI_STATES.LOOT;
        this._targetPos.set(bestLoot.x, bestLoot.y, bestLoot.z);
        return;
      }
    }

    // 7. Explore unvisited POIs inside safe zone or patrol locally
    if (this.position.distanceTo(this._targetPos) < 4.5 || this._aiState === BOT_AI_STATES.LOOT) {
      const pois = getMapPOIs(mapId);
      let nextPoi = null;
      for (let i = 0; i < pois.length; i += 1) {
        const p = pois[i];
        if (this._visitedPois.has(p.id)) continue;
        if (safeZone && safeZone.distanceOutside(p.x, p.z) > 0) continue;
        if (!nextPoi || Math.hypot(p.x - this.position.x, p.z - this.position.z) < Math.hypot(nextPoi.x - this.position.x, nextPoi.z - this.position.z)) {
          nextPoi = p;
        }
      }
      if (nextPoi && Math.random() < 0.65) {
        this._visitedPois.add(nextPoi.id);
        this._aiState = BOT_AI_STATES.EXPLORE;
        this._targetPos.set(
          nextPoi.x + (Math.random() - 0.5) * 14,
          0,
          nextPoi.z + (Math.random() - 0.5) * 14
        );
      } else {
        this._aiState = BOT_AI_STATES.PATROL;
        const cx = safeZone ? safeZone.targetX : 0;
        const cz = safeZone ? safeZone.targetZ : 0;
        const rad = safeZone ? Math.max(12, safeZone.targetRadius * 0.68) : 45;
        const ang = Math.random() * Math.PI * 2;
        this._targetPos.set(cx + Math.cos(ang) * rad * Math.random(), 0, cz + Math.sin(ang) * rad * Math.random());
      }
    }
  }

  _scoreLootItem(it) {
    if (it.type === LootType.WEAPON) {
      const curRank = this.weapon ? (RARITY_RANK[WEAPON_RARITY[this.weapon.id]] || 1) : 0;
      const newRank = RARITY_RANK[it.rarity || WEAPON_RARITY[it.weaponId]] || 1;
      if (!this.secondaryWeapon || newRank > curRank) return 2.2 + newRank * 0.3;
      return 0;
    }
    if (it.type === LootType.AMMO) {
      const fits =
        (this.weapon && isAmmoCompatible(it.itemId, this.weapon.id)) ||
        (this.secondaryWeapon && isAmmoCompatible(it.itemId, this.secondaryWeapon.id));
      return fits ? 1.8 : 0;
    }
    if (it.type === LootType.HELMET) {
      const lv = Number(String(it.itemId || '').split('_')[1]) || 1;
      return lv > this.helmetLevel ? 2.1 : 0;
    }
    if (it.type === LootType.ARMOR) {
      const lv = Number(String(it.itemId || '').split('_')[1]) || 1;
      return lv > this.armorLevel ? 2.4 : 0;
    }
    if (it.type === LootType.BACKPACK) {
      const lv = Number(String(it.itemId || '').split('_')[1]) || 1;
      return lv > this.backpackLevel ? 1.5 : 0;
    }
    if (this.backpackCount >= this.backpackCap) return 0;
    if (it.type === LootType.MEDKIT && this.medkits < 2) return 1.9;
    if (it.type === LootType.BANDAGE && this.bandages < 2) return 1.2;
    if (it.type === LootType.SHIELD && this.shields < 2) return 1.7;
    if (it.type === LootType.ENERGY && this.energyDrinks < 2) return 1.3;
    return 0;
  }

  _collectLoot(item, lootManager) {
    const picked = lootManager.collectPickup(item.id);
    if (!picked) return;

    if (picked.type === LootType.WEAPON) {
      const inst = createWeaponInstance(picked.weaponId);
      const curRank = this.weapon ? (RARITY_RANK[WEAPON_RARITY[this.weapon.id]] || 1) : 0;
      const newRank = RARITY_RANK[WEAPON_RARITY[picked.weaponId]] || 1;
      if (!this.weapon || newRank >= curRank) {
        if (this.weapon && !this.secondaryWeapon) this.secondaryWeapon = this.weapon;
        this.weapon = inst;
        this._refreshGunMesh();
      } else if (!this.secondaryWeapon) {
        this.secondaryWeapon = inst;
      }
    } else if (picked.type === LootType.AMMO) {
      if (this.weapon && isAmmoCompatible(picked.itemId, this.weapon.id)) {
        this.weapon.reserve += WeaponDefs[this.weapon.id].magSize * 2;
      } else if (this.secondaryWeapon && isAmmoCompatible(picked.itemId, this.secondaryWeapon.id)) {
        this.secondaryWeapon.reserve += WeaponDefs[this.secondaryWeapon.id].magSize * 2;
      } else if (this.weapon) {
        this.weapon.reserve += WeaponDefs[this.weapon.id].magSize;
      }
    } else if (picked.type === LootType.HELMET) {
      const lv = Number(String(picked.itemId || '').split('_')[1]) || 1;
      if (lv > this.helmetLevel) {
        this.helmetLevel = lv;
        this.helmetDurability = HELMET_MAX_DURABILITY[lv] ?? 80;
      }
    } else if (picked.type === LootType.ARMOR) {
      const lv = Number(String(picked.itemId || '').split('_')[1]) || 1;
      if (lv > this.armorLevel) {
        this.armorLevel = lv;
        this.armorDurability = ARMOR_MAX_DURABILITY[lv] ?? 120;
      }
    } else if (picked.type === LootType.BACKPACK) {
      const lv = Number(String(picked.itemId || '').split('_')[1]) || 1;
      if (lv > this.backpackLevel) this.backpackLevel = lv;
    } else if (this.backpackCount < this.backpackCap) {
      if (picked.type === LootType.MEDKIT) this.medkits += 1;
      else if (picked.type === LootType.BANDAGE) this.bandages += 1;
      else if (picked.type === LootType.SHIELD) this.shields += 1;
      else if (picked.type === LootType.ENERGY) this.energyDrinks += 1;
    }
  }

  updateVisuals(dt) {
    if (this._deathAnimActive) {
      this._deathAnimTimer += dt;
      const t = Math.min(1, this._deathAnimTimer / 0.6);
      this._root.rotation.x = -t * (Math.PI * 0.48);
      this._root.position.y = this.position.y - t * 0.35;
      if (t >= 1) {
        this._deathAnimActive = false;
        this._root.visible = false;
      }
      return;
    }
    if (!this.alive) return;

    this._root.position.copy(this.position);
    this._root.rotation.y = this.yaw;
    this._root.rotation.x = 0;

    // Brief damage flash tint
    if (this._matArmor) {
      if (this._hitFlashTimer > 0) {
        this._matArmor.emissive.setHex(0xff3333);
        this._matArmor.emissiveIntensity = 0.65;
      } else {
        this._matArmor.emissive.setHex(0x000000);
        this._matArmor.emissiveIntensity = 0;
      }
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this._parts.legL) {
      if (this.isGrounded && speed > 0.4) {
        const freq = speed > 6.8 ? 13 : 9.5;
        this._animPhase += dt * freq;
        const amp = Math.min(0.72, 0.35 + speed * 0.045);
        const swing = Math.sin(this._animPhase) * amp;
        this._parts.legL.rotation.x = swing;
        this._parts.legR.rotation.x = -swing;
        this._parts.armL.rotation.x = -swing * 0.55;
      } else {
        this._animPhase += dt * 2.2;
        this._parts.legL.rotation.x *= 0.85;
        this._parts.legR.rotation.x *= 0.85;
        this._parts.armL.rotation.x *= 0.85;
      }

      // Upper-body weapon stance: reload dip / heal hold / combat aim + recoil / relaxed carry
      if (this.reloadTimer > 0) {
        this._parts.armR.rotation.x = -0.65 + Math.sin(this._animPhase * 2) * 0.14;
      } else if (this._aiState === BOT_AI_STATES.HEAL) {
        this._parts.armR.rotation.x = -0.95;
        this._parts.armL.rotation.x = -0.9;
      } else if (
        this._aiState === BOT_AI_STATES.COMBAT ||
        this._aiState === BOT_AI_STATES.ALERT
      ) {
        this._parts.armR.rotation.x = -1.35 - this._recoilAnim * 0.22;
      } else {
        this._parts.armR.rotation.x = this._parts.legL.rotation.x * -0.5;
      }
    }
  }

  dispose() {
    if (this._controller) {
      this.physicsManager.removeCharacterController(this._controller);
      this._controller = null;
    }
    this._body = null;
    this._collider = null;
    this._parts = {};
    this._matArmor = null;
    this._deathAnimActive = false;
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
