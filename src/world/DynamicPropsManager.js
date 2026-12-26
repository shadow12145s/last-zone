import * as THREE from 'three';
import { getTerrainHeight } from './TerrainNoise.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';

const PROP_LAYOUT = [
  // Central Outpost courtyard & entrance
  { x: -3.2, z: 13.8, kind: 'CRATE', yaw: 0.25 },
  { x: -1.8, z: 14.3, kind: 'CRATE', yaw: -0.18 },
  { x: -2.5, z: 14.0, kind: 'CRATE', stackY: 1.0, yaw: 0.12 },
  { x: 3.4, z: 13.2, kind: 'BARREL' },
  { x: 4.5, z: 12.6, kind: 'BARREL' },
  { x: 0.6, z: 18.2, kind: 'CRATE', yaw: 0.45 },
  // Spawn clearing approach
  { x: -5.2, z: 22.8, kind: 'BARREL' },
  { x: -4.1, z: 23.4, kind: 'CRATE', yaw: -0.3 },
  { x: 4.8, z: 21.5, kind: 'CRATE', yaw: 0.6 },
  // East Warehouse exterior & interior
  { x: 49.5, z: -4.0, kind: 'BARREL' },
  { x: 50.6, z: -3.4, kind: 'BARREL' },
  { x: 48.8, z: -6.2, kind: 'CRATE', yaw: 0.15 },
  { x: 53.2, z: -13.5, kind: 'CRATE', yaw: -0.4 },
  { x: 54.6, z: -13.0, kind: 'BARREL' },
  // North Watchtower perimeter
  { x: -34.2, z: -55.0, kind: 'BARREL' },
  { x: -41.5, z: -56.4, kind: 'CRATE', yaw: 0.35 },
  { x: -36.5, z: -64.5, kind: 'CRATE', yaw: -0.22 },
  { x: -35.2, z: -63.8, kind: 'BARREL' },
];

/**
 * Real Rapier 3D dynamic physics props (wooden supply crates & explosive hazard barrels).
 * Responds to gravity, stacking, player/vehicle ramming, bullet impulses,
 * grenade radial blasts, and barrel chain-reaction explosions.
 */
export class DynamicPropsManager {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this._root = new THREE.Group();
    this._root.name = 'DynamicPhysicsProps';
    this.props = [];
    this._byColliderHandle = new Map();
    this._crateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    this._barrelGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.05, 16);
    this._bandGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.11, 16);
    this._pendingExplosions = [];
  }

  init() {
    this.dispose();
    const mats = getMaterialLibrary();
    this._root.clear();
    this.sceneManager.addWorldObject(this._root);

    for (let i = 0; i < PROP_LAYOUT.length; i += 1) {
      const spec = PROP_LAYOUT[i];
      const gy = getTerrainHeight(spec.x, spec.z);
      const isBarrel = spec.kind === 'BARREL';
      const y = gy + (isBarrel ? 0.56 : 0.5) + (spec.stackY ?? 0);

      let mesh;
      let handle;
      if (isBarrel) {
        const group = new THREE.Group();
        const bodyMesh = new THREE.Mesh(this._barrelGeo, mats.barrelDynamic);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        const topBand = new THREE.Mesh(this._bandGeo, mats.hazard);
        topBand.position.y = 0.24;
        const botBand = new THREE.Mesh(this._bandGeo, mats.hazard);
        botBand.position.y = -0.24;
        group.add(bodyMesh, topBand, botBand);
        mesh = group;
        handle = this.physicsManager.createDynamicCylinder(spec.x, y, spec.z, 0.525, 0.36, {
          density: 1.45,
          friction: 0.65,
          restitution: 0.18,
          linearDamping: 0.4,
          angularDamping: 0.55,
        });
      } else {
        mesh = new THREE.Mesh(this._crateGeo, mats.wood);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        handle = this.physicsManager.createDynamicCuboid(spec.x, y, spec.z, 0.475, 0.475, 0.475, {
          density: 0.95,
          friction: 0.78,
          restitution: 0.12,
          linearDamping: 0.42,
          angularDamping: 0.65,
          yaw: spec.yaw ?? 0,
        });
      }

      mesh.position.set(spec.x, y, spec.z);
      if (spec.yaw) mesh.rotation.y = spec.yaw;
      this._root.add(mesh);

      const prop = {
        id: `prop_${i}`,
        kind: spec.kind,
        mesh,
        body: handle.body,
        collider: handle.collider,
        hp: isBarrel ? 60 : 9999,
        alive: true,
      };
      this.props.push(prop);
      this._byColliderHandle.set(handle.collider.handle, prop);
    }
  }

  getPropByColliderHandle(handle) {
    return this._byColliderHandle.get(handle) || null;
  }

  applyBulletHit(colliderHandle, dir, damage = 24) {
    const prop = this._byColliderHandle.get(colliderHandle);
    if (!prop || !prop.alive || !this.physicsManager.isBodyValid(prop.body)) return null;

    prop.body.wakeUp();
    const force = prop.kind === 'BARREL' ? 6.5 : 4.2;
    prop.body.applyImpulse(
      {
        x: dir.x * force,
        y: Math.max(0.8, dir.y * force + 1.4),
        z: dir.z * force,
      },
      true
    );

    if (prop.kind === 'BARREL') {
      prop.hp -= damage;
      if (prop.hp <= 0) {
        this._detonateBarrel(prop);
        return { exploded: true, kind: prop.kind };
      }
    }
    return { exploded: false, kind: prop.kind };
  }

  _detonateBarrel(prop) {
    if (!prop.alive) return;
    prop.alive = false;
    const t = prop.body.translation();
    const pos = new THREE.Vector3(t.x, t.y, t.z);
    this._byColliderHandle.delete(prop.collider.handle);
    this._root.remove(prop.mesh);
    this.physicsManager.removeRigidBody(prop.body);
    this._pendingExplosions.push(pos);
  }

  applyExplosionDamage(origin, radius, maxDamage) {
    for (let i = 0; i < this.props.length; i += 1) {
      const p = this.props[i];
      if (!p.alive || p.kind !== 'BARREL' || !this.physicsManager.isBodyValid(p.body)) continue;
      const t = p.body.translation();
      const dist = Math.hypot(t.x - origin.x, t.y - origin.y, t.z - origin.z);
      if (dist <= radius) {
        p.hp -= maxDamage * (1 - dist / radius);
        if (p.hp <= 0) {
          this._detonateBarrel(p);
        }
      }
    }
  }

  /**
   * Lets running players and moving vehicles realistically shove dynamic crates & barrels.
   */
  applyMoverBump(pos, velocity, radius = 0.85, strength = 1.0) {
    for (let i = 0; i < this.props.length; i += 1) {
      const p = this.props[i];
      if (!p.alive || !this.physicsManager.isBodyValid(p.body)) continue;
      const t = p.body.translation();
      const dx = t.x - pos.x;
      const dz = t.z - pos.z;
      const dy = Math.abs(t.y - pos.y);
      if (dy > 1.8) continue;
      const dist = Math.hypot(dx, dz);
      const minDist = radius + 0.55;
      if (dist < minDist && dist > 1e-3) {
        const inv = 1 / dist;
        const speed = Math.hypot(velocity.x, velocity.z);
        const push = Math.min(22, (1.8 + speed * 0.9) * strength);
        p.body.wakeUp();
        p.body.applyImpulse(
          {
            x: dx * inv * push,
            y: Math.min(5.0, push * 0.25),
            z: dz * inv * push,
          },
          true
        );
      }
    }
  }

  sync(onBarrelExplode) {
    for (let i = 0; i < this.props.length; i += 1) {
      const p = this.props[i];
      if (!p.alive || !this.physicsManager.isBodyValid(p.body)) continue;
      const t = p.body.translation();
      const q = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }

    if (this._pendingExplosions.length > 0) {
      const queue = this._pendingExplosions.splice(0, this._pendingExplosions.length);
      for (const pos of queue) {
        this.physicsManager.applyRadialImpulse(pos, 10.5, 28, 0.72);
        onBarrelExplode?.(pos, 9.5, 110);
      }
    }
  }

  get aliveCount() {
    let c = 0;
    for (let i = 0; i < this.props.length; i += 1) {
      if (this.props[i].alive) c += 1;
    }
    return c;
  }

  dispose() {
    for (const p of this.props) {
      if (p.alive && this.physicsManager.isBodyValid(p.body)) {
        this.physicsManager.removeRigidBody(p.body);
      }
    }
    this.props = [];
    this._byColliderHandle.clear();
    this._pendingExplosions = [];
    this._root.clear();
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
