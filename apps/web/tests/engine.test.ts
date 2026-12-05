import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApplication, createActor, secondDevice, type Actor, type TestApplication } from "../../api/tests/support";
import { StateSyncStore } from "../src/engine/store";
import { WorkspaceEngine } from "../src/engine/workspace-engine";
import { createApiClient } from "../src/lib/api-client";

let application: TestApplication;
beforeAll(async () => void (application = await startApplication({ generator: null })));
afterAll(() => application.close());

function createDevice(actor: Actor, workspaceId: string, storeName = crypto.randomUUID()) {
  const network = { online: true, dropResponses: false };
  const client = createApiClient({ baseUrl: application.url, getToken: () => actor.token, getDeviceId: () => actor.deviceId, isReachable: () => network.online });
  const transport = {
    ...client,
    sync: async (body: unknown) => {
      const response = await client.sync(body);
      if (network.dropResponses) {
        const { ApiError } = await import("../src/lib/api-client");
        throw new ApiError(0, "NETWORK", "Connection dropped");
      }
      return response;
    },
  };
  const open = (interrupted?: () => Promise<boolean>) => new WorkspaceEngine({ scope: actor.deviceId, workspaceId, store: new StateSyncStore(storeName), transport, isOnline: () => network.online, syncDelay: 60_000, coalesceWindow: 0, interrupted });
  return { network, open, client };
}

async function setup() {
  const email = `${crypto.randomUUID()}@example.com`;
  const laptop = await createActor(application, email);
  const tablet = await secondDevice(application, email);
  const workspace = (await laptop.post("/api/workspaces", { name: "Sales", template: "sales" }).expect(201)).body.data;
  return { laptop, tablet, workspaceId: workspace.id as string };
}

describe("offline engine against the real API", () => {
  it("persists offline edits and context across a browser restart, then synchronizes", async () => {
    const { laptop, workspaceId } = await setup();
    const device = createDevice(laptop, workspaceId);
    const engine = device.open();
    await engine.load();
    device.network.online = false;
    engine.edit("Changed region", (draft) => void (draft.data.filters.region = "Europe"));
    engine.edit("Wrote notes", (draft) => void (draft.drafts.notes = "unsaved"));
    engine.updateContext({ stage: "filters", selectedWidgetIds: ["region-bar"], scroll: { canvas: 300, inspector: 0 } });
    expect(engine.getSnapshot()).toMatchObject({ syncStatus: "offline" });
    await engine.flush();
    engine.dispose();

    const reopened = device.open();
    await reopened.load();
    const restored = reopened.getSnapshot();
    expect(restored.queue).toHaveLength(2);
    expect(restored.document.drafts.notes).toBe("unsaved");
    expect(restored.context).toMatchObject({ stage: "filters", scroll: { canvas: 300 } });

    device.network.online = true;
    await reopened.synchronize();
    expect(reopened.getSnapshot()).toMatchObject({ syncStatus: "synced", version: 3 });
    expect(reopened.getSnapshot().queue).toHaveLength(0);
    reopened.dispose();
  });

  it("reports what was restored after an unexpected close and keeps the page position", async () => {
    const { laptop, workspaceId } = await setup();
    const device = createDevice(laptop, workspaceId);
    const engine = device.open();
    await engine.load();
    device.network.online = false;
    engine.edit("Wrote notes", (draft) => void (draft.drafts.notes = "before the crash"));
    engine.updateContext({ stage: "filters", scroll: { canvas: 0, inspector: 0, page: 420 }, lastAction: "Wrote notes" });
    await engine.flush();

    const reopened = device.open(async () => true);
    await reopened.load();
    expect(reopened.getSnapshot().interruption).toEqual({ stage: "filters", lastAction: "Wrote notes", pending: 1 });
    expect(reopened.getSnapshot().context.scroll.page).toBe(420);
    expect(reopened.getSnapshot().document.drafts.notes).toBe("before the crash");
    reopened.dismissInterruption();
    expect(reopened.getSnapshot().interruption).toBeNull();

    device.network.online = true;
    await reopened.synchronize();
    const normal = device.open(async () => false);
    await normal.load();
    expect(normal.getSnapshot().interruption).toBeNull();
    expect(normal.getSnapshot().context.scroll.page).toBe(420);
    engine.dispose();
    reopened.dispose();
    normal.dispose();
  });

  it("does not apply an operation twice when the response is lost", async () => {
    const { laptop, workspaceId } = await setup();
    const device = createDevice(laptop, workspaceId);
    const engine = device.open();
    await engine.load();
    device.network.dropResponses = true;
    engine.edit("Renamed", (draft) => void (draft.data.title = "Once"));
    await engine.synchronize();
    expect(engine.getSnapshot().queue).toHaveLength(1);
    device.network.dropResponses = false;
    await engine.synchronize();
    expect(engine.getSnapshot()).toMatchObject({ version: 2 });
    expect(engine.getSnapshot().lastResults[0]).toMatchObject({ duplicate: true });
    engine.dispose();
  });

  it("restores context on a second device and converges after a conflict", async () => {
    const { laptop, tablet, workspaceId } = await setup();
    const deviceA = createDevice(laptop, workspaceId);
    const deviceB = createDevice(tablet, workspaceId);
    const a = deviceA.open();
    await a.load();
    a.updateContext({ stage: "configuration", selectedWidgetIds: ["region-bar"] });
    await a.synchronize();
    deviceA.network.online = false;
    a.edit("A renamed chart", (draft) => void (draft.data.widgets["region-bar"]!.title = "From A"));
    a.edit("A changed channel", (draft) => void (draft.data.filters.channel = "Partner"));

    const b = deviceB.open();
    await b.load();
    expect(b.getSnapshot().context).toMatchObject({ stage: "configuration", selectedWidgetIds: ["region-bar"] });
    expect(b.getSnapshot().recovery?.reconstruction.completeness).toBe("partial");
    expect(b.getSnapshot().document.data.widgets["region-bar"]!.title).toBe("Profit by region");
    b.edit("B renamed chart", (draft) => void (draft.data.widgets["region-bar"]!.title = "From B"));
    await b.synchronize();

    deviceA.network.online = true;
    await a.synchronize();
    const conflict = a.getSnapshot().openConflicts[0]!;
    expect(conflict).toMatchObject({ local: { value: "From A" }, latest: { value: "From B" } });
    expect(a.getSnapshot().document.data.filters.channel).toBe("Partner");

    a.adopt(await deviceA.client.post(`/conflicts/${conflict.id}/resolve`, { choice: "local", observedRemote: conflict.latest }));
    await b.refresh();
    expect(b.getSnapshot().document).toEqual(a.getSnapshot().document);
    expect(b.getSnapshot().document.data.widgets["region-bar"]!.title).toBe("From A");
    a.dispose();
    b.dispose();
  });

  it("never overwrites a newer remote value with edits queued behind a stale one", async () => {
    const { laptop, tablet, workspaceId } = await setup();
    const deviceA = createDevice(laptop, workspaceId);
    const a = deviceA.open();
    const b = createDevice(tablet, workspaceId).open();
    await a.load();
    await b.load();
    deviceA.network.online = false;
    a.edit("one", (draft) => void (draft.drafts.notes = "a1"));
    b.edit("remote", (draft) => void (draft.drafts.notes = "b"));
    await b.synchronize();
    a.edit("two", (draft) => void (draft.drafts.notes = "a2"));
    deviceA.network.online = true;
    await a.synchronize();
    expect(a.getSnapshot().document.drafts.notes).toBe("b");
    expect(a.getSnapshot().openConflicts).toHaveLength(1);
    expect(a.getSnapshot().openConflicts[0]!.local.value).toBe("a2");
    a.dispose();
    b.dispose();
  });

  it("discards only the local queue on request", async () => {
    const { laptop, workspaceId } = await setup();
    const device = createDevice(laptop, workspaceId);
    const engine = device.open();
    await engine.load();
    device.network.online = false;
    engine.edit("temp", (draft) => void (draft.data.title = "Throwaway"));
    await engine.discardPending();
    expect(engine.getSnapshot().document.data.title).toBe("Sales");
    expect(engine.getSnapshot().queue).toHaveLength(0);
    engine.dispose();
  });
});
