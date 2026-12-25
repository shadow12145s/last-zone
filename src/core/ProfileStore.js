const PROFILE_STORAGE_KEY = 'last_zone_profile_v1';

export const CharacterSkins = Object.freeze({
  VANGUARD: {
    id: 'VANGUARD',
    name: 'Vanguard Ops',
    role: 'Assault',
    cost: 0,
    armorColor: 0x264653,
    accentColor: 0xf59e0b,
    helmetColor: 0x1e293b,
    description: 'Standard-issue Veyron tactical combat fatigues with ambervisor.',
  },
  RECON: {
    id: 'RECON',
    name: 'Ghost Recon',
    role: 'Scout',
    cost: 0,
    armorColor: 0x2d4a36,
    accentColor: 0x22c55e,
    helmetColor: 0x1a2e22,
    description: 'Woodland stealth camouflage tailored for forest ambushes.',
  },
  PHANTOM: {
    id: 'PHANTOM',
    name: 'Cobalt Phantom',
    role: 'Spec-Ops',
    cost: 250,
    armorColor: 0x1d3557,
    accentColor: 0x38bdf8,
    helmetColor: 0x0f172a,
    description: 'Night-drop composite armor with cryo-blue telemetry optics.',
  },
  CRIMSON: {
    id: 'CRIMSON',
    name: 'Apex Enforcer',
    role: 'Heavy',
    cost: 500,
    armorColor: 0x5c1f25,
    accentColor: 0xef4444,
    helmetColor: 0x271215,
    description: 'Reinforced shockplate rig forged for close-quarters dominance.',
  },
});

export const LiveEventsData = Object.freeze([
  {
    id: 'evt-veyron-drop',
    title: 'OPERATION: VEYRON DROP',
    badge: 'ACTIVE EVENT',
    summary: 'Complete 3 Battle Royale matches (Online or Offline) on Veyron Island for +250 Credits.',
  },
  {
    id: 'evt-sharpshooter',
    title: 'SNIPER PROVING GROUNDS',
    badge: 'TRAINING CHALLENGE',
    summary: 'Test M24 Sniper & K9-TAC ballistics in the Training Ground range with zero zone pressure.',
  },
]);

export const NewsFeedData = Object.freeze([
  {
    id: 'news-v1',
    date: 'V1.0.0 RELEASE',
    title: 'Online 8-Player Multiplayer & Veyron Island Live',
    body: 'Squad up in Solo, Duo, Squad, or Custom Rooms with Socket.IO authoritative sync, 3D Lobby previews, and offline AI Battle Royale.',
  },
  {
    id: 'news-bridges',
    date: 'MAP UPDATE',
    title: 'Veyron Bay Bridges & Watchtower Open',
    body: 'Cross the new coastal harbor bridge with full Rapier physics colliders and scout loot zones from the north ridge.',
  },
]);

function generatePlayerId() {
  return `LZ-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export class ProfileStore {
  constructor() {
    this.data = this._load();
  }

  _load() {
    const defaults = {
      playerId: generatePlayerId(),
      username: `RAIDER-${Math.floor(100 + Math.random() * 899)}`,
      level: 1,
      xp: 0,
      credits: 300,
      selectedCharacter: 'VANGUARD',
      ownedCharacters: ['VANGUARD', 'RECON'],
      preferredWeapon: 'AR',
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
    };

    try {
      const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        ownedCharacters: Array.isArray(parsed.ownedCharacters)
          ? [...new Set(['VANGUARD', 'RECON', ...parsed.ownedCharacters])]
          : defaults.ownedCharacters,
      };
    } catch {
      return defaults;
    }
  }

  save() {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage blocked or unavailable
    }
  }

  get xpForNextLevel() {
    return 100 + (this.data.level - 1) * 75;
  }

  setUsername(name) {
    const clean = String(name || '')
      .trim()
      .replace(/[^\w- ]/g, '')
      .slice(0, 16);
    if (clean.length >= 2) {
      this.data.username = clean;
      this.save();
    }
    return this.data.username;
  }

  selectCharacter(skinId) {
    if (!CharacterSkins[skinId]) return false;
    if (!this.data.ownedCharacters.includes(skinId)) return false;
    this.data.selectedCharacter = skinId;
    this.save();
    return true;
  }

  buyCharacter(skinId) {
    const skin = CharacterSkins[skinId];
    if (!skin) return { ok: false, reason: 'Invalid item' };
    if (this.data.ownedCharacters.includes(skinId)) {
      this.data.selectedCharacter = skinId;
      this.save();
      return { ok: true, equipped: true };
    }
    if (this.data.credits < skin.cost) {
      return { ok: false, reason: `Need ${skin.cost} Credits` };
    }
    this.data.credits -= skin.cost;
    this.data.ownedCharacters.push(skinId);
    this.data.selectedCharacter = skinId;
    this.save();
    return { ok: true, purchased: true };
  }

  setPreferredWeapon(weaponId) {
    this.data.preferredWeapon = weaponId;
    this.save();
  }

  recordMatchOutcome({ isVictory, kills = 0, survivalSec = 0 }) {
    const gainedXp = 35 + kills * 25 + Math.floor(survivalSec * 0.4) + (isVictory ? 80 : 0);
    const gainedCredits = 25 + kills * 20 + (isVictory ? 100 : 0);

    this.data.matchesPlayed += 1;
    if (isVictory) this.data.wins += 1;
    this.data.kills += kills;
    this.data.credits += gainedCredits;
    this.data.xp += gainedXp;

    while (this.data.xp >= this.xpForNextLevel) {
      this.data.xp -= this.xpForNextLevel;
      this.data.level += 1;
    }

    this.save();
    return { gainedXp, gainedCredits };
  }
}
