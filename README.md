# LAST ZONE V1.0 — Online & Offline 3D Battle Royale

A full-stack **3D Battle Royale** game built with **Three.js**, **Rapier 3D**, **Vite**, **Node.js**, **Express**, and **Socket.IO**, featuring both **8-Player Online Multiplayer** and **Offline Solo / Training Ground** on **Veyron Island**.

## Architecture

```text
last-zone/
├── index.html
├── package.json
├── vite.config.js
├── render.yaml
├── PROJECT_STATE.md
├── LAST_ZONE_Colab.ipynb
├── server/
│   ├── index.js                     # Express + Socket.IO server & dist/ static host
│   ├── rooms/RoomManager.js         # Authoritative rooms, ready/host checks, combat & reconnect
│   └── matchmaking/MatchmakingQueue.js
├── src/
│   ├── main.js
│   ├── core/                        # GameEngine, GameState, GameStateManager, ProfileStore, QualityConfig
│   ├── engine/                      # RendererManager, SceneManager
│   ├── physics/                     # PhysicsManager (Rapier 3D compat)
│   ├── player/                      # PlayerController, RemotePlayer
│   ├── camera/                      # CameraManager (FPS + TPS raycast collision & wheel zoom)
│   ├── input/                       # InputManager (Desktop + Android multi-touch)
│   ├── lobby/                       # LobbyStage (3D helipad showcase & 8-slot pedestals)
│   ├── gameplay/                    # TrainingTargets (Firing range targets)
│   ├── multiplayer/                 # MultiplayerClient (bundled socket.io-client)
│   ├── ai/                          # BotManager, BotController (Offline Solo AI)
│   ├── combat/                      # CombatEffectsManager
│   ├── weapons/                     # WeaponDefs
│   ├── world/                       # EnvironmentManager (incl. coastal bridge), LootManager, SafeZoneManager, TerrainNoise
│   ├── audio/                       # AudioManager (Master/Music/SFX procedural Web Audio API)
│   ├── ui/                          # UIManager, MinimapRenderer
│   └── styles/main.css
└── tests/
    ├── phase1.verify.mjs
    ├── br.verify.mjs
    └── online.verify.mjs
```

## Installation, Development & Build

```bash
# Install dependencies (pnpm)
pnpm install

# Run Express + Socket.IO server (http://localhost:3001)
pnpm run server

# Run Vite dev server (proxies /api and /socket.io to :3001)
pnpm run dev

# Run all verification suites (Phase 1, Offline BR, Online Socket.IO)
pnpm test

# Build frontend production bundle (dist/)
pnpm run build

# Start production server serving dist/ + Socket.IO
pnpm start
```

## Game Modes

- **Offline Solo**: 1 human player vs 7 AI contenders on Veyron Island (no server required).
- **Training Ground**: Offline Veyron Island movement, camera, and respawnable shooting range target practice.
- **Online Solo / Duo / Squad**: Up to 8 connected human players via Socket.IO Matchmaking (`WAITING_AREA -> COUNTDOWN -> DEPLOYMENT -> PLAYING`), team assignments, and server-authoritative combat & results.
- **Custom Room**: Create private rooms with 6-character codes, ready/unready checks, and host-controlled start.

## Controls

### Desktop
- `WASD` / Arrows: Move · `Left Shift`: Sprint · `Space`: Jump / Cut Chute
- `Mouse` (Pointer Lock or drag): Look · `Left Click` / `F`: Fire · `Right Click` / `C`: Aim (ADS)
- `V`: Switch TPS/FPS Camera · `Mouse Wheel`: TPS Camera Distance
- `R`: Reload · `E`: Pick up Loot · `1` / `2` / `Q`: Switch Weapon · `H` / `G`: Medkit / Shield · `ESC`: Pause

### Mobile / Android
- Left Virtual Joystick (Move) · Right-Side Touch Drag (Look) · `FIRE`, `AIM`, `JMP`, `RUN`, `RLD`, `CAM` · Top HUD `VOL`/`MUTE` & Pause (`II`).

## Deployment

- **Render (Node Web Service — Frontend + Socket.IO)**: Managed by [`render.yaml`](./render.yaml) (`pnpm install && pnpm test && pnpm run build`, start `pnpm start`, health check `/api/health`).
- **GitHub Pages (Static Offline + Custom Server URL)**: Automated via `.github/workflows/deploy.yml` (Note: GitHub Pages serves static assets only; connect to an external Node server in Settings > Server URL for online multiplayer).
