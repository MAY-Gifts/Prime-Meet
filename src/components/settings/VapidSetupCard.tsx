import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchWorkerPushStatus,
  getVapidBuildStatus,
  type VapidBuildStatus,
  type WorkerPushStatus,
} from '../../services/pushNotificationService';
import {
  verifyVapidKeyPair,
  type VapidPairValidationResult,
} from '../../utils/vapidValidation';

export function VapidSetupCard() {
  const [buildStatus, setBuildStatus] = useState<VapidBuildStatus | null>(null);
  const [workerStatus, setWorkerStatus] = useState<WorkerPushStatus | null>(null);
  const [checking, setChecking] = useState(false);

  const [validatorOpen, setValidatorOpen] = useState(false);
  const [publicKeyInput, setPublicKeyInput] = useState('');
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<VapidPairValidationResult | null>(null);

  const refreshStatus = useCallback(async () => {
    setChecking(true);
    try {
      const [build, worker] = await Promise.all([
        getVapidBuildStatus(),
        fetchWorkerPushStatus(),
      ]);
      setBuildStatus(build);
      setWorkerStatus(worker);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // Clear sensitive key material from component memory on unmount
  useEffect(() => {
    return () => {
      setPrivateKeyInput('');
      setPublicKeyInput('');
      setValidationResult(null);
    };
  }, []);

  const handleValidatePair = async () => {
    setValidating(true);
    try {
      const result = await verifyVapidKeyPair(
        publicKeyInput,
        privateKeyInput,
        subjectInput
      );
      setValidationResult(result);
    } finally {
      setValidating(false);
    }
  };

  const handleClearMemory = () => {
    setPublicKeyInput('');
    setPrivateKeyInput('');
    setSubjectInput('');
    setShowPrivateKey(false);
    setValidationResult(null);
  };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white/65 p-4 dark:border-slate-700/70 dark:bg-slate-900/55">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <p className="font-display text-xs font-semibold text-slate-900 dark:text-white">
            VAPID Web Push Configuration
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshStatus()}
          disabled={checking}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
        >
          <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Checking...' : 'Recheck Status'}</span>
        </button>
      </div>

      {/* Live Environment Status Summary */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200/70 bg-white/75 p-3 dark:border-slate-700/60 dark:bg-slate-800/60">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
              VITE_VAPID_PUBLIC_KEY
            </span>
            {buildStatus?.valid ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Valid P-256
              </span>
            ) : buildStatus?.configured ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                <XCircle className="h-3.5 w-3.5" />
                Invalid Key
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                Not Set
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {buildStatus?.valid
              ? `Active build fingerprint: ${buildStatus.keyFingerprint}`
              : buildStatus?.reason || 'Set VITE_VAPID_PUBLIC_KEY in Google AI Studio & Cloudflare Build Variables.'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/70 bg-white/75 p-3 dark:border-slate-700/60 dark:bg-slate-800/60">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Worker Secrets &amp; Cron
            </span>
            {workerStatus?.ready && workerStatus?.cronConfigured ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified
              </span>
            ) : workerStatus?.previewMode ? (
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Preview Mode
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                Incomplete
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {workerStatus?.ready && workerStatus?.cronConfigured
              ? 'VAPID keys and CRON_SECRET are verified in Cloudflare Worker Secrets (1-minute Cron Trigger active).'
              : workerStatus?.ready
                ? 'VAPID key pair verified. Confirm CRON_SECRET & Supabase Worker variables for 1-minute Cron Triggers.'
                : workerStatus?.previewMode
                  ? 'Worker secrets (VAPID_PRIVATE_KEY, CRON_SECRET) are verified only on Cloudflare Workers.'
                  : workerStatus?.issues[0] || 'Configure VAPID_PRIVATE_KEY, VAPID_SUBJECT & CRON_SECRET in Cloudflare Worker Secrets.'}
          </p>
        </div>
      </div>

      {workerStatus && !workerStatus.previewMode && workerStatus.issues.length > 0 && (
        <ul className="mt-2.5 space-y-1 rounded-lg border border-amber-200/80 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
          {workerStatus.issues.map((issue) => (
            <li key={issue}>• {issue}</li>
          ))}
        </ul>
      )}

      {/* Expandable Key-Pair Validator & Zero-Terminal Setup Guide */}
      <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
        <button
          type="button"
          aria-expanded={validatorOpen}
          onClick={() => setValidatorOpen((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-semibold text-indigo-700 hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200"
        >
          <span>VAPID Key-Pair Validator &amp; Dashboard Setup Guide</span>
          {validatorOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0" />
          )}
        </button>

        {validatorOpen && (
          <div className="mt-3 space-y-4">
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              Verify that your VAPID keys form a mathematically valid NIST P-256 ECDSA pair before pasting them into Google AI Studio and Cloudflare Worker Secrets. Keys entered below stay strictly in browser memory during this check and are never saved or transmitted.
            </p>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="vapid-validate-public"
                  className="block font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  VITE_VAPID_PUBLIC_KEY
                </label>
                <input
                  id="vapid-validate-public"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={publicKeyInput}
                  onChange={(e) => setPublicKeyInput(e.target.value)}
                  placeholder="Uncompressed 65-byte base64url public key (starts with B...)"
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="vapid-validate-private"
                  className="block font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  VAPID_PRIVATE_KEY (Cloudflare Worker Secret Only)
                </label>
                <div className="relative mt-1">
                  <input
                    id="vapid-validate-private"
                    type={showPrivateKey ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={privateKeyInput}
                    onChange={(e) => setPrivateKeyInput(e.target.value)}
                    placeholder="32-byte base64url private key scalar"
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    aria-label={showPrivateKey ? 'Hide private key' : 'Show private key'}
                    onClick={() => setShowPrivateKey((prev) => !prev)}
                    className="absolute inset-y-0 right-2 flex items-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPrivateKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="vapid-validate-subject"
                  className="block font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  VAPID_SUBJECT
                </label>
                <input
                  id="vapid-validate-subject"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  placeholder="mailto:support@koastatech.com"
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={validating}
                  onClick={() => void handleValidatePair()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{validating ? 'Verifying...' : 'Verify Key Pair'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearMemory}
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Clear Keys from Memory
                </button>
              </div>
            </div>

            {validationResult && (
              <div
                role="status"
                className={`rounded-lg border p-3 text-xs ${
                  validationResult.valid
                    ? 'border-emerald-200 bg-emerald-50/85 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/45 dark:text-emerald-200'
                    : 'border-red-200 bg-red-50/85 text-red-800 dark:border-red-500/30 dark:bg-red-950/45 dark:text-red-200'
                }`}
              >
                <p className="font-semibold">
                  {validationResult.valid
                    ? 'Cryptographic verification passed: keys form a valid VAPID P-256 pair.'
                    : 'VAPID configuration check failed:'}
                </p>
                <ul className="mt-1.5 space-y-1 text-[11px]">
                  <li className="flex items-center gap-1.5">
                    {validationResult.publicKeyValid ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    )}
                    <span>
                      Public Key: {validationResult.publicKeyValid ? 'Valid 65-byte P-256 point' : validationResult.publicKeyError}
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    {validationResult.privateKeyValid ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    )}
                    <span>
                      Private Key: {validationResult.privateKeyValid ? 'Valid 32-byte scalar' : validationResult.privateKeyError}
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    {validationResult.keyPairMatch ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    )}
                    <span>
                      ECDSA Signature Match: {validationResult.keyPairMatch ? 'Public and private keys match' : (validationResult.keyPairError || 'Not matched')}
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    {validationResult.subjectValid ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    )}
                    <span>
                      Subject: {validationResult.subjectValid ? 'Valid mailto:/https:// contact' : validationResult.subjectError}
                    </span>
                  </li>
                </ul>
              </div>
            )}

            {/* Zero-Terminal Dashboard Instructions */}
            <div className="grid grid-cols-1 gap-2.5 text-[11px] sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-slate-800/50">
                <p className="font-semibold text-slate-900 dark:text-white">
                  1. Google AI Studio (Preview Build)
                </p>
                <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                  Add <code className="font-mono">VITE_VAPID_PUBLIC_KEY</code> only. Never store <code className="font-mono">VAPID_PRIVATE_KEY</code> in client variables.
                </p>
              </div>
              <div className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-700/60 dark:bg-slate-800/50">
                <p className="font-semibold text-slate-900 dark:text-white">
                  2. Cloudflare Dashboard (Production)
                </p>
                <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                  In <strong>Workers &amp; Pages → primemeet → Settings → Variables and Secrets</strong>, add <code className="font-mono">VITE_VAPID_PUBLIC_KEY</code> (Build + Runtime Variable), <code className="font-mono">VAPID_SUBJECT</code> (Variable), <code className="font-mono">VAPID_PRIVATE_KEY</code> (Secret), and <code className="font-mono">CRON_SECRET</code> (Secret).
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
