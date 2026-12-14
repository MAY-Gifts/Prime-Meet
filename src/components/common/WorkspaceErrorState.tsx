import { useState } from 'react';
import { Check, Copy, Database, RefreshCw } from 'lucide-react';
import schemaSql from '../../../supabase/schema.sql?raw';
import { isSupabaseSchemaMissingError } from '../../utils/meetingUtils';

interface WorkspaceErrorStateProps {
  error: string;
  onRetry: () => void;
}

export function WorkspaceErrorState({ error, onRetry }: WorkspaceErrorStateProps) {
  const [copied, setCopied] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const missingSchema = isSupabaseSchemaMissingError(error);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowSql(true);
    }
  };

  if (!missingSchema) {
    return (
      <div className="glass-panel rounded-2xl border-red-200/80 p-8 text-center dark:border-red-900/50">
        <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Unable to load your workspace
        </p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <div className="glass-panel mx-auto max-w-2xl rounded-2xl p-6 sm:p-8">
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <Database className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Initialize your Supabase database tables
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Your Supabase account is authenticated, but the{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              profiles
            </code>
            ,{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              meetings
            </code>
            , and{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              reminders
            </code>{' '}
            tables have not been created in your Supabase project yet.
          </p>
        </div>
      </div>

      <ol className="mt-6 space-y-2.5 border-t border-slate-200/70 pt-5 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
            01.
          </span>{' '}
          Click <strong className="font-medium text-slate-900 dark:text-white">Copy SQL Schema</strong>{' '}
          below.
        </li>
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
            02.
          </span>{' '}
          Open your Supabase project dashboard, go to{' '}
          <strong className="font-medium text-slate-900 dark:text-white">SQL Editor</strong>, paste the
          script, and click <strong className="font-medium text-slate-900 dark:text-white">Run</strong>.
          Also run{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs dark:bg-slate-800">
            supabase/migrations/20261214_primemeet_pwa_push.sql
          </code>{' '}
          to enable Web Push tables.
        </li>
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
            03.
          </span>{' '}
          Return here and click{' '}
          <strong className="font-medium text-slate-900 dark:text-white">Retry Connection</strong>.
        </li>
      </ol>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleCopySql}
          className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? 'SQL Schema Copied' : 'Copy SQL Schema'}</span>
        </button>

        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Retry Connection</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSql((prev) => !prev)}
          className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-white"
        >
          {showSql ? 'Hide SQL script' : 'View SQL script'}
        </button>
      </div>

      {showSql && (
        <pre className="mt-4 max-h-64 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
          <code>{schemaSql}</code>
        </pre>
      )}
    </div>
  );
}
