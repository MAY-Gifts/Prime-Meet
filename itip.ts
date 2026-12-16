// Shared RFC 5545 / iTIP calendar and multipart MIME helpers for Edge Functions

export interface MeetingRow {
  id: string;
  user_id: string;
  title: string;
  client_company: string;
  contact_person: string;
  contact_email: string;
  category: string;
  meeting_date: string;
  start_time: string;
  end_time: string;
  physical_location: string;
  online_url: string;
  agenda: string;
  notes: string;
  status: string;
  event_uid: string;
  event_sequence: number;
}

export interface AttendeePayload {
  email: string;
  name: string;
  responseStatus?: string;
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

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function foldIcsLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const chLen = new TextEncoder().encode(ch).length;
    const limit = chunks.length === 0 ? 75 : 74;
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
  return `${dateStr.replaceAll('-', '')}T${timeStr.replaceAll(':', '').slice(0, 4)}00`;
}

export function buildItipCalendarInvite(params: {
  meeting: MeetingRow;
  organizerName: string;
  organizerEmail: string;
  attendees: AttendeePayload[];
  method: 'REQUEST' | 'CANCEL';
  sequence: number;
  timezone: string;
}): string {
  const { meeting, organizerName, organizerEmail, attendees, method, sequence } = params;
  const tz = (params.timezone || 'UTC').trim() || 'UTC';
  const isUtc = tz.toUpperCase() === 'UTC';
  const safeUrl = sanitizeHttpUrl(meeting.online_url || '');
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const rawStart = formatIcsLocalDateTime(meeting.meeting_date, meeting.start_time);
  const rawEnd = formatIcsLocalDateTime(meeting.meeting_date, meeting.end_time);

  const dtStart = isUtc ? `DTSTART:${rawStart}Z` : `DTSTART;TZID=${tz}:${rawStart}`;
  const dtEnd = isUtc ? `DTEND:${rawEnd}Z` : `DTEND;TZID=${tz}:${rawEnd}`;

  const locationParts = [(meeting.physical_location || '').trim(), safeUrl].filter(Boolean);
  const descriptionLines = [
    `Client: ${meeting.client_company}`,
    `Category: ${meeting.category}`,
    safeUrl ? `Join Meeting: ${safeUrl}` : '',
    meeting.physical_location ? `Location: ${meeting.physical_location}` : '',
    meeting.agenda ? `\nAgenda:\n${meeting.agenda}` : '',
    meeting.notes ? `\nPreparation Notes:\n${meeting.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const uid = meeting.event_uid || `${meeting.id}@primemeet.app`;
  const organizerCn = escapeIcsParam(organizerName || organizerEmail);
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
    dtStart,
    dtEnd,
    `SUMMARY:${escapeIcsText(`${method === 'CANCEL' ? 'Cancelled: ' : ''}${meeting.title} (${meeting.client_company})`)}`,
    locationParts.length > 0 ? `LOCATION:${escapeIcsText(locationParts.join(' | '))}` : '',
    `DESCRIPTION:${escapeIcsText(descriptionLines)}`,
    safeUrl ? `URL:${safeUrl}` : '',
    `ORGANIZER;CN="${organizerCn}":mailto:${organizerEmail.trim()}`,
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

export function buildInvitationEmailBodies(params: {
  meeting: MeetingRow;
  organizerName: string;
  organizerEmail: string;
  method: 'REQUEST' | 'CANCEL';
  sequence: number;
  timezone: string;
  isUpdate?: boolean;
}): { subject: string; text: string; html: string } {
  const { meeting, organizerName, organizerEmail, method, sequence, timezone, isUpdate } = params;
  const safeUrl = sanitizeHttpUrl(meeting.online_url || '');
  const timeRange = `${meeting.start_time.slice(0, 5)} – ${meeting.end_time.slice(0, 5)}`;
  const actionVerb =
    method === 'CANCEL'
      ? 'Cancelled'
      : isUpdate || sequence > 0
        ? 'Updated Invitation'
        : 'Meeting Invitation';

  const subject = `${actionVerb}: ${meeting.title} · ${meeting.client_company} (${meeting.meeting_date})`;

  const textLines = [
    `${actionVerb}: ${meeting.title}`,
    `Client: ${meeting.client_company}`,
    `Organizer: ${organizerName} <${organizerEmail}>`,
    `When: ${meeting.meeting_date} · ${timeRange} (${timezone || 'UTC'})`,
    meeting.physical_location ? `Location: ${meeting.physical_location}` : '',
    safeUrl ? `Online Meeting Link: ${safeUrl}` : '',
    meeting.agenda ? `\nAgenda:\n${meeting.agenda}` : '',
    '',
    'Sent via PrimeMeet · A product of KOASTA Technologies.',
  ].filter(Boolean);

  const html = `
    <div style="font-family: Montserrat, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; background: #ffffff;">
      <p style="margin: 0 0 8px; font-size: 12px; font-weight: 600; color: #4f46e5;">${escapeHtml(actionVerb)}</p>
      <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #0f172a;">${escapeHtml(meeting.title)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #475569;">${escapeHtml(meeting.client_company)} · ${escapeHtml(meeting.category)}</p>
      <div style="border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 14px 0; font-size: 14px; line-height: 1.6;">
        <p style="margin: 4px 0;"><strong>When:</strong> ${escapeHtml(meeting.meeting_date)} · ${escapeHtml(timeRange)} (${escapeHtml(timezone || 'UTC')})</p>
        <p style="margin: 4px 0;"><strong>Organizer:</strong> ${escapeHtml(organizerName)} (${escapeHtml(organizerEmail)})</p>
        ${meeting.physical_location ? `<p style="margin: 4px 0;"><strong>Location:</strong> ${escapeHtml(meeting.physical_location)}</p>` : ''}
        ${safeUrl ? `<p style="margin: 4px 0;"><strong>Meeting Link:</strong> <a href="${escapeHtml(safeUrl)}" style="color: #4f46e5;">${escapeHtml(safeUrl)}</a></p>` : ''}
      </div>
      ${meeting.agenda ? `<div style="margin-top: 16px;"><p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #334155;">Agenda</p><p style="margin: 0; white-space: pre-line; font-size: 13px; color: #475569;">${escapeHtml(meeting.agenda)}</p></div>` : ''}
      <p style="margin: 20px 0 0; font-size: 11px; color: #94a3b8;">Sent from your organizer&apos;s connected email via PrimeMeet · A product of KOASTA Technologies.</p>
    </div>
  `.trim();

  return { subject, text: textLines.join('\n'), html };
}
