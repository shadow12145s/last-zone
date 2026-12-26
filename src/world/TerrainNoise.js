/**
 * Deterministic procedural terrain height and biome helpers for LAST ZONE maps:
 * - VEYRON_ISLAND: Coastal tropical-pine Battle Royale island
 * - REDROCK_CANYON: Arid terracotta canyon mesas, desert oasis, and solar outpost
 * Shared identically by visual mesh generation and Rapier Heightfield physics.
 */

export const MAP_DEFS = Object.freeze({
  VEYRON_ISLAND: {
    id: 'VEYRON_ISLAND',
    name: 'VEYRON ISLAND',
    shortName: 'VEYRON',
    theme: 'ISLAND',
    waterLevel: 0,
    spawnX: 0,
    spawnZ: 26,
    desc: 'Coastal pine island with harbor, watchtower, village & bay.',
  },
  REDROCK_CANYON: {
    id: 'REDROCK_CANYON',
    name: 'REDROCK CANYON',
    shortName: 'REDROCK',
    theme: 'DESERT',
    waterLevel: -0.6,
    spawnX: 0,
    spawnZ: 24,
    desc: 'Golden sandstone mesas, oasis basin, solar relay & canyon outposts.',
  },
});

export const MAP_IDS = Object.freeze(Object.keys(MAP_DEFS));

let _activeMapId = 'VEYRON_ISLAND';

export function setActiveMap(mapId) {
  _activeMapId = MAP_DEFS[mapId] ? mapId : 'VEYRON_ISLAND';
  return _activeMapId;
}

export function getActiveMapId() {
  return _activeMapId;
}

export function getActiveMapDef() {
  return MAP_DEFS[_activeMapId] || MAP_DEFS.VEYRON_ISLAND;
}

export const ISLAND_CONFIG = Object.freeze({
  size: 640,
  segments: 128,
  waterLevel: 0,
  spawnX: 0,
  spawnZ: 26,
});

function hash2D(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;

  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * (valueNoise2D(x * frequency, z * frequency) * 2 - 1);
    frequency *= 2.04;
    amplitude *= 0.48;
  }

  return value;
}

/**
 * Computes distance from a 2D point to a line segment (for roads).
 */
export function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (apx * abx + apz * abz) / lenSq)) : 0;
  const dx = px - (ax + abx * t);
  const dz = pz - (az + abz * t);
  return Math.hypot(dx, dz);
}

export const RIVER_SEGMENTS = Object.freeze([
  [-235, 74, -108, 78],
  [-108, 78, 12, 85],
  [12, 85, 148, 67],
  [148, 67, 250, 52],
]);

export function getRiverDistance(x, z) {
  let minDist = Infinity;
  for (let i = 0; i < RIVER_SEGMENTS.length; i += 1) {
    const [ax, az, bx, bz] = RIVER_SEGMENTS[i];
    const d = distToSegment(x, z, ax, az, bx, bz);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export const ROAD_SEGMENTS = Object.freeze([
  // Inner core roads (preserved for existing tactical flow)
  [0, 10, 56, -8],
  [0, 10, 12, 85],
  [0, 10, -38, -60],
  [56, -8, -38, -60],
  [12, 85, -72, 34],
  [-72, 34, -38, -60],
  // Expanded island highway network
  [0, 10, -148, -12],        // Outpost -> Metro City
  [-148, -12, -10, -178],    // Metro City -> Skyline Airfield
  [-10, -178, 112, -136],    // Airfield -> Valley Hamlet
  [112, -136, 152, -48],     // Valley Hamlet -> Iron Fort Military Base
  [56, -8, 152, -48],        // East Warehouse -> Military Base
  [152, -48, 148, 108],      // Military Base -> Foundry Works (East Bridge)
  [148, 108, 14, 176],       // Foundry Works -> Veyron Harbor
  [12, 85, 14, 176],         // Central Bridge -> Veyron Harbor
  [14, 176, -78, 124],       // Harbor -> Pine Village
  [-78, 124, -142, 132],     // Pine Village -> Old Ruins
  [-142, 132, -148, -12],    // Old Ruins -> Metro City (West Bridge)
  [-38, -60, -10, -178],     // Watchtower -> Skyline Airfield
  [56, -8, 112, -136],       // Warehouse -> Valley Hamlet
]);

export function getRoadFactor(x, z) {
  const segs = _activeMapId === 'REDROCK_CANYON' ? CANYON_ROADS : ROAD_SEGMENTS;
  let minDist = Infinity;
  for (let i = 0; i < segs.length; i += 1) {
    const [ax, az, bx, bz] = segs[i];
    const d = distToSegment(x, z, ax, az, bx, bz);
    if (d < minDist) minDist = d;
  }
  return 1 - smoothstep(2.6, 5.8, minDist);
}

const CANYON_ROADS = Object.freeze([
  [0, 10, 58, -10],
  [0, 10, -56, -24],
  [0, 10, 6, 86],
  [58, -10, 22, -74],
  [-56, -24, 22, -74],
  [6, 86, -64, 42],
  [0, 10, -148, -12],
  [-148, -12, -10, -178],
  [-10, -178, 152, -48],
  [58, -10, 152, -48],
  [152, -48, 148, 108],
  [148, 108, 6, 86],
]);

/**
 * Returns the exact terrain height of the active map at world (x, z).
 */
export function getTerrainHeight(x, z) {
  if (_activeMapId === 'REDROCK_CANYON') {
    return _getRedrockHeight(x, z);
  }
  return _getVeyronHeight(x, z);
}

function _getRedrockHeight(x, z) {
  const dist = Math.hypot(x, z);
  const edgeMask = 1 - smoothstep(218, 294, dist + fbm(x * 0.008 + 7.2, z * 0.008 - 2.4, 2) * 26);

  // Rolling desert dunes across expanded 640x640 canyon basin
  const dunes = fbm(x * 0.01, z * 0.01, 4) * 9.5;
  const ripple = Math.sin(x * 0.065 + z * 0.04) * 0.55;

  // Stepped flat-topped sandstone mesas around perimeter
  const mesaNW = smoothstep(72, 30, Math.hypot(x + 150, z + 140)) * 24.0;
  const mesaNE = smoothstep(68, 30, Math.hypot(x - 165, z + 135)) * 22.0;
  const mesaSW = smoothstep(62, 26, Math.hypot(x + 170, z - 120)) * 18.0;
  const mesaSE = smoothstep(58, 24, Math.hypot(x - 180, z - 140)) * 16.5;
  const mesaRaw = Math.max(mesaNW, mesaNE, mesaSW, mesaSE);
  const mesaTerraced = Math.floor(mesaRaw / 4.0) * 4.0 + smoothstep(0.15, 0.85, (mesaRaw % 4.0) / 4.0) * 4.0;

  // Oasis water basin (south-east valley)
  const oasisDist = Math.hypot(x - 42, z - 66);
  const oasisCut = Math.max(0, 1 - oasisDist / 34) * 7.2;

  // Deep canyon gorge bisecting north
  const gorgeDist = distToSegment(x, z, -36, -16, -2, -125);
  const gorgeCut = (1 - smoothstep(5, 18, gorgeDist)) * 4.8;

  let height = (5.2 + dunes + ripple + mesaTerraced - oasisCut - gorgeCut) * edgeMask + 26.0 * (1 - edgeMask) * 0.65;

  // Flatten tactical outpost pads so all POIs sit flush
  const pads = [
    { x: 0, z: 16, r: 24, h: 5.2 },
    { x: 58, z: -10, r: 18, h: 6.4 },
    { x: -56, z: -24, r: 16, h: 5.6 },
    { x: 22, z: -74, r: 18, h: 7.4 },
    { x: -64, z: 42, r: 16, h: 5.8 },
    { x: 6, z: 86, r: 16, h: 4.5 },
    { x: -148, z: -12, r: 46, h: 6.0 },   // Redrock Town
    { x: -10, z: -178, r: 74, h: 7.6 },   // Canyon Airfield Strip
    { x: 152, z: -48, r: 44, h: 7.2 },    // Outlaw Fort
    { x: 148, z: 108, r: 40, h: 5.6 },    // Ore Refinery
  ];
  for (let i = 0; i < pads.length; i += 1) {
    const p = pads[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    if (pd < p.r) {
      const blend = 1 - smoothstep(p.r * 0.58, p.r, pd);
      height = height * (1 - blend) + p.h * blend;
    }
  }
  return height;
}

function _getVeyronHeight(x, z) {
  const dist = Math.hypot(x, z);
  const coastWarp = fbm(x * 0.0085 + 3.1, z * 0.0085 - 1.7, 3) * 32;
  const effectiveRadius = dist + coastWarp;

  // Expanded 640x640 island mask: solid land out to ~240m, drops cleanly into ocean by 296m
  const islandMask = 1 - smoothstep(218, 294, effectiveRadius);

  // Broad hills + fine surface relief
  const broadHills = fbm(x * 0.0075, z * 0.0075, 4) * 11.5;
  const detail = fbm(x * 0.032 + 11.4, z * 0.032 - 6.2, 2) * 1.5;

  // Dramatic peripheral mountains & ridges (NW alpine range, NE summit, SW bluffs)
  const peakNW = Math.max(0, 1 - Math.hypot(x + 178, z + 158) / 76) ** 1.55 * 29.0;
  const peakNE = Math.max(0, 1 - Math.hypot(x - 196, z + 148) / 68) ** 1.55 * 24.5;
  const ridgeCenter = Math.max(0, 1 - Math.hypot(x + 22, z + 18) / 48) ** 1.7 * 13.5;
  const ridgeNorth = Math.max(0, 1 - Math.hypot(x - 36, z + 112) / 44) ** 1.6 * 14.0;
  const bluffSW = Math.max(0, 1 - Math.hypot(x + 210, z - 62) / 56) ** 1.6 * 16.0;

  // Open fields plateau (SE grassland plain between Outpost and Factory)
  const fieldFlatten = 1 - smoothstep(42, 68, Math.hypot(x - 74, z - 44));

  // Southern harbor bay depression
  const bayDist = Math.hypot(x - 14, z - 208);
  const bayCut = Math.max(0, 1 - bayDist / 56) * 5.8;

  // Sweeping river channel crossing the island east-to-west
  const riverDist = getRiverDistance(x, z);
  const riverCut = (1 - smoothstep(4.5, 13.5, riverDist)) * 8.6;

  let height = (6.6 + broadHills + detail + peakNW + peakNE + ridgeCenter + ridgeNorth + bluffSW - bayCut) * islandMask - 5.6 * (1 - islandMask);
  if (fieldFlatten > 0.001 && islandMask > 0.2) {
    height = height * (1 - fieldFlatten * 0.55) + 5.8 * (fieldFlatten * 0.55);
  }
  height -= riverCut * islandMask;

  // Flatten tactical compound & major POI pads last so every foundation sits level
  const pads = [
    { x: 0, z: 16, r: 22, h: 7.2 },         // Central Outpost & Spawn Clearing (EXACT)
    { x: 56, z: -8, r: 16, h: 5.8 },        // East Warehouse (EXACT)
    { x: -38, z: -60, r: 15, h: 10.6 },     // North Signal Watchtower (EXACT)
    { x: -72, z: 34, r: 14, h: 6.4 },       // West Bunker (EXACT)
    { x: -148, z: -12, r: 48, h: 6.8 },     // Metro City
    { x: -10, z: -178, r: 78, h: 8.2 },     // Skyline Airfield (long runway)
    { x: 152, z: -48, r: 46, h: 7.6 },      // Iron Fort Military Base
    { x: 148, z: 108, r: 42, h: 5.8 },      // Foundry Works Factory
    { x: 14, z: 176, r: 34, h: 2.2 },       // Veyron Harbor Landing
    { x: -78, z: 124, r: 30, h: 6.2 },      // Pine Village
    { x: 112, z: -136, r: 28, h: 7.8 },     // Valley Hamlet
    { x: -142, z: 132, r: 32, h: 6.6 },     // Old Ruins
  ];

  for (let i = 0; i < pads.length; i += 1) {
    const p = pads[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    if (pd < p.r) {
      const blend = 1 - smoothstep(p.r * 0.6, p.r, pd);
      height = height * (1 - blend) + p.h * blend;
    }
  }

  return height;
}

/**
 * Computes approximate terrain surface slope (0 = flat, 1 = vertical).
 */
export function getTerrainSlope(x, z) {
  const eps = 1.5;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const grad = Math.hypot(dx, dz);
  return grad / Math.sqrt(1 + grad * grad);
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
