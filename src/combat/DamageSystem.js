/**
 * Shared authoritative Health, Armor Durability, Hit Zone & Damage System (TASK 05).
 * Pure ES module (zero Three.js/DOM dependencies) reused identically by both
 * client PlayerController/GameEngine and Node.js server/rooms/RoomManager.js.
 */

export const HIT_ZONES = Object.freeze({
  HEAD: 'HEAD',
  BODY: 'BODY',
  LIMB: 'LIMB',
});

export const HIT_ZONE_MULT = Object.freeze({
  HEAD: 1.55,
  BODY: 1.0,
  LIMB: 0.78,
});

export const HELMET_PROTECTION = Object.freeze([0, 0.20, 0.35, 0.50]);
export const ARMOR_PROTECTION = Object.freeze([0, 0.15, 0.30, 0.45]);

export const HELMET_MAX_DURABILITY = Object.freeze([0, 80, 140, 220]);
export const ARMOR_MAX_DURABILITY = Object.freeze([0, 120, 200, 300]);

/**
 * Computes realistic weapon distance falloff:
 * - 1.0x up to 45% of max weapon range
 * - Smooth linear decay down to 0.62x at 100% of max weapon range
 */
export function computeDistanceFalloff(distance, maxRange = 160) {
  if (!Number.isFinite(distance) || distance <= 0 || !Number.isFinite(maxRange) || maxRange <= 0) {
    return 1.0;
  }
  const startFalloff = maxRange * 0.45;
  if (distance <= startFalloff) return 1.0;
  const t = Math.min(1, (distance - startFalloff) / Math.max(1, maxRange - startFalloff));
  return Number((1.0 - t * 0.38).toFixed(3));
}

/**
 * Determines hit zone from vertical impact offset relative to defender's feet.
 */
export function resolveHitZone(hitOffsetY) {
  if (hitOffsetY >= 1.38) return HIT_ZONES.HEAD;
  if (hitOffsetY >= 0.72) return HIT_ZONES.BODY;
  return HIT_ZONES.LIMB;
}

/**
 * Authoritative damage calculation handling hit zones, distance falloff,
 * helmet/armor mitigation, durability degradation, shield absorption, and break events.
 */
export function calculateDamage({
  baseDamage,
  hitZone = HIT_ZONES.BODY,
  distance = 0,
  maxRange = 160,
  applyZoneMult = true,
  helmetLevel = 0,
  helmetDurability = 0,
  armorLevel = 0,
  armorDurability = 0,
  shield = 0,
  health = 100,
}) {
  const safeBase = Math.max(0, Number(baseDamage) || 0);
  const falloff = computeDistanceFalloff(distance, maxRange);
  const zoneMult = applyZoneMult ? (HIT_ZONE_MULT[hitZone] ?? 1.0) : 1.0;
  const rawDamage = safeBase * zoneMult * falloff;

  let mitigated = rawDamage;
  let nextHelmetLevel = helmetLevel;
  let nextHelmetDurability = helmetDurability;
  let helmetBroken = false;
  let nextArmorLevel = armorLevel;
  let nextArmorDurability = armorDurability;
  let armorBroken = false;

  if (hitZone === HIT_ZONES.HEAD && helmetLevel > 0 && helmetDurability > 0) {
    const prot = HELMET_PROTECTION[helmetLevel] ?? 0;
    const absorbedByHelmet = rawDamage * prot;
    mitigated = rawDamage - absorbedByHelmet;
    nextHelmetDurability = Math.max(0, helmetDurability - Math.round(absorbedByHelmet * 1.15));
    if (nextHelmetDurability <= 0) {
      nextHelmetLevel = 0;
      helmetBroken = true;
    }
  } else if (hitZone === HIT_ZONES.BODY && armorLevel > 0 && armorDurability > 0) {
    const prot = ARMOR_PROTECTION[armorLevel] ?? 0;
    const absorbedByArmor = rawDamage * prot;
    mitigated = rawDamage - absorbedByArmor;
    nextArmorDurability = Math.max(0, armorDurability - Math.round(absorbedByArmor * 1.1));
    if (nextArmorDurability <= 0) {
      nextArmorLevel = 0;
      armorBroken = true;
    }
  }

  const finalDamage = Math.max(1, Math.round(mitigated));
  let rem = finalDamage;
  let shieldAbsorbed = 0;
  let nextShield = Math.max(0, Number(shield) || 0);
  let shieldBroken = false;

  if (nextShield > 0) {
    shieldAbsorbed = Math.min(nextShield, rem);
    nextShield -= shieldAbsorbed;
    rem -= shieldAbsorbed;
    if (nextShield <= 0 && shieldAbsorbed > 0) {
      shieldBroken = true;
    }
  }

  const nextHealth = Math.max(0, (Number(health) || 0) - rem);
  const eliminated = nextHealth <= 0;

  return {
    hitZone,
    rawDamage: Math.round(rawDamage),
    finalDamage,
    hpDamage: rem,
    shieldAbsorbed,
    falloff,
    nextHealth,
    nextShield,
    nextHelmetLevel,
    nextHelmetDurability,
    nextArmorLevel,
    nextArmorDurability,
    shieldBroken,
    helmetBroken,
    armorBroken,
    eliminated,
  };
}

/**
 * Bounded duplicate hit/shot event deduplicator.
 */
export class HitDeduplicator {
  constructor(maxEntries = 128) {
    this.maxEntries = maxEntries;
    this._seen = new Set();
    this._queue = [];
  }

  hasOrAdd(key) {
    if (!key) return false;
    if (this._seen.has(key)) return true;
    this._seen.add(key);
    this._queue.push(key);
    if (this._queue.length > this.maxEntries) {
      const oldest = this._queue.shift();
      this._seen.delete(oldest);
    }
    return false;
  }

  clear() {
    this._seen.clear();
    this._queue.length = 0;
  }
}
