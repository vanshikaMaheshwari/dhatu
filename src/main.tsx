import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Self-hosted fonts (work offline): Baloo 2 for display, Noto for body text.
import '@fontsource/baloo-2/500.css';
import '@fontsource/baloo-2/700.css';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/600.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/600.css';

import './styles/tokens.css';
import './styles/base.css';
import './i18n';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
