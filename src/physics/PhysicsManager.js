import RAPIER from '@dimforge/rapier3d-compat';

let rapierInitPromise = null;

/**
 * Manages the Rapier 3D physics world, fixed-timestep simulation,
 * static environment colliders, character controllers, and raycasts.
 */
export class PhysicsManager {
  constructor() {
    this.world = null;
    this.gravity = { x: 0, y: -22, z: 0 };
    this.fixedTimestep = 1 / 60;
    this.maxSubsteps = 4;
    this._accumulator = 0;

    this._characterControllers = new Set();
    this._fixedCallbacks = new Set();
    this._scratchRay = null;
  }

  static async initRapier() {
    if (!rapierInitPromise) {
      rapierInitPromise = RAPIER.init().then(() => RAPIER);
    }
    return rapierInitPromise;
  }

  async initialize() {
    await PhysicsManager.initRapier();
    this.resetWorld();
  }

  resetWorld() {
    this.destroyWorld();
    this.world = new RAPIER.World(this.gravity);
    this._accumulator = 0;
    this._scratchRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  }

  destroyWorld() {
    for (const controller of this._characterControllers) {
      if (this.world) {
        this.world.removeCharacterController(controller);
      }
    }
    this._characterControllers.clear();

    if (this.world) {
      this.world.free();
      this.world = null;
    }
    this._scratchRay = null;
  }

  onFixedStep(callback) {
    this._fixedCallbacks.add(callback);
    return () => this._fixedCallbacks.delete(callback);
  }

  /**
   * Advances one step to populate Rapier's broadphase/query pipeline
   * immediately after static world geometry is created.
   */
  commitWorld() {
    if (this.world) {
      this.world.step();
    }
  }

  step(deltaTime) {
    if (!this.world) return 0;

    const clampedDt = Math.min(Math.max(deltaTime, 0), 0.1);
    this._accumulator += clampedDt;

    let steps = 0;
    while (this._accumulator >= this.fixedTimestep && steps < this.maxSubsteps) {
      for (const cb of this._fixedCallbacks) {
        cb(this.fixedTimestep);
      }
      this.world.step();
      this._accumulator -= this.fixedTimestep;
      steps += 1;
    }

    // Prevent accumulator drift if device drops below 15 FPS
    if (steps === this.maxSubsteps) {
      this._accumulator = 0;
    }

    return steps;
  }

  createHeightfieldCollider(nrows, ncols, heights, scale) {
    const desc = RAPIER.ColliderDesc.heightfield(nrows, ncols, heights, scale);
    desc.setFriction(0.9);
    return this.world.createCollider(desc);
  }

  createStaticCuboid(cx, cy, cz, hx, hy, hz, yaw = 0) {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz);
    if (yaw !== 0) {
      const half = yaw * 0.5;
      desc.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    }
    return this.world.createCollider(desc);
  }

  createStaticCylinder(cx, cy, cz, halfHeight, radius) {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(cx, cy, cz);
    return this.world.createCollider(desc);
  }

  createStaticBall(cx, cy, cz, radius) {
    const desc = RAPIER.ColliderDesc.ball(radius).setTranslation(cx, cy, cz);
    return this.world.createCollider(desc);
  }

  createKinematicPlayer(x, y, z, radius = 0.4, halfHeight = 0.55) {
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z);
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.capsule(halfHeight, radius);
    const collider = this.world.createCollider(colliderDesc, body);

    const controller = this.world.createCharacterController(0.04);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((52 * Math.PI) / 180);
    controller.enableAutostep(0.45, 0.25, true);
    controller.enableSnapToGround(0.35);
    controller.setSlideEnabled(true);

    this._characterControllers.add(controller);

    return { body, collider, controller };
  }

  removeCharacterController(controller) {
    if (controller && this._characterControllers.has(controller)) {
      this._characterControllers.delete(controller);
      if (this.world) {
        this.world.removeCharacterController(controller);
      }
    }
  }

  removeRigidBody(body) {
    if (body && this.world && this.world.bodies.contains(body.handle)) {
      this.world.removeRigidBody(body);
    }
  }

  castRay(ox, oy, oz, dx, dy, dz, maxDistance, excludeCollider = undefined) {
    if (!this.world || !this._scratchRay) return null;

    this._scratchRay.origin.x = ox;
    this._scratchRay.origin.y = oy;
    this._scratchRay.origin.z = oz;
    this._scratchRay.dir.x = dx;
    this._scratchRay.dir.y = dy;
    this._scratchRay.dir.z = dz;

    return this.world.castRay(
      this._scratchRay,
      maxDistance,
      true,
      undefined,
      undefined,
      excludeCollider
    );
  }

  getStats() {
    if (!this.world) {
      return { bodies: 0, colliders: 0, controllers: 0 };
    }
    return {
      bodies: this.world.bodies.len(),
      colliders: this.world.colliders.len(),
      controllers: this._characterControllers.size,
    };
  }
}
