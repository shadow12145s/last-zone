import { WeaponDefs } from '../weapons/WeaponDefs.js';
import {
  ATTACHMENT_DEFS,
  HELMET_REDUCTION,
  ARMOR_REDUCTION,
  getEffectiveWeaponStats,
  getLootDisplayInfo,
  getLootIconSvg,
  getRarityCss,
} from '../world/LootDefs.js';

export const ITEM_WEIGHTS = Object.freeze({
  MEDKIT: 2.0,
  SHIELD: 2.0,
  ENERGY: 1.0,
  BANDAGE: 0.5,
  GRENADE: 1.5,
});

export const BACKPACK_WEIGHT_CAPS = Object.freeze([14, 20, 26, 34]);

/**
 * Pure backpack capacity calculation (exported for unit tests).
 */
export function computeBackpackCapacity(player) {
  if (!player) return { used: 0, max: 14, pct: 0, free: 14 };
  const lv = Math.max(0, Math.min(3, player.backpackLevel || 0));
  const max = BACKPACK_WEIGHT_CAPS[lv] ?? 14;
  const used = Number(
    (
      (player.medkits || 0) * ITEM_WEIGHTS.MEDKIT +
      (player.shields || 0) * ITEM_WEIGHTS.SHIELD +
      (player.energyDrinks || 0) * ITEM_WEIGHTS.ENERGY +
      (player.bandages || 0) * ITEM_WEIGHTS.BANDAGE +
      (player.grenades || 0) * ITEM_WEIGHTS.GRENADE
    ).toFixed(1)
  );
  const free = Number(Math.max(0, max - used).toFixed(1));
  const pct = Math.min(100, Math.round((used / max) * 100));
  return { used, max, free, pct };
}

/**
 * Dedicated Battle Royale Inventory & Backpack UI Controller (TASK 04).
 * Reuses LAST ZONE's existing #backpack-drawer DOM structure and memoizes
 * render keys so idle frames perform zero DOM updates on mobile devices.
 */
export class InventoryController {
  constructor(els, handlers, getWeaponSvg) {
    this.els = els;
    this.handlers = handlers;
    this.getWeaponSvg = getWeaponSvg;
    this._lastKey = '';
    this._selectedItem = null;
  }

  resetCache() {
    this._lastKey = '';
  }

  inspect(title, subtitle, detail, rarity = 'COMMON') {
    this._selectedItem = { title, subtitle, detail, rarity };
    this._renderInspector();
  }

  _renderInspector() {
    const el = this.els.inspector;
    if (!el) return;
    if (!this._selectedItem) {
      el.innerHTML = '<span class="bp-insp-hint">Tap any item, weapon, or gear slot to inspect stats.</span>';
      return;
    }
    const { title, subtitle, detail, rarity } = this._selectedItem;
    const color = getRarityCss(rarity);
    el.innerHTML = `
      <div class="bp-insp-head">
        <strong style="color:${color}">${title}</strong>
        <span class="bp-insp-rarity" style="border-color:${color};color:${color}">${rarity}</span>
      </div>
      <div class="bp-insp-meta">${subtitle}${detail ? ` • ${detail}` : ''}</div>
    `;
  }

  render(player, nearbyPickups = []) {
    if (!player || !this.els.drawer || this.els.drawer.classList.contains('hidden')) return;

    const wKey = player.slots
      .map((w, i) =>
        w ? `${i}:${w.id}:${w.mag}:${w.reserve}:${JSON.stringify(w.attachments || {})}:${player.activeSlot === i}` : `${i}:_`
      )
      .join('|');
    const gKey = nearbyPickups.map((it) => `${it.id}:${it.type}`).join(',');
    const eqKey = `${player.helmetLevel}:${player.armorLevel}:${player.backpackLevel}:${player.medkits}:${player.bandages}:${player.shields}:${player.energyDrinks}:${player.grenades}:${player.health}:${player.shield}`;
    const nextKey = `${wKey}#${eqKey}#${gKey}`;
    if (nextKey === this._lastKey) return;
    this._lastKey = nextKey;

    // Capacity meter
    const cap = computeBackpackCapacity(player);
    if (this.els.capText) {
      this.els.capText.textContent = `CAPACITY ${cap.used} / ${cap.max} (${cap.free} FREE)`;
    }
    if (this.els.capFill) {
      this.els.capFill.style.width = `${cap.pct}%`;
      this.els.capFill.classList.toggle('warn', cap.pct >= 75 && cap.pct < 92);
      this.els.capFill.classList.toggle('full', cap.pct >= 92);
    }

    // 1. Weapons & Attachments column
    if (this.els.weaponsList) {
      this.els.weaponsList.innerHTML = '';
      for (let i = 0; i < 2; i += 1) {
        const w = player.slots[i];
        const card = document.createElement('div');
        card.className = `pubg-bp-item${player.activeSlot === i && w ? ' bp-equipped' : ''}`;
        if (!w) {
          card.innerHTML = `<strong>SLOT ${i + 1}: EMPTY</strong><small>Pick up a weapon from ground loot</small>`;
        } else {
          const eff = getEffectiveWeaponStats(w);
          const base = WeaponDefs[w.id];
          const isEquipped = player.activeSlot === i;
          const attEntries = Object.entries(w.attachments || {}).filter(([, id]) => Boolean(id));
          card.innerHTML = `
            <div class="bp-item-top">
              <strong>${base.name} ${isEquipped ? '• ACTIVE' : ''}</strong>
              <span class="bp-slot-tag">SLOT ${i + 1}</span>
            </div>
            <div class="pubg-w-icon">${this.getWeaponSvg(base.id)}</div>
            <small>AMMO: ${w.mag} / ${eff.magSize} (RES ${w.reserve}) • DMG ${eff.damage} • RLD ${eff.reloadTime}s</small>
            <div class="bp-att-row">
              ${
                attEntries.length > 0
                  ? attEntries
                      .map(([slot, attId]) => {
                        const ad = ATTACHMENT_DEFS[attId];
                        return `<button class="bp-att-chip" data-att-slot="${slot}" type="button" title="Detach ${ad?.label || attId}">${slot.toUpperCase()}: ${ad?.label || attId} ×</button>`;
                      })
                      .join('')
                  : '<small class="bp-muted">No attachments</small>'
              }
            </div>
            <div class="pubg-bp-item-actions">
              <button class="btn btn-secondary btn-sm bp-eq" type="button">${isEquipped ? 'ACTIVE' : 'EQUIP'}</button>
              <button class="btn btn-secondary btn-sm bp-reload" type="button" ${w.mag < eff.magSize && w.reserve > 0 ? '' : 'disabled'}>RELOAD</button>
              <button class="btn btn-ghost btn-sm bp-inspect" type="button">INFO</button>
              <button class="btn br-btn-red btn-sm bp-drop" type="button">DROP</button>
            </div>
          `;
          card.querySelector('.bp-eq')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.handlers.onSwitchSlot?.(i);
          });
          card.querySelector('.bp-reload')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.handlers.onReloadSlot?.(i);
          });
          card.querySelector('.bp-inspect')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.inspect(
              base.name,
              `DMG ${eff.damage} • HS ${Math.round(eff.damage * eff.headshotMult)} • RNG ${eff.range}m`,
              `MAG ${eff.magSize} • RLD ${eff.reloadTime}s • FOV ${eff.adsFov}°`,
              'RARE'
            );
          });
          card.querySelector('.bp-drop')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.handlers.onDropWeapon?.(i);
          });
          card.querySelectorAll('.bp-att-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
              this.handlers.onUiClick?.();
              const aSlot = btn.getAttribute('data-att-slot');
              this.handlers.onDetachAttachment?.(i, aSlot);
              this.inspect('DETACHED', `${aSlot.toUpperCase()} dropped on ground`, `From ${base.shortName}`, 'UNCOMMON');
            });
          });
        }
        this.els.weaponsList.appendChild(card);
      }

      if (player.slots[0] && player.slots[1]) {
        const swapBtn = document.createElement('button');
        swapBtn.type = 'button';
        swapBtn.className = 'btn btn-secondary btn-sm bp-swap-btn';
        swapBtn.textContent = '⇄ SWAP SLOT 1 & SLOT 2';
        swapBtn.addEventListener('click', () => {
          this.handlers.onUiClick?.();
          this.handlers.onSwapSlots?.();
          this.inspect('SWAPPED', 'Weapon Slot 1 ↔ Slot 2', 'Attachments & ammo preserved', 'COMMON');
        });
        this.els.weaponsList.appendChild(swapBtn);
      }
    }

    // 2. Equipment + Ammo + Healing Supplies column
    if (this.els.suppliesList) {
      this.els.suppliesList.innerHTML = '';

      // Equipment slots summary card
      const hlv = player.helmetLevel || 0;
      const alv = player.armorLevel || 0;
      const blv = player.backpackLevel || 0;
      const eqCard = document.createElement('div');
      eqCard.className = 'pubg-bp-item bp-gear-card';
      eqCard.innerHTML = `
        <strong>EQUIPMENT SLOTS</strong>
        <div class="bp-gear-grid">
          <div class="bp-gear-pill"><span>HLM</span><b>Lv.${hlv}</b><small>-${Math.round((HELMET_REDUCTION[hlv] || 0) * 100)}%</small></div>
          <div class="bp-gear-pill"><span>VEST</span><b>Lv.${alv}</b><small>-${Math.round((ARMOR_REDUCTION[alv] || 0) * 100)}%</small></div>
          <div class="bp-gear-pill"><span>BAG</span><b>Lv.${blv}</b><small>${cap.max}W</small></div>
        </div>
      `;
      eqCard.addEventListener('click', () => {
        this.inspect(
          'EQUIPPED GEAR',
          `Helmet Lv.${hlv} (-${Math.round((HELMET_REDUCTION[hlv] || 0) * 100)}% HS)`,
          `Vest Lv.${alv} (-${Math.round((ARMOR_REDUCTION[alv] || 0) * 100)}% Body) • Bag Lv.${blv} (${cap.max}W)`,
          hlv >= 3 || alv >= 3 ? 'LEGENDARY' : alv >= 2 ? 'RARE' : 'COMMON'
        );
      });
      this.els.suppliesList.appendChild(eqCard);

      // Typed ammunition reserve summary
      const ammo = player.getAmmoSummary ? player.getAmmoSummary() : {};
      const ammoEntries = Object.entries(ammo).filter(([, qty]) => qty > 0);
      const ammoCard = document.createElement('div');
      ammoCard.className = 'pubg-bp-item';
      ammoCard.innerHTML = `
        <strong>AMMUNITION</strong>
        <div class="bp-ammo-chips">
          ${
            ammoEntries.length > 0
              ? ammoEntries.map(([fam, qty]) => `<span class="bp-ammo-chip">${fam}: <b>${qty}</b></span>`).join('')
              : '<small class="bp-muted">No reserve ammo</small>'
          }
        </div>
      `;
      this.els.suppliesList.appendChild(ammoCard);

      // Stacked healing items (USE + DROP + INSPECT)
      const supplies = [
        { type: 'MEDKIT', qty: player.medkits || 0, label: 'MEDKIT', detail: '+50 HP • 1.8s', canUse: (player.medkits || 0) > 0 && player.health < player.maxHealth, rarity: 'RARE' },
        { type: 'BANDAGE', qty: player.bandages || 0, label: 'BANDAGE', detail: '+20 HP • 1.0s', canUse: (player.bandages || 0) > 0 && player.health < player.maxHealth, rarity: 'COMMON' },
        { type: 'SHIELD', qty: player.shields || 0, label: 'SHIELD CELL', detail: '+50 SHD • 1.4s', canUse: (player.shields || 0) > 0 && player.shield < player.maxShield, rarity: 'UNCOMMON' },
        { type: 'ENERGY', qty: player.energyDrinks || 0, label: 'ENERGY DRINK', detail: '+15 HP / +25 SHD', canUse: (player.energyDrinks || 0) > 0 && (player.health < player.maxHealth || player.shield < player.maxShield), rarity: 'UNCOMMON' },
      ];
      for (const s of supplies) {
        const card = document.createElement('div');
        card.className = 'pubg-bp-item';
        card.style.borderLeft = `3px solid ${getRarityCss(s.rarity)}`;
        card.innerHTML = `
          <div class="bp-item-top">
            <strong style="display:flex;align-items:center;gap:5px">${getLootIconSvg('heal')} ${s.label}</strong>
            <span class="bp-qty">×${s.qty}</span>
          </div>
          <small>${s.detail} • Wt ${ITEM_WEIGHTS[s.type]}</small>
          <div class="pubg-bp-item-actions">
            <button class="btn btn-primary btn-sm bp-use" type="button" ${s.canUse ? '' : 'disabled'}>USE</button>
            <button class="btn btn-ghost btn-sm bp-drop-sup" type="button" ${s.qty > 0 ? '' : 'disabled'}>DROP</button>
          </div>
        `;
        card.querySelector('.bp-use')?.addEventListener('click', () => {
          this.handlers.onUiClick?.();
          this.handlers.onUseSupply?.(s.type);
          this.inspect(s.label, s.detail, `Remaining: ${Math.max(0, s.qty - 1)}`, s.rarity);
        });
        card.querySelector('.bp-drop-sup')?.addEventListener('click', () => {
          this.handlers.onUiClick?.();
          this.handlers.onDropSupply?.(s.type);
          this.inspect(`DROPPED ${s.label}`, 'Placed on ground nearby', `Freed ${ITEM_WEIGHTS[s.type]} weight`, s.rarity);
        });
        this.els.suppliesList.appendChild(card);
      }
    }

    // 3. Ground Loot column
    if (this.els.groundList) {
      this.els.groundList.innerHTML = '';
      if (nearbyPickups.length === 0) {
        this.els.groundList.innerHTML = '<div class="pubg-bp-empty">No loot nearby</div>';
      } else {
        for (const it of nearbyPickups) {
          const info = getLootDisplayInfo(it);
          const color = getRarityCss(info.rarity);
          const card = document.createElement('div');
          card.className = 'pubg-bp-item';
          card.style.borderLeft = `3px solid ${color}`;
          card.innerHTML = `
            <strong style="display:flex;align-items:center;gap:6px"><span style="color:${color}">${getLootIconSvg(info.icon)}</span> ${info.label}</strong>
            <small style="color:${color}">${info.rarity}${info.detail ? ` • ${info.detail}` : ''}</small>
            <div class="pubg-bp-item-actions">
              <button class="btn btn-secondary btn-sm bp-pick" type="button">PICK UP</button>
              <button class="btn btn-ghost btn-sm bp-info" type="button">INFO</button>
            </div>
          `;
          card.querySelector('.bp-pick')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.handlers.onPickupItemById?.(it.id);
          });
          card.querySelector('.bp-info')?.addEventListener('click', () => {
            this.handlers.onUiClick?.();
            this.inspect(info.label, info.detail || 'Ground pickup', `Type: ${it.type}`, info.rarity);
          });
          this.els.groundList.appendChild(card);
        }
      }
    }

    this._renderInspector();
  }
}
