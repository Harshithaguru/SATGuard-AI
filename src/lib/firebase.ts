import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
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
      `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/test/connection?key=${firebaseConfig.apiKey}`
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
