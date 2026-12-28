import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// After a new version is deployed, a tab that is still open asks for files that no longer exist. Reload once to pick up the new version.
addEventListener('vite:preloadError', (e) => {
  try { if (Date.now() - Number(sessionStorage.getItem('reloaded-at') ?? 0) < 30000) return; sessionStorage.setItem('reloaded-at', String(Date.now())); } catch { return; }
  e.preventDefault(); location.reload();
});

// Escape in an open drop-down list closes only the list, not the form behind it.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !(e.target instanceof Element)) return; const list = e.target.closest('select');
  try { if (list?.matches(':open')) e.stopImmediatePropagation(); } catch { /* older browsers close their own list */ }
}, true);

createRoot(document.getElementById('root')!).render(<App />);
