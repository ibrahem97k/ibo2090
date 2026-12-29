import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadedForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloadedForUpdate) {
      reloadedForUpdate = true;
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .getRegistrations()
      .then(async (regs) => {
        for (const reg of regs) {
          const scriptUrl =
            reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
          if (scriptUrl.includes('dev-sw.js')) {
            await reg.unregister().catch(() => {});
            if ('caches' in window) {
              const keys = await caches.keys().catch(() => []);
              await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
            }
          } else {
            void reg.update().catch(() => {});
          }
        }
      })
      .catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(<App />);
