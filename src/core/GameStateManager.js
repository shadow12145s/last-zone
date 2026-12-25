import { GameState, VALID_TRANSITIONS } from './GameState.js';

/**
 * Centralized game state machine enforcing strict lifecycle transitions.
 */
export class GameStateManager {
  constructor() {
    this._state = GameState.BOOT;
    this._listeners = new Set();
  }

  get state() {
    return this._state;
  }

  is(state) {
    return this._state === state;
  }

  /**
   * Returns true only during active gameplay/waiting simulation states.
   * Never simulates gameplay in MAIN_MENU, PLAY_MENU, MODE_SELECTION, LOBBY, MATCHMAKING, PAUSED, or RESULTS.
   */
  isSimulating() {
    return (
      this._state === GameState.WAITING_AREA ||
      this._state === GameState.DEPLOYMENT ||
      this._state === GameState.PLAYING
    );
  }

  canTransition(nextState) {
    const allowed = VALID_TRANSITIONS[this._state];
    return Array.isArray(allowed) && allowed.includes(nextState);
  }

  transition(nextState) {
    if (this._state === nextState) {
      return false;
    }

    if (!this.canTransition(nextState)) {
      throw new Error(`Invalid game state transition: ${this._state} -> ${nextState}`);
    }

    const previousState = this._state;
    this._state = nextState;

    for (const listener of this._listeners) {
      listener(nextState, previousState);
    }

    return true;
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
}
