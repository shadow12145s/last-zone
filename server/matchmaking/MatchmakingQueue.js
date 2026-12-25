/**
 * Genuine Socket.IO Matchmaking Queue for SOLO, DUO, and SQUAD on Veyron Island.
 * Matches players into real non-full public rooms; never fabricates players.
 */
export class MatchmakingQueue {
  constructor(io, roomManager) {
    this.io = io;
    this.roomManager = roomManager;
    this.entries = new Map(); // socketId -> entry
  }

  enqueue(socket, payload = {}) {
    this.cancel(socket);

    const mode = ['SOLO', 'DUO', 'SQUAD', 'ZOMBIE'].includes(payload.mode) ? payload.mode : 'SOLO';
    const map = payload.map || 'VEYRON_ISLAND';

    // 1. Search for an open non-full compatible public room
    const openRoom = this.roomManager.findPublicAvailableRoom(mode, map);
    if (openRoom) {
      const joined = this.roomManager.joinRoom(socket, {
        roomCode: openRoom.roomCode,
        playerId: payload.playerId,
        username: payload.username,
        level: payload.level,
        skinId: payload.skinId,
      });
      if (joined.ok) {
        socket.emit('matchmaking_status', {
          status: 'MATCHED',
          mode,
          map,
          roomCode: openRoom.roomCode,
          playersFound: joined.room.playerCount,
          maxPlayers: 8,
        });
        return { ok: true, matched: true, room: joined.room };
      }
    }

    // 2. Otherwise open a public matchmaking room immediately and track entry cleanly
    const created = this.roomManager.createRoom(socket, {
      mode,
      map,
      isPrivate: false,
      playerId: payload.playerId,
      username: payload.username,
      level: payload.level,
      skinId: payload.skinId,
    });

    if (!created.ok) {
      return created;
    }

    socket.emit('matchmaking_status', {
      status: 'MATCHED',
      mode,
      map,
      roomCode: created.room.roomCode,
      playersFound: created.room.playerCount,
      maxPlayers: 8,
    });

    return { ok: true, matched: true, room: created.room };
  }

  cancel(socket) {
    if (this.entries.has(socket.id)) {
      this.entries.delete(socket.id);
    }
    return { ok: true };
  }
}
