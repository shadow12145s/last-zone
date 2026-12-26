import * as THREE from 'three';
import { getTerrainHeight } from '../world/TerrainNoise.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';

const GRENADE_GRAVITY = -22;
const FUSE_SECONDS = 1.65;
const BLAST_RADIUS = 8.5;
const MAX_DAMAGE = 125;

/**
 * Real parabolic Frag Grenade system (PDF Blueprint Section 8).
 * Handles ballistic flight, terrain bounce, fuse telegraph blink, explosion shockwave VFX,
 * and AoE damage against AI bots and Zombie Horde enemies.
 */
export class ThrowableManager {
  constructor(sceneManager, physicsManager = null) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this._root = new THREE.Group();
    this._root.name = 'Throwables';
    this._active = [];
    this._blasts = [];
    this._bodyGeo = new THREE.SphereGeometry(0.16, 12, 10);
    this._ringGeo = new THREE.RingGeometry(0.4, 1.0, 24);
    this._ringGeo.rotateX(-Math.PI / 2);
    this._blastGeo = new THREE.SphereGeometry(1, 14, 10);
  }

  init() {
    this.dispose();
    this.sceneManager.addWorldObject(this._root);
  }

  throwFrag(origin, dir) {
    const mats = getMaterialLibrary();
    const mesh = new THREE.Mesh(this._bodyGeo, mats.emissiveAmber);
    mesh.castShadow = true;
    mesh.position.copy(origin);
    this._root.add(mesh);

    const speed = 18.5;
    const vx = dir.x * speed;
    const vy = Math.max(4.5, dir.y * speed + 5.8);
    const vz = dir.z * speed;

    let body = null;
    if (this.physicsManager?.world && this.physicsManager.createDynamicBall) {
      const handle = this.physicsManager.createDynamicBall(origin.x, origin.y, origin.z, 0.16, {
        density: 2.2,
        friction: 0.58,
        restitution: 0.44,
        linearDamping: 0.2,
        angularDamping: 0.35,
        ccd: true,
        linvel: { x: vx, y: vy, z: vz },
      });
      body = handle.body;
    }

    this._active.push({
      mesh,
      body,
      pos: origin.clone(),
      vel: new THREE.Vector3(vx, vy, vz),
      fuse: FUSE_SECONDS,
      bounced: false,
    });
  }

  _spawnExplosion(pos) {
    const ballMat = new THREE.MeshBasicMaterial({
      color: 0xff8c2b,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ball = new THREE.Mesh(this._blastGeo, ballMat);
    ball.position.set(pos.x, pos.y + 0.6, pos.z);
    ball.scale.setScalar(0.6);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this._ringGeo, ringMat);
    ring.position.set(pos.x, getTerrainHeight(pos.x, pos.z) + 0.12, pos.z);
    ring.scale.setScalar(0.8);

    this._root.add(ball, ring);
    this._blasts.push({ ball, ring, matB: ballMat, matR: ringMat, age: 0, maxAge: 0.55 });
  }

  update(dt, onExplode) {
    for (let i = this._active.length - 1; i >= 0; i -= 1) {
      const g = this._active[i];
      g.fuse -= dt;

      if (g.body && this.physicsManager?.isBodyValid(g.body)) {
        const t = g.body.translation();
        const q = g.body.rotation();
        g.pos.set(t.x, t.y, t.z);
        g.mesh.position.set(t.x, t.y, t.z);
        g.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      } else {
        g.vel.y += GRENADE_GRAVITY * dt;
        g.pos.addScaledVector(g.vel, dt);
        const gy = getTerrainHeight(g.pos.x, g.pos.z) + 0.16;
        if (g.pos.y <= gy) {
          g.pos.y = gy;
          g.vel.y = Math.abs(g.vel.y) * 0.38;
          g.vel.x *= 0.6;
          g.vel.z *= 0.6;
          g.bounced = true;
        }
        g.mesh.position.copy(g.pos);
      }

      const blink = Math.sin(g.fuse * 26) > 0;
      g.mesh.scale.setScalar(blink ? 1.25 : 0.95);

      if (g.fuse <= 0) {
        if (g.body && this.physicsManager?.isBodyValid(g.body)) {
          this.physicsManager.removeRigidBody(g.body);
        }
        this._root.remove(g.mesh);
        this._active.splice(i, 1);
        this._spawnExplosion(g.pos);
        this.physicsManager?.applyRadialImpulse?.(g.pos, BLAST_RADIUS * 1.25, 26, 0.7);
        onExplode?.(g.pos, BLAST_RADIUS, MAX_DAMAGE);
      }
    }

    for (let i = this._blasts.length - 1; i >= 0; i -= 1) {
      const b = this._blasts[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.maxAge);
      b.ball.scale.setScalar(0.6 + t * 5.2);
      b.matB.opacity = (1 - t) * 0.9;
      b.ring.scale.setScalar(0.8 + t * BLAST_RADIUS);
      b.matR.opacity = (1 - t) * 0.85;
      if (t >= 1) {
        this._root.remove(b.ball, b.ring);
        b.matB.dispose();
        b.matR.dispose();
        this._blasts.splice(i, 1);
      }
    }
  }

  get activeCount() {
    return this._active.length;
  }

  dispose() {
    for (const g of this._active) {
      if (g.body && this.physicsManager?.isBodyValid(g.body)) {
        this.physicsManager.removeRigidBody(g.body);
      }
      this._root.remove(g.mesh);
    }
    this._active = [];
    for (const b of this._blasts) {
      this._root.remove(b.ball, b.ring);
      b.matB.dispose();
      b.matR.dispose();
    }
    this._blasts = [];
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
