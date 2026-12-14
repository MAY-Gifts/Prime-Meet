import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ban,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  ListTodo,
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
  buildDuplicateDefaults,
  exportMeetingsToCsv,
  exportMeetingsToJson,
  filterMeetings,
  formatDateDisplay,
  formatReminderLabel,
  formatTimeDisplay,
  getCategoryStyle,
  sanitizeHttpUrl,
  toLocalDateString,
} from '../utils/meetingUtils';

export function MeetingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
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

  const initialStatusParam = searchParams.get('status');
  const validInitialStatus: MeetingStatus | 'All' =
    initialStatusParam && (MEETING_STATUSES as readonly string[]).includes(initialStatusParam)
      ? (initialStatusParam as MeetingStatus)
      : 'All';
  const initialViewMode = searchParams.get('view') === 'reports' ? 'reports' : 'directory';

  const [viewMode, setViewMode] = useState<'directory' | 'reports'>(initialViewMode);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MeetingCategory | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<MeetingStatus | 'All'>(validInitialStatus);
  const [meetingToDelete, setMeetingToDelete] = useState<Meeting | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  useEffect(() => {
    const viewParam = searchParams.get('view');
    const statusParam = searchParams.get('status');
    if (viewParam === 'reports') {
      setViewMode('reports');
    } else if (viewParam === 'directory') {
      setViewMode('directory');
    }
    if (statusParam && (MEETING_STATUSES as readonly string[]).includes(statusParam)) {
      setStatusFilter(statusParam as MeetingStatus);
    }
  }, [searchParams]);

  const switchViewMode = (nextMode: 'directory' | 'reports') => {
    setViewMode(nextMode);
    const nextParams = new URLSearchParams(searchParams);
    if (nextMode === 'reports') {
      nextParams.set('view', 'reports');
    } else {
      nextParams.delete('view');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const filtered = useMemo(
    () =>
      filterMeetings(meetings, {
        search,
        category: categoryFilter,
        status: statusFilter,
      }),
    [meetings, search, categoryFilter, statusFilter]
  );

  const reportSummary = useMemo(() => {
    const total = filtered.length;
    const scheduled = filtered.filter((m) => m.status === 'Scheduled').length;
    const completed = filtered.filter((m) => m.status === 'Completed').length;
    const cancelled = filtered.filter((m) => m.status === 'Cancelled').length;
    const byCategory = MEETING_CATEGORIES.map((cat) => ({
      category: cat,
      count: filtered.filter((m) => m.category === cat).length,
    })).filter((c) => c.count > 0);
    const byClientMap = new Map<string, number>();
    for (const m of filtered) {
      byClientMap.set(m.clientCompany, (byClientMap.get(m.clientCompany) ?? 0) + 1);
    }
    const topClients = Array.from(byClientMap.entries())
      .map(([client, count]) => ({ client, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return { total, scheduled, completed, cancelled, byCategory, topClients };
  }, [filtered]);

  const handleExportCsv = () => {
    const csv = exportMeetingsToCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `primemeet-report-${toLocalDateString(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setReportNotice(`Exported ${filtered.length} meeting(s) to CSV report.`);
  };

  const handleExportJson = () => {
    const json = exportMeetingsToJson(filtered);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `primemeet-report-${toLocalDateString(new Date())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setReportNotice(`Exported ${filtered.length} meeting(s) to JSON report.`);
  };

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
    <div className="pm-animate-in space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {viewMode === 'reports' ? 'Meeting Reports & Exports' : 'Meetings Directory'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {viewMode === 'reports'
              ? 'Review session breakdowns by client and category, or export structured CSV/JSON reports.'
              : 'Search, filter, and manage all client discovery calls, demos, and POC reviews.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div
            role="group"
            aria-label="Meetings page view"
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/90"
          >
            <button
              type="button"
              onClick={() => switchViewMode('directory')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'directory'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <ListTodo className="h-3.5 w-3.5" />
              <span>Directory</span>
            </button>
            <button
              type="button"
              onClick={() => switchViewMode('reports')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'reports'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Reports</span>
            </button>
          </div>

          <p className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {filtered.length} {filtered.length === 1 ? 'meeting' : 'meetings'}
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="glass-panel flex flex-col gap-3 rounded-2xl p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search meetings"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, client, or contact..."
              className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white/85 py-2 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white dark:placeholder:text-slate-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search query"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by meeting category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as MeetingCategory | 'All')}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-slate-200"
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
          className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/90"
        >
          {(['All', ...MEETING_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === status
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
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
          className="rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
        >
          {actionError}
        </div>
      )}

      {reportNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          {reportNotice}
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="glass-panel space-y-2 rounded-2xl p-4">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-12 animate-pulse rounded-xl bg-slate-100/80 dark:bg-slate-800/60" />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && <WorkspaceErrorState error={error} onRetry={refreshData} />}

      {/* Reports View */}
      {!loading && !error && viewMode === 'reports' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Filtered Total', value: reportSummary.total },
              { label: 'Scheduled', value: reportSummary.scheduled },
              { label: 'Completed', value: reportSummary.completed },
              { label: 'Cancelled', value: reportSummary.cancelled },
            ].map((item) => (
              <div key={item.label} className="glass-panel rounded-2xl p-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="glass-panel rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Sessions by Category
              </h3>
              {reportSummary.byCategory.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  No matching meetings in current filter.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-200/70 dark:divide-slate-700/60">
                  {reportSummary.byCategory.map((item) => {
                    const style = getCategoryStyle(item.category);
                    return (
                      <li key={item.category} className="flex items-center justify-between py-2.5 text-xs">
                        <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200">
                          <span
                            className="h-2.5 w-2.5 rounded-xs"
                            style={{ backgroundColor: style.dotColor }}
                            aria-hidden="true"
                          />
                          {item.category}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                          {item.count}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="glass-panel rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Top Clients
              </h3>
              {reportSummary.topClients.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  No client sessions recorded yet.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-200/70 dark:divide-slate-700/60">
                  {reportSummary.topClients.map((item) => (
                    <li key={item.client} className="flex items-center justify-between py-2.5 text-xs">
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                        {item.client}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                        {item.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Export Filtered Meeting Report
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Download {filtered.length} matching meeting record(s) for spreadsheet review or archive.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filtered.length === 0}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Download CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                disabled={filtered.length === 0}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white/85 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                <span>Download JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && viewMode === 'directory' && filtered.length === 0 && (
        <div className="glass-panel rounded-2xl px-6 py-14 text-center">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {meetings.length === 0 ? 'No meetings scheduled yet' : 'No matching meetings'}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {meetings.length === 0
              ? 'Create your first presales meeting to track clients, agendas, and reminders.'
              : 'Adjust your search query, category, or status filter.'}
          </p>
          {meetings.length === 0 ? (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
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
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white/85 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Desktop Table */}
      {!loading && !error && viewMode === 'directory' && filtered.length > 0 && (
        <>
          <div className="glass-panel hidden overflow-hidden rounded-2xl md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                    <th className="px-5 py-3">Meeting &amp; Client</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reminder</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                  {filtered.map((meeting) => {
                    const catStyle = getCategoryStyle(meeting.category);
                    const isBusy = busyId === meeting.id;
                    const safeOnlineUrl = sanitizeHttpUrl(meeting.onlineUrl);
                    return (
                      <tr
                        key={meeting.id}
                        className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => setSelectedMeeting(meeting)}
                            className="text-left font-medium text-slate-900 hover:text-indigo-700 dark:text-white dark:hover:text-indigo-400"
                          >
                            {meeting.title}
                          </button>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>{meeting.clientCompany}</span>
                            {meeting.contactPerson && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{meeting.contactPerson}</span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap dark:text-slate-300">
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
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {formatDateDisplay(meeting.date)}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            {formatTimeDisplay(meeting.startTime)} – {formatTimeDisplay(meeting.endTime)}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              meeting.status === 'Completed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : meeting.status === 'Cancelled'
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : 'text-indigo-700 dark:text-indigo-400'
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

                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                          {meeting.pushReminderIntervals && meeting.pushReminderIntervals.length > 0
                            ? `${meeting.pushReminderIntervals.length} push alert${meeting.pushReminderIntervals.length > 1 ? 's' : ''}`
                            : formatReminderLabel(meeting.reminderMinutes)}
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
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-400"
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
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-amber-950/50 dark:hover:text-amber-400"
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
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(meeting)}
                              aria-label={`Edit ${meeting.title}`}
                              title="Edit meeting"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setMeetingToDelete(meeting)}
                              aria-label={`Delete ${meeting.title}`}
                              title="Delete meeting"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400"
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
              const catStyle = getCategoryStyle(meeting.category);
              const safeOnlineUrl = sanitizeHttpUrl(meeting.onlineUrl);
              return (
                <div key={meeting.id} className="glass-panel rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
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
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : meeting.status === 'Cancelled'
                            ? 'text-slate-500 dark:text-slate-400'
                            : 'text-indigo-700 dark:text-indigo-400'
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
                    className="mt-2 block text-left font-display text-sm font-semibold text-slate-900 hover:text-indigo-700 dark:text-white dark:hover:text-indigo-400"
                  >
                    {meeting.title}
                  </button>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {meeting.clientCompany}
                    {meeting.contactPerson ? ` · ${meeting.contactPerson}` : ''}
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>
                      {formatDateDisplay(meeting.date)} · {formatTimeDisplay(meeting.startTime)} –{' '}
                      {formatTimeDisplay(meeting.endTime)}
                    </span>
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-slate-700/60">
                    {safeOnlineUrl && meeting.status === 'Scheduled' && (
                      <a
                        href={safeOnlineUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Join</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(meeting)}
                      className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal({ prefill: buildDuplicateDefaults(meeting) })}
                      className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Duplicate
                    </button>
                    {meeting.status !== 'Completed' && (
                      <button
                        type="button"
                        onClick={() => openCompleteModal(meeting)}
                        className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Complete
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMeetingToDelete(meeting)}
                      className="min-h-[44px] rounded-xl border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-950/50"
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
