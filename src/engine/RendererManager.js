import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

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
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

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

    this.resize();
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
  }

  getAspect() {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    return width / height;
  }

  render(scene, camera) {
    this.renderer.render(scene, camera);
  }

  dispose() {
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
