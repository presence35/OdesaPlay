// Must come first: a blocked store throws on property access, so it has to be
// repaired before any module that reads a preference is evaluated.
import './lib/safe-storage.ts';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initInstallCapture } from './utils/install.ts';

// Before React: the browser fires beforeinstallprompt once, early, and the
// event is gone if nobody is listening.
initInstallCapture();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
