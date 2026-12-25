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
  size: 360,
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

export const ROAD_SEGMENTS = Object.freeze([
  // Central Outpost -> East Warehouse
  [0, 10, 56, -8],
  // Central Outpost -> South Harbor
  [0, 10, 12, 98],
  // Central Outpost -> North Signal Ridge
  [0, 10, -38, -60],
  // East Warehouse -> North Signal Ridge
  [56, -8, -38, -60],
  // South Harbor -> West Lookout
  [12, 98, -72, 34],
  // West Lookout -> North Signal Ridge
  [-72, 34, -38, -60],
]);

export function getRoadFactor(x, z) {
  const segs = _activeMapId === 'REDROCK_CANYON' ? CANYON_ROADS : ROAD_SEGMENTS;
  let minDist = Infinity;
  for (let i = 0; i < segs.length; i += 1) {
    const [ax, az, bx, bz] = segs[i];
    const d = distToSegment(x, z, ax, az, bx, bz);
    if (d < minDist) minDist = d;
  }
  return 1 - smoothstep(2.4, 5.2, minDist);
}

const CANYON_ROADS = Object.freeze([
  [0, 10, 58, -10],
  [0, 10, -56, -24],
  [0, 10, 6, 86],
  [58, -10, 22, -74],
  [-56, -24, 22, -74],
  [6, 86, -64, 42],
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
  const edgeMask = 1 - smoothstep(106, 162, dist + fbm(x * 0.012 + 7.2, z * 0.012 - 2.4, 2) * 16);

  // Rolling desert dunes
  const dunes = fbm(x * 0.016, z * 0.016, 3) * 6.5;
  const ripple = Math.sin(x * 0.09 + z * 0.05) * 0.45;

  // Stepped flat-topped sandstone mesas around perimeter
  const mesaNW = smoothstep(38, 18, Math.hypot(x + 56, z + 52)) * 16.5;
  const mesaNE = smoothstep(42, 20, Math.hypot(x - 62, z + 48)) * 14.2;
  const mesaSW = smoothstep(36, 16, Math.hypot(x + 68, z - 44)) * 12.8;
  const mesaRaw = Math.max(mesaNW, mesaNE, mesaSW);
  // Quantize subtly for crisp canyon strata terraces
  const mesaTerraced = Math.floor(mesaRaw / 3.8) * 3.8 + smoothstep(0.15, 0.85, (mesaRaw % 3.8) / 3.8) * 3.8;

  // Oasis water basin (south-east valley)
  const oasisDist = Math.hypot(x - 28, z - 44);
  const oasisCut = Math.max(0, 1 - oasisDist / 26) * 6.6;

  // Deep canyon gorge bisecting north-west
  const gorgeDist = distToSegment(x, z, -24, -10, -2, -96);
  const gorgeCut = (1 - smoothstep(4, 15, gorgeDist)) * 4.2;

  let height = (4.8 + dunes + ripple + mesaTerraced - oasisCut - gorgeCut) * edgeMask + 22.0 * (1 - edgeMask) * 0.65;

  // Flatten tactical outpost pads so buildings & solar array sit flush
  const pads = [
    { x: 0, z: 16, r: 22, h: 5.2 },       // Central Mesa Command Outpost
    { x: 58, z: -10, r: 16, h: 6.4 },     // East Solar Relay Depot
    { x: -56, z: -24, r: 15, h: 5.6 },    // West Canyon Checkpoint
    { x: 22, z: -74, r: 16, h: 7.4 },     // North Ridge Signal Base
    { x: -64, z: 42, r: 14, h: 5.8 },     // SW Fuel Bunker
    { x: 6, z: 86, r: 14, h: 4.5 },       // South Gate Outpost
  ];
  for (let i = 0; i < pads.length; i += 1) {
    const p = pads[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    if (pd < p.r) {
      const blend = 1 - smoothstep(p.r * 0.55, p.r, pd);
      height = height * (1 - blend) + p.h * blend;
    }
  }
  return height;
}

function _getVeyronHeight(x, z) {
  const dist = Math.hypot(x, z);
  const coastWarp = fbm(x * 0.015 + 3.1, z * 0.015 - 1.7, 2) * 18;
  const effectiveRadius = dist + coastWarp;

  // Island mask: 1 in interior, drops smoothly below sea level outside ~142m
  const islandMask = 1 - smoothstep(96, 152, effectiveRadius);

  // Base terrain hills
  const broadHills = fbm(x * 0.011, z * 0.011, 4) * 11;
  const detail = fbm(x * 0.045 + 11.4, z * 0.045 - 6.2, 2) * 1.6;

  // Central Veyron Peak (west-northwest of central clearing)
  const peakDist = Math.hypot(x + 22, z + 18);
  const peak = Math.max(0, 1 - peakDist / 52) ** 1.7 * 17.5;

  // Northern ridge
  const ridgeDist = Math.hypot(x - 24, z + 72);
  const ridge = Math.max(0, 1 - ridgeDist / 44) ** 1.6 * 13.5;

  // Southern bay depression for coastal harbor
  const bayDist = Math.hypot(x - 12, z - 115);
  const bayCut = Math.max(0, 1 - bayDist / 46) * 5.2;

  let height = (6.2 + broadHills + detail + peak + ridge - bayCut) * islandMask - 5.2 * (1 - islandMask);

  // Gently smooth road corridors while preserving elevation above water
  const roadBlend = getRoadFactor(x, z);
  if (roadBlend > 0.001 && height > 1.0) {
    const avgHeight =
      (getRawElevation(x + 3, z) +
        getRawElevation(x - 3, z) +
        getRawElevation(x, z + 3) +
        getRawElevation(x, z - 3)) *
      0.25;
    height = height * (1 - roadBlend * 0.45) + avgHeight * (roadBlend * 0.45);
  }

  // Flatten tactical compound pads last so building foundations sit completely level
  const pads = [
    { x: 0, z: 16, r: 22, h: 7.2 },       // Central Outpost & Spawn Clearing
    { x: 56, z: -8, r: 16, h: 5.8 },      // East Warehouse
    { x: -38, z: -60, r: 15, h: 10.6 },   // North Signal Watchtower
    { x: -72, z: 34, r: 14, h: 6.4 },     // West Bunker
    { x: 12, z: 92, r: 14, h: 2.2 },      // South Harbor Landing
  ];

  for (let i = 0; i < pads.length; i += 1) {
    const p = pads[i];
    const pd = Math.hypot(x - p.x, z - p.z);
    if (pd < p.r) {
      const blend = 1 - smoothstep(p.r * 0.55, p.r, pd);
      height = height * (1 - blend) + p.h * blend;
    }
  }

  return height;
}

function getRawElevation(x, z) {
  const dist = Math.hypot(x, z);
  const coastWarp = fbm(x * 0.015 + 3.1, z * 0.015 - 1.7, 2) * 18;
  const islandMask = 1 - smoothstep(96, 152, dist + coastWarp);
  const broadHills = fbm(x * 0.011, z * 0.011, 4) * 11;
  const peak = Math.max(0, 1 - Math.hypot(x + 22, z + 18) / 52) ** 1.7 * 17.5;
  const ridge = Math.max(0, 1 - Math.hypot(x - 24, z + 72) / 44) ** 1.6 * 13.5;
  return (6.2 + broadHills + peak + ridge) * islandMask - 5.2 * (1 - islandMask);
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
