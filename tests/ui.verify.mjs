import fs from 'node:fs';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import { MinimapRenderer } from '../src/ui/MinimapRenderer.js';
import { SOUNDTRACKS, midiToHz } from '../src/audio/SoundtrackDefs.js';
import { AudioManager } from '../src/audio/AudioManager.js';
import { MAP_IDS, setActiveMap, getTerrainHeight } from '../src/world/TerrainNoise.js';

const root = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/styles/main.css'), 'utf8');
const uiJs = fs.readFileSync(path.join(root, 'src/ui/UIManager.js'), 'utf8');
const inputJs = fs.readFileSync(path.join(root, 'src/input/InputManager.js'), 'utf8');

console.log('1. Checking all UIManager getElementById references exist in index.html...');
const idMatches = [...uiJs.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
assert(idMatches.length >= 90, `Expected >= 90 DOM element bindings, got ${idMatches.length}`);
for (const id of idMatches) {
  assert(
    html.includes(`id="${id}"`),
    `Missing element id="${id}" in index.html referenced by UIManager.js`
  );
}

console.log('2. Checking 6 mode cards & responsive grid consistency...');
for (const mode of ['SOLO', 'ONLINE_DUO', 'ONLINE_SQUAD', 'CUSTOM_ROOM', 'TRAINING_GROUND', 'ZOMBIE']) {
  assert(html.includes(`data-mode="${mode}"`), `Missing mode card data-mode="${mode}"`);
}
assert(
  css.includes('grid-template-columns: repeat(6, minmax(132px, 1fr))'),
  'Mobile @media rule should allocate 6 horizontal mode card columns'
);

console.log('3. Checking CSS UI Patterns (safe-area, touch targets >= 44px, focus-visible, [hidden])...');
assert(css.includes('[hidden]'), 'Missing explicit [hidden] specificity rule');
assert(css.includes(':focus-visible'), 'Missing :focus-visible keyboard accessibility states');
assert(css.includes('min-width: 44px; min-height: 44px;'), 'Missing >= 44px mobile touch target sizing');
assert(css.includes('font-variant-numeric: tabular-nums;'), 'Missing tabular-nums width stability');

console.log('4. Checking InputManager stuck-input lifecycle guards & dual-side camera drag...');
assert(inputJs.includes('visibilitychange'), 'Missing visibilitychange reset guard');
assert(inputJs.includes('lostpointercapture'), 'Missing lostpointercapture guard on touch controls');
assert(inputJs.includes('cameraDragZoneLeft'), 'Missing left-side camera drag zone binding');
assert(html.includes('id="setting-aim-assist"'), 'Missing Aim Assist selector');
assert(html.includes('id="setting-hud-layout"'), 'Missing HUD Layout selector');
assert(html.includes('id="setting-hud-scale"'), 'Missing HUD Scale slider');
assert(html.includes('id="setting-hud-opacity"'), 'Missing HUD Opacity slider');
assert(css.includes('.touch-controls.layout-left'), 'Missing mirrored left-handed HUD layout CSS');
assert(css.includes('.crosshair.assist-lock'), 'Missing Aim Assist crosshair lock indicator CSS');

console.log('5. Checking MinimapRenderer renders ZoneDevices & SafeZone safely...');
const mockCtx = {
  calls: [],
  clearRect() {},
  drawImage() {},
  save() {},
  restore() {},
  translate() {},
  rotate() {},
  setLineDash() {},
  beginPath() {},
  arc() {},
  rect() {},
  fillRect(...args) { this.calls.push(['fillRect', args]); },
  strokeRect() {},
  moveTo() {},
  lineTo() {},
  closePath() {},
  fill() {},
  stroke() {},
};
const minimap = new MinimapRenderer({ width: 126, height: 126, getContext: () => mockCtx });
minimap._terrainCache = { width: 126, height: 126 };
minimap.render(
  0.016,
  { x: 0, z: 0 },
  0,
  { targetX: 0, targetZ: 0, targetRadius: 100, currentX: 0, currentZ: 0, currentRadius: 140, state: 'HOLD' },
  {
    devices: [
      { id: 'SCANNER_CENTER', kind: 'SCANNER', x: 10, z: -15, cooldownTimer: 0 },
      { id: 'RECHARGE_EAST', kind: 'RECHARGE', x: 60, z: 20, cooldownTimer: 12 },
    ],
  }
);
assert.equal(mockCtx.calls.filter((c) => c[0] === 'fillRect').length, 2, 'Expected 2 zone device markers drawn');

console.log('6. Checking multi-layer soundtrack definitions & AudioManager metadata...');
for (const id of ['MENU', 'LOBBY', 'GAMEPLAY', 'ZOMBIE']) {
  const tr = SOUNDTRACKS[id];
  assert(tr && tr.bpm >= 90 && tr.steps === 32, `Invalid soundtrack ${id}`);
  assert.equal(tr.bass.length, 32, `${id} bass should have 32 steps`);
  assert.equal(tr.lead.length, 32, `${id} lead should have 32 steps`);
  assert.equal(tr.arp.length, 32, `${id} arp should have 32 steps`);
  assert.equal(tr.kick.length, 32, `${id} kick should have 32 steps`);
  assert.equal(tr.snare.length, 32, `${id} snare should have 32 steps`);
  assert.equal(tr.hat.length, 32, `${id} hat should have 32 steps`);
  assert(Object.keys(tr.chords).length >= 4, `${id} should have >= 4 chords`);
}
assert(Math.abs(midiToHz(69) - 440) < 0.01, 'A4 should be 440 Hz');
const audioMgr = new AudioManager();
audioMgr.setMusicTrack('ZOMBIE');
const info = audioMgr.getTrackInfo();
assert.equal(info.mode, 'ZOMBIE');
assert.equal(info.title, 'Outbreak Protocol');
assert.equal(typeof audioMgr.playDefeat, 'function');
assert.equal(typeof audioMgr.loadCustomSongFile, 'function');
audioMgr.dispose();

console.log('7. Checking REDROCK_CANYON new map & interactive drag-and-drop HUD Editor...');
assert(MAP_IDS.includes('VEYRON_ISLAND') && MAP_IDS.includes('REDROCK_CANYON'), 'Expected both maps');
setActiveMap('REDROCK_CANYON');
const desertH = getTerrainHeight(0, 16);
assert(Number.isFinite(desertH) && desertH > 2, `Expected valid REDROCK height, got ${desertH}`);
setActiveMap('VEYRON_ISLAND');
assert(html.includes('id="hud-edit-toolbar"'), 'Missing HUD edit toolbar');
assert(html.includes('id="btn-open-hud-editor"'), 'Missing Customize HUD Layout button');
assert(html.includes('id="btn-map-redrock"'), 'Missing Redrock Canyon map selector button');
assert(html.includes('data-hud-id="vitals"'), 'Missing draggable vitals marker');
assert(html.includes('id="btn-hud-backpack"'), 'Missing PUBG backpack button');
assert(html.includes('id="btn-hud-drop"'), 'Missing PUBG drop weapon button');
assert(html.includes('id="pickup-list"'), 'Missing PUBG ground pickup list');
assert(html.includes('id="backpack-drawer"'), 'Missing PUBG backpack drawer');
assert(html.includes('id="hud-edit-opacity"'), 'Missing live opacity slider inside HUD editor');
assert(css.includes('.fn-hp-track { height: 8px; }'), 'Expected compact 8px health bar height');

console.log('ALL UI CONTRACT VERIFICATION TESTS PASSED!', {
  domBindings: idMatches.length,
  deviceMarkersDrawn: 2,
  soundtracks: Object.keys(SOUNDTRACKS).length,
  maps: MAP_IDS,
});
