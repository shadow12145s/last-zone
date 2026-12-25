import * as THREE from 'three';
import { getTerrainHeight } from '../world/TerrainNoise.js';

/**
 * Interactive shooting-range targets for OFFLINE TRAINING GROUND practice.
 * Respawns knocked-down steel silhouettes automatically after 3 seconds.
 */
export class TrainingTargets {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.targets = [];
    this.colliderToTarget = new Map();
    this._root = new THREE.Group();
    this._root.name = 'TrainingRangeTargets';
  }

  init() {
    this.dispose();
    this._root = new THREE.Group();
    this._root.name = 'TrainingRangeTargets';
    this.sceneManager.addWorldObject(this._root);

    const coords = [
      { x: 18, z: 32, moving: false },
      { x: 24, z: 32, moving: false },
      { x: 30, z: 32, moving: false },
      { x: 20, z: 42, moving: true },
      { x: 28, z: 46, moving: true },
      { x: 24, z: 54, moving: false },
    ];

    const plateMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.45,
      metalness: 0.25,
      flatShading: true,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, flatShading: true });

    for (let i = 0; i < coords.length; i += 1) {
      const spec = coords[i];
      const gy = getTerrainHeight(spec.x, spec.z);
      const meshGroup = new THREE.Group();
      meshGroup.position.set(spec.x, gy, spec.z);

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.4, 0.24), postMat);
      post.position.y = 0.7;
      meshGroup.add(post);

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.1, 0.22), plateMat.clone());
      body.position.y = 1.45;
      body.castShadow = true;
      meshGroup.add(body);

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.24), plateMat.clone());
      head.position.y = 2.22;
      meshGroup.add(head);

      this._root.add(meshGroup);

      const collider = this.physicsManager.createStaticCuboid(spec.x, gy + 1.45, spec.z, 0.42, 0.95, 0.25);
      const target = {
        id: i + 1,
        callsign: `RANGE-TARGET-${i + 1}`,
        baseX: spec.x,
        baseZ: spec.z,
        moving: spec.moving,
        phase: i * 1.1,
        meshGroup,
        body,
        collider,
        colliderHandle: collider ? collider.handle : null,
        hp: 100,
        downTimer: 0,
        alive: true,
      };
      this.targets.push(target);
      if (target.colliderHandle !== null) {
        this.colliderToTarget.set(target.colliderHandle, target);
      }
    }
  }

  getTargetByColliderHandle(handle) {
    return this.colliderToTarget.get(handle) || null;
  }

  hitTarget(target, damage) {
    if (!target || !target.alive) return { hit: false, knocked: false };
    target.hp -= damage;
    if (target.hp <= 0) {
      target.alive = false;
      target.downTimer = 3.0;
      target.meshGroup.rotation.x = Math.PI * 0.48;
      return { hit: true, knocked: true };
    }
    return { hit: true, knocked: false };
  }

  update(dt) {
    for (let i = 0; i < this.targets.length; i += 1) {
      const t = this.targets[i];
      if (!t.alive) {
        t.downTimer -= dt;
        if (t.downTimer <= 0) {
          t.alive = true;
          t.hp = 100;
          t.meshGroup.rotation.x = 0;
        }
      } else if (t.moving) {
        t.phase += dt * 1.4;
        const offsetX = Math.sin(t.phase) * 3.2;
        const nx = t.baseX + offsetX;
        const ny = getTerrainHeight(nx, t.baseZ);
        t.meshGroup.position.set(nx, ny, t.baseZ);
        if (t.collider) {
          t.collider.setTranslation({ x: nx, y: ny + 1.45, z: t.baseZ }, true);
        }
      }
    }
  }

  dispose() {
    this.targets = [];
    this.colliderToTarget.clear();
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
