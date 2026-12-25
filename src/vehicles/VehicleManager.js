import { VehicleController } from './VehicleController.js';

const VEHICLE_SPAWNS = [
  { x: 12, z: 18, yaw: Math.PI * 0.5, variant: 'DESERT' },
  { x: -16, z: 32, yaw: -Math.PI * 0.4, variant: 'MILITARY' },
];

/**
 * Manages match vehicles. Spawns ONLY inside active gameplay matches (never in Menu/Lobby).
 */
export class VehicleManager {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.vehicles = [];
    this.colliderToVehicle = new Map();
  }

  spawnDefaults() {
    this.dispose();
    for (let i = 0; i < VEHICLE_SPAWNS.length; i += 1) {
      const s = VEHICLE_SPAWNS[i];
      const v = new VehicleController(i + 1, s.variant, this.sceneManager, this.physicsManager);
      v.spawn(s.x, s.z, s.yaw);
      this.vehicles.push(v);
      if (v.colliderHandle !== null) {
        this.colliderToVehicle.set(v.colliderHandle, v);
      }
    }
  }

  findNearby(position, maxDist = 4.5) {
    let best = null;
    let bestDist = maxDist;
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i];
      if (!v.alive || v.occupiedBy) continue;
      const d = Math.hypot(v.position.x - position.x, v.position.z - position.z);
      if (d < bestDist) {
        best = v;
        bestDist = d;
      }
    }
    return best;
  }

  getVehicleByColliderHandle(handle) {
    return this.colliderToVehicle.get(handle) || null;
  }

  fixedUpdate(dt, driveInput, isBlockedFn) {
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i];
      if (v.alive) {
        v.fixedUpdate(dt, driveInput, isBlockedFn);
      }
    }
  }

  updateVisuals() {
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i];
      if (v.alive) v.updateVisuals();
    }
  }

  dispose() {
    for (let i = 0; i < this.vehicles.length; i += 1) {
      this.vehicles[i].dispose();
    }
    this.vehicles = [];
    this.colliderToVehicle.clear();
  }
}
