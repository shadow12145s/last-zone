import {
  HIT_ZONES,
  calculateDamage,
  HitDeduplicator,
} from '../../src/combat/DamageSystem.js';

const MAX_PLAYERS = 8;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const WEAPON_DAMAGE = Object.freeze({
  SMG: 14,
  AR: 22,
  SHOTGUN: 52,
  SNIPER: 78,
  LMG: 20,
  BURST: 30,
  PISTOL: 26,
});

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `LZ${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function assignTeamForMode(mode, slotIndex) {
  if (mode === 'ZOMBIE') return 0; // All players co-op on same team against hordes
  if (mode === 'DUO') return Math.floor(slotIndex / 2); // Teams 0..3
  if (mode === 'SQUAD') return Math.floor(slotIndex / 4); // Teams 0..1
  return slotIndex; // SOLO / CUSTOM FFA default
}

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map(); // roomCode -> room
    this.socketToRoom = new Map(); // socketId -> { roomCode, playerId }
    this.disconnectTimers = new Map(); // `${roomCode}:${playerId}` -> Timeout
  }

  getRoom(roomCode) {
    if (!roomCode) return null;
    return this.rooms.get(String(roomCode).trim().toUpperCase()) || null;
  }

  _sanitizeRoom(room) {
    const slots = Array.from({ length: MAX_PLAYERS }, (_, idx) => {
      const p = room.players.find((pl) => pl.slotIndex === idx);
      if (!p) return null;
      return {
        slotIndex: p.slotIndex,
        playerId: p.playerId,
        username: p.username,
        level: p.level,
        skinId: p.skinId,
        teamId: p.teamId,
        ready: p.ready,
        connected: p.connected,
        isHost: p.playerId === room.ownerPlayerId,
        alive: p.alive,
        health: p.health,
        shield: p.shield,
        kills: p.kills,
      };
    });

    return {
      roomCode: room.roomCode,
      mode: room.mode,
      map: room.map,
      isPrivate: room.isPrivate,
      state: room.state,
      ownerPlayerId: room.ownerPlayerId,
      maxPlayers: MAX_PLAYERS,
      connectedCount: room.players.filter((p) => p.connected).length,
      playerCount: room.players.length,
      slots,
    };
  }

  broadcastRoom(room) {
    this.io.to(room.roomCode).emit('room_state', this._sanitizeRoom(room));
  }

  findPublicAvailableRoom(mode, map = 'VEYRON_ISLAND') {
    let fallback = null;
    for (const room of this.rooms.values()) {
      if (
        !room.isPrivate &&
        room.state === 'LOBBY' &&
        room.mode === mode &&
        room.players.length < MAX_PLAYERS
      ) {
        if (room.map === map) return room;
        if (!fallback) fallback = room;
      }
    }
    return fallback;
  }

  createRoom(socket, payload = {}) {
    const playerId = String(payload.playerId || '').trim();
    if (!playerId) return { ok: false, error: 'Missing playerId.' };

    // Remove previous room membership if any
    if (this.socketToRoom.has(socket.id)) {
      this.leaveRoom(socket);
    }

    const mode = ['SOLO', 'DUO', 'SQUAD', 'ZOMBIE', 'CUSTOM'].includes(payload.mode)
      ? payload.mode
      : 'SOLO';
    const map = payload.map || 'VEYRON_ISLAND';
    const roomCode = generateRoomCode(this.rooms);

    const hostPlayer = {
      socketId: socket.id,
      playerId,
      username: String(payload.username || 'HOST').slice(0, 16),
      level: Math.max(1, Number(payload.level) || 1),
      skinId: payload.skinId || 'VANGUARD',
      slotIndex: 0,
      teamId: assignTeamForMode(mode, 0),
      ready: true,
      connected: true,
      alive: true,
      health: 100,
      shield: 0,
      kills: 0,
      damageDealt: 0,
      x: 0,
      y: 12,
      z: 0,
      yaw: 0,
      lastFireMs: 0,
    };

    const room = {
      roomCode,
      mode,
      map,
      isPrivate: payload.isPrivate !== false,
      state: 'LOBBY',
      ownerPlayerId: playerId,
      players: [hostPlayer],
      matchStartedAt: 0,
      phaseTimers: [],
      zoneTimer: null,
    };

    this.rooms.set(roomCode, room);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(roomCode);
    this.broadcastRoom(room);

    return { ok: true, room: this._sanitizeRoom(room) };
  }

  joinRoom(socket, payload = {}) {
    const roomCode = String(payload.roomCode || '').trim().toUpperCase();
    const playerId = String(payload.playerId || '').trim();
    if (!roomCode || roomCode.length < 4) {
      return { ok: false, error: 'Invalid room code format.' };
    }
    if (!playerId) {
      return { ok: false, error: 'Missing playerId.' };
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: `Room "${roomCode}" not found.` };
    }

    // Check existing player (reconnection or duplicate check)
    const existing = room.players.find((p) => p.playerId === playerId);
    if (existing) {
      if (existing.connected && existing.socketId !== socket.id) {
        return { ok: false, error: 'Duplicate player registration rejected.' };
      }
      return this.reconnectPlayer(socket, { roomCode, playerId });
    }

    if (room.state !== 'LOBBY') {
      return { ok: false, error: 'Match already in progress in this room.' };
    }

    if (room.players.length >= MAX_PLAYERS) {
      return { ok: false, error: 'Room is full (8/8 players).' };
    }

    if (this.socketToRoom.has(socket.id)) {
      this.leaveRoom(socket);
    }

    const takenSlots = new Set(room.players.map((p) => p.slotIndex));
    let freeSlot = -1;
    for (let i = 0; i < MAX_PLAYERS; i += 1) {
      if (!takenSlots.has(i)) {
        freeSlot = i;
        break;
      }
    }
    if (freeSlot === -1) {
      return { ok: false, error: 'No open slots available.' };
    }

    const player = {
      socketId: socket.id,
      playerId,
      username: String(payload.username || `PLAYER-${freeSlot + 1}`).slice(0, 16),
      level: Math.max(1, Number(payload.level) || 1),
      skinId: payload.skinId || 'VANGUARD',
      slotIndex: freeSlot,
      teamId: assignTeamForMode(room.mode, freeSlot),
      ready: false,
      connected: true,
      alive: true,
      health: 100,
      shield: 0,
      kills: 0,
      damageDealt: 0,
      x: 0,
      y: 12,
      z: 0,
      yaw: 0,
      lastFireMs: 0,
    };

    room.players.push(player);
    this.socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(roomCode);
    this.broadcastRoom(room);

    return { ok: true, room: this._sanitizeRoom(room) };
  }

  reconnectPlayer(socket, payload = {}) {
    const roomCode = String(payload.roomCode || '').trim().toUpperCase();
    const playerId = String(payload.playerId || '').trim();
    const room = this.rooms.get(roomCode);
    if (!room) return { ok: false, error: 'Room expired.' };

    const player = room.players.find((p) => p.playerId === playerId);
    if (!player) return { ok: false, error: 'Player no longer in room.' };

    const timerKey = `${roomCode}:${playerId}`;
    if (this.disconnectTimers.has(timerKey)) {
      clearTimeout(this.disconnectTimers.get(timerKey));
      this.disconnectTimers.delete(timerKey);
    }

    if (player.socketId && player.socketId !== socket.id) {
      this.socketToRoom.delete(player.socketId);
    }
    player.socketId = socket.id;
    player.connected = true;
    this.socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(roomCode);
    this.broadcastRoom(room);

    if (room.state !== 'LOBBY') {
      socket.emit('match_phase', {
        phase: room.state,
        room: this._sanitizeRoom(room),
        reconnected: true,
      });
    }

    return { ok: true, room: this._sanitizeRoom(room), reconnected: true };
  }

  setReady(socket, ready) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room || room.state !== 'LOBBY') return { ok: false, error: 'Cannot change ready state now.' };

    const player = room.players.find((p) => p.playerId === ref.playerId);
    if (!player) return { ok: false, error: 'Player missing.' };

    player.ready = Boolean(ready);
    this.broadcastRoom(room);
    return { ok: true, ready: player.ready };
  }

  selectTeam(socket, teamId) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room || room.state !== 'LOBBY') return { ok: false, error: 'Team locked during match.' };
    const player = room.players.find((p) => p.playerId === ref.playerId);
    if (!player) return { ok: false, error: 'Player missing.' };

    const maxTeam = room.mode === 'SQUAD' ? 1 : room.mode === 'DUO' ? 3 : 7;
    const cleanTeam = Math.max(0, Math.min(maxTeam, Number(teamId) || 0));
    player.teamId = cleanTeam;
    this.broadcastRoom(room);
    return { ok: true, teamId: cleanTeam };
  }

  selectCharacter(socket, skinId) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: false, error: 'Room missing.' };
    const player = room.players.find((p) => p.playerId === ref.playerId);
    if (!player) return { ok: false, error: 'Player missing.' };

    player.skinId = String(skinId || 'VANGUARD');
    this.broadcastRoom(room);
    return { ok: true };
  }

  startMatch(socket) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: false, error: 'Room not found.' };

    if (room.ownerPlayerId !== ref.playerId) {
      return { ok: false, error: 'Only room host can start the match.' };
    }
    if (room.state !== 'LOBBY') {
      return { ok: false, error: 'Match already starting or active.' };
    }

    const connected = room.players.filter((p) => p.connected);
    if (connected.length < 1) {
      return { ok: false, error: 'No connected players in room.' };
    }

    const unreadyOthers = connected.filter((p) => p.playerId !== room.ownerPlayerId && !p.ready);
    if (unreadyOthers.length > 0) {
      return {
        ok: false,
        error: `Waiting on ready check: ${unreadyOthers.map((p) => p.username).join(', ')}`,
      };
    }

    this._clearRoomTimers(room);
    room.state = 'MATCH_PREPARATION';
    room.matchStartedAt = Date.now();
    for (const p of room.players) {
      p.alive = true;
      p.health = 100;
      p.shield = 0;
      p.helmetLevel = 0;
      p.helmetDurability = 0;
      p.armorLevel = 0;
      p.armorDurability = 0;
      p.kills = 0;
      p.damageDealt = 0;
      if (!p._hitDedupe) p._hitDedupe = new HitDeduplicator(64);
      else p._hitDedupe.clear();
    }

    this.broadcastRoom(room);
    this.io.to(room.roomCode).emit('match_phase', {
      phase: 'MATCH_PREPARATION',
      room: this._sanitizeRoom(room),
    });

    const t1 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode)) return;
      room.state = 'WAITING_AREA';
      this.broadcastRoom(room);
      this.io.to(room.roomCode).emit('match_phase', {
        phase: 'WAITING_AREA',
        countdownSec: 4,
        room: this._sanitizeRoom(room),
      });
    }, 650);

    const t2 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode)) return;
      room.state = 'COUNTDOWN';
      this.broadcastRoom(room);
      this.io.to(room.roomCode).emit('match_phase', {
        phase: 'COUNTDOWN',
        countdownSec: 3,
        room: this._sanitizeRoom(room),
      });
    }, 4650);

    const t3 = setTimeout(() => {
      if (!this.rooms.has(room.roomCode)) return;
      room.state = 'PLAYING';
      this.broadcastRoom(room);
      this.io.to(room.roomCode).emit('match_phase', {
        phase: 'PLAYING',
        seed: Date.now() & 0xffffff,
        room: this._sanitizeRoom(room),
      });
    }, 7650);

    room.phaseTimers.push(t1, t2, t3);
    return { ok: true };
  }

  handlePlayerState(socket, payload = {}) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    if (!room || !['WAITING_AREA', 'PLAYING'].includes(room.state)) return;

    const player = room.players.find((p) => p.playerId === ref.playerId);
    if (!player || !player.alive) return;

    const x = Number(payload.x);
    const y = Number(payload.y);
    const z = Number(payload.z);
    const yaw = Number(payload.yaw);
    if (![x, y, z, yaw].every(Number.isFinite)) return;

    // Basic world bounds sanity clamp (Veyron Island 340m)
    player.x = Math.max(-180, Math.min(180, x));
    player.y = Math.max(-5, Math.min(140, y));
    player.z = Math.max(-180, Math.min(180, z));
    player.yaw = yaw;

    socket.to(room.roomCode).emit('player_state_broadcast', {
      playerId: player.playerId,
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      isSprinting: Boolean(payload.isSprinting),
      isCrouching: Boolean(payload.isCrouching),
      isGrounded: payload.isGrounded !== false,
      isDeploying: Boolean(payload.isDeploying),
      alive: player.alive,
    });
  }

  handlePlayerFire(socket, payload = {}) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    if (!room || room.state !== 'PLAYING') return;

    const shooter = room.players.find((p) => p.playerId === ref.playerId);
    if (!shooter || !shooter.alive) return;

    const now = Date.now();
    if (now - shooter.lastFireMs < 65) return; // Rate sanity guard
    shooter.lastFireMs = now;

    const weaponId = WEAPON_DAMAGE[payload.weaponId] ? payload.weaponId : 'AR';
    socket.to(room.roomCode).emit('player_fire_broadcast', {
      playerId: shooter.playerId,
      weaponId,
      start: payload.start,
      end: payload.end,
    });

    if (!payload.targetPlayerId) return;
    const target = room.players.find((p) => p.playerId === payload.targetPlayerId && p.alive);
    if (!target) return;

    // Prevent friendly fire in DUO/SQUAD/ZOMBIE
    if ((room.mode === 'DUO' || room.mode === 'SQUAD' || room.mode === 'ZOMBIE') && target.teamId === shooter.teamId) {
      return;
    }

    // Prevent duplicate damage events from the same shotId
    if (payload.shotId) {
      if (!shooter._hitDedupe) shooter._hitDedupe = new HitDeduplicator(64);
      if (shooter._hitDedupe.hasOrAdd(String(payload.shotId))) return;
    }

    const baseDmg = WEAPON_DAMAGE[weaponId];
    const dist =
      payload.start && target.position
        ? Math.hypot(
            target.position.x - (payload.start.x || 0),
            target.position.z - (payload.start.z || 0)
          )
        : 0;
    const hitZone =
      payload.hitZone === HIT_ZONES.HEAD || payload.isHeadshot
        ? HIT_ZONES.HEAD
        : payload.hitZone === HIT_ZONES.LIMB
          ? HIT_ZONES.LIMB
          : HIT_ZONES.BODY;

    const dmgRes = calculateDamage({
      baseDamage: baseDmg,
      hitZone,
      distance: dist,
      maxRange: 185,
      applyZoneMult: true,
      helmetLevel: target.helmetLevel || 0,
      helmetDurability: target.helmetDurability || 0,
      armorLevel: target.armorLevel || 0,
      armorDurability: target.armorDurability || 0,
      shield: target.shield,
      health: target.health,
    });

    const dmg = dmgRes.finalDamage;
    target.health = dmgRes.nextHealth;
    target.shield = dmgRes.nextShield;
    target.helmetLevel = dmgRes.nextHelmetLevel;
    target.helmetDurability = dmgRes.nextHelmetDurability;
    target.armorLevel = dmgRes.nextArmorLevel;
    target.armorDurability = dmgRes.nextArmorDurability;
    shooter.damageDealt += dmg;

    const eliminated = dmgRes.eliminated;
    if (eliminated) {
      target.alive = false;
      shooter.kills += 1;
    }

    this.io.to(room.roomCode).emit('combat_event', {
      shooterId: shooter.playerId,
      shooterName: shooter.username,
      targetId: target.playerId,
      targetName: target.username,
      weaponId,
      hitZone,
      damage: dmg,
      targetHealth: target.health,
      targetShield: target.shield,
      targetHelmetLevel: target.helmetLevel,
      targetArmorLevel: target.armorLevel,
      shieldBroken: dmgRes.shieldBroken,
      helmetBroken: dmgRes.helmetBroken,
      armorBroken: dmgRes.armorBroken,
      eliminated,
      isHeadshot: hitZone === HIT_ZONES.HEAD,
    });

    if (eliminated) {
      this._checkMatchWinner(room);
    }
  }

  /**
   * Relays co-op zombie hits/eliminations to teammates in the same ZOMBIE room
   * so all players share one synchronized zombie horde HP/death state.
   */
  handleZombieDamage(socket, payload = {}) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    if (!room || room.state !== 'PLAYING' || room.mode !== 'ZOMBIE') return;

    const shooter = room.players.find((p) => p.playerId === ref.playerId && p.alive);
    if (!shooter) return;

    const zombieId = Number(payload.zombieId);
    const wave = Number(payload.wave);
    const damage = Number(payload.damage);
    if (!Number.isFinite(zombieId) || !Number.isFinite(damage) || damage <= 0 || damage > 350) {
      return;
    }

    const eliminated = Boolean(payload.eliminated);
    if (eliminated) {
      shooter.kills += 1;
    }
    shooter.damageDealt += Math.round(damage);

    socket.to(room.roomCode).emit('zombie_damage_broadcast', {
      shooterId: shooter.playerId,
      shooterName: shooter.username,
      zombieId,
      wave: Number.isFinite(wave) ? wave : 0,
      damage: Math.round(damage),
      isHeadshot: Boolean(payload.isHeadshot),
      eliminated,
    });
  }

  _checkMatchWinner(room) {
    if (room.state !== 'PLAYING') return;
    const alive = room.players.filter((p) => p.alive);

    if (room.players.length <= 1) return; // Single tester free exploration

    const aliveTeams = new Set(alive.map((p) => p.teamId));
    if (aliveTeams.size <= 1) {
      const winningTeamId = alive[0]?.teamId ?? null;
      const survivalSec = Math.max(1, Math.round((Date.now() - room.matchStartedAt) / 1000));
      room.state = 'RESULTS';
      this._clearRoomTimers(room);
      this.broadcastRoom(room);
      this.io.to(room.roomCode).emit('match_results', {
        winningTeamId,
        survivalSec,
        standings: room.players.map((p) => ({
          playerId: p.playerId,
          username: p.username,
          teamId: p.teamId,
          kills: p.kills,
          damageDealt: p.damageDealt,
          isWinner: p.teamId === winningTeamId && p.alive,
        })),
      });
    }
  }

  leaveRoom(socket) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return { ok: true };
    this.socketToRoom.delete(socket.id);
    socket.leave(ref.roomCode);

    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: true };

    const timerKey = `${ref.roomCode}:${ref.playerId}`;
    if (this.disconnectTimers.has(timerKey)) {
      clearTimeout(this.disconnectTimers.get(timerKey));
      this.disconnectTimers.delete(timerKey);
    }

    room.players = room.players.filter((p) => p.playerId !== ref.playerId);
    if (room.players.length === 0) {
      this._clearRoomTimers(room);
      this.rooms.delete(room.roomCode);
      return { ok: true };
    }

    if (room.ownerPlayerId === ref.playerId) {
      const nextHost = room.players.find((p) => p.connected) || room.players[0];
      room.ownerPlayerId = nextHost.playerId;
      nextHost.ready = true;
    }

    this.broadcastRoom(room);
    if (room.state === 'PLAYING') {
      this._checkMatchWinner(room);
    }
    return { ok: true };
  }

  handleDisconnect(socket) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    this.socketToRoom.delete(socket.id);

    const room = this.rooms.get(ref.roomCode);
    if (!room) return;

    const player = room.players.find((p) => p.playerId === ref.playerId);
    if (!player) return;

    player.connected = false;
    this.broadcastRoom(room);

    // Grace window before removing disconnected player permanently
    const graceMs = room.state === 'LOBBY' ? 15000 : 25000;
    const timerKey = `${room.roomCode}:${player.playerId}`;
    const timer = setTimeout(() => {
      this.disconnectTimers.delete(timerKey);
      const latestRoom = this.rooms.get(room.roomCode);
      if (!latestRoom) return;
      const target = latestRoom.players.find((p) => p.playerId === player.playerId);
      if (!target || target.connected) return;

      latestRoom.players = latestRoom.players.filter((p) => p.playerId !== player.playerId);
      if (latestRoom.players.length === 0) {
        this._clearRoomTimers(latestRoom);
        this.rooms.delete(latestRoom.roomCode);
        return;
      }
      if (latestRoom.ownerPlayerId === player.playerId) {
        const nextHost = latestRoom.players.find((p) => p.connected) || latestRoom.players[0];
        latestRoom.ownerPlayerId = nextHost.playerId;
        nextHost.ready = true;
      }
      this.broadcastRoom(latestRoom);
      if (latestRoom.state === 'PLAYING') {
        this._checkMatchWinner(latestRoom);
      }
    }, graceMs);

    this.disconnectTimers.set(timerKey, timer);
  }

  _clearRoomTimers(room) {
    for (const t of room.phaseTimers) {
      clearTimeout(t);
    }
    room.phaseTimers = [];
  }

  getStats() {
    let totalPlayers = 0;
    for (const r of this.rooms.values()) {
      totalPlayers += r.players.filter((p) => p.connected).length;
    }
    return { activeRooms: this.rooms.size, connectedPlayers: totalPlayers };
  }
}
