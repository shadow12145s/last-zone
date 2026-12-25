import { io } from 'socket.io-client';

export const DEFAULT_ONLINE_SERVER = 'https://last-zone-online-8pxc.onrender.com';

/**
 * Genuine Socket.IO multiplayer client using locally bundled socket.io-client.
 * Never simulates fake online rooms or players when offline.
 */
export class MultiplayerClient {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.connecting = false;
    this.serverUrl = '';
    this.roomState = null;
    this.matchmakingStatus = null;
    this.handlers = {};
    this._lastSyncAt = 0;
  }

  setHandlers(handlers) {
    this.handlers = { ...this.handlers, ...handlers };
  }

  resolveServerUrl(customUrl = '') {
    const trimmed = String(customUrl || '').trim().replace(/\/+$/, '');
    if (trimmed) return trimmed;
    if (typeof window !== 'undefined' && window.location) {
      const host = String(window.location.hostname || '').toLowerCase();
      const origin = String(window.location.origin || '');
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
      const isRender = host.endsWith('.onrender.com');
      if (origin && origin !== 'null' && origin.startsWith('http') && (isLocal || isRender)) {
        return origin.replace(/\/+$/, '');
      }
      return DEFAULT_ONLINE_SERVER;
    }
    return 'http://localhost:3001';
  }

  connect(customUrl = '', profile = null) {
    const url = this.resolveServerUrl(customUrl);
    if (this.socket && this.connected && this.serverUrl === url) {
      return Promise.resolve({ ok: true, error: null });
    }

    this.disconnect();
    this.serverUrl = url;
    this.connecting = true;
    this.handlers.onConnectionChanged?.({ connected: false, connecting: true, error: null });

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok, errMsg = null) => {
        if (settled) return;
        settled = true;
        this.connecting = false;
        resolve({ ok, error: errMsg });
      };

      const socket = io(url, {
        transports: ['polling', 'websocket'],
        upgrade: true,
        reconnection: true,
        reconnectionAttempts: 6,
        reconnectionDelay: 1000,
        timeout: 15000,
        autoConnect: true,
      });
      this.socket = socket;

      const failTimeout = setTimeout(() => {
        if (!this.connected) {
          this.handlers.onConnectionChanged?.({
            connected: false,
            connecting: false,
            error: 'Server unreachable (timeout)',
          });
          done(false, 'Multiplayer server unreachable. Check internet or Settings > Server URL.');
        }
      }, 15500);

      socket.on('connect', () => {
        clearTimeout(failTimeout);
        this.connected = true;
        this.connecting = false;
        this.handlers.onConnectionChanged?.({ connected: true, connecting: false, error: null });

        if (profile && this.roomState?.roomCode) {
          socket.emit('reconnect_room', {
            roomCode: this.roomState.roomCode,
            playerId: profile.playerId,
          });
        }
        done(true, null);
      });

      socket.on('connect_error', (err) => {
        this.connected = false;
        this.connecting = false;
        const msg = err?.message || 'Unable to connect to multiplayer server';
        this.handlers.onConnectionChanged?.({ connected: false, connecting: false, error: msg });
        done(false, msg);
      });

      socket.on('disconnect', (reason) => {
        this.connected = false;
        this.handlers.onConnectionChanged?.({ connected: false, connecting: false, error: reason });
        this.handlers.onDisconnected?.(reason);
      });

      socket.on('room_state', (room) => {
        this.roomState = room;
        this.handlers.onRoomState?.(room);
      });

      socket.on('matchmaking_status', (status) => {
        this.matchmakingStatus = status;
        this.handlers.onMatchmakingStatus?.(status);
      });

      socket.on('match_phase', (payload) => {
        this.handlers.onMatchPhase?.(payload);
      });

      socket.on('player_state_broadcast', (payload) => {
        this.handlers.onRemotePlayerState?.(payload);
      });

      socket.on('player_fire_broadcast', (payload) => {
        this.handlers.onRemoteFire?.(payload);
      });

      socket.on('combat_event', (payload) => {
        this.handlers.onCombatEvent?.(payload);
      });

      socket.on('zombie_damage_broadcast', (payload) => {
        this.handlers.onZombieDamage?.(payload);
      });

      socket.on('match_results', (payload) => {
        this.handlers.onMatchResults?.(payload);
      });

      socket.on('room_error', (payload) => {
        this.handlers.onError?.(payload?.message || 'Room error');
      });
    });
  }

  _emitWithAck(event, payload = {}) {
    if (!this.socket || !this.connected) {
      return Promise.resolve({ ok: false, error: 'Not connected to multiplayer server.' });
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: 'Server request timed out.' }), 10000);
      this.socket.emit(event, payload, (res) => {
        clearTimeout(timer);
        resolve(res || { ok: true });
      });
    });
  }

  createRoom({ mode, map = 'VEYRON_ISLAND', playerId, username, level, skinId, isPrivate = true }) {
    return this._emitWithAck('create_room', { mode, map, playerId, username, level, skinId, isPrivate });
  }

  joinRoom({ roomCode, playerId, username, level, skinId }) {
    return this._emitWithAck('join_room', { roomCode, playerId, username, level, skinId });
  }

  leaveRoom() {
    this.roomState = null;
    if (!this.socket || !this.connected) return Promise.resolve({ ok: true });
    return this._emitWithAck('leave_room', {});
  }

  setReady(ready) {
    return this._emitWithAck('player_ready', { ready: Boolean(ready) });
  }

  selectTeam(teamId) {
    return this._emitWithAck('select_team', { teamId });
  }

  selectCharacter(skinId) {
    return this._emitWithAck('select_character', { skinId });
  }

  startMatch() {
    return this._emitWithAck('start_match', {});
  }

  joinMatchmaking({ mode, map = 'VEYRON_ISLAND', playerId, username, level, skinId }) {
    return this._emitWithAck('join_matchmaking', { mode, map, playerId, username, level, skinId });
  }

  cancelMatchmaking() {
    this.matchmakingStatus = null;
    if (!this.socket || !this.connected) return Promise.resolve({ ok: true });
    return this._emitWithAck('cancel_matchmaking', {});
  }

  sendPlayerState(state, nowMs = performance.now()) {
    if (!this.socket || !this.connected || !this.roomState) return;
    if (nowMs - this._lastSyncAt < 50) return; // 20Hz network sync
    this._lastSyncAt = nowMs;
    this.socket.emit('player_state', state);
  }

  sendWeaponFire(payload) {
    if (!this.socket || !this.connected || !this.roomState) return;
    this.socket.emit('player_fire', payload);
  }

  sendZombieDamage(payload) {
    if (!this.socket || !this.connected || !this.roomState) return;
    this.socket.emit('zombie_damage', payload);
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.connected = false;
    this.connecting = false;
    this.roomState = null;
    this.matchmakingStatus = null;
  }
}
