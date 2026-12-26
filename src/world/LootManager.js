import * as THREE from 'three';
import { getTerrainHeight, seededRandom } from './TerrainNoise.js';
import { EXPANDED_LOOT_SPOTS } from './MapPOIs.js';
import { WeaponDefs } from '../weapons/WeaponDefs.js';
import {
  LootType,
  RARITIES,
  getRarityColorHex,
  getLootDisplayInfo,
  rollLootItem,
  WEAPON_RARITY,
} from './LootDefs.js';

export { LootType };

const MAX_ACTIVE_LOOT = 135;
const MIN_PICKUP_SPACING = 1.65;
const COMPOUND_LOOT_SPOTS = EXPANDED_LOOT_SPOTS;

function classifyZoneTier(x, z) {
  // Military Base (Iron Fort) & Skyline Airfield
  if (Math.hypot(x - 152, z + 48) < 50 || Math.hypot(x + 10, z + 178) < 76) {
    return 'MILITARY';
  }
  // Industrial Factory (Foundry Works) & Veyron Harbor
  if (Math.hypot(x - 148, z - 108) < 46 || Math.hypot(x - 14, z - 176) < 42) {
    return 'INDUSTRIAL';
  }
  return 'STANDARD';
}

/**
 * Complete Battle Royale Loot Spawning & Management System (TASK 03).
 * Supports Weapons, Typed Ammo, Equipment (Helmet/Armor/Backpack),
 * Healing Items (Medkit/Bandage/Shield/Energy Drink), and Weapon Attachments,
 * with 5 rarity tiers, zone loot tables, overlap prevention, wall-safe ground
 * snapping, spawn cap, shared geometry/materials, and atomic pickup deduplication.
 */
export class LootManager {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'LootItems';
    this._items = [];
    this._itemMap = new Map();
    this._nextId = 1;
    this._sharedGeos = {};
    this._sharedMats = {};
  }

  init(seed = 20261225, physicsManager = null) {
    this.dispose();
    this._root.clear();
    this._items = [];
    this._itemMap.clear();
    this._nextId = 1;
    this._initSharedAssets();
    this.sceneManager.addWorldObject(this._root);

    const rand = seededRandom(seed);

    // 1. Guaranteed POI / Building / Military / Industrial loot spots
    for (let i = 0; i < COMPOUND_LOOT_SPOTS.length; i += 1) {
      if (this._items.length >= MAX_ACTIVE_LOOT) break;
      const [x, z] = COMPOUND_LOOT_SPOTS[i];
      const tier = classifyZoneTier(x, z);
      const rolled = rollLootItem(rand, tier);
      // Guarantee rich weapon variety in key compounds
      if (i % 4 === 0 && rolled.type !== LootType.WEAPON) {
        const wPool = tier === 'MILITARY'
          ? ['AR', 'SNIPER', 'LMG', 'BURST', 'SHOTGUN']
          : ['AR', 'SMG', 'SHOTGUN', 'BURST', 'PISTOL'];
        const wid = wPool[Math.floor(rand() * wPool.length)];
        this.spawnPickup(LootType.WEAPON, x, z, wid, null, { itemId: wid, rarity: WEAPON_RARITY[wid] });
      } else {
        this.spawnPickup(rolled.type, x, z, rolled.weaponId || null, null, {
          itemId: rolled.itemId,
          rarity: rolled.rarity,
          physicsManager,
        });
      }
    }

    // 2. Scattered expanded island loot (respecting water, slope & overlap guards)
    for (let attempts = 0; attempts < 560 && this._items.length < MAX_ACTIVE_LOOT - 15; attempts += 1) {
      const x = (rand() * 2 - 1) * 225;
      const z = (rand() * 2 - 1) * 225;
      const y = getTerrainHeight(x, z);
      if (y < 1.2) continue;
      if (this._isOverlapping(x, z, MIN_PICKUP_SPACING)) continue;

      const rolled = rollLootItem(rand, classifyZoneTier(x, z));
      this.spawnPickup(rolled.type, x, z, rolled.weaponId || null, null, {
        itemId: rolled.itemId,
        rarity: rolled.rarity,
        physicsManager,
      });
    }
  }

  _isOverlapping(x, z, minDist) {
    const minSq = minDist * minDist;
    for (let i = 0; i < this._items.length; i += 1) {
      const it = this._items[i];
      if (!it.active) continue;
      const dx = it.x - x;
      const dz = it.z - z;
      if (dx * dx + dz * dz < minSq) return true;
    }
    return false;
  }

  _initSharedAssets() {
    this._sharedGeos = {
      weaponBody: new THREE.BoxGeometry(0.11, 0.14, 0.56),
      weaponBarrel: new THREE.CylinderGeometry(0.022, 0.025, 0.42, 6),
      weaponStock: new THREE.BoxGeometry(0.08, 0.16, 0.24),
      box: new THREE.BoxGeometry(0.46, 0.34, 0.46),
      ammoBox: new THREE.BoxGeometry(0.42, 0.24, 0.32),
      helmetDome: new THREE.SphereGeometry(0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65),
      vestPlate: new THREE.BoxGeometry(0.42, 0.48, 0.18),
      backpack: new THREE.BoxGeometry(0.38, 0.46, 0.26),
      attachmentCyl: new THREE.CylinderGeometry(0.09, 0.09, 0.38, 10),
      ring: new THREE.RingGeometry(0.42, 0.58, 18),
    };
    this._sharedGeos.weaponBarrel.rotateX(Math.PI * 0.5);
    this._sharedGeos.attachmentCyl.rotateZ(Math.PI * 0.5);
    this._sharedGeos.ring.rotateX(-Math.PI / 2);

    this._sharedMats = {
      medkit: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.46 }),
      bandage: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 }),
      shield: new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.36, metalness: 0.25 }),
      energy: new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.32, metalness: 0.3 }),
      ammo: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.52, metalness: 0.28 }),
      helmet: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.45 }),
      armor: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.4 }),
      backpack: new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.72, metalness: 0.08 }),
      attachment: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.75 }),
      gunDark: new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.42, metalness: 0.68 }),
    };

    for (const [rKey, rDef] of Object.entries(RARITIES)) {
      this._sharedMats[`ring_rarity_${rKey}`] = new THREE.MeshBasicMaterial({
        color: rDef.hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: rKey === 'LEGENDARY' ? 0.92 : rKey === 'EPIC' ? 0.84 : 0.7,
      });
    }

    for (const id of Object.keys(WeaponDefs)) {
      const def = WeaponDefs[id];
      this._sharedMats[`weapon_${id}`] = new THREE.MeshStandardMaterial({
        color: def.bodyColor,
        emissive: def.rarityColor,
        emissiveIntensity: 0.24,
        roughness: 0.45,
        metalness: 0.35,
      });
    }
  }

  spawnPickup(type, x, z, weaponId = null, baseYOverride = null, options = {}) {
    if (this._items.length >= MAX_ACTIVE_LOOT) return null;
    if (!this._sharedGeos.box) this._initSharedAssets();

    const itemId = options.itemId || (type === LootType.WEAPON ? weaponId : type === LootType.AMMO ? 'ANY' : type);
    const display = getLootDisplayInfo({ type, weaponId, itemId, rarity: options.rarity });
    const rarity = display.rarity || 'COMMON';

    // Snap cleanly to terrain (or raycast floor) & avoid spawning inside roof slabs
    let baseY = baseYOverride !== null ? baseYOverride : getTerrainHeight(x, z);
    if (baseYOverride === null && options.physicsManager?.castRay) {
      const hit = options.physicsManager.castRay(x, baseY + 1.8, z, 0, -1, 0, 3.2);
      if (hit && hit.timeOfImpact > 0.1) {
        const hitY = (baseY + 1.8) - hit.timeOfImpact;
        if (Math.abs(hitY - baseY) < 1.2) baseY = hitY;
      }
    }

    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    let itemMesh;
    if (type === LootType.WEAPON) {
      const def = WeaponDefs[weaponId] || WeaponDefs.AR;
      itemMesh = new THREE.Group();
      const body = new THREE.Mesh(this._sharedGeos.weaponBody, this._sharedMats[`weapon_${def.id}`]);
      const barrel = new THREE.Mesh(this._sharedGeos.weaponBarrel, this._sharedMats.gunDark);
      barrel.position.set(0, 0.025, -0.34);
      const stock = new THREE.Mesh(this._sharedGeos.weaponStock, this._sharedMats.gunDark);
      stock.position.set(0, -0.02, 0.28);
      itemMesh.add(body, barrel, stock);
      itemMesh.rotation.z = 0.18;
    } else if (type === LootType.AMMO) {
      itemMesh = new THREE.Mesh(this._sharedGeos.ammoBox, this._sharedMats.ammo);
    } else if (type === LootType.HELMET) {
      itemMesh = new THREE.Mesh(this._sharedGeos.helmetDome, this._sharedMats.helmet);
    } else if (type === LootType.ARMOR) {
      itemMesh = new THREE.Mesh(this._sharedGeos.vestPlate, this._sharedMats.armor);
    } else if (type === LootType.BACKPACK) {
      itemMesh = new THREE.Mesh(this._sharedGeos.backpack, this._sharedMats.backpack);
    } else if (type === LootType.ATTACHMENT) {
      itemMesh = new THREE.Mesh(this._sharedGeos.attachmentCyl, this._sharedMats.attachment);
    } else if (type === LootType.BANDAGE) {
      itemMesh = new THREE.Mesh(this._sharedGeos.ammoBox, this._sharedMats.bandage);
    } else if (type === LootType.ENERGY) {
      itemMesh = new THREE.Mesh(this._sharedGeos.ammoBox, this._sharedMats.energy);
    } else if (type === LootType.SHIELD) {
      itemMesh = new THREE.Mesh(this._sharedGeos.box, this._sharedMats.shield);
    } else {
      itemMesh = new THREE.Mesh(this._sharedGeos.box, this._sharedMats.medkit);
    }

    const ringMat = this._sharedMats[`ring_rarity_${rarity}`] || this._sharedMats.ring_rarity_COMMON;
    const ringMesh = new THREE.Mesh(this._sharedGeos.ring, ringMat);

    itemMesh.position.y = 0.55;
    itemMesh.castShadow = false;
    ringMesh.position.y = 0.08;
    group.add(itemMesh, ringMesh);
    this._root.add(group);

    const pickup = {
      id: this._nextId++,
      type,
      itemId,
      weaponId,
      rarity,
      rarityHex: getRarityColorHex(rarity),
      label: display.label,
      detail: display.detail,
      icon: display.icon,
      x,
      y: baseY,
      z,
      group,
      itemMesh,
      ringMesh,
      phase: (this._nextId * 0.7) % (Math.PI * 2),
      active: true,
    };
    this._items.push(pickup);
    this._itemMap.set(pickup.id, pickup);
    return pickup;
  }

  spawnDeathLoot(x, z, weaponId) {
    if (weaponId) {
      this.spawnPickup(LootType.WEAPON, x - 0.85, z, weaponId);
    }
    this.spawnPickup(LootType.SHIELD, x + 0.85, z + 0.3);
    this.spawnPickup(LootType.MEDKIT, x, z - 0.85);
    this.spawnPickup(LootType.BANDAGE, x + 0.4, z - 0.9, null, null, { itemId: 'BANDAGE', rarity: 'COMMON' });
  }

  getActiveItems() {
    return this._items;
  }

  findNearestPickup(pos, maxDist = 2.8) {
    let best = null;
    let bestDistSq = maxDist * maxDist;

    for (let i = 0; i < this._items.length; i += 1) {
      const item = this._items[i];
      if (!item.active) continue;
      const dx = item.x - pos.x;
      const dz = item.z - pos.z;
      const dy = item.y - pos.y;
      if (Math.abs(dy) > 2.5) continue;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = item;
      }
    }
    return best;
  }

  findNearbyPickups(pos, maxDist = 3.2, limit = 6) {
    const maxDistSq = maxDist * maxDist;
    const list = [];
    for (let i = 0; i < this._items.length; i += 1) {
      const item = this._items[i];
      if (!item.active) continue;
      const dx = item.x - pos.x;
      const dz = item.z - pos.z;
      const dy = item.y - pos.y;
      if (Math.abs(dy) > 2.6) continue;
      const dSq = dx * dx + dz * dz;
      if (dSq < maxDistSq) {
        list.push({ item, dSq });
      }
    }
    list.sort((a, b) => a.dSq - b.dSq);
    return list.slice(0, limit).map((e) => e.item);
  }

  /**
   * Atomically claims and removes a loot item — guarantees zero duplicate collection.
   */
  collectPickup(id) {
    const item = this._itemMap.get(id);
    if (!item || !item.active) return null;
    item.active = false;
    this._itemMap.delete(id);
    this._root.remove(item.group);
    const idx = this._items.indexOf(item);
    if (idx !== -1) this._items.splice(idx, 1);
    return item;
  }

  update(elapsedTime, playerPos = null) {
    const cullDistSq = 9025; // 95m visibility cull keeps distant loot from burning draw calls
    for (let i = 0; i < this._items.length; i += 1) {
      const item = this._items[i];
      if (!item.active) continue;
      if (playerPos) {
        const dx = item.x - playerPos.x;
        const dz = item.z - playerPos.z;
        const inRange = dx * dx + dz * dz <= cullDistSq;
        if (item.group.visible !== inRange) item.group.visible = inRange;
        if (!inRange) continue;
      } else if (!item.group.visible) {
        item.group.visible = true;
      }
      item.itemMesh.rotation.y = elapsedTime * 1.8 + item.phase;
      item.itemMesh.position.y = 0.55 + Math.sin(elapsedTime * 2.6 + item.phase) * 0.1;
      if (item.rarity === 'LEGENDARY' || item.rarity === 'EPIC') {
        const s = 1.0 + Math.sin(elapsedTime * 4.2 + item.phase) * 0.08;
        item.ringMesh.scale.setScalar(s);
      }
    }
  }

  dispose() {
    this._items = [];
    this._itemMap.clear();
    this._root.clear();
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
    for (const geo of Object.values(this._sharedGeos)) {
      geo.dispose();
    }
    for (const mat of Object.values(this._sharedMats)) {
      mat.dispose();
    }
    this._sharedGeos = {};
    this._sharedMats = {};
  }
}
