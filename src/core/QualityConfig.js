const SETTINGS_KEY = 'last_zone_settings_v2';

export const QualityPresets = Object.freeze({
  LOW: {
    label: 'LOW',
    maxPixelRatio: 1.0,
    shadowMapSize: 512,
    shadowsEnabled: false,
    shadowFrustum: 36,
    shadowRadius: 1.8,
    fogDensity: 0.0042,
    farClip: 580,
    postProcess: false,
    environmentIntensity: 0.78,
  },
  MEDIUM: {
    label: 'MEDIUM',
    maxPixelRatio: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    shadowFrustum: 42,
    shadowRadius: 2.6,
    fogDensity: 0.0035,
    farClip: 740,
    postProcess: 'GRADE',
    environmentIntensity: 0.92,
  },
  HIGH: {
    label: 'HIGH',
    maxPixelRatio: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    shadowFrustum: 54,
    shadowRadius: 3.4,
    fogDensity: 0.0029,
    farClip: 880,
    postProcess: 'FULL',
    environmentIntensity: 1.0,
  },
  ULTRA: {
    label: 'ULTRA',
    maxPixelRatio: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    shadowFrustum: 66,
    shadowRadius: 3.6,
    fogDensity: 0.0026,
    farClip: 980,
    postProcess: 'FULL',
    environmentIntensity: 1.05,
  },
});

export function loadUserSettings(defaultIsMobile) {
  const defaults = {
    qualityPreset: defaultIsMobile ? 'MEDIUM' : 'HIGH',
    mouseSensitivity: 0.0022,
    mobileSensitivity: 0.0042,
    tpsDistance: 3.35,
    masterVolume: 0.75,
    musicVolume: 0.55,
    sfxVolume: 0.85,
    weaponVolume: 0.9,
    environmentVolume: 0.65,
    uiVolume: 0.8,
    muted: false,
    autoLoot: true,
    touchOverride: 'auto',
    aimAssist: 'MEDIUM',
    hudScale: 1.0,
    hudOpacity: 1.0,
    hudLayout: 'DEFAULT',
    crosshairStyle: 'TACTICAL',
    crosshairColor: '#ffffff',
    dualSideCamera: true,
    selectedMap: 'VEYRON_ISLAND',
    hudCustomPositions: {},
    serverUrl: '',
  };

  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      qualityPreset: QualityPresets[parsed.qualityPreset]
        ? parsed.qualityPreset
        : defaults.qualityPreset,
    };
  } catch {
    return defaults;
  }
}

export function saveUserSettings(settings) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {
    // Ignore storage quota / private mode issues
  }
}

/**
 * Graphics and performance profile tuned for Android mobile and desktop browsers.
 */
export function detectQualityProfile() {
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile|WebView|wv/i.test(ua);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0 || isMobileUA);
  const isSmallScreen =
    typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 768;

  // Treat Android/iOS/WebView as mobile even when Desktop Mode is enabled to prevent VRAM OOM crashes.
  const isMobile = isMobileUA || (isTouchDevice && isSmallScreen);
  const settings = loadUserSettings(isMobile);
  const preset = QualityPresets[settings.qualityPreset] || QualityPresets.MEDIUM;

  return {
    isMobile,
    isMobileUA,
    isTouchDevice,
    ...preset,
    settings,
  };
}
