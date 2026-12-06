import { createDefaultContext, recoverSchema, sessionCreateSchema, sessionUpdateSchema } from "@statesync/shared";
import { Router } from "express";
import { deviceOf, requireDevice, userIdOf, type AppContext } from "../context";
import { toJson } from "../db";
import { HttpError, notFound, route, validate } from "../errors";
import { toSessionDto } from "../services/dto";
import { findWorkspace } from "../services/workspaces";
import { idParams } from "./workspaces";

export function sessionRoutes(context: AppContext) {
  const router = Router();
  const { database, realtime, recovery } = context;

  async function readSessions(userId: string, id?: string) {
    const sessions = await database.session.findMany({ where: { userId, id, workspace: { members: { some: { userId } } } }, include: { workspace: true, device: true }, orderBy: { lastActiveAt: "desc" }, take: 100 });
    const counts = await database.conflict.groupBy({ by: ["workspaceId"], where: { status: "OPEN", workspace: { members: { some: { userId } } } }, _count: true });
    const conflicts = new Map(counts.map((entry) => [entry.workspaceId, entry._count]));
    return sessions.map((session) => toSessionDto(session, realtime.isConnected(session.deviceId), conflicts.get(session.workspaceId) ?? 0));
  }

  async function readSession(userId: string, id: string) {
    const [session] = await readSessions(userId, id);
    if (!session) throw notFound("Session");
    return session;
  }

  router.get("/", route(async (_request, response) => {
    response.json({ data: await readSessions(userIdOf(response)) });
  }));

  router.post("/", requireDevice(context), route(async (request, response) => {
    const { workspaceId } = validate(sessionCreateSchema, request.body);
    const userId = userIdOf(response);
    await findWorkspace(database, userId, workspaceId);
    const key = { workspaceId, deviceId: deviceOf(response).id };
    const session = await database.session.upsert({
      where: { workspaceId_deviceId: key },
      update: { status: "ACTIVE", lastActiveAt: new Date() },
      create: { ...key, userId, context: toJson(createDefaultContext(workspaceId)) },
    });
    response.status(201).json({ data: await readSession(userId, session.id) });
  }));

  router.get("/:id", route(async (request, response) => {
    response.json({ data: await readSession(userIdOf(response), validate(idParams, request.params).id) });
  }));

  router.patch("/:id", requireDevice(context), route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const input = validate(sessionUpdateSchema, request.body);
    const session = await database.session.findFirst({ where: { id, userId: userIdOf(response) } });
    if (!session) throw notFound("Session");
    if (session.deviceId !== deviceOf(response).id) throw new HttpError(403, "FOREIGN_SESSION", "Only the owning device can update this session");
    if (input.context && input.context.sequence <= session.contextSequence) throw new HttpError(409, "STALE_CONTEXT", "A newer context is already stored");
    await database.session.update({
      where: { id },
      data: {
        status: input.status,
        pendingCount: input.pendingCount,
        lastActiveAt: new Date(),
        ...(input.context ? { context: toJson(input.context.value), contextSequence: input.context.sequence } : {}),
      },
    });
    response.json({ data: await readSession(userIdOf(response), id) });
  }));

  router.post("/:id/recover", requireDevice(context), route(async (request, response) => {
    const { localPendingCount } = validate(recoverSchema, request.body ?? {});
    response.json({ data: await recovery.recover(userIdOf(response), deviceOf(response), validate(idParams, request.params).id, localPendingCount) });
  }));

  return router;
}
