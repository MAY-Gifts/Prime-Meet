import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Globe,
  Info,
  KeyRound,
  Link2,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import schemaSql from '../../supabase/schema.sql?raw';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { DEFAULT_PROFILE_AVATAR } from '../data/sampleData';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  getNotificationPermission,
  requestNotificationPermission,
  type BrowserNotificationPermission,
} from '../services/reminderService';
import {
  DURATION_OPTIONS,
  REMINDER_OPTIONS,
  type DefaultDurationMinutes,
  type ReminderMinutes,
  type WeekStartsOn,
} from '../types/meeting';
import {
  exportMeetingsToJson,
  sanitizeAvatarUrl,
  toLocalDateString,
  validatePasswordStrength,
} from '../utils/meetingUtils';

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
  const { meetings, profile, saveProfile, resetLocalSampleData } = useWorkspace();
  const navigate = useNavigate();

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

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  const passwordCheck = validatePasswordStrength(newPassword);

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
    if (!profile) return;
    setSaveError(null);
    setSaveMessage(null);

    if (!fullName.trim()) {
      setSaveError('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      await saveProfile({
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
      });
      setSaveMessage('Workspace preferences saved successfully.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnableBrowserNotifications = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      setBrowserNotificationsEnabled(true);
      new window.Notification('PrimeMeet notifications enabled', {
        body: 'You will receive desktop reminders before scheduled client meetings.',
      });
    }
  };

  const handleSendTestNotification = () => {
    if (permission !== 'granted') return;
    new window.Notification('PrimeMeet test reminder', {
      body: 'Your meeting reminders are working properly.',
    });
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900">
          Settings & Security
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Manage your profile, scheduling defaults, notification channels, password security, and backups.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {saveError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {saveError}
          </div>
        )}

        {saveMessage && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{saveMessage}</span>
          </div>
        )}

        {/* User Profile */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
            <User className="h-4 w-4 text-slate-500" />
            <h3 className="font-display text-base font-semibold text-slate-900">User Profile</h3>
          </div>

          <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {!avatarFailed && sanitizeAvatarUrl(avatarUrl) ? (
                <img
                  src={sanitizeAvatarUrl(avatarUrl) || undefined}
                  alt={fullName || 'User profile'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-16 w-16 rounded-full border border-slate-200 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-200 font-display text-base font-semibold text-slate-700">
                  {(fullName || user?.fullName || 'EV')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase())
                    .join('') || 'EV'}
                </div>
              )}
              <div>
                <p className="text-sm font-medium text-slate-900">{profile?.email || user?.email}</p>
                <p className="text-xs text-slate-500">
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5 text-slate-500" />
                <span>{avatarBusy ? 'Updating...' : 'Upload photo'}</span>
              </button>

              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => setShowUrlEditor((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Link2 className="h-3.5 w-3.5 text-slate-500" />
                <span>Image URL</span>
              </button>

              {avatarUrl && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => persistAvatarChange('', 'Profile picture removed.')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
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
                  className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline"
                >
                  Reset default
                </button>
              )}
            </div>
          </div>

          {showUrlEditor && (
            <div className="mt-4 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center">
              <input
                type="url"
                value={avatarUrlInput}
                onChange={(e) => setAvatarUrlInput(e.target.value)}
                placeholder="https://example.com/your-photo.jpg"
                aria-label="Profile picture URL"
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={avatarBusy || !avatarUrlInput.trim()}
                  onClick={handleApplyAvatarUrl}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Apply URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUrlEditor(false);
                    setAvatarUrlInput('');
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-fullname" className="block text-xs font-medium text-slate-700">
                Full name
              </label>
              <input
                id="settings-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="settings-role" className="block text-xs font-medium text-slate-700">
                Role / Title
              </label>
              <input
                id="settings-role"
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Scheduling & Calendar Defaults */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
            <Globe className="h-4 w-4 text-slate-500" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Scheduling & Calendar Defaults
            </h3>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-timezone" className="block text-xs font-medium text-slate-700">
                Working timezone
              </label>
              <select
                id="settings-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="settings-reminder" className="block text-xs font-medium text-slate-700">
                Default reminder lead time
              </label>
              <select
                id="settings-reminder"
                value={defaultReminderMinutes}
                onChange={(e) => setDefaultReminderMinutes(Number(e.target.value) as ReminderMinutes)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="settings-duration" className="block text-xs font-medium text-slate-700">
                Default meeting duration
              </label>
              <select
                id="settings-duration"
                value={defaultDurationMinutes}
                onChange={(e) =>
                  setDefaultDurationMinutes(Number(e.target.value) as DefaultDurationMinutes)
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="settings-weekstart" className="block text-xs font-medium text-slate-700">
                Calendar week starts on
              </label>
              <select
                id="settings-weekstart"
                value={weekStartsOn}
                onChange={(e) => setWeekStartsOn(Number(e.target.value) as WeekStartsOn)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </div>
          </div>
        </section>

        {/* Notification Preferences */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
            <Bell className="h-4 w-4 text-slate-500" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Notification Preferences
            </h3>
          </div>

          <div className="mt-5 space-y-4">
            <label className="flex items-start justify-between gap-4">
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  Browser desktop notifications
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Trigger system notifications when a scheduled meeting reaches its reminder window.
                </span>
              </div>
              <input
                type="checkbox"
                checked={browserNotificationsEnabled}
                onChange={(e) => setBrowserNotificationsEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3">
              <div className="text-xs">
                <span className="font-medium text-slate-700">Browser permission status: </span>
                <span
                  className={
                    permission === 'granted'
                      ? 'font-semibold text-emerald-700'
                      : permission === 'denied'
                        ? 'font-semibold text-red-700'
                        : 'font-semibold text-amber-700'
                  }
                >
                  {permission === 'granted' && 'Granted'}
                  {permission === 'default' && 'Not requested yet'}
                  {permission === 'denied' && 'Blocked by browser'}
                  {permission === 'unsupported' && 'Not supported in this browser'}
                </span>
                {permission === 'denied' && (
                  <p className="mt-1 text-slate-500">
                    Re-enable notifications in your browser&apos;s site permissions panel for this URL.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {permission === 'default' && (
                  <button
                    type="button"
                    onClick={handleEnableBrowserNotifications}
                    className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Allow Notifications
                  </button>
                )}
                {permission === 'granted' && (
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Send Test Notification
                  </button>
                )}
              </div>
            </div>

            <label className="flex items-start justify-between gap-4 border-t border-slate-100 pt-4">
              <div>
                <span className="block text-sm font-medium text-slate-900">
                  Background email reminders
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  Opt in to email reminders dispatched by the Supabase Edge Function (
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">
                    send-due-reminders
                  </code>
                  ) when your browser is closed.
                </span>
              </div>
              <input
                type="checkbox"
                checked={emailRemindersEnabled}
                onChange={(e) => setEmailRemindersEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
            </label>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="whitespace-nowrap rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </form>

      {/* Password & Session Security */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <ShieldCheck className="h-4 w-4 text-slate-500" />
          <h3 className="font-display text-base font-semibold text-slate-900">
            Account Security & Sessions
          </h3>
        </div>

        <div className="mt-5 space-y-5">
          {securityError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              {securityError}
            </div>
          )}

          {securityMessage && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{securityMessage}</span>
            </div>
          )}

          {/* Inline Change Password Form */}
          <form onSubmit={handleUpdatePassword} noValidate className="space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              <p className="text-sm font-medium text-slate-900">Change password</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-new-password"
                  className="block text-xs font-medium text-slate-700"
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
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-confirm-password"
                  className="block text-xs font-medium text-slate-700"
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
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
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
                      item.ok ? 'text-emerald-700' : 'text-slate-500'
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
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                {updatingPassword ? 'Updating...' : 'Update password'}
              </button>
              <button
                type="button"
                onClick={handlePasswordRecovery}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Send reset link via email
              </button>
            </div>
          </form>

          {/* Session Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Active sessions</p>
              <p className="text-xs text-slate-500">
                Sign out from this browser or revoke all active sessions across devices.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmGlobalSignOut(true)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Sign out all devices
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Data Backup & Storage */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <Database className="h-4 w-4 text-slate-500" />
          <h3 className="font-display text-base font-semibold text-slate-900">
            Data Backup & Database Schema
          </h3>
        </div>

        <div className="mt-4 space-y-4">
          {storageNotice && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
            >
              {storageNotice}
            </div>
          )}

          <div className="flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-center">
            <div>
              <p className="font-medium text-slate-900">Storage backend</p>
              <p className="text-xs text-slate-500">
                {isSupabaseConfigured
                  ? 'Connected to live Supabase Auth and PostgreSQL with Row Level Security.'
                  : 'Running in local browser storage mode until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.'}
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-slate-700">
              {isSupabaseConfigured ? 'Supabase PostgreSQL' : 'Local Preview'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Export Meetings (JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {schemaCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>{schemaCopied ? 'SQL Schema Copied' : 'Copy Supabase SQL Schema'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSchemaPreview((prev) => !prev)}
              className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
            >
              {showSchemaPreview ? 'Hide SQL' : 'View SQL'}
            </button>

            {!isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => setConfirmResetSample(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                <span>Restore Sample Meetings</span>
              </button>
            )}
          </div>

          {showSchemaPreview && (
            <pre className="max-h-64 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{schemaSql}</code>
            </pre>
          )}
        </div>
      </section>

      {/* About PrimeMeet — KOASTA Technologies */}
      <section aria-labelledby="settings-about-title" className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <Info className="h-4 w-4 text-slate-500" />
          <h3 id="settings-about-title" className="font-display text-base font-semibold text-slate-900">
            About PrimeMeet
          </h3>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-500">Product Name</dt>
            <dd className="mt-1 font-display font-semibold text-slate-900">PrimeMeet</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500">Developer</dt>
            <dd className="mt-1 font-medium text-slate-900">KOASTA Technologies</dd>
          </div>

          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500">Description</dt>
            <dd className="mt-1 leading-relaxed text-slate-700">
              A personal meeting calendar and management application designed to simplify meeting scheduling, organization and reminders.
            </dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500">Product Attribution</dt>
            <dd className="mt-1 text-slate-700">A product of KOASTA Technologies.</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-500">Version</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-slate-900 tabular-nums">1.0.0</dd>
          </div>
        </dl>
      </section>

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
