import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { backend } from './lib/backend/index.ts';
import { configurePrefsAdapter } from './lib/prefsStorage.ts';
import { hydrateCustomTemplates } from './lib/customTemplates.ts';
import { hydrateCustomThemes } from './lib/templateThemes.ts';
import { hydrateWorkspaceLayout } from './hooks/useWorkspaceLayout.ts';

async function bootstrap() {
  try {
    configurePrefsAdapter(backend.prefs);
    await Promise.allSettled([
      hydrateCustomTemplates(),
      hydrateCustomThemes(),
      hydrateWorkspaceLayout(),
    ]);
  } finally {
    const rootEl = document.getElementById('root');
    if (rootEl) {
      ReactDOM.createRoot(rootEl).render(
        <React.StrictMode>
          <App />
        </React.StrictMode>
      );
    }
  }
}

void bootstrap();
