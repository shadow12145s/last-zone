import assert from 'node:assert/strict';
import { GameState } from '../src/core/GameState.js';
import { GameStateManager } from '../src/core/GameStateManager.js';
import { SceneManager } from '../src/engine/SceneManager.js';
import { PhysicsManager } from '../src/physics/PhysicsManager.js';
import { EnvironmentManager } from '../src/world/EnvironmentManager.js';
import { getTerrainHeight } from '../src/world/TerrainNoise.js';
import { PlayerController } from '../src/player/PlayerController.js';
import { CameraManager, CameraMode } from '../src/camera/CameraManager.js';

const quality = {
  isMobile: false,
  isTouchDevice: false,
  maxPixelRatio: 1,
  shadowMapSize: 1024,
  shadowsEnabled: true,
  fogDensity: 0.0042,
  farClip: 750,
};

function makeMockInput() {
  return {
    moveX: 0,
    moveY: 0,
    sprint: false,
    _jump: false,
    consumeJump() {
      if (this._jump) {
        this._jump = false;
        return true;
      }
      return false;
    },
  };
}

async function run() {
  console.log('1. Verifying GameStateManager...');
  const expectedStates = [
    'BOOT',
    'LOADING',
    'MAIN_MENU',
    'PLAY_MENU',
    'MODE_SELECTION',
    'LOBBY',
    'MATCHMAKING',
    'MATCH_PREPARATION',
    'WAITING_AREA',
    'COUNTDOWN',
    'MATCH_START',
    'DEPLOYMENT',
    'PLAYING',
    'PAUSED',
    'RESULTS',
  ];
  assert.deepEqual(Object.keys(GameState), expectedStates);

  const gsm = new GameStateManager();
  assert.equal(gsm.state, GameState.BOOT);
  assert.equal(gsm.isSimulating(), false);
  assert.throws(() => gsm.transition(GameState.PLAYING), /Invalid game state transition/);

  gsm.transition(GameState.LOADING);
  gsm.transition(GameState.MAIN_MENU);
  assert.equal(gsm.isSimulating(), false);
  gsm.transition(GameState.PLAY_MENU);
  assert.equal(gsm.isSimulating(), false);
  gsm.transition(GameState.MODE_SELECTION);
  assert.equal(gsm.isSimulating(), false);
  gsm.transition(GameState.LOBBY);
  assert.equal(gsm.isSimulating(), false);
  assert.equal(gsm.isSimulating(), false, 'Must never simulate in LOBBY');
  gsm.transition(GameState.MATCH_START);
  gsm.transition(GameState.PLAYING);
  assert.equal(gsm.isSimulating(), true);

  console.log('2. Initializing Rapier PhysicsManager & SceneManager...');
  const sceneManager = new SceneManager(quality);
  const physicsManager = new PhysicsManager();
  await physicsManager.initialize();

  const env = new EnvironmentManager(sceneManager, physicsManager, quality);
  env.build();

  const initialStats = physicsManager.getStats();
  assert.ok(initialStats.colliders > 200, `Expected > 200 colliders, got ${initialStats.colliders}`);

  console.log('3. Verifying Heightfield alignment with getTerrainHeight...');
  const samplePoints = [
    [0, 26],
    [56, -8],
    [-38, -60],
    [-72, 34],
    [-25, 15],
    [32, 42],
  ];
  for (const [sx, sz] of samplePoints) {
    const expectedY = getTerrainHeight(sx, sz);
    const hit = physicsManager.castRay(sx, 100, sz, 0, -1, 0, 200);
    assert.ok(hit, `Heightfield raycast missed at (${sx}, ${sz})`);
    const hitY = 100 - hit.timeOfImpact;
    assert.ok(
      Math.abs(hitY - expectedY) < 0.25 || hitY >= expectedY,
      `Terrain mismatch at (${sx}, ${sz}): ray=${hitY.toFixed(2)}, fn=${expectedY.toFixed(2)}`
    );
  }

  console.log('4. Verifying PlayerController spawn, grounding, movement, sprint & jump...');
  const player = new PlayerController(sceneManager, physicsManager);
  const cameraManager = new CameraManager(quality);
  const input = makeMockInput();

  player.spawn();
  const stepSimulation = (frames) => {
    for (let i = 0; i < frames; i += 1) {
      player.fixedUpdate(1 / 60, input, cameraManager.yaw);
      physicsManager.world.step();
    }
  };

  stepSimulation(45);
  assert.equal(player.isGrounded, true, 'Player should settle and ground on terrain');
  const groundLevelY = player.position.y;
  assert.ok(Math.abs(groundLevelY - 7.2) < 0.3, `Unexpected ground Y: ${groundLevelY}`);

  // Walk forward (-Z toward Central Outpost)
  input.moveY = 1;
  stepSimulation(30);
  const walkedDist = 26 - player.position.z;
  assert.ok(walkedDist > 1.5, `Player did not walk forward: walkedDist=${walkedDist}`);

  // Sprint test
  input.sprint = true;
  stepSimulation(20);
  assert.ok(
    player.horizontalSpeed > 8.0,
    `Expected sprint speed > 8 m/s, got ${player.horizontalSpeed.toFixed(2)}`
  );

  // Stop & test jumping
  input.moveY = 0;
  input.sprint = false;
  stepSimulation(20);
  assert.equal(player.isGrounded, true);

  input._jump = true;
  stepSimulation(15);
  assert.equal(player.isGrounded, false, 'Player should be airborne after jump');
  assert.ok(
    player.position.y > groundLevelY + 0.9,
    `Player did not gain jump height: y=${player.position.y}, ground=${groundLevelY}`
  );

  // Land back on ground
  stepSimulation(60);
  assert.equal(player.isGrounded, true, 'Player should land back on ground');

  // Collision test: try walking straight into Central Outpost back concrete wall (z = 5.6)
  // First walk to courtyard at z = 9, then keep pushing forward toward z = 5.6
  input.moveY = 1;
  input.sprint = true;
  stepSimulation(180);
  assert.ok(
    player.position.z > 5.4,
    `Player passed through Central Outpost back wall! z=${player.position.z}`
  );

  console.log('5. Verifying FPS/TPS camera switching preserves state & TPS raycast collision...');
  input.moveY = 0;
  input.sprint = false;
  cameraManager.yaw = 0.75;
  cameraManager.pitch = -0.2;
  const posBefore = player.position.clone();
  const velBefore = player.velocity.clone();
  const groundedBefore = player.isGrounded;

  assert.equal(cameraManager.mode, CameraMode.TPS);
  cameraManager.toggleMode();
  player.setFirstPerson(true);
  assert.equal(cameraManager.mode, CameraMode.FPS);
  cameraManager.update(0.016, player.position, physicsManager, player.collider);

  assert.deepEqual(player.position.toArray(), posBefore.toArray());
  assert.deepEqual(player.velocity.toArray(), velBefore.toArray());
  assert.equal(player.isGrounded, groundedBefore);
  assert.equal(cameraManager.yaw, 0.75);
  assert.equal(cameraManager.pitch, -0.2);

  cameraManager.toggleMode();
  player.setFirstPerson(false);
  assert.equal(cameraManager.mode, CameraMode.TPS);

  // Place player just in front of Central Outpost back wall (facing +Z, wall behind at -Z)
  cameraManager.yaw = Math.PI; // looking +Z so TPS camera looks back toward -Z wall
  cameraManager.pitch = 0;
  cameraManager.update(1.0, player.position, physicsManager, player.collider);
  const camDistFromPivot = cameraManager.camera.position.distanceTo(
    player.position.clone().setY(player.position.y + cameraManager.tpsPivotHeight)
  );
  assert.ok(
    camDistFromPivot < cameraManager.tpsDesiredDistance,
    `TPS camera collision did not pull inward near wall (dist=${camDistFromPivot.toFixed(2)})`
  );

  console.log('6. Verifying clean match restart (zero leaked colliders or scene children)...');
  const statsBeforeRestart = physicsManager.getStats();
  const sceneChildrenBefore = sceneManager.worldRoot.children.length;

  player.dispose();
  env.dispose();
  sceneManager.clearWorldObjects();
  physicsManager.resetWorld();

  assert.equal(sceneManager.worldRoot.children.length, 0);
  assert.deepEqual(physicsManager.getStats(), { bodies: 0, colliders: 0, controllers: 0 });

  const env2 = new EnvironmentManager(sceneManager, physicsManager, quality);
  env2.build();
  const player2 = new PlayerController(sceneManager, physicsManager);
  player2.spawn();

  const statsAfterRestart = physicsManager.getStats();
  assert.deepEqual(statsAfterRestart, statsBeforeRestart);
  assert.equal(sceneManager.worldRoot.children.length, sceneChildrenBefore);

  player2.dispose();
  env2.dispose();
  sceneManager.dispose();
  physicsManager.destroyWorld();

  console.log('ALL PHASE 1 VERIFICATION TESTS PASSED!', statsAfterRestart);
}

run().catch((err) => {
  console.error('PHASE 1 VERIFICATION FAILED:', err);
  process.exit(1);
});
