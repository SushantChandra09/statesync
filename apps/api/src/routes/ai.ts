import { aiConflictSchema, aiRecoverySchema, fallbackConflictExplanation, fallbackRecoverySummary } from "@statesync/shared";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { deviceOf, requireDevice, userIdOf, type AppContext } from "../context";
import { notFound, route, validate } from "../errors";
import { toConflictDto } from "../services/dto";
import { deviceNames } from "../services/workspaces";

export function aiRoutes(context: AppContext) {
  const router = Router();
  const { database, recovery, ai, env } = context;
  router.use(rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 1000 : 30, standardHeaders: true, legacyHeaders: false, message: { error: { code: "RATE_LIMITED", message: "AI request limit reached. Wait a minute." } } }));
  router.use(requireDevice(context));

  const sessionFacts = async (request: unknown, userId: string, deviceId: string) => {
    const input = validate(aiRecoverySchema, request);
    return (await recovery.inspect(userId, input.sessionId, deviceId, input.localPendingCount)).facts;
  };

  router.post("/recovery-summary", route(async (request, response) => {
    const facts = await sessionFacts(request.body, userIdOf(response), deviceOf(response).id);
    response.json({ data: await ai.explain("Summarize a restored editing session: what the user was doing, the workflow stage, what was recovered, what is pending, and what to do next.", facts, fallbackRecoverySummary(facts)) });
  }));

  router.post("/next-action", route(async (request, response) => {
    const facts = await sessionFacts(request.body, userIdOf(response), deviceOf(response).id);
    response.json({ data: await ai.explain("Suggest the single next logical action in this dashboard editing workflow and why.", facts, facts.nextAction) });
  }));

  router.post("/conflict-explanation", route(async (request, response) => {
    const { conflictId } = validate(aiConflictSchema, request.body);
    const userId = userIdOf(response);
    const found = await database.conflict.findFirst({ where: { id: conflictId, workspace: { members: { some: { userId } } } }, include: { workspace: true } });
    if (!found) throw notFound("Conflict");
    const conflict = toConflictDto(found, found.workspace, await deviceNames(database, userId));
    const facts = { field: conflict.field, localDevice: conflict.localDevice, remoteDevice: conflict.remoteDevice, base: conflict.base, local: conflict.local, remote: conflict.latest };
    response.json({ data: await ai.explain("Explain this editing conflict: what changed, which devices changed it, why it conflicts, and what keep-local, keep-remote and manual merge would do. Do not choose for the user.", facts, fallbackConflictExplanation(facts)) });
  }));

  return router;
}
