import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import * as THREE from 'three';

/**
 * Production GLTF/GLB Asset Loader & Skeletal AnimationMixer Controller (Batch C).
 * Supports dropping CC0 rigged characters, weapons, and vehicles into public/assets/models/
 * via manifest.json while keeping procedural meshes as instant zero-error fallbacks.
 */
export class AssetLoader {
  constructor() {
    this._loader = null;
    this._cache = new Map();     // key -> { scene, animations }
    this._manifest = null;
    this._manifestLoaded = false;
  }

  _getLoader() {
    if (!this._loader) {
      this._loader = new GLTFLoader();
    }
    return this._loader;
  }

  async loadManifest(url = './assets/models/manifest.json') {
    if (this._manifestLoaded || typeof fetch !== 'function') return this._manifest;
    this._manifestLoaded = true;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      this._manifest = await res.json();
      return this._manifest;
    } catch {
      return null;
    }
  }

  /**
   * Loads & caches a GLB/GLTF asset once; returns null cleanly if missing/offline.
   */
  async loadModel(key, url) {
    if (!url) return null;
    if (this._cache.has(key)) return this._cache.get(key);
    if (typeof window === 'undefined') return null;

    try {
      const gltf = await this._getLoader().loadAsync(url);
      gltf.scene.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      const entry = { scene: gltf.scene, animations: gltf.animations || [] };
      this._cache.set(key, entry);
      return entry;
    } catch {
      return null;
    }
  }

  /**
   * Instantiates a cached rigged character/prop using SkeletonUtils.clone()
   * and binds an AnimationMixer with smooth clip crossfading.
   */
  instantiateCharacter(key, options = {}) {
    const entry = this._cache.get(key);
    if (!entry) return null;

    const root = cloneSkinned(entry.scene);
    if (options.scale) root.scale.setScalar(options.scale);
    const mixer = entry.animations.length > 0 ? new THREE.AnimationMixer(root) : null;
    const actions = new Map();
    if (mixer) {
      for (const clip of entry.animations) {
        const normName = clip.name.toLowerCase();
        actions.set(normName, mixer.clipAction(clip));
      }
    }

    let currentAction = null;
    const playClip = (name, fadeSec = 0.16, loop = true) => {
      if (!mixer || actions.size === 0) return false;
      const targetKey = String(name || '').toLowerCase();
      let action = actions.get(targetKey);
      if (!action) {
        for (const [k, a] of actions.entries()) {
          if (k.includes(targetKey)) { action = a; break; }
        }
      }
      if (!action || action === currentAction) return Boolean(action);
      action.reset();
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      action.clampWhenFinished = !loop;
      if (currentAction) {
        currentAction.crossFadeTo(action, fadeSec, false);
      }
      action.play();
      currentAction = action;
      return true;
    };

    return {
      root,
      mixer,
      playClip,
      update: (dt) => mixer?.update(dt),
      dispose: () => {
        mixer?.stopAllAction();
        mixer?.uncacheRoot(root);
      },
    };
  }

  hasAsset(key) {
    return this._cache.has(key);
  }

  dispose() {
    for (const entry of this._cache.values()) {
      entry.scene.traverse((obj) => {
        if (obj.isMesh) {
          obj.geometry?.dispose?.();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m?.dispose?.();
        }
      });
    }
    this._cache.clear();
  }
}
