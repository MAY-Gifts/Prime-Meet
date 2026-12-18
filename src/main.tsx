/// <reference types="vite-plugin-pwa/client" />

import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// The Android Trusted Web Activity launches with ?experience=android.
// Keep this presentation flag for the life of the app tab so client-side
// navigation does not fall back to the website's visual system.
const isAndroidAppLaunch =
  new URLSearchParams(window.location.search).get('experience') === 'android';

try {
  if (isAndroidAppLaunch) {
    window.sessionStorage.setItem('primemeet-experience', 'android');
  }

  if (
    isAndroidAppLaunch ||
    window.sessionStorage.getItem('primemeet-experience') === 'android'
  ) {
    document.documentElement.classList.add('android-app');
  }
} catch {
  // The app remains fully usable if browser storage is unavailable.
}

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
