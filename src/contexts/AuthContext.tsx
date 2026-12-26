import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Profile, School } from '../lib/supabase';
import {
  announceSignOut,
  clearLastActivity,
  isIdleExpired,
  saveLastActivity,
  SIGNED_OUT_KEY,
  type SignOutReason,
} from '../lib/idleTimeout';

type AuthContextType = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  school: School | null;
  loading: boolean;
  isPasswordRecovery: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  signOutIdle: () => Promise<void>;
  /** True after an automatic sign-out, until someone signs in again. */
  idleSignedOut: boolean;
  refreshProfile: () => Promise<void>;
  resetPasswordForEmail: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  clearPasswordRecovery: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

// Read as the app loads, because Supabase removes the token from the address bar.
const urlParams = new URLSearchParams(window.location.hash.slice(1));
const recoveryToken = urlParams.get('type') === 'recovery' ? urlParams.get('access_token') : null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [idleSignedOut, setIdleSignedOut] = useState(false);
  const signingOut = useRef(false);

  const showSignedOut = useCallback((reason: SignOutReason) => {
    setUser(null);
    setSession(null);
    setProfile(null);
    setSchool(null);
    setIsPasswordRecovery(false);
    setLoading(false);
    setIdleSignedOut(reason === 'idle');
  }, []);

  const endSession = useCallback(
    async (reason: SignOutReason) => {
      // Hide the data first, so a slow network can't leave it on screen.
      signingOut.current = true;
      showSignedOut(reason);
      announceSignOut(reason);
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // session already gone server-side
      }
      signingOut.current = false;
    },
    [showSignedOut]
  );

  const signOut = useCallback(() => endSession('manual'), [endSession]);
  const signOutIdle = useCallback(() => endSession('idle'), [endSession]);

  async function loadProfile(userId: string) {
    try {
      const { data: profileData, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;

      if (!profileData) {
        setProfile(null);
        setSchool(null);
        return;
      }

      setProfile(profileData as Profile);

      if (profileData.school_id) {
        const { data: schoolData } = await supabase
          .from('schools')
          .select('*')
          .eq('id', profileData.school_id)
          .maybeSingle();
        setSchool(schoolData ?? null);
      } else {
        setSchool(null);
      }
    } catch (err) {
      console.error('Failed to load profile:', err);
      setProfile(null);
      setSchool(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};

    async function start() {
      // 1. Initial session check
      const expired = isIdleExpired();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      // A reset link starts a new session, so an old activity time must not end it.
      const fromResetLink = session !== null && session.access_token === recoveryToken;
      if (fromResetLink) saveLastActivity(Date.now());

      // Left idle too long, e.g. the tab was closed: sign out before loading any data.
      if (session && expired && !fromResetLink) {
        // Not awaited, so a slow network can't hold up the login page.
        void endSession('idle');
        subscribe();
        return;
      }

      if (!session) clearLastActivity();
      subscribe();
      setSession(session);
      setUser(session?.user ?? null);

      // CRITICAL FIX: Await the profile load BEFORE setting loading to false
      if (session?.user) {
        await loadProfile(session.user.id);
      }

      setLoading(false);
    }

    // 2. Auth state change listener
    function subscribe() {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        // Signing out can refresh the token first, which must not bring the user back.
        if (session && signingOut.current) return;

        if (event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
        } else if (event === 'SIGNED_OUT') {
          setIsPasswordRecovery(false);
        }

        setSession(session);
        setUser(session?.user ?? null);

        if (session?.user) {
          setIdleSignedOut(false);
          (async () => {
            await loadProfile(session.user.id);
            setLoading(false);
          })();
        } else {
          signingOut.current = false;
          clearLastActivity();
          setProfile(null);
          setSchool(null);
          setLoading(false);
        }
      });
      unsubscribe = () => subscription.unsubscribe();
    }

    // 3. Another tab signed out. It has ended the shared session, so only this tab's view is left.
    function handleStorage(event: StorageEvent) {
      if (event.key === SIGNED_OUT_KEY && event.newValue) {
        showSignedOut(event.newValue.startsWith('idle') ? 'idle' : 'manual');
      }
    }

    start();
    window.addEventListener('storage', handleStorage);
    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, [endSession, showSignedOut]);

  async function signIn(email: string, password: string): Promise<{ error: string | null }> {
    // Set before signing in: the timer starts as soon as Supabase reports the new session.
    saveLastActivity(Date.now());
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return { error: null };
  }

  async function refreshProfile() {
    if (user) await loadProfile(user.id);
  }

  async function resetPasswordForEmail(email: string): Promise<{ error: string | null }> {
    const redirectTo = `${window.location.origin}/reset-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) return { error: error.message };
    return { error: null };
  }

  async function updatePassword(newPassword: string): Promise<{ error: string | null }> {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { error: error.message };
    setIsPasswordRecovery(false);
    return { error: null };
  }

  function clearPasswordRecovery() {
    setIsPasswordRecovery(false);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        school,
        loading,
        isPasswordRecovery,
        signIn,
        signOut,
        signOutIdle,
        idleSignedOut,
        refreshProfile,
        resetPasswordForEmail,
        updatePassword,
        clearPasswordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
