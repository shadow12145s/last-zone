import * as THREE from 'three';

export const MAP_THEMES = Object.freeze({
  VEYRON_ISLAND: {
    background: 0x82b6dc,
    fogColor: 0xa2cae3,
    hemiSky: 0xdff2ff,
    hemiGround: 0x455e3d,
    hemiIntensity: 0.88,
    sunColor: 0xfff3dc,
    sunIntensity: 2.55,
    rimColor: 0x87c2ff,
    rimIntensity: 0.58,
    skyTop: 0x12488a,
    skyHorizon: 0xc2e1f5,
    skySunGlow: 0xffd79e,
    skyBottom: 0x1f5373,
    sunDir: [65, 95, 45],
    envIntensity: 0.92,
  },
  REDROCK_CANYON: {
    background: 0xd49164,
    fogColor: 0xdca478,
    hemiSky: 0xffe4bd,
    hemiGround: 0x764329,
    hemiIntensity: 0.92,
    sunColor: 0xffcfa0,
    sunIntensity: 2.75,
    rimColor: 0x7fb4ff,
    rimIntensity: 0.52,
    skyTop: 0x223b68,
    skyHorizon: 0xf4b67c,
    skySunGlow: 0xff9f4e,
    skyBottom: 0x7a4428,
    sunDir: [78, 72, 42],
    envIntensity: 0.95,
  },
});

export function getMapTheme(mapId) {
  return MAP_THEMES[mapId] || MAP_THEMES.VEYRON_ISLAND;
}

/**
 * Manages the Three.js Scene, atmospheric sky dome, fog, lighting rig,
 * texel-snapped soft directional shadows, and clean disposal of world objects.
 */
export class SceneManager {
  constructor(quality) {
    this.quality = quality;
    this.activeMapId = quality?.settings?.selectedMap || 'VEYRON_ISLAND';
    const theme = getMapTheme(this.activeMapId);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme.background);
    this.scene.fog = new THREE.FogExp2(theme.fogColor, quality.fogDensity);

    this._worldRoot = new THREE.Group();
    this._worldRoot.name = 'WorldRoot';
    this.scene.add(this._worldRoot);

    this._sunLight = null;
    this._sunTarget = new THREE.Object3D();
    this._sunOffset = new THREE.Vector3(...theme.sunDir);
    this._shadowFrustum = quality.shadowFrustum ?? 46;
    this._skyMesh = null;

    this._setupLighting(theme);
    this._setupSkyDome(theme);
  }

  _setupLighting(theme) {
    const hemiLight = new THREE.HemisphereLight(
      theme.hemiSky,
      theme.hemiGround,
      theme.hemiIntensity
    );
    hemiLight.position.set(0, 120, 0);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
    sun.position.copy(this._sunOffset);
    sun.castShadow = Boolean(this.quality.shadowsEnabled);
    sun.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 250;
    sun.shadow.radius = this.quality.shadowRadius ?? 2.8;

    const frustum = this._shadowFrustum;
    sun.shadow.camera.left = -frustum;
    sun.shadow.camera.right = frustum;
    sun.shadow.camera.top = frustum;
    sun.shadow.camera.bottom = -frustum;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.025;
    sun.shadow.camera.updateProjectionMatrix();

    this.scene.add(this._sunTarget);
    sun.target = this._sunTarget;
    this.scene.add(sun);
    this._hemiLight = hemiLight;
    this._sunLight = sun;

    // Subtle cool sky rim/fill light for hero & structure silhouette separation
    const rimLight = new THREE.DirectionalLight(theme.rimColor, theme.rimIntensity);
    rimLight.position.set(-55, 42, -50);
    this.scene.add(rimLight);
    this._rimLight = rimLight;
  }

  updateShadowQuality(quality) {
    this.quality = quality;
    this._shadowFrustum = quality.shadowFrustum ?? 46;
    if (this.scene.fog && Number.isFinite(quality.fogDensity)) {
      this.scene.fog.density = quality.fogDensity;
    }
    const sun = this._sunLight;
    if (!sun) return;
    sun.castShadow = Boolean(quality.shadowsEnabled);
    sun.shadow.radius = quality.shadowRadius ?? 2.8;
    const f = this._shadowFrustum;
    sun.shadow.camera.left = -f;
    sun.shadow.camera.right = f;
    sun.shadow.camera.top = f;
    sun.shadow.camera.bottom = -f;
    sun.shadow.camera.updateProjectionMatrix();

    if (
      sun.shadow.mapSize.x !== quality.shadowMapSize ||
      sun.shadow.mapSize.y !== quality.shadowMapSize
    ) {
      sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
  }

  setMapTheme(mapId) {
    this.activeMapId = mapId === 'REDROCK_CANYON' ? 'REDROCK_CANYON' : 'VEYRON_ISLAND';
    const theme = getMapTheme(this.activeMapId);

    this.scene.background.setHex(theme.background);
    this.scene.fog.color.setHex(theme.fogColor);
    this._sunOffset.set(...theme.sunDir);

    if (this._hemiLight) {
      this._hemiLight.color.setHex(theme.hemiSky);
      this._hemiLight.groundColor.setHex(theme.hemiGround);
      this._hemiLight.intensity = theme.hemiIntensity;
    }
    if (this._sunLight) {
      this._sunLight.color.setHex(theme.sunColor);
      this._sunLight.intensity = theme.sunIntensity;
    }
    if (this._rimLight) {
      this._rimLight.color.setHex(theme.rimColor);
      this._rimLight.intensity = theme.rimIntensity;
    }
    if (this._skyMesh?.material?.uniforms) {
      const u = this._skyMesh.material.uniforms;
      u.topColor.value.setHex(theme.skyTop);
      u.horizonColor.value.setHex(theme.skyHorizon);
      u.sunGlowColor.value.setHex(theme.skySunGlow);
      u.bottomColor.value.setHex(theme.skyBottom);
      u.sunDir.value.copy(this._sunOffset).normalize();
    }
  }

  _setupSkyDome(theme) {
    const sunDir = this._sunOffset.clone().normalize();
    const skyGeo = new THREE.SphereGeometry(520, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(theme.skyTop) },
        horizonColor: { value: new THREE.Color(theme.skyHorizon) },
        sunGlowColor: { value: new THREE.Color(theme.skySunGlow) },
        bottomColor: { value: new THREE.Color(theme.skyBottom) },
        sunDir: { value: sunDir },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = position;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunGlowColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform float uTime;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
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
          vec3 d = normalize(vWorldPos + vec3(1e-5));
          float h = d.y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(max(0.0001, h), 0.52))
            : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));

          // Warm horizon Mie scatter & crisp sun disc
          float sunDot = max(dot(d, normalize(sunDir + vec3(1e-5))), 0.0);
          col += sunGlowColor * pow(max(0.0001, sunDot), 6.0) * 0.28;
          col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9965, 0.9988, sunDot) * 1.1;

          // Subtle high-altitude drifting procedural clouds
          if (h > 0.03) {
            vec2 cuv = d.xz / (h + 0.22) * 1.85 + vec2(uTime * 0.012, uTime * 0.005);
            float n = noise2(cuv) * 0.62 + noise2(cuv * 2.15 + 3.1) * 0.38;
            float cloud = smoothstep(0.56, 0.82, n) * smoothstep(0.03, 0.22, h);
            col = mix(col, vec3(0.98, 0.96, 0.94), cloud * 0.5);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this._skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this._skyMesh.frustumCulled = false;
    this.scene.add(this._skyMesh);
  }

  updateSkyTime(elapsedTime) {
    if (this._skyMesh?.material?.uniforms?.uTime) {
      this._skyMesh.material.uniforms.uTime.value = elapsedTime;
    }
  }

  get worldRoot() {
    return this._worldRoot;
  }

  addWorldObject(obj) {
    this._worldRoot.add(obj);
    return obj;
  }

  /**
   * Keeps the directional shadow frustum centered near the player while snapping
   * to texel increments to prevent shadow swimming.
   */
  updateSunTarget(x, z) {
    if (this._skyMesh) {
      this._skyMesh.position.set(x, 0, z);
    }

    if (!this._sunLight || !this.quality.shadowsEnabled) return;

    const span = this._shadowFrustum * 2;
    const texelWorldSize = span / this.quality.shadowMapSize;
    const snappedX = Math.round(x / texelWorldSize) * texelWorldSize;
    const snappedZ = Math.round(z / texelWorldSize) * texelWorldSize;

    this._sunTarget.position.set(snappedX, 0, snappedZ);
    this._sunLight.position.set(
      snappedX + this._sunOffset.x,
      this._sunOffset.y,
      snappedZ + this._sunOffset.z
    );
  }

  clearWorldObjects() {
    const disposedGeos = new Set();
    const disposedMats = new Set();

    this._worldRoot.traverse((child) => {
      if (child.geometry && !disposedGeos.has(child.geometry)) {
        child.geometry.dispose();
        disposedGeos.add(child.geometry);
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat && !mat.userData?.shared && !disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      }
    });

    this._worldRoot.clear();
  }

  dispose() {
    this.clearWorldObjects();
    if (this._skyMesh) {
      this._skyMesh.geometry.dispose();
      this._skyMesh.material.dispose();
      this.scene.remove(this._skyMesh);
      this._skyMesh = null;
    }
  }
}
