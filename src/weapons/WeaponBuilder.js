import * as THREE from 'three';
import { WeaponDefs } from './WeaponDefs.js';

/**
 * High-detail procedural multi-part 3D firearm builder for TPS hands, FPS viewmodels,
 * Lobby showcase soldiers, and ground loot pickups.
 * Supports: AR, SMG, SHOTGUN, SNIPER, LMG, BURST, PISTOL.
 */
export function buildWeaponMesh(weaponId = 'AR') {
  const def = WeaponDefs[weaponId] || WeaponDefs.AR;
  const group = new THREE.Group();
  group.name = `WeaponMesh_${def.id}`;

  const matMetal = new THREE.MeshStandardMaterial({
    color: def.bodyColor,
    roughness: 0.34,
    metalness: 0.72,
    envMapIntensity: 1.25,
    flatShading: true,
  });
  const matDark = new THREE.MeshStandardMaterial({
    color: 0x121822,
    roughness: 0.42,
    metalness: 0.78,
    envMapIntensity: 1.15,
    flatShading: true,
  });
  const matPolymer = new THREE.MeshStandardMaterial({
    color: 0x1f2630,
    roughness: 0.78,
    metalness: 0.12,
    envMapIntensity: 0.55,
    flatShading: true,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    roughness: 0.35,
    metalness: 0.45,
    emissive: def.accentColor,
    emissiveIntensity: def.id === 'BURST' ? 0.55 : 0.18,
    envMapIntensity: 1.0,
    flatShading: true,
  });
  const matLens = new THREE.MeshStandardMaterial({
    color: def.id === 'BURST' ? 0xfb7185 : 0x38bdf8,
    emissive: def.id === 'BURST' ? 0xe11d48 : 0x0284c7,
    emissiveIntensity: 0.85,
    roughness: 0.1,
    metalness: 0.95,
    envMapIntensity: 1.5,
  });

  // Compact sidearm geometry path
  if (def.id === 'PISTOL') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.28), matMetal);
    slide.position.set(0, 0.04, -0.05);
    slide.castShadow = true;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.045, 0.24), matPolymer);
    frame.position.set(0, -0.01, -0.03);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.15, 0.068), matPolymer);
    grip.position.set(0, -0.08, 0.045);
    grip.rotation.x = 0.24;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.14, 8), matDark);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.035, -0.22);
    const laser = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.022, 0.075), matAccent);
    laser.position.set(0, -0.032, -0.11);
    const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.065), matDark);
    triggerGuard.position.set(0, -0.048, -0.01);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.02), matLens);
    sight.position.set(0, 0.08, 0.05);
    group.add(slide, frame, grip, barrel, laser, triggerGuard, sight);
    return group;
  }

  // Receiver & ergonomic grip (-Z is forward muzzle direction)
  const receiverLen =
    def.id === 'SNIPER' ? 0.48 :
    def.id === 'LMG' ? 0.44 :
    def.id === 'SHOTGUN' ? 0.39 :
    def.id === 'BURST' ? 0.38 :
    def.id === 'SMG' ? 0.28 : 0.36;

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.11, receiverLen), matMetal);
  receiver.castShadow = true;
  group.add(receiver);

  // Top Picatinny rail
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.018, receiverLen * 0.92), matDark);
  rail.position.set(0, 0.062, -0.01);
  group.add(rail);

  // Accent side trim strip
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.018, receiverLen * 0.6), matAccent);
  trim.position.set(0, 0.02, -0.02);
  group.add(trim);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.15, 0.066), matPolymer);
  grip.position.set(0, -0.098, receiverLen * 0.28);
  grip.rotation.x = 0.28;
  group.add(grip);

  // Handguard + Barrel + Muzzle brake / suppressor
  const barrelLen =
    def.id === 'SNIPER' ? 0.66 :
    def.id === 'LMG' ? 0.56 :
    def.id === 'SHOTGUN' ? 0.48 :
    def.id === 'BURST' ? 0.42 :
    def.id === 'SMG' ? 0.22 : 0.38;

  const handguard = new THREE.Mesh(
    new THREE.BoxGeometry(def.id === 'LMG' ? 0.092 : 0.072, def.id === 'LMG' ? 0.095 : 0.082, barrelLen * 0.64),
    def.id === 'BURST' ? matPolymer : matMetal
  );
  handguard.position.set(0, 0.008, -receiverLen * 0.5 - barrelLen * 0.31);
  group.add(handguard);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(def.id === 'LMG' ? 0.022 : 0.018, def.id === 'LMG' ? 0.024 : 0.02, barrelLen, 10),
    matDark
  );
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.02, -receiverLen * 0.5 - barrelLen * 0.5);
  group.add(barrel);

  const muzzle = new THREE.Mesh(
    new THREE.CylinderGeometry(
      def.id === 'SMG' ? 0.03 : 0.027,
      def.id === 'SMG' ? 0.028 : 0.024,
      def.id === 'SMG' ? 0.14 : 0.11,
      8
    ),
    matDark
  );
  muzzle.rotation.x = Math.PI * 0.5;
  muzzle.position.set(0, 0.02, -receiverLen * 0.5 - barrelLen - 0.045);
  group.add(muzzle);

  // Class-specific signature hardware
  if (def.id === 'SHOTGUN') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, barrelLen * 0.82, 8), matMetal);
    tube.rotation.x = Math.PI * 0.5;
    tube.position.set(0, -0.024, -receiverLen * 0.5 - barrelLen * 0.42);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.056, 0.16), matPolymer);
    pump.position.set(0, -0.025, -receiverLen * 0.5 - 0.14);
    group.add(tube, pump);
  } else if (def.id === 'SMG') {
    const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.105, 0.045), matPolymer);
    foregrip.position.set(0, -0.072, -receiverLen * 0.5 - 0.08);
    group.add(foregrip);
  } else if (def.id === 'LMG') {
    // Carry handle + folded bipod + massive box magazine
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.045, 0.18), matDark);
    handle.position.set(0, 0.105, -0.14);
    const bipodL = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 6), matDark);
    bipodL.rotation.x = Math.PI * 0.5;
    bipodL.position.set(-0.045, -0.05, -receiverLen * 0.5 - 0.28);
    const bipodR = bipodL.clone();
    bipodR.position.x = 0.045;
    const drumBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.12), matAccent);
    drumBox.position.set(0, -0.125, -0.04);
    group.add(handle, bipodL, bipodR, drumBox);
  } else if (def.id === 'BURST') {
    // Energy pulse conduit + angled sci-fi shroud
    const conduit = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, barrelLen * 0.72), matLens);
    conduit.position.set(0, 0.046, -receiverLen * 0.5 - barrelLen * 0.34);
    const angledGrip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.072, 0.095), matPolymer);
    angledGrip.position.set(0, -0.055, -receiverLen * 0.5 - 0.11);
    angledGrip.rotation.x = -0.35;
    group.add(conduit, angledGrip);
  }

  // Side tactical laser module on AR/BURST/SNIPER
  if (def.id === 'AR' || def.id === 'BURST' || def.id === 'SNIPER') {
    const peq = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.09), matDark);
    peq.position.set(0.05, 0.015, -receiverLen * 0.5 - 0.12);
    const emit = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.01), matLens);
    emit.position.set(0.05, 0.015, -receiverLen * 0.5 - 0.168);
    group.add(peq, emit);
  }

  // Enhanced firearm mechanical detail: ejection port, charging handle, trigger guard, front iron sight & barrel clamp
  const ejectionPort = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.032, 0.095), matDark);
  ejectionPort.position.set(0.042, 0.022, -0.02);
  const chargeHandle = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.02), matMetal);
  chargeHandle.position.set(-0.046, 0.026, -0.01);
  const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.072), matDark);
  triggerGuard.position.set(0, -0.072, receiverLen * 0.14);
  const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.042, 0.016), matDark);
  frontPost.position.set(0, 0.068, -receiverLen * 0.5 - barrelLen * 0.56);
  const muzzleRing = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.016, 10), matAccent);
  muzzleRing.rotation.x = Math.PI * 0.5;
  muzzleRing.position.set(0, 0.02, -receiverLen * 0.5 - barrelLen + 0.02);
  const clampBand = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.088, 0.024), matDark);
  clampBand.position.set(0, 0.008, -receiverLen * 0.5 - barrelLen * 0.52);
  group.add(ejectionPort, chargeHandle, triggerGuard, frontPost, muzzleRing, clampBand);

  // Magazine (for AR, SMG, SNIPER, BURST)
  if (def.id !== 'SHOTGUN' && def.id !== 'LMG') {
    const magHeight = def.id === 'SMG' ? 0.22 : def.id === 'SNIPER' ? 0.12 : 0.19;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.046, magHeight, 0.072), matDark);
    mag.position.set(0, -0.095 - magHeight * 0.2, -0.03);
    mag.rotation.x = def.id === 'AR' || def.id === 'BURST' ? -0.22 : -0.08;
    const magPlate = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.08), matAccent);
    magPlate.position.set(0, -0.105 - magHeight * 0.65, -0.045);
    group.add(mag, magPlate);
  }

  // Stock + cheek riser
  const stockLen = def.id === 'SMG' ? 0.18 : def.id === 'SNIPER' ? 0.3 : 0.26;
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.088, stockLen), matPolymer);
  stock.position.set(0, -0.008, receiverLen * 0.5 + stockLen * 0.48);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.128, 0.042), matAccent);
  butt.position.set(0, -0.025, receiverLen * 0.5 + stockLen);
  group.add(stock, butt);

  // Optics
  if (def.id === 'SNIPER') {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.025, 0.26, 12), matDark);
    scope.rotation.x = Math.PI * 0.5;
    scope.position.set(0, 0.096, -0.02);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.012, 12), matLens);
    lens.rotation.x = Math.PI * 0.5;
    lens.position.set(0, 0.096, 0.11);
    const lensFront = lens.clone();
    lensFront.position.z = -0.15;
    group.add(scope, lens, lensFront);
  } else if (def.id === 'AR' || def.id === 'SMG' || def.id === 'BURST' || def.id === 'LMG') {
    const holo = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.05, 0.072), matDark);
    holo.position.set(0, 0.086, 0.01);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.03, 0.01), matLens);
    lens.position.set(0, 0.088, 0.042);
    group.add(holo, lens);
  }

  return group;
}
