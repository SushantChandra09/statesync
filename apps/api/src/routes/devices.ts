import { preferencesUpdateSchema, type DeviceDto, type DevicePreferences } from "@statesync/shared";
import { Router } from "express";
import { deviceOf, principalOf, requireDevice, userIdOf, type AppContext } from "../context";
import { toJson } from "../db";
import { HttpError, notFound, route, validate } from "../errors";
import { idParams } from "./workspaces";

export function deviceRoutes(context: AppContext) {
  const router = Router();
  const { database, realtime } = context;
  const device = requireDevice(context);

  router.get("/", device, route(async (_request, response) => {
    const devices = await database.device.findMany({
      where: { userId: userIdOf(response) },
      include: { sessions: true, cursors: { include: { workspace: { select: { name: true } } } } },
      orderBy: { lastSeenAt: "desc" },
    });
    const data: DeviceDto[] = devices.map((entry) => ({
      id: entry.id,
      name: entry.name,
      type: entry.type as DeviceDto["type"],
      browser: entry.browser,
      os: entry.os,
      lastSeenAt: entry.lastSeenAt.toISOString(),
      createdAt: entry.createdAt.toISOString(),
      revokedAt: entry.revokedAt?.toISOString() ?? null,
      connected: realtime.isConnected(entry.id),
      current: entry.id === deviceOf(response).id,
      preferences: entry.preferences as unknown as DevicePreferences,
      activeSessions: entry.sessions.filter((session) => session.status === "ACTIVE").length,
      lastSyncedVersions: entry.cursors.map((cursor) => ({ workspaceId: cursor.workspaceId, workspaceName: cursor.workspace.name, version: cursor.lastVersion, syncedAt: cursor.updatedAt.toISOString() })),
    }));
    response.json({ data });
  }));

  router.patch("/current/preferences", device, route(async (request, response) => {
    const { preferences } = validate(preferencesUpdateSchema, request.body);
    await database.device.update({ where: { id: deviceOf(response).id }, data: { preferences: toJson(preferences) } });
    response.json({ data: preferences });
  }));

  router.delete("/:id", device, route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const userId = userIdOf(response);
    if (id === deviceOf(response).id) throw new HttpError(400, "CURRENT_DEVICE", "Use sign out to end the session on this device");
    const target = await database.device.findFirst({ where: { id, userId } });
    if (!target) throw notFound("Device");
    const ownSession = principalOf(response).identity.authSessionId;
    await database.$transaction([
      database.device.update({ where: { id }, data: { revokedAt: new Date() } }),
      database.session.updateMany({ where: { deviceId: id }, data: { status: "CLOSED" } }),
      database.user.update({ where: { id: userId }, data: { revokedAuthSessionIds: { push: target.authSessionIds.filter((entry) => entry !== ownSession) } } }),
      database.activityLog.create({ data: { userId, deviceId: id, type: "device.revoked", message: `Revoked ${target.name}` } }),
    ]);
    realtime.disconnectDevice(id);
    realtime.toUser(userId, "device:disconnected", { deviceId: id, revoked: true });
    response.status(204).end();
  }));

  return router;
}
