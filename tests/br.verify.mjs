import assert from 'node:assert/strict';
import { SceneManager } from '../src/engine/SceneManager.js';
import { PhysicsManager } from '../src/physics/PhysicsManager.js';
import { EnvironmentManager } from '../src/world/EnvironmentManager.js';
import { LootManager, LootType } from '../src/world/LootManager.js';
import { SafeZoneManager } from '../src/world/SafeZoneManager.js';
import { CombatEffectsManager } from '../src/combat/CombatEffectsManager.js';
import { PlayerController } from '../src/player/PlayerController.js';
import { BotManager } from '../src/ai/BotManager.js';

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
  assert.equal(safeZone.currentRadius, 155);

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
  assert.ok(safeZone.currentRadius < 155, `SafeZone should shrink, radius=${safeZone.currentRadius}`);
  assert.equal(safeZone.isInsideZone(safeZone.currentX + 200, safeZone.currentZ), false);

  console.log('5. Verifying full cleanup and zero leaks...');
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
