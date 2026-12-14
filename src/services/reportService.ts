import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { ClientSpace, ReportFile, ReportFolder } from '../types/meeting';

export const SUGGESTED_REPORT_FOLDERS = [
  'POC',
  'Implementation',
  'Health Checks',
  'Architecture Review',
] as const;

const SPACES_STORAGE_PREFIX = 'primemeet_report_spaces_';
const FOLDERS_STORAGE_PREFIX = 'primemeet_report_folders_';
const FILES_STORAGE_PREFIX = 'primemeet_report_files_';
const STORAGE_BUCKET = 'client-reports';
const IDB_NAME = 'primemeet_report_vault_db';
const IDB_STORE = 'report_blobs';
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export function sanitizeStorageFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || 'report';
  const cleaned = base
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 120) || 'report-file';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open local vault'));
  });
}

async function putLocalBlob(key: string, blob: Blob): Promise<void> {
  const db = await openBlobDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store file'));
    });
  } finally {
    db.close();
  }
}

async function getLocalBlob(key: string): Promise<Blob | null> {
  const db = await openBlobDb();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('Failed to read file'));
    });
  } finally {
    db.close();
  }
}

async function deleteLocalBlob(key: string): Promise<void> {
  try {
    const db = await openBlobDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IDB cleanup failures in non-browser environments
  }
}

function readLocalList<T>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return null;
  }
}

function writeLocalList<T>(key: string, items: T[]): void {
  localStorage.setItem(key, JSON.stringify(items));
}

function ensureLocalSeededVault(userId: string): {
  spaces: ClientSpace[];
  folders: ReportFolder[];
  files: ReportFile[];
} {
  const spacesKey = `${SPACES_STORAGE_PREFIX}${userId}`;
  const foldersKey = `${FOLDERS_STORAGE_PREFIX}${userId}`;
  const filesKey = `${FILES_STORAGE_PREFIX}${userId}`;

  const existingSpaces = readLocalList<ClientSpace>(spacesKey);
  if (existingSpaces !== null) {
    return {
      spaces: existingSpaces,
      folders: readLocalList<ReportFolder>(foldersKey) ?? [],
      files: readLocalList<ReportFile>(filesKey) ?? [],
    };
  }

  const now = new Date().toISOString();
  const s1Id = `space-${userId.slice(0, 6)}-meridian`;
  const s2Id = `space-${userId.slice(0, 6)}-apex`;

  const spaces: ClientSpace[] = [
    {
      id: s1Id,
      userId,
      name: 'Meridian Financial',
      description: 'Enterprise SSO & security compliance engagement',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: s2Id,
      userId,
      name: 'Apex Cloud Corp',
      description: 'Multi-region Kubernetes rollout & operational reviews',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const f1Id = `folder-${userId.slice(0, 6)}-m-poc`;
  const f2Id = `folder-${userId.slice(0, 6)}-m-impl`;
  const f3Id = `folder-${userId.slice(0, 6)}-m-hc`;
  const f4Id = `folder-${userId.slice(0, 6)}-a-poc`;
  const f5Id = `folder-${userId.slice(0, 6)}-a-hc`;

  const folders: ReportFolder[] = [
    { id: f1Id, userId, spaceId: s1Id, name: 'POC', createdAt: now, updatedAt: now },
    { id: f2Id, userId, spaceId: s1Id, name: 'Implementation', createdAt: now, updatedAt: now },
    { id: f3Id, userId, spaceId: s1Id, name: 'Health Checks', createdAt: now, updatedAt: now },
    { id: f4Id, userId, spaceId: s2Id, name: 'POC', createdAt: now, updatedAt: now },
    { id: f5Id, userId, spaceId: s2Id, name: 'Health Checks', createdAt: now, updatedAt: now },
  ];

  const samplePath = `local/${s1Id}/${f1Id}/meridian-poc-readout.txt`;
  const sampleText =
    'Meridian Financial — Proof of Concept Executive Summary\nPrepared by KOASTA Technologies · PrimeMeet Report Vault\n\n- SSO / SAML 2.0 validation: PASSED\n- RBAC audit export verification: PASSED\n- Next milestone: Production cutover readiness sign-off\n';
  const files: ReportFile[] = [
    {
      id: `file-${userId.slice(0, 6)}-sample-poc`,
      userId,
      spaceId: s1Id,
      folderId: f1Id,
      fileName: 'Meridian-POC-Executive-Summary.txt',
      mimeType: 'text/plain',
      fileSize: new Blob([sampleText]).size,
      storagePath: samplePath,
      notes: 'Baseline POC sign-off summary',
      createdAt: now,
      updatedAt: now,
    },
  ];

  void putLocalBlob(samplePath, new Blob([sampleText], { type: 'text/plain' })).catch(() => undefined);

  writeLocalList(spacesKey, spaces);
  writeLocalList(foldersKey, folders);
  writeLocalList(filesKey, files);

  return { spaces, folders, files };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const reportService = {
  async listSpaces(userId: string): Promise<ClientSpace[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('client_spaces')
        .select('*')
        .eq('user_id', userId)
        .order('name', { ascending: true });

      if (error) throw new Error(`Unable to load client spaces: ${error.message}`);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        userId: String(row.user_id),
        name: String(row.name),
        description: String(row.description ?? ''),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      }));
    }

    return ensureLocalSeededVault(userId).spaces;
  },

  async createSpace(
    userId: string,
    input: { name: string; description?: string }
  ): Promise<ClientSpace> {
    const name = input.name.trim();
    const description = (input.description || '').trim();
    if (!name) throw new Error('Client space name is required.');

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('client_spaces')
        .insert({ user_id: userId, name, description })
        .select('*')
        .single();

      if (error || !data) {
        if (error?.message?.toLowerCase().includes('duplicate')) {
          throw new Error(`A client space named "${name}" already exists.`);
        }
        throw new Error(`Unable to create client space: ${error?.message ?? 'Unknown error'}`);
      }
      return {
        id: String(data.id),
        userId: String(data.user_id),
        name: String(data.name),
        description: String(data.description ?? ''),
        createdAt: String(data.created_at),
        updatedAt: String(data.updated_at),
      };
    }

    const vault = ensureLocalSeededVault(userId);
    if (vault.spaces.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`A client space named "${name}" already exists.`);
    }
    const now = new Date().toISOString();
    const created: ClientSpace = {
      id: `space-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      name,
      description,
      createdAt: now,
      updatedAt: now,
    };
    writeLocalList(`${SPACES_STORAGE_PREFIX}${userId}`, [...vault.spaces, created]);
    return created;
  },

  async deleteSpace(userId: string, spaceId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { data: spaceFiles } = await supabase
        .from('report_files')
        .select('storage_path')
        .eq('user_id', userId)
        .eq('space_id', spaceId);

      const paths = (spaceFiles ?? []).map((f) => String(f.storage_path)).filter(Boolean);
      if (paths.length > 0) {
        await supabase.storage.from(STORAGE_BUCKET).remove(paths);
      }

      const { error } = await supabase
        .from('client_spaces')
        .delete()
        .eq('id', spaceId)
        .eq('user_id', userId);
      if (error) throw new Error(`Unable to delete client space: ${error.message}`);
      return;
    }

    const vault = ensureLocalSeededVault(userId);
    const spaceFiles = vault.files.filter((f) => f.spaceId === spaceId);
    await Promise.all(spaceFiles.map((f) => deleteLocalBlob(f.storagePath)));

    writeLocalList(
      `${SPACES_STORAGE_PREFIX}${userId}`,
      vault.spaces.filter((s) => s.id !== spaceId)
    );
    writeLocalList(
      `${FOLDERS_STORAGE_PREFIX}${userId}`,
      vault.folders.filter((f) => f.spaceId !== spaceId)
    );
    writeLocalList(
      `${FILES_STORAGE_PREFIX}${userId}`,
      vault.files.filter((f) => f.spaceId !== spaceId)
    );
  },

  async listFolders(userId: string, spaceId: string): Promise<ReportFolder[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('report_folders')
        .select('*')
        .eq('user_id', userId)
        .eq('space_id', spaceId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(`Unable to load folders: ${error.message}`);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        userId: String(row.user_id),
        spaceId: String(row.space_id),
        name: String(row.name),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      }));
    }

    return ensureLocalSeededVault(userId).folders.filter((f) => f.spaceId === spaceId);
  },

  async createFolder(userId: string, spaceId: string, rawName: string): Promise<ReportFolder> {
    const name = rawName.trim();
    if (!name) throw new Error('Folder name is required.');

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('report_folders')
        .insert({ user_id: userId, space_id: spaceId, name })
        .select('*')
        .single();

      if (error || !data) {
        if (error?.message?.toLowerCase().includes('duplicate')) {
          throw new Error(`Folder "${name}" already exists in this client space.`);
        }
        throw new Error(`Unable to create folder: ${error?.message ?? 'Unknown error'}`);
      }
      return {
        id: String(data.id),
        userId: String(data.user_id),
        spaceId: String(data.space_id),
        name: String(data.name),
        createdAt: String(data.created_at),
        updatedAt: String(data.updated_at),
      };
    }

    const vault = ensureLocalSeededVault(userId);
    if (
      vault.folders.some(
        (f) => f.spaceId === spaceId && f.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throw new Error(`Folder "${name}" already exists in this client space.`);
    }
    const now = new Date().toISOString();
    const created: ReportFolder = {
      id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      spaceId,
      name,
      createdAt: now,
      updatedAt: now,
    };
    writeLocalList(`${FOLDERS_STORAGE_PREFIX}${userId}`, [...vault.folders, created]);
    return created;
  },

  async deleteFolder(userId: string, folderId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { data: folderFiles } = await supabase
        .from('report_files')
        .select('storage_path')
        .eq('user_id', userId)
        .eq('folder_id', folderId);

      const paths = (folderFiles ?? []).map((f) => String(f.storage_path)).filter(Boolean);
      if (paths.length > 0) {
        await supabase.storage.from(STORAGE_BUCKET).remove(paths);
      }

      const { error } = await supabase
        .from('report_folders')
        .delete()
        .eq('id', folderId)
        .eq('user_id', userId);
      if (error) throw new Error(`Unable to delete folder: ${error.message}`);
      return;
    }

    const vault = ensureLocalSeededVault(userId);
    const folderFiles = vault.files.filter((f) => f.folderId === folderId);
    await Promise.all(folderFiles.map((f) => deleteLocalBlob(f.storagePath)));

    writeLocalList(
      `${FOLDERS_STORAGE_PREFIX}${userId}`,
      vault.folders.filter((f) => f.id !== folderId)
    );
    writeLocalList(
      `${FILES_STORAGE_PREFIX}${userId}`,
      vault.files.filter((f) => f.folderId !== folderId)
    );
  },

  async listFiles(userId: string, folderId: string): Promise<ReportFile[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('report_files')
        .select('*')
        .eq('user_id', userId)
        .eq('folder_id', folderId)
        .order('created_at', { ascending: false });

      if (error) throw new Error(`Unable to load files: ${error.message}`);
      return (data ?? []).map((row) => ({
        id: String(row.id),
        userId: String(row.user_id),
        spaceId: String(row.space_id),
        folderId: String(row.folder_id),
        fileName: String(row.file_name),
        mimeType: String(row.mime_type || 'application/octet-stream'),
        fileSize: Number(row.file_size ?? 0),
        storagePath: String(row.storage_path),
        notes: String(row.notes ?? ''),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      }));
    }

    return ensureLocalSeededVault(userId)
      .files.filter((f) => f.folderId === folderId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async uploadFile(
    userId: string,
    spaceId: string,
    folderId: string,
    file: File,
    notes = ''
  ): Promise<ReportFile> {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(`"${file.name}" exceeds the 25 MB per-file upload limit.`);
    }

    const safeName = sanitizeStorageFilename(file.name);
    const uniqueSuffix =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const storagePath = `${userId}/${spaceId}/${folderId}/${uniqueSuffix}-${safeName}`;

    if (isSupabaseConfigured && supabase) {
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        });

      if (uploadError) {
        throw new Error(`Unable to upload "${file.name}": ${uploadError.message}`);
      }

      const { data, error: dbError } = await supabase
        .from('report_files')
        .insert({
          user_id: userId,
          space_id: spaceId,
          folder_id: folderId,
          file_name: file.name,
          mime_type: file.type || 'application/octet-stream',
          file_size: file.size,
          storage_path: storagePath,
          notes: notes.trim(),
        })
        .select('*')
        .single();

      if (dbError || !data) {
        await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
        throw new Error(`Unable to save report metadata: ${dbError?.message ?? 'Unknown error'}`);
      }

      return {
        id: String(data.id),
        userId: String(data.user_id),
        spaceId: String(data.space_id),
        folderId: String(data.folder_id),
        fileName: String(data.file_name),
        mimeType: String(data.mime_type || 'application/octet-stream'),
        fileSize: Number(data.file_size ?? 0),
        storagePath: String(data.storage_path),
        notes: String(data.notes ?? ''),
        createdAt: String(data.created_at),
        updatedAt: String(data.updated_at),
      };
    }

    await putLocalBlob(storagePath, file);
    const vault = ensureLocalSeededVault(userId);
    const now = new Date().toISOString();
    const record: ReportFile = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      spaceId,
      folderId,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      fileSize: file.size,
      storagePath,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    };
    writeLocalList(`${FILES_STORAGE_PREFIX}${userId}`, [record, ...vault.files]);
    return record;
  },

  async downloadFile(fileRecord: ReportFile): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .download(fileRecord.storagePath);

      if (error || !data) {
        throw new Error(`Unable to download "${fileRecord.fileName}": ${error?.message ?? 'File missing'}`);
      }
      triggerBrowserDownload(data, fileRecord.fileName);
      return;
    }

    const blob = await getLocalBlob(fileRecord.storagePath);
    if (!blob) {
      throw new Error(`Local file data for "${fileRecord.fileName}" is unavailable.`);
    }
    triggerBrowserDownload(blob, fileRecord.fileName);
  },

  async deleteFile(userId: string, fileRecord: ReportFile): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase.storage.from(STORAGE_BUCKET).remove([fileRecord.storagePath]);
      const { error } = await supabase
        .from('report_files')
        .delete()
        .eq('id', fileRecord.id)
        .eq('user_id', userId);
      if (error) throw new Error(`Unable to delete file: ${error.message}`);
      return;
    }

    await deleteLocalBlob(fileRecord.storagePath);
    const vault = ensureLocalSeededVault(userId);
    writeLocalList(
      `${FILES_STORAGE_PREFIX}${userId}`,
      vault.files.filter((f) => f.id !== fileRecord.id)
    );
  },
};
