import {
  composeChanges,
  createDefaultContext,
  diffDocuments,
  documentSchema,
  reconstructContext,
  reconstructDocument,
  repairWidgetOrder,
  replayOperations,
  type ConflictDto,
  type OperationResultDto,
  type OperationalContext,
  type RecoveryDto,
  type SessionDto,
  type StageId,
  type WorkspaceDocument,
  type WorkspaceRole,
  type WorkspaceStateDto,
} from "@statesync/shared";
import { ApiError, type EngineTransport } from "../lib/api-client";
import { replicaKey, type QueuedOperation, type ReplicaRecord, type StateSyncStore } from "./store";

export type SyncStatus = "synced" | "pending" | "syncing" | "offline" | "error";

export interface Interruption {
  stage: StageId;
  lastAction: string;
  pending: number;
}

export interface EngineSnapshot {
  ready: boolean;
  loadError: string | null;
  online: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  name: string;
  role: WorkspaceRole;
  document: WorkspaceDocument;
  savedDocument: WorkspaceDocument;
  context: OperationalContext;
  version: number;
  savedVersion: number;
  sessionId: string | null;
  queue: QueuedOperation[];
  openConflicts: ConflictDto[];
  lastSyncedAt: string | null;
  lastResults: OperationResultDto[];
  recovery: RecoveryDto | null;
  newerSession: SessionDto | null;
  interruption: Interruption | null;
}

export interface EngineOptions {
  scope: string;
  workspaceId: string;
  store: StateSyncStore;
  transport: EngineTransport;
  isOnline: () => boolean;
  syncDelay?: number;
  coalesceWindow?: number;
  onQueuedOffline?: () => void;
  interrupted?: () => Promise<boolean>;
}

const BATCH_SIZE = 50;

export class WorkspaceEngine {
  private replica: ReplicaRecord | null = null;
  private queue: QueuedOperation[] = [];
  private snapshot: EngineSnapshot;
  private listeners = new Set<() => void>();
  private writes: Promise<unknown> = Promise.resolve();
  private syncing: Promise<void> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private contextTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private disposed = false;
  readonly key: string;

  constructor(private readonly options: EngineOptions) {
    this.key = replicaKey(options.scope, options.workspaceId);
    const placeholder = reconstructDocument(null, "Workspace").document;
    this.snapshot = {
      ready: false,
      loadError: null,
      online: options.isOnline(),
      syncStatus: "synced",
      syncError: null,
      name: "",
      role: "OWNER",
      document: placeholder,
      savedDocument: placeholder,
      context: createDefaultContext(options.workspaceId),
      version: 0,
      savedVersion: 0,
      sessionId: null,
      queue: [],
      openConflicts: [],
      lastSyncedAt: null,
      lastResults: [],
      recovery: null,
      newerSession: null,
      interruption: null,
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  get workspaceId() {
    return this.options.workspaceId;
  }

  async load(): Promise<void> {
    this.disposed = false;
    const stored = await this.options.store.replicas.get(this.key);
    this.queue = await this.options.store.queuedFor(this.key);
    if (stored) {
      const content = reconstructDocument(stored.serverDocument, stored.name);
      const view = reconstructContext(stored.context, stored.workspaceId, content.document);
      this.replica = { ...stored, serverDocument: content.document, context: view.context };
      const interrupted = (await this.options.interrupted?.()) ?? false;
      const interruption = interrupted ? { stage: view.context.stage, lastAction: view.context.lastAction, pending: this.queue.length } : null;
      this.publish({ ready: true, interruption });
    }
    if (!this.options.isOnline()) {
      if (!stored) this.publish({ loadError: "This workspace has not been opened on this device yet. Connect once to download it." });
      else this.publish({});
      return;
    }
    try {
      if (!stored) await this.initialize();
      else {
        await this.synchronize();
        await this.findNewerSession();
      }
    } catch (error) {
      if (!this.replica) this.publish({ loadError: error instanceof Error ? error.message : "The workspace could not be loaded" });
    }
  }

  private async initialize() {
    const { transport, workspaceId } = this.options;
    const state = await transport.fetchState(workspaceId);
    const source = state.context ? undefined : (await transport.listSessions()).find((session) => session.workspaceId === workspaceId);
    const recovery = source ? await transport.recover(source.id, this.queue.length) : null;
    const current = recovery?.state ?? state;
    const context = current.context?.value ?? createDefaultContext(workspaceId);
    this.replica = {
      ...this.replicaFrom(current),
      context: reconstructContext(context, workspaceId, current.document).context,
      contextSequence: current.context?.sequence ?? 0,
      contextDirty: !current.context,
    };
    await this.persistReplica();
    this.publish({ ready: true, recovery });
    if (this.replica.contextDirty) await this.synchronize();
  }

  private replicaFrom(state: WorkspaceStateDto): Omit<ReplicaRecord, "context" | "contextSequence" | "contextDirty"> {
    return {
      key: this.key,
      scope: this.options.scope,
      workspaceId: state.workspaceId,
      name: state.name,
      role: state.role,
      serverDocument: state.document,
      savedDocument: state.savedDocument,
      version: state.version,
      savedVersion: state.savedVersion,
      sessionId: state.sessionId,
      openConflicts: state.openConflicts,
      lastSyncedAt: new Date().toISOString(),
    };
  }

  private async findNewerSession() {
    const sessions = await this.options.transport.listSessions();
    const mine = sessions.find((session) => session.workspaceId === this.workspaceId && session.id === this.replica?.sessionId);
    const latest = sessions.find((session) => session.workspaceId === this.workspaceId);
    const newer = latest && mine && latest.id !== mine.id && latest.lastActiveAt > mine.lastActiveAt ? latest : null;
    this.publish({ newerSession: newer });
  }

  async resumeFrom(sessionId: string): Promise<RecoveryDto> {
    await this.synchronize();
    const recovery = await this.options.transport.recover(sessionId, this.queue.length);
    const sequence = recovery.state.context?.sequence ?? Date.now();
    this.adopt(recovery.state);
    if (this.replica) {
      const document = this.workingDocument();
      this.replica.context = reconstructContext(recovery.reconstruction.context, this.workspaceId, document).context;
      this.replica.contextSequence = sequence;
      this.replica.contextDirty = false;
    }
    await this.persistReplica();
    this.publish({ recovery, newerSession: null });
    return recovery;
  }

  dismissInterruption() {
    this.publish({ interruption: null });
  }

  dismissRecovery() {
    this.publish({ recovery: null, newerSession: null });
  }

  edit(label: string, mutate: (draft: WorkspaceDocument) => void): boolean {
    if (!this.replica || this.replica.role === "VIEWER") return false;
    const before = this.workingDocument();
    const draft = structuredClone(before);
    mutate(draft);
    const next = repairWidgetOrder(draft);
    if (!documentSchema.safeParse(next).success) return false;
    const changes = diffDocuments(before, next);
    if (!changes.length) return false;
    const now = Date.now();
    const last = this.queue.at(-1);
    const samePaths = last && last.changes.length === changes.length && changes.every((change) => last.changes.some((entry) => entry.path === change.path));
    if (last && !last.attempted && samePaths && now - last.updatedAt < (this.options.coalesceWindow ?? 2500)) {
      const composed = composeChanges(last.changes, changes);
      if (composed.length) {
        const merged = { ...last, changes: composed, label, updatedAt: now };
        this.queue = [...this.queue.slice(0, -1), merged];
        this.write(() => this.options.store.operations.put(merged));
      } else {
        this.queue = this.queue.slice(0, -1);
        this.write(() => this.options.store.operations.delete(last.operationId));
      }
    } else {
      const operation: QueuedOperation = {
        operationId: crypto.randomUUID(),
        key: this.key,
        scope: this.options.scope,
        position: (last?.position ?? now) + 1,
        attempted: false,
        baseVersion: this.queue[0]?.baseVersion ?? this.replica.version,
        createdAt: new Date(now).toISOString(),
        updatedAt: now,
        label,
        changes,
      };
      this.queue = [...this.queue, operation];
      this.write(() => this.options.store.operations.put(operation));
    }
    this.updateContext({ lastAction: label });
    if (!this.options.isOnline()) this.options.onQueuedOffline?.();
    return true;
  }

  updateContext(patch: Partial<OperationalContext>) {
    if (!this.replica) return;
    this.replica = {
      ...this.replica,
      context: { ...this.replica.context, ...patch },
      contextSequence: Math.max(this.replica.contextSequence + 1, Date.now()),
      contextDirty: true,
    };
    this.publish({});
    if (this.contextTimer) clearTimeout(this.contextTimer);
    this.contextTimer = setTimeout(() => void this.persistReplica(), 200);
    this.scheduleSync();
  }

  scheduleSync(delay = this.options.syncDelay ?? 900) {
    if (this.disposed || !this.options.isOnline()) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.synchronize(), delay);
  }

  networkChanged() {
    this.failures = 0;
    this.publish({ syncError: null });
    if (this.options.isOnline()) void this.synchronize();
    else if (this.syncTimer) clearTimeout(this.syncTimer);
  }

  synchronize(): Promise<void> {
    if (this.syncing) return this.syncing;
    this.syncing = this.runSync().finally(() => {
      this.syncing = null;
      this.publish({});
    });
    this.publish({});
    return this.syncing;
  }

  private async runSync() {
    await this.flush();
    if (!this.replica || !this.options.isOnline()) return;
    try {
      do {
        const batch = this.queue.slice(0, BATCH_SIZE);
        if (!batch.length && !this.replica.contextDirty) {
          this.adopt(await this.options.transport.fetchState(this.workspaceId));
          break;
        }
        const sentIds = new Set(batch.map((operation) => operation.operationId));
        this.queue = this.queue.map((operation) => (sentIds.has(operation.operationId) ? { ...operation, attempted: true } : operation));
        await this.write(() => this.options.store.operations.bulkPut(this.queue.slice(0, batch.length)));
        const sequence = this.replica.contextSequence;
        const response = await this.options.transport.sync({
          workspaceId: this.workspaceId,
          operations: batch.map(({ operationId, baseVersion, createdAt, changes }) => ({ operationId, baseVersion, createdAt, changes })),
          context: this.replica.contextDirty ? { sequence, value: this.replica.context } : undefined,
          remainingCount: this.queue.length - batch.length,
        });
        this.queue = this.queue.filter((operation) => !sentIds.has(operation.operationId));
        await this.write(() => this.options.store.operations.bulkDelete([...sentIds]));
        this.adopt(response.state);
        if (this.replica.contextSequence === sequence) this.replica.contextDirty = false;
        const rejected = response.results.find((result) => result.status === "rejected");
        this.publish({
          lastResults: response.results.length ? response.results : this.snapshot.lastResults,
          syncError: rejected ? `A change was rejected by the server: ${rejected.reason ?? "invalid"}` : null,
        });
      } while (this.queue.length && this.options.isOnline() && !this.disposed);
      this.failures = 0;
      await this.persistReplica();
      if (this.queue.length || this.replica.contextDirty) this.scheduleSync();
    } catch (error) {
      const retryable = error instanceof ApiError && error.retryable;
      if (error instanceof ApiError && error.code === "INSUFFICIENT_ROLE") {
        await this.options.transport.fetchState(this.workspaceId).then((state) => this.adopt(state), () => undefined);
      }
      this.publish({ syncError: error instanceof Error ? error.message : "Synchronization failed" });
      if (retryable && this.options.isOnline()) {
        this.failures += 1;
        this.scheduleSync(Math.min(30_000, 1000 * 2 ** (this.failures - 1)));
      }
    }
  }

  adopt(state: WorkspaceStateDto) {
    if (!this.replica) return;
    if (state.role !== this.replica.role) this.replica = { ...this.replica, role: state.role };
    if (state.version < this.replica.version) return this.publish({});
    this.replica = { ...this.replica, ...this.replicaFrom(state) };
    this.publish({});
  }

  async refresh() {
    if (this.queue.length || this.replica?.contextDirty) await this.synchronize();
    else if (this.options.isOnline()) {
      this.adopt(await this.options.transport.fetchState(this.workspaceId));
      await this.persistReplica();
    }
  }

  async discardPending() {
    const ids = this.queue.map((operation) => operation.operationId);
    this.queue = [];
    await this.write(() => this.options.store.operations.bulkDelete(ids));
    this.publish({ syncError: null });
    if (this.options.isOnline()) await this.synchronize();
  }

  async flush() {
    if (this.contextTimer) {
      clearTimeout(this.contextTimer);
      this.contextTimer = null;
      await this.persistReplica();
    }
    await this.writes;
  }

  dispose() {
    this.disposed = true;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    void this.flush();
  }

  private workingDocument(): WorkspaceDocument {
    return this.replica ? replayOperations(this.replica.serverDocument, this.queue) : this.snapshot.document;
  }

  private write(task: () => Promise<unknown>): Promise<unknown> {
    this.writes = this.writes.then(task).catch(() => this.publish({ syncError: "This browser could not save the change locally" }));
    return this.writes;
  }

  private persistReplica() {
    const record = this.replica;
    return record ? this.write(() => this.options.store.replicas.put(record)) : Promise.resolve();
  }

  private publish(patch: Partial<EngineSnapshot>) {
    const next = { ...this.snapshot, ...patch };
    const online = this.options.isOnline();
    const replica = this.replica;
    this.snapshot = {
      ...next,
      online,
      queue: this.queue,
      syncStatus: !online ? "offline" : this.syncing ? "syncing" : next.syncError ? "error" : this.queue.length ? "pending" : "synced",
      ...(replica
        ? {
            name: replica.name,
            role: replica.role ?? "OWNER",
            document: this.workingDocument(),
            savedDocument: replica.savedDocument,
            context: replica.context,
            version: replica.version,
            savedVersion: replica.savedVersion,
            sessionId: replica.sessionId,
            openConflicts: replica.openConflicts,
            lastSyncedAt: replica.lastSyncedAt,
          }
        : {}),
    };
    this.listeners.forEach((listener) => listener());
  }
}
