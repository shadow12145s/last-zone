import * as THREE from 'three';

/**
 * Manages the WebGLRenderer lifecycle, adaptive pixel ratio, shadows,
 * viewport resizing, and context loss reporting.
 */
export class RendererManager {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.quality = quality;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !quality.isMobile,
      powerPreference: 'high-performance',
      stencil: false,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = quality.shadowsEnabled;
    this.renderer.shadowMap.type = quality.isMobile
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;

    this._onContextLost = (event) => {
      event.preventDefault();
      console.error('[RendererManager] WebGL context lost.');
    };
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);

    this._boundResize = () => this.resize();
    window.addEventListener('resize', this._boundResize);
    this.resize();
  }

  resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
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
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
    this.renderer.dispose();
  }
}
