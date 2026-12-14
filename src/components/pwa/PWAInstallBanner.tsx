import { Download, Smartphone, X } from 'lucide-react';
import { PrimeMeetLogo } from '../brand/PrimeMeetLogo';

interface PWAInstallBannerProps {
  visible: boolean;
  isIosSafari: boolean;
  platformLabel: string;
  onInstall: () => void;
  onDismiss: () => void;
}

export function PWAInstallBanner({
  visible,
  isIosSafari,
  platformLabel,
  onInstall,
  onDismiss,
}: PWAInstallBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Install PrimeMeet application"
      className="border-b border-indigo-200/70 bg-indigo-50/75 px-4 py-2.5 backdrop-blur-md sm:px-6 lg:px-8 dark:border-indigo-500/25 dark:bg-indigo-950/45"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <PrimeMeetLogo variant="mark" size="sm" />
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-semibold text-slate-900 dark:text-white">
              Install PrimeMeet App on {platformLabel}
            </p>
            <p className="truncate text-[11px] text-slate-600 dark:text-slate-300">
              Launch directly from your home screen with native meeting reminders.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onInstall}
            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
          >
            {isIosSafari ? <Smartphone className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
            <span>{isIosSafari ? 'How to Install' : 'Install App'}</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss install banner"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
