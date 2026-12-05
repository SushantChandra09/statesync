import { isEqual, type ActivityDto, type Paged, type SnapshotDto, type UserDto, type WorkspaceDto, type WorkspaceStateDto } from "@statesync/shared";
import { WorkspaceEngine } from "@/engine/workspace-engine";
import type { StateSyncStore } from "@/engine/store";
import { editDocument, updateWidget } from "@/features/editor/actions";
import { createApiClient, type ApiClient } from "@/lib/api-client";

export type DeviceKey = "A" | "B";

export interface DemoDevice {
  key: DeviceKey;
  name: string;
  deviceId: string;
  client: ApiClient;
  getToken: () => string;
  network: { simulatedOnline: boolean };
  engine: WorkspaceEngine | null;
}

export interface DemoSession {
  userId: string;
  workspaceId: string | null;
  devices: Record<DeviceKey, DemoDevice>;
}

export interface DemoTimeline {
  activity: ActivityDto[];
  versions: SnapshotDto[];
}

export interface DemoHost {
  baseUrl: string;
  store: StateSyncStore;
  browserOnline: () => boolean;
}

const CHART = "region-bar";

export async function createDemoSession(host: DemoHost): Promise<DemoSession> {
  const anonymous = createApiClient({ baseUrl: host.baseUrl, getToken: () => null, getDeviceId: () => null });
  const { user, tokens } = await anonymous.post<{ user: UserDto; tokens: [string, string] }>("/auth/demo");
  const create = async (key: DeviceKey, name: string, type: "laptop" | "tablet", token: string): Promise<DemoDevice> => {
    const network = { simulatedOnline: true };
    let deviceId = "";
    const client = createApiClient({ baseUrl: host.baseUrl, getToken: () => token, getDeviceId: () => deviceId || null, isReachable: () => network.simulatedOnline && host.browserOnline() });
    deviceId = (await client.post<{ id: string }>("/auth/device", { clientKey: crypto.randomUUID(), name, type, browser: "Demo simulator", os: type === "laptop" ? "macOS" : "iPadOS" })).id;
    return { key, name, deviceId, client, getToken: () => token, network, engine: null };
  };
  const [first, second] = await Promise.all([create("A", "Laptop A", "laptop", tokens[0]), create("B", "Tablet B", "tablet", tokens[1])]);
  return { userId: user.id, workspaceId: null, devices: { A: first, B: second } };
}

function createEngine(host: DemoHost, session: DemoSession, device: DemoDevice) {
  if (!session.workspaceId) throw new Error("Create the workspace first");
  device.engine = new WorkspaceEngine({
    scope: `demo:${session.userId}:${device.key}`,
    workspaceId: session.workspaceId,
    store: host.store,
    transport: device.client,
    isOnline: () => device.network.simulatedOnline && host.browserOnline(),
  });
  return device.engine;
}

export function setSimulatedNetwork(device: DemoDevice, online: boolean) {
  device.network.simulatedOnline = online;
  device.engine?.networkChanged();
}

const engineOf = (device: DemoDevice) => {
  if (!device.engine) throw new Error(`${device.name} has not opened the workspace yet`);
  return device.engine;
};

function expect(condition: boolean, failure: string): asserts condition {
  if (!condition) throw new Error(failure);
}

async function synced(engine: WorkspaceEngine) {
  await engine.synchronize();
  await engine.synchronize();
  const snapshot = engine.getSnapshot();
  expect(snapshot.online, "The device is offline");
  expect(snapshot.queue.length === 0, snapshot.syncError ?? "Operations are still pending");
  return snapshot;
}

export interface DemoStep {
  title: string;
  device: DeviceKey;
  run: (session: DemoSession, host: DemoHost) => Promise<string>;
}

export const demoSteps: DemoStep[] = [
  {
    title: "Create an Indian online store workspace",
    device: "A",
    run: async (session) => {
      const workspace = await session.devices.A.client.post<WorkspaceDto>("/workspaces", { name: "Live Demo: BazaarNova India Sales", template: "india" });
      session.workspaceId = workspace.id;
      return `Workspace ${workspace.id.slice(0, 8)} stored in PostgreSQL with ${workspace.widgetCount} widgets`;
    },
  },
  {
    title: "Open the dashboard editor on Laptop A",
    device: "A",
    run: async (session, host) => {
      const engine = createEngine(host, session, session.devices.A);
      await engine.load();
      expect(engine.getSnapshot().ready, engine.getSnapshot().loadError ?? "Editor did not load");
      return `Local replica created in IndexedDB at version ${engine.getSnapshot().version}`;
    },
  },
  {
    title: "Select a chart",
    device: "A",
    run: async (session) => {
      engineOf(session.devices.A).updateContext({ stage: "selection", selectedWidgetIds: [CHART], lastAction: "Selected “Profit by zone”" });
      return `Selection captured: ${CHART}`;
    },
  },
  {
    title: "Modify its configuration",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      engine.updateContext({ stage: "configuration", activeTab: "data" });
      updateWidget(engine, CHART, "type", "line");
      updateWidget(engine, CHART, "groupBy", "month");
      updateWidget(engine, CHART, "accent", "amber");
      return "Chart type, grouping and accent recorded as field-level operations";
    },
  },
  {
    title: "Change a filter",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      engine.updateContext({ stage: "filters" });
      editDocument(engine, "Set region filter to South India", (draft) => void (draft.data.filters.region = "South India"));
      return "data.filters.region → South India";
    },
  },
  {
    title: "Enter unsaved text and a temporary calculation",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      editDocument(engine, "Wrote notes", (draft) => {
        draft.drafts.notes = "Diwali campaign is lifting South India. Verify the Partner channel.";
        draft.drafts.calculatorLabel = "Monthly gap to Diwali target (₹)";
        draft.drafts.calculatorExpression = "(25000000 - 18750000) / 3";
      });
      engine.updateContext({ activeTab: "notes", panels: { ...engine.getSnapshot().context.panels, calculator: true } });
      return "Notes and calculator captured without saving a version";
    },
  },
  {
    title: "Move to another stage and capture the state",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      engine.updateContext({ stage: "configuration", scroll: { canvas: 160, inspector: 0 }, lastAction: "Configuring “Profit by zone”" });
      const snapshot = await synced(engine);
      return `Server acknowledged version ${snapshot.version}; context stored for Laptop A`;
    },
  },
  {
    title: "Disconnect Laptop A (simulation)",
    device: "A",
    run: async (session) => {
      setSimulatedNetwork(session.devices.A, false);
      return "Requests from Laptop A now fail before leaving the browser";
    },
  },
  {
    title: "Keep editing offline and queue operations",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      updateWidget(engine, CHART, "title", "South India festive profit");
      editDocument(engine, "Added a follow-up", (draft) => void (draft.pendingActions["a-demo"] = { id: "a-demo", type: "follow-up", label: "Confirm Diwali stock with the Chennai warehouse", createdAt: new Date().toISOString() }));
      editDocument(engine, "Set period filter to 6m", (draft) => void (draft.data.filters.period = "6m"));
      await engine.flush();
      const { queue, syncStatus } = engine.getSnapshot();
      expect(syncStatus === "offline" && queue.length >= 3, "Expected queued offline operations");
      return `${queue.length} operations in IndexedDB: ${queue.map((operation) => operation.operationId.slice(0, 6)).join(", ")}`;
    },
  },
  {
    title: "Switch to Tablet B and restore the workspace",
    device: "B",
    run: async (session, host) => {
      const engine = createEngine(host, session, session.devices.B);
      await engine.load();
      const { recovery, context } = engine.getSnapshot();
      expect(recovery !== null, "No recovery was produced");
      return `Restored ${context.stage} stage and selection from Laptop A: ${recovery.reconstruction.completeness}, ${recovery.reconstruction.confidence}% confidence (Laptop A's offline edits are not on the server)`;
    },
  },
  {
    title: "Edit the same chart title on Tablet B",
    device: "B",
    run: async (session) => {
      const engine = engineOf(session.devices.B);
      updateWidget(engine, CHART, "title", "Zone-wise profit");
      const snapshot = await synced(engine);
      return `Tablet B synchronized version ${snapshot.version}`;
    },
  },
  {
    title: "Reconnect Laptop A and synchronize",
    device: "A",
    run: async (session) => {
      const engine = engineOf(session.devices.A);
      setSimulatedNetwork(session.devices.A, true);
      const snapshot = await synced(engine);
      expect(snapshot.openConflicts.length > 0, "Expected the title conflict");
      return `Independent edits merged; ${snapshot.openConflicts.length} conflict on ${snapshot.openConflicts[0]?.path}`;
    },
  },
  {
    title: "Resolve the conflict",
    device: "A",
    run: async (session) => {
      const device = session.devices.A;
      const engine = engineOf(device);
      await engine.refresh();
      const conflict = engine.getSnapshot().openConflicts[0];
      if (!conflict) return "Already resolved by your choice";
      engine.adopt(await device.client.post<WorkspaceStateDto>(`/conflicts/${conflict.id}/resolve`, { choice: "manual", value: "South India zone-wise festive profit", observedRemote: conflict.latest }));
      return "Manual merge applied: “South India zone-wise festive profit” (choose in the panel before this step to decide differently)";
    },
  },
  {
    title: "Verify both devices converged",
    device: "B",
    run: async (session) => {
      const first = engineOf(session.devices.A);
      const second = engineOf(session.devices.B);
      await first.refresh();
      await second.refresh();
      const left = await synced(first);
      const right = await synced(second);
      expect(left.openConflicts.length === 0, "Conflicts remain open");
      expect(isEqual(left.document, right.document), "The two devices hold different documents");
      return `Documents are identical at version ${right.version}`;
    },
  },
  {
    title: "Display the recovery timeline",
    device: "B",
    run: async (session) => {
      const timeline = await readTimeline(session);
      return `${timeline.activity.length} audit events and ${timeline.versions.length} stored versions`;
    },
  },
];

export async function readTimeline(session: DemoSession): Promise<DemoTimeline> {
  const client = session.devices.B.client;
  const [activity, versions] = await Promise.all([
    client.get<Paged<ActivityDto>>(`/activity?limit=30&workspaceId=${session.workspaceId}`),
    client.get<Paged<SnapshotDto>>(`/state/${session.workspaceId}/history?limit=30`),
  ]);
  return { activity: activity.items.reverse(), versions: versions.items };
}
