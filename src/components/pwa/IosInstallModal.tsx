import { useEffect } from 'react';
import { PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface IosInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export function IosInstallModal({ open, onClose }: IosInstallModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-4 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="glass-modal relative z-10 w-full max-w-md rounded-2xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/15 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="ios-install-title"
                className="font-display text-base font-semibold text-slate-900 dark:text-white"
              >
                Install PrimeMeet on iPhone / iPad
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Add to your Home Screen for standalone access &amp; push alerts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close installation guide"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
          <li className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 font-mono text-xs font-semibold text-white dark:bg-indigo-600">
              1
            </span>
            <div className="min-w-0">
              <p className="font-medium">Tap the Safari Share button</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Share className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Located in Safari&apos;s toolbar at the bottom or top of your screen.</span>
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 font-mono text-xs font-semibold text-white dark:bg-indigo-600">
              2
            </span>
            <div className="min-w-0">
              <p className="font-medium">Select &ldquo;Add to Home Screen&rdquo;</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <PlusSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Scroll down in the share sheet and tap Add.</span>
              </p>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-700/70 dark:bg-slate-800/60">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 font-mono text-xs font-semibold text-white dark:bg-indigo-600">
              3
            </span>
            <div className="min-w-0">
              <p className="font-medium">Open PrimeMeet from your Home Screen</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                iOS 16.4+ supports native Web Push notifications when launched from the Home Screen icon.
              </p>
            </div>
          </li>
        </ol>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
