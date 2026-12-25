import fs from 'node:fs';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import { MinimapRenderer } from '../src/ui/MinimapRenderer.js';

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

console.log('4. Checking InputManager stuck-input lifecycle guards...');
assert(inputJs.includes('visibilitychange'), 'Missing visibilitychange reset guard');
assert(inputJs.includes('lostpointercapture'), 'Missing lostpointercapture guard on touch controls');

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

console.log('ALL UI CONTRACT VERIFICATION TESTS PASSED!', {
  domBindings: idMatches.length,
  deviceMarkersDrawn: 2,
});
