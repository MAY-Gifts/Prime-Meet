/// <reference types="vite-plugin-pwa/client" />

// Safari 9 does not provide Fetch API; load its XHR-based polyfill before Supabase.
import 'whatwg-fetch';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker cleanly with automatic updates
if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        // Check for SW updates periodically while app stays open
        window.setInterval(() => {
          void registration.update();
        }, 60 * 60 * 1000);
      }
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
