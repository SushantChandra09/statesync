import { pageQuerySchema, restoreSchema, snapshotSchema, syncSchema, type Change, type WorkspaceDocument } from "@statesync/shared";
import { Router } from "express";
import { z } from "zod";
import { deviceOf, requireDevice, userIdOf, type AppContext } from "../context";
import { notFound, route, validate } from "../errors";
import { toSnapshotDto } from "../services/dto";
import { findOwnedWorkspace, readWorkspaceState } from "../services/workspaces";

const workspaceParams = z.object({ workspaceId: z.string().uuid() });
const snapshotParams = workspaceParams.extend({ snapshotId: z.string().uuid() });

export function stateRoutes(context: AppContext) {
  const router = Router();
  const { database, sync, realtime } = context;
  const device = requireDevice(context);

  router.post("/snapshot", device, route(async (request, response) => {
    const input = validate(snapshotSchema, request.body);
    response.status(201).json({ data: await sync.checkpoint(userIdOf(response), deviceOf(response), input.workspaceId, input.label, input.expectedVersion) });
  }));

  router.post("/sync", device, route(async (request, response) => {
    response.json({ data: await sync.synchronize(userIdOf(response), deviceOf(response), validate(syncSchema, request.body)) });
  }));

  router.get("/:workspaceId", device, route(async (request, response) => {
    response.json({ data: await readWorkspaceState(database, userIdOf(response), validate(workspaceParams, request.params).workspaceId, deviceOf(response).id) });
  }));

  router.get("/:workspaceId/history", route(async (request, response) => {
    const { workspaceId } = validate(workspaceParams, request.params);
    const { cursor, limit } = validate(pageQuerySchema, request.query);
    await findOwnedWorkspace(database, userIdOf(response), workspaceId);
    const snapshots = await database.stateSnapshot.findMany({
      where: { workspaceId },
      include: { device: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const items = snapshots.slice(0, limit);
    response.json({ data: { items: items.map(toSnapshotDto), nextCursor: snapshots.length > limit ? items.at(-1)?.id : null } });
  }));

  router.get("/:workspaceId/history/:snapshotId", route(async (request, response) => {
    const { workspaceId, snapshotId } = validate(snapshotParams, request.params);
    await findOwnedWorkspace(database, userIdOf(response), workspaceId);
    const snapshot = await database.stateSnapshot.findFirst({ where: { id: snapshotId, workspaceId }, include: { device: true } });
    if (!snapshot) throw notFound("Version");
    response.json({ data: { ...toSnapshotDto(snapshot), document: snapshot.document as unknown as WorkspaceDocument, changes: snapshot.changes as unknown as Change[] } });
  }));

  router.post("/:workspaceId/restore", device, route(async (request, response) => {
    const { workspaceId } = validate(workspaceParams, request.params);
    const input = validate(restoreSchema, request.body);
    response.json({ data: await sync.restore(userIdOf(response), deviceOf(response), workspaceId, input.snapshotId, input.expectedVersion) });
  }));

  router.get("/:workspaceId/pending", route(async (request, response) => {
    const { workspaceId } = validate(workspaceParams, request.params);
    const workspace = await findOwnedWorkspace(database, userIdOf(response), workspaceId);
    const sessions = await database.session.findMany({ where: { workspaceId }, include: { device: true } });
    const openConflicts = await database.conflict.count({ where: { workspaceId, status: "OPEN" } });
    response.json({
      data: {
        version: workspace.version,
        openConflicts,
        devices: sessions.map((session) => ({
          deviceId: session.deviceId,
          name: session.device.name,
          connected: realtime.isConnected(session.deviceId),
          reportedPending: session.pendingCount,
          lastSyncedVersion: session.lastSyncedVersion,
          behindBy: Math.max(0, workspace.version - session.lastSyncedVersion),
        })),
      },
    });
  }));

  return router;
}
