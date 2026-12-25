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
