import * as THREE from 'three';
import {
  getActiveMapId,
  getTerrainHeight,
  ROAD_SEGMENTS,
  seededRandom,
} from './TerrainNoise.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';

/**
 * Builds the expanded 640x640 Battle Royale world POIs, enterable buildings,
 * highway bridges, industrial/military/airport landmarks, and instanced
 * environmental details (containers, street lights, road signs, fences, parked cars).
 * Every solid structure creates a matching static Rapier 3D collider.
 */
export class ExpandedWorldBuilder {
  constructor(physicsManager, buildingObstructions) {
    this.physicsManager = physicsManager;
    this.obstructions = buildingObstructions;
    this._lodDetails = [];
    this._radarRotors = [];
  }

  build(parentGroup) {
    const mats = getMaterialLibrary();
    const isDesert = getActiveMapId() === 'REDROCK_CANYON';

    const worldGroup = new THREE.Group();
    worldGroup.name = 'ExpandedWorldPOIs';
    parentGroup.add(worldGroup);

    const detailGroup = new THREE.Group();
    detailGroup.name = 'ExpandedDetailLOD';
    parentGroup.add(detailGroup);
    this._lodDetails = [detailGroup];

    const addBox = (parent, x, y, z, w, h, d, mat, yaw = 0, castShadow = true) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      this.physicsManager.createStaticCuboid(x, y, z, w * 0.5, h * 0.5, d * 0.5, yaw);
      return mesh;
    };

    const addDecorBox = (parent, x, y, z, w, h, d, mat, yaw = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const addEnterableBuilding = (cx, cz, w, h, d, wallMat, roofMat, yaw = 0) => {
      const gy = getTerrainHeight(cx, cz);
      const t = 0.45;
      const g = new THREE.Group();
      g.position.set(cx, gy, cz);
      g.rotation.y = yaw;
      worldGroup.add(g);

      // Register world-space helper
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const placePart = (lx, ly, lz, pw, ph, pd, mat, collide = true) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mat);
        m.position.set(lx, ly, lz);
        m.castShadow = ph > 0.6;
        m.receiveShadow = true;
        g.add(m);
        if (collide) {
          const wx = cx + lx * cos + lz * sin;
          const wz = cz - lx * sin + lz * cos;
          this.physicsManager.createStaticCuboid(wx, gy + ly, wz, pw * 0.5, ph * 0.5, pd * 0.5, yaw);
        }
      };

      // Floor slab
      placePart(0, 0.14, 0, w, 0.28, d, mats.concrete, true);
      // Back wall
      placePart(0, h * 0.5 + 0.14, -d * 0.5 + t * 0.5, w, h, t, wallMat);
      // Left & right walls with doorways
      const sideSeg = Math.max(1.2, (d - 2.6) * 0.5);
      placePart(-w * 0.5 + t * 0.5, h * 0.5 + 0.14, -d * 0.5 + sideSeg * 0.5, t, h, sideSeg, wallMat);
      placePart(-w * 0.5 + t * 0.5, h * 0.5 + 0.14, d * 0.5 - sideSeg * 0.5, t, h, sideSeg, wallMat);
      placePart(w * 0.5 - t * 0.5, h * 0.5 + 0.14, -d * 0.5 + sideSeg * 0.5, t, h, sideSeg, wallMat);
      placePart(w * 0.5 - t * 0.5, h * 0.5 + 0.14, d * 0.5 - sideSeg * 0.5, t, h, sideSeg, wallMat);
      // Front wall split for wide entrance door
      const frontSeg = Math.max(1.2, (w - 3.0) * 0.5);
      placePart(-w * 0.5 + frontSeg * 0.5, h * 0.5 + 0.14, d * 0.5 - t * 0.5, frontSeg, h, t, wallMat);
      placePart(w * 0.5 - frontSeg * 0.5, h * 0.5 + 0.14, d * 0.5 - t * 0.5, frontSeg, h, t, wallMat);
      // Roof
      placePart(0, h + 0.34, 0, w + 0.6, 0.42, d + 0.6, roofMat);
      // Interior tactical cover crate
      placePart(-w * 0.18, 0.72, -d * 0.14, 1.2, 0.9, 1.1, mats.wood);
    };

    const redRoofMat = new THREE.MeshStandardMaterial({
      color: isDesert ? 0xa34e32 : 0xa83e30,
      roughness: 0.78,
      metalness: 0.08,
    });
    const cityWallMat = new THREE.MeshStandardMaterial({
      color: isDesert ? 0xcab090 : 0xc5ced8,
      roughness: 0.7,
      metalness: 0.12,
    });
    const cityAccentMat = new THREE.MeshStandardMaterial({
      color: isDesert ? 0x8b6b50 : 0x3b4d63,
      roughness: 0.52,
      metalness: 0.48,
    });
    const ruinsMat = new THREE.MeshStandardMaterial({
      color: 0x7b7f82,
      roughness: 0.92,
      metalness: 0.05,
    });
    const villageWallMat = new THREE.MeshStandardMaterial({
      color: isDesert ? 0xd9be9e : 0xddd4c6,
      roughness: 0.86,
    });

    // =========================================================================
    // 1. LARGE MODERN CITY — METRO CITY (-148, -12)
    // =========================================================================
    {
      const cx = -148;
      const cz = -12;
      const gy = getTerrainHeight(cx, cz);
      this.obstructions.push({ x: cx, z: cz, r: 46 });

      // Asphalt avenue grid & central plaza
      addDecorBox(worldGroup, cx, gy + 0.06, cz, 72, 0.12, 10, mats.asphalt);
      addDecorBox(worldGroup, cx, gy + 0.06, cz, 10, 0.12, 68, mats.asphalt);
      addDecorBox(worldGroup, cx, gy + 0.08, cz, 18, 0.16, 18, mats.concrete);

      // Multi-story skyscrapers around central avenue
      const towers = [
        { x: -168, z: -28, w: 14, h: 24, d: 14 },
        { x: -128, z: -30, w: 14, h: 28, d: 14 },
        { x: -170, z: 10, w: 13, h: 18, d: 15 },
        { x: -126, z: 12, w: 15, h: 21, d: 13 },
      ];
      for (const tw of towers) {
        const ty = getTerrainHeight(tw.x, tw.z);
        addBox(worldGroup, tw.x, ty + tw.h * 0.5, tw.z, tw.w, tw.h, tw.d, cityWallMat);
        // Glass curtain band & dark structural cornice
        addDecorBox(worldGroup, tw.x, ty + tw.h * 0.55, tw.z, tw.w + 0.28, tw.h * 0.55, tw.d + 0.28, mats.glass);
        addDecorBox(worldGroup, tw.x, ty + tw.h + 0.35, tw.z, tw.w + 0.7, 0.7, tw.d + 0.7, cityAccentMat);
        // Rooftop HVAC unit
        addDecorBox(worldGroup, tw.x + 2.2, ty + tw.h + 1.35, tw.z - 1.5, 3.2, 1.4, 2.8, mats.darkSteel);
      }

      // 3 enterable ground-floor shops / lobbies inside Metro City
      addEnterableBuilding(-148, -32, 13, 4.4, 11, cityWallMat, cityAccentMat, 0);
      addEnterableBuilding(-148, 12, 12, 4.2, 10, cityWallMat, cityAccentMat, Math.PI);
      addEnterableBuilding(-172, -12, 11, 4.4, 12, cityAccentMat, mats.concrete, Math.PI * 0.5);
    }

    // =========================================================================
    // 2. AIRPORT — SKYLINE AIRFIELD (-10, -178)
    // =========================================================================
    {
      const cx = -10;
      const cz = -178;
      const gy = getTerrainHeight(cx, cz);
      this.obstructions.push({ x: cx, z: cz, r: 72 });

      // Long paved asphalt runway (140m x 18m)
      addDecorBox(worldGroup, cx, gy + 0.08, cz, 140, 0.16, 18, mats.asphalt);
      // White dashed runway centerline & threshold markers
      const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
      for (let rx = -60; rx <= 60; rx += 14) {
        addDecorBox(worldGroup, cx + rx, gy + 0.18, cz, 6.5, 0.04, 0.75, stripeMat);
      }
      for (const endX of [-66, 66]) {
        for (let rz = -6; rz <= 6; rz += 3) {
          addDecorBox(worldGroup, cx + endX, gy + 0.18, cz + rz, 4.5, 0.04, 1.2, stripeMat);
        }
      }

      // 2 huge enterable steel hangars on north apron
      addEnterableBuilding(cx - 34, cz - 24, 22, 7.6, 16, mats.darkSteel, mats.hazard, 0);
      addEnterableBuilding(cx + 30, cz - 24, 22, 7.6, 16, mats.darkSteel, mats.concrete, 0);

      // Air Traffic Control Tower
      const tx = cx + 4;
      const tz = cz - 26;
      addBox(worldGroup, tx, gy + 7.5, tz, 5.2, 15, 5.2, mats.concrete);
      addBox(worldGroup, tx, gy + 16.5, tz, 8.2, 3.0, 8.2, mats.glass, 0, false);
      addBox(worldGroup, tx, gy + 18.4, tz, 9.0, 0.8, 9.0, mats.darkSteel);

      // Aviation fuel silos
      for (const fx of [cx - 58, cx - 50]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 6.5, 16), mats.trim);
        tank.position.set(fx, gy + 3.25, cz - 22);
        tank.castShadow = true;
        tank.receiveShadow = true;
        worldGroup.add(tank);
        this.physicsManager.createStaticCylinder(fx, gy + 3.25, cz - 22, 3.25, 2.8);
      }
    }

    // =========================================================================
    // 3. MILITARY BASE — IRON FORT (152, -48)
    // =========================================================================
    {
      const cx = 152;
      const cz = -48;
      const gy = getTerrainHeight(cx, cz);
      this.obstructions.push({ x: cx, z: cz, r: 46 });

      // Concrete base apron
      addDecorBox(worldGroup, cx, gy + 0.06, cz, 56, 0.12, 52, mats.concrete);

      // Perimeter fortified concrete walls with open gates (West & South)
      addBox(worldGroup, cx, gy + 2.0, cz - 25, 56, 4.0, 1.0, mats.concrete);
      addBox(worldGroup, cx + 27.5, gy + 2.0, cz, 1.0, 4.0, 50, mats.concrete);
      // West wall split for main vehicle gate
      addBox(worldGroup, cx - 27.5, gy + 2.0, cz - 14, 1.0, 4.0, 22, mats.concrete);
      addBox(worldGroup, cx - 27.5, gy + 2.0, cz + 14, 1.0, 4.0, 22, mats.concrete);
      // South wall split
      addBox(worldGroup, cx - 14, gy + 2.0, cz + 25, 22, 4.0, 1.0, mats.concrete);
      addBox(worldGroup, cx + 14, gy + 2.0, cz + 25, 22, 4.0, 1.0, mats.concrete);

      // Corner guard towers
      for (const [ox, oz] of [[-25, -22], [25, -22], [25, 22]]) {
        addBox(worldGroup, cx + ox, gy + 4.5, cz + oz, 4.0, 9.0, 4.0, mats.darkSteel);
        addBox(worldGroup, cx + ox, gy + 9.4, cz + oz, 5.2, 0.6, 5.2, mats.hazard);
      }

      // 2 enterable military barracks + rotating radar tower
      addEnterableBuilding(cx - 10, cz - 10, 16, 4.5, 9, mats.concrete, mats.darkSteel, 0);
      addEnterableBuilding(cx + 12, cz + 8, 15, 4.5, 10, mats.darkSteel, mats.concrete, Math.PI * 0.5);

      const radarMast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 13, 10), mats.darkSteel);
      radarMast.position.set(cx + 14, gy + 6.5, cz - 12);
      radarMast.castShadow = true;
      worldGroup.add(radarMast);
      this.physicsManager.createStaticCylinder(cx + 14, gy + 6.5, cz - 12, 6.5, 0.85);
      const radarDish = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.4, 0.35), mats.trim);
      radarDish.position.set(cx + 14, gy + 13.4, cz - 12);
      worldGroup.add(radarDish);
      this._radarRotors.push(radarDish);
    }

    // =========================================================================
    // 4. INDUSTRIAL FACTORY — FOUNDRY WORKS (148, 108)
    // =========================================================================
    {
      const cx = 148;
      const cz = 108;
      const gy = getTerrainHeight(cx, cz);
      this.obstructions.push({ x: cx, z: cz, r: 42 });

      addDecorBox(worldGroup, cx, gy + 0.06, cz, 52, 0.12, 46, mats.asphalt);

      // Large enterable main factory hall
      addEnterableBuilding(cx, cz - 4, 24, 8.2, 16, mats.darkSteel, mats.concrete, 0);

      // Twin tall industrial smokestacks
      for (const sx of [cx + 18, cx + 23]) {
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.7, 24, 14), mats.concrete);
        stack.position.set(sx, gy + 12, cz - 12);
        stack.castShadow = true;
        worldGroup.add(stack);
        const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 2.5, 14), mats.hazard);
        stripe.position.set(sx, gy + 20.5, cz - 12);
        worldGroup.add(stripe);
        this.physicsManager.createStaticCylinder(sx, gy + 12, cz - 12, 12, 1.7);
      }

      // Steel storage silos
      for (const [sx, sz] of [[cx - 18, cz + 12], [cx - 10, cz + 12]]) {
        const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 10, 14), mats.trim);
        silo.position.set(sx, gy + 5.0, sz);
        silo.castShadow = true;
        worldGroup.add(silo);
        this.physicsManager.createStaticCylinder(sx, gy + 5.0, sz, 5.0, 2.6);
      }
    }

    // =========================================================================
    // 5. EXPANDED HARBOR — VEYRON HARBOR (14, 176)
    // =========================================================================
    if (!isDesert) {
      const cx = 14;
      const cz = 176;
      const gy = 1.9;
      this.obstructions.push({ x: cx, z: cz + 12, r: 34 });

      // Wide concrete quay & shipping piers extending into ocean
      addBox(worldGroup, cx, gy, cz, 46, 0.7, 14, mats.concrete);
      addBox(worldGroup, cx - 10, gy - 0.1, cz + 22, 7.5, 0.5, 32, mats.wood);
      addBox(worldGroup, cx + 14, gy - 0.1, cz + 24, 7.5, 0.5, 36, mats.wood);

      // Harbor gantry crane silhouette
      addBox(worldGroup, cx - 16, gy + 8, cz + 4, 1.2, 16, 1.2, mats.hazard);
      addBox(worldGroup, cx - 10, gy + 8, cz + 4, 1.2, 16, 1.2, mats.hazard);
      addBox(worldGroup, cx - 13, gy + 16.2, cz + 10, 7.5, 1.3, 22, mats.hazard);

      // Enterable harbor warehouse
      addEnterableBuilding(cx + 12, cz - 14, 16, 5.2, 10, mats.darkSteel, mats.hazard, 0);
    }

    // =========================================================================
    // 6. SMALL VILLAGES (PINE VILLAGE & VALLEY HAMLET)
    // =========================================================================
    {
      const villageClusters = [
        { cx: -78, cz: 124, homes: [[-8, -4, 0.15], [8, -2, -0.25], [-2, 12, Math.PI * 0.5], [14, 10, 0.08]] },
        { cx: 112, cz: -136, homes: [[-9, -6, 0.2], [7, -4, -0.15], [0, 10, 0.05]] },
      ];
      for (const v of villageClusters) {
        this.obstructions.push({ x: v.cx, z: v.cz, r: 28 });
        for (const [ox, oz, rot] of v.homes) {
          addEnterableBuilding(v.cx + ox, v.cz + oz, 8.2, 3.6, 6.8, villageWallMat, redRoofMat, rot);
        }
      }
    }

    // =========================================================================
    // 7. ABANDONED BUILDINGS — OLD RUINS (-142, 132)
    // =========================================================================
    {
      const cx = -142;
      const cz = 132;
      this.obstructions.push({ x: cx, z: cz, r: 30 });
      addEnterableBuilding(cx - 8, cz - 6, 10, 4.0, 9, ruinsMat, ruinsMat, 0.2);
      addEnterableBuilding(cx + 10, cz + 4, 11, 3.4, 8, ruinsMat, mats.concrete, -0.35);
      addEnterableBuilding(cx - 4, cz + 14, 9, 3.0, 8, ruinsMat, ruinsMat, 0.5);
    }

    // =========================================================================
    // 8. RIVER BRIDGES (3 driveable/walkable crossings on VEYRON_ISLAND)
    // =========================================================================
    if (!isDesert) {
      const bridges = [
        { x: -112, z: 77, w: 9, l: 28, yaw: 0.06 },   // West Bridge (City <-> Village/Ruins)
        { x: 12, z: 85, w: 10, l: 30, yaw: -0.05 },   // Central Bridge (Outpost <-> Harbor)
        { x: 148, z: 67, w: 9, l: 28, yaw: 0.08 },    // East Bridge (Military <-> Factory)
      ];
      for (const b of bridges) {
        const deckY = 3.2;
        this.obstructions.push({ x: b.x, z: b.z, r: 16 });
        addBox(worldGroup, b.x, deckY, b.z, b.w, 0.55, b.l, mats.asphalt, b.yaw);
        // Side safety railings
        const railOff = b.w * 0.5 - 0.25;
        const cos = Math.cos(b.yaw);
        const sin = Math.sin(b.yaw);
        addBox(worldGroup, b.x - railOff * cos, deckY + 0.72, b.z + railOff * sin, 0.35, 1.0, b.l, mats.darkSteel, b.yaw);
        addBox(worldGroup, b.x + railOff * cos, deckY + 0.72, b.z - railOff * sin, 0.35, 1.0, b.l, mats.darkSteel, b.yaw);
        // Support pillars descending into riverbed
        for (const dz of [-8, 8]) {
          addBox(worldGroup, b.x - 2.6 * cos + dz * sin, deckY - 3.6, b.z + 2.6 * sin + dz * cos, 1.1, 6.8, 1.1, mats.concrete);
          addBox(worldGroup, b.x + 2.6 * cos + dz * sin, deckY - 3.6, b.z - 2.6 * sin + dz * cos, 1.1, 6.8, 1.1, mats.concrete);
        }
        // Smooth approach ramps connecting bridge deck cleanly down to ground
        for (const dir of [-1, 1]) {
          const rz = b.z + dir * (b.l * 0.5 + 3.2);
          const ramp = addBox(worldGroup, b.x, deckY - 0.45, rz, b.w, 0.5, 7.2, mats.concrete, b.yaw);
          ramp.rotation.x = dir * 0.14;
        }
      }
    }

    // =========================================================================
    // 9. INSTANCED SHIPPING CONTAINERS (Harbor / Military / Factory)
    // =========================================================================
    {
      const spots = [
        [2, 174, 0], [8, 174, 0], [2, 178, Math.PI * 0.5],
        [-22, 176, 0], [-22, 180, 0],
        [136, -34, 0], [136, -38, 0], [164, -56, Math.PI * 0.5],
        [134, 118, 0], [134, 122, 0], [164, 114, Math.PI * 0.5],
      ];
      const cGeo = new THREE.BoxGeometry(2.6, 2.5, 6.2);
      const cMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.58,
        metalness: 0.36,
      });
      const inst = new THREE.InstancedMesh(cGeo, cMat, spots.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      const colors = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x3f6212];
      const dummy = new THREE.Object3D();
      for (let i = 0; i < spots.length; i += 1) {
        const [sx, sz, yaw] = spots[i];
        const sy = isDesert || sz < 160 ? getTerrainHeight(sx, sz) : 2.2;
        dummy.position.set(sx, sy + 1.25, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, new THREE.Color(colors[i % colors.length]));
        this.physicsManager.createStaticCuboid(sx, sy + 1.25, sz, 1.3, 1.25, 3.1, yaw);
      }
      worldGroup.add(inst);
    }

    // =========================================================================
    // 10. INSTANCED PARKED VEHICLES (City, Airfield, Military, Factory)
    // =========================================================================
    {
      const parked = [
        [-142, -4, 0.05], [-156, -20, Math.PI * 0.5], [-136, 4, -0.1],
        [-38, -166, 0.1], [22, -166, -0.08],
        [140, -48, 0], [160, -32, Math.PI * 0.5],
        [136, 94, 0.25], [162, 122, -0.2],
      ];
      const bodyGeo = new THREE.BoxGeometry(1.9, 0.9, 4.1);
      const cabinGeo = new THREE.BoxGeometry(1.7, 0.7, 2.2);
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.35 });
      const bInst = new THREE.InstancedMesh(bodyGeo, bodyMat, parked.length);
      const cInst = new THREE.InstancedMesh(cabinGeo, mats.glass, parked.length);
      bInst.castShadow = true;
      bInst.receiveShadow = true;
      const palette = [0x64748b, 0x7f1d1d, 0x365314, 0x1e3a5f, 0xd97706];
      const dummy = new THREE.Object3D();
      for (let i = 0; i < parked.length; i += 1) {
        const [vx, vz, yaw] = parked[i];
        const vy = getTerrainHeight(vx, vz);
        dummy.position.set(vx, vy + 0.65, vz);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        bInst.setMatrixAt(i, dummy.matrix);
        bInst.setColorAt(i, new THREE.Color(palette[i % palette.length]));
        dummy.position.set(vx, vy + 1.35, vz - 0.15);
        dummy.updateMatrix();
        cInst.setMatrixAt(i, dummy.matrix);
        this.physicsManager.createStaticCuboid(vx, vy + 0.85, vz, 0.95, 0.85, 2.05, yaw);
      }
      worldGroup.add(bInst, cInst);
    }

    // =========================================================================
    // 11. INSTANCED STREET LIGHTS & ROAD SIGNS (LOD Detail Group)
    // =========================================================================
    {
      const rand = seededRandom(77312);
      const lampSpots = [];
      for (let i = 0; i < Math.min(10, ROAD_SEGMENTS.length); i += 1) {
        const [ax, az, bx, bz] = ROAD_SEGMENTS[i];
        const dist = Math.hypot(bx - ax, bz - az);
        const steps = Math.max(1, Math.floor(dist / 34));
        const nx = -(bz - az) / Math.max(1, dist);
        const nz = (bx - ax) / Math.max(1, dist);
        for (let s = 1; s < steps; s += 1) {
          const t = s / steps;
          const side = s % 2 === 0 ? 1 : -1;
          const lx = ax + (bx - ax) * t + nx * 4.8 * side;
          const lz = az + (bz - az) * t + nz * 4.8 * side;
          const ly = getTerrainHeight(lx, lz);
          if (ly > 1.2) lampSpots.push({ x: lx, y: ly, z: lz });
        }
      }
      if (lampSpots.length > 0) {
        const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 6);
        const bulbGeo = new THREE.BoxGeometry(0.65, 0.16, 0.36);
        const poles = new THREE.InstancedMesh(poleGeo, mats.darkSteel, lampSpots.length);
        const bulbs = new THREE.InstancedMesh(bulbGeo, mats.emissiveAmber, lampSpots.length);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < lampSpots.length; i += 1) {
          const s = lampSpots[i];
          dummy.position.set(s.x, s.y + 3.1, s.z);
          dummy.rotation.set(0, rand() * Math.PI, 0);
          dummy.updateMatrix();
          poles.setMatrixAt(i, dummy.matrix);
          dummy.position.set(s.x, s.y + 6.2, s.z);
          dummy.updateMatrix();
          bulbs.setMatrixAt(i, dummy.matrix);
        }
        detailGroup.add(poles, bulbs);
      }

      // Open fields wooden fence lines (SE plain around 74, 44)
      const fenceSpots = [];
      for (let i = 0; i < 8; i += 1) {
        fenceSpots.push([56 + i * 5.2, 34, 0]);
        fenceSpots.push([56 + i * 5.2, 58, 0]);
      }
      const fGeo = new THREE.BoxGeometry(4.8, 0.9, 0.22);
      const fInst = new THREE.InstancedMesh(fGeo, mats.wood, fenceSpots.length);
      fInst.receiveShadow = true;
      const fDummy = new THREE.Object3D();
      for (let i = 0; i < fenceSpots.length; i += 1) {
        const [fx, fz, fyaw] = fenceSpots[i];
        const fy = getTerrainHeight(fx, fz);
        fDummy.position.set(fx, fy + 0.55, fz);
        fDummy.rotation.set(0, fyaw, 0);
        fDummy.updateMatrix();
        fInst.setMatrixAt(i, fDummy.matrix);
      }
      detailGroup.add(fInst);

      // Highway road signs at major intersections
      const signSpots = [[-36, 4], [48, -14], [-10, -140], [116, -42], [120, 96]];
      const sPostGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.8, 6);
      const sBoardGeo = new THREE.BoxGeometry(1.4, 0.85, 0.12);
      const sMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.5 });
      const posts = new THREE.InstancedMesh(sPostGeo, mats.darkSteel, signSpots.length);
      const boards = new THREE.InstancedMesh(sBoardGeo, sMat, signSpots.length);
      for (let i = 0; i < signSpots.length; i += 1) {
        const [sx, sz] = signSpots[i];
        const sy = getTerrainHeight(sx, sz);
        fDummy.position.set(sx, sy + 1.4, sz);
        fDummy.rotation.set(0, i * 0.8, 0);
        fDummy.updateMatrix();
        posts.setMatrixAt(i, fDummy.matrix);
        fDummy.position.set(sx, sy + 2.7, sz);
        fDummy.updateMatrix();
        boards.setMatrixAt(i, fDummy.matrix);
      }
      detailGroup.add(posts, boards);
    }
  }

  update(elapsedTime, cameraPos = null) {
    for (let i = 0; i < this._radarRotors.length; i += 1) {
      this._radarRotors[i].rotation.y = elapsedTime * 0.85;
    }
    // Lightweight distance-based LOD: keep detail clutter crisp near player
    if (cameraPos && this._lodDetails.length > 0) {
      const dist = Math.hypot(cameraPos.x, cameraPos.z);
      const showDetails = dist < 340;
      for (let i = 0; i < this._lodDetails.length; i += 1) {
        this._lodDetails[i].visible = showDetails;
      }
    }
  }

  dispose() {
    this._lodDetails = [];
    this._radarRotors = [];
  }
}
