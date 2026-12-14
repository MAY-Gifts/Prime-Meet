import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { meetingService } from '../services/meetingService';
import { pushNotificationService } from '../services/pushNotificationService';
import { checkAndDispatchDueReminders } from '../services/reminderService';
import type {
  Meeting,
  MeetingFormInput,
  MeetingStatus,
  NotificationPreferences,
  UserProfile,
} from '../types/meeting';
import { DEFAULT_PUSH_INTERVALS } from '../utils/pushScheduling';
import { useAuth } from './AuthContext';

export interface ModalOptions {
  meeting?: Meeting | null;
  defaultDate?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  prefill?: Partial<MeetingFormInput>;
}

interface WorkspaceContextValue {
  meetings: Meeting[];
  profile: UserProfile | null;
  notificationPreferences: NotificationPreferences | null;
  loading: boolean;
  error: string | null;
  activeReminderAlert: Meeting | null;
  dismissReminderAlert: () => void;
  refreshData: () => Promise<void>;
  createMeeting: (input: MeetingFormInput) => Promise<Meeting>;
  updateMeeting: (id: string, updates: Partial<MeetingFormInput>) => Promise<Meeting>;
  deleteMeeting: (id: string) => Promise<void>;
  changeMeetingStatus: (id: string, status: MeetingStatus) => Promise<Meeting>;
  completeMeetingWithOutcome: (meeting: Meeting, outcomeNotes?: string) => Promise<Meeting>;
  saveProfile: (nextProfile: UserProfile) => Promise<UserProfile>;
  saveNotificationPreferences: (
    nextPrefs: NotificationPreferences
  ) => Promise<NotificationPreferences>;
  resetLocalSampleData: () => void;
  modalOpen: boolean;
  modalOptions: ModalOptions;
  openCreateModal: (defaults?: Omit<ModalOptions, 'meeting'>) => void;
  openEditModal: (meeting: Meeting) => void;
  closeModal: () => void;
  selectedMeeting: Meeting | null;
  setSelectedMeeting: (meeting: Meeting | null) => void;
  completionTarget: Meeting | null;
  openCompleteModal: (meeting: Meeting) => void;
  closeCompleteModal: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeReminderAlert, setActiveReminderAlert] = useState<Meeting | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<ModalOptions>({});
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [completionTarget, setCompletionTarget] = useState<Meeting | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const handledDeepLinkRef = useRef<string>('');

  const refreshData = useCallback(async () => {
    if (!user) {
      setMeetings([]);
      setProfile(null);
      setNotificationPreferences(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [loadedMeetings, loadedProfile, loadedPrefs] = await Promise.all([
        meetingService.listMeetings(user.id),
        meetingService.getProfile(user.id, user.email, user.fullName),
        pushNotificationService.getPreferences(user.id),
      ]);
      setMeetings(loadedMeetings);
      setProfile(loadedProfile);
      setNotificationPreferences(loadedPrefs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Global Cmd/Ctrl + K command palette shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Deep-link handling for Web Push notification clicks (?meetingId=...) and PWA shortcuts (?action=new-meeting)
  useEffect(() => {
    if (loading) return;
    const params = new URLSearchParams(location.search);
    const meetingId = params.get('meetingId');
    const action = params.get('action');

    if (meetingId && handledDeepLinkRef.current !== `mtg:${meetingId}`) {
      const match = meetings.find((m) => m.id === meetingId);
      if (match) {
        handledDeepLinkRef.current = `mtg:${meetingId}`;
        setSelectedMeeting(match);
      }
    }

    if (action === 'new-meeting' && handledDeepLinkRef.current !== `act:${location.key}`) {
      handledDeepLinkRef.current = `act:${location.key}`;
      setModalOptions({ meeting: null });
      setModalOpen(true);
      params.delete('action');
      const nextSearch = params.toString();
      navigate(
        { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' },
        { replace: true }
      );
    }
  }, [loading, location.search, location.pathname, location.key, meetings, navigate]);

  // Service worker message listener (notification click fallback & pushsubscriptionchange)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; meetingId?: string; url?: string } | null;
      if (!data) return;

      if (data.type === 'NAVIGATE_MEETING' && data.meetingId) {
        const match = meetings.find((m) => m.id === data.meetingId);
        if (match) setSelectedMeeting(match);
      } else if (data.type === 'PUSH_SUBSCRIPTION_CHANGED' && user) {
        void pushNotificationService.subscribeCurrentDevice(user.id).catch(() => undefined);
      }
    };

    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [meetings, user]);

  // Multi-interval foreground reminder polling every 30s
  useEffect(() => {
    if (!user || !profile || meetings.length === 0) return;

    const intervals =
      notificationPreferences?.reminderIntervals ?? DEFAULT_PUSH_INTERVALS;
    const pushAllowed =
      Boolean(profile.browserNotificationsEnabled) ||
      Boolean(notificationPreferences?.pushEnabled);

    const evaluateReminders = () => {
      const due = checkAndDispatchDueReminders(
        meetings,
        pushAllowed,
        intervals,
        profile.timezone || 'UTC'
      );
      if (due.length > 0) {
        setActiveReminderAlert(due[0]);
      }
    };

    evaluateReminders();
    const timer = window.setInterval(evaluateReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [user, profile, notificationPreferences, meetings]);

  const createMeeting = useCallback(
    async (input: MeetingFormInput) => {
      if (!user) throw new Error('Not authenticated.');
      const created = await meetingService.createMeeting(user.id, input);
      setMeetings((prev) => [...prev, created]);
      return created;
    },
    [user]
  );

  const updateMeeting = useCallback(
    async (id: string, updates: Partial<MeetingFormInput>) => {
      if (!user) throw new Error('Not authenticated.');
      const updated = await meetingService.updateMeeting(user.id, id, updates);
      setMeetings((prev) => prev.map((m) => (m.id === id ? updated : m)));
      setSelectedMeeting((prev) => (prev?.id === id ? updated : prev));
      return updated;
    },
    [user]
  );

  const deleteMeeting = useCallback(
    async (id: string) => {
      if (!user) throw new Error('Not authenticated.');
      await meetingService.deleteMeeting(user.id, id);
      setMeetings((prev) => prev.filter((m) => m.id !== id));
      setSelectedMeeting((prev) => (prev?.id === id ? null : prev));
    },
    [user]
  );

  const changeMeetingStatus = useCallback(
    async (id: string, status: MeetingStatus) => {
      return updateMeeting(id, { status });
    },
    [updateMeeting]
  );

  const completeMeetingWithOutcome = useCallback(
    async (meeting: Meeting, outcomeNotes?: string) => {
      const trimmedOutcome = outcomeNotes?.trim();
      let nextNotes = meeting.notes;
      if (trimmedOutcome) {
        const stampedOutcome = `Outcome (${new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        })}): ${trimmedOutcome}`;
        nextNotes = meeting.notes.trim()
          ? `${meeting.notes.trim()}\n\n${stampedOutcome}`
          : stampedOutcome;
      }
      return updateMeeting(meeting.id, {
        status: 'Completed',
        notes: nextNotes,
      });
    },
    [updateMeeting]
  );

  const saveProfile = useCallback(
    async (nextProfile: UserProfile) => {
      const saved = await meetingService.updateProfile(nextProfile);
      setProfile(saved);
      if (notificationPreferences) {
        void pushNotificationService
          .syncAllUpcomingMeetings(
            meetings,
            notificationPreferences.reminderIntervals,
            saved.timezone || 'UTC'
          )
          .catch(() => undefined);
      }
      return saved;
    },
    [meetings, notificationPreferences]
  );

  const saveNotificationPreferences = useCallback(
    async (nextPrefs: NotificationPreferences) => {
      const saved = await pushNotificationService.savePreferences(nextPrefs);
      setNotificationPreferences(saved);
      await pushNotificationService
        .syncAllUpcomingMeetings(
          meetings,
          saved.reminderIntervals,
          profile?.timezone || 'UTC'
        )
        .catch(() => undefined);
      return saved;
    },
    [meetings, profile?.timezone]
  );

  const resetLocalSampleData = useCallback(() => {
    if (!user) return;
    const seeded = meetingService.resetLocalSampleMeetings(user.id);
    if (seeded.length > 0) {
      setMeetings(seeded);
      setSelectedMeeting(null);
    }
  }, [user]);

  const openCreateModal = useCallback((defaults?: Omit<ModalOptions, 'meeting'>) => {
    setModalOptions({ meeting: null, ...defaults });
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((meeting: Meeting) => {
    setModalOptions({ meeting });
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setModalOptions({});
  }, []);

  const openCompleteModal = useCallback((meeting: Meeting) => {
    setCompletionTarget(meeting);
  }, []);

  const closeCompleteModal = useCallback(() => {
    setCompletionTarget(null);
  }, []);

  const dismissReminderAlert = useCallback(() => {
    setActiveReminderAlert(null);
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        meetings,
        profile,
        notificationPreferences,
        loading,
        error,
        activeReminderAlert,
        dismissReminderAlert,
        refreshData,
        createMeeting,
        updateMeeting,
        deleteMeeting,
        changeMeetingStatus,
        completeMeetingWithOutcome,
        saveProfile,
        saveNotificationPreferences,
        resetLocalSampleData,
        modalOpen,
        modalOptions,
        openCreateModal,
        openEditModal,
        closeModal,
        selectedMeeting,
        setSelectedMeeting,
        completionTarget,
        openCompleteModal,
        closeCompleteModal,
        commandPaletteOpen,
        setCommandPaletteOpen,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
