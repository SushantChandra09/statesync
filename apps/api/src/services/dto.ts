import type { Conflict, Device, Session, StateSnapshot, Workspace } from "@prisma/client";
import {
  describePath,
  diffDocuments,
  findLatestStamp,
  readSlot,
  reconstructSession,
  stageLabels,
  type Change,
  type ConflictDto,
  type SessionDto,
  type Slot,
  type SnapshotDto,
  type WorkspaceDocument,
  type WorkspaceDto,
  type DeviceDto,
  type FieldVersions,
  type WorkspaceRole,
} from "@statesync/shared";

export const documentOf = (workspace: Workspace) => workspace.document as unknown as WorkspaceDocument;
export const savedDocumentOf = (workspace: Workspace) => workspace.savedDocument as unknown as WorkspaceDocument;
export const unsavedPaths = (workspace: Workspace) => diffDocuments(savedDocumentOf(workspace), documentOf(workspace)).map((change) => change.path);

export const toWorkspaceDto = (workspace: Workspace, openConflicts: number, role: WorkspaceRole, ownerName: string): WorkspaceDto => ({
  id: workspace.id,
  name: workspace.name,
  description: workspace.description,
  version: workspace.version,
  savedVersion: workspace.savedVersion,
  widgetCount: Object.keys(documentOf(workspace).data?.widgets ?? {}).length,
  openConflicts,
  unsavedFields: unsavedPaths(workspace).length,
  updatedAt: workspace.updatedAt.toISOString(),
  role,
  ownerName,
});

export function toSessionDto(session: Session & { workspace: Workspace; device: Device }, connected: boolean, openConflicts: number): SessionDto {
  const status = session.status === "CLOSED" ? "CLOSED" : connected ? "ACTIVE" : "INTERRUPTED";
  const reconstruction = reconstructSession({
    workspaceId: session.workspaceId,
    title: session.workspace.name,
    document: session.workspace.document,
    context: session.context,
    unreportedChangesPossible: status === "INTERRUPTED",
    openConflicts,
  });
  return {
    id: session.id,
    workspaceId: session.workspaceId,
    workspaceName: session.workspace.name,
    deviceId: session.deviceId,
    deviceName: session.device.name,
    deviceType: session.device.type as DeviceDto["type"],
    status,
    connected,
    stage: stageLabels[reconstruction.context.stage],
    lastAction: reconstruction.context.lastAction,
    pendingCount: session.pendingCount,
    unsavedFields: unsavedPaths(session.workspace).length,
    lastSyncedVersion: session.lastSyncedVersion,
    workspaceVersion: session.workspace.version,
    confidence: reconstruction.confidence,
    completeness: reconstruction.completeness,
    lastActiveAt: session.lastActiveAt.toISOString(),
  };
}

export function toConflictDto(conflict: Conflict, workspace: Workspace, deviceNames: Map<string, string>): ConflictDto {
  const local = conflict.localValue as unknown as Slot;
  const remoteDevice = (conflict.remoteDeviceId && deviceNames.get(conflict.remoteDeviceId)) || "Server";
  const latestDeviceId = findLatestStamp(workspace.fieldVersions as unknown as FieldVersions, conflict.path)?.deviceId ?? conflict.remoteDeviceId;
  return {
    id: conflict.id,
    workspaceId: conflict.workspaceId,
    workspaceName: workspace.name,
    path: conflict.path,
    field: describePath(conflict.path, documentOf(workspace)),
    base: conflict.baseValue as unknown as Slot,
    local,
    remote: conflict.remoteValue as unknown as Slot,
    latest: readSlot(documentOf(workspace), conflict.path),
    localDevice: deviceNames.get(conflict.localDeviceId) ?? "Unknown device",
    localDeviceId: conflict.localDeviceId,
    remoteDevice,
    latestDevice: (latestDeviceId && deviceNames.get(latestDeviceId)) || remoteDevice,
    latestDeviceId,
    serverVersion: conflict.serverVersion,
    workspaceVersion: workspace.version,
    status: conflict.status,
    resolution: conflict.resolution,
    resolved: conflict.resolvedValue as unknown as Slot | null,
    createdAt: conflict.createdAt.toISOString(),
    resolvedAt: conflict.resolvedAt?.toISOString() ?? null,
  };
}

export const toSnapshotDto = (snapshot: StateSnapshot & { device: Device | null }): SnapshotDto => ({
  id: snapshot.id,
  version: snapshot.version,
  kind: snapshot.kind,
  label: snapshot.label,
  deviceName: snapshot.device?.name ?? "System",
  changedPaths: (snapshot.changes as unknown as Change[]).map((change) => change.path),
  createdAt: snapshot.createdAt.toISOString(),
});
