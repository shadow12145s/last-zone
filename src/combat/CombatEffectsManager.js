import * as THREE from 'three';
import { ParticleSystem } from './ParticleSystem.js';

const MAX_TRACERS = 48;

/**
 * Pooled 3D bullet tracers, expanding shockwave rings, dynamic muzzle flash light,
 * and unified GPU ParticleSystem (2 draw calls for 896 additive/smoke particles).
 */
export class CombatEffectsManager {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'CombatEffects';

    this._tracers = [];
    this._tracerCursor = 0;

    this._rings = [];
    this._ringCursor = 0;

    this.particles = new ParticleSystem(sceneManager);

    this._muzzleFlash = null;
    this._muzzleLight = null;
    this._muzzleLife = 0;

    this._tmpMid = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  init() {
    this._tracers = [];
    this._rings = [];
    this._root.clear();

    const tracerGeo = new THREE.CylinderGeometry(0.026, 0.026, 1, 4);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._sharedGeos = [tracerGeo];

    for (let i = 0; i < MAX_TRACERS; i += 1) {
      const mat = tracerMat.clone();
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this._root.add(mesh);
      this._tracers.push({ mesh, life: 0, maxLife: 0.085 });
    }
    tracerMat.dispose();

    const flashGeo = new THREE.OctahedronGeometry(0.2, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffdf7e,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._sharedGeos.push(flashGeo);
    this._muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this._muzzleFlash.visible = false;
    this._muzzleLight = new THREE.PointLight(0xffb84d, 4.5, 9, 1.8);
    this._muzzleLight.visible = false;
    this._root.add(this._muzzleFlash, this._muzzleLight);

    // Pooled expanding impact shockwave rings (non-allocating VFX layer)
    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 20);
    ringGeo.rotateX(-Math.PI * 0.5);
    this._sharedGeos.push(ringGeo);
    for (let i = 0; i < 12; i += 1) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(ringGeo, rMat);
      rMesh.visible = false;
      this._root.add(rMesh);
      this._rings.push({ mesh: rMesh, life: 0, maxLife: 0.28 });
    }

    this.sceneManager.addWorldObject(this._root);
    this.particles.init();
  }

  spawnTracer(startPos, endPos, colorHex = 0xffd27d) {
    if (this._tracers.length === 0) return;
    const item = this._tracers[this._tracerCursor];
    this._tracerCursor = (this._tracerCursor + 1) % MAX_TRACERS;

    this._tmpDir.subVectors(endPos, startPos);
    const len = Math.max(0.2, Math.min(120, this._tmpDir.length()));
    if (len < 0.05) return;

    this._tmpDir.normalize();
    this._tmpMid.copy(startPos).addScaledVector(this._tmpDir, len * 0.5);

    item.mesh.material.color.setHex(colorHex);
    item.mesh.position.copy(this._tmpMid);
    item.mesh.scale.set(1, len, 1);
    item.mesh.quaternion.setFromUnitVectors(this._up, this._tmpDir);
    item.mesh.visible = true;
    item.life = item.maxLife;
  }

  spawnMuzzleFlash(pos, colorHex = 0xffcf70, dir = null) {
    if (!this._muzzleFlash || !this._muzzleLight) return;
    this._muzzleFlash.position.copy(pos);
    this._muzzleFlash.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this._muzzleFlash.scale.setScalar(0.85 + Math.random() * 0.55);
    this._muzzleFlash.material.color.setHex(colorHex);
    this._muzzleFlash.visible = true;
    this._muzzleLight.position.copy(pos);
    this._muzzleLight.color.setHex(colorHex);
    this._muzzleLight.visible = true;
    this._muzzleLife = 0.055;

    this.particles.emitMuzzleSmoke(pos, dir || { x: 0, y: 0.2, z: 0 });
  }

  spawnImpact(pos, colorHex = 0xfbbf24, count = 4) {
    this.particles.emitSparks(pos, Math.max(4, count * 2), colorHex, 7.5, -14);
    if (count >= 3) {
      this.particles.emitSmoke(pos, 2, 0xb8bec6, 0.75, 1.4, 0.55);
    }

    if (this._rings.length > 0) {
      const r = this._rings[this._ringCursor];
      this._ringCursor = (this._ringCursor + 1) % this._rings.length;
      r.mesh.position.set(pos.x, pos.y + 0.08, pos.z);
      r.mesh.material.color.setHex(colorHex);
      r.mesh.material.opacity = 0.88;
      r.mesh.scale.setScalar(0.5);
      r.mesh.visible = true;
      r.life = r.maxLife;
    }
  }

  spawnExplosion(pos, radius = 8.5) {
    this.particles.emitExplosion(pos, radius);
  }

  update(dt) {
    if (this._muzzleLife > 0) {
      this._muzzleLife -= dt;
      if (this._muzzleLife <= 0) {
        if (this._muzzleFlash) this._muzzleFlash.visible = false;
        if (this._muzzleLight) this._muzzleLight.visible = false;
      }
    }

    for (let i = 0; i < this._tracers.length; i += 1) {
      const t = this._tracers[i];
      if (!t.mesh.visible) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
      }
    }

    for (let i = 0; i < this._rings.length; i += 1) {
      const r = this._rings[i];
      if (!r.mesh.visible) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.5 + p * 3.4);
      r.mesh.material.opacity = (1 - p) * 0.85;
    }

    this.particles.update(dt);
  }

  dispose() {
    this.particles.dispose();
    for (const t of this._tracers) t.mesh?.material?.dispose?.();
    for (const r of this._rings) r.mesh?.material?.dispose?.();
    this._muzzleFlash?.material?.dispose?.();
    if (this._sharedGeos) {
      for (const g of this._sharedGeos) g?.dispose?.();
      this._sharedGeos = [];
    }
    this._tracers = [];
    this._rings = [];
    this._muzzleFlash = null;
    this._muzzleLight = null;
    this._root.clear();
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
