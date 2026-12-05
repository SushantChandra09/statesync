import { SignJWT } from "jose";
import request from "supertest";
import { io } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contextAt, createActor, createWorkspace, operationFrom, secondDevice, startApplication, type TestApplication } from "./support";

let application: TestApplication;
beforeAll(async () => void (application = await startApplication({ generator: null })));
afterAll(() => application.close());

describe("authentication", () => {
  it("rejects missing and forged tokens", async () => {
    await request(application.url).get("/api/workspaces").expect(401);
    const forged = await new SignJWT({ session_id: "x" }).setProtectedHeader({ alg: "HS256" }).setIssuer("statesync").setSubject("x").setExpirationTime("1h").sign(new TextEncoder().encode("another-secret-another-secret-123"));
    await request(application.url).get("/api/auth/me").set("authorization", `Bearer ${forged}`).expect(401);
  });
  it("registers, signs in and signs out", async () => {
    const email = "person@example.com";
    const actor = await createActor(application, email);
    expect((await actor.get("/api/auth/me").expect(200)).body.data.email).toBe(email);
    await request(application.url).post("/api/auth/login").send({ email, password: "wrong-password" }).expect(401);
    await request(application.url).post("/api/auth/register").send({ name: "Other", email, password: "correct-horse" }).expect(409);
    const duplicate = { name: "Twin", email: "twin@example.com", password: "correct-horse" };
    const twins = await Promise.all([request(application.url).post("/api/auth/register").send(duplicate), request(application.url).post("/api/auth/register").send(duplicate)]);
    expect(twins.map((response) => response.status).sort()).toEqual([201, 409]);
    await actor.post("/api/auth/logout").expect(204);
    await actor.get("/api/auth/me").expect(401);
  });
});

describe("authorization", () => {
  it("hides another user's workspace, state, sessions and conflicts", async () => {
    const owner = await createActor(application);
    const intruder = await createActor(application);
    const state = await createWorkspace(owner);
    await intruder.get(`/api/workspaces/${state.workspaceId}`).expect(404);
    await intruder.get(`/api/state/${state.workspaceId}`).expect(404);
    await intruder.get(`/api/state/${state.workspaceId}/history`).expect(404);
    await intruder.post("/api/state/sync", { workspaceId: state.workspaceId, operations: [operationFrom(state, (document) => void (document.data.title = "Taken"))] }).expect(404);
    await intruder.delete(`/api/workspaces/${state.workspaceId}`).expect(404);
    const session = (await owner.post("/api/sessions", { workspaceId: state.workspaceId }).expect(201)).body.data;
    await intruder.post(`/api/sessions/${session.id}/recover`, {}).expect(404);
    await intruder.delete(`/api/devices/${owner.deviceId}`).expect(404);
    expect((await intruder.get("/api/conflicts").expect(200)).body.data).toEqual([]);
  });
  it("binds a device to the sign-in that registered it and revokes it", async () => {
    const email = "revoke@example.com";
    const laptop = await createActor(application, email);
    const tablet = await secondDevice(application, email);
    await tablet.get("/api/devices").set("x-device-id", laptop.deviceId).expect(403);
    await laptop.delete(`/api/devices/${tablet.deviceId}`).expect(204);
    await tablet.get("/api/workspaces").expect(401);
    await laptop.get("/api/workspaces").expect(200);
  });
});

describe("validation", () => {
  it("rejects malformed payloads and unsafe paths", async () => {
    const actor = await createActor(application);
    const state = await createWorkspace(actor);
    expect((await actor.post("/api/workspaces", { name: "" }).expect(400)).body.error.code).toBe("VALIDATION_FAILED");
    const operation = operationFrom(state, (document) => void (document.data.title = "x"));
    operation.changes[0]!.path = "data.__proto__.polluted";
    await actor.post("/api/state/sync", { workspaceId: state.workspaceId, operations: [operation] }).expect(400);
    await actor.post("/api/state/sync", { workspaceId: "nope", operations: [] }).expect(400);
    await actor.get(`/api/state/${state.workspaceId}/history?limit=1000`).expect(400);
  });
});

describe("synchronization workflow", () => {
  it("names every device that changed one field and resolves them together", async () => {
    const email = "three@example.com";
    const laptop = await createActor(application, email);
    const tablet = await secondDevice(application, email);
    const phone = await secondDevice(application, email, "Phone C");
    const start = await createWorkspace(laptop);
    const rename = (title: string) => operationFrom(start, (document) => void (document.data.widgets["region-bar"]!.title = title));

    await laptop.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [rename("From laptop")] }).expect(200);
    await tablet.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [rename("From tablet")] }).expect(200);
    const third = (await phone.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [rename("From phone")] }).expect(200)).body.data;

    const conflicts = third.state.openConflicts as { id: string; localDevice: string; latestDevice: string; latest: object }[];
    expect(conflicts.map((conflict) => conflict.localDevice).sort()).toEqual(["Phone C", "Tablet B"]);
    expect(conflicts.every((conflict) => conflict.latestDevice === "Laptop A")).toBe(true);

    const chosen = conflicts.find((conflict) => conflict.localDevice === "Phone C")!;
    const others = conflicts.filter((conflict) => conflict.id !== chosen.id).map((conflict) => conflict.id);
    const resolved = (await laptop.post(`/api/conflicts/${chosen.id}/resolve`, { choice: "local", observedRemote: chosen.latest, alsoResolve: others }).expect(200)).body.data;
    expect(resolved.document.data.widgets["region-bar"].title).toBe("From phone");
    expect(resolved.openConflicts).toHaveLength(0);
    const history = (await laptop.get(`/api/conflicts?workspaceId=${start.workspaceId}&status=RESOLVED`).expect(200)).body.data;
    expect(history.map((conflict: { local: { value: string } }) => conflict.local.value).sort()).toEqual(["From phone", "From tablet"]);
  });

  it("applies once, detects conflicts, resolves explicitly and recovers on another device", async () => {
    const email = "flow@example.com";
    const laptop = await createActor(application, email);
    const tablet = await secondDevice(application, email);
    const start = await createWorkspace(laptop);

    const fromTablet = operationFrom(start, (document) => void (document.data.widgets["region-bar"]!.title = "Tablet title"));
    const first = (await tablet.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [fromTablet], context: contextAt(start.workspaceId, 5) }).expect(200)).body.data;
    expect(first.results[0]).toMatchObject({ status: "applied", duplicate: false, version: 2 });

    const replay = (await tablet.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [fromTablet] }).expect(200)).body.data;
    expect(replay.results[0]).toMatchObject({ duplicate: true, version: 2 });
    expect(replay.state.version).toBe(2);

    const offlineLaptop = [
      operationFrom(start, (document) => void (document.data.widgets["region-bar"]!.title = "Laptop title")),
      operationFrom(start, (document) => void (document.data.filters.region = "Europe")),
    ];
    const merged = (await laptop.post("/api/state/sync", { workspaceId: start.workspaceId, operations: offlineLaptop, context: contextAt(start.workspaceId, 9) }).expect(200)).body.data;
    expect(merged.results.map((result: { status: string }) => result.status)).toEqual(["conflicted", "applied"]);
    expect(merged.state.document.data.widgets["region-bar"].title).toBe("Tablet title");
    expect(merged.state.document.data.filters.region).toBe("Europe");

    const conflict = merged.state.openConflicts[0];
    expect(conflict).toMatchObject({ localDevice: "Laptop A", remoteDevice: "Tablet B", local: { value: "Laptop title" } });
    const explanation = (await laptop.post("/api/ai/conflict-explanation", { conflictId: conflict.id }).expect(200)).body.data;
    expect(explanation).toMatchObject({ source: "fallback", aiAvailable: false });
    await laptop.post(`/api/conflicts/${conflict.id}/resolve`, { choice: "local", observedRemote: { present: true, value: "stale" } }).expect(409);
    await laptop.post(`/api/conflicts/${conflict.id}/resolve`, { choice: "manual", value: 42, observedRemote: conflict.latest }).expect(422);
    const resolved = (await laptop.post(`/api/conflicts/${conflict.id}/resolve`, { choice: "manual", value: "Merged title", observedRemote: conflict.latest }).expect(200)).body.data;
    expect(resolved.document.data.widgets["region-bar"].title).toBe("Merged title");
    expect(resolved.openConflicts).toHaveLength(0);
    await laptop.post(`/api/conflicts/${conflict.id}/resolve`, { choice: "remote", observedRemote: conflict.latest }).expect(409);

    const sessions = (await tablet.get("/api/sessions").expect(200)).body.data;
    const source = sessions.find((session: { deviceName: string }) => session.deviceName === "Laptop A");
    expect(source.status).toBe("INTERRUPTED");
    const recovery = (await tablet.post(`/api/sessions/${source.id}/recover`, { localPendingCount: 0 }).expect(200)).body.data;
    expect(recovery.reconstruction.context).toMatchObject({ stage: "configuration", selectedWidgetIds: ["region-bar"], scroll: { canvas: 240 } });
    expect(recovery.reconstruction.completeness).toBe("partial");
    expect(recovery.summary).toContain("configuration");

    const history = (await laptop.get(`/api/state/${start.workspaceId}/history?limit=2`).expect(200)).body.data;
    expect(history.items).toHaveLength(2);
    const older = (await laptop.get(`/api/state/${start.workspaceId}/history?limit=2&cursor=${history.nextCursor}`).expect(200)).body.data;
    const initial = older.items.at(-1);
    await laptop.post(`/api/state/${start.workspaceId}/restore`, { snapshotId: initial.id, expectedVersion: 1 }).expect(409);
    const restored = (await laptop.post(`/api/state/${start.workspaceId}/restore`, { snapshotId: initial.id, expectedVersion: resolved.version }).expect(200)).body.data;
    expect(restored.document).toEqual(start.document);
    expect((await laptop.get("/api/activity?limit=3").expect(200)).body.data.nextCursor).toBeTruthy();
  });

  it("serializes concurrent writers without losing either change", async () => {
    const email = "race@example.com";
    const laptop = await createActor(application, email);
    const tablet = await secondDevice(application, email);
    const start = await createWorkspace(laptop);
    await Promise.all([
      laptop.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [operationFrom(start, (document) => void (document.data.filters.region = "Europe"))] }).expect(200),
      tablet.post("/api/state/sync", { workspaceId: start.workspaceId, operations: [operationFrom(start, (document) => void (document.data.filters.channel = "Online"))] }).expect(200),
    ]);
    const after = (await laptop.get(`/api/state/${start.workspaceId}`).expect(200)).body.data;
    expect(after.version).toBe(3);
    expect(after.document.data.filters).toMatchObject({ region: "Europe", channel: "Online" });
  });
});

describe("realtime", () => {
  const connect = (auth: Record<string, string>) => io(application.url, { auth, transports: ["websocket"], reconnection: false });
  const once = <T>(socket: ReturnType<typeof io>, event: string) => new Promise<T>((resolve) => void socket.once(event, resolve));

  it("authorizes connections and workspace rooms and broadcasts changes", async () => {
    const actor = await createActor(application);
    const stranger = await createActor(application);
    const state = await createWorkspace(actor);
    const rejected = connect({ token: "garbage", deviceId: actor.deviceId });
    expect((await once<Error>(rejected, "connect_error")).message).toBe("UNAUTHENTICATED");
    const socket = connect({ token: actor.token, deviceId: actor.deviceId });
    const other = connect({ token: stranger.token, deviceId: stranger.deviceId });
    await Promise.all([once(socket, "connect"), once(other, "connect")]);
    expect(await socket.emitWithAck("workspace:join", { workspaceId: state.workspaceId })).toEqual({ ok: true });
    expect(await socket.emitWithAck("workspace:join", { workspaceId: 5 })).toMatchObject({ error: "VALIDATION_FAILED" });
    expect(await other.emitWithAck("workspace:join", { workspaceId: state.workspaceId })).toMatchObject({ error: "FORBIDDEN" });
    let leaked = false;
    other.on("state:changed", () => (leaked = true));
    const changed = once<{ version: number }>(socket, "state:changed");
    await actor.post("/api/state/sync", { workspaceId: state.workspaceId, operations: [operationFrom(state, (document) => void (document.drafts.notes = "hi"))] }).expect(200);
    expect((await changed).version).toBe(2);
    expect(leaked).toBe(false);
    socket.close();
    other.close();
  });
});
