import * as THREE from 'three';

const MAX_ADDITIVE = 512;
const MAX_SMOKE = 384;
const AMBIENT_COUNT = 64;

function makeSoftGlowTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,245,220,0.88)');
  g.addColorStop(0.65, 'rgba(255,200,120,0.28)');
  g.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeSmokePuffTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 64);
  const blobs = [
    [32, 32, 24, 0.55],
    [22, 28, 16, 0.42],
    [42, 36, 17, 0.4],
    [30, 42, 15, 0.35],
    [36, 22, 14, 0.35],
  ];
  for (const [x, y, r, a] of blobs) {
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.6, `rgba(235,235,235,${a * 0.45})`);
    g.addColorStop(1, 'rgba(220,220,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

class GpuParticlePool {
  constructor(maxCount, texture, additive = false) {
    this.maxCount = maxCount;
    this.cursor = 0;

    this.positions = new Float32Array(maxCount * 3);
    this.colors = new Float32Array(maxCount * 3);
    this.sizes = new Float32Array(maxCount);
    this.alphas = new Float32Array(maxCount);

    this.velX = new Float32Array(maxCount);
    this.velY = new Float32Array(maxCount);
    this.velZ = new Float32Array(maxCount);
    this.life = new Float32Array(maxCount);
    this.maxLife = new Float32Array(maxCount);
    this.gravity = new Float32Array(maxCount);
    this.drag = new Float32Array(maxCount);
    this.startSize = new Float32Array(maxCount);
    this.endSize = new Float32Array(maxCount);
    this.startAlpha = new Float32Array(maxCount);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uMap: { value: texture },
        uHasMap: { value: texture ? 1 : 0 },
        uPixelScale: { value: 280.0 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float dist = max(-mvPosition.z, 0.5);
          gl_PointSize = clamp(aSize * (uPixelScale / dist), 0.0, 140.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uHasMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec4 tex = uHasMap > 0.5
            ? texture2D(uMap, gl_PointCoord)
            : vec4(1.0, 1.0, 1.0, 1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5)));
          float a = tex.a * vAlpha;
          if (a <= 0.005) discard;
          gl_FragColor = vec4(vColor * tex.rgb, a);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }

  emit({
    x, y, z,
    vx = 0, vy = 0, vz = 0,
    color = 0xffffff,
    life = 0.5,
    gravity = 0,
    drag = 0.96,
    startSize = 0.6,
    endSize = 0.1,
    alpha = 1.0,
  }) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;
    const i3 = i * 3;

    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;

    const r = ((color >> 16) & 255) / 255;
    const g = ((color >> 8) & 255) / 255;
    const b = (color & 255) / 255;
    this.colors[i3] = r;
    this.colors[i3 + 1] = g;
    this.colors[i3 + 2] = b;

    this.velX[i] = vx;
    this.velY[i] = vy;
    this.velZ[i] = vz;
    this.life[i] = life;
    this.maxLife[i] = Math.max(0.05, life);
    this.gravity[i] = gravity;
    this.drag[i] = drag;
    this.startSize[i] = startSize;
    this.endSize[i] = endSize;
    this.startAlpha[i] = alpha;

    this.sizes[i] = startSize;
    this.alphas[i] = alpha;
  }

  update(dt) {
    let anyActive = false;
    for (let i = 0; i < this.maxCount; i += 1) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      anyActive = true;

      const damp = Math.pow(this.drag[i], dt * 60);
      this.velX[i] *= damp;
      this.velY[i] = this.velY[i] * damp + this.gravity[i] * dt;
      this.velZ[i] *= damp;

      const i3 = i * 3;
      this.positions[i3] += this.velX[i] * dt;
      this.positions[i3 + 1] += this.velY[i] * dt;
      this.positions[i3 + 2] += this.velZ[i] * dt;

      const t = 1 - this.life[i] / this.maxLife[i];
      this.sizes[i] = this.startSize[i] + (this.endSize[i] - this.startSize[i]) * t;
      this.alphas[i] = this.startAlpha[i] * (1 - t * t);
    }

    if (anyActive || this._dirtyOnce) {
      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.attributes.aColor.needsUpdate = true;
      this.geometry.attributes.aSize.needsUpdate = true;
      this.geometry.attributes.aAlpha.needsUpdate = true;
      this._dirtyOnce = anyActive;
    }
  }

  clear() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.sizes.fill(0);
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Unified GPU Particle System (2 draw calls total for up to 896 dynamic particles!).
 * Replaces box-cube sparks & flat orange spheres with soft radial additive embers,
 * billowing gunsmoke, explosion plumes, foot/tire dust, and ambient sunlit motes.
 */
export class ParticleSystem {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this._root = new THREE.Group();
    this._root.name = 'GpuParticleSystem';
    this._glowTex = null;
    this._smokeTex = null;
    this._additive = null;
    this._smoke = null;
    this._ambientTimer = 0;
  }

  init() {
    this.dispose();
    this._glowTex = makeSoftGlowTexture();
    this._smokeTex = makeSmokePuffTexture();
    this._additive = new GpuParticlePool(MAX_ADDITIVE, this._glowTex, true);
    this._smoke = new GpuParticlePool(MAX_SMOKE, this._smokeTex, false);
    this._root.add(this._smoke.points, this._additive.points);
    this.sceneManager.addWorldObject(this._root);
  }

  emitSparks(pos, count = 8, colorHex = 0xfbbf24, speed = 8, gravity = -15) {
    if (!this._additive) return;
    for (let i = 0; i < count; i += 1) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.6;
      const spd = speed * (0.45 + Math.random() * 0.85);
      this._additive.emit({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: Math.cos(theta) * Math.sin(phi) * spd,
        vy: 1.5 + Math.cos(phi) * spd * 0.7,
        vz: Math.sin(theta) * Math.sin(phi) * spd,
        color: colorHex,
        life: 0.22 + Math.random() * 0.28,
        gravity,
        drag: 0.94,
        startSize: 0.42 + Math.random() * 0.35,
        endSize: 0.05,
        alpha: 0.98,
      });
    }
  }

  emitSmoke(pos, count = 5, colorHex = 0x9ca3af, size = 1.6, speed = 2.2, life = 0.85) {
    if (!this._smoke) return;
    for (let i = 0; i < count; i += 1) {
      this._smoke.emit({
        x: pos.x + (Math.random() - 0.5) * 0.35,
        y: pos.y + (Math.random() - 0.5) * 0.25,
        z: pos.z + (Math.random() - 0.5) * 0.35,
        vx: (Math.random() - 0.5) * speed,
        vy: 0.8 + Math.random() * speed * 0.8,
        vz: (Math.random() - 0.5) * speed,
        color: colorHex,
        life: life * (0.7 + Math.random() * 0.6),
        gravity: 0.85,
        drag: 0.93,
        startSize: size * 0.55,
        endSize: size * 1.9,
        alpha: 0.48,
      });
    }
  }

  emitMuzzleSmoke(pos, dir) {
    if (!this._smoke || !this._additive) return;
    this._additive.emit({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: dir.x * 2,
      vy: dir.y * 2,
      vz: dir.z * 2,
      color: 0xffe4a3,
      life: 0.08,
      gravity: 0,
      drag: 0.85,
      startSize: 1.05,
      endSize: 0.2,
      alpha: 0.95,
    });
    this._smoke.emit({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: dir.x * 2.2 + (Math.random() - 0.5) * 0.5,
      vy: dir.y * 1.5 + 0.7,
      vz: dir.z * 2.2 + (Math.random() - 0.5) * 0.5,
      color: 0xcbd5e1,
      life: 0.42,
      gravity: 1.2,
      drag: 0.92,
      startSize: 0.35,
      endSize: 1.25,
      alpha: 0.32,
    });
  }

  emitFootDust(pos, intensity = 1.0, isDesert = false) {
    if (!this._smoke) return;
    const col = isDesert ? 0xc2956a : 0x9ca38c;
    const count = intensity > 1.3 ? 3 : 1;
    for (let i = 0; i < count; i += 1) {
      this._smoke.emit({
        x: pos.x + (Math.random() - 0.5) * 0.45,
        y: pos.y + 0.12,
        z: pos.z + (Math.random() - 0.5) * 0.45,
        vx: (Math.random() - 0.5) * 1.4 * intensity,
        vy: 0.55 + Math.random() * 0.65 * intensity,
        vz: (Math.random() - 0.5) * 1.4 * intensity,
        color: col,
        life: 0.55 + Math.random() * 0.35,
        gravity: 0.4,
        drag: 0.93,
        startSize: 0.55 * intensity,
        endSize: 1.65 * intensity,
        alpha: 0.28,
      });
    }
  }

  emitExplosion(pos, radius = 8.5) {
    if (!this._additive || !this._smoke) return;
    // White-hot core flash
    this._additive.emit({
      x: pos.x,
      y: pos.y + 0.6,
      z: pos.z,
      color: 0xfff7d6,
      life: 0.28,
      gravity: 0,
      drag: 0.9,
      startSize: 4.2,
      endSize: 8.5,
      alpha: 1.0,
    });
    // Fireball embers & radial sparks
    this.emitSparks(
      { x: pos.x, y: pos.y + 0.5, z: pos.z },
      34,
      0xff9f2b,
      radius * 1.9,
      -12
    );
    this.emitSparks(
      { x: pos.x, y: pos.y + 0.7, z: pos.z },
      18,
      0xffe066,
      radius * 1.1,
      -6
    );
    // Billowing dark explosion plume + golden dust ring
    this.emitSmoke({ x: pos.x, y: pos.y + 0.9, z: pos.z }, 16, 0x333942, 3.4, 4.6, 1.8);
    this.emitSmoke({ x: pos.x, y: pos.y + 0.4, z: pos.z }, 10, 0xb8a388, 2.8, 6.2, 1.25);
  }

  updateAmbientDust(centerPos, dt, isDesert = false) {
    if (!this._additive || !centerPos) return;
    this._ambientTimer += dt;
    if (this._ambientTimer < 0.08) return;
    this._ambientTimer = 0;

    const col = isDesert ? 0xffdfa8 : 0xeef8ff;
    const angle = Math.random() * Math.PI * 2;
    const dist = 4 + Math.random() * 26;
    this._additive.emit({
      x: centerPos.x + Math.cos(angle) * dist,
      y: centerPos.y + 0.4 + Math.random() * 7.5,
      z: centerPos.z + Math.sin(angle) * dist,
      vx: isDesert ? 0.95 + Math.random() * 0.8 : 0.35 + (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.35) * 0.35,
      vz: (Math.random() - 0.5) * 0.45,
      color: col,
      life: 3.0 + Math.random() * 2.2,
      gravity: 0,
      drag: 0.995,
      startSize: 0.24 + Math.random() * 0.22,
      endSize: 0.08,
      alpha: isDesert ? 0.4 : 0.28,
    });
  }

  update(dt) {
    this._additive?.update(dt);
    this._smoke?.update(dt);
  }

  getStats() {
    return {
      maxAdditive: MAX_ADDITIVE,
      maxSmoke: MAX_SMOKE,
      drawCalls: this._additive && this._smoke ? 2 : 0,
      ambientPool: AMBIENT_COUNT,
    };
  }

  dispose() {
    this._additive?.dispose();
    this._smoke?.dispose();
    this._glowTex?.dispose?.();
    this._smokeTex?.dispose?.();
    this._additive = null;
    this._smoke = null;
    this._glowTex = null;
    this._smokeTex = null;
    this._root.clear();
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
  }
}
