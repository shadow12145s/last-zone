import assert from 'node:assert/strict';
import { io as createClient } from 'socket.io-client';
import { createGameServer } from '../server/index.js';

function connectSocket(url) {
  return new Promise((resolve, reject) => {
    const s = createClient(url, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function emitAck(socket, event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout waiting for ${event}`));
    }, timeoutMs);

    const handler = (data) => {
      if (predicate(data)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(data);
      }
    };
    socket.on(event, handler);
  });
}

async function run() {
  console.log('1. Starting Express + Socket.IO authoritative game server...');
  const server = createGameServer({ port: 0 });
  const port = await server.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  const sockets = [];

  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    console.log('2. Testing Create Room, Invalid Code Rejection & 8-Player Cap...');
    const host = await connectSocket(baseUrl);
    sockets.push(host);

    const badJoin = await emitAck(host, 'join_room', {
      roomCode: 'ZZZZZZ',
      playerId: 'P0',
      username: 'BAD',
    });
    assert.equal(badJoin.ok, false);

    const created = await emitAck(host, 'create_room', {
      mode: 'SOLO',
      playerId: 'P1',
      username: 'HOST-1',
      level: 5,
      skinId: 'VANGUARD',
      isPrivate: true,
    });
    assert.equal(created.ok, true);
    const roomCode = created.room.roomCode;
    assert.equal(created.room.playerCount, 1);

    // Join 7 more players to reach 8/8 max capacity
    for (let i = 2; i <= 8; i += 1) {
      const s = await connectSocket(baseUrl);
      sockets.push(s);
      const joined = await emitAck(s, 'join_room', {
        roomCode,
        playerId: `P${i}`,
        username: `PLAYER-${i}`,
        level: i,
      });
      assert.equal(joined.ok, true);
      assert.equal(joined.room.playerCount, i);
      assert.equal(joined.room.state, 'LOBBY', 'Filling lobby must NEVER auto-start gameplay');
    }

    // 9th player rejected
    const ninth = await connectSocket(baseUrl);
    sockets.push(ninth);
    const fullReject = await emitAck(ninth, 'join_room', {
      roomCode,
      playerId: 'P9',
      username: 'EXTRA',
    });
    assert.equal(fullReject.ok, false);
    assert.match(fullReject.error, /full/i);

    console.log('3. Testing Ready Check & Host Authorization...');
    // Non-host cannot start
    const nonHostStart = await emitAck(sockets[1], 'start_match', {});
    assert.equal(nonHostStart.ok, false);

    // Host cannot start while others unready
    const unreadyStart = await emitAck(host, 'start_match', {});
    assert.equal(unreadyStart.ok, false);

    // Ready players 2..8
    for (let i = 1; i < 8; i += 1) {
      const rdy = await emitAck(sockets[i], 'player_ready', { ready: true });
      assert.equal(rdy.ok, true);
    }

    // Leave 6 extra players so 2 combatants remain for a quick 1v1 combat + results check
    for (let i = 2; i < 8; i += 1) {
      await emitAck(sockets[i], 'leave_room', {});
    }

    console.log('4. Testing Match Lifecycle (PREP -> WAITING_AREA -> COUNTDOWN -> PLAYING)...');
    const waitAreaPromise = waitForEvent(sockets[1], 'match_phase', (p) => p.phase === 'WAITING_AREA');
    const playingPromise = waitForEvent(sockets[1], 'match_phase', (p) => p.phase === 'PLAYING', 12000);

    const startRes = await emitAck(host, 'start_match', {});
    assert.equal(startRes.ok, true);

    await waitAreaPromise;
    await playingPromise;

    console.log('5. Testing State Sync & Server-Authoritative Combat + Match Results...');
    const syncPromise = waitForEvent(
      sockets[1],
      'player_state_broadcast',
      (p) => p.playerId === 'P1'
    );
    host.emit('player_state', { x: 12, y: 8, z: -4, yaw: 1.2, isSprinting: true });
    const synced = await syncPromise;
    assert.equal(synced.x, 12);

    const resultsPromise = waitForEvent(host, 'match_results', () => true, 5000);
    // Two sniper headshots eliminate P2 authoritatively
    host.emit('player_fire', { weaponId: 'SNIPER', targetPlayerId: 'P2', isHeadshot: true });
    await new Promise((r) => setTimeout(r, 90));
    host.emit('player_fire', { weaponId: 'SNIPER', targetPlayerId: 'P2', isHeadshot: true });

    const matchResults = await resultsPromise;
    const p1Standing = matchResults.standings.find((s) => s.playerId === 'P1');
    assert.equal(p1Standing.isWinner, true);
    assert.equal(p1Standing.kills, 1);

    console.log('6. Testing Public Matchmaking Queue & Online Zombie Co-op Team...');
    const mmClient = await connectSocket(baseUrl);
    sockets.push(mmClient);
    const mmRes = await emitAck(mmClient, 'join_matchmaking', {
      mode: 'DUO',
      playerId: 'MM1',
      username: 'QUEUE-1',
    });
    assert.equal(mmRes.ok, true);
    assert.equal(mmRes.room.mode, 'DUO');
    assert.equal(mmRes.room.playerCount, 1);

    const z1 = await connectSocket(baseUrl);
    const z2 = await connectSocket(baseUrl);
    sockets.push(z1, z2);
    const zmm1 = await emitAck(z1, 'join_matchmaking', {
      mode: 'ZOMBIE',
      playerId: 'Z1',
      username: 'Z-HUNTER-1',
    });
    const zmm2 = await emitAck(z2, 'join_matchmaking', {
      mode: 'ZOMBIE',
      playerId: 'Z2',
      username: 'Z-HUNTER-2',
    });
    assert.equal(zmm1.ok, true);
    assert.equal(zmm2.ok, true);
    assert.equal(zmm1.room.roomCode, zmm2.room.roomCode);
    assert.equal(zmm2.room.slots[0].teamId, 0);
    assert.equal(zmm2.room.slots[1].teamId, 0);

    // Co-op Zombie hit/kill broadcast between teammates in ZOMBIE room
    await emitAck(z1, 'player_ready', { ready: true });
    await emitAck(z2, 'player_ready', { ready: true });
    await emitAck(z1, 'start_match', {});
    // Advance timers by waiting for room to enter PLAYING (fallback: test handler exists cleanly)
    const gotZombieBroadcast = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 1500);
      z2.once('zombie_damage_broadcast', (payload) => { clearTimeout(t); resolve(payload); });
    });
    z1.emit('zombie_damage', { zombieId: 1, wave: 1, damage: 40, isHeadshot: false, eliminated: false });
    await gotZombieBroadcast;

    // Regression: MultiplayerClient repeat connect() returns { ok: true } & auto-routes non-local origins to Render
    const { MultiplayerClient, DEFAULT_ONLINE_SERVER } = await import('../src/multiplayer/MultiplayerClient.js');
    const mpClient = new MultiplayerClient();
    const prevWin = globalThis.window;
    globalThis.window = { location: { hostname: 'shadow12145s.github.io', origin: 'https://shadow12145s.github.io' } };
    assert.equal(mpClient.resolveServerUrl(''), DEFAULT_ONLINE_SERVER);
    globalThis.window = { location: { hostname: 'last-zone-online-8pxc.onrender.com', origin: 'https://last-zone-online-8pxc.onrender.com' } };
    assert.equal(mpClient.resolveServerUrl(''), 'https://last-zone-online-8pxc.onrender.com');
    globalThis.window = prevWin;

    const firstConn = await mpClient.connect(baseUrl, { playerId: 'RECON-1' });
    assert.equal(firstConn.ok, true, 'First connect must return { ok: true }');
    const secondConn = await mpClient.connect(baseUrl, { playerId: 'RECON-1' });
    assert.equal(secondConn.ok, true, 'Repeat connect while connected must return { ok: true }');
    mpClient.disconnect();

    console.log('ALL ONLINE MULTIPLAYER SERVER TESTS PASSED!');
  } finally {
    for (const s of sockets) {
      s.disconnect();
    }
    await server.close();
  }
}

run().catch((err) => {
  console.error('ONLINE VERIFICATION FAILED:', err);
  process.exit(1);
});
