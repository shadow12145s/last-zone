import * as THREE from 'three';
import { getTerrainHeight, getTerrainSlope, ISLAND_CONFIG } from '../world/TerrainNoise.js';
import { getMaterialLibrary, createContactShadowMesh } from '../engine/MaterialLibrary.js';

const VEHICLE_HALF_W = 1.15;
const VEHICLE_HALF_H = 0.85;
const VEHICLE_HALF_L = 2.1;

/**
 * Authored low-poly tactical 4x4 Recon Buggy (PDF Blueprint Section 11).
 * Supports enter/exit, acceleration/braking/steering, terrain slope alignment,
 * wheel spin/steer animation, headlights/brake lights, vehicle HP & destruction cleanup.
 */
export class VehicleController {
  constructor(id, variant = 'DESERT', sceneManager, physicsManager) {
    this.id = id;
    this.variant = variant;
    this.name = variant === 'MILITARY' ? 'TACTICAL SUV' : 'RECON BUGGY';
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;

    this.alive = true;
    this.health = 240;
    this.maxHealth = 240;
    this.occupiedBy = null;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this._wheelSpin = 0;

    this.maxSpeed = variant === 'MILITARY' ? 20 : 24;
    this.reverseMax = -9;
    this.accel = variant === 'MILITARY' ? 16 : 21;
    this.brakeDecel = 26;
    this.turnRate = 2.15;

    this._root = new THREE.Group();
    this._root.name = `Vehicle_${this.id}`;
    this._wheels = [];
    this._frontWheelPivots = [];
    this._brakeLights = [];
    this._body = null;
    this._collider = null;
    this._pitch = 0;
    this._roll = 0;
  }

  spawn(x, z, yaw = 0) {
    const gy = getTerrainHeight(x, z);
    this.position.set(x, gy, z);
    this.yaw = yaw;
    this.speed = 0;
    this.steerAngle = 0;
    this.alive = true;
    this.health = this.maxHealth;

    this._buildMesh();
    this._root.position.copy(this.position);
    this._root.rotation.y = this.yaw;
    this.sceneManager.addWorldObject(this._root);

    // Kinematic collider proxy so bullets/players collide with the vehicle footprint
    const handle = this.physicsManager.createKinematicPlayer(
      x,
      gy + VEHICLE_HALF_H,
      z,
      VEHICLE_HALF_W * 0.9,
      Math.max(0.2, VEHICLE_HALF_L * 0.35)
    );
    this._body = handle.body;
    this._collider = handle.collider;
    this._controller = handle.controller;
  }

  _buildMesh() {
    this._root.clear();
    this._wheels = [];
    this._frontWheelPivots = [];
    this._brakeLights = [];

    const mats = getMaterialLibrary();
    const paintMat = this.variant === 'MILITARY' ? mats.vehiclePaintAlt : mats.vehiclePaint;

    // Grounded contact shadow disc
    const shadow = createContactShadowMesh(2.55);
    shadow.scale.set(0.75, 1, 1.12);
    this._root.add(shadow);

    // Lower chassis frame
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.42, 4.1), mats.darkSteel);
    chassis.position.set(0, 0.56, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    chassis.name = 'vehicleChassis';
    this._root.add(chassis);

    // Sculpted upper body hull
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.46, 3.85), paintMat);
    lowerBody.position.set(0, 0.92, -0.05);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this._root.add(lowerBody);

    // Tapered front hood wedge
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 1.35), paintMat);
    hood.position.set(0, 1.18, -1.25);
    hood.rotation.x = 0.14;
    hood.castShadow = true;
    this._root.add(hood);

    // Front bull bar + hazard bumper
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.24, 0.28), mats.vehicleRollCage);
    bumper.position.set(0, 0.62, -2.1);
    bumper.castShadow = true;
    this._root.add(bumper);
    const guardBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 0.12), mats.hazard);
    guardBar.position.set(0, 0.88, -2.14);
    this._root.add(guardBar);

    // Cabin / roll cage pillars
    const pillarGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.95, 6);
    const pillars = [
      [-0.86, 1.54, -0.45, -0.22],
      [0.86, 1.54, -0.45, -0.22],
      [-0.86, 1.54, 0.95, 0.12],
      [0.86, 1.54, 0.95, 0.12],
    ];
    for (const [px, py, pz, tilt] of pillars) {
      const p = new THREE.Mesh(pillarGeo, mats.vehicleRollCage);
      p.position.set(px, py, pz);
      p.rotation.x = tilt;
      p.castShadow = true;
      this._root.add(p);
    }

    // Roof rack + LED lightbar
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.12, 1.6), mats.vehicleRollCage);
    roof.position.set(0, 1.98, 0.28);
    roof.castShadow = true;
    this._root.add(roof);

    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.1), mats.emissiveCyan);
    lightBar.position.set(0, 2.04, -0.52);
    this._root.add(lightBar);

    // Angled fake-glass windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.72, 0.06), mats.glass);
    windshield.position.set(0, 1.54, -0.5);
    windshield.rotation.x = -0.34;
    windshield.name = 'cockpitGlass';
    this._root.add(windshield);

    // Headlights & taillights
    const headGeo = new THREE.BoxGeometry(0.36, 0.18, 0.08);
    const hlL = new THREE.Mesh(headGeo, mats.emissiveAmber);
    hlL.position.set(-0.72, 0.94, -2.0);
    const hlR = new THREE.Mesh(headGeo, mats.emissiveAmber);
    hlR.position.set(0.72, 0.94, -2.0);
    this._root.add(hlL, hlR);

    const tailGeo = new THREE.BoxGeometry(0.34, 0.14, 0.08);
    const tlL = new THREE.Mesh(tailGeo, mats.emissiveRed);
    tlL.position.set(-0.72, 0.96, 1.92);
    const tlR = new THREE.Mesh(tailGeo, mats.emissiveRed);
    tlR.position.set(0.72, 0.96, 1.92);
    this._root.add(tlL, tlR);
    this._brakeLights.push(tlL, tlR);

    // Rear cargo bed / spare wheel
    const rearRack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.36, 0.95), mats.vehicleRollCage);
    rearRack.position.set(0, 1.24, 1.48);
    this._root.add(rearRack);

    const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 12), mats.rubber);
    spareTire.rotation.x = Math.PI * 0.5;
    spareTire.position.set(0, 1.15, 2.02);
    spareTire.castShadow = true;
    this._root.add(spareTire);

    // 4 articulated wheels (front pair steer, all 4 spin)
    const tireGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.34, 12);
    tireGeo.rotateZ(Math.PI * 0.5);
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.37, 8);
    rimGeo.rotateZ(Math.PI * 0.5);

    const wheelCoords = [
      [-1.08, 0.44, -1.28, true],
      [1.08, 0.44, -1.28, true],
      [-1.08, 0.44, 1.24, false],
      [1.08, 0.44, 1.24, false],
    ];
    for (const [wx, wy, wz, isFront] of wheelCoords) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, wy, wz);
      const wheelMesh = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, mats.rubber);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, mats.trim);
      wheelMesh.add(tire, rim);
      steerPivot.add(wheelMesh);
      this._root.add(steerPivot);
      this._wheels.push(wheelMesh);
      if (isFront) this._frontWheelPivots.push(steerPivot);
    }
  }

  get colliderHandle() {
    return this._collider ? this._collider.handle : null;
  }

  getExitPosition() {
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const ex = this.position.x + rightX * 2.15;
    const ez = this.position.z + rightZ * 2.15;
    return { x: ex, y: getTerrainHeight(ex, ez) + 0.3, z: ez };
  }

  takeDamage(amount) {
    if (!this.alive) return { destroyed: false };
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.alive = false;
      this.speed = 0;
      this.occupiedBy = null;
      this._root.visible = false;
      this._removePhysics();
      return { destroyed: true };
    }
    return { destroyed: false };
  }

  fixedUpdate(dt, input, isBlockedFn) {
    if (!this.alive) return;

    const throttle = this.occupiedBy ? input.moveY : 0; // W=+1, S=-1
    const steerInput = this.occupiedBy ? -input.moveX : 0; // A=+1 (left), D=-1 (right)
    const handbrake = this.occupiedBy && Boolean(input.handbrake);

    if (throttle > 0.05) {
      this.speed = Math.min(this.maxSpeed, this.speed + this.accel * throttle * dt);
    } else if (throttle < -0.05) {
      if (this.speed > 0.5) {
        this.speed = Math.max(0, this.speed - this.brakeDecel * dt);
      } else {
        this.speed = Math.max(this.reverseMax, this.speed + this.accel * 0.72 * throttle * dt);
      }
    } else {
      const drag = handbrake ? 28 : 8.5;
      if (Math.abs(this.speed) <= drag * dt) this.speed = 0;
      else this.speed -= Math.sign(this.speed) * drag * dt;
    }

    if (handbrake) {
      this.speed *= Math.max(0, 1 - 6.5 * dt);
    }

    const targetSteer = steerInput * 0.45;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, 10 * dt);

    if (Math.abs(this.speed) > 0.25) {
      const dirSign = this.speed >= 0 ? 1 : -1;
      const speedFactor = Math.min(1, Math.abs(this.speed) / 6.5);
      this.yaw += steerInput * this.turnRate * speedFactor * dirSign * dt;
    }

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const nx = this.position.x + fx * this.speed * dt;
    const nz = this.position.z + fz * this.speed * dt;

    const bound = ISLAND_CONFIG.size * 0.47;
    const clampedX = Math.max(-bound, Math.min(bound, nx));
    const clampedZ = Math.max(-bound, Math.min(bound, nz));
    const nextY = getTerrainHeight(clampedX, clampedZ);
    const slope = getTerrainSlope(clampedX, clampedZ);

    const blocked =
      nextY < ISLAND_CONFIG.waterLevel - 0.15 ||
      slope > 0.85 ||
      (isBlockedFn && isBlockedFn(clampedX, clampedZ, 1.8));

    if (blocked) {
      this.speed *= -0.25;
    } else {
      this.position.set(clampedX, Math.max(ISLAND_CONFIG.waterLevel - 0.1, nextY), clampedZ);
      this.velocity.set(fx * this.speed, 0, fz * this.speed);
    }

    // Terrain pitch & roll alignment
    const frontY = getTerrainHeight(this.position.x + fx * 1.4, this.position.z + fz * 1.4);
    const backY = getTerrainHeight(this.position.x - fx * 1.4, this.position.z - fz * 1.4);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const rightY = getTerrainHeight(this.position.x + rightX * 1.0, this.position.z + rightZ * 1.0);
    const leftY = getTerrainHeight(this.position.x - rightX * 1.0, this.position.z - rightZ * 1.0);

    const targetPitch = Math.atan2(frontY - backY, 2.8);
    const targetRoll = Math.atan2(leftY - rightY, 2.0);
    this._pitch += (targetPitch - this._pitch) * Math.min(1, 9 * dt);
    this._roll += (targetRoll - this._roll) * Math.min(1, 9 * dt);

    if (this._body) {
      this._body.setNextKinematicTranslation({
        x: this.position.x,
        y: this.position.y + VEHICLE_HALF_H,
        z: this.position.z,
      });
    }

    this._wheelSpin += (this.speed / 0.44) * dt;
    if (this._brakeLights.length > 0) {
      const braking = throttle < -0.1 || handbrake;
      for (const light of this._brakeLights) {
        light.visible = true;
        light.scale.setScalar(braking ? 1.2 : 1.0);
      }
    }
  }

  updateVisuals() {
    if (!this.alive) return;
    this._root.position.copy(this.position);
    this._root.rotation.set(this._pitch, this.yaw, this._roll, 'YXZ');

    for (const p of this._frontWheelPivots) {
      p.rotation.y = this.steerAngle;
    }
    for (const w of this._wheels) {
      w.rotation.x = this._wheelSpin;
    }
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

  dispose() {
    this.occupiedBy = null;
    this._removePhysics();
    this._wheels = [];
    this._frontWheelPivots = [];
    this._brakeLights = [];
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
