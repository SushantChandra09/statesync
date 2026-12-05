import { applyChanges, isEqual, isRecord, readSlot, slotsEqual, writeSlot, type Change, type Operation, type Slot } from "./changes";
import { documentSchema, type WorkspaceDocument } from "./schema";

export interface FieldStamp {
  version: number;
  deviceId: string;
  at: string;
  removedValue?: unknown;
}
export type FieldVersions = Record<string, FieldStamp>;

export interface DetectedConflict {
  path: string;
  base: Slot;
  local: Slot;
  remote: Slot;
  remoteDeviceId: string | null;
}

export interface MergeResult {
  status: "applied" | "partial" | "conflicted" | "noop" | "rejected";
  document: WorkspaceDocument;
  fieldVersions: FieldVersions;
  version: number;
  appliedChanges: Change[];
  conflicts: DetectedConflict[];
  reason?: string;
}

const isAncestor = (ancestor: string, path: string) => path.startsWith(`${ancestor}.`);

export function findLatestStamp(fieldVersions: FieldVersions, path: string): FieldStamp | undefined {
  let latest: FieldStamp | undefined;
  for (const [candidate, stamp] of Object.entries(fieldVersions)) {
    const related = candidate === path || isAncestor(candidate, path) || isAncestor(path, candidate);
    if (related && (!latest || stamp.version > latest.version)) latest = stamp;
  }
  return latest;
}

export function mergeIdList(base: string[], local: string[], remote: string[]): string[] | null {
  const removed = new Set(base.filter((id) => !local.includes(id) || !remote.includes(id)));
  const shared = (list: string[]) => list.filter((id) => base.includes(id) && !removed.has(id));
  const baseOrder = shared(base);
  const localReordered = !isEqual(shared(local), baseOrder);
  const remoteReordered = !isEqual(shared(remote), baseOrder);
  if (localReordered && remoteReordered && !isEqual(shared(local), shared(remote))) return null;
  const [primary, secondary] = localReordered ? [local, remote] : [remote, local];
  const merged = primary.filter((id) => !removed.has(id));
  for (const id of secondary) {
    if (!removed.has(id) && !merged.includes(id)) merged.push(id);
  }
  return merged;
}

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

function liftToMissingEntity(document: WorkspaceDocument, fieldVersions: FieldVersions, change: Change): DetectedConflict | null {
  const [root, section, id, field] = change.path.split(".");
  if (root !== "data" || section !== "widgets" || !field) return null;
  const entityPath = `${root}.${section}.${id}`;
  if (readSlot(document, entityPath).present) return null;
  const stamp = fieldVersions[entityPath];
  if (!stamp || !isRecord(stamp.removedValue)) return null;
  return {
    path: entityPath,
    base: { present: true, value: stamp.removedValue },
    local: { present: true, value: { ...stamp.removedValue, [field]: change.after.value } },
    remote: { present: false, value: null },
    remoteDeviceId: stamp.deviceId,
  };
}

export function mergeOperation(
  document: WorkspaceDocument,
  fieldVersions: FieldVersions,
  version: number,
  operation: Operation,
  deviceId: string,
): MergeResult {
  const unchanged = { document, fieldVersions, version, appliedChanges: [], conflicts: [] };
  const accepted: Change[] = [];
  const conflicts: DetectedConflict[] = [];

  for (const change of operation.changes) {
    const current = readSlot(document, change.path);
    if (slotsEqual(current, change.after)) continue;
    const stamp = findLatestStamp(fieldVersions, change.path);
    const untouchedSinceBase = !stamp || stamp.version <= operation.baseVersion;
    const lifted = untouchedSinceBase ? null : liftToMissingEntity(document, fieldVersions, change);
    if (lifted) {
      conflicts.push(lifted);
    } else if (untouchedSinceBase || slotsEqual(current, change.before)) {
      accepted.push({ path: change.path, before: current, after: change.after });
    } else if (change.path === "data.widgetOrder" && isStringList(current.value) && isStringList(change.before.value) && isStringList(change.after.value)) {
      const merged = mergeIdList(change.before.value, change.after.value, current.value);
      if (!merged) conflicts.push({ path: change.path, base: change.before, local: change.after, remote: current, remoteDeviceId: stamp.deviceId });
      else if (!isEqual(merged, current.value)) accepted.push({ path: change.path, before: current, after: { present: true, value: merged } });
    } else {
      conflicts.push({ path: change.path, base: change.before, local: change.after, remote: current, remoteDeviceId: stamp.deviceId });
    }
  }

  if (accepted.length === 0) {
    return { ...unchanged, conflicts, status: conflicts.length ? "conflicted" : "noop" };
  }

  const nextDocument = repairWidgetOrder(applyChanges(document, accepted));
  const validation = documentSchema.safeParse(nextDocument);
  if (!validation.success) {
    return { ...unchanged, status: "rejected", reason: validation.error.issues[0]?.message ?? "Invalid document" };
  }
  const nextVersion = version + 1;
  return {
    status: conflicts.length ? "partial" : "applied",
    document: validation.data,
    fieldVersions: stampChanges(fieldVersions, accepted, nextVersion, deviceId),
    version: nextVersion,
    appliedChanges: accepted,
    conflicts,
  };
}

export function stampChanges(fieldVersions: FieldVersions, changes: Change[], version: number, deviceId: string): FieldVersions {
  const next = { ...fieldVersions };
  const at = new Date().toISOString();
  for (const change of changes) {
    next[change.path] = { version, deviceId, at, ...(change.after.present ? {} : { removedValue: change.before.value }) };
  }
  return next;
}

export function repairWidgetOrder(document: WorkspaceDocument): WorkspaceDocument {
  const ids = Object.keys(document.data.widgets);
  const ordered = [...new Set(document.data.widgetOrder)].filter((id) => ids.includes(id));
  const widgetOrder = [...ordered, ...ids.filter((id) => !ordered.includes(id)).sort()];
  return isEqual(widgetOrder, document.data.widgetOrder) ? document : writeSlot(document, "data.widgetOrder", { present: true, value: widgetOrder });
}

export function replayOperations(document: WorkspaceDocument, operations: Operation[]): WorkspaceDocument {
  return operations.reduce((current, operation) => {
    const next = repairWidgetOrder(applyChanges(current, operation.changes));
    return documentSchema.safeParse(next).success ? next : current;
  }, document);
}
