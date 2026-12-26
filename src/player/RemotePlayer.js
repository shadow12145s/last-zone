import * as THREE from 'three';
import { CharacterSkins } from '../core/ProfileStore.js';

function createNameTag(name, isTeammate) {
  if (typeof document === 'undefined') {
    return new THREE.Object3D();
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 56);
    ctx.fillStyle = isTeammate ? 'rgba(34, 197, 94, 0.85)' : 'rgba(11, 16, 23, 0.8)';
    ctx.fillRect(14, 10, 228, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(name || 'PLAYER').slice(0, 14), 128, 28);
  }
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sprite.scale.set(1.8, 0.4, 1);
  return sprite;
}

/**
 * Interpolated 3D remote combatant synced over Socket.IO.
 */
export class RemotePlayer {
  constructor(meta, sceneManager, isTeammate = false) {
    this.playerId = meta.playerId;
    this.username = meta.username || 'PLAYER';
    this.teamId = meta.teamId ?? 0;
    this.skinId = meta.skinId || 'VANGUARD';
    this.isTeammate = isTeammate;
    this.alive = true;
    this.connected = true;

    this.sceneManager = sceneManager;
    this.position = new THREE.Vector3(meta.x || 0, meta.y || 10, meta.z || 0);
    this._targetPos = this.position.clone();
    this._targetYaw = meta.yaw || 0;
    this._currentYaw = this._targetYaw;
    this._isSprinting = false;
    this._isCrouching = false;
    this._isGrounded = true;
    this._isDeploying = false;
    this._animPhase = 0;

    this._root = new THREE.Group();
    this._root.name = `RemotePlayer_${this.username}`;
    this._parts = {};
    this._chute = null;
    this._buildMesh();
    this.sceneManager.addWorldObject(this._root);
  }

  _buildMesh() {
    const skin = CharacterSkins[this.skinId] || CharacterSkins.VANGUARD;
    const matSuit = new THREE.MeshStandardMaterial({ color: skin.armorColor, roughness: 0.78, flatShading: true });
    const matArmor = new THREE.MeshStandardMaterial({ color: 0x1d2530, roughness: 0.7, flatShading: true });
    const matAccent = new THREE.MeshStandardMaterial({ color: skin.accentColor, roughness: 0.5, flatShading: true });
    const matSkin = new THREE.MeshStandardMaterial({ color: 0xdcb494, roughness: 0.85, flatShading: true });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.64, 0.32), matSuit);
    torso.position.y = 1.12;
    torso.castShadow = true;
    this._root.add(torso);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
    head.position.y = 1.63;
    this._root.add(head);

    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.36), matAccent);
    helmet.position.y = 1.76;
    this._root.add(helmet);

    const armGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
    const armL = new THREE.Mesh(armGeo, matSuit);
    armL.position.set(-0.4, 1.12, 0);
    const armR = new THREE.Mesh(armGeo, matSuit);
    armR.position.set(0.4, 1.12, 0);
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.58), matArmor);
    gun.position.set(0, -0.22, -0.25);
    armR.add(gun);
    this._root.add(armL, armR);

    const legGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
    const legL = new THREE.Mesh(legGeo, matArmor);
    legL.position.set(-0.14, 0.44, 0);
    const legR = new THREE.Mesh(legGeo, matArmor);
    legR.position.set(0.14, 0.44, 0);
    this._root.add(legL, legR);

    const tag = createNameTag(this.username, this.isTeammate);
    tag.position.set(0, 2.25, 0);
    this._root.add(tag);

    const chute = new THREE.Mesh(
      new THREE.SphereGeometry(2.0, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: skin.accentColor, side: THREE.DoubleSide, roughness: 0.7 })
    );
    chute.position.y = 3.2;
    chute.visible = false;
    this._root.add(chute);

    this._chute = chute;
    this._parts = { armL, armR, legL, legR };
    this._root.position.copy(this.position);
  }

  applyNetworkState(state) {
    if (Number.isFinite(state.x) && Number.isFinite(state.y) && Number.isFinite(state.z)) {
      this._targetPos.set(state.x, state.y, state.z);
    }
    if (Number.isFinite(state.yaw)) {
      this._targetYaw = state.yaw;
    }
    this._isSprinting = Boolean(state.isSprinting);
    this._isCrouching = Boolean(state.isCrouching);
    this._isGrounded = state.isGrounded !== false;
    this._isDeploying = Boolean(state.isDeploying);
    this.alive = state.alive !== false;
    // Anti-jitter snap guard on large teleports (> 18m)
    if (this.position.distanceToSquared(this._targetPos) > 324) {
      this.position.copy(this._targetPos);
    }
    this._root.visible = this.alive;
    if (this._chute) {
      this._chute.visible = this._isDeploying;
    }
  }

  getMuzzleWorldPos(outVec) {
    return outVec.set(this.position.x, this.position.y + 1.38, this.position.z);
  }

  update(dt) {
    if (!this.alive) return;

    const prevX = this.position.x;
    const prevZ = this.position.z;
    const lerpFactor = Math.min(1, 14 * dt);
    this.position.lerp(this._targetPos, lerpFactor);
    this._root.position.copy(this.position);

    let diff = this._targetYaw - this._currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this._currentYaw += diff * lerpFactor;
    this._root.rotation.y = this._currentYaw;

    const distMoved = Math.hypot(this.position.x - prevX, this.position.z - prevZ) / Math.max(0.001, dt);
    const crouchY = this._isCrouching ? -0.28 : 0;
    this._root.position.y = this.position.y + crouchY;

    if (this._isDeploying) {
      this._parts.armL.rotation.x = -2.2;
      this._parts.armR.rotation.x = -2.2;
    } else if (!this._isGrounded) {
      this._parts.legL.rotation.x = 0.35;
      this._parts.legR.rotation.x = -0.2;
      this._parts.armL.rotation.x = -0.5;
      this._parts.armR.rotation.x = -1.2;
    } else if (distMoved > 0.6) {
      this._animPhase += dt * (this._isCrouching ? 7.2 : this._isSprinting ? 13.5 : 9.4);
      const swing = Math.sin(this._animPhase) * (this._isCrouching ? 0.32 : this._isSprinting ? 0.72 : 0.48);
      this._parts.legL.rotation.x = swing;
      this._parts.legR.rotation.x = -swing;
      this._parts.armL.rotation.x = -swing * 0.72;
      this._parts.armR.rotation.x = -1.28;
    } else {
      this._parts.legL.rotation.x *= 0.84;
      this._parts.legR.rotation.x *= 0.84;
      this._parts.armL.rotation.x *= 0.84;
      this._parts.armR.rotation.x = -1.15;
    }
  }

  dispose() {
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
    this._parts = {};
    this._chute = null;
  }
}
