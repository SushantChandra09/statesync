import request from "supertest";
import { io } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorkspace, operationFrom, signInDevice, startApplication, type TestApplication } from "./support";

let application: TestApplication;
beforeAll(async () => void (application = await startApplication({ generator: null })));
afterAll(() => application.close());

async function member(name: string, email = `${crypto.randomUUID()}@example.com`) {
  const registered = await request(application.url).post("/api/auth/register").send({ name, email, password: "correct-horse" }).expect(201);
  const actor = await signInDevice(application, registered.body.data.token, `${name} laptop`);
  return { ...actor, email, name };
}

const share = (owner: Awaited<ReturnType<typeof member>>, workspaceId: string, email: string, role: "EDITOR" | "VIEWER") =>
  owner.post(`/api/workspaces/${workspaceId}/members`, { email, role });

describe("workspace roles", () => {
  it("lets a viewer read but not change anything", async () => {
    const owner = await member("Asha");
    const viewer = await member("Vikram");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    await share(owner, id, viewer.email, "VIEWER").expect(201);

    const listed = (await viewer.get("/api/workspaces").expect(200)).body.data;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, role: "VIEWER", ownerName: "Asha" });

    const seen = (await viewer.get(`/api/state/${id}`).expect(200)).body.data;
    expect(seen.role).toBe("VIEWER");
    await viewer.get(`/api/state/${id}/history`).expect(200);
    await viewer.post("/api/sessions", { workspaceId: id }).expect(201);
    await viewer.post("/api/state/sync", { workspaceId: id, operations: [] }).expect(200);

    const edit = operationFrom(state, (document) => void (document.drafts.notes = "from viewer"));
    expect((await viewer.post("/api/state/sync", { workspaceId: id, operations: [edit] }).expect(403)).body.error.code).toBe("INSUFFICIENT_ROLE");
    await viewer.post("/api/state/snapshot", { workspaceId: id, label: "mine", expectedVersion: 1 }).expect(403);
    await viewer.patch(`/api/workspaces/${id}`, { name: "Hijacked" }).expect(403);
    await viewer.delete(`/api/workspaces/${id}`).expect(403);
    await share(viewer, id, "someone@example.com", "EDITOR").expect(403);

    const after = (await owner.get(`/api/state/${id}`).expect(200)).body.data;
    expect(after.version).toBe(1);
    expect(after.document.drafts.notes).not.toBe("from viewer");
  });

  it("lets an editor change content but not manage people or delete", async () => {
    const owner = await member("Asha");
    const editor = await member("Rahul");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    await share(owner, id, editor.email, "EDITOR").expect(201);

    const edit = operationFrom(state, (document) => void (document.drafts.notes = "from editor"));
    const synced = (await editor.post("/api/state/sync", { workspaceId: id, operations: [edit] }).expect(200)).body.data;
    expect(synced.results[0].status).toBe("applied");
    expect(synced.state.role).toBe("EDITOR");
    expect((await owner.get(`/api/state/${id}`).expect(200)).body.data.document.drafts.notes).toBe("from editor");

    await editor.post("/api/state/snapshot", { workspaceId: id, label: "editor save", expectedVersion: 2 }).expect(201);
    await editor.patch(`/api/workspaces/${id}`, { description: "Edited" }).expect(200);
    await editor.delete(`/api/workspaces/${id}`).expect(403);
    await share(editor, id, "third@example.com", "VIEWER").expect(403);
    await editor.patch(`/api/workspaces/${id}/members/${owner.deviceId}`, { role: "VIEWER" }).expect(403);
  });

  it("raises conflicts between two people and names their devices", async () => {
    const owner = await member("Asha");
    const editor = await member("Rahul");
    const viewer = await member("Vikram");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    await share(owner, id, editor.email, "EDITOR").expect(201);
    await share(owner, id, viewer.email, "VIEWER").expect(201);
    await owner.post("/api/state/sync", { workspaceId: id, operations: [operationFrom(state, (document) => void (document.data.filters.region = "Europe"))] }).expect(200);
    await editor.post("/api/state/sync", { workspaceId: id, operations: [operationFrom(state, (document) => void (document.data.filters.region = "Asia Pacific"))] }).expect(200);

    const open = (await viewer.get(`/api/state/${id}`).expect(200)).body.data.openConflicts;
    expect(open).toHaveLength(1);
    expect(open[0].localDevice).toBe("Rahul laptop (Rahul)");
    expect(open[0].remoteDevice).toBe("Asha laptop (Asha)");
    const body = { choice: "remote", observedRemote: open[0].latest };
    await viewer.post(`/api/conflicts/${open[0].id}/resolve`, body).expect(403);
    const resolved = (await owner.post(`/api/conflicts/${open[0].id}/resolve`, body).expect(200)).body.data;
    expect(resolved.openConflicts).toHaveLength(0);
  });

  it("invites someone who has not signed up yet", async () => {
    const owner = await member("Asha");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    const email = `${crypto.randomUUID()}@example.com`;
    const invited = (await share(owner, id, email.toUpperCase(), "EDITOR").expect(201)).body.data;
    expect(invited.invites).toEqual([expect.objectContaining({ email, role: "EDITOR" })]);
    expect(invited.members).toHaveLength(1);
    await share(owner, id, owner.email, "EDITOR").expect(400);

    const newcomer = await member("Newcomer", email);
    const listed = (await newcomer.get("/api/workspaces").expect(200)).body.data;
    expect(listed).toEqual([expect.objectContaining({ id, role: "EDITOR" })]);
    const people = (await owner.get(`/api/workspaces/${id}/members`).expect(200)).body.data;
    expect(people.invites).toHaveLength(0);
    expect(people.members.map((entry: { role: string }) => entry.role)).toEqual(["OWNER", "EDITOR"]);
  });

  it("changes roles, removes people and lets members leave", async () => {
    const owner = await member("Asha");
    const editor = await member("Rahul");
    const other = await member("Meera");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    await share(owner, id, editor.email, "EDITOR").expect(201);
    await share(owner, id, other.email, "EDITOR").expect(201);
    const people = (await owner.get(`/api/workspaces/${id}/members`).expect(200)).body.data.members;
    const ownerId = people.find((entry: { role: string }) => entry.role === "OWNER").userId;
    const editorId = people.find((entry: { email: string }) => entry.email === editor.email).userId;
    const otherId = people.find((entry: { email: string }) => entry.email === other.email).userId;

    await owner.patch(`/api/workspaces/${id}/members/${editorId}`, { role: "VIEWER" }).expect(200);
    await editor.post("/api/state/sync", { workspaceId: id, operations: [operationFrom(state, (document) => void (document.drafts.notes = "late"))] }).expect(403);
    await owner.patch(`/api/workspaces/${id}/members/${ownerId}`, { role: "VIEWER" }).expect(400);
    await owner.delete(`/api/workspaces/${id}/members/${ownerId}`).expect(400);
    await editor.delete(`/api/workspaces/${id}/members/${otherId}`).expect(403);

    await owner.delete(`/api/workspaces/${id}/members/${editorId}`).expect(204);
    await editor.get(`/api/state/${id}`).expect(404);
    expect((await editor.get("/api/workspaces").expect(200)).body.data).toHaveLength(0);

    await other.delete(`/api/workspaces/${id}/members/${otherId}`).expect(204);
    await other.get(`/api/state/${id}`).expect(404);
    expect((await owner.get(`/api/workspaces/${id}/members`).expect(200)).body.data.members).toHaveLength(1);
  });

  it("pushes changes to every member and blocks removed people from the room", async () => {
    const owner = await member("Asha");
    const editor = await member("Rahul");
    const state = await createWorkspace(owner);
    const id = state.workspaceId;
    await share(owner, id, editor.email, "EDITOR").expect(201);
    const connect = (actor: { token: string; deviceId: string }) => io(application.url, { auth: { token: actor.token, deviceId: actor.deviceId }, transports: ["websocket"], reconnection: false });
    const socket = connect(owner);
    await new Promise<void>((resolve) => void socket.once("connect", resolve));
    const changed = new Promise<{ version: number }>((resolve) => void socket.once("state:changed", resolve));
    await editor.post("/api/state/sync", { workspaceId: id, operations: [operationFrom(state, (document) => void (document.drafts.notes = "hello owner"))] }).expect(200);
    expect((await changed).version).toBe(2);

    const people = (await owner.get(`/api/workspaces/${id}/members`).expect(200)).body.data.members;
    const editorId = people.find((entry: { email: string }) => entry.email === editor.email).userId;
    const guest = connect(editor);
    await new Promise<void>((resolve) => void guest.once("connect", resolve));
    expect(await guest.emitWithAck("workspace:join", { workspaceId: id })).toEqual({ ok: true });
    await owner.delete(`/api/workspaces/${id}/members/${editorId}`).expect(204);
    expect(await guest.emitWithAck("workspace:join", { workspaceId: id })).toMatchObject({ error: "FORBIDDEN" });
    socket.close();
    guest.close();
  });
});
