import { shareRoleSchema, shareSchema, type MembersDto, type WorkspaceRole } from "@statesync/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, UserMinus, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { Badge, Spinner } from "@/components/ui/primitives";
import type { ApiClient } from "@/lib/api-client";
import { errorMessage } from "@/lib/utils";

const roleLabels = { OWNER: "Owner", EDITOR: "Editor", VIEWER: "Viewer" } as const;
const shareLabels = { EDITOR: "Can edit", VIEWER: "Can view" } as const;
const shareOptions = shareRoleSchema.options;

export function roleSummary(role: WorkspaceRole) {
  if (role === "OWNER") return "You own this workspace. You can edit it, resolve conflicts and manage who has access.";
  if (role === "EDITOR") return "You can edit this workspace and resolve conflicts. Only the owner can manage access.";
  return "You can look at this workspace but not change it. Ask the owner for edit access.";
}

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: ApiClient;
  workspaceId: string;
  role: WorkspaceRole;
  onLeft: () => void;
}

export function ShareDialog({ open, onOpenChange, client, workspaceId, role, onLeft }: ShareDialogProps) {
  const queryClient = useQueryClient();
  const key = ["members", workspaceId];
  const members = useQuery({ queryKey: key, queryFn: () => client.get<MembersDto>(`/workspaces/${workspaceId}/members`), enabled: open });
  const [email, setEmail] = useState("");
  const [shareRole, setShareRole] = useState<(typeof shareOptions)[number]>("EDITOR");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwner = role === "OWNER";

  const run = async (action: () => Promise<MembersDto | void>) => {
    setBusy(true);
    setFailure(null);
    try {
      const result = await action();
      if (result) queryClient.setQueryData(key, result);
      await queryClient.invalidateQueries().catch(() => undefined);
      return true;
    } catch (error) {
      setFailure(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = shareSchema.safeParse({ email, role: shareRole });
    if (!parsed.success) return setFailure(parsed.error.issues[0]?.message ?? "Enter a valid email address");
    if (await run(() => client.post<MembersDto>(`/workspaces/${workspaceId}/members`, parsed.data))) setEmail("");
  };

  const leave = async (userId: string) => {
    if (await run(() => client.delete(`/workspaces/${workspaceId}/members/${userId}`))) {
      onOpenChange(false);
      onLeft();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Share this workspace" description="Everyone with access sees the same dashboard and gets changes on all their devices.">
      <div className="space-y-4">
        <p className="rounded-lg border bg-background px-3 py-2 text-xs text-muted">{roleSummary(role)}</p>
        {isOwner ? (
          <form className="space-y-2" onSubmit={(event) => void invite(event)} noValidate>
            <div className="flex flex-wrap gap-2">
              <Input aria-label="Email to invite" type="email" placeholder="name@example.com" className="min-w-0 flex-1" value={email} onChange={(event) => setEmail(event.target.value)} />
              <Select aria-label="Access level" className="w-32 normal-case" value={shareRole} options={shareOptions} labels={shareLabels} onValueChange={setShareRole} />
              <Button type="submit" variant="primary" disabled={busy}><UserPlus size={14} /> Invite</Button>
            </div>
            <p className="text-xs text-muted">If they have not signed up yet, the invite waits for them. They get access as soon as they sign in with this email.</p>
          </form>
        ) : null}
        {failure ? <p role="alert" className="text-xs text-danger">{failure}</p> : null}
        {members.isPending ? <Spinner label="Loading people" /> : members.error ? <p role="alert" className="text-xs text-danger">{errorMessage(members.error)}</p> : (
          <ul aria-label="People with access" className="divide-y rounded-lg border bg-background">
            {members.data.members.map((person) => (
              <li key={person.userId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{person.name}{person.you ? " (you)" : ""}</p>
                  <p className="truncate text-xs text-muted">{person.email}</p>
                </div>
                {isOwner && person.role !== "OWNER" ? (
                  <>
                    <Select aria-label={`Access for ${person.email}`} className="w-32 normal-case" value={person.role as (typeof shareOptions)[number]} options={shareOptions} labels={shareLabels} onValueChange={(next) => void run(() => client.patch<MembersDto>(`/workspaces/${workspaceId}/members/${person.userId}`, { role: next }))} />
                    <Button variant="ghost" size="icon" aria-label={`Remove ${person.email}`} disabled={busy} onClick={() => void run(() => client.delete(`/workspaces/${workspaceId}/members/${person.userId}`).then(() => client.get<MembersDto>(`/workspaces/${workspaceId}/members`)))}><UserMinus size={14} /></Button>
                  </>
                ) : (
                  <>
                    <Badge tone={person.role === "OWNER" ? "success" : "neutral"}>{roleLabels[person.role]}</Badge>
                    {person.you && person.role !== "OWNER" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void leave(person.userId)}>Leave</Button> : null}
                  </>
                )}
              </li>
            ))}
            {members.data.invites.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Mail size={14} className="text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{invitation.email}</p>
                  <p className="text-xs text-muted">Waiting for them to sign up · {shareLabels[invitation.role as "EDITOR" | "VIEWER"]}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Cancel invite for ${invitation.email}`} disabled={busy} onClick={() => void run(() => client.delete(`/workspaces/${workspaceId}/invites/${invitation.id}`).then(() => client.get<MembersDto>(`/workspaces/${workspaceId}/members`)))}><UserMinus size={14} /></Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
