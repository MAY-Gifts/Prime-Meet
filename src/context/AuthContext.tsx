import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../lib/supabase';
import { authService } from '../services/authService';
import type { AuthUser } from '../types/meeting';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  passwordRecoveryActive: boolean;
  clearPasswordRecovery: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signInDemo: () => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  signOutAllSessions: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryActive, setPasswordRecoveryActive] = useState(false);
  const [autostartRequested] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });

  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      try {
        if (autostartRequested && !isSupabaseConfigured) {
          const demoUser = await authService.signInDemo();
          if (active) setUser(demoUser);
          return;
        }
        const current = await authService.getCurrentUser();
        if (active) setUser(current);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    bootstrapAuth();

    const unsubscribe = authService.onAuthStateChange((nextUser, event) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryActive(true);
      }
      setUser(nextUser);
      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [autostartRequested]);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryActive(false);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const signedIn = await authService.signIn(email, password);
    setUser(signedIn);
  }, []);

  const signInDemo = useCallback(async () => {
    const demoUser = await authService.signInDemo();
    setUser(demoUser);
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    const result = await authService.signUp(email, password, fullName);
    if (result.user) {
      setUser(result.user);
    }
    return { needsEmailConfirmation: result.needsEmailConfirmation };
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await authService.resetPassword(email);
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    await authService.updatePassword(newPassword);
    setPasswordRecoveryActive(false);
  }, []);

  const signOut = useCallback(async () => {
    await authService.signOut();
    setUser(null);
  }, []);

  const signOutAllSessions = useCallback(async () => {
    await authService.signOutAllSessions();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        passwordRecoveryActive,
        clearPasswordRecovery,
        signIn,
        signInDemo,
        signUp,
        resetPassword,
        updatePassword,
        signOut,
        signOutAllSessions,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
