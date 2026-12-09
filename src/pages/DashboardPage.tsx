import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListTodo,
  Plus,
} from 'lucide-react';
import { WorkspaceErrorState } from '../components/common/WorkspaceErrorState';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  CATEGORY_STYLES,
  computeDashboardMetrics,
  computeWeeklyBreakdown,
  formatDateDisplay,
  formatDuration,
  formatReminderLabel,
  formatTimeDisplay,
  sanitizeHttpUrl,
} from '../utils/meetingUtils';

export function DashboardPage() {
  const { user } = useAuth();
  const {
    meetings,
    profile,
    loading,
    error,
    refreshData,
    openCreateModal,
    openCompleteModal,
    setSelectedMeeting,
  } = useWorkspace();

  const metrics = useMemo(() => computeDashboardMetrics(meetings), [meetings]);
  const weekly = useMemo(() => computeWeeklyBreakdown(meetings), [meetings]);

  const firstName = (profile?.fullName || user?.fullName || 'Elena').split(' ')[0];
  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
        <div className="h-14 w-64 animate-pulse rounded-lg bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-7" />
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (error) {
    return <WorkspaceErrorState error={error} onRetry={refreshData} />;
  }

  const statItems = [
    {
      label: "Today's meetings",
      value: metrics.todayCount,
      sublabel: 'Active today',
      icon: Calendar,
    },
    {
      label: 'Upcoming',
      value: metrics.upcomingCount,
      sublabel: 'Scheduled ahead',
      icon: Clock,
    },
    {
      label: 'This week',
      value: metrics.thisWeekCount,
      sublabel: 'Mon–Sun active',
      icon: CalendarDays,
    },
    {
      label: 'Completed',
      value: metrics.completedCount,
      sublabel: 'Logged finished',
      icon: CheckCircle2,
    },
  ];

  const completionPercent =
    weekly.totalActive > 0 ? Math.round((weekly.completedCount / weekly.totalActive) * 100) : 0;

  return (
    <div className="space-y-7">
      {/* Welcome Header & Quick Actions */}
      <section className="flex flex-col gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">{todayLabel}</p>
          <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-[26px]">
            Welcome back, {firstName}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Review today&apos;s client sessions, track upcoming demos, and prepare your next POC review.
          </p>
        </div>

        <div
          aria-label="Quick actions"
          className="flex flex-wrap shrink-0 items-center gap-2"
        >
          <Link
            to="/calendar"
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <Calendar className="h-3.5 w-3.5 text-slate-500" />
            <span>Open Calendar</span>
          </Link>
          <Link
            to="/meetings"
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <ListTodo className="h-3.5 w-3.5 text-slate-500" />
            <span>Directory</span>
          </Link>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-slate-700" />
            <span>Schedule Meeting</span>
          </button>
        </div>
      </section>

      {/* 4-Column Metric Strip */}
      <section
        aria-label="Meeting summary metrics"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        {statItems.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white px-4 py-4 sm:px-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-medium text-slate-500">{stat.label}</p>
                <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </div>
              <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-[28px]">
                {stat.value}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">{stat.sublabel}</p>
            </div>
          );
        })}
      </section>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Today's Meetings */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Today&apos;s Schedule
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {metrics.todayMeetings.length === 0
                  ? 'No active meetings scheduled for today'
                  : `${metrics.todayMeetings.length} session${
                      metrics.todayMeetings.length === 1 ? '' : 's'
                    } on your calendar today`}
              </p>
            </div>
            <Link
              to="/meetings"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              <span>All meetings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {metrics.todayMeetings.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                <Calendar className="h-4 w-4" />
              </div>
              <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                Your schedule is clear today
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                Schedule a discovery call, product demonstration, or follow-up session to get started.
              </p>
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Schedule Meeting</span>
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.todayMeetings.map((meeting) => {
                const catStyle = CATEGORY_STYLES[meeting.category];
                const isDone = meeting.status === 'Completed';
                const safeOnlineUrl = sanitizeHttpUrl(meeting.onlineUrl);
                return (
                  <li
                    key={meeting.id}
                    className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50/75 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-medium text-slate-800 tabular-nums">
                          {formatTimeDisplay(meeting.startTime)} – {formatTimeDisplay(meeting.endTime)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: catStyle.dotColor }}
                            aria-hidden="true"
                          />
                          {meeting.category}
                        </span>
                        {isDone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Completed
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedMeeting(meeting)}
                        className="mt-1.5 block max-w-full truncate text-left font-display text-sm font-semibold text-slate-900 transition-colors hover:text-indigo-700"
                      >
                        {meeting.title}
                      </button>

                      <p className="mt-0.5 truncate text-xs text-slate-600">
                        {meeting.clientCompany}
                        {meeting.contactPerson ? ` · ${meeting.contactPerson}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {safeOnlineUrl && !isDone && (
                        <a
                          href={safeOnlineUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Join</span>
                        </a>
                      )}
                      {!isDone && (
                        <button
                          type="button"
                          onClick={() => openCompleteModal(meeting)}
                          aria-label={`Mark ${meeting.title} as completed`}
                          className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Complete</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedMeeting(meeting)}
                        className="min-h-[34px] whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                      >
                        Details
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right Column: Upcoming Timeline + Weekly Summary */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Upcoming Timeline
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Next scheduled client &amp; internal engagements
                </p>
              </div>
              <Link
                to="/calendar"
                aria-label="Open full calendar"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
              >
                <span>Calendar</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {metrics.upcomingMeetings.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="font-display text-sm font-medium text-slate-900">
                  No upcoming meetings queued
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Use the calendar or Schedule Meeting button to plan ahead.
                </p>
              </div>
            ) : (
              <div className="px-5 py-4 sm:px-6">
                <ol className="relative space-y-3 border-l border-slate-200 pl-5">
                  {metrics.upcomingMeetings.slice(0, 5).map((meeting) => {
                    const catStyle = CATEGORY_STYLES[meeting.category];
                    return (
                      <li key={meeting.id} className="relative">
                        <span
                          className="absolute -left-[25px] top-2.5 h-2.5 w-2.5 rounded-full border-2 border-white"
                          style={{ backgroundColor: catStyle.dotColor }}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          onClick={() => setSelectedMeeting(meeting)}
                          className="group -mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span className="font-medium text-slate-700">
                              {formatDateDisplay(meeting.date)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatTimeDisplay(meeting.startTime)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDuration(meeting.startTime, meeting.endTime)}
                            </span>
                          </div>
                          <p className="mt-1 truncate font-display text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                            {meeting.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span>{meeting.clientCompany}</span>
                            <span aria-hidden="true">·</span>
                            <span>{meeting.category}</span>
                            {meeting.reminderMinutes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Bell className="h-3 w-3" aria-hidden="true" />
                                  {formatReminderLabel(meeting.reminderMinutes)}
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </section>

          {/* Weekly Summary */}
          <section
            aria-label="Weekly meeting summary"
            className="rounded-xl border border-slate-200 bg-white px-5 py-4 sm:px-6"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Weekly Summary
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDateDisplay(weekly.weekStart)} – {formatDateDisplay(weekly.weekEnd)}
                </p>
              </div>
              <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                {weekly.totalActive} {weekly.totalActive === 1 ? 'session' : 'sessions'}
              </span>
            </div>

            {weekly.totalActive === 0 ? (
              <p className="py-5 text-xs text-slate-500">
                No active meetings logged for this week yet.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                        {weekly.completedCount}
                      </strong>{' '}
                      completed ·{' '}
                      <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                        {weekly.scheduledCount}
                      </strong>{' '}
                      remaining
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {completionPercent}% done
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-valuenow={completionPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Weekly meeting completion progress"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-[width] duration-300"
                      style={{ width: `${completionPercent}%` }}
                    />
                  </div>
                </div>

                <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                  {weekly.topCategories.slice(0, 4).map((item) => {
                    const style = CATEGORY_STYLES[item.category];
                    return (
                      <li
                        key={item.category}
                        className="flex items-center justify-between py-2 text-xs"
                      >
                        <span className="inline-flex items-center gap-2 text-slate-700">
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: style.dotColor }}
                            aria-hidden="true"
                          />
                          {item.category}
                        </span>
                        <span className="font-mono font-medium text-slate-900 tabular-nums">
                          {item.count}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
