import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

function AppPlaceholder() {
  return (
    <main className="p-4">
      <h1 className="text-lg font-semibold">SiteRay</h1>
      <p className="text-sm opacity-75">Расширение инициализировано.</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppPlaceholder />
  </StrictMode>
);
