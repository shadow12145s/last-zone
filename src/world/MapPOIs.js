/**
 * Single source of truth for LAST ZONE expanded 640x640 map Points of Interest (POIs),
 * compound loot spots, vehicle spawn locations, and minimap labels.
 */

export const VEYRON_POIS = Object.freeze([
  { id: 'outpost', name: 'OUTPOST', label: 'OUTPOST', x: 0, z: 10, r: 22, h: 7.2, kind: 'compound' },
  { id: 'warehouse', name: 'WAREHOUSE', label: 'DEPOT', x: 56, z: -8, r: 16, h: 5.8, kind: 'compound' },
  { id: 'watchtower', name: 'SIGNAL TOWER', label: 'TOWER', x: -38, z: -60, r: 15, h: 10.6, kind: 'compound' },
  { id: 'bunker', name: 'WEST BUNKER', label: 'BUNKER', x: -72, z: 34, r: 14, h: 6.4, kind: 'compound' },
  { id: 'city', name: 'METRO CITY', label: 'CITY', x: -148, z: -12, r: 44, h: 6.8, kind: 'city' },
  { id: 'airport', name: 'SKYLINE AIRFIELD', label: 'AIRFIELD', x: -10, z: -178, r: 62, h: 8.2, kind: 'airport' },
  { id: 'military', name: 'IRON FORT', label: 'MILITARY', x: 152, z: -48, r: 42, h: 7.6, kind: 'military' },
  { id: 'factory', name: 'FOUNDRY WORKS', label: 'FACTORY', x: 148, z: 108, r: 38, h: 5.8, kind: 'factory' },
  { id: 'harbor', name: 'VEYRON HARBOR', label: 'HARBOR', x: 14, z: 176, r: 36, h: 2.2, kind: 'harbor' },
  { id: 'village_s', name: 'PINE VILLAGE', label: 'VILLAGE', x: -78, z: 124, r: 28, h: 6.2, kind: 'village' },
  { id: 'village_n', name: 'VALLEY HAMLET', label: 'HAMLET', x: 112, z: -136, r: 26, h: 7.8, kind: 'village' },
  { id: 'ruins', name: 'OLD RUINS', label: 'RUINS', x: -142, z: 132, r: 28, h: 6.6, kind: 'ruins' },
]);

export const CANYON_POIS = Object.freeze([
  { id: 'outpost', name: 'MESA COMMAND', label: 'COMMAND', x: 0, z: 16, r: 22, h: 5.2, kind: 'compound' },
  { id: 'solar', name: 'SOLAR RELAY', label: 'SOLAR', x: 58, z: -10, r: 18, h: 6.4, kind: 'compound' },
  { id: 'checkpoint', name: 'WEST CHECKPOINT', label: 'WEST', x: -56, z: -24, r: 16, h: 5.6, kind: 'compound' },
  { id: 'north_base', name: 'RIDGE BASE', label: 'RIDGE', x: 22, z: -74, r: 18, h: 7.4, kind: 'compound' },
  { id: 'fuel', name: 'FUEL BUNKER', label: 'BUNKER', x: -64, z: 42, r: 16, h: 5.8, kind: 'compound' },
  { id: 'gate', name: 'SOUTH GATE', label: 'GATE', x: 6, z: 86, r: 16, h: 4.5, kind: 'compound' },
  { id: 'city', name: 'REDROCK TOWN', label: 'TOWN', x: -148, z: -12, r: 42, h: 6.0, kind: 'city' },
  { id: 'airport', name: 'CANYON STRIP', label: 'AIRFIELD', x: -10, z: -178, r: 60, h: 7.6, kind: 'airport' },
  { id: 'military', name: 'OUTLAW FORT', label: 'MILITARY', x: 152, z: -48, r: 40, h: 7.2, kind: 'military' },
  { id: 'factory', name: 'ORE REFINERY', label: 'FACTORY', x: 148, z: 108, r: 36, h: 5.6, kind: 'factory' },
]);

export function getMapPOIs(mapId) {
  return mapId === 'REDROCK_CANYON' ? CANYON_POIS : VEYRON_POIS;
}

export const EXPANDED_LOOT_SPOTS = Object.freeze([
  // Central Outpost
  [-3.2, 8.2], [3.2, 8.5], [0, 12.2], [4.5, 13.5], [-4.5, 12.5], [0, 18.0],
  // East Warehouse
  [53.5, -12.0], [58.5, -11.5], [56.0, -5.0], [53.0, -1.5], [58.5, 0.5],
  // North Watchtower
  [-38.0, -60.0], [-35.5, -57.5], [-41.0, -62.5], [-34.0, -63.0],
  // West Bunker
  [-72.0, 34.0], [-69.5, 31.5], [-74.5, 36.5], [-68.0, 37.5],
  // Metro City (interiors + plaza)
  [-148, -12], [-162, -24], [-134, -24], [-160, 4], [-132, 6], [-148, 12], [-140, -10],
  // Skyline Airfield (hangars, runway apron, control tower)
  [-10, -178], [-44, -196], [24, -196], [-28, -162], [18, -162], [42, -180],
  // Iron Fort Military Base
  [152, -48], [138, -60], [166, -60], [138, -36], [166, -36], [152, -30], [160, -52],
  // Foundry Works Industrial Factory
  [148, 108], [134, 98], [160, 98], [140, 120], [158, 120],
  // Veyron Harbor
  [14, 176], [12, 190], [22, 184], [4, 172], [28, 170],
  // Villages
  [-78, 124], [-86, 118], [-68, 128], [112, -136], [120, -142], [104, -130],
  // Old Ruins
  [-142, 132], [-150, 124], [-134, 140], [-148, 140],
]);

export const EXPANDED_VEHICLE_SPAWNS = Object.freeze([
  // Central Outpost clearing (Off-road Buggy + Armored SUV)
  { x: 12, z: 18, yaw: Math.PI * 0.5, variant: 'DESERT' },
  { x: -16, z: 32, yaw: -Math.PI * 0.4, variant: 'MILITARY' },
  // Metro City avenue (Fast Street Sedan)
  { x: -124, z: -12, yaw: Math.PI * 0.5, variant: 'CAR' },
  // Skyline Airfield apron (Fast Scout Motorcycle)
  { x: -24, z: -158, yaw: Math.PI * 0.5, variant: 'MOTORCYCLE' },
  // Iron Fort Military Base gate (Tactical 4x4 Jeep)
  { x: 122, z: -48, yaw: -Math.PI * 0.5, variant: 'JEEP' },
  // Foundry Works / Harbor highway (Heavy Cargo Truck)
  { x: 120, z: 108, yaw: 0.2, variant: 'TRUCK' },
]);
