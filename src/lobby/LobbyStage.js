import * as THREE from 'three';
import { CharacterSkins } from '../core/ProfileStore.js';

function createLabelSprite(text, isReady = false, isLocal = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = isLocal ? 'rgba(245, 158, 11, 0.9)' : 'rgba(11, 16, 23, 0.85)';
    ctx.fillRect(10, 10, 236, 44);
    ctx.strokeStyle = isReady ? '#22c55e' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 44);
    ctx.fillStyle = isLocal ? '#111827' : '#f3f6fa';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 16), 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.9, 0.48, 1);
  return sprite;
}

function buildLobbySoldier(skinId = 'VANGUARD', hasWeapon = true) {
  const skin = CharacterSkins[skinId] || CharacterSkins.VANGUARD;
  const root = new THREE.Group();

  const matSuit = new THREE.MeshStandardMaterial({
    color: skin.armorColor,
    roughness: 0.72,
    flatShading: true,
  });
  const matArmor = new THREE.MeshStandardMaterial({
    color: 0x1a222d,
    roughness: 0.65,
    flatShading: true,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    roughness: 0.45,
    emissive: skin.accentColor,
    emissiveIntensity: 0.22,
    flatShading: true,
  });
  const matHelmet = new THREE.MeshStandardMaterial({
    color: skin.helmetColor,
    roughness: 0.68,
    flatShading: true,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    color: 0xdcb494,
    roughness: 0.85,
    flatShading: true,
  });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.64, 0.32), matSuit);
  torso.position.y = 1.12;
  torso.castShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.42, 0.36), matArmor);
  vest.position.y = 1.15;
  root.add(vest);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
  head.position.y = 1.63;
  head.castShadow = true;
  root.add(head);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.36), matHelmet);
  helmet.position.y = 1.74;
  root.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.08), matAccent);
  visor.position.set(0, 1.66, -0.15);
  root.add(visor);

  const armGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
  const armL = new THREE.Mesh(armGeo, matSuit);
  armL.position.set(-0.4, 1.12, 0);
  armL.rotation.z = 0.08;
  root.add(armL);

  const armR = new THREE.Mesh(armGeo, matSuit);
  armR.position.set(0.4, 1.12, 0);
  armR.rotation.z = -0.08;
  if (hasWeapon) {
    armR.rotation.x = -0.85;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.62), matArmor);
    gun.position.set(0, -0.24, -0.24);
    armR.add(gun);
  }
  root.add(armR);

  const legGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
  const legL = new THREE.Mesh(legGeo, matArmor);
  legL.position.set(-0.14, 0.44, 0);
  root.add(legL);

  const legR = new THREE.Mesh(legGeo, matArmor);
  legR.position.set(0.14, 0.44, 0);
  root.add(legR);

  return { root, armL, armR, torso, head };
}

/**
 * Full 3D character showcase stage positioned at the Veyron Island coastal helipad
 * for MAIN_MENU, PLAY_MENU, MODE_SELECTION, LOBBY, and MATCHMAKING.
 * Zero physics/combat/AI bots exist here.
 */
export class LobbyStage {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    this._stageCenter = new THREE.Vector3(14, 7.6, 12);
    this._beaconRing = null;
    this._beaconLight = null;
    this._slotAvatars = [];
    this._userPreviewYaw = 0.28;
    this._elapsed = 0;
  }

  build() {
    this.dispose();
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    const cx = this._stageCenter.x;
    const cy = this._stageCenter.y;
    const cz = this._stageCenter.z;

    // Helipad staging deck
    const padMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, flatShading: true });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, flatShading: true });

    const platform = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.8, 0.5, 16), padMat);
    platform.position.set(cx, cy, cz);
    platform.receiveShadow = true;
    this._root.add(platform);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.08, 8, 36), trimMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(cx, cy + 0.27, cz);
    this._root.add(ring);
    this._beaconRing = ring;

    // Tactical backdrop crates + radar pylon
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.1), crateMat);
    crate1.position.set(cx - 4.6, cy + 0.8, cz - 3.6);
    crate1.rotation.y = 0.4;
    crate1.castShadow = true;
    this._root.add(crate1);

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 0.4), padMat);
    pylon.position.set(cx + 4.9, cy + 2.45, cz - 3.4);
    pylon.castShadow = true;
    this._root.add(pylon);

    const beaconTop = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), trimMat);
    beaconTop.position.set(cx + 4.9, cy + 4.75, cz - 3.4);
    this._root.add(beaconTop);

    const stageLight = new THREE.PointLight(0xffb84d, 4.5, 18, 1.6);
    stageLight.position.set(cx + 1.5, cy + 4.2, cz + 3.2);
    this._root.add(stageLight);
    this._beaconLight = stageLight;

    this.sceneManager.addWorldObject(this._root);
  }

  /**
   * Renders up to 8 real connected slots cleanly on stage.
   * Empty slots show subtle empty floor markers (never fake players).
   */
  setRoster(slots = [], localPlayerId = null) {
    for (const item of this._slotAvatars) {
      if (item.group.parent) item.group.parent.remove(item.group);
    }
    this._slotAvatars = [];

    const cx = this._stageCenter.x;
    const cy = this._stageCenter.y + 0.25;
    const cz = this._stageCenter.z;

    const slotOffsets = [
      [0, 0.4, 1.0],
      [-2.1, -0.8, 0.92],
      [2.1, -0.8, 0.92],
      [-3.9, -1.9, 0.88],
      [3.9, -1.9, 0.88],
      [-1.3, -2.5, 0.86],
      [1.3, -2.5, 0.86],
      [0, -3.2, 0.84],
    ];

    for (let i = 0; i < Math.min(8, slots.length); i += 1) {
      const slot = slots[i];
      if (!slot) continue;

      const [ox, oz, scale] = slotOffsets[i] || [0, 0, 1];
      const holder = new THREE.Group();
      holder.position.set(cx + ox, cy, cz + oz);
      holder.scale.setScalar(scale);

      const soldier = buildLobbySoldier(slot.skinId || 'VANGUARD', true);
      holder.add(soldier.root);

      const isLocal = slot.playerId === localPlayerId;
      const badgeText = `${slot.username || 'PLAYER'}${slot.ready ? ' [RDY]' : ''}`;
      const label = createLabelSprite(badgeText, Boolean(slot.ready), isLocal);
      label.position.set(0, 2.25, 0);
      holder.add(label);

      // Pedestal status ring
      const padColor = slot.ready ? 0x22c55e : isLocal ? 0xf59e0b : 0x38bdf8;
      const padRing = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.56, 20),
        new THREE.MeshBasicMaterial({ color: padColor, side: THREE.DoubleSide })
      );
      padRing.rotation.x = -Math.PI * 0.5;
      padRing.position.y = 0.03;
      holder.add(padRing);

      this._root.add(holder);
      this._slotAvatars.push({
        group: holder,
        soldier,
        isHero: i === 0 || isLocal,
        phaseOffset: i * 0.7,
      });
    }
  }

  rotateHero(deltaYaw) {
    this._userPreviewYaw += deltaYaw;
  }

  update(dt, camera) {
    this._elapsed += dt;

    if (this._beaconRing) {
      this._beaconRing.rotation.z = this._elapsed * 0.25;
    }
    if (this._beaconLight) {
      this._beaconLight.intensity = 4.0 + Math.sin(this._elapsed * 2.5) * 0.6;
    }

    for (const av of this._slotAvatars) {
      const breath = Math.sin(this._elapsed * 2.2 + av.phaseOffset) * 0.025;
      av.soldier.torso.position.y = 1.12 + breath;
      av.soldier.head.position.y = 1.63 + breath * 1.1;
      if (av.isHero) {
        av.group.rotation.y = this._userPreviewYaw + Math.sin(this._elapsed * 0.6) * 0.12;
      } else {
        av.group.rotation.y = Math.sin(this._elapsed * 0.5 + av.phaseOffset) * 0.15;
      }
    }

    if (camera) {
      const cx = this._stageCenter.x;
      const cy = this._stageCenter.y;
      const cz = this._stageCenter.z;
      const camBobX = Math.sin(this._elapsed * 0.35) * 0.45;
      const camBobY = Math.cos(this._elapsed * 0.45) * 0.14;
      camera.position.set(cx + camBobX, cy + 2.35 + camBobY, cz + 6.4);
      camera.lookAt(cx, cy + 1.45, cz - 0.6);
    }
  }

  dispose() {
    this._slotAvatars = [];
    this._beaconRing = null;
    this._beaconLight = null;
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
