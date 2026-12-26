import assert from 'node:assert/strict';
import { SceneManager } from '../src/engine/SceneManager.js';
import { PhysicsManager } from '../src/physics/PhysicsManager.js';
import { EnvironmentManager } from '../src/world/EnvironmentManager.js';
import { LootManager, LootType } from '../src/world/LootManager.js';
import { SafeZoneManager } from '../src/world/SafeZoneManager.js';
import { CombatEffectsManager } from '../src/combat/CombatEffectsManager.js';
import { PlayerController } from '../src/player/PlayerController.js';
import { BotManager } from '../src/ai/BotManager.js';
import { ZombieManager } from '../src/ai/ZombieManager.js';
import { VehicleManager } from '../src/vehicles/VehicleManager.js';
import { ThrowableManager } from '../src/combat/ThrowableManager.js';
import { ZoneDevices } from '../src/world/ZoneDevices.js';
import { buildWeaponMesh } from '../src/weapons/WeaponBuilder.js';

const quality = {
  isMobile: false,
  isTouchDevice: false,
  maxPixelRatio: 1,
  shadowMapSize: 1024,
  shadowsEnabled: true,
  fogDensity: 0.0042,
  farClip: 750,
  settings: { mouseSensitivity: 0.0022, mobileSensitivity: 0.0042 },
};

function makeInput() {
  return {
    moveX: 0,
    moveY: 0,
    sprint: false,
    adsHeld: false,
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
  console.log('1. Initializing BR subsystems...');
  const sceneManager = new SceneManager(quality);
  const physicsManager = new PhysicsManager();
  await physicsManager.initialize();

  const env = new EnvironmentManager(sceneManager, physicsManager, quality);
  env.build();

  const lootManager = new LootManager(sceneManager);
  lootManager.init(12345);
  assert.ok(lootManager.getActiveItems().length >= 45, 'Expected >= 45 loot items');

  const safeZone = new SafeZoneManager(sceneManager);
  safeZone.init();
  assert.equal(safeZone.currentRadius, 268);

  const effects = new CombatEffectsManager(sceneManager);
  effects.init();

  console.log('2. Testing PlayerController shield/health, weapons, heal, and parachute deployment...');
  const player = new PlayerController(sceneManager, physicsManager);
  player.spawn(0, 20, { deployFromSky: true, altitude: 40 });
  assert.equal(player.isDeploying, true);

  const input = makeInput();
  let landed = false;
  for (let i = 0; i < 240 && player.isDeploying; i += 1) {
    player.fixedUpdate(1 / 60, input, 0, null, () => {
      landed = true;
    });
    physicsManager.world.step();
  }
  assert.equal(player.isDeploying, false, 'Player should finish parachute deployment');
  assert.equal(landed, true);

  // Shield + Health damage rules
  player.shield = 50;
  player.health = 100;
  const r1 = player.takeDamage(30);
  assert.equal(player.shield, 20);
  assert.equal(player.health, 100);
  assert.equal(r1.shieldBroken, false);

  const r2 = player.takeDamage(40);
  assert.equal(player.shield, 0);
  assert.equal(player.health, 80);
  assert.equal(r2.shieldBroken, true);

  // Zone damage bypasses shield
  player.shield = 50;
  player.takeZoneDamage(15);
  assert.equal(player.shield, 50);
  assert.equal(player.health, 65);

  // Weapon loot pickup + slot switch + reload
  const arLoot = lootManager.spawnPickup(LootType.WEAPON, 2, 20, 'AR');
  assert.equal(player.collectPickup(arLoot), true);
  assert.equal(player.slots[1].id, 'AR');
  player.switchSlot(1);
  assert.equal(player.activeWeapon.id, 'AR');
  player.activeWeapon.mag = 10;
  assert.equal(player.startReload(), true);
  for (let i = 0; i < 120; i += 1) {
    player.fixedUpdate(1 / 60, input, 0);
    physicsManager.world.step();
  }
  assert.equal(player.activeWeapon.mag, 30);

  console.log('3. Testing 7 AI bots spawn, deployment, AI step, and elimination...');
  const botManager = new BotManager(sceneManager, physicsManager);
  botManager.spawnBots(7);
  assert.equal(botManager.getAliveCount(), 7);

  const combatants = [player, ...botManager.bots];
  let botShots = 0;
  for (let f = 0; f < 450; f += 1) {
    botManager.fixedUpdate(1 / 60, {
      safeZone,
      lootManager,
      combatants,
      onFireWeapon: () => {
        botShots += 1;
      },
    });
    physicsManager.world.step();
  }

  const landedBots = botManager.bots.filter((b) => !b.isDeploying).length;
  assert.equal(landedBots, 7, `All 7 bots should land from parachute, landed=${landedBots}`);

  // Eliminate 1 bot and verify death loot spawn
  const lootBeforeDeath = lootManager.getActiveItems().length;
  const victim = botManager.bots[0];
  const elimRes = victim.takeDamage(500);
  assert.equal(elimRes.eliminated, true);
  lootManager.spawnDeathLoot(victim.position.x, victim.position.z, victim.weapon?.id || 'AR');
  assert.equal(botManager.getAliveCount(), 6);
  assert.ok(lootManager.getActiveItems().length > lootBeforeDeath);

  console.log('4. Testing SafeZone shrinking...');
  for (let i = 0; i < 30; i += 1) {
    safeZone.update(1.0);
  }
  assert.ok(safeZone.currentRadius < 268, `SafeZone should shrink, radius=${safeZone.currentRadius}`);
  assert.equal(safeZone.isInsideZone(safeZone.currentX + 320, safeZone.currentZ), false);

  console.log('5. Testing Zombie Horde Wave, Zone Devices & Multi-Part Weapon Meshes...');
  for (const wId of ['AR', 'SMG', 'SHOTGUN', 'SNIPER', 'LMG', 'BURST', 'PISTOL']) {
    const mesh = buildWeaponMesh(wId);
    assert.ok(mesh.children.length >= 7, `${wId} should build detailed multi-part 3D geometry (got ${mesh.children.length})`);
  }

  const zoneDevices = new ZoneDevices(sceneManager);
  zoneDevices.init();
  assert.equal(zoneDevices.devices.length, 3);
  player.shield = 20;
  const rechargeDev = zoneDevices.devices.find((d) => d.kind === 'RECHARGE');
  const devRes = zoneDevices.activate(rechargeDev, player, safeZone, null);
  assert.equal(devRes.kind, 'RECHARGE');
  assert.equal(player.shield, 60);

  const zombieManager = new ZombieManager(sceneManager, physicsManager);
  const w1 = zombieManager.startNextWave(0, 0);
  assert.equal(w1, 1);
  assert.ok(zombieManager.getAliveCount() >= 6, 'Wave 1 should spawn >= 6 zombies');
  for (let i = 0; i < 60; i += 1) {
    zombieManager.fixedUpdate(1 / 60, [player]);
    physicsManager.world.step();
  }
  const z0 = zombieManager.zombies[0];
  const z0Handle = z0.colliderHandle;
  assert.ok(z0Handle !== null, 'Zombie should have a Rapier collider handle');
  assert.equal(zombieManager.getZombieByColliderHandle(z0Handle), z0, 'Collider handle should resolve to zombie');
  // Raycast directly at zombie chest must hit its collider
  const zRay = physicsManager.castRay(z0.position.x - 5, z0.position.y + 1.0, z0.position.z, 1, 0, 0, 10, player.collider);
  assert.ok(zRay && zRay.collider.handle === z0Handle, 'Raycast should hit living zombie collider');
  const zHit = z0.takeDamage(20);
  assert.equal(zHit.hit, true);
  assert.equal(zHit.eliminated, false);
  assert.ok(z0._hitFlashTimer > 0, 'Zombie should trigger hit flash feedback on damage');
  const zKill = z0.takeDamage(500);
  assert.equal(zKill.eliminated, true);
  assert.equal(z0.colliderHandle, null, 'Dead zombie should remove its physics collider');
  physicsManager.world.step();
  const zRayAfterDeath = physicsManager.castRay(z0.position.x - 5, z0.position.y + 1.0, z0.position.z, 1, 0, 0, 10, player.collider);
  assert.ok(!zRayAfterDeath || zRayAfterDeath.collider.handle !== z0Handle, 'Raycast must pass through dead zombie position');

  console.log('5b. Testing Vehicle System, Crouch & Bot Difficulty...');
  botManager.setDifficulty('HARD');
  assert.equal(botManager.getDifficultyProfile().sightRange, 80);
  botManager.setDifficulty('EASY');
  assert.equal(botManager.getDifficultyProfile().spreadMult, 1.4);

  const wasCrouching = player.isCrouching;
  player.toggleCrouch();
  assert.equal(player.isCrouching, !wasCrouching, 'Crouch toggle should flip state');
  player.toggleCrouch();

  const vehicleManager = new VehicleManager(sceneManager, physicsManager);
  vehicleManager.spawnDefaults();
  assert.equal(vehicleManager.vehicles.length, 6, 'Should spawn 6 tactical vehicles across expanded map');
  const veh = vehicleManager.vehicles[0];
  veh.occupiedBy = player;
  const startX = veh.position.x;
  const startZ = veh.position.z;
  for (let i = 0; i < 45; i += 1) {
    vehicleManager.fixedUpdate(1 / 60, { moveX: 0.25, moveY: 1, handbrake: false });
  }
  assert.ok(Math.hypot(veh.position.x - startX, veh.position.z - startZ) > 1.5, 'Vehicle should move when throttled');
  const exitPos = veh.getExitPosition();
  assert.ok(Number.isFinite(exitPos.x) && Number.isFinite(exitPos.z), 'Vehicle exit position must be valid');
  veh.occupiedBy = null;
  const vKill = veh.takeDamage(999);
  assert.equal(vKill.destroyed, true);
  assert.equal(veh.colliderHandle, null, 'Destroyed vehicle should remove its collider');

  // Frag grenade parabolic flight & explosion callback
  const throwables = new ThrowableManager(sceneManager);
  throwables.init();
  let exploded = false;
  throwables.throwFrag(player.position.clone().setY(player.position.y + 1.4), { x: 0, y: 0.2, z: -1 });
  assert.equal(throwables.activeCount, 1);
  for (let i = 0; i < 140; i += 1) {
    throwables.update(1 / 60, () => { exploded = true; });
  }
  assert.equal(exploded, true, 'Frag grenade should detonate after fuse');
  throwables.dispose();

  console.log('6. Verifying full cleanup and zero leaks...');
  vehicleManager.dispose();
  zombieManager.dispose();
  zoneDevices.dispose();
  botManager.dispose();
  player.dispose();
  lootManager.dispose();
  safeZone.dispose();
  effects.dispose();
  env.dispose();
  sceneManager.clearWorldObjects();
  physicsManager.resetWorld();

  assert.deepEqual(physicsManager.getStats(), { bodies: 0, colliders: 0, controllers: 0 });
  assert.equal(sceneManager.worldRoot.children.length, 0);

  sceneManager.dispose();
  physicsManager.destroyWorld();
  console.log('ALL BATTLE ROYALE VERIFICATION TESTS PASSED!', { botShots, landedBots });
}

run().catch((err) => {
  console.error('BR VERIFICATION FAILED:', err);
  process.exit(1);
});
