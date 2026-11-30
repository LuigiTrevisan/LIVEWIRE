import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import InstallPrompt from './InstallPrompt';
import './styles.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <InstallPrompt />
  </React.StrictMode>,
);
