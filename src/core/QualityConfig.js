const SETTINGS_KEY = 'last_zone_settings_v2';

export const QualityPresets = Object.freeze({
  LOW: {
    label: 'LOW',
    maxPixelRatio: 1.0,
    shadowMapSize: 512,
    shadowsEnabled: false,
    fogDensity: 0.0044,
    farClip: 580,
  },
  MEDIUM: {
    label: 'MEDIUM',
    maxPixelRatio: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    fogDensity: 0.0036,
    farClip: 740,
  },
  HIGH: {
    label: 'HIGH',
    maxPixelRatio: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogDensity: 0.003,
    farClip: 880,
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
  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  const isSmallScreen =
    typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 768;

  const isMobile = isTouchDevice && isSmallScreen;
  const settings = loadUserSettings(isMobile);
  const preset = QualityPresets[settings.qualityPreset] || QualityPresets.MEDIUM;

  return {
    isMobile,
    isTouchDevice,
    ...preset,
    settings,
  };
}
