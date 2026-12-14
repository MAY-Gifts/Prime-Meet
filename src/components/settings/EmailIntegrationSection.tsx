import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Unplug,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { isSupabaseConfigured } from '../../lib/supabase';
import { emailIntegrationService } from '../../services/emailIntegrationService';
import type {
  EmailConnectionStatus,
  EmailEncryptionProtocol,
  EmailIntegration,
  EmailIntegrationFormInput,
} from '../../types/meeting';
import { validateEmailIntegrationInput } from '../../utils/emailSecurity';
import { ConfirmDialog } from '../common/ConfirmDialog';

function getStatusBadge(status: EmailConnectionStatus) {
  switch (status) {
    case 'connected':
      return {
        label: 'Connected',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        dotClass: 'bg-emerald-500',
      };
    case 'testing':
      return {
        label: 'Testing',
        className: 'border-indigo-200 bg-indigo-50 text-indigo-700',
        dotClass: 'bg-indigo-500',
      };
    case 'error':
      return {
        label: 'Connection error',
        className: 'border-red-200 bg-red-50 text-red-700',
        dotClass: 'bg-red-500',
      };
    case 'disconnected':
      return {
        label: 'Disconnected',
        className: 'border-slate-200 bg-slate-100 text-slate-600',
        dotClass: 'bg-slate-400',
      };
    default:
      return {
        label: 'Not configured',
        className: 'border-amber-200 bg-amber-50 text-amber-700',
        dotClass: 'bg-amber-500',
      };
  }
}

const EMPTY_FORM: EmailIntegrationFormInput = {
  providerType: 'custom_smtp',
  senderName: '',
  senderEmail: '',
  smtpHost: '',
  smtpPort: 465,
  encryptionProtocol: 'SSL/TLS',
  smtpUsername: '',
  smtpPassword: '',
  isPrimary: true,
};

export function EmailIntegrationSection() {
  const { user } = useAuth();
  const { profile, refreshEmailIntegrations } = useWorkspace();

  const [integrations, setIntegrations] = useState<EmailIntegration[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<EmailIntegrationFormInput>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showPassword, setShowPassword] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<EmailIntegration | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const items = await emailIntegrationService.listIntegrations(user.id);
      setIntegrations(items);
      await refreshEmailIntegrations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load email configurations.');
    } finally {
      setLoading(false);
    }
  }, [user, refreshEmailIntegrations]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openAddForm = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      senderName: profile?.fullName || user?.fullName || '',
      senderEmail: profile?.email || user?.email || '',
      smtpUsername: profile?.email || user?.email || '',
      isPrimary: integrations.filter((i) => i.isActive).length === 0,
    });
    setFieldErrors({});
    setShowPassword(false);
    setError(null);
    setNotice(null);
    setFormOpen(true);
  };

  const openEditForm = (item: EmailIntegration) => {
    setEditingId(item.id);
    // Never populate saved passwords into the form input
    setForm({
      providerType: item.providerType,
      senderName: item.senderName,
      senderEmail: item.senderEmail,
      smtpHost: item.smtpHost,
      smtpPort: item.smtpPort,
      encryptionProtocol: item.encryptionProtocol,
      smtpUsername: item.smtpUsername,
      smtpPassword: '',
      isPrimary: item.isPrimary,
    });
    setFieldErrors({});
    setShowPassword(false);
    setError(null);
    setNotice(null);
    setFormOpen(true);
  };

  const handleProtocolChange = (protocol: EmailEncryptionProtocol) => {
    setForm((prev) => ({
      ...prev,
      encryptionProtocol: protocol,
      smtpPort: protocol === 'SSL/TLS' ? 465 : 587,
    }));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.encryptionProtocol;
      delete next.smtpPort;
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent, verifyAfterSave = false) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setNotice(null);

    const isEditingWithSavedSecret = Boolean(
      editingId && integrations.find((i) => i.id === editingId)?.hasPassword
    );
    const validation = validateEmailIntegrationInput(form, {
      requirePassword: !isEditingWithSavedSecret,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setSaving(true);
    try {
      const saved = await emailIntegrationService.saveIntegration(user.id, {
        ...form,
        integrationId: editingId || undefined,
      });

      setForm((prev) => ({ ...prev, smtpPassword: '' }));
      setFormOpen(false);
      setEditingId(null);

      if (verifyAfterSave) {
        setTestingId(saved.id);
        const testResult = await emailIntegrationService.testConnection(user.id, saved.id);
        setTestingId(null);
        await loadList();
        if (testResult.ok) {
          setNotice(
            `Saved and verified authenticated SMTP connection for ${saved.senderEmail}.`
          );
        } else {
          setError(testResult.error || 'Configuration saved, but SMTP verification failed.');
        }
      } else {
        await loadList();
        setNotice(`Saved email configuration for ${saved.senderEmail}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save email configuration.');
    } finally {
      setSaving(false);
      setTestingId(null);
    }
  };

  const handleTestExisting = async (item: EmailIntegration) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    setTestingId(item.id);
    try {
      const result = await emailIntegrationService.testConnection(user.id, item.id);
      await loadList();
      if (result.ok) {
        setNotice(`Authenticated SMTP connection verified for ${item.senderEmail}.`);
      } else {
        setError(result.error || 'SMTP verification failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify SMTP connection.');
      await loadList();
    } finally {
      setTestingId(null);
    }
  };

  const handleSetPrimary = async (item: EmailIntegration) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await emailIntegrationService.setPrimary(user.id, item.id);
      await loadList();
      setNotice(`${item.senderEmail} is now your primary outgoing invitation identity.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update primary sender.');
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!user || !disconnectTarget) return;
    setDisconnecting(true);
    setError(null);
    setNotice(null);
    try {
      await emailIntegrationService.disconnect(user.id, disconnectTarget.id);
      setDisconnectTarget(null);
      await loadList();
      setNotice('Email account disconnected and saved SMTP credentials cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disconnect email account.');
    } finally {
      setDisconnecting(false);
    }
  };

  const primaryIntegration =
    integrations.find((i) => i.isActive && i.isPrimary) ||
    integrations.find((i) => i.isActive) ||
    null;

  return (
    <section
      id="email-integrations"
      aria-labelledby="email-integrations-heading"
      className="glass-panel rounded-xl p-6"
    >
      <div className="flex flex-col gap-3 border-b border-slate-200/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Integrations · Email Configuration
            </p>
            <h3
              id="email-integrations-heading"
              className="font-display text-base font-semibold text-slate-900"
            >
              Personal Outgoing Email (SMTP)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Meeting invitations are sent exclusively from your own configured email identity—never a shared global account.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAddForm}
          className="inline-flex shrink-0 items-center gap-1.5 self-start whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 sm:self-center"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{integrations.length === 0 ? 'Configure Email' : 'Add Email Account'}</span>
        </button>
      </div>

      <div className="mt-5 space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}

        {/* Active Identity Summary */}
        {!loading && integrations.length === 0 && !formOpen && (
          <div className="glass-subtle rounded-xl border border-slate-200/80 p-5 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white/90 text-slate-500">
              <Mail className="h-4 w-4" />
            </div>
            <p className="mt-3 font-display text-sm font-semibold text-slate-900">
              No outgoing email configured
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-600">
              Connect your own SMTP mailbox (Port 465 SSL/TLS direct or Port 587 STARTTLS via relay) to send calendar invitations directly from PrimeMeet.
            </p>
            <button
              type="button"
              onClick={openAddForm}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Email Account</span>
            </button>
          </div>
        )}

        {loading && (
          <div className="space-y-2">
            <div className="h-20 animate-pulse rounded-xl bg-slate-100/70" />
          </div>
        )}

        {!loading && integrations.length > 0 && (
          <div className="space-y-3">
            {integrations.map((item) => {
              const badge = getStatusBadge(
                testingId === item.id ? 'testing' : item.connectionStatus
              );
              const isTesting = testingId === item.id;
              return (
                <div
                  key={item.id}
                  className="glass-subtle rounded-xl border border-slate-200/80 p-4 transition-colors"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-slate-900">
                          {item.senderName}
                        </span>
                        <span className="font-mono text-xs text-slate-600">
                          &lt;{item.senderEmail}&gt;
                        </span>
                        {item.isPrimary && item.isActive && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                            <Star className="h-2.5 w-2.5 fill-indigo-600 text-indigo-600" />
                            Primary
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
                          {badge.label}
                        </span>
                      </div>

                      <p className="font-mono text-xs text-slate-500">
                        {item.smtpHost}:{item.smtpPort} · {item.encryptionProtocol} · User: {item.smtpUsername}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span>
                          Transport:{' '}
                          {item.transportType === 'direct_ssl'
                            ? 'Edge SSL/TLS (465)'
                            : 'STARTTLS SMTP Relay (587)'}
                        </span>
                        {item.lastTestedAt && (
                          <span className="font-mono tabular-nums">
                            Last tested: {new Date(item.lastTestedAt).toLocaleString()}
                          </span>
                        )}
                      </div>

                      {item.lastError && (
                        <p className="mt-1 text-xs font-medium text-red-600">
                          {item.lastError}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {item.isActive && item.hasPassword && (
                        <button
                          type="button"
                          disabled={isTesting}
                          onClick={() => handleTestExisting(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/85 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white disabled:opacity-50"
                        >
                          {isTesting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                          )}
                          <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
                        </button>
                      )}

                      {!item.isPrimary && item.isActive && (
                        <button
                          type="button"
                          onClick={() => handleSetPrimary(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/85 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                        >
                          <Star className="h-3.5 w-3.5 text-slate-500" />
                          <span>Set Primary</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/85 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
                      >
                        <Pencil className="h-3.5 w-3.5 text-slate-500" />
                        <span>{item.isActive ? 'Edit' : 'Reconnect'}</span>
                      </button>

                      {item.isActive && (
                        <button
                          type="button"
                          onClick={() => setDisconnectTarget(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white/85 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          <Unplug className="h-3.5 w-3.5" />
                          <span>Disconnect</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Configure / Edit Form */}
        {formOpen && (
          <form
            onSubmit={(e) => handleSave(e, false)}
            noValidate
            className="glass-subtle space-y-4 rounded-xl border border-slate-200/90 p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900">
                  {editingId ? 'Edit Email Configuration' : 'Connect Outgoing SMTP Account'}
                </h4>
                <p className="mt-0.5 text-xs text-slate-500">
                  Credentials are encrypted server-side with AES-256-GCM envelope encryption and never shown again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="smtp-sender-name" className="block text-xs font-medium text-slate-700">
                  Sender display name <span className="text-red-500">*</span>
                </label>
                <input
                  id="smtp-sender-name"
                  type="text"
                  value={form.senderName}
                  onChange={(e) => setForm((p) => ({ ...p, senderName: e.target.value }))}
                  placeholder="Elena Vance"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.senderName && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.senderName}</p>
                )}
              </div>

              <div>
                <label htmlFor="smtp-sender-email" className="block text-xs font-medium text-slate-700">
                  Sender email address <span className="text-red-500">*</span>
                </label>
                <input
                  id="smtp-sender-email"
                  type="email"
                  value={form.senderEmail}
                  onChange={(e) => setForm((p) => ({ ...p, senderEmail: e.target.value }))}
                  placeholder="elena@yourdomain.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.senderEmail && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.senderEmail}</p>
                )}
              </div>

              <div>
                <label htmlFor="smtp-host" className="block text-xs font-medium text-slate-700">
                  SMTP hostname <span className="text-red-500">*</span>
                </label>
                <input
                  id="smtp-host"
                  type="text"
                  value={form.smtpHost}
                  onChange={(e) => setForm((p) => ({ ...p, smtpHost: e.target.value }))}
                  placeholder="smtp.gmail.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.smtpHost && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.smtpHost}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="smtp-protocol" className="block text-xs font-medium text-slate-700">
                    Encryption
                  </label>
                  <select
                    id="smtp-protocol"
                    value={form.encryptionProtocol}
                    onChange={(e) =>
                      handleProtocolChange(e.target.value as EmailEncryptionProtocol)
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="SSL/TLS">SSL/TLS (465)</option>
                    <option value="STARTTLS">STARTTLS (587)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="smtp-port" className="block text-xs font-medium text-slate-700">
                    SMTP port
                  </label>
                  <input
                    id="smtp-port"
                    type="number"
                    min={1}
                    max={65535}
                    value={form.smtpPort}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, smtpPort: Number(e.target.value) || 465 }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                  />
                  {fieldErrors.smtpPort && (
                    <p className="mt-1 text-xs text-red-600">{fieldErrors.smtpPort}</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="smtp-username" className="block text-xs font-medium text-slate-700">
                  SMTP username <span className="text-red-500">*</span>
                </label>
                <input
                  id="smtp-username"
                  type="text"
                  autoComplete="off"
                  value={form.smtpUsername}
                  onChange={(e) => setForm((p) => ({ ...p, smtpUsername: e.target.value }))}
                  placeholder="elena@yourdomain.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.smtpUsername && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.smtpUsername}</p>
                )}
              </div>

              <div>
                <label htmlFor="smtp-password" className="block text-xs font-medium text-slate-700">
                  SMTP password / app password {!editingId && <span className="text-red-500">*</span>}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="smtp-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.smtpPassword}
                    onChange={(e) => setForm((p) => ({ ...p, smtpPassword: e.target.value }))}
                    placeholder={
                      editingId
                        ? 'Leave blank to keep existing saved password'
                        : 'Enter SMTP or application password'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white/90 py-2 pr-9 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide SMTP password' : 'Show SMTP password'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.smtpPassword && (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.smtpPassword}</p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isPrimary}
                  onChange={(e) => setForm((p) => ({ ...p, isPrimary: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>Use as primary outgoing invitation account</span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {saving && !testingId ? 'Saving...' : 'Save Configuration'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => handleSave(e, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{testingId ? 'Testing SMTP...' : 'Save & Test Connection'}</span>
                </button>
              </div>
            </div>

            {form.encryptionProtocol === 'STARTTLS' && (
              <p className="rounded-lg border border-indigo-200/80 bg-indigo-50/80 px-3 py-2 text-[11px] text-indigo-900">
                Port 587 STARTTLS routes through PrimeMeet&apos;s authenticated Node.js SMTP relay (`SMTP_RELAY_URL`), while Port 465 SSL/TLS connects directly from Supabase Edge Functions.
              </p>
            )}
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 pt-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {primaryIntegration
                ? `Active sender: ${primaryIntegration.senderName} (${primaryIntegration.senderEmail})`
                : 'Invitations cannot be sent until a personal SMTP account is connected.'}
            </span>
          </span>
          {!isSupabaseConfigured && (
            <span>Local preview mode · Live SMTP requires Supabase Edge Functions</span>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        title="Disconnect email account"
        description={
          disconnectTarget
            ? `Disconnect ${disconnectTarget.senderEmail} and permanently delete its stored SMTP password? You will need to re-enter credentials to send invitations again.`
            : ''
        }
        confirmLabel="Disconnect account"
        destructive
        busy={disconnecting}
        onConfirm={handleConfirmDisconnect}
        onCancel={() => setDisconnectTarget(null)}
      />
    </section>
  );
}
