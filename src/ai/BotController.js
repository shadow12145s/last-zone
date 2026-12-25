import * as THREE from 'three';
import { getTerrainHeight } from '../world/TerrainNoise.js';
import { WeaponDefs, WEAPON_IDS, createWeaponInstance } from '../weapons/WeaponDefs.js';
import { buildWeaponMesh } from '../weapons/WeaponBuilder.js';
import { getMaterialLibrary, createContactShadowMesh } from '../engine/MaterialLibrary.js';
import { LootType } from '../world/LootManager.js';

const CAPSULE_RADIUS = 0.4;
const CAPSULE_HALF_HEIGHT = 0.55;
const CAPSULE_CENTER_TO_FEET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;

const BOT_ARMOR_COLORS = [
  0x991b1b,
  0x1e40af,
  0x065f46,
  0x6b21a8,
  0x9a3412,
  0x374151,
  0x0f766e,
];

/**
 * AI opponent driven by Rapier KinematicCharacterController and tactical Battle Royale FSM.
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

    this.weapon = null;
    this.medkits = 1;
    this.shields = 1;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.healTimer = 0;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.isGrounded = false;
    this.yaw = 0;

    this._body = null;
    this._collider = null;
    this._controller = null;

    this._aiState = 'LOOT';
    this._role = ['RUSHER', 'FLANKER', 'TACTICAL'][id % 3];
    this._decisionTimer = 0;
    this._strafeDir = 1;
    this._strafeTimer = 0;
    this._burstRemaining = 0;
    this._burstPauseTimer = 0;
    this._jumpDodgeTimer = 1.6 + Math.random() * 2.5;
    this._stuckTimer = 0;
    this._lastCheckPos = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._targetEnemy = null;
    this._animPhase = Math.random() * Math.PI * 2;
    this._scanOffset = id % 3;
    this._desiredYaw = 0;
    this._retreatTimer = 0;

    this._root = new THREE.Group();
    this._root.name = `Bot_${callsign}`;
    this._chute = null;
    this._gunMesh = null;
    this._parts = {};

    this._desiredDelta = { x: 0, y: 0, z: 0 };
    this._nextPos = { x: 0, y: 0, z: 0 };
    this._tmpDir = new THREE.Vector3();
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

    // Give bots a realistic varied starter weapon (AR, SMG, BURST, LMG, PISTOL)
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
    const matSkin = new THREE.MeshStandardMaterial({ color: 0xdcb494, roughness: 0.85, flatShading: true });
    const matVisor = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });

    // Grounded contact shadow disc
    this._root.add(createContactShadowMesh(0.7));

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.31), matBody);
    torso.position.y = 1.12;
    torso.castShadow = true;
    this._root.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.37), matArmor);
    vest.position.y = 1.16;
    vest.castShadow = true;
    this._root.add(vest);

    // Shoulder pauldrons & utility belt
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

    // Real multi-part 3D weapon model
    this._refreshGunMesh();

    // Parachute canopy for deployment drop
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

  get collider() {
    return this._collider;
  }

  get colliderHandle() {
    return this._collider ? this._collider.handle : null;
  }

  takeDamage(amount) {
    if (!this.alive) return { hit: false, shieldBroken: false, eliminated: false };

    let remaining = amount;
    let shieldBroken = false;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
      if (this.shield <= 0 && absorbed > 0) {
        shieldBroken = true;
      }
    }

    this.health = Math.max(0, this.health - remaining);
    if (this.health <= 0) {
      this.alive = false;
      this._root.visible = false;
      return { hit: true, shieldBroken, eliminated: true };
    }
    return { hit: true, shieldBroken, eliminated: false };
  }

  takeZoneDamage(amount) {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.alive = false;
      this._root.visible = false;
      return true;
    }
    return false;
  }

  fixedUpdate(dt, context) {
    if (!this.alive || !this._body || !this._collider || !this._controller) return;

    const { safeZone, lootManager, combatants, onFireWeapon, tickCount } = context;

    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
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

    // Periodic AI perception & tactical decision
    this._decisionTimer -= dt;
    this._strafeTimer -= dt;
    if (this._strafeTimer <= 0) {
      this._strafeTimer = 0.8 + Math.random() * 1.1;
      this._strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    if (this._decisionTimer <= 0 && tickCount % 3 === this._scanOffset) {
      this._decisionTimer = 0.25;
      this._evaluateAI(safeZone, lootManager, combatants);
    }

    // Execute current AI state
    let moveSpeed = 5.6;
    let moveX = 0;
    let moveZ = 0;

    if (this._aiState === 'HEAL') {
      moveSpeed = 3.6;
      this.healTimer += dt;
      // Subtle strafe while healing so bots don't stand rigidly like statues
      moveX = Math.cos(this._animPhase * 0.5) * 0.35;
      moveZ = Math.sin(this._animPhase * 0.5) * 0.35;
      if (this.healTimer >= 1.45) {
        this.healTimer = 0;
        if (this.health < 70 && this.medkits > 0) {
          this.medkits -= 1;
          this.health = Math.min(100, this.health + 50);
        } else if (this.shield < 70 && this.shields > 0) {
          this.shields -= 1;
          this.shield = Math.min(100, this.shield + 50);
        }
        this._aiState = 'ROTATE_ZONE';
      }
    }

    if (this._retreatTimer > 0) this._retreatTimer -= dt;
    if (this._burstPauseTimer > 0) this._burstPauseTimer -= dt;

    if (this._aiState === 'ENGAGE' && this._targetEnemy && this._targetEnemy.alive) {
      const ex = this._targetEnemy.position.x - this.position.x;
      const ez = this._targetEnemy.position.z - this.position.z;
      const dist = Math.hypot(ex, ez);
      const dirX = dist > 0.01 ? ex / dist : 0;
      const dirZ = dist > 0.01 ? ez / dist : -1;

      this._desiredYaw = Math.atan2(-dirX, -dirZ);
      this._turnTowardYaw(this._desiredYaw, dt, 9.5);

      // Human-like strafing, flanking & retreat based on role + health
      const strafeX = -dirZ * this._strafeDir;
      const strafeZ = dirX * this._strafeDir;
      const preferredDist = this._role === 'RUSHER' ? 12 : this._role === 'FLANKER' ? 20 : 28;
      let approach = dist > preferredDist + 6 ? 0.72 : dist < preferredDist - 6 ? -0.55 : 0;
      if (this.health < 38 || this._retreatTimer > 0) {
        approach = -0.85;
      }

      moveX = dirX * approach + strafeX * (this._role === 'FLANKER' ? 0.92 : 0.72);
      moveZ = dirZ * approach + strafeZ * (this._role === 'FLANKER' ? 0.92 : 0.72);
      moveSpeed = this.health < 38 ? 6.9 : this._role === 'RUSHER' ? 6.4 : 5.5;

      // Occasional human-like jump-dodge in close gunfights
      if (this.isGrounded && dist < 30) {
        this._jumpDodgeTimer -= dt;
        if (this._jumpDodgeTimer <= 0) {
          this.velocity.y = 7.9;
          this._jumpDodgeTimer = 2.4 + Math.random() * 2.8;
        }
      }

      if (this.weapon && this.weapon.mag <= 0 && this.reloadTimer <= 0) {
        if (this.weapon.reserve > 0) {
          this.reloadTimer = WeaponDefs[this.weapon.id].reloadTime;
          this._retreatTimer = 1.1; // Strafe back while reloading
        }
      } else if (
        this.weapon &&
        this.weapon.mag > 0 &&
        this.reloadTimer <= 0 &&
        this.fireCooldown <= 0 &&
        this._burstPauseTimer <= 0
      ) {
        const def = WeaponDefs[this.weapon.id];
        if (this._burstRemaining <= 0) {
          this._burstRemaining = def.automatic ? 2 + Math.floor(Math.random() * 3) : 1;
        }
        this.weapon.mag -= 1;
        this._burstRemaining -= 1;
        this.fireCooldown = (1 / def.fireRate) * (1.25 + Math.random() * 0.45);
        if (this._burstRemaining <= 0) {
          this._burstPauseTimer = 0.35 + Math.random() * 0.55;
        }
        onFireWeapon(this, this._targetEnemy);
      }
    } else {
      const tx = this._targetPos.x - this.position.x;
      const tz = this._targetPos.z - this.position.z;
      const dist = Math.hypot(tx, tz);
      if (dist > 1.8) {
        moveX = tx / dist;
        moveZ = tz / dist;
        this._desiredYaw = Math.atan2(-moveX, -moveZ);
        this._turnTowardYaw(this._desiredYaw, dt, 7.2);
        moveSpeed = this._aiState === 'ROTATE_ZONE' ? 8.3 : 6.2;
      }

      // Opportunistic loot pickup near feet
      const nearby = lootManager.findNearestPickup(this.position, 2.2);
      if (nearby) {
        this._collectLoot(nearby, lootManager);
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

  _moveCharacter(dt) {
    this._desiredDelta.x = this.velocity.x * dt;
    this._desiredDelta.y = this.velocity.y * dt;
    this._desiredDelta.z = this.velocity.z * dt;

    this._controller.computeColliderMovement(this._collider, this._desiredDelta);
    const resolved = this._controller.computedMovement();
    this.isGrounded = this._controller.computedGrounded();

    const cur = this._body.translation();
    this._nextPos.x = Math.max(-170, Math.min(170, cur.x + resolved.x));
    this._nextPos.y = Math.max(-2.0, cur.y + resolved.y);
    this._nextPos.z = Math.max(-170, Math.min(170, cur.z + resolved.z));

    this._body.setNextKinematicTranslation(this._nextPos);
    this.position.set(
      this._nextPos.x,
      this._nextPos.y - CAPSULE_CENTER_TO_FEET,
      this._nextPos.z
    );
  }

  _evaluateAI(safeZone, lootManager, combatants) {
    // 1. Check Safe Zone urgency first
    const outsideDist = safeZone ? safeZone.distanceOutside(this.position.x, this.position.z) : 0;
    const nearEdge =
      safeZone &&
      Math.hypot(this.position.x - safeZone.currentX, this.position.z - safeZone.currentZ) >
        safeZone.currentRadius * 0.86;

    if (outsideDist > 0 || nearEdge) {
      this._aiState = 'ROTATE_ZONE';
      this._targetEnemy = null;
      const angle = Math.random() * Math.PI * 2;
      const r = (safeZone.targetRadius || 30) * 0.45 * Math.random();
      this._targetPos.set(
        safeZone.targetX + Math.cos(angle) * r,
        0,
        safeZone.targetZ + Math.sin(angle) * r
      );
      return;
    }

    // 2. Heal if hurt and safe
    if ((this.health < 45 && this.medkits > 0) || (this.shield < 20 && this.shields > 0)) {
      if (this._aiState !== 'HEAL') {
        this._aiState = 'HEAL';
        this.healTimer = 0;
        return;
      }
    }

    // 3. Scan for visible enemy within 68m
    let closestEnemy = null;
    let closestDist = 68;
    for (let i = 0; i < combatants.length; i += 1) {
      const other = combatants[i];
      if (!other.alive || other === this || other.isDeploying) continue;
      const d = this.position.distanceTo(other.position);
      if (d < closestDist) {
        // Line-of-sight check from eye height
        const eyeY = this.position.y + 1.5;
        const targetY = other.position.y + 1.3;
        const dx = other.position.x - this.position.x;
        const dy = targetY - eyeY;
        const dz = other.position.z - this.position.z;
        const len = Math.hypot(dx, dy, dz);
        if (len > 0.1) {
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
          if (!hit || hit.collider.handle === other.colliderHandle) {
            closestDist = d;
            closestEnemy = other;
          }
        }
      }
    }

    if (closestEnemy && this.weapon && this.weapon.mag + this.weapon.reserve > 0) {
      this._aiState = 'ENGAGE';
      this._targetEnemy = closestEnemy;
      return;
    }

    this._targetEnemy = null;

    // 4. Loot nearby items or patrol toward safe center
    const items = lootManager.getActiveItems();
    let bestLoot = null;
    let bestLootDist = 32;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it.active) continue;
      if (it.type === LootType.MEDKIT && this.medkits >= 2) continue;
      if (it.type === LootType.SHIELD && this.shields >= 2) continue;
      const d = Math.hypot(it.x - this.position.x, it.z - this.position.z);
      if (d < bestLootDist) {
        bestLootDist = d;
        bestLoot = it;
      }
    }

    if (bestLoot) {
      this._aiState = 'LOOT';
      this._targetPos.set(bestLoot.x, bestLoot.y, bestLoot.z);
    } else if (this.position.distanceTo(this._targetPos) < 4) {
      this._aiState = 'ROTATE_ZONE';
      const cx = safeZone ? safeZone.targetX : 0;
      const cz = safeZone ? safeZone.targetZ : 0;
      const rad = safeZone ? Math.max(12, safeZone.targetRadius * 0.7) : 45;
      const ang = Math.random() * Math.PI * 2;
      this._targetPos.set(cx + Math.cos(ang) * rad * Math.random(), 0, cz + Math.sin(ang) * rad * Math.random());
    }
  }

  _collectLoot(item, lootManager) {
    const picked = lootManager.collectPickup(item.id);
    if (!picked) return;
    if (picked.type === LootType.MEDKIT) {
      this.medkits = Math.min(3, this.medkits + 1);
    } else if (picked.type === LootType.SHIELD) {
      this.shields = Math.min(3, this.shields + 1);
    } else if (picked.type === LootType.AMMO && this.weapon) {
      this.weapon.reserve += WeaponDefs[this.weapon.id].magSize * 2;
    } else if (picked.type === LootType.WEAPON) {
      this.weapon = createWeaponInstance(picked.weaponId);
      this._refreshGunMesh();
    }
  }

  updateVisuals(dt) {
    if (!this.alive) return;
    this._root.position.copy(this.position);
    this._root.rotation.y = this.yaw;

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this._parts.legL) {
      if (this.isGrounded && speed > 0.4) {
        this._animPhase += dt * 10;
        const swing = Math.sin(this._animPhase) * 0.55;
        this._parts.legL.rotation.x = swing;
        this._parts.legR.rotation.x = -swing;
        this._parts.armL.rotation.x = -swing * 0.6;
        this._parts.armR.rotation.x = this._aiState === 'ENGAGE' ? -1.35 : swing * 0.6;
      } else {
        this._parts.legL.rotation.x *= 0.85;
        this._parts.legR.rotation.x *= 0.85;
        this._parts.armR.rotation.x = this._aiState === 'ENGAGE' ? -1.35 : 0;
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
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
