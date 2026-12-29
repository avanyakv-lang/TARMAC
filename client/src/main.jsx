import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import 'leaflet/dist/leaflet.css';
import './index.css';
import './theme.css';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { App } from './App.jsx';
import { ToastProvider } from './components/ui/ToastProvider.jsx';

import { isAndroidApp } from './utils/platform.js';

if (isAndroidApp) {
  document.documentElement.classList.add('android-app');
} else if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <BrowserRouter>
          <ToastProvider>
            <App />
          </ToastProvider>
        </BrowserRouter>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
);
