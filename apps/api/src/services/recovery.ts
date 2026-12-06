import type { Device } from "@prisma/client";
import { buildRecoveryFacts, fallbackRecoverySummary, reconstructSession, describePath } from "@statesync/shared";
import { toJson, type Database } from "../db";
import { notFound } from "../errors";
import type { Realtime } from "../realtime";
import { documentOf, toSessionDto, unsavedPaths } from "./dto";
import { accessWorkspace, readWorkspaceState } from "./workspaces";

export function createRecoveryService(database: Database, realtime: Realtime) {
  async function inspect(userId: string, sessionId: string, requestingDeviceId: string, localPendingCount: number) {
    const session = await database.session.findFirst({ where: { id: sessionId, userId }, include: { workspace: true, device: true } });
    if (!session) throw notFound("Session");
    await accessWorkspace(database, userId, session.workspaceId);
    const openConflicts = await database.conflict.count({ where: { workspaceId: session.workspaceId, status: "OPEN" } });
    const dto = toSessionDto(session, realtime.isConnected(session.deviceId), openConflicts);
    const reconstruction = reconstructSession({
      workspaceId: session.workspaceId,
      title: session.workspace.name,
      document: session.workspace.document,
      context: session.context,
      unreportedChangesPossible: session.deviceId !== requestingDeviceId && dto.status === "INTERRUPTED",
      openConflicts,
    });
    const pending = localPendingCount + (session.deviceId === requestingDeviceId ? 0 : session.pendingCount);
    const unsaved = unsavedPaths(session.workspace).map((path) => describePath(path, documentOf(session.workspace)));
    return { session, dto, reconstruction, facts: buildRecoveryFacts(reconstruction, pending, openConflicts, unsaved) };
  }

  return {
    inspect,
    async recover(userId: string, device: Device, sessionId: string, localPendingCount: number) {
      const { session, dto, reconstruction, facts } = await inspect(userId, sessionId, device.id, localPendingCount);
      const key = { workspaceId: session.workspaceId, deviceId: device.id };
      const resumed = {
        status: "ACTIVE" as const,
        context: toJson(reconstruction.context),
        contextSequence: Date.now(),
        lastActiveAt: new Date(),
        lastSyncedVersion: session.workspace.version,
        pendingCount: localPendingCount,
      };
      await database.session.upsert({ where: { workspaceId_deviceId: key }, update: resumed, create: { ...key, userId, ...resumed } });
      await database.activityLog.create({
        data: { userId, deviceId: device.id, workspaceId: session.workspaceId, type: "session.recovered", message: `${device.name} resumed the session from ${session.device.name} (${reconstruction.completeness}, ${reconstruction.confidence}% confidence)` },
      });
      const state = await readWorkspaceState(database, userId, session.workspaceId, device.id);
      return { session: dto, reconstruction, state, facts, summary: fallbackRecoverySummary(facts) };
    },
  };
}

export type RecoveryService = ReturnType<typeof createRecoveryService>;
