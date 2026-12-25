import * as THREE from 'three';
import { getTerrainHeight, seededRandom } from './TerrainNoise.js';
import { WEAPON_IDS, WeaponDefs } from '../weapons/WeaponDefs.js';

export const LootType = Object.freeze({
  WEAPON: 'WEAPON',
  MEDKIT: 'MEDKIT',
  SHIELD: 'SHIELD',
  AMMO: 'AMMO',
});

const COMPOUND_LOOT_SPOTS = [
  // Central Outpost
  [-3.2, 8.2], [3.2, 8.5], [0, 12.2], [4.5, 13.5], [-4.5, 12.5], [0, 18.0],
  // East Warehouse
  [53.5, -12.0], [58.5, -11.5], [56.0, -5.0], [53.0, -1.5], [58.5, 0.5],
  // North Watchtower
  [-38.0, -60.0], [-35.5, -57.5], [-41.0, -62.5], [-34.0, -63.0],
  // West Bunker
  [-72.0, 34.0], [-69.5, 31.5], [-74.5, 36.5], [-68.0, 37.5],
  // South Harbor
  [12.0, 94.0], [12.0, 108.0], [6.5, 90.0], [15.5, 91.0],
];

/**
 * Spawns and manages ground loot, supply pickups, and elimination loot drops.
 */
export class LootManager {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'LootItems';
    this._items = [];
    this._nextId = 1;
    this._sharedGeos = {};
    this._sharedMats = {};
  }

  init(seed = 20261225) {
    this.dispose();
    this._root.clear();
    this._items = [];
    this._nextId = 1;
    this._initSharedAssets();
    this.sceneManager.addWorldObject(this._root);

    const rand = seededRandom(seed);

    // Guaranteed compound loot
    for (let i = 0; i < COMPOUND_LOOT_SPOTS.length; i += 1) {
      const [x, z] = COMPOUND_LOOT_SPOTS[i];
      const roll = rand();
      if (i % 3 === 0 || roll < 0.48) {
        const weaponId = WEAPON_IDS[Math.floor(rand() * WEAPON_IDS.length)];
        this.spawnPickup(LootType.WEAPON, x, z, weaponId);
      } else if (roll < 0.72) {
        this.spawnPickup(LootType.SHIELD, x, z);
      } else if (roll < 0.9) {
        this.spawnPickup(LootType.MEDKIT, x, z);
      } else {
        this.spawnPickup(LootType.AMMO, x, z);
      }
    }

    // Scattered island loot
    let spawned = 0;
    for (let attempts = 0; attempts < 250 && spawned < 34; attempts += 1) {
      const x = (rand() * 2 - 1) * 115;
      const z = (rand() * 2 - 1) * 115;
      const y = getTerrainHeight(x, z);
      if (y < 1.2) continue;

      const roll = rand();
      if (roll < 0.42) {
        const weaponId = WEAPON_IDS[Math.floor(rand() * WEAPON_IDS.length)];
        this.spawnPickup(LootType.WEAPON, x, z, weaponId);
      } else if (roll < 0.65) {
        this.spawnPickup(LootType.SHIELD, x, z);
      } else if (roll < 0.85) {
        this.spawnPickup(LootType.MEDKIT, x, z);
      } else {
        this.spawnPickup(LootType.AMMO, x, z);
      }
      spawned += 1;
    }
  }

  _initSharedAssets() {
    this._sharedGeos = {
      weaponBody: new THREE.BoxGeometry(0.11, 0.14, 0.56),
      weaponBarrel: new THREE.CylinderGeometry(0.022, 0.025, 0.42, 6),
      weaponStock: new THREE.BoxGeometry(0.08, 0.16, 0.24),
      box: new THREE.BoxGeometry(0.46, 0.38, 0.46),
      ring: new THREE.RingGeometry(0.42, 0.56, 14),
    };
    this._sharedGeos.weaponBarrel.rotateX(Math.PI * 0.5);
    this._sharedGeos.ring.rotateX(-Math.PI / 2);

    this._sharedMats = {
      medkit: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5, flatShading: true }),
      shield: new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4, flatShading: true }),
      ammo: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.6, flatShading: true }),
      gunDark: new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.45, metalness: 0.65, flatShading: true }),
      ringMed: new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }),
      ringShield: new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }),
      ringAmmo: new THREE.MeshBasicMaterial({ color: 0xeab308, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }),
    };

    for (const id of WEAPON_IDS) {
      const def = WeaponDefs[id];
      this._sharedMats[`weapon_${id}`] = new THREE.MeshStandardMaterial({
        color: def.bodyColor,
        emissive: def.rarityColor,
        emissiveIntensity: 0.22,
        roughness: 0.55,
        flatShading: true,
      });
      this._sharedMats[`ring_${id}`] = new THREE.MeshBasicMaterial({
        color: def.rarityColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      });
    }
  }

  spawnPickup(type, x, z, weaponId = null, baseYOverride = null) {
    const baseY = baseYOverride !== null ? baseYOverride : getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    let itemMesh;
    let ringMesh;
    let label = '';

    if (type === LootType.WEAPON) {
      const def = WeaponDefs[weaponId] || WeaponDefs.AR;
      // Fast shared-geometry 3-part gun silhouette for ground loot (saves 450+ draw calls on mobile!)
      itemMesh = new THREE.Group();
      const body = new THREE.Mesh(this._sharedGeos.weaponBody, this._sharedMats[`weapon_${def.id}`]);
      const barrel = new THREE.Mesh(this._sharedGeos.weaponBarrel, this._sharedMats.gunDark);
      barrel.position.set(0, 0.025, -0.34);
      const stock = new THREE.Mesh(this._sharedGeos.weaponStock, this._sharedMats.gunDark);
      stock.position.set(0, -0.02, 0.28);
      itemMesh.add(body, barrel, stock);
      itemMesh.rotation.z = 0.2;
      ringMesh = new THREE.Mesh(this._sharedGeos.ring, this._sharedMats[`ring_${def.id}`]);
      label = def.name;
    } else if (type === LootType.MEDKIT) {
      itemMesh = new THREE.Mesh(this._sharedGeos.box, this._sharedMats.medkit);
      ringMesh = new THREE.Mesh(this._sharedGeos.ring, this._sharedMats.ringMed);
      label = 'MEDKIT (+50 HP)';
    } else if (type === LootType.SHIELD) {
      itemMesh = new THREE.Mesh(this._sharedGeos.box, this._sharedMats.shield);
      ringMesh = new THREE.Mesh(this._sharedGeos.ring, this._sharedMats.ringShield);
      label = 'SHIELD CELL (+50)';
    } else {
      itemMesh = new THREE.Mesh(this._sharedGeos.box, this._sharedMats.ammo);
      ringMesh = new THREE.Mesh(this._sharedGeos.ring, this._sharedMats.ringAmmo);
      label = 'AMMO PACK';
    }

    itemMesh.position.y = 0.55;
    itemMesh.castShadow = false;
    ringMesh.position.y = 0.08;
    group.add(itemMesh, ringMesh);
    this._root.add(group);

    const pickup = {
      id: this._nextId++,
      type,
      weaponId,
      label,
      x,
      y: baseY,
      z,
      group,
      itemMesh,
      phase: (this._nextId * 0.7) % (Math.PI * 2),
      active: true,
    };
    this._items.push(pickup);
    return pickup;
  }

  spawnDeathLoot(x, z, weaponId) {
    if (weaponId) {
      this.spawnPickup(LootType.WEAPON, x - 0.6, z, weaponId);
    }
    this.spawnPickup(LootType.SHIELD, x + 0.6, z + 0.3);
    this.spawnPickup(LootType.MEDKIT, x, z - 0.6);
  }

  getActiveItems() {
    return this._items;
  }

  findNearestPickup(pos, maxDist = 2.6) {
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

  collectPickup(id) {
    const idx = this._items.findIndex((it) => it.id === id && it.active);
    if (idx === -1) return null;
    const item = this._items[idx];
    item.active = false;
    this._root.remove(item.group);
    this._items.splice(idx, 1);
    return item;
  }

  update(elapsedTime, playerPos = null) {
    for (let i = 0; i < this._items.length; i += 1) {
      const item = this._items[i];
      if (!item.active) continue;
      if (playerPos) {
        const dx = item.x - playerPos.x;
        const dz = item.z - playerPos.z;
        if (dx * dx + dz * dz > 7225) continue; // skip > 85m bob/spin CPU work
      }
      item.itemMesh.rotation.y = elapsedTime * 1.8 + item.phase;
      item.itemMesh.position.y = 0.55 + Math.sin(elapsedTime * 2.6 + item.phase) * 0.1;
    }
  }

  dispose() {
    this._items = [];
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
