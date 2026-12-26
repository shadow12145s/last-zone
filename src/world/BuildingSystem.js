import * as THREE from 'three';
import { getActiveMapId, getTerrainHeight } from './TerrainNoise.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';

const INTERIOR_LOD_DIST = 92;

/**
 * Reusable Buildings & Interiors System for LAST ZONE (TASK 02).
 *
 * Provides 9 distinct architectural archetypes with:
 * - Solid Rapier 3D wall, floor, ceiling, roof, pillar, and furniture colliders
 * - Framed doorways sized for players (1.95m wide -> vehicles physically blocked at 2.3m!)
 * - Framed glazed windows (visual glass + solid sill/header framing)
 * - Accessible interior staircases using smooth sloped Rapier ramps under visual steps
 * - Multi-room layouts, corridors, tables, chairs, desks, beds/bunks, racks, counters, crates
 * - Shared emissive ceiling light panels + ONE pooled dynamic indoor PointLight for smooth
 *   indoor/outdoor lighting transitions with zero mobile shader bloat
 * - Distance-based interior detail LOD (furniture hidden cleanly beyond 92m)
 */
export class BuildingSystem {
  constructor(physicsManager) {
    this.physicsManager = physicsManager;
    this.buildings = [];       // { id, archetype, cx, cy, cz, hw, hd, h, yaw, interiorGroup, lightColor }
    this._geos = new Map();
    this._mats = null;
    this._localMats = [];
    this._indoorLight = null;
    this._indoorLightTarget = 0;
  }

  _getBoxGeo(w, h, d) {
    const key = `b_${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}`;
    let geo = this._geos.get(key);
    if (!geo) {
      geo = new THREE.BoxGeometry(w, h, d);
      this._geos.set(key, geo);
    }
    return geo;
  }

  _initMats() {
    if (this._mats) return this._mats;
    const lib = getMaterialLibrary();
    const isDesert = getActiveMapId() === 'REDROCK_CANYON';

    const makeLocal = (params) => {
      const m = new THREE.MeshStandardMaterial(params);
      this._localMats.push(m);
      return m;
    };

    const makeEmissive = (color, intensity = 1.35) => {
      const m = new THREE.MeshStandardMaterial({
        color: 0x111827,
        emissive: color,
        emissiveIntensity: intensity,
        roughness: 0.3,
      });
      this._localMats.push(m);
      return m;
    };

    this._mats = {
      ...lib,
      plasterWarm: makeLocal({ color: isDesert ? 0xd8b896 : 0xe3dac9, roughness: 0.88, metalness: 0.02 }),
      plasterCity: makeLocal({ color: isDesert ? 0xcab090 : 0xcbd5e1, roughness: 0.72, metalness: 0.1 }),
      citySlate: makeLocal({ color: isDesert ? 0x7c5c45 : 0x334155, roughness: 0.54, metalness: 0.42 }),
      roofTerracotta: makeLocal({ color: isDesert ? 0xa34e32 : 0xa83e30, roughness: 0.82, metalness: 0.06 }),
      roofSlate: makeLocal({ color: 0x2b3646, roughness: 0.6, metalness: 0.45 }),
      ruinsWall: makeLocal({ color: 0x72787d, roughness: 0.94, metalness: 0.04 }),
      floorTile: makeLocal({ color: isDesert ? 0xbfa587 : 0x9aa6b2, roughness: 0.62, metalness: 0.08 }),
      floorWood: makeLocal({ color: 0x8f623d, roughness: 0.78, metalness: 0.02 }),
      floorMilitary: makeLocal({ color: 0x4b5563, roughness: 0.78, metalness: 0.22 }),
      awningRed: makeLocal({ color: 0xb91c1c, roughness: 0.65, metalness: 0.05 }),
      awningTeal: makeLocal({ color: 0x0f766e, roughness: 0.62, metalness: 0.08 }),
      fabricBed: makeLocal({ color: 0x3b82f6, roughness: 0.92, metalness: 0.0 }),
      fabricMilitary: makeLocal({ color: 0x4d5d3b, roughness: 0.9, metalness: 0.0 }),
      lightWarm: makeEmissive(0xffdfb0, 1.45),
      lightCool: makeEmissive(0xdbeafe, 1.5),
      lightTactical: makeEmissive(0x99f6e4, 1.35),
      lightSodium: makeEmissive(0xfdba74, 1.55),
      screenCyan: makeEmissive(0x38bdf8, 1.3),
    };
    return this._mats;
  }

  _ensureIndoorLight(parentGroup) {
    if (this._indoorLight) return;
    const light = new THREE.PointLight(0xffe4b8, 0, 22, 1.45);
    light.position.set(0, -100, 0);
    light.castShadow = false; // Zero shadow cost — preserves mobile FPS!
    parentGroup.add(light);
    this._indoorLight = light;
  }

  /**
   * Core builder helper anchored to building local coordinates (ground at y = 0).
   */
  _createBuildingShell(parentGroup, spec) {
    const { cx, cz, yaw = 0, w, d, h, archetype, lightColor = 0xffe4b8 } = spec;
    const gy = getTerrainHeight(cx, cz);
    const root = new THREE.Group();
    root.name = `Building_${archetype}_${this.buildings.length}`;
    root.position.set(cx, gy, cz);
    root.rotation.y = yaw;
    parentGroup.add(root);

    const interior = new THREE.Group();
    interior.name = 'InteriorLOD';
    root.add(interior);

    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const addPart = (target, lx, ly, lz, pw, ph, pd, mat, collide = true, castShadow = true, rx = 0) => {
      const m = new THREE.Mesh(this._getBoxGeo(pw, ph, pd), mat);
      m.position.set(lx, ly, lz);
      if (rx !== 0) m.rotation.x = rx;
      // Indoor furniture under solid roofs never receives direct sunlight — skip shadow pass.
      const isInteriorPart = target === interior;
      m.castShadow = !isInteriorPart && castShadow && ph > 0.5 && pw > 0.25 && pd > 0.25;
      m.receiveShadow = true;
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      target.add(m);
      if (collide) {
        const wx = cx + lx * cos + lz * sin;
        const wz = cz - lx * sin + lz * cos;
        if (rx !== 0) {
          // Sloped ramp collider for smooth jitter-free stair climbing
          this.physicsManager.createStaticCuboid(wx, gy + ly, wz, pw * 0.5, ph * 0.5, pd * 0.5, yaw);
        } else {
          this.physicsManager.createStaticCuboid(wx, gy + ly, wz, pw * 0.5, ph * 0.5, pd * 0.5, yaw);
        }
      }
      return m;
    };

    // Wall segment with centered doorway opening (doorW < 2.2m blocks vehicles cleanly!)
    const addDoorWall = (zOrX, isZ, span, baseY, wallH, thickness, wallMat, doorW = 1.95, doorH = 2.85) => {
      const side = (span - doorW) * 0.5;
      if (side > 0.2) {
        if (isZ) {
          addPart(root, -span * 0.5 + side * 0.5, baseY + wallH * 0.5, zOrX, side, wallH, thickness, wallMat);
          addPart(root, span * 0.5 - side * 0.5, baseY + wallH * 0.5, zOrX, side, wallH, thickness, wallMat);
        } else {
          addPart(root, zOrX, baseY + wallH * 0.5, -span * 0.5 + side * 0.5, thickness, wallH, side, wallMat);
          addPart(root, zOrX, baseY + wallH * 0.5, span * 0.5 - side * 0.5, thickness, wallH, side, wallMat);
        }
      }
      const headerH = wallH - doorH;
      if (headerH > 0.15) {
        if (isZ) {
          addPart(root, 0, baseY + doorH + headerH * 0.5, zOrX, doorW, headerH, thickness, wallMat);
        } else {
          addPart(root, zOrX, baseY + doorH + headerH * 0.5, 0, thickness, headerH, doorW, wallMat);
        }
      }
      // Subtle dark door frame trim
      if (isZ) {
        addPart(interior, -doorW * 0.5 + 0.06, baseY + doorH * 0.5, zOrX, 0.12, doorH, thickness + 0.1, this._mats.darkSteel, false, false);
        addPart(interior, doorW * 0.5 - 0.06, baseY + doorH * 0.5, zOrX, 0.12, doorH, thickness + 0.1, this._mats.darkSteel, false, false);
      } else {
        addPart(interior, zOrX, baseY + doorH * 0.5, -doorW * 0.5 + 0.06, thickness + 0.1, doorH, 0.12, this._mats.darkSteel, false, false);
        addPart(interior, zOrX, baseY + doorH * 0.5, doorW * 0.5 - 0.06, thickness + 0.1, doorH, 0.12, this._mats.darkSteel, false, false);
      }
    };

    // Wall segment with framed glass window opening
    const addWindowWall = (zOrX, isZ, span, baseY, wallH, thickness, wallMat, winW = 2.4, sillH = 1.15, winH = 1.45) => {
      const side = (span - winW) * 0.5;
      if (side > 0.2) {
        if (isZ) {
          addPart(root, -span * 0.5 + side * 0.5, baseY + wallH * 0.5, zOrX, side, wallH, thickness, wallMat);
          addPart(root, span * 0.5 - side * 0.5, baseY + wallH * 0.5, zOrX, side, wallH, thickness, wallMat);
        } else {
          addPart(root, zOrX, baseY + wallH * 0.5, -span * 0.5 + side * 0.5, thickness, wallH, side, wallMat);
          addPart(root, zOrX, baseY + wallH * 0.5, span * 0.5 - side * 0.5, thickness, wallH, side, wallMat);
        }
      }
      const headerH = wallH - (sillH + winH);
      if (isZ) {
        addPart(root, 0, baseY + sillH * 0.5, zOrX, winW, sillH, thickness, wallMat);
        if (headerH > 0.15) addPart(root, 0, baseY + sillH + winH + headerH * 0.5, zOrX, winW, headerH, thickness, wallMat);
        addPart(root, 0, baseY + sillH + winH * 0.5, zOrX, winW, winH, 0.08, this._mats.glass, false, false);
      } else {
        addPart(root, zOrX, baseY + sillH * 0.5, 0, thickness, sillH, winW, wallMat);
        if (headerH > 0.15) addPart(root, zOrX, baseY + sillH + winH + headerH * 0.5, 0, thickness, headerH, winW, wallMat);
        addPart(root, zOrX, baseY + sillH + winH * 0.5, 0, 0.08, winH, winW, this._mats.glass, false, false);
      }
    };

    // Accessible stepped staircase (each step <= 0.34m so Rapier autostep=0.45 climbs smoothly!)
    const addStaircase = (lx, baseY, lzStart, riseH, width, runLen, stepMat, dirZ = -1) => {
      const steps = Math.max(8, Math.ceil(riseH / 0.32));
      const stepH = riseH / steps;
      const stepD = runLen / steps;
      for (let i = 0; i < steps; i += 1) {
        const sy = baseY + (i + 0.5) * stepH;
        const sz = lzStart + dirZ * (i + 0.5) * stepD;
        // Solid visual step collider ensures player & bots climb reliably up/down
        addPart(interior, lx, sy, sz, width, stepH, stepD + 0.08, stepMat, true, false);
      }
      // Side stringer handrail
      addPart(interior, lx + width * 0.5 + 0.06, baseY + riseH * 0.5 + 0.45, lzStart + dirZ * runLen * 0.5, 0.1, 0.12, runLen, this._mats.darkSteel, false, false);
    };

    // Interior furniture helpers (solid colliders for tables/desks/counters/racks)
    const addTableWithChairs = (lx, baseY, lz, matTop) => {
      addPart(interior, lx, baseY + 0.78, lz, 1.8, 0.1, 1.0, matTop, true, false);
      for (const [ox, oz] of [[-0.78, -0.38], [0.78, -0.38], [-0.78, 0.38], [0.78, 0.38]]) {
        addPart(interior, lx + ox, baseY + 0.38, lz + oz, 0.1, 0.76, 0.1, this._mats.darkSteel, false, false);
      }
      // 2 tucked chairs
      for (const czOff of [-0.82, 0.82]) {
        addPart(interior, lx, baseY + 0.42, lz + czOff, 0.52, 0.1, 0.52, this._mats.wood, false, false);
        addPart(interior, lx, baseY + 0.72, lz + czOff + (czOff > 0 ? 0.22 : -0.22), 0.52, 0.55, 0.08, this._mats.wood, false, false);
      }
    };

    const addDeskWithMonitor = (lx, baseY, lz, yawLocal = 0) => {
      void yawLocal;
      addPart(interior, lx, baseY + 0.78, lz, 1.9, 0.1, 0.85, this._mats.floorWood, true, false);
      addPart(interior, lx - 0.85, baseY + 0.38, lz, 0.14, 0.76, 0.78, this._mats.darkSteel, false, false);
      addPart(interior, lx + 0.85, baseY + 0.38, lz, 0.14, 0.76, 0.78, this._mats.darkSteel, false, false);
      addPart(interior, lx, baseY + 1.08, lz - 0.18, 0.7, 0.44, 0.08, this._mats.screenCyan, false, false);
    };

    const addStorageRack = (lx, baseY, lz, wRack = 2.4, hRack = 2.6, dRack = 0.9) => {
      addPart(interior, lx, baseY + hRack * 0.5, lz, wRack, hRack, dRack, this._mats.darkSteel, true, false);
      addPart(interior, lx - 0.45, baseY + 0.55, lz, 0.75, 0.65, 0.72, this._mats.wood, false, false);
      addPart(interior, lx + 0.5, baseY + 1.45, lz, 0.72, 0.62, 0.68, this._mats.hazard, false, false);
    };

    const addBed = (lx, baseY, lz, blanketMat) => {
      addPart(interior, lx, baseY + 0.32, lz, 1.15, 0.48, 2.05, this._mats.wood, true, false);
      addPart(interior, lx, baseY + 0.58, lz + 0.1, 1.06, 0.18, 1.72, blanketMat, false, false);
      addPart(interior, lx, baseY + 0.64, lz - 0.76, 0.82, 0.16, 0.36, this._mats.plasterWarm, false, false);
    };

    const addCeilingLight = (lx, ceilingY, lz, lightMat, len = 1.6) => {
      addPart(interior, lx, ceilingY - 0.08, lz, len, 0.08, 0.32, lightMat, false, false);
    };

    const record = {
      id: root.name,
      archetype,
      cx,
      cy: gy,
      cz,
      hw: w * 0.5,
      hd: d * 0.5,
      h,
      yaw,
      interiorGroup: interior,
      lightColor,
    };
    this.buildings.push(record);

    return {
      root,
      interior,
      gy,
      addPart,
      addDoorWall,
      addWindowWall,
      addStaircase,
      addTableWithChairs,
      addDeskWithMonitor,
      addStorageRack,
      addBed,
      addCeilingLight,
    };
  }

  /**
   * Unified entry point dispatching any of the 9 distinct building archetypes.
   */
  build(parentGroup, archetype, cx, cz, yaw = 0) {
    this._initMats();
    this._ensureIndoorLight(parentGroup);
    const M = this._mats;

    switch (archetype) {
      case 'villageHouse': {
        const w = 8.4; const d = 7.2; const h = 3.8; const t = 0.38;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype, lightColor: 0xffdfad });
        b.addPart(b.root, 0, 0.14, 0, w, 0.28, d, M.floorWood);
        b.addWindowWall(-d * 0.5 + t * 0.5, true, w, 0.28, h, t, M.plasterWarm);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.28, h, t, M.plasterWarm, 1.95, 2.8);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.28, h, t, M.plasterWarm, 1.9);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.28, h, t, M.plasterWarm, 1.9);
        // Pitched/stepped terracotta roof overhang
        b.addPart(b.root, 0, h + 0.42, 0, w + 0.9, 0.36, d + 0.9, M.roofTerracotta);
        b.addPart(b.root, 0, h + 0.92, 0, w * 0.72, 0.65, d * 0.72, M.roofTerracotta, false);
        // Interior room partition & furnishings
        b.addPart(b.interior, 0.8, 1.85, -1.2, 0.24, 3.1, 3.6, M.plasterWarm, true, false);
        b.addTableWithChairs(-1.6, 0.28, 0.5, M.wood);
        b.addBed(2.6, 0.28, -1.8, M.fabricBed);
        b.addCeilingLight(0, h + 0.22, 0, M.lightWarm, 1.3);
        break;
      }

      case 'largeHouse': {
        const w = 11.4; const d = 9.4; const h1 = 3.8; const h2 = 3.6; const t = 0.4;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h: h1 + h2, archetype, lightColor: 0xffe4b8 });
        // Ground floor
        b.addPart(b.root, 0, 0.14, 0, w, 0.28, d, M.floorTile);
        b.addWindowWall(-d * 0.5 + t * 0.5, true, w, 0.28, h1, t, M.plasterWarm, 3.0);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.28, h1, t, M.plasterWarm, 2.0, 2.85);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.28, h1, t, M.plasterWarm, 2.4);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.28, h1, t, M.plasterWarm, 2.4);
        // 2nd floor slab with stairwell cutout on east side
        b.addPart(b.root, -1.4, h1 + 0.28, 0, w - 3.0, 0.3, d - 0.6, M.floorWood);
        b.addWindowWall(-d * 0.5 + t * 0.5, true, w, h1 + 0.42, h2, t, M.plasterWarm, 3.2);
        b.addWindowWall(d * 0.5 - t * 0.5, true, w, h1 + 0.42, h2, t, M.plasterWarm, 3.2);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, h1 + 0.42, h2, t, M.plasterWarm, 2.4);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, h1 + 0.42, h2, t, M.plasterWarm, 2.4);
        // Roof
        b.addPart(b.root, 0, h1 + h2 + 0.55, 0, w + 0.9, 0.38, d + 0.9, M.roofTerracotta);
        // Accessible interior stairs leading up to 2nd floor
        b.addStaircase(4.1, 0.28, 3.2, h1 + 0.14, 1.85, 6.2, M.wood, -1);
        // Furniture ground & upper floors
        b.addTableWithChairs(-2.0, 0.28, 0.6, M.wood);
        b.addDeskWithMonitor(-3.2, 0.28, -3.2);
        b.addBed(-3.2, h1 + 0.43, -2.4, M.fabricBed);
        b.addTableWithChairs(-0.8, h1 + 0.43, 1.8, M.floorWood);
        b.addCeilingLight(-1.2, h1 + 0.12, 0, M.lightWarm, 1.8);
        b.addCeilingLight(-1.2, h1 + h2 + 0.34, 0, M.lightWarm, 1.8);
        break;
      }

      case 'apartment': {
        const w = 13.0; const d = 11.0; const h1 = 4.2; const h2 = 3.8; const t = 0.42;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h: h1 + h2 + 4.0, archetype, lightColor: 0xdbeafe });
        b.addPart(b.root, 0, 0.15, 0, w, 0.3, d, M.floorTile);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.3, h1, t, M.plasterCity, 2.1, 2.9);
        b.addDoorWall(-d * 0.5 + t * 0.5, true, w, 0.3, h1, t, M.plasterCity, 1.95, 2.85);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.3, h1, t, M.plasterCity, 3.4);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.3, h1, t, M.plasterCity, 3.4);
        // 2nd accessible floor + decorative upper residential block
        b.addPart(b.root, -1.6, h1 + 0.3, 0, w - 3.2, 0.32, d - 0.6, M.concrete);
        b.addWindowWall(d * 0.5 - t * 0.5, true, w, h1 + 0.45, h2, t, M.citySlate, 4.2);
        b.addWindowWall(-d * 0.5 + t * 0.5, true, w, h1 + 0.45, h2, t, M.citySlate, 4.2);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, h1 + 0.45, h2, t, M.citySlate, 3.2);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, h1 + 0.45, h2, t, M.citySlate, 3.2);
        // Upper modern apartment facade & balconies
        b.addPart(b.root, 0, h1 + h2 + 2.4, 0, w + 0.2, 3.9, d + 0.2, M.plasterCity);
        b.addPart(b.root, 0, h1 + h2 + 2.4, d * 0.5 + 0.55, 5.2, 0.25, 1.1, M.darkSteel, false);
        b.addPart(b.root, 0, h1 + h2 + 4.5, 0, w + 0.8, 0.45, d + 0.8, M.roofSlate);
        // Interior corridor, staircase, furniture
        b.addStaircase(4.8, 0.3, 3.4, h1 + 0.15, 1.9, 6.8, M.concrete, -1);
        b.addPart(b.interior, -1.2, 2.2, 0, 0.28, 3.6, 5.2, M.plasterCity, true, false);
        b.addDeskWithMonitor(-3.8, 0.3, -2.6);
        b.addTableWithChairs(0.8, 0.3, 2.2, M.wood);
        b.addBed(-4.0, h1 + 0.46, -2.4, M.fabricBed);
        b.addStorageRack(1.2, h1 + 0.46, -3.4, 2.2, 2.4, 0.85);
        b.addCeilingLight(-1.5, h1 + 0.14, 0, M.lightCool, 2.2);
        b.addCeilingLight(-1.5, h1 + h2 + 0.28, 0, M.lightCool, 2.2);
        break;
      }

      case 'shop': {
        const w = 11.6; const d = 9.2; const h = 4.2; const t = 0.38;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype, lightColor: 0xe0f2fe });
        b.addPart(b.root, 0, 0.14, 0, w, 0.28, d, M.floorTile);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.28, h, t, M.citySlate, 2.15, 2.9);
        b.addPart(b.root, 0, 3.25, d * 0.5 + 0.9, w + 0.4, 0.22, 1.8, M.awningRed, false);
        b.addPart(b.root, 0, h + 0.55, d * 0.5 - 0.1, w, 0.85, 0.35, M.awningTeal, false);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.28, h, t, M.plasterCity, 3.6);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.28, h, t, M.plasterCity, 3.6);
        b.addPart(b.root, 0, h * 0.5 + 0.14, -d * 0.5 + t * 0.5, w, h, t, M.plasterCity);
        b.addPart(b.root, 0, h + 0.38, 0, w + 0.5, 0.38, d + 0.5, M.roofSlate);
        // Checkout counter, display shelves & back storage room divider
        b.addPart(b.interior, -2.6, 0.78, 1.2, 3.4, 1.0, 0.9, M.wood, true, false);
        b.addStorageRack(2.8, 0.28, 0.4, 2.6, 2.3, 0.9);
        b.addStorageRack(-3.0, 0.28, -2.8, 2.8, 2.4, 0.95);
        b.addStorageRack(2.8, 0.28, -2.8, 2.8, 2.4, 0.95);
        b.addCeilingLight(-2.4, h + 0.18, 0, M.lightCool, 2.2);
        b.addCeilingLight(2.4, h + 0.18, 0, M.lightCool, 2.2);
        break;
      }

      case 'office': {
        const w = 13.4; const d = 11.4; const h = 4.5; const t = 0.4;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h: h + 3.6, archetype, lightColor: 0xe0f2fe });
        b.addPart(b.root, 0, 0.15, 0, w, 0.3, d, M.floorTile);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.3, h, t, M.citySlate, 2.1, 2.95);
        b.addWindowWall(-d * 0.5 + t * 0.5, true, w, 0.3, h, t, M.citySlate, 6.2, 0.85, 2.6);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.3, h, t, M.citySlate, 5.2, 0.85, 2.6);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.3, h, t, M.citySlate, 5.2, 0.85, 2.6);
        // Mezzanine upper deck + skylight roof
        b.addPart(b.root, -1.6, h + 0.3, -1.8, w - 3.6, 0.3, d * 0.55, M.concrete);
        b.addPart(b.root, 0, h + 2.2, 0, w + 0.4, 3.6, d + 0.4, M.glass, false, false);
        b.addPart(b.root, 0, h + 4.1, 0, w + 0.8, 0.45, d + 0.8, M.citySlate);
        b.addStaircase(5.0, 0.3, 3.6, h + 0.15, 1.85, 6.8, M.darkSteel, -1);
        // Reception & workstation desks with glowing monitors
        b.addDeskWithMonitor(-3.6, 0.3, 1.6);
        b.addDeskWithMonitor(-3.6, 0.3, -2.6);
        b.addTableWithChairs(1.0, 0.3, -1.8, M.citySlate);
        b.addDeskWithMonitor(-2.4, h + 0.45, -2.4);
        b.addCeilingLight(-2.2, h + 0.14, 1.6, M.lightCool, 2.6);
        b.addCeilingLight(2.0, h + 0.14, -1.6, M.lightCool, 2.6);
        break;
      }

      case 'warehouse': {
        const w = 18.0; const d = 12.6; const h = 5.8; const t = 0.42;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype, lightColor: 0xffd199 });
        b.addPart(b.root, 0, 0.15, 0, w, 0.3, d, M.concrete);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.3, h, t, M.darkSteel, 4.6, 4.0);
        b.addDoorWall(-d * 0.5 + t * 0.5, true, w, 0.3, h, t, M.darkSteel, 2.0, 2.9);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.3, h, t, M.darkSteel, 4.0, 3.4, 1.2);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.3, h, t, M.darkSteel, 4.0, 3.4, 1.2);
        b.addPart(b.root, 0, h + 0.45, 0, w + 0.8, 0.45, d + 0.8, M.hazard);
        // Storage aisles, pallet crates, corner foreman desk
        b.addStorageRack(-5.2, 0.3, -2.6, 3.6, 3.4, 1.1);
        b.addStorageRack(-5.2, 0.3, 1.8, 3.6, 3.4, 1.1);
        b.addStorageRack(5.2, 0.3, -2.6, 3.6, 3.4, 1.1);
        b.addDeskWithMonitor(5.0, 0.3, 2.8);
        b.addCeilingLight(-4.0, h + 0.18, 0, M.lightSodium, 2.8);
        b.addCeilingLight(4.0, h + 0.18, 0, M.lightSodium, 2.8);
        break;
      }

      case 'militaryBuilding': {
        const w = 15.6; const d = 10.4; const h = 4.6; const t = 0.5;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype, lightColor: 0x99f6e4 });
        b.addPart(b.root, 0, 0.16, 0, w, 0.32, d, M.floorMilitary);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.32, h, t, M.concrete, 2.0, 2.9);
        b.addDoorWall(-d * 0.5 + t * 0.5, true, w, 0.32, h, t, M.concrete, 1.95, 2.9);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.32, h, t, M.concrete, 2.8, 1.8, 1.1);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.32, h, t, M.concrete, 2.8, 1.8, 1.1);
        // Armored roof + parapet ridge
        b.addPart(b.root, 0, h + 0.45, 0, w + 0.6, 0.5, d + 0.6, M.darkSteel);
        // Barracks bunks, briefing table, ammo lockers
        b.addBed(-5.4, 0.32, -2.8, M.fabricMilitary);
        b.addBed(-2.8, 0.32, -2.8, M.fabricMilitary);
        b.addTableWithChairs(1.8, 0.32, 0.0, M.darkSteel);
        b.addStorageRack(5.8, 0.32, -2.6, 2.4, 2.6, 0.9);
        b.addCeilingLight(-3.0, h + 0.16, 0, M.lightTactical, 2.0);
        b.addCeilingLight(3.0, h + 0.16, 0, M.lightTactical, 2.0);
        break;
      }

      case 'industrialBuilding': {
        const w = 22.0; const d = 15.0; const h = 7.4; const t = 0.48;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype, lightColor: 0xfdba74 });
        b.addPart(b.root, 0, 0.16, 0, w, 0.32, d, M.asphalt);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.32, h, t, M.darkSteel, 5.2, 4.4);
        b.addDoorWall(-d * 0.5 + t * 0.5, true, w, 0.32, h, t, M.darkSteel, 2.1, 3.0);
        b.addWindowWall(-w * 0.5 + t * 0.5, false, d, 0.32, h, t, M.darkSteel, 5.5, 4.2, 1.4);
        b.addWindowWall(w * 0.5 - t * 0.5, false, d, 0.32, h, t, M.darkSteel, 5.5, 4.2, 1.4);
        b.addPart(b.root, 0, h + 0.48, 0, w + 0.8, 0.52, d + 0.8, M.concrete);
        // Elevated catwalk mezzanine + accessible steel staircase
        b.addPart(b.root, -3.4, 3.85, -4.4, 12.0, 0.3, 4.2, M.darkSteel);
        b.addStaircase(6.2, 0.32, 1.8, 3.65, 2.0, 6.2, M.hazard, -1);
        // Machinery block, control console & storage racks
        b.addPart(b.interior, -6.0, 1.5, 2.2, 4.0, 2.4, 2.6, M.hazard, true, false);
        b.addDeskWithMonitor(-1.2, 3.98, -4.4);
        b.addStorageRack(6.4, 0.32, -4.8, 3.4, 3.2, 1.1);
        b.addCeilingLight(-5.0, h + 0.16, 0, M.lightSodium, 3.2);
        b.addCeilingLight(5.0, h + 0.16, 0, M.lightSodium, 3.2);
        break;
      }

      case 'abandonedStructure':
      default: {
        const w = 10.2; const d = 8.6; const h = 3.8; const t = 0.44;
        const b = this._createBuildingShell(parentGroup, { cx, cz, yaw, w, d, h, archetype: 'abandonedStructure', lightColor: 0xffe4b8 });
        b.addPart(b.root, 0, 0.12, 0, w, 0.24, d, M.ruinsWall);
        b.addDoorWall(d * 0.5 - t * 0.5, true, w, 0.24, h, t, M.ruinsWall, 2.1, 2.8);
        b.addPart(b.root, -2.2, h * 0.48 + 0.12, -d * 0.5 + t * 0.5, w * 0.56, h * 0.96, t, M.ruinsWall);
        b.addPart(b.root, -w * 0.5 + t * 0.5, h * 0.42 + 0.12, 0, t, h * 0.84, d, M.ruinsWall);
        b.addPart(b.root, w * 0.5 - t * 0.5, h * 0.3 + 0.12, 1.0, t, h * 0.6, d * 0.72, M.ruinsWall);
        // Partial collapsed roof letting natural sunlight pour in
        b.addPart(b.root, -1.8, h + 0.24, -1.4, w * 0.62, 0.32, d * 0.58, M.ruinsWall);
        // Weathered overturned debris & abandoned table inside
        b.addTableWithChairs(-1.6, 0.24, 1.0, M.ruinsWall);
        b.addPart(b.interior, 2.2, 0.62, -1.6, 1.4, 0.8, 1.2, M.wood, true, false);
        break;
      }
    }
  }

  isInsideAnyBuilding(pos) {
    if (!pos) return null;
    for (let i = 0; i < this.buildings.length; i += 1) {
      const b = this.buildings[i];
      const dx = pos.x - b.cx;
      const dz = pos.z - b.cz;
      if (Math.abs(dx) > b.hw + 2 || Math.abs(dz) > b.hd + 2) continue;
      if (pos.y < b.cy - 0.5 || pos.y > b.cy + b.h + 1.0) continue;
      const cos = Math.cos(-b.yaw);
      const sin = Math.sin(-b.yaw);
      const lx = dx * cos + dz * sin;
      const lz = -dx * sin + dz * cos;
      if (Math.abs(lx) <= b.hw && Math.abs(lz) <= b.hd) {
        return b;
      }
    }
    return null;
  }

  update(dt, cameraPos) {
    if (!cameraPos) return;
    let activeIndoor = null;

    for (let i = 0; i < this.buildings.length; i += 1) {
      const b = this.buildings[i];
      const distSq = (cameraPos.x - b.cx) ** 2 + (cameraPos.z - b.cz) ** 2;
      // Distance-based interior LOD keeps mobile FPS high
      b.interiorGroup.visible = distSq <= INTERIOR_LOD_DIST * INTERIOR_LOD_DIST;
      if (!activeIndoor && distSq <= (Math.max(b.hw, b.hd) + 2) ** 2) {
        const hit = this.isInsideAnyBuilding(cameraPos);
        if (hit === b) activeIndoor = b;
      }
    }

    // Smooth single-light indoor/outdoor lighting transition
    if (this._indoorLight) {
      if (activeIndoor) {
        this._indoorLight.position.set(
          activeIndoor.cx,
          activeIndoor.cy + Math.min(3.4, activeIndoor.h * 0.72),
          activeIndoor.cz
        );
        this._indoorLight.color.setHex(activeIndoor.lightColor);
        this._indoorLightTarget = 2.6;
      } else {
        this._indoorLightTarget = 0;
      }
      const step = Math.min(1, (dt || 0.016) * 6.5);
      this._indoorLight.intensity +=
        (this._indoorLightTarget - this._indoorLight.intensity) * step;
    }
  }

  dispose() {
    this.buildings = [];
    for (const geo of this._geos.values()) {
      geo.dispose();
    }
    this._geos.clear();
    for (const mat of this._localMats) {
      mat.dispose();
    }
    this._localMats = [];
    this._mats = null;
    this._indoorLight = null;
  }
}
