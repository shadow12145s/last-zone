import * as THREE from 'three';
import { getTerrainHeight } from './TerrainNoise.js';

const DEVICE_SPECS = [
  {
    id: 'SCANNER_CENTER',
    kind: 'SCANNER',
    label: 'ZONE SCANNER BEACON',
    x: 0,
    z: -12,
    cooldown: 20,
    color: 0x38bdf8,
  },
  {
    id: 'RECHARGE_EAST',
    kind: 'RECHARGE',
    label: 'SHIELD & MED PYLON',
    x: 48,
    z: -10,
    cooldown: 22,
    color: 0x22c55e,
  },
  {
    id: 'RECHARGE_WEST',
    kind: 'RECHARGE',
    label: 'SHIELD & MED PYLON',
    x: -54,
    z: 22,
    cooldown: 22,
    color: 0x22c55e,
  },
];

/**
 * Interactive Tactical Zone Devices placed across Veyron Island:
 * - Zone Scanner Beacons reveal zone telemetry and grant XP.
 * - Field Recharge Pylons replenish shield/health on cooldown.
 */
export class ZoneDevices {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this.devices = [];
    this._root = new THREE.Group();
    this._root.name = 'ZoneDevices';
    this._elapsed = 0;
  }

  init() {
    this.dispose();
    this._root = new THREE.Group();
    this._root.name = 'ZoneDevices';
    this.sceneManager.addWorldObject(this._root);

    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.35,
      flatShading: true,
    });

    for (const spec of DEVICE_SPECS) {
      const y = getTerrainHeight(spec.x, spec.z);
      const group = new THREE.Group();
      group.position.set(spec.x, y, spec.z);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 1.2, 8), baseMat);
      pedestal.position.y = 0.6;
      pedestal.castShadow = true;
      group.add(pedestal);

      const coreMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 0.6,
        roughness: 0.3,
      });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), coreMat);
      crystal.position.y = 1.85;
      group.add(crystal);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.05, 6, 20),
        new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.78 })
      );
      halo.rotation.x = Math.PI * 0.5;
      halo.position.y = 1.35;
      group.add(halo);

      this._root.add(group);
      this.devices.push({
        ...spec,
        y,
        cooldownLeft: 0,
        crystal,
        halo,
        coreMat,
      });
    }
  }

  findNearestReady(pos, maxDist = 3.2) {
    let best = null;
    let bestDistSq = maxDist * maxDist;
    for (let i = 0; i < this.devices.length; i += 1) {
      const d = this.devices[i];
      if (d.cooldownLeft > 0) continue;
      const dx = d.x - pos.x;
      const dz = d.z - pos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq && Math.abs(d.y - pos.y) < 3.5) {
        best = d;
        bestDistSq = distSq;
      }
    }
    return best;
  }

  activate(device, playerController, safeZoneManager, audioManager) {
    if (!device || device.cooldownLeft > 0 || !playerController) return null;
    device.cooldownLeft = device.cooldown;
    device.coreMat.emissiveIntensity = 0.12;
    audioManager?.playDeviceActivate?.();

    if (device.kind === 'RECHARGE') {
      playerController.shield = Math.min(playerController.maxShield, playerController.shield + 40);
      playerController.health = Math.min(playerController.maxHealth, playerController.health + 25);
      return {
        kind: 'RECHARGE',
        message: 'SHIELD +40 / HP +25 RESTORED',
      };
    }

    const distToSafe = safeZoneManager
      ? Math.max(0, Math.round(safeZoneManager.distanceOutside(playerController.position.x, playerController.position.z)))
      : 0;
    const rad = safeZoneManager ? Math.round(safeZoneManager.targetRadius) : 100;
    return {
      kind: 'SCANNER',
      message: `ZONE SCAN: NEXT R=${rad}m • STORM DIST ${distToSafe}m`,
    };
  }

  update(dt) {
    this._elapsed += dt;
    for (let i = 0; i < this.devices.length; i += 1) {
      const d = this.devices[i];
      if (d.cooldownLeft > 0) {
        d.cooldownLeft = Math.max(0, d.cooldownLeft - dt);
        if (d.cooldownLeft <= 0) {
          d.coreMat.emissiveIntensity = 0.6;
        }
      }
      if (d.crystal) {
        d.crystal.rotation.y = this._elapsed * (d.cooldownLeft > 0 ? 0.5 : 2.1);
        d.crystal.position.y = 1.85 + Math.sin(this._elapsed * 2.5 + i) * 0.12;
      }
      if (d.halo) {
        d.halo.rotation.z = this._elapsed * 1.4;
      }
    }
  }

  dispose() {
    this.devices = [];
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
