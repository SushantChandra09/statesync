import type { AddressInfo } from "node:net";
import { createDefaultContext, diffDocuments, type Operation, type WorkspaceDocument, type WorkspaceStateDto } from "@statesync/shared";
import request from "supertest";
import { createApplication } from "../src/app";
import { loadEnv } from "../src/env";

export const testEnv = (overrides: Record<string, string> = {}) =>
  loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://statesync:statesync@localhost:5432/statesync_test",
    JWT_SECRET: "test-only-secret-value-that-is-long-enough",
    ...overrides,
  });

export async function startApplication(options: Parameters<typeof createApplication>[1] = {}, overrides: Record<string, string> = {}) {
  const application = createApplication(testEnv(overrides), options);
  await application.context.database.$executeRawUnsafe('TRUNCATE "User" CASCADE');
  await new Promise<void>((resolve) => application.server.listen(0, resolve));
  const url = `http://127.0.0.1:${(application.server.address() as AddressInfo).port}`;
  return { ...application, url };
}

export type TestApplication = Awaited<ReturnType<typeof startApplication>>;

export async function createActor(application: TestApplication, email = `${crypto.randomUUID()}@example.com`) {
  const registered = await request(application.url).post("/api/auth/register").send({ name: "Tester", email, password: "correct-horse" }).expect(201);
  return signInDevice(application, registered.body.data.token, "Laptop A");
}

export async function signInDevice(application: TestApplication, token: string, name: string) {
  const device = await request(application.url)
    .post("/api/auth/device")
    .set("authorization", `Bearer ${token}`)
    .send({ clientKey: crypto.randomUUID(), name, type: "laptop", browser: "Test", os: "Linux" })
    .expect(201);
  const headers = { authorization: `Bearer ${token}`, "x-device-id": device.body.data.id as string };
  return {
    token,
    deviceId: device.body.data.id as string,
    get: (path: string) => request(application.url).get(path).set(headers),
    post: (path: string, body?: object) => request(application.url).post(path).set(headers).send(body),
    patch: (path: string, body: object) => request(application.url).patch(path).set(headers).send(body),
    delete: (path: string) => request(application.url).delete(path).set(headers),
  };
}

export type Actor = Awaited<ReturnType<typeof signInDevice>>;

export async function secondDevice(application: TestApplication, email: string, name = "Tablet B") {
  const login = await request(application.url).post("/api/auth/login").send({ email, password: "correct-horse" }).expect(200);
  return signInDevice(application, login.body.data.token, name);
}

export async function createWorkspace(actor: Actor): Promise<WorkspaceStateDto> {
  const created = await actor.post("/api/workspaces", { name: "Sales", template: "sales" }).expect(201);
  return (await actor.get(`/api/state/${created.body.data.id}`).expect(200)).body.data;
}

export function operationFrom(state: WorkspaceStateDto, edit: (document: WorkspaceDocument) => void): Operation {
  const next = structuredClone(state.document);
  edit(next);
  return { operationId: crypto.randomUUID(), baseVersion: state.version, createdAt: new Date().toISOString(), changes: diffDocuments(state.document, next) };
}

export const contextAt = (workspaceId: string, sequence: number) => ({
  sequence,
  value: { ...createDefaultContext(workspaceId), stage: "configuration" as const, selectedWidgetIds: ["region-bar"], scroll: { canvas: 240, inspector: 30 }, lastAction: "Editing profit chart" },
});
