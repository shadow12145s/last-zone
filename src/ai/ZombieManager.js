import { ZombieController } from './ZombieController.js';
import { getTerrainHeight } from '../world/TerrainNoise.js';

/**
 * Escalating Zombie Wave Horde manager for Offline Survival and Online Co-op Zombie Mode.
 * Spawns ONLY during active ZOMBIE_MODE gameplay (never in Lobby or Menu).
 */
export class ZombieManager {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.zombies = [];
    this.colliderToZombie = new Map();
    this.wave = 0;
    this.totalSlain = 0;
    this._nextId = 1;
    this._waveBreakTimer = 0;
    this._seedState = 1337;
  }

  setSeed(seed) {
    this._seedState = (Number(seed) || 1337) >>> 0;
  }

  _rand() {
    this._seedState = (this._seedState * 1664525 + 1013904223) >>> 0;
    return this._seedState / 4294967296;
  }

  startNextWave(centerX = 0, centerZ = 0) {
    this.disposeZombiesOnly();
    this.wave += 1;
    const count = Math.min(22, 4 + this.wave * 3);

    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + this._rand() * 0.45;
      const dist = 26 + this._rand() * 28;
      const sx = Math.max(-135, Math.min(135, centerX + Math.cos(angle) * dist));
      const sz = Math.max(-135, Math.min(135, centerZ + Math.sin(angle) * dist));
      if (getTerrainHeight(sx, sz) < 0.4) continue;

      let variant = 'WALKER';
      if (this.wave >= 2 && i % 4 === 1) variant = 'SPRINTER';
      if (this.wave >= 3 && i % 6 === 0) variant = 'BRUTE';

      const z = new ZombieController(this._nextId++, variant, this.sceneManager, this.physicsManager);
      z.spawn(sx, sz);
      this.zombies.push(z);
      if (z.colliderHandle !== null) {
        this.colliderToZombie.set(z.colliderHandle, z);
      }
    }
    return this.wave;
  }

  getAliveCount() {
    let alive = 0;
    for (let i = 0; i < this.zombies.length; i += 1) {
      if (this.zombies[i].alive) alive += 1;
    }
    return alive;
  }

  getZombieByColliderHandle(handle) {
    return this.colliderToZombie.get(handle) || null;
  }

  fixedUpdate(dt, targets, onAttackPlayer, onGroan, onWaveCleared) {
    let alive = 0;
    for (let i = 0; i < this.zombies.length; i += 1) {
      const z = this.zombies[i];
      if (z.alive) {
        alive += 1;
        z.fixedUpdate(dt, targets, onAttackPlayer, onGroan);
      }
    }

    if (this.wave > 0 && alive === 0) {
      if (this._waveBreakTimer <= 0) {
        this._waveBreakTimer = 3.5;
        onWaveCleared?.(this.wave);
      } else {
        this._waveBreakTimer -= dt;
        if (this._waveBreakTimer <= 0) {
          const anchor = targets[0]?.position || { x: 0, z: 0 };
          this.startNextWave(anchor.x, anchor.z);
        }
      }
    }
  }

  updateVisuals(dt) {
    for (let i = 0; i < this.zombies.length; i += 1) {
      if (this.zombies[i].alive) {
        this.zombies[i].updateVisuals(dt);
      }
    }
  }

  disposeZombiesOnly() {
    for (let i = 0; i < this.zombies.length; i += 1) {
      this.zombies[i].dispose();
    }
    this.zombies = [];
    this.colliderToZombie.clear();
  }

  dispose() {
    this.disposeZombiesOnly();
    this.wave = 0;
    this.totalSlain = 0;
    this._waveBreakTimer = 0;
  }
}
