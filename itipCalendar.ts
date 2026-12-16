import type { InvitationMethod, Meeting, MeetingAttendee } from '../types/meeting';
import { formatDateDisplay, formatDuration, formatTimeDisplay, sanitizeHttpUrl } from './meetingUtils';

export interface ItipOrganizer {
  name: string;
  email: string;
}

export interface ItipCalendarOptions {
  meeting: Meeting;
  organizer: ItipOrganizer;
  attendees: Array<Pick<MeetingAttendee, 'name' | 'email' | 'responseStatus'>>;
  method: InvitationMethod;
  sequence: number;
  timezone?: string;
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\n', '\\n');
}

function escapeIcsParam(value: string): string {
  return value.replaceAll('"', '').replaceAll(';', ' ').replaceAll(':', ' ').trim();
}

export function foldIcsLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chLen = new TextEncoder().encode(ch).length;
    const limit = chunks.length === 0 ? 75 : 74; // Continuation lines start with a leading space
    if (currentBytes + chLen > limit && current.length > 0) {
      chunks.push(chunks.length === 0 ? current : ` ${current}`);
      current = ch;
      currentBytes = chLen;
    } else {
      current += ch;
      currentBytes += chLen;
    }
  }
  if (current.length > 0) {
    chunks.push(chunks.length === 0 ? current : ` ${current}`);
  }
  return chunks.join('\r\n');
}

function formatIcsLocalDateTime(dateStr: string, timeStr: string): string {
  const datePart = dateStr.replaceAll('-', '');
  const timePart = `${timeStr.replaceAll(':', '').slice(0, 4)}00`;
  return `${datePart}T${timePart}`;
}

export function buildItipCalendarInvite(options: ItipCalendarOptions): string {
  const { meeting, organizer, attendees, method, sequence } = options;
  const tz = (options.timezone || 'UTC').trim() || 'UTC';
  const isUtc = tz.toUpperCase() === 'UTC';
  const safeUrl = sanitizeHttpUrl(meeting.onlineUrl);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const rawStart = formatIcsLocalDateTime(meeting.date, meeting.startTime);
  const rawEnd = formatIcsLocalDateTime(meeting.date, meeting.endTime);

  const dtStartLine = isUtc ? `DTSTART:${rawStart}Z` : `DTSTART;TZID=${tz}:${rawStart}`;
  const dtEndLine = isUtc ? `DTEND:${rawEnd}Z` : `DTEND;TZID=${tz}:${rawEnd}`;

  const locationParts = [meeting.physicalLocation.trim(), safeUrl].filter(Boolean);
  const descriptionLines = [
    `Client: ${meeting.clientCompany}`,
    `Category: ${meeting.category}`,
    safeUrl ? `Join Meeting: ${safeUrl}` : '',
    meeting.physicalLocation ? `Location: ${meeting.physicalLocation}` : '',
    meeting.agenda ? `\nAgenda:\n${meeting.agenda}` : '',
    meeting.notes ? `\nPreparation Notes:\n${meeting.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const uid = meeting.eventUid || `${meeting.id}@primemeet.app`;
  const organizerCn = escapeIcsParam(organizer.name || organizer.email);
  const status = method === 'CANCEL' || meeting.status === 'Cancelled' ? 'CANCELLED' : 'CONFIRMED';

  const attendeeLines = attendees.map((att) => {
    const cn = escapeIcsParam(att.name || att.email);
    const partstat = att.responseStatus || 'NEEDS-ACTION';
    return `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=${partstat};RSVP=TRUE;CN="${cn}":mailto:${att.email.trim()}`;
  });

  const rawLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KOASTA Technologies//PrimeMeet Calendar//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${dtStamp}`,
    dtStartLine,
    dtEndLine,
    `SUMMARY:${escapeIcsText(`${method === 'CANCEL' ? 'Cancelled: ' : ''}${meeting.title} (${meeting.clientCompany})`)}`,
    locationParts.length > 0 ? `LOCATION:${escapeIcsText(locationParts.join(' | '))}` : '',
    `DESCRIPTION:${escapeIcsText(descriptionLines)}`,
    safeUrl ? `URL:${safeUrl}` : '',
    `ORGANIZER;CN="${organizerCn}":mailto:${organizer.email.trim()}`,
    ...attendeeLines,
    `STATUS:${status}`,
    method === 'CANCEL' ? 'TRANSP:TRANSPARENT' : 'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);

  return `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildInvitationEmailBodies(options: ItipCalendarOptions & { isUpdate?: boolean }): {
  subject: string;
  text: string;
  html: string;
} {
  const { meeting, organizer, method, sequence, isUpdate } = options;
  const tz = (options.timezone || 'UTC').trim() || 'UTC';
  const safeUrl = sanitizeHttpUrl(meeting.onlineUrl);
  const dateLabel = formatDateDisplay(meeting.date);
  const timeRange = `${formatTimeDisplay(meeting.startTime)} – ${formatTimeDisplay(meeting.endTime)} (${formatDuration(meeting.startTime, meeting.endTime)})`;

  const actionVerb =
    method === 'CANCEL'
      ? 'Cancelled'
      : isUpdate || sequence > 0
        ? 'Updated Invitation'
        : 'Meeting Invitation';

  const subject = `${actionVerb}: ${meeting.title} · ${meeting.clientCompany} (${dateLabel})`;

  const textLines = [
    `${actionVerb}: ${meeting.title}`,
    `Client: ${meeting.clientCompany}`,
    `Organizer: ${organizer.name} <${organizer.email}>`,
    `When: ${dateLabel} · ${timeRange} (${tz})`,
    meeting.physicalLocation ? `Location: ${meeting.physicalLocation}` : '',
    safeUrl ? `Online Meeting Link: ${safeUrl}` : '',
    meeting.agenda ? `\nAgenda:\n${meeting.agenda}` : '',
    '',
    'Sent via PrimeMeet · A product of KOASTA Technologies.',
  ].filter(Boolean);

  const html = `
    <div style="font-family: Montserrat, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; background: #ffffff;">
      <p style="margin: 0 0 8px; font-size: 12px; font-weight: 600; color: #4f46e5;">${escapeHtml(actionVerb)}</p>
      <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #0f172a;">${escapeHtml(meeting.title)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #475569;">${escapeHtml(meeting.clientCompany)} · ${escapeHtml(meeting.category)}</p>
      <div style="border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 14px 0; font-size: 14px; line-height: 1.6;">
        <p style="margin: 4px 0;"><strong>When:</strong> ${escapeHtml(dateLabel)} · ${escapeHtml(timeRange)} (${escapeHtml(tz)})</p>
        <p style="margin: 4px 0;"><strong>Organizer:</strong> ${escapeHtml(organizer.name)} (${escapeHtml(organizer.email)})</p>
        ${meeting.physicalLocation ? `<p style="margin: 4px 0;"><strong>Location:</strong> ${escapeHtml(meeting.physicalLocation)}</p>` : ''}
        ${safeUrl ? `<p style="margin: 4px 0;"><strong>Meeting Link:</strong> <a href="${escapeHtml(safeUrl)}" style="color: #4f46e5;">${escapeHtml(safeUrl)}</a></p>` : ''}
      </div>
      ${meeting.agenda ? `<div style="margin-top: 16px;"><p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #334155;">Agenda</p><p style="margin: 0; white-space: pre-line; font-size: 13px; color: #475569;">${escapeHtml(meeting.agenda)}</p></div>` : ''}
      <p style="margin: 20px 0 0; font-size: 11px; color: #94a3b8;">Sent from your organizer&apos;s connected account via PrimeMeet · A product of KOASTA Technologies.</p>
    </div>
  `.trim();

  return { subject, text: textLines.join('\n'), html };
}

export function buildInvitationIdempotencyKey(params: {
  meetingId: string;
  recipientEmail: string;
  sequence: number;
  method: InvitationMethod;
  actionNonce?: string;
}): string {
  const base = `${params.meetingId}:${params.recipientEmail.trim().toLowerCase()}:seq-${params.sequence}:${params.method}`;
  return params.actionNonce ? `${base}:${params.actionNonce}` : base;
}
