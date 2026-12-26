import * as THREE from 'three';
import { getActiveMapId, ISLAND_CONFIG } from './TerrainNoise.js';
import { getMapTheme } from '../engine/SceneManager.js';

/**
 * Volumetric Atmospheric Fog System for LAST ZONE.
 * Combines:
 * - Animated low-lying valley/coastal FBM mist sheets (height-layered, soft distance fade)
 * - Directional volumetric sun light shafts (god rays) aligned with the active map's sun
 * - Warm Mie aerial-perspective horizon scattering ring matching SceneManager fog
 * - Dynamic elevation-reactive fog density helper for SceneManager.fog
 * 100% WebGL1/WebGL2 mobile-safe & headless Node.js safe.
 */
export class VolumetricFog {
  constructor(sceneManager, quality) {
    this.sceneManager = sceneManager;
    this.quality = quality;
    this._root = new THREE.Group();
    this._root.name = 'VolumetricFog';
    this._mistMats = [];
    this._shaftMats = [];
    this._scatterMat = null;
    this._baseFogDensity = quality?.fogDensity ?? 0.0032;
    this._mapId = getActiveMapId();
  }

  build() {
    this.dispose();
    this._mapId = getActiveMapId();
    const isDesert = this._mapId === 'REDROCK_CANYON';
    const theme = getMapTheme(this._mapId);
    const waterLevel = isDesert ? -0.6 : ISLAND_CONFIG.waterLevel;
    this._baseFogDensity = this.quality?.fogDensity ?? 0.0032;

    const label = this.quality?.label || this.quality?.settings?.qualityPreset || 'MEDIUM';
    const isMobile = Boolean(this.quality?.isMobile);
    const mistLayers = label === 'ULTRA' ? (isMobile ? 3 : 4) : label === 'HIGH' ? 3 : label === 'MEDIUM' ? 2 : 1;
    const shaftCount = label === 'ULTRA' ? (isMobile ? 5 : 8) : label === 'HIGH' ? (isMobile ? 4 : 7) : label === 'MEDIUM' ? 4 : 0;

    // 1. Height-layered drifting FBM coastal/canyon mist sheets
    const mistColor = new THREE.Color(isDesert ? 0xebba8d : 0xd3e8f6);
    for (let i = 0; i < mistLayers; i += 1) {
      const y = waterLevel + 2.4 + i * 3.8;
      const geo = new THREE.PlaneGeometry(680, 680, 1, 1);
      geo.rotateX(-Math.PI * 0.5);

      const baseOpacity = isDesert
        ? (0.14 - i * 0.032)
        : (0.18 - i * 0.042);

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: i * 17.3 },
          uColor: { value: mistColor },
          uOpacity: { value: Math.max(0.04, baseOpacity) },
          uSpeed: { value: 0.018 + i * 0.006 },
          uScale: { value: 0.014 + i * 0.004 },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uSpeed;
          uniform float uScale;
          varying vec3 vWorldPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          void main() {
            vec2 uv = vWorldPos.xz * uScale + vec2(uTime * uSpeed, uTime * uSpeed * 0.45);
            float n = vnoise(uv) * 0.58 + vnoise(uv * 2.15 + vec2(-uTime * 0.01, 4.2)) * 0.42;
            float wisp = smoothstep(0.36, 0.82, n);

            // Fade smoothly near camera (no harsh plane clipping) & at outer rim
            float camDist = length(cameraPosition - vWorldPos);
            float nearFade = smoothstep(14.0, 56.0, camDist);
            float edgeFade = 1.0 - smoothstep(235.0, 335.0, length(vWorldPos.xz));

            float alpha = wisp * uOpacity * nearFade * edgeFade;
            if (alpha < 0.005) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });

      const sheet = new THREE.Mesh(geo, mat);
      sheet.position.y = y;
      sheet.renderOrder = 1;
      sheet.frustumCulled = false;
      this._root.add(sheet);
      this._mistMats.push(mat);
    }

    // 2. Directional volumetric sun light shafts (god rays)
    if (shaftCount > 0) {
      const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
      const shaftColor = new THREE.Color(isDesert ? 0xffcfa0 : 0xfff1d6);
      const up = new THREE.Vector3(0, 1, 0);
      const shaftQuat = new THREE.Quaternion().setFromUnitVectors(up, sunDir);

      const anchors = [
        [-28, -22, 18, 95],
        [36, -18, 22, 105],
        [-148, -12, 26, 118],
        [152, -48, 24, 112],
        [-10, -178, 28, 124],
        [148, 108, 22, 108],
        [14, 176, 22, 104],
        [-78, 124, 24, 110],
      ];

      for (let i = 0; i < shaftCount; i += 1) {
        const [ax, az, radius, height] = anchors[i % anchors.length];
        const geo = new THREE.CylinderGeometry(radius * 0.45, radius * 1.15, height, 10, 1, true);
        const mat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: i * 3.1 },
            uColor: { value: shaftColor },
            uIntensity: { value: isDesert ? 0.085 : 0.068 },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalW;
            varying vec3 vWorldPos;
            void main() {
              vUv = uv;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vWorldPos = wp.xyz;
              vNormalW = normalize(mat3(modelMatrix) * normal);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform vec3 uColor;
            uniform float uIntensity;
            varying vec2 vUv;
            varying vec3 vNormalW;
            varying vec3 vWorldPos;
            void main() {
              vec3 V = normalize(cameraPosition - vWorldPos);
              // Soft cylindrical edge falloff (invisible when grazing or inside shaft)
              float edge = pow(abs(dot(normalize(vNormalW), V)), 2.2);
              float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
              float shimmer = 0.78 + 0.22 * sin(uTime * 0.55 + vUv.x * 6.2831);
              float camFade = smoothstep(16.0, 48.0, length(cameraPosition - vWorldPos));
              float alpha = edge * vert * shimmer * camFade * uIntensity;
              if (alpha < 0.002) discard;
              gl_FragColor = vec4(uColor * alpha, alpha);
            }
          `,
        });
        const shaft = new THREE.Mesh(geo, mat);
        shaft.position.set(ax + sunDir.x * 18, height * 0.44, az + sunDir.z * 18);
        shaft.quaternion.copy(shaftQuat);
        shaft.renderOrder = 3;
        this._root.add(shaft);
        this._shaftMats.push(mat);
      }
    }

    // 3. Horizon Mie aerial-perspective scattering band
    const scatterGeo = new THREE.CylinderGeometry(340, 340, 120, 48, 1, true);
    const scatterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(...theme.sunDir).normalize() },
        uGlowColor: { value: new THREE.Color(theme.skySunGlow) },
        uStrength: { value: isDesert ? 0.22 : 0.16 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uGlowColor;
        uniform float uStrength;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float band = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
          float scatter = pow(max(0.0001, sunDot), 3.5) * band * uStrength;
          if (scatter < 0.002) discard;
          gl_FragColor = vec4(uGlowColor * scatter, scatter);
        }
      `,
    });
    const scatterRing = new THREE.Mesh(scatterGeo, scatterMat);
    scatterRing.position.y = 42;
    scatterRing.frustumCulled = false;
    this._root.add(scatterRing);
    this._scatterMat = scatterMat;

    this.sceneManager.addWorldObject(this._root);
  }

  /**
   * Updates animated mist sheets, sun shafts, and height-reactive atmospheric fog density.
   */
  update(elapsedTime, cameraPos = null) {
    for (let i = 0; i < this._mistMats.length; i += 1) {
      this._mistMats[i].uniforms.uTime.value = elapsedTime + i * 17.3;
    }
    for (let i = 0; i < this._shaftMats.length; i += 1) {
      this._shaftMats[i].uniforms.uTime.value = elapsedTime + i * 3.1;
    }
    if (this._scatterMat && cameraPos) {
      // Keep horizon scatter ring centered on camera
      const ring = this._root.children[this._root.children.length - 1];
      if (ring && ring.material === this._scatterMat) {
        ring.position.set(cameraPos.x, 42, cameraPos.z);
      }
    }
    // Real height-based fog modulation: denser down in valleys/coast, clearer at altitude
    if (cameraPos && this.sceneManager?.scene?.fog) {
      const base = this.quality?.fogDensity ?? this._baseFogDensity;
      const heightT = Math.max(0, Math.min(1, (cameraPos.y - 2) / 38));
      const scale = 1.22 - heightT * 0.48;
      this.sceneManager.scene.fog.density = base * scale;
    }
  }

  dispose() {
    this._mistMats = [];
    this._shaftMats = [];
    this._scatterMat = null;
    if (this._root.parent) {
      this._root.parent.remove(this._root);
    }
    this._root.clear();
  }
}
