import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Plus,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  SUGGESTED_REPORT_FOLDERS,
  formatFileSize,
  reportService,
} from '../services/reportService';
import type { ClientSpace, ReportFile, ReportFolder } from '../types/meeting';

export function ReportsPage() {
  const { user } = useAuth();

  const [spaces, setSpaces] = useState<ClientSpace[]>([]);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);

  const [folders, setFolders] = useState<ReportFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

  const [files, setFiles] = useState<ReportFile[]>([]);

  const [loadingSpaces, setLoadingSpaces] = useState(true);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);

  // Create Space form
  const [spaceFormOpen, setSpaceFormOpen] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState('');
  const [newSpaceDesc, setNewSpaceDesc] = useState('');
  const [creatingSpace, setCreatingSpace] = useState(false);

  // Create Folder form
  const [folderFormOpen, setFolderFormOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Upload state
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Confirm delete targets
  const [deleteSpaceTarget, setDeleteSpaceTarget] = useState<ClientSpace | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<ReportFolder | null>(null);
  const [deleteFileTarget, setDeleteFileTarget] = useState<ReportFile | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSpaces = useCallback(async () => {
    if (!user) return;
    setLoadingSpaces(true);
    setError(null);
    try {
      const loaded = await reportService.listSpaces(user.id);
      setSpaces(loaded);
      setSelectedSpaceId((prev) => {
        if (prev && loaded.some((s) => s.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load client spaces.');
    } finally {
      setLoadingSpaces(false);
    }
  }, [user]);

  useEffect(() => {
    loadSpaces();
  }, [loadSpaces]);

  const loadFolders = useCallback(async () => {
    if (!user || !selectedSpaceId) {
      setFolders([]);
      setSelectedFolderId(null);
      return;
    }
    setLoadingFolders(true);
    try {
      const loaded = await reportService.listFolders(user.id, selectedSpaceId);
      setFolders(loaded);
      setSelectedFolderId((prev) => {
        if (prev && loaded.some((f) => f.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load folders.');
    } finally {
      setLoadingFolders(false);
    }
  }, [user, selectedSpaceId]);

  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  const loadFiles = useCallback(async () => {
    if (!user || !selectedFolderId) {
      setFiles([]);
      return;
    }
    setLoadingFiles(true);
    try {
      const loaded = await reportService.listFiles(user.id, selectedFolderId);
      setFiles(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load files.');
    } finally {
      setLoadingFiles(false);
    }
  }, [user, selectedFolderId]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const selectedSpace = spaces.find((s) => s.id === selectedSpaceId) ?? null;
  const selectedFolder = folders.find((f) => f.id === selectedFolderId) ?? null;

  const availableSuggestions = SUGGESTED_REPORT_FOLDERS.filter(
    (name) => !folders.some((f) => f.name.toLowerCase() === name.toLowerCase())
  );

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setNotice(null);
    setCreatingSpace(true);
    try {
      const created = await reportService.createSpace(user.id, {
        name: newSpaceName,
        description: newSpaceDesc,
      });
      setSpaces((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedSpaceId(created.id);
      setNewSpaceName('');
      setNewSpaceDesc('');
      setSpaceFormOpen(false);
      setNotice(`Created client space "${created.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create client space.');
    } finally {
      setCreatingSpace(false);
    }
  };

  const handleCreateFolder = async (folderName: string) => {
    if (!user || !selectedSpaceId) return;
    setError(null);
    setNotice(null);
    setCreatingFolder(true);
    try {
      const created = await reportService.createFolder(user.id, selectedSpaceId, folderName);
      setFolders((prev) => [...prev, created]);
      setSelectedFolderId(created.id);
      setNewFolderName('');
      setFolderFormOpen(false);
      setNotice(`Created folder "${created.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create folder.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    if (!user || !selectedSpaceId || !selectedFolderId) return;
    const items = Array.from(fileList);
    if (items.length === 0) return;

    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const uploaded: ReportFile[] = [];
      for (const file of items) {
        const record = await reportService.uploadFile(
          user.id,
          selectedSpaceId,
          selectedFolderId,
          file,
          uploadNotes
        );
        uploaded.push(record);
      }
      setFiles((prev) => [...uploaded, ...prev]);
      setUploadNotes('');
      setNotice(
        `Uploaded ${uploaded.length} ${uploaded.length === 1 ? 'report' : 'reports'} to ${selectedFolder?.name || 'folder'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadFile = async (fileRecord: ReportFile) => {
    setError(null);
    setDownloadingId(fileRecord.id);
    try {
      await reportService.downloadFile(fileRecord);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download report.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDeleteSpace = async () => {
    if (!user || !deleteSpaceTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await reportService.deleteSpace(user.id, deleteSpaceTarget.id);
      const remaining = spaces.filter((s) => s.id !== deleteSpaceTarget.id);
      setSpaces(remaining);
      if (selectedSpaceId === deleteSpaceTarget.id) {
        setSelectedSpaceId(remaining[0]?.id ?? null);
      }
      setNotice(`Deleted client space "${deleteSpaceTarget.name}".`);
      setDeleteSpaceTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete client space.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!user || !deleteFolderTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await reportService.deleteFolder(user.id, deleteFolderTarget.id);
      const remaining = folders.filter((f) => f.id !== deleteFolderTarget.id);
      setFolders(remaining);
      if (selectedFolderId === deleteFolderTarget.id) {
        setSelectedFolderId(remaining[0]?.id ?? null);
      }
      setNotice(`Deleted folder "${deleteFolderTarget.name}".`);
      setDeleteFolderTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete folder.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteFile = async () => {
    if (!user || !deleteFileTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await reportService.deleteFile(user.id, deleteFileTarget);
      setFiles((prev) => prev.filter((f) => f.id !== deleteFileTarget.id));
      setNotice(`Removed "${deleteFileTarget.fileName}".`);
      setDeleteFileTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete file.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900">
            Client Report Vault
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Organize client deliverables into dedicated spaces and folders such as POC, Implementation, and Health Checks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSpaceFormOpen((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-2 self-start whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 sm:self-center"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Client Space</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/90 px-4 py-3 text-xs text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Main Split: Client Spaces Rail + Folders & Files Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Client Spaces */}
        <aside className="glass-panel rounded-xl p-4 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
            <h3 className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-slate-900">
              <Building2 className="h-4 w-4 text-indigo-600" />
              <span>Client Spaces</span>
            </h3>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {spaces.length}
            </span>
          </div>

          {spaceFormOpen && (
            <form
              onSubmit={handleCreateSpace}
              className="mt-3 space-y-2.5 rounded-lg border border-slate-200/80 bg-white/75 p-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">Create client space</p>
                <button
                  type="button"
                  onClick={() => setSpaceFormOpen(false)}
                  aria-label="Cancel new client space"
                  className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={newSpaceName}
                onChange={(e) => setNewSpaceName(e.target.value)}
                placeholder="Client name (e.g. Northstar Health)"
                aria-label="Client space name"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              <input
                type="text"
                value={newSpaceDesc}
                onChange={(e) => setNewSpaceDesc(e.target.value)}
                placeholder="Short engagement description (optional)"
                aria-label="Client space description"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingSpace || !newSpaceName.trim()}
                className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {creatingSpace ? 'Creating...' : 'Create Space'}
              </button>
            </form>
          )}

          {loadingSpaces ? (
            <div className="mt-3 space-y-2">
              {[0, 1].map((idx) => (
                <div key={idx} className="h-14 animate-pulse rounded-lg bg-slate-100/70" />
              ))}
            </div>
          ) : spaces.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300/80 p-5 text-center">
              <p className="font-display text-xs font-semibold text-slate-900">
                No client spaces yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Create a client space to organize POC, Implementation, and Health Check reports.
              </p>
            </div>
          ) : (
            <ul className="mt-3 space-y-1.5" aria-label="Client spaces list">
              {spaces.map((space) => {
                const active = space.id === selectedSpaceId;
                return (
                  <li key={space.id}>
                    <div
                      className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                          : 'border-slate-200/70 bg-white/55 text-slate-800 hover:bg-white/90'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSpaceId(space.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate font-display text-xs font-semibold">
                          {space.name}
                        </p>
                        {space.description && (
                          <p
                            className={`mt-0.5 truncate text-[11px] ${
                              active ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {space.description}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteSpaceTarget(space)}
                        aria-label={`Delete client space ${space.name}`}
                        className={`shrink-0 rounded p-1 transition-colors ${
                          active
                            ? 'text-slate-300 hover:bg-white/15 hover:text-white'
                            : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="mt-4 border-t border-slate-200/60 pt-3 text-[11px] text-slate-500">
            {isSupabaseConfigured
              ? 'Stored privately in Supabase Storage (client-reports) with owner-only RLS.'
              : 'Local preview vault · Uploaded files persist in browser IndexedDB.'}
          </p>
        </aside>

        {/* Right Column: Folders & Files inside selected Client Space */}
        <section className="glass-panel rounded-xl p-5 lg:col-span-8">
          {!selectedSpace ? (
            <div className="py-16 text-center">
              <Building2 className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-3 font-display text-sm font-semibold text-slate-900">
                Select or create a client space
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Each client space holds dedicated folders for deliverables and technical reports.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Space Header + Folder Actions */}
              <div className="flex flex-col gap-3 border-b border-slate-200/70 pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wider text-indigo-600 uppercase">
                    Client Space
                  </p>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    {selectedSpace.name}
                  </h3>
                  {selectedSpace.description && (
                    <p className="mt-0.5 text-xs text-slate-600">{selectedSpace.description}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setFolderFormOpen((prev) => !prev)}
                  className="inline-flex shrink-0 items-center gap-1.5 self-start whitespace-nowrap rounded-lg border border-slate-200 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-white"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-slate-600" />
                  <span>New Folder</span>
                </button>
              </div>

              {/* Create Custom Folder or Quick Templates */}
              {(folderFormOpen || folders.length === 0) && (
                <div className="glass-subtle space-y-3 rounded-xl border border-slate-200/80 p-3.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCreateFolder(newFolderName);
                    }}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="Folder name (e.g. POC, Implementation, Health Checks)"
                      aria-label="New folder name"
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingFolder || !newFolderName.trim()}
                      className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {creatingFolder ? 'Adding...' : 'Create Folder'}
                    </button>
                  </form>

                  {availableSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500">Quick add:</span>
                      {availableSuggestions.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={creatingFolder}
                          onClick={() => handleCreateFolder(preset)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/90 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-white hover:text-slate-900"
                        >
                          <Plus className="h-3 w-3 text-indigo-600" />
                          <span>{preset}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Folder Tabs */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Folders</p>
                  {availableSuggestions.length > 0 && !folderFormOpen && folders.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {availableSuggestions.slice(0, 3).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={creatingFolder}
                          onClick={() => handleCreateFolder(preset)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-white/65 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-slate-900"
                        >
                          <Plus className="h-2.5 w-2.5" />
                          <span>{preset}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {loadingFolders ? (
                  <div className="h-10 animate-pulse rounded-lg bg-slate-100/70" />
                ) : folders.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Create a folder above (such as POC, Implementation, or Health Checks) to start uploading reports.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2" role="tablist" aria-label="Client folders">
                    {folders.map((folder) => {
                      const active = folder.id === selectedFolderId;
                      return (
                        <div
                          key={folder.id}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                              : 'border-slate-200/80 bg-white/75 text-slate-700 hover:bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSelectedFolderId(folder.id)}
                            className="inline-flex items-center gap-1.5"
                          >
                            {active ? (
                              <FolderOpen className="h-3.5 w-3.5" />
                            ) : (
                              <Folder className="h-3.5 w-3.5 text-slate-500" />
                            )}
                            <span>{folder.name}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteFolderTarget(folder)}
                            aria-label={`Delete folder ${folder.name}`}
                            className={`ml-1 rounded p-0.5 ${
                              active
                                ? 'text-indigo-100 hover:bg-white/20 hover:text-white'
                                : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                            }`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Upload Zone & Files List */}
              {selectedFolder && (
                <div className="space-y-4 border-t border-slate-200/70 pt-4">
                  {/* Upload Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      if (e.dataTransfer.files?.length) {
                        handleUploadFiles(e.dataTransfer.files);
                      }
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
                      dragging
                        ? 'border-indigo-500 bg-indigo-50/70'
                        : 'border-slate-300/80 bg-white/55 hover:border-slate-400'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      aria-label={`Upload files to ${selectedFolder.name}`}
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          handleUploadFiles(e.target.files);
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />

                    <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-indigo-600">
                          {uploading ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <UploadCloud className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <p className="font-display text-xs font-semibold text-slate-900">
                            Upload reports to {selectedSpace.name} / {selectedFolder.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Drag &amp; drop PDF, DOCX, XLSX, CSV, TXT, or images (max 25 MB each)
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>{uploading ? 'Uploading...' : 'Select Files'}</span>
                      </button>
                    </div>

                    <div className="mt-3">
                      <input
                        type="text"
                        value={uploadNotes}
                        onChange={(e) => setUploadNotes(e.target.value)}
                        placeholder="Optional report note (applied to next uploaded file)"
                        aria-label="Optional report note"
                        className="w-full rounded-lg border border-slate-200/90 bg-white/85 px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Files Table */}
                  {loadingFiles ? (
                    <div className="space-y-2">
                      {[0, 1].map((idx) => (
                        <div key={idx} className="h-12 animate-pulse rounded-lg bg-slate-100/70" />
                      ))}
                    </div>
                  ) : files.length === 0 ? (
                    <div className="rounded-xl border border-slate-200/70 bg-white/50 px-6 py-10 text-center">
                      <FileText className="mx-auto h-7 w-7 text-slate-400" />
                      <p className="mt-2 font-display text-sm font-semibold text-slate-900">
                        No reports in {selectedFolder.name} yet
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Upload files above to store deliverables for {selectedSpace.name}.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white/65">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200/70 bg-slate-50/75 font-semibold text-slate-600">
                              <th className="px-4 py-2.5">Report File</th>
                              <th className="px-3 py-2.5">Size</th>
                              <th className="px-3 py-2.5">Uploaded</th>
                              <th className="px-4 py-2.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/60">
                            {files.map((fileRecord) => (
                              <tr key={fileRecord.id} className="hover:bg-white/80">
                                <td className="px-4 py-3">
                                  <div className="flex items-start gap-2.5">
                                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-slate-900">
                                        {fileRecord.fileName}
                                      </p>
                                      {fileRecord.notes && (
                                        <p className="mt-0.5 text-[11px] text-slate-500">
                                          {fileRecord.notes}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                  {formatFileSize(fileRecord.fileSize)}
                                </td>
                                <td className="px-3 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                  {new Date(fileRecord.createdAt).toLocaleDateString()}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={downloadingId === fileRecord.id}
                                      onClick={() => handleDownloadFile(fileRecord)}
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                    >
                                      {downloadingId === fileRecord.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Download className="h-3.5 w-3.5 text-slate-500" />
                                      )}
                                      <span>Download</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteFileTarget(fileRecord)}
                                      aria-label={`Delete ${fileRecord.fileName}`}
                                      className="rounded-md border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleteSpaceTarget)}
        title="Delete client space"
        description={
          deleteSpaceTarget
            ? `Delete "${deleteSpaceTarget.name}" along with all its folders and uploaded reports? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Space"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDeleteSpace}
        onCancel={() => setDeleteSpaceTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteFolderTarget)}
        title="Delete folder"
        description={
          deleteFolderTarget
            ? `Delete folder "${deleteFolderTarget.name}" and all reports stored inside it?`
            : ''
        }
        confirmLabel="Delete Folder"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDeleteFolder}
        onCancel={() => setDeleteFolderTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteFileTarget)}
        title="Delete report file"
        description={
          deleteFileTarget
            ? `Permanently delete "${deleteFileTarget.fileName}" from this folder?`
            : ''
        }
        confirmLabel="Delete File"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDeleteFile}
        onCancel={() => setDeleteFileTarget(null)}
      />
    </div>
  );
}
