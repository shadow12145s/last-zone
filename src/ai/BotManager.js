import { BotController } from './BotController.js';
import { getTerrainHeight } from '../world/TerrainNoise.js';
import { getMapPOIs } from '../world/MapPOIs.js';

const CALLSIGNS = [
  'VORTEX',
  'SPECTRE',
  'KESTREL',
  'TITAN',
  'NOMAD',
  'VIPER',
  'APEX-7',
  'PHANTOM',
  'RAVEN',
  'COBALT',
  'STRIKER',
  'FALCON',
  'JACKAL',
  'ORION',
  'WRAITH',
];

const BOT_DROP_SECTORS = [
  [-52, -32],
  [48, -36],
  [66, 22],
  [-68, 42],
  [18, 76],
  [-24, -76],
  [28, -58],
  [-140, -18],
  [148, -42],
  [-14, -168],
  [142, 102],
  [-74, 118],
  [108, -130],
  [-136, 126],
  [18, 162],
];

/**
 * Behavioral AI difficulty presets (PDF Blueprint Section 12 + TASK 11).
 * Tunes awareness, reaction delay, decision rate, and spread — never cheap damage multipliers.
 */
export const BOT_DIFFICULTY = Object.freeze({
  EASY: {
    sightRange: 48,
    reactionDelay: 0.72,
    spreadMult: 1.4,
    decisionInterval: 0.34,
    burstPauseMult: 1.45,
    healThreshold: 38,
    dodgeChance: 0.15,
    turnSpeed: 6.2,
    lootRadius: 24,
  },
  NORMAL: {
    sightRange: 64,
    reactionDelay: 0.42,
    spreadMult: 1.0,
    decisionInterval: 0.24,
    burstPauseMult: 1.0,
    healThreshold: 48,
    dodgeChance: 0.45,
    turnSpeed: 8.6,
    lootRadius: 34,
  },
  HARD: {
    sightRange: 80,
    reactionDelay: 0.24,
    spreadMult: 0.78,
    decisionInterval: 0.16,
    burstPauseMult: 0.72,
    healThreshold: 58,
    dodgeChance: 0.75,
    turnSpeed: 11.5,
    lootRadius: 44,
  },
});

/**
 * Spawns and manages AI opponents for offline Battle Royale matches (TASK 11).
 * Never spawns bots prior to MATCH_START or inside multiplayer matches.
 */
export class BotManager {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.bots = [];
    this.colliderToBot = new Map();
    this._tickCount = 0;
    this.difficulty = 'NORMAL';
    this.maxBots = 15;
  }

  setDifficulty(level) {
    if (BOT_DIFFICULTY[level]) this.difficulty = level;
  }

  getDifficultyProfile() {
    return BOT_DIFFICULTY[this.difficulty] || BOT_DIFFICULTY.NORMAL;
  }

  /**
   * Finds a valid dry-land drop coordinate near a base sector avoiding deep water.
   */
  _pickValidDropPoint(baseX, baseZ, radius = 22) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const cx = Math.max(-230, Math.min(230, baseX + (Math.random() - 0.5) * radius));
      const cz = Math.max(-230, Math.min(230, baseZ + (Math.random() - 0.5) * radius));
      if (getTerrainHeight(cx, cz) > 1.2) {
        return [cx, cz];
      }
    }
    return [Math.max(-200, Math.min(200, baseX)), Math.max(-200, Math.min(200, baseZ))];
  }

  spawnBots(count = 7, options = {}) {
    this.dispose();
    if (options.difficulty && BOT_DIFFICULTY[options.difficulty]) {
      this.difficulty = options.difficulty;
    }
    const total = Math.min(this.maxBots, Math.max(0, Math.floor(count)));
    const pois = options.mapId ? getMapPOIs(options.mapId) : null;

    for (let i = 0; i < total; i += 1) {
      const bot = new BotController(
        i + 1,
        CALLSIGNS[i % CALLSIGNS.length],
        i,
        this.sceneManager,
        this.physicsManager
      );
      let sx;
      let sz;
      if (i < BOT_DROP_SECTORS.length) {
        [sx, sz] = BOT_DROP_SECTORS[i];
      } else if (pois && pois.length > 0) {
        const p = pois[i % pois.length];
        sx = p.x;
        sz = p.z;
      } else {
        const ang = (i / Math.max(1, total)) * Math.PI * 2;
        sx = Math.cos(ang) * 90;
        sz = Math.sin(ang) * 90;
      }
      const [dropX, dropZ] = this._pickValidDropPoint(sx, sz, 20);
      bot.spawn(dropX, dropZ, 56 + (i % 7) * 3);

      this.bots.push(bot);
      if (bot.colliderHandle !== null) {
        this.colliderToBot.set(bot.colliderHandle, bot);
      }
    }
  }

  getAliveCount() {
    let alive = 0;
    for (let i = 0; i < this.bots.length; i += 1) {
      if (this.bots[i].alive) alive += 1;
    }
    return alive;
  }

  getBotStatesSummary() {
    const summary = {};
    for (let i = 0; i < this.bots.length; i += 1) {
      const b = this.bots[i];
      if (!b.alive) continue;
      summary[b._aiState] = (summary[b._aiState] || 0) + 1;
    }
    return summary;
  }

  getBotByColliderHandle(handle) {
    return this.colliderToBot.get(handle) || null;
  }

  fixedUpdate(dt, context) {
    this._tickCount += 1;
    const difficultyProfile = context?.difficultyProfile || this.getDifficultyProfile();
    const fullCtx = {
      ...context,
      difficultyProfile,
      tickCount: this._tickCount,
    };

    for (let i = 0; i < this.bots.length; i += 1) {
      const bot = this.bots[i];
      if (bot.alive) {
        bot.fixedUpdate(dt, fullCtx);
      }
    }
  }

  updateVisuals(dt) {
    for (let i = 0; i < this.bots.length; i += 1) {
      const bot = this.bots[i];
      if (bot.alive || bot._deathAnimActive) {
        bot.updateVisuals(dt);
      }
    }
  }

  dispose() {
    for (let i = 0; i < this.bots.length; i += 1) {
      this.bots[i].dispose();
    }
    this.bots = [];
    this.colliderToBot.clear();
    this._tickCount = 0;
  }
}
