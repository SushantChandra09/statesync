import { z } from "zod";

const forbiddenSegments = new Set(["__proto__", "prototype", "constructor"]);
const rootSegments = new Set(["data", "drafts", "pendingActions"]);

export const pathSchema = z
  .string()
  .max(300)
  .refine((path) => {
    const segments = path.split(".");
    return (
      segments.length >= 2 &&
      rootSegments.has(segments[0] ?? "") &&
      segments.every((segment) => /^[A-Za-z0-9_-]+$/.test(segment) && !forbiddenSegments.has(segment))
    );
  }, "Unsupported field path");

export const slotSchema = z.object({ present: z.boolean(), value: z.unknown() }).transform((slot): Slot => ({ present: slot.present, value: slot.value ?? null }));
export const changeSchema = z.object({ path: pathSchema, before: slotSchema, after: slotSchema });

export const operationSchema = z.object({
  operationId: z.string().uuid(),
  baseVersion: z.number().int().min(0),
  createdAt: z.string().datetime(),
  changes: z.array(changeSchema).min(1).max(200),
});

export interface Slot {
  present: boolean;
  value: unknown;
}
export interface Change {
  path: string;
  before: Slot;
  after: Slot;
}
export interface Operation {
  operationId: string;
  baseVersion: number;
  createdAt: string;
  changes: Change[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => isEqual(item, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => key in right && isEqual(left[key], right[key]));
  }
  return false;
}

export const slotsEqual = (left: Slot, right: Slot): boolean =>
  left.present === right.present && (!left.present || isEqual(left.value, right.value));

export function readSlot(source: unknown, path: string): Slot {
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (!isRecord(current) || !Object.hasOwn(current, segment)) return { present: false, value: null };
    current = current[segment];
  }
  return { present: true, value: current };
}

export function writeSlot<T>(source: T, path: string, slot: Slot): T {
  const copy = structuredClone(source);
  const segments = path.split(".");
  const last = segments.pop() as string;
  let current = copy as unknown as Record<string, unknown>;
  for (const segment of segments) {
    if (!isRecord(current[segment])) {
      if (!slot.present) return copy;
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
  if (slot.present) current[last] = structuredClone(slot.value);
  else delete current[last];
  return copy;
}

export function diffDocuments(before: unknown, after: unknown, prefix: string[] = []): Change[] {
  if (isEqual(before, after)) return [];
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((key) => {
      const path = [...prefix, key];
      if (key in before && key in after) return diffDocuments(before[key], after[key], path);
      if (path.join(".") === "data.entries") return diffDocuments(before[key] ?? {}, after[key] ?? {}, path);
      return [
        {
          path: path.join("."),
          before: { present: key in before, value: before[key] ?? null },
          after: { present: key in after, value: after[key] ?? null },
        },
      ];
    });
  }
  return [{ path: prefix.join("."), before: { present: true, value: before }, after: { present: true, value: after } }];
}

export function applyChanges<T>(source: T, changes: Change[]): T {
  return changes.reduce((current, change) => writeSlot(current, change.path, change.after), source);
}

export function composeChanges(first: Change[], second: Change[]): Change[] {
  const combined = new Map(first.map((change) => [change.path, change]));
  for (const change of second) {
    const existing = combined.get(change.path);
    combined.set(change.path, existing ? { ...change, before: existing.before } : change);
  }
  return [...combined.values()].filter((change) => !slotsEqual(change.before, change.after));
}

export function describePath(path: string, document?: unknown): string {
  const [root, section, id, field] = path.split(".");
  if (root === "drafts") {
    const names: Record<string, string> = { notes: "Unsaved notes", calculatorExpression: "Calculator expression", calculatorLabel: "Calculator label" };
    return names[section ?? ""] ?? "Draft";
  }
  if (root === "pendingActions") return "Pending action";
  if (section === "filters") return `${capitalize(id ?? "")} filter`;
  if (section === "widgets" && id) {
    const title = document ? readSlot(document, `data.widgets.${id}.title`) : undefined;
    const name = title?.present ? `“${String(title.value)}”` : "Removed widget";
    return field ? `${name} · ${field === "groupBy" ? "grouping" : field}` : name;
  }
  if (section === "widgetOrder") return "Widget order";
  if (section === "entries") return "Data entry";
  return capitalize(section ?? path);
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
