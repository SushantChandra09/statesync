import { WorkspaceEngine } from "@/engine/workspace-engine";
import { api } from "./auth";
import { localStore } from "./store";
import { ApiError } from "./api-client";

export const activeEngines = new Set<string>();

export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const value = await load();
    await localStore.write(key, value);
    return value;
  } catch (error) {
    const fallback = error instanceof ApiError && error.retryable ? await localStore.read<T>(key) : null;
    if (fallback === null) throw error;
    return fallback;
  }
}

export async function flushQueuedWorkspaces(scope: string) {
  if (!navigator.onLine) return;
  const queued = await localStore.operations.where("scope").equals(scope).toArray();
  for (const key of new Set(queued.map((operation) => operation.key))) {
    const workspaceId = key.slice(scope.length + 1);
    if (activeEngines.has(workspaceId)) continue;
    const engine = new WorkspaceEngine({ scope, workspaceId, store: localStore, transport: api, isOnline: () => navigator.onLine });
    await engine.load();
    engine.dispose();
  }
}

export function requestBackgroundSync() {
  void navigator.serviceWorker?.ready
    .then((registration) => (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync?.register("statesync-flush"))
    .catch(() => undefined);
}
