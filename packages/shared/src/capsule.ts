import { z } from "zod";
import { isSensitiveName } from "./sensitive";

export const CAPSULE_MAX_FIELDS = 300;
export const CAPSULE_TTL_DAYS = 14;

const fieldValueSchema = z.union([z.string().max(5000), z.boolean()]);
const customValueSchema = z.union([z.string().max(2000), z.number().finite(), z.boolean()]);
const keySchema = z.string().min(1).max(200);

export const capsuleDeviceSchema = z.object({ id: z.string().min(8).max(64), label: z.string().trim().min(1).max(60) });

export const capsuleCreateSchema = z.object({ site: z.string().trim().min(1).max(200) });

export const capsuleDeltaSchema = z
  .object({
    device: capsuleDeviceSchema,
    fields: z.record(keySchema, fieldValueSchema.nullable()).optional(),
    custom: z.record(z.string().min(1).max(100), customValueSchema.nullable()).optional(),
    route: z.string().max(500).optional(),
    scroll: z.record(z.string().min(1).max(300), z.number().min(0).max(1)).optional(),
  })
  .superRefine((delta, context) => {
    const names = [...Object.keys(delta.fields ?? {}), ...Object.keys(delta.custom ?? {})];
    if (names.length > 100) context.addIssue({ code: "custom", message: "Send at most 100 changes at a time" });
    const blocked = names.find((name) => isSensitiveName(name.split("::").pop() ?? name));
    if (blocked) context.addIssue({ code: "custom", message: `The field “${blocked}” looks like a password, card or code and is never saved` });
  });

export interface CapsuleEntry<T> {
  value: T;
  device: string;
  by: string;
  at: string;
}

export interface CapsuleState {
  fields: Record<string, CapsuleEntry<string | boolean>>;
  custom: Record<string, CapsuleEntry<string | number | boolean>>;
  route: { path: string; device: string; by: string; at: string } | null;
  scroll: Record<string, number>;
}

export interface CapsuleDto {
  id: string;
  revision: number;
  site: string;
  updatedAt: string;
  expiresAt: string;
  unchanged: boolean;
  state: CapsuleState;
}

export interface CapsuleCreatedDto {
  id: string;
  secret: string;
}

export const emptyCapsuleState = (): CapsuleState => ({ fields: {}, custom: {}, route: null, scroll: {} });

export type CapsuleDelta = z.output<typeof capsuleDeltaSchema>;

export function applyCapsuleDelta(state: CapsuleState, delta: CapsuleDelta, at: string): CapsuleState {
  const next: CapsuleState = { fields: { ...state.fields }, custom: { ...state.custom }, route: state.route, scroll: { ...state.scroll } };
  for (const [key, value] of Object.entries(delta.fields ?? {})) {
    if (value === null) delete next.fields[key];
    else next.fields[key] = { value, device: delta.device.label, by: delta.device.id, at };
  }
  for (const [key, value] of Object.entries(delta.custom ?? {})) {
    if (value === null) delete next.custom[key];
    else next.custom[key] = { value, device: delta.device.label, by: delta.device.id, at };
  }
  if (delta.route !== undefined) next.route = { path: delta.route, device: delta.device.label, by: delta.device.id, at };
  Object.assign(next.scroll, delta.scroll ?? {});
  return next;
}
