import { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { WorkspaceErrorState } from '../components/common/WorkspaceErrorState';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  MEETING_CATEGORIES,
  MEETING_STATUSES,
  type Meeting,
  type MeetingCategory,
  type MeetingStatus,
} from '../types/meeting';
import {
  CATEGORY_STYLES,
  buildDuplicateDefaults,
  filterMeetings,
  formatDateDisplay,
  formatReminderLabel,
  formatTimeDisplay,
  sanitizeHttpUrl,
} from '../utils/meetingUtils';

export function MeetingsPage() {
  const {
    meetings,
    loading,
    error,
    refreshData,
    openCreateModal,
    openEditModal,
    openCompleteModal,
    setSelectedMeeting,
    changeMeetingStatus,
    deleteMeeting,
  } = useWorkspace();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MeetingCategory | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<MeetingStatus | 'All'>('All');
  const [meetingToDelete, setMeetingToDelete] = useState<Meeting | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      filterMeetings(meetings, {
        search,
        category: categoryFilter,
        status: statusFilter,
      }),
    [meetings, search, categoryFilter, statusFilter]
  );

  const handleStatusChange = async (meeting: Meeting, status: MeetingStatus) => {
    setBusyId(meeting.id);
    setActionError(null);
    try {
      await changeMeetingStatus(meeting.id, status);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update meeting status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!meetingToDelete) return;
    setBusyId(meetingToDelete.id);
    setActionError(null);
    try {
      await deleteMeeting(meetingToDelete.id);
      setMeetingToDelete(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete meeting.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900">
            Meetings Directory
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Search, filter, and manage all client discovery calls, demos, and POC reviews.
          </p>
        </div>
        <p className="font-mono text-xs text-slate-500 tabular-nums">
          {filtered.length} {filtered.length === 1 ? 'meeting' : 'meetings'}
        </p>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search meetings"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, client, or contact..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search query"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by meeting category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as MeetingCategory | 'All')}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="All">All categories</option>
            {MEETING_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>

        {/* Status Segmented Tabs */}
        <div
          role="group"
          aria-label="Filter by meeting status"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
        >
          {(['All', ...MEETING_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === status
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {actionError}
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && <WorkspaceErrorState error={error} onRetry={refreshData} />}

      {/* Empty State */}
      {!loading && !error && filtered.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            {meetings.length === 0 ? 'No meetings scheduled yet' : 'No matching meetings'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {meetings.length === 0
              ? 'Create your first presales meeting to track clients, agendas, and reminders.'
              : 'Adjust your search query, category, or status filter.'}
          </p>
          {meetings.length === 0 ? (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              <span>Schedule First Meeting</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryFilter('All');
                setStatusFilter('All');
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Desktop Table */}
      {!loading && !error && filtered.length > 0 && (
        <>
          <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="px-5 py-3">Meeting & Client</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Date & Time</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reminder</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((meeting) => {
                    const catStyle = CATEGORY_STYLES[meeting.category];
                    const isBusy = busyId === meeting.id;
                    const safeOnlineUrl = sanitizeHttpUrl(meeting.onlineUrl);
                    return (
                      <tr
                        key={meeting.id}
                        className="transition-colors hover:bg-slate-50/80"
                      >
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => setSelectedMeeting(meeting)}
                            className="text-left font-medium text-slate-900 hover:text-indigo-700"
                          >
                            {meeting.title}
                          </button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span>{meeting.clientCompany}</span>
                            {meeting.contactPerson && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{meeting.contactPerson}</span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-xs"
                              style={{ backgroundColor: catStyle.dotColor }}
                              aria-hidden="true"
                            />
                            {meeting.category}
                          </span>
                        </td>

                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-900">
                            {formatDateDisplay(meeting.date)}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                            {formatTimeDisplay(meeting.startTime)} – {formatTimeDisplay(meeting.endTime)}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              meeting.status === 'Completed'
                                ? 'text-emerald-700'
                                : meeting.status === 'Cancelled'
                                  ? 'text-slate-500'
                                  : 'text-indigo-700'
                            }`}
                          >
                            {meeting.status === 'Completed' && (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {meeting.status === 'Cancelled' && (
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {meeting.status === 'Scheduled' && (
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{meeting.status}</span>
                          </span>
                        </td>

                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                          {formatReminderLabel(meeting.reminderMinutes)}
                        </td>

                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {safeOnlineUrl && meeting.status === 'Scheduled' && (
                              <a
                                href={safeOnlineUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Join ${meeting.title}`}
                                title="Join meeting"
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <ExternalLink className="h-4 w-4" />
                              </a>
                            )}
                            {meeting.status !== 'Completed' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openCompleteModal(meeting)}
                                aria-label={`Complete ${meeting.title}`}
                                title="Mark as completed"
                                className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-40"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                            )}
                            {meeting.status === 'Scheduled' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusChange(meeting, 'Cancelled')}
                                aria-label={`Cancel ${meeting.title}`}
                                title="Cancel meeting"
                                className="rounded-md p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40"
                              >
                                <Ban className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                openCreateModal({ prefill: buildDuplicateDefaults(meeting) })
                              }
                              aria-label={`Duplicate ${meeting.title}`}
                              title="Duplicate meeting"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(meeting)}
                              aria-label={`Edit ${meeting.title}`}
                              title="Edit meeting"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setMeetingToDelete(meeting)}
                              aria-label={`Delete ${meeting.title}`}
                              title="Delete meeting"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            {filtered.map((meeting) => {
              const catStyle = CATEGORY_STYLES[meeting.category];
              const safeOnlineUrl = sanitizeHttpUrl(meeting.onlineUrl);
              return (
                <div
                  key={meeting.id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span
                        className="h-2 w-2 rounded-xs"
                        style={{ backgroundColor: catStyle.dotColor }}
                        aria-hidden="true"
                      />
                      {meeting.category}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        meeting.status === 'Completed'
                          ? 'text-emerald-700'
                          : meeting.status === 'Cancelled'
                            ? 'text-slate-500'
                            : 'text-indigo-700'
                      }`}
                    >
                      {meeting.status === 'Completed' && (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      )}
                      {meeting.status === 'Cancelled' && (
                        <Ban className="h-3 w-3" aria-hidden="true" />
                      )}
                      {meeting.status === 'Scheduled' && (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{meeting.status}</span>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedMeeting(meeting)}
                    className="mt-2 block text-left font-display text-sm font-semibold text-slate-900 hover:text-indigo-700"
                  >
                    {meeting.title}
                  </button>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {meeting.clientCompany}
                    {meeting.contactPerson ? ` · ${meeting.contactPerson}` : ''}
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-xs text-slate-500 tabular-nums">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>
                      {formatDateDisplay(meeting.date)} · {formatTimeDisplay(meeting.startTime)} –{' '}
                      {formatTimeDisplay(meeting.endTime)}
                    </span>
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {safeOnlineUrl && meeting.status === 'Scheduled' && (
                      <a
                        href={safeOnlineUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Join</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(meeting)}
                      className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal({ prefill: buildDuplicateDefaults(meeting) })}
                      className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Duplicate
                    </button>
                    {meeting.status !== 'Completed' && (
                      <button
                        type="button"
                        onClick={() => openCompleteModal(meeting)}
                        className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Complete
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMeetingToDelete(meeting)}
                      className="min-h-[38px] rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(meetingToDelete)}
        title="Delete meeting"
        description={
          meetingToDelete
            ? `Permanently delete "${meetingToDelete.title}" with ${meetingToDelete.clientCompany}?`
            : ''
        }
        confirmLabel="Delete meeting"
        destructive
        busy={Boolean(busyId)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setMeetingToDelete(null)}
      />
    </div>
  );
}
