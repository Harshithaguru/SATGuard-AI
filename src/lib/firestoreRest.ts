import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase.ts';

const DOCS_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

let preferRestTransport = false;

export function shouldPreferRest(): boolean {
  return preferRestTransport;
}

export function markWebChannelOffline(): void {
  preferRestTransport = true;
}

export function isOfflineError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return (
    code === 'unavailable' ||
    message.includes('the client is offline') ||
    message.includes('Could not reach Cloud Firestore backend') ||
    message.includes('network-request-failed')
  );
}

type RestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: RestValue[] } }
  | { mapValue: { fields?: Record<string, RestValue> } };

export function toRestValue(value: unknown): RestValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toRestValue(item)) } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, RestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toRestValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function fromRestValue(val: RestValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((item) => fromRestValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromRestValue(v);
    }
    return out;
  }
  return undefined;
}

export function decodeRestDoc(docJson: {
  name?: string;
  fields?: Record<string, RestValue>;
}): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docJson.fields || {})) {
    result[k] = fromRestValue(v);
  }
  return result;
}

async function getAuthHeaders(): Promise<HeadersInit> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function docName(relativePath: string): string {
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${relativePath}`;
}

export async function restGetDoc(relativePath: string): Promise<Record<string, unknown> | null> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${DOCS_BASE}/${relativePath}?key=${firebaseConfig.apiKey}`, {
    method: 'GET',
    headers,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST GET ${res.status}: ${text}`);
  }
  const json = await res.json();
  return decodeRestDoc(json);
}

export interface RestCommitWrite {
  relativePath: string;
  fields: Record<string, unknown>;
  serverTimeFields?: string[];
  updateMaskFields?: string[];
}

export async function restCommitWrites(writes: RestCommitWrite[]): Promise<void> {
  const headers = await getAuthHeaders();
  const payload = {
    writes: writes.map((w) => {
      const encodedFields: Record<string, RestValue> = {};
      for (const [k, v] of Object.entries(w.fields)) {
        if (v !== undefined) encodedFields[k] = toRestValue(v);
      }
      const entry: Record<string, unknown> = {
        update: {
          name: docName(w.relativePath),
          fields: encodedFields,
        },
      };
      if (w.updateMaskFields && w.updateMaskFields.length > 0) {
        entry.updateMask = { fieldPaths: w.updateMaskFields };
      }
      if (w.serverTimeFields && w.serverTimeFields.length > 0) {
        entry.updateTransforms = w.serverTimeFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        }));
      }
      return entry;
    }),
  };

  const res = await fetch(`${DOCS_BASE}:commit?key=${firebaseConfig.apiKey}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST COMMIT ${res.status}: ${text}`);
  }
}

export async function restDeleteDoc(relativePath: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${DOCS_BASE}/${relativePath}?key=${firebaseConfig.apiKey}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`Firestore REST DELETE ${res.status}: ${text}`);
  }
}

export async function restRunQuery(structuredQuery: Record<string, unknown>): Promise<
  Array<{ id: string; data: Record<string, unknown> }>
> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${DOCS_BASE}:runQuery?key=${firebaseConfig.apiKey}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore REST QUERY ${res.status}: ${text}`);
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, RestValue> };
  }>;
  return rows
    .filter((row) => Boolean(row.document?.name))
    .map((row) => {
      const fullName = row.document!.name!;
      const id = fullName.split('/').pop() || '';
      return {
        id,
        data: decodeRestDoc(row.document!),
      };
    });
}
