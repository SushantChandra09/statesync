import { createServer } from "node:http";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pino } from "pino";
import { pinoHttp } from "pino-http";
import { createAuthService } from "./auth";
import { requireUser, type AppContext } from "./context";
import { createDatabase } from "./db";
import type { Env } from "./env";
import { errorHandler, HttpError } from "./errors";
import { createRealtime } from "./realtime";
import { aiRoutes } from "./routes/ai";
import { authRoutes } from "./routes/auth";
import { capsuleRoutes } from "./routes/capsules";
import { conflictRoutes } from "./routes/conflicts";
import { deviceRoutes } from "./routes/devices";
import { sessionRoutes } from "./routes/sessions";
import { stateRoutes } from "./routes/state";
import { systemRoutes } from "./routes/system";
import { workspaceRoutes } from "./routes/workspaces";
import { createAiService, type TextGenerator } from "./services/ai";
import { createRecoveryService } from "./services/recovery";
import { createSyncService } from "./services/sync";

export function createApplication(env: Env, options: { generator?: TextGenerator | null } = {}) {
  const database = createDatabase(env.DATABASE_URL);
  const auth = createAuthService(env, database);
  const realtime = createRealtime(auth, database);
  const context: AppContext = {
    env,
    database,
    auth,
    realtime,
    sync: createSyncService(database, realtime),
    recovery: createRecoveryService(database, realtime),
    ai: createAiService(env, options.generator),
  };
  const origins = env.WEB_ORIGIN.split(",").map((origin) => origin.trim());
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use("/api/capsules", cors({ origin: true, methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"], allowedHeaders: ["authorization", "content-type"], maxAge: 600 }), express.json({ limit: "64kb" }), capsuleRoutes(context));
  app.use(cors({ origin: origins }));
  if (env.NODE_ENV !== "test") {
    app.use(pinoHttp({ logger: pino({ redact: ["req.headers.authorization", "req.headers.cookie"] }), serializers: { req: (request) => ({ method: request.method, url: request.url }), res: (response) => ({ status: response.statusCode }) } }));
  }
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 10_000 : 900, standardHeaders: true, legacyHeaders: false, message: { error: { code: "RATE_LIMITED", message: "Too many requests" } } }));
  app.use("/api/auth", authRoutes(context));
  app.use("/api", systemRoutes(context));
  const user = requireUser(context);
  app.use("/api/workspaces", user, workspaceRoutes(context));
  app.use("/api/sessions", user, sessionRoutes(context));
  app.use("/api/state", user, stateRoutes(context));
  app.use("/api/conflicts", user, conflictRoutes(context));
  app.use("/api/devices", user, deviceRoutes(context));
  app.use("/api/ai", user, aiRoutes(context));
  app.use((_request, _response, next) => next(new HttpError(404, "NOT_FOUND", "Route not found")));
  app.use(errorHandler);

  const server = createServer(app);
  const io = realtime.attach(server, origins);
  return {
    app,
    server,
    context,
    async close() {
      await new Promise<void>((resolve) => void io.close(() => resolve()));
      await database.$disconnect();
    },
  };
}
