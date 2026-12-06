import type { ConflictDto, OperationalContext, Operation, WorkspaceDocument, WorkspaceRole } from "@statesync/shared";
import Dexie, { type Table } from "dexie";

export interface ReplicaRecord {
  key: string;
  scope: string;
  workspaceId: string;
  name: string;
  role?: WorkspaceRole;
  serverDocument: WorkspaceDocument;
  savedDocument: WorkspaceDocument;
  version: number;
  savedVersion: number;
  context: OperationalContext;
  contextSequence: number;
  contextDirty: boolean;
  sessionId: string | null;
  openConflicts: ConflictDto[];
  lastSyncedAt: string | null;
}

export interface QueuedOperation extends Operation {
  key: string;
  scope: string;
  position: number;
  attempted: boolean;
  label: string;
  updatedAt: number;
}

export interface CacheRecord {
  key: string;
  value: unknown;
}

export class StateSyncStore extends Dexie {
  replicas!: Table<ReplicaRecord, string>;
  operations!: Table<QueuedOperation, string>;
  cache!: Table<CacheRecord, string>;

  constructor(name = "statesync") {
    super(name);
    this.version(1).stores({ replicas: "key, scope", operations: "operationId, key, scope", cache: "key" });
  }

  async read<T>(key: string): Promise<T | null> {
    return ((await this.cache.get(key))?.value as T | undefined) ?? null;
  }

  async write(key: string, value: unknown): Promise<void> {
    await this.cache.put({ key, value });
  }

  queuedFor(key: string): Promise<QueuedOperation[]> {
    return this.operations.where("key").equals(key).sortBy("position");
  }
}

export const replicaKey = (scope: string, workspaceId: string) => `${scope}:${workspaceId}`;
