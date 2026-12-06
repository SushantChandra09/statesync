import type { Device, Workspace } from "@prisma/client";
import {
  describePath,
  diffDocuments,
  mergeOperation,
  readSlot,
  reconstructDocument,
  repairWidgetOrder,
  slotsEqual,
  stampChanges,
  writeSlot,
  documentSchema,
  type Change,
  type DetectedConflict,
  type FieldVersions,
  type OperationResultDto,
  type Slot,
  type syncSchema,
  type resolveSchema,
  type WorkspaceDocument,
} from "@statesync/shared";
import type { z } from "zod";
import { toJson, type Database, type Transaction } from "../db";
import { HttpError, notFound } from "../errors";
import type { Realtime } from "../realtime";
import { documentOf } from "./dto";
import { audienceOf, lockWorkspace, readWorkspaceState } from "./workspaces";

type SyncInput = z.output<typeof syncSchema>;
type ResolveInput = z.output<typeof resolveSchema>;

interface WorkingState {
  document: WorkspaceDocument;
  fieldVersions: FieldVersions;
  version: number;
}

const workingStateOf = (workspace: Workspace): WorkingState => ({
  document: documentOf(workspace),
  fieldVersions: workspace.fieldVersions as unknown as FieldVersions,
  version: workspace.version,
});

const persistState = (transaction: Transaction, workspaceId: string, state: WorkingState) =>
  transaction.workspace.update({
    where: { id: workspaceId },
    data: { version: state.version, document: toJson(state.document), fieldVersions: toJson(state.fieldVersions), name: state.document.data.title || undefined },
  });

async function recordConflict(transaction: Transaction, workspaceId: string, operationId: string, deviceId: string, version: number, conflict: DetectedConflict) {
  const values = {
    operationId,
    localValue: toJson(conflict.local),
    remoteValue: toJson(conflict.remote),
    remoteDeviceId: conflict.remoteDeviceId,
    serverVersion: version,
  };
  const open = await transaction.conflict.findFirst({ where: { workspaceId, path: conflict.path, localDeviceId: deviceId, status: "OPEN" } });
  if (open) return (await transaction.conflict.update({ where: { id: open.id }, data: values })).id;
  return (await transaction.conflict.create({ data: { ...values, workspaceId, path: conflict.path, localDeviceId: deviceId, baseValue: toJson(conflict.base) } })).id;
}

export function createSyncService(database: Database, realtime: Realtime) {
  async function applyBatch(userId: string, device: Device, input: SyncInput) {
    return database.$transaction(
      async (transaction) => {
        const workspace = await lockWorkspace(transaction, userId, input.workspaceId, input.operations.length ? "EDITOR" : "VIEWER");
        let state = workingStateOf(workspace);
        const results: OperationResultDto[] = [];
        const applied: Change[] = [];
        const conflictIds: string[] = [];

        for (const operation of input.operations) {
          const previous = await transaction.stateOperation.findUnique({ where: { id: operation.operationId } });
          if (previous) {
            if (previous.workspaceId !== workspace.id || previous.deviceId !== device.id) {
              throw new HttpError(409, "OPERATION_ID_REUSED", "An operation identifier was reused");
            }
            results.push({ operationId: previous.id, status: previous.status as OperationResultDto["status"], duplicate: true, version: previous.resultVersion, conflictIds: previous.conflictIds, reason: previous.reason ?? undefined });
            continue;
          }
          const merge =
            operation.baseVersion > state.version
              ? { status: "rejected" as const, reason: "Base version is ahead of the server", conflicts: [], appliedChanges: [], ...state }
              : mergeOperation(state.document, state.fieldVersions, state.version, operation, device.id);
          state = { document: merge.document, fieldVersions: merge.fieldVersions, version: merge.version };
          const ids: string[] = [];
          for (const conflict of merge.conflicts) ids.push(await recordConflict(transaction, workspace.id, operation.operationId, device.id, state.version, conflict));
          await transaction.stateOperation.create({
            data: {
              id: operation.operationId,
              workspaceId: workspace.id,
              deviceId: device.id,
              baseVersion: operation.baseVersion,
              resultVersion: state.version,
              status: merge.status,
              reason: merge.reason,
              changes: toJson(operation.changes),
              conflictIds: ids,
              clientCreatedAt: new Date(operation.createdAt),
            },
          });
          applied.push(...merge.appliedChanges);
          conflictIds.push(...ids);
          results.push({ operationId: operation.operationId, status: merge.status, duplicate: false, version: state.version, conflictIds: ids, reason: merge.reason });
        }

        if (state.version !== workspace.version) {
          await persistState(transaction, workspace.id, state);
          const fields = [...new Set(applied.map((change) => describePath(change.path, state.document)))];
          const label = `Synced ${fields.slice(0, 3).join(", ")}${fields.length > 3 ? ` +${fields.length - 3}` : ""}`;
          await transaction.stateSnapshot.create({
            data: { workspaceId: workspace.id, deviceId: device.id, version: state.version, kind: "SYNC", label, document: toJson(state.document), changes: toJson(applied) },
          });
          await transaction.activityLog.create({ data: { userId, deviceId: device.id, workspaceId: workspace.id, type: "state.synced", message: `${device.name}: ${label}` } });
        }
        if (conflictIds.length) {
          await transaction.activityLog.create({
            data: { userId, deviceId: device.id, workspaceId: workspace.id, type: "conflict.detected", message: `${device.name} raised ${new Set(conflictIds).size} conflict(s)` },
          });
        }

        const sessionKey = { workspaceId: workspace.id, deviceId: device.id };
        const session = await transaction.session.findUnique({ where: { workspaceId_deviceId: sessionKey } });
        const freshContext = input.context && input.context.sequence > (session?.contextSequence ?? -1) ? input.context : null;
        const progress = {
          status: "ACTIVE" as const,
          pendingCount: input.remainingCount,
          lastSyncedVersion: state.version,
          lastActiveAt: new Date(),
          ...(freshContext ? { context: toJson(freshContext.value), contextSequence: freshContext.sequence } : {}),
        };
        await transaction.session.upsert({ where: { workspaceId_deviceId: sessionKey }, update: progress, create: { ...sessionKey, userId, ...progress } });
        await transaction.syncCursor.upsert({ where: { deviceId_workspaceId: sessionKey }, update: { lastVersion: state.version }, create: { ...sessionKey, lastVersion: state.version } });
        return { results, version: state.version, changed: state.version !== workspace.version, paths: applied.map((change) => change.path), conflictIds };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  }

  async function announce(workspaceId: string, event: string, payload: Record<string, unknown>) {
    for (const memberId of await audienceOf(database, workspaceId)) realtime.toUser(memberId, event, payload);
  }

  return {
    async synchronize(userId: string, device: Device, input: SyncInput) {
      const base = { workspaceId: input.workspaceId, deviceId: device.id };
      if (input.operations.length) await announce(input.workspaceId, "sync:started", { ...base, operations: input.operations.length });
      try {
        const outcome = await applyBatch(userId, device, input);
        if (outcome.changed) {
          const payload = { ...base, version: outcome.version, paths: outcome.paths };
          await announce(input.workspaceId, "state:changed", payload);
          await announce(input.workspaceId, "workspace:updated", payload);
        }
        if (outcome.conflictIds.length) await announce(input.workspaceId, "conflict:detected", { ...base, conflictIds: outcome.conflictIds });
        if (input.operations.length) await announce(input.workspaceId, "sync:completed", { ...base, version: outcome.version });
        return { results: outcome.results, state: await readWorkspaceState(database, userId, input.workspaceId, device.id) };
      } catch (error) {
        realtime.toUser(userId, "sync:failed", base);
        throw error;
      }
    },

    async checkpoint(userId: string, device: Device, workspaceId: string, label: string, expectedVersion: number) {
      await database.$transaction(async (transaction) => {
        const workspace = await lockWorkspace(transaction, userId, workspaceId, "EDITOR");
        assertVersion(workspace, expectedVersion);
        await transaction.workspace.update({ where: { id: workspaceId }, data: { savedVersion: workspace.version, savedDocument: toJson(workspace.document) } });
        await transaction.stateSnapshot.create({
          data: { workspaceId, deviceId: device.id, version: workspace.version, kind: "CHECKPOINT", label, document: toJson(workspace.document) },
        });
        await transaction.activityLog.create({ data: { userId, deviceId: device.id, workspaceId, type: "state.saved", message: `Saved version “${label}”` } });
      });
      await announce(workspaceId, "workspace:updated", { workspaceId, deviceId: device.id });
      return readWorkspaceState(database, userId, workspaceId, device.id);
    },

    async restore(userId: string, device: Device, workspaceId: string, snapshotId: string, expectedVersion: number) {
      const version = await database.$transaction(async (transaction) => {
        const workspace = await lockWorkspace(transaction, userId, workspaceId, "EDITOR");
        assertVersion(workspace, expectedVersion);
        const snapshot = await transaction.stateSnapshot.findFirst({ where: { id: snapshotId, workspaceId } });
        if (!snapshot) throw notFound("Version");
        const target = reconstructDocument(snapshot.document, workspace.name);
        if (target.issues.length) throw new HttpError(422, "VERSION_INCOMPLETE", "This version cannot be restored completely", target.issues);
        const current = workingStateOf(workspace);
        const changes = diffDocuments(current.document, target.document);
        if (!changes.length) return current.version;
        const state = { document: target.document, version: current.version + 1, fieldVersions: stampChanges(current.fieldVersions, changes, current.version + 1, device.id) };
        await persistState(transaction, workspaceId, state);
        const label = `Restored version ${snapshot.version}`;
        await transaction.stateSnapshot.create({ data: { workspaceId, deviceId: device.id, version: state.version, kind: "RESTORE", label, document: toJson(state.document), changes: toJson(changes) } });
        await transaction.activityLog.create({ data: { userId, deviceId: device.id, workspaceId, type: "state.restored", message: label } });
        return state.version;
      });
      await announce(workspaceId, "state:changed", { workspaceId, deviceId: device.id, version });
      return readWorkspaceState(database, userId, workspaceId, device.id);
    },

    async resolveConflict(userId: string, device: Device, conflictId: string, input: ResolveInput) {
      const found = await database.conflict.findFirst({ where: { id: conflictId, workspace: { members: { some: { userId } } } } });
      if (!found) throw notFound("Conflict");
      const version = await database.$transaction(async (transaction) => {
        const workspace = await lockWorkspace(transaction, userId, found.workspaceId, "EDITOR");
        const conflict = await transaction.conflict.findUniqueOrThrow({ where: { id: conflictId } });
        if (conflict.status !== "OPEN") throw new HttpError(409, "ALREADY_RESOLVED", "This conflict is already resolved");
        const current = workingStateOf(workspace);
        const latest = readSlot(current.document, conflict.path);
        if (!slotsEqual(latest, input.observedRemote as Slot)) {
          throw new HttpError(409, "STALE_CONFLICT", "The server value changed again. Review the latest value.", { latest });
        }
        if (input.choice === "manual" && input.value === undefined) throw new HttpError(400, "VALUE_REQUIRED", "Provide the merged value");
        const chosen: Slot = input.choice === "local" ? (conflict.localValue as unknown as Slot) : input.choice === "remote" ? latest : { present: true, value: input.value };
        let state = current;
        if (!slotsEqual(latest, chosen)) {
          const change: Change = { path: conflict.path, before: latest, after: chosen };
          const parsed = documentSchema.safeParse(repairWidgetOrder(writeSlot(current.document, conflict.path, chosen)));
          if (!parsed.success) throw new HttpError(422, "INVALID_VALUE", parsed.error.issues[0]?.message ?? "The merged value is not valid");
          state = { document: parsed.data, version: current.version + 1, fieldVersions: stampChanges(current.fieldVersions, [change], current.version + 1, device.id) };
          await persistState(transaction, workspace.id, state);
          await transaction.stateSnapshot.create({
            data: { workspaceId: workspace.id, deviceId: device.id, version: state.version, kind: "RESOLUTION", label: `Resolved ${describePath(conflict.path, state.document)}`, document: toJson(state.document), changes: toJson([change]) },
          });
        }
        const closed = { status: "RESOLVED" as const, resolvedValue: toJson(chosen), resolvedAt: new Date() };
        await transaction.conflict.update({ where: { id: conflictId }, data: { ...closed, resolution: input.choice } });
        if (input.alsoResolve?.length) {
          await transaction.conflict.updateMany({ where: { id: { in: input.alsoResolve, not: conflictId }, workspaceId: workspace.id, path: conflict.path, status: "OPEN" }, data: { ...closed, resolution: "superseded" } });
        }
        const author = await transaction.device.findUnique({ where: { id: conflict.localDeviceId } });
        const outcome = input.choice === "local" ? `kept the version from ${author?.name ?? "another device"}` : input.choice === "remote" ? "kept the saved version" : "merged manually";
        await transaction.activityLog.create({
          data: { userId, deviceId: device.id, workspaceId: workspace.id, type: "conflict.resolved", message: `Resolved ${describePath(conflict.path, state.document)}: ${outcome}` },
        });
        return state.version;
      });
      const payload = { workspaceId: found.workspaceId, deviceId: device.id, version, conflictId };
      await announce(found.workspaceId, "conflict:resolved", payload);
      await announce(found.workspaceId, "state:changed", payload);
      return readWorkspaceState(database, userId, found.workspaceId, device.id);
    },
  };
}

function assertVersion(workspace: Workspace, expectedVersion: number) {
  if (workspace.version !== expectedVersion) {
    throw new HttpError(409, "VERSION_MISMATCH", "The workspace changed on the server. Refresh and try again.", { version: workspace.version });
  }
}

export type SyncService = ReturnType<typeof createSyncService>;
