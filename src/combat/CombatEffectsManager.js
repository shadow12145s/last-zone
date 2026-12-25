import * as THREE from 'three';

const MAX_TRACERS = 48;
const MAX_SPARKS = 64;

/**
 * Pooled 3D bullet tracers and impact sparks for zero-GC combat visuals.
 */
export class CombatEffectsManager {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'CombatEffects';

    this._tracers = [];
    this._tracerCursor = 0;

    this._sparks = [];
    this._sparkCursor = 0;

    this._muzzleFlash = null;
    this._muzzleLight = null;
    this._muzzleLife = 0;

    this._tmpMid = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  init() {
    this._tracers = [];
    this._sparks = [];
    this._root.clear();

    const tracerGeo = new THREE.CylinderGeometry(0.024, 0.024, 1, 4);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.9,
    });

    for (let i = 0; i < MAX_TRACERS; i += 1) {
      const mat = tracerMat.clone();
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this._root.add(mesh);
      this._tracers.push({ mesh, life: 0, maxLife: 0.085 });
    }
    tracerMat.dispose();

    const flashGeo = new THREE.OctahedronGeometry(0.18, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffdf7e,
      transparent: true,
      opacity: 0.92,
    });
    this._muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this._muzzleFlash.visible = false;
    this._muzzleLight = new THREE.PointLight(0xffb84d, 4.5, 9, 1.8);
    this._muzzleLight.visible = false;
    this._root.add(this._muzzleFlash, this._muzzleLight);

    const sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this._root.add(mesh);
      this._sparks.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.25,
      });
    }

    this.sceneManager.addWorldObject(this._root);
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

  spawnMuzzleFlash(pos, colorHex = 0xffcf70) {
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
  }

  spawnImpact(pos, colorHex = 0xfbbf24, count = 4) {
    if (this._sparks.length === 0) return;
    for (let i = 0; i < count; i += 1) {
      const s = this._sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % MAX_SPARKS;

      s.mesh.position.copy(pos);
      s.mesh.material.color.setHex(colorHex);
      s.mesh.scale.setScalar(1);
      s.mesh.visible = true;
      s.life = s.maxLife;
      s.vel.set(
        (Math.random() - 0.5) * 7,
        1.5 + Math.random() * 4.5,
        (Math.random() - 0.5) * 7
      );
    }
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

    for (let i = 0; i < this._sparks.length; i += 1) {
      const s = this._sparks[i];
      if (!s.mesh.visible) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(Math.max(0.1, s.life / s.maxLife));
    }
  }

  dispose() {
    this._tracers = [];
    this._sparks = [];
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
