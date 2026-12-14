import { useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type DateClickArg } from '@fullcalendar/interaction';
import type {
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventDropArg,
} from '@fullcalendar/core';
import type { EventResizeDoneArg } from '@fullcalendar/interaction';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { WorkspaceErrorState } from '../components/common/WorkspaceErrorState';
import { useWorkspace } from '../context/WorkspaceContext';
import { MEETING_CATEGORIES, type Meeting, type MeetingCategory } from '../types/meeting';
import {
  getCategoryStyle,
  rescheduleMeetingFromDates,
  toFullCalendarEvent,
  toLocalDateString,
  toTimeString,
} from '../utils/meetingUtils';

type CalendarViewType = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay';

export function CalendarPage() {
  const {
    meetings,
    profile,
    loading,
    error,
    refreshData,
    openCreateModal,
    setSelectedMeeting,
    updateMeeting,
  } = useWorkspace();
  const calendarRef = useRef<FullCalendar | null>(null);

  const [currentView, setCurrentView] = useState<CalendarViewType>('dayGridMonth');
  const [calendarTitle, setCalendarTitle] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<MeetingCategory | 'All'>('All');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  const events = useMemo(() => {
    return meetings
      .filter((m) => categoryFilter === 'All' || m.category === categoryFilter)
      .map(toFullCalendarEvent);
  }, [meetings, categoryFilter]);

  const changeView = (view: CalendarViewType) => {
    setCurrentView(view);
    calendarRef.current?.getApi().changeView(view);
  };

  const goToday = () => {
    calendarRef.current?.getApi().today();
  };

  const goPrev = () => {
    calendarRef.current?.getApi().prev();
  };

  const goNext = () => {
    calendarRef.current?.getApi().next();
  };

  const handleDatesSet = (arg: DatesSetArg) => {
    setCalendarTitle(arg.view.title);
    setCurrentView(arg.view.type as CalendarViewType);
  };

  const handleDateClick = (arg: DateClickArg) => {
    const clickedDate = toLocalDateString(arg.date);
    if (arg.allDay) {
      openCreateModal({ defaultDate: clickedDate });
    } else {
      const duration = profile?.defaultDurationMinutes ?? 45;
      const startTime = toTimeString(arg.date);
      const endDate = new Date(arg.date.getTime() + duration * 60_000);
      const endTime = toTimeString(endDate);
      openCreateModal({
        defaultDate: clickedDate,
        defaultStartTime: startTime,
        defaultEndTime: endTime > startTime ? endTime : '23:59',
      });
    }
  };

  const handleEventClick = (arg: EventClickArg) => {
    const meeting = arg.event.extendedProps.meeting as Meeting | undefined;
    if (meeting) {
      setSelectedMeeting(meeting);
    }
  };

  const handleEventDrop = async (arg: EventDropArg) => {
    const meeting = arg.event.extendedProps.meeting as Meeting | undefined;
    if (!meeting || !arg.event.start) {
      arg.revert();
      return;
    }

    setCalendarError(null);
    const updatedTimes = rescheduleMeetingFromDates(
      meeting,
      arg.event.start,
      arg.event.end
    );

    try {
      await updateMeeting(meeting.id, updatedTimes);
      setStatusNotice(`Rescheduled "${meeting.title}" to ${updatedTimes.date} at ${updatedTimes.startTime}.`);
      window.setTimeout(() => setStatusNotice(null), 4000);
    } catch (err) {
      arg.revert();
      setCalendarError(
        err instanceof Error ? err.message : 'Unable to reschedule meeting.'
      );
    }
  };

  const handleEventResize = async (arg: EventResizeDoneArg) => {
    const meeting = arg.event.extendedProps.meeting as Meeting | undefined;
    if (!meeting || !arg.event.start) {
      arg.revert();
      return;
    }

    setCalendarError(null);
    const updatedTimes = rescheduleMeetingFromDates(
      meeting,
      arg.event.start,
      arg.event.end
    );

    try {
      await updateMeeting(meeting.id, updatedTimes);
      setStatusNotice(
        `Updated "${meeting.title}" time to ${updatedTimes.startTime} – ${updatedTimes.endTime}.`
      );
      window.setTimeout(() => setStatusNotice(null), 4000);
    } catch (err) {
      arg.revert();
      setCalendarError(
        err instanceof Error ? err.message : 'Unable to update meeting duration.'
      );
    }
  };

  const renderEventContent = (eventInfo: EventContentArg) => {
    const dotColor = (eventInfo.event.extendedProps.dotColor as string | undefined) || '#4F46E5';
    return (
      <div className="flex items-center gap-1.5 overflow-hidden px-0.5 py-0.5">
        <span
          className="h-2 w-2 shrink-0 rounded-xs"
          style={{ backgroundColor: dotColor }}
          aria-hidden="true"
        />
        {eventInfo.timeText && (
          <span className="shrink-0 font-mono text-[11px] opacity-80 tabular-nums">
            {eventInfo.timeText}
          </span>
        )}
        <span className="truncate font-medium">{eventInfo.event.title}</span>
      </div>
    );
  };

  if (!loading && error) {
    return <WorkspaceErrorState error={error} onRetry={refreshData} />;
  }

  return (
    <div className="pm-animate-in space-y-5">
      {/* Calendar Header & Controls */}
      <div className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
          <div className="inline-flex items-center rounded-xl border border-slate-200/80 bg-white/80 dark:border-slate-700/80 dark:bg-slate-900/70">
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous period"
              className="rounded-l-xl px-2.5 py-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="border-x border-slate-200/80 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Today
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next period"
              className="rounded-r-xl px-2.5 py-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            {calendarTitle || 'Schedule'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
          {/* View Switcher */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/90"
          >
            {(
              [
                { id: 'dayGridMonth', label: 'Month' },
                { id: 'timeGridWeek', label: 'Week' },
                { id: 'timeGridDay', label: 'Day' },
              ] as const
            ).map((view) => (
              <button
                key={view.id}
                type="button"
                onClick={() => changeView(view.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  currentView === view.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {view.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add to date</span>
          </button>
        </div>
      </div>

      {/* Category Filter & Legend */}
      <div className="flex flex-col gap-2.5 px-1 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter calendar by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('All')}
            className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
              categoryFilter === 'All'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-indigo-500 dark:bg-indigo-600'
                : 'border-slate-200/80 bg-white/75 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            All types
          </button>
          {MEETING_CATEGORIES.map((category) => {
            const style = getCategoryStyle(category);
            const active = categoryFilter === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setCategoryFilter(active ? 'All' : category)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-indigo-500 dark:bg-indigo-600'
                    : 'border-slate-200/80 bg-white/75 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-xs"
                  style={{ backgroundColor: style.dotColor }}
                  aria-hidden="true"
                />
                <span>{category}</span>
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Click any date to schedule · Drag events to reschedule
        </p>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          {statusNotice}
        </div>
      )}

      {calendarError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50/90 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
        >
          {calendarError}
        </div>
      )}

      {/* FullCalendar Surface */}
      <div className="pm-calendar-wrapper glass-panel overflow-hidden rounded-2xl p-2.5 sm:p-4">
        {loading ? (
          <div className="h-[580px] animate-pulse rounded-xl bg-slate-100/80 dark:bg-slate-800/60" />
        ) : (
          <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            firstDay={profile?.weekStartsOn ?? 1}
            headerToolbar={false}
            events={events}
            editable
            selectable
            dayMaxEvents={3}
            nowIndicator
            slotMinTime="07:00:00"
            slotMaxTime="21:00:00"
            height="auto"
            contentHeight={620}
            datesSet={handleDatesSet}
            dateClick={handleDateClick}
            eventClick={handleEventClick}
            eventDrop={handleEventDrop}
            eventResize={handleEventResize}
            eventContent={renderEventContent}
          />
        )}
      </div>
    </div>
  );
}
