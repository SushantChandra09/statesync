import { workspaceCreateSchema, workspaceUpdateSchema, writeSlot, diffDocuments, stampChanges, type FieldVersions } from "@statesync/shared";
import { Router } from "express";
import { z } from "zod";
import { deviceOf, requireDevice, userIdOf, type AppContext } from "../context";
import { toJson } from "../db";
import { route, validate } from "../errors";
import { documentOf, toWorkspaceDto } from "../services/dto";
import { createWorkspace, findOwnedWorkspace, lockOwnedWorkspace } from "../services/workspaces";

export const idParams = z.object({ id: z.string().uuid() });

export function workspaceRoutes(context: AppContext) {
  const router = Router();
  const { database, realtime } = context;
  const conflictCount = (workspaceId: string) => database.conflict.count({ where: { workspaceId, status: "OPEN" } });

  router.get("/", route(async (_request, response) => {
    const workspaces = await database.workspace.findMany({
      where: { ownerId: userIdOf(response) },
      include: { _count: { select: { conflicts: { where: { status: "OPEN" } } } } },
      orderBy: { updatedAt: "desc" },
    });
    response.json({ data: workspaces.map((workspace) => toWorkspaceDto(workspace, workspace._count.conflicts)) });
  }));

  router.post("/", requireDevice(context), route(async (request, response) => {
    const workspace = await createWorkspace(database, userIdOf(response), deviceOf(response).id, validate(workspaceCreateSchema, request.body));
    realtime.toUser(userIdOf(response), "workspace:updated", { workspaceId: workspace.id });
    response.status(201).json({ data: toWorkspaceDto(workspace, 0) });
  }));

  router.get("/:id", route(async (request, response) => {
    const workspace = await findOwnedWorkspace(database, userIdOf(response), validate(idParams, request.params).id);
    response.json({ data: toWorkspaceDto(workspace, await conflictCount(workspace.id)) });
  }));

  router.patch("/:id", requireDevice(context), route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const input = validate(workspaceUpdateSchema, request.body);
    const workspace = await database.$transaction(async (transaction) => {
      const current = await lockOwnedWorkspace(transaction, userIdOf(response), id);
      let document = documentOf(current);
      if (input.name !== undefined) document = writeSlot(document, "data.title", { present: true, value: input.name });
      if (input.description !== undefined) document = writeSlot(document, "data.description", { present: true, value: input.description });
      const changes = diffDocuments(documentOf(current), document);
      const version = changes.length ? current.version + 1 : current.version;
      if (changes.length) {
        await transaction.stateSnapshot.create({ data: { workspaceId: id, deviceId: deviceOf(response).id, version, kind: "SYNC", label: "Updated workspace details", document: toJson(document), changes: toJson(changes) } });
      }
      return transaction.workspace.update({
        where: { id },
        data: { ...input, version, document: toJson(document), fieldVersions: toJson(stampChanges(current.fieldVersions as unknown as FieldVersions, changes, version, deviceOf(response).id)) },
      });
    });
    realtime.toUser(userIdOf(response), "state:changed", { workspaceId: id, version: workspace.version });
    response.json({ data: toWorkspaceDto(workspace, await conflictCount(id)) });
  }));

  router.delete("/:id", requireDevice(context), route(async (request, response) => {
    const workspace = await findOwnedWorkspace(database, userIdOf(response), validate(idParams, request.params).id);
    await database.workspace.delete({ where: { id: workspace.id } });
    await database.activityLog.create({ data: { userId: userIdOf(response), deviceId: deviceOf(response).id, type: "workspace.deleted", message: `Deleted “${workspace.name}”` } });
    realtime.toUser(userIdOf(response), "workspace:updated", { workspaceId: workspace.id, deleted: true });
    response.status(204).end();
  }));

  return router;
}
