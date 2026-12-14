import React, { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  MEETING_CATEGORIES,
  MEETING_STATUSES,
  REMINDER_OPTIONS,
  type MeetingCategory,
  type MeetingFormInput,
  type MeetingStatus,
  type ReminderMinutes,
} from '../../types/meeting';
import {
  computeEndTimeFromDuration,
  formatDuration,
  toLocalDateString,
  validateMeetingInput,
  type MeetingFormErrors,
} from '../../utils/meetingUtils';
import {
  DEFAULT_PUSH_INTERVALS,
  PUSH_INTERVAL_OPTIONS,
  normalizePushIntervals,
  type PushReminderInterval,
} from '../../utils/pushScheduling';

function buildInitialForm(
  defaultReminder: ReminderMinutes,
  defaultDuration: number,
  defaultPushIntervals: PushReminderInterval[],
  options: {
    date?: string;
    startTime?: string;
    endTime?: string;
    prefill?: Partial<MeetingFormInput>;
  }
): MeetingFormInput {
  const startTime = options.prefill?.startTime || options.startTime || '10:00';
  const endTime =
    options.prefill?.endTime ||
    options.endTime ||
    computeEndTimeFromDuration(startTime, defaultDuration);

  return {
    title: '',
    clientCompany: '',
    contactPerson: '',
    contactEmail: '',
    category: 'Discovery',
    date: options.date || toLocalDateString(new Date()),
    physicalLocation: '',
    onlineUrl: '',
    agenda: '',
    notes: '',
    reminderMinutes: defaultReminder,
    pushReminderIntervals: normalizePushIntervals(
      options.prefill?.pushReminderIntervals ?? defaultPushIntervals
    ),
    status: 'Scheduled',
    ...options.prefill,
    startTime,
    endTime,
  };
}

const INPUT_CLASS =
  'mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400';

const LABEL_CLASS = 'block text-xs font-medium text-slate-700 dark:text-slate-300';

export function MeetingModal() {
  const {
    modalOpen,
    modalOptions,
    closeModal,
    createMeeting,
    updateMeeting,
    profile,
    notificationPreferences,
  } = useWorkspace();

  const editingMeeting = modalOptions.meeting ?? null;
  const defaultReminder = profile?.defaultReminderMinutes ?? 15;
  const defaultDuration = profile?.defaultDurationMinutes ?? 45;
  const defaultPushIntervals = normalizePushIntervals(
    notificationPreferences?.reminderIntervals ?? DEFAULT_PUSH_INTERVALS
  );

  const [form, setForm] = useState<MeetingFormInput>(() =>
    buildInitialForm(defaultReminder, defaultDuration, defaultPushIntervals, {})
  );
  const [errors, setErrors] = useState<MeetingFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    setErrors({});
    setSubmitError(null);

    if (editingMeeting) {
      setForm({
        title: editingMeeting.title,
        clientCompany: editingMeeting.clientCompany,
        contactPerson: editingMeeting.contactPerson,
        contactEmail: editingMeeting.contactEmail,
        category: editingMeeting.category,
        date: editingMeeting.date,
        startTime: editingMeeting.startTime,
        endTime: editingMeeting.endTime,
        physicalLocation: editingMeeting.physicalLocation,
        onlineUrl: editingMeeting.onlineUrl,
        agenda: editingMeeting.agenda,
        notes: editingMeeting.notes,
        reminderMinutes: editingMeeting.reminderMinutes,
        pushReminderIntervals:
          editingMeeting.pushReminderIntervals !== undefined
            ? normalizePushIntervals(editingMeeting.pushReminderIntervals)
            : defaultPushIntervals,
        status: editingMeeting.status,
      });
    } else {
      setForm(
        buildInitialForm(defaultReminder, defaultDuration, defaultPushIntervals, {
          date: modalOptions.defaultDate,
          startTime: modalOptions.defaultStartTime,
          endTime: modalOptions.defaultEndTime,
          prefill: modalOptions.prefill,
        })
      );
    }
  }, [
    modalOpen,
    editingMeeting,
    defaultReminder,
    defaultDuration,
    notificationPreferences?.reminderIntervals,
    modalOptions.defaultDate,
    modalOptions.defaultStartTime,
    modalOptions.defaultEndTime,
    modalOptions.prefill,
  ]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving, closeModal]);

  if (!modalOpen) return null;

  const updateField = <K extends keyof MeetingFormInput>(
    key: K,
    value: MeetingFormInput[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const togglePushInterval = (value: PushReminderInterval) => {
    const current = form.pushReminderIntervals ?? [];
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    updateField('pushReminderIntervals', normalizePushIntervals(next));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validationErrors = validateMeetingInput(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    try {
      if (editingMeeting) {
        await updateMeeting(editingMeeting.id, form);
      } else {
        await createMeeting(form);
      }
      closeModal();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save meeting.');
    } finally {
      setSaving(false);
    }
  };

  const selectedPushIntervals = form.pushReminderIntervals ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meeting-modal-title"
    >
      <div className="glass-modal pm-animate-in flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div>
            <h2
              id="meeting-modal-title"
              className="font-display text-base font-semibold text-slate-900 dark:text-white"
            >
              {editingMeeting ? 'Edit Meeting' : 'Schedule Presales Meeting'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {editingMeeting
                ? 'Update meeting details, schedule, push intervals, or agenda.'
                : 'Log a client discovery call, product demonstration, or POC session.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close meeting modal"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {submitError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {submitError}
            </div>
          )}

          <div className="space-y-6">
            {/* Section 1: Session Details */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Session details
                </p>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="meeting-title" className={LABEL_CLASS}>
                  Meeting title <span className="text-red-500">*</span>
                </label>
                <input
                  id="meeting-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  placeholder="e.g. Enterprise Security & SSO Architecture Review"
                  className={INPUT_CLASS}
                />
                {errors.title && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.title}</p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-client" className={LABEL_CLASS}>
                  Client / company <span className="text-red-500">*</span>
                </label>
                <input
                  id="meeting-client"
                  type="text"
                  value={form.clientCompany}
                  onChange={(e) => updateField('clientCompany', e.target.value)}
                  placeholder="e.g. Meridian Financial"
                  className={INPUT_CLASS}
                />
                {errors.clientCompany && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {errors.clientCompany}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-category" className={LABEL_CLASS}>
                  Meeting type
                </label>
                <select
                  id="meeting-category"
                  value={form.category}
                  onChange={(e) => updateField('category', e.target.value as MeetingCategory)}
                  className={INPUT_CLASS}
                >
                  {MEETING_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Section 2: Schedule & Logistics */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-5 dark:border-slate-800 sm:grid-cols-2">
              <div className="flex items-center justify-between sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Schedule &amp; logistics
                </p>
                {form.startTime && form.endTime && form.endTime > form.startTime && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    Duration: {formatDuration(form.startTime, form.endTime)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3">
                <div>
                  <label htmlFor="meeting-date" className={LABEL_CLASS}>
                    Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-date"
                    type="date"
                    value={form.date}
                    onChange={(e) => updateField('date', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {errors.date && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.date}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="meeting-start" className={LABEL_CLASS}>
                    Start time <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-start"
                    type="time"
                    value={form.startTime}
                    onChange={(e) => updateField('startTime', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {errors.startTime && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {errors.startTime}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="meeting-end" className={LABEL_CLASS}>
                    End time <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-end"
                    type="time"
                    value={form.endTime}
                    onChange={(e) => updateField('endTime', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {errors.endTime && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.endTime}</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="meeting-url" className={LABEL_CLASS}>
                  Online meeting URL
                </label>
                <input
                  id="meeting-url"
                  type="url"
                  value={form.onlineUrl}
                  onChange={(e) => updateField('onlineUrl', e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className={INPUT_CLASS}
                />
                {errors.onlineUrl && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.onlineUrl}</p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-location" className={LABEL_CLASS}>
                  Physical location
                </label>
                <input
                  id="meeting-location"
                  type="text"
                  value={form.physicalLocation}
                  onChange={(e) => updateField('physicalLocation', e.target.value)}
                  placeholder="Optional office or conference room"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {/* Section 3: Contact, Status & Reminder */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-5 dark:border-slate-800 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Contact &amp; reminders
                </p>
              </div>

              <div>
                <label htmlFor="meeting-contact" className={LABEL_CLASS}>
                  Contact person
                </label>
                <input
                  id="meeting-contact"
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => updateField('contactPerson', e.target.value)}
                  placeholder="e.g. Marcus Sterling"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="meeting-email" className={LABEL_CLASS}>
                  Contact email
                </label>
                <input
                  id="meeting-email"
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => updateField('contactEmail', e.target.value)}
                  placeholder="m.sterling@meridianfg.com"
                  className={INPUT_CLASS}
                />
                {errors.contactEmail && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {errors.contactEmail}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-reminder" className={LABEL_CLASS}>
                  Email reminder lead time
                </label>
                <select
                  id="meeting-reminder"
                  value={form.reminderMinutes === null ? 'none' : String(form.reminderMinutes)}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateField(
                      'reminderMinutes',
                      val === 'none' ? null : (Number(val) as ReminderMinutes)
                    );
                  }}
                  className={INPUT_CLASS}
                >
                  {REMINDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="none">No email reminder</option>
                </select>
              </div>

              <div>
                <label htmlFor="meeting-status" className={LABEL_CLASS}>
                  Meeting status
                </label>
                <select
                  id="meeting-status"
                  value={form.status}
                  onChange={(e) => updateField('status', e.target.value as MeetingStatus)}
                  className={INPUT_CLASS}
                >
                  {MEETING_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>

              {/* Multi-interval native push schedule */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BellRing className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Device Push Notification Intervals
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateField('pushReminderIntervals', defaultPushIntervals)}
                    className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Use workspace defaults
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Select one or more intervals for native push reminders across your subscribed devices.
                </p>

                <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Push notification intervals">
                  {PUSH_INTERVAL_OPTIONS.map((opt) => {
                    const active = selectedPushIntervals.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => togglePushInterval(opt.value)}
                        className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>

                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedPushIntervals.length === 0
                    ? 'No push alerts scheduled for this meeting.'
                    : `${selectedPushIntervals.length} push alert${selectedPushIntervals.length === 1 ? '' : 's'} active for this meeting.`}
                </p>
              </div>
            </div>

            {/* Section 4: Preparation & Notes */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-5 dark:border-slate-800">
              <p className="font-display text-xs font-semibold text-slate-700 dark:text-slate-200">
                Preparation &amp; notes
              </p>

              <div>
                <label htmlFor="meeting-agenda" className={LABEL_CLASS}>
                  Agenda
                </label>
                <textarea
                  id="meeting-agenda"
                  rows={3}
                  value={form.agenda}
                  onChange={(e) => updateField('agenda', e.target.value)}
                  placeholder="Key discussion topics, demo sequence, or stakeholder objectives"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="meeting-notes" className={LABEL_CLASS}>
                  Prep &amp; follow-up notes
                </label>
                <textarea
                  id="meeting-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => updateField('notes', e.target.value)}
                  placeholder="Technical blockers, environment details, or post-call outcomes"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={closeModal}
              disabled={saving}
              className="min-h-[44px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {saving ? 'Saving...' : editingMeeting ? 'Save changes' : 'Create meeting'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
