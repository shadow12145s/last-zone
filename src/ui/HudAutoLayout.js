const RATIO_CLASSES = [
  'aspect-portrait',
  'aspect-square',
  'aspect-standard',
  'aspect-ultrawide',
];

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatRatioLabel(w, h) {
  const r = w / Math.max(1, h);
  if (Math.abs(r - 20 / 9) < 0.08) return '20:9';
  if (Math.abs(r - 19.5 / 9) < 0.07) return '19.5:9';
  if (Math.abs(r - 21 / 9) < 0.1) return '21:9';
  if (Math.abs(r - 16 / 9) < 0.06) return '16:9';
  if (Math.abs(r - 16 / 10) < 0.06) return '16:10';
  if (Math.abs(r - 4 / 3) < 0.06) return '4:3';
  if (Math.abs(r - 9 / 16) < 0.06) return '9:16';
  if (Math.abs(r - 9 / 19.5) < 0.06) return '9:19.5';
  const g = gcd(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${r.toFixed(2)}:1`;
}

/**
 * Pure computation of aspect-ratio HUD layout metrics (exportable for tests).
 */
export function computeHudLayoutMetrics(width, height) {
  const w = Math.max(320, Number(width) || 1280);
  const h = Math.max(320, Number(height) || 720);
  const ratio = w / h;

  let bucket = 'standard';
  let sidePad = 16;
  let bottomPad = 16;
  let topPad = 12;
  let minimapSize = 112;
  let joySize = 98;
  let fireSize = 72;
  let btnSm = 48;
  let btnXs = 44;

  if (ratio < 0.92) {
    // Portrait phone
    bucket = 'portrait';
    sidePad = 10;
    bottomPad = 14;
    topPad = 10;
    minimapSize = Math.round(Math.max(76, Math.min(96, w * 0.22)));
    joySize = Math.round(Math.max(82, Math.min(98, w * 0.23)));
    fireSize = Math.round(Math.max(60, Math.min(70, w * 0.17)));
    btnSm = 44;
    btnXs = 44;
  } else if (ratio < 1.38) {
    // Square / 4:3 tablet / foldable
    bucket = 'square';
    sidePad = 18;
    bottomPad = 18;
    topPad = 14;
    minimapSize = Math.round(Math.max(96, Math.min(120, h * 0.17)));
    joySize = 102;
    fireSize = 72;
    btnSm = 48;
    btnXs = 44;
  } else if (ratio >= 1.92) {
    // Ultrawide / tall 19.5:9 / 20:9 / 21:9 phone in landscape
    bucket = 'ultrawide';
    sidePad = Math.round(Math.max(22, Math.min(64, w * 0.042)));
    bottomPad = h < 500 ? 10 : 18;
    topPad = h < 500 ? 8 : 12;
    minimapSize = h < 500 ? 84 : 114;
    joySize = h < 500 ? 88 : 102;
    fireSize = h < 500 ? 64 : 74;
    btnSm = h < 500 ? 44 : 48;
    btnXs = 44;
  } else {
    // Standard 16:9 / 16:10
    bucket = 'standard';
    sidePad = h < 500 ? 14 : 20;
    bottomPad = h < 500 ? 10 : 18;
    topPad = h < 500 ? 8 : 12;
    minimapSize = h < 500 ? 86 : Math.round(Math.max(96, Math.min(124, h * 0.17)));
    joySize = h < 500 ? 88 : 102;
    fireSize = h < 500 ? 64 : 74;
    btnSm = h < 500 ? 44 : 48;
    btnXs = 44;
  }

  // Smooth proportional scale anchored to 1280x720 design baseline
  const rawScale = Math.min(w / 1180, h / 660);
  const autoScale = Number(
    Math.max(0.82, Math.min(1.12, bucket === 'portrait' ? Math.max(0.84, w / 460) : rawScale)).toFixed(3)
  );

  return {
    width: w,
    height: h,
    ratio: Number(ratio.toFixed(3)),
    ratioLabel: formatRatioLabel(w, h),
    bucket,
    className: `aspect-${bucket}`,
    autoScale,
    sidePad,
    bottomPad,
    topPad,
    minimapSize,
    joySize,
    fireSize,
    btnSm,
    btnXs,
  };
}

/**
 * Automatically adapts the gameplay HUD layout, thumb spacing, minimap size,
 * and scale whenever the viewport aspect ratio or orientation changes.
 */
export class HudAutoLayout {
  constructor(hudRoot, options = {}) {
    this.hudRoot = hudRoot;
    this.badgeEl = options.badgeEl || null;
    this.onLayoutChange = options.onLayoutChange || null;
    this.current = null;

    this._boundUpdate = () => this.update();
    this._ro = null;
  }

  start() {
    if (typeof window === 'undefined' || !this.hudRoot) return;
    window.addEventListener('resize', this._boundUpdate, { passive: true });
    window.addEventListener('orientationchange', this._boundUpdate, { passive: true });
    window.visualViewport?.addEventListener?.('resize', this._boundUpdate, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._boundUpdate);
      this._ro.observe(document.documentElement);
    }
    this.update();
  }

  update() {
    if (typeof window === 'undefined' || !this.hudRoot) return null;
    const vv = window.visualViewport;
    const w = vv?.width || window.innerWidth || 1280;
    const h = vv?.height || window.innerHeight || 720;
    const metrics = computeHudLayoutMetrics(w, h);
    this.current = metrics;

    for (const cls of RATIO_CLASSES) {
      this.hudRoot.classList.toggle(cls, cls === metrics.className);
    }
    this.hudRoot.style.setProperty('--hud-auto-scale', String(metrics.autoScale));
    this.hudRoot.style.setProperty('--hud-side-pad', `${metrics.sidePad}px`);
    this.hudRoot.style.setProperty('--hud-bottom-pad', `${metrics.bottomPad}px`);
    this.hudRoot.style.setProperty('--hud-top-pad', `${metrics.topPad}px`);
    this.hudRoot.style.setProperty('--hud-minimap-size', `${metrics.minimapSize}px`);
    this.hudRoot.style.setProperty('--hud-joy-size', `${metrics.joySize}px`);
    this.hudRoot.style.setProperty('--hud-fire-size', `${metrics.fireSize}px`);
    this.hudRoot.style.setProperty('--hud-btn-sm', `${metrics.btnSm}px`);
    this.hudRoot.style.setProperty('--hud-btn-xs', `${metrics.btnXs}px`);

    if (this.badgeEl) {
      this.badgeEl.textContent = `${metrics.ratioLabel} • ${metrics.bucket.toUpperCase()}`;
    }

    this.onLayoutChange?.(metrics);
    return metrics;
  }

  dispose() {
    if (typeof window === 'undefined') return;
    window.removeEventListener('resize', this._boundUpdate);
    window.removeEventListener('orientationchange', this._boundUpdate);
    window.visualViewport?.removeEventListener?.('resize', this._boundUpdate);
    this._ro?.disconnect();
    this._ro = null;
  }
}
