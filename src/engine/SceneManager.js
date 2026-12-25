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

    const sun = new THREE.DirectionalLight(0xfff4dd, 2.15);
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
    this._sunLight = sun;
  }

  _setupSkyDome() {
    const skyGeo = new THREE.SphereGeometry(520, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1b5ca3) },
        horizonColor: { value: new THREE.Color(0xb6ddf2) },
        bottomColor: { value: new THREE.Color(0x2b6285) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(horizonColor, bottomColor, clamp(-h * 4.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this._skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this._skyMesh.frustumCulled = false;
    this.scene.add(this._skyMesh);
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

    if (this._skyMesh) {
      this._skyMesh.position.set(x, 0, z);
    }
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
          if (mat && !disposedMats.has(mat)) {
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
