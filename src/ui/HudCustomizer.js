/**
 * Interactive drag-and-drop HUD Layout Editor for LAST ZONE V1.0.
 * Fixes touch accuracy by compensating for parent CSS scale transforms,
 * suppressing underlying button clicks while editing, showing a sample
 * pickup preview card, and persisting exact (x, y, scale) offsets.
 */
export class HudCustomizer {
  constructor(hudRoot, toolbarEls, onSave) {
    this.hudRoot = hudRoot;
    this.toolbar = toolbarEls.toolbar;
    this.labelEl = toolbarEls.label;
    this.btnScaleDown = toolbarEls.btnScaleDown;
    this.btnScaleUp = toolbarEls.btnScaleUp;
    this.opacityInput = toolbarEls.opacityInput;
    this.btnReset = toolbarEls.btnReset;
    this.btnDone = toolbarEls.btnDone;
    this.onSave = onSave;
    this.onOpacityChange = toolbarEls.onOpacityChange;
    this.onActiveChange = toolbarEls.onActiveChange;

    this.active = false;
    this.positions = {};
    this._selectedId = null;
    this._dragging = null;
    this._items = [];
    this._listeners = [];
    this._pickupPlaceholderAdded = false;
  }

  init(savedPositions = {}) {
    this.positions = { ...(savedPositions || {}) };
    this._items = this.hudRoot
      ? [...this.hudRoot.querySelectorAll('[data-hud-id]')]
      : [];

    this._bindToolbar();
    this.applyAll();
  }

  _listen(target, ev, fn, opts) {
    target?.addEventListener(ev, fn, opts);
    this._listeners.push({ target, ev, fn, opts });
  }

  _getParentScaleFactor(el) {
    if (!el || typeof window === 'undefined' || !window.getComputedStyle) return 1;
    let node = el.parentElement;
    let totalScale = 1;
    while (node && node !== this.hudRoot && node !== document.body) {
      const tr = window.getComputedStyle(node).transform;
      if (tr && tr.startsWith('matrix(')) {
        const parts = tr.slice(7, -1).split(',').map(Number);
        if (parts.length >= 4 && Number.isFinite(parts[0]) && parts[0] > 0.1) {
          totalScale *= parts[0];
        }
      }
      node = node.parentElement;
    }
    return Math.max(0.4, totalScale);
  }

  _bindToolbar() {
    this._listen(this.btnScaleDown, 'click', (e) => {
      e.stopPropagation();
      this._nudgeSelectedScale(-0.1);
    });
    this._listen(this.btnScaleUp, 'click', (e) => {
      e.stopPropagation();
      this._nudgeSelectedScale(0.1);
    });
    this._listen(this.opacityInput, 'input', () => {
      const val = Number(this.opacityInput?.value ?? 1);
      this.hudRoot?.style.setProperty('--hud-opacity', String(val));
      this.onOpacityChange?.(val);
    });
    this._listen(this.btnReset, 'click', (e) => {
      e.stopPropagation();
      this.positions = {};
      this.applyAll();
      if (this.labelEl) this.labelEl.textContent = 'AUTO-FITTED TO RATIO';
    });
    this._listen(this.btnDone, 'click', (e) => {
      e.stopPropagation();
      this.close();
      this.onSave?.({ ...this.positions });
    });

    // Block accidental clicks on buttons while editing HUD layout
    this._listen(
      this.hudRoot,
      'click',
      (e) => {
        if (!this.active) return;
        if (this.toolbar?.contains(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );

    for (const el of this._items) {
      const id = el.getAttribute('data-hud-id');
      this._listen(
        el,
        'pointerdown',
        (e) => {
          if (!this.active) return;
          e.preventDefault();
          e.stopPropagation();
          this._select(id);
          const cur = this.positions[id] || { x: 0, y: 0, scale: 1 };
          const parentScale = this._getParentScaleFactor(el);
          el.setPointerCapture?.(e.pointerId);
          this._dragging = {
            id,
            el,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            origX: cur.x || 0,
            origY: cur.y || 0,
            parentScale,
          };
        },
        { passive: false }
      );

      this._listen(
        el,
        'pointermove',
        (e) => {
          if (!this._dragging || e.pointerId !== this._dragging.pointerId) return;
          e.preventDefault();
          e.stopPropagation();
          const dx = (e.clientX - this._dragging.startX) / this._dragging.parentScale;
          const dy = (e.clientY - this._dragging.startY) / this._dragging.parentScale;
          const prev = this.positions[this._dragging.id] || { x: 0, y: 0, scale: 1 };
          this.positions[this._dragging.id] = {
            x: Math.round(Math.max(-420, Math.min(420, this._dragging.origX + dx))),
            y: Math.round(Math.max(-320, Math.min(320, this._dragging.origY + dy))),
            scale: prev.scale ?? 1,
          };
          this._applyOne(this._dragging.el, this._dragging.id);
        },
        { passive: false }
      );

      const endDrag = (e) => {
        if (this._dragging && e.pointerId === this._dragging.pointerId) {
          this._dragging = null;
        }
      };
      this._listen(el, 'pointerup', endDrag);
      this._listen(el, 'pointercancel', endDrag);
      this._listen(el, 'lostpointercapture', endDrag);
    }
  }

  _select(id) {
    this._selectedId = id;
    for (const el of this._items) {
      el.classList.toggle('hud-edit-selected', el.getAttribute('data-hud-id') === id);
    }
    const cfg = this.positions[id] || { scale: 1 };
    if (this.labelEl) {
      this.labelEl.textContent = `${id.toUpperCase()} (${Math.round((cfg.scale ?? 1) * 100)}%)`;
    }
  }

  _nudgeSelectedScale(delta) {
    if (!this._selectedId) return;
    const prev = this.positions[this._selectedId] || { x: 0, y: 0, scale: 1 };
    const nextScale = Math.max(0.65, Math.min(1.45, Number(((prev.scale ?? 1) + delta).toFixed(2))));
    this.positions[this._selectedId] = { ...prev, scale: nextScale };
    const el = this._items.find((i) => i.getAttribute('data-hud-id') === this._selectedId);
    if (el) this._applyOne(el, this._selectedId);
    if (this.labelEl) {
      this.labelEl.textContent = `${this._selectedId.toUpperCase()} (${Math.round(nextScale * 100)}%)`;
    }
  }

  _applyOne(el, id) {
    const cfg = this.positions[id];
    if (!cfg) {
      el.style.translate = '';
      el.style.scale = '';
      return;
    }
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const maxX = Math.round(vw * 0.38);
    const maxY = Math.round(vh * 0.36);
    const cx = Math.max(-maxX, Math.min(maxX, cfg.x || 0));
    const cy = Math.max(-maxY, Math.min(maxY, cfg.y || 0));
    el.style.translate = `${cx}px ${cy}px`;
    el.style.scale = cfg.scale && cfg.scale !== 1 ? String(cfg.scale) : '';
  }

  reclampAll() {
    this.applyAll();
  }

  applyAll(positions = null) {
    if (positions) this.positions = { ...positions };
    for (const el of this._items) {
      this._applyOne(el, el.getAttribute('data-hud-id'));
    }
  }

  open() {
    this.active = true;
    this.onActiveChange?.(true);
    this.hudRoot?.classList.remove('hidden');
    this.hudRoot?.classList.add('hud-editing');
    this.toolbar?.classList.remove('hidden');
    this.hudRoot?.querySelector('#touch-controls')?.classList.remove('hidden');

    const pickupEl = this.hudRoot?.querySelector('#pickup-list');
    if (pickupEl) {
      pickupEl.classList.remove('hidden');
      if (pickupEl.children.length === 0) {
        pickupEl.innerHTML =
          '<div class="pubg-pickup-row"><span>SAMPLE: VX-47 RIFLE</span><span class="pubg-pickup-key">E</span></div>';
        this._pickupPlaceholderAdded = true;
      }
    }

    if (this._items[0]) {
      this._select(this._items[0].getAttribute('data-hud-id'));
    }
  }

  close() {
    this.active = false;
    this._dragging = null;
    this.hudRoot?.classList.remove('hud-editing');
    this.toolbar?.classList.add('hidden');
    for (const el of this._items) {
      el.classList.remove('hud-edit-selected');
    }
    if (this._pickupPlaceholderAdded) {
      const pickupEl = this.hudRoot?.querySelector('#pickup-list');
      if (pickupEl) {
        pickupEl.innerHTML = '';
        pickupEl.classList.add('hidden');
      }
      this._pickupPlaceholderAdded = false;
    }
    this.onActiveChange?.(false);
  }

  dispose() {
    for (const item of this._listeners) {
      item.target?.removeEventListener(item.ev, item.fn, item.opts);
    }
    this._listeners = [];
  }
}
