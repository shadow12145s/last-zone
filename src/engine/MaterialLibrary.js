import * as THREE from 'three';
import {
  getConcreteMaps,
  getMetalPanelMaps,
  getWoodPlankMaps,
  getHazardStripeTexture,
  getArmorFabricMaps,
  getAsphaltMaps,
  getContactShadowTexture,
} from './ProceduralTextures.js';

let _materials = null;

/**
 * Shared PBR material role library with procedural albedo, normal, and roughness maps.
 * Smooth shading lets tangent-space normal maps and outdoor HDR sky IBL render crisply
 * while reusing material instances across actors, vehicles, props, and world kits.
 */
export function getMaterialLibrary() {
  if (_materials) return _materials;

  const concrete = getConcreteMaps();
  const metal = getMetalPanelMaps();
  const wood = getWoodPlankMaps();
  const hazardTex = getHazardStripeTexture();
  const fabric = getArmorFabricMaps();
  const asphalt = getAsphaltMaps();
  const shadowTex = getContactShadowTexture();

  _materials = {
    concrete: new THREE.MeshStandardMaterial({
      color: 0xc8d0d8,
      map: concrete.map || null,
      normalMap: concrete.normalMap || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: concrete.roughnessMap || null,
      aoMap: concrete.aoMap || null,
      aoMapIntensity: 0.38,
      roughness: concrete.roughnessMap ? 1.0 : 0.84,
      metalness: 0.06,
      envMapIntensity: 0.9,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x62778f,
      map: metal.map || null,
      normalMap: metal.normalMap || null,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: metal.roughnessMap || null,
      aoMap: metal.aoMap || null,
      aoMapIntensity: 0.35,
      roughness: metal.roughnessMap ? 1.0 : 0.38,
      metalness: 0.72,
      envMapIntensity: 1.25,
    }),
    hazard: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hazardTex || null,
      normalMap: concrete.normalMap || null,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.48,
      metalness: 0.22,
      envMapIntensity: 1.0,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0xc9a380,
      map: wood.map || null,
      normalMap: wood.normalMap || null,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: wood.roughnessMap || null,
      roughness: wood.roughnessMap ? 1.0 : 0.82,
      metalness: 0.02,
      envMapIntensity: 0.75,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      color: 0x717982,
      map: asphalt.map || null,
      normalMap: asphalt.normalMap || null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: asphalt.roughnessMap || null,
      aoMap: asphalt.aoMap || null,
      aoMapIntensity: 0.42,
      roughness: asphalt.roughnessMap ? 1.0 : 0.9,
      metalness: 0.04,
      envMapIntensity: 0.75,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x171b21,
      roughness: 0.92,
      metalness: 0.05,
      envMapIntensity: 0.42,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: 0xb6c1d0,
      normalMap: metal.normalMap || null,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.35,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x86d9ff,
      roughness: 0.08,
      metalness: 0.06,
      ior: 1.5,
      reflectivity: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      envMapIntensity: 1.6,
    }),
    vehiclePaint: new THREE.MeshPhysicalMaterial({
      color: 0xd97724,
      normalMap: metal.normalMap || null,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.34,
      metalness: 0.24,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25,
    }),
    vehiclePaintAlt: new THREE.MeshPhysicalMaterial({
      color: 0x3b6e52,
      normalMap: metal.normalMap || null,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.4,
      metalness: 0.2,
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.15,
    }),
    vehicleRollCage: new THREE.MeshStandardMaterial({
      color: 0x26313f,
      roughness: 0.38,
      metalness: 0.78,
      envMapIntensity: 1.18,
    }),
    armorVest: new THREE.MeshStandardMaterial({
      color: 0x1d2633,
      map: fabric.map || null,
      normalMap: fabric.normalMap || null,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: fabric.roughnessMap || null,
      roughness: fabric.roughnessMap ? 1.0 : 0.72,
      metalness: 0.22,
      envMapIntensity: 1.0,
    }),
    barrelDynamic: new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      normalMap: metal.normalMap || null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.38,
      metalness: 0.56,
      clearcoat: 0.45,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.2,
    }),
    emissiveAmber: new THREE.MeshStandardMaterial({
      color: 0x1c140a,
      emissive: 0xffa733,
      emissiveIntensity: 1.65,
      roughness: 0.32,
    }),
    emissiveRed: new THREE.MeshStandardMaterial({
      color: 0x1c0b0b,
      emissive: 0xef4444,
      emissiveIntensity: 1.55,
      roughness: 0.32,
    }),
    emissiveCyan: new THREE.MeshStandardMaterial({
      color: 0x0a1c22,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.32,
    }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: shadowTex || null,
      color: 0x060b12,
      transparent: true,
      opacity: shadowTex ? 0.8 : 0.32,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    armorFabricTex: fabric.map || null,
    armorFabricNormal: fabric.normalMap || null,
    armorFabricRoughness: fabric.roughnessMap || null,
  };

  for (const val of Object.values(_materials)) {
    if (val && val.isMaterial) {
      val.userData.shared = true;
    }
  }

  return _materials;
}

export function createContactShadowMesh(radius = 0.75) {
  const mats = getMaterialLibrary();
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mats.contactShadow);
  mesh.position.y = 0.04;
  mesh.name = 'contactShadow';
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return mesh;
}

export function disposeMaterialLibrary() {
  if (!_materials) return;
  for (const val of Object.values(_materials)) {
    if (val && typeof val.dispose === 'function' && val.isMaterial) {
      val.dispose();
    }
  }
  _materials = null;
}
