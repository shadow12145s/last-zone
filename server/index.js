import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { RoomManager } from './rooms/RoomManager.js';
import { MatchmakingQueue } from './matchmaking/MatchmakingQueue.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIST = path.resolve(__dirname, '../dist');

export function createGameServer(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3001);
  const distDir = options.distDir || DEFAULT_DIST;

  const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
    : '*';

  const app = express();
  app.use(express.json({ limit: '64kb' }));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (allowedOrigins === '*') {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST'],
    },
    pingInterval: 10000,
    pingTimeout: 5000,
  });

  const roomManager = new RoomManager(io);
  const matchmaking = new MatchmakingQueue(io, roomManager);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      game: 'LAST ZONE V1.0',
      map: 'VEYRON_ISLAND',
      ...roomManager.getStats(),
    });
  });

  if (existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/(?:api|socket\.io)\b).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  io.on('connection', (socket) => {
    socket.on('create_room', (payload, ack) => {
      const res = roomManager.createRoom(socket, payload);
      ack?.(res);
    });

    socket.on('join_room', (payload, ack) => {
      const res = roomManager.joinRoom(socket, payload);
      ack?.(res);
    });

    socket.on('reconnect_room', (payload, ack) => {
      const res = roomManager.reconnectPlayer(socket, payload);
      ack?.(res);
    });

    socket.on('leave_room', (_payload, ack) => {
      const res = roomManager.leaveRoom(socket);
      ack?.(res);
    });

    socket.on('player_ready', (payload, ack) => {
      const res = roomManager.setReady(socket, payload?.ready);
      ack?.(res);
    });

    socket.on('select_team', (payload, ack) => {
      const res = roomManager.selectTeam(socket, payload?.teamId);
      ack?.(res);
    });

    socket.on('select_character', (payload, ack) => {
      const res = roomManager.selectCharacter(socket, payload?.skinId);
      ack?.(res);
    });

    socket.on('start_match', (_payload, ack) => {
      const res = roomManager.startMatch(socket);
      ack?.(res);
    });

    socket.on('join_matchmaking', (payload, ack) => {
      const res = matchmaking.enqueue(socket, payload);
      ack?.(res);
    });

    socket.on('cancel_matchmaking', (_payload, ack) => {
      const res = matchmaking.cancel(socket);
      roomManager.leaveRoom(socket);
      ack?.(res);
    });

    socket.on('player_state', (payload) => {
      roomManager.handlePlayerState(socket, payload);
    });

    socket.on('player_fire', (payload) => {
      roomManager.handlePlayerFire(socket, payload);
    });

    socket.on('zombie_damage', (payload) => {
      roomManager.handleZombieDamage(socket, payload);
    });

    socket.on('disconnect', () => {
      matchmaking.cancel(socket);
      roomManager.handleDisconnect(socket);
    });
  });

  return {
    app,
    httpServer,
    io,
    roomManager,
    matchmaking,
    start() {
      return new Promise((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        io.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const srv = createGameServer();
  srv.start().then((boundPort) => {
    console.log(`LAST ZONE Server listening on http://0.0.0.0:${boundPort}`);
  });
}
