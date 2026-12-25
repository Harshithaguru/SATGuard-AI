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
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, isConfiguredDirectorEmail } from '../lib/firebase.ts';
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
  isFlightDirector: boolean;
  authBusy: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (fullName: string, email: string, password: string, assignedSat: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshAuthProfile: () => Promise<void>;
  saveOwnPreferences: (fullName: string, assignedSat: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<OperatorProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const inflightHydrateRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);

  const hydrateProfile = useCallback(async (firebaseUser: User, preferredName?: string, preferredSat?: string) => {
    if (inflightHydrateRef.current?.uid === firebaseUser.uid && !preferredName) {
      return inflightHydrateRef.current.promise;
    }

    const run = (async () => {
      if (!firebaseUser.emailVerified) {
        setProfile({
          id: firebaseUser.uid,
          full_name: preferredName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Operator',
          email: firebaseUser.email || '',
          role: 'telemetry_analyst',
          assigned_satellite_id: preferredSat || 'SAT-ALPHA-01',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        return;
      }

      try {
        const existing = await getOperatorProfile(firebaseUser.uid);
        if (existing) {
          setProfile(existing);
          return;
        }
        const created = await createOperatorProfile({
          uid: firebaseUser.uid,
          fullName: preferredName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Orbital Operator',
          email: firebaseUser.email || '',
          emailVerified: firebaseUser.emailVerified,
          assignedSatelliteId: preferredSat || 'SAT-ALPHA-01',
        });
        setProfile(created);
      } catch (err) {
        console.error('Failed to hydrate operator profile:', err);
        const isBootstrap =
          firebaseUser.emailVerified && isConfiguredDirectorEmail(firebaseUser.email);
        setProfile({
          id: firebaseUser.uid,
          full_name: preferredName || firebaseUser.displayName || 'Orbital Operator',
          email: firebaseUser.email || '',
          role: isBootstrap ? 'flight_director' : 'telemetry_analyst',
          assigned_satellite_id: preferredSat || 'SAT-ALPHA-01',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
    })();

    inflightHydrateRef.current = { uid: firebaseUser.uid, promise: run };
    try {
      await run;
    } finally {
      if (inflightHydrateRef.current?.promise === run) {
        inflightHydrateRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        await hydrateProfile(firebaseUser);
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [hydrateProfile]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const registerWithEmail = useCallback(
    async (fullName: string, email: string, password: string, assignedSat: string) => {
      setAuthBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        await sendEmailVerification(cred.user);
        await hydrateProfile(cred.user, fullName.trim(), assignedSat);
      } finally {
        setAuthBusy(false);
      }
    },
    [hydrateProfile]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      setProfile(null);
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

  const isFlightDirector =
    Boolean(user?.emailVerified && isConfiguredDirectorEmail(user.email)) ||
    profile?.role === 'flight_director';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        isFlightDirector,
        authBusy,
        signInWithEmail,
        registerWithEmail,
        signInWithGoogle,
        logout,
        resendVerification,
        refreshAuthProfile,
        saveOwnPreferences,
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
