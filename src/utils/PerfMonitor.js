/**
 * Lightweight dev-only Performance Monitor overlay (TASK 19).
 * Hidden in normal production gameplay; toggle with Ctrl+Shift+P or window.__LZ_PERF__ = true.
 * Throttles DOM writes to 2 Hz so it adds near-zero overhead even when visible.
 */
export class PerfMonitor {
  constructor() {
    this.visible = false;
    this._el = null;
    this._accum = 0;
    this._frames = 0;
    this._lastPhysicsMs = 0;
    this._lastReportMs = 0;

    this._onKeyDown = (e) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'P' || e.key === 'p')) {
        e.preventDefault();
        this.toggle();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      if (window.__LZ_PERF__ === true) this.setVisible(true);
    }
  }

  _ensureElement() {
    if (this._el || typeof document === 'undefined') return this._el;
    const el = document.createElement('div');
    el.id = 'lz-perf-monitor';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;top:52px;left:10px;z-index:95;pointer-events:none;' +
      'background:rgba(7,12,20,0.86);border:1px solid rgba(56,189,248,0.45);' +
      'border-radius:8px;padding:7px 10px;font:700 10px/1.45 ui-monospace,monospace;' +
      'color:#e2e8f0;white-space:pre;letter-spacing:0.03em;';
    document.body.appendChild(el);
    this._el = el;
    return el;
  }

  setVisible(show) {
    this.visible = Boolean(show);
    const el = this.visible ? this._ensureElement() : this._el;
    if (el) el.style.display = this.visible ? 'block' : 'none';
  }

  toggle() {
    this.setVisible(!this.visible);
  }

  recordPhysicsMs(ms) {
    this._lastPhysicsMs = ms;
  }

  update(dt, rendererManager, physicsManager, activeBots = 0) {
    if (!this.visible) return;
    this._accum += dt;
    this._frames += 1;
    if (this._accum < 0.5) return;

    const fps = Math.round(this._frames / this._accum);
    const frameMs = ((this._accum / Math.max(1, this._frames)) * 1000).toFixed(1);
    const rs = rendererManager?.getRenderStats?.() || { calls: 0, triangles: 0, geometries: 0, textures: 0 };
    const ps = physicsManager?.getStats?.() || { bodies: 0, colliders: 0 };
    const heap =
      typeof performance !== 'undefined' && performance.memory
        ? `${(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1)} MB`
        : 'n/a';

    const el = this._ensureElement();
    if (el) {
      el.textContent =
        `FPS   ${fps} (${frameMs} ms)\n` +
        `DRAW  ${rs.calls} calls | ${Math.round(rs.triangles / 1000)}k tris\n` +
        `MEM   ${rs.geometries} geo | ${rs.textures} tex | ${heap}\n` +
        `PHYS  ${this._lastPhysicsMs.toFixed(2)} ms | ${ps.bodies}b/${ps.colliders}c | ${activeBots} bots`;
    }
    this._accum = 0;
    this._frames = 0;
    this._lastReportMs = performance.now?.() || 0;
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
    }
    if (this._el?.parentElement) {
      this._el.parentElement.removeChild(this._el);
    }
    this._el = null;
  }
}
