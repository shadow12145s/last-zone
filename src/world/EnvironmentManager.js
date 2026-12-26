import * as THREE from 'three';
import {
  ISLAND_CONFIG,
  getActiveMapId,
  getRoadFactor,
  getTerrainHeight,
  getTerrainSlope,
  seededRandom,
} from './TerrainNoise.js';
import {
  getTerrainMaps,
  getConcreteMaps,
} from '../engine/ProceduralTextures.js';
import { getMaterialLibrary } from '../engine/MaterialLibrary.js';
import { WaterSystem } from './WaterSystem.js';
import { ExpandedWorldBuilder } from './ExpandedWorldBuilder.js';

/**
 * Builds and manages VEYRON ISLAND: terrain, ocean water, roads,
 * instanced vegetation and rocks, low-poly compounds, and matching Rapier colliders.
 */
export class EnvironmentManager {
  constructor(sceneManager, physicsManager, quality) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.quality = quality;

    this._root = new THREE.Group();
    this._root.name = 'VeyronIsland';
    this._waterMesh = null;
    this._waterSystem = null;
    this._expandedWorld = null;
    this._turbineRotors = [];
    this._buildingObstructions = [];
  }

  build() {
    this._buildingObstructions = [];
    this._turbineRotors = [];
    this.sceneManager.addWorldObject(this._root);

    this._buildTerrain();
    this._buildWater();
    this._buildCompounds();
    this._expandedWorld = new ExpandedWorldBuilder(this.physicsManager, this._buildingObstructions);
    this._expandedWorld.build(this._root);
    this._buildInstancedTrees();
    this._buildInstancedRocks();
    this._buildInstancedGrass();
    this._buildAmbientBirds();
    this.physicsManager.commitWorld();
  }

  _buildTerrain() {
    const { size, segments } = ISLAND_CONFIG;
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);

    const posAttr = geometry.attributes.position;
    const vertexCount = posAttr.count;
    const colors = new Float32Array(vertexCount * 3);

    const isDesert = getActiveMapId() === 'REDROCK_CANYON';
    const colDeepSand = new THREE.Color(isDesert ? 0xa35a38 : 0xc2a775);
    const colBeach = new THREE.Color(isDesert ? 0xd99b62 : 0xe2ca94);
    const colRoad = new THREE.Color(isDesert ? 0x6e5948 : 0x6b655e);
    const colGrassLow = new THREE.Color(isDesert ? 0xcf8048 : 0x4c7c3e);
    const colGrassHigh = new THREE.Color(isDesert ? 0xb55e38 : 0x618a43);
    const colRock = new THREE.Color(isDesert ? 0x8a3f2d : 0x70767d);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < vertexCount; i += 1) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const y = getTerrainHeight(x, z);
      posAttr.setY(i, y);

      const slope = getTerrainSlope(x, z);
      const road = getRoadFactor(x, z);

      if (y < -0.5) {
        tmpColor.copy(colDeepSand);
      } else if (y < 1.8) {
        tmpColor.copy(colBeach).lerp(colGrassLow, Math.max(0, (y - 1.0) / 0.8));
      } else if (slope > 0.42 || y > 18.5) {
        tmpColor.copy(colRock);
      } else {
        const elevT = Math.min(1, Math.max(0, (y - 2) / 14));
        tmpColor.copy(colGrassLow).lerp(colGrassHigh, elevT);
      }

      if (road > 0.05 && y > 0.9 && slope < 0.45) {
        tmpColor.lerp(colRoad, road * 0.85);
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const terrainMaps = getTerrainMaps();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: terrainMaps.map || null,
      normalMap: terrainMaps.normalMap || null,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: terrainMaps.roughnessMap || null,
      roughness: terrainMaps.roughnessMap ? 1.0 : 0.88,
      metalness: 0.04,
      envMapIntensity: 0.85,
    });

    // Batch B: Custom Terrain Splat-Map + Tri-Planar Cliff Strata + Wet Shoreline Shader
    const waterLvl = isDesert ? -0.6 : 0.0;
    material.customProgramCacheKey = () => `lz-terrain-splat-${isDesert ? 'desert' : 'island'}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWaterLvl = { value: waterLvl };
      shader.uniforms.uIsDesert = { value: isDesert ? 1.0 : 0.0 };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTerrainWorldPos;
          varying vec3 vTerrainWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uWaterLvl;
          uniform float uIsDesert;
          varying vec3 vTerrainWorldPos;
          varying vec3 vTerrainWorldNormal;
          float lzTHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float lzTNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(lzTHash(i), lzTHash(i + vec2(1.0, 0.0)), u.x),
              mix(lzTHash(i + vec2(0.0, 1.0)), lzTHash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 tn = normalize(vTerrainWorldNormal);
          float cliffMask = smoothstep(0.68, 0.38, tn.y);
          float macroN = lzTNoise(vTerrainWorldPos.xz * 0.045) * 0.6 + lzTNoise(vTerrainWorldPos.xz * 0.14) * 0.4;
          // Break up repeating ground tiling with subtle world-space organic tone variation
          diffuseColor.rgb *= mix(0.86, 1.14, macroN);
          // Tri-planar horizontal rock strata on steep cliffs (prevents stretched UVs)
          float strataX = lzTNoise(vec2(vTerrainWorldPos.z * 0.12, vTerrainWorldPos.y * 0.55));
          float strataZ = lzTNoise(vec2(vTerrainWorldPos.x * 0.12, vTerrainWorldPos.y * 0.55));
          float strata = mix(strataZ, strataX, abs(tn.x) / max(0.001, abs(tn.x) + abs(tn.z)));
          vec3 rockTone = uIsDesert > 0.5
            ? mix(vec3(0.42, 0.19, 0.13), vec3(0.68, 0.36, 0.24), strata)
            : mix(vec3(0.28, 0.30, 0.33), vec3(0.52, 0.55, 0.58), strata);
          diffuseColor.rgb = mix(diffuseColor.rgb, rockTone, cliffMask * 0.85);
          // Darken wet shoreline sand near water level
          float wetMask = (1.0 - smoothstep(uWaterLvl - 0.1, uWaterLvl + 0.72, vTerrainWorldPos.y)) * (1.0 - cliffMask);
          diffuseColor.rgb *= mix(1.0, 0.58, wetMask);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float wetRough = 1.0 - smoothstep(uWaterLvl - 0.1, uWaterLvl + 0.65, vTerrainWorldPos.y);
          roughnessFactor = mix(roughnessFactor, 0.22, wetRough * 0.82);`
        );
    };

    const terrainMesh = new THREE.Mesh(geometry, material);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    terrainMesh.name = 'VeyronTerrain';
    terrainMesh.updateMatrix();
    terrainMesh.matrixAutoUpdate = false;
    this._root.add(terrainMesh);

    // Rapier Heightfield (column-major: index = col * (nrows + 1) + row)
    const nrows = segments;
    const ncols = segments;
    const heights = new Float32Array((nrows + 1) * (ncols + 1));
    const half = size * 0.5;

    for (let col = 0; col <= ncols; col += 1) {
      const x = -half + (col / ncols) * size;
      for (let row = 0; row <= nrows; row += 1) {
        const z = -half + (row / nrows) * size;
        heights[col * (nrows + 1) + row] = getTerrainHeight(x, z);
      }
    }

    this.physicsManager.createHeightfieldCollider(nrows, ncols, heights, {
      x: size,
      y: 1,
      z: size,
    });
  }

  _buildWater() {
    this._waterSystem = new WaterSystem(this.quality);
    const water = this._waterSystem.build();
    this._root.add(water);
    this._waterMesh = water;
  }

  get buildingSystem() {
    return this._expandedWorld?.buildingSystem || null;
  }

  renderWaterReflection(renderer, scene, camera) {
    this._waterSystem?.renderReflection(renderer, scene, camera);
  }

  _buildCompounds() {
    const mats = getMaterialLibrary();
    const matConcrete = mats.concrete;
    const matDarkSteel = mats.darkSteel;
    const matAccentOrange = mats.hazard;
    const matWood = mats.wood;

    // Helper to add a box mesh + matching static Rapier cuboid collider
    const addBox = (parent, x, y, z, w, h, d, mat, yaw = 0) => {
      if (!this._compoundGeoCache) this._compoundGeoCache = new Map();
      const key = `${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}`;
      let geo = this._compoundGeoCache.get(key);
      if (!geo) {
        geo = new THREE.BoxGeometry(w, h, d);
        this._compoundGeoCache.set(key, geo);
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = h > 0.65 && w > 0.28 && d > 0.28;
      mesh.receiveShadow = true;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);

      this.physicsManager.createStaticCuboid(x, y, z, w * 0.5, h * 0.5, d * 0.5, yaw);
      return mesh;
    };

    const compoundGroup = new THREE.Group();
    compoundGroup.name = 'TacticalCompounds';
    this._root.add(compoundGroup);

    // 1. Central Outpost (near spawn clearing: center at x=0, z=10, ground y=7.2)
    {
      const gx = 0;
      const gz = 10;
      const gy = getTerrainHeight(gx, gz);
      this._buildingObstructions.push({ x: gx, z: gz, r: 14 });

      // Concrete foundation pad
      addBox(compoundGroup, gx, gy + 0.15, gz, 12, 0.3, 10, matConcrete);
      // Corner pillars
      addBox(compoundGroup, gx - 5.2, gy + 2.0, gz - 4.2, 0.8, 3.6, 0.8, matDarkSteel);
      addBox(compoundGroup, gx + 5.2, gy + 2.0, gz - 4.2, 0.8, 3.6, 0.8, matDarkSteel);
      addBox(compoundGroup, gx - 5.2, gy + 2.0, gz + 4.2, 0.8, 3.6, 0.8, matDarkSteel);
      addBox(compoundGroup, gx + 5.2, gy + 2.0, gz + 4.2, 0.8, 3.6, 0.8, matDarkSteel);
      // Back & side tactical walls (open front doorway toward spawn!)
      addBox(compoundGroup, gx, gy + 1.8, gz - 4.4, 9.6, 3.2, 0.5, matConcrete);
      addBox(compoundGroup, gx - 5.4, gy + 1.4, gz, 0.5, 2.4, 7.6, matConcrete);
      addBox(compoundGroup, gx + 5.4, gy + 1.4, gz, 0.5, 2.4, 7.6, matConcrete);
      // Roof deck
      addBox(compoundGroup, gx, gy + 3.9, gz, 12.6, 0.4, 10.6, matDarkSteel);
      // Stepped ramp up to roof deck on east side
      for (let s = 0; s < 8; s += 1) {
        const stepY = gy + 0.3 + s * 0.46;
        const stepX = gx + 9.2 - s * 0.55;
        addBox(compoundGroup, stepX, stepY, gz + 3.2, 0.65, 0.46, 2.2, matAccentOrange);
      }
      // Cover crates in courtyard
      addBox(compoundGroup, gx - 2.4, gy + 0.85, gz + 1.2, 1.3, 1.1, 1.3, matAccentOrange, 0.2);
      addBox(compoundGroup, gx + 2.5, gy + 0.75, gz - 1.5, 1.4, 0.9, 1.1, matWood, -0.35);
    }

    // 2. East Warehouse (x=56, z=-8, ground y=5.8)
    {
      const gx = 56;
      const gz = -8;
      const gy = getTerrainHeight(gx, gz);
      this._buildingObstructions.push({ x: gx, z: gz, r: 15 });

      addBox(compoundGroup, gx, gy + 0.2, gz, 14, 0.4, 18, matConcrete);
      // Side walls
      addBox(compoundGroup, gx - 6.6, gy + 2.6, gz, 0.6, 4.4, 17.6, matDarkSteel);
      addBox(compoundGroup, gx + 6.6, gy + 2.6, gz, 0.6, 4.4, 17.6, matDarkSteel);
      // Rear wall with side entrance gap
      addBox(compoundGroup, gx - 3.6, gy + 2.6, gz - 8.6, 5.4, 4.4, 0.6, matDarkSteel);
      addBox(compoundGroup, gx + 3.6, gy + 2.6, gz - 8.6, 5.4, 4.4, 0.6, matDarkSteel);
      // Roof
      addBox(compoundGroup, gx, gy + 5.0, gz, 14.8, 0.5, 18.8, matAccentOrange);
      // Shipping containers inside/outside
      addBox(compoundGroup, gx - 2.8, gy + 1.55, gz - 2.5, 2.5, 2.3, 5.4, matAccentOrange);
      addBox(compoundGroup, gx + 3.0, gy + 1.55, gz + 3.0, 2.5, 2.3, 5.2, matWood, 0.15);
    }

    // 3. North Signal Watchtower (x=-38, z=-60, ground y=10.6)
    {
      const gx = -38;
      const gz = -60;
      const gy = getTerrainHeight(gx, gz);
      this._buildingObstructions.push({ x: gx, z: gz, r: 12 });

      addBox(compoundGroup, gx, gy + 0.2, gz, 9, 0.4, 9, matConcrete);
      // 4 tall tower legs
      addBox(compoundGroup, gx - 2.4, gy + 3.2, gz - 2.4, 0.6, 5.8, 0.6, matDarkSteel);
      addBox(compoundGroup, gx + 2.4, gy + 3.2, gz - 2.4, 0.6, 5.8, 0.6, matDarkSteel);
      addBox(compoundGroup, gx - 2.4, gy + 3.2, gz + 2.4, 0.6, 5.8, 0.6, matDarkSteel);
      addBox(compoundGroup, gx + 2.4, gy + 3.2, gz + 2.4, 0.6, 5.8, 0.6, matDarkSteel);
      // Elevated platform
      addBox(compoundGroup, gx, gy + 6.2, gz, 6.4, 0.4, 6.4, matWood);
      // Parapet rails (low cover walls)
      addBox(compoundGroup, gx, gy + 6.9, gz - 3.0, 6.4, 1.0, 0.3, matDarkSteel);
      addBox(compoundGroup, gx - 3.0, gy + 6.9, gz, 0.3, 1.0, 6.0, matDarkSteel);
      addBox(compoundGroup, gx + 3.0, gy + 6.9, gz, 0.3, 1.0, 6.0, matDarkSteel);
      // Roof canopy + antenna spire
      addBox(compoundGroup, gx, gy + 9.4, gz, 6.8, 0.35, 6.8, matAccentOrange);
      addBox(compoundGroup, gx, gy + 12.2, gz, 0.25, 5.2, 0.25, matDarkSteel);
      // Climbable steps to platform
      for (let s = 0; s < 13; s += 1) {
        addBox(
          compoundGroup,
          gx + 6.2 - s * 0.45,
          gy + 0.4 + s * 0.46,
          gz + 1.8,
          0.55,
          0.42,
          1.8,
          matWood
        );
      }
    }

    // 4. West Bunker (x=-72, z=34, ground y=6.4)
    {
      const gx = -72;
      const gz = 34;
      const gy = getTerrainHeight(gx, gz);
      this._buildingObstructions.push({ x: gx, z: gz, r: 12 });

      addBox(compoundGroup, gx, gy + 0.2, gz, 10, 0.4, 10, matConcrete);
      addBox(compoundGroup, gx, gy + 1.6, gz - 4.4, 9.2, 2.6, 0.8, matConcrete);
      addBox(compoundGroup, gx - 4.4, gy + 1.6, gz, 0.8, 2.6, 8.8, matConcrete);
      addBox(compoundGroup, gx + 4.4, gy + 1.6, gz, 0.8, 2.6, 8.8, matConcrete);
      addBox(compoundGroup, gx, gy + 3.2, gz, 10.6, 0.7, 10.6, matConcrete);
      addBox(compoundGroup, gx + 5.8, gy + 0.7, gz + 3.2, 1.4, 1.0, 2.4, matWood, 0.25);
    }

    // 5. Harbor & Bridges are now built by ExpandedWorldBuilder across the 640x640 river & bay!

    // 7. Waiting Plaza Dome Outpost + Road Lantern Bollards (x=14, z=4)
    {
      const dx = 14;
      const dz = 4;
      const dy = getTerrainHeight(dx, dz);
      this._buildingObstructions.push({ x: dx, z: dz, r: 10 });

      const domeBody = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.5, 3.0, 14),
        matConcrete
      );
      domeBody.position.set(dx, dy + 1.5, dz);
      domeBody.castShadow = true;
      domeBody.receiveShadow = true;
      compoundGroup.add(domeBody);

      const domeRoof = new THREE.Mesh(
        new THREE.SphereGeometry(4.35, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
        matDarkSteel
      );
      domeRoof.position.set(dx, dy + 2.95, dz);
      domeRoof.castShadow = true;
      compoundGroup.add(domeRoof);

      const portalGlow = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 2.2, 0.35),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      portalGlow.position.set(dx, dy + 1.2, dz + 4.25);
      compoundGroup.add(portalGlow);

      this.physicsManager.createStaticCylinder(dx, dy + 2.0, dz, 2.0, 4.3);

      // Glowing road lantern bollards along staging plaza
      const lanternMat = new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: 0xf97316,
        emissiveIntensity: 0.9,
      });
      const bollardCoords = [
        [7, 10],
        [21, 10],
        [8, 19],
        [20, 19],
      ];
      for (let i = 0; i < bollardCoords.length; i += 1) {
        const [lx, lz] = bollardCoords[i];
        const ly = getTerrainHeight(lx, lz);
        const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 0.45), lanternMat);
        bollard.position.set(lx, ly + 0.38, lz);
        compoundGroup.add(bollard);
      }
    }

    // 8. Spinning Ridge Wind Turbine (x=42, z=-6)
    {
      const tx = 42;
      const tz = -6;
      const ty = getTerrainHeight(tx, tz);
      this._buildingObstructions.push({ x: tx, z: tz, r: 7 });

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.65, 16, 10), matConcrete);
      mast.position.set(tx, ty + 8.0, tz);
      mast.castShadow = true;
      compoundGroup.add(mast);
      this.physicsManager.createStaticCylinder(tx, ty + 8.0, tz, 8.0, 0.65);

      const hub = new THREE.Group();
      hub.position.set(tx, ty + 15.8, tz + 0.55);
      const bladeGeo = new THREE.BoxGeometry(0.38, 5.4, 0.14);
      for (let b = 0; b < 3; b += 1) {
        const bladeHolder = new THREE.Group();
        bladeHolder.rotation.z = (b * Math.PI * 2) / 3;
        const blade = new THREE.Mesh(bladeGeo, matConcrete);
        blade.position.y = 2.7;
        bladeHolder.add(blade);
        hub.add(bladeHolder);
      }
      compoundGroup.add(hub);
      this._turbineRotors.push(hub);
    }

    // 9. Red-Roof Village Cottages along valley roads
    {
      const redRoofMat = new THREE.MeshStandardMaterial({ color: 0xb44332, roughness: 0.85, flatShading: true });
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.9, flatShading: true });
      const villages = [
        [-46, -18, 0.3],
        [-24, 56, -0.4],
      ];
      for (let i = 0; i < villages.length; i += 1) {
        const [vx, vz, rot] = villages[i];
        const vy = getTerrainHeight(vx, vz);
        this._buildingObstructions.push({ x: vx, z: vz, r: 9 });
        addBox(compoundGroup, vx, vy + 1.8, vz, 6.2, 3.6, 5.2, wallMat, rot);
        addBox(compoundGroup, vx, vy + 4.1, vz, 6.9, 1.1, 5.9, redRoofMat, rot);
      }
    }

    // 10. Roadside Highway Billboards overlooking coast
    {
      const boardFaceMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, flatShading: true });
      const boards = [
        [-18, 28, 0.55],
        [48, 38, -0.65],
      ];
      for (let i = 0; i < boards.length; i += 1) {
        const [bx, bz, rot] = boards[i];
        const by = getTerrainHeight(bx, bz);
        addBox(compoundGroup, bx - 1.6, by + 2.4, bz, 0.3, 4.8, 0.3, matDarkSteel, rot);
        addBox(compoundGroup, bx + 1.6, by + 2.4, bz, 0.3, 4.8, 0.3, matDarkSteel, rot);
        addBox(compoundGroup, bx, by + 4.4, bz, 6.2, 2.8, 0.28, boardFaceMat, rot);
      }
    }

    // 11. Tactical Sandbag Barricades, Jersey Barriers & Floodlight Masts (world detail kit)
    {
      const barrierPositions = [
        [20, 22, 0.4],
        [10, 24, -0.35],
        [-8, 16, 0.15],
        [32, 8, -0.6],
        [46, -16, 0.1],
      ];
      for (const [bx, bz, rot] of barrierPositions) {
        const by = getTerrainHeight(bx, bz);
        addBox(compoundGroup, bx, by + 0.45, bz, 2.8, 0.9, 0.55, matConcrete, rot);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.16, 0.58), matAccentOrange);
        cap.position.set(bx, by + 0.92, bz);
        cap.rotation.y = rot;
        compoundGroup.add(cap);
      }

      // Tall tactical floodlight masts framing the spawn/vehicle plaza
      const mastCoords = [
        [26, 12],
        [4, 24],
        [52, 4],
      ];
      for (const [mx, mz] of mastCoords) {
        const my = getTerrainHeight(mx, mz);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 7.2, 6), matDarkSteel);
        pole.position.set(mx, my + 3.6, mz);
        pole.castShadow = true;
        const head = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 0.45), matDarkSteel);
        head.position.set(mx, my + 7.2, mz);
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.28), mats.emissiveAmber);
        bulb.position.set(mx, my + 7.05, mz);
        compoundGroup.add(pole, head, bulb);
      }
    }
  }

  _buildInstancedTrees() {
    const rand = seededRandom(20261225);
    const pineTransforms = [];
    const palmTransforms = [];

    const maxAttempts = 2200;
    for (let i = 0; i < maxAttempts && pineTransforms.length + palmTransforms.length < 420; i += 1) {
      const x = (rand() * 2 - 1) * 268;
      const z = (rand() * 2 - 1) * 268;
      const y = getTerrainHeight(x, z);
      const slope = getTerrainSlope(x, z);
      const road = getRoadFactor(x, z);

      if (y < 0.7 || slope > 0.42 || road > 0.25) continue;

      let blocked = false;
      for (let b = 0; b < this._buildingObstructions.length; b += 1) {
        const ob = this._buildingObstructions[b];
        if (Math.hypot(x - ob.x, z - ob.z) < ob.r) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const scale = 0.85 + rand() * 0.65;
      const rotY = rand() * Math.PI * 2;

      if (y < 2.6) {
        palmTransforms.push({ x, y, z, scale, rotY });
      } else {
        pineTransforms.push({ x, y, z, scale, rotY });
      }
    }

    const dummy = new THREE.Object3D();

    // Pine Trees (Instanced trunks + 2 foliage cones)
    if (pineTransforms.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 6);
      const trunkMat = new THREE.MeshStandardMaterial({
        color: 0x5c4028,
        roughness: 0.95,
        flatShading: true,
      });
      const coneLowGeo = new THREE.ConeGeometry(1.7, 3.2, 6);
      const coneHighGeo = new THREE.ConeGeometry(1.25, 2.6, 6);
      const foliageMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        flatShading: true,
      });
      const foliagePalette = getActiveMapId() === 'REDROCK_CANYON'
        ? [
            new THREE.Color(0x4f7842),
            new THREE.Color(0x63894c),
            new THREE.Color(0x3f6938),
          ]
        : [
            new THREE.Color(0x2f6336),
            new THREE.Color(0x4f7736),
            new THREE.Color(0x9a5c38),
          ];

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineTransforms.length);
      const conesLow = new THREE.InstancedMesh(coneLowGeo, foliageMat, pineTransforms.length);
      const conesHigh = new THREE.InstancedMesh(coneHighGeo, foliageMat, pineTransforms.length);

      trunks.castShadow = true;
      trunks.receiveShadow = true;
      conesLow.castShadow = true;
      conesLow.receiveShadow = true;
      conesHigh.castShadow = true;

      for (let i = 0; i < pineTransforms.length; i += 1) {
        const t = pineTransforms[i];
        const c = foliagePalette[i % foliagePalette.length];
        conesLow.setColorAt(i, c);
        conesHigh.setColorAt(i, c);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.setScalar(t.scale);

        dummy.position.set(t.x, t.y + 1.2 * t.scale, t.z);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 3.2 * t.scale, t.z);
        dummy.updateMatrix();
        conesLow.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, t.y + 4.9 * t.scale, t.z);
        dummy.updateMatrix();
        conesHigh.setMatrixAt(i, dummy.matrix);

        this.physicsManager.createStaticCylinder(
          t.x,
          t.y + 1.4 * t.scale,
          t.z,
          1.4 * t.scale,
          0.35 * t.scale
        );
      }

      this._root.add(trunks, conesLow, conesHigh);
    }

    // Coastal Palm Trees
    if (palmTransforms.length > 0) {
      const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 4.2, 6);
      const palmTrunkMat = new THREE.MeshStandardMaterial({
        color: 0x7b5d40,
        roughness: 0.92,
        flatShading: true,
      });
      const palmCrownGeo = new THREE.ConeGeometry(2.2, 1.3, 6);
      const palmCrownMat = new THREE.MeshStandardMaterial({
        color: 0x4b8f3c,
        roughness: 0.85,
        flatShading: true,
      });

      const trunks = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmTransforms.length);
      const crowns = new THREE.InstancedMesh(palmCrownGeo, palmCrownMat, palmTransforms.length);
      trunks.castShadow = true;
      crowns.castShadow = true;

      for (let i = 0; i < palmTransforms.length; i += 1) {
        const t = palmTransforms[i];
        dummy.rotation.set(0.08, t.rotY, 0.05);
        dummy.scale.setScalar(t.scale);
        dummy.position.set(t.x, t.y + 2.0 * t.scale, t.z);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.rotation.set(0, t.rotY, 0);
        dummy.position.set(t.x + 0.15 * t.scale, t.y + 4.2 * t.scale, t.z);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);

        this.physicsManager.createStaticCylinder(
          t.x,
          t.y + 2.0 * t.scale,
          t.z,
          2.0 * t.scale,
          0.32 * t.scale
        );
      }

      this._root.add(trunks, crowns);
    }
  }

  _buildInstancedRocks() {
    const rand = seededRandom(88421);
    const rocks = [];

    for (let i = 0; i < 1100 && rocks.length < 170; i += 1) {
      const x = (rand() * 2 - 1) * 265;
      const z = (rand() * 2 - 1) * 265;
      const y = getTerrainHeight(x, z);
      const road = getRoadFactor(x, z);

      if (y < 0.2 || road > 0.2) continue;

      let blocked = false;
      for (let b = 0; b < this._buildingObstructions.length; b += 1) {
        const ob = this._buildingObstructions[b];
        if (Math.hypot(x - ob.x, z - ob.z) < ob.r) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const radius = 0.7 + rand() * 1.6;
      rocks.push({
        x,
        y: y + radius * 0.35,
        z,
        radius,
        sx: radius * (0.85 + rand() * 0.4),
        sy: radius * (0.65 + rand() * 0.45),
        sz: radius * (0.85 + rand() * 0.4),
        rx: rand() * Math.PI,
        ry: rand() * Math.PI,
      });
    }

    if (rocks.length === 0) return;

    const rockMaps = getConcreteMaps();
    const rockGeo = new THREE.DodecahedronGeometry(1, 1);
    const rockMat = new THREE.MeshStandardMaterial({
      color: getActiveMapId() === 'REDROCK_CANYON' ? 0xa34d34 : 0x6f7780,
      normalMap: rockMaps.normalMap || null,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: rockMaps.roughnessMap || null,
      roughness: rockMaps.roughnessMap ? 1.0 : 0.92,
      metalness: 0.04,
      envMapIntensity: 0.78,
    });

    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < rocks.length; i += 1) {
      const r = rocks[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, 0);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(i, dummy.matrix);

      this.physicsManager.createStaticBall(r.x, r.y, r.z, r.radius * 0.88);
    }

    this._root.add(rockMesh);
  }

  _buildInstancedGrass() {
    const rand = seededRandom(33901);
    const tufts = [];
    for (let i = 0; i < 1000 && tufts.length < 320; i += 1) {
      const x = (rand() * 2 - 1) * 250;
      const z = (rand() * 2 - 1) * 250;
      const y = getTerrainHeight(x, z);
      const road = getRoadFactor(x, z);
      if (y < 1.2 || y > 17.5 || road > 0.18) continue;
      tufts.push({ x, y, z, s: 0.7 + rand() * 0.9, r: rand() * Math.PI });
    }
    if (tufts.length === 0) return;

    const geo = new THREE.ConeGeometry(0.42, 0.95, 5);
    const isDesert = getActiveMapId() === 'REDROCK_CANYON';
    const mat = new THREE.MeshStandardMaterial({
      color: isDesert ? 0x9c8b4e : 0x4d8a3a,
      roughness: 0.92,
      flatShading: true,
    });
    // Zero-cost vertex wind-sway shader (per shader-cookbook.md)
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             float wPhase = instanceMatrix[3].x + instanceMatrix[3].z;
           #else
             float wPhase = 0.0;
           #endif
           float wH = max(position.y + 0.45, 0.0);
           transformed.x += sin(uTime * 1.9 + wPhase) * 0.1 * wH;
           transformed.z += cos(uTime * 1.4 + wPhase) * 0.06 * wH;`
        );
    };
    mat.customProgramCacheKey = () => 'lz-grass-wind-sway';
    this._grassMat = mat;
    const inst = new THREE.InstancedMesh(geo, mat, tufts.length);
    inst.castShadow = false;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < tufts.length; i += 1) {
      const t = tufts[i];
      dummy.position.set(t.x, t.y + 0.35 * t.s, t.z);
      dummy.rotation.set(0.08, t.r, 0.05);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    this._root.add(inst);
  }

  _buildAmbientBirds() {
    const birdGeo = new THREE.ConeGeometry(0.28, 1.15, 3);
    birdGeo.rotateX(Math.PI * 0.5);
    birdGeo.scale(2.8, 0.22, 0.9);
    const birdMat = new THREE.MeshBasicMaterial({
      color: getActiveMapId() === 'REDROCK_CANYON' ? 0x451a03 : 0xf1f5f9,
    });
    const count = 14;
    const mesh = new THREE.InstancedMesh(birdGeo, birdMat, count);
    mesh.frustumCulled = false;
    this._birds = [];
    for (let i = 0; i < count; i += 1) {
      this._birds.push({
        radius: 34 + (i % 5) * 14,
        speed: 0.12 + (i % 4) * 0.04,
        phase: (i / count) * Math.PI * 2,
        height: 28 + (i % 4) * 7,
      });
    }
    this._birdMesh = mesh;
    this._birdDummy = new THREE.Object3D();
    this._root.add(mesh);
  }

  update(elapsedTime, cameraPos = null) {
    this._expandedWorld?.update(elapsedTime, cameraPos);
    if (this._grassMat?.userData?.shader?.uniforms?.uTime) {
      this._grassMat.userData.shader.uniforms.uTime.value = elapsedTime;
    }
    if (this._birdMesh && this._birds) {
      for (let i = 0; i < this._birds.length; i += 1) {
        const b = this._birds[i];
        const a = b.phase + elapsedTime * b.speed;
        const x = Math.cos(a) * b.radius;
        const z = Math.sin(a) * b.radius;
        const y = b.height + Math.sin(elapsedTime * 1.6 + b.phase) * 1.4;
        this._birdDummy.position.set(x, y, z);
        this._birdDummy.rotation.set(0, -a, Math.sin(elapsedTime * 5 + i) * 0.22);
        this._birdDummy.updateMatrix();
        this._birdMesh.setMatrixAt(i, this._birdDummy.matrix);
      }
      this._birdMesh.instanceMatrix.needsUpdate = true;
    }
    if (this._waterSystem) {
      this._waterSystem.update(elapsedTime);
    }
    for (let i = 0; i < this._turbineRotors.length; i += 1) {
      this._turbineRotors[i].rotation.z = elapsedTime * 1.35;
    }
  }

  dispose() {
    this._expandedWorld?.dispose();
    this._expandedWorld = null;
    if (this._compoundGeoCache) {
      for (const geo of this._compoundGeoCache.values()) geo.dispose();
      this._compoundGeoCache.clear();
      this._compoundGeoCache = null;
    }
    this._waterSystem?.dispose();
    this._waterSystem = null;
    this._waterMesh = null;
    this._grassMat = null;
    this._birdMesh = null;
    this._birds = null;
    this._turbineRotors = [];
    this._buildingObstructions = [];
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
