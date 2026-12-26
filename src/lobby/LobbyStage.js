import * as THREE from 'three';
import { CharacterSkins } from '../core/ProfileStore.js';
import { buildWeaponMesh } from '../weapons/WeaponBuilder.js';
import { getConcreteTexture, getHazardStripeTexture } from '../engine/ProceduralTextures.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';

function createLabelSprite(text, isReady = false, isLocal = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = isLocal ? 'rgba(15, 23, 42, 0.86)' : 'rgba(11, 16, 23, 0.82)';
    ctx.fillRect(10, 14, 236, 36);
    ctx.strokeStyle = isReady ? '#facc15' : '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(10, 14, 236, 36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = `${text.slice(0, 13)}${isReady ? ' ✓' : ''}`;
    ctx.fillText(label, 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.5, 0.38, 1);
  return sprite;
}

function createTerminalScreenMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 64px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('>_<', 128, 82);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return new THREE.MeshBasicMaterial({ map: tex });
}

function buildLobbySoldier(skinId = 'VANGUARD', hasWeapon = true, weaponId = 'AR') {
  const skin = CharacterSkins[skinId] || CharacterSkins.VANGUARD;
  const root = new THREE.Group();

  const mats = getMaterialLibrary();
  const matSuit = new THREE.MeshStandardMaterial({
    color: skin.armorColor,
    map: mats.armorFabricTex || null,
    normalMap: mats.armorFabricNormal || null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: mats.armorFabricRoughness || null,
    roughness: mats.armorFabricRoughness ? 1.0 : 0.65,
    metalness: 0.14,
    envMapIntensity: 0.95,
  });
  const matArmor = mats.armorVest;
  const matAccent = new THREE.MeshStandardMaterial({
    color: skin.accentColor,
    roughness: 0.28,
    metalness: 0.3,
    emissive: skin.accentColor,
    emissiveIntensity: 0.45,
    envMapIntensity: 1.15,
  });
  const matHelmet = new THREE.MeshStandardMaterial({
    color: skin.helmetColor,
    normalMap: mats.armorFabricNormal || null,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughness: 0.42,
    metalness: 0.48,
    envMapIntensity: 1.2,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    color: 0xdcb494,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.65,
  });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.64, 0.32), matSuit);
  torso.position.y = 1.12;
  torso.castShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.37), matArmor);
  vest.position.y = 1.15;
  vest.castShadow = true;
  root.add(vest);

  // Tactical shoulder pauldrons & backpack
  const padGeo = new THREE.BoxGeometry(0.2, 0.16, 0.24);
  const padL = new THREE.Mesh(padGeo, matArmor);
  padL.position.set(-0.37, 1.34, 0);
  const padR = padL.clone();
  padR.position.x = 0.37;
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.2), matArmor);
  pack.position.set(0, 1.16, -0.24);
  root.add(padL, padR, pack);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), matSkin);
  head.position.y = 1.63;
  head.castShadow = true;
  root.add(head);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.36), matHelmet);
  helmet.position.y = 0.11;
  head.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.08), matAccent);
  visor.position.set(0, 0.03, 0.16);
  head.add(visor);

  const armGeo = new THREE.BoxGeometry(0.16, 0.56, 0.16);
  const armL = new THREE.Mesh(armGeo, matSuit);
  armL.position.set(-0.4, 1.12, 0);
  armL.rotation.z = 0.08;
  root.add(armL);

  const armR = new THREE.Mesh(armGeo, matSuit);
  armR.position.set(0.4, 1.12, 0);
  armR.rotation.z = -0.08;
  let weaponMesh = null;
  if (hasWeapon) {
    armR.rotation.x = -0.82;
    armR.rotation.y = -0.32;
    weaponMesh = buildWeaponMesh(weaponId);
    weaponMesh.scale.setScalar(1.05);
    weaponMesh.rotation.y = Math.PI;
    weaponMesh.position.set(-0.08, -0.22, 0.26);
    armR.add(weaponMesh);
  }
  root.add(armR);

  const legGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
  const legL = new THREE.Mesh(legGeo, matArmor);
  legL.position.set(-0.15, 0.44, 0.03);
  root.add(legL);

  const legR = new THREE.Mesh(legGeo, matArmor);
  legR.position.set(0.15, 0.44, -0.03);
  root.add(legR);

  return { root, armL, armR, torso, head, weaponMesh, vest };
}

function buildLobbyMotorcycle() {
  const bike = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.45, metalness: 0.55, flatShading: true });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f1217, roughness: 0.9, flatShading: true });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.8 });

  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12);
  const frontW = new THREE.Mesh(wheelGeo, tireMat);
  frontW.rotation.z = Math.PI * 0.5;
  frontW.position.set(0, 0.42, 0.92);

  const rearW = new THREE.Mesh(wheelGeo, tireMat);
  rearW.rotation.z = Math.PI * 0.5;
  rearW.position.set(0, 0.42, -0.82);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 1.55), metalMat);
  frame.position.set(0, 0.66, 0.02);

  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.65), metalMat);
  tank.position.set(0, 0.92, 0.32);

  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8), chromeMat);
  fork.position.set(0, 0.85, 0.78);
  fork.rotation.x = -0.35;

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.06, 0.06), chromeMat);
  handle.position.set(0, 1.24, 0.58);

  bike.add(frontW, rearW, frame, tank, fork, handle);
  return bike;
}

function buildReconDrone(accentMat, hullMat) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.26, 1.25), hullMat);
  g.add(body);
  const bladeGeo = new THREE.BoxGeometry(1.15, 0.03, 0.1);
  const r1 = new THREE.Mesh(bladeGeo, accentMat);
  r1.position.set(-0.85, 0.14, 0);
  const r2 = new THREE.Mesh(bladeGeo, accentMat);
  r2.position.set(0.85, 0.14, 0);
  const strobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e })
  );
  strobe.position.set(0, -0.18, 0.4);
  g.add(r1, r2, strobe);
  g.userData.rotors = [r1, r2];
  g.userData.strobe = strobe;
  return g;
}

/**
 * Full 3D character showcase & scenic island overlook lobby for Veyron Island.
 * Supports hero framing (MAIN_MENU) and wide squad-lineup framing (LOBBY)
 * with left-side motorcycle, right-side holographic crate terminal, and valley vista.
 */
export class LobbyStage {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    this._stageCenter = new THREE.Vector3(14, 7.6, 12);
    this._beaconRing = null;
    this._outerRing = null;
    this._embers = null;
    this._beaconLight = null;
    this._drones = [];
    this._slotAvatars = [];
    this._userPreviewYaw = -0.06;
    this._elapsed = 0;
    this.wideSquadView = false;
    this.matchmakingView = false;
  }

  setWideSquadView(wide) {
    this.wideSquadView = Boolean(wide);
  }

  setMatchmakingView(active) {
    this.matchmakingView = Boolean(active);
  }

  build() {
    this.dispose();
    this._root = new THREE.Group();
    this._root.name = 'LobbyStage3D';
    const cx = this._stageCenter.x;
    const cy = this._stageCenter.y;
    const cz = this._stageCenter.z;

    const concreteTex = getConcreteTexture();
    const hazardTex = getHazardStripeTexture();
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      map: concreteTex || null,
      roughness: 0.72,
      metalness: 0.18,
      flatShading: true,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hazardTex || null,
      roughness: 0.62,
      metalness: 0.22,
    });
    const cyanGlowMat = new THREE.MeshStandardMaterial({
      color: 0x2ee6a6,
      emissive: 0x10b981,
      emissiveIntensity: 0.65,
      roughness: 0.28,
    });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x4b5842, roughness: 0.84, flatShading: true });
    const techCaseMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.45, flatShading: true });
    const structureMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8, flatShading: true });

    // Broad scenic concrete overlook terrace facing open valley & bay
    const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 0.5, 9), padMat);
    deck.position.set(cx, cy, cz);
    deck.receiveShadow = true;
    this._root.add(deck);

    // Front hazard curb trim
    const curb = new THREE.Mesh(new THREE.BoxGeometry(16.05, 0.14, 0.34), hazardMat);
    curb.position.set(cx, cy + 0.22, cz + 4.4);
    this._root.add(curb);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.055, 8, 48), cyanGlowMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(cx, cy + 0.27, cz + 0.4);
    this._root.add(ring);
    this._beaconRing = ring;

    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.75, 0.032, 6, 24, Math.PI * 1.45),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
    );
    outerRing.rotation.x = Math.PI * 0.5;
    outerRing.position.set(cx, cy + 0.28, cz + 0.4);
    this._root.add(outerRing);
    this._outerRing = outerRing;

    // Floating sunset atmospheric dust / ember motes around overlook
    const emberCount = 56;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i += 1) {
      emberPos[i * 3] = cx + (((i * 37) % 100) / 100 - 0.5) * 14;
      emberPos[i * 3 + 1] = cy + 0.5 + (((i * 73) % 100) / 100) * 5.2;
      emberPos[i * 3 + 2] = cz + (((i * 53) % 100) / 100 - 0.5) * 8;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xffd28a,
      size: 0.09,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const embers = new THREE.Points(emberGeo, emberMat);
    this._root.add(embers);
    this._embers = embers;

    // Left Overlook Prop: Cruiser Motorcycle + Overlook Tree
    const bike = buildLobbyMotorcycle();
    bike.position.set(cx - 3.7, cy + 0.25, cz - 0.5);
    bike.rotation.y = 1.05;
    this._root.add(bike);

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.35, 3.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.95, flatShading: true })
    );
    trunk.position.set(cx - 6.2, cy + 1.8, cz - 1.2);
    const foliage = new THREE.Mesh(
      new THREE.DodecahedronGeometry(2.3, 0),
      new THREE.MeshStandardMaterial({ color: 0x3b7a38, roughness: 0.88, flatShading: true })
    );
    foliage.position.set(cx - 5.4, cy + 4.1, cz - 1.0);
    this._root.add(trunk, foliage);

    // Right Overlook Prop: Military Tech Chests + Cyan >_< Monitor + Ammo Crates
    const techChest = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 1.05), techCaseMat);
    techChest.position.set(cx + 3.8, cy + 0.78, cz - 0.4);
    techChest.rotation.y = -0.32;
    techChest.castShadow = true;
    this._root.add(techChest);

    const monitorBody = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.14), padMat);
    monitorBody.position.set(cx + 3.9, cy + 1.66, cz - 0.35);
    monitorBody.rotation.y = -0.32;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.56), createTerminalScreenMaterial());
    screen.position.z = 0.08;
    monitorBody.add(screen);
    this._root.add(monitorBody);

    const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.5, 0.55), crateMat);
    ammoBox.position.set(cx + 2.55, cy + 0.5, cz - 0.45);
    ammoBox.rotation.y = 0.25;
    this._root.add(ammoBox);

    // Distant Valley Cooling Towers / Industrial Landmark on horizon
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9, flatShading: true });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.1, 9.5, 12), towerMat);
    tower.position.set(cx + 12.5, cy + 1.5, cz - 28);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 11.5, 10), structureMat);
    chimney.position.set(cx + 9.2, cy + 2.4, cz - 26);
    this._root.add(tower, chimney);

    // 2 Hovering Recon Drones
    const droneMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.6 });
    const drone1 = buildReconDrone(droneMat, padMat);
    drone1.position.set(cx - 3.8, cy + 5.2, cz - 6.5);
    const drone2 = buildReconDrone(droneMat, padMat);
    drone2.position.set(cx + 4.4, cy + 5.8, cz - 8.2);
    drone2.scale.setScalar(0.72);
    this._root.add(drone1, drone2);
    this._drones = [
      { mesh: drone1, baseX: cx - 3.8, baseY: cy + 5.2, baseZ: cz - 6.5, speed: 0.7, amp: 0.8 },
      { mesh: drone2, baseX: cx + 4.4, baseY: cy + 5.8, baseZ: cz - 8.2, speed: 0.5, amp: 1.0 },
    ];

    // Warm key + cyan fill lights
    const warmKey = new THREE.PointLight(0xffb273, 5.5, 22, 1.4);
    warmKey.position.set(cx - 2.6, cy + 3.8, cz + 4.5);
    const cyanRim = new THREE.PointLight(0x38bdf8, 4.6, 20, 1.4);
    cyanRim.position.set(cx + 3.8, cy + 3.2, cz + 1.2);
    this._root.add(warmKey, cyanRim);
    this._beaconLight = warmKey;

    this.sceneManager.addWorldObject(this._root);
  }

  /**
   * Renders up to 8 real connected participants in clean side-by-side lineup.
   * Empty slots never spawn fake characters.
   */
  setRoster(slots = [], localPlayerId = null) {
    for (const item of this._slotAvatars) {
      if (item.group.parent) item.group.parent.remove(item.group);
    }
    this._slotAvatars = [];

    const cx = this._stageCenter.x;
    const cy = this._stageCenter.y + 0.25;
    const cz = this._stageCenter.z;

    const lineupOffsets = [
      [0, 0.85, 1.04],
      [-1.45, 0.45, 0.98],
      [1.45, 0.45, 0.98],
      [-2.75, 0.1, 0.94],
      [2.75, 0.1, 0.94],
      [-1.9, -1.25, 0.88],
      [0, -1.4, 0.88],
      [1.9, -1.25, 0.88],
    ];

    const showcaseWeapons = ['AR', 'LMG', 'BURST', 'SNIPER', 'SHOTGUN', 'SMG', 'PISTOL', 'AR'];
    const activePlayers = slots.filter(Boolean);
    for (let i = 0; i < Math.min(8, activePlayers.length); i += 1) {
      const slot = activePlayers[i];
      const [ox, oz, scale] = lineupOffsets[i] || [0, 0, 1];
      const holder = new THREE.Group();
      holder.position.set(cx + ox, cy, cz + oz);
      holder.scale.setScalar(scale);

      const weaponId = slot.weaponId || showcaseWeapons[i % showcaseWeapons.length];
      const soldier = buildLobbySoldier(slot.skinId || 'VANGUARD', true, weaponId);
      holder.add(soldier.root);

      const isLocal = slot.playerId === localPlayerId;
      const label = createLabelSprite(slot.username || 'PLAYER', Boolean(slot.ready), isLocal);
      label.position.set(0, 2.2, 0);
      holder.add(label);

      const padColor = slot.ready ? 0xfacc15 : isLocal ? 0x2ee6a6 : 0x38bdf8;
      const padRing = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.52, 20),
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
    const t = this._elapsed;

    if (this._beaconRing) {
      this._beaconRing.rotation.z = t * 0.22;
      this._beaconRing.material.emissiveIntensity = 0.55 + Math.sin(t * 2.6) * 0.22;
    }
    if (this._outerRing) {
      this._outerRing.rotation.z = -t * 0.34;
    }
    if (this._beaconLight) {
      this._beaconLight.intensity = 5.4 + Math.sin(t * 2.2) * 0.5;
    }
    if (this._embers) {
      this._embers.position.y = Math.sin(t * 0.65) * 0.35;
      this._embers.rotation.y = Math.sin(t * 0.14) * 0.04;
    }

    for (let i = 0; i < this._drones.length; i += 1) {
      const d = this._drones[i];
      d.mesh.position.set(
        d.baseX + Math.sin(t * d.speed + i) * d.amp,
        d.baseY + Math.cos(t * 1.6 + i) * 0.22,
        d.baseZ + Math.sin(t * 0.4 + i) * 0.35
      );
      d.mesh.rotation.z = -Math.cos(t * d.speed + i) * 0.08;
      if (d.mesh.userData.rotors) {
        d.mesh.userData.rotors[0].rotation.y = t * 24;
        d.mesh.userData.rotors[1].rotation.y = -t * 24;
      }
      if (d.mesh.userData.strobe) {
        d.mesh.userData.strobe.visible = Math.floor(t * 2.2 + i) % 2 === 0;
      }
    }

    for (const av of this._slotAvatars) {
      const p = av.phaseOffset;
      const breath = Math.sin(t * 2.3 + p) * 0.022;
      av.soldier.torso.position.y = 1.12 + breath;
      av.soldier.vest.position.y = 1.15 + breath;
      av.soldier.head.position.y = 1.63 + breath * 1.15;
      av.soldier.head.rotation.y = Math.sin(t * 0.85 + p) * 0.16;
      av.soldier.armL.rotation.x = Math.sin(t * 1.2 + p) * 0.06;
      av.soldier.armR.rotation.x = -0.82 + Math.sin(t * 1.55 + p) * 0.065;
      av.soldier.armR.rotation.y = -0.32 + Math.cos(t * 0.9 + p) * 0.05;
      if (av.isHero) {
        av.group.rotation.y = this._userPreviewYaw + Math.sin(t * 0.5) * 0.07;
      } else {
        av.group.rotation.y = Math.sin(t * 0.4 + p) * 0.09;
      }
    }

    if (camera) {
      const cx = this._stageCenter.x;
      const cy = this._stageCenter.y;
      const cz = this._stageCenter.z;
      if (this.matchmakingView) {
        camera.position.set(cx + 1.35 + Math.sin(t * 0.4) * 0.12, cy + 1.72, cz + 4.25);
        camera.lookAt(cx + 1.35, cy + 1.26, cz - 0.8);
      } else {
        const camZ = this.wideSquadView ? cz + 6.4 : cz + 4.95;
        const camY = this.wideSquadView ? cy + 2.05 : cy + 1.85 + Math.sin(t * 0.5) * 0.06;
        const camBobX = Math.sin(t * 0.34) * 0.28;
        camera.position.set(cx + camBobX, camY, camZ);
        camera.lookAt(cx, cy + 1.15, cz - 1.2);
      }
    }
  }

  dispose() {
    this._slotAvatars = [];
    this._drones = [];
    this._beaconRing = null;
    this._outerRing = null;
    this._embers = null;
    this._beaconLight = null;
    if (this._root && this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
