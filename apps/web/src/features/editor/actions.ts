import type { DataEntry, Widget, WorkspaceDocument } from "@statesync/shared";
import type { WorkspaceEngine } from "@/engine/workspace-engine";

export function addWidget(engine: WorkspaceEngine, title: string, type: Widget["type"]) {
  const id = `w-${crypto.randomUUID().slice(0, 12)}`;
  const name = title.trim() || `New ${type} widget`;
  engine.edit(`Added “${name}”`, (draft) => {
    draft.data.widgets[id] = { id, title: name, type, metric: "revenue", groupBy: type === "pie" ? "channel" : "month", accent: "violet", wide: false, target: 0 };
    draft.data.widgetOrder.push(id);
  });
  engine.updateContext({ selectedWidgetIds: [id], stage: "configuration", panels: { ...engine.getSnapshot().context.panels, dialog: "none", inspector: true }, dialogDraft: { title: "", type: "bar" } });
}

export function removeWidget(engine: WorkspaceEngine, id: string) {
  const title = engine.getSnapshot().document.data.widgets[id]?.title ?? "widget";
  engine.edit(`Removed “${title}”`, (draft) => {
    delete draft.data.widgets[id];
    draft.data.widgetOrder = draft.data.widgetOrder.filter((entry) => entry !== id);
  });
  engine.updateContext({ selectedWidgetIds: engine.getSnapshot().context.selectedWidgetIds.filter((entry) => entry !== id) });
}

export function moveWidget(engine: WorkspaceEngine, id: string, targetIndex: number) {
  engine.edit("Reordered widgets", (draft) => {
    const order = draft.data.widgetOrder.filter((entry) => entry !== id);
    order.splice(Math.max(0, Math.min(order.length, targetIndex)), 0, id);
    draft.data.widgetOrder = order;
  });
}

export function updateWidget<K extends keyof Widget>(engine: WorkspaceEngine, id: string, key: K, value: Widget[K]) {
  const title = engine.getSnapshot().document.data.widgets[id]?.title ?? "widget";
  engine.edit(`Changed ${key} of “${title}”`, (draft) => {
    const widget = draft.data.widgets[id];
    if (widget) widget[key] = value;
  });
}

export function addEntry(engine: WorkspaceEngine, entry: Omit<DataEntry, "id">) {
  const id = `e-${crypto.randomUUID().slice(0, 12)}`;
  engine.edit(`Added data for ${entry.product}, ${entry.month}`, (draft) => {
    draft.data.entries = { ...draft.data.entries, [id]: { id, ...entry } };
  });
}

export function removeEntry(engine: WorkspaceEngine, id: string) {
  const entry = engine.getSnapshot().document.data.entries?.[id];
  engine.edit(`Removed data for ${entry?.product ?? "an entry"}`, (draft) => {
    delete draft.data.entries?.[id];
  });
}

export function editDocument(engine: WorkspaceEngine, label: string, mutate: (draft: WorkspaceDocument) => void) {
  engine.edit(label, mutate);
}
