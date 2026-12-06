import { resolveSchema } from "@statesync/shared";
import { Router } from "express";
import { z } from "zod";
import { deviceOf, requireDevice, userIdOf, type AppContext } from "../context";
import { notFound, route, validate } from "../errors";
import { toConflictDto } from "../services/dto";
import { deviceNames, listConflicts } from "../services/workspaces";
import { idParams } from "./workspaces";

const filterSchema = z.object({ workspaceId: z.string().uuid().optional(), status: z.enum(["OPEN", "RESOLVED"]).optional() });

export function conflictRoutes(context: AppContext) {
  const router = Router();
  const { database, sync } = context;

  router.get("/", route(async (request, response) => {
    response.json({ data: await listConflicts(database, userIdOf(response), validate(filterSchema, request.query)) });
  }));

  router.get("/:id", route(async (request, response) => {
    const userId = userIdOf(response);
    const conflict = await database.conflict.findFirst({ where: { id: validate(idParams, request.params).id, workspace: { members: { some: { userId } } } }, include: { workspace: true } });
    if (!conflict) throw notFound("Conflict");
    response.json({ data: toConflictDto(conflict, conflict.workspace, await deviceNames(database, userId)) });
  }));

  router.post("/:id/resolve", requireDevice(context), route(async (request, response) => {
    response.json({ data: await sync.resolveConflict(userIdOf(response), deviceOf(response), validate(idParams, request.params).id, validate(resolveSchema, request.body)) });
  }));

  return router;
}
