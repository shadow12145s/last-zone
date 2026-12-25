import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const VIGNETTE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.22 },
    uSize: { value: 0.84 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uSize;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      c.rgb *= mix(1.0, smoothstep(uSize, uSize - 0.44, d), uStrength);
      gl_FragColor = c;
    }
  `,
};

/**
 * Manages the WebGLRenderer lifecycle, high-DPI crisp resolution scaling,
 * soft shadows, ResizeObserver + orientation updates, and context loss reporting.
 */
export class RendererManager {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.quality = quality;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = quality.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this._onContextLost = (event) => {
      event.preventDefault();
      console.error('[RendererManager] WebGL context lost.');
    };
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);

    this._boundResize = () => this.resize();
    window.addEventListener('resize', this._boundResize);
    window.addEventListener('orientationchange', this._boundResize);

    this._resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(this._boundResize);
      this._resizeObserver.observe(this.canvas.parentElement);
    }

    this._composer = null;
    this._bloomPass = null;
    this._composerScene = null;
    this._composerCamera = null;
    this._usePostProcessing = Boolean(
      !quality.isMobile && quality.settings?.qualityPreset === 'HIGH'
    );

    this.resize();
  }

  _ensureComposer(scene, camera) {
    if (!this._usePostProcessing) return null;
    if (this._composer && this._composerScene === scene && this._composerCamera === camera) {
      return this._composer;
    }
    this._disposeComposer();
    try {
      const parent = this.canvas.parentElement;
      const w = Math.max(1, parent?.clientWidth || window.innerWidth);
      const h = Math.max(1, parent?.clientHeight || window.innerHeight);
      const hdrTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 ? 4 : 0,
      });
      const composer = new EffectComposer(this.renderer, hdrTarget);
      const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(scene, camera));

      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.32, // restrained selective HDR bloom
        0.26, // tight halo keeps tactical silhouettes crisp
        1.08  // only emissive > 1.0 blooms, never white walls/sky
      );
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      composer.addPass(new ShaderPass(VIGNETTE_SHADER));

      this._composer = composer;
      this._bloomPass = bloom;
      this._composerScene = scene;
      this._composerCamera = camera;
      return composer;
    } catch {
      this._usePostProcessing = false;
      return null;
    }
  }

  _disposeComposer() {
    this._composer?.dispose?.();
    this._composer = null;
    this._bloomPass = null;
    this._composerScene = null;
    this._composerCamera = null;
  }

  bakeEnvironment(scene) {
    if (!scene || this._envRT) return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this._envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = this._envRT.texture;
      scene.environmentIntensity = 0.72;
      pmrem.dispose();
    } catch {
      // Fallback safely on constrained WebGL contexts
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth || window.innerWidth);
    const height = Math.max(1, parent?.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    if (this._composer) {
      this._composer.setPixelRatio(dpr);
      this._composer.setSize(width, height);
    }
    if (this._bloomPass) {
      this._bloomPass.resolution.set(width, height);
    }
  }

  getAspect() {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    return width / height;
  }

  render(scene, camera) {
    const composer = this._ensureComposer(scene, camera);
    if (composer) {
      composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  dispose() {
    this._disposeComposer();
    window.removeEventListener('resize', this._boundResize);
    window.removeEventListener('orientationchange', this._boundResize);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
    this._envRT?.dispose?.();
    this._envRT = null;
    this.renderer.dispose();
  }
}
