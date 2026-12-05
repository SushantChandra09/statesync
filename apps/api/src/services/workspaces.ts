import type { Workspace } from "@prisma/client";
import { createEmptyDocument, createIndiaDocument, createSampleDocument, type ConflictDto, type WorkspaceStateDto, type OperationalContext } from "@statesync/shared";
import { toJson, type Database, type Transaction } from "../db";
import { notFound } from "../errors";
import { documentOf, savedDocumentOf, toConflictDto } from "./dto";

export async function findOwnedWorkspace(database: Database | Transaction, userId: string, workspaceId: string): Promise<Workspace> {
  const workspace = await database.workspace.findFirst({ where: { id: workspaceId, ownerId: userId } });
  if (!workspace) throw notFound("Workspace");
  return workspace;
}

export async function lockOwnedWorkspace(transaction: Transaction, userId: string, workspaceId: string): Promise<Workspace> {
  await transaction.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId}::uuid AND "ownerId" = ${userId}::uuid FOR UPDATE`;
  return findOwnedWorkspace(transaction, userId, workspaceId);
}

export const deviceNames = async (database: Database | Transaction, userId: string): Promise<Map<string, string>> =>
  new Map((await database.device.findMany({ where: { userId } })).map((device) => [device.id, device.name]));

export async function listConflicts(database: Database, userId: string, filter: { workspaceId?: string; status?: "OPEN" | "RESOLVED" }): Promise<ConflictDto[]> {
  const conflicts = await database.conflict.findMany({
    where: { ...filter, workspace: { ownerId: userId } },
    include: { workspace: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await deviceNames(database, userId);
  return conflicts.map((conflict) => toConflictDto(conflict, conflict.workspace, names));
}

export async function readWorkspaceState(database: Database, userId: string, workspaceId: string, deviceId: string | null): Promise<WorkspaceStateDto> {
  const workspace = await findOwnedWorkspace(database, userId, workspaceId);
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
  };
}

export function createWorkspace(database: Database, userId: string, deviceId: string | null, input: { name: string; description: string; template: "sales" | "india" | "blank" }) {
  const templates = { sales: createSampleDocument, india: createIndiaDocument, blank: createEmptyDocument };
  const document = templates[input.template](input.name);
  if (input.description) document.data.description = input.description;
  return database.$transaction(async (transaction) => {
    const workspace = await transaction.workspace.create({
      data: { ownerId: userId, name: input.name, description: input.description, document: toJson(document), savedDocument: toJson(document) },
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
