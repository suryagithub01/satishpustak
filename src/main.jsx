import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// Auto-recover installed PWA / browser tabs if a new Vercel push changed hashed JS chunks
const RELOAD_GUARD_KEY = 'spb_chunk_reload_at';
function safeOneTimeReload() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    if (Date.now() - last < 15000) return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  window.location.reload();
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  safeOneTimeReload();
});

window.addEventListener('unhandledrejection', (event) => {
  const msg = String(event?.reason?.message || event?.reason || '');
  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('ChunkLoadError')
  ) {
    safeOneTimeReload();
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Automatic self-update whenever a new deployment is pushed (works on both Customer & SPB Manager apps)
let loadedBuildId = null;
let lastVersionCheckAt = 0;
let swRegistration = null;

async function checkForNewDeploy() {
  const now = Date.now();
  if (now - lastVersionCheckAt < 25000) return;
  lastVersionCheckAt = now;
  try {
    const res = await fetch('/api/app-version', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const nextId = data?.buildId;
    if (!nextId) return;
    if (!loadedBuildId) {
      loadedBuildId = nextId;
      return;
    }
    if (nextId !== loadedBuildId) {
      if (swRegistration) {
        await swRegistration.update().catch(() => {});
      }
      safeOneTimeReload();
    }
  } catch {
    // ignore offline errors
  }
}

if (import.meta.env.PROD) {
  window.addEventListener('load', () => {
    checkForNewDeploy();

    if ('serviceWorker' in navigator) {
      let reloadingForSw = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadingForSw) return;
        reloadingForSw = true;
        safeOneTimeReload();
      });

      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          swRegistration = reg;
        })
        .catch(() => {});
    }

    const onReturnToApp = () => {
      if (document.visibilityState === 'visible') {
        swRegistration?.update().catch(() => {});
        checkForNewDeploy();
      }
    };
    document.addEventListener('visibilitychange', onReturnToApp);
    window.addEventListener('focus', () => {
      swRegistration?.update().catch(() => {});
      checkForNewDeploy();
    });
  });
}
