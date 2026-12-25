# PROJECT_STATE.md — LAST ZONE V1.0

- **Current Version**: `1.0.0`
- **Codename / Map**: `LAST ZONE` / `VEYRON ISLAND`
- **Current Phase**: Phases 1–5 Complete (Foundation, Core BR Gameplay, Offline Solo & Training Ground, Express + Socket.IO 8-Player Online Multiplayer, Polish & CI/Deployment)
- **Latest Working Build**: `vite build` (`1.20s` — `dist/index.html` `38.54 kB`, `index` CSS `40.06 kB`, `vendor-net` `41.58 kB`, `index` JS `186.67 kB`, `vendor-three` `558.47 kB`, `vendor-rapier` `4,332.58 kB`)

## Implemented Features

### Frontend & Engine (`src/`)
- **Centralized GameState Machine (`src/core/GameState.js`, `src/core/GameStateManager.js`)**: `BOOT`, `LOADING`, `MAIN_MENU`, `PLAY_MENU`, `MODE_SELECTION`, `LOBBY`, `MATCHMAKING`, `MATCH_PREPARATION`, `WAITING_AREA`, `COUNTDOWN`, `MATCH_START`, `DEPLOYMENT`, `PLAYING`, `PAUSED`, `RESULTS`. Zero gameplay simulation in menus/lobby.
- **Main Menu & Progression (`index.html`, `src/core/ProfileStore.js`, `src/ui/UIManager.js`)**: 14 menu capabilities (Logo, Profile Callsign/ID, Level/XP, Credits Currency, Play, Game Modes, Character, Inventory, Shop, Settings, Events, News, Exit/Reset), persisted locally in `localStorage`.
- **Full 3D Multiplayer Lobby (`src/lobby/LobbyStage.js`)**: Coastal Veyron Island helipad stage, animated beacon/lights, drag-to-rotate hero preview, 8 real player pedestals (`1..8`) displaying connected participants only (never fake online players).
- **Veyron Island (`src/world/EnvironmentManager.js`, `src/world/TerrainNoise.js`)**: Procedural terrain + Rapier heightfield collider, coastal harbor & bridge, buildings/watchtower/bunker/warehouse, instanced pines/palms/rocks, water, sky dome, exponential fog.
- **Character, Physics & Dual Camera (`src/player/PlayerController.js`, `src/physics/PhysicsManager.js`, `src/camera/CameraManager.js`)**: Rapier 3D kinematic capsule controller, walk/sprint/jump/coyote-time, skin customization (`VANGUARD`, `RECON`, `PHANTOM`, `CRIMSON`), TPS/FPS `V` switch preserving position/velocity, TPS raycast collision avoidance, wheel/slider distance control.
- **Offline Modes (`src/core/GameEngine.js`, `src/ai/BotManager.js`, `src/gameplay/TrainingTargets.js`)**: Offline Solo vs 7 AI contenders (`BotManager`, spawned only after `MATCH_START`), Offline Training Ground with interactive moving/static steel firing range targets.
- **Online Multiplayer Client (`src/multiplayer/MultiplayerClient.js`, `src/player/RemotePlayer.js`)**: Locally bundled `socket.io-client`, Create/Join Custom Room, Room Codes, Public Matchmaking (`SOLO`/`DUO`/`SQUAD`), Team Selector, Ready/Unready, 20Hz interpolated `RemotePlayer` sync, authoritatively confirmed hits/eliminations/results, reconnection & disconnect UI.
- **Procedural Audio (`src/audio/AudioManager.js`)**: Pure Web Audio API (zero external CDN), separate `masterVolume`, `musicVolume`, `sfxVolume`, `muted`, procedural Menu/Lobby/Gameplay music tracks + ambient wind + combat/UI/movement SFX.
- **Tactical HUD, Icons & Mobile Controls (`src/ui/UIManager.js`, `src/ui/MinimapRenderer.js`, `src/input/InputManager.js`, `src/styles/main.css`)**: AAA Tactical Loading Splash with subsystem steps/tips, 6-poster Mode Grid (including `ZOMBIE MODE`), inline SVG HUD/touch controls (`>= 44px` targets), dynamic ADS/spread/reload crosshair, low-HP pulse & `STORM -X/s` damage alert, Minimap Zone Device diamonds, fullscreen toggle, Escape modal close, `visibilitychange` + `lostpointercapture` input guards, and tabular numerals across live readouts.

### Backend (`server/`)
- **`server/index.js`**: Express 5 HTTP server + Socket.IO 4.8 server + `/api/health` endpoint + static `dist/` hosting.
- **`server/rooms/RoomManager.js`**: 8-player room cap, unique room codes, duplicate/invalid-code/full-room rejection, non-auto-start ready verification, host-only `start_match`, `MATCH_PREPARATION -> WAITING_AREA -> COUNTDOWN -> PLAYING` phase orchestration, bounds-checked state relay, friendly-fire-aware `player_fire` authoritative damage & match results, disconnect grace window & `reconnect_room`.
- **`server/matchmaking/MatchmakingQueue.js`**: Compatible public room lookup/creation by `mode` (`SOLO`/`DUO`/`SQUAD`) and `map` (`VEYRON_ISLAND`).

## Dependencies (`package.json`)
- `@dimforge/rapier3d-compat`: `0.21.0`
- `three`: `0.188.0`
- `express`: `5.3.0`
- `socket.io`: `4.8.4`
- `socket.io-client`: `4.8.4`
- `vite`: `8.4.6` (devDependency)

## Latest Verification Results
- `pnpm run test:phase1` — **PASSED** (`{ bodies: 1, colliders: 394, controllers: 1 }`)
- `pnpm run test:br` — **PASSED** (`{ botShots: 64, landedBots: 7 }`)
- `pnpm run test:online` — **PASSED** (8-player cap, full rejection, ready/host guards, `WAITING_AREA -> PLAYING` sync, authoritative combat + results, matchmaking, Zombie Co-op)
- `pnpm run test:ui` — **PASSED** (DOM ID bindings, 6-card mobile grid, `>= 44px` touch targets, `visibilitychange`/`lostpointercapture` guards, Minimap Zone Device rendering)
- `pnpm run build` — **PASSED** (`1.20s`)

## Known Limitations
- Multi-region persistence/database accounts are not included; player profiles/credits persist per browser via `localStorage`, and rooms are stored in server memory.
- GitHub Pages (`github.io`) hosts static files only — offline Solo & Training Ground work on GitHub Pages, while online multiplayer requires connecting to the Node.js + Socket.IO backend (e.g., Render Web Service or Settings > Server URL).
