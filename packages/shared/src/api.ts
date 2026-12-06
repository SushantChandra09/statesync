import { z } from "zod";
import { operationSchema, type Change, type Slot } from "./changes";
import { contextSchema, preferencesSchema, type DevicePreferences, type OperationalContext, type WorkspaceDocument } from "./schema";
import type { Reconstruction } from "./reconstruct";
import type { RecoveryFacts } from "./summary";

export const credentialsSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(8, "Use at least 8 characters").max(128) });
export const registrationSchema = credentialsSchema.extend({ name: z.string().trim().min(2, "Enter your name").max(80) });
export const deviceRegistrationSchema = z.object({
  clientKey: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  type: z.enum(["laptop", "tablet", "phone", "desktop"]),
  browser: z.string().max(60),
  os: z.string().max(60),
});
export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(2, "Name needs at least 2 characters").max(80),
  description: z.string().trim().max(400).default(""),
  template: z.enum(["sales", "india", "blank"]).default("sales"),
});
export const workspaceRoleSchema = z.enum(["OWNER", "EDITOR", "VIEWER"]);
export const shareRoleSchema = z.enum(["EDITOR", "VIEWER"]);
export const shareSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200), role: shareRoleSchema });
export const memberRoleSchema = z.object({ role: shareRoleSchema });
export const workspaceUpdateSchema = z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().trim().max(400).optional() });
export const sequencedContextSchema = z.object({ sequence: z.number().int().min(0), value: contextSchema });
export const sessionCreateSchema = z.object({ workspaceId: z.string().uuid() });
export const sessionUpdateSchema = z.object({
  context: sequencedContextSchema.optional(),
  status: z.enum(["ACTIVE", "CLOSED"]).optional(),
  pendingCount: z.number().int().min(0).max(100000).optional(),
});
export const recoverSchema = z.object({ localPendingCount: z.number().int().min(0).max(100000).default(0) });
export const syncSchema = z.object({
  workspaceId: z.string().uuid(),
  operations: z.array(operationSchema).max(100),
  context: sequencedContextSchema.optional(),
  remainingCount: z.number().int().min(0).max(100000).default(0),
});
export const snapshotSchema = z.object({ workspaceId: z.string().uuid(), label: z.string().trim().min(1).max(100), expectedVersion: z.number().int().min(0) });
export const restoreSchema = z.object({ snapshotId: z.string().uuid(), expectedVersion: z.number().int().min(0) });
export const resolveSchema = z.object({
  choice: z.enum(["local", "remote", "manual"]),
  value: z.unknown().optional(),
  observedRemote: z.object({ present: z.boolean(), value: z.unknown() }),
  alsoResolve: z.array(z.string().uuid()).max(50).optional(),
});
export const aiRecoverySchema = z.object({ sessionId: z.string().uuid(), localPendingCount: z.number().int().min(0).max(100000).default(0) });
export const aiConflictSchema = z.object({ conflictId: z.string().uuid() });
export const preferencesUpdateSchema = z.object({ preferences: preferencesSchema });
export const socketWorkspaceSchema = z.object({ workspaceId: z.string().uuid() });
export const pageQuerySchema = z.object({ cursor: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(20) });

export interface ApiFailure {
  error: { code: string; message: string; details?: unknown };
}
export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;
export interface MemberDto {
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  you: boolean;
}
export interface InviteDto {
  id: string;
  email: string;
  role: WorkspaceRole;
}
export interface MembersDto {
  members: MemberDto[];
  invites: InviteDto[];
}
export interface UserDto {
  id: string;
  email: string;
  name: string;
  isDemo: boolean;
}
export interface DeviceDto {
  id: string;
  name: string;
  type: "laptop" | "tablet" | "phone" | "desktop";
  browser: string;
  os: string;
  lastSeenAt: string;
  createdAt: string;
  revokedAt: string | null;
  connected: boolean;
  current: boolean;
  preferences: DevicePreferences;
  activeSessions: number;
  lastSyncedVersions: { workspaceId: string; workspaceName: string; version: number; syncedAt: string }[];
}
export interface WorkspaceDto {
  id: string;
  name: string;
  description: string;
  version: number;
  savedVersion: number;
  widgetCount: number;
  openConflicts: number;
  unsavedFields: number;
  updatedAt: string;
  role: WorkspaceRole;
  ownerName: string;
}
export interface SessionDto {
  id: string;
  workspaceId: string;
  workspaceName: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceDto["type"];
  status: "ACTIVE" | "INTERRUPTED" | "CLOSED";
  connected: boolean;
  stage: string;
  lastAction: string;
  pendingCount: number;
  unsavedFields: number;
  lastSyncedVersion: number;
  workspaceVersion: number;
  confidence: number;
  completeness: Reconstruction["completeness"];
  lastActiveAt: string;
}
export interface ConflictDto {
  id: string;
  workspaceId: string;
  workspaceName: string;
  path: string;
  field: string;
  base: Slot;
  local: Slot;
  remote: Slot;
  latest: Slot;
  localDevice: string;
  localDeviceId: string;
  remoteDevice: string;
  latestDevice: string;
  latestDeviceId: string | null;
  serverVersion: number;
  workspaceVersion: number;
  status: "OPEN" | "RESOLVED";
  resolution: string | null;
  resolved: Slot | null;
  createdAt: string;
  resolvedAt: string | null;
}
export interface SnapshotDto {
  id: string;
  version: number;
  kind: "INITIAL" | "SYNC" | "CHECKPOINT" | "RESTORE" | "RESOLUTION";
  label: string;
  deviceName: string;
  changedPaths: string[];
  createdAt: string;
}
export interface SnapshotDetailDto extends SnapshotDto {
  document: WorkspaceDocument;
  changes: Change[];
}
export interface WorkspaceStateDto {
  workspaceId: string;
  name: string;
  version: number;
  savedVersion: number;
  document: WorkspaceDocument;
  savedDocument: WorkspaceDocument;
  context: { sequence: number; value: OperationalContext } | null;
  sessionId: string | null;
  openConflicts: ConflictDto[];
  role: WorkspaceRole;
}
export interface OperationResultDto {
  operationId: string;
  status: "applied" | "partial" | "conflicted" | "noop" | "rejected";
  duplicate: boolean;
  version: number;
  conflictIds: string[];
  reason?: string;
}
export interface SyncResponseDto {
  results: OperationResultDto[];
  state: WorkspaceStateDto;
}
export interface RecoveryDto {
  session: SessionDto;
  reconstruction: Reconstruction;
  state: WorkspaceStateDto;
  facts: RecoveryFacts;
  summary: string;
}
export interface AiDto {
  text: string;
  source: "gemini" | "fallback";
  aiAvailable: boolean;
  notice: string | null;
}
export interface ActivityDto {
  id: string;
  type: string;
  message: string;
  workspaceId: string | null;
  deviceName: string | null;
  createdAt: string;
}
export interface HealthDto {
  status: "ok" | "degraded";
  database: boolean;
  authMode: "local" | "supabase";
  demoEnabled: boolean;
  ai: { configured: boolean; model: string };
}
