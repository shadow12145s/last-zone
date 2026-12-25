import { BotController } from './BotController.js';

const CALLSIGNS = [
  'VORTEX',
  'SPECTRE',
  'KESTREL',
  'TITAN',
  'NOMAD',
  'VIPER',
  'APEX-7',
];

const BOT_DROP_SECTORS = [
  [-52, -32],
  [48, -36],
  [66, 22],
  [-68, 42],
  [18, 76],
  [-24, -76],
  [28, -58],
];

/**
 * Behavioral AI difficulty presets (PDF Blueprint Section 12).
 * Tunes awareness, reaction delay, and spread — never cheap damage multipliers.
 */
export const BOT_DIFFICULTY = Object.freeze({
  EASY: { sightRange: 48, reactionDelay: 0.72, spreadMult: 1.4 },
  NORMAL: { sightRange: 64, reactionDelay: 0.42, spreadMult: 1.0 },
  HARD: { sightRange: 80, reactionDelay: 0.24, spreadMult: 0.78 },
});

/**
 * Spawns and manages up to 7 AI opponents for offline Battle Royale matches.
 * Never spawns bots prior to MATCH_START.
 */
export class BotManager {
  constructor(sceneManager, physicsManager) {
    this.sceneManager = sceneManager;
    this.physicsManager = physicsManager;
    this.bots = [];
    this.colliderToBot = new Map();
    this._tickCount = 0;
    this.difficulty = 'NORMAL';
  }

  setDifficulty(level) {
    if (BOT_DIFFICULTY[level]) this.difficulty = level;
  }

  getDifficultyProfile() {
    return BOT_DIFFICULTY[this.difficulty] || BOT_DIFFICULTY.NORMAL;
  }

  spawnBots(count = 7) {
    this.dispose();
    const total = Math.min(7, Math.max(0, count));

    for (let i = 0; i < total; i += 1) {
      const bot = new BotController(
        i + 1,
        CALLSIGNS[i % CALLSIGNS.length],
        i,
        this.sceneManager,
        this.physicsManager
      );
      const [sx, sz] = BOT_DROP_SECTORS[i % BOT_DROP_SECTORS.length];
      const jitterX = sx + (Math.random() - 0.5) * 18;
      const jitterZ = sz + (Math.random() - 0.5) * 18;
      bot.spawn(jitterX, jitterZ, 56 + i * 3);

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

  getBotByColliderHandle(handle) {
    return this.colliderToBot.get(handle) || null;
  }

  fixedUpdate(dt, context) {
    this._tickCount += 1;
    const fullCtx = { ...context, tickCount: this._tickCount };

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
      if (bot.alive) {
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
