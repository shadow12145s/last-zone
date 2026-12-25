import * as THREE from 'three';
import { CharacterSkins } from '../core/ProfileStore.js';

function createLabelSprite(text, isReady = false, isLocal = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = isLocal ? 'rgba(16, 185, 129, 0.92)' : 'rgba(11, 16, 23, 0.85)';
    ctx.fillRect(10, 10, 236, 44);
    ctx.strokeStyle = isReady ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 44);
    ctx.fillStyle = isLocal ? '#052e16' : '#f3f6fa';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 16), 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.55, 0.39, 1);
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
    roughness: 0.42,
    emissive: skin.accentColor,
    emissiveIntensity: 0.28,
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

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.37), matArmor);
  vest.position.y = 1.15;
  root.add(vest);

  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.1), matHelmet);
  pouch.position.set(0, 0.94, 0.2);
  root.add(pouch);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
  head.position.y = 1.63;
  head.castShadow = true;
  root.add(head);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.36), matHelmet);
  helmet.position.y = 1.74;
  root.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.08), matAccent);
  visor.position.set(0, 1.66, 0.16);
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
    armR.rotation.x = -0.78;
    armR.rotation.y = -0.35;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.72), matArmor);
    gun.position.set(-0.08, -0.22, 0.24);
    armR.add(gun);
  }
  root.add(armR);

  const legGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
  const legL = new THREE.Mesh(legGeo, matArmor);
  legL.position.set(-0.15, 0.44, 0.03);
  legL.rotation.y = 0.08;
  root.add(legL);

  const legR = new THREE.Mesh(legGeo, matArmor);
  legR.position.set(0.15, 0.44, -0.03);
  legR.rotation.y = -0.08;
  root.add(legR);

  return { root, armL, armR, torso, head };
}

function buildReconDrone(accentMat, hullMat) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.26, 1.25), hullMat);
  g.add(body);

  const rotorGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.06, 10);
  const r1 = new THREE.Mesh(rotorGeo, accentMat);
  r1.position.set(-0.85, 0.08, 0);
  const r2 = new THREE.Mesh(rotorGeo, accentMat);
  r2.position.set(0.85, 0.08, 0);
  g.add(r1, r2);
  return g;
}

/**
 * Full 3D character showcase stage positioned at the Veyron Island coastal helipad
 * for MAIN_MENU, PLAY_MENU, MODE_SELECTION, LOBBY, and MATCHMAKING.
 * Features dramatic amber + cyan rim lights, hovering recon drones, and futuristic dome backdrop.
 */
export class LobbyStage {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    this._stageCenter = new THREE.Vector3(14, 7.6, 12);
    this._beaconRing = null;
    this._beaconLight = null;
    this._drones = [];
    this._slotAvatars = [];
    this._userPreviewYaw = -0.14;
    this._elapsed = 0;
  }

  build() {
    this.dispose();
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    const cx = this._stageCenter.x;
    const cy = this._stageCenter.y;
    const cz = this._stageCenter.z;

    const padMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, flatShading: true });
    const cyanGlowMat = new THREE.MeshStandardMaterial({
      color: 0x2ee6a6,
      emissive: 0x10b981,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const blueShieldMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.38,
      flatShading: true,
    });
    const structureMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88, flatShading: true });

    // Concrete helipad staging deck
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 0.5, 18), padMat);
    platform.position.set(cx, cy, cz);
    platform.receiveShadow = true;
    this._root.add(platform);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(8.0, 0.07, 8, 40), cyanGlowMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(cx, cy + 0.27, cz);
    this._root.add(ring);
    this._beaconRing = ring;

    // Futuristic skyline backdrop: outpost block, mech crane tower, and energy dome
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16, 4.2, 2.2), structureMat);
    wall.position.set(cx - 2.5, cy + 2.1, cz - 10.5);
    wall.castShadow = true;
    this._root.add(wall);

    const dome = new THREE.Mesh(new THREE.SphereGeometry(4.8, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), structureMat);
    dome.position.set(cx + 8.5, cy + 1.2, cz - 12.5);
    this._root.add(dome);

    const domeShield = new THREE.Mesh(new THREE.TorusGeometry(4.9, 0.11, 8, 32), blueShieldMat);
    domeShield.position.set(cx + 8.5, cy + 2.4, cz - 12.5);
    domeShield.rotation.y = -0.35;
    this._root.add(domeShield);

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8.5, 0.6), padMat);
    pylon.position.set(cx - 8.2, cy + 4.2, cz - 11.2);
    this._root.add(pylon);

    const pylonArm = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.45, 0.45), padMat);
    pylonArm.position.set(cx - 6.8, cy + 7.6, cz - 11.2);
    this._root.add(pylonArm);

    // 2 Animated recon drones hovering in sky backdrop
    const drone1 = buildReconDrone(blueShieldMat, padMat);
    drone1.position.set(cx - 4.2, cy + 5.6, cz - 6.2);
    const drone2 = buildReconDrone(blueShieldMat, padMat);
    drone2.position.set(cx + 4.8, cy + 6.4, cz - 8.4);
    drone2.scale.setScalar(0.75);
    this._root.add(drone1, drone2);
    this._drones = [
      { mesh: drone1, baseX: cx - 4.2, baseY: cy + 5.6, baseZ: cz - 6.2, speed: 0.7, amp: 0.9 },
      { mesh: drone2, baseX: cx + 4.8, baseY: cy + 6.4, baseZ: cz - 8.4, speed: 0.5, amp: 1.2 },
    ];

    // Sunset warm key light + cool cyan rim light for AAA contrast
    const warmKey = new THREE.PointLight(0xff9b54, 6.2, 22, 1.5);
    warmKey.position.set(cx - 3.2, cy + 3.6, cz + 4.2);
    const cyanRim = new THREE.PointLight(0x38bdf8, 5.4, 20, 1.5);
    cyanRim.position.set(cx + 4.2, cy + 3.2, cz - 2.6);
    this._root.add(warmKey, cyanRim);
    this._beaconLight = warmKey;

    this.sceneManager.addWorldObject(this._root);
  }

  /**
   * Renders up to 8 real connected slots cleanly on stage.
   * Hero slot stands front-center; real teammates flank gracefully behind.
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
      [0, 1.2, 1.06],
      [-2.1, -0.3, 0.94],
      [2.1, -0.3, 0.94],
      [-3.9, -1.6, 0.88],
      [3.9, -1.6, 0.88],
      [-1.4, -2.3, 0.85],
      [1.4, -2.3, 0.85],
      [0, -3.1, 0.82],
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
      label.position.set(0, 2.22, 0);
      holder.add(label);

      const padColor = slot.ready ? 0x10b981 : isLocal ? 0x2ee6a6 : 0x38bdf8;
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
      this._beaconRing.rotation.z = this._elapsed * 0.22;
    }
    if (this._beaconLight) {
      this._beaconLight.intensity = 5.8 + Math.sin(this._elapsed * 2.2) * 0.5;
    }

    for (let i = 0; i < this._drones.length; i += 1) {
      const d = this._drones[i];
      d.mesh.position.set(
        d.baseX + Math.sin(this._elapsed * d.speed + i) * d.amp,
        d.baseY + Math.cos(this._elapsed * 1.6 + i) * 0.22,
        d.baseZ
      );
      d.mesh.rotation.y = Math.sin(this._elapsed * 0.4 + i) * 0.25;
    }

    for (const av of this._slotAvatars) {
      const breath = Math.sin(this._elapsed * 2.2 + av.phaseOffset) * 0.022;
      av.soldier.torso.position.y = 1.12 + breath;
      av.soldier.head.position.y = 1.63 + breath * 1.1;
      if (av.isHero) {
        av.group.rotation.y = this._userPreviewYaw + Math.sin(this._elapsed * 0.55) * 0.08;
      } else {
        av.group.rotation.y = Math.sin(this._elapsed * 0.45 + av.phaseOffset) * 0.12;
      }
    }

    if (camera) {
      const cx = this._stageCenter.x;
      const cy = this._stageCenter.y;
      const cz = this._stageCenter.z;
      const camBobX = Math.sin(this._elapsed * 0.32) * 0.28;
      const camBobY = Math.cos(this._elapsed * 0.42) * 0.08;
      camera.position.set(cx + camBobX, cy + 1.85 + camBobY, cz + 4.95);
      camera.lookAt(cx, cy + 1.25, cz - 0.8);
    }
  }

  dispose() {
    this._slotAvatars = [];
    this._drones = [];
    this._beaconRing = null;
    this._beaconLight = null;
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
