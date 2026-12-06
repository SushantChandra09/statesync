import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CAPSULE_MAX_FIELDS, CAPSULE_TTL_DAYS, applyCapsuleDelta, capsuleCreateSchema, capsuleDeltaSchema, emptyCapsuleState, type CapsuleCreatedDto, type CapsuleDto, type CapsuleState } from "@statesync/shared";
import type { Capsule } from "@prisma/client";
import { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { AppContext } from "../context";
import { toJson } from "../db";
import { HttpError, notFound, route, validate } from "../errors";

const params = z.object({ id: z.string().uuid() });
const query = z.object({ since: z.coerce.number().int().min(0).optional() });

const hash = (secret: string) => createHash("sha256").update(secret).digest();
const expiry = () => new Date(Date.now() + CAPSULE_TTL_DAYS * 86_400_000);
const missing = () => notFound("Saved page");

const toDto = (capsule: Capsule, unchanged: boolean): CapsuleDto => ({
  id: capsule.id,
  revision: capsule.revision,
  site: capsule.site,
  updatedAt: capsule.updatedAt.toISOString(),
  expiresAt: capsule.expiresAt.toISOString(),
  unchanged,
  state: unchanged ? emptyCapsuleState() : { ...emptyCapsuleState(), ...(capsule.state as unknown as Partial<CapsuleState>) },
});

export function capsuleRoutes(context: AppContext) {
  const router = Router();
  const { database, env } = context;
  const testing = env.NODE_ENV === "test";
  const limit = (windowMs: number, max: number, message: string) =>
    rateLimit({ windowMs, limit: testing ? 10_000 : max, standardHeaders: true, legacyHeaders: false, message: { error: { code: "RATE_LIMITED", message } } });

  async function authorize(request: Request, id: string): Promise<Capsule> {
    const secret = request.headers.authorization?.match(/^Bearer (.{20,100})$/)?.[1];
    const capsule = await database.capsule.findUnique({ where: { id } });
    if (!capsule || !secret) throw missing();
    if (capsule.expiresAt.getTime() < Date.now()) {
      await database.capsule.delete({ where: { id } }).catch(() => undefined);
      throw missing();
    }
    const expected = Buffer.from(capsule.secretHash, "hex");
    const given = hash(secret);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw missing();
    return capsule;
  }

  router.post("/", limit(3_600_000, 60, "Too many saved pages were created from this network. Try again later."), route(async (request, response) => {
    const { site } = validate(capsuleCreateSchema, request.body);
    const secret = randomBytes(32).toString("base64url");
    await database.capsule.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const capsule = await database.capsule.create({ data: { secretHash: hash(secret).toString("hex"), site, state: toJson(emptyCapsuleState()), expiresAt: expiry() } });
    const data: CapsuleCreatedDto = { id: capsule.id, secret };
    response.status(201).json({ data });
  }));

  router.get("/:id", limit(60_000, 240, "Too many requests. Wait a moment."), route(async (request, response) => {
    const { id } = validate(params, request.params);
    const { since } = validate(query, request.query);
    const capsule = await authorize(request, id);
    response.json({ data: toDto(capsule, since !== undefined && since === capsule.revision) });
  }));

  router.put("/:id", limit(60_000, 240, "Too many requests. Wait a moment."), route(async (request, response) => {
    const { id } = validate(params, request.params);
    await authorize(request, id);
    const delta = validate(capsuleDeltaSchema, request.body);
    const updated = await database.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "Capsule" WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await transaction.capsule.findUniqueOrThrow({ where: { id } });
      const state = applyCapsuleDelta({ ...emptyCapsuleState(), ...(current.state as unknown as Partial<CapsuleState>) }, delta, new Date().toISOString());
      if (Object.keys(state.fields).length + Object.keys(state.custom).length > CAPSULE_MAX_FIELDS) {
        throw new HttpError(422, "TOO_MANY_FIELDS", `A saved page can hold up to ${CAPSULE_MAX_FIELDS} fields`);
      }
      return transaction.capsule.update({ where: { id }, data: { state: toJson(state), revision: { increment: 1 }, expiresAt: expiry() } });
    });
    response.json({ data: toDto(updated, false) });
  }));

  router.delete("/:id", limit(60_000, 60, "Too many requests. Wait a moment."), route(async (request, response) => {
    const { id } = validate(params, request.params);
    await authorize(request, id);
    await database.capsule.delete({ where: { id } });
    response.status(204).end();
  }));

  return router;
}
