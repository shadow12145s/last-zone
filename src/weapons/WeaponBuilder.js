import * as THREE from 'three';
import { WeaponDefs } from './WeaponDefs.js';

/**
 * Procedural multi-part low-poly firearm builder for TPS hands, FPS viewmodels,
 * and Lobby showcases (barrel, receiver, handguard, optic, mag, stock).
 */
export function buildWeaponMesh(weaponId = 'AR') {
  const def = WeaponDefs[weaponId] || WeaponDefs.AR;
  const group = new THREE.Group();
  group.name = `WeaponMesh_${def.id}`;

  const matMetal = new THREE.MeshStandardMaterial({
    color: def.bodyColor,
    roughness: 0.42,
    metalness: 0.55,
    flatShading: true,
  });
  const matDark = new THREE.MeshStandardMaterial({
    color: 0x11161f,
    roughness: 0.5,
    metalness: 0.65,
    flatShading: true,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    roughness: 0.45,
    metalness: 0.3,
    flatShading: true,
  });
  const matLens = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.9,
  });

  // Receiver & grip (-Z is forward muzzle direction)
  const receiverLen = def.id === 'SNIPER' ? 0.46 : def.id === 'SHOTGUN' ? 0.38 : def.id === 'SMG' ? 0.28 : 0.36;
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.105, receiverLen), matMetal);
  receiver.castShadow = true;
  group.add(receiver);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.065), matDark);
  grip.position.set(0, -0.095, receiverLen * 0.28);
  grip.rotation.x = 0.28;
  group.add(grip);

  // Handguard + Barrel + Muzzle brake
  const barrelLen = def.id === 'SNIPER' ? 0.62 : def.id === 'SHOTGUN' ? 0.46 : def.id === 'SMG' ? 0.22 : 0.38;
  const handguard = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 0.082, barrelLen * 0.62),
    matMetal
  );
  handguard.position.set(0, 0.008, -receiverLen * 0.5 - barrelLen * 0.3);
  group.add(handguard);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.02, barrelLen, 8),
    matDark
  );
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.018, -receiverLen * 0.5 - barrelLen * 0.5);
  group.add(barrel);

  // Muzzle brake / suppressor
  const muzzle = new THREE.Mesh(
    new THREE.CylinderGeometry(def.id === 'SMG' ? 0.028 : 0.025, 0.024, 0.11, 8),
    matDark
  );
  muzzle.rotation.x = Math.PI * 0.5;
  muzzle.position.set(0, 0.018, -receiverLen * 0.5 - barrelLen - 0.04);
  group.add(muzzle);

  // Shotgun underbarrel tube or SMG foregrip
  if (def.id === 'SHOTGUN') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, barrelLen * 0.8, 8), matMetal);
    tube.rotation.x = Math.PI * 0.5;
    tube.position.set(0, -0.022, -receiverLen * 0.5 - barrelLen * 0.4);
    group.add(tube);
  } else if (def.id === 'SMG') {
    const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.045), matDark);
    foregrip.position.set(0, -0.07, -receiverLen * 0.5 - 0.08);
    group.add(foregrip);
  }

  // Magazine
  if (def.id !== 'SHOTGUN') {
    const magHeight = def.id === 'SMG' ? 0.21 : def.id === 'SNIPER' ? 0.12 : 0.18;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.046, magHeight, 0.072), matDark);
    mag.position.set(0, -0.095 - magHeight * 0.2, -0.03);
    mag.rotation.x = def.id === 'AR' ? -0.22 : -0.08;
    group.add(mag);
  }

  // Stock
  const stockLen = def.id === 'SMG' ? 0.18 : 0.26;
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.085, stockLen), matDark);
  stock.position.set(0, -0.008, receiverLen * 0.5 + stockLen * 0.48);
  group.add(stock);

  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.12, 0.04), matAccent);
  butt.position.set(0, -0.025, receiverLen * 0.5 + stockLen);
  group.add(butt);

  // Optic: Scope for Sniper, Holo sight for AR/SMG
  if (def.id === 'SNIPER') {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.24, 10), matDark);
    scope.rotation.x = Math.PI * 0.5;
    scope.position.set(0, 0.088, -0.02);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.01, 10), matLens);
    lens.rotation.x = Math.PI * 0.5;
    lens.position.set(0, 0.088, 0.1);
    group.add(scope, lens);
  } else if (def.id === 'AR' || def.id === 'SMG') {
    const holo = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.046, 0.068), matDark);
    holo.position.set(0, 0.072, 0.01);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.01), matLens);
    lens.position.set(0, 0.074, 0.04);
    group.add(holo, lens);
  }

  return group;
}
