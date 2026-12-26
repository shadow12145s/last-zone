import * as THREE from 'three';
import { getTerrainHeight, seededRandom } from './TerrainNoise.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';
import { LootType } from './LootDefs.js';

const AIRCRAFT_ALT = 68;
const AIRCRAFT_SPEED = 42;
const DROP_FALL_SPEED = 8.5;
const MAX_DROPS_PER_MATCH = 3;

function buildAircraftMesh() {
  const mats = getMaterialLibrary();
  const group = new THREE.Group();
  group.name = 'AirdropAircraft';

  // Fuselage
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.8, 16.5), mats.darkSteel);
  body.castShadow = true;
  group.add(body);

  // Nose cone
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.75, 4.0, 8), mats.trim);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.z = -10.2;
  group.add(nose);

  // High main wings
  const wing = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.55, 3.6), mats.concrete);
  wing.position.set(0, 1.35, -1.2);
  group.add(wing);

  // Twin turboprop nacelles
  for (const wx of [-5.8, 5.8]) {
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 3.2, 8), mats.hazard);
    engine.rotation.x = Math.PI * 0.5;
    engine.position.set(wx, 0.8, -2.5);
    group.add(engine);
  }

  // Tail stabilizer & vertical fin
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.42, 2.2), mats.concrete);
  hTail.position.set(0, 1.1, 7.6);
  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.6, 2.8), mats.hazard);
  vTail.position.set(0, 3.0, 7.2);
  group.add(hTail, vTail);

  // Belly beacon lights
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.6), mats.emissiveRed);
  beacon.position.set(0, -1.5, 0);
  group.add(beacon);

  return group;
}

let _sharedCrateBodyMat = null;

function buildSupplyCrateMesh() {
  const mats = getMaterialLibrary();
  const root = new THREE.Group();
  root.name = 'AirdropSupplyCrate';

  // Reuse single armored steel crate material across all drops
  if (!_sharedCrateBodyMat) {
    _sharedCrateBodyMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.42,
      metalness: 0.48,
    });
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.25, 1.9), _sharedCrateBodyMat);
  base.position.y = 0.625;
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  // Corner hazard reinforcement bands
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.22, 1.98), mats.hazard);
  band.position.y = 0.35;
  root.add(band);

  // Hinged lid pivot (opens smoothly when looted)
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 1.25, -0.95);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.28, 1.98), mats.hazard);
  lid.position.set(0, 0.14, 0.95);
  lid.castShadow = true;
  lidPivot.add(lid);
  root.add(lidPivot);

  // Blinking red top beacon
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), mats.emissiveRed);
  beacon.position.set(0, 0.36, 0.95);
  lidPivot.add(beacon);

  // Parachute canopy & riser lines (hidden once landed)
  const chute = new THREE.Group();
  chute.position.y = 4.6;
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(3.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mats.hazard
  );
  canopy.position.y = 1.6;
  chute.add(canopy);
  for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 5.2, 4), mats.trim);
    cord.position.set(lx * 0.65, -0.2, lz * 0.65);
    cord.rotation.z = lx > 0 ? 0.26 : -0.26;
    cord.rotation.x = lz > 0 ? -0.26 : 0.26;
    chute.add(cord);
  }
  root.add(chute);

  return { root, lidPivot, chute, beacon };
}

/**
 * Dynamic Battle Royale Airdrop & Supply Crate System (TASK 10).
 * Manages cargo aircraft flyover, parachute supply crate descent, red signal smoke,
 * hinged lid opening animation, atomic high-value loot release, and minimap markers.
 */
export class AirdropManager {
  constructor(sceneManager, physicsManager, lootManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.lootManager = lootManager;

    this._root = new THREE.Group();
    this._root.name = 'Airdrops';
    this.crates = [];      // active/landed crates
    this._aircraft = null;
    this._nextDropTimer = 18;
    this._dropsSpawned = 0;
    this._nextId = 1;
    this._smokeTimer = 0;
    this._elapsed = 0;
    this._rand = seededRandom(20261010);
    this.onEvent = null;
  }

  init(seed = 20261010) {
    this.dispose();
    this._rand = seededRandom(seed);
    this._nextDropTimer = 18;
    this._dropsSpawned = 0;
    this._smokeTimer = 0;
    this._elapsed = 0;
    this.sceneManager.addWorldObject(this._root);
  }

  /**
   * Manually or automatically launches an airdrop flyover toward (targetX, targetZ).
   */
  triggerAirdrop(safeZone = null, customTarget = null) {
    if (this._aircraft || this._dropsSpawned >= MAX_DROPS_PER_MATCH) return null;

    let tx = 0;
    let tz = 0;
    if (customTarget && Number.isFinite(customTarget.x) && Number.isFinite(customTarget.z)) {
      tx = customTarget.x;
      tz = customTarget.z;
    } else if (safeZone) {
      let picked = false;
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const a = this._rand() * Math.PI * 2;
        const r = this._rand() * Math.max(12, safeZone.targetRadius * 0.65);
        const cx = Math.max(-200, Math.min(200, safeZone.targetX + Math.cos(a) * r));
        const cz = Math.max(-200, Math.min(200, safeZone.targetZ + Math.sin(a) * r));
        if (getTerrainHeight(cx, cz) > 1.2) {
          tx = cx;
          tz = cz;
          picked = true;
          break;
        }
      }
      if (!picked) {
        tx = Math.max(-200, Math.min(200, safeZone.targetX));
        tz = Math.max(-200, Math.min(200, safeZone.targetZ));
      }
    }

    const angle = this._rand() * Math.PI * 2;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const startDist = 290;

    const mesh = buildAircraftMesh();
    mesh.position.set(tx - dirX * startDist, AIRCRAFT_ALT, tz - dirZ * startDist);
    mesh.rotation.y = Math.atan2(-dirX, -dirZ);
    this._root.add(mesh);

    this._aircraft = {
      mesh,
      dirX,
      dirZ,
      targetX: tx,
      targetZ: tz,
      dropped: false,
      traveled: 0,
      dropDist: startDist,
    };
    this._dropsSpawned += 1;
    this._nextDropTimer = 68;

    this.onEvent?.({
      type: 'INCOMING',
      x: Math.round(tx),
      z: Math.round(tz),
      dropNumber: this._dropsSpawned,
    });
    return { targetX: tx, targetZ: tz, dropNumber: this._dropsSpawned };
  }

  _releaseCrate(x, z) {
    const gy = getTerrainHeight(x, z);
    const built = buildSupplyCrateMesh();
    built.root.position.set(x, AIRCRAFT_ALT - 2, z);
    this._root.add(built.root);

    const crate = {
      id: this._nextId++,
      x,
      z,
      y: AIRCRAFT_ALT - 2,
      groundY: gy,
      state: 'FALLING', // 'FALLING' | 'LANDED' | 'OPENING' | 'LOOTED'
      looted: false,
      lidAngle: 0,
      collider: null,
      ...built,
    };
    this.crates.push(crate);
    this.onEvent?.({ type: 'DROPPED', id: crate.id, x: Math.round(x), z: Math.round(z) });
    return crate;
  }

  findNearestInteractable(pos, maxDist = 4.2, includeLooted = false) {
    let best = null;
    let bestD = maxDist;
    for (const c of this.crates) {
      if (c.state === 'FALLING') continue;
      if (!includeLooted && c.looted) continue;
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d < bestD && Math.abs(c.groundY - pos.y) < 3.5) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  /**
   * Opens a landed supply crate once, releasing guaranteed high-tier loot items.
   */
  openCrate(crate) {
    if (!crate || crate.state === 'FALLING') return { ok: false, reason: 'NOT_LANDED' };
    if (crate.looted) {
      this.onEvent?.({ type: 'ALREADY_LOOTED', id: crate.id });
      return { ok: false, reason: 'ALREADY_LOOTED' };
    }

    crate.looted = true;
    crate.state = 'OPENING';

    if (this.lootManager) {
      const wPool = ['SNIPER', 'LMG', 'BURST'];
      const weaponId = wPool[Math.floor(this._rand() * wPool.length)];
      const gearPool = [
        { type: LootType.HELMET, itemId: 'HELMET_3', rarity: 'LEGENDARY' },
        { type: LootType.ARMOR, itemId: 'ARMOR_3', rarity: 'EPIC' },
        { type: LootType.BACKPACK, itemId: 'BACKPACK_3', rarity: 'EPIC' },
      ];
      const gear = gearPool[Math.floor(this._rand() * gearPool.length)];
      const attPool = ['SCOPE_8X', 'MUZZLE_SUPP', 'MAG_QUICK', 'GRIP_VERT'];
      const attId = attPool[Math.floor(this._rand() * attPool.length)];
      const ammoId = weaponId === 'SNIPER' ? 'AMMO_SNIPER' : 'AMMO_RIFLE';

      const ring = [
        { type: LootType.WEAPON, weaponId, itemId: weaponId, ox: -1.8, oz: 0.4 },
        { type: gear.type, itemId: gear.itemId, rarity: gear.rarity, ox: 1.8, oz: 0.4 },
        { type: LootType.ATTACHMENT, itemId: attId, ox: 0, oz: 1.9 },
        { type: LootType.MEDKIT, itemId: 'MEDKIT', ox: -1.2, oz: -1.6 },
        { type: LootType.AMMO, itemId: ammoId, ox: 1.2, oz: -1.6 },
      ];
      for (const drop of ring) {
        this.lootManager.spawnPickup(
          drop.type,
          crate.x + drop.ox,
          crate.z + drop.oz,
          drop.weaponId || null,
          null,
          { itemId: drop.itemId, rarity: drop.rarity }
        );
      }
    }

    this.onEvent?.({ type: 'OPENED', id: crate.id, x: Math.round(crate.x), z: Math.round(crate.z) });
    return { ok: true, id: crate.id };
  }

  getNetworkSnapshot() {
    return {
      dropsSpawned: this._dropsSpawned,
      crates: this.crates.map((c) => ({
        id: c.id,
        x: Number(c.x.toFixed(1)),
        y: Number(c.y.toFixed(1)),
        z: Number(c.z.toFixed(1)),
        state: c.state,
        looted: c.looted,
      })),
    };
  }

  update(dt, safeZone = null, particleSystem = null) {
    this._elapsed += dt;

    // Schedule next automatic airdrop inside active match
    if (!this._aircraft && this._dropsSpawned < MAX_DROPS_PER_MATCH) {
      this._nextDropTimer -= dt;
      if (this._nextDropTimer <= 0) {
        this.triggerAirdrop(safeZone);
      }
    }

    // Move active cargo aircraft
    if (this._aircraft) {
      const ac = this._aircraft;
      const step = AIRCRAFT_SPEED * dt;
      ac.mesh.position.x += ac.dirX * step;
      ac.mesh.position.z += ac.dirZ * step;
      ac.traveled += step;

      if (!ac.dropped && ac.traveled >= ac.dropDist) {
        ac.dropped = true;
        this._releaseCrate(ac.targetX, ac.targetZ);
      }
      if (ac.traveled >= ac.dropDist * 2.15) {
        this._root.remove(ac.mesh);
        this._aircraft = null;
      }
    }

    // Update crate descent, parachute sway, lid opening & signal smoke
    this._smokeTimer += dt;
    const emitSmokeNow = this._smokeTimer >= 0.24;
    if (emitSmokeNow) this._smokeTimer = 0;

    for (const c of this.crates) {
      if (c.state === 'FALLING') {
        c.y -= DROP_FALL_SPEED * dt;
        c.root.position.set(c.x, c.y, c.z);
        c.root.rotation.z = Math.sin(this._elapsed * 1.9 + c.id) * 0.14;
        if (c.y <= c.groundY) {
          c.y = c.groundY;
          c.root.position.y = c.groundY;
          c.root.rotation.z = 0;
          c.chute.visible = false;
          c.state = 'LANDED';
          if (this.physicsManager?.createStaticCuboid) {
            c.collider = this.physicsManager.createStaticCuboid(
              c.x,
              c.groundY + 0.72,
              c.z,
              0.95,
              0.72,
              0.95
            );
          }
          this.onEvent?.({ type: 'LANDED', id: c.id, x: Math.round(c.x), z: Math.round(c.z) });
        }
      } else if (c.state === 'OPENING') {
        c.lidAngle = Math.min(2.0, c.lidAngle + dt * 3.8);
        c.lidPivot.rotation.x = -c.lidAngle;
        if (c.lidAngle >= 2.0) c.state = 'LOOTED';
      }

      if (c.state === 'LANDED' && emitSmokeNow && particleSystem?.emitSmoke) {
        particleSystem.emitSmoke({ x: c.x, y: c.groundY + 1.55, z: c.z }, 1, 0xef4444, 1.8, 1.1, 2.2);
      }
      if (c.beacon) {
        c.beacon.visible = !c.looted && Math.sin(this._elapsed * 7 + c.id) > 0;
      }
    }
  }

  dispose() {
    if (this._aircraft) {
      this._root.remove(this._aircraft.mesh);
      this._aircraft = null;
    }
    const world = this.physicsManager?.world;
    for (const c of this.crates) {
      if (c.collider && world && world.colliders.contains(c.collider.handle)) {
        world.removeCollider(c.collider, true);
      }
      c.collider = null;
    }
    this.crates = [];
    this._root.clear();
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
