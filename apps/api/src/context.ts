import type { Device } from "@prisma/client";
import type { Request, Response, RequestHandler } from "express";
import type { AuthService, Principal } from "./auth";
import type { Database } from "./db";
import type { Env } from "./env";
import { route } from "./errors";
import type { Realtime } from "./realtime";
import type { AiService } from "./services/ai";
import type { RecoveryService } from "./services/recovery";
import type { SyncService } from "./services/sync";

export interface AppContext {
  env: Env;
  database: Database;
  auth: AuthService;
  realtime: Realtime;
  sync: SyncService;
  recovery: RecoveryService;
  ai: AiService;
}

export const bearer = (request: Request) => request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

export const requireUser = (context: AppContext): RequestHandler =>
  route(async (request, response, next) => {
    response.locals.principal = await context.auth.authenticate(bearer(request));
    next();
  });

export const requireDevice = (context: AppContext): RequestHandler =>
  route(async (request, response, next) => {
    const device = await context.auth.authorizeDevice(principalOf(response), request.header("x-device-id"));
    response.locals.device = await context.database.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    next();
  });

export const principalOf = (response: Response) => response.locals.principal as Principal;
export const userIdOf = (response: Response) => principalOf(response).user.id;
export const deviceOf = (response: Response) => response.locals.device as Device;
