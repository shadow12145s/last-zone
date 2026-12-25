# LAST ZONE V1.0 — Veyron Island

A playable 3D Battle Royale browser game built with **Three.js**, **Rapier 3D** (`@dimforge/rapier3d-compat`), and **Vite**, featuring Phase 1 foundational movement, physics, FPS/TPS cameras, and mobile touch controls alongside complete solo Battle Royale gameplay against 7 AI contenders on **Veyron Island**.

## Features

- **Veyron Island (Low-Poly 3D Environment)**: Heightfield-aligned terrain with coastal palms, alpine pines, boulders, roads, animated ocean water, Central Outpost, East Warehouse, North Signal Watchtower, West Bunker, and South Harbor Dock.
- **Rapier 3D Physics & Character Controller**: Real kinematic capsule character controller (`0.4m` radius) with heightfield terrain collider, static building/rock/tree colliders, coyote time, jump buffering, delta-time movement consistency, and wall collision.
- **Dual Camera System (FPS / TPS)**: Switch seamlessly with `V` (desktop) or `CAM` (mobile) while preserving player position and velocity. Includes Rapier raycast camera collision avoidance in TPS, ADS zoom, FOV sprint punch, and adjustable TPS camera distance (Settings slider + mouse wheel).
- **Battle Royale Loop**: Parachute deployment drop, weapons (`K9-TAC` AR, `VX-9` SMG, `M880` Shotgun, `M24` Sniper), ground loot pickups, medkits & shield cells, raycast ballistics, tracer/muzzle/impact VFX, shrinking Safe Zone storm + minimap, 7 AI opponents, killfeed, and post-match stats.
- **Procedural Web Audio Engine**: Autoplay-safe audio unlocked on user gesture with synthesized weapon shots, reload, empty clicks, hitmarkers, shield break, elimination stingers, footsteps, countdown beeps, victory fanfare, UI clicks, ambient wind loop, master volume slider, and persistent mute toggle.
- **Desktop & Android Touch Controls**: Full pointer-lock mouse/keyboard support plus responsive Android touch controls (left virtual joystick, right camera drag, aim, sprint toggle, jump, reload, camera switch, fire) with `lostpointercapture` safety and scroll/zoom lock.

## Project Structure

```text
last-zone/
├── index.html
├── package.json
├── vite.config.js
├── README.md
├── LAST_ZONE_Colab.ipynb
├── src/
│   ├── main.js
│   ├── ai/
│   │   ├── BotController.js
│   │   └── BotManager.js
│   ├── audio/
│   │   └── AudioManager.js
│   ├── camera/
│   │   └── CameraManager.js
│   ├── combat/
│   │   └── CombatEffectsManager.js
│   ├── core/
│   │   ├── GameEngine.js
│   │   ├── GameState.js
│   │   ├── GameStateManager.js
│   │   └── QualityConfig.js
│   ├── engine/
│   │   ├── RendererManager.js
│   │   └── SceneManager.js
│   ├── input/
│   │   └── InputManager.js
│   ├── physics/
│   │   └── PhysicsManager.js
│   ├── player/
│   │   └── PlayerController.js
│   ├── styles/
│   │   └── main.css
│   ├── ui/
│   │   ├── MinimapRenderer.js
│   │   └── UIManager.js
│   ├── weapons/
│   │   └── WeaponDefs.js
│   └── world/
│       ├── EnvironmentManager.js
│       ├── LootManager.js
│       ├── SafeZoneManager.js
│       └── TerrainNoise.js
└── tests/
    ├── phase1.verify.mjs
    └── br.verify.mjs
```

## Installation, Development & Build

This project uses **`pnpm`** (`pnpm-lock.yaml` is included).

```bash
# Install dependencies
pnpm install

# Start Vite development server (http://localhost:5173)
pnpm run dev

# Build production bundle to dist/
pnpm run build

# Preview production build
pnpm run preview
```

## Verification Tests

```bash
# Phase 1 physics, terrain alignment, movement, camera & restart checks
pnpm run test:phase1

# Battle Royale combat, AI, loot, parachute & zone checks
pnpm run test:br
```

## Controls

### Desktop Controls
| Action | Input |
| :--- | :--- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Look | Mouse (click viewport for Pointer Lock, or click-drag fallback) |
| Fire Weapon | `Left Click` or `F` |
| Aim Down Sights (ADS) | `Right Click` (hold) or `C` (toggle) |
| Sprint | `Left Shift` |
| Jump / Cut Chute | `Space` |
| Switch Camera (TPS/FPS) | `V` |
| Adjust TPS Camera Distance | `Mouse Wheel` (or Settings slider) |
| Reload | `R` |
| Pick Up Nearby Loot | `E` |
| Switch Weapons | `1` / `2` / `Q` |
| Use Medkit / Shield Cell | `H` / `G` |
| Pause / Resume | `ESC` |

### Mobile / Android Controls
- **Left Half**: Virtual Analog Joystick (movement)
- **Right Half**: Touch-drag anywhere above action buttons to look/aim
- **Right Cluster**: `FIRE`, `AIM`, `JMP`, `RUN` (sprint toggle), `RLD`, `CAM` (TPS/FPS switch)
- **Top Bar**: `VOL`/`MUTE` quick toggle, Pause button (`II`), and tappable bottom weapon slots / medkit / shield buttons.

## Running in Google Colab

Open [`LAST_ZONE_Colab.ipynb`](./LAST_ZONE_Colab.ipynb) in Google Colab to install Node.js + `pnpm`, upload `last-zone-v1.0.zip`, run automated physics/BR verification + production build, capture headless Chromium WebGL screenshots, and play the live build over Colab's proxy or a public tunnel.
