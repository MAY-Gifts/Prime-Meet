import type { Meeting } from '../types/meeting';
import { computeReminderTriggerTime, formatReminderLabel, formatTimeDisplay } from '../utils/meetingUtils';

const FIRED_REMINDERS_KEY = 'primemeet_fired_reminders';

export type BrowserNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): BrowserNotificationPermission {
  if (!isNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export async function requestNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (!isNotificationSupported()) return 'unsupported';
  const result = await window.Notification.requestPermission();
  return result;
}

function getFiredReminderIds(): Set<string> {
  try {
    const raw = localStorage.getItem(FIRED_REMINDERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markReminderFired(reminderKey: string): void {
  const existing = getFiredReminderIds();
  existing.add(reminderKey);
  const recent = Array.from(existing).slice(-100);
  localStorage.setItem(FIRED_REMINDERS_KEY, JSON.stringify(recent));
}

export function sendMeetingNotification(meeting: Meeting, customBody?: string): boolean {
  if (!isNotificationSupported() || window.Notification.permission !== 'granted') {
    return false;
  }

  const body =
    customBody ||
    `${meeting.clientCompany} · ${formatTimeDisplay(meeting.startTime)} (${formatReminderLabel(
      meeting.reminderMinutes
    )})`;

  new window.Notification(`Upcoming: ${meeting.title}`, {
    body,
    tag: `primemeet-${meeting.id}`,
  });
  return true;
}

export function checkAndDispatchDueReminders(
  meetings: Meeting[],
  notificationsEnabled: boolean,
  now: Date = new Date()
): Meeting[] {
  const due: Meeting[] = [];
  const fired = getFiredReminderIds();
  const nowMs = now.getTime();

  for (const meeting of meetings) {
    if (meeting.status !== 'Scheduled' || !meeting.reminderMinutes) continue;
    const triggerAt = computeReminderTriggerTime(meeting);
    if (!triggerAt) continue;

    const meetingStartMs = new Date(`${meeting.date}T${meeting.startTime}:00`).getTime();
    const triggerMs = triggerAt.getTime();
    const reminderKey = `${meeting.id}:${meeting.date}:${meeting.startTime}:${meeting.reminderMinutes}`;

    if (nowMs >= triggerMs && nowMs <= meetingStartMs && !fired.has(reminderKey)) {
      due.push(meeting);
      markReminderFired(reminderKey);
      if (notificationsEnabled) {
        sendMeetingNotification(meeting);
      }
    }
  }

  return due;
}
