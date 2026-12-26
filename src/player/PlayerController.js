import * as THREE from 'three';
import { ISLAND_CONFIG, getTerrainHeight } from '../world/TerrainNoise.js';
import { WeaponDefs, createWeaponInstance } from '../weapons/WeaponDefs.js';
import { buildWeaponMesh } from '../weapons/WeaponBuilder.js';
import { LootType } from '../world/LootManager.js';
import {
  AMMO_DEFS,
  EQUIPMENT_DEFS,
  ATTACHMENT_DEFS,
  BACKPACK_CAPS,
  WEAPON_AMMO_FAMILY,
  isAmmoCompatible,
  isAttachmentCompatible,
  getEffectiveWeaponStats,
} from '../world/LootDefs.js';
import {
  HIT_ZONES,
  HELMET_MAX_DURABILITY,
  ARMOR_MAX_DURABILITY,
  calculateDamage,
} from '../combat/DamageSystem.js';
import { CharacterSkins } from '../core/ProfileStore.js';
import { getMaterialLibrary, createContactShadowMesh } from '../engine/MaterialLibrary.js';

const CAPSULE_RADIUS = 0.4;
const CAPSULE_HALF_HEIGHT = 0.55;
const CAPSULE_CENTER_TO_FEET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;

/**
 * Playable 3D character with Rapier KinematicCharacterController,
 * Battle Royale health/shield, 2-slot weapon loadout, parachute deployment,
 * and state preservation across FPS/TPS camera switches.
 */
export class PlayerController {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;

    this.walkSpeed = 6.5;
    this.sprintSpeed = 10.5;
    this.jumpSpeed = 8.8;
    this.gravity = -22.0;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.isGrounded = false;
    this.isSprinting = false;
    this.isFirstPerson = false;
    this.isDeploying = false;
    this.isAiming = false;
    this.isCrouching = false;
    this.inVehicle = null;
    this.animState = 'IDLE';

    // Combat & BR stats
    this.alive = true;
    this.callsign = 'YOU';
    this.skinId = 'VANGUARD';
    this.health = 100;
    this.maxHealth = 100;
    this.shield = 0;
    this.maxShield = 100;
    this.medkits = 1;
    this.bandages = 2;
    this.shields = 1;
    this.energyDrinks = 1;
    this.helmetLevel = 0;
    this.helmetDurability = 0;
    this.helmetMaxDurability = 0;
    this.armorLevel = 0;
    this.armorDurability = 0;
    this.armorMaxDurability = 0;
    this.backpackLevel = 0;
    this.grenades = 3;
    this.slots = [createWeaponInstance('SMG'), null];
    this.activeSlot = 0;

    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.healTimer = 0;
    this.healingType = null; // 'MEDKIT' | 'SHIELD' | null

    this.kills = 0;
    this.damageDealt = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._wasGrounded = true;
    this._landSquash = 0;
    this._idleBreath = 0;
    this._animPhase = 0;
    this._characterYaw = 0;
    this._recoilAnim = 0;

    this._body = null;
    this._collider = null;
    this._controller = null;

    this._root = new THREE.Group();
    this._root.name = 'PlayerCharacter';
    this._chuteGroup = null;
    this._tpsGunMesh = null;
    this._parts = {};

    // Pre-allocated scratch structures
    this._desiredDelta = { x: 0, y: 0, z: 0 };
    this._nextPos = { x: 0, y: 0, z: 0 };
    this._moveDir = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }

  spawn(x = ISLAND_CONFIG.spawnX, z = ISLAND_CONFIG.spawnZ, options = {}) {
    const startAltitude = options.deployFromSky ? options.altitude || 72 : null;
    if (options.skinId) {
      this.skinId = options.skinId;
    }
    const groundY = getTerrainHeight(x, z);
    const feetY = startAltitude !== null ? Math.max(groundY + 12, startAltitude) : groundY + 0.35;
    const centerY = feetY + CAPSULE_CENTER_TO_FEET;

    const physicsHandle = this.physicsManager.createKinematicPlayer(
      x,
      centerY,
      z,
      CAPSULE_RADIUS,
      CAPSULE_HALF_HEIGHT
    );

    this._body = physicsHandle.body;
    this._collider = physicsHandle.collider;
    this._controller = physicsHandle.controller;

    this.position.set(x, feetY, z);
    this.velocity.set(0, 0, 0);
    this.isGrounded = false;
    this.isSprinting = false;
    this.isAiming = false;
    this.isCrouching = false;
    this.inVehicle = null;
    this.animState = 'IDLE';
    this.isDeploying = Boolean(options.deployFromSky);

    this.alive = true;
    this.health = 100;
    this.shield = 0;
    this.medkits = 1;
    this.bandages = 2;
    this.shields = 1;
    this.energyDrinks = 1;
    this.helmetLevel = 0;
    this.helmetDurability = 0;
    this.helmetMaxDurability = 0;
    this.armorLevel = 0;
    this.armorDurability = 0;
    this.armorMaxDurability = 0;
    this.backpackLevel = 0;
    this.grenades = 3;
    this.slots = [createWeaponInstance('SMG'), null];
    this.activeSlot = 0;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.healTimer = 0;
    this.healingType = null;
    this.kills = 0;
    this.damageDealt = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    this._coyoteTimer = 0;
    this._jumpBufferTimer = 0;
    this._wasGrounded = true;
    this._landSquash = 0;
    this._idleBreath = 0;
    this.animState = 'IDLE';
    this._characterYaw = Math.PI;
    this._recoilAnim = 0;

    this._buildCharacterMesh();
    this.sceneManager.addWorldObject(this._root);
    this.setFirstPerson(this.isFirstPerson);
  }

  _buildCharacterMesh() {
    this._root.clear();

    const mats = getMaterialLibrary();
    const skin = CharacterSkins[this.skinId] || CharacterSkins.VANGUARD;
    const matSuit = new THREE.MeshStandardMaterial({
      color: skin.armorColor,
      map: mats.armorFabricTex || null,
      roughness: 0.78,
      metalness: 0.08,
      flatShading: true,
    });
    const matArmor = new THREE.MeshStandardMaterial({
      color: 0x1d2530,
      roughness: 0.56,
      metalness: 0.35,
      flatShading: true,
    });
    const matAccent = new THREE.MeshStandardMaterial({
      color: skin.accentColor,
      emissive: skin.accentColor,
      emissiveIntensity: 0.35,
      roughness: 0.42,
      metalness: 0.25,
      flatShading: true,
    });
    const matSkin = new THREE.MeshStandardMaterial({ color: 0xdcb494, roughness: 0.85, flatShading: true });
    const matHelmet = new THREE.MeshStandardMaterial({
      color: skin.helmetColor,
      roughness: 0.5,
      metalness: 0.28,
      flatShading: true,
    });

    // Grounded contact shadow disc
    this._root.add(createContactShadowMesh(0.72));

    // Upper body pivot (lowers smoothly when crouching)
    const bodyRig = new THREE.Group();
    bodyRig.name = 'bodyRig';
    this._root.add(bodyRig);
    this._parts.bodyRig = bodyRig;

    // Tapered torso + armored tactical plate carrier + mag pouches + utility belt
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.31), matSuit);
    torso.position.y = 1.12;
    torso.castShadow = true;
    bodyRig.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.37), matArmor);
    vest.position.y = 1.16;
    vest.castShadow = true;
    bodyRig.add(vest);

    // Chest mag pouches (3 distinct plates on front)
    for (let m = -1; m <= 1; m += 1) {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.08), matAccent);
      pouch.position.set(m * 0.15, 1.04, -0.2);
      bodyRig.add(pouch);
    }

    // Tactical belt & side holster
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.1, 0.35), mats.rubber);
    belt.position.y = 0.81;
    bodyRig.add(belt);
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.14), matArmor);
    holster.position.set(0.3, 0.72, 0.02);
    bodyRig.add(holster);

    // Shoulder pauldrons
    const pauldronGeo = new THREE.BoxGeometry(0.24, 0.14, 0.28);
    const pL = new THREE.Mesh(pauldronGeo, matArmor);
    pL.position.set(-0.39, 1.4, 0);
    pL.rotation.z = 0.22;
    const pR = pL.clone();
    pR.position.x = 0.39;
    pR.rotation.z = -0.22;
    bodyRig.add(pL, pR);

    // Tactical Battle Royale Backpack (tan shell + accent rails + bedroll + radio antenna)
    const packMat = new THREE.MeshStandardMaterial({ color: 0xd6d3c9, roughness: 0.8, flatShading: true });
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.24), packMat);
    pack.position.set(0, 1.18, 0.27);
    pack.castShadow = true;
    bodyRig.add(pack);

    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.26), matAccent);
    stripeL.position.set(-0.18, 1.18, 0.27);
    const stripeR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.26), matAccent);
    stripeR.position.set(0.18, 1.18, 0.27);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.44, 8), matArmor);
    roll.rotation.z = Math.PI * 0.5;
    roll.position.set(0, 1.46, 0.26);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.52, 5), mats.trim);
    antenna.position.set(-0.16, 1.62, 0.3);
    const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), mats.emissiveCyan);
    antTip.position.set(-0.16, 1.88, 0.3);
    bodyRig.add(stripeL, stripeR, roll, antenna, antTip);

    // Contoured Helmet + Clearcoat Visor + Comms Earcups
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.62, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
    head.castShadow = true;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.2, 0.41), matHelmet);
    helmet.position.set(0, 0.12, 0.01);
    helmet.castShadow = true;
    const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.34), matAccent);
    helmetCrest.position.set(0, 0.23, 0.02);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.11, 0.07), mats.glass);
    visor.position.set(0, 0.04, -0.18);
    const earGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.06, 8);
    earGeo.rotateZ(Math.PI * 0.5);
    const earL = new THREE.Mesh(earGeo, matArmor);
    earL.position.set(-0.2, 0.03, 0.02);
    const earR = earL.clone();
    earR.position.x = 0.2;
    headGroup.add(head, helmet, helmetCrest, visor, earL, earR);
    bodyRig.add(headGroup);

    const makeArm = (px) => {
      const pivot = new THREE.Group();
      pivot.position.set(px, 1.38, 0);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.28, 0.17), matSuit);
      upper.position.y = -0.14;
      upper.castShadow = true;
      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.28, 0.15), matArmor);
      forearm.position.y = -0.4;
      forearm.castShadow = true;
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.14), mats.rubber);
      glove.position.y = -0.55;
      pivot.add(upper, forearm, glove);
      bodyRig.add(pivot);
      return pivot;
    };

    const makeLeg = (px) => {
      const pivot = new THREE.Group();
      pivot.position.set(px, 0.78, 0);
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.22), matArmor);
      thigh.position.y = -0.17;
      thigh.castShadow = true;
      const knee = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.08), matAccent);
      knee.position.set(0, -0.34, -0.1);
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.28, 0.2), matSuit);
      shin.position.y = -0.48;
      shin.castShadow = true;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.15, 0.3), mats.rubber);
      boot.position.set(0, -0.68, -0.04);
      boot.castShadow = true;
      pivot.add(thigh, knee, shin, boot);
      this._root.add(pivot);
      return pivot;
    };

    this._parts.armL = makeArm(-0.39);
    this._parts.armR = makeArm(0.39);
    this._parts.legL = makeLeg(-0.15);
    this._parts.legR = makeLeg(0.15);

    // Held weapon mesh in TPS
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x18202c, roughness: 0.45, flatShading: true });
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.68), gunMat);
    gun.position.set(0, -0.38, -0.3);
    gun.castShadow = true;
    this._parts.armR.add(gun);
    this._tpsGunMesh = gun;

    // Parachute canopy for aerial deployment
    const chuteGroup = new THREE.Group();
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(2.3, 1.15, 8),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.75, flatShading: true })
    );
    canopy.position.y = 3.8;
    chuteGroup.add(canopy);
    chuteGroup.visible = this.isDeploying;
    this._root.add(chuteGroup);
    this._chuteGroup = chuteGroup;

    this._refreshWeaponAppearance();
  }

  _refreshWeaponAppearance() {
    if (!this._parts.armR) return;
    if (this._tpsGunMesh && this._tpsGunMesh.parent) {
      this._tpsGunMesh.parent.remove(this._tpsGunMesh);
      this._tpsGunMesh = null;
    }

    const w = this.activeWeapon;
    if (!w) return;

    const gun = buildWeaponMesh(w.id);
    gun.position.set(0, -0.44, -0.22);
    this._parts.armR.add(gun);
    this._tpsGunMesh = gun;
  }

  get collider() {
    return this._collider;
  }

  get colliderHandle() {
    return this._collider ? this._collider.handle : null;
  }

  get activeWeapon() {
    return this.slots[this.activeSlot] || null;
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  setFirstPerson(isFirstPerson) {
    this.isFirstPerson = isFirstPerson;
    this._root.visible = !isFirstPerson && this.alive && !this.inVehicle;
  }

  toggleCrouch() {
    if (!this.alive || this.isDeploying || this.inVehicle) return false;
    this.isCrouching = !this.isCrouching;
    return this.isCrouching;
  }

  teleport(x, y, z) {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    if (this._body) {
      this._body.setNextKinematicTranslation({ x, y: y + CAPSULE_CENTER_TO_FEET, z });
    }
    this._root.position.set(x, y, z);
  }

  switchSlot(slotIndex) {
    if (slotIndex < 0 || slotIndex > 1) return;
    if (!this.slots[slotIndex] || this.activeSlot === slotIndex) return;
    this.activeSlot = slotIndex;
    this.reloadTimer = 0;
    this._refreshWeaponAppearance();
  }

  toggleSlot() {
    const other = this.activeSlot === 0 ? 1 : 0;
    if (this.slots[other]) {
      this.switchSlot(other);
    }
  }

  swapWeaponSlots() {
    if (!this.slots[0] && !this.slots[1]) return false;
    const tmp = this.slots[0];
    this.slots[0] = this.slots[1];
    this.slots[1] = tmp;
    this.activeSlot = this.activeSlot === 0 ? 1 : 0;
    this.reloadTimer = 0;
    this._refreshWeaponAppearance();
    return true;
  }

  dropSupplyItem(type) {
    if (type === 'MEDKIT' && this.medkits > 0) {
      this.medkits -= 1;
      return { type: LootType.MEDKIT, itemId: 'MEDKIT', rarity: 'RARE' };
    }
    if (type === 'BANDAGE' && this.bandages > 0) {
      this.bandages -= 1;
      return { type: LootType.BANDAGE, itemId: 'BANDAGE', rarity: 'COMMON' };
    }
    if (type === 'SHIELD' && this.shields > 0) {
      this.shields -= 1;
      return { type: LootType.SHIELD, itemId: 'SHIELD', rarity: 'UNCOMMON' };
    }
    if (type === 'ENERGY' && this.energyDrinks > 0) {
      this.energyDrinks -= 1;
      return { type: LootType.ENERGY, itemId: 'ENERGY', rarity: 'UNCOMMON' };
    }
    return null;
  }

  detachAttachment(slotIdx, attachSlot) {
    const w = this.slots[slotIdx];
    if (!w || !w.attachments || !w.attachments[attachSlot]) return null;
    const itemId = w.attachments[attachSlot];
    delete w.attachments[attachSlot];
    const eff = getEffectiveWeaponStats(w);
    if (w.mag > eff.magSize) {
      const overflow = w.mag - eff.magSize;
      w.mag = eff.magSize;
      w.reserve += overflow;
    }
    return {
      type: LootType.ATTACHMENT,
      itemId,
      rarity: ATTACHMENT_DEFS[itemId]?.rarity || 'UNCOMMON',
    };
  }

  getAmmoSummary() {
    const summary = { RIFLE: 0, SMG: 0, SHOTGUN: 0, SNIPER: 0, PISTOL: 0 };
    for (const w of this.slots) {
      if (!w) continue;
      const fam = WEAPON_AMMO_FAMILY[w.id];
      if (fam && summary[fam] !== undefined) {
        summary[fam] += w.reserve || 0;
      }
    }
    return summary;
  }

  dropWeapon(slotIndex = this.activeSlot) {
    if (slotIndex < 0 || slotIndex > 1) return null;
    const dropped = this.slots[slotIndex];
    if (!dropped) return null;
    this.slots[slotIndex] = null;
    this.reloadTimer = 0;
    if (this.activeSlot === slotIndex) {
      const other = slotIndex === 0 ? 1 : 0;
      if (this.slots[other]) {
        this.activeSlot = other;
      }
    }
    this._refreshWeaponAppearance();
    return dropped;
  }

  startReload() {
    const w = this.activeWeapon;
    if (!w || this.reloadTimer > 0 || !this.alive || this.isDeploying) return false;
    const def = getEffectiveWeaponStats(w);
    if (w.mag >= def.magSize || w.reserve <= 0) return false;
    this.reloadTimer = def.reloadTime;
    this.healingType = null;
    this.healTimer = 0;
    return true;
  }

  getMaxConsumableCap() {
    return BACKPACK_CAPS[this.backpackLevel] ?? 4;
  }

  startHeal(type) {
    if (!this.alive || this.isDeploying || this.healingType) return false;
    if (type === 'MEDKIT') {
      if (this.medkits <= 0 || this.health >= this.maxHealth) return false;
      this.healingType = 'MEDKIT';
      this.healTimer = 1.8;
      this.reloadTimer = 0;
      return true;
    }
    if (type === 'BANDAGE') {
      if (this.bandages <= 0 || this.health >= this.maxHealth) return false;
      this.healingType = 'BANDAGE';
      this.healTimer = 1.0;
      this.reloadTimer = 0;
      return true;
    }
    if (type === 'SHIELD') {
      if (this.shields <= 0 || this.shield >= this.maxShield) return false;
      this.healingType = 'SHIELD';
      this.healTimer = 1.4;
      this.reloadTimer = 0;
      return true;
    }
    if (type === 'ENERGY') {
      if (this.energyDrinks <= 0 || (this.health >= this.maxHealth && this.shield >= this.maxShield)) return false;
      this.healingType = 'ENERGY';
      this.healTimer = 1.0;
      this.reloadTimer = 0;
      return true;
    }
    return false;
  }

  collectPickup(item, audioManager) {
    if (!item) return false;
    const cap = this.getMaxConsumableCap();

    if (item.type === LootType.MEDKIT) {
      if (this.medkits >= cap) return false;
      this.medkits += 1;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.BANDAGE) {
      if (this.bandages >= cap + 2) return false;
      this.bandages += 1;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.SHIELD) {
      if (this.shields >= cap) return false;
      this.shields += 1;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.ENERGY) {
      if (this.energyDrinks >= cap) return false;
      this.energyDrinks += 1;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.HELMET) {
      const def = EQUIPMENT_DEFS[item.itemId];
      if (!def) return false;
      const maxDur = HELMET_MAX_DURABILITY[def.level] ?? 80;
      const canRepair = def.level === this.helmetLevel && this.helmetDurability < maxDur;
      if (def.level < this.helmetLevel || (def.level === this.helmetLevel && !canRepair)) {
        return false;
      }
      this.helmetLevel = def.level;
      this.helmetMaxDurability = maxDur;
      this.helmetDurability = maxDur;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.ARMOR) {
      const def = EQUIPMENT_DEFS[item.itemId];
      if (!def) return false;
      const maxDur = ARMOR_MAX_DURABILITY[def.level] ?? 120;
      const canRepair = def.level === this.armorLevel && this.armorDurability < maxDur;
      if (def.level < this.armorLevel || (def.level === this.armorLevel && !canRepair)) {
        return false;
      }
      this.armorLevel = def.level;
      this.armorMaxDurability = maxDur;
      this.armorDurability = maxDur;
      this.shield = Math.min(this.maxShield, Math.max(this.shield, def.shieldBonus || 0));
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.BACKPACK) {
      const def = EQUIPMENT_DEFS[item.itemId];
      if (!def || def.level <= this.backpackLevel) return false;
      this.backpackLevel = def.level;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.ATTACHMENT) {
      const def = ATTACHMENT_DEFS[item.itemId];
      const w = this.activeWeapon || this.slots[0] || this.slots[1];
      if (!def || !w) return false;
      if (!isAttachmentCompatible(def.id, w.id)) return false;
      if (!w.attachments) w.attachments = {};
      const curId = w.attachments[def.slot];
      const curDef = curId ? ATTACHMENT_DEFS[curId] : null;
      if (curDef && curDef.tier >= def.tier) return false;
      w.attachments[def.slot] = def.id;
      audioManager?.playPickup();
      return true;
    }

    if (item.type === LootType.AMMO) {
      let added = false;
      const ammoDef = AMMO_DEFS[item.itemId] || AMMO_DEFS.ANY;
      for (const s of this.slots) {
        if (s && isAmmoCompatible(item.itemId, s.id)) {
          const bonus = ammoDef.amount > 0 ? ammoDef.amount : WeaponDefs[s.id].magSize * 2;
          s.reserve += bonus;
          added = true;
        }
      }
      if (added) audioManager?.playPickup();
      return added;
    }

    if (item.type === LootType.WEAPON) {
      const fresh = createWeaponInstance(item.weaponId);
      const existingIdx = this.slots.findIndex((s) => s && s.id === fresh.id);
      if (existingIdx !== -1) {
        this.slots[existingIdx].reserve += WeaponDefs[fresh.id].magSize;
        audioManager?.playPickup();
        return true;
      }

      if (!this.slots[0]) {
        this.slots[0] = fresh;
        this.activeSlot = 0;
      } else if (!this.slots[1]) {
        this.slots[1] = fresh;
        this.activeSlot = 1;
      } else {
        this.slots[this.activeSlot] = fresh;
      }
      this.reloadTimer = 0;
      this._refreshWeaponAppearance();
      audioManager?.playPickup();
      return true;
    }

    return false;
  }

  takeDamage(amount, isHeadshot = false, hitZone = null, distance = 0, maxRange = 160) {
    if (!this.alive) {
      return { hit: false, shieldBroken: false, helmetBroken: false, armorBroken: false, eliminated: false };
    }
    const zone = hitZone || (isHeadshot ? HIT_ZONES.HEAD : HIT_ZONES.BODY);
    const res = calculateDamage({
      baseDamage: amount,
      hitZone: zone,
      distance,
      maxRange,
      applyZoneMult: false, // caller already passes weapon+zone scaled damage
      helmetLevel: this.helmetLevel,
      helmetDurability: this.helmetDurability,
      armorLevel: this.armorLevel,
      armorDurability: this.armorDurability,
      shield: this.shield,
      health: this.health,
    });

    this.health = res.nextHealth;
    this.shield = res.nextShield;
    this.helmetLevel = res.nextHelmetLevel;
    this.helmetDurability = res.nextHelmetDurability;
    if (this.helmetLevel === 0) this.helmetMaxDurability = 0;
    this.armorLevel = res.nextArmorLevel;
    this.armorDurability = res.nextArmorDurability;
    if (this.armorLevel === 0) this.armorMaxDurability = 0;

    if (res.eliminated) {
      this.alive = false;
      this.healingType = null;
      this.healTimer = 0;
      this.reloadTimer = 0;
      this._root.visible = false;
    }

    return {
      hit: true,
      damage: res.finalDamage,
      hpDamage: res.hpDamage,
      shieldAbsorbed: res.shieldAbsorbed,
      shieldBroken: res.shieldBroken,
      helmetBroken: res.helmetBroken,
      armorBroken: res.armorBroken,
      hitZone: res.hitZone,
      eliminated: res.eliminated,
    };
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

  fixedUpdate(dt, inputState, cameraYaw, onHealComplete = null, onLanded = null) {
    if (!this._body || !this._collider || !this._controller || !this.alive) return;

    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // Reload progression
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0 && this.activeWeapon) {
        this.reloadTimer = 0;
        const w = this.activeWeapon;
        const def = getEffectiveWeaponStats(w);
        const needed = def.magSize - w.mag;
        const load = Math.min(needed, w.reserve);
        w.mag += load;
        w.reserve -= load;
      }
    }

    // Heal progression
    if (this.healingType) {
      this.healTimer -= dt;
      if (this.healTimer <= 0) {
        if (this.healingType === 'MEDKIT' && this.medkits > 0) {
          this.medkits -= 1;
          this.health = Math.min(this.maxHealth, this.health + 50);
        } else if (this.healingType === 'BANDAGE' && this.bandages > 0) {
          this.bandages -= 1;
          this.health = Math.min(this.maxHealth, this.health + 20);
        } else if (this.healingType === 'SHIELD' && this.shields > 0) {
          this.shields -= 1;
          this.shield = Math.min(this.maxShield, this.shield + 50);
        } else if (this.healingType === 'ENERGY' && this.energyDrinks > 0) {
          this.energyDrinks -= 1;
          this.health = Math.min(this.maxHealth, this.health + 15);
          this.shield = Math.min(this.maxShield, this.shield + 25);
        }
        this.healingType = null;
        this.healTimer = 0;
        onHealComplete?.();
      }
    }

    const jumped = inputState.consumeJump();

    // Camera-relative movement direction
    this._forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    this._right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));

    this._moveDir
      .set(0, 0, 0)
      .addScaledVector(this._right, inputState.moveX)
      .addScaledVector(this._forward, inputState.moveY);

    const hasMoveInput = this._moveDir.lengthSq() > 0.001;
    if (hasMoveInput) {
      this._moveDir.normalize();
    }

    // Parachute Deployment glide
    if (this.isDeploying) {
      const glideSpeed = 13.5;
      this.velocity.x += (this._moveDir.x * glideSpeed - this.velocity.x) * Math.min(1, 4 * dt);
      this.velocity.z += (this._moveDir.z * glideSpeed - this.velocity.z) * Math.min(1, 4 * dt);
      this.velocity.y = -11.0;

      const groundHere = getTerrainHeight(this.position.x, this.position.z);
      if (jumped && this.position.y - groundHere < 16) {
        this.isDeploying = false;
        if (this._chuteGroup) this._chuteGroup.visible = false;
        onLanded?.();
      }

      this._applyPhysicsMovement(dt);

      if (this.isGrounded || this.position.y <= getTerrainHeight(this.position.x, this.position.z) + 0.45) {
        this.isDeploying = false;
        if (this._chuteGroup) this._chuteGroup.visible = false;
        onLanded?.();
      }
      return;
    }

    if (jumped) {
      this._jumpBufferTimer = 0.12;
    } else if (this._jumpBufferTimer > 0) {
      this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - dt);
    }

    this.isAiming = Boolean(inputState.adsHeld && this.activeWeapon && !this.isSprinting);
    if (inputState.sprint && hasMoveInput) this.isCrouching = false;
    this.isSprinting = Boolean(inputState.sprint && hasMoveInput && !inputState.adsHeld);

    let targetSpeed = 0;
    if (hasMoveInput) {
      if (this.healingType) {
        targetSpeed = 3.2;
      } else if (this.isCrouching) {
        targetSpeed = 4.0;
      } else if (this.isAiming) {
        targetSpeed = 4.2;
      } else {
        targetSpeed = this.isSprinting ? this.sprintSpeed : this.walkSpeed;
      }
    }

    const accel = this.isGrounded ? (hasMoveInput ? 16 : 19) : 6.5;
    const blend = Math.min(1, accel * dt);
    this.velocity.x += (this._moveDir.x * targetSpeed - this.velocity.x) * blend;
    this.velocity.z += (this._moveDir.z * targetSpeed - this.velocity.z) * blend;

    const prevGrounded = this.isGrounded;
    const prevVelY = this.velocity.y;

    if (this.isGrounded) {
      this._coyoteTimer = 0.12;
    } else if (this._coyoteTimer > 0) {
      this._coyoteTimer = Math.max(0, this._coyoteTimer - dt);
    }

    if (this._jumpBufferTimer > 0 && this._coyoteTimer > 0) {
      this.velocity.y = this.jumpSpeed;
      this._jumpBufferTimer = 0;
      this._coyoteTimer = 0;
      this.isGrounded = false;
    } else {
      this.velocity.y = Math.max(-36, this.velocity.y + this.gravity * dt);
    }

    this._applyPhysicsMovement(dt);

    // Detect real landing impact & trigger landing squash animation
    if (!prevGrounded && this.isGrounded && prevVelY < -4.0) {
      this._landSquash = Math.min(1.0, Math.abs(prevVelY) / 16.0);
    }
    this._wasGrounded = this.isGrounded;

    // Update live movement animation state
    const hSpeed = this.horizontalSpeed;
    if (this.isDeploying) this.animState = 'DEPLOY';
    else if (!this.isGrounded) this.animState = this.velocity.y > 0.5 ? 'JUMP' : 'FALL';
    else if (this._landSquash > 0.18) this.animState = 'LAND';
    else if (this.isCrouching) this.animState = hSpeed > 0.35 ? 'CROUCH_WALK' : 'CROUCH';
    else if (this.isSprinting && hSpeed > 4.5) this.animState = 'SPRINT';
    else if (hSpeed > 5.2) this.animState = 'RUN';
    else if (hSpeed > 0.35) this.animState = 'WALK';
    else this.animState = 'IDLE';
  }

  _applyPhysicsMovement(dt) {
    this._desiredDelta.x = this.velocity.x * dt;
    this._desiredDelta.y = this.velocity.y * dt;
    this._desiredDelta.z = this.velocity.z * dt;

    this._controller.computeColliderMovement(this._collider, this._desiredDelta);
    const resolved = this._controller.computedMovement();
    this.isGrounded = this._controller.computedGrounded();

    if (this.isGrounded && this.velocity.y < 0) {
      this.velocity.y = -0.5;
    }

    const cur = this._body.translation();
    const limit = ISLAND_CONFIG.size * 0.5 - 4;
    this._nextPos.x = Math.max(-limit, Math.min(limit, cur.x + resolved.x));
    this._nextPos.z = Math.max(-limit, Math.min(limit, cur.z + resolved.z));
    // Anti-tunnel safety clamp prevents falling beneath terrain heightfield
    const minGroundY = getTerrainHeight(this._nextPos.x, this._nextPos.z) + CAPSULE_CENTER_TO_FEET - 0.15;
    this._nextPos.y = Math.max(minGroundY, cur.y + resolved.y);

    this._body.setNextKinematicTranslation(this._nextPos);
    this.position.set(
      this._nextPos.x,
      this._nextPos.y - CAPSULE_CENTER_TO_FEET,
      this._nextPos.z
    );
  }

  updateVisuals(dt, cameraYaw) {
    if (!this.alive) return;
    this._root.position.copy(this.position);

    const speed = this.horizontalSpeed;
    if (this.isAiming || this.isFirstPerson) {
      this._characterYaw = cameraYaw;
    } else if (speed > 0.35 && !this.isDeploying) {
      const targetYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      let diff = targetYaw - this._characterYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this._characterYaw += diff * Math.min(1, 12 * dt);
    } else if (this.isDeploying) {
      this._characterYaw = cameraYaw;
    }

    this._root.rotation.y = this._characterYaw;
    if (this._landSquash > 0) {
      this._landSquash = Math.max(0, this._landSquash - dt * 5.2);
    }
    this._idleBreath += dt * 2.1;

    if (this._parts.bodyRig) {
      const crouchOffset = this.isCrouching ? -0.34 : 0;
      const landDip = -this._landSquash * 0.2;
      const strideBob = this.isGrounded && speed > 0.4
        ? Math.abs(Math.sin(this._animPhase)) * (this.isSprinting ? 0.065 : 0.032)
        : 0;
      const idleBob = this.isGrounded && speed <= 0.4
        ? Math.sin(this._idleBreath) * 0.014
        : 0;
      const targetBodyY = crouchOffset + landDip + strideBob + idleBob;
      this._parts.bodyRig.position.y += (targetBodyY - this._parts.bodyRig.position.y) * Math.min(1, 13 * dt);

      const targetLean = this.isCrouching
        ? 0.22
        : this.isSprinting && speed > 4.5
          ? 0.14
          : this._landSquash * 0.18;
      this._parts.bodyRig.rotation.x += (targetLean - this._parts.bodyRig.rotation.x) * Math.min(1, 12 * dt);
    }
    if (this._recoilAnim > 0) {
      this._recoilAnim = Math.max(0, this._recoilAnim - dt * 6);
    }

    if (!this.isFirstPerson && this._parts.legL) {
      if (this.isDeploying) {
        this._parts.legL.rotation.x = 0.18;
        this._parts.legR.rotation.x = -0.18;
        this._parts.armL.rotation.x = -2.4;
        this._parts.armR.rotation.x = -2.4;
      } else if (this.isGrounded && speed > 0.4) {
        const freq = this.isCrouching ? 7.2 : this.isSprinting ? 13.5 : 9.4;
        const amp = this.isCrouching ? 0.34 : this.isSprinting ? 0.78 : 0.5;
        this._animPhase += dt * freq;
        const swing = Math.sin(this._animPhase) * amp;
        this._parts.legL.rotation.x = swing;
        this._parts.legR.rotation.x = -swing;
        this._parts.armL.rotation.x = -swing * 0.78;
        this._parts.armR.rotation.x = this.isAiming || this.activeWeapon
          ? -1.42 - this._recoilAnim + Math.sin(this._animPhase) * 0.04
          : swing * 0.78;
      } else if (!this.isGrounded) {
        // Distinct rising Jump vs descending Fall pose
        const rising = this.velocity.y > 0.5;
        const blendAir = Math.min(1, 10 * dt);
        const lTarget = rising ? 0.48 : 0.18;
        const rTarget = rising ? -0.26 : -0.06;
        this._parts.legL.rotation.x += (lTarget - this._parts.legL.rotation.x) * blendAir;
        this._parts.legR.rotation.x += (rTarget - this._parts.legR.rotation.x) * blendAir;
        this._parts.armL.rotation.x += (-0.55 - this._parts.armL.rotation.x) * blendAir;
        this._parts.armR.rotation.x = this.isAiming
          ? -1.45 - this._recoilAnim
          : this._parts.armR.rotation.x + (-0.42 - this._parts.armR.rotation.x) * blendAir;
      } else {
        const idleBlend = Math.min(1, 10 * dt);
        this._parts.legL.rotation.x *= 1 - idleBlend;
        this._parts.legR.rotation.x *= 1 - idleBlend;
        this._parts.armL.rotation.x *= 1 - idleBlend;
        this._parts.armR.rotation.x = this.isAiming
          ? -1.45 - this._recoilAnim
          : this.activeWeapon
            ? -0.95 - this._recoilAnim + Math.sin(this._idleBreath) * 0.02
            : this._parts.armR.rotation.x * (1 - idleBlend);
      }
    }
  }

  triggerRecoilVisual() {
    this._recoilAnim = 0.28;
  }

  dispose() {
    if (this._controller) {
      this.physicsManager.removeCharacterController(this._controller);
      this._controller = null;
    }
    this._body = null;
    this._collider = null;
    this._chuteGroup = null;
    this._tpsGunMesh = null;
    this._parts = {};
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
