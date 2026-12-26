import * as THREE from 'three';
import {
  ISLAND_CONFIG,
  getActiveMapId,
  getTerrainHeight,
} from './TerrainNoise.js';
import { getMapTheme } from '../engine/SceneManager.js';

const WATER_PLANE_SIZE = 2000;

/**
 * High-craft Planar Reflection Water System for LAST ZONE.
 * Features:
 * - Real-time mirrored virtual camera planar reflection (quality-scaled RT, linear HDR)
 * - Multi-directional Gerstner-like wave displacement & dual-octave animated wave normals
 * - Baked island depth DataTexture for shallow turquoise tint & lapping shoreline foam
 * - Physical Schlick Fresnel sky/planar blending + crisp Blinn-GGX sun sparkle path
 * - Seamless exponential horizon fog integration per map theme
 * - 100% headless Node.js safe (reflection RT created lazily on first WebGL render)
 */
export class WaterSystem {
  constructor(quality) {
    this.quality = quality;
    this.mapId = getActiveMapId();
    this.waterLevel = this.mapId === 'REDROCK_CANYON' ? -0.6 : ISLAND_CONFIG.waterLevel;

    this.mesh = null;
    this._material = null;
    this._geometry = null;
    this._depthTex = null;
    this._reflectRT = null;
    this._reflectSize = 0;

    this._virtualCam = new THREE.PerspectiveCamera();
    this._reflectMatrix = new THREE.Matrix4();
    this._biasMatrix = new THREE.Matrix4().set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this._clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.waterLevel + 0.14);
    this._camDir = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();
    this._camWorldPos = new THREE.Vector3();
    this._usePlanar = false;
  }

  _resolvePresetSettings() {
    const label = this.quality?.label || this.quality?.settings?.qualityPreset || 'MEDIUM';
    if (label === 'ULTRA' && !this.quality?.isMobile) {
      return { segments: 112, reflectSize: 768, planar: true };
    }
    if (label === 'HIGH' && !this.quality?.isMobile) {
      return { segments: 96, reflectSize: 512, planar: true };
    }
    if (label === 'LOW') {
      return { segments: 32, reflectSize: 0, planar: false };
    }
    return { segments: 64, reflectSize: 256, planar: true };
  }

  getPresetConfig() {
    return this._resolvePresetSettings();
  }

  _buildDepthTexture() {
    const res = 256;
    const data = new Uint8Array(res * res * 4);
    const islandSize = ISLAND_CONFIG.size;
    const half = islandSize * 0.5;
    const wl = this.waterLevel;

    for (let row = 0; row < res; row += 1) {
      const v = row / (res - 1);
      const z = -half + v * islandSize;
      for (let col = 0; col < res; col += 1) {
        const u = col / (res - 1);
        const x = -half + u * islandSize;
        const terrainY = getTerrainHeight(x, z);
        // depth > 0 underwater, < 0 above water
        const depth = wl - terrainY;
        const normDepth = Math.max(0, Math.min(1, (depth + 1.2) / 6.5));
        const byteVal = Math.round(normDepth * 255);
        const idx = (row * res + col) * 4;
        data[idx] = byteVal;
        data[idx + 1] = byteVal;
        data[idx + 2] = byteVal;
        data[idx + 3] = 255;
      }
    }

    const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  build() {
    this.mapId = getActiveMapId();
    this.waterLevel = this.mapId === 'REDROCK_CANYON' ? -0.6 : ISLAND_CONFIG.waterLevel;
    const isDesert = this.mapId === 'REDROCK_CANYON';
    const theme = getMapTheme(this.mapId);
    const preset = this._resolvePresetSettings();
    this._usePlanar = preset.planar;
    this._reflectSize = preset.reflectSize;

    this._depthTex = this._buildDepthTexture();
    this._geometry = new THREE.PlaneGeometry(
      WATER_PLANE_SIZE,
      WATER_PLANE_SIZE,
      preset.segments,
      preset.segments
    );
    this._geometry.rotateX(-Math.PI / 2);

    const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
    this._material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uWaterLevel: { value: this.waterLevel },
        uIslandSize: { value: ISLAND_CONFIG.size },
        uDepthMap: { value: this._depthTex },
        uReflectMap: { value: null },
        uReflectMatrix: { value: this._reflectMatrix },
        uHasPlanar: { value: 0 },
        uDeepColor: { value: new THREE.Color(isDesert ? 0x0b4c57 : 0x083457) },
        uShallowColor: { value: new THREE.Color(isDesert ? 0x26b2a6 : 0x1689a8) },
        uSkyHorizon: { value: new THREE.Color(theme.skyHorizon) },
        uSkyTop: { value: new THREE.Color(theme.skyTop) },
        uSunColor: { value: new THREE.Color(theme.sunColor) },
        uSunDir: { value: sunDir },
        uFogColor: { value: new THREE.Color(theme.fogColor) },
        uFogDensity: { value: this.quality?.fogDensity ?? 0.0032 },
        uFoamColor: { value: new THREE.Color(isDesert ? 0xfff3de : 0xeaf6ff) },
      },
      vertexShader: `
        uniform float uTime;
        uniform mat4 uReflectMatrix;
        varying vec3 vWorldPos;
        varying vec4 vReflectCoord;
        varying float vWaveCrest;

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float w1 = sin(wp.x * 0.085 + wp.z * 0.032 + uTime * 1.45) * 0.14;
          float w2 = cos(wp.z * 0.11 - wp.x * 0.045 - uTime * 1.15) * 0.11;
          float w3 = sin((wp.x + wp.z) * 0.19 + uTime * 2.15) * 0.055;
          float wave = w1 + w2 + w3;
          wp.y += wave;

          vWaveCrest = clamp((wave + 0.1) * 2.2, 0.0, 1.0);
          vWorldPos = wp.xyz;
          vReflectCoord = uReflectMatrix * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uWaterLevel;
        uniform float uIslandSize;
        uniform sampler2D uDepthMap;
        uniform sampler2D uReflectMap;
        uniform float uHasPlanar;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyTop;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uFoamColor;

        varying vec3 vWorldPos;
        varying vec4 vReflectCoord;
        varying float vWaveCrest;

        vec2 hash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash22(i).x;
          float b = hash22(i + vec2(1.0, 0.0)).x;
          float c = hash22(i + vec2(0.0, 1.0)).x;
          float d = hash22(i + vec2(1.0, 1.0)).x;
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float waveHeight(vec2 p, float t) {
          float h = 0.0;
          h += vnoise(p * 0.14 + vec2(t * 0.34, t * 0.18)) * 0.52;
          h += vnoise(p * 0.33 + vec2(-t * 0.28, t * 0.42)) * 0.28;
          h += vnoise(p * 0.72 + vec2(t * 0.55, -t * 0.31)) * 0.14;
          return h;
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float eps = 0.35;
          float hC = waveHeight(p, uTime);
          float hX = waveHeight(p + vec2(eps, 0.0), uTime);
          float hZ = waveHeight(p + vec2(0.0, eps), uTime);
          vec3 N = normalize(vec3((hC - hX) * 0.75, 1.0, (hC - hZ) * 0.75));

          vec3 toCam = cameraPosition - vWorldPos;
          float dist = length(toCam);
          vec3 V = toCam / max(dist, 0.0001);
          float NdotV = max(dot(N, V), 0.001);

          // Sample baked terrain depth for shoreline transition & foam
          vec2 depthUv = (p / uIslandSize) + 0.5;
          float inBounds = step(0.0, depthUv.x) * step(depthUv.x, 1.0) *
                           step(0.0, depthUv.y) * step(depthUv.y, 1.0);
          float rawDepth = mix(1.0, texture2D(uDepthMap, clamp(depthUv, 0.0, 1.0)).r, inBounds);
          float waterDepth = smoothstep(0.18, 0.85, rawDepth);

          // Analytical sky reflection fallback
          vec3 R = reflect(-V, N);
          float ry = clamp(R.y, 0.0, 1.0);
          vec3 skyRef = mix(uSkyHorizon, uSkyTop, pow(max(0.0001, ry), 0.52));

          // Distorted real-time planar reflection
          vec3 reflectCol = skyRef;
          if (uHasPlanar > 0.5 && vReflectCoord.w > 0.001) {
            vec2 baseUv = vReflectCoord.xy / vReflectCoord.w;
            float distFade = clamp(1.0 - dist / 420.0, 0.15, 1.0);
            vec2 distort = N.xz * (0.042 * distFade);
            vec2 refUv = clamp(baseUv + distort, vec2(0.002), vec2(0.998));
            vec3 planarCol = texture2D(uReflectMap, refUv).rgb;
            reflectCol = mix(skyRef, planarCol, 0.86);
          }

          // Deep-to-shallow water body scatter
          vec3 bodyCol = mix(uShallowColor, uDeepColor, waterDepth);
          // Subtle subsurface sunlight glow through wave crests
          float sss = pow(max(0.0, dot(V, -uSunDir)), 3.0) * vWaveCrest * 0.25;
          bodyCol += uShallowColor * sss * 1.4;

          // Schlick Fresnel (water IOR ~1.333 => F0 = 0.02)
          float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
          fresnel = clamp(fresnel * 1.15 + 0.06, 0.06, 0.94);
          vec3 color = mix(bodyCol, reflectCol, fresnel);

          // Crisp HDR sun specular glints across ripples
          vec3 H = normalize(V + normalize(uSunDir));
          float NdotH = max(dot(N, H), 0.0);
          float specTight = pow(NdotH, 320.0) * 3.8;
          float specBroad = pow(NdotH, 36.0) * 0.22;
          color += uSunColor * (specTight + specBroad);

          // Animated lapping shoreline foam + subtle offshore crest foam
          float shoreBand = (1.0 - smoothstep(0.16, 0.34, rawDepth)) * inBounds;
          float lap = sin(rawDepth * 42.0 - uTime * 3.1 + hC * 4.5) * 0.5 + 0.5;
          float foamNoise = vnoise(p * 1.15 + vec2(uTime * 0.25, -uTime * 0.2));
          float shoreFoam = smoothstep(0.45, 0.78, shoreBand * (0.65 + lap * 0.55) * (0.65 + foamNoise * 0.55));
          float edgeSoft = smoothstep(0.08, 0.22, rawDepth) * inBounds + (1.0 - inBounds);
          color = mix(color, uFoamColor, shoreFoam * 0.76);

          // Exponential atmospheric horizon fog
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

          float alpha = clamp(mix(0.48, 0.96, edgeSoft) + fresnel * 0.22 + shoreFoam * 0.25, 0.0, 0.98);
          gl_FragColor = vec4(color, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this._geometry, this._material);
    this.mesh.position.y = this.waterLevel;
    this.mesh.name = 'VeyronOcean';
    this.mesh.frustumCulled = false;
    return this.mesh;
  }

  _ensureReflectionTarget(renderer) {
    if (!this._usePlanar || !renderer || this._reflectSize <= 0) return null;
    if (this._reflectRT && this._reflectRT.width === this._reflectSize) {
      return this._reflectRT;
    }
    this._reflectRT?.dispose?.();
    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    // Use UnsignedByteType on mobile to halve planar reflection VRAM & avoid Android OOM kills
    const rtType = isWebGL2 && !this.quality?.isMobile ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this._reflectRT = new THREE.WebGLRenderTarget(this._reflectSize, this._reflectSize, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this._material.uniforms.uReflectMap.value = this._reflectRT.texture;
    return this._reflectRT;
  }

  /**
   * Updates the real-time planar reflection texture using a mirrored virtual camera.
   * Must be called right before rendering the main scene.
   */
  renderReflection(renderer, scene, camera) {
    if (!this.mesh || !this._material || !renderer || !scene || !camera) return;
    if (!this._usePlanar) {
      this._material.uniforms.uHasPlanar.value = 0;
      return;
    }

    camera.getWorldPosition(this._camWorldPos);
    if (this._camWorldPos.y <= this.waterLevel + 0.08) {
      this._material.uniforms.uHasPlanar.value = 0;
      return;
    }

    // Throttle costly mirrored planar reflection pass (every 2nd frame desktop / 3rd frame mobile)
    // unless camera moved/turned significantly — cuts 50-66% reflection GPU cost.
    this._reflectFrame = (this._reflectFrame || 0) + 1;
    const stride = this.quality?.isMobile ? 3 : 2;
    const moved =
      !this._lastRefCamPos ||
      this._lastRefCamPos.distanceToSquared(this._camWorldPos) > 0.36;
    if (!this._lastRefCamPos) this._lastRefCamPos = new THREE.Vector3();
    if (!moved && this._reflectFrame % stride !== 0 && this._material.uniforms.uHasPlanar.value > 0.5) {
      return;
    }
    this._lastRefCamPos.copy(this._camWorldPos);

    const rt = this._ensureReflectionTarget(renderer);
    if (!rt) {
      this._material.uniforms.uHasPlanar.value = 0;
      return;
    }

    // Mirror camera position & look direction across the horizontal water plane
    camera.getWorldDirection(this._camDir);
    this._camTarget.copy(this._camWorldPos).add(this._camDir);

    const vCam = this._virtualCam;
    vCam.fov = camera.fov;
    vCam.aspect = camera.aspect;
    vCam.near = camera.near;
    vCam.far = camera.far;
    vCam.updateProjectionMatrix();

    vCam.position.set(
      this._camWorldPos.x,
      2 * this.waterLevel - this._camWorldPos.y,
      this._camWorldPos.z
    );
    this._camTarget.y = 2 * this.waterLevel - this._camTarget.y;
    vCam.up.set(0, 1, 0);
    vCam.lookAt(this._camTarget);
    vCam.updateMatrixWorld(true);

    this._reflectMatrix
      .copy(this._biasMatrix)
      .multiply(vCam.projectionMatrix)
      .multiply(vCam.matrixWorldInverse);
    this._material.uniforms.uReflectMatrix.value.copy(this._reflectMatrix);

    const prevRT = renderer.getRenderTarget();
    const prevClips = renderer.clippingPlanes;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevToneMapping = renderer.toneMapping;
    const wasVisible = this.mesh.visible;

    try {
      this.mesh.visible = false;
      this._clipPlane.constant = -this.waterLevel + 0.14;
      renderer.clippingPlanes = [this._clipPlane];
      renderer.shadowMap.autoUpdate = false;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(rt);
      renderer.clear(true, true, false);
      renderer.render(scene, vCam);
      this._material.uniforms.uHasPlanar.value = 1;
    } catch {
      this._material.uniforms.uHasPlanar.value = 0;
    } finally {
      this.mesh.visible = wasVisible;
      renderer.clippingPlanes = prevClips;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.toneMapping = prevToneMapping;
      renderer.setRenderTarget(prevRT);
    }
  }

  update(elapsedTime) {
    if (this._material?.uniforms?.uTime) {
      this._material.uniforms.uTime.value = elapsedTime;
    }
    if (this._material?.uniforms?.uFogDensity && Number.isFinite(this.quality?.fogDensity)) {
      this._material.uniforms.uFogDensity.value = this.quality.fogDensity;
    }
  }

  dispose() {
    if (this.mesh?.parent) {
      this.mesh.parent.remove(this.mesh);
    }
    this._reflectRT?.dispose?.();
    this._reflectRT = null;
    this._depthTex?.dispose?.();
    this._depthTex = null;
    this._geometry?.dispose?.();
    this._geometry = null;
    this._material?.dispose?.();
    this._material = null;
    this.mesh = null;
  }
}
