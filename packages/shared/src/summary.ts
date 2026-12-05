import { describePath, isEqual, type Slot } from "./changes";
import { stageIds, stageLabels, type OperationalContext, type WorkspaceDocument } from "./schema";
import type { Reconstruction } from "./reconstruct";

export interface RecoveryFacts {
  workspaceTitle: string;
  stage: string;
  lastAction: string;
  selectedWidgets: string[];
  widgetCount: number;
  filters: WorkspaceDocument["data"]["filters"];
  hasUnsavedNotes: boolean;
  unsavedFields: string[];
  pendingOperations: number;
  openConflicts: number;
  pendingActions: string[];
  completeness: Reconstruction["completeness"];
  issues: string[];
  nextAction: string;
}

export function suggestNextAction(document: WorkspaceDocument, context: OperationalContext, pendingOperations: number, openConflicts: number): string {
  if (openConflicts > 0) return `Resolve ${plural(openConflicts, "conflicting field")} in the Conflict Center before publishing.`;
  const selected = context.selectedWidgetIds[0] ? document.data.widgets[context.selectedWidgetIds[0]] : undefined;
  if (context.panels.dialog === "add-widget") return "Finish adding the widget that is still open in the dialog.";
  if (Object.keys(document.data.widgets).length === 0) return "Add your first widget from the component library.";
  if (context.stage === "configuration" && selected) return `Finish configuring “${selected.title}”, then continue to filter configuration.`;
  if (context.stage === "selection") return selected ? `Configure the selected widget “${selected.title}”.` : "Select a widget to configure.";
  if (pendingOperations > 0 && context.stage === "review") return `Reconnect to upload ${plural(pendingOperations, "pending operation")}, then save a version.`;
  const next = stageIds[stageIds.indexOf(context.stage) + 1];
  return next ? `Continue to ${stageLabels[next].toLowerCase()}.` : "Review the checklist and save a version.";
}

export function buildRecoveryFacts(
  reconstruction: Reconstruction,
  pendingOperations: number,
  openConflicts: number,
  unsavedFields: string[],
): RecoveryFacts {
  const { document, context } = reconstruction;
  return {
    workspaceTitle: document.data.title,
    stage: stageLabels[context.stage],
    lastAction: context.lastAction,
    selectedWidgets: context.selectedWidgetIds.map((id) => document.data.widgets[id]?.title ?? id),
    widgetCount: document.data.widgetOrder.length,
    filters: document.data.filters,
    hasUnsavedNotes: document.drafts.notes.trim().length > 0,
    unsavedFields,
    pendingOperations,
    openConflicts,
    pendingActions: Object.values(document.pendingActions).map((action) => action.label),
    completeness: reconstruction.completeness,
    issues: reconstruction.issues.map((issue) => issue.reason),
    nextAction: suggestNextAction(document, context, pendingOperations, openConflicts),
  };
}

export function fallbackRecoverySummary(facts: RecoveryFacts): string {
  const selection = facts.selectedWidgets.length ? ` with ${facts.selectedWidgets.map((title) => `“${title}”`).join(", ")} selected` : "";
  const lines = [
    `You were working on “${facts.workspaceTitle}” at the ${facts.stage.toLowerCase()} stage${selection}. Last action: ${facts.lastAction}.`,
    `${plural(facts.widgetCount, "widget")} loaded; ${plural(facts.unsavedFields.length, "field")} differ from the last saved version${facts.hasUnsavedNotes ? ", including unsaved notes" : ""}.`,
    `${plural(facts.pendingOperations, "operation")} pending synchronization and ${plural(facts.openConflicts, "open conflict")}.`,
    facts.completeness === "complete" ? "All stored sections were reconstructed." : `Reconstruction is ${facts.completeness}: ${facts.issues.join("; ")}.`,
    `Next: ${facts.nextAction}`,
  ];
  return lines.join(" ");
}

export interface ConflictFacts {
  field: string;
  localDevice: string;
  remoteDevice: string;
  base: Slot;
  local: Slot;
  remote: Slot;
}

export const formatSlot = (slot: Slot): string => {
  if (!slot.present) return "(removed)";
  if (typeof slot.value === "string") return slot.value === "" ? "(empty)" : slot.value;
  return JSON.stringify(slot.value);
};

export function fallbackConflictExplanation(facts: ConflictFacts): string {
  return [
    `${facts.field} was changed on two devices from the same starting value (${formatSlot(facts.base)}).`,
    `${facts.remoteDevice} synchronized “${formatSlot(facts.remote)}” first; ${facts.localDevice} then submitted “${formatSlot(facts.local)}”.`,
    isEqual(facts.local, facts.remote) ? "The values now match." : "StateSync cannot tell which intent is correct, so it kept both.",
    `“Keep ${facts.localDevice}” applies its submitted value, “Keep ${facts.remoteDevice}” leaves the saved value in place, and “Merge manually” saves a value you write.`,
  ].join(" ");
}

export const describeFields = (paths: string[], document: WorkspaceDocument): string[] => paths.map((path) => describePath(path, document));

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
