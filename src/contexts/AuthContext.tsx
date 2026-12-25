import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  firebaseConfigError,
  googleProvider,
  isConfiguredDirectorEmail,
} from '../lib/firebase.ts';
import {
  createOperatorProfile,
  getOperatorProfile,
  updateOwnOperatorProfile,
} from '../lib/firestoreService.ts';
import type { OperatorProfile } from '../types/orbital.ts';

interface AuthContextValue {
  user: User | null;
  profile: OperatorProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  profileWarning: string | null;
  isFlightDirector: boolean;
  authBusy: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    fullName: string,
    email: string,
    password: string,
    assignedSat: string
  ) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  logout: () => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshAuthProfile: () => Promise<void>;
  saveOwnPreferences: (fullName: string, assignedSat: string) => Promise<void>;
  dismissProfileWarning: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function buildFallbackProfile(
  firebaseUser: User,
  preferredName?: string,
  preferredSat?: string
): OperatorProfile {
  const isBootstrap =
    firebaseUser.emailVerified && isConfiguredDirectorEmail(firebaseUser.email);
  return {
    id: firebaseUser.uid,
    full_name:
      preferredName ||
      firebaseUser.displayName ||
      firebaseUser.email?.split('@')[0] ||
      'Orbital Operator',
    email: firebaseUser.email || '',
    role: isBootstrap ? 'flight_director' : 'telemetry_analyst',
    assigned_satellite_id: preferredSat || 'SAT-ALPHA-01',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function summarizeProfileError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Signed in successfully, but Firestore denied access to your operator profile (permission-denied). Running with a temporary Telemetry Analyst session profile — check Firestore rules deployment and email verification.';
  }
  if (raw.includes('unavailable') || raw.includes('offline') || raw.includes('timed out')) {
    return 'Signed in successfully, but Firestore could not be reached right now. Continuing with an in-memory session profile until connectivity recovers.';
  }
  return 'Signed in successfully, but loading your saved Firestore profile failed. Continuing with a temporary session profile.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<OperatorProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileWarning, setProfileWarning] = useState<string | null>(firebaseConfigError);
  const [authBusy, setAuthBusy] = useState(false);
  const inflightHydrateRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);

  const hydrateProfile = useCallback(
    async (firebaseUser: User, preferredName?: string, preferredSat?: string) => {
      if (inflightHydrateRef.current?.uid === firebaseUser.uid && !preferredName) {
        return inflightHydrateRef.current.promise;
      }

      setProfileLoading(true);
      const run = (async () => {
        if (!firebaseUser.emailVerified) {
          setProfileWarning(null);
          setProfile(buildFallbackProfile(firebaseUser, preferredName, preferredSat));
          return;
        }

        try {
          const existing = await getOperatorProfile(firebaseUser.uid);
          if (existing) {
            const isBootstrap = isConfiguredDirectorEmail(firebaseUser.email);
            setProfile(
              isBootstrap && existing.role !== 'flight_director'
                ? { ...existing, role: 'flight_director' }
                : existing
            );
            setProfileWarning(
              isBootstrap && existing.role !== 'flight_director'
                ? `Your email matches VITE_DEFAULT_DIRECTOR_EMAIL, but Firestore users/${firebaseUser.uid}.role is still "${existing.role}". Set role to "flight_director" in Firebase Console to unlock director writes.`
                : null
            );
            return;
          }

          const created = await createOperatorProfile({
            uid: firebaseUser.uid,
            fullName:
              preferredName ||
              firebaseUser.displayName ||
              firebaseUser.email?.split('@')[0] ||
              'Orbital Operator',
            email: firebaseUser.email || '',
            emailVerified: firebaseUser.emailVerified,
            assignedSatelliteId: preferredSat || 'SAT-ALPHA-01',
          });
          const isBootstrap = isConfiguredDirectorEmail(firebaseUser.email);
          setProfile(isBootstrap ? { ...created, role: 'flight_director' } : created);
          setProfileWarning(
            isBootstrap
              ? `Account provisioned as telemetry_analyst per Firestore rules. To unlock Flight Director Firestore writes, update users/${firebaseUser.uid}.role to "flight_director" in Firebase Console.`
              : null
          );
        } catch (err) {
          console.error('[SATGuard AI Auth] Failed to hydrate operator profile:', err);
          setProfile(buildFallbackProfile(firebaseUser, preferredName, preferredSat));
          setProfileWarning(summarizeProfileError(err));
        } finally {
          setProfileLoading(false);
        }
      })();

      inflightHydrateRef.current = { uid: firebaseUser.uid, promise: run };
      try {
        await run;
      } finally {
        if (inflightHydrateRef.current?.promise === run) {
          inflightHydrateRef.current = null;
        }
        setProfileLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;

    getRedirectResult(auth).catch((err) => {
      console.error('[SATGuard AI Auth] Redirect sign-in error:', err);
    });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      setUser(firebaseUser);
      if (firebaseUser) {
        await hydrateProfile(firebaseUser);
      } else {
        setProfile(null);
        setProfileLoading(false);
        setProfileWarning(firebaseConfigError);
      }
      if (active) {
        setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [hydrateProfile]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthBusy(true);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        setUser(cred.user);
        await hydrateProfile(cred.user);
      } catch (err) {
        console.error('[SATGuard AI Auth] Email sign-in failed:', err);
        throw err;
      } finally {
        setAuthBusy(false);
      }
    },
    [hydrateProfile]
  );

  const registerWithEmail = useCallback(
    async (fullName: string, email: string, password: string, assignedSat: string) => {
      setAuthBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        try {
          await updateProfile(cred.user, { displayName: fullName.trim() });
        } catch (profileErr) {
          console.warn('[SATGuard AI Auth] Display name update warning:', profileErr);
        }
        try {
          await sendEmailVerification(cred.user);
        } catch (verifyErr) {
          console.warn('[SATGuard AI Auth] Verification email could not be sent:', verifyErr);
        }
        setUser(cred.user);
        await hydrateProfile(cred.user, fullName.trim(), assignedSat);
      } catch (err) {
        console.error('[SATGuard AI Auth] Registration failed:', err);
        throw err;
      } finally {
        setAuthBusy(false);
      }
    },
    [hydrateProfile]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setUser(cred.user);
      await hydrateProfile(cred.user);
    } catch (err) {
      console.error('[SATGuard AI Auth] Google popup sign-in failed:', err);
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, [hydrateProfile]);

  const signInWithGoogleRedirect = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      console.error('[SATGuard AI Auth] Google redirect sign-in failed:', err);
      setAuthBusy(false);
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      setProfile(null);
      setProfileWarning(firebaseConfigError);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshAuthProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    if (auth.currentUser) {
      setUser(auth.currentUser);
      await hydrateProfile(auth.currentUser);
    }
  }, [hydrateProfile]);

  const saveOwnPreferences = useCallback(
    async (fullName: string, assignedSat: string) => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;
      await updateOwnOperatorProfile(auth.currentUser.uid, {
        full_name: fullName,
        assigned_satellite_id: assignedSat,
      });
      await hydrateProfile(auth.currentUser);
    },
    [hydrateProfile]
  );

  const dismissProfileWarning = useCallback(() => {
    setProfileWarning(null);
  }, []);

  const isFlightDirector =
    Boolean(user?.emailVerified && isConfiguredDirectorEmail(user.email)) ||
    profile?.role === 'flight_director';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileLoading,
        profileWarning,
        isFlightDirector,
        authBusy,
        signInWithEmail,
        registerWithEmail,
        signInWithGoogle,
        signInWithGoogleRedirect,
        logout,
        resendVerification,
        refreshAuthProfile,
        saveOwnPreferences,
        dismissProfileWarning,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
