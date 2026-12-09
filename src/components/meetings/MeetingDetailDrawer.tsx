import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Bell,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  History,
  Mail,
  MapPin,
  Pencil,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  CATEGORY_STYLES,
  buildDuplicateDefaults,
  buildFollowUpDefaults,
  formatDateDisplay,
  formatDuration,
  formatPrepBriefMarkdown,
  formatReminderLabel,
  formatTimeDisplay,
  generateIcsContent,
  getClientHistory,
  sanitizeHttpUrl,
  sanitizeMailtoEmail,
} from '../../utils/meetingUtils';
import { ConfirmDialog } from '../common/ConfirmDialog';

export function MeetingDetailDrawer() {
  const {
    meetings,
    profile,
    selectedMeeting,
    setSelectedMeeting,
    openCreateModal,
    openEditModal,
    openCompleteModal,
    changeMeetingStatus,
    deleteMeeting,
  } = useWorkspace();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [briefCopied, setBriefCopied] = useState(false);

  const clientHistory = useMemo(() => {
    if (!selectedMeeting) return [];
    return getClientHistory(meetings, selectedMeeting.clientCompany, selectedMeeting.id);
  }, [meetings, selectedMeeting]);

  useEffect(() => {
    if (!selectedMeeting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmDeleteOpen && !busy) {
        setSelectedMeeting(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMeeting, confirmDeleteOpen, busy, setSelectedMeeting]);

  if (!selectedMeeting) return null;

  const categoryStyle = CATEGORY_STYLES[selectedMeeting.category];
  const safeOnlineUrl = sanitizeHttpUrl(selectedMeeting.onlineUrl);
  const safeContactEmail = sanitizeMailtoEmail(selectedMeeting.contactEmail);

  const handleStatusChange = async (status: 'Cancelled' | 'Scheduled') => {
    setBusy(true);
    setActionError(null);
    try {
      await changeMeetingStatus(selectedMeeting.id, status);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await deleteMeeting(selectedMeeting.id);
      setConfirmDeleteOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete meeting.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadIcs = () => {
    const ics = generateIcsContent(selectedMeeting);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = selectedMeeting.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug || 'meeting'}-${selectedMeeting.date}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(formatPrepBriefMarkdown(selectedMeeting));
      setBriefCopied(true);
      window.setTimeout(() => setBriefCopied(false), 2200);
    } catch {
      setActionError('Unable to copy brief to clipboard in this browser.');
    }
  };

  const handleScheduleFollowUp = () => {
    openCreateModal({
      prefill: buildFollowUpDefaults(selectedMeeting, profile?.defaultDurationMinutes ?? 45),
    });
  };

  const handleDuplicate = () => {
    openCreateModal({
      prefill: buildDuplicateDefaults(selectedMeeting),
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-meeting-title"
      >
        <div
          className="fixed inset-0"
          onClick={() => setSelectedMeeting(null)}
          aria-hidden="true"
        />
        <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-xl">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <span
                    className="h-2 w-2 rounded-xs"
                    style={{ backgroundColor: categoryStyle.dotColor }}
                    aria-hidden="true"
                  />
                  {selectedMeeting.category}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    selectedMeeting.status === 'Completed'
                      ? 'text-emerald-700'
                      : selectedMeeting.status === 'Cancelled'
                        ? 'text-slate-500'
                        : 'text-indigo-700'
                  }`}
                >
                  {selectedMeeting.status === 'Completed' && (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  )}
                  {selectedMeeting.status === 'Cancelled' && (
                    <Ban className="h-3 w-3" aria-hidden="true" />
                  )}
                  {selectedMeeting.status === 'Scheduled' && (
                    <Clock className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{selectedMeeting.status}</span>
                </span>
              </div>
              <h2
                id="drawer-meeting-title"
                className="mt-1.5 font-display text-lg font-semibold text-slate-900"
              >
                {selectedMeeting.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setSelectedMeeting(null)}
              aria-label="Close meeting details"
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Utility Strip: Follow-up, Duplicate, ICS Export, Copy Prep Brief */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-6 py-2.5">
            <button
              type="button"
              onClick={handleScheduleFollowUp}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-slate-500" />
              <span>Schedule Follow-up</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicate}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Copy className="h-3.5 w-3.5 text-slate-500" />
              <span>Duplicate</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadIcs}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>.ics</span>
            </button>

            <button
              type="button"
              onClick={handleCopyBrief}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {briefCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>{briefCopied ? 'Brief Copied' : 'Copy Brief'}</span>
            </button>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {actionError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {actionError}
              </div>
            )}

            {/* Schedule & Client Metadata */}
            <dl className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-5 text-sm">
              <div className="flex items-start gap-3">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div>
                  <dt className="text-xs text-slate-500">Date & Time</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {formatDateDisplay(selectedMeeting.date)} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatTimeDisplay(selectedMeeting.startTime)} –{' '}
                      {formatTimeDisplay(selectedMeeting.endTime)}
                    </span>{' '}
                    <span className="text-xs font-normal text-slate-500">
                      ({formatDuration(selectedMeeting.startTime, selectedMeeting.endTime)})
                    </span>
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div>
                  <dt className="text-xs text-slate-500">Client / Company</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {selectedMeeting.clientCompany}
                  </dd>
                </div>
              </div>

              {(selectedMeeting.contactPerson || selectedMeeting.contactEmail) && (
                <div className="flex items-start gap-3">
                  <User className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <dt className="text-xs text-slate-500">Primary Contact</dt>
                    <dd className="mt-0.5 text-slate-900">
                      {selectedMeeting.contactPerson || '—'}
                      {safeContactEmail && (
                        <a
                          href={`mailto:${safeContactEmail}`}
                          className="mt-0.5 flex items-center gap-1.5 text-xs text-indigo-600 hover:underline"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {safeContactEmail}
                        </a>
                      )}
                    </dd>
                  </div>
                </div>
              )}

              {safeOnlineUrl && (
                <div className="flex items-start gap-3">
                  <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <dt className="text-xs text-slate-500">Online Meeting</dt>
                    <dd className="mt-0.5 truncate">
                      <a
                        href={safeOnlineUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-indigo-600 hover:underline"
                      >
                        {safeOnlineUrl}
                      </a>
                    </dd>
                  </div>
                </div>
              )}

              {selectedMeeting.physicalLocation && (
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div>
                    <dt className="text-xs text-slate-500">Physical Location</dt>
                    <dd className="mt-0.5 text-slate-900">{selectedMeeting.physicalLocation}</dd>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div>
                  <dt className="text-xs text-slate-500">Reminder</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {formatReminderLabel(selectedMeeting.reminderMinutes)}
                  </dd>
                </div>
              </div>
            </dl>

            {/* Agenda */}
            <div>
              <h3 className="font-display text-xs font-semibold text-slate-700">Agenda</h3>
              <div className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
                {selectedMeeting.agenda || 'No agenda recorded yet.'}
              </div>
            </div>

            {/* Notes */}
            <div>
              <h3 className="font-display text-xs font-semibold text-slate-700">
                Prep &amp; follow-up notes
              </h3>
              <div className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
                {selectedMeeting.notes || 'No notes added yet.'}
              </div>
            </div>

            {/* Client History */}
            <div className="border-t border-slate-200 pt-5">
              <div className="flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-slate-700">
                  <History className="h-3.5 w-3.5 text-slate-500" />
                  <span>Client history · {selectedMeeting.clientCompany}</span>
                </h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {clientHistory.length}
                </span>
              </div>

              {clientHistory.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No other sessions logged for {selectedMeeting.clientCompany} yet.
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {clientHistory.map((related) => (
                    <li key={related.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedMeeting(related)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-900">
                            {related.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {formatDateDisplay(related.date)} · {related.category}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-medium ${
                            related.status === 'Completed'
                              ? 'text-emerald-700'
                              : related.status === 'Cancelled'
                                ? 'text-slate-400'
                                : 'text-indigo-700'
                          }`}
                        >
                          {related.status}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {selectedMeeting.status !== 'Completed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openCompleteModal(selectedMeeting)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Mark Completed</span>
                  </button>
                )}

                {selectedMeeting.status === 'Scheduled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('Cancelled')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Cancel Meeting</span>
                  </button>
                )}

                {selectedMeeting.status !== 'Scheduled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('Scheduled')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>Reopen as Scheduled</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEditModal(selectedMeeting)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDeleteOpen(true)}
                  aria-label={`Delete ${selectedMeeting.title}`}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete meeting"
        description={`Are you sure you want to permanently delete "${selectedMeeting.title}"? This action cannot be undone.`}
        confirmLabel="Delete meeting"
        destructive
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}
