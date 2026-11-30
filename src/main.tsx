// Must come first: a blocked store throws on property access, so it has to be
// repaired before any module that reads a preference is evaluated.
import './lib/safe-storage.ts';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
