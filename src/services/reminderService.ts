import type { Meeting } from '../types/meeting';
import {
  formatPushNotificationPayload,
  normalizePushIntervals,
  zonedDateTimeToUtcMs,
} from '../utils/pushScheduling';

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
  if (window.Notification.permission === 'granted') return 'granted';
  if (window.Notification.permission === 'denied') return 'denied';
  try {
    const result = await Promise.race([
      window.Notification.requestPermission(),
      new Promise<BrowserNotificationPermission>((resolve) =>
        window.setTimeout(() => resolve(window.Notification.permission), 4000)
      ),
    ]);
    return result;
  } catch {
    return window.Notification.permission;
  }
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
  const recent = Array.from(existing).slice(-200);
  localStorage.setItem(FIRED_REMINDERS_KEY, JSON.stringify(recent));
}

export async function sendMeetingNotification(
  meeting: Meeting,
  intervalMinutes: number,
  timeZone: string = 'UTC'
): Promise<boolean> {
  if (!isNotificationSupported() || window.Notification.permission !== 'granted') {
    return false;
  }

  const formatted = formatPushNotificationPayload(meeting, intervalMinutes, timeZone);

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        const options: NotificationOptions & {
          actions?: Array<{ action: string; title: string }>;
          renotify?: boolean;
        } = {
          body: formatted.body,
          icon: '/pwa-192x192.png',
          badge: '/favicon-48x48.png',
          tag: formatted.tag,
          renotify: true,
          requireInteraction: formatted.requireInteraction,
          data: { url: formatted.url, meetingId: meeting.id },
          actions: [
            { action: 'view', title: 'View Meeting' },
            { action: 'dismiss', title: 'Dismiss' },
          ],
        };
        await reg.showNotification(formatted.title, options);
        return true;
      }
    }
  } catch {
    // Fallback to Notification constructor below
  }

  new window.Notification(formatted.title, {
    body: formatted.body,
    icon: '/pwa-192x192.png',
    tag: formatted.tag,
  });
  return true;
}

export function checkAndDispatchDueReminders(
  meetings: Meeting[],
  notificationsEnabled: boolean,
  defaultIntervals: readonly number[] = [15],
  timeZone: string = 'UTC',
  now: Date = new Date()
): Meeting[] {
  const due: Meeting[] = [];
  const fired = getFiredReminderIds();
  const nowMs = now.getTime();

  for (const meeting of meetings) {
    if (meeting.status !== 'Scheduled') continue;

    const meetingIntervals =
      meeting.pushReminderIntervals && meeting.pushReminderIntervals.length > 0
        ? normalizePushIntervals(meeting.pushReminderIntervals)
        : meeting.reminderMinutes
          ? normalizePushIntervals([...defaultIntervals, meeting.reminderMinutes])
          : normalizePushIntervals(defaultIntervals);

    if (meetingIntervals.length === 0) continue;

    const meetingStartMs = zonedDateTimeToUtcMs(meeting.date, meeting.startTime, timeZone);

    for (const intervalMinutes of meetingIntervals) {
      const triggerMs = meetingStartMs - intervalMinutes * 60_000;
      const reminderKey = `${meeting.id}:${meeting.date}:${meeting.startTime}:${intervalMinutes}`;

      // Fire within [triggerMs, meetingStartMs + 90s] so "0m / start time" also fires cleanly
      if (nowMs >= triggerMs && nowMs <= meetingStartMs + 90_000 && !fired.has(reminderKey)) {
        if (!due.some((m) => m.id === meeting.id)) {
          due.push(meeting);
        }
        markReminderFired(reminderKey);
        if (notificationsEnabled) {
          void sendMeetingNotification(meeting, intervalMinutes, timeZone);
        }
      }
    }
  }

  return due;
}
