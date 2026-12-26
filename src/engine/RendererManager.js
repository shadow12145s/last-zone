import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getMapTheme } from './SceneManager.js';

const COLOR_GRADE_PROFILES = Object.freeze({
  VEYRON_ISLAND: {
    exposure: 1.06,
    contrast: 1.06,
    saturation: 1.11,
    brightness: 1.0,
    gamma: 1.0,
    lift: [0.97, 0.99, 1.03],   // cool crisp shadow tint
    gain: [1.03, 1.01, 0.97],   // warm sunlit highlights
    vignetteStrength: 0.18,
    vignetteSize: 0.88,
  },
  REDROCK_CANYON: {
    exposure: 1.04,
    contrast: 1.09,
    saturation: 1.13,
    brightness: 1.01,
    gamma: 0.99,
    lift: [0.95, 0.98, 1.04],   // subtle cool slate shadow separation
    gain: [1.08, 0.99, 0.91],   // golden-hour desert highlight warmth
    vignetteStrength: 0.22,
    vignetteSize: 0.86,
  },
});

/**
 * Combined linear-HDR color grading + smooth cinematic vignette shader.
 * Runs BEFORE OutputPass so tone mapping and sRGB conversion stay physically accurate.
 */
const COLOR_GRADE_VIGNETTE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.11 },
    uBrightness: { value: 1.0 },
    uGamma: { value: 1.0 },
    uLift: { value: new THREE.Vector3(0.97, 0.99, 1.03) },
    uGain: { value: new THREE.Vector3(1.03, 1.01, 0.97) },
    uVignetteStrength: { value: 0.18 },
    uVignetteSize: { value: 0.88 },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uBrightness;
    uniform float uGamma;
    uniform vec3 uLift;
    uniform vec3 uGain;
    uniform float uVignetteStrength;
    uniform float uVignetteSize;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = max(tex.rgb, vec3(0.0)) * uBrightness;

      // Split-tone lift (shadows) and gain (highlights) in linear HDR space
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float highlightWeight = smoothstep(0.18, 1.25, luma);
      vec3 toneTint = mix(uLift, uGain, highlightWeight);
      col *= toneTint;

      // Filmic pivot contrast (0.18 mid-gray pivot preserves HDR highlights)
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Gentle gamma trim (1.0 = neutral)
      if (abs(uGamma - 1.0) > 0.002) {
        col = pow(max(col, vec3(0.0001)), vec3(1.0 / max(0.4, uGamma)));
      }

      // Rec.709 saturation adjustment
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(vec3(0.0), mix(vec3(newLuma), col, uSaturation));

      // Linear-space soft vignette
      float d = distance(vUv, vec2(0.5));
      float vig = mix(1.0, smoothstep(uVignetteSize, uVignetteSize - 0.46, d), uVignetteStrength);
      col *= vig;

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

/**
 * Generates an outdoor HDR sky-dome scene for PMREMGenerator so reflections and
 * diffuse IBL match the active map's sky, sun lobe, horizon, and ground bounce.
 */
function buildProceduralEnvScene(mapId) {
  const theme = getMapTheme(mapId);
  const envScene = new THREE.Scene();

  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(theme.skyTop).multiplyScalar(1.35) },
      horizonColor: { value: new THREE.Color(theme.skyHorizon).multiplyScalar(1.45) },
      sunGlowColor: { value: new THREE.Color(theme.skySunGlow).multiplyScalar(2.6) },
      bottomColor: { value: new THREE.Color(theme.hemiGround).multiplyScalar(0.85) },
      sunDir: { value: sunDir },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunGlowColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(max(0.0001, h), 0.55))
          : mix(horizonColor * 0.65, bottomColor, smoothstep(0.0, -0.55, h));
        float sunDot = max(dot(vDir, sunDir), 0.0);
        // Broad atmospheric sun scatter + intense HDR specular sun disc for metallic PBR glint
        col += sunGlowColor * pow(max(0.0001, sunDot), 7.0) * 0.85;
        col += vec3(6.5, 5.8, 4.6) * smoothstep(0.985, 0.996, sunDot);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Subtle bright cloud strip ring near upper horizon for richer metallic reflections
  const cloudRingGeo = new THREE.TorusGeometry(14, 1.6, 6, 20);
  cloudRingGeo.rotateX(Math.PI * 0.5);
  const cloudRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.skyHorizon).multiplyScalar(1.35),
  });
  const cloudRing = new THREE.Mesh(cloudRingGeo, cloudRingMat);
  cloudRing.position.y = 6.5;
  envScene.add(cloudRing);

  return { envScene, dispose: () => { domeGeo.dispose(); domeMat.dispose(); cloudRingGeo.dispose(); cloudRingMat.dispose(); } };
}

/**
 * Manages the WebGLRenderer lifecycle, outdoor procedural HDRI IBL baking,
 * high-DPI scaling, soft PCF shadows, linear-space HDR bloom + color grading,
 * and context loss recovery.
 */
export class RendererManager {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.quality = quality;
    this.activeMapId = quality?.settings?.selectedMap || 'VEYRON_ISLAND';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure =
      COLOR_GRADE_PROFILES[this.activeMapId]?.exposure ?? 1.06;
    this.renderer.shadowMap.enabled = Boolean(quality.shadowsEnabled);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this._contextLost = false;
    this._onContextLost = (event) => {
      event.preventDefault();
      this._contextLost = true;
      console.error('[RendererManager] WebGL context lost.');
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      this._disposeComposer();
      this.resize();
      console.info('[RendererManager] WebGL context restored.');
    };
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

    this._boundResize = () => this.resize();
    window.addEventListener('resize', this._boundResize);
    window.addEventListener('orientationchange', this._boundResize);

    this._resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(this._boundResize);
      this._resizeObserver.observe(this.canvas.parentElement);
    }

    this._envCache = new Map();
    this._composer = null;
    this._bloomPass = null;
    this._gradePass = null;
    this._composerScene = null;
    this._composerCamera = null;
    this._postMode = this._resolvePostMode(quality);

    this.resize();
  }

  _resolvePostMode(quality) {
    if (!quality) return false;
    if (quality.postProcess === 'FULL' && !quality.isMobile) return 'FULL';
    if (quality.postProcess === 'FULL' || quality.postProcess === 'GRADE') return 'GRADE';
    return false;
  }

  _applyGradeUniforms(mapId) {
    const profile = COLOR_GRADE_PROFILES[mapId] || COLOR_GRADE_PROFILES.VEYRON_ISLAND;
    this.renderer.toneMappingExposure = profile.exposure;
    if (this._gradePass?.uniforms) {
      const u = this._gradePass.uniforms;
      u.uContrast.value = profile.contrast;
      u.uSaturation.value = profile.saturation;
      u.uBrightness.value = profile.brightness ?? 1.0;
      u.uGamma.value = profile.gamma ?? 1.0;
      u.uLift.value.set(...profile.lift);
      u.uGain.value.set(...profile.gain);
      u.uVignetteStrength.value = profile.vignetteStrength;
      u.uVignetteSize.value = profile.vignetteSize;
    }
  }

  setColorGradingOverrides(opts = {}) {
    if (Number.isFinite(opts.exposure)) this.renderer.toneMappingExposure = opts.exposure;
    const u = this._gradePass?.uniforms;
    if (!u) return;
    if (Number.isFinite(opts.contrast)) u.uContrast.value = opts.contrast;
    if (Number.isFinite(opts.saturation)) u.uSaturation.value = opts.saturation;
    if (Number.isFinite(opts.brightness)) u.uBrightness.value = opts.brightness;
    if (Number.isFinite(opts.gamma)) u.uGamma.value = opts.gamma;
    if (Number.isFinite(opts.vignetteStrength)) u.uVignetteStrength.value = opts.vignetteStrength;
  }

  _ensureComposer(scene, camera) {
    if (!this._postMode) return null;
    if (this._composer && this._composerScene === scene && this._composerCamera === camera) {
      return this._composer;
    }
    this._disposeComposer();
    try {
      const parent = this.canvas.parentElement;
      const w = Math.max(1, parent?.clientWidth || window.innerWidth);
      const h = Math.max(1, parent?.clientHeight || window.innerHeight);
      const isFull = this._postMode === 'FULL';

      // Never allocate heavy 4x MSAA HDR targets on mobile/Android WebView (prevents OOM process kill)
      const safeSamples =
        isFull && !this.quality?.isMobile && this.renderer.capabilities.isWebGL2 ? 2 : 0;
      const hdrTarget = new THREE.WebGLRenderTarget(w, h, {
        type: this.quality?.isMobile ? THREE.UnsignedByteType : THREE.HalfFloatType,
        samples: safeSamples,
      });
      const composer = new EffectComposer(this.renderer, hdrTarget);
      const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(scene, camera));

      let bloom = null;
      if (isFull) {
        bloom = new UnrealBloomPass(
          new THREE.Vector2(w, h),
          0.3,  // restrained selective HDR bloom
          0.26, // tight halo keeps tactical silhouettes crisp
          1.12  // only true HDR emissive & sun specular glints bloom
        );
        composer.addPass(bloom);
      }

      // Linear-space color grading + vignette BEFORE OutputPass (fixes gamma darkening bug)
      const gradePass = new ShaderPass(COLOR_GRADE_VIGNETTE_SHADER);
      composer.addPass(gradePass);
      composer.addPass(new OutputPass());

      this._composer = composer;
      this._bloomPass = bloom;
      this._gradePass = gradePass;
      this._composerScene = scene;
      this._composerCamera = camera;
      this._applyGradeUniforms(this.activeMapId);
      return composer;
    } catch {
      this._postMode = false;
      return null;
    }
  }

  _disposeComposer() {
    this._composer?.dispose?.();
    this._composer = null;
    this._bloomPass = null;
    this._gradePass = null;
    this._composerScene = null;
    this._composerCamera = null;
  }

  bakeEnvironment(scene, mapId = this.activeMapId) {
    if (!scene) return;
    const key = mapId === 'REDROCK_CANYON' ? 'REDROCK_CANYON' : 'VEYRON_ISLAND';
    this.activeMapId = key;
    const theme = getMapTheme(key);

    if (!this._envCache.has(key)) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader?.();
        const { envScene, dispose } = buildProceduralEnvScene(key);
        const envRT = pmrem.fromScene(envScene, 0.025);
        dispose();
        pmrem.dispose();
        this._envCache.set(key, envRT);
      } catch {
        // Fallback safely on constrained WebGL contexts
        return;
      }
    }

    const cached = this._envCache.get(key);
    if (cached) {
      scene.environment = cached.texture;
      const qualityScale = this.quality?.environmentIntensity ?? 0.92;
      scene.environmentIntensity = (theme.envIntensity ?? 0.92) * qualityScale;
    }
    this._applyGradeUniforms(key);
  }

  setMapTheme(mapId, scene) {
    const key = mapId === 'REDROCK_CANYON' ? 'REDROCK_CANYON' : 'VEYRON_ISLAND';
    this.activeMapId = key;
    if (scene) {
      this.bakeEnvironment(scene, key);
    } else {
      this._applyGradeUniforms(key);
    }
  }

  updateQuality(quality, scene) {
    this.quality = quality;
    this.renderer.shadowMap.enabled = Boolean(quality.shadowsEnabled);
    const nextPostMode = this._resolvePostMode(quality);
    if (nextPostMode !== this._postMode) {
      this._postMode = nextPostMode;
      this._disposeComposer();
    }
    if (scene) {
      const theme = getMapTheme(this.activeMapId);
      scene.environmentIntensity =
        (theme.envIntensity ?? 0.92) * (quality.environmentIntensity ?? 0.92);
    }
    this.resize();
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
    if (this._contextLost) return;
    if (this.renderer.getContext?.()?.isContextLost?.()) {
      this._contextLost = true;
      return;
    }
    const composer = this._ensureComposer(scene, camera);
    if (composer) {
      composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  getRenderStats() {
    const info = this.renderer?.info;
    if (!info) return { calls: 0, triangles: 0, geometries: 0, textures: 0 };
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
    };
  }

  dispose() {
    this._disposeComposer();
    window.removeEventListener('resize', this._boundResize);
    window.removeEventListener('orientationchange', this._boundResize);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored, false);
    for (const rt of this._envCache.values()) {
      rt?.dispose?.();
    }
    this._envCache.clear();
    this.renderer.dispose();
  }
}
