import * as THREE from 'three';

export const ZONE_PHASES = Object.freeze([
  { waitTime: 22, shrinkTime: 28, targetRadius: 185, damagePerSec: 2 },
  { waitTime: 18, shrinkTime: 24, targetRadius: 118, damagePerSec: 4 },
  { waitTime: 14, shrinkTime: 22, targetRadius: 68, damagePerSec: 6 },
  { waitTime: 12, shrinkTime: 18, targetRadius: 30, damagePerSec: 9 },
  { waitTime: 10, shrinkTime: 15, targetRadius: 8, damagePerSec: 13 },
]);

export const INITIAL_ZONE_RADIUS = 268;
export const FINAL_ZONE_DPS = 15;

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
    this.currentRadius = 268;

    this.startX = 0;
    this.startZ = 0;
    this.startRadius = 268;

    this.targetX = 0;
    this.targetZ = 0;
    this.targetRadius = 185;
    this.damagePerSec = 2;
    this.progress = 0;
    this.onPhaseChange = null;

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
    this.currentRadius = 268;
    this._pulseElapsed = 0;

    this._planNextTarget();

    // Animated scrolling energy-band storm barrier (NaN-safe HDR emissive shader)
    const geo = new THREE.CylinderGeometry(1, 1, 110, 56, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x3b82f6) },
        uBaseAlpha: { value: 0.28 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uBaseAlpha;
        varying vec2 vUv;
        void main() {
          float h = clamp(vUv.y, 0.0, 1.0);
          float fadeTop = 1.0 - smoothstep(0.18, 1.0, h);
          float groundRim = 1.0 - smoothstep(0.0, 0.09, h);
          float scroll = fract(vUv.y * 14.0 - uTime * 0.45);
          float scan = smoothstep(0.42, 0.5, scroll) * smoothstep(0.58, 0.5, scroll);
          float stripe = smoothstep(0.46, 0.5, fract(vUv.x * 48.0)) * smoothstep(0.54, 0.5, fract(vUv.x * 48.0));
          float alpha = clamp(uBaseAlpha * fadeTop + groundRim * 0.52 + scan * 0.18 + stripe * 0.07 * fadeTop, 0.0, 0.85);
          vec3 col = uColor * (0.95 + groundRim * 1.45 + scan * 0.7);
          gl_FragColor = vec4(col, alpha);
        }
      `,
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
      this.progress = 1;
      this.damagePerSec = FINAL_ZONE_DPS;
      this.onPhaseChange?.({ state: 'FINAL', phase: this.phaseIndex, damagePerSec: this.damagePerSec });
      return;
    }

    const phase = ZONE_PHASES[this.phaseIndex];
    this.startX = this.currentX;
    this.startZ = this.currentZ;
    this.startRadius = this.currentRadius;

    const maxShift = Math.max(0, (this.currentRadius - phase.targetRadius) * 0.55);
    const angle = Math.random() * Math.PI * 2;
    const shift = Math.random() * maxShift;

    // Keep final center safely on expanded 640x640 Veyron Island interior
    this.targetX = Math.max(-165, Math.min(165, this.currentX + Math.cos(angle) * shift));
    this.targetZ = Math.max(-165, Math.min(165, this.currentZ + Math.sin(angle) * shift));
    this.targetRadius = phase.targetRadius;
    this.damagePerSec = phase.damagePerSec;

    this.state = 'WAITING';
    this.timer = phase.waitTime;
    this.progress = 0;
    this.onPhaseChange?.({
      state: 'WAITING',
      phase: this.phaseIndex + 1,
      waitTime: phase.waitTime,
      targetRadius: phase.targetRadius,
      damagePerSec: phase.damagePerSec,
    });
  }

  getNetworkSnapshot() {
    return {
      phaseIndex: this.phaseIndex,
      state: this.state,
      timer: Number(this.timer.toFixed(2)),
      progress: Number(this.progress.toFixed(3)),
      currentX: Number(this.currentX.toFixed(2)),
      currentZ: Number(this.currentZ.toFixed(2)),
      currentRadius: Number(this.currentRadius.toFixed(2)),
      targetX: Number(this.targetX.toFixed(2)),
      targetZ: Number(this.targetZ.toFixed(2)),
      targetRadius: Number(this.targetRadius.toFixed(2)),
      damagePerSec: this.damagePerSec,
    };
  }

  applyNetworkSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    if (Number.isFinite(snap.phaseIndex)) this.phaseIndex = snap.phaseIndex;
    if (snap.state) this.state = snap.state;
    if (Number.isFinite(snap.timer)) this.timer = snap.timer;
    if (Number.isFinite(snap.progress)) this.progress = snap.progress;
    if (Number.isFinite(snap.currentX)) this.currentX = snap.currentX;
    if (Number.isFinite(snap.currentZ)) this.currentZ = snap.currentZ;
    if (Number.isFinite(snap.currentRadius)) this.currentRadius = Math.max(1, snap.currentRadius);
    if (Number.isFinite(snap.targetX)) this.targetX = snap.targetX;
    if (Number.isFinite(snap.targetZ)) this.targetZ = snap.targetZ;
    if (Number.isFinite(snap.targetRadius)) this.targetRadius = Math.max(1, snap.targetRadius);
    if (Number.isFinite(snap.damagePerSec)) this.damagePerSec = snap.damagePerSec;
  }

  update(dt) {
    this._pulseElapsed += dt;

    if (this.state !== 'FINAL') {
      const phase = ZONE_PHASES[this.phaseIndex];
      if (phase) {
        this.timer -= dt;
        if (this.state === 'WAITING') {
          this.progress = Math.max(0, Math.min(1, 1 - Math.max(0, this.timer) / phase.waitTime));
          if (this.timer <= 0) {
            this.state = 'SHRINKING';
            this.timer = phase.shrinkTime;
            this.progress = 0;
            this.onPhaseChange?.({
              state: 'SHRINKING',
              phase: this.phaseIndex + 1,
              shrinkTime: phase.shrinkTime,
              damagePerSec: phase.damagePerSec,
            });
          }
        } else if (this.state === 'SHRINKING') {
          const elapsed = phase.shrinkTime - Math.max(0, this.timer);
          const t = Math.min(1, elapsed / phase.shrinkTime);
          this.progress = t;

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
      }
    }

    if (this._wallMesh) {
      this._wallMesh.position.set(this.currentX, 42, this.currentZ);
      this._wallMesh.scale.set(Math.max(1, this.currentRadius), 1, Math.max(1, this.currentRadius));
      const u = this._wallMesh.material?.uniforms;
      if (u) {
        u.uTime.value = this._pulseElapsed;
        const hot = this.state === 'SHRINKING' || this.state === 'FINAL';
        u.uColor.value.setHex(hot ? 0x3b82f6 : 0x2563eb);
        u.uBaseAlpha.value =
          (hot ? 0.36 : 0.25) + Math.sin(this._pulseElapsed * 3.5) * 0.05;
      }
    }

    if (this._ringMesh) {
      this._ringMesh.position.set(this.currentX, 1.4, this.currentZ);
      this._ringMesh.scale.setScalar(Math.max(1, this.currentRadius));
      this._ringMesh.material.color.setHex(
        this.state === 'SHRINKING' || this.state === 'FINAL' ? 0xf87171 : 0x38bdf8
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
