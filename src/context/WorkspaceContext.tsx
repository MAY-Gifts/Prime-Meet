import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { meetingService } from '../services/meetingService';
import { checkAndDispatchDueReminders } from '../services/reminderService';
import type { Meeting, MeetingFormInput, MeetingStatus, UserProfile } from '../types/meeting';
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
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeReminderAlert, setActiveReminderAlert] = useState<Meeting | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<ModalOptions>({});
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [completionTarget, setCompletionTarget] = useState<Meeting | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const refreshData = useCallback(async () => {
    if (!user) {
      setMeetings([]);
      setProfile(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [loadedMeetings, loadedProfile] = await Promise.all([
        meetingService.listMeetings(user.id),
        meetingService.getProfile(user.id, user.email, user.fullName),
      ]);
      setMeetings(loadedMeetings);
      setProfile(loadedProfile);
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

  // Reminder polling every 30s
  useEffect(() => {
    if (!user || !profile || meetings.length === 0) return;

    const evaluateReminders = () => {
      const due = checkAndDispatchDueReminders(
        meetings,
        profile.browserNotificationsEnabled
      );
      if (due.length > 0) {
        setActiveReminderAlert(due[0]);
      }
    };

    evaluateReminders();
    const timer = window.setInterval(evaluateReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [user, profile, meetings]);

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

  const saveProfile = useCallback(async (nextProfile: UserProfile) => {
    const saved = await meetingService.updateProfile(nextProfile);
    setProfile(saved);
    return saved;
  }, []);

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
