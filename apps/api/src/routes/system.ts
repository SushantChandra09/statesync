import { pageQuerySchema, type HealthDto } from "@statesync/shared";
import { Router } from "express";
import { z } from "zod";
import { requireUser, userIdOf, type AppContext } from "../context";
import { route, validate } from "../errors";

const activityQuery = pageQuerySchema.extend({ workspaceId: z.string().uuid().optional() });

export function systemRoutes(context: AppContext) {
  const router = Router();
  const { database, env, ai } = context;

  router.get("/health", route(async (_request, response) => {
    const healthy = await database.$queryRaw`SELECT 1`.then(() => true, () => false);
    const data: HealthDto = { status: healthy ? "ok" : "degraded", database: healthy, authMode: env.AUTH_MODE, demoEnabled: env.DEMO_ENABLED, ai: { configured: ai.configured, model: ai.model } };
    response.status(healthy ? 200 : 503).json({ data });
  }));

  router.get("/activity", requireUser(context), route(async (request, response) => {
    const { cursor, limit, workspaceId } = validate(activityQuery, request.query);
    const entries = await database.activityLog.findMany({
      where: { userId: userIdOf(response), workspaceId },
      include: { device: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const items = entries.slice(0, limit);
    response.json({
      data: {
        items: items.map((entry) => ({ id: entry.id, type: entry.type, message: entry.message, workspaceId: entry.workspaceId, deviceName: entry.device?.name ?? null, createdAt: entry.createdAt.toISOString() })),
        nextCursor: entries.length > limit ? (items.at(-1)?.id ?? null) : null,
      },
    });
  }));

  return router;
}
