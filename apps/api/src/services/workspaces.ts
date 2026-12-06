import type { Workspace } from "@prisma/client";
import { createEmptyDocument, createIndiaDocument, createSampleDocument, type ConflictDto, type WorkspaceRole, type WorkspaceStateDto, type OperationalContext } from "@statesync/shared";
import { toJson, type Database, type Transaction } from "../db";
import { HttpError, notFound } from "../errors";
import { documentOf, savedDocumentOf, toConflictDto } from "./dto";

const roleRank: Record<WorkspaceRole, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };

const roleMessages: Record<WorkspaceRole, string> = {
  VIEWER: "You do not have access to this workspace",
  EDITOR: "Your role on this workspace is view only. Ask the owner for edit access.",
  OWNER: "Only the workspace owner can do this",
};

export async function accessWorkspace(database: Database | Transaction, userId: string, workspaceId: string, minimum: WorkspaceRole = "VIEWER"): Promise<{ workspace: Workspace; role: WorkspaceRole }> {
  const member = await database.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
  if (!member) throw notFound("Workspace");
  if (roleRank[member.role] < roleRank[minimum]) throw new HttpError(403, "INSUFFICIENT_ROLE", roleMessages[minimum]);
  return { workspace: member.workspace, role: member.role };
}

export async function findWorkspace(database: Database | Transaction, userId: string, workspaceId: string, minimum: WorkspaceRole = "VIEWER"): Promise<Workspace> {
  return (await accessWorkspace(database, userId, workspaceId, minimum)).workspace;
}

export async function lockWorkspace(transaction: Transaction, userId: string, workspaceId: string, minimum: WorkspaceRole = "EDITOR"): Promise<Workspace> {
  await accessWorkspace(transaction, userId, workspaceId, minimum);
  await transaction.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId}::uuid FOR UPDATE`;
  return transaction.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
}

export async function audienceOf(database: Database | Transaction, workspaceId: string): Promise<string[]> {
  return (await database.workspaceMember.findMany({ where: { workspaceId }, select: { userId: true } })).map((member) => member.userId);
}

export async function acceptInvites(database: Database, user: { id: string; email: string }) {
  const invites = await database.workspaceInvite.findMany({ where: { email: user.email.toLowerCase() } });
  if (!invites.length) return [];
  await database.$transaction([
    ...invites.map((invite) =>
      database.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: user.id } }, update: {}, create: { workspaceId: invite.workspaceId, userId: user.id, role: invite.role } }),
    ),
    database.workspaceInvite.deleteMany({ where: { id: { in: invites.map((invite) => invite.id) } } }),
  ]);
  return invites.map((invite) => invite.workspaceId);
}

export async function deviceNames(database: Database | Transaction, userId: string): Promise<Map<string, string>> {
  const devices = await database.device.findMany({
    where: { OR: [{ userId }, { user: { memberships: { some: { workspace: { members: { some: { userId } } } } } } }] },
    include: { user: { select: { name: true } } },
  });
  return new Map(devices.map((device) => [device.id, device.userId === userId ? device.name : `${device.name} (${device.user.name})`]));
}

export async function listConflicts(database: Database, userId: string, filter: { workspaceId?: string; status?: "OPEN" | "RESOLVED" }): Promise<ConflictDto[]> {
  const conflicts = await database.conflict.findMany({
    where: { ...filter, workspace: { members: { some: { userId } } } },
    include: { workspace: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await deviceNames(database, userId);
  return conflicts.map((conflict) => toConflictDto(conflict, conflict.workspace, names));
}

export async function readWorkspaceState(database: Database, userId: string, workspaceId: string, deviceId: string | null): Promise<WorkspaceStateDto> {
  const { workspace, role } = await accessWorkspace(database, userId, workspaceId);
  const session = deviceId ? await database.session.findUnique({ where: { workspaceId_deviceId: { workspaceId, deviceId } } }) : null;
  return {
    workspaceId,
    name: workspace.name,
    version: workspace.version,
    savedVersion: workspace.savedVersion,
    document: documentOf(workspace),
    savedDocument: savedDocumentOf(workspace),
    context: session?.context ? { sequence: session.contextSequence, value: session.context as unknown as OperationalContext } : null,
    sessionId: session?.id ?? null,
    openConflicts: await listConflicts(database, userId, { workspaceId, status: "OPEN" }),
    role,
  };
}

export function createWorkspace(database: Database, userId: string, deviceId: string | null, input: { name: string; description: string; template: "sales" | "india" | "blank" }) {
  const templates = { sales: createSampleDocument, india: createIndiaDocument, blank: createEmptyDocument };
  const document = templates[input.template](input.name);
  if (input.description) document.data.description = input.description;
  return database.$transaction(async (transaction) => {
    const workspace = await transaction.workspace.create({
      data: {
        ownerId: userId,
        name: input.name,
        description: input.description,
        document: toJson(document),
        savedDocument: toJson(document),
        members: { create: { userId, role: "OWNER" } },
      },
    });
    await transaction.stateSnapshot.create({
      data: { workspaceId: workspace.id, deviceId, version: 1, kind: "INITIAL", label: "Workspace created", document: toJson(document) },
    });
    await transaction.activityLog.create({
      data: { userId, deviceId, workspaceId: workspace.id, type: "workspace.created", message: `Created “${workspace.name}”` },
    });
    return workspace;
  });
}
