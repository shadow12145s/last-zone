import * as THREE from 'three';

const ZONE_PHASES = [
  { waitTime: 18, shrinkTime: 24, targetRadius: 102, damagePerSec: 2 },
  { waitTime: 14, shrinkTime: 22, targetRadius: 60, damagePerSec: 4 },
  { waitTime: 12, shrinkTime: 18, targetRadius: 28, damagePerSec: 7 },
  { waitTime: 10, shrinkTime: 16, targetRadius: 8, damagePerSec: 12 },
];

/**
 * Manages the shrinking Battle Royale Safe Zone ("THE LAST ZONE"),
 * 3D storm wall visual, phase timers, and storm damage calculation.
 */
export class SafeZoneManager {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;

    this.phaseIndex = 0;
    this.state = 'WAITING'; // 'WAITING' | 'SHRINKING' | 'FINAL'
    this.timer = 0;

    this.currentX = 0;
    this.currentZ = 0;
    this.currentRadius = 155;

    this.startX = 0;
    this.startZ = 0;
    this.startRadius = 155;

    this.targetX = 0;
    this.targetZ = 0;
    this.targetRadius = 102;
    this.damagePerSec = 2;

    this._wallMesh = null;
    this._ringMesh = null;
    this._pulseElapsed = 0;
  }

  init() {
    this.dispose();
    this.phaseIndex = 0;
    this.state = 'WAITING';
    this.currentX = 0;
    this.currentZ = 0;
    this.currentRadius = 155;
    this._pulseElapsed = 0;

    this._planNextTarget();

    // Translucent cylindrical storm barrier
    const geo = new THREE.CylinderGeometry(1, 1, 110, 56, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this._wallMesh = new THREE.Mesh(geo, mat);
    this._wallMesh.position.set(this.currentX, 42, this.currentZ);
    this._wallMesh.scale.set(this.currentRadius, 1, this.currentRadius);
    this._wallMesh.renderOrder = 2;
    this.sceneManager.addWorldObject(this._wallMesh);

    // Ground storm boundary energy ring
    const ringGeo = new THREE.RingGeometry(0.985, 1.015, 64);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this._ringMesh.position.set(this.currentX, 1.4, this.currentZ);
    this._ringMesh.scale.setScalar(this.currentRadius);
    this.sceneManager.addWorldObject(this._ringMesh);
  }

  _planNextTarget() {
    if (this.phaseIndex >= ZONE_PHASES.length) {
      this.state = 'FINAL';
      this.timer = 0;
      return;
    }

    const phase = ZONE_PHASES[this.phaseIndex];
    this.startX = this.currentX;
    this.startZ = this.currentZ;
    this.startRadius = this.currentRadius;

    const maxShift = Math.max(0, (this.currentRadius - phase.targetRadius) * 0.55);
    const angle = Math.random() * Math.PI * 2;
    const shift = Math.random() * maxShift;

    // Keep final center safely on Veyron Island interior
    this.targetX = Math.max(-75, Math.min(75, this.currentX + Math.cos(angle) * shift));
    this.targetZ = Math.max(-75, Math.min(75, this.currentZ + Math.sin(angle) * shift));
    this.targetRadius = phase.targetRadius;
    this.damagePerSec = phase.damagePerSec;

    this.state = 'WAITING';
    this.timer = phase.waitTime;
  }

  update(dt) {
    if (this.state === 'FINAL') return;

    const phase = ZONE_PHASES[this.phaseIndex];
    if (!phase) return;

    this.timer -= dt;

    if (this.state === 'WAITING') {
      if (this.timer <= 0) {
        this.state = 'SHRINKING';
        this.timer = phase.shrinkTime;
      }
    } else if (this.state === 'SHRINKING') {
      const elapsed = phase.shrinkTime - Math.max(0, this.timer);
      const t = Math.min(1, elapsed / phase.shrinkTime);

      this.currentX = this.startX + (this.targetX - this.startX) * t;
      this.currentZ = this.startZ + (this.targetZ - this.startZ) * t;
      this.currentRadius = this.startRadius + (this.targetRadius - this.startRadius) * t;

      if (this.timer <= 0) {
        this.currentX = this.targetX;
        this.currentZ = this.targetZ;
        this.currentRadius = this.targetRadius;
        this.phaseIndex += 1;
        this._planNextTarget();
      }
    }

    this._pulseElapsed += dt;

    if (this._wallMesh) {
      this._wallMesh.position.set(this.currentX, 42, this.currentZ);
      this._wallMesh.scale.set(Math.max(1, this.currentRadius), 1, Math.max(1, this.currentRadius));
      this._wallMesh.material.color.setHex(
        this.state === 'SHRINKING' ? 0xef4444 : 0x3b82f6
      );
      this._wallMesh.material.opacity =
        (this.state === 'SHRINKING' ? 0.34 : 0.24) + Math.sin(this._pulseElapsed * 3.5) * 0.05;
    }

    if (this._ringMesh) {
      this._ringMesh.position.set(this.currentX, 1.4, this.currentZ);
      this._ringMesh.scale.setScalar(Math.max(1, this.currentRadius));
      this._ringMesh.material.color.setHex(
        this.state === 'SHRINKING' ? 0xf87171 : 0x38bdf8
      );
    }
  }

  isInsideZone(x, z) {
    return Math.hypot(x - this.currentX, z - this.currentZ) <= this.currentRadius;
  }

  distanceOutside(x, z) {
    return Math.max(0, Math.hypot(x - this.currentX, z - this.currentZ) - this.currentRadius);
  }

  dispose() {
    if (this._wallMesh) {
      if (this._wallMesh.parent) {
        this._wallMesh.parent.remove(this._wallMesh);
      }
      this._wallMesh.geometry.dispose();
      this._wallMesh.material.dispose();
      this._wallMesh = null;
    }
    if (this._ringMesh) {
      if (this._ringMesh.parent) {
        this._ringMesh.parent.remove(this._ringMesh);
      }
      this._ringMesh.geometry.dispose();
      this._ringMesh.material.dispose();
      this._ringMesh = null;
    }
  }
}
