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
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
        <p className="font-display text-base font-semibold text-slate-900">
          Unable to load your workspace
        </p>
        <p className="mt-1 text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
          <Database className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Initialize your Supabase database tables
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            Your Supabase account is authenticated, but the{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              profiles
            </code>
            ,{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              meetings
            </code>
            , and{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              reminders
            </code>{' '}
            tables have not been created in your Supabase project yet.
          </p>
        </div>
      </div>

      <ol className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500">01.</span>{' '}
          Click <strong className="font-medium text-slate-900">Copy SQL Schema</strong> below.
        </li>
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500">02.</span>{' '}
          Open your Supabase project dashboard, go to{' '}
          <strong className="font-medium text-slate-900">SQL Editor</strong>, paste the script, and click{' '}
          <strong className="font-medium text-slate-900">Run</strong>.
        </li>
        <li>
          <span className="font-mono text-xs font-semibold text-slate-500">03.</span>{' '}
          Return here and click{' '}
          <strong className="font-medium text-slate-900">Retry Connection</strong>.
        </li>
      </ol>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleCopySql}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? 'SQL Schema Copied' : 'Copy SQL Schema'}</span>
        </button>

        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Retry Connection</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSql((prev) => !prev)}
          className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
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
