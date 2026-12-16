import type { PushReminderInterval } from '../utils/pushScheduling';

export const MEETING_CATEGORIES = [
  'Discovery',
  'Product Demonstration',
  'POC Review',
  'Technical Discussion',
  'Proposal Presentation',
  'Follow-up',
  'Internal Meeting',
] as const;

export type MeetingCategory = (typeof MEETING_CATEGORIES)[number];

export const MEETING_STATUSES = ['Scheduled', 'Completed', 'Cancelled'] as const;

export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const REMINDER_OPTIONS = [
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
] as const;

export type ReminderMinutes = 15 | 30 | 60 | 1440;

export const DURATION_OPTIONS = [
  { value: 30, label: '30 minutes' },
  { value: 45, label: '45 minutes' },
  { value: 60, label: '60 minutes' },
  { value: 90, label: '90 minutes' },
] as const;

export type DefaultDurationMinutes = 30 | 45 | 60 | 90;

export type WeekStartsOn = 0 | 1; // 0 = Sunday, 1 = Monday

export interface Meeting {
  id: string;
  userId: string;
  title: string;
  clientCompany: string;
  contactPerson: string;
  contactEmail: string;
  category: MeetingCategory;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  physicalLocation: string;
  onlineUrl: string;
  agenda: string;
  notes: string;
  reminderMinutes: ReminderMinutes | null;
  pushReminderIntervals?: PushReminderInterval[];
  status: MeetingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingFormInput {
  title: string;
  clientCompany: string;
  contactPerson: string;
  contactEmail: string;
  category: MeetingCategory;
  date: string;
  startTime: string;
  endTime: string;
  physicalLocation: string;
  onlineUrl: string;
  agenda: string;
  notes: string;
  reminderMinutes: ReminderMinutes | null;
  pushReminderIntervals?: PushReminderInterval[];
  status: MeetingStatus;
}

export interface ReminderRecord {
  id: string;
  userId: string;
  meetingId: string;
  minutesBefore: ReminderMinutes;
  remindAt: string; // ISO timestamp
  sent: boolean;
  sentAt: string | null;
}

export interface NotificationPreferences {
  userId: string;
  pushEnabled: boolean;
  emailEnabled: boolean;
  reminderIntervals: PushReminderInterval[];
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  subscription?: {
    endpoint: string;
    expirationTime: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  } | null;
  deviceLabel: string;
  platform: string;
  isCurrentDevice?: boolean;
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationDeliveryLog {
  id: string;
  meetingId: string | null;
  status: 'sent' | 'failed' | 'expired' | 'skipped';
  httpStatus: number | null;
  errorMessage: string | null;
  deliveredAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  roleTitle: string;
  timezone: string;
  defaultReminderMinutes: ReminderMinutes;
  defaultDurationMinutes: DefaultDurationMinutes;
  weekStartsOn: WeekStartsOn;
  browserNotificationsEnabled: boolean;
  emailRemindersEnabled: boolean;
  avatarUrl: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
}

export interface MeetingFilters {
  search: string;
  category: MeetingCategory | 'All';
  status: MeetingStatus | 'All';
}

export interface DashboardMetrics {
  todayCount: number;
  upcomingCount: number;
  thisWeekCount: number;
  completedCount: number;
  todayMeetings: Meeting[];
  upcomingMeetings: Meeting[];
}
