import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Device, User } from "@prisma/client";
import { createRemoteJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { z } from "zod";
import type { Database } from "./db";
import type { Env } from "./env";
import { HttpError } from "./errors";

export const LOCAL_ISSUER = "statesync";
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export interface Identity {
  subject: string;
  email: string;
  name: string;
  authSessionId: string;
  isDemo: boolean;
  expiresAt: number;
}

export interface Principal {
  user: User;
  identity: Identity;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  return timingSafeEqual(expected, await derive(password, Buffer.from(salt, "hex"), expected.length));
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().default(""),
  name: z.string().optional(),
  session_id: z.string().min(1),
  demo: z.boolean().optional(),
  exp: z.number(),
  user_metadata: z.object({ name: z.string().optional(), full_name: z.string().optional() }).partial().optional(),
});

export function createAuthService(env: Env, database: Database) {
  const secret = new TextEncoder().encode(env.JWT_SECRET);
  const supabaseIssuer = env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1` : null;
  const remoteKeys = supabaseIssuer ? createRemoteJWKSet(new URL(`${supabaseIssuer}/.well-known/jwks.json`)) : null;

  async function verifySupabase(token: string): Promise<JWTPayload> {
    if (!supabaseIssuer || !remoteKeys) throw new Error("Supabase is not configured");
    const options = { issuer: supabaseIssuer, audience: "authenticated" };
    if (decodeProtectedHeader(token).alg === "HS256") {
      if (!env.SUPABASE_JWT_SECRET) throw new Error("Legacy Supabase secret is not configured");
      return (await jwtVerify(token, new TextEncoder().encode(env.SUPABASE_JWT_SECRET), { ...options, algorithms: ["HS256"] })).payload;
    }
    return (await jwtVerify(token, remoteKeys, { ...options, algorithms: ["ES256", "RS256"] })).payload;
  }

  async function verifyToken(token: string): Promise<Identity> {
    try {
      const isLocal = decodeJwt(token).iss === LOCAL_ISSUER;
      const payload = isLocal ? (await jwtVerify(token, secret, { issuer: LOCAL_ISSUER, algorithms: ["HS256"] })).payload : await verifySupabase(token);
      const claims = claimsSchema.parse(payload);
      const isDemo = isLocal && claims.demo === true;
      if (isLocal && !(isDemo ? env.DEMO_ENABLED : env.AUTH_MODE === "local")) throw new Error("Token type is disabled");
      if (!isLocal && env.AUTH_MODE !== "supabase") throw new Error("Supabase tokens are disabled");
      return {
        subject: `${isLocal ? "local" : "supabase"}:${claims.sub}`,
        email: claims.email,
        name: claims.name ?? claims.user_metadata?.name ?? claims.user_metadata?.full_name ?? claims.email.split("@")[0] ?? "Member",
        authSessionId: claims.session_id,
        isDemo,
        expiresAt: claims.exp * 1000,
      };
    } catch {
      throw new HttpError(401, "UNAUTHENTICATED", "Your session is invalid or has expired");
    }
  }

  const issueToken = (user: User) =>
    new SignJWT({ email: user.email, name: user.name, session_id: randomUUID(), demo: user.isDemo })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(LOCAL_ISSUER)
      .setSubject(user.authSubject.replace(/^local:/, ""))
      .setIssuedAt()
      .setExpirationTime(user.isDemo ? "6h" : "7d")
      .sign(secret);

  async function authenticate(token: string | undefined): Promise<Principal> {
    if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Sign in to continue");
    const identity = await verifyToken(token);
    let user = await database.user.findUnique({ where: { authSubject: identity.subject } });
    if (!user) {
      if (identity.subject.startsWith("local:")) throw new HttpError(401, "UNAUTHENTICATED", "This account no longer exists");
      user = await database.user.upsert({
        where: { authSubject: identity.subject },
        update: {},
        create: { authSubject: identity.subject, email: identity.email, name: identity.name },
      });
    }
    if (user.revokedAuthSessionIds.includes(identity.authSessionId)) {
      throw new HttpError(401, "SESSION_REVOKED", "This sign-in has been revoked");
    }
    return { user, identity };
  }

  async function authorizeDevice(principal: Principal, deviceId: string | undefined): Promise<Device> {
    const parsed = z.string().uuid().safeParse(deviceId);
    if (!parsed.success) throw new HttpError(400, "DEVICE_REQUIRED", "A registered device is required");
    const device = await database.device.findFirst({ where: { id: parsed.data, userId: principal.user.id } });
    if (!device || !device.authSessionIds.includes(principal.identity.authSessionId)) {
      throw new HttpError(403, "DEVICE_UNKNOWN", "This device is not registered for your sign-in");
    }
    if (device.revokedAt) throw new HttpError(401, "DEVICE_REVOKED", "Access for this device has been revoked");
    return device;
  }

  return { verifyToken, issueToken, authenticate, authorizeDevice };
}

export type AuthService = ReturnType<typeof createAuthService>;
