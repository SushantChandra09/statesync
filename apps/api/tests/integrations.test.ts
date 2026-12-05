import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActor, createWorkspace, startApplication, type TestApplication } from "./support";

describe("supabase token validation against a local JWKS", () => {
  let application: TestApplication;
  let sign: (audience: string) => Promise<string>;
  const keyServer = createServer();

  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair("ES256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "ES256" };
    keyServer.on("request", (_request, response) => response.end(JSON.stringify({ keys: [jwk] })));
    await new Promise<void>((resolve) => keyServer.listen(0, resolve));
    const supabaseUrl = `http://127.0.0.1:${(keyServer.address() as AddressInfo).port}`;
    sign = (audience) => new SignJWT({ email: "s@example.com", session_id: "s1" }).setProtectedHeader({ alg: "ES256", kid: "test" }).setIssuer(`${supabaseUrl}/auth/v1`).setAudience(audience).setSubject("abc").setExpirationTime("1h").sign(privateKey);
    application = await startApplication({ generator: null }, { AUTH_MODE: "supabase", SUPABASE_URL: supabaseUrl });
  });
  afterAll(async () => {
    await application.close();
    keyServer.close();
  });

  it("accepts a correctly signed token and rejects the wrong audience", async () => {
    const me = await request(application.url).get("/api/auth/me").set("authorization", `Bearer ${await sign("authenticated")}`).expect(200);
    expect(me.body.data.email).toBe("s@example.com");
    await request(application.url).get("/api/auth/me").set("authorization", `Bearer ${await sign("anon")}`).expect(401);
    await request(application.url).post("/api/auth/register").send({ name: "No", email: "n@example.com", password: "correct-horse" }).expect(404);
  });
});

describe("AI provider behaviour", () => {
  let application: TestApplication;
  let fail = false;
  beforeAll(async () => void (application = await startApplication({ generator: async () => { if (fail) throw new Error("down"); return "generated"; } })));
  afterAll(() => application.close());

  it("uses the provider and falls back when it fails", async () => {
    const actor = await createActor(application);
    const state = await createWorkspace(actor);
    const session = (await actor.post("/api/sessions", { workspaceId: state.workspaceId }).expect(201)).body.data;
    expect((await actor.post("/api/ai/recovery-summary", { sessionId: session.id }).expect(200)).body.data).toMatchObject({ text: "generated", source: "gemini" });
    fail = true;
    expect((await actor.post("/api/ai/next-action", { sessionId: session.id }).expect(200)).body.data).toMatchObject({ source: "fallback", aiAvailable: false });
  });
});
