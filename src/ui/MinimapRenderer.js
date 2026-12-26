import {
  ISLAND_CONFIG,
  getActiveMapId,
  getRoadFactor,
  getTerrainHeight,
} from '../world/TerrainNoise.js';
import { getMapPOIs } from '../world/MapPOIs.js';

/**
 * Renders the tactical minimap with a pre-baked terrain image,
 * safe/target zone rings, gunfire pings, and player orientation.
 */
export class MinimapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.size = canvas ? canvas.width : 144;
    this._terrainCache = null;
    this._pings = [];
  }

  bakeTerrain() {
    if (!this.canvas || typeof document === 'undefined') return;
    const offscreen = document.createElement('canvas');
    offscreen.width = this.size;
    offscreen.height = this.size;
    const octx = offscreen.getContext('2d');
    const img = octx.createImageData(this.size, this.size);
    const data = img.data;

    const worldSize = ISLAND_CONFIG.size;
    const half = worldSize * 0.5;
    const isDesert = getActiveMapId() === 'REDROCK_CANYON';

    for (let py = 0; py < this.size; py += 1) {
      const wz = -half + (py / this.size) * worldSize;
      for (let px = 0; px < this.size; px += 1) {
        const wx = -half + (px / this.size) * worldSize;
        const h = getTerrainHeight(wx, wz);
        const road = getRoadFactor(wx, wz);
        const idx = (py * this.size + px) * 4;

        let r = isDesert ? 26 : 20;
        let g = isDesert ? 112 : 84;
        let b = isDesert ? 116 : 126;

        const waterCutoff = isDesert ? -0.6 : 0;
        if (h >= waterCutoff) {
          if (h < waterCutoff + 1.6) {
            r = isDesert ? 214 : 210;
            g = isDesert ? 156 : 186;
            b = isDesert ? 98 : 132;
          } else if (road > 0.25) {
            r = isDesert ? 112 : 108;
            g = isDesert ? 94 : 104;
            b = isDesert ? 82 : 98;
          } else if (h > 20) {
            r = isDesert ? 132 : 120;
            g = isDesert ? 74 : 126;
            b = isDesert ? 54 : 134;
          } else {
            const shade = Math.min(1, h / 18);
            r = Math.round((isDesert ? 168 : 58) + shade * 28);
            g = Math.round((isDesert ? 104 : 108) + shade * 32);
            b = Math.round((isDesert ? 64 : 52) + shade * 18);
          }
        }

        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }

    octx.putImageData(img, 0, 0);

    // Draw clean airfield runway strip & POI labels on the baked minimap
    const mapScale = this.size / worldSize;
    const toX = (wx) => (wx + half) * mapScale;
    const toY = (wz) => (wz + half) * mapScale;

    octx.fillStyle = '#475569';
    octx.fillRect(toX(-80), toY(-186), 140 * mapScale, 16 * mapScale);

    // Highlight major POI footprints & tiny legible names
    const pois = getMapPOIs(getActiveMapId());
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = 'bold 7px system-ui, sans-serif';
    for (const poi of pois) {
      if (poi.kind === 'compound') continue;
      const mx = toX(poi.x);
      const my = toY(poi.z);
      octx.fillStyle = 'rgba(226, 232, 240, 0.22)';
      octx.beginPath();
      octx.arc(mx, my, Math.max(4, poi.r * mapScale * 0.45), 0, Math.PI * 2);
      octx.fill();
      octx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      octx.fillText(poi.label, mx + 0.6, my + 0.6);
      octx.fillStyle = '#f8fafc';
      octx.fillText(poi.label, mx, my);
    }

    this._terrainCache = offscreen;
    this._pings = [];
  }

  addGunfirePing(wx, wz) {
    this._pings.push({ x: wx, z: wz, ttl: 1.6 });
    if (this._pings.length > 16) {
      this._pings.shift();
    }
  }

  _worldToMap(wx, wz) {
    const half = ISLAND_CONFIG.size * 0.5;
    return {
      x: ((wx + half) / ISLAND_CONFIG.size) * this.size,
      y: ((wz + half) / ISLAND_CONFIG.size) * this.size,
    };
  }

  render(dt, playerPos, playerYaw, safeZone, zoneDevices = null, airdropManager = null) {
    if (!this.ctx || !this._terrainCache) return;
    const ctx = this.ctx;
    const scale = this.size / ISLAND_CONFIG.size;

    ctx.clearRect(0, 0, this.size, this.size);
    ctx.drawImage(this._terrainCache, 0, 0);

    if (zoneDevices && Array.isArray(zoneDevices.devices)) {
      for (const dev of zoneDevices.devices) {
        const dp = this._worldToMap(dev.x, dev.z);
        const ready = dev.cooldownTimer <= 0;
        ctx.save();
        ctx.translate(dp.x, dp.y);
        ctx.rotate(Math.PI * 0.25);
        ctx.fillStyle = ready
          ? dev.kind === 'SCANNER'
            ? '#38bdf8'
            : '#22c55e'
          : 'rgba(148, 163, 184, 0.55)';
        ctx.strokeStyle = '#0b1017';
        ctx.lineWidth = 1;
        ctx.fillRect(-3, -3, 6, 6);
        ctx.strokeRect(-3, -3, 6, 6);
        ctx.restore();
      }
    }

    if (safeZone) {
      const curCenter = this._worldToMap(safeZone.currentX, safeZone.currentZ);
      const curRadPx = Math.max(2, safeZone.currentRadius * scale);

      // Translucent blue-zone danger overlay outside the active safe circle (evenodd cutout)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.size, this.size);
      ctx.arc(curCenter.x, curCenter.y, curRadPx, 0, Math.PI * 2, true);
      ctx.fillStyle = safeZone.state === 'SHRINKING' ? 'rgba(59, 130, 246, 0.34)' : 'rgba(37, 99, 235, 0.24)';
      ctx.fill('evenodd');
      ctx.restore();

      // Next target safe zone (dashed white)
      const nextCenter = this._worldToMap(safeZone.targetX, safeZone.targetZ);
      const nextRadPx = Math.max(2, safeZone.targetRadius * scale);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(nextCenter.x, nextCenter.y, nextRadPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Guiding dashed line from player toward next safe circle when outside it
      if (playerPos) {
        const distToNext = Math.hypot(playerPos.x - safeZone.targetX, playerPos.z - safeZone.targetZ);
        if (distToNext > safeZone.targetRadius) {
          const mpGuide = this._worldToMap(playerPos.x, playerPos.z);
          const nx = (safeZone.targetX - playerPos.x) / Math.max(0.01, distToNext);
          const nz = (safeZone.targetZ - playerPos.z) / Math.max(0.01, distToNext);
          const edgePt = this._worldToMap(
            safeZone.targetX - nx * safeZone.targetRadius,
            safeZone.targetZ - nz * safeZone.targetRadius
          );
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(mpGuide.x, mpGuide.y);
          ctx.lineTo(edgePt.x, edgePt.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Current blue-zone boundary ring
      ctx.strokeStyle = safeZone.state === 'SHRINKING' ? '#f87171' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(curCenter.x, curCenter.y, curRadPx, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Airdrop supply crate markers (pulsing red/amber squares)
    if (airdropManager && Array.isArray(airdropManager.crates)) {
      for (const c of airdropManager.crates) {
        if (c.looted) continue;
        const cp = this._worldToMap(c.x, c.z);
        ctx.save();
        ctx.translate(cp.x, cp.y);
        ctx.fillStyle = c.state === 'FALLING' ? '#f59e0b' : '#ef4444';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
        ctx.strokeRect(-3.8, -3.8, 7.6, 7.6);
        ctx.restore();
      }
    }

    // Gunfire pings
    for (let i = this._pings.length - 1; i >= 0; i -= 1) {
      const p = this._pings[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        this._pings.splice(i, 1);
        continue;
      }
      const mp = this._worldToMap(p.x, p.z);
      ctx.fillStyle = `rgba(245, 158, 11, ${Math.min(1, p.ttl / 1.2)})`;
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player marker & look cone
    if (playerPos) {
      const mp = this._worldToMap(playerPos.x, playerPos.z);
      const dirX = -Math.sin(playerYaw);
      const dirY = -Math.cos(playerYaw);

      ctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.beginPath();
      ctx.moveTo(mp.x, mp.y);
      const angle = Math.atan2(dirY, dirX);
      ctx.arc(mp.x, mp.y, 14, angle - 0.45, angle + 0.45);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
