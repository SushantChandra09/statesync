import { describe, expect, it } from "vitest";
import { createSampleDocument, diffDocuments, evaluateExpression, mergeIdList, mergeOperation, reconstructSession, createDefaultContext, composeChanges, applyChanges, createIndiaDocument, aggregateSales, documentSchema, reconstructDocument, type Operation, type WorkspaceDocument } from "../src";

const base = createSampleDocument("Sales");
const operation = (edit: (draft: WorkspaceDocument) => void, baseVersion = 1, from = base): Operation => {
  const next = structuredClone(from);
  edit(next);
  return { operationId: crypto.randomUUID(), baseVersion, createdAt: new Date().toISOString(), changes: diffDocuments(from, next) };
};

describe("state capture", () => {
  it("records only changed fields", () => {
    const { changes } = operation((draft) => void (draft.data.filters.region = "Europe"));
    expect(changes.map((change) => change.path)).toEqual(["data.filters.region"]);
    expect(applyChanges(base, changes).data.filters.region).toBe("Europe");
  });
  it("composes successive edits into one change", () => {
    const first = operation((draft) => void (draft.drafts.notes = "a"));
    const second = operation((draft) => void (draft.drafts.notes = "ab"), 1, applyChanges(base, first.changes));
    expect(composeChanges(first.changes, second.changes)[0]).toMatchObject({ before: { value: "" }, after: { value: "ab" } });
  });
});

describe("conflict detection", () => {
  const remote = mergeOperation(base, {}, 1, operation((draft) => void (draft.data.widgets["region-bar"]!.title = "Remote")), "b");
  it("merges independent fields", () => {
    const result = mergeOperation(remote.document, remote.fieldVersions, remote.version, operation((draft) => void (draft.data.widgets["region-bar"]!.type = "line")), "a");
    expect(result.status).toBe("applied");
    expect(result.document.data.widgets["region-bar"]).toMatchObject({ title: "Remote", type: "line" });
  });
  it("preserves both values for the same field", () => {
    const result = mergeOperation(remote.document, remote.fieldVersions, remote.version, operation((draft) => void (draft.data.widgets["region-bar"]!.title = "Local")), "a");
    expect(result.status).toBe("conflicted");
    expect(result.conflicts[0]).toMatchObject({ local: { value: "Local" }, remote: { value: "Remote" } });
    expect(result.version).toBe(remote.version);
  });
  it("treats identical edits as converged", () => {
    expect(mergeOperation(remote.document, remote.fieldVersions, remote.version, operation((draft) => void (draft.data.widgets["region-bar"]!.title = "Remote")), "a").status).toBe("noop");
  });
  it("conflicts when editing a widget that another device removed", () => {
    const removed = mergeOperation(base, {}, 1, operation((draft) => { delete draft.data.widgets["channel-mix"]; draft.data.widgetOrder = draft.data.widgetOrder.filter((id) => id !== "channel-mix"); }), "b");
    const result = mergeOperation(removed.document, removed.fieldVersions, removed.version, operation((draft) => void (draft.data.widgets["channel-mix"]!.title = "Kept")), "a");
    expect(result.conflicts[0]).toMatchObject({ path: "data.widgets.channel-mix", remote: { present: false }, local: { value: { title: "Kept" } } });
  });
  it("conflicts when removing a widget that another device edited", () => {
    const result = mergeOperation(remote.document, remote.fieldVersions, remote.version, operation((draft) => { delete draft.data.widgets["region-bar"]; draft.data.widgetOrder = draft.data.widgetOrder.filter((id) => id !== "region-bar"); }), "a");
    expect(result.conflicts.map((conflict) => conflict.path)).toContain("data.widgets.region-bar");
    expect(result.document.data.widgetOrder).toContain("region-bar");
  });
  it("rejects operations that would corrupt the document", () => {
    const invalid: Operation = { operationId: crypto.randomUUID(), baseVersion: 1, createdAt: new Date().toISOString(), changes: [{ path: "data.filters.region", before: { present: true, value: "all" }, after: { present: true, value: "Mars" } }] };
    expect(mergeOperation(base, {}, 1, invalid, "a").status).toBe("rejected");
  });
});

describe("list merging", () => {
  it("combines concurrent additions and removals", () => {
    expect(mergeIdList(["a", "b"], ["a", "b", "c"], ["b", "d"])).toEqual(["b", "d", "c"]);
  });
  it("refuses two different reorderings", () => {
    expect(mergeIdList(["a", "b", "c"], ["c", "a", "b"], ["b", "a", "c"])).toBeNull();
  });
});

describe("reconstruction", () => {
  it("restores a complete session", () => {
    const context = { ...createDefaultContext("w"), stage: "filters" as const, selectedWidgetIds: ["region-bar"] };
    expect(reconstructSession({ workspaceId: "w", title: "Sales", document: base, context })).toMatchObject({ completeness: "complete", confidence: 100 });
  });
  it("migrates version one state", () => {
    const legacy = { schemaVersion: 1, data: base.data, notes: "old note" };
    const result = reconstructSession({ workspaceId: "w", title: "Sales", document: legacy, context: { ...createDefaultContext("w"), schemaVersion: 1, selectedWidgetIds: undefined, selectedWidgetId: "region-bar" } });
    expect(result.document.drafts.notes).toBe("old note");
    expect(result.context.selectedWidgetIds).toEqual(["region-bar"]);
  });
  it("reports partial recovery instead of claiming success", () => {
    const broken = { ...base, data: { ...base.data, widgets: { ...base.data.widgets, bad: { id: "bad" } } } };
    const result = reconstructSession({ workspaceId: "w", title: "Sales", document: broken, context: null });
    expect(result.completeness).toBe("partial");
    expect(result.confidence).toBeLessThan(100);
    expect(Object.keys(result.document.data.widgets)).toHaveLength(5);
  });
});

describe("india sample", () => {
  it("is a valid document with data for its own zones", () => {
    const india = createIndiaDocument("Store");
    expect(documentSchema.safeParse(india).success).toBe(true);
    expect(aggregateSales({ ...india.data.filters, region: "South India" }, "revenue", "month", "india")).toHaveLength(12);
    expect(reconstructSession({ workspaceId: "w", title: "Store", document: { ...india, drafts: null }, context: null }).document.data.market).toBe("india");
  });
});

describe("calculator", () => {
  it("evaluates arithmetic safely", () => {
    expect(evaluateExpression("(1,200 + 300) * 2")).toBe(3000);
    expect(evaluateExpression("alert(1)")).toBeNull();
    expect(evaluateExpression("1/0")).toBeNull();
  });
});

describe("manual data entries", () => {
  const entry = (id: string, revenue: number) => ({ id, month: "Dec" as const, region: "South India" as const, channel: "Online" as const, product: "Books", revenue, orders: 10, profit: 100 });

  it("adds each entry separately so two devices do not conflict", () => {
    const base = createIndiaDocument("Store");
    const edit = (id: string) => {
      const next = structuredClone(base);
      next.data.entries = { [id]: entry(id, 5000) };
      return { operationId: crypto.randomUUID(), baseVersion: 1, createdAt: new Date().toISOString(), changes: diffDocuments(base, next) };
    };
    const first = edit("e-one");
    expect(first.changes.map((change) => change.path)).toEqual(["data.entries.e-one"]);
    const one = mergeOperation(base, {}, 1, first, "laptop");
    const two = mergeOperation(one.document, one.fieldVersions, one.version, edit("e-two"), "tablet");
    expect(two.status).toBe("applied");
    expect(Object.keys(two.document.data.entries ?? {}).sort()).toEqual(["e-one", "e-two"]);
    expect(reconstructDocument(two.document, "Store").document.data.entries).toEqual(two.document.data.entries);
  });

  it("includes entries in chart totals and respects filters", () => {
    const filters = { region: "all" as const, channel: "all" as const, period: "12m" as const };
    const total = (extra: ReturnType<typeof entry>[], region: "all" | "North India" = "all") => aggregateSales({ ...filters, region }, "revenue", "month", "india", extra).reduce((sum, item) => sum + item.value, 0);
    expect(total([entry("e-one", 5000)]) - total([])).toBe(5000);
    expect(total([entry("e-one", 5000)], "North India")).toBe(total([], "North India"));
    expect(aggregateSales(filters, "revenue", "product", "india", [entry("e-one", 5000)])).toContainEqual({ label: "Books", value: 5000 });
  });
});
