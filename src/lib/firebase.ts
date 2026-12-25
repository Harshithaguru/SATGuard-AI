import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export const resolvedFirebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY?.trim() || firebaseAppletConfig.apiKey || '').trim(),
  authDomain: (
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || firebaseAppletConfig.authDomain || ''
  ).trim(),
  projectId: (
    import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || firebaseAppletConfig.projectId || ''
  ).trim(),
  storageBucket: (
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || firebaseAppletConfig.storageBucket || ''
  ).trim(),
  messagingSenderId: (
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    firebaseAppletConfig.messagingSenderId ||
    ''
  ).trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID?.trim() || firebaseAppletConfig.appId || '').trim(),
  firestoreDatabaseId: (
    import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
    firebaseAppletConfig.firestoreDatabaseId ||
    ''
  ).trim(),
};

const REQUIRED_CONFIG_MAP: Array<[keyof typeof resolvedFirebaseConfig, string]> = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
  ['firestoreDatabaseId', 'VITE_FIREBASE_DATABASE_ID'],
];

export const missingFirebaseConfigKeys: string[] = REQUIRED_CONFIG_MAP.filter(
  ([key]) => !resolvedFirebaseConfig[key]
).map(([, envName]) => envName);

export const firebaseConfigError: string | null =
  missingFirebaseConfigKeys.length > 0
    ? `Missing required Firebase configuration keys: ${missingFirebaseConfigKeys.join(', ')}. Check .env (VITE_FIREBASE_*) or firebase-applet-config.json.`
    : null;

if (firebaseConfigError) {
  console.error(`[SATGuard AI Firebase Config Error] ${firebaseConfigError}`);
}

const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);

function createFirestoreClient(): Firestore {
  const dbId = resolvedFirebaseConfig.firestoreDatabaseId || undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      dbId
    );
  } catch (err) {
    console.warn('initializeFirestore fell back to getFirestore:', err);
    return dbId ? getFirestore(app, dbId) : getFirestore(app);
  }
}

let preferRestTransport = false;

export function shouldPreferRest(): boolean {
  return preferRestTransport;
}

export function markWebChannelOffline(): void {
  preferRestTransport = true;
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAPPED_DIRECTOR_EMAIL = (
  import.meta.env.VITE_DEFAULT_DIRECTOR_EMAIL ?? ''
)
  .trim()
  .toLowerCase();

export function isConfiguredDirectorEmail(email: string | null | undefined): boolean {
  if (!BOOTSTRAPPED_DIRECTOR_EMAIL || !email) return false;
  return email.trim().toLowerCase() === BOOTSTRAPPED_DIRECTOR_EMAIL;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function probeRestReachability(): Promise<boolean> {
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${resolvedFirebaseConfig.projectId}/databases/${resolvedFirebaseConfig.firestoreDatabaseId}/documents/test/connection?key=${resolvedFirebaseConfig.apiKey}`
    );
    // Any HTTP response (including 403/404) confirms Firestore backend is live & reachable over HTTPS REST.
    return res.status > 0;
  } catch {
    return false;
  }
}

async function testConnection() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      getDocFromServer(doc(db, 'test', 'connection')),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('firestore-webchannel-timeout')), 5000);
      }),
    ]);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    const message = error instanceof Error ? error.message : String(error);

    // permission-denied confirms Firestore responded and security rules are active.
    if (code === 'permission-denied' || message.includes('Missing or insufficient permissions')) {
      return;
    }

    if (
      message.includes('the client is offline') ||
      message.includes('firestore-webchannel-timeout') ||
      message.includes('Could not reach Cloud Firestore backend') ||
      code === 'unavailable'
    ) {
      markWebChannelOffline();
      const reachable = await probeRestReachability();
      if (!reachable) {
        console.error('Please check your Firebase configuration.');
      }
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

void testConnection();
