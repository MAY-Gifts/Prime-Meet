import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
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

function buildInitialForm(
  defaultReminder: ReminderMinutes,
  defaultDuration: number,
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
    status: 'Scheduled',
    ...options.prefill,
    startTime,
    endTime,
  };
}

export function MeetingModal() {
  const {
    modalOpen,
    modalOptions,
    closeModal,
    createMeeting,
    updateMeeting,
    profile,
  } = useWorkspace();

  const editingMeeting = modalOptions.meeting ?? null;
  const defaultReminder = profile?.defaultReminderMinutes ?? 15;
  const defaultDuration = profile?.defaultDurationMinutes ?? 45;

  const [form, setForm] = useState<MeetingFormInput>(() =>
    buildInitialForm(defaultReminder, defaultDuration, {})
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
        status: editingMeeting.status,
      });
    } else {
      setForm(
        buildInitialForm(defaultReminder, defaultDuration, {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meeting-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="meeting-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              {editingMeeting ? 'Edit Meeting' : 'Schedule Presales Meeting'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {editingMeeting
                ? 'Update meeting details, schedule, or agenda.'
                : 'Log a client discovery call, product demonstration, or POC session.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close meeting modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex-1 overflow-y-auto px-6 py-5">
          {submitError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {submitError}
            </div>
          )}

          <div className="space-y-6">
            {/* Section 1: Session Details */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700">
                  Session details
                </p>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="meeting-title" className="block text-xs font-medium text-slate-700">
                  Meeting title <span className="text-red-500">*</span>
                </label>
                <input
                  id="meeting-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  placeholder="e.g. Enterprise Security & SSO Architecture Review"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                {errors.title && <p className="mt-1 text-xs text-red-600">{errors.title}</p>}
              </div>

              <div>
                <label htmlFor="meeting-client" className="block text-xs font-medium text-slate-700">
                  Client / company <span className="text-red-500">*</span>
                </label>
                <input
                  id="meeting-client"
                  type="text"
                  value={form.clientCompany}
                  onChange={(e) => updateField('clientCompany', e.target.value)}
                  placeholder="e.g. Meridian Financial"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                {errors.clientCompany && (
                  <p className="mt-1 text-xs text-red-600">{errors.clientCompany}</p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-category" className="block text-xs font-medium text-slate-700">
                  Meeting type
                </label>
                <select
                  id="meeting-category"
                  value={form.category}
                  onChange={(e) => updateField('category', e.target.value as MeetingCategory)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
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
            <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
              <div className="flex items-center justify-between sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700">
                  Schedule &amp; logistics
                </p>
                {form.startTime && form.endTime && form.endTime > form.startTime && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    Duration: {formatDuration(form.startTime, form.endTime)}
                  </span>
                )}
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="meeting-date" className="block text-xs font-medium text-slate-700">
                    Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-date"
                    type="date"
                    value={form.date}
                    onChange={(e) => updateField('date', e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  {errors.date && <p className="mt-1 text-xs text-red-600">{errors.date}</p>}
                </div>

                <div>
                  <label htmlFor="meeting-start" className="block text-xs font-medium text-slate-700">
                    Start time <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-start"
                    type="time"
                    value={form.startTime}
                    onChange={(e) => updateField('startTime', e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  {errors.startTime && (
                    <p className="mt-1 text-xs text-red-600">{errors.startTime}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="meeting-end" className="block text-xs font-medium text-slate-700">
                    End time <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="meeting-end"
                    type="time"
                    value={form.endTime}
                    onChange={(e) => updateField('endTime', e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  {errors.endTime && <p className="mt-1 text-xs text-red-600">{errors.endTime}</p>}
                </div>
              </div>

              <div>
                <label htmlFor="meeting-url" className="block text-xs font-medium text-slate-700">
                  Online meeting URL
                </label>
                <input
                  id="meeting-url"
                  type="url"
                  value={form.onlineUrl}
                  onChange={(e) => updateField('onlineUrl', e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                {errors.onlineUrl && (
                  <p className="mt-1 text-xs text-red-600">{errors.onlineUrl}</p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-location" className="block text-xs font-medium text-slate-700">
                  Physical location
                </label>
                <input
                  id="meeting-location"
                  type="text"
                  value={form.physicalLocation}
                  onChange={(e) => updateField('physicalLocation', e.target.value)}
                  placeholder="Optional office or conference room"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            {/* Section 3: Contact, Status & Reminder */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="font-display text-xs font-semibold text-slate-700">
                  Contact &amp; reminders
                </p>
              </div>

              <div>
                <label htmlFor="meeting-contact" className="block text-xs font-medium text-slate-700">
                  Contact person
                </label>
                <input
                  id="meeting-contact"
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => updateField('contactPerson', e.target.value)}
                  placeholder="e.g. Marcus Sterling"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="meeting-email" className="block text-xs font-medium text-slate-700">
                  Contact email
                </label>
                <input
                  id="meeting-email"
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => updateField('contactEmail', e.target.value)}
                  placeholder="m.sterling@meridianfg.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
                {errors.contactEmail && (
                  <p className="mt-1 text-xs text-red-600">{errors.contactEmail}</p>
                )}
              </div>

              <div>
                <label htmlFor="meeting-reminder" className="block text-xs font-medium text-slate-700">
                  Reminder preference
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
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {REMINDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="none">No reminder</option>
                </select>
              </div>

              <div>
                <label htmlFor="meeting-status" className="block text-xs font-medium text-slate-700">
                  Meeting status
                </label>
                <select
                  id="meeting-status"
                  value={form.status}
                  onChange={(e) => updateField('status', e.target.value as MeetingStatus)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {MEETING_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Section 4: Preparation & Notes */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5">
              <p className="font-display text-xs font-semibold text-slate-700">
                Preparation &amp; notes
              </p>

              <div>
                <label htmlFor="meeting-agenda" className="block text-xs font-medium text-slate-700">
                  Agenda
                </label>
                <textarea
                  id="meeting-agenda"
                  rows={3}
                  value={form.agenda}
                  onChange={(e) => updateField('agenda', e.target.value)}
                  placeholder="Key discussion topics, demo sequence, or stakeholder objectives"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="meeting-notes" className="block text-xs font-medium text-slate-700">
                  Prep &amp; follow-up notes
                </label>
                <textarea
                  id="meeting-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => updateField('notes', e.target.value)}
                  placeholder="Technical blockers, environment details, or post-call outcomes"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={closeModal}
              disabled={saving}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingMeeting ? 'Save changes' : 'Create meeting'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
