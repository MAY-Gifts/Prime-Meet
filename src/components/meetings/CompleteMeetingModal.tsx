import { useEffect, useState } from 'react';
import { CalendarPlus, CheckCircle2, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { buildFollowUpDefaults } from '../../utils/meetingUtils';

export function CompleteMeetingModal() {
  const {
    completionTarget,
    closeCompleteModal,
    completeMeetingWithOutcome,
    openCreateModal,
    profile,
  } = useWorkspace();

  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (completionTarget) {
      setOutcomeNotes('');
      setError(null);
    }
  }, [completionTarget]);

  useEffect(() => {
    if (!completionTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        closeCompleteModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completionTarget, busy, closeCompleteModal]);

  if (!completionTarget) return null;

  const handleComplete = async (scheduleFollowUp: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await completeMeetingWithOutcome(completionTarget, outcomeNotes);
      closeCompleteModal();
      if (scheduleFollowUp) {
        openCreateModal({
          prefill: buildFollowUpDefaults(updated, profile?.defaultDurationMinutes ?? 45),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark meeting as completed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-meeting-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="complete-meeting-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Complete Meeting
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {completionTarget.title} · {completionTarget.clientCompany}
            </p>
          </div>
          <button
            type="button"
            onClick={closeCompleteModal}
            aria-label="Close completion dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        <div className="mt-4">
          <label htmlFor="outcome-notes" className="block text-xs font-medium text-slate-700">
            Post-call outcome & next steps (optional)
          </label>
          <textarea
            id="outcome-notes"
            rows={3}
            value={outcomeNotes}
            onChange={(e) => setOutcomeNotes(e.target.value)}
            placeholder="Key client takeaways, technical objections, or agreed POC milestones..."
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            If provided, this summary is appended to the meeting&apos;s notes.
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={closeCompleteModal}
            disabled={busy}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleComplete(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-slate-600" />
            <span>Complete & Schedule Follow-up</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleComplete(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{busy ? 'Saving...' : 'Mark Completed'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
