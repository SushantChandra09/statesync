import type { CapsuleDelta } from "@statesync/shared";

export interface Credentials {
  id: string;
  secret: string;
}

const credentialKey = (site: string) => `statesync:capsule:${site}`;
const deviceKey = "statesync:device";
const memory = new Map<string, CapsuleDelta>();

export function readCredentials(site: string): Credentials | null {
  try {
    const raw = localStorage.getItem(credentialKey(site));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && "id" in parsed && "secret" in parsed && typeof parsed.id === "string" && typeof parsed.secret === "string") return { id: parsed.id, secret: parsed.secret };
  } catch {
    return null;
  }
  return null;
}

export function writeCredentials(site: string, credentials: Credentials | null) {
  try {
    if (credentials) localStorage.setItem(credentialKey(site), JSON.stringify(credentials));
    else localStorage.removeItem(credentialKey(site));
  } catch {
    return;
  }
}

export function deviceId(): string {
  try {
    const existing = localStorage.getItem(deviceKey);
    if (existing) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(deviceKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

export function deviceLabel(agent = navigator.userAgent): string {
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const system = /Android/.test(agent) ? "Android" : /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Windows/.test(agent) ? "Windows" : /Mac OS X/.test(agent) ? "Mac" : /Linux/.test(agent) ? "Linux" : "device";
  return `${browser} on ${system}`;
}

export function mergeDeltas(first: CapsuleDelta, second: CapsuleDelta): CapsuleDelta {
  return {
    device: second.device,
    fields: { ...first.fields, ...second.fields },
    custom: { ...first.custom, ...second.custom },
    route: second.route ?? first.route,
    scroll: { ...first.scroll, ...second.scroll },
  };
}

const openDatabase = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("statesync-sdk", 1);
    request.onupgradeneeded = () => void request.result.createObjectStore("pending");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const run = async <T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const request = action(database.transaction("pending", mode).objectStore("pending"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).finally(() => database.close());
};

export async function readPending(id: string): Promise<CapsuleDelta | null> {
  try {
    return ((await run("readonly", (store) => store.get(id))) as CapsuleDelta | undefined) ?? null;
  } catch {
    return memory.get(id) ?? null;
  }
}

export async function writePending(id: string, delta: CapsuleDelta | null): Promise<void> {
  if (delta) memory.set(id, delta);
  else memory.delete(id);
  try {
    if (delta) await run("readwrite", (store) => store.put(delta, id));
    else await run("readwrite", (store) => store.delete(id));
  } catch {
    return;
  }
}
