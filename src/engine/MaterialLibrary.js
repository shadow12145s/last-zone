import * as THREE from 'three';
import {
  getConcreteTexture,
  getMetalPanelTexture,
  getWoodPlankTexture,
  getHazardStripeTexture,
  getArmorFabricTexture,
  getAsphaltTexture,
  getContactShadowTexture,
} from './ProceduralTextures.js';

let _materials = null;

/**
 * Shared PBR material role library (per threejs-aaa-graphics-builder contract).
 * Reuse across actors, vehicles, and world kits to cut shader programs & draw-call overhead.
 */
export function getMaterialLibrary() {
  if (_materials) return _materials;

  const concreteTex = getConcreteTexture();
  const metalTex = getMetalPanelTexture();
  const woodTex = getWoodPlankTexture();
  const hazardTex = getHazardStripeTexture();
  const fabricTex = getArmorFabricTexture();
  const asphaltTex = getAsphaltTexture();
  const shadowTex = getContactShadowTexture();

  _materials = {
    concrete: new THREE.MeshStandardMaterial({
      color: 0xc2cbd4,
      map: concreteTex || null,
      roughness: 0.84,
      metalness: 0.06,
      flatShading: true,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x5d7086,
      map: metalTex || null,
      roughness: 0.42,
      metalness: 0.65,
      envMapIntensity: 1.15,
      flatShading: true,
    }),
    hazard: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hazardTex || null,
      roughness: 0.56,
      metalness: 0.16,
      flatShading: true,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0xc49f7e,
      map: woodTex || null,
      roughness: 0.84,
      flatShading: true,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      color: 0x6f7680,
      map: asphaltTex || null,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x15181d,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.35,
      flatShading: true,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: 0xaeb8c6,
      roughness: 0.38,
      metalness: 0.82,
      envMapIntensity: 1.15,
      flatShading: true,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      envMapIntensity: 1.4,
    }),
    vehiclePaint: new THREE.MeshPhysicalMaterial({
      color: 0xd97724,
      roughness: 0.42,
      metalness: 0.18,
      clearcoat: 0.78,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.0,
      flatShading: true,
    }),
    vehiclePaintAlt: new THREE.MeshPhysicalMaterial({
      color: 0x3b6e52,
      roughness: 0.48,
      metalness: 0.16,
      clearcoat: 0.68,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.95,
      flatShading: true,
    }),
    vehicleRollCage: new THREE.MeshStandardMaterial({
      color: 0x26303d,
      roughness: 0.46,
      metalness: 0.72,
      envMapIntensity: 1.0,
      flatShading: true,
    }),
    emissiveAmber: new THREE.MeshStandardMaterial({
      color: 0x1c140a,
      emissive: 0xffa733,
      emissiveIntensity: 1.6,
      roughness: 0.35,
    }),
    emissiveRed: new THREE.MeshStandardMaterial({
      color: 0x1c0b0b,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      roughness: 0.35,
    }),
    emissiveCyan: new THREE.MeshStandardMaterial({
      color: 0x0a1c22,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.45,
      roughness: 0.35,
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
    armorFabricTex: fabricTex || null,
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
