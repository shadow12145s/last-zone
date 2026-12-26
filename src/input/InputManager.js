/**
 * Cross-platform InputManager handling Desktop keyboard/mouse (Pointer Lock + drag fallback)
 * and Mobile multi-touch virtual joystick, camera drag, fire, ADS, reload, heal, jump, sprint, and camera switch.
 */
export class InputManager {
  constructor(canvas, uiElements) {
    this.canvas = canvas;
    this.ui = uiElements;

    this.enabled = false;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.fireHeld = false;
    this.fireJustPressed = false;
    this.adsHeld = false;

    this._keys = new Set();
    this._jumpQueued = false;
    this._reloadQueued = false;
    this._interactQueued = false;
    this._mobileSprintActive = false;

    this._mouseLookX = 0;
    this._mouseLookY = 0;
    this._touchLookX = 0;
    this._touchLookY = 0;

    this._isMouseDragging = false;
    this._lastMouseX = 0;
    this._lastMouseY = 0;
    this._wasPointerLocked = false;
    this._ignorePointerUnlock = false;

    this._joyTouchId = null;
    this._joyOriginX = 0;
    this._joyOriginY = 0;
    this._joyX = 0;
    this._joyY = 0;
    this._joyMaxRadius = 42;

    this._camTouchId = null;
    this._camLastX = 0;
    this._camLastY = 0;

    this._callbacks = {};
    this._listeners = [];
    this._bindEvents();
  }

  setCallbacks(callbacks) {
    this._callbacks = callbacks || {};
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.resetInputs();
    }
  }

  resetInputs() {
    this._keys.clear();
    this._jumpQueued = false;
    this._reloadQueued = false;
    this._interactQueued = false;
    this._mobileSprintActive = false;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.fireHeld = false;
    this.fireJustPressed = false;
    this.adsHeld = false;
    this._mouseLookX = 0;
    this._mouseLookY = 0;
    this._touchLookX = 0;
    this._touchLookY = 0;
    this._isMouseDragging = false;
    this._joyTouchId = null;
    this._camTouchId = null;
    this._joyX = 0;
    this._joyY = 0;
    this._updateJoystickVisual(0, 0);
    this.ui.touchSprintBtn?.classList.remove('active');
    this.ui.touchAimBtn?.classList.remove('active');
  }

  requestPointerLock() {
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Drag fallback remains active
      }
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
      this._ignorePointerUnlock = true;
      document.exitPointerLock();
    }
  }

  consumeJump() {
    if (this._jumpQueued) {
      this._jumpQueued = false;
      return true;
    }
    return false;
  }

  consumeReload() {
    if (this._reloadQueued) {
      this._reloadQueued = false;
      return true;
    }
    return false;
  }

  consumeInteract() {
    if (this._interactQueued) {
      this._interactQueued = false;
      return true;
    }
    return false;
  }

  consumeFireJustPressed() {
    if (this.fireJustPressed) {
      this.fireJustPressed = false;
      return true;
    }
    return false;
  }

  consumeLookDeltas() {
    const out = {
      mouseX: this._mouseLookX,
      mouseY: this._mouseLookY,
      touchX: this._touchLookX,
      touchY: this._touchLookY,
    };
    this._mouseLookX = 0;
    this._mouseLookY = 0;
    this._touchLookX = 0;
    this._touchLookY = 0;
    return out;
  }

  updateMovementVector() {
    let kx = 0;
    let ky = 0;

    if (this._keys.has('KeyA') || this._keys.has('ArrowLeft')) kx -= 1;
    if (this._keys.has('KeyD') || this._keys.has('ArrowRight')) kx += 1;
    if (this._keys.has('KeyW') || this._keys.has('ArrowUp')) ky += 1;
    if (this._keys.has('KeyS') || this._keys.has('ArrowDown')) ky -= 1;

    if (kx !== 0 && ky !== 0) {
      const inv = 1 / Math.SQRT2;
      kx *= inv;
      ky *= inv;
    }

    const combinedX = kx + this._joyX;
    const combinedY = ky + this._joyY;
    const mag = Math.hypot(combinedX, combinedY);

    if (mag > 1) {
      this.moveX = combinedX / mag;
      this.moveY = combinedY / mag;
    } else {
      this.moveX = combinedX;
      this.moveY = combinedY;
    }

    const keySprint = this._keys.has('ShiftLeft') || this._keys.has('ShiftRight');
    this.sprint = keySprint || this._mobileSprintActive;
    this.handbrake = this._keys.has('Space');
  }

  _listen(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    this._listeners.push({ target, event, handler, options });
  }

  _bindEvents() {
    this._listen(window, 'keydown', (e) => {
      if (e.code === 'Escape') {
        if (this.enabled) {
          this._callbacks.onPauseRequested?.();
        } else {
          this._callbacks.onEscapeModal?.();
        }
        return;
      }

      if (!this.enabled) return;

      if (e.code === 'KeyV' && !e.repeat) {
        this._callbacks.onToggleCamera?.();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        this._reloadQueued = true;
        return;
      }
      if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) {
        this._interactQueued = true;
        return;
      }
      if (e.code === 'KeyC' && !e.repeat) {
        this._callbacks.onToggleCrouch?.();
        return;
      }
      if (e.code === 'Digit1' && !e.repeat) {
        this._callbacks.onSwitchSlot?.(0);
        return;
      }
      if (e.code === 'Digit2' && !e.repeat) {
        this._callbacks.onSwitchSlot?.(1);
        return;
      }
      if (e.code === 'KeyQ' && !e.repeat) {
        this._callbacks.onToggleSlot?.();
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        this._callbacks.onUseMedkit?.();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        this._callbacks.onThrowGrenade?.();
        return;
      }
      if (e.code === 'KeyJ' && !e.repeat) {
        this._callbacks.onUseShield?.();
        return;
      }
      if ((e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'Tab') && !e.repeat) {
        e.preventDefault();
        this._callbacks.onToggleBackpack?.();
        return;
      }
      if (e.code === 'KeyX' && !e.repeat) {
        this._callbacks.onDropWeapon?.();
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        this._jumpQueued = true;
      }

      this._keys.add(e.code);
    });

    this._listen(window, 'keyup', (e) => {
      this._keys.delete(e.code);
    });

    this._listen(window, 'blur', () => this.resetInputs());
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) this.resetInputs();
    });

    // Mouse fire/ADS (Pointer Lock) + drag fallback
    this._listen(this.canvas, 'mousedown', (e) => {
      if (!this.enabled) return;
      this._callbacks.onUserInteract?.();

      if (e.button === 0) {
        if (document.pointerLockElement === this.canvas) {
          this.fireHeld = true;
          this.fireJustPressed = true;
        } else {
          this.requestPointerLock();
          this._isMouseDragging = true;
          this._lastMouseX = e.clientX;
          this._lastMouseY = e.clientY;
        }
      } else if (e.button === 2) {
        this.adsHeld = true;
      }
    });

    this._listen(window, 'mouseup', (e) => {
      if (e.button === 0) {
        this._isMouseDragging = false;
        if (!this._keys.has('KeyF')) {
          this.fireHeld = false;
        }
      } else if (e.button === 2) {
        this.adsHeld = false;
      }
    });

    this._listen(window, 'mousemove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement === this.canvas) {
        this._mouseLookX += e.movementX || 0;
        this._mouseLookY += e.movementY || 0;
      } else if (this._isMouseDragging) {
        const dx = e.clientX - this._lastMouseX;
        const dy = e.clientY - this._lastMouseY;
        this._lastMouseX = e.clientX;
        this._lastMouseY = e.clientY;
        this._mouseLookX += dx;
        this._mouseLookY += dy;
      }
    });

    this._listen(document, 'pointerlockchange', () => {
      const isLocked = document.pointerLockElement === this.canvas;
      if (!isLocked) {
        this._isMouseDragging = false;
        this.fireHeld = false;
        this.adsHeld = false;
        if (this._wasPointerLocked && !this._ignorePointerUnlock && this.enabled) {
          this._callbacks.onPauseRequested?.();
        }
        this._ignorePointerUnlock = false;
      }
      this._wasPointerLocked = isLocked;
    });

    this._listen(this.canvas, 'contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });

    this._listen(
      this.canvas,
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this._callbacks.onWheelZoom?.(e.deltaY);
      },
      { passive: false }
    );

    // Mobile Virtual Joystick (with smart overflow -> dual-side camera drag!)
    const joyZone = this.ui.joystickZone;
    if (joyZone) {
      this._listen(
        joyZone,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._callbacks.onUserInteract?.();
          const rect = this.ui.joystickBase.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.5;
          const distFromCenter = Math.hypot(e.clientX - cx, e.clientY - cy);

          // If user drags outside the joystick pad on left side, treat as camera look!
          if (distFromCenter > 68 || this._joyTouchId !== null) {
            if (this._camTouchId === null) {
              joyZone.setPointerCapture?.(e.pointerId);
              this._camTouchId = e.pointerId;
              this._camLastX = e.clientX;
              this._camLastY = e.clientY;
            }
            return;
          }

          joyZone.setPointerCapture?.(e.pointerId);
          this._joyTouchId = e.pointerId;
          this._joyOriginX = cx;
          this._joyOriginY = cy;
          this._updateJoystickFromPointer(e.clientX, e.clientY);
        },
        { passive: false }
      );

      this._listen(
        joyZone,
        'pointermove',
        (e) => {
          if (!this.enabled) return;
          if (e.pointerId === this._joyTouchId) {
            e.preventDefault();
            this._updateJoystickFromPointer(e.clientX, e.clientY);
          } else if (e.pointerId === this._camTouchId) {
            e.preventDefault();
            const dx = e.clientX - this._camLastX;
            const dy = e.clientY - this._camLastY;
            this._camLastX = e.clientX;
            this._camLastY = e.clientY;
            this._touchLookX += dx;
            this._touchLookY += dy;
          }
        },
        { passive: false }
      );

      const endJoystick = (e) => {
        if (e.pointerId === this._joyTouchId) {
          this._joyTouchId = null;
          this._joyX = 0;
          this._joyY = 0;
          this._updateJoystickVisual(0, 0);
        } else if (e.pointerId === this._camTouchId) {
          this._camTouchId = null;
        }
      };
      this._listen(joyZone, 'pointerup', endJoystick);
      this._listen(joyZone, 'pointercancel', endJoystick);
      this._listen(joyZone, 'lostpointercapture', endJoystick);
    }

    // Dual-Side Mobile Camera Drag Zones (Left upper + Right full side!)
    const bindCamZone = (zone) => {
      if (!zone) return;
      this._listen(
        zone,
        'pointerdown',
        (e) => {
          if (!this.enabled || this._camTouchId !== null) return;
          e.preventDefault();
          this._callbacks.onUserInteract?.();
          zone.setPointerCapture?.(e.pointerId);
          this._camTouchId = e.pointerId;
          this._camLastX = e.clientX;
          this._camLastY = e.clientY;
        },
        { passive: false }
      );

      this._listen(
        zone,
        'pointermove',
        (e) => {
          if (!this.enabled || e.pointerId !== this._camTouchId) return;
          e.preventDefault();
          const dx = e.clientX - this._camLastX;
          const dy = e.clientY - this._camLastY;
          this._camLastX = e.clientX;
          this._camLastY = e.clientY;
          this._touchLookX += dx;
          this._touchLookY += dy;
        },
        { passive: false }
      );

      const endCamDrag = (e) => {
        if (e.pointerId === this._camTouchId) {
          this._camTouchId = null;
        }
      };
      this._listen(zone, 'pointerup', endCamDrag);
      this._listen(zone, 'pointercancel', endCamDrag);
      this._listen(zone, 'lostpointercapture', endCamDrag);
    };

    bindCamZone(this.ui.cameraDragZone);
    bindCamZone(this.ui.cameraDragZoneLeft);

    // Mobile Action Buttons
    if (this.ui.touchFireBtn) {
      this._listen(
        this.ui.touchFireBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._callbacks.onUserInteract?.();
          this.ui.touchFireBtn.setPointerCapture?.(e.pointerId);
          this.fireHeld = true;
          this.fireJustPressed = true;
        },
        { passive: false }
      );
      const releaseFire = () => {
        this.fireHeld = false;
      };
      this._listen(this.ui.touchFireBtn, 'pointerup', releaseFire);
      this._listen(this.ui.touchFireBtn, 'pointercancel', releaseFire);
      this._listen(this.ui.touchFireBtn, 'lostpointercapture', releaseFire);
    }

    if (this.ui.touchAimBtn) {
      this._listen(
        this.ui.touchAimBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this.adsHeld = !this.adsHeld;
          this.ui.touchAimBtn.classList.toggle('active', this.adsHeld);
        },
        { passive: false }
      );
    }

    if (this.ui.touchReloadBtn) {
      this._listen(
        this.ui.touchReloadBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._reloadQueued = true;
        },
        { passive: false }
      );
    }

    if (this.ui.touchCrouchBtn) {
      this._listen(
        this.ui.touchCrouchBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._callbacks.onToggleCrouch?.();
        },
        { passive: false }
      );
    }

    if (this.ui.touchInteractBtn) {
      this._listen(
        this.ui.touchInteractBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._interactQueued = true;
        },
        { passive: false }
      );
    }

    if (this.ui.touchFragBtn) {
      this._listen(
        this.ui.touchFragBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._callbacks.onThrowGrenade?.();
        },
        { passive: false }
      );
    }

    if (this.ui.touchJumpBtn) {
      this._listen(
        this.ui.touchJumpBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._jumpQueued = true;
        },
        { passive: false }
      );
    }

    if (this.ui.touchSprintBtn) {
      this._listen(
        this.ui.touchSprintBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._mobileSprintActive = !this._mobileSprintActive;
          this.ui.touchSprintBtn.classList.toggle('active', this._mobileSprintActive);
        },
        { passive: false }
      );
    }

    if (this.ui.touchCamBtn) {
      this._listen(
        this.ui.touchCamBtn,
        'pointerdown',
        (e) => {
          if (!this.enabled) return;
          e.preventDefault();
          this._callbacks.onToggleCamera?.();
        },
        { passive: false }
      );
    }
  }

  _updateJoystickFromPointer(clientX, clientY) {
    const dx = clientX - this._joyOriginX;
    const dy = clientY - this._joyOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = this._joyMaxRadius;

    const clampedDist = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const nx = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
    const ny = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

    if (clampedDist / maxR < 0.14) {
      this._joyX = 0;
      this._joyY = 0;
    } else {
      this._joyX = nx / maxR;
      this._joyY = -ny / maxR;
    }

    this._updateJoystickVisual(nx, ny);
  }

  _updateJoystickVisual(offsetX, offsetY) {
    if (this.ui.joystickKnob) {
      this.ui.joystickKnob.style.transform = `translate(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px)`;
    }
  }

  dispose() {
    this.resetInputs();
    for (const item of this._listeners) {
      item.target.removeEventListener(item.event, item.handler, item.options);
    }
    this._listeners = [];
  }
}
