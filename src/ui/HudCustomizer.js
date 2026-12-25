/**
 * Interactive drag-and-drop HUD Layout Editor for LAST ZONE V1.0.
 * Lets players drag any major HUD cluster / touch control anywhere on screen,
 * resize individual elements (0.65x - 1.45x), reset defaults, and persist
 * exact offsets in settings (localStorage).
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

    this.active = false;
    this.positions = {};
    this._selectedId = null;
    this._dragging = null;
    this._items = [];
    this._listeners = [];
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

  _bindToolbar() {
    this._listen(this.btnScaleDown, 'click', () => this._nudgeSelectedScale(-0.1));
    this._listen(this.btnScaleUp, 'click', () => this._nudgeSelectedScale(0.1));
    this._listen(this.opacityInput, 'input', () => {
      const val = Number(this.opacityInput?.value ?? 1);
      this.hudRoot?.style.setProperty('--hud-opacity', String(val));
      this.onOpacityChange?.(val);
    });
    this._listen(this.btnReset, 'click', () => {
      this.positions = {};
      this.applyAll();
      if (this.labelEl) this.labelEl.textContent = 'RESET TO DEFAULT';
    });
    this._listen(this.btnDone, 'click', () => {
      this.close();
      this.onSave?.({ ...this.positions });
    });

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
          el.setPointerCapture?.(e.pointerId);
          this._dragging = {
            id,
            el,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            origX: cur.x || 0,
            origY: cur.y || 0,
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
          const dx = e.clientX - this._dragging.startX;
          const dy = e.clientY - this._dragging.startY;
          const prev = this.positions[this._dragging.id] || { x: 0, y: 0, scale: 1 };
          this.positions[this._dragging.id] = {
            x: Math.round(Math.max(-360, Math.min(360, this._dragging.origX + dx))),
            y: Math.round(Math.max(-280, Math.min(280, this._dragging.origY + dy))),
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
    el.style.translate = `${cfg.x || 0}px ${cfg.y || 0}px`;
    el.style.scale = cfg.scale && cfg.scale !== 1 ? String(cfg.scale) : '';
  }

  applyAll(positions = null) {
    if (positions) this.positions = { ...positions };
    for (const el of this._items) {
      this._applyOne(el, el.getAttribute('data-hud-id'));
    }
  }

  open() {
    this.active = true;
    this.hudRoot?.classList.remove('hidden');
    this.hudRoot?.classList.add('hud-editing');
    this.toolbar?.classList.remove('hidden');
    this.hudRoot?.querySelector('#touch-controls')?.classList.remove('hidden');
    this.hudRoot?.querySelector('#pickup-list')?.classList.remove('hidden');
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
  }

  dispose() {
    for (const item of this._listeners) {
      item.target?.removeEventListener(item.ev, item.fn, item.opts);
    }
    this._listeners = [];
  }
}
