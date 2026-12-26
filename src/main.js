import './styles/main.css';
import { GameEngine } from './core/GameEngine.js';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  const engine = new GameEngine(canvas);

  window.__LAST_ZONE__ = engine;

  window.addEventListener('error', (event) => {
    console.error('[LAST ZONE] Uncaught error:', event.error || event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    console.error('[LAST ZONE] Unhandled rejection:', event.reason);
  });

  try {
    await engine.initialize();
  } catch (err) {
    console.error('[LAST ZONE] Fatal initialization error:', err);
    engine.uiManager.showError(err?.message || String(err));
  }

  // Register static/WASM asset caching Service Worker after boot
  if (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
