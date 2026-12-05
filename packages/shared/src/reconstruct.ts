import {
  CONTEXT_SCHEMA_VERSION,
  DOCUMENT_SCHEMA_VERSION,
  contextSchema,
  createDefaultContext,
  createEmptyDocument,
  documentSchema,
  filtersSchema,
  pendingActionSchema,
  entrySchema,
  widgetSchema,
  type OperationalContext,
  type WorkspaceDocument,
} from "./schema";
import { isRecord } from "./changes";
import { repairWidgetOrder } from "./merge";

type Migration = (input: Record<string, unknown>) => Record<string, unknown>;

export const documentMigrations: Record<number, Migration> = {
  1: ({ notes, ...rest }) => ({
    ...rest,
    schemaVersion: 2,
    drafts: { notes: typeof notes === "string" ? notes : "", calculatorExpression: "", calculatorLabel: "" },
    pendingActions: {},
  }),
};

export const contextMigrations: Record<number, Migration> = {
  1: ({ selectedWidgetId, ...rest }) => ({
    ...rest,
    schemaVersion: 2,
    selectedWidgetIds: typeof selectedWidgetId === "string" ? [selectedWidgetId] : [],
  }),
};

export function migrate(input: unknown, migrations: Record<number, Migration>, target: number): Record<string, unknown> | null {
  if (!isRecord(input) || typeof input.schemaVersion !== "number") return null;
  let current = input;
  while ((current.schemaVersion as number) < target) {
    const step = migrations[current.schemaVersion as number];
    if (!step) return null;
    current = step(current);
  }
  return current.schemaVersion === target ? current : null;
}

export interface ReconstructionIssue {
  section: string;
  reason: string;
}

export interface Reconstruction {
  document: WorkspaceDocument;
  context: OperationalContext;
  issues: ReconstructionIssue[];
  restoredSections: string[];
  confidence: number;
  completeness: "complete" | "partial" | "unavailable";
}

export interface ReconstructionInput {
  workspaceId: string;
  title: string;
  document: unknown;
  context: unknown;
  unreportedChangesPossible?: boolean;
  openConflicts?: number;
}

const sectionWeights = { content: 35, drafts: 15, pendingActions: 10, stage: 15, selection: 10, view: 15 };

export function reconstructDocument(input: unknown, title: string): { document: WorkspaceDocument; issues: ReconstructionIssue[]; lost: boolean } {
  const migrated = migrate(input, documentMigrations, DOCUMENT_SCHEMA_VERSION);
  const fallback = createEmptyDocument(title);
  if (!migrated) return { document: fallback, issues: [{ section: "content", reason: "Stored document is missing or uses an unsupported schema" }], lost: true };
  const parsed = documentSchema.safeParse(migrated);
  if (parsed.success) return { document: repairWidgetOrder(parsed.data), issues: [], lost: false };

  const issues: ReconstructionIssue[] = [];
  const data = isRecord(migrated.data) ? migrated.data : {};
  const widgets: WorkspaceDocument["data"]["widgets"] = {};
  for (const [id, candidate] of Object.entries(isRecord(data.widgets) ? data.widgets : {})) {
    const widget = widgetSchema.safeParse(candidate);
    if (widget.success) widgets[id] = widget.data;
    else issues.push({ section: "content", reason: `Widget ${id} could not be restored` });
  }
  const entries: NonNullable<WorkspaceDocument["data"]["entries"]> = {};
  for (const [id, candidate] of Object.entries(isRecord(data.entries) ? data.entries : {})) {
    const entry = entrySchema.safeParse(candidate);
    if (entry.success) entries[id] = entry.data;
    else issues.push({ section: "content", reason: `Data entry ${id} could not be restored` });
  }
  const filters = filtersSchema.safeParse(data.filters);
  if (!filters.success) issues.push({ section: "content", reason: "Filters were reset to defaults" });
  const drafts = documentSchema.shape.drafts.safeParse(migrated.drafts);
  if (!drafts.success) issues.push({ section: "drafts", reason: "Unsaved drafts could not be restored" });
  const pendingActions: WorkspaceDocument["pendingActions"] = {};
  for (const [id, candidate] of Object.entries(isRecord(migrated.pendingActions) ? migrated.pendingActions : {})) {
    const action = pendingActionSchema.safeParse(candidate);
    if (action.success) pendingActions[id] = action.data;
    else issues.push({ section: "pendingActions", reason: `Pending action ${id} could not be restored` });
  }
  const document = repairWidgetOrder({
    ...fallback,
    data: {
      title: typeof data.title === "string" ? data.title.slice(0, 160) : title,
      description: typeof data.description === "string" ? data.description.slice(0, 600) : "",
      filters: filters.success ? filters.data : fallback.data.filters,
      ...(data.market === "india" ? { market: "india" as const } : {}),
      widgets,
      ...(Object.keys(entries).length ? { entries } : {}),
      widgetOrder: Array.isArray(data.widgetOrder) ? data.widgetOrder.filter((id): id is string => typeof id === "string") : [],
    },
    drafts: drafts.success ? drafts.data : fallback.drafts,
    pendingActions,
  });
  return { document, issues, lost: false };
}

export function reconstructContext(input: unknown, workspaceId: string, document: WorkspaceDocument): { context: OperationalContext; issues: ReconstructionIssue[] } {
  const fallback = createDefaultContext(workspaceId);
  const migrated = migrate(input, contextMigrations, CONTEXT_SCHEMA_VERSION);
  if (!migrated) {
    const issues = ["stage", "selection", "view"].map((section) => ({ section, reason: "No compatible editor context was stored" }));
    return { context: fallback, issues };
  }
  const issues: ReconstructionIssue[] = [];
  const merged: Record<string, unknown> = { ...fallback };
  const shape = contextSchema.shape;
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const field = shape[key].safeParse(migrated[key]);
    if (field.success) merged[key] = field.data;
    else {
      const section = key === "stage" ? "stage" : key === "selectedWidgetIds" ? "selection" : "view";
      issues.push({ section, reason: `${key} was replaced with a default` });
    }
  }
  const context = merged as OperationalContext;
  const selectedWidgetIds = context.selectedWidgetIds.filter((id) => id in document.data.widgets);
  if (selectedWidgetIds.length !== context.selectedWidgetIds.length) {
    issues.push({ section: "selection", reason: "A selected widget no longer exists" });
  }
  return { context: { ...context, selectedWidgetIds, workspaceId, route: fallback.route }, issues };
}

export function reconstructSession(input: ReconstructionInput): Reconstruction {
  const content = reconstructDocument(input.document, input.title);
  const view = reconstructContext(input.context, input.workspaceId, content.document);
  const issues = [...content.issues, ...view.issues];
  const failed = new Set(issues.map((issue) => issue.section));
  const restoredSections = Object.keys(sectionWeights).filter((section) => !failed.has(section));
  let confidence = restoredSections.reduce((total, section) => total + sectionWeights[section as keyof typeof sectionWeights], 0);
  if (input.unreportedChangesPossible) {
    issues.push({ section: "remote-queue", reason: "The source device is disconnected and may hold changes it has not uploaded" });
    confidence -= 20;
  }
  if (input.openConflicts) {
    issues.push({ section: "conflicts", reason: `${input.openConflicts} conflicting field(s) still need a decision` });
    confidence -= 10;
  }
  confidence = Math.max(0, confidence);
  const completeness = content.lost ? "unavailable" : issues.length ? "partial" : "complete";
  return { document: content.document, context: view.context, issues, restoredSections, confidence, completeness };
}
