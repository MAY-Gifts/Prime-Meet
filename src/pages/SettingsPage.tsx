import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Globe,
  Info,
  KeyRound,
  Laptop,
  Link2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import schemaSql from '../../supabase/schema.sql?raw';
import { PrimeMeetLogo } from '../components/brand/PrimeMeetLogo';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { IosInstallModal } from '../components/pwa/IosInstallModal';
import { VapidSetupCard } from '../components/settings/VapidSetupCard';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemePreference } from '../context/ThemeContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { DEFAULT_PROFILE_AVATAR } from '../data/sampleData';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  isPushSupported,
  pushNotificationService,
} from '../services/pushNotificationService';
import {
  getNotificationPermission,
  requestNotificationPermission,
  type BrowserNotificationPermission,
} from '../services/reminderService';
import {
  DURATION_OPTIONS,
  REMINDER_OPTIONS,
  type DefaultDurationMinutes,
  type NotificationDeliveryLog,
  type PushSubscriptionRecord,
  type ReminderMinutes,
  type WeekStartsOn,
} from '../types/meeting';
import {
  exportMeetingsToJson,
  sanitizeAvatarUrl,
  toLocalDateString,
  validatePasswordStrength,
} from '../utils/meetingUtils';
import {
  DEFAULT_PUSH_INTERVALS,
  PUSH_INTERVAL_OPTIONS,
  type PushReminderInterval,
} from '../utils/pushScheduling';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

async function resizeAvatarImage(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image file must be 5 MB or smaller.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected image file.'));
      el.src = objectUrl;
    });

    const targetSize = 256;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is unavailable in this browser.');
    }

    const minSide = Math.min(img.naturalWidth || targetSize, img.naturalHeight || targetSize);
    const sx = Math.max(0, ((img.naturalWidth || targetSize) - minSide) / 2);
    const sy = Math.max(0, ((img.naturalHeight || targetSize) - minSide) / 2);
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const COMMON_TIMEZONES = [
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

export function SettingsPage() {
  const { user, resetPassword, updatePassword, signOut, signOutAllSessions } = useAuth();
  const { preference: themePref, setPreference: setThemePref } = useTheme();
  const {
    meetings,
    profile,
    notificationPreferences,
    saveProfile,
    saveNotificationPreferences,
    resetLocalSampleData,
  } = useWorkspace();
  const navigate = useNavigate();

  const {
    isInstalled,
    canNativeInstall,
    isIosSafari,
    platformLabel,
    iosGuideOpen,
    setIosGuideOpen,
    promptInstall,
  } = usePWAInstall();

  // Profile & Scheduling preferences
  const [fullName, setFullName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(DEFAULT_PROFILE_AVATAR);
  const [showUrlEditor, setShowUrlEditor] = useState(false);
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [timezone, setTimezone] = useState('UTC');
  const [defaultReminderMinutes, setDefaultReminderMinutes] = useState<ReminderMinutes>(15);
  const [defaultDurationMinutes, setDefaultDurationMinutes] =
    useState<DefaultDurationMinutes>(45);
  const [weekStartsOn, setWeekStartsOn] = useState<WeekStartsOn>(1);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState(true);
  const [emailRemindersEnabled, setEmailRemindersEnabled] = useState(false);

  // Web Push & multi-interval state
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushIntervals, setPushIntervals] = useState<PushReminderInterval[]>(DEFAULT_PUSH_INTERVALS);
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionRecord[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<NotificationDeliveryLog[]>([]);
  const [loadingPushSubs, setLoadingPushSubs] = useState(false);
  const [pushAction, setPushAction] = useState<
    'idle' | 'subscribing' | 'disabling' | 'testing' | 'removing' | 'deactivating' | 'cleaning'
  >('idle');
  const [removingSubId, setRemovingSubId] = useState<string | null>(null);
  const [deactivatingSubId, setDeactivatingSubId] = useState<string | null>(null);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [pushErrorMsg, setPushErrorMsg] = useState<string | null>(null);
  const pushBusy = pushAction !== 'idle';

  const [permission, setPermission] = useState<BrowserNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Security & Password update state
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [securityMessage, setSecurityMessage] = useState<string | null>(null);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [confirmGlobalSignOut, setConfirmGlobalSignOut] = useState(false);
  const [signingOutGlobal, setSigningOutGlobal] = useState(false);

  // Backup & Schema helpers
  const [schemaCopied, setSchemaCopied] = useState(false);
  const [showSchemaPreview, setShowSchemaPreview] = useState(false);
  const [confirmResetSample, setConfirmResetSample] = useState(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setRoleTitle(profile.roleTitle);
    setAvatarUrl(profile.avatarUrl);
    setAvatarFailed(false);
    setTimezone(profile.timezone);
    setDefaultReminderMinutes(profile.defaultReminderMinutes);
    setDefaultDurationMinutes(profile.defaultDurationMinutes ?? 45);
    setWeekStartsOn(profile.weekStartsOn ?? 1);
    setBrowserNotificationsEnabled(profile.browserNotificationsEnabled);
    setEmailRemindersEnabled(profile.emailRemindersEnabled);
  }, [profile]);

  useEffect(() => {
    if (!notificationPreferences) return;
    setPushEnabled(notificationPreferences.pushEnabled);
    setPushIntervals(notificationPreferences.reminderIntervals);
  }, [notificationPreferences]);

  const loadPushDetails = useCallback(async () => {
    if (!user) return;
    setLoadingPushSubs(true);
    try {
      const [subs, logs] = await Promise.all([
        pushNotificationService.listSubscriptions(user.id),
        pushNotificationService.listDeliveryLogs(user.id),
      ]);
      setSubscriptions(subs);
      setDeliveryLogs(logs);
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Unable to load registered push subscriptions.'
      );
    } finally {
      setLoadingPushSubs(false);
    }
  }, [user]);

  useEffect(() => {
    void loadPushDetails();
  }, [loadPushDetails]);

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  const passwordCheck = validatePasswordStrength(newPassword);
  const pushSupported = isPushSupported();

  const togglePushInterval = (val: PushReminderInterval) => {
    setPushIntervals((prev) =>
      prev.includes(val)
        ? prev.filter((item) => item !== val)
        : [...prev, val].sort((a, b) => b - a)
    );
  };

  const persistAvatarChange = async (nextAvatarUrl: string | null, notice: string) => {
    if (!profile) return;
    setSaveError(null);
    setSaveMessage(null);
    setAvatarBusy(true);
    try {
      const saved = await saveProfile({
        ...profile,
        fullName: fullName.trim() || profile.fullName,
        roleTitle: roleTitle.trim() || profile.roleTitle || 'Solutions Architect',
        timezone,
        defaultReminderMinutes,
        defaultDurationMinutes,
        weekStartsOn,
        browserNotificationsEnabled,
        emailRemindersEnabled,
        avatarUrl: nextAvatarUrl,
      });
      setAvatarUrl(saved.avatarUrl);
      setAvatarFailed(false);
      setSaveMessage(notice);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to update profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaveError(null);
    setSaveMessage(null);
    setAvatarBusy(true);
    try {
      const dataUrl = await resizeAvatarImage(file);
      await persistAvatarChange(dataUrl, 'Profile picture updated.');
      setShowUrlEditor(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to process image.');
      setAvatarBusy(false);
    }
  };

  const handleApplyAvatarUrl = async () => {
    const safe = sanitizeAvatarUrl(avatarUrlInput);
    if (!safe) {
      setSaveError('Enter a valid image URL starting with https:// or http://.');
      return;
    }
    await persistAvatarChange(safe, 'Profile picture updated.');
    setAvatarUrlInput('');
    setShowUrlEditor(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !user) return;
    setSaveError(null);
    setSaveMessage(null);

    if (!fullName.trim()) {
      setSaveError('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      await Promise.all([
        saveProfile({
          ...profile,
          fullName: fullName.trim(),
          roleTitle: roleTitle.trim() || 'Solutions Architect',
          timezone,
          defaultReminderMinutes,
          defaultDurationMinutes,
          weekStartsOn,
          browserNotificationsEnabled,
          emailRemindersEnabled,
          avatarUrl,
        }),
        saveNotificationPreferences({
          userId: user.id,
          pushEnabled,
          emailEnabled: emailRemindersEnabled,
          reminderIntervals: pushIntervals,
          quietHoursEnabled: notificationPreferences?.quietHoursEnabled ?? false,
          quietHoursStart: notificationPreferences?.quietHoursStart ?? null,
          quietHoursEnd: notificationPreferences?.quietHoursEnd ?? null,
        }),
      ]);
      setSaveMessage('Workspace & notification preferences saved successfully.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubscribeDevice = async () => {
    if (!user) return;
    setPushAction('subscribing');
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      const result = await pushNotificationService.subscribeCurrentDevice(user.id);
      setPermission(getNotificationPermission());
      setPushEnabled(true);
      setBrowserNotificationsEnabled(true);
      await saveNotificationPreferences({
        userId: user.id,
        pushEnabled: true,
        emailEnabled: emailRemindersEnabled,
        reminderIntervals: pushIntervals,
        quietHoursEnabled: notificationPreferences?.quietHoursEnabled ?? false,
        quietHoursStart: notificationPreferences?.quietHoursStart ?? null,
        quietHoursEnd: notificationPreferences?.quietHoursEnd ?? null,
      });
      await loadPushDetails();
      setPushStatusMsg(
        `Registered ${result.deviceLabel} for encrypted Web Push alerts.`
      );
    } catch (err) {
      setPermission(getNotificationPermission());
      setPushErrorMsg(err instanceof Error ? err.message : 'Unable to subscribe this device.');
    } finally {
      setPushAction('idle');
    }
  };

  const handleDisablePushNotifications = async () => {
    if (!user || !profile) return;
    setPushAction('disabling');
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      await pushNotificationService.disablePushNotifications(user.id);
      setPushEnabled(false);
      setBrowserNotificationsEnabled(false);
      await Promise.all([
        saveNotificationPreferences({
          userId: user.id,
          pushEnabled: false,
          emailEnabled: emailRemindersEnabled,
          reminderIntervals: pushIntervals,
          quietHoursEnabled: notificationPreferences?.quietHoursEnabled ?? false,
          quietHoursStart: notificationPreferences?.quietHoursStart ?? null,
          quietHoursEnd: notificationPreferences?.quietHoursEnd ?? null,
        }),
        saveProfile({
          ...profile,
          fullName: fullName.trim() || profile.fullName,
          roleTitle: roleTitle.trim() || profile.roleTitle || 'Solutions Architect',
          timezone,
          defaultReminderMinutes,
          defaultDurationMinutes,
          weekStartsOn,
          browserNotificationsEnabled: false,
          emailRemindersEnabled,
          avatarUrl,
        }),
      ]);
      await loadPushDetails();
      setPushStatusMsg('Push notifications disabled and active devices deactivated.');
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Unable to deactivate push subscriptions.'
      );
    } finally {
      setPushAction('idle');
    }
  };

  const handleDeactivateSubscription = async (subId?: string, endpoint?: string) => {
    if (!user) return;
    setPushAction('deactivating');
    setDeactivatingSubId(subId ?? null);
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      await pushNotificationService.deactivateDevice(user.id, subId, endpoint);
      await loadPushDetails();
      setPushStatusMsg('Device subscription deactivated (retained in history as inactive).');
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Unable to deactivate device subscription.'
      );
    } finally {
      setDeactivatingSubId(null);
      setPushAction('idle');
    }
  };

  const handleRemoveSubscription = async (subId?: string, endpoint?: string) => {
    if (!user) return;
    setPushAction('removing');
    setRemovingSubId(subId ?? null);
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      await pushNotificationService.unsubscribeDevice(user.id, subId, endpoint);
      await loadPushDetails();
      setPushStatusMsg('Device push subscription permanently removed.');
    } catch (err) {
      setPushErrorMsg(err instanceof Error ? err.message : 'Unable to remove device subscription.');
    } finally {
      setRemovingSubId(null);
      setPushAction('idle');
    }
  };

  const handleCleanupInactive = async () => {
    if (!user) return;
    setPushAction('cleaning');
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      const removedCount = await pushNotificationService.cleanupInactiveSubscriptions(user.id);
      await loadPushDetails();
      setPushStatusMsg(
        removedCount > 0
          ? `Cleaned up ${removedCount} inactive push subscription${removedCount === 1 ? '' : 's'}.`
          : 'No inactive push subscriptions found to clean up.'
      );
    } catch (err) {
      setPushErrorMsg(
        err instanceof Error ? err.message : 'Unable to clean up inactive subscriptions.'
      );
    } finally {
      setPushAction('idle');
    }
  };

  const handleEnableBrowserNotifications = async () => {
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      setBrowserNotificationsEnabled(true);
      setPushEnabled(true);
      if (user) {
        await handleSubscribeDevice();
      }
    } else if (result === 'denied') {
      setPushErrorMsg(
        'Notifications are blocked in your browser site settings. Open site permissions in your browser address bar, set Notifications to Allow, and try again.'
      );
    } else if (result === 'unsupported') {
      setPushErrorMsg('Web Notifications are not supported in this browser.');
    }
  };

  const handleSendTestNotification = async () => {
    setPushAction('testing');
    setPushErrorMsg(null);
    setPushStatusMsg(null);
    try {
      const outcome = await pushNotificationService.sendTestNotification(meetings[0]);
      setPushStatusMsg(outcome.message);
      await loadPushDetails();
    } catch (err) {
      setPushErrorMsg(err instanceof Error ? err.message : 'Unable to trigger test notification.');
    } finally {
      setPushAction('idle');
    }
  };

  const handleInstallClick = async () => {
    setInstallNotice(null);
    const outcome = await promptInstall();
    if (outcome === 'unavailable') {
      setInstallNotice(
        'Open this site in Chrome, Edge, or Safari and use your browser menu ("Install PrimeMeet" or "Add to Home Screen").'
      );
    } else if (outcome === 'accepted') {
      setInstallNotice('PrimeMeet installation started.');
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    setSecurityMessage(null);

    if (!passwordCheck.valid) {
      setSecurityError(passwordCheck.error || 'Password does not meet security requirements.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSecurityError('Passwords do not match.');
      return;
    }

    setUpdatingPassword(true);
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmNewPassword('');
      setSecurityMessage('Password updated successfully.');
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setUpdatingPassword(false);
    }
  };

  const handlePasswordRecovery = async () => {
    const email = profile?.email || user?.email;
    if (!email) return;
    setSecurityError(null);
    setSecurityMessage(null);
    try {
      await resetPassword(email);
      setSecurityMessage(`Password reset instructions sent to ${email}.`);
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to send reset email.');
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const handleSignOutAll = async () => {
    setSigningOutGlobal(true);
    try {
      await signOutAllSessions();
      setConfirmGlobalSignOut(false);
      navigate('/login');
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Unable to revoke all sessions.');
      setConfirmGlobalSignOut(false);
    } finally {
      setSigningOutGlobal(false);
    }
  };

  const handleExportJson = () => {
    const json = exportMeetingsToJson(meetings);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `primemeet-backup-${toLocalDateString(new Date())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStorageNotice(`Exported ${meetings.length} meetings to JSON backup.`);
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setSchemaCopied(true);
      window.setTimeout(() => setSchemaCopied(false), 2400);
    } catch {
      setShowSchemaPreview(true);
    }
  };

  const handleResetLocalSample = () => {
    resetLocalSampleData();
    setConfirmResetSample(false);
    setStorageNotice('Restored sample presales meetings in local workspace.');
  };

  const themeOptions: Array<{ value: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  return (
    <div className="pm-animate-in mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings, Notifications &amp; App Setup
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Customize appearance, PWA installation, multi-interval native push reminders, security, and backups.
        </p>
      </div>

      {/* Appearance & App Installation */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="glass-panel rounded-2xl p-6">
          <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
            <Palette className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Appearance
            </h3>
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Choose light mode, dark mode, or follow your operating system theme.
          </p>
          <div
            role="radiogroup"
            aria-label="Theme preference"
            className="mt-4 grid grid-cols-3 gap-2"
          >
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = themePref === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setThemePref(opt.value)}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200/80 bg-white/75 text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="glass-panel rounded-2xl p-6">
          <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
            <Smartphone className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Install App (PWA)
            </h3>
          </div>

          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Platform</span>
              <span className="font-semibold text-slate-900 dark:text-white">{platformLabel}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">App Mode</span>
              <span
                className={`font-semibold ${
                  isInstalled
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {isInstalled ? 'Installed (Standalone)' : 'Browser Tab'}
              </span>
            </div>

            {!isInstalled && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="mt-1 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                <Download className="h-4 w-4" />
                <span>
                  {canNativeInstall
                    ? `Install PrimeMeet on ${platformLabel}`
                    : isIosSafari
                      ? 'Show iPhone / iPad Install Steps'
                      : 'Install App'}
                </span>
              </button>
            )}

            {installNotice && (
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {installNotice}
              </p>
            )}
          </div>
        </section>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {saveError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
          >
            {saveError}
          </div>
        )}

        {saveMessage && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>{saveMessage}</span>
          </div>
        )}

        {/* Native Web Push & Multi-Interval Reminder Preferences */}
        <section className="glass-panel rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Native Push Notifications &amp; Reminder Schedule
              </h3>
            </div>
            <span
              className={`font-mono text-[11px] font-semibold ${
                permission === 'granted'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : permission === 'denied'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {permission === 'granted' && 'Permission Granted'}
              {permission === 'default' && 'Permission Pending'}
              {permission === 'denied' && 'Permission Blocked'}
              {permission === 'unsupported' && 'Unsupported'}
            </span>
          </div>

          <div className="mt-5 space-y-5">
            {/* Value-first permission onboarding callout */}
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/75 p-4 dark:border-indigo-500/25 dark:bg-indigo-950/40">
              <p className="font-display text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                Never miss a client session — even when PrimeMeet is closed
              </p>
              <p className="mt-1 text-xs leading-relaxed text-indigo-900/80 dark:text-indigo-200/80">
                Enable native device notifications to receive lock-screen and desktop alerts ahead of scheduled meetings with one-tap access to meeting details.
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {permission !== 'granted' ? (
                  <button
                    type="button"
                    disabled={pushBusy || !pushSupported}
                    onClick={() => void handleEnableBrowserNotifications()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>{pushBusy ? 'Enabling...' : 'Enable Device Push Alerts'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleSubscribeDevice()}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                    >
                      <Laptop className="h-3.5 w-3.5" />
                      <span>
                        {pushAction === 'subscribing' ? 'Registering...' : 'Register This Device'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleSendTestNotification()}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-indigo-300/80 bg-white/85 px-3.5 py-2 text-xs font-semibold text-indigo-800 transition-colors hover:bg-white disabled:opacity-50 dark:border-indigo-500/40 dark:bg-slate-900/75 dark:text-indigo-200"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      <span>
                        {pushAction === 'testing' ? 'Sending Test...' : 'Send Test Notification'}
                      </span>
                    </button>
                  </>
                )}
                {(pushEnabled || subscriptions.length > 0) && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleDisablePushNotifications()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-red-200 bg-white/85 px-3.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:bg-slate-900/75 dark:text-red-300 dark:hover:bg-red-950/40"
                  >
                    <span>
                      {pushAction === 'disabling'
                        ? 'Disabling...'
                        : 'Disable Push Notifications'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <VapidSetupCard />

            {pushErrorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
              >
                {pushErrorMsg}
              </div>
            )}

            {pushStatusMsg && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {pushStatusMsg}
              </div>
            )}

            <label className="flex items-start justify-between gap-4">
              <div>
                <span className="block text-sm font-medium text-slate-900 dark:text-white">
                  Enable meeting push &amp; browser alerts
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                  Master switch controlling scheduled native push notifications. Turning this off unsubscribes this device and removes saved push subscriptions.
                </span>
              </div>
              <input
                type="checkbox"
                disabled={pushBusy}
                checked={pushEnabled && browserNotificationsEnabled}
                onChange={(e) => {
                  if (e.target.checked) {
                    setPushEnabled(true);
                    setBrowserNotificationsEnabled(true);
                  } else {
                    void handleDisablePushNotifications();
                  }
                }}
                className="mt-1 h-5 w-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
            </label>

            {/* Multi-interval reminder selector */}
            <div className="border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Default Push Reminder Intervals
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Select one or more lead times before each meeting starts.
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PUSH_INTERVAL_OPTIONS.map((opt) => {
                  const active = pushIntervals.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => togglePushInterval(opt.value)}
                      className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                          : 'border-slate-200/80 bg-white/75 text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Registered Devices */}
            <div className="border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Registered Push Devices ({subscriptions.length})
                </p>
                <div className="flex items-center gap-3">
                  {loadingPushSubs && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Loading subscriptions...
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleCleanupInactive()}
                    className="text-[11px] font-medium text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {pushAction === 'cleaning' ? 'Cleaning...' : 'Clean up inactive'}
                  </button>
                </div>
              </div>

              {subscriptions.length > 0 ? (
                <ul className="mt-2.5 divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white/60 dark:divide-slate-700/60 dark:border-slate-700/70 dark:bg-slate-900/50">
                  {subscriptions.map((sub) => (
                    <li
                      key={sub.id}
                      className="flex flex-col gap-2 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium text-slate-900 dark:text-white">
                            {sub.deviceLabel}
                          </p>
                          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {sub.platform || 'web'}
                          </span>
                          {sub.isCurrentDevice && (
                            <span className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                              This device
                            </span>
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {sub.endpoint.slice(0, 52)}...
                        </p>
                        {sub.lastUsedAt && (
                          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                            Last active {new Date(sub.lastUsedAt).toLocaleString()}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={() => void handleDeactivateSubscription(sub.id, sub.endpoint)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {deactivatingSubId === sub.id ? 'Deactivating...' : 'Deactivate'}
                        </button>
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={() => void handleRemoveSubscription(sub.id, sub.endpoint)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/50"
                        >
                          {removingSubId === sub.id ? 'Removing...' : 'Remove'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                !loadingPushSubs && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    No active Web Push subscriptions saved for your account.
                  </p>
                )
              )}
            </div>

            {/* Recent Delivery Logs */}
            {deliveryLogs.length > 0 && (
              <div className="border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Recent Push Delivery Logs
                </p>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {deliveryLogs.slice(0, 5).map((log) => (
                    <li
                      key={log.id}
                      className="flex items-center justify-between rounded-lg bg-slate-100/70 px-3 py-1.5 dark:bg-slate-800/60"
                    >
                      <span
                        className={`font-semibold uppercase ${
                          log.status === 'sent'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.status === 'expired'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {log.status}
                        {log.httpStatus ? ` (${log.httpStatus})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        {new Date(log.deliveredAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <label className="flex items-start justify-between gap-4 border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
              <div>
                <span className="block text-sm font-medium text-slate-900 dark:text-white">
                  Background email reminders
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                  Opt in to email reminders dispatched by the Supabase Edge Function (
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    send-due-reminders
                  </code>
                  ).
                </span>
              </div>
              <input
                type="checkbox"
                checked={emailRemindersEnabled}
                onChange={(e) => setEmailRemindersEnabled(e.target.checked)}
                className="mt-1 h-5 w-5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
          </div>
        </section>

        {/* User Profile */}
        <section className="glass-panel rounded-2xl p-6">
          <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
            <User className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              User Profile
            </h3>
          </div>

          <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {!avatarFailed && sanitizeAvatarUrl(avatarUrl) ? (
                <img
                  src={sanitizeAvatarUrl(avatarUrl) || undefined}
                  alt={fullName || 'User profile'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-16 w-16 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-200 font-display text-base font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                  {(fullName || user?.fullName || 'EV')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase())
                    .join('') || 'EV'}
                </div>
              )}
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {profile?.email || user?.email}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, or WebP · automatically cropped &amp; optimized
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Upload profile picture"
                onChange={handleAvatarFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <Camera className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>{avatarBusy ? 'Updating...' : 'Upload photo'}</span>
              </button>

              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => setShowUrlEditor((prev) => !prev)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <Link2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>Image URL</span>
              </button>

              {avatarUrl && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => persistAvatarChange('', 'Profile picture removed.')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}

              {avatarUrl !== DEFAULT_PROFILE_AVATAR && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() =>
                    persistAvatarChange(DEFAULT_PROFILE_AVATAR, 'Default profile photo restored.')
                  }
                  className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Reset default
                </button>
              )}
            </div>
          </div>

          {showUrlEditor && (
            <div className="mt-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:flex-row sm:items-center dark:border-slate-700 dark:bg-slate-800/60">
              <input
                type="url"
                value={avatarUrlInput}
                onChange={(e) => setAvatarUrlInput(e.target.value)}
                placeholder="https://example.com/your-photo.jpg"
                aria-label="Profile picture URL"
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={avatarBusy || !avatarUrlInput.trim()}
                  onClick={handleApplyAvatarUrl}
                  className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600"
                >
                  Apply URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUrlEditor(false);
                    setAvatarUrlInput('');
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-fullname"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Full name
              </label>
              <input
                id="settings-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="settings-role"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Role / Title
              </label>
              <input
                id="settings-role"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              />
            </div>
          </div>
        </section>

        {/* Scheduling & Calendar Defaults */}
        <section className="glass-panel rounded-2xl p-6">
          <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
            <Globe className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Scheduling &amp; Calendar Defaults
            </h3>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-timezone"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Working timezone
              </label>
              <select
                id="settings-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-reminder"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Default email reminder lead time
              </label>
              <select
                id="settings-reminder"
                value={defaultReminderMinutes}
                onChange={(e) => setDefaultReminderMinutes(Number(e.target.value) as ReminderMinutes)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-duration"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Default meeting duration
              </label>
              <select
                id="settings-duration"
                value={defaultDurationMinutes}
                onChange={(e) =>
                  setDefaultDurationMinutes(Number(e.target.value) as DefaultDurationMinutes)
                }
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-weekstart"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Calendar week starts on
              </label>
              <select
                id="settings-weekstart"
                value={weekStartsOn}
                onChange={(e) => setWeekStartsOn(Number(e.target.value) as WeekStartsOn)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </div>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] whitespace-nowrap rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </form>

      {/* Password & Session Security */}
      <section className="glass-panel rounded-2xl p-6">
        <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
          <ShieldCheck className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Account Security &amp; Sessions
          </h3>
        </div>

        <div className="mt-5 space-y-5">
          {securityError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
            >
              {securityError}
            </div>
          )}

          {securityMessage && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{securityMessage}</span>
            </div>
          )}

          <form onSubmit={handleUpdatePassword} noValidate className="space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              <p className="text-sm font-medium text-slate-900 dark:text-white">Change password</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-new-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  New password
                </label>
                <input
                  id="settings-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-confirm-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Confirm new password
                </label>
                <input
                  id="settings-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white/85 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/75 dark:text-white"
                />
              </div>
            </div>

            {newPassword.length > 0 && (
              <ul className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                {[
                  { ok: passwordCheck.checks.minLength, label: '8+ characters' },
                  { ok: passwordCheck.checks.hasUpper, label: 'Uppercase' },
                  { ok: passwordCheck.checks.hasLower, label: 'Lowercase' },
                  { ok: passwordCheck.checks.hasNumber, label: 'Number' },
                ].map((item) => (
                  <li
                    key={item.label}
                    className={`flex items-center gap-1 ${
                      item.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Check className={`h-3 w-3 ${item.ok ? 'opacity-100' : 'opacity-30'}`} />
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={updatingPassword || !newPassword}
                className="min-h-[40px] rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                {updatingPassword ? 'Updating...' : 'Update password'}
              </button>
              <button
                type="button"
                onClick={handlePasswordRecovery}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                Send reset link via email
              </button>
            </div>
          </form>

          {/* Session Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-white">Active sessions</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign out from this browser or revoke all active sessions across devices.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmGlobalSignOut(true)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                Sign out all devices
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:bg-slate-800/80 dark:text-red-400"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Data Backup & Storage */}
      <section className="glass-panel rounded-2xl p-6">
        <div className="flex items-center gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
          <Database className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Data Backup &amp; Database Schema
          </h3>
        </div>

        <div className="mt-4 space-y-4">
          {storageNotice && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              {storageNotice}
            </div>
          )}

          <div className="flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-center">
            <div>
              <p className="font-medium text-slate-900 dark:text-white">Storage backend</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSupabaseConfigured
                  ? 'Connected to live Supabase Auth and PostgreSQL with Row Level Security.'
                  : 'Running in local browser storage mode until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.'}
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
              {isSupabaseConfigured ? 'Supabase PostgreSQL' : 'Local Preview'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-200/70 pt-4 dark:border-slate-700/70">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span>Export Meetings (JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
            >
              {schemaCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <span>{schemaCopied ? 'SQL Schema Copied' : 'Copy Supabase SQL Schema'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSchemaPreview((prev) => !prev)}
              className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white"
            >
              {showSchemaPreview ? 'Hide SQL' : 'View SQL'}
            </button>

            {!isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => setConfirmResetSample(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>Restore Sample Meetings</span>
              </button>
            )}
          </div>

          {showSchemaPreview && (
            <pre className="max-h-64 overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{schemaSql}</code>
            </pre>
          )}
        </div>
      </section>

      {/* About PrimeMeet — KOASTA Technologies */}
      <section aria-labelledby="settings-about-title" className="glass-panel rounded-2xl p-6">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-4 dark:border-slate-700/70">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h3 id="settings-about-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
              About PrimeMeet
            </h3>
          </div>
          <PrimeMeetLogo variant="mark" size="sm" />
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Product Name</dt>
            <dd className="mt-1 font-display font-semibold text-slate-900 dark:text-white">PrimeMeet</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Developer</dt>
            <dd className="mt-1 font-medium text-slate-900 dark:text-white">KOASTA Technologies</dd>
          </div>

          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Description</dt>
            <dd className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
              Your professional meeting management companion — cross-platform PWA with native Web Push reminders, calendar scheduling, and client organization.
            </dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Product Attribution</dt>
            <dd className="mt-1 text-slate-700 dark:text-slate-300">A product of KOASTA Technologies.</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Version</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-white">
              2.0.0
            </dd>
          </div>
        </dl>
      </section>

      <IosInstallModal open={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />

      <ConfirmDialog
        open={confirmGlobalSignOut}
        title="Sign out from all devices"
        description="This will revoke all active sessions for your account across every browser and device."
        confirmLabel="Sign out everywhere"
        destructive
        busy={signingOutGlobal}
        onConfirm={handleSignOutAll}
        onCancel={() => setConfirmGlobalSignOut(false)}
      />

      <ConfirmDialog
        open={confirmResetSample}
        title="Restore sample meetings"
        description="Replace your current local preview meetings with the default presales sample schedule?"
        confirmLabel="Restore sample data"
        onConfirm={handleResetLocalSample}
        onCancel={() => setConfirmResetSample(false)}
      />
    </div>
  );
}
