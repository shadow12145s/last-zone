import * as THREE from 'three';

const _cache = new Map();

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  if (!canvas) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable tangent-space normal map from a normalized [0..1] Float32 height field
 * using a wrapped 3x3 Sobel filter. Output stays linear (NoColorSpace).
 */
function buildNormalTexture(heights, size, strength, repeatX = 1, repeatY = 1) {
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, repeatX, repeatY, false);
}

/**
 * Generates a linear grayscale roughness map from a normalized [0..1] Float32 roughness array.
 */
function buildRoughnessTexture(values, size, repeatX = 1, repeatY = 1) {
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i += 1) {
    const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
    const idx = i * 4;
    d[idx] = v;
    d[idx + 1] = v;
    d[idx + 2] = v;
    d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, repeatX, repeatY, false);
}

/**
 * Generates a linear grayscale crevice Ambient Occlusion map from a height array.
 * Bound to UV channel 0 so standard Box/Plane geometries show subtle depth without extra UV2 baking.
 */
function buildAoTexture(heights, size, repeatX = 1, repeatY = 1, strength = 0.45) {
  const c = makeCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const h = heights[y * size + x];
      const hL = heights[y * size + ((x - 1 + size) % size)];
      const hR = heights[y * size + ((x + 1) % size)];
      const hU = heights[((y - 1 + size) % size) * size + x];
      const hD = heights[((y + 1) % size) * size + x];
      const avg = (hL + hR + hU + hD) * 0.25;
      const cavity = Math.max(0, avg - h);
      const ao = Math.max(0.45, Math.min(1.0, 1.0 - cavity * strength * 4.0));
      const v = Math.round(ao * 255);
      const idx = (y * size + x) * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = finalizeTexture(c, repeatX, repeatY, false);
  if (tex) tex.channel = 0;
  return tex;
}

function hashNoise(x, y, seed = 1) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function getConcreteMaps() {
  const key = 'concreteMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getConcreteTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const n = hashNoise(x * 0.45, y * 0.45, 3) * 0.55 + hashNoise(x * 1.1, y * 1.1, 7) * 0.45;
      const seamX = x < 2 || x > size - 3 || Math.abs(x - 64) < 2;
      const seamY = y < 2 || y > size - 3 || Math.abs(y - 64) < 2;
      const groove = seamX || seamY ? -0.45 : 0;
      h[idx] = 0.55 + (n - 0.5) * 0.35 + groove;
      r[idx] = seamX || seamY ? 0.96 : 0.72 + n * 0.22;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 1.8, 2, 2),
    roughnessMap: buildRoughnessTexture(r, size, 2, 2),
    aoMap: buildAoTexture(h, size, 2, 2, 0.55),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getMetalPanelMaps() {
  const key = 'metalPanelMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getMetalPanelTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const rib = Math.sin((x / 8) * Math.PI * 2) * 0.5 + 0.5;
      const band = y > 58 && y < 68 ? 0.25 : 0;
      const micro = (hashNoise(x * 0.7, y * 0.7, 11) - 0.5) * 0.1;
      h[idx] = rib * 0.72 + band + micro;
      // Smooth peaks catch bright HDR sky reflections, grooves stay rougher
      r[idx] = 0.28 + (1 - rib) * 0.28 + (band > 0 ? 0.12 : 0) + micro * 0.15;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 2.3, 2, 1),
    roughnessMap: buildRoughnessTexture(r, size, 2, 1),
    aoMap: buildAoTexture(h, size, 2, 1, 0.5),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getWoodPlankMaps() {
  const key = 'woodPlankMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getWoodPlankTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const seam = y % 16 === 0 || y % 16 === 15;
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const grain = Math.sin(y * 1.3 + Math.sin(x * 0.08 + Math.floor(y / 16)) * 2.5) * 0.5 + 0.5;
      const fine = hashNoise(x * 0.25, y * 1.2, 19) * 0.2;
      h[idx] = seam ? 0.12 : 0.55 + (grain - 0.5) * 0.24 + fine * 0.12;
      r[idx] = seam ? 0.96 : 0.68 + grain * 0.22;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 2.0, 2, 2),
    roughnessMap: buildRoughnessTexture(r, size, 2, 2),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getAsphaltMaps() {
  const key = 'asphaltMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getAsphaltTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const pebble = hashNoise(x * 0.8, y * 0.8, 29) * 0.6 + hashNoise(x * 1.9, y * 1.9, 31) * 0.4;
      const stripe = x >= 60 && x <= 68 && (y % 32) > 4 && (y % 32) < 22;
      h[idx] = stripe ? 0.66 + pebble * 0.08 : 0.35 + pebble * 0.5;
      r[idx] = stripe ? 0.52 : 0.78 + pebble * 0.2;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 1.9, 1, 2),
    roughnessMap: buildRoughnessTexture(r, size, 1, 2),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getArmorFabricMaps() {
  const key = 'armorFabricMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getArmorFabricTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 64;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 0.68 : 0.38;
      const thread = (Math.sin(x * 1.57) + Math.sin(y * 1.57)) * 0.08;
      h[idx] = weave + thread;
      r[idx] = weave > 0.5 ? 0.66 : 0.84;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 1.4, 2, 2),
    roughnessMap: buildRoughnessTexture(r, size, 2, 2),
    aoMap: buildAoTexture(h, size, 2, 2, 0.6),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getTerrainMaps() {
  const key = 'terrainMaps';
  if (_cache.has(key)) return _cache.get(key);
  const map = getTerrainDetailTexture();
  if (!map) return { map: null, normalMap: null, roughnessMap: null };

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const macro = Math.sin(x * 0.14) * Math.cos(y * 0.14) * 0.25 + 0.5;
      const grain = hashNoise(x * 0.65, y * 0.65, 43) * 0.55 + hashNoise(x * 1.6, y * 1.6, 47) * 0.45;
      h[idx] = macro * 0.45 + grain * 0.55;
      r[idx] = 0.78 + grain * 0.2;
    }
  }
  const bundle = {
    map,
    normalMap: buildNormalTexture(h, size, 1.65, 28, 28),
    roughnessMap: buildRoughnessTexture(r, size, 28, 28),
  };
  _cache.set(key, bundle);
  return bundle;
}

export function getConcreteTexture() {
  const key = 'concrete';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9aa3ad';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle speckle noise
  for (let i = 0; i < 2200; i += 1) {
    const x = (i * 73) % 256;
    const y = ((i * 137) + Math.floor(i / 4)) % 256;
    const shade = (i % 2 === 0) ? 255 : 40;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.055)`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Panel grid seams + corner rivets
  ctx.strokeStyle = 'rgba(20,28,38,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 252, 124);
  ctx.strokeRect(2, 130, 252, 124);
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.stroke();

  ctx.fillStyle = 'rgba(20,28,38,0.35)';
  const rivets = [[10, 10], [118, 10], [138, 10], [246, 10], [10, 118], [246, 118], [10, 138], [246, 246]];
  for (const [rx, ry] of rivets) ctx.fillRect(rx, ry, 3, 3);

  const tex = finalizeTexture(c, 2, 2, true);
  _cache.set(key, tex);
  return tex;
}

export function getMetalPanelTexture() {
  const key = 'metalPanel';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3b4859';
  ctx.fillRect(0, 0, 256, 256);

  // Corrugated steel ribs
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, 0, 5, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x + 9, 0, 4, 256);
  }
  // Horizontal reinforcement band
  ctx.fillStyle = 'rgba(15,23,36,0.28)';
  ctx.fillRect(0, 120, 256, 16);

  const tex = finalizeTexture(c, 2, 1, true);
  _cache.set(key, tex);
  return tex;
}

export function getWoodPlankTexture() {
  const key = 'woodPlank';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b5e3c';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 32) {
    const shade = (y / 32) % 2 === 0 ? 'rgba(255,220,180,0.08)' : 'rgba(20,10,5,0.08)';
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = 'rgba(30,18,8,0.45)';
    ctx.fillRect(0, y + 30, 256, 2);
  }
  for (let i = 0; i < 650; i += 1) {
    ctx.fillStyle = 'rgba(40,22,10,0.07)';
    ctx.fillRect((i * 53) % 256, (i * 19) % 256, 18, 1);
  }

  const tex = finalizeTexture(c, 2, 2, true);
  _cache.set(key, tex);
  return tex;
}

export function getHazardStripeTexture() {
  const key = 'hazard';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d97724';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#1b222c';
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i - 112, 128);
    ctx.lineTo(i - 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  const tex = finalizeTexture(c, 3, 1, true);
  _cache.set(key, tex);
  return tex;
}

export function getTerrainDetailTexture() {
  const key = 'terrainDetail';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i += 1) {
    const x = (i * 97) % 256;
    const y = (i * 57 + Math.floor(i / 8)) % 256;
    const bright = i % 3 === 0;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.12)' : 'rgba(60,70,50,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = finalizeTexture(c, 28, 28, false);
  _cache.set(key, tex);
  return tex;
}

export function getContactShadowTexture() {
  const key = 'contactShadow';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(5, 10, 18, 0.62)');
  g.addColorStop(0.55, 'rgba(5, 10, 18, 0.28)');
  g.addColorStop(1, 'rgba(5, 10, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _cache.set(key, tex);
  return tex;
}

export function getArmorFabricTexture() {
  const key = 'armorFabric';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(128, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c8d0da';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  for (let i = 0; i < 128; i += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(i, i, 6, 6);
  }
  const tex = finalizeTexture(c, 2, 2, true);
  _cache.set(key, tex);
  return tex;
}

export function getAsphaltTexture() {
  const key = 'asphalt';
  if (_cache.has(key)) return _cache.get(key);
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#363b42';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i += 1) {
    const x = (i * 89) % 256;
    const y = (i * 53 + Math.floor(i / 6)) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(245, 200, 66, 0.45)';
  for (let y = 12; y < 256; y += 64) {
    ctx.fillRect(124, y, 8, 34);
  }
  const tex = finalizeTexture(c, 1, 2, true);
  _cache.set(key, tex);
  return tex;
}

export function disposeProceduralTextures() {
  for (const tex of _cache.values()) {
    tex?.dispose?.();
  }
  _cache.clear();
}
