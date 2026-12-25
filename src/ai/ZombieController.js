import * as THREE from 'three';
import { getTerrainHeight } from '../world/TerrainNoise.js';
import { createContactShadowMesh } from '../engine/MaterialLibrary.js';

const CAPSULE_RADIUS = 0.4;
const CAPSULE_HALF_HEIGHT = 0.55;
const CAPSULE_CENTER_TO_FEET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;

const ZOMBIE_VARIANTS = Object.freeze({
  WALKER: { hp: 75, speed: 4.5, dmg: 14, scale: 1.0, skin: 0x6b8e63, shirt: 0x3b4238, eyes: 0x4ade80 },
  SPRINTER: { hp: 55, speed: 7.4, dmg: 12, scale: 0.94, skin: 0x7a9a70, shirt: 0x4c2f2f, eyes: 0xfacc15 },
  BRUTE: { hp: 165, speed: 3.6, dmg: 24, scale: 1.24, skin: 0x4d6b47, shirt: 0x1e293b, eyes: 0xef4444 },
});

/**
 * Low-poly 3D Zombie driven by Rapier KinematicCharacterController for Zombie Survival Mode.
 */
export class ZombieController {
  constructor(id, variantId = 'WALKER', sceneManager, physicsManager) {
    this.id = id;
    this.variantId = ZOMBIE_VARIANTS[variantId] ? variantId : 'WALKER';
    this.spec = ZOMBIE_VARIANTS[this.variantId];
    this.callsign = `${this.variantId}-${id}`;
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;

    this.alive = true;
    this.health = this.spec.hp;
    this.attackCooldown = 0;
    this.groanTimer = 2 + Math.random() * 5;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this._animPhase = Math.random() * Math.PI * 2;

    this._body = null;
    this._collider = null;
    this._controller = null;
    this._root = new THREE.Group();
    this._root.name = `Zombie_${this.callsign}`;
    this._parts = {};
    this._hitMats = [];
    this._hitFlashTimer = 0;
    this._capsuleCenterToFeet = CAPSULE_CENTER_TO_FEET * this.spec.scale;
    this._desiredDelta = { x: 0, y: 0, z: 0 };
    this._nextPos = { x: 0, y: 0, z: 0 };
  }

  spawn(x, z) {
    const gy = getTerrainHeight(x, z);
    const feetY = gy + 0.4;
    const sc = this.spec.scale;
    const handle = this.physicsManager.createKinematicPlayer(
      x,
      feetY + this._capsuleCenterToFeet,
      z,
      CAPSULE_RADIUS * sc,
      CAPSULE_HALF_HEIGHT * sc
    );
    this._body = handle.body;
    this._collider = handle.collider;
    this._controller = handle.controller;
    this.position.set(x, feetY, z);

    this._buildMesh();
    this.sceneManager.addWorldObject(this._root);
  }

  _buildMesh() {
    this._root.clear();
    const s = this.spec;
    const matSkin = new THREE.MeshStandardMaterial({ color: s.skin, roughness: 0.88, flatShading: true });
    const matShirt = new THREE.MeshStandardMaterial({ color: s.shirt, roughness: 0.9, flatShading: true });
    const matLegs = new THREE.MeshStandardMaterial({ color: 0x1e252e, roughness: 0.9, flatShading: true });
    const matEyes = new THREE.MeshStandardMaterial({
      color: s.eyes,
      emissive: s.eyes,
      emissiveIntensity: 1.55,
      roughness: 0.25,
    });

    // Grounded contact shadow disc
    this._root.add(createContactShadowMesh(0.72));

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.66, 0.34), matShirt);
    torso.position.y = 1.1;
    torso.rotation.x = this.variantId === 'SPRINTER' ? 0.32 : 0.16;
    torso.castShadow = true;
    this._root.add(torso);

    // Variant silhouette cues (SPRINTER dorsal spikes, BRUTE heavy pauldrons, WALKER exposed ribs)
    if (this.variantId === 'BRUTE') {
      const shoulderGeo = new THREE.BoxGeometry(0.32, 0.24, 0.36);
      const shL = new THREE.Mesh(shoulderGeo, matLegs);
      shL.position.set(-0.42, 1.38, -0.02);
      shL.rotation.z = 0.2;
      const shR = shL.clone();
      shR.position.x = 0.42;
      shR.rotation.z = -0.2;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 0.1), matLegs);
      plate.position.set(0, 1.16, -0.2);
      this._root.add(shL, shR, plate);
    } else if (this.variantId === 'SPRINTER') {
      const spikeGeo = new THREE.ConeGeometry(0.08, 0.3, 5);
      for (let i = 0; i < 3; i += 1) {
        const sp = new THREE.Mesh(spikeGeo, matEyes);
        sp.position.set(0, 1.05 + i * 0.18, 0.22);
        sp.rotation.x = 1.05;
        this._root.add(sp);
      }
    } else {
      const ribGeo = new THREE.BoxGeometry(0.38, 0.06, 0.06);
      for (let r = 0; r < 2; r += 1) {
        const rib = new THREE.Mesh(ribGeo, matSkin);
        rib.position.set(0, 1.02 + r * 0.16, -0.18);
        this._root.add(rib);
      }
    }

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), matSkin);
    head.position.set(0, 1.58, this.variantId === 'SPRINTER' ? -0.12 : -0.05);
    head.castShadow = true;
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.22), matLegs);
    jaw.position.set(0, -0.14, -0.1);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.055, 0.045), matEyes);
    eyeL.position.set(-0.08, 0.03, -0.19);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.08;
    head.add(jaw, eyeL, eyeR);
    this._root.add(head);

    const armGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
    const armL = new THREE.Mesh(armGeo, matSkin);
    armL.position.set(-0.37, 1.32, -0.15);
    armL.rotation.x = -1.35;
    const armR = new THREE.Mesh(armGeo, matSkin);
    armR.position.set(0.37, 1.32, -0.15);
    armR.rotation.x = -1.35;
    this._root.add(armL, armR);

    const legGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
    const legL = new THREE.Mesh(legGeo, matLegs);
    legL.position.set(-0.14, 0.42, 0);
    const legR = new THREE.Mesh(legGeo, matLegs);
    legR.position.set(0.14, 0.42, 0);
    this._root.add(legL, legR);

    this._root.scale.setScalar(s.scale);
    this._parts = { armL, armR, legL, legR };
    this._hitMats = [matSkin, matShirt];
    this._root.position.copy(this.position);
  }

  get colliderHandle() {
    return this._collider ? this._collider.handle : null;
  }

  _removePhysics() {
    if (this._controller) {
      this.physicsManager.removeCharacterController(this._controller);
      this._controller = null;
    }
    if (this._body) {
      this.physicsManager.removeRigidBody(this._body);
      this._body = null;
    }
    this._collider = null;
  }

  takeDamage(amount) {
    if (!this.alive) return { hit: false, eliminated: false };
    this.health = Math.max(0, this.health - amount);
    this._hitFlashTimer = 0.14;
    if (this.health <= 0) {
      this.alive = false;
      this._root.visible = false;
      this._removePhysics();
      return { hit: true, eliminated: true };
    }
    return { hit: true, eliminated: false };
  }

  fixedUpdate(dt, targets, onAttackPlayer, onGroan) {
    if (!this.alive || !this._body || !this._controller) return;
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    let nearest = null;
    let bestDist = Infinity;
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      if (!t || !t.alive) continue;
      const d = Math.hypot(t.position.x - this.position.x, t.position.z - this.position.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = t;
      }
    }

    if (nearest) {
      const dx = nearest.position.x - this.position.x;
      const dz = nearest.position.z - this.position.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      this.yaw = Math.atan2(-dx / len, -dz / len);

      if (bestDist <= 1.85 && Math.abs(nearest.position.y - this.position.y) < 2.2) {
        this.velocity.x = 0;
        this.velocity.z = 0;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = 1.15;
          onAttackPlayer?.(this, nearest, this.spec.dmg);
        }
      } else {
        this.velocity.x = (dx / len) * this.spec.speed;
        this.velocity.z = (dz / len) * this.spec.speed;
      }

      this.groanTimer -= dt;
      if (this.groanTimer <= 0) {
        this.groanTimer = 4 + Math.random() * 6;
        if (bestDist < 38) onGroan?.(bestDist);
      }
    }

    this.velocity.y = Math.max(-32, this.velocity.y - 22 * dt);

    this._desiredDelta.x = this.velocity.x * dt;
    this._desiredDelta.y = this.velocity.y * dt;
    this._desiredDelta.z = this.velocity.z * dt;
    this._controller.computeColliderMovement(this._collider, this._desiredDelta);
    const resolved = this._controller.computedMovement();
    if (this._controller.computedGrounded() && this.velocity.y < 0) {
      this.velocity.y = -0.5;
    }

    const cur = this._body.translation();
    this._nextPos.x = cur.x + resolved.x;
    this._nextPos.y = cur.y + resolved.y;
    this._nextPos.z = cur.z + resolved.z;
    this._body.setNextKinematicTranslation(this._nextPos);
    this.position.set(this._nextPos.x, this._nextPos.y - this._capsuleCenterToFeet, this._nextPos.z);
  }

  updateVisuals(dt) {
    if (!this.alive) return;
    this._root.position.copy(this.position);
    this._root.rotation.y = this.yaw;

    if (this._hitFlashTimer > 0) {
      this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
      const flashing = this._hitFlashTimer > 0;
      for (let i = 0; i < this._hitMats.length; i += 1) {
        const mat = this._hitMats[i];
        mat.emissive.setHex(flashing ? 0xff4444 : 0x000000);
        mat.emissiveIntensity = flashing ? 0.65 : 0;
      }
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.3 && this._parts.legL) {
      this._animPhase += dt * (this.variantId === 'SPRINTER' ? 12 : 8);
      const sw = Math.sin(this._animPhase) * 0.55;
      this._parts.legL.rotation.x = sw;
      this._parts.legR.rotation.x = -sw;
      this._parts.armL.rotation.x = -1.35 + sw * 0.25;
      this._parts.armR.rotation.x = -1.35 - sw * 0.25;
    }
  }

  dispose() {
    this._removePhysics();
    this._parts = {};
    this._hitMats = [];
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
