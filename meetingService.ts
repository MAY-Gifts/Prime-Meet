import { createDefaultProfile, createSampleMeetings } from '../data/sampleData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  DefaultDurationMinutes,
  Meeting,
  MeetingFormInput,
  MeetingStatus,
  ReminderMinutes,
  UserProfile,
  WeekStartsOn,
} from '../types/meeting';
import {
  computeReminderTriggerTime,
  sanitizeAvatarUrl,
  sanitizeHttpUrl,
} from '../utils/meetingUtils';
import {
  DEFAULT_PUSH_INTERVALS,
  normalizePushIntervals,
} from '../utils/pushScheduling';
import { pushNotificationService } from './pushNotificationService';

const MEETINGS_STORAGE_PREFIX = 'primemeet_meetings_';
const PROFILE_STORAGE_PREFIX = 'primemeet_profile_';

function clampDuration(value: unknown): DefaultDurationMinutes {
  const num = Number(value);
  if (num === 30 || num === 45 || num === 60 || num === 90) return num;
  return 45;
}

function clampWeekStartsOn(value: unknown): WeekStartsOn {
  return Number(value) === 0 ? 0 : 1;
}

function mapRowToMeeting(row: Record<string, unknown>): Meeting {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    clientCompany: String(row.client_company),
    contactPerson: String(row.contact_person ?? ''),
    contactEmail: String(row.contact_email ?? ''),
    category: row.category as Meeting['category'],
    date: String(row.meeting_date),
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    physicalLocation: String(row.physical_location ?? ''),
    onlineUrl: String(row.online_url ?? ''),
    agenda: String(row.agenda ?? ''),
    notes: String(row.notes ?? ''),
    reminderMinutes:
      row.reminder_minutes !== null && row.reminder_minutes !== undefined
        ? (Number(row.reminder_minutes) as ReminderMinutes)
        : null,
    pushReminderIntervals:
      Array.isArray(row.push_reminder_intervals)
        ? normalizePushIntervals(row.push_reminder_intervals as number[])
        : undefined,
    status: row.status as MeetingStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function readLocalMeetings(userId: string): Meeting[] {
  const key = `${MEETINGS_STORAGE_PREFIX}${userId}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      const seeded = createSampleMeetings(userId);
      localStorage.setItem(key, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as Meeting[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return createSampleMeetings(userId);
  }
}

function writeLocalMeetings(userId: string, meetings: Meeting[]): void {
  localStorage.setItem(`${MEETINGS_STORAGE_PREFIX}${userId}`, JSON.stringify(meetings));
}

async function syncReminderRow(meeting: Meeting): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const triggerAt = computeReminderTriggerTime(meeting);
  await supabase.from('reminders').delete().eq('meeting_id', meeting.id);
  if (triggerAt && meeting.reminderMinutes) {
    const { error } = await supabase.from('reminders').insert({
      user_id: meeting.userId,
      meeting_id: meeting.id,
      minutes_before: meeting.reminderMinutes,
      remind_at: triggerAt.toISOString(),
      sent: false,
    });
    if (error) {
      console.error('Failed to sync reminder record:', error.message);
    }
  }

  try {
    const [prefs, profileRes] = await Promise.all([
      pushNotificationService.getPreferences(meeting.userId),
      supabase.from('profiles').select('timezone').eq('id', meeting.userId).maybeSingle(),
    ]);
    const intervals =
      prefs.reminderIntervals.length > 0 ? prefs.reminderIntervals : DEFAULT_PUSH_INTERVALS;
    const tz = (profileRes.data?.timezone as string | undefined) || 'UTC';
    await pushNotificationService.syncMeetingNotifications(meeting, intervals, tz);
  } catch (err) {
    console.warn('Skipped scheduled push sync:', err);
  }
}

function normalizeOnlineUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const safe = sanitizeHttpUrl(trimmed);
  if (!safe) {
    throw new Error('Online meeting URL must use https:// or http://.');
  }
  return safe;
}

export const meetingService = {
  async listMeetings(userId: string): Promise<Meeting[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('meetings')
        .select('*')
        .eq('user_id', userId)
        .order('meeting_date', { ascending: true })
        .order('start_time', { ascending: true });

      if (error) {
        throw new Error(`Unable to load meetings: ${error.message}`);
      }
      return (data ?? []).map((row) => mapRowToMeeting(row as Record<string, unknown>));
    }

    return readLocalMeetings(userId);
  },

  async createMeeting(userId: string, input: MeetingFormInput): Promise<Meeting> {
    const safeUrl = normalizeOnlineUrl(input.onlineUrl);

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
        user_id: userId,
        title: input.title.trim(),
        client_company: input.clientCompany.trim(),
        contact_person: input.contactPerson.trim(),
        contact_email: input.contactEmail.trim(),
        category: input.category,
        meeting_date: input.date,
        start_time: input.startTime,
        end_time: input.endTime,
        physical_location: input.physicalLocation.trim(),
        online_url: safeUrl,
        agenda: input.agenda.trim(),
        notes: input.notes.trim(),
        reminder_minutes: input.reminderMinutes,
        status: input.status,
      };
      const extendedPayload =
        input.pushReminderIntervals !== undefined
          ? {
              ...basePayload,
              push_reminder_intervals: normalizePushIntervals(input.pushReminderIntervals),
            }
          : basePayload;

      let { data, error } = await supabase
        .from('meetings')
        .insert(extendedPayload)
        .select('*')
        .single();

      if (error?.message?.includes('push_reminder_intervals')) {
        const retry = await supabase.from('meetings').insert(basePayload).select('*').single();
        data = retry.data;
        error = retry.error;
      }

      if (error || !data) {
        throw new Error(`Unable to create meeting: ${error?.message ?? 'Unknown error'}`);
      }
      const created = mapRowToMeeting(data as Record<string, unknown>);
      await syncReminderRow(created);
      return created;
    }

    const now = new Date().toISOString();
    const created: Meeting = {
      id: `mtg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      title: input.title.trim(),
      clientCompany: input.clientCompany.trim(),
      contactPerson: input.contactPerson.trim(),
      contactEmail: input.contactEmail.trim(),
      category: input.category,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      physicalLocation: input.physicalLocation.trim(),
      onlineUrl: safeUrl,
      agenda: input.agenda.trim(),
      notes: input.notes.trim(),
      reminderMinutes: input.reminderMinutes,
      pushReminderIntervals: input.pushReminderIntervals
        ? normalizePushIntervals(input.pushReminderIntervals)
        : undefined,
      status: input.status,
      createdAt: now,
      updatedAt: now,
    };
    const current = readLocalMeetings(userId);
    writeLocalMeetings(userId, [...current, created]);
    return created;
  },

  async updateMeeting(userId: string, id: string, updates: Partial<MeetingFormInput>): Promise<Meeting> {
    const sanitizedUrlUpdate =
      updates.onlineUrl !== undefined ? normalizeOnlineUrl(updates.onlineUrl) : undefined;

    if (isSupabaseConfigured && supabase) {
      const payload: Record<string, unknown> = {};
      if (updates.title !== undefined) payload.title = updates.title.trim();
      if (updates.clientCompany !== undefined) payload.client_company = updates.clientCompany.trim();
      if (updates.contactPerson !== undefined) payload.contact_person = updates.contactPerson.trim();
      if (updates.contactEmail !== undefined) payload.contact_email = updates.contactEmail.trim();
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.date !== undefined) payload.meeting_date = updates.date;
      if (updates.startTime !== undefined) payload.start_time = updates.startTime;
      if (updates.endTime !== undefined) payload.end_time = updates.endTime;
      if (updates.physicalLocation !== undefined) payload.physical_location = updates.physicalLocation.trim();
      if (sanitizedUrlUpdate !== undefined) payload.online_url = sanitizedUrlUpdate;
      if (updates.agenda !== undefined) payload.agenda = updates.agenda.trim();
      if (updates.notes !== undefined) payload.notes = updates.notes.trim();
      if (updates.reminderMinutes !== undefined) payload.reminder_minutes = updates.reminderMinutes;
      if (updates.pushReminderIntervals !== undefined) {
        payload.push_reminder_intervals = normalizePushIntervals(updates.pushReminderIntervals);
      }
      if (updates.status !== undefined) payload.status = updates.status;

      let { data, error } = await supabase
        .from('meetings')
        .update(payload)
        .eq('id', id)
        .eq('user_id', userId)
        .select('*')
        .single();

      if (error?.message?.includes('push_reminder_intervals')) {
        delete payload.push_reminder_intervals;
        const retry = await supabase
          .from('meetings')
          .update(payload)
          .eq('id', id)
          .eq('user_id', userId)
          .select('*')
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error || !data) {
        throw new Error(`Unable to update meeting: ${error?.message ?? 'Unknown error'}`);
      }
      const updated = mapRowToMeeting(data as Record<string, unknown>);
      await syncReminderRow(updated);
      return updated;
    }

    const current = readLocalMeetings(userId);
    const index = current.findIndex((m) => m.id === id);
    if (index === -1) {
      throw new Error('Meeting not found.');
    }
    const existing = current[index];
    const updated: Meeting = {
      ...existing,
      ...updates,
      title: updates.title !== undefined ? updates.title.trim() : existing.title,
      clientCompany:
        updates.clientCompany !== undefined ? updates.clientCompany.trim() : existing.clientCompany,
      contactPerson:
        updates.contactPerson !== undefined ? updates.contactPerson.trim() : existing.contactPerson,
      contactEmail:
        updates.contactEmail !== undefined ? updates.contactEmail.trim() : existing.contactEmail,
      physicalLocation:
        updates.physicalLocation !== undefined
          ? updates.physicalLocation.trim()
          : existing.physicalLocation,
      onlineUrl: sanitizedUrlUpdate !== undefined ? sanitizedUrlUpdate : existing.onlineUrl,
      agenda: updates.agenda !== undefined ? updates.agenda.trim() : existing.agenda,
      notes: updates.notes !== undefined ? updates.notes.trim() : existing.notes,
      updatedAt: new Date().toISOString(),
    };
    const next = [...current];
    next[index] = updated;
    writeLocalMeetings(userId, next);
    return updated;
  },

  async deleteMeeting(userId: string, id: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('meetings')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
      if (error) {
        throw new Error(`Unable to delete meeting: ${error.message}`);
      }
      return;
    }

    const current = readLocalMeetings(userId);
    writeLocalMeetings(
      userId,
      current.filter((m) => m.id !== id)
    );
  },

  async getProfile(userId: string, fallbackEmail: string, fallbackName: string): Promise<UserProfile> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to load profile: ${error.message}`);
      }
      if (!data) {
        const defaults = createDefaultProfile(userId, fallbackEmail, fallbackName);
        const fullInsert = await supabase.from('profiles').insert({
          id: defaults.id,
          email: defaults.email,
          full_name: defaults.fullName,
          role_title: defaults.roleTitle,
          timezone: defaults.timezone,
          default_reminder_minutes: defaults.defaultReminderMinutes,
          default_duration_minutes: defaults.defaultDurationMinutes,
          week_starts_on: defaults.weekStartsOn,
          browser_notifications_enabled: defaults.browserNotificationsEnabled,
          email_reminders_enabled: defaults.emailRemindersEnabled,
          avatar_url: defaults.avatarUrl,
        });
        if (fullInsert.error?.message?.includes('column')) {
          await supabase.from('profiles').insert({
            id: defaults.id,
            email: defaults.email,
            full_name: defaults.fullName,
            role_title: defaults.roleTitle,
            timezone: defaults.timezone,
            default_reminder_minutes: defaults.defaultReminderMinutes,
            browser_notifications_enabled: defaults.browserNotificationsEnabled,
            email_reminders_enabled: defaults.emailRemindersEnabled,
            avatar_url: defaults.avatarUrl,
          });
        }
        return defaults;
      }

      return {
        id: String(data.id),
        email: String(data.email || fallbackEmail),
        fullName: String(data.full_name || fallbackName),
        roleTitle: String(data.role_title || 'Solutions Architect'),
        timezone: String(data.timezone || 'UTC'),
        defaultReminderMinutes: Number(data.default_reminder_minutes || 15) as ReminderMinutes,
        defaultDurationMinutes: clampDuration(data.default_duration_minutes),
        weekStartsOn: clampWeekStartsOn(data.week_starts_on ?? 1),
        browserNotificationsEnabled: Boolean(data.browser_notifications_enabled),
        emailRemindersEnabled: Boolean(data.email_reminders_enabled),
        avatarUrl: (data.avatar_url as string | null) ?? null,
      };
    }

    const key = `${PROFILE_STORAGE_PREFIX}${userId}`;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        const defaults = createDefaultProfile(userId, fallbackEmail, fallbackName);
        localStorage.setItem(key, JSON.stringify(defaults));
        return defaults;
      }
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      const defaults = createDefaultProfile(userId, fallbackEmail, fallbackName);
      return {
        ...defaults,
        ...parsed,
        defaultDurationMinutes: clampDuration(parsed.defaultDurationMinutes),
        weekStartsOn: clampWeekStartsOn(parsed.weekStartsOn ?? 1),
      };
    } catch {
      return createDefaultProfile(userId, fallbackEmail, fallbackName);
    }
  },

  async updateProfile(profile: UserProfile): Promise<UserProfile> {
    const cleanAvatar =
      profile.avatarUrl === '' ? '' : sanitizeAvatarUrl(profile.avatarUrl);
    const normalized: UserProfile = {
      ...profile,
      fullName: profile.fullName.trim(),
      roleTitle: profile.roleTitle.trim() || 'Solutions Architect',
      defaultDurationMinutes: clampDuration(profile.defaultDurationMinutes),
      weekStartsOn: clampWeekStartsOn(profile.weekStartsOn),
      avatarUrl: cleanAvatar,
    };

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
        id: normalized.id,
        email: normalized.email,
        full_name: normalized.fullName,
        role_title: normalized.roleTitle,
        timezone: normalized.timezone,
        default_reminder_minutes: normalized.defaultReminderMinutes,
        browser_notifications_enabled: normalized.browserNotificationsEnabled,
        email_reminders_enabled: normalized.emailRemindersEnabled,
        avatar_url: normalized.avatarUrl,
      };

      const { error } = await supabase
        .from('profiles')
        .upsert({
          ...basePayload,
          default_duration_minutes: normalized.defaultDurationMinutes,
          week_starts_on: normalized.weekStartsOn,
        })
        .eq('id', normalized.id);

      if (error) {
        // Fallback if user hasn't re-run updated schema.sql yet
        if (error.message.includes('default_duration_minutes') || error.message.includes('week_starts_on')) {
          const fallback = await supabase
            .from('profiles')
            .upsert(basePayload)
            .eq('id', normalized.id);
          if (fallback.error) {
            throw new Error(`Unable to save profile: ${fallback.error.message}`);
          }
          return normalized;
        }
        throw new Error(`Unable to save profile: ${error.message}`);
      }
      return normalized;
    }

    localStorage.setItem(`${PROFILE_STORAGE_PREFIX}${normalized.id}`, JSON.stringify(normalized));
    return normalized;
  },

  resetLocalSampleMeetings(userId: string): Meeting[] {
    if (isSupabaseConfigured) return [];
    const seeded = createSampleMeetings(userId);
    writeLocalMeetings(userId, seeded);
    return seeded;
  },
};

