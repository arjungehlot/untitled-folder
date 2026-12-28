import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// After a new version is deployed, a tab that is still open asks for files that no longer exist. Reload once to pick up the new version.
addEventListener('vite:preloadError', (e) => {
  try { if (Date.now() - Number(sessionStorage.getItem('reloaded-at') ?? 0) < 30000) return; sessionStorage.setItem('reloaded-at', String(Date.now())); } catch { return; }
  e.preventDefault(); location.reload();
});

createRoot(document.getElementById('root')!).render(<App />);
