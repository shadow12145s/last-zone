import * as THREE from 'three';
import { buildWeaponMesh } from '../weapons/WeaponBuilder.js';

export const CameraMode = Object.freeze({
  FPS: 'FPS',
  TPS: 'TPS',
});

/**
 * Manages FPS and TPS camera perspectives, ADS FOV zoom, recoil recovery,
 * sensitivity scaling, and Rapier raycast third-person collision avoidance.
 */
export class CameraManager {
  constructor(quality) {
    this.baseFov = 70;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, 16 / 9, 0.1, quality.farClip);
    this.camera.rotation.order = 'YXZ';

    this.mode = CameraMode.TPS;
    this.yaw = 0;
    this.pitch = -0.14;

    this.mouseSensitivity = quality.settings?.mouseSensitivity ?? 0.0022;
    this.mobileSensitivity = quality.settings?.mobileSensitivity ?? 0.0042;

    this.tpsDesiredDistance = quality.settings?.tpsDistance ?? 3.35;
    this.tpsShoulderOffset = 0.50;
    this.tpsPivotHeight = 1.48;
    this.fpsEyeHeight = 1.62;
    this._currentTpsDistance = this.tpsDesiredDistance;
    this._currentFov = this.baseFov;
    this._recoilPitchOffset = 0;

    // First-person viewmodel root (only shown in FPS active ground combat)
    this._fpsRoot = new THREE.Group();
    this._fpsRoot.visible = false;
    this._fpsWeaponId = null;
    this._fpsRecoilZ = 0;
    this._fpsBobPhase = 0;
    this.camera.add(this._fpsRoot);

    // Pre-allocated scratch vectors
    this._pivot = new THREE.Vector3();
    this._lookDir = new THREE.Vector3();
    this._rightDir = new THREE.Vector3();
    this._desiredCamPos = new THREE.Vector3();
    this._rayDir = new THREE.Vector3();
  }

  setAspect(aspect) {
    if (aspect > 0 && Number.isFinite(aspect)) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  setMode(mode) {
    if (mode === CameraMode.FPS || mode === CameraMode.TPS) {
      this.mode = mode;
    }
  }

  toggleMode() {
    this.mode = this.mode === CameraMode.TPS ? CameraMode.FPS : CameraMode.TPS;
    return this.mode;
  }

  setTpsDistance(distance) {
    this.tpsDesiredDistance = Math.max(2.6, Math.min(6.8, Number(distance) || 4.2));
  }

  adjustTpsDistance(deltaY) {
    if (this.mode !== CameraMode.TPS) return;
    const step = deltaY > 0 ? 0.35 : -0.35;
    this.setTpsDistance(this.tpsDesiredDistance + step);
  }

  applyLookDelta(deltaX, deltaY, isTouch = false) {
    const sens = isTouch ? this.mobileSensitivity : this.mouseSensitivity;
    this.yaw -= deltaX * sens;
    this.pitch -= deltaY * sens;

    const maxPitch = 1.38;
    if (this.pitch > maxPitch) this.pitch = maxPitch;
    if (this.pitch < -maxPitch) this.pitch = -maxPitch;
  }

  applyRecoil(kickAmount) {
    this._recoilPitchOffset = Math.min(0.14, this._recoilPitchOffset + kickAmount);
    this._fpsRecoilZ = Math.min(0.12, this._fpsRecoilZ + 0.065);
  }

  attachToScene(scene) {
    if (scene && this.camera.parent !== scene) {
      scene.add(this.camera);
    }
  }

  _syncFpsWeapon(weaponId) {
    if (this._fpsWeaponId === weaponId) return;
    this._fpsWeaponId = weaponId;
    this._fpsRoot.clear();
    if (!weaponId) return;
    const mesh = buildWeaponMesh(weaponId);
    mesh.scale.setScalar(0.82);
    this._fpsRoot.add(mesh);
  }

  getAimDirection(outVec) {
    const effectivePitch = Math.min(1.42, this.pitch + this._recoilPitchOffset);
    const cosPitch = Math.cos(effectivePitch);
    return outVec.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(effectivePitch),
      -Math.cos(this.yaw) * cosPitch
    );
  }

  update(dt, playerFeetPosition, physicsManager, playerCollider, options = {}) {
    const targetFov = options.targetFov ?? this.baseFov;
    if (Math.abs(targetFov - this._currentFov) > 0.05) {
      this._currentFov += (targetFov - this._currentFov) * Math.min(1, 14 * dt);
      this.camera.fov = this._currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (this._recoilPitchOffset > 0) {
      this._recoilPitchOffset = Math.max(0, this._recoilPitchOffset - dt * 0.22);
    }
    if (this._fpsRecoilZ > 0) {
      this._fpsRecoilZ = Math.max(0, this._fpsRecoilZ - dt * 0.45);
    }

    const effectivePitch = Math.max(-1.4, Math.min(1.4, this.pitch + this._recoilPitchOffset));

    if (this.mode === CameraMode.FPS) {
      this.camera.position.set(
        playerFeetPosition.x,
        playerFeetPosition.y + this.fpsEyeHeight,
        playerFeetPosition.z
      );
      this.camera.rotation.set(effectivePitch, this.yaw, 0, 'YXZ');

      const showVm = Boolean(options.showViewmodel && options.weaponId && !options.isDeploying);
      this._fpsRoot.visible = showVm;
      if (showVm) {
        this._syncFpsWeapon(options.weaponId);
        if (options.isMoving) {
          this._fpsBobPhase += dt * (options.isSprinting ? 12 : 8);
        }
        const bobX = options.isMoving ? Math.cos(this._fpsBobPhase * 0.5) * 0.012 : 0;
        const bobY = options.isMoving ? Math.sin(this._fpsBobPhase) * 0.012 : 0;
        const adsX = options.isAiming ? 0.06 : 0.22;
        const adsY = options.isAiming ? -0.17 : -0.21;
        this._fpsRoot.position.set(adsX + bobX, adsY + bobY, -0.44 + this._fpsRecoilZ);
        this._fpsRoot.rotation.x = this._fpsRecoilZ * 1.4;
      }
      return;
    }

    this._fpsRoot.visible = false;

    const desiredDist = options.isDeploying ? 6.0 : options.isAiming ? 2.1 : this.tpsDesiredDistance;
    const cosPitch = Math.cos(effectivePitch);
    this._lookDir.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(effectivePitch),
      -Math.cos(this.yaw) * cosPitch
    );
    this._rightDir.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._pivot
      .copy(playerFeetPosition)
      .addScaledVector(this._rightDir, options.isDeploying ? 0 : this.tpsShoulderOffset);
    this._pivot.y += this.tpsPivotHeight;

    this._desiredCamPos
      .copy(this._pivot)
      .addScaledVector(this._lookDir, -desiredDist);

    this._rayDir.subVectors(this._desiredCamPos, this._pivot);
    const desiredLen = this._rayDir.length();
    let targetDist = desiredLen;

    if (desiredLen > 0.001 && physicsManager) {
      this._rayDir.divideScalar(desiredLen);
      const hit = physicsManager.castRay(
        this._pivot.x,
        this._pivot.y,
        this._pivot.z,
        this._rayDir.x,
        this._rayDir.y,
        this._rayDir.z,
        desiredLen,
        playerCollider
      );

      if (hit) {
        targetDist = Math.max(0.55, hit.timeOfImpact - 0.25);
      }
    }

    if (targetDist < this._currentTpsDistance) {
      this._currentTpsDistance = targetDist;
    } else {
      const recover = Math.min(1, 10 * dt);
      this._currentTpsDistance += (targetDist - this._currentTpsDistance) * recover;
    }

    this.camera.position
      .copy(this._pivot)
      .addScaledVector(this._rayDir, this._currentTpsDistance);
    this.camera.rotation.set(effectivePitch, this.yaw, 0, 'YXZ');
  }
}
