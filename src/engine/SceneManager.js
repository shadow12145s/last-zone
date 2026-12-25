import * as THREE from 'three';

/**
 * Manages the Three.js Scene, atmospheric sky dome, fog, lighting rig,
 * and clean disposal of world objects.
 */
export class SceneManager {
  constructor(quality) {
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88b8d8);
    this.scene.fog = new THREE.FogExp2(0x9bc4de, quality.fogDensity);

    this._worldRoot = new THREE.Group();
    this._worldRoot.name = 'WorldRoot';
    this.scene.add(this._worldRoot);

    this._sunLight = null;
    this._sunTarget = new THREE.Object3D();
    this._sunOffset = new THREE.Vector3(65, 95, 45);
    this._skyMesh = null;

    this._setupLighting();
    this._setupSkyDome();
  }

  _setupLighting() {
    const hemiLight = new THREE.HemisphereLight(0xdaf0ff, 0x4b6344, 0.95);
    hemiLight.position.set(0, 120, 0);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
    sun.position.copy(this._sunOffset);
    sun.castShadow = this.quality.shadowsEnabled;
    sun.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;

    const frustum = 58;
    sun.shadow.camera.left = -frustum;
    sun.shadow.camera.right = frustum;
    sun.shadow.camera.top = frustum;
    sun.shadow.camera.bottom = -frustum;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;

    this.scene.add(this._sunTarget);
    sun.target = this._sunTarget;
    this.scene.add(sun);
    this._hemiLight = hemiLight;
    this._sunLight = sun;

    // Subtle cool rim/fill light for strong hero & compound silhouette separation
    const rimLight = new THREE.DirectionalLight(0x8ec5ff, 0.65);
    rimLight.position.set(-55, 42, -50);
    this.scene.add(rimLight);
    this._rimLight = rimLight;
  }

  setMapTheme(mapId) {
    const isDesert = mapId === 'REDROCK_CANYON';
    if (isDesert) {
      this.scene.background.setHex(0xd4956a);
      this.scene.fog.color.setHex(0xd8a378);
      if (this._hemiLight) {
        this._hemiLight.color.setHex(0xffe7c2);
        this._hemiLight.groundColor.setHex(0x7c482c);
        this._hemiLight.intensity = 1.0;
      }
      if (this._sunLight) {
        this._sunLight.color.setHex(0xffd7a3);
        this._sunLight.intensity = 2.55;
      }
      if (this._rimLight) {
        this._rimLight.color.setHex(0x8ab8ff);
      }
      if (this._skyMesh?.material?.uniforms) {
        this._skyMesh.material.uniforms.topColor.value.setHex(0x28436e);
        this._skyMesh.material.uniforms.horizonColor.value.setHex(0xf2b57e);
        this._skyMesh.material.uniforms.sunGlowColor.value.setHex(0xffa95c);
        this._skyMesh.material.uniforms.bottomColor.value.setHex(0x824d31);
      }
    } else {
      this.scene.background.setHex(0x88b8d8);
      this.scene.fog.color.setHex(0x9bc4de);
      if (this._hemiLight) {
        this._hemiLight.color.setHex(0xdaf0ff);
        this._hemiLight.groundColor.setHex(0x4b6344);
        this._hemiLight.intensity = 0.95;
      }
      if (this._sunLight) {
        this._sunLight.color.setHex(0xfff1d6);
        this._sunLight.intensity = 2.35;
      }
      if (this._rimLight) {
        this._rimLight.color.setHex(0x8ec5ff);
      }
      if (this._skyMesh?.material?.uniforms) {
        this._skyMesh.material.uniforms.topColor.value.setHex(0x164d8c);
        this._skyMesh.material.uniforms.horizonColor.value.setHex(0xc6e2f2);
        this._skyMesh.material.uniforms.sunGlowColor.value.setHex(0xffd296);
        this._skyMesh.material.uniforms.bottomColor.value.setHex(0x245675);
      }
    }
  }

  _setupSkyDome() {
    const sunDir = this._sunOffset.clone().normalize();
    const skyGeo = new THREE.SphereGeometry(520, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x164d8c) },
        horizonColor: { value: new THREE.Color(0xc6e2f2) },
        sunGlowColor: { value: new THREE.Color(0xffd296) },
        bottomColor: { value: new THREE.Color(0x245675) },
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

    const texelWorldSize = 116 / this.quality.shadowMapSize;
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
