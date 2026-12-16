import type { EventInput } from '@fullcalendar/core';
import type {
  DashboardMetrics,
  Meeting,
  MeetingCategory,
  MeetingFilters,
  MeetingFormInput,
  ReminderMinutes,
} from '../types/meeting';

export interface CategoryStyle {
  color: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
  dotColor: string;
}

export const CATEGORY_STYLES: Record<MeetingCategory, CategoryStyle> = {
  Discovery: {
    color: '#2563EB',
    bgColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    textColor: '#1E40AF',
    dotColor: '#2563EB',
  },
  'Product Demonstration': {
    color: '#4F46E5',
    bgColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    textColor: '#3730A3',
    dotColor: '#4F46E5',
  },
  'POC Review': {
    color: '#0D9488',
    bgColor: '#F0FDFA',
    borderColor: '#99F6E4',
    textColor: '#115E59',
    dotColor: '#0D9488',
  },
  'Technical Discussion': {
    color: '#0284C7',
    bgColor: '#F0F9FF',
    borderColor: '#BAE6FD',
    textColor: '#075985',
    dotColor: '#0284C7',
  },
  'Proposal Presentation': {
    color: '#D97706',
    bgColor: '#FFFBEB',
    borderColor: '#FDE68A',
    textColor: '#92400E',
    dotColor: '#D97706',
  },
  'Follow-up': {
    color: '#059669',
    bgColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    textColor: '#065F46',
    dotColor: '#059669',
  },
  'Internal Meeting': {
    color: '#475569',
    bgColor: '#F8FAFC',
    borderColor: '#CBD5E1',
    textColor: '#334155',
    dotColor: '#64748B',
  },
};

export function getCategoryStyle(category: string | undefined | null): CategoryStyle {
  if (category && category in CATEGORY_STYLES) {
    return CATEGORY_STYLES[category as MeetingCategory];
  }
  return CATEGORY_STYLES['Internal Meeting'];
}

export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toTimeString(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function parseMeetingDateTime(dateStr: string, timeStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hours, minutes] = timeStr.split(':').map(Number);
  return new Date(year, (month || 1) - 1, day || 1, hours || 0, minutes || 0, 0, 0);
}

export function getWeekBounds(reference: Date): { start: string; end: string } {
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());
  const dayOfWeek = start.getDay(); // 0 = Sun, 1 = Mon
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  start.setDate(start.getDate() + diffToMonday);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    start: toLocalDateString(start),
    end: toLocalDateString(end),
  };
}

export function sortMeetingsChronologically(meetings: Meeting[]): Meeting[] {
  return [...meetings].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.startTime.localeCompare(b.startTime);
  });
}

export function computeDashboardMetrics(meetings: Meeting[], now: Date = new Date()): DashboardMetrics {
  const todayStr = toLocalDateString(now);
  const { start: weekStart, end: weekEnd } = getWeekBounds(now);
  const sorted = sortMeetingsChronologically(meetings);

  const todayMeetings = sorted.filter(
    (m) => m.date === todayStr && m.status !== 'Cancelled'
  );

  const upcomingMeetings = sorted.filter((m) => {
    if (m.status !== 'Scheduled') return false;
    const meetingEnd = parseMeetingDateTime(m.date, m.endTime);
    return meetingEnd.getTime() >= now.getTime();
  });

  const thisWeekCount = sorted.filter(
    (m) => m.date >= weekStart && m.date <= weekEnd && m.status !== 'Cancelled'
  ).length;

  const completedCount = sorted.filter((m) => m.status === 'Completed').length;

  return {
    todayCount: todayMeetings.length,
    upcomingCount: upcomingMeetings.length,
    thisWeekCount,
    completedCount,
    todayMeetings,
    upcomingMeetings,
  };
}

export interface WeeklyBreakdown {
  weekStart: string;
  weekEnd: string;
  totalActive: number;
  scheduledCount: number;
  completedCount: number;
  topCategories: Array<{ category: MeetingCategory; count: number }>;
}

export function computeWeeklyBreakdown(
  meetings: Meeting[],
  now: Date = new Date()
): WeeklyBreakdown {
  const { start: weekStart, end: weekEnd } = getWeekBounds(now);
  const weekMeetings = meetings.filter(
    (m) => m.date >= weekStart && m.date <= weekEnd && m.status !== 'Cancelled'
  );

  let scheduledCount = 0;
  let completedCount = 0;
  const counts = new Map<MeetingCategory, number>();

  for (const m of weekMeetings) {
    if (m.status === 'Completed') {
      completedCount += 1;
    } else if (m.status === 'Scheduled') {
      scheduledCount += 1;
    }
    counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
  }

  const topCategories = Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  return {
    weekStart,
    weekEnd,
    totalActive: weekMeetings.length,
    scheduledCount,
    completedCount,
    topCategories,
  };
}

export function filterMeetings(meetings: Meeting[], filters: MeetingFilters): Meeting[] {
  const query = filters.search.trim().toLowerCase();
  return sortMeetingsChronologically(meetings).filter((meeting) => {
    if (filters.category !== 'All' && meeting.category !== filters.category) {
      return false;
    }
    if (filters.status !== 'All' && meeting.status !== filters.status) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      meeting.title,
      meeting.clientCompany,
      meeting.contactPerson,
      meeting.contactEmail,
      meeting.category,
      meeting.physicalLocation,
      meeting.agenda,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export type MeetingFormErrors = Partial<Record<keyof MeetingFormInput, string>>;

export function validateMeetingInput(input: MeetingFormInput): MeetingFormErrors {
  const errors: MeetingFormErrors = {};

  if (!input.title.trim()) {
    errors.title = 'Meeting title is required.';
  }
  if (!input.clientCompany.trim()) {
    errors.clientCompany = 'Client or company name is required.';
  }
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    errors.date = 'Valid meeting date is required.';
  }
  if (!input.startTime || !/^\d{2}:\d{2}$/.test(input.startTime)) {
    errors.startTime = 'Start time is required.';
  }
  if (!input.endTime || !/^\d{2}:\d{2}$/.test(input.endTime)) {
    errors.endTime = 'End time is required.';
  }
  if (
    !errors.startTime &&
    !errors.endTime &&
    input.endTime <= input.startTime
  ) {
    errors.endTime = 'End time must be after start time.';
  }
  if (
    input.contactEmail.trim() &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail.trim())
  ) {
    errors.contactEmail = 'Enter a valid email address.';
  }
  if (input.onlineUrl.trim()) {
    try {
      const parsed = new URL(input.onlineUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.onlineUrl = 'URL must start with https:// or http://.';
      }
    } catch {
      errors.onlineUrl = 'Enter a valid meeting URL (e.g. https://meet.google.com/...).';
    }
  }

  return errors;
}

export function formatReminderLabel(minutes: ReminderMinutes | null): string {
  switch (minutes) {
    case 15:
      return '15 min before';
    case 30:
      return '30 min before';
    case 60:
      return '1 hour before';
    case 1440:
      return '1 day before';
    default:
      return 'No reminder';
  }
}

export function computeReminderTriggerTime(meeting: Meeting): Date | null {
  if (!meeting.reminderMinutes || meeting.status !== 'Scheduled') {
    return null;
  }
  const start = parseMeetingDateTime(meeting.date, meeting.startTime);
  return new Date(start.getTime() - meeting.reminderMinutes * 60_000);
}

export function formatTimeDisplay(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDateDisplay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getDurationMinutes(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

export function formatDuration(startTime: string, endTime: string): string {
  const mins = getDurationMinutes(startTime, endTime);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function toFullCalendarEvent(meeting: Meeting): EventInput {
  const style = getCategoryStyle(meeting.category);
  const isCancelled = meeting.status === 'Cancelled';
  const isCompleted = meeting.status === 'Completed';

  return {
    id: meeting.id,
    title: `${meeting.title} · ${meeting.clientCompany}`,
    start: `${meeting.date}T${meeting.startTime}:00`,
    end: `${meeting.date}T${meeting.endTime}:00`,
    display: 'block',
    backgroundColor: isCancelled ? '#F1F5F9' : style.bgColor,
    borderColor: isCancelled ? '#CBD5E1' : style.borderColor,
    textColor: isCancelled ? '#64748B' : style.textColor,
    classNames: [
      isCancelled ? 'pm-event-cancelled' : '',
      isCompleted ? 'pm-event-completed' : '',
    ].filter(Boolean),
    extendedProps: {
      meeting,
      dotColor: isCancelled ? '#94A3B8' : style.dotColor,
    },
  };
}

export function rescheduleMeetingFromDates(
  meeting: Meeting,
  newStart: Date,
  newEnd: Date | null
): Pick<MeetingFormInput, 'date' | 'startTime' | 'endTime'> {
  const date = toLocalDateString(newStart);
  const startTime = toTimeString(newStart);

  let endDate: Date;
  if (newEnd) {
    endDate = newEnd;
  } else {
    const originalDuration = getDurationMinutes(meeting.startTime, meeting.endTime) || 45;
    endDate = new Date(newStart.getTime() + originalDuration * 60_000);
  }

  let endTime = toTimeString(endDate);
  // Ensure endTime stays after startTime on the same day
  if (endTime <= startTime) {
    const fallbackEnd = new Date(newStart.getTime() + 30 * 60_000);
    endTime = toTimeString(fallbackEnd) > startTime ? toTimeString(fallbackEnd) : '23:59';
  }

  return { date, startTime, endTime };
}

export function isSupabaseSchemaMissingError(message: string | null | undefined): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('schema cache') ||
    lower.includes('pgrst205') ||
    lower.includes('42p01') ||
    (lower.includes('relation') && lower.includes('does not exist')) ||
    lower.includes("could not find the table 'public.")
  );
}

export function sanitizeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeMailtoEmail(rawEmail: string | null | undefined): string | null {
  if (!rawEmail) return null;
  const trimmed = rawEmail.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed;
}

const RASTER_IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeAvatarUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  if (RASTER_IMAGE_DATA_URL_RE.test(trimmed) && trimmed.length <= 350_000) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

export interface PasswordValidationResult {
  valid: boolean;
  error?: string;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
  };
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const checks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
  };

  if (!checks.minLength) {
    return { valid: false, error: 'Password must be at least 8 characters.', checks };
  }
  if (!checks.hasUpper || !checks.hasLower || !checks.hasNumber) {
    return {
      valid: false,
      error: 'Password must include uppercase, lowercase, and at least one number.',
      checks,
    };
  }
  return { valid: true, checks };
}

export function computeEndTimeFromDuration(startTime: string, durationMinutes: number): string {
  const [shStr, smStr] = startTime.split(':');
  const sh = Number(shStr);
  const sm = Number(smStr);
  if (Number.isNaN(sh) || Number.isNaN(sm)) return '10:45';
  const totalMins = Math.min(23 * 60 + 59, Math.max(0, sh * 60 + sm + durationMinutes));
  const eh = Math.floor(totalMins / 60);
  const em = totalMins % 60;
  return `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\n', '\\n');
}

function formatIcsLocalDateTime(dateStr: string, timeStr: string): string {
  const datePart = dateStr.replaceAll('-', '');
  const timePart = `${timeStr.replaceAll(':', '').slice(0, 4)}00`;
  return `${datePart}T${timePart}`;
}

export function generateIcsContent(meeting: Meeting): string {
  const safeUrl = sanitizeHttpUrl(meeting.onlineUrl);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const dtStart = formatIcsLocalDateTime(meeting.date, meeting.startTime);
  const dtEnd = formatIcsLocalDateTime(meeting.date, meeting.endTime);

  const locationParts = [meeting.physicalLocation.trim(), safeUrl].filter(Boolean);
  const descriptionLines = [
    `Client: ${meeting.clientCompany}`,
    meeting.contactPerson ? `Contact: ${meeting.contactPerson}` : '',
    meeting.contactEmail ? `Email: ${meeting.contactEmail}` : '',
    `Category: ${meeting.category}`,
    safeUrl ? `Join URL: ${safeUrl}` : '',
    meeting.agenda ? `\nAgenda:\n${meeting.agenda}` : '',
    meeting.notes ? `\nNotes:\n${meeting.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PrimeMeet//Presales Workspace//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${meeting.id}@primemeet.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(`${meeting.title} (${meeting.clientCompany})`)}`,
    locationParts.length > 0 ? `LOCATION:${escapeIcsText(locationParts.join(' | '))}` : '',
    `DESCRIPTION:${escapeIcsText(descriptionLines)}`,
    safeUrl ? `URL:${safeUrl}` : '',
    `STATUS:${meeting.status === 'Cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);

  return `${lines.join('\r\n')}\r\n`;
}

export function formatPrepBriefMarkdown(meeting: Meeting): string {
  const safeUrl = sanitizeHttpUrl(meeting.onlineUrl);
  const lines = [
    `# ${meeting.title}`,
    `**Client:** ${meeting.clientCompany}`,
    `**Type:** ${meeting.category} · **Status:** ${meeting.status}`,
    `**When:** ${formatDateDisplay(meeting.date)} · ${formatTimeDisplay(meeting.startTime)} – ${formatTimeDisplay(meeting.endTime)} (${formatDuration(meeting.startTime, meeting.endTime)})`,
  ];

  if (meeting.contactPerson || meeting.contactEmail) {
    lines.push(
      `**Contact:** ${[meeting.contactPerson, meeting.contactEmail].filter(Boolean).join(' · ')}`
    );
  }
  if (safeUrl) {
    lines.push(`**Meeting Link:** ${safeUrl}`);
  }
  if (meeting.physicalLocation) {
    lines.push(`**Location:** ${meeting.physicalLocation}`);
  }
  if (meeting.agenda.trim()) {
    lines.push('', '## Agenda', meeting.agenda.trim());
  }
  if (meeting.notes.trim()) {
    lines.push('', '## Prep & Notes', meeting.notes.trim());
  }

  return lines.join('\n');
}

export function getClientHistory(
  meetings: Meeting[],
  clientCompany: string,
  excludeMeetingId: string
): Meeting[] {
  const normalizedTarget = clientCompany.trim().toLowerCase();
  if (!normalizedTarget) return [];

  return meetings
    .filter(
      (m) =>
        m.id !== excludeMeetingId &&
        m.clientCompany.trim().toLowerCase() === normalizedTarget
    )
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.startTime.localeCompare(a.startTime);
    });
}

function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const base = new Date(y, (m || 1) - 1, d || 1);
  base.setDate(base.getDate() + days);
  return toLocalDateString(base);
}

export function buildFollowUpDefaults(
  meeting: Meeting,
  defaultDurationMinutes = 45,
  referenceDate: Date = new Date()
): Partial<MeetingFormInput> {
  const todayStr = toLocalDateString(referenceDate);
  const anchorDate = meeting.date >= todayStr ? meeting.date : todayStr;
  const followUpDate = addDaysToDateString(anchorDate, 3);
  const startTime = meeting.startTime || '10:00';
  const endTime = computeEndTimeFromDuration(startTime, defaultDurationMinutes);

  const cleanTitle = meeting.title.replace(/^Follow-up:\s*/i, '');
  return {
    title: `Follow-up: ${cleanTitle}`,
    clientCompany: meeting.clientCompany,
    contactPerson: meeting.contactPerson,
    contactEmail: meeting.contactEmail,
    category: 'Follow-up',
    date: followUpDate,
    startTime,
    endTime,
    physicalLocation: meeting.physicalLocation,
    onlineUrl: meeting.onlineUrl,
    agenda: `Follow-up on "${meeting.title}" (${formatDateDisplay(meeting.date)}):\n1. Review open action items\n2. Confirm technical next steps`,
    notes: meeting.notes ? `Previous session context:\n${meeting.notes}` : '',
    reminderMinutes: meeting.reminderMinutes,
    status: 'Scheduled',
  };
}

export function buildDuplicateDefaults(
  meeting: Meeting,
  referenceDate: Date = new Date()
): Partial<MeetingFormInput> {
  const todayStr = toLocalDateString(referenceDate);
  const baseDate = meeting.date >= todayStr ? meeting.date : todayStr;
  return {
    title: `${meeting.title} (Copy)`,
    clientCompany: meeting.clientCompany,
    contactPerson: meeting.contactPerson,
    contactEmail: meeting.contactEmail,
    category: meeting.category,
    date: addDaysToDateString(baseDate, 1),
    startTime: meeting.startTime,
    endTime: meeting.endTime,
    physicalLocation: meeting.physicalLocation,
    onlineUrl: meeting.onlineUrl,
    agenda: meeting.agenda,
    notes: meeting.notes,
    reminderMinutes: meeting.reminderMinutes,
    status: 'Scheduled',
  };
}

export function exportMeetingsToJson(meetings: Meeting[]): string {
  const sorted = sortMeetingsChronologically(meetings);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      application: 'PrimeMeet',
      count: sorted.length,
      meetings: sorted,
    },
    null,
    2
  );
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportMeetingsToCsv(meetings: Meeting[]): string {
  const sorted = sortMeetingsChronologically(meetings);
  const header = [
    'Title',
    'Client',
    'Contact',
    'Contact Email',
    'Category',
    'Date',
    'Start Time',
    'End Time',
    'Status',
    'Location',
    'Online URL',
  ];
  const rows = sorted.map((m) =>
    [
      m.title,
      m.clientCompany,
      m.contactPerson,
      m.contactEmail,
      m.category,
      m.date,
      m.startTime,
      m.endTime,
      m.status,
      m.physicalLocation,
      m.onlineUrl,
    ]
      .map((cell) => escapeCsvCell(cell || ''))
      .join(',')
  );
  return [header.join(','), ...rows].join('\r\n');
}


