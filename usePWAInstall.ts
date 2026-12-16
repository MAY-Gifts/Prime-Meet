import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'primemeet_pwa_install_dismissed_at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone = window.matchMedia?.('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return Boolean(mqStandalone || iosStandalone);
}

function detectPlatformDetails(): {
  isIosSafari: boolean;
  platformLabel: string;
} {
  if (typeof navigator === 'undefined') {
    return { isIosSafari: false, platformLabel: 'Desktop' };
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

  let platformLabel = 'Desktop';
  if (isIos) platformLabel = 'iPhone / iPad';
  else if (/Android/i.test(ua)) platformLabel = 'Android';
  else if (/CrOS/i.test(ua)) platformLabel = 'Chromebook';
  else if (/Mac OS X/i.test(ua)) platformLabel = 'macOS';
  else if (/Windows/i.test(ua)) platformLabel = 'Windows';

  return {
    isIosSafari: isIos && isSafari,
    platformLabel,
  };
}

function isDismissedRecently(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => isDismissedRecently());
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const { isIosSafari, platformLabel } = detectPlatformDetails();

  useEffect(() => {
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosGuideOpen(false);
    };

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onModeChange = () => {
      setIsInstalled(checkIsStandalone());
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    mq?.addEventListener('change', onModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      mq?.removeEventListener('change', onModeChange);
    };
  }, []);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'ios-guide' | 'unavailable'> => {
    if (isInstalled) return 'accepted';

    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
      }
      return choice.outcome;
    }

    if (isIosSafari) {
      setIosGuideOpen(true);
      return 'ios-guide';
    }

    return 'unavailable';
  }, [deferredPrompt, isInstalled, isIosSafari]);

  const showInstallBanner =
    !isInstalled && !bannerDismissed && (Boolean(deferredPrompt) || isIosSafari);

  return {
    isInstalled,
    canNativeInstall: Boolean(deferredPrompt),
    isIosSafari,
    platformLabel,
    showInstallBanner,
    iosGuideOpen,
    setIosGuideOpen,
    promptInstall,
    dismissBanner,
  };
}
