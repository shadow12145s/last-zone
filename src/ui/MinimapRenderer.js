import { ISLAND_CONFIG, getRoadFactor, getTerrainHeight } from '../world/TerrainNoise.js';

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

    for (let py = 0; py < this.size; py += 1) {
      const wz = -half + (py / this.size) * worldSize;
      for (let px = 0; px < this.size; px += 1) {
        const wx = -half + (px / this.size) * worldSize;
        const h = getTerrainHeight(wx, wz);
        const road = getRoadFactor(wx, wz);
        const idx = (py * this.size + px) * 4;

        let r = 24;
        let g = 88;
        let b = 128;

        if (h >= 0) {
          if (h < 1.8) {
            r = 210;
            g = 186;
            b = 132;
          } else if (road > 0.25) {
            r = 104;
            g = 98;
            b = 92;
          } else if (h > 17) {
            r = 115;
            g = 122;
            b = 128;
          } else {
            const shade = Math.min(1, h / 16);
            r = Math.round(62 + shade * 30);
            g = Math.round(112 + shade * 32);
            b = Math.round(56 + shade * 18);
          }
        }

        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }

    octx.putImageData(img, 0, 0);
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

  render(dt, playerPos, playerYaw, safeZone, zoneDevices = null) {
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
      // Next target safe zone (dashed white)
      const nextCenter = this._worldToMap(safeZone.targetX, safeZone.targetZ);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(nextCenter.x, nextCenter.y, Math.max(2, safeZone.targetRadius * scale), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Current storm boundary (blue/red)
      const curCenter = this._worldToMap(safeZone.currentX, safeZone.currentZ);
      ctx.strokeStyle = safeZone.state === 'SHRINKING' ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(curCenter.x, curCenter.y, Math.max(2, safeZone.currentRadius * scale), 0, Math.PI * 2);
      ctx.stroke();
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
