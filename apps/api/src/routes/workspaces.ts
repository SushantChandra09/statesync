import { memberRoleSchema, shareSchema, workspaceCreateSchema, workspaceUpdateSchema, writeSlot, diffDocuments, stampChanges, type FieldVersions, type MembersDto, type WorkspaceRole } from "@statesync/shared";
import { Router } from "express";
import { z } from "zod";
import { deviceOf, principalOf, requireDevice, userIdOf, type AppContext } from "../context";
import { toJson } from "../db";
import { HttpError, notFound, route, validate } from "../errors";
import { documentOf, toWorkspaceDto } from "../services/dto";
import { accessWorkspace, acceptInvites, audienceOf, createWorkspace, lockWorkspace } from "../services/workspaces";

export const idParams = z.object({ id: z.string().uuid() });
const memberParams = idParams.extend({ userId: z.string().uuid() });
const inviteParams = idParams.extend({ inviteId: z.string().uuid() });

const roleLabels: Record<WorkspaceRole, string> = { OWNER: "owner", EDITOR: "editor", VIEWER: "viewer" };

export function workspaceRoutes(context: AppContext) {
  const router = Router();
  const { database, realtime } = context;
  const conflictCount = (workspaceId: string) => database.conflict.count({ where: { workspaceId, status: "OPEN" } });

  async function describe(userId: string, workspaceId: string) {
    const { workspace, role } = await accessWorkspace(database, userId, workspaceId);
    const owner = await database.user.findUnique({ where: { id: workspace.ownerId }, select: { name: true } });
    return toWorkspaceDto(workspace, await conflictCount(workspace.id), role, owner?.name ?? "Owner");
  }

  async function readMembers(userId: string, workspaceId: string): Promise<MembersDto> {
    const { role } = await accessWorkspace(database, userId, workspaceId);
    const members = await database.workspaceMember.findMany({ where: { workspaceId }, include: { user: true }, orderBy: { createdAt: "asc" } });
    const invites = role === "OWNER" ? await database.workspaceInvite.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } }) : [];
    return {
      members: members
        .map((member) => ({ userId: member.userId, name: member.user.name, email: member.user.email, role: member.role, you: member.userId === userId }))
        .sort((a, b) => Number(b.role === "OWNER") - Number(a.role === "OWNER")),
      invites: invites.map((invite) => ({ id: invite.id, email: invite.email, role: invite.role })),
    };
  }

  async function logSharing(userId: string, deviceId: string, workspaceId: string, type: string, message: string) {
    await database.activityLog.create({ data: { userId, deviceId, workspaceId, type, message } });
  }

  router.get("/", route(async (_request, response) => {
    const user = principalOf(response).user;
    const accepted = await acceptInvites(database, user);
    for (const workspaceId of accepted) realtime.toUser(user.id, "workspace:updated", { workspaceId });
    const workspaces = await database.workspace.findMany({
      where: { members: { some: { userId: user.id } } },
      include: { owner: { select: { name: true } }, members: { where: { userId: user.id } }, _count: { select: { conflicts: { where: { status: "OPEN" } } } } },
      orderBy: { updatedAt: "desc" },
    });
    response.json({ data: workspaces.map((workspace) => toWorkspaceDto(workspace, workspace._count.conflicts, workspace.members[0]?.role ?? "VIEWER", workspace.owner.name)) });
  }));

  router.post("/", requireDevice(context), route(async (request, response) => {
    const workspace = await createWorkspace(database, userIdOf(response), deviceOf(response).id, validate(workspaceCreateSchema, request.body));
    realtime.toUser(userIdOf(response), "workspace:updated", { workspaceId: workspace.id });
    response.status(201).json({ data: toWorkspaceDto(workspace, 0, "OWNER", principalOf(response).user.name) });
  }));

  router.get("/:id", route(async (request, response) => {
    response.json({ data: await describe(userIdOf(response), validate(idParams, request.params).id) });
  }));

  router.patch("/:id", requireDevice(context), route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const input = validate(workspaceUpdateSchema, request.body);
    const workspace = await database.$transaction(async (transaction) => {
      const current = await lockWorkspace(transaction, userIdOf(response), id, "EDITOR");
      let document = documentOf(current);
      if (input.name !== undefined) document = writeSlot(document, "data.title", { present: true, value: input.name });
      if (input.description !== undefined) document = writeSlot(document, "data.description", { present: true, value: input.description });
      const changes = diffDocuments(documentOf(current), document);
      const version = changes.length ? current.version + 1 : current.version;
      if (changes.length) {
        await transaction.stateSnapshot.create({ data: { workspaceId: id, deviceId: deviceOf(response).id, version, kind: "SYNC", label: "Updated workspace details", document: toJson(document), changes: toJson(changes) } });
      }
      return transaction.workspace.update({
        where: { id },
        data: { ...input, version, document: toJson(document), fieldVersions: toJson(stampChanges(current.fieldVersions as unknown as FieldVersions, changes, version, deviceOf(response).id)) },
      });
    });
    for (const memberId of await audienceOf(database, id)) realtime.toUser(memberId, "state:changed", { workspaceId: id, version: workspace.version });
    response.json({ data: await describe(userIdOf(response), id) });
  }));

  router.delete("/:id", requireDevice(context), route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const { workspace } = await accessWorkspace(database, userIdOf(response), id, "OWNER");
    const audience = await audienceOf(database, id);
    await database.workspace.delete({ where: { id: workspace.id } });
    await database.activityLog.create({ data: { userId: userIdOf(response), deviceId: deviceOf(response).id, type: "workspace.deleted", message: `Deleted “${workspace.name}”` } });
    for (const memberId of audience) realtime.toUser(memberId, "workspace:updated", { workspaceId: workspace.id, deleted: true });
    response.status(204).end();
  }));

  router.get("/:id/members", route(async (request, response) => {
    response.json({ data: await readMembers(userIdOf(response), validate(idParams, request.params).id) });
  }));

  router.post("/:id/members", requireDevice(context), route(async (request, response) => {
    const { id } = validate(idParams, request.params);
    const input = validate(shareSchema, request.body);
    const userId = userIdOf(response);
    const { workspace } = await accessWorkspace(database, userId, id, "OWNER");
    if (input.email === principalOf(response).user.email.toLowerCase()) throw new HttpError(400, "ALREADY_OWNER", "You already own this workspace");
    const person = await database.user.findFirst({ where: { email: { equals: input.email, mode: "insensitive" } } });
    if (person) {
      await database.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: id, userId: person.id } }, update: { role: input.role }, create: { workspaceId: id, userId: person.id, role: input.role } });
      await database.workspaceInvite.deleteMany({ where: { workspaceId: id, email: input.email } });
      realtime.toUser(person.id, "workspace:updated", { workspaceId: id });
    } else {
      await database.workspaceInvite.upsert({ where: { workspaceId_email: { workspaceId: id, email: input.email } }, update: { role: input.role }, create: { workspaceId: id, email: input.email, role: input.role, invitedById: userId } });
    }
    await logSharing(userId, deviceOf(response).id, id, "workspace.shared", `Shared “${workspace.name}” with ${input.email} as ${roleLabels[input.role]}`);
    response.status(201).json({ data: await readMembers(userId, id) });
  }));

  router.patch("/:id/members/:userId", requireDevice(context), route(async (request, response) => {
    const { id, userId: targetId } = validate(memberParams, request.params);
    const { role } = validate(memberRoleSchema, request.body);
    const userId = userIdOf(response);
    await accessWorkspace(database, userId, id, "OWNER");
    const target = await database.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId: targetId } }, include: { user: true } });
    if (!target) throw notFound("Member");
    if (target.role === "OWNER") throw new HttpError(400, "OWNER_FIXED", "The owner's role cannot be changed");
    await database.workspaceMember.update({ where: { id: target.id }, data: { role } });
    await logSharing(userId, deviceOf(response).id, id, "workspace.role", `Changed ${target.user.email} to ${roleLabels[role]}`);
    realtime.toUser(targetId, "workspace:updated", { workspaceId: id });
    response.json({ data: await readMembers(userId, id) });
  }));

  router.delete("/:id/members/:userId", requireDevice(context), route(async (request, response) => {
    const { id, userId: targetId } = validate(memberParams, request.params);
    const userId = userIdOf(response);
    const { role } = await accessWorkspace(database, userId, id);
    if (targetId !== userId && role !== "OWNER") throw new HttpError(403, "INSUFFICIENT_ROLE", "Only the workspace owner can remove other people");
    const target = await database.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId: targetId } }, include: { user: true } });
    if (!target) throw notFound("Member");
    if (target.role === "OWNER") throw new HttpError(400, "OWNER_FIXED", "The owner cannot be removed. Delete the workspace instead.");
    await database.$transaction([
      database.workspaceMember.delete({ where: { id: target.id } }),
      database.session.deleteMany({ where: { workspaceId: id, userId: targetId } }),
    ]);
    await logSharing(userId, deviceOf(response).id, id, "workspace.unshared", targetId === userId ? `${target.user.email} left the workspace` : `Removed ${target.user.email}`);
    realtime.toUser(targetId, "workspace:updated", { workspaceId: id, deleted: true });
    response.status(204).end();
  }));

  router.delete("/:id/invites/:inviteId", requireDevice(context), route(async (request, response) => {
    const { id, inviteId } = validate(inviteParams, request.params);
    await accessWorkspace(database, userIdOf(response), id, "OWNER");
    const removed = await database.workspaceInvite.deleteMany({ where: { id: inviteId, workspaceId: id } });
    if (!removed.count) throw notFound("Invite");
    response.json({ data: await readMembers(userIdOf(response), id) });
  }));

  return router;
}
