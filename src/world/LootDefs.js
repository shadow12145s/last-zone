import { WeaponDefs } from '../weapons/WeaponDefs.js';

/**
 * Single source of truth for LAST ZONE Loot Categories, Item Rarity Tiers,
 * Typed Ammunition Compatibility, Equipment Stats, Healing Supplies,
 * Weapon Attachments, and Weighted Zone Spawn Tables (TASK 03).
 */

export const LootType = Object.freeze({
  WEAPON: 'WEAPON',
  AMMO: 'AMMO',
  MEDKIT: 'MEDKIT',
  BANDAGE: 'BANDAGE',
  SHIELD: 'SHIELD',
  ENERGY: 'ENERGY',
  HELMET: 'HELMET',
  ARMOR: 'ARMOR',
  BACKPACK: 'BACKPACK',
  ATTACHMENT: 'ATTACHMENT',
});

export const RARITIES = Object.freeze({
  COMMON: { id: 'COMMON', label: 'COMMON', color: '#94a3b8', hex: 0x94a3b8, weight: 46 },
  UNCOMMON: { id: 'UNCOMMON', label: 'UNCOMMON', color: '#22c55e', hex: 0x22c55e, weight: 28 },
  RARE: { id: 'RARE', label: 'RARE', color: '#3b82f6', hex: 0x3b82f6, weight: 15 },
  EPIC: { id: 'EPIC', label: 'EPIC', color: '#a855f7', hex: 0xa855f7, weight: 8 },
  LEGENDARY: { id: 'LEGENDARY', label: 'LEGENDARY', color: '#f59e0b', hex: 0xf59e0b, weight: 3 },
});

export const WEAPON_RARITY = Object.freeze({
  PISTOL: 'COMMON',
  SMG: 'UNCOMMON',
  AR: 'RARE',
  BURST: 'RARE',
  SHOTGUN: 'EPIC',
  LMG: 'EPIC',
  SNIPER: 'LEGENDARY',
});

export const WEAPON_AMMO_FAMILY = Object.freeze({
  AR: 'RIFLE',
  BURST: 'RIFLE',
  LMG: 'RIFLE',
  SMG: 'SMG',
  SHOTGUN: 'SHOTGUN',
  SNIPER: 'SNIPER',
  PISTOL: 'PISTOL',
});

export const AMMO_DEFS = Object.freeze({
  ANY: { id: 'ANY', family: 'ANY', label: 'AMMO PACK', amount: 0, rarity: 'COMMON', detail: 'Fits equipped guns' },
  AMMO_RIFLE: { id: 'AMMO_RIFLE', family: 'RIFLE', label: '5.56 RIFLE AMMO', amount: 45, rarity: 'UNCOMMON', detail: 'AR / BURST / LMG' },
  AMMO_SMG: { id: 'AMMO_SMG', family: 'SMG', label: '9MM SMG AMMO', amount: 50, rarity: 'COMMON', detail: 'SMG rounds' },
  AMMO_SHOTGUN: { id: 'AMMO_SHOTGUN', family: 'SHOTGUN', label: '12G SHELLS', amount: 14, rarity: 'UNCOMMON', detail: 'Shotgun shells' },
  AMMO_SNIPER: { id: 'AMMO_SNIPER', family: 'SNIPER', label: '.50 SNIPER AMMO', amount: 12, rarity: 'RARE', detail: 'APEX-50 DMR' },
  AMMO_PISTOL: { id: 'AMMO_PISTOL', family: 'PISTOL', label: '.45 PISTOL AMMO', amount: 24, rarity: 'COMMON', detail: 'Sidearm rounds' },
});

export const EQUIPMENT_DEFS = Object.freeze({
  HELMET_1: { id: 'HELMET_1', slot: 'HELMET', level: 1, label: 'HELMET LV.1', rarity: 'COMMON', reduction: 0.2, detail: '-20% headshot DMG' },
  HELMET_2: { id: 'HELMET_2', slot: 'HELMET', level: 2, label: 'HELMET LV.2', rarity: 'RARE', reduction: 0.35, detail: '-35% headshot DMG' },
  HELMET_3: { id: 'HELMET_3', slot: 'HELMET', level: 3, label: 'HELMET LV.3', rarity: 'LEGENDARY', reduction: 0.5, detail: '-50% headshot DMG' },
  ARMOR_1: { id: 'ARMOR_1', slot: 'ARMOR', level: 1, label: 'VEST LV.1', rarity: 'COMMON', reduction: 0.15, shieldBonus: 25, detail: '-15% body DMG, +25 SHD' },
  ARMOR_2: { id: 'ARMOR_2', slot: 'ARMOR', level: 2, label: 'VEST LV.2', rarity: 'RARE', reduction: 0.3, shieldBonus: 50, detail: '-30% body DMG, +50 SHD' },
  ARMOR_3: { id: 'ARMOR_3', slot: 'ARMOR', level: 3, label: 'VEST LV.3', rarity: 'EPIC', reduction: 0.45, shieldBonus: 75, detail: '-45% body DMG, +75 SHD' },
  BACKPACK_1: { id: 'BACKPACK_1', slot: 'BACKPACK', level: 1, label: 'PACK LV.1', rarity: 'COMMON', cap: 6, detail: 'Max 6 consumables' },
  BACKPACK_2: { id: 'BACKPACK_2', slot: 'BACKPACK', level: 2, label: 'PACK LV.2', rarity: 'UNCOMMON', cap: 8, detail: 'Max 8 consumables' },
  BACKPACK_3: { id: 'BACKPACK_3', slot: 'BACKPACK', level: 3, label: 'PACK LV.3', rarity: 'EPIC', cap: 10, detail: 'Max 10 consumables' },
});

export const HEALING_DEFS = Object.freeze({
  BANDAGE: { id: 'BANDAGE', label: 'BANDAGE', rarity: 'COMMON', heal: 20, shield: 0, useTime: 1.0, detail: '+20 HP (Fast)' },
  MEDKIT: { id: 'MEDKIT', label: 'MEDKIT', rarity: 'RARE', heal: 50, shield: 0, useTime: 1.8, detail: '+50 HP' },
  SHIELD: { id: 'SHIELD', label: 'SHIELD CELL', rarity: 'UNCOMMON', heal: 0, shield: 50, useTime: 1.4, detail: '+50 Shield' },
  ENERGY: { id: 'ENERGY', label: 'ENERGY DRINK', rarity: 'UNCOMMON', heal: 15, shield: 25, useTime: 1.0, detail: '+15 HP, +25 SHD' },
});

export const ATTACHMENT_DEFS = Object.freeze({
  SCOPE_DOT: { id: 'SCOPE_DOT', slot: 'scope', tier: 1, label: 'RED DOT SCOPE', rarity: 'UNCOMMON', adsFovMult: 0.88, adsSpreadMult: 0.82, detail: 'Crisp close zoom' },
  SCOPE_4X: { id: 'SCOPE_4X', slot: 'scope', tier: 2, label: '4X TACTICAL SCOPE', rarity: 'RARE', adsFovMult: 0.68, adsSpreadMult: 0.65, detail: '4x precision zoom' },
  SCOPE_8X: { id: 'SCOPE_8X', slot: 'scope', tier: 3, label: '8X SNIPER SCOPE', rarity: 'LEGENDARY', adsFovMult: 0.48, adsSpreadMult: 0.45, detail: 'Long-range optics' },
  MAG_EXT: { id: 'MAG_EXT', slot: 'mag', tier: 1, label: 'EXTENDED MAG', rarity: 'RARE', magMult: 1.35, reloadMult: 1.0, detail: '+35% mag size' },
  MAG_QUICK: { id: 'MAG_QUICK', slot: 'mag', tier: 2, label: 'QUICKDRAW MAG', rarity: 'EPIC', magMult: 1.25, reloadMult: 0.72, detail: '+25% mag, faster reload' },
  GRIP_ANGLED: { id: 'GRIP_ANGLED', slot: 'grip', tier: 1, label: 'ANGLED GRIP', rarity: 'UNCOMMON', recoilMult: 0.82, hipSpreadMult: 0.78, detail: '-22% hip spread' },
  GRIP_VERT: { id: 'GRIP_VERT', slot: 'grip', tier: 2, label: 'VERTICAL GRIP', rarity: 'EPIC', recoilMult: 0.68, hipSpreadMult: 0.88, detail: '-32% recoil kick' },
  MUZZLE_COMP: { id: 'MUZZLE_COMP', slot: 'muzzle', tier: 1, label: 'COMPENSATOR', rarity: 'RARE', recoilMult: 0.78, flashScale: 0.9, volumeMult: 1.0, detail: '-22% muzzle recoil' },
  MUZZLE_SUPP: { id: 'MUZZLE_SUPP', slot: 'muzzle', tier: 2, label: 'SUPPRESSOR', rarity: 'EPIC', recoilMult: 0.9, flashScale: 0.35, volumeMult: 0.42, detail: 'Stealth flash & sound' },
});

export const ATTACHMENT_COMPAT = Object.freeze({
  SCOPE_DOT: ['AR', 'SMG', 'SHOTGUN', 'LMG', 'BURST', 'PISTOL'],
  SCOPE_4X: ['AR', 'SMG', 'LMG', 'BURST', 'SNIPER'],
  SCOPE_8X: ['SNIPER', 'AR', 'BURST'],
  MAG_EXT: ['AR', 'SMG', 'SHOTGUN', 'SNIPER', 'LMG', 'BURST', 'PISTOL'],
  MAG_QUICK: ['AR', 'SMG', 'SHOTGUN', 'SNIPER', 'LMG', 'BURST', 'PISTOL'],
  GRIP_ANGLED: ['AR', 'SMG', 'LMG', 'BURST'],
  GRIP_VERT: ['AR', 'SMG', 'LMG', 'BURST'],
  MUZZLE_COMP: ['AR', 'SMG', 'LMG', 'BURST', 'SNIPER', 'PISTOL'],
  MUZZLE_SUPP: ['AR', 'SMG', 'BURST', 'SNIPER', 'PISTOL'],
});

export function isAttachmentCompatible(attachId, weaponId) {
  const allowed = ATTACHMENT_COMPAT[attachId];
  if (!allowed) return false;
  return allowed.includes(weaponId);
}

export const HELMET_REDUCTION = Object.freeze([0, 0.2, 0.35, 0.5]);
export const ARMOR_REDUCTION = Object.freeze([0, 0.15, 0.3, 0.45]);
export const BACKPACK_CAPS = Object.freeze([4, 6, 8, 10]);

export function getRarityColorHex(rarityId) {
  return RARITIES[rarityId]?.hex ?? RARITIES.COMMON.hex;
}

export function getRarityCss(rarityId) {
  return RARITIES[rarityId]?.color ?? RARITIES.COMMON.color;
}

/**
 * Computes effective weapon stats combining base WeaponDefs with installed attachments.
 */
export function getEffectiveWeaponStats(weaponInstance) {
  if (!weaponInstance) return null;
  const base = WeaponDefs[weaponInstance.id] || WeaponDefs.AR;
  const att = weaponInstance.attachments || {};
  const scope = att.scope ? ATTACHMENT_DEFS[att.scope] : null;
  const mag = att.mag ? ATTACHMENT_DEFS[att.mag] : null;
  const grip = att.grip ? ATTACHMENT_DEFS[att.grip] : null;
  const muzzle = att.muzzle ? ATTACHMENT_DEFS[att.muzzle] : null;

  return {
    ...base,
    magSize: Math.round(base.magSize * (mag?.magMult ?? 1)),
    reloadTime: Number((base.reloadTime * (mag?.reloadMult ?? 1)).toFixed(2)),
    adsFov: Math.max(20, Math.round(base.adsFov * (scope?.adsFovMult ?? 1))),
    adsSpread: base.adsSpread * (scope?.adsSpreadMult ?? 1),
    hipSpread: base.hipSpread * (grip?.hipSpreadMult ?? 1),
    recoilKick: base.recoilKick * (grip?.recoilMult ?? 1) * (muzzle?.recoilMult ?? 1),
    fireVolume: muzzle?.volumeMult ?? 1.0,
    flashScale: muzzle?.flashScale ?? 1.0,
    suppressed: muzzle?.id === 'MUZZLE_SUPP',
  };
}

/**
 * Checks whether a loot ammo item matches a weapon id.
 */
export function isAmmoCompatible(ammoSubId, weaponId) {
  if (!ammoSubId || ammoSubId === 'ANY') return true;
  const ammoDef = AMMO_DEFS[ammoSubId];
  const fam = WEAPON_AMMO_FAMILY[weaponId];
  return Boolean(ammoDef && fam && ammoDef.family === fam);
}

/**
 * Weighted random loot generator respecting zone tier ('STANDARD' | 'MILITARY' | 'INDUSTRIAL').
 */
export function rollLootItem(rand, zoneTier = 'STANDARD') {
  const catRoll = rand();
  const highBias = zoneTier === 'MILITARY' ? 0.35 : zoneTier === 'INDUSTRIAL' ? 0.22 : 0;

  // Weapons (30%)
  if (catRoll < 0.30) {
    const r = rand() + highBias * 0.45;
    let weaponId = 'SMG';
    if (r > 0.94) weaponId = 'SNIPER';
    else if (r > 0.80) weaponId = 'LMG';
    else if (r > 0.66) weaponId = 'SHOTGUN';
    else if (r > 0.48) weaponId = 'BURST';
    else if (r > 0.28) weaponId = 'AR';
    else if (r > 0.12) weaponId = 'SMG';
    else weaponId = 'PISTOL';
    return { type: LootType.WEAPON, weaponId, itemId: weaponId, rarity: WEAPON_RARITY[weaponId] };
  }

  // Typed Ammunition (22%)
  if (catRoll < 0.52) {
    const ammoPool = ['AMMO_RIFLE', 'AMMO_RIFLE', 'AMMO_SMG', 'AMMO_SHOTGUN', 'AMMO_SNIPER', 'AMMO_PISTOL'];
    const id = ammoPool[Math.floor(rand() * ammoPool.length)];
    return { type: LootType.AMMO, itemId: id, rarity: AMMO_DEFS[id].rarity };
  }

  // Healing Supplies (22%)
  if (catRoll < 0.74) {
    const h = rand();
    if (h < 0.32) return { type: LootType.BANDAGE, itemId: 'BANDAGE', rarity: 'COMMON' };
    if (h < 0.58) return { type: LootType.SHIELD, itemId: 'SHIELD', rarity: 'UNCOMMON' };
    if (h < 0.80) return { type: LootType.ENERGY, itemId: 'ENERGY', rarity: 'UNCOMMON' };
    return { type: LootType.MEDKIT, itemId: 'MEDKIT', rarity: 'RARE' };
  }

  // Equipment: Helmet / Armor / Backpack (14%)
  if (catRoll < 0.88) {
    const slotRoll = rand();
    const lvRoll = rand() + highBias * 0.55;
    const lv = lvRoll > 0.86 ? 3 : lvRoll > 0.48 ? 2 : 1;
    if (slotRoll < 0.35) {
      const id = `HELMET_${lv}`;
      return { type: LootType.HELMET, itemId: id, rarity: EQUIPMENT_DEFS[id].rarity };
    }
    if (slotRoll < 0.72) {
      const id = `ARMOR_${lv}`;
      return { type: LootType.ARMOR, itemId: id, rarity: EQUIPMENT_DEFS[id].rarity };
    }
    const id = `BACKPACK_${lv}`;
    return { type: LootType.BACKPACK, itemId: id, rarity: EQUIPMENT_DEFS[id].rarity };
  }

  // Weapon Attachments (12%)
  const attPool =
    zoneTier === 'MILITARY'
      ? ['SCOPE_4X', 'SCOPE_8X', 'MAG_EXT', 'MAG_QUICK', 'GRIP_VERT', 'MUZZLE_SUPP', 'MUZZLE_COMP', 'SCOPE_DOT']
      : ['SCOPE_DOT', 'SCOPE_4X', 'MAG_EXT', 'GRIP_ANGLED', 'GRIP_VERT', 'MUZZLE_COMP'];
  const id = attPool[Math.floor(rand() * attPool.length)];
  return { type: LootType.ATTACHMENT, itemId: id, rarity: ATTACHMENT_DEFS[id].rarity };
}

export function getLootDisplayInfo(item) {
  if (!item) return { label: 'ITEM', detail: '', rarity: 'COMMON', icon: 'box' };
  const t = item.type;
  if (t === LootType.WEAPON) {
    const def = WeaponDefs[item.weaponId] || WeaponDefs.AR;
    return {
      label: def.name,
      detail: `DMG ${def.damage} • ${WEAPON_AMMO_FAMILY[def.id] || 'STD'}`,
      rarity: item.rarity || WEAPON_RARITY[def.id] || 'COMMON',
      icon: 'weapon',
    };
  }
  if (t === LootType.AMMO) {
    const def = AMMO_DEFS[item.itemId] || AMMO_DEFS.ANY;
    return { label: def.label, detail: def.detail, rarity: item.rarity || def.rarity, icon: 'ammo' };
  }
  if (t === LootType.HELMET || t === LootType.ARMOR || t === LootType.BACKPACK) {
    const def = EQUIPMENT_DEFS[item.itemId];
    return {
      label: def?.label || t,
      detail: def?.detail || '',
      rarity: item.rarity || def?.rarity || 'COMMON',
      icon: t === LootType.HELMET ? 'helmet' : t === LootType.ARMOR ? 'armor' : 'pack',
    };
  }
  if (t === LootType.ATTACHMENT) {
    const def = ATTACHMENT_DEFS[item.itemId];
    return {
      label: def?.label || 'ATTACHMENT',
      detail: def?.detail || '',
      rarity: item.rarity || def?.rarity || 'UNCOMMON',
      icon: 'attachment',
    };
  }
  const hDef = HEALING_DEFS[item.itemId || t] || HEALING_DEFS.MEDKIT;
  return { label: hDef.label, detail: hDef.detail, rarity: item.rarity || hDef.rarity, icon: 'heal' };
}

export function getLootIconSvg(iconKind) {
  switch (iconKind) {
    case 'weapon':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h15l3-3v4l-3 1H9l-2 5H5l1-5H3z"/></svg>';
    case 'ammo':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 20V8l2-4 2 4v12H7zM13 20V8l2-4 2 4v12h-4z"/></svg>';
    case 'helmet':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15a8 8 0 0 1 16 0v2H4z"/></svg>';
    case 'armor':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z"/></svg>';
    case 'pack':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="7" width="12" height="13" rx="2"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>';
    case 'attachment':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/></svg>';
    case 'heal':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>';
    default:
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="16" height="12" rx="2"/></svg>';
  }
}
