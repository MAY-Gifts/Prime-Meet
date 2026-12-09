import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { AuthUser } from '../types/meeting';
import { validatePasswordStrength } from '../utils/meetingUtils';

const LOCAL_SESSION_KEY = 'primemeet_auth_session';
const LOCAL_USERS_KEY = 'primemeet_local_users';

interface StoredLocalUser {
  id: string;
  email: string;
  fullName: string;
  salt: string;
  passwordHash: string;
}

const DEFAULT_DEMO_USER_PROFILE = {
  id: 'local-presales-user',
  email: 'elena.vance@primemeet.app',
  fullName: 'Elena Vance',
};

function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic digest if Web Crypto subtle is unavailable in insecure origin
  let acc = 2166136261;
  for (let i = 0; i < input.length; i++) {
    acc ^= input.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return (acc >>> 0).toString(16).padStart(8, '0');
}

async function createDefaultDemoRecord(): Promise<StoredLocalUser> {
  const salt = generateSalt();
  const passwordHash = await hashPassword('Password123!', salt);
  return {
    ...DEFAULT_DEMO_USER_PROFILE,
    salt,
    passwordHash,
  };
}

async function readLocalUsers(): Promise<StoredLocalUser[]> {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    if (!raw) {
      const demo = await createDefaultDemoRecord();
      localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify([demo]));
      return [demo];
    }
    const parsed = JSON.parse(raw) as Array<Partial<StoredLocalUser> & { password?: string }>;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const demo = await createDefaultDemoRecord();
      localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify([demo]));
      return [demo];
    }

    // Migrate any legacy plaintext entries to salted hashes cleanly
    let migrated = false;
    const normalized: StoredLocalUser[] = [];
    for (const item of parsed) {
      if (!item.id || !item.email || !item.fullName) continue;
      if (item.passwordHash && item.salt) {
        normalized.push({
          id: item.id,
          email: item.email,
          fullName: item.fullName,
          salt: item.salt,
          passwordHash: item.passwordHash,
        });
      } else if (item.password) {
        const salt = generateSalt();
        const passwordHash = await hashPassword(item.password, salt);
        normalized.push({
          id: item.id,
          email: item.email,
          fullName: item.fullName,
          salt,
          passwordHash,
        });
        migrated = true;
      }
    }
    if (migrated) {
      writeLocalUsers(normalized);
    }
    return normalized;
  } catch {
    return [await createDefaultDemoRecord()];
  }
}

function writeLocalUsers(users: StoredLocalUser[]): void {
  localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
}

export function getLocalSession(): AuthUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

function setLocalSession(user: AuthUser | null): void {
  if (user) {
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(LOCAL_SESSION_KEY);
  }
}

export const authService = {
  async getCurrentUser(): Promise<AuthUser | null> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        throw new Error(error.message);
      }
      const user = data.session?.user;
      if (!user) return null;
      return {
        id: user.id,
        email: user.email || '',
        fullName:
          (user.user_metadata?.full_name as string | undefined) ||
          (user.email ? user.email.split('@')[0] : 'Presales User'),
      };
    }

    return getLocalSession();
  },

  async signIn(email: string, password: string): Promise<AuthUser> {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      throw new Error('Email and password are required.');
    }

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) throw new Error(error.message);
      if (!data.user) throw new Error('Authentication did not return a user session.');
      return {
        id: data.user.id,
        email: data.user.email || trimmedEmail,
        fullName:
          (data.user.user_metadata?.full_name as string | undefined) ||
          trimmedEmail.split('@')[0],
      };
    }

    const users = await readLocalUsers();
    const match = users.find((u) => u.email.toLowerCase() === trimmedEmail);
    if (!match) {
      throw new Error('Invalid email or password.');
    }
    const candidateHash = await hashPassword(password, match.salt);
    if (candidateHash !== match.passwordHash) {
      throw new Error('Invalid email or password.');
    }
    const authUser: AuthUser = {
      id: match.id,
      email: match.email,
      fullName: match.fullName,
    };
    setLocalSession(authUser);
    return authUser;
  },

  async signInDemo(): Promise<AuthUser> {
    if (isSupabaseConfigured) {
      throw new Error('Demo sign-in is disabled when live Supabase Auth is configured.');
    }
    const authUser: AuthUser = {
      id: DEFAULT_DEMO_USER_PROFILE.id,
      email: DEFAULT_DEMO_USER_PROFILE.email,
      fullName: DEFAULT_DEMO_USER_PROFILE.fullName,
    };
    setLocalSession(authUser);
    return authUser;
  },

  async signUp(
    email: string,
    password: string,
    fullName: string
  ): Promise<{ user: AuthUser | null; needsEmailConfirmation: boolean }> {
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = fullName.trim();
    if (!trimmedName) {
      throw new Error('Full name is required.');
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      throw new Error('Enter a valid email address.');
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'Password does not meet security requirements.');
    }

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: { full_name: trimmedName },
        },
      });
      if (error) throw new Error(error.message);
      if (!data.user) throw new Error('Account creation failed.');
      const needsEmailConfirmation = !data.session;
      return {
        user: data.session
          ? {
              id: data.user.id,
              email: data.user.email || trimmedEmail,
              fullName: trimmedName,
            }
          : null,
        needsEmailConfirmation,
      };
    }

    const users = await readLocalUsers();
    if (users.some((u) => u.email.toLowerCase() === trimmedEmail)) {
      throw new Error('An account with this email already exists.');
    }
    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);
    const newUser: StoredLocalUser = {
      id: `user-${Date.now()}`,
      email: trimmedEmail,
      fullName: trimmedName,
      salt,
      passwordHash,
    };
    writeLocalUsers([...users, newUser]);
    const authUser: AuthUser = {
      id: newUser.id,
      email: newUser.email,
      fullName: newUser.fullName,
    };
    setLocalSession(authUser);
    return { user: authUser, needsEmailConfirmation: false };
  },

  async resetPassword(email: string): Promise<void> {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      throw new Error('Enter a valid email address.');
    }

    if (isSupabaseConfigured && supabase) {
      const redirectUrl = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: redirectUrl,
      });
      if (error) throw new Error(error.message);
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  },

  async updatePassword(newPassword: string): Promise<void> {
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || 'Password does not meet security requirements.');
    }

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
      return;
    }

    const session = getLocalSession();
    if (!session) {
      throw new Error('You must be signed in to update your password.');
    }
    const users = await readLocalUsers();
    const salt = generateSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    const updated = users.map((u) =>
      u.id === session.id ? { ...u, salt, passwordHash } : u
    );
    writeLocalUsers(updated);
  },

  async signOut(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw new Error(error.message);
      return;
    }
    setLocalSession(null);
  },

  async signOutAllSessions(): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) throw new Error(error.message);
      return;
    }
    setLocalSession(null);
  },

  onAuthStateChange(
    callback: (user: AuthUser | null, event?: string) => void
  ): () => void {
    if (isSupabaseConfigured && supabase) {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (!session?.user) {
          callback(null, event);
          return;
        }
        callback(
          {
            id: session.user.id,
            email: session.user.email || '',
            fullName:
              (session.user.user_metadata?.full_name as string | undefined) ||
              (session.user.email ? session.user.email.split('@')[0] : 'Presales User'),
          },
          event
        );
      });
      return () => data.subscription.unsubscribe();
    }
    return () => {};
  },
};
