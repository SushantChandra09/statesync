import { randomUUID } from "node:crypto";
import { credentialsSchema, deviceRegistrationSchema, registrationSchema, type UserDto } from "@statesync/shared";
import type { User } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { hashPassword, verifyPassword } from "../auth";
import { principalOf, requireUser, userIdOf, type AppContext } from "../context";
import { HttpError, route, validate } from "../errors";

const toUserDto = (user: User): UserDto => ({ id: user.id, email: user.email, name: user.name, isDemo: user.isDemo });

export function authRoutes(context: AppContext) {
  const router = Router();
  const { database, auth, env } = context;
  const throttle = rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 1000 : 20, standardHeaders: true, legacyHeaders: false, message: { error: { code: "RATE_LIMITED", message: "Too many attempts. Wait a minute." } } });
  const requireLocal = () => {
    if (env.AUTH_MODE !== "local") throw new HttpError(404, "NOT_FOUND", "Local accounts are disabled");
  };

  router.post("/register", throttle, route(async (request, response) => {
    requireLocal();
    const input = validate(registrationSchema, request.body);
    const subject = `local:account:${input.email}`;
    if (await database.user.findFirst({ where: { email: input.email, passwordHash: { not: null } } })) {
      throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists");
    }
    const user = await database.user.create({ data: { authSubject: subject, email: input.email, name: input.name, passwordHash: await hashPassword(input.password) } });
    response.status(201).json({ data: { user: toUserDto(user), token: await auth.issueToken(user) } });
  }));

  router.post("/login", throttle, route(async (request, response) => {
    requireLocal();
    const input = validate(credentialsSchema, request.body);
    const user = await database.user.findFirst({ where: { email: input.email, passwordHash: { not: null } } });
    if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
    }
    response.json({ data: { user: toUserDto(user), token: await auth.issueToken(user) } });
  }));

  router.post("/demo", throttle, route(async (_request, response) => {
    if (!env.DEMO_ENABLED) throw new HttpError(404, "NOT_FOUND", "Demo mode is disabled");
    const user = await database.user.create({ data: { authSubject: `local:${randomUUID()}`, email: `demo-${randomUUID().slice(0, 8)}@statesync.demo`, name: "Demo Analyst", isDemo: true } });
    response.status(201).json({ data: { user: toUserDto(user), tokens: [await auth.issueToken(user), await auth.issueToken(user)] } });
  }));

  router.get("/me", requireUser(context), route(async (_request, response) => {
    response.json({ data: toUserDto(principalOf(response).user) });
  }));

  router.post("/device", requireUser(context), route(async (request, response) => {
    const input = validate(deviceRegistrationSchema, request.body);
    const userId = userIdOf(response);
    const sessionId = principalOf(response).identity.authSessionId;
    const key = { userId, clientKey: input.clientKey };
    const existing = await database.device.findUnique({ where: { userId_clientKey: key } });
    if (existing?.revokedAt) throw new HttpError(401, "DEVICE_REVOKED", "Access for this device has been revoked");
    const authSessionIds = [...new Set([...(existing?.authSessionIds ?? []), sessionId])].slice(-10);
    const profile = { type: input.type, browser: input.browser, os: input.os, authSessionIds, lastSeenAt: new Date() };
    const device = await database.device.upsert({ where: { userId_clientKey: key }, update: profile, create: { ...key, name: input.name, ...profile } });
    if (!existing) await database.activityLog.create({ data: { userId, deviceId: device.id, type: "device.registered", message: `Registered ${device.name}` } });
    response.status(existing ? 200 : 201).json({ data: { id: device.id, name: device.name } });
  }));

  router.post("/logout", requireUser(context), route(async (request, response) => {
    const { identity, user } = principalOf(response);
    await database.user.update({ where: { id: user.id }, data: { revokedAuthSessionIds: { push: identity.authSessionId } } });
    const deviceId = request.header("x-device-id");
    if (deviceId) await database.session.updateMany({ where: { userId: user.id, deviceId }, data: { status: "CLOSED" } });
    context.realtime.disconnectAuthSession(identity.authSessionId);
    response.status(204).end();
  }));

  return router;
}
